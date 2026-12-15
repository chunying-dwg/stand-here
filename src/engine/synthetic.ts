// Cảnh tổng hợp có đáp án biết trước, dùng cho test và trang demo. Mọi cảnh đều xác định (cùng seed → cùng ảnh).

import type { Frame } from "./types"

export const SYNTH_WIDTH = 96
export const SYNTH_HEIGHT = 128

/** Bộ sinh số giả ngẫu nhiên xác định (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Pixel = (nx: number, ny: number) => number

/** Dựng khung hình từ hàm độ sáng theo tọa độ chuẩn hóa, cộng nhiễu nhẹ ±noise giống nhiễu cảm biến. */
export function makeFrame(
  fn: Pixel,
  seed = 1,
  noise = 3,
  width = SYNTH_WIDTH,
  height = SYNTH_HEIGHT
): Frame {
  const random = rng(seed)
  const luma = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = fn((x + 0.5) / width, (y + 0.5) / height) + (random() * 2 - 1) * noise
      luma[y * width + x] = Math.max(0, Math.min(255, Math.round(v)))
    }
  }
  return { width, height, luma }
}

const inBox = (nx: number, ny: number, x0: number, y0: number, x1: number, y1: number): boolean =>
  nx >= x0 && nx < x1 && ny >= y0 && ny < y1

/** Tường trống một màu. */
export const plainWall = (seed = 1): Frame => makeFrame(() => 150, seed)

/** Tường có ô cửa sổ sáng chói chiếm phần trái khung. */
export const windowOnLeft = (seed = 1): Frame =>
  makeFrame((nx, ny) => (inBox(nx, ny, 0.02, 0.12, 0.45, 0.65) ? 252 : 140), seed)

/** Gương của windowOnLeft: ô cửa sổ sáng chói chiếm phần phải khung. */
export const windowOnRight = (seed = 1): Frame =>
  makeFrame((nx, ny) => (inBox(nx, ny, 0.55, 0.12, 0.98, 0.65) ? 252 : 140), seed)

/** Tường sạch bên trái, nửa phải đầy đồ đạc (nhiễu độ sáng mạnh theo từng pixel). */
export const clutterOnRight = (seed = 1): Frame => {
  const random = rng(seed + 100)
  return makeFrame((nx) => (nx > 0.5 ? 150 + (random() * 2 - 1) * 70 : 150), seed)
}

/** Trời sáng phía trên, đất tối phía dưới, đường chân trời tại `horizonY` (0..1). */
export const horizonAt = (horizonY: number, seed = 1): Frame =>
  makeFrame((_nx, ny) => (ny < horizonY ? 200 : 90), seed)

/** Cả cảnh thiếu sáng. */
export const darkRoom = (seed = 1): Frame => makeFrame(() => 18, seed)

/** Cả cảnh nhiều chi tiết ở mọi chỗ. */
export const busyEverywhere = (seed = 1): Frame => {
  const random = rng(seed + 200)
  return makeFrame(() => 128 + (random() * 2 - 1) * 80, seed)
}

/** Cảnh ngẫu nhiên nhưng có cấu trúc (nền + vài hình chữ nhật sáng/tối + nhiễu), dùng để kiểm tra các bất biến. */
export function randomScene(seed: number): Frame {
  const random = rng(seed)
  const base = 60 + random() * 140
  const boxes = Array.from({ length: 1 + Math.floor(random() * 4) }, () => {
    const x0 = random() * 0.7
    const y0 = random() * 0.7
    return {
      x0,
      y0,
      x1: x0 + 0.1 + random() * 0.3,
      y1: y0 + 0.1 + random() * 0.3,
      v: random() * 255,
    }
  })
  const noise = random() * 40
  return makeFrame(
    (nx, ny) => {
      for (const b of boxes) if (inBox(nx, ny, b.x0, b.y0, b.x1, b.y1)) return b.v
      return base
    },
    seed,
    noise
  )
}
