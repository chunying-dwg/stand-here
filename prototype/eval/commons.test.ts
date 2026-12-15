import { describe, expect, test } from "bun:test"
import { acceptableLicense, type CommonsPage, getJson, getWithRetry, pagesOf, pickCandidates, searchUrl, stripHtml } from "./commons"

const page = (over: Partial<NonNullable<CommonsPage["imageinfo"]>[number]> = {}, id = 1, title = "File:A.jpg"): CommonsPage => ({
  pageid: id,
  title,
  imageinfo: [
    {
      width: 1600,
      height: 2400,
      mime: "image/jpeg",
      thumburl: "https://upload.example/a.jpg",
      descriptionurl: "https://commons.example/File:A.jpg",
      extmetadata: { LicenseShortName: { value: "CC BY-SA 4.0" }, Artist: { value: '<a href="x">Ten &amp; Ho</a>' } },
      ...over,
    },
  ],
})
const opts = () => ({ minWidth: 800, minAspect: 0.95, maxPerAuthor: 2, authorCounts: new Map<string, number>(), seenPageIds: new Set<number>() })

describe("acceptableLicense", () => {
  test("nhận giấy phép mở", () => {
    for (const ok of ["CC BY 4.0", "CC BY-SA 3.0", "CC BY-SA 4.0", "CC0", "Public domain", "PDM 1.0"]) expect(acceptableLicense(ok)).toBe(true)
  })
  test("loại giấy phép khác, rỗng, hoặc chỉ GFDL", () => {
    for (const no of ["", "GFDL", "CC BY-NC 4.0", "CC BY-ND 4.0", "Copyrighted free use", "Unknown", "Attribution"]) expect(acceptableLicense(no)).toBe(false)
  })
})

describe("stripHtml", () => {
  test("bỏ thẻ và giải mã thực thể thường gặp", () => {
    expect(stripHtml('<a href="x">Ten &amp; Ho</a> <b>2020</b>')).toBe("Ten & Ho 2020")
    expect(stripHtml("a&nbsp;&nbsp;b &quot;c&quot; &#39;d&#39;")).toBe('a b "c" \'d\'')
  })
})

describe("pickCandidates", () => {
  test("nhận ảnh dọc đủ lớn, giấy phép mở và ghi đủ nguồn", () => {
    const [c] = pickCandidates([page()], 5, opts())
    expect(c).toEqual({ pageid: 1, title: "A.jpg", thumbUrl: "https://upload.example/a.jpg", pageUrl: "https://commons.example/File:A.jpg", license: "CC BY-SA 4.0", author: "Ten & Ho" })
  })

  test("loại ảnh ngang, nhỏ, không phải JPEG, giấy phép lạ, không có bản thu nhỏ, đã có", () => {
    const o = opts()
    o.seenPageIds = new Set([9])
    const pages = [
      page({ width: 2400, height: 1600 }, 2),
      page({ width: 600, height: 900 }, 3),
      page({ mime: "image/png" }, 4),
      page({ extmetadata: { LicenseShortName: { value: "CC BY-NC 4.0" } } }, 5),
      page({ thumburl: undefined as unknown as string }, 6),
      page({}, 9),
    ]
    expect(pickCandidates(pages, 10, o)).toEqual([])
  })

  test("ảnh vuông và gần vuông qua ngưỡng, ảnh hơi ngang bị loại", () => {
    expect(pickCandidates([page({ width: 1000, height: 1000 }, 1)], 5, opts())).toHaveLength(1)
    expect(pickCandidates([page({ width: 1000, height: 940 }, 2)], 5, opts())).toHaveLength(0)
  })

  test("giới hạn số ảnh mỗi tác giả trên toàn lần chạy, và giới hạn tổng", () => {
    const o = opts()
    const many = [1, 2, 3, 4].map((i) => page({}, i, `File:${i}.jpg`))
    expect(pickCandidates(many, 10, o)).toHaveLength(2) // maxPerAuthor = 2
    expect(pickCandidates([page({}, 7)], 10, o)).toHaveLength(0) // cùng tác giả, lần gọi sau vẫn bị chặn
    const o2 = opts()
    expect(pickCandidates(many.map((p, i) => page({ extmetadata: { LicenseShortName: { value: "CC0" }, Artist: { value: `tác giả ${i}` } } }, i + 10)), 3, o2)).toHaveLength(3)
  })
})

describe("getWithRetry", () => {
  const noWait = async () => {}
  test("429 rồi 200: thử lại và thành công, chờ theo Retry-After", async () => {
    const waits: number[] = []
    let n = 0
    const res = await getWithRetry("https://x", {
      sleep: async (ms) => void waits.push(ms),
      fetchFn: async () => (n++ === 0 ? new Response("", { status: 429, headers: { "retry-after": "3" } }) : new Response("ok")),
    })
    expect(await res.text()).toBe("ok")
    expect(waits).toEqual([3000])
  })
  test("lỗi phía mình (404) không thử lại", async () => {
    let n = 0
    await expect(getWithRetry("https://x", { sleep: noWait, fetchFn: async () => (n++, new Response("", { status: 404 })) })).rejects.toThrow("404")
    expect(n).toBe(1)
  })
  test("lỗi mạng và 503 liên tục: hết lượt thử thì báo lỗi, số lần đúng bằng attempts", async () => {
    let n = 0
    await expect(getWithRetry("https://x", { attempts: 3, sleep: noWait, fetchFn: async () => (n++, Promise.reject(new Error("mạng đứt"))) })).rejects.toThrow("hết 3 lượt")
    expect(n).toBe(3)
  })
  test("thời gian chờ tăng gấp đôi mỗi lượt", async () => {
    const waits: number[] = []
    await expect(getWithRetry("https://x", { attempts: 4, baseDelayMs: 100, sleep: async (ms) => void waits.push(ms), fetchFn: async () => new Response("", { status: 503 }) })).rejects.toThrow()
    expect(waits).toEqual([100, 200, 400])
  })
})

describe("getJson", () => {
  test("200 kèm trang HTML (bị giới hạn) rồi JSON: thử lại cả yêu cầu", async () => {
    let n = 0
    const json = await getJson("https://x", { sleep: async () => {}, fetchFn: async () => new Response(n++ === 0 ? "<html>Too many requests</html>" : '{"a":1}') })
    expect(json).toEqual({ a: 1 })
    expect(n).toBe(2)
  })
  test("luôn trả HTML: báo lỗi nêu rõ lý do", async () => {
    await expect(getJson("https://x", { attempts: 2, sleep: async () => {}, fetchFn: async () => new Response("<html>") })).rejects.toThrow(/không phải JSON/)
  })
  test("404 báo lỗi ngay, không thử lại", async () => {
    let n = 0
    await expect(getJson("https://x", { sleep: async () => {}, fetchFn: async () => (n++, new Response("", { status: 404 })) })).rejects.toThrow("404")
    expect(n).toBe(1)
  })
})

describe("searchUrl / pagesOf", () => {
  test("URL có bộ lọc ảnh chất lượng khi được yêu cầu và mã hóa đúng", () => {
    const u = new URL(searchUrl("brick wall", true))
    expect(u.searchParams.get("gsrsearch")).toBe('filetype:bitmap incategory:"Quality images" brick wall')
    expect(new URL(searchUrl("brick wall", false)).searchParams.get("gsrsearch")).toBe("filetype:bitmap brick wall")
    expect(u.searchParams.get("iiurlwidth")).toBe("1024")
  })
  test("không có kết quả trả mảng rỗng; phản hồi lạ báo lỗi", () => {
    expect(pagesOf({ batchcomplete: true })).toEqual([])
    expect(pagesOf({ query: { pages: [{ pageid: 1, title: "File:A.jpg" }] } })).toHaveLength(1)
    expect(() => pagesOf({ query: { pages: {} } })).toThrow()
    expect(() => pagesOf(null)).toThrow()
  })
})
