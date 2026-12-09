/** 渲染层入口：受管部件、宿主数据形状的类型、翻译端口。界面文字的目录从 `@notnotype/nb-reader/locales` 取。 */

export {default as ReaderBlockHtml} from "./ReaderBlockHtml.vue";
export {default as ReaderChrome} from "./ReaderChrome.vue";
export {default as ReaderListenBar} from "./ReaderListenBar.vue";
export {default as ReaderProgress} from "./ReaderProgress.vue";
export {default as ReaderSettings} from "./ReaderSettings.vue";
export {default as ReaderShell} from "./ReaderShell.vue";
export {default as ReaderStage} from "./ReaderStage.vue";
export {default as ReaderToc} from "./ReaderToc.vue";
export {provideReaderText, useReaderText} from "./text";
export type {ReaderTextApi, ReaderTextKey} from "./text";
export type {ReaderPageChangePayload, ReaderProgressPayload} from "./stage/types";
export type {ListenBarMode, ReaderChapterMeta, ReaderChapterSummary, ReaderJumpAnchor, ReaderVolumeGroup} from "./types";
export type {ReaderAnchor, ReaderAnchorPosition, ReaderChapterNavigation, ReaderCommentsKind, ReaderCommentsScope, ReaderDrawerKind} from "./shell/types";
