// Cắt (và thu nhỏ) một ảnh rồi lưu thành JPEG. Mọi nơi trong app cần việc này đều đi qua đây.
// Lý do tách riêng: ImageManipulatorContext và ImageRef giữ bộ nhớ native (bitmap), phải `release()` khi xong.
// Gọi `release()` ngay sau `saveAsync` thì khi `renderAsync` hoặc `saveAsync` ném lỗi, hai đối tượng đó nằm lại cho tới khi bộ gom rác dọn.
// Vòng chụp chạy vài lần mỗi giây nên đường lỗi cũng phải trả bộ nhớ ngay: `finally` ở đây bảo đảm điều đó.

import {
  ImageManipulator,
  type ImageRef,
  type ImageResult,
  SaveFormat,
} from "expo-image-manipulator"
import type { CropBox } from "./crop"

export type RenderJpegOptions = {
  readonly crop: CropBox
  /** Thu nhỏ sau khi cắt; bỏ qua thì giữ nguyên kích thước đã cắt. */
  readonly size?: { readonly width: number; readonly height: number }
  /** 0..1, như `compress` của `saveAsync`. */
  readonly compress: number
  /** Xin thêm bản base64 (không có tiền tố data:) trong kết quả. */
  readonly base64?: boolean
}

/**
 * Trả về kết quả của `saveAsync`: `uri` là một tệp tạm mới, người gọi phải xóa (`removeTemp`) khi không cần nữa.
 * Dù thành công hay lỗi, đối tượng native của lần này đều đã được giải phóng khi hàm trả về.
 */
export async function renderJpeg(
  sourceUri: string,
  options: RenderJpegOptions
): Promise<ImageResult> {
  const context = ImageManipulator.manipulate(sourceUri)
  let chained = context
  let image: ImageRef | null = null
  try {
    chained = chained.crop(options.crop)
    if (options.size !== undefined) chained = chained.resize(options.size)
    image = await chained.renderAsync()
    return await image.saveAsync({
      format: SaveFormat.JPEG,
      compress: options.compress,
      base64: options.base64 ?? false,
    })
  } finally {
    // Thư viện trả về chính đối tượng đó cho các lời gọi nối tiếp; nếu một phiên bản nào trả đối tượng mới thì giải phóng cả hai, không giải phóng một đối tượng hai lần.
    if (image !== null) image.release()
    if (chained !== context) chained.release()
    context.release()
  }
}
