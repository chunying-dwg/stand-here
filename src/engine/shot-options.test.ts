import { describe, expect, test } from "bun:test"
import { analyzeFrame, engineShotOf, SHOT_STYLES } from "./index"
import { plainWall } from "./synthetic"

describe("kiểu khung trên màn hình → tuỳ chọn engine (Nửa người = người đứng gần máy, neo mép dưới ảnh)", () => {
  test("có chân trời: chỉ Nửa người ép neo đáy; Toàn thân và Chân dung đi thẳng như cũ", () => {
    expect(engineShotOf("half", true)).toEqual({ shot: "half", nearCamera: true })
    expect(engineShotOf("full", true)).toEqual({ shot: "full", nearCamera: false })
    expect(engineShotOf("portrait", true)).toEqual({ shot: "portrait", nearCamera: false })
  })

  test("không có chân trời (zoom lớn, máy chưa có góc): Nửa người giữ khung thường vì khung neo sẽ dồn lên đỉnh ảnh", () => {
    for (const shot of SHOT_STYLES) expect(engineShotOf(shot, false)).toEqual({ shot, nearCamera: false })
  })

  test("không đổi kiểu chụp truyền vào", () => {
    for (const shot of SHOT_STYLES) expect(engineShotOf(shot, true).shot).toBe(shot)
  })

  test("qua engine: Nửa người chạm mép dưới ảnh; Toàn thân và Chân dung thì không", () => {
    const wall = plainWall(1)
    const bottomOf = (shot: (typeof SHOT_STYLES)[number], hasHorizon: boolean) => {
      const o = engineShotOf(shot, hasHorizon)
      const a = analyzeFrame(wall, { shot: o.shot, ...(o.nearCamera ? { nearCamera: true } : {}), ...(hasHorizon ? { horizonY: 0.5 } : {}) })
      return a.best.rect.y + a.best.rect.h
    }
    expect(bottomOf("half", true)).toBeCloseTo(1, 10)
    expect(bottomOf("full", true)).toBeLessThan(0.99)
    expect(bottomOf("portrait", true)).toBeLessThan(0.99)
    expect(bottomOf("half", false)).toBeLessThan(0.99)
  })
})
