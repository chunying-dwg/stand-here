import { describe, expect, test } from "bun:test"
import { horizonYFromElevation } from "../engine"
import { effectiveHorizonY, HORIZON_RESET, horizonShifted, PERSPECTIVE_ZOOM_LIMIT } from "./horizon"

const level = { elevationDeg: 0, rollDeg: 0 }
const up = { elevationDeg: 20, rollDeg: 0 }

describe("effectiveHorizonY", () => {
  test("không zoom: đúng chân trời suy từ góc máy", () => {
    expect(effectiveHorizonY(up, 0)).toBe(horizonYFromElevation(20))
    expect(effectiveHorizonY(level, 0)).toBeCloseTo(0.5, 10)
  })

  test("zoom nhẹ trong giới hạn vẫn dùng góc máy; vượt giới hạn thì không khóa phối cảnh", () => {
    expect(effectiveHorizonY(up, PERSPECTIVE_ZOOM_LIMIT)).toBe(horizonYFromElevation(20))
    expect(effectiveHorizonY(up, PERSPECTIVE_ZOOM_LIMIT + 0.01)).toBeNull()
    expect(effectiveHorizonY(up, 1)).toBeNull()
  })

  test("không có cảm biến: luôn null, dù zoom bao nhiêu", () => {
    expect(effectiveHorizonY(null, 0)).toBeNull()
    expect(effectiveHorizonY(null, 0.8)).toBeNull()
  })

  test("zoom không hợp lệ (NaN) cũng không khóa phối cảnh (không đoán)", () => {
    expect(effectiveHorizonY(up, Number.NaN)).toBeNull()
  })

  test("góc nhìn dọc hẹp hơn (vùng bị cắt, màn hình ngang) thì cùng cú ngẩng làm chân trời dịch NHIỀU hơn; nhìn ngang thì vẫn ở giữa", () => {
    const wide = effectiveHorizonY(up, 0, 65) as number
    const narrow = effectiveHorizonY(up, 0, 33) as number
    expect(narrow - 0.5).toBeGreaterThan(wide - 0.5)
    expect(narrow).toBe(horizonYFromElevation(20, 33))
    expect(effectiveHorizonY(level, 0, 33)).toBeCloseTo(0.5, 10)
    // Không truyền thì vẫn là 65° như trước.
    expect(effectiveHorizonY(up, 0)).toBe(wide)
  })

  test("vẫn tôn trọng giới hạn zoom và việc thiếu cảm biến khi có truyền góc nhìn", () => {
    expect(effectiveHorizonY(up, 1, 33)).toBeNull()
    expect(effectiveHorizonY(null, 0, 33)).toBeNull()
  })
})

describe("horizonShifted", () => {
  test("hai lần đều không có chân trời: không đổi gì", () => {
    expect(horizonShifted(null, null)).toBe(false)
  })

  test("dịch nhỏ thì giữ khung, dịch quá HORIZON_RESET thì bỏ", () => {
    expect(horizonShifted(0.5, 0.5 + HORIZON_RESET * 0.9)).toBe(false)
    expect(horizonShifted(0.5, 0.5 + HORIZON_RESET + 0.01)).toBe(true)
    expect(horizonShifted(0.5, 0.5 - HORIZON_RESET - 0.01)).toBe(true)
  })

  test("đổi chế độ (khóa phối cảnh ↔ không khóa) thì bỏ khung cũ", () => {
    expect(horizonShifted(0.5, null)).toBe(true)
    expect(horizonShifted(null, 0.5)).toBe(true)
  })
})
