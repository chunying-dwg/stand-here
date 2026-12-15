// Đánh giá các bố cục dựa vào cảnh (đường dẫn, hội tụ, tỏa tâm, đường dọc, đối xứng, khung trong khung) và xoắn ốc vàng trên ảnh thật với phân vùng thật:
// đúng đường app dùng (ảnh thu nhỏ → imageCaptureFromJpeg → nhãn phân vùng → analyzeBackground). Độ sâu chỉ có cho 21 cảnh (đã lưu cache), 110 ảnh Commons và 22 ảnh quán chỉ có nhãn.
// Với mỗi (ảnh, bố cục): engine có tìm thấy cấu trúc không (scene-on / scene-weak / scene-missing), khung ở đâu, và tờ ảnh vẽ chỉ dẫn tìm được + khung để nhìn bằng mắt.
// Chạy: cd prototype && SET=scenes|e110|cafe RULES=leading,converging bun run review/scene-rules-eval.ts   (SHEET=1 để xuất ảnh; SHOT=full|half|portrait)
import { existsSync, mkdirSync, readFileSync } from "node:fs"
import sharp from "sharp"
import {
  analyzeBackground,
  type BackgroundModels,
  hasGroundEvidence,
} from "../../src/background/background-analysis"
import { base64ToBytes } from "../../src/capture/base64"
import { imageCaptureFromJpeg } from "../../src/capture/image-frame"
import type { LabelGrid, Rect, RuleStyle, SceneGuide, ShotStyle } from "../../src/engine"

const DIR = new URL("./", import.meta.url).pathname
const OUT = `${DIR}out/`
mkdirSync(OUT, { recursive: true })
const SET = process.env.SET ?? "scenes"
const SHOT = (process.env.SHOT ?? "full") as ShotStyle
const RULES = (
  process.env.RULES ?? "leading,converging,radial,vertical,symmetry,frame,spiral"
).split(",") as RuleStyle[]
const SHEET = process.env.SHEET === "1"

type SegEntry = { type: string; width: number; height: number; data: string }
const read = <T>(file: string): T => JSON.parse(readFileSync(`${DIR}work/${file}`, "utf8")) as T

const sets: Record<
  string,
  { jpegs: Record<string, string>; seg: Record<string, SegEntry>; depth: boolean }
> = {
  scenes: {
    jpegs: Object.fromEntries(
      Object.entries(read<Record<string, { b64: string }>>("background-input.json")).map(
        ([id, v]) => [id, v.b64]
      )
    ),
    seg: read("background-segment.json"),
    depth: true,
  },
  e110: { jpegs: read("e110-input.json"), seg: read("e110-segment.json"), depth: false },
  cafe: { jpegs: read("cafe-input.json"), seg: read("cafe-segment.json"), depth: false },
}
const data = sets[SET]
if (data === undefined) throw new Error(`SET không hợp lệ: ${SET}`)
const depthCache: Record<string, number[]> = existsSync(`${DIR}work/background-depth.json`)
  ? read("background-depth.json")
  : {}

type Result = {
  id: string
  rule: RuleStyle
  status: "on" | "weak" | "missing" | "grid"
  rect: Rect
  guide: SceneGuide | null
  w: number
  h: number
  jpeg: Buffer
}
const results: Result[] = []
for (const [id, b64] of Object.entries(data.jpegs)) {
  const { frame, detail } = imageCaptureFromJpeg(b64)
  const seg = data.seg[id]
  if (seg === undefined || seg.type !== "labels") continue
  const labels: LabelGrid = {
    width: seg.width,
    height: seg.height,
    labels: base64ToBytes(seg.data),
  }
  const closeness = data.depth ? depthCache[id] : undefined
  const models: BackgroundModels = {
    depth:
      closeness === undefined
        ? null
        : { width: frame.width, height: frame.height, closeness: Float32Array.from(closeness) },
    labels,
  }
  if (!hasGroundEvidence(models)) continue
  const jpeg = Buffer.from(b64, "base64")
  for (const rule of RULES) {
    const best = analyzeBackground(frame, models, { shot: SHOT, rule, ...(detail === undefined ? {} : { detail }) }).best
    const hint = best.hints.find(
      (h) => h.code === "scene-on" || h.code === "scene-weak" || h.code === "scene-missing"
    )
    results.push({
      id,
      rule,
      status:
        hint === undefined
          ? "grid"
          : hint.code === "scene-on"
            ? "on"
            : hint.code === "scene-weak"
              ? "weak"
              : "missing",
      rect: best.rect,
      guide: best.guide ?? null,
      w: frame.width,
      h: frame.height,
      jpeg,
    })
  }
}

console.log(`bộ ${SET}: ${new Set(results.map((r) => r.id)).size} ảnh, kiểu khung ${SHOT}`)
console.log("bố cục       đúng(on)  khớp kém(weak)  thiếu cấu trúc(missing)")
for (const rule of RULES) {
  const mine = results.filter((r) => r.rule === rule)
  const count = (s: Result["status"]) => mine.filter((r) => r.status === s).length
  console.log(
    `${rule.padEnd(12)} ${String(count("on")).padStart(5)} ${String(count("weak")).padStart(12)} ${String(count("missing")).padStart(18)}   (luật lưới: ${count("grid")})`
  )
}

const pctOf = (v: number) => `${Math.round(v * 100)}%`
for (const rule of RULES) {
  const mine = results.filter((r) => r.rule === rule && r.status !== "grid")
  if (mine.length === 0) continue
  console.log(`\n${rule}:`)
  for (const r of mine.slice(0, 60))
    console.log(
      `  ${r.id.padEnd(18)} ${r.status.padEnd(7)} x ${pctOf(r.rect.x + r.rect.w / 2).padStart(4)} đầu ${pctOf(r.rect.y).padStart(4)} cao ${pctOf(r.rect.h).padStart(4)}  ${r.guide === null ? "" : describe(r.guide)}`
    )
}

function describe(g: SceneGuide): string {
  switch (g.kind) {
    case "leading":
      return `${g.lines.length} đường`
    case "converging":
      return `điểm tụ (${pctOf(g.point.x)}, ${pctOf(g.point.y)}) ${g.lines.length} đường`
    case "radial":
      return `tâm (${pctOf(g.point.x)}, ${pctOf(g.point.y)})`
    case "vertical":
      return `${g.xs.length} đường dọc`
    case "symmetry":
      return `trục ${pctOf(g.axis)}`
    case "frame":
      return `${g.boxes.length} ô cửa`
    case "spiral":
      return `mắt (${pctOf(g.eye.x)}, ${pctOf(g.eye.y)})`
  }
}

if (SHEET) {
  const PANEL = 300
  for (const rule of RULES) {
    const mine = results.filter((r) => r.rule === rule)
    const cols = 5
    const rowsN = Math.ceil(mine.length / cols)
    const layers: sharp.OverlayOptions[] = []
    for (const [i, r] of mine.entries()) {
      const svg = guideSvg(r, PANEL)
      const scale = PANEL / Math.max(r.w, r.h)
      const pw = Math.round(r.w * scale)
      const ph = Math.round(r.h * scale)
      const panel = await sharp(r.jpeg)
        .resize(pw, ph)
        .composite([{ input: Buffer.from(svg(pw, ph)) }])
        .png()
        .toBuffer()
      layers.push({
        input: panel,
        left: (i % cols) * (PANEL + 4),
        top: Math.floor(i / cols) * (PANEL + 4),
      })
    }
    const file = `${OUT}scene-${SET}-${rule}.png`
    await sharp({
      create: {
        width: cols * (PANEL + 4),
        height: rowsN * (PANEL + 4),
        channels: 3,
        background: "#111",
      },
    })
      .composite(layers)
      .png()
      .toFile(file)
    console.log("ảnh:", file)
  }
}

function guideSvg(r: Result, _panel: number): (w: number, h: number) => string {
  return (w, h) => {
    const g = r.guide
    const px = (x: number) => x * w
    const py = (y: number) => y * h
    let shapes = ""
    if (g?.kind === "leading" || g?.kind === "converging")
      shapes += g.lines
        .map(
          (l) =>
            `<line x1="${px(l.x1)}" y1="${py(l.y1)}" x2="${px(l.x2)}" y2="${py(l.y2)}" stroke="#35e0ff" stroke-width="2.5"/>`
        )
        .join("")
    if (g?.kind === "converging" || g?.kind === "radial")
      shapes += `<circle cx="${px(g.point.x)}" cy="${py(g.point.y)}" r="7" fill="none" stroke="#ff3df2" stroke-width="3"/>`
    if (g?.kind === "vertical")
      shapes += g.xs
        .map(
          (x) =>
            `<line x1="${px(x)}" y1="0" x2="${px(x)}" y2="${h}" stroke="#35e0ff" stroke-width="2"/>`
        )
        .join("")
    if (g?.kind === "symmetry")
      shapes += `<line x1="${px(g.axis)}" y1="0" x2="${px(g.axis)}" y2="${h}" stroke="#35e0ff" stroke-width="2" stroke-dasharray="8 5"/>`
    if (g?.kind === "frame")
      shapes += g.boxes
        .map(
          (b) =>
            `<rect x="${px(b.x)}" y="${py(b.y)}" width="${px(b.w)}" height="${py(b.h)}" fill="none" stroke="#35e0ff" stroke-width="3"/>`
        )
        .join("")
    if (g?.kind === "spiral")
      shapes += `<circle cx="${px(g.eye.x)}" cy="${py(g.eye.y)}" r="7" fill="none" stroke="#ff3df2" stroke-width="3"/>`
    const c = r.rect
    const color = r.status === "missing" ? "#ff6a3d" : "#ffd23f"
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${shapes}<rect x="${px(c.x)}" y="${py(c.y)}" width="${px(c.w)}" height="${py(c.h)}" rx="5" fill="none" stroke="${color}" stroke-width="3.5"/><rect x="0" y="0" width="${w}" height="16" fill="rgba(0,0,0,0.65)"/><text x="3" y="12" font-size="11" fill="#fff" font-family="Helvetica">${r.id.slice(0, 12)} ${r.rule} ${r.status}</text></svg>`
  }
}
