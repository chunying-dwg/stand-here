import { describe, expect, test } from "bun:test"
import { decodeGrid, estimateCall, MAX_GRID_SIDE, parsePageMessage } from "./protocol"

const b64 = (bytes: number[]) => Buffer.from(bytes).toString("base64")
const depth = (over: Record<string, unknown> = {}) => JSON.stringify({ type: "depth", id: 3, ms: 1200, width: 2, height: 2, data: b64([0, 85, 170, 255]), ...over })

describe("parsePageMessage (độ sâu)", () => {
  test("ready", () => {
    expect(parsePageMessage('{"type":"ready","ms":7728}')).toEqual({ type: "ready", ms: 7728 })
    expect(parsePageMessage('{"type":"ready","ms":"x"}')).toBeNull()
  })

  test("depth hợp lệ: giải mã lưới về 0..1", () => {
    const message = parsePageMessage(depth())
    expect(message?.type).toBe("depth")
    if (message?.type !== "depth") return
    expect(message.id).toBe(3)
    expect(message.grid.width).toBe(2)
    expect(message.grid.height).toBe(2)
    expect(Array.from(message.grid.closeness).map((v) => Number(v.toFixed(4)))).toEqual([0, 0.3333, 0.6667, 1])
  })

  test("depth sai: độ dài dữ liệu không khớp cỡ lưới, base64 hỏng, cỡ lưới ngoài 1..512, không nguyên, thiếu trường", () => {
    expect(parsePageMessage(depth({ data: b64([0, 1, 2]) }))).toBeNull()
    expect(parsePageMessage(depth({ data: b64([0, 1, 2, 3, 4]) }))).toBeNull()
    expect(parsePageMessage(depth({ data: "***" }))).toBeNull()
    expect(parsePageMessage(depth({ width: 0 }))).toBeNull()
    expect(parsePageMessage(depth({ height: MAX_GRID_SIDE + 1 }))).toBeNull()
    expect(parsePageMessage(depth({ width: 1.5 }))).toBeNull()
    expect(parsePageMessage(depth({ id: "3" }))).toBeNull()
    expect(parsePageMessage(depth({ ms: Number.NaN }))).toBeNull()
    expect(parsePageMessage(depth({ data: 5 }))).toBeNull()
  })

  test("error: id null là lỗi của cả trang; retry mặc định true, chỉ false khi trang nói rõ false", () => {
    expect(parsePageMessage('{"type":"error","id":null,"message":"mạng"}')).toEqual({ type: "error", id: null, message: "mạng", retry: true })
    expect(parsePageMessage('{"type":"error","id":4,"message":"x"}')).toEqual({ type: "error", id: 4, message: "x", retry: true })
    expect(parsePageMessage('{"type":"error","id":null,"message":"hash","retry":false}')).toEqual({ type: "error", id: null, message: "hash", retry: false })
    expect(parsePageMessage('{"type":"error","id":null,"message":"x","retry":"no"}')).toEqual({ type: "error", id: null, message: "x", retry: true })
  })

  test("error sai dạng: thiếu message, id lạ", () => {
    expect(parsePageMessage('{"type":"error","id":null}')).toBeNull()
    expect(parsePageMessage('{"type":"error","id":"a","message":"x"}')).toBeNull()
  })

  test("không phải JSON, không phải đối tượng, loại lạ", () => {
    for (const raw of ["", "xyz", "[]", "5", "null", '{"type":"result","id":1}', '{"id":1}']) expect(parsePageMessage(raw)).toBeNull()
  })
})

describe("decodeGrid", () => {
  test("0 → 0, 255 → 1 và đúng cỡ", () => {
    const grid = decodeGrid(3, 1, b64([0, 51, 255]))
    expect(grid?.width).toBe(3)
    expect(Array.from(grid?.closeness ?? [])).toEqual([0, 0.2, 1].map((v) => Math.fround(v)))
  })

  test("sai độ dài hoặc base64 hỏng thì null", () => {
    expect(decodeGrid(2, 2, b64([1, 2, 3]))).toBeNull()
    expect(decodeGrid(2, 2, "!!!")).toBeNull()
  })
})

describe("estimateCall", () => {
  test("gọi window.standHere.estimate với id, ảnh dưới dạng chuỗi JSON và cỡ lưới", () => {
    expect(estimateCall(7, "AAAA", 96, 128)).toBe('window.standHere.estimate(7,"AAAA",96,128);true;')
  })

  test("ảnh được thoát đúng: dấu nháy kép và xuống dòng không phá chuỗi", () => {
    const call = estimateCall(1, 'a"b\nc', 4, 4)
    expect(call).toContain(JSON.stringify('a"b\nc'))
    expect(() => new Function(call.replace("window.standHere.estimate", "(()=>{})"))).not.toThrow()
  })

  test("id hoặc cỡ lưới không hợp lệ thì ném lỗi (không sinh mã lạ)", () => {
    expect(() => estimateCall(-1, "x", 4, 4)).toThrow()
    expect(() => estimateCall(1.5, "x", 4, 4)).toThrow()
    expect(() => estimateCall(1, "x", 0, 4)).toThrow()
    expect(() => estimateCall(1, "x", 4, MAX_GRID_SIDE + 1)).toThrow()
    expect(() => estimateCall(1, "x", Number.NaN, 4)).toThrow()
  })
})
