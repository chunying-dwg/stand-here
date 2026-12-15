// Thu nhỏ khung độ sáng bằng cách lấy trung bình theo diện tích (mỗi điểm đích là trung bình của vùng nguồn nó phủ, kể cả phần lẻ của điểm biên).
// Dùng để lấy khung 96×128 của engine từ ảnh 240×320 đã có sẵn (xem grab-frame.ts): không phải mở ảnh gốc của camera lần thứ hai.
// Thuần TypeScript nên cho đúng cùng kết quả trên iOS, Android và web, và test được; không phụ thuộc bộ lọc thu nhỏ của hệ điều hành.

import type { Frame } from "../engine"

/** Với mỗi điểm đích, các điểm nguồn nó phủ và trọng số (đã chia sẵn cho độ dài vùng nên tổng trọng số = 1). */
type AxisPlan = {
  readonly first: Int32Array
  readonly count: Int32Array
  /** Trọng số của mọi điểm đích nối đuôi nhau; điểm đích d bắt đầu ở `offset[d]`. */
  readonly weight: Float64Array
  readonly offset: Int32Array
}

function planAxis(srcLength: number, dstLength: number): AxisPlan {
  const first = new Int32Array(dstLength)
  const count = new Int32Array(dstLength)
  const offset = new Int32Array(dstLength)
  const weights: number[] = []
  const scale = srcLength / dstLength
  for (let d = 0; d < dstLength; d++) {
    const from = d * scale
    const to = Math.min((d + 1) * scale, srcLength)
    const start = Math.floor(from)
    const end = Math.min(Math.ceil(to), srcLength)
    first[d] = start
    count[d] = end - start
    offset[d] = weights.length
    for (let s = start; s < end; s++)
      weights.push((Math.min(to, s + 1) - Math.max(from, s)) / (to - from))
  }
  return { first, count, weight: Float64Array.from(weights), offset }
}

/**
 * Thu nhỏ `frame` về `width`×`height` (số nguyên dương). Cùng cỡ thì trả lại đúng khung đó.
 * Chỉ dùng để thu nhỏ: nếu đích lớn hơn nguồn thì mỗi điểm đích vẫn là trung bình phần nguồn nó phủ (kiểu hộp, không nội suy mượt).
 */
export function downscaleLuma(frame: Frame, width: number, height: number): Frame {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0)
    throw new Error(
      `downscaleLuma: kích thước đích phải là số nguyên dương, nhận ${width}×${height}`
    )
  const { width: sw, height: sh, luma } = frame
  if (luma.length < sw * sh)
    throw new Error(`downscaleLuma: khung ${sw}×${sh} cần ${sw * sh} byte, chỉ có ${luma.length}`)
  if (sw === width && sh === height) return frame
  const columns = planAxis(sw, width)
  const rows = planAxis(sh, height)

  // Lượt ngang: mỗi hàng nguồn co về `width` cột. Giữ số thực để chỉ làm tròn một lần ở cuối.
  const across = new Float64Array(width * sh)
  for (let y = 0; y < sh; y++) {
    const rowStart = y * sw
    for (let x = 0; x < width; x++) {
      let sum = 0
      const base = columns.offset[x] as number
      const first = columns.first[x] as number
      const count = columns.count[x] as number
      for (let i = 0; i < count; i++)
        sum += (luma[rowStart + first + i] as number) * (columns.weight[base + i] as number)
      across[y * width + x] = sum
    }
  }
  // Lượt dọc.
  const out = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    const base = rows.offset[y] as number
    const first = rows.first[y] as number
    const count = rows.count[y] as number
    for (let x = 0; x < width; x++) {
      let sum = 0
      for (let i = 0; i < count; i++)
        sum += (across[(first + i) * width + x] as number) * (rows.weight[base + i] as number)
      out[y * width + x] = Math.round(sum)
    }
  }
  return { width, height, luma: out }
}
