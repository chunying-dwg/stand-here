// Mở bộ chọn ảnh của hệ điều hành để người dùng chọn MỘT ảnh nền.
// Không xin quyền đọc thư viện ảnh: iOS dùng PHPicker và Android dùng Photo Picker, đều chạy ngoài ứng dụng và chỉ đưa lại đúng ảnh người dùng chạm vào
// (khớp với lời cam kết trong app.json: ứng dụng không đọc các ảnh khác trong thư viện). Trên web là hộp thoại chọn tệp của trình duyệt.

import * as ImagePicker from "expo-image-picker"

export type PickedImage = {
  readonly uri: string
  /** Số đo hệ thống báo; có thể là 0, hoặc theo chiều chưa xoay (EXIF). Chỉ để chọn cạnh nào thu nhỏ trước (xem capture/image-frame.ts). */
  readonly width: number
  readonly height: number
}

/** null khi người dùng đóng bộ chọn mà không chọn gì. Lỗi của hệ thống được ném cho người gọi hiện lên màn hình. */
export async function pickBackground(): Promise<PickedImage | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsMultipleSelection: false,
    // Không cắt / sửa trong bộ chọn: ảnh nền được dùng nguyên vẹn.
    allowsEditing: false,
    quality: 1,
    exif: false,
    base64: false,
  })
  if (result.canceled) return null
  const asset = result.assets[0]
  if (asset === undefined) return null
  return { uri: asset.uri, width: asset.width, height: asset.height }
}
