// Trước / sau khi engine biết "không có chỗ đứng thì đứng sát máy" (suggest.ts: nearShotFallback), trên 21 cảnh không người đã tải về.
//   đỏ = engine cũ (ép subjectAspect để tắt cơ chế mới: với kiểu toàn thân kết quả y hệt bản cũ), vàng = engine mới. Mặc định kiểu chụp toàn thân, đất = nhãn phân vùng giao độ sâu.
// Hai chế độ: không có phối cảnh (khung tự do) và có chân trời ở giữa ảnh (máy cầm ngang tầm ngực).
// Chạy: cd prototype && bun run review/water-after.ts        Kết quả: review/out/after-<chế độ>-N.png (10 ảnh một tờ) và bảng đếm trên màn hình.
import { mkdirSync } from "node:fs"
import sharp from "sharp"
import { analyzeFrame, DEEPLAB_ADE20K_32, type Rect, SHOT_PRESETS } from "../../src/engine"
import { loadScenes } from "./water-shots"

const OUT = new URL("./out/", import.meta.url).pathname
mkdirSync(OUT, { recursive: true })
const GH = 128
const GW = 96
const W = 480
const H = 640
const WATER = new Set([22, 27])
const STAND = new Set(DEEPLAB_ADE20K_32.standable ?? [])

const scenes = await loadScenes()
const moved = (a: Rect, b: Rect) => Math.hypot(a.x - b.x, a.y - b.y, a.w - b.w, a.h - b.h) > 0.02
/** Tỉ lệ ô nhãn thỏa `pred` trong phần ảnh nằm ngay DƯỚI hàng y (người đứng sát máy: chân ở đó). */
function labelFraction(labels: Uint8Array, rect: Rect, pred: (l: number) => boolean): number {
  // Lưới nhãn của trang phân vùng là GW×GH (đã lấy mẫu): cùng cách tính dải chân như engine (10% đáy, bỏ 20% mỗi bên).
  const y0 = Math.max(0, Math.floor((rect.y + rect.h * 0.9) * GH))
  const y1 = Math.min(GH, Math.max(y0 + 1, Math.ceil((rect.y + rect.h) * GH)))
  const x0 = Math.floor((rect.x + rect.w * 0.2) * GW)
  const x1 = Math.max(x0 + 1, Math.ceil((rect.x + rect.w * 0.8) * GW))
  let n = 0
  let hit = 0
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      n++
      if (pred(labels[y * GW + x] as number)) hit++
    }
  return n === 0 ? 0 : hit / n
}

for (const [mode, horizonY] of [
  ["tudo", undefined],
  ["chantroi", 0.5],
] as const) {
  const rows: { id: string; before: Rect; after: Rect; near: boolean; conf: number }[] = []
  for (const s of scenes) {
    const scene = { width: GW, height: GH, closeness: s.closeness, ground: s.ground }
    const opts = {
      shot: "full" as const,
      rule: "auto" as const,
      scene,
      ...(horizonY === undefined ? {} : { horizonY }),
    }
    const before = analyzeFrame(s.frame, {
      ...opts,
      subjectAspect: SHOT_PRESETS.full.subjectAspect,
    })
    const after = analyzeFrame(s.frame, opts)
    rows.push({
      id: s.id,
      before: before.best.rect,
      after: after.best.rect,
      near: after.best.hints.some((h) => h.code === "stand-close"),
      conf: after.best.confidence,
    })
  }
  const near = rows.filter((r) => r.near)
  const label = mode === "tudo" ? "khung tự do" : "chân trời 0,5"
  console.log(`\n== ${label} ==`)
  console.log(
    `đổi sang nửa người sát máy: ${near.length}/${rows.length}: ${near.map((r) => r.id.slice(0, 2)).join(" ")}`
  )
  const unchanged = rows.filter((r) => !r.near)
  console.log(
    `không đổi (còn lại): ${unchanged.length}/${rows.length}, khung khác engine cũ: ${unchanged.filter((r) => moved(r.before, r.after)).length}`
  )
  for (const r of near) {
    const s = scenes.find((x) => x.id === r.id)
    if (s === undefined) continue
    console.log(
      `  ${r.id.slice(0, 2)}  cũ: chân ${(labelFraction(s.labels, r.before, (l) => WATER.has(l)) * 100).toFixed(0)}% nước, ${(labelFraction(s.labels, r.before, (l) => STAND.has(l)) * 100).toFixed(0)}% đứng được` +
        `  → mới: y ${r.after.y.toFixed(2)} h ${r.after.h.toFixed(2)} x ${r.after.x.toFixed(2)}, tin cậy ${r.conf.toFixed(2)}`
    )
  }

  const TW = 240
  const TH = 320
  for (let page = 0; page * 10 < rows.length; page++) {
    const chunk = rows.slice(page * 10, page * 10 + 10)
    const tiles = await Promise.all(
      chunk.map(async (r, i) => {
        const box = (rc: Rect, color: string, w: number) =>
          `<rect x="${rc.x * W}" y="${rc.y * H}" width="${rc.w * W}" height="${rc.h * H}" rx="14" fill="none" stroke="${color}" stroke-width="${w}"/>`
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${box(r.before, "#ff3b30", 5)}${box(r.after, "#ffd23f", 7)}
<rect x="0" y="0" width="${W}" height="30" fill="black" fill-opacity="0.6"/><text x="8" y="21" font-family="Helvetica, Arial, sans-serif" font-size="17" fill="white">${r.id}${r.near ? "  · sát máy" : ""}</text>
<text x="${W - 8}" y="21" text-anchor="end" font-family="Helvetica, Arial, sans-serif" font-size="15" fill="#ff6b60">cũ <tspan fill="#ffd23f">mới</tspan></text></svg>`
        const composed = await sharp(`${new URL("./work/frames/", import.meta.url).pathname}${r.id}.png`)
          .composite([{ input: Buffer.from(svg) }])
          .png()
          .toBuffer()
        const img = await sharp(composed).resize(TW, TH).png().toBuffer()
        return { input: img, left: (i % 5) * TW, top: Math.floor(i / 5) * TH }
      })
    )
    await sharp({ create: { width: TW * 5, height: TH * 2, channels: 3, background: "#222" } })
      .composite(tiles)
      .png()
      .toFile(`${OUT}after-${mode}-${page + 1}.png`)
  }
}
