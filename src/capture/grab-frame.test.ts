// Kiểm việc chụp: (1) ảnh gốc của camera chỉ được mở MỘT lần mỗi lần chụp (cả chục megapixel, mở đầy đủ chiếm vài chục MB),
// (2) đối tượng native (bitmap) được `release()` đúng một lần và tệp tạm bị xóa hết dù lỗi xảy ra ở đâu.
// Cả hai đều không thấy được trên màn hình: chỉ lộ ra sau vài phút chụp liên tục trên máy thật.
// Thư viện ảnh, tệp tạm và `react-native` được thay bằng bản giả (mock.module có hiệu lực cho cả tiến trình test, nhưng các module này
// không có test nào khác dùng tới).

import { beforeEach, describe, expect, mock, test } from "bun:test"
import { encode } from "jpeg-js"
import { detectionSizeFor, frameSizeFor } from "./crop"
import type { GrabCamera } from "./grab-frame"

const ASPECT = 3 / 4
const DARK = 50
const BRIGHT = 200

const events: string[] = []
const removed: string[] = []
const opened: string[] = []
let calls = 0
let plan: { failRender?: number; failSave?: number; dropBase64?: number; wrongSize?: boolean } = {}

/** Một JPEG thật cỡ `width`×`height`: nửa trái tối, nửa phải sáng. Thư viện giả trả đúng cỡ mà người gọi xin (`resize`). */
function halfAndHalf(width: number, height: number): string {
  const data = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const v = x < width / 2 ? DARK : BRIGHT
      data.set([v, v, v, 255], (y * width + x) * 4)
    }
  return Buffer.from(encode({ data, width, height }, 90).data).toString("base64")
}

function manipulate(uri: string) {
  const n = ++calls
  opened.push(uri)
  let size = { width: 3000, height: 4000 }
  const context = {
    crop: () => context,
    resize: (requested: { width: number; height: number }) => {
      size = requested
      return context
    },
    renderAsync: async () => {
      if (plan.failRender === n) throw new Error(`render ${n} lỗi`)
      return {
        saveAsync: async () => {
          if (plan.failSave === n) throw new Error(`save ${n} lỗi`)
          events.push(`save${n}`)
          const out =
            plan.wrongSize === true ? { width: size.width + 2, height: size.height } : size
          return {
            uri: `file:///out${n}.jpg`,
            ...out,
            ...(plan.dropBase64 === n ? {} : { base64: halfAndHalf(out.width, out.height) }),
          }
        },
        release: () => events.push(`image${n}.release`),
      }
    },
    release: () => events.push(`context${n}.release`),
  }
  return context
}

mock.module("expo-image-manipulator", () => ({
  ImageManipulator: { manipulate },
  SaveFormat: { JPEG: "jpeg" },
}))
mock.module("./temp-file", () => ({ removeTemp: (uri: string) => removed.push(uri) }))
mock.module("./mirror", () => ({ MIRROR_PICTURE: false }))

const { grabCapture, grabFrame } = await import("./grab-frame")

const camera: GrabCamera = {
  takePictureAsync: async () => ({
    uri: "file:///photo.jpg",
    width: 3000,
    height: 4000,
    format: "jpg",
  }),
}

const count = (name: string) => events.filter((e) => e === name).length
const sorted = (xs: string[]) => [...xs].sort()

beforeEach(() => {
  events.length = 0
  removed.length = 0
  opened.length = 0
  calls = 0
  plan = {}
})

describe("grabCapture: ảnh gốc chỉ mở một lần", () => {
  test("có xin nhận diện: đúng MỘT lần mở ảnh gốc, ảnh nhận diện đúng cỡ và là chính ảnh trung gian", async () => {
    const { frame, detection } = await grabCapture(camera, ASPECT, true)
    const size = detectionSizeFor(ASPECT)
    expect(opened).toEqual(["file:///photo.jpg"])
    expect(calls).toBe(1)
    expect(detection).not.toBeNull()
    expect(detection?.width).toBe(size.width)
    expect(detection?.height).toBe(size.height)
    expect(detection?.base64).toBe(halfAndHalf(size.width, size.height))
    expect(frame.width).toBe(frameSizeFor(ASPECT).width)
    expect(frame.height).toBe(frameSizeFor(ASPECT).height)
  })

  test("ảnh chi tiết (cho bộ dò đường thẳng) có đúng cỡ ảnh nhận diện, có cả khi không xin nhận diện, và khung engine suy ra từ nó", async () => {
    const size = detectionSizeFor(ASPECT)
    for (const withDetection of [true, false]) {
      const { frame, detail } = await grabCapture(camera, ASPECT, withDetection)
      expect([detail.width, detail.height]).toEqual([size.width, size.height])
      expect(detail.luma.length).toBe(size.width * size.height)
      // Nửa trái tối, nửa phải sáng, đúng chỗ (cùng ảnh trung gian với khung engine).
      expect(Math.abs((detail.luma[60 * detail.width + 8] as number) - DARK)).toBeLessThan(8)
      expect(Math.abs((detail.luma[60 * detail.width + detail.width - 9] as number) - BRIGHT)).toBeLessThan(8)
      expect(frame.width).toBeLessThan(detail.width)
    }
  })

  test("không xin nhận diện: cũng đúng một lần mở, và không có ảnh nhận diện", async () => {
    const { frame, detection } = await grabCapture(camera, ASPECT, false)
    expect(opened).toEqual(["file:///photo.jpg"])
    expect(detection).toBeNull()
    expect(frame.height).toBe(frameSizeFor(ASPECT).height)
  })

  test("khung của engine là cùng một khung dù có xin nhận diện hay không (không nhảy theo từng lần)", async () => {
    const withDetection = await grabCapture(camera, ASPECT, true)
    const without = await grabCapture(camera, ASPECT, false)
    expect(Array.from(withDetection.frame.luma)).toEqual(Array.from(without.frame.luma))
  })

  test("khung của engine lấy từ ảnh trung gian: nửa trái tối, nửa phải sáng, đúng chỗ", async () => {
    const { frame } = await grabCapture(camera, ASPECT, false)
    for (const y of [5, 60, 120]) {
      expect(Math.abs((frame.luma[y * frame.width + 8] as number) - DARK)).toBeLessThan(8)
      expect(
        Math.abs((frame.luma[y * frame.width + frame.width - 9] as number) - BRIGHT)
      ).toBeLessThan(8)
    }
  })

  test("tỉ lệ khác (9:16): ảnh trung gian và khung đều đúng cỡ theo tỉ lệ đó", async () => {
    const aspect = 9 / 16
    const { frame, detection } = await grabCapture(camera, aspect, true)
    const frameSize = frameSizeFor(aspect)
    const detectionSize = detectionSizeFor(aspect)
    expect([frame.width, frame.height]).toEqual([frameSize.width, frameSize.height])
    expect([detection?.width, detection?.height]).toEqual([
      detectionSize.width,
      detectionSize.height,
    ])
    expect(calls).toBe(1)
  })

  test("mọi đối tượng native giải phóng đúng một lần, mọi tệp tạm bị xóa", async () => {
    await grabCapture(camera, ASPECT, true)
    expect(count("context1.release")).toBe(1)
    expect(count("image1.release")).toBe(1)
    expect(sorted(removed)).toEqual(["file:///out1.jpg", "file:///photo.jpg"])
  })

  test("grabFrame đi cùng đường: một lần mở, giải phóng đủ", async () => {
    const frame = await grabFrame(camera, ASPECT)
    expect(frame.width).toBe(frameSizeFor(ASPECT).width)
    expect(calls).toBe(1)
    expect(count("context1.release")).toBe(1)
    expect(count("image1.release")).toBe(1)
  })
})

describe("grabCapture: đường lỗi vẫn trả bộ nhớ", () => {
  test("lỗi lúc DỰNG ảnh (renderAsync): context được giải phóng, chưa có ảnh nào để giải phóng, ảnh gốc bị xóa", async () => {
    plan = { failRender: 1 }
    await expect(grabCapture(camera, ASPECT, true)).rejects.toThrow("render 1 lỗi")
    expect(count("context1.release")).toBe(1)
    expect(count("image1.release")).toBe(0)
    expect(removed).toEqual(["file:///photo.jpg"])
  })

  test("lỗi lúc LƯU ảnh: cả context lẫn ảnh được giải phóng, ảnh gốc bị xóa", async () => {
    plan = { failSave: 1 }
    await expect(grabCapture(camera, ASPECT, true)).rejects.toThrow("save 1 lỗi")
    expect(count("context1.release")).toBe(1)
    expect(count("image1.release")).toBe(1)
    expect(removed).toEqual(["file:///photo.jpg"])
  })

  test("lưu xong mà không có base64: báo lỗi nhưng tệp vừa lưu vẫn bị xóa và đối tượng được giải phóng", async () => {
    plan = { dropBase64: 1 }
    await expect(grabCapture(camera, ASPECT, true)).rejects.toThrow("Không lấy được dữ liệu ảnh")
    expect(count("context1.release")).toBe(1)
    expect(count("image1.release")).toBe(1)
    expect(sorted(removed)).toEqual(["file:///out1.jpg", "file:///photo.jpg"])
  })

  test("thư viện trả ảnh sai cỡ: báo lỗi rõ ràng, không đưa khung méo cho engine, vẫn dọn sạch", async () => {
    plan = { wrongSize: true }
    await expect(grabCapture(camera, ASPECT, false)).rejects.toThrow("sai kích thước")
    expect(count("context1.release")).toBe(1)
    expect(count("image1.release")).toBe(1)
    expect(sorted(removed)).toEqual(["file:///out1.jpg", "file:///photo.jpg"])
  })
})
