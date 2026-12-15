// Nhận diện người bằng mô hình TFLite chạy native (react-native-fast-tflite), mô hình nằm sẵn trong gói app: không tải gì qua mạng.
// Thuần TypeScript, không phụ thuộc React Native: mô hình được đưa vào qua giao diện `DetectorModel` nên test được bằng mô hình giả.

import { decode } from "jpeg-js"
import { base64ToBytes } from "../capture/base64"
import { resizeBilinearRgba } from "../segment/native-segment-math"
import {
  DETECTOR_MAX_RESULTS,
  DETECTOR_SIDE,
  decodePeople,
  toUint8Input,
} from "./native-detector-math"
import type { PersonBox } from "./protocol"

type TensorInfo = {
  readonly name?: string
  readonly dataType: string
  readonly shape: readonly number[]
}

/** Phần của một mô hình TFLite mà code này dùng (khớp với `TfliteModel` của react-native-fast-tflite). */
export type DetectorModel = {
  readonly inputs: readonly TensorInfo[]
  readonly outputs: readonly TensorInfo[]
  readonly run: (input: ArrayBuffer[]) => Promise<ArrayBuffer[]>
}

const sameShape = (shape: readonly number[], expected: readonly number[]) =>
  shape.length === expected.length && shape.every((n, i) => n === expected[i])
const show = (tensor: TensorInfo) => `${tensor.dataType}[${tensor.shape.join(",")}]`

/** Hình dạng đầu ra theo THỨ TỰ mô hình trả: boxes, classes, scores, count. */
const EXPECTED_OUTPUTS: readonly (readonly number[])[] = [
  [1, DETECTOR_MAX_RESULTS, 4],
  [1, DETECTOR_MAX_RESULTS],
  [1, DETECTOR_MAX_RESULTS],
  [1],
]

/**
 * Mô hình nạp lên có đúng là EfficientDet-Lite0 đã gắn hậu xử lý không (vào uint8 [1,320,320,3], bốn đầu ra float32 theo thứ tự boxes/classes/scores/count)?
 * null nếu đúng; không thì một câu nói rõ nhận được gì, để lỗi hiện trên màn hình đủ cho người sửa lỗi đọc.
 */
export function describeDetectorProblem(
  model: Pick<DetectorModel, "inputs" | "outputs">
): string | null {
  const input = model.inputs[0]
  if (model.inputs.length !== 1 || input === undefined)
    return `mô hình nhận diện phải có 1 đầu vào, nhận ${model.inputs.length}`
  if (input.dataType !== "uint8" || !sameShape(input.shape, [1, DETECTOR_SIDE, DETECTOR_SIDE, 3]))
    return `đầu vào mô hình phải là uint8[1,${DETECTOR_SIDE},${DETECTOR_SIDE},3], nhận ${show(input)}`
  if (model.outputs.length !== EXPECTED_OUTPUTS.length)
    return `mô hình nhận diện phải có ${EXPECTED_OUTPUTS.length} đầu ra, nhận ${model.outputs.length}`
  for (const [i, expected] of EXPECTED_OUTPUTS.entries()) {
    const output = model.outputs[i] as TensorInfo
    if (output.dataType !== "float32" || !sameShape(output.shape, expected))
      return `đầu ra ${i} của mô hình phải là float32[${expected.join(",")}], nhận ${show(output)}`
  }
  return null
}

/** Ảnh JPEG (base64) -> những người trong ảnh (khung chuẩn hóa 0..1 theo ảnh gửi vào). Ảnh bị kéo giãn về 320×320, nên khung chuẩn hóa dùng thẳng được. */
export async function detectJpeg(
  model: DetectorModel,
  imageBase64: string
): Promise<readonly PersonBox[]> {
  const image = decode(base64ToBytes(imageBase64), { useTArray: true, formatAsRGBA: true })
  const rgba = resizeBilinearRgba(image.data, image.width, image.height, DETECTOR_SIDE, DETECTOR_SIDE)
  const input = toUint8Input(rgba, DETECTOR_SIDE)
  const outputs = await model.run([input.buffer as ArrayBuffer])
  const [boxes, classes, scores, count] = outputs
  if (boxes === undefined || classes === undefined || scores === undefined || count === undefined)
    throw new Error(`mô hình trả ${outputs.length} đầu ra, cần 4`)
  return decodePeople(
    new Float32Array(boxes),
    new Float32Array(classes),
    new Float32Array(scores),
    new Float32Array(count)[0] ?? 0
  )
}
