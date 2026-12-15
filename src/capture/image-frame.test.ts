import { describe, expect, test } from "bun:test"
import { encode } from "jpeg-js"
import { DETECTION_HEIGHT, frameSizeFor } from "./crop"
import { imageCaptureFromJpeg, resizeTarget } from "./image-frame"

describe("resizeTarget: cạnh dài về 320, không phóng to, số đo hỏng thì vẫn ra một đích dùng được", () => {
  test("ảnh ngang lớn: co theo chiều rộng", () => {
    expect(resizeTarget({ width: 4000, height: 3000 })).toEqual({ width: DETECTION_HEIGHT })
  })

  test("ảnh đứng lớn: co theo chiều cao", () => {
    expect(resizeTarget({ width: 3000, height: 4000 })).toEqual({ height: DETECTION_HEIGHT })
  })

  test("ảnh vuông lớn: co theo chiều rộng (hai cạnh bằng nhau thì cạnh nào cũng được, nhưng phải xác định)", () => {
    expect(resizeTarget({ width: 2000, height: 2000 })).toEqual({ width: DETECTION_HEIGHT })
  })

  test("ảnh đã nhỏ hơn hoặc bằng 320 ở cạnh dài thì giữ nguyên, không phóng to", () => {
    expect(resizeTarget({ width: 320, height: 200 })).toBeNull()
    expect(resizeTarget({ width: 200, height: 320 })).toBeNull()
    expect(resizeTarget({ width: 100, height: 80 })).toBeNull()
  })

  test("vừa quá 320 ở cạnh dài thì vẫn co (ranh giới)", () => {
    expect(resizeTarget({ width: 321, height: 100 })).toEqual({ width: DETECTION_HEIGHT })
  })

  test("bộ chọn ảnh báo 0 hoặc số hỏng: co theo chiều rộng (thư viện giữ tỉ lệ nên không méo)", () => {
    for (const size of [
      { width: 0, height: 0 },
      { width: 0, height: 3000 },
      { width: 4000, height: 0 },
      { width: Number.NaN, height: 100 },
      { width: -5, height: 100 },
    ])
      expect(resizeTarget(size)).toEqual({ width: DETECTION_HEIGHT })
  })
})

/** JPEG thật `width`×`height`: nửa trên tối (40), nửa dưới sáng (210). */
function topDarkBottomBright(width: number, height: number): string {
  const data = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      data.set(y < height / 2 ? [40, 40, 40, 255] : [210, 210, 210, 255], (y * width + x) * 4)
  return Buffer.from(encode({ data, width, height }, 90).data).toString("base64")
}

describe("imageCaptureFromJpeg", () => {
  test("ảnh ngang 320×240: khung engine theo đúng tỉ lệ 4:3 của chính ảnh, ảnh cho mô hình là chính JPEG đó", () => {
    const jpeg = topDarkBottomBright(320, 240)
    const { frame, detection } = imageCaptureFromJpeg(jpeg)
    const size = frameSizeFor(320 / 240)
    expect([frame.width, frame.height]).toEqual([size.width, size.height])
    expect(frame.width).toBeGreaterThan(frame.height)
    expect(detection).toEqual({ base64: jpeg, width: 320, height: 240 })
  })

  test("ảnh đứng 240×320: khung hẹp hơn cao, không bị ép về 3:4 hay vuông", () => {
    const { frame, detection } = imageCaptureFromJpeg(topDarkBottomBright(240, 320))
    const size = frameSizeFor(240 / 320)
    expect([frame.width, frame.height]).toEqual([size.width, size.height])
    expect([detection.width, detection.height]).toEqual([240, 320])
  })

  test("ảnh rất dài ngang (3:1): khung vẫn đủ rộng và độ phân giải theo tỉ lệ thật", () => {
    const { frame } = imageCaptureFromJpeg(topDarkBottomBright(320, 107))
    expect(frame.width / frame.height).toBeGreaterThan(2.5)
  })

  test("độ sáng đúng chỗ: nửa trên tối, nửa dưới sáng (không lật dọc, không đảo)", () => {
    const { frame } = imageCaptureFromJpeg(topDarkBottomBright(240, 320))
    const at = (x: number, y: number) => frame.luma[y * frame.width + x] as number
    expect(Math.abs(at(frame.width >> 1, 10) - 40)).toBeLessThan(10)
    expect(Math.abs(at(frame.width >> 1, frame.height - 10) - 210)).toBeLessThan(10)
  })

  test("dữ liệu không phải JPEG thì ném lỗi, không trả khung rác", () => {
    expect(() => imageCaptureFromJpeg(Buffer.from("không phải ảnh").toString("base64"))).toThrow()
  })
})
