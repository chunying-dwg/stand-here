import { describe, expect, test } from "bun:test"
import type { PersonBox } from "./protocol"
import { SubjectTracker } from "./subject-tracker"

const person = (x: number, y: number, w: number, h: number, score = 0.9): PersonBox => ({ box: { x, y, w, h }, score })
const options = { intervalMs: 1000, maxAgeMs: 2500 }

describe("SubjectTracker", () => {
  test("lúc đầu chưa có chủ thể và cho phép gửi ảnh ngay", () => {
    const t = new SubjectTracker(options)
    expect(t.current(0)).toBeNull()
    expect(t.shouldDetect(0)).toBe(true)
  })

  test("đang có một yêu cầu thì không gửi thêm; xong rồi vẫn phải chờ đủ khoảng cách kể từ lúc BẮT ĐẦU lần trước", () => {
    const t = new SubjectTracker(options)
    const ticket = t.begin(5000)
    expect(t.shouldDetect(9000)).toBe(false) // đang chạy
    t.finish(ticket, [])
    expect(t.shouldDetect(5500)).toBe(false) // chưa đủ 1000 ms
    expect(t.shouldDetect(6000)).toBe(true)
  })

  test("chủ thể là người lớn nhất; người khác không được lấy", () => {
    const t = new SubjectTracker(options)
    const ticket = t.begin(0)
    t.finish(ticket, [person(0.1, 0.1, 0.1, 0.2), person(0.4, 0.2, 0.4, 0.7), person(0.8, 0.5, 0.15, 0.3)])
    expect(t.current(100)).toEqual({ x: 0.4, y: 0.2, w: 0.4, h: 0.7 })
  })

  test("kết quả cũ hơn maxAge (tính từ lúc CHỤP ảnh, không phải lúc nhận kết quả) thì bị bỏ: người đã di chuyển", () => {
    const t = new SubjectTracker(options)
    const ticket = t.begin(1000)
    t.finish(ticket, [person(0.3, 0.2, 0.3, 0.6)])
    expect(t.current(3500)).not.toBeNull() // đúng 2500 ms
    expect(t.current(3501)).toBeNull()
  })

  test("current(now, maxAgeMs) dùng mức tuổi truyền vào thay cho mức mặc định (cảnh đứng yên thì chủ thể cũ dùng được lâu hơn)", () => {
    const t = new SubjectTracker(options)
    const ticket = t.begin(1000)
    t.finish(ticket, [person(0.3, 0.2, 0.3, 0.6)])
    expect(t.current(4000)).toBeNull() // mặc định 2500: đã quá
    expect(t.current(4000, 4000)).not.toBeNull() // cho phép 4000: còn dùng được
    expect(t.current(5000, 4000)).not.toBeNull() // đúng 4000
    expect(t.current(5001, 4000)).toBeNull()
    expect(t.current(1500, 100)).toBeNull() // truyền mức NGẮN hơn cũng được tôn trọng
  })

  test("lần nhận diện sau không thấy ai thì chủ thể biến mất ngay (không giữ người đã đi khỏi khung)", () => {
    const t = new SubjectTracker(options)
    t.finish(t.begin(0), [person(0.3, 0.2, 0.3, 0.6)])
    expect(t.current(500)).not.toBeNull()
    t.finish(t.begin(1000), [])
    expect(t.current(1200)).toBeNull()
  })

  test("người quá nhỏ hoặc điểm thấp không thành chủ thể", () => {
    const t = new SubjectTracker(options)
    t.finish(t.begin(0), [person(0.1, 0.1, 0.05, 0.1), person(0.5, 0.2, 0.4, 0.7, 0.2)])
    expect(t.current(10)).toBeNull()
  })

  test("lỗi (fail) giữ nguyên chủ thể cũ cho tới khi hết hạn và giải phóng yêu cầu đang chạy", () => {
    const t = new SubjectTracker(options)
    t.finish(t.begin(0), [person(0.3, 0.2, 0.3, 0.6)])
    const ticket = t.begin(1000)
    t.fail(ticket)
    expect(t.current(1500)).not.toBeNull()
    expect(t.shouldDetect(2000)).toBe(true)
  })

  test("reset (đổi tỉ lệ khung): bỏ chủ thể, và kết quả của yêu cầu gửi TRƯỚC reset không được nhận (sai hệ tọa độ)", () => {
    const t = new SubjectTracker(options)
    const old = t.begin(0)
    t.reset()
    t.finish(old, [person(0.3, 0.2, 0.3, 0.6)])
    expect(t.current(100)).toBeNull()
    expect(t.shouldDetect(100)).toBe(true) // reset cho phép gửi ngay
    const fresh = t.begin(100)
    t.finish(fresh, [person(0.1, 0.1, 0.4, 0.8)])
    expect(t.current(200)).toEqual({ x: 0.1, y: 0.1, w: 0.4, h: 0.8 })
  })

  test("yêu cầu cũ xong muộn không giải phóng yêu cầu mới đang chạy", () => {
    const t = new SubjectTracker(options)
    const old = t.begin(0)
    t.reset()
    const fresh = t.begin(10)
    t.finish(old, [])
    expect(t.shouldDetect(5000)).toBe(false) // yêu cầu mới vẫn đang chạy
    t.finish(fresh, [])
    expect(t.shouldDetect(5000)).toBe(true)
  })
})
