// Mỗi lần chỉ một lần suy luận trên một mô hình native, kèm hạn chót. Thuần TypeScript, không phụ thuộc React: test được.
//
// Vì sao tách riêng: suy luận native không ngắt giữa chừng được, nên "quá hạn" chỉ có nghĩa là app thôi chờ. Lần chạy thật vẫn đang dùng mô hình;
// cờ bận phải giữ tới khi lần chạy thật XONG, không phải khi quá hạn, vì hai lần chạy chồng nhau trên cùng một mô hình là không an toàn.

/** Từ chối sau `ms` nếu `work` chưa xong. Không hủy được `work`. */
export function withTimeout<T>(work: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms)
    work.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    )
  })
}

export class SingleFlight {
  private flying = false

  constructor(
    private readonly timeoutMs: number,
    private readonly timeoutMessage: string,
    private readonly busyMessage: string
  ) {}

  /** Đang có một lần chạy chưa xong (kể cả lần đã quá hạn). */
  get busy(): boolean {
    return this.flying
  }

  /** Chạy `work` nếu rảnh; bận thì từ chối ngay mà không gọi `work`. */
  run<T>(work: () => Promise<T>): Promise<T> {
    if (this.flying) return Promise.reject(new Error(this.busyMessage))
    this.flying = true
    let promise: Promise<T>
    try {
      promise = work()
    } catch (error) {
      this.flying = false
      return Promise.reject(error instanceof Error ? error : new Error(String(error)))
    }
    promise
      .finally(() => {
        this.flying = false
      })
      .catch(() => undefined)
    return withTimeout(promise, this.timeoutMs, this.timeoutMessage)
  }
}
