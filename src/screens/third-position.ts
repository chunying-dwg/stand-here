// Vị trí hàng nút dưới cùng (hàm thuần, có test).

/**
 * Độ lệch trái (tính từ mép trong của vùng đệm `sidePadding` mỗi bên) để một phần tử cỡ `itemSize` nằm CHÍNH GIỮA phần ba bên trái của màn hình
 * rộng `screenWidth`, tức giữa mép trái màn hình và đường lưới dọc đầu tiên (ở 1/3 bề ngang). Chưa biết bề ngang (0, âm, NaN) thì về 0;
 * màn hình quá hẹp thì không đẩy phần tử ra ngoài vùng đệm.
 */
export function leftThirdOffset(screenWidth: number, itemSize: number, sidePadding: number): number {
  if (!Number.isFinite(screenWidth) || screenWidth <= 0) return 0
  return Math.max(0, screenWidth / 6 - itemSize / 2 - sidePadding)
}
