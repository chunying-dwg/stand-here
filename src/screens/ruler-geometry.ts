// Hình học thuần của thước zoom (không đụng React Native, có test). Thước là dải THẲNG ĐỨNG sát mép phải màn hình: vạch chia nằm ngang,
// xếp chồng nhau; con trỏ cố định ở giữa dải, vạch chia trượt qua nó. Mức zoom cao hơn nằm PHÍA TRÊN con trỏ.
// Độ lệch đo bằng điểm màn hình, dương là xuống DƯỚI con trỏ.

import { clampZoom, quantizeZoom } from "./zoom"

/** Mỗi 1% zoom ứng với chừng này điểm trượt: cả dải 0..100% là 300 điểm. */
export const RULER_PX_PER_PERCENT = 3
/** Nhãn số cách con trỏ gần hơn chừng này điểm thì ẩn: chỗ đó dành cho số % đang chọn. */
export const RULER_LABEL_GAP_PX = 21
/** Nhãn số cách hai đầu dải gần hơn chừng này điểm thì ẩn (để không bị cắt nửa chữ). */
export const RULER_LABEL_EDGE_PX = 12
/** Chiều cao dải: lấp đầy khoảng trống màn hình dành cho nó, nhưng không cao quá / thấp quá mức này. */
export const RULER_MIN_HEIGHT = 120
export const RULER_MAX_HEIGHT = 320

/** Dải cao bao nhiêu khi khoảng trống là `available` điểm (số không hợp lệ thì lấy mức thấp nhất). */
export function rulerHeight(available: number): number {
  if (!Number.isFinite(available)) return RULER_MIN_HEIGHT
  return Math.max(RULER_MIN_HEIGHT, Math.min(RULER_MAX_HEIGHT, Math.floor(available)))
}

/** Độ lệch (điểm, dương là phía dưới) của vạch `percent` so với con trỏ khi đang ở mức `zoom`. */
export function offsetFromPointerPx(percent: number, zoom: number): number {
  return (clampZoom(zoom) * 100 - percent) * RULER_PX_PER_PERCENT
}

/** Khối vạch chia phải tịnh tiến xuống chừng này điểm (so với lúc zoom 0, vạch 0% nằm ngay con trỏ) để vạch ứng với `zoom` nằm đúng chỗ con trỏ. */
export function rulerContentOffsetPx(zoom: number): number {
  return clampZoom(zoom) * 100 * RULER_PX_PER_PERCENT
}

/** Nhãn số của vạch `percent` có hiện không ở mức `zoom`, dải cao `height`: không sát con trỏ, không sát hai đầu dải. */
export function labelShown(percent: number, zoom: number, height: number): boolean {
  const offset = Math.abs(offsetFromPointerPx(percent, zoom))
  return offset >= RULER_LABEL_GAP_PX && offset <= height / 2 - RULER_LABEL_EDGE_PX
}

/**
 * Zoom mới khi ngón tay kéo `dy` điểm theo chiều dọc (dương là xuống) kể từ lúc chạm, bắt đầu từ `startZoom`.
 * Bề mặt thước đi theo ngón tay: kéo XUỐNG thì vạch ở trên (mức cao hơn) trượt xuống tới con trỏ, mức zoom tăng.
 * Cộng thêm theo quãng kéo, không chiếm theo vị trí chạm: chạm đâu cũng không làm zoom nhảy.
 */
export function rulerDragZoom(startZoom: number, dy: number): number {
  return quantizeZoom(clampZoom(startZoom) + dy / (100 * RULER_PX_PER_PERCENT))
}
