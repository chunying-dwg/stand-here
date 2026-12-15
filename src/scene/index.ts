export { estimateShift, shiftGrid, shiftLines, type Shift } from "./motion"
export { SceneTracker, type TrackedScene, type TrackerOptions } from "./tracker"
export { composeScene } from "./compose"
export { combineGround, withLabelGround, withLabelOpenings } from "./combine-ground"
export { dropLinesInRect } from "./drop-lines"
export {
  DEFAULT_GROUND_OPTIONS,
  GROUND_MAX_TILT_DEG,
  groundFromCloseness,
  groundUsableAtTilt,
  type GroundFromDepthOptions,
} from "./ground-from-depth"
export { detectLines, type LineDetectOptions } from "./line-detect"
