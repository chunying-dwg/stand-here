// Phân tích một ảnh nền: đọc ảnh → các mô hình nhận nước / sàn / độ sâu chạy xong → mới vẽ khung, và chỉ khi nhận ra được mặt đất (xem run-models.ts, hasGroundEvidence).
// Đổi kiểu khung hoặc bố cục thì tính lại tức thì trên cùng kết quả mô hình (không chạy lại mô hình).

import { useEffect, useMemo, useRef, useState } from "react"
import type { ImageCapture } from "../capture/image-frame"
import { grabImage } from "../capture/grab-image"
import type { DepthEstimator } from "../depth/depth-estimator"
import { layoutTips, type Rect, type RuleStyle, type SceneGuide, type ShotStyle } from "../engine"
import type { Segmenter } from "../segment/segment-estimator"
import {
  analyzeBackground,
  type BackgroundModels,
  hasGroundEvidence,
  hasNoStandingPlace,
  NO_MODELS,
} from "./background-analysis"
import type { BackgroundPhase } from "./background-notes"
import type { PickedImage } from "./pick-background"
import {
  type BackgroundModelOutcomes,
  type BackgroundPorts,
  type ModelName,
  type ModelTiming,
  modelsSettled,
  PENDING_MODELS,
  runBackgroundModels,
} from "./run-models"

/** Thời gian thật của từng mô hình (chỉ để chẩn đoán trên màn hình); mô hình chưa có kết quả cuối thì chưa có mục. */
export type BackgroundTimings = Partial<Record<ModelName, ModelTiming>>

/** Ảnh nền đang dùng. `id` tăng mỗi lần chọn: chọn lại đúng ảnh cũ vẫn là một lần phân tích mới. */
export type BackgroundSource = PickedImage & { readonly id: number }

export type BackgroundSettings = {
  readonly shot: ShotStyle
  readonly rule: RuleStyle
  readonly depth: Pick<DepthEstimator, "status" | "estimate" | "isReady" | "error">
  readonly segmenter: Pick<Segmenter, "status" | "segment" | "isReady" | "error">
}

export type BackgroundState = {
  readonly phase: BackgroundPhase
  readonly error: string | null
  /** Tỉ lệ rộng/cao THẬT của ảnh (đo trên ảnh đã thu nhỏ, đã xoay theo EXIF); null khi chưa đọc xong. */
  readonly aspect: number | null
  /** Khung chỗ đứng (0..1 theo ảnh); null khi chưa đọc xong ảnh, mô hình nhận cảnh còn chạy, hoặc không nhận ra được mặt đất. */
  readonly rect: Rect | null
  /** Hình học cảnh mà bố cục dựa vào (đường dẫn, điểm tụ, trục…) hoặc hướng xoắn ốc, để vẽ chỉ dẫn; null khi không có khung hoặc bố cục là luật lưới. */
  readonly guide: SceneGuide | null
  /** Lời khuyên cho khung đang hiện: người đứng ở đâu trong bố cục này và vì sao, tránh gì (xem `layoutTips`). Rỗng khi không có khung. */
  readonly tips: readonly string[]
  /** Ảnh không có chỗ nào đứng được: khung chỉ để tham khảo (xem hasNoStandingPlace). */
  readonly noStandingPlace: boolean
  readonly models: BackgroundModelOutcomes
  readonly timings: BackgroundTimings
}

type Loaded = { readonly id: number; readonly capture: ImageCapture }
type Failed = { readonly id: number; readonly message: string }

export function useBackgroundAnalysis(
  source: BackgroundSource,
  { shot, rule, depth, segmenter }: BackgroundSettings
): BackgroundState {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [failed, setFailed] = useState<Failed | null>(null)
  const [models, setModels] = useState<BackgroundModelOutcomes>(PENDING_MODELS)
  const [timings, setTimings] = useState<BackgroundTimings>({})

  // Trạng thái và hàm của hai bộ ước lượng đổi theo thời gian (đang nạp → sẵn sàng): cổng đọc giá trị mới nhất qua ref nên hiệu ứng chạy mô hình không phải dựng lại.
  const latest = useRef({ depth, segmenter })
  latest.current = { depth, segmenter }
  const ports = useRef<BackgroundPorts>({
    depth: {
      status: () => latest.current.depth.status,
      isReady: () => latest.current.depth.isReady(),
      run: (base64, width, height) => latest.current.depth.estimate(base64, width, height),
      error: () => latest.current.depth.error,
    },
    segment: {
      status: () => latest.current.segmenter.status,
      isReady: () => latest.current.segmenter.isReady(),
      run: (base64, width, height) => latest.current.segmenter.segment(base64, width, height),
      error: () => latest.current.segmenter.error,
    },
  }).current

  useEffect(() => {
    let cancelled = false
    setLoaded(null)
    setFailed(null)
    setModels(PENDING_MODELS)
    grabImage(source.uri, source).then(
      (capture) => {
        if (!cancelled) setLoaded({ id: source.id, capture })
      },
      (error: unknown) => {
        if (!cancelled)
          setFailed({
            id: source.id,
            message: error instanceof Error ? error.message : String(error),
          })
      }
    )
    return () => {
      cancelled = true
    }
  }, [source])

  useEffect(() => {
    if (loaded === null) return
    const controller = new AbortController()
    setModels(PENDING_MODELS)
    setTimings({})
    void runBackgroundModels(
      loaded.capture,
      ports,
      controller.signal,
      (patch) => setModels((previous) => ({ ...previous, ...patch })),
      { onTiming: (model, timing) => setTimings((previous) => ({ ...previous, [model]: timing })) }
    )
    return () => controller.abort()
  }, [loaded, ports])

  const grids = useMemo<BackgroundModels>(
    () => ({
      depth: models.depth.state === "done" ? models.depth.grid : null,
      labels: models.labels.state === "done" ? models.labels.grid : null,
    }),
    [models]
  )

  const best = useMemo(() => {
    if (loaded === null) return null
    const { frame, detail } = loaded.capture
    const choices = { shot, rule, ...(detail === undefined ? {} : { detail }) }
    try {
      return analyzeBackground(frame, grids, choices).best
    } catch {
      // Kết quả mô hình không khớp khung (lỗi lập trình, không xảy ra với bộ ước lượng thật): vẫn cho người dùng một khung từ ánh sáng và bố cục thay vì làm sập màn hình.
      return analyzeBackground(frame, NO_MODELS, choices).best
    }
  }, [loaded, grids, shot, rule])

  const tips = useMemo(
    () =>
      best === null
        ? []
        : layoutTips({ suggestion: best, rect: best.rect, pose: null, rule, shot }),
    [best, rule, shot]
  )

  // Chỉ phụ thuộc ảnh và kết quả mô hình, không phụ thuộc kiểu khung / bố cục: đổi hai thứ đó không tính lại.
  const noStandingPlace = useMemo(() => {
    if (loaded === null) return false
    try {
      return hasNoStandingPlace(loaded.capture.frame, grids)
    } catch {
      return false
    }
  }, [loaded, grids])

  // Kết quả của ảnh TRƯỚC còn nằm trong state tới khi hiệu ứng dựng lại chạy: chỉ tin kết quả đúng `id` của ảnh hiện tại.
  const current = loaded !== null && loaded.id === source.id ? loaded : null
  const problem = failed !== null && failed.id === source.id ? failed : null
  const shown = current !== null && modelsSettled(models) && hasGroundEvidence(grids)
  const phase: BackgroundPhase =
    problem !== null ? "failed" : current !== null ? "ready" : "loading"
  return {
    phase,
    error: problem?.message ?? null,
    aspect:
      current === null ? null : current.capture.detection.width / current.capture.detection.height,
    // Chỗ đứng phải là mặt đất hay sàn. Mô hình còn chạy, hoặc nhãn phân vùng không có (không tải được, web) thì chưa biết đất nằm đâu:
    // không vẽ khung thay vì đoán (khung đoán bằng ánh sáng hay nằm trên trời). Dòng báo nói đang đợi hoặc vì sao chưa có.
    rect: shown ? (best?.rect ?? null) : null,
    guide: shown ? (best?.guide ?? null) : null,
    tips: shown ? tips : [],
    noStandingPlace: current !== null && noStandingPlace,
    models,
    timings,
  }
}
