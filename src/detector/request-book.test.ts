import { describe, expect, test } from "bun:test"
import type { PersonBox } from "./protocol"
import { RequestBook, type Schedule } from "./request-book"

/** Đồng hồ giả: `advance` chạy các hẹn đã tới hạn theo thứ tự thời gian; `cancelled` đếm số hẹn bị hủy. */
function fakeClock() {
  let now = 0
  let seq = 0
  const timers = new Map<number, { at: number; fn: () => void }>()
  const clock = {
    cancelled: 0,
    get pendingTimers() {
      return timers.size
    },
    schedule: ((ms, fn) => {
      const id = seq++
      timers.set(id, { at: now + ms, fn })
      return () => {
        if (timers.delete(id)) clock.cancelled++
      }
    }) satisfies Schedule,
    advance(ms: number) {
      const target = now + ms
      for (;;) {
        let next: [number, { at: number; fn: () => void }] | null = null
        for (const entry of timers)
          if (entry[1].at <= target && (next === null || entry[1].at < next[1].at)) next = entry
        if (next === null) break
        timers.delete(next[0])
        now = next[1].at
        next[1].fn()
      }
      now = target
    },
  }
  return clock
}

const PERSON: PersonBox = { box: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 }, score: 0.9 }
const TIMEOUT = 8000
const STUCK = 20000

function setup() {
  const clock = fakeClock()
  let stuck = 0
  const book = new RequestBook({
    timeoutMs: TIMEOUT,
    stuckAfterMs: STUCK,
    onStuck: () => stuck++,
    schedule: clock.schedule,
  })
  return { clock, book, stuckCount: () => stuck }
}

/** Gắn bắt lỗi ngay để một lời từ chối không bị coi là "chưa xử lý" trong lúc test đang chạy tiếp. */
const settle = <T>(promise: Promise<T>) =>
  promise.then(
    (value) => ({ ok: true as const, value }),
    (error: Error) => ({ ok: false as const, message: error.message })
  )

describe("RequestBook: đường thường", () => {
  test("trả lời kịp: promise nhận kết quả, đồng hồ quá hạn bị hủy, không bận", async () => {
    const { clock, book } = setup()
    const { id, promise } = book.start()
    const done = settle(promise)
    expect(book.inFlight).toBe(1)
    book.resolve(id, [PERSON])
    expect(await done).toEqual({ ok: true, value: [PERSON] })
    expect(book.inFlight).toBe(0)
    expect(book.busy).toBe(false)
    expect(clock.pendingTimers).toBe(0)
    clock.advance(TIMEOUT * 10) // không còn gì để nổ
  })

  test("mỗi yêu cầu có id riêng", () => {
    const { book } = setup()
    const a = book.start()
    const b = book.start()
    a.promise.catch(() => undefined)
    b.promise.catch(() => undefined)
    expect(a.id).not.toBe(b.id)
    book.rejectAll("dọn")
  })

  test("trang báo lỗi cho một yêu cầu: chỉ yêu cầu đó bị từ chối, kèm lý do", async () => {
    const { book } = setup()
    const a = book.start()
    const b = book.start()
    const doneA = settle(a.promise)
    const doneB = settle(b.promise)
    book.reject(a.id, "hỏng ảnh")
    book.resolve(b.id, [])
    expect(await doneA).toEqual({ ok: false, message: "hỏng ảnh" })
    expect(await doneB).toEqual({ ok: true, value: [] })
  })
})

describe("RequestBook: quá hạn và trang bận", () => {
  test("quá hạn: từ chối với lý do 'quá hạn' và đánh dấu trang bận", async () => {
    const { clock, book } = setup()
    const { promise } = book.start()
    const done = settle(promise)
    clock.advance(TIMEOUT - 1)
    expect(book.busy).toBe(false)
    clock.advance(1)
    expect(await done).toEqual({ ok: false, message: "Nhận diện quá hạn" })
    expect(book.busy).toBe(true)
    expect(book.inFlight).toBe(0)
  })

  test("nhãn tùy chọn đi vào thông báo quá hạn (bộ ước lượng độ sâu dùng chung sổ này); kiểu kết quả là tham số", async () => {
    const clock = fakeClock()
    const book = new RequestBook<number>({ timeoutMs: TIMEOUT, stuckAfterMs: STUCK, onStuck: () => undefined, schedule: clock.schedule, label: "Ước lượng độ sâu" })
    const { id, promise } = book.start()
    const done = promise.then(() => "ok", (error: Error) => error.message)
    clock.advance(TIMEOUT)
    expect(await done).toBe("Ước lượng độ sâu quá hạn")
    book.resolve(id, 5)
    const second = book.start()
    book.resolve(second.id, 42)
    expect(await second.promise).toBe(42)
  })

  test("trang trả lời muộn: kết quả bị bỏ nhưng trang hết bận, đồng hồ 'treo' bị hủy và không bao giờ báo treo", async () => {
    const { clock, book, stuckCount } = setup()
    const { id, promise } = book.start()
    const done = settle(promise)
    clock.advance(TIMEOUT)
    await done
    clock.advance(STUCK - 1)
    expect(book.busy).toBe(true)
    book.resolve(id, [PERSON]) // trả muộn
    expect(book.busy).toBe(false)
    clock.advance(STUCK * 10)
    expect(stuckCount()).toBe(0)
    expect(clock.pendingTimers).toBe(0)
  })

  test("trang báo lỗi muộn cho yêu cầu đã quá hạn cũng làm trang hết bận", async () => {
    const { clock, book } = setup()
    const { id, promise } = book.start()
    const done = settle(promise)
    clock.advance(TIMEOUT)
    await done
    book.reject(id, "lỗi muộn")
    expect(book.busy).toBe(false)
  })

  test("trang không bao giờ trả lời: sau STUCK báo treo đúng một lần và trang không còn bị tính bận", async () => {
    const { clock, book, stuckCount } = setup()
    const { promise } = book.start()
    const done = settle(promise)
    clock.advance(TIMEOUT)
    await done
    clock.advance(STUCK - 1)
    expect(stuckCount()).toBe(0)
    clock.advance(1)
    expect(stuckCount()).toBe(1)
    expect(book.busy).toBe(false)
    clock.advance(STUCK * 10)
    expect(stuckCount()).toBe(1)
  })

  test("kết quả của một yêu cầu không nhầm sang yêu cầu khác khi cái đầu đã quá hạn", async () => {
    const { clock, book } = setup()
    const first = book.start()
    const doneFirst = settle(first.promise)
    clock.advance(TIMEOUT)
    await doneFirst
    const second = book.start()
    const doneSecond = settle(second.promise)
    book.resolve(first.id, [PERSON]) // muộn: chỉ giải phóng, không giao cho yêu cầu thứ hai
    expect(book.busy).toBe(false)
    expect(book.inFlight).toBe(1)
    book.resolve(second.id, [])
    expect(await doneSecond).toEqual({ ok: true, value: [] })
  })
})

describe("RequestBook: hủy hàng loạt", () => {
  test("rejectAll từ chối mọi yêu cầu đang chờ với lý do đưa vào, và hủy mọi đồng hồ", async () => {
    const { clock, book } = setup()
    const a = settle(book.start().promise)
    const b = settle(book.start().promise)
    book.rejectAll("Bộ nhận diện đã tắt")
    expect(await a).toEqual({ ok: false, message: "Bộ nhận diện đã tắt" })
    expect(await b).toEqual({ ok: false, message: "Bộ nhận diện đã tắt" })
    expect(book.inFlight).toBe(0)
    expect(clock.pendingTimers).toBe(0)
  })

  test("rejectAll cũng quên các yêu cầu bỏ dở của trang cũ: hết bận, không báo treo về sau", async () => {
    const { clock, book, stuckCount } = setup()
    const { promise } = book.start()
    const done = settle(promise)
    clock.advance(TIMEOUT)
    await done
    expect(book.busy).toBe(true)
    book.rejectAll("dựng lại WebView")
    expect(book.busy).toBe(false)
    clock.advance(STUCK * 10)
    expect(stuckCount()).toBe(0)
    expect(clock.pendingTimers).toBe(0)
  })

  test("sau rejectAll, trả lời muộn từ trang cũ bị bỏ êm, không ném lỗi", () => {
    const { book } = setup()
    const { id, promise } = book.start()
    promise.catch(() => undefined)
    book.rejectAll("dọn")
    expect(() => book.resolve(id, [PERSON])).not.toThrow()
    expect(() => book.reject(id, "x")).not.toThrow()
  })

  test("hàng đợi của trang có trần: trang treo 60 giây thì chỉ gửi lại sau khi bị coi là treo, không dồn mỗi 1,2 giây", async () => {
    const { clock, book } = setup()
    const first = settle(book.start().promise)
    clock.advance(TIMEOUT) // yêu cầu đầu quá hạn lúc 8 s; trang không bao giờ trả lời
    await first
    // Mô phỏng vòng lặp thật: mỗi 1,2 giây chỉ gửi khi không có yêu cầu nào đang chờ (SubjectTracker) và trang không bận (`isReady`).
    let sent = 0
    for (let t = 0; t < 60000; t += 1200) {
      clock.advance(1200)
      if (book.inFlight > 0 || book.busy) continue
      sent++
      book.start().promise.catch(() => undefined)
    }
    // Bận tới 8 s + 20 s = 28 s; lúc 28,4 s gửi lại (lần 2, quá hạn lúc 36,4 s, lại bận tới 56,4 s); lúc 57,2 s gửi tiếp (lần 3 tính cả yêu cầu đầu) ... trong 60 s chỉ có 2 yêu cầu mới.
    // Không chặn bằng `busy` thì mỗi yêu cầu quá hạn lại được thay bằng một yêu cầu mới: 8 yêu cầu (đã đo) trong cùng thời gian.
    expect(sent).toBe(2)
  })
})
