// Giữ kết quả mới nhất của các khối học máy và đưa nó về đúng chỗ trên khung hiện tại.
//
// Cách dùng trong vòng lặp camera:
//   mỗi khung:  const t = tracker.update(frame); analyzeFrame(frame, t.scene ? { scene: t.scene } : {}); if (t.refresh) chạyMôHìnhNếuRảnh(frame)
//   khi mô hình xong: tracker.submit(khungMàMôHìnhĐãChạyTrên, kếtQuả)
// `submit` nhận khung mà mô hình CHẠY TRÊN (không phải khung hiện tại), nên độ trễ của mô hình không làm lệch: `update` luôn
// ước lượng độ dịch trực tiếp từ khung đó tới khung hiện tại, không cộng dồn từng bước nhỏ (cộng dồn thì sai số trôi dần).

import type { Frame, SceneUnderstanding } from "../engine"
import { estimateShift, type Shift, shiftGrid, shiftLines } from "./motion"

export type TrackerOptions = {
  /** Dịch tối đa (điểm ảnh ở độ phân giải khung) còn bù được. Chạm mức này nghĩa là không còn tin được ước lượng (mặc định 10). */
  readonly maxShift?: number
  /** Dịch từ mức này trở lên thì đề nghị chạy lại mô hình (mặc định 5). */
  readonly refreshShift?: number
  /** Độ lệch độ sáng (0..255) sau khi dịch mà trên mức này coi là đã sang cảnh khác (mặc định 24). */
  readonly changeCost?: number
}

export type TrackedScene = {
  /** Hiểu biết về cảnh đã dịch về khung hiện tại; null nếu chưa có, hoặc không còn dùng được (dịch quá xa, đã sang cảnh khác). */
  readonly scene: SceneUnderstanding | null
  readonly shift: Shift | null
  /** true: kết quả mô hình đã cũ hoặc sắp cũ, nên chạy lại mô hình khi có thể. */
  readonly refresh: boolean
}

export class SceneTracker {
  private readonly maxShift: number
  private readonly refreshShift: number
  private readonly changeCost: number
  private reference: Frame | null = null
  private scene: SceneUnderstanding | null = null

  constructor(options: TrackerOptions = {}) {
    this.maxShift = options.maxShift ?? 10
    this.refreshShift = options.refreshShift ?? 5
    this.changeCost = options.changeCost ?? 24
  }

  /** Mô hình đã chạy xong trên `reference`. Lưới trong `scene` phải cùng kích thước khung. */
  submit(reference: Frame, scene: SceneUnderstanding): void {
    if (scene.width !== reference.width || scene.height !== reference.height)
      throw new Error(`SceneTracker.submit: cảnh ${scene.width}×${scene.height} không khớp khung ${reference.width}×${reference.height}`)
    this.reference = reference
    this.scene = scene
  }

  clear(): void {
    this.reference = null
    this.scene = null
  }

  update(current: Frame): TrackedScene {
    const reference = this.reference
    const scene = this.scene
    if (reference === null || scene === null) return { scene: null, shift: null, refresh: true }
    const shift = estimateShift(reference, current, this.maxShift)
    const far = Math.max(Math.abs(shift.dx), Math.abs(shift.dy))
    if (shift.cost > this.changeCost || far >= this.maxShift) return { scene: null, shift, refresh: true }

    const { width, height } = scene
    const aligned: SceneUnderstanding = {
      width,
      height,
      ...(scene.occupancy === undefined ? {} : { occupancy: shiftGrid(scene.occupancy, width, height, shift.dx, shift.dy, 0) }),
      ...(scene.closeness === undefined ? {} : { closeness: shiftGrid(scene.closeness, width, height, shift.dx, shift.dy, "clamp") }),
      // Phần mới lộ ra ở mép chưa có dữ liệu: lấy lại giá trị mép (đoán rằng đất vẫn tiếp tục) thay vì coi là "không đứng được".
      ...(scene.ground === undefined ? {} : { ground: shiftGrid(scene.ground, width, height, shift.dx, shift.dy, "clamp") }),
      // Ô cửa dịch theo máy; phần mới lộ ra ở mép coi như không có cửa (khác với đất: không đoán rằng cửa kéo dài ra ngoài khung).
      ...(scene.openings === undefined ? {} : { openings: shiftGrid(scene.openings, width, height, shift.dx, shift.dy, 0) }),
      ...(scene.lines === undefined ? {} : { lines: shiftLines(scene.lines, shift.dx / width, shift.dy / height) }),
    }
    return { scene: aligned, shift, refresh: far >= this.refreshShift }
  }
}
