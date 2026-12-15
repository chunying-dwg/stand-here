import { useEffect, useRef } from "react"
import { Animated, StyleSheet } from "react-native"
import type { Rect } from "../engine"
import { boxLook } from "./box-look"
import type { PersonFit } from "./person-fit"

const GLIDE_MS = 450
const pct = (value: Animated.Value) => value.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] })

type Props = {
  /** Khung (0..1 theo vùng nhìn thấy). Đổi thì khung trượt mượt sang chỗ mới (phân tích chỉ ~2 lần/giây); lần đầu hiện luôn tại chỗ. */
  readonly rect: Rect
  /** Người được chụp đã nằm trọn trong khung chưa: chưa trọn thì khung đổi sang cam nét đứt. Mặc định "unknown" (vàng nét liền). */
  readonly fit?: PersonFit
  readonly testID: string
}

/** Khung gợi ý chỗ đứng: nét vàng liền, bo góc, không tô nền và không chữ (cam nét đứt khi người chưa nằm trọn trong khung). Không nhận chạm. */
export function GlidingBox({ rect, fit = "unknown", testID }: Props) {
  const box = useRef({
    x: new Animated.Value(rect.x),
    y: new Animated.Value(rect.y),
    w: new Animated.Value(rect.w),
    h: new Animated.Value(rect.h),
  }).current

  useEffect(() => {
    const to = (value: Animated.Value, toValue: number) =>
      Animated.timing(value, { toValue, duration: GLIDE_MS, useNativeDriver: false })
    Animated.parallel([to(box.x, rect.x), to(box.y, rect.y), to(box.w, rect.w), to(box.h, rect.h)]).start()
  }, [rect, box])

  const look = boxLook(fit)
  return (
    <Animated.View
      testID={testID}
      pointerEvents="none"
      accessible={look.label !== null}
      {...(look.label === null ? {} : { accessibilityLabel: look.label })}
      style={[
        styles.box,
        { left: pct(box.x), top: pct(box.y), width: pct(box.w), height: pct(box.h) },
        { borderColor: look.color, borderStyle: look.dashed ? "dashed" : "solid" },
      ]}
    />
  )
}

const styles = StyleSheet.create({
  box: { position: "absolute", borderWidth: 4, borderRadius: 16 },
})
