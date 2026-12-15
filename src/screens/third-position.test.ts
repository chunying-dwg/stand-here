import { describe, expect, test } from "bun:test"
import { leftThirdOffset } from "./third-position"

describe("leftThirdOffset", () => {
  test("tâm phần tử nằm đúng 1/6 bề ngang màn hình (giữa mép trái và đường lưới 1/3) ở nhiều cỡ màn hình", () => {
    for (const width of [320, 360, 390, 430, 768]) {
      const centerOnScreen = 16 + leftThirdOffset(width, 44, 16) + 22
      expect(centerOnScreen).toBeCloseTo(width / 6, 9)
    }
  })

  test("giá trị cụ thể ở màn 390: nút 44, đệm 16 → lệch 27", () => {
    expect(leftThirdOffset(390, 44, 16)).toBeCloseTo(27, 9)
  })

  test("phần tử lớn hơn thì lệch ít hơn đúng nửa chênh lệch cỡ; đệm lớn hơn thì lệch ít hơn đúng bằng chênh lệch đệm", () => {
    expect(leftThirdOffset(390, 54, 16)).toBeCloseTo(leftThirdOffset(390, 44, 16) - 5, 9)
    expect(leftThirdOffset(390, 44, 20)).toBeCloseTo(leftThirdOffset(390, 44, 16) - 4, 9)
  })

  test("màn hình quá hẹp: không đẩy ra ngoài vùng đệm (không âm)", () => {
    expect(leftThirdOffset(120, 44, 16)).toBe(0)
    expect(leftThirdOffset(228, 44, 16)).toBeCloseTo(0, 9) // đúng biên: 38 − 22 − 16 = 0
  })

  test("chưa đo được bề ngang (0, âm, NaN, vô cực): về 0", () => {
    for (const width of [0, -10, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(leftThirdOffset(width, 44, 16)).toBe(0)
    }
  })
})
