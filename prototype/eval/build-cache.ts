// Chạy các khối học máy trên mọi ảnh trong manifest và lưu kết quả vào data/cache/.
// Chạy: bun run eval/build-cache.ts [--force]   (mặc định chỉ làm ảnh chưa có hoặc cũ hơn tệp khung / đổi mô hình)
import { RawImage } from "@huggingface/transformers"
import { mkdirSync, statSync } from "node:fs"
import { createSceneBuilder, DEFAULT_MODELS } from "../scene-builder"
import { decodeScene, encodeScene, sameModels } from "./cache"
import { DATA_DIR, readManifest } from "./manifest"

const force = process.argv.includes("--force")
const manifest = await readManifest()
mkdirSync(`${DATA_DIR}cache`, { recursive: true })

async function upToDate(id: string): Promise<boolean> {
  const cache = Bun.file(`${DATA_DIR}cache/${id}.json`)
  if (!(await cache.exists())) return false
  try {
    const decoded = decodeScene(await cache.json())
    if (!sameModels(decoded.models, DEFAULT_MODELS)) return false
  } catch {
    return false
  }
  return statSync(`${DATA_DIR}cache/${id}.json`).mtimeMs >= statSync(`${DATA_DIR}frames/${id}.jpg`).mtimeMs
}

const builder = await createSceneBuilder()
let built = 0
let skipped = 0
const t0 = performance.now()
for (const item of manifest.items) {
  if (!force && (await upToDate(item.id))) {
    skipped++
    continue
  }
  const photo = await RawImage.read(`${DATA_DIR}${item.file}`)
  const scene = await builder.build(photo)
  await Bun.write(`${DATA_DIR}cache/${item.id}.json`, JSON.stringify(encodeScene(item.id, scene, builder.models, new Date().toISOString())))
  built++
  if (built % 10 === 0) console.log(`  ${built} ảnh…`)
}
console.log(`xong: dựng ${built} ảnh, bỏ qua ${skipped} (đã có), ${((performance.now() - t0) / 1000).toFixed(1)} giây`)
