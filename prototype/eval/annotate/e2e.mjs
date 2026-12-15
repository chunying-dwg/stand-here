// Kiểm tra công cụ gán nhãn trong trình duyệt thật (Playwright). Không thuộc `bun test`: cần Chromium.
// Chạy: PLAYWRIGHT_FROM=/đường/dẫn/tới/package.json-có-playwright node eval/annotate/e2e.mjs   (từ thư mục prototype/)
//   (dự án này không phụ thuộc Playwright; trỏ PLAYWRIGHT_FROM tới một nơi đã cài, hoặc đặt cạnh một bản `npm i playwright`.)
// Dùng thư mục dữ liệu TẠM (3 ảnh lấy từ manifest thật), nên không bao giờ ghi vào data/labels/ thật. Thoát 0 nếu mọi kiểm tra đạt.
import { createRequire } from "node:module"
import { spawn } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const PROTOTYPE = resolve(HERE, "../..")
const REAL_DATA = join(HERE, "../data")
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM ?? join(PROTOTYPE, "package.json"))("playwright")

const DATA = mkdtempSync(join(tmpdir(), "standhere-annotate-"))
const SHOTS = join(DATA, "shots")
mkdirSync(SHOTS, { recursive: true })

// 3 ảnh đầu / giữa / cuối của manifest thật
const real = JSON.parse(readFileSync(join(REAL_DATA, "manifest.json"), "utf8")).items
if (real.length < 3) throw new Error("cần ít nhất 3 ảnh trong data/manifest.json (chạy fetch-commons.ts hoặc ingest.ts)")
const picked = [real[0], real[Math.floor(real.length / 2)], real[real.length - 1]]
mkdirSync(join(DATA, "frames"), { recursive: true })
for (const it of picked) copyFileSync(join(REAL_DATA, it.file), join(DATA, it.file))
writeFileSync(join(DATA, "manifest.json"), JSON.stringify({ version: 1, items: picked }))

const results = []
const check = (name, ok, detail = "") => {
  results.push(ok)
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  " + detail : ""}`)
}

// Cổng 0 = hệ điều hành tự chọn, nên không thể vô tình nói chuyện với một máy chủ cũ còn sót trên cổng cố định.
const server = spawn("bun", ["run", "eval/annotate/serve.ts", "--port", "0", "--data", DATA], { cwd: PROTOTYPE, stdio: ["ignore", "pipe", "pipe"] })
let serverLog = ""
server.stdout.on("data", (d) => (serverLog += d))
server.stderr.on("data", (d) => (serverLog += d))
let serverExited = false
server.on("exit", () => (serverExited = true))
const cleanup = () => {
  if (!serverExited) server.kill()
  rmSync(DATA, { recursive: true, force: true }) // xóa thư mục tạm, kể cả nhãn thử
}
process.on("exit", cleanup)
process.on("uncaughtException", (e) => {
  console.error("FAIL  lỗi không bắt được:", e)
  process.exit(1)
})
for (let i = 0; i < 100 && !/http:\/\/127\.0\.0\.1:\d+\//.test(serverLog) && !serverExited; i++) await new Promise((r) => setTimeout(r, 100))
const portMatch = /http:\/\/127\.0\.0\.1:(\d+)\//.exec(serverLog)
if (portMatch === null) {
  console.error(`FAIL  máy chủ gán nhãn không khởi động được:\n${serverLog}`)
  process.exit(1)
}
const BASE = portMatch[0]

const errors = []
let browser
try {
  browser = await chromium.launch()
  const context = await browser.newContext({ viewport: { width: 1200, height: 900 } })
  const page = await context.newPage()
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()))
  page.on("pageerror", (e) => errors.push(String(e)))
  const bad = []
  page.on("response", (r) => r.status() >= 400 && bad.push(`${r.request().method()} ${new URL(r.url()).pathname} -> ${r.status()}`))
  await page.goto(BASE)

  // --- đăng nhập
  await page.waitForSelector("#login[open]")
  check("hộp thoại tên hiện ra khi chưa có tên", true)
  await page.fill("#login-name", "@@")
  await page.click("#login-ok")
  const err = await page.textContent("#login-err")
  check("tên không hợp lệ bị từ chối và hiện lỗi", (err ?? "").length > 0 && (await page.$("#login[open]")) !== null, err ?? "")
  await page.fill("#login-name", "Kiem Thu")
  await page.click("#login-ok")
  await page.waitForFunction(() => document.getElementById("title").textContent.startsWith("Ảnh 1 / 3"))
  check("vào được, hiện Ảnh 1 / 3", true)
  check("3 chấm tiến độ", (await page.$$("#dots button")).length === 3)
  check("tên người gán hiện ở ô who", (await page.inputValue("#who")) === "Kiem Thu")

  const canvas = page.locator("#c")
  const box = await canvas.boundingBox()
  const at = (fx, fy) => ({ x: box.x + fx * box.width, y: box.y + fy * box.height })
  async function drag(f0, f1) {
    const a = at(...f0)
    const b = at(...f1)
    await page.mouse.move(a.x, a.y)
    await page.mouse.down()
    await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 })
    await page.mouse.move(b.x, b.y, { steps: 4 })
    await page.mouse.up()
  }

  // --- ảnh 1: một vùng tốt + một vùng xấu
  await drag([0.55, 0.1], [0.95, 0.9])
  await page.click("#mode-bad")
  await drag([0.05, 0.1], [0.4, 0.6])
  const rows = await page.$$eval("#boxes .item", (els) => els.map((e) => e.textContent))
  check("danh sách vùng có 1 Tốt và 1 Xấu", rows.length === 2 && rows[0].startsWith("Tốt #1") && rows[1].startsWith("Xấu #1"), JSON.stringify(rows))
  await page.screenshot({ path: `${SHOTS}/annot-1-drawn.png` })

  // tự lưu
  await page.waitForTimeout(1500)
  const api = async (slug) => page.evaluate(async (s) => (await fetch(`/api/labels/${s}`)).json(), slug)
  const saved1 = await api("kiem-thu")
  const ids = JSON.parse(readFileSync(`${DATA}/manifest.json`, "utf8")).items.map((i) => i.id)
  const it1 = saved1.items[ids[0]]
  check("đã tự lưu ảnh 1 lên máy chủ", it1 !== undefined && it1.good.length === 1 && it1.bad.length === 1)
  const g = it1?.good[0]
  check("tọa độ vùng tốt khớp chỗ kéo (±0.03)", g && Math.abs(g.x - 0.55) < 0.03 && Math.abs(g.y - 0.1) < 0.03 && Math.abs(g.w - 0.4) < 0.03 && Math.abs(g.h - 0.8) < 0.03, JSON.stringify(g))
  check("tệp nhãn có trên đĩa", existsSync(`${DATA}/labels/kiem-thu.json`), readdirSync(`${DATA}/labels`).join(","))

  // hoàn tác (Z) xóa vùng xấu (đang ở chế độ Xấu)
  await page.keyboard.press("z")
  check("phím Z hoàn tác vùng xấu", (await page.$$("#boxes .item")).length === 1)
  await page.click("#mode-bad")
  await drag([0.05, 0.1], [0.4, 0.6])

  // --- ảnh 2: không có chỗ đẹp
  await page.click("#next")
  await page.waitForFunction(() => document.getElementById("title").textContent.startsWith("Ảnh 2 / 3"))
  await page.check("#none")
  await page.fill("#note", "toàn cột và cửa kính")
  await page.waitForTimeout(1200)

  // --- ảnh 3: loại
  await page.click("#next")
  await page.waitForFunction(() => document.getElementById("title").textContent.startsWith("Ảnh 3 / 3"))
  await page.check("#exclude")
  await page.waitForTimeout(1200)

  const saved = await api("kiem-thu")
  check("ảnh 2: noGoodSpot + ghi chú", saved.items[ids[1]]?.noGoodSpot === true && saved.items[ids[1]]?.note === "toàn cột và cửa kính", JSON.stringify(saved.items[ids[1]]))
  check("ảnh 3: status excluded", saved.items[ids[2]]?.status === "excluded")
  check("ảnh 1 vẫn có vùng xấu mới vẽ lại", saved.items[ids[0]]?.bad.length === 1)
  check("tiến độ: 3 / 3 đã xong", (await page.textContent("#progress")).startsWith("3 / 3"), await page.textContent("#progress"))

  // --- tải lại: nhớ tên và nạp lại nhãn
  await page.reload()
  await page.waitForFunction(() => document.getElementById("who").value === "Kiem Thu")
  check("tải lại: tự nhớ tên, không hỏi lại", (await page.$("#login[open]")) === null)
  await page.waitForFunction(() => document.getElementById("title").textContent.startsWith("Ảnh"))
  await page.click("#dots button:nth-child(1)")
  await page.waitForFunction(() => document.getElementById("title").textContent.startsWith("Ảnh 1 / 3"))
  const rows2 = await page.$$eval("#boxes .item", (els) => els.map((e) => e.textContent))
  check("tải lại: ảnh 1 vẫn còn vùng Tốt và Xấu", rows2.length === 2, JSON.stringify(rows2))
  await page.click("#dots button:nth-child(2)")
  await page.waitForFunction(() => document.getElementById("title").textContent.startsWith("Ảnh 2 / 3"))
  check("tải lại: ảnh 2 còn dấu 'không có chỗ đẹp' và ghi chú", (await page.isChecked("#none")) && (await page.inputValue("#note")) === "toàn cột và cửa kính")
  await page.screenshot({ path: `${SHOTS}/annot-2-reloaded.png` })

  // --- bảo mật: tên không khớp / Origin lạ bị chặn
  const evil = await page.evaluate(async () => {
    const r = await fetch("/api/labels/khac", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: 1, annotator: "Kiem Thu", updatedAt: new Date().toISOString(), items: {} }) })
    return r.status
  })
  check("PUT với tên tệp không khớp người gán bị từ chối (400)", evil === 400, String(evil))

  console.log("   phản hồi >= 400:", JSON.stringify(bad))
  check("không có lỗi console / pageerror ngoài các phản hồi 4xx đã liệt kê", errors.filter((e) => !e.startsWith("Failed to load resource")).length === 0, errors.join(" | "))
} catch (e) {
  check("kịch bản chạy hết không ném lỗi", false, e instanceof Error ? e.stack : String(e))
} finally {
  await browser?.close()
}
const failed = results.filter((x) => !x).length
console.log(`\n${results.length - failed}/${results.length} đạt`)
process.exit(failed === 0 ? 0 : 1)
