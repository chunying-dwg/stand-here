import { describe, expect, test } from "bun:test"
import type { Frame, Rect } from "../../src/engine"
import { makeFrame, SYNTH_HEIGHT as H, SYNTH_WIDTH as W } from "../../src/engine/synthetic"
import { iou, jitter, meanIou, runStrategy, type SeqFrame, summarize, worldDrift } from "./strategies"

const TAU = Math.PI * 2
const pattern = (nx: number, ny: number): number => 130 + 20 * Math.sin(TAU * (4 * nx + 3 * ny)) + 15 * Math.sin(TAU * (9 * nx - 7 * ny + 0.2)) + (nx > 0.2 && nx < 0.5 && ny > 0.3 && ny < 0.6 ? 25 : 0)

/** Chuỗi tổng hợp: cảnh đứng yên, máy trôi đều sang phải `speed` điểm/khung. Người đứng ở giữa cảnh; mô hình "thấy" người ở đúng chỗ tại mọi khung. */
function sequence(n: number, speed: number): SeqFrame[] {
  return Array.from({ length: n }, (_, t) => {
    const dx = Math.round(-speed * t) // nội dung trôi trái khi máy sang phải
    const frame: Frame = makeFrame((nx, ny) => pattern(nx - dx / W, ny), 100 + t, 3)
    const occupancy = new Float32Array(W * H)
    for (let y = 30; y < 110; y++) for (let x = 0; x < W; x++) if (x - dx >= 36 && x - dx < 60) occupancy[y * W + x] = 1
    return { frame, scene: { width: W, height: H, occupancy }, content: { x: dx / W, y: 0 } }
  })
}

describe("thước đo", () => {
  const r = (x: number, y: number, w = 0.4, h = 0.7): Rect => ({ x, y, w, h })
  test("iou: giống hệt 1, rời nhau 0, giao nửa 1/3", () => {
    expect(iou(r(0.1, 0.1), r(0.1, 0.1))).toBe(1)
    expect(iou(r(0, 0, 0.2, 0.2), r(0.5, 0.5, 0.2, 0.2))).toBe(0)
    expect(iou(r(0, 0, 0.2, 0.2), r(0.1, 0, 0.2, 0.2))).toBeCloseTo(1 / 3, 9)
  })
  test("meanIou trung bình đúng; độ dài khác nhau bị từ chối", () => {
    expect(meanIou([r(0, 0), r(0.5, 0)], [r(0, 0), r(0.5, 0)])).toBe(1)
    expect(() => meanIou([r(0, 0)], [])).toThrow(/cùng độ dài/)
  })
  test("jitter: đứng yên 0; mỗi khung nhích 0,01 ngang thì 0,01", () => {
    expect(jitter([r(0.1, 0.1), r(0.1, 0.1), r(0.1, 0.1)])).toBe(0)
    expect(jitter([r(0.1, 0), r(0.11, 0), r(0.12, 0), r(0.13, 0)])).toBeCloseTo(0.01, 12)
    expect(jitter([r(0, 0)])).toBe(0)
  })
  test("worldDrift: khung đi đúng theo nội dung thì 0; đứng yên trên màn hình trong khi nội dung trôi thì bằng độ lệch chuẩn của nội dung", () => {
    const content = [0, -0.02, -0.04, -0.06].map((x) => ({ x, y: 0 }))
    expect(worldDrift(content.map((c) => r(0.3 + c.x, 0.1)), content)).toBeCloseTo(0, 12)
    const sd = Math.sqrt([0, -0.02, -0.04, -0.06].reduce((s, v) => s + (v + 0.03) ** 2, 0) / 4)
    expect(worldDrift(content.map(() => r(0.3, 0.1)), content)).toBeCloseTo(sd, 12)
    expect(() => worldDrift([r(0, 0)], [])).toThrow(/độ dịch/)
  })
})

describe("runStrategy: lịch chạy mô hình", () => {
  const seq = sequence(21, 0)
  test("fresh: dùng cảnh ở mọi khung; luma: không dùng; số lần chạy", () => {
    const fresh = runStrategy({ kind: "fresh" }, seq, { latency: 2 })
    expect(fresh.usedScene.every(Boolean)).toBe(true)
    expect(fresh.runs).toBe(21)
    const luma = runStrategy({ kind: "luma" }, seq, { latency: 2 })
    expect(luma.usedScene.some(Boolean)).toBe(false)
    expect(luma.runs).toBe(0)
  })

  test("stale/tracked every=5, trễ 2: chạy ở khung 0,5,10,15,20; cảnh có từ khung 2", () => {
    for (const kind of ["stale", "tracked"] as const) {
      const t = runStrategy({ kind, every: 5 }, seq, { latency: 2 })
      expect(t.runs).toBe(5)
      expect(t.usedScene.slice(0, 2)).toEqual([false, false])
      expect(t.usedScene.slice(2).every(Boolean)).toBe(true)
    }
  })

  test("độ dài các dãy bằng số khung; khung hiển thị nằm trong ảnh", () => {
    const t = runStrategy({ kind: "tracked", every: 5 }, seq, { latency: 2 })
    expect([t.rects.length, t.shown.length, t.confidence.length, t.usedScene.length]).toEqual([21, 21, 21, 21])
    for (const s of t.shown) expect(s.x).toBeGreaterThanOrEqual(0)
  })
})

describe("runStrategy: bù chuyển động có tác dụng trên chuỗi tổng hợp có đáp án", () => {
  // Máy quét đều sang phải 1 điểm/khung (≈1%/khung); người cố định trong cảnh nên trôi trái theo nội dung.
  const seq = sequence(40, 1)
  const fresh = runStrategy({ kind: "fresh" }, seq, { latency: 0 })
  const content = seq.map((s) => s.content)
  const stale = summarize(runStrategy({ kind: "stale", every: 8 }, seq, { latency: 2 }), fresh, content)
  const tracked = summarize(runStrategy({ kind: "tracked", every: 8 }, seq, { latency: 2 }), fresh, content)

  test("có bù thì khung gợi ý gần với mức lý tưởng (mô hình chạy mọi khung) hơn là dùng cảnh cũ", () => {
    console.log(`  tổng hợp, quét 1 px/khung, 8 khung/lần: agreement stale ${stale.agreement.toFixed(2)} tracked ${tracked.agreement.toFixed(2)}`)
    expect(tracked.agreement).toBeGreaterThan(stale.agreement)
  })

  test("thiệt hại (regret) so với mức lý tưởng: fresh bằng 0; có bù nhỏ hơn dùng cảnh cũ và hơn bỏ mô hình", () => {
    const luma = runStrategy({ kind: "luma" }, seq, { latency: 2 })
    const staleTl = runStrategy({ kind: "stale", every: 8 }, seq, { latency: 2 })
    const trackedTl = runStrategy({ kind: "tracked", every: 8 }, seq, { latency: 2 })
    expect(fresh.regretRaw.every((v) => v === 0)).toBe(true)
    const m = (xs: readonly number[]): number => xs.reduce((s, v) => s + v, 0) / xs.length
    console.log(`  regret thô: luma ${m(luma.regretRaw).toFixed(3)} stale ${m(staleTl.regretRaw).toFixed(3)} tracked ${m(trackedTl.regretRaw).toFixed(3)}`)
    expect(m(trackedTl.regretRaw)).toBeLessThan(m(staleTl.regretRaw))
    expect(m(trackedTl.regretRaw)).toBeLessThan(m(luma.regretRaw))
    expect(m(luma.regretRaw)).toBeGreaterThan(0)
  })

  test("đếm đúng số lần khung đích đổi chỗ: cảnh đứng yên thì không đổi", () => {
    const still = sequence(30, 0)
    expect(runStrategy({ kind: "fresh" }, still, { latency: 0 }).switches).toBe(0)
    const t = runStrategy({ kind: "tracked", every: 5 }, still, { latency: 2 })
    expect(t.switches).toBeLessThanOrEqual(2) // một lần khi cảnh mô hình tới thay cho chỉ độ sáng
  })

  test("cùng chi phí: số lần chạy mô hình như nhau", () => {
    expect(tracked.runs).toBe(stale.runs)
  })
})
