import { StyleSheet, View } from "react-native"
import { RULE_STYLES, type RuleStyle } from "../engine"
import { ArcStroke } from "./arc-stroke"
import { compositionIcon } from "./composition-icon-geometry"

/** Khung biểu tượng (điểm), tỉ lệ ~φ:1 để xoắn ốc vàng vừa khít. */
const WIDTH = 56
const HEIGHT = 34
const ACCENT = "#ffd23f"
const LINE = "rgba(255, 255, 255, 0.7)"
const FRAME = "rgba(255, 255, 255, 0.45)"
const THICKNESS = 2

// Hình của từng quy tắc cố định nên tính một lần khi nạp (xoắn ốc có một chục cung).
const ICONS = Object.fromEntries(RULE_STYLES.map((rule) => [rule, compositionIcon(rule, WIDTH, HEIGHT)])) as Record<
  RuleStyle,
  ReturnType<typeof compositionIcon>
>

type Props = {
  readonly rule: RuleStyle
  readonly testID?: string
}

/**
 * Hình minh hoạ quy tắc bố cục: đường chia trắng mảnh trong một khung nhỏ; "Xoắn ốc" thêm xoắn ốc vàng, "Tự động" và các bố cục dựa vào cảnh thêm khung vàng của người
 * (đúng chỗ người đứng trong bố cục đó), "Đường chéo" và "Tam giác" vẽ các đường xiên của chính chúng, "Khung" / "Đối xứng" thêm khung mờ của cảnh.
 * Chỉ để trang trí: tên bố cục nằm ngay dưới và là thứ trình đọc màn hình đọc.
 */
export function CompositionIcon({ rule, testID }: Props) {
  const icon = ICONS[rule]
  return (
    <View aria-hidden testID={testID} style={styles.box}>
      <View style={styles.outline} />
      {icon.lines.map((at) => (
        <View key={`v${at}`} style={[styles.vertical, { left: at * WIDTH - 0.5 }]} />
      ))}
      {icon.lines.map((at) => (
        <View key={`h${at}`} style={[styles.horizontal, { top: at * HEIGHT - 0.5 }]} />
      ))}
      {icon.verticals.map((at) => (
        <View key={`a${at}`} style={[styles.vertical, { left: at * WIDTH - 0.5 }]} />
      ))}
      {icon.strokes.map((segment, index) => (
        <View
          // biome-ignore lint/suspicious/noArrayIndexKey: danh sách cố định, tính một lần, không đổi thứ tự
          key={`t${index}`}
          style={[
            styles.stroke,
            {
              left: segment.cx - segment.length / 2,
              top: segment.cy - 0.5,
              width: segment.length,
              transform: [{ rotate: `${segment.angleDeg}deg` }],
            },
          ]}
        />
      ))}
      {icon.spiral.map((arc, index) => (
        <ArcStroke
          // biome-ignore lint/suspicious/noArrayIndexKey: danh sách cố định, tính một lần, không đổi thứ tự
          key={`p${index}`}
          arc={arc}
          thickness={THICKNESS}
          color={ACCENT}
        />
      ))}
      {icon.frames.map((frame, index) => (
        <View
          // biome-ignore lint/suspicious/noArrayIndexKey: danh sách cố định, tính một lần, không đổi thứ tự
          key={`f${index}`}
          style={[
            styles.sceneFrame,
            {
              left: frame.x * WIDTH,
              top: frame.y * HEIGHT,
              width: frame.w * WIDTH,
              height: frame.h * HEIGHT,
            },
          ]}
        />
      ))}
      {icon.subject !== null && (
        <View
          style={[
            styles.subject,
            {
              left: icon.subject.x * WIDTH,
              top: icon.subject.y * HEIGHT,
              width: icon.subject.w * WIDTH,
              height: icon.subject.h * HEIGHT,
            },
          ]}
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  box: { width: WIDTH, height: HEIGHT },
  outline: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0, borderWidth: 1, borderColor: FRAME, borderRadius: 4 },
  vertical: { position: "absolute", top: 0, bottom: 0, width: 1, backgroundColor: LINE },
  horizontal: { position: "absolute", left: 0, right: 0, height: 1, backgroundColor: LINE },
  stroke: { position: "absolute", height: 1, backgroundColor: LINE },
  sceneFrame: { position: "absolute", borderWidth: 1, borderColor: LINE, borderRadius: 2 },
  subject: { position: "absolute", borderWidth: 1.5, borderColor: ACCENT, borderRadius: 3 },
})
