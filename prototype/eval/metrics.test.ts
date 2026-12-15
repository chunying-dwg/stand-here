import { describe, expect, test } from "bun:test"
import type { Rect } from "../../src/engine"
import { BAD_COVER_LIMIT, chanceRate, classify, coverage, GRID_H, GRID_W, judge, mcnemarExact, rasterize, SUCCESS_GOOD_COVER, summarize, truthOf, wilson } from "./metrics"

const R = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h })
const truth = (good: Rect[], bad: Rect[] = [], noGoodSpot = false) => truthOf({ good, bad, noGoodSpot })

describe("rasterize / coverage", () => {
  test("toàn khung phủ đủ mọi ô, vùng chồng nhau không cộng dồn", () => {
    const all = rasterize([R(0, 0, 1, 1)])
    expect(all.reduce((s, v) => s + v, 0)).toBe(GRID_W * GRID_H)
    expect(rasterize([R(0, 0, 0.5, 0.5), R(0, 0, 0.5, 0.5), R(0.25, 0.25, 0.25, 0.25)])).toEqual(rasterize([R(0, 0, 0.5, 0.5)]))
  })

  test("nửa trái của khung: độ phủ của các khung đúng như tính tay", () => {
    const left = rasterize([R(0, 0, 0.5, 1)])
    expect(coverage(R(0.1, 0.1, 0.3, 0.5), left)).toBe(1)
    expect(coverage(R(0.6, 0.1, 0.3, 0.5), left)).toBe(0)
    expect(coverage(R(0.35, 0.1, 0.3, 0.5), left)).toBeCloseTo(0.5, 1) // 0.35..0.65, nửa nằm trong
  })

  test("vùng cực nhỏ hoặc sát mép vẫn dày ít nhất một ô, không ra NaN", () => {
    expect(Number.isFinite(coverage(R(0.9999, 0.9999, 0.0001, 0.0001), rasterize([R(0, 0, 1, 1)])))).toBe(true)
  })
})

describe("classify / judge", () => {
  const t = truth([R(0, 0, 0.5, 1)], [R(0.5, 0, 0.5, 1)])

  test("khung nằm trong vùng good: success", () => {
    expect(classify(R(0.05, 0.1, 0.3, 0.7), t).outcome).toBe("success")
  })
  test("khung nằm trong vùng bad: in-bad", () => {
    expect(classify(R(0.55, 0.1, 0.3, 0.7), t).outcome).toBe("in-bad")
  })
  test("khung ở vùng chưa ai gán: miss", () => {
    expect(classify(R(0.1, 0.1, 0.3, 0.7), truth([R(0.6, 0, 0.4, 1)])).outcome).toBe("miss")
  })
  test("ngưỡng: đúng bằng SUCCESS_GOOD_COVER thì đạt, thiếu một chút thì không", () => {
    // vùng good rộng 0.2 trên khung rộng 0.4 + vùng không gán: độ phủ 0,5 < 0,7
    expect(classify(R(0, 0.1, 0.4, 0.7), truth([R(0, 0, 0.2, 1)])).outcome).toBe("miss")
    expect(SUCCESS_GOOD_COVER).toBe(0.7)
    expect(BAD_COVER_LIMIT).toBe(0.2)
  })
  test("khung lấn vùng bad quá ngưỡng thì in-bad dù phần lớn vẫn nằm trong vùng good", () => {
    const both = truth([R(0, 0, 1, 1)], [R(0, 0, 0.5, 1)]) // good phủ hết, bad phủ nửa trái
    expect(classify(R(0.2, 0.1, 0.4, 0.7), both).outcome).toBe("in-bad")
  })

  test("judge: ảnh có chỗ đẹp trả outcome; ảnh không có chỗ đẹp trả null và xét việc từ chối", () => {
    expect(judge(R(0.05, 0.1, 0.3, 0.7), 0.9, t)).toEqual({ noGoodSpot: false, outcome: "success", abstained: false })
    expect(judge(R(0.05, 0.1, 0.3, 0.7), 0.1, t).abstained).toBe(true)
    expect(judge(R(0.05, 0.1, 0.3, 0.7), 0.1, truth([], [], true))).toEqual({ noGoodSpot: true, outcome: null, abstained: true })
  })
})

describe("summarize", () => {
  test("đếm đúng từng loại, tách riêng ảnh không có chỗ đẹp", () => {
    const s = summarize([
      { noGoodSpot: false, outcome: "success", abstained: false },
      { noGoodSpot: false, outcome: "success", abstained: true }, // đúng chỗ nhưng lại khuyên xoay máy
      { noGoodSpot: false, outcome: "in-bad", abstained: false },
      { noGoodSpot: false, outcome: "miss", abstained: false },
      { noGoodSpot: true, outcome: null, abstained: true },
      { noGoodSpot: true, outcome: null, abstained: false },
    ])
    expect(s).toEqual({ nGood: 4, nNone: 2, success: 2, inBad: 1, miss: 1, falseAbstain: 1, abstainCorrect: 1 })
  })
  test("danh sách rỗng cho toàn số không", () => {
    expect(summarize([])).toEqual({ nGood: 0, nNone: 0, success: 0, inBad: 0, miss: 0, falseAbstain: 0, abstainCorrect: 0 })
  })
})

describe("chanceRate", () => {
  test("vùng good là toàn khung: mọi ứng viên đều đúng", () => {
    expect(chanceRate(truth([R(0, 0, 1, 1)]), 0.75)).toBe(1)
  })
  test("vùng good chỉ là nửa trái: mức may rủi thấp hơn 1 và cao hơn 0", () => {
    const c = chanceRate(truth([R(0, 0, 0.5, 1)]), 0.75)
    expect(c).toBeGreaterThan(0.1)
    expect(c).toBeLessThan(0.6)
  })
  test("ảnh không có chỗ đẹp thì báo lỗi thay vì trả số vô nghĩa", () => {
    expect(() => chanceRate(truth([], [], true), 0.75)).toThrow()
  })
})

describe("wilson", () => {
  test("khớp giá trị tham chiếu đã biết", () => {
    const w = wilson(8, 10) // Wilson 95%: khoảng 0,490 đến 0,943
    expect(w.lo).toBeCloseTo(0.49, 2)
    expect(w.hi).toBeCloseTo(0.943, 2)
  })
  test("n=0 là không biết gì; k=0 và k=n vẫn nằm trong [0,1]", () => {
    expect(wilson(0, 0)).toEqual({ lo: 0, hi: 1 })
    const none = wilson(0, 20)
    expect(none.lo).toBe(0)
    expect(none.hi).toBeGreaterThan(0.1)
    const all = wilson(20, 20)
    expect(all.hi).toBe(1)
    expect(all.lo).toBeLessThan(0.9)
  })
  test("mẫu càng lớn khoảng càng hẹp", () => {
    const a = wilson(8, 10)
    const b = wilson(80, 100)
    expect(b.hi - b.lo).toBeLessThan(a.hi - a.lo)
  })
})

describe("mcnemarExact", () => {
  test("không có ảnh nào khác nhau: p = 1", () => {
    expect(mcnemarExact(0, 0)).toBe(1)
  })
  test("giá trị tham chiếu đã biết", () => {
    expect(mcnemarExact(5, 5)).toBe(1) // đối xứng hoàn toàn
    expect(mcnemarExact(0, 10)).toBeCloseTo(2 / 1024, 6) // 2 * 0,5^10
    expect(mcnemarExact(10, 0)).toBeCloseTo(2 / 1024, 6) // đối xứng theo hai chiều
    expect(mcnemarExact(2, 8)).toBeCloseTo(0.109375, 6) // 2 * (1+10+45)/1024
  })
  test("không vượt quá 1 và từ chối n quá lớn", () => {
    expect(mcnemarExact(4, 5)).toBeLessThanOrEqual(1)
    expect(() => mcnemarExact(600, 600)).toThrow()
  })
})
