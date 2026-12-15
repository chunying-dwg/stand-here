"""Xuất dữ liệu mẫu để kiểm bộ nhận diện người native (src/detector/native-detector*.ts).

Mô hình: EfficientDet-Lite0 (int8, đã gắn hậu xử lý TFLite_Detection_PostProcess), vào uint8 [1,320,320,3] (RGB thô), ra: boxes [1,25,4] (ymin,xmin,ymax,xmax chuẩn hóa),
classes [1,25] (COCO 0-based, người = 0), scores [1,25], count [1]. Nguồn: tfhub.dev/tensorflow/lite-model/efficientdet/lite0/detection/metadata/1 (Apache-2.0).

Mỗi ảnh được cắt giữa 3:4, thu về 240×320 JPEG chất lượng 0,8 (giống ảnh trung gian của app), kéo giãn về 320×320 bằng PIL BILINEAR rồi cho chạy mô hình.
Lưu: JPEG, đầu vào lấy mỗi điểm thứ 16, và đầu ra thô của mô hình.

Chạy (cần python3 + `pip install ai-edge-litert numpy pillow`):
  python3 export_detector_golden.py <mô hình .tflite> <ảnh>... > src/detector/fixtures/native-golden.ts
"""
import base64
import io
import os
import sys

import numpy as np
from ai_edge_litert.interpreter import Interpreter
from PIL import Image

STEP = 16
SIDE = 320

itp = Interpreter(model_path=sys.argv[1])
itp.allocate_tensors()
inp = itp.get_input_details()[0]
outs = itp.get_output_details()

print("// Tạo bởi prototype/segmentation/export_detector_golden.py — đừng sửa tay.")
print("// Mỗi mục: ảnh JPEG 240×320 (base64), đầu vào uint8 mong đợi (mỗi điểm thứ 16, NHWC) và đầu ra thô của mô hình.")
print("export type DetectorGolden = {")
print("  readonly jpeg: string")
print("  readonly input: readonly number[]")
print("  readonly boxes: readonly number[]")
print("  readonly classes: readonly number[]")
print("  readonly scores: readonly number[]")
print("  readonly count: number")
print("}")
print("export const DETECTOR_GOLDEN: Readonly<Record<string, DetectorGolden>> = {")
for path in sys.argv[2:]:
    im = Image.open(path).convert("RGB")
    w, h = im.size
    if w * 4 > h * 3:
        nw = h * 3 // 4
        im = im.crop(((w - nw) // 2, 0, (w - nw) // 2 + nw, h))
    else:
        nh = w * 4 // 3
        im = im.crop((0, (h - nh) // 2, w, (h - nh) // 2 + nh))
    im = im.resize((240, 320), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=80)
    jpeg = buf.getvalue()
    x = np.asarray(Image.open(io.BytesIO(jpeg)).convert("RGB").resize((SIDE, SIDE), Image.BILINEAR), dtype=np.uint8)
    itp.set_tensor(inp["index"], x[None])
    itp.invoke()
    res = [itp.get_tensor(d["index"]) for d in outs]  # boxes, classes, scores, count (đúng thứ tự đầu ra của mô hình)
    sample = x[STEP // 2 :: STEP, STEP // 2 :: STEP, :]
    f = lambda a: ",".join(repr(round(float(v), 6)) for v in np.asarray(a).reshape(-1))
    name = os.path.splitext(os.path.basename(path))[0]
    print(f'  "{name}": {{')
    print(f'    jpeg: "{base64.b64encode(jpeg).decode()}",')
    print(f'    input: [{",".join(str(int(v)) for v in sample.reshape(-1))}],')
    print(f"    boxes: [{f(res[0])}],")
    print(f"    classes: [{f(res[1])}],")
    print(f"    scores: [{f(res[2])}],")
    print(f"    count: {int(res[3][0])},")
    print("  },")
print("}")
