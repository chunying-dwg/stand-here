// Danh sách ảnh của bộ đánh giá: nguồn, giấy phép, loại cảnh. Nhãn của người gán nằm riêng trong data/labels/.
import { renameSync } from "node:fs"
import { isValidId } from "./labels"

export const DATA_DIR = new URL("./data/", import.meta.url).pathname
export const FRAME_WIDTH = 480
export const FRAME_HEIGHT = 640

export type ManifestItem = {
  readonly id: string
  /** đường dẫn tương đối trong data/, luôn có dạng frames/<id>.jpg */
  readonly file: string
  readonly source: "commons" | "own"
  readonly sceneType: string
  readonly title: string
  readonly license: string
  readonly author?: string
  readonly url?: string
  readonly addedAt: string
}

export type Manifest = { readonly version: 1; readonly items: readonly ManifestItem[] }

export function parseManifest(raw: unknown): Manifest {
  if (typeof raw !== "object" || raw === null) throw new Error("manifest: cần một đối tượng")
  const r = raw as Record<string, unknown>
  if (r.version !== 1) throw new Error(`manifest.version: cần 1, nhận được ${String(r.version)}`)
  if (!Array.isArray(r.items)) throw new Error("manifest.items: cần một mảng")
  const seen = new Set<string>()
  const items = r.items.map((it, i): ManifestItem => {
    const where = `manifest.items[${i}]`
    if (typeof it !== "object" || it === null) throw new Error(`${where}: cần một đối tượng`)
    const o = it as Record<string, unknown>
    const str = (k: string): string => {
      const v = o[k]
      if (typeof v !== "string" || v === "") throw new Error(`${where}.${k}: cần chuỗi không rỗng`)
      return v
    }
    const id = str("id")
    if (!isValidId(id)) throw new Error(`${where}.id: không hợp lệ "${id}"`)
    if (seen.has(id)) throw new Error(`${where}.id: trùng "${id}"`)
    seen.add(id)
    const file = str("file")
    if (file !== `frames/${id}.jpg`) throw new Error(`${where}.file: phải là frames/${id}.jpg, nhận được "${file}"`)
    if (o.source !== "commons" && o.source !== "own") throw new Error(`${where}.source: chỉ nhận "commons" hoặc "own"`)
    const base = { id, file, source: o.source, sceneType: str("sceneType"), title: str("title"), license: str("license"), addedAt: str("addedAt") } as const
    const author = typeof o.author === "string" && o.author !== "" ? { author: o.author } : {}
    const url = typeof o.url === "string" && o.url !== "" ? { url: o.url } : {}
    return { ...base, ...author, ...url }
  })
  return { version: 1, items }
}

export async function readManifest(dataDir: string = DATA_DIR): Promise<Manifest> {
  const f = Bun.file(`${dataDir}manifest.json`)
  if (!(await f.exists())) return { version: 1, items: [] }
  return parseManifest(await f.json())
}

/** Ghi qua tệp tạm rồi đổi tên, để một lần ghi dở không làm hỏng danh sách. */
export async function writeManifest(manifest: Manifest, dataDir: string = DATA_DIR): Promise<void> {
  parseManifest(manifest)
  const path = `${dataDir}manifest.json`
  const tmp = `${path}.tmp`
  await Bun.write(tmp, `${JSON.stringify(manifest, null, 1)}\n`)
  renameSync(tmp, path)
}
