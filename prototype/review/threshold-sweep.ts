// Quét ngưỡng FIT_ENTER bằng mọi cặp (khung nhận diện, đường bao sát) — theo từng phía, bỏ các phía mà người chạm mép ảnh (khi đó app báo "cắt" bất kể ngưỡng).
// Chạy: cd prototype && bun run review/threshold-sweep.ts   (cần work/measure-pairs.json do measure.ts ghi)
import { readFileSync } from "node:fs"
import type { Rect } from "../../src/engine"
type Pair = { id: string; det: Rect; gt: Rect; cutBy: { l: boolean; r: boolean; t: boolean; b: boolean } }
const pairs = JSON.parse(readFileSync(new URL("./work/measure-pairs.json", import.meta.url).pathname, "utf8")) as Pair[]
const excess = (p: Pair) => ({ l: (p.gt.x - p.det.x) / p.gt.w, r: (p.det.x + p.det.w - (p.gt.x + p.gt.w)) / p.gt.w, t: (p.gt.y - p.det.y) / p.gt.h, b: (p.det.y + p.det.h - (p.gt.y + p.gt.h)) / p.gt.h })
const keys = ["l", "r", "t", "b"] as const
const sides = pairs.flatMap((p) => keys.filter((k) => !p.cutBy[k]).map((k) => ({ id: p.id, k, e: excess(p)[k] })))
const mean = sides.reduce((a, s) => a + s.e, 0) / sides.length
const sd = Math.sqrt(sides.reduce((a, s) => a + (s.e - mean) ** 2, 0) / sides.length)
console.log(`phía đo được: ${sides.length}; trung bình ${(mean * 100).toFixed(2)}%, độ lệch chuẩn ${(sd * 100).toFixed(2)}%`)
const ts = [0.05, 0.06, 0.07, 0.08, 0.1, 0.12]
// Bỏ 2 trường hợp đã xem ảnh và thấy khung nhận diện đúng (36: mặt nạ bỏ sót bàn chân sau; 37: hai người chồng nhau) khỏi nhóm "người đứng vừa khít".
const EXPLAINED = new Set(["36-person", "37-person"])
const personWorst = pairs.map((p) => ({ id: p.id, w: Math.max(0, ...keys.filter((k) => !p.cutBy[k]).map((k) => excess(p)[k])) }))
console.log("\nBáo nhầm 'cắt' khi người đứng vừa khít khung (mức nới m mỗi phía) — tỉ lệ người bị báo cắt, nhỏ là tốt:")
console.log("m        " + ts.map((t) => `t=${(t * 100).toFixed(0)}%`.padStart(8)).join(""))
for (const m of [0, 0.02, 0.04]) {
  for (const [label, filt] of [["tất cả", () => true], ["bỏ 2 ca đã giải thích", (x: { id: string }) => !EXPLAINED.has(x.id)]] as const) {
    const set = personWorst.filter(filt)
    console.log(`${(m * 100).toFixed(0)}% ${label.padEnd(24)}` + ts.map((t) => `${((set.filter((x) => x.w - m > t).length / set.length) * 100).toFixed(0)}%`.padStart(8)).join(""))
  }
}
console.log(`(n = ${pairs.length} người, ${pairs.length - EXPLAINED.size} sau khi bỏ 2 ca)`)
console.log("\nBỏ sót 'cắt' khi người THẬT SỰ lòi ra o (một phía bất kỳ) — tỉ lệ báo cắt, lớn là tốt:")
console.log("o        " + ts.map((t) => `t=${(t * 100).toFixed(0)}%`.padStart(8)).join(""))
for (const o of [0.05, 0.1, 0.15]) {
  console.log(`${(o * 100).toFixed(0)}%      ` + ts.map((t) => `${((sides.filter((s) => s.e + o > t).length / sides.length) * 100).toFixed(0)}%`.padStart(8)).join(""))
}
