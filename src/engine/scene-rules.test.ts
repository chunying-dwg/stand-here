import { describe, expect, test } from "bun:test"
import { SPIRAL_EYES, type SceneRule } from "./rules"
import { analyzeFrame } from "./suggest"
import { makeFrame, plainWall, rng, SYNTH_HEIGHT, SYNTH_WIDTH } from "./synthetic"
import type { LineSegment, Rect, SceneUnderstanding } from "./types"

const W = SYNTH_WIDTH
const H = SYNTH_HEIGHT

const seg = (x1: number, y1: number, x2: number, y2: number): LineSegment => ({ x1, y1, x2, y2 })
const scene = (parts: Partial<SceneUnderstanding>): SceneUnderstanding => ({ width: W, height: H, ...parts })
const grid = (fn: (nx: number, ny: number) => number): Float32Array => {
  const out = new Float32Array(W * H)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out[y * W + x] = fn((x + 0.5) / W, (y + 0.5) / H)
  return out
}
const cx = (r: Rect): number => r.x + r.w / 2
const near = (a: number, b: number, tolerance: number) => Math.abs(a - b) <= tolerance

/** Hai mép đường chụm về điểm tụ (0,5; 0,4) từ hai góc dưới ảnh. */
const ROAD = [seg(0.05, 1, 0.45, 0.45), seg(0.95, 1, 0.55, 0.45)]
/** Nửa dưới ảnh (từ 0,45) là đất. */
const FLOOR = grid((_nx, ny) => (ny >= 0.45 ? 1 : 0))

const rayThrough = (c: { x: number; y: number }, deg: number, r = 0.35): LineSegment => {
  const dx = (Math.cos((deg * Math.PI) / 180) * r * H) / W
  const dy = Math.sin((deg * Math.PI) / 180) * r
  return seg(c.x - dx, c.y - dy, c.x + dx, c.y + dy)
}

describe("bố cục dựa vào cảnh: thiếu cấu trúc thì nói thật và rơi về luật lưới", () => {
  const FALLBACK: Readonly<Record<Exclude<SceneRule, "symmetry">, "thirds" | "center">> = {
    leading: "thirds",
    converging: "thirds",
    vertical: "thirds",
    radial: "center",
    frame: "center",
  }

  for (const [rule, fallback] of Object.entries(FALLBACK) as [keyof typeof FALLBACK, "thirds" | "center"][]) {
    test(`${rule}: cảnh trống → báo scene-missing, không vẽ chỉ dẫn giả, khung y hệt luật ${fallback}`, () => {
      const frame = plainWall()
      const { best } = analyzeFrame(frame, { rule, scene: scene({ lines: [], openings: new Float32Array(W * H) }) })
      expect(best.hints).toContainEqual({ code: "scene-missing", rule })
      expect(best.guide).toBeNull()
      expect(best.rect).toEqual(analyzeFrame(frame, { rule: fallback }).best.rect)
    })
  }

  test("đối xứng: ảnh phẳng không có trục → scene-missing, không vẽ trục, khung ở giữa", () => {
    const { best } = analyzeFrame(plainWall(), { rule: "symmetry" })
    expect(best.hints).toContainEqual({ code: "scene-missing", rule: "symmetry" })
    expect(best.guide).toBeNull()
    expect(near(cx(best.rect), 0.5, 0.06)).toBe(true)
  })

  test("không truyền đường thẳng (chưa dò): bố cục cần đường cũng báo thiếu, không ném lỗi", () => {
    for (const rule of ["leading", "converging", "radial", "vertical"] as const) {
      const { best } = analyzeFrame(plainWall(), { rule })
      expect(best.hints.some((h) => h.code === "scene-missing")).toBe(true)
    }
  })
})

describe("hội tụ", () => {
  test("hai mép đường trên đất: có điểm tụ đúng chỗ, người đứng giữa đường và chân dưới điểm tụ", () => {
    const { best } = analyzeFrame(plainWall(), { rule: "converging", scene: scene({ lines: ROAD, ground: FLOOR }) })
    expect(best.hints.some((h) => h.code === "scene-missing")).toBe(false)
    expect(best.guide?.kind).toBe("converging")
    if (best.guide?.kind !== "converging") throw new Error("guide phải là converging")
    expect(near(best.guide.point.x, 0.5, 0.03)).toBe(true)
    expect(near(best.guide.point.y, 0.4, 0.03)).toBe(true)
    expect(best.rect.y + best.rect.h).toBeGreaterThan(best.guide.point.y)
    expect(near(cx(best.rect), 0.5, 0.15)).toBe(true)
  })

  test("điểm tụ làm đường chân trời: khung y hệt khi truyền sẵn horizonY bằng điểm tụ", () => {
    const options = { rule: "converging" as const, scene: scene({ lines: ROAD, ground: FLOOR }) }
    const viaVanishing = analyzeFrame(plainWall(), options).best.rect
    const viaExplicit = analyzeFrame(plainWall(), { ...options, horizonY: 0.4 }).best.rect
    for (const key of ["x", "y", "w", "h"] as const) expect(viaVanishing[key]).toBeCloseTo(viaExplicit[key], 6)
  })

  test("cùng hình học nhưng các đường nằm trên TRỜI (mép mái nhà): không phải chỗ để đứng → scene-missing", () => {
    const roof = [seg(0.05, 0.4, 0.45, 0.05), seg(0.95, 0.4, 0.55, 0.05)]
    const { best } = analyzeFrame(plainWall(), { rule: "converging", scene: scene({ lines: roof, ground: FLOOR }) })
    expect(best.hints).toContainEqual({ code: "scene-missing", rule: "converging" })
    expect(best.guide).toBeNull()
  })
})

describe("đường dọc", () => {
  test("bốn cột dọc: người không bị cột nào cắt ngang và chỉ dẫn liệt kê đúng các cột", () => {
    const poles = [0.05, 0.25, 0.75, 0.95]
    const lines = poles.map((x) => seg(x, 0.1, x, 0.95))
    const { best } = analyzeFrame(plainWall(), { rule: "vertical", scene: scene({ lines }) })
    expect(best.guide?.kind).toBe("vertical")
    if (best.guide?.kind !== "vertical") throw new Error("guide phải là vertical")
    expect(best.guide.xs).toHaveLength(4)
    for (const x of poles) expect(x > best.rect.x && x < best.rect.x + best.rect.w).toBe(false)
  })
})

describe("tỏa tâm", () => {
  test("nhiều nan hoa qua một tâm: chỉ dẫn là tâm đó và ngực người nằm ở tâm", () => {
    const center = { x: 0.5, y: 0.45 }
    const lines = [0, 35, 70, 105, 140].map((deg) => rayThrough(center, deg))
    const { best } = analyzeFrame(plainWall(), { rule: "radial", scene: scene({ lines }) })
    expect(best.guide?.kind).toBe("radial")
    if (best.guide?.kind !== "radial") throw new Error("guide phải là radial")
    expect(near(best.guide.point.x, center.x, 0.03)).toBe(true)
    expect(near(best.guide.point.y, center.y, 0.03)).toBe(true)
    // tâm nằm trong khung người, ở phần ngực (khoảng 30% từ đỉnh, cho phép lệch 20%)
    expect(near(cx(best.rect), center.x, 0.1)).toBe(true)
    expect(near((center.y - best.rect.y) / best.rect.h, 0.3, 0.2)).toBe(true)
  })
})

describe("khung trong khung", () => {
  test("có ô cửa lớn: người đứng trong ô cửa và chỉ dẫn là hộp bao ô cửa", () => {
    const door = { x0: 0.2, y0: 0.12, x1: 0.8, y1: 0.95 }
    const openings = grid((nx, ny) => (nx >= door.x0 && nx < door.x1 && ny >= door.y0 && ny < door.y1 ? 1 : 0))
    const { best } = analyzeFrame(plainWall(), { rule: "frame", scene: scene({ openings }) })
    expect(best.guide?.kind).toBe("frame")
    if (best.guide?.kind !== "frame") throw new Error("guide phải là frame")
    expect(best.guide.boxes).toHaveLength(1)
    const box = best.guide.boxes[0]!
    expect(near(box.x, door.x0, 0.03)).toBe(true)
    expect(near(box.x + box.w, door.x1, 0.03)).toBe(true)
    // người nằm trong ô cửa theo chiều ngang
    expect(best.rect.x).toBeGreaterThanOrEqual(door.x0 - 0.03)
    expect(best.rect.x + best.rect.w).toBeLessThanOrEqual(door.x1 + 0.03)
  })
})

describe("đối xứng", () => {
  test("họa tiết đối xứng qua cột 0,45: tìm đúng trục và người đứng trên trục", () => {
    const axis = 0.45
    // Tần số không chung ước số nào để chỉ có đúng MỘT trục đối xứng (sin chu kỳ đơn lẻ đối xứng qua cả chuỗi trục cách đều nhau).
    const frame = makeFrame((nx, ny) => {
      const d = Math.abs(nx - axis)
      return 128 + 45 * Math.sin(d * 37 + ny * 11) + 40 * Math.sin(d * 91 - ny * 23 + 1) + 30 * Math.cos(d * 143 + ny * 57 + 2)
    }, 1, 0)
    const { best } = analyzeFrame(frame, { rule: "symmetry" })
    expect(best.hints.some((h) => h.code === "scene-missing")).toBe(false)
    expect(best.guide?.kind).toBe("symmetry")
    if (best.guide?.kind !== "symmetry") throw new Error("guide phải là symmetry")
    expect(near(best.guide.axis, axis, 0.03)).toBe(true)
    expect(near(cx(best.rect), axis, 0.08)).toBe(true)
  })
})

describe("xoắn ốc", () => {
  /** Một nửa khung đầy chi tiết, nửa kia phẳng. */
  const busyOn = (side: "left" | "right") => {
    const random = rng(7)
    return makeFrame((nx) => ((side === "left" ? nx < 0.5 : nx > 0.5) ? 150 + (random() * 2 - 1) * 70 : 150), 1)
  }

  test("chỉ dẫn là một trong bốn mắt, ở nửa trên, và khuôn mặt người nằm gần mắt đó", () => {
    const { best } = analyzeFrame(plainWall(), { rule: "spiral" })
    expect(best.guide?.kind).toBe("spiral")
    if (best.guide?.kind !== "spiral") throw new Error("guide phải là spiral")
    const eye = best.guide.eye
    expect(SPIRAL_EYES.some((e) => near(e.x, eye.x, 1e-9) && near(e.y, eye.y, 1e-9))).toBe(true)
    expect(eye.y).toBeLessThan(0.5)
    // mặt cách đỉnh đầu 7% chiều cao người
    expect(near(cx(best.rect), eye.x, 0.1)).toBe(true)
    expect(near(best.rect.y + 0.07 * best.rect.h, eye.y, 0.1)).toBe(true)
  })

  test("nửa trái đầy đồ → mắt sang phải; nửa phải đầy đồ → mắt sang trái (mặt người ở phía yên tĩnh)", () => {
    const eyeOf = (frame: ReturnType<typeof busyOn>) => {
      const guide = analyzeFrame(frame, { rule: "spiral" }).best.guide
      if (guide?.kind !== "spiral") throw new Error("guide phải là spiral")
      return guide.eye
    }
    expect(eyeOf(busyOn("left")).x).toBeGreaterThan(0.5)
    expect(eyeOf(busyOn("right")).x).toBeLessThan(0.5)
  })
})
