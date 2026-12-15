import { describe, expect, test } from "bun:test"
import { pickSubject } from "./subject-pick"
import type { YoloResult } from "./yolo-seg"

const det = (classId: number, score: number) => ({ classId, score, box: { x: 0, y: 0, w: 1, h: 1 }, coeffs: new Float32Array(0) })
const maskOf = (cells: number, on: number) => Uint8Array.from({ length: cells }, (_, i) => (i < on ? 1 : 0))
const result = (items: { classId: number; score: number; on: number }[], cells = 100): YoloResult => ({
  detections: items.map((i) => det(i.classId, i.score)),
  masks: items.map((i) => maskOf(cells, i.on)),
  occupancy: new Float32Array(cells),
})

describe("pickSubject", () => {
  test("lấy người có mặt nạ lớn nhất, bỏ vật không phải người", () => {
    const r = result([{ classId: 0, score: 0.9, on: 10 }, { classId: 56, score: 0.9, on: 60 }, { classId: 0, score: 0.8, on: 30 }])
    const picked = pickSubject(r, 100)
    expect(picked?.index).toBe(2)
    expect(picked?.area).toBeCloseTo(0.3, 10)
    expect(picked?.mask.length).toBe(100)
    expect(picked?.mask.reduce((a, b) => a + b, 0)).toBe(30)
  })

  test("không có người, người quá mờ (điểm thấp) hoặc quá nhỏ thì không có chủ thể", () => {
    expect(pickSubject(result([{ classId: 56, score: 0.9, on: 50 }]), 100)).toBeNull()
    expect(pickSubject(result([{ classId: 0, score: 0.2, on: 50 }]), 100)).toBeNull()
    expect(pickSubject(result([{ classId: 0, score: 0.9, on: 0 }]), 100)).toBeNull()
    expect(pickSubject(result([]), 100)).toBeNull()
  })
})
