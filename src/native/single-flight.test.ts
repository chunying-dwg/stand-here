import { describe, expect, test } from "bun:test"
import { SingleFlight, withTimeout } from "./single-flight"

/** Một lời hứa mà test tự quyết định khi nào xong. */
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

describe("withTimeout", () => {
  test("xong trước hạn: trả kết quả", async () => {
    expect(await withTimeout(Promise.resolve(7), 1000, "quá hạn")).toBe(7)
  })

  test("quá hạn: từ chối với đúng lời nhắn", async () => {
    await expect(withTimeout(new Promise<number>(() => undefined), 10, "quá hạn rồi")).rejects.toThrow("quá hạn rồi")
  })

  test("công việc lỗi: chuyển nguyên lỗi", async () => {
    await expect(withTimeout(Promise.reject(new Error("hỏng")), 1000, "quá hạn")).rejects.toThrow("hỏng")
  })
})

describe("SingleFlight", () => {
  test("rảnh: chạy và trả kết quả, rồi lại rảnh", async () => {
    const flight = new SingleFlight(1000, "quá hạn", "bận")
    expect(await flight.run(async () => 5)).toBe(5)
    await tick()
    expect(flight.busy).toBe(false)
  })

  test("đang chạy: lần gọi thứ hai bị từ chối ngay và KHÔNG gọi công việc", async () => {
    const flight = new SingleFlight(1000, "quá hạn", "đang bận")
    const first = deferred<number>()
    const running = flight.run(() => first.promise)
    let called = false
    await expect(
      flight.run(async () => {
        called = true
        return 1
      })
    ).rejects.toThrow("đang bận")
    expect(called).toBe(false)
    first.resolve(3)
    expect(await running).toBe(3)
  })

  test("QUÁ HẠN vẫn còn bận tới khi lần chạy thật xong (không cho hai lần chạy chồng nhau)", async () => {
    const flight = new SingleFlight(10, "quá hạn", "bận")
    const slow = deferred<number>()
    await expect(flight.run(() => slow.promise)).rejects.toThrow("quá hạn")
    expect(flight.busy).toBe(true)
    await expect(flight.run(async () => 1)).rejects.toThrow("bận")
    slow.resolve(9)
    await tick()
    expect(flight.busy).toBe(false)
    expect(await flight.run(async () => 2)).toBe(2)
  })

  test("công việc lỗi: lỗi được chuyển đi và cờ bận được hạ", async () => {
    const flight = new SingleFlight(1000, "quá hạn", "bận")
    await expect(flight.run(async () => Promise.reject(new Error("hỏng rồi")))).rejects.toThrow("hỏng rồi")
    await tick()
    expect(flight.busy).toBe(false)
  })

  test("công việc ném lỗi ngay khi gọi (không phải lời hứa bị từ chối): vẫn hạ cờ bận", async () => {
    const flight = new SingleFlight(1000, "quá hạn", "bận")
    await expect(
      flight.run(() => {
        throw new Error("ném ngay")
      })
    ).rejects.toThrow("ném ngay")
    expect(flight.busy).toBe(false)
  })
})
