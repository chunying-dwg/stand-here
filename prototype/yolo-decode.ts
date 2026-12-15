// Giải mã đầu ra của YOLO-seg kiểu Ultralytics (v8 / 11): hàm thuần, không phụ thuộc onnxruntime, có test.
//   output0: [1, 4 + nc + nm, A]  (cx, cy, w, h theo pixel ảnh letterbox; nc điểm lớp đã qua sigmoid; nm hệ số mặt nạ)
//   output1: [1, nm, P, P]        (nguyên mẫu mặt nạ; P = size/4)
import type { Rect } from "../src/engine"

export type Letterbox = {
  readonly size: number
  readonly scale: number
  readonly padX: number
  readonly padY: number
}

/** Thu nhỏ giữ tỉ lệ rồi đệm đều hai bên cho vừa khung vuông size×size (như Ultralytics). */
export function letterbox(srcW: number, srcH: number, size = 640): Letterbox {
  const scale = Math.min(size / srcW, size / srcH)
  const newW = Math.round(srcW * scale)
  const newH = Math.round(srcH * scale)
  return { size, scale, padX: Math.floor((size - newW) / 2), padY: Math.floor((size - newH) / 2) }
}

export type Detection = {
  readonly classId: number
  readonly score: number
  /** Khung chuẩn hóa theo ảnh gốc, 0..1. */
  readonly box: Rect
  /** Hệ số mặt nạ (nm số). */
  readonly coeffs: Float32Array
}

export type DecodeOptions = {
  readonly numClasses: number
  readonly numMasks: number
  readonly confidence: number
  readonly iou: number
  readonly maxDetections: number
}

const iouOf = (a: Rect, b: Rect): number => {
  const w = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x))
  const h = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
  const inter = w * h
  return inter / (a.w * a.h + b.w * b.h - inter || 1)
}

export function decodeDetections(
  output: Float32Array,
  anchors: number,
  lb: Letterbox,
  srcW: number,
  srcH: number,
  opt: DecodeOptions
): Detection[] {
  const rows = 4 + opt.numClasses + opt.numMasks
  if (output.length < rows * anchors)
    throw new Error(`đầu ra YOLO thiếu dữ liệu: ${output.length} < ${rows * anchors}`)
  const candidates: Detection[] = []
  for (let i = 0; i < anchors; i++) {
    let best = -1
    let bestScore = opt.confidence
    for (let k = 0; k < opt.numClasses; k++) {
      const s = output[(4 + k) * anchors + i] as number
      if (s >= bestScore) {
        bestScore = s
        best = k
      }
    }
    if (best < 0) continue
    const cx = output[i] as number
    const cy = output[anchors + i] as number
    const w = output[2 * anchors + i] as number
    const h = output[3 * anchors + i] as number
    const x0 = Math.max(0, (cx - w / 2 - lb.padX) / lb.scale)
    const y0 = Math.max(0, (cy - h / 2 - lb.padY) / lb.scale)
    const x1 = Math.min(srcW, (cx + w / 2 - lb.padX) / lb.scale)
    const y1 = Math.min(srcH, (cy + h / 2 - lb.padY) / lb.scale)
    if (x1 <= x0 || y1 <= y0) continue
    const coeffs = new Float32Array(opt.numMasks)
    for (let j = 0; j < opt.numMasks; j++) coeffs[j] = output[(4 + opt.numClasses + j) * anchors + i] as number
    candidates.push({
      classId: best,
      score: bestScore,
      box: { x: x0 / srcW, y: y0 / srcH, w: (x1 - x0) / srcW, h: (y1 - y0) / srcH },
      coeffs,
    })
  }
  candidates.sort((a, b) => b.score - a.score)
  const kept: Detection[] = []
  for (const c of candidates) {
    if (kept.length >= opt.maxDetections) break
    if (kept.every((k) => k.classId !== c.classId || iouOf(k.box, c.box) < opt.iou)) kept.push(c)
  }
  return kept
}

/**
 * Mặt nạ của một vật thể lấy mẫu trên lưới gw×gh của ẢNH GỐC (không phải ảnh letterbox).
 * Mỗi ô: đổi tâm ô sang tọa độ nguyên mẫu, nội suy hai chiều tổng hệ số·nguyên mẫu, sigmoid > 0,5, và phải nằm trong khung (Ultralytics cũng cắt mặt nạ theo khung).
 */
export function maskOnGrid(
  det: Detection,
  protos: Float32Array,
  protoSize: number,
  lb: Letterbox,
  srcW: number,
  srcH: number,
  gw: number,
  gh: number
): Uint8Array {
  const nm = det.coeffs.length
  const plane = protoSize * protoSize
  if (protos.length < nm * plane) throw new Error(`nguyên mẫu thiếu dữ liệu: ${protos.length} < ${nm * plane}`)
  const out = new Uint8Array(gw * gh)
  const toProto = protoSize / lb.size
  for (let gy = 0; gy < gh; gy++) {
    const ny = (gy + 0.5) / gh
    if (ny < det.box.y || ny > det.box.y + det.box.h) continue
    const py = (ny * srcH * lb.scale + lb.padY) * toProto - 0.5
    for (let gx = 0; gx < gw; gx++) {
      const nx = (gx + 0.5) / gw
      if (nx < det.box.x || nx > det.box.x + det.box.w) continue
      const px = (nx * srcW * lb.scale + lb.padX) * toProto - 0.5
      const x0 = Math.max(0, Math.min(protoSize - 1, Math.floor(px)))
      const y0 = Math.max(0, Math.min(protoSize - 1, Math.floor(py)))
      const x1 = Math.min(protoSize - 1, x0 + 1)
      const y1 = Math.min(protoSize - 1, y0 + 1)
      const fx = Math.max(0, Math.min(1, px - x0))
      const fy = Math.max(0, Math.min(1, py - y0))
      let logit = 0
      for (let k = 0; k < nm; k++) {
        const base = k * plane
        const v =
          (protos[base + y0 * protoSize + x0] as number) * (1 - fx) * (1 - fy) +
          (protos[base + y0 * protoSize + x1] as number) * fx * (1 - fy) +
          (protos[base + y1 * protoSize + x0] as number) * (1 - fx) * fy +
          (protos[base + y1 * protoSize + x1] as number) * fx * fy
        logit += (det.coeffs[k] as number) * v
      }
      if (logit > 0) out[gy * gw + gx] = 1 // sigmoid(logit) > 0.5 ⇔ logit > 0
    }
  }
  return out
}
