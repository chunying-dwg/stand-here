import { describe, expect, test } from "bun:test"
import { annotatorSlug, emptyLabelFile, isComplete, isValidId, LABEL_VERSION, parseLabelFile } from "./labels"

const box = { x: 0.1, y: 0.1, w: 0.3, h: 0.6 }
const file = (items: unknown) => ({ version: LABEL_VERSION, annotator: "An", updatedAt: "2026-12-13T00:00:00.000Z", items })
const item = (over: Record<string, unknown> = {}) => ({ status: "labeled", noGoodSpot: false, good: [box], bad: [], ...over })

describe("annotatorSlug", () => {
  test("chuẩn hóa về chữ thường nối bằng dấu gạch ngang, giữ chữ có dấu", () => {
    expect(annotatorSlug("Nguyễn An")).toBe("nguyễn-an")
    expect(annotatorSlug("a_b-c 1")).toBe("a-b-c-1")
  })
  test("từ chối tên có thể thoát khỏi thư mục hoặc rỗng", () => {
    for (const bad of ["", "../x", "a/b", "a.b", ".hidden", " a", "-a", "x".repeat(41), "😀"]) expect(() => annotatorSlug(bad)).toThrow()
  })
})

describe("parseLabelFile", () => {
  test("nhận tệp hợp lệ và giữ nguyên nội dung", () => {
    const raw = file({ "c-1": item({ note: "ghi chú" }), "c-2": item({ noGoodSpot: true, good: [] }), "c-3": item({ status: "excluded", good: [] }) })
    const parsed = parseLabelFile(raw)
    expect(parsed.items["c-1"]?.note).toBe("ghi chú")
    expect(parsed.items["c-2"]?.noGoodSpot).toBe(true)
    expect(Object.keys(parsed.items)).toEqual(["c-1", "c-2", "c-3"])
  })

  test("tệp rỗng của một người gán là hợp lệ", () => {
    expect(parseLabelFile(emptyLabelFile("An")).items).toEqual({})
  })

  const rejects: [string, unknown, RegExp][] = [
    ["không phải đối tượng", 5, /đối tượng/],
    ["sai phiên bản", { ...file({}), version: 2 }, /version/],
    ["thiếu tên", { ...file({}), annotator: 3 }, /annotator/],
    ["thời điểm hỏng", { ...file({}), updatedAt: "hôm qua" }, /updatedAt/],
    ["items là mảng", file([]), /items/],
    ["id có ký tự lạ", file({ "../x": item() }), /id không hợp lệ/],
    ["status lạ", file({ "c-1": item({ status: "done" }) }), /status/],
    ["noGoodSpot không phải boolean", file({ "c-1": item({ noGoodSpot: "no" }) }), /noGoodSpot/],
    ["vừa không có chỗ đẹp vừa có vùng good", file({ "c-1": item({ noGoodSpot: true }) }), /vừa/],
    ["vùng ngoài khung", file({ "c-1": item({ good: [{ x: 0.8, y: 0.1, w: 0.4, h: 0.5 }] }) }), /ngoài khung/],
    ["vùng quá nhỏ", file({ "c-1": item({ good: [{ x: 0.1, y: 0.1, w: 0.01, h: 0.5 }] }) }), /quá nhỏ/],
    ["tọa độ NaN", file({ "c-1": item({ bad: [{ x: Number.NaN, y: 0, w: 0.5, h: 0.5 }] }) }), /hữu hạn/],
    ["good không phải mảng", file({ "c-1": item({ good: "x" }) }), /mảng/],
    ["quá nhiều vùng", file({ "c-1": item({ bad: Array.from({ length: 51 }, () => box) }) }), /quá nhiều/],
    ["ghi chú quá dài", file({ "c-1": item({ note: "x".repeat(501) }) }), /note/],
  ]
  for (const [name, raw, re] of rejects) test(`từ chối: ${name}`, () => expect(() => parseLabelFile(raw)).toThrow(re))

  test("thông báo lỗi chỉ ra chính xác chỗ sai", () => {
    expect(() => parseLabelFile(file({ "c-9": item({ good: [box, { x: 0.8, y: 0, w: 0.5, h: 0.5 }] }) }))).toThrow("nhãn.items.c-9.good[1]")
  })

  test("vùng sát mép khung (sai số làm tròn nhỏ) được nhận", () => {
    expect(() => parseLabelFile(file({ "c-1": item({ good: [{ x: 0.5, y: 0, w: 0.5000000001, h: 1 }] }) }))).not.toThrow()
  })
})

describe("isComplete / isValidId", () => {
  test("ảnh bị loại luôn coi là xong", () => {
    expect(isComplete({ status: "excluded", noGoodSpot: false, good: [], bad: [] })).toBe(true)
  })
  test("phải có vùng good hoặc khẳng định không có chỗ đẹp; chỉ có vùng bad thì chưa xong", () => {
    expect(isComplete({ status: "labeled", noGoodSpot: false, good: [box], bad: [] })).toBe(true)
    expect(isComplete({ status: "labeled", noGoodSpot: true, good: [], bad: [] })).toBe(true)
    expect(isComplete({ status: "labeled", noGoodSpot: false, good: [], bad: [box] })).toBe(false)
    expect(isComplete({ status: "labeled", noGoodSpot: false, good: [], bad: [] })).toBe(false)
  })
  test("id", () => {
    expect(isValidId("c-12345")).toBe(true)
    for (const bad of ["", "C-1", "a/b", "a b", "-a", "x".repeat(65)]) expect(isValidId(bad)).toBe(false)
  })
})
