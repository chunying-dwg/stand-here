// Tải ảnh quán cà phê (Wikimedia Commons, chỉ giấy phép mở, chỉ dùng nội bộ để đánh giá, KHÔNG phát hành lại) để xem engine gợi ý ra sao trong nhà, tầm gần.
// Cùng cách làm với fetch.ts, chỉ khác danh mục và nơi ghi (originals-cafe/, manifest-cafe.json).
// Chạy: cd prototype && bun run review/fetch-cafe.ts [--dry-run]
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { API, type Candidate, getJson, getWithRetry, pagesOf, pickCandidates } from "../eval/commons"

const OUT = new URL("./originals-cafe/", import.meta.url).pathname
const CATEGORIES: readonly { readonly kind: "scene" | "person"; readonly label: string; readonly category: string; readonly take: number; readonly minAspect: number }[] = [
  { kind: "scene", label: "nội thất quán cà phê", category: "Interiors of cafés", take: 8, minAspect: 0.6 },
  { kind: "scene", label: "quán cà phê ở Việt Nam", category: "Cafés in Vietnam", take: 6, minAspect: 0.6 },
  { kind: "scene", label: "quán cà phê ở Hà Nội", category: "Cafés in Hanoi", take: 6, minAspect: 0.6 },
  { kind: "scene", label: "quán cà phê (chung)", category: "Coffee shops", take: 4, minAspect: 0.6 },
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
  await pause(4000)
  const pages = pagesOf(await getJson(categoryUrl(category, 50)))
  const picked: Candidate[] = pickCandidates(pages, take, { minWidth: 800, minAspect, maxPerAuthor: 2, authorCounts: authors, seenPageIds: seen })
  for (const c of picked) seen.add(c.pageid)
  console.log(`[${kind}] ${label} (${category}): ${picked.length}/${take} (từ ${pages.length} tệp)`)
  for (const c of picked) {
    n++
    const id = `${String(n).padStart(2, "0")}-cafe`
    if (dry) {
      console.log(`   (thử) ${id} ${c.license} · ${c.author} · ${c.title}`)
      continue
    }
    if (!existsSync(`${OUT}${id}.jpg`)) {
      await pause(6000) // Commons giới hạn tốc độ (HTTP 429): tải thưa
      try {
        const res = await getWithRetry(c.thumbUrl)
        writeFileSync(`${OUT}${id}.jpg`, Buffer.from(await res.arrayBuffer()))
      } catch (e) {
        console.log(`   bỏ qua ${id} (${c.title}): ${(e as Error).message.slice(-60)}`)
        continue
      }
    }
    items.push({ id, file: `originals-cafe/${id}.jpg`, kind, label, title: c.title, license: c.license, author: c.author, url: c.pageUrl })
    writeFileSync(`${OUT}../manifest-cafe.json`, JSON.stringify({ version: 1, items }, null, 2))
  }
}
console.log(dry ? "đã thử, không tải gì" : `xong: ${items.length} ảnh (${items.filter((i) => i.kind === "scene").length} cảnh, ${items.filter((i) => i.kind === "person").length} có người)`)
