import { describe, expect, test } from "bun:test"
import { detectCall, largestPerson, type PageMessage, parsePageMessage, type PersonBox } from "./protocol"

const person = (x: number, y: number, w: number, h: number, score = 0.9): PersonBox => ({ box: { x, y, w, h }, score })

describe("parsePageMessage", () => {
  test("đọc đủ ba loại tin của trang", () => {
    expect(parsePageMessage(JSON.stringify({ type: "ready", ms: 812 }))).toEqual({ type: "ready", ms: 812 })
    const result: PageMessage = { type: "result", id: 3, ms: 140, people: [person(0.1, 0.2, 0.3, 0.4, 0.8)] }
    expect(parsePageMessage(JSON.stringify(result))).toEqual(result)
    expect(parsePageMessage(JSON.stringify({ type: "error", id: null, message: "hỏng" }))).toEqual({ type: "error", id: null, message: "hỏng" })
    expect(parsePageMessage(JSON.stringify({ type: "error", id: 7, message: "x" }))).toEqual({ type: "error", id: 7, message: "x" })
  })

  test("tin không đúng dạng thì trả null, không ném lỗi (WebView có thể gửi bất cứ gì)", () => {
    for (const raw of [
      "",
      "không phải JSON",
      "null",
      "42",
      "[]",
      JSON.stringify({ type: "lạ" }),
      JSON.stringify({ type: "ready" }),
      JSON.stringify({ type: "ready", ms: "nhanh" }),
      JSON.stringify({ type: "result", id: "1", ms: 1, people: [] }),
      JSON.stringify({ type: "result", id: 1, ms: 1 }),
      JSON.stringify({ type: "result", id: 1, ms: 1, people: [{ box: { x: 0, y: 0, w: 1 }, score: 1 }] }),
      JSON.stringify({ type: "result", id: 1, ms: 1, people: [{ box: { x: 0, y: 0, w: 1, h: 1 }, score: "cao" }] }),
      JSON.stringify({ type: "error", message: 5 }),
    ])
      expect(parsePageMessage(raw)).toBeNull()
  })

  test("số không hữu hạn hoặc khung ngoài 0..1 thì bị từ chối", () => {
    const bad = (people: unknown) => parsePageMessage(JSON.stringify({ type: "result", id: 1, ms: 1, people }))
    expect(bad([{ box: { x: -0.2, y: 0, w: 0.5, h: 0.5 }, score: 0.9 }])).toBeNull()
    expect(bad([{ box: { x: 0.6, y: 0, w: 0.6, h: 0.5 }, score: 0.9 }])).toBeNull()
    expect(bad([{ box: { x: 0, y: 0, w: 0, h: 0.5 }, score: 0.9 }])).toBeNull()
    expect(bad([{ box: { x: 0, y: 0, w: 0.5, h: 0.5 }, score: 1.5 }])).toBeNull()
    expect(parsePageMessage('{"type":"ready","ms":1e999}')).toBeNull()
  })
})

describe("largestPerson", () => {
  test("lấy người có khung lớn nhất", () => {
    const picked = largestPerson([person(0, 0, 0.1, 0.2), person(0.3, 0.1, 0.4, 0.8), person(0.7, 0.5, 0.2, 0.4)])
    expect(picked?.box).toEqual({ x: 0.3, y: 0.1, w: 0.4, h: 0.8 })
  })

  test("bỏ người điểm thấp hoặc quá nhỏ; không còn ai thì null", () => {
    expect(largestPerson([person(0, 0, 0.5, 0.9, 0.2)])).toBeNull()
    expect(largestPerson([person(0, 0, 0.05, 0.1)])).toBeNull()
    expect(largestPerson([])).toBeNull()
    const picked = largestPerson([person(0, 0, 0.5, 0.9, 0.2), person(0.5, 0.2, 0.2, 0.5, 0.7)])
    expect(picked?.box.x).toBe(0.5)
  })

  test("hòa diện tích thì giữ người đứng trước trong danh sách (kết quả xác định)", () => {
    const picked = largestPerson([person(0.1, 0.1, 0.3, 0.5), person(0.6, 0.1, 0.3, 0.5)])
    expect(picked?.box.x).toBe(0.1)
  })
})

describe("detectCall", () => {
  test("sinh đoạn JS gọi trang, dữ liệu ảnh nằm trong chuỗi JSON (không thoát ra thành mã)", () => {
    const call = detectCall(5, "QUJD/+==")
    expect(call).toBe('window.standHere.detect(5,"QUJD/+==");true;')
    // Cả khi dữ liệu có ký tự nguy hiểm thì vẫn chỉ là một chuỗi.
    const hostile = detectCall(1, '");alert(1);("')
    expect(hostile).toBe('window.standHere.detect(1,"\\");alert(1);(\\"");true;')
  })

  test("id không phải số nguyên không âm thì ném lỗi", () => {
    expect(() => detectCall(-1, "a")).toThrow()
    expect(() => detectCall(1.5, "a")).toThrow()
    expect(() => detectCall(Number.NaN, "a")).toThrow()
  })
})
