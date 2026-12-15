// Ghép những gì app biết về cảnh thành một `SceneUnderstanding` cho engine: lưới độ sâu (đã bù chuyển động, từ SceneTracker) và người được chụp.
// Thuần TypeScript, có test.

import { type Frame, type LineSegment, type Rect, type SceneUnderstanding, subjectMaskFromRect } from "../engine"

/**
 * null khi không có gì để đưa (engine chạy y như khi chưa có cảnh). `tracked` phải cùng kích thước `frame`.
 * `lines`: các đoạn thẳng dò từ chính khung này (chuẩn hóa), cho các bố cục dựa vào đường thẳng; null / không truyền thì thôi.
 */
export function composeScene(
  frame: Frame,
  tracked: SceneUnderstanding | null,
  subject: Rect | null,
  lines: readonly LineSegment[] | null = null
): SceneUnderstanding | null {
  if (tracked === null && subject === null && lines === null) return null
  if (tracked !== null && (tracked.width !== frame.width || tracked.height !== frame.height))
    throw new Error(`composeScene: cảnh ${tracked.width}×${tracked.height} không khớp khung ${frame.width}×${frame.height}`)
  return {
    width: frame.width,
    height: frame.height,
    ...(tracked === null ? {} : tracked),
    ...(lines === null ? {} : { lines }),
    ...(subject === null ? {} : { subject: subjectMaskFromRect(subject, frame.width, frame.height) }),
  }
}
