import { describe, expect, test } from "bun:test"
import { backgroundArea, fitInside } from "./background-layout"

const NO_INSETS = { top: 0, bottom: 0, left: 0, right: 0 }

describe("fitInside", () => {
  const area = { left: 10, top: 100, width: 400, height: 600 }

  test("ảnh ngang trong khoảng đứng: vừa chiều rộng, thừa trên dưới, đặt giữa", () => {
    const box = fitInside(area, 2) // 2:1
    expect(box.width).toBe(400)
    expect(box.height).toBe(200)
    expect(box.left).toBe(10)
    expect(box.top).toBe(100 + (600 - 200) / 2)
  })

  test("ảnh đứng hẹp: vừa chiều cao, thừa hai bên, đặt giữa", () => {
    const box = fitInside(area, 0.5) // 1:2
    expect(box.height).toBe(600)
    expect(box.width).toBe(300)
    expect(box.left).toBe(10 + (400 - 300) / 2)
    expect(box.top).toBe(100)
  })

  test("cùng tỉ lệ với khoảng trống thì phủ kín nó", () => {
    expect(fitInside(area, 400 / 600)).toEqual(area)
  })

  test("không bao giờ vượt ra ngoài khoảng trống, mọi tỉ lệ", () => {
    for (const aspect of [0.2, 0.5, 400 / 600, 1, 1.5, 3, 5]) {
      const box = fitInside(area, aspect)
      expect(box.width / box.height).toBeCloseTo(aspect, 9)
      expect(box.left).toBeGreaterThanOrEqual(area.left - 1e-9)
      expect(box.top).toBeGreaterThanOrEqual(area.top - 1e-9)
      expect(box.left + box.width).toBeLessThanOrEqual(area.left + area.width + 1e-9)
      expect(box.top + box.height).toBeLessThanOrEqual(area.top + area.height + 1e-9)
    }
  })

  test("khoảng trống rỗng thì ra hộp rỗng, không âm không NaN", () => {
    expect(fitInside({ left: 0, top: 0, width: 0, height: 300 }, 1.5)).toEqual({
      left: 0,
      top: 0,
      width: 0,
      height: 0,
    })
    expect(fitInside({ left: 5, top: 7, width: 300, height: 0 }, 1.5)).toEqual({
      left: 5,
      top: 7,
      width: 0,
      height: 0,
    })
  })

  test("tỉ lệ không dương hoặc không hữu hạn là lỗi lập trình: ném", () => {
    for (const aspect of [0, -1, Number.NaN, Number.POSITIVE_INFINITY])
      expect(() => fitInside(area, aspect)).toThrow()
  })
})

describe("backgroundArea", () => {
  test("trừ vùng an toàn và phần chừa của nút trên / khối nút dưới", () => {
    const box = backgroundArea(
      { w: 390, h: 844 },
      { top: 47, bottom: 34, left: 0, right: 0 },
      50,
      220
    )
    expect(box).toEqual({ left: 0, top: 97, width: 390, height: 844 - 97 - 34 - 220 })
  })

  test("màn hình ngang có tai thỏ hai bên: bề ngang trừ cả hai", () => {
    const box = backgroundArea(
      { w: 844, h: 390 },
      { top: 0, bottom: 21, left: 47, right: 47 },
      50,
      100
    )
    expect(box.left).toBe(47)
    expect(box.width).toBe(844 - 94)
  })

  test("phần chừa lớn hơn cả màn hình thì cao 0, không âm", () => {
    const box = backgroundArea({ w: 300, h: 200 }, NO_INSETS, 150, 150)
    expect(box.height).toBe(0)
  })
})
