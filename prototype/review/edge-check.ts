// Kiểm EDGE_MARGIN: khi người THẬT chạm mép ảnh (theo mặt nạ), khung nhận diện có luôn nằm trong 1% cách mép không? Và ngược lại: người cách mép > 3% mà khung nhận diện lại sát mép < 1% (báo cắt nhầm)?
import { readFileSync } from "node:fs"
import type { Rect } from "../../src/engine"
import { EDGE_MARGIN, touchesEdge } from "../../src/screens/person-fit"
type Pair = { id: string; det: Rect; gt: Rect }
const pairs = JSON.parse(readFileSync(new URL("./work/measure-pairs.json", import.meta.url).pathname, "utf8")) as Pair[]
const dist = (b: Rect) => ({ l: b.x, r: 1 - (b.x + b.w), t: b.y, b: 1 - (b.y + b.h) })
const keys = ["l", "r", "t", "b"] as const
console.log("EDGE_MARGIN =", EDGE_MARGIN)
let touchGt = 0, touchGtDetOk = 0, farGt = 0, farGtDetFalse = 0
for (const p of pairs) {
  const g = dist(p.gt), d = dist(p.det)
  for (const k of keys) {
    if (g[k] <= 0.01) { touchGt++; if (d[k] <= EDGE_MARGIN) touchGtDetOk++; else console.log(`  người chạm mép ${k} (mặt nạ ${(g[k] * 100).toFixed(1)}%) nhưng khung nhận diện cách mép ${(d[k] * 100).toFixed(1)}%  ← ${p.id}: app KHÔNG báo cắt do mép`) }
    if (g[k] > 0.03) { farGt++; if (d[k] <= EDGE_MARGIN) { farGtDetFalse++; console.log(`  người cách mép ${k} ${(g[k] * 100).toFixed(1)}% nhưng khung nhận diện sát mép (${(d[k] * 100).toFixed(1)}%)  ← ${p.id}: app báo cắt NHẦM`) } }
  }
}
console.log(`người chạm mép (≤1% theo mặt nạ): ${touchGt} phía; khung nhận diện cũng ≤ ${EDGE_MARGIN * 100}% cách mép: ${touchGtDetOk}`)
console.log(`người cách mép > 3%: ${farGt} phía; khung nhận diện lại ≤ ${EDGE_MARGIN * 100}% cách mép: ${farGtDetFalse}`)
const gaps = pairs.flatMap((p) => keys.filter((k) => dist(p.gt)[k] <= 0.01).map((k) => dist(p.det)[k]))
console.log("khoảng cách khung nhận diện tới mép khi người chạm mép: lớn nhất", (Math.max(...gaps) * 100).toFixed(2) + "%")
void touchesEdge
