// Ghi trang phân vùng THẬT của app ra work/segment.html để segment.mjs chạy trong Chrome không đầu.
// Chạy: cd prototype && bun run review/segment-prep.ts
import { writeFileSync } from "node:fs"
import { SEGMENT_HTML } from "../../src/segment/segment-page"

writeFileSync(new URL("./work/segment.html", import.meta.url).pathname, SEGMENT_HTML)
console.log("đã ghi work/segment.html")
