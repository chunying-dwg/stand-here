// Bộ nhận diện người chạy NATIVE (react-native-fast-tflite): mô hình EfficientDet-Lite0 nằm sẵn trong gói app (assets/models), không tải gì qua mạng
// và không cần WebView. Giao diện giữ nguyên như bản WebView cũ (`status / error / element / detect / isReady`), nên phần còn lại của app không đổi.
// Trên web (bản demo, test trình duyệt) không có mô-đun native nên báo "unsupported" và app chạy như khi chưa có tính năng này.

import { type ReactElement, useCallback, useRef } from "react"
import type { ModelSource } from "react-native-fast-tflite"
import { memoizeLoader } from "../native/memoize-loader"
import { SingleFlight } from "../native/single-flight"
import { type NativeModelStatus, useNativeModel } from "../native/use-native-model"
import { describeDetectorProblem, type DetectorModel, detectJpeg } from "./native-detector"
import type { PersonBox } from "./protocol"

export type DetectorStatus = NativeModelStatus

export type PersonDetector = {
  readonly status: DetectorStatus
  /** Lý do lần nạp gần nhất thất bại; null nếu không có lỗi. */
  readonly error: string | null
  /** Luôn null: bộ nhận diện native không có phần tử giao diện. Giữ lại để màn hình không phải đổi. */
  readonly element: ReactElement | null
  /** Gửi ảnh JPEG (base64) đi nhận diện. Từ chối khi lỗi, quá hạn hoặc đang bận. Chỉ gọi khi `isReady()`. */
  readonly detect: (imageBase64: string) => Promise<readonly PersonBox[]>
  /** Sẵn sàng nhận ảnh: mô hình đã nạp VÀ không còn bận với một lần chạy trước. Ổn định qua các lần render: dùng được trong vòng lặp mà không phải nạp lại hiệu ứng. */
  readonly isReady: () => boolean
}

/** Một lần suy luận quá hạn thì từ chối: điện thoại chậm thì vòng lặp không được chờ mãi. */
export const DETECT_TIMEOUT_MS = 8000

/** Mô hình nằm trong gói app. `tflite` phải có trong `assetExts` của metro.config.cjs. */
const MODEL_ASSET: ModelSource = require("../../assets/models/efficientdet-lite0-person-int8.tflite")

async function loadDetectorModelOnce(): Promise<DetectorModel> {
  // Nạp muộn: mô-đun native chỉ được động tới khi thật sự cần (không bao giờ trên web).
  const { loadTensorflowModel } =
    require("react-native-fast-tflite") as typeof import("react-native-fast-tflite")
  const model = await loadTensorflowModel(MODEL_ASSET, [])
  const problem = describeDetectorProblem(model)
  if (problem !== null) throw new Error(problem)
  return model
}

/** Nạp đúng một lần cho cả app: `preloadModels()` lúc mở app và hook ở màn hình camera dùng chung. */
export const preloadDetectorModel = memoizeLoader(loadDetectorModelOnce)

export function usePersonDetector(enabled: boolean): PersonDetector {
  const { status, error, modelRef } = useNativeModel(enabled, preloadDetectorModel)
  const flightRef = useRef(
    new SingleFlight(DETECT_TIMEOUT_MS, "Nhận diện quá hạn", "Bộ nhận diện đang bận")
  )

  const detect = useCallback(
    (imageBase64: string): Promise<readonly PersonBox[]> => {
      const model = modelRef.current
      if (model === null) return Promise.reject(new Error("Bộ nhận diện chưa sẵn sàng"))
      return flightRef.current.run(() => detectJpeg(model, imageBase64))
    },
    [modelRef]
  )

  const isReady = useCallback(
    () => modelRef.current !== null && !flightRef.current.busy,
    [modelRef]
  )

  return { status, error, element: null, detect, isReady }
}
