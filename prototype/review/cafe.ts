// Quán cà phê: engine gợi ý khung nào ở cảnh trong nhà? Cùng đường với water-after.ts (đất = nhãn phân vùng thật giao độ sâu, kiểu chụp toàn thân),
// đỏ = engine cũ (ép subjectAspect để tắt khung sát máy), vàng = engine mới.
// Chạy: cd prototype && bun run review/cafe-prep.ts && SEG_IN=work/cafe-input.json SEG_OUT=work/cafe-segment.json node review/segment.mjs && bun run review/cafe.ts
import { RawImage } from "@huggingface/transformers"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import sharp from "sharp"
import { base64ToBytes } from "../../src/capture/base64"
import { downscaleLuma } from "../../src/capture/downscale"
import { rgbaToFrame } from "../../src/capture/luma"
import { analyzeFrame, DEEPLAB_ADE20K_32, groundGridFromLabels, type Rect, SHOT_PRESETS } from "../../src/engine"
import { largestPerson } from "../../src/detector/protocol"
import { composeScene, groundFromCloseness } from "../../src/scene"
import { DepthRunner } from "../depth-run"

const DIR = new URL("./", import.meta.url).pathname
const OUT = `${DIR}out/`
mkdirSync(OUT, { recursive: true })
const GW = 96
const GH = 128
const W = 480
const H = 640
const CACHE = `${DIR}work/cafe-both.json`
const WITH_SUBJECT = process.env.SUBJECT === "1" // người lớn nhất mà bộ nhận diện thật tìm ra = "người được chụp" như trong app
const detectOut = WITH_SUBJECT ? (JSON.parse(readFileSync(`${DIR}work/cafe-detect.json`, "utf8")) as Record<string, { type: string; people?: { box: { x: number; y: number; w: number; h: number }; score: number }[] }>) : {}
const FORCE = process.env.NEAR === "1" // ép người đứng sát máy (nearCamera) ở mọi ảnh
const STAND = new Set(DEEPLAB_ADE20K_32.standable ?? [])
const manifest = JSON.parse(readFileSync(`${DIR}manifest-cafe.json`, "utf8")) as { items: { id: string; title: string }[] }
const input = JSON.parse(readFileSync(`${DIR}work/cafe-input.json`, "utf8")) as Record<string, string>
const segOut = JSON.parse(readFileSync(`${DIR}work/cafe-segment.json`, "utf8")) as Record<string, { type: string; width: number; height: number; data: string }>
type Cached = { closeness: number[]; ground: number[]; labels: string }
const cache: Record<string, Cached> = existsSync(CACHE) ? (JSON.parse(readFileSync(CACHE, "utf8")) as Record<string, Cached>) : {}
let depth: DepthRunner | null = null

const subjects: ({ id: string; area: number; inFrame: number } | null)[] = []
const overlap = (a: Rect, b: Rect): number => { const w = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)); const h = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)); return (w * h) / (a.w * a.h) }
const rows: { id: string; title: string; standPct: number; before: Rect; after: Rect; near: boolean; conf: number; feetStand: number }[] = []
for (const item of manifest.items) {
  const jpeg = Buffer.from(input[item.id] as string, "base64")
  const { data, info } = await sharp(jpeg).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const frame = downscaleLuma(rgbaToFrame(new Uint8Array(data), info.width, info.height), GW, GH)
  let entry = cache[item.id]
  const seg = segOut[item.id]
  if (seg === undefined || seg.type !== "labels") throw new Error(`thiếu phân vùng của ${item.id}`)
  if (entry === undefined) {
    depth ??= await DepthRunner.load({ model: "model_int8", width: 252 })
    const closeness = await depth.closeness(new RawImage(new Uint8ClampedArray(data), info.width, info.height, 4).rgb(), GW, GH)
    const segGround = groundGridFromLabels({ width: seg.width, height: seg.height, labels: base64ToBytes(seg.data) }, DEEPLAB_ADE20K_32, GW, GH) as Float32Array
    const depthGround = groundFromCloseness(closeness, GW, GH)
    const ground = depthGround === null ? segGround : Float32Array.from(segGround, (v, i) => Math.min(v, depthGround[i] as number))
    entry = { closeness: Array.from(closeness), ground: Array.from(ground), labels: seg.data }
    cache[item.id] = entry
  }
  const labels = base64ToBytes(entry.labels)
  let stand = 0
  for (const l of labels) if (STAND.has(l)) stand++
  const scene = { width: GW, height: GH, closeness: Float32Array.from(entry.closeness), ground: Float32Array.from(entry.ground) }
  const det = detectOut[item.id]
  const found = WITH_SUBJECT && det?.type === "result" ? largestPerson(det.people ?? []) : null
  const subject = found === null ? null : found.box
  const finalScene = WITH_SUBJECT ? (composeScene(frame, scene, subject) ?? scene) : scene
  const opts = { shot: "full" as const, rule: "auto" as const, scene: finalScene, ...(MODE() === undefined ? {} : { horizonY: MODE() }), ...(FORCE ? { nearCamera: true } : {}) }
  const before = analyzeFrame(frame, { ...opts, nearCamera: false, subjectAspect: SHOT_PRESETS.full.subjectAspect })
  const after = analyzeFrame(frame, opts)
  // dải chân của khung MỚI theo nhãn: bao nhiêu % đứng được
  const r = after.best.rect
  const y0 = Math.max(0, Math.floor((r.y + r.h * 0.9) * GH)), y1 = Math.min(GH, Math.max(y0 + 1, Math.ceil((r.y + r.h) * GH)))
  const x0 = Math.floor((r.x + r.w * 0.2) * GW), x1 = Math.max(x0 + 1, Math.ceil((r.x + r.w * 0.8) * GW))
  let n = 0, hit = 0
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { n++; if (STAND.has(labels[y * GW + x] as number)) hit++ }
  subjects.push(subject === null ? null : { id: item.id, area: subject.w * subject.h, inFrame: overlap(subject, r) })
  rows.push({ id: item.id, title: item.title, standPct: stand / labels.length, before: before.best.rect, after: r, near: FORCE || after.best.hints.some((h) => h.code === "stand-close"), conf: after.best.confidence, feetStand: n === 0 ? 0 : hit / n })
}
writeFileSync(CACHE, JSON.stringify(cache))

function MODE(): number | undefined {
  const v = process.env.HORIZON
  return v === undefined ? undefined : Number(v)
}
const tag = (WITH_SUBJECT ? "ng-" : "") + (FORCE ? "sat-" : "") + (MODE() === undefined ? "tudo" : "chantroi")
const near = rows.filter((r) => r.near)
console.log(`\n== ${FORCE ? "ÉP SÁT MÁY, " : ""}${MODE() === undefined ? "khung tự do" : "chân trời " + MODE()} ==  ${rows.length} ảnh`)
console.log(`đổi sang khung sát máy: ${near.length}/${rows.length}: ${near.map((r) => r.id.slice(0, 2)).join(" ")}`)
for (const r of rows) {
  const f = (n: number) => n.toFixed(2)
  console.log(`${r.id.slice(0, 2)} đất theo nhãn ${(r.standPct * 100).toFixed(0).padStart(3)}%  ${r.near ? "SÁT MÁY" : "toàn thân"}  khung mới y ${f(r.after.y)} h ${f(r.after.h)} x ${f(r.after.x)}  chân đứng được ${(r.feetStand * 100).toFixed(0).padStart(3)}%  tin cậy ${f(r.conf)}  ${r.title.slice(0, 42)}`)
}
if (WITH_SUBJECT) { const have = subjects.filter((x) => x !== null); console.log(`có "người được chụp" (người lớn nhất, ≥2% ảnh, điểm ≥0,4): ${have.length}/${rows.length}`); for (const x of have) console.log(`  ${x!.id.slice(0, 2)} chiếm ${(x!.area * 100).toFixed(0)}% ảnh, nằm ${(x!.inFrame * 100).toFixed(0)}% trong khung mới`) }
const TW = 240, TH = 320
for (let page = 0; page * 10 < rows.length; page++) {
  const chunk = rows.slice(page * 10, page * 10 + 10)
  const tiles = await Promise.all(chunk.map(async (r, i) => {
    const box = (rc: Rect, color: string, w: number) => `<rect x="${rc.x * W}" y="${rc.y * H}" width="${rc.w * W}" height="${rc.h * H}" rx="14" fill="none" stroke="${color}" stroke-width="${w}"/>`
    const same = Math.hypot(r.before.x - r.after.x, r.before.y - r.after.y, r.before.w - r.after.w, r.before.h - r.after.h) <= 0.02
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${same ? "" : box(r.before, "#ff3b30", 5)}${box(r.after, "#ffd23f", 7)}
<rect x="0" y="0" width="${W}" height="30" fill="black" fill-opacity="0.6"/><text x="8" y="21" font-family="Helvetica, Arial, sans-serif" font-size="17" fill="white">${r.id.slice(0, 2)} · đất ${(r.standPct * 100).toFixed(0)}%${r.near ? " · sát máy" : ""}</text></svg>`
    const composed = await sharp(`${DIR}work/frames-cafe/${r.id}.png`).composite([{ input: Buffer.from(svg) }]).png().toBuffer()
    return { input: await sharp(composed).resize(TW, TH).png().toBuffer(), left: (i % 5) * TW, top: Math.floor(i / 5) * TH }
  }))
  await sharp({ create: { width: TW * 5, height: TH * 2, channels: 3, background: "#222" } }).composite(tiles).png().toFile(`${OUT}cafe-${tag}-${page + 1}.png`)
}
