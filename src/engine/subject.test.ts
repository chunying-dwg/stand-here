import { describe, expect, test } from "bun:test"
import {
  analyzeFrame,
  extractFeatures,
  type Frame,
  type Rect,
  type SceneUnderstanding,
} from "./index"
import { dilateMask, fillMasked, subjectMaskFromRect } from "./subject"
import { makeFrame, plainWall, rng, SYNTH_HEIGHT as H, SYNTH_WIDTH as W } from "./synthetic"

// Cảnh: tường trống sáng vừa, ở giữa có một "người đang đứng" tối và nhiều chi tiết (quần áo, tóc).
// Không biết đó là người thì engine thấy một vùng tối, lộn xộn và né nó; biết đó là người được chụp thì phải bỏ qua nó.
const PERSON: Rect = { x: 0.38, y: 0.2, w: 0.24, h: 0.7 }

const inRect = (nx: number, ny: number, r: Rect): boolean =>
  nx >= r.x && nx < r.x + r.w && ny >= r.y && ny < r.y + r.h

function wallWithPerson(seed = 1): Frame {
  const random = rng(seed + 50)
  return makeFrame((nx, ny) => (inRect(nx, ny, PERSON) ? 25 + random() * 60 : 150), seed) // tối và loang lổ như quần áo, tóc
}

const occupancyOf = (r: Rect): Float32Array => {
  const g = new Float32Array(W * H)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) if (inRect((x + 0.5) / W, (y + 0.5) / H, r)) g[y * W + x] = 1
  return g
}

const sceneWith = (extra: Partial<SceneUnderstanding>): SceneUnderstanding => ({
  width: W,
  height: H,
  ...extra,
})

describe("subjectMaskFromRect", () => {
  test("phủ đúng các ô có tâm nằm trong khung, nhị phân 0/1", () => {
    const m = subjectMaskFromRect({ x: 0.25, y: 0.5, w: 0.5, h: 0.25 }, W, H)
    expect(m.length).toBe(W * H)
    let on = 0
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const v = m[y * W + x] as number
        expect(v === 0 || v === 1).toBe(true)
        const inside = x >= 24 && x < 72 && y >= 64 && y < 96
        expect(v === 1).toBe(inside)
        on += v
      }
    expect(on).toBe(48 * 32)
  })

  test("khung lệch ra ngoài ảnh thì bị cắt, khung rỗng cho mặt nạ rỗng", () => {
    const sum = (m: Float32Array) => m.reduce((a, b) => a + b, 0)
    expect(sum(subjectMaskFromRect({ x: -0.5, y: 0, w: 1, h: 1 }, W, H))).toBe((W / 2) * H)
    expect(sum(subjectMaskFromRect({ x: 0.5, y: 0.5, w: 0, h: 0 }, W, H))).toBe(0)
  })

  test("tọa độ không hữu hạn thì ném lỗi (không đoán)", () => {
    expect(() => subjectMaskFromRect({ x: Number.NaN, y: 0, w: 1, h: 1 }, W, H)).toThrow()
  })
})

describe("dilateMask", () => {
  test("nở ra một ô theo cả 8 hướng, không tràn ra ngoài ảnh", () => {
    const m = new Float32Array(5 * 5)
    m[2 * 5 + 2] = 1
    const d = dilateMask(m, 5, 5, 1)
    for (let y = 0; y < 5; y++)
      for (let x = 0; x < 5; x++)
        expect(d[y * 5 + x]).toBe(Math.abs(x - 2) <= 1 && Math.abs(y - 2) <= 1 ? 1 : 0)
    const corner = new Float32Array(5 * 5)
    corner[0] = 1
    const dc = dilateMask(corner, 5, 5, 1)
    expect(dc.reduce((a, b) => a + b, 0)).toBe(4)
  })

  test("0 vòng thì giữ nguyên", () => {
    const m = new Float32Array(9).fill(0)
    m[4] = 1
    expect(Array.from(dilateMask(m, 3, 3, 0))).toEqual(Array.from(m))
  })
})

describe("fillMasked", () => {
  test("ô bị che lấy trung bình các ô không bị che cùng hàng", () => {
    const values = new Float32Array([1, 2, 99, 4, 10, 99, 99, 10])
    const mask = new Float32Array([0, 0, 1, 0, 0, 1, 1, 0])
    const out = fillMasked(values, mask, 4, 2)
    expect(Array.from(out.slice(0, 2))).toEqual([1, 2])
    expect(out[2]).toBeCloseTo((1 + 2 + 4) / 3, 6)
    expect(Array.from(out.slice(3))).toEqual([4, 10, 10, 10, 10])
  })

  test("hàng bị che hết thì lấy trung bình mọi ô không bị che; cả ảnh bị che thì giữ nguyên (không có gì để so)", () => {
    const values = new Float32Array([5, 5, 99, 99, 7, 7])
    const mask = new Float32Array([0, 0, 1, 1, 0, 0])
    expect(Array.from(fillMasked(values, mask, 2, 3))).toEqual([5, 5, 6, 6, 7, 7])
    const all = fillMasked(new Float32Array([1, 2, 3, 4]), new Float32Array([1, 1, 1, 1]), 2, 2)
    expect(Array.from(all)).toEqual([1, 2, 3, 4])
  })

  test("mặt nạ rỗng trả về chính mảng đầu vào (không sao chép, không đổi một bit)", () => {
    const values = new Float32Array([0.1, 0.2, 0.3, 0.4])
    expect(fillMasked(values, new Float32Array(4), 2, 2)).toBe(values)
  })
})

describe("người được chụp trong engine", () => {
  const wall = plainWall(1)

  test("không có subject, hoặc mặt nạ toàn 0: kết quả giống hệt (khung, điểm, độ tin cậy, các thành phần điểm)", () => {
    const person = wallWithPerson()
    const scene = sceneWith({ occupancy: occupancyOf(PERSON) })
    const none = analyzeFrame(person, { shot: "full", scene })
    const empty = analyzeFrame(person, {
      shot: "full",
      scene: { ...scene, subject: new Float32Array(W * H) },
    })
    expect(empty.best.rect).toEqual(none.best.rect)
    expect(empty.best.score).toBe(none.best.score)
    expect(empty.best.confidence).toBe(none.best.confidence)
    expect(empty.partsOf(none.best.rect)).toEqual(none.partsOf(none.best.rect))
    const a = analyzeFrame(wall, { shot: "full" })
    const b = analyzeFrame(wall, {
      shot: "full",
      scene: sceneWith({ subject: new Float32Array(W * H) }),
    })
    expect(b.best.rect).toEqual(a.best.rect)
    expect(b.best.score).toBe(a.best.score)
  })

  test("không biết đó là người: khung né vùng tối loang lổ; biết rồi: khung hết bị đẩy đi và hết bị phạt", () => {
    const person = wallWithPerson()
    const centered: Rect = {
      x: PERSON.x - 0.04,
      y: PERSON.y - 0.04,
      w: PERSON.w + 0.08,
      h: PERSON.h + 0.04,
    }
    const blind = analyzeFrame(person, {
      shot: "full",
      scene: sceneWith({ occupancy: occupancyOf(PERSON) }),
    })
    const aware = analyzeFrame(person, {
      shot: "full",
      scene: sceneWith({
        occupancy: occupancyOf(PERSON),
        subject: subjectMaskFromRect(PERSON, W, H),
      }),
    })
    // Điểm của một khung ôm lấy người: bản mù phạt nặng (tối, loang lổ, "bị chiếm chỗ"), bản biết người thì gần như không phạt gì.
    const blindParts = blind.partsOf(centered)
    const awareParts = aware.partsOf(centered)
    expect(blindParts.occupied).toBeGreaterThan(0.5)
    expect(awareParts.occupied).toBe(0)
    expect(awareParts.dark).toBeLessThan(blindParts.dark / 4)
    expect(awareParts.clutter).toBeLessThan(blindParts.clutter / 2)
    expect(aware.partsOf(centered).total).toBeGreaterThan(blind.partsOf(centered).total + 1)
  })

  test("người đứng đúng chỗ quy tắc giữa: bản mù đẩy khung ra khỏi họ, bản biết người giữ khung ở giữa", () => {
    const person = wallWithPerson()
    const scene = sceneWith({ occupancy: occupancyOf(PERSON) })
    const centerOf = (r: Rect) => r.x + r.w / 2
    const blind = analyzeFrame(person, { shot: "full", rule: "center", scene })
    const aware = analyzeFrame(person, { shot: "full", rule: "center", scene: { ...scene, subject: subjectMaskFromRect(PERSON, W, H) } })
    expect(Math.abs(centerOf(blind.best.rect) - 0.5)).toBeGreaterThan(0.15)
    expect(Math.abs(centerOf(aware.best.rect) - 0.5)).toBeLessThan(0.04)
  })

  test("viền chủ thể: cạnh giữa người tối phẳng và nền sáng không bị tính là nền lộn xộn", () => {
    const flat = makeFrame((nx, ny) => (inRect(nx, ny, PERSON) ? 30 : 150))
    const around: Rect = { x: PERSON.x - 0.04, y: PERSON.y - 0.04, w: PERSON.w + 0.08, h: PERSON.h + 0.04 }
    const aware = analyzeFrame(flat, { shot: "full", scene: sceneWith({ subject: subjectMaskFromRect(PERSON, W, H) }) })
    const wallOnly = analyzeFrame(plainWall(1), { shot: "full" })
    expect(aware.partsOf(around).clutter).toBeLessThan(wallOnly.partsOf(around).clutter + 0.02)
  })

  test("hai người: chỉ người được đánh dấu là chủ thể được bỏ qua; người còn lại vẫn là vật cản", () => {
    const other: Rect = { x: 0.7, y: 0.25, w: 0.2, h: 0.6 }
    const both = new Float32Array(W * H)
    for (const r of [PERSON, other]) {
      const o = occupancyOf(r)
      for (let i = 0; i < both.length; i++) if (o[i] === 1) both[i] = 1
    }
    const analysis = analyzeFrame(wall, {
      shot: "full",
      scene: sceneWith({ occupancy: both, subject: subjectMaskFromRect(PERSON, W, H) }),
    })
    const overOther: Rect = { x: 0.68, y: 0.2, w: 0.24, h: 0.7 }
    const overSubject: Rect = { x: 0.38, y: 0.2, w: 0.24, h: 0.7 }
    expect(analysis.partsOf(overOther).occupied).toBeGreaterThan(0.5)
    expect(analysis.partsOf(overSubject).occupied).toBe(0)
  })

  test("độ sâu: người được chụp không bị tính là 'vật gần hơn chân che người' khi khung ôm lấy họ", () => {
    // Người gần camera hơn hẳn nền phía sau (closeness 0,9 so với 0,2): với khung ôm người, nửa trên toàn là người nên "gap" âm lớn.
    const closeness = new Float32Array(W * H).fill(0.2)
    const person = occupancyOf({ x: 0.38, y: 0.2, w: 0.24, h: 0.55 }) // người dừng ở ngang hông, chân nằm trong nền xa
    for (let i = 0; i < closeness.length; i++) if (person[i] === 1) closeness[i] = 0.9
    const around: Rect = { x: 0.34, y: 0.16, w: 0.32, h: 0.74 }
    const blind = analyzeFrame(wall, { shot: "full", scene: sceneWith({ closeness }) })
    const aware = analyzeFrame(wall, {
      shot: "full",
      scene: sceneWith({
        closeness,
        subject: subjectMaskFromRect({ x: 0.38, y: 0.2, w: 0.24, h: 0.55 }, W, H),
      }),
    })
    expect(blind.partsOf(around).occluder).toBeGreaterThan(0.5)
    expect(aware.partsOf(around).occluder).toBeLessThan(0.1)
  })

  test("đất: mặt nạ phủ đúng chân người thì dải chân của khung ôm người không bị phạt 'đứng trên người'", () => {
    // Phân vùng gán "người" = không đứng được; dải chân của khung ôm người nằm đúng trên người đó.
    const ground = new Float32Array(W * H).fill(1)
    const standing: Rect = { x: 0.4, y: 0.3, w: 0.2, h: 0.62 }
    const bodyMask = subjectMaskFromRect(standing, W, H)
    for (let i = 0; i < ground.length; i++) if (bodyMask[i] === 1) ground[i] = 0
    const frame: Rect = { x: 0.34, y: 0.24, w: 0.32, h: 0.7 }
    const blind = analyzeFrame(wall, { shot: "full", scene: sceneWith({ ground }) })
    const aware = analyzeFrame(wall, {
      shot: "full",
      scene: sceneWith({ ground, subject: bodyMask }),
    })
    expect(blind.partsOf(frame).ungrounded).toBeGreaterThan(0.5)
    expect(aware.partsOf(frame).ungrounded).toBe(0)
  })

  test("đường thẳng: cạnh thân người (Hough thấy như cột) không bị tính là cột 'mọc ra từ đầu'", () => {
    const lines = [{ x1: 0.5, y1: 0.2, x2: 0.5, y2: 0.8 }]
    const probe: Rect = { x: 0.34, y: 0.16, w: 0.32, h: 0.74 }
    const blind = analyzeFrame(wall, { shot: "full", scene: sceneWith({ lines }) })
    const aware = analyzeFrame(wall, {
      shot: "full",
      scene: sceneWith({ lines, subject: subjectMaskFromRect(PERSON, W, H) }),
    })
    expect(blind.partsOf(probe).line).toBeGreaterThan(0.5)
    expect(aware.partsOf(probe).line).toBe(0)
  })

  test("nền ngoài mặt nạ vẫn chấm như cũ: cửa sổ cháy sáng phía bên kia vẫn bị né", () => {
    const base = makeFrame((nx, ny) => {
      if (inRect(nx, ny, PERSON)) return 30
      return nx > 0.7 && ny > 0.1 && ny < 0.6 ? 252 : 150
    })
    const aware = analyzeFrame(base, {
      shot: "full",
      scene: sceneWith({ subject: subjectMaskFromRect(PERSON, W, H) }),
    })
    const overWindow: Rect = { x: 0.66, y: 0.2, w: 0.26, h: 0.7 }
    expect(aware.partsOf(overWindow).bright).toBeGreaterThan(0.5)
    expect(aware.partsOf(aware.best.rect).bright).toBeLessThan(0.3)
  })

  test("đường chân trời bị người che một nửa bề ngang: bỏ qua cột bị che thì vẫn thấy, không thì mất", () => {
    const body: Rect = { x: 0.2, y: 0.1, w: 0.5, h: 0.85 }
    const scene = makeFrame((nx, ny) => (inRect(nx, ny, body) ? 30 : ny < 0.45 ? 210 : 90))
    const blind = extractFeatures(scene, sceneWith({}))
    const aware = extractFeatures(scene, sceneWith({ subject: subjectMaskFromRect(body, W, H) }))
    expect(blind.horizon).toBeNull()
    expect(aware.horizon).not.toBeNull()
    expect(Math.abs((aware.horizon?.y ?? 0) - 0.45)).toBeLessThan(0.03)
  })

  test("người che gần hết bề ngang thì không còn đủ cột để kết luận có đường chân trời", () => {
    const body: Rect = { x: 0.05, y: 0.1, w: 0.85, h: 0.85 }
    const scene = makeFrame((nx, ny) => (inRect(nx, ny, body) ? 30 : ny < 0.45 ? 210 : 90))
    expect(extractFeatures(scene, sceneWith({ subject: subjectMaskFromRect(body, W, H) })).horizon).toBeNull()
  })

  test("lưới subject sai kích thước hoặc thiếu dữ liệu thì ném lỗi như các lưới khác", () => {
    expect(() =>
      extractFeatures(wall, { width: 10, height: 10, subject: new Float32Array(100) })
    ).toThrow()
    expect(() => extractFeatures(wall, sceneWith({ subject: new Float32Array(10) }))).toThrow()
  })

  test("chủ thể chiếm gần hết ảnh vẫn không ném lỗi và vẫn ra khung hợp lệ", () => {
    const huge: Rect = { x: 0, y: 0, w: 1, h: 1 }
    const analysis = analyzeFrame(wall, {
      shot: "full",
      scene: sceneWith({ subject: subjectMaskFromRect(huge, W, H) }),
    })
    expect(Number.isFinite(analysis.best.score)).toBe(true)
    expect(analysis.best.rect.w).toBeGreaterThan(0)
  })
})
