import { describe, expect, test } from "bun:test"
import { CDN_HOST, DEPTH_HTML, MODEL_BYTES, MODEL_CDN_HOSTS, MODEL_HOST, MODEL_SHA256, MODEL_URL, ORT_BASE, ORT_VERSION, PAGE_BASE_URL } from "./depth-page"

const hostsIn = (text: string): string[] => [...new Set([...text.matchAll(/https?:\/\/[^\s"'`)<>/;]+/g)].map((m) => m[0]))]
const script = /<script type="module">([\s\S]*)<\/script>/.exec(DEPTH_HTML)?.[1] ?? ""

describe("trang ước lượng độ sâu", () => {
  test("chỉ nhắc tới các máy chủ được phép (CDN mã, kho mô hình và CDN của kho); không có địa chỉ nào khác để gửi ảnh tới", () => {
    expect(hostsIn(DEPTH_HTML).sort()).toEqual([CDN_HOST, MODEL_HOST, MODEL_CDN_HOSTS].sort())
  })

  test("CSP khóa kết nối ra ngoài: connect-src đúng ba nguồn, mặc định cấm hết", () => {
    const csp = /Content-Security-Policy" content="([^"]+)"/.exec(DEPTH_HTML)?.[1] ?? ""
    expect(csp).toContain("default-src 'none'")
    expect(csp).toContain(`connect-src ${CDN_HOST} ${MODEL_HOST} ${MODEL_CDN_HOSTS}`)
    // Dấu * chỉ được ở phần tên miền con của kho mô hình; connect-src không được là "*" trần.
    expect(csp.match(/connect-src ([^;]+)/)?.[1]?.split(" ")).toEqual([CDN_HOST, MODEL_HOST, MODEL_CDN_HOSTS])
    expect(csp).toContain("form-action 'none'")
    expect(csp).toContain("base-uri 'none'")
    expect(csp.replace("'wasm-unsafe-eval'", "")).not.toContain("unsafe-eval")
    // Không worker, không frame, không style, không object: không khai báo thì default-src 'none' cấm.
    for (const open of ["worker-src", "frame-src", "object-src"]) expect(csp).not.toContain(open)
  })

  test("phiên bản onnxruntime-web được ghim cứng, KHÔNG dưới 1.24 (bản cũ không có ConvInteger) và đường dẫn mô hình cố định", () => {
    expect(ORT_VERSION).toMatch(/^\d+\.\d+\.\d+$/)
    const [major, minor] = ORT_VERSION.split(".").map(Number) as [number, number]
    expect(major > 1 || (major === 1 && minor >= 24)).toBe(true)
    expect(ORT_BASE).toContain(`@${ORT_VERSION}`)
    expect(DEPTH_HTML).not.toContain("latest")
    expect(MODEL_URL).toContain("depth-anything-v2-small")
    expect(MODEL_URL.startsWith(MODEL_HOST)).toBe(true)
    // `resolve/main` đổi nội dung khi kho cập nhật; mã băm ghim bên dưới là thứ chặn điều đó.
    expect(MODEL_SHA256).toMatch(/^[0-9a-f]{64}$/)
    expect(MODEL_BYTES).toBeGreaterThan(20_000_000)
  })

  test("mô hình bị so độ dài và SHA-256 trước khi dùng, cả khi lấy từ mạng lẫn từ cache; sai thì báo lỗi không thử lại", () => {
    expect(script).toContain("crypto.subtle.digest")
    expect(script).toContain(JSON.stringify(MODEL_SHA256))
    expect(script).toContain(`const MODEL_BYTES = ${MODEL_BYTES}`)
    expect(script.match(/await verified\(/g)?.length).toBe(2)
    expect(script).toContain("retry: !(error instanceof IntegrityError)")
  })

  test("kiểm tra toàn vẹn chạy THẬT (nạp đúng đoạn mã của trang): sai độ dài, sai mã băm đều bị từ chối bằng IntegrityError; đúng thì trả lại nguyên byte", async () => {
    const start = script.indexOf("// Sai độ dài")
    const end = script.indexOf("// Lần đầu tải qua mạng")
    expect(start).toBeGreaterThan(0)
    expect(end).toBeGreaterThan(start)
    const sha256Hex = async (bytes: BufferSource) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (b) => b.toString(16).padStart(2, "0")).join("")
    const good = new TextEncoder().encode("mô hình giả")
    const goodHash = await sha256Hex(good)
    const make = (bytes: number, hash: string) =>
      new Function("MODEL_BYTES", "MODEL_SHA256", "crypto", `${script.slice(script.indexOf("async function sha256Hex"), end)}; return { verified, IntegrityError }`)(bytes, hash, crypto) as {
        verified: (b: Uint8Array) => Promise<Uint8Array>
        IntegrityError: new () => Error
      }
    const ok = make(good.byteLength, goodHash)
    expect(await ok.verified(good)).toBe(good)
    const wrongHash = make(good.byteLength, "0".repeat(64))
    await expect(wrongHash.verified(good)).rejects.toBeInstanceOf(wrongHash.IntegrityError)
    const wrongLength = make(good.byteLength + 1, goodHash)
    await expect(wrongLength.verified(good)).rejects.toBeInstanceOf(wrongLength.IntegrityError)
    const tampered = good.slice()
    tampered[0] = (tampered[0] as number) ^ 1
    await expect(ok.verified(tampered)).rejects.toBeInstanceOf(ok.IntegrityError)
  })

  test("baseUrl giả không phân giải được (.invalid)", () => {
    expect(new URL(PAGE_BASE_URL).hostname.endsWith(".invalid")).toBe(true)
  })

  test("trang chỉ gửi tin cho app qua ReactNativeWebView.postMessage; fetch chỉ MỘT lần và chỉ cho mô hình; không XMLHttpRequest / WebSocket / sendBeacon", () => {
    expect(DEPTH_HTML).toContain("window.ReactNativeWebView.postMessage")
    expect(script.match(/fetch\(/g)).toEqual(["fetch("])
    expect(script).toContain("await fetch(MODEL)")
    for (const banned of ["XMLHttpRequest", "WebSocket", "sendBeacon", "EventSource", "importScripts", "new Worker"]) expect(DEPTH_HTML).not.toContain(banned)
  })

  test("chạy một luồng và không dùng worker (WebView không có SharedArrayBuffer)", () => {
    expect(script).toContain("ort.env.wasm.numThreads = 1")
    expect(script).toContain("ort.env.wasm.proxy = false")
  })

  test("mã trong trang là JavaScript hợp lệ (chỉ phân tích cú pháp, không chạy)", () => {
    expect(script.length).toBeGreaterThan(1000)
    expect(() => new Function(script)).not.toThrow()
  })

  test("hàm trong trang khớp giao thức của app: window.standHere.estimate(id, base64, gw, gh) và tin 'depth' có đủ trường app đọc", () => {
    expect(script).toContain("estimate: async (id, base64, gw, gh)")
    expect(script).toContain('post({ type: "depth", id, ms:')
    for (const field of ["width: gw", "height: gh", "data: bytesToBase64(bytes)"]) expect(script).toContain(field)
  })
})
