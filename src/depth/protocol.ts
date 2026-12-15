// Giao thức giữa app và trang WebView ước lượng độ sâu (onnxruntime-web). Thuần TypeScript, không phụ thuộc React Native: có test.
// Trang gửi lên app các tin dạng JSON; app không tin nội dung của chúng (WebView chạy mã tải từ CDN), nên mọi tin đều bị kiểm tra trước khi dùng.

import { base64ToBytes } from "../capture/base64"

/** Lưới độ gần: `closeness[y * width + x]` trong 0..1 (0 = xa nhất, 1 = gần nhất trong khung này). */
export type DepthGrid = {
  readonly width: number
  readonly height: number
  readonly closeness: Float32Array
}

export type PageMessage =
  /** Mô hình đã nạp xong (lần đầu phải tải mã WASM và mô hình qua mạng). */
  | { readonly type: "ready"; readonly ms: number }
  | { readonly type: "depth"; readonly id: number; readonly ms: number; readonly grid: DepthGrid }
  /**
   * `id` null: lỗi của cả trang (không nạp được mô hình), không thuộc yêu cầu nào.
   * `retry` false: thử lại cũng vô ích (mô hình sai mã băm), app không nên tải lại 27 MB nhiều lần.
   */
  | { readonly type: "error"; readonly id: number | null; readonly message: string; readonly retry: boolean }

/** Lưới lớn hơn mức này bị từ chối: engine chỉ dùng lưới cỡ khung xám (96×128), và tin quá lớn là dấu hiệu trang làm lạ. */
export const MAX_GRID_SIDE = 512

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const isFiniteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value)
const isGridSide = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_GRID_SIDE

/** Đổi chuỗi base64 (mỗi ô một byte) thành lưới 0..1. null nếu sai độ dài hoặc không phải base64. */
export function decodeGrid(width: number, height: number, base64: string): DepthGrid | null {
  let bytes: Uint8Array
  try {
    bytes = base64ToBytes(base64)
  } catch {
    return null
  }
  if (bytes.length !== width * height) return null
  const closeness = new Float32Array(bytes.length)
  for (let i = 0; i < bytes.length; i++) closeness[i] = (bytes[i] as number) / 255
  return { width, height, closeness }
}

/** Đọc một tin của trang; tin không đúng dạng (hoặc không phải JSON) thì trả null. */
export function parsePageMessage(raw: string): PageMessage | null {
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isRecord(value)) return null
  switch (value.type) {
    case "ready":
      return isFiniteNumber(value.ms) ? { type: "ready", ms: value.ms } : null
    case "depth": {
      const { id, ms, width, height, data } = value
      if (!isFiniteNumber(id) || !isFiniteNumber(ms) || !isGridSide(width) || !isGridSide(height) || typeof data !== "string") return null
      const grid = decodeGrid(width, height, data)
      return grid === null ? null : { type: "depth", id, ms, grid }
    }
    case "error": {
      if (typeof value.message !== "string") return null
      if (value.id !== null && !isFiniteNumber(value.id)) return null
      return { type: "error", id: value.id ?? null, message: value.message, retry: value.retry !== false }
    }
    default:
      return null
  }
}

/** Đoạn JS để chạy trong trang (qua `injectJavaScript`): ước lượng độ sâu của ảnh JPEG base64 và trả lưới `gridWidth × gridHeight`. Dữ liệu đi qua JSON.stringify nên chỉ là chuỗi. */
export function estimateCall(id: number, imageBase64: string, gridWidth: number, gridHeight: number): string {
  if (!Number.isInteger(id) || id < 0) throw new Error(`id yêu cầu phải là số nguyên không âm: ${id}`)
  if (!isGridSide(gridWidth) || !isGridSide(gridHeight)) throw new Error(`cỡ lưới không hợp lệ: ${gridWidth}×${gridHeight}`)
  return `window.standHere.estimate(${id},${JSON.stringify(imageBase64)},${gridWidth},${gridHeight});true;`
}
