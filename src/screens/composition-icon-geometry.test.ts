import { describe, expect, test } from "bun:test"
import { isSceneRule, isSegmentRule, RULE_LINES, RULE_SEGMENTS, RULE_STYLES, SPIRAL_EYE, SPIRAL_EYES } from "../engine"
import { type ArcShape, compositionIcon, type Point, spiralArcs, spiralFlipFor, spiralOverlay, toSegments } from "./composition-icon-geometry"

const W = 52
const H = 32

const PHI = (1 + Math.sqrt(5)) / 2

/** Hai đầu mút của cung (điểm ảnh): cung phủ 90° từ (225° + rotateDeg), góc theo màn hình (y hướng xuống), rồi giãn ngang `stretch` lần. */
function endpoints(arc: ArcShape): readonly [Point, Point] {
  const at = (deg: number): Point => ({ x: arc.cx + arc.radius * arc.stretch * Math.cos((deg * Math.PI) / 180), y: arc.cy + arc.radius * Math.sin((deg * Math.PI) / 180) })
  return [at(225 + arc.rotateDeg), at(315 + arc.rotateDeg)]
}
const dist = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y)
/** Khoảng cách nhỏ nhất giữa một đầu mút của cung này và một đầu mút của cung kia. */
const gap = (a: ArcShape, b: ArcShape): number => Math.min(...endpoints(a).flatMap((p) => endpoints(b).map((q) => dist(p, q))))

describe("đoạn thẳng", () => {
  test("nối khít hai điểm (tâm, độ dài, góc)", () => {
    const segs = toSegments([{ x: 0, y: 0 }, { x: 3, y: 4 }])
    expect(segs).toHaveLength(1)
    expect(segs[0]?.cx).toBeCloseTo(1.5, 9)
    expect(segs[0]?.cy).toBeCloseTo(2, 9)
    expect(segs[0]?.length).toBeCloseTo(5, 9)
    expect(segs[0]?.angleDeg).toBeCloseTo((Math.atan2(4, 3) * 180) / Math.PI, 9)
  })
})

describe("xoắn ốc vàng vẽ bằng cung tròn (mượt, và tròn thật)", () => {
  const eye = SPIRAL_EYES[3]! // mắt dưới phải: không lật, hình gốc

  test("các cung nối tiếp nhau khít (không khe) và nhỏ dần đúng 1/φ", () => {
    for (const [w, h] of [[390, 260], [320, 480], [100, 100]] as const) {
      const arcs = spiralOverlay(eye, w, h)
      expect(arcs.length).toBeGreaterThanOrEqual(6)
      for (let i = 1; i < arcs.length; i++) {
        expect(gap(arcs[i - 1]!, arcs[i]!)).toBeLessThan(1e-6)
        expect(arcs[i]!.radius / arcs[i - 1]!.radius).toBeCloseTo(1 / PHI, 9)
      }
    }
  })

  /** Hộp bao thật của các cung (lấy mẫu từng cung), điểm ảnh. */
  const extent = (arcs: readonly ArcShape[]) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const arc of arcs)
      for (let i = 0; i <= 90; i++) {
        const deg = 225 + arc.rotateDeg + i
        const x = arc.cx + arc.radius * arc.stretch * Math.cos((deg * Math.PI) / 180)
        const y = arc.cy + arc.radius * Math.sin((deg * Math.PI) / 180)
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y)
      }
    return { x0, y0, x1, y1 }
  }

  test("chạm cả BỐN cạnh ảnh và không vượt qua cạnh nào, ở cả bốn hướng và mọi tỉ lệ ảnh (ngang, đứng, vuông, rất dài)", () => {
    for (const [w, h] of [[390, 260], [260, 390], [300, 300], [640, 360], [360, 640], [405, 250.3]] as const) {
      for (const e of SPIRAL_EYES) {
        const box = extent(spiralOverlay(e, w, h))
        expect(box.x0).toBeGreaterThanOrEqual(-1e-4)
        expect(box.y0).toBeGreaterThanOrEqual(-1e-4)
        expect(box.x1).toBeLessThanOrEqual(w + 1e-4)
        expect(box.y1).toBeLessThanOrEqual(h + 1e-4)
        expect(box.x0).toBeLessThan(0.5)
        expect(box.y0).toBeLessThan(0.5)
        expect(box.x1).toBeGreaterThan(w - 0.5)
        expect(box.y1).toBeGreaterThan(h - 0.5)
      }
    }
  })

  test("ảnh có tỉ lệ vàng thì các cung là đường tròn thật (không giãn); ảnh lệch tỉ lệ thì giãn đúng phần lệch", () => {
    for (const arc of spiralOverlay(eye, 250 * PHI, 250)) expect(arc.stretch).toBeCloseTo(1, 9)
    // 3:2 nằm ngang: rộng 390 so với cao 260 → giãn (390/φ)/260 ≈ 0,927 so với đường tròn.
    expect(spiralOverlay(eye, 390, 260)[0]!.stretch).toBeCloseTo(390 / PHI / 260, 9)
    // Ảnh đứng dựng hình chữ nhật vàng đứng: giãn (260)/(390/φ).
    expect(spiralOverlay(eye, 260, 390)[0]!.stretch).toBeCloseTo(260 / (390 / PHI), 9)
  })

  test("cung mượt: mỗi cung là MỘT đường tròn quét đúng 90° (không phải đoạn thẳng); cung nhỏ hơn bề dày nét bị bỏ", () => {
    // Ảnh đúng tỉ lệ vàng: không giãn, nên nối hai đầu mút bằng dây có độ dài r·√2 (đường gấp khúc thì không ra con số này).
    const arcs = spiralOverlay(eye, 250 * PHI, 250)
    expect(arcs.every((arc) => Number.isFinite(arc.radius) && arc.radius >= 3)).toBe(true)
    const [a, b] = endpoints(arcs[0]!)
    expect(dist(a, b)).toBeCloseTo(arcs[0]!.radius * Math.SQRT2, 6)
    // Ảnh lệch tỉ lệ: cung là elip (giãn ngang), hai đầu mút vẫn cách nhau đúng theo phép giãn.
    const wide = spiralOverlay(eye, 390, 260)
    const [c, d] = endpoints(wide[0]!)
    expect(dist(c, d)).toBeCloseTo(Math.hypot(wide[0]!.radius * wide[0]!.stretch, wide[0]!.radius), 6)
  })

  test("lớp phủ: đầu xoắn ốc nằm sát mắt (trong 3% mỗi chiều) ở cả bốn hướng và ở cả ảnh đứng lẫn ảnh ngang", () => {
    for (const [w, h] of [[320, 480], [390, 260]] as const) {
      for (const e of SPIRAL_EYES) {
        const arcs = spiralOverlay(e, w, h)
        const last = arcs.at(-1)!
        expect(Math.abs(last.cx - e.x * w)).toBeLessThan(0.03 * w)
        expect(Math.abs(last.cy - e.y * h)).toBeLessThan(0.03 * h)
      }
    }
  })

  test("mỗi hướng lật vẫn nối tiếp khít (lật ngang / dọc đổi góc cung đúng)", () => {
    for (const e of SPIRAL_EYES) {
      const arcs = spiralOverlay(e, 390, 260)
      for (let i = 1; i < arcs.length; i++) expect(gap(arcs[i - 1]!, arcs[i]!)).toBeLessThan(1e-6)
    }
  })

  test("xoắn ốc đi từ phía KHÁC của ảnh tới mắt: cung lớn nhất nằm ở phía đối diện với mắt", () => {
    // Mắt ở bên phải thì cung ngoài cùng bắt đầu từ bên trái; mắt ở bên trái thì ngược lại.
    const right = spiralOverlay(SPIRAL_EYES[3]!, 390, 260)
    const left = spiralOverlay(SPIRAL_EYES[0]!, 390, 260)
    expect(right[0]!.cx).toBeLessThan(right.at(-1)!.cx)
    expect(left[0]!.cx).toBeGreaterThan(left.at(-1)!.cx)
  })
})

describe("bộ sinh cung xoắn ốc", () => {
  const A = 1 / ((1 + Math.sqrt(5)) / 2)
  test("sáu cung đầu khớp bảng viết tay cũ (hình chữ nhật φ × 1 cắt dần hình vuông)", () => {
    const arcs = spiralArcs(6)
    const expected = [
      { cx: 1, cy: 1, r: 1, start: Math.PI },
      { cx: 1, cy: A, r: A, start: 1.5 * Math.PI },
      { cx: 1 + A ** 3, cy: A, r: A ** 2, start: 0 },
      { cx: 1 + A ** 3, cy: 1 - A ** 3, r: A ** 3, start: 0.5 * Math.PI },
      { cx: 1 + A ** 4, cy: 1 - A ** 3, r: A ** 4, start: Math.PI },
      { cx: 1 + A ** 4, cy: A + A ** 5, r: A ** 5, start: 1.5 * Math.PI },
    ]
    expect(arcs).toHaveLength(6)
    arcs.forEach((arc, i) => {
      expect(arc.cx).toBeCloseTo(expected[i]!.cx, 9)
      expect(arc.cy).toBeCloseTo(expected[i]!.cy, 9)
      expect(arc.r).toBeCloseTo(expected[i]!.r, 9)
      expect(arc.start).toBeCloseTo(expected[i]!.start, 9)
    })
  })

  test("nhiều cung thì tâm cung cuối hội tụ đúng mắt SPIRAL_EYE của engine (cùng một con số, hai nơi tính độc lập)", () => {
    // Hình chữ nhật φ × 1, nên chuẩn hóa theo bề ngang (chia φ) và bề cao (giữ nguyên) như phép co của ảnh.
    const last = spiralArcs(40).at(-1)!
    expect(last.cx / PHI).toBeCloseTo(SPIRAL_EYE, 3)
    expect(last.cy).toBeCloseTo(SPIRAL_EYE, 3)
  })

  test("spiralFlipFor chọn lật đúng theo phía của từng mắt (mắt dưới phải là hình gốc)", () => {
    expect(spiralFlipFor(SPIRAL_EYES[3]!)).toEqual({ x: false, y: false })
    expect(spiralFlipFor(SPIRAL_EYES[0]!)).toEqual({ x: true, y: true })
    expect(spiralFlipFor(SPIRAL_EYES[1]!)).toEqual({ x: false, y: true })
    expect(spiralFlipFor(SPIRAL_EYES[2]!)).toEqual({ x: true, y: false })
  })
})

describe("hình minh hoạ từng quy tắc", () => {
  test("các đường lấy đúng từ RULE_LINES (khớp lưới trên màn hình)", () => {
    for (const rule of ["center", "thirds", "golden"] as const) expect(compositionIcon(rule, W, H).lines).toEqual(RULE_LINES[rule])
  })

  test("chỉ Xoắn ốc có xoắn ốc (Vàng chỉ có các đường vàng); khung vàng của người chỉ có ở Tự động và các bố cục dựa vào cảnh", () => {
    for (const rule of RULE_STYLES) {
      const icon = compositionIcon(rule, W, H)
      expect(icon.spiral.length > 0).toBe(rule === "spiral")
      expect(icon.subject !== null).toBe(rule === "auto" || isSceneRule(rule))
    }
  })

  test("xoắn ốc minh hoạ có mắt ở nửa trên bên phải (người đứng nửa trên, mặt ở mắt) và nằm trọn trong ô", () => {
    const spiral = compositionIcon("spiral", W, H).spiral
    const last = spiral.at(-1)!
    expect(last.cx).toBeGreaterThan(W * 0.6)
    expect(last.cy).toBeLessThan(H * 0.4)
    for (const arc of spiral) for (const p of endpoints(arc)) {
      expect(p.x).toBeGreaterThanOrEqual(-1e-6)
      expect(p.x).toBeLessThanOrEqual(W + 1e-6)
      expect(p.y).toBeGreaterThanOrEqual(-1e-6)
      expect(p.y).toBeLessThanOrEqual(H + 1e-6)
    }
    for (let i = 1; i < spiral.length; i++) expect(gap(spiral[i - 1]!, spiral[i]!)).toBeLessThan(1e-6)
  })

  test("đường xiên có ở Đường chéo, Tam giác, Đường dẫn, Hội tụ, Tỏa tâm; Đường chéo và Tam giác nối đúng các đầu mút của RULE_SEGMENTS", () => {
    for (const rule of RULE_STYLES) {
      const icon = compositionIcon(rule, W, H)
      const expected = isSegmentRule(rule) || rule === "leading" || rule === "converging" || rule === "radial"
      expect(icon.strokes.length > 0).toBe(expected)
    }
    const diagonal = compositionIcon("diagonal", W, H)
    expect(diagonal.strokes).toHaveLength(RULE_SEGMENTS.diagonal.length)
    for (const stroke of diagonal.strokes) {
      // Cả hai đường chéo đi qua tâm khung biểu tượng và dài bằng đường chéo của nó.
      expect(stroke.cx).toBeCloseTo(W / 2, 9)
      expect(stroke.cy).toBeCloseTo(H / 2, 9)
      expect(stroke.length).toBeCloseTo(Math.hypot(W, H), 9)
    }
    const triangle = compositionIcon("triangle", W, H)
    expect(triangle.strokes).toHaveLength(2)
    expect(triangle.verticals).toEqual([0.5])
    for (const stroke of triangle.strokes) expect(stroke.length).toBeCloseTo(Math.hypot(W / 2, H), 9)
  })

  test("biểu tượng bố cục cảnh: mọi khung nằm trong khung biểu tượng", () => {
    const inside = (r: { x: number; y: number; w: number; h: number }) => {
      expect(r.x).toBeGreaterThanOrEqual(0)
      expect(r.y).toBeGreaterThanOrEqual(0)
      expect(r.x + r.w).toBeLessThanOrEqual(1)
      expect(r.y + r.h).toBeLessThanOrEqual(1)
    }
    for (const rule of RULE_STYLES.filter(isSceneRule)) {
      const icon = compositionIcon(rule, W, H)
      inside(icon.subject!)
      for (const frame of icon.frames) inside(frame)
    }
  })

  test("biểu tượng nói đúng chỗ đứng: giữa hai cột, trong ô cửa, trên trục, trên đường dưới điểm tụ, ở tâm nan hoa", () => {
    const vertical = compositionIcon("vertical", W, H)
    const [, innerLeft, innerRight] = vertical.verticals as [number, number, number, number]
    expect(vertical.subject!.x).toBeGreaterThan(innerLeft)
    expect(vertical.subject!.x + vertical.subject!.w).toBeLessThan(innerRight)

    const frame = compositionIcon("frame", W, H)
    const opening = frame.frames[0]!
    const person = frame.subject!
    expect(person.x).toBeGreaterThanOrEqual(opening.x)
    expect(person.x + person.w).toBeLessThanOrEqual(opening.x + opening.w + 1e-9)
    expect(person.y).toBeGreaterThanOrEqual(opening.y)
    // Chân người chạm đáy ô cửa: đứng trong khung cửa thì chân ở ngưỡng cửa.
    expect(person.y + person.h).toBeLessThanOrEqual(opening.y + opening.h + 1e-9)

    const symmetry = compositionIcon("symmetry", W, H)
    expect(symmetry.verticals).toEqual([0.5])
    expect(symmetry.subject!.x + symmetry.subject!.w / 2).toBeCloseTo(0.5, 9)
    const [left, right] = symmetry.frames as [typeof symmetry.frames[number], typeof symmetry.frames[number]]
    expect(left.x + left.w / 2).toBeCloseTo(1 - (right.x + right.w / 2), 9)

    // Hội tụ: hai đường gặp nhau ở điểm tụ phía trên; người (cả đầu) nằm dưới điểm đó và giữa hai đường.
    const converging = compositionIcon("converging", W, H)
    // Điểm cao nhất (y nhỏ nhất) trong mọi đầu mút của hai nét chính là điểm tụ.
    const endsY = converging.strokes.flatMap((s) => {
      const half = (Math.sin((s.angleDeg * Math.PI) / 180) * s.length) / 2
      return [s.cy - half, s.cy + half]
    })
    const vanishingY = Math.min(...endsY)
    expect(converging.subject!.y * H).toBeGreaterThan(vanishingY)
    expect(converging.subject!.x + converging.subject!.w / 2).toBeCloseTo(0.5, 9)

    // Tỏa tâm: ngực người (30% từ đỉnh) ở tâm khung biểu tượng nơi các nan hoa gặp nhau.
    const radial = compositionIcon("radial", W, H)
    const chestY = radial.subject!.y + 0.3 * radial.subject!.h
    expect(Math.abs(radial.subject!.x + radial.subject!.w / 2 - 0.5)).toBeLessThan(0.02)
    expect(Math.abs(chestY - 0.5)).toBeLessThan(0.12)
  })

  test("Đường chéo và Tam giác không vẽ đường dọc / ngang kiểu lưới (trừ trục giữa của tam giác), không xoắn ốc, không khung gợi ý", () => {
    for (const rule of ["diagonal", "triangle"] as const) {
      const icon = compositionIcon(rule, W, H)
      expect(icon.lines).toEqual([])
      expect(icon.spiral).toEqual([])
      expect(icon.frames).toEqual([])
      expect(icon.subject).toBeNull()
    }
    expect(compositionIcon("diagonal", W, H).verticals).toEqual([])
  })

  test("Tự động vẽ lưới một phần ba và khung gợi ý nằm trong khung biểu tượng", () => {
    const icon = compositionIcon("auto", W, H)
    expect(icon.lines).toEqual(RULE_LINES.thirds)
    const s = icon.subject!
    expect(s.x).toBeGreaterThanOrEqual(0)
    expect(s.y).toBeGreaterThanOrEqual(0)
    expect(s.x + s.w).toBeLessThanOrEqual(1)
    expect(s.y + s.h).toBeLessThanOrEqual(1)
  })
})
