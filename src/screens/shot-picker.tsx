import { SHOT_LABELS_VI, SHOT_STYLES, type ShotStyle } from "../engine"
import { ChoiceRow } from "./choice-row"

type Props = {
  readonly value: ShotStyle
  readonly onChange: (next: ShotStyle) => void
}

const CHOICES = SHOT_STYLES.map((style) => ({
  value: style,
  label: SHOT_LABELS_VI[style],
  testID: `shot-${style}`,
}))

/**
 * Chọn kiểu khung hình: toàn thân (đứng xa), nửa người (đứng gần máy, khung chạm mép dưới ảnh khi biết góc máy), chân dung (đứng gần, từ ngực lên).
 * Đổi kiểu thì dáng và cỡ khung gợi ý đổi theo.
 */
export function ShotPicker({ value, onChange }: Props) {
  return <ChoiceRow label="Kiểu khung hình" value={value} choices={CHOICES} onChange={onChange} />
}
