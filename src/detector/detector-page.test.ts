import { describe, expect, test } from "bun:test"
import { CDN_HOST, DETECTOR_HTML, MEDIAPIPE_BASE, MEDIAPIPE_VERSION, MODEL_HOST, MODEL_URL, PAGE_BASE_URL } from "./detector-page"

const hostsIn = (text: string): string[] => [...new Set([...text.matchAll(/https?:\/\/[^\s"'`)<>/;]+/g)].map((m) => m[0]))]

describe("trang nhận diện người", () => {
  test("chỉ nhắc tới hai máy chủ được phép (CDN mã và kho mô hình); không có địa chỉ nào khác để gửi ảnh tới", () => {
    expect(hostsIn(DETECTOR_HTML).sort()).toEqual([CDN_HOST, MODEL_HOST].sort())
  })

  test("CSP khóa kết nối ra ngoài: connect-src đúng hai máy chủ, mặc định cấm hết", () => {
    const csp = /Content-Security-Policy" content="([^"]+)"/.exec(DETECTOR_HTML)?.[1] ?? ""
    expect(csp).toContain("default-src 'none'")
    expect(csp).toContain(`connect-src ${CDN_HOST} ${MODEL_HOST}`)
    expect(csp).not.toMatch(/connect-src[^;]*\*/)
    // form-action và base-uri không được default-src bao phủ nên phải ghi riêng.
    expect(csp).toContain("form-action 'none'")
    expect(csp).toContain("base-uri 'none'")
    // 'wasm-unsafe-eval' (cho WASM) thì được, 'unsafe-eval' (chạy chuỗi thành mã) thì không.
    expect(csp.replace("'wasm-unsafe-eval'", "")).not.toContain("unsafe-eval")
  })

  test("phiên bản MediaPipe được ghim cứng (không 'latest', không dải phiên bản) và mô hình có đường dẫn cố định", () => {
    expect(MEDIAPIPE_VERSION).toMatch(/^\d+\.\d+\.\d+$/)
    expect(MEDIAPIPE_BASE).toContain(`@${MEDIAPIPE_VERSION}`)
    expect(DETECTOR_HTML).not.toContain("latest")
    expect(MODEL_URL).toContain("efficientdet_lite0")
    expect(MODEL_URL.startsWith(MODEL_HOST)).toBe(true)
  })

  test("baseUrl giả không phân giải được (.invalid)", () => {
    expect(new URL(PAGE_BASE_URL).hostname.endsWith(".invalid")).toBe(true)
  })

  test("trang chỉ gửi tin cho app qua ReactNativeWebView.postMessage và không có fetch / XMLHttpRequest / WebSocket / sendBeacon", () => {
    expect(DETECTOR_HTML).toContain("window.ReactNativeWebView.postMessage")
    for (const banned of ["fetch(", "XMLHttpRequest", "WebSocket", "sendBeacon", "EventSource"]) expect(DETECTOR_HTML).not.toContain(banned)
  })
})
