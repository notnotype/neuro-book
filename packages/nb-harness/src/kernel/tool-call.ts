/**
 * `@notnotype/nb-harness/kernel/tool-call`：宿主不经运行循环执行工具时，与内核同一份的四个函数。
 * 实现在 `run/tool-call.ts`（内核循环从那里导入；`kernel/` 根上的入口不许被目录引用，所以不放在这里）。
 */

export {argumentProblems as toolArgumentProblems, effectOf as toolEffect, normalizeResult as normalizeToolResult, toolInfo} from "./run/tool-call.js";
