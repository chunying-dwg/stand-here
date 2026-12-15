import { describe, expect, test } from "bun:test"
import type { Frame } from "../engine"
import { ACTIVE_INTERVAL_MS, IDLE_INTERVAL_MS, IDLE_SUBJECT_MAX_AGE_MS, meanAbsDiff, Pacing, STILL_DIFF, STILL_FRAMES_BEFORE_IDLE } from "./pacing"

const W = 4
const H = 3
const frame = (value: number, width = W, height = H): Frame => ({ width, height, luma: new Uint8Array(width * height).fill(value) })
/** Khung giống `base` nhưng một số ô lệch `delta`. */
function shifted(base: Frame, delta: number, cells: number): Frame {
  const luma = Uint8Array.from(base.luma)
  for (let i = 0; i < cells; i++) luma[i] = (luma[i] as number) + delta
  return { width: base.width, height: base.height, luma }
}

describe("meanAbsDiff", () => {
  test("hai khung giống hệt: 0", () => {
    expect(meanAbsDiff(frame(100), frame(100))).toBe(0)
  })

  test("là trung bình độ lệch TUYỆT ĐỐI (lệch lên và xuống không triệt tiêu nhau)", () => {
    const a = frame(100)
    const b = Uint8Array.from(a.luma)
    b[0] = 112 // +12
    b[1] = 88 // −12
    expect(meanAbsDiff(a, { ...a, luma: b })).toBeCloseTo(24 / (W * H), 10)
  })

  test("khác kích thước hoặc rỗng: coi như khác hẳn", () => {
    expect(meanAbsDiff(frame(1), frame(1, W + 1, H))).toBe(Number.POSITIVE_INFINITY)
    expect(meanAbsDiff(frame(1), frame(1, W, H + 1))).toBe(Number.POSITIVE_INFINITY)
    expect(meanAbsDiff(frame(1, 0, 0), frame(1, 0, 0))).toBe(Number.POSITIVE_INFINITY)
  })
})

describe("Pacing", () => {
  test("khung đầu tiên (chưa có khung trước) và các khung đổi liên tục: nhịp nhanh", () => {
    const p = new Pacing()
    expect(p.next(frame(10))).toBe(ACTIVE_INTERVAL_MS)
    expect(p.idle).toBe(false)
    for (let i = 1; i <= 10; i++) expect(p.next(frame(10 + i * 20))).toBe(ACTIVE_INTERVAL_MS)
    expect(p.idle).toBe(false)
  })

  test(`chỉ chậm lại sau ${STILL_FRAMES_BEFORE_IDLE} khung liên tiếp giống khung trước (khung đầu không tính là "giống")`, () => {
    const p = new Pacing()
    expect(p.next(frame(50))).toBe(ACTIVE_INTERVAL_MS) // khung đầu
    for (let i = 1; i < STILL_FRAMES_BEFORE_IDLE; i++) {
      expect(p.next(frame(50))).toBe(ACTIVE_INTERVAL_MS)
      expect(p.idle).toBe(false)
    }
    expect(p.next(frame(50))).toBe(IDLE_INTERVAL_MS)
    expect(p.idle).toBe(true)
    expect(p.next(frame(50))).toBe(IDLE_INTERVAL_MS) // và cứ thế
  })

  test("đứng yên rồi có thay đổi: về nhịp nhanh NGAY ở khung đó", () => {
    const p = new Pacing()
    for (let i = 0; i <= STILL_FRAMES_BEFORE_IDLE; i++) p.next(frame(50))
    expect(p.idle).toBe(true)
    expect(p.next(frame(90))).toBe(ACTIVE_INTERVAL_MS)
    expect(p.idle).toBe(false)
  })

  test("phải LIÊN TIẾP: một khung đổi giữa chừng làm đếm lại từ đầu", () => {
    const p = new Pacing()
    p.next(frame(50))
    p.next(frame(50))
    p.next(frame(50)) // 2 khung giống
    p.next(frame(120)) // đổi
    p.next(frame(120))
    p.next(frame(120)) // lại 2 khung giống: chưa đủ
    expect(p.idle).toBe(false)
    p.next(frame(120)) // 3 khung giống
    expect(p.idle).toBe(true)
  })

  test("ngưỡng: lệch đúng STILL_DIFF vẫn là giống, lệch hơn là khác", () => {
    const base = frame(100)
    // Lệch STILL_DIFF ở mọi ô (mean = STILL_DIFF): giống.
    const near = shifted(base, STILL_DIFF, W * H)
    const p = new Pacing()
    p.next(base)
    p.next(near)
    p.next(base)
    expect(p.next(near)).toBe(IDLE_INTERVAL_MS)
    // Lệch STILL_DIFF + 1 ở mọi ô: khác.
    const far = shifted(base, STILL_DIFF + 1, W * H)
    const q = new Pacing()
    q.next(base)
    q.next(far)
    q.next(base)
    expect(q.next(far)).toBe(ACTIVE_INTERVAL_MS)
  })

  test("một vùng nhỏ đổi (người bước vào góc khung) tính theo trung bình toàn khung", () => {
    // 12 ô, 1 ô lệch 24 → trung bình 2 = vẫn "giống"; 1 ô lệch 25 → 2,08 = khác.
    const base = frame(100)
    const small = shifted(base, 2 * W * H, 1)
    expect(meanAbsDiff(base, small)).toBeCloseTo(2, 10)
    const p = new Pacing()
    p.next(base)
    p.next(small)
    p.next(base)
    expect(p.next(small)).toBe(IDLE_INTERVAL_MS)
    const big = shifted(base, 2 * W * H + 1, 1)
    const q = new Pacing()
    q.next(base)
    q.next(big)
    q.next(base)
    expect(q.next(big)).toBe(ACTIVE_INTERVAL_MS)
  })

  test("đổi kích thước khung giữa chừng (đổi tỉ lệ): không tính là giống", () => {
    const p = new Pacing()
    for (let i = 0; i <= STILL_FRAMES_BEFORE_IDLE; i++) p.next(frame(50))
    expect(p.idle).toBe(true)
    expect(p.next(frame(50, W + 2, H + 2))).toBe(ACTIVE_INTERVAL_MS)
    expect(p.idle).toBe(false)
  })

  test("reset quên khung trước: lần sau lại bắt đầu từ nhịp nhanh dù khung giống hệt", () => {
    const p = new Pacing()
    for (let i = 0; i <= STILL_FRAMES_BEFORE_IDLE; i++) p.next(frame(50))
    expect(p.idle).toBe(true)
    p.reset()
    expect(p.idle).toBe(false)
    expect(p.next(frame(50))).toBe(ACTIVE_INTERVAL_MS)
  })

  test("sau reset khung đầu tiên là khung đầu tiên: phải đủ số khung giống NỮA, không tính khung giống hệt khung trước lúc reset", () => {
    const p = new Pacing()
    p.next(frame(50))
    p.reset()
    for (let i = 0; i < STILL_FRAMES_BEFORE_IDLE; i++) p.next(frame(50)) // khung đầu + (N−1) khung giống
    expect(p.idle).toBe(false)
    p.next(frame(50))
    expect(p.idle).toBe(true)
  })

  test("hằng số hợp lý với phần còn lại: chậm hơn nhanh, nhưng khung người nhận diện cũ vẫn còn dùng được qua hai lần chụp thưa", () => {
    expect(IDLE_INTERVAL_MS).toBeGreaterThan(ACTIVE_INTERVAL_MS)
    // nhận diện cách nhau ≥ 1200 ms (mặc định của SubjectTracker) nên khi chụp thưa nó rơi vào mỗi 2 lần chụp; khung cũ phải sống lâu hơn khoảng đó.
    expect(IDLE_SUBJECT_MAX_AGE_MS).toBeGreaterThan(2 * IDLE_INTERVAL_MS)
  })
})
