import { describe, expect, test } from "bun:test"
import { memoizeLoader } from "./memoize-loader"

describe("memoizeLoader", () => {
  test("nhiều lần gọi (kể cả khi lần nạp còn đang chạy) chỉ nạp một lần và nhận cùng kết quả", async () => {
    let calls = 0
    const load = memoizeLoader(async () => {
      calls += 1
      return { id: calls }
    })
    const [a, b] = await Promise.all([load(), load()])
    const c = await load()
    expect(calls).toBe(1)
    expect(a).toBe(b)
    expect(c).toBe(a)
  })

  test("nạp hỏng thì lần gọi sau thử lại thật, và không giữ lỗi cũ", async () => {
    let calls = 0
    const load = memoizeLoader(async () => {
      calls += 1
      if (calls === 1) throw new Error("hỏng lần đầu")
      return "xong"
    })
    await expect(load()).rejects.toThrow("hỏng lần đầu")
    expect(await load()).toBe("xong")
    expect(calls).toBe(2)
  })

  test("hàm nạp ném đồng bộ cũng thành lời từ chối, không ném ra ngoài", async () => {
    const load = memoizeLoader<string>(() => {
      throw new Error("ném đồng bộ")
    })
    await expect(load()).rejects.toThrow("ném đồng bộ")
  })

  test("nhiều người cùng chờ một lần nạp hỏng đều nhận lỗi đó", async () => {
    const load = memoizeLoader<string>(async () => {
      throw new Error("hỏng")
    })
    const results = await Promise.allSettled([load(), load()])
    expect(results.map((r) => r.status)).toEqual(["rejected", "rejected"])
  })
})
