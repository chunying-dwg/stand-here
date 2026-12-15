// Dò đường thẳng dài trong khung xám nhỏ, thuần TypeScript (chạy trên điện thoại; OpenCV chỉ có trong prototype): làm mờ → Sobel → giữ mép mảnh (NMS theo hướng gradient)
// → Hough có hướng (mỗi điểm mép chỉ bỏ phiếu cho các góc gần hướng gradient của nó) → lấy đỉnh, gom các điểm mép đỡ đường đó thành đoạn có khe hở nhỏ.
// Dùng cho bố cục "Đường dẫn": đường, vỉa hè, lan can, mép tường chạy xiên về một điểm. Đầu ra là `LineSegment` chuẩn hóa (0..1, gốc ở góc trên trái) như engine đang nhận.
// Chỉ là bộ dò hình học trên độ sáng: không biết đường nào là "đường dẫn", việc lọc góc và chấm điểm nằm ở engine (scene-rules.ts).

import type { Frame, LineSegment } from "../engine"

export type LineDetectOptions = {
  /** Đoạn ngắn hơn mức này (tỉ lệ chiều cao khung) bị bỏ. Mặc định 0,15. */
  readonly minLength?: number
  /** Khe hở lớn nhất (tỉ lệ chiều cao khung) giữa hai điểm mép mà vẫn nối thành một đoạn. Mặc định 0,04. */
  readonly maxGap?: number
  /** Số đoạn tối đa trả về (giữ các đoạn dài nhất). Mặc định 32. */
  readonly maxLines?: number
  /** Chỉ lấy điểm mép có độ lớn gradient (Sobel, 0..~1020) từ mức này trở lên. Mặc định: phân vị 90 của ảnh, kẹp trong [30, 70]. */
  readonly edgeThreshold?: number
  /** Đoạn có ít điểm mép hơn mức này trên mỗi đơn vị chiều dài bị bỏ (lá cây, vân gạch: mép dày nhưng không nối thành nét). Mặc định 0,45. */
  readonly minDensity?: number
}

const ANGLE_BINS = 90 // 2° mỗi ô trên [0°, 180°)
const VOTE_SPREAD = 4 // mỗi điểm mép bỏ phiếu cho ±4 ô (±8°) quanh hướng gradient
const ANGLE_TOLERANCE = (12 * Math.PI) / 180
const LINE_THICKNESS = 1.5
/**
 * Ngưỡng mép tự động: phân vị 90 của độ lớn gradient, kẹp trong [MIN_EDGE, MAX_AUTO_EDGE]. Cận trên quan trọng: cảnh nhiều lá có phân vị 90 rất cao, và nếu lấy nguyên nó thì các mép MỀM
 * nhưng dài (mép lối gạch với cỏ, bờ đường) rơi dưới ngưỡng và biến mất, đúng loại nét cần cho bố cục đường dẫn. Mép thật thì nối thành nét nên điều kiện mật độ lọc nhiễu thay cho ngưỡng cao.
 */
const MIN_EDGE = 30
const MAX_AUTO_EDGE = 70
const DEFAULT_MIN_DENSITY = 0.45

type Edge = { readonly x: number; readonly y: number; readonly angle: number; used: boolean }

/** Làm mờ [1 2 1] hai chiều. Viền giữ nguyên giá trị gần nhất. */
function blur(luma: ArrayLike<number>, w: number, h: number): Float32Array {
  const tmp = new Float32Array(w * h)
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const l = luma[y * w + Math.max(0, x - 1)] as number
      const c = luma[y * w + x] as number
      const r = luma[y * w + Math.min(w - 1, x + 1)] as number
      tmp[y * w + x] = (l + 2 * c + r) / 4
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const t = tmp[Math.max(0, y - 1) * w + x] as number
      const c = tmp[y * w + x] as number
      const b = tmp[Math.min(h - 1, y + 1) * w + x] as number
      out[y * w + x] = (t + 2 * c + b) / 4
    }
  return out
}

/** Điểm mép mảnh: độ lớn gradient vượt ngưỡng và là cực đại cục bộ theo hướng gradient. */
function thinEdges(img: Float32Array, w: number, h: number, threshold: number | undefined): { edges: Edge[]; threshold: number } {
  const gx = new Float32Array(w * h)
  const gy = new Float32Array(w * h)
  const mag = new Float32Array(w * h)
  const histogram = new Uint32Array(1100)
  let interior = 0
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      const sx =
        (img[i - w + 1] as number) + 2 * (img[i + 1] as number) + (img[i + w + 1] as number) -
        (img[i - w - 1] as number) - 2 * (img[i - 1] as number) - (img[i + w - 1] as number)
      const sy =
        (img[i + w - 1] as number) + 2 * (img[i + w] as number) + (img[i + w + 1] as number) -
        (img[i - w - 1] as number) - 2 * (img[i - w] as number) - (img[i - w + 1] as number)
      gx[i] = sx
      gy[i] = sy
      const m = Math.hypot(sx, sy)
      mag[i] = m
      histogram[Math.min(1099, Math.floor(m))] = (histogram[Math.min(1099, Math.floor(m))] ?? 0) + 1
      interior++
    }
  let limit = threshold
  if (limit === undefined) {
    const target = interior * 0.1
    let seen = 0
    let p90 = MIN_EDGE
    for (let v = 1099; v >= 0; v--) {
      seen += histogram[v] ?? 0
      if (seen >= target) {
        p90 = v
        break
      }
    }
    limit = Math.min(MAX_AUTO_EDGE, Math.max(MIN_EDGE, p90))
  }
  const edges: Edge[] = []
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      const m = mag[i] as number
      if (m < limit) continue
      const dx = gx[i] as number
      const dy = gy[i] as number
      // Hai hàng xóm dọc theo hướng gradient (làm tròn về 8 hướng).
      const stepX = Math.abs(dx) > 0.38 * m ? Math.sign(dx) : 0
      const stepY = Math.abs(dy) > 0.38 * m ? Math.sign(dy) : 0
      const a = mag[i + stepY * w + stepX] as number
      const b = mag[i - stepY * w - stepX] as number
      if (m < a || m < b) continue
      let angle = Math.atan2(dy, dx)
      if (angle < 0) angle += Math.PI
      if (angle >= Math.PI) angle -= Math.PI
      edges.push({ x, y, angle, used: false })
    }
  return { edges, threshold: limit }
}

type Found = { x1: number; y1: number; x2: number; y2: number; length: number }

/**
 * Một nét mảnh (cột điện, dây, vạch kẻ) có hai mép đối nhau nên Hough ra hai đường song song cách nhau vài điểm ảnh.
 * Gộp: đoạn ngắn hơn bị bỏ nếu song song (lệch ≤ 6°) với một đoạn dài hơn đã giữ, nằm sát nó (≤ 4 điểm ảnh) và chồng lên nó
 * quá nửa chiều dài của chính nó. Đầu vào đã sắp dài trước ngắn sau.
 */
function mergeTwins(lines: readonly Found[]): Found[] {
  const kept: Found[] = []
  for (const line of lines) {
    const angle = Math.atan2(line.y2 - line.y1, line.x2 - line.x1)
    const twin = kept.some((k) => {
      const ka = Math.atan2(k.y2 - k.y1, k.x2 - k.x1)
      let diff = Math.abs(angle - ka) % Math.PI
      diff = Math.min(diff, Math.PI - diff)
      if (diff > (6 * Math.PI) / 180) return false
      const ux = Math.cos(ka)
      const uy = Math.sin(ka)
      const across = (x: number, y: number) => Math.abs((x - k.x1) * -uy + (y - k.y1) * ux)
      if (across((line.x1 + line.x2) / 2, (line.y1 + line.y2) / 2) > 4) return false
      const along = (x: number, y: number) => (x - k.x1) * ux + (y - k.y1) * uy
      const a = along(line.x1, line.y1)
      const b = along(line.x2, line.y2)
      const overlap = Math.min(Math.max(a, b), k.length) - Math.max(Math.min(a, b), 0)
      return overlap > 0.5 * line.length
    })
    if (!twin) kept.push(line)
  }
  return kept
}

/**
 * Các đoạn thẳng dài trong `frame`, dài nhất trước. Khung phẳng hoặc toàn nhiễu ngắn thì rỗng.
 * Toạ độ trả về là toạ độ tâm điểm ảnh chia kích thước khung (0..1).
 */
export function detectLines(frame: Frame, options: LineDetectOptions = {}): LineSegment[] {
  const { width: w, height: h, luma } = frame
  if (w < 16 || h < 16) throw new Error(`detectLines: khung ${w}×${h} quá nhỏ, cần ít nhất 16×16`)
  if (luma.length < w * h) throw new Error(`detectLines: thiếu dữ liệu: ${luma.length} < ${w * h}`)
  const minLength = Math.max(4, (options.minLength ?? 0.15) * h)
  const maxGap = Math.max(1.5, (options.maxGap ?? 0.04) * h)
  const maxLines = options.maxLines ?? 32
  const minDensity = options.minDensity ?? DEFAULT_MIN_DENSITY

  const { edges } = thinEdges(blur(luma, w, h), w, h, options.edgeThreshold)
  if (edges.length < minLength) return []

  const diag = Math.ceil(Math.hypot(w, h))
  const rhoBins = 2 * diag + 1
  const cos = new Float32Array(ANGLE_BINS)
  const sin = new Float32Array(ANGLE_BINS)
  for (let t = 0; t < ANGLE_BINS; t++) {
    cos[t] = Math.cos(((t + 0.5) * Math.PI) / ANGLE_BINS)
    sin[t] = Math.sin(((t + 0.5) * Math.PI) / ANGLE_BINS)
  }
  const acc = new Int32Array(ANGLE_BINS * rhoBins)
  const cellsOf = (edge: Edge, visit: (cell: number) => void): void => {
    const centre = Math.min(ANGLE_BINS - 1, Math.floor((edge.angle / Math.PI) * ANGLE_BINS))
    for (let d = -VOTE_SPREAD; d <= VOTE_SPREAD; d++) {
      const t = (centre + d + ANGLE_BINS) % ANGLE_BINS
      // Quay quá 180° thì chiều pháp tuyến đảo dấu: ρ đổi dấu theo.
      const flip = centre + d < 0 || centre + d >= ANGLE_BINS ? -1 : 1
      const rho = flip * (edge.x * (cos[t] as number) + edge.y * (sin[t] as number))
      const r = Math.round(rho) + diag
      if (r >= 0 && r < rhoBins) visit(t * rhoBins + r)
    }
  }
  for (const edge of edges) cellsOf(edge, (cell) => (acc[cell] = (acc[cell] ?? 0) + 1))

  const found: Found[] = []
  const minVotes = Math.max(4, Math.round(minLength * 0.6))
  for (let attempt = 0; attempt < maxLines * 3; attempt++) {
    let best = 0
    let bestCell = -1
    for (let i = 0; i < acc.length; i++) {
      const v = acc[i] as number
      if (v > best) {
        best = v
        bestCell = i
      }
    }
    if (best < minVotes) break
    const t = Math.floor(bestCell / rhoBins)
    const rho = (bestCell % rhoBins) - diag
    // Dạng chuẩn của đỉnh: pháp tuyến (cos t, sin t), ρ có thể âm: phép đổi dấu đã xử lý khi bỏ phiếu nên ở đây dùng thẳng.
    const nx = cos[t] as number
    const ny = sin[t] as number
    const normal = Math.atan2(ny, nx)
    const support: { edge: Edge; along: number }[] = []
    for (const edge of edges) {
      if (edge.used) continue
      if (Math.abs(edge.x * nx + edge.y * ny - rho) > LINE_THICKNESS) continue
      let diff = Math.abs(edge.angle - (normal < 0 ? normal + Math.PI : normal))
      diff = Math.min(diff, Math.PI - diff)
      if (diff > ANGLE_TOLERANCE) continue
      support.push({ edge, along: -edge.x * ny + edge.y * nx })
    }
    // Bỏ phiếu của đỉnh này ra khỏi bảng dù có ra đoạn hay không, để vòng sau không bắt lại chính nó.
    for (const { edge } of support) cellsOf(edge, (cell) => (acc[cell] = Math.max(0, (acc[cell] ?? 0) - 1)))
    acc[bestCell] = 0
    if (support.length === 0) continue
    support.sort((a, b) => a.along - b.along)
    let start = 0
    for (let i = 1; i <= support.length; i++) {
      const gap = i === support.length ? Number.POSITIVE_INFINITY : (support[i]?.along ?? 0) - (support[i - 1]?.along ?? 0)
      if (gap <= maxGap) continue
      const first = support[start]
      const last = support[i - 1]
      if (first !== undefined && last !== undefined) {
        const length = last.along - first.along
        // Mật độ: số điểm mép đỡ đoạn này trên mỗi đơn vị dài. Mép thật liên tục (≥ ~0,7); nhiễu của lá cây và vân gạch thưa hơn nhiều.
        if (length >= minLength && (i - start) / length >= minDensity) {
          // Hai đầu đoạn: chiếu điểm mép đầu và cuối lên đường (ρ, pháp tuyến).
          const project = (p: Edge) => {
            const d = p.x * nx + p.y * ny - rho
            return { x: p.x - d * nx, y: p.y - d * ny }
          }
          const a = project(first.edge)
          const b = project(last.edge)
          found.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, length })
          for (let k = start; k < i; k++) {
            const s = support[k]
            if (s !== undefined) s.edge.used = true
          }
        }
      }
      start = i
    }
  }
  found.sort((a, b) => b.length - a.length)
  return mergeTwins(found)
    .slice(0, maxLines)
    .map((l) => ({ x1: (l.x1 + 0.5) / w, y1: (l.y1 + 0.5) / h, x2: (l.x2 + 0.5) / w, y2: (l.y2 + 0.5) / h }))
}
