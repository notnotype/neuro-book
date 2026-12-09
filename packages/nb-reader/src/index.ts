/**
 * 章节阅读器核心入口（纯 TS，不引 Vue 与 DOM）：内容模型、阅读偏好与存储、手势与键位判定、分页与进度换算。
 * 渲染层在 `./vue`。边界与约定见 `../AGENTS.md`。
 */

export * from "./gestures";
export * from "./layout";
export * from "./pagination";
export * from "./prefs";
export * from "./source";
