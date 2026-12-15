// Chuẩn bị phép đo "khung của bộ nhận diện (EfficientDet) có sát người không".
// Với mỗi ảnh: cắt giữa 3:4 như app, rồi (1) đưa YOLO-seg chạy trên bản 480×640 để lấy ĐƯỜNG BAO SÁT của người từ mặt nạ (làm mốc đối chiếu),
// (2) dựng đúng ảnh app gửi cho bộ nhận diện (240×320, JPEG chất lượng 0,8) và ghi ra để detect.mjs chạy trang nhận diện THẬT của app trong Chrome.
// YOLO của Ultralytics là AGPL-3.0: chỉ dùng để đo trên máy tính, không đưa vào sản phẩm.
// Chạy: cd prototype && bun run review/measure-prep.ts
import { RawImage } from "@huggingface/transformers"
import { readFileSync, writeFileSync } from "node:fs"
import sharp from "sharp"
import { coverCrop } from "../../src/capture/crop"
import { DETECTOR_HTML } from "../../src/detector/detector-page"
import { COCO80, YoloSeg } from "../yolo-seg"

const DIR = new URL("./", import.meta.url).pathname
const GW = 240
const GH = 320
const manifest = JSON.parse(readFileSync(`${DIR}manifest.json`, "utf8")) as { items: { id: string; file: string; kind: string }[] }
const yolo = await YoloSeg.load(new URL("../models/yolov8n-seg.onnx", import.meta.url).pathname)

type Gt = { box: { x: number; y: number; w: number; h: number }; score: number; area: number }
const gt: Record<string, Gt[]> = {}
const detectInput: Record<string, string> = {}
for (const item of manifest.items) {
  const { data, info } = await sharp(`${DIR}${item.file}`).rotate().toBuffer({ resolveWithObject: true })
  const c = coverCrop(info.width, info.height, 3 / 4)
  const big = await sharp(data).extract({ left: c.originX, top: c.originY, width: c.width, height: c.height }).resize(480, 640).removeAlpha().raw().toBuffer()
  await sharp(big, { raw: { width: 480, height: 640, channels: 3 } }).png().toFile(`${DIR}work/frames/${item.id}.png`)
  const result = await yolo.run(new RawImage(new Uint8ClampedArray(big), 480, 640, 3), GW, GH)
  const people: Gt[] = []
  result.detections.forEach((d, i) => {
    if (COCO80[d.classId] !== "person" || d.score < 0.4) return
    const mask = result.masks[i]
    if (mask === undefined) return
    let x0 = GW, y0 = GH, x1 = -1, y1 = -1, on = 0
    for (let y = 0; y < GH; y++)
      for (let x = 0; x < GW; x++)
        if (mask[y * GW + x] === 1) {
          on++
          if (x < x0) x0 = x
          if (x > x1) x1 = x
          if (y < y0) y0 = y
          if (y > y1) y1 = y
        }
    if (on === 0) return
    people.push({ box: { x: x0 / GW, y: y0 / GH, w: (x1 - x0 + 1) / GW, h: (y1 - y0 + 1) / GH }, score: d.score, area: on / (GW * GH) })
  })
  gt[item.id] = people
  const jpeg = await sharp(big, { raw: { width: 480, height: 640, channels: 3 } }).resize(GW, GH).jpeg({ quality: 80 }).toBuffer()
  detectInput[item.id] = jpeg.toString("base64")
  console.log(item.id.padEnd(10), `YOLO: ${people.length} người`)
}
writeFileSync(`${DIR}work/gt.json`, JSON.stringify(gt))
writeFileSync(`${DIR}work/detect-input.json`, JSON.stringify(detectInput))
writeFileSync(`${DIR}work/detector.html`, DETECTOR_HTML) // đúng trang mà app nạp vào WebView
console.log("xong")
