// Camera rung và nhiễu làm gợi ý nhảy lung tung nếu mỗi khung hình tính lại từ đầu. Bộ ổn định giải quyết ba việc:
//  1. Hysteresis: giữ khung hiện tại chừng nào nó vẫn gần bằng khung tốt nhất; chỉ đổi khi khung mới hơn hẳn trong vài khung hình liên tiếp.
//  2. Đổi cảnh (xoay máy, bước sang chỗ khác): nhận ra qua ảnh thu nhỏ 8×8 và đổi ngay, không chờ.
//  3. Làm mượt chuyển động của khung hiển thị (nội suy dần về khung đích).

import type { Analysis } from "./suggest"
import type { Frame, Rect, Suggestion } from "./types"

export type StabilizerOptions = {
  /** 0..1: phần quãng đường khung hiển thị đi tới đích mỗi lần cập nhật (mặc định 0.35). */
  readonly smoothing?: number
  /** Khung mới phải hơn khung hiện tại chừng này điểm mới được coi là "hơn hẳn" (mặc định 0.15). */
  readonly switchMargin?: number
  /** Số lần cập nhật liên tiếp "hơn hẳn" trước khi đổi khung (mặc định 4). */
  readonly switchAfter?: number
  /** Độ lệch độ sáng trung bình (0..255) của ảnh 8×8 để coi là đổi cảnh (mặc định 14). */
  readonly sceneChange?: number
}

export type StableSuggestion = {
  /** Khung để vẽ lên màn hình (đã làm mượt). */
  readonly rect: Rect
  /** Khung đích hiện tại (chưa làm mượt). */
  readonly target: Rect
  /** true nếu đang giữ khung cũ, false nếu vừa đổi sang khung mới ở lần cập nhật này. */
  readonly holding: boolean
  readonly sceneChanged: boolean
  readonly suggestion: Suggestion
}

const SIG = 8

/** Ảnh thu nhỏ 8×8 (độ sáng trung bình mỗi ô) để so sánh hai khung hình. */
export function signature(frame: Frame): Float32Array {
  const out = new Float32Array(SIG * SIG)
  const counts = new Float32Array(SIG * SIG)
  for (let y = 0; y < frame.height; y++) {
    const cy = Math.min(SIG - 1, Math.floor((y * SIG) / frame.height))
    for (let x = 0; x < frame.width; x++) {
      const cx = Math.min(SIG - 1, Math.floor((x * SIG) / frame.width))
      out[cy * SIG + cx] =
        (out[cy * SIG + cx] as number) + (frame.luma[y * frame.width + x] as number)
      counts[cy * SIG + cx] = (counts[cy * SIG + cx] as number) + 1
    }
  }
  for (let i = 0; i < out.length; i++)
    out[i] = (out[i] as number) / Math.max(1, counts[i] as number)
  return out
}

/** Độ lệch trung bình giữa hai chữ ký (0..255). */
export function signatureDistance(a: Float32Array, b: Float32Array): number {
  let sum = 0
  for (let i = 0; i < a.length; i++) sum += Math.abs((a[i] as number) - (b[i] as number))
  return sum / a.length
}

const lerpRect = (from: Rect, to: Rect, t: number): Rect => ({
  x: from.x + (to.x - from.x) * t,
  y: from.y + (to.y - from.y) * t,
  w: from.w + (to.w - from.w) * t,
  h: from.h + (to.h - from.h) * t,
})

export class RectStabilizer {
  private readonly smoothing: number
  private readonly switchMargin: number
  private readonly switchAfter: number
  private readonly sceneChange: number
  private target: Rect | null = null
  private shown: Rect | null = null
  private previousSignature: Float32Array | null = null
  private streak = 0

  constructor(options: StabilizerOptions = {}) {
    this.smoothing = options.smoothing ?? 0.35
    this.switchMargin = options.switchMargin ?? 0.15
    this.switchAfter = options.switchAfter ?? 4
    this.sceneChange = options.sceneChange ?? 14
  }

  reset(): void {
    this.target = null
    this.shown = null
    this.previousSignature = null
    this.streak = 0
  }

  update(frame: Frame, analysis: Analysis): StableSuggestion {
    const best = analysis.best
    const sig = signature(frame)
    const changed =
      this.previousSignature === null ||
      signatureDistance(this.previousSignature, sig) > this.sceneChange
    this.previousSignature = sig

    // Lần đầu hoặc đổi cảnh: nhận khung tốt nhất ngay. Khung hiển thị lần đầu hiện luôn tại đích;
    // khi đổi cảnh thì nó trượt dần từ chỗ cũ sang chỗ mới (xem lerpRect bên dưới).
    let target = this.target
    let shown = this.shown
    let switched = false
    if (target === null || shown === null || changed) {
      target = best.rect
      shown = shown ?? best.rect
      this.streak = 0
      switched = true
    } else if (best.score - analysis.scoreOf(target) > this.switchMargin) {
      this.streak++
      if (this.streak >= this.switchAfter) {
        target = best.rect
        this.streak = 0
        switched = true
      }
    } else {
      this.streak = 0
    }

    shown = lerpRect(shown, target, this.smoothing)
    this.target = target
    this.shown = shown
    return { rect: shown, target, holding: !switched, sceneChanged: changed, suggestion: best }
  }
}
