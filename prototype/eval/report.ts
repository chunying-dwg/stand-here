// Dựng báo cáo chữ từ kết quả chấm điểm. Thuần để kiểm thử được; score.ts chỉ lo đọc tệp và in.
import type { Agreement, ConfigName, Report } from "./evaluate"
import { summarizeByGroup } from "./evaluate"

/** Dưới ngưỡng này, khoảng tin cậy quá rộng để rút ra kết luận. */
export const MIN_RELIABLE_IMAGES = 30

const pct = (x: number): string => `${Math.round(x * 100)}%`
const pad = (s: string, n: number): string => s.padEnd(n, " ")
const padL = (s: string, n: number): string => s.padStart(n, " ")

const LABELS: Record<ConfigName, string> = {
  center: "center (luôn ở giữa)",
  luma: "luma (độ sáng)",
  "luma+occ": "+ chiếm chỗ (YOLO)",
  "luma+occ+depth": "+ độ sâu",
  full: "full (+ đường thẳng)",
}

export function formatReport(annotator: string, r: Report): string {
  const out: string[] = []
  out.push(`Người gán: ${annotator}`)
  out.push(
    `Ảnh đã chấm: ${r.nScored} (${r.nGood} có chỗ đẹp, ${r.nNone} không có chỗ đẹp); ${r.nExcluded} bị loại; ${r.nIncomplete} chưa gán xong`
  )
  if (r.nGood < MIN_RELIABLE_IMAGES)
    out.push(
      `⚠ Chỉ ${r.nGood} ảnh có chỗ đẹp (< ${MIN_RELIABLE_IMAGES}): khoảng tin cậy rất rộng. Số liệu dưới đây chỉ để thử máy, đừng kết luận.`
    )
  if (r.chance !== null) out.push(`Mức may rủi (đặt khung ngẫu nhiên trong tập ứng viên): ${pct(r.chance)} ảnh sẽ "đúng chỗ"`)
  out.push("")

  out.push(`${pad("Cấu hình", 24)}${padL("đúng chỗ", 10)}  ${pad("KTC 95%", 10)}${padL("vào vùng xấu", 14)}${padL("trượt", 7)}${padL("báo nhầm", 10)}${padL("nhận 'không có chỗ'", 21)}`)
  for (const c of r.configs) {
    const s = c.summary
    const rate = c.successRate
    out.push(
      pad(LABELS[c.config], 24) +
        padL(rate === null ? "-" : `${s.success}/${s.nGood} ${pct(rate.value)}`, 10) +
        "  " +
        pad(rate === null ? "-" : `${pct(rate.lo)}–${pct(rate.hi)}`, 10) +
        padL(String(s.inBad), 14) +
        padL(String(s.miss), 7) +
        padL(String(s.falseAbstain), 10) +
        padL(r.nNone === 0 ? "-" : `${s.abstainCorrect}/${s.nNone}`, 21)
    )
  }
  out.push("(báo nhầm = engine khuyên xoay máy dù cảnh có chỗ đẹp)")

  if (r.versus.length > 0) {
    out.push("")
    out.push(`So với luma trên ảnh có chỗ đẹp (McNemar chính xác, ${r.versus.length} phép so sánh, chưa hiệu chỉnh):`)
    for (const v of r.versus) {
      const verdict = v.onlyConfig + v.onlyBaseline === 0 ? "không ảnh nào khác nhau" : v.p < 0.05 ? "khác biệt khó là may rủi" : "chưa đủ bằng chứng"
      out.push(`  ${pad(LABELS[v.config], 24)} chỉ nó đúng ${padL(String(v.onlyConfig), 3)} | chỉ luma đúng ${padL(String(v.onlyBaseline), 3)} | p = ${v.p.toFixed(3)}  → ${verdict}`)
    }
  }

  const shown: ConfigName[] = ["center", "luma", "full"]
  const reports = r.configs.filter((c) => shown.includes(c.config))
  const groups = new Map(reports.map((c) => [c.config, summarizeByGroup(c.results)] as const))
  const names = [...new Set([...groups.values()].flatMap((g) => [...g.keys()]))].sort((a, b) => a.localeCompare(b, "vi"))
  if (names.length > 1) {
    out.push("")
    out.push(`Theo loại cảnh (đúng chỗ / số ảnh có chỗ đẹp):`)
    out.push(pad("", 18) + reports.map((c) => padL(c.config, 10)).join(""))
    for (const n of names) {
      const cells = reports.map((c) => {
        const s = groups.get(c.config)?.get(n)
        return padL(s === undefined || s.nGood === 0 ? "-" : `${s.success}/${s.nGood}`, 10)
      })
      out.push(pad(n, 18) + cells.join(""))
    }
  }
  return out.join("\n")
}

export function formatAgreement(a: string, b: string, ag: Agreement): string {
  if (ag.nBoth === 0) return `Đồng thuận ${a} ↔ ${b}: chưa có ảnh nào cả hai cùng gán xong.`
  const iou = ag.meanGoodIoU === null ? "không có ảnh nào cả hai đều thấy chỗ đẹp" : `độ trùng vùng good trung bình ${pct(ag.meanGoodIoU)} (trên ${ag.nIoU} ảnh)`
  return `Đồng thuận ${a} ↔ ${b}: ${ag.nBoth} ảnh chung; cùng kết luận có/không có chỗ đẹp ${ag.sameNoGoodSpot}/${ag.nBoth}; ${iou}.`
}
