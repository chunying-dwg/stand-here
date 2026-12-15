import { describe, expect, test } from "bun:test"
import { buildIntegral } from "./integral"
import {
  findRadialCenter,
  findSymmetryAxis,
  findVanishingPoint,
  groundShare,
  makeSceneFit,
  MIN_EVIDENCE,
  openingBoxes,
  type SceneInput,
  toSegs,
  verticalClusters,
} from "./scene-fit"
import type { LineSegment, Rect } from "./types"

const W = 96
const H = 128
const ASPECT = W / H

const seg = (x1: number, y1: number, x2: number, y2: number): LineSegment => ({ x1, y1, x2, y2 })
const input = (lines: LineSegment[] | null, extra: Partial<SceneInput> = {}): SceneInput => ({
  width: W,
  height: H,
  lines,
  grad: new Float32Array(W * H),
  openings: null,
  ...extra,
})
/** Khung người đứng: tâm ngang `cx`, đỉnh `y`, cao `h`, rộng theo dáng 0,38 và khung dọc 3:4. */
const person = (cx: number, y: number, h: number): Rect => {
  const w = (0.38 * h) / ASPECT
  return { x: cx - w / 2, y, w, h }
}

/** Hai mép đường chụm về điểm tụ (0,5; 0,4): từ hai góc dưới ảnh lên. */
const ROAD: LineSegment[] = [seg(0.05, 1, 0.45, 0.45), seg(0.95, 1, 0.55, 0.45)]

describe("toSegs", () => {
  test("bỏ đoạn ngắn, đặt đầu thấp làm đầu a và đo góc trong đơn vị chiều cao", () => {
    const s = toSegs([seg(0.2, 0.2, 0.2, 0.9), seg(0.5, 0.5, 0.52, 0.52)], ASPECT)
    expect(s).toHaveLength(1)
    const [v] = s
    expect(v?.ay).toBeCloseTo(0.9, 9)
    expect(v?.by).toBeCloseTo(0.2, 9)
    expect(v?.angle).toBeCloseTo(90, 6)
  })
  test("khung dọc: một đường chéo 45° trong toạ độ chuẩn hóa KHÔNG phải 45° thật (góc đo trong đơn vị chiều cao)", () => {
    const [s] = toSegs([seg(0, 1, 0.5, 0.5)], ASPECT)
    // dx = 0,5·0,75 = 0,375; dy = 0,5 → atan(0,5/0,375) ≈ 53,1°
    expect(s?.angle).toBeCloseTo(53.13, 1)
  })
})

describe("findVanishingPoint", () => {
  test("hai mép đường chụm lại: tìm đúng điểm tụ", () => {
    const vp = findVanishingPoint(toSegs(ROAD, ASPECT), ASPECT)
    expect(vp).not.toBeNull()
    expect(vp?.x).toBeCloseTo(0.5, 1)
    expect(vp?.y).toBeCloseTo(0.4, 1)
    expect(vp?.lines).toHaveLength(2)
    expect(vp?.evidence ?? 0).toBeGreaterThan(0.5)
  })
  test("hai đường song song: không có điểm tụ", () => {
    expect(findVanishingPoint(toSegs([seg(0.2, 1, 0.5, 0.4), seg(0.5, 1, 0.8, 0.4)], ASPECT), ASPECT)).toBeNull()
  })
  test("một đường duy nhất: không có điểm tụ", () => {
    expect(findVanishingPoint(toSegs([seg(0.05, 1, 0.45, 0.45)], ASPECT), ASPECT)).toBeNull()
  })
  test("đường nằm ngang / thẳng đứng không tham gia", () => {
    expect(findVanishingPoint(toSegs([seg(0.1, 0.5, 0.9, 0.5), seg(0.5, 0.1, 0.5, 0.9)], ASPECT), ASPECT)).toBeNull()
  })
  test("hai đường cùng dốc lên về một phía (mép mái, bậc thang): cắt nhau nhưng không phải điểm tụ của lối đi", () => {
    // cả hai đi lên về bên phải và cắt nhau ở khoảng (0,55; 0,43) trong ảnh.
    expect(findVanishingPoint(toSegs([seg(0.1, 1, 0.5, 0.5), seg(0, 0.6, 0.5, 0.45)], ASPECT), ASPECT)).toBeNull()
  })
})

describe("findRadialCenter", () => {
  test("các đường tỏa ra từ một điểm trong ảnh: tìm đúng tâm", () => {
    const c = { x: 0.5, y: 0.5 }
    const rays = [0, 40, 80, 120, 160].map((deg) => {
      const r = 0.35
      const dx = Math.cos((deg * Math.PI) / 180) * r
      const dy = Math.sin((deg * Math.PI) / 180) * r
      return seg(c.x - dx / ASPECT, c.y - dy, c.x + dx / ASPECT, c.y + dy)
    })
    const found = findRadialCenter(toSegs(rays, ASPECT), ASPECT)
    expect(found).not.toBeNull()
    expect(found?.x).toBeCloseTo(0.5, 1)
    expect(found?.y).toBeCloseTo(0.5, 1)
    expect(found?.evidence ?? 0).toBeGreaterThan(MIN_EVIDENCE)
  })
  test("hai mép đường (chụm về điểm NGOÀI ảnh hoặc chỉ hai hướng): không phải tỏa tâm", () => {
    expect(findRadialCenter(toSegs(ROAD, ASPECT), ASPECT)).toBeNull()
  })
  test("lối đi nhiều đường chụm về một điểm TRONG ảnh nhưng mọi cánh đi về một phía: là hội tụ, không phải tỏa tâm", () => {
    const path = [seg(0.05, 1, 0.5, 0.4), seg(0.3, 1, 0.5, 0.4), seg(0.7, 1, 0.5, 0.4), seg(0.95, 1, 0.5, 0.4)]
    expect(findRadialCenter(toSegs(path, ASPECT), ASPECT)).toBeNull()
  })
  test("chỉ ba đường xuyên một điểm: chưa đủ nan hoa (ba đường tình cờ cắt nhau rất dễ có trên mọi ảnh)", () => {
    const rays = [0, 60, 120].map((deg) => {
      const dx = Math.cos((deg * Math.PI) / 180) * 0.35
      const dy = Math.sin((deg * Math.PI) / 180) * 0.35
      return seg(0.5 - dx / ASPECT, 0.5 - dy, 0.5 + dx / ASPECT, 0.5 + dy)
    })
    expect(findRadialCenter(toSegs(rays, ASPECT), ASPECT)).toBeNull()
  })
})

describe("groundShare", () => {
  /** Lưới đất: nửa dưới ảnh (từ hàng `from`) là đất. */
  const groundFrom = (from: number): Float64Array => {
    const grid = new Float32Array(W * H)
    for (let y = Math.round(from * H); y < H; y++) for (let x = 0; x < W; x++) grid[y * W + x] = 1
    return buildIntegral(W, H, grid)
  }
  test("đường nằm trên đất tính hết; nằm trên trời không tính; lẫn thì theo tỉ lệ độ dài", () => {
    const ground = groundFrom(0.5)
    expect(groundShare([seg(0.1, 0.95, 0.4, 0.7)], ground, W, H)).toBe(1)
    expect(groundShare([seg(0.1, 0.3, 0.4, 0.1)], ground, W, H)).toBe(0)
    const share = groundShare([seg(0.1, 0.95, 0.1, 0.7), seg(0.5, 0.3, 0.5, 0.05)], ground, W, H)
    expect(share).toBeGreaterThan(0.4)
    expect(share).toBeLessThan(0.6)
  })
  test("không có đường nào: 0", () => {
    expect(groundShare([], groundFrom(0.5), W, H)).toBe(0)
  })
})

describe("verticalClusters", () => {
  test("gom các đường dọc gần nhau và bỏ đường xiên / ngang", () => {
    const clusters = verticalClusters(toSegs([seg(0.2, 0.1, 0.2, 0.9), seg(0.205, 0.2, 0.205, 0.8), seg(0.8, 0.1, 0.8, 0.9), seg(0.1, 0.5, 0.9, 0.5)], ASPECT), ASPECT)
    expect(clusters).toHaveLength(2)
    expect(clusters[0]?.x).toBeCloseTo(0.2, 2)
    expect(clusters[1]?.x).toBeCloseTo(0.8, 2)
  })
})

describe("findSymmetryAxis", () => {
  /** Lưới gradient đối xứng qua cột `axis` (nửa phải = bản lật của nửa trái) với hoa văn ngẫu nhiên cố định. */
  function symmetric(axisFraction: number): Float32Array {
    let seed = 7
    const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
    const grid = new Float32Array(W * H)
    const axis = Math.round(axisFraction * W)
    for (let y = 0; y < H; y++)
      for (let x = 0; x < axis; x++) {
        const v = rand()
        grid[y * W + x] = v
        const mirror = 2 * axis - 1 - x
        if (mirror < W) grid[y * W + mirror] = v
      }
    return grid
  }
  test("hoa văn đối xứng qua cột 0,45: tìm đúng trục và độ chắc cao", () => {
    const axis = findSymmetryAxis(symmetric(0.45), W, H)
    expect(axis?.x).toBeCloseTo(0.45, 1)
    expect(axis?.evidence ?? 0).toBeGreaterThan(0.8)
  })
  test("nhiễu không đối xứng: độ chắc thấp", () => {
    let seed = 99
    const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
    const grid = new Float32Array(W * H).map(() => rand())
    expect(findSymmetryAxis(grid, W, H)?.evidence ?? 0).toBeLessThan(MIN_EVIDENCE)
  })
  test("ảnh phẳng (không có gradient): không kết luận gì", () => {
    expect(findSymmetryAxis(new Float32Array(W * H), W, H)).toBeNull()
  })
})

describe("openingBoxes", () => {
  test("tìm hộp bao của một ô cửa đủ lớn và bỏ mảng nhỏ", () => {
    const grid = new Float32Array(W * H)
    for (let y = 20; y < 100; y++) for (let x = 30; x < 66; x++) grid[y * W + x] = 1
    grid[5 * W + 5] = 1
    const boxes = openingBoxes(grid, W, H)
    expect(boxes).toHaveLength(1)
    expect(boxes[0]?.x).toBeCloseTo(30 / W, 6)
    expect(boxes[0]?.w).toBeCloseTo(36 / W, 6)
    expect(boxes[0]?.h).toBeCloseTo(80 / H, 6)
  })
})

describe("makeSceneFit", () => {
  test("đường dẫn: người đứng trên hướng của các đường thì điểm cao hơn người đứng lệch ra ngoài", () => {
    const fit = makeSceneFit("leading", input(ROAD))
    expect(fit.evidence).toBeGreaterThan(MIN_EVIDENCE)
    const onRoad = fit.score(person(0.5, 0.45, 0.4))
    const offRoad = fit.score(person(0.12, 0.45, 0.4))
    expect(onRoad).toBeGreaterThan(0.5)
    expect(onRoad).toBeGreaterThan(offRoad + 0.3)
  })
  test("đường dẫn: không có đường nào thì evidence 0", () => {
    expect(makeSceneFit("leading", input([])).evidence).toBe(0)
    expect(makeSceneFit("leading", input(null)).evidence).toBe(0)
  })
  test("hội tụ: người đứng giữa hai mép đường, gần trục điểm tụ, chân dưới chân trời → điểm cao; đứng ngoài mép đường → thấp", () => {
    const fit = makeSceneFit("converging", input(ROAD))
    expect(fit.vanishing).not.toBeNull()
    const inside = fit.score(person(0.5, 0.55, 0.35))
    const outside = fit.score(person(0.06, 0.55, 0.35))
    expect(inside).toBeGreaterThan(0.6)
    expect(inside).toBeGreaterThan(outside + 0.3)
  })
  test("hội tụ + nhãn đất: các đường chụm nằm trên đất thì giữ độ chắc; nằm trên trời (mép mái nhà) thì về 0", () => {
    const grid = new Float32Array(W * H)
    for (let y = Math.round(0.45 * H); y < H; y++) for (let x = 0; x < W; x++) grid[y * W + x] = 1
    const groundII = buildIntegral(W, H, grid)
    const onGround = makeSceneFit("converging", input(ROAD, { groundII }))
    expect(onGround.evidence).toBeGreaterThan(0.5)
    // cùng hình học nhưng đẩy lên nửa trên ảnh: không còn là mép đường.
    const roof = [seg(0.05, 0.4, 0.45, 0.05), seg(0.95, 0.4, 0.55, 0.05)]
    expect(makeSceneFit("converging", input(roof)).evidence).toBeGreaterThan(0.5)
    expect(makeSceneFit("converging", input(roof, { groundII })).evidence).toBe(0)
  })
  test("hội tụ: chân người nằm TRÊN điểm tụ (lơ lửng trên chân trời) mất điểm 'đi vào cảnh'", () => {
    const fit = makeSceneFit("converging", input(ROAD))
    expect(fit.score(person(0.5, 0.1, 0.25))).toBeLessThan(fit.score(person(0.5, 0.55, 0.35)))
  })
  test("tỏa tâm: người đứng ở tâm điểm cao hơn đứng xa tâm", () => {
    const rays = [0, 40, 80, 120, 160].map((deg) => {
      const dx = Math.cos((deg * Math.PI) / 180) * 0.35
      const dy = Math.sin((deg * Math.PI) / 180) * 0.35
      return seg(0.5 - dx / ASPECT, 0.5 - dy, 0.5 + dx / ASPECT, 0.5 + dy)
    })
    const fit = makeSceneFit("radial", input(rays))
    expect(fit.evidence).toBeGreaterThan(MIN_EVIDENCE)
    // ngực người (30% từ đỉnh) ở tâm: đỉnh = 0,5 − 0,3·h
    expect(fit.score(person(0.5, 0.5 - 0.3 * 0.4, 0.4))).toBeGreaterThan(0.8)
    expect(fit.score(person(0.15, 0.3, 0.4))).toBeLessThan(0.1)
  })
  test("đường dọc: người đứng giữa hai cột cân đối điểm cao; đè lên cột điểm thấp; đứng sát một cột điểm trung bình", () => {
    const poles = [seg(0.25, 0.05, 0.25, 0.95), seg(0.75, 0.05, 0.75, 0.95)]
    const fit = makeSceneFit("vertical", input(poles))
    expect(fit.evidence).toBeGreaterThan(MIN_EVIDENCE)
    const between = fit.score(person(0.5, 0.4, 0.4))
    const onPole = fit.score(person(0.25, 0.4, 0.4))
    const beside = fit.score(person(0.33, 0.4, 0.4))
    expect(between).toBeGreaterThan(0.8)
    expect(onPole).toBeLessThan(0.1)
    expect(beside).toBeLessThan(between)
  })
  test("đối xứng: không tìm được trục thì dùng giữa ảnh (evidence thấp), người ở giữa vẫn điểm cao", () => {
    const fit = makeSceneFit("symmetry", input([]))
    expect(fit.evidence).toBeLessThan(MIN_EVIDENCE)
    expect(fit.guide).toEqual({ kind: "symmetry", axis: 0.5 })
    expect(fit.score(person(0.5, 0.3, 0.5))).toBeGreaterThan(0.95)
    expect(fit.score(person(0.7, 0.3, 0.5))).toBeLessThan(0.1)
  })
  test("khung trong khung: người lọt trong ô cửa điểm cao; đứng ngoài ô cửa thấp; không có cửa thì evidence 0", () => {
    const openings = new Float32Array(W * H)
    for (let y = 10; y < 120; y++) for (let x = 24; x < 72; x++) openings[y * W + x] = 1
    const fit = makeSceneFit("frame", input([], { openings }))
    expect(fit.evidence).toBeGreaterThan(MIN_EVIDENCE)
    expect(fit.score(person(0.5, 0.3, 0.55))).toBeGreaterThan(0.8)
    expect(fit.score(person(0.1, 0.3, 0.55))).toBeLessThan(0.1)
    expect(makeSceneFit("frame", input([], { openings: null })).evidence).toBe(0)
  })
})
