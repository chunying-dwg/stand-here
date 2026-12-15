import { StyleSheet, View } from "react-native"
import { type Orientation, type RatioChoice, ratioIconSize } from "./preview-layout"

/** Cạnh dài của hình chữ nhật nhỏ (điểm). */
const LONG_SIDE = 16

type Props = {
  readonly ratio: RatioChoice
  /** Màu nét viền: theo màu chữ của nút / mục chứa nó (đổi khi nút mở hoặc mục được chọn). */
  readonly color: string
  /** Hướng màn hình: ngang thì hình chữ nhật nằm ngang (khớp vùng ảnh sẽ hiện). Mặc định đứng. */
  readonly orientation?: Orientation
  readonly testID?: string
}

/** Hình chữ nhật nhỏ đúng tỉ lệ của lựa chọn (3:4, 9:16, 1:1, hoặc điện thoại đứng cho "Toàn màn hình"). Chỉ để trang trí: chữ bên cạnh đã nói đủ. */
export function RatioIcon({ ratio, color, orientation = "portrait", testID }: Props) {
  const { width, height } = ratioIconSize(ratio, LONG_SIDE, orientation)
  // Khung ngoài rộng cố định để chữ bên cạnh thẳng hàng dù hình chữ nhật hẹp hay rộng.
  return (
    <View aria-hidden style={styles.slot}>
      <View testID={testID} style={[styles.box, { width, height, borderColor: color }]} />
    </View>
  )
}

const styles = StyleSheet.create({
  slot: { width: LONG_SIDE, alignItems: "center" },
  box: { borderWidth: 2, borderRadius: 3 },
})
