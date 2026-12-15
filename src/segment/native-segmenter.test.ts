import { describe, expect, test } from "bun:test"
import { MODEL_SIDE } from "./native-segment-math"
import { NATIVE_INPUT_GOLDEN } from "./fixtures/native-golden"
import { describeModelProblem, type SegmentModel, segmentJpeg } from "./native-segmenter"

const GOOD = {
  inputs: [{ dataType: "int8", shape: [1, MODEL_SIDE, MODEL_SIDE, 3] }],
  outputs: [{ dataType: "float32", shape: [1, MODEL_SIDE, MODEL_SIDE] }],
}
const jpeg = Object.values(NATIVE_INPUT_GOLDEN)[0]?.jpeg as string

/** Mô hình giả: ghi lại đầu vào và trả về lớp `label` ở mọi ô. */
function fakeModel(label: number, seen: ArrayBuffer[][] = []): SegmentModel {
  return {
    ...GOOD,
    run: async (input) => {
      seen.push(input)
      return [new Float32Array(MODEL_SIDE * MODEL_SIDE).fill(label).buffer as ArrayBuffer]
    },
  }
}

describe("describeModelProblem", () => {
  test("mô hình đúng: không có vấn đề", () => {
    expect(describeModelProblem(GOOD)).toBeNull()
  })

  test("sai kiểu hoặc sai cỡ đầu vào: nói rõ đã nhận gì", () => {
    expect(
      describeModelProblem({ ...GOOD, inputs: [{ dataType: "float32", shape: [1, MODEL_SIDE, MODEL_SIDE, 3] }] })
    ).toContain("float32[1,512,512,3]")
    expect(
      describeModelProblem({ ...GOOD, inputs: [{ dataType: "int8", shape: [1, 256, 256, 3] }] })
    ).toContain("int8[1,256,256,3]")
  })

  test("sai đầu ra hoặc sai số lượng tensor", () => {
    expect(
      describeModelProblem({ ...GOOD, outputs: [{ dataType: "int8", shape: [1, MODEL_SIDE, MODEL_SIDE] }] })
    ).toContain("int8[1,512,512]")
    expect(describeModelProblem({ ...GOOD, outputs: [] })).toContain("1 đầu ra")
    expect(describeModelProblem({ ...GOOD, inputs: [] })).toContain("1 đầu vào")
  })
})

describe("segmentJpeg", () => {
  test("gửi đúng một tensor int8 512×512×3 và trả lưới nhãn đúng cỡ xin", async () => {
    const seen: ArrayBuffer[][] = []
    const grid = await segmentJpeg(fakeModel(12, seen), jpeg, 96, 128)
    expect(seen).toHaveLength(1)
    expect(seen[0]).toHaveLength(1)
    expect(seen[0]?.[0]?.byteLength).toBe(MODEL_SIDE * MODEL_SIDE * 3)
    expect([grid.width, grid.height]).toEqual([96, 128])
    expect(grid.labels).toHaveLength(96 * 128)
    expect(new Set(grid.labels)).toEqual(new Set([12]))
  })

  test("đầu ra sai độ dài thì báo lỗi, không trả lưới sai", async () => {
    const model: SegmentModel = { ...GOOD, run: async () => [new ArrayBuffer(8)] }
    await expect(segmentJpeg(model, jpeg, 96, 128)).rejects.toThrow("đầu ra có 8 byte")
  })

  test("mô hình không trả gì thì báo lỗi", async () => {
    const model: SegmentModel = { ...GOOD, run: async () => [] }
    await expect(segmentJpeg(model, jpeg, 96, 128)).rejects.toThrow("không trả đầu ra")
  })

  test("cỡ lưới không hợp lệ bị từ chối trước khi chạy mô hình", async () => {
    const seen: ArrayBuffer[][] = []
    await expect(segmentJpeg(fakeModel(0, seen), jpeg, 0, 128)).rejects.toThrow("cỡ lưới")
    await expect(segmentJpeg(fakeModel(0, seen), jpeg, 96, 600)).rejects.toThrow("cỡ lưới")
    expect(seen).toHaveLength(0)
  })

  test("ảnh không phải JPEG thì báo lỗi", async () => {
    await expect(segmentJpeg(fakeModel(0), "AAAA", 96, 128)).rejects.toThrow()
  })
})
