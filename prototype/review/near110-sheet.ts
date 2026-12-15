// Vẽ các ảnh bị đổi sang "nửa người sát máy" trong near110.json (đỏ = engine cũ, vàng = mới) thành tờ 5×4. Chạy sau near-check110.ts.
import { readFileSync } from "node:fs"
import sharp from "sharp"
import type { Rect } from "../../src/engine"

const DIR = new URL("./", import.meta.url).pathname
const FRAMES = new URL("../eval/data/frames/", import.meta.url).pathname
type Row = { id: string; landShare: number; modes: Record<string, { near: boolean; before: Rect; after: Rect }> }
const rows = JSON.parse(readFileSync(`${DIR}out/near110.json`, "utf8")) as Row[]
const mode = process.argv[2] ?? "chantroi"
const near = rows.filter((r) => r.modes[mode]?.near)
const W = 480, H = 640, TW = 240, TH = 320
for (let page = 0; page * 20 < near.length; page++) {
  const chunk = near.slice(page * 20, page * 20 + 20)
  const tiles = await Promise.all(chunk.map(async (r, i) => {
    const m = r.modes[mode]!
    const box = (rc: Rect, color: string, w: number) => `<rect x="${rc.x * W}" y="${rc.y * H}" width="${rc.w * W}" height="${rc.h * H}" rx="14" fill="none" stroke="${color}" stroke-width="${w}"/>`
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${box(m.before, "#ff3b30", 5)}${box(m.after, "#ffd23f", 7)}<rect x="0" y="0" width="${W}" height="30" fill="black" fill-opacity="0.6"/><text x="8" y="21" font-family="Helvetica, Arial, sans-serif" font-size="17" fill="white">${r.id} · đất ${(r.landShare * 100).toFixed(0)}%</text></svg>`
    const composed = await sharp(`${FRAMES}${r.id}.jpg`).resize(W, H).composite([{ input: Buffer.from(svg) }]).png().toBuffer()
    return { input: await sharp(composed).resize(TW, TH).png().toBuffer(), left: (i % 5) * TW, top: Math.floor(i / 5) * TH }
  }))
  await sharp({ create: { width: TW * 5, height: TH * 4, channels: 3, background: "#222" } }).composite(tiles).png().toFile(`${DIR}out/near110-${mode}-${page + 1}.png`)
}
console.log(`${near.length} ảnh, ${Math.ceil(near.length / 20)} tờ`)
