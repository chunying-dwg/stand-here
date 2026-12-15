// "Khung của bộ nhận diện thật (EfficientDet) có sát người không?" — so khung của nó với đường bao sát của người lấy từ mặt nạ YOLO-seg.
// Mức lòi ra mỗi phía = (phần khung nhận diện vượt ra ngoài người) / kích thước người ở chiều đó: đúng đại lượng mà `person-fit.ts` so với ngưỡng.
// Chạy: cd prototype && bun run review/measure.ts   (cần work/gt.json và work/detect-output.json từ measure-prep.ts + detect.mjs)
import { readFileSync, writeFileSync } from "node:fs"
import type { Rect } from "../../src/engine"
import { largestPerson, type PersonBox } from "../../src/detector/protocol"
import { EDGE_MARGIN, FIT_ENTER, FIT_LEAVE, nextPersonFit, touchesEdge } from "../../src/screens/person-fit"

const DIR = new URL("./", import.meta.url).pathname
const gt = JSON.parse(readFileSync(`${DIR}work/gt.json`, "utf8")) as Record<string, { box: Rect; score: number; area: number }[]>
const det = JSON.parse(readFileSync(`${DIR}work/detect-output.json`, "utf8")) as Record<string, { type: string; people?: PersonBox[] }>
const manifest = JSON.parse(readFileSync(`${DIR}manifest.json`, "utf8")) as { items: { id: string; title: string }[] }

const iou = (a: Rect, b: Rect) => {
  const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x))
  const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
  const i = x * y
  return i / (a.w * a.h + b.w * b.h - i)
}
const pct = (v: number[], p: number) => { const s = [...v].sort((a, b) => a - b); return s.length === 0 ? Number.NaN : s[Math.min(s.length - 1, Math.max(0, Math.round((s.length - 1) * p)))] as number }
const fmt = (v: number) => (Number.isFinite(v) ? `${(v * 100).toFixed(1)}%`.padStart(7) : "    n/a")

type Pair = { id: string; det: Rect; gt: Rect; iou: number; cutBy: { l: boolean; r: boolean; t: boolean; b: boolean } }
const pairs: Pair[] = []
let withDet = 0, withGt = 0, unmatched = 0
for (const item of manifest.items) {
  const r = det[item.id]
  const subject = r?.type === "result" ? largestPerson(r.people ?? []) : null // đúng bộ chọn người của app
  const gts = (gt[item.id] ?? []).filter((g) => g.area >= 0.01)
  if (subject !== null) withDet++
  if (gts.length > 0) withGt++
  if (subject === null) continue
  let best: { box: Rect; iou: number } | null = null
  for (const g of gts) { const v = iou(subject.box, g.box); if (best === null || v > best.iou) best = { box: g.box, iou: v } }
  if (best === null || best.iou < 0.5) { unmatched++; continue }
  const e = EDGE_MARGIN
  pairs.push({ id: item.id, det: subject.box, gt: best.box, iou: best.iou, cutBy: { l: best.box.x <= e, r: best.box.x + best.box.w >= 1 - e, t: best.box.y <= e, b: best.box.y + best.box.h >= 1 - e } })
}
console.log(`ảnh có người theo EfficientDet (sau bộ lọc của app): ${withDet}; theo YOLO: ${withGt}; ghép được cặp (IoU ≥ 0,5): ${pairs.length}; không ghép được: ${unmatched}`)

const side = (p: Pair) => ({
  l: (p.gt.x - p.det.x) / p.gt.w,
  r: (p.det.x + p.det.w - (p.gt.x + p.gt.w)) / p.gt.w,
  t: (p.gt.y - p.det.y) / p.gt.h,
  b: (p.det.y + p.det.h - (p.gt.y + p.gt.h)) / p.gt.h,
})
console.log("\nMức khung nhận diện vượt ra ngoài người (dương = rộng hơn người), theo kích thước người; chỉ tính phía KHÔNG bị mép ảnh cắt:")
console.log("phía    n   trung vị      p10      p90      lớn nhất   nhỏ nhất")
const all: number[] = []
for (const [key, name] of [["l", "trái"], ["r", "phải"], ["t", "trên"], ["b", "dưới"]] as const) {
  const v = pairs.filter((p) => !p.cutBy[key]).map((p) => side(p)[key])
  all.push(...v)
  console.log(`${name.padEnd(6)} ${String(v.length).padStart(3)} ${fmt(pct(v, 0.5))} ${fmt(pct(v, 0.1))} ${fmt(pct(v, 0.9))} ${fmt(Math.max(...v))} ${fmt(Math.min(...v))}`)
}
console.log(`mọi phía ${String(all.length).padStart(3)} ${fmt(pct(all, 0.5))} ${fmt(pct(all, 0.1))} ${fmt(pct(all, 0.9))}`)
const worst = pairs.map((p) => ({ p, m: Math.max(0, ...(["l", "r", "t", "b"] as const).filter((k) => !p.cutBy[k]).map((k) => side(p)[k])) }))
console.log("\nTừng ảnh (mức lòi lớn nhất của khung nhận diện so với người; * = người chạm mép ảnh):")
for (const { p, m } of worst.sort((a, b) => b.m - a.m)) {
  const s = side(p)
  console.log(`${p.id.padEnd(10)} lớn nhất ${fmt(m)}  [trái ${fmt(s.l)} phải ${fmt(s.r)} trên ${fmt(s.t)} dưới ${fmt(s.b)}] IoU ${p.iou.toFixed(2)}${Object.values(p.cutBy).some(Boolean) ? " *" : ""}  cao người ${(p.gt.h * 100).toFixed(0)}% ảnh`)
}

// Mô phỏng: người đứng đúng khung gợi ý (khung = đường bao sát của người nới ra `margin` mỗi phía): app có báo "trọn" không, theo từng ngưỡng?
const notEdge = pairs.filter((p) => !touchesEdge(p.det) && !Object.values(p.cutBy).some(Boolean))
console.log(`\nMô phỏng "người đứng vào khung" (chỉ ${notEdge.length} ảnh người không chạm mép): tỉ lệ app báo TRỌN theo ngưỡng vào FIT_ENTER`)
console.log("khung nới (mỗi phía)      " + [0.05, 0.08, 0.1, 0.12, 0.15].map((t) => `ngưỡng ${(t * 100).toFixed(0).padStart(2)}%`).join("  "))
for (const margin of [0, 0.02, 0.05]) {
  const row = [0.05, 0.08, 0.1, 0.12, 0.15].map((t) => {
    const ok = notEdge.filter((p) => {
      const f: Rect = { x: p.gt.x - margin * p.gt.w, y: p.gt.y - margin * p.gt.h, w: p.gt.w * (1 + 2 * margin), h: p.gt.h * (1 + 2 * margin) }
      const o = Math.max(0, (f.x - p.det.x) / p.det.w, (p.det.x + p.det.w - (f.x + f.w)) / p.det.w, (f.y - p.det.y) / p.det.h, (p.det.y + p.det.h - (f.y + f.h)) / p.det.h)
      return o <= t
    }).length
    return `${((ok / notEdge.length) * 100).toFixed(0).padStart(3)}% (${ok}/${notEdge.length})`.padStart(14)
  })
  console.log(`${(margin * 100).toFixed(0).padStart(2)}% (người vừa khít khung)${margin ? "" : ""}  ${row.join("  ")}`)
}
// Ngược lại: người THỰC SỰ lòi ra khỏi khung `over` (theo kích thước người, một phía bất kỳ): app có báo "cắt" không?
console.log("\nMô phỏng ngược: người thật sự lòi ra khỏi khung về một phía; tỉ lệ app báo CẮT (mong muốn cao) theo ngưỡng")
console.log("lòi thật   " + [0.05, 0.08, 0.1, 0.12, 0.15].map((t) => `ngưỡng ${(t * 100).toFixed(0).padStart(2)}%`).join("  "))
for (const over of [0.05, 0.1, 0.15, 0.2, 0.3]) {
  const row = [0.05, 0.08, 0.1, 0.12, 0.15].map((t) => {
    let cut = 0, total = 0
    for (const p of notEdge) for (const sideName of ["l", "r", "t", "b"] as const) {
      const f: Rect = { ...p.gt }
      if (sideName === "l") { f.x = p.gt.x + over * p.gt.w; f.w = p.gt.w * (1 - over) }
      if (sideName === "r") f.w = p.gt.w * (1 - over)
      if (sideName === "t") { f.y = p.gt.y + over * p.gt.h; f.h = p.gt.h * (1 - over) }
      if (sideName === "b") f.h = p.gt.h * (1 - over)
      const o = Math.max(0, (f.x - p.det.x) / p.det.w, (p.det.x + p.det.w - (f.x + f.w)) / p.det.w, (f.y - p.det.y) / p.det.h, (p.det.y + p.det.h - (f.y + f.h)) / p.det.h)
      total++
      if (o > t) cut++
    }
    return `${((cut / total) * 100).toFixed(0).padStart(3)}%`.padStart(14)
  })
  console.log(`${(over * 100).toFixed(0).padStart(3)}%      ${row.join("  ")}`)
}
console.log(`\nngưỡng hiện tại: vào ${FIT_ENTER * 100}%, rời ${FIT_LEAVE * 100}%`)
writeFileSync(`${DIR}work/measure-pairs.json`, JSON.stringify(pairs))
void nextPersonFit
