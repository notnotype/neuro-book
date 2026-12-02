/**
 * NeuroBook 内置工具的贡献 id 里，压缩要认的那几个（shake 的占位、放回找“最近读过或改过的文件”）。与 `builtin/index.ts` 的贡献
 * 用同一组字面量：改 id 时两处一起改，否则压缩认不出这些调用。写入工具的 id 取合同里的 `BUILTIN_WRITE_TOOLS`（别的插件也按它认写入）。
 */

import type {BuiltinToolIds} from "@notnotype/nb-harness/kit/compaction";

import {BUILTIN_WRITE_TOOLS} from "../../shared/contracts";

export const BUILTIN_TOOL_IDS: BuiltinToolIds = {
    read: "nbook.agent.read",
    write: BUILTIN_WRITE_TOOLS.write,
    edits: BUILTIN_WRITE_TOOLS.edits,
    search: ["nbook.agent.grep", "nbook.agent.glob"],
    shell: "nbook.agent.shell",
};
