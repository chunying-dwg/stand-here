import { Platform } from "react-native"

// Phần xem trước và ảnh chụp phải cùng chiều thì khung gợi ý mới nằm đúng chỗ người dùng thấy.
// Trên điện thoại ta chỉ dùng camera sau: xem trước không bị lật, ảnh chụp cũng vậy.
// Trên web, expo-camera coi luồng không báo facingMode (webcam máy tính) là camera trước và CHỈ lật phần xem trước,
// nên phải lật cả ảnh chụp. Web ở đây là môi trường kiểm thử, không phải nền tảng đích; trình duyệt điện thoại dùng camera sau sẽ bị lật sai.
export const MIRROR_PICTURE = Platform.OS === "web"
