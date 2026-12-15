import { describe, expect, test } from "bun:test"
import { base64ToBytes } from "../capture/base64"
import { MODEL_SIDE, NUM_CLASSES, SEGMENT_MATH_SOURCE } from "./segment-math"

// Nạp CHÍNH chuỗi mã mà trang WebView nhúng, để cái được kiểm là cái được chạy.
type Math = {
  toInt8Input(rgba: ArrayLike<number>, side: number): Int8Array
  labelsToBytes(
    labels: ArrayLike<number>,
    sw: number,
    sh: number,
    gw: number,
    gh: number
  ): Uint8Array
  bytesToBase64(bytes: Uint8Array): string
}
const m = new Function(
  `${SEGMENT_MATH_SOURCE}; return { toInt8Input, labelsToBytes, bytesToBase64 }`
)() as Math

describe("hằng số của mô hình", () => {
  test("đầu vào 512×512, 32 lớp (đúng với tệp đã ghim và bảng DEEPLAB_ADE20K_32)", () => {
    expect(MODEL_SIDE).toBe(512)
    expect(NUM_CLASSES).toBe(32)
  })
})

describe("toInt8Input", () => {
  // Ảnh 2×2: R, G, B, trắng; alpha khác nhau để chắc chắn bị bỏ.
  const rgba = [255, 0, 0, 10, 0, 255, 0, 20, 0, 0, 255, 30, 255, 255, 255, 40]
  const out = m.toInt8Input(rgba, 2)

  test("NHWC: mỗi điểm 3 giá trị liền nhau (R, G, B), alpha bị bỏ", () => {
    expect(out).toBeInstanceOf(Int8Array)
    expect(out.length).toBe(12)
    expect(Array.from(out.slice(0, 3))).toEqual([127, -128, -128]) // điểm đỏ
    expect(Array.from(out.slice(3, 6))).toEqual([-128, 127, -128]) // điểm lục
    expect(Array.from(out.slice(6, 9))).toEqual([-128, -128, 127]) // điểm lam
    expect(Array.from(out.slice(9, 12))).toEqual([127, 127, 127]) // điểm trắng
  })

  test("trừ 128 đúng ở giữa dải: 128 → 0, 0 → −128, 255 → 127", () => {
    expect(Array.from(m.toInt8Input([128, 0, 255, 255], 1))).toEqual([0, -128, 127])
  })

  test("ảnh ngắn hơn cỡ khai báo thì ném lỗi", () => {
    expect(() => m.toInt8Input([1, 2, 3, 4], 2)).toThrow()
  })
})

describe("labelsToBytes", () => {
  test("cùng cỡ: giữ nguyên", () => {
    expect(Array.from(m.labelsToBytes([0, 5, 22, 31], 2, 2, 2, 2))).toEqual([0, 5, 22, 31])
  })

  test("co lưới lấy điểm GIỮA ô (không trung bình): 4×4 → 2×2 lấy cột / hàng 1 và 3", () => {
    const source = Array.from({ length: 16 }, (_, i) => i) // giá trị = hàng*4 + cột
    expect(Array.from(m.labelsToBytes(source, 4, 4, 2, 2))).toEqual([5, 7, 13, 15])
  })

  test("không trộn nhãn: một ô lấy đúng một nhãn có trong nguồn", () => {
    const source = [3, 3, 22, 22, 3, 3, 22, 22, 3, 3, 22, 22, 3, 3, 22, 22]
    const out = Array.from(m.labelsToBytes(source, 4, 4, 1, 1))
    expect([3, 22]).toContain(out[0] as number)
  })

  test("phóng to (lưới lớn hơn nguồn): mỗi ô lấy ô nguồn chứa nó", () => {
    expect(Array.from(m.labelsToBytes([1, 2], 2, 1, 4, 1))).toEqual([1, 1, 2, 2])
    expect(Array.from(m.labelsToBytes([1, 2], 1, 2, 1, 4))).toEqual([1, 1, 2, 2])
  })

  test("đầu ra dạng số thực được làm tròn về chỉ số lớp", () => {
    expect(Array.from(m.labelsToBytes([2.9999, 21.2, 0.4, 7.5], 2, 2, 2, 2))).toEqual([3, 21, 0, 8])
  })

  test("chỉ số ngoài 0..31 (đầu ra hỏng) hoặc không phải số thì về lớp 0, không bao giờ thành lớp lạ", () => {
    expect(Array.from(m.labelsToBytes([-1, 32, Number.NaN, 31], 2, 2, 2, 2))).toEqual([0, 0, 0, 31])
    expect(
      Array.from(m.labelsToBytes([255, 1000, Number.POSITIVE_INFINITY, 0], 2, 2, 2, 2))
    ).toEqual([0, 0, 0, 0])
  })

  test("kiểu và độ dài đầu ra là Uint8Array gw×gh", () => {
    const out = m.labelsToBytes(new Float32Array(512 * 512), 512, 512, 96, 128)
    expect(out).toBeInstanceOf(Uint8Array)
    expect(out.length).toBe(96 * 128)
  })

  test("độ dài đầu vào không khớp sw×sh thì ném lỗi", () => {
    expect(() => m.labelsToBytes([1, 2, 3], 2, 2, 2, 2)).toThrow()
  })
})

describe("bytesToBase64", () => {
  test("vòng đi vòng lại với base64ToBytes, kể cả mảng dài hơn một khối 0x8000", () => {
    for (const n of [0, 1, 2, 3, 100, 0x8000, 0x8001, 96 * 128]) {
      const bytes = new Uint8Array(n)
      for (let i = 0; i < n; i++) bytes[i] = (i * 31 + 7) % 256
      expect(Array.from(base64ToBytes(m.bytesToBase64(bytes)))).toEqual(Array.from(bytes))
    }
  })
})
