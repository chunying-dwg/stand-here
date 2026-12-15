import { describe, expect, test } from "bun:test"
import type { Rect } from "../engine"
import {
  EDGE_MARGIN,
  FIT_ENTER,
  FIT_LEAVE,
  holdsFrame,
  nextPersonFit,
  overflowOf,
  touchesEdge,
} from "./person-fit"

const FRAME: Rect = { x: 0.2, y: 0.1, w: 0.5, h: 0.8 }
const INSIDE: Rect = { x: 0.3, y: 0.2, w: 0.2, h: 0.6 }

/** Người = INSIDE nhưng lòi ra khỏi khung `amount` (theo kích thước người ở chiều đó) về một phía. */
function stickingOut(side: "left" | "right" | "top" | "bottom", amount: number): Rect {
  const w = 0.2
  const h = 0.6
  switch (side) {
    case "left":
      return { x: FRAME.x - amount * w, y: 0.2, w, h }
    case "right":
      return { x: FRAME.x + FRAME.w - w + amount * w, y: 0.2, w, h }
    case "top":
      return { x: 0.3, y: FRAME.y - amount * h, w, h }
    case "bottom":
      return { x: 0.3, y: FRAME.y + FRAME.h - h + amount * h, w, h }
  }
}

describe("overflowOf", () => {
  test("người nằm trọn trong khung: 0, kể cả khi khung chỉ vừa khít", () => {
    expect(overflowOf(INSIDE, FRAME)).toBe(0)
    expect(overflowOf(FRAME, FRAME)).toBe(0)
  })

  test("mỗi phía tính đúng, theo kích thước của người ở chiều đó (không phải của khung)", () => {
    for (const side of ["left", "right", "top", "bottom"] as const) {
      expect(overflowOf(stickingOut(side, 0.25), FRAME)).toBeCloseTo(0.25, 9)
    }
  })

  test("lấy phía lòi ra nhiều nhất", () => {
    const person: Rect = { x: FRAME.x - 0.02, y: FRAME.y - 0.3 * 0.6, w: 0.2, h: 0.6 }
    expect(overflowOf(person, FRAME)).toBeCloseTo(0.3, 9)
  })

  test("cùng một phần lòi ra: người nhỏ thì tỉ lệ lớn, người lớn thì nhỏ", () => {
    const small: Rect = { x: FRAME.x - 0.02, y: 0.3, w: 0.1, h: 0.3 }
    const big: Rect = { x: FRAME.x - 0.02, y: 0.3, w: 0.4, h: 0.3 }
    expect(overflowOf(small, FRAME)).toBeCloseTo(0.2, 9)
    expect(overflowOf(big, FRAME)).toBeCloseTo(0.05, 9)
  })

  test("người ở hẳn ngoài khung: lòi ra ≥ 1", () => {
    expect(overflowOf({ x: 0.75, y: 0.2, w: 0.2, h: 0.6 }, FRAME)).toBeGreaterThanOrEqual(1)
  })
})

describe("touchesEdge", () => {
  test("không chạm mép: false; sát trong EDGE_MARGIN: true; vừa ngoài EDGE_MARGIN: false (cả bốn phía)", () => {
    expect(touchesEdge(INSIDE)).toBe(false)
    expect(touchesEdge({ x: 0, y: 0.2, w: 0.2, h: 0.6 })).toBe(true)
    expect(touchesEdge({ x: 0.3, y: 0, w: 0.2, h: 0.6 })).toBe(true)
    expect(touchesEdge({ x: 0.8, y: 0.2, w: 0.2, h: 0.6 })).toBe(true)
    expect(touchesEdge({ x: 0.3, y: 0.4, w: 0.2, h: 0.6 })).toBe(true)
    const just = EDGE_MARGIN + 0.005
    expect(touchesEdge({ x: just, y: just, w: 1 - 2 * just, h: 1 - 2 * just })).toBe(false)
    expect(touchesEdge({ x: EDGE_MARGIN - 0.001, y: 0.2, w: 0.2, h: 0.6 })).toBe(true)
  })
})

describe("nextPersonFit", () => {
  test("không nhận ra ai: unknown, bất kể trạng thái trước", () => {
    for (const previous of ["unknown", "whole", "cut"] as const)
      expect(nextPersonFit(previous, null, FRAME)).toBe("unknown")
  })

  test("khung người suy biến: unknown", () => {
    expect(nextPersonFit("cut", { x: 0.3, y: 0.2, w: 0, h: 0.6 }, FRAME)).toBe("unknown")
    expect(nextPersonFit("cut", { x: 0.3, y: 0.2, w: 0.2, h: 0 }, FRAME)).toBe("unknown")
    expect(nextPersonFit("cut", { x: 0.3, y: 0.2, w: Number.NaN, h: 0.6 }, FRAME)).toBe("unknown")
  })

  test("nằm trọn trong khung: whole", () => {
    expect(nextPersonFit("unknown", INSIDE, FRAME)).toBe("whole")
    expect(nextPersonFit("cut", INSIDE, FRAME)).toBe("whole")
  })

  test("lòi ra trong mức cho phép vẫn là whole; quá mức là cut — ở cả bốn phía", () => {
    for (const side of ["left", "right", "top", "bottom"] as const) {
      expect(nextPersonFit("unknown", stickingOut(side, FIT_ENTER - 0.01), FRAME)).toBe("whole")
      expect(nextPersonFit("unknown", stickingOut(side, FIT_ENTER + 0.02), FRAME)).toBe("cut")
    }
  })

  test("độ trễ: đang whole thì lòi ra giữa hai ngưỡng vẫn whole; đang cut hay unknown thì cùng mức đó là cut", () => {
    const between = (FIT_ENTER + FIT_LEAVE) / 2
    for (const side of ["left", "right", "top", "bottom"] as const) {
      const person = stickingOut(side, between)
      expect(nextPersonFit("whole", person, FRAME)).toBe("whole")
      expect(nextPersonFit("cut", person, FRAME)).toBe("cut")
      expect(nextPersonFit("unknown", person, FRAME)).toBe("cut")
    }
  })

  test("đang whole mà lòi ra quá FIT_LEAVE thì thành cut", () => {
    for (const side of ["left", "right", "top", "bottom"] as const) {
      expect(nextPersonFit("whole", stickingOut(side, FIT_LEAVE + 0.03), FRAME)).toBe("cut")
    }
  })

  test("chạm mép vùng đang hiện là cut dù người vẫn nằm trong khung (khung dài sát đáy, người bị màn hình cắt chân)", () => {
    const frame: Rect = { x: 0.1, y: 0.05, w: 0.8, h: 0.95 }
    const person: Rect = { x: 0.3, y: 0.3, w: 0.3, h: 0.7 } // đáy khung người = 1,0
    expect(overflowOf(person, frame)).toBe(0)
    expect(nextPersonFit("whole", person, frame)).toBe("cut")
    expect(nextPersonFit("unknown", person, frame)).toBe("cut")
  })

  test("ảnh khách đưa: khung vàng chiếm 78% bề rộng, váy bên trái tràn ra ngoài đường khung trái và chạm mép màn hình → cut", () => {
    const frame: Rect = { x: 22 / 206, y: -0.05, w: 160 / 206, h: 1.1 }
    const person: Rect = { x: 0, y: 0.03, w: 0.93, h: 0.97 }
    expect(nextPersonFit("unknown", person, frame)).toBe("cut")
    expect(nextPersonFit("whole", person, frame)).toBe("cut")
  })

  test("người đứng gọn trong khung gợi ý ở màn hình ngang (khung cao 0,4 trong vùng) → whole", () => {
    const frame: Rect = { x: 0.4, y: 0.3, w: 0.16, h: 0.4 }
    expect(nextPersonFit("unknown", { x: 0.42, y: 0.32, w: 0.12, h: 0.36 }, frame)).toBe("whole")
  })

  test("ngưỡng đúng như tài liệu (đổi phải sửa docs/DESIGN.md)", () => {
    expect([FIT_ENTER, FIT_LEAVE, EDGE_MARGIN]).toEqual([0.07, 0.12, 0.02])
  })
})

describe("holdsFrame", () => {
  test("người trọn trong khung đang hiện: giữ khung", () => {
    expect(holdsFrame("unknown", INSIDE, FRAME)).toBe(true)
    expect(holdsFrame("cut", INSIDE, FRAME)).toBe(true)
  })

  test("không có người, chưa có khung hiện, hoặc người tràn ra ngoài khung: không giữ", () => {
    expect(holdsFrame("whole", null, FRAME)).toBe(false)
    expect(holdsFrame("whole", INSIDE, null)).toBe(false)
    expect(holdsFrame("whole", stickingOut("left", FIT_LEAVE + 0.05), FRAME)).toBe(false)
    expect(holdsFrame("unknown", { x: 0.75, y: 0.2, w: 0.2, h: 0.6 }, FRAME)).toBe(false)
  })

  test("đã giữ thì giữ tiếp tới khi lòi quá FIT_LEAVE (độ trễ); chưa giữ thì chưa giữ ở cùng mức đó", () => {
    const between = stickingOut("right", (FIT_ENTER + FIT_LEAVE) / 2)
    expect(holdsFrame("whole", between, FRAME)).toBe(true)
    expect(holdsFrame("cut", between, FRAME)).toBe(false)
  })

  test("người chạm mép vùng đang hiện (bị màn hình cắt) thì không giữ dù nằm trong khung", () => {
    const frame: Rect = { x: 0.1, y: 0.05, w: 0.8, h: 0.95 }
    expect(holdsFrame("whole", { x: 0.3, y: 0.3, w: 0.3, h: 0.7 }, frame)).toBe(false)
  })
})
