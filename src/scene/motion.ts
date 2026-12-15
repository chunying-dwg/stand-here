// Bù chuyển động giữa hai khung xám: ước lượng camera dịch bao nhiêu, rồi dịch kết quả của các khối học máy theo.
// Lý do: YOLO-seg và độ sâu chỉ chạy được thưa (vài khung/giây) trên điện thoại, còn Composition Engine cần kết quả mỗi khung.
// Chỉ bù phép TỊNH TIẾN (tay rung, quét máy chậm). Xoay, phóng to/thu nhỏ và thị sai không được bù: khi chúng lớn, hãy chạy lại mô hình.

import type { Frame, LineSegment } from "../engine"

export type Shift = {
  /** Nội dung ảnh đã dịch sang phải / xuống bao nhiêu điểm ảnh, từ khung tham chiếu tới khung hiện tại. */
  readonly dx: number
  readonly dy: number
  /** Độ lệch độ sáng trung bình (0..255) trên phần chồng lên nhau sau khi dịch theo (dx, dy). Lớn nghĩa là hai khung không còn cùng một cảnh. */
  readonly cost: number
  /** Cùng đại lượng khi không dịch. Không bao giờ nhỏ hơn `cost`. */
  readonly zeroCost: number
}

/** Mỗi điểm ảnh lệch thêm một chút bị phạt chừng này (mức độ sáng) để hòa thì chọn dịch nhỏ: tường trơn không "trôi" sang chỗ ngẫu nhiên. */
const SHIFT_PENALTY = 0.01
/** Một phép dịch khác 0 chỉ được chọn khi làm độ lệch giảm ít nhất chừng này (mức độ sáng) so với không dịch. Dưới mức đó chênh lệch chỉ là nhiễu cảm biến (tường trơn có nhiễu từng "trôi" sang (0, −2)). */
const MIN_GAIN = 0.5
/** Phần chồng lên nhau tối thiểu (theo mỗi chiều) để một phép dịch còn đáng tin. */
const MIN_OVERLAP = 0.5

function sadCost(ref: Frame, cur: Frame, dx: number, dy: number, stride: number): number {
  const { width: w, height: h } = ref
  const y0 = Math.max(0, dy)
  const y1 = Math.min(h, h + dy)
  const x0 = Math.max(0, dx)
  const x1 = Math.min(w, w + dx)
  let sum = 0
  let n = 0
  for (let y = y0; y < y1; y += stride) {
    const curRow = y * w
    const refRow = (y - dy) * w - dx
    for (let x = x0; x < x1; x += stride) {
      sum += Math.abs((cur.luma[curRow + x] as number) - (ref.luma[refRow + x] as number))
      n++
    }
  }
  return n === 0 ? Number.POSITIVE_INFINITY : sum / n
}

/**
 * Tìm phép dịch nguyên (dx, dy), |dx|,|dy| ≤ maxShift, làm `cur(x, y) ≈ ref(x − dx, y − dy)` khớp nhất theo độ lệch tuyệt đối trung bình.
 * `stride` lấy mẫu thưa các điểm ảnh để nhanh hơn (mặc định 2: một phần tư số điểm).
 */
export function estimateShift(reference: Frame, current: Frame, maxShift = 10, stride = 2): Shift {
  if (reference.width !== current.width || reference.height !== current.height)
    throw new Error(`estimateShift: hai khung khác kích thước (${reference.width}×${reference.height} và ${current.width}×${current.height})`)
  if (!Number.isInteger(maxShift) || maxShift < 0) throw new Error(`estimateShift: maxShift phải là số nguyên ≥ 0, nhận được ${maxShift}`)
  if (!Number.isInteger(stride) || stride < 1) throw new Error(`estimateShift: stride phải là số nguyên ≥ 1, nhận được ${stride}`)
  const limitX = Math.min(maxShift, Math.floor(reference.width * (1 - MIN_OVERLAP)))
  const limitY = Math.min(maxShift, Math.floor(reference.height * (1 - MIN_OVERLAP)))

  const zeroCost = sadCost(reference, current, 0, 0, stride)
  let best = { dx: 0, dy: 0, cost: zeroCost, score: zeroCost }
  for (let dy = -limitY; dy <= limitY; dy++) {
    for (let dx = -limitX; dx <= limitX; dx++) {
      if (dx === 0 && dy === 0) continue
      const cost = sadCost(reference, current, dx, dy, stride)
      const score = cost + SHIFT_PENALTY * (Math.abs(dx) + Math.abs(dy))
      if (score < best.score) best = { dx, dy, cost, score }
    }
  }
  if ((best.dx !== 0 || best.dy !== 0) && zeroCost - best.cost < MIN_GAIN) return { dx: 0, dy: 0, cost: zeroCost, zeroCost }
  return { dx: best.dx, dy: best.dy, cost: best.cost, zeroCost }
}

/**
 * Dịch một lưới (width × height, mỗi hàng một lượt) theo (dx, dy): kết quả(x, y) = lưới(x − dx, y − dy).
 * Phần mới lộ ra ngoài mép: "clamp" lặp lại ô sát mép nhất (hợp với độ sâu, giá trị liên tục), hoặc một số cố định (chiếm chỗ: 0 = trống).
 */
export function shiftGrid(grid: ArrayLike<number>, width: number, height: number, dx: number, dy: number, edge: "clamp" | number): Float32Array {
  if (grid.length !== width * height) throw new Error(`shiftGrid: lưới có ${grid.length} ô, cần ${width}×${height}`)
  if (!Number.isInteger(dx) || !Number.isInteger(dy)) throw new Error(`shiftGrid: dx, dy phải là số nguyên, nhận được (${dx}, ${dy})`)
  const out = new Float32Array(width * height)
  for (let y = 0; y < height; y++) {
    const sy = y - dy
    for (let x = 0; x < width; x++) {
      const sx = x - dx
      if (sx >= 0 && sx < width && sy >= 0 && sy < height) out[y * width + x] = grid[sy * width + sx] as number
      else if (edge === "clamp") out[y * width + x] = grid[Math.min(height - 1, Math.max(0, sy)) * width + Math.min(width - 1, Math.max(0, sx))] as number
      else out[y * width + x] = edge
    }
  }
  return out
}

/** Cắt một đoạn thẳng theo khung [0,1]×[0,1] (Liang–Barsky). null nếu nằm hoàn toàn ngoài khung. */
function clipToUnit(l: LineSegment): LineSegment | null {
  const dx = l.x2 - l.x1
  const dy = l.y2 - l.y1
  let t0 = 0
  let t1 = 1
  const edges: readonly (readonly [number, number])[] = [
    [-dx, l.x1],
    [dx, 1 - l.x1],
    [-dy, l.y1],
    [dy, 1 - l.y1],
  ]
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return null
      continue
    }
    const r = q / p
    if (p < 0) {
      if (r > t1) return null
      if (r > t0) t0 = r
    } else {
      if (r < t0) return null
      if (r < t1) t1 = r
    }
  }
  return { x1: l.x1 + t0 * dx, y1: l.y1 + t0 * dy, x2: l.x1 + t1 * dx, y2: l.y1 + t1 * dy }
}

/** Dịch các đoạn thẳng (tọa độ chuẩn hóa) theo (dx, dy) chuẩn hóa, cắt phần ra ngoài khung và bỏ đoạn rơi hẳn ra ngoài. */
export function shiftLines(lines: readonly LineSegment[], dx: number, dy: number): LineSegment[] {
  const out: LineSegment[] = []
  for (const l of lines) {
    const c = clipToUnit({ x1: l.x1 + dx, y1: l.y1 + dy, x2: l.x2 + dx, y2: l.y2 + dy })
    if (c !== null) out.push(c)
  }
  return out
}
