import { describe, expect, test } from "bun:test"
import {
  labelShown,
  offsetFromPointerPx,
  RULER_LABEL_EDGE_PX,
  RULER_LABEL_GAP_PX,
  RULER_MAX_HEIGHT,
  RULER_MIN_HEIGHT,
  RULER_PX_PER_PERCENT,
  rulerContentOffsetPx,
  rulerDragZoom,
  rulerHeight,
} from "./ruler-geometry"

describe("vị trí vạch so với con trỏ", () => {
  test("vạch ứng với mức zoom đang chọn nằm ĐÚNG con trỏ ở mọi mức (độ lệch 0)", () => {
    for (const percent of [0, 1, 37, 50, 99, 100]) {
      expect(offsetFromPointerPx(percent, percent / 100)).toBeCloseTo(0, 9)
    }
  })

  test("mức cao hơn nằm phía TRÊN con trỏ (độ lệch âm), mức thấp hơn nằm phía dưới", () => {
    expect(offsetFromPointerPx(60, 0.5)).toBeCloseTo(-10 * RULER_PX_PER_PERCENT, 9)
    expect(offsetFromPointerPx(40, 0.5)).toBeCloseTo(10 * RULER_PX_PER_PERCENT, 9)
    expect(offsetFromPointerPx(100, 0)).toBeLessThan(0)
  })

  test("zoom ngoài dải bị kẹp, không phải số thì coi như 0", () => {
    expect(offsetFromPointerPx(50, 9)).toBeCloseTo(offsetFromPointerPx(50, 1), 9)
    expect(offsetFromPointerPx(50, -3)).toBeCloseTo(offsetFromPointerPx(50, 0), 9)
    expect(offsetFromPointerPx(50, Number.NaN)).toBeCloseTo(offsetFromPointerPx(50, 0), 9)
  })

  test("khối vạch chia tịnh tiến xuống đúng zoom × 300 điểm: 0 ở zoom 0, 300 ở zoom 100%", () => {
    expect(rulerContentOffsetPx(0)).toBe(0)
    expect(rulerContentOffsetPx(1)).toBeCloseTo(100 * RULER_PX_PER_PERCENT, 9)
    expect(rulerContentOffsetPx(0.5)).toBeCloseTo(150, 9)
    expect(rulerContentOffsetPx(4)).toBeCloseTo(300, 9) // kẹp
  })

  test("khối tịnh tiến + vị trí vạch lúc zoom 0 = độ lệch thật (hai cách tính khớp nhau ở mọi vạch và mức)", () => {
    for (const zoom of [0, 0.13, 0.5, 1]) {
      for (const percent of [0, 5, 50, 100]) {
        expect(rulerContentOffsetPx(zoom) + offsetFromPointerPx(percent, 0)).toBeCloseTo(
          offsetFromPointerPx(percent, zoom),
          9
        )
      }
    }
  })
})

describe("chiều cao dải", () => {
  test("lấy đúng khoảng trống khi nằm trong giới hạn, làm tròn xuống", () => {
    expect(rulerHeight(200)).toBe(200)
    expect(rulerHeight(250.9)).toBe(250)
  })

  test("kẹp vào [thấp nhất, cao nhất]", () => {
    expect(rulerHeight(10)).toBe(RULER_MIN_HEIGHT)
    expect(rulerHeight(5000)).toBe(RULER_MAX_HEIGHT)
    expect(rulerHeight(RULER_MIN_HEIGHT)).toBe(RULER_MIN_HEIGHT)
    expect(rulerHeight(RULER_MAX_HEIGHT)).toBe(RULER_MAX_HEIGHT)
  })

  test("số không hợp lệ (chưa đo, NaN, vô cực, âm) thì lấy mức thấp nhất", () => {
    expect(rulerHeight(Number.NaN)).toBe(RULER_MIN_HEIGHT)
    expect(rulerHeight(Number.POSITIVE_INFINITY)).toBe(RULER_MIN_HEIGHT)
    expect(rulerHeight(-50)).toBe(RULER_MIN_HEIGHT)
    expect(rulerHeight(0)).toBe(RULER_MIN_HEIGHT)
  })
})

describe("nhãn số", () => {
  const HEIGHT = 300
  const GAP_PERCENT = RULER_LABEL_GAP_PX / RULER_PX_PER_PERCENT

  test("ẩn khi sát con trỏ (chỗ của số % đang chọn), hiện từ đúng ngưỡng trở ra", () => {
    expect(labelShown(50, 0.5, HEIGHT)).toBe(false)
    expect(labelShown(50 + GAP_PERCENT - 0.5, 0.5, HEIGHT)).toBe(false)
    expect(labelShown(50 + GAP_PERCENT, 0.5, HEIGHT)).toBe(true) // đúng ngưỡng: hiện
    expect(labelShown(50 - GAP_PERCENT, 0.5, HEIGHT)).toBe(true)
  })

  test("ẩn khi sát hai đầu dải, hiện đúng ở ngưỡng", () => {
    const limitPercent = (HEIGHT / 2 - RULER_LABEL_EDGE_PX) / RULER_PX_PER_PERCENT // 46
    expect(labelShown(limitPercent, 0, HEIGHT)).toBe(true) // phía trên, đúng ngưỡng
    expect(labelShown(limitPercent + 1, 0, HEIGHT)).toBe(false)
    expect(labelShown(100, 0, HEIGHT)).toBe(false)
    expect(labelShown(100, 1, HEIGHT)).toBe(false) // ngay con trỏ
    expect(labelShown(0, 1, HEIGHT)).toBe(false) // ở dưới, cách 300 điểm: ra ngoài dải
  })

  test("dải thấp hơn thì cửa sổ hiện nhãn hẹp lại", () => {
    expect(labelShown(30, 0, 300)).toBe(true) // cách 90 ≤ 138
    expect(labelShown(30, 0, 160)).toBe(false) // cách 90 > 68
  })
})

describe("kéo để đổi zoom", () => {
  test("kéo XUỐNG thì zoom tăng, kéo LÊN thì giảm", () => {
    expect(rulerDragZoom(0.5, 30)).toBeGreaterThan(0.5)
    expect(rulerDragZoom(0.5, -30)).toBeLessThan(0.5)
  })

  test("kéo đủ 300 điểm là cả dải 100%; kéo 150 điểm là +50%", () => {
    expect(rulerDragZoom(0, 300)).toBeCloseTo(1, 9)
    expect(rulerDragZoom(0, 150)).toBeCloseTo(0.5, 9)
    expect(rulerDragZoom(0.2, 30)).toBeCloseTo(0.3, 9)
  })

  test("không kéo (dy = 0) thì giữ nguyên, kể cả khi mức bắt đầu nằm giữa hai bước", () => {
    expect(rulerDragZoom(0.37, 0)).toBeCloseTo(0.37, 9)
  })

  test("làm tròn về bước 1%: kéo 1 điểm (chưa tới nửa bước) chưa đổi zoom, kéo 2 điểm thì lên 1%", () => {
    expect(rulerDragZoom(0, 1)).toBe(0)
    expect(rulerDragZoom(0, 2)).toBeCloseTo(0.01, 12)
  })

  test("kẹp trong 0..1 dù kéo rất xa", () => {
    expect(rulerDragZoom(0.9, 5000)).toBe(1)
    expect(rulerDragZoom(0.1, -5000)).toBe(0)
  })

  test("mức bắt đầu và dy không hợp lệ không làm hỏng giá trị", () => {
    expect(rulerDragZoom(Number.NaN, 30)).toBeCloseTo(0.1, 9)
    expect(rulerDragZoom(0.5, Number.NaN)).toBe(0) // NaN → clampZoom → 0
  })

  test("cộng theo quãng kéo, không phụ thuộc chỗ chạm: cùng dy cho cùng độ tăng ở mọi mức bắt đầu", () => {
    expect(rulerDragZoom(0.1, 60) - 0.1).toBeCloseTo(rulerDragZoom(0.6, 60) - 0.6, 9)
  })
})
