// Lưu ảnh vừa chụp. Trên điện thoại: vào thư viện ảnh, chỉ xin quyền GHI (không đọc được ảnh nào khác của người dùng).
// Trên web (môi trường kiểm thử): tải về như một tệp.

import { Asset, requestPermissionsAsync } from "expo-media-library"
import { Platform } from "react-native"

export type SaveOutcome = "saved" | "downloaded"

/**
 * Xin quyền lưu ảnh. Gọi TRƯỚC khi chụp: nếu xin sau, người dùng từ chối thì ảnh đã chụp bị mất.
 * Danh sách quyền đọc truyền vào là rỗng để Android 13+ không xin READ_MEDIA_*; iOS chỉ xin quyền "thêm ảnh".
 */
export async function canSavePhotos(): Promise<boolean> {
  if (Platform.OS === "web") return true
  const permission = await requestPermissionsAsync(true, [])
  return permission.granted
}

export async function savePhoto(uri: string): Promise<SaveOutcome> {
  if (Platform.OS === "web") {
    const link = document.createElement("a")
    link.href = uri
    link.download = `standhere-${Date.now()}.jpg`
    link.click()
    return "downloaded"
  }
  await Asset.create(uri)
  return "saved"
}
