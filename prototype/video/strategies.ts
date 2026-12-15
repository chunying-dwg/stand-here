// Các cách cấp "hiểu biết về cảnh" cho engine khi mô hình chỉ chạy thưa, và thước đo để so chúng. Thuần: không đụng mô hình hay tệp.
import { analyzeFrame, type Frame, RectStabilizer, type Rect, type SceneUnderstanding } from "../../src/engine"
import { SceneTracker, type TrackerOptions } from "../../src/scene"

export type SeqFrame = {
  readonly frame: Frame
  /** Kết quả mô hình NẾU nó chạy trên đúng khung này. */
  readonly scene: SceneUnderstanding
  /** Độ dịch thật của nội dung so với khung 0, tính theo bề rộng / chiều cao khung. */
  readonly content: { readonly x: number; readonly y: number }
}

export type Strategy =
  | { readonly kind: "luma" } // không dùng mô hình (engine v0.1)
  | { readonly kind: "fresh" } // mô hình chạy trên mọi khung: mức lý tưởng, không khả thi trên điện thoại
  | { readonly kind: "stale"; readonly every: number } // mô hình chạy thưa, dùng kết quả cũ NGUYÊN VẸN (không bù)
  | { readonly kind: "tracked"; readonly every: number; readonly onDemand?: boolean } // thưa + bù chuyển động; onDemand: chạy sớm khi bộ bám đề nghị

export type Timeline = {
  /** Khung engine chọn thô ở mỗi khung hình. */
  readonly rects: readonly Rect[]
  /** Khung hiển thị sau bộ ổn định. */
  readonly shown: readonly Rect[]
  readonly confidence: readonly number[]
  /** Khung hình có dùng kết quả mô hình hay không (false = chỉ độ sáng). */
  readonly usedScene: readonly boolean[]
  /** Số lần chạy mô hình. */
  readonly runs: number
  /** Điểm khung thô kém hơn khung tốt nhất bao nhiêu, khi chấm bằng cảnh ĐÚNG của khung hiện tại (mức lý tưởng). 0 = không thiệt gì vì dùng kết quả cũ. */
  readonly regretRaw: readonly number[]
  /** Như trên nhưng cho khung hiển thị (đã qua bộ ổn định, nên có độ trễ làm mượt riêng). */
  readonly regretShown: readonly number[]
  /** Số lần khung đích của bộ ổn định đổi chỗ (người dùng thấy khung nhảy). */
  readonly switches: number
}

export type RunOptions = {
  /** Số khung hình trôi qua giữa lúc mô hình bắt đầu chạy và lúc có kết quả. */
  readonly latency: number
  readonly tracker?: TrackerOptions
}

export function runStrategy(strategy: Strategy, seq: readonly SeqFrame[], options: RunOptions): Timeline {
  const stabilizer = new RectStabilizer()
  const tracker = new SceneTracker(options.tracker)
  const rects: Rect[] = []
  const shown: Rect[] = []
  const confidence: number[] = []
  const usedScene: boolean[] = []
  const regretRaw: number[] = []
  const regretShown: number[] = []
  let switches = 0
  let previousTarget: Rect | null = null
  let runs = 0

  let inFlight: { readyAt: number; index: number } | null = null
  let lastStart = Number.NEGATIVE_INFINITY
  let staleScene: SceneUnderstanding | null = null

  for (let t = 0; t < seq.length; t++) {
    const cur = seq[t] as SeqFrame
    if (inFlight !== null && t >= inFlight.readyAt) {
      const done = seq[inFlight.index] as SeqFrame
      if (strategy.kind === "stale") staleScene = done.scene
      else if (strategy.kind === "tracked") tracker.submit(done.frame, done.scene)
      inFlight = null
    }

    let scene: SceneUnderstanding | null = null
    let wantsRefresh = false
    if (strategy.kind === "fresh") {
      scene = cur.scene
      runs++
    } else if (strategy.kind === "stale") scene = staleScene
    else if (strategy.kind === "tracked") {
      const tracked = tracker.update(cur.frame)
      scene = tracked.scene
      wantsRefresh = tracked.refresh
    }

    const analysis = analyzeFrame(cur.frame, scene === null ? {} : { scene })
    const stable = stabilizer.update(cur.frame, analysis)
    // Mức lý tưởng của khung hình này: engine có cảnh đúng của chính nó.
    const ideal = analyzeFrame(cur.frame, { scene: cur.scene })
    regretRaw.push(ideal.best.score - ideal.scoreOf(analysis.best.rect))
    regretShown.push(ideal.best.score - ideal.scoreOf(stable.rect))
    if (previousTarget !== null && (previousTarget.x !== stable.target.x || previousTarget.y !== stable.target.y || previousTarget.w !== stable.target.w || previousTarget.h !== stable.target.h)) switches++
    previousTarget = stable.target
    rects.push(analysis.best.rect)
    shown.push(stable.rect)
    confidence.push(analysis.best.confidence)
    usedScene.push(scene !== null)

    if ((strategy.kind === "stale" || strategy.kind === "tracked") && inFlight === null) {
      const due = t - lastStart >= strategy.every
      const early = strategy.kind === "tracked" && strategy.onDemand === true && wantsRefresh && t - lastStart > options.latency
      if (due || early) {
        inFlight = { readyAt: t + options.latency, index: t }
        lastStart = t
        runs++
      }
    }
  }
  return { rects, shown, confidence, usedScene, runs, regretRaw, regretShown, switches }
}

// ---- thước đo ----

export function iou(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  if (w <= 0 || h <= 0) return 0
  const inter = w * h
  return inter / (a.w * a.h + b.w * b.h - inter)
}

export function meanIou(a: readonly Rect[], b: readonly Rect[]): number {
  if (a.length !== b.length || a.length === 0) throw new Error(`meanIou: cần hai dãy cùng độ dài > 0 (${a.length}, ${b.length})`)
  return a.reduce((s, r, i) => s + iou(r, b[i] as Rect), 0) / a.length
}

const centre = (r: Rect): { x: number; y: number } => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 })

/** Trung bình quãng đường tâm khung di chuyển giữa hai khung hình liên tiếp (đơn vị bề rộng/cao khung). Nhỏ = khung đứng yên. */
export function jitter(rects: readonly Rect[]): number {
  if (rects.length < 2) return 0
  let sum = 0
  for (let i = 1; i < rects.length; i++) {
    const a = centre(rects[i - 1] as Rect)
    const b = centre(rects[i] as Rect)
    sum += Math.hypot(b.x - a.x, b.y - a.y)
  }
  return sum / (rects.length - 1)
}

/**
 * Độ trôi so với THẾ GIỚI. Cảnh đứng yên và máy dịch thì chỗ đứng tốt nhất trong cảnh không đổi, nên khung trên màn hình phải
 * đi theo nội dung: (tâm khung − độ dịch nội dung) phải là hằng số. Trả độ lệch chuẩn của đại lượng đó (x và y gộp, căn bậc hai tổng phương sai).
 */
export function worldDrift(rects: readonly Rect[], content: readonly { x: number; y: number }[]): number {
  if (rects.length !== content.length) throw new Error(`worldDrift: ${rects.length} khung nhưng ${content.length} độ dịch`)
  if (rects.length === 0) return 0
  const pts = rects.map((r, i) => {
    const c = centre(r)
    const k = content[i] as { x: number; y: number }
    return { x: c.x - k.x, y: c.y - k.y }
  })
  const mx = pts.reduce((s, p) => s + p.x, 0) / pts.length
  const my = pts.reduce((s, p) => s + p.y, 0) / pts.length
  return Math.sqrt(pts.reduce((s, p) => s + (p.x - mx) ** 2 + (p.y - my) ** 2, 0) / pts.length)
}

export type Row = {
  /** Thiệt hại trung bình của khung thô so với mức lý tưởng (đơn vị điểm của engine; 0,15 là mức "hơn hẳn" của bộ ổn định). */
  readonly regretRaw: number
  /** Như trên cho khung hiển thị. */
  readonly regretShown: number
  /** IoU trung bình giữa khung thô của chiến lược và của `fresh`. Chỉ để tham khảo: khi nhiều chỗ gần hòa điểm, nhiễu nhỏ cũng lật khung. */
  readonly agreement: number
  /** Số lần khung đích đổi chỗ, tính cho mỗi 100 khung hình. */
  readonly switchesPer100: number
  /** Độ rung của khung hiển thị (% bề rộng mỗi khung hình). */
  readonly jitterPct: number
  /** Độ trôi so với thế giới của khung hiển thị (% bề rộng). */
  readonly driftPct: number
  /** Tỉ lệ khung hình chỉ dùng độ sáng (mô hình chưa có / đã bị bỏ). */
  readonly lumaOnly: number
  readonly runs: number
}

export function summarize(t: Timeline, fresh: Timeline, content: readonly { x: number; y: number }[]): Row {
  const mean = (xs: readonly number[]): number => xs.reduce((s, v) => s + v, 0) / xs.length
  return {
    regretRaw: mean(t.regretRaw),
    regretShown: mean(t.regretShown),
    switchesPer100: (t.switches / t.rects.length) * 100,
    agreement: meanIou(t.rects, fresh.rects),
    jitterPct: jitter(t.shown) * 100,
    driftPct: worldDrift(t.shown, content) * 100,
    lumaOnly: t.usedScene.filter((u) => !u).length / t.usedScene.length,
    runs: t.runs,
  }
}
