// Bản thử trên máy tính: Camera(ảnh) → Detection + Segmentation → Depth → Composition Engine.
// Mô hình dùng ở đây là chỗ đứng tạm cho sơ đồ, KHÔNG phải YOLO thật (xem docs/DESIGN.md mục 8):
//   phát hiện: Xenova/yolos-tiny (YOLOS, Apache-2.0)   phân vùng: SegFormer-B0 ADE20K (giấy phép NVIDIA, chỉ để đánh giá)
//   độ sâu: onnx-community/depth-anything-v2-small (Apache-2.0), bản int8 rộng 252 (chọn bằng bench-depth.ts; đổi bằng DEPTH_MODEL / DEPTH_WIDTH)
import { env, pipeline, RawImage } from "@huggingface/transformers"
import sharp from "sharp"
import { coverCrop } from "../src/capture/crop"
import { rgbaToFrame } from "../src/capture/luma"
import { analyzeFrame, type Frame, type LineSegment, MIN_LINE_LENGTH, type Rect, type SceneUnderstanding, suggestionMessages } from "../src/engine"
import { DepthRunner } from "./depth-run"
import { detectLines } from "./lines"
import { occupancyOf } from "./occupancy"
import { COCO80, YoloSeg } from "./yolo-seg"

env.cacheDir = new URL("./.cache/", import.meta.url).pathname
const GW = 96
const GH = 128
const PW = 240
const PH = 320

type Box = { label: string; score: number; xmin: number; ymin: number; xmax: number; ymax: number }
type Seg = { label: string | null; mask: RawImage }

const imagesDir = new URL("./images/", import.meta.url).pathname
const outDir = new URL("./out/", import.meta.url).pathname

async function load(name: string): Promise<RawImage> {
  const image = await RawImage.read(imagesDir + name)
  const c = coverCrop(image.width, image.height, 3 / 4)
  const cropped = await image.crop([c.originX, c.originY, c.originX + c.width - 1, c.originY + c.height - 1])
  return (await cropped.resize(480, 640)).rgb()
}

const ms = (t0: number) => +(performance.now() - t0).toFixed(0)

const detector = await pipeline("object-detection", "Xenova/yolos-tiny")
const segmenter = await pipeline("image-segmentation", "Xenova/segformer-b0-finetuned-ade-512-512")
// Mặc định: int8, rộng 252 (252×336). Lưới đầu ra của engine chỉ 96×128 nên rộng hơn nữa là phí (xem docs/DESIGN.md mục 9).
const depthRunner = await DepthRunner.load({
  model: process.env.DEPTH_MODEL ?? "model_int8",
  width: Number(process.env.DEPTH_WIDTH ?? 252),
})
const MODEL = process.env.YOLO_MODEL ?? "yolov8n-seg"
const yolo = await YoloSeg.load(new URL(`./models/${MODEL}.onnx`, import.meta.url).pathname)
// STACK=yolo (mặc định): YOLO-seg một mô hình. STACK=separate: YOLOS + SegFormer như bản thử trước.
const STACK = process.env.STACK ?? "yolo"

const svgRect = (r: Rect, color: string, dash: boolean, w: number, h: number) =>
  `<rect x="${r.x * w}" y="${r.y * h}" width="${r.w * w}" height="${r.h * h}" rx="6" fill="none" stroke="${color}" stroke-width="3" ${dash ? 'stroke-dasharray="8 5"' : ""}/>`

async function panel(rgba: Uint8Array | Uint8ClampedArray, w: number, h: number, shapes: string): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${PW}" height="${PH}">${shapes}</svg>`
  return sharp(Buffer.from(rgba), { raw: { width: w, height: h, channels: 4 } })
    .resize(PW, PH)
    .composite([{ input: Buffer.from(svg) }])
    .png()
    .toBuffer()
}

const gray4 = (g: ArrayLike<number>, tint: [number, number, number] | null): Uint8Array => {
  const out = new Uint8Array(g.length * 4)
  for (let i = 0; i < g.length; i++) {
    const v = Math.round((g[i] as number) * 255)
    out[i * 4] = tint ? Math.round((tint[0] * v) / 255) : v
    out[i * 4 + 1] = tint ? Math.round((tint[1] * v) / 255) : v
    out[i * 4 + 2] = tint ? Math.round((tint[2] * v) / 255) : v
    out[i * 4 + 3] = 255
  }
  return out
}

export async function run(name: string) {
  const photo = await load(name)
  const timing: Record<string, number> = {}

  let boxes: Box[] = []
  let segs: Seg[] = []
  let yoloResult: Awaited<ReturnType<YoloSeg["run"]>> | null = null
  let t = performance.now()
  if (STACK === "yolo") {
    yoloResult = await yolo.run(photo, GW, GH)
    timing.yoloSeg = ms(t)
    boxes = yoloResult.detections.map((d) => ({ label: COCO80[d.classId] ?? "?", score: d.score, xmin: d.box.x * 480, ymin: d.box.y * 640, xmax: (d.box.x + d.box.w) * 480, ymax: (d.box.y + d.box.h) * 640 }))
  } else {
    boxes = (await detector(photo, { threshold: 0.5 })) as unknown as Box[]
    timing.detect = ms(t)
    t = performance.now()
    segs = (await segmenter(photo)) as unknown as Seg[]
    timing.segment = ms(t)
  }
  t = performance.now()
  const closeness = await depthRunner.closeness(photo, GW, GH)
  timing.depth = ms(t)
  t = performance.now()
  const lines = await detectLines(photo)
  timing.lines = ms(t)

  // lưới 96×128
  const small = await photo.resize(GW, GH)
  const frame: Frame = rgbaToFrame(small.rgba().data, GW, GH)
  const occupancy = yoloResult !== null ? yoloResult.occupancy : new Float32Array(GW * GH)
  if (yoloResult === null) {
    for (const s of segs) {
      const m = await s.mask.resize(GW, GH)
      const value = occupancyOf(s.label ?? "unknown")
      for (let i = 0; i < occupancy.length; i++) if ((m.data[i] as number) > 127 && value > (occupancy[i] as number)) occupancy[i] = value
    }
    for (const b of boxes) {
      if (b.label !== "person") continue
      for (let y = Math.floor((b.ymin / 640) * GH); y < Math.ceil((b.ymax / 640) * GH); y++)
        for (let x = Math.floor((b.xmin / 480) * GW); x < Math.ceil((b.xmax / 480) * GW); x++)
          if (x >= 0 && x < GW && y >= 0 && y < GH) occupancy[y * GW + x] = 1
    }
  }
  const sceneNoLines: SceneUnderstanding = { width: GW, height: GH, occupancy, closeness }
  const scene: SceneUnderstanding = { ...sceneNoLines, lines }

  t = performance.now()
  const base = analyzeFrame(frame).best
  const noLines = analyzeFrame(frame, { scene: sceneNoLines }).best
  const full = analyzeFrame(frame, { scene }).best
  timing.compose = ms(t)
  // đúng ngưỡng của engine: đoạn ngắn hơn bị bỏ, không vẽ để khỏi gây hiểu nhầm
  const usedLines: LineSegment[] = lines.filter((l) => Math.hypot((l.x2 - l.x1) * GW, (l.y2 - l.y1) * GH) >= MIN_LINE_LENGTH * GH)
  const svgLines = usedLines.map((l) => `<line x1="${l.x1 * PW}" y1="${l.y1 * PH}" x2="${l.x2 * PW}" y2="${l.y2 * PH}" stroke="#7CFC00" stroke-width="1.5" stroke-opacity="0.85"/>`).join("")

  const rgba = photo.rgba().data
  const p1 = await panel(rgba, 480, 640, svgLines + svgRect(base.rect, "#ffd23f", true, PW, PH) + svgRect(full.rect, "#2de2e6", false, PW, PH) + boxes.map((b) => `<rect x="${(b.xmin / 480) * PW}" y="${(b.ymin / 640) * PH}" width="${((b.xmax - b.xmin) / 480) * PW}" height="${((b.ymax - b.ymin) / 640) * PH}" fill="none" stroke="#ff4d4d" stroke-width="2"/><text x="${(b.xmin / 480) * PW + 3}" y="${(b.ymin / 640) * PH + 13}" fill="#ff4d4d" font-size="12" font-family="sans-serif">${b.label}</text>`).join(""))
  const p2 = await panel(gray4(closeness, null), GW, GH, svgRect(full.rect, "#2de2e6", false, PW, PH))
  const p3 = await panel(gray4(occupancy, [255, 90, 90]), GW, GH, svgRect(full.rect, "#2de2e6", false, PW, PH))
  const sheet = await sharp({ create: { width: PW * 3 + 8, height: PH, channels: 3, background: "#111" } })
    .composite([{ input: p1, left: 0, top: 0 }, { input: p2, left: PW + 4, top: 0 }, { input: p3, left: PW * 2 + 8, top: 0 }])
    .png()
    .toBuffer()
  await Bun.write(`${outDir}${STACK === "yolo" ? MODEL : "separate"}-${name.replace(/\.\w+$/, "")}.png`, sheet)

  const cx = (r: Rect) => +(r.x + r.w / 2).toFixed(2)
  return {
    name,
    objects: boxes.map((b) => `${b.label}:${b.score.toFixed(2)}`).join(" ") || "(không có)",
    baseline: { cx: cx(base.rect), y: +base.rect.y.toFixed(2), conf: +base.confidence.toFixed(2) },
    withoutLines: { cx: cx(noLines.rect), y: +noLines.rect.y.toFixed(2), conf: +noLines.confidence.toFixed(2) },
    lines: { detected: lines.length, usedByEngine: usedLines.length },
    withScene: { cx: cx(full.rect), y: +full.rect.y.toFixed(2), conf: +full.confidence.toFixed(2), hints: suggestionMessages(full) },
    timingMs: timing,
  }
}

if (import.meta.main) {
  await Bun.$`mkdir -p ${outDir}`
  const names = process.argv.slice(2)
  for (const n of names.length ? names : ["house.jpg"]) console.log(JSON.stringify(await run(n), null, 1))
}
