// Nền gần đen nhưng đồng đều (tủ quần áo tối, tường nhà tối) từng được coi là nền "sạch" nhất, vì ngưỡng "quá tối" chỉ là 30.
// Người đứng trước nền đó gần như tàng hình. Bố cục dưới đây dựng lại tình huống ấy: hành lang sáng ở bên trái, một khối tối đồng đều
// (độ sáng 40, tức tối nhưng chưa tới đen) ở bên phải. Phía sáng có chi tiết vừa phải (quạt, đồ đạc: dao động ±16), phía tối thì phẳng:
// nên về độ "sạch" phía tối thắng, và chỉ độ tối mới đứng giữa người và chỗ đó. Bỏ chi tiết ở phía sáng thì engine cũ cũng đã chọn đúng,
// nên cảnh phải có nó mới bắt được lỗi.

import { describe, expect, test } from "bun:test"
import { analyzeFrame, horizonYFromElevation, SHOT_STYLES } from "."
import { DARK_LEVEL } from "./features"
import { makeFrame } from "./synthetic"

const DARK_FROM = 0.55
const LIT = 168
const DIM = 40

function litCorridorBesideDimWall() {
  return makeFrame((nx, ny) => (nx < DARK_FROM ? LIT + 16 * Math.sin(nx * 140) * Math.sin(ny * 110) : DIM), 11, 2)
}

/** Phần chiều rộng của khung nằm trên khối tối. */
function overlapWithDim(x: number, w: number): number {
  return Math.min(1, Math.max(0, x + w - DARK_FROM) / w)
}

describe("nền tối đồng đều", () => {
  test("độ sáng 40 được tính là tối (ngưỡng quá tối nằm trên đó)", () => {
    expect(DARK_LEVEL).toBeGreaterThan(DIM)
    // ...nhưng vẫn là một ngưỡng "gần đen", không phải nửa tối: nền xanh thẫm (~100) không bị phạt.
    expect(DARK_LEVEL).toBeLessThan(80)
  })

  for (const shot of SHOT_STYLES) {
    test(`kiểu ${shot}: khung không nằm chủ yếu trên khối tối (không có góc máy)`, () => {
      const { best } = analyzeFrame(litCorridorBesideDimWall(), { shot })
      expect(overlapWithDim(best.rect.x, best.rect.w)).toBeLessThan(0.25)
    })

    test(`kiểu ${shot}: cũng vậy khi máy cầm ngang (có phối cảnh)`, () => {
      const { best } = analyzeFrame(litCorridorBesideDimWall(), { shot, horizonY: horizonYFromElevation(0) })
      expect(overlapWithDim(best.rect.x, best.rect.w)).toBeLessThan(0.25)
    })
  }

  test("khối tối rộng bằng cả khung thì độ tin cậy thấp hơn cảnh sáng phẳng", () => {
    const dim = analyzeFrame(makeFrame(() => DIM, 5, 2)).best.confidence
    const lit = analyzeFrame(makeFrame(() => LIT, 5, 2)).best.confidence
    expect(dim).toBeLessThan(lit)
  })

  test("nền tối vừa (xanh thẫm, độ sáng ~100) không bị phạt như nền gần đen", () => {
    const mid = analyzeFrame(makeFrame(() => 100, 5, 2))
    expect(mid.partsOf(mid.best.rect).dark).toBe(0)
  })
})
