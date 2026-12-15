import { describe, expect, test } from "bun:test"
import { analyzeFrame, compositionMessage, framingHints, nearestHeadLine, RULE_LINES } from "./index"
import { plainWall, SYNTH_HEIGHT as H, SYNTH_WIDTH as W } from "./synthetic"

const cxOf = (r: { x: number; w: number }) => r.x + r.w / 2
const lowGround = (fromRow: number) => {
  const ground = new Float32Array(W * H)
  for (let y = Math.floor(H * fromRow); y < H; y++) for (let x = 0; x < W; x++) ground[y * W + x] = 1
  return ground
}

describe("nearestHeadLine: đầu chạm đường ngang nào, tính từ dưới lên", () => {
  test("1/3: đường 1 là đường thấp (2/3 từ trên xuống), đường 2 là đường cao (1/3)", () => {
    expect(nearestHeadLine(0.34, "thirds")).toMatchObject({ index: 2 })
    expect(nearestHeadLine(0.34, "thirds").line).toBeCloseTo(1 / 3, 10)
    expect(nearestHeadLine(0.66, "thirds")).toMatchObject({ index: 1 })
    expect(nearestHeadLine(0.66, "thirds").line).toBeCloseTo(2 / 3, 10)
  })

  test("1/2 chỉ có một đường; vàng có hai", () => {
    expect(nearestHeadLine(0.1, "center")).toMatchObject({ line: 0.5, index: 1 })
    expect(RULE_LINES.golden).toHaveLength(2)
    expect(nearestHeadLine(0.4, "golden").index).toBe(2)
    expect(nearestHeadLine(0.6, "golden").index).toBe(1)
  })

  test("khoảng cách là độ lệch dọc tới đường gần nhất", () => {
    expect(nearestHeadLine(0.5, "thirds").distance).toBeCloseTo(1 / 6, 10)
  })
})

describe("engine: luật đường dọc đặt cả đỉnh đầu lên một đường ngang (khung tự do theo chiều dọc)", () => {
  test("1/3 trên tường trống, Toàn thân: tâm ở đường dọc 1/3 hoặc 2/3 VÀ đỉnh đầu ở đường ngang 1/3 hoặc 2/3", () => {
    const rect = analyzeFrame(plainWall(), { shot: "full", rule: "thirds", wideSizes: true }).best.rect
    expect(Math.min(Math.abs(cxOf(rect) - 1 / 3), Math.abs(cxOf(rect) - 2 / 3))).toBeLessThan(0.03)
    expect(nearestHeadLine(rect.y, "thirds").distance).toBeLessThan(0.03)
  })

  test("1/2: đầu ở đường giữa, tâm ở giữa", () => {
    const rect = analyzeFrame(plainWall(), { shot: "full", rule: "center" }).best.rect
    expect(Math.abs(cxOf(rect) - 0.5)).toBeLessThan(0.02)
    expect(Math.abs(rect.y - 0.5)).toBeLessThan(0.03)
  })

  test("tỷ lệ vàng: đầu ở 0,382 hoặc 0,618", () => {
    const rect = analyzeFrame(plainWall(), { shot: "full", rule: "golden" }).best.rect
    expect(nearestHeadLine(rect.y, "golden").distance).toBeLessThan(0.04)
  })

  test("Tự động không có đường ngang nào: đầu không bị kéo về đường (điểm đầu chạm đường luôn 0)", () => {
    const analysis = analyzeFrame(plainWall(), { shot: "full", rule: "auto" })
    expect(analysis.partsOf(analysis.best.rect).head).toBe(0)
  })

  test("khung do phối cảnh quyết định (có chân trời): không đòi thêm đường ngang", () => {
    const analysis = analyzeFrame(plainWall(), { shot: "full", rule: "thirds", horizonY: 0.5 })
    expect(analysis.partsOf(analysis.best.rect).head).toBe(0)
  })

  test("người sát máy (neo đáy): đỉnh đầu cũng chạm đường ngang, khung đi tới mép dưới", () => {
    const rect = analyzeFrame(plainWall(), { shot: "half", rule: "thirds", nearCamera: true }).best.rect
    expect(rect.y + rect.h).toBeCloseTo(1, 10)
    expect(nearestHeadLine(rect.y, "thirds").distance).toBeLessThan(0.04)
  })

  test("Chân dung sát máy với 1/3: khung thấp hơn Nửa người (đầu chạm đường 1, khung ~1 hàng lưới)", () => {
    const half = analyzeFrame(plainWall(), { shot: "half", rule: "thirds", nearCamera: true }).best.rect
    const portrait = analyzeFrame(plainWall(), { shot: "portrait", rule: "thirds", nearCamera: true }).best.rect
    expect(portrait.h).toBeLessThan(half.h)
  })

  test("chỉ có đất ở phần đáy ảnh: khung vẫn đứng trên đất và đầu chạm một đường", () => {
    const ground = lowGround(0.8)
    const analysis = analyzeFrame(plainWall(), { shot: "full", rule: "thirds", wideSizes: true, scene: { width: W, height: H, ground } })
    const { rect } = analysis.best
    expect(rect.y + rect.h).toBeGreaterThan(0.8)
    expect(nearestHeadLine(rect.y, "thirds").distance).toBeLessThan(0.04)
  })
})

describe("wideSizes: cỡ khung theo chỗ đứng, nhưng không nhỏ tới mức không chứa nổi người", () => {
  test("không bao giờ thấp hơn một hàng của lưới 3×3 (30% chiều cao ảnh), dù đất chỉ ở sát đáy và luật đòi đầu ở 2/3", () => {
    for (const rule of ["thirds", "golden", "center"] as const) {
      for (const fromRow of [0.5, 0.8, 0.9]) {
        const { rect } = analyzeFrame(plainWall(), { shot: "full", rule, wideSizes: true, scene: { width: W, height: H, ground: lowGround(fromRow) } }).best
        expect(rect.h).toBeGreaterThanOrEqual(0.3 - 1e-9)
      }
    }
  })

  test("wideSizes không đổi gì với khung sát máy (cỡ cố định theo kiểu chụp)", () => {
    const base = analyzeFrame(plainWall(), { shot: "half", rule: "thirds", nearCamera: true }).best.rect
    const wide = analyzeFrame(plainWall(), { shot: "half", rule: "thirds", nearCamera: true, wideSizes: true }).best.rect
    expect(wide).toEqual(base)
  })

  test("có wideSizes thì thử được cỡ thấp hơn dải riêng của Toàn thân (0,4)", () => {
    // Đất chỉ từ hàng 0,93 trở xuống, luật 1/3: đầu ở 2/3 thì khung cao ≤ ~0,31: chỉ đạt được khi thử cỡ nhỏ.
    const scene = { width: W, height: H, ground: lowGround(0.93) }
    const normal = analyzeFrame(plainWall(), { shot: "full", rule: "thirds", scene }).best.rect
    const wide = analyzeFrame(plainWall(), { shot: "full", rule: "thirds", wideSizes: true, scene }).best.rect
    expect(normal.h).toBeGreaterThanOrEqual(0.4 - 1e-9)
    expect(wide.h).toBeGreaterThanOrEqual(0.3 - 1e-9)
  })
})

describe("lời khuyên: đầu chạm đường ngang", () => {
  test("1/3, đỉnh khung ở đường cao: đường thứ 2 từ dưới lên, người cao đứng gần", () => {
    const hints = framingHints({ x: 0.2, y: 1 / 3, w: 0.2, h: 0.6 }, "thirds")
    const head = hints.find((h) => h.code === "head-on")
    expect(head).toEqual({ code: "head-on", rule: "thirds", index: 2, count: 2 })
    expect(compositionMessage(head as never)).toContain("thứ 2")
    expect(compositionMessage(head as never)).toContain("đứng gần")
  })

  test("1/3, đỉnh khung ở đường thấp: đường thứ 1, người nhỏ hơn, đứng xa hơn", () => {
    const head = framingHints({ x: 0.2, y: 2 / 3, w: 0.15, h: 0.3 }, "thirds").find((h) => h.code === "head-on")
    expect(head).toMatchObject({ index: 1, count: 2 })
    expect(compositionMessage(head as never)).toContain("đứng xa")
  })

  test("đầu chạm đường 1/3 thì KHÔNG nhắc 'thừa chỗ trên đầu' (khoảng trống đó là chủ đích của luật)", () => {
    const codes = framingHints({ x: 0.2, y: 1 / 3, w: 0.2, h: 0.6 }, "thirds").map((h) => h.code)
    expect(codes).not.toContain("headroom-high")
  })

  test("1/2 chỉ có một đường: câu không đánh số", () => {
    const head = framingHints({ x: 0.4, y: 0.5, w: 0.2, h: 0.45 }, "center").find((h) => h.code === "head-on")
    expect(compositionMessage(head as never)).not.toContain("thứ")
  })

  test("đầu không ở đường nào (xa hơn dung sai) hoặc luật Tự động / hình: không có lời khuyên này", () => {
    expect(framingHints({ x: 0.2, y: 0.5, w: 0.2, h: 0.4 }, "thirds").some((h) => h.code === "head-on")).toBe(false)
    expect(framingHints({ x: 0.2, y: 1 / 3, w: 0.2, h: 0.6 }, "auto").some((h) => h.code === "head-on")).toBe(false)
    expect(framingHints({ x: 0.2, y: 1 / 3, w: 0.2, h: 0.6 }, "diagonal").some((h) => h.code === "head-on")).toBe(false)
  })
})
