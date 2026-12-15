import type { ReactNode } from "react"
import { Pressable, StyleSheet, Text } from "react-native"

type Props = {
  readonly label: string
  readonly onPress: () => void
  readonly testID: string
  /** Hình nhỏ đặt trước chữ (vẽ bằng View như các biểu tượng khác trong app). */
  readonly icon?: ReactNode
  /** Nhãn đọc cho trình đọc màn hình khi chữ trên nút chưa đủ rõ; mặc định là `label`. */
  readonly spoken?: string
  readonly disabled?: boolean
}

/** Nút viên thuốc nhỏ, nền tối mờ, nổi trên ảnh / camera: các nút ở thanh trên (ảnh nền, về camera, ảnh khác). Vùng chạm vẫn đủ 44 điểm nhờ `hitSlop`. */
export function PillButton({ label, onPress, testID, icon, spoken, disabled = false }: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken ?? label}
      aria-disabled={disabled}
      disabled={disabled}
      hitSlop={7}
      testID={testID}
      onPress={onPress}
      style={[styles.pill, disabled && styles.pillDisabled]}
    >
      {icon}
      <Text style={styles.label}>{label}</Text>
    </Pressable>
  )
}

/** Cao đúng bằng nút đèn pin ở góc đối diện (cùng hàng trên cùng). */
export const PILL_HEIGHT = 30

const styles = StyleSheet.create({
  pill: {
    height: PILL_HEIGHT,
    paddingHorizontal: 12,
    borderRadius: PILL_HEIGHT / 2,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(0, 0, 0, 0.6)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.35)",
  },
  pillDisabled: { opacity: 0.5 },
  label: { color: "#eee", fontSize: 13, fontWeight: "600" },
})
