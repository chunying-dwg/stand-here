// Chụp ảnh cho người dùng (khác grabFrame, ảnh phân tích 96×128): chất lượng cao nhất, có tiếng màn trập, không lật trừ khi là web kiểm thử.
// Trả về địa chỉ tệp tạm; người gọi phải lưu rồi gọi removeTemp.

import type { CameraView } from "expo-camera"
import { cameraLock } from "./camera-lock"
import { coverCrop } from "./crop"
import { MIRROR_PICTURE } from "./mirror"
import { renderJpeg } from "./render-jpeg"
import { removeTemp } from "./temp-file"

/**
 * `cropAspect` (rộng/cao) khác null thì cắt ảnh chính giữa cho đúng tỉ lệ đó (tỉ lệ khung hình người dùng đã chọn: 9:16, 1:1…);
 * null thì giữ nguyên ảnh camera. Ảnh đã đúng tỉ lệ thì không cắt lại (khỏi nén JPEG thêm một lần).
 * Ảnh đã cắt được lưu lại với chất lượng cao nhất của bộ mã hóa, nhưng vẫn là một lần nén JPEG nữa so với ảnh gốc.
 */
export async function takePhoto(camera: CameraView, cropAspect: number | null = null): Promise<string> {
  const photo = await cameraLock.run(() =>
    camera.takePictureAsync({ quality: 1, isImageMirror: MIRROR_PICTURE })
  )
  if (cropAspect === null) return photo.uri
  const crop = coverCrop(photo.width, photo.height, cropAspect)
  if (crop.width === photo.width && crop.height === photo.height) return photo.uri
  try {
    const saved = await renderJpeg(photo.uri, { crop, compress: 1 })
    return saved.uri
  } finally {
    removeTemp(photo.uri)
  }
}
