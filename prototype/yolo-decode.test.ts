import { describe, expect, test } from "bun:test"
import { decodeDetections, letterbox, maskOnGrid } from "./yolo-decode"

const OPT = { numClasses: 3, numMasks: 2, confidence: 0.25, iou: 0.5, maxDetections: 10 }

/** Dựng đầu ra [4+nc+nm, A] từ danh sách anchor. */
function tensor(anchors: { box: [number, number, number, number]; scores: number[]; coeffs: number[] }[]): Float32Array {
  const A = anchors.length
  const out = new Float32Array((4 + OPT.numClasses + OPT.numMasks) * A)
  anchors.forEach((a, i) => {
    a.box.forEach((v, r) => (out[r * A + i] = v))
    a.scores.forEach((v, k) => (out[(4 + k) * A + i] = v))
    a.coeffs.forEach((v, j) => (out[(4 + OPT.numClasses + j) * A + i] = v))
  })
  return out
}

describe("letterbox", () => {
  test("ảnh dọc 480×640 vào khung 640: giữ nguyên cỡ, đệm hai bên", () => {
    expect(letterbox(480, 640)).toEqual({ size: 640, scale: 1, padX: 80, padY: 0 })
  })
  test("ảnh ngang 640×480: đệm trên dưới", () => {
    expect(letterbox(640, 480)).toEqual({ size: 640, scale: 1, padX: 0, padY: 80 })
  })
  test("ảnh lớn 1000×500 thu nhỏ 0,64", () => {
    const lb = letterbox(1000, 500)
    expect(lb.scale).toBeCloseTo(0.64, 6)
    expect(lb.padX).toBe(0)
    expect(lb.padY).toBe(160)
  })
})

describe("decodeDetections", () => {
  const lb = letterbox(480, 640) // padX 80
  test("đổi khung về tọa độ ảnh gốc và chuẩn hóa", () => {
    // Khung letterbox: tâm (320,320), rộng 240, cao 320  →  ảnh gốc x 120..360 - 80 = 40..280? tính: (320-120-80)=120 .. (320+120-80)=360
    const out = tensor([{ box: [320, 320, 240, 320], scores: [0.9, 0, 0], coeffs: [1, 2] }])
    const [d] = decodeDetections(out, 1, lb, 480, 640, OPT)
    expect(d?.classId).toBe(0)
    expect(d?.box.x).toBeCloseTo(120 / 480, 6)
    expect(d?.box.w).toBeCloseTo(240 / 480, 6)
    expect(d?.box.y).toBeCloseTo(160 / 640, 6)
    expect(d?.box.h).toBeCloseTo(320 / 640, 6)
    expect(Array.from(d?.coeffs ?? [])).toEqual([1, 2])
  })

  test("NMS: hai khung chồng lên nhau cùng lớp chỉ giữ khung điểm cao; khác lớp thì giữ cả hai", () => {
    const out = tensor([
      { box: [320, 320, 200, 300], scores: [0.9, 0, 0], coeffs: [0, 0] },
      { box: [324, 322, 200, 300], scores: [0.6, 0, 0], coeffs: [0, 0] },
      { box: [324, 322, 200, 300], scores: [0, 0.7, 0], coeffs: [0, 0] },
    ])
    const dets = decodeDetections(out, 3, lb, 480, 640, OPT)
    expect(dets.map((d) => d.classId)).toEqual([0, 1])
    expect(dets[0]?.score).toBeCloseTo(0.9, 5) // điểm đi qua Float32Array
    expect(dets[1]?.score).toBeCloseTo(0.7, 5)
  })

  test("điểm dưới ngưỡng bị loại; khung nằm hoàn toàn trong phần đệm bị bỏ; giới hạn số lượng", () => {
    const low = tensor([{ box: [320, 320, 100, 100], scores: [0.2, 0, 0], coeffs: [0, 0] }])
    expect(decodeDetections(low, 1, lb, 480, 640, OPT)).toEqual([])
    const inPad = tensor([{ box: [20, 320, 30, 100], scores: [0.9, 0, 0], coeffs: [0, 0] }])
    expect(decodeDetections(inPad, 1, lb, 480, 640, OPT)).toEqual([])
    const many = tensor(Array.from({ length: 5 }, (_, i) => ({ box: [150 + i * 100, 320, 40, 40] as [number, number, number, number], scores: [0.9 - i * 0.01, 0, 0], coeffs: [0, 0] })))
    expect(decodeDetections(many, 5, lb, 480, 640, { ...OPT, maxDetections: 2 })).toHaveLength(2)
  })

  test("đầu ra thiếu dữ liệu thì báo lỗi", () => {
    expect(() => decodeDetections(new Float32Array(3), 4, lb, 480, 640, OPT)).toThrow("thiếu dữ liệu")
  })
})

describe("maskOnGrid", () => {
  // nguyên mẫu 8×8 cho khung letterbox 32×32; kênh 0 dương ở nửa trái (cột 0..3), âm ở nửa phải
  const P = 8
  const lb = letterbox(32, 32, 32)
  const protos = new Float32Array(2 * P * P)
  for (let y = 0; y < P; y++) for (let x = 0; x < P; x++) protos[y * P + x] = x < 4 ? 5 : -5
  const det = (coeffs: number[]) => ({ classId: 0, score: 1, box: { x: 0, y: 0, w: 1, h: 1 }, coeffs: Float32Array.from(coeffs) })

  test("vùng dương của nguyên mẫu thành ô 1 trên lưới, vùng âm thành 0", () => {
    const g = maskOnGrid(det([1, 0]), protos, P, lb, 32, 32, 8, 8)
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) expect(g[y * 8 + x]).toBe(x < 4 ? 1 : 0)
  })

  test("hệ số âm đảo mặt nạ; chỉ ô nằm trong khung mới được tính", () => {
    const inv = maskOnGrid(det([-1, 0]), protos, P, lb, 32, 32, 8, 8)
    for (let x = 0; x < 8; x++) expect(inv[x]).toBe(x < 4 ? 0 : 1)
    const small = { ...det([1, 0]), box: { x: 0, y: 0, w: 0.25, h: 1 } }
    const g = maskOnGrid(small, protos, P, lb, 32, 32, 8, 8)
    expect(g.reduce((a, b) => a + b, 0)).toBe(2 * 8) // chỉ hai cột đầu, đủ 8 hàng
  })

  test("nguyên mẫu thiếu dữ liệu thì báo lỗi", () => {
    expect(() => maskOnGrid(det([1, 0]), new Float32Array(5), P, lb, 32, 32, 8, 8)).toThrow("thiếu dữ liệu")
  })
})
