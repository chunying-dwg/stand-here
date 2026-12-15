// Tải bộ ảnh ứng viên từ Wikimedia Commons về data/frames/ (đã dựng khung 3:4) và ghi data/manifest.json kèm nguồn, giấy phép.
// Chạy: bun run eval/fetch-commons.ts [--per-query 6] [--max 110] [--dry-run]
// Chậm có chủ ý (khoảng 1 yêu cầu mỗi giây) để không bị Commons giới hạn tốc độ.
import { mkdirSync } from "node:fs"
import { type Candidate, getJson, getWithRetry, pagesOf, pickCandidates, searchUrl } from "./commons"
import { makeFrame } from "./frames"
import { DATA_DIR, type ManifestItem, readManifest, writeManifest } from "./manifest"

const QUERIES: readonly { readonly type: string; readonly q: string }[] = [
  { type: "tường", q: "brick wall" },
  { type: "tường", q: "mural wall" },
  { type: "tường", q: "white wall" },
  { type: "trong nhà", q: "cafe interior" },
  { type: "trong nhà", q: "hotel lobby" },
  { type: "trong nhà", q: "corridor interior" },
  { type: "trong nhà", q: "staircase" },
  { type: "phố", q: "street alley" },
  { type: "phố", q: "shopfront" },
  { type: "phố", q: "market street" },
  { type: "công viên", q: "park path" },
  { type: "công viên", q: "garden path" },
  { type: "thiên nhiên", q: "lakeshore promenade" },
  { type: "thiên nhiên", q: "forest trail" },
  { type: "điểm tham quan", q: "temple courtyard" },
  { type: "điểm tham quan", q: "old town square" },
  { type: "điểm tham quan", q: "bridge" },
  { type: "cửa và cửa sổ", q: "doorway" },
  { type: "cửa và cửa sổ", q: "colonnade arcade" },
]

const arg = (name: string, fallback: number): number => {
  const i = process.argv.indexOf(`--${name}`)
  if (i < 0) return fallback
  const n = Number(process.argv[i + 1])
  if (!Number.isInteger(n) || n < 1) throw new Error(`--${name} cần số nguyên dương`)
  return n
}
const perQuery = arg("per-query", 6)
const maxTotal = arg("max", 110)
const dryRun = process.argv.includes("--dry-run")
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

mkdirSync(`${DATA_DIR}frames`, { recursive: true })
const manifest = await readManifest()
const items: ManifestItem[] = [...manifest.items]
const seen = new Set<number>(items.filter((i) => i.id.startsWith("c-")).map((i) => Number(i.id.slice(2))))
const authorCounts = new Map<string, number>()
for (const i of items) if (i.author !== undefined) authorCounts.set(i.author.toLowerCase(), (authorCounts.get(i.author.toLowerCase()) ?? 0) + 1)
const maxPerAuthor = 3

let added = 0
for (const { type, q } of QUERIES) {
  if (items.length >= maxTotal) break
  const picked: Candidate[] = []
  for (const qualityOnly of [true, false]) {
    if (picked.length >= perQuery) break
    await pause(1200)
    const pages = pagesOf(await getJson(searchUrl(q, qualityOnly)))
    const more = pickCandidates(pages, perQuery - picked.length, { minWidth: 800, minAspect: 0.95, maxPerAuthor, authorCounts, seenPageIds: seen })
    for (const c of more) seen.add(c.pageid)
    picked.push(...more)
  }
  console.log(`[${type}] "${q}": ${picked.length} ảnh đạt lọc`)
  for (const c of picked) {
    if (items.length >= maxTotal) break
    const id = `c-${c.pageid}`
    if (dryRun) {
      console.log(`   (thử) ${id} ${c.license} · ${c.author} · ${c.title}`)
      continue
    }
    await pause(600)
    const res = await getWithRetry(c.thumbUrl)
    await makeFrame(Buffer.from(await res.arrayBuffer()), `${DATA_DIR}frames/${id}.jpg`)
    items.push({ id, file: `frames/${id}.jpg`, source: "commons", sceneType: type, title: c.title, license: c.license, author: c.author, url: c.pageUrl, addedAt: new Date().toISOString() })
    added++
    await writeManifest({ version: 1, items }) // ghi sau mỗi ảnh: bị ngắt giữa chừng vẫn không mất phần đã tải
  }
}
console.log(dryRun ? "đã thử, không tải gì" : `xong: thêm ${added} ảnh, tổng ${items.length} ảnh trong manifest`)
