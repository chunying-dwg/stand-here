import { describe, expect, test } from "bun:test"
import { decode } from "jpeg-js"
import { base64ToBytes } from "../capture/base64"
import { NATIVE_INPUT_GOLDEN } from "./fixtures/native-golden"
import { labelsToBytes, MODEL_SIDE, resizeBilinearRgba, toInt8Input } from "./native-segment-math"
import { SEGMENT_MATH_SOURCE } from "./segment-math"

/** Nạp chính đoạn mã nhúng vào trang WebView, để so với bản chạy trong app. */
const page = new Function(`${SEGMENT_MATH_SOURCE}; return { toInt8Input, labelsToBytes }`)() as {
  toInt8Input: (rgba: Uint8Array, side: number) => Int8Array
  labelsToBytes: (
    labels: ArrayLike<number>,
    sw: number,
    sh: number,
    gw: number,
    gh: number
  ) => Uint8Array
}

function rgbaOf(width: number, height: number, fill: (x: number, y: number, c: number) => number) {
  const out = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      for (let c = 0; c < 4; c++) out[(y * width + x) * 4 + c] = fill(x, y, c)
  return out
}

describe("resizeBilinearRgba", () => {
  test("cùng cỡ: trả lại đúng ảnh gốc", () => {
    const src = rgbaOf(5, 4, (x, y, c) => (x * 31 + y * 17 + c * 7) % 256)
    expect(resizeBilinearRgba(src, 5, 4, 5, 4)).toEqual(src)
  })

  test("ảnh một màu: phóng to vẫn một màu, mọi kênh", () => {
    const src = rgbaOf(3, 3, (_x, _y, c) => [10, 120, 240, 255][c] as number)
    const out = resizeBilinearRgba(src, 3, 3, 8, 8)
    for (let i = 0; i < 64; i++)
      expect([...out.slice(i * 4, i * 4 + 4)]).toEqual([10, 120, 240, 255])
  })

  test("dải chuyển đen -> trắng theo chiều ngang: tăng dần, không vượt khoảng, hai mép giữ nguyên", () => {
    const src = rgbaOf(2, 1, (x) => (x === 0 ? 0 : 255))
    const out = resizeBilinearRgba(src, 2, 1, 8, 1)
    const row = Array.from({ length: 8 }, (_, x) => out[x * 4] as number)
    expect(row[0]).toBe(0)
    expect(row[7]).toBe(255)
    for (let x = 1; x < 8; x++)
      expect(row[x] as number).toBeGreaterThanOrEqual(row[x - 1] as number)
  })

  test("cỡ không hợp lệ hoặc thiếu byte thì ném lỗi", () => {
    expect(() => resizeBilinearRgba(new Uint8Array(4), 0, 1, 2, 2)).toThrow()
    expect(() => resizeBilinearRgba(new Uint8Array(4), 1, 1, 0, 2)).toThrow()
    expect(() => resizeBilinearRgba(new Uint8Array(3), 1, 1, 2, 2)).toThrow()
  })
})

describe("khớp với đoạn mã của trang WebView", () => {
  test("toInt8Input cho đúng kết quả trên ảnh ngẫu nhiên giả", () => {
    const rgba = rgbaOf(16, 16, (x, y, c) => (x * 13 + y * 29 + c * 71) % 256)
    expect(toInt8Input(rgba, 16)).toEqual(page.toInt8Input(rgba, 16))
  })

  test("labelsToBytes cho đúng kết quả, kể cả chỉ số lớp ngoài khoảng và số lẻ", () => {
    const labels = new Float32Array(64 * 64)
    for (let i = 0; i < labels.length; i++) labels[i] = ((i * 7) % 40) - 3 + (i % 3) * 0.2
    expect(labelsToBytes(labels, 64, 64, 12, 16)).toEqual(
      page.labelsToBytes(labels, 64, 64, 12, 16)
    )
  })

  test("labelsToBytes: sai độ dài thì ném lỗi; chỉ số ngoài 0..31 thành lớp 0", () => {
    expect(() => labelsToBytes(new Float32Array(5), 2, 2, 1, 1)).toThrow()
    const out = labelsToBytes(new Float32Array([99, -4, 31, 5]), 2, 2, 2, 2)
    expect([...out]).toEqual([0, 0, 31, 5])
  })
})

describe("đầu vào mô hình so với script Python đã xác nhận bảng lớp", () => {
  for (const [name, golden] of Object.entries(NATIVE_INPUT_GOLDEN)) {
    test(`${name}: giải mã JPEG -> phóng 512×512 -> int8 khớp trong sai số của bộ giải mã`, () => {
      const image = decode(base64ToBytes(golden.jpeg), { useTArray: true, formatAsRGBA: true })
      expect([image.width, image.height]).toEqual([240, 320])
      const rgba = resizeBilinearRgba(image.data, image.width, image.height, MODEL_SIDE, MODEL_SIDE)
      const input = toInt8Input(rgba, MODEL_SIDE)
      // Python lấy mỗi điểm thứ 16 theo cả hai chiều, bắt đầu từ điểm 8, thứ tự NHWC.
      const sampled: number[] = []
      for (let y = 8; y < MODEL_SIDE; y += 16)
        for (let x = 8; x < MODEL_SIDE; x += 16)
          for (let c = 0; c < 3; c++) sampled.push(input[(y * MODEL_SIDE + x) * 3 + c] as number)
      expect(sampled).toHaveLength(golden.input.length)
      let sum = 0
      let max = 0
      let large = 0
      for (let i = 0; i < sampled.length; i++) {
        const d = Math.abs((sampled[i] as number) - (golden.input[i] as number))
        sum += d
        if (d > max) max = d
        if (d > 6) large++
      }
      // jpeg-js và libjpeg (PIL) khác nhau ở phép nội suy sắc độ và làm tròn IDCT: đo thật trung bình lệch ~0,6–0,8 bậc, vài điểm (≤0,4%) lệch tới 15 ở cạnh màu sắc nét.
      // Lệch trung bình lớn hoặc nhiều điểm lệch mạnh mới là sai thuật toán (đảo kênh, lệch nửa ô, sai hệ số).
      expect(sum / sampled.length).toBeLessThan(1.5)
      expect(large / sampled.length).toBeLessThan(0.01)
      expect(max).toBeLessThan(32)
    })
  }
})
