import { describe, expect, test } from "bun:test"
import { BACKGROUND_KINDS, backgroundHints, type BackgroundKind } from "./background"
import { framingHints, horizonHints } from "./composition"
import { compositionMessage, layoutTips } from "./messages"
import { elevationChangeFor, horizonYFromElevation } from "./perspective"
import {
  GOLDEN_HIGH,
  GOLDEN_LOW,
  type LineRule,
  nearestLine,
  RULE_LINES,
  type RuleStyle,
} from "./rules"
import { analyzeFrame } from "./suggest"
import { horizonAt, makeFrame, plainWall, randomScene, windowOnLeft } from "./synthetic"
import type { Rect, Suggestion } from "./types"

const centerOf = (rect: Rect): number => rect.x + rect.w / 2
/** Khung bất kỳ có tâm ngang ở `cx`. */
const rectAt = (cx: number, w = 0.3): Rect => ({ x: cx - w / 2, y: 0.1, w, h: 0.5 })
const CONCRETE_RULES: readonly LineRule[] = ["center", "thirds", "golden"]
const distanceToRule = (cx: number, rule: LineRule): number => nearestLine(cx, rule).distance

describe("các đường quy tắc", () => {
  test("tỷ lệ vàng: hai điểm chia đối xứng, phần lớn / phần bé = φ", () => {
    expect(GOLDEN_LOW + GOLDEN_HIGH).toBeCloseTo(1, 12)
    expect(GOLDEN_HIGH / GOLDEN_LOW).toBeCloseTo((1 + Math.sqrt(5)) / 2, 10)
    expect(GOLDEN_LOW).toBeCloseTo(0.382, 3)
  })

  test("nearestLine: gọi tên theo đường gần nhất, đường 1/3 và đường vàng không lẫn", () => {
    expect(nearestLine(0.5, "auto")).toMatchObject({ rule: "center", line: 0.5, distance: 0 })
    expect(nearestLine(0.34, "auto")).toMatchObject({ rule: "thirds", line: 1 / 3 })
    expect(nearestLine(0.38, "auto")).toMatchObject({ rule: "golden", line: GOLDEN_LOW })
    // 0,36 cách đường vàng 0,022 và cách đường 1/3 0,027: đường vàng gần hơn.
    expect(nearestLine(0.36, "auto").rule).toBe("golden")
    expect(nearestLine(0.7, "auto")).toMatchObject({ rule: "thirds", line: 2 / 3 })
    // Quy tắc cụ thể chỉ xét đường của chính nó.
    expect(nearestLine(0.5, "thirds").distance).toBeCloseTo(1 / 6, 10)
    expect(nearestLine(0.5, "golden").distance).toBeCloseTo(0.5 - GOLDEN_LOW, 10)
    expect(nearestLine(0.1, "center")).toMatchObject({ rule: "center", line: 0.5 })
  })
})

describe("engine với quy tắc bố cục", () => {
  test('"auto" và không truyền quy tắc cho kết quả y hệt nhau trên 32 cảnh (đường cũ không đổi)', () => {
    const frames = [
      plainWall(),
      windowOnLeft(),
      ...Array.from({ length: 30 }, (_, i) => randomScene(i + 1)),
    ]
    for (const frame of frames) {
      const a = analyzeFrame(frame)
      const b = analyzeFrame(frame, { rule: "auto" })
      expect(b.best.rect).toEqual(a.best.rect)
      expect(b.best.score).toBe(a.best.score)
    }
  })

  test('điểm bố cục ngang của "auto" vẫn đúng công thức cũ (đường 1/3 đủ điểm, đường giữa 60%), không đổi theo quy tắc mới', () => {
    // Công thức cũ viết lại độc lập ở đây: so "auto" với chính nó (test trên) không bắt được việc cả hai cùng đổi công thức.
    const clampUnit = (v: number): number => Math.min(1, Math.max(0, v))
    const oldFormula = (cx: number): number =>
      Math.max(
        clampUnit(1 - Math.min(Math.abs(cx - 1 / 3), Math.abs(cx - 2 / 3)) / (1 / 6)),
        0.6 * clampUnit(1 - Math.abs(cx - 0.5) / (1 / 12))
      )
    const analysis = analyzeFrame(plainWall())
    for (let cx = 0.1; cx <= 0.9; cx += 0.025) {
      expect(analysis.partsOf(rectAt(cx)).thirds).toBeCloseTo(oldFormula(cx), 12)
    }
  })

  test("quy tắc cụ thể: điểm giảm tuyến tính từ 1 (trên đường) về 0 (cách 0,08), và chỉ nhìn đường của quy tắc đó", () => {
    const thirds = analyzeFrame(plainWall(), { rule: "thirds" })
    expect(thirds.partsOf(rectAt(1 / 3)).thirds).toBeCloseTo(1, 12)
    expect(thirds.partsOf(rectAt(1 / 3 + 0.04)).thirds).toBeCloseTo(0.5, 12)
    expect(thirds.partsOf(rectAt(1 / 3 + 0.08)).thirds).toBeCloseTo(0, 12)
    // Đường giữa không được thưởng khi đã chọn 1/3 (khác "auto", nơi nó được 60%).
    expect(thirds.partsOf(rectAt(0.5)).thirds).toBe(0)
    expect(analyzeFrame(plainWall(), { rule: "golden" }).partsOf(rectAt(GOLDEN_HIGH)).thirds).toBeCloseTo(1, 12)
  })

  test("tường trống: mỗi quy tắc đặt tâm người lên đúng đường của nó", () => {
    for (const rule of CONCRETE_RULES) {
      const best = analyzeFrame(plainWall(), { rule }).best
      expect(distanceToRule(centerOf(best.rect), rule)).toBeLessThan(0.02)
    }
  })

  test("1/3 và tỷ lệ vàng cho hai chỗ đứng khác nhau (không bị gộp thành một)", () => {
    const thirds = centerOf(analyzeFrame(plainWall(), { rule: "thirds" }).best.rect)
    const golden = centerOf(analyzeFrame(plainWall(), { rule: "golden" }).best.rect)
    const center = centerOf(analyzeFrame(plainWall(), { rule: "center" }).best.rect)
    expect(Math.abs(thirds - golden)).toBeGreaterThan(0.02)
    expect(Math.abs(center - 0.5)).toBeLessThan(0.02)
    // Đường vàng (0,382 / 0,618) nằm gần giữa khung hơn đường 1/3 (0,333 / 0,667), bất kể engine chọn bên nào.
    expect(Math.abs(golden - 0.5)).toBeLessThan(Math.abs(thirds - 0.5))
  })

  test("là sở thích chứ không bắt buộc: vệt sáng chói ngay đường giữa thì khung rời đường giữa, và gợi ý nói vì sao", () => {
    const glare = makeFrame((nx) => (nx > 0.4 && nx < 0.6 ? 252 : 140), 1)
    const best = analyzeFrame(glare, { rule: "center" }).best
    expect(Math.abs(centerOf(best.rect) - 0.5)).toBeGreaterThan(0.1)
    expect(framingHints(best.rect, "center")).toContainEqual({ code: "line-scene", rule: "center" })
  })
})

describe("framingHints theo quy tắc", () => {
  test("tâm nằm trên đường thì gọi tên quy tắc và bên nào", () => {
    expect(framingHints(rectAt(0.5), "center")).toContainEqual({
      code: "line-on",
      rule: "center",
      side: null,
    })
    expect(framingHints(rectAt(1 / 3), "thirds")).toContainEqual({
      code: "line-on",
      rule: "thirds",
      side: "left",
    })
    expect(framingHints(rectAt(2 / 3), "thirds")).toContainEqual({
      code: "line-on",
      rule: "thirds",
      side: "right",
    })
    expect(framingHints(rectAt(GOLDEN_LOW), "golden")).toContainEqual({
      code: "line-on",
      rule: "golden",
      side: "left",
    })
    expect(framingHints(rectAt(GOLDEN_HIGH), "golden")).toContainEqual({
      code: "line-on",
      rule: "golden",
      side: "right",
    })
  })

  test("auto: tự gọi đúng tên theo đường gần nhất; xa mọi đường thì im", () => {
    expect(framingHints(rectAt(GOLDEN_LOW))).toContainEqual({
      code: "line-on",
      rule: "golden",
      side: "left",
    })
    expect(framingHints(rectAt(0.34))).toContainEqual({
      code: "line-on",
      rule: "thirds",
      side: "left",
    })
    expect(framingHints(rectAt(0.2))).toEqual([])
  })

  test("đã chọn quy tắc mà khung không ở trên đường: nói vì sao (quá rộng / nền kém), không im lặng", () => {
    // Khung rộng 0,8 chỉ quét được tâm trong khoảng 0,43–0,57: không thể đứng trên đường 1/3.
    expect(framingHints(rectAt(0.5, 0.8), "thirds")).toContainEqual({
      code: "line-edge",
      rule: "thirds",
    })
    // Khung hẹp thì đứng được trên đường 1/3: lệch là do engine chọn chỗ khác.
    expect(framingHints(rectAt(0.5, 0.3), "thirds")).toContainEqual({
      code: "line-scene",
      rule: "thirds",
    })
    // auto không có "đường đã chọn" nên không kết tội.
    expect(framingHints(rectAt(0.2, 0.3), "auto")).toEqual([])
  })
})

describe("elevationChangeFor và đường ngang", () => {
  test("khớp với mô hình đường chân trời: ngẩng/chúi bao nhiêu thì dời đúng bấy nhiêu", () => {
    for (const [a, b] of [
      [0, -6],
      [0, 8],
      [-10, 4],
      [15, -20],
    ] as const) {
      const delta = elevationChangeFor(horizonYFromElevation(a), horizonYFromElevation(b))
      expect(delta).toBeCloseTo(b - a, 9)
    }
    expect(elevationChangeFor(0.4, 0.4)).toBeCloseTo(0, 12)
  })

  test("đường ngang nằm đúng đường thì khen; chưa đúng thì nói nghiêng hướng nào, mấy độ", () => {
    expect(horizonHints({ y: 1 / 3, strength: 0.8 }, "thirds", null)).toEqual([
      { code: "horizon-on", rule: "thirds" },
    ])
    expect(horizonHints({ y: GOLDEN_HIGH + 0.01, strength: 0.8 }, "golden", null)).toEqual([
      { code: "horizon-on", rule: "golden" },
    ])
    // 0,42 muốn lên 1/3: dời lên trong khung = chúi máy xuống.
    const down = horizonHints({ y: 0.42, strength: 0.8 }, "thirds", null)
    expect(down).toEqual([
      {
        code: "horizon-tilt",
        rule: "thirds",
        direction: "down",
        degrees: Math.round(Math.abs(elevationChangeFor(0.42, 1 / 3))),
      },
    ])
    expect(down[0]).toMatchObject({ degrees: 6 })
    // 0,25 muốn xuống 1/3: ngẩng máy lên.
    expect(horizonHints({ y: 0.25, strength: 0.8 }, "thirds", null)).toMatchObject([
      { direction: "up", degrees: 6 },
    ])
  })

  test("không nhắc khi đường mờ, khi phải nghiêng quá nhiều, hoặc khi cú nghiêng đẩy máy qua giới hạn góc máy", () => {
    expect(horizonHints(null, "thirds", null)).toEqual([])
    expect(horizonHints({ y: 0.42, strength: 0.2 }, "thirds", null)).toEqual([])
    // Cách đường giữa 0,3 ≈ 21°: là đổi cả cảnh chứ không còn là chỉnh bố cục.
    expect(horizonHints({ y: 0.8, strength: 0.9 }, "center", null)).toEqual([])
    // Cần chúi 6° mà máy đã chúi 27°: sẽ vượt −30°, mâu thuẫn với "nâng máy lên".
    expect(
      horizonHints({ y: 0.42, strength: 0.8 }, "thirds", { elevationDeg: -27, rollDeg: 0 })
    ).toEqual([])
    // Cần ngẩng 6° mà máy đã ngẩng 5°: sẽ vượt +8°, mâu thuẫn với "hạ máy xuống".
    expect(
      horizonHints({ y: 0.25, strength: 0.8 }, "thirds", { elevationDeg: 5, rollDeg: 0 })
    ).toEqual([])
    expect(
      horizonHints({ y: 0.42, strength: 0.8 }, "thirds", { elevationDeg: -5, rollDeg: 0 })
    ).toHaveLength(1)
  })

  test("trên ảnh có chân trời thật: engine tìm ra đường ngang và lời nhắc nghiêng khớp với hình học", () => {
    const horizon = analyzeFrame(horizonAt(0.42)).best.horizon
    expect(horizon).not.toBeNull()
    if (horizon === null) return
    expect(horizon.y).toBeCloseTo(0.42, 1)
    const hint = horizonHints(horizon, "thirds", null)[0]
    expect(hint).toMatchObject({ code: "horizon-tilt", direction: "down" })
  })
})

describe("gợi ý cận cảnh hay chụp xa theo nền", () => {
  test("cột điện và cây: nên cận cảnh (chân dung); đã chân dung rồi thì im", () => {
    expect(backgroundHints(["pole"], "full")).toEqual([
      { code: "background-closeup", kind: "pole" },
    ])
    expect(backgroundHints(["pole"], "half")).toEqual([
      { code: "background-closeup", kind: "pole" },
    ])
    expect(backgroundHints(["tree"], "full")).toEqual([
      { code: "background-closeup", kind: "tree" },
    ])
    expect(backgroundHints(["pole"], "portrait")).toEqual([])
    expect(backgroundHints(["tree"], "portrait")).toEqual([])
  })

  test("mặt nước và núi: nên chụp xa; đang cận cảnh thì khuyên lùi; đã chụp xa thì im", () => {
    expect(backgroundHints(["water"], "portrait")).toEqual([
      { code: "background-wide", kind: "water" },
    ])
    expect(backgroundHints(["mountain"], "portrait")).toEqual([
      { code: "background-wide", kind: "mountain" },
    ])
    expect(backgroundHints(["water"], "full")).toEqual([])
    expect(backgroundHints(["mountain"], "half")).toEqual([])
  })

  test("nhiều loại nền: chỉ nói loại ưu tiên cao nhất (cột điện > núi > nước > cây); không biết nền thì im", () => {
    expect(BACKGROUND_KINDS).toEqual(["pole", "mountain", "water", "tree"])
    expect(backgroundHints(["tree", "pole"], "full")).toEqual([
      { code: "background-closeup", kind: "pole" },
    ])
    expect(backgroundHints(["water", "tree"], "portrait")).toEqual([
      { code: "background-wide", kind: "water" },
    ])
    // Nước ưu tiên hơn cây: đang chụp xa nên theo nước là im, dù cây muốn cận cảnh.
    expect(backgroundHints(["water", "tree"], "full")).toEqual([])
    expect(backgroundHints([], "full")).toEqual([])
  })

  test("mỗi loại nền có câu chữ riêng, nói đúng nền đó", () => {
    const words: Record<BackgroundKind, string> = {
      pole: "cột điện",
      tree: "cây",
      mountain: "núi",
      water: "mặt nước",
    }
    for (const kind of BACKGROUND_KINDS) {
      const shot = kind === "pole" || kind === "tree" ? "full" : "portrait"
      const [hint] = backgroundHints([kind], shot)
      expect(hint).toBeDefined()
      if (hint === undefined) continue
      expect(compositionMessage(hint)).toContain(words[kind])
    }
  })
})

describe("layoutTips với quy tắc và nền", () => {
  const suggestion: Suggestion = {
    rect: rectAt(0.5),
    score: 1,
    confidence: 0.9,
    horizon: null,
    hints: [],
    quality: { brightness: "ok", busy: false },
  }

  test("không đưa nền thì không có lời khuyên về nền; đưa nền thì nó đứng ngay sau góc máy", () => {
    const none = layoutTips({ suggestion, rect: suggestion.rect, pose: null, shot: "full" })
    expect(none.join(" ")).not.toContain("cột điện")
    const withPole = layoutTips({
      suggestion,
      rect: suggestion.rect,
      pose: { elevationDeg: 0, rollDeg: 8 },
      shot: "full",
      background: ["pole"],
    })
    expect(withPole[0]).toContain("Giữ máy thẳng")
    expect(withPole[1]).toContain("cột điện")
  })

  test("đã chọn quy tắc thì lời nhắc nói tên quy tắc; đường ngang được nhắc kèm", () => {
    const lines = layoutTips({
      suggestion: { ...suggestion, horizon: { y: 0.42, strength: 0.8 } },
      rect: rectAt(0.5),
      pose: null,
      rule: "thirds",
    })
    expect(lines.some((l) => l.includes("một phần ba") && l.includes("chưa vào đúng đường"))).toBe(
      true
    )
    expect(lines.some((l) => l.includes("chúi máy khoảng 6°"))).toBe(true)
  })

  test("mọi quy tắc đều có nhãn nút và câu chữ (không rơi vào nhánh không biết)", () => {
    const rules: RuleStyle[] = ["auto", "center", "thirds", "golden"]
    for (const rule of rules) {
      expect(() => layoutTips({ suggestion, rect: rectAt(0.5), pose: null, rule })).not.toThrow()
    }
    expect(Object.keys(RULE_LINES)).toEqual(["center", "thirds", "golden"])
  })
})
