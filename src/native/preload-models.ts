// Nạp sớm các mô hình native NGAY khi app mở (trước cả lúc hỏi quyền camera), để tới khi màn hình camera dựng lên thì mô hình đã xong.
// Các hook (`useSegmenter`, `usePersonDetector`) dùng chung lần nạp này nên không nạp lần thứ hai. Lỗi ở đây bị nuốt có chủ ý:
// hook sẽ gặp lại đúng lỗi đó (hoặc thử lại, vì nạp hỏng không được nhớ) và báo lên màn hình như thường.

import { Platform } from "react-native"
import { preloadDetectorModel } from "../detector/person-detector"
import { preloadSegmentModel } from "../segment/segment-estimator"

export function preloadModels(): void {
  if (Platform.OS === "web") return
  for (const preload of [preloadSegmentModel, preloadDetectorModel]) {
    preload().catch(() => {})
  }
}
