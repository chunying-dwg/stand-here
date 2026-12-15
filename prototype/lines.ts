// Khối "OpenCV" của sơ đồ: tìm các đoạn thẳng dài trong cảnh (cột, mép cửa, mép tường, chân trời)
// bằng Canny + HoughLinesP của OpenCV.js (WASM). Kết quả là LineSegment chuẩn hóa 0..1 đưa thẳng vào Composition Engine.
// Trên điện thoại khối này sẽ là OpenCV native (react-native-fast-opencv hoặc tương đương), cùng thuật toán và tham số.
import type { RawImage } from "@huggingface/transformers"
import cvModule from "@techstark/opencv-js"
import type { LineSegment } from "../src/engine"

export type LineOptions = {
  /** chiều rộng ảnh xám đưa vào OpenCV; nhỏ hơn thì nhanh hơn và bỏ bớt chi tiết nhỏ */
  readonly width?: number
  readonly cannyLow?: number
  readonly cannyHigh?: number
  /** số phiếu tối thiểu trong không gian Hough */
  readonly votes?: number
  /** độ dài tối thiểu của đoạn, tính theo tỉ lệ chiều cao ảnh */
  readonly minLength?: number
  /** khoảng hở tối đa được nối lại, tính theo tỉ lệ chiều cao ảnh */
  readonly maxGap?: number
}

export const DEFAULT_LINE_OPTIONS = {
  width: 240,
  cannyLow: 50,
  cannyHigh: 150,
  votes: 40,
  minLength: 0.12,
  maxGap: 0.02,
} as const satisfies Required<LineOptions>

type Cv = typeof cvModule

let cvReady: Promise<Cv> | null = null
function loadCv(): Promise<Cv> {
  if (cvReady === null) {
    const m = cvModule as unknown as Cv & { then?: unknown; onRuntimeInitialized?: () => void }
    cvReady =
      typeof m.then === "function"
        ? (m as unknown as Promise<Cv>)
        : new Promise<Cv>((resolve) => {
            if (typeof m.Mat === "function") resolve(m)
            else m.onRuntimeInitialized = () => resolve(m)
          })
  }
  return cvReady
}

/** Mảng phẳng [x1,y1,x2,y2,...] theo pixel của ảnh w×h → LineSegment chuẩn hóa. */
export function toLineSegments(flat: ArrayLike<number>, w: number, h: number): LineSegment[] {
  const out: LineSegment[] = []
  for (let i = 0; i + 3 < flat.length; i += 4) {
    out.push({
      x1: (flat[i] as number) / w,
      y1: (flat[i + 1] as number) / h,
      x2: (flat[i + 2] as number) / w,
      y2: (flat[i + 3] as number) / h,
    })
  }
  return out
}

/** Ảnh xám w×h (0..255, mỗi hàng một lượt) → các đoạn thẳng chuẩn hóa. */
export async function detectLinesInGray(gray: Uint8Array, w: number, h: number, options: LineOptions = {}): Promise<LineSegment[]> {
  const o = { ...DEFAULT_LINE_OPTIONS, ...options }
  const cv = await loadCv()
  const src = cv.matFromArray(h, w, cv.CV_8UC1, Array.from(gray))
  const blurred = new cv.Mat()
  const edges = new cv.Mat()
  const lines = new cv.Mat()
  try {
    cv.GaussianBlur(src, blurred, new cv.Size(5, 5), 0)
    cv.Canny(blurred, edges, o.cannyLow, o.cannyHigh)
    cv.HoughLinesP(edges, lines, 1, Math.PI / 180, o.votes, Math.round(o.minLength * h), Math.round(o.maxGap * h))
    return toLineSegments(lines.data32S, w, h)
  } finally {
    src.delete()
    blurred.delete()
    edges.delete()
    lines.delete()
  }
}

/** Ảnh RGB → các đoạn thẳng chuẩn hóa (thu nhỏ về `options.width` rồi chuyển xám BT.601). */
export async function detectLines(photo: RawImage, options: LineOptions = {}): Promise<LineSegment[]> {
  const width = options.width ?? DEFAULT_LINE_OPTIONS.width
  const height = Math.round((width * photo.height) / photo.width)
  const small = (await photo.rgb().resize(width, height)).rgba().data
  const gray = new Uint8Array(width * height)
  for (let i = 0; i < gray.length; i++) {
    const p = i * 4
    gray[i] = (77 * (small[p] as number) + 150 * (small[p + 1] as number) + 29 * (small[p + 2] as number) + 128) >> 8
  }
  return detectLinesInGray(gray, width, height, options)
}
