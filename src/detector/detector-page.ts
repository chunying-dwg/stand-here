// Trang HTML chạy trong WebView (react-native-webview, có sẵn trong Expo Go): nạp MediaPipe Tasks Vision (WASM) và mô hình EfficientDet-Lite0,
// nhận ảnh JPEG base64 từ app, trả về khung của những người trong ảnh. Mọi tính toán ở trên máy; ảnh không rời điện thoại.
//
// Mã (WASM + JS) và mô hình được tải qua mạng ở lần chạy đầu (khoảng 16 MB), trình duyệt của WebView giữ cache cho các lần sau.
// CSP chỉ cho trang nói chuyện với đúng hai máy chủ đó: nếu mã tải về bị đánh tráo thì nó vẫn không có đường gửi ảnh ra chỗ khác.
// Giấy phép: mã MediaPipe là Apache-2.0; mô hình EfficientDet-Lite0 ghi Apache-2.0 ở trang Hugging Face của litert-community
// (chưa đối chiếu được với model card gốc của Google); dữ liệu huấn luyện COCO có điều khoản riêng chưa đọc. Xem docs/DESIGN.md mục 8.

/** Phiên bản ghim cứng: đổi phải thử lại cả hai (vision_bundle và wasm luôn đi cùng một phiên bản). */
export const MEDIAPIPE_VERSION = "1.4.0"
export const CDN_HOST = "https://cdn.jsdelivr.net"
export const MODEL_HOST = "https://storage.googleapis.com"
export const MEDIAPIPE_BASE = `${CDN_HOST}/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}`
export const MODEL_URL = `${MODEL_HOST}/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite`
/** Gốc giả cho `baseUrl` của WebView: tên miền `.invalid` không bao giờ phân giải được, nên trang không thể nạp gì từ đó. */
export const PAGE_BASE_URL = "https://stand-here.invalid/"

const CSP = [
  "default-src 'none'",
  `script-src 'unsafe-inline' 'wasm-unsafe-eval' ${CDN_HOST}`,
  `connect-src ${CDN_HOST} ${MODEL_HOST}`,
  "img-src data: blob:",
  "worker-src blob:",
  // Không nằm trong nhóm mà default-src bao phủ: thiếu hai dòng này thì form POST tới nơi lạ lọt qua (đã thử trong Chrome).
  "form-action 'none'",
  "base-uri 'none'",
].join("; ")

const SCRIPT = `
const CDN = ${JSON.stringify(MEDIAPIPE_BASE)}
const MODEL = ${JSON.stringify(MODEL_URL)}
const post = (message) => window.ReactNativeWebView.postMessage(JSON.stringify(message))
const describe = (error) => String(error instanceof Error ? error.message : error).slice(0, 200)
const clamp01 = (v) => Math.min(1, Math.max(0, v))
const started = performance.now()
let detector = null
let failure = null
const ready = (async () => {
  const vision = await import(CDN + "/vision_bundle.mjs")
  const files = await vision.FilesetResolver.forVisionTasks(CDN + "/wasm")
  detector = await vision.ObjectDetector.createFromOptions(files, {
    baseOptions: { modelAssetPath: MODEL, delegate: "CPU" },
    runningMode: "IMAGE",
    scoreThreshold: 0.3,
    maxResults: 10,
    categoryAllowlist: ["person"],
  })
  post({ type: "ready", ms: Math.round(performance.now() - started) })
})().catch((error) => {
  failure = describe(error)
  post({ type: "error", id: null, message: failure })
})
window.standHere = {
  detect: async (id, base64) => {
    try {
      await ready
      if (detector === null) throw new Error(failure ?? "bộ nhận diện chưa sẵn sàng")
      const image = new Image()
      image.src = "data:image/jpeg;base64," + base64
      await image.decode()
      const w = image.naturalWidth
      const h = image.naturalHeight
      const t0 = performance.now()
      const result = detector.detect(image)
      const people = []
      for (const d of result.detections) {
        const c = d.categories[0]
        const b = d.boundingBox
        if (!c || !b || c.categoryName !== "person") continue
        const x = clamp01(b.originX / w)
        const y = clamp01(b.originY / h)
        const bw = clamp01((b.originX + b.width) / w) - x
        const bh = clamp01((b.originY + b.height) / h) - y
        if (bw > 0.001 && bh > 0.001) people.push({ box: { x, y, w: bw, h: bh }, score: clamp01(c.score) })
      }
      post({ type: "result", id, ms: Math.round(performance.now() - t0), people })
    } catch (error) {
      post({ type: "error", id, message: describe(error) })
    }
  },
}
`

export const DETECTOR_HTML = `<!doctype html>
<html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"></head>
<body><script type="module">${SCRIPT}</script></body></html>`
