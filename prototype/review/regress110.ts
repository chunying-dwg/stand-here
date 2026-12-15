// Kiểm hồi quy trên 110 ảnh Commons của bộ đánh giá (cảnh đủ loại, trong nhà lẫn ngoài phố): cách lấy đất "cả hai cùng đúng" có làm khung tệ đi so với chỉ-độ-sâu không?
// Hai bước: `bun run review/regress110.ts prep` (dựng ảnh 240×320 JPEG q0,8 như app, ghi work/e110-input.json), rồi
// `SEG_IN=work/e110-input.json SEG_OUT=work/e110-segment.json node review/segment.mjs`, rồi `bun run review/regress110.ts run`.
// Đo bằng chính nhãn của mô hình (vòng tròn với seg/both, nên chỉ để so hồi quy, không phải bằng chứng chất lượng).
import { RawImage } from "@huggingface/transformers"
import { readFileSync, writeFileSync } from "node:fs"
import sharp from "sharp"
import { base64ToBytes } from "../../src/capture/base64"
import { downscaleLuma } from "../../src/capture/downscale"
import { rgbaToFrame } from "../../src/capture/luma"
import { analyzeFrame, DEEPLAB_ADE20K_32, DEFAULT_SHOT, groundGridFromLabels, type Rect } from "../../src/engine"
import { composeScene, groundFromCloseness } from "../../src/scene"
import { DepthRunner } from "../depth-run"

const DIR = new URL("./", import.meta.url).pathname
const FRAMES = new URL("../eval/data/frames/", import.meta.url).pathname
const GW = 96
const GH = 128
const manifest = JSON.parse(readFileSync(new URL("../eval/data/manifest.json", import.meta.url), "utf8")) as { items?: { id: string }[] } | { id: string }[]
const ids = (Array.isArray(manifest) ? manifest : (manifest.items ?? [])).map((m) => m.id)

if (process.argv[2] === "prep") {
  const out: Record<string, string> = {}
  for (const id of ids) {
    const big = await sharp(`${FRAMES}${id}.jpg`).resize(240, 320).jpeg({ quality: 80 }).toBuffer()
    out[id] = big.toString("base64")
  }
  writeFileSync(`${DIR}work/e110-input.json`, JSON.stringify(out))
  console.log(`đã dựng ${ids.length} ảnh`)
} else {
  const input = JSON.parse(readFileSync(`${DIR}work/e110-input.json`, "utf8")) as Record<string, string>
  const seg = JSON.parse(readFileSync(`${DIR}work/e110-segment.json`, "utf8")) as Record<string, { type: string; width: number; height: number; data: string }>
  const depth = await DepthRunner.load({ model: "model_int8", width: 252 })
  const WATER = new Set([22, 27])
  const standable = new Set(DEEPLAB_ADE20K_32.standable ?? [])
  const feet = (labels: Uint8Array, r: Rect, pred: (l: number) => boolean) => {
    const y0 = Math.max(0, Math.floor((r.y + r.h * 0.9) * GH)), y1 = Math.min(GH, Math.ceil((r.y + r.h) * GH))
    const x0 = Math.floor((r.x + r.w * 0.2) * GW), x1 = Math.ceil((r.x + r.w * 0.8) * GW)
    let n = 0, hit = 0
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { n++; if (pred(labels[y * GW + x] as number)) hit++ }
    return n === 0 ? 0 : hit / n
  }
  const stats: Record<string, { water: number; notStand: number; lowStandAmongLand: number }> = { depth: { water: 0, notStand: 0, lowStandAmongLand: 0 }, seg: { water: 0, notStand: 0, lowStandAmongLand: 0 }, both: { water: 0, notStand: 0, lowStandAmongLand: 0 } }
  let n = 0, withLand = 0, noDepthGround = 0
  const moved: Record<string, number> = { seg: 0, both: 0 }
  const changed: { id: string; depth: Rect; both: Rect }[] = []
  for (const id of ids) {
    const r = seg[id]
    if (r === undefined || r.type !== "labels") { console.log("thiếu", id); continue }
    const { data, info } = await sharp(Buffer.from(input[id] as string, "base64")).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    const frame = downscaleLuma(rgbaToFrame(new Uint8Array(data), info.width, info.height), GW, GH)
    const closeness = await depth.closeness(new RawImage(new Uint8ClampedArray(data), info.width, info.height, 4).rgb(), GW, GH)
    const labels = base64ToBytes(r.data)
    const segGround = groundGridFromLabels({ width: r.width, height: r.height, labels }, DEEPLAB_ADE20K_32, GW, GH) as Float32Array
    const depthGround = groundFromCloseness(closeness, GW, GH)
    if (depthGround === null) noDepthGround++
    const both = depthGround === null ? segGround : Float32Array.from(segGround, (v, i) => Math.min(v, depthGround[i] as number))
    const run = (ground: Float32Array | null): Rect => {
      const scene = composeScene(frame, { width: GW, height: GH, closeness, ...(ground === null ? {} : { ground }) }, null)
      return analyzeFrame(frame, { shot: DEFAULT_SHOT, rule: "auto", ...(scene === null ? {} : { scene }) }).best.rect
    }
    const rect = { depth: run(depthGround), seg: run(segGround), both: run(both) }
    // ảnh "có đất" theo nhãn: ≥10% diện tích ảnh là lớp đứng được
    let land = 0
    for (let i = 0; i < labels.length; i++) if (standable.has(labels[i] as number)) land++
    const hasLand = land / labels.length >= 0.1
    n++
    if (hasLand) withLand++
    for (const k of ["depth", "seg", "both"] as const) {
      const s = stats[k] as { water: number; notStand: number; lowStandAmongLand: number }
      if (feet(labels, rect[k], (l) => WATER.has(l)) >= 0.3) s.water++
      const st = feet(labels, rect[k], (l) => standable.has(l))
      if (st < 0.7) s.notStand++
      if (hasLand && st < 0.7) s.lowStandAmongLand++
    }
    const mv = (a: Rect, b: Rect) => Math.hypot(a.x + a.w / 2 - (b.x + b.w / 2), a.y + a.h - (b.y + b.h)) > 0.05
    if (mv(rect.depth, rect.seg)) moved.seg = (moved.seg as number) + 1
    if (mv(rect.depth, rect.both)) {
      moved.both = (moved.both as number) + 1
      changed.push({ id, depth: rect.depth, both: rect.both })
    }
  }
  console.log(`${n} ảnh; ${withLand} ảnh có ≥10% đất theo nhãn; ${noDepthGround} ảnh không có đất từ độ sâu`)
  for (const k of ["depth", "seg", "both"] as const) {
    const s = stats[k] as { water: number; notStand: number; lowStandAmongLand: number }
    console.log(`  ${k.padEnd(6)} chân ≥30% nước: ${String(s.water).padStart(3)};  chân đứng được <70%: ${String(s.notStand).padStart(3)} (trong ảnh có đất: ${s.lowStandAmongLand}/${withLand})`)
  }
  console.log(`khung đổi so với chỉ-độ-sâu: seg ${moved.seg}/${n}, both ${moved.both}/${n}`)
  // Tờ ảnh các khung đã đổi: đỏ = chỉ độ sâu (cách hiện tại), vàng = cả hai cùng đúng (đề xuất), 5 cột × 2 hàng mỗi tờ.
  const W = 480, H = 640, TW = 240, TH = 320
  const box = (r: Rect, color: string, w: number) => `<rect x="${r.x * W}" y="${r.y * H}" width="${r.w * W}" height="${r.h * H}" rx="14" fill="none" stroke="${color}" stroke-width="${w}"/>`
  const tiles: Buffer[] = []
  for (const c of changed) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${box(c.depth, "#ff3b30", 6)}${box(c.both, "#ffd23f", 5)}<rect width="${W}" height="30" fill="black" fill-opacity="0.6"/><text x="8" y="21" font-family="Helvetica, Arial, sans-serif" font-size="17" fill="white">${c.id}</text></svg>`
    const annotated = await sharp(`${FRAMES}${c.id}.jpg`).resize(W, H).composite([{ input: Buffer.from(svg) }]).png().toBuffer()
    tiles.push(await sharp(annotated).resize(TW, TH).png().toBuffer())
  }
  for (let t = 0; t * 10 < tiles.length; t++) {
    const chunk = tiles.slice(t * 10, t * 10 + 10)
    await sharp({ create: { width: TW * 5, height: TH * 2, channels: 3, background: "#222" } }).composite(chunk.map((input, i) => ({ input, left: (i % 5) * TW, top: Math.floor(i / 5) * TH }))).png().toFile(`${DIR}out/changed110-${t + 1}.png`)
  }
  console.log(`đã vẽ ${tiles.length} khung đổi: out/changed110-1..${Math.ceil(tiles.length / 10)}.png`)
}
