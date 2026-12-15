import { useState } from "react"
import { Image, StyleSheet, Text, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { backgroundArea, fitInside } from "../background/background-layout"
import { backgroundNotes, tipNotes } from "../background/background-notes"
import { type BackgroundSource, useBackgroundAnalysis } from "../background/use-background-analysis"
import type { DepthEstimator } from "../depth/depth-estimator"
import type { RuleStyle, ShotStyle } from "../engine"
import type { Segmenter } from "../segment/segment-estimator"
import { CompositionPicker } from "./composition-picker"
import { GlidingBox } from "./gliding-box"
import { GridOverlay } from "./grid-overlay"
import { PILL_HEIGHT, PillButton } from "./pill-button"
import { gridFor } from "./rule-grid"
import { SceneGuideOverlay } from "./scene-guide-overlay"
import { ShotPicker } from "./shot-picker"

/** Khoảng chừa dưới khối nút, cộng với vùng an toàn của màn hình (cùng giá trị với chế độ camera). */
const BOTTOM_EXTRA_PADDING = 20
const SIDE_PADDING = 16
/** Thanh nút trên cùng cách đỉnh (sau vùng tai thỏ) 8 và cao `PILL_HEIGHT`; ảnh bắt đầu dưới nó một khe 10. */
const TOP_BAR_OFFSET = 8
const TOP_RESERVE = TOP_BAR_OFFSET + PILL_HEIGHT + 10
/** Khe giữa đáy ảnh và đỉnh khối nút dưới. */
const CONTROLS_GAP = 12

type Props = {
  readonly source: BackgroundSource
  readonly shot: ShotStyle
  readonly onShotChange: (next: ShotStyle) => void
  readonly rule: RuleStyle
  readonly onRuleChange: (next: RuleStyle) => void
  readonly depth: DepthEstimator
  readonly segmenter: Segmenter
  /** Kích thước màn hình (điểm). */
  readonly size: { readonly w: number; readonly h: number }
  /** Bộ chọn ảnh đang mở: khóa nút "Ảnh khác" để không mở chồng. */
  readonly picking: boolean
  readonly onPickAnother: () => void
  readonly onClose: () => void
}

/**
 * Chế độ ảnh nền: người dùng tải một ảnh từ thư viện, chọn bố cục / kiểu khung, app vẽ khung chữ nhật chỗ đứng lên ảnh đó.
 * Ảnh được xếp TRỌN trong khoảng giữa thanh trên và khối nút dưới (không bị nút che chỗ chân người đứng) và không bị cắt theo tỉ lệ khung hình của camera.
 * Phân tích một lần trên ảnh tĩnh (xem background/use-background-analysis.ts); đổi bố cục hay kiểu khung thì tính lại ngay.
 */
export function BackgroundView({
  source,
  shot,
  onShotChange,
  rule,
  onRuleChange,
  depth,
  segmenter,
  size,
  picking,
  onPickAnother,
  onClose,
}: Props) {
  const insets = useSafeAreaInsets()
  const state = useBackgroundAnalysis(source, { shot, rule, depth, segmenter })
  // Cao của khối nút dưới (đo thật): ảnh chừa đúng chỗ đó, mở rộng hay thu hẹp hàng nút (xoay màn hình) thì ảnh theo.
  const [controlsHeight, setControlsHeight] = useState(0)
  const bottomPadding = insets.bottom + BOTTOM_EXTRA_PADDING
  const area = backgroundArea(
    size,
    insets,
    TOP_RESERVE,
    controlsHeight + bottomPadding + CONTROLS_GAP
  )
  const stage = state.aspect === null ? null : fitInside(area, state.aspect)
  const notes = [...backgroundNotes(state), ...tipNotes(state.tips)]

  return (
    <>
      {stage !== null && stage.width > 0 && stage.height > 0 && (
        <View testID="background-region" style={[styles.stage, stage]}>
          <Image
            testID="background-image"
            accessibilityLabel="Ảnh nền đã chọn"
            source={{ uri: source.uri }}
            resizeMode="stretch"
            style={StyleSheet.absoluteFill}
          />
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <GridOverlay grid={gridFor(rule)} />
            <SceneGuideOverlay guide={state.guide} />
            {state.rect !== null && <GlidingBox rect={state.rect} testID="target" />}
          </View>
        </View>
      )}

      <View
        pointerEvents="box-none"
        style={[
          styles.topBar,
          { top: insets.top + TOP_BAR_OFFSET, left: 12 + insets.left, right: 12 + insets.right },
        ]}
      >
        <PillButton label="Về camera" onPress={onClose} testID="background-close" />
        <PillButton
          label="Ảnh khác"
          onPress={onPickAnother}
          disabled={picking}
          testID="background-change"
        />
      </View>

      <View
        pointerEvents="box-none"
        style={[
          styles.bottom,
          {
            paddingBottom: bottomPadding,
            paddingLeft: SIDE_PADDING + insets.left,
            paddingRight: SIDE_PADDING + insets.right,
          },
        ]}
      >
        <View style={styles.notes} accessibilityLiveRegion="polite" pointerEvents="none">
          {notes.map((note) => (
            <Text
              key={note.testID}
              testID={note.testID}
              style={note.kind === "info" ? styles.line : styles.error}
            >
              {note.text}
            </Text>
          ))}
        </View>
        <View
          testID="controls"
          style={styles.controls}
          onLayout={(event) => setControlsHeight(event.nativeEvent.layout.height)}
        >
          {/* Hàng bố cục luôn mở (chọn bố cục là việc chính của chế độ này; chế độ camera thì gập sau nút bên trái nút chụp). */}
          <CompositionPicker value={rule} onChange={onRuleChange} />
          <ShotPicker value={shot} onChange={onShotChange} />
        </View>
      </View>
    </>
  )
}

const ACCENT = "#ffd23f"
const PILL = "rgba(0, 0, 0, 0.6)"

const styles = StyleSheet.create({
  stage: { position: "absolute", backgroundColor: "#000", overflow: "hidden" },
  topBar: { position: "absolute", flexDirection: "row", justifyContent: "space-between" },
  bottom: { position: "absolute", left: 0, right: 0, bottom: 0, alignItems: "center", gap: 14 },
  notes: { width: "100%", maxWidth: 480, gap: 8 },
  controls: { alignSelf: "stretch", alignItems: "center", gap: 10 },
  line: {
    color: "#eee",
    fontSize: 15,
    padding: 10,
    backgroundColor: PILL,
    borderLeftWidth: 3,
    borderLeftColor: ACCENT,
    borderRadius: 4,
    overflow: "hidden",
  },
  error: {
    color: "#f88",
    fontSize: 13,
    padding: 10,
    backgroundColor: PILL,
    borderRadius: 4,
    overflow: "hidden",
  },
})
