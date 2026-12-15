import type { Frame } from "../engine"

/** RGBA → độ sáng 0..255 theo hệ số BT.601 (77/150/29 trên 256, làm tròn). Bỏ kênh alpha. */
export function rgbaToFrame(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number
): Frame {
  if (rgba.length < width * height * 4)
    throw new Error(`rgbaToFrame: cần ${width * height * 4} byte, chỉ có ${rgba.length}`)
  const luma = new Uint8Array(width * height)
  for (let i = 0; i < luma.length; i++) {
    const p = i * 4
    luma[i] = (77 * (rgba[p] as number) + 150 * (rgba[p + 1] as number) + 29 * (rgba[p + 2] as number) + 128) >> 8
  }
  return { width, height, luma }
}
