import { describe, expect, test } from "bun:test"
import {
  analyzeFrame,
  groundGridFromLabels,
  headTopY,
  hintMessage,
  LOW_CONFIDENCE,
  perspectiveBands,
  type Rect,
  SHOT_PRESETS,
  suggestionMessages,
} from "./index"
import { ADE20K32_EVAL_LABELS } from "./fixtures/ade20k32-eval-labels"
import { ADE20K32_LABELS } from "./fixtures/ade20k32-labels"
import { DEEPLAB_ADE20K_32 } from "./segmentation-schemes"
import { plainWall, SYNTH_HEIGHT as H, SYNTH_WIDTH as W } from "./synthetic"

/** Lưới "đất" W×H dựng từ hàm trả về 0/1 theo (x, y) điểm ảnh. */
function groundOf(standable: (x: number, y: number) => boolean): Float32Array {
  const g = new Float32Array(W * H)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) g[y * W + x] = standable(x, y) ? 1 : 0
  return g
}
const sceneOf = (ground: Float32Array) => ({ width: W, height: H, ground })

describe("dữ liệu 'đất' trong engine", () => {
  test("không có lưới đất: không phạt gì; lưới toàn đứng được cho đúng kết quả đó (khung, điểm, độ tin cậy)", () => {
    const wall = plainWall(1)
    const none = analyzeFrame(wall, { shot: "full" })
    const allGround = analyzeFrame(wall, { shot: "full", scene: sceneOf(groundOf(() => true)) })
    expect(none.partsOf(none.best.rect).ungrounded).toBe(0)
    expect(allGround.best.rect).toEqual(none.best.rect)
    expect(allGround.best.score).toBeCloseTo(none.best.score, 12)
    expect(allGround.best.confidence).toBeCloseTo(none.best.confidence, 12)
  })

  test("đất chỉ ở bên phải: khung cũ bị phạt, khung mới đặt chân lên đất", () => {
    const wall = plainWall(1)
    const base = analyzeFrame(wall, { shot: "full" })
    const scene = sceneOf(groundOf((x) => x >= 0.75 * W))
    const withGround = analyzeFrame(wall, { shot: "full", scene })
    // Khung mà bản không biết đất sẽ chọn: dải chân gần như không có đất.
    expect(withGround.partsOf(base.best.rect).ungrounded).toBeGreaterThan(0.5)
    // Phạt mềm (trọng số 0,8, không phải luật cứng): khung được chừa một chút dải chân ngoài đất nếu bù lại bằng bố cục.
    expect(withGround.partsOf(withGround.best.rect).ungrounded).toBeLessThan(0.2)
    const cx = withGround.best.rect.x + withGround.best.rect.w / 2
    expect(cx).toBeGreaterThan(0.75)
    expect(withGround.best.rect).not.toEqual(base.best.rect)
  })

  test("không chỗ nào đứng được mà khung bị ép dáng toàn thân: độ tin cậy tụt dưới ngưỡng 'chưa thấy chỗ nền đẹp' (tường trơn thì vốn gần 1)", () => {
    const wall = plainWall(1)
    expect(analyzeFrame(wall, { shot: "full" }).best.confidence).toBeGreaterThan(0.8)
    // `subjectAspect` do người gọi ép thì engine không đổi sang kiểu chụp khác (xem nearShotFallback): chỉ còn phạt dải chân.
    const forced = analyzeFrame(wall, {
      shot: "full",
      subjectAspect: SHOT_PRESETS.full.subjectAspect,
      scene: sceneOf(groundOf(() => false)),
    })
    expect(forced.best.confidence).toBeLessThan(LOW_CONFIDENCE)
    expect(forced.best.hints.some((h) => h.code === "stand-close")).toBe(false)
  })

  describe("phạt theo dải chân của khung", () => {
    const rect: Rect = { x: 0.3, y: 0.2, w: 0.4, h: 0.7 } // tâm đúng 0,5: dải chân là cột 37..58, hàng 106..114
    const penalty = (ground: Float32Array) =>
      analyzeFrame(plainWall(1), { scene: sceneOf(ground) }).partsOf(rect).ungrounded

    test("đủ đất thì 0, không có đất thì 1, một nửa dải chân thì (0,7 − 0,5) / 0,7", () => {
      expect(penalty(groundOf(() => true))).toBe(0)
      expect(penalty(groundOf(() => false))).toBe(1)
      expect(penalty(groundOf((x) => x >= 48))).toBeCloseTo((0.7 - 0.5) / 0.7, 10)
    })

    test("đất phía trên dải chân (dưới đầu, ngang bụng) không cứu được: chân vẫn đứng trên nước", () => {
      expect(penalty(groundOf((_x, y) => y < 100))).toBe(1)
    })

    test("chỉ cần đất dưới phần giữa của khung (bàn chân, bỏ 20% mỗi bên), không cần cả bề ngang khung", () => {
      expect(penalty(groundOf((x) => x >= 37 && x <= 58))).toBe(0)
      expect(penalty(groundOf((x) => x >= 29 && x <= 36))).toBe(1)
    })

    test("đất chỉ ở dải chân là đủ: nền phía sau không cần là đất", () => {
      expect(penalty(groundOf((_x, y) => y >= 104))).toBe(0)
    })
  })

  describe("chân người nằm ở đâu: theo kiểu chụp", () => {
    // Khung nửa người cao 0,4 đặt ở y = 0,05: cho thấy 50% thân từ đầu xuống nên cả người cao 0,8 và chân ở y = 0,85 (hàng ~109 / 128), dải chân dày 10% thân (hàng ~99..109).
    const high: Rect = { x: 0.3, y: 0.05, w: 0.3, h: 0.4 }
    const penaltyOf = (shot: "full" | "half" | "portrait", rect: Rect, ground: Float32Array) =>
      analyzeFrame(plainWall(1), { shot, scene: sceneOf(ground) }).partsOf(rect).ungrounded

    test("nửa người: chân ở dưới khung, nên đất ở chân (hàng ~99..109) quyết định, đất ở đáy khung (hàng ~49..57, thắt lưng) thì không", () => {
      expect(
        penaltyOf(
          "half",
          high,
          groundOf((_x, y) => y >= 96 && y < 112)
        )
      ).toBe(0)
      expect(
        penaltyOf(
          "half",
          high,
          groundOf((_x, y) => y >= 48 && y < 60)
        )
      ).toBe(1)
      // Cùng một khung xét như khung toàn thân thì ngược lại: đáy khung là chân.
      expect(
        penaltyOf(
          "full",
          high,
          groundOf((_x, y) => y >= 48 && y < 60)
        )
      ).toBe(0)
    })

    test("nửa người: chân rơi ra ngoài đáy ảnh thì không có gì để nói về đất (người đứng ở phía máy): không phạt dù cả ảnh là nước", () => {
      const lowRect: Rect = { x: 0.3, y: 0.4, w: 0.4, h: 0.55 } // chân ở y = 0,4 + 1,0 = 1,4
      expect(
        penaltyOf(
          "half",
          lowRect,
          groundOf(() => false)
        )
      ).toBe(0)
      expect(
        penaltyOf(
          "portrait",
          { x: 0.3, y: 0.2, w: 0.4, h: 0.4 },
          groundOf(() => false)
        )
      ).toBe(0)
      // Khung toàn thân thì dải chân luôn ở đáy khung, và bị phạt (ép `subjectAspect` để engine không đổi sang khung nửa người: xem nearShotFallback).
      const forcedFull = analyzeFrame(plainWall(1), {
        shot: "full",
        subjectAspect: SHOT_PRESETS.full.subjectAspect,
        scene: sceneOf(groundOf(() => false)),
      })
      expect(forcedFull.partsOf(lowRect).ungrounded).toBe(1)
    })

    test("nửa người, chân vẫn trong ảnh mà đứng trên nước thì vẫn bị phạt", () => {
      expect(
        penaltyOf(
          "half",
          high,
          groundOf(() => false)
        )
      ).toBe(1)
    })
  })

  describe("không có chỗ đứng (hồ, biển, tường, trời): khung nửa người sát máy thay cho khung toàn thân lơ lửng", () => {
    const wall = plainWall(1)
    const noGround = sceneOf(groundOf(() => false))
    const hasHint = (a: ReturnType<typeof analyzeFrame>) =>
      a.best.hints.some((h) => h.code === "stand-close")

    test("chọn toàn thân mà cảnh không có đất: ra khung người sát máy, đáy khung chạm mép dưới ảnh (thân kéo xuống dưới ảnh), kèm lời nhắc, độ tin cậy không bị kéo xuống", () => {
      const a = analyzeFrame(wall, { shot: "full", scene: noGround })
      expect(hasHint(a)).toBe(true)
      expect(a.best.hints[0]).toEqual({ code: "stand-close" })
      const { rect } = a.best
      expect(rect.y + rect.h).toBeCloseTo(1, 10) // người sát máy bị mép ảnh cắt ngang, không lơ lửng giữa ảnh
      expect(rect.h).toBeGreaterThan(0.4)
      expect(a.partsOf(rect).ungrounded).toBe(0)
      expect(a.best.confidence).toBeGreaterThanOrEqual(LOW_CONFIDENCE)
      expect(suggestionMessages(a.best).join(" ")).toContain("sát máy")
    })

    test("khung chạm mép dưới ở đây là chủ ý nên không bị phạt như khung sát mép ảnh bình thường; điểm của khung gợi ý khớp với công cụ chấm (bộ ổn định dựa vào đó)", () => {
      const a = analyzeFrame(wall, { shot: "full", scene: noGround })
      const plain = analyzeFrame(wall, { shot: "half", scene: noGround })
      expect(plain.partsOf(a.best.rect).edge).toBe(1)
      expect(a.partsOf(a.best.rect).edge).toBeLessThan(1)
      expect(a.scoreOf(a.best.rect)).toBeCloseTo(a.best.score, 12)
    })

    test("có chân trời (phối cảnh): đỉnh đầu đúng hình học của một cỡ người nửa người mà chân nằm dưới đáy ảnh, đáy khung chạm mép dưới", () => {
      const a = analyzeFrame(wall, { shot: "full", horizonY: 0.5, scene: noGround })
      expect(hasHint(a)).toBe(true)
      const { rect } = a.best
      expect(rect.y + rect.h).toBeCloseTo(1, 10)
      const bands = perspectiveBands(SHOT_PRESETS.half, 0.5)
      const band = bands.find((b) => Math.abs(b.y - rect.y) < 1e-9)
      expect(band).toBeDefined()
      expect(
        band === undefined ? 0 : band.y + band.h / SHOT_PRESETS.half.fraction
      ).toBeGreaterThanOrEqual(1)
      expect(rect.y).toBeCloseTo(headTopY(0.5, (band?.h ?? 1) / SHOT_PRESETS.half.fraction), 9)
    })

    test("cảnh phẳng, có chân trời: người sát máy chiếm khoảng 62% chiều cao ảnh (cỡ trong ảnh mẫu đã đo: đầu ở ~38% từ trên xuống)", () => {
      // Cảnh phẳng nên chỉ còn điều khoản "chiều cao lý tưởng" quyết định cỡ nào thắng trong các cỡ phối cảnh hợp lệ.
      const { rect } = analyzeFrame(wall, { shot: "full", horizonY: 0.5, scene: noGround }).best
      expect(rect.h).toBeGreaterThan(0.59)
      expect(rect.h).toBeLessThan(0.65)
    })

    test("cảnh có đất (dù chỉ ở một góc): vẫn đặt người toàn thân lên đất, không đổi kiểu chụp", () => {
      const a = analyzeFrame(wall, { shot: "full", scene: sceneOf(groundOf((x) => x >= 0.75 * W)) })
      expect(hasHint(a)).toBe(false)
      expect(a.best.rect.x + a.best.rect.w / 2).toBeGreaterThan(0.75)
    })

    test("không có dữ liệu đất thì không đổi gì; người dùng chọn nửa người / chân dung thì được đúng kiểu đó, không lời nhắc", () => {
      expect(hasHint(analyzeFrame(wall, { shot: "full" }))).toBe(false)
      for (const shot of ["half", "portrait"] as const)
        expect(hasHint(analyzeFrame(wall, { shot, scene: noGround }))).toBe(false)
    })

    test("người gọi ép dáng hoặc cỡ khung thì engine không tự đổi kiểu chụp", () => {
      expect(
        hasHint(analyzeFrame(wall, { shot: "full", subjectAspect: 0.42, scene: noGround }))
      ).toBe(false)
      expect(
        hasHint(analyzeFrame(wall, { shot: "full", heights: [0.6, 0.7], scene: noGround }))
      ).toBe(false)
    })

    test("khung nửa người mà chân vẫn nằm trong ảnh, trên nước: không đáng đổi, giữ khung toàn thân và không có lời nhắc", () => {
      // Chân trời cao 0,15 (máy chúi xuống): chỉ còn cỡ nửa người nhỏ vừa ảnh (h 0,40 và 0,45), chân ở y ≈ 0,77 / 0,85, tức là còn trong ảnh.
      const a = analyzeFrame(wall, { shot: "full", horizonY: 0.15, scene: noGround })
      const half = analyzeFrame(wall, { shot: "half", horizonY: 0.15, scene: noGround })
      expect(half.partsOf(half.best.rect).ungrounded).toBe(1)
      expect(hasHint(a)).toBe(false)
      expect(a.best.rect).not.toEqual(half.best.rect)
    })

    describe("người dùng ép đứng sát máy (nearCamera): quán làm nền, kể cả khi cảnh có sàn", () => {
      const allGround = sceneOf(groundOf(() => true))

      test("cảnh toàn đất vẫn ra khung đáy chạm mép dưới ảnh, không lời nhắc (người dùng đã chọn); không ép thì chân nằm trong ảnh", () => {
        const plain = analyzeFrame(wall, { shot: "full", scene: allGround })
        expect(plain.best.rect.y + plain.best.rect.h).toBeLessThan(0.99)
        const near = analyzeFrame(wall, { shot: "full", scene: allGround, nearCamera: true })
        expect(near.best.rect.y + near.best.rect.h).toBeCloseTo(1, 10)
        expect(near.best.rect.h).toBeGreaterThan(0.4)
        expect(hasHint(near)).toBe(false)
        expect(near.partsOf(near.best.rect).ungrounded).toBe(0)
      })

      test("không có dữ liệu đất cũng chạy: mọi kiểu đều neo đáy xuống mép dưới ảnh", () => {
        for (const shot of ["full", "half", "portrait"] as const) {
          const a = analyzeFrame(wall, { shot, nearCamera: true })
          expect(a.best.rect.y + a.best.rect.h).toBeCloseTo(1, 10)
        }
      })

      test("toàn thân và nửa người dùng cỡ nửa người; chân dung dùng cỡ chân dung (nhỏ hơn, rộng hơn)", () => {
        const half = analyzeFrame(wall, { shot: "half", nearCamera: true }).best.rect
        const full = analyzeFrame(wall, { shot: "full", nearCamera: true }).best.rect
        const portrait = analyzeFrame(wall, { shot: "portrait", nearCamera: true }).best.rect
        expect(full).toEqual(half)
        expect(portrait.h).toBeLessThan(half.h - 0.05)
        // tỉ lệ rộng/cao của khung theo đúng dáng của kiểu (khung hình 3:4 nên nhân thêm tỉ lệ khung hình)
        const frameAspect = W / H
        expect((portrait.w / portrait.h) * frameAspect).toBeCloseTo(SHOT_PRESETS.portrait.subjectAspect, 6)
        expect((half.w / half.h) * frameAspect).toBeCloseTo(SHOT_PRESETS.half.subjectAspect, 6)
      })

      describe("không biết đường chân trời (ảnh tải lên): đáy khung là mép dưới ảnh, cao đúng một cỡ của kiểu khung", () => {
        for (const shot of ["half", "portrait"] as const) {
          test(`${shot}: cao nằm trong dải cỡ của kiểu, đáy chạm mép dưới, KHÔNG dồn lên đỉnh ảnh`, () => {
            const heights = SHOT_PRESETS[shot].heights
            const lo = Math.min(...heights)
            const hi = Math.max(...heights)
            for (const noise of [1, 2, 3]) {
              const { rect } = analyzeFrame(plainWall(noise), { shot, nearCamera: true }).best
              expect(rect.y + rect.h).toBeCloseTo(1, 10)
              expect(rect.h).toBeGreaterThanOrEqual(lo - 1e-9)
              expect(rect.h).toBeLessThanOrEqual(hi + 1e-9)
              expect(rect.h).toBeLessThan(0.8) // trước đây ≈ 0,95 (y ≈ 0,05)
              expect(rect.y).toBeGreaterThan(0.2)
            }
          })
        }

        test("trên tường phẳng, cỡ chọn bám chiều cao lý tưởng của kiểu: nửa người ≈ 0,62 (ảnh người đứng sát máy), chân dung ≈ 0,45 (cỡ riêng của nó)", () => {
          const STEP = 0.05 // các cỡ thử cách nhau 0,05 nên lệch tối đa nửa bước
          const half = analyzeFrame(wall, { shot: "half", nearCamera: true }).best.rect
          const portrait = analyzeFrame(wall, { shot: "portrait", nearCamera: true }).best.rect
          expect(Math.abs(half.h - 0.62)).toBeLessThanOrEqual(STEP / 2 + 1e-9)
          expect(Math.abs(portrait.h - SHOT_PRESETS.portrait.idealHeight)).toBeLessThanOrEqual(STEP / 2 + 1e-9)
        })

        test("khoảng trống trên đầu không phạt khung neo đáy: đỉnh đầu là hệ quả của cỡ người, không phải thứ để chọn", () => {
          for (const shot of ["half", "portrait"] as const) {
            const a = analyzeFrame(wall, { shot, nearCamera: true })
            expect(a.partsOf(a.best.rect).headroom).toBe(1)
          }
        })

        test("cỡ chân dung nhỏ hơn cỡ nửa người trên cùng một cảnh", () => {
          const half = analyzeFrame(wall, { shot: "half", nearCamera: true }).best.rect
          const portrait = analyzeFrame(wall, { shot: "portrait", nearCamera: true }).best.rect
          expect(portrait.h).toBeLessThan(half.h)
        })

        test("không còn chuyện 'khung nền sạch nhất là bầu trời' kéo khung lên đỉnh: nửa trên ảnh là cảnh trống, nửa dưới lộn xộn, khung vẫn nằm ở mép dưới", () => {
          const luma = new Uint8Array(W * H)
          for (let y = 0; y < H; y++)
            for (let x = 0; x < W; x++) luma[y * W + x] = y < H / 2 ? 128 : ((x * 37 + y * 91) % 2 === 0 ? 40 : 200)
          const { rect } = analyzeFrame({ width: W, height: H, luma }, { shot: "half", nearCamera: true }).best
          expect(rect.y + rect.h).toBeCloseTo(1, 10)
          expect(rect.y).toBeGreaterThan(0.2)
        })
      })

      test("có chân trời: đỉnh đầu đúng hình học của một cỡ nửa người mà chân nằm dưới đáy ảnh", () => {
        const { rect } = analyzeFrame(wall, { shot: "full", horizonY: 0.5, scene: allGround, nearCamera: true }).best
        const band = perspectiveBands(SHOT_PRESETS.half, 0.5).find((b) => Math.abs(headTopY(0.5, b.h / SHOT_PRESETS.half.fraction) - rect.y) < 1e-9)
        expect(band).toBeDefined()
        expect(band === undefined ? 0 : band.y + band.h / SHOT_PRESETS.half.fraction).toBeGreaterThanOrEqual(1)
        expect(rect.y + rect.h).toBeCloseTo(1, 10)
      })

      test("máy chúi xuống tới mức không cỡ nào có chân ngoài ảnh: rơi về khung bình thường, không ném lỗi", () => {
        const forced = analyzeFrame(wall, { shot: "full", horizonY: 0.15, scene: allGround, nearCamera: true })
        const plain = analyzeFrame(wall, { shot: "full", horizonY: 0.15, scene: allGround })
        expect(forced.best.rect).toEqual(plain.best.rect)
      })

      test("không bật thì không đổi gì (false và vắng mặt như nhau)", () => {
        const a = analyzeFrame(wall, { shot: "full", scene: allGround })
        const b = analyzeFrame(wall, { shot: "full", scene: allGround, nearCamera: false })
        expect(b.best.rect).toEqual(a.best.rect)
      })
    })

    test("câu chữ của lời nhắc nói đúng việc cần làm", () => {
      const message = hintMessage({ code: "stand-close" })
      expect(message).toContain("sát máy")
      expect(message).toContain("nước")
    })
  })

  test("lời nhắc: giữa là nước, bên phải có đất → 'đứng lệch sang phải', câu chữ nói đúng bên và lý do", () => {
    const withGround = analyzeFrame(plainWall(1), {
      shot: "full",
      scene: sceneOf(groundOf((x) => x >= 0.75 * W)),
    })
    const hint = withGround.best.hints.find((h) => h.code === "avoid-ungrounded")
    expect(hint).toEqual({ code: "avoid-ungrounded", side: "right" })
    const message = hintMessage(hint ?? { code: "avoid-ungrounded" })
    expect(message).toContain("phải")
    expect(message).toContain("đất")
  })
})

describe("nhãn thật của mô hình → lưới đất → engine (độ sáng phẳng, để chỉ còn điều khoản này khác nhau)", () => {
  const ALPHABET = "0123456789abcdefghijklmnopqrstuv"
  const labelsOf = (text: string) => ({
    width: 64,
    height: 64,
    labels: Uint8Array.from(text, (c) => ALPHABET.indexOf(c)),
  })
  const ground = (text: string): Float32Array => {
    const g = groundGridFromLabels(labelsOf(text), DEEPLAB_ADE20K_32, W, H)
    if (g === null) throw new Error("mô hình phải có lớp đứng được")
    return g
  }
  const mean = (g: Float32Array) => g.reduce((a, b) => a + b, 0) / g.length
  const all: Record<string, string> = { ...ADE20K32_LABELS, ...ADE20K32_EVAL_LABELS }

  // Tỉ lệ đất theo histogram đã in lúc dựng fixture (tolerance rộng: lưới 64×64 lấy mẫu từ 512×512).
  const EXPECTED_GROUND: Record<string, readonly [number, number]> = {
    savanna: [0.85, 1], // cỏ + đất
    beach: [0.35, 0.55], // cát
    "moraine-lake": [0, 0.02], // núi, rừng, hồ: chỉ vài ô lẻ ở bờ hồ bị gọi là đất (nhiễu)
    "new-york": [0, 0.06], // sông; chỉ một mảng đất nhỏ ở góc dưới trái (đảo)
    "c-77658714": [0.25, 0.36], // sảnh khách sạn: sàn + thảm
    "c-81061638": [0.38, 0.48], // lối đi công viên: đường + cỏ
    "c-135249006": [0.18, 0.28], // mặt tiền cửa hàng: vỉa hè
    "c-9941945": [0.3, 0.42], // miệng núi lửa: đất
  }

  test("tỉ lệ đất của từng ảnh khớp những gì nhìn thấy (sàn, đường, cỏ, vỉa hè, đất, cát đều được nhận)", () => {
    for (const [name, [lo, hi]] of Object.entries(EXPECTED_GROUND)) {
      const text = all[name]
      if (text === undefined) throw new Error(`thiếu fixture ${name}`)
      const m = mean(ground(text))
      expect(m).toBeGreaterThanOrEqual(lo)
      expect(m).toBeLessThanOrEqual(hi)
    }
  })

  test("ảnh có đất: dải chân của khung gợi ý đứng đủ trên đất (kể cả mảng đất nhỏ như đảo ở New York)", () => {
    for (const name of [
      "savanna",
      "beach",
      "c-77658714",
      "c-81061638",
      "c-135249006",
      "c-9941945",
      "new-york",
    ]) {
      const g = ground(all[name] as string)
      const a = analyzeFrame(plainWall(1), { shot: "full", scene: sceneOf(g) })
      expect(a.partsOf(a.best.rect).ungrounded).toBeLessThan(0.1)
    }
  })

  test("ảnh không có chỗ nào đứng được (hồ + núi): khung toàn thân bị phạt nặng ở mọi chỗ (độ tin cậy dưới ngưỡng nếu bị ép dáng), còn mặc định thì ra khung nửa người sát máy", () => {
    const scene = sceneOf(ground(all["moraine-lake"] as string))
    const forced = analyzeFrame(plainWall(1), {
      shot: "full",
      subjectAspect: SHOT_PRESETS.full.subjectAspect,
      scene,
    })
    expect(forced.best.confidence).toBeLessThan(LOW_CONFIDENCE)
    const a = analyzeFrame(plainWall(1), { shot: "full", scene })
    expect(a.best.hints[0]).toEqual({ code: "stand-close" })
    expect(a.partsOf(a.best.rect).ungrounded).toBe(0)
    expect(a.best.rect.y + a.best.rect.h).toBeCloseTo(1, 10)
    expect(a.best.confidence).toBeGreaterThanOrEqual(LOW_CONFIDENCE)
  })
})
