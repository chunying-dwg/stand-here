// Đổi base64 → byte không dùng atob/Buffer (không chắc có mặt ở mọi runtime React Native).

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
const LOOKUP = new Int16Array(128).fill(-1)
for (let i = 0; i < ALPHABET.length; i++) LOOKUP[ALPHABET.charCodeAt(i)] = i

/** Chấp nhận cả data URI ("data:image/jpeg;base64,...") và chuỗi trần; bỏ khoảng trắng; báo lỗi nếu có ký tự lạ. */
export function base64ToBytes(input: string): Uint8Array {
  const comma = input.indexOf(",")
  const body = (input.startsWith("data:") && comma >= 0 ? input.slice(comma + 1) : input).replace(
    /\s+/g,
    ""
  )
  const clean = body.replace(/=+$/, "")
  if (clean.length % 4 === 1) throw new Error("base64 không hợp lệ: độ dài không đúng")
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4))
  let acc = 0
  let bits = 0
  let o = 0
  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i)
    const v = code < 128 ? (LOOKUP[code] as number) : -1
    if (v < 0) throw new Error(`base64 không hợp lệ: ký tự lạ tại vị trí ${i}`)
    acc = (acc << 6) | v
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out[o++] = (acc >> bits) & 0xff
    }
  }
  return out
}
