// Quét trọng số phạt "chân không đứng được" trên bản SAO của engine ($S/engine-w, đọc UG từ môi trường): thử nghiệm, không đụng mã thật.
// Chạy: cd prototype && bun run review/sweep-weight.ts
import { RawImage } from "@huggingface/transformers"
import { readFileSync } from "node:fs"
import sharp from "sharp"
import { base64ToBytes } from "../../src/capture/base64"
import { downscaleLuma } from "../../src/capture/downscale"
import { rgbaToFrame } from "../../src/capture/luma"
import { largestPerson, type PersonBox } from "../../src/detector/protocol"
import { DEEPLAB_ADE20K_32, DEFAULT_SHOT, groundGridFromLabels, type Rect } from "../../src/engine"
import { composeScene, groundFromCloseness } from "../../src/scene"
import { DepthRunner } from "../depth-run"

const DIR = new URL("./", import.meta.url).pathname
const GW = 96
const GH = 128
const manifest = JSON.parse(readFileSync(`${DIR}manifest.json`, "utf8")) as { items: { id: string; kind: string }[] }
const detectInput = JSON.parse(readFileSync(`${DIR}work/detect-input.json`, "utf8")) as Record<string, string>
const detectOutput = JSON.parse(readFileSync(`${DIR}work/detect-output.json`, "utf8")) as Record<string, { type: string; people?: PersonBox[] }>
const segOutput = JSON.parse(readFileSync(`${DIR}work/segment-output.json`, "utf8")) as Record<string, { width: number; height: number; data: string }>
const depth = await DepthRunner.load({ model: "model_int8", width: 252 })
const WATER = new Set([22, 27])
const standable = new Set(DEEPLAB_ADE20K_32.standable ?? [])
const { analyzeFrame } = (await import("/private/tmp/claude-501/s/726077228835/scratchpad/engine-w/index.ts")) as typeof import("../../src/engine")

function feet(labels: Uint8Array, r: Rect, pred: (l: number) => boolean): number {
  const y0 = Math.max(0, Math.floor((r.y + r.h * 0.9) * GH))
  const y1 = Math.min(GH, Math.ceil((r.y + r.h) * GH))
  const x0 = Math.floor((r.x + r.w * 0.2) * GW)
  const x1 = Math.ceil((r.x + r.w * 0.8) * GW)
  let n = 0, hit = 0
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { n++; if (pred(labels[y * GW + x] as number)) hit++ }
  return n === 0 ? 0 : hit / n
}

const ug = Number(process.env.UG ?? 0.8)
const lines: string[] = []
let water = 0, notStand = 0, n = 0
const sum: Record<string, unknown> = {}
for (const item of manifest.items) {
  if (item.kind !== "scene") continue
  const jpeg = Buffer.from(detectInput[item.id] as string, "base64")
  const { data, info } = await sharp(jpeg).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const frame = downscaleLuma(rgbaToFrame(new Uint8Array(data), info.width, info.height), GW, GH)
  const closeness = await depth.closeness(new RawImage(new Uint8ClampedArray(data), info.width, info.height, 4).rgb(), GW, GH)
  const seg = segOutput[item.id] as { width: number; height: number; data: string }
  const labels = base64ToBytes(seg.data)
  const segGround = groundGridFromLabels({ width: seg.width, height: seg.height, labels }, DEEPLAB_ADE20K_32, GW, GH) as Float32Array
  const depthGround = groundFromCloseness(closeness, GW, GH)
  const both = depthGround === null ? segGround : Float32Array.from(segGround, (v, i) => Math.min(v, depthGround[i] as number))
  const scene = composeScene(frame, { width: GW, height: GH, closeness, ground: both }, null)
  const best = analyzeFrame(frame, { shot: DEFAULT_SHOT, rule: "auto", ...(scene === null ? {} : { scene }) }).best
  const w = feet(labels, best.rect, (l) => WATER.has(l))
  const s = feet(labels, best.rect, (l) => standable.has(l))
  n++
  if (w >= 0.3) water++
  if (s < 0.7) notStand++
  lines.push(`${item.id} x${best.rect.x.toFixed(2)} y${best.rect.y.toFixed(2)} h${best.rect.h.toFixed(2)} nước ${w.toFixed(2)} đứng ${s.toFixed(2)} tin ${best.confidence.toFixed(2)}`)
  sum[item.id] = best.rect
}
console.log(`UG=${ug}: chân ≥30% nước ${water}/${n}; chân đứng được <70% ${notStand}/${n}`)
if (process.env.VERBOSE) console.log(lines.join("\n"))
