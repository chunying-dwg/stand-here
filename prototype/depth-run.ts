// Chạy Depth Anything V2 small bằng onnxruntime-node trực tiếp (không qua transformers.js),
// để chọn được bản mô hình (fp32/fp16/lượng tử hóa) và kích thước đầu vào.
import * as ort from "onnxruntime-node"
import type { RawImage } from "@huggingface/transformers"

export type DepthConfig = {
  /** tên tệp trong prototype/models/depth, không có đuôi (ví dụ "model", "model_fp16") */
  readonly model: string
  /** chiều rộng đầu vào, bội của 14. Chiều cao theo tỉ lệ 4:3 dọc, cũng làm tròn về bội của 14 */
  readonly width: number
  /** số luồng của onnxruntime; bỏ trống = mặc định của thư viện */
  readonly threads?: number
}

const MEAN = [0.485, 0.456, 0.406] as const
const STD = [0.229, 0.224, 0.225] as const

export const inputHeight = (width: number): number => Math.round(((width * 4) / 3) / 14) * 14

// half <-> float (IEEE 754 binary16), đủ cho đầu vào/đầu ra của bản fp16
const f32 = new Float32Array(1)
const u32 = new Uint32Array(f32.buffer)
export function toHalfBits(x: number): number {
  f32[0] = x
  const b = u32[0] as number
  const sign = (b >>> 16) & 0x8000
  let exp = ((b >>> 23) & 0xff) - 127 + 15
  const mant = b & 0x7fffff
  if (exp >= 31) return sign | 0x7c00
  if (exp <= 0) {
    if (exp < -10) return sign
    const m = (mant | 0x800000) >> (1 - exp)
    return sign | ((m + 0x1000) >> 13)
  }
  return sign | (exp << 10) | ((mant + 0x1000) >> 13)
}
export function fromHalfBits(h: number): number {
  const sign = h & 0x8000 ? -1 : 1
  const exp = (h >> 10) & 0x1f
  const mant = h & 0x3ff
  if (exp === 0) return sign * 2 ** -14 * (mant / 1024)
  if (exp === 31) return mant ? Number.NaN : sign * Number.POSITIVE_INFINITY
  return sign * 2 ** (exp - 15) * (1 + mant / 1024)
}

export class DepthRunner {
  /** thời gian của lần chạy gần nhất (ms): tiền xử lý / suy luận / hậu xử lý */
  lastMs = { prep: 0, infer: 0, post: 0 }

  private constructor(
    private readonly session: ort.InferenceSession,
    readonly config: DepthConfig,
    private readonly inputType: string
  ) {}

  static async load(config: DepthConfig): Promise<DepthRunner> {
    const path = new URL(`./models/depth/${config.model}.onnx`, import.meta.url).pathname
    const options: ort.InferenceSession.SessionOptions = {}
    if (config.threads !== undefined) options.intraOpNumThreads = config.threads
    const session = await ort.InferenceSession.create(path, options)
    const meta = session.inputMetadata[0]
    const inputType = meta && meta.isTensor ? String(meta.type) : "float32"
    return new DepthRunner(session, config, inputType)
  }

  /** Trả về lưới độ gần gw×gh, 0..1 (1 = gần nhất), chuẩn hóa min–max theo từng khung. */
  async closeness(photo: RawImage, gw: number, gh: number): Promise<Float32Array> {
    const t0 = performance.now()
    const w = this.config.width
    const h = inputHeight(w)
    const resized = await photo.rgb().resize(w, h)
    const plane = w * h
    const chw = new Float32Array(3 * plane)
    for (let i = 0; i < plane; i++) {
      for (let c = 0; c < 3; c++) chw[c * plane + i] = ((resized.data[i * 3 + c] as number) / 255 - (MEAN[c] as number)) / (STD[c] as number)
    }
    const tensor =
      this.inputType === "float16"
        ? new ort.Tensor("float16", Uint16Array.from(chw, toHalfBits), [1, 3, h, w])
        : new ort.Tensor("float32", chw, [1, 3, h, w])
    const t1 = performance.now()
    const out = await this.session.run({ [this.session.inputNames[0] as string]: tensor })
    const t2 = performance.now()
    const result = out[this.session.outputNames[0] as string] as ort.Tensor
    const raw =
      result.type === "float16"
        ? Float32Array.from(result.data as Uint16Array, fromHalfBits)
        : (result.data as Float32Array)
    const dh = result.dims[result.dims.length - 2] as number
    const dw = result.dims[result.dims.length - 1] as number
    const grid = boxDownsample(minMax(raw), dw, dh, gw, gh)
    this.lastMs = { prep: t1 - t0, infer: t2 - t1, post: performance.now() - t2 }
    return grid
  }
}

function minMax(a: Float32Array): Float32Array {
  let lo = Number.POSITIVE_INFINITY
  let hi = Number.NEGATIVE_INFINITY
  for (let i = 0; i < a.length; i++) {
    const v = a[i] as number
    if (v < lo) lo = v
    if (v > hi) hi = v
  }
  const range = hi - lo || 1
  return Float32Array.from(a, (v) => (v - lo) / range)
}

/** Trung bình theo ô (box filter) từ sw×sh xuống dw×dh. */
export function boxDownsample(src: Float32Array, sw: number, sh: number, dw: number, dh: number): Float32Array {
  const out = new Float32Array(dw * dh)
  for (let y = 0; y < dh; y++) {
    const y0 = Math.floor((y * sh) / dh)
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * sh) / dh))
    for (let x = 0; x < dw; x++) {
      const x0 = Math.floor((x * sw) / dw)
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * sw) / dw))
      let sum = 0
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) sum += src[yy * sw + xx] as number
      out[y * dw + x] = sum / ((y1 - y0) * (x1 - x0))
    }
  }
  return out
}
