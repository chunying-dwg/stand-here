import { describe, expect, test } from "bun:test"
import { decode } from "jpeg-js"
import { base64ToBytes } from "../capture/base64"
import { resizeBilinearRgba } from "../segment/native-segment-math"
import { DETECTOR_GOLDEN } from "./fixtures/native-golden"
import { describeDetectorProblem, type DetectorModel, detectJpeg } from "./native-detector"
import { DETECTOR_SIDE, decodePeople, toUint8Input } from "./native-detector-math"

const f32 = (values: readonly number[]) => new Float32Array(values)
const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-3)

describe("decodePeople", () => {
  test("giữ người đủ điểm, bỏ lớp khác và điểm thấp, kẹp khung vào ảnh", () => {
    // 4 khung: người 0,9 (hơi tràn ra ngoài ảnh), lớp 36 (không phải người), người 0,2 (thấp), người 0,5.
    const people = decodePeople(
      f32([-0.1, 0.2, 0.5, 0.6, 0, 0, 1, 1, 0.1, 0.1, 0.3, 0.3, 0.4, 0.4, 0.9, 0.8]),
      f32([0, 36, 0, 0]),
      f32([0.9, 0.95, 0.2, 0.5]),
      4
    )
    expect(people).toHaveLength(2)
    const [first, second] = people
    near(first?.box.x ?? -1, 0.2)
    near(first?.box.y ?? -1, 0) // ymin = -0,1 bị kẹp về 0
    near(first?.box.w ?? -1, 0.4)
    near(first?.box.h ?? -1, 0.5)
    near(first?.score ?? -1, 0.9)
    near(second?.score ?? -1, 0.5)
  })

  test("khung rỗng hoặc đảo ngược bị bỏ", () => {
    expect(decodePeople(f32([0.5, 0.5, 0.5, 0.9]), f32([0]), f32([0.9]), 1)).toEqual([])
    expect(decodePeople(f32([0.6, 0.6, 0.2, 0.2]), f32([0]), f32([0.9]), 1)).toEqual([])
  })

  test("count 0 hoặc âm: không có ai; count vượt 25 bị kẹp về 25", () => {
    expect(decodePeople(f32([]), f32([]), f32([]), 0)).toEqual([])
    expect(decodePeople(f32([]), f32([]), f32([]), -3)).toEqual([])
    const n = 25
    const boxes = new Float32Array(n * 4)
    for (let i = 0; i < n; i++) boxes.set([0, 0, 0.5, 0.5], i * 4)
    const people = decodePeople(boxes, new Float32Array(n), new Float32Array(n).fill(0.9), 99)
    expect(people).toHaveLength(10) // tối đa 10 người
  })

  test("đầu ra thiếu so với count thì ném lỗi", () => {
    expect(() => decodePeople(f32([0, 0, 1, 1]), f32([0, 0]), f32([0.9, 0.9]), 2)).toThrow("thiếu")
  })

  test("điểm NaN không bao giờ được coi là đủ điểm", () => {
    expect(decodePeople(f32([0, 0, 1, 1]), f32([0]), f32([Number.NaN]), 1)).toEqual([])
  })
})

describe("đầu ra thật của mô hình (do script Python tạo)", () => {
  const expectedPeople: Record<string, readonly [number, number, number, number, number][]> = {
    "football-match": [
      [0, 0.0405, 0.7466, 0.9581, 0.8516],
      [0.5373, 0.1299, 0.4627, 0.8332, 0.8164],
      [0.8448, 0.0659, 0.1482, 0.4042, 0.3516],
    ],
    airport: [],
    house: [],
  }
  for (const [name, golden] of Object.entries(DETECTOR_GOLDEN)) {
    test(`${name}: đọc đúng những người mà mô hình thấy`, () => {
      const people = decodePeople(golden.boxes, golden.classes, golden.scores, golden.count)
      const expected = expectedPeople[name] ?? []
      expect(people).toHaveLength(expected.length)
      for (const [i, [x, y, w, h, score]] of expected.entries()) {
        near(people[i]?.box.x ?? -1, x)
        near(people[i]?.box.y ?? -1, y)
        near(people[i]?.box.w ?? -1, w)
        near(people[i]?.box.h ?? -1, h)
        near(people[i]?.score ?? -1, score)
      }
    })
  }
})

describe("đầu vào mô hình so với script Python", () => {
  for (const [name, golden] of Object.entries(DETECTOR_GOLDEN)) {
    test(`${name}: giải mã JPEG -> kéo giãn 320×320 -> uint8 khớp trong sai số của bộ giải mã`, () => {
      const image = decode(base64ToBytes(golden.jpeg), { useTArray: true, formatAsRGBA: true })
      expect([image.width, image.height]).toEqual([240, 320])
      const rgba = resizeBilinearRgba(image.data, image.width, image.height, DETECTOR_SIDE, DETECTOR_SIDE)
      const input = toUint8Input(rgba, DETECTOR_SIDE)
      const sampled: number[] = []
      for (let y = 8; y < DETECTOR_SIDE; y += 16)
        for (let x = 8; x < DETECTOR_SIDE; x += 16)
          for (let c = 0; c < 3; c++) sampled.push(input[(y * DETECTOR_SIDE + x) * 3 + c] as number)
      expect(sampled).toHaveLength(golden.input.length)
      let sum = 0
      let large = 0
      for (let i = 0; i < sampled.length; i++) {
        const d = Math.abs((sampled[i] as number) - (golden.input[i] as number))
        sum += d
        if (d > 6) large++
      }
      // Cùng lý do với phân vùng: jpeg-js và libjpeg khác nhau vài bậc ở cạnh màu sắc nét. Đo thật: trung bình 0,6–1,2 bậc, ảnh nhiều chi tiết (football-match) có ~2% điểm lệch hơn 6 bậc.
      expect(sum / sampled.length).toBeLessThan(1.5)
      expect(large / sampled.length).toBeLessThan(0.03)
    })
  }
})

const GOOD_OUTPUT = (dataType = "float32") =>
  [
    { dataType, shape: [1, 25, 4] },
    { dataType, shape: [1, 25] },
    { dataType, shape: [1, 25] },
    { dataType, shape: [1] },
  ] as const
const GOOD = { inputs: [{ dataType: "uint8", shape: [1, 320, 320, 3] }], outputs: GOOD_OUTPUT() }

describe("describeDetectorProblem", () => {
  test("mô hình đúng: không có vấn đề", () => {
    expect(describeDetectorProblem(GOOD)).toBeNull()
  })

  test("sai đầu vào: nói rõ đã nhận gì", () => {
    expect(
      describeDetectorProblem({ ...GOOD, inputs: [{ dataType: "float32", shape: [1, 320, 320, 3] }] })
    ).toContain("float32[1,320,320,3]")
  })

  test("sai số lượng hoặc kiểu đầu ra: nói rõ đầu ra nào", () => {
    expect(describeDetectorProblem({ ...GOOD, outputs: GOOD.outputs.slice(0, 2) })).toContain("4 đầu ra")
    expect(describeDetectorProblem({ ...GOOD, outputs: GOOD_OUTPUT("int8") })).toContain("đầu ra 0")
    const swapped = [GOOD.outputs[1], GOOD.outputs[0], GOOD.outputs[2], GOOD.outputs[3]] as const
    expect(describeDetectorProblem({ ...GOOD, outputs: swapped })).toContain("đầu ra 0")
  })
})

describe("detectJpeg", () => {
  const jpeg = Object.values(DETECTOR_GOLDEN)[0]?.jpeg as string

  function modelReturning(boxes: number[], classes: number[], scores: number[], count: number, seen: ArrayBuffer[][] = []): DetectorModel {
    const pad = (a: number[], n: number) => Float32Array.from({ length: n }, (_, i) => a[i] ?? 0)
    return {
      ...GOOD,
      run: async (input) => {
        seen.push(input)
        return [
          pad(boxes, 100).buffer as ArrayBuffer,
          pad(classes, 25).buffer as ArrayBuffer,
          pad(scores, 25).buffer as ArrayBuffer,
          new Float32Array([count]).buffer as ArrayBuffer,
        ]
      },
    }
  }

  test("gửi đúng một tensor uint8 320×320×3 và trả người mà mô hình báo", async () => {
    const seen: ArrayBuffer[][] = []
    const people = await detectJpeg(modelReturning([0.1, 0.2, 0.7, 0.6], [0], [0.8], 1, seen), jpeg)
    expect(seen[0]?.[0]?.byteLength).toBe(DETECTOR_SIDE * DETECTOR_SIDE * 3)
    expect(people).toHaveLength(1)
    near(people[0]?.box.x ?? -1, 0.2)
    near(people[0]?.box.h ?? -1, 0.6)
  })

  test("mô hình trả thiếu đầu ra thì báo lỗi", async () => {
    const model: DetectorModel = { ...GOOD, run: async () => [new ArrayBuffer(4)] }
    await expect(detectJpeg(model, jpeg)).rejects.toThrow("cần 4")
  })

  test("ảnh không phải JPEG thì báo lỗi", async () => {
    await expect(detectJpeg(modelReturning([], [], [], 0), "AAAA")).rejects.toThrow()
  })
})
