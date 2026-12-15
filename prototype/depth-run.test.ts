import { describe, expect, test } from "bun:test"
import { boxDownsample, fromHalfBits, inputHeight, toHalfBits } from "./depth-run"

describe("half float", () => {
  test("khứ hồi các giá trị thường gặp", () => {
    for (const v of [0, 1, -1, 0.5, 2, 0.333251953125, 65504, -0.0625, 1024]) {
      expect(fromHalfBits(toHalfBits(v))).toBeCloseTo(v, v > 100 ? 0 : 3)
    }
  })
  test("giá trị quá lớn thành vô cực, giá trị quá nhỏ về 0", () => {
    expect(fromHalfBits(toHalfBits(1e6))).toBe(Number.POSITIVE_INFINITY)
    expect(fromHalfBits(toHalfBits(1e-9))).toBe(0)
  })
  test("khớp mẫu bit đã biết", () => {
    expect(toHalfBits(1)).toBe(0x3c00)
    expect(toHalfBits(-2)).toBe(0xc000)
    expect(toHalfBits(0.5)).toBe(0x3800)
  })
})

describe("boxDownsample", () => {
  test("giữ nguyên khi cùng kích thước", () => {
    const a = Float32Array.from([1, 2, 3, 4])
    expect([...boxDownsample(a, 2, 2, 2, 2)]).toEqual([1, 2, 3, 4])
  })
  test("trung bình ô 2×2 về 1×1", () => {
    expect(boxDownsample(Float32Array.from([1, 2, 3, 4]), 2, 2, 1, 1)[0]).toBeCloseTo(2.5)
  })
  test("phóng to lặp lại giá trị gần nhất, không ra NaN", () => {
    const out = boxDownsample(Float32Array.from([0, 1]), 2, 1, 4, 1)
    expect([...out].every(Number.isFinite)).toBe(true)
  })
})

describe("inputHeight", () => {
  test("bội của 14 và gần tỉ lệ 4:3", () => {
    for (const w of [140, 196, 252, 364, 518]) {
      const h = inputHeight(w)
      expect(h % 14).toBe(0)
      expect(Math.abs(h / w - 4 / 3)).toBeLessThan(0.07)
    }
  })
})
