/**
 * 人设与记忆扩展 `nbook.bots.memory` 的契约（docs/specs/bots/memory.md 输出 5）：交给 Profile 读的两个布尔值，表示槽 `persona`、`memory`
 * 此刻有没有内容。放在不拖实现的模块里，岗位 Profile 写进 `dependsOn` 时不必导入 `memory.ts`。
 */

import {defineContract, shape} from "@notnotype/nb-harness/kernel";

import {MEMORY_EXTENSION} from "../shared/contracts";

export const memoryContract = defineContract(MEMORY_EXTENSION, {exports: shape<{persona: boolean; memory: boolean}>()});
