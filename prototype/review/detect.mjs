// Chạy trang nhận diện THẬT của app (src/detector/detector-page.ts, ghi ra work/detector.html bởi measure-prep.ts) trong Chrome không đầu, trên các ảnh 240×320 đã dựng.
// Cần mạng (tải WASM từ jsDelivr + mô hình từ storage.googleapis.com, đúng như trên điện thoại) và WebGL phần mềm (swiftshader).
// Chạy: cd prototype && node review/detect.mjs    Kết quả: review/work/detect-output.json
import { createServer } from "node:http"
import { spawn } from "node:child_process"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
const DIR = new URL("./", import.meta.url).pathname
const PROFILE = `/private/tmp/claude-501/review-detect-profile`
rmSync(PROFILE, { recursive: true, force: true }); mkdirSync(PROFILE, { recursive: true })
const images = JSON.parse(readFileSync(`${DIR}${process.env.DET_IN ?? "work/detect-input.json"}`, "utf8"))
const html = readFileSync(`${DIR}work/detector.html`)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const server = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end(html) })
await new Promise((r) => server.listen(0, "127.0.0.1", r))
const base = `http://127.0.0.1:${server.address().port}/`
const port = 9400 + Math.floor(Math.random() * 400)
const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${PROFILE}`, "--no-first-run", "--no-default-browser-check", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--no-sandbox", "about:blank"], { stdio: "ignore" })
try {
  let target; for (let i = 0; i < 60 && !target; i++) { try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page") } catch {} if (!target) await sleep(300) }
  const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j })
  let id = 0; const pend = new Map()
  ws.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && pend.has(msg.id)) { const { r, j } = pend.get(msg.id); pend.delete(msg.id); msg.error ? j(new Error(JSON.stringify(msg.error))) : r(msg.result) } }
  const send = (method, params = {}) => new Promise((r, j) => { const i = ++id; pend.set(i, { r, j }); ws.send(JSON.stringify({ id: i, method, params })) })
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result.value }
  for (const d of ["Page", "Runtime"]) await send(`${d}.enable`)
  await send("Page.addScriptToEvaluateOnNewDocument", { source: "window.__msgs = []; window.ReactNativeWebView = { postMessage: (m) => window.__msgs.push(m) }" })
  const t0 = Date.now()
  await send("Page.navigate", { url: base })
  let ready = null
  for (let i = 0; i < 720; i++) { const msgs = await ev("window.__msgs.map((m) => JSON.parse(m))"); ready = msgs.find((m) => m.type === "ready" || (m.type === "error" && m.id === null)); if (ready) break; await sleep(250) }
  console.log("nạp:", JSON.stringify(ready), `(${((Date.now() - t0) / 1000).toFixed(1)} s tính cả tải mạng)`)
  if (ready?.type !== "ready") throw new Error("trang nhận diện không nạp được")
  const out = {}
  let n = 0
  for (const [name, b64] of Object.entries(images)) {
    const myId = ++n
    await ev(`window.standHere.detect(${myId}, ${JSON.stringify(b64)})`)
    const msgs = await ev("window.__msgs.map((m) => JSON.parse(m))")
    out[name] = msgs.find((m) => m.id === myId)
  }
  writeFileSync(`${DIR}${process.env.DET_OUT ?? "work/detect-output.json"}`, JSON.stringify(out))
  const ok = Object.values(out).filter((r) => r?.type === "result")
  console.log(`xong: ${ok.length}/${Object.keys(out).length} ảnh có kết quả; ${ok.filter((r) => r.people.length > 0).length} ảnh có người`)
  ws.close()
} finally { chrome.kill(); server.close() }
