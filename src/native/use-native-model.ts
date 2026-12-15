// Nạp một mô hình TFLite native (nằm trong gói app) đúng một lần khi cần và giữ nó trong bộ nhớ. Dùng chung cho bộ phân vùng và bộ nhận diện người.
// Trên web không có mô-đun native nên báo "unsupported" (app chạy như khi chưa có tính năng này).

import { useEffect, useRef, useState } from "react"
import { Platform } from "react-native"

export type NativeModelStatus = "unsupported" | "loading" | "ready" | "failed"

export type NativeModel<M> = {
  readonly status: NativeModelStatus
  /** Lý do lần nạp gần nhất thất bại; null nếu không có lỗi. */
  readonly error: string | null
  /** Mô hình đã nạp (null khi chưa xong). Đọc qua ref nên ổn định qua các lần render. */
  readonly modelRef: { readonly current: M | null }
}

const describe = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).slice(0, 200)

/**
 * `load` được gọi khi `enabled` bật lần đầu (và lại ở lần bật sau nếu lần trước hỏng). Đã nạp xong thì giữ dù `enabled` tắt rồi bật lại.
 * `load` phải ổn định (hàm ở cấp module): hook không dựng lại việc nạp khi nó đổi.
 */
export function useNativeModel<M>(enabled: boolean, load: () => Promise<M>): NativeModel<M> {
  const supported = Platform.OS !== "web"
  const active = enabled && supported
  const modelRef = useRef<M | null>(null)
  const loadingRef = useRef(false)
  const mountedRef = useRef(true)
  const [status, setStatus] = useState<NativeModelStatus>(supported ? "loading" : "unsupported")
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    if (!active || modelRef.current !== null || loadingRef.current) return
    loadingRef.current = true
    setStatus("loading")
    load().then(
      (model) => {
        loadingRef.current = false
        modelRef.current = model
        if (!mountedRef.current) return
        setError(null)
        setStatus("ready")
      },
      (cause: unknown) => {
        loadingRef.current = false
        if (!mountedRef.current) return
        setError(describe(cause))
        setStatus("failed")
      }
    )
  }, [active, load])

  return { status, error, modelRef }
}
