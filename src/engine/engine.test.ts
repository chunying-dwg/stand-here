import { describe, expect, test } from "bun:test"
import { detectHorizon } from "./features"
import { LOW_CONFIDENCE, suggestionMessages } from "./messages"
import { buildIntegral, rectSum } from "./integral"
import { analyzeFrame, candidateRects, DEFAULT_SUBJECT_ASPECT } from "./suggest"
import {
  busyEverywhere,
  clutterOnRight,
  darkRoom,
  horizonAt,
  makeFrame,
  plainWall,
  randomScene,
  rng,
  SYNTH_HEIGHT,
  SYNTH_WIDTH,
  windowOnLeft,
} from "./synthetic"
import type { Rect } from "./types"

const cx = (r: Rect): number => r.x + r.w / 2
const overlap = (r: Rect, box: Rect): number => {
  const w = Math.max(0, Math.min(r.x + r.w, box.x + box.w) - Math.max(r.x, box.x))
  const h = Math.max(0, Math.min(r.y + r.h, box.y + box.h) - Math.max(r.y, box.y))
  return (w * h) / (r.w * r.h)
}

describe("ảnh tích phân", () => {
  test("rectSum khớp với cộng trực tiếp trên nhiều hình chữ nhật ngẫu nhiên", () => {
    const w = 17
    const h = 11
    const random = rng(7)
    const values = Array.from({ length: w * h }, () => Math.floor(random() * 100))
    const table = buildIntegral(w, h, values)
    for (let n = 0; n < 200; n++) {
      const x0 = Math.floor(random() * w)
      const y0 = Math.floor(random() * h)
      const x1 = x0 + 1 + Math.floor(random() * (w - x0))
      const y1 = y0 + 1 + Math.floor(random() * (h - y0))
      let expected = 0
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) expected += values[y * w + x] as number
      expect(rectSum(table, w, x0, y0, x1, y1)).toBe(expected)
    }
  })
})

describe("đường chân trời", () => {
  test("tìm đúng vị trí mép trời/đất (sai số ≤ 2% chiều cao)", () => {
    for (const y of [0.25, 0.4, 0.6, 0.75]) {
      const horizon = detectHorizon(horizonAt(y))
      expect(horizon).not.toBeNull()
      expect(Math.abs((horizon?.y ?? 0) - y)).toBeLessThan(0.02)
    }
  })

  test("tường trống, cảnh tối và cảnh nhiễu mọi chỗ đều không có đường chân trời", () => {
    expect(detectHorizon(plainWall())).toBeNull()
    expect(detectHorizon(darkRoom())).toBeNull()
    expect(detectHorizon(busyEverywhere())).toBeNull()
  })
})

describe("gợi ý chỗ đứng", () => {
  test("tránh ô cửa sổ sáng chói bên trái: khung gợi ý gần như không chồng lên cửa sổ", () => {
    const { best } = analyzeFrame(windowOnLeft())
    const window: Rect = { x: 0.02, y: 0.12, w: 0.43, h: 0.53 }
    expect(overlap(best.rect, window)).toBeLessThan(0.05)
    expect(cx(best.rect)).toBeGreaterThan(0.5)
    expect(best.hints).toContainEqual({ code: "avoid-bright", side: "right" })
  })

  test("tránh nửa nền lộn xộn bên phải: khung nằm ở bên trái", () => {
    const { best } = analyzeFrame(clutterOnRight())
    expect(cx(best.rect)).toBeLessThan(0.5)
    expect(best.rect.x + best.rect.w).toBeLessThan(0.55)
    expect(best.hints).toContainEqual({ code: "avoid-busy", side: "left" })
  })

  test("tường trống: đặt đúng đường 1/3 (hoặc giữa), chừa khoảng trống phía trên đầu", () => {
    const { best } = analyzeFrame(plainWall())
    const toThird = Math.min(
      Math.abs(cx(best.rect) - 1 / 3),
      Math.abs(cx(best.rect) - 2 / 3),
      Math.abs(cx(best.rect) - 0.5)
    )
    expect(toThird).toBeLessThan(0.04)
    expect(best.rect.y).toBeGreaterThanOrEqual(0.05 - 1e-9)
    expect(best.rect.y).toBeLessThanOrEqual(0.14 + 1e-9)
    expect(best.hints.length).toBe(0)
  })

  test("đường chân trời không cắt qua vùng đầu/cổ của khung gợi ý", () => {
    for (const y of [0.2, 0.3, 0.45]) {
      const { best } = analyzeFrame(horizonAt(y))
      const headZoneEnd = best.rect.y + best.rect.h * 0.28
      const inHead =
        (best.horizon?.y ?? -1) >= best.rect.y && (best.horizon?.y ?? -1) <= headZoneEnd
      expect(inHead).toBe(false)
      expect(best.hints).toContainEqual({ code: "horizon-clear" })
    }
  })

  test("cảnh tối / quá sáng / quá nhiều chi tiết được báo trong hints và quality", () => {
    expect(analyzeFrame(darkRoom()).best.quality.brightness).toBe("dark")
    expect(analyzeFrame(darkRoom()).best.hints).toContainEqual({ code: "scene-dark" })
    expect(analyzeFrame(busyEverywhere()).best.quality.busy).toBe(true)
    expect(analyzeFrame(busyEverywhere()).best.hints).toContainEqual({ code: "scene-busy" })
    const white = makeFrame(() => 245)
    expect(analyzeFrame(white).best.quality.brightness).toBe("bright")
  })

  test("độ tin cậy phản ánh chỗ đứng tốt nhất có sạch không: cao khi có chỗ sạch, gần 0 khi chỗ nào cũng xấu", () => {
    expect(analyzeFrame(plainWall()).best.confidence).toBeGreaterThan(0.7)
    expect(analyzeFrame(windowOnLeft()).best.confidence).toBeGreaterThan(0.7)
    expect(analyzeFrame(clutterOnRight()).best.confidence).toBeGreaterThan(0.7)
    expect(analyzeFrame(busyEverywhere()).best.confidence).toBeLessThan(LOW_CONFIDENCE)
    expect(analyzeFrame(darkRoom()).best.confidence).toBeLessThan(LOW_CONFIDENCE)
  })

  test("câu chữ: cảnh có chỗ đẹp không bị khuyên xoay máy; cảnh xấu mọi nơi thì có", () => {
    const fine = suggestionMessages(analyzeFrame(windowOnLeft()).best)
    expect(fine.join(" ")).toContain("lệch sang phải")
    expect(fine.join(" ")).not.toContain("xoay máy")
    expect(suggestionMessages(analyzeFrame(busyEverywhere()).best).join(" ")).toContain("xoay máy")
  })

  test("bất biến trên 150 cảnh ngẫu nhiên: khung nằm trong ảnh, đúng tỉ lệ, điểm hữu hạn, kết quả xác định", () => {
    for (let seed = 1; seed <= 150; seed++) {
      const frame = randomScene(seed)
      const { best } = analyzeFrame(frame)
      const r = best.rect
      expect(r.x).toBeGreaterThanOrEqual(0)
      expect(r.y).toBeGreaterThanOrEqual(0)
      expect(r.x + r.w).toBeLessThanOrEqual(1)
      expect(r.y + r.h).toBeLessThanOrEqual(1)
      const aspect = (r.w * SYNTH_WIDTH) / (r.h * SYNTH_HEIGHT)
      expect(Math.abs(aspect - DEFAULT_SUBJECT_ASPECT)).toBeLessThan(1e-9)
      expect(Number.isFinite(best.score)).toBe(true)
      expect(best.confidence).toBeGreaterThanOrEqual(0)
      expect(best.confidence).toBeLessThanOrEqual(1)
      expect(analyzeFrame(frame).best.rect).toEqual(r)
    }
  })

  test("scoreOf khớp điểm của khung tốt nhất", () => {
    const analysis = analyzeFrame(windowOnLeft())
    expect(analysis.scoreOf(analysis.best.rect)).toBeCloseTo(analysis.best.score, 12)
  })

  test("khung hình quá nhỏ hoặc thiếu dữ liệu thì báo lỗi rõ ràng", () => {
    expect(() => analyzeFrame({ width: 8, height: 8, luma: new Uint8Array(64) })).toThrow("quá nhỏ")
    expect(() => analyzeFrame({ width: 32, height: 32, luma: new Uint8Array(10) })).toThrow(
      "thiếu dữ liệu"
    )
  })

  test("tốc độ: trung bình dưới 8 ms cho khung 96×128 (ngân sách của máy chậm; thực tế thường dưới 2 ms)", () => {
    const frame = windowOnLeft()
    analyzeFrame(frame)
    const runs = 40
    const start = performance.now()
    for (let i = 0; i < runs; i++) analyzeFrame(frame)
    const perFrame = (performance.now() - start) / runs
    console.log(`analyzeFrame: ${perFrame.toFixed(2)} ms/khung`)
    expect(perFrame).toBeLessThan(8)
  })
})

describe("candidateRects", () => {
  test("khung engine chọn nằm trong tập ứng viên và là khung điểm cao nhất của tập đó", () => {
    const frame = windowOnLeft()
    const analysis = analyzeFrame(frame)
    const candidates = candidateRects(frame.width / frame.height)
    expect(candidates.length).toBeGreaterThan(1000)
    expect(candidates).toContainEqual(analysis.best.rect)
    const top = Math.max(...candidates.map((r) => analysis.scoreOf(r)))
    expect(analysis.best.score).toBeCloseTo(top, 12)
  })

  test("mọi khung ứng viên nằm trọn trong khung hình", () => {
    for (const r of candidateRects(0.75)) {
      expect(r.x).toBeGreaterThanOrEqual(0)
      expect(r.y).toBeGreaterThanOrEqual(0)
      expect(r.x + r.w).toBeLessThanOrEqual(1)
      expect(r.y + r.h).toBeLessThanOrEqual(1)
    }
  })

  test("đổi tỉ lệ người hoặc chiều cao thì tập ứng viên đổi theo; không có khung hợp lệ thì rỗng", () => {
    const base = candidateRects(0.75).length
    expect(candidateRects(0.75, { heights: [0.7] }).length).toBeLessThan(base)
    expect(candidateRects(0.75, { subjectAspect: 5 })).toEqual([])
  })
})
