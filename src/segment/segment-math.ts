// Phần tính toán của trang phân vùng (chạy trong WebView): tiền xử lý ảnh cho mô hình và đưa đầu ra về lưới nhãn cho engine.
// Viết bằng JS thuần và để dưới dạng CHUỖI, vì trang HTML phải nhúng đúng đoạn mã này; test nạp chính chuỗi đó (`new Function`) nên cái được kiểm là cái được chạy
// (cùng cách với depth-math.ts).
// Mô hình: nxp/deeplabv3-ade20k-imx (DeepLabV3+ MobileNetEdgeTPUV2-XS, int8 TFLite). Vào 512×512×3 int8 (RGB − 128), ra (1,512,512) float32 là chỉ số lớp 0..31
// (argmax đã gộp trong mô hình). Cách tiền xử lý giống `prototype/segmentation/export_labels.py` (ảnh bị kéo giãn về 512×512, không giữ tỉ lệ), vì bảng lớp của engine
// được xác nhận bằng mắt trên đúng kết quả đó.

/** Cạnh vuông đầu vào của mô hình. */
export const MODEL_SIDE = 512

/** Số lớp của mô hình: chỉ số ngoài khoảng này (đầu ra hỏng) được đổi về lớp 0, lớp không ánh xạ nên không bao giờ thành "đứng được". */
export const NUM_CLASSES = 32

export const SEGMENT_MATH_SOURCE = `
const MODEL_SIDE = ${MODEL_SIDE}
const NUM_CLASSES = ${NUM_CLASSES}

// RGBA (side×side, mỗi điểm 4 byte) -> int8 NHWC (side*side*3): RGB trừ 128, đúng đầu vào của mô hình lượng tử hóa.
function toInt8Input(rgba, side) {
  const plane = side * side
  if (rgba.length < plane * 4) throw new Error("ảnh có " + rgba.length + " byte, cần " + plane * 4)
  const out = new Int8Array(plane * 3)
  for (let i = 0; i < plane; i++) {
    out[i * 3] = rgba[i * 4] - 128
    out[i * 3 + 1] = rgba[i * 4 + 1] - 128
    out[i * 3 + 2] = rgba[i * 4 + 2] - 128
  }
  return out
}

// Đầu ra thô sw×sh (mỗi ô là chỉ số lớp, dạng số thực) -> lưới nhãn gw×gh, mỗi ô một byte: lấy điểm GIỮA ô (không làm mượt, vì trung bình nhãn là vô nghĩa).
function labelsToBytes(labels, sw, sh, gw, gh) {
  if (labels.length !== sw * sh) throw new Error("đầu ra có " + labels.length + " ô, cần " + sw + "×" + sh)
  const out = new Uint8Array(gw * gh)
  for (let y = 0; y < gh; y++) {
    const sy = Math.min(sh - 1, Math.floor(((y + 0.5) * sh) / gh))
    for (let x = 0; x < gw; x++) {
      const sx = Math.min(sw - 1, Math.floor(((x + 0.5) * sw) / gw))
      const v = Math.round(labels[sy * sw + sx])
      out[y * gw + x] = v >= 0 && v < NUM_CLASSES ? v : 0
    }
  }
  return out
}

function bytesToBase64(bytes) {
  let binary = ""
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}
`
