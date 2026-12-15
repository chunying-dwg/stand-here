// Đưa một ảnh bất kỳ về đúng khung engine nhìn thấy trong app: dựng thẳng theo EXIF, cắt chính giữa tỉ lệ 3:4, thu về 480×640.
// Nhãn được vẽ trên chính tệp này nên không có chuyện lệch khung giữa lúc gán nhãn và lúc chấm điểm.
import sharp from "sharp"
import { coverCrop } from "../../src/capture/crop"
import { FRAME_HEIGHT, FRAME_WIDTH } from "./manifest"

export async function makeFrame(input: Buffer | string, outPath: string): Promise<void> {
  const { data, info } = await sharp(input).rotate().toBuffer({ resolveWithObject: true })
  const c = coverCrop(info.width, info.height, FRAME_WIDTH / FRAME_HEIGHT)
  await sharp(data)
    .extract({ left: c.originX, top: c.originY, width: c.width, height: c.height })
    .resize(FRAME_WIDTH, FRAME_HEIGHT)
    .jpeg({ quality: 88 })
    .toFile(outPath)
}
