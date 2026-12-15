// Lấy ảnh ứng viên từ Wikimedia Commons kèm giấy phép và tác giả (để ghi nguồn). Chỉ nhận giấy phép mở.
// Ảnh chỉ dùng nội bộ để đánh giá; không phát hành lại bộ ảnh (CC BY-SA yêu cầu giữ nguyên giấy phép và ghi nguồn nếu phát hành).

export const API = "https://commons.wikimedia.org/w/api.php"
/** Tên khách chung chung, không kèm thông tin cá nhân. */
export const USER_AGENT = "StandHereEval/0.1"

/** CC0, phạm vi công cộng, CC BY, CC BY-SA. Loại mọi giấy phép khác (kể cả NC/ND, GFDL đơn lẻ, "không rõ"). */
const OPEN_LICENSE = /^(CC0|Public domain|PDM|CC BY(-SA)? [0-9])/i
export const acceptableLicense = (shortName: string): boolean => OPEN_LICENSE.test(shortName.trim())

export function stripHtml(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

type ExtValue = { readonly value?: string }
export type CommonsPage = {
  readonly pageid: number
  readonly title: string
  readonly imageinfo?: readonly {
    readonly width: number
    readonly height: number
    readonly mime: string
    readonly thumburl?: string
    readonly descriptionurl?: string
    readonly extmetadata?: { readonly LicenseShortName?: ExtValue; readonly Artist?: ExtValue }
  }[]
}

export type Candidate = {
  readonly pageid: number
  readonly title: string
  readonly thumbUrl: string
  readonly pageUrl: string
  readonly license: string
  readonly author: string
}

export type PickOptions = {
  /** chiều rộng gốc tối thiểu (pixel) */
  readonly minWidth: number
  /** cao/rộng tối thiểu: 0.95 = ảnh dọc hoặc gần vuông */
  readonly minAspect: number
  /** tối đa bao nhiêu ảnh của cùng một tác giả (chuỗi ảnh liên tiếp của một người chụp làm bộ ảnh lệch) */
  readonly maxPerAuthor: number
  /** tác giả đã có sẵn, để áp dụng giới hạn trên toàn bộ lần chạy */
  readonly authorCounts: Map<string, number>
  readonly seenPageIds: ReadonlySet<number>
}

/** Lọc kết quả tìm kiếm: JPEG, đủ lớn, ảnh dọc, giấy phép mở, chưa có, không quá nhiều ảnh của một tác giả. */
export function pickCandidates(pages: readonly CommonsPage[], limit: number, o: PickOptions): Candidate[] {
  const out: Candidate[] = []
  for (const p of pages) {
    if (out.length >= limit) break
    const ii = p.imageinfo?.[0]
    if (ii === undefined || ii.mime !== "image/jpeg" || ii.thumburl === undefined) continue
    if (ii.width < o.minWidth || ii.height < ii.width * o.minAspect) continue
    if (o.seenPageIds.has(p.pageid)) continue
    const license = ii.extmetadata?.LicenseShortName?.value ?? ""
    if (!acceptableLicense(license)) continue
    const author = stripHtml(ii.extmetadata?.Artist?.value ?? "").slice(0, 120) || "không rõ"
    const key = author.toLowerCase()
    if ((o.authorCounts.get(key) ?? 0) >= o.maxPerAuthor) continue
    o.authorCounts.set(key, (o.authorCounts.get(key) ?? 0) + 1)
    out.push({
      pageid: p.pageid,
      title: p.title.replace(/^File:/, ""),
      thumbUrl: ii.thumburl,
      pageUrl: ii.descriptionurl ?? `https://commons.wikimedia.org/?curid=${p.pageid}`,
      license,
      author,
    })
  }
  return out
}

export type FetchLike = (url: string, init: { headers: Record<string, string> }) => Promise<Response>

/**
 * GET có thử lại: Commons giới hạn tốc độ bằng 429 hoặc trả trang HTML thay vì JSON. Chờ rồi thử lại, hết lượt thì báo lỗi rõ.
 * `sleep` truyền vào để test không phải chờ thật.
 */
export async function getWithRetry(
  url: string,
  opts: { readonly fetchFn?: FetchLike; readonly sleep?: (ms: number) => Promise<void>; readonly attempts?: number; readonly baseDelayMs?: number } = {}
): Promise<Response> {
  const fetchFn = opts.fetchFn ?? ((u, init) => fetch(u, init))
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const attempts = opts.attempts ?? 5
  const base = opts.baseDelayMs ?? 2000
  let last = "chưa có phản hồi"
  for (let i = 0; i < attempts; i++) {
    let res: Response | null = null
    try {
      res = await fetchFn(url, { headers: { "User-Agent": USER_AGENT } })
    } catch (e) {
      last = e instanceof Error ? e.message : String(e)
    }
    if (res !== null) {
      if (res.ok) return res
      last = `HTTP ${res.status}`
      if (res.status !== 429 && res.status < 500) throw new Error(`${url}: ${last}`) // lỗi phía mình (404, 403...), thử lại cũng vô ích
      const retryAfter = Number(res.headers.get("retry-after"))
      if (i < attempts - 1) await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : base * 2 ** i)
      continue
    }
    if (i < attempts - 1) await sleep(base * 2 ** i)
  }
  throw new Error(`${url}: hết ${attempts} lượt thử (${last})`)
}

/** Đọc JSON; Commons đôi khi trả 200 kèm trang HTML khi bị giới hạn: coi như lỗi tạm và thử lại cả yêu cầu. */
export async function getJson(url: string, opts: Parameters<typeof getWithRetry>[1] = {}): Promise<unknown> {
  const attempts = opts.attempts ?? 5
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const base = opts.baseDelayMs ?? 2000
  let last = ""
  for (let i = 0; i < attempts; i++) {
    const res = await getWithRetry(url, { ...opts, attempts: 1 }).catch((e: unknown) => e)
    if (res instanceof Response) {
      const text = await res.text()
      try {
        return JSON.parse(text)
      } catch {
        last = "phản hồi không phải JSON (có thể bị giới hạn tốc độ)"
      }
    } else {
      last = res instanceof Error ? res.message : String(res)
      if (!/HTTP (429|5\d\d)|chưa có phản hồi|fetch|network/i.test(last)) throw res instanceof Error ? res : new Error(last)
    }
    if (i < attempts - 1) await sleep(base * 2 ** i)
  }
  throw new Error(`${url}: hết ${attempts} lượt thử (${last})`)
}

export function searchUrl(query: string, qualityOnly: boolean, limit = 50): string {
  const q = `filetype:bitmap ${qualityOnly ? 'incategory:"Quality images" ' : ""}${query}`
  const params = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrnamespace: "6",
    gsrlimit: String(limit),
    gsrsearch: q,
    prop: "imageinfo",
    iiprop: "url|size|mime|extmetadata",
    iiextmetadatafilter: "LicenseShortName|Artist",
    iiurlwidth: "1024",
    format: "json",
    formatversion: "2",
  })
  return `${API}?${params.toString()}`
}

export function pagesOf(json: unknown): CommonsPage[] {
  if (typeof json !== "object" || json === null) throw new Error("phản hồi Commons: cần một đối tượng")
  const query = (json as { query?: { pages?: unknown } }).query
  if (query === undefined) return [] // không có kết quả
  if (!Array.isArray(query.pages)) throw new Error("phản hồi Commons: query.pages không phải mảng")
  return query.pages as CommonsPage[]
}
