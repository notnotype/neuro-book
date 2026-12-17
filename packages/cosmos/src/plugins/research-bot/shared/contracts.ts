/**
 * `cosmos.research-bot` 公开合同：进程内服务键、对话结果与请求体 schema。
 * 对话里出现的条目文字都来自入库时已脱敏的内容，群号与成员账号不会进入模型上下文。
 */

import {Type} from "typebox";

import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

export const RESEARCH_BOT_PROFILE = "cosmos.research-bot";

/** 机器人可读写的长期记忆文件（相对 `memory/`）：画像、词表、研究笔记。 */
export const BOT_MEMORY_FILES = ["PROFILE.md", "vocab.md", "notes.md"] as const;
export type BotMemoryFile = (typeof BOT_MEMORY_FILES)[number];

export const BOT_TOOL_IDS = {
    search: "cosmos.search_items",
    readItem: "cosmos.read_item",
    readMemory: "cosmos.read_memory",
    writeMemory: "cosmos.write_memory",
} as const;

export interface ResearchToolTrace {
    readonly tool: string;
    readonly status: "ok" | "error";
    /** 一行脱敏摘要，例如检索词或文件名，供界面展示“机器人做了什么”。 */
    readonly summary: string;
}

export type ResearchChatResult =
    | {
        readonly ok: true;
        readonly sessionId: string;
        readonly runId: string;
        readonly text: string;
        readonly tools: readonly ResearchToolTrace[];
    }
    | {readonly ok: false; readonly code: "model_unavailable" | "session_not_found" | "run_failed"; readonly message: string};

export interface CosmosResearchBotService {
    chat(input: {readonly sessionId?: string; readonly message: string}): Promise<ResearchChatResult>;
    listSessions(): Promise<readonly {readonly id: string; readonly createdAt: number}[]>;
}

export const cosmosResearchBotKey: ServiceKey<CosmosResearchBotService> = defineServiceKey<CosmosResearchBotService>("cosmos.research-bot/research-bot");

export const ChatBodySchema = Type.Object({
    sessionId: Type.Optional(Type.String({minLength: 1, maxLength: 128})),
    message: Type.String({minLength: 1, maxLength: 4000}),
});
