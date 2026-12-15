// Bộ phân vùng ảnh chạy trong một WebView ẩn (xem segment-page.ts), cùng kiểu với bộ ước lượng độ sâu (depth/depth-estimator.tsx) nhưng là WebView riêng:
// mỗi khối học máy một trang, lỗi hay kẹt của bên nào cũng không lan sang bên kia, và trang nào treo thì chỉ dựng lại trang đó.
// Trên web (bản demo, test trình duyệt) WebView không có nên báo "unsupported" và app chạy như khi chưa có tính năng này.

import { type ReactElement, useCallback, useEffect, useRef, useState } from "react"
import { Platform, StyleSheet, View } from "react-native"
import { WebView, type WebViewMessageEvent } from "react-native-webview"
import { retryDelayMs } from "../depth/schedule"
import { RequestBook } from "../detector/request-book"
import type { LabelGrid } from "../engine"
import { parsePageMessage, segmentCall } from "./protocol"
import { PAGE_BASE_URL, SEGMENT_HTML } from "./segment-page"

export type SegmentStatus = "unsupported" | "loading" | "ready" | "failed"

export type Segmenter = {
  readonly status: SegmentStatus
  /** Lý do lần nạp gần nhất thất bại; null nếu không có lỗi. */
  readonly error: string | null
  /** Phần tử WebView ẩn: phải được render ở đâu đó trong cây màn hình (null khi không cần). */
  readonly element: ReactElement | null
  /** Gửi ảnh JPEG (base64) đi phân vùng; trả lưới nhãn `gridWidth × gridHeight`. Từ chối khi lỗi, quá hạn hoặc trang đang bận. Chỉ gọi khi `isReady()`. */
  readonly segment: (
    imageBase64: string,
    gridWidth: number,
    gridHeight: number
  ) => Promise<LabelGrid>
  /** Sẵn sàng nhận ảnh: trang đã nạp xong VÀ không còn bận với một yêu cầu đã quá hạn. Ổn định qua các lần render. */
  readonly isReady: () => boolean
}

/** Một lần suy luận quá hạn thì từ chối. Mô hình nhẹ hơn mô hình độ sâu nhiều (3,9 MB, ~0,2 s trên máy tính) nhưng WASM một luồng trên điện thoại cũ chưa đo, nên vẫn rộng tay. */
export const SEGMENT_TIMEOUT_MS = 15000
/** Trang đã quá hạn mà im lặng thêm chừng này thì coi là treo và dựng lại WebView (giải phóng bộ nhớ của trang cũ). */
export const STUCK_AFTER_MS = 30000

/** Chỉ cho WebView ở lại đúng trang của mình: mã trong trang (tải từ CDN) không được điều hướng đi nơi khác để mang dữ liệu theo. CSP không chặn được điều hướng. */
function onlyOwnPage(request: { readonly url: string }): boolean {
  return request.url === "about:blank" || request.url.startsWith(PAGE_BASE_URL)
}

export function useSegmenter(enabled: boolean): Segmenter {
  const supported = Platform.OS !== "web"
  const active = enabled && supported
  // `WebView<object>` chứ không phải `WebView`: xem chú thích ở person-detector.tsx.
  const webRef = useRef<WebView<object> | null>(null)
  const stuckRef = useRef<() => void>(() => undefined)
  const bookRef = useRef<RequestBook<LabelGrid> | null>(null)
  if (bookRef.current === null)
    bookRef.current = new RequestBook<LabelGrid>({
      timeoutMs: SEGMENT_TIMEOUT_MS,
      stuckAfterMs: STUCK_AFTER_MS,
      onStuck: () => stuckRef.current(),
      label: "Phân vùng ảnh",
    })
  const book = bookRef.current
  const readyRef = useRef(false)
  const failuresRef = useRef(0)
  const [status, setStatus] = useState<SegmentStatus>(supported ? "loading" : "unsupported")
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [retry, setRetry] = useState(true)

  const fail = useCallback(
    (message: string, canRetry = true) => {
      readyRef.current = false
      failuresRef.current += 1
      setRetry(canRetry)
      setStatus("failed")
      setError(message)
      book.rejectAll(message)
    },
    [book]
  )
  useEffect(() => {
    stuckRef.current = () => fail("Trang phân vùng không phản hồi")
  }, [fail])

  const handleMessage = useCallback(
    (event: WebViewMessageEvent) => {
      const message = parsePageMessage(event.nativeEvent.data)
      if (message === null) return
      if (message.type === "ready") {
        readyRef.current = true
        failuresRef.current = 0
        setStatus("ready")
        setError(null)
      } else if (message.type === "labels") {
        book.resolve(message.id, message.grid)
      } else if (message.id === null) {
        fail(message.message, message.retry)
      } else {
        book.reject(message.id, message.message)
      }
    },
    [book, fail]
  )

  const segment = useCallback(
    (imageBase64: string, gridWidth: number, gridHeight: number): Promise<LabelGrid> => {
      const web = webRef.current
      if (!readyRef.current || web === null)
        return Promise.reject(new Error("Bộ phân vùng chưa sẵn sàng"))
      if (book.busy) return Promise.reject(new Error("Bộ phân vùng đang bận"))
      const { id, promise } = book.start()
      try {
        web.injectJavaScript(segmentCall(id, imageBase64, gridWidth, gridHeight))
      } catch (error) {
        book.reject(id, error instanceof Error ? error.message : String(error))
      }
      // Trang trả đúng cỡ lưới đã xin; khác đi thì không dùng (sẽ lệch khỏi khung của engine).
      return promise.then((grid) => {
        if (grid.width !== gridWidth || grid.height !== gridHeight)
          throw new Error(`Lưới nhãn sai cỡ: ${grid.width}×${grid.height}`)
        return grid
      })
    },
    [book]
  )

  const isReady = useCallback(() => readyRef.current && !book.busy, [book])

  // Tắt (camera chưa sẵn sàng / gỡ màn hình): hủy mọi yêu cầu đang chờ; bật lại thì phải chờ trang báo "ready" lần nữa.
  useEffect(() => {
    if (active) return
    readyRef.current = false
    book.rejectAll("Bộ phân vùng đã tắt")
    if (supported) setStatus("loading")
  }, [active, supported, book])
  useEffect(() => () => book.rejectAll("Bộ phân vùng đã gỡ"), [book])

  // Nạp thất bại: thử lại sau một lúc (giãn dần) bằng cách dựng WebView mới. Lỗi vô ích khi thử lại (sai mã băm) thì thôi.
  useEffect(() => {
    if (status !== "failed" || !retry) return
    const timer = setTimeout(() => {
      setStatus("loading")
      setAttempt((n) => n + 1)
    }, retryDelayMs(failuresRef.current))
    return () => clearTimeout(timer)
  }, [status, retry])

  const element =
    active && status !== "failed" ? (
      <View
        pointerEvents="none"
        style={styles.hidden}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <WebView
          key={attempt}
          ref={webRef}
          style={styles.web}
          source={{ html: SEGMENT_HTML, baseUrl: PAGE_BASE_URL }}
          originWhitelist={["*"]}
          javaScriptEnabled
          mixedContentMode="never"
          allowFileAccess={false}
          setSupportMultipleWindows={false}
          onShouldStartLoadWithRequest={onlyOwnPage}
          onMessage={handleMessage}
          onError={(e) => fail(`WebView lỗi: ${e.nativeEvent.description}`)}
          onHttpError={(e) => fail(`WebView lỗi HTTP ${e.nativeEvent.statusCode}`)}
          onContentProcessDidTerminate={() => fail("Tiến trình WebView đã dừng")}
          onRenderProcessGone={() => fail("Tiến trình WebView đã dừng")}
        />
      </View>
    ) : null

  return { status, error, element, segment, isReady }
}

const styles = StyleSheet.create({
  hidden: { position: "absolute", left: 0, top: 0, width: 1, height: 1, opacity: 0 },
  web: { width: 1, height: 1 },
})
