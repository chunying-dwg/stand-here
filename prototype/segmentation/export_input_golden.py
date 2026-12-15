"""Xuất dữ liệu mẫu để kiểm tiền xử lý ảnh của bộ phân vùng native (src/segment/native-segment-math.ts).

Mỗi ảnh được cắt giữa 3:4, thu về 240×320 và nén JPEG chất lượng 0,8 (giống ảnh trung gian của app), rồi tính đầu vào int8 của mô hình
bằng đúng cách đã dùng để xác nhận bảng lớp (PIL BILINEAR lên 512×512, RGB − 128, như export_labels.py). Chỉ lưu mỗi điểm thứ 16 theo cả hai chiều.

Chạy (cần python3 + `pip install pillow numpy`):
  python3 export_input_golden.py <ảnh>... > src/segment/fixtures/native-golden.ts
"""
import base64
import io
import os
import sys

import numpy as np
from PIL import Image

STEP = 16
SIDE = 512

print("// Tạo bởi prototype/segmentation/export_input_golden.py — đừng sửa tay.")
print("// Mỗi mục: ảnh JPEG 240×320 (base64) và đầu vào int8 mong đợi của mô hình, lấy mỗi điểm thứ 16 (32×32×3 giá trị, thứ tự NHWC).")
print("export const NATIVE_INPUT_GOLDEN: Readonly<Record<string, { readonly jpeg: string; readonly input: readonly number[] }>> = {")
for path in sys.argv[1:]:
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
    decoded = Image.open(io.BytesIO(jpeg)).convert("RGB").resize((SIDE, SIDE), Image.BILINEAR)
    x = (np.asarray(decoded).astype(np.int16) - 128).astype(np.int8)
    sample = x[STEP // 2 :: STEP, STEP // 2 :: STEP, :]
    name = os.path.splitext(os.path.basename(path))[0]
    values = ",".join(str(int(v)) for v in sample.reshape(-1))
    print(f'  "{name}": {{ jpeg: "{base64.b64encode(jpeg).decode()}", input: [{values}] }},')
print("}")
