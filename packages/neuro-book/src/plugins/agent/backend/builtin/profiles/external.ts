/**
 * 外部会话（docs/specs/agent/external.md）：外部 Agent 经 `nbook` 命令行调 NeuroBook 工具时用的会话。没有工具，也没有模型运行：
 * 外部调用是这个会话上唯一会执行工具的东西（`backend/external/`）。`defaultTools: false` 且 `tools` 为空，缺了它会话会自动并上所有
 * `defaultForAll` 的工具（问题报告、作品管理等），再被按无人值守跑模型。提示词只在有人从界面对这个会话发话时用得上。
 */

import {defineProfile} from "@notnotype/nb-harness/kernel";

import {EXTERNAL_PROFILE} from "../../../shared/contracts";
import type {AgentProfileDeclaration, AgentProfileImplementation} from "../../../shared/points";

const NAME = "外部调用";
const DESCRIPTION = "外部 Agent 调用 NeuroBook 工具时用的会话，不能在这里对话。";

export const EXTERNAL_DECLARATION: AgentProfileDeclaration = {name: NAME, description: DESCRIPTION, display: {name: {"zh-CN": NAME, "en-US": "External calls"}, description: {"zh-CN": DESCRIPTION, "en-US": "The conversation external Agents use to call NeuroBook tools. You can't chat in it."}}, tools: {required: [], optional: []}, hidden: true, defaultTools: false};

const SYSTEM = "这是外部 Agent 调用 NeuroBook 工具时用的会话，没有工具，也不能在这里完成任务。要继续请回到那个 Agent。";

export function externalProfile(): AgentProfileImplementation {
    return defineProfile({id: EXTERNAL_PROFILE, version: "1", name: NAME, description: DESCRIPTION, system: SYSTEM});
}
