import { describe, expect, test } from "bun:test"
import { backgroundHints, type BackgroundKind } from "./background"
import { ADE20K32_LABELS } from "./fixtures/ade20k32-labels"
import {
  BackgroundTracker,
  backgroundKindsFromLabels,
  ENTER_FRACTION,
  EXIT_RATIO,
  groundGridFromLabels,
  kindFractions,
  kindsFromFractions,
  openingGridFromLabels,
  type KindFractions,
  type LabelGrid,
  type SegmentationScheme,
} from "./segmentation"
import { DEEPLAB_ADE20K_32 } from "./segmentation-schemes"

const TOY: SegmentationScheme = {
  name: "toy",
  kinds: { 1: "tree", 2: "mountain", 3: "water", 4: "water", 9: "pole" },
}

/** Lưới 10×10 dựng từ hàm trả về nhãn theo (x, y). */
function grid(label: (x: number, y: number) => number, size = 10): LabelGrid {
  const labels = new Uint8Array(size * size)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) labels[y * size + x] = label(x, y)
  return { width: size, height: size, labels }
}

const NONE: KindFractions = { pole: 0, mountain: 0, water: 0, tree: 0 }
const with_ = (patch: Partial<Record<BackgroundKind, number>>): KindFractions => ({
  ...NONE,
  ...patch,
})

describe("kindFractions", () => {
  test("tỉ lệ diện tích đúng trên lưới dựng tay", () => {
    // Nửa trái là cây (cột 0..4), phần còn lại là lớp 0 (không thuộc loại nền nào).
    const f = kindFractions(
      grid((x) => (x < 5 ? 1 : 0)),
      TOY
    )
    expect(f.tree).toBe(0.5)
    expect(f.mountain).toBe(0)
  })

  test("hai lớp cùng loại cộng dồn (nước và biển đều là water)", () => {
    const f = kindFractions(
      grid((x) => (x < 2 ? 3 : x < 5 ? 4 : 0)),
      TOY
    )
    expect(f.water).toBe(0.5)
  })

  test("lớp không có trong bảng bị bỏ qua, kể cả khi chiếm gần hết ảnh", () => {
    const f = kindFractions(
      grid(() => 13),
      TOY
    )
    expect(f).toEqual(NONE)
  })

  test("khoanh loại trừ bỏ cả phần tử số lẫn mẫu số", () => {
    // Cây chiếm cột 0..4. Khoanh đúng nửa trái ra thì phần còn lại không còn cây nào.
    const left = { x: 0, y: 0, w: 0.5, h: 1 }
    expect(
      kindFractions(
        grid((x) => (x < 5 ? 1 : 0)),
        TOY,
        left
      ).tree
    ).toBe(0)
    // Khoanh nửa phải: phần còn lại 100% là cây, tức mẫu số đã thu nhỏ theo (không bị pha loãng về 0,5).
    const right = { x: 0.5, y: 0, w: 0.5, h: 1 }
    expect(
      kindFractions(
        grid((x) => (x < 5 ? 1 : 0)),
        TOY,
        right
      ).tree
    ).toBe(1)
  })

  test("khoanh một hình chữ nhật giữa ảnh chỉ loại đúng các ô nằm trong nó", () => {
    // Cây chỉ nằm ở khối 2×2 giữa ảnh (x,y ∈ 4..5). Khoanh trùng khối đó thì không còn cây.
    const centre = grid((x, y) => (x >= 4 && x <= 5 && y >= 4 && y <= 5 ? 1 : 0))
    expect(kindFractions(centre, TOY).tree).toBe(0.04)
    expect(kindFractions(centre, TOY, { x: 0.4, y: 0.4, w: 0.2, h: 0.2 }).tree).toBe(0)
    // Khoanh lệch sang bên: cây vẫn còn nguyên, mẫu số chỉ bớt 20 ô.
    expect(kindFractions(centre, TOY, { x: 0.8, y: 0, w: 0.2, h: 1 }).tree).toBeCloseTo(4 / 80, 10)
  })

  test("khoanh kín cả ảnh thì không chia cho 0", () => {
    expect(
      kindFractions(
        grid(() => 1),
        TOY,
        { x: 0, y: 0, w: 1, h: 1 }
      )
    ).toEqual(NONE)
  })

  test("lưới sai kích thước là lỗi lập trình: ném lỗi chứ không đọc lệch", () => {
    expect(() => kindFractions({ width: 4, height: 4, labels: new Uint8Array(15) }, TOY)).toThrow()
  })
})

describe("ngưỡng bật", () => {
  test("đúng ngưỡng thì có, thấp hơn một chút thì không", () => {
    for (const kind of ["pole", "mountain", "water", "tree"] as const) {
      expect(kindsFromFractions(with_({ [kind]: ENTER_FRACTION[kind] }))).toEqual([kind])
      expect(kindsFromFractions(with_({ [kind]: ENTER_FRACTION[kind] - 0.001 }))).toEqual([])
    }
  })

  test("nhiều loại cùng có thì ra theo thứ tự ưu tiên (cột điện, núi, nước, cây)", () => {
    expect(kindsFromFractions(with_({ tree: 0.5, water: 0.5, mountain: 0.5, pole: 0.5 }))).toEqual([
      "pole",
      "mountain",
      "water",
      "tree",
    ])
  })

  test("cột điện mảnh: 1,5% diện tích đã đủ, trong khi cây cần nhiều hơn hẳn", () => {
    expect(kindsFromFractions(with_({ pole: 0.015, tree: 0.015 }))).toEqual(["pole"])
  })
})

describe("BackgroundTracker", () => {
  const TREE_ON = with_({ tree: 0.3 })
  const TREE_MID = with_({ tree: ENTER_FRACTION.tree * 0.8 }) // giữa ngưỡng tắt và ngưỡng bật
  const TREE_OFF = with_({ tree: ENTER_FRACTION.tree * EXIT_RATIO * 0.5 })

  test("một khung nhiễu không bật loại nền nào", () => {
    const tracker = new BackgroundTracker()
    expect(tracker.update(TREE_ON)).toEqual([])
    expect(tracker.update(NONE)).toEqual([])
    expect(tracker.update(TREE_ON)).toEqual([]) // chuỗi bị ngắt giữa chừng nên phải đếm lại
  })

  test("đủ số khung liên tiếp thì bật", () => {
    const tracker = new BackgroundTracker({ confirmOn: 2 })
    tracker.update(TREE_ON)
    expect(tracker.update(TREE_ON)).toEqual(["tree"])
  })

  test("vùng giữa hai ngưỡng giữ nguyên trạng thái: đang có thì vẫn có, đang không thì vẫn không", () => {
    const tracker = new BackgroundTracker({ confirmOn: 1, confirmOff: 1 })
    for (let i = 0; i < 5; i++) expect(tracker.update(TREE_MID)).toEqual([])
    tracker.update(TREE_ON)
    for (let i = 0; i < 5; i++) expect(tracker.update(TREE_MID)).toEqual(["tree"])
  })

  test("tắt chậm hơn bật: cần đủ khung liên tiếp dưới ngưỡng tắt", () => {
    const tracker = new BackgroundTracker({ confirmOn: 1, confirmOff: 3 })
    tracker.update(TREE_ON)
    expect(tracker.update(TREE_OFF)).toEqual(["tree"])
    expect(tracker.update(TREE_OFF)).toEqual(["tree"])
    expect(tracker.update(TREE_OFF)).toEqual([])
  })

  test("một khung 'có lại' ngắt chuỗi tắt", () => {
    const tracker = new BackgroundTracker({ confirmOn: 1, confirmOff: 3 })
    tracker.update(TREE_ON)
    tracker.update(TREE_OFF)
    tracker.update(TREE_OFF)
    tracker.update(TREE_ON)
    expect(tracker.update(TREE_OFF)).toEqual(["tree"])
    expect(tracker.update(TREE_OFF)).toEqual(["tree"])
    expect(tracker.update(TREE_OFF)).toEqual([])
  })

  test("các loại nền theo dõi độc lập và ra theo thứ tự ưu tiên", () => {
    const tracker = new BackgroundTracker({ confirmOn: 1 })
    tracker.update(with_({ tree: 0.5 }))
    expect(tracker.update(with_({ tree: 0.5, mountain: 0.5 }))).toEqual(["mountain", "tree"])
  })

  test("reset quên hết", () => {
    const tracker = new BackgroundTracker({ confirmOn: 1 })
    tracker.update(TREE_ON)
    tracker.reset()
    expect(tracker.current()).toEqual([])
  })
})

describe("nhãn thật của mô hình trên 8 ảnh mẫu", () => {
  const ALPHABET = "0123456789abcdefghijklmnopqrstuv"
  function load(name: string): LabelGrid {
    const text = ADE20K32_LABELS[name]
    if (text === undefined) throw new Error(`thiếu fixture ${name}`)
    return { width: 64, height: 64, labels: Uint8Array.from(text, (c) => ALPHABET.indexOf(c)) }
  }
  const kinds = (name: string, exclude?: { x: number; y: number; w: number; h: number }) =>
    backgroundKindsFromLabels(load(name), DEEPLAB_ADE20K_32, exclude)

  // Đáp án do nhìn ảnh (không phải nhãn gán tay). Ngưỡng được chọn trên chính 8 ảnh này nên đây là test hồi quy,
  // KHÔNG phải bằng chứng về độ chính xác trên ảnh lạ.
  test("fixture đủ 8 ảnh, mỗi ảnh 64×64", () => {
    expect(Object.keys(ADE20K32_LABELS).sort()).toEqual([
      "airport",
      "beach",
      "city-streets",
      "football-match",
      "house",
      "moraine-lake",
      "new-york",
      "savanna",
    ])
    for (const text of Object.values(ADE20K32_LABELS)) expect(text.length).toBe(64 * 64)
  })

  test("hồ + núi + rừng thông (Moraine Lake) → núi, nước, cây", () => {
    expect(kinds("moraine-lake")).toEqual(["mountain", "water", "tree"])
  })

  test("thành phố nhìn ra sông (New York) → nước", () => {
    expect(kinds("new-york")).toEqual(["water"])
  })

  test("đường phố có hàng cây → cây", () => {
    expect(kinds("city-streets")).toEqual(["tree"])
  })

  test("sân bay, sân bóng, bãi biển (chỉ có cát), nhà cạnh bụi cây, thảo nguyên có dải cây hẹp → không có nền đáng nói", () => {
    for (const name of ["airport", "football-match", "beach", "house", "savanna"])
      expect(kinds(name)).toEqual([])
  })

  test("mô hình 32 lớp không có lớp cột điện nên không bao giờ báo cột điện", () => {
    expect(Object.values(DEEPLAB_ADE20K_32.kinds)).not.toContain("pole")
    for (const name of Object.keys(ADE20K32_LABELS)) expect(kinds(name)).not.toContain("pole")
  })

  test("khoanh chỗ người sẽ đứng: che hết hồ thì mất nước, che hết nửa dưới thì chỉ còn núi và trời", () => {
    const lower = { x: 0, y: 0.55, w: 1, h: 0.45 }
    const k = kinds("moraine-lake", lower)
    expect(k).toContain("mountain")
    expect(k).not.toContain("water")
  })

  test("nối với luật gợi ý: núi + nước chỉ gợi ý khi chụp chân dung, theo ưu tiên núi trước", () => {
    const found = kinds("moraine-lake")
    expect(backgroundHints(found, "portrait")).toEqual([
      { code: "background-wide", kind: "mountain" },
    ])
    expect(backgroundHints(found, "full")).toEqual([])
    // Đường phố có cây: gợi ý cận cảnh khi đang chụp xa, im lặng khi đã chụp chân dung.
    expect(backgroundHints(kinds("city-streets"), "full")).toEqual([
      { code: "background-closeup", kind: "tree" },
    ])
    expect(backgroundHints(kinds("city-streets"), "portrait")).toEqual([])
  })
})

describe("groundGridFromLabels", () => {
  const SCHEME: SegmentationScheme = { name: "toy", kinds: {}, standable: [4, 7] }

  test("bảng không khai báo lớp đứng được thì không có lưới (khác với 'không chỗ nào đứng được')", () => {
    expect(groundGridFromLabels(grid(() => 4), TOY, 10, 10)).toBeNull()
    expect(groundGridFromLabels(grid(() => 4), { name: "x", kinds: {}, standable: [] }, 10, 10)).not.toBeNull()
  })

  test("lớp đứng được là 1, mọi lớp khác (kể cả người) là 0", () => {
    const labels = [4, 7, 13, 22, 0]
    const g = groundGridFromLabels({ width: 5, height: 1, labels: Uint8Array.from(labels) }, SCHEME, 5, 1)
    expect(Array.from(g ?? [])).toEqual([1, 1, 0, 0, 0])
  })

  test("lấy mẫu gần nhất sang kích thước khác, giữ đúng bố cục (nửa trái đứng được)", () => {
    const g = groundGridFromLabels(grid((x) => (x < 5 ? 4 : 22)), SCHEME, 96, 128)
    expect(g?.length).toBe(96 * 128)
    for (const y of [0, 64, 127]) {
      expect(g?.[y * 96 + 0]).toBe(1)
      expect(g?.[y * 96 + 47]).toBe(1)
      expect(g?.[y * 96 + 48]).toBe(0)
      expect(g?.[y * 96 + 95]).toBe(0)
    }
  })

  test("lưới nhãn sai kích thước là lỗi lập trình: ném lỗi", () => {
    expect(() => groundGridFromLabels({ width: 4, height: 4, labels: new Uint8Array(15) }, SCHEME, 8, 8)).toThrow()
  })

  test("bảng của mô hình 32 lớp: đúng các lớp sàn, đường, cỏ, vỉa hè, đất, thảm, bãi cỏ; không có nước, cây, tường, người", () => {
    const standable = DEEPLAB_ADE20K_32.standable ?? []
    expect([...standable].sort((a, b) => a - b)).toEqual([4, 7, 10, 12, 14, 29, 30])
    for (const notGround of [1, 2, 3, 5, 13, 17, 22, 27]) expect(standable).not.toContain(notGround)
  })
})

describe("openingGridFromLabels", () => {
  const SCHEME: SegmentationScheme = { name: "toy", kinds: {}, openings: [9, 15] }

  test("bảng không khai lớp cửa thì không có lưới (khác với 'ảnh không có cửa')", () => {
    expect(openingGridFromLabels(grid(() => 9), TOY, 10, 10)).toBeNull()
    expect(openingGridFromLabels(grid(() => 9), { name: "x", kinds: {}, openings: [] }, 10, 10)).not.toBeNull()
  })

  test("cửa sổ (9) và cửa ra vào (15) là 1, tường và người là 0", () => {
    const g = openingGridFromLabels({ width: 5, height: 1, labels: Uint8Array.from([9, 15, 0, 22, 4]) }, SCHEME, 5, 1)
    expect(Array.from(g ?? [])).toEqual([1, 1, 0, 0, 0])
  })

  test("lấy mẫu gần nhất sang kích thước khác, giữ đúng chỗ cửa (nửa phải)", () => {
    const g = openingGridFromLabels(grid((x) => (x >= 5 ? 15 : 0)), SCHEME, 96, 128)
    expect(g?.length).toBe(96 * 128)
    for (const y of [0, 64, 127]) {
      expect(g?.[y * 96 + 47]).toBe(0)
      expect(g?.[y * 96 + 48]).toBe(1)
    }
  })

  test("lưới nhãn sai kích thước là lỗi lập trình: ném lỗi", () => {
    expect(() => openingGridFromLabels({ width: 4, height: 4, labels: new Uint8Array(15) }, SCHEME, 8, 8)).toThrow()
  })

  test("bảng của mô hình 32 lớp khai đúng hai lớp cửa: cửa sổ 9 và cửa ra vào 15", () => {
    expect([...(DEEPLAB_ADE20K_32.openings ?? [])].sort((a, b) => a - b)).toEqual([9, 15])
    const g = openingGridFromLabels({ width: 3, height: 1, labels: Uint8Array.from([9, 15, 1]) }, DEEPLAB_ADE20K_32, 3, 1)
    expect(Array.from(g ?? [])).toEqual([1, 1, 0])
  })
})
