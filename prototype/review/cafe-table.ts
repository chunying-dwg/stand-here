import { readFileSync } from "node:fs"
import { base64ToBytes } from "../../src/capture/base64"
import { DEEPLAB_ADE20K_32, groundGridFromLabels } from "../../src/engine"
import { groundFromCloseness } from "../../src/scene"
const DIR = new URL("./", import.meta.url).pathname
const GW = 96, GH = 128
const cache = JSON.parse(readFileSync(`${DIR}work/cafe-both.json`, "utf8")) as Record<string, { closeness: number[]; ground: number[]; labels: string }>
for (const id of ["11-cafe", "14-cafe", "06-cafe", "05-cafe", "07-cafe"]) {
  const e = cache[id]!
  const labels = base64ToBytes(e.labels)
  const closeness = Float32Array.from(e.closeness)
  const seg = groundGridFromLabels({ width: GW, height: GH, labels }, DEEPLAB_ADE20K_32, GW, GH) as Float32Array
  const dg = groundFromCloseness(closeness, GW, GH)
  const mean = (a: ArrayLike<number> | null) => (a === null ? "null" : ((Array.from(a).reduce((x, y) => x + y, 0) / a.length) * 100).toFixed(0) + "%")
  const hist = new Map<number, number>()
  for (const l of labels) hist.set(l, (hist.get(l) ?? 0) + 1)
  const top = [...hist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([l, n]) => `${l}${DEEPLAB_ADE20K_32.standable?.includes(l) ? "*" : ""}:${((n / labels.length) * 100).toFixed(0)}%`).join(" ")
  console.log(id, "đất theo nhãn", mean(seg), "| đất theo độ sâu", mean(dg), "| giao", mean(e.ground), "| lớp nhiều nhất (* = đứng được):", top)
}
