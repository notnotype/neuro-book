/**
 * 剧情拍系统第二版浏览器共用层统一出口（供 `t59` 因果网图与 `t60` 章节编排共享）。
 */

export {
    createBrowserCanonReadView,
    fetchWorldBeatsSnapshot,
    formatBeatFailure,
    paletteHueOf,
    projectToBeatState,
    type WorldBeatsSnapshot,
} from "./canon-bridge";
export {
    createPlotBeatsSharedStore,
    ORIGIN_LABEL,
    type BeatSurfaceOrigin,
    type BinderWriteOutcome,
    type BinderWriteRequest,
    type EditWindowState,
    type HistoryEventListener,
    type PlacementWriteRequest,
    type PlotBeatsSharedStore,
    type SharedBeatSelection,
    type StatusNotice,
    type UndoStep,
    type WorldWriteOutcome,
    type WorldWriteRequest,
} from "./shared-store";
export {useRealBeatEditHost, type RealBeatEditHostOptions} from "./beat-edit-host";
