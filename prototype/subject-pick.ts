// Chọn "người được chụp" trong kết quả YOLO-seg: người có mặt nạ lớn nhất (đủ tin cậy). Người khác vẫn nằm trong occupancy như vật cản.
// Đây là phỏng đoán đơn giản: người đang được chụp thường đứng gần camera nhất nên chiếm nhiều ô nhất. Đám đông thì có thể chọn nhầm một người đứng gần.
import type { YoloResult } from "./yolo-seg"
import { COCO80 } from "./yolo-seg"

export const SUBJECT_MIN_SCORE = 0.4
/** Mặt nạ nhỏ hơn mức này (tỉ lệ ô của ảnh) coi là người ở xa, không phải chủ thể. */
export const SUBJECT_MIN_AREA = 0.01

export type PickedSubject = {
  /** Chỉ số trong `result.detections`. */
  readonly index: number
  /** Mặt nạ 0/1 trên lưới của YOLO (cùng gw×gh với occupancy), sẵn để đưa vào SceneUnderstanding.subject. */
  readonly mask: Float32Array
  /** Tỉ lệ ô của ảnh mà người đó chiếm. */
  readonly area: number
}

export function pickSubject(result: YoloResult, gridCells: number): PickedSubject | null {
  let best: PickedSubject | null = null
  result.detections.forEach((d, index) => {
    if (COCO80[d.classId] !== "person" || d.score < SUBJECT_MIN_SCORE) return
    const m = result.masks[index]
    if (m === undefined) return
    let on = 0
    for (let i = 0; i < m.length; i++) on += m[i] as number
    const area = on / gridCells
    if (area < SUBJECT_MIN_AREA) return
    if (best === null || area > best.area) best = { index, mask: Float32Array.from(m), area }
  })
  return best
}
