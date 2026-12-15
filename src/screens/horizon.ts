// Đường chân trời suy từ góc máy chỉ đúng với trường nhìn cố định (mặc định DEFAULT_VFOV_DEG = 65° cho cạnh dài của camera; vùng đang hiện hẹp hơn thì
// truyền góc nhìn dọc của chính vùng đó, xem `visibleVfovDeg` trong preview-layout.ts). Zoom thu hẹp trường nhìn nhưng app không biết
// thu hẹp bao nhiêu (bội số zoom phụ thuộc từng máy, xem zoom.ts), nên khi đã zoom thì không khóa phối cảnh theo góc máy nữa:
// engine tự do chọn vị trí dọc của khung, như khi máy không có cảm biến.

import { type CameraPose, DEFAULT_VFOV_DEG, horizonYFromElevation } from "../engine"

/**
 * Zoom tới mức này vẫn coi là trường nhìn gốc. Ở 0,05 trường nhìn hẹp đi nhiều nhất cỡ 12% (máy zoom tối đa ~10 lần, iOS theo hàm mũ):
 * chân trời lệch cùng cỡ đó so với độ lệch của nó khỏi tâm khung. Đây là mức chọn theo ước lượng, chưa đo trên máy thật.
 */
export const PERSPECTIVE_ZOOM_LIMIT = 0.05

/** Dịch chuyển chân trời so với lần chấm trước vượt mức này thì bỏ khung cũ ngay: khung đúng phối cảnh phải đi theo góc máy. */
export const HORIZON_RESET = 0.04

/**
 * Vị trí chân trời để đưa cho engine, hoặc null: không có cảm biến, hoặc đã zoom quá mức cho phép.
 * `vfovDeg` là góc nhìn dọc của phần ảnh đang hiện trong vùng: vùng càng bị cắt bớt theo chiều dọc (1:1, màn hình ngang) thì càng hẹp, và cùng một cú nghiêng máy
 * làm chân trời dịch trong khung càng nhiều.
 */
export function effectiveHorizonY(pose: CameraPose | null, zoom: number, vfovDeg: number = DEFAULT_VFOV_DEG): number | null {
  if (pose === null || !(zoom <= PERSPECTIVE_ZOOM_LIMIT)) return null
  return horizonYFromElevation(pose.elevationDeg, vfovDeg)
}

/**
 * Có nên bỏ khung đã ổn định không. Có hai trường hợp: chân trời dịch quá `HORIZON_RESET`, hoặc chế độ đổi
 * (đang khóa phối cảnh rồi thôi vì zoom, hoặc ngược lại): khung chọn theo chế độ này không còn đúng với chế độ kia.
 */
export function horizonShifted(previous: number | null, next: number | null): boolean {
  if ((previous === null) !== (next === null)) return true
  if (previous === null || next === null) return false
  return Math.abs(next - previous) > HORIZON_RESET
}
