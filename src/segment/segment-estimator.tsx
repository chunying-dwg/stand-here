// Bộ phân vùng ảnh chạy NATIVE (react-native-fast-tflite): mô hình DeepLabV3+ ADE20K nằm sẵn trong gói app (assets/models), không tải gì qua mạng
// và không cần WebView. Giao diện giữ nguyên như bản WebView cũ (`status / error / element / segment / isReady`), nên phần còn lại của app không đổi.
// Trên web (bản demo, test trình duyệt) không có mô-đun native nên báo "unsupported" và app chạy như khi chưa có tính năng này.

import { type ReactElement, useCallback, useRef } from "react"
import type { ModelSource } from "react-native-fast-tflite"
import type { LabelGrid } from "../engine"
import { memoizeLoader } from "../native/memoize-loader"
import { SingleFlight } from "../native/single-flight"
import { type NativeModelStatus, useNativeModel } from "../native/use-native-model"
import { describeModelProblem, type SegmentModel, segmentJpeg } from "./native-segmenter"

export type SegmentStatus = NativeModelStatus

export type Segmenter = {
  readonly status: SegmentStatus
  /** Lý do lần nạp gần nhất thất bại; null nếu không có lỗi. */
  readonly error: string | null
  /** Luôn null: bộ phân vùng native không có phần tử giao diện. Giữ lại để màn hình không phải đổi. */
  readonly element: ReactElement | null
  /** Gửi ảnh JPEG (base64) đi phân vùng; trả lưới nhãn `gridWidth × gridHeight`. Từ chối khi lỗi, quá hạn hoặc đang bận. Chỉ gọi khi `isReady()`. */
  readonly segment: (
    imageBase64: string,
    gridWidth: number,
    gridHeight: number
  ) => Promise<LabelGrid>
  /** Sẵn sàng nhận ảnh: mô hình đã nạp VÀ không còn bận với một lần chạy trước. Ổn định qua các lần render. */
  readonly isReady: () => boolean
}

/** Một lần suy luận quá hạn thì từ chối. Rộng tay vì chưa đo trên điện thoại thật (trên Mac chạy WASM ~0,2 s). */
export const SEGMENT_TIMEOUT_MS = 15000

/** Mô hình nằm trong gói app. `tflite` phải có trong `assetExts` của metro.config.cjs. */
const MODEL_ASSET: ModelSource = require("../../assets/models/deeplabv3-ade20k32-int8.tflite")

async function loadSegmentModelOnce(): Promise<SegmentModel> {
  // Nạp muộn: mô-đun native chỉ được động tới khi thật sự cần (không bao giờ trên web).
  const { loadTensorflowModel } =
    require("react-native-fast-tflite") as typeof import("react-native-fast-tflite")
  const model = await loadTensorflowModel(MODEL_ASSET, [])
  const problem = describeModelProblem(model)
  if (problem !== null) throw new Error(problem)
  return model
}

/** Nạp đúng một lần cho cả app: `preloadModels()` lúc mở app và hook ở màn hình camera dùng chung. */
export const preloadSegmentModel = memoizeLoader(loadSegmentModelOnce)

export function useSegmenter(enabled: boolean): Segmenter {
  const { status, error, modelRef } = useNativeModel(enabled, preloadSegmentModel)
  const flightRef = useRef(
    new SingleFlight(SEGMENT_TIMEOUT_MS, "Phân vùng ảnh quá hạn", "Bộ phân vùng đang bận")
  )

  const segment = useCallback(
    (imageBase64: string, gridWidth: number, gridHeight: number): Promise<LabelGrid> => {
      const model = modelRef.current
      if (model === null) return Promise.reject(new Error("Bộ phân vùng chưa sẵn sàng"))
      return flightRef.current.run(() => segmentJpeg(model, imageBase64, gridWidth, gridHeight))
    },
    [modelRef]
  )

  const isReady = useCallback(
    () => modelRef.current !== null && !flightRef.current.busy,
    [modelRef]
  )

  return { status, error, element: null, segment, isReady }
}
