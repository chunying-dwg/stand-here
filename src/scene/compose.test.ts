import { describe, expect, test } from "bun:test"
import type { Frame, SceneUnderstanding } from "../engine"
import { composeScene } from "./compose"

const frame = (width: number, height: number): Frame => ({ width, height, luma: new Uint8Array(width * height) })
const rect = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 }

describe("composeScene", () => {
  test("không có độ sâu và không có chủ thể: null (engine chạy như chưa có cảnh)", () => {
    expect(composeScene(frame(8, 8), null, null)).toBeNull()
  })

  test("chỉ có chủ thể: mặt nạ chủ thể đúng cỡ khung, không có độ gần", () => {
    const scene = composeScene(frame(8, 8), null, rect)
    expect(scene?.width).toBe(8)
    expect(scene?.height).toBe(8)
    expect(scene?.subject?.length).toBe(64)
    expect(scene?.closeness).toBeUndefined()
  })

  test("chỉ có độ sâu (đã bù chuyển động): giữ nguyên độ gần, không có chủ thể", () => {
    const tracked: SceneUnderstanding = { width: 8, height: 8, closeness: new Float32Array(64).fill(0.5) }
    const scene = composeScene(frame(8, 8), tracked, null)
    expect(scene?.closeness).toBe(tracked.closeness)
    expect(scene?.subject).toBeUndefined()
  })

  test("lưới đất (suy từ độ sâu) đi qua nguyên vẹn, cùng với độ gần", () => {
    const ground = new Float32Array(64).fill(1)
    const tracked: SceneUnderstanding = { width: 8, height: 8, closeness: new Float32Array(64).fill(0.5), ground }
    const scene = composeScene(frame(8, 8), tracked, rect)
    expect(scene?.ground).toBe(ground)
    expect(scene?.closeness).toBe(tracked.closeness)
  })

  test("có cả hai: độ gần của cảnh và mặt nạ chủ thể cùng có mặt", () => {
    const tracked: SceneUnderstanding = { width: 8, height: 8, closeness: new Float32Array(64).fill(0.5) }
    const scene = composeScene(frame(8, 8), tracked, rect)
    expect(scene?.closeness?.length).toBe(64)
    expect(scene?.subject?.length).toBe(64)
  })

  test("cảnh khác cỡ khung thì ném lỗi, không đưa lưới lệch vào engine", () => {
    const tracked: SceneUnderstanding = { width: 4, height: 4, closeness: new Float32Array(16) }
    expect(() => composeScene(frame(8, 8), tracked, null)).toThrow()
  })

  test("đường thẳng dò từ chính khung này: có đường thì cảnh có đường kể cả khi không có gì khác", () => {
    const lines = [{ x1: 0.1, y1: 0.9, x2: 0.4, y2: 0.2 }]
    const scene = composeScene(frame(8, 8), null, null, lines)
    expect(scene).toEqual({ width: 8, height: 8, lines })
  })

  test("đường thẳng đi cùng độ sâu và chủ thể mà không làm mất chúng", () => {
    const tracked: SceneUnderstanding = { width: 8, height: 8, closeness: new Float32Array(64).fill(0.5) }
    const lines = [{ x1: 0.1, y1: 0.9, x2: 0.4, y2: 0.2 }]
    const scene = composeScene(frame(8, 8), tracked, rect, lines)
    expect(scene?.lines).toBe(lines)
    expect(scene?.closeness).toBe(tracked.closeness)
    expect(scene?.subject?.length).toBe(64)
  })

  test("không truyền đường thẳng: như cũ (không có trường lines)", () => {
    const tracked: SceneUnderstanding = { width: 8, height: 8, closeness: new Float32Array(64).fill(0.5) }
    expect(composeScene(frame(8, 8), tracked, null)?.lines).toBeUndefined()
  })
})
