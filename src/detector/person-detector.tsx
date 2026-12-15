// Bộ nhận diện người chạy trong một WebView ẩn (xem detector-page.ts). Mọi thứ ở đây chạy trên điện thoại; trang chỉ tải mã và mô hình qua mạng.
// Trên web (bản demo, test trình duyệt) WebView không có nên bộ nhận diện báo "unsupported" và app chạy như khi chưa có tính năng này.

import { type ReactElement, useCallback, useEffect, useRef, useState } from "react"
import { Platform, StyleSheet, View } from "react-native"
import { WebView, type WebViewMessageEvent } from "react-native-webview"
import { DETECTOR_HTML, PAGE_BASE_URL } from "./detector-page"
import { detectCall, parsePageMessage, type PersonBox } from "./protocol"
import { RequestBook } from "./request-book"

export type DetectorStatus = "unsupported" | "loading" | "ready" | "failed"

export type PersonDetector = {
  readonly status: DetectorStatus
  /** Lý do lần nạp gần nhất thất bại; null nếu không có lỗi. */
  readonly error: string | null
  /** Phần tử WebView ẩn: phải được render ở đâu đó trong cây màn hình (null khi không cần). */
  readonly element: ReactElement | null
  /** Gửi ảnh JPEG (base64) đi nhận diện. Từ chối khi lỗi, quá hạn hoặc trang đang bận. Chỉ gọi khi `isReady()`. */
  readonly detect: (imageBase64: string) => Promise<readonly PersonBox[]>
  /** Sẵn sàng nhận ảnh: trang đã nạp xong VÀ không còn bận với một yêu cầu đã quá hạn. Ổn định qua các lần render: dùng được trong vòng lặp mà không phải nạp lại hiệu ứng. */
  readonly isReady: () => boolean
}

/** Một yêu cầu quá hạn thì từ chối: điện thoại chậm hoặc trang treo thì vòng lặp không được chờ mãi. */
export const DETECT_TIMEOUT_MS = 8000
/** Trang đã quá hạn mà im lặng thêm chừng này thì coi là treo và dựng lại WebView (giải phóng luôn bộ nhớ của trang cũ). Trong lúc đó không gửi thêm ảnh nào. */
export const STUCK_AFTER_MS = 20000
/** Nạp thất bại (thường là chưa có mạng ở lần đầu) thì thử nạp lại sau chừng này. */
export const RETRY_AFTER_MS = 30000

/** Chỉ cho WebView ở lại đúng trang của mình: mã trong trang (tải từ CDN) không được điều hướng đi nơi khác để mang dữ liệu theo. CSP không chặn được điều hướng. */
function onlyOwnPage(request: { readonly url: string }): boolean {
  return request.url === "about:blank" || request.url.startsWith(PAGE_BASE_URL)
}

export function usePersonDetector(enabled: boolean): PersonDetector {
  const supported = Platform.OS !== "web"
  const active = enabled && supported
  // `WebView<object>` chứ không phải `WebView`: kiểu mặc định của thư viện là `WebView<undefined>`, mà props của nó thành `... & undefined` = never,
  // nên mọi thuộc tính của <WebView ref={...}> đều bị báo lỗi.
  const webRef = useRef<WebView<object> | null>(null)
  // Sổ yêu cầu đang bay (xem request-book.ts): giữ cho trang không bị dồn ảnh khi nó chậm hoặc treo.
  const stuckRef = useRef<() => void>(() => undefined)
  const bookRef = useRef<RequestBook | null>(null)
  if (bookRef.current === null)
    bookRef.current = new RequestBook({ timeoutMs: DETECT_TIMEOUT_MS, stuckAfterMs: STUCK_AFTER_MS, onStuck: () => stuckRef.current() })
  const book = bookRef.current
  const readyRef = useRef(false)
  const [status, setStatus] = useState<DetectorStatus>(supported ? "loading" : "unsupported")
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  const fail = useCallback(
    (message: string) => {
      readyRef.current = false
      setStatus("failed")
      setError(message)
      book.rejectAll(message)
    },
    [book]
  )
  useEffect(() => {
    stuckRef.current = () => fail("Trang nhận diện không phản hồi")
  }, [fail])

  const handleMessage = useCallback(
    (event: WebViewMessageEvent) => {
      const message = parsePageMessage(event.nativeEvent.data)
      if (message === null) return
      if (message.type === "ready") {
        readyRef.current = true
        setStatus("ready")
        setError(null)
      } else if (message.type === "result") {
        book.resolve(message.id, message.people)
      } else if (message.id === null) {
        fail(message.message)
      } else {
        book.reject(message.id, message.message)
      }
    },
    [book, fail]
  )

  const detect = useCallback(
    (imageBase64: string): Promise<readonly PersonBox[]> => {
      const web = webRef.current
      if (!readyRef.current || web === null) return Promise.reject(new Error("Bộ nhận diện chưa sẵn sàng"))
      if (book.busy) return Promise.reject(new Error("Bộ nhận diện đang bận"))
      const { id, promise } = book.start()
      try {
        web.injectJavaScript(detectCall(id, imageBase64))
      } catch (error) {
        book.reject(id, error instanceof Error ? error.message : String(error))
      }
      return promise
    },
    [book]
  )

  const isReady = useCallback(() => readyRef.current && !book.busy, [book])

  // Tắt (camera chưa sẵn sàng / gỡ màn hình): hủy mọi yêu cầu đang chờ; bật lại thì phải chờ trang báo "ready" lần nữa.
  useEffect(() => {
    if (active) return
    readyRef.current = false
    book.rejectAll("Bộ nhận diện đã tắt")
    if (supported) setStatus("loading")
  }, [active, supported, book])
  useEffect(() => () => book.rejectAll("Bộ nhận diện đã gỡ"), [book])

  // Nạp thất bại: thử lại sau một lúc bằng cách dựng WebView mới (key đổi). Có mạng trở lại thì lần sau nạp được.
  useEffect(() => {
    if (status !== "failed") return
    const timer = setTimeout(() => {
      setStatus("loading")
      setAttempt((n) => n + 1)
    }, RETRY_AFTER_MS)
    return () => clearTimeout(timer)
  }, [status])

  // Hỏng thì tháo WebView ngay (không đợi tới lần thử lại): trang treo hoặc đã chết không được giữ bộ nhớ thêm 30 giây.
  const element = active && status !== "failed" ? (
    <View pointerEvents="none" style={styles.hidden} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <WebView
        key={attempt}
        ref={webRef}
        style={styles.web}
        source={{ html: DETECTOR_HTML, baseUrl: PAGE_BASE_URL }}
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

  return { status, error, element, detect, isReady }
}

const styles = StyleSheet.create({
  hidden: { position: "absolute", left: 0, top: 0, width: 1, height: 1, opacity: 0 },
  web: { width: 1, height: 1 },
})
