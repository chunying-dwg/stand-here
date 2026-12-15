import { describe, expect, test } from "bun:test"
import { base64ToBytes } from "../capture/base64"
import { DEPTH_MATH_SOURCE, MODEL_INPUT_PIXELS, PATCH } from "./depth-math"

// Nạp CHÍNH chuỗi mã mà trang WebView nhúng, để cái được kiểm là cái được chạy.
type Math = {
  inputSizeFor(aspect: number): { width: number; height: number }
  toTensorData(rgba: ArrayLike<number>, w: number, h: number): Float32Array
  minMax(a: ArrayLike<number>): Float32Array
  boxDownsample(src: ArrayLike<number>, sw: number, sh: number, dw: number, dh: number): Float32Array
  gridToBytes(output: ArrayLike<number>, ow: number, oh: number, gw: number, gh: number): Uint8Array
  bytesToBase64(bytes: Uint8Array): string
}
const m = new Function(`${DEPTH_MATH_SOURCE}; return { inputSizeFor, toTensorData, minMax, boxDownsample, gridToBytes, bytesToBase64 }`)() as Math

describe("inputSizeFor", () => {
  test("ảnh 3:4 cho đúng 252×336 (cỡ đã đo ở prototype)", () => {
    expect(m.inputSizeFor(3 / 4)).toEqual({ width: 252, height: 336 })
  })

  test("vài tỉ lệ khác: 1:1, 9:16, 16:9, 4:3", () => {
    expect(m.inputSizeFor(1)).toEqual({ width: 294, height: 294 })
    expect(m.inputSizeFor(9 / 16)).toEqual({ width: 224, height: 392 })
    expect(m.inputSizeFor(16 / 9)).toEqual({ width: 392, height: 224 })
    expect(m.inputSizeFor(4 / 3)).toEqual({ width: 336, height: 252 })
  })

  test("mọi tỉ lệ từ 0,3 tới 3: cả hai chiều là bội của 14 và số điểm ảnh sát mức chuẩn (±12%)", () => {
    for (let aspect = 0.3; aspect <= 3; aspect += 0.01) {
      const { width, height } = m.inputSizeFor(aspect)
      expect(width % PATCH).toBe(0)
      expect(height % PATCH).toBe(0)
      expect(Math.abs((width * height) / MODEL_INPUT_PIXELS - 1)).toBeLessThan(0.12)
    }
  })

  test("tỉ lệ không hợp lệ (0, âm, NaN, vô cực) ném lỗi", () => {
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => m.inputSizeFor(bad)).toThrow()
  })

  test("tỉ lệ cực đoan vẫn cho chiều ≥ 14 (không về 0)", () => {
    const wide = m.inputSizeFor(100)
    expect(wide.width).toBeGreaterThanOrEqual(PATCH)
    expect(wide.height).toBeGreaterThanOrEqual(PATCH)
    const tall = m.inputSizeFor(0.001)
    expect(tall.width).toBeGreaterThanOrEqual(PATCH)
    expect(tall.height).toBeGreaterThanOrEqual(PATCH)
  })
})

describe("toTensorData", () => {
  // Ảnh 2×1: điểm 0 = (255, 0, 0), điểm 1 = (0, 128, 255); kênh alpha bị bỏ.
  const rgba = [255, 0, 0, 255, 0, 128, 255, 255]
  const out = m.toTensorData(rgba, 2, 1)

  test("xếp theo kênh (CHW): 3 kênh × 2 điểm", () => {
    expect(out.length).toBe(6)
  })

  test("giá trị đúng công thức ImageNet (x/255 − mean) / std, tính tay", () => {
    const expected = [
      (1 - 0.485) / 0.229, (0 - 0.485) / 0.229, // kênh R: điểm 0, điểm 1
      (0 - 0.456) / 0.224, (128 / 255 - 0.456) / 0.224, // kênh G
      (0 - 0.406) / 0.225, (1 - 0.406) / 0.225, // kênh B
    ]
    for (let i = 0; i < 6; i++) expect(out[i]).toBeCloseTo(expected[i] as number, 5)
  })

  test("ảnh ngắn hơn cỡ khai báo thì ném lỗi", () => {
    expect(() => m.toTensorData([1, 2, 3, 4], 2, 1)).toThrow()
  })
})

describe("minMax", () => {
  test("đưa về 0..1", () => {
    expect(Array.from(m.minMax([2, 4, 6]))).toEqual([0, 0.5, 1])
    expect(Array.from(m.minMax([-1, 0, 1]))).toEqual([0, 0.5, 1])
  })

  test("mảng hằng không sinh NaN (toàn 0)", () => {
    expect(Array.from(m.minMax([5, 5, 5]))).toEqual([0, 0, 0])
  })
})

describe("boxDownsample", () => {
  test("cùng cỡ: giữ nguyên", () => {
    expect(Array.from(m.boxDownsample([1, 2, 3, 4], 2, 2, 2, 2))).toEqual([1, 2, 3, 4])
  })

  test("trung bình theo ô: 4×2 → 2×1", () => {
    // ô trái: (1,2,5,6) → 3.5; ô phải: (3,4,7,8) → 5.5
    expect(Array.from(m.boxDownsample([1, 2, 3, 4, 5, 6, 7, 8], 4, 2, 2, 1))).toEqual([3.5, 5.5])
  })

  test("không chia hết: 3 → 2 theo cùng công thức với prototype (ô đầu 1 cột, ô sau 2 cột)", () => {
    expect(Array.from(m.boxDownsample([0, 3, 6], 3, 1, 2, 1))).toEqual([0, 4.5])
  })

  test("phóng to (đích lớn hơn nguồn) vẫn mỗi ô lấy ít nhất một ô nguồn", () => {
    expect(Array.from(m.boxDownsample([1, 2], 2, 1, 4, 1))).toEqual([1, 1, 2, 2])
  })

  test("phóng to theo chiều DỌC cũng mỗi ô lấy ít nhất một ô nguồn (không NaN)", () => {
    expect(Array.from(m.boxDownsample([1, 2], 1, 2, 1, 4))).toEqual([1, 1, 2, 2])
    expect(Array.from(m.boxDownsample([1, 2, 3, 4], 2, 2, 4, 4)).every(Number.isFinite)).toBe(true)
  })
})

describe("gridToBytes", () => {
  test("min–max rồi lượng tử hóa 0..255: [10,20,30,40] → [0,85,170,255]", () => {
    expect(Array.from(m.gridToBytes([10, 20, 30, 40], 2, 2, 2, 2))).toEqual([0, 85, 170, 255])
  })

  test("co về một ô: trung bình của dữ liệu đã min–max (0,5 → 128)", () => {
    expect(Array.from(m.gridToBytes([10, 20, 30, 40], 2, 2, 1, 1))).toEqual([Math.round(((0 + 1 / 3 + 2 / 3 + 1) / 4) * 255)])
  })

  test("khung phẳng (cùng một độ sâu) cho toàn 0, không NaN", () => {
    expect(Array.from(m.gridToBytes([7, 7, 7, 7], 2, 2, 2, 2))).toEqual([0, 0, 0, 0])
  })

  test("độ dài đầu ra không khớp ow×oh thì ném lỗi", () => {
    expect(() => m.gridToBytes([1, 2, 3], 2, 2, 2, 2)).toThrow()
  })

  test("số lớn hơn cũng nằm trong 0..255 (giá trị thô không giới hạn)", () => {
    const bytes = m.gridToBytes([-1000, 0, 5000, 1e6], 2, 2, 2, 2)
    for (const v of bytes) {
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThanOrEqual(255)
    }
    expect(bytes[0]).toBe(0)
    expect(bytes[3]).toBe(255)
  })
})

describe("bytesToBase64", () => {
  test("vòng đi vòng lại với base64ToBytes, kể cả mảng dài hơn một khối 0x8000", () => {
    for (const n of [0, 1, 2, 3, 100, 0x8000, 0x8001, 70000]) {
      const bytes = new Uint8Array(n)
      for (let i = 0; i < n; i++) bytes[i] = (i * 31 + 7) % 256
      expect(Array.from(base64ToBytes(m.bytesToBase64(bytes)))).toEqual(Array.from(bytes))
    }
  })
})
