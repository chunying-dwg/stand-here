# Mô hình đóng gói sẵn trong app

Hai mô hình nằm trong gói app và được nạp bằng `require(...)` qua `react-native-fast-tflite`: **app không tải mô hình nào qua mạng**.
Độ dài và SHA-256 bên dưới được `src/native/bundled-models.test.ts` kiểm; đổi tệp thì phải đổi cả hai chỗ.

| Tệp | Dùng cho | Byte | SHA-256 | Nguồn | Giấy phép (chưa rà hết) |
|---|---|---:|---|---|---|
| `deeplabv3-ade20k32-int8.tflite` | phân vùng (nước, đất, tường…) | 3934592 | `b76bb2b5895b922868b5b7a20225f37a182ec796878b1242400761deecd2e6e1` | huggingface.co/nxp/deeplabv3-ade20k-imx (`assets/quantized_tflite_model/deeplabv3plus_mobilenet_edgetpuv2_xs_fused_quant.tflite`) | mã MIT, trọng số Apache-2.0; dữ liệu ADE20K có điều khoản riêng |
| `efficientdet-lite0-person-int8.tflite` | nhận diện người | 4563519 | `2e04c53bfeac0ac2a30c057c7e2a777594ce39baaac35a92f74fb1e8c4fc4e0b` | tfhub.dev/tensorflow/lite-model/efficientdet/lite0/detection/metadata/1 | Apache-2.0 (theo trang mô hình); dữ liệu COCO có điều khoản riêng |

Vào / ra của từng mô hình, và cách xác nhận: xem đầu `src/segment/native-segment-math.ts` và `src/detector/native-detector-math.ts`.
Dữ liệu mẫu để đối chiếu tiền xử lý do `prototype/segmentation/export_input_golden.py` và `export_detector_golden.py` tạo.

Mô hình độ sâu (Depth Anything V2) **chưa** đóng gói: đang tắt (`DEPTH_ENABLED` trong `src/depth/depth-estimator.tsx`).
