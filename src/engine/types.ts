// Kiểu dữ liệu của bộ máy gợi ý chỗ đứng. Không phụ thuộc DOM hay React Native: chạy được trong test, trình duyệt và (qua worklet) trên điện thoại.

import type { RuleStyle } from "./rules"
import type { SceneGuide } from "./scene-fit"
import type { ShotStyle } from "./shots"

/** Dữ liệu độ sáng 0..255, xếp từng hàng một, ảnh đã đứng thẳng (portrait). */
export type Luma = Uint8Array | Uint8ClampedArray

/** Khung hình xám nhỏ (khuyến nghị khoảng 96×128) lấy từ camera. */
export type Frame = {
  readonly width: number
  readonly height: number
  readonly luma: Luma
}

/** Hình chữ nhật chuẩn hóa theo khung hình: 0..1, gốc ở góc trên trái. */
export type Rect = {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

/** Mã gợi ý để giao diện tự dịch thành câu chữ (đa ngôn ngữ). */
export type HintCode =
  | "avoid-bright" // tránh vùng sáng chói (cửa sổ, đèn)
  | "avoid-busy" // tránh vùng nền lộn xộn
  | "avoid-dark" // tránh vùng quá tối
  | "avoid-ungrounded" // tránh chỗ chân người không đứng được (nước, cây, tường…); cần lưới "đất" từ phân vùng
  | "stand-close" // không có chỗ đứng trong ảnh (nước, tường, trời): đứng sát máy, khung nửa người, lấy cảnh làm nền
  | "avoid-lines" // tránh để cột, mép cửa, đường thẳng dài cắt ngang đầu/cổ (cần đường thẳng từ khối hình học)
  | "avoid-occupied" // tránh chỗ đã có người/vật chiếm (cần dữ liệu từ nhận diện + phân vùng)
  | "horizon-clear" // đã tránh để đường chân trời không cắt qua đầu/cổ
  | "scene-on" // bố cục dựa vào cảnh (đường dẫn, hội tụ, tỏa tâm, đường dọc, đối xứng, khung trong khung): khung gợi ý khớp cấu trúc tìm thấy; `rule` nói bố cục nào
  | "scene-weak" // có cấu trúc nhưng khung tốt nhất vẫn khớp kém (nền ở chỗ đúng không dùng được)
  | "scene-missing" // cảnh không có cấu trúc cho bố cục đã chọn: đã rơi về luật lưới gần nhất
  | "scene-dark" // cả cảnh thiếu sáng
  | "scene-bright" // cả cảnh quá sáng
  | "scene-busy" // cả cảnh nhiều chi tiết, khó có nền sạch

export type Hint = { readonly code: HintCode; readonly side?: "left" | "right"; readonly rule?: RuleStyle }

/** Đường nằm ngang nổi bật nhất trong cảnh (thường là đường chân trời, mép bàn, mép tường). */
export type Horizon = {
  /** Vị trí chuẩn hóa theo chiều cao khung, 0 = mép trên. */
  readonly y: number
  /** 0..1, càng cao càng rõ nét. */
  readonly strength: number
}

export type SceneQuality = {
  readonly brightness: "dark" | "ok" | "bright"
  readonly busy: boolean
}

/** Kết quả gợi ý của một khung hình. */
export type Suggestion = {
  /** Khung chữ nhật chỉ chỗ người được chụp nên đứng. */
  readonly rect: Rect
  /** Điểm của khung gợi ý (cao hơn là tốt hơn; chỉ để so sánh trong cùng một cảnh). */
  readonly score: number
  /** 0..1: chỗ đứng tốt nhất sạch đến đâu (1 = nền gần như không bị phạt, 0 = chỗ nào cũng lộn xộn / cháy sáng / tối). */
  readonly confidence: number
  readonly horizon: Horizon | null
  readonly hints: readonly Hint[]
  readonly quality: SceneQuality
  /**
   * Hình học cảnh mà bố cục đã chọn dựa vào (đường dẫn tìm được, điểm tụ, tâm tỏa, đường dọc, trục đối xứng, ô cửa), để giao diện vẽ chỉ dẫn.
   * null khi bố cục là luật lưới, hoặc cảnh không có cấu trúc cho bố cục đó (kèm gợi ý `scene-missing`).
   */
  readonly guide?: SceneGuide | null
}

/** Đoạn thẳng chuẩn hóa theo khung hình (0..1, gốc ở góc trên trái), ví dụ từ Canny + Hough của OpenCV. */
export type LineSegment = {
  readonly x1: number
  readonly y1: number
  readonly x2: number
  readonly y2: number
}

/**
 * Hiểu biết về cảnh do các khối đứng trước Composition Engine cung cấp (nhận diện, phân vùng, độ sâu, hình học).
 * Các lưới phải CÙNG kích thước với khung hình xám đưa vào analyzeFrame (width × height, mỗi hàng một lượt).
 * Mọi trường đều tùy chọn: thiếu cái nào thì engine bỏ qua các luật dùng cái đó.
 */
export type SceneUnderstanding = {
  readonly width: number
  readonly height: number
  /** 0..1 mỗi ô: mức bị người/vật chiếm chỗ (0 = tường/sàn/trời trống, 1 = người hoặc vật lớn). */
  readonly occupancy?: ArrayLike<number>
  /** 0..1 mỗi ô: độ gần camera tương đối trong ảnh này (0 = xa nhất, 1 = gần nhất). */
  readonly closeness?: ArrayLike<number>
  /**
   * 0..1 mỗi ô: chỗ này có đứng được không (1 = sàn, đường, vỉa hè, cỏ, đất, cát; 0 = nước, cây, tường, trời, người).
   * Thường suy từ nhãn phân vùng bằng `groundGridFromLabels`. Engine chỉ nhìn dải chân của khung: chỗ không đứng được bị phạt.
   * Đây là xác suất "có vẻ đứng được", không phải bảo đảm: một ảnh 2D không cho biết chắc.
   */
  readonly ground?: ArrayLike<number>
  /**
   * Các đoạn thẳng dài trong cảnh (cột, mép cửa, mép tường, đường chân trời). Engine bỏ đoạn quá ngắn
   * (dưới 10% chiều cao khung) và vẽ chúng lên một lưới nhị phân nên các đoạn trùng nhau không bị tính hai lần.
   */
  readonly lines?: readonly LineSegment[]
  /**
   * 0..1 mỗi ô: ô này thuộc NGƯỜI ĐƯỢC CHỤP (từ 0,5 trở lên là có). Chủ thể là một người, do bộ nhận diện chọn (thường là người lớn nhất);
   * người khác trong ảnh KHÔNG đánh dấu ở đây, họ vẫn là vật cản. Chỉ có hộp chữ nhật thì dùng `subjectMaskFromRect`.
   * Engine coi các ô này (và một ô viền quanh) là "không biết" thay vì "xấu": bỏ khỏi độ lộn xộn, sáng/tối, đường thẳng, đường chân trời,
   * độ sâu, "đất" và độ bị chiếm chỗ, để chủ thể không bị né như một vật cản. Không có hoặc rỗng thì kết quả y hệt bản chưa có trường này.
   */
  readonly subject?: ArrayLike<number>
  /**
   * 0..1 mỗi ô: ô này thuộc cửa ra vào hoặc cửa sổ (dùng cho bố cục "khung trong khung"). Thường suy từ nhãn phân vùng bằng `openingGridFromLabels`.
   * Chỉ là nhãn của mô hình phân vùng: tranh khung, tủ kính, bảng hiệu cũng có thể bị gọi là cửa sổ.
   */
  readonly openings?: ArrayLike<number>
}

export type AnalyzeOptions = {
  /** Kết quả nhận diện/phân vùng/độ sâu; không có thì engine chỉ dùng độ sáng. */
  readonly scene?: SceneUnderstanding
  /** Tỉ lệ rộng/cao của người đứng (mặc định 0.42 cho người gọi không chọn kiểu khung; app luôn chọn kiểu, xem SHOT_PRESETS). */
  readonly subjectAspect?: number
  /** Chiều cao khung gợi ý (so với chiều cao khung hình) cần thử. */
  readonly heights?: readonly number[]
  /** Kiểu chụp (toàn thân / nửa người / chân dung): chọn dáng khung và dải cỡ khung. Không có thì dùng dáng toàn thân cũ. */
  readonly shot?: ShotStyle
  /**
   * Vị trí đường chân trời trong khung (0 = mép trên), suy từ góc máy. Có cùng `shot` thì khung phải đúng phối cảnh:
   * cỡ khung (xa/gần) quyết định luôn vị trí dọc. Không có thì khung tự do theo chiều dọc như trước.
   */
  readonly horizonY?: number
  /**
   * Quy tắc bố cục theo chiều ngang: tâm người nên nằm trên đường nào (giữa 1/2, một phần ba, tỷ lệ vàng).
   * Không có hoặc "auto" thì engine thưởng đường 1/3 và đường giữa như trước (kết quả y hệt bản chưa có quy tắc).
   */
  readonly rule?: RuleStyle
  /**
   * Người đứng SÁT MÁY, cảnh làm nền (ảnh chụp trước quán, trước hồ): ép khung nửa người có chân nằm ngoài ảnh, đáy khung chạm mép dưới ảnh,
   * kể cả khi cảnh có chỗ đứng (mặc định chỉ tự chuyển sang kiểu này khi không có chỗ đứng, kèm lời nhắc). Không kèm lời nhắc vì người dùng đã chọn.
   * `shot` = "portrait" thì dùng cỡ chân dung (đầu và vai, cắt ở ngực), mọi kiểu khác dùng cỡ nửa người; vẫn theo `subjectAspect` / `heights` nếu có.
   * Có `horizonY`: đỉnh đầu theo phối cảnh, thân kéo xuống mép dưới ảnh. KHÔNG có `horizonY` (ảnh tải lên): đáy khung là mép dưới ảnh và chiều cao là đúng một cỡ của kiểu khung.
   * Không cỡ khung nào có chân ngoài ảnh (máy chúi xuống) thì rơi về kiểu chụp bình thường.
   */
  readonly nearCamera?: boolean
  /**
   * Thử cả những cỡ khung NHỎ (người đứng xa, khung thấp tới ~16% ảnh) ngoài dải cỡ riêng của kiểu chụp. Dùng cho ảnh nền tải lên, nơi cỡ người do chỗ đứng và luật bố cục
   * quyết định (đầu chạm một đường ngang của luật: xem `RuleStyle`), không do góc máy. Không có tác dụng với khung sát máy (`nearCamera`) vì cỡ đó cố định theo kiểu chụp.
   */
  readonly wideSizes?: boolean
}
