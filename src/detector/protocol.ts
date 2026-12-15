// Giao thức giữa app và trang WebView chạy bộ nhận diện người (MediaPipe qua WASM). Thuần TypeScript, không phụ thuộc React Native: có test.
// Trang gửi lên app các tin dạng JSON; app không tin nội dung của chúng (WebView chạy mã tải từ CDN), nên mọi tin đều bị kiểm tra trước khi dùng.

import type { Rect } from "../engine"

/** Một người được phát hiện: khung chuẩn hóa theo ảnh đã gửi đi (0..1, gốc ở góc trên trái) và độ tin cậy 0..1. */
export type PersonBox = {
  readonly box: Rect
  readonly score: number
}

export type PageMessage =
  /** Mô hình đã nạp xong (lần đầu phải tải WASM và mô hình qua mạng). */
  | { readonly type: "ready"; readonly ms: number }
  | { readonly type: "result"; readonly id: number; readonly ms: number; readonly people: readonly PersonBox[] }
  /** `id` null: lỗi của cả trang (không nạp được mô hình), không thuộc yêu cầu nào. */
  | { readonly type: "error"; readonly id: number | null; readonly message: string }

/** Người có điểm thấp hơn mức này bị bỏ: ngưỡng của trang thấp hơn một chút để ta tự quyết ở đây. */
export const MIN_PERSON_SCORE = 0.4
/** Khung nhỏ hơn mức này (tỉ lệ diện tích ảnh) coi là người ở xa, không phải người được chụp. */
export const MIN_PERSON_AREA = 0.02

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const isFiniteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value)

function parseBox(value: unknown): Rect | null {
  if (!isRecord(value)) return null
  const { x, y, w, h } = value
  if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(w) || !isFiniteNumber(h)) return null
  if (x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > 1 + 1e-6 || y + h > 1 + 1e-6) return null
  return { x, y, w, h }
}

function parsePeople(value: unknown): PersonBox[] | null {
  if (!Array.isArray(value)) return null
  const people: PersonBox[] = []
  for (const item of value) {
    if (!isRecord(item)) return null
    const box = parseBox(item.box)
    const score = item.score
    if (box === null || !isFiniteNumber(score) || score < 0 || score > 1) return null
    people.push({ box, score })
  }
  return people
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
    case "result": {
      const people = parsePeople(value.people)
      if (!isFiniteNumber(value.id) || !isFiniteNumber(value.ms) || people === null) return null
      return { type: "result", id: value.id, ms: value.ms, people }
    }
    case "error": {
      if (typeof value.message !== "string") return null
      if (value.id !== null && !isFiniteNumber(value.id)) return null
      return { type: "error", id: value.id ?? null, message: value.message }
    }
    default:
      return null
  }
}

/** Người được chụp: khung lớn nhất trong những người đủ tin cậy và đủ lớn. Hòa thì lấy người đứng trước trong danh sách. */
export function largestPerson(people: readonly PersonBox[]): PersonBox | null {
  let best: PersonBox | null = null
  let bestArea = 0
  for (const p of people) {
    const area = p.box.w * p.box.h
    if (p.score < MIN_PERSON_SCORE || area < MIN_PERSON_AREA) continue
    if (best === null || area > bestArea) {
      best = p
      bestArea = area
    }
  }
  return best
}

/** Đoạn JS để chạy trong trang (qua `injectJavaScript`): gọi bộ nhận diện với ảnh JPEG base64. Dữ liệu đi qua JSON.stringify nên chỉ là chuỗi. */
export function detectCall(id: number, imageBase64: string): string {
  if (!Number.isInteger(id) || id < 0) throw new Error(`id yêu cầu phải là số nguyên không âm: ${id}`)
  return `window.standHere.detect(${id},${JSON.stringify(imageBase64)});true;`
}
