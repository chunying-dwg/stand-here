// Giữ "người được chụp" giữa các lần nhận diện. Nhận diện chạy chậm (vài trăm ms trên điện thoại, qua WebView) và độc lập với vòng chụp ảnh,
// nên cần: không gửi dồn, bỏ kết quả đã cũ (người đã di chuyển), và bỏ kết quả thuộc hệ tọa độ cũ (sau khi đổi tỉ lệ khung hình).
// Thuần TypeScript, thời gian do người gọi đưa vào (có test).

import type { Rect } from "../engine"
import { largestPerson, type PersonBox } from "./protocol"

export type SubjectTrackerOptions = {
  /** Khoảng cách tối thiểu giữa hai lần BẮT ĐẦU nhận diện (ms). */
  readonly intervalMs: number
  /** Chủ thể quá tuổi này (tính từ lúc chụp ảnh nhận diện) thì không dùng nữa (ms). */
  readonly maxAgeMs: number
}

export const DEFAULT_TRACKER_OPTIONS: SubjectTrackerOptions = { intervalMs: 1200, maxAgeMs: 2500 }

export type DetectionTicket = {
  readonly id: number
  readonly epoch: number
  readonly startedAt: number
}

export class SubjectTracker {
  private box: Rect | null = null
  private capturedAt = Number.NEGATIVE_INFINITY
  private lastStart = Number.NEGATIVE_INFINITY
  private activeId: number | null = null
  private nextId = 0
  private epoch = 0

  constructor(private readonly options: SubjectTrackerOptions = DEFAULT_TRACKER_OPTIONS) {}

  /** Có nên gửi một ảnh đi nhận diện bây giờ không: không có yêu cầu nào đang chạy và đã đủ khoảng cách. */
  shouldDetect(now: number): boolean {
    return this.activeId === null && now - this.lastStart >= this.options.intervalMs
  }

  /** Gọi ngay lúc chụp ảnh nhận diện. `now` chính là thời điểm của người trong ảnh. */
  begin(now: number): DetectionTicket {
    const ticket = { id: this.nextId++, epoch: this.epoch, startedAt: now }
    this.activeId = ticket.id
    this.lastStart = now
    return ticket
  }

  /** Nhận kết quả. Kết quả của vé thuộc kỷ nguyên cũ (đã reset) bị bỏ. Không còn ai đủ điều kiện thì chủ thể biến mất. */
  finish(ticket: DetectionTicket, people: readonly PersonBox[]): void {
    this.release(ticket)
    if (ticket.epoch !== this.epoch) return
    const picked = largestPerson(people)
    this.box = picked === null ? null : picked.box
    this.capturedAt = ticket.startedAt
  }

  /** Yêu cầu thất bại: giữ chủ thể cũ (sẽ tự hết hạn), chỉ giải phóng chỗ để gửi lần sau. */
  fail(ticket: DetectionTicket): void {
    this.release(ticket)
  }

  /** Chủ thể còn dùng được lúc `now`, hoặc null. `maxAgeMs` thay mức tuổi tối đa mặc định (cảnh đứng yên thì chủ thể cũ còn dùng được lâu hơn). */
  current(now: number, maxAgeMs: number = this.options.maxAgeMs): Rect | null {
    if (this.box === null || now - this.capturedAt > maxAgeMs) return null
    return this.box
  }

  /** Hệ tọa độ đã đổi (tỉ lệ khung hình): bỏ chủ thể, bỏ kết quả của mọi yêu cầu đang bay, cho phép gửi ngay. */
  reset(): void {
    this.epoch++
    this.box = null
    this.activeId = null
    this.lastStart = Number.NEGATIVE_INFINITY
  }

  private release(ticket: DetectionTicket): void {
    if (this.activeId === ticket.id) this.activeId = null
  }
}
