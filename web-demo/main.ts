import {
  analyzeFrame,
  type Frame,
  RectStabilizer,
  type StableSuggestion,
  suggestionMessages,
} from "../src/engine"
import { drawScene, SCENE_H, SCENE_W, SCENES, type SceneId } from "./scenes"

const FRAME_W = 96
const FRAME_H = 128
const INTERVAL_MS = 66

function $<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id)
  if (el === null) throw new Error(`Thiếu phần tử #${id}`)
  return el as T
}

const video = $<HTMLVideoElement>("video")
const sceneCanvas = $<HTMLCanvasElement>("scene")
const targetEl = $("target")
const horizonEl = $("horizon")
const statusEl = $("status")
const hintsEl = $("hints")
const sceneCtx = sceneCanvas.getContext("2d")
if (sceneCtx === null) throw new Error("Trình duyệt không hỗ trợ canvas 2D")

const small = document.createElement("canvas")
small.width = FRAME_W
small.height = FRAME_H
const smallCtx = small.getContext("2d", { willReadFrequently: true })
if (smallCtx === null) throw new Error("Trình duyệt không hỗ trợ canvas 2D")

const stabilizer = new RectStabilizer()
type Source = "none" | "camera" | "canvas"
let source: Source = "none"
let stream: MediaStream | null = null

/** Thu nhỏ nguồn về 96×128 (cắt kiểu "cover" cho đúng khung 3:4 đang hiển thị) rồi đổi sang độ sáng. */
function grabFrame(): Frame | null {
  const el: CanvasImageSource | null =
    source === "camera" ? video : source === "canvas" ? sceneCanvas : null
  if (el === null) return null
  const sw = source === "camera" ? video.videoWidth : SCENE_W
  const sh = source === "camera" ? video.videoHeight : SCENE_H
  if (sw === 0 || sh === 0) return null
  const targetAspect = FRAME_W / FRAME_H
  let cw = sw
  let ch = sw / targetAspect
  if (ch > sh) {
    ch = sh
    cw = sh * targetAspect
  }
  smallCtx?.drawImage(el, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, FRAME_W, FRAME_H)
  const rgba = smallCtx?.getImageData(0, 0, FRAME_W, FRAME_H).data
  if (rgba === undefined) return null
  const luma = new Uint8Array(FRAME_W * FRAME_H)
  for (let i = 0; i < luma.length; i++) {
    luma[i] = Math.round(
      0.299 * (rgba[i * 4] as number) +
        0.587 * (rgba[i * 4 + 1] as number) +
        0.114 * (rgba[i * 4 + 2] as number)
    )
  }
  return { width: FRAME_W, height: FRAME_H, luma }
}

function render(result: StableSuggestion, ms: number): void {
  const { rect, suggestion } = result
  Object.assign(targetEl.style, {
    display: "block",
    left: `${rect.x * 100}%`,
    top: `${rect.y * 100}%`,
    width: `${rect.w * 100}%`,
    height: `${rect.h * 100}%`,
  })
  if (suggestion.horizon === null) horizonEl.style.display = "none"
  else Object.assign(horizonEl.style, { display: "block", top: `${suggestion.horizon.y * 100}%` })

  hintsEl.replaceChildren(
    ...suggestionMessages(suggestion).map((line) => {
      const li = document.createElement("li")
      li.textContent = line
      return li
    })
  )
  $("confidence").textContent = suggestion.confidence.toFixed(2)
  $("confidence-bar").style.width = `${Math.round(suggestion.confidence * 100)}%`
  $("score").textContent = suggestion.score.toFixed(3)
  $("horizon-info").textContent =
    suggestion.horizon === null
      ? "không có"
      : `y=${suggestion.horizon.y.toFixed(2)} (độ rõ ${suggestion.horizon.strength.toFixed(2)})`
  $("ms").textContent = `${ms.toFixed(2)} ms/khung`
  $("holding").textContent = result.sceneChanged
    ? "đổi cảnh"
    : result.holding
      ? "đang giữ khung"
      : "vừa đổi khung"
}

function tick(): void {
  const frame = grabFrame()
  if (frame === null) return
  const start = performance.now()
  const result = stabilizer.update(frame, analyzeFrame(frame))
  render(result, performance.now() - start)
}

function stopCamera(): void {
  for (const track of stream?.getTracks() ?? []) track.stop()
  stream = null
  video.srcObject = null
  video.hidden = true
  $("btn-camera").setAttribute("aria-pressed", "false")
}

function useCanvasSource(): void {
  stopCamera()
  sceneCanvas.hidden = false
  source = "canvas"
  stabilizer.reset()
  statusEl.textContent = ""
}

async function startCamera(): Promise<void> {
  statusEl.textContent = ""
  if (navigator.mediaDevices?.getUserMedia === undefined) {
    statusEl.textContent = "Trình duyệt này không cho dùng camera (cần https hoặc localhost)."
    return
  }
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment" },
      audio: false,
    })
  } catch (error) {
    const name = error instanceof DOMException ? error.name : ""
    statusEl.textContent =
      name === "NotAllowedError"
        ? "Bạn chưa cho phép dùng camera. Cấp quyền rồi bấm lại, hoặc dùng ảnh/cảnh mẫu."
        : "Không mở được camera. Thử cảnh mẫu hoặc chọn ảnh."
    return
  }
  video.srcObject = stream
  await video.play()
  video.hidden = false
  sceneCanvas.hidden = true
  source = "camera"
  stabilizer.reset()
  $("btn-camera").setAttribute("aria-pressed", "true")
  for (const b of document.querySelectorAll("#scenes button"))
    b.setAttribute("aria-pressed", "false")
}

function pressScene(id: SceneId): void {
  for (const b of document.querySelectorAll<HTMLButtonElement>("#scenes button"))
    b.setAttribute("aria-pressed", String(b.dataset.scene === id))
}

function showScene(id: SceneId): void {
  useCanvasSource()
  drawScene(sceneCtx as CanvasRenderingContext2D, id)
  pressScene(id)
}

async function showFile(file: File): Promise<void> {
  const bitmap = await createImageBitmap(file)
  useCanvasSource()
  const ctx = sceneCtx as CanvasRenderingContext2D
  // vẽ kiểu "cover" vào canvas 3:4
  const scale = Math.max(SCENE_W / bitmap.width, SCENE_H / bitmap.height)
  const w = bitmap.width * scale
  const h = bitmap.height * scale
  ctx.drawImage(bitmap, (SCENE_W - w) / 2, (SCENE_H - h) / 2, w, h)
  bitmap.close()
  for (const b of document.querySelectorAll("#scenes button"))
    b.setAttribute("aria-pressed", "false")
}

for (const scene of SCENES) {
  const button = document.createElement("button")
  button.type = "button"
  button.textContent = scene.label
  button.dataset.scene = scene.id
  button.setAttribute("aria-pressed", "false")
  button.addEventListener("click", () => showScene(scene.id))
  $("scenes").append(button)
}
$("btn-camera").addEventListener("click", () => void startCamera())
$<HTMLInputElement>("file").addEventListener("change", (event) => {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (file !== undefined) void showFile(file)
})

showScene("window")
setInterval(tick, INTERVAL_MS)
