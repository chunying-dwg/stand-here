// Kết quả của các khối học máy (YOLO-seg, độ sâu, OpenCV) cho một ảnh, lưu ra đĩa để chấm điểm hàng loạt mà không phải chạy lại mô hình.
// Chỉ engine (rẻ, vài ms) được chạy lại mỗi lần chấm, nên so các cấu hình hoặc chỉnh trọng số rất nhanh.
import type { Frame, LineSegment } from "../../src/engine"
import { GRID_H, GRID_W } from "./metrics"

export type BuiltScene = {
  readonly frame: Frame
  readonly occupancy: Float32Array
  readonly closeness: Float32Array
  readonly lines: readonly LineSegment[]
}

export type SceneModels = { readonly yolo: string; readonly depth: string; readonly depthWidth: number }

export type CacheFile = {
  readonly version: 1
  readonly id: string
  readonly models: SceneModels
  readonly builtAt: string
  readonly frame: string
  readonly occupancy: string
  readonly closeness: string
  readonly lines: readonly (readonly number[])[]
}

const b64 = (a: ArrayBufferView): string => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString("base64")

export function encodeScene(id: string, scene: BuiltScene, models: SceneModels, builtAt: string): CacheFile {
  return {
    version: 1,
    id,
    models,
    builtAt,
    frame: b64(scene.frame.luma),
    occupancy: b64(scene.occupancy),
    closeness: b64(scene.closeness),
    lines: scene.lines.map((l) => [l.x1, l.y1, l.x2, l.y2]),
  }
}

function floats(text: unknown, name: string): Float32Array {
  if (typeof text !== "string") throw new Error(`cache.${name}: cần chuỗi base64`)
  const buf = Buffer.from(text, "base64")
  if (buf.byteLength !== GRID_W * GRID_H * 4) throw new Error(`cache.${name}: cần ${GRID_W * GRID_H * 4} byte, có ${buf.byteLength}`)
  const out = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength))
  for (let i = 0; i < out.length; i++) {
    const v = out[i] as number
    if (!Number.isFinite(v) || v < -1e-6 || v > 1 + 1e-6) throw new Error(`cache.${name}[${i}]: ${v} ngoài khoảng 0..1`)
  }
  return out
}

export function decodeScene(raw: unknown): { id: string; models: SceneModels; builtAt: string; scene: BuiltScene } {
  if (typeof raw !== "object" || raw === null) throw new Error("cache: cần một đối tượng")
  const r = raw as Record<string, unknown>
  if (r.version !== 1) throw new Error(`cache.version: cần 1, nhận được ${String(r.version)}`)
  if (typeof r.id !== "string" || typeof r.builtAt !== "string") throw new Error("cache: thiếu id hoặc builtAt")
  const m = r.models as Record<string, unknown> | undefined
  if (m === undefined || typeof m.yolo !== "string" || typeof m.depth !== "string" || typeof m.depthWidth !== "number") throw new Error("cache.models: thiếu thông tin mô hình")
  if (typeof r.frame !== "string") throw new Error("cache.frame: cần chuỗi base64")
  const luma = new Uint8Array(Buffer.from(r.frame, "base64"))
  if (luma.length !== GRID_W * GRID_H) throw new Error(`cache.frame: cần ${GRID_W * GRID_H} điểm ảnh, có ${luma.length}`)
  if (!Array.isArray(r.lines)) throw new Error("cache.lines: cần một mảng")
  const lines = r.lines.map((l: unknown, i): LineSegment => {
    if (!Array.isArray(l) || l.length !== 4 || l.some((v) => typeof v !== "number" || !Number.isFinite(v))) throw new Error(`cache.lines[${i}]: cần 4 số hữu hạn`)
    return { x1: l[0] as number, y1: l[1] as number, x2: l[2] as number, y2: l[3] as number }
  })
  return {
    id: r.id,
    models: { yolo: m.yolo, depth: m.depth, depthWidth: m.depthWidth },
    builtAt: r.builtAt,
    scene: { frame: { width: GRID_W, height: GRID_H, luma }, occupancy: floats(r.occupancy, "occupancy"), closeness: floats(r.closeness, "closeness"), lines },
  }
}

export const sameModels = (a: SceneModels, b: SceneModels): boolean => a.yolo === b.yolo && a.depth === b.depth && a.depthWidth === b.depthWidth
