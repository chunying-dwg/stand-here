// expo-camera không bảo đảm hai lần takePictureAsync chồng nhau trên cùng một camera: lần sau có thể bị từ chối hoặc làm hỏng lần trước.
// Vòng phân tích (chụp vài lần/giây) và nút chụp ảnh dùng chung một camera, nên mọi lần chụp phải xếp hàng qua đây.
// Nút chụp chờ tối đa một lần chụp phân tích đang dở (0,3–1 giây); vòng phân tích thì nhường lượt cho ảnh của người dùng.

export type Lock = { run<T>(task: () => Promise<T>): Promise<T> }

export function createLock(): Lock {
  let tail: Promise<void> = Promise.resolve()
  return {
    run<T>(task: () => Promise<T>): Promise<T> {
      const result = tail.then(task)
      // Một việc lỗi không được chặn các việc sau: hàng đợi chỉ cần biết "đã xong", không cần biết kết quả.
      tail = result.then(
        () => undefined,
        () => undefined
      )
      return result
    },
  }
}

/** Một màn hình chỉ có một camera, nên dùng một khóa chung. */
export const cameraLock: Lock = createLock()
