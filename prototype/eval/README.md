# Bộ ảnh có đáp án

Mục đích: trả lời câu hỏi mà test tổng hợp không trả lời được, **"khung engine gợi ý có đúng chỗ người chụp muốn không, và mỗi khối của sơ đồ (YOLO-seg, độ sâu, đường thẳng) có làm nó tốt hơn không?"**

> **Chưa có nhãn nào.** Mọi thứ dưới đây là dụng cụ đo đã dựng và kiểm tra; chưa có con số nào về chất lượng của engine. "Đáp án" phải do người gán: mô hình tự nhận xét không phải đáp án.

## Quy trình

```bash
cd prototype
bun run eval/fetch-commons.ts [--dry-run]       # ứng viên từ Wikimedia Commons (đã tải 110 ảnh)
bun run eval/ingest.ts [--scene "phố"] ảnh…     # thêm ảnh tự chụp (nên làm, xem "Giới hạn")
bun run eval/build-cache.ts [--force]           # chạy YOLO-seg + độ sâu + OpenCV một lần, lưu vào data/cache/
bun run eval/annotate/serve.ts [--port 4190]    # công cụ gán nhãn: http://127.0.0.1:4190/
bun run eval/score.ts [--annotator An] [--sheets ra]
bun test eval                                   # kiểm tra dụng cụ đo (không cần trình duyệt)
PLAYWRIGHT_FROM=<package.json có playwright> node eval/annotate/e2e.mjs   # thử công cụ gán nhãn trong Chromium, dữ liệu tạm
```

## Gán nhãn

Mở công cụ, nhập tên. Mỗi ảnh là khung dọc 3:4, đúng khung engine nhìn thấy. **Hình dung bạn sắp chụp một người đứng trong cảnh này (cả người, từ đầu tới chân)**, rồi:

- **Tốt** (phím `G`): kéo chuột vẽ vùng mà người đứng đó thì ảnh đẹp. Vẽ cả đoạn được phép đứng, không cần vừa khít một người.
- **Xấu** (phím `B`): vùng không nên đứng (đè lên cột, cửa, vùng cháy sáng, vật cản).
- **Không có chỗ nào đẹp** (`N`): cảnh không có chỗ nào đứng được. Khi đó engine *nên* báo độ tin cậy thấp (app khuyên xoay máy).
- **Loại ảnh này** (`X`): không dùng được (tranh, hoa văn, cận cảnh, bầu trời sao, không phải cảnh để chụp người…).

Công cụ **cố ý không hiện gợi ý của máy** để bạn không bị ảnh hưởng. Đừng chạy `score.ts` rồi mới gán tiếp: số liệu sẽ làm bạn gán theo máy. Tự lưu sau 0,5 giây; tải lại trang vẫn còn. Mỗi người một tệp `data/labels/<tên>.json`.

Ước lượng: khoảng 1 phút mỗi ảnh. Nên có **ít nhất hai người gán** để đo độ đồng thuận (`score.ts` in "Đồng thuận"): nếu hai người không đồng ý với nhau thì không có đáp án nào để chấm engine.

## Cách chấm

Với mỗi ảnh, engine (chạy lại mỗi lần chấm, vài ms) đề xuất một khung. Khung **đúng chỗ** khi ≥ 70% diện tích nằm trong vùng Tốt và ≤ 20% nằm trong vùng Xấu (rơi vào vùng Xấu thì thua dù phần lớn nằm trong vùng Tốt). Hai ngưỡng này là lựa chọn của tôi, chưa được kiểm chứng; đổi ở `metrics.ts`.

Năm cấu hình so với nhau, mỗi cấu hình thêm một khối của sơ đồ:

| Cấu hình | Dùng |
|---|---|
| `center` | luôn đặt người chính giữa (mốc "không biết gì") |
| `luma` | độ sáng và biên cạnh (engine v0.1) |
| `luma+occ` | + chiếm chỗ từ YOLO-seg |
| `luma+occ+depth` | + độ sâu (Depth Anything V2 small int8, 252 px) |
| `full` | + đường thẳng (OpenCV Canny + Hough) |

Báo cáo gồm: tỉ lệ đúng chỗ kèm khoảng tin cậy Wilson 95%; mức may rủi (đặt khung ngẫu nhiên trong tập ứng viên của engine thì bao nhiêu % ảnh "đúng"); số ảnh rơi vào vùng xấu; ảnh "không có chỗ đẹp" mà engine có chịu thừa nhận không; ảnh có chỗ đẹp mà engine khuyên xoay máy (báo nhầm); so từng cấu hình với `luma` bằng McNemar chính xác; chia theo loại cảnh. `--sheets <thư mục>` vẽ ảnh các ca `full` trượt (xanh lá = Tốt, đỏ = Xấu, xanh dương = khung của `full`, vàng nét đứt = khung của `luma`).

**Đọc kết quả cho đúng:**
- Dưới 30 ảnh có chỗ đẹp, báo cáo tự cảnh báo "chỉ để thử máy". Khoảng tin cậy Wilson lúc đó rất rộng (6/6 đúng vẫn chỉ cho cận dưới ≈ 61%).
- Bốn phép so với `luma` **chưa hiệu chỉnh đa phép thử**; p nhỏ lẻ tẻ có thể là may rủi.
- Nếu `luma` đã ở mức may rủi, chưa cần bàn các khối thêm.
- Chỉnh trọng số bằng chính tập đang chấm là tự chấm bài mình: chỉ làm khi đã tách một tập giữ riêng (khoảng 40–60 ảnh có nhãn trở lên), và đo lại trên tập giữ riêng đó.

## Dữ liệu

```
data/manifest.json   danh sách ảnh: nguồn, giấy phép, tác giả, URL     (theo dõi bằng git)
data/labels/*.json   nhãn của từng người gán                          (theo dõi bằng git)
data/frames/*.jpg    ảnh 480×640 đã dựng về khung 3:4                  (bỏ qua: không đưa lại ảnh người khác vào kho)
data/cache/*.json    kết quả các khối học máy                         (bỏ qua: dựng lại bằng build-cache)
```

Bộ Commons hiện có: **110 ảnh, 72 tác giả (tối đa 3 ảnh mỗi người)**, JPEG, rộng ≥ 800 px, dọc hoặc gần vuông, giấy phép mở (CC0, public domain, CC BY, CC BY-SA). Loại cảnh theo truy vấn: trong nhà 24, tường 18, phố 18, điểm tham quan 17, công viên 12, cửa và cửa sổ 12, thiên nhiên 9. `build-cache` chạy hết 110 ảnh không lỗi, 41,7 giây (Mac M1, CPU, khoảng 0,38 s mỗi ảnh gồm cả ba mô hình). Ảnh dùng để đánh giá nội bộ; nếu sau này công bố kết quả hay ảnh, `manifest.json` đã có tác giả và giấy phép để ghi công (CC BY / BY-SA đòi ghi công, BY-SA còn đòi chia sẻ tương tự).

## Giới hạn (đọc trước khi tin số liệu)

- **Bộ Commons lệch.** Nhìn bằng mắt: phần lớn là ảnh kiến trúc, phố cổ và phong cảnh do người chụp giỏi, bố cục chuẩn; **khoảng một phần ba không dùng được** cho việc đặt người (tranh tường, gạch men hoa văn, đàn guitar, bình hoa, hạt muối, bầu trời sao, cầu chụp phơi sáng, đường chân trời thành phố). Con số "khoảng một phần ba" là ước lượng khi xem bản xem nhanh, chưa đếm. Người gán dùng "Loại ảnh này" cho các ảnh đó, nên số ảnh được chấm sẽ ít hơn 110. Ngược lại, hầu như không có cảnh đông người hay nền lộn xộn như ảnh chụp bạn bè thật; chỉ có vài ảnh có người sẵn trong khung (ví dụ ảnh 72, 78).
- **Ảnh tự chụp bằng điện thoại, đúng nơi bạn sẽ chụp người, là thước đo tốt hơn** (`ingest.ts`). Nên có ít nhất 30 ảnh như vậy. Lưu ý: `ingest.ts` ghi **tên tệp gốc** vào `manifest.json` (được theo dõi bằng git); đổi tên tệp trước nếu tên có thông tin riêng tư, và đừng đưa kho lên nơi công khai khi `data/frames/` có ảnh có người.
- **Vùng Tốt/Xấu do người vẽ bằng ý định** ("nếu một người đứng đó"). Không có người thật đứng trong ảnh, nên đây là phán đoán thẩm mỹ chứ không phải dữ liệu đo.
- Mới chạy trên máy tính. Không nói gì về điện thoại thật (tốc độ, nhiệt độ, bản OpenCV native khác bản WASM).
- Công cụ gán nhãn đã được thử bằng Playwright (`annotate/e2e.mjs`, 19 kiểm tra) trên dữ liệu tạm, chưa có người thật gán lâu dài, chưa thử trên màn hình cảm ứng.
