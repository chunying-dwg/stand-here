// Dáng của khung vàng theo việc người được chụp đã nằm trọn trong khung chưa (xem person-fit.ts).
// Không dùng chữ trên khung (khách đã bỏ các thẻ lời nhắc), và không chỉ dựa vào màu: "cắt" đổi cả nét liền thành nét đứt, người nhìn không phân biệt được cam / vàng vẫn thấy.

import type { PersonFit } from "./person-fit"

export const BOX_YELLOW = "#ffd23f"
export const BOX_WARNING = "#ff7043"

export type BoxLook = {
  readonly color: string
  readonly dashed: boolean
  /** Đọc cho trình đọc màn hình; null khi chưa biết gì thì không đọc gì thêm. */
  readonly label: string | null
}

export function boxLook(fit: PersonFit): BoxLook {
  switch (fit) {
    case "unknown":
      return { color: BOX_YELLOW, dashed: false, label: null }
    case "whole":
      return { color: BOX_YELLOW, dashed: false, label: "Người đã nằm trọn trong khung" }
    case "cut":
      return { color: BOX_WARNING, dashed: true, label: "Người chưa nằm trọn trong khung, hãy lùi lại hoặc đứng vào khung" }
    default: {
      const unreachable: never = fit
      throw new Error(`Trạng thái khung người không hợp lệ: ${String(unreachable)}`)
    }
  }
}
