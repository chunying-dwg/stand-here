import { describe, expect, test } from "bun:test"
import { MIN_LINE_LENGTH, rasterizeLines, rasterizePoles } from "./features"
import { hintMessage, LOW_CONFIDENCE } from "./messages"
import { analyzeFrame } from "./suggest"
import { plainWall, SYNTH_HEIGHT, SYNTH_WIDTH } from "./synthetic"
import type { LineSegment, Rect, SceneUnderstanding } from "./types"

const W = SYNTH_WIDTH
const H = SYNTH_HEIGHT
const scene = (lines: readonly LineSegment[]): SceneUnderstanding => ({ width: W, height: H, lines })
const cx = (r: Rect): number => r.x + r.w / 2
const vertical = (x: number, y1 = 0, y2 = 1): LineSegment => ({ x1: x, y1, x2: x, y2 })
const horizontal = (y: number, x1 = 0, x2 = 1): LineSegment => ({ x1, y1: y, x2, y2: y })

describe("rasterizeLines", () => {
  test("đoạn dọc đầy đủ tô đúng một cột", () => {
    const mask = rasterizeLines([vertical(0.5)], W, H)
    const column = Math.floor(0.5 * W)
    let total = 0
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) total += mask[y * W + x] as number
    expect(total).toBe(H)
    for (let y = 0; y < H; y++) expect(mask[y * W + column]).toBe(1)
  })

  test("đoạn ngắn hơn ngưỡng bị bỏ, đoạn đủ dài được giữ", () => {
    const short = vertical(0.5, 0.5, 0.5 + MIN_LINE_LENGTH * 0.9)
    const long = vertical(0.5, 0.5, 0.5 + MIN_LINE_LENGTH * 1.2)
    expect(rasterizeLines([short], W, H).some((v) => v === 1)).toBe(false)
    expect(rasterizeLines([long], W, H).some((v) => v === 1)).toBe(true)
  })

  test("đoạn trùng nhau không cộng dồn", () => {
    const once = rasterizeLines([vertical(0.3)], W, H)
    const many = rasterizeLines(Array.from({ length: 20 }, () => vertical(0.3)), W, H)
    expect(many).toEqual(once)
  })

  test("tọa độ ngoài khung được kẹp lại, tọa độ không hữu hạn thì báo lỗi", () => {
    expect(() => rasterizeLines([{ x1: -1, y1: -1, x2: 2, y2: 2 }], W, H)).not.toThrow()
    expect(() => rasterizeLines([{ x1: Number.NaN, y1: 0, x2: 1, y2: 1 }], W, H)).toThrow()
    expect(() => rasterizeLines([{ x1: 0, y1: 0, x2: Number.POSITIVE_INFINITY, y2: 1 }], W, H)).toThrow()
  })
})

describe("rasterizePoles", () => {
  const total = (mask: Float32Array): number => mask.reduce((sum, v) => sum + v, 0)

  test("giữ đường thẳng đứng và đường lệch nhẹ (dưới ~12°), bỏ đường ngang và đường chéo", () => {
    expect(total(rasterizePoles([vertical(0.5)], W, H))).toBeGreaterThan(0)
    // Lệch 0,03 chiều ngang trên cả chiều cao: vẫn coi là cột.
    expect(total(rasterizePoles([{ x1: 0.5, y1: 0.1, x2: 0.53, y2: 0.9 }], W, H))).toBeGreaterThan(0)
    expect(total(rasterizePoles([horizontal(0.5)], W, H))).toBe(0)
    expect(total(rasterizePoles([{ x1: 0.1, y1: 0.1, x2: 0.6, y2: 0.6 }], W, H))).toBe(0)
  })

  test("đo góc theo đơn vị chiều cao (khung 3:4 không làm đường 45° trông như cột)", () => {
    // Trong toạ độ chuẩn hoá, (0,1 → 0,1 lệch ngang, 0,3 lệch dọc) ở khung đứng là ~29° so với phương dọc, không phải cột.
    expect(total(rasterizePoles([{ x1: 0.4, y1: 0.3, x2: 0.5, y2: 0.6 }], W, H))).toBe(0)
  })

  test("mỗi cột vẽ cùng ô như rasterizeLines (chỉ lọc, không đổi cách vẽ)", () => {
    expect(rasterizePoles([vertical(0.3), horizontal(0.4)], W, H)).toEqual(rasterizeLines([vertical(0.3)], W, H))
  })
})

describe("SceneUnderstanding: đường thẳng (từ khối hình học / OpenCV)", () => {
  test("mảng đường thẳng rỗng cho đúng kết quả như không có dữ liệu đường thẳng", () => {
    const frame = plainWall()
    const a = analyzeFrame(frame, { scene: scene([]) }).best
    const b = analyzeFrame(frame).best
    expect(a.rect).toEqual(b.rect)
    expect(a.score).toBeCloseTo(b.score, 12)
  })

  test("cột đứng ngay chỗ khung định chọn: khung dời ra, cột không còn nằm trong phần giữa vùng đầu", () => {
    const frame = plainWall()
    const baseline = analyzeFrame(frame).best.rect
    const pole = vertical(cx(baseline)) // đúng giữa khung mặc định
    const { best } = analyzeFrame(frame, { scene: scene([pole]) })
    expect(Math.abs(cx(best.rect) - cx(baseline))).toBeGreaterThan(0.1)
    // phần giữa vùng đầu/cổ: bỏ 20% mỗi bên của khung
    const half = (best.rect.w * 0.6) / 2
    expect(pole.x1 < cx(best.rect) - half || pole.x1 > cx(best.rect) + half).toBe(true)
  })

  test("đường ngang cắt ngang chỗ đầu: khung né khỏi hàng đó (đổi độ cao hoặc dời hẳn)", () => {
    const frame = plainWall()
    const baseline = analyzeFrame(frame).best.rect
    const lineY = baseline.y + baseline.h * 0.12 // cắt qua đầu/cổ của khung mặc định
    const { best } = analyzeFrame(frame, { scene: scene([horizontal(lineY)]) })
    const zoneStart = best.rect.y
    const zoneEnd = best.rect.y + best.rect.h * 0.28
    expect(lineY >= zoneStart && lineY <= zoneEnd).toBe(false)
  })

  test("đường thẳng nằm ngoài vùng đầu/cổ không đổi gì (mép sàn sát đáy, cột sát mép khung hình)", () => {
    const frame = plainWall()
    const base = analyzeFrame(frame).best
    const { best } = analyzeFrame(frame, { scene: scene([horizontal(0.985), vertical(0.005)]) })
    expect(best.rect).toEqual(base.rect)
  })

  test("đoạn quá ngắn là nhiễu, không làm đổi khung", () => {
    const frame = plainWall()
    const base = analyzeFrame(frame).best.rect
    const speck = vertical(cx(base), base.y, base.y + MIN_LINE_LENGTH * 0.5)
    expect(analyzeFrame(frame, { scene: scene([speck]) }).best.rect).toEqual(base)
  })

  test("nhiều đoạn trùng nhau cho cùng kết quả như một đoạn", () => {
    const frame = plainWall()
    const pole = vertical(cx(analyzeFrame(frame).best.rect))
    const one = analyzeFrame(frame, { scene: scene([pole]) })
    const many = analyzeFrame(frame, { scene: scene(Array.from({ length: 30 }, () => pole)) })
    expect(many.best.rect).toEqual(one.best.rect)
    expect(many.best.score).toBeCloseTo(one.best.score, 12)
  })

  test("nói rõ lý do dời chỗ: avoid-lines kèm phía, và câu chữ có nhắc phía đó", () => {
    const frame = plainWall()
    const { best } = analyzeFrame(frame, { scene: scene([vertical(0.5)]) }) // ngay giữa khung hình
    const hint = best.hints.find((h) => h.code === "avoid-lines")
    expect(hint).toBeDefined()
    expect(hint?.side).toBe(cx(best.rect) < 0.5 ? "left" : "right")
    expect(hintMessage(hint as NonNullable<typeof hint>)).toContain(hint?.side === "left" ? "trái" : "phải")
  })

  test("khung hình đầy cột (hàng rào): độ tin cậy giảm xuống dưới ngưỡng, so với tường trống", () => {
    const frame = plainWall()
    const fence = Array.from({ length: 24 }, (_, i) => vertical((i + 0.5) / 24))
    const plain = analyzeFrame(frame, { scene: scene([]) }).best.confidence
    const fenced = analyzeFrame(frame, { scene: scene(fence) }).best.confidence
    expect(fenced).toBeLessThan(plain)
    expect(fenced).toBeLessThan(LOW_CONFIDENCE)
  })

  test("tốc độ: 60 đoạn thẳng thêm dưới 10 ms cho một khung 96×128", () => {
    const frame = plainWall()
    const lines = Array.from({ length: 60 }, (_, i) => ({ x1: (i % 12) / 12, y1: 0.05, x2: ((i * 7) % 12) / 12, y2: 0.95 }))
    analyzeFrame(frame, { scene: scene(lines) }) // khởi động
    const t0 = performance.now()
    for (let i = 0; i < 10; i++) analyzeFrame(frame, { scene: scene(lines) })
    expect((performance.now() - t0) / 10).toBeLessThan(10)
  })
})
