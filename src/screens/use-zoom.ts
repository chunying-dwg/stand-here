import { useCallback, useRef, useState } from "react"
import { quantizeZoom } from "./zoom"

/**
 * Zoom (0..1) vừa là trạng thái để vẽ giao diện vừa là `ref` cho vòng phân tích: vòng lặp đọc giá trị mới nhất mỗi lần chụp
 * mà không bị dựng lại mỗi khi kéo thanh trượt (zoom đổi liên tục khi kéo, còn kiểu chụp / quy tắc thì hiếm).
 */
export function useZoom() {
  const [zoom, setZoomState] = useState(0)
  const zoomRef = useRef(0)
  const setZoom = useCallback((next: number) => {
    const quantized = quantizeZoom(next)
    if (quantized === zoomRef.current) return // kéo tay tạo nhiều sự kiện cùng giá trị: không vẽ lại
    zoomRef.current = quantized
    setZoomState(quantized)
  }, [])
  return { zoom, zoomRef, setZoom }
}
