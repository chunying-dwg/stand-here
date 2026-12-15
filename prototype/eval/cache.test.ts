import { describe, expect, test } from "bun:test"
import { GRID_H, GRID_W } from "./metrics"
import { type BuiltScene, decodeScene, encodeScene, type SceneModels, sameModels } from "./cache"

const models: SceneModels = { yolo: "yolov8n-seg", depth: "model_int8", depthWidth: 252 }
const N = GRID_W * GRID_H

function scene(): BuiltScene {
  const luma = Uint8Array.from({ length: N }, (_, i) => i % 256)
  const occupancy = Float32Array.from({ length: N }, (_, i) => (i % 5) / 4)
  const closeness = Float32Array.from({ length: N }, (_, i) => (i % 7) / 6)
  return { frame: { width: GRID_W, height: GRID_H, luma }, occupancy, closeness, lines: [{ x1: 0.1, y1: 0.2, x2: 0.3, y2: 0.9 }] }
}

describe("cache khối học máy", () => {
  test("mã hóa rồi giải mã cho lại đúng từng giá trị (kể cả sau khi đi qua JSON)", () => {
    const s = scene()
    const back = decodeScene(JSON.parse(JSON.stringify(encodeScene("c-1", s, models, "2026-12-13T00:00:00.000Z"))))
    expect(back.id).toBe("c-1")
    expect(back.models).toEqual(models)
    expect(back.scene.frame.luma).toEqual(s.frame.luma)
    expect(back.scene.occupancy).toEqual(s.occupancy)
    expect(back.scene.closeness).toEqual(s.closeness)
    expect(back.scene.lines).toEqual(s.lines)
    expect([back.scene.frame.width, back.scene.frame.height]).toEqual([GRID_W, GRID_H])
  })

  const good = () => JSON.parse(JSON.stringify(encodeScene("c-1", scene(), models, "2026-12-13T00:00:00.000Z"))) as Record<string, unknown>
  const bad: [string, (c: Record<string, unknown>) => void, RegExp][] = [
    ["sai phiên bản", (c) => void (c.version = 2), /version/],
    ["khung sai cỡ", (c) => void (c.frame = Buffer.from("abc").toString("base64")), /điểm ảnh/],
    ["lưới chiếm chỗ sai cỡ", (c) => void (c.occupancy = Buffer.from("abcd").toString("base64")), /byte/],
    ["lưới có giá trị ngoài 0..1", (c) => void (c.closeness = Buffer.from(new Float32Array(N).fill(7).buffer).toString("base64")), /ngoài khoảng/],
    ["lưới có NaN", (c) => void (c.occupancy = Buffer.from(new Float32Array(N).fill(Number.NaN).buffer).toString("base64")), /ngoài khoảng/],
    ["đường thẳng thiếu số", (c) => void (c.lines = [[0.1, 0.2]]), /4 số/],
    ["đường thẳng có NaN", (c) => void (c.lines = [[0, 0, 1, null]]), /4 số/],
    ["thiếu thông tin mô hình", (c) => void delete c.models, /mô hình/],
  ]
  for (const [name, mutate, re] of bad)
    test(`từ chối: ${name}`, () => {
      const c = good()
      mutate(c)
      expect(() => decodeScene(c)).toThrow(re)
    })

  test("sameModels so từng trường", () => {
    expect(sameModels(models, { ...models })).toBe(true)
    expect(sameModels(models, { ...models, depthWidth: 364 })).toBe(false)
    expect(sameModels(models, { ...models, depth: "model" })).toBe(false)
  })
})
