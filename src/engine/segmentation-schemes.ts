// Bảng ánh xạ lớp → loại nền của từng mô hình đã thử. Mỗi mô hình một bảng; engine không biết mô hình nào đang chạy.

import type { SegmentationScheme } from "./segmentation"

/**
 * nxp/deeplabv3-ade20k-imx: DeepLabV3+ MobileNetEdgeTPUV2-XS, int8, 3,9 MB; ADE20K rút còn 32 lớp.
 * Thẻ mô hình KHÔNG công bố tên 32 lớp. Các chỉ số dưới đây suy ra bằng cách NHÌN kết quả tô màu trên 8 ảnh mẫu
 * (id 5 là hàng cây và rừng thông, 17 là dãy núi, 22 là hồ, 27 là sông ở New York) — chưa đối chiếu với danh sách chính thức.
 *
 * Không có lớp cột điện: ADE20K 32 lớp không giữ lớp "pole", nên mô hình này không bao giờ báo `pole`.
 *
 * Lớp đứng được (`standable`): 4 sàn / thảm / bậc thang, 7 đường và lối lát, 10 cỏ, 12 vỉa hè, 14 đất và cát, 29 thảm trải, 30 bãi cỏ.
 * Các chỉ số này tôi xác nhận bằng mắt trên 6 ảnh có tỉ lệ lớp lớn nhất trong 110 ảnh Commons của bộ đánh giá (không chỉ 8 ảnh mẫu).
 * Nhãn vẫn nhiễu: hoa văn gạch bị gọi là sàn, tinh thể muối bị gọi là cỏ; mô hình không biết "đứng được" mà chỉ gọi tên lớp.
 *
 * Lớp cửa (`openings`): 9 cửa sổ, 15 cửa ra vào. Xác nhận bằng mắt trên 153 ảnh thật (tô đè hai lớp này): đúng với cửa sổ, cửa chớp, cửa vòm, cửa gỗ; nhiễu ở tranh / khung ảnh treo tường
 * (bị gọi là cửa sổ hoặc cửa) và vài mảng sương trên cầu. Không có lớp vòm, cổng, hay khung bằng cành cây. Trong 21 cảnh ngoài trời chỉ có 0 cảnh có cửa ≥ 3% diện tích;
 * trong 22 ảnh quán cà phê có 4 (cửa sổ) và 1 (cửa): bố cục "khung trong khung" chủ yếu dùng được trong nhà và trước toà nhà.
 *
 * Cố ý bỏ lớp 18 (có vẻ là "plant") vì chưa thấy nó xuất hiện đủ lớn trong ảnh mẫu nào để biết nó là bụi cây hay thứ khác.
 */
export const DEEPLAB_ADE20K_32: SegmentationScheme = {
  name: "deeplabv3-ade20k-imx (32 lớp)",
  kinds: { 5: "tree", 17: "mountain", 22: "water", 27: "water" },
  standable: [4, 7, 10, 12, 14, 29, 30],
  openings: [9, 15],
}
