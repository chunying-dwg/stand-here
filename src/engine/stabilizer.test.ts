import { describe, expect, test } from "bun:test"
import { RectStabilizer, signature, signatureDistance } from "./stabilizer"
import { analyzeFrame } from "./suggest"
import { clutterOnRight, plainWall, windowOnLeft, windowOnRight } from "./synthetic"
import type { Rect } from "./types"

const dist = (a: Rect, b: Rect): number =>
  Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.w - b.w) + Math.abs(a.h - b.h)

describe("chữ ký khung hình", () => {
  test("cùng cảnh khác nhiễu → rất gần nhau; khác cảnh → xa nhau", () => {
    const same = signatureDistance(signature(windowOnLeft(1)), signature(windowOnLeft(2)))
    const different = signatureDistance(signature(windowOnLeft(1)), signature(plainWall(1)))
    expect(same).toBeLessThan(2)
    expect(different).toBeGreaterThan(14)
  })
})

describe("RectStabilizer", () => {
  test("cảnh tĩnh: khung đích không đổi, khung hiển thị hội tụ về đích", () => {
    const stabilizer = new RectStabilizer()
    let last = stabilizer.update(windowOnLeft(1), analyzeFrame(windowOnLeft(1)))
    const first = last.target
    for (let i = 2; i <= 30; i++) {
      const frame = windowOnLeft(i)
      last = stabilizer.update(frame, analyzeFrame(frame))
      expect(last.target).toEqual(first)
      expect(last.sceneChanged).toBe(false)
    }
    expect(dist(last.rect, first)).toBeLessThan(0.001)
  })

  test("nhiễu cảm biến giữa các khung không làm khung đích nhảy", () => {
    const stabilizer = new RectStabilizer()
    const targets = new Set<string>()
    for (let i = 1; i <= 40; i++) {
      const frame = clutterOnRight(i)
      const result = stabilizer.update(frame, analyzeFrame(frame))
      if (i > 2) targets.add(JSON.stringify(result.target))
    }
    // Có thể đổi vài lần ở đầu do nhiễu nền lộn xộn khác nhau, nhưng không được đổi liên tục.
    expect(targets.size).toBeLessThanOrEqual(3)
  })

  test("đổi cảnh: đích chuyển sang khung mới ngay lập tức, khung hiển thị trượt dần", () => {
    const stabilizer = new RectStabilizer()
    const before = windowOnLeft(1)
    for (let i = 0; i < 5; i++) stabilizer.update(before, analyzeFrame(before))
    const after = clutterOnRight(1)
    const afterBest = analyzeFrame(after).best.rect
    const result = stabilizer.update(after, analyzeFrame(after))
    expect(result.sceneChanged).toBe(true)
    expect(result.holding).toBe(false)
    expect(result.target).toEqual(afterBest)
    expect(dist(result.rect, afterBest)).toBeGreaterThan(0.01)
    let shown = result.rect
    for (let i = 0; i < 20; i++) shown = stabilizer.update(after, analyzeFrame(after)).rect
    expect(dist(shown, afterBest)).toBeLessThan(0.01)
  })

  test("hysteresis: khung mới chỉ thay sau vài khung hình liên tiếp hơn hẳn", () => {
    // sceneChange = 255 tắt nhận diện đổi cảnh để chỉ còn hysteresis tác động.
    const stabilizer = new RectStabilizer({ switchAfter: 4, sceneChange: 255 })
    // Cửa sổ bên phải → khung đích nằm bên trái; sau đó cửa sổ chuyển sang bên trái, đúng chỗ khung đang đứng.
    const start = windowOnRight(1)
    stabilizer.update(start, analyzeFrame(start))
    const startTarget = stabilizer.update(start, analyzeFrame(start)).target
    expect(startTarget.x + startTarget.w / 2).toBeLessThan(0.5)

    const moved = windowOnLeft(3)
    const results = [1, 2, 3, 4, 5].map(() => stabilizer.update(moved, analyzeFrame(moved)))
    expect(results.map((r) => r.holding)).toEqual([true, true, true, false, true])
    expect(results[0]?.target).toEqual(startTarget)
    expect(results[2]?.target).toEqual(startTarget)
    const newTarget = results[3]?.target
    expect(newTarget).not.toEqual(startTarget)
    expect((newTarget?.x ?? 0) + (newTarget?.w ?? 0) / 2).toBeGreaterThan(0.5)
  })

  test("reset: quên hết trạng thái, lần cập nhật kế tiếp hiện thẳng tại đích", () => {
    const stabilizer = new RectStabilizer()
    const a = windowOnLeft(1)
    stabilizer.update(a, analyzeFrame(a))
    stabilizer.reset()
    const b = clutterOnRight(1)
    const result = stabilizer.update(b, analyzeFrame(b))
    expect(dist(result.rect, analyzeFrame(b).best.rect)).toBeLessThan(1e-9)
  })
})
