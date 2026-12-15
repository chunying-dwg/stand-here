// Chuẩn bị ĐẦU VÀO cho đánh giá tính năng "ảnh nền" (xem background-eval.ts): mỗi ảnh được thu nhỏ đúng như app làm khi người dùng tải ảnh lên
// (cạnh dài 320, GIỮ NGUYÊN tỉ lệ, JPEG chất lượng 0,8), rồi qua chính `imageCaptureFromJpeg` của app để biết cỡ khung engine.
// Ghi work/background-input.json = { id: { b64, w, h } } với w×h là cỡ lưới mà app xin ở các mô hình (bằng cỡ khung).
// Chạy: cd prototype && bun run review/background-eval-prep.ts && SEG_IN=work/background-input.json SEG_OUT=work/background-segment.json node review/segment-native.mjs
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import sharp from "sharp"
import { imageCaptureFromJpeg, resizeTarget } from "../../src/capture/image-frame"

const DIR = new URL("./", import.meta.url).pathname
mkdirSync(`${DIR}work`, { recursive: true })
const manifest = JSON.parse(readFileSync(`${DIR}manifest.json`, "utf8")) as {
  items: { id: string; kind: string; label: string; file: string }[]
}
// Chỉ các cảnh không có người (đây là ảnh nền); lọc thêm bằng ONLY=10,11,... nếu cần.
const only = process.env.ONLY?.split(",")
const items = manifest.items.filter(
  (item) => item.kind === "scene" && (only === undefined || only.includes(item.id.slice(0, 2)))
)

const out: Record<string, { b64: string; w: number; h: number }> = {}
for (const item of items) {
  const source = readFileSync(`${DIR}${item.file}`)
  const meta = await sharp(source).metadata()
  const target = resizeTarget({ width: meta.width ?? 0, height: meta.height ?? 0 })
  // `rotate()` áp EXIF như thư viện ảnh của hệ điều hành; resize theo MỘT cạnh để giữ tỉ lệ (đúng cách app làm).
  let pipeline = sharp(source).rotate()
  if (target !== null) pipeline = pipeline.resize(target)
  const jpeg = await pipeline.jpeg({ quality: 80 }).toBuffer()
  const base64 = jpeg.toString("base64")
  const { frame, detection } = imageCaptureFromJpeg(base64)
  out[item.id] = { b64: base64, w: frame.width, h: frame.height }
  console.log(
    item.id,
    item.label.padEnd(10),
    `ảnh ${meta.width}×${meta.height} → ${detection.width}×${detection.height}; khung ${frame.width}×${frame.height}`
  )
}
writeFileSync(`${DIR}work/background-input.json`, JSON.stringify(out))
console.log(`đã ghi ${Object.keys(out).length} ảnh`)
