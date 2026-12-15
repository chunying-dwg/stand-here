import { describe, expect, test } from "bun:test"
import type { Frame, LineSegment } from "../engine"
import { detectLines } from "./line-detect"

const W = 96
const H = 128

/** Khung xám nền `bg`, vẽ các đoạn dày `thickness` px màu `fg`. */
function drawn(segments: readonly (readonly [number, number, number, number])[], { bg = 40, fg = 220, thickness = 2 } = {}): Frame {
  const luma = new Uint8Array(W * H).fill(bg)
  for (const [x1, y1, x2, y2] of segments) {
    const steps = Math.ceil(Math.hypot(x2 - x1, y2 - y1) * 3)
    for (let s = 0; s <= steps; s++) {
      const cx = x1 + ((x2 - x1) * s) / steps
      const cy = y1 + ((y2 - y1) * s) / steps
      for (let dy = -thickness; dy <= thickness; dy++)
        for (let dx = -thickness; dx <= thickness; dx++) {
          if (Math.hypot(dx, dy) > thickness / 2 + 0.3) continue
          const x = Math.round(cx + dx)
          const y = Math.round(cy + dy)
          if (x >= 0 && x < W && y >= 0 && y < H) luma[y * W + x] = fg
        }
    }
  }
  return { width: W, height: H, luma }
}

const lengthOf = (l: LineSegment) => Math.hypot((l.x2 - l.x1) * W, (l.y2 - l.y1) * H)
/** Góc so với phương ngang, 0..90°. */
const angleOf = (l: LineSegment) => {
  const a = (Math.atan2((l.y2 - l.y1) * H, (l.x2 - l.x1) * W) * 180) / Math.PI
  const m = ((a % 180) + 180) % 180
  return m > 90 ? 180 - m : m
}
/** Khoảng cách từ điểm (px) tới đường thẳng đi qua đoạn `l`. */
const distanceTo = (l: LineSegment, px: number, py: number) => {
  const x1 = l.x1 * W
  const y1 = l.y1 * H
  const x2 = l.x2 * W
  const y2 = l.y2 * H
  return Math.abs((x2 - x1) * (y1 - py) - (x1 - px) * (y2 - y1)) / Math.hypot(x2 - x1, y2 - y1)
}

describe("detectLines", () => {
  test("một đường chéo sáng trên nền tối: ra đúng một đoạn, đúng chỗ, đúng góc, gần đủ chiều dài", () => {
    const lines = detectLines(drawn([[10, 120, 70, 20]]))
    expect(lines).toHaveLength(1)
    const [line] = lines
    expect(line).toBeDefined()
    if (line === undefined) return
    // Đường dò được bám một mép của nét vẽ dày ~3 px chứ không phải tâm nét, nên lệch tối đa cỡ nửa bề dày + sai số làm tròn.
    expect(distanceTo(line, 10, 120)).toBeLessThan(3)
    expect(distanceTo(line, 70, 20)).toBeLessThan(3)
    expect(distanceTo(line, 40, 70)).toBeLessThan(3)
    expect(Math.abs(angleOf(line) - (Math.atan2(100, 60) * 180) / Math.PI)).toBeLessThan(3)
    expect(lengthOf(line)).toBeGreaterThan(0.8 * Math.hypot(60, 100))
  })

  test("đường dọc và đường ngang cũng dò được (bộ dò không lọc góc; engine mới lọc)", () => {
    const lines = detectLines(drawn([[20, 10, 20, 110], [10, 64, 90, 64]]))
    const angles = lines.map(angleOf).sort((a, b) => a - b)
    expect(angles).toHaveLength(2)
    expect(angles[0] ?? 99).toBeLessThan(3)
    expect(angles[1] ?? 0).toBeGreaterThan(87)
  })

  test("hai đường chụm về một điểm (con đường nhìn từ giữa): ra hai đoạn, một dốc lên phải, một dốc lên trái", () => {
    const lines = detectLines(drawn([[5, 125, 45, 50], [90, 125, 52, 50]]))
    expect(lines.length).toBeGreaterThanOrEqual(2)
    const slopes = lines.map((l) => Math.sign((l.y2 - l.y1) * (l.x2 - l.x1)))
    expect(slopes.some((s) => s < 0)).toBe(true) // lên phải: y giảm khi x tăng
    expect(slopes.some((s) => s > 0)).toBe(true)
  })

  test("khung phẳng: không có đường nào", () => {
    expect(detectLines({ width: W, height: H, luma: new Uint8Array(W * H).fill(128) })).toEqual([])
  })

  test("nhiễu ngẫu nhiên (cùng hạt giống): không dựng ra đường dài", () => {
    let seed = 12345
    const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
    const luma = new Uint8Array(W * H)
    for (let i = 0; i < luma.length; i++) luma[i] = 100 + Math.floor(rand() * 60)
    expect(detectLines({ width: W, height: H, luma }).length).toBeLessThanOrEqual(1)
  })

  test("đoạn ngắn hơn ngưỡng bị bỏ, và hạ ngưỡng thì lấy lại được", () => {
    const frame = drawn([[30, 60, 46, 80]]) // dài ~25 px = 0,2 H... dài hơn ngưỡng mặc định; dùng đoạn ngắn hơn
    const short = drawn([[30, 60, 38, 70]]) // ~13 px = 0,1 H
    expect(detectLines(short)).toEqual([])
    expect(detectLines(short, { minLength: 0.08 }).length).toBeGreaterThanOrEqual(1)
    expect(detectLines(frame).length).toBeGreaterThanOrEqual(1)
  })

  test("hai đoạn cùng một đường cách nhau xa hơn khe cho phép: tách thành hai đoạn, không nối bừa qua khoảng trống", () => {
    const lines = detectLines(drawn([[20, 10, 20, 50], [20, 80, 20, 120]]))
    expect(lines).toHaveLength(2)
    for (const l of lines) expect(lengthOf(l)).toBeLessThan(50)
  })

  test("trả về toạ độ chuẩn hóa trong 0..1 và kết quả giống hệt khi chạy lại", () => {
    const frame = drawn([[10, 120, 70, 20], [80, 120, 60, 40]])
    const a = detectLines(frame)
    const b = detectLines(frame)
    expect(b).toEqual(a)
    for (const l of a) for (const v of [l.x1, l.y1, l.x2, l.y2]) expect(v).toBeGreaterThanOrEqual(0), expect(v).toBeLessThanOrEqual(1)
  })

  test("sắp theo độ dài giảm dần và không quá maxLines", () => {
    const frame = drawn([[10, 120, 70, 20], [85, 120, 80, 90], [20, 10, 20, 40]])
    const lines = detectLines(frame, { maxLines: 2 })
    expect(lines.length).toBeLessThanOrEqual(2)
    for (let i = 1; i < lines.length; i++) expect(lengthOf(lines[i - 1] as LineSegment)).toBeGreaterThanOrEqual(lengthOf(lines[i] as LineSegment))
  })

  test("khung quá nhỏ hoặc thiếu dữ liệu thì ném lỗi rõ ràng", () => {
    expect(() => detectLines({ width: 8, height: 8, luma: new Uint8Array(64) })).toThrow("quá nhỏ")
    expect(() => detectLines({ width: 32, height: 32, luma: new Uint8Array(10) })).toThrow("thiếu dữ liệu")
  })
})
