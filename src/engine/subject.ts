// "Người được chụp": người mà ảnh này nhắm tới, đã có mặt trong khung lúc phân tích.
// Nếu để nguyên, engine thấy họ như mọi vật khác: một vùng tối, nhiều chi tiết (quần áo, tóc), "bị chiếm chỗ", gần camera hơn nền,
// không đứng được, có cạnh thẳng chạy dọc thân. Vậy là nó né chính người được chụp và gợi ý sai.
// Các hàm ở đây chỉ làm một việc: coi các ô thuộc chủ thể là "không biết" thay vì "xấu", để phần còn lại của cảnh quyết định.

import type { Rect } from "./types"

/** Ngưỡng nhị phân hóa mặt nạ: ô có giá trị từ mức này trở lên là của chủ thể. */
export const SUBJECT_THRESHOLD = 0.5

/**
 * Mặt nạ nhị phân w×h phủ các ô có TÂM nằm trong `rect` (chuẩn hóa 0..1). Dùng khi bộ nhận diện chỉ cho khung chữ nhật, không cho mặt nạ.
 * Khung hộp luôn rộng hơn thân người nên mặt nạ này phủ cả một ít nền ở bốn góc: chấp nhận được vì engine chỉ bỏ qua, không phạt chỗ đó.
 */
export function subjectMaskFromRect(rect: Rect, w: number, h: number): Float32Array {
  for (const v of [rect.x, rect.y, rect.w, rect.h])
    if (!Number.isFinite(v))
      throw new Error(`khung chủ thể có tọa độ không hợp lệ: ${JSON.stringify(rect)}`)
  const mask = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const ny = (y + 0.5) / h
    if (ny < rect.y || ny >= rect.y + rect.h) continue
    for (let x = 0; x < w; x++) {
      const nx = (x + 0.5) / w
      if (nx >= rect.x && nx < rect.x + rect.w) mask[y * w + x] = 1
    }
  }
  return mask
}

/** Nhị phân hóa một lưới 0..1 bằng SUBJECT_THRESHOLD. Trả về số ô bật kèm mặt nạ 0/1. */
export function binarizeMask(
  grid: ArrayLike<number>,
  w: number,
  h: number
): { mask: Float32Array; count: number } {
  const mask = new Float32Array(w * h)
  let count = 0
  for (let i = 0; i < mask.length; i++)
    if ((grid[i] as number) >= SUBJECT_THRESHOLD) {
      mask[i] = 1
      count++
    }
  return { mask, count }
}

/** Nở mặt nạ `rings` ô theo cả 8 hướng (viền quanh chủ thể bị nhiễu bởi chính họ: gradient, độ sâu mờ, nhãn lệch một chút). */
export function dilateMask(mask: Float32Array, w: number, h: number, rings: number): Float32Array {
  let current = mask
  for (let r = 0; r < rings; r++) {
    const next = new Float32Array(w * h)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if ((current[y * w + x] as number) === 0) continue
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx
            const ny = y + dy
            if (nx >= 0 && nx < w && ny >= 0 && ny < h) next[ny * w + nx] = 1
          }
      }
    current = next
  }
  return current
}

/**
 * Thay các ô bị che bằng trung bình các ô KHÔNG bị che cùng hàng (hàng nào bị che hết thì lấy trung bình mọi ô không bị che).
 * Theo hàng vì cảnh thường đổi theo chiều dọc (sàn gần dần về đáy, trời sáng ở trên) hơn chiều ngang.
 * Mặt nạ rỗng, hoặc phủ hết ảnh (không còn gì để so), thì trả về chính `values`: không sao chép, không đổi một bit.
 */
export function fillMasked(
  values: Float32Array,
  mask: Float32Array,
  w: number,
  h: number
): Float32Array {
  let covered = 0
  for (let i = 0; i < mask.length; i++) if ((mask[i] as number) !== 0) covered++
  if (covered === 0 || covered === w * h) return values

  const out = new Float32Array(values)
  const rowMean = new Float64Array(h)
  const rowFree = new Int32Array(h)
  let totalSum = 0
  let totalFree = 0
  for (let y = 0; y < h; y++) {
    let sum = 0
    let free = 0
    for (let x = 0; x < w; x++)
      if ((mask[y * w + x] as number) === 0) {
        sum += values[y * w + x] as number
        free++
      }
    rowMean[y] = free > 0 ? sum / free : 0
    rowFree[y] = free
    totalSum += sum
    totalFree += free
  }
  const globalMean = totalSum / totalFree
  for (let y = 0; y < h; y++) {
    const fill = (rowFree[y] as number) > 0 ? (rowMean[y] as number) : globalMean
    for (let x = 0; x < w; x++) if ((mask[y * w + x] as number) !== 0) out[y * w + x] = fill
  }
  return out
}

/** Đặt các ô bị che về `value` (dùng cho "độ bị chiếm chỗ": chủ thể không phải vật cản, còn sau lưng họ là gì thì không biết nên không phạt). */
export function clearMasked(
  values: ArrayLike<number>,
  mask: Float32Array,
  value = 0
): Float32Array {
  const out = new Float32Array(mask.length)
  for (let i = 0; i < mask.length; i++)
    out[i] = (mask[i] as number) !== 0 ? value : (values[i] as number)
  return out
}
