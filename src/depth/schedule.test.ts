import { describe, expect, test } from "bun:test"
import { DEFAULT_DEPTH_SCHEDULE, DepthScheduler, RETRY_BASE_MS, RETRY_MAX_MS, retryDelayMs } from "./schedule"

const { minGapMs, maxAgeMs, failBackoffMs } = DEFAULT_DEPTH_SCHEDULE

describe("DepthScheduler", () => {
  test("chưa có kết quả nào: chạy ngay, dù cảnh có dịch hay không", () => {
    const s = new DepthScheduler()
    expect(s.shouldEstimate(0, false)).toBe(true)
    expect(s.shouldEstimate(0, true)).toBe(true)
  })

  test("đang chạy một lần thì không chạy thêm (không dồn yêu cầu)", () => {
    const s = new DepthScheduler()
    s.begin(0)
    expect(s.shouldEstimate(1, true)).toBe(false)
    expect(s.shouldEstimate(maxAgeMs * 10, true)).toBe(false)
  })

  test("xong rồi, cảnh đứng yên: nghỉ tới khi kết quả quá tuổi tối đa", () => {
    const s = new DepthScheduler()
    s.finish(s.begin(0), 1000)
    expect(s.shouldEstimate(1000 + maxAgeMs - 1, false)).toBe(false)
    expect(s.shouldEstimate(1000 + maxAgeMs, false)).toBe(true)
  })

  test("cảnh đã dịch (refresh): chạy lại, nhưng không sớm hơn khoảng cách tối thiểu kể từ LẦN BẮT ĐẦU trước", () => {
    const s = new DepthScheduler()
    s.finish(s.begin(0), 800)
    expect(s.shouldEstimate(minGapMs - 1, true)).toBe(false)
    expect(s.shouldEstimate(minGapMs, true)).toBe(true)
  })

  test("refresh = false không kích hoạt trước tuổi tối đa dù đã qua khoảng cách tối thiểu", () => {
    const s = new DepthScheduler()
    s.finish(s.begin(0), 800)
    expect(s.shouldEstimate(minGapMs * 2, false)).toBe(false)
  })

  test("lỗi: nghỉ theo khoảng lùi rồi mới thử lại, kể cả khi chưa từng có kết quả", () => {
    const s = new DepthScheduler()
    s.fail(s.begin(0), 100)
    expect(s.shouldEstimate(100 + failBackoffMs - 1, true)).toBe(false)
    expect(s.shouldEstimate(100 + failBackoffMs, true)).toBe(true)
  })

  test("lỗi không xóa kết quả cũ: tuổi tối đa vẫn tính từ lần thành công trước", () => {
    const s = new DepthScheduler()
    s.finish(s.begin(0), 500)
    s.fail(s.begin(3000), 3100)
    expect(s.shouldEstimate(3100 + failBackoffMs, false)).toBe(false)
    expect(s.shouldEstimate(500 + maxAgeMs, false)).toBe(true)
  })

  test("reset (đổi tỉ lệ khung hình): vé cũ bị từ chối khi xong, lỗi của vé cũ không bắt nghỉ, và chạy lại ngay", () => {
    const s = new DepthScheduler()
    const old = s.begin(0)
    s.reset()
    expect(s.shouldEstimate(1, false)).toBe(true)
    expect(s.finish(old, 2)).toBe(false)
    const old2 = s.begin(3)
    s.reset()
    s.fail(old2, 4)
    expect(s.shouldEstimate(5, false)).toBe(true)
  })

  test("reset sau khi ĐÃ có kết quả: coi như chưa từng có, chạy lại ngay dù cảnh đứng yên và chưa tới tuổi tối đa", () => {
    const s = new DepthScheduler()
    s.finish(s.begin(0), 100)
    expect(s.shouldEstimate(200, false)).toBe(false)
    s.reset()
    expect(s.shouldEstimate(200, false)).toBe(true)
  })

  test("vé cũ xong muộn không giải phóng nhầm yêu cầu mới đang chạy", () => {
    const s = new DepthScheduler()
    const old = s.begin(0)
    s.reset()
    const fresh = s.begin(10)
    expect(s.finish(old, 11)).toBe(false)
    expect(s.shouldEstimate(12, true)).toBe(false)
    expect(s.finish(fresh, 13)).toBe(true)
  })

  test("finish cho vé hiện tại trả true và cập nhật tuổi", () => {
    const s = new DepthScheduler()
    expect(s.finish(s.begin(0), 5000)).toBe(true)
    expect(s.shouldEstimate(5000 + maxAgeMs - 1, false)).toBe(false)
  })
})

describe("retryDelayMs", () => {
  test("lần đầu 30 s, gấp đôi mỗi lần thất bại liên tiếp, chặn ở mức trần", () => {
    expect(retryDelayMs(1)).toBe(RETRY_BASE_MS)
    expect(retryDelayMs(2)).toBe(RETRY_BASE_MS * 2)
    expect(retryDelayMs(3)).toBe(RETRY_BASE_MS * 4)
    expect(retryDelayMs(50)).toBe(RETRY_MAX_MS)
  })

  test("số lần không hợp lệ (0, âm, NaN, thập phân) không cho thời gian chờ vô lý", () => {
    expect(retryDelayMs(0)).toBe(RETRY_BASE_MS)
    expect(retryDelayMs(-3)).toBe(RETRY_BASE_MS)
    expect(retryDelayMs(Number.NaN)).toBe(RETRY_BASE_MS)
    expect(retryDelayMs(2.9)).toBe(RETRY_BASE_MS * 2)
  })
})
