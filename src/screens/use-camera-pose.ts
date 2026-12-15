import { Accelerometer } from "expo-sensors"
import { type RefObject, useEffect, useRef, useState } from "react"
import { Platform } from "react-native"
import { type CameraPose, type Gravity, type GravityConvention, type InterfaceOrientation, poseFromGravity, smoothGravity } from "../engine"

/** 5 lần/giây là đủ cho góc máy tay cầm, và dưới ngưỡng 200 Hz của Android 12+ nên không cần quyền cảm biến tốc độ cao. */
const INTERVAL_MS = 200
/** Giao diện chỉ cập nhật khi góc đổi quá mức này (độ): tránh vẽ lại cả màn hình năm lần mỗi giây vì nhiễu. */
const UI_STEP_DEG = 1

export type CameraPoseState = {
  /** Góc máy cho giao diện (cập nhật thưa). null: chưa đo được (web, máy nằm ngang, không có cảm biến). */
  readonly pose: CameraPose | null
  /** Góc máy mới nhất cho vòng phân tích đọc mỗi lần chụp (không gây vẽ lại). */
  readonly poseRef: RefObject<CameraPose | null>
}

/**
 * Dấu số đo gia tốc kế theo nền tảng: iOS trả hướng trọng lực, Android trả phản lực (ngược dấu). Chỉ cần khi cầm ngang; cầm dọc suy dấu từ đỉnh máy.
 * Nền tảng khác (web) không đo được trọng lực (xem bên dưới) nên giá trị này không dùng tới.
 */
const CONVENTION: GravityConvention = Platform.OS === "android" ? "reaction" : "gravity"

const samePose = (a: CameraPose | null, b: CameraPose | null): boolean =>
  a === null || b === null
    ? a === b
    : Math.abs(a.elevationDeg - b.elevationDeg) < UI_STEP_DEG && Math.abs(a.rollDeg - b.rollDeg) < UI_STEP_DEG

/**
 * Góc nghiêng / xoay của máy từ gia tốc kế, theo hướng GIAO DIỆN (`orientation`): giao diện ngang thì máy phải được cầm ngang mới có góc.
 * Không có cảm biến thì pose luôn null và app chạy như cũ (khung tự do, không lời khuyên góc máy).
 */
export function useCameraPose(orientation: InterfaceOrientation = "portrait"): CameraPoseState {
  const poseRef = useRef<CameraPose | null>(null)
  const [pose, setPose] = useState<CameraPose | null>(null)
  // Bộ nghe cảm biến đăng ký một lần; hướng giao diện đổi (xoay máy) thì đọc giá trị mới qua ref, không đăng ký lại.
  const orientationRef = useRef(orientation)

  // Giao diện vừa xoay: góc cũ tính theo hướng cũ, bỏ ngay (không chờ lần đo kế, ~200 ms) kẻo vòng phân tích dùng nhầm.
  useEffect(() => {
    orientationRef.current = orientation
    poseRef.current = null
    setPose(null)
  }, [orientation])

  useEffect(() => {
    // Trên web, expo-sensors không đo trọng lực: nó đổi các góc deviceorientation (độ) thành "x, y, z" nên không dùng được cho poseFromGravity.
    // Web ở đây chỉ là môi trường kiểm thử (không phải nền tảng đích), nên bỏ qua thay vì đưa ra góc máy sai.
    if (Platform.OS === "web") return
    let cancelled = false
    let subscription: { remove: () => void } | null = null
    let filtered: Gravity | null = null
    Accelerometer.isAvailableAsync()
      .then((available) => {
        if (!available || cancelled) return
        Accelerometer.setUpdateInterval(INTERVAL_MS)
        subscription = Accelerometer.addListener((measurement) => {
          filtered = smoothGravity(filtered, measurement)
          const next = poseFromGravity(filtered, { orientation: orientationRef.current, convention: CONVENTION })
          poseRef.current = next
          setPose((previous) => (samePose(previous, next) ? previous : next))
        })
      })
      .catch(() => {
        // Không có cảm biến hoặc bị từ chối: chạy không cần góc máy.
      })
    return () => {
      cancelled = true
      subscription?.remove()
    }
  }, [])

  return { pose, poseRef }
}
