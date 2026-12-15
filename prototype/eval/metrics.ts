// Thước đo so sánh gợi ý của engine với nhãn người gán. Thuần, không đọc tệp, nên kiểm thử được bằng cảnh tổng hợp có đáp án tính tay.
import { candidateRects, LOW_CONFIDENCE, type Rect } from "../../src/engine"

export const GRID_W = 96
export const GRID_H = 128
/** Khung gợi ý được coi là đúng chỗ khi ít nhất chừng này diện tích của nó nằm trong vùng good... */
export const SUCCESS_GOOD_COVER = 0.7
/** ...và không quá chừng này diện tích của nó rơi vào vùng bad. */
export const BAD_COVER_LIMIT = 0.2

const clampInt = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/** Ô lưới [x0,x1)×[y0,y1) của một vùng chuẩn hóa. Luôn dày ít nhất một ô và nằm trong lưới. */
function cells(r: Rect): { x0: number; y0: number; x1: number; y1: number } {
  const x0 = clampInt(Math.round(r.x * GRID_W), 0, GRID_W - 1)
  const y0 = clampInt(Math.round(r.y * GRID_H), 0, GRID_H - 1)
  return {
    x0,
    y0,
    x1: clampInt(Math.round((r.x + r.w) * GRID_W), x0 + 1, GRID_W),
    y1: clampInt(Math.round((r.y + r.h) * GRID_H), y0 + 1, GRID_H),
  }
}

/** Hợp của các vùng, vẽ lên lưới nhị phân 96×128 (vùng chồng nhau không cộng dồn). */
export function rasterize(boxes: readonly Rect[]): Uint8Array {
  const mask = new Uint8Array(GRID_W * GRID_H)
  for (const b of boxes) {
    const { x0, y0, x1, y1 } = cells(b)
    for (let y = y0; y < y1; y++) mask.fill(1, y * GRID_W + x0, y * GRID_W + x1)
  }
  return mask
}

/** Tỉ lệ diện tích của `rect` nằm trong vùng `mask`. */
export function coverage(rect: Rect, mask: Uint8Array): number {
  const { x0, y0, x1, y1 } = cells(rect)
  let hit = 0
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) hit += mask[y * GRID_W + x] as number
  return hit / ((x1 - x0) * (y1 - y0))
}

export type Outcome = "success" | "in-bad" | "miss"

export type Truth = {
  readonly good: Uint8Array
  readonly bad: Uint8Array
  readonly noGoodSpot: boolean
}

export function truthOf(item: { readonly good: readonly Rect[]; readonly bad: readonly Rect[]; readonly noGoodSpot: boolean }): Truth {
  return { good: rasterize(item.good), bad: rasterize(item.bad), noGoodSpot: item.noGoodSpot }
}

/** "in-bad" thắng "success": một khung đè lên vùng xấu không được tính là đúng dù phần lớn nằm trong vùng tốt. */
export function classify(rect: Rect, truth: Truth): { outcome: Outcome; goodCover: number; badCover: number } {
  const goodCover = coverage(rect, truth.good)
  const badCover = coverage(rect, truth.bad)
  const outcome: Outcome = badCover > BAD_COVER_LIMIT ? "in-bad" : goodCover >= SUCCESS_GOOD_COVER ? "success" : "miss"
  return { outcome, goodCover, badCover }
}

export type ItemResult = {
  readonly noGoodSpot: boolean
  /** null khi ảnh được gán "không có chỗ đẹp": lúc đó câu hỏi là engine có chịu thừa nhận không. */
  readonly outcome: Outcome | null
  /** Độ tin cậy dưới ngưỡng LOW_CONFIDENCE: app sẽ khuyên xoay máy. */
  readonly abstained: boolean
}

export function judge(rect: Rect, confidence: number, truth: Truth): ItemResult {
  const abstained = confidence < LOW_CONFIDENCE
  if (truth.noGoodSpot) return { noGoodSpot: true, outcome: null, abstained }
  return { noGoodSpot: false, outcome: classify(rect, truth).outcome, abstained }
}

export type Summary = {
  /** số ảnh có chỗ đẹp / số ảnh được gán "không có chỗ đẹp" */
  readonly nGood: number
  readonly nNone: number
  /** trên các ảnh có chỗ đẹp */
  readonly success: number
  readonly inBad: number
  readonly miss: number
  /** khuyên xoay máy dù cảnh có chỗ đẹp */
  readonly falseAbstain: number
  /** trên các ảnh không có chỗ đẹp: engine báo độ tin cậy thấp */
  readonly abstainCorrect: number
}

export function summarize(results: readonly ItemResult[]): Summary {
  let nGood = 0
  let nNone = 0
  let success = 0
  let inBad = 0
  let miss = 0
  let falseAbstain = 0
  let abstainCorrect = 0
  for (const r of results) {
    if (r.noGoodSpot) {
      nNone++
      if (r.abstained) abstainCorrect++
      continue
    }
    nGood++
    if (r.outcome === "success") success++
    else if (r.outcome === "in-bad") inBad++
    else miss++
    if (r.abstained) falseAbstain++
  }
  return { nGood, nNone, success, inBad, miss, falseAbstain, abstainCorrect }
}

/** Mức đúng nếu đặt khung hoàn toàn ngẫu nhiên trong tập ứng viên của engine: tỉ lệ ứng viên đạt "success" trên ảnh này. */
export function chanceRate(truth: Truth, frameAspect: number): number {
  if (truth.noGoodSpot) throw new Error("chanceRate: ảnh không có chỗ đẹp thì không có khái niệm 'đúng'")
  const candidates = candidateRects(frameAspect)
  let ok = 0
  for (const r of candidates) if (classify(r, truth).outcome === "success") ok++
  return ok / candidates.length
}

/** Khoảng tin cậy Wilson 95% cho tỉ lệ k/n (n=0 trả về cả khoảng [0,1]: không biết gì). */
export function wilson(k: number, n: number, z = 1.96): { lo: number; hi: number } {
  if (n <= 0) return { lo: 0, hi: 1 }
  const p = k / n
  const d = 1 + (z * z) / n
  const centre = (p + (z * z) / (2 * n)) / d
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d
  return { lo: Math.max(0, centre - half), hi: Math.min(1, centre + half) }
}

/**
 * Kiểm định McNemar chính xác (hai phía): `onlyA` ảnh chỉ cấu hình A đúng, `onlyB` ảnh chỉ cấu hình B đúng.
 * Ảnh cả hai cùng đúng hoặc cùng sai không mang thông tin. p nhỏ = khác biệt khó là do may rủi.
 */
export function mcnemarExact(onlyA: number, onlyB: number): number {
  const n = onlyA + onlyB
  if (n === 0) return 1
  if (n > 1000) throw new Error(`mcnemarExact: n=${n} quá lớn cho phép tính trực tiếp`)
  const k = Math.min(onlyA, onlyB)
  // P(X ≤ k), X ~ Binomial(n, 1/2), cộng dần theo C(n,i)/2^n tính lặp.
  let pmf = 2 ** -n
  let cdf = pmf
  for (let i = 1; i <= k; i++) {
    pmf = (pmf * (n - i + 1)) / i
    cdf += pmf
  }
  return Math.min(1, 2 * cdf)
}
