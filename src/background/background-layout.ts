// Xếp ảnh nền vào màn hình. Khác chế độ camera (vùng phủ cả màn hình, nút nổi lên trên): ảnh nền được xếp TRỌN vào khoảng giữa thanh trên và khối nút dưới,
// vì chỗ chân người đứng thường ở phần dưới ảnh, đúng chỗ khối nút sẽ che. Hàm thuần, có test.

import type { Box } from "../screens/preview-layout"

export type Insets = {
  readonly top: number
  readonly bottom: number
  readonly left: number
  readonly right: number
}

/**
 * Khoảng màn hình dành cho ảnh: trừ vùng an toàn (tai thỏ, thanh điều hướng), chừa `topReserve` ở trên cho các nút và `bottomReserve` ở dưới cho khối nút.
 * Màn hình quá bé so với phần chừa thì ra khoảng rỗng (rộng / cao 0), không âm.
 */
export function backgroundArea(
  screen: { readonly w: number; readonly h: number },
  insets: Insets,
  topReserve: number,
  bottomReserve: number
): Box {
  const left = insets.left
  const top = insets.top + topReserve
  return {
    left,
    top,
    width: Math.max(0, screen.w - insets.left - insets.right),
    height: Math.max(0, screen.h - top - insets.bottom - bottomReserve),
  }
}

/** Hộp lớn nhất có tỉ lệ `aspect` (rộng/cao) nằm trọn trong `area`, đặt giữa (ảnh nguyên vẹn, không cắt). */
export function fitInside(area: Box, aspect: number): Box {
  if (!Number.isFinite(aspect) || aspect <= 0) throw new Error("fitInside: tỉ lệ phải dương")
  if (area.width <= 0 || area.height <= 0)
    return { left: area.left, top: area.top, width: 0, height: 0 }
  const fitsWidth = aspect >= area.width / area.height
  const width = fitsWidth ? area.width : area.height * aspect
  const height = fitsWidth ? area.width / aspect : area.height
  return {
    left: area.left + (area.width - width) / 2,
    top: area.top + (area.height - height) / 2,
    width,
    height,
  }
}
