import { describe, expect, test } from "bun:test"
import type { SceneUnderstanding } from "../engine"
import { combineGround, withLabelGround, withLabelOpenings } from "./combine-ground"

const g = (...v: number[]) => Float32Array.from(v)

describe("combineGround", () => {
  test("cả hai có: giao (nhỏ nhất từng ô); một nguồn nghi ngờ là không đặt chân", () => {
    expect(Array.from(combineGround(g(1, 1, 0, 0), g(1, 0, 1, 0)) as Float32Array)).toEqual([
      1, 0, 0, 0,
    ])
  })

  test("một bên null: lấy bên kia nguyên vẹn (cùng tham chiếu, không sao chép)", () => {
    const a = g(1, 0)
    expect(combineGround(a, null)).toBe(a)
    expect(combineGround(null, a)).toBe(a)
  })

  test("cả hai null: null (không có dữ liệu đất, khác với 'không có chỗ nào đứng được')", () => {
    expect(combineGround(null, null)).toBeNull()
  })

  test("không sửa lưới đầu vào", () => {
    const a = g(1, 1)
    const b = g(0, 1)
    combineGround(a, b)
    expect(Array.from(a)).toEqual([1, 1])
    expect(Array.from(b)).toEqual([0, 1])
  })

  test("khác cỡ thì ném lỗi thay vì ghép lệch", () => {
    expect(() => combineGround(g(1, 1), g(1, 1, 1))).toThrow()
  })

  test("giá trị phân số (lưới đã dịch / làm mượt) cũng lấy nhỏ nhất", () => {
    expect(Array.from(combineGround(g(0.25, 0.75), g(0.5, 0.5)) as Float32Array)).toEqual([
      0.25, 0.5,
    ])
  })
})

describe("withLabelGround", () => {
  const depthScene: SceneUnderstanding = {
    width: 2,
    height: 2,
    closeness: g(0, 0.5, 0.5, 1),
    ground: g(1, 1, 1, 1),
  }

  test("đất từ nhãn null: trả nguyên cảnh (kể cả null)", () => {
    expect(withLabelGround(depthScene, null, 2, 2)).toBe(depthScene)
    expect(withLabelGround(null, null, 2, 2)).toBeNull()
  })

  test("chưa có cảnh độ sâu: dựng cảnh chỉ có đất", () => {
    const labels = g(0, 1, 1, 1)
    const scene = withLabelGround(null, labels, 2, 2)
    expect(scene).toEqual({ width: 2, height: 2, ground: labels })
  })

  test("cảnh độ sâu không có đất (không đủ căn cứ): lấy đất của nhãn, giữ độ gần", () => {
    const { ground: _drop, ...noGround } = depthScene
    const labels = g(0, 1, 1, 1)
    const scene = withLabelGround(noGround, labels, 2, 2)
    expect(scene?.ground).toBe(labels)
    expect(scene?.closeness).toBe(depthScene.closeness)
  })

  test("cảnh có cả đất từ độ sâu: giao, các lưới khác giữ nguyên, không sửa cảnh gốc", () => {
    const scene = withLabelGround(depthScene, g(0, 1, 1, 0), 2, 2)
    expect(Array.from(scene?.ground as Float32Array)).toEqual([0, 1, 1, 0])
    expect(scene?.closeness).toBe(depthScene.closeness)
    expect(Array.from(depthScene.ground as Float32Array)).toEqual([1, 1, 1, 1])
  })

  test("sai cỡ (lưới đất hoặc cảnh) thì ném lỗi", () => {
    expect(() => withLabelGround(depthScene, g(1, 1, 1), 2, 2)).toThrow()
    expect(() => withLabelGround(depthScene, g(1, 1, 1, 1, 1, 1), 3, 2)).toThrow()
  })
})

describe("withLabelOpenings", () => {
  const grid = (...values: number[]): Float32Array => Float32Array.from(values)

  test("không có ô cửa: trả nguyên cảnh (kể cả null)", () => {
    const scene = { width: 2, height: 2 }
    expect(withLabelOpenings(scene, null, 2, 2)).toBe(scene)
    expect(withLabelOpenings(null, null, 2, 2)).toBeNull()
  })

  test("chưa có cảnh: dựng cảnh chỉ có ô cửa", () => {
    const openings = grid(0, 1, 0, 0)
    expect(withLabelOpenings(null, openings, 2, 2)).toEqual({ width: 2, height: 2, openings })
  })

  test("cảnh đã có độ sâu và đất: giữ nguyên chúng, thêm ô cửa", () => {
    const closeness = grid(0.1, 0.2, 0.3, 0.4)
    const ground = grid(1, 1, 0, 0)
    const openings = grid(0, 0, 1, 0)
    const scene = withLabelOpenings({ width: 2, height: 2, closeness, ground }, openings, 2, 2)
    expect(scene?.closeness).toBe(closeness)
    expect(scene?.ground).toBe(ground)
    expect(scene?.openings).toBe(openings)
  })

  test("đã có ô cửa: lấy lớn hơn từng ô (chỉ thêm cửa, không bớt)", () => {
    const scene = withLabelOpenings({ width: 2, height: 2, openings: grid(1, 0, 0, 0) }, grid(0, 0, 1, 0), 2, 2)
    expect(Array.from(scene?.openings ?? [])).toEqual([1, 0, 1, 0])
  })

  test("lưới sai cỡ là lỗi lập trình: ném", () => {
    expect(() => withLabelOpenings(null, grid(1, 0, 0), 2, 2)).toThrow()
    expect(() => withLabelOpenings({ width: 3, height: 3 }, grid(0, 0, 0, 0), 2, 2)).toThrow()
  })
})
