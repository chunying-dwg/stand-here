// Chấm điểm engine bằng nhãn của người gán.
// Chạy: bun run eval/score.ts [--annotator <tên>] [--sheets <thư mục>] [--data <thư mục dữ liệu>]
//   --annotator  chỉ chấm nhãn của một người (mặc định: lần lượt từng người có tệp trong data/labels/)
//   --sheets     vẽ ảnh các ca engine trượt (vùng good xanh lá, bad đỏ, khung full xanh dương, khung luma vàng nét đứt)
// Cần chạy trước: bun run eval/build-cache.ts (kết quả các khối học máy) và có ít nhất một tệp nhãn.
import sharp from "sharp"
import { existsSync, mkdirSync } from "node:fs"
import { decodeScene } from "./cache"
import { evaluate, labelAgreement, type ConfigReport, type EvalImage, type ImageOutcome } from "./evaluate"
import { annotatorSlug, parseLabelFile, type LabelFile } from "./labels"
import { DATA_DIR, FRAME_HEIGHT, FRAME_WIDTH, readManifest, type ManifestItem } from "./manifest"
import type { Rect } from "../../src/engine"
import { formatAgreement, formatReport } from "./report"

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name)
  if (i < 0) return undefined
  const v = process.argv[i + 1]
  if (v === undefined || v.startsWith("--")) throw new Error(`${name} cần một giá trị`)
  return v
}

const dataDir = ((): string => {
  const d = arg("--data") ?? DATA_DIR
  return d.endsWith("/") ? d : `${d}/`
})()
const onlyAnnotator = arg("--annotator")
const sheetsDir = arg("--sheets")

async function readLabels(): Promise<LabelFile[]> {
  const files: LabelFile[] = []
  if (!existsSync(`${dataDir}labels`)) return files
  for await (const path of new Bun.Glob("*.json").scan({ cwd: `${dataDir}labels`, absolute: true })) {
    try {
      files.push(parseLabelFile(await Bun.file(path).json()))
    } catch (e) {
      throw new Error(`${path}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  return files.sort((a, b) => a.annotator.localeCompare(b.annotator, "vi"))
}

const svgRect = (r: Rect, attrs: string): string =>
  `<rect x="${(r.x * FRAME_WIDTH).toFixed(1)}" y="${(r.y * FRAME_HEIGHT).toFixed(1)}" width="${(r.w * FRAME_WIDTH).toFixed(1)}" height="${(r.h * FRAME_HEIGHT).toFixed(1)}" ${attrs}/>`

const escapeXml = (s: string): string => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`)

async function renderSheet(item: ManifestItem, image: EvalImage, full: ImageOutcome, luma: ImageOutcome | undefined, outPath: string): Promise<void> {
  const parts = [
    ...image.label.good.map((r) => svgRect(r, 'fill="rgba(0,200,0,0.22)" stroke="#00c800" stroke-width="2"')),
    ...image.label.bad.map((r) => svgRect(r, 'fill="rgba(230,0,0,0.25)" stroke="#e60000" stroke-width="2"')),
    ...(luma === undefined ? [] : [svgRect(luma.rect, 'fill="none" stroke="#ffd400" stroke-width="3" stroke-dasharray="10 6"')]),
    svgRect(full.rect, 'fill="none" stroke="#2979ff" stroke-width="4"'),
  ]
  const verdict = full.noGoodSpot ? `không có chỗ đẹp, conf ${full.confidence.toFixed(2)}` : `${full.outcome}, conf ${full.confidence.toFixed(2)}`
  const caption = escapeXml(`${item.id} · full: ${verdict}`)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${FRAME_WIDTH}" height="${FRAME_HEIGHT}">${parts.join("")}<rect x="0" y="0" width="${FRAME_WIDTH}" height="26" fill="rgba(0,0,0,0.6)"/><text x="8" y="18" font-family="sans-serif" font-size="14" fill="#fff">${caption}</text></svg>`
  await sharp(`${dataDir}${item.file}`).composite([{ input: Buffer.from(svg) }]).jpeg({ quality: 85 }).toFile(outPath)
}

const failed = (r: ImageOutcome): boolean => (r.noGoodSpot ? !r.abstained : r.outcome !== "success")

const manifest = await readManifest(dataDir)
const byId = new Map(manifest.items.map((i) => [i.id, i] as const))
let labelFiles = await readLabels()
if (onlyAnnotator !== undefined) {
  const slug = annotatorSlug(onlyAnnotator)
  labelFiles = labelFiles.filter((f) => annotatorSlug(f.annotator) === slug)
}
if (labelFiles.length === 0) {
  console.error(
    `Chưa có nhãn${onlyAnnotator === undefined ? "" : ` của "${onlyAnnotator}"`} trong ${dataDir}labels/.\n` +
      "Đáp án phải do người gán: chạy `bun run eval/annotate/serve.ts`, mở http://127.0.0.1:4190/ và vẽ vùng đứng đẹp / vùng xấu cho từng ảnh."
  )
  process.exit(1)
}

const scenes = new Map<string, ReturnType<typeof decodeScene>>()
async function sceneOf(id: string): Promise<ReturnType<typeof decodeScene> | null> {
  const known = scenes.get(id)
  if (known !== undefined) return known
  const f = Bun.file(`${dataDir}cache/${id}.json`)
  if (!(await f.exists())) return null
  const decoded = decodeScene(await f.json())
  scenes.set(id, decoded)
  return decoded
}

for (const file of labelFiles) {
  const images: EvalImage[] = []
  let noCache = 0
  let unknown = 0
  for (const [id, label] of Object.entries(file.items)) {
    const item = byId.get(id)
    if (item === undefined) {
      unknown++
      continue
    }
    const decoded = await sceneOf(id)
    if (decoded === null) {
      noCache++
      continue
    }
    images.push({ id, scene: decoded.scene, label, group: item.sceneType })
  }

  console.log(`\n${"=".repeat(78)}`)
  console.log(formatReport(file.annotator, evaluate(images)))
  if (unknown > 0) console.log(`⚠ ${unknown} ảnh có nhãn nhưng không còn trong manifest: bỏ qua.`)
  if (noCache > 0) console.log(`⚠ ${noCache} ảnh có nhãn nhưng chưa có kết quả học máy: chạy \`bun run eval/build-cache.ts\`.`)

  if (sheetsDir !== undefined) {
    const report = evaluate(images)
    const pick = (name: ConfigReport["config"]) => report.configs.find((c) => c.config === name)
    const full = pick("full")
    const luma = pick("luma")
    const out = `${sheetsDir.replace(/\/$/, "")}/${annotatorSlug(file.annotator)}`
    mkdirSync(out, { recursive: true })
    let n = 0
    for (const res of full?.results ?? []) {
      if (!failed(res)) continue
      const image = images.find((i) => i.id === res.id)
      const item = byId.get(res.id)
      if (image === undefined || item === undefined) continue
      await renderSheet(item, image, res, luma?.results.find((r) => r.id === res.id), `${out}/${res.id}.jpg`)
      n++
    }
    console.log(`Đã vẽ ${n} ca trượt của cấu hình full vào ${out}/`)
  }
}

for (let i = 0; i < labelFiles.length; i++)
  for (let j = i + 1; j < labelFiles.length; j++) {
    const a = labelFiles[i]
    const b = labelFiles[j]
    if (a !== undefined && b !== undefined) console.log(`\n${formatAgreement(a.annotator, b.annotator, labelAgreement(a, b))}`)
  }
