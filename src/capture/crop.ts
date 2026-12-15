export type CropBox = {
  readonly originX: number
  readonly originY: number
  readonly width: number
  readonly height: number
}

/**
 * Hình chữ nhật chính giữa của ảnh nguồn có đúng tỉ lệ `aspect` (rộng/cao), lớn nhất có thể, làm tròn xuống số nguyên.
 * Dùng để cắt ảnh camera (thường 3:4 hoặc 9:16) về đúng khung 3:4 đang hiển thị ("cover") trước khi thu nhỏ.
 */
export function coverCrop(srcWidth: number, srcHeight: number, aspect: number): CropBox {
  if (srcWidth <= 0 || srcHeight <= 0 || aspect <= 0)
    throw new Error("coverCrop: kích thước và tỉ lệ phải dương")
  let width = srcWidth
  let height = srcWidth / aspect
  if (height > srcHeight) {
    height = srcHeight
    width = srcHeight * aspect
  }
  const w = Math.max(1, Math.floor(width))
  const h = Math.max(1, Math.floor(height))
  return {
    originX: Math.floor((srcWidth - w) / 2),
    originY: Math.floor((srcHeight - h) / 2),
    width: w,
    height: h,
  }
}

/** Chiều cao khung phân tích (điểm ảnh); chiều rộng suy ra từ tỉ lệ vùng đang nhìn thấy. */
export const FRAME_HEIGHT = 128
/** Khung hẹp hơn mức này thì engine không còn đủ điểm ảnh để chấm ổn định. */
const MIN_FRAME_WIDTH = 32

/**
 * Kích thước khung xám đưa vào engine cho vùng ảnh có tỉ lệ `aspect` (rộng/cao): cao cố định, rộng làm tròn.
 * Tỉ lệ 3:4 cho đúng 96×128 như trước. Màn hình điện thoại hẹp hơn 3:4 (khoảng 0,46) nên khung cũng hẹp hơn: engine phải chấm đúng phần
 * người chụp nhìn thấy, nếu không khung gợi ý có thể rơi vào phần ảnh nằm ngoài màn hình.
 */
export function frameSizeFor(aspect: number): { readonly width: number; readonly height: number } {
  if (!Number.isFinite(aspect) || aspect <= 0) throw new Error("frameSizeFor: tỉ lệ phải dương")
  return { width: Math.max(MIN_FRAME_WIDTH, Math.round(FRAME_HEIGHT * aspect)), height: FRAME_HEIGHT }
}

/** Cạnh DÀI của ảnh gửi đi nhận diện người (điểm ảnh). Bộ nhận diện co ảnh về 320×320 nên lớn hơn nữa là phí; 96×128 của engine thì quá nhỏ để thấy người. */
export const DETECTION_HEIGHT = 320
const MIN_DETECTION_SIDE = 96

/**
 * Kích thước ảnh nhận diện cho vùng có tỉ lệ `aspect` (rộng/cao): cùng vùng cắt với khung của engine (nên khung người đo được dùng thẳng trên khung engine), chỉ khác độ phân giải.
 * Vùng đứng (aspect ≤ 1) thì cao 320; vùng ngang (aspect > 1, điện thoại xoay ngang) thì RỘNG 320: cạnh dài luôn là 320, cạnh ngắn theo tỉ lệ (kẹp ở 96).
 * Trước đây bề rộng bị chặn ở 320 cho cả vùng ngang nên ảnh ngang bị ép về hình vuông (người mỏng đi, bộ nhận diện kém đi).
 */
export function detectionSizeFor(aspect: number): { readonly width: number; readonly height: number } {
  if (!Number.isFinite(aspect) || aspect <= 0) throw new Error("detectionSizeFor: tỉ lệ phải dương")
  const clamp = (value: number) => Math.min(DETECTION_HEIGHT, Math.max(MIN_DETECTION_SIDE, Math.round(value)))
  if (aspect <= 1) return { width: clamp(DETECTION_HEIGHT * aspect), height: DETECTION_HEIGHT }
  return { width: DETECTION_HEIGHT, height: clamp(DETECTION_HEIGHT / aspect) }
}
