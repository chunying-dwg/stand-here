import { describe, expect, test } from "bun:test"
import { framingHints, horizonHints, LINE_TOLERANCE } from "./composition"
import { compositionMessage, layoutTips, RULE_LABELS_VI, RULE_SPOKEN_VI, RULE_STAND_VI, sceneMessage } from "./messages"
import {
  diagonalFit,
  isLineRule,
  isSceneRule,
  isSegmentRule,
  isShapeRule,
  RULE_SEGMENTS,
  RULE_STYLES,
  ruleDistance,
  TRIANGLE_BASE_SLACK,
  TRIANGLE_BASE_WEIGHT,
  triangleDistance,
  usesLines,
} from "./rules"
import { analyzeFrame } from "./suggest"
import { makeFrame, plainWall } from "./synthetic"
import type { Rect } from "./types"

/** Khung có tâm (cx, cy), rộng w, cao h. */
const around = (cx: number, cy: number, w = 0.3, h = 0.4): Rect => ({ x: cx - w / 2, y: cy - h / 2, w, h })
const centerOf = (rect: Rect): { cx: number; cy: number } => ({ cx: rect.x + rect.w / 2, cy: rect.y + rect.h / 2 })
const bottomGapOf = (rect: Rect): number => 1 - (rect.y + rect.h)

describe("danh sách quy tắc", () => {
  test("các quy tắc mới nằm sau bốn quy tắc cũ (thứ tự ô chọn không đổi chỗ các ô cũ)", () => {
    expect(RULE_STYLES).toEqual([
      "auto",
      "center",
      "thirds",
      "golden",
      "spiral",
      "diagonal",
      "triangle",
      "leading",
      "converging",
      "radial",
      "vertical",
      "symmetry",
      "frame",
    ])
  })

  test("mỗi quy tắc thuộc đúng một họ: đường dọc, hình, hay cảnh (auto không thuộc họ nào)", () => {
    expect(RULE_STYLES.filter(isLineRule)).toEqual(["center", "thirds", "golden"])
    expect(RULE_STYLES.filter(isShapeRule)).toEqual(["spiral", "diagonal", "triangle"])
    expect(RULE_STYLES.filter(isSegmentRule)).toEqual(["diagonal", "triangle"])
    expect(RULE_STYLES.filter(isSceneRule)).toEqual(["leading", "converging", "radial", "vertical", "symmetry", "frame"])
    for (const rule of RULE_STYLES) {
      const families = [isLineRule(rule), isShapeRule(rule), isSceneRule(rule)].filter(Boolean).length
      expect(families).toBe(rule === "auto" ? 0 : 1)
    }
  })

  test("chỉ bốn bố cục cần đường thẳng mới đáng chạy bộ dò đường: dẫn, hội tụ, tỏa tâm, dọc", () => {
    expect(RULE_STYLES.filter(usesLines)).toEqual(["leading", "converging", "radial", "vertical"])
    // Đối xứng và khung dùng ảnh / nhãn cửa, không dùng đường thẳng; luật lưới và hình không cần.
    for (const rule of ["auto", "center", "thirds", "golden", "spiral", "diagonal", "triangle", "symmetry", "frame"] as const)
      expect(usesLines(rule)).toBe(false)
  })

  test("mọi quy tắc đều có nhãn ngắn và nhãn đọc to khác rỗng", () => {
    for (const rule of RULE_STYLES) {
      expect(RULE_LABELS_VI[rule].length).toBeGreaterThan(0)
      expect(RULE_SPOKEN_VI[rule].length).toBeGreaterThan(0)
      // Câu "đứng ở đâu" đủ dài để là một câu, và khác nhau giữa các bố cục (không ai chép nhầm câu của bố cục khác).
      expect(RULE_STAND_VI[rule].length).toBeGreaterThan(20)
    }
    expect(new Set(RULE_STYLES.map((rule) => RULE_STAND_VI[rule])).size).toBe(RULE_STYLES.length)
    expect(RULE_LABELS_VI.golden).toBe("Tỷ lệ vàng")
    expect(RULE_LABELS_VI.diagonal).toBe("Đường chéo")
    expect(RULE_LABELS_VI.triangle).toBe("Tam giác")
  })
})

describe("đường chéo: khoảng cách", () => {
  test("tâm nằm trên đường y = x (falling) hay y = 1 − x (rising) thì khoảng cách 0 và gọi đúng tên", () => {
    expect(diagonalFit(0.3, 0.3)).toEqual({ slope: "falling", distance: 0 })
    expect(diagonalFit(0.8, 0.8)).toEqual({ slope: "falling", distance: 0 })
    expect(diagonalFit(0.3, 0.7).slope).toBe("rising")
    expect(diagonalFit(0.3, 0.7).distance).toBeCloseTo(0, 12)
    expect(diagonalFit(0.9, 0.1).slope).toBe("rising")
  })

  test("lấy đường gần hơn; khoảng cách là độ lệch dọc (= ngang, vì đường dốc 45° trong toạ độ chuẩn hóa)", () => {
    // (0,6; 0,3): cách y = x 0,3 và cách y = 1 − x |0,3 − 0,4| = 0,1.
    const fit = diagonalFit(0.6, 0.3)
    expect(fit.slope).toBe("rising")
    expect(fit.distance).toBeCloseTo(0.1, 12)
    // Dời ngang 0,04 khỏi đường thì khoảng cách đúng 0,04.
    expect(diagonalFit(0.34, 0.3).distance).toBeCloseTo(0.04, 12)
  })

  test("đúng tâm ảnh hai đường cắt nhau: hòa thì lấy falling, khoảng cách 0", () => {
    expect(diagonalFit(0.5, 0.5)).toEqual({ slope: "falling", distance: 0 })
  })

  test("đối xứng: lật ngang ảnh (cx → 1 − cx) đổi đường mà không đổi khoảng cách", () => {
    for (const [cx, cy] of [[0.2, 0.35], [0.65, 0.4], [0.45, 0.8], [0.1, 0.9]] as const) {
      expect(diagonalFit(1 - cx, cy).distance).toBeCloseTo(diagonalFit(cx, cy).distance, 12)
    }
  })
})

describe("tam giác: khoảng cách", () => {
  test("đứng giữa, đáy khung trong khe cho phép: khoảng cách 0", () => {
    expect(triangleDistance({ x: 0.3, y: 0.5, w: 0.4, h: 0.5 - TRIANGLE_BASE_SLACK })).toBeCloseTo(0, 12)
    // Neo đáy (đáy chạm mép dưới): không mất gì.
    expect(triangleDistance({ x: 0.3, y: 0.5, w: 0.4, h: 0.5 })).toBeCloseTo(0, 12)
  })

  test("lệch khỏi trục giữa tính nguyên độ lệch ngang", () => {
    expect(triangleDistance({ x: 0.4, y: 0.5, w: 0.4, h: 0.5 })).toBeCloseTo(0.1, 12)
    expect(triangleDistance({ x: 0.1, y: 0.5, w: 0.4, h: 0.5 })).toBeCloseTo(0.2, 12)
  })

  test("đáy khung hở khỏi mép dưới quá khe thì cộng thêm TRIANGLE_BASE_WEIGHT lần phần hở quá khe", () => {
    const gap = 0.24
    const rect: Rect = { x: 0.3, y: 0.2, w: 0.4, h: 1 - 0.2 - gap }
    expect(triangleDistance(rect)).toBeCloseTo(TRIANGLE_BASE_WEIGHT * (gap - TRIANGLE_BASE_SLACK), 12)
  })

  test("đáy hở càng nhiều càng xa: tam giác muốn người ở sát đáy ảnh", () => {
    let previous = -1
    for (const gap of [0, 0.04, 0.08, 0.16, 0.3]) {
      const d = triangleDistance({ x: 0.3, y: 0.1, w: 0.4, h: 1 - 0.1 - gap })
      expect(d).toBeGreaterThanOrEqual(previous)
      previous = d
    }
  })
})

describe("ruleDistance chọn đúng công thức cho từng quy tắc", () => {
  const rect = around(0.4, 0.6, 0.3, 0.5)
  test("quy tắc đường dọc: chỉ độ lệch ngang tới đường gần nhất, bỏ qua chiều dọc", () => {
    expect(ruleDistance(rect, "thirds")).toBeCloseTo(Math.abs(0.4 - 1 / 3), 12)
    expect(ruleDistance(around(0.4, 0.2), "thirds")).toBeCloseTo(Math.abs(0.4 - 1 / 3), 12)
    expect(ruleDistance(rect, "center")).toBeCloseTo(0.1, 12)
  })
  test("đường chéo và tam giác", () => {
    expect(ruleDistance(rect, "diagonal")).toBeCloseTo(diagonalFit(0.4, 0.6).distance, 12)
    expect(ruleDistance(rect, "triangle")).toBeCloseTo(triangleDistance(rect), 12)
  })
})

describe("engine với quy tắc hình", () => {
  test("điểm bố cục giảm tuyến tính từ 1 (trên đường chéo) về 0 (cách 0,08), như quy tắc đường dọc", () => {
    const diagonal = analyzeFrame(plainWall(), { rule: "diagonal" })
    expect(diagonal.partsOf(around(0.4, 0.4)).thirds).toBeCloseTo(1, 12)
    expect(diagonal.partsOf(around(0.44, 0.4)).thirds).toBeCloseTo(0.5, 12)
    expect(diagonal.partsOf(around(0.48, 0.4)).thirds).toBeCloseTo(0, 12)
  })

  test("tường trống, mọi kiểu khung: tâm khung nằm trên một đường chéo (khi khung đặt được lên đó)", () => {
    for (const shot of ["full", "half"] as const) {
      for (const options of [{}, { horizonY: 0.45 }] as const) {
        const { rect } = analyzeFrame(plainWall(), { shot, rule: "diagonal", ...options }).best
        const { cx, cy } = centerOf(rect)
        expect(diagonalFit(cx, cy).distance).toBeLessThan(0.02)
      }
    }
  })

  test("đường chéo kéo khung khỏi giữa ảnh: Nửa người trên tường trống lệch về một bên, khác hẳn 1/2", () => {
    const diagonal = analyzeFrame(plainWall(), { shot: "half", rule: "diagonal" }).best.rect
    const center = analyzeFrame(plainWall(), { shot: "half", rule: "center" }).best.rect
    expect(Math.abs(centerOf(diagonal).cx - 0.5)).toBeGreaterThan(0.1)
    expect(Math.abs(centerOf(center).cx - 0.5)).toBeLessThan(0.02)
  })

  test("người sát máy (neo đáy) vẫn theo đường chéo: Chân dung neo đáy lệch hẳn sang một bên", () => {
    const { rect } = analyzeFrame(plainWall(), { shot: "portrait", rule: "diagonal", nearCamera: true }).best
    expect(rect.y + rect.h).toBeCloseTo(1, 10)
    // Tâm dọc ~0,8: đường chéo đi qua cx ≈ 0,2 hoặc 0,8; khung rộng nên chỉ tới được chỗ gần nhất có thể, và lệch giữa ảnh.
    expect(Math.abs(centerOf(rect).cx - 0.5)).toBeGreaterThan(0.15)
  })

  test("tam giác trên tường trống: đứng giữa và đáy khung gần mép dưới hơn nhiều so với Tự động", () => {
    const triangle = analyzeFrame(plainWall(), { shot: "full", rule: "triangle" }).best.rect
    const auto = analyzeFrame(plainWall(), { shot: "full", rule: "auto" }).best.rect
    expect(Math.abs(centerOf(triangle).cx - 0.5)).toBeLessThan(0.02)
    expect(bottomGapOf(triangle)).toBeLessThan(TRIANGLE_BASE_SLACK + 0.03)
    expect(bottomGapOf(auto)).toBeGreaterThan(bottomGapOf(triangle) + 0.1)
  })

  test("tam giác với người sát máy: đứng giữa, đáy chạm mép dưới", () => {
    for (const shot of ["half", "portrait"] as const) {
      const { rect } = analyzeFrame(plainWall(), { shot, rule: "triangle", nearCamera: true }).best
      expect(Math.abs(centerOf(rect).cx - 0.5)).toBeLessThan(0.02)
      expect(bottomGapOf(rect)).toBeCloseTo(0, 10)
    }
  })

  test("là sở thích chứ không bắt buộc: vệt sáng chói ngay trục giữa thì khung tam giác rời trục, và gợi ý nói vì sao", () => {
    const glare = makeFrame((nx) => (nx > 0.4 && nx < 0.6 ? 252 : 140), 1)
    const { rect } = analyzeFrame(glare, { shot: "full", rule: "triangle" }).best
    expect(Math.abs(centerOf(rect).cx - 0.5)).toBeGreaterThan(0.1)
    expect(framingHints(rect, "triangle")).toContainEqual({ code: "shape-off", rule: "triangle" })
  })

  test("quy tắc cũ không đổi: 1/2, 1/3, vàng vẫn chọn đúng đường trên tường trống", () => {
    expect(Math.abs(centerOf(analyzeFrame(plainWall(), { rule: "center" }).best.rect).cx - 0.5)).toBeLessThan(0.02)
  })
})

describe("gợi ý cho quy tắc hình", () => {
  test("đường chéo: nằm trên đường thì gọi tên đường nào; lệch quá dung sai thì nói chưa đúng", () => {
    expect(framingHints(around(0.3, 0.3), "diagonal")).toContainEqual({ code: "diagonal-on", slope: "falling" })
    expect(framingHints(around(0.3, 0.7), "diagonal")).toContainEqual({ code: "diagonal-on", slope: "rising" })
    expect(framingHints(around(0.3 + LINE_TOLERANCE - 0.005, 0.3), "diagonal")).toContainEqual({
      code: "diagonal-on",
      slope: "falling",
    })
    expect(framingHints(around(0.3 + LINE_TOLERANCE + 0.02, 0.3), "diagonal")).toContainEqual({
      code: "shape-off",
      rule: "diagonal",
    })
  })

  test("tam giác: đứng giữa và đáy sát mép dưới thì khen; lệch hoặc đáy hở thì nói chưa đúng", () => {
    const good: Rect = { x: 0.3, y: 0.5, w: 0.4, h: 0.48 }
    expect(framingHints(good, "triangle")).toContainEqual({ code: "triangle-on" })
    expect(framingHints({ ...good, x: 0.45 }, "triangle")).toContainEqual({ code: "shape-off", rule: "triangle" })
    expect(framingHints({ ...good, y: 0.2 }, "triangle")).toContainEqual({ code: "shape-off", rule: "triangle" })
  })

  test("vẫn nhắc chỗ trống trên đầu cùng với gợi ý của quy tắc hình", () => {
    const high: Rect = { x: 0.3, y: 0.5, w: 0.4, h: 0.48 }
    expect(framingHints(high, "triangle").map((h) => h.code)).toEqual(["headroom-high", "triangle-on"])
  })

  test("quy tắc hình không có đường ngang để đưa đường chân trời vào: không nhắc nghiêng máy", () => {
    for (const rule of ["diagonal", "triangle"] as const) {
      expect(horizonHints({ y: 0.42, strength: 0.9 }, rule, null)).toEqual([])
    }
    // Quy tắc đường dọc vẫn nhắc như cũ.
    expect(horizonHints({ y: 0.42, strength: 0.9 }, "thirds", null).length).toBe(1)
  })

  test("câu chữ tiếng Việt cho từng mã mới, không rỗng và không lọt chữ 'undefined'", () => {
    const hints = [
      { code: "diagonal-on", slope: "falling" },
      { code: "diagonal-on", slope: "rising" },
      { code: "triangle-on" },
      { code: "shape-off", rule: "diagonal" },
      { code: "shape-off", rule: "triangle" },
    ] as const
    const texts = hints.map(compositionMessage)
    for (const text of texts) {
      expect(text.length).toBeGreaterThan(10)
      expect(text).not.toContain("undefined")
    }
    expect(new Set(texts).size).toBe(texts.length)
    expect(texts[0]).toContain("trên trái xuống góc dưới phải")
    expect(texts[1]).toContain("dưới trái lên góc trên phải")
  })

  test("layoutTips mang lời khuyên của quy tắc hình", () => {
    const suggestion = analyzeFrame(plainWall(), { shot: "full", rule: "triangle" }).best
    const tips = layoutTips({ suggestion, rect: suggestion.rect, pose: null, rule: "triangle", shot: "full" })
    expect(tips).toContain(compositionMessage({ code: "triangle-on" }))
  })
})

describe("các đoạn định nghĩa quy tắc hình", () => {
  test("đường chéo: hai đoạn nối các góc đối nhau, cắt nhau đúng tâm ảnh", () => {
    expect(RULE_SEGMENTS.diagonal).toEqual([
      { x0: 0, y0: 0, x1: 1, y1: 1 },
      { x0: 1, y0: 0, x1: 0, y1: 1 },
    ])
  })

  test("tam giác: đáy là hai góc dưới ảnh, đỉnh chung ở giữa mép trên (trục đối xứng x = 0,5)", () => {
    const [left, right] = RULE_SEGMENTS.triangle
    expect(left).toEqual({ x0: 0, y0: 1, x1: 0.5, y1: 0 })
    expect(right).toEqual({ x0: 1, y0: 1, x1: 0.5, y1: 0 })
  })

  test("khung mà engine chọn cho đường chéo nằm trên một đoạn được vẽ (lưới khớp cách chấm điểm)", () => {
    const { rect } = analyzeFrame(plainWall(), { shot: "half", rule: "diagonal" }).best
    const { cx, cy } = centerOf(rect)
    const offsets = RULE_SEGMENTS.diagonal.map((s) => {
      const slope = (s.y1 - s.y0) / (s.x1 - s.x0)
      return Math.abs(cy - (s.y0 + slope * (cx - s.x0)))
    })
    expect(Math.min(...offsets)).toBeLessThan(0.02)
  })
})

describe("sceneMessage", () => {
  const on = analyzeFrame(plainWall(), { shot: "full", rule: "thirds" }).best
  const withHints = (...codes: ("scene-on" | "scene-weak" | "scene-missing")[]) => ({
    ...on,
    hints: codes.map((code) => ({ code, rule: "converging" as const })),
  })

  test("bố cục là luật lưới: không có gì để báo về cảnh", () => {
    expect(sceneMessage(on)).toBeNull()
  })

  test("báo đúng một trong ba trạng thái (khớp / khớp kém / thiếu cấu trúc) bằng câu riêng của bố cục đó", () => {
    const messages = (["scene-on", "scene-weak", "scene-missing"] as const).map((code) => sceneMessage(withHints(code)))
    for (const message of messages) expect(message).not.toBeNull()
    expect(new Set(messages).size).toBe(3)
    expect(messages[2]).toContain("1/3")
  })

  test("có nhiều gợi ý khác lẫn vào: chỉ lấy gợi ý về cảnh", () => {
    const suggestion = { ...on, hints: [{ code: "scene-dark" as const }, { code: "scene-on" as const, rule: "vertical" as const }] }
    expect(sceneMessage(suggestion)).toContain("đường dọc")
  })
})
