import { Pressable, StyleSheet, Text, View } from "react-native"

export type Choice<T extends string> = {
  readonly value: T
  readonly label: string
  /** Nhãn đọc cho trình đọc màn hình khi chữ trên nút quá ngắn để hiểu ("1/2"); mặc định là `label`. */
  readonly spoken?: string
  readonly testID: string
}

type Props<T extends string> = {
  /** Tên của cả nhóm nút, cho trình đọc màn hình. */
  readonly label: string
  readonly value: T
  readonly choices: readonly Choice<T>[]
  readonly onChange: (next: T) => void
  /** Nút nhỏ hơn, cho hàng phụ. */
  readonly compact?: boolean
}

/** Một hàng nút chọn một trong nhiều (radio): kiểu khung, quy tắc bố cục. Trạng thái chọn ra thuộc tính `aria-checked` trên web. */
export function ChoiceRow<T extends string>({ label, value, choices, onChange, compact = false }: Props<T>) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.row}>
      {choices.map((choice) => {
        const selected = choice.value === value
        return (
          <Pressable
            key={choice.value}
            accessibilityRole="radio"
            accessibilityLabel={choice.spoken ?? choice.label}
            aria-checked={selected}
            testID={choice.testID}
            onPress={() => onChange(choice.value)}
            style={[styles.pill, compact && styles.pillCompact, selected && styles.pillSelected]}
          >
            <Text style={[styles.label, compact && styles.labelCompact, selected && styles.labelSelected]}>
              {choice.label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

const ACCENT = "#ffd23f"

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 8 },
  pill: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: "rgba(0, 0, 0, 0.6)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.35)",
  },
  pillCompact: { paddingVertical: 5, paddingHorizontal: 12, borderRadius: 14 },
  pillSelected: { backgroundColor: ACCENT, borderColor: ACCENT },
  label: { color: "#eee", fontSize: 14, fontWeight: "600" },
  labelCompact: { fontSize: 13 },
  labelSelected: { color: "#111" },
})
