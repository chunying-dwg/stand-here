// Thêm ảnh của chính bạn (chụp bằng điện thoại, đúng kiểu người dùng app sẽ chụp) vào bộ đánh giá.
// Chạy: bun run eval/ingest.ts [--scene "phố"] đường/dẫn/ảnh1.jpg đường/dẫn/ảnh2.jpg ...
// Ảnh được dựng về khung 3:4 (áp EXIF, cắt chính giữa) giống hệt cách app đưa vào engine, rồi ghi vào manifest với nguồn "own".
import { createHash } from "node:crypto"
import { mkdirSync } from "node:fs"
import { basename } from "node:path"
import { makeFrame } from "./frames"
import { DATA_DIR, type ManifestItem, readManifest, writeManifest } from "./manifest"

const args = process.argv.slice(2)
let scene = "ảnh của tôi"
const files: string[] = []
for (let i = 0; i < args.length; i++) {
  const a = args[i] as string
  if (a === "--scene") scene = args[++i] ?? scene
  else files.push(a)
}
if (files.length === 0) {
  console.error('cách dùng: bun run eval/ingest.ts [--scene "phố"] ảnh1.jpg ảnh2.jpg ...')
  process.exit(1)
}

mkdirSync(`${DATA_DIR}frames`, { recursive: true })
const manifest = await readManifest()
const items: ManifestItem[] = [...manifest.items]
let added = 0
for (const path of files) {
  const bytes = Buffer.from(await Bun.file(path).arrayBuffer())
  const id = `own-${createHash("sha1").update(bytes).digest("hex").slice(0, 10)}`
  if (items.some((i) => i.id === id)) {
    console.log(`bỏ qua (đã có): ${path}`)
    continue
  }
  await makeFrame(bytes, `${DATA_DIR}frames/${id}.jpg`)
  items.push({ id, file: `frames/${id}.jpg`, source: "own", sceneType: scene, title: basename(path), license: "ảnh của chủ dự án, không phát hành lại", addedAt: new Date().toISOString() })
  added++
  console.log(`đã thêm ${id}  ←  ${path}`)
}
await writeManifest({ version: 1, items })
console.log(`xong: thêm ${added} ảnh, tổng ${items.length} ảnh`)
