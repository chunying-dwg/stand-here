// Phân vùng ảnh bằng mô hình TFLite chạy native (react-native-fast-tflite), mô hình nằm sẵn trong gói app: không tải gì qua mạng.
// Thuần TypeScript, không phụ thuộc React Native: mô hình được đưa vào qua giao diện `SegmentModel` nên test được bằng mô hình giả.

import { decode } from "jpeg-js"
import { base64ToBytes } from "../capture/base64"
import type { LabelGrid } from "../engine"
import { labelsToBytes, MODEL_SIDE, resizeBilinearRgba, toInt8Input } from "./native-segment-math"

/** Phần của một mô hình TFLite mà code này dùng (khớp với `TfliteModel` của react-native-fast-tflite). */
export type SegmentModel = {
  readonly inputs: readonly { readonly dataType: string; readonly shape: readonly number[] }[]
  readonly outputs: readonly { readonly dataType: string; readonly shape: readonly number[] }[]
  readonly run: (input: ArrayBuffer[]) => Promise<ArrayBuffer[]>
}

/** Cỡ lưới tối đa xin được: engine chỉ dùng lưới cỡ khung xám (96×128). */
export const MAX_GRID_SIDE = 512

const sameShape = (shape: readonly number[], expected: readonly number[]) =>
  shape.length === expected.length && shape.every((n, i) => n === expected[i])
const show = (tensor: { readonly dataType: string; readonly shape: readonly number[] }) =>
  `${tensor.dataType}[${tensor.shape.join(",")}]`

/**
 * Mô hình nạp lên có đúng là DeepLabV3+ ADE20K đã ghim không (vào int8 [1,512,512,3], ra float32 [1,512,512])? null nếu đúng;
 * không thì một câu nói rõ nhận được gì, để lỗi hiện trên màn hình đủ cho người sửa lỗi đọc.
 */
export function describeModelProblem(
  model: Pick<SegmentModel, "inputs" | "outputs">
): string | null {
  const input = model.inputs[0]
  const output = model.outputs[0]
  if (model.inputs.length !== 1 || input === undefined)
    return `mô hình phân vùng phải có 1 đầu vào, nhận ${model.inputs.length}`
  if (model.outputs.length !== 1 || output === undefined)
    return `mô hình phân vùng phải có 1 đầu ra, nhận ${model.outputs.length}`
  if (input.dataType !== "int8" || !sameShape(input.shape, [1, MODEL_SIDE, MODEL_SIDE, 3]))
    return `đầu vào mô hình phải là int8[1,${MODEL_SIDE},${MODEL_SIDE},3], nhận ${show(input)}`
  if (output.dataType !== "float32" || !sameShape(output.shape, [1, MODEL_SIDE, MODEL_SIDE]))
    return `đầu ra mô hình phải là float32[1,${MODEL_SIDE},${MODEL_SIDE}], nhận ${show(output)}`
  return null
}

/** Ảnh JPEG (base64) -> lưới nhãn `gridWidth × gridHeight`. Ảnh bị kéo giãn về 512×512 (không giữ tỉ lệ), đúng như lúc xác nhận bảng lớp. */
export async function segmentJpeg(
  model: SegmentModel,
  imageBase64: string,
  gridWidth: number,
  gridHeight: number
): Promise<LabelGrid> {
  if (
    !Number.isInteger(gridWidth) ||
    !Number.isInteger(gridHeight) ||
    gridWidth < 1 ||
    gridHeight < 1 ||
    gridWidth > MAX_GRID_SIDE ||
    gridHeight > MAX_GRID_SIDE
  )
    throw new Error(`cỡ lưới không hợp lệ: ${gridWidth}×${gridHeight}`)
  const image = decode(base64ToBytes(imageBase64), { useTArray: true, formatAsRGBA: true })
  const rgba = resizeBilinearRgba(image.data, image.width, image.height, MODEL_SIDE, MODEL_SIDE)
  const input = toInt8Input(rgba, MODEL_SIDE)
  const outputs = await model.run([input.buffer as ArrayBuffer])
  const raw = outputs[0]
  if (raw === undefined) throw new Error("mô hình không trả đầu ra nào")
  if (raw.byteLength !== MODEL_SIDE * MODEL_SIDE * 4)
    throw new Error(`đầu ra có ${raw.byteLength} byte, cần ${MODEL_SIDE * MODEL_SIDE * 4}`)
  const labels = labelsToBytes(new Float32Array(raw), MODEL_SIDE, MODEL_SIDE, gridWidth, gridHeight)
  return { width: gridWidth, height: gridHeight, labels }
}
