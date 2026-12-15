// Chỗ đặt đáy thước zoom (hàm thuần, có test): thước thấp nhất có thể mà không đè khối nút dưới — đáy thước nằm ngay trên đỉnh khối nút dưới (hàng nút chụp, và hàng bố cục khi đang mở), chừa một khe nhỏ.

/**
 * Khoảng cách từ ĐÁY MÀN HÌNH tới đáy thước: đệm dưới của màn hình (vùng an toàn + khoảng chừa) cộng chiều cao khối nút dưới cộng khe `gap`.
 * Hàng bố cục mở ra làm khối nút dưới cao lên thì đáy thước cũng cao lên đúng bấy nhiêu, nên thước không đè lên ô bố cục.
 * Số âm hoặc không hợp lệ (chưa đo xong) tính là 0 để thước không bị đẩy ra ngoài màn hình.
 */
export function rulerBottomOffset(bottomPadding: number, controlsHeight: number, gap: number): number {
  const safe = (value: number) => (Number.isFinite(value) && value > 0 ? value : 0)
  return safe(bottomPadding) + safe(controlsHeight) + safe(gap)
}
