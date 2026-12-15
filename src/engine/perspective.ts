// Hình học phối cảnh: người đứng trên mặt đất phẳng, camera cầm tay ở một độ cao và một góc nghiêng nào đó.
//
// Với camera nhìn ngang tầm `C` (m) và người cao `P` (m) đứng cách camera `d`, chiều cao người trong khung là H = P·k/d (k = số khung hình trên một đơn vị tan góc).
// Chân người nằm dưới đường chân trời một đoạn H·C/P, đỉnh đầu nằm trên đường chân trời một đoạn H·(P−C)/P. Vậy một khi biết đường chân trời,
// cỡ người (xa/gần) quyết định luôn vị trí dọc của khung: người xa thì nhỏ và cao hơn, người gần thì lớn và thấp hơn, chân luôn chạm sàn.
// Đường chân trời lấy từ góc ngẩng/chúi của máy (cảm biến gia tốc), không dò từ ảnh.
//
// Mọi hằng số là giả định chưa đo trên máy thật: người cao 1,65 m, máy cầm ngang ngực 1,4 m, góc nhìn dọc 65° (camera chính của đa số điện thoại, chụp dọc).

import type { ShotPreset } from "./shots"

export const PERSON_HEIGHT_M = 1.65
export const CAMERA_HEIGHT_M = 1.4
/** Độ cao camera chia cho chiều cao người. */
export const CAMERA_HEIGHT_RATIO = CAMERA_HEIGHT_M / PERSON_HEIGHT_M
export const DEFAULT_VFOV_DEG = 65

/** Khoảng chừa tối thiểu giữa khung và mép trên / mép dưới của ảnh. */
const TOP_MARGIN = 0.02
const BOTTOM_MARGIN = 0.02
/** Máy nằm gần ngang (màn hình hướng lên/xuống) thì không xác định được góc: thành phần y của trọng lực nhỏ hơn mức này. */
const MIN_UPRIGHT = 0.3

/** Góc của máy ảnh sau, theo hướng GIAO DIỆN (đang cầm dọc hoặc cầm ngang). */
export type CameraPose = {
  /** Độ: dương = camera ngẩng lên, âm = chúi xuống. 0 = nhìn ngang. */
  readonly elevationDeg: number
  /** Độ: góc xoay quanh trục nhìn so với "lên" của màn hình; 0 = máy thẳng. */
  readonly rollDeg: number
}

export type Gravity = { readonly x: number; readonly y: number; readonly z: number }

/** Giao diện đang đứng (cao hơn rộng) hay nằm ngang. Khác hướng VẬT LÝ của máy: giao diện bị khóa dọc mà máy xoay ngang thì giao diện vẫn "đứng". */
export type InterfaceOrientation = "portrait" | "landscape"

/**
 * Dấu của số đo gia tốc kế. iOS (CoreMotion) trả HƯỚNG TRỌNG LỰC ("xuống": máy nằm ngửa thì z = −1) còn Android trả PHẢN LỰC ("lên": máy nằm ngửa thì z = +1),
 * nên hai nền tảng ngược dấu nhau (expo-sensors không đổi dấu: iOS lấy thẳng `acceleration` của CoreMotion, Android lấy `values / GRAVITY_EARTH`).
 */
export type GravityConvention = "gravity" | "reaction"

export type PoseOptions = {
  /** Hướng giao diện (mặc định: đứng). Chỉ trả góc máy khi máy được cầm đúng hướng đó; lệch hướng (giao diện đứng mà máy nằm ngang…) thì null. */
  readonly orientation?: InterfaceOrientation
  /**
   * Quy ước dấu của số đo. Cầm ngang BẮT BUỘC có: máy xoay ngang có hai chiều (trái / phải) đều hợp lệ nên không suy dấu từ chính số đo được.
   * Cầm dọc không cần (đỉnh máy luôn hướng lên nên dấu suy được).
   */
  readonly convention?: GravityConvention
}

const toDeg = (rad: number): number => (rad * 180) / Math.PI
const toRad = (deg: number): number => (deg * Math.PI) / 180

/**
 * Góc máy từ số đo gia tốc kế (đơn vị g; trục x sang phải, y lên đỉnh máy, z ra khỏi màn hình; camera sau nhìn theo −z).
 *
 * Cầm DỌC (mặc định): iOS trả hướng trọng lực còn Android trả phản lực (ngược dấu nhau), nên dấu được chọn sao cho "hướng xuống" có thành phần y âm:
 * máy cầm dọc thì đỉnh máy luôn hướng lên, điều đó đúng trên cả hai nền tảng. Trả null nếu máy nằm gần ngang hoặc số đo vô nghĩa.
 *
 * Cầm NGANG (`orientation: "landscape"`): "lên" của màn hình là trục x, phía đối diện với hướng xuống. Góc ngẩng không phụ thuộc cách xoay
 * (là góc giữa trục camera và mặt phẳng ngang) nên vẫn là asin của thành phần z; chỉ góc xoay tính lại theo trục "lên" mới. Cần `convention`.
 * Trả null nếu máy không nằm ngang đủ (cầm dọc, hoặc nằm phẳng).
 */
export function poseFromGravity(g: Gravity, options: PoseOptions = {}): CameraPose | null {
  const norm = Math.hypot(g.x, g.y, g.z)
  if (!Number.isFinite(norm) || norm < 0.5) return null
  const landscape = options.orientation === "landscape"
  if (landscape) {
    if (options.convention === undefined) return null
    if (Math.abs(g.x) / norm < MIN_UPRIGHT) return null
    const s = options.convention === "gravity" ? 1 : -1
    const down = { x: (s * g.x) / norm, y: (s * g.y) / norm, z: (s * g.z) / norm }
    const elevationDeg = toDeg(Math.asin(Math.max(-1, Math.min(1, down.z))))
    // Trục "lên" của màn hình ngược chiều với hướng xuống dọc theo x; trục "phải" của màn hình là ±y sao cho (phải × lên) = z (tay phải).
    const rollDeg = down.x > 0 ? toDeg(Math.atan2(down.y, down.x)) : toDeg(Math.atan2(-down.y, -down.x))
    return { elevationDeg, rollDeg }
  }
  if (Math.abs(g.y) / norm < MIN_UPRIGHT) return null
  const s = g.y > 0 ? -1 : 1
  const down = { x: (s * g.x) / norm, y: (s * g.y) / norm, z: (s * g.z) / norm }
  const elevationDeg = toDeg(Math.asin(Math.max(-1, Math.min(1, down.z))))
  const rollDeg = toDeg(Math.atan2(down.x, -down.y))
  return { elevationDeg, rollDeg }
}

/** Làm mượt số đo gia tốc (tay run): trung bình mũ, `alpha` càng nhỏ càng mượt. */
export function smoothGravity(previous: Gravity | null, next: Gravity, alpha = 0.25): Gravity {
  if (previous === null) return next
  return {
    x: previous.x + (next.x - previous.x) * alpha,
    y: previous.y + (next.y - previous.y) * alpha,
    z: previous.z + (next.z - previous.z) * alpha,
  }
}

/** Vị trí đường chân trời trong khung (0 = mép trên, 1 = mép dưới) khi camera ngẩng `elevationDeg` độ. Ngẩng lên thì chân trời tụt xuống. */
export function horizonYFromElevation(elevationDeg: number, vfovDeg = DEFAULT_VFOV_DEG): number {
  return 0.5 + Math.tan(toRad(elevationDeg)) / (2 * Math.tan(toRad(vfovDeg) / 2))
}

/**
 * Phải ngẩng thêm bao nhiêu độ để một đường nằm ngang đang ở `fromY` trong khung dời tới `toY` (độ; âm = phải chúi xuống).
 * Đường dời lên trong khung (toY < fromY) thì phải chúi máy xuống: ngược chiều với việc ngẩng lên làm chân trời tụt xuống.
 * Chỉ phụ thuộc vị trí trong khung, không cần biết góc máy hiện tại.
 */
export function elevationChangeFor(fromY: number, toY: number, vfovDeg = DEFAULT_VFOV_DEG): number {
  const k = 2 * Math.tan(toRad(vfovDeg) / 2)
  return toDeg(Math.atan((0.5 - fromY) * k) - Math.atan((0.5 - toY) * k))
}

/** Đỉnh đầu của người cao `personHeight` (so với chiều cao khung hình) nằm ở đâu khi đường chân trời ở `horizonY`. */
export function headTopY(horizonY: number, personHeight: number, ratio = CAMERA_HEIGHT_RATIO): number {
  return horizonY - (1 - ratio) * personHeight
}

/**
 * Các cặp (y, h) của khung đúng phối cảnh cho một kiểu chụp: mỗi chiều cao khung h ứng với một cỡ người H = h / fraction,
 * và H xác định y (đỉnh đầu). Bỏ những cỡ làm khung tràn ra ngoài ảnh. Rỗng nghĩa là ở góc máy này không có chỗ nào vừa.
 */
export function perspectiveBands(
  shot: ShotPreset,
  horizonY: number,
  ratio = CAMERA_HEIGHT_RATIO
): { readonly y: number; readonly h: number }[] {
  const out: { y: number; h: number }[] = []
  for (const h of shot.heights) {
    const y = headTopY(horizonY, h / shot.fraction, ratio)
    if (y < TOP_MARGIN || y + h > 1 - BOTTOM_MARGIN) continue
    out.push({ y, h })
  }
  return out
}
