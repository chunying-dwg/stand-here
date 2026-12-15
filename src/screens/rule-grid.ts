import { isLineRule, isSegmentRule, RULE_LINES, RULE_SEGMENTS, type RuleStyle, type UnitSegment } from "../engine"
import type { Segment } from "./composition-icon-geometry"

/** Lưới khi quy tắc là "Tự động": engine tự chọn đường nên lưới vẫn là lưới một phần ba quen thuộc. */
const AUTO_GRID = RULE_LINES.thirds

/** Trục giữa của quy tắc tam giác: người đứng trên trục này, đầu hướng về đỉnh tam giác. */
const TRIANGLE_AXIS: readonly number[] = [0.5]

export type Grid = {
  /** Vị trí (0..1) của các đường vẽ cả dọc lẫn ngang (cùng một tập, như lưới một phần ba). */
  readonly lines: readonly number[]
  /** Vị trí (0..1) của các đường chỉ vẽ dọc. */
  readonly verticals: readonly number[]
  /** Các đoạn thẳng xiên, toạ độ chuẩn hóa trong khung ảnh. */
  readonly segments: readonly UnitSegment[]
}

const EMPTY: readonly never[] = []

/**
 * Các đường lưới vẽ trên khung ảnh cho quy tắc bố cục đã chọn (dùng chung cho chế độ camera và chế độ ảnh nền).
 * Xoắn ốc và các bố cục dựa vào cảnh (đường dẫn, hội tụ, tỏa tâm, đường dọc, đối xứng, khung trong khung) KHÔNG có lưới cố định: chỉ dẫn của chúng
 * là thứ engine tìm thấy trong cảnh (`Suggestion.guide`), vẽ bằng `SceneGuideOverlay`. Vẽ một lưới giả ở đây sẽ nói sai về cảnh.
 */
export function gridFor(rule: RuleStyle): Grid {
  if (rule === "auto") return { lines: AUTO_GRID, verticals: EMPTY, segments: EMPTY }
  if (isSegmentRule(rule)) {
    return { lines: EMPTY, verticals: rule === "triangle" ? TRIANGLE_AXIS : EMPTY, segments: RULE_SEGMENTS[rule] }
  }
  if (isLineRule(rule)) return { lines: RULE_LINES[rule], verticals: EMPTY, segments: EMPTY }
  return { lines: EMPTY, verticals: EMPTY, segments: EMPTY }
}

/** Một đoạn chuẩn hóa đặt vào khung `width` × `height` điểm ảnh: tâm, độ dài và góc xoay (y hướng xuống) để vẽ bằng một thanh mảnh xoay góc. */
export function placeSegment(segment: UnitSegment, width: number, height: number): Segment {
  const dx = (segment.x1 - segment.x0) * width
  const dy = (segment.y1 - segment.y0) * height
  return {
    cx: ((segment.x0 + segment.x1) / 2) * width,
    cy: ((segment.y0 + segment.y1) / 2) * height,
    length: Math.hypot(dx, dy),
    angleDeg: (Math.atan2(dy, dx) * 180) / Math.PI,
  }
}
