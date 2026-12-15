import { useState } from "react"
import { StyleSheet, View } from "react-native"
import { type Grid, placeSegment } from "./rule-grid"

const pct = (fraction: number) => `${fraction * 100}%` as const

type Props = {
  /** Các đường của quy tắc bố cục đang chọn (xem `gridFor`). */
  readonly grid: Grid
}

/**
 * Lưới bố cục phủ vùng khung ảnh: mỗi vị trí trong `grid.lines` vẽ một đường dọc và một đường ngang, `grid.verticals` chỉ vẽ đường dọc,
 * `grid.segments` vẽ các đường xiên (đường chéo, cạnh tam giác). Đường xiên cần biết cỡ khung nên đo bằng onLayout.
 * Chỉ để nhìn, không nhận chạm. Đặt trong vùng khung ảnh nên đường chia theo phần ảnh thật sự thấy và thật sự được lưu.
 */
export function GridOverlay({ grid }: Props) {
  const [size, setSize] = useState({ width: 0, height: 0 })
  return (
    <View
      pointerEvents="none"
      style={styles.root}
      testID="grid"
      onLayout={(event) => setSize(event.nativeEvent.layout)}
    >
      {grid.lines.map((at, index) => (
        <View key={`v${at}`} testID={`grid-v${index + 1}`} style={[styles.vertical, { left: pct(at) }]} />
      ))}
      {grid.lines.map((at, index) => (
        <View key={`h${at}`} testID={`grid-h${index + 1}`} style={[styles.horizontal, { top: pct(at) }]} />
      ))}
      {grid.verticals.map((at, index) => (
        <View key={`a${at}`} testID={`grid-axis${index + 1}`} style={[styles.vertical, { left: pct(at) }]} />
      ))}
      {size.width > 0 &&
        size.height > 0 &&
        grid.segments.map((segment, index) => {
          const placed = placeSegment(segment, size.width, size.height)
          return (
            <View
              // biome-ignore lint/suspicious/noArrayIndexKey: danh sách cố định theo quy tắc, không đổi thứ tự
              key={`s${index}`}
              testID={`grid-seg${index + 1}`}
              style={[
                styles.segment,
                {
                  left: placed.cx - placed.length / 2,
                  top: placed.cy - THICKNESS / 2,
                  width: placed.length,
                  transform: [{ rotate: `${placed.angleDeg}deg` }],
                },
              ]}
            />
          )
        })}
    </View>
  )
}

const LINE = "rgba(255, 255, 255, 0.5)"
const THICKNESS = StyleSheet.hairlineWidth * 2

const styles = StyleSheet.create({
  root: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0, overflow: "hidden" },
  vertical: { position: "absolute", top: 0, bottom: 0, width: THICKNESS, backgroundColor: LINE },
  horizontal: { position: "absolute", left: 0, right: 0, height: THICKNESS, backgroundColor: LINE },
  segment: { position: "absolute", height: THICKNESS, backgroundColor: LINE },
})
