import { describe, expect, test } from "bun:test"
import type { Frame } from "../engine"
import { downscaleLuma } from "./downscale"

const frameOf = (width: number, height: number, f: (x: number, y: number) => number): Frame => {
  const luma = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) luma[y * width + x] = f(x, y)
  return { width, height, luma }
}
const mean = (frame: Frame) => Array.from(frame.luma).reduce((a, b) => a + b, 0) / frame.luma.length

describe("downscaleLuma", () => {
  test("cùng cỡ: trả lại đúng khung đó", () => {
    const frame = frameOf(5, 4, (x, y) => x * 10 + y)
    expect(downscaleLuma(frame, 5, 4)).toBe(frame)
  })

  test("hệ số nguyên (2×): mỗi điểm đích là trung bình đúng khối 2×2 (làm tròn)", () => {
    // Khối đầu: 10, 20 / 30, 41 → 25,25 → 25; khối thứ hai: 0, 1 / 1, 1 → 0,75 → 1
    const src: Frame = { width: 4, height: 2, luma: Uint8Array.from([10, 20, 0, 1, 30, 41, 1, 1]) }
    const out = downscaleLuma(src, 2, 1)
    expect(Array.from(out.luma)).toEqual([25, 1])
    expect(out.width).toBe(2)
    expect(out.height).toBe(1)
  })

  test("hệ số lẻ (3→2): điểm biên được chia theo phần diện tích nó phủ", () => {
    // Đích 0 phủ [0, 1.5): nguồn 0 trọng số 1, nguồn 1 trọng số 0,5 → (0×1 + 90×0,5) / 1,5 = 30
    // Đích 1 phủ [1.5, 3): nguồn 1 trọng số 0,5, nguồn 2 trọng số 1 → (90×0,5 + 150×1) / 1,5 = 130
    const src: Frame = { width: 3, height: 1, luma: Uint8Array.from([0, 90, 150]) }
    expect(Array.from(downscaleLuma(src, 2, 1).luma)).toEqual([30, 130])
  })

  test("ảnh phẳng vẫn phẳng ở mọi hệ số lẻ (tổng trọng số luôn bằng 1)", () => {
    for (const [sw, sh, dw, dh] of [[240, 320, 96, 128], [180, 320, 72, 128], [320, 320, 128, 128], [7, 5, 3, 2], [148, 320, 59, 128]] as const) {
      const out = downscaleLuma(frameOf(sw, sh, () => 137), dw, dh)
      expect(out.luma.every((v) => v === 137)).toBe(true)
    }
  })

  test("giữ trung bình của cả ảnh (sai số chỉ do làm tròn)", () => {
    const src = frameOf(240, 320, (x, y) => (x * 7 + y * 13 + ((x * y) % 17)) % 256)
    const out = downscaleLuma(src, 96, 128)
    expect(Math.abs(mean(out) - mean(src))).toBeLessThan(0.6)
  })

  test("không đảo chiều: dải sáng dần từ trái sang phải vẫn sáng dần, và dải từ trên xuống cũng vậy", () => {
    const ramp = downscaleLuma(frameOf(240, 320, (x) => Math.floor((x * 255) / 239)), 96, 128)
    for (let x = 1; x < 96; x++) expect(ramp.luma[x] as number).toBeGreaterThanOrEqual(ramp.luma[x - 1] as number)
    const vertical = downscaleLuma(frameOf(240, 320, (_x, y) => Math.floor((y * 255) / 319)), 96, 128)
    for (let y = 1; y < 128; y++) expect(vertical.luma[y * 96] as number).toBeGreaterThanOrEqual(vertical.luma[(y - 1) * 96] as number)
  })

  test("vật nhỏ không biến mất: một điểm sáng 3×3 trên nền tối vẫn sáng hơn nền sau khi thu nhỏ", () => {
    const src = frameOf(240, 320, (x, y) => (x >= 100 && x < 103 && y >= 150 && y < 153 ? 255 : 0))
    const out = downscaleLuma(src, 96, 128)
    expect(Math.max(...out.luma)).toBeGreaterThan(40)
  })

  test("vị trí được giữ: điểm sáng nằm đúng ô tương ứng", () => {
    const src = frameOf(240, 320, (x, y) => (x >= 150 && x < 160 && y >= 40 && y < 50 ? 255 : 0))
    const out = downscaleLuma(src, 96, 128)
    let best = 0
    let at = 0
    out.luma.forEach((v, i) => {
      if (v > best) {
        best = v
        at = i
      }
    })
    expect(at % 96).toBeGreaterThanOrEqual(Math.floor((150 * 96) / 240))
    expect(at % 96).toBeLessThanOrEqual(Math.ceil((160 * 96) / 240))
    expect(Math.floor(at / 96)).toBeGreaterThanOrEqual(Math.floor((40 * 128) / 320))
    expect(Math.floor(at / 96)).toBeLessThanOrEqual(Math.ceil((50 * 128) / 320))
  })

  test("đích lớn hơn nguồn không lỗi và không lấy ngoài biên", () => {
    const out = downscaleLuma({ width: 2, height: 1, luma: Uint8Array.from([0, 200]) }, 5, 1)
    expect(out.luma.length).toBe(5)
    expect(out.luma[0]).toBe(0)
    expect(out.luma[4]).toBe(200)
  })

  test("kích thước đích sai thì ném lỗi", () => {
    const frame = frameOf(4, 4, () => 1)
    for (const [w, h] of [[0, 2], [2, 0], [-1, 2], [2.5, 2], [Number.NaN, 2]] as const) expect(() => downscaleLuma(frame, w, h)).toThrow("downscaleLuma")
  })

  test("khung thiếu dữ liệu thì ném lỗi", () => {
    expect(() => downscaleLuma({ width: 4, height: 4, luma: new Uint8Array(10) }, 2, 2)).toThrow("cần 16 byte")
  })
})
