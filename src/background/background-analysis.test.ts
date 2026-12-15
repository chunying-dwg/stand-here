import { describe, expect, test } from "bun:test"
import { analyzeFrame, isLineRule, type LabelGrid, SHOT_PRESETS } from "../engine"
import { plainWall, SYNTH_HEIGHT as H, SYNTH_WIDTH as W } from "../engine/synthetic"
import {
  analyzeBackground,
  type BackgroundModels,
  hasNoStandingPlace,
  NO_MODELS,
  sceneFromModels,
} from "./background-analysis"

// Chỉ số lớp của DEEPLAB_ADE20K_32 (xem segmentation-schemes.ts): 4 sàn (đứng được), 22 hồ (nước).
const FLOOR = 4
const WATER = 22

/** Lưới nhãn 24×32 (cỡ nhỏ hơn khung: engine lấy mẫu lại) dựng từ hàm trả nhãn theo (cột, hàng) chuẩn hóa. */
function labelGrid(labelAt: (x: number, y: number) => number): LabelGrid {
  const width = 24
  const height = 32
  const labels = new Uint8Array(width * height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      labels[y * width + x] = labelAt((x + 0.5) / width, (y + 0.5) / height)
  return { width, height, labels }
}

describe("sceneFromModels", () => {
  const wall = plainWall(1)

  test("chưa có kết quả mô hình nào: không có cảnh, engine chạy như khi chưa biết gì", () => {
    expect(sceneFromModels(wall, NO_MODELS)).toBeNull()
  })

  test("chỉ có nhãn: cảnh chỉ có lưới đất, cỡ khung, ô nước = 0 và ô sàn = 1", () => {
    const labels = labelGrid((x) => (x < 0.5 ? WATER : FLOOR))
    const scene = sceneFromModels(wall, { depth: null, labels })
    expect(scene).not.toBeNull()
    expect(scene?.width).toBe(W)
    expect(scene?.height).toBe(H)
    expect(scene?.closeness).toBeUndefined()
    const ground = scene?.ground as Float32Array
    expect(ground).toHaveLength(W * H)
    expect(ground[(H >> 1) * W + 2]).toBe(0) // trái: nước
    expect(ground[(H >> 1) * W + (W - 3)]).toBe(1) // phải: sàn
  })

  test("chỉ có độ sâu: cảnh mang theo lưới độ sâu đúng tham chiếu đã đưa vào", () => {
    const closeness = new Float32Array(W * H).fill(0.5)
    const scene = sceneFromModels(wall, { depth: { width: W, height: H, closeness }, labels: null })
    expect(scene?.closeness).toBe(closeness)
  })

  test("lưới độ sâu khác cỡ khung là lỗi lập trình: ném, không đoán", () => {
    const depth = { width: W - 1, height: H, closeness: new Float32Array((W - 1) * H) }
    expect(() => sceneFromModels(wall, { depth, labels: null })).toThrow(/không khớp khung/)
  })
})

describe("analyzeBackground", () => {
  const wall = plainWall(1)
  const choices = { shot: "full", rule: "auto" } as const

  test("không có mô hình: đúng kết quả của engine khi không có cảnh", () => {
    // Luật đường dọc trên ảnh nền thử cả cỡ nhỏ của người đứng xa (wideSizes); phần còn lại là engine nguyên bản.
    const direct = analyzeFrame(wall, { ...choices, ...(isLineRule(choices.rule) ? { wideSizes: true } : {}) })
    const viaBackground = analyzeBackground(wall, NO_MODELS, choices)
    expect(viaBackground.best.rect).toEqual(direct.best.rect)
    expect(viaBackground.best.score).toBeCloseTo(direct.best.score, 12)
  })

  test("Tự động và luật hình giữ dải cỡ riêng của kiểu chụp (không có đường ngang nào để bám, cỡ nhỏ chỉ làm khung lơ lửng)", () => {
    for (const rule of ["auto", "diagonal", "triangle"] as const) {
      const { rect } = analyzeBackground(wall, NO_MODELS, { shot: "full", rule }).best
      expect(rect.h).toBeGreaterThanOrEqual(SHOT_PRESETS.full.heights[0] ?? 0)
    }
  })

  test("Toàn thân + 1/3: tâm ở đường dọc 1 hoặc 2, đầu chạm đường ngang 1 hoặc 2, khung không nhỏ hơn một hàng lưới", () => {
    const { rect } = analyzeBackground(wall, NO_MODELS, { shot: "full", rule: "thirds" }).best
    const cx = rect.x + rect.w / 2
    expect(Math.min(Math.abs(cx - 1 / 3), Math.abs(cx - 2 / 3))).toBeLessThan(0.03)
    expect(Math.min(Math.abs(rect.y - 1 / 3), Math.abs(rect.y - 2 / 3))).toBeLessThan(0.03)
    expect(rect.h).toBeGreaterThanOrEqual(0.3 - 1e-9)
  })

  test("nước ở ba phần tư bên trái, sàn ở bên phải: khung chuyển sang bên sàn", () => {
    const labels = labelGrid((x) => (x < 0.75 ? WATER : FLOOR))
    const models: BackgroundModels = { depth: null, labels }
    const without = analyzeBackground(wall, NO_MODELS, choices).best.rect
    const result = analyzeBackground(wall, models, choices).best.rect
    expect(result.x + result.w / 2).toBeGreaterThan(0.75)
    expect(result).not.toEqual(without)
  })

  test("đổi bố cục (quy tắc) thì khung đổi theo trên cùng một ảnh: người dùng chọn bố cục nào, khung theo bố cục đó", () => {
    const left = analyzeBackground(wall, NO_MODELS, { shot: "full", rule: "thirds" }).best.rect
    const center = analyzeBackground(wall, NO_MODELS, { shot: "full", rule: "center" }).best.rect
    expect(left).not.toEqual(center)
  })

  test("chọn Đường chéo / Tam giác thì khung theo đó trên cùng một ảnh: đường chéo lệch khỏi giữa, tam giác đứng giữa và sát đáy", () => {
    const diagonal = analyzeBackground(wall, NO_MODELS, { shot: "half", rule: "diagonal" }).best.rect
    const triangle = analyzeBackground(wall, NO_MODELS, { shot: "full", rule: "triangle" }).best.rect
    const auto = analyzeBackground(wall, NO_MODELS, { shot: "full", rule: "auto" }).best.rect
    const cx = (r: { x: number; w: number }) => r.x + r.w / 2
    expect(Math.abs(cx(diagonal) - 0.5)).toBeGreaterThan(0.1)
    expect(Math.abs(cx(triangle) - 0.5)).toBeLessThan(0.02)
    // So với Tự động (không có luật ngang nào), tam giác đặt đáy sát mép dưới hơn hẳn. (1/2 và 1/3 cũng hạ khung vì đầu phải chạm đường ngang: không còn là mốc so sánh.)
    expect(1 - (triangle.y + triangle.h)).toBeLessThan(1 - (auto.y + auto.h) - 0.1)
  })

  test("Nửa người và Chân dung neo đáy với mọi quy tắc, kể cả hai quy tắc hình", () => {
    for (const shot of ["half", "portrait"] as const) {
      for (const rule of ["diagonal", "triangle"] as const) {
        const { rect } = analyzeBackground(wall, NO_MODELS, { shot, rule }).best
        expect(rect.y + rect.h).toBeCloseTo(1, 10)
      }
    }
  })

  test("Nửa người và Chân dung: người đứng sát máy, khung tính từ mép dưới ảnh và cao đúng cỡ của kiểu (ảnh tải lên không có chân trời)", () => {
    for (const shot of ["half", "portrait"] as const) {
      const heights = SHOT_PRESETS[shot].heights
      for (const rule of ["auto", "center", "thirds", "golden"] as const) {
        const { rect } = analyzeBackground(wall, NO_MODELS, { shot, rule }).best
        expect(rect.y + rect.h).toBeCloseTo(1, 10)
        expect(rect.h).toBeGreaterThanOrEqual(Math.min(...heights) - 1e-9)
        expect(rect.h).toBeLessThanOrEqual(Math.max(...heights) + 1e-9)
        expect(rect.y).toBeGreaterThan(0.2)
      }
    }
  })

  test("Nửa người / Chân dung neo đáy cả khi ảnh toàn sàn; Toàn thân thì KHÔNG neo (cả người đứng trên chỗ đứng được trong ảnh)", () => {
    const models: BackgroundModels = { depth: null, labels: labelGrid(() => FLOOR) }
    const bottom = (shot: "full" | "half" | "portrait") => {
      const { rect } = analyzeBackground(wall, models, { shot, rule: "auto" }).best
      return rect.y + rect.h
    }
    expect(bottom("half")).toBeCloseTo(1, 10)
    expect(bottom("portrait")).toBeCloseTo(1, 10)
    expect(bottom("full")).toBeLessThan(0.99)
  })

  test("ảnh toàn nước: Nửa người và Chân dung vẫn neo đáy (người đứng sát máy, hồ làm nền), không đứng lơ lửng trên mặt nước", () => {
    const models: BackgroundModels = { depth: null, labels: labelGrid(() => WATER) }
    for (const shot of ["half", "portrait"] as const) {
      const { rect } = analyzeBackground(wall, models, { shot, rule: "auto" }).best
      expect(rect.y + rect.h).toBeCloseTo(1, 10)
    }
  })

  test("đổi kiểu khung thì cỡ khung đổi theo: chân dung thấp hơn toàn thân", () => {
    const full = analyzeBackground(wall, NO_MODELS, { shot: "full", rule: "auto" }).best.rect
    const portrait = analyzeBackground(wall, NO_MODELS, { shot: "portrait", rule: "auto" }).best
      .rect
    expect(portrait.h).toBeLessThan(full.h)
  })
})

describe("hasNoStandingPlace", () => {
  const wall = plainWall(1)

  test("chưa có mô hình nào: không có dữ liệu đất nên không khẳng định gì", () => {
    expect(hasNoStandingPlace(wall, NO_MODELS)).toBe(false)
  })

  test("cả ảnh là nước (mặt hồ): không có chỗ đứng", () => {
    expect(hasNoStandingPlace(wall, { depth: null, labels: labelGrid(() => WATER) })).toBe(true)
  })

  test("cả ảnh là sàn: có chỗ đứng", () => {
    expect(hasNoStandingPlace(wall, { depth: null, labels: labelGrid(() => FLOOR) })).toBe(false)
  })

  test("nước chiếm phần lớn nhưng còn một dải sàn đủ rộng cho một người: vẫn có chỗ đứng", () => {
    const labels = labelGrid((x) => (x < 0.6 ? WATER : FLOOR))
    expect(hasNoStandingPlace(wall, { depth: null, labels })).toBe(false)
  })

  test("ảnh toàn nước: khung hiện ra là khung nửa người neo mép dưới, nhưng ảnh vẫn được tính là không có chỗ đứng (đo trên ảnh, không trên khung)", () => {
    const models: BackgroundModels = { depth: null, labels: labelGrid(() => WATER) }
    const shown = analyzeBackground(wall, models, { shot: "full", rule: "auto" }).best
    expect(shown.hints.some((hint) => hint.code === "stand-close")).toBe(true)
    expect(shown.rect.y + shown.rect.h).toBeCloseTo(1, 6) // neo xuống mép dưới ảnh
    expect(hasNoStandingPlace(wall, models)).toBe(true)
  })

  test("lưới độ sâu khác cỡ khung là lỗi lập trình: ném như sceneFromModels, không đoán", () => {
    const depth = { width: W - 1, height: H, closeness: new Float32Array((W - 1) * H) }
    expect(() => hasNoStandingPlace(wall, { depth, labels: null })).toThrow(/không khớp khung/)
  })
})
