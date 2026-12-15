import { memo, useRef, useState } from "react"
import {
  type AccessibilityActionEvent,
  type LayoutChangeEvent,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native"
import {
  labelShown,
  offsetFromPointerPx,
  rulerContentOffsetPx,
  rulerDragZoom,
  rulerHeight,
} from "./ruler-geometry"
import { clampZoom, quantizeZoom, rulerTicks, ZOOM_ACCESSIBILITY_STEP, zoomLabel } from "./zoom"

type Props = {
  /** Zoom 0..1, đúng như prop `zoom` của CameraView. */
  readonly value: number
  readonly onChange: (next: number) => void
  /** Khoảng cách từ mép trên / mép dưới màn hình tới vùng đặt thước: màn hình tính để thước không đè lên nút đèn pin ở trên và hàng nút ở dưới. */
  readonly top: number
  readonly bottom: number
  /** Khoảng cách từ mép phải màn hình (mặc định 0: dính sát mép). Màn hình ngang có tai thỏ / vùng an toàn bên phải thì đẩy thước vào khỏi chỗ đó. */
  readonly right?: number
  /** Mã nhận diện (kiểm thử): dải `testID`, khối vạch chia `-ticks`, vạch vàng ở con trỏ `-marker`, số % `-value`, nút đặt lại `-reset`. */
  readonly testID: string
}

const ACCENT = "#ffd23f"
const LIGHT = "#eee"
const DIM = "rgba(255, 255, 255, 0.7)"
const LABEL = "rgba(255, 255, 255, 0.85)"
/** Không có nền tối nên vạch, số và vạch vàng nổi thẳng trên ảnh camera: bóng mờ giữ cho chúng đọc được cả trên cảnh sáng. */
const TICK_SHADOW = "0 0 2px rgba(0, 0, 0, 0.7)"
const TEXT_SHADOW = { textShadowColor: "rgba(0, 0, 0, 0.7)", textShadowRadius: 3, textShadowOffset: { width: 0, height: 1 } } as const

/** Bề ngang dải (không vẽ nền): vạch + nhãn số + chỗ cho số %. Dải dính sát mép phải màn hình. */
const STRIP_WIDTH = 80
/** Bề ngang dải, để màn hình biết chừa chỗ cho nó (màn hình ngang đặt nút chụp ngay bên trái dải). */
export const ZOOM_RULER_WIDTH = STRIP_WIDTH
/** Dài / dày từng loại vạch (điểm). Vạch bắt đầu ngay từ mép phải màn hình và dài ra phía trái. */
const TICK_SIZE = {
  major: { length: 18, thickness: 2 },
  mid: { length: 12, thickness: 1 },
  minor: { length: 8, thickness: 1 },
} as const
/** Vạch vàng ở con trỏ dài hơn vạch dài nhất để thấy rõ nó chỉ vạch nào. */
const MARKER = { length: 28, thickness: 3 }
/** Nhãn số cách mép phải chừng này (sau vạch dài nhất + một khe), rộng `LABEL_WIDTH`, chữ canh phải. */
const LABEL_RIGHT = TICK_SIZE.major.length + 8
const LABEL_WIDTH = 24
const LABEL_HEIGHT = 14
/** Số % nằm bên trái vạch vàng, canh giữa trong phần dải còn lại. */
const VALUE_WIDTH = STRIP_WIDTH - MARKER.length - 4
const VALUE_HEIGHT = 30

const TICKS = rulerTicks()
const MAJOR_PERCENTS = TICKS.filter((tick) => tick.kind === "major").map((tick) => tick.percent)

/**
 * Thước zoom THẲNG ĐỨNG dính sát mép phải, không nền: vạch chia nằm ngang xếp chồng, vạch vàng cố định ở giữa chỉ mức đang chọn,
 * số % vàng bên cạnh. Kéo lên xuống để trượt vạch chia (bề mặt đi theo ngón tay: kéo xuống thì zoom lại gần). Chạm số % để về 0.
 * Số % là "% mức zoom tối đa của máy", không phải bội số (xem zoom.ts). Hai ngón chụm trên khung ảnh cũng đổi cùng giá trị.
 */
export function ZoomRuler({ value, onChange, top, bottom, right = 0, testID }: Props) {
  const [available, setAvailable] = useState(0)
  const height = rulerHeight(available)
  const zoom = clampZoom(value)
  const label = zoomLabel(zoom)
  const center = height / 2

  // PanResponder chỉ dựng một lần; luôn đọc giá trị mới nhất qua ref.
  const latest = useRef({ onChange, zoom, start: 0 })
  latest.current.onChange = onChange
  latest.current.zoom = zoom
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      // Kéo bắt đầu trên số % (đang là nút bấm) vẫn là kéo thước.
      onMoveShouldSetPanResponder: () => true,
      // Đang kéo thì không nhường cho thành phần cha (khung xem trước đang chờ chụm hai ngón).
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        latest.current.start = latest.current.zoom
      },
      onPanResponderMove: (_event, gesture) =>
        latest.current.onChange(rulerDragZoom(latest.current.start, gesture.dy)),
    })
  ).current

  function handleLayout(event: LayoutChangeEvent) {
    setAvailable(event.nativeEvent.layout.height)
  }

  function handleAccessibilityAction(event: AccessibilityActionEvent) {
    const direction =
      event.nativeEvent.actionName === "increment"
        ? 1
        : event.nativeEvent.actionName === "decrement"
          ? -1
          : 0
    if (direction !== 0) onChange(quantizeZoom(zoom + direction * ZOOM_ACCESSIBILITY_STEP))
  }

  return (
    <View pointerEvents="box-none" onLayout={handleLayout} style={[styles.frame, { top, bottom, right }]}>
      <View
        {...pan.panHandlers}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Zoom"
        accessibilityValue={{ text: label }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={handleAccessibilityAction}
        testID={testID}
        style={[styles.strip, { height }]}
      >
        <View
          pointerEvents="none"
          testID={`${testID}-ticks`}
          style={[styles.rail, { transform: [{ translateY: rulerContentOffsetPx(zoom) }] }]}
        >
          <RulerTicks center={center} />
        </View>
        {MAJOR_PERCENTS.filter((percent) => labelShown(percent, zoom, height)).map((percent) => (
          <Text
            key={percent}
            pointerEvents="none"
            style={[
              styles.number,
              { top: center + offsetFromPointerPx(percent, zoom) - LABEL_HEIGHT / 2 },
            ]}
          >
            {percent}
          </Text>
        ))}
        <View
          pointerEvents="none"
          testID={`${testID}-marker`}
          style={[styles.marker, { top: center - MARKER.thickness / 2 }]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Đặt lại zoom"
          accessibilityHint="Về mức zoom nhỏ nhất"
          testID={`${testID}-reset`}
          onPress={() => onChange(0)}
          style={[styles.valueBox, { top: center - VALUE_HEIGHT / 2 }]}
        >
          <Text style={styles.valueText} testID={`${testID}-value`}>
            {label}
          </Text>
        </Pressable>
      </View>
    </View>
  )
}

/** Các vạch chia ở vị trí cố định trên khối trượt (khi zoom = 0, vạch 0% nằm ngay con trỏ, các vạch sau xếp lên trên); không phụ thuộc mức zoom nên không dựng lại khi kéo. */
const RulerTicks = memo(function RulerTicks({ center }: { readonly center: number }) {
  return (
    <>
      {TICKS.map((tick) => {
        const { length, thickness } = TICK_SIZE[tick.kind]
        return (
          <View
            key={tick.percent}
            pointerEvents="none"
            style={{
              position: "absolute",
              right: 0,
              top: center + offsetFromPointerPx(tick.percent, 0) - thickness / 2,
              width: length,
              height: thickness,
              borderRadius: 1,
              backgroundColor: tick.kind === "minor" ? DIM : LIGHT,
              boxShadow: TICK_SHADOW,
            }}
          />
        )
      })}
    </>
  )
})

const styles = StyleSheet.create({
  // Khung dính mép phải trong khoảng `top`..`bottom` do màn hình tính (đáy là ngay trên khối nút dưới); thước nằm SÁT ĐÁY khoảng đó, không canh giữa:
  // canh giữa làm thước lơ lửng ở nửa trên màn hình khi khoảng trống rộng ra.
  frame: { position: "absolute", right: 0, alignItems: "flex-end", justifyContent: "flex-end" },
  // Dải dính sát mép phải, KHÔNG có nền (vẫn nhận chạm trên cả bề mặt); phần vạch chia trượt ra ngoài dải bị cắt.
  strip: { width: STRIP_WIDTH, overflow: "hidden" },
  // Khối vạch chia phủ cả dải; trượt theo mức zoom.
  rail: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 },
  number: {
    position: "absolute",
    right: LABEL_RIGHT,
    width: LABEL_WIDTH,
    height: LABEL_HEIGHT,
    color: LABEL,
    fontSize: 11,
    fontWeight: "600",
    textAlign: "right",
    ...TEXT_SHADOW,
  },
  marker: {
    position: "absolute",
    right: 0,
    width: MARKER.length,
    height: MARKER.thickness,
    borderRadius: 2,
    backgroundColor: ACCENT,
    boxShadow: TICK_SHADOW,
  },
  valueBox: {
    position: "absolute",
    left: 0,
    width: VALUE_WIDTH,
    height: VALUE_HEIGHT,
    alignItems: "center",
    justifyContent: "center",
  },
  valueText: { color: ACCENT, fontSize: 17, fontWeight: "700", ...TEXT_SHADOW },
})
