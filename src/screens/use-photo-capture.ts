import type { CameraView } from "expo-camera"
import { type RefObject, useCallback, useEffect, useRef, useState } from "react"
import { canSavePhotos, savePhoto } from "../capture/save-photo"
import { removeTemp } from "../capture/temp-file"
import { takePhoto } from "../capture/take-photo"

/** Thời gian dòng "Đã lưu" còn hiện trước khi tự tắt (ms). */
const NOTICE_MS = 2500

export type PhotoNotice = { readonly kind: "ok" | "error"; readonly text: string }

export type PhotoCapture = {
  /** Đang chụp/lưu: nút chụp phải bị khóa để không chụp chồng. */
  readonly busy: boolean
  readonly notice: PhotoNotice | null
  /** Chụp một ảnh chất lượng cao và lưu. `onShutter` chạy ngay khi ảnh đã chụp xong (để nháy màn hình). */
  readonly capture: (onShutter: () => void) => Promise<void>
}

/** `cropAspect`: tỉ lệ rộng/cao để cắt ảnh lưu cho khớp khung hình người dùng chọn; null = giữ nguyên ảnh camera. */
export function usePhotoCapture(cameraRef: RefObject<CameraView | null>, cropAspect: number | null): PhotoCapture {
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<PhotoNotice | null>(null)
  const busyRef = useRef(false) // chặn bấm đúp ngay cả khi state chưa kịp cập nhật
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current)
    },
    []
  )

  const show = useCallback((next: PhotoNotice) => {
    if (timer.current !== null) clearTimeout(timer.current)
    setNotice(next)
    timer.current = setTimeout(() => setNotice(null), NOTICE_MS)
  }, [])

  const capture = useCallback(
    async (onShutter: () => void) => {
      const camera = cameraRef.current
      if (camera === null || busyRef.current) return
      busyRef.current = true
      setBusy(true)
      let uri: string | null = null
      try {
        if (!(await canSavePhotos())) {
          show({ kind: "error", text: "Chưa có quyền lưu ảnh. Hãy cho phép trong Cài đặt của máy." })
          return
        }
        uri = await takePhoto(camera, cropAspect)
        onShutter()
        const outcome = await savePhoto(uri)
        show({ kind: "ok", text: outcome === "saved" ? "Đã lưu vào thư viện ảnh." : "Đã tải ảnh về." })
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error)
        show({ kind: "error", text: `Không chụp hoặc lưu được ảnh. (${detail})` })
      } finally {
        if (uri !== null) removeTemp(uri)
        busyRef.current = false
        setBusy(false)
      }
    },
    [cameraRef, cropAspect, show]
  )

  return { busy, notice, capture }
}
