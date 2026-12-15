// Máy chủ cục bộ cho công cụ gán nhãn: phát trang + ảnh khung, nhận và lưu nhãn của từng người gán.
// Chạy: bun run eval/annotate/serve.ts [--port 4190] [--data đường/dẫn/data]
// Chỉ nghe ở 127.0.0.1 (không lộ ra mạng LAN) và từ chối ghi nếu yêu cầu đến từ trang web khác.
import { mkdirSync, renameSync } from "node:fs"
import { annotatorSlug, parseLabelFile } from "../labels"
import { DATA_DIR, readManifest } from "../manifest"

const MAX_BODY = 1_000_000
const SLUG_RE = /^[\p{L}\p{N}-]{1,40}$/u
const here = new URL("./", import.meta.url).pathname

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } })
const fail = (status: number, error: string): Response => json({ error }, status)

export type Server = { readonly port: number; stop: () => void }

export async function startServer(options: { readonly port?: number; readonly dataDir?: string } = {}): Promise<Server> {
  const dataDir = options.dataDir ?? DATA_DIR
  const bundle = await Bun.build({ entrypoints: [`${here}main.ts`], target: "browser", minify: false })
  if (!bundle.success) throw new Error(`không dựng được trang gán nhãn: ${bundle.logs.map(String).join("\n")}`)
  const mainJs = await (bundle.outputs[0] as Blob).text()
  mkdirSync(`${dataDir}labels`, { recursive: true })

  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: options.port ?? 4190,
    // Giới hạn ở tầng máy chủ: không phụ thuộc tiêu đề content-length (gửi kiểu chunked thì không có tiêu đề này).
    maxRequestBodySize: MAX_BODY,
    async fetch(req) {
      const url = new URL(req.url)
      const path = url.pathname
      if (req.method === "GET" && path === "/") return new Response(Bun.file(`${here}index.html`), { headers: { "content-type": "text/html; charset=utf-8" } })
      if (req.method === "GET" && path === "/main.js") return new Response(mainJs, { headers: { "content-type": "text/javascript; charset=utf-8" } })
      if (req.method === "GET" && path === "/api/manifest") return json(await readManifest(dataDir))

      const frame = /^\/frames\/([a-z0-9][a-z0-9-]{0,63})\.jpg$/.exec(path)
      if (req.method === "GET" && frame !== null) {
        const file = Bun.file(`${dataDir}frames/${frame[1]}.jpg`)
        return (await file.exists()) ? new Response(file, { headers: { "content-type": "image/jpeg", "cache-control": "no-store" } }) : fail(404, "không có ảnh này")
      }

      const labels = /^\/api\/labels\/([^/]+)$/.exec(path)
      if (labels !== null) {
        const slug = decodeURIComponent(labels[1] as string)
        if (!SLUG_RE.test(slug)) return fail(400, "tên tệp nhãn không hợp lệ")
        const file = `${dataDir}labels/${slug}.json`
        if (req.method === "GET") {
          const f = Bun.file(file)
          return (await f.exists()) ? json(parseLabelFile(await f.json())) : fail(404, "chưa có nhãn")
        }
        if (req.method === "PUT") {
          // Trang web khác không được ghi vào máy bạn qua trình duyệt của bạn.
          const origin = req.headers.get("origin")
          if (origin !== null && origin !== `http://127.0.0.1:${server.port}` && origin !== `http://localhost:${server.port}`) return fail(403, "nguồn yêu cầu không được phép")
          const length = Number(req.headers.get("content-length") ?? "0")
          if (!Number.isFinite(length) || length > MAX_BODY) return fail(413, "nội dung quá lớn")
          let parsed
          try {
            parsed = parseLabelFile(JSON.parse(await req.text()))
            if (annotatorSlug(parsed.annotator) !== slug) throw new Error("tên người gán không khớp với tên tệp")
            const known = new Set((await readManifest(dataDir)).items.map((i) => i.id))
            for (const id of Object.keys(parsed.items)) if (!known.has(id)) throw new Error(`id không có trong manifest: ${id}`)
          } catch (e) {
            return fail(400, e instanceof Error ? e.message : String(e))
          }
          const stamped = { ...parsed, updatedAt: new Date().toISOString() }
          await Bun.write(`${file}.tmp`, `${JSON.stringify(stamped, null, 1)}\n`)
          renameSync(`${file}.tmp`, file)
          return json({ ok: true, updatedAt: stamped.updatedAt })
        }
        return fail(405, "chỉ nhận GET và PUT")
      }
      return fail(404, "không tìm thấy")
    },
  })
  return { port: server.port as number, stop: () => void server.stop(true) }
}

if (import.meta.main) {
  const i = process.argv.indexOf("--port")
  const d = process.argv.indexOf("--data")
  const server = await startServer({
    ...(i >= 0 ? { port: Number(process.argv[i + 1]) } : {}),
    ...(d >= 0 ? { dataDir: `${(process.argv[d + 1] as string).replace(/\/?$/, "/")}` } : {}),
  })
  console.log(`Công cụ gán nhãn: http://127.0.0.1:${server.port}/  (Ctrl+C để dừng)`)
}
