import { StyleSheet, View } from "react-native"
import type { ArcShape } from "./composition-icon-geometry"

type Props = {
  readonly arc: ArcShape
  /** Bề dày nét (điểm ảnh). */
  readonly thickness: number
  readonly color: string
}

/**
 * Một cung một phần tư đường tròn (xem `ArcShape`): khối vuông bo tròn chỉ tô cạnh viền trên rồi xoay. Hệ điều hành tự vẽ đường tròn nên cung mượt,
 * và hai cung nối tiếp gặp nhau đúng tại điểm tiếp xúc, không có khe hay góc cạnh như chuỗi đoạn thẳng. Khi ảnh không có tỉ lệ vàng thì kéo giãn theo chiều ngang
 * bằng một khối bọc ngoài (lồng hai lớp để thứ tự "xoay trước, giãn sau" không phụ thuộc cách nền tảng ghép phép biến đổi).
 */
export function ArcStroke({ arc, thickness, color }: Props) {
  // Đường tâm của nét có bán kính `arc.radius`, nên mép ngoài là radius + nửa bề dày.
  const outer = arc.radius + thickness / 2
  const circle = (
    <View
      pointerEvents="none"
      style={[
        styles.arc,
        {
          width: 2 * outer,
          height: 2 * outer,
          borderRadius: outer,
          borderWidth: thickness,
          borderTopColor: color,
          transform: [{ rotate: `${arc.rotateDeg}deg` }],
        },
      ]}
    />
  )
  return (
    <View
      pointerEvents="none"
      style={[styles.frame, { left: arc.cx - outer, top: arc.cy - outer, width: 2 * outer, height: 2 * outer }, arc.stretch !== 1 && { transform: [{ scaleX: arc.stretch }] }]}
    >
      {circle}
    </View>
  )
}

const styles = StyleSheet.create({
  frame: { position: "absolute" },
  arc: {
    position: "absolute",
    left: 0,
    top: 0,
    borderRightColor: "transparent",
    borderBottomColor: "transparent",
    borderLeftColor: "transparent",
  },
})
