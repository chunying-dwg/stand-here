// Bố cục vùng xem trước theo hướng màn hình và tỉ lệ khung hình người dùng chọn. Hàm thuần: không đụng React Native, có test.
//
// Có hai khái niệm tách biệt:
//  - "vùng" (region): phần màn hình đang là khung ảnh. Engine chỉ chấm phần này, lưới và khung gợi ý nằm trong nó, ảnh lưu cắt đúng theo nó.
//  - "camera": ảnh camera phủ kín vùng kiểu "cover": vừa chiều cao hoặc vừa chiều rộng, phần thừa bị cắt bỏ ở hai bên (hoặc trên dưới).
//    Ảnh camera luôn 3:4 khi màn hình ĐỨNG và 4:3 khi màn hình NGANG (camera xoay theo màn hình: expo-camera chụp và hiển thị theo hướng giao diện).
//
// Màn hình ngang thì mọi thứ lật theo: vùng "Toàn màn hình" phủ cả màn hình ngang, và các tỉ lệ cố định lật chiều (3:4 → 4:3, 9:16 → 16:9; 1:1 giữ nguyên).
// Trước khi có chế độ ngang, vùng luôn là dải đứng 3:4 giữa màn hình ngang (hai bên đen) nên khung gợi ý cũng chỉ nằm trong dải đứng đó.

import { DEFAULT_VFOV_DEG } from "../engine"

/** Hướng màn hình: đứng (cao ≥ rộng) hoặc ngang (rộng > cao). */
export type Orientation = "portrait" | "landscape"

/** Tỉ lệ rộng/cao của ảnh camera khi màn hình đứng. */
export const CAMERA_ASPECT = 3 / 4
/** Tỉ lệ rộng/cao của ảnh camera khi màn hình ngang. */
export const CAMERA_ASPECT_LANDSCAPE = 4 / 3

/** Màn hình rộng hơn cao thì là ngang; vuông hoặc cao hơn rộng là đứng. */
export function orientationOf(screenWidth: number, screenHeight: number): Orientation {
  return screenWidth > screenHeight ? "landscape" : "portrait"
}

export function cameraAspectFor(orientation: Orientation): number {
  return orientation === "landscape" ? CAMERA_ASPECT_LANDSCAPE : CAMERA_ASPECT
}

export type RatioChoice = "full" | "3x4" | "9x16" | "1x1"

export const RATIO_CHOICES: readonly RatioChoice[] = ["full", "3x4", "9x16", "1x1"]
export const DEFAULT_RATIO: RatioChoice = "full"

const LABELS_VI: Readonly<Record<Orientation, Readonly<Record<RatioChoice, string>>>> = {
  portrait: { full: "Toàn màn hình", "3x4": "3:4", "9x16": "9:16", "1x1": "1:1 (vuông)" },
  landscape: { full: "Toàn màn hình", "3x4": "4:3", "9x16": "16:9", "1x1": "1:1 (vuông)" },
}

const SHORT_VI: Readonly<Record<Orientation, Readonly<Record<RatioChoice, string>>>> = {
  portrait: { full: "Đầy", "3x4": "3:4", "9x16": "9:16", "1x1": "1:1" },
  landscape: { full: "Đầy", "3x4": "4:3", "9x16": "16:9", "1x1": "1:1" },
}

/** Tên đầy đủ (trong danh sách chọn). Màn hình ngang thì ghi tỉ lệ đã lật (4:3, 16:9). */
export function ratioLabelVi(ratio: RatioChoice, orientation: Orientation = "portrait"): string {
  return LABELS_VI[orientation][ratio]
}

/** Tên ngắn (trên nút). */
export function ratioShortVi(ratio: RatioChoice, orientation: Orientation = "portrait"): string {
  return SHORT_VI[orientation][ratio]
}

/** Tỉ lệ rộng/cao của các lựa chọn có tỉ lệ cố định khi màn hình đứng. "full" không có: nó theo hình dạng màn hình. */
const FIXED_ASPECT: Readonly<Record<Exclude<RatioChoice, "full">, number>> = {
  "3x4": 3 / 4,
  "9x16": 9 / 16,
  "1x1": 1,
}

/** Tỉ lệ rộng/cao của lựa chọn cố định ở hướng màn hình đó: màn hình ngang thì lật (3:4 → 4:3). */
function fixedAspect(ratio: Exclude<RatioChoice, "full">, orientation: Orientation): number {
  const portrait = FIXED_ASPECT[ratio]
  return orientation === "landscape" ? 1 / portrait : portrait
}

export type Box = {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

export type PreviewLayout = {
  /** Hướng màn hình mà bố cục này dành cho. */
  readonly orientation: Orientation
  /** Vùng khung ảnh trên màn hình (đơn vị điểm của màn hình). */
  readonly region: Box
  /** Vị trí và cỡ của ảnh camera, TÍNH TỪ góc trên trái của vùng (thường âm: phần thừa bị vùng cắt bỏ). */
  readonly camera: Box
  /** Tỉ lệ rộng/cao của vùng: tỉ lệ khung đưa cho engine phân tích. */
  readonly aspect: number
  /**
   * Tỉ lệ để cắt ảnh lưu cho khớp vùng; null = để nguyên ảnh camera.
   * "Toàn màn hình" là null để giữ như trước: ảnh lưu là cả khung của camera, rộng hơn phần đang thấy trên điện thoại.
   */
  readonly photoAspect: number | null
  /** Góc nhìn DỌC (độ) của phần ảnh đang hiện trong vùng: để đổi góc ngẩng/chúi của máy thành vị trí đường chân trời trong khung (xem `visibleVfovDeg`). */
  readonly vfovDeg: number
}

/**
 * Góc nhìn dọc của phần camera đang hiện trong vùng. Cạnh DÀI của ảnh camera ứng với `DEFAULT_VFOV_DEG` (65°, ước lượng chưa đo); các chiều khác suy theo
 * độ dài điểm ảnh: tan(góc/2) tỉ lệ thuận với độ dài. Màn hình đứng và vùng cao bằng ảnh camera (cả "Toàn màn hình" lẫn 3:4, 9:16) thì đúng 65°;
 * vùng bị cắt bớt theo chiều dọc (1:1 đứng, và cả màn hình ngang) thì hẹp lại. Không tính điều này thì đường chân trời trong khung dịch sai khi nghiêng máy.
 */
export function visibleVfovDeg(camera: Box, region: Box): number {
  const longSide = Math.max(camera.width, camera.height)
  const half = (DEFAULT_VFOV_DEG * Math.PI) / 360
  return (2 * Math.atan((Math.tan(half) * region.height) / longSide) * 180) / Math.PI
}

function coverCamera(region: Box, cameraAspect: number): Box {
  const regionAspect = region.width / region.height
  // Ảnh camera hẹp hơn vùng thì vừa chiều rộng (thừa trên dưới), ngược lại vừa chiều cao (thừa hai bên).
  const width = regionAspect <= cameraAspect ? region.height * cameraAspect : region.width
  const height = regionAspect <= cameraAspect ? region.height : region.width / cameraAspect
  return { left: (region.width - width) / 2, top: (region.height - height) / 2, width, height }
}

function build(
  orientation: Orientation,
  region: Box,
  aspect: number,
  photoAspect: number | null
): PreviewLayout {
  const camera = coverCamera(region, cameraAspectFor(orientation))
  return {
    orientation,
    region,
    camera,
    aspect,
    photoAspect,
    vfovDeg: visibleVfovDeg(camera, region),
  }
}

/** Bố cục xem trước cho màn hình `screenWidth` × `screenHeight` (điểm) và tỉ lệ đã chọn. Hướng màn hình suy từ chính kích thước. */
export function previewLayout(
  screenWidth: number,
  screenHeight: number,
  ratio: RatioChoice
): PreviewLayout {
  if (!(screenWidth > 0) || !(screenHeight > 0))
    throw new Error("previewLayout: kích thước màn hình phải dương")
  const orientation = orientationOf(screenWidth, screenHeight)
  const cameraAspect = cameraAspectFor(orientation)
  if (ratio === "full") {
    if (orientation === "landscape") {
      // Camera rộng bằng màn hình; vùng là phần camera nằm trong màn hình (thấp hơn camera trên điện thoại ngang: cắt bớt trên dưới).
      const cameraHeight = screenWidth / cameraAspect
      const height = Math.min(screenHeight, cameraHeight)
      const region: Box = { left: 0, top: (screenHeight - height) / 2, width: screenWidth, height }
      return build(orientation, region, region.width / region.height, null)
    }
    // Như trước: camera cao bằng màn hình, đúng 3:4; vùng là phần camera nằm trong màn hình (hẹp hơn 3:4 trên điện thoại).
    const cameraWidth = screenHeight * cameraAspect
    const width = Math.min(screenWidth, cameraWidth)
    const region: Box = { left: (screenWidth - width) / 2, top: 0, width, height: screenHeight }
    return build(orientation, region, region.width / region.height, null)
  }
  const aspect = fixedAspect(ratio, orientation)
  // Vùng to nhất có tỉ lệ đó mà còn nằm trọn trong màn hình, đặt giữa.
  const fitsWidth = aspect >= screenWidth / screenHeight
  const width = fitsWidth ? screenWidth : screenHeight * aspect
  const height = fitsWidth ? screenWidth / aspect : screenHeight
  const region: Box = {
    left: (screenWidth - width) / 2,
    top: (screenHeight - height) / 2,
    width,
    height,
  }
  return build(orientation, region, aspect, aspect)
}

/**
 * Tỉ lệ rộng/cao của hình chữ nhật nhỏ vẽ trên nút chọn tỉ lệ (màn hình đứng). "Toàn màn hình" vẽ như một chiếc điện thoại đứng (9:19,5),
 * khác với 9:16 một chút để hai biểu tượng không giống hệt nhau.
 */
const ICON_ASPECT: Readonly<Record<RatioChoice, number>> = {
  full: 9 / 19.5,
  "3x4": 3 / 4,
  "9x16": 9 / 16,
  "1x1": 1,
}

/**
 * Cỡ hình chữ nhật nhỏ của biểu tượng: cạnh dài đúng `longSide`, cạnh kia theo tỉ lệ.
 * Màn hình ngang thì hình lật nằm ngang (điện thoại nằm cho "Toàn màn hình"), khớp với vùng ảnh sẽ hiện.
 */
export function ratioIconSize(
  ratio: RatioChoice,
  longSide: number,
  orientation: Orientation = "portrait"
): { readonly width: number; readonly height: number } {
  const aspect = orientation === "landscape" ? 1 / ICON_ASPECT[ratio] : ICON_ASPECT[ratio]
  return aspect >= 1
    ? { width: longSide, height: longSide / aspect }
    : { width: longSide * aspect, height: longSide }
}
