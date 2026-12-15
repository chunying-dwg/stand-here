import { describe, expect, test } from "bun:test"
import { decodeLabels, MAX_GRID_SIDE, parsePageMessage, segmentCall } from "./protocol"
import { NUM_CLASSES } from "./segment-math"

const b64 = (bytes: number[]) => Buffer.from(bytes).toString("base64")
const labels = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    type: "labels",
    id: 3,
    ms: 190,
    width: 2,
    height: 2,
    data: b64([0, 5, 22, 31]),
    ...over,
  })

describe("parsePageMessage (phân vùng)", () => {
  test("ready", () => {
    expect(parsePageMessage('{"type":"ready","ms":3700}')).toEqual({ type: "ready", ms: 3700 })
    expect(parsePageMessage('{"type":"ready","ms":"x"}')).toBeNull()
  })

  test("labels hợp lệ: giải mã đúng lưới nhãn (giữ nguyên chỉ số lớp)", () => {
    const message = parsePageMessage(labels())
    expect(message?.type).toBe("labels")
    if (message?.type !== "labels") return
    expect(message.id).toBe(3)
    expect(message.ms).toBe(190)
    expect(message.grid.width).toBe(2)
    expect(message.grid.height).toBe(2)
    expect(Array.from(message.grid.labels)).toEqual([0, 5, 22, 31])
  })

  test("labels sai: độ dài dữ liệu không khớp cỡ lưới, base64 hỏng, cỡ lưới ngoài 1..512, không nguyên, thiếu trường", () => {
    expect(parsePageMessage(labels({ data: b64([0, 1, 2]) }))).toBeNull()
    expect(parsePageMessage(labels({ data: b64([0, 1, 2, 3, 4]) }))).toBeNull()
    expect(parsePageMessage(labels({ data: "***" }))).toBeNull()
    expect(parsePageMessage(labels({ width: 0 }))).toBeNull()
    expect(parsePageMessage(labels({ height: MAX_GRID_SIDE + 1 }))).toBeNull()
    expect(parsePageMessage(labels({ width: 1.5 }))).toBeNull()
    expect(parsePageMessage(labels({ id: "3" }))).toBeNull()
    expect(parsePageMessage(labels({ ms: Number.NaN }))).toBeNull()
    expect(parsePageMessage(labels({ data: 5 }))).toBeNull()
  })

  test("labels có chỉ số lớp ngoài 0..31 bị từ chối cả tin (trang không được đưa lớp lạ vào engine)", () => {
    expect(parsePageMessage(labels({ data: b64([0, 5, 22, NUM_CLASSES]) }))).toBeNull()
    expect(parsePageMessage(labels({ data: b64([255, 0, 0, 0]) }))).toBeNull()
    expect(parsePageMessage(labels({ data: b64([0, 5, 22, NUM_CLASSES - 1]) }))?.type).toBe(
      "labels"
    )
  })

  test("error: id null là lỗi của cả trang; retry mặc định true, chỉ false khi trang nói rõ false", () => {
    expect(parsePageMessage('{"type":"error","id":null,"message":"mạng"}')).toEqual({
      type: "error",
      id: null,
      message: "mạng",
      retry: true,
    })
    expect(parsePageMessage('{"type":"error","id":4,"message":"x"}')).toEqual({
      type: "error",
      id: 4,
      message: "x",
      retry: true,
    })
    expect(parsePageMessage('{"type":"error","id":null,"message":"hash","retry":false}')).toEqual({
      type: "error",
      id: null,
      message: "hash",
      retry: false,
    })
    expect(parsePageMessage('{"type":"error","id":null,"message":"x","retry":"no"}')).toEqual({
      type: "error",
      id: null,
      message: "x",
      retry: true,
    })
  })

  test("error sai dạng: thiếu message, id lạ", () => {
    expect(parsePageMessage('{"type":"error","id":null}')).toBeNull()
    expect(parsePageMessage('{"type":"error","id":"a","message":"x"}')).toBeNull()
  })

  test("không phải JSON, không phải đối tượng, loại lạ (kể cả tin 'depth' của trang khác)", () => {
    for (const raw of [
      "",
      "xyz",
      "[]",
      "5",
      "null",
      '{"type":"result","id":1}',
      '{"type":"depth","id":1,"ms":1,"width":1,"height":1,"data":"AA=="}',
      '{"id":1}',
    ])
      expect(parsePageMessage(raw)).toBeNull()
  })
})

describe("decodeLabels", () => {
  test("giữ nguyên từng byte và đúng cỡ", () => {
    const grid = decodeLabels(3, 1, b64([0, 22, 31]))
    expect(grid?.width).toBe(3)
    expect(grid?.height).toBe(1)
    expect(Array.from(grid?.labels ?? [])).toEqual([0, 22, 31])
  })

  test("sai độ dài, base64 hỏng hoặc lớp ngoài khoảng thì null", () => {
    expect(decodeLabels(2, 2, b64([1, 2, 3]))).toBeNull()
    expect(decodeLabels(2, 2, "!!!")).toBeNull()
    expect(decodeLabels(1, 1, b64([32]))).toBeNull()
  })
})

describe("segmentCall", () => {
  test("gọi window.standHere.segment với id, ảnh dưới dạng chuỗi JSON và cỡ lưới", () => {
    expect(segmentCall(7, "AAAA", 96, 128)).toBe('window.standHere.segment(7,"AAAA",96,128);true;')
  })

  test("ảnh được thoát đúng: dấu nháy kép và xuống dòng không phá chuỗi", () => {
    const call = segmentCall(1, 'a"b\nc', 4, 4)
    expect(call).toContain(JSON.stringify('a"b\nc'))
    expect(() => new Function(call.replace("window.standHere.segment", "(()=>{})"))).not.toThrow()
  })

  test("id hoặc cỡ lưới không hợp lệ thì ném lỗi (không sinh mã lạ)", () => {
    expect(() => segmentCall(-1, "x", 4, 4)).toThrow()
    expect(() => segmentCall(1.5, "x", 4, 4)).toThrow()
    expect(() => segmentCall(1, "x", 0, 4)).toThrow()
    expect(() => segmentCall(1, "x", 4, MAX_GRID_SIDE + 1)).toThrow()
    expect(() => segmentCall(1, "x", Number.NaN, 4)).toThrow()
  })
})
