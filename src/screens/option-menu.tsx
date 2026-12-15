import type { ReactNode } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"

export type MenuOption<T extends string> = {
  readonly value: T
  readonly label: string
  /** Nhãn đọc cho trình đọc màn hình khi chữ hiển thị quá ngắn để hiểu; mặc định là `label`. */
  readonly spoken?: string
  readonly testID: string
  /** Biểu tượng trước chữ; nhận màu chữ hiện tại (đổi khi mục được chọn). */
  readonly icon?: (color: string) => ReactNode
}

type Props<T extends string> = {
  /** Tên của menu, cho trình đọc màn hình ("Tỷ lệ khung hình"). */
  readonly label: string
  /** Chữ trên nút khi đóng, đã gồm giá trị đang chọn ("Bố cục 1/3"). */
  readonly summary: string
  /** Biểu tượng trước chữ trên nút (thường là biểu tượng của giá trị đang chọn). */
  readonly summaryIcon?: (color: string) => ReactNode
  readonly value: T
  readonly options: readonly MenuOption<T>[]
  readonly open: boolean
  readonly onToggle: () => void
  readonly onSelect: (next: T) => void
  /** Mã nhận diện của nút mở menu (kiểm thử). */
  readonly testID: string
}

const INK = "#111"
const LIGHT = "#eee"

/**
 * Một nút bấm mở danh sách chọn một trong nhiều: nút luôn hiện giá trị đang chọn, danh sách nổi ngay dưới nút (không đẩy bố cục).
 * Trạng thái mở/đóng do bên ngoài giữ. Chọn xong, bên ngoài tự đóng.
 */
export function OptionMenu<T extends string>({
  label,
  summary,
  summaryIcon,
  value,
  options,
  open,
  onToggle,
  onSelect,
  testID,
}: Props<T>) {
  const pillColor = open ? INK : LIGHT
  return (
    <View style={styles.wrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={open ? "Đang mở danh sách" : "Mở danh sách lựa chọn"}
        aria-expanded={open}
        testID={testID}
        onPress={onToggle}
        style={[styles.pill, open && styles.pillOpen]}
      >
        {summaryIcon?.(pillColor)}
        <Text style={[styles.pillText, open && styles.pillTextOpen]}>
          {summary} {open ? "▴" : "▾"}
        </Text>
      </Pressable>
      {open && (
        // Khung nổi rộng hơn nút hai bên để danh sách canh giữa theo nút; vùng trống của khung không nhận chạm.
        <View pointerEvents="box-none" style={styles.floating}>
          <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.list}>
            {options.map((option) => {
              const selected = option.value === value
              const color = selected ? INK : LIGHT
              return (
                <Pressable
                  key={option.value}
                  accessibilityRole="radio"
                  accessibilityLabel={option.spoken ?? option.label}
                  aria-checked={selected}
                  testID={option.testID}
                  onPress={() => onSelect(option.value)}
                  style={[styles.item, selected && styles.itemSelected]}
                >
                  {option.icon?.(color)}
                  <Text style={[styles.itemText, selected && styles.itemTextSelected]}>{option.label}</Text>
                </Pressable>
              )
            })}
          </View>
        </View>
      )}
    </View>
  )
}

const ACCENT = "#ffd23f"
const GAP = 6

const styles = StyleSheet.create({
  wrap: { alignItems: "center" },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 7,
    paddingHorizontal: 13,
    borderRadius: 16,
    backgroundColor: "rgba(0, 0, 0, 0.6)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.35)",
  },
  pillOpen: { backgroundColor: ACCENT, borderColor: ACCENT },
  pillText: { color: LIGHT, fontSize: 14, fontWeight: "600" },
  pillTextOpen: { color: INK },
  floating: { position: "absolute", left: -100, right: -100, top: "100%", marginTop: GAP, alignItems: "center" },
  list: {
    minWidth: 170,
    borderRadius: 12,
    backgroundColor: "rgba(0, 0, 0, 0.82)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.35)",
    overflow: "hidden",
  },
  item: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 11, paddingHorizontal: 14 },
  itemSelected: { backgroundColor: ACCENT },
  itemText: { color: LIGHT, fontSize: 14, fontWeight: "500" },
  itemTextSelected: { color: INK, fontWeight: "700" },
})
