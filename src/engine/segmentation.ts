// Từ nhãn phân vùng (mô hình nào cũng được) suy ra nền phía sau là loại gì, để cấp cho `backgroundHints` / `layoutTips`.
// Khối này KHÔNG chạy mô hình: nó nhận một lưới nhãn đã có sẵn và một bảng "lớp nào là loại nền nào". Đổi mô hình = đổi bảng, không đổi logic.
// Ngưỡng diện tích dưới đây được chọn bằng cách nhìn kết quả thật của một mô hình trên 8 ảnh mẫu (xem segmentation.test.ts),
// nghĩa là chưa có phép kiểm độc lập nào về độ chính xác — đó là việc còn lại khi có dữ liệu thật từ camera.

import { BACKGROUND_KINDS, type BackgroundKind } from "./background"
import type { Rect } from "./types"

/** Lưới nhãn: mỗi ô là chỉ số lớp (0..255) của mô hình, xếp từng hàng một, cùng khung hình với ảnh đã đưa vào mô hình. */
export type LabelGrid = {
  readonly width: number
  readonly height: number
  readonly labels: Uint8Array | Uint8ClampedArray
}

/** Bảng ánh xạ của một mô hình: chỉ số lớp nào thuộc loại nền nào. Lớp không có trong bảng (người, tường, đường…) bị bỏ qua. */
export type SegmentationScheme = {
  readonly name: string
  readonly kinds: Readonly<Record<number, BackgroundKind>>
  /** Chỉ số lớp mà người có thể đứng lên (sàn, đường, vỉa hè, cỏ, đất, cát…). Không có nghĩa là mô hình không có lớp đó: xem `groundGridFromLabels`. */
  readonly standable?: readonly number[]
  /** Chỉ số lớp là cửa ra vào hoặc cửa sổ (cho bố cục "khung trong khung"); xem `openingGridFromLabels`. */
  readonly openings?: readonly number[]
}

/** Tỉ lệ diện tích (0..1) của mỗi loại nền trong vùng đang xét. */
export type KindFractions = Readonly<Record<BackgroundKind, number>>

/**
 * Loại nền phải chiếm ít nhất chừng này diện tích mới tính là "có".
 * Cột điện mảnh nên ngưỡng nhỏ hơn hẳn; mảng hẹp ở chân trời (một dải cây) thì không đáng nói tới nên ngưỡng của cây cao.
 */
export const ENTER_FRACTION: Readonly<Record<BackgroundKind, number>> = {
  pole: 0.012,
  mountain: 0.12,
  water: 0.12,
  tree: 0.12,
}

/** Đã "có" rồi thì chỉ tắt khi tụt dưới ngưỡng bật nhân với hệ số này, để mép ngưỡng không nhấp nháy. */
export const EXIT_RATIO = 0.5

function zeroFractions(): Record<BackgroundKind, number> {
  return { pole: 0, mountain: 0, water: 0, tree: 0 }
}

/**
 * Diện tích mỗi loại nền trên phần ảnh nằm NGOÀI `exclude` (thường là khung gợi ý: chỗ người sẽ đứng che mất nền phía sau).
 * Mẫu số cũng chỉ tính phần ngoài, nên khoanh càng nhiều thì tỉ lệ của phần còn lại càng không bị pha loãng.
 */
export function kindFractions(
  grid: LabelGrid,
  scheme: SegmentationScheme,
  exclude?: Rect
): KindFractions {
  const { width, height, labels } = grid
  if (labels.length !== width * height)
    throw new Error(`Lưới nhãn sai kích thước: ${labels.length} ô, cần ${width}×${height}`)
  const kindIndexOf = new Int8Array(256).fill(-1)
  for (const [label, kind] of Object.entries(scheme.kinds))
    kindIndexOf[Number(label)] = BACKGROUND_KINDS.indexOf(kind)
  const counts = new Float64Array(BACKGROUND_KINDS.length)
  let total = 0
  for (let y = 0; y < height; y++) {
    const cy = (y + 0.5) / height
    const rowInside = exclude !== undefined && cy >= exclude.y && cy < exclude.y + exclude.h
    for (let x = 0; x < width; x++) {
      if (rowInside) {
        const cx = (x + 0.5) / width
        if (cx >= exclude.x && cx < exclude.x + exclude.w) continue
      }
      total++
      const index = kindIndexOf[labels[y * width + x] ?? 0] ?? -1
      if (index >= 0) counts[index] = (counts[index] ?? 0) + 1
    }
  }
  const fractions = zeroFractions()
  if (total === 0) return fractions
  BACKGROUND_KINDS.forEach((kind, i) => {
    fractions[kind] = (counts[i] ?? 0) / total
  })
  return fractions
}

/** Loại nền có mặt trong MỘT khung (không nhớ gì giữa các khung), theo thứ tự ưu tiên của `BACKGROUND_KINDS`. */
export function kindsFromFractions(fractions: KindFractions): BackgroundKind[] {
  return BACKGROUND_KINDS.filter((kind) => fractions[kind] >= ENTER_FRACTION[kind])
}

export function backgroundKindsFromLabels(
  grid: LabelGrid,
  scheme: SegmentationScheme,
  exclude?: Rect
): BackgroundKind[] {
  return kindsFromFractions(kindFractions(grid, scheme, exclude))
}

/**
 * Lưới "đứng được" (1 / 0) cùng kích thước khung hình `width × height`, lấy mẫu gần nhất từ lưới nhãn, để đưa vào `SceneUnderstanding.ground`.
 * Lưới nhãn và khung hình phải là CÙNG phần ảnh (cùng cách cắt); khác kích thước thì được, vì tọa độ được chuẩn hóa.
 * Trả về null khi bảng của mô hình không khai báo lớp đứng được: lúc đó không có dữ liệu "đất" (khác với "không có chỗ nào đứng được").
 * Người (hay lớp nào không nằm trong danh sách) tính là không đứng được, nên chỗ đang có người đứng cũng bị phạt.
 */
export function groundGridFromLabels(
  grid: LabelGrid,
  scheme: SegmentationScheme,
  width: number,
  height: number
): Float32Array | null {
  if (scheme.standable === undefined) return null
  return maskGridFromLabels(grid, scheme.standable, width, height)
}

/**
 * Lưới 0/1 (width×height) các ô thuộc cửa ra vào hoặc cửa sổ, cho bố cục "khung trong khung". null nếu bảng của mô hình không khai lớp nào (xem `SegmentationScheme.openings`).
 * Chỉ là nhãn của mô hình: tranh khung, tủ kính, bảng hiệu cũng có thể bị gọi là cửa sổ, và không có lớp "vòm" hay "cổng".
 */
export function openingGridFromLabels(
  grid: LabelGrid,
  scheme: SegmentationScheme,
  width: number,
  height: number
): Float32Array | null {
  if (scheme.openings === undefined) return null
  return maskGridFromLabels(grid, scheme.openings, width, height)
}

/** Lưới 0/1 các ô (lấy mẫu gần nhất từ lưới nhãn về `width`×`height`) có nhãn thuộc `classes`. */
function maskGridFromLabels(grid: LabelGrid, classes: readonly number[], width: number, height: number): Float32Array {
  if (grid.labels.length !== grid.width * grid.height)
    throw new Error(`Lưới nhãn sai kích thước: ${grid.labels.length} ô, cần ${grid.width}×${grid.height}`)
  const member = new Uint8Array(256)
  for (const label of classes) member[label] = 1
  const out = new Float32Array(width * height)
  for (let y = 0; y < height; y++) {
    const sy = Math.min(grid.height - 1, Math.floor(((y + 0.5) / height) * grid.height))
    for (let x = 0; x < width; x++) {
      const sx = Math.min(grid.width - 1, Math.floor(((x + 0.5) / width) * grid.width))
      out[y * width + x] = member[grid.labels[sy * grid.width + sx] ?? 0] ?? 0
    }
  }
  return out
}

export type BackgroundTrackerOptions = {
  /** Số lần quan sát liên tiếp "đủ diện tích" mới bật một loại nền. Mặc định 2: một khung nhiễu không đủ. */
  readonly confirmOn?: number
  /** Số lần quan sát liên tiếp "tụt dưới ngưỡng tắt" mới bỏ một loại nền. Mặc định 3: bỏ chậm hơn bật cho lời khuyên khỏi chớp. */
  readonly confirmOff?: number
}

/**
 * Làm mượt theo thời gian: mô hình phân vùng chạy thưa (vài lần mỗi giây) và nhãn ở rìa vùng hay nhảy.
 * Mỗi loại nền có hai ngưỡng (bật ≥ ENTER, tắt < ENTER × EXIT_RATIO); vùng giữa hai ngưỡng giữ nguyên trạng thái hiện tại.
 */
export class BackgroundTracker {
  private readonly confirmOn: number
  private readonly confirmOff: number
  private readonly active = new Set<BackgroundKind>()
  private readonly streak = new Map<BackgroundKind, number>()

  constructor(options: BackgroundTrackerOptions = {}) {
    this.confirmOn = Math.max(1, Math.round(options.confirmOn ?? 2))
    this.confirmOff = Math.max(1, Math.round(options.confirmOff ?? 3))
  }

  update(fractions: KindFractions): BackgroundKind[] {
    for (const kind of BACKGROUND_KINDS) {
      const value = fractions[kind]
      const enter = ENTER_FRACTION[kind]
      if (this.active.has(kind)) {
        const low = value < enter * EXIT_RATIO
        const run = low ? (this.streak.get(kind) ?? 0) + 1 : 0
        if (run >= this.confirmOff) {
          this.active.delete(kind)
          this.streak.delete(kind)
        } else this.streak.set(kind, run)
      } else {
        const high = value >= enter
        const run = high ? (this.streak.get(kind) ?? 0) + 1 : 0
        if (run >= this.confirmOn) {
          this.active.add(kind)
          this.streak.delete(kind)
        } else this.streak.set(kind, run)
      }
    }
    return this.current()
  }

  /** Các loại nền đang được coi là có, theo thứ tự ưu tiên. */
  current(): BackgroundKind[] {
    return BACKGROUND_KINDS.filter((kind) => this.active.has(kind))
  }

  /** Quên hết (đổi chế độ, đổi hướng máy đột ngột, hoặc tạm dừng camera). */
  reset(): void {
    this.active.clear()
    this.streak.clear()
  }
}
