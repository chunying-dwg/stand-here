import { StyleSheet, View } from "react-native"

const INK = "#eee"

/** Biểu tượng "ảnh": khung chữ nhật có mặt trời và ngọn đồi, vẽ bằng View (như các biểu tượng khác trong app, không thêm thư viện). Chỉ trang trí: nút đã có chữ. */
export function BackgroundIcon() {
  return (
    <View aria-hidden pointerEvents="none" style={styles.frame}>
      <View style={styles.sun} />
      <View style={styles.hill} />
    </View>
  )
}

const styles = StyleSheet.create({
  frame: {
    width: 16,
    height: 12,
    borderWidth: 1.5,
    borderColor: INK,
    borderRadius: 3,
    overflow: "hidden",
  },
  sun: {
    position: "absolute",
    top: 1,
    right: 2,
    width: 3,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: INK,
  },
  // Hình tam giác bằng viền: rộng 10, cao 6, đáy nằm sát đáy khung.
  hill: {
    position: "absolute",
    left: 1,
    bottom: -1,
    width: 0,
    height: 0,
    borderLeftWidth: 5,
    borderRightWidth: 5,
    borderBottomWidth: 6,
    borderLeftColor: "transparent",
    borderRightColor: "transparent",
    borderBottomColor: INK,
  },
})
