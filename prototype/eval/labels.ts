// Định dạng nhãn do NGƯỜI gán cho bộ ảnh đánh giá. Thuần: dùng được cả ở máy chủ gán nhãn, trình duyệt và bộ chấm điểm.
//
// Với mỗi ảnh (khung dọc 3:4, đúng khung engine nhìn thấy) người gán vẽ:
//   good: vùng mà nếu một người đứng đó (cả người, đầu tới chân) thì ảnh đẹp. Vẽ cả đoạn được phép đứng, không cần vừa khít một người.
//   bad:  vùng KHÔNG nên đứng (đè lên cột, cửa, vùng cháy sáng, vật cản...).
//   noGoodSpot: cảnh không có chỗ nào đẹp (khi đó engine nên báo độ tin cậy thấp).
//   status "excluded": ảnh không dùng được (có người chiếm hết khung, không phải cảnh chụp người...).
import type { Rect } from "../../src/engine"

export const LABEL_VERSION = 1
/** Cạnh nhỏ nhất của một vùng vẽ (tỉ lệ khung hình); nhỏ hơn thường là cú nhấp tay. */
export const MIN_BOX_SIDE = 0.03
const EPS = 1e-6

export type LabelItem = {
  readonly status: "labeled" | "excluded"
  readonly noGoodSpot: boolean
  readonly good: readonly Rect[]
  readonly bad: readonly Rect[]
  readonly note?: string
}

export type LabelFile = {
  readonly version: typeof LABEL_VERSION
  readonly annotator: string
  readonly updatedAt: string
  readonly items: Readonly<Record<string, LabelItem>>
}

const ANNOTATOR_RE = /^[\p{L}\p{N}][\p{L}\p{N} _-]{0,39}$/u
const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/

/** Tên tệp nhãn từ tên người gán: chỉ chữ, số và dấu gạch ngang, nên không thể thoát khỏi thư mục nhãn. */
export function annotatorSlug(annotator: string): string {
  if (!ANNOTATOR_RE.test(annotator)) throw new Error(`tên người gán không hợp lệ: "${annotator}" (chữ, số, khoảng trắng, _ hoặc -, tối đa 40 ký tự)`)
  const slug = annotator.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "")
  if (slug === "") throw new Error(`tên người gán không có chữ hay số: "${annotator}"`)
  return slug
}

export const isValidId = (id: string): boolean => ID_RE.test(id)

export function emptyLabelFile(annotator: string): LabelFile {
  annotatorSlug(annotator)
  return { version: LABEL_VERSION, annotator, updatedAt: new Date(0).toISOString(), items: {} }
}

function parseBox(raw: unknown, where: string): Rect {
  if (typeof raw !== "object" || raw === null) throw new Error(`${where}: cần một vùng {x,y,w,h}`)
  const r = raw as Record<string, unknown>
  const num = (k: string): number => {
    const v = r[k]
    if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`${where}.${k}: cần một số hữu hạn`)
    return v
  }
  const box: Rect = { x: num("x"), y: num("y"), w: num("w"), h: num("h") }
  if (box.x < -EPS || box.y < -EPS || box.x + box.w > 1 + EPS || box.y + box.h > 1 + EPS) throw new Error(`${where}: vùng nằm ngoài khung hình`)
  if (box.w < MIN_BOX_SIDE - EPS || box.h < MIN_BOX_SIDE - EPS) throw new Error(`${where}: vùng quá nhỏ (cạnh tối thiểu ${MIN_BOX_SIDE})`)
  return box
}

function parseItem(raw: unknown, where: string): LabelItem {
  if (typeof raw !== "object" || raw === null) throw new Error(`${where}: cần một đối tượng`)
  const r = raw as Record<string, unknown>
  if (r.status !== "labeled" && r.status !== "excluded") throw new Error(`${where}.status: chỉ nhận "labeled" hoặc "excluded"`)
  if (typeof r.noGoodSpot !== "boolean") throw new Error(`${where}.noGoodSpot: cần true/false`)
  const list = (k: "good" | "bad"): Rect[] => {
    const v = r[k]
    if (!Array.isArray(v)) throw new Error(`${where}.${k}: cần một mảng`)
    if (v.length > 50) throw new Error(`${where}.${k}: quá nhiều vùng (${v.length} > 50)`)
    return v.map((b, i) => parseBox(b, `${where}.${k}[${i}]`))
  }
  const good = list("good")
  const bad = list("bad")
  if (r.noGoodSpot && good.length > 0) throw new Error(`${where}: không thể vừa "không có chỗ đẹp" vừa có vùng good`)
  const base = { status: r.status, noGoodSpot: r.noGoodSpot, good, bad } as const
  if (r.note === undefined) return base
  if (typeof r.note !== "string" || r.note.length > 500) throw new Error(`${where}.note: cần chuỗi tối đa 500 ký tự`)
  return { ...base, note: r.note }
}

/** Kiểm tra chặt dữ liệu đọc từ đĩa hoặc nhận từ trình duyệt; sai thì báo lỗi kèm đường dẫn tới chỗ sai. */
export function parseLabelFile(raw: unknown): LabelFile {
  if (typeof raw !== "object" || raw === null) throw new Error("nhãn: cần một đối tượng")
  const r = raw as Record<string, unknown>
  if (r.version !== LABEL_VERSION) throw new Error(`nhãn.version: cần ${LABEL_VERSION}, nhận được ${String(r.version)}`)
  if (typeof r.annotator !== "string") throw new Error("nhãn.annotator: cần chuỗi")
  annotatorSlug(r.annotator)
  if (typeof r.updatedAt !== "string" || Number.isNaN(Date.parse(r.updatedAt))) throw new Error("nhãn.updatedAt: cần thời điểm ISO hợp lệ")
  if (typeof r.items !== "object" || r.items === null || Array.isArray(r.items)) throw new Error("nhãn.items: cần một đối tượng id → nhãn")
  const items: Record<string, LabelItem> = {}
  for (const [id, item] of Object.entries(r.items)) {
    if (!isValidId(id)) throw new Error(`nhãn.items: id không hợp lệ "${id}"`)
    items[id] = parseItem(item, `nhãn.items.${id}`)
  }
  return { version: LABEL_VERSION, annotator: r.annotator, updatedAt: r.updatedAt, items }
}

/** Một ảnh đã gán xong: bị loại, hoặc có ít nhất một vùng good, hoặc đã khẳng định không có chỗ đẹp. */
export function isComplete(item: LabelItem): boolean {
  if (item.status === "excluded") return true
  return item.noGoodSpot ? item.good.length === 0 : item.good.length > 0
}
