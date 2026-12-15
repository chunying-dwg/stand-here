#!/bin/sh
# Tải 8 ảnh mẫu công khai (ví dụ của transformers.js) về prototype/images/. Chỉ để thử nghiệm cục bộ, không đưa vào kho mã.
set -eu
cd "$(dirname "$0")"
mkdir -p images
for f in beach.png house.jpg airport.jpg city-streets.jpg moraine-lake.png new-york.jpg football-match.jpg savanna.jpg; do
  curl -fsSL -o "images/$f" "https://huggingface.co/datasets/Xenova/transformers.js-docs/resolve/main/$f"
done
