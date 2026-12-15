import { Pressable, StyleSheet, View } from "react-native"

type Props = {
  /** Hàng chọn bố cục đang mở. */
  readonly open: boolean
  readonly onToggle: () => void
  /** Mã nhận diện của nút (kiểm thử); các vạch lưới bên trong là `${testID}-lines`. */
  readonly testID: string
}

const ACCENT = "#ffd23f"
const INK = "#111"
const LIGHT = "#eee"

/** Cạnh nút tròn (điểm): bằng cỡ nút chạm thông thường. */
export const LAYOUT_TOGGLE_SIZE = 44
const BUTTON = LAYOUT_TOGGLE_SIZE
/** Hình lưới ba phần (như lưới trên màn hình camera): khung vuông bo góc, hai vạch dọc và hai vạch ngang chia ba. */
const GLYPH = 22
const FRAME = 1.5
const LINE = 1.5
/** Vạch nằm ở 1/3 và 2/3 phần ruột (ruột = khung trừ hai lớp viền). */
const INNER = GLYPH - 2 * FRAME
const THIRDS = [INNER / 3 - LINE / 2, (2 * INNER) / 3 - LINE / 2] as const

/**
 * Nút mở / đóng hàng chọn bố cục, đặt ở giữa phần ba bên trái của hàng nút chụp (vị trí do màn hình tính, xem `third-position.ts`). Mới vào app hàng bố cục đang đóng và bố cục để tự do ("Tự động": engine tự chọn đường);
 * bấm nút này để mở hàng chọn. Trạng thái không chỉ dựa vào màu: mở thì nền vàng, trình đọc màn hình nhận `aria-expanded`.
 */
export function LayoutToggle({ open, onToggle, testID }: Props) {
  const ink = open ? INK : LIGHT
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Bố cục"
      accessibilityHint={open ? "Đóng hàng chọn bố cục" : "Mở hàng chọn bố cục"}
      aria-expanded={open}
      testID={testID}
      onPress={onToggle}
      style={[styles.button, open && styles.buttonOpen]}
    >
      <View
        aria-hidden
        pointerEvents="none"
        testID={`${testID}-lines`}
        style={[styles.glyph, { borderColor: ink }]}
      >
        {THIRDS.map((offset) => (
          <View
            key={`v${offset}`}
            style={[styles.vertical, { left: offset, backgroundColor: ink }]}
          />
        ))}
        {THIRDS.map((offset) => (
          <View
            key={`h${offset}`}
            style={[styles.horizontal, { top: offset, backgroundColor: ink }]}
          />
        ))}
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  button: {
    width: BUTTON,
    height: BUTTON,
    borderRadius: BUTTON / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0, 0, 0, 0.6)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.35)",
  },
  buttonOpen: { backgroundColor: ACCENT, borderColor: ACCENT },
  glyph: { width: GLYPH, height: GLYPH, borderWidth: FRAME, borderRadius: 4 },
  vertical: { position: "absolute", top: 0, bottom: 0, width: LINE },
  horizontal: { position: "absolute", left: 0, right: 0, height: LINE },
})
