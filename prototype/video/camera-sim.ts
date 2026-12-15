// Mô phỏng máy cầm tay: từ MỘT ảnh thật dựng chuỗi khung với tư thế camera biết trước (dịch, phóng, xoay) cộng nhiễu cảm biến.
// Vì biết tư thế thật nên đo được khách quan độ dịch của nội dung mà không cần ai gán nhãn.
// Giới hạn: cảnh đứng yên (không có người đi lại), chỉ chuyển động của camera, không có nhòe do chuyển động hay rolling shutter.
import { rng } from "../../src/engine/synthetic"

export type Pose = {
  /** Dịch cửa sổ camera, tính theo bề rộng/cao của cửa sổ (dương = cửa sổ sang phải/xuống, nên nội dung trong khung trôi ngược lại). */
  readonly cx: number
  readonly cy: number
  /** 1 = không phóng. */
  readonly zoom: number
  /** Độ xoay quanh trục nhìn, đơn vị độ. */
  readonly roll: number
}

export type RgbImage = { readonly data: Uint8Array | Uint8ClampedArray; readonly width: number; readonly height: number }

/** Cửa sổ camera chiếm chừng này bề rộng/cao ảnh nguồn khi zoom = 1; phần còn lại là chỗ để camera dịch mà không ra ngoài ảnh. */
export const DEFAULT_COVER = 0.72

export const IDENTITY: Pose = { cx: 0, cy: 0, zoom: 1, roll: 0 }

function bilinear(src: RgbImage, x: number, y: number, c: number): number {
  const w = src.width
  const h = src.height
  const fx = Math.min(w - 1, Math.max(0, x))
  const fy = Math.min(h - 1, Math.max(0, y))
  const x0 = Math.floor(fx)
  const y0 = Math.floor(fy)
  const x1 = Math.min(w - 1, x0 + 1)
  const y1 = Math.min(h - 1, y0 + 1)
  const tx = fx - x0
  const ty = fy - y0
  const at = (px: number, py: number): number => src.data[(py * w + px) * 3 + c] as number
  return (at(x0, y0) * (1 - tx) + at(x1, y0) * tx) * (1 - ty) + (at(x0, y1) * (1 - tx) + at(x1, y1) * tx) * ty
}

/** Dựng khung RGB outW×outH nhìn từ tư thế `pose`. Khung và nguồn phải cùng tỉ lệ cạnh. */
export function warpFrame(src: RgbImage, outW: number, outH: number, pose: Pose, cover = DEFAULT_COVER): Uint8Array {
  if (Math.abs(src.width / src.height - outW / outH) > 0.01) throw new Error(`warpFrame: nguồn ${src.width}×${src.height} và khung ${outW}×${outH} khác tỉ lệ cạnh`)
  if (!(cover > 0 && cover <= 1) || !(pose.zoom > 0)) throw new Error(`warpFrame: cover=${cover}, zoom=${pose.zoom} không hợp lệ`)
  const out = new Uint8Array(outW * outH * 3)
  const k = (src.width * cover) / pose.zoom / outW // điểm ảnh nguồn trên mỗi điểm ảnh khung
  const theta = (pose.roll * Math.PI) / 180
  const cos = Math.cos(theta)
  const sin = Math.sin(theta)
  const winW = src.width * (cover / pose.zoom)
  const winH = src.height * (cover / pose.zoom)
  for (let v = 0; v < outH; v++) {
    const py = v + 0.5 - outH / 2
    for (let u = 0; u < outW; u++) {
      const px = u + 0.5 - outW / 2
      const sx = src.width / 2 + pose.cx * winW + k * (cos * px - sin * py) - 0.5
      const sy = src.height / 2 + pose.cy * winH + k * (sin * px + cos * py) - 0.5
      const o = (v * outW + u) * 3
      for (let c = 0; c < 3; c++) out[o + c] = Math.round(bilinear(src, sx, sy, c))
    }
  }
  return out
}

/** Nhiễu cảm biến Gaussian độc lập từng kênh (Box–Muller), cắt về 0..255. Sửa tại chỗ. */
export function addNoise(rgb: Uint8Array, sigma: number, seed: number): void {
  const random = rng(seed)
  for (let i = 0; i < rgb.length; i += 2) {
    const r = Math.sqrt(-2 * Math.log(Math.max(1e-12, random())))
    const a = 2 * Math.PI * random()
    rgb[i] = Math.max(0, Math.min(255, Math.round((rgb[i] as number) + sigma * r * Math.cos(a))))
    if (i + 1 < rgb.length) rgb[i + 1] = Math.max(0, Math.min(255, Math.round((rgb[i + 1] as number) + sigma * r * Math.sin(a))))
  }
}

export type MotionKind = "still" | "handheld" | "pan"

/** AR(1): bước ngẫu nhiên có nhớ, độ lệch chuẩn dừng = `std`. */
function ar1(n: number, std: number, memory: number, random: () => number): number[] {
  const out: number[] = []
  let x = 0
  const innovation = std * Math.sqrt(1 - memory * memory)
  for (let i = 0; i < n; i++) {
    const r = Math.sqrt(-2 * Math.log(Math.max(1e-12, random())))
    x = memory * x + innovation * r * Math.cos(2 * Math.PI * random())
    out.push(x)
  }
  return out
}

/**
 * Tư thế từng khung (15 khung/giây ngầm định):
 *  - still:    đặt trên bàn, chỉ rung rất nhẹ (độ lệch chuẩn 0,2%): nhiễu cảm biến là chính.
 *  - handheld: cầm tay đứng chụp: trôi chậm ±3% + run tay 0,6% + phóng ±1% + xoay ±0,5°.
 *  - pan:      quét chậm đều sang phải 12% bề rộng trong cả chuỗi (cố ý đổi khung), cộng run tay như handheld.
 */
export function makePoses(kind: MotionKind, n: number, seed: number, fps = 15): Pose[] {
  const random = rng(seed)
  const tremorX = ar1(n, kind === "still" ? 0.002 : 0.006, 0.7, random)
  const tremorY = ar1(n, kind === "still" ? 0.002 : 0.006, 0.7, random)
  const rollNoise = ar1(n, kind === "still" ? 0.02 : 0.15, 0.7, random)
  const phase = [random() * 6.28, random() * 6.28, random() * 6.28, random() * 6.28]
  return Array.from({ length: n }, (_, i) => {
    const t = i / fps
    const drift =
      kind === "still"
        ? { x: 0, y: 0, z: 0, r: 0 }
        : {
            x: 0.03 * Math.sin((2 * Math.PI * t) / 3 + (phase[0] as number)),
            y: 0.025 * Math.sin((2 * Math.PI * t) / 3.7 + (phase[1] as number)),
            z: 0.01 * Math.sin((2 * Math.PI * t) / 2.9 + (phase[2] as number)),
            r: 0.5 * Math.sin((2 * Math.PI * t) / 2.3 + (phase[3] as number)),
          }
    const pan = kind === "pan" ? (0.12 * i) / Math.max(1, n - 1) : 0
    return { cx: drift.x + pan + (tremorX[i] as number), cy: drift.y + (tremorY[i] as number), zoom: 1 + drift.z, roll: drift.r + (rollNoise[i] as number) }
  })
}

/** Độ dịch biểu kiến của nội dung (theo bề rộng/cao khung) giữa khung tham chiếu và khung `pose`; chỉ đúng gần tâm khi có phóng/xoay nhỏ. */
export function contentShift(reference: Pose, pose: Pose): { x: number; y: number } {
  return { x: -(pose.cx - reference.cx), y: -(pose.cy - reference.cy) }
}
