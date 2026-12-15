import { useEffect, useState } from "react"
import { AppState } from "react-native"

// "unknown" / null / undefined ở những lúc đầu trên một số nền tảng: coi như đang chạy, chỉ "background" và "inactive" mới là không.
const isActive = (state: string | null | undefined): boolean => state !== "background" && state !== "inactive"

/** App đang ở tiền cảnh. Xuống nền (hoặc đang chuyển ứng dụng) thì camera không còn dùng được và vòng phân tích phải dừng, không được cứ thử lại mỗi 400 ms. */
export function useAppActive(): boolean {
  const [active, setActive] = useState(() => isActive(AppState.currentState))
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => setActive(isActive(state)))
    return () => subscription.remove()
  }, [])
  return active
}
