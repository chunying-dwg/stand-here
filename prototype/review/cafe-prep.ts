// Dựng đầu vào cho bộ ảnh quán cà phê (manifest-cafe.json): cắt giữa 3:4 như app, khung 480×640 để vẽ (work/frames-cafe/) và ảnh 240×320 JPEG q0,8 đúng như app gửi cho các WebView (work/cafe-input.json).
// Chạy: cd prototype && bun run review/cafe-prep.ts
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import sharp from "sharp"
import { coverCrop } from "../../src/capture/crop"

const DIR = new URL("./", import.meta.url).pathname
mkdirSync(`${DIR}work/frames-cafe`, { recursive: true })
const manifest = JSON.parse(readFileSync(`${DIR}manifest-cafe.json`, "utf8")) as { items: { id: string; file: string; title: string }[] }
const input: Record<string, string> = {}
for (const item of manifest.items) {
  const { data, info } = await sharp(`${DIR}${item.file}`).rotate().toBuffer({ resolveWithObject: true })
  const c = coverCrop(info.width, info.height, 3 / 4)
  const big = await sharp(data).extract({ left: c.originX, top: c.originY, width: c.width, height: c.height }).resize(480, 640).removeAlpha().raw().toBuffer()
  await sharp(big, { raw: { width: 480, height: 640, channels: 3 } }).png().toFile(`${DIR}work/frames-cafe/${item.id}.png`)
  const jpeg = await sharp(big, { raw: { width: 480, height: 640, channels: 3 } }).resize(240, 320).jpeg({ quality: 80 }).toBuffer()
  input[item.id] = jpeg.toString("base64")
  console.log(item.id, `${info.width}×${info.height}`, item.title.slice(0, 60))
}
writeFileSync(`${DIR}work/cafe-input.json`, JSON.stringify(input))
console.log(`xong: ${Object.keys(input).length} ảnh`)
