// Giao diện gán nhãn chạy trong trình duyệt. Không hiện gợi ý của engine: người gán phải quyết định trước khi biết máy nghĩ gì.
import type { Rect } from "../../../src/engine"
import { DEFAULT_SUBJECT_ASPECT } from "../../../src/engine"
import { annotatorSlug, isComplete, LABEL_VERSION, type LabelItem, MIN_BOX_SIDE } from "../labels"

type Mode = "good" | "bad"
type Entry = { readonly id: string; readonly sceneType: string; readonly title: string; readonly license: string; readonly author?: string; readonly url?: string }

const FRAME_W = 480
const FRAME_H = 640
const GHOST_HEIGHT = 0.7
const STORAGE_KEY = "standhere.annotator"

function el<T extends HTMLElement>(id: string): T {
  const e = document.getElementById(id)
  if (e === null) throw new Error(`thiếu phần tử #${id}`)
  return e as T
}
const canvas = el<HTMLCanvasElement>("c")
const ctx = canvas.getContext("2d") as CanvasRenderingContext2D
const image = new Image()

let entries: Entry[] = []
let labels: Record<string, LabelItem> = {}
let annotator = ""
let index = 0
let mode: Mode = "good"
let selected: { kind: Mode; i: number } | null = null
let drag: { x0: number; y0: number; x1: number; y1: number; cx: number; cy: number } | null = null
let pointer: { x: number; y: number } | null = null
let rev = 0
let savedRev = 0
let saving = false
let saveTimer: ReturnType<typeof setTimeout> | undefined

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v))
const current = (): Entry => entries[index] as Entry

function stateOf(id: string): "done" | "part" | "none" | "skip" {
  const item = labels[id]
  if (item === undefined) return "none"
  if (item.status === "excluded") return "skip"
  return isComplete(item) ? "done" : "part"
}

function setStatus(text: string, error = false): void {
  const s = el("status")
  s.textContent = text
  s.className = error ? "err" : ""
}

// ---- lưu ----
function scheduleSave(delay = 500): void {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => void save(), delay)
}

async function save(): Promise<void> {
  if (saving || annotator === "") return
  saving = true
  const sent = rev
  setStatus("Đang lưu…")
  try {
    const res = await fetch(`/api/labels/${encodeURIComponent(annotatorSlug(annotator))}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ version: LABEL_VERSION, annotator, updatedAt: new Date().toISOString(), items: labels }),
    })
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string }
      throw new Error(body.error ?? `HTTP ${res.status}`)
    }
    savedRev = sent
    setStatus(rev === savedRev ? "Đã lưu" : "Đang lưu…")
    if (rev !== savedRev) scheduleSave(0)
  } catch (e) {
    setStatus(`Chưa lưu được (${e instanceof Error ? e.message : String(e)}). Thử lại sau 5 giây; đừng đóng trang.`, true)
    scheduleSave(5000)
  } finally {
    saving = false
  }
}

window.addEventListener("beforeunload", (e) => {
  if (rev !== savedRev) e.preventDefault()
})

// ---- sửa nhãn ----
const isEmpty = (i: LabelItem): boolean => i.status === "labeled" && !i.noGoodSpot && i.good.length === 0 && i.bad.length === 0 && i.note === undefined

function commit(update: (cur: LabelItem) => LabelItem): void {
  const id = current().id
  const next = update(labels[id] ?? { status: "labeled", noGoodSpot: false, good: [], bad: [] })
  const copy = { ...labels }
  if (isEmpty(next)) delete copy[id]
  else copy[id] = next
  labels = copy
  rev++
  scheduleSave()
  render()
}

const listOf = (item: LabelItem, kind: Mode): readonly Rect[] => (kind === "good" ? item.good : item.bad)
const withList = (item: LabelItem, kind: Mode, list: readonly Rect[]): LabelItem => (kind === "good" ? { ...item, good: list } : { ...item, bad: list })

function addBox(kind: Mode, box: Rect): void {
  commit((cur) => {
    const base = kind === "good" && cur.noGoodSpot ? { ...cur, noGoodSpot: false } : cur // vẽ vùng tốt nghĩa là có chỗ đẹp
    return withList(base, kind, [...listOf(base, kind), box])
  })
  selected = { kind, i: listOf(labels[current().id] as LabelItem, kind).length - 1 }
  render()
}

function removeSelected(): void {
  const sel = selected
  if (sel === null) return
  commit((cur) => withList(cur, sel.kind, listOf(cur, sel.kind).filter((_, i) => i !== sel.i)))
  selected = null
  render()
}

function undo(): void {
  const item = labels[current().id]
  if (item === undefined) return
  const kind: Mode = item.bad.length > 0 && (mode === "bad" || item.good.length === 0) ? "bad" : "good"
  if (listOf(item, kind).length === 0) return
  commit((cur) => withList(cur, kind, listOf(cur, kind).slice(0, -1)))
  selected = null
  render()
}

// ---- vẽ ----
function paintBox(r: Rect, kind: Mode, isSel: boolean): void {
  const x = r.x * FRAME_W
  const y = r.y * FRAME_H
  const w = r.w * FRAME_W
  const h = r.h * FRAME_H
  ctx.fillStyle = kind === "good" ? "rgba(40,200,90,0.28)" : "rgba(230,60,60,0.28)"
  ctx.strokeStyle = kind === "good" ? "#28c85a" : "#e63c3c"
  ctx.lineWidth = isSel ? 4 : 2
  ctx.setLineDash(isSel ? [8, 5] : [])
  ctx.fillRect(x, y, w, h)
  ctx.strokeRect(x, y, w, h)
  ctx.setLineDash([])
}

function ghostRect(): Rect | null {
  if (pointer === null || !el<HTMLInputElement>("ghost").checked) return null
  const h = GHOST_HEIGHT
  const w = (DEFAULT_SUBJECT_ASPECT * h) / (FRAME_W / FRAME_H)
  return { x: Math.min(1 - w, Math.max(0, pointer.x - w / 2)), y: Math.min(1 - h, Math.max(0, pointer.y - h / 2)), w, h }
}

function render(): void {
  if (entries.length === 0) return
  const e = current()
  const item = labels[e.id]
  ctx.clearRect(0, 0, FRAME_W, FRAME_H)
  if (image.complete && image.naturalWidth > 0) ctx.drawImage(image, 0, 0, FRAME_W, FRAME_H)
  for (const kind of ["good", "bad"] as const) {
    const list = item === undefined ? [] : listOf(item, kind)
    list.forEach((r, i) => paintBox(r, kind, selected?.kind === kind && selected.i === i))
  }
  if (drag !== null) paintBox({ x: Math.min(drag.x0, drag.x1), y: Math.min(drag.y0, drag.y1), w: Math.abs(drag.x1 - drag.x0), h: Math.abs(drag.y1 - drag.y0) }, mode, false)
  const g = ghostRect()
  if (g !== null) {
    ctx.strokeStyle = "rgba(255,255,255,0.9)"
    ctx.lineWidth = 2
    ctx.setLineDash([4, 4])
    ctx.strokeRect(g.x * FRAME_W, g.y * FRAME_H, g.w * FRAME_W, g.h * FRAME_H)
    ctx.setLineDash([])
    ctx.fillStyle = "rgba(255,255,255,0.9)"
    ctx.font = "12px sans-serif"
    ctx.fillText("cỡ người", g.x * FRAME_W + 4, g.y * FRAME_H + 14)
  }

  // bảng bên phải
  el("title").textContent = `Ảnh ${index + 1} / ${entries.length}`
  const meta = [e.sceneType, e.license, e.author, e.id].filter((v) => v !== undefined && v !== "").join(" · ")
  el("meta").textContent = meta
  el<HTMLInputElement>("none").checked = item?.noGoodSpot ?? false
  el<HTMLInputElement>("exclude").checked = item?.status === "excluded"
  const note = el<HTMLTextAreaElement>("note")
  if (document.activeElement !== note) note.value = item?.note ?? ""
  el("mode-good").setAttribute("aria-pressed", String(mode === "good"))
  el("mode-bad").setAttribute("aria-pressed", String(mode === "bad"))

  const boxes = el("boxes")
  boxes.replaceChildren()
  for (const kind of ["good", "bad"] as const) {
    const list = item === undefined ? [] : listOf(item, kind)
    list.forEach((r, i) => {
      const row = document.createElement("div")
      row.className = `item ${kind === "good" ? "g" : "b"}${selected?.kind === kind && selected.i === i ? " sel" : ""}`
      const label = document.createElement("span")
      label.textContent = `${kind === "good" ? "Tốt" : "Xấu"} #${i + 1}: ${Math.round(r.w * 100)}% × ${Math.round(r.h * 100)}%`
      const del = document.createElement("button")
      del.className = "btn"
      del.textContent = "Xóa"
      del.addEventListener("click", () => {
        selected = { kind, i }
        removeSelected()
      })
      row.append(label, del)
      row.addEventListener("click", () => {
        selected = { kind, i }
        render()
      })
      boxes.append(row)
    })
  }

  const done = entries.filter((x) => stateOf(x.id) === "done" || stateOf(x.id) === "skip").length
  el("progress").textContent = `${done} / ${entries.length} ảnh đã xong`
  const dots = el("dots")
  dots.replaceChildren()
  entries.forEach((x, i) => {
    const b = document.createElement("button")
    b.className = `${stateOf(x.id)}${i === index ? " cur" : ""}`
    b.title = `${i + 1}: ${x.sceneType}`
    b.addEventListener("click", () => go(i))
    dots.append(b)
  })
}

// ---- chuyển ảnh ----
function go(i: number): void {
  index = Math.min(entries.length - 1, Math.max(0, i))
  selected = null
  drag = null
  image.src = `/frames/${current().id}.jpg`
  render()
}

function jumpToIncomplete(): void {
  for (let step = 1; step <= entries.length; step++) {
    const i = (index + step) % entries.length
    const s = stateOf((entries[i] as Entry).id)
    if (s === "none" || s === "part") return go(i)
  }
  setStatus("Đã gán xong hết các ảnh. Cảm ơn bạn!")
}

// ---- chuột ----
function toFrame(ev: PointerEvent): { x: number; y: number } {
  const r = canvas.getBoundingClientRect()
  return { x: clamp01((ev.clientX - r.left) / r.width), y: clamp01((ev.clientY - r.top) / r.height) }
}

function hit(p: { x: number; y: number }): { kind: Mode; i: number } | null {
  const item = labels[current().id]
  if (item === undefined) return null
  for (const kind of ["bad", "good"] as const) {
    const list = listOf(item, kind)
    for (let i = list.length - 1; i >= 0; i--) {
      const r = list[i] as Rect
      if (p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) return { kind, i }
    }
  }
  return null
}

canvas.addEventListener("pointerdown", (ev) => {
  const p = toFrame(ev)
  canvas.setPointerCapture(ev.pointerId)
  drag = { x0: p.x, y0: p.y, x1: p.x, y1: p.y, cx: ev.clientX, cy: ev.clientY }
})
canvas.addEventListener("pointermove", (ev) => {
  const p = toFrame(ev)
  pointer = p
  if (drag !== null) {
    drag.x1 = p.x
    drag.y1 = p.y
  }
  render()
})
canvas.addEventListener("pointerleave", () => {
  pointer = null
  if (drag === null) render()
})
canvas.addEventListener("pointerup", (ev) => {
  const d = drag
  drag = null
  if (d === null) return
  const moved = Math.hypot(ev.clientX - d.cx, ev.clientY - d.cy)
  const box: Rect = { x: Math.min(d.x0, d.x1), y: Math.min(d.y0, d.y1), w: Math.abs(d.x1 - d.x0), h: Math.abs(d.y1 - d.y0) }
  if (moved < 5 || box.w < MIN_BOX_SIDE || box.h < MIN_BOX_SIDE) {
    selected = hit({ x: d.x0, y: d.y0 })
    render()
    return
  }
  addBox(mode, box)
})

// ---- điều khiển ----
el("mode-good").addEventListener("click", () => ((mode = "good"), render()))
el("mode-bad").addEventListener("click", () => ((mode = "bad"), render()))
el("undo").addEventListener("click", undo)
el("prev").addEventListener("click", () => go(index - 1))
el("next").addEventListener("click", () => go(index + 1))
el("jump").addEventListener("click", jumpToIncomplete)
el("ghost").addEventListener("change", render)
el("none").addEventListener("change", (ev) => {
  const on = (ev.target as HTMLInputElement).checked
  const item = labels[current().id]
  if (on && item !== undefined && item.good.length > 0 && !confirm("Tick ô này sẽ xóa các vùng 'Tốt' đã vẽ ở ảnh này. Tiếp tục?")) return render()
  commit((cur) => ({ ...cur, status: "labeled", noGoodSpot: on, good: on ? [] : cur.good }))
})
el("exclude").addEventListener("change", (ev) => {
  const on = (ev.target as HTMLInputElement).checked
  commit((cur) => ({ ...cur, status: on ? "excluded" : "labeled" }))
})
el("note").addEventListener("input", (ev) => {
  const text = (ev.target as HTMLTextAreaElement).value.slice(0, 500)
  commit((cur) => {
    const { note: _drop, ...rest } = cur
    return text.trim() === "" ? rest : { ...rest, note: text }
  })
})

window.addEventListener("keydown", (ev) => {
  const t = ev.target as HTMLElement
  if (t.tagName === "TEXTAREA" || t.tagName === "INPUT") return
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return
  switch (ev.key.toLowerCase()) {
    case "g": mode = "good"; render(); break
    case "b": mode = "bad"; render(); break
    case "z": undo(); break
    case "n": el<HTMLInputElement>("none").click(); break
    case "x": el<HTMLInputElement>("exclude").click(); break
    case "p": el<HTMLInputElement>("ghost").click(); break
    case "j": jumpToIncomplete(); break
    case "arrowleft": go(index - 1); break
    case "arrowright": go(index + 1); break
    case "delete":
    case "backspace": removeSelected(); break
  }
})

// ---- khởi động ----
image.addEventListener("load", render)

async function startSession(name: string): Promise<void> {
  const slug = annotatorSlug(name) // ném lỗi nếu tên không hợp lệ
  annotator = name
  el<HTMLInputElement>("who").value = name
  const manifest = (await (await fetch("/api/manifest")).json()) as { items: Entry[] }
  entries = manifest.items
  if (entries.length === 0) {
    el("title").textContent = "Chưa có ảnh nào"
    el("meta").textContent = "Chạy `bun run eval/fetch-commons.ts` hoặc `bun run eval/ingest.ts <ảnh…>` rồi tải lại trang."
    return
  }
  const res = await fetch(`/api/labels/${encodeURIComponent(slug)}`)
  labels = res.ok ? ((await res.json()) as { items: Record<string, LabelItem> }).items : {}
  rev = 0
  savedRev = 0
  const first = entries.findIndex((x) => stateOf(x.id) === "none" || stateOf(x.id) === "part")
  go(first < 0 ? 0 : first)
  setStatus(res.ok ? "Đã nạp nhãn trước đó của bạn" : "Bắt đầu một tệp nhãn mới")
}

const login = el<HTMLDialogElement>("login")
function askName(): void {
  el<HTMLInputElement>("login-name").value = localStorage.getItem(STORAGE_KEY) ?? ""
  login.showModal()
}
el("login-form").addEventListener("submit", (ev) => {
  const name = el<HTMLInputElement>("login-name").value.trim()
  try {
    annotatorSlug(name)
  } catch (e) {
    ev.preventDefault()
    el("login-err").textContent = e instanceof Error ? e.message : String(e)
    return
  }
  localStorage.setItem(STORAGE_KEY, name)
  void startSession(name).catch((e) => setStatus(`Lỗi khởi động: ${e instanceof Error ? e.message : String(e)}`, true))
})
el("who").addEventListener("click", askName)

const saved = localStorage.getItem(STORAGE_KEY)
if (saved !== null) void startSession(saved).catch(() => askName())
else askName()
