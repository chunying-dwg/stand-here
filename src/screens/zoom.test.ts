import { describe, expect, test } from "bun:test"
import {
  clampZoom,
  PINCH_SPAN_PX,
  PinchTracker,
  pinchedZoom,
  quantizeZoom,
  rulerTicks,
  zoomLabel,
} from "./zoom"

describe("clampZoom / quantizeZoom", () => {
  test("kẹp vào 0..1; giá trị không phải số hữu hạn về 0", () => {
    expect(clampZoom(-0.3)).toBe(0)
    expect(clampZoom(1.7)).toBe(1)
    expect(clampZoom(0.4)).toBe(0.4)
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) expect(clampZoom(bad)).toBe(0)
  })

  test("làm tròn về bước 0,01 và không vượt khỏi dải", () => {
    expect(quantizeZoom(0.3349)).toBeCloseTo(0.33, 10)
    expect(quantizeZoom(0.3351)).toBeCloseTo(0.34, 10)
    expect(quantizeZoom(5)).toBe(1)
    expect(quantizeZoom(-5)).toBe(0)
  })
})

describe("rulerTicks", () => {
  const ticks = rulerTicks()

  test("101 vạch, từ 0 tới 100, mỗi vạch cách đúng 1", () => {
    expect(ticks).toHaveLength(101)
    expect(ticks[0]?.percent).toBe(0)
    expect(ticks[100]?.percent).toBe(100)
    ticks.forEach((tick, index) => expect(tick.percent).toBe(index))
  })

  test("vạch dài ở mỗi 10% (11 vạch), vạch vừa ở mỗi 5% còn lại (10 vạch), còn lại là vạch ngắn (80 vạch)", () => {
    const count = (kind: string) => ticks.filter((tick) => tick.kind === kind).length
    expect(count("major")).toBe(11)
    expect(count("mid")).toBe(10)
    expect(count("minor")).toBe(80)
    for (const percent of [0, 10, 50, 100]) expect(ticks[percent]?.kind).toBe("major")
    for (const percent of [5, 15, 55, 95]) expect(ticks[percent]?.kind).toBe("mid")
    for (const percent of [1, 4, 6, 9, 49, 51]) expect(ticks[percent]?.kind).toBe("minor")
  })
})

describe("pinchedZoom", () => {
  test("dang rộng thêm cả dải thì zoom tăng đúng bấy nhiêu; chụm lại thì giảm", () => {
    expect(pinchedZoom(0.2, 100, 100 + PINCH_SPAN_PX / 2)).toBeCloseTo(0.7, 10)
    expect(pinchedZoom(0.6, 300, 300 - PINCH_SPAN_PX / 4)).toBeCloseTo(0.35, 10)
  })

  test("không đổi khi khoảng cách không đổi", () => {
    expect(pinchedZoom(0.42, 150, 150)).toBeCloseTo(0.42, 10)
  })

  test("zoom đang 0 vẫn tăng được (cộng, không nhân), và luôn kẹp trong 0..1", () => {
    expect(pinchedZoom(0, 100, 200)).toBeGreaterThan(0.3)
    expect(pinchedZoom(0.9, 100, 900)).toBe(1)
    expect(pinchedZoom(0.1, 500, 50)).toBe(0)
  })
})

describe("zoomLabel", () => {
  test("hiện phần trăm làm tròn", () => {
    expect(zoomLabel(0)).toBe("0%")
    expect(zoomLabel(0.345)).toBe("35%")
    expect(zoomLabel(1)).toBe("100%")
    expect(zoomLabel(7)).toBe("100%")
  })
})

describe("PinchTracker", () => {
  const two = (distance: number) => [
    { pageX: 100, pageY: 300 },
    { pageX: 100 + distance, pageY: 300 },
  ]

  test("một ngón hoặc không ngón: không phải chụm, trả null", () => {
    const tracker = new PinchTracker()
    expect(tracker.update([], 0.3)).toBeNull()
    expect(tracker.update([{ pageX: 1, pageY: 1 }], 0.3)).toBeNull()
    expect(tracker.active).toBe(false)
  })

  test("lần đầu có hai ngón: giữ nguyên zoom hiện tại (chưa đổi gì); sau đó theo khoảng dang", () => {
    const tracker = new PinchTracker()
    expect(tracker.update(two(100), 0.3)).toBeCloseTo(0.3, 10)
    expect(tracker.active).toBe(true)
    expect(tracker.update(two(100 + PINCH_SPAN_PX / 4), 0.3)).toBeCloseTo(0.55, 10)
    expect(tracker.update(two(100 - 20), 0.55)).toBeCloseTo(0.3 - 0.0625, 2)
  })

  test("zoom bắt đầu lấy lúc hai ngón đặt xuống, không phải giá trị cập nhật sau đó", () => {
    const tracker = new PinchTracker()
    tracker.update(two(100), 0.2)
    // Bên ngoài đã cập nhật zoom lên 0.6 theo kết quả trước đó: cử chỉ vẫn tính từ 0.2, không cộng dồn hai lần.
    expect(tracker.update(two(100 + PINCH_SPAN_PX / 2), 0.6)).toBeCloseTo(0.7, 10)
  })

  test("nhấc bớt ngón thì kết thúc; chụm lần sau tính lại từ zoom lúc đó", () => {
    const tracker = new PinchTracker()
    tracker.update(two(100), 0.2)
    tracker.update(two(300), 0.2)
    expect(tracker.update([{ pageX: 0, pageY: 0 }], 0.8)).toBeNull()
    expect(tracker.active).toBe(false)
    expect(tracker.update(two(50), 0.8)).toBeCloseTo(0.8, 10)
    expect(tracker.update(two(50 + PINCH_SPAN_PX / 10), 0.8)).toBeCloseTo(0.9, 10)
  })

  test("reset bỏ cử chỉ đang giữ", () => {
    const tracker = new PinchTracker()
    tracker.update(two(100), 0.5)
    tracker.reset()
    expect(tracker.active).toBe(false)
  })

  test("từ ba ngón trở lên chỉ lấy hai ngón đầu", () => {
    const tracker = new PinchTracker()
    const three = [...two(100), { pageX: 900, pageY: 900 }]
    expect(tracker.update(three, 0.4)).toBeCloseTo(0.4, 10)
    expect(tracker.update([...two(100 + PINCH_SPAN_PX / 4), { pageX: 0, pageY: 0 }], 0.4)).toBeCloseTo(0.65, 10)
  })
})
