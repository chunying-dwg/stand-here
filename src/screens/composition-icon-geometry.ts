// Hình minh hoạ cho từng quy tắc bố cục (ô chọn bố cục). Hàm thuần: tính toạ độ, không đụng React Native, có test.
//
// Không có thư viện vẽ đường cong trong dự án. Xoắn ốc vàng gồm các cung một phần tư đường tròn nối tiếp nhau, và mỗi cung được vẽ bằng MỘT khối vuông bo tròn
// chỉ giữ lại một cạnh viền (xem `ArcShape`): hệ điều hành tự vẽ đường tròn nên cung mượt tuyệt đối, không phải chuỗi đoạn thẳng ngắn như trước (nhìn thấy góc cạnh).
// Các đoạn thẳng (`Segment`) vẫn dùng cho các nét thẳng của lưới và chỉ dẫn.

import { isSceneRule, isSegmentRule, RULE_LINES, RULE_SEGMENTS, type RuleStyle, type SceneRule } from "../engine"
import { placeSegment } from "./rule-grid"

/** φ: tỉ lệ vàng. Hình chữ nhật vàng rộng φ lần cao. */
const PHI = (1 + Math.sqrt(5)) / 2

type Arc = { readonly cx: number; readonly cy: number; readonly r: number; readonly start: number }

/**
 * Xoắn ốc vàng trong hình chữ nhật φ × 1: cắt dần hình vuông (trái, trên, phải, dưới, trái, trên…), mỗi hình vuông một cung một phần tư đường tròn tâm ở một góc của nó,
 * nối đuôi nhau. Góc tính theo màn hình (y hướng xuống), mỗi cung quét +90° (cùng chiều kim đồng hồ). Cung thứ n có bán kính nhỏ hơn cung trước 1/φ lần.
 */
export function spiralArcs(count: number): readonly Arc[] {
  const arcs: Arc[] = []
  let x0 = 0
  let y0 = 0
  let w = PHI
  let h = 1
  for (let i = 0; i < count; i++) {
    const s = Math.min(w, h)
    switch (i % 4) {
      case 0: // hình vuông bên trái
        arcs.push({ cx: x0 + s, cy: y0 + s, r: s, start: Math.PI })
        x0 += s
        w -= s
        break
      case 1: // hình vuông bên trên
        arcs.push({ cx: x0, cy: y0 + s, r: s, start: 1.5 * Math.PI })
        y0 += s
        h -= s
        break
      case 2: // hình vuông bên phải
        arcs.push({ cx: x0 + w - s, cy: y0, r: s, start: 0 })
        w -= s
        break
      default: // hình vuông bên dưới
        arcs.push({ cx: x0 + w, cy: y0 + h - s, r: s, start: 0.5 * Math.PI })
        h -= s
    }
  }
  return arcs
}

/** Số cung của hình minh hoạ nhỏ (đủ để thấy xoắn ốc) và của lớp phủ trên ảnh (đủ nhiều để đầu xoắn ốc chạm sát mắt). */
const ICON_ARCS = 6
const OVERLAY_ARCS = 10
/** Cung nhỏ hơn mức này (điểm ảnh) thì bỏ: nhỏ hơn bề dày nét thì chỉ còn là một chấm, mà mắt xoắn ốc đã có chấm đánh dấu riêng. */
const MIN_ARC_RADIUS = 3

export type Point = { readonly x: number; readonly y: number }

export type Flip = { readonly x: boolean; readonly y: boolean }
const NO_FLIP: Flip = { x: false, y: false }

/** Hình vẽ gốc có mắt ở góc dưới phải. Lật theo trục nào để mắt rơi vào phía của `eye` (toạ độ chuẩn hóa 0..1; bốn phía của `SPIRAL_EYES`). */
export function spiralFlipFor(eye: Point): Flip {
  return { x: eye.x < 0.5, y: eye.y < 0.5 }
}

/**
 * Một cung một phần tư đường tròn (hoặc elip khi ảnh không có tỉ lệ vàng), cho component vẽ. Vẽ bằng một khối vuông cạnh `2 × radius + độ dày` (tâm ở `cx, cy`), `borderRadius` bằng nửa cạnh,
 * CHỈ cạnh viền trên được tô màu, rồi xoay `rotateDeg`: cạnh trên của một hình tròn là cung 90° (từ 225° tới 315°), và đường chia giữa các cạnh viền nằm đúng trên đường chéo
 * nên bề dày cung đều từ đầu tới cuối. Cuối cùng kéo giãn theo chiều ngang `stretch` lần (SAU khi xoay, theo trục màn hình): hình chữ nhật vàng khít ảnh thì mỗi chiều co một hệ số riêng.
 * `radius` là bán kính đường tâm của nét theo chiều dọc; theo chiều ngang là `radius × stretch`.
 */
export type ArcShape = {
  readonly cx: number
  readonly cy: number
  readonly radius: number
  /** Xoay (độ, cùng chiều kim đồng hồ) từ cung gốc là cạnh trên (phủ 225°→315° theo góc màn hình, y hướng xuống). */
  readonly rotateDeg: number
  /** Hệ số kéo giãn theo chiều ngang (1 = đường tròn). */
  readonly stretch: number
}

/** Góc (độ) về khoảng [0, 360). */
const wrapDeg = (deg: number): number => ((deg % 360) + 360) % 360

/**
 * Các cung của xoắn ốc vàng đặt trong pixel: hình chữ nhật vàng được co theo `scaleX` (ngang) và `scaleY` (dọc), lật theo `flip` (quanh tâm hình chữ nhật),
 * góc trên trái của hình chữ nhật đặt ở `origin`. Cung có bán kính (nhỏ hơn trong hai trục) dưới `MIN_ARC_RADIUS` bị bỏ.
 * `portrait`: hình chữ nhật vàng dựng đứng (rộng 1, cao φ) thay vì nằm ngang (rộng φ, cao 1), cho ảnh đứng: phản chiếu qua đường chéo y = x (toạ độ tâm đổi chỗ, góc θ thành −θ).
 */
function placeArcs(origin: Point, scaleX: number, scaleY: number, flip: Flip, arcs: number, portrait: boolean): readonly ArcShape[] {
  const rectW = portrait ? 1 : PHI
  const rectH = portrait ? PHI : 1
  const shapes: ArcShape[] = []
  for (const arc of spiralArcs(arcs)) {
    let cx = arc.cx
    let cy = arc.cy
    let start = (arc.start * 180) / Math.PI
    if (portrait) {
      cx = arc.cy
      cy = arc.cx
      start = -start
    }
    // Lật ngang: góc θ thành 180° − θ, tập góc [start, start + 90°] thành [90° − start, 180° − start]. Lật dọc: θ thành −θ, thành [−start − 90°, −start].
    if (flip.x) {
      cx = rectW - cx
      start = 90 - start
    }
    if (flip.y) {
      cy = rectH - cy
      start = -start - 90
    }
    if (arc.r * Math.min(scaleX, scaleY) < MIN_ARC_RADIUS) continue
    shapes.push({ cx: origin.x + cx * scaleX, cy: origin.y + cy * scaleY, radius: arc.r * scaleY, rotateDeg: wrapDeg(start - 225), stretch: scaleX / scaleY })
  }
  return shapes
}

/** Xoắn ốc vàng cho hình minh hoạ nhỏ: hình chữ nhật vàng (nằm ngang) co đều cho vừa khung `width` × `height` và nằm giữa khung, đã lật theo phía của `eye`. */
export function spiralIcon(eye: Point, width: number, height: number): readonly ArcShape[] {
  const scale = Math.min(width / PHI, height)
  return placeArcs({ x: (width - PHI * scale) / 2, y: (height - scale) / 2 }, scale, scale, spiralFlipFor(eye), ICON_ARCS, false)
}

/**
 * Xoắn ốc vàng cho lớp phủ trên ảnh `width` × `height`, đã lật đúng phía của `eye` (toạ độ chuẩn hóa). Hình chữ nhật vàng được co cho KHÍT ảnh (nằm ngang cho ảnh ngang, dựng đứng cho ảnh đứng),
 * nên các cung chạm tiếp tuyến vào cả bốn cạnh như xoắn ốc vàng chuẩn, và đầu xoắn ốc rơi đúng mắt của engine (72,4% theo cả hai chiều chính là vị trí điểm thu về trong hình chữ nhật vàng).
 * Ảnh không có tỉ lệ φ thì các cung thành elip nhẹ (như lớp phủ xoắn ốc của các phần mềm chỉnh ảnh): ảnh 3:2 lệch 8%, 4:3 lệch 21%, vuông lệch 62%.
 */
export function spiralOverlay(eye: Point, width: number, height: number): readonly ArcShape[] {
  const portrait = height > width
  return placeArcs({ x: 0, y: 0 }, width / (portrait ? 1 : PHI), height / (portrait ? PHI : 1), spiralFlipFor(eye), OVERLAY_ARCS, portrait)
}

export type Segment = {
  /** Tâm đoạn. */
  readonly cx: number
  readonly cy: number
  readonly length: number
  /** Góc xoay của đoạn (độ, y hướng xuống). */
  readonly angleDeg: number
}

/** Chuỗi điểm → các đoạn thẳng nối liền nhau. */
export function toSegments(points: readonly Point[]): readonly Segment[] {
  const segments: Segment[] = []
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1] as Point
    const q = points[i] as Point
    const dx = q.x - p.x
    const dy = q.y - p.y
    segments.push({ cx: (p.x + q.x) / 2, cy: (p.y + q.y) / 2, length: Math.hypot(dx, dy), angleDeg: (Math.atan2(dy, dx) * 180) / Math.PI })
  }
  return segments
}

export type Subject = { readonly x: number; readonly y: number; readonly w: number; readonly h: number }

export type CompositionIcon = {
  /** Vị trí (0..1) các đường dọc và ngang, cùng một tập (lưới đối xứng như lưới trên màn hình). */
  readonly lines: readonly number[]
  /** Các đoạn của xoắn ốc (toạ độ điểm ảnh trong khung biểu tượng); rỗng nếu quy tắc không có xoắn ốc. */
  readonly spiral: readonly ArcShape[]
  /** Các đường xiên của quy tắc (đường chéo, cạnh tam giác, đường dẫn, đường hội tụ, nan hoa), toạ độ điểm ảnh trong khung biểu tượng; rỗng nếu quy tắc không có. */
  readonly strokes: readonly Segment[]
  /** Vị trí (0..1) các đường chỉ vẽ dọc (trục giữa của tam giác, cột của "đường dọc", trục "đối xứng"). */
  readonly verticals: readonly number[]
  /** Khung mờ của cảnh (0..1 theo khung biểu tượng): ô cửa của "khung trong khung", hai vật cân nhau của "đối xứng". Không có thì rỗng. */
  readonly frames: readonly Subject[]
  /** Khung vàng của người (0..1 theo khung biểu tượng): "Tự động" và các bố cục dựa vào cảnh cho thấy người đứng ở đâu; các quy tắc lưới thì null. */
  readonly subject: Subject | null
}

/** Các bố cục dựa vào cảnh: hình minh hoạ vẽ cấu trúc cảnh (nét mờ) và khung người đứng đúng chỗ (nét vàng). Toạ độ 0..1 theo khung biểu tượng. */
type SceneIconSpec = {
  readonly strokes: readonly (readonly [number, number, number, number])[]
  readonly verticals: readonly number[]
  readonly frames: readonly Subject[]
  readonly subject: Subject
}

const SCENE_ICONS: Readonly<Record<SceneRule, SceneIconSpec>> = {
  // Hai đường chạy xiên về phía người ở cuối đường.
  leading: {
    strokes: [
      [0.02, 0.92, 0.62, 0.42],
      [0.22, 1, 0.72, 0.6],
    ],
    verticals: [],
    frames: [],
    subject: { x: 0.64, y: 0.1, w: 0.16, h: 0.66 },
  },
  // Hai mép đường chụm về một điểm ở xa; người đứng giữa đường, chân thấp hơn điểm tụ.
  converging: {
    strokes: [
      [0.06, 1, 0.5, 0.26],
      [0.94, 1, 0.5, 0.26],
    ],
    verticals: [],
    frames: [],
    subject: { x: 0.44, y: 0.4, w: 0.12, h: 0.52 },
  },
  // Nan hoa qua một tâm; ngực người ở tâm.
  radial: {
    strokes: [
      [0.2, 0, 0.8, 1],
      [0.8, 0, 0.2, 1],
      [0, 0.5, 1, 0.5],
    ],
    verticals: [0.5],
    frames: [],
    subject: { x: 0.44, y: 0.3, w: 0.12, h: 0.55 },
  },
  // Cột hai bên, người ở giữa hai cột.
  vertical: {
    strokes: [],
    verticals: [0.16, 0.34, 0.66, 0.84],
    frames: [],
    subject: { x: 0.43, y: 0.16, w: 0.14, h: 0.74 },
  },
  // Trục giữa, hai vật cân nhau hai bên, người trên trục.
  symmetry: {
    strokes: [],
    verticals: [0.5],
    frames: [
      { x: 0.1, y: 0.32, w: 0.22, h: 0.56 },
      { x: 0.68, y: 0.32, w: 0.22, h: 0.56 },
    ],
    subject: { x: 0.43, y: 0.16, w: 0.14, h: 0.74 },
  },
  // Ô cửa làm khung, người đứng trong ô cửa.
  frame: {
    strokes: [],
    verticals: [],
    frames: [{ x: 0.16, y: 0.08, w: 0.68, h: 0.84 }],
    subject: { x: 0.42, y: 0.28, w: 0.16, h: 0.64 },
  },
}

/** Nội dung hình minh hoạ của một quy tắc trong khung `width` × `height` điểm ảnh. Các đường lấy đúng từ `RULE_LINES`, nên hình khớp lưới trên màn hình. */
export function compositionIcon(rule: RuleStyle, width: number, height: number): CompositionIcon {
  if (rule === "auto") {
    // Không có quy tắc ép: lưới một phần ba mờ + một khung gợi ý đặt ở đường 2/3.
    return {
      lines: RULE_LINES.thirds,
      spiral: [],
      strokes: [],
      verticals: [],
      frames: [],
      subject: { x: 2 / 3 - 0.09, y: 0.2, w: 0.18, h: 0.7 },
    }
  }
  if (isSegmentRule(rule)) {
    // Hình lấy đúng từ RULE_SEGMENTS (cùng nguồn với lưới trên màn hình và với cách engine chấm điểm).
    return {
      lines: [],
      spiral: [],
      strokes: RULE_SEGMENTS[rule].map((segment) => placeSegment(segment, width, height)),
      verticals: rule === "triangle" ? [0.5] : [],
      frames: [],
      subject: null,
    }
  }
  if (rule === "spiral") {
    // Mắt ở phía trên bên phải: người đứng ở nửa trên của khung, mặt ở mắt xoắn ốc. Hình chữ nhật vàng co đều cho vừa ô, nằm giữa ô.
    const eye = { x: 0.7236, y: 0.2764 }
    return { lines: [], spiral: spiralIcon(eye, width, height), strokes: [], verticals: [], frames: [], subject: null }
  }
  if (isSceneRule(rule)) {
    const spec = SCENE_ICONS[rule]
    return {
      lines: [],
      spiral: [],
      strokes: spec.strokes.map(([x0, y0, x1, y1]) => placeSegment({ x0, y0, x1, y1 }, width, height)),
      verticals: spec.verticals,
      frames: spec.frames,
      subject: spec.subject,
    }
  }
  return { lines: RULE_LINES[rule], spiral: [], strokes: [], verticals: [], frames: [], subject: null }
}
