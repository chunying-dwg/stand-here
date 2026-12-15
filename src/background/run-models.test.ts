import { describe, expect, test } from "bun:test"
import type { LabelGrid } from "../engine"
import type { ImageCapture } from "../capture/image-frame"
import type { ClosenessGrid } from "./background-analysis"
import {
  type BackgroundModelOutcomes,
  type EstimatorStatus,
  type ModelPort,
  modelsSettled,
  PENDING_MODELS,
  runBackgroundModels,
} from "./run-models"

const capture: ImageCapture = {
  frame: { width: 96, height: 128, luma: new Uint8Array(96 * 128) },
  detection: { base64: "JPEG-BASE64", width: 240, height: 320 },
}
const DEPTH: ClosenessGrid = { width: 96, height: 128, closeness: new Float32Array(96 * 128) }
const LABELS: LabelGrid = { width: 96, height: 128, labels: new Uint8Array(96 * 128) }

/** Đồng hồ giả: `sleep` chỉ cộng thời gian, không đợi thật. */
function clock() {
  let t = 0
  return { now: () => t, sleep: async (ms: number) => void (t += ms), elapsed: () => t }
}

type Calls = { args: [string, number, number][] }
/** Cổng giả: `statuses` là dãy trạng thái trả lần lượt mỗi lần hỏi (hết dãy thì lặp lại phần tử cuối). */
function port<T>(
  grid: T,
  statuses: EstimatorStatus[],
  options: { busyFor?: number; reject?: boolean; calls?: Calls; hold?: Promise<void> } = {}
): ModelPort<T> {
  let asked = 0
  let busyLeft = options.busyFor ?? 0
  return {
    status: () => statuses[Math.min(asked++, statuses.length - 1)] as EstimatorStatus,
    isReady: () => {
      if (busyLeft > 0) {
        busyLeft--
        return false
      }
      return true
    },
    run: async (...args) => {
      options.calls?.args.push(args)
      if (options.hold !== undefined) await options.hold
      if (options.reject === true) throw new Error("mô hình lỗi")
      return grid
    },
  }
}

function collect() {
  const updates: Partial<BackgroundModelOutcomes>[] = []
  return { updates, onUpdate: (patch: Partial<BackgroundModelOutcomes>) => updates.push(patch) }
}

describe("runBackgroundModels", () => {
  test("cả hai sẵn sàng: mỗi mô hình nhận đúng ảnh và đúng cỡ lưới của khung, và báo một kết quả", async () => {
    const depthCalls: Calls = { args: [] }
    const segmentCalls: Calls = { args: [] }
    const { updates, onUpdate } = collect()
    const c = clock()
    await runBackgroundModels(
      capture,
      {
        depth: port(DEPTH, ["ready"], { calls: depthCalls }),
        segment: port(LABELS, ["ready"], { calls: segmentCalls }),
      },
      new AbortController().signal,
      onUpdate,
      c
    )
    expect(depthCalls.args).toEqual([["JPEG-BASE64", 96, 128]])
    expect(segmentCalls.args).toEqual([["JPEG-BASE64", 96, 128]])
    expect(updates).toHaveLength(2)
    expect(updates).toContainEqual({ depth: { state: "done", grid: DEPTH } })
    expect(updates).toContainEqual({ labels: { state: "done", grid: LABELS } })
    expect(c.elapsed()).toBe(0) // sẵn sàng sẵn thì không đợi
  })

  test("mô hình đang nạp: đợi tới khi sẵn sàng rồi mới gửi ảnh, không gửi sớm", async () => {
    const calls: Calls = { args: [] }
    const { updates, onUpdate } = collect()
    const c = clock()
    await runBackgroundModels(
      capture,
      {
        depth: port(DEPTH, ["loading", "loading", "loading", "ready"], { calls }),
        segment: port(LABELS, ["ready"]),
      },
      new AbortController().signal,
      onUpdate,
      { ...c, pollMs: 100 }
    )
    expect(calls.args).toHaveLength(1)
    expect(c.elapsed()).toBe(300) // ba lần hỏi "chưa sẵn sàng" → ba lần ngủ 100 ms
    expect(updates).toContainEqual({ depth: { state: "done", grid: DEPTH } })
  })

  test("trạng thái 'sẵn sàng' nhưng đang bận một yêu cầu quá hạn (isReady = false): vẫn đợi, không gọi chồng", async () => {
    const calls: Calls = { args: [] }
    const c = clock()
    await runBackgroundModels(
      capture,
      { depth: port(DEPTH, ["ready"], { busyFor: 2, calls }), segment: port(LABELS, ["ready"]) },
      new AbortController().signal,
      () => undefined,
      { ...c, pollMs: 50 }
    )
    expect(calls.args).toHaveLength(1)
    expect(c.elapsed()).toBe(100)
  })

  test("web (unsupported): báo ngay, không gọi mô hình, không đợi", async () => {
    const calls: Calls = { args: [] }
    const { updates, onUpdate } = collect()
    const c = clock()
    await runBackgroundModels(
      capture,
      {
        depth: port(DEPTH, ["unsupported"], { calls }),
        segment: port(LABELS, ["unsupported"], { calls }),
      },
      new AbortController().signal,
      onUpdate,
      c
    )
    expect(calls.args).toHaveLength(0)
    expect(c.elapsed()).toBe(0)
    expect(updates).toContainEqual({ depth: { state: "unavailable", reason: "unsupported" } })
    expect(updates).toContainEqual({ labels: { state: "unavailable", reason: "unsupported" } })
  })

  test("nạp mãi không xong: hết hạn thì bỏ mô hình đó với lý do 'timeout', mô hình kia không bị kéo theo", async () => {
    const { updates, onUpdate } = collect()
    const c = clock()
    await runBackgroundModels(
      capture,
      { depth: port(DEPTH, ["loading"]), segment: port(LABELS, ["ready"]) },
      new AbortController().signal,
      onUpdate,
      {
        ...c,
        waitMs: 1000,
        pollMs: 250,
      }
    )
    expect(updates).toContainEqual({ depth: { state: "unavailable", reason: "timeout" } })
    expect(updates).toContainEqual({ labels: { state: "done", grid: LABELS } })
    expect(c.elapsed()).toBe(1000)
  })

  test("nạp hỏng và hết hạn vẫn hỏng: lý do là 'failed' (khác 'timeout' để giao diện nói đúng)", async () => {
    const { updates, onUpdate } = collect()
    await runBackgroundModels(
      capture,
      { depth: port(DEPTH, ["failed"]), segment: port(LABELS, ["ready"]) },
      new AbortController().signal,
      onUpdate,
      {
        ...clock(),
        waitMs: 500,
      }
    )
    expect(updates).toContainEqual({ depth: { state: "unavailable", reason: "failed" } })
  })

  test("nạp hỏng rồi tự nạp lại thành công trước hạn: vẫn dùng được kết quả", async () => {
    const { updates, onUpdate } = collect()
    await runBackgroundModels(
      capture,
      {
        depth: port(DEPTH, ["failed", "failed", "loading", "ready"]),
        segment: port(LABELS, ["ready"]),
      },
      new AbortController().signal,
      onUpdate,
      {
        ...clock(),
        waitMs: 10_000,
      }
    )
    expect(updates).toContainEqual({ depth: { state: "done", grid: DEPTH } })
  })

  test("mô hình ném lỗi khi chạy: 'failed', mô hình kia vẫn ra kết quả; hàm không bao giờ ném", async () => {
    const { updates, onUpdate } = collect()
    await runBackgroundModels(
      capture,
      { depth: port(DEPTH, ["ready"], { reject: true }), segment: port(LABELS, ["ready"]) },
      new AbortController().signal,
      onUpdate,
      clock()
    )
    // Lý do cụ thể (chữ của lỗi) đi kèm để giao diện cho người dùng đọc được.
    expect(updates).toContainEqual({
      depth: { state: "unavailable", reason: "failed", detail: "mô hình lỗi" },
    })
    expect(updates).toContainEqual({ labels: { state: "done", grid: LABELS } })
  })

  test("hết hạn khi nạp hỏng: kèm lỗi gần nhất của bộ ước lượng để biết vì sao", async () => {
    const { updates, onUpdate } = collect()
    const failing = { ...port(LABELS, ["failed"]), error: () => "WebView lỗi: net::ERR_X" }
    await runBackgroundModels(
      capture,
      { depth: port(DEPTH, ["ready"]), segment: failing },
      new AbortController().signal,
      onUpdate,
      { ...clock(), waitMs: 500 }
    )
    expect(updates).toContainEqual({
      labels: { state: "unavailable", reason: "failed", detail: "WebView lỗi: net::ERR_X" },
    })
  })

  test("không có lỗi nào được báo: kết quả không có trường detail", async () => {
    const { updates, onUpdate } = collect()
    const silent = { ...port(LABELS, ["loading"]), error: () => null }
    await runBackgroundModels(
      capture,
      { depth: port(DEPTH, ["ready"]), segment: silent },
      new AbortController().signal,
      onUpdate,
      { ...clock(), waitMs: 500 }
    )
    expect(updates).toContainEqual({ labels: { state: "unavailable", reason: "timeout" } })
  })

  test("hủy trước khi mô hình sẵn sàng: không báo gì cả, không gọi mô hình", async () => {
    const controller = new AbortController()
    const calls: Calls = { args: [] }
    const { updates, onUpdate } = collect()
    const c = clock()
    const sleep = async (ms: number) => {
      await c.sleep(ms)
      controller.abort() // người dùng đổi ảnh trong lúc đợi
    }
    await runBackgroundModels(
      capture,
      {
        depth: port(DEPTH, ["loading", "ready"], { calls }),
        segment: port(LABELS, ["loading", "ready"], { calls }),
      },
      controller.signal,
      onUpdate,
      {
        now: c.now,
        sleep,
      }
    )
    expect(updates).toEqual([])
    expect(calls.args).toHaveLength(0)
  })

  test("hủy khi mô hình đang chạy: kết quả về muộn bị bỏ, không ghi đè ảnh mới", async () => {
    const controller = new AbortController()
    let release: () => void = () => undefined
    const hold = new Promise<void>((resolve) => (release = resolve))
    const { updates, onUpdate } = collect()
    const finished = runBackgroundModels(
      capture,
      { depth: port(DEPTH, ["ready"], { hold }), segment: port(LABELS, ["ready"], { hold }) },
      controller.signal,
      onUpdate,
      clock()
    )
    controller.abort()
    release()
    await finished
    expect(updates).toEqual([])
  })
})

describe("modelsSettled", () => {
  const done = {
    depth: { state: "done", grid: DEPTH },
    labels: { state: "done", grid: LABELS },
  } satisfies BackgroundModelOutcomes
  const unsupported = { state: "unavailable", reason: "unsupported" } as const

  test("chưa mô hình nào xong: chưa chốt, nên chưa vẽ khung", () => {
    expect(modelsSettled(PENDING_MODELS)).toBe(false)
  })

  test("mới xong một trong hai (kiểu nào cũng vậy): vẫn chưa chốt", () => {
    expect(modelsSettled({ ...PENDING_MODELS, depth: done.depth })).toBe(false)
    expect(modelsSettled({ ...PENDING_MODELS, labels: done.labels })).toBe(false)
  })

  test("cả hai xong: chốt", () => {
    expect(modelsSettled(done)).toBe(true)
  })

  test("không dùng được cũng là một kết quả cuối (web, hỏng, quá hạn): chốt, để khung vẫn hiện kèm lời báo", () => {
    expect(modelsSettled({ depth: unsupported, labels: unsupported })).toBe(true)
    expect(
      modelsSettled({ depth: done.depth, labels: { state: "unavailable", reason: "timeout" } })
    ).toBe(true)
  })
})

describe("runBackgroundModels: số đo thời gian", () => {
  /** Cổng giả mà mỗi lần chạy tốn `runMs` trên đồng hồ giả (hoặc ném lỗi sau chừng đó). */
  function timedPort<T>(
    grid: T,
    c: ReturnType<typeof clock>,
    options: { statuses?: EstimatorStatus[]; runMs?: number; reject?: boolean } = {}
  ): ModelPort<T> {
    const statuses = options.statuses ?? ["ready"]
    let asked = 0
    return {
      status: () => statuses[Math.min(asked++, statuses.length - 1)] as EstimatorStatus,
      isReady: () => true,
      run: async () => {
        await c.sleep(options.runMs ?? 0)
        if (options.reject === true) throw new Error("mô hình lỗi")
        return grid
      },
    }
  }

  function timings() {
    const seen: [string, { waitMs: number; runMs: number | null }][] = []
    return { seen, onTiming: (m: string, t: { waitMs: number; runMs: number | null }) => seen.push([m, t]) }
  }

  test("báo thời gian chờ nạp và thời gian chạy riêng cho từng mô hình", async () => {
    const c = clock()
    const { seen, onTiming } = timings()
    await runBackgroundModels(
      capture,
      {
        depth: timedPort(DEPTH, c, { statuses: ["loading", "loading", "ready"], runMs: 40 }),
        segment: timedPort(LABELS, c, { runMs: 10 }),
      },
      new AbortController().signal,
      () => undefined,
      { ...c, pollMs: 100, onTiming }
    )
    const byModel = Object.fromEntries(seen)
    // Hai mô hình dùng chung một đồng hồ giả nên chỉ kiểm phần của mô hình phân vùng (không đợi) và thứ tự đợi / chạy của mô hình độ sâu.
    expect(byModel.labels?.runMs).toBeGreaterThanOrEqual(10)
    expect(byModel.depth?.waitMs).toBeGreaterThanOrEqual(200)
    expect(byModel.depth?.runMs).toBeGreaterThanOrEqual(40)
    expect(seen).toHaveLength(2)
  })

  test("hết hạn khi còn đang nạp: có số đo, chưa từng chạy (runMs là null)", async () => {
    const c = clock()
    const { seen, onTiming } = timings()
    await runBackgroundModels(
      capture,
      { depth: timedPort(DEPTH, c, { statuses: ["loading"] }), segment: timedPort(LABELS, c) },
      new AbortController().signal,
      () => undefined,
      { ...c, pollMs: 100, waitMs: 500, onTiming }
    )
    const depth = seen.find(([model]) => model === "depth")?.[1]
    expect(depth?.runMs).toBeNull()
    expect(depth?.waitMs).toBeGreaterThanOrEqual(500)
  })

  test("mô hình ném lỗi lúc chạy: vẫn báo số đo (có runMs) để biết nó chết sau bao lâu", async () => {
    const c = clock()
    const { seen, onTiming } = timings()
    await runBackgroundModels(
      capture,
      { depth: timedPort(DEPTH, c, { runMs: 30, reject: true }), segment: timedPort(LABELS, c) },
      new AbortController().signal,
      () => undefined,
      { ...c, onTiming }
    )
    const depth = seen.find(([model]) => model === "depth")?.[1]
    expect(depth?.runMs).toBeGreaterThanOrEqual(30)
  })

  test("đã hủy: không báo số đo nào", async () => {
    const c = clock()
    const { seen, onTiming } = timings()
    const controller = new AbortController()
    controller.abort()
    await runBackgroundModels(
      capture,
      { depth: timedPort(DEPTH, c), segment: timedPort(LABELS, c) },
      controller.signal,
      () => undefined,
      { ...c, onTiming }
    )
    expect(seen).toEqual([])
  })

  test("trên web (không hỗ trợ): không có số đo để báo", async () => {
    const c = clock()
    const { seen, onTiming } = timings()
    await runBackgroundModels(
      capture,
      { depth: timedPort(DEPTH, c, { statuses: ["unsupported"] }), segment: timedPort(LABELS, c, { statuses: ["unsupported"] }) },
      new AbortController().signal,
      () => undefined,
      { ...c, onTiming }
    )
    expect(seen).toEqual([])
  })
})
