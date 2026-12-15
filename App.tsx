import { useCameraPermissions } from "expo-camera"
import { StatusBar } from "expo-status-bar"
import { Linking, Pressable, StyleSheet, Text, View } from "react-native"
import { SafeAreaProvider } from "react-native-safe-area-context"
import { CameraScreen } from "./src/screens/camera-screen"

export default function App() {
  const [permission, requestPermission] = useCameraPermissions()

  let body: React.ReactNode
  if (permission === null) {
    body = <Text style={styles.text}>Đang kiểm tra quyền camera…</Text>
  } else if (!permission.granted) {
    body = (
      <>
        <Text style={styles.title}>StandHere cần dùng camera</Text>
        <Text style={styles.text}>
          Ứng dụng phân tích cảnh ngay trên máy để gợi ý chỗ đứng. Hình ảnh không được gửi đi đâu.
        </Text>
        {permission.canAskAgain ? (
          <Pressable accessibilityRole="button" style={styles.button} onPress={() => void requestPermission()}>
            <Text style={styles.buttonText}>Cho phép dùng camera</Text>
          </Pressable>
        ) : (
          <>
            <Text style={styles.text}>Quyền camera đang bị tắt. Hãy bật lại trong Cài đặt của máy.</Text>
            <Pressable accessibilityRole="button" style={styles.button} onPress={() => void Linking.openSettings()}>
              <Text style={styles.buttonText}>Mở Cài đặt</Text>
            </Pressable>
          </>
        )}
      </>
    )
  } else {
    body = null
  }

  return (
    <SafeAreaProvider>
      <View style={styles.root}>
        <StatusBar style="light" />
        {body === null ? <CameraScreen /> : <View style={styles.center}>{body}</View>}
      </View>
    </SafeAreaProvider>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#111" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 16 },
  title: { color: "#fff", fontSize: 20, fontWeight: "700", textAlign: "center" },
  text: { color: "#ccc", fontSize: 15, textAlign: "center" },
  button: { backgroundColor: "#ffd23f", paddingVertical: 12, paddingHorizontal: 20, borderRadius: 10 },
  buttonText: { color: "#111", fontWeight: "700", fontSize: 16 },
})
