// Phân tích MỘT ảnh nền do người dùng tải lên: cùng engine và cùng cách dựng "đất" như vòng camera (use-suggestion-loop.ts), nhưng chạy một lần
// trên ảnh tĩnh nên không cần bù chuyển động (SceneTracker) và không có góc máy: không có đường chân trời thì engine chạy ở chế độ tự do.
// Thuần TypeScript, có test.

import {
  type Analysis,
  analyzeFrame,
  DEEPLAB_ADE20K_32,
  type Frame,
  groundGridFromLabels,
  isLineRule,
  isSceneRule,
  type LabelGrid,
  type LineSegment,
  openingGridFromLabels,
  type RuleStyle,
  type SceneUnderstanding,
  type ShotStyle,
  usesLines,
} from "../engine"
import { detectLines, groundFromCloseness, withLabelGround } from "../scene"

/** Độ sâu: lưới `closeness` (lớn hơn = gần máy hơn) cùng cỡ khung. */
export type ClosenessGrid = {
  readonly width: number
  readonly height: number
  readonly closeness: Float32Array
}

/** Kết quả các mô hình trên ảnh nền; null = mô hình đó chưa có kết quả (đang nạp, hỏng, hoặc chạy trên web). */
export type BackgroundModels = {
  readonly depth: ClosenessGrid | null
  readonly labels: LabelGrid | null
}

export const NO_MODELS: BackgroundModels = { depth: null, labels: null }

/**
 * Dựng hiểu biết về cảnh cho engine từ kết quả các mô hình, cùng cách với vòng camera: đất suy từ độ sâu giao với đất từ nhãn (combine-ground.ts).
 * Khác vòng camera ở một điểm: không có góc máy nên không chặn phép suy đất theo độ chúi (`groundUsableAtTilt` coi "không biết" là dùng được).
 * null khi chưa có gì để đưa (engine chạy như khi chưa có cảnh). Lưới độ sâu khác cỡ khung là lỗi lập trình nên ném.
 */
export function sceneFromModels(
  frame: Frame,
  models: BackgroundModels,
  extras: { readonly lines?: readonly LineSegment[] } = {}
): SceneUnderstanding | null {
  const { width, height } = frame
  let scene: SceneUnderstanding | null = null
  if (models.depth !== null) {
    const grid = models.depth
    if (grid.width !== width || grid.height !== height)
      throw new Error(
        `Lưới độ sâu ${grid.width}×${grid.height} không khớp khung ${width}×${height}`
      )
    const ground = groundFromCloseness(grid.closeness, width, height)
    scene = { width, height, closeness: grid.closeness, ...(ground === null ? {} : { ground }) }
  }
  const labelGround =
    models.labels === null
      ? null
      : groundGridFromLabels(models.labels, DEEPLAB_ADE20K_32, width, height)
  scene = withLabelGround(scene, labelGround, width, height)
  // Cửa / cửa sổ (nhãn phân vùng) và đường thẳng (dò từ chính khung xám) chỉ có tác dụng với bố cục dựa vào cảnh; thêm vào cảnh đã có hoặc dựng cảnh mới chỉ gồm chúng.
  const openings = models.labels === null ? null : openingGridFromLabels(models.labels, DEEPLAB_ADE20K_32, width, height)
  if (openings === null && extras.lines === undefined) return scene
  return {
    ...(scene ?? { width, height }),
    ...(openings === null ? {} : { openings }),
    ...(extras.lines === undefined ? {} : { lines: extras.lines }),
  }
}

/** Đường thẳng của một khung, dò một lần cho mỗi khung (đổi bố cục / kiểu khung trên cùng ảnh không dò lại). */
const LINES_CACHE = new WeakMap<Frame, readonly LineSegment[]>()

function linesOf(frame: Frame): readonly LineSegment[] {
  let lines = LINES_CACHE.get(frame)
  if (lines === undefined) {
    lines = detectLines(frame)
    LINES_CACHE.set(frame, lines)
  }
  return lines
}

/**
 * Có đủ căn cứ để nói "đây là mặt đất / sàn" chưa? Chỉ NHÃN phân vùng biết đâu là đất (đường, sàn, cỏ…) và đâu là nước, cây, tường, trời.
 * Độ sâu một mình không phân biệt được mặt nước phẳng với sàn (đo trên 21 cảnh: khung có ≥30% dải chân là nước, chỉ độ sâu 8/21, chỉ nhãn 4/21),
 * còn không có mô hình nào thì khung rơi lên chỗ trống nhất, tức là trời (đất chỉ chiếm 19% dải chân của khung).
 * Chỗ đứng của người phải là đất hay sàn, nên chưa có nhãn thì không vẽ khung chứ không đoán.
 */
export function hasGroundEvidence(models: BackgroundModels): boolean {
  return models.labels !== null
}

export type BackgroundChoices = {
  readonly shot: ShotStyle
  readonly rule: RuleStyle
  /** Khung xám chi tiết hơn `frame` để dò đường thẳng (xem `ImageCapture.detail`); không có thì dò trên `frame`. */
  readonly detail?: Frame
}

/**
 * Khung gợi ý chỗ đứng trên ảnh nền. Không có người được chụp trong ảnh (đây là ảnh nền): ai có trong ảnh thì engine coi là vật cản như mọi thứ khác.
 * Không có đường chân trời (ảnh tải lên không có cảm biến) nên engine ở chế độ tự do. "Nửa người" và "Chân dung" là người đứng SÁT máy: khung tính từ mép dưới ảnh
 * (đáy khung = đáy ảnh, thân bị mép ảnh cắt), cao đúng một cỡ của kiểu khung, chỉ chọn vị trí ngang. "Toàn thân" đặt cả người lên chỗ đứng được trong ảnh.
 */
export function analyzeBackground(
  frame: Frame,
  models: BackgroundModels,
  { shot, rule, detail }: BackgroundChoices
): Analysis {
  const scene = sceneFromModels(frame, models, usesLines(rule) ? { lines: linesOf(detail ?? frame) } : {})
  const nearCamera = shot === "half" || shot === "portrait"
  return analyzeFrame(frame, {
    shot,
    rule,
    // Người sát máy có cỡ cố định theo kiểu khung. Người đứng nguyên thân với luật đường dọc (1/2, 1/3, vàng): cỡ khung theo chỗ đứng (xa thì nhỏ, gần thì lớn)
    // vì đầu phải chạm một đường ngang của luật. Xoắn ốc (mặt ở mắt xoắn ốc) và bố cục dựa vào cảnh (đứng đúng chỗ của đường, cửa, trục) cũng để cỡ khung theo chỗ đứng.
    // Tự động, đường chéo và tam giác không có đường ngang nào để bám: giữ dải cỡ riêng của kiểu chụp (cỡ nhỏ chỉ làm khung lơ lửng trên cao).
    ...(nearCamera ? { nearCamera: true } : isLineRule(rule) || rule === "spiral" || isSceneRule(rule) ? { wideSizes: true } : {}),
    ...(scene === null ? {} : { scene }),
  })
}

/**
 * Ảnh này không có chỗ nào đặt một người đứng (mặt hồ, biển, tường, trời)?
 * Là tính chất của ẢNH, không phụ thuộc kiểu khung người dùng đang chọn: hỏi engine ở kiểu toàn thân và đọc tín hiệu `stand-close` của chính nó
 * (khung toàn thân tốt nhất vẫn có dải chân gần như không có đất, xem `nearShotFallback`). Đo trên khung đang hiện thì sai: engine đã thay nó bằng khung nửa người
 * sát mép dưới (chân nằm ngoài ảnh nên không bị tính phạt đất), và khung nửa người / chân dung vốn không xét đất khi chân ngoài ảnh.
 * Người dùng không xoay máy được với ảnh tải lên, nên phải nói thẳng thay vì lặng lẽ vẽ khung lên nước.
 * Chưa có dữ liệu "đất" (chưa có mô hình nào xong) thì không khẳng định gì: false.
 */
export function hasNoStandingPlace(frame: Frame, models: BackgroundModels): boolean {
  const scene = sceneFromModels(frame, models)
  if (scene === null) return false
  const analysis = analyzeFrame(frame, { shot: "full", rule: "auto", scene })
  return analysis.best.hints.some((hint) => hint.code === "stand-close")
}
