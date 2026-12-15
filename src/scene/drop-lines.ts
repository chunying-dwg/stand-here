// Bỏ các đoạn thẳng đi qua người được chụp: dáng người (tay, chân, thân) cho ra rất nhiều đường gần thẳng đứng và đường xiên,
// mà bố cục "đường dọc" / "đường dẫn" / "hội tụ" phải tìm trong CẢNH chứ không phải trong người. Thuần TypeScript, có test.

import type { LineSegment, Rect } from "../engine"

/**
 * Bỏ đoạn có điểm giữa, hoặc một đầu mút, nằm trong `rect` mở rộng `margin` (theo tỉ lệ khung) mỗi phía.
 * Đoạn nằm hẳn ngoài vùng người thì giữ, kể cả khi đường kéo dài của nó đi xuyên qua người (đó là đường của cảnh, đi sau lưng người).
 */
export function dropLinesInRect(lines: readonly LineSegment[], rect: Rect | null, margin = 0.02): readonly LineSegment[] {
  if (rect === null) return lines
  const x0 = rect.x - margin
  const x1 = rect.x + rect.w + margin
  const y0 = rect.y - margin
  const y1 = rect.y + rect.h + margin
  const inside = (x: number, y: number) => x >= x0 && x <= x1 && y >= y0 && y <= y1
  return lines.filter((l) => !(inside((l.x1 + l.x2) / 2, (l.y1 + l.y2) / 2) || inside(l.x1, l.y1) || inside(l.x2, l.y2)))
}
