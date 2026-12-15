import { describe, expect, test } from "bun:test"
import { addNoise, contentShift, DEFAULT_COVER, IDENTITY, makePoses, type RgbImage, warpFrame } from "./camera-sim"

/** Nguồn 96×128 có độ dốc khác nhau theo từng kênh để thấy dịch đúng chiều. */
function gradient(w = 96, h = 128): RgbImage {
  const data = new Uint8Array(w * h * 3)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 3
      data[o] = (x * 2) % 256
      data[o + 1] = (y * 2) % 256
      data[o + 2] = (x + y) % 256
    }
  return { data, width: w, height: h }
}

describe("warpFrame", () => {
  test("cover 1, tư thế gốc: khung giống hệt nguồn", () => {
    const src = gradient()
    expect(Array.from(warpFrame(src, 96, 128, IDENTITY, 1))).toEqual(Array.from(src.data))
  })

  test("cx > 0: cửa sổ sang phải nên nội dung trôi sang trái đúng cx·rộng điểm ảnh (và contentShift báo âm)", () => {
    const src = gradient()
    const cx = 4 / 96
    const out = warpFrame(src, 96, 128, { ...IDENTITY, cx }, 1)
    for (let y = 0; y < 128; y += 7)
      for (let x = 0; x < 90; x += 5) for (let c = 0; c < 3; c++) expect(out[(y * 96 + x) * 3 + c]).toBe(src.data[(y * 96 + x + 4) * 3 + c] as number)
    expect(contentShift(IDENTITY, { ...IDENTITY, cx }).x).toBeCloseTo(-cx, 12)
  })

  test("cy > 0: nội dung trôi lên", () => {
    const src = gradient()
    const out = warpFrame(src, 96, 128, { ...IDENTITY, cy: 8 / 128 }, 1)
    for (let x = 0; x < 96; x += 9) expect(out[(10 * 96 + x) * 3 + 1]).toBe(src.data[(18 * 96 + x) * 3 + 1] as number)
  })

  test("cover < 1 phóng vào giữa: điểm giữa khung giữ nguyên, mép lấy từ trong ảnh nguồn", () => {
    const src = gradient(192, 256)
    const out = warpFrame(src, 96, 128, IDENTITY, 0.5)
    // khung 96 px ứng với 96 px nguồn ở giữa: điểm giữa khung = điểm giữa nguồn
    const centre = (64 * 96 + 48) * 3
    expect(Math.abs((out[centre] as number) - (src.data[(128 * 192 + 96) * 3] as number))).toBeLessThanOrEqual(2)
  })

  test("xoay 0 độ và 360 độ cho cùng khung; xoay 5 độ thì khác", () => {
    const src = gradient()
    const a = warpFrame(src, 96, 128, IDENTITY, 0.8)
    const b = warpFrame(src, 96, 128, { ...IDENTITY, roll: 360 }, 0.8)
    const c = warpFrame(src, 96, 128, { ...IDENTITY, roll: 5 }, 0.8)
    expect(Array.from(b)).toEqual(Array.from(a))
    expect(Array.from(c)).not.toEqual(Array.from(a))
  })

  test("khác tỉ lệ cạnh hoặc tham số sai bị từ chối", () => {
    expect(() => warpFrame(gradient(), 100, 100, IDENTITY)).toThrow(/tỉ lệ/)
    expect(() => warpFrame(gradient(), 96, 128, IDENTITY, 1.5)).toThrow(/không hợp lệ/)
    expect(() => warpFrame(gradient(), 96, 128, { ...IDENTITY, zoom: 0 })).toThrow(/không hợp lệ/)
  })
})

describe("addNoise", () => {
  test("độ lệch chuẩn gần sigma, trung bình giữ nguyên, tái lập được theo seed, giá trị trong 0..255", () => {
    const flat = new Uint8Array(60000).fill(128)
    const a = flat.slice()
    addNoise(a, 4, 7)
    const mean = a.reduce((s, v) => s + v, 0) / a.length
    const sd = Math.sqrt(a.reduce((s, v) => s + (v - mean) ** 2, 0) / a.length)
    expect(mean).toBeCloseTo(128, 0)
    expect(sd).toBeGreaterThan(3.7)
    expect(sd).toBeLessThan(4.3)
    const b = flat.slice()
    addNoise(b, 4, 7)
    expect(Array.from(b)).toEqual(Array.from(a))
    const bright = new Uint8Array(1000).fill(255)
    addNoise(bright, 20, 1)
    expect(bright.every((v) => v <= 255)).toBe(true)
  })
})

describe("makePoses", () => {
  test("tái lập được theo seed; pan đi đều sang phải 12%; still gần như đứng yên; handheld trong biên cho phép", () => {
    expect(makePoses("handheld", 30, 3)).toEqual(makePoses("handheld", 30, 3))
    expect(makePoses("handheld", 30, 3)).not.toEqual(makePoses("handheld", 30, 4))
    const pan = makePoses("pan", 45, 1)
    expect((pan[44] as { cx: number }).cx - (pan[0] as { cx: number }).cx).toBeGreaterThan(0.09)
    const still = makePoses("still", 45, 1)
    expect(Math.max(...still.map((p) => Math.abs(p.cx)))).toBeLessThan(0.01)
    // biên an toàn: cửa sổ không bao giờ ra khỏi ảnh nguồn (chừa (1−cover)/2 mỗi bên)
    const margin = (1 - DEFAULT_COVER) / 2 / DEFAULT_COVER
    for (const kind of ["handheld", "pan"] as const) for (const p of makePoses(kind, 90, 5)) expect(Math.abs(p.cx)).toBeLessThan(margin - 0.02)
  })
})
