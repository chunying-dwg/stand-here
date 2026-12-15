import { describe, expect, test } from "bun:test"
import { rulerBottomOffset } from "./ruler-anchor"

describe("rulerBottomOffset", () => {
  test("cộng đệm dưới, chiều cao khối nút dưới và khe", () => {
    expect(rulerBottomOffset(54, 130, 12)).toBe(196)
  })

  test("khối nút dưới cao lên bao nhiêu (mở hàng bố cục) đáy thước cao lên đúng bấy nhiêu", () => {
    expect(rulerBottomOffset(54, 230, 12) - rulerBottomOffset(54, 130, 12)).toBe(100)
  })

  test("đệm dưới lớn hơn (tai thỏ / thanh điều hướng) thì đáy thước cao hơn đúng bấy nhiêu", () => {
    expect(rulerBottomOffset(74, 130, 12) - rulerBottomOffset(54, 130, 12)).toBe(20)
  })

  test("khe lớn hơn thì đáy thước cao hơn", () => {
    expect(rulerBottomOffset(54, 130, 20)).toBeGreaterThan(rulerBottomOffset(54, 130, 12))
  })

  test("chưa đo xong khối nút dưới (0) thì vẫn chừa đệm và khe", () => {
    expect(rulerBottomOffset(54, 0, 12)).toBe(66)
  })

  test("giá trị âm, NaN hoặc vô hạn tính là 0, không đẩy thước ra ngoài màn hình", () => {
    expect(rulerBottomOffset(-10, -5, -3)).toBe(0)
    expect(rulerBottomOffset(Number.NaN, 130, 12)).toBe(142)
    expect(rulerBottomOffset(54, Number.POSITIVE_INFINITY, 12)).toBe(66)
  })
})
