// Trích đặc trưng từ khung hình xám: độ "lộn xộn" (độ lớn gradient), vùng cháy sáng, vùng tối, đường nằm ngang nổi bật.
// Mọi bảng đều có dạng ảnh tích phân để chấm điểm một hình chữ nhật trong O(1).

import { buildIntegral } from "./integral"
import { binarizeMask, clearMasked, dilateMask, fillMasked } from "./subject"
import type { Frame, Horizon, LineSegment, SceneUnderstanding } from "./types"

/** Từ mức này trở lên coi là cháy sáng (cửa sổ, đèn, trời trắng). */
export const BRIGHT_LEVEL = 230
/**
 * Từ mức này trở xuống coi là quá tối: gần đen, người đứng trước đó gần như tàng hình. Từng là 30, nhưng một tủ quần áo tối (~40) đồng đều
 * thắng mọi chỗ có chi tiết về độ "sạch", nên khung bị đặt lên nó (xem dim-background.test.ts). Đặt tay, chưa hiệu chỉnh bằng ảnh thật.
 */
export const DARK_LEVEL = 50

export type Features = {
  readonly width: number
  readonly height: number
  readonly gradII: Float64Array
  readonly brightII: Float64Array
  readonly darkII: Float64Array
  readonly lumaII: Float64Array
  readonly meanLuma: number
  readonly meanGrad: number
  readonly horizon: Horizon | null
  /** Chỉ có khi truyền SceneUnderstanding.occupancy. */
  readonly occII: Float64Array | null
  /** Chỉ có khi truyền SceneUnderstanding.closeness. */
  readonly closeII: Float64Array | null
  /** Chỉ có khi truyền SceneUnderstanding.ground. */
  readonly groundII: Float64Array | null
  /** Chỉ có khi truyền SceneUnderstanding.lines (kể cả mảng rỗng): lưới nhị phân các ô có đường thẳng dài đi qua. */
  readonly lineII: Float64Array | null
  /** Như `lineII` nhưng chỉ các đường gần thẳng đứng (cột, cây, mép cửa): bố cục dựa vào đường xiên không được phạt chính những đường nó cần. */
  readonly poleII: Float64Array | null
  /** Các đoạn thẳng thô (chuẩn hóa) để chấm bố cục dựa vào cảnh; null nếu không truyền. */
  readonly lines: readonly LineSegment[] | null
  /** Lưới cửa / cửa sổ 0..1 (w×h) cho "khung trong khung"; null nếu không truyền. */
  readonly openings: ArrayLike<number> | null
  /** Bản đồ độ lớn gradient (w×h, 0..1) đã điền chủ thể, cho "đối xứng". */
  readonly grad: Float32Array
}

/** Đoạn thẳng ngắn hơn mức này (tính theo ô lưới, so với chiều cao khung) bị coi là nhiễu và bỏ. */
export const MIN_LINE_LENGTH = 0.1

/** Đường gần thẳng đứng: lệch dọc không quá 12° (đo trong đơn vị chiều cao: x nhân tỉ lệ khung). */
const POLE_MIN_ANGLE = 78

/** Như `rasterizeLines` nhưng chỉ vẽ các đường gần thẳng đứng. */
export function rasterizePoles(lines: readonly LineSegment[], w: number, h: number): Float32Array {
  const aspect = w / h
  return rasterizeLines(
    lines.filter((l) => (Math.atan2(Math.abs(l.y2 - l.y1), Math.abs(l.x2 - l.x1) * aspect) * 180) / Math.PI >= POLE_MIN_ANGLE),
    w,
    h
  )
}

/** Vẽ các đoạn thẳng đủ dài lên lưới nhị phân w×h (mỗi đoạn một ô bề ngang). Đoạn trùng nhau không cộng dồn. */
export function rasterizeLines(lines: readonly LineSegment[], w: number, h: number): Float32Array {
  const mask = new Float32Array(w * h)
  for (const l of lines) {
    for (const v of [l.x1, l.y1, l.x2, l.y2])
      if (!Number.isFinite(v)) throw new Error(`đoạn thẳng có tọa độ không hợp lệ: ${JSON.stringify(l)}`)
    const x1 = clamp(l.x1, 0, 1) * w
    const y1 = clamp(l.y1, 0, 1) * h
    const x2 = clamp(l.x2, 0, 1) * w
    const y2 = clamp(l.y2, 0, 1) * h
    const length = Math.hypot(x2 - x1, y2 - y1)
    if (length < MIN_LINE_LENGTH * h) continue
    const steps = Math.ceil(length * 2)
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      const cx = clamp(Math.floor(x1 + (x2 - x1) * t), 0, w - 1)
      const cy = clamp(Math.floor(y1 + (y2 - y1) * t), 0, h - 1)
      mask[cy * w + cx] = 1
    }
  }
  return mask
}

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v)

export function extractFeatures(frame: Frame, scene?: SceneUnderstanding): Features {
  const { width: w, height: h, luma } = frame
  if (w < 16 || h < 16) throw new Error(`khung hình quá nhỏ (${w}×${h}), cần ít nhất 16×16`)
  if (luma.length < w * h) throw new Error(`thiếu dữ liệu: ${luma.length} < ${w * h}`)

  if (scene !== undefined && (scene.width !== w || scene.height !== h))
    throw new Error(`lưới cảnh ${scene.width}×${scene.height} không khớp khung hình ${w}×${h}`)

  // Các ô của người được chụp (cộng một ô viền) bị coi là "không biết". null = không có chủ thể, mọi đường dưới đây y hệt bản cũ.
  const subject = subjectCells(scene?.subject, w, h)
  const gridII = (grid: ArrayLike<number> | undefined, name: string, treat: "fill" | "clear" | "keep"): Float64Array | null => {
    if (grid === undefined) return null
    if (grid.length < w * h) throw new Error(`${name} thiếu dữ liệu: ${grid.length} < ${w * h}`)
    if (subject === null || treat === "keep") return buildIntegral(w, h, grid)
    return buildIntegral(w, h, treat === "fill" ? fillMasked(Float32Array.from(grid), subject, w, h) : clearMasked(grid, subject))
  }

  let grad: Float32Array = new Float32Array(w * h)
  let bright: Float32Array = new Float32Array(w * h)
  let dark: Float32Array = new Float32Array(w * h)
  let lumaF: Float32Array = new Float32Array(w * h)
  let sumGrad = 0
  let sumLuma = 0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const v = luma[i] as number
      lumaF[i] = v
      sumLuma += v
      if (v >= BRIGHT_LEVEL) bright[i] = 1
      if (v <= DARK_LEVEL) dark[i] = 1
      if (x > 0 && y > 0 && x < w - 1 && y < h - 1) {
        const gx = Math.abs((luma[i + 1] as number) - (luma[i - 1] as number))
        const gy = Math.abs((luma[i + w] as number) - (luma[i - w] as number))
        const g = Math.min(255, gx + gy) / 255
        grad[i] = g
        sumGrad += g
      }
    }
  }
  if (subject !== null) {
    // Điền SAU khi đã tính từng ô từ ảnh gốc: điền độ sáng rồi mới tính gradient sẽ tạo ra "mép" giả ở viền vùng bị điền.
    grad = fillMasked(grad, subject, w, h)
    bright = fillMasked(bright, subject, w, h)
    dark = fillMasked(dark, subject, w, h)
    lumaF = fillMasked(lumaF, subject, w, h)
    sumGrad = 0
    sumLuma = 0
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x
        sumLuma += lumaF[i] as number
        if (x > 0 && y > 0 && x < w - 1 && y < h - 1) sumGrad += grad[i] as number
        else grad[i] = 0
      }
  }
  return {
    width: w,
    height: h,
    gradII: buildIntegral(w, h, grad),
    brightII: buildIntegral(w, h, bright),
    darkII: buildIntegral(w, h, dark),
    lumaII: buildIntegral(w, h, lumaF),
    meanLuma: sumLuma / (w * h),
    meanGrad: sumGrad / ((w - 2) * (h - 2)),
    horizon: detectHorizon(frame, subject),
    // Chủ thể không phải vật cản; sau lưng họ là gì thì không biết nên không phạt (clear). Độ sâu và "đất" cần một ước lượng nền: lấy từ các ô quanh (fill).
    occII: gridII(scene?.occupancy, "occupancy", "clear"),
    closeII: gridII(scene?.closeness, "closeness", "fill"),
    groundII: gridII(scene?.ground, "ground", "fill"),
    lineII:
      scene?.lines === undefined
        ? null
        : buildIntegral(w, h, subject === null ? rasterizeLines(scene.lines, w, h) : clearMasked(rasterizeLines(scene.lines, w, h), subject)),
    poleII:
      scene?.lines === undefined
        ? null
        : buildIntegral(w, h, subject === null ? rasterizePoles(scene.lines, w, h) : clearMasked(rasterizePoles(scene.lines, w, h), subject)),
    lines: scene?.lines ?? null,
    openings: scene?.openings === undefined ? null : checkedGrid(scene.openings, w, h, "openings"),
    grad,
  }
}

function checkedGrid(grid: ArrayLike<number>, w: number, h: number, name: string): ArrayLike<number> {
  if (grid.length < w * h) throw new Error(`${name} thiếu dữ liệu: ${grid.length} < ${w * h}`)
  return grid
}

/** Mặt nạ (đã nở một ô viền) các ô của chủ thể, hoặc null nếu không có chủ thể nào dùng được (không truyền, rỗng, hoặc phủ cả ảnh: không còn nền để so). */
function subjectCells(grid: ArrayLike<number> | undefined, w: number, h: number): Float32Array | null {
  if (grid === undefined) return null
  if (grid.length < w * h) throw new Error(`subject thiếu dữ liệu: ${grid.length} < ${w * h}`)
  const { mask, count } = binarizeMask(grid, w, h)
  if (count === 0) return null
  const wide = dilateMask(mask, w, h, 1)
  let covered = 0
  for (let i = 0; i < wide.length; i++) covered += wide[i] as number
  return covered === w * h ? null : wide
}

/** Ngưỡng chênh sáng (trong khoảng 4 hàng) để coi một cột là "có mép ngang" tại hàng đó. */
const HORIZON_STEP = 28
const HORIZON_SPAN = 2
/** Tỉ lệ cột tối thiểu có mép ngang để coi là một đường nằm ngang xuyên suốt khung hình. */
const HORIZON_MIN_COVERAGE = 0.55
/** Khi bỏ qua chủ thể: cần còn ít nhất tỉ lệ cột này (không bị che) thì mới đánh giá được đường nằm ngang. */
const HORIZON_MIN_VALID = 0.25
/** Đỉnh phải nổi hơn mức trung vị của các hàng khác ít nhất chừng này (loại cảnh nhiễu / nhiều chi tiết ở mọi hàng). */
const HORIZON_MIN_PROMINENCE = 0.35

/**
 * Tìm đường nằm ngang nổi bật nhất: hàng mà phần lớn các cột đều có bước nhảy độ sáng theo chiều dọc.
 * Chỉ nhận trong khoảng 12%–88% chiều cao; không có đường rõ ràng thì trả null.
 */
export function detectHorizon(frame: Frame, ignore: Float32Array | null = null): Horizon | null {
  const { width: w, height: h, luma } = frame
  const span = HORIZON_SPAN
  const coverage = new Float32Array(h)
  for (let y = span; y < h - span; y++) {
    let count = 0
    let valid = 0
    for (let x = 1; x < w - 1; x++) {
      // Cột nào có ô bị bỏ qua (chủ thể) trong cửa sổ so sánh thì không tính: chủ thể che đường chân trời không làm nó "đứt".
      if (ignore !== null && (ignore[(y + span) * w + x] !== 0 || ignore[(y - span) * w + x] !== 0)) continue
      valid++
      const d = Math.abs(
        (luma[(y + span) * w + x] as number) - (luma[(y - span) * w + x] as number)
      )
      if (d >= HORIZON_STEP) count++
    }
    // Còn quá ít cột thì không đủ để kết luận có đường nằm ngang xuyên khung.
    coverage[y] = ignore === null ? count / (w - 2) : valid >= HORIZON_MIN_VALID * (w - 2) ? count / valid : 0
  }

  let peak = -1
  let peakValue = 0
  for (let y = Math.ceil(h * 0.12); y <= Math.floor(h * 0.88); y++) {
    const c = coverage[y] as number
    if (c > peakValue) {
      peakValue = c
      peak = y
    }
  }
  if (peak < 0 || peakValue < HORIZON_MIN_COVERAGE) return null

  const rows = Array.from(coverage.subarray(span, h - span)).sort((a, b) => a - b)
  const median = rows[rows.length >> 1] ?? 0
  if (peakValue - median < HORIZON_MIN_PROMINENCE) return null

  // Một mép ngang giữa hàng b-1 và b làm sáng các hàng b-1..b+2 (cửa sổ ±span): trọng tâm của chúng là b+0.5, còn mép thật nằm ở b.
  let weight = 0
  let weighted = 0
  for (let y = Math.max(span, peak - 2); y <= Math.min(h - span - 1, peak + 2); y++) {
    const c = coverage[y] as number
    weight += c
    weighted += c * y
  }
  const centroid = weighted / weight
  return {
    y: clamp((centroid - 0.5) / h, 0, 1),
    strength: clamp((peakValue - HORIZON_MIN_COVERAGE) / 0.35, 0, 1),
  }
}
