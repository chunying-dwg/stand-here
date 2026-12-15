// Gộp "chỗ đứng được" từ hai nguồn: suy từ độ sâu (ground-from-depth.ts, hình học, không biết mặt nước) và từ nhãn phân vùng (biết nước / cỏ / đường nhưng nhiễu ở rìa vùng).
//
// Quy tắc: CẢ HAI cùng đồng ý (nhỏ nhất từng ô) khi có cả hai nguồn. Nguồn nào thiếu thì dùng nguồn còn lại; thiếu cả hai thì không có dữ liệu "đất".
// Vì sao không lấy hợp: độ sâu coi mặt nước phẳng là sàn, nhãn thì biết đó là nước; lấy hợp thì khung vẫn rơi xuống nước. Lấy giao thì chỗ nào MỘT nguồn nghi ngờ là chân không đặt ở đó.
// Đo trên 21 cảnh không người (prototype/review/compare-ground.ts): dải chân có ≥30% là nước: chỉ độ sâu 8/21, chỉ nhãn 4/21, giao 3/21.
// Thuần TypeScript, có test.

import type { SceneUnderstanding } from "../engine"

/** Giao của hai lưới "đứng được" (1 / 0) cùng cỡ; một bên null thì lấy bên kia; cả hai null thì null. Lưới khác cỡ là lỗi lập trình nên ném. */
export function combineGround(
  a: ArrayLike<number> | null,
  b: ArrayLike<number> | null
): ArrayLike<number> | null {
  if (a === null) return b
  if (b === null) return a
  if (a.length !== b.length)
    throw new Error(`combineGround: hai lưới khác cỡ (${a.length} và ${b.length} ô)`)
  const out = new Float32Array(a.length)
  for (let i = 0; i < a.length; i++) out[i] = Math.min(a[i] as number, b[i] as number)
  return out
}

/**
 * Thêm lưới "đất" từ nhãn vào cảnh đã có (độ sâu). `ground` null thì trả nguyên `scene`; `scene` null thì dựng cảnh chỉ có đất.
 * Cảnh đã có đất (suy từ độ sâu) thì giao với nó.
 */
export function withLabelGround(
  scene: SceneUnderstanding | null,
  ground: ArrayLike<number> | null,
  width: number,
  height: number
): SceneUnderstanding | null {
  if (ground === null) return scene
  if (ground.length !== width * height)
    throw new Error(`withLabelGround: lưới đất có ${ground.length} ô, cần ${width}×${height}`)
  if (scene === null) return { width, height, ground }
  if (scene.width !== width || scene.height !== height)
    throw new Error(
      `withLabelGround: cảnh ${scene.width}×${scene.height} không khớp ${width}×${height}`
    )
  return { ...scene, ground: combineGround(scene.ground ?? null, ground) ?? ground }
}

/**
 * Thêm lưới cửa / cửa sổ từ nhãn vào cảnh đã có (cho "khung trong khung"). `openings` null thì trả nguyên `scene`; `scene` null thì dựng cảnh chỉ có ô cửa.
 * Cảnh đã có ô cửa thì lấy lớn hơn từng ô (hai nguồn chỉ cho phép thêm cửa, không bớt).
 */
export function withLabelOpenings(
  scene: SceneUnderstanding | null,
  openings: ArrayLike<number> | null,
  width: number,
  height: number
): SceneUnderstanding | null {
  if (openings === null) return scene
  if (openings.length !== width * height)
    throw new Error(`withLabelOpenings: lưới cửa có ${openings.length} ô, cần ${width}×${height}`)
  if (scene === null) return { width, height, openings }
  if (scene.width !== width || scene.height !== height)
    throw new Error(`withLabelOpenings: cảnh ${scene.width}×${scene.height} không khớp ${width}×${height}`)
  if (scene.openings === undefined) return { ...scene, openings }
  const merged = new Float32Array(openings.length)
  for (let i = 0; i < merged.length; i++) merged[i] = Math.max(scene.openings[i] as number, openings[i] as number)
  return { ...scene, openings: merged }
}
