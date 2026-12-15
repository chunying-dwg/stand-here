import { describe, expect, test } from "bun:test"
import {
  DEFAULT_GROUND_OPTIONS,
  GROUND_MAX_TILT_DEG,
  groundFromCloseness,
  groundUsableAtTilt,
} from "./ground-from-depth"

const W = 96
const H = 128

/** Lưới độ gần dựng từ hàm (x, y) → 0..1. */
function gridOf(fn: (x: number, y: number) => number, w = W, h = H): Float32Array {
  const g = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g[y * w + x] = fn(x, y)
  return g
}
/** Tường phẳng ở độ gần `wall` tới hàng `edge`, rồi sàn tăng đều tới 1 ở đáy. */
const wallAndFloor =
  (edge: number, wall = 0.2) =>
  (_x: number, y: number) =>
    y < edge ? wall : wall + ((1 - wall) * (y - edge)) / (H - 1 - edge)
const at = (g: Float32Array, x: number, y: number) => g[y * W + x] as number
function firstGroundRow(g: Float32Array, x: number): number {
  for (let y = 0; y < H; y++) if (at(g, x, y) === 1) return y
  return -1
}
/** Sàn dốc đều từ hàng 40, nhưng độ gần đứng yên (một "bậc phẳng") trong `rows` hàng liên tiếp bắt đầu từ mỗi hàng trong `starts` (tọa độ ảnh). */
function withLedges(starts: readonly number[], rows: number) {
  return (_x: number, y: number): number => {
    let eff = y
    for (const start of starts) {
      if (y >= start + rows)
        eff -= rows // đã qua bậc
      else if (y >= start) eff -= y - start // đang ở trong bậc: đứng yên tại `start`
    }
    return eff < 40 ? 0.2 : 0.2 + (0.8 * (eff - 40)) / (H - 1 - rows * starts.length - 40)
  }
}

describe("groundFromCloseness", () => {
  test("tường phẳng + sàn dốc: sàn là đất, tường thì không, ranh giới đúng (sai tối đa vài hàng)", () => {
    const edge = 80
    const g = groundFromCloseness(gridOf(wallAndFloor(edge)), W, H)
    expect(g).not.toBeNull()
    for (const x of [0, 10, 47, 95]) {
      for (let y = 0; y <= edge - 4; y++) expect(at(g!, x, y)).toBe(0)
      for (let y = edge + 1; y < H; y++) expect(at(g!, x, y)).toBe(1)
      expect(firstGroundRow(g!, x)).toBeGreaterThanOrEqual(edge - 2) // ranh giới chính xác tới ±2 hàng, không phải ±vài hàng
      expect(firstGroundRow(g!, x)).toBeLessThanOrEqual(edge)
    }
  })

  test("kết quả là Float32Array cùng kích thước, chỉ gồm 0 và 1", () => {
    const g = groundFromCloseness(gridOf(wallAndFloor(70)), W, H)!
    expect(g).toBeInstanceOf(Float32Array)
    expect(g.length).toBe(W * H)
    for (const v of g) expect(v === 0 || v === 1).toBe(true)
  })

  test("không thấy sàn (cả ảnh là một bức tường phẳng): null, không khẳng định bừa", () => {
    expect(
      groundFromCloseness(
        gridOf(() => 0.5),
        W,
        H
      )
    ).toBeNull()
    // có chênh lệch xa-gần nhưng không phải theo chiều dọc: tường chếch sang một bên
    expect(
      groundFromCloseness(
        gridOf((x) => x / (W - 1)),
        W,
        H
      )
    ).toBeNull()
  })

  test("độ dốc dưới ngưỡng (tường hơi đổ) không phải sàn; trên ngưỡng thì là", () => {
    // trải 0,3..0,6 từ trên xuống: dốc 0,3 trên cả chiều cao ảnh, dưới ngưỡng 0,5; nhưng cần đủ dải độ gần nên thêm nền xa lệch trái-phải
    const gentle = gridOf((x, y) => 0.2 + 0.3 * (y / (H - 1)) + 0.3 * (x / (W - 1)))
    expect(groundFromCloseness(gentle, W, H)).toBeNull()
    const steep = gridOf((x, y) => 0.1 + 0.8 * (y / (H - 1)) + 0.05 * (x / (W - 1))) // dốc 0,8
    expect(groundFromCloseness(steep, W, H)).not.toBeNull()
  })

  test("trần (xa dần khi xuống) không phải đất; sàn bên dưới vẫn là đất", () => {
    // trần: hàng 0..39 gần nhất ở đỉnh rồi xa dần xuống; tường phẳng 40..79; sàn 80..127
    const fn = (_x: number, y: number): number => {
      if (y < 40) return 0.6 - 0.4 * (y / 40)
      if (y < 80) return 0.2
      return 0.2 + (0.8 * (y - 80)) / (H - 1 - 80)
    }
    const g = groundFromCloseness(gridOf(fn), W, H)!
    for (let y = 0; y < 76; y++) expect(at(g, 30, y)).toBe(0)
    for (let y = 82; y < H; y++) expect(at(g, 30, y)).toBe(1)
  })

  test("vật thẳng đứng đứng trên sàn cắt cột của nó: chỗ vật và phía trên không phải đất, sàn phía trước vật vẫn là đất", () => {
    const base = wallAndFloor(60)
    const fn = (x: number, y: number): number =>
      x >= 40 && x < 50 && y >= 70 && y < 110 ? 0.95 : base(x, y)
    const g = groundFromCloseness(gridOf(fn), W, H)!
    expect(at(g, 45, 90)).toBe(0) // thân vật
    expect(at(g, 45, 65)).toBe(0) // phía trên vật
    expect(at(g, 45, 120)).toBe(1) // sàn trước vật
    expect(at(g, 20, 90)).toBe(1) // cột bên cạnh không bị ảnh hưởng
  })

  test("mỗi cột tự quyết: ranh giới sàn / tường chéo thì vùng đất chéo theo", () => {
    // ranh giới chạy từ hàng 50 (trái) tới hàng 100 (phải)
    const fn = (x: number, y: number): number => {
      const edge = 50 + (50 * x) / (W - 1)
      return y < edge ? 0.2 : 0.2 + (0.8 * (y - edge)) / (H - 1 - edge)
    }
    const g = groundFromCloseness(gridOf(fn), W, H)!
    for (const x of [2, 30, 60, 93]) {
      const edge = 50 + (50 * x) / (W - 1)
      expect(at(g, x, Math.floor(edge) - 6)).toBe(0)
      expect(at(g, x, Math.floor(edge) + 4)).toBe(1)
    }
  })

  test("chỗ phẳng ngắn trên sàn (vân sàn, nhiễu) không cắt cột; dài hơn một hàng nữa thì cắt (cửa sổ đo hẹp để biên chính xác)", () => {
    const narrow = { slopeWindow: 0.001 } // nửa cửa sổ 1 hàng: một bậc k hàng cho đúng k−1 hàng phẳng liên tiếp
    const five = groundFromCloseness(gridOf(withLedges([90], 5)), W, H, narrow)!
    expect(firstGroundRow(five, 10)).toBeLessThanOrEqual(42) // đoạn phẳng đúng bằng mức cho phép (4 hàng): sàn phía trên vẫn nối liền
    const six = groundFromCloseness(gridOf(withLedges([90], 6)), W, H, narrow)!
    expect(firstGroundRow(six, 10)).toBeGreaterThan(90) // dài hơn một hàng: cột bị cắt tại bậc
    expect(at(six, 10, 120)).toBe(1) // sàn dưới bậc vẫn là đất
  })

  test("đếm hàng phẳng làm lại từ đầu sau mỗi đoạn sàn dốc: hai bậc ngắn cách nhau không cộng dồn", () => {
    const narrow = { slopeWindow: 0.001 }
    const two = groundFromCloseness(gridOf(withLedges([70, 100], 5)), W, H, narrow)!
    expect(firstGroundRow(two, 10)).toBeLessThanOrEqual(42) // mỗi bậc 4 hàng phẳng, tổng 8 > 4 nhưng không liên tiếp
  })

  test("ngưỡng độ dốc tính theo CẢ CHIỀU CAO ảnh (không phải bề ngang): dốc 0,6 là sàn, dốc 0,4 thì không", () => {
    const ramp = (per: number) => gridOf((_x, y) => (y < 20 ? 0.1 : 0.1 + (per * (y - 20)) / H))
    expect(groundFromCloseness(ramp(0.6), W, H)).not.toBeNull()
    expect(groundFromCloseness(ramp(0.4), W, H)).toBeNull()
  })

  test("diện tích đất dưới minCover: null (dải sàn quá mỏng không đủ để khẳng định); đúng ở biên (bằng thì vẫn nhận)", () => {
    // chỉ vài hàng cuối dốc mạnh
    const fn = (_x: number, y: number) => (y < H - 3 ? 0.1 : 0.1 + 0.3 * (y - (H - 4)))
    const grid = gridOf(fn)
    const found = groundFromCloseness(grid, W, H, { minCover: 0 })!
    const cover = found.reduce((a, b) => a + b, 0) / found.length
    expect(cover).toBeGreaterThan(0)
    expect(groundFromCloseness(grid, W, H, { minCover: 0.5 })).toBeNull() // dải mỏng so với yêu cầu
    expect(groundFromCloseness(grid, W, H, { minCover: cover + 1e-6 })).toBeNull()
    expect(groundFromCloseness(grid, W, H, { minCover: cover })).not.toBeNull()
  })

  test("tùy chọn: minSlope cao hơn thì sàn dốc vừa không còn tính", () => {
    const g = gridOf(wallAndFloor(60, 0.3)) // dốc 0,7/(67 hàng) × 128 ≈ 1,34
    expect(groundFromCloseness(g, W, H)).not.toBeNull()
    expect(groundFromCloseness(g, W, H, { minSlope: 2 })).toBeNull()
    expect(groundFromCloseness(g, W, H, { minRange: 0.9 })).toBeNull() // dải độ gần chỉ 0,7
  })

  test("giá trị không hữu hạn: null; sai kích thước: ném lỗi", () => {
    const g = gridOf(wallAndFloor(60))
    g[100] = Number.NaN
    expect(groundFromCloseness(g, W, H)).toBeNull()
    expect(() => groundFromCloseness(new Float32Array(10), W, H)).toThrow()
    expect(() => groundFromCloseness(new Float32Array(0), 0, 0)).toThrow()
    expect(() => groundFromCloseness(new Float32Array(W * H), 1.5, 2)).toThrow()
  })

  test("lưới nhỏ (cỡ khác 96×128) vẫn chạy và cho cùng ranh giới theo tỉ lệ", () => {
    const w = 24
    const h = 32
    const fn = (_x: number, y: number) => (y < 20 ? 0.2 : 0.2 + (0.8 * (y - 20)) / (h - 1 - 20))
    const g = groundFromCloseness(gridOf(fn, w, h), w, h)!
    expect(g[28 * w + 5]).toBe(1)
    expect(g[5 * w + 5]).toBe(0)
  })

  test("lưới ngang (cầm máy ngang, 171×128 và 277×128): cùng ranh giới theo hàng, mọi cột đều nhận sàn, diện tích đất tính theo cả lưới", () => {
    for (const w of [171, 277]) {
      const h = 128
      const edge = 80
      const fn = (_x: number, y: number) =>
        y < edge ? 0.2 : 0.2 + (0.8 * (y - edge)) / (h - 1 - edge)
      const g = groundFromCloseness(gridOf(fn, w, h), w, h)
      expect(g).not.toBeNull()
      for (const x of [0, Math.floor(w / 2), w - 1]) {
        expect(g![120 * w + x]).toBe(1) // dưới ranh giới: sàn
        expect(g![40 * w + x]).toBe(0) // trên ranh giới: tường
        let first = -1
        for (let y = 0; y < h; y++) {
          if (g![y * w + x] === 1) {
            first = y
            break
          }
        }
        expect(Math.abs(first - edge)).toBeLessThanOrEqual(4) // cùng độ chính xác ranh giới như lưới dọc 96×128
      }
    }
  })

  test("mặc định đúng như tài liệu (đổi phải sửa docs/DESIGN.md)", () => {
    expect(DEFAULT_GROUND_OPTIONS).toEqual({
      minSlope: 0.5,
      slopeWindow: 0.025,
      gap: 0.03,
      minCover: 0.04,
      minRange: 0.25,
    })
  })
})

describe("groundUsableAtTilt", () => {
  test("không có cảm biến thì vẫn thử; trong giới hạn thì dùng", () => {
    expect(groundUsableAtTilt(null)).toBe(true)
    expect(groundUsableAtTilt(undefined)).toBe(true)
    expect(groundUsableAtTilt(0)).toBe(true)
    expect(groundUsableAtTilt(GROUND_MAX_TILT_DEG)).toBe(true)
    expect(groundUsableAtTilt(-GROUND_MAX_TILT_DEG)).toBe(true)
  })

  test("ngẩng / chúi quá giới hạn: không dùng; số vô nghĩa: không dùng", () => {
    expect(groundUsableAtTilt(GROUND_MAX_TILT_DEG + 0.01)).toBe(false)
    expect(groundUsableAtTilt(-GROUND_MAX_TILT_DEG - 0.01)).toBe(false)
    expect(groundUsableAtTilt(-90)).toBe(false)
    expect(groundUsableAtTilt(Number.NaN)).toBe(false)
    expect(groundUsableAtTilt(Number.POSITIVE_INFINITY)).toBe(false)
  })
})
