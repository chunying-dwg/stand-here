// Khi nào chạy lại mô hình độ sâu. Mô hình chậm (cỡ giây trên điện thoại, WASM một luồng) và tốn pin, nên không chạy mỗi khung:
// chạy khi chưa có kết quả, khi cảnh đã dịch / đổi so với lần chạy (SceneTracker báo `refresh`), hoặc khi kết quả quá cũ.
// Thuần TypeScript, thời gian do người gọi đưa vào (có test).

export type DepthScheduleOptions = {
  /** Khoảng cách tối thiểu giữa hai lần BẮT ĐẦU khi chỉ vì cảnh đã dịch (ms). Quét máy liên tục cũng không chạy dồn. */
  readonly minGapMs: number
  /** Kết quả quá tuổi này thì chạy lại dù cảnh có vẻ đứng yên (ms): đèn, người đi lại, mô hình lần trước có thể sai. */
  readonly maxAgeMs: number
  /** Sau một lần lỗi thì nghỉ chừng này rồi mới thử lại (ms). */
  readonly failBackoffMs: number
}

export const DEFAULT_DEPTH_SCHEDULE: DepthScheduleOptions = { minGapMs: 2500, maxAgeMs: 10000, failBackoffMs: 5000 }

export type DepthTicket = {
  readonly id: number
  readonly epoch: number
}

export class DepthScheduler {
  private activeId: number | null = null
  private nextId = 0
  private epoch = 0
  private lastStart = Number.NEGATIVE_INFINITY
  private lastFinish: number | null = null
  private lastFail = Number.NEGATIVE_INFINITY

  constructor(private readonly options: DepthScheduleOptions = DEFAULT_DEPTH_SCHEDULE) {}

  /** `refresh`: kết quả đang giữ đã lệch hoặc không còn dùng được (từ `SceneTracker.update`). */
  shouldEstimate(now: number, refresh: boolean): boolean {
    if (this.activeId !== null) return false
    if (now - this.lastFail < this.options.failBackoffMs) return false
    if (this.lastFinish === null) return true
    if (refresh && now - this.lastStart >= this.options.minGapMs) return true
    return now - this.lastFinish >= this.options.maxAgeMs
  }

  /** Gọi ngay lúc chụp ảnh đưa vào mô hình. */
  begin(now: number): DepthTicket {
    const ticket = { id: this.nextId++, epoch: this.epoch }
    this.activeId = ticket.id
    this.lastStart = now
    return ticket
  }

  /** Mô hình xong. Trả về false nếu vé thuộc kỷ nguyên cũ (đã reset): người gọi phải bỏ kết quả, không đưa vào cảnh. */
  finish(ticket: DepthTicket, now: number): boolean {
    this.release(ticket)
    if (ticket.epoch !== this.epoch) return false
    this.lastFinish = now
    return true
  }

  fail(ticket: DepthTicket, now: number): void {
    this.release(ticket)
    if (ticket.epoch === this.epoch) this.lastFail = now
  }

  /** Hệ tọa độ đã đổi (tỉ lệ khung hình): bỏ kết quả đang bay và cho chạy ngay. */
  reset(): void {
    this.epoch++
    this.activeId = null
    this.lastStart = Number.NEGATIVE_INFINITY
    this.lastFinish = null
    this.lastFail = Number.NEGATIVE_INFINITY
  }

  private release(ticket: DepthTicket): void {
    if (this.activeId === ticket.id) this.activeId = null
  }
}

/** Nạp thất bại (thường là chưa có mạng ở lần đầu): thử lại sau chừng này, rồi gấp đôi mỗi lần thất bại liên tiếp tới mức trần — mỗi lần thử có thể là 40 MB. */
export const RETRY_BASE_MS = 30000
export const RETRY_MAX_MS = 600000

/** Thời gian chờ trước lần thử lại sau lần thất bại thứ `failures` (1 = lần đầu). */
export function retryDelayMs(failures: number): number {
  const n = Number.isFinite(failures) ? Math.max(1, Math.floor(failures)) : 1
  return Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** (n - 1))
}
