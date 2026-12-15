// Quy tắc bố cục. Có ba họ:
//  - quy tắc ĐƯỜNG DỌC (1/2, 1/3, tỷ lệ vàng): tâm người theo chiều ngang nằm trên một đường; đường chân trời theo chiều dọc cũng nên nằm trên các đường đó;
//  - quy tắc HÌNH (đường chéo, tam giác, xoắn ốc vàng): ràng buộc cả chiều ngang lẫn chiều dọc của khung nên không quy về một danh sách đường dọc;
//  - quy tắc CẢNH (đường dẫn, hội tụ, tỏa tâm, đường dọc, đối xứng, khung trong khung): chỗ đúng không nằm trên lưới cố định mà phụ thuộc vào thứ có trong cảnh
//    (đường thẳng, cửa, trục đối xứng); xem `scene-fit.ts`.
// Vị trí đều là tọa độ chuẩn hóa 0..1 của phần ảnh đang nhìn thấy (0 = mép trái / mép trên).

import type { Rect } from "./types"

/** `auto` = không ép quy tắc nào: engine thưởng cả đường 1/3 lẫn đường giữa như trước. */
export type RuleStyle =
  | "auto"
  | "center"
  | "thirds"
  | "golden"
  | "spiral"
  | "diagonal"
  | "triangle"
  | "leading"
  | "converging"
  | "radial"
  | "vertical"
  | "symmetry"
  | "frame"
/** Quy tắc đường dọc: tâm người nằm trên một đường dọc; đường chân trời cũng có đường ngang tương ứng để nằm trên. */
export type LineRule = "center" | "thirds" | "golden"
/** Quy tắc hình: đặt cả chiều ngang lẫn chiều dọc của khung, không có đường chân trời nào để so. */
export type ShapeRule = "diagonal" | "triangle" | "spiral"
/** Quy tắc hình mà lưới là các đoạn thẳng (xoắn ốc là đường cong nên không có). */
export type SegmentRule = "diagonal" | "triangle"
/** Quy tắc cảnh: chỗ đúng do thứ có trong cảnh quyết định (đường thẳng, cửa, trục đối xứng), không do lưới cố định. */
export type SceneRule = "leading" | "converging" | "radial" | "vertical" | "symmetry" | "frame"
/** Quy tắc có lưới cố định (không phụ thuộc cảnh). */
export type ConcreteRule = LineRule | ShapeRule

export const RULE_STYLES: readonly RuleStyle[] = [
  "auto",
  "center",
  "thirds",
  "golden",
  "spiral",
  "diagonal",
  "triangle",
  "leading",
  "converging",
  "radial",
  "vertical",
  "symmetry",
  "frame",
]
export const DEFAULT_RULE: RuleStyle = "auto"

export function isLineRule(rule: RuleStyle): rule is LineRule {
  return rule === "center" || rule === "thirds" || rule === "golden"
}

export function isShapeRule(rule: RuleStyle): rule is ShapeRule {
  return rule === "diagonal" || rule === "triangle" || rule === "spiral"
}

export function isSegmentRule(rule: RuleStyle): rule is SegmentRule {
  return rule === "diagonal" || rule === "triangle"
}

export function isSceneRule(rule: RuleStyle): rule is SceneRule {
  return (
    rule === "leading" || rule === "converging" || rule === "radial" || rule === "vertical" || rule === "symmetry" || rule === "frame"
  )
}

/** Bố cục cần các đoạn thẳng dò từ ảnh (đường dẫn, hội tụ, tỏa tâm, đường dọc): chỉ khi đó mới đáng chạy bộ dò đường thẳng. */
export function usesLines(rule: RuleStyle): boolean {
  return rule === "leading" || rule === "converging" || rule === "radial" || rule === "vertical"
}

/** Điểm chia vàng: 1/φ² ≈ 0,382 và 1/φ ≈ 0,618 (tỉ lệ phần lớn / phần bé = φ). */
export const GOLDEN_LOW = (3 - Math.sqrt(5)) / 2
export const GOLDEN_HIGH = 1 - GOLDEN_LOW

/** Các đường của từng quy tắc. Thứ tự khóa là thứ tự ưu tiên khi hai quy tắc cách đều một vị trí. */
export const RULE_LINES: Readonly<Record<LineRule, readonly number[]>> = {
  center: [0.5],
  thirds: [1 / 3, 2 / 3],
  golden: [GOLDEN_LOW, GOLDEN_HIGH],
}

/** Các quy tắc cụ thể (không có `auto`), theo thứ tự của `RULE_LINES`. */
export const LINE_RULES = Object.keys(RULE_LINES) as readonly LineRule[]

export type NearestLine = {
  readonly rule: LineRule
  readonly line: number
  /** |vị trí − đường|, cùng đơn vị chuẩn hóa. */
  readonly distance: number
}

/**
 * Đường gần `position` nhất theo quy tắc `rule` (`auto` = xét cả ba quy tắc đường dọc). Hòa thì lấy đường/quy tắc đứng trước.
 * Đường 1/3 và đường vàng chỉ cách nhau 0,049 nên một vị trí ở giữa hai đường được gọi theo đường gần hơn.
 */
export function nearestLine(position: number, rule: LineRule | "auto"): NearestLine {
  const rules = rule === "auto" ? LINE_RULES : [rule]
  let best: NearestLine | null = null
  for (const r of rules) {
    for (const line of RULE_LINES[r]) {
      const distance = Math.abs(position - line)
      if (best === null || distance < best.distance - 1e-12) best = { rule: r, line, distance }
    }
  }
  // `rules` luôn có ít nhất một quy tắc và mỗi quy tắc có ít nhất một đường.
  if (best === null) throw new Error(`quy tắc không có đường nào: ${rule}`)
  return best
}

export type HeadLine = {
  readonly line: number
  /** Thứ tự của đường ngang tính TỪ DƯỚI LÊN, bắt đầu từ 1 (đường 1 = đường thấp nhất): khách đếm "cao tới đường thứ 2" theo cách này. */
  readonly index: number
  /** |đỉnh đầu − đường|. */
  readonly distance: number
}

/**
 * Đường ngang của luật `rule` mà đỉnh đầu (đỉnh khung) `top` gần nhất. Luật đường dọc đối xứng nên các đường ngang cũng là `RULE_LINES[rule]`
 * (1/3: 1/3 và 2/3 từ trên xuống; vàng: 0,382 và 0,618; 1/2: đường giữa). Người đứng trên đất, đầu chạm một đường ngang: càng chạm đường cao thì khung càng cao (người đứng càng gần).
 * Luật "một phần ba": người đứng ở đường dọc 1 hoặc 2, đầu chạm đường ngang 1 (thấp, khung ~2 ô) hoặc 2 (cao, khung ~4 ô).
 */
export function nearestHeadLine(top: number, rule: LineRule): HeadLine {
  const lines = RULE_LINES[rule]
  let best: HeadLine | null = null
  lines.forEach((line, i) => {
    const distance = Math.abs(top - line)
    if (best === null || distance < best.distance - 1e-12) best = { line, index: lines.length - i, distance }
  })
  if (best === null) throw new Error(`luật không có đường nào: ${rule}`)
  return best
}

export type UnitSegment = { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number }

/**
 * Các đoạn thẳng định nghĩa quy tắc hình, trong khung 0..1 × 0..1: lưới trên màn hình và hình minh hoạ vẽ đúng các đoạn này.
 * - Đường chéo: hai đường nối các góc đối nhau; tâm khung người nên nằm trên một đường.
 * - Tam giác: đáy là mép dưới ảnh, đỉnh ở giữa mép trên; người đứng ở trục giữa, đầu hướng về đỉnh, thân mở rộng xuống đáy (hình tháp).
 */
export const RULE_SEGMENTS: Readonly<Record<SegmentRule, readonly UnitSegment[]>> = {
  diagonal: [
    { x0: 0, y0: 0, x1: 1, y1: 1 },
    { x0: 1, y0: 0, x1: 0, y1: 1 },
  ],
  triangle: [
    { x0: 0, y0: 1, x1: 0.5, y1: 0 },
    { x0: 1, y0: 1, x1: 0.5, y1: 0 },
  ],
}

/** Đường chéo gần một điểm nhất và điểm đó lệch bao nhiêu. */
export type DiagonalFit = {
  /** `falling`: đường từ góc trên-trái xuống dưới-phải (y = x). `rising`: từ góc dưới-trái lên trên-phải (y = 1 − x). */
  readonly slope: "falling" | "rising"
  /** |tâm dọc − đường|, tức cũng là độ lệch ngang tới đường đó (hai đường dốc 45° trong toạ độ chuẩn hóa). */
  readonly distance: number
}

/** Tâm (cx, cy) của khung gần đường chéo nào hơn và lệch bao nhiêu. Hòa (đúng tâm ảnh, nơi hai đường cắt nhau) thì lấy đường `falling`. */
export function diagonalFit(cx: number, cy: number): DiagonalFit {
  const falling = Math.abs(cy - cx)
  const rising = Math.abs(cy - (1 - cx))
  return rising < falling - 1e-12 ? { slope: "rising", distance: rising } : { slope: "falling", distance: falling }
}

/**
 * Tam giác: đáy khung cách mép dưới ảnh quá chừng này mới bắt đầu mất điểm (khớp ngưỡng 0,03 của phạt "chạm mép dưới" ở suggest.ts: chạm hẳn thì bị phạt, hở chừng này là vừa).
 * Khung neo đáy (người sát máy) có khe 0 nên không mất gì.
 */
export const TRIANGLE_BASE_SLACK = 0.04
/** Mỗi 1,0 khe hở quá `TRIANGLE_BASE_SLACK` tính bằng chừng này đơn vị lệch ngang (0,25: hở thêm 0,16 ≈ lệch ngang 0,04). Đặt tay, chưa hiệu chỉnh bằng ảnh thật. */
export const TRIANGLE_BASE_WEIGHT = 0.25

/** Tâm khung nằm trên trục giữa (độ lệch ngang) cộng phần hở của đáy khung so với mép dưới ảnh (quá khe cho phép). */
export function triangleDistance(rect: Rect): number {
  const bottomGap = 1 - (rect.y + rect.h)
  return Math.abs(rect.x + rect.w / 2 - 0.5) + TRIANGLE_BASE_WEIGHT * Math.max(0, bottomGap - TRIANGLE_BASE_SLACK)
}

/**
 * "Mắt" của xoắn ốc vàng: điểm mà các hình chữ nhật vàng lồng nhau thu về, tính trong hình vuông đơn vị (khung ảnh), gốc ở góc dưới phải theo hướng vẽ mặc định.
 * 0,7236 = φ²/(1+φ²)·... (tính số bằng cách cắt dần hình vuông khỏi hình chữ nhật φ×1 rồi lấy giới hạn); KHÁC điểm lưới vàng 0,618 / 0,382. Có bốn hướng xoắn (lật ngang, lật dọc).
 */
export const SPIRAL_EYE = 0.7236067977499789
/** Bốn mắt của xoắn ốc theo bốn hướng xoắn: toạ độ chuẩn hóa trong khung ảnh. */
export const SPIRAL_EYES: readonly { readonly x: number; readonly y: number }[] = [
  { x: 1 - SPIRAL_EYE, y: 1 - SPIRAL_EYE },
  { x: SPIRAL_EYE, y: 1 - SPIRAL_EYE },
  { x: 1 - SPIRAL_EYE, y: SPIRAL_EYE },
  { x: SPIRAL_EYE, y: SPIRAL_EYE },
]
/** Tâm khuôn mặt nằm cách đỉnh đầu chừng này chiều cao của CẢ NGƯỜI (đầu cao ~1/7,5 thân; tâm mặt ở khoảng nửa cái đầu). Suy từ tỉ lệ cơ thể, chưa đo trên ảnh. */
export const FACE_OFFSET = 0.07

export type SpiralFit = {
  /** Mắt xoắn ốc gần khuôn mặt nhất. */
  readonly eye: { readonly x: number; readonly y: number }
  /** Khoảng cách từ tâm khuôn mặt tới mắt đó (cùng đơn vị chuẩn hóa với `ruleDistance`). */
  readonly distance: number
}

/**
 * Xoắn ốc vàng: tâm khuôn mặt nằm ở "mắt" của xoắn ốc. Khuôn mặt cách đỉnh khung `faceOffset` × chiều cao khung (khung toàn thân: 0,07 · h; khung nửa người / chân dung
 * chỉ chứa `fraction` phần người nên mặt nằm sâu hơn trong khung: `FACE_OFFSET / fraction`).
 * `eyes` giới hạn các mắt được xét (hướng xoắn đã chọn theo cảnh); không truyền thì xét cả bốn.
 */
export function spiralFit(rect: Rect, faceOffset = FACE_OFFSET, eyes: readonly { readonly x: number; readonly y: number }[] = SPIRAL_EYES): SpiralFit {
  const cx = rect.x + rect.w / 2
  const faceY = rect.y + faceOffset * rect.h
  let best: SpiralFit | null = null
  for (const eye of eyes) {
    const distance = Math.hypot(cx - eye.x, faceY - eye.y)
    if (best === null || distance < best.distance - 1e-12) best = { eye, distance }
  }
  if (best === null) throw new Error("spiralFit: không có mắt xoắn ốc nào để xét")
  return best
}

/**
 * Khung `rect` cách quy tắc cố định `rule` bao xa (0 = đúng hẳn). Đơn vị là độ lệch chuẩn hóa nên dùng chung được một độ rộng suy giảm (`RULE_FALLOFF` ở suggest.ts).
 * Quy tắc đường dọc chỉ xét tâm ngang; đường chéo xét tâm khung (ngang và dọc); tam giác xét tâm ngang so với trục giữa và độ hở của đáy khung;
 * xoắn ốc xét khuôn mặt so với mắt xoắn ốc (`faceOffset`: xem `spiralFit`).
 */
export function ruleDistance(rect: Rect, rule: ConcreteRule, faceOffset = FACE_OFFSET): number {
  if (rule === "diagonal") return diagonalFit(rect.x + rect.w / 2, rect.y + rect.h / 2).distance
  if (rule === "triangle") return triangleDistance(rect)
  if (rule === "spiral") return spiralFit(rect, faceOffset).distance
  return nearestLine(rect.x + rect.w / 2, rule).distance
}
