import { describe, expect, test } from "bun:test"
import { DEFAULT_VFOV_DEG } from "../engine"
import {
  CAMERA_ASPECT,
  CAMERA_ASPECT_LANDSCAPE,
  cameraAspectFor,
  orientationOf,
  previewLayout,
  RATIO_CHOICES,
  type RatioChoice,
  ratioIconSize,
  ratioLabelVi,
  ratioShortVi,
  visibleVfovDeg,
} from "./preview-layout"

/** Màn hình ĐỨNG (cao ≥ rộng) và màn hình bàn làm việc rộng 1280×720 (cũng "đứng" theo công thức cũ: được dựng lại y như trước). */
const SCREENS = [
  { name: "điện thoại cao 390×844", w: 390, h: 844 },
  { name: "điện thoại nhỏ 360×640", w: 360, h: 640 },
  { name: "đúng 3:4 (768×1024)", w: 768, h: 1024 },
  { name: "vuông 500×500", w: 500, h: 500 },
] as const

/** Màn hình NGANG (rộng > cao). */
const LANDSCAPE_SCREENS = [
  { name: "điện thoại ngang 844×390", w: 844, h: 390 },
  { name: "điện thoại ngang nhỏ 640×360", w: 640, h: 360 },
  { name: "máy tính 1280×720", w: 1280, h: 720 },
  { name: "đúng 4:3 (1024×768)", w: 1024, h: 768 },
  { name: "ngang nhưng hẹp hơn 4:3 (1000×800)", w: 1000, h: 800 },
] as const

const ALL_SCREENS = [...SCREENS, ...LANDSCAPE_SCREENS]

const FIXED = ["3x4", "9x16", "1x1"] as const

/** Tỉ lệ cố định ở từng hướng: màn hình ngang thì 3:4 → 4:3 và 9:16 → 16:9, vuông giữ nguyên. */
const EXPECTED_ASPECT = {
  portrait: { "3x4": 0.75, "9x16": 0.5625, "1x1": 1 },
  landscape: { "3x4": 4 / 3, "9x16": 16 / 9, "1x1": 1 },
} as const

describe("hướng màn hình", () => {
  test("rộng hơn cao là ngang, còn lại (kể cả vuông) là đứng", () => {
    expect(orientationOf(844, 390)).toBe("landscape")
    expect(orientationOf(390, 844)).toBe("portrait")
    expect(orientationOf(500, 500)).toBe("portrait")
    expect(orientationOf(500.5, 500)).toBe("landscape")
  })

  test("camera 3:4 khi đứng, 4:3 khi ngang", () => {
    expect(cameraAspectFor("portrait")).toBe(CAMERA_ASPECT)
    expect(cameraAspectFor("landscape")).toBe(CAMERA_ASPECT_LANDSCAPE)
    expect(CAMERA_ASPECT * CAMERA_ASPECT_LANDSCAPE).toBeCloseTo(1, 12)
  })

  test("bố cục báo đúng hướng", () => {
    expect(previewLayout(390, 844, "full").orientation).toBe("portrait")
    expect(previewLayout(844, 390, "full").orientation).toBe("landscape")
  })
})

describe("previewLayout — màn hình đứng", () => {
  test("toàn màn hình: y hệt công thức cũ (vùng = phần camera 3:4 nằm trong màn hình, cao bằng màn hình)", () => {
    for (const { name, w, h } of SCREENS) {
      const l = previewLayout(w, h, "full")
      const cameraWidth = h * CAMERA_ASPECT
      expect(l.region.width, name).toBeCloseTo(Math.min(w, cameraWidth), 9)
      expect(l.region.left, name).toBeCloseTo(Math.max(0, (w - cameraWidth) / 2), 9)
      expect(l.region.top, name).toBe(0)
      expect(l.region.height, name).toBe(h)
      expect(l.aspect, name).toBeCloseTo(Math.min(w / h, CAMERA_ASPECT), 9)
      expect(l.photoAspect, name).toBeNull()
    }
  })

  test("ví dụ cụ thể trên điện thoại 390×844", () => {
    const square = previewLayout(390, 844, "1x1")
    expect(square.region).toEqual({ left: 0, top: 227, width: 390, height: 390 })
    // Vuông rộng hơn 3:4 nên ảnh camera vừa chiều rộng và thừa trên dưới: cao 520, cắt 65 mỗi phía.
    expect(square.camera.width).toBe(390)
    expect(square.camera.height).toBeCloseTo(520, 9)
    expect(square.camera.top).toBeCloseTo(-65, 9)
    const tall = previewLayout(390, 844, "9x16")
    expect(tall.region.width).toBe(390)
    expect(tall.region.height).toBeCloseTo(693.333333, 5)
    expect(tall.region.top).toBeCloseTo(75.333333, 5)
    const threeFour = previewLayout(390, 844, "3x4")
    expect(threeFour.region.height).toBeCloseTo(520, 9)
    expect(threeFour.camera.left).toBeCloseTo(0, 9)
    expect(threeFour.camera.top).toBeCloseTo(0, 9) // 3:4 trùng tỉ lệ camera: không cắt
  })

  test("chỉ các tỉ lệ cố định mới cắt ảnh lưu; toàn màn hình thì để nguyên", () => {
    expect(previewLayout(390, 844, "full").photoAspect).toBeNull()
    expect(previewLayout(390, 844, "3x4").photoAspect).toBe(0.75)
    expect(previewLayout(390, 844, "9x16").photoAspect).toBe(0.5625)
    expect(previewLayout(390, 844, "1x1").photoAspect).toBe(1)
  })
})

describe("previewLayout — màn hình ngang", () => {
  test("điện thoại ngang 844×390, toàn màn hình: vùng PHỦ CẢ màn hình (không còn dải đứng giữa hai mảng đen), camera 4:3 rộng bằng màn hình", () => {
    const l = previewLayout(844, 390, "full")
    // Lỗi cũ: vùng 292,5 × 390 (đứng 3:4) ở giữa màn hình, khung gợi ý cũng chỉ nằm trong dải đứng đó.
    expect(l.region).toEqual({ left: 0, top: 0, width: 844, height: 390 })
    expect(l.aspect).toBeCloseTo(844 / 390, 9)
    expect(l.aspect).toBeGreaterThan(1)
    expect(l.camera.width).toBeCloseTo(844, 9)
    expect(l.camera.height).toBeCloseTo(633, 9) // 844 ÷ (4/3)
    expect(l.camera.top).toBeCloseTo(-121.5, 9) // cắt đều trên dưới
    expect(l.photoAspect).toBeNull()
  })

  test("toàn màn hình: camera rộng bằng màn hình, vùng cao bằng min(màn hình, camera) và đặt giữa", () => {
    for (const { name, w, h } of LANDSCAPE_SCREENS) {
      const l = previewLayout(w, h, "full")
      const cameraHeight = w / CAMERA_ASPECT_LANDSCAPE
      expect(l.region.left, name).toBe(0)
      expect(l.region.width, name).toBe(w)
      expect(l.region.height, name).toBeCloseTo(Math.min(h, cameraHeight), 9)
      expect(l.region.top + l.region.height / 2, name).toBeCloseTo(h / 2, 9)
      expect(l.region.width, name).toBeGreaterThan(l.region.height)
    }
  })

  test("tỉ lệ cố định LẬT khi màn hình ngang: 3:4 → 4:3, 9:16 → 16:9, 1:1 giữ nguyên; ảnh lưu cắt theo tỉ lệ đã lật", () => {
    for (const { name, w, h } of LANDSCAPE_SCREENS)
      for (const ratio of FIXED) {
        const { region, aspect, photoAspect } = previewLayout(w, h, ratio)
        expect(aspect, `${name} / ${ratio}`).toBeCloseTo(EXPECTED_ASPECT.landscape[ratio], 12)
        expect(photoAspect, `${name} / ${ratio}`).toBeCloseTo(EXPECTED_ASPECT.landscape[ratio], 12)
        expect(region.width / region.height, `${name} / ${ratio}`).toBeCloseTo(EXPECTED_ASPECT.landscape[ratio], 9)
      }
  })

  test("ví dụ cụ thể trên điện thoại ngang 844×390", () => {
    const wide = previewLayout(844, 390, "9x16")
    // 16:9 cao bằng màn hình trước: 390 × 16/9 = 693,3 < 844, nên vùng hẹp hơn màn hình, đặt giữa.
    expect(wide.region.height).toBe(390)
    expect(wide.region.width).toBeCloseTo(693.333333, 5)
    expect(wide.region.left).toBeCloseTo(75.333333, 5)
    const four = previewLayout(844, 390, "3x4")
    expect(four.region.height).toBe(390)
    expect(four.region.width).toBeCloseTo(520, 9)
    expect(four.camera.left).toBeCloseTo(0, 9) // 4:3 trùng tỉ lệ camera ngang: không cắt
    expect(four.camera.top).toBeCloseTo(0, 9)
    const square = previewLayout(844, 390, "1x1")
    expect(square.region).toEqual({ left: 227, top: 0, width: 390, height: 390 })
  })

  test("màn hình ngang thì vùng ảnh không bao giờ là dải đứng (rộng ≥ cao) ở bất kỳ lựa chọn tỉ lệ nào", () => {
    for (const ratio of RATIO_CHOICES) {
      const l = previewLayout(844, 390, ratio)
      expect(l.region.width, ratio).toBeGreaterThanOrEqual(l.region.height - 1e-9)
    }
  })
})

describe("previewLayout — mọi hướng", () => {
  test("vùng nằm trọn trong màn hình và có đúng tỉ lệ đã chọn (đã lật theo hướng), ở mọi màn hình", () => {
    for (const { name, w, h } of ALL_SCREENS)
      for (const ratio of FIXED) {
        const { region, aspect, orientation } = previewLayout(w, h, ratio)
        const label = `${name} / ${ratio}`
        expect(region.left, label).toBeGreaterThanOrEqual(-1e-9)
        expect(region.top, label).toBeGreaterThanOrEqual(-1e-9)
        expect(region.left + region.width, label).toBeLessThanOrEqual(w + 1e-9)
        expect(region.top + region.height, label).toBeLessThanOrEqual(h + 1e-9)
        expect(region.width / region.height, label).toBeCloseTo(EXPECTED_ASPECT[orientation][ratio], 9)
        expect(aspect, label).toBeCloseTo(EXPECTED_ASPECT[orientation][ratio], 12)
      }
  })

  test("toàn màn hình: vùng nằm trọn trong màn hình ở mọi màn hình", () => {
    for (const { name, w, h } of ALL_SCREENS) {
      const { region } = previewLayout(w, h, "full")
      expect(region.left, name).toBeGreaterThanOrEqual(-1e-9)
      expect(region.top, name).toBeGreaterThanOrEqual(-1e-9)
      expect(region.left + region.width, name).toBeLessThanOrEqual(w + 1e-9)
      expect(region.top + region.height, name).toBeLessThanOrEqual(h + 1e-9)
    }
  })

  test("vùng to nhất có thể: chạm hai mép trái-phải hoặc hai mép trên-dưới, và đặt giữa", () => {
    for (const { name, w, h } of ALL_SCREENS)
      for (const ratio of FIXED) {
        const { region } = previewLayout(w, h, ratio)
        const touchesWidth = Math.abs(region.width - w) < 1e-9
        const touchesHeight = Math.abs(region.height - h) < 1e-9
        expect(touchesWidth || touchesHeight, `${name} / ${ratio}`).toBe(true)
        expect(region.left + region.width / 2, `${name} / ${ratio}`).toBeCloseTo(w / 2, 9)
        expect(region.top + region.height / 2, `${name} / ${ratio}`).toBeCloseTo(h / 2, 9)
      }
  })

  test("ảnh camera đúng tỉ lệ của hướng (3:4 đứng, 4:3 ngang) và phủ kín vùng (không để lộ khoảng trống), ở mọi tỉ lệ và màn hình", () => {
    for (const { name, w, h } of ALL_SCREENS)
      for (const ratio of RATIO_CHOICES) {
        const { region, camera, orientation } = previewLayout(w, h, ratio)
        const label = `${name} / ${ratio}`
        expect(camera.width / camera.height, label).toBeCloseTo(cameraAspectFor(orientation), 9)
        expect(camera.left, label).toBeLessThanOrEqual(1e-9)
        expect(camera.top, label).toBeLessThanOrEqual(1e-9)
        expect(camera.left + camera.width, label).toBeGreaterThanOrEqual(region.width - 1e-9)
        expect(camera.top + camera.height, label).toBeGreaterThanOrEqual(region.height - 1e-9)
        // Cắt đều hai phía: camera nằm giữa vùng.
        expect(camera.left + camera.width / 2, label).toBeCloseTo(region.width / 2, 9)
        expect(camera.top + camera.height / 2, label).toBeCloseTo(region.height / 2, 9)
      }
  })

  test("kích thước không dương thì báo lỗi", () => {
    expect(() => previewLayout(0, 844, "full")).toThrow()
    expect(() => previewLayout(390, -1, "1x1")).toThrow()
    expect(() => previewLayout(Number.NaN, 844, "1x1")).toThrow()
  })
})

describe("visibleVfovDeg (góc nhìn dọc của phần đang hiện)", () => {
  test("điện thoại đứng, vùng cao bằng ảnh camera (toàn màn hình, 3:4, 9:16): đúng góc gốc 65°, như trước khi có phép tính này", () => {
    for (const ratio of ["full", "3x4", "9x16"] as const)
      expect(previewLayout(390, 844, ratio).vfovDeg, ratio).toBeCloseTo(DEFAULT_VFOV_DEG, 9)
  })

  test("vùng bị cắt bớt theo chiều dọc thì góc nhìn dọc hẹp lại: 1:1 đứng chỉ còn 3/4 chiều cao camera", () => {
    const square = previewLayout(390, 844, "1x1")
    const expected = (2 * Math.atan(Math.tan((DEFAULT_VFOV_DEG * Math.PI) / 360) * 0.75) * 180) / Math.PI
    expect(square.vfovDeg).toBeCloseTo(expected, 9)
    expect(square.vfovDeg).toBeLessThan(DEFAULT_VFOV_DEG)
  })

  test("điện thoại ngang 844×390, toàn màn hình: cạnh dài của camera (844) ứng với 65°, vùng cao 390 nên chỉ còn ~32,8° theo chiều dọc", () => {
    const l = previewLayout(844, 390, "full")
    const expected = (2 * Math.atan((Math.tan((DEFAULT_VFOV_DEG * Math.PI) / 360) * 390) / 844) * 180) / Math.PI
    expect(l.vfovDeg).toBeCloseTo(expected, 9)
    expect(l.vfovDeg).toBeGreaterThan(32.5)
    expect(l.vfovDeg).toBeLessThan(33.2)
  })

  test("ngang, 4:3 (không cắt): camera cao 390 trong khi cạnh dài là 520 nên ~51,1° (cạnh ngắn của camera)", () => {
    const l = previewLayout(844, 390, "3x4")
    expect(l.vfovDeg).toBeGreaterThan(50.5)
    expect(l.vfovDeg).toBeLessThan(51.6)
  })

  test("trực tiếp từ hai hộp: vùng cao bằng cạnh dài của camera thì đúng 65°", () => {
    const camera = { left: 0, top: 0, width: 300, height: 400 }
    expect(visibleVfovDeg(camera, { left: 0, top: 0, width: 300, height: 400 })).toBeCloseTo(DEFAULT_VFOV_DEG, 9)
    expect(visibleVfovDeg(camera, { left: 0, top: 0, width: 300, height: 200 })).toBeLessThan(DEFAULT_VFOV_DEG)
    // Camera nằm ngang: cạnh dài là chiều rộng.
    const wide = { left: 0, top: 0, width: 400, height: 300 }
    expect(visibleVfovDeg(wide, { left: 0, top: 0, width: 400, height: 400 })).toBeCloseTo(DEFAULT_VFOV_DEG, 9)
  })
})

describe("nhãn tỉ lệ", () => {
  test("màn hình đứng: 3:4, 9:16; màn hình ngang: lật thành 4:3, 16:9; vuông và toàn màn hình giữ nguyên", () => {
    expect(ratioLabelVi("3x4")).toBe("3:4")
    expect(ratioLabelVi("9x16", "portrait")).toBe("9:16")
    expect(ratioLabelVi("3x4", "landscape")).toBe("4:3")
    expect(ratioLabelVi("9x16", "landscape")).toBe("16:9")
    expect(ratioLabelVi("1x1", "landscape")).toBe(ratioLabelVi("1x1", "portrait"))
    expect(ratioLabelVi("full", "landscape")).toBe(ratioLabelVi("full", "portrait"))
    expect(ratioShortVi("3x4")).toBe("3:4")
    expect(ratioShortVi("3x4", "landscape")).toBe("4:3")
    expect(ratioShortVi("9x16", "landscape")).toBe("16:9")
    expect(ratioShortVi("full")).toBe("Đầy")
  })

  test("nhãn của lựa chọn cố định luôn khớp với tỉ lệ của vùng được dựng (ghi 4:3 thì vùng 4:3)", () => {
    for (const orientation of ["portrait", "landscape"] as const)
      for (const ratio of FIXED) {
        const [a, b] = ratioShortVi(ratio, orientation).split(":").map(Number) as [number, number]
        expect(EXPECTED_ASPECT[orientation][ratio], `${orientation} / ${ratio}`).toBeCloseTo(a / b, 9)
      }
  })
})

describe("ratioIconSize", () => {
  test("cạnh dài đúng như yêu cầu, cạnh kia theo tỉ lệ", () => {
    const square = ratioIconSize("1x1", 16)
    expect(square.width).toBeCloseTo(16, 9)
    expect(square.height).toBeCloseTo(16, 9)
    const threeFour = ratioIconSize("3x4", 16)
    expect(threeFour.width).toBeCloseTo(12, 9)
    expect(threeFour.height).toBeCloseTo(16, 9)
    const tall = ratioIconSize("9x16", 16)
    expect(tall.width).toBeCloseTo(9, 9)
    expect(tall.height).toBeCloseTo(16, 9)
  })

  test("mỗi lựa chọn một hình khác nhau; toàn màn hình hẹp hơn 9:16", () => {
    const shapes = RATIO_CHOICES.map((r) => ratioIconSize(r, 16).width.toFixed(3))
    expect(new Set(shapes).size).toBe(RATIO_CHOICES.length)
    expect(ratioIconSize("full", 16).width).toBeLessThan(ratioIconSize("9x16", 16).width)
  })

  test("màn hình ngang: hình lật nằm ngang (rộng = cạnh dài), vẫn khác nhau giữa các lựa chọn", () => {
    const four = ratioIconSize("3x4", 16, "landscape")
    expect(four.width).toBeCloseTo(16, 9)
    expect(four.height).toBeCloseTo(12, 9)
    const wide = ratioIconSize("9x16", 16, "landscape")
    expect(wide.width).toBeCloseTo(16, 9)
    expect(wide.height).toBeCloseTo(9, 9)
    const square = ratioIconSize("1x1", 16, "landscape")
    expect(square.width).toBeCloseTo(16, 9)
    expect(square.height).toBeCloseTo(16, 9)
    const shapes = RATIO_CHOICES.map((r) => ratioIconSize(r, 16, "landscape").height.toFixed(3))
    expect(new Set(shapes).size).toBe(RATIO_CHOICES.length)
    // Điện thoại nằm: "Toàn màn hình" vẫn hẹp (thấp) hơn 16:9.
    expect(ratioIconSize("full", 16, "landscape").height).toBeLessThan(ratioIconSize("9x16", 16, "landscape").height)
  })
})
