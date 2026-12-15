// Phần thuần của việc đưa ảnh người dùng chọn về khung xám cho engine (phần gọi thư viện ảnh nằm ở grab-image.ts, tách ra để test không phải giả thư viện đó).

import { decode } from "jpeg-js"
import type { Frame } from "../engine"
import { base64ToBytes } from "./base64"
import { DETECTION_HEIGHT, frameSizeFor } from "./crop"
import { downscaleLuma } from "./downscale"
import { rgbaToFrame } from "./luma"
import type { DetectionImage } from "./grab-frame"

/** Số đo ảnh mà bộ chọn ảnh báo. Có thể là 0 (hệ thống không cho biết) hoặc theo chiều chưa xoay (EXIF) trên một số máy. */
export type ImageSize = { readonly width: number; readonly height: number }

/** Thu nhỏ theo MỘT cạnh (thư viện tự giữ tỉ lệ), nên số đo sai không làm méo ảnh. */
export type ResizeTarget = { readonly width: number } | { readonly height: number }

/**
 * Cạnh nào của ảnh gốc co về `DETECTION_HEIGHT` (cạnh DÀI nên là 320, như ảnh camera). null = không thu nhỏ: ảnh gốc đã nhỏ hơn cỡ đích thì giữ nguyên
 * (phóng to không thêm chi tiết mà còn đưa lưới mô hình to hơn cần). Số đo không dùng được (0, NaN) thì thu nhỏ theo chiều rộng.
 */
export function resizeTarget(size: ImageSize): ResizeTarget | null {
  const known =
    Number.isFinite(size.width) && Number.isFinite(size.height) && size.width > 0 && size.height > 0
  if (!known) return { width: DETECTION_HEIGHT }
  const landscape = size.width >= size.height
  const longSide = landscape ? size.width : size.height
  if (longSide <= DETECTION_HEIGHT) return null
  return landscape ? { width: DETECTION_HEIGHT } : { height: DETECTION_HEIGHT }
}

export type ImageCapture = {
  readonly frame: Frame
  /**
   * Khung xám ở độ phân giải của ảnh đã thu nhỏ (cạnh dài ~320) để dò đường thẳng: ở 96×128 các mép mềm (mép lối gạch, vỉa hè) tan mất và bộ dò gần như mù
   * (đo trên 21 cảnh: lối gạch 06 có 0 đường ở 128 px, đủ cả hai mép ở 320 px). Chỉ ảnh nền có; không có thì dùng `frame`.
   */
  readonly detail?: Frame
  /** Chính ảnh JPEG đã thu nhỏ: đây là ảnh đưa cho các mô hình, cùng vùng với `frame`. */
  readonly detection: DetectionImage
}

/**
 * Từ JPEG đã thu nhỏ (base64, không tiền tố) dựng khung xám cho engine. Tỉ lệ và kích thước lấy từ chính ảnh này chứ không từ số đo của bộ chọn ảnh.
 * Khung của engine lấy từ ảnh trung gian bằng cách lấy trung bình theo diện tích (downscale.ts), cùng đường với ảnh camera.
 */
export function imageCaptureFromJpeg(base64: string): ImageCapture {
  const raw = decode(base64ToBytes(base64), { useTArray: true, formatAsRGBA: true })
  if (!(raw.width > 0) || !(raw.height > 0)) throw new Error("Ảnh đã thu nhỏ rỗng")
  const size = frameSizeFor(raw.width / raw.height)
  const detail = rgbaToFrame(raw.data, raw.width, raw.height)
  const frame = downscaleLuma(detail, size.width, size.height)
  return { frame, detail, detection: { base64, width: raw.width, height: raw.height } }
}
