import { describe, expect, test } from "bun:test"
import { LOW_CONFIDENCE } from "./messages"
import { analyzeFrame } from "./suggest"
import { plainWall, SYNTH_HEIGHT, SYNTH_WIDTH } from "./synthetic"
import type { Rect, SceneUnderstanding } from "./types"

const W = SYNTH_WIDTH
const H = SYNTH_HEIGHT

function grid(fn: (nx: number, ny: number) => number): Float32Array {
  const out = new Float32Array(W * H)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out[y * W + x] = fn((x + 0.5) / W, (y + 0.5) / H)
  return out
}
const scene = (parts: Partial<SceneUnderstanding>): SceneUnderstanding => ({ width: W, height: H, ...parts })
const inBox = (nx: number, ny: number, x0: number, y0: number, x1: number, y1: number): boolean =>
  nx >= x0 && nx < x1 && ny >= y0 && ny < y1
const overlap = (r: Rect, b: Rect): number => {
  const w = Math.max(0, Math.min(r.x + r.w, b.x + b.w) - Math.max(r.x, b.x))
  const h = Math.max(0, Math.min(r.y + r.h, b.y + b.h) - Math.max(r.y, b.y))
  return (w * h) / (r.w * r.h)
}
const cx = (r: Rect): number => r.x + r.w / 2

describe("SceneUnderstanding: độ chiếm chỗ (từ nhận diện + phân vùng)", () => {
  test("tường trống: không có dữ liệu cảnh và dữ liệu cảnh rỗng cho cùng kết quả", () => {
    const frame = plainWall()
    expect(analyzeFrame(frame, { scene: scene({}) }).best).toEqual(analyzeFrame(frame).best)
  })

  test("nửa phải bị vật chiếm: khung dời sang trái và nói rõ lý do", () => {
    const frame = plainWall()
    expect(cx(analyzeFrame(frame).best.rect)).toBeGreaterThan(0.5) // không có dữ liệu thì chọn 2/3 bên phải
    const { best } = analyzeFrame(frame, { scene: scene({ occupancy: grid((nx) => (nx > 0.5 ? 1 : 0)) }) })
    expect(cx(best.rect)).toBeLessThan(0.5)
    expect(best.rect.x + best.rect.w).toBeLessThan(0.52)
    expect(best.hints).toContainEqual({ code: "avoid-occupied", side: "left" })
  })

  test("một vật nhỏ (chậu cây) đứng chỗ khung định chọn: khung né ra, không đè lên", () => {
    const frame = plainWall()
    const plant: Rect = { x: 0.55, y: 0.45, w: 0.25, h: 0.5 }
    const occupancy = grid((nx, ny) => (inBox(nx, ny, plant.x, plant.y, plant.x + plant.w, plant.y + plant.h) ? 0.8 : 0))
    const { best } = analyzeFrame(frame, { scene: scene({ occupancy }) })
    expect(overlap(best.rect, plant)).toBeLessThan(0.05)
  })

  test("chỗ nào cũng bị chiếm: độ tin cậy xuống dưới ngưỡng và khuyên xoay máy", () => {
    const { best } = analyzeFrame(plainWall(), { scene: scene({ occupancy: grid(() => 1) }) })
    expect(best.confidence).toBeLessThan(LOW_CONFIDENCE)
  })
})

describe("SceneUnderstanding: độ gần camera (từ độ sâu)", () => {
  // Sàn: dưới càng gần camera. Mọi cảnh bên dưới đều nằm trên nền này.
  const floor = (ny: number): number => 0.2 + 0.4 * ny

  test("vật sát camera lơ lửng phía trên chân người (cành cây, biển treo): khung né ra", () => {
    // Chân người luôn đứng trên sàn (hàng đáy khung); vật nằm cao hơn, gần camera hơn nhiều.
    const hanging: Rect = { x: 0.5, y: 0, w: 0.4, h: 0.6 }
    const closeness = grid((nx, ny) =>
      inBox(nx, ny, hanging.x, hanging.y, hanging.x + hanging.w, hanging.y + hanging.h) ? 0.95 : floor(ny)
    )
    const { best } = analyzeFrame(plainWall(), { scene: scene({ closeness }) })
    expect(overlap(best.rect, hanging)).toBeLessThan(0.1)
    expect(cx(best.rect)).toBeLessThan(0.5)
  })

  test("nền phía sau xa thì được ưu tiên hơn nền sát: tách chủ thể khỏi nền", () => {
    // Bên phải có bức tường sát camera ở nửa trên cảnh (sàn phía dưới vẫn như cũ); bên trái nền xa.
    const closeness = grid((nx, ny) => (nx > 0.5 && ny < 0.55 ? floor(ny) + 0.3 : floor(ny)))
    const { best } = analyzeFrame(plainWall(), { scene: scene({ closeness }) })
    expect(cx(best.rect)).toBeLessThan(0.5)
  })

  test("độ sâu đều (mọi nơi cùng độ gần) không làm lệch lựa chọn so với không có độ sâu", () => {
    const frame = plainWall()
    const flat = analyzeFrame(frame, { scene: scene({ closeness: grid(() => 0.5) }) }).best.rect
    expect(flat).toEqual(analyzeFrame(frame).best.rect)
  })
})

describe("SceneUnderstanding: dữ liệu sai thì báo lỗi rõ", () => {
  test("kích thước lưới không khớp khung hình", () => {
    expect(() => analyzeFrame(plainWall(), { scene: { width: 48, height: 64, occupancy: new Float32Array(48 * 64) } })).toThrow("không khớp")
  })

  test("lưới thiếu dữ liệu", () => {
    expect(() => analyzeFrame(plainWall(), { scene: scene({ closeness: new Float32Array(10) }) })).toThrow("thiếu dữ liệu")
  })
})

describe("SceneUnderstanding: tốc độ", () => {
  test("có cả hai lưới vẫn dưới 10 ms/khung 96×128 (ngân sách máy chậm)", () => {
    const s = scene({ occupancy: grid((nx) => (nx > 0.7 ? 1 : 0)), closeness: grid((_nx, ny) => 0.2 + 0.4 * ny) })
    const frame = plainWall()
    analyzeFrame(frame, { scene: s })
    const runs = 30
    const t0 = performance.now()
    for (let i = 0; i < runs; i++) analyzeFrame(frame, { scene: s })
    const ms = (performance.now() - t0) / runs
    console.log(`analyzeFrame + scene: ${ms.toFixed(2)} ms/khung`)
    expect(ms).toBeLessThan(10)
  })
})
