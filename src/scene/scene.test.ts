import { describe, expect, test } from "bun:test"
import { analyzeFrame, type Frame, type LineSegment, type Rect, type SceneUnderstanding } from "../engine"
import { makeFrame, plainWall, SYNTH_HEIGHT as H, SYNTH_WIDTH as W, windowOnLeft } from "../engine/synthetic"
import { estimateShift, shiftGrid, shiftLines } from "./motion"
import { SceneTracker } from "./tracker"

const TAU = Math.PI * 2
/** Cảnh có kết cấu không tuần hoàn (hai sóng sin + một khối sáng) để ước lượng dịch có chỗ bám. */
const pattern = (nx: number, ny: number): number =>
  128 + 55 * Math.sin(TAU * (3 * nx + 2 * ny)) + 40 * Math.sin(TAU * (7 * nx - 5 * ny + 0.3)) + (nx > 0.2 && nx < 0.5 && ny > 0.3 && ny < 0.6 ? 50 : 0)

/** Cùng cảnh, nội dung đã dịch (dx, dy) điểm ảnh sang phải / xuống: cur(x, y) = ref(x − dx, y − dy). Mỗi seed một nhiễu cảm biến khác. */
const moved = (dx: number, dy: number, seed: number, noise = 3): Frame => makeFrame((nx, ny) => pattern(nx - dx / W, ny - dy / H), seed, noise)

describe("estimateShift", () => {
  test("tìm đúng phép dịch nguyên trên cảnh có nhiễu (mọi cặp dx, dy ∈ {-6,-3,0,3,6})", () => {
    const ref = moved(0, 0, 1)
    for (const dx of [-6, -3, 0, 3, 6])
      for (const dy of [-6, -3, 0, 3, 6]) {
        const s = estimateShift(ref, moved(dx, dy, 100 + dx * 7 + dy))
        expect([s.dx, s.dy]).toEqual([dx, dy])
      }
  })

  test("tường trơn không có chỗ bám thì không bịa ra chuyển động", () => {
    const s = estimateShift(plainWall(1), plainWall(2))
    expect([s.dx, s.dy]).toEqual([0, 0])
  })

  test("cost ≤ zeroCost; dịch đúng thì cost xấp xỉ mức nhiễu, sai cảnh thì cost lớn", () => {
    const ref = moved(0, 0, 1)
    const same = estimateShift(ref, moved(4, -2, 2))
    expect(same.cost).toBeLessThanOrEqual(same.zeroCost)
    expect(same.cost).toBeLessThan(6)
    expect(same.zeroCost).toBeGreaterThan(same.cost + 5)
    const other = estimateShift(ref, windowOnLeft(3))
    expect(other.cost).toBeGreaterThan(24)
  })

  test("chuyển động vượt maxShift: không có kết quả đúng, và kết quả nằm trong giới hạn tìm", () => {
    const s = estimateShift(moved(0, 0, 1), moved(14, 0, 2), 10)
    expect(Math.abs(s.dx)).toBeLessThanOrEqual(10)
    expect(s.dx).not.toBe(14)
  })

  test("khung khác kích thước và tham số sai bị từ chối", () => {
    expect(() => estimateShift(plainWall(1), makeFrame(() => 100, 1, 3, 48, 64))).toThrow(/khác kích thước/)
    expect(() => estimateShift(plainWall(1), plainWall(2), -1)).toThrow(/maxShift/)
    expect(() => estimateShift(plainWall(1), plainWall(2), 3, 0)).toThrow(/stride/)
  })

  test("stride 1 và 2 cho cùng kết quả trên cảnh có kết cấu; chạy đủ nhanh (dưới 30 ms mỗi lần)", () => {
    const ref = moved(0, 0, 1)
    const cur = moved(5, -3, 2)
    expect(estimateShift(ref, cur, 10, 1)).toMatchObject({ dx: 5, dy: -3 })
    expect(estimateShift(ref, cur, 10, 2)).toMatchObject({ dx: 5, dy: -3 })
    const t0 = performance.now()
    for (let i = 0; i < 10; i++) estimateShift(ref, cur)
    const per = (performance.now() - t0) / 10
    console.log(`estimateShift: ${per.toFixed(2)} ms/lần (±10 px, stride 2)`)
    expect(per).toBeLessThan(30)
  })
})

describe("shiftGrid", () => {
  const w = 5
  const h = 4
  const grid = Float32Array.from({ length: w * h }, (_, i) => i + 1)

  test("kết quả(x, y) = lưới(x − dx, y − dy); phần mới lộ ra lấy giá trị cố định", () => {
    const out = shiftGrid(grid, w, h, 2, 1, 0)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const sx = x - 2
        const sy = y - 1
        expect(out[y * w + x]).toBe(sx >= 0 && sy >= 0 ? (grid[sy * w + sx] as number) : 0)
      }
  })

  test('"clamp" lặp lại ô sát mép; dịch 0 là phép đồng nhất', () => {
    const out = shiftGrid(grid, w, h, 3, 0, "clamp")
    expect(Array.from(out.slice(0, w))).toEqual([1, 1, 1, 1, 2]) // hàng đầu: ô cột 0 lặp ra phía trái
    expect(Array.from(shiftGrid(grid, w, h, 0, 0, 0))).toEqual(Array.from(grid))
  })

  test("dịch ra rồi dịch về giữ nguyên phần còn trong khung", () => {
    const back = shiftGrid(shiftGrid(grid, w, h, 2, 1, 0), w, h, -2, -1, 0)
    for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 2; x++) expect(back[y * w + x]).toBe(grid[y * w + x] as number)
  })

  test("dịch quá cả khung cho ra toàn giá trị lấp; kích thước sai hoặc dịch lẻ bị từ chối", () => {
    expect(Array.from(shiftGrid(grid, w, h, 9, 0, 7)).every((v) => v === 7)).toBe(true)
    expect(() => shiftGrid(grid, w + 1, h, 0, 0, 0)).toThrow(/lưới có/)
    expect(() => shiftGrid(grid, w, h, 0.5, 0, 0)).toThrow(/số nguyên/)
  })
})

describe("shiftLines", () => {
  const line: LineSegment = { x1: 0.5, y1: 0.2, x2: 0.5, y2: 0.8 }
  test("tịnh tiến đúng", () => {
    expect(shiftLines([line], 0.1, -0.05)).toEqual([{ x1: 0.6, y1: 0.15000000000000002, x2: 0.6, y2: 0.75 }])
  })
  test("cắt phần ra ngoài khung và bỏ đoạn rơi hẳn ra ngoài", () => {
    const [clipped] = shiftLines([line], 0, 0.4)
    expect(clipped?.y1).toBeCloseTo(0.6, 9)
    expect(clipped?.y2).toBeCloseTo(1, 9)
    expect(shiftLines([line], 0.6, 0)).toEqual([])
    expect(shiftLines([line], 0, 1)).toEqual([])
  })
  test("đoạn nằm ngang sát mép trong khung vẫn giữ nguyên", () => {
    expect(shiftLines([{ x1: 0.1, y1: 0.9, x2: 0.9, y2: 0.9 }], 0, 0)).toHaveLength(1)
  })
})

describe("SceneTracker", () => {
  const box = (x0: number, y0: number, x1: number, y1: number): Float32Array => {
    const g = new Float32Array(W * H)
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) g[y * W + x] = 1
    return g
  }
  const sceneOf = (occupancy: Float32Array): SceneUnderstanding => ({ width: W, height: H, occupancy, closeness: new Float32Array(W * H).fill(0.5), lines: [{ x1: 0.5, y1: 0.2, x2: 0.5, y2: 0.8 }] })

  test("chưa có kết quả mô hình: không có cảnh, đề nghị chạy mô hình", () => {
    expect(new SceneTracker().update(moved(0, 0, 1))).toEqual({ scene: null, shift: null, refresh: true })
  })

  test("máy rung nhẹ: dịch đúng cả ba loại dữ liệu theo chuyển động, chưa cần chạy lại", () => {
    const tracker = new SceneTracker()
    tracker.submit(moved(0, 0, 1), sceneOf(box(30, 40, 50, 100)))
    const t = tracker.update(moved(3, 2, 2))
    expect(t.shift).toMatchObject({ dx: 3, dy: 2 })
    expect(t.refresh).toBe(false)
    expect(Array.from(t.scene?.occupancy ?? [])).toEqual(Array.from(box(33, 42, 53, 102)))
    expect(t.scene?.lines?.[0]?.x1).toBeCloseTo(0.5 + 3 / W, 9)
    expect(t.scene?.lines?.[0]?.y1).toBeCloseTo(0.2 + 2 / H, 9)
  })

  test("ô cửa dịch theo máy như các lưới khác; phần mới lộ ra ở mép là KHÔNG có cửa (khác với đất, không đoán cửa kéo dài ra ngoài khung)", () => {
    const tracker = new SceneTracker()
    // một ô cửa sát mép phải: sau khi máy dịch sang trái 3 điểm, cột ngoài cùng bên phải là phần mới lộ ra.
    const openings = box(50, 40, W, 100)
    tracker.submit(moved(0, 0, 1), { width: W, height: H, openings })
    const t = tracker.update(moved(3, 0, 2))
    expect(Array.from(t.scene?.openings ?? [])).toEqual(Array.from(box(53, 40, W, 100)))
    expect(t.scene?.openings?.[60 * W + 52]).toBe(0)
  })

  test("dịch lớn nhưng còn bù được: vẫn trả cảnh nhưng đề nghị chạy lại", () => {
    const tracker = new SceneTracker()
    tracker.submit(moved(0, 0, 1), sceneOf(box(30, 40, 50, 100)))
    const t = tracker.update(moved(-7, 0, 2))
    expect(t.scene).not.toBeNull()
    expect(t.refresh).toBe(true)
  })

  test("dịch chạm giới hạn hoặc sang cảnh khác: bỏ cảnh cũ (engine rơi về chỉ độ sáng) và đề nghị chạy lại", () => {
    const tracker = new SceneTracker()
    tracker.submit(moved(0, 0, 1), sceneOf(box(30, 40, 50, 100)))
    const far = tracker.update(moved(14, 0, 2))
    expect(far.scene).toBeNull()
    expect(far.refresh).toBe(true)
    const other = tracker.update(windowOnLeft(5))
    expect(other.scene).toBeNull()
    expect(other.refresh).toBe(true)
  })

  test("mô hình trả chậm: kết quả tính trên khung cũ vẫn khớp khung hiện tại (không cộng dồn sai số)", () => {
    const tracker = new SceneTracker()
    const reference = moved(0, 0, 1)
    tracker.submit(reference, sceneOf(box(30, 40, 50, 100)))
    // 12 khung rung nhẹ, mỗi khung dịch ±1 quanh vị trí cũ rồi đứng ở (4, -3): so sánh luôn với khung tham chiếu gốc
    let last = tracker.update(reference)
    for (let i = 0; i < 12; i++) last = tracker.update(moved(i % 2 === 0 ? 1 : -1, i % 3 === 0 ? 1 : 0, 10 + i))
    last = tracker.update(moved(4, -3, 99))
    expect(last.shift).toMatchObject({ dx: 4, dy: -3 })
    expect(Array.from(last.scene?.occupancy ?? [])).toEqual(Array.from(box(34, 37, 54, 97)))
  })

  test("submit mới thay thế cảnh cũ; clear xóa hẳn; cảnh sai kích thước bị từ chối", () => {
    const tracker = new SceneTracker()
    tracker.submit(moved(0, 0, 1), sceneOf(box(0, 0, 10, 10)))
    tracker.submit(moved(2, 2, 2), sceneOf(box(60, 60, 80, 120)))
    expect(tracker.update(moved(2, 2, 3)).scene?.occupancy?.[60 * W + 60]).toBe(1)
    tracker.clear()
    expect(tracker.update(moved(2, 2, 4)).scene).toBeNull()
    expect(() => tracker.submit(moved(0, 0, 1), { width: 10, height: 10 })).toThrow(/không khớp/)
  })

  test("lưới 'đất' dịch theo chuyển động; phần mới lộ ra lấy giá trị mép (không bị coi là không đứng được)", () => {
    const tracker = new SceneTracker()
    const leftGround = new Float32Array(W * H)
    for (let y = 0; y < H; y++) for (let x = 0; x < 10; x++) leftGround[y * W + x] = 1
    tracker.submit(moved(0, 0, 1), { width: W, height: H, ground: leftGround })
    const t = tracker.update(moved(3, 0, 2))
    expect(t.shift).toMatchObject({ dx: 3, dy: 0 })
    const at = (x: number, y: number) => t.scene?.ground?.[y * W + x]
    // Đất lùi sang phải 3 ô: cột 0..12 là đất. Cột 0..2 là phần mới lộ ra: lấy theo cột sát mép (=1), không phải 0.
    expect([at(0, 50), at(2, 50), at(12, 50), at(13, 50), at(40, 50)]).toEqual([1, 1, 1, 0, 0])
  })

  test("cảnh chỉ có một vài lưới: những lưới thiếu vẫn thiếu, không bị tự thêm", () => {
    const tracker = new SceneTracker()
    tracker.submit(moved(0, 0, 1), { width: W, height: H, occupancy: box(30, 40, 50, 100) })
    const t = tracker.update(moved(1, 0, 2))
    expect(t.scene?.closeness).toBeUndefined()
    expect(t.scene?.lines).toBeUndefined()
  })
})

describe("bù chuyển động giúp engine: khung tránh đúng chỗ người đang đứng sau khi máy dịch", () => {
  const overlap = (r: Rect, occ: Float32Array): number => {
    let hit = 0
    let area = 0
    for (let y = Math.round(r.y * H); y < Math.round((r.y + r.h) * H); y++)
      for (let x = Math.round(r.x * W); x < Math.round((r.x + r.w) * W); x++) {
        hit += occ[y * W + x] as number
        area++
      }
    return hit / area
  }
  test("với cảnh cũ không dịch, khung đè lên người; có bù thì né", () => {
    // Tường trơn có kết cấu rất nhẹ: engine chọn chỗ theo luật bố cục. Người đứng đúng chỗ engine chọn ở khung gốc.
    const base = makeFrame((nx, ny) => 120 + 8 * Math.sin(TAU * (5 * nx + 3 * ny)) + (nx > 0.45 && nx < 0.6 && ny > 0.35 && ny < 0.55 ? 40 : 0), 1, 3)
    const chosen = analyzeFrame(base).best.rect
    const person = new Float32Array(W * H)
    for (let y = Math.floor(chosen.y * H); y < Math.ceil((chosen.y + chosen.h) * H); y++) for (let x = Math.floor(chosen.x * W); x < Math.ceil((chosen.x + chosen.w) * W); x++) person[y * W + x] = 1

    // Máy dịch sang phải 6 điểm: người trong khung dịch theo
    const cur = makeFrame((nx, ny) => 120 + 8 * Math.sin(TAU * (5 * (nx - 6 / W) + 3 * ny)) + (nx - 6 / W > 0.45 && nx - 6 / W < 0.6 && ny > 0.35 && ny < 0.55 ? 40 : 0), 2, 3)
    const truth = shiftGrid(person, W, H, 6, 0, 0)

    const tracker = new SceneTracker()
    tracker.submit(base, { width: W, height: H, occupancy: person })
    const tracked = tracker.update(cur)
    expect(tracked.shift).toMatchObject({ dx: 6, dy: 0 })

    const stale = analyzeFrame(cur, { scene: { width: W, height: H, occupancy: person } }).best.rect
    const aligned = analyzeFrame(cur, tracked.scene === null ? {} : { scene: tracked.scene }).best.rect
    // Đáp án: lưới "người" thật sau khi dịch. Dùng cảnh cũ (không dịch) khung né sai chỗ; có bù thì né đúng.
    expect(overlap(aligned, truth)).toBeLessThan(overlap(stale, truth))
    expect(overlap(aligned, truth)).toBeLessThan(0.05)
  })
})
