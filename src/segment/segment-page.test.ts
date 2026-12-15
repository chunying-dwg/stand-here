import { describe, expect, test } from "bun:test"
import {
  CDN_HOST,
  LITERT_ESM,
  LITERT_VERSION,
  LITERT_WASM,
  MODEL_BYTES,
  MODEL_CDN_HOSTS,
  MODEL_HOST,
  MODEL_SHA256,
  MODEL_URL,
  PAGE_BASE_URL,
  SEGMENT_HTML,
} from "./segment-page"

const hostsIn = (text: string): string[] => [
  ...new Set([...text.matchAll(/https?:\/\/[^\s"'`)<>/;]+/g)].map((m) => m[0])),
]
const script = /<script type="module">([\s\S]*)<\/script>/.exec(SEGMENT_HTML)?.[1] ?? ""
const csp = /Content-Security-Policy" content="([^"]+)"/.exec(SEGMENT_HTML)?.[1] ?? ""
const directive = (name: string): string[] | undefined =>
  csp
    .split("; ")
    .find((part) => part.startsWith(`${name} `))
    ?.slice(name.length + 1)
    .split(" ")

describe("trang phân vùng", () => {
  test("chỉ nhắc tới các máy chủ được phép (CDN mã, kho mô hình và CDN của kho); không có địa chỉ nào khác để gửi ảnh tới", () => {
    expect(hostsIn(SEGMENT_HTML).sort()).toEqual([CDN_HOST, MODEL_HOST, MODEL_CDN_HOSTS].sort())
  })

  test("CSP khóa kết nối ra ngoài: connect-src đúng ba nguồn, mặc định cấm hết", () => {
    expect(csp).toContain("default-src 'none'")
    expect(directive("connect-src")).toEqual([CDN_HOST, MODEL_HOST, MODEL_CDN_HOSTS])
    // Mã chỉ chạy được khi nằm ngay trong trang hoặc từ CDN đã ghim; 'wasm-unsafe-eval' là điều kiện để biên dịch WASM, không phải eval của JS.
    expect(directive("script-src")).toEqual(["'unsafe-inline'", "'wasm-unsafe-eval'", CDN_HOST])
    expect(csp.replace("'wasm-unsafe-eval'", "")).not.toContain("unsafe-eval")
    expect(csp).toContain("form-action 'none'")
    expect(csp).toContain("base-uri 'none'")
    // Ảnh chỉ từ data: / blob: (ảnh của app và canvas); không có nguồn ảnh nào qua mạng (tránh gửi dữ liệu qua URL ảnh).
    for (const source of directive("img-src") ?? ["thiếu"])
      expect(["data:", "blob:"]).toContain(source)
    // Không worker, không frame, không style, không object: không khai báo thì default-src 'none' cấm.
    for (const open of ["worker-src", "frame-src", "object-src"]) expect(csp).not.toContain(open)
  })

  test("LiteRT.js được ghim cứng một phiên bản đầy đủ (không 'latest', không khoảng); mã nạp và WASM cùng phiên bản", () => {
    expect(LITERT_VERSION).toMatch(/^\d+\.\d+\.\d+$/)
    expect(LITERT_ESM).toBe(`${CDN_HOST}/npm/@litertjs/core@${LITERT_VERSION}/+esm`)
    expect(LITERT_WASM).toBe(`${CDN_HOST}/npm/@litertjs/core@${LITERT_VERSION}/wasm/`)
    expect(SEGMENT_HTML).not.toContain("latest")
    expect(SEGMENT_HTML).not.toMatch(/@litertjs\/core@[\^~]/)
  })

  test("mô hình: đường dẫn cố định ở kho đã chọn, mã băm và độ dài đã ghim", () => {
    expect(MODEL_URL.startsWith(`${MODEL_HOST}/nxp/deeplabv3-ade20k-imx/`)).toBe(true)
    expect(MODEL_URL.endsWith(".tflite")).toBe(true)
    // `resolve/main` đổi nội dung khi kho cập nhật; mã băm ghim bên dưới là thứ chặn điều đó.
    expect(MODEL_SHA256).toMatch(/^[0-9a-f]{64}$/)
    expect(MODEL_BYTES).toBeGreaterThan(3_000_000)
    expect(MODEL_BYTES).toBeLessThan(10_000_000)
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
    const sha256Hex = async (bytes: BufferSource) =>
      Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (b) =>
        b.toString(16).padStart(2, "0")
      ).join("")
    const good = new TextEncoder().encode("mô hình giả")
    const goodHash = await sha256Hex(good)
    const make = (bytes: number, hash: string) =>
      new Function(
        "MODEL_BYTES",
        "MODEL_SHA256",
        "crypto",
        `${script.slice(script.indexOf("async function sha256Hex"), end)}; return { verified, IntegrityError }`
      )(bytes, hash, crypto) as {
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

  test("trang chỉ gửi tin cho app qua ReactNativeWebView.postMessage; fetch chỉ MỘT lần và chỉ cho mô hình; mã chỉ nạp từ một địa chỉ ghim; không XMLHttpRequest / WebSocket / sendBeacon", () => {
    expect(SEGMENT_HTML).toContain("window.ReactNativeWebView.postMessage")
    expect(script.match(/fetch\(/g)).toEqual(["fetch("])
    expect(script).toContain("await fetch(MODEL)")
    expect(script.match(/import\(/g)).toEqual(["import("])
    expect(script).toContain("await import(LITERT_ESM)")
    expect(script).not.toMatch(/^\s*import\s/m)
    for (const banned of [
      "XMLHttpRequest",
      "WebSocket",
      "sendBeacon",
      "EventSource",
      "importScripts",
      "new Worker",
    ])
      expect(SEGMENT_HTML).not.toContain(banned)
  })

  test("chạy bằng WASM (CPU), không đòi GPU", () => {
    expect(script).toContain('accelerator: "wasm"')
    expect(script).not.toContain("webgpu")
  })

  test("tensor được giải phóng sau mỗi lần chạy (LiteRT.js không tự thu hồi bộ nhớ WASM)", () => {
    expect(script).toContain("input.delete()")
    expect(script).toContain(".deleted")
    // Việc xóa nằm trong `finally`: lỗi giữa chừng cũng không rò.
    expect(/finally \{[\s\S]*input\.delete\(\)[\s\S]*\}/.test(script)).toBe(true)
  })

  test("mã trong trang là JavaScript hợp lệ (chỉ phân tích cú pháp, không chạy)", () => {
    expect(script.length).toBeGreaterThan(1000)
    expect(() => new Function(script)).not.toThrow()
  })

  test("hàm trong trang khớp giao thức của app: window.standHere.segment(id, base64, gw, gh) và tin 'labels' có đủ trường app đọc", () => {
    expect(script).toContain("segment: async (id, base64, gw, gh)")
    expect(script).toContain('post({ type: "labels", id, ms:')
    for (const field of ["width: gw", "height: gh", "data: bytesToBase64(bytes)"])
      expect(script).toContain(field)
  })
})
