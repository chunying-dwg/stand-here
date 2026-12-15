// Tải ảnh mẫu để KHÁCH duyệt vị trí khung gợi ý: cảnh (chỗ người ta hay chụp) + ảnh có người (để xem khung "trọn người" / "chưa trọn" và đo độ sát của khung nhận diện).
// Nguồn: Wikimedia Commons, liệt kê theo DANH MỤC (không dùng máy chủ tìm kiếm, vốn hay quá tải: `cirrussearch-too-busy-error`), chỉ giấy phép mở
// (CC0 / công cộng / CC BY / CC BY-SA); tác giả + giấy phép + trang gốc ghi vào manifest.json. Ảnh chỉ để đánh giá nội bộ, KHÔNG phát hành lại.
// Chạy: cd prototype && bun run review/fetch.ts [--dry-run]
import { mkdirSync, writeFileSync } from "node:fs"
import { API, type Candidate, getJson, getWithRetry, pagesOf, pickCandidates } from "../eval/commons"

const OUT = new URL("./originals/", import.meta.url).pathname
const CATEGORIES: readonly { readonly kind: "scene" | "person"; readonly label: string; readonly category: string; readonly take: number; readonly minAspect: number }[] = [
  { kind: "scene", label: "phố", category: "Quality images of streets", take: 3, minAspect: 0.6 },
  { kind: "scene", label: "công viên", category: "Quality images of parks", take: 3, minAspect: 0.6 },
  { kind: "scene", label: "cầu", category: "Quality images of bridges", take: 3, minAspect: 0.6 },
  { kind: "scene", label: "bãi biển", category: "Quality images of beaches", take: 3, minAspect: 0.6 },
  { kind: "scene", label: "hồ", category: "Quality images of lakes", take: 3, minAspect: 0.6 },
  { kind: "scene", label: "vườn", category: "Quality images of gardens", take: 3, minAspect: 0.6 },
  { kind: "scene", label: "đền / chùa", category: "Quality images of temples", take: 3, minAspect: 0.6 },
  { kind: "person", label: "người", category: "Quality images of people", take: 14, minAspect: 1.0 },
  { kind: "person", label: "phụ nữ", category: "Quality images of women", take: 14, minAspect: 1.0 },
  { kind: "person", label: "đàn ông", category: "Quality images of men", take: 10, minAspect: 1.0 },
]

function categoryUrl(category: string, limit: number): string {
  const params = new URLSearchParams({
    action: "query",
    generator: "categorymembers",
    gcmtitle: `Category:${category.replaceAll(" ", "_")}`,
    gcmtype: "file",
    gcmlimit: String(limit),
    gcmsort: "timestamp",
    gcmdir: "descending",
    prop: "imageinfo",
    iiprop: "url|size|mime|extmetadata",
    iiextmetadatafilter: "LicenseShortName|Artist",
    iiurlwidth: "1024",
    format: "json",
    formatversion: "2",
  })
  return `${API}?${params.toString()}`
}

const dry = process.argv.includes("--dry-run")
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
mkdirSync(OUT, { recursive: true })
const seen = new Set<number>()
const authors = new Map<string, number>()
type Item = { id: string; file: string; kind: string; label: string; title: string; license: string; author: string; url: string }
const items: Item[] = []
let n = 0
for (const { kind, label, category, take, minAspect } of CATEGORIES) {
  await pause(1500)
  const pages = pagesOf(await getJson(categoryUrl(category, 50)))
  const picked: Candidate[] = pickCandidates(pages, take, { minWidth: 800, minAspect, maxPerAuthor: 2, authorCounts: authors, seenPageIds: seen })
  for (const c of picked) seen.add(c.pageid)
  console.log(`[${kind}] ${label} (${category}): ${picked.length}/${take} (từ ${pages.length} tệp)`)
  for (const c of picked) {
    n++
    const id = `${String(n).padStart(2, "0")}-${kind}`
    if (dry) {
      console.log(`   (thử) ${id} ${c.license} · ${c.author} · ${c.title}`)
      continue
    }
    await pause(800)
    const res = await getWithRetry(c.thumbUrl)
    writeFileSync(`${OUT}${id}.jpg`, Buffer.from(await res.arrayBuffer()))
    items.push({ id, file: `originals/${id}.jpg`, kind, label, title: c.title, license: c.license, author: c.author, url: c.pageUrl })
    writeFileSync(`${OUT}../manifest.json`, JSON.stringify({ version: 1, items }, null, 2))
  }
}
console.log(dry ? "đã thử, không tải gì" : `xong: ${items.length} ảnh (${items.filter((i) => i.kind === "scene").length} cảnh, ${items.filter((i) => i.kind === "person").length} có người)`)
