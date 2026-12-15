// Logic thuần của zoom (không đụng React Native, có test). `zoom` là số 0..1 đúng như prop `zoom` của CameraView:
// phần trăm mức zoom TỐI ĐA của máy. Không phải "2x/3x": app không biết mức tối đa của từng máy (Android nhân tuyến tính với mức tối đa,
// iOS theo hàm mũ), nên không đổi ra bội số được và giao diện chỉ hiện phần trăm.

export const ZOOM_MIN = 0
export const ZOOM_MAX = 1
/** Chia nhỏ để tránh vẽ lại màn hình hàng chục lần mỗi giây khi kéo: zoom làm tròn về bội số của bước này. */
export const ZOOM_STEP = 0.01
/** Hai ngón dang rộng thêm chừng này điểm màn hình thì zoom chạy hết cả dải (cộng thêm theo khoảng dang, không nhân: zoom đang 0 vẫn tăng được). */
export const PINCH_SPAN_PX = 320
/** Bước của nút tăng/giảm cho trình đọc màn hình. */
export const ZOOM_ACCESSIBILITY_STEP = 0.1

export function clampZoom(value: number): number {
  if (!Number.isFinite(value)) return ZOOM_MIN
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, value))
}

/** Làm tròn về bước 0,01 (sau khi kẹp vào 0..1). */
export function quantizeZoom(value: number): number {
  return Math.round(clampZoom(value) / ZOOM_STEP) * ZOOM_STEP
}

export type RulerTick = {
  /** Vị trí trên thước, 0..100 (cũng là mức zoom tương ứng theo phần trăm). */
  readonly percent: number
  /** Vạch dài ở mỗi 10%, vạch vừa ở mỗi 5% còn lại, vạch ngắn ở các vị trí khác. */
  readonly kind: "major" | "mid" | "minor"
}

/** Các vạch chia của thước: một vạch mỗi bước zoom (1%), từ 0% tới 100% (101 vạch). */
export function rulerTicks(): readonly RulerTick[] {
  const count = Math.round((ZOOM_MAX - ZOOM_MIN) / ZOOM_STEP)
  return Array.from({ length: count + 1 }, (_, index): RulerTick => {
    const percent = Math.round((index * ZOOM_STEP * 100 + ZOOM_MIN * 100) * 1e6) / 1e6
    return { percent, kind: percent % 10 === 0 ? "major" : percent % 5 === 0 ? "mid" : "minor" }
  })
}

/** Zoom mới khi hai ngón từ cách nhau `startDistance` thành `distance`, bắt đầu từ `startZoom`. */
export function pinchedZoom(startZoom: number, startDistance: number, distance: number, span = PINCH_SPAN_PX): number {
  return quantizeZoom(clampZoom(startZoom) + (distance - startDistance) / span)
}

/** "35%". Không viết "1,4×": không biết bội số thật (xem đầu tệp). */
export function zoomLabel(zoom: number): string {
  return `${Math.round(clampZoom(zoom) * 100)}%`
}

export type TouchPoint = { readonly pageX: number; readonly pageY: number }

/**
 * Theo dõi cử chỉ chụm hai ngón. Gọi `update` mỗi lần danh sách ngón tay đổi: trả về zoom mới khi đang chụm,
 * `null` khi không (ít hơn hai ngón: cử chỉ kết thúc, lần chụm sau tính lại từ zoom lúc đó).
 */
export class PinchTracker {
  private startDistance: number | null = null
  private startZoom = ZOOM_MIN

  update(touches: readonly TouchPoint[], currentZoom: number): number | null {
    const [a, b] = touches
    if (a === undefined || b === undefined) {
      this.startDistance = null
      return null
    }
    const distance = Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY)
    if (this.startDistance === null) {
      this.startDistance = distance
      this.startZoom = currentZoom
      return clampZoom(currentZoom)
    }
    return pinchedZoom(this.startZoom, this.startDistance, distance)
  }

  /** Đang giữ một cử chỉ chụm. */
  get active(): boolean {
    return this.startDistance !== null
  }

  reset(): void {
    this.startDistance = null
  }
}
