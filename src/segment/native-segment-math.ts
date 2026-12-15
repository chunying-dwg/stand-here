// Tiền xử lý ảnh cho mô hình phân vùng và đưa đầu ra về lưới nhãn, chạy trực tiếp trong JS của app (không còn WebView).
// Cùng phép tính với `segment-math.ts` (đoạn mã nhúng vào trang WebView): `native-segment-math.test.ts` so hai bên trên cùng dữ liệu, nên sửa một bên phải sửa cả hai.
// Cách thu ảnh về 512×512 giống `prototype/segmentation/export_labels.py` (PIL BILINEAR, ảnh bị kéo giãn, không giữ tỉ lệ), vì bảng lớp của engine
// được xác nhận bằng mắt trên đúng kết quả đó. Test đối chiếu với đầu vào do chính script Python đó tính (`fixtures/native-golden.ts`).

import { MODEL_SIDE, NUM_CLASSES } from "./segment-math"

/**
 * Phóng ảnh RGBA `sw×sh` lên `dw×dh` bằng nội suy song tuyến tính, tâm điểm ảnh ở nửa ô (cùng cách với PIL BILINEAR khi phóng to và với canvas).
 * Ảnh đưa vào mô hình luôn nhỏ hơn 512 (cạnh dài ≤ 320), tức là chỉ phóng to; thu nhỏ nhiều sẽ bị răng cưa vì không có lọc chống nhiễu.
 */
export function resizeBilinearRgba(
  src: Uint8Array | Uint8ClampedArray,
  sw: number,
  sh: number,
  dw: number,
  dh: number
): Uint8Array {
  if (!Number.isInteger(sw) || !Number.isInteger(sh) || sw < 1 || sh < 1)
    throw new Error(`cỡ ảnh nguồn không hợp lệ: ${sw}×${sh}`)
  if (!Number.isInteger(dw) || !Number.isInteger(dh) || dw < 1 || dh < 1)
    throw new Error(`cỡ ảnh đích không hợp lệ: ${dw}×${dh}`)
  if (src.length < sw * sh * 4) throw new Error(`ảnh có ${src.length} byte, cần ${sw * sh * 4}`)
  // Chỉ số cột nguồn bên trái / bên phải và trọng số của bên phải, tính một lần cho cả hàng.
  const x0 = new Int32Array(dw)
  const x1 = new Int32Array(dw)
  const wx = new Float32Array(dw)
  for (let x = 0; x < dw; x++) {
    const fx = Math.min(sw - 1, Math.max(0, ((x + 0.5) * sw) / dw - 0.5))
    const left = Math.floor(fx)
    x0[x] = left
    x1[x] = Math.min(sw - 1, left + 1)
    wx[x] = fx - left
  }
  const out = new Uint8Array(dw * dh * 4)
  for (let y = 0; y < dh; y++) {
    const fy = Math.min(sh - 1, Math.max(0, ((y + 0.5) * sh) / dh - 0.5))
    const top = Math.floor(fy)
    const bottom = Math.min(sh - 1, top + 1)
    const wy = fy - top
    const rowTop = top * sw * 4
    const rowBottom = bottom * sw * 4
    for (let x = 0; x < dw; x++) {
      const a = rowTop + (x0[x] as number) * 4
      const b = rowTop + (x1[x] as number) * 4
      const c = rowBottom + (x0[x] as number) * 4
      const d = rowBottom + (x1[x] as number) * 4
      const tx = wx[x] as number
      const o = (y * dw + x) * 4
      for (let k = 0; k < 4; k++) {
        const upper = (src[a + k] as number) * (1 - tx) + (src[b + k] as number) * tx
        const lower = (src[c + k] as number) * (1 - tx) + (src[d + k] as number) * tx
        out[o + k] = Math.round(upper * (1 - wy) + lower * wy)
      }
    }
  }
  return out
}

/** RGBA (side×side, mỗi điểm 4 byte) -> int8 NHWC (side*side*3): RGB trừ 128, đúng đầu vào của mô hình lượng tử hóa. */
export function toInt8Input(rgba: Uint8Array | Uint8ClampedArray, side: number): Int8Array {
  const plane = side * side
  if (rgba.length < plane * 4) throw new Error(`ảnh có ${rgba.length} byte, cần ${plane * 4}`)
  const out = new Int8Array(plane * 3)
  for (let i = 0; i < plane; i++) {
    out[i * 3] = (rgba[i * 4] as number) - 128
    out[i * 3 + 1] = (rgba[i * 4 + 1] as number) - 128
    out[i * 3 + 2] = (rgba[i * 4 + 2] as number) - 128
  }
  return out
}

/** Đầu ra thô `sw×sh` (mỗi ô là chỉ số lớp, dạng số thực) -> lưới nhãn `gw×gh`, mỗi ô một byte: lấy điểm GIỮA ô (không làm mượt, vì trung bình nhãn là vô nghĩa). */
export function labelsToBytes(
  labels: ArrayLike<number>,
  sw: number,
  sh: number,
  gw: number,
  gh: number
): Uint8Array {
  if (labels.length !== sw * sh) throw new Error(`đầu ra có ${labels.length} ô, cần ${sw}×${sh}`)
  const out = new Uint8Array(gw * gh)
  for (let y = 0; y < gh; y++) {
    const sy = Math.min(sh - 1, Math.floor(((y + 0.5) * sh) / gh))
    for (let x = 0; x < gw; x++) {
      const sx = Math.min(sw - 1, Math.floor(((x + 0.5) * sw) / gw))
      const v = Math.round(labels[sy * sw + sx] as number)
      out[y * gw + x] = v >= 0 && v < NUM_CLASSES ? v : 0
    }
  }
  return out
}

export { MODEL_SIDE }
