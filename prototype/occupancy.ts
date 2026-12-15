// Đổi nhãn phân vùng ADE20K thành "mức bị chiếm chỗ" 0..1. Đây là phần của bản thử, KHÔNG nằm trong engine:
// engine chỉ nhận lưới số, không biết nhãn nào là nhãn nào.

const FREE = new Set([
  "wall", "floor", "ceiling", "sky", "road", "sidewalk", "grass", "earth", "field", "sand", "path",
  "land", "dirt track", "runway", "water", "sea", "lake", "river", "mountain", "hill", "snow",
  "building", "house", "skyscraper", "pier", "step", "stairs", "stairway",
])
const SOFT = new Map<string, number>([["tree", 0.25], ["rock", 0.3], ["fence", 0.5], ["railing", 0.5], ["curtain", 0.3], ["door", 0.2], ["windowpane", 0.2]])

export function occupancyOf(label: string): number {
  if (label === "person") return 1
  if (FREE.has(label)) return 0
  return SOFT.get(label) ?? 0.8
}
