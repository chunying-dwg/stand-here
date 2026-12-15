import { describe, expect, test } from "bun:test"
import { analyzeFrame, isLineRule, isSegmentRule, RULE_LINES, RULE_SEGMENTS, RULE_STYLES } from "../engine"
import { plainWall } from "../engine/synthetic"
import { gridFor, placeSegment } from "./rule-grid"

describe("gridFor", () => {
  test("Tự động và quy tắc đường dọc: lưới như cũ (đường dọc và ngang cùng một tập, không đường xiên)", () => {
    expect(gridFor("auto")).toEqual({ lines: RULE_LINES.thirds, verticals: [], segments: [] })
    for (const rule of ["center", "thirds", "golden"] as const) {
      expect(gridFor(rule)).toEqual({ lines: RULE_LINES[rule], verticals: [], segments: [] })
    }
  })

  test("Đường chéo: chỉ hai đường xiên, không có đường dọc hay ngang", () => {
    const grid = gridFor("diagonal")
    expect(grid.lines).toEqual([])
    expect(grid.verticals).toEqual([])
    expect(grid.segments).toEqual(RULE_SEGMENTS.diagonal)
  })

  test("Tam giác: hai cạnh xiên và trục giữa (chỉ đường dọc)", () => {
    const grid = gridFor("triangle")
    expect(grid.lines).toEqual([])
    expect(grid.verticals).toEqual([0.5])
    expect(grid.segments).toEqual(RULE_SEGMENTS.triangle)
  })

  test("quy tắc có lưới cố định thì có thứ để vẽ; xoắn ốc và bố cục dựa vào cảnh thì không (chỉ dẫn của chúng do cảnh quyết định)", () => {
    for (const rule of RULE_STYLES) {
      const grid = gridFor(rule)
      const drawn = grid.lines.length + grid.verticals.length + grid.segments.length
      const fixed = rule === "auto" || isLineRule(rule) || isSegmentRule(rule)
      expect(drawn > 0).toBe(fixed)
    }
  })

  test("đường chéo mà lưới vẽ đi qua tâm khung engine chọn (người nhìn lưới sẽ thấy khung nằm trên đường)", () => {
    for (const shot of ["full", "half"] as const) {
      const { rect } = analyzeFrame(plainWall(), { shot, rule: "diagonal" }).best
      const cx = rect.x + rect.w / 2
      const cy = rect.y + rect.h / 2
      const offsets = gridFor("diagonal").segments.map((s) =>
        Math.abs(cy - (s.y0 + ((s.y1 - s.y0) / (s.x1 - s.x0)) * (cx - s.x0)))
      )
      expect(Math.min(...offsets)).toBeLessThan(0.02)
    }
  })

  test("trục giữa của lưới tam giác đi qua tâm khung engine chọn", () => {
    const { rect } = analyzeFrame(plainWall(), { shot: "full", rule: "triangle" }).best
    const axis = gridFor("triangle").verticals[0] as number
    expect(Math.abs(rect.x + rect.w / 2 - axis)).toBeLessThan(0.02)
  })
})

describe("placeSegment", () => {
  test("đường chéo của khung 300 × 400: tâm ở giữa, dài 500, góc atan2(400, 300)", () => {
    const placed = placeSegment({ x0: 0, y0: 0, x1: 1, y1: 1 }, 300, 400)
    expect(placed.cx).toBeCloseTo(150, 9)
    expect(placed.cy).toBeCloseTo(200, 9)
    expect(placed.length).toBeCloseTo(500, 9)
    expect(placed.angleDeg).toBeCloseTo((Math.atan2(400, 300) * 180) / Math.PI, 9)
  })

  test("đường chéo kia dốc ngược: góc âm", () => {
    const placed = placeSegment({ x0: 1, y0: 0, x1: 0, y1: 1 }, 300, 400)
    expect(placed.length).toBeCloseTo(500, 9)
    expect(placed.angleDeg).toBeGreaterThan(90)
  })

  test("đoạn nằm ngang và đoạn thẳng đứng", () => {
    expect(placeSegment({ x0: 0, y0: 0.5, x1: 1, y1: 0.5 }, 200, 100)).toMatchObject({ cx: 100, cy: 50, length: 200, angleDeg: 0 })
    expect(placeSegment({ x0: 0.5, y0: 0, x1: 0.5, y1: 1 }, 200, 100)).toMatchObject({ cx: 100, cy: 50, length: 100, angleDeg: 90 })
  })

  test("hai đầu của đoạn đặt xong vẫn nằm đúng trong khung (xoay quanh tâm, mỗi đầu cách tâm nửa độ dài)", () => {
    for (const segment of RULE_SEGMENTS.triangle) {
      const width = 360
      const height = 640
      const placed = placeSegment(segment, width, height)
      const rad = (placed.angleDeg * Math.PI) / 180
      const start = { x: placed.cx - (placed.length / 2) * Math.cos(rad), y: placed.cy - (placed.length / 2) * Math.sin(rad) }
      const end = { x: placed.cx + (placed.length / 2) * Math.cos(rad), y: placed.cy + (placed.length / 2) * Math.sin(rad) }
      expect(start.x).toBeCloseTo(segment.x0 * width, 6)
      expect(start.y).toBeCloseTo(segment.y0 * height, 6)
      expect(end.x).toBeCloseTo(segment.x1 * width, 6)
      expect(end.y).toBeCloseTo(segment.y1 * height, 6)
    }
  })
})
