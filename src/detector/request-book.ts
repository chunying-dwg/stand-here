// Sổ các yêu cầu nhận diện đang bay giữa app và trang trong WebView. Thuần TypeScript, đồng hồ do người gọi đưa vào (có test).
//
// Vì sao cần: một yêu cầu quá hạn thì app thôi chờ, nhưng trang trong WebView có thể VẪN đang xử lý nó (máy chậm, trang treo).
// Nếu app cứ gửi tiếp, mỗi yêu cầu bỏ dở là một chuỗi ảnh nằm trong hàng đợi của trang; trang treo hẳn thì hàng đợi chỉ lớn lên.
// Nên: yêu cầu đã quá hạn vẫn được tính là "trang còn bận" cho tới khi trang trả lời muộn; trong lúc đó không gửi gì thêm (`busy`).
// Trang im lặng quá lâu thì coi là treo: báo `onStuck` để người gọi dựng lại WebView (giải phóng luôn bộ nhớ của trang cũ).

import type { PersonBox } from "./protocol"

/** Hẹn `fn` chạy sau `ms` mili giây; trả về hàm hủy. Mặc định dùng setTimeout, test đưa bản giả vào. */
export type Schedule = (ms: number, fn: () => void) => () => void

const realSchedule: Schedule = (ms, fn) => {
  const timer = setTimeout(fn, ms)
  return () => clearTimeout(timer)
}

export type RequestBookOptions = {
  /** Quá thời gian này mà chưa có trả lời thì yêu cầu bị từ chối ("quá hạn") và trang bị tính là bận. */
  readonly timeoutMs: number
  /** Trang bận (đã quá hạn) mà vẫn không trả lời thêm chừng này thì coi là treo. */
  readonly stuckAfterMs: number
  /** Gọi một lần khi trang bị coi là treo. Mục ghi nhớ của yêu cầu đó đã được bỏ trước khi gọi. */
  readonly onStuck: () => void
  readonly schedule?: Schedule
  /** Việc đang chờ, dùng trong thông báo quá hạn ("<label> quá hạn"). Mặc định "Nhận diện". */
  readonly label?: string
}

type Pending<T> = {
  readonly resolve: (value: T) => void
  readonly reject: (error: Error) => void
  readonly cancelTimeout: () => void
}

/** `T`: kiểu kết quả của trang (mặc định danh sách người của bộ nhận diện; bộ ước lượng độ sâu dùng lưới độ gần). */
export class RequestBook<T = readonly PersonBox[]> {
  private readonly pending = new Map<number, Pending<T>>()
  /** Yêu cầu đã quá hạn nhưng trang chưa trả lời: id → hủy đồng hồ "treo". */
  private readonly abandoned = new Map<number, () => void>()
  private nextId = 0
  private readonly schedule: Schedule

  constructor(private readonly options: RequestBookOptions) {
    this.schedule = options.schedule ?? realSchedule
  }

  /** Trang còn đang xử lý một yêu cầu đã quá hạn: đừng gửi thêm. */
  get busy(): boolean {
    return this.abandoned.size > 0
  }

  /** Số yêu cầu đang chờ trả lời (chưa quá hạn). */
  get inFlight(): number {
    return this.pending.size
  }

  /** Mở một yêu cầu mới. Người gọi gửi `id` sang trang; `promise` xong khi trang trả lời, hoặc bị từ chối khi lỗi / quá hạn / hủy. */
  start(): { readonly id: number; readonly promise: Promise<T> } {
    const id = this.nextId++
    const promise = new Promise<T>((resolve, reject) => {
      const cancelTimeout = this.schedule(this.options.timeoutMs, () => this.expire(id))
      this.pending.set(id, { resolve, reject, cancelTimeout })
    })
    return { id, promise }
  }

  /** Trang trả kết quả. Kết quả của yêu cầu đã quá hạn bị bỏ, nhưng báo hiệu trang đã rảnh. */
  resolve(id: number, value: T): void {
    const entry = this.take(id)
    if (entry !== undefined) entry.resolve(value)
  }

  /** Trang báo lỗi cho yêu cầu này (hoặc người gọi không gửi đi được). */
  reject(id: number, message: string): void {
    const entry = this.take(id)
    if (entry !== undefined) entry.reject(new Error(message))
  }

  /** Hủy tất cả (tắt, gỡ màn hình, dựng lại WebView): từ chối mọi yêu cầu đang chờ và quên hết yêu cầu đã bỏ dở của trang cũ. */
  rejectAll(reason: string): void {
    for (const entry of this.pending.values()) {
      entry.cancelTimeout()
      entry.reject(new Error(reason))
    }
    this.pending.clear()
    for (const cancelStuck of this.abandoned.values()) cancelStuck()
    this.abandoned.clear()
  }

  /** Lấy mục của `id` ra khỏi sổ (đang chờ hoặc đã bỏ dở). Trả về mục đang chờ nếu có. */
  private take(id: number): Pending<T> | undefined {
    const entry = this.pending.get(id)
    if (entry !== undefined) {
      entry.cancelTimeout()
      this.pending.delete(id)
      return entry
    }
    const cancelStuck = this.abandoned.get(id)
    if (cancelStuck !== undefined) {
      cancelStuck()
      this.abandoned.delete(id)
    }
    return undefined
  }

  private expire(id: number): void {
    const entry = this.pending.get(id)
    if (entry === undefined) return
    this.pending.delete(id)
    this.abandoned.set(
      id,
      this.schedule(this.options.stuckAfterMs, () => {
        this.abandoned.delete(id)
        this.options.onStuck()
      })
    )
    entry.reject(new Error(`${this.options.label ?? "Nhận diện"} quá hạn`))
  }
}
