// Phần tính toán của trang độ sâu (chạy trong WebView): tiền xử lý ảnh cho mô hình và đưa đầu ra về lưới độ gần cho engine.
// Viết bằng JS thuần và để dưới dạng CHUỖI, vì trang HTML phải nhúng đúng đoạn mã này; test nạp chính chuỗi đó (`new Function`) nên cái được kiểm là cái được chạy.
// (Nhúng `fn.toString()` của hàm TypeScript thì mã sau khi qua Metro/Babel có thể kèm hàm phụ trợ không tồn tại trong trang.)
// Cách tính giống `prototype/depth-run.ts` (đã đối chiếu mô hình với transformers.js: tương quan 0,9995): chuẩn hóa ImageNet, đầu ra min–max theo từng khung, trung bình theo ô.

/** Số điểm ảnh đầu vào của mô hình (252×336 cho ảnh 3:4): chi phí suy luận tỉ lệ theo số này (xem docs/DESIGN.md "Giảm chi phí khối độ sâu"). */
export const MODEL_INPUT_PIXELS = 252 * 336

/** Bội số mà Depth Anything V2 (ViT, patch 14) yêu cầu cho chiều rộng và chiều cao đầu vào. */
export const PATCH = 14

export const DEPTH_MATH_SOURCE = `
const MEAN = [0.485, 0.456, 0.406]
const STD = [0.229, 0.224, 0.225]
const PATCH = ${PATCH}
const MODEL_INPUT_PIXELS = ${MODEL_INPUT_PIXELS}

// Cỡ đầu vào cho ảnh có tỉ lệ rộng/cao = aspect: cùng số điểm ảnh với 252×336, cả hai chiều là bội của 14.
function inputSizeFor(aspect) {
  if (!Number.isFinite(aspect) || aspect <= 0) throw new Error("tỉ lệ ảnh không hợp lệ: " + aspect)
  const height = Math.max(PATCH, Math.round(Math.sqrt(MODEL_INPUT_PIXELS / aspect) / PATCH) * PATCH)
  const width = Math.max(PATCH, Math.round((height * aspect) / PATCH) * PATCH)
  return { width, height }
}

// RGBA (w×h, mỗi điểm 4 byte) -> CHW float32 đã chuẩn hóa theo ImageNet.
function toTensorData(rgba, w, h) {
  const plane = w * h
  if (rgba.length < plane * 4) throw new Error("ảnh có " + rgba.length + " byte, cần " + plane * 4)
  const out = new Float32Array(3 * plane)
  for (let i = 0; i < plane; i++) {
    for (let c = 0; c < 3; c++) out[c * plane + i] = (rgba[i * 4 + c] / 255 - MEAN[c]) / STD[c]
  }
  return out
}

function minMax(a) {
  let lo = Infinity
  let hi = -Infinity
  for (let i = 0; i < a.length; i++) {
    const v = a[i]
    if (v < lo) lo = v
    if (v > hi) hi = v
  }
  const range = hi - lo || 1
  const out = new Float32Array(a.length)
  for (let i = 0; i < a.length; i++) out[i] = (a[i] - lo) / range
  return out
}

// Trung bình theo ô (box filter) từ sw×sh xuống dw×dh.
function boxDownsample(src, sw, sh, dw, dh) {
  const out = new Float32Array(dw * dh)
  for (let y = 0; y < dh; y++) {
    const y0 = Math.floor((y * sh) / dh)
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * sh) / dh))
    for (let x = 0; x < dw; x++) {
      const x0 = Math.floor((x * sw) / dw)
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * sw) / dw))
      let sum = 0
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) sum += src[yy * sw + xx]
      out[y * dw + x] = sum / ((y1 - y0) * (x1 - x0))
    }
  }
  return out
}

// Đầu ra thô ow×oh (số càng lớn càng gần camera) -> lưới độ gần gw×gh, mỗi ô một byte (0 = xa nhất, 255 = gần nhất trong khung này).
function gridToBytes(output, ow, oh, gw, gh) {
  if (output.length !== ow * oh) throw new Error("đầu ra có " + output.length + " ô, cần " + ow + "×" + oh)
  const grid = boxDownsample(minMax(output), ow, oh, gw, gh)
  const bytes = new Uint8Array(grid.length)
  for (let i = 0; i < grid.length; i++) bytes[i] = Math.max(0, Math.min(255, Math.round(grid[i] * 255)))
  return bytes
}

function bytesToBase64(bytes) {
  let binary = ""
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}
`
