// Gói một hàm nạp mô hình thành "nạp đúng một lần": mọi người gọi (nạp sớm lúc mở app, rồi hook ở màn hình camera) nhận chung MỘT lần nạp
// đang chạy hoặc đã xong. Lần nạp HỎNG thì bỏ khỏi bộ nhớ đệm, để lần gọi sau thử lại thật thay vì nhận lại lỗi cũ mãi mãi.

export function memoizeLoader<M>(load: () => Promise<M>): () => Promise<M> {
  let pending: Promise<M> | null = null
  return () => {
    if (pending !== null) return pending
    const attempt: Promise<M> = Promise.resolve()
      .then(load)
      .catch((error: unknown) => {
        if (pending === attempt) pending = null
        throw error
      })
    pending = attempt
    return attempt
  }
}
