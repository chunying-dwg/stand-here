import { describe, expect, test } from "bun:test"
import { plainWall, darkRoom } from "../../src/engine/synthetic"
import type { BuiltScene } from "./cache"
import { evaluate, type EvalImage } from "./evaluate"
import { formatAgreement, formatReport, MIN_RELIABLE_IMAGES } from "./report"
import { GRID_H, GRID_W } from "./metrics"

const N = GRID_W * GRID_H
const scene = (frame: ReturnType<typeof plainWall>): BuiltScene => ({ frame, occupancy: new Float32Array(N), closeness: new Float32Array(N).fill(0.5), lines: [] })
const full = { x: 0, y: 0, w: 1, h: 1 }

describe("formatReport", () => {
  const images: EvalImage[] = [
    { id: "a", scene: scene(plainWall(1)), label: { status: "labeled", noGoodSpot: false, good: [full], bad: [] }, group: "tường" },
    { id: "b", scene: scene(darkRoom(1)), label: { status: "labeled", noGoodSpot: true, good: [], bad: [] }, group: "trong nhà" },
  ]
  const text = formatReport("an", evaluate(images))

  test("nêu người gán, số ảnh từng loại và cảnh báo khi ít ảnh", () => {
    expect(text).toContain("Người gán: an")
    expect(text).toContain("Ảnh đã chấm: 2 (1 có chỗ đẹp, 1 không có chỗ đẹp)")
    expect(text).toContain(`< ${MIN_RELIABLE_IMAGES}`)
    expect(text).toContain("đừng kết luận")
  })

  test("có một dòng cho mỗi cấu hình và phần so với luma", () => {
    for (const label of ["center", "luma (độ sáng)", "chiếm chỗ", "độ sâu", "full"]) expect(text).toContain(label)
    expect(text).toContain("So với luma")
    expect(text).toContain("chưa hiệu chỉnh")
  })

  test("chia theo loại cảnh khi có nhiều hơn một loại", () => {
    expect(text).toContain("Theo loại cảnh")
    expect(text).toContain("tường")
    expect(text).toContain("trong nhà")
  })

  test("đủ ảnh thì không còn cảnh báo", () => {
    const many: EvalImage[] = Array.from({ length: MIN_RELIABLE_IMAGES }, (_, i) => ({
      id: `m-${i}`,
      scene: scene(plainWall(i + 1)),
      label: { status: "labeled", noGoodSpot: false, good: [full], bad: [] },
    }))
    expect(formatReport("an", evaluate(many))).not.toContain("đừng kết luận")
  })

  test("báo cáo rỗng vẫn in được, không có NaN", () => {
    const empty = formatReport("an", evaluate([]))
    expect(empty).not.toContain("NaN")
    expect(empty).toContain("Ảnh đã chấm: 0")
  })
})

describe("formatAgreement", () => {
  test("chưa có ảnh chung thì nói rõ, không in 0%", () => {
    expect(formatAgreement("an", "binh", { nBoth: 0, sameNoGoodSpot: 0, meanGoodIoU: null, nIoU: 0 })).toContain("chưa có ảnh nào")
  })
  test("in độ trùng làm tròn phần trăm", () => {
    expect(formatAgreement("an", "binh", { nBoth: 10, sameNoGoodSpot: 9, meanGoodIoU: 0.654, nIoU: 8 })).toContain("65%")
  })
})
