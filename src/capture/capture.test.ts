import { describe, expect, test } from "bun:test"
import { base64ToBytes, coverCrop, createLock, DETECTION_HEIGHT, detectionSizeFor, frameSizeFor, rgbaToFrame } from "./index"

describe("base64ToBytes", () => {
  test("khớp Buffer trên 300 chuỗi byte ngẫu nhiên đủ mọi độ dài (có/không đệm '=')", () => {
    for (let n = 0; n < 300; n++) {
      const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 37 + n * 11) & 0xff)
      const b64 = Buffer.from(bytes).toString("base64")
      expect(Array.from(base64ToBytes(b64))).toEqual(Array.from(bytes))
    }
  })

  test("chấp nhận data URI và bỏ khoảng trắng/xuống dòng", () => {
    const b64 = Buffer.from("xin chào").toString("base64")
    const spaced = `${b64.slice(0, 4)}\n ${b64.slice(4)}`
    expect(new TextDecoder().decode(base64ToBytes(`data:image/jpeg;base64,${spaced}`))).toBe("xin chào")
  })

  test("báo lỗi rõ ràng với ký tự lạ hoặc độ dài sai", () => {
    expect(() => base64ToBytes("ab$d")).toThrow("ký tự lạ tại vị trí 2")
    expect(() => base64ToBytes("abcde")).toThrow("độ dài không đúng")
  })
})

describe("rgbaToFrame", () => {
  test("trắng → 255, đen → 0, xám đều giữ nguyên, bỏ qua alpha", () => {
    const rgba = new Uint8Array([255, 255, 255, 0, 0, 0, 0, 255, 100, 100, 100, 7, 255, 0, 0, 255])
    const frame = rgbaToFrame(rgba, 4, 1)
    expect(Array.from(frame.luma.slice(0, 3))).toEqual([255, 0, 100])
    expect(frame.luma[3]).toBe(77) // đỏ thuần ≈ 0.299·255
    expect(frame.width).toBe(4)
    expect(frame.height).toBe(1)
  })

  test("thiếu dữ liệu thì báo lỗi", () => {
    expect(() => rgbaToFrame(new Uint8Array(10), 2, 2)).toThrow("cần 16 byte")
  })
})

describe("coverCrop", () => {
  const aspect = 3 / 4
  const inside = (c: ReturnType<typeof coverCrop>, w: number, h: number) =>
    c.originX >= 0 && c.originY >= 0 && c.originX + c.width <= w && c.originY + c.height <= h

  test("ảnh đã đúng 3:4 thì giữ nguyên", () => {
    expect(coverCrop(960, 1280, aspect)).toEqual({ originX: 0, originY: 0, width: 960, height: 1280 })
  })

  test("ảnh dọc cao hơn 3:4 (9:16) cắt bớt trên/dưới, ảnh ngang cắt bớt hai bên, luôn ở chính giữa", () => {
    const tall = coverCrop(1080, 1920, aspect)
    expect(tall.width).toBe(1080)
    expect(tall.height).toBe(1440)
    expect(tall.originY).toBe(240)
    const wide = coverCrop(1920, 1080, aspect)
    expect(wide.height).toBe(1080)
    expect(wide.width).toBe(810)
    expect(wide.originX).toBe(555)
  })

  test("luôn nằm trong ảnh và đúng tỉ lệ (sai số làm tròn ≤ 1px) trên nhiều kích thước", () => {
    for (const [w, h] of [[640, 480], [480, 640], [1, 1], [4032, 3024], [3024, 4032], [720, 1600], [97, 130]] as const) {
      const c = coverCrop(w, h, aspect)
      expect(inside(c, w, h)).toBe(true)
      if (c.width > 4) expect(Math.abs(c.width / c.height - aspect)).toBeLessThan(1.5 / c.height)
    }
  })

  test("tham số vô lý thì báo lỗi", () => {
    expect(() => coverCrop(0, 100, aspect)).toThrow("phải dương")
    expect(() => coverCrop(100, 100, 0)).toThrow("phải dương")
  })
})

describe("createLock", () => {
  const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

  test("các việc chạy lần lượt, không chồng nhau, đúng thứ tự gọi", async () => {
    const lock = createLock()
    const log: string[] = []
    let running = 0
    let peak = 0
    const job = (name: string, ms: number) => async () => {
      running++
      peak = Math.max(peak, running)
      log.push(`bắt đầu ${name}`)
      await wait(ms)
      log.push(`xong ${name}`)
      running--
      return name
    }
    const results = await Promise.all([lock.run(job("a", 30)), lock.run(job("b", 5)), lock.run(job("c", 10))])
    expect(results).toEqual(["a", "b", "c"])
    expect(peak).toBe(1)
    expect(log).toEqual(["bắt đầu a", "xong a", "bắt đầu b", "xong b", "bắt đầu c", "xong c"])
  })

  test("một việc lỗi trả lỗi cho đúng người gọi và không chặn các việc sau", async () => {
    const lock = createLock()
    const failing = lock.run(async () => {
      throw new Error("camera lỗi")
    })
    const after = lock.run(async () => "vẫn chạy")
    await expect(failing).rejects.toThrow("camera lỗi")
    expect(await after).toBe("vẫn chạy")
  })

  test("việc đến sau lúc hàng đợi đã trống vẫn chạy ngay", async () => {
    const lock = createLock()
    expect(await lock.run(async () => 1)).toBe(1)
    await wait(5)
    expect(await lock.run(async () => 2)).toBe(2)
  })
})

describe("frameSizeFor", () => {
  test("3:4 cho đúng 96×128 như trước khi có chế độ toàn màn hình", () => {
    expect(frameSizeFor(3 / 4)).toEqual({ width: 96, height: 128 })
  })

  test("màn hình điện thoại hẹp hơn 3:4 thì khung hẹp lại, chiều cao giữ nguyên", () => {
    expect(frameSizeFor(390 / 844)).toEqual({ width: 59, height: 128 })
    expect(frameSizeFor(360 / 800)).toEqual({ width: 58, height: 128 })
  })

  test("tỉ lệ cực hẹp vẫn đủ điểm ảnh; tỉ lệ vô nghĩa thì báo lỗi", () => {
    expect(frameSizeFor(0.05).width).toBe(32)
    expect(() => frameSizeFor(0)).toThrow("phải dương")
    expect(() => frameSizeFor(Number.NaN)).toThrow("phải dương")
  })
})

describe("detectionSizeFor", () => {
  test("vùng đứng: cùng tỉ lệ với khung của engine (sai số làm tròn dưới một điểm ảnh của khung engine), cao 320, phân giải cao hơn", () => {
    for (const aspect of [3 / 4, 9 / 16, 1, 390 / 844, 360 / 800]) {
      const engine = frameSizeFor(aspect)
      const det = detectionSizeFor(aspect)
      expect(det.height).toBe(DETECTION_HEIGHT)
      expect(det.height).toBeGreaterThan(engine.height)
      // Hộp đo trên ảnh nhận diện dùng thẳng trên khung engine: hai bên phải cắt cùng một vùng.
      expect(Math.abs(det.width / det.height - engine.width / engine.height)).toBeLessThan(1 / engine.height)
    }
  })

  test("vùng ngang (điện thoại xoay ngang): rộng 320, cao theo tỉ lệ, vẫn cùng tỉ lệ với khung engine (không bị ép về hình vuông)", () => {
    for (const aspect of [4 / 3, 16 / 9, 844 / 390, 2]) {
      const engine = frameSizeFor(aspect)
      const det = detectionSizeFor(aspect)
      expect(det.width, `aspect ${aspect}`).toBe(DETECTION_HEIGHT)
      expect(det.height, `aspect ${aspect}`).toBeLessThan(DETECTION_HEIGHT)
      expect(Math.abs(det.width / det.height - engine.width / engine.height), `aspect ${aspect}`).toBeLessThan(0.02 * aspect)
    }
    expect(detectionSizeFor(4 / 3)).toEqual({ width: 320, height: 240 })
    expect(detectionSizeFor(16 / 9)).toEqual({ width: 320, height: 180 })
  })

  test("vuông thì 320×320; ngay hai bên của 1 thì liền mạch (không nhảy kích thước)", () => {
    expect(detectionSizeFor(1)).toEqual({ width: 320, height: 320 })
    const below = detectionSizeFor(0.999)
    const above = detectionSizeFor(1.001)
    expect(Math.abs(below.width - above.width)).toBeLessThanOrEqual(1)
    expect(Math.abs(below.height - above.height)).toBeLessThanOrEqual(1)
  })

  test("3:4 cho 240×320; khung quá hẹp hoặc quá rộng bị kẹp ở cạnh ngắn 96", () => {
    expect(detectionSizeFor(3 / 4)).toEqual({ width: 240, height: 320 })
    expect(detectionSizeFor(0.05).width).toBe(96)
    expect(detectionSizeFor(5)).toEqual({ width: 320, height: 96 })
    expect(() => detectionSizeFor(0)).toThrow("phải dương")
    expect(() => detectionSizeFor(Number.NaN)).toThrow("phải dương")
  })
})
