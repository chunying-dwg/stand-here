// Trang HTML chạy trong WebView ẩn thứ ba: nạp LiteRT.js (TFLite bản WASM của Google) và mô hình phân vùng DeepLabV3+ ADE20K 32 lớp (int8), nhận ảnh JPEG base64 từ app,
// trả về lưới nhãn (mỗi ô là chỉ số lớp) để engine biết đâu là nước, cây, tường, đâu là đất đứng được. Mọi tính toán ở trên máy; ảnh không rời điện thoại.
//
// Mã (WASM + JS, ~11 MB) và mô hình (~3,9 MB) tải qua mạng ở lần chạy đầu; mô hình được giữ trong Cache API của trang nếu WebView cho (chưa kiểm trên điện thoại).
// CSP chỉ cho trang nói chuyện với CDN mã và kho mô hình. Mô hình bị so mã băm SHA-256 đã ghim: tệp khác (kho đổi nội dung, trang lỗi HTML) thì báo lỗi chứ không chạy.
// Giấy phép: nxp/deeplabv3-ade20k-imx ghi mã MIT, trọng số Apache-2.0 (MODEL_LICENSE trong kho; dữ liệu huấn luyện ADE20K có điều khoản riêng, chưa rà); LiteRT.js là Apache-2.0.
// Xem docs/DESIGN.md.

import { SEGMENT_MATH_SOURCE } from "./segment-math"

/**
 * Phiên bản ghim cứng. Gói `+esm` của jsDelivr tự trỏ tới `@litertjs/wasm-utils@<cùng phiên bản>` (đã kiểm: 2.6.0), nên cả hai đi cùng nhau.
 * Chạy WASM một luồng (WebView không có SharedArrayBuffer): thư viện tự chọn `litert_wasm_internal` khi trang không cô lập chéo nguồn (đã thử trong Chrome).
 */
export const LITERT_VERSION = "2.6.0"
export const CDN_HOST = "https://cdn.jsdelivr.net"
export const LITERT_ESM = `${CDN_HOST}/npm/@litertjs/core@${LITERT_VERSION}/+esm`
export const LITERT_WASM = `${CDN_HOST}/npm/@litertjs/core@${LITERT_VERSION}/wasm/`
export const MODEL_HOST = "https://huggingface.co"
/** Hugging Face chuyển hướng tải tệp lớn sang CDN riêng (tên máy chủ đổi theo vùng), nên CSP phải cho cả nhóm `*.hf.co` (giống trang độ sâu). */
export const MODEL_CDN_HOSTS = "https://*.hf.co"
export const MODEL_URL = `${MODEL_HOST}/nxp/deeplabv3-ade20k-imx/resolve/main/assets/quantized_tflite_model/deeplabv3plus_mobilenet_edgetpuv2_xs_fused_quant.tflite`
/** Độ dài và SHA-256 của tệp ở `MODEL_URL` (đo ngày 2026-12-14; trùng mã băm LFS do Hugging Face công bố và với tệp đã dùng ở prototype/). */
export const MODEL_BYTES = 3934592
export const MODEL_SHA256 = "b76bb2b5895b922868b5b7a20225f37a182ec796878b1242400761deecd2e6e1"
/** Gốc giả cho `baseUrl` của WebView: tên miền `.invalid` không bao giờ phân giải được, nên trang không thể nạp gì từ đó. */
export const PAGE_BASE_URL = "https://stand-here.invalid/"

const CSP = [
  "default-src 'none'",
  `script-src 'unsafe-inline' 'wasm-unsafe-eval' ${CDN_HOST}`,
  `connect-src ${CDN_HOST} ${MODEL_HOST} ${MODEL_CDN_HOSTS}`,
  "img-src data: blob:",
  // Không nằm trong nhóm mà default-src bao phủ: thiếu hai dòng này thì form POST tới nơi lạ lọt qua.
  "form-action 'none'",
  "base-uri 'none'",
].join("; ")

const SCRIPT = `
const LITERT_ESM = ${JSON.stringify(LITERT_ESM)}
const LITERT_WASM = ${JSON.stringify(LITERT_WASM)}
const MODEL = ${JSON.stringify(MODEL_URL)}
const MODEL_BYTES = ${MODEL_BYTES}
const MODEL_SHA256 = ${JSON.stringify(MODEL_SHA256)}
const CACHE_NAME = "stand-here-models-v1"
const post = (message) => window.ReactNativeWebView.postMessage(JSON.stringify(message))
const describe = (error) => String(error instanceof Error ? error.message : error).slice(0, 200)
${SEGMENT_MATH_SOURCE}
const started = performance.now()
let litert = null
let model = null
let failure = null

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("")
}

// Sai độ dài / mã băm: tệp tải về không phải tệp đã ghim. Đánh dấu "không thử lại" để app không tải lại mãi.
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
  if (!response.ok) throw new Error("không tải được mô hình phân vùng: HTTP " + response.status)
  const bytes = await verified(new Uint8Array(await response.arrayBuffer()))
  if (cache !== null) await cache.put(MODEL, new Response(bytes.slice())).catch(() => undefined)
  return bytes
}

const ready = (async () => {
  litert = await import(LITERT_ESM)
  await litert.loadLiteRt(LITERT_WASM)
  const bytes = await loadModel()
  model = await litert.loadAndCompile(bytes, { accelerator: "wasm" })
  post({ type: "ready", ms: Math.round(performance.now() - started) })
})().catch((error) => {
  failure = describe(error)
  post({ type: "error", id: null, message: failure, retry: !(error instanceof IntegrityError) })
})

window.standHere = {
  segment: async (id, base64, gw, gh) => {
    try {
      await ready
      if (model === null) throw new Error(failure ?? "bộ phân vùng chưa sẵn sàng")
      if (!Number.isInteger(gw) || !Number.isInteger(gh) || gw < 1 || gh < 1 || gw > 512 || gh > 512) throw new Error("cỡ lưới không hợp lệ")
      const image = new Image()
      image.src = "data:image/jpeg;base64," + base64
      await image.decode()
      const canvas = document.createElement("canvas")
      canvas.width = MODEL_SIDE
      canvas.height = MODEL_SIDE
      const context = canvas.getContext("2d", { willReadFrequently: true })
      context.imageSmoothingQuality = "high"
      context.drawImage(image, 0, 0, MODEL_SIDE, MODEL_SIDE)
      const rgba = context.getImageData(0, 0, MODEL_SIDE, MODEL_SIDE).data
      const t0 = performance.now()
      const input = new litert.Tensor(toInt8Input(rgba, MODEL_SIDE), [1, MODEL_SIDE, MODEL_SIDE, 3])
      let outputs = []
      let result = null
      try {
        outputs = await model.run(input)
        result = await outputs[0].moveTo("wasm")
        const bytes = labelsToBytes(result.toTypedArray(), MODEL_SIDE, MODEL_SIDE, gw, gh)
        post({ type: "labels", id, ms: Math.round(performance.now() - t0), width: gw, height: gh, data: bytesToBase64(bytes) })
      } finally {
        // LiteRT.js không có bộ gom rác cho tensor: không xóa thì mỗi lần chạy rò bộ nhớ WASM. moveTo có thể trả lại chính tensor đầu ra, nên kiểm "deleted" trước khi xóa.
        input.delete()
        if (result !== null && !result.deleted) result.delete()
        for (const tensor of outputs) if (!tensor.deleted) tensor.delete()
      }
    } catch (error) {
      post({ type: "error", id, message: describe(error) })
    }
  },
}
`

export const SEGMENT_HTML = `<!doctype html>
<html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"></head>
<body><script type="module">${SCRIPT}</script></body></html>`
