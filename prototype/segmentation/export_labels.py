"""Xuất nhãn phân vùng thật của mô hình ADE20K 32 lớp thành fixture cho test của engine.

Mô hình: nxp/deeplabv3-ade20k-imx (DeepLabV3+ MobileNetEdgeTPUV2-XS, int8 TFLite, trọng số Apache-2.0).
Vào 512×512×3 int8 (RGB − 128); ra (1,512,512) float32 là chỉ số lớp 0..31 (argmax đã gộp trong mô hình).

Chạy (cần python3 + `pip install ai-edge-litert numpy pillow`):
  python3 export_labels.py <deeplab32.tflite> <TÊN_HẰNG> <ảnh hoặc thư mục>... > <tệp .ts>
  # 8 ảnh mẫu:   ... ADE20K32_LABELS prototype/images > src/engine/fixtures/ade20k32-labels.ts
  # 4 ảnh Commons (id trong prototype/eval/data/manifest.json), mỗi ảnh là tệp frames/<id>.jpg:
  #              ... ADE20K32_EVAL_LABELS <4 tệp> > src/engine/fixtures/ade20k32-eval-labels.ts
Mỗi ảnh được thu về 64×64 bằng cách lấy điểm giữa mỗi ô 8×8 (nearest), mỗi nhãn là một ký tự base-32.
"""
import glob
import os
import sys

import numpy as np
from ai_edge_litert.interpreter import Interpreter
from PIL import Image

ALPHABET = "0123456789abcdefghijklmnopqrstuv"
SIZE = 64

model_path, const_name, sources = sys.argv[1], sys.argv[2], sys.argv[3:]
paths = []
for source in sources:
    paths += sorted(glob.glob(os.path.join(source, "*"))) if os.path.isdir(source) else [source]
itp = Interpreter(model_path=model_path, num_threads=4)
itp.allocate_tensors()
inp = itp.get_input_details()[0]
out = itp.get_output_details()[0]

print("// Tạo bởi prototype/segmentation/export_labels.py — đừng sửa tay.")
print("// Nhãn THẬT của mô hình (nxp/deeplabv3-ade20k-imx), 64×64, mỗi ký tự là một lớp (base-32). Chỉ lưu nhãn, không lưu ảnh.")
print(f"export const {const_name}: Readonly<Record<string, string>> = {{")
for path in paths:
    im = Image.open(path).convert("RGB").resize((512, 512), Image.BILINEAR)
    x = (np.asarray(im).astype(np.int16) - 128).astype(np.int8)[None]
    itp.set_tensor(inp["index"], x)
    itp.invoke()
    y = itp.get_tensor(out["index"]).reshape(512, 512).astype(np.int32)
    step = 512 // SIZE
    small = y[step // 2 :: step, step // 2 :: step][:SIZE, :SIZE]
    text = "".join(ALPHABET[int(v)] for v in small.reshape(-1))
    name = os.path.splitext(os.path.basename(path))[0]
    print(f'  "{name}": "{text}",')
print("}")
