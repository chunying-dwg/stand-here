// Đánh giá tính năng "ảnh nền" trên ảnh GIỮ NGUYÊN tỉ lệ, đúng đường app dùng khi người dùng tải ảnh lên:
// ảnh thu nhỏ (cạnh dài 320) → `imageCaptureFromJpeg` → độ sâu thật (onnxruntime) + phân vùng thật (trang WebView của app chạy trong Chrome) → `analyzeBackground`.
// Không có đường chân trời (ảnh tải lên không có góc máy) nên engine chạy ở chế độ tự do. So hai khung trên cùng ảnh: ĐỎ = chưa có mô hình (chỉ ánh sáng và bố cục),
// VÀNG = có mô hình. Số đo: dải chân của khung (10% dưới, 60% giữa theo chiều ngang) có bao nhiêu % là chỗ đứng được / là nước theo NHÃN phân vùng.
// Chạy: cd prototype && bun run review/background-eval-prep.ts && SEG_IN=work/background-input.json SEG_OUT=work/background-segment.json node review/segment-native.mjs && bun run review/background-eval.ts
//   Biến môi trường: SHOT=full|half|portrait (mặc định full), RULE=auto|center|thirds|golden (mặc định auto)
import { RawImage } from "@huggingface/transformers"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import sharp from "sharp"
import {
  analyzeBackground,
  type BackgroundModels,
  hasNoStandingPlace,
  NO_MODELS,
} from "../../src/background/background-analysis"
import { base64ToBytes } from "../../src/capture/base64"
import { imageCaptureFromJpeg } from "../../src/capture/image-frame"
import {
  DEEPLAB_ADE20K_32,
  isLineRule,
  type LabelGrid,
  nearestHeadLine,
  type Rect,
  type RuleStyle,
  type ShotStyle,
} from "../../src/engine"
import { DepthRunner } from "../depth-run"

const DIR = new URL("./", import.meta.url).pathname
const OUT = `${DIR}out/`
mkdirSync(OUT, { recursive: true })
const SHOT = (process.env.SHOT ?? "full") as ShotStyle
const RULE = (process.env.RULE ?? "auto") as RuleStyle
const CACHE = `${DIR}work/background-depth.json`
const STAND = new Set(DEEPLAB_ADE20K_32.standable ?? [])
const WATER = new Set(
  Object.entries(DEEPLAB_ADE20K_32.kinds)
    .filter(([, kind]) => kind === "water")
    .map(([label]) => Number(label))
)

const manifest = JSON.parse(readFileSync(`${DIR}manifest.json`, "utf8")) as {
  items: { id: string; label: string; title: string }[]
}
const labelOf = new Map(manifest.items.map((item) => [item.id, item.label]))
const input = JSON.parse(readFileSync(`${DIR}work/background-input.json`, "utf8")) as Record<
  string,
  { b64: string; w: number; h: number }
>
const segOut = JSON.parse(readFileSync(`${DIR}work/background-segment.json`, "utf8")) as Record<
  string,
  { type: string; width: number; height: number; data: string }
>
const cache: Record<string, number[]> = existsSync(CACHE)
  ? (JSON.parse(readFileSync(CACHE, "utf8")) as Record<string, number[]>)
  : {}
let depth: DepthRunner | null = null

/** % của dải chân (10% dưới của khung, 60% giữa theo chiều ngang) có nhãn thuộc `set`. Nhãn ở cỡ lưới phân vùng, lấy mẫu theo tọa độ chuẩn hóa. */
function stripShare(rect: Rect, labels: LabelGrid, set: ReadonlySet<number>): number {
  const y0 = Math.max(0, Math.floor((rect.y + rect.h * 0.9) * labels.height))
  const y1 = Math.min(labels.height, Math.max(y0 + 1, Math.ceil((rect.y + rect.h) * labels.height)))
  const x0 = Math.floor((rect.x + rect.w * 0.2) * labels.width)
  const x1 = Math.max(x0 + 1, Math.ceil((rect.x + rect.w * 0.8) * labels.width))
  let n = 0
  let hit = 0
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      n++
      if (set.has(labels.labels[y * labels.width + x] as number)) hit++
    }
  return n === 0 ? 0 : hit / n
}

type Row = {
  id: string
  label: string
  w: number
  h: number
  without: Rect
  withModels: Rect
  standWithout: number
  standWith: number
  waterWithout: number
  waterWith: number
  moved: boolean
  /** Ảnh bị báo "không có chỗ nào đứng được" (hasNoStandingPlace). */
  noPlace: boolean
  jpeg: Buffer
}
const rows: Row[] = []
for (const [id, entry] of Object.entries(input)) {
  const jpeg = Buffer.from(entry.b64, "base64")
  const { frame } = imageCaptureFromJpeg(entry.b64)
  const seg = segOut[id]
  if (seg === undefined || seg.type !== "labels") throw new Error(`thiếu phân vùng của ${id}`)
  const labels: LabelGrid = {
    width: seg.width,
    height: seg.height,
    labels: base64ToBytes(seg.data),
  }
  let closeness = cache[id]
  if (closeness === undefined) {
    depth ??= await DepthRunner.load({ model: "model_int8", width: 252 })
    const { data, info } = await sharp(jpeg)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    closeness = Array.from(
      await depth.closeness(
        new RawImage(new Uint8ClampedArray(data), info.width, info.height, 4).rgb(),
        frame.width,
        frame.height
      )
    )
    cache[id] = closeness
  }
  const models: BackgroundModels = {
    depth: { width: frame.width, height: frame.height, closeness: Float32Array.from(closeness) },
    labels,
  }
  const without = analyzeBackground(frame, NO_MODELS, { shot: SHOT, rule: RULE }).best.rect
  const withModels = analyzeBackground(frame, models, { shot: SHOT, rule: RULE }).best.rect
  const moved =
    Math.abs(without.x - withModels.x) +
      Math.abs(without.y - withModels.y) +
      Math.abs(without.w - withModels.w) +
      Math.abs(without.h - withModels.h) >
    0.02
  rows.push({
    id,
    label: labelOf.get(id) ?? "",
    w: frame.width,
    h: frame.height,
    without,
    withModels,
    standWithout: stripShare(without, labels, STAND),
    standWith: stripShare(withModels, labels, STAND),
    waterWithout: stripShare(without, labels, WATER),
    waterWith: stripShare(withModels, labels, WATER),
    moved,
    noPlace: hasNoStandingPlace(frame, models),
    jpeg,
  })
}
writeFileSync(CACHE, JSON.stringify(cache))

const pct = (v: number) => `${Math.round(v * 100)}%`.padStart(4)
console.log(
  `kiểu ${SHOT}, bố cục ${RULE}: dải chân của khung theo nhãn phân vùng (đứng được / nước), chưa có mô hình → có mô hình`
)
for (const r of rows)
  console.log(
    `${r.id.slice(0, 2)} ${r.label.padEnd(10)} ${String(r.w).padStart(3)}×${r.h}  đầu ${pct(r.withModels.y)} cao ${pct(r.withModels.h)}  đứng được ${pct(r.standWithout)} → ${pct(r.standWith)}   nước ${pct(r.waterWithout)} → ${pct(r.waterWith)}   ${r.moved ? "ĐỔI CHỖ" : "giữ    "}  ${r.noPlace ? "BÁO: không có chỗ đứng" : ""}`
  )
const mean = (f: (r: Row) => number) => rows.reduce((s, r) => s + f(r), 0) / rows.length
console.log(
  `trung bình đứng được: ${pct(mean((r) => r.standWithout))} → ${pct(mean((r) => r.standWith))}; nước: ${pct(mean((r) => r.waterWithout))} → ${pct(mean((r) => r.waterWith))}`
)
const overWater = (key: "waterWithout" | "waterWith") => rows.filter((r) => r[key] >= 0.3).length
console.log(
  `khung có ≥30% dải chân là nước: ${overWater("waterWithout")}/${rows.length} → ${overWater("waterWith")}/${rows.length}; khung đổi chỗ: ${rows.filter((r) => r.moved).length}/${rows.length}`
)
const poor = (key: "standWithout" | "standWith") => rows.filter((r) => r[key] < 0.5).length
console.log(
  `khung có dưới 50% dải chân là chỗ đứng được: ${poor("standWithout")}/${rows.length} → ${poor("standWith")}/${rows.length}`
)

if (isLineRule(RULE)) {
  // Luật đường dọc: đầu (đỉnh khung) phải chạm một đường ngang của luật. Ảnh bị báo "không có chỗ đứng" dùng khung sát máy, tính riêng.
  const normal = rows.filter((r) => !r.noPlace)
  const onLine = normal.filter((r) => nearestHeadLine(r.withModels.y, RULE).distance <= 0.04)
  const heights = normal.map((r) => r.withModels.h).sort((a, b) => a - b)
  console.log(
    `đầu chạm đường ngang của luật (lệch ≤ 0,04): ${onLine.length}/${normal.length} ảnh có chỗ đứng; cao khung nhỏ nhất ${pct(heights[0] ?? 0).trim()}, trung vị ${pct(heights[heights.length >> 1] ?? 0).trim()}, lớn nhất ${pct(heights[heights.length - 1] ?? 0).trim()}`
  )
}
const flagged = rows.filter((r) => r.noPlace)
console.log(
  `ảnh bị báo "không có chỗ đứng": ${flagged.length}/${rows.length} (${flagged.map((r) => r.id.slice(0, 2)).join(", ")})`
)

// Tấm ảnh so sánh: mỗi ảnh hai ô (đỏ = chưa có mô hình, vàng = có mô hình), 6 ảnh một tấm.
const PER_SHEET = 6
const PANEL = 320
const rectSvg = (r: Rect, w: number, h: number, color: string, text: string) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect x="${r.x * w}" y="${r.y * h}" width="${r.w * w}" height="${r.h * h}" rx="10" fill="none" stroke="${color}" stroke-width="4"/><rect x="0" y="0" width="${w}" height="20" fill="rgba(0,0,0,0.6)"/><text x="4" y="15" font-size="14" fill="#fff" font-family="Helvetica">${text}</text></svg>`
  )
for (let start = 0, sheet = 1; start < rows.length; start += PER_SHEET, sheet++) {
  const group = rows.slice(start, start + PER_SHEET)
  const layers: sharp.OverlayOptions[] = []
  for (const [i, r] of group.entries()) {
    const meta = await sharp(r.jpeg).metadata()
    const w = meta.width ?? PANEL
    const h = meta.height ?? PANEL
    const left = (i % 2) * (PANEL * 2 + 24)
    const top = Math.floor(i / 2) * (PANEL + 8)
    for (const [k, rect, color, note] of [
      [
        0,
        r.without,
        "#ff4040",
        `${r.id.slice(0, 2)} ${r.label}: chưa có mô hình, nước ${pct(r.waterWithout).trim()}`,
      ],
      [
        1,
        r.withModels,
        "#ffd23f",
        `có mô hình, nước ${pct(r.waterWith).trim()}${r.moved ? "" : " (giữ)"}`,
      ],
    ] as const) {
      const panel = await sharp(r.jpeg)
        .composite([{ input: rectSvg(rect, w, h, color, note) }])
        .png()
        .toBuffer()
      layers.push({ input: panel, left: left + k * (PANEL + 4), top })
    }
  }
  const width = PANEL * 4 + 24 + 8
  const height = Math.ceil(group.length / 2) * (PANEL + 8)
  const file = `${OUT}background-${SHOT}-${RULE}-${sheet}.png`
  await sharp({ create: { width, height, channels: 3, background: "#111" } })
    .composite(layers)
    .png()
    .toFile(file)
  console.log("ảnh:", file)
}
