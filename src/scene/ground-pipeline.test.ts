import { describe, expect, test } from "bun:test"
import { analyzeFrame, DEEPLAB_ADE20K_32, type Frame, groundGridFromLabels, type Rect } from "../engine"
import { plainWall, SYNTH_HEIGHT as H, SYNTH_WIDTH as W } from "../engine/synthetic"
import { withLabelGround } from "./combine-ground"
import { groundFromCloseness } from "./ground-from-depth"
import { SceneTracker } from "./tracker"

// Căn phòng dựng tay: tường phẳng ở trên, sàn dốc ở dưới (như đầu ra của mô hình độ sâu cho một căn phòng trống). Ảnh xám phẳng,
// nên engine không có lý do nào khác để chọn chỗ: chỉ còn phối cảnh (đường chân trời) và dữ liệu cảnh quyết định vị trí chân.
const EDGE = Math.round(0.7 * H)
const closeness = new Float32Array(W * H)
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) closeness[y * W + x] = y < EDGE ? 0.2 : 0.2 + (0.8 * (y - EDGE)) / (H - 1 - EDGE)

/** Tỉ lệ dải chân của khung nằm trên đất (cùng định nghĩa dải chân với engine: 10% đáy, bỏ 20% mỗi bên). */
function feetOnGround(rect: Rect, ground: ArrayLike<number>): number {
  const y1 = Math.round((rect.y + rect.h) * H)
  const bandRows = Math.max(1, Math.round(rect.h * H * 0.1))
  const x0 = Math.round((rect.x + rect.w * 0.2) * W)
  const x1 = Math.max(x0 + 1, Math.round((rect.x + rect.w * 0.8) * W))
  let sum = 0
  let n = 0
  for (let y = Math.max(0, y1 - bandRows); y < Math.min(H, y1); y++) for (let x = x0; x < Math.min(W, x1); x++) (sum += ground[y * W + x] as number), n++
  return sum / n
}

describe("đất suy từ độ sâu, qua engine", () => {
  const frame: Frame = plainWall(1)
  const ground = groundFromCloseness(closeness, W, H)!

  test("lưới đất dựng từ phòng dựng tay có sàn ở đúng chỗ", () => {
    expect(ground).not.toBeNull()
    expect(ground[(H - 2) * W + 10]).toBe(1)
    expect(ground[5 * W + 10]).toBe(0)
  })

  test("khung có chân trên tường bị phạt nặng khi có đất suy từ độ sâu (không có thì không phạt gì); khung tốt nhất có chân trên sàn", () => {
    const options = { shot: "full" as const, horizonY: 0.2 }
    const without = analyzeFrame(frame, { ...options, scene: { width: W, height: H, closeness } })
    const withGround = analyzeFrame(frame, { ...options, scene: { width: W, height: H, closeness, ground } })
    // Khung nhỏ ở chân trời cao: chân rơi vào y = 0,54, còn trên tường (sàn bắt đầu từ y = 0,7). Đây là chỗ app từng gợi ý đứng trên tường.
    const onWall: Rect = { x: 0.28, y: 0.14, w: 0.22, h: 0.4 }
    expect(feetOnGround(onWall, ground)).toBe(0)
    expect(without.partsOf(onWall).ungrounded).toBe(0)
    expect(withGround.partsOf(onWall).ungrounded).toBeGreaterThan(0.9)
    expect(withGround.partsOf(withGround.best.rect).ungrounded).toBe(0)
    expect(feetOnGround(withGround.best.rect, ground)).toBeGreaterThanOrEqual(0.7) // đủ đất theo ngưỡng của engine
  })

  test("sau khi máy dịch, lưới đất dịch theo (SceneTracker) và khung vẫn đứng trên sàn", () => {
    const tracker = new SceneTracker()
    tracker.submit(frame, { width: W, height: H, closeness, ground })
    const tracked = tracker.update(frame)
    expect(tracked.scene?.ground).toBeDefined()
    const aligned = tracked.scene!.ground!
    for (let i = 0; i < ground.length; i++) expect(aligned[i]).toBe(ground[i] as number)
    const result = analyzeFrame(frame, { shot: "full", horizonY: 0.2, scene: tracked.scene! })
    expect(feetOnGround(result.best.rect, aligned)).toBeGreaterThanOrEqual(0.7)
  })
})

// Sàn nửa nước: độ sâu thấy một mặt phẳng dốc kéo suốt chiều ngang (nước phẳng cũng "dốc" như sàn nên không phân biệt được), còn nhãn phân vùng biết nửa trái là nước.
describe("đất từ nhãn phân vùng giao với đất từ độ sâu, qua engine", () => {
  const frame: Frame = plainWall(1)
  const WALL = 1 // lớp không đứng được (tường)
  const WATER = 22
  const FLOOR = 4
  const labels = new Uint8Array(W * H)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) labels[y * W + x] = y < EDGE ? WALL : x < W / 2 ? WATER : FLOOR
  const labelGround = groundGridFromLabels({ width: W, height: H, labels }, DEEPLAB_ADE20K_32, W, H)!
  const depthScene = { width: W, height: H, closeness, ground: groundFromCloseness(closeness, W, H)! }
  const combined = withLabelGround(depthScene, labelGround, W, H)!
  const options = { shot: "full" as const, horizonY: 0.2 }
  // Khung nhỏ có chân (y = 0,9) ngay trên sàn, ở nửa nước (x ≤ 0,45) hoặc nửa khô (x ≥ 0,55).
  const onWater: Rect = { x: 0.1, y: 0.5, w: 0.3, h: 0.4 }
  const onLand: Rect = { x: 0.6, y: 0.5, w: 0.3, h: 0.4 }

  test("dựng lưới: nửa nước chỉ độ sâu cho là đất, nhãn thì không; giao thì chỉ còn nửa khô", () => {
    const at = (grid: ArrayLike<number>, x: number, y: number) => grid[Math.round(y * H) * W + Math.round(x * W)] as number
    expect(at(depthScene.ground, 0.2, 0.9)).toBe(1)
    expect(at(depthScene.ground, 0.8, 0.9)).toBe(1)
    expect(at(labelGround, 0.2, 0.9)).toBe(0)
    expect(at(combined.ground!, 0.2, 0.9)).toBe(0)
    expect(at(combined.ground!, 0.8, 0.9)).toBe(1)
    expect(combined.closeness).toBe(closeness) // độ gần giữ nguyên
  })

  test("chỉ có đất từ độ sâu: khung đứng dưới nước không bị phạt (đúng lỗi 'khung rơi xuống nước'); thêm nhãn thì bị phạt nặng, khung bên khô thì không", () => {
    const depthOnly = analyzeFrame(frame, { ...options, scene: depthScene })
    const both = analyzeFrame(frame, { ...options, scene: combined })
    expect(depthOnly.partsOf(onWater).ungrounded).toBe(0)
    expect(both.partsOf(onWater).ungrounded).toBeGreaterThan(0.9)
    expect(both.partsOf(onLand).ungrounded).toBe(0)
  })

  test("khung tốt nhất có chân trên đất khô, không phải trên nước", () => {
    const both = analyzeFrame(frame, { ...options, scene: combined })
    expect(feetOnGround(both.best.rect, combined.ground!)).toBeGreaterThanOrEqual(0.7)
    expect(feetOnGround(both.best.rect, labelGround)).toBeGreaterThanOrEqual(0.7)
  })

  test("sau khi máy dịch, đất đã giao vẫn dịch theo (SceneTracker) và khung vẫn đứng trên đất khô", () => {
    const tracker = new SceneTracker()
    tracker.submit(frame, { width: W, height: H, ground: labelGround })
    const tracked = tracker.update(frame)
    const merged = withLabelGround(depthScene, tracked.scene!.ground!, W, H)!
    const result = analyzeFrame(frame, { ...options, scene: merged })
    expect(feetOnGround(result.best.rect, labelGround)).toBeGreaterThanOrEqual(0.7)
  })
})
