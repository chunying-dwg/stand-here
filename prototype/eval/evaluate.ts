// Chấm điểm: chạy engine (nhiều cấu hình) trên kết quả đã lưu của các khối học máy rồi so với nhãn người gán.
// Thuần: không đọc tệp, nên kiểm thử được bằng cảnh tổng hợp có đáp án tính tay. Phần đọc tệp nằm ở score.ts.
import { analyzeFrame, DEFAULT_SUBJECT_ASPECT, type Rect, type SceneUnderstanding } from "../../src/engine"
import type { BuiltScene } from "./cache"
import { isComplete, type LabelFile, type LabelItem } from "./labels"
import {
  chanceRate,
  classify,
  judge,
  mcnemarExact,
  rasterize,
  summarize,
  truthOf,
  wilson,
  type ItemResult,
  type Summary,
} from "./metrics"

/** Cấu hình càng về sau càng nhiều khối của sơ đồ. `center` là mốc ngây thơ: luôn đặt người ở giữa. */
export const CONFIGS = ["center", "luma", "luma+occ", "luma+occ+depth", "full"] as const
export type ConfigName = (typeof CONFIGS)[number]

/** Khung của mốc `center`: người đứng chính giữa, chiều cao nằm giữa các ứng viên, chừa một ít khoảng trống trên đầu. */
const CENTER_HEIGHT = 0.7
const CENTER_TOP = 0.09

export type Pick = { readonly rect: Rect; readonly confidence: number }

export function suggestFor(config: ConfigName, scene: BuiltScene): Pick {
  const { frame } = scene
  if (config === "center") {
    const w = (DEFAULT_SUBJECT_ASPECT * CENTER_HEIGHT) / (frame.width / frame.height)
    return { rect: { x: 0.5 - w / 2, y: CENTER_TOP, w, h: CENTER_HEIGHT }, confidence: 1 }
  }
  const base = { width: frame.width, height: frame.height }
  let understanding: SceneUnderstanding | undefined
  if (config === "luma+occ") understanding = { ...base, occupancy: scene.occupancy }
  else if (config === "luma+occ+depth") understanding = { ...base, occupancy: scene.occupancy, closeness: scene.closeness }
  else if (config === "full") understanding = { ...base, occupancy: scene.occupancy, closeness: scene.closeness, lines: scene.lines }
  const best = analyzeFrame(frame, understanding === undefined ? {} : { scene: understanding }).best
  return { rect: best.rect, confidence: best.confidence }
}

export type EvalImage = {
  readonly id: string
  readonly scene: BuiltScene
  readonly label: LabelItem
  /** Nhóm để chia nhỏ kết quả (ví dụ loại cảnh). */
  readonly group?: string
}

export type ImageOutcome = ItemResult & {
  readonly id: string
  readonly group: string
  readonly rect: Rect
  readonly confidence: number
  /** Có khi ảnh có chỗ đẹp: tỉ lệ diện tích khung nằm trong vùng good / bad. */
  readonly goodCover: number | null
  readonly badCover: number | null
}

export type ConfigReport = {
  readonly config: ConfigName
  readonly results: readonly ImageOutcome[]
  readonly summary: Summary
  /** Số ảnh đúng chỗ / số ảnh có chỗ đẹp, kèm khoảng tin cậy 95%. null nếu không có ảnh nào có chỗ đẹp. */
  readonly successRate: { readonly value: number; readonly lo: number; readonly hi: number } | null
}

export type Versus = {
  readonly config: ConfigName
  readonly baseline: ConfigName
  /** Chỉ `config` đúng / chỉ `baseline` đúng, trên các ảnh có chỗ đẹp. */
  readonly onlyConfig: number
  readonly onlyBaseline: number
  readonly p: number
}

export type Report = {
  readonly nScored: number
  readonly nGood: number
  readonly nNone: number
  readonly nExcluded: number
  /** Ảnh đã mở nhưng chưa gán xong (chưa vẽ vùng good, chưa tích "không có chỗ đẹp"): không được tính. */
  readonly nIncomplete: number
  /** Mức đúng nếu đặt khung ngẫu nhiên trong tập ứng viên của engine, trung bình trên ảnh có chỗ đẹp. */
  readonly chance: number | null
  readonly configs: readonly ConfigReport[]
  readonly versus: readonly Versus[]
}

export const GROUP_NONE = "(không rõ)"

export function evaluate(images: readonly EvalImage[], configs: readonly ConfigName[] = CONFIGS): Report {
  const scored: EvalImage[] = []
  let nExcluded = 0
  let nIncomplete = 0
  for (const img of images) {
    if (img.label.status === "excluded") nExcluded++
    else if (!isComplete(img.label)) nIncomplete++
    else scored.push(img)
  }

  const truths = new Map(scored.map((img) => [img.id, truthOf(img.label)] as const))
  const reports: ConfigReport[] = configs.map((config) => {
    const results = scored.map((img): ImageOutcome => {
      const truth = truths.get(img.id)
      if (truth === undefined) throw new Error(`thiếu đáp án của ${img.id}`)
      const pick = suggestFor(config, img.scene)
      const item = judge(pick.rect, pick.confidence, truth)
      const cover = truth.noGoodSpot ? null : classify(pick.rect, truth)
      return {
        ...item,
        id: img.id,
        group: img.group ?? GROUP_NONE,
        rect: pick.rect,
        confidence: pick.confidence,
        goodCover: cover?.goodCover ?? null,
        badCover: cover?.badCover ?? null,
      }
    })
    const summary = summarize(results)
    const ci = wilson(summary.success, summary.nGood)
    return { config, results, summary, successRate: summary.nGood === 0 ? null : { value: summary.success / summary.nGood, ...ci } }
  })

  const goodImages = scored.filter((img) => !(truths.get(img.id)?.noGoodSpot ?? true))
  const chance =
    goodImages.length === 0
      ? null
      : goodImages.reduce((sum, img) => {
          const truth = truths.get(img.id)
          if (truth === undefined) throw new Error(`thiếu đáp án của ${img.id}`)
          return sum + chanceRate(truth, img.scene.frame.width / img.scene.frame.height)
        }, 0) / goodImages.length

  const baseline = reports.find((r) => r.config === "luma")
  const versus: Versus[] =
    baseline === undefined
      ? []
      : reports
          .filter((r) => r.config !== "luma")
          .map((r) => {
            let onlyConfig = 0
            let onlyBaseline = 0
            r.results.forEach((res, i) => {
              const base = baseline.results[i]
              if (base === undefined || res.noGoodSpot) return
              const a = res.outcome === "success"
              const b = base.outcome === "success"
              if (a && !b) onlyConfig++
              else if (b && !a) onlyBaseline++
            })
            return { config: r.config, baseline: baseline.config, onlyConfig, onlyBaseline, p: mcnemarExact(onlyConfig, onlyBaseline) }
          })

  const nNone = scored.length - goodImages.length
  return { nScored: scored.length, nGood: goodImages.length, nNone, nExcluded, nIncomplete, chance, configs: reports, versus }
}

/** Chia kết quả của một cấu hình theo nhóm (loại cảnh...). */
export function summarizeByGroup(results: readonly ImageOutcome[]): ReadonlyMap<string, Summary> {
  const groups = new Map<string, ImageOutcome[]>()
  for (const r of results) groups.set(r.group, [...(groups.get(r.group) ?? []), r])
  return new Map([...groups].sort(([a], [b]) => a.localeCompare(b, "vi")).map(([g, rs]) => [g, summarize(rs)] as const))
}

export type Agreement = {
  /** Số ảnh cả hai người đều gán xong và không loại. */
  readonly nBoth: number
  /** Trong đó, số ảnh hai người cùng kết luận "có / không có chỗ đẹp". */
  readonly sameNoGoodSpot: number
  /** Độ trùng (giao / hợp) của hai vùng good, trung bình trên ảnh cả hai đều có chỗ đẹp. null nếu không có ảnh nào như vậy. */
  readonly meanGoodIoU: number | null
  readonly nIoU: number
}

function maskIoU(a: Uint8Array, b: Uint8Array): number {
  let inter = 0
  let union = 0
  for (let i = 0; i < a.length; i++) {
    const x = a[i] === 1
    const y = b[i] === 1
    if (x && y) inter++
    if (x || y) union++
  }
  return union === 0 ? 1 : inter / union
}

/** Mức hai người gán đồng ý với nhau: nếu họ không đồng ý thì không có "đáp án" nào để chấm engine. */
export function labelAgreement(a: LabelFile, b: LabelFile): Agreement {
  let nBoth = 0
  let same = 0
  let sum = 0
  let nIoU = 0
  for (const [id, x] of Object.entries(a.items)) {
    const y = b.items[id]
    if (y === undefined) continue
    if (x.status !== "labeled" || y.status !== "labeled" || !isComplete(x) || !isComplete(y)) continue
    nBoth++
    if (x.noGoodSpot === y.noGoodSpot) same++
    if (!x.noGoodSpot && !y.noGoodSpot) {
      sum += maskIoU(rasterize(x.good), rasterize(y.good))
      nIoU++
    }
  }
  return { nBoth, sameNoGoodSpot: same, meanGoodIoU: nIoU === 0 ? null : sum / nIoU, nIoU }
}
