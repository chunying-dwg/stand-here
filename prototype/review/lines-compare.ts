// So bộ dò đường thuần TS (src/scene/line-detect.ts, chạy trên điện thoại) với bản OpenCV của prototype trên cùng ảnh xám.
// Vẽ hai bộ đè lên ảnh: xanh = TS, đỏ = OpenCV. Kết quả: tờ tổng hợp PNG ở thư mục đích và vài số đếm.
import { readdirSync } from "node:fs"
import sharp from "sharp"
import { detectLines as detectTs } from "../../src/scene/line-detect"
import { detectLinesInGray } from "../lines"

const [, , dir, outDir, ...files] = process.argv
if (dir === undefined || outDir === undefined) throw new Error("dùng: bun run lines-compare.ts <thư mục ảnh> <thư mục ra> [tên tệp…]")
const names = files.length > 0 ? files : readdirSync(dir).filter((f) => /\.(jpe?g|png)$/i.test(f)).sort()
const W = Number(process.env.W ?? 240)
const CELL_W = 240
const tiles: Buffer[] = []
let cellH = 0
const rows: string[] = []
for (const name of names) {
  const img = sharp(`${dir}/${name}`).rotate()
  const meta = await img.metadata()
  const w0 = meta.width ?? 1
  const h0 = meta.height ?? 1
  const H = Math.round((W * h0) / w0)
  cellH = Math.max(cellH, H)
  const { data } = await img.clone().resize(W, H).grayscale().raw().toBuffer({ resolveWithObject: true })
  const gray = new Uint8Array(data)
  const t0 = performance.now()
  const ts = detectTs({ width: W, height: H, luma: gray })
  const t1 = performance.now()
  const cv = process.env.CV === "0" ? [] : await detectLinesInGray(gray, W, H)
  rows.push(`${name.padEnd(18)} TS ${String(ts.length).padStart(2)} đoạn ${(t1 - t0).toFixed(0).padStart(4)} ms | OpenCV ${String(cv.length).padStart(3)} đoạn`)
  const draw = (lines: typeof ts, color: string) =>
    lines.map((l) => `<line x1="${l.x1 * W}" y1="${l.y1 * H}" x2="${l.x2 * W}" y2="${l.y2 * H}" stroke="${color}" stroke-width="1.6" stroke-linecap="round"/>`).join("")
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${draw(cv, "rgba(255,40,40,0.55)")}${draw(ts, "rgba(0,255,120,0.95)")}</svg>`
  tiles.push(await sharp(await img.clone().resize(W, H).toBuffer()).composite([{ input: Buffer.from(svg) }]).png().toBuffer())
}
const cols = Math.min(6, tiles.length)
const rowsN = Math.ceil(tiles.length / cols)
const sheet = await sharp({ create: { width: cols * (CELL_W + 4), height: rowsN * (cellH + 4), channels: 3, background: "#111" } })
  .composite(tiles.map((input, i) => ({ input, left: (i % cols) * (CELL_W + 4), top: Math.floor(i / cols) * (cellH + 4) })))
  .png()
  .toFile(`${outDir}/lines-compare.png`)
console.log(rows.join("\n"))
console.log(`tờ tổng hợp: ${outDir}/lines-compare.png ${sheet.width}x${sheet.height}`)
