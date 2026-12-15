// Câu chữ tiếng Việt cho mã gợi ý của engine. Tách khỏi engine để app đa ngôn ngữ chỉ cần thay file này.

import type { BackgroundKind } from "./background"
import { backgroundHints } from "./background"
import { cameraHints, type CompositionHint, framingHints, horizonHints } from "./composition"
import type { CameraPose } from "./perspective"
import { DEFAULT_RULE, isSceneRule, type LineRule, type RuleStyle, type SceneRule, type ShapeRule } from "./rules"
import { DEFAULT_SHOT, SHOT_PRESETS, type ShotStyle } from "./shots"
import type { Hint, Rect, Suggestion } from "./types"

const SIDE_VI = { left: "trái", right: "phải" } as const

const SCENE_GENERIC_VI = "Bố cục này dựa vào những gì có trong cảnh."

/** Mã gợi ý `scene-*` luôn đi kèm `rule` là một bố cục dựa vào cảnh; thiếu thì null (không đoán). */
function sceneRuleOf(hint: Hint): SceneRule | null {
  return hint.rule !== undefined && isSceneRule(hint.rule) ? hint.rule : null
}

const SCENE_STRUCTURE_VI: Readonly<Record<SceneRule, string>> = {
  leading: "đường dẫn",
  converging: "các đường chụm về một điểm",
  radial: "các đường tỏa ra từ một điểm",
  vertical: "đường dọc",
  symmetry: "trục đối xứng",
  frame: "ô cửa",
}

/** Khung đúng chỗ: người đứng ở đâu trong bố cục và vì sao như vậy đẹp. */
const SCENE_ON_VI: Readonly<Record<SceneRule, string>> = {
  leading: "Các đường dẫn trong cảnh đi tới chỗ người đứng: mắt người xem men theo đường mà đến người.",
  converging: "Người đứng trên lối đi giữa các đường chụm về một điểm: càng xa càng nhỏ, ảnh có chiều sâu.",
  radial: "Người đứng ở tâm các đường tỏa ra: mọi đường đều đưa mắt về người.",
  vertical: "Người đứng giữa các đường dọc (cột, cây, mép cửa) và không bị đường nào cắt ngang.",
  symmetry: "Người đứng trên trục đối xứng của cảnh: hai bên cân nhau.",
  frame: "Người lọt trong khung cửa / cửa sổ: cảnh xung quanh làm khung cho người.",
}

/** Cảnh không có cấu trúc cho bố cục đã chọn: nói thật và nói đang gợi ý theo luật nào. */
const SCENE_MISSING_VI: Readonly<Record<SceneRule, string>> = {
  leading: "Chưa thấy đường dẫn đủ dài trong ảnh này (đường, vỉa hè, lan can chạy xiên): đang gợi ý theo luật 1/3.",
  converging: "Chưa thấy các đường chụm về một điểm (đường, hành lang, đường ray): đang gợi ý theo luật 1/3.",
  radial: "Chưa thấy các đường tỏa ra từ một điểm trong ảnh: đang gợi ý đặt người ở giữa.",
  vertical: "Chưa thấy đường dọc đủ dài (cột, cây, mép cửa): đang gợi ý theo luật 1/3.",
  symmetry: "Chưa thấy trục đối xứng rõ trong ảnh: đang gợi ý đặt người ở giữa khung.",
  frame: "Chưa thấy cửa hay cửa sổ đủ lớn để làm khung: đang gợi ý đặt người ở giữa.",
}

export function hintMessage(hint: Hint): string {
  const side = hint.side === undefined ? "" : SIDE_VI[hint.side]
  switch (hint.code) {
    case "avoid-bright":
      return `Đứng lệch sang ${side} để tránh vùng quá sáng phía sau.`
    case "avoid-busy":
      return `Đứng lệch sang ${side} để nền phía sau gọn hơn.`
    case "avoid-dark":
      return `Đứng lệch sang ${side} để tránh chỗ quá tối.`
    case "avoid-occupied":
      return `Đứng lệch sang ${side} để không đè lên người hoặc vật trong cảnh.`
    case "avoid-ungrounded":
      return `Đứng lệch sang ${side}: ở giữa khó đứng (nước, cây hay tường), bên đó có đất hoặc sàn.`
    case "stand-close":
      return "Không thấy chỗ đứng trong khung (nước, tường hay trời): đứng sát máy, lấy cảnh phía sau làm nền."
    case "avoid-lines":
      return `Đứng lệch sang ${side} để cột, mép cửa hay đường thẳng không cắt ngang đầu.`
    case "horizon-clear":
      return "Đường ngang nổi bật (chân trời, mép tường) không cắt ngang đầu/cổ."
    case "scene-dark":
      return "Cảnh khá tối: tìm chỗ nhiều ánh sáng hơn."
    case "scene-bright":
      return "Cảnh rất sáng: tránh để người đứng ngược sáng."
    case "scene-busy":
      return "Nền nhiều chi tiết: chọn chỗ tường trống nếu có."
    case "scene-on": {
      const rule = sceneRuleOf(hint)
      return rule === null ? SCENE_GENERIC_VI : SCENE_ON_VI[rule]
    }
    case "scene-weak": {
      const rule = sceneRuleOf(hint)
      return rule === null
        ? SCENE_GENERIC_VI
        : `Cảnh có ${SCENE_STRUCTURE_VI[rule]} nhưng chỗ khớp nhất lại có nền kém (quá sáng, rối hoặc khó đứng): đây là chỗ đỡ nhất, thử đổi kiểu khung hoặc chọn ảnh khác.`
    }
    case "scene-missing": {
      const rule = sceneRuleOf(hint)
      return rule === null ? SCENE_GENERIC_VI : SCENE_MISSING_VI[rule]
    }
    default: {
      const unreachable: never = hint.code
      throw new Error(`Mã gợi ý không biết: ${String(unreachable)}`)
    }
  }
}

/**
 * Câu nói bố cục dựa vào cảnh (hoặc xoắn ốc) có khớp cảnh này không: "có cấu trúc và người đứng đúng chỗ" / "có cấu trúc nhưng chỗ khớp có nền kém" / "không thấy cấu trúc, đang dùng luật khác".
 * null khi bố cục đang chọn là luật lưới (không có gì để báo về cảnh). Dùng ở chế độ camera, nơi không có đủ chỗ cho cả danh sách lời khuyên.
 */
export function sceneMessage(suggestion: Suggestion): string | null {
  const hint = suggestion.hints.find((h) => h.code === "scene-on" || h.code === "scene-weak" || h.code === "scene-missing")
  return hint === undefined ? null : hintMessage(hint)
}

/** Dưới ngưỡng này, coi như cảnh không có chỗ nền đẹp và nói thẳng với người dùng. */
export const LOW_CONFIDENCE = 0.3

/** Danh sách câu hiển thị cho một gợi ý; thêm lời khuyên xoay máy khi độ tin cậy thấp. */
export function suggestionMessages(suggestion: Suggestion): string[] {
  const lines = suggestion.hints.map(hintMessage)
  if (suggestion.confidence < LOW_CONFIDENCE)
    lines.push("Chưa thấy chỗ nền đẹp: thử xoay máy sang hướng khác.")
  return lines
}

export const SHOT_LABELS_VI: Readonly<Record<ShotStyle, string>> = {
  full: "Toàn thân",
  half: "Nửa người",
  portrait: "Chân dung",
}

/** Nhãn ngắn trên nút chọn quy tắc. */
export const RULE_LABELS_VI: Readonly<Record<RuleStyle, string>> = {
  auto: "Tự động",
  center: "1/2",
  thirds: "1/3",
  golden: "Tỷ lệ vàng",
  spiral: "Xoắn ốc",
  diagonal: "Đường chéo",
  triangle: "Tam giác",
  leading: "Đường dẫn",
  converging: "Hội tụ",
  radial: "Tỏa tâm",
  vertical: "Đường dọc",
  symmetry: "Đối xứng",
  frame: "Khung",
}

/** Nhãn đầy đủ cho trình đọc màn hình (nút chỉ ghi "1/2" thì đọc lên khó hiểu). */
/**
 * Một câu nói NGƯỜI ĐỨNG Ở ĐÂU trong từng bố cục: hiện dưới hàng ô chọn bố cục. Mô tả đúng cách engine chấm điểm (đường đứng, đường ngang cho đầu, trục, tâm),
 * không phải lời khuyên chung chung, để người dùng đối chiếu được với khung vàng trên màn hình.
 */
export const RULE_STAND_VI: Readonly<Record<RuleStyle, string>> = {
  auto: "Máy tự chọn chỗ đứng: chân trên đất hoặc sàn, nền gọn, người vừa trọn khung.",
  center: "Đứng chính giữa khung, đầu gần đường ngang giữa: hợp cảnh cân đối hoặc khi muốn người là điểm nhấn duy nhất.",
  thirds: "Đứng ở một trong hai đường dọc 1/3; đầu chạm đường ngang dưới (người nhỏ, đứng xa) hoặc đường ngang trên (người lớn, đứng gần).",
  golden: "Đứng ở đường dọc vàng (khoảng 38% hoặc 62% bề ngang), đầu chạm đường ngang vàng: lệch vào trong một chút so với 1/3.",
  spiral: "Mặt người nằm ở \"mắt\" xoắn ốc, nơi các vòng thu về; xoắn ốc mở ra phía cảnh yên tĩnh để mắt người xem đi từ cảnh vào người.",
  diagonal: "Tâm người nằm trên một đường chéo của khung; chân ở phía thấp, đầu hướng về góc đối diện.",
  triangle: "Đứng ở trục giữa, chân sát đáy ảnh: thân mở rộng ở dưới, đầu hướng về đỉnh tam giác.",
  leading: "Đứng nơi các đường dẫn (lối đi, vỉa hè, lan can) đi tới, để mắt người xem men theo đường mà đến người.",
  converging: "Đứng trên lối đi giữa các đường chụm về một điểm, chân thấp hơn đường chân trời: càng xa càng nhỏ.",
  radial: "Đứng ở tâm các đường tỏa ra, ngực người trùng tâm: mọi đường đưa mắt về người.",
  vertical: "Đứng giữa hai cột hoặc hai thân cây, không để đường dọc nào cắt ngang người.",
  symmetry: "Đứng trên trục đối xứng của cảnh, hai bên cân nhau.",
  frame: "Đứng trong ô cửa hoặc cửa sổ, để khung cửa làm khung cho người.",
}

export const RULE_SPOKEN_VI: Readonly<Record<RuleStyle, string>> = {
  auto: "Bố cục tự động",
  center: "Chính giữa, một nửa",
  thirds: "Một phần ba",
  golden: "Tỷ lệ vàng",
  spiral: "Xoắn ốc vàng",
  diagonal: "Bố cục đường chéo",
  triangle: "Bố cục tam giác",
  leading: "Bố cục đường dẫn",
  converging: "Bố cục đường hội tụ",
  radial: "Bố cục tỏa tâm",
  vertical: "Bố cục đường dọc",
  symmetry: "Bố cục đối xứng",
  frame: "Bố cục khung trong khung",
}

const RULE_NAMES_VI: Readonly<Record<LineRule, string>> = {
  center: "chính giữa (1/2)",
  thirds: "một phần ba",
  golden: "tỷ lệ vàng",
}

const SHAPE_OFF_VI: Readonly<Record<ShapeRule, string>> = {
  diagonal:
    "Khung chưa nằm trên đường chéo: nền ở chỗ đó kém hơn, hoặc khung quá lớn để lệch khỏi giữa ảnh (đứng xa hơn hoặc chọn kiểu khung nhỏ hơn).",
  triangle:
    "Khung chưa thành hình tháp (đứng giữa, đáy sát mép dưới ảnh): nền ở chỗ đó kém hơn, hoặc góc máy đang giữ khung ở chỗ khác.",
  spiral:
    "Khuôn mặt chưa vào mắt xoắn ốc: nền ở chỗ đó kém hơn, hoặc khung quá lớn / góc máy đang giữ khung ở chỗ khác.",
}

const BACKGROUND_MESSAGES_VI = {
  pole: "Có cột điện sau lưng: chụp cận cảnh (chân dung) để cắt bỏ cột, hoặc dịch người sang cạnh cột cho nó không mọc ra từ đầu.",
  tree: "Nền là tán cây rối: chụp cận cảnh (chân dung) cho nền gọn hơn.",
  mountain: "Nền là núi: chụp xa hơn (toàn thân) để núi hiện đủ; cận cảnh sẽ cắt mất núi.",
  water: "Nền là mặt nước: chụp xa hơn (toàn thân hoặc nửa người) để giữ cả mặt nước và bầu trời.",
} as const

export function compositionMessage(hint: CompositionHint): string {
  switch (hint.code) {
    case "camera-level":
      return "Giữ máy thẳng: ảnh đang bị nghiêng."
    case "camera-up":
      return "Máy đang ngẩng lên: hạ máy xuống ngang ngực cho đỡ méo và thấy cả chân."
    case "camera-down":
      return "Máy đang chúi xuống nhiều: nâng máy lên cho đỡ méo."
    case "headroom-low":
      return "Đầu sát mép trên: ngẩng máy lên một chút để chừa khoảng trống."
    case "headroom-high":
      return "Thừa chỗ phía trên đầu: chúi máy xuống một chút hoặc cho người đứng gần hơn."
    case "line-on": {
      const side = hint.side === null ? "" : SIDE_VI[hint.side]
      if (hint.rule === "center") return "Người đứng giữa khung (1/2): bố cục cân đối."
      if (hint.rule === "thirds")
        return `Người nằm ở đường một phần ba bên ${side}: bố cục theo quy tắc một phần ba.`
      return `Người nằm ở đường tỷ lệ vàng bên ${side}.`
    }
    case "head-on": {
      const name = RULE_NAMES_VI[hint.rule]
      if (hint.count === 1) return `Đầu chạm đường ngang ${name}.`
      return `Đầu chạm đường ngang thứ ${hint.index} (đếm từ dưới lên) của luật ${name}: ${hint.index === hint.count ? "người cao, đứng gần máy" : "người nhỏ hơn, đứng xa máy hơn"}.`
    }
    case "diagonal-on":
      return hint.slope === "falling"
        ? "Người nằm trên đường chéo từ góc trên trái xuống góc dưới phải: bố cục đường chéo."
        : "Người nằm trên đường chéo từ góc dưới trái lên góc trên phải: bố cục đường chéo."
    case "triangle-on":
      return "Người đứng giữa, thân mở rộng xuống mép dưới ảnh, đầu ở đỉnh: bố cục tam giác vững."
    case "spiral-on":
      return "Khuôn mặt nằm ở mắt xoắn ốc vàng: ánh nhìn men theo đường xoắn ra khắp khung."
    case "shape-off":
      return SHAPE_OFF_VI[hint.rule]
    case "line-edge":
      return `Khung quá rộng để đặt đúng đường ${RULE_NAMES_VI[hint.rule]}: đứng xa hơn hoặc chọn kiểu khung hẹp hơn.`
    case "line-scene":
      return `Khung chưa vào đúng đường ${RULE_NAMES_VI[hint.rule]}: nền ở đó kém hơn chỗ khung đang đứng.`
    case "horizon-on":
      return `Đường ngang nổi bật nằm đúng đường ${RULE_NAMES_VI[hint.rule]} (tính từ mép trên).`
    case "horizon-tilt":
      return `Đường ngang nổi bật chưa vào đường ${RULE_NAMES_VI[hint.rule]}: ${hint.direction === "up" ? "ngẩng" : "chúi"} máy khoảng ${hint.degrees}° để đưa vào.`
    case "background-closeup":
    case "background-wide":
      return BACKGROUND_MESSAGES_VI[hint.kind]
    default: {
      const unreachable: never = hint
      throw new Error(`Mã gợi ý bố cục không biết: ${JSON.stringify(unreachable)}`)
    }
  }
}

/** Số dòng gợi ý tối đa hiện cùng lúc: nhiều hơn thì người chụp không đọc kịp. */
export const MAX_TIPS = 3

/**
 * Các dòng gợi ý hiển thị, theo thứ tự quan trọng: góc máy (sửa được ngay) → nền (cận cảnh hay chụp xa) → nền của cảnh → bố cục của khung → đường ngang.
 * `rect` là khung đang hiển thị (tọa độ chuẩn hóa của phần ảnh nhìn thấy), `pose` là góc máy (null nếu không có cảm biến).
 * `background` là loại nền do khối phân vùng cung cấp (không có thì không có lời khuyên về nền).
 */
export function layoutTips(input: {
  readonly suggestion: Suggestion
  readonly rect: Rect
  readonly pose: CameraPose | null
  readonly rule?: RuleStyle
  readonly shot?: ShotStyle
  readonly background?: readonly BackgroundKind[]
  readonly max?: number
}): string[] {
  const rule = input.rule ?? DEFAULT_RULE
  const lines = [
    ...cameraHints(input.pose).map(compositionMessage),
    ...backgroundHints(input.background ?? [], input.shot ?? DEFAULT_SHOT).map(compositionMessage),
    ...suggestionMessages(input.suggestion),
    ...framingHints(input.rect, rule, SHOT_PRESETS[input.shot ?? DEFAULT_SHOT].fraction).map(compositionMessage),
    ...horizonHints(input.suggestion.horizon, rule, input.pose).map(compositionMessage),
  ]
  return [...new Set(lines)].slice(0, input.max ?? MAX_TIPS)
}
