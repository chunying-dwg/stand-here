import { describe, expect, test } from "bun:test"
import type { SceneGuide } from "../engine"
import { dashedVertical, guideShapes, NO_SHAPES } from "./scene-guide-geometry"

const W = 300
const H = 400

/** Hai đầu mút (điểm ảnh) của một đoạn đã đặt. */
function ends(s: { cx: number; cy: number; length: number; angleDeg: number }) {
  const dx = (Math.cos((s.angleDeg * Math.PI) / 180) * s.length) / 2
  const dy = (Math.sin((s.angleDeg * Math.PI) / 180) * s.length) / 2
  return [
    { x: s.cx - dx, y: s.cy - dy },
    { x: s.cx + dx, y: s.cy + dy },
  ] as const
}

describe("guideShapes", () => {
  test("không có chỉ dẫn, hoặc khung rỗng: không vẽ gì", () => {
    expect(guideShapes(null, W, H)).toBe(NO_SHAPES)
    expect(guideShapes({ kind: "radial", point: { x: 0.5, y: 0.5 } }, 0, H)).toBe(NO_SHAPES)
  })

  test("đường dẫn: mỗi đường là một nét nối đúng hai đầu (đổi chuẩn hóa → điểm ảnh)", () => {
    const guide: SceneGuide = { kind: "leading", lines: [{ x1: 0.1, y1: 0.9, x2: 0.6, y2: 0.4 }] }
    const shapes = guideShapes(guide, W, H)
    expect(shapes.strokes).toHaveLength(1)
    const [a, b] = ends(shapes.strokes[0]!)
    expect(a.x).toBeCloseTo(30, 6)
    expect(a.y).toBeCloseTo(360, 6)
    expect(b.x).toBeCloseTo(180, 6)
    expect(b.y).toBeCloseTo(160, 6)
    expect(shapes.markers).toEqual([])
  })

  test("hội tụ: mỗi đường kéo dài từ đầu thấp tới điểm tụ, có một chấm ở điểm tụ", () => {
    const guide: SceneGuide = {
      kind: "converging",
      point: { x: 0.5, y: 0.4 },
      lines: [
        { x1: 0.05, y1: 1, x2: 0.3, y2: 0.6 },
        // Khai báo đầu cao trước: vẫn phải bắt đầu từ đầu thấp.
        { x1: 0.8, y1: 0.55, x2: 0.95, y2: 0.95 },
      ],
    }
    const shapes = guideShapes(guide, W, H)
    expect(shapes.markers).toEqual([{ x: 150, y: 160 }])
    expect(shapes.strokes).toHaveLength(2)
    const [first, second] = shapes.strokes.map(ends) as [ReturnType<typeof ends>, ReturnType<typeof ends>]
    expect(first[0].x).toBeCloseTo(15, 6)
    expect(first[0].y).toBeCloseTo(400, 6)
    expect(second[0].x).toBeCloseTo(285, 6)
    expect(second[0].y).toBeCloseTo(380, 6)
    for (const [, end] of [first, second]) {
      expect(end.x).toBeCloseTo(150, 6)
      expect(end.y).toBeCloseTo(160, 6)
    }
  })

  test("tỏa tâm: một chấm ở tâm, không có nét", () => {
    const shapes = guideShapes({ kind: "radial", point: { x: 0.25, y: 0.75 } }, W, H)
    expect(shapes.markers).toEqual([{ x: 75, y: 300 }])
    expect(shapes.strokes).toEqual([])
  })

  test("đường dọc: mỗi cột là một nét thẳng đứng suốt chiều cao khung", () => {
    const shapes = guideShapes({ kind: "vertical", xs: [0.2, 0.7] }, W, H)
    expect(shapes.strokes).toHaveLength(2)
    expect(shapes.strokes.map((s) => s.cx)).toEqual([60, 210])
    for (const s of shapes.strokes) {
      expect(s.length).toBe(H)
      expect(s.cy).toBe(H / 2)
      expect(Math.abs(Math.sin((s.angleDeg * Math.PI) / 180))).toBeCloseTo(1, 9)
    }
  })

  test("đối xứng: trục là nét đứt thẳng đứng ở đúng vị trí, phủ hết chiều cao, không vượt ra ngoài khung", () => {
    const shapes = guideShapes({ kind: "symmetry", axis: 0.45 }, W, H)
    expect(shapes.strokes).toEqual([])
    expect(shapes.dashes.length).toBeGreaterThan(10)
    for (const d of shapes.dashes) {
      expect(d.cx).toBeCloseTo(135, 9)
      expect(d.cy - d.length / 2).toBeGreaterThanOrEqual(-1e-9)
      expect(d.cy + d.length / 2).toBeLessThanOrEqual(H + 1e-9)
    }
    const top = Math.min(...shapes.dashes.map((d) => d.cy - d.length / 2))
    const bottom = Math.max(...shapes.dashes.map((d) => d.cy + d.length / 2))
    expect(top).toBeCloseTo(0, 9)
    // Nét đứt có thể kết thúc bằng một khe: đáy cách đáy khung không quá một chu kỳ nét + khe (9 + 7).
    expect(H - bottom).toBeGreaterThanOrEqual(-1e-9)
    expect(H - bottom).toBeLessThan(16)
  })

  test("nét đứt: các đoạn không chồng lên nhau (có khe)", () => {
    const dashes = dashedVertical(10, 100)
    for (let i = 1; i < dashes.length; i++) {
      const previousBottom = dashes[i - 1]!.cy + dashes[i - 1]!.length / 2
      const currentTop = dashes[i]!.cy - dashes[i]!.length / 2
      expect(currentTop).toBeGreaterThan(previousBottom)
    }
  })

  test("khung trong khung: mỗi ô cửa là một hộp theo điểm ảnh", () => {
    const shapes = guideShapes({ kind: "frame", boxes: [{ x: 0.2, y: 0.1, w: 0.5, h: 0.6 }] }, W, H)
    expect(shapes.boxes).toEqual([{ x: 60, y: 40, w: 150, h: 240 }])
  })

  test("xoắn ốc: có các cung tròn (không phải đoạn thẳng) và một chấm đúng ở mắt, cho cả bốn phía", () => {
    for (const [x, y] of [[0.2764, 0.2764], [0.7236, 0.2764], [0.2764, 0.7236], [0.7236, 0.7236]] as const) {
      const shapes = guideShapes({ kind: "spiral", eye: { x, y } }, W, H)
      expect(shapes.arcs.length).toBeGreaterThanOrEqual(6)
      expect(shapes.strokes).toEqual([])
      expect(shapes.markers).toEqual([{ x: x * W, y: y * H }])
    }
  })
})
