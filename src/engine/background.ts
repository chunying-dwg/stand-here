// Nền phía sau chỗ đứng ảnh hưởng đến chuyện nên chụp cận cảnh hay chụp xa.
// Engine chỉ thấy độ sáng nên KHÔNG tự gọi tên được nền: loại nền phải do khối phân vùng (mô hình) hoặc người dùng cung cấp.
// Hiện chưa có nguồn nào nối vào ứng dụng, nên các luật dưới đây mới được kiểm bằng test, chưa hiện ra trên màn hình.

import type { ShotStyle } from "./shots"

export type CloseUpKind = "pole" | "tree"
export type WideKind = "mountain" | "water"
export type BackgroundKind = CloseUpKind | WideKind

/** Thứ tự ưu tiên khi cảnh có nhiều loại nền: cột điện cản người nên nói trước; núi và nước trước cây. */
export const BACKGROUND_KINDS: readonly BackgroundKind[] = ["pole", "mountain", "water", "tree"]

/**
 * Nền nào hợp với kiểu chụp nào. Đây là quy ước nhiếp ảnh phổ biến, không phải kết quả đo; sửa tại đây nếu người dùng muốn khác.
 * - Cận cảnh (chân dung): cột điện dễ "mọc" ra từ đầu, tán cây rối cần cắt bớt cho nền gọn.
 * - Chụp xa (toàn thân / nửa người): mặt nước và núi là phần đẹp của ảnh, cận cảnh sẽ cắt mất.
 */
function isCloseUpKind(kind: BackgroundKind): kind is CloseUpKind {
  return kind === "pole" || kind === "tree"
}

export type BackgroundHint =
  | { readonly code: "background-closeup"; readonly kind: CloseUpKind }
  | { readonly code: "background-wide"; readonly kind: WideKind }

/**
 * Tối đa một gợi ý, theo loại nền có thứ tự ưu tiên cao nhất trong `kinds`. Đã chụp đúng kiểu rồi thì im lặng.
 */
export function backgroundHints(kinds: readonly BackgroundKind[], shot: ShotStyle): BackgroundHint[] {
  const kind = BACKGROUND_KINDS.find((k) => kinds.includes(k))
  if (kind === undefined) return []
  if (isCloseUpKind(kind)) return shot !== "portrait" ? [{ code: "background-closeup", kind }] : []
  return shot === "portrait" ? [{ code: "background-wide", kind }] : []
}
