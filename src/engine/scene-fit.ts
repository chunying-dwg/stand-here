// Bố cục dựa vào cảnh: chỗ đúng của người không nằm trên lưới cố định mà do thứ có trong ảnh quyết định.
//   - Đường dẫn: các đường xiên (đường, vỉa hè, lan can) đi tới chỗ người đứng.
//   - Hội tụ: các đường chụm về một điểm tụ; người đứng trên lối đi giữa chúng. Điểm tụ cũng cho biết đường chân trời (xem `groundShare`).
//   - Tỏa tâm: các đường tỏa ra từ một điểm nằm trong ảnh; người đứng ở tâm.
//   - Đường dọc: cột, cây, mép cửa; người đứng GIỮA hai đường dọc (hoặc cạnh một đường), không để đường đâm xuyên người.
//   - Đối xứng: ảnh đối xứng qua một trục dọc; người đứng trên trục.
//   - Khung trong khung: cửa, cửa sổ; người đứng lọt trong một ô như vậy.
// Mỗi bố cục trả về độ chắc chắn `evidence` (0..1: cảnh có cấu trúc đó thật không), điểm `score(rect)` (0..1: khung người khớp cấu trúc đó đến đâu)
// và `guide` (hình học tìm được, để giao diện vẽ chỉ dẫn). Chưa đủ chắc thì engine rơi về luật lưới gần nhất và báo, không giả vờ.
//
// Toàn bộ hình học tính trong "đơn vị chiều cao" (x · tỉ lệ khung, y) để góc không méo theo khung dọc / ngang. Ngưỡng đặt tay, chưa hiệu chỉnh bằng ảnh có đáp án.

import { buildIntegral, rectSum } from "./integral"
import type { SceneRule } from "./rules"
import type { LineSegment, Rect } from "./types"

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v)
const gauss = (distance: number, sigma: number): number => Math.exp(-((distance / sigma) ** 2))

/** Đoạn thẳng trong đơn vị chiều cao. (ax, ay) là đầu THẤP hơn trong ảnh (y lớn hơn); đoạn nằm ngang thì là đầu trái. */
export type Seg = {
  readonly ax: number
  readonly ay: number
  readonly bx: number
  readonly by: number
  readonly len: number
  /** Góc so với phương ngang, 0..90 độ. */
  readonly angle: number
  /** Vector đơn vị a → b. */
  readonly ux: number
  readonly uy: number
}

/** Dưới mức này (đơn vị chiều cao) là nhiễu, bỏ. */
const MIN_SEG = 0.12
/** Một đoạn dài hơn mức này vẫn chỉ tính như mức này: một mép nhà dài không được lấn át mọi thứ. */
const SEG_CAP = 0.7
/** Đoạn xiên: lệch ngang quá 12° và lệch dọc quá 12°. Ngoài khoảng này là nằm ngang hoặc thẳng đứng. */
const SLANT_MIN = 12
const SLANT_MAX = 78

export function toSegs(lines: readonly LineSegment[], aspect: number): Seg[] {
  const out: Seg[] = []
  for (const l of lines) {
    let ax = l.x1 * aspect
    let ay = l.y1
    let bx = l.x2 * aspect
    let by = l.y2
    const len = Math.hypot(bx - ax, by - ay)
    if (!(len >= MIN_SEG)) continue
    if (ay < by || (ay === by && ax > bx)) {
      ;[ax, bx] = [bx, ax]
      ;[ay, by] = [by, ay]
    }
    out.push({
      ax,
      ay,
      bx,
      by,
      len,
      angle: (Math.atan2(Math.abs(by - ay), Math.abs(bx - ax)) * 180) / Math.PI,
      ux: (bx - ax) / len,
      uy: (by - ay) / len,
    })
  }
  return out
}

const isSlanted = (s: Seg): boolean => s.angle > SLANT_MIN && s.angle < SLANT_MAX
const weightOf = (s: Seg): number => Math.min(s.len, SEG_CAP)

/** Khoảng cách từ điểm tới đường thẳng chứa đoạn, và vị trí chiếu dọc theo đoạn (0 tại đầu a, len tại đầu b). */
function relativeTo(s: Seg, px: number, py: number): { across: number; along: number } {
  const rx = px - s.ax
  const ry = py - s.ay
  return { across: Math.abs(rx * -s.uy + ry * s.ux), along: rx * s.ux + ry * s.uy }
}

/** Giao điểm hai đường thẳng chứa hai đoạn; null nếu gần song song (lệch dưới `minAngleDeg`). */
function intersect(a: Seg, b: Seg, minAngleDeg: number): { x: number; y: number } | null {
  const cross = a.ux * b.uy - a.uy * b.ux
  if (Math.abs(cross) < Math.sin((minAngleDeg * Math.PI) / 180)) return null
  const t = ((b.ax - a.ax) * b.uy - (b.ay - a.ay) * b.ux) / cross
  return { x: a.ax + a.ux * t, y: a.ay + a.uy * t }
}

export type VanishingPoint = {
  /** Toạ độ chuẩn hóa theo khung (x chia cho tỉ lệ khung). Có thể nằm ngoài ảnh. */
  readonly x: number
  readonly y: number
  /** 0..1: tổng độ dài các đường chụm về điểm này đủ lớn chưa. */
  readonly evidence: number
  /** Các đường chụm về điểm này. */
  readonly lines: readonly Seg[]
}

const VP_LINES = 14
const VP_MIN_ANGLE = 10
/** Đường chỉ về điểm tụ khi hướng của nó lệch hướng tới điểm đó không quá chừng này. */
const VP_TOLERANCE_DEG = 5
/** Điểm tụ phải nằm trong vùng này (đơn vị chiều cao so với khung): xa hơn thì không còn là "chụm" mà là song song. */
const VP_X = [-0.6, 1.6] as const
const VP_Y = [-0.4, 0.9] as const

/** Hai đường chỉ gọi là "chụm lại" khi lệch hướng nhau ít nhất chừng này: nếu không, giao điểm của hai họ đường gần song song nằm ở chỗ nào cũng được (đo trên ảnh hẻm: điểm tụ rơi xuống 92% chiều cao). */
const VP_MIN_SPREAD_DEG = 20
/** Mỗi phía (đường dốc lên phải / dốc lên trái) phải có ít nhất chừng này trọng số: hai mép đường chụm về giữa thì một mép dốc mỗi chiều. */
const VP_MIN_SIDE_WEIGHT = 0.15

/**
 * Các đường chụm lại từ CẢ HAI PHÍA: có cả đường dốc lên phải lẫn dốc lên trái (đủ trọng số), và hướng của chúng trải ít nhất `VP_MIN_SPREAD_DEG`.
 * Một họ đường nghiêng cùng chiều (mép mái nhà, bậc thang nhìn nghiêng) cũng giao nhau ở đâu đó nhưng không phải điểm tụ của một lối đi.
 */
function convergesFromBothSides(lines: readonly Seg[]): boolean {
  if (lines.length < 2) return false
  let rightRising = 0
  let leftRising = 0
  let lo = 180
  let hi = 0
  for (const s of lines) {
    if (s.bx > s.ax) rightRising += weightOf(s)
    else leftRising += weightOf(s)
    const direction = (Math.atan2(s.uy, s.ux) * 180) / Math.PI
    const folded = ((direction % 180) + 180) % 180
    if (folded < lo) lo = folded
    if (folded > hi) hi = folded
  }
  return rightRising >= VP_MIN_SIDE_WEIGHT && leftRising >= VP_MIN_SIDE_WEIGHT && hi - lo >= VP_MIN_SPREAD_DEG
}

/** Điểm tụ có nhiều đường xiên chụm về nhất, hoặc null. `aspect` = rộng / cao của khung. */
export function findVanishingPoint(segs: readonly Seg[], aspect: number): VanishingPoint | null {
  const slanted = segs
    .filter(isSlanted)
    .sort((a, b) => b.len - a.len)
    .slice(0, VP_LINES)
  const tolerance = Math.sin((VP_TOLERANCE_DEG * Math.PI) / 180)
  let best: { x: number; y: number; weight: number; lines: Seg[] } | null = null
  for (let i = 0; i < slanted.length; i++) {
    for (let j = i + 1; j < slanted.length; j++) {
      const p = intersect(slanted[i] as Seg, slanted[j] as Seg, VP_MIN_ANGLE)
      if (p === null) continue
      const nx = p.x / aspect
      if (nx < VP_X[0] || nx > VP_X[1] || p.y < VP_Y[0] || p.y > VP_Y[1]) continue
      const lines: Seg[] = []
      let weight = 0
      for (const s of slanted) {
        const mx = (s.ax + s.bx) / 2
        const my = (s.ay + s.by) / 2
        const dx = p.x - mx
        const dy = p.y - my
        const dist = Math.hypot(dx, dy)
        if (dist < 0.08) continue
        // Sin của góc giữa hướng đoạn và hướng từ giữa đoạn tới điểm tụ.
        if (Math.abs(s.ux * dy - s.uy * dx) / dist > tolerance) continue
        lines.push(s)
        weight += weightOf(s)
      }
      if (!convergesFromBothSides(lines)) continue
      if (best === null || weight > best.weight) best = { x: p.x, y: p.y, weight, lines }
    }
  }
  if (best === null || best.lines.length < 2) return null
  // Tinh chỉnh: điểm gần nhất với mọi đường (bình phương tối thiểu có trọng số theo độ dài).
  let sxx = 0
  let sxy = 0
  let syy = 0
  let bx = 0
  let by = 0
  for (const s of best.lines) {
    const w = weightOf(s)
    // Pháp tuyến n = (-uy, ux); khoảng cách tới đường = n · (p − a).
    const nx = -s.uy
    const ny = s.ux
    const c = nx * s.ax + ny * s.ay
    sxx += w * nx * nx
    sxy += w * nx * ny
    syy += w * ny * ny
    bx += w * nx * c
    by += w * ny * c
  }
  const det = sxx * syy - sxy * sxy
  const refined =
    Math.abs(det) > 1e-9
      ? { x: (syy * bx - sxy * by) / det, y: (sxx * by - sxy * bx) / det }
      : { x: best.x, y: best.y }
  // Điểm tinh chỉnh có thể trượt ra ngoài vùng hợp lệ khi các đường gần song song: coi như không có điểm tụ.
  const rx = refined.x / aspect
  if (rx < VP_X[0] || rx > VP_X[1] || refined.y < VP_Y[0] || refined.y > VP_Y[1]) return null
  return {
    x: rx,
    y: refined.y,
    evidence: clamp((best.weight - 0.35) / 0.7, 0, 1),
    lines: best.lines,
  }
}

/** Ô lưới quanh giữa đoạn có trung bình "đất" từ chừng này thì đoạn đó coi là nằm trên mặt đất. */
const ON_GROUND_MEAN = 0.35
/** Nửa cạnh (ô) của vùng lấy mẫu quanh giữa đoạn. */
const ON_GROUND_REACH = 2

/**
 * Tỉ lệ trọng số (độ dài) của các đoạn nằm trên ô "đất" (`groundII` = ảnh tích phân của lưới đất w×h, 0..1). Mép đường / mép sàn chụm về điểm tụ thật nằm trên đất;
 * mép mái nhà, vòm cầu, đường chéo của tòa nhà cũng chụm về một điểm nhưng không phải nơi người đứng. 0 khi không có đoạn nào.
 */
export function groundShare(
  lines: readonly LineSegment[],
  groundII: Float64Array,
  width: number,
  height: number
): number {
  const aspect = width / height
  let onGround = 0
  let total = 0
  for (const l of lines) {
    const length = Math.hypot((l.x2 - l.x1) * aspect, l.y2 - l.y1)
    const mx = clamp(Math.round(((l.x1 + l.x2) / 2) * width), 0, width - 1)
    const my = clamp(Math.round(((l.y1 + l.y2) / 2) * height), 0, height - 1)
    const x0 = Math.max(0, mx - ON_GROUND_REACH)
    const y0 = Math.max(0, my - ON_GROUND_REACH)
    const x1 = Math.min(width, mx + ON_GROUND_REACH + 1)
    const y1 = Math.min(height, my + ON_GROUND_REACH + 1)
    total += length
    if (rectSum(groundII, width, x0, y0, x1, y1) / ((x1 - x0) * (y1 - y0)) >= ON_GROUND_MEAN) onGround += length
  }
  return total > 0 ? onGround / total : 0
}

/** Từ tỉ lệ này trở lên các đường chụm được coi là "nằm trên đất" đầy đủ; thấp hơn thì độ chắc chắn giảm theo tỉ lệ. */
export const GROUND_SHARE_FULL = 0.5

export type RadialCenter = {
  readonly x: number
  readonly y: number
  readonly evidence: number
}

/** Tâm tỏa phải nằm trong ảnh (chừa lề): tâm nằm ngoài ảnh là điểm tụ, thuộc bố cục "hội tụ". */
const RADIAL_INSIDE = [0.1, 0.9] as const
const RADIAL_REACH = 0.6
const RADIAL_TOLERANCE = 0.05
/** Cánh tỏa phải dài ít nhất chừng này kể từ tâm (đơn vị chiều cao) mới tính một hướng. */
const RADIAL_MIN_ARM = 0.12
/**
 * Số hướng KHÁC NHAU (6 ô 30° trên nửa vòng) của các đường đi qua tâm. Hai đường cắt nhau bất kỳ đã cho 2 hướng, ba đường tình cờ cho 3: cần ít nhất 4 mới là "nan hoa".
 * (Đếm hướng của từng đầu đoạn thì hai đường cắt nhau đã đủ 4 trong 6 và mọi ngã tư đều thành tâm tỏa: đo trên 21 cảnh thật, 8 cảnh "tỏa tâm" đều sai.)
 */
const RADIAL_MIN_SPOKES = 4
/**
 * Các cánh còn phải BAO QUANH tâm: ít nhất 5 trong 6 hướng ra khỏi tâm (mỗi hướng 60°). Hai mép lối đi chụm về điểm tụ có nhiều hướng đường nhưng mọi cánh chỉ về một phía
 * (đó là "hội tụ"): đo trên 21 cảnh thật, 2 lối đi bị nhận thành tỏa tâm nếu chỉ đếm số hướng đường.
 */
const RADIAL_MIN_SECTORS = 5

/**
 * Tâm mà các đường thẳng tỏa ra từ đó như nan hoa: ít nhất `RADIAL_MIN_SPOKES` hướng khác nhau cùng đi qua một điểm trong ảnh.
 * Với vài chục đường dò được trên một ảnh, luôn có chỗ hai ba đường tình cờ giao nhau, nên số hướng phải cao hơn mức ngẫu nhiên.
 */
export function findRadialCenter(segs: readonly Seg[], aspect: number): RadialCenter | null {
  const pool = [...segs].sort((a, b) => b.len - a.len).slice(0, VP_LINES)
  let best: { x: number; y: number; weight: number; spokes: number; sectors: number; score: number } | null = null
  for (let i = 0; i < pool.length; i++) {
    for (let j = i + 1; j < pool.length; j++) {
      const p = intersect(pool[i] as Seg, pool[j] as Seg, 15)
      if (p === null) continue
      const nx = p.x / aspect
      if (nx < RADIAL_INSIDE[0] || nx > RADIAL_INSIDE[1] || p.y < RADIAL_INSIDE[0] || p.y > RADIAL_INSIDE[1]) continue
      let weight = 0
      const orientations = new Set<number>()
      const sectors = new Set<number>()
      for (const s of pool) {
        const { across, along } = relativeTo(s, p.x, p.y)
        if (across > RADIAL_TOLERANCE) continue
        // Tâm phải ở trong hoặc sát đoạn (đoạn "tỏa" từ tâm, không chỉ cùng nằm trên một đường vô hạn).
        const reach = Math.min(Math.hypot(s.ax - p.x, s.ay - p.y), Math.hypot(s.bx - p.x, s.by - p.y))
        const inside = along >= 0 && along <= s.len
        if (!inside && reach > RADIAL_REACH) continue
        // Một cánh phải đủ dài tính từ tâm, không chỉ chạm tâm.
        const arms = ([[s.ax, s.ay], [s.bx, s.by]] as const).filter(([ex, ey]) => Math.hypot(ex - p.x, ey - p.y) >= RADIAL_MIN_ARM)
        if (arms.length === 0) continue
        weight += weightOf(s)
        const degrees = (Math.atan2(s.uy, s.ux) * 180) / Math.PI
        orientations.add(Math.floor((((degrees % 180) + 180) % 180) / 30))
        for (const [ex, ey] of arms) sectors.add(Math.floor((((Math.atan2(ey - p.y, ex - p.x) * 180) / Math.PI + 360) % 360) / 60))
      }
      const score = weight * orientations.size * sectors.size
      if (best === null || score > best.score) best = { x: p.x, y: p.y, weight, spokes: orientations.size, sectors: sectors.size, score }
    }
  }
  if (best === null || best.spokes < RADIAL_MIN_SPOKES || best.sectors < RADIAL_MIN_SECTORS) return null
  return {
    x: best.x / aspect,
    y: best.y,
    evidence: clamp((best.weight - 0.5) / 0.8, 0, 1) * clamp((best.spokes - 3) / 3, 0, 1),
  }
}

export type VerticalCluster = { readonly x: number; readonly weight: number }

const VERTICAL_MIN_LEN = 0.18
const CLUSTER_GAP = 0.025

/** Các đường dọc (cột, cây, mép cửa) gom theo vị trí ngang; `x` chuẩn hóa theo khung. */
export function verticalClusters(segs: readonly Seg[], aspect: number): VerticalCluster[] {
  const verticals = segs
    .filter((s) => s.angle >= SLANT_MAX && s.len >= VERTICAL_MIN_LEN)
    .map((s) => ({ x: (s.ax + s.bx) / 2, w: weightOf(s) }))
  verticals.sort((a, b) => a.x - b.x)
  const out: { x: number; weight: number }[] = []
  for (const v of verticals) {
    const last = out[out.length - 1]
    if (last !== undefined && v.x - last.x <= CLUSTER_GAP) {
      const total = last.weight + v.w
      last.x = (last.x * last.weight + v.x * v.w) / total
      last.weight = total
    } else out.push({ x: v.x, weight: v.w })
  }
  return out.map((c) => ({ x: c.x / aspect, weight: c.weight }))
}

export type SymmetryAxis = {
  /** Vị trí trục (0..1 theo chiều ngang). */
  readonly x: number
  /** 0..1: mức đối xứng (tương quan giữa bản đồ độ lớn gradient và bản lật của nó). */
  readonly evidence: number
}

const AXIS_RANGE = [0.3, 0.7] as const
/**
 * Tương quan dưới `NCC_FLOOR` là mức nhiễu: bản đồ gradient của một ảnh bất kỳ so với bản lật của nó cũng cho 0,25-0,35, và tới 0,39 ở ảnh bờ biển / mặt nước nhiều vùng phẳng.
 * Đo trên 21 cảnh thật: hai cảnh đối xứng thật (đảo cây giữa hồ) cho 0,51-0,52; ba cảnh nhầm (vòm cầu nhìn xiên, hai bờ biển chéo) cho 0,38-0,39. Mẫu nhỏ, đặt theo quan sát: "on" khi tương quan ≳ 0,49.
 */
const NCC_FLOOR = 0.4
const NCC_SPAN = 0.35
/** Phải còn ít nhất chừng này bề ngang mỗi bên trục để so (tỉ lệ khung). */
const MIN_HALF = 0.2

/**
 * Trục đối xứng dọc: so bản đồ độ lớn gradient `grad` (w×h) với bản lật qua từng trục ứng viên bằng hệ số tương quan Pearson.
 * Dùng gradient (độ lớn, không dấu) nên đối xứng về hình dạng thì nhận, chênh sáng tối hai bên thì không sao; vùng phẳng không đóng góp (không "đối xứng giả").
 */
export function findSymmetryAxis(
  grad: ArrayLike<number>,
  w: number,
  h: number
): SymmetryAxis | null {
  let best: { x: number; ncc: number } | null = null
  const lo = Math.round(AXIS_RANGE[0] * w)
  const hi = Math.round(AXIS_RANGE[1] * w)
  for (let axis = lo; axis <= hi; axis++) {
    const half = Math.min(axis, w - axis)
    if (half < MIN_HALF * w) continue
    let n = 0
    let sl = 0
    let sr = 0
    for (let y = 0; y < h; y++) {
      const row = y * w
      for (let d = 0; d < half; d++) {
        sl += grad[row + axis - 1 - d] as number
        sr += grad[row + axis + d] as number
        n++
      }
    }
    const ml = sl / n
    const mr = sr / n
    let cov = 0
    let vl = 0
    let vr = 0
    for (let y = 0; y < h; y++) {
      const row = y * w
      for (let d = 0; d < half; d++) {
        const l = (grad[row + axis - 1 - d] as number) - ml
        const r = (grad[row + axis + d] as number) - mr
        cov += l * r
        vl += l * l
        vr += r * r
      }
    }
    if (vl < 1e-9 || vr < 1e-9) continue
    const ncc = cov / Math.sqrt(vl * vr)
    if (best === null || ncc > best.ncc) best = { x: axis / w, ncc }
  }
  if (best === null) return null
  return { x: best.x, evidence: clamp((best.ncc - NCC_FLOOR) / NCC_SPAN, 0, 1) }
}

/** Hộp bao của một vùng cửa / cửa sổ liền nhau, toạ độ chuẩn hóa. */
export type OpeningBox = Rect

const OPENING_MIN_AREA = 0.02

/** Các vùng cửa / cửa sổ liền nhau (lưới `openings` 0..1, w×h) đủ lớn, to nhất trước. */
export function openingBoxes(openings: ArrayLike<number>, w: number, h: number): OpeningBox[] {
  const seen = new Uint8Array(w * h)
  const boxes: { box: OpeningBox; area: number }[] = []
  for (let start = 0; start < w * h; start++) {
    if (seen[start] === 1 || (openings[start] as number) < 0.5) continue
    let x0 = w
    let y0 = h
    let x1 = 0
    let y1 = 0
    let count = 0
    const stack = [start]
    seen[start] = 1
    while (stack.length > 0) {
      const i = stack.pop() as number
      const x = i % w
      const y = (i - x) / w
      count++
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
      for (const [nx, ny] of [
        [x - 1, y],
        [x + 1, y],
        [x, y - 1],
        [x, y + 1],
      ] as const) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
        const k = ny * w + nx
        if (seen[k] === 1 || (openings[k] as number) < 0.5) continue
        seen[k] = 1
        stack.push(k)
      }
    }
    if (count / (w * h) < OPENING_MIN_AREA) continue
    boxes.push({
      area: count,
      box: { x: x0 / w, y: y0 / h, w: (x1 - x0 + 1) / w, h: (y1 - y0 + 1) / h },
    })
  }
  return boxes.sort((a, b) => b.area - a.area).map((b) => b.box)
}

/** Hình học cảnh đã tìm thấy cho một bố cục, toạ độ chuẩn hóa theo khung (để giao diện vẽ chỉ dẫn). */
export type SceneGuide =
  | { readonly kind: "leading"; readonly lines: readonly LineSegment[] }
  | {
      readonly kind: "converging"
      readonly point: { readonly x: number; readonly y: number }
      readonly lines: readonly LineSegment[]
    }
  | { readonly kind: "radial"; readonly point: { readonly x: number; readonly y: number } }
  | { readonly kind: "vertical"; readonly xs: readonly number[] }
  | { readonly kind: "symmetry"; readonly axis: number }
  | { readonly kind: "frame"; readonly boxes: readonly Rect[] }
  /** Xoắn ốc vàng (luật lưới, không phải bố cục cảnh): hướng xoắn mà engine chọn theo cảnh, nói bằng vị trí "mắt" xoắn ốc. */
  | { readonly kind: "spiral"; readonly eye: { readonly x: number; readonly y: number } }

export type SceneFit = {
  readonly rule: SceneRule
  /** 0..1: cảnh có cấu trúc cho bố cục này thật không. Dưới `MIN_EVIDENCE` thì engine rơi về luật lưới và báo. */
  readonly evidence: number
  /** 0..1: khung người khớp cấu trúc đó đến đâu. */
  readonly score: (rect: Rect) => number
  readonly guide: SceneGuide
  /** Điểm tụ (chỉ "hội tụ"), để lấy đường chân trời. */
  readonly vanishing: VanishingPoint | null
}

/** Dưới mức này coi như cảnh không có cấu trúc cho bố cục đã chọn. */
export const MIN_EVIDENCE = 0.25

/** Dữ liệu cảnh mà `makeSceneFit` cần (lấy từ Features). */
export type SceneInput = {
  readonly width: number
  readonly height: number
  readonly lines: readonly LineSegment[] | null
  /** Ảnh tích phân của lưới "đất / sàn" (w×h), hoặc null / không có: có thì "hội tụ" chỉ tính các đường nằm trên đất. */
  readonly groundII?: Float64Array | null
  /** Lưới độ lớn gradient (w×h) cho "đối xứng". */
  readonly grad: ArrayLike<number>
  /** Lưới cửa / cửa sổ 0..1 (w×h), hoặc null. */
  readonly openings: ArrayLike<number> | null
}

const toUnitsRect = (
  rect: Rect,
  aspect: number
): { x0: number; x1: number; cx: number; w: number } => ({
  x0: rect.x * aspect,
  x1: (rect.x + rect.w) * aspect,
  cx: (rect.x + rect.w / 2) * aspect,
  w: rect.w * aspect,
})

const toNormalized = (s: Seg, aspect: number): LineSegment => ({
  x1: s.ax / aspect,
  y1: s.ay,
  x2: s.bx / aspect,
  y2: s.by,
})

/** Tổng trọng số của các đoạn dẫn tới điểm (tx, ty): đi qua gần điểm đó, và điểm nằm phía trên đầu thấp của đoạn. */
function leadingSum(segs: readonly Seg[], tx: number, ty: number, sigma: number): number {
  let sum = 0
  for (const s of segs) {
    const { across, along } = relativeTo(s, tx, ty)
    if (along < 0.25 * s.len || along > s.len + 0.3) continue
    sum += weightOf(s) * gauss(across, sigma)
  }
  return sum
}

/**
 * Dựng bộ chấm điểm cho một bố cục cảnh. Trả về một SceneFit dù không có cấu trúc (evidence = 0): người gọi quyết định rơi về luật nào.
 */
export function makeSceneFit(rule: SceneRule, input: SceneInput): SceneFit {
  const { width: w, height: h } = input
  const aspect = w / h
  const segs = input.lines === null ? [] : toSegs(input.lines, aspect)
  const none = (guide: SceneGuide, vanishing: VanishingPoint | null = null): SceneFit => ({
    rule,
    evidence: 0,
    score: () => 0,
    guide,
    vanishing,
  })

  if (rule === "leading") {
    const slanted = segs.filter(isSlanted)
    const evidence = clamp(slanted.reduce((a, s) => a + weightOf(s), 0) / 0.9, 0, 1)
    return {
      rule,
      evidence,
      vanishing: null,
      guide: { kind: "leading", lines: slanted.map((s) => toNormalized(s, aspect)) },
      score: (rect) => {
        const u = toUnitsRect(rect, aspect)
        return clamp(leadingSum(slanted, u.cx, rect.y + rect.h / 2, 0.5 * u.w + 0.05) / 0.6, 0, 1)
      },
    }
  }

  if (rule === "converging") {
    const vp = findVanishingPoint(segs, aspect)
    if (vp === null) return none({ kind: "converging", point: { x: 0.5, y: 0.4 }, lines: [] })
    const vx = vp.x * aspect
    // Có nhãn đất thì các đường chụm phải nằm trên đất: đo trên 21 cảnh thật, mép mái đền / mái hiên / vòm cầu đều "chụm" nhưng không phải chỗ để đứng.
    const share = input.groundII ? groundShare(vp.lines.map((l) => toNormalized(l, aspect)), input.groundII, w, h) : 1
    return {
      rule,
      evidence: vp.evidence * clamp(share / GROUND_SHARE_FULL, 0, 1),
      vanishing: vp,
      guide: {
        kind: "converging",
        point: { x: vp.x, y: vp.y },
        lines: vp.lines.map((s) => toNormalized(s, aspect)),
      },
      score: (rect) => {
        // Hội tụ là cảnh nhìn dọc một mặt phẳng (đường, sàn, hành lang): người đứng trên mặt đó nên chân nằm dưới điểm tụ. Chân ở trên điểm tụ thì không có gì để đứng
        // (các đường kéo dài qua điểm tụ không còn là nét của cảnh nữa), không tính.
        if (rect.y + rect.h <= vp.y + 0.03) return 0
        const u = toUnitsRect(rect, aspect)
        const ty = rect.y + rect.h / 2
        let left = false
        let right = false
        for (const s of vp.lines) {
          // x của đường tại hàng ty (đường xiên nên uy ≠ 0).
          const x = s.ax + ((ty - s.ay) / s.uy) * s.ux
          if (x < u.cx - 0.25 * u.w) left = true
          else if (x > u.cx + 0.25 * u.w) right = true
        }
        const wedge = left && right ? 1 : left || right ? 0.4 : 0
        const lead = clamp(leadingSum(vp.lines, u.cx, ty, 0.5 * u.w + 0.05) / 0.6, 0, 1)
        // Càng gần trục của điểm tụ càng "đi vào" cảnh.
        const near = gauss(u.cx - vx, 0.3)
        return clamp(0.4 * wedge + 0.35 * lead + 0.25 * near, 0, 1)
      },
    }
  }

  if (rule === "radial") {
    const c = findRadialCenter(segs, aspect)
    if (c === null) return none({ kind: "radial", point: { x: 0.5, y: 0.5 } })
    return {
      rule,
      evidence: c.evidence,
      vanishing: null,
      guide: { kind: "radial", point: { x: c.x, y: c.y } },
      score: (rect) => {
        const u = toUnitsRect(rect, aspect)
        // Tâm tỏa nằm ở ngực người (khoảng 30% chiều cao khung từ đỉnh).
        return gauss(Math.hypot(u.cx - c.x * aspect, rect.y + 0.3 * rect.h - c.y), 0.12)
      },
    }
  }

  if (rule === "vertical") {
    const clusters = verticalClusters(segs, aspect)
    const total = clusters.reduce((a, c) => a + c.weight, 0)
    const evidence = clamp((total - 0.3) / 0.7, 0, 1) * (clusters.length >= 2 ? 1 : 0.5)
    return {
      rule,
      evidence,
      vanishing: null,
      guide: { kind: "vertical", xs: clusters.map((c) => c.x) },
      score: (rect) => {
        const left = rect.x
        const right = rect.x + rect.w
        // Đường dọc đâm xuyên phần giữa của người: người "mọc ra từ cột" (cùng lý do với phạt đường thẳng ở vùng đầu), nên khung đó gần như không dùng được.
        const inner0 = rect.x + 0.15 * rect.w
        const inner1 = right - 0.15 * rect.w
        let leftX = -1
        let rightX = 2
        for (const c of clusters) {
          if (c.x > inner0 && c.x < inner1) return 0.05
          if (c.x <= inner0 && c.x > leftX) leftX = c.x
          if (c.x >= inner1 && c.x < rightX) rightX = c.x
        }
        const gapL = leftX >= 0 ? left - leftX : null
        const gapR = rightX <= 1 ? rightX - right : null
        if (gapL !== null && gapR !== null) {
          const balance = 1 - Math.abs(gapL - gapR) / (gapL + gapR + 1e-9)
          const near = clamp(1 - Math.max(0, (gapL + gapR) * aspect - 0.5) / 0.6, 0, 1)
          return (0.5 + 0.5 * balance) * near
        }
        const gap = gapL ?? gapR
        return gap === null ? 0 : 0.45 * clamp(1 - (gap * aspect) / 0.4, 0, 1)
      },
    }
  }

  if (rule === "symmetry") {
    const axis = findSymmetryAxis(input.grad, w, h)
    const x = axis !== null && axis.evidence >= MIN_EVIDENCE ? axis.x : 0.5
    return {
      rule,
      evidence: axis?.evidence ?? 0,
      vanishing: null,
      guide: { kind: "symmetry", axis: x },
      score: (rect) => gauss((rect.x + rect.w / 2 - x) * aspect, 0.05),
    }
  }

  // frame
  const boxes = input.openings === null ? [] : openingBoxes(input.openings, w, h)
  if (input.openings === null || boxes.length === 0) return none({ kind: "frame", boxes: [] })
  const ii = buildIntegral(w, h, input.openings)
  const area = rectSum(ii, w, 0, 0, w, h) / (w * h)
  const cover = (x0: number, y0: number, x1: number, y1: number): number => {
    const px0 = clamp(Math.round(x0 * w), 0, w - 1)
    const py0 = clamp(Math.round(y0 * h), 0, h - 1)
    const px1 = clamp(Math.round(x1 * w), px0 + 1, w)
    const py1 = clamp(Math.round(y1 * h), py0 + 1, h)
    return rectSum(ii, w, px0, py0, px1, py1) / ((px1 - px0) * (py1 - py0))
  }
  return {
    rule,
    evidence: clamp((area - 0.03) / 0.1, 0, 1),
    vanishing: null,
    guide: { kind: "frame", boxes },
    score: (rect) => {
      // Phần trên của người (80%) cộng một dải rộng hơn người mỗi bên 15% bề ngang (không khít sát vai) và cao hơn đầu một chút phải nằm trong ô cửa: người lọt giữa khung.
      // Cửa thật chỉ rộng chừng 1,8 lần vai người, nên dải này không được rộng hơn thế (ban đầu 50% mỗi bên đòi cửa rộng gấp ~2,5 lần người, gần như không cảnh nào thoả).
      const margin = 0.15 * rect.w
      const c = cover(
        rect.x - margin,
        rect.y - 0.06,
        rect.x + rect.w + margin,
        rect.y + 0.8 * rect.h
      )
      return clamp((c - 0.55) / 0.4, 0, 1)
    },
  }
}
