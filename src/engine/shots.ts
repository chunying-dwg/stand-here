// Kiểu khung hình người chụp muốn: toàn thân, nửa người, hay chân dung. Mỗi kiểu là một dáng khung (tỉ lệ rộng/cao) và một dải cỡ khung.
// Khung phải CHỨA TOÀN BỘ người mà không dư (khách yêu cầu 2026-12-15): bề ngang và chiều cao bám sát phần người nằm trong khung, không chừa "khoảng thở".
// Bề ngang của người đứng nguyên thân đo trên đường bao sát lấy từ mặt nạ của 15 người trong ảnh công khai (prototype/review/work/gt.json): tỉ lệ rộng/cao
// trung vị 0,37, p25 0,32, p75 0,43. Số còn lại (nửa người, chân dung) suy từ tỉ lệ cơ thể (vai + tay buông ≈ 0,30 chiều cao người), chưa đo trên ảnh người thật.

export type ShotStyle = "full" | "half" | "portrait"

export type ShotPreset = {
  /** Tỉ lệ rộng/cao của phần người nằm trong khung, bám sát người (không chừa khoảng thở). */
  readonly subjectAspect: number
  /** Phần chiều cao cả người nằm trong khung, tính từ đỉnh đầu xuống: 1 = cả người, 0,5 = nửa trên (tới hông), 0,3 = từ ngực lên. */
  readonly fraction: number
  /** Các chiều cao khung (so với chiều cao khung hình) engine thử. Chiều cao khung càng lớn thì người đứng càng gần camera. */
  readonly heights: readonly number[]
  /** Chiều cao khung được thưởng điểm "cỡ vừa" (chỉ là một thành phần nhỏ của điểm). */
  readonly idealHeight: number
}

const range = (from: number, to: number, step: number): number[] => {
  const out: number[] = []
  for (let v = from; v <= to + 1e-9; v += step) out.push(Math.round(v * 1000) / 1000)
  return out
}

export const SHOT_PRESETS: Readonly<Record<ShotStyle, ShotPreset>> = {
  full: { subjectAspect: 0.38, fraction: 1, heights: range(0.4, 0.8, 0.05), idealHeight: 0.65 },
  half: { subjectAspect: 0.6, fraction: 0.5, heights: range(0.4, 0.75, 0.05), idealHeight: 0.55 },
  portrait: { subjectAspect: 0.9, fraction: 0.3, heights: range(0.3, 0.6, 0.05), idealHeight: 0.45 },
}

export const SHOT_STYLES: readonly ShotStyle[] = ["full", "half", "portrait"]
export const DEFAULT_SHOT: ShotStyle = "full"

/**
 * Kiểu khung trên màn hình → các tuỳ chọn engine. Nửa người là người đứng GẦN máy: khung đi từ đỉnh đầu xuống tận mép dưới ảnh
 * (`AnalyzeOptions.nearCamera`: chân nằm ngoài ảnh, thân bị mép ảnh cắt), như ảnh người đứng sát máy trước nền. Hai kiểu còn lại không đổi.
 * Chỉ neo khi biết đường chân trời: không có phối cảnh (zoom lớn, máy chưa có góc) thì khung neo dồn lên đỉnh ảnh và cao gần bằng cả ảnh, nên giữ khung nửa người thường.
 */
export function engineShotOf(shot: ShotStyle, hasHorizon: boolean): { readonly shot: ShotStyle; readonly nearCamera: boolean } {
  return { shot, nearCamera: shot === "half" && hasHorizon }
}
