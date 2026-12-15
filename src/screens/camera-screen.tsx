import { CameraView } from "expo-camera"
import { useRef, useState } from "react"
import {
  Animated,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { pickBackground } from "../background/pick-background"
import type { BackgroundSource } from "../background/use-background-analysis"
import {
  DEFAULT_RULE,
  DEFAULT_SHOT,
  DEFAULT_VFOV_DEG,
  type RuleStyle,
  sceneMessage,
  type ShotStyle,
} from "../engine"
import { BackgroundIcon } from "./background-icon"
import { BackgroundView } from "./background-view"
import { GlidingBox } from "./gliding-box"
import { GridOverlay } from "./grid-overlay"
import { CompositionPicker } from "./composition-picker"
import { LAYOUT_TOGGLE_SIZE, LayoutToggle } from "./layout-toggle"
import { type MenuOption, OptionMenu } from "./option-menu"
import { PillButton } from "./pill-button"
import { gridFor } from "./rule-grid"
import { SceneGuideOverlay } from "./scene-guide-overlay"
import {
  CAMERA_ASPECT,
  DEFAULT_RATIO,
  type Orientation,
  previewLayout,
  RATIO_CHOICES,
  type RatioChoice,
  ratioLabelVi,
  ratioShortVi,
} from "./preview-layout"
import { RatioIcon } from "./ratio-icon"
import { ShotPicker } from "./shot-picker"
import { TorchButton } from "./torch-button"
import { useCameraPose } from "./use-camera-pose"
import { useDepthEstimator } from "../depth/depth-estimator"
import { useSegmenter } from "../segment/segment-estimator"
import { usePersonDetector } from "../detector/person-detector"
import { usePhotoCapture } from "./use-photo-capture"
import { useSuggestionLoop } from "./use-suggestion-loop"
import { useAppActive } from "./use-app-active"
import { useZoom } from "./use-zoom"
import { PinchTracker } from "./zoom"
import { ZOOM_RULER_WIDTH, ZoomRuler } from "./zoom-ruler"
import { rulerBottomOffset } from "./ruler-anchor"
import { leftThirdOffset } from "./third-position"

const FLASH_MS = 220
/** Đệm hai bên của khối nút dưới và cạnh nút chụp (điểm): dùng cả để tính chỗ đặt nút mở bố cục. */
const BOTTOM_SIDE_PADDING = 16
const SHUTTER_SIZE = 76
/** Thước zoom bắt đầu cách đỉnh (sau vùng tai thỏ) chừng này: dưới nút đèn pin (cao 30, cách đỉnh 8) và chừa một khe. */
const RULER_TOP_GAP = 56
/** Khe giữa đáy thước zoom và đỉnh khối nút dưới. */
const RULER_BOTTOM_GAP = 12
// Khoảng chừa dưới khối nút, cộng với vùng an toàn của màn hình.
const BOTTOM_EXTRA_PADDING = 20
/** Màn hình ngang: khe giữa nút chụp (đặt giữa mép phải) và dải thước zoom ở sát mép phải. */
const SHUTTER_SIDE_GAP = 12
type Size = { readonly w: number; readonly h: number }

/** Danh sách tỉ lệ: màn hình ngang thì tên và hình lật theo (3:4 → 4:3, 9:16 → 16:9) cho khớp vùng ảnh sẽ hiện. */
function ratioOptions(orientation: Orientation): readonly MenuOption<RatioChoice>[] {
  return RATIO_CHOICES.map((value) => ({
    value,
    label: ratioLabelVi(value, orientation),
    testID: `ratio-${value}`,
    icon: (color: string) => (
      <RatioIcon
        ratio={value}
        color={color}
        orientation={orientation}
        testID={`ratio-icon-${value}`}
      />
    ),
  }))
}

export function CameraScreen() {
  const cameraRef = useRef<CameraView>(null)
  const insets = useSafeAreaInsets()
  const [size, setSize] = useState<Size | null>(null)
  const [ready, setReady] = useState(false)
  const [shot, setShot] = useState<ShotStyle>(DEFAULT_SHOT)
  const [ratio, setRatio] = useState<RatioChoice>(DEFAULT_RATIO)
  const [rule, setRule] = useState<RuleStyle>(DEFAULT_RULE)
  const [ratioOpen, setRatioOpen] = useState(false)
  // Hàng chọn bố cục đóng khi mới vào: bố cục để tự do ("Tự động"), mở bằng nút bên trái nút chụp.
  const [layoutOpen, setLayoutOpen] = useState(false)
  // Đèn pin (sáng liên tục), không phải flash: flash sẽ nháy ở mỗi lần vòng phân tích chụp ảnh tĩnh.
  const [torch, setTorch] = useState(false)
  // Cao của khối nút dưới (hàng bố cục khi đang mở + kiểu khung + nút chụp): thước zoom ở mép phải chừa chỗ này để không đè lên nút.
  const [controlsHeight, setControlsHeight] = useState(0)
  // Ảnh nền người dùng tải lên (xem background/): có thì thay vùng camera bằng ảnh đó; null = chế độ camera như trước.
  const [background, setBackground] = useState<BackgroundSource | null>(null)
  // Bộ chọn ảnh của hệ điều hành đang mở: khóa nút để không mở chồng.
  const [picking, setPicking] = useState(false)
  const [pickError, setPickError] = useState<string | null>(null)
  const nextBackgroundId = useRef(0)
  // Ba mô hình (WebView ẩn) chỉ được bật SAU KHI camera sẵn sàng lần đầu (hoặc ngay khi chọn ảnh nền), rồi giữ bật: vào chế độ ảnh nền thì camera gỡ ra (`ready` về false)
  // nhưng mô hình KHÔNG được tắt theo, nếu không mỗi lần đổi chế độ lại nạp lại vài chục MB.
  const [modelsLatched, setModelsLatched] = useState(false)
  if (!modelsLatched && (ready || background !== null)) setModelsLatched(true)
  const { zoom, zoomRef, setZoom } = useZoom()
  const pinch = useRef(new PinchTracker()).current
  // Vùng khung ảnh theo tỉ lệ đã chọn: engine chỉ chấm phần này, lưới và khung gợi ý nằm trong nó, ảnh lưu cắt theo nó.
  const layout = size === null ? null : previewLayout(size.w, size.h, ratio)
  // Hướng giao diện (đứng / ngang) suy từ kích thước màn hình: xoay máy thì onLayout báo kích thước mới, vùng ảnh và cách xếp nút đổi theo.
  const orientation: Orientation = layout?.orientation ?? "portrait"
  const landscape = orientation === "landscape"
  const { poseRef } = useCameraPose(orientation)
  // Nhận diện người được chụp (WebView ẩn + WASM, chỉ trên điện thoại): để engine không né chính người đó như một vật cản.
  const modelsEnabled = modelsLatched && layout !== null
  const detector = usePersonDetector(modelsEnabled)
  // Ước lượng độ sâu (WebView ẩn thứ hai + WASM, chỉ trên điện thoại): cho engine biết vật nào gần hơn chân người (che người) và nền có xa hơn không.
  const depth = useDepthEstimator(modelsEnabled)
  // Phân vùng ảnh (WebView ẩn thứ ba + LiteRT.js, chỉ trên điện thoại): cho engine biết chỗ nào là nước / cây / đường để chân không đặt xuống nước. Mô hình nhẹ (3,9 MB).
  const segmenter = useSegmenter(modelsEnabled)
  // Xuống nền (hoặc đang chuyển ứng dụng) thì dừng vòng chụp: camera không dùng được nữa, thử lại mỗi 400 ms chỉ tốn pin. Ba WebView giữ nguyên để khỏi nạp lại mô hình.
  const appActive = useAppActive()
  const { result, error, fit } = useSuggestionLoop(
    cameraRef,
    ready && layout !== null && appActive && background === null,
    {
      aspect: layout?.aspect ?? CAMERA_ASPECT,
      shot,
      rule,
      poseRef,
      zoomRef,
      vfovDeg: layout?.vfovDeg ?? DEFAULT_VFOV_DEG,
      detector,
      depth,
      segmenter,
    }
  )
  const photo = usePhotoCapture(cameraRef, layout?.photoAspect ?? null)
  const flash = useRef(new Animated.Value(0)).current

  function handleLayout(event: LayoutChangeEvent) {
    const { width, height } = event.nativeEvent.layout
    setSize({ w: width, h: height })
  }

  // Mở bộ chọn ảnh; chọn được thì vào chế độ ảnh nền: gỡ camera (đèn pin tắt theo, `ready` về false để lần quay lại không chụp khi camera chưa mở xong).
  async function handlePickBackground() {
    if (picking) return
    setPicking(true)
    setPickError(null)
    setRatioOpen(false)
    try {
      const picked = await pickBackground()
      if (picked === null) return
      nextBackgroundId.current += 1
      setBackground({ ...picked, id: nextBackgroundId.current })
      setReady(false)
      setTorch(false)
    } catch (error) {
      setPickError(
        `Không mở được thư viện ảnh. (${error instanceof Error ? error.message : String(error)})`
      )
    } finally {
      setPicking(false)
    }
  }

  // CameraView tắt hiệu ứng màn trập (xem bên dưới) nên ảnh người dùng chụp tự nháy trắng một lần.
  function handleShutter() {
    setRatioOpen(false)
    void photo.capture(() => {
      flash.setValue(0.85)
      // Web không có module animation gốc: để true thì React Native Web in cảnh báo mỗi lần chụp.
      Animated.timing(flash, {
        toValue: 0,
        duration: FLASH_MS,
        useNativeDriver: Platform.OS !== "web",
      }).start()
    })
  }

  // Chụm hai ngón trên khung ảnh để zoom (cùng giá trị với thước zoom). Sự kiện chạm nổi lên từ camera nên không cản các nút.
  function handleTouches(event: GestureResponderEvent) {
    const next = pinch.update(event.nativeEvent.touches, zoomRef.current)
    if (next !== null) setZoom(next)
  }

  // Đáy thước zoom nằm ngay trên đỉnh khối nút dưới (thấp nhất có thể mà không đè nút); mở hàng bố cục làm khối nút dưới cao lên thì thước cao theo.
  const bottomPadding = insets.bottom + BOTTOM_EXTRA_PADDING
  // Màn hình ngang: nút chụp nằm riêng bên phải nên khối nút dưới chỉ còn các hàng chọn ở giữa; thước ở mép phải không phải tránh nó, đi xuống tới sát đáy.
  const rulerBottom = landscape
    ? bottomPadding
    : rulerBottomOffset(bottomPadding, controlsHeight, RULER_BOTTOM_GAP)
  // Màn hình ngang có tai thỏ / vùng an toàn ở hai bên: đệm hai bên của khối nút dưới tính thêm vùng đó (màn hình đứng: bằng 0).
  const sidePadLeft = BOTTOM_SIDE_PADDING + insets.left
  const sidePadRight = BOTTOM_SIDE_PADDING + insets.right
  const busy = !ready || photo.busy
  const grid = gridFor(rule)
  const sceneNote = result === null ? null : sceneMessage(result.suggestion)

  const shutterButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Chụp ảnh"
      aria-disabled={busy}
      testID="shutter"
      disabled={busy}
      onPress={handleShutter}
      style={styles.shutterRing}
    >
      <View style={[styles.shutterDot, busy && styles.shutterDotBusy]} />
    </Pressable>
  )
  const layoutToggle = (
    <LayoutToggle
      open={layoutOpen}
      onToggle={() => {
        setLayoutOpen((current) => !current)
        setRatioOpen(false)
      }}
      testID="layout-toggle"
    />
  )
  // Nút mở bố cục: giữa PHẦN BA BÊN TRÁI của màn hình (giữa mép trái và đường lưới dọc đầu tiên), ở cả hai hướng.
  const layoutToggleLeft = leftThirdOffset(size?.w ?? 0, LAYOUT_TOGGLE_SIZE, sidePadLeft)

  // Chế độ ảnh nền: thay toàn bộ giao diện camera. Ba WebView mô hình vẫn phải nằm trong cây (không gỡ, xem `modelsLatched`).
  if (background !== null && size !== null) {
    return (
      <View style={styles.root} onLayout={handleLayout}>
        <BackgroundView
          source={background}
          shot={shot}
          onShotChange={setShot}
          rule={rule}
          onRuleChange={setRule}
          depth={depth}
          segmenter={segmenter}
          size={size}
          picking={picking}
          onPickAnother={() => void handlePickBackground()}
          onClose={() => setBackground(null)}
        />
        {detector.element}
        {depth.element}
        {segmenter.element}
      </View>
    )
  }

  return (
    <View style={styles.root} onLayout={handleLayout}>
      {layout !== null && (
        // Vùng khung ảnh: phần màn hình mà ảnh chụp sẽ lấy. Ảnh camera (3:4) phủ kín vùng và bị cắt ở mép vùng; lưới và khung gợi ý
        // nằm trong vùng (cùng phần ảnh mà engine phân tích) nên luôn hiện trọn. CameraView luôn ở đúng chỗ này trong cây để đổi tỉ lệ không mở lại camera.
        <View
          testID="region"
          style={[styles.region, layout.region]}
          onTouchStart={handleTouches}
          onTouchMove={handleTouches}
          onTouchEnd={handleTouches}
          onTouchCancel={handleTouches}
        >
          <CameraView
            ref={cameraRef}
            style={[styles.camera, layout.camera]}
            facing="back"
            zoom={zoom}
            enableTorch={torch}
            // Mỗi lần phân tích là một lần chụp ảnh tĩnh (~2 lần/giây); không tắt thì màn hình nháy theo từng lần chụp.
            animateShutter={false}
            onCameraReady={() => setReady(true)}
            onMountError={({ message }) => console.warn(`Không mở được camera: ${message}`)}
          />
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <GridOverlay grid={grid} />
            <SceneGuideOverlay guide={result?.suggestion.guide ?? null} />
            {result !== null && <GlidingBox rect={result.rect} fit={fit} testID="target" />}
          </View>
        </View>
      )}

      {ratioOpen && (
        // Nền trong suốt phủ cả màn hình: chạm ra ngoài thì đóng menu đang mở. Nằm dưới nút tỷ lệ (đỉnh) và hàng bố cục / kiểu khung (đáy) nên chúng vẫn bấm được.
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Đóng danh sách"
          testID="menu-backdrop"
          onPress={() => setRatioOpen(false)}
          style={StyleSheet.absoluteFill}
        />
      )}

      <Animated.View
        pointerEvents="none"
        testID="flash"
        style={[styles.flash, { opacity: flash }]}
      />
      {detector.element}
      {depth.element}
      {segmenter.element}

      <View
        pointerEvents="box-none"
        style={[
          styles.bottom,
          { paddingBottom: bottomPadding, paddingLeft: sidePadLeft, paddingRight: sidePadRight },
        ]}
      >
        <View style={styles.notes} accessibilityLiveRegion="polite" pointerEvents="none">
          {result === null && !error && <Text style={styles.line}>Đang phân tích cảnh…</Text>}
          {sceneNote !== null && (
            <Text style={styles.line} testID="scene-note">
              {sceneNote}
            </Text>
          )}
          {error !== null && (
            <Text style={styles.error}>Không đọc được hình từ camera, đang thử lại. ({error})</Text>
          )}
          {depth.status === "loading" && ready && layout !== null && (
            <Text style={styles.line} testID="depth-loading">
              Đang nạp mô hình độ sâu (lần đầu tải khoảng 42 MB, nên dùng Wi-Fi). Gợi ý vẫn chạy
              trong lúc chờ.
            </Text>
          )}
          {depth.status === "failed" && (
            <Text style={styles.error} testID="depth-error">
              Chưa dùng được độ sâu (lần đầu cần mạng để tải mô hình), gợi ý vẫn chạy. (
              {depth.error})
            </Text>
          )}
          {segmenter.status === "failed" && (
            <Text style={styles.error} testID="segment-error">
              Chưa nhận ra nước / đường trong khung (lần đầu cần mạng để tải mô hình), gợi ý vẫn
              chạy. ({segmenter.error})
            </Text>
          )}
          {detector.status === "failed" && (
            <Text style={styles.error} testID="detector-error">
              Chưa nhận ra người trong khung (lần đầu cần mạng để tải bộ nhận diện), gợi ý vẫn chạy.
              ({detector.error})
            </Text>
          )}
          {pickError !== null && (
            <Text style={styles.error} testID="background-pick-error">
              {pickError}
            </Text>
          )}
          {photo.notice !== null && (
            <Text
              style={photo.notice.kind === "ok" ? styles.line : styles.error}
              testID="photo-notice"
            >
              {photo.notice.text}
            </Text>
          )}
        </View>
        <View
          testID="controls"
          style={styles.controls}
          onLayout={(event) => setControlsHeight(event.nativeEvent.layout.height)}
        >
          <View style={styles.pickers}>
            {layoutOpen && (
              <CompositionPicker
                value={rule}
                onChange={(next) => {
                  setRule(next)
                  setRatioOpen(false)
                }}
              />
            )}
            <ShotPicker
              value={shot}
              onChange={(next) => {
                setShot(next)
                setRatioOpen(false)
              }}
            />
          </View>
          {landscape ? (
            // Màn hình ngang: hàng nút dưới chỉ còn các hàng chọn ở giữa (nút chụp sang bên phải, xem dưới) nên khối này thấp, không che quá nửa khung ảnh.
            // Nút mở bố cục vẫn ở giữa phần ba bên trái, nằm ngang hàng với hàng kiểu khung ở dưới cùng.
            <View
              pointerEvents="box-none"
              style={[styles.layoutToggleSlotLandscape, { left: layoutToggleLeft }]}
            >
              {layoutToggle}
            </View>
          ) : (
            // Nút chụp luôn ở chính giữa; nút mở bố cục nằm ở GIỮA PHẦN BA BÊN TRÁI của màn hình (giữa mép trái và đường lưới dọc đầu tiên).
            <View style={styles.shutterRow}>
              <View style={[styles.layoutToggleSlot, { left: layoutToggleLeft }]}>
                {layoutToggle}
              </View>
              {shutterButton}
            </View>
          )}
        </View>
      </View>

      {landscape && (
        // Màn hình ngang: nút chụp ở giữa mép phải (như máy ảnh), ngay bên trái dải thước zoom, tránh tai thỏ / vùng an toàn bên phải.
        <View
          pointerEvents="box-none"
          style={[
            styles.shutterSide,
            { right: insets.right + ZOOM_RULER_WIDTH + SHUTTER_SIDE_GAP },
          ]}
        >
          {shutterButton}
        </View>
      )}

      {/* Thước zoom thẳng đứng dính mép phải: nằm giữa nút đèn pin (trên) và khối nút dưới, chiều cao tự co theo khoảng trống. */}
      <ZoomRuler
        value={zoom}
        onChange={setZoom}
        top={insets.top + RULER_TOP_GAP}
        bottom={rulerBottom}
        right={insets.right}
        testID="zoom"
      />

      <View pointerEvents="box-none" style={[styles.topBar, { top: insets.top + 8 }]}>
        <View pointerEvents="box-none" style={[styles.topLeft, { left: 12 + insets.left }]}>
          <PillButton
            label="Ảnh nền"
            spoken="Chọn ảnh nền từ thư viện"
            icon={<BackgroundIcon />}
            onPress={() => void handlePickBackground()}
            disabled={picking}
            testID="background-pick"
          />
        </View>
        <View pointerEvents="box-none" style={[styles.topRight, { right: 12 + insets.right }]}>
          <TorchButton on={torch} onToggle={() => setTorch((current) => !current)} testID="torch" />
        </View>
        <OptionMenu
          label="Tỷ lệ khung hình"
          summary={ratioShortVi(ratio, orientation)}
          summaryIcon={(color) => (
            <RatioIcon
              ratio={ratio}
              color={color}
              orientation={orientation}
              testID="ratio-icon-current"
            />
          )}
          value={ratio}
          options={ratioOptions(orientation)}
          open={ratioOpen}
          onToggle={() => setRatioOpen((current) => !current)}
          onSelect={(next) => {
            setRatio(next)
            setRatioOpen(false)
          }}
          testID="menu-ratio"
        />
      </View>
    </View>
  )
}

const ACCENT = "#ffd23f"
const PILL = "rgba(0, 0, 0, 0.6)"

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#000", overflow: "hidden" },
  region: { position: "absolute", backgroundColor: "#000", overflow: "hidden" },
  camera: { position: "absolute" },
  topBar: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  topLeft: { position: "absolute", left: 12, top: 0 },
  topRight: { position: "absolute", right: 12, top: 0 },
  flash: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: "#fff" },
  bottom: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    gap: 14,
    paddingHorizontal: BOTTOM_SIDE_PADDING,
  },
  notes: { width: "100%", maxWidth: 480, gap: 8 },
  // `stretch`: khối nút dưới rộng hết bề ngang trừ đệm hai bên (không co theo nội dung rộng nhất). Nếu co, hàng nút chụp bắt đầu ở chỗ khác
  // `BOTTOM_SIDE_PADDING` và nút mở bố cục (tính theo đệm) lệch khỏi giữa phần ba bên trái: đo được lệch 22 điểm ở màn 390.
  controls: { alignSelf: "stretch", alignItems: "center", gap: 14 },
  shutterRow: { width: "100%", alignItems: "center", justifyContent: "center" },
  // Nút mở bố cục đặt tuyệt đối (không làm lệch nút chụp: lần trước dùng đệm trong ô `flex: 1` đã đẩy nút chụp lệch 14 điểm), canh giữa dọc với nút chụp.
  layoutToggleSlot: { position: "absolute", top: (SHUTTER_SIZE - LAYOUT_TOGGLE_SIZE) / 2 },
  // Màn hình ngang: nút mở bố cục nằm ở đáy khối nút dưới (ngang hàng với hàng kiểu khung), không có hàng nút chụp để canh theo.
  layoutToggleSlotLandscape: { position: "absolute", bottom: 0 },
  // Màn hình ngang: nút chụp chiếm cả chiều cao màn hình và canh giữa dọc; vùng trống của khung không nhận chạm.
  shutterSide: { position: "absolute", top: 0, bottom: 0, justifyContent: "center" },
  pickers: { alignSelf: "stretch", alignItems: "center", gap: 10 },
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
  shutterRing: {
    width: SHUTTER_SIZE,
    height: SHUTTER_SIZE,
    borderRadius: SHUTTER_SIZE / 2,
    borderWidth: 4,
    borderColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },
  shutterDot: { width: 58, height: 58, borderRadius: 29, backgroundColor: "#fff" },
  shutterDotBusy: { opacity: 0.35 },
})
