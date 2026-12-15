// Cảnh không người: engine gợi ý khung nào với từng kiểu chụp (toàn thân / nửa người / chân dung), có và không có phối cảnh (đường chân trời)?
// Mục đích: xem ở cảnh mặt nước thì khung "nửa người sát máy" (như ảnh mẫu của khách: người to, cắt ngang đùi, nước làm nền) có ra được không, và engine chấm nó ra sao.
// Đất = nhãn phân vùng (trang THẬT chạy trong Chrome, work/segment-output.json) giao độ sâu: đúng như app.
// Chạy: cd prototype && bun run review/water-shots.ts [ảnh]   (lần đầu chạy mô hình độ sâu; kết quả được giữ ở work/scene-both.json)
import { RawImage } from "@huggingface/transformers"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import sharp from "sharp"
import { base64ToBytes } from "../../src/capture/base64"
import { downscaleLuma } from "../../src/capture/downscale"
import { rgbaToFrame } from "../../src/capture/luma"
import {
  analyzeFrame,
  DEEPLAB_ADE20K_32,
  type Frame,
  groundGridFromLabels,
  type Rect,
  type ShotStyle,
} from "../../src/engine"
import { groundFromCloseness } from "../../src/scene"
import { DepthRunner } from "../depth-run"

const DIR = new URL("./", import.meta.url).pathname
const OUT = `${DIR}out/`
mkdirSync(OUT, { recursive: true })
const GW = 96
const GH = 128
const CACHE = `${DIR}work/scene-both.json`

type Item = { id: string; kind: string }
const manifest = JSON.parse(readFileSync(`${DIR}manifest.json`, "utf8")) as { items: Item[] }
const detectInput = JSON.parse(readFileSync(`${DIR}work/detect-input.json`, "utf8")) as Record<
  string,
  string
>
const segOutput = JSON.parse(readFileSync(`${DIR}work/segment-output.json`, "utf8")) as Record<
  string,
  { type: string; width: number; height: number; data: string }
>
const scenes = manifest.items.filter((item) => item.kind === "scene")

type Cached = { closeness: number[]; ground: number[]; labels: string }
const cache: Record<string, Cached> = existsSync(CACHE)
  ? (JSON.parse(readFileSync(CACHE, "utf8")) as Record<string, Cached>)
  : {}
let depth: DepthRunner | null = null

export type SceneData = {
  id: string
  frame: Frame
  closeness: Float32Array
  ground: Float32Array
  labels: Uint8Array
}

export async function loadScenes(): Promise<SceneData[]> {
  const out: SceneData[] = []
  for (const item of scenes) {
    const jpeg = Buffer.from(detectInput[item.id] as string, "base64")
    const { data, info } = await sharp(jpeg)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    const frame = downscaleLuma(rgbaToFrame(new Uint8Array(data), info.width, info.height), GW, GH)
    let entry = cache[item.id]
    if (entry === undefined) {
      depth ??= await DepthRunner.load({ model: "model_int8", width: 252 })
      const closeness = await depth.closeness(
        new RawImage(new Uint8ClampedArray(data), info.width, info.height, 4).rgb(),
        GW,
        GH
      )
      const seg = segOutput[item.id]
      if (seg === undefined || seg.type !== "labels")
        throw new Error(`thiếu kết quả phân vùng của ${item.id}`)
      const labels = base64ToBytes(seg.data)
      const segGround = groundGridFromLabels(
        { width: seg.width, height: seg.height, labels },
        DEEPLAB_ADE20K_32,
        GW,
        GH
      ) as Float32Array
      const depthGround = groundFromCloseness(closeness, GW, GH)
      const ground =
        depthGround === null
          ? segGround
          : Float32Array.from(segGround, (v, i) => Math.min(v, depthGround[i] as number))
      entry = { closeness: Array.from(closeness), ground: Array.from(ground), labels: seg.data }
      cache[item.id] = entry
    }
    out.push({
      id: item.id,
      frame,
      closeness: Float32Array.from(entry.closeness),
      ground: Float32Array.from(entry.ground),
      labels: base64ToBytes(entry.labels),
    })
  }
  writeFileSync(CACHE, JSON.stringify(cache))
  return out
}

if (import.meta.main) {
  const only = process.argv[2]
  const data = (await loadScenes()).filter((s) => only === undefined || s.id.startsWith(only))
  const SHOTS: ShotStyle[] = ["full", "half", "portrait"]
  const f = (n: number) => n.toFixed(2)
  const pct = (r: Rect) => `y ${f(r.y)} h ${f(r.h)} x ${f(r.x)} w ${f(r.w)}`
  for (const s of data) {
    console.log(
      `\n${s.id}  (đất: ${((s.ground.reduce((a, b) => a + b, 0) / s.ground.length) * 100).toFixed(0)}% ảnh)`
    )
    for (const horizonY of [undefined, 0.5] as const) {
      for (const shot of SHOTS) {
        const scene = { width: GW, height: GH, closeness: s.closeness, ground: s.ground }
        const a = analyzeFrame(s.frame, {
          shot,
          rule: "auto",
          scene,
          ...(horizonY === undefined ? {} : { horizonY }),
        })
        const p = a.partsOf(a.best.rect)
        console.log(
          `  ${(horizonY === undefined ? "tự do" : "chân trời 0,5").padEnd(13)} ${shot.padEnd(8)} ${pct(a.best.rect)}  ungrounded ${f(p.ungrounded)}  edge ${f(p.edge)}  conf ${f(a.best.confidence)}`
        )
      }
    }
  }
}
