// So sánh các bản mô hình độ sâu (fp32 / fp16 / lượng tử hóa) và kích thước đầu vào:
//   - tốc độ: trung vị của 11 lần chạy sau 2 lần khởi động, trên một ảnh
//   - độ lệch so với bản chuẩn (fp32, rộng 518) trên 8 ảnh: hệ số tương quan Pearson và sai số trung bình của lưới độ gần
//   - ảnh hưởng tới kết quả cuối: khung gợi ý có đổi so với bản chuẩn không (cùng khung hình, cùng chiếm chỗ từ YOLO-seg)
// Chạy: bun run bench-depth.ts [--threads N] [--models=model,model_int8] [--widths=364,252] [--detail]
//   --detail: in thêm, với mỗi cấu hình, ảnh nào đổi khung so với bản chuẩn và độ tin cậy của bản chuẩn ở ảnh đó
import { env, pipeline, RawImage } from "@huggingface/transformers"
import { coverCrop } from "../src/capture/crop"
import { rgbaToFrame } from "../src/capture/luma"
import { analyzeFrame, type Frame } from "../src/engine"
import { DepthRunner, type DepthConfig, inputHeight } from "./depth-run"
import { YoloSeg } from "./yolo-seg"

env.cacheDir = new URL("./.cache/", import.meta.url).pathname
const GW = 96
const GH = 128
const IMAGES = ["beach.png", "house.jpg", "airport.jpg", "city-streets.jpg", "moraine-lake.png", "new-york.jpg", "football-match.jpg", "savanna.jpg"]
const listArg = (key: string): string[] | undefined => process.argv.find((a) => a.startsWith(`--${key}=`))?.slice(key.length + 3).split(",")
const MODELS = listArg("models") ?? ["model", "model_fp16", "model_int8", "model_uint8", "model_q4", "model_q4f16", "model_bnb4"]
const WIDTHS = (listArg("widths") ?? ["518", "364", "252", "196", "140"]).map(Number)
const detail = process.argv.includes("--detail")
const threads = (() => {
  const eq = process.argv.find((a) => a.startsWith("--threads="))
  const at = process.argv.indexOf("--threads")
  const raw = eq !== undefined ? eq.slice("--threads=".length) : at >= 0 ? process.argv[at + 1] : undefined
  if (raw === undefined) return undefined
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 1) throw new Error(`--threads cần số nguyên dương, nhận được "${raw}"`)
  return n
})()
const imagesDir = new URL("./images/", import.meta.url).pathname

async function load(name: string): Promise<RawImage> {
  const image = await RawImage.read(imagesDir + name)
  const c = coverCrop(image.width, image.height, 3 / 4)
  const cropped = await image.crop([c.originX, c.originY, c.originX + c.width - 1, c.originY + c.height - 1])
  return (await cropped.resize(480, 640)).rgb()
}

function pearson(a: Float32Array, b: Float32Array): number {
  let ma = 0
  let mb = 0
  for (let i = 0; i < a.length; i++) {
    ma += a[i] as number
    mb += b[i] as number
  }
  ma /= a.length
  mb /= a.length
  let sab = 0
  let saa = 0
  let sbb = 0
  for (let i = 0; i < a.length; i++) {
    const da = (a[i] as number) - ma
    const db = (b[i] as number) - mb
    sab += da * db
    saa += da * da
    sbb += db * db
  }
  return sab / Math.sqrt(saa * sbb || 1)
}
const mae = (a: Float32Array, b: Float32Array) => a.reduce((s, v, i) => s + Math.abs(v - (b[i] as number)), 0) / a.length
const median = (xs: number[]) => [...xs].sort((x, y) => x - y)[Math.floor(xs.length / 2)] as number

type Prepared = { name: string; photo: RawImage; frame: Frame; occupancy: Float32Array }
const yolo = await YoloSeg.load(new URL("./models/yolov8n-seg.onnx", import.meta.url).pathname)
const prepared: Prepared[] = []
for (const name of IMAGES) {
  const photo = await load(name)
  const frame = rgbaToFrame((await photo.resize(GW, GH)).rgba().data, GW, GH)
  prepared.push({ name, photo, frame, occupancy: (await yolo.run(photo, GW, GH)).occupancy })
}
const rectOf = (p: Prepared, closeness: Float32Array) => {
  const s = analyzeFrame(p.frame, { scene: { width: GW, height: GH, occupancy: p.occupancy, closeness } }).best
  return { cx: s.rect.x + s.rect.w / 2, y: s.rect.y, conf: s.confidence }
}

// chuẩn: fp32, rộng 518
const refRunner = await DepthRunner.load({ model: "model", width: 518 })
const refGrids = new Map<string, Float32Array>()
for (const p of prepared) refGrids.set(p.name, await refRunner.closeness(p.photo, GW, GH))
const refRects = new Map(prepared.map((p) => [p.name, rectOf(p, refGrids.get(p.name) as Float32Array)]))

// kiểm tra bộ chạy trực tiếp có khớp với transformers.js không (cùng mô hình fp32)
{
  const dp = await pipeline("depth-estimation", "onnx-community/depth-anything-v2-small")
  const first = prepared[0] as Prepared
  const out = (await dp(first.photo)) as unknown as { depth: RawImage }
  const d = await out.depth.resize(GW, GH)
  const theirs = Float32Array.from(d.data as ArrayLike<number>, (v) => v / 255)
  console.log(`kiểm tra bộ chạy: tương quan với transformers.js trên ${first.name} = ${pearson(refGrids.get(first.name) as Float32Array, theirs).toFixed(4)}\n`)
}

type Row = {
  config: string
  sizeMB: number
  size: string
  ms?: { total: number; prep: number; infer: number; min: number; max: number }
  r?: { mean: number; min: number }
  mae?: number
  rects?: { within1: number; dcxMax: number; dyMax: number; dconf: number }
  error?: string
}
const rows: Row[] = []
const timingImage = prepared.find((p) => p.name === "airport.jpg") as Prepared

for (const model of MODELS) {
  const file = Bun.file(new URL(`./models/depth/${model}.onnx`, import.meta.url).pathname)
  for (const width of WIDTHS) {
    const config: DepthConfig = threads === undefined ? { model, width } : { model, width, threads }
    const row: Row = { config: `${model.replace("model_", "").replace("model", "fp32")} @${width}`, sizeMB: +(file.size / 1e6).toFixed(0), size: `${width}×${inputHeight(width)}` }
    try {
      const runner = await DepthRunner.load(config)
      const rs: number[] = []
      const maes: number[] = []
      let within1 = 0
      let dcxMax = 0
      let dyMax = 0
      let dconf = 0
      for (const p of prepared) {
        const g = await runner.closeness(p.photo, GW, GH)
        const ref = refGrids.get(p.name) as Float32Array
        rs.push(pearson(g, ref))
        maes.push(mae(g, ref))
        const a = rectOf(p, g)
        const b = refRects.get(p.name) as ReturnType<typeof rectOf>
        const dcx = Math.abs(a.cx - b.cx)
        const dy = Math.abs(a.y - b.y)
        if (dcx <= 1 / 48 + 1e-6 && dy <= 0.02 + 1e-6) within1++
        else if (detail) console.log(`   đổi khung ở ${p.name}: chuẩn cx=${b.cx.toFixed(2)} y=${b.y.toFixed(2)} tin cậy=${b.conf.toFixed(2)} → cx=${a.cx.toFixed(2)} y=${a.y.toFixed(2)} tin cậy=${a.conf.toFixed(2)}`)
        dcxMax = Math.max(dcxMax, dcx)
        dyMax = Math.max(dyMax, dy)
        dconf += Math.abs(a.conf - b.conf) / prepared.length
      }
      row.r = { mean: rs.reduce((x, y) => x + y, 0) / rs.length, min: Math.min(...rs) }
      row.mae = maes.reduce((x, y) => x + y, 0) / maes.length
      row.rects = { within1, dcxMax, dyMax, dconf }
      for (let i = 0; i < 2; i++) await runner.closeness(timingImage.photo, GW, GH)
      const tot: number[] = []
      const prep: number[] = []
      const inf: number[] = []
      for (let i = 0; i < 11; i++) {
        await runner.closeness(timingImage.photo, GW, GH)
        tot.push(runner.lastMs.prep + runner.lastMs.infer + runner.lastMs.post)
        prep.push(runner.lastMs.prep)
        inf.push(runner.lastMs.infer)
      }
      row.ms = { total: median(tot), prep: median(prep), infer: median(inf), min: Math.min(...tot), max: Math.max(...tot) }
    } catch (e) {
      row.error = e instanceof Error ? e.message.split("\n")[0]?.slice(0, 120) : String(e)
    }
    rows.push(row)
    console.log(JSON.stringify(row))
  }
}

console.log(`\nthreads=${threads ?? "mặc định"}  (đo trên ${timingImage.name}; độ lệch so với fp32@518 trên ${prepared.length} ảnh)`)
console.log("cấu hình".padEnd(16), "MB".padStart(4), "đầu vào".padStart(9), "tổng ms".padStart(8), "(min–max)".padStart(11), "suy luận".padStart(9), "r TB".padStart(7), "r min".padStart(7), "MAE".padStart(7), "khung≤1 bước".padStart(13), "dcx max".padStart(8), "dy max".padStart(7), "dconf".padStart(6))
for (const r of rows) {
  if (r.error || !r.ms || !r.r || !r.rects || r.mae === undefined) {
    console.log(r.config.padEnd(16), String(r.sizeMB).padStart(4), r.size.padStart(9), "LỖI:", r.error)
    continue
  }
  console.log(r.config.padEnd(16), String(r.sizeMB).padStart(4), r.size.padStart(9), r.ms.total.toFixed(0).padStart(8), `${r.ms.min.toFixed(0)}–${r.ms.max.toFixed(0)}`.padStart(11), r.ms.infer.toFixed(0).padStart(9), r.r.mean.toFixed(3).padStart(7), r.r.min.toFixed(3).padStart(7), r.mae.toFixed(3).padStart(7), `${r.rects.within1}/8`.padStart(13), r.rects.dcxMax.toFixed(2).padStart(8), r.rects.dyMax.toFixed(2).padStart(7), r.rects.dconf.toFixed(2).padStart(6))
}
await Bun.write("/private/tmp/claude-501/s/726077228835/scratchpad/bench-depth.json", JSON.stringify(rows, null, 1))
