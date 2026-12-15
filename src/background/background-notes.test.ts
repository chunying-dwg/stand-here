import { describe, expect, test } from "bun:test"
import { type BackgroundModelOutcomes, PENDING_MODELS } from "./run-models"
import { backgroundNotes, MAX_TIP_NOTES, timingsText, tipNotes } from "./background-notes"

type Input = Parameters<typeof backgroundNotes>[0]
/** Mặc định ảnh có chỗ đứng; từng test nói rõ khi nó khác. */
const notesFor = (input: Omit<Input, "noStandingPlace"> & { noStandingPlace?: boolean }) =>
  backgroundNotes({ noStandingPlace: false, ...input })

const done = { state: "done" } as const
const DONE_MODELS = {
  depth: { ...done, grid: { width: 1, height: 1, closeness: new Float32Array(1) } },
  labels: { ...done, grid: { width: 1, height: 1, labels: new Uint8Array(1) } },
} satisfies BackgroundModelOutcomes

const ids = (notes: readonly { testID: string }[]) => notes.map((n) => n.testID)

describe("backgroundNotes", () => {
  test("đang đọc ảnh: chỉ một dòng thông tin, chưa nói gì về mô hình", () => {
    expect(ids(notesFor({ phase: "loading", error: null, models: PENDING_MODELS }))).toEqual([
      "background-loading",
    ])
  })

  test("đọc ảnh hỏng: nói thẳng là lỗi, kèm lý do và gợi ý chọn ảnh khác", () => {
    const [note] = notesFor({
      phase: "failed",
      error: "không mở được tệp",
      models: PENDING_MODELS,
    })
    expect(note?.kind).toBe("error")
    expect(note?.text).toContain("chọn ảnh khác")
    expect(note?.text).toContain("không mở được tệp")
  })

  test("đọc ảnh hỏng mà không có lý do thì không in 'null' hay ngoặc rỗng", () => {
    const [note] = notesFor({ phase: "failed", error: null, models: PENDING_MODELS })
    expect(note?.text).not.toContain("null")
    expect(note?.text).not.toContain("()")
  })

  test("ảnh đã đọc, mô hình còn chạy: báo đang nhận ra, và nói trước là khung sẽ hiện khi xong", () => {
    const [note, ...rest] = notesFor({ phase: "ready", error: null, models: PENDING_MODELS })
    expect(note?.testID).toBe("background-models-pending")
    expect(note?.kind).toBe("info")
    expect(note?.text).toContain("sẽ hiện khi xong")
    expect(rest).toEqual([])
  })

  test("mới xong một trong hai mô hình thì vẫn còn dòng 'đang nhận ra'", () => {
    const notes = notesFor({
      phase: "ready",
      error: null,
      models: { ...PENDING_MODELS, depth: DONE_MODELS.depth },
    })
    expect(ids(notes)).toEqual(["background-models-pending"])
  })

  test("cả hai xong: không còn dòng nào", () => {
    expect(notesFor({ phase: "ready", error: null, models: DONE_MODELS })).toEqual([])
  })

  test("nhãn phân vùng hỏng hoặc quá hạn: nói thẳng là chưa vẽ khung vì chưa biết đâu là đất hay sàn", () => {
    for (const reason of ["failed", "timeout"] as const) {
      const notes = notesFor({
        phase: "ready",
        error: null,
        models: { depth: DONE_MODELS.depth, labels: { state: "unavailable", reason } },
      })
      expect(ids(notes)).toEqual(["background-models-missing"])
      expect(notes[0]?.kind).toBe("error")
      expect(notes[0]?.text).toContain("chưa vẽ khung")
      expect(notes[0]?.text).toContain("đất hoặc sàn")
    }
  })

  test("có lỗi kỹ thuật cụ thể: ghi cuối dòng để người dùng đọc lại cho người sửa lỗi, và cắt ngắn nếu quá dài", () => {
    const withDetail = (detail: string) =>
      notesFor({
        phase: "ready",
        error: null,
        models: {
          depth: DONE_MODELS.depth,
          labels: { state: "unavailable", reason: "failed", detail },
        },
      })[0]?.text ?? ""
    expect(withDetail("mô hình sai mã băm")).toContain("[Chi tiết kỹ thuật: mô hình sai mã băm]")
    const long = withDetail("x".repeat(500))
    expect(long).toContain("…]")
    expect(long.length).toBeLessThan(500)
  })

  test("không có lỗi cụ thể: dòng báo không có phần chi tiết", () => {
    const text =
      notesFor({
        phase: "ready",
        error: null,
        models: { depth: DONE_MODELS.depth, labels: { state: "unavailable", reason: "failed" } },
      })[0]?.text ?? ""
    expect(text).not.toContain("Chi tiết kỹ thuật")
  })

  test("web (unsupported) không phải sự cố, nhưng không có khung thì phải nói vì sao", () => {
    const models: BackgroundModelOutcomes = {
      depth: { state: "unavailable", reason: "unsupported" },
      labels: { state: "unavailable", reason: "unsupported" },
    }
    const notes = notesFor({ phase: "ready", error: null, models })
    expect(ids(notes)).toEqual(["background-models-unsupported"])
    expect(notes[0]?.text).toContain("không vẽ khung")
  })

  test("chỉ độ sâu hỏng, nhãn còn: khung vẫn có, báo nhẹ rằng cỡ khung theo khoảng cách kém chính xác", () => {
    const notes = notesFor({
      phase: "ready",
      error: null,
      models: { depth: { state: "unavailable", reason: "failed" }, labels: DONE_MODELS.labels },
    })
    expect(ids(notes)).toEqual(["background-depth-missing"])
    expect(notes[0]?.kind).toBe("info")
    expect(notes[0]?.text).toContain("khoảng cách")
  })

  test("một mô hình còn chạy, một mô hình hỏng: hiện cả hai dòng, mỗi dòng đúng việc của nó", () => {
    const notes = notesFor({
      phase: "ready",
      error: null,
      models: { depth: { state: "pending" }, labels: { state: "unavailable", reason: "failed" } },
    })
    expect(ids(notes)).toEqual(["background-models-pending", "background-models-missing"])
  })

  test("ảnh không có chỗ đứng (hồ, biển, tường, trời): nói thẳng là khung chỉ để tham khảo và nên chọn ảnh có đất", () => {
    const notes = notesFor({
      phase: "ready",
      error: null,
      models: DONE_MODELS,
      noStandingPlace: true,
    })
    expect(ids(notes)).toEqual(["background-no-ground"])
    expect(notes[0]?.kind).toBe("info")
    expect(notes[0]?.text).toContain("chỉ để tham khảo")
    expect(notes[0]?.text).toContain("chọn ảnh")
    expect(notes[0]?.text).toContain("sát máy")
  })

  test("lời báo không có chỗ đứng đi cùng các dòng khác, sau chúng (mô hình còn chạy thì khung có thể đổi)", () => {
    const notes = notesFor({
      phase: "ready",
      error: null,
      models: { ...PENDING_MODELS, depth: DONE_MODELS.depth },
      noStandingPlace: true,
    })
    expect(ids(notes)).toEqual(["background-models-pending", "background-no-ground"])
  })

  test("đang đọc ảnh hoặc ảnh hỏng thì không báo chuyện chỗ đứng", () => {
    expect(
      ids(
        notesFor({ phase: "loading", error: null, models: PENDING_MODELS, noStandingPlace: true })
      )
    ).toEqual(["background-loading"])
    expect(
      ids(notesFor({ phase: "failed", error: null, models: PENDING_MODELS, noStandingPlace: true }))
    ).toEqual(["background-error"])
  })
})

describe("tipNotes", () => {
  test("mỗi lời khuyên một dòng thông tin, đánh số testID từ 1, giữ nguyên thứ tự", () => {
    expect(tipNotes(["một", "hai"])).toEqual([
      { kind: "info", testID: "background-tip-1", text: "một" },
      { kind: "info", testID: "background-tip-2", text: "hai" },
    ])
  })

  test("cắt bớt cho vừa màn hình (mặc định MAX_TIP_NOTES dòng, giữ các dòng đầu)", () => {
    const tips = ["a", "b", "c", "d"]
    expect(tipNotes(tips).map((note) => note.text)).toEqual(tips.slice(0, MAX_TIP_NOTES))
    expect(tipNotes(tips, 3)).toHaveLength(3)
  })

  test("không có lời khuyên thì không có dòng nào", () => {
    expect(tipNotes([])).toEqual([])
  })
})

describe("số đo thời gian để chẩn đoán", () => {
  test("không có số đo: không thêm dòng nào", () => {
    const notes = notesFor({ phase: "ready", error: null, models: DONE_MODELS })
    expect(ids(notes)).not.toContain("background-timings")
    expect(ids(notesFor({ phase: "ready", error: null, models: DONE_MODELS, timings: {} }))).not.toContain(
      "background-timings"
    )
  })

  test("có số đo: một dòng thông tin, nói rõ chờ nạp và chạy theo giây (dấu phẩy thập phân)", () => {
    const notes = notesFor({
      phase: "ready",
      error: null,
      models: DONE_MODELS,
      timings: { labels: { waitMs: 12300, runMs: 400 }, depth: { waitMs: 38000, runMs: 3100 } },
    })
    const note = notes.find((n) => n.testID === "background-timings")
    expect(note?.kind).toBe("info")
    expect(note?.text).toContain("phân vùng: chờ nạp 12,3 s, chạy 0,4 s")
    expect(note?.text).toContain("độ sâu: chờ nạp 38,0 s, chạy 3,1 s")
  })

  test("mô hình chưa từng chạy được: nói đã chờ bao lâu, không in 'null'", () => {
    const text = timingsText({ labels: { waitMs: 90000, runMs: null } })
    expect(text).toBe("phân vùng: chưa chạy được, đã chờ 90,0 s")
    expect(text).not.toContain("null")
  })

  test("chỉ có một mô hình báo: chỉ nói về mô hình đó", () => {
    expect(timingsText({ depth: { waitMs: 1000, runMs: 200 } })).toBe("độ sâu: chờ nạp 1,0 s, chạy 0,2 s")
  })
})
