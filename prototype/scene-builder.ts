// Chạy các khối học máy của sơ đồ trên một ảnh 480×640 và trả về đúng thứ engine cần: khung xám, chiếm chỗ, độ gần, đường thẳng.
// pipeline.ts có bản riêng của đoạn này (nó còn vẽ ảnh kết quả); bộ đánh giá dùng bản này để lưu kết quả ra đĩa.
import type { RawImage } from "@huggingface/transformers"
import { rgbaToFrame } from "../src/capture/luma"
import { DepthRunner } from "./depth-run"
import { GRID_H, GRID_W } from "./eval/metrics"
import type { BuiltScene, SceneModels } from "./eval/cache"
import { detectLines } from "./lines"
import { YoloSeg } from "./yolo-seg"

export const DEFAULT_MODELS: SceneModels = { yolo: "yolov8n-seg", depth: "model_int8", depthWidth: 252 }

export async function createSceneBuilder(models: SceneModels = DEFAULT_MODELS): Promise<{ readonly models: SceneModels; build: (photo: RawImage) => Promise<BuiltScene> }> {
  const yolo = await YoloSeg.load(new URL(`./models/${models.yolo}.onnx`, import.meta.url).pathname)
  const depth = await DepthRunner.load({ model: models.depth, width: models.depthWidth })
  return {
    models,
    async build(photo: RawImage): Promise<BuiltScene> {
      const rgb = photo.rgb()
      const small = await rgb.resize(GRID_W, GRID_H)
      return {
        frame: rgbaToFrame(small.rgba().data, GRID_W, GRID_H),
        occupancy: (await yolo.run(rgb, GRID_W, GRID_H)).occupancy,
        closeness: await depth.closeness(rgb, GRID_W, GRID_H),
        lines: await detectLines(rgb),
      }
    },
  }
}
