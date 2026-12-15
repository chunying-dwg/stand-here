// Ảnh tích phân (summed-area table): tổng giá trị trong một hình chữ nhật bất kỳ chỉ tốn 4 phép tra, nên thử hàng trăm vị trí vẫn nhanh.

/** Bảng (width+1)×(height+1) của `values` (mỗi hàng `width` phần tử). */
export function buildIntegral(
  width: number,
  height: number,
  values: ArrayLike<number>
): Float64Array {
  const stride = width + 1
  const out = new Float64Array(stride * (height + 1))
  for (let y = 0; y < height; y++) {
    let rowSum = 0
    const row = y * width
    const above = y * stride
    const here = (y + 1) * stride
    for (let x = 0; x < width; x++) {
      rowSum += values[row + x] as number
      out[here + x + 1] = (out[above + x + 1] as number) + rowSum
    }
  }
  return out
}

/** Tổng trong [x0, x1) × [y0, y1). */
export function rectSum(
  table: Float64Array,
  width: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): number {
  const stride = width + 1
  return (
    (table[y1 * stride + x1] as number) -
    (table[y0 * stride + x1] as number) -
    (table[y1 * stride + x0] as number) +
    (table[y0 * stride + x0] as number)
  )
}
