import { describe, expect, test } from "bun:test"
import { analyzeFrame, DEFAULT_SHOT, LINE_RULES, RULE_STYLES, SHOT_STYLES, type Rect } from "./index"
import { makeFrame } from "./synthetic"

// Người chọn tỉ lệ khung hình (3:4, 9:16, 1:1, hoặc theo màn hình) thì engine nhận khung xám có hình dạng khác nhau.
// Khung gợi ý phải hợp lệ và GIỮ DÁNG NGƯỜI (rộng/cao theo điểm ảnh) ở mọi hình dạng, không bị kéo méo theo khung.
const SHAPES = [
  { name: "3:4 (96×128)", w: 96, h: 128 },
  { name: "9:16 (72×128)", w: 72, h: 128 },
  { name: "1:1 (128×128)", w: 128, h: 128 },
  { name: "toàn màn hình điện thoại (59×128)", w: 59, h: 128 },
  // Điện thoại xoay ngang: khung rộng hơn cao (xem preview-layout.ts). Trước đây engine chỉ được thử tới 1:1.
  { name: "4:3 ngang (171×128)", w: 171, h: 128 },
  { name: "16:9 ngang (228×128)", w: 228, h: 128 },
  { name: "toàn màn hình điện thoại ngang (277×128)", w: 277, h: 128 },
] as const

const scene = (w: number, h: number) =>
  makeFrame((nx, ny) => (nx < 0.3 && ny < 0.5 ? 250 : 110 + 25 * Math.sin(nx * 9) * Math.cos(ny * 7)), 3, 3, w, h)

const pixelAspect = (r: Rect, w: number, h: number): number => (r.w * w) / (r.h * h)

describe("engine trên các hình dạng khung hình", () => {
  test("khung hợp lệ (nằm trong ảnh, dương, điểm hữu hạn) ở mọi hình dạng × kiểu × quy tắc", () => {
    for (const { name, w, h } of SHAPES)
      for (const shot of SHOT_STYLES)
        for (const rule of RULE_STYLES) {
          const a = analyzeFrame(scene(w, h), { shot, rule })
          const r = a.best.rect
          const label = `${name} / ${shot} / ${rule}`
          expect(r.w, label).toBeGreaterThan(0)
          expect(r.h, label).toBeGreaterThan(0)
          expect(r.x, label).toBeGreaterThanOrEqual(-1e-9)
          expect(r.y, label).toBeGreaterThanOrEqual(-1e-9)
          expect(r.x + r.w, label).toBeLessThanOrEqual(1 + 1e-9)
          expect(r.y + r.h, label).toBeLessThanOrEqual(1 + 1e-9)
          expect(Number.isFinite(a.best.score), label).toBe(true)
        }
  })

  test("khung giữ dáng người theo điểm ảnh: cùng một kiểu thì dáng như nhau ở mọi hình dạng (không bị kéo méo theo khung)", () => {
    for (const shot of SHOT_STYLES) {
      const aspects = SHAPES.map(({ w, h }) => pixelAspect(analyzeFrame(scene(w, h), { shot }).best.rect, w, h))
      for (const a of aspects) expect(a, `${shot}: ${aspects.map((x) => x.toFixed(3)).join(" / ")}`).toBeCloseTo(aspects[0] as number, 1)
    }
  })

  test("trên khung vuông, quy tắc cụ thể vẫn đặt tâm khung lên đúng đường của nó (nếu khung đủ hẹp)", () => {
    for (const rule of LINE_RULES) {
      const r = analyzeFrame(makeFrame(() => 120, 1, 3, 128, 128), { shot: DEFAULT_SHOT, rule }).best.rect
      const centre = r.x + r.w / 2
      const lines = { center: [0.5], thirds: [1 / 3, 2 / 3], golden: [0.381966, 0.618034] }[rule]
      expect(Math.min(...lines.map((l) => Math.abs(centre - l))), rule).toBeLessThan(0.04)
    }
  })

  test("khung ngang: khung gợi ý vẫn là hình chữ nhật ĐỨNG theo điểm ảnh (người đứng), hẹp hơn nhiều so với khung hình", () => {
    for (const { name, w, h } of SHAPES.filter((shape) => shape.w > shape.h))
      for (const shot of SHOT_STYLES) {
        const r = analyzeFrame(scene(w, h), { shot }).best.rect
        expect(r.h * h, `${name} / ${shot}`).toBeGreaterThan(r.w * w * 0.9) // cao hơn rộng (chân dung 0,9: gần vuông)
        expect(r.w, `${name} / ${shot}`).toBeLessThan(0.5)
      }
  })

  test("cảnh có vệt chói bên trái thì khung né sang phải ở cả khung vuông và khung cao", () => {
    for (const { name, w, h } of [SHAPES[1], SHAPES[2]]) {
      const r = analyzeFrame(makeFrame((nx) => (nx < 0.35 ? 252 : 110), 1, 3, w, h), { shot: "full" }).best.rect
      expect(r.x + r.w / 2, name).toBeGreaterThan(0.5)
    }
  })

  test("cảnh có vệt chói bên trái thì khung né sang phải cả ở khung ngang", () => {
    for (const { name, w, h } of SHAPES.filter((shape) => shape.w > shape.h)) {
      const r = analyzeFrame(makeFrame((nx) => (nx < 0.35 ? 252 : 110), 1, 3, w, h), { shot: "full" }).best.rect
      expect(r.x + r.w / 2, name).toBeGreaterThan(0.5)
    }
  })

  test("khung ngang vẫn theo luật bố cục: quy tắc cụ thể đặt tâm khung lên đúng đường của nó", () => {
    for (const rule of LINE_RULES) {
      const r = analyzeFrame(makeFrame(() => 120, 1, 3, 277, 128), { shot: DEFAULT_SHOT, rule }).best.rect
      const centre = r.x + r.w / 2
      const lines = { center: [0.5], thirds: [1 / 3, 2 / 3], golden: [0.381966, 0.618034] }[rule]
      expect(Math.min(...lines.map((l) => Math.abs(centre - l))), rule).toBeLessThan(0.04)
    }
  })
})
