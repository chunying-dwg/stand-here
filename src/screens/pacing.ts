// Nhịp của vòng chụp: khi cảnh đứng yên (máy trên giá, người đứng im) thì không cần chụp liên tục — mỗi lần chụp là một lần camera + CPU làm việc, và nóng máy / hao pin là cái giá thật
// của cách lấy khung bằng ảnh tĩnh (xem docs/DESIGN.md mục 5). Chậm lại SAU vài khung liên tiếp gần như giống hệt nhau, nhanh lại ngay khung đầu tiên có thay đổi.
// Thuần TypeScript, có test. Các ngưỡng dưới đây là ước lượng, CHƯA đo trên điện thoại (nhiễu cảm biến thật chưa biết).

import type { Frame } from "../engine"

/** Chờ giữa hai lần chụp khi cảnh đang thay đổi (ms): mức sàn cũ của vòng chụp. */
export const ACTIVE_INTERVAL_MS = 400
/** Chờ giữa hai lần chụp khi cảnh đã đứng yên (ms). */
export const IDLE_INTERVAL_MS = 1000
/** Số khung liên tiếp "giống hệt khung trước" mới coi là đứng yên (một khung giống nhau chưa nói lên gì). */
export const STILL_FRAMES_BEFORE_IDLE = 3
/** Độ lệch độ sáng trung bình (0..255) giữa hai khung liền nhau mà dưới mức này thì coi là giống nhau. Khung 96×128 đã lấy trung bình theo ô nên nhiễu cảm biến nhỏ hơn mức này nhiều; tay cầm máy thì luôn vượt xa. */
export const STILL_DIFF = 2
/** Người được chụp trong cảnh đứng yên cũng đứng yên, nên khung nhận diện cũ vẫn dùng được lâu hơn (ms). Mức thường là 2500 (`DEFAULT_TRACKER_OPTIONS`). */
export const IDLE_SUBJECT_MAX_AGE_MS = 4000

/** Độ lệch tuyệt đối trung bình của độ sáng giữa hai khung. Khác kích thước thì coi là khác hẳn (vô cực). */
export function meanAbsDiff(a: Frame, b: Frame): number {
  if (a.width !== b.width || a.height !== b.height || a.luma.length === 0) return Number.POSITIVE_INFINITY
  let sum = 0
  for (let i = 0; i < a.luma.length; i++) sum += Math.abs((a.luma[i] as number) - (b.luma[i] as number))
  return sum / a.luma.length
}

export class Pacing {
  private previous: Frame | null = null
  private stillFrames = 0

  /** Đã đứng yên đủ lâu để chậm lại (kết quả của lần `next` gần nhất). */
  get idle(): boolean {
    return this.stillFrames >= STILL_FRAMES_BEFORE_IDLE
  }

  /** Đưa khung vừa chụp vào; trả về thời gian chờ trước lần chụp sau (ms). */
  next(frame: Frame): number {
    const diff = this.previous === null ? Number.POSITIVE_INFINITY : meanAbsDiff(this.previous, frame)
    this.previous = frame
    this.stillFrames = diff <= STILL_DIFF ? this.stillFrames + 1 : 0
    return this.idle ? IDLE_INTERVAL_MS : ACTIVE_INTERVAL_MS
  }

  /** Quên khung trước (đổi tỉ lệ, lỗi chụp): lần sau tính lại từ đầu, về nhịp nhanh. */
  reset(): void {
    this.previous = null
    this.stillFrames = 0
  }
}
