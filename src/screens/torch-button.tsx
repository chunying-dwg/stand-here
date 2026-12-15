import { Pressable, StyleSheet, View } from "react-native"

type Props = {
  readonly on: boolean
  readonly onToggle: () => void
  /** Mã nhận diện của nút (kiểm thử); các tia sáng là `${testID}-rays`, chỉ có khi đèn bật. */
  readonly testID: string
}

const ACCENT = "#ffd23f"
const INK = "#111"
const LIGHT = "#eee"
const BRIGHT = "#fff"

/** Cạnh nút tròn nhìn thấy (điểm). Vùng chạm vẫn đủ 44: `HIT_SLOP` bù phần thiếu. */
const BUTTON = 30
const HIT_SLOP = 7

/**
 * Bật tắt đèn pin (sáng liên tục), không phải đèn flash: flash sẽ nháy ở MỖI lần vòng phân tích chụp ảnh tĩnh (vài lần mỗi giây).
 * Hình đèn pin đứng, thon (đầu loe nhẹ có vạch sáng ở mặt kính) vẽ bằng View như các biểu tượng khác trong app, không thêm thư viện.
 * Trạng thái không chỉ dựa vào màu: bật thì nền vàng và có các tia sáng phía trên, tắt thì nền tối và không có tia.
 * Trình đọc màn hình nhận `aria-checked`.
 */
export function TorchButton({ on, onToggle, testID }: Props) {
  const ink = on ? INK : LIGHT
  const lens = on ? INK : BRIGHT
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel="Đèn pin"
      aria-checked={on}
      hitSlop={HIT_SLOP}
      testID={testID}
      onPress={onToggle}
      style={[styles.button, on && styles.buttonOn]}
    >
      <View aria-hidden pointerEvents="none" style={styles.icon}>
        {on && (
          <View testID={`${testID}-rays`} style={styles.rays}>
            <View style={[styles.ray, { backgroundColor: ink, left: 0, top: 2, height: 4, transform: [{ rotate: "-60deg" }] }]} />
            <View style={[styles.ray, { backgroundColor: ink, left: 9, top: 0 }]} />
            <View style={[styles.ray, { backgroundColor: ink, left: 17, top: 2, height: 4, transform: [{ rotate: "60deg" }] }]} />
          </View>
        )}
        {/* Vạch sáng ở mặt kính, rộng nhất. */}
        <View style={[styles.lens, { backgroundColor: lens }]} />
        {/* Đầu đèn loe nhẹ: hình thang rộng ở trên (viền trên dày, hai viền bên trong suốt), thu về bằng bề ngang thân. */}
        <View style={[styles.head, { borderTopColor: ink }]} />
        <View style={[styles.body, { backgroundColor: ink }]} />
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
  buttonOn: { backgroundColor: ACCENT, borderColor: ACCENT },
  // Vùng vẽ 10×17 canh giữa nút (đèn tắt cũng nằm đúng giữa); các tia sáng tràn lên phía trên vùng này. Hai tia bên toả ra hai
  // bên đầu đèn (ngoài bề ngang mặt kính nên không chạm vạch sáng), và cả ba còn trong vòng tròn nút.
  icon: { width: 10, height: 17 },
  rays: { position: "absolute", left: -5, top: -4, width: 20, height: 5 },
  ray: { position: "absolute", width: 2, height: 3, borderRadius: 1 },
  lens: { position: "absolute", left: 0, top: 0, width: 10, height: 2, borderRadius: 1 },
  // Khung 10×4 (RN tính cả viền): viền trên cao 4 nên không còn phần ruột; hai viền bên 1 điểm tạo cạnh xiên nhẹ (10 → 8).
  head: {
    position: "absolute",
    top: 3,
    left: 0,
    width: 10,
    height: 4,
    borderTopWidth: 4,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderLeftColor: "transparent",
    borderRightColor: "transparent",
  },
  // Thân rộng bằng đáy đầu đèn (8 điểm), đáy bo tròn.
  body: { position: "absolute", top: 7, left: 1, width: 8, height: 10, borderBottomLeftRadius: 4, borderBottomRightRadius: 4 },
})
