import { describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"

/** Độ dài và SHA-256 của mô hình đóng gói sẵn (bảng ở assets/models/README.md). Tệp bị đổi hoặc hỏng thì app nạp mô hình sai mà không báo gì. */
const BUNDLED = {
  "deeplabv3-ade20k32-int8.tflite": {
    bytes: 3934592,
    sha256: "b76bb2b5895b922868b5b7a20225f37a182ec796878b1242400761deecd2e6e1",
  },
  "efficientdet-lite0-person-int8.tflite": {
    bytes: 4563519,
    sha256: "2e04c53bfeac0ac2a30c057c7e2a777594ce39baaac35a92f74fb1e8c4fc4e0b",
  },
} as const

describe("mô hình đóng gói sẵn", () => {
  for (const [name, expected] of Object.entries(BUNDLED)) {
    test(`${name}: đúng độ dài và mã băm đã ghim`, () => {
      const bytes = readFileSync(join(import.meta.dir, "../../assets/models", name))
      expect(bytes.length).toBe(expected.bytes)
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(expected.sha256)
    })
  }

  test("README liệt kê đúng những mã băm này", () => {
    const readme = readFileSync(join(import.meta.dir, "../../assets/models/README.md"), "utf8")
    for (const expected of Object.values(BUNDLED)) expect(readme).toContain(expected.sha256)
  })
})
