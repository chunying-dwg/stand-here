// Chạy hai mô hình (độ sâu, phân vùng) MỘT lần trên ảnh nền. Khác vòng camera (chạy thưa lặp đi lặp lại, bù chuyển động): ảnh tĩnh nên mỗi mô hình chỉ cần một kết quả.
//
// Mô hình có thể chưa sẵn sàng lúc người dùng chọn ảnh (lần đầu phải tải mã WASM và mô hình qua mạng, vài chục MB), nên việc ĐỢI nằm ở đây chứ không ở giao diện:
// gợi ý đầu tiên hiện ngay bằng ánh sáng và bố cục, mô hình xong lúc nào thì cập nhật lúc đó. Mô hình nào không dùng được thì báo rõ lý do để giao diện nói thật
// (chạy trên web: không bao giờ có; tải hỏng hoặc quá hạn: gợi ý vẫn có nhưng không biết nước / sàn).
// Không phụ thuộc React: cổng vào là các hàm, nên test được bằng mô hình giả.

import type { LabelGrid } from "../engine"
import type { ImageCapture } from "../capture/image-frame"
import type { ClosenessGrid } from "./background-analysis"

/** Trạng thái của một bộ ước lượng, đúng như hook của nó báo (`useDepthEstimator` / `useSegmenter`). */
export type EstimatorStatus = "unsupported" | "loading" | "ready" | "failed"

/** Một mô hình nhìn từ đây: hỏi trạng thái, hỏi sẵn sàng, gửi ảnh đi. Các hàm đọc giá trị MỚI NHẤT mỗi lần gọi (trạng thái đổi theo thời gian). */
export type ModelPort<T> = {
  readonly status: () => EstimatorStatus
  readonly isReady: () => boolean
  readonly run: (imageBase64: string, gridWidth: number, gridHeight: number) => Promise<T>
  /** Lỗi gần nhất của lần nạp (chữ do trang WebView báo); null nếu không có. Để người dùng đọc được lý do khi mô hình không dùng được. */
  readonly error?: () => string | null
}

export type UnavailableReason = "unsupported" | "failed" | "timeout"

export type ModelOutcome<T> =
  | { readonly state: "pending" }
  | { readonly state: "done"; readonly grid: T }
  | {
      readonly state: "unavailable"
      readonly reason: UnavailableReason
      /** Lỗi kỹ thuật cụ thể (nếu biết), chỉ để hiển thị cho người dùng và người sửa lỗi. */
      readonly detail?: string
    }

function unavailable(
  reason: UnavailableReason,
  detail: string | null | undefined
): ModelOutcome<never> {
  return detail ? { state: "unavailable", reason, detail } : { state: "unavailable", reason }
}

export type BackgroundModelOutcomes = {
  readonly depth: ModelOutcome<ClosenessGrid>
  readonly labels: ModelOutcome<LabelGrid>
}

export const PENDING_MODELS: BackgroundModelOutcomes = {
  depth: { state: "pending" },
  labels: { state: "pending" },
}

/**
 * Cả hai mô hình đã có kết quả cuối cùng (xong, hoặc không dùng được)? Chưa thì engine không biết đâu là nước, đâu là sàn:
 * khung vẽ lúc đó chỉ dựa trên ánh sáng và bố cục nên hay rơi lên chỗ trống nhất, tức là TRỜI. Giao diện không vẽ khung cho tới khi đúng.
 */
export function modelsSettled({ depth, labels }: BackgroundModelOutcomes): boolean {
  return depth.state !== "pending" && labels.state !== "pending"
}

/** Thời gian thật (ms) của một mô hình trên máy này, để đọc ra khi chẩn đoán: chờ nạp (lần đầu gồm cả tải qua mạng) và chạy một lần (gồm cả chuyển ảnh sang WebView và nhận lưới về). */
export type ModelTiming = {
  readonly waitMs: number
  /** null khi mô hình chưa kịp chạy lần nào (hết hạn lúc còn đang nạp). */
  readonly runMs: number | null
}

export type ModelName = "depth" | "labels"

export type BackgroundPorts = {
  readonly depth: ModelPort<ClosenessGrid>
  readonly segment: ModelPort<LabelGrid>
}

export type RunOptions = {
  /** Đợi mô hình sẵn sàng tối đa chừng này (ms). Lần đầu phải tải vài chục MB nên rộng tay; quá hạn thì bỏ mô hình đó, gợi ý vẫn có. */
  readonly waitMs?: number
  readonly pollMs?: number
  /** Để test chạy không phải đợi thật. */
  readonly now?: () => number
  readonly sleep?: (ms: number) => Promise<void>
  /** Gọi một lần cho mỗi mô hình có kết quả cuối (xong, hết hạn hoặc lỗi), trừ khi đã hủy hoặc chạy trên web. */
  readonly onTiming?: (model: ModelName, timing: ModelTiming) => void
}

export const DEFAULT_WAIT_MS = 90_000
export const DEFAULT_POLL_MS = 250

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Đợi cho tới khi mô hình sẵn sàng, rồi gửi ảnh. Trả null nếu bị hủy (kết quả không còn ai cần). */
async function runModel<T>(
  port: ModelPort<T>,
  capture: ImageCapture,
  signal: AbortSignal,
  {
    waitMs = DEFAULT_WAIT_MS,
    pollMs = DEFAULT_POLL_MS,
    now = Date.now,
    sleep = realSleep,
  }: RunOptions,
  report: (timing: ModelTiming) => void
): Promise<ModelOutcome<T> | null> {
  const startedAt = now()
  const deadline = startedAt + waitMs
  for (;;) {
    if (signal.aborted) return null
    const status = port.status()
    // Trên web không có WebView: đợi cũng vô ích, nói ngay.
    if (status === "unsupported") return { state: "unavailable", reason: "unsupported" }
    if (status === "ready" && port.isReady()) break
    // "failed" vẫn đợi: bộ ước lượng tự nạp lại sau lỗi (tăng dần thời gian chờ). Chỉ khi hết hạn mới nói là hỏng.
    if (now() >= deadline) {
      report({ waitMs: now() - startedAt, runMs: null })
      return unavailable(status === "failed" ? "failed" : "timeout", port.error?.())
    }
    await sleep(pollMs)
  }
  const readyAt = now()
  try {
    const grid = await port.run(capture.detection.base64, capture.frame.width, capture.frame.height)
    if (signal.aborted) return null
    report({ waitMs: readyAt - startedAt, runMs: now() - readyAt })
    return { state: "done", grid }
  } catch (error) {
    if (signal.aborted) return null
    report({ waitMs: readyAt - startedAt, runMs: now() - readyAt })
    return unavailable("failed", error instanceof Error ? error.message : String(error))
  }
}

/**
 * Chạy song song cả hai mô hình (hai WebView riêng, không chặn nhau), báo từng kết quả ngay khi có qua `onUpdate`.
 * Hủy bằng `signal` (đổi ảnh khác, thoát chế độ ảnh nền): từ đó không gọi `onUpdate` nữa. Hàm trả về khi cả hai đã xong hoặc đã hủy; không bao giờ ném.
 */
export async function runBackgroundModels(
  capture: ImageCapture,
  ports: BackgroundPorts,
  signal: AbortSignal,
  onUpdate: (patch: Partial<BackgroundModelOutcomes>) => void,
  options: RunOptions = {}
): Promise<void> {
  const reporter = (model: ModelName) => (timing: ModelTiming) => {
    if (!signal.aborted) options.onTiming?.(model, timing)
  }
  await Promise.all([
    runModel(ports.depth, capture, signal, options, reporter("depth")).then((outcome) => {
      if (outcome !== null && !signal.aborted) onUpdate({ depth: outcome })
    }),
    runModel(ports.segment, capture, signal, options, reporter("labels")).then((outcome) => {
      if (outcome !== null && !signal.aborted) onUpdate({ labels: outcome })
    }),
  ])
}
