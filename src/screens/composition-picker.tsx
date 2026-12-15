import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native"
import { RULE_LABELS_VI, RULE_SPOKEN_VI, RULE_STAND_VI, RULE_STYLES, type RuleStyle } from "../engine"
import { CompositionIcon } from "./composition-icon"

type Props = {
  readonly value: RuleStyle
  readonly onChange: (next: RuleStyle) => void
}

/**
 * Chọn quy tắc bố cục: mỗi quy tắc là một ô có hình minh hoạ và tên bên dưới (Tự động, 1/2, 1/3, Tỷ lệ vàng, Xoắn ốc, Đường chéo, Tam giác, Đường dẫn, Hội tụ, Tỏa tâm, Đường dọc, Đối xứng, Khung).
 * Quy tắc đã chọn vừa quyết định khung gợi ý nằm ở đâu, vừa quyết định các đường lưới (hoặc chỉ dẫn tìm được trong cảnh) trên màn hình.
 * Mười ba ô rộng hơn màn hình điện thoại rất nhiều: hàng cuộn ngang, bốn ô đầu hiện đủ và ô thứ năm lấp ló để người dùng biết còn nữa;
 * màn hình đủ rộng thì cả hàng nằm giữa. Dưới hàng ô là một câu nói NGƯỜI ĐỨNG Ở ĐÂU trong bố cục đang chọn.
 */
export function CompositionPicker({ value, onChange }: Props) {
  return (
    <View style={styles.root}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityRole="radiogroup"
        accessibilityLabel="Bố cục"
        testID="layout-tiles"
        style={styles.scroll}
        contentContainerStyle={styles.row}
      >
        {RULE_STYLES.map((rule) => {
          const selected = rule === value
          return (
            <Pressable
              key={rule}
              accessibilityRole="radio"
              accessibilityLabel={RULE_SPOKEN_VI[rule]}
              aria-checked={selected}
              testID={`layout-${rule}`}
              onPress={() => onChange(rule)}
              style={[styles.tile, selected && styles.tileSelected]}
            >
              <CompositionIcon rule={rule} testID={`layout-icon-${rule}`} />
              <Text style={[styles.label, selected && styles.labelSelected]}>{RULE_LABELS_VI[rule]}</Text>
            </Pressable>
          )
        })}
      </ScrollView>
      <Text testID="layout-stand" accessibilityLiveRegion="polite" style={styles.stand}>
        {RULE_STAND_VI[value]}
      </Text>
    </View>
  )
}

const ACCENT = "#ffd23f"

const styles = StyleSheet.create({
  root: { alignSelf: "stretch", alignItems: "center", gap: 8 },
  scroll: { flexGrow: 0, alignSelf: "stretch" },
  // flexGrow + justifyContent: hàng ngắn hơn bề ngang thì nằm giữa; dài hơn thì cuộn từ ô đầu tiên.
  row: { flexDirection: "row", gap: 8, flexGrow: 1, justifyContent: "center" },
  tile: {
    alignItems: "center",
    gap: 6,
    paddingTop: 9,
    paddingBottom: 7,
    paddingHorizontal: 8,
    borderRadius: 12,
    backgroundColor: "rgba(0, 0, 0, 0.6)",
    borderWidth: 1.5,
    borderColor: "rgba(255, 255, 255, 0.2)",
  },
  tileSelected: { backgroundColor: "rgba(0, 0, 0, 0.78)", borderColor: ACCENT },
  label: { color: "#eee", fontSize: 13, fontWeight: "600" },
  labelSelected: { color: ACCENT, fontWeight: "700" },
  stand: {
    maxWidth: 480,
    color: "#eee",
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
    paddingVertical: 6,
    paddingHorizontal: 10,
    backgroundColor: "rgba(0, 0, 0, 0.6)",
    borderRadius: 8,
    overflow: "hidden",
  },
})
