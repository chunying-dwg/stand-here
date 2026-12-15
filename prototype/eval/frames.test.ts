import { afterAll, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import sharp from "sharp"
import { makeFrame } from "./frames"
import { parseManifest } from "./manifest"

const dir = mkdtempSync(`${tmpdir()}/standhere-frames-`)
afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** Ảnh w×h: nửa trên đỏ, nửa dưới xanh dương. */
async function topRedBottomBlue(w: number, h: number, orientation?: number): Promise<Buffer> {
  const half = Math.floor(h / 2)
  const img = sharp({ create: { width: w, height: h, channels: 3, background: { r: 0, g: 0, b: 255 } } })
    .composite([{ input: { create: { width: w, height: half, channels: 3, background: { r: 255, g: 0, b: 0 } } }, top: 0, left: 0 }])
    .jpeg({ quality: 95 })
  return orientation === undefined ? img.toBuffer() : img.withMetadata({ orientation }).toBuffer()
}

async function pixel(path: string, x: number, y: number): Promise<[number, number, number]> {
  const { data, info } = await sharp(path).raw().toBuffer({ resolveWithObject: true })
  const i = (y * info.width + x) * info.channels
  return [data[i] as number, data[i + 1] as number, data[i + 2] as number]
}

describe("makeFrame", () => {
  test("ảnh ngang được cắt chính giữa về 3:4 và thu về 480×640", async () => {
    const out = `${dir}/landscape.jpg`
    await makeFrame(await topRedBottomBlue(1200, 800), out)
    const meta = await sharp(out).metadata()
    expect([meta.width, meta.height]).toEqual([480, 640])
    const [r1, , b1] = await pixel(out, 240, 40)
    const [r2, , b2] = await pixel(out, 240, 600)
    expect(r1).toBeGreaterThan(200)
    expect(b1).toBeLessThan(60)
    expect(b2).toBeGreaterThan(200)
    expect(r2).toBeLessThan(60)
  })

  test("ảnh đã đúng 3:4 không bị cắt mất phần nào (trên đỏ, dưới xanh vẫn còn)", async () => {
    const out = `${dir}/portrait.jpg`
    await makeFrame(await topRedBottomBlue(600, 800), out)
    const [r] = await pixel(out, 5, 5)
    const [, , b] = await pixel(out, 475, 635)
    expect(r).toBeGreaterThan(200)
    expect(b).toBeGreaterThan(200)
  })

  test("EXIF xoay 90° được áp dụng trước khi cắt: ảnh lưu ngang nhưng gắn cờ dọc ra khung dọc đúng chiều", async () => {
    // Ảnh lưu 800×600 (nửa trên đỏ) kèm EXIF orientation 6 = xoay 90° theo chiều kim đồng hồ khi hiển thị: nửa trên đỏ → nửa PHẢI đỏ.
    const out = `${dir}/exif.jpg`
    await makeFrame(await topRedBottomBlue(800, 600, 6), out)
    const meta = await sharp(out).metadata()
    expect([meta.width, meta.height]).toEqual([480, 640])
    const [rRight] = await pixel(out, 450, 320)
    const [rLeft, , bLeft] = await pixel(out, 30, 320)
    expect(rRight).toBeGreaterThan(200)
    expect(bLeft).toBeGreaterThan(200)
    expect(rLeft).toBeLessThan(60)
  })

  test("tệp không phải ảnh thì báo lỗi, không ghi gì", async () => {
    await expect(makeFrame(Buffer.from("không phải ảnh"), `${dir}/bad.jpg`)).rejects.toThrow()
    expect(await Bun.file(`${dir}/bad.jpg`).exists()).toBe(false)
  })
})

describe("parseManifest", () => {
  const item = { id: "c-1", file: "frames/c-1.jpg", source: "commons", sceneType: "phố", title: "t", license: "CC BY 4.0", addedAt: "2026-12-13" }
  test("nhận danh sách hợp lệ, bỏ trường tùy chọn rỗng", () => {
    const m = parseManifest({ version: 1, items: [{ ...item, author: "", url: "https://x" }] })
    expect(m.items[0]).not.toHaveProperty("author")
    expect(m.items[0]?.url).toBe("https://x")
  })
  test("từ chối id trùng, id lạ, đường dẫn tệp khác frames/<id>.jpg, nguồn lạ", () => {
    expect(() => parseManifest({ version: 1, items: [item, item] })).toThrow(/trùng/)
    expect(() => parseManifest({ version: 1, items: [{ ...item, id: "../x", file: "frames/../x.jpg" }] })).toThrow(/id/)
    expect(() => parseManifest({ version: 1, items: [{ ...item, file: "frames/other.jpg" }] })).toThrow(/file/)
    expect(() => parseManifest({ version: 1, items: [{ ...item, source: "web" }] })).toThrow(/source/)
    expect(() => parseManifest({ version: 2, items: [] })).toThrow(/version/)
  })
})
