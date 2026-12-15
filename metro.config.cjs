// Mô hình học máy (.tflite) nằm trong gói app và được nạp bằng `require(...)`, nên Metro phải coi nó là tệp tài nguyên.
const { getDefaultConfig } = require("expo/metro-config")

const config = getDefaultConfig(__dirname)
config.resolver.assetExts.push("tflite")

module.exports = config
