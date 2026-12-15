// Trang HTML chạy trong WebView ẩn thứ hai: nạp onnxruntime-web (WASM) và mô hình Depth Anything V2 small (bản int8), nhận ảnh JPEG base64 từ app,
// trả về lưới "độ gần" (số càng lớn càng gần camera) cho engine. Mọi tính toán ở trên máy; ảnh không rời điện thoại.
//
// Mã (WASM + JS, ~15 MB) và mô hình (~27 MB) tải qua mạng ở lần chạy đầu; mô hình được giữ trong Cache API của trang nếu WebView cho (chưa kiểm trên điện thoại).
// CSP chỉ cho trang nói chuyện với CDN mã và kho mô hình. Mô hình bị so mã băm SHA-256 đã ghim: tệp khác (kho đổi nội dung, trang lỗi HTML) thì báo lỗi chứ không chạy.
// Giấy phép: onnx-community/depth-anything-v2-small ghi Apache-2.0 (thẻ mô hình, chưa đối chiếu với kho gốc); onnxruntime-web là MIT. Xem docs/DESIGN.md.

import { DEPTH_MATH_SOURCE } from "./depth-math"

/**
 * Phiên bản ghim cứng: `ort.wasm.min.mjs` và các tệp `ort-wasm-simd-threaded.*` luôn đi cùng một phiên bản.
 * ĐỪNG hạ xuống dưới 1.24: bản 1.20.1 và 1.22.0 không nạp được mô hình int8 ("Could not find an implementation for ConvInteger") — đã thử trong Chrome thật;
 * 1.24.3 và 1.31.1 chạy được, cùng tốc độ (~1,2 s một lần trên Mac). `depth-page.test.ts` giữ ngưỡng này.
 */
export const ORT_VERSION = "1.31.1"
export const CDN_HOST = "https://cdn.jsdelivr.net"
export const ORT_BASE = `${CDN_HOST}/npm/onnxruntime-web@${ORT_VERSION}/dist`
export const MODEL_HOST = "https://huggingface.co"
/** Hugging Face chuyển hướng tải tệp lớn sang CDN riêng (tên máy chủ đổi theo vùng: `us.aws.cdn.hf.co`, `cas-bridge.xethub.hf.co`…), nên CSP phải cho cả nhóm `*.hf.co`. */
export const MODEL_CDN_HOSTS = "https://*.hf.co"
export const MODEL_URL = `${MODEL_HOST}/onnx-community/depth-anything-v2-small/resolve/main/onnx/model_int8.onnx`
/** Độ dài và SHA-256 của tệp ở `MODEL_URL` (đo ngày 2026-12-14; trùng với tệp dùng trong prototype/). */
export const MODEL_BYTES = 27258801
export const MODEL_SHA256 = "01aa7a23de3f4a0ee1a2bb9997e6918104c85a9f95dea46d27b9b3fb0c6b9001"
/** Gốc giả cho `baseUrl` của WebView: tên miền `.invalid` không bao giờ phân giải được, nên trang không thể nạp gì từ đó. */
export const PAGE_BASE_URL = "https://stand-here.invalid/"

const CSP = [
  "default-src 'none'",
  `script-src 'unsafe-inline' 'wasm-unsafe-eval' ${CDN_HOST}`,
  `connect-src ${CDN_HOST} ${MODEL_HOST} ${MODEL_CDN_HOSTS}`,
  "img-src data: blob:",
  // Không nằm trong nhóm mà default-src bao phủ: thiếu hai dòng này thì form POST tới nơi lạ lọt qua (đã thử trong Chrome với trang nhận diện người).
  "form-action 'none'",
  "base-uri 'none'",
].join("; ")

const SCRIPT = `
const ORT_BASE = ${JSON.stringify(ORT_BASE)}
const MODEL = ${JSON.stringify(MODEL_URL)}
const MODEL_BYTES = ${MODEL_BYTES}
const MODEL_SHA256 = ${JSON.stringify(MODEL_SHA256)}
const CACHE_NAME = "stand-here-models-v1"
const post = (message) => window.ReactNativeWebView.postMessage(JSON.stringify(message))
const describe = (error) => String(error instanceof Error ? error.message : error).slice(0, 200)
${DEPTH_MATH_SOURCE}
const started = performance.now()
let session = null
let ort = null
let failure = null

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("")
}

// Sai độ dài / mã băm: tệp tải về không phải tệp đã ghim. Đánh dấu "không thử lại" để app không tải lại 27 MB mãi.
class IntegrityError extends Error {}

async function verified(bytes) {
  if (bytes.byteLength !== MODEL_BYTES) throw new IntegrityError("mô hình sai độ dài: " + bytes.byteLength)
  if ((await sha256Hex(bytes)) !== MODEL_SHA256) throw new IntegrityError("mô hình sai mã băm SHA-256")
  return bytes
}

// Lần đầu tải qua mạng rồi cất vào Cache API; lần sau lấy từ đó (WebView không cho dùng Cache API thì lần nào cũng tải). Cả hai đường đều bị so mã băm.
async function loadModel() {
  let cache = null
  try {
    cache = await caches.open(CACHE_NAME)
    const hit = await cache.match(MODEL)
    if (hit) return await verified(new Uint8Array(await hit.arrayBuffer()))
  } catch (error) {
    // Bản trong cache hỏng hoặc không đọc được: bỏ nó rồi tải lại từ mạng.
    if (cache !== null) await cache.delete(MODEL).catch(() => false)
  }
  const response = await fetch(MODEL)
  if (!response.ok) throw new Error("không tải được mô hình độ sâu: HTTP " + response.status)
  const bytes = await verified(new Uint8Array(await response.arrayBuffer()))
  if (cache !== null) await cache.put(MODEL, new Response(bytes.slice())).catch(() => undefined)
  return bytes
}

const ready = (async () => {
  ort = await import(ORT_BASE + "/ort.wasm.min.mjs")
  ort.env.wasm.wasmPaths = ORT_BASE + "/"
  // WebView không có SharedArrayBuffer (trang không được cô lập chéo nguồn) nên chỉ chạy một luồng, không dùng worker.
  ort.env.wasm.numThreads = 1
  ort.env.wasm.proxy = false
  const bytes = await loadModel()
  session = await ort.InferenceSession.create(bytes, { executionProviders: ["wasm"], graphOptimizationLevel: "all" })
  post({ type: "ready", ms: Math.round(performance.now() - started) })
})().catch((error) => {
  failure = describe(error)
  post({ type: "error", id: null, message: failure, retry: !(error instanceof IntegrityError) })
})

window.standHere = {
  estimate: async (id, base64, gw, gh) => {
    try {
      await ready
      if (session === null) throw new Error(failure ?? "bộ ước lượng độ sâu chưa sẵn sàng")
      if (!Number.isInteger(gw) || !Number.isInteger(gh) || gw < 1 || gh < 1 || gw > 512 || gh > 512) throw new Error("cỡ lưới không hợp lệ")
      const image = new Image()
      image.src = "data:image/jpeg;base64," + base64
      await image.decode()
      const size = inputSizeFor(image.naturalWidth / image.naturalHeight)
      const canvas = document.createElement("canvas")
      canvas.width = size.width
      canvas.height = size.height
      const context = canvas.getContext("2d", { willReadFrequently: true })
      context.imageSmoothingQuality = "high"
      context.drawImage(image, 0, 0, size.width, size.height)
      const rgba = context.getImageData(0, 0, size.width, size.height).data
      const t0 = performance.now()
      const input = new ort.Tensor("float32", toTensorData(rgba, size.width, size.height), [1, 3, size.height, size.width])
      const outputs = await session.run({ [session.inputNames[0]]: input })
      const result = outputs[session.outputNames[0]]
      const dims = result.dims
      const oh = dims[dims.length - 2]
      const ow = dims[dims.length - 1]
      const bytes = gridToBytes(result.data, ow, oh, gw, gh)
      post({ type: "depth", id, ms: Math.round(performance.now() - t0), width: gw, height: gh, data: bytesToBase64(bytes) })
    } catch (error) {
      post({ type: "error", id, message: describe(error) })
    }
  },
}
`

export const DEPTH_HTML = `<!doctype html>
<html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"></head>
<body><script type="module">${SCRIPT}</script></body></html>`
