// "Chỗ đứng được" suy từ độ sâu, cho lúc không có mô hình phân vùng (điện thoại chưa chạy mô hình nào cho việc đó).
//
// Ý tưởng hình học: mặt sàn phẳng nhìn từ máy ảnh có độ gần (nghịch đảo độ sâu) TĂNG ĐỀU từ chân trời xuống đáy ảnh, còn tường thẳng đứng
// có độ gần gần như KHÔNG đổi theo chiều dọc ảnh. Mô hình độ sâu chỉ cho độ gần tương đối (cộng/nhân một hằng số chưa biết), nhưng độ dốc theo
// chiều dọc vẫn giữ nguyên dấu và tỉ lệ: sàn dốc, tường phẳng, trần dốc ngược. Sàn lại luôn nối liền xuống mép dưới ảnh.
// Từ đó: một ô là "đất" nếu từ mép dưới đi lên cột của nó, độ gần tăng đều cho tới ô đó.
//
// ĐÂY LÀ HEURISTIC, không phải bảo đảm. Mặt nước, đường nhựa, thảm cỏ đều cũng "dốc" nên đều tính là đất (không phân biệt được với sàn);
// vật nằm trên sàn (ghế, bàn, người) có mặt trước thẳng đứng nên cắt cột. Máy chúi xuống mạnh thì tường thấp cũng bắt đầu dốc.
// Chưa đo trên ảnh có nhãn đáp án; ngưỡng dưới đây đặt theo vài ảnh phòng và ngoài trời xem bằng mắt (xem docs/DESIGN.md).
// Thuần TypeScript, có test.

export type GroundFromDepthOptions = {
  /** Độ dốc tối thiểu để tính là sàn, đo bằng "độ gần tăng bao nhiêu trên cả chiều cao ảnh" (độ gần nằm trong 0..1). Mặc định 0,5. */
  readonly minSlope?: number
  /** Nửa cửa sổ (hàng) để đo độ dốc cục bộ, theo tỉ lệ chiều cao lưới. Mặc định 0,025 (3 hàng ở lưới 128). */
  readonly slopeWindow?: number
  /** Số hàng liên tiếp được phép dưới ngưỡng mà không ngắt cột (nhiễu, vân sàn), theo tỉ lệ chiều cao lưới. Mặc định 0,03. */
  readonly gap?: number
  /** Dưới mức này của diện tích ảnh là "không thấy sàn": trả null thay vì khẳng định bừa. Mặc định 0,04. */
  readonly minCover?: number
  /** Độ gần trải trên khoảng nhỏ hơn mức này (ảnh phẳng, mô hình không phân biệt được xa gần) thì trả null. Mặc định 0,25. */
  readonly minRange?: number
}

export const DEFAULT_GROUND_OPTIONS = { minSlope: 0.5, slopeWindow: 0.025, gap: 0.03, minCover: 0.04, minRange: 0.25 } as const

/**
 * Lưới 0/1 cùng kích thước (1 = có thể đứng được), hoặc null khi không đủ căn cứ (không thấy sàn, ảnh phẳng).
 * `closeness`: 0..1 mỗi ô (1 = gần nhất), hàng 0 ở TRÊN.
 */
export function groundFromCloseness(closeness: ArrayLike<number>, width: number, height: number, options: GroundFromDepthOptions = {}): Float32Array | null {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) throw new Error(`groundFromCloseness: kích thước ${width}×${height} không hợp lệ`)
  if (closeness.length !== width * height) throw new Error(`groundFromCloseness: lưới có ${closeness.length} ô, cần ${width}×${height}`)
  const o = { ...DEFAULT_GROUND_OPTIONS, ...options }
  const half = Math.max(1, Math.round(o.slopeWindow * height))
  const gapRows = Math.max(0, Math.round(o.gap * height))

  let lo = Number.POSITIVE_INFINITY
  let hi = Number.NEGATIVE_INFINITY
  for (let i = 0; i < closeness.length; i++) {
    const v = closeness[i] as number
    if (!Number.isFinite(v)) return null
    if (v < lo) lo = v
    if (v > hi) hi = v
  }
  if (hi - lo < o.minRange) return null

  const out = new Float32Array(width * height)
  let covered = 0
  for (let x = 0; x < width; x++) {
    // Từ đáy ảnh đi lên: còn là sàn chừng nào độ dốc còn đạt ngưỡng; tụt dưới ngưỡng quá `gapRows` hàng liên tiếp thì dừng.
    let y = height - 1
    let lastGround = height // hàng thấp nhất chưa phải sàn (đi lên) = ranh giới
    let low = 0
    for (; y >= 0; y--) {
      const y0 = Math.max(0, y - half)
      const y1 = Math.min(height - 1, y + half)
      const slope = (((closeness[y1 * width + x] as number) - (closeness[y0 * width + x] as number)) / (y1 - y0)) * height
      if (slope >= o.minSlope) {
        low = 0
        lastGround = y
      } else if (++low > gapRows) break
    }
    for (let r = lastGround; r < height; r++) {
      out[r * width + x] = 1
      covered++
    }
  }
  if (covered / (width * height) < o.minCover) return null
  return out
}

/** Máy ngẩng / chúi quá mức này (độ) thì tường không còn "thẳng đứng" trong ảnh: độ dốc của nó tiến gần độ dốc của sàn, không phân biệt được nữa. Ước lượng từ hình học, chưa đo trên máy thật. */
export const GROUND_MAX_TILT_DEG = 25

/** Có nên tin phép suy "đất" từ độ sâu ở góc máy này không. Không có cảm biến (null / undefined) thì không biết nên vẫn thử; số vô nghĩa thì không. */
export function groundUsableAtTilt(elevationDeg: number | null | undefined): boolean {
  if (elevationDeg === null || elevationDeg === undefined) return true
  return Math.abs(elevationDeg) <= GROUND_MAX_TILT_DEG // NaN và ±Infinity cho false
}
