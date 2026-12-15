// Chạy: bun run demo  →  http://localhost:4173  (getUserMedia chỉ hoạt động trên https hoặc localhost)
import { join } from "node:path"

const root = import.meta.dir
const port = Number(process.env.PORT ?? 4173)

async function bundle(): Promise<string> {
  const result = await Bun.build({
    entrypoints: [join(root, "main.ts")],
    target: "browser",
    minify: false,
  })
  if (!result.success) {
    throw new Error(`Build thất bại:\n${result.logs.map((l) => l.message).join("\n")}`)
  }
  const out = result.outputs[0]
  if (out === undefined) throw new Error("Build không tạo ra tệp nào")
  return out.text()
}

Bun.serve({
  port,
  async fetch(req) {
    const { pathname } = new URL(req.url)
    if (pathname === "/" || pathname === "/index.html")
      return new Response(Bun.file(join(root, "index.html")))
    // dựng lại mỗi lần tải để sửa code là thấy ngay (demo, không cần nhanh)
    if (pathname === "/main.js")
      return new Response(await bundle(), { headers: { "content-type": "text/javascript" } })
    return new Response("Không tìm thấy", { status: 404 })
  },
})
console.log(`StandHere demo: http://localhost:${port}`)
