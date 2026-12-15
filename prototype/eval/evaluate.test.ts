import { describe, expect, test } from "bun:test"
import { busyEverywhere, darkRoom, plainWall, windowOnLeft, windowOnRight } from "../../src/engine/synthetic"
import type { Frame, Rect } from "../../src/engine"
import type { BuiltScene } from "./cache"
import { CONFIGS, evaluate, labelAgreement, suggestFor, summarizeByGroup, type EvalImage } from "./evaluate"
import type { LabelFile, LabelItem } from "./labels"
import { GRID_H, GRID_W, chanceRate, truthOf } from "./metrics"

const N = GRID_W * GRID_H
const FULL: Rect = { x: 0, y: 0, w: 1, h: 1 }

/** Cảnh không có người, không có độ sâu đáng kể, không có đường thẳng: chỉ còn độ sáng. */
function lumaOnly(frame: Frame): BuiltScene {
  return { frame, occupancy: new Float32Array(N), closeness: new Float32Array(N).fill(0.5), lines: [] }
}

const labeled = (good: Rect[], bad: Rect[] = []): LabelItem => ({ status: "labeled", noGoodSpot: false, good, bad })
const none: LabelItem = { status: "labeled", noGoodSpot: true, good: [], bad: [] }

function image(id: string, scene: BuiltScene, label: LabelItem, group?: string): EvalImage {
  return group === undefined ? { id, scene, label } : { id, scene, label, group }
}

const config = (report: ReturnType<typeof evaluate>, name: (typeof CONFIGS)[number]) => {
  const c = report.configs.find((x) => x.config === name)
  if (c === undefined) throw new Error(`thiếu cấu hình ${name}`)
  return c
}

describe("suggestFor", () => {
  test("center: khung nằm giữa, nằm trong ảnh, độ tin cậy 1 và không đổi theo nội dung ảnh", () => {
    const a = suggestFor("center", lumaOnly(plainWall(1)))
    const b = suggestFor("center", lumaOnly(windowOnLeft(2)))
    expect(a).toEqual(b)
    expect(a.confidence).toBe(1)
    expect(a.rect.x + a.rect.w / 2).toBeCloseTo(0.5, 9)
    expect(a.rect.x).toBeGreaterThan(0)
    expect(a.rect.x + a.rect.w).toBeLessThan(1)
    expect(a.rect.y + a.rect.h).toBeLessThan(1)
  })

  test("mọi cấu hình đều trả khung nằm trong ảnh", () => {
    for (const c of CONFIGS) {
      const { rect, confidence } = suggestFor(c, lumaOnly(windowOnLeft(3)))
      expect(rect.x).toBeGreaterThanOrEqual(0)
      expect(rect.y).toBeGreaterThanOrEqual(0)
      expect(rect.x + rect.w).toBeLessThanOrEqual(1 + 1e-9)
      expect(rect.y + rect.h).toBeLessThanOrEqual(1 + 1e-9)
      expect(confidence).toBeGreaterThanOrEqual(0)
      expect(confidence).toBeLessThanOrEqual(1)
    }
  })
})

describe("evaluate: đáp án tính tay trên cảnh tổng hợp", () => {
  // Cửa sổ sáng chiếm nửa trái (x 0.02–0.45): chỗ đẹp là nửa phải. Khung giữa chồng lên cửa sổ (x từ ~0.30), khung theo độ sáng thì tránh.
  const windowImages = (): EvalImage[] =>
    [1, 2, 3].flatMap((seed) => [
      image(`wl-${seed}`, lumaOnly(windowOnLeft(seed)), labeled([{ x: 0.5, y: 0.03, w: 0.47, h: 0.94 }], [{ x: 0.02, y: 0.12, w: 0.43, h: 0.53 }])),
      image(`wr-${seed}`, lumaOnly(windowOnRight(seed)), labeled([{ x: 0.03, y: 0.03, w: 0.47, h: 0.94 }], [{ x: 0.55, y: 0.12, w: 0.43, h: 0.53 }])),
    ])

  test("khung giữa rơi vào vùng cửa sổ ở mọi ảnh; luật độ sáng thì tránh được", () => {
    const report = evaluate(windowImages())
    expect(report.nGood).toBe(6)
    expect(config(report, "center").summary.inBad).toBe(6)
    expect(config(report, "center").summary.success).toBe(0)
    expect(config(report, "luma").summary.success).toBe(6)
    expect(config(report, "luma").summary.inBad).toBe(0)
  })

  test("so với luma: McNemar đếm đúng số ảnh chỉ một bên đúng", () => {
    const v = evaluate(windowImages()).versus.find((x) => x.config === "center")
    expect(v).toBeDefined()
    expect(v?.onlyConfig).toBe(0)
    expect(v?.onlyBaseline).toBe(6)
    expect(v?.p).toBeCloseTo(2 / 64, 9)
  })

  test("khoảng tin cậy Wilson bao tỉ lệ đo được và khớp công thức khi 6/6 đúng", () => {
    const r = config(evaluate(windowImages()), "luma").successRate
    expect(r?.value).toBe(1)
    expect(r?.hi).toBeCloseTo(1, 9)
    // Wilson 6/6, z=1,96: cận dưới = n/(n+z²) ≈ 0,609
    expect(r?.lo).toBeCloseTo(6 / (6 + 1.96 ** 2), 3)
  })

  test("luật chiếm chỗ: dùng được thông tin có người đứng sẵn mà độ sáng không thấy", () => {
    // Tường trống: luật độ sáng chọn khung r. Đặt "người" ngay tại r: chỉ cấu hình có occupancy mới tránh.
    const images = [1, 2, 3].map((seed) => {
      const frame = plainWall(seed)
      const r = suggestFor("luma", lumaOnly(frame)).rect
      const occupancy = new Float32Array(N)
      for (let y = Math.floor(r.y * GRID_H); y < Math.ceil((r.y + r.h) * GRID_H); y++)
        for (let x = Math.floor(r.x * GRID_W); x < Math.ceil((r.x + r.w) * GRID_W); x++) occupancy[y * GRID_W + x] = 1
      return image(`occ-${seed}`, { ...lumaOnly(frame), occupancy }, labeled([FULL], [r]))
    })
    const report = evaluate(images)
    expect(config(report, "luma").summary.inBad).toBe(3)
    expect(config(report, "luma+occ").summary.success).toBe(3)
    const v = report.versus.find((x) => x.config === "luma+occ")
    expect([v?.onlyConfig, v?.onlyBaseline]).toEqual([3, 0])
  })

  test("ảnh không có chỗ đẹp: câu hỏi là engine có chịu thừa nhận không, không phải khung có đúng không", () => {
    const report = evaluate([image("dark", lumaOnly(darkRoom(1)), none), image("busy", lumaOnly(busyEverywhere(1)), none)])
    expect(report.nGood).toBe(0)
    expect(report.nNone).toBe(2)
    const luma = config(report, "luma")
    expect(luma.summary.abstainCorrect).toBe(2)
    expect(luma.successRate).toBeNull()
    expect(luma.results.every((r) => r.outcome === null && r.goodCover === null)).toBe(true)
    // `center` luôn tin cậy 1 nên không bao giờ thừa nhận được: đúng là mốc "không biết gì".
    expect(config(report, "center").summary.abstainCorrect).toBe(0)
    expect(report.chance).toBeNull()
  })

  test("cảnh sạch có chỗ đẹp mà engine vẫn khuyên xoay máy được đếm là báo nhầm", () => {
    const report = evaluate([image("dark-ok", lumaOnly(darkRoom(2)), labeled([FULL]))])
    expect(config(report, "luma").summary.falseAbstain).toBe(1)
    expect(config(report, "center").summary.falseAbstain).toBe(0)
  })

  test("ảnh bị loại và ảnh chưa gán xong không được chấm", () => {
    const report = evaluate([
      image("a", lumaOnly(plainWall(1)), labeled([FULL])),
      image("b", lumaOnly(plainWall(2)), { status: "excluded", noGoodSpot: false, good: [], bad: [] }),
      image("c", lumaOnly(plainWall(3)), { status: "labeled", noGoodSpot: false, good: [], bad: [{ x: 0, y: 0, w: 0.2, h: 0.2 }] }),
      image("d", lumaOnly(plainWall(4)), none),
    ])
    expect([report.nScored, report.nGood, report.nNone, report.nExcluded, report.nIncomplete]).toEqual([2, 1, 1, 1, 1])
    expect(config(report, "luma").results.map((r) => r.id)).toEqual(["a", "d"])
  })

  test("không có ảnh nào thì báo cáo rỗng, không chia cho 0", () => {
    const report = evaluate([])
    expect(report.nScored).toBe(0)
    expect(report.chance).toBeNull()
    expect(config(report, "luma").successRate).toBeNull()
    expect(report.versus.every((v) => v.p === 1)).toBe(true)
  })

  test("goodCover và badCover trả lại đúng tỉ lệ diện tích", () => {
    const frame = plainWall(1)
    const c = suggestFor("center", lumaOnly(frame)).rect
    // good phủ đúng nửa trái của khung giữa → goodCover ≈ 0,5; bad để trống → 0
    const half = labeled([{ x: c.x, y: 0, w: c.w / 2, h: 1 }])
    const res = config(evaluate([image("h", lumaOnly(frame), half)]), "center").results[0]
    expect(res?.goodCover).toBeCloseTo(0.5, 1)
    expect(res?.badCover).toBe(0)
    expect(res?.outcome).toBe("miss")
  })

  test("summarizeByGroup chia theo nhóm và giữ đúng số đếm", () => {
    const report = evaluate([
      image("a", lumaOnly(plainWall(1)), labeled([FULL]), "tường"),
      image("b", lumaOnly(plainWall(2)), labeled([FULL]), "tường"),
      image("c", lumaOnly(darkRoom(1)), none, "trong nhà"),
    ])
    const groups = summarizeByGroup(config(report, "luma").results)
    expect([...groups.keys()].sort()).toEqual(["trong nhà", "tường"])
    expect(groups.get("tường")?.nGood).toBe(2)
    expect(groups.get("trong nhà")?.nNone).toBe(1)
  })
})

describe("mức may rủi (chance)", () => {
  const frameAspect = GRID_W / GRID_H
  test("good phủ cả khung → mọi ứng viên đúng; good quá nhỏ → không ứng viên nào đúng", () => {
    expect(chanceRate(truthOf(labeled([FULL])), frameAspect)).toBe(1)
    expect(chanceRate(truthOf(labeled([{ x: 0.9, y: 0.9, w: 0.05, h: 0.05 }])), frameAspect)).toBe(0)
  })

  test("good là nửa trái: khớp phép đếm hình học độc lập (trong 0,03)", () => {
    const left = truthOf(labeled([{ x: 0, y: 0, w: 0.5, h: 1 }]))
    // ≥70% bề ngang khung nằm trong x<0,5  ⇔  (0,5 − x)/w ≥ 0,7
    const rects = []
    for (const h of [0.62, 0.7, 0.78]) {
      const w = (0.42 * h) / frameAspect
      for (let y = 0.03; y <= 1 - h - 0.02 + 1e-9; y += 0.02) for (let x = 0.03; x <= 1 - w - 0.03 + 1e-9; x += 1 / 48) rects.push({ x, w })
    }
    const expected = rects.filter((r) => (0.5 - r.x) / r.w >= 0.7).length / rects.length
    expect(Math.abs(chanceRate(left, frameAspect) - expected)).toBeLessThan(0.03)
    expect(expected).toBeGreaterThan(0.05)
    expect(expected).toBeLessThan(0.5)
  })

  test("report.chance là trung bình của chanceRate trên các ảnh có chỗ đẹp", () => {
    const a = labeled([FULL])
    const b = labeled([{ x: 0, y: 0, w: 0.5, h: 1 }])
    const report = evaluate([image("a", lumaOnly(plainWall(1)), a), image("b", lumaOnly(plainWall(2)), b), image("n", lumaOnly(darkRoom(1)), none)])
    const expected = (chanceRate(truthOf(a), frameAspect) + chanceRate(truthOf(b), frameAspect)) / 2
    expect(report.chance).toBeCloseTo(expected, 12)
  })
})

describe("labelAgreement", () => {
  const file = (annotator: string, items: Record<string, LabelItem>): LabelFile => ({ version: 1, annotator, updatedAt: new Date(0).toISOString(), items })
  const left: Rect = { x: 0, y: 0, w: 0.5, h: 1 }
  const right: Rect = { x: 0.5, y: 0, w: 0.5, h: 1 }

  test("giống hệt → IoU 1; rời nhau → IoU 0; trùng nửa → 1/3", () => {
    const a = file("an", { x: labeled([left]), y: labeled([left]), z: labeled([left]) })
    const b = file("binh", { x: labeled([left]), y: labeled([right]), z: labeled([{ x: 0.25, y: 0, w: 0.5, h: 1 }]) })
    const ag = labelAgreement(a, b)
    expect(ag.nBoth).toBe(3)
    expect(ag.nIoU).toBe(3)
    // (1 + 0 + 1/3) / 3 — nửa trái [0,.5) giao [.25,.75) = .25, hợp = .75
    expect(ag.meanGoodIoU).toBeCloseTo((1 + 0 + 1 / 3) / 3, 6)
    expect(ag.sameNoGoodSpot).toBe(3)
  })

  test("bất đồng về 'không có chỗ đẹp' được đếm, và ảnh đó không vào IoU", () => {
    const a = file("an", { x: labeled([left]), y: none })
    const b = file("binh", { x: none, y: none })
    const ag = labelAgreement(a, b)
    expect(ag.nBoth).toBe(2)
    expect(ag.sameNoGoodSpot).toBe(1)
    expect(ag.nIoU).toBe(0)
    expect(ag.meanGoodIoU).toBeNull()
  })

  test("bỏ qua ảnh bị loại, ảnh chưa gán xong và ảnh chỉ một người gán", () => {
    const excluded: LabelItem = { status: "excluded", noGoodSpot: false, good: [], bad: [] }
    const a = file("an", { x: labeled([left]), y: excluded, z: labeled([left]), w: labeled([left]) })
    const b = file("binh", { x: labeled([left]), y: labeled([left]), z: { status: "labeled", noGoodSpot: false, good: [], bad: [] } })
    const ag = labelAgreement(a, b)
    expect(ag.nBoth).toBe(1)
    expect(ag.meanGoodIoU).toBe(1)
  })
})
