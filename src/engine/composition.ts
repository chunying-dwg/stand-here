// Gợi ý bố cục: lời khuyên về góc máy (nghiêng lên/xuống, xoay), về chỗ khung nằm trong ảnh (khoảng trống trên đầu, các đường 1/2, 1/3, tỷ lệ vàng),
// về đường ngang nổi bật và về nền. Tách khỏi `Suggestion.hints` (gợi ý về NỀN của cảnh) vì chúng đến từ nguồn khác:
// cảm biến góc máy, hình học của khung đã chọn, và khối phân vùng.

import type { BackgroundHint } from "./background"
import { type CameraPose, elevationChangeFor } from "./perspective"
import {
  diagonalFit,
  FACE_OFFSET,
  isLineRule,
  isSceneRule,
  isShapeRule,
  type LineRule,
  nearestHeadLine,
  nearestLine,
  RULE_LINES,
  type RuleStyle,
  type ShapeRule,
  spiralFit,
  triangleDistance,
} from "./rules"
import type { Horizon, Rect } from "./types"

export type CompositionHint =
  | {
      /** camera-level: máy xoay nghiêng, ảnh sẽ nghiêng. camera-up / camera-down: máy ngẩng / chúi nhiều (méo, mất chân). headroom-*: chỗ trên đầu. */
      readonly code: "camera-level" | "camera-up" | "camera-down" | "headroom-low" | "headroom-high"
    }
  /** Tâm người nằm trên một đường của `rule`. `side` null = đường giữa. */
  | { readonly code: "line-on"; readonly rule: LineRule; readonly side: "left" | "right" | null }
  /** Đã chọn `rule` nhưng khung không đứng được trên đường nào vì khung quá rộng. */
  | { readonly code: "line-edge"; readonly rule: LineRule }
  /** Đã chọn `rule`, khung đứng được trên đường đó nhưng engine chọn chỗ khác vì nền ở đường đó kém. */
  | { readonly code: "line-scene"; readonly rule: LineRule }
  /** Đỉnh đầu chạm một đường ngang của luật `rule`: đường thứ `index` tính từ dưới lên, trong `count` đường (1/3 có 2 đường, 1/2 có 1). */
  | { readonly code: "head-on"; readonly rule: LineRule; readonly index: number; readonly count: number }
  /** Quy tắc đường chéo: tâm khung nằm trên đường chéo `slope` (`falling`: từ góc trên-trái xuống dưới-phải; `rising`: từ dưới-trái lên trên-phải). */
  | { readonly code: "diagonal-on"; readonly slope: "falling" | "rising" }
  /** Quy tắc tam giác: khung đứng giữa và đáy khung sát mép dưới ảnh (hình tháp). */
  | { readonly code: "triangle-on" }
  /** Xoắn ốc vàng: khuôn mặt nằm ở mắt xoắn ốc. */
  | { readonly code: "spiral-on" }
  /** Đã chọn quy tắc hình `rule` nhưng khung không nằm đúng: nền ở chỗ đúng kém hơn, hoặc khung không đặt được ở đó (quá lớn, hoặc góc máy đã định chỗ dọc). */
  | { readonly code: "shape-off"; readonly rule: ShapeRule }
  /** Đường ngang nổi bật đang nằm trên một đường của `rule` (tính từ mép trên). */
  | { readonly code: "horizon-on"; readonly rule: LineRule }
  /** Đường ngang nổi bật chưa nằm trên đường nào: nghiêng máy `degrees` độ theo `direction` để đưa nó vào. */
  | {
      readonly code: "horizon-tilt"
      readonly rule: LineRule
      readonly direction: "up" | "down"
      readonly degrees: number
    }
  | BackgroundHint

export type CompositionCode = CompositionHint["code"]

/** Xoay quá mức này (độ) thì báo giữ máy thẳng. */
export const ROLL_LIMIT_DEG = 4
/** Ngẩng quá mức này (độ) thì báo hạ máy: chân người bị mất và các đường dọc chụm lại. */
export const UP_LIMIT_DEG = 8
/** Chúi quá mức này (độ, âm) thì báo nâng máy. */
export const DOWN_LIMIT_DEG = -30
/** Đỉnh khung (đầu) cao hơn mức này thì coi là sát mép trên; thấp hơn mức kia là thừa chỗ trống. */
export const HEADROOM_LOW_Y = 0.04
export const HEADROOM_HIGH_Y = 0.3
/** Khuôn mặt cách mắt xoắn ốc không quá chừng này thì coi là nằm ở mắt (độ rộng suy giảm của điểm là 0,08; nới ra một chút so với đường vì mặt là một điểm cần cả hai chiều trúng). */
export const SPIRAL_TOLERANCE = 0.06
/** Tâm khung cách một đường không quá chừng này thì coi là nằm trên đường đó (khoảng quét ứng viên của engine là 1/48 ≈ 0,02). */
export const LINE_TOLERANCE = 0.04
/** Đường ngang nổi bật cách đường quy tắc không quá chừng này thì coi là nằm trên đường (≈ 2° nghiêng máy). */
export const HORIZON_TOLERANCE = 0.025
/** Đường ngang chỉ được nhắc khi đủ rõ (cùng ngưỡng với `horizon-clear` của engine). */
const HORIZON_MIN_STRENGTH = 0.3
/** Xa hơn chừng này (độ) thì không nhắc nghiêng máy: đó là đổi cả cảnh chứ không còn là chỉnh bố cục. */
const HORIZON_MAX_TILT_DEG = 10
/** Lề mà engine chừa ở hai mép khi quét khung theo chiều ngang (`forEachCandidate` trong suggest.ts), cộng nửa bước quét. */
const SCAN_MARGIN = 0.03
const SCAN_SLACK = 0.015

/** Lời khuyên về góc máy. Rỗng nếu không có cảm biến hoặc góc máy ổn. */
export function cameraHints(pose: CameraPose | null): CompositionHint[] {
  if (pose === null) return []
  const out: CompositionHint[] = []
  if (Math.abs(pose.rollDeg) > ROLL_LIMIT_DEG) out.push({ code: "camera-level" })
  if (pose.elevationDeg > UP_LIMIT_DEG) out.push({ code: "camera-up" })
  else if (pose.elevationDeg < DOWN_LIMIT_DEG) out.push({ code: "camera-down" })
  return out
}

/** Khung có đứng được trên một đường của `rule` không: tâm khung chỉ quét được trong [lề + w/2, 1 − lề − w/2]. */
function canReachRule(rect: Rect, rule: LineRule): boolean {
  const lo = SCAN_MARGIN + rect.w / 2 - SCAN_SLACK
  const hi = 1 - SCAN_MARGIN - rect.w / 2 + SCAN_SLACK
  return RULE_LINES[rule].some((line) => line >= lo && line <= hi)
}

/**
 * Quy tắc hình: khung nằm đúng thì nói "đúng" (và đường chéo nào), không thì nói nó chưa đúng. Không phân biệt "khung quá rộng" với "nền kém hơn" như quy tắc đường dọc:
 * chỗ đúng của khung phụ thuộc cả chỗ dọc (góc máy, vị trí người) nên không có phép thử nhỏ nào cho "đặt được hay không".
 */
function shapeHint(rect: Rect, rule: ShapeRule, fraction: number): CompositionHint {
  if (rule === "spiral") return spiralFit(rect, FACE_OFFSET / fraction).distance <= SPIRAL_TOLERANCE ? { code: "spiral-on" } : { code: "shape-off", rule }
  if (rule === "diagonal") {
    const fit = diagonalFit(rect.x + rect.w / 2, rect.y + rect.h / 2)
    return fit.distance <= LINE_TOLERANCE ? { code: "diagonal-on", slope: fit.slope } : { code: "shape-off", rule }
  }
  // Tam giác: khoảng cách đã gồm cả độ hở của đáy (hở quá khe cho phép thì khoảng cách tăng lên), nên một ngưỡng là đủ.
  return triangleDistance(rect) <= LINE_TOLERANCE ? { code: "triangle-on" } : { code: "shape-off", rule }
}

/**
 * Lời khuyên về chỗ khung nằm trong ảnh (`rect` theo tọa độ chuẩn hóa của phần ảnh đang nhìn thấy).
 * `rule` = `auto`: chỉ nói khi tâm người nằm gần một đường nào đó. Đã chọn một quy tắc: nói luôn cả khi khung KHÔNG nằm trên đường đó, và nói vì sao.
 */
export function framingHints(rect: Rect, rule: RuleStyle = "auto", fraction = 1): CompositionHint[] {
  const out: CompositionHint[] = []
  // Luật đường dọc: đầu chạm một đường ngang thì chỗ trống phía trên là CHỦ ĐÍCH (1/3 phía trên là 0,33, quá ngưỡng "thừa chỗ"), không nhắc chúi máy.
  const head = isLineRule(rule) ? nearestHeadLine(rect.y, rule) : null
  const headOnLine = head !== null && head.distance <= LINE_TOLERANCE
  if (rect.y < HEADROOM_LOW_Y) out.push({ code: "headroom-low" })
  else if (rect.y > HEADROOM_HIGH_Y && !headOnLine) out.push({ code: "headroom-high" })
  if (isLineRule(rule) && head !== null && headOnLine)
    out.push({ code: "head-on", rule, index: head.index, count: RULE_LINES[rule].length })

  // Bố cục dựa vào cảnh: khung có khớp cấu trúc cảnh hay không do engine nói (`Suggestion.hints`: scene-on / scene-weak / scene-missing), không có đường lưới nào để đối chiếu ở đây.
  if (isSceneRule(rule)) return out

  if (isShapeRule(rule)) {
    out.push(shapeHint(rect, rule, fraction))
    return out
  }

  const cx = rect.x + rect.w / 2
  const nearest = nearestLine(cx, rule)
  if (nearest.distance <= LINE_TOLERANCE) {
    const side = nearest.line === 0.5 ? null : nearest.line < 0.5 ? "left" : "right"
    out.push({ code: "line-on", rule: nearest.rule, side })
  } else if (rule !== "auto") {
    out.push(canReachRule(rect, rule) ? { code: "line-scene", rule } : { code: "line-edge", rule })
  }
  return out
}

/**
 * Đường ngang nổi bật (thường là chân trời, mép tường) nằm đúng đường quy tắc chưa, và nếu chưa thì nghiêng máy bao nhiêu độ để vào.
 * Không nhắc khi đường quá mờ, khi cần nghiêng quá nhiều, hoặc khi cú nghiêng đó đẩy máy qua giới hạn của `cameraHints`
 * (hai lời khuyên không được mâu thuẫn nhau).
 */
export function horizonHints(
  horizon: Horizon | null,
  rule: RuleStyle,
  pose: CameraPose | null
): CompositionHint[] {
  if (horizon === null || horizon.strength <= HORIZON_MIN_STRENGTH) return []
  // Quy tắc hình và bố cục dựa vào cảnh không có đường ngang nào để đưa đường chân trời vào.
  if (isShapeRule(rule) || isSceneRule(rule)) return []
  const nearest = nearestLine(horizon.y, rule)
  if (nearest.distance <= HORIZON_TOLERANCE) return [{ code: "horizon-on", rule: nearest.rule }]
  const delta = elevationChangeFor(horizon.y, nearest.line)
  const degrees = Math.round(Math.abs(delta))
  if (degrees < 1 || degrees > HORIZON_MAX_TILT_DEG) return []
  if (pose !== null) {
    const after = pose.elevationDeg + delta
    if (after > UP_LIMIT_DEG || after < DOWN_LIMIT_DEG) return []
  }
  return [
    { code: "horizon-tilt", rule: nearest.rule, direction: delta > 0 ? "up" : "down", degrees },
  ]
}
