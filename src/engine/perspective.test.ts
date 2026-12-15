import { describe, expect, test } from "bun:test"
import { cameraHints, framingHints } from "./composition"
import { layoutTips, MAX_TIPS } from "./messages"
import {
  CAMERA_HEIGHT_RATIO,
  headTopY,
  horizonYFromElevation,
  perspectiveBands,
  poseFromGravity,
  smoothGravity,
} from "./perspective"
import { SHOT_PRESETS, SHOT_STYLES } from "./shots"
import { analyzeFrame } from "./suggest"
import { plainWall, windowOnLeft } from "./synthetic"
import type { Rect, Suggestion } from "./types"

const rad = (deg: number) => (deg * Math.PI) / 180
/** Số đo gia tốc kế của máy cầm dọc, camera ngẩng `elevation` độ, xoay `roll` độ, theo quy ước iOS (trả hướng trọng lực). */
const iosReading = (elevation: number, roll = 0) => ({
  x: Math.cos(rad(elevation)) * Math.sin(rad(roll)),
  y: -Math.cos(rad(elevation)) * Math.cos(rad(roll)),
  z: Math.sin(rad(elevation)),
})
/** Cùng tư thế nhưng theo quy ước Android (trả phản lực: ngược dấu). */
const androidReading = (elevation: number, roll = 0) => {
  const g = iosReading(elevation, roll)
  return { x: -g.x, y: -g.y, z: -g.z }
}

describe("poseFromGravity", () => {
  test("máy dựng thẳng đứng: góc ngẩng 0, không xoay (cả iOS lẫn Android)", () => {
    for (const reading of [{ x: 0, y: -1, z: 0 }, { x: 0, y: 1, z: 0 }]) {
      const pose = poseFromGravity(reading)
      expect(pose?.elevationDeg).toBeCloseTo(0, 6)
      expect(pose?.rollDeg).toBeCloseTo(0, 6)
    }
  })

  test("ngẩng 10° và chúi 20° cho đúng dấu và độ lớn, hai nền tảng ngược dấu số đo vẫn ra cùng kết quả", () => {
    for (const make of [iosReading, androidReading]) {
      expect(poseFromGravity(make(10))?.elevationDeg).toBeCloseTo(10, 6)
      expect(poseFromGravity(make(-20))?.elevationDeg).toBeCloseTo(-20, 6)
      expect(poseFromGravity(make(0, 7))?.rollDeg).toBeCloseTo(7, 6)
      expect(poseFromGravity(make(0, -7))?.rollDeg).toBeCloseTo(-7, 6)
    }
  })

  test("không phụ thuộc đơn vị (g hay m/s²)", () => {
    const g = iosReading(12, 3)
    const scaled = { x: g.x * 9.81, y: g.y * 9.81, z: g.z * 9.81 }
    expect(poseFromGravity(scaled)?.elevationDeg).toBeCloseTo(12, 6)
  })

  test("máy nằm ngang (màn hình hướng lên/xuống), số đo bằng 0 hoặc vô nghĩa thì trả null", () => {
    expect(poseFromGravity({ x: 0, y: 0, z: -1 })).toBeNull()
    expect(poseFromGravity({ x: 0, y: 0.1, z: -0.99 })).toBeNull()
    expect(poseFromGravity({ x: 0, y: 0, z: 0 })).toBeNull()
    expect(poseFromGravity({ x: Number.NaN, y: -1, z: 0 })).toBeNull()
  })
})

/**
 * Hướng "xuống" (đơn vị) trong tọa độ máy khi cầm NGANG, camera ngẩng `elevation` độ và xoay `roll` độ.
 * `side` = 1: máy xoay để trọng lực kéo về +x (đỉnh màn hình ở phía −x); −1: xoay ngược lại (đỉnh màn hình ở phía +x).
 */
const landscapeDown = (elevation: number, roll = 0, side: 1 | -1 = 1) => ({
  x: side * Math.cos(rad(elevation)) * Math.cos(rad(roll)),
  y: side * Math.cos(rad(elevation)) * Math.sin(rad(roll)),
  z: Math.sin(rad(elevation)),
})
const iosLandscape = (elevation: number, roll = 0, side: 1 | -1 = 1) => landscapeDown(elevation, roll, side)
const androidLandscape = (elevation: number, roll = 0, side: 1 | -1 = 1) => {
  const d = landscapeDown(elevation, roll, side)
  return { x: -d.x, y: -d.y, z: -d.z }
}
const IOS = { orientation: "landscape", convention: "gravity" } as const
const ANDROID = { orientation: "landscape", convention: "reaction" } as const

describe("poseFromGravity — cầm ngang", () => {
  test("ngẩng và chúi cho đúng dấu và độ lớn, ở cả hai chiều xoay ngang và cả hai nền tảng", () => {
    for (const side of [1, -1] as const) {
      for (const [make, options] of [[iosLandscape, IOS], [androidLandscape, ANDROID]] as const) {
        const label = `side ${side} / ${options.convention}`
        expect(poseFromGravity(make(0, 0, side), options)?.elevationDeg, label).toBeCloseTo(0, 6)
        expect(poseFromGravity(make(10, 0, side), options)?.elevationDeg, label).toBeCloseTo(10, 6)
        expect(poseFromGravity(make(-20, 0, side), options)?.elevationDeg, label).toBeCloseTo(-20, 6)
        expect(poseFromGravity(make(-25, 0, side), options)?.elevationDeg, label).toBeCloseTo(-25, 6)
      }
    }
  })

  test("góc xoay quanh trục nhìn đo theo trục 'lên' của màn hình ngang, cùng dấu ở cả hai chiều xoay", () => {
    for (const side of [1, -1] as const)
      for (const [make, options] of [[iosLandscape, IOS], [androidLandscape, ANDROID]] as const) {
        const label = `side ${side} / ${options.convention}`
        expect(poseFromGravity(make(0, 0, side), options)?.rollDeg, label).toBeCloseTo(0, 6)
        expect(poseFromGravity(make(0, 7, side), options)?.rollDeg, label).toBeCloseTo(7, 6)
        expect(poseFromGravity(make(0, -7, side), options)?.rollDeg, label).toBeCloseTo(-7, 6)
        expect(poseFromGravity(make(12, 5, side), options)?.rollDeg, label).toBeCloseTo(5, 6)
      }
  })

  test("cùng một tư thế camera cho cùng góc ngẩng dù cầm đứng hay cầm ngang", () => {
    for (const e of [-25, -10, 0, 15, 30]) {
      const portrait = poseFromGravity(iosReading(e))
      const landscape = poseFromGravity(iosLandscape(e), IOS)
      expect(landscape?.elevationDeg, `${e}°`).toBeCloseTo(portrait?.elevationDeg ?? Number.NaN, 6)
    }
  })

  test("hai nền tảng ngược dấu số đo vẫn ra cùng kết quả khi cầm ngang", () => {
    for (const side of [1, -1] as const) {
      const a = poseFromGravity(iosLandscape(14, 3, side), IOS)
      const b = poseFromGravity(androidLandscape(14, 3, side), ANDROID)
      expect(a?.elevationDeg).toBeCloseTo(b?.elevationDeg ?? Number.NaN, 9)
      expect(a?.rollDeg).toBeCloseTo(b?.rollDeg ?? Number.NaN, 9)
    }
  })

  test("không biết quy ước dấu thì không đoán (cầm ngang có hai chiều hợp lệ nên không suy dấu được): null", () => {
    expect(poseFromGravity(iosLandscape(10), { orientation: "landscape" })).toBeNull()
    // Đoán sai quy ước sẽ đảo dấu góc ngẩng: kiểm tra rằng hai quy ước THẬT SỰ cho kết quả ngược nhau.
    const wrong = poseFromGravity(iosLandscape(10), ANDROID)
    expect(wrong?.elevationDeg).toBeCloseTo(-10, 6)
  })

  test("giao diện ngang mà máy không nằm ngang (cầm dọc, nằm phẳng): null", () => {
    expect(poseFromGravity(iosReading(0), IOS)).toBeNull() // cầm dọc
    expect(poseFromGravity({ x: 0, y: 0, z: -1 }, IOS)).toBeNull() // nằm phẳng
    expect(poseFromGravity({ x: 0, y: 0.1, z: -0.99 }, IOS)).toBeNull()
    expect(poseFromGravity({ x: 0, y: 0, z: 0 }, IOS)).toBeNull()
    expect(poseFromGravity({ x: Number.NaN, y: 0, z: 0 }, IOS)).toBeNull()
  })

  test("giao diện ĐỨNG mà máy nằm ngang thì không có góc máy (giao diện bị khóa dọc): vẫn null như trước", () => {
    expect(poseFromGravity(iosLandscape(0))).toBeNull()
    expect(poseFromGravity(iosLandscape(10), { orientation: "portrait", convention: "gravity" })).toBeNull()
    // Giao diện đứng thì `convention` không ảnh hưởng: dấu suy từ đỉnh máy, y hệt trước đây.
    expect(poseFromGravity(iosReading(10), { orientation: "portrait", convention: "reaction" })?.elevationDeg).toBeCloseTo(10, 6)
    expect(poseFromGravity(androidReading(10), { orientation: "portrait", convention: "gravity" })?.elevationDeg).toBeCloseTo(10, 6)
  })

  test("ngưỡng 'nằm ngang đủ': thành phần x chiếm dưới 30% thì null, từ 30% trở lên thì có góc", () => {
    const withX = (fraction: number) => {
      const y = Math.sqrt(1 - fraction * fraction)
      return { x: fraction, y, z: 0 }
    }
    expect(poseFromGravity(withX(0.29), IOS)).toBeNull()
    expect(poseFromGravity(withX(0.31), IOS)).not.toBeNull()
  })

  test("không phụ thuộc đơn vị (g hay m/s²)", () => {
    const g = iosLandscape(12, 3)
    const scaled = { x: g.x * 9.81, y: g.y * 9.81, z: g.z * 9.81 }
    expect(poseFromGravity(scaled, IOS)?.elevationDeg).toBeCloseTo(12, 6)
  })
})

describe("smoothGravity", () => {
  test("lần đầu nhận nguyên số đo, sau đó tiến dần về số đo mới", () => {
    const a = { x: 0, y: -1, z: 0 }
    expect(smoothGravity(null, a)).toEqual(a)
    const b = smoothGravity(a, { x: 1, y: -1, z: 0 }, 0.25)
    expect(b.x).toBeCloseTo(0.25, 9)
    expect(b.y).toBeCloseTo(-1, 9)
  })
})

describe("đường chân trời từ góc máy", () => {
  test("nhìn ngang thì chân trời ở giữa; ngẩng lên thì tụt xuống, chúi xuống thì lên cao; đối xứng", () => {
    expect(horizonYFromElevation(0)).toBeCloseTo(0.5, 9)
    expect(horizonYFromElevation(10)).toBeGreaterThan(0.5)
    expect(horizonYFromElevation(-10)).toBeLessThan(0.5)
    expect(horizonYFromElevation(10) + horizonYFromElevation(-10)).toBeCloseTo(1, 9)
  })

  test("góc nhìn hẹp hơn thì cùng một độ nghiêng làm chân trời dịch nhiều hơn", () => {
    const wide = horizonYFromElevation(10, 75) - 0.5
    const narrow = horizonYFromElevation(10, 55) - 0.5
    expect(narrow).toBeGreaterThan(wide)
  })
})

describe("khung đúng phối cảnh", () => {
  const full = SHOT_PRESETS.full

  test("chân luôn dưới chân trời đúng tỉ lệ camera/người, đầu trên chân trời phần còn lại (toàn thân)", () => {
    for (const horizonY of [0.3, 0.4, 0.5]) {
      const bands = perspectiveBands(full, horizonY)
      expect(bands.length).toBeGreaterThan(0)
      for (const { y, h } of bands) {
        expect(y + h - horizonY).toBeCloseTo(CAMERA_HEIGHT_RATIO * h, 9) // chân
        expect(horizonY - y).toBeCloseTo((1 - CAMERA_HEIGHT_RATIO) * h, 9) // đầu
        expect(y).toBeGreaterThanOrEqual(0.02 - 1e-9)
        expect(y + h).toBeLessThanOrEqual(0.98 + 1e-9)
      }
    }
  })

  test("xa → nhỏ và chân cao hơn; gần → lớn và chân thấp hơn", () => {
    const bands = perspectiveBands(full, 0.4)
    for (let i = 1; i < bands.length; i++) {
      const far = bands[i - 1]
      const near = bands[i]
      if (far === undefined || near === undefined) throw new Error("thiếu dải")
      expect(near.h).toBeGreaterThan(far.h)
      expect(near.y + near.h).toBeGreaterThan(far.y + far.h) // chân gần thấp hơn
      expect(near.y).toBeLessThan(far.y) // đầu gần cao hơn
    }
  })

  test("máy nhìn ngang thì người toàn thân chỉ cao tối đa ~57% khung; chúi xuống 10° thì lớn hơn được", () => {
    const level = Math.max(...perspectiveBands(full, horizonYFromElevation(0)).map((b) => b.h))
    const tilted = Math.max(...perspectiveBands(full, horizonYFromElevation(-10)).map((b) => b.h))
    expect(level).toBeGreaterThan(0.5)
    expect(level).toBeLessThan(0.6)
    expect(tilted).toBeGreaterThan(level)
  })

  test("máy ngẩng lên nhiều hoặc chúi xuống rất nhiều thì không còn chỗ vừa cả người", () => {
    expect(perspectiveBands(full, horizonYFromElevation(20))).toEqual([])
    expect(perspectiveBands(full, horizonYFromElevation(-40))).toEqual([])
  })

  test("headTopY khớp với định nghĩa", () => {
    expect(headTopY(0.5, 0.6)).toBeCloseTo(0.5 - (1 - CAMERA_HEIGHT_RATIO) * 0.6, 12)
  })
})

describe("analyzeFrame với kiểu chụp và đường chân trời", () => {
  test("toàn thân: khung đúng phối cảnh, nằm trong ảnh, đúng dáng người", () => {
    const horizonY = 0.42
    const frame = plainWall()
    const { best } = analyzeFrame(frame, { shot: "full", horizonY })
    const r = best.rect
    expect(r.y + r.h - horizonY).toBeCloseTo(CAMERA_HEIGHT_RATIO * r.h, 9)
    expect(r.y).toBeGreaterThanOrEqual(0)
    expect(r.y + r.h).toBeLessThanOrEqual(1)
    expect((r.w * frame.width) / (r.h * frame.height)).toBeCloseTo(SHOT_PRESETS.full.subjectAspect, 6)
  })

  test("đổi góc máy thì khung dời theo: chúi xuống (chân trời lên cao) thì đầu khung cũng cao lên", () => {
    const frame = plainWall()
    const level = analyzeFrame(frame, { shot: "full", horizonY: horizonYFromElevation(0) }).best.rect
    const down = analyzeFrame(frame, { shot: "full", horizonY: horizonYFromElevation(-10) }).best.rect
    expect(down.y).toBeLessThan(level.y)
  })

  test("nửa người và chân dung: dáng khung rộng hơn, khung chỉ phủ phần trên của cơ thể", () => {
    const frame = plainWall()
    const horizonY = 0.4
    for (const shot of ["half", "portrait"] as const) {
      const preset = SHOT_PRESETS[shot]
      const r = analyzeFrame(frame, { shot, horizonY }).best.rect
      expect((r.w * frame.width) / (r.h * frame.height)).toBeCloseTo(preset.subjectAspect, 6)
      // Đỉnh đầu theo phối cảnh của cả người H = h / fraction; đáy khung là phần cơ thể còn trong ảnh.
      expect(r.y).toBeCloseTo(headTopY(horizonY, r.h / preset.fraction), 9)
    }
    expect(SHOT_PRESETS.portrait.subjectAspect).toBeGreaterThan(SHOT_PRESETS.half.subjectAspect)
    expect(SHOT_PRESETS.half.subjectAspect).toBeGreaterThan(SHOT_PRESETS.full.subjectAspect)
  })

  test("vẫn né ô cửa sáng: phối cảnh chỉ khóa chiều dọc, chiều ngang vẫn do nền quyết định", () => {
    const { best } = analyzeFrame(windowOnLeft(), { shot: "full", horizonY: 0.4 })
    expect(best.rect.x + best.rect.w / 2).toBeGreaterThan(0.5)
  })

  test("góc máy không có chỗ nào vừa thì quay về khung tự do, không báo lỗi", () => {
    const { best } = analyzeFrame(plainWall(), { shot: "full", horizonY: 0.97 })
    expect(best.rect.y).toBeGreaterThanOrEqual(0)
    expect(best.rect.y + best.rect.h).toBeLessThanOrEqual(1)
  })

  test("không truyền kiểu chụp thì giữ đúng hành vi cũ (khung tự do, dải cao 0,62–0,78)", () => {
    const { best } = analyzeFrame(plainWall())
    expect(best.rect.h).toBeGreaterThanOrEqual(0.62 - 1e-9)
    expect(best.rect.h).toBeLessThanOrEqual(0.78 + 1e-9)
  })

  test("mọi kiểu chụp đều cho khung hợp lệ trên 8 góc máy khác nhau", () => {
    const frame = plainWall()
    for (const shot of SHOT_STYLES) {
      for (const elevation of [-25, -15, -10, -5, 0, 5, 8, 12]) {
        const { best } = analyzeFrame(frame, { shot, horizonY: horizonYFromElevation(elevation) })
        expect(best.rect.x).toBeGreaterThanOrEqual(0)
        expect(best.rect.x + best.rect.w).toBeLessThanOrEqual(1 + 1e-9)
        expect(best.rect.y).toBeGreaterThanOrEqual(0)
        expect(best.rect.y + best.rect.h).toBeLessThanOrEqual(1 + 1e-9)
      }
    }
  })
})

describe("gợi ý bố cục", () => {
  test("góc máy: xoay quá 4° → giữ máy thẳng; ngẩng quá 8° → hạ máy; chúi quá 30° → nâng máy; trong ngưỡng thì im", () => {
    expect(cameraHints(null)).toEqual([])
    expect(cameraHints({ elevationDeg: -10, rollDeg: 2 })).toEqual([])
    expect(cameraHints({ elevationDeg: 0, rollDeg: 6 })).toEqual([{ code: "camera-level" }])
    expect(cameraHints({ elevationDeg: 0, rollDeg: -6 })).toEqual([{ code: "camera-level" }])
    expect(cameraHints({ elevationDeg: 12, rollDeg: 0 })).toEqual([{ code: "camera-up" }])
    expect(cameraHints({ elevationDeg: -35, rollDeg: 0 })).toEqual([{ code: "camera-down" }])
    expect(cameraHints({ elevationDeg: 12, rollDeg: 9 })).toEqual([{ code: "camera-level" }, { code: "camera-up" }])
  })

  test("khung: sát mép trên / thừa chỗ trên đầu; nằm ở đường 1/3 hay giữa", () => {
    const rect = (x: number, y: number): Rect => ({ x, y, w: 0.3, h: 0.5 })
    expect(framingHints(rect(0.3, 0.01))).toContainEqual({ code: "headroom-low" })
    expect(framingHints(rect(0.3, 0.4))).toContainEqual({ code: "headroom-high" })
    expect(framingHints(rect(0.3, 0.1)).map((h) => h.code)).not.toContain("headroom-low")
    expect(framingHints(rect(1 / 3 - 0.15, 0.1))).toContainEqual({ code: "line-on", rule: "thirds", side: "left" })
    expect(framingHints(rect(2 / 3 - 0.15, 0.1))).toContainEqual({ code: "line-on", rule: "thirds", side: "right" })
    expect(framingHints(rect(0.35, 0.1))).toContainEqual({ code: "line-on", rule: "center", side: null })
    expect(framingHints(rect(0.05, 0.1))).toEqual([])
  })

  test("layoutTips: góc máy lên trước, tối đa 3 dòng, không trùng", () => {
    const suggestion: Suggestion = {
      rect: { x: 0.2, y: 0.4, w: 0.3, h: 0.5 },
      score: 1,
      confidence: 0.1, // thấp: thêm dòng "chưa thấy chỗ nền đẹp"
      horizon: null,
      hints: [{ code: "avoid-bright", side: "left" }, { code: "scene-dark" }],
      quality: { brightness: "dark", busy: false },
    }
    const lines = layoutTips({ suggestion, rect: suggestion.rect, pose: { elevationDeg: 15, rollDeg: 8 } })
    expect(lines.length).toBe(MAX_TIPS)
    expect(lines[0]).toContain("Giữ máy thẳng")
    expect(lines[1]).toContain("ngẩng lên")
    expect(new Set(lines).size).toBe(lines.length)
    // Không có cảm biến: lời khuyên cảnh đứng đầu.
    const noSensor = layoutTips({ suggestion, rect: suggestion.rect, pose: null })
    expect(noSensor[0]).toContain("Đứng lệch sang trái")
  })
})
