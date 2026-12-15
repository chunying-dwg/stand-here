// Bốn cảnh mẫu vẽ bằng canvas 2D (không phải ảnh thật) để thử engine khi không có camera.
// Mỗi cảnh cố ý có một đặc điểm engine phải xử lý: cửa sổ chói, nền lộn xộn một bên, đường chân trời, phòng tối.

export const SCENE_W = 480
export const SCENE_H = 640

export type SceneId = "window" | "clutter" | "horizon" | "dark"

export const SCENES: readonly { id: SceneId; label: string }[] = [
  { id: "window", label: "Cửa sổ chói bên trái" },
  { id: "clutter", label: "Nền lộn xộn bên phải" },
  { id: "horizon", label: "Đường chân trời" },
  { id: "dark", label: "Phòng tối" },
]

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function drawScene(ctx: CanvasRenderingContext2D, id: SceneId): void {
  ctx.clearRect(0, 0, SCENE_W, SCENE_H)
  switch (id) {
    case "window":
      return drawWindowRoom(ctx)
    case "clutter":
      return drawClutter(ctx)
    case "horizon":
      return drawHorizon(ctx)
    case "dark":
      return drawDark(ctx)
    default: {
      const unreachable: never = id
      throw new Error(`Cảnh không biết: ${String(unreachable)}`)
    }
  }
}

function drawWindowRoom(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = "#cdbfa8"
  ctx.fillRect(0, 0, SCENE_W, SCENE_H)
  ctx.fillStyle = "#a89478"
  ctx.fillRect(0, 540, SCENE_W, 100)
  // ô cửa sổ sáng chói
  ctx.fillStyle = "#fffdf4"
  ctx.fillRect(14, 90, 200, 330)
  ctx.strokeStyle = "#8a7a62"
  ctx.lineWidth = 6
  ctx.strokeRect(14, 90, 200, 330)
  ctx.beginPath()
  ctx.moveTo(114, 90)
  ctx.lineTo(114, 420)
  ctx.moveTo(14, 255)
  ctx.lineTo(214, 255)
  ctx.stroke()
}

function drawClutter(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = "#d8d2c6"
  ctx.fillRect(0, 0, SCENE_W, SCENE_H)
  ctx.fillStyle = "#b9ae9a"
  ctx.fillRect(0, 560, SCENE_W, 80)
  // kệ sách nhiều màu chiếm nửa phải
  const random = mulberry32(7)
  const colors = ["#c0392b", "#2c6fa8", "#d4a017", "#27795a", "#6c3483", "#e67e22", "#1f1f1f"]
  ctx.fillStyle = "#6b4f33"
  ctx.fillRect(250, 40, 220, 520)
  for (let shelf = 0; shelf < 6; shelf++) {
    const top = 60 + shelf * 84
    let x = 258
    while (x < 455) {
      const w = 8 + random() * 16
      const h = 40 + random() * 30
      ctx.fillStyle = colors[Math.floor(random() * colors.length)] ?? "#222"
      ctx.fillRect(x, top + (72 - h), w, h)
      x += w + 1
    }
    ctx.fillStyle = "#4a3622"
    ctx.fillRect(250, top + 74, 220, 6)
  }
}

function drawHorizon(ctx: CanvasRenderingContext2D): void {
  const horizonY = Math.round(SCENE_H * 0.38)
  const sky = ctx.createLinearGradient(0, 0, 0, horizonY)
  sky.addColorStop(0, "#7fb6e6")
  sky.addColorStop(1, "#cfe6f7")
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, SCENE_W, horizonY)
  const sea = ctx.createLinearGradient(0, horizonY, 0, SCENE_H)
  sea.addColorStop(0, "#2d6d8c")
  sea.addColorStop(1, "#1b4a63")
  ctx.fillStyle = sea
  ctx.fillRect(0, horizonY, SCENE_W, SCENE_H - horizonY)
}

function drawDark(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = "#141417"
  ctx.fillRect(0, 0, SCENE_W, SCENE_H)
  const glow = ctx.createRadialGradient(400, 150, 4, 400, 150, 150)
  glow.addColorStop(0, "#fff2c2")
  glow.addColorStop(1, "rgba(255,242,194,0)")
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, SCENE_W, SCENE_H)
}
