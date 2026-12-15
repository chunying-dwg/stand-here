import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import sharp from "sharp"
import { LABEL_VERSION } from "../labels"
import { startServer, type Server } from "./serve"

const dataDir = `${mkdtempSync(`${tmpdir()}/standhere-serve-`)}/`
let server: Server
let base = ""

const labelBody = (annotator: string, items: unknown = { "c-1": { status: "labeled", noGoodSpot: false, good: [{ x: 0.1, y: 0.1, w: 0.3, h: 0.6 }], bad: [] } }) =>
  JSON.stringify({ version: LABEL_VERSION, annotator, updatedAt: "2026-12-13T00:00:00.000Z", items })
const put = (slug: string, body: string, headers: Record<string, string> = {}) => fetch(`${base}/api/labels/${slug}`, { method: "PUT", body, headers: { "content-type": "application/json", ...headers } })

beforeAll(async () => {
  mkdirSync(`${dataDir}frames`, { recursive: true })
  await sharp({ create: { width: 48, height: 64, channels: 3, background: "#888" } }).jpeg().toFile(`${dataDir}frames/c-1.jpg`)
  await Bun.write(
    `${dataDir}manifest.json`,
    JSON.stringify({
      version: 1,
      items: [
        { id: "c-1", file: "frames/c-1.jpg", source: "commons", sceneType: "phố", title: "a", license: "CC0", addedAt: "2026-12-13" },
        { id: "c-2", file: "frames/c-2.jpg", source: "own", sceneType: "tường", title: "b", license: "own", addedAt: "2026-12-13" },
      ],
    })
  )
  server = await startServer({ port: 0, dataDir })
  base = `http://127.0.0.1:${server.port}`
})
afterAll(() => {
  server.stop()
  rmSync(dataDir, { recursive: true, force: true })
})

describe("máy chủ gán nhãn: trang và ảnh", () => {
  test("phát trang HTML và gói JS của giao diện", async () => {
    const html = await fetch(`${base}/`)
    expect(html.headers.get("content-type")).toContain("text/html")
    expect(await html.text()).toContain("Gán nhãn")
    const js = await fetch(`${base}/main.js`)
    expect(js.headers.get("content-type")).toContain("javascript")
    expect((await js.text()).length).toBeGreaterThan(1000)
  })

  test("manifest và ảnh khung; id lạ hoặc cố thoát thư mục thì 404", async () => {
    expect(((await (await fetch(`${base}/api/manifest`)).json()) as { items: unknown[] }).items).toHaveLength(2)
    const img = await fetch(`${base}/frames/c-1.jpg`)
    expect(img.status).toBe(200)
    expect(img.headers.get("content-type")).toBe("image/jpeg")
    expect((await fetch(`${base}/frames/c-2.jpg`)).status).toBe(404) // có trong manifest nhưng chưa có tệp
    expect((await fetch(`${base}/frames/..%2Fmanifest.json`)).status).toBe(404)
    expect((await fetch(`${base}/frames/c-1.png`)).status).toBe(404)
  })
})

describe("máy chủ gán nhãn: lưu nhãn", () => {
  test("chưa có nhãn thì 404; lưu rồi đọc lại đúng nội dung, thời điểm do máy chủ đóng dấu", async () => {
    expect((await fetch(`${base}/api/labels/an`)).status).toBe(404)
    const res = await put("an", labelBody("An"))
    expect(res.status).toBe(200)
    const back = (await (await fetch(`${base}/api/labels/an`)).json()) as { annotator: string; updatedAt: string; items: Record<string, { good: unknown[] }> }
    expect(back.annotator).toBe("An")
    expect(back.items["c-1"]?.good).toHaveLength(1)
    expect(back.updatedAt).not.toBe("2026-12-13T00:00:00.000Z")
  })

  test("ghi qua tệp tạm: không để lại tệp .tmp", () => {
    expect(readdirSync(`${dataDir}labels`).filter((f) => f.endsWith(".tmp"))).toEqual([])
    expect(readdirSync(`${dataDir}labels`)).toContain("an.json")
  })

  test("từ chối: nội dung sai, id không có trong manifest, tên người gán lệch tên tệp, tên tệp xấu", async () => {
    expect((await put("an", "không phải json")).status).toBe(400)
    expect((await put("an", labelBody("An", { "c-99": { status: "excluded", noGoodSpot: false, good: [], bad: [] } }))).status).toBe(400)
    expect((await put("bo", labelBody("An"))).status).toBe(400)
    expect((await put("..%2Fx", labelBody("An"))).status).toBe(400)
    expect((await put("a.b", labelBody("An"))).status).toBe(400)
    expect(readdirSync(`${dataDir}labels`)).toEqual(["an.json"]) // không tệp nào lạ xuất hiện
  })

  test("từ chối ghi từ trang web khác (Origin lạ) nhưng nhận từ chính trang này", async () => {
    expect((await put("an", labelBody("An"), { origin: "https://evil.example" })).status).toBe(403)
    expect((await put("an", labelBody("An"), { origin: base })).status).toBe(200)
  })

  test("từ chối nội dung quá lớn và phương thức lạ", async () => {
    const before = await Bun.file(`${dataDir}labels/an.json`).text()
    expect((await put("an", "x".repeat(1_100_000))).status).toBe(413)
    // gửi dạng chunked (không có content-length) cũng bị chặn
    const chunked = new ReadableStream({ start: (c) => (c.enqueue(new TextEncoder().encode("x".repeat(1_100_000))), c.close()) })
    const res = await fetch(`${base}/api/labels/an`, { method: "PUT", body: chunked, duplex: "half", headers: { "content-type": "application/json" } } as RequestInit)
    expect([400, 413]).toContain(res.status) // Bun cắt luồng quá cỡ nên thường là 400; điều cần giữ là bị từ chối
    expect(await Bun.file(`${dataDir}labels/an.json`).text()).toBe(before) // và tệp nhãn không bị đụng tới
    expect((await fetch(`${base}/api/labels/an`, { method: "DELETE" })).status).toBe(405)
    expect((await fetch(`${base}/api/manifest`, { method: "POST" })).status).toBe(404)
  })
})
