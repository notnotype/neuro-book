/**
 * 模型选择器与 agent 标签用的选项（docs/specs/ui/agent-conversation-view.md 的模型选择器）：
 * 共享纯映射函数已抽至 `nbook/ui/model-picker/options`，由 `nbook.agent` 与 `nbook.inline-ai` 共用。
 */

export {effortViewFor, followOf, modelGroups, modelOptions, providerIconRef, roleOptions} from "nbook/ui/model-picker/options";
export type {PickerModelRow, RoleOption} from "nbook/ui/model-picker/options";
