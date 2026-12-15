// Đánh vị trí gợi ý của app lên các ảnh tải về, để người dùng duyệt bằng mắt.
// Chạy đúng đường của app trên mỗi ảnh tĩnh: ảnh 240×320 JPEG q0,8 (đúng ảnh gửi cho bộ nhận diện, lấy từ work/detect-input.json) → khung 96×128 (`downscaleLuma`)
// → người được chụp = người lớn nhất mà EfficientDet-Lite0 tìm ra (`largestPerson`, kết quả của detect.mjs) → độ sâu Depth Anything V2 small int8 + đất suy từ độ sâu
// → `composeScene` → `analyzeFrame` (kiểu chụp mặc định, quy tắc "auto") → so khung người với khung vàng (`nextPersonFit`).
// KHÁC với app: ảnh tĩnh không có cảm biến góc máy (không khóa phối cảnh), không có bộ ổn định / nhiều khung liên tiếp; khung vẽ là kết quả của MỘT lần phân tích.
// Chạy: cd prototype && bun run review/annotate.ts    (cần work/detect-input.json, work/detect-output.json, work/frames/*.png)
// Kết quả: review/out/<id>.png, review/out/sheet-N.png (bản thu nhỏ), review/out/index.html, review/out/results.json
import { RawImage } from "@huggingface/transformers"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import sharp from "sharp"
import { downscaleLuma } from "../../src/capture/downscale"
import { rgbaToFrame } from "../../src/capture/luma"
import { largestPerson, type PersonBox } from "../../src/detector/protocol"
import { analyzeFrame, DEFAULT_SHOT, type Rect } from "../../src/engine"
import { composeScene, groundFromCloseness, groundUsableAtTilt } from "../../src/scene"
import { BOX_WARNING, BOX_YELLOW } from "../../src/screens/box-look"
import { nextPersonFit } from "../../src/screens/person-fit"
import { DepthRunner } from "../depth-run"

const DIR = new URL("./", import.meta.url).pathname
const OUT = `${DIR}out/`
mkdirSync(OUT, { recursive: true })
const GW = 96
const GH = 128
const W = 480
const H = 640

type Item = {
  id: string
  file: string
  kind: string
  label: string
  title: string
  license: string
  author: string
  url: string
}
const manifest = JSON.parse(readFileSync(`${DIR}manifest.json`, "utf8")) as { items: Item[] }
const detectInput = JSON.parse(readFileSync(`${DIR}work/detect-input.json`, "utf8")) as Record<
  string,
  string
>
const detectOutput = JSON.parse(readFileSync(`${DIR}work/detect-output.json`, "utf8")) as Record<
  string,
  { type: string; people?: PersonBox[] }
>
const depth = await DepthRunner.load({ model: "model_int8", width: 252 })

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
const area = (r: Rect) => r.w * r.h
function inter(a: Rect, b: Rect): number {
  const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x))
  const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
  return x * y
}

type Result = {
  id: string
  kind: string
  label: string
  title: string
  license: string
  author: string
  url: string
  rect: Rect
  score: number
  confidence: number
  person: { box: Rect; score: number } | null
  fit: "unknown" | "whole" | "cut"
  personInFrame: number | null
  ground: boolean
}
const results: Result[] = []

for (const item of manifest.items) {
  const jpeg = Buffer.from(detectInput[item.id] as string, "base64")
  const { data, info } = await sharp(jpeg).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const luma = rgbaToFrame(new Uint8Array(data), info.width, info.height)
  const frame = downscaleLuma(luma, GW, GH)
  const out = detectOutput[item.id]
  const found = out?.type === "result" ? largestPerson(out.people ?? []) : null
  const subject = found === null ? null : found.box
  const closeness = await depth.closeness(
    new RawImage(new Uint8ClampedArray(data), info.width, info.height, 4).rgb(),
    GW,
    GH
  )
  const ground = groundUsableAtTilt(undefined) ? groundFromCloseness(closeness, GW, GH) : null
  const scene = composeScene(
    frame,
    { width: GW, height: GH, closeness, ...(ground === null ? {} : { ground }) },
    subject
  )
  const best = analyzeFrame(frame, {
    shot: DEFAULT_SHOT,
    rule: "auto",
    ...(scene === null ? {} : { scene }),
  }).best
  const fit = nextPersonFit("unknown", subject, best.rect)
  const personInFrame = subject === null ? null : inter(subject, best.rect) / area(subject)
  results.push({
    id: item.id,
    kind: item.kind,
    label: item.label,
    title: item.title,
    license: item.license,
    author: item.author,
    url: item.url,
    rect: best.rect,
    score: best.score,
    confidence: best.confidence,
    person: found === null ? null : { box: found.box, score: found.score },
    fit,
    personInFrame,
    ground: ground !== null,
  })

  const color = fit === "cut" ? BOX_WARNING : BOX_YELLOW
  const r = best.rect
  const p = subject
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <rect x="${r.x * W}" y="${r.y * H}" width="${r.w * W}" height="${r.h * H}" rx="16" fill="none" stroke="black" stroke-opacity="0.35" stroke-width="8"/>
  <rect x="${r.x * W}" y="${r.y * H}" width="${r.w * W}" height="${r.h * H}" rx="16" fill="none" stroke="${color}" stroke-width="4"${fit === "cut" ? ' stroke-dasharray="14 9"' : ""}/>
  ${p === null ? "" : `<rect x="${p.x * W}" y="${p.y * H}" width="${p.w * W}" height="${p.h * H}" fill="none" stroke="#00e5ff" stroke-width="2" stroke-dasharray="3 4"/>`}
  <rect x="0" y="0" width="${W}" height="30" fill="black" fill-opacity="0.55"/>
  <text x="8" y="21" font-family="Helvetica, Arial, sans-serif" font-size="17" fill="white">${esc(item.id)}  ${p === null ? "khong nhan ra nguoi" : fit === "whole" ? "nguoi tron trong khung" : "nguoi CHUA tron"}</text>
</svg>`
  await sharp(`${DIR}work/frames/${item.id}.png`)
    .composite([{ input: Buffer.from(svg) }])
    .png()
    .toFile(`${OUT}${item.id}.png`)
  console.log(
    item.id.padEnd(10),
    `khung x${r.x.toFixed(2)} y${r.y.toFixed(2)} w${r.w.toFixed(2)} h${r.h.toFixed(2)}  điểm ${best.score.toFixed(2)}  ${p === null ? "không người" : `${fit}, người trong khung ${((personInFrame ?? 0) * 100).toFixed(0)}%`}${ground === null ? "" : "  [có đất]"}`
  )
}
writeFileSync(`${OUT}results.json`, JSON.stringify(results, null, 1))

// Bản thu nhỏ: 5 cột × 2 hàng mỗi tờ.
const TW = 240
const TH = 320
for (let s = 0; s * 10 < results.length; s++) {
  const chunk = results.slice(s * 10, s * 10 + 10)
  const tiles = await Promise.all(
    chunk.map(async (r, i) => ({
      input: await sharp(`${OUT}${r.id}.png`).resize(TW, TH).png().toBuffer(),
      left: (i % 5) * TW,
      top: Math.floor(i / 5) * TH,
    }))
  )
  await sharp({ create: { width: TW * 5, height: TH * 2, channels: 3, background: "#222" } })
    .composite(tiles)
    .png()
    .toFile(`${OUT}sheet-${s + 1}.png`)
}

const cards = results
  .map((r) => {
    const pf =
      r.person === null
        ? "không nhận ra người"
        : r.fit === "whole"
          ? `người nằm trọn trong khung (khung phủ ${(100 * (r.personInFrame ?? 0)).toFixed(0)}% người)`
          : `<b>người CHƯA trọn</b> (khung phủ ${(100 * (r.personInFrame ?? 0)).toFixed(0)}% người)`
    return `<div class="card"><img src="${r.id}.png" width="480" height="640" loading="lazy"><div class="meta"><b>${esc(r.id)}</b> · ${esc(r.label)}<br>khung gợi ý: x ${r.rect.x.toFixed(2)} y ${r.rect.y.toFixed(2)} rộng ${r.rect.w.toFixed(2)} cao ${r.rect.h.toFixed(2)} · điểm ${r.score.toFixed(2)} · độ tin ${r.confidence.toFixed(2)}${r.ground ? " · có đất suy từ độ sâu" : ""}<br>${pf}<br><span class="src">${esc(r.title)} — ${esc(r.author)} — ${esc(r.license)} — <a href="${esc(r.url)}">nguồn</a></span></div></div>`
  })
  .join("\n")
writeFileSync(
  `${OUT}index.html`,
  `<!doctype html><meta charset="utf-8"><title>Duyệt vị trí gợi ý — StandHere</title>
<style>body{font:14px Helvetica,Arial,sans-serif;background:#1b1b1b;color:#eee;margin:16px}.note{max-width:980px;line-height:1.5}.grid{display:flex;flex-wrap:wrap;gap:16px;margin-top:16px}.card{width:480px}.card img{display:block;border-radius:6px}.meta{padding:6px 2px;line-height:1.45}.src{color:#999;font-size:12px}a{color:#7fd}</style>
<h2>Duyệt vị trí gợi ý (${results.length} ảnh)</h2>
<div class="note">Khung <b style="color:#ffd23f">vàng</b> = chỗ app gợi ý người đứng (kiểu chụp mặc định, quy tắc tự động); <b style="color:#ff7043">cam nét đứt</b> = khung đó chưa chứa trọn người đã có trong ảnh; nét <b style="color:#00e5ff">xanh lơ</b> chấm = người mà bộ nhận diện của app tìm ra.
Mỗi khung là kết quả của <b>một</b> lần phân tích trên ảnh tĩnh: <b>không có cảm biến góc máy</b> (không khóa phối cảnh) và <b>không có bộ ổn định</b> nhiều khung như trên điện thoại. Khung được tính trên ảnh đã cắt 3:4 (đúng vùng app dùng).
Nếu ảnh có sẵn người, người đó bị engine coi là "chủ thể" (nền sau lưng họ không biết), nên khung gợi ý có thể trùng hoặc không trùng chỗ họ đang đứng.
Ảnh lấy từ Wikimedia Commons theo giấy phép CC: <b>chỉ để đánh giá nội bộ, không đăng lại</b> (CC BY / BY-SA phải ghi nguồn nếu công bố).</div>
<div class="grid">
${cards}
</div>`
)
const people = results.filter((r) => r.person !== null)
console.log(
  `\n${results.length} ảnh; ${people.length} có người; trọn ${people.filter((r) => r.fit === "whole").length}, chưa trọn ${people.filter((r) => r.fit === "cut").length}; ${results.filter((r) => r.ground).length} ảnh có đất suy từ độ sâu`
)
console.log(`mở: ${OUT}index.html`)
