import { File } from "expo-file-system"

/** Mỗi lần chụp để lại một tệp tạm; chạy vài khung/giây thì cả giờ sẽ đầy bộ nhớ nếu không xóa. */
export function removeTemp(uri: string): void {
  if (!uri.startsWith("file://")) return // web trả data URI, không có tệp
  try {
    new File(uri).delete()
  } catch {
    // tệp đã bị hệ điều hành dọn trước: không ảnh hưởng gì
  }
}
