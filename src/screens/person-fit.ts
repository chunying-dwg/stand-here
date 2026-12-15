// "Người đã nằm trọn trong khung chưa?": so khung người được chụp (bộ nhận diện) với khung vàng đang hiện, để màn hình báo khi còn một phần người
// ở ngoài khung hoặc bị cắt bởi mép màn hình. Cả hai cùng hệ tọa độ (0..1 theo vùng khung ảnh đang hiện). Thuần TypeScript, có test.

import type { Rect } from "../engine"

/**
 * - unknown: chưa biết (không nhận ra ai, bộ nhận diện chưa chạy / hỏng): khung hiện như cũ, không báo gì.
 * - whole:   người nằm trọn trong khung.
 * - cut:     còn một phần người ở ngoài khung, hoặc người chạm mép vùng đang hiện (bị cắt bởi màn hình).
 */
export type PersonFit = "unknown" | "whole" | "cut"

// Ba ngưỡng dưới đây dựa trên số đo khung của EfficientDet-Lite0 (đúng trang nhận diện của app) so với đường bao sát của người lấy từ mặt nạ YOLOv8n-seg,
// 27 người trong ảnh công khai (prototype/review/measure.ts, threshold-sweep.ts, edge-check.ts; cách đọc và giới hạn: docs/DESIGN.md "Người chưa trọn trong khung").
// Khung nhận diện rộng hơn người trung bình 1,4% (trung vị 1,0%), nhưng 1/10 số phía rộng hơn 5,9%, nên ngưỡng 5% cũ báo "cắt" nhầm ~1/5 số người đứng vừa khít.

/**
 * Phần người được phép lòi ra khỏi khung mà vẫn tính là "trọn" (theo kích thước của người ở chiều đó): khung nhận diện không sát từng đường viền người.
 * 7%: báo nhầm "cắt" khi người đứng vừa khít giảm từ 20% xuống 12% số người (mức 5% cũ), vẫn bắt được 84% trường hợp lòi thật 10% và 99% ở 15%;
 * lên 10% thì báo nhầm chỉ còn 4% nhưng để lọt 43% trường hợp lòi thật 10% (≈ 17 cm với người cao 1,7 m).
 */
export const FIT_ENTER = 0.07
/** Đang "trọn" thì chỉ đổi sang "cắt" khi lòi ra quá mức này: khung và người cùng nhích theo nhịp ~2 lần/giây, ngưỡng một mức thì trạng thái nháy qua lại. Giữ cách FIT_ENTER 5 điểm như trước. */
export const FIT_LEAVE = 0.12
/**
 * Khung người cách mép vùng đang hiện gần hơn mức này (theo cạnh vùng) là đã chạm mép: người bị màn hình cắt, kích thước thật của họ lớn hơn khung đo được.
 * 2%: khi người thật chạm mép (≤ 1% theo mặt nạ) khung nhận diện cách mép tới 1,7% (4/40 phía vượt mức 1% cũ); người cách mép > 3% thì không bao giờ bị tính nhầm (0/64 phía).
 */
export const EDGE_MARGIN = 0.02

/** Mức lòi ra lớn nhất trong bốn phía, theo kích thước của người ở chiều tương ứng (0 = nằm trọn trong khung). */
export function overflowOf(person: Rect, frame: Rect): number {
  const left = (frame.x - person.x) / person.w
  const right = (person.x + person.w - (frame.x + frame.w)) / person.w
  const top = (frame.y - person.y) / person.h
  const bottom = (person.y + person.h - (frame.y + frame.h)) / person.h
  return Math.max(0, left, right, top, bottom)
}

/** Người chạm mép vùng đang hiện (trong EDGE_MARGIN), tức là bị cắt. */
export function touchesEdge(person: Rect): boolean {
  return (
    person.x <= EDGE_MARGIN ||
    person.y <= EDGE_MARGIN ||
    person.x + person.w >= 1 - EDGE_MARGIN ||
    person.y + person.h >= 1 - EDGE_MARGIN
  )
}

/**
 * Trạng thái kế tiếp. `previous` dùng để có độ trễ (đang "trọn" thì khó rời hơn lúc mới vào). Người suy biến (rộng hoặc cao ≤ 0) thì coi như chưa biết.
 */
export function nextPersonFit(previous: PersonFit, person: Rect | null, frame: Rect): PersonFit {
  if (person === null || !(person.w > 0) || !(person.h > 0)) return "unknown"
  if (touchesEdge(person)) return "cut"
  const limit = previous === "whole" ? FIT_LEAVE : FIT_ENTER
  return overflowOf(person, frame) <= limit ? "whole" : "cut"
}

/**
 * Có nên GIỮ NGUYÊN khung đang hiện (không cho bộ ổn định đổi sang chỗ khác) không: khi người đã nằm trọn trong nó.
 * Người đứng trong khung thì các ô của họ bị engine thay bằng trung bình hàng ("không biết nền sau lưng họ"), điểm của chỗ đó đổi theo và khung hay
 * bỏ chạy sang chỗ khác ngay khi người bước vào (mô phỏng đúng vòng lặp trên 8 ảnh với người đứng yên trong khung: dọc 2/8, ngang 6/8 ảnh bị bỏ lại).
 * Người lòi ra khỏi khung (quá mức rời) thì thôi giữ, khung được tìm lại như thường.
 */
export function holdsFrame(previous: PersonFit, person: Rect | null, shown: Rect | null): boolean {
  return shown !== null && nextPersonFit(previous, person, shown) === "whole"
}
