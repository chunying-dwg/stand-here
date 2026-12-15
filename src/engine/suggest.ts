// Chọn chỗ đứng cho người được chụp. Người chưa có mặt trong khung, nên "nền phía sau chỗ đó" quyết định ảnh đẹp hay xấu:
// thử hàng trăm khung chữ nhật có dáng người đứng, chấm điểm bằng luật bố cục + đặc trưng cảnh, lấy khung cao điểm nhất.
//
// Điểm = thưởng(bố cục) − phạt(nền lộn xộn, cháy sáng, quá tối, đường chân trời cắt qua đầu).
// Mọi thành phần đều được chuẩn hóa về 0..1 rồi nhân trọng số ở WEIGHTS, nên dễ chỉnh và dễ giải thích cho người dùng.

import { clamp, extractFeatures, type Features } from "./features"
import { rectSum } from "./integral"
import { perspectiveBands } from "./perspective"
import { FACE_OFFSET, isLineRule, isSceneRule, nearestHeadLine, type RuleStyle, ruleDistance, type SceneRule, SPIRAL_EYES, spiralFit } from "./rules"
import { groundShare, makeSceneFit, MIN_EVIDENCE, type SceneFit } from "./scene-fit"
import { SHOT_PRESETS } from "./shots"
import type { AnalyzeOptions, Frame, Hint, Rect, SceneQuality, Suggestion } from "./types"

export const DEFAULT_SUBJECT_ASPECT = 0.42
/** Chiều cao khung gợi ý (tỉ lệ so với chiều cao khung hình): người đứng chiếm khoảng 60–80% khung dọc. */
export const DEFAULT_HEIGHTS: readonly number[] = [0.62, 0.7, 0.78]
const IDEAL_HEIGHT = 0.72
/**
 * Cỡ khung thấp nhất khi `AnalyzeOptions.wideSizes`: một hàng của lưới 3×3 (khách: "không thể để ô quá nhỏ không chứa nổi người", 2026-12-15).
 * Khung nhỏ hơn thì đỉnh đầu chạm đường ngang dưới cùng (2/3 từ trên xuống) cũng không còn chỗ cho thân người.
 */
const WIDE_MIN_HEIGHT = 0.3
/** Cỡ khung thử khi `AnalyzeOptions.wideSizes`: từ một hàng lưới (30% chiều cao ảnh) tới người đứng gần (80%). */
const WIDE_HEIGHTS: readonly number[] = Array.from({ length: 26 }, (_, i) => Math.round((WIDE_MIN_HEIGHT + 0.02 * i) * 1000) / 1000)
/** Cỡ được thưởng nhẹ khi thử nhiều cỡ: không ép về một cỡ (luật bố cục quyết định đỉnh đầu, chỗ đứng quyết định cỡ). */
const WIDE_IDEAL_HEIGHT = 0.5
/** Khoảng chừa phía trên đầu lý tưởng (tỉ lệ chiều cao khung hình). */
const HEADROOM_MIN = 0.05
const HEADROOM_MAX = 0.14

const WEIGHTS = {
  thirds: 0.35,
  // Khi người dùng đã chọn một quy tắc cụ thể thì thành phần bố cục nặng hơn (và hẹp hơn: xem RULE_FALLOFF).
  // Vẫn là sở thích chứ không phải bắt buộc: nền cháy sáng (1,6) hay quá lộn xộn (1,2) ở đúng đường đó vẫn thắng.
  rule: 0.9,
  // Bố cục dựa vào cảnh (đường dẫn, hội tụ…): điểm khớp cấu trúc là LÝ DO của bố cục nên nặng hơn luật lưới. Chưa hiệu chỉnh bằng ảnh có đáp án.
  scene: 1.3,
  headroom: 0.25,
  size: 0.15,
  edge: 0.4,
  clutter: 1.2,
  bright: 1.6,
  dark: 0.8,
  midtone: 0.5,
  horizon: 1.0,
  // Đỉnh đầu chạm một đường ngang của luật đã chọn (chỉ khi khung tự do theo chiều dọc: xem ScoreContext.headLine).
  head: 1.0,
  // Chỉ có tác dụng khi có SceneUnderstanding. Chưa hiệu chỉnh bằng ảnh thật có đáp án.
  occupied: 1.4,
  occluder: 0.8,
  separation: 0.3,
  line: 0.9,
  // Chỉ có tác dụng khi có SceneUnderstanding.ground. Đặt tay, chưa hiệu chỉnh bằng ảnh thật có đáp án.
  // Đủ nặng để chỗ chân đứng trên nước / bụi cây / tường thua một chỗ có đất, và để cảnh KHÔNG có chỗ nào đứng được hạ độ tin cậy xuống dưới 0,3.
  ungrounded: 0.8,
} as const

/** Quy tắc cụ thể: điểm bố cục giảm từ 1 về 0 khi khung cách quy tắc đã chọn chừng này (độ lệch ngang chuẩn hóa) (hẹp để 1/3 và tỷ lệ vàng, cách nhau 0,049, còn phân biệt được). */
const RULE_FALLOFF = 0.08
/** Đỉnh đầu cách đường ngang của luật chừng này thì điểm "đầu chạm đường" về 0 (cùng độ hẹp với RULE_FALLOFF). */
const HEAD_FALLOFF = 0.08
/** Điểm khớp cấu trúc cảnh từ mức này trở lên thì nói "đúng"; thấp hơn thì nói khớp kém. */
const SCENE_ON = 0.5

/** Dải chân đứng được từ chừng này trở lên thì không phạt: nhãn phân vùng nhiễu, và vài vật nhỏ trên đất (túi, chân ghế) không làm chỗ đó mất khả năng đứng. */
const GROUND_ENOUGH = 0.7
/** Dải chân: phần đáy của khung (tỉ lệ so với chiều cao khung) mà người đứng lên; bỏ 20% mỗi bên (bàn chân không rộng bằng cả khung). */
const FEET_BAND = 0.1
const FEET_INSET = 0.2

/**
 * Khung toàn thân tốt nhất mà dải chân vẫn "không đứng được" từ mức này trở lên (≈ không có đất ở đâu trong ảnh: mặt hồ, biển, tường, trời)
 * thì không có chỗ nào để đặt một người đứng nguyên cả thân trong ảnh. Lúc đó người đứng ở phía máy (sát máy, chân nằm dưới đáy ảnh) và khung hợp lý là khung nửa người, to, lấy cảnh làm nền.
 */
const NO_STANDING_PLACE = 0.9
/**
 * Chiều cao phần người nhìn thấy (đỉnh đầu tới mép dưới ảnh) của khung sát máy được thưởng điểm "cỡ vừa".
 * Lấy theo một ảnh mẫu người chụp trước hồ: đầu ở ~38% chiều cao ảnh, thân kéo hết xuống mép dưới (cao ~62%). Chỉ là một ví dụ, chưa hiệu chỉnh.
 */
const NEAR_IDEAL_HEIGHT = 0.62

/** Phần "vùng đầu/cổ" của khung (từ đỉnh xuống) mà đường chân trời không nên cắt qua. */
const HEAD_ZONE = 0.28
/** Đường thẳng chỉ tính khi đi qua phần giữa của vùng đầu/cổ (bỏ 20% mỗi bên: cột sát vai không "mọc ra từ đầu"). */
const LINE_INSET = 0.2
/** Tỉ lệ ô có đường thẳng trong vùng đầu/cổ mà tại đó phạt đạt tối đa. Một cột dọc 1 ô ở lưới 96×128 cho khoảng 0,045. */
const LINE_COVER_FULL = 0.06

export type ScoreParts = {
  readonly total: number
  readonly thirds: number
  readonly headroom: number
  readonly size: number
  readonly edge: number
  readonly clutter: number
  readonly bright: number
  readonly dark: number
  readonly midtone: number
  readonly horizon: number
  /** 0..1: mức khung đè lên người/vật (0 nếu không có dữ liệu phân vùng). */
  readonly occupied: number
  /** 0..1: đỉnh đầu (đỉnh khung) chạm một đường ngang của luật (0 nếu luật không có đường ngang hoặc khung đã do phối cảnh quyết định). */
  readonly head: number
  /** 0..1: vật gần camera hơn chân người nằm trong khung, sẽ che người (0 nếu không có độ sâu). */
  readonly occluder: number
  /** 0..1: nền phía sau xa hơn chân người, tách chủ thể khỏi nền (0 nếu không có độ sâu). */
  readonly separation: number
  /** 0..1: dải chân của khung KHÔNG đứng được (0 = đủ đất / sàn, hoặc không có dữ liệu "đất"; 1 = hoàn toàn nước, cây, tường…). */
  readonly ungrounded: number
  /** 0..1: mức đường thẳng dài (cột, mép cửa, mép tường) cắt qua vùng đầu/cổ (0 nếu không có dữ liệu đường thẳng). */
  readonly line: number
}

export type Analysis = {
  readonly best: Suggestion
  /** Chấm điểm một khung bất kỳ trên chính khung hình này (dùng cho bộ ổn định: giữ khung cũ nếu vẫn còn tốt). */
  readonly scoreOf: (rect: Rect) => number
  readonly partsOf: (rect: Rect) => ScoreParts
}

/** Phần của cách chấm điểm phụ thuộc vào kiểu chụp và vào việc khung có do phối cảnh quyết định hay không. */
type ScoreContext = {
  /** Chiều cao khung được thưởng điểm "cỡ vừa". */
  readonly idealHeight: number
  /** true: vị trí dọc của khung đã do phối cảnh quyết định (khoảng trống trên đầu là hệ quả của góc máy, không phải thứ để chọn). */
  readonly perspective: boolean
  /** Quy tắc bố cục ngang; "auto" là cách chấm cũ. */
  readonly rule: RuleStyle
  /** Phần chiều cao cả người nằm trong khung tính từ đỉnh đầu (1 = cả người, 0,55 = từ eo lên): suy ra chân người nằm ở đâu so với khung. */
  readonly fraction: number
  /**
   * true: người đứng sát máy, thân tiếp tục xuống dưới mép ảnh nên đáy khung chính là mép dưới ảnh (không phải thắt lưng): không phạt khung chạm mép dưới
   * và không xét đất ở chân (chân nằm ngoài ảnh). Khung loại này do `nearShotFallback` dựng.
   */
  readonly anchorBottom: boolean
  /**
   * true: luật đã chọn là luật đường dọc (1/2, 1/3, vàng) VÀ khung tự do theo chiều dọc (không do phối cảnh quyết định): đỉnh đầu cũng nên chạm một đường ngang của luật.
   * Với khung do phối cảnh quyết định thì cỡ và chỗ dọc đã bị góc máy ràng buộc, đòi thêm một đường ngang chỉ kéo khung về cỡ lớn nhất nên không áp dụng.
   */
  readonly headLine: boolean
  /**
   * true: cỡ khung và chỗ dọc tự do (thử cả khung nhỏ, không có phối cảnh): khoảng trống trên đầu không phải thứ để chọn mà do luật quyết định
   * (đầu chạm đường ngang, mặt ở mắt xoắn ốc, người đứng đúng chỗ của cảnh).
   */
  readonly freeSize: boolean
  /** Bố cục dựa vào cảnh đã dựng (đủ cấu trúc), hoặc null: khung tính điểm bố cục bằng `sceneFit.score` thay cho luật lưới. */
  readonly sceneFit: SceneFit | null
  /** Tâm khuôn mặt cách đỉnh khung chừng này chiều cao khung (cho xoắn ốc vàng): FACE_OFFSET / fraction. */
  readonly faceOffset: number
  /** Các mắt xoắn ốc được xét (hướng xoắn đã chọn theo cảnh). */
  readonly spiralEyes: readonly { readonly x: number; readonly y: number }[]
}

const DEFAULT_CONTEXT: ScoreContext = {
  idealHeight: IDEAL_HEIGHT,
  perspective: false,
  rule: "auto",
  fraction: 1,
  anchorBottom: false,
  headLine: false,
  freeSize: false,
  sceneFit: null,
  faceOffset: FACE_OFFSET,
  spiralEyes: SPIRAL_EYES,
}

/** Số đo pixel của một khung chuẩn hóa, luôn nằm trong ảnh và dày ít nhất 1 pixel. */
function pixelBox(
  f: Features,
  rect: Rect
): { x0: number; y0: number; x1: number; y1: number; area: number } {
  const x0 = clamp(Math.round(rect.x * f.width), 0, f.width - 1)
  const y0 = clamp(Math.round(rect.y * f.height), 0, f.height - 1)
  const x1 = clamp(Math.round((rect.x + rect.w) * f.width), x0 + 1, f.width)
  const y1 = clamp(Math.round((rect.y + rect.h) * f.height), y0 + 1, f.height)
  return { x0, y0, x1, y1, area: (x1 - x0) * (y1 - y0) }
}

/**
 * 0..1: dải chân KHÔNG đứng được (0 = đủ đất; 1 = hoàn toàn nước, cây, tường…).
 * Khung toàn thân: chân ở đáy khung. Khung nửa người / chân dung chỉ cho thấy `fraction` phần thân từ đầu xuống, nên chân nằm DƯỚI khung ở
 * `rect.y + rect.h / fraction`: chân rơi ra ngoài đáy ảnh thì không có gì để nói về đất (người đứng ở phía máy, trên đất ta không thấy) nên không phạt;
 * chân còn trong ảnh thì xét đất đúng chỗ chân, không phải chỗ đáy khung (thắt lưng).
 */
function ungroundedOf(
  f: Features,
  groundII: Float64Array,
  rect: Rect,
  fraction: number,
  box: { x0: number; y0: number; x1: number; y1: number }
): number {
  const { x0, y0, x1, y1 } = box
  let top: number
  let bottom: number
  if (fraction >= 1) {
    bottom = y1
    top = Math.max(y0, y1 - Math.max(1, Math.round((y1 - y0) * FEET_BAND)))
  } else {
    const bodyH = rect.h / fraction
    const feetBottom = Math.round((rect.y + bodyH) * f.height)
    if (feetBottom >= f.height) return 0
    bottom = feetBottom
    top = clamp(bottom - Math.max(1, Math.round(bodyH * f.height * FEET_BAND)), 0, bottom - 1)
  }
  const inset = Math.round((x1 - x0) * FEET_INSET)
  const fx0 = Math.min(x0 + inset, x1 - 1)
  const fx1 = Math.max(x1 - inset, fx0 + 1)
  const meanGround = rectSum(groundII, f.width, fx0, top, fx1, bottom) / ((fx1 - fx0) * (bottom - top))
  return clamp((GROUND_ENOUGH - meanGround) / GROUND_ENOUGH, 0, 1)
}

function scoreParts(f: Features, rect: Rect, ctx: ScoreContext = DEFAULT_CONTEXT): ScoreParts {
  const { x0, y0, x1, y1, area } = pixelBox(f, rect)

  const meanGrad = rectSum(f.gradII, f.width, x0, y0, x1, y1) / area
  const absolute = clamp(meanGrad / 0.2, 0, 1)
  const relative = clamp(meanGrad / (f.meanGrad + 0.02) / 2, 0, 1)
  const clutter = 0.6 * absolute + 0.4 * relative

  const bright = clamp(rectSum(f.brightII, f.width, x0, y0, x1, y1) / area / 0.15, 0, 1)
  const dark = clamp(rectSum(f.darkII, f.width, x0, y0, x1, y1) / area / 0.35, 0, 1)
  const meanLuma = rectSum(f.lumaII, f.width, x0, y0, x1, y1) / area
  const midtone = meanLuma < 55 ? (55 - meanLuma) / 55 : meanLuma > 200 ? (meanLuma - 200) / 55 : 0

  const cx = rect.x + rect.w / 2
  // Bố cục. "auto": đường 1/3 (điểm đầy đủ) hoặc đường giữa (60%) như từ đầu. Quy tắc cụ thể: khoảng cách tới quy tắc đó (đường dọc, đường chéo hay tam giác: xem `ruleDistance`).
  let thirds: number
  if (ctx.sceneFit !== null) {
    thirds = ctx.sceneFit.score(rect)
  } else if (ctx.rule === "auto") {
    const toThird = Math.min(Math.abs(cx - 1 / 3), Math.abs(cx - 2 / 3))
    const thirdsScore = clamp(1 - toThird / (1 / 6), 0, 1)
    const centerScore = 0.6 * clamp(1 - Math.abs(cx - 0.5) / (1 / 12), 0, 1)
    thirds = Math.max(thirdsScore, centerScore)
  } else if (ctx.rule === "spiral") {
    thirds = clamp(1 - spiralFit(rect, ctx.faceOffset, ctx.spiralEyes).distance / RULE_FALLOFF, 0, 1)
  } else if (isSceneRule(ctx.rule)) {
    throw new Error(`bố cục cảnh "${ctx.rule}" phải có sceneFit hoặc đã rơi về luật lưới trước khi chấm điểm`)
  } else {
    thirds = clamp(1 - ruleDistance(rect, ctx.rule) / RULE_FALLOFF, 0, 1)
  }

  // Luật đường dọc: đỉnh đầu chạm một đường ngang (1/3: đường 1 hoặc 2 tính từ dưới lên). Đỉnh khung là đỉnh đầu, cả với khung nửa người / chân dung neo mép dưới.
  const head = ctx.headLine && isLineRule(ctx.rule) ? clamp(1 - nearestHeadLine(rect.y, ctx.rule).distance / HEAD_FALLOFF, 0, 1) : 0

  const headroomGap =
    rect.y < HEADROOM_MIN
      ? HEADROOM_MIN - rect.y
      : rect.y > HEADROOM_MAX
        ? rect.y - HEADROOM_MAX
        : 0
  // Khoảng trống trên đầu do góc máy quyết định khi khung đúng phối cảnh: cho cả các ứng viên cùng một điểm để nó không kéo về khung to.
  const headroom = ctx.perspective || ctx.anchorBottom || ctx.headLine || ctx.freeSize ? 1 : 1 - clamp(headroomGap / 0.12, 0, 1)

  const size = clamp(1 - Math.abs(rect.h - ctx.idealHeight) / 0.12, 0, 1)

  const sideGap = Math.min(rect.x, 1 - (rect.x + rect.w))
  const bottomGap = 1 - (rect.y + rect.h)
  const edge = Math.max(
    clamp((0.04 - sideGap) / 0.04, 0, 1),
    ctx.anchorBottom ? 0 : clamp((0.03 - bottomGap) / 0.03, 0, 1)
  )

  let horizon = 0
  if (f.horizon !== null) {
    const zoneEnd = rect.y + rect.h * HEAD_ZONE
    if (f.horizon.y >= rect.y && f.horizon.y <= zoneEnd) horizon = f.horizon.strength
  }

  let occupied = 0
  if (f.occII !== null) {
    const meanOcc = rectSum(f.occII, f.width, x0, y0, x1, y1) / area
    occupied = clamp(meanOcc / 0.5, 0, 1)
  }

  // Chân người đứng ở dải đáy khung; phần còn lại phía trên là "nền" phía sau người.
  const feetY0 = Math.max(y0, y1 - Math.max(1, Math.round((y1 - y0) * FEET_BAND)))
  const insetX = Math.round((x1 - x0) * FEET_INSET)
  const fx0 = Math.min(x0 + insetX, x1 - 1)
  const fx1 = Math.max(x1 - insetX, fx0 + 1)
  const feetArea = (fx1 - fx0) * (y1 - feetY0)

  const ungrounded = f.groundII === null || ctx.anchorBottom ? 0 : ungroundedOf(f, f.groundII, rect, ctx.fraction, { x0, y0, x1, y1 })

  // Độ sâu: so độ gần của chân với phần nền phía trên.
  let occluder = 0
  let separation = 0
  if (f.closeII !== null) {
    const feet = rectSum(f.closeII, f.width, fx0, feetY0, fx1, y1) / feetArea
    const upperArea = (x1 - x0) * Math.max(1, feetY0 - y0)
    const upper = rectSum(f.closeII, f.width, x0, y0, x1, Math.max(feetY0, y0 + 1)) / upperArea
    const gap = feet - upper // > 0: nền xa hơn chân (tách nền tốt); < 0: có thứ gần hơn chân trong khung (che người)
    separation = clamp(gap / 0.3, 0, 1)
    occluder = clamp(-gap / 0.3, 0, 1)
  }

  let line = 0
  // Bố cục dựa vào đường xiên (đường dẫn, hội tụ, tỏa tâm) cần chính các đường đó đi qua người: chỉ phạt cột / cây thẳng đứng mọc ra từ đầu.
  const lineTable = ctx.sceneFit !== null ? f.poleII : f.lineII
  if (lineTable !== null) {
    const bandY1 = clamp(Math.round(y0 + (y1 - y0) * HEAD_ZONE), y0 + 1, y1)
    const inset = Math.round((x1 - x0) * LINE_INSET)
    const bx0 = Math.min(x0 + inset, x1 - 1)
    const bx1 = Math.max(x1 - inset, bx0 + 1)
    const cover = rectSum(lineTable, f.width, bx0, y0, bx1, bandY1) / ((bx1 - bx0) * (bandY1 - y0))
    line = clamp(cover / LINE_COVER_FULL, 0, 1)
  }

  const total =
    (ctx.sceneFit !== null ? WEIGHTS.scene : ctx.rule === "auto" ? WEIGHTS.thirds : WEIGHTS.rule) * thirds +
    WEIGHTS.headroom * headroom +
    WEIGHTS.size * size +
    WEIGHTS.separation * separation +
    WEIGHTS.head * head -
    WEIGHTS.edge * edge -
    WEIGHTS.clutter * clutter -
    WEIGHTS.bright * bright -
    WEIGHTS.dark * dark -
    WEIGHTS.midtone * midtone -
    WEIGHTS.horizon * horizon -
    WEIGHTS.occupied * occupied -
    WEIGHTS.occluder * occluder -
    WEIGHTS.ungrounded * ungrounded -
    WEIGHTS.line * line

  return {
    total,
    thirds,
    headroom,
    size,
    edge,
    clutter,
    bright,
    dark,
    midtone,
    horizon,
    occupied,
    head,
    occluder,
    separation,
    ungrounded,
    line,
  }
}

/**
 * Tổng phạt của cảnh (nền lộn xộn, cháy sáng, tối, đường chân trời) mà ta coi là "hết chỗ đẹp": độ tin cậy về 0.
 * Độ tin cậy đo CHỖ ĐỨNG TỐT NHẤT sạch đến đâu, không đo nó nổi trội so với các chỗ khác: cảnh nhiễu mọi nơi
 * có phương sai điểm lớn nên "nổi trội" cao dù không có chỗ nào đẹp, điều ngược với cái người dùng cần biết.
 */
const CONFIDENCE_PENALTY_SPAN = 1.0

function confidenceOf(parts: ScoreParts): number {
  const penalty =
    WEIGHTS.clutter * parts.clutter +
    WEIGHTS.bright * parts.bright +
    WEIGHTS.dark * parts.dark +
    WEIGHTS.midtone * parts.midtone +
    WEIGHTS.horizon * parts.horizon +
    WEIGHTS.occupied * parts.occupied +
    WEIGHTS.occluder * parts.occluder +
    WEIGHTS.ungrounded * parts.ungrounded +
    WEIGHTS.line * parts.line
  return clamp(1 - penalty / CONFIDENCE_PENALTY_SPAN, 0, 1)
}

function sceneQuality(f: Features): SceneQuality {
  return {
    brightness: f.meanLuma < 45 ? "dark" : f.meanLuma > 210 ? "bright" : "ok",
    busy: f.meanGrad > 0.16,
  }
}

/** Duyệt mọi khung ứng viên theo đúng thứ tự engine thử (thứ tự quyết định khung nào thắng khi hòa điểm). */
function forEachCandidate(
  frameAspect: number,
  subjectAspect: number,
  heights: readonly number[],
  visit: (rect: Rect) => void
): void {
  for (const h of heights) {
    const w = (subjectAspect * h) / frameAspect
    if (w >= 1 || h >= 1) continue
    const yMax = 1 - h - 0.02
    for (let y = 0.03; y <= yMax + 1e-9; y += 0.02) {
      for (let x = 0.03; x <= 1 - w - 0.03 + 1e-9; x += 1 / 48) visit({ x, y, w, h })
    }
  }
}

/**
 * Ứng viên của người đứng sát máy khi KHÔNG biết đường chân trời (ảnh tải lên, không có cảm biến): đáy khung là mép dưới ảnh, chiều cao là đúng một cỡ của kiểu khung
 * (cỡ đã nói người đứng gần đến đâu), chỉ quét theo chiều ngang. Nếu cho `y` tự do rồi kéo đáy xuống mép dưới (như khi có phối cảnh) thì khung dồn lên đỉnh ảnh và cao gần bằng cả ảnh,
 * vì chỗ "nền sạch nhất" là bầu trời.
 */
function forEachBottomCandidate(
  frameAspect: number,
  subjectAspect: number,
  heights: readonly number[],
  visit: (rect: Rect) => void
): void {
  for (const h of heights) {
    const w = (subjectAspect * h) / frameAspect
    if (w >= 1 || h >= 1) continue
    for (let x = 0.03; x <= 1 - w - 0.03 + 1e-9; x += 1 / 48) visit({ x, y: 1 - h, w, h })
  }
}

/** Như forEachCandidate nhưng mỗi cỡ khung chỉ có MỘT vị trí dọc (đúng phối cảnh); chỉ còn quét theo chiều ngang. */
function forEachBandCandidate(
  frameAspect: number,
  subjectAspect: number,
  bands: readonly { readonly y: number; readonly h: number }[],
  visit: (rect: Rect) => void
): void {
  for (const { y, h } of bands) {
    const w = (subjectAspect * h) / frameAspect
    if (w >= 1) continue
    for (let x = 0.03; x <= 1 - w - 0.03 + 1e-9; x += 1 / 48) visit({ x, y, w, h })
  }
}

/**
 * Toàn bộ khung ứng viên của một khung hình có tỉ lệ rộng/cao `frameAspect`.
 * Dùng khi đánh giá: "đặt khung ngẫu nhiên trong tập này thì đúng bao nhiêu phần trăm" là mức may rủi để so.
 */
export function candidateRects(
  frameAspect: number,
  options: { readonly subjectAspect?: number; readonly heights?: readonly number[] } = {}
): Rect[] {
  const out: Rect[] = []
  forEachCandidate(
    frameAspect,
    options.subjectAspect ?? DEFAULT_SUBJECT_ASPECT,
    options.heights ?? DEFAULT_HEIGHTS,
    (rect) => out.push(rect)
  )
  return out
}

/** Phân tích một khung hình và trả về gợi ý tốt nhất cùng công cụ chấm điểm các khung khác. */
export function analyzeFrame(frame: Frame, options: AnalyzeOptions = {}): Analysis {
  const analysis = analyzeFeatures(extractFeatures(frame, options.scene), options)
  if (analysis === null) throw new Error("không có khung gợi ý hợp lệ: kiểm tra subjectAspect và heights")
  return analysis
}

/**
 * Phần chọn khung của `analyzeFrame`, tách ra để dựng nhiều phương án từ MỘT lần trích đặc trưng (`analyzeAlternatives`).
 * `accept` (nếu có) lọc các khung ứng viên; không khung nào qua thì trả về null. Không có `accept` mà vẫn không có ứng viên thì ném lỗi như `analyzeFrame`.
 */
export function analyzeFeatures(
  f: Features,
  options: AnalyzeOptions,
  accept?: (rect: Rect) => boolean
): Analysis | null {
  if (options.nearCamera === true) {
    const near = analyzeShot(f, { ...options, shot: options.shot === "portrait" ? "portrait" : "half" }, accept, true)
    if (near !== null) return near.analysis
  }
  const direct = analyzeShot(f, options, accept)
  if (direct === null) return null
  return nearShotFallback(f, options, accept, direct) ?? direct.analysis
}

type ShotAnalysis = { readonly analysis: Analysis; readonly parts: ScoreParts }

/**
 * Cảnh KHÔNG có chỗ đứng cho một người toàn thân (mặt hồ, biển, tường, trời: dải chân của khung toàn thân tốt nhất vẫn gần như không có đất): thử người đứng sát máy.
 * Người đứng ở phía máy, chân nằm dưới đáy ảnh; thân tiếp tục xuống dưới mép ảnh nên khung đi từ đỉnh đầu xuống TẬN MÉP DƯỚI ảnh (cắt ngang eo / đùi), lấy cảnh làm nền
 * (ảnh chụp trước hồ, trước tường). Đỉnh đầu và bề ngang lấy từ các cỡ khung nửa người (có chân trời thì đúng phối cảnh); chỉ nhận cỡ mà chân nằm ngoài ảnh.
 * Trước đây engine vẫn trả một khung toàn thân lơ lửng trên mặt nước vì mọi vị trí bị phạt như nhau và các tiêu chí khác quyết định.
 * Chỉ thay khi người gọi chọn khung toàn thân và không tự ép dáng / cỡ khung, và chỉ khi có dữ liệu "đất". Trả null: giữ kết quả trực tiếp.
 */
function nearShotFallback(
  f: Features,
  options: AnalyzeOptions,
  accept: ((rect: Rect) => boolean) | undefined,
  direct: ShotAnalysis
): Analysis | null {
  if (options.shot !== "full" || options.subjectAspect !== undefined || options.heights !== undefined) return null
  if (f.groundII === null || direct.parts.ungrounded < NO_STANDING_PLACE) return null
  const near = analyzeShot(f, { ...options, shot: "half" }, accept, true)
  if (near === null) return null
  return {
    ...near.analysis,
    best: { ...near.analysis.best, hints: [{ code: "stand-close" }, ...near.analysis.best.hints] },
  }
}

/**
 * Kéo khung nửa người xuống tận mép dưới ảnh nếu chân người (suy từ phần thân nằm trong khung) nằm ngoài ảnh; null nếu chân còn trong ảnh
 * (người đứng xa, đó không phải người sát máy). Giữ nguyên đỉnh đầu và bề ngang (bề ngang theo cỡ người, không theo chỗ ảnh bị cắt).
 */
function anchorToBottom(rect: Rect, fraction: number): Rect | null {
  if (rect.y + rect.h / fraction < 1) return null
  return { x: rect.x, y: rect.y, w: rect.w, h: 1 - rect.y }
}

/** Cảnh không có cấu trúc cho bố cục dựa vào cảnh đã chọn thì dùng luật lưới gần nhất (kèm gợi ý `scene-missing`). Đối xứng không cần: không có trục thì trục là giữa ảnh. */
const FALLBACK_RULE: Readonly<Record<SceneRule, RuleStyle>> = {
  leading: "thirds",
  converging: "thirds",
  radial: "center",
  vertical: "thirds",
  symmetry: "center",
  frame: "center",
}

const SCENE_FIT_CACHE = new WeakMap<Features, Map<SceneRule, SceneFit>>()

/** Dựng `SceneFit` một lần cho mỗi (khung hình, bố cục): `analyzeFeatures` có thể gọi `analyzeShot` tới ba lần. */
function sceneFitFor(f: Features, rule: SceneRule): SceneFit {
  let byRule = SCENE_FIT_CACHE.get(f)
  if (byRule === undefined) {
    byRule = new Map()
    SCENE_FIT_CACHE.set(f, byRule)
  }
  let fit = byRule.get(rule)
  if (fit === undefined) {
    fit = makeSceneFit(rule, { width: f.width, height: f.height, lines: f.lines, groundII: f.groundII, grad: f.grad, openings: f.openings })
    byRule.set(rule, fit)
  }
  return fit
}

type ResolvedRule = {
  /** Luật dùng để chấm điểm: luật đã chọn, hoặc luật lưới thay thế khi cảnh không có cấu trúc. */
  readonly rule: RuleStyle
  readonly sceneFit: SceneFit | null
  /** Đã chọn bố cục dựa vào cảnh nhưng cảnh không có đủ cấu trúc. */
  readonly missing: boolean
}

function resolveRule(f: Features, requested: RuleStyle): ResolvedRule {
  if (!isSceneRule(requested)) return { rule: requested, sceneFit: null, missing: false }
  const fit = sceneFitFor(f, requested)
  if (fit.evidence >= MIN_EVIDENCE) return { rule: requested, sceneFit: fit, missing: false }
  // Không tìm thấy trục đối xứng thì trục là giữa ảnh: vẫn là một bố cục dùng được, chỉ cần nói thật.
  if (requested === "symmetry") return { rule: requested, sceneFit: fit, missing: true }
  return { rule: FALLBACK_RULE[requested], sceneFit: null, missing: true }
}

/** Đường dùng làm đường chân trời phải nằm trên đất (mép đường, sàn): mép mái nhà cũng chụm về một điểm tụ nhưng không ở chân trời. */
const HORIZON_GROUND_SHARE = 0.5
const HORIZON_EVIDENCE = 0.5
const VP_HORIZON_RANGE = [0.1, 0.75] as const

/**
 * Đường chân trời suy từ điểm tụ của bố cục "hội tụ": các đường nằm trên mặt đất song song với mặt đất cùng chụm về chân trời (độ cao mắt), nên cỡ người theo chỗ đứng
 * (xa nhỏ, gần lớn) khớp phối cảnh. Chỉ dùng khi các đường chụm đủ chắc VÀ phần lớn trọng số của chúng nằm trên ô "đất". Không thì undefined: khung tự do như cũ.
 */
function horizonFromVanishing(f: Features, fit: SceneFit | null): number | undefined {
  const vp = fit?.vanishing ?? null
  if (fit === null || vp === null || fit.evidence < HORIZON_EVIDENCE || f.groundII === null) return undefined
  if (vp.y < VP_HORIZON_RANGE[0] || vp.y > VP_HORIZON_RANGE[1]) return undefined
  const guide = fit.guide
  if (guide.kind !== "converging") return undefined
  return groundShare(guide.lines, f.groundII, f.width, f.height) >= HORIZON_GROUND_SHARE ? vp.y : undefined
}

/** Phía yên tĩnh hơn của cảnh chênh phía kia ít nhất chừng này (tỉ lệ) thì mới được chọn làm phía của mắt xoắn ốc. */
const CALM_MARGIN = 0.85

/**
 * Hướng của xoắn ốc vàng theo cảnh: người (ở mắt xoắn ốc, nửa trên khung) đứng ở phía YÊN TĨNH hơn, phần nhiều chi tiết nằm ở phía kia, nơi xoắn ốc quét ra rộng.
 * Hai phía gần như ngang nhau thì xét cả hai. Mắt dưới (khuôn mặt ở 72% chiều cao) không dùng cho người đứng.
 */
function spiralEyesFor(f: Features): readonly { readonly x: number; readonly y: number }[] {
  const upper = SPIRAL_EYES.filter((eye) => eye.y < 0.5)
  const third = Math.max(1, Math.round(f.width / 3))
  const area = third * f.height
  const left = rectSum(f.gradII, f.width, 0, 0, third, f.height) / area
  const right = rectSum(f.gradII, f.width, f.width - third, 0, f.width, f.height) / area
  if (left < right * CALM_MARGIN) return upper.filter((eye) => eye.x < 0.5)
  if (right < left * CALM_MARGIN) return upper.filter((eye) => eye.x > 0.5)
  return upper
}

function analyzeShot(
  f: Features,
  options: AnalyzeOptions,
  accept?: (rect: Rect) => boolean,
  anchorBottom = false
): ShotAnalysis | null {
  const preset = options.shot === undefined ? null : SHOT_PRESETS[options.shot]
  const aspect = options.subjectAspect ?? preset?.subjectAspect ?? DEFAULT_SUBJECT_ASPECT
  // Thử cả cỡ nhỏ (người đứng xa) khi người gọi xin; khung sát máy có cỡ cố định theo kiểu chụp nên không dùng.
  const wide = options.wideSizes === true && !anchorBottom
  const heights = wide ? WIDE_HEIGHTS : (options.heights ?? preset?.heights ?? DEFAULT_HEIGHTS)
  const frameAspect = f.width / f.height
  const requested = options.rule ?? "auto"
  const resolved = resolveRule(f, requested)

  // Đúng phối cảnh khi biết cả kiểu chụp lẫn đường chân trời. Nếu ở góc máy này không cỡ nào vừa trong ảnh thì quay về khung tự do
  // (vẫn có gợi ý; giao diện báo người dùng chỉnh góc máy qua cameraHints). Không có góc máy (ảnh tải lên) mà bố cục "hội tụ" tìm được điểm tụ trên mặt đất: chân trời là điểm tụ.
  const horizonY = options.horizonY ?? (resolved.rule === "converging" ? horizonFromVanishing(f, resolved.sceneFit) : undefined)
  const bands =
    preset !== null && horizonY !== undefined
      ? perspectiveBands(preset, horizonY).filter((b) => (aspect * b.h) / frameAspect < 1)
      : []
  const ctx: ScoreContext = {
    idealHeight: anchorBottom ? (options.shot === "portrait" ? SHOT_PRESETS.portrait.idealHeight : NEAR_IDEAL_HEIGHT) : wide ? WIDE_IDEAL_HEIGHT : (preset?.idealHeight ?? IDEAL_HEIGHT),
    perspective: bands.length > 0,
    rule: resolved.rule,
    fraction: preset?.fraction ?? 1,
    anchorBottom,
    headLine: isLineRule(resolved.rule) && bands.length === 0,
    freeSize: wide && bands.length === 0,
    sceneFit: resolved.sceneFit,
    faceOffset: FACE_OFFSET / (preset?.fraction ?? 1),
    spiralEyes: resolved.rule === "spiral" ? spiralEyesFor(f) : SPIRAL_EYES,
  }

  // Giữ trong một đối tượng: TypeScript không theo dõi phép gán bên trong hàm gọi lại nên một biến `let` sẽ bị thu hẹp thành `null`.
  const found: { best: { rect: Rect; parts: ScoreParts } | null } = { best: null }
  const visit = (candidate: Rect): void => {
    const rect = anchorBottom ? anchorToBottom(candidate, ctx.fraction) : candidate
    if (rect === null || (accept !== undefined && !accept(rect))) return
    const parts = scoreParts(f, rect, ctx)
    if (found.best === null || parts.total > found.best.parts.total) found.best = { rect, parts }
  }
  if (ctx.perspective) forEachBandCandidate(frameAspect, aspect, bands, visit)
  else if (anchorBottom) forEachBottomCandidate(frameAspect, aspect, heights, visit)
  else forEachCandidate(frameAspect, aspect, heights, visit)
  const best = found.best
  if (best === null) {
    if (accept !== undefined || anchorBottom) return null
    throw new Error("không có khung gợi ý hợp lệ: kiểm tra subjectAspect và heights")
  }

  const confidence = confidenceOf(best.parts)

  const sceneHints: Hint[] = resolved.missing
    ? [{ code: "scene-missing", rule: requested }]
    : resolved.sceneFit !== null
      ? [{ code: best.parts.thirds >= SCENE_ON ? "scene-on" : "scene-weak", rule: requested }]
      : []
  const hints = [...sceneHints, ...buildHints(f, best.rect, best.parts, ctx)]
  return {
    parts: best.parts,
    analysis: {
      best: {
        rect: best.rect,
        score: best.parts.total,
        confidence,
        horizon: f.horizon,
        hints,
        quality: sceneQuality(f),
        // Chỉ dẫn là thứ TÌM THẤY trong cảnh: thiếu cấu trúc (đã rơi về luật khác, hoặc đối xứng mà không tìm được trục) thì không có gì để chỉ, đừng vẽ trục / đường giả.
        guide: resolved.missing
          ? null
          : resolved.sceneFit !== null
            ? resolved.sceneFit.guide
            : resolved.rule === "spiral"
              ? { kind: "spiral", eye: spiralFit(best.rect, ctx.faceOffset, ctx.spiralEyes).eye }
              : null,
      },
      scoreOf: (rect) => scoreParts(f, rect, ctx).total,
      partsOf: (rect) => scoreParts(f, rect, ctx),
    },
  }
}

/** So khung gợi ý với khung đứng chính giữa để nói rõ "vì sao dời chỗ": tránh cửa sổ sáng, nền lộn xộn... */
function buildHints(f: Features, best: Rect, bestParts: ScoreParts, ctx: ScoreContext): Hint[] {
  const hints: Hint[] = []
  const q = sceneQuality(f)
  if (q.brightness === "dark") hints.push({ code: "scene-dark" })
  if (q.brightness === "bright") hints.push({ code: "scene-bright" })
  if (q.busy) hints.push({ code: "scene-busy" })

  const center: Rect = { ...best, x: 0.5 - best.w / 2 }
  const ref = scoreParts(f, center, ctx)
  const cx = best.x + best.w / 2
  const side: "left" | "right" | null =
    Math.abs(cx - 0.5) < 0.06 ? null : cx < 0.5 ? "left" : "right"

  if (ref.total - bestParts.total < -0.12 && side !== null) {
    // Lý do dời chỗ là phần phạt khung giữa chịu mà khung gợi ý không chịu (hiệu), không phải phạt tuyệt đối:
    // trên tường trống mọi chỗ đều mang cùng một chút nhiễu nền, nó không phải lý do để dời.
    const penalties = [
      { code: "avoid-bright" as const, value: WEIGHTS.bright * (ref.bright - bestParts.bright) },
      { code: "avoid-busy" as const, value: WEIGHTS.clutter * (ref.clutter - bestParts.clutter) },
      { code: "avoid-dark" as const, value: WEIGHTS.dark * (ref.dark - bestParts.dark) },
      {
        code: "avoid-occupied" as const,
        value: WEIGHTS.occupied * (ref.occupied - bestParts.occupied),
      },
      {
        code: "avoid-ungrounded" as const,
        value: WEIGHTS.ungrounded * (ref.ungrounded - bestParts.ungrounded),
      },
      { code: "avoid-lines" as const, value: WEIGHTS.line * (ref.line - bestParts.line) },
    ].sort((a, b) => b.value - a.value)
    const top = penalties[0]
    if (top !== undefined && top.value >= 0.1) hints.push({ code: top.code, side })
  }
  if (f.horizon !== null && f.horizon.strength > 0.3 && bestParts.horizon === 0)
    hints.push({ code: "horizon-clear" })
  return hints
}
