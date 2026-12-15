// Chạy YOLO-seg (Ultralytics v8 / 11, ONNX) trên ảnh RGB và trả về lưới "mức chiếm chỗ".
import * as ort from "onnxruntime-node"
import type { RawImage } from "@huggingface/transformers"
import { decodeDetections, type Detection, letterbox, maskOnGrid } from "./yolo-decode"

export const COCO80 = [
  "person", "bicycle", "car", "motorcycle", "airplane", "bus", "train", "truck", "boat", "traffic light",
  "fire hydrant", "stop sign", "parking meter", "bench", "bird", "cat", "dog", "horse", "sheep", "cow",
  "elephant", "bear", "zebra", "giraffe", "backpack", "umbrella", "handbag", "tie", "suitcase", "frisbee",
  "skis", "snowboard", "sports ball", "kite", "baseball bat", "baseball glove", "skateboard", "surfboard",
  "tennis racket", "bottle", "wine glass", "cup", "fork", "knife", "spoon", "bowl", "banana", "apple",
  "sandwich", "orange", "broccoli", "carrot", "hot dog", "pizza", "donut", "cake", "chair", "couch",
  "potted plant", "bed", "dining table", "toilet", "tv", "laptop", "mouse", "remote", "keyboard",
  "cell phone", "microwave", "oven", "toaster", "sink", "refrigerator", "book", "clock", "vase",
  "scissors", "teddy bear", "hair drier", "toothbrush",
] as const
if (COCO80.length !== 80) throw new Error(`COCO80 phải có 80 lớp, đang có ${COCO80.length}`)

const SMALL = new Set(["tie", "frisbee", "sports ball", "kite", "baseball bat", "baseball glove", "bottle", "wine glass", "cup", "fork", "knife", "spoon", "bowl", "banana", "apple", "sandwich", "orange", "broccoli", "carrot", "hot dog", "pizza", "donut", "cake", "mouse", "remote", "keyboard", "cell phone", "book", "clock", "vase", "scissors", "toothbrush", "hair drier"])

/** Người chiếm hết; vật nhỏ chiếm ít; còn lại (đồ đạc, xe, thú) chiếm nhiều. YOLO không có lớp "nền" nên tường/sàn/trời mặc định là 0. */
export function occupancyOfClass(label: string): number {
  if (label === "person") return 1
  return SMALL.has(label) ? 0.4 : 0.8
}

export type YoloResult = {
  readonly detections: readonly Detection[]
  /** Mặt nạ 0/1 trên lưới gw×gh của từng vật thể, cùng thứ tự với `detections`. */
  readonly masks: readonly Uint8Array[]
  readonly occupancy: Float32Array
}

export class YoloSeg {
  private constructor(private readonly session: ort.InferenceSession) {}

  static async load(path: string): Promise<YoloSeg> {
    return new YoloSeg(await ort.InferenceSession.create(path))
  }

  /** `photo` là ảnh RGB; lưới kết quả gw×gh phủ toàn bộ ảnh. */
  async run(photo: RawImage, gw: number, gh: number, confidence = 0.25): Promise<YoloResult> {
    const size = 640
    const rgb = photo.channels === 3 ? photo : photo.rgb()
    const lb = letterbox(rgb.width, rgb.height, size)
    const input = new Float32Array(3 * size * size).fill(114 / 255) // đệm xám như Ultralytics
    const dstW = Math.round(rgb.width * lb.scale)
    const dstH = Math.round(rgb.height * lb.scale)
    const resized = lb.scale === 1 ? rgb : await rgb.resize(dstW, dstH)
    const plane = size * size
    for (let y = 0; y < dstH; y++) {
      for (let x = 0; x < dstW; x++) {
        const s = (y * dstW + x) * 3
        const d = (y + lb.padY) * size + (x + lb.padX)
        input[d] = (resized.data[s] as number) / 255
        input[plane + d] = (resized.data[s + 1] as number) / 255
        input[2 * plane + d] = (resized.data[s + 2] as number) / 255
      }
    }
    const names = this.session.outputNames
    const out = await this.session.run({ [this.session.inputNames[0] as string]: new ort.Tensor("float32", input, [1, 3, size, size]) })
    const det = out[names[0] as string] as ort.Tensor
    const protos = out[names[1] as string] as ort.Tensor
    const anchors = det.dims[2] as number
    const numMasks = protos.dims[1] as number
    const protoSize = protos.dims[2] as number
    const detections = decodeDetections(det.data as Float32Array, anchors, lb, rgb.width, rgb.height, {
      numClasses: (det.dims[1] as number) - 4 - numMasks,
      numMasks,
      confidence,
      iou: 0.45,
      maxDetections: 40,
    })
    const occupancy = new Float32Array(gw * gh)
    const masks: Uint8Array[] = []
    for (const d of detections) {
      const value = occupancyOfClass(COCO80[d.classId] ?? "unknown")
      const mask = maskOnGrid(d, protos.data as Float32Array, protoSize, lb, rgb.width, rgb.height, gw, gh)
      masks.push(mask)
      for (let i = 0; i < mask.length; i++) if (mask[i] === 1 && value > (occupancy[i] as number)) occupancy[i] = value
    }
    return { detections, masks, occupancy }
  }
}
