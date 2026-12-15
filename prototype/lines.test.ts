import { describe, expect, test } from "bun:test"
import { detectLinesInGray, toLineSegments } from "./lines"

const W = 240
const H = 320

function canvas(draw: (set: (x: number, y: number, v: number) => void) => void): Uint8Array {
  const g = new Uint8Array(W * H).fill(40)
  draw((x, y, v) => {
    if (x >= 0 && x < W && y >= 0 && y < H) g[y * W + x] = v
  })
  return g
}
const length = (l: { x1: number; y1: number; x2: number; y2: number }) => Math.hypot((l.x2 - l.x1) * W, (l.y2 - l.y1) * H)

describe("toLineSegments", () => {
  test("chuẩn hóa theo kích thước ảnh và bỏ phần dư", () => {
    expect(toLineSegments([24, 32, 120, 160, 1, 2], 240, 320)).toEqual([{ x1: 0.1, y1: 0.1, x2: 0.5, y2: 0.5 }])
    expect(toLineSegments([], 240, 320)).toEqual([])
  })
})

describe("OpenCV: Canny + Hough trên ảnh tự vẽ", () => {
  test("ảnh phẳng không có đường nào", async () => {
    expect(await detectLinesInGray(canvas(() => {}), W, H)).toEqual([])
  })

  test("một cột dọc sáng: tìm ra đoạn dọc dài đúng chỗ", async () => {
    const g = canvas((set) => {
      for (let y = 20; y < 300; y++) for (let x = 100; x < 104; x++) set(x, y, 230)
    })
    const lines = await detectLinesInGray(g, W, H)
    const vertical = lines.filter((l) => Math.abs(l.x2 - l.x1) * W < 3 && length(l) > 0.5 * H)
    expect(vertical.length).toBeGreaterThan(0)
    for (const l of vertical) expect(Math.abs(l.x1 * W - 102)).toBeLessThan(4)
  })

  test("một đường ngang sáng: tìm ra đoạn ngang dài đúng hàng", async () => {
    const g = canvas((set) => {
      for (let x = 10; x < 230; x++) for (let y = 160; y < 164; y++) set(x, y, 230)
    })
    const lines = await detectLinesInGray(g, W, H)
    const horizontal = lines.filter((l) => Math.abs(l.y2 - l.y1) * H < 3 && length(l) > 0.6 * W)
    expect(horizontal.length).toBeGreaterThan(0)
    for (const l of horizontal) expect(Math.abs(l.y1 * H - 162)).toBeLessThan(4)
  })

  test("vệt ngắn hơn ngưỡng độ dài không thành đường", async () => {
    const g = canvas((set) => {
      for (let y = 100; y < 120; y++) for (let x = 100; x < 104; x++) set(x, y, 230)
    })
    expect(await detectLinesInGray(g, W, H)).toEqual([])
  })

  test("gọi lặp lại nhiều lần cho cùng kết quả (bộ nhớ WASM được giải phóng, không rò trạng thái)", async () => {
    const g = canvas((set) => {
      for (let y = 20; y < 300; y++) for (let x = 100; x < 104; x++) set(x, y, 230)
    })
    const first = await detectLinesInGray(g, W, H)
    for (let i = 0; i < 20; i++) expect(await detectLinesInGray(g, W, H)).toEqual(first)
  })
})
