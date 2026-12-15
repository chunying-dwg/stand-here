// Đưa một ảnh người dùng chọn từ thư viện về khung xám cho engine và ảnh JPEG nhỏ cho các mô hình, cùng cỡ với đường chụp từ camera (grab-frame.ts),
// nên mọi ngưỡng đã chỉnh cho ảnh camera dùng lại được. Khác camera: KHÔNG cắt (ảnh nền được phân tích và hiển thị nguyên vẹn, theo tỉ lệ của chính nó).
//
// Ảnh gốc chỉ được mở MỘT lần (ảnh thư viện có thể hàng chục megapixel): thu nhỏ một lần xuống cạnh dài 320 rồi giải mã JPEG nhỏ đó.
// Phần thuần (chọn cạnh co, giải mã, dựng khung) ở image-frame.ts và có test.

import { ImageManipulator, type ImageRef, SaveFormat } from "expo-image-manipulator"
import {
  type ImageCapture,
  type ImageSize,
  imageCaptureFromJpeg,
  resizeTarget,
} from "./image-frame"
import { removeTemp } from "./temp-file"

/** Chất lượng JPEG của ảnh trung gian: cùng giá trị với đường camera (đã đo ở grab-frame.ts). */
const WORKING_JPEG_QUALITY = 0.8

/** `size` là số đo bộ chọn ảnh báo (chỉ để chọn cạnh nào co về 320; sai cũng không làm méo ảnh, xem `resizeTarget`). */
export async function grabImage(uri: string, size: ImageSize): Promise<ImageCapture> {
  const target = resizeTarget(size)
  const context = ImageManipulator.manipulate(uri)
  let chained = context
  let image: ImageRef | null = null
  let savedUri: string | null = null
  try {
    if (target !== null) chained = chained.resize(target)
    image = await chained.renderAsync()
    const saved = await image.saveAsync({
      format: SaveFormat.JPEG,
      compress: WORKING_JPEG_QUALITY,
      base64: true,
    })
    savedUri = saved.uri
    if (saved.base64 === undefined) throw new Error("Không lấy được dữ liệu ảnh đã thu nhỏ")
    return imageCaptureFromJpeg(saved.base64)
  } finally {
    // Đối tượng native giữ bitmap: phải giải phóng cả khi lỗi (xem render-jpeg.ts). Tệp tạm của kết quả bị xóa vì chỉ cần dữ liệu.
    if (image !== null) image.release()
    if (chained !== context) chained.release()
    context.release()
    if (savedUri !== null) removeTemp(savedUri)
  }
}
