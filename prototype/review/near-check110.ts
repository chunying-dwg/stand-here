// Kiểm hồi quy của "không có chỗ đứng → khung nửa người sát máy" (suggest.ts: nearShotFallback) trên 110 ảnh Commons (cảnh đủ loại, có người lẫn không người).
// Câu hỏi: khung mới có đổi nhầm ở ảnh CÓ đất để đứng không? Ảnh bị đổi là ảnh thế nào (theo nhãn của mô hình: tỉ lệ đất đứng được, nước)?
// Đất = nhãn phân vùng (work/e110-segment.json) giao độ sâu, như app. Kết quả độ sâu được giữ ở work/e110-both.json.
// Chạy: cd prototype && bun run review/near-check110.ts      (cần work/e110-input.json, work/e110-segment.json: xem regress110.ts)
import { RawImage } from "@huggingface/transformers"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import sharp from "sharp"
import { base64ToBytes } from "../../src/capture/base64"
import { downscaleLuma } from "../../src/capture/downscale"
import { rgbaToFrame } from "../../src/capture/luma"
import {
  analyzeFrame,
  DEEPLAB_ADE20K_32,
  groundGridFromLabels,
  type Rect,
  SHOT_PRESETS,
} from "../../src/engine"
import { groundFromCloseness } from "../../src/scene"
import { DepthRunner } from "../depth-run"

const DIR = new URL("./", import.meta.url).pathname
const OUT = `${DIR}out/`
mkdirSync(OUT, { recursive: true })
const FRAMES = new URL("../eval/data/frames/", import.meta.url).pathname
const GW = 96
const GH = 128
const manifest = JSON.parse(
  readFileSync(new URL("../eval/data/manifest.json", import.meta.url), "utf8")
) as { items?: { id: string }[] } | { id: string }[]
const ids = (Array.isArray(manifest) ? manifest : (manifest.items ?? [])).map((m) => m.id)
const input = JSON.parse(readFileSync(`${DIR}work/e110-input.json`, "utf8")) as Record<
  string,
  string
>
const seg = JSON.parse(readFileSync(`${DIR}work/e110-segment.json`, "utf8")) as Record<
  string,
  { type: string; width: number; height: number; data: string }
>

type Cached = { closeness: number[]; ground: number[] }
const CACHE = `${DIR}work/e110-both.json`
const cache: Record<string, Cached> = existsSync(CACHE)
  ? (JSON.parse(readFileSync(CACHE, "utf8")) as Record<string, Cached>)
  : {}
let depth: DepthRunner | null = null
const WATER = new Set([22, 27])
const STAND = new Set(DEEPLAB_ADE20K_32.standable ?? [])
const share = (labels: Uint8Array, pred: (l: number) => boolean) =>
  labels.reduce((n, l) => n + (pred(l) ? 1 : 0), 0) / labels.length

type Row = {
  id: string
  landShare: number
  waterShare: number
  modes: Record<string, { near: boolean; before: Rect; after: Rect }>
}
const rows: Row[] = []
for (const id of ids) {
  const r = seg[id]
  if (r === undefined || r.type !== "labels") continue
  const { data, info } = await sharp(Buffer.from(input[id] as string, "base64"))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const frame = downscaleLuma(rgbaToFrame(new Uint8Array(data), info.width, info.height), GW, GH)
  const labels = base64ToBytes(r.data)
  let entry = cache[id]
  if (entry === undefined) {
    depth ??= await DepthRunner.load({ model: "model_int8", width: 252 })
    const closeness = await depth.closeness(
      new RawImage(new Uint8ClampedArray(data), info.width, info.height, 4).rgb(),
      GW,
      GH
    )
    const segGround = groundGridFromLabels(
      { width: r.width, height: r.height, labels },
      DEEPLAB_ADE20K_32,
      GW,
      GH
    ) as Float32Array
    const depthGround = groundFromCloseness(closeness, GW, GH)
    const ground =
      depthGround === null
        ? segGround
        : Float32Array.from(segGround, (v, i) => Math.min(v, depthGround[i] as number))
    entry = { closeness: Array.from(closeness), ground: Array.from(ground) }
    cache[id] = entry
  }
  const scene = {
    width: GW,
    height: GH,
    closeness: Float32Array.from(entry.closeness),
    ground: Float32Array.from(entry.ground),
  }
  const modes: Row["modes"] = {}
  for (const [mode, horizonY] of [
    ["tudo", undefined],
    ["chantroi", 0.5],
  ] as const) {
    const opts = {
      shot: "full" as const,
      rule: "auto" as const,
      scene,
      ...(horizonY === undefined ? {} : { horizonY }),
    }
    const before = analyzeFrame(frame, { ...opts, subjectAspect: SHOT_PRESETS.full.subjectAspect })
    const after = analyzeFrame(frame, opts)
    modes[mode] = {
      near: after.best.hints.some((h) => h.code === "stand-close"),
      before: before.best.rect,
      after: after.best.rect,
    }
  }
  rows.push({
    id,
    landShare: share(labels, (l) => STAND.has(l)),
    waterShare: share(labels, (l) => WATER.has(l)),
    modes,
  })
}
writeFileSync(CACHE, JSON.stringify(cache))
writeFileSync(`${OUT}near110.json`, JSON.stringify(rows, null, 1))

const pct = (x: number) => `${(x * 100).toFixed(0)}%`
const moved = (a: Rect, b: Rect) => Math.hypot(a.x - b.x, a.y - b.y, a.w - b.w, a.h - b.h) > 0.02
console.log(`${rows.length} ảnh`)
for (const mode of ["tudo", "chantroi"]) {
  const near = rows.filter((r) => r.modes[mode]?.near)
  const rest = rows.filter((r) => !r.modes[mode]?.near)
  const withLand = rows.filter((r) => r.landShare >= 0.1)
  console.log(`\n== ${mode === "tudo" ? "khung tự do" : "chân trời 0,5"} ==`)
  console.log(`đổi sang nửa người sát máy: ${near.length}/${rows.length}`)
  console.log(
    `  trong số đó tỉ lệ đất theo nhãn: trung vị ${pct([...near].map((r) => r.landShare).sort((a, b) => a - b)[Math.floor(near.length / 2)] ?? 0)}, lớn nhất ${pct(Math.max(0, ...near.map((r) => r.landShare)))}`
  )
  console.log(
    `  ảnh có ≥10% đất (${withLand.length} ảnh) bị đổi: ${withLand.filter((r) => r.modes[mode]?.near).length}`
  )
  console.log(
    `  ảnh KHÔNG đổi mà khung khác engine cũ: ${rest.filter((r) => moved(r.modes[mode]?.before as Rect, r.modes[mode]?.after as Rect)).length}/${rest.length}`
  )
  const flagged = near.filter((r) => r.landShare >= 0.1)
  if (flagged.length > 0)
    console.log(
      `  cần xem: ${flagged.map((r) => `${r.id} (đất ${pct(r.landShare)}, nước ${pct(r.waterShare)})`).join(", ")}`
    )
}
