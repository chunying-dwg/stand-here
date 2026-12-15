// Tiền xử lý ảnh và đọc đầu ra của bộ nhận diện người native (EfficientDet-Lite0 int8 đã gắn hậu xử lý, chạy bằng react-native-fast-tflite).
// Thuần TypeScript. Mô hình: vào uint8 [1,320,320,3] (RGB thô, ảnh bị kéo giãn về hình vuông như thư viện Task của TFLite);
// ra theo thứ tự: boxes [1,25,4] (ymin,xmin,ymax,xmax chuẩn hóa), classes [1,25] (COCO 0-based, người = 0), scores [1,25], count [1].
// Đối chiếu với đầu ra thật của mô hình trong `fixtures/native-golden.ts` (do prototype/segmentation/export_detector_golden.py tạo).

import type { PersonBox } from "./protocol"

/** Cạnh vuông đầu vào của mô hình. */
export const DETECTOR_SIDE = 320
/** Số khung tối đa mô hình trả về. */
export const DETECTOR_MAX_RESULTS = 25
/** Chỉ số lớp "người" trong đầu ra (nhãn COCO không có lớp nền, nên người là 0). */
export const PERSON_CLASS = 0
/** Ngưỡng điểm của bộ nhận diện: bằng ngưỡng của trang MediaPipe cũ (0,3); việc lọc chặt hơn do `largestPerson` quyết. */
export const MIN_DETECTION_SCORE = 0.3
/** Số người tối đa giữ lại (như `maxResults` của trang cũ). */
export const MAX_PEOPLE = 10

/** RGBA (side×side, mỗi điểm 4 byte) -> uint8 NHWC (side*side*3): RGB thô, mô hình tự chuẩn hóa bên trong. */
export function toUint8Input(rgba: Uint8Array | Uint8ClampedArray, side: number): Uint8Array {
  const plane = side * side
  if (rgba.length < plane * 4) throw new Error(`ảnh có ${rgba.length} byte, cần ${plane * 4}`)
  const out = new Uint8Array(plane * 3)
  for (let i = 0; i < plane; i++) {
    out[i * 3] = rgba[i * 4] as number
    out[i * 3 + 1] = rgba[i * 4 + 1] as number
    out[i * 3 + 2] = rgba[i * 4 + 2] as number
  }
  return out
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

/**
 * Đầu ra thô của mô hình -> danh sách người. Giữ lớp người có điểm ≥ ngưỡng, kẹp khung vào ảnh, bỏ khung gần như rỗng.
 * Mô hình đã xếp theo điểm giảm dần nên thứ tự được giữ nguyên.
 */
export function decodePeople(
  boxes: ArrayLike<number>,
  classes: ArrayLike<number>,
  scores: ArrayLike<number>,
  count: number
): PersonBox[] {
  const n = Math.min(Math.max(0, Math.floor(count)), DETECTOR_MAX_RESULTS)
  if (boxes.length < n * 4 || classes.length < n || scores.length < n)
    throw new Error(`đầu ra thiếu: ${boxes.length}/${classes.length}/${scores.length} cho ${n} khung`)
  const people: PersonBox[] = []
  for (let i = 0; i < n && people.length < MAX_PEOPLE; i++) {
    const score = scores[i] as number
    if (Math.round(classes[i] as number) !== PERSON_CLASS || !(score >= MIN_DETECTION_SCORE)) continue
    const ymin = clamp01(boxes[i * 4] as number)
    const xmin = clamp01(boxes[i * 4 + 1] as number)
    const ymax = clamp01(boxes[i * 4 + 2] as number)
    const xmax = clamp01(boxes[i * 4 + 3] as number)
    const w = xmax - xmin
    const h = ymax - ymin
    if (w > 0.001 && h > 0.001) people.push({ box: { x: xmin, y: ymin, w, h }, score: clamp01(score) })
  }
  return people
}
