# StandHere

App Expo + React Native: mở camera toàn màn hình, phân tích cảnh ngay trên máy, vẽ một khung chữ nhật chỉ chỗ nên đứng khi chụp ảnh người (khung đổi theo góc máy, kiểu khung toàn thân / nửa người / chân dung và quy tắc bố cục 1/2, 1/3, tỷ lệ vàng, kèm vài dòng nhắc), và có nút chụp để lưu ảnh vào thư viện ảnh (chỉ xin quyền ghi, không đọc ảnh của bạn).

- Thiết kế, thuật toán, và **những gì đã / chưa kiểm chứng**: [docs/DESIGN.md](docs/DESIGN.md)
- Engine thuần TypeScript: `src/engine/` (có test)
- Trang demo trình duyệt: `bun run demo`
- App: `bun run start`
- Mô hình chạy thưa + bù chuyển động cho video: `src/scene/`, số đo ở mục 9 "Chạy trên video"
- Bộ ảnh có đáp án để chấm gợi ý bằng nhãn của người: `prototype/eval/README.md`
- Thử pipeline YOLO-seg + Depth + đường thẳng (OpenCV) trên máy tính: `prototype/` (xem mục 9 của tài liệu thiết kế)

Trạng thái: v0.1, chưa chạy trên điện thoại thật. Xem mục 4 của tài liệu thiết kế.
