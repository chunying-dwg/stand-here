// Thử "người được chụp" trên ảnh thật (máy tính, không phải điện thoại): YOLO-seg tìm người → chọn người lớn nhất làm chủ thể
// → so gợi ý của engine KHI KHÔNG BIẾT (người bị coi như vật cản) với KHI BIẾT (SceneUnderstanding.subject).
// Chạy: cd prototype && bun subject-demo.ts [ảnh...]    Kết quả: out/subject-<ảnh>.png
// YOLO của Ultralytics là AGPL-3.0: dùng để thử ở đây, KHÔNG đưa vào sản phẩm giao cho khách (cần bộ phát hiện Apache-2.0: YOLOX, MediaPipe…).
import { RawImage } from "@huggingface/transformers"
import sharp from "sharp"
import { coverCrop } from "../src/capture/crop"
import { rgbaToFrame } from "../src/capture/luma"
import { analyzeFrame, type Rect, type SceneUnderstanding } from "../src/engine"
import { DepthRunner } from "./depth-run"
import { detectLines } from "./lines"
import { pickSubject } from "./subject-pick"
import { COCO80, YoloSeg } from "./yolo-seg"

const GW = 96
const GH = 128
const PW = 240
const PH = 320
const imagesDir = process.env.IMAGES_DIR === undefined ? new URL("./images/", import.meta.url).pathname : `${process.env.IMAGES_DIR.replace(/\/$/, "")}/`
const outDir = new URL("./out/", import.meta.url).pathname
const MODEL = process.env.YOLO_MODEL ?? "yolov8n-seg"

async function load(name: string): Promise<RawImage> {
  const image = await RawImage.read(imagesDir + name)
  const c = coverCrop(image.width, image.height, 3 / 4)
  const cropped = await image.crop([c.originX, c.originY, c.originX + c.width - 1, c.originY + c.height - 1])
  return (await cropped.resize(480, 640)).rgb()
}

const yolo = await YoloSeg.load(new URL(`./models/${MODEL}.onnx`, import.meta.url).pathname)
const depth = await DepthRunner.load({ model: process.env.DEPTH_MODEL ?? "model_int8", width: Number(process.env.DEPTH_WIDTH ?? 252) })

const rect = (r: Rect, color: string, dash: boolean) =>
  `<rect x="${r.x * PW}" y="${r.y * PH}" width="${r.w * PW}" height="${r.h * PH}" rx="6" fill="none" stroke="${color}" stroke-width="3" ${dash ? 'stroke-dasharray="8 5"' : ""}/>`

/** Phần ô của chủ thể nằm trong khung (0..1): khung gợi ý có "ôm" người được chụp không. */
function coverage(mask: Float32Array, r: Rect): number {
  let inside = 0
  let total = 0
  for (let y = 0; y < GH; y++)
    for (let x = 0; x < GW; x++) {
      if (mask[y * GW + x] === 0) continue
      total++
      const nx = (x + 0.5) / GW
      const ny = (y + 0.5) / GH
      if (nx >= r.x && nx < r.x + r.w && ny >= r.y && ny < r.y + r.h) inside++
    }
  return total === 0 ? 0 : inside / total
}

export async function run(name: string) {
  const photo = await load(name)
  const res = await yolo.run(photo, GW, GH)
  const subject = pickSubject(res, GW * GH)
  const small = await photo.resize(GW, GH)
  const frame = rgbaToFrame(small.rgba().data, GW, GH)
  const scene: SceneUnderstanding = { width: GW, height: GH, occupancy: res.occupancy, closeness: await depth.closeness(photo, GW, GH), lines: await detectLines(photo) }
  const blind = analyzeFrame(frame, { shot: "full", scene })
  const aware = subject === null ? blind : analyzeFrame(frame, { shot: "full", scene: { ...scene, subject: subject.mask } })

  const cx = (r: Rect) => +(r.x + r.w / 2).toFixed(2)
  const persons = res.detections.filter((d) => COCO80[d.classId] === "person").length
  const tint = new Uint8Array(GW * GH * 4)
  for (let i = 0; i < GW * GH; i++) {
    if (subject !== null && subject.mask[i] === 1) {
      tint[i * 4] = 40
      tint[i * 4 + 1] = 255
      tint[i * 4 + 2] = 90
      tint[i * 4 + 3] = 110
    }
  }
  const overlay = await sharp(Buffer.from(tint), { raw: { width: GW, height: GH, channels: 4 } }).resize(PW, PH, { kernel: "nearest" }).png().toBuffer()
  const base = await sharp(Buffer.from(photo.rgba().data), { raw: { width: 480, height: 640, channels: 4 } }).resize(PW, PH).png().toBuffer()
  const shapes = rect(blind.best.rect, "#ffd23f", true) + (subject === null ? "" : rect(aware.best.rect, "#2de2e6", false))
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${PW}" height="${PH}">${shapes}</svg>`)
  const sheet = await sharp(base).composite([{ input: overlay }, { input: svg }]).png().toBuffer()
  await Bun.write(`${outDir}subject-${name.replace(/\.\w+$/, "")}.png`, sheet)

  const part = (a: ReturnType<typeof analyzeFrame>, r: Rect) => {
    const p = a.partsOf(r)
    return { occupied: +p.occupied.toFixed(2), clutter: +p.clutter.toFixed(2), dark: +p.dark.toFixed(2), occluder: +p.occluder.toFixed(2) }
  }
  return {
    name,
    persons,
    subject: subject === null ? null : { areaPct: +(subject.area * 100).toFixed(1), box: res.detections[subject.index]?.box },
    blind: { cx: cx(blind.best.rect), y: +blind.best.rect.y.toFixed(2), conf: +blind.best.confidence.toFixed(2), coversSubject: subject === null ? null : +coverage(subject.mask, blind.best.rect).toFixed(2), parts: part(blind, blind.best.rect) },
    aware: subject === null ? "(không có chủ thể, giống bản mù)" : { cx: cx(aware.best.rect), y: +aware.best.rect.y.toFixed(2), conf: +aware.best.confidence.toFixed(2), coversSubject: +coverage(subject.mask, aware.best.rect).toFixed(2), parts: part(aware, aware.best.rect) },
  }
}

if (import.meta.main) {
  await Bun.$`mkdir -p ${outDir}`
  const names = process.argv.slice(2)
  const dirNames = process.env.IMAGES_DIR === undefined ? [] : (await Array.fromAsync(new Bun.Glob("*.{jpg,jpeg,png}").scan(imagesDir))).sort()
  const all = names.length ? names : dirNames.length ? dirNames : ["airport.jpg", "beach.png", "city-streets.jpg", "football-match.jpg", "house.jpg", "moraine-lake.png", "new-york.jpg", "savanna.jpg"]
  // ONLY_SUBJECT=1: chỉ in ảnh có chủ thể (ảnh không người thì hai bản giống hệt, không có gì để so).
  const results = []
  for (const n of all) {
    const r = await run(n)
    results.push(r)
    if (process.env.ONLY_SUBJECT !== "1" || r.subject !== null) console.log(JSON.stringify(r))
  }
  const withSubject = results.filter((r) => r.subject !== null && typeof r.aware !== "string")
  console.log(`\n${results.length} ảnh, ${withSubject.length} có chủ thể (người chiếm ≥ 1% ảnh, điểm ≥ 0,4)`)
}
