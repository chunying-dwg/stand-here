import { useState } from "react"
import { StyleSheet, View } from "react-native"
import type { SceneGuide } from "../engine"
import { ArcStroke } from "./arc-stroke"
import type { Segment } from "./composition-icon-geometry"
import { guideShapes } from "./scene-guide-geometry"

type Props = {
  /** Chỉ dẫn engine tìm thấy trong cảnh (`Suggestion.guide`); null thì không vẽ gì. */
  readonly guide: SceneGuide | null
}

const bar = (segment: Segment, thickness: number) => ({
  left: segment.cx - segment.length / 2,
  top: segment.cy - thickness / 2,
  width: segment.length,
  transform: [{ rotate: `${segment.angleDeg}deg` }],
})

/**
 * Vẽ thứ mà bố cục dựa vào cảnh đã tìm thấy: các đường dẫn, các đường chụm về điểm tụ, tâm tỏa, cột, trục đối xứng, ô cửa, hoặc xoắn ốc vàng theo hướng engine chọn.
 * Màu lam nhạt để khác với lưới trắng và khung vàng của người. Chỉ để nhìn, không nhận chạm. Cần biết cỡ vùng vẽ nên đo bằng onLayout, như `GridOverlay`.
 */
export function SceneGuideOverlay({ guide }: Props) {
  const [size, setSize] = useState({ width: 0, height: 0 })
  const shapes = guideShapes(guide, size.width, size.height)
  return (
    <View
      pointerEvents="none"
      style={styles.root}
      testID="scene-guide"
      onLayout={(event) => setSize(event.nativeEvent.layout)}
    >
      {shapes.strokes.map((segment, index) => (
        <View
          // biome-ignore lint/suspicious/noArrayIndexKey: danh sách tính lại cả khi chỉ dẫn đổi, thứ tự theo chỉ dẫn
          key={`s${index}`}
          style={[styles.stroke, bar(segment, THICKNESS)]}
        />
      ))}
      {shapes.arcs.map((arc, index) => (
        <ArcStroke
          // biome-ignore lint/suspicious/noArrayIndexKey: như trên
          key={`a${index}`}
          arc={arc}
          thickness={THICKNESS}
          color={GUIDE}
        />
      ))}
      {shapes.dashes.map((segment, index) => (
        <View
          // biome-ignore lint/suspicious/noArrayIndexKey: như trên
          key={`d${index}`}
          style={[styles.stroke, bar(segment, THICKNESS)]}
        />
      ))}
      {shapes.boxes.map((box, index) => (
        <View
          // biome-ignore lint/suspicious/noArrayIndexKey: như trên
          key={`b${index}`}
          style={[styles.box, { left: box.x, top: box.y, width: box.w, height: box.h }]}
        />
      ))}
      {shapes.markers.map((point, index) => (
        <View
          // biome-ignore lint/suspicious/noArrayIndexKey: như trên
          key={`m${index}`}
          style={[styles.marker, { left: point.x - MARKER / 2, top: point.y - MARKER / 2 }]}
        />
      ))}
    </View>
  )
}

const GUIDE = "rgba(110, 220, 255, 0.85)"
const THICKNESS = 2
const MARKER = 16

const styles = StyleSheet.create({
  root: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0, overflow: "hidden" },
  stroke: { position: "absolute", height: THICKNESS, backgroundColor: GUIDE },
  box: { position: "absolute", borderWidth: THICKNESS, borderColor: GUIDE, borderRadius: 4 },
  marker: {
    position: "absolute",
    width: MARKER,
    height: MARKER,
    borderRadius: MARKER / 2,
    borderWidth: THICKNESS,
    borderColor: GUIDE,
  },
})
