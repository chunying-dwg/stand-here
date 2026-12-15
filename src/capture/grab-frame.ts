// Chụp một ảnh từ camera Expo rồi đưa về khung xám 96×128 cho engine.
// expo-camera không đưa từng khung hình video cho JS, nên đường này đi qua ảnh tĩnh: chụp → cắt 3:4 → thu nhỏ → giải mã JPEG.
// Ảnh gốc của camera chỉ được mở MỘT lần mỗi lần chụp (cả chục megapixel, giải mã đầy đủ chiếm vài chục MB): cắt + thu nhỏ một lần xuống cỡ ảnh nhận diện (240×320),
// khung của engine lấy từ chính ảnh đó bằng cách lấy trung bình theo diện tích (downscale.ts), không mở lại ảnh gốc.
// Chậm (khoảng 2 khung/giây là cùng); đường thời gian thực cần frame processor của react-native-vision-camera (xem docs/DESIGN.md).

import type { CameraCapturedPicture, CameraPictureOptions } from "expo-camera"
import { decode } from "jpeg-js"
import type { Frame } from "../engine"
import { base64ToBytes } from "./base64"
import { cameraLock } from "./camera-lock"
import { coverCrop, detectionSizeFor, frameSizeFor } from "./crop"
import { downscaleLuma } from "./downscale"
import { rgbaToFrame } from "./luma"
import { MIRROR_PICTURE } from "./mirror"
import { renderJpeg, type RenderJpegOptions } from "./render-jpeg"
import { removeTemp } from "./temp-file"

/** Tỉ lệ khung phân tích khi không nói gì khác: 3:4, đúng khung ảnh của camera. */
export const DEFAULT_FRAME_ASPECT = 3 / 4

/** Chất lượng JPEG của ảnh trung gian. Đo trên 110 ảnh: tăng lên 0,95 hay 1 gần như không đổi khung engine (độ lệch độ sáng 3,26 → 3,19 → 3,18 trên 255), nên giữ nhỏ gọn. */
const WORKING_JPEG_QUALITY = 0.8

/** Ảnh JPEG (base64, không có tiền tố data:) gửi đi nhận diện người; cùng vùng cắt với khung của engine nhưng phân giải cao hơn. */
export type DetectionImage = {
  readonly base64: string
  readonly width: number
  readonly height: number
}

export type Capture = {
  readonly frame: Frame
  /** Khung xám ở độ phân giải của ảnh trung gian (240×320) để dò đường thẳng: ở khung của engine (96×128) các mép mềm tan mất. Đã giải mã sẵn nên không tốn thêm lần mở ảnh. */
  readonly detail: Frame
  /** Chỉ có khi người gọi xin (`withDetection`): làm thêm ảnh này tốn thêm một lần cắt + mã hóa. */
  readonly detection: DetectionImage | null
}

/** Chỉ phần của camera mà việc chụp dùng tới (để test đưa vào một camera giả mà không phải ép kiểu). */
export type GrabCamera = {
  takePictureAsync(options?: CameraPictureOptions): Promise<CameraCapturedPicture>
}

/** `aspect` là tỉ lệ rộng/cao của phần ảnh người dùng đang nhìn thấy trên màn hình (cắt giữa ảnh camera). */
export async function grabFrame(camera: GrabCamera, aspect = DEFAULT_FRAME_ASPECT): Promise<Frame> {
  return (await grabCapture(camera, aspect, false)).frame
}

/** Chụp một lần, trả khung xám cho engine và (nếu xin) cả ảnh phân giải cao hơn cho bộ nhận diện người, cùng một vùng cắt. */
export async function grabCapture(camera: GrabCamera, aspect: number, withDetection: boolean): Promise<Capture> {
  const { width: frameWidth, height: frameHeight } = frameSizeFor(aspect)
  const photo = await cameraLock.run(() =>
    camera.takePictureAsync({
      quality: 0.3,
      shutterSound: false,
      isImageMirror: MIRROR_PICTURE,
    })
  )
  try {
    const crop = coverCrop(photo.width, photo.height, frameWidth / frameHeight)
    // Ảnh gốc được mở đúng một lần ở đây. Cùng `crop` với khung engine: hộp người đo trên ảnh này dùng thẳng được trên khung engine.
    const size = detectionSizeFor(aspect)
    const base64 = await renderBase64(photo.uri, { crop, size, compress: WORKING_JPEG_QUALITY })
    const raw = decode(base64ToBytes(base64), { useTArray: true, formatAsRGBA: true })
    if (raw.width !== size.width || raw.height !== size.height)
      throw new Error(`Ảnh thu nhỏ sai kích thước: ${raw.width}×${raw.height}`)
    // Lấy khung engine từ ảnh trung gian, không phải từ ảnh gốc: luôn cùng một đường dù có xin nhận diện hay không, nên các khung không nhảy theo từng lần.
    const detail = rgbaToFrame(raw.data, raw.width, raw.height)
    const frame = downscaleLuma(detail, frameWidth, frameHeight)
    return { frame, detail, detection: withDetection ? { base64, width: size.width, height: size.height } : null }
  } finally {
    removeTemp(photo.uri)
  }
}

/** Cắt + lưu rồi lấy base64. Tệp tạm của kết quả bị xóa ngay (chỉ cần dữ liệu), kể cả khi thiếu base64. */
async function renderBase64(sourceUri: string, options: Omit<RenderJpegOptions, "base64">): Promise<string> {
  const saved = await renderJpeg(sourceUri, { ...options, base64: true })
  removeTemp(saved.uri)
  if (saved.base64 === undefined) throw new Error("Không lấy được dữ liệu ảnh đã cắt")
  return saved.base64
}
