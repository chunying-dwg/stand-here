// So các cách dùng kết quả mô hình khi mô hình chỉ chạy thưa, trên chuỗi khung mô phỏng máy cầm tay dựng từ ảnh thật.
// Chạy: bun run video/run-video.ts [--latency 4] [--frames 45] [--images house.jpg,savanna.jpg] [--rebuild]
// Mô hình chạy thật trên TỪNG khung một lần (để có mức lý tưởng "fresh"); kết quả lưu vào out/video-cache/ nên chạy lại chỉ tốn vài giây.
import { RawImage } from "@huggingface/transformers"
import { existsSync, mkdirSync } from "node:fs"
import { coverCrop } from "../../src/capture/crop"
import { estimateShift } from "../../src/scene"
import { decodeScene, encodeScene, sameModels } from "../eval/cache"
import { createSceneBuilder, DEFAULT_MODELS } from "../scene-builder"
import { addNoise, contentShift, makePoses, type MotionKind, type RgbImage, warpFrame } from "./camera-sim"
import { runStrategy, type SeqFrame, type Strategy, summarize, type Row } from "./strategies"

const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(name)
  return i < 0 ? undefined : process.argv[i + 1]
}
const LATENCY = Number(arg("--latency") ?? 4)
const N = Number(arg("--frames") ?? 45)
const NOISE = 2.5
const OUT_W = 480
const OUT_H = 640
const GW = 96
const GH = 128
const images = (arg("--images") ?? "house.jpg,city-streets.jpg,savanna.jpg,airport.jpg,moraine-lake.png,new-york.jpg,beach.png,football-match.jpg").split(",")
const motions: MotionKind[] = ["still", "handheld", "pan"]
const imagesDir = new URL("../images/", import.meta.url).pathname
const outDir = new URL("../out/", import.meta.url).pathname
const cacheDir = `${outDir}video-cache/`
mkdirSync(cacheDir, { recursive: true })

async function loadSource(name: string): Promise<RgbImage> {
  const image = await RawImage.read(imagesDir + name)
  const c = coverCrop(image.width, image.height, 3 / 4)
  const cropped = await image.crop([c.originX, c.originY, c.originX + c.width - 1, c.originY + c.height - 1])
  const rgb = (await cropped.resize(720, 960)).rgb()
  return { data: rgb.data, width: rgb.width, height: rgb.height }
}

const STRATEGIES: { name: string; strategy: Strategy }[] = [
  { name: "luma (không mô hình)", strategy: { kind: "luma" } },
  { name: "fresh (mỗi khung)", strategy: { kind: "fresh" } },
  ...[5, 8, 12].flatMap((every) => [
    { name: `stale   mỗi ${every} khung`, strategy: { kind: "stale", every } as Strategy },
    { name: `tracked mỗi ${every} khung`, strategy: { kind: "tracked", every } as Strategy },
  ]),
  { name: "tracked mỗi 8 + theo yêu cầu", strategy: { kind: "tracked", every: 8, onDemand: true } },
]

const builder = await createSceneBuilder()
const rows = new Map<string, Row[]>() // `${motion}|${strategy}` → một hàng mỗi ảnh
const shiftErr: Record<string, number[]> = {}
const sameCost: number[] = []
const firstFrames = new Map<string, SeqFrame["frame"]>()
let seed = 0

for (const name of images) {
  const source = await loadSource(name)
  for (const motion of motions) {
    seed++
    const poses = makePoses(motion, N, seed)
    const cacheFile = `${cacheDir}${name.replace(/\.\w+$/, "")}-${motion}-n${N}-s${seed}.json`
    let seq: SeqFrame[]
    const content = poses.map((p) => contentShift(poses[0] as (typeof poses)[number], p))
    const cached = !process.argv.includes("--rebuild") && existsSync(cacheFile) ? ((await Bun.file(cacheFile).json()) as { models: typeof DEFAULT_MODELS; scenes: unknown[] }) : null
    if (cached !== null && sameModels(cached.models, DEFAULT_MODELS) && cached.scenes.length === N) {
      seq = cached.scenes.map((raw, t) => {
        const d = decodeScene(raw)
        return { frame: d.scene.frame, scene: { width: GW, height: GH, occupancy: d.scene.occupancy, closeness: d.scene.closeness, lines: d.scene.lines }, content: content[t] as SeqFrame["content"] }
      })
    } else {
      const t0 = performance.now()
      const encoded: unknown[] = []
      seq = []
      for (let t = 0; t < N; t++) {
        const rgb = warpFrame(source, OUT_W, OUT_H, poses[t] as (typeof poses)[number])
        addNoise(rgb, NOISE, seed * 1000 + t)
        const built = await builder.build(new RawImage(rgb, OUT_W, OUT_H, 3))
        encoded.push(encodeScene(`${name}-${motion}-${t}`, built, builder.models, new Date().toISOString()))
        seq.push({ frame: built.frame, scene: { width: GW, height: GH, occupancy: built.occupancy, closeness: built.closeness, lines: built.lines }, content: content[t] as SeqFrame["content"] })
      }
      await Bun.write(cacheFile, JSON.stringify({ models: builder.models, scenes: encoded }))
      console.log(`  ${name} ${motion}: dựng ${N} khung ${((performance.now() - t0) / 1000).toFixed(0)} giây`)
    }

    // độ chính xác của ước lượng dịch (so với tư thế thật), chỉ khi dịch thật còn trong tầm tìm
    const errs = (shiftErr[motion] ??= [])
    const first = (seq[0] as SeqFrame).frame
    firstFrames.set(`${name}|${motion}`, first)
    for (let t = 1; t < N; t++) {
      const trueX = (seq[t] as SeqFrame).content.x * GW
      const trueY = (seq[t] as SeqFrame).content.y * GH
      if (Math.abs(trueX) > 9 || Math.abs(trueY) > 9) continue
      const s = estimateShift(first, (seq[t] as SeqFrame).frame)
      errs.push(Math.max(Math.abs(s.dx - trueX), Math.abs(s.dy - trueY)))
      sameCost.push(s.cost)
    }

    const fresh = runStrategy({ kind: "fresh" }, seq, { latency: 0 })
    const contentSeries = seq.map((s) => s.content)
    for (const { name: label, strategy } of STRATEGIES) {
      const tl = strategy.kind === "fresh" ? fresh : runStrategy(strategy, seq, { latency: LATENCY })
      const key = `${motion}|${label}`
      rows.set(key, [...(rows.get(key) ?? []), summarize(tl, fresh, contentSeries)])
    }
  }
}

// ---- báo cáo ----
const mean = (xs: number[]): number => xs.reduce((s, v) => s + v, 0) / xs.length
const q = (xs: number[], p: number): number => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))] as number
const out: string[] = []
out.push(`Chuỗi mô phỏng máy cầm tay: ${images.length} ảnh × ${motions.length} kiểu chuyển động × ${N} khung (15 khung/giây), nhiễu cảm biến σ=${NOISE}, mô hình trễ ${LATENCY} khung`)
out.push("tiếc = điểm engine mất so với khi có cảnh đúng của khung hiện tại (0 là không mất; 0,15 là mức bộ ổn định coi là \"hơn hẳn\"). đổi/100 = số lần khung đích nhảy mỗi 100 khung. trôi: khung lệch khỏi chỗ cố định trong cảnh, chỉ có nghĩa khi cảnh không đổi (bỏ qua ở pan).")
out.push(`Mô hình: ${builder.models.yolo} + ${builder.models.depth}@${builder.models.depthWidth} + OpenCV; mỗi ô là trung bình trên ${images.length} ảnh`)
for (const motion of motions) {
  out.push("")
  out.push(`== ${motion} ==`)
  out.push(`${"chiến lược".padEnd(30)}${"tiếc thô".padStart(10)}${"tiếc hiện".padStart(11)}${"đổi/100".padStart(9)}${"rung %".padStart(9)}${"trôi %".padStart(9)}${"khớp fresh".padStart(12)}${"chỉ độ sáng".padStart(13)}${"lần chạy".padStart(10)}`)
  for (const { name: label } of STRATEGIES) {
    const r = rows.get(`${motion}|${label}`) ?? []
    out.push(
      `${label.padEnd(30)}${mean(r.map((x) => x.regretRaw)).toFixed(3).padStart(10)}${mean(r.map((x) => x.regretShown)).toFixed(3).padStart(11)}${mean(r.map((x) => x.switchesPer100)).toFixed(1).padStart(9)}${mean(r.map((x) => x.jitterPct)).toFixed(2).padStart(9)}${(motion === "pan" ? "-" : mean(r.map((x) => x.driftPct)).toFixed(2)).padStart(9)}${mean(r.map((x) => x.agreement)).toFixed(2).padStart(12)}${`${(mean(r.map((x) => x.lumaOnly)) * 100).toFixed(0)}%`.padStart(13)}${mean(r.map((x) => x.runs)).toFixed(1).padStart(10)}`
    )
  }
}
// So cặp theo từng ảnh: tracked − stale (âm = bù chuyển động tốt hơn). Chỉ có 8 ảnh nên đọc kèm sai số chuẩn, đừng đọc riêng trung bình.
out.push("")
out.push(`So cặp theo ảnh, tracked − stale (âm = bù tốt hơn); trung bình ± sai số chuẩn (n=${images.length}), và số ảnh mà tracked tốt hơn:`)
for (const motion of motions)
  for (const every of [5, 8, 12]) {
    const t = rows.get(`${motion}|tracked mỗi ${every} khung`) ?? []
    const st = rows.get(`${motion}|stale   mỗi ${every} khung`) ?? []
    const cell = (pick: (r: Row) => number): string => {
      const d = t.map((r, i) => pick(r) - pick(st[i] as Row))
      const m = mean(d)
      const se = Math.sqrt(d.reduce((a, v) => a + (v - m) ** 2, 0) / Math.max(1, d.length - 1)) / Math.sqrt(d.length)
      return `${m >= 0 ? "+" : ""}${m.toFixed(3)} ± ${se.toFixed(3)} (${d.filter((v) => v < 0).length}/${d.length})`
    }
    out.push(`  ${motion.padEnd(9)} mỗi ${String(every).padStart(2)}: tiếc thô ${cell((r) => r.regretRaw).padEnd(24)} tiếc hiện ${cell((r) => r.regretShown)}`)
  }
out.push("")
out.push("Ước lượng độ dịch so với tư thế thật (điểm ảnh ở 96×128; sai số = max(|dx|,|dy|); chỉ tính khi dịch thật ≤ 9 px):")
for (const motion of motions) {
  const e = shiftErr[motion] ?? []
  if (e.length === 0) continue
  out.push(`  ${motion.padEnd(9)} n=${e.length}  sai số trung bình ${mean(e).toFixed(2)} px, trong 1 px ${((e.filter((v) => v <= 1).length / e.length) * 100).toFixed(0)}%, trong 2 px ${((e.filter((v) => v <= 2).length / e.length) * 100).toFixed(0)}%, lớn nhất ${Math.max(...e).toFixed(1)}`)
}
// hiệu chỉnh ngưỡng đổi cảnh: cost cùng cảnh vs khác cảnh
const names = [...new Set([...firstFrames.keys()].map((k) => k.split("|")[0] as string))]
const cross: number[] = []
for (let i = 0; i < names.length; i++)
  for (let j = 0; j < names.length; j++) {
    if (i === j) continue
    const a = firstFrames.get(`${names[i]}|still`)
    const b = firstFrames.get(`${names[j]}|still`)
    if (a !== undefined && b !== undefined) cross.push(estimateShift(a, b).cost)
  }
out.push("")
const crossText = cross.length < 2 ? "khác cảnh: chưa đo (cần ít nhất 2 ảnh)" : `khác cảnh (${cross.length} cặp) nhỏ nhất ${Math.min(...cross).toFixed(1)}, p5 ${q(cross, 0.05).toFixed(1)}, p50 ${q(cross, 0.5).toFixed(1)}`
out.push(`Độ lệch sau khi dịch (cost): cùng cảnh p50 ${q(sameCost, 0.5).toFixed(1)}, p95 ${q(sameCost, 0.95).toFixed(1)}, lớn nhất ${Math.max(...sameCost).toFixed(1)}; ${crossText}. Ngưỡng đổi cảnh mặc định: 24.`)
const text = out.join("\n")
console.log(`\n${text}`)
await Bun.write(`${outDir}video-results-latency${LATENCY}.txt`, `${text}\n`)
