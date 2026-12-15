import { describe, expect, test } from "bun:test"
import { BOX_WARNING, BOX_YELLOW, boxLook } from "./box-look"

describe("boxLook", () => {
  test("chưa biết hoặc đã trọn: vàng nét liền như trước", () => {
    expect(boxLook("unknown")).toEqual({ color: BOX_YELLOW, dashed: false, label: null })
    expect(boxLook("whole")).toMatchObject({ color: BOX_YELLOW, dashed: false })
  })

  test("chưa trọn: khác màu VÀ nét đứt (không chỉ dựa vào màu), có nhãn nói rõ việc cần làm", () => {
    const cut = boxLook("cut")
    expect(cut.color).toBe(BOX_WARNING)
    expect(cut.color).not.toBe(BOX_YELLOW)
    expect(cut.dashed).toBe(true)
    expect(cut.label).toContain("chưa nằm trọn")
  })

  test("chỉ trạng thái 'cut' mới nét đứt; nhãn của 'whole' và 'cut' khác nhau", () => {
    expect((["unknown", "whole", "cut"] as const).filter((fit) => boxLook(fit).dashed)).toEqual(["cut"])
    expect(boxLook("whole").label).not.toBe(boxLook("cut").label)
  })
})
