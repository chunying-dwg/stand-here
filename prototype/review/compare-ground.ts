// So ba cách lấy "đất đứng được" cho engine, trên các ảnh đã tải về:
//   depth = chỉ suy từ độ sâu (cách hiện tại của app), seg = chỉ từ nhãn phân vùng (trang phân vùng THẬT chạy trong Chrome, segment.mjs), both = cả hai cùng đúng.
// Vẽ ba khung lên mỗi ảnh (đỏ = depth, xanh lơ = seg, vàng = both) và đếm bao nhiêu khung có chân trên chỗ mô hình gọi là nước / không đứng được.
// Chạy: cd prototype && bun run review/compare-ground.ts   (cần work/detect-input.json, work/detect-output.json, work/segment-output.json, work/frames/*.png)
// Kết quả: review/out/compare-N.png (5 cột × 2 hàng mỗi tờ), review/out/compare.json
import { RawImage } from "@huggingface/transformers"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import sharp from "sharp"
import { downscaleLuma } from "../../src/capture/downscale"
import { rgbaToFrame } from "../../src/capture/luma"
import { largestPerson, type PersonBox } from "../../src/detector/protocol"
import {
  analyzeFrame,
  DEEPLAB_ADE20K_32,
  DEFAULT_SHOT,
  groundGridFromLabels,
  type LabelGrid,
  type Rect,
} from "../../src/engine"
import { composeScene, groundFromCloseness } from "../../src/scene"
import { base64ToBytes } from "../../src/capture/base64"
import { DepthRunner } from "../depth-run"

const DIR = new URL("./", import.meta.url).pathname
const OUT = `${DIR}out/`
mkdirSync(OUT, { recursive: true })
const GW = 96
const GH = 128
const W = 480
const H = 640

type Item = { id: string; kind: string }
const manifest = JSON.parse(readFileSync(`${DIR}manifest.json`, "utf8")) as { items: Item[] }
const detectInput = JSON.parse(readFileSync(`${DIR}work/detect-input.json`, "utf8")) as Record<
  string,
  string
>
const detectOutput = JSON.parse(readFileSync(`${DIR}work/detect-output.json`, "utf8")) as Record<
  string,
  { type: string; people?: PersonBox[] }
>
const segOutput = JSON.parse(readFileSync(`${DIR}work/segment-output.json`, "utf8")) as Record<
  string,
  { type: string; width: number; height: number; data: string }
>
const depth = await DepthRunner.load({ model: "model_int8", width: 252 })

const WATER = new Set([22, 27])
/** Tỉ lệ ô trong dải chân của khung (10% đáy, bỏ 20% mỗi bên: đúng như engine) thỏa `pred(nhãn)`. */
function feetFraction(labels: Uint8Array, r: Rect, pred: (label: number) => boolean): number {
  const y0 = Math.max(0, Math.floor((r.y + r.h * 0.9) * GH))
  const y1 = Math.min(GH, Math.ceil((r.y + r.h) * GH))
  const x0 = Math.floor((r.x + r.w * 0.2) * GW)
  const x1 = Math.ceil((r.x + r.w * 0.8) * GW)
  let n = 0
  let hit = 0
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      n++
      if (pred(labels[y * GW + x] as number)) hit++
    }
  return n === 0 ? 0 : hit / n
}
const standable = new Set(DEEPLAB_ADE20K_32.standable ?? [])

type Row = {
  id: string
  kind: string
  depth: Rect
  seg: Rect
  both: Rect
  water: Record<string, number>
  stand: Record<string, number>
  hasDepthGround: boolean
}
const rows: Row[] = []
for (const item of manifest.items) {
  const jpeg = Buffer.from(detectInput[item.id] as string, "base64")
  const { data, info } = await sharp(jpeg).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const frame = downscaleLuma(rgbaToFrame(new Uint8Array(data), info.width, info.height), GW, GH)
  const out = detectOutput[item.id]
  const found = out?.type === "result" ? largestPerson(out.people ?? []) : null
  const subject = found === null ? null : found.box
  const closeness = await depth.closeness(
    new RawImage(new Uint8ClampedArray(data), info.width, info.height, 4).rgb(),
    GW,
    GH
  )
  const depthGround = groundFromCloseness(closeness, GW, GH)
  const seg = segOutput[item.id]
  if (seg === undefined || seg.type !== "labels")
    throw new Error(`thiếu kết quả phân vùng của ${item.id}`)
  const labels: LabelGrid = {
    width: seg.width,
    height: seg.height,
    labels: base64ToBytes(seg.data),
  }
  const segGround = groundGridFromLabels(labels, DEEPLAB_ADE20K_32, GW, GH)
  if (segGround === null) throw new Error("bảng lớp không có lớp đứng được")
  const both =
    depthGround === null
      ? segGround
      : Float32Array.from(segGround, (v, i) => Math.min(v, depthGround[i] as number))
  const run = (ground: Float32Array | null): Rect => {
    const scene = composeScene(
      frame,
      { width: GW, height: GH, closeness, ...(ground === null ? {} : { ground }) },
      subject
    )
    return analyzeFrame(frame, {
      shot: DEFAULT_SHOT,
      rule: "auto",
      ...(scene === null ? {} : { scene }),
    }).best.rect
  }
  const rect = { depth: run(depthGround), seg: run(segGround), both: run(both) }
  const water: Record<string, number> = {}
  const stand: Record<string, number> = {}
  for (const k of ["depth", "seg", "both"] as const) {
    water[k] = feetFraction(labels.labels as Uint8Array, rect[k], (l) => WATER.has(l))
    stand[k] = feetFraction(labels.labels as Uint8Array, rect[k], (l) => standable.has(l))
  }
  rows.push({
    id: item.id,
    kind: item.kind,
    ...rect,
    water,
    stand,
    hasDepthGround: depthGround !== null,
  })

  const box = (r: Rect, color: string, w: number) =>
    `<rect x="${r.x * W}" y="${r.y * H}" width="${r.w * W}" height="${r.h * H}" rx="14" fill="none" stroke="${color}" stroke-width="${w}"/>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${box(rect.depth, "#ff3b30", 5)}${box(rect.seg, "#00e5ff", 5)}${box(rect.both, "#ffd23f", 3)}
  <rect x="0" y="0" width="${W}" height="30" fill="black" fill-opacity="0.6"/><text x="8" y="21" font-family="Helvetica, Arial, sans-serif" font-size="17" fill="white">${item.id}</text>
  <text x="${W - 8}" y="21" text-anchor="end" font-family="Helvetica, Arial, sans-serif" font-size="15" fill="#ff6b60">depth <tspan fill="#00e5ff">seg</tspan> <tspan fill="#ffd23f">both</tspan></text></svg>`
  await sharp(`${DIR}work/frames/${item.id}.png`)
    .composite([{ input: Buffer.from(svg) }])
    .png()
    .toFile(`${OUT}compare-${item.id}.png`)
}
writeFileSync(`${OUT}compare.json`, JSON.stringify(rows, null, 1))

const TW = 240
const TH = 320
for (const [name, set] of [
  ["scene", rows.filter((r) => r.kind === "scene")],
  ["person", rows.filter((r) => r.kind !== "scene")],
] as const) {
  for (let s = 0; s * 10 < set.length; s++) {
    const chunk = set.slice(s * 10, s * 10 + 10)
    const tiles = await Promise.all(
      chunk.map(async (r, i) => ({
        input: await sharp(`${OUT}compare-${r.id}.png`).resize(TW, TH).png().toBuffer(),
        left: (i % 5) * TW,
        top: Math.floor(i / 5) * TH,
      }))
    )
    await sharp({ create: { width: TW * 5, height: TH * 2, channels: 3, background: "#222" } })
      .composite(tiles)
      .png()
      .toFile(`${OUT}compare-${name}-${s + 1}.png`)
  }
}

const scenes = rows.filter((r) => r.kind === "scene")
const n = scenes.length
console.log(`${n} cảnh không người. Chân khung (dải chân) theo nhãn của mô hình:`)
for (const k of ["depth", "seg", "both"] as const) {
  const inWater = scenes.filter((r) => (r.water[k] as number) >= 0.3).length
  const notStand = scenes.filter((r) => (r.stand[k] as number) < 0.7).length
  console.log(
    `  ${k.padEnd(6)} chân có ≥30% là nước: ${inWater}/${n};  chân đứng được < 70% (engine phạt): ${notStand}/${n}`
  )
}
const moved = (a: Rect, b: Rect) =>
  Math.hypot(a.x + a.w / 2 - (b.x + b.w / 2), a.y + a.h - (b.y + b.h)) > 0.05
console.log(
  `khung đổi so với chỉ-độ-sâu: seg ${scenes.filter((r) => moved(r.depth, r.seg)).length}/${n}, both ${scenes.filter((r) => moved(r.depth, r.both)).length}/${n}`
)
console.log(
  `ảnh cảnh không có đất từ độ sâu: ${scenes.filter((r) => !r.hasDepthGround).length}/${n}`
)
