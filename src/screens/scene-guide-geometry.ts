// Chỉ dẫn của engine (`Suggestion.guide`: đường dẫn, điểm tụ, tâm tỏa, cột, trục đối xứng, ô cửa, mắt xoắn ốc) đổi thành hình để vẽ lên ảnh trong khung `width` × `height` điểm ảnh.
// Hàm thuần: không đụng React Native, có test. Component vẽ nằm ở scene-guide-overlay.tsx.

import type { LineSegment, Rect, SceneGuide } from "../engine"
import { type ArcShape, type Point, type Segment, spiralOverlay } from "./composition-icon-geometry"
import { placeSegment } from "./rule-grid"

export type Box = { readonly x: number; readonly y: number; readonly w: number; readonly h: number }

export type GuideShapes = {
  /** Nét thẳng liền: đường dẫn, đường hội tụ, cột. */
  readonly strokes: readonly Segment[]
  /** Cung tròn: các vòng của xoắn ốc vàng. */
  readonly arcs: readonly ArcShape[]
  /** Nét đứt (trục đối xứng): các đoạn ngắn cách đều nhau. */
  readonly dashes: readonly Segment[]
  /** Chấm đánh dấu: điểm tụ, tâm tỏa, mắt xoắn ốc. */
  readonly markers: readonly Point[]
  /** Khung chữ nhật: ô cửa / cửa sổ. */
  readonly boxes: readonly Box[]
}

export const NO_SHAPES: GuideShapes = { strokes: [], arcs: [], dashes: [], markers: [], boxes: [] }

/** Độ dài một nét đứt và khe giữa hai nét (điểm ảnh). */
const DASH = 9
const DASH_GAP = 7

const toStroke = (line: LineSegment, width: number, height: number): Segment =>
  placeSegment({ x0: line.x1, y0: line.y1, x1: line.x2, y1: line.y2 }, width, height)

/** Trục dọc ở `x` (điểm ảnh) từ đỉnh tới đáy khung, vẽ bằng các nét đứt. */
export function dashedVertical(x: number, height: number): readonly Segment[] {
  const dashes: Segment[] = []
  for (let y = 0; y < height; y += DASH + DASH_GAP) {
    const length = Math.min(DASH, height - y)
    dashes.push({ cx: x, cy: y + length / 2, length, angleDeg: 90 })
  }
  return dashes
}

const toBox = (rect: Rect, width: number, height: number): Box => ({ x: rect.x * width, y: rect.y * height, w: rect.w * width, h: rect.h * height })

/** Hình cần vẽ cho một chỉ dẫn. `null` (không có chỉ dẫn) → không vẽ gì. */
export function guideShapes(guide: SceneGuide | null, width: number, height: number): GuideShapes {
  if (guide === null || width <= 0 || height <= 0) return NO_SHAPES
  switch (guide.kind) {
    case "leading":
      return { ...NO_SHAPES, strokes: guide.lines.map((line) => toStroke(line, width, height)) }
    case "converging": {
      const vanishing = { x: guide.point.x * width, y: guide.point.y * height }
      // Mỗi đường kéo dài từ đầu THẤP (gần người) tới điểm tụ: nhìn là thấy các đường chụm lại ở đó, kể cả khi đường dò được chỉ là một đoạn ngắn.
      const strokes = guide.lines.map((line) => {
        const lowEnd = line.y1 >= line.y2 ? { x: line.x1, y: line.y1 } : { x: line.x2, y: line.y2 }
        return placeSegment({ x0: lowEnd.x, y0: lowEnd.y, x1: guide.point.x, y1: guide.point.y }, width, height)
      })
      return { ...NO_SHAPES, strokes, markers: [vanishing] }
    }
    case "radial":
      return { ...NO_SHAPES, markers: [{ x: guide.point.x * width, y: guide.point.y * height }] }
    case "vertical":
      return { ...NO_SHAPES, strokes: guide.xs.map((x) => ({ cx: x * width, cy: height / 2, length: height, angleDeg: 90 })) }
    case "symmetry":
      return { ...NO_SHAPES, dashes: dashedVertical(guide.axis * width, height) }
    case "frame":
      return { ...NO_SHAPES, boxes: guide.boxes.map((box) => toBox(box, width, height)) }
    case "spiral":
      return { ...NO_SHAPES, arcs: spiralOverlay(guide.eye, width, height), markers: [{ x: guide.eye.x * width, y: guide.eye.y * height }] }
  }
}
