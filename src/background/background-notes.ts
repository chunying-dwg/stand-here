// Dòng chữ báo tình trạng khi phân tích ảnh nền. Hàm thuần để giao diện chỉ việc vẽ và để test được: nói đúng việc đang xảy ra, không hứa quá.

import type { BackgroundModelOutcomes, ModelName, ModelOutcome, ModelTiming } from "./run-models"

export type BackgroundPhase = "loading" | "ready" | "failed"

export type Note = {
  readonly kind: "info" | "error"
  readonly testID: string
  readonly text: string
}

type Inputs = {
  readonly phase: BackgroundPhase
  readonly error: string | null
  readonly models: BackgroundModelOutcomes
  /** Ảnh không có chỗ nào đứng được (xem hasNoStandingPlace). */
  readonly noStandingPlace: boolean
  /** Thời gian thật của từng mô hình; có thì thêm một dòng số đo để chẩn đoán. */
  readonly timings?: Partial<Record<ModelName, ModelTiming>>
}

const MODEL_LABEL: Record<ModelName, string> = { labels: "phân vùng", depth: "độ sâu" }
const seconds = (ms: number) => `${(Math.max(0, ms) / 1000).toFixed(1).replace(".", ",")} s`

/** Một dòng số đo cho người đọc lại để chẩn đoán, ví dụ "phân vùng: chờ nạp 12,3 s, chạy 0,4 s; độ sâu: chạy không được, đã chờ 90,0 s". Rỗng khi chưa có số đo nào. */
export function timingsText(timings: Partial<Record<ModelName, ModelTiming>>): string {
  const parts = (["labels", "depth"] as const).flatMap((model) => {
    const timing = timings[model]
    if (timing === undefined) return []
    return [
      timing.runMs === null
        ? `${MODEL_LABEL[model]}: chưa chạy được, đã chờ ${seconds(timing.waitMs)}`
        : `${MODEL_LABEL[model]}: chờ nạp ${seconds(timing.waitMs)}, chạy ${seconds(timing.runMs)}`,
    ]
  })
  return parts.join("; ")
}

const isPending = (outcome: ModelOutcome<unknown>) => outcome.state === "pending"
/** Mô hình lẽ ra dùng được nhưng không có kết quả (hỏng / quá hạn). "unsupported" (web) tách riêng: không phải sự cố, nhưng cũng không có mô hình. */
const isMissing = (outcome: ModelOutcome<unknown>) =>
  outcome.state === "unavailable" && outcome.reason !== "unsupported"
const isUnsupported = (outcome: ModelOutcome<unknown>) =>
  outcome.state === "unavailable" && outcome.reason === "unsupported"

/** Lỗi kỹ thuật cụ thể của mô hình (nếu biết), đặt cuối dòng để người dùng đọc lại cho người sửa lỗi. Cắt ngắn cho vừa màn hình. */
const MAX_DETAIL = 140
function detailOf(outcome: ModelOutcome<unknown>): string {
  if (outcome.state !== "unavailable" || outcome.detail === undefined) return ""
  const detail =
    outcome.detail.length > MAX_DETAIL ? `${outcome.detail.slice(0, MAX_DETAIL)}…` : outcome.detail
  return ` [Chi tiết kỹ thuật: ${detail}]`
}

export function backgroundNotes({
  phase,
  error,
  models,
  noStandingPlace,
  timings,
}: Inputs): readonly Note[] {
  if (phase === "loading")
    return [{ kind: "info", testID: "background-loading", text: "Đang đọc ảnh…" }]
  if (phase === "failed")
    return [
      {
        kind: "error",
        testID: "background-error",
        text: `Không đọc được ảnh này, hãy chọn ảnh khác.${error === null ? "" : ` (${error})`}`,
      },
    ]
  const notes: Note[] = []
  if (isPending(models.depth) || isPending(models.labels))
    notes.push({
      kind: "info",
      testID: "background-models-pending",
      text: "Đang nhận ra nước, sàn và độ sâu trong ảnh (lần đầu cần tải mô hình, nên dùng Wi-Fi). Khung chỗ đứng sẽ hiện khi xong.",
    })
  // Chỗ đứng phải là mặt đất hay sàn, mà chỉ nhãn phân vùng biết đâu là đất: không có nhãn thì không vẽ khung (xem hasGroundEvidence), và phải nói vì sao.
  if (isMissing(models.labels))
    notes.push({
      kind: "error",
      testID: "background-models-missing",
      text: `Chưa nhận ra được mặt đất hay sàn trong ảnh (lần đầu cần mạng để tải mô hình), nên chưa vẽ khung: chỗ đứng phải là đất hoặc sàn. Hãy thử lại hoặc chọn ảnh khác.${detailOf(models.labels)}`,
    })
  else if (isUnsupported(models.labels))
    notes.push({
      kind: "error",
      testID: "background-models-unsupported",
      text: "Bản này không chạy được mô hình nhận ra mặt đất và sàn (chỉ có trên điện thoại), nên không vẽ khung chỗ đứng.",
    })
  else if (isMissing(models.depth))
    notes.push({
      kind: "info",
      testID: "background-depth-missing",
      text: `Chưa ước lượng được độ xa gần (lần đầu cần mạng để tải mô hình): khung vẫn đứng trên đất đã nhận ra, nhưng cỡ khung theo khoảng cách có thể kém chính xác.${detailOf(models.depth)}`,
    })
  if (noStandingPlace)
    notes.push({
      kind: "info",
      testID: "background-no-ground",
      text: "Ảnh này không có chỗ nào đứng được (nước, tường hoặc trời), nên khung chỉ để tham khảo. Hãy chọn ảnh có mặt đất hay sàn, hoặc đứng sát máy và lấy cảnh làm nền.",
    })
  const measured = timings === undefined ? "" : timingsText(timings)
  if (measured !== "")
    notes.push({ kind: "info", testID: "background-timings", text: `Số đo trên máy này (để chẩn đoán) - ${measured}.` })
  return notes
}

/** Số dòng gợi ý tối đa hiện cùng lúc: màn hình điện thoại còn phải chứa hàng chọn bố cục, câu "đứng ở đâu" và hàng kiểu khung. */
export const MAX_TIP_NOTES = 2

/**
 * Các lời khuyên cho khung đang hiện (từ `layoutTips`) thành dòng ghi chú. Engine đã xếp theo mức hữu ích (nói bố cục có khớp cảnh không trước),
 * nên chỉ cắt bớt cho vừa màn hình chứ không sắp xếp lại.
 */
export function tipNotes(tips: readonly string[], max = MAX_TIP_NOTES): readonly Note[] {
  return tips
    .slice(0, max)
    .map((text, index) => ({ kind: "info" as const, testID: `background-tip-${index + 1}`, text }))
}
