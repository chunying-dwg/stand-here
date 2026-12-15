import type { CameraView } from "expo-camera"
import { type RefObject, useEffect, useRef, useState } from "react"
import {
  analyzeFrame,
  type CameraPose,
  type AnalyzeOptions,
  DEEPLAB_ADE20K_32,
  engineShotOf,
  groundGridFromLabels,
  openingGridFromLabels,
  type Rect,
  RectStabilizer,
  type RuleStyle,
  type ShotStyle,
  type StableSuggestion,
  usesLines,
} from "../engine"
import { grabCapture } from "../capture/grab-frame"
import type { PersonDetector } from "../detector/person-detector"
import { SubjectTracker } from "../detector/subject-tracker"
import type { DepthEstimator } from "../depth/depth-estimator"
import { DepthScheduler } from "../depth/schedule"
import type { Segmenter } from "../segment/segment-estimator"
import { composeScene, detectLines, dropLinesInRect, groundFromCloseness, groundUsableAtTilt, SceneTracker, withLabelGround, withLabelOpenings } from "../scene"
import { effectiveHorizonY, horizonShifted } from "./horizon"
import { ACTIVE_INTERVAL_MS, IDLE_SUBJECT_MAX_AGE_MS, Pacing } from "./pacing"
import { holdsFrame, nextPersonFit, type PersonFit } from "./person-fit"

/** Ở ~2 khung/giây, 2 lần "hơn hẳn" liên tiếp đã tương đương 4 lần ở 15 khung/giây của mặc định. */
const STABILIZER_OPTIONS = { switchAfter: 2, smoothing: 0.6 } as const

export type LoopState = {
  /** Khung tốt nhất đã ổn định; null khi chưa có kết quả. */
  readonly result: StableSuggestion | null
  /** Thời gian riêng bước phân tích (không tính chụp ảnh), ms. */
  readonly analysisMs: number | null
  /** Lỗi của lần chụp gần nhất; null nếu lần gần nhất thành công. Vòng lặp vẫn tự thử lại. */
  readonly error: string | null
  /** Khung người được chụp (chuẩn hóa theo vùng đang hiện) mà lần phân tích gần nhất đã dùng; null nếu không nhận ra ai hoặc chưa có bộ nhận diện. */
  readonly subject: Rect | null
  /** Lần phân tích gần nhất có dùng độ sâu (đã bù chuyển động) hay không. False khi mô hình độ sâu chưa sẵn sàng, chưa có kết quả, hoặc cảnh đã dịch / đổi quá xa. */
  readonly depth: boolean
  /** Lần phân tích gần nhất có dùng lưới "đất" từ nhãn phân vùng (đã bù chuyển động) hay không. Cùng điều kiện với `depth`, cho bộ phân vùng. */
  readonly segment: boolean
  /** Người được chụp đã nằm trọn trong khung vàng chưa (xem person-fit.ts): "unknown" khi không nhận ra ai. */
  readonly fit: PersonFit
}

const INITIAL: LoopState = { result: null, analysisMs: null, error: null, subject: null, depth: false, segment: false, fit: "unknown" }

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Chụp → phân tích → ổn định, lặp lại cho tới khi component bị gỡ hoặc `enabled` thành false. */
export type LoopSettings = {
  /** Tỉ lệ rộng/cao của phần ảnh đang hiện trên màn hình: engine chỉ được chấm phần người chụp nhìn thấy. */
  readonly aspect: number
  /** Kiểu chụp người dùng chọn (dáng và cỡ khung). */
  readonly shot: ShotStyle
  /** Quy tắc bố cục người dùng chọn (khung dịch về đường tương ứng); "auto" là không ép. */
  readonly rule: RuleStyle
  /** Góc máy mới nhất (null: không có cảm biến, khung không bị khóa theo phối cảnh). */
  readonly poseRef: RefObject<CameraPose | null>
  /** Zoom hiện tại (0..1). Đã zoom quá mức nhỏ thì không khóa khung theo góc máy nữa (trường nhìn đã đổi, xem horizon.ts). */
  readonly zoomRef: RefObject<number>
  /** Góc nhìn DỌC (độ) của phần ảnh đang hiện trong vùng, để đổi góc ngẩng của máy thành vị trí đường chân trời trong khung (xem `visibleVfovDeg`). */
  readonly vfovDeg: number
  /** Bộ nhận diện người được chụp. Chưa sẵn sàng (đang nạp, hỏng, hoặc trên web) thì vòng lặp chạy như khi chưa có nó. */
  readonly detector: Pick<PersonDetector, "detect" | "isReady">
  /** Bộ ước lượng độ sâu. Chưa sẵn sàng (đang tải mô hình, hỏng, hoặc trên web) thì vòng lặp chạy như khi chưa có nó. */
  readonly depth: Pick<DepthEstimator, "estimate" | "isReady">
  /** Bộ phân vùng ảnh (nước / cỏ / đường…): cho engine biết chỗ nào chân KHÔNG đặt được, nhất là mặt nước mà độ sâu không phân biệt được với sàn. Chưa sẵn sàng thì vòng lặp chạy như khi chưa có nó. */
  readonly segmenter: Pick<Segmenter, "segment" | "isReady">
}

export function useSuggestionLoop(
  cameraRef: RefObject<CameraView | null>,
  enabled: boolean,
  { aspect, shot, rule, poseRef, zoomRef, vfovDeg, detector, depth, segmenter }: LoopSettings
): LoopState {
  // Hai hàm này ổn định qua các lần render (khác với đối tượng `detector`), nên dùng làm phụ thuộc mà không dựng lại vòng lặp mỗi lần.
  const { detect: detectPerson, isReady: detectorReady } = detector
  const { estimate: estimateDepth, isReady: depthReady } = depth
  const { segment: segmentImage, isReady: segmenterReady } = segmenter
  const [state, setState] = useState<LoopState>(INITIAL)
  const lastAspect = useRef(aspect)
  // Giữ qua các lần dựng lại vòng lặp (đổi kiểu chụp / quy tắc không làm mất người đã nhận ra); chỉ bỏ khi đổi tỉ lệ khung hình.
  const tracker = useRef<SubjectTracker | null>(null)
  if (tracker.current === null) tracker.current = new SubjectTracker()
  // Độ sâu: mô hình chạy thưa (cỡ giây), kết quả được dịch theo chuyển động của máy tới khung hiện tại (SceneTracker). Cũng giữ qua các lần dựng lại vòng lặp.
  const scenes = useRef<SceneTracker | null>(null)
  if (scenes.current === null) scenes.current = new SceneTracker()
  const depthSchedule = useRef<DepthScheduler | null>(null)
  if (depthSchedule.current === null) depthSchedule.current = new DepthScheduler()
  // Phân vùng: cùng cách chạy thưa như độ sâu nhưng là bộ theo dõi và lịch riêng (hai mô hình xong vào lúc khác nhau, trên hai khung khác nhau). Bộ theo dõi này chỉ giữ lưới "đất".
  const groundScenes = useRef<SceneTracker | null>(null)
  if (groundScenes.current === null) groundScenes.current = new SceneTracker()
  const segmentSchedule = useRef<DepthScheduler | null>(null)
  if (segmentSchedule.current === null) segmentSchedule.current = new DepthScheduler()

  useEffect(() => {
    // Đổi tỉ lệ khung hình: khung cũ nằm trong hệ tọa độ của vùng cũ, không hợp với vùng mới nên bỏ ngay.
    // Đổi kiểu chụp / quy tắc thì giữ khung cũ tới khi có kết quả mới (khỏi nháy mất khung).
    if (lastAspect.current !== aspect) {
      lastAspect.current = aspect
      tracker.current?.reset() // khung người đo ở vùng cũ không hợp với vùng mới
      scenes.current?.clear() // lưới độ sâu cũng cỡ cũ
      depthSchedule.current?.reset()
      groundScenes.current?.clear() // lưới nhãn cũng vậy
      segmentSchedule.current?.reset()
      setState(INITIAL)
    }
    if (!enabled) return
    let cancelled = false
    const stabilizer = new RectStabilizer(STABILIZER_OPTIONS)
    let lastHorizonY: number | null = null
    // Có độ trễ (xem nextPersonFit) nên phải giữ trạng thái qua các vòng; dựng lại cùng vòng lặp là bắt đầu từ "chưa biết".
    let fit: PersonFit = "unknown"
    // Kết quả đang hiện; có để giữ nguyên khi người đã nằm trọn trong khung (xem holdsFrame).
    let shown: StableSuggestion | null = null
    // Cảnh đứng yên thì chụp thưa lại (xem pacing.ts); thay đổi một chút là về nhịp nhanh ngay. Dựng lại mỗi khi vòng lặp dựng lại.
    const pacing = new Pacing()
    // Kết quả độ sâu đang giữ đã lệch / không còn dùng được (từ vòng trước): quyết định có chạy lại mô hình không. Chưa có kết quả thì luôn chạy.
    let depthRefresh = true
    // Như trên, cho kết quả phân vùng.
    let segmentRefresh = true

    async function run(): Promise<void> {
      while (!cancelled) {
        const started = Date.now()
        // Lỗi (camera chưa sẵn sàng, chụp hỏng) thì quay về nhịp nhanh để hồi phục sớm; chụp được thì nhịp do pacing quyết định.
        let intervalMs = ACTIVE_INTERVAL_MS
        try {
          const camera = cameraRef.current
          if (camera === null) throw new Error("Camera chưa sẵn sàng")
          const subjects = tracker.current
          // Nhận diện chạy thưa (chậm hơn nhiều so với vòng này) và không chặn vòng lặp: gửi đi rồi vòng sau mới dùng kết quả.
          const wantDetection = subjects !== null && detectorReady() && subjects.shouldDetect(Date.now())
          const schedule = depthSchedule.current
          const wantDepth = schedule !== null && depthReady() && schedule.shouldEstimate(Date.now(), depthRefresh)
          const segSchedule = segmentSchedule.current
          const wantSegment = segSchedule !== null && segmenterReady() && segSchedule.shouldEstimate(Date.now(), segmentRefresh)
          // Cùng một ảnh trung gian (đã cắt đúng vùng khung) cho cả ba mô hình: chụp thêm ảnh cho mỗi mô hình là phí.
          const { frame, detail, detection } = await grabCapture(camera, aspect, wantDetection || wantDepth || wantSegment)
          if (cancelled) return
          if (wantDepth && schedule !== null && detection !== null) {
            const ticket = schedule.begin(Date.now())
            // Góc máy LÚC CHỤP ảnh đưa vào mô hình (mô hình trả lời sau cả giây, máy có thể đã xoay): quyết định có suy "đất" từ độ sâu không.
            const tiltOk = groundUsableAtTilt(poseRef.current?.elevationDeg)
            estimateDepth(detection.base64, frame.width, frame.height).then(
              (grid) => {
                // `frame` là khung lúc chụp ảnh đưa vào mô hình: SceneTracker ước lượng độ dịch từ khung này tới khung hiện tại.
                if (!schedule.finish(ticket, Date.now())) return
                // Sàn dốc, tường phẳng (xem ground-from-depth.ts): chỗ chân đứng trên tường bị engine phạt. Không đủ căn cứ (không thấy sàn, máy ngẩng/chúi nhiều) thì không đưa.
                const ground = tiltOk ? groundFromCloseness(grid.closeness, frame.width, frame.height) : null
                scenes.current?.submit(frame, { width: frame.width, height: frame.height, closeness: grid.closeness, ...(ground === null ? {} : { ground }) })
              },
              () => schedule.fail(ticket, Date.now())
            )
          }
          if (wantSegment && segSchedule !== null && detection !== null) {
            const ticket = segSchedule.begin(Date.now())
            segmentImage(detection.base64, frame.width, frame.height).then(
              (grid) => {
                // Như độ sâu: `frame` là khung lúc chụp ảnh đưa vào mô hình, SceneTracker dịch kết quả từ khung đó tới khung hiện tại.
                if (!segSchedule.finish(ticket, Date.now())) return
                const ground = groundGridFromLabels(grid, DEEPLAB_ADE20K_32, frame.width, frame.height)
                // Cửa / cửa sổ cho "khung trong khung" (cùng nhãn, cùng nhịp chạy thưa, cùng bộ theo dõi chuyển động với lưới đất).
                const openings = openingGridFromLabels(grid, DEEPLAB_ADE20K_32, frame.width, frame.height)
                // Bảng nhãn không khai báo lớp nào thì không có gì để đưa (không xảy ra với DEEPLAB_ADE20K_32, nhưng đổi mô hình thì có thể).
                if (ground !== null || openings !== null)
                  groundScenes.current?.submit(frame, {
                    width: frame.width,
                    height: frame.height,
                    ...(ground === null ? {} : { ground }),
                    ...(openings === null ? {} : { openings }),
                  })
              },
              () => segSchedule.fail(ticket, Date.now())
            )
          }
          if (wantDetection && detection !== null && subjects !== null) {
            const ticket = subjects.begin(Date.now())
            detectPerson(detection.base64).then(
              (people) => subjects.finish(ticket, people),
              () => subjects.fail(ticket)
            )
          }
          const horizonY = effectiveHorizonY(poseRef.current, zoomRef.current, vfovDeg)
          // Chân trời dịch nhiều, hoặc vừa vào / ra khỏi chế độ khóa phối cảnh (zoom): khung cũ không còn đúng, bỏ ngay thay vì chờ "hơn hẳn".
          if (horizonShifted(lastHorizonY, horizonY)) {
            stabilizer.reset()
            shown = null // khung cũ không còn đúng chỗ thì không giữ
          }
          lastHorizonY = horizonY
          intervalMs = pacing.next(frame)
          // Cảnh đứng yên thì người được chụp cũng đứng yên: khung nhận diện cũ dùng được lâu hơn, vì nhận diện thưa theo nhịp chụp.
          const subject = tracker.current?.current(Date.now(), pacing.idle ? IDLE_SUBJECT_MAX_AGE_MS : undefined) ?? null
          const tracked = scenes.current?.update(frame) ?? null
          depthRefresh = tracked === null ? true : tracked.refresh
          const trackedGround = groundScenes.current?.update(frame) ?? null
          segmentRefresh = trackedGround === null ? true : trackedGround.refresh
          // Đất từ nhãn giao với đất suy từ độ sâu (xem combine-ground.ts): mặt nước phẳng qua được độ sâu nhưng không qua được nhãn.
          const grounded = withLabelGround(tracked?.scene ?? null, trackedGround?.scene?.ground ?? null, frame.width, frame.height)
          const opened = withLabelOpenings(grounded, trackedGround?.scene?.openings ?? null, frame.width, frame.height)
          // Đường thẳng dò từ chính khung này (không chạy mô hình nên không cần bù chuyển động), chỉ khi bố cục cần; bỏ các đường thuộc về người được chụp.
          const lines = usesLines(rule) ? dropLinesInRect(detectLines(detail), subject) : null
          // Người được chụp đã có mặt trong khung: engine bỏ qua họ thay vì né họ như một vật cản. Độ sâu cho engine biết vật nào gần hơn chân người (che người) và nền có xa hơn không.
          const scene = composeScene(frame, opened, subject, lines)
          // Nửa người = người đứng gần máy: khung chạm mép dưới ảnh, nhưng chỉ khi biết đường chân trời (xem engineShotOf).
          const engineShot = engineShotOf(shot, horizonY !== null)
          const options: AnalyzeOptions = {
            shot: engineShot.shot,
            ...(engineShot.nearCamera ? { nearCamera: true } : {}),
            rule,
            ...(horizonY === null ? {} : { horizonY }),
            ...(scene === null ? {} : { scene }),
          }
          const t0 = performance.now()
          const analysis = analyzeFrame(frame, options)
          // Người đã nằm trọn trong khung đang hiện thì giữ khung đó (khỏi bị engine dời đi ngay khi người bước vào).
          const result = shown !== null && holdsFrame(fit, subject, shown.rect) ? shown : stabilizer.update(frame, analysis)
          shown = result
          // So với khung ĐANG HIỆN (đã làm mượt), vì đó là khung người chụp nhìn thấy và căn người vào.
          fit = nextPersonFit(fit, subject, result.rect)
          setState({ result, analysisMs: performance.now() - t0, error: null, subject, depth: tracked?.scene != null, segment: trackedGround?.scene != null, fit })
        } catch (error) {
          if (cancelled) return
          const message = error instanceof Error ? error.message : String(error)
          setState((previous) => ({ ...previous, error: message }))
        }
        await wait(Math.max(intervalMs - (Date.now() - started), 0))
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [cameraRef, enabled, aspect, shot, rule, poseRef, zoomRef, vfovDeg, detectPerson, detectorReady, estimateDepth, depthReady, segmentImage, segmenterReady])

  return state
}
