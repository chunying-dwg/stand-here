import { describe, expect, test } from "bun:test"
import { SHOT_PRESETS, SHOT_STYLES } from "./shots"

// Yêu cầu của khách (2026-12-15): khung chứa TOÀN BỘ người, không dư (cả bề ngang lẫn chiều cao). Các số dưới đây là số đo thật chứ không phải ý thích:
// tỉ lệ rộng/cao của người đứng nguyên thân, đường bao sát lấy từ mặt nạ của 15 người trong ảnh công khai (prototype/review/work/gt.json): trung vị 0,37, p25 0,32, p75 0,43.
describe("kiểu khung bám sát người, không chừa khoảng thở", () => {
  test("Toàn thân: khung không rộng hơn người thường (≤ 0,40, trước đây 0,42 ngang mức p75) mà vẫn chứa người trung vị (≥ 0,37)", () => {
    expect(SHOT_PRESETS.full.subjectAspect).toBeLessThanOrEqual(0.4)
    expect(SHOT_PRESETS.full.subjectAspect).toBeGreaterThanOrEqual(0.37)
  })

  test("Nửa người: 'nửa' là phần trên của người, tới hông (≤ 0,5 chiều cao); trước đây 0,55 là tới đùi", () => {
    expect(SHOT_PRESETS.half.fraction).toBeLessThanOrEqual(0.5)
    expect(SHOT_PRESETS.half.fraction).toBeGreaterThan(SHOT_PRESETS.portrait.fraction)
  })

  test("bề ngang tuyệt đối của người trong khung (rộng/cao khung × phần thân hiện ra) không vượt 0,38 chiều cao người ở bất kỳ kiểu nào", () => {
    // Người đứng nguyên thân đo được rộng 0,37 chiều cao ở mức trung vị; vai + tay buông khoảng 0,30. Quá 0,38 là chừa khoảng thở.
    for (const shot of SHOT_STYLES) {
      const preset = SHOT_PRESETS[shot]
      expect(preset.subjectAspect * preset.fraction).toBeLessThanOrEqual(0.38 + 1e-9)
    }
  })

  test("không kiểu nào rộng hơn cao quá mức của một cái đầu và vai: tỉ lệ chân dung ≤ 1", () => {
    expect(SHOT_PRESETS.portrait.subjectAspect).toBeLessThanOrEqual(1)
  })
})
