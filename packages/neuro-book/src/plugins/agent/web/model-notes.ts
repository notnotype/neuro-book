/**
 * 常用模型的一句话评语（模型选择器的“全部模型”页）。只写真的写过的这几个，别的模型界面上不显示，不拿通用的话凑数。
 * 文案在目录的 `conversation.modelNotes`。
 */

import type {TextRef} from "@notnotype/nb-ui/text";

import {agentText} from "../shared/text";

const NOTES = [
    ["claude-opus-4-5", "conversation.modelNotes.opus45"],
    ["claude-sonnet-4-5", "conversation.modelNotes.sonnet45"],
    ["claude-haiku-4-5", "conversation.modelNotes.haiku45"],
    ["deepseek-v3-2", "conversation.modelNotes.deepseekV32"],
    ["deepseek-r2", "conversation.modelNotes.deepseekR2"],
    ["gpt-5", "conversation.modelNotes.gpt5"],
    ["gpt-5-3-codex", "conversation.modelNotes.gpt53Codex"],
    ["gemini-2-5-pro", "conversation.modelNotes.gemini25Pro"],
    ["gemini-3-1-pro", "conversation.modelNotes.gemini31Pro"],
] as const;

/**
 * 按模型 id 找评语。同一个模型在各家的 id 写法不同：中转站前面带厂商（`anthropic/claude-sonnet-4.5`），版本号用点或横线，后面
 * 可能带日期、`latest`、`preview` 或冒号变体。除了这些后缀必须整个对上：`gpt-5-mini` 不是 `gpt-5`。
 */
export function modelNote(id: string): TextRef | undefined {
    const name = id.toLowerCase().split("/").at(-1)!.split(":")[0]!.replaceAll(".", "-").replace(/-(?:latest|preview|\d{8}|\d{4}-\d{2}-\d{2})$/u, "");
    const found = NOTES.find(([known]) => known === name);
    return found === undefined ? undefined : agentText(found[1]);
}
