import { describe, expect, test } from "bun:test"
import { dropLinesInRect } from "./drop-lines"

const person = { x: 0.4, y: 0.3, w: 0.2, h: 0.6 }

describe("dropLinesInRect", () => {
  test("không có người: giữ nguyên mọi đường", () => {
    const lines = [{ x1: 0.5, y1: 0.4, x2: 0.5, y2: 0.8 }]
    expect(dropLinesInRect(lines, null)).toBe(lines)
  })

  test("đường nằm trong người (tay, chân, thân) bị bỏ", () => {
    const body = { x1: 0.5, y1: 0.4, x2: 0.5, y2: 0.8 }
    expect(dropLinesInRect([body], person)).toEqual([])
  })

  test("đường của cảnh nằm hẳn ngoài người thì giữ", () => {
    const pole = { x1: 0.1, y1: 0.2, x2: 0.1, y2: 0.9 }
    const path = { x1: 0.7, y1: 1, x2: 0.9, y2: 0.5 }
    expect(dropLinesInRect([pole, path], person)).toEqual([pole, path])
  })

  test("đường có một đầu chạm vào người bị bỏ (đường vào người là nét của người)", () => {
    const touching = { x1: 0.1, y1: 0.5, x2: 0.45, y2: 0.5 }
    expect(dropLinesInRect([touching], person)).toEqual([])
  })

  test("lề: đường sát ngay ngoài khung người nhưng trong lề cũng bị bỏ; ngoài lề thì giữ", () => {
    const justOutside = { x1: 0.39, y1: 0.4, x2: 0.39, y2: 0.8 }
    expect(dropLinesInRect([justOutside], person, 0.02)).toEqual([])
    expect(dropLinesInRect([justOutside], person, 0)).toEqual([justOutside])
  })

  test("đường dài của cảnh đi xuyên qua sau lưng người nhưng cả giữa lẫn hai đầu đều ngoài khung thì giữ", () => {
    const behind = { x1: 0.0, y1: 0.1, x2: 1.0, y2: 0.2 }
    expect(dropLinesInRect([behind], person)).toEqual([behind])
  })
})
