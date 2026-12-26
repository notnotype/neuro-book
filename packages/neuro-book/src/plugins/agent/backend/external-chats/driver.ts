/**
 * 外部对话引擎的适配层接口（docs/specs/agent/external-sessions.md）：`ExternalChats` 管会话记录、流式节流、MCP 凭据与一轮状态机，每个官方
 * 引擎（`codex app-server`、`agy acp`）实现一份 `ExternalRuntimeDriver` 管自己的子进程生命周期、协议握手、会话恢复与额度读取。
 */

import type {ChatEvent, ChatFailure, CodexCatalog, CodexOverview, ExternalRuntime, RuntimePick, TurnOutcome} from "../../shared/external-chats";

export const EXTERNAL_INSTRUCTIONS = [
    "你在 NeuroBook 里和作者对话，用中文回答。帮他写小说，也帮他做别的事：写代码、给出并运行终端命令、操作这台电脑、读写作品里的文件，都直接做。",
    "开工前先调一次 neurobook 的 guide。对话绑定了作品时，工作目录就是作品目录；没有绑定时是用户主目录。",
    "世界设定与剧情账是结构化的数据，优先用 neurobook 这组工具读写，账本才前后一致，改动的来源也记得下来。",
    "不要直接修改作品的 `.nbook/` 目录：里面是 NeuroBook 的控制数据，改坏了作品可能打不开。",
].join("\n");

export interface OpenSessionInput {
    readonly chatId: string;
    readonly existingSessionId: string | null;
    /** 记录里是否已有过助手的回复：一句话都没答过、引擎尚未落盘的会话续不上时可退回新建。 */
    readonly hasPriorReply: boolean;
    readonly cwd: string;
    readonly chatPick: RuntimePick;
    readonly defaults: RuntimePick;
    readonly endpoint: string;
    readonly credential: string;
    readonly toolTimeoutSeconds: number;
}

export type OpenSessionResult =
    | {readonly ok: true; readonly sessionId: string; readonly catalog: CodexCatalog; readonly pick: RuntimePick}
    | {readonly ok: false; readonly failure: ChatFailure};

/** 驱动把一轮里的流式增量、工具条目与收口交回编排层的回调。 */
export interface TurnSink {
    /** 这一轮是否仍是当前活跃的一轮。 */
    active(): boolean;
    /** 用户是否已按下停止。 */
    stopping(): boolean;
    /** 已经由 NeuroBook MCP 直接写下结果的条目 id：引擎随后报的同名完成事件不再重复写。 */
    readonly answered: ReadonlySet<string>;
    /** 登记一个不带 `_meta.callId` 的在途 NeuroBook MCP 工具条目（如 ACP 的 `call_mcp_tool`），供紧随而来的 MCP 请求认领。 */
    registerMcpToolCall(item: string, toolName: string): void;
    onDelta(type: "text" | "thinking", item: string, delta: string): void;
    onEvent(event: ChatEvent): void;
    onFinished(outcome: TurnOutcome, failure?: ChatFailure): void;
}

export interface StartTurnInput {
    readonly chatId: string;
    readonly sessionId: string;
    readonly text: string;
    readonly pick: RuntimePick;
    readonly sink: TurnSink;
}

export interface ExternalRuntimeDriver {
    readonly runtime: ExternalRuntime;
    /** 审批卡上显示的客户端名（`"Codex"` 或 `"Antigravity"`）。 */
    readonly clientName: string;
    prepare(): Promise<{readonly ok: true; readonly catalog: CodexCatalog} | {readonly ok: false; readonly failure: ChatFailure}>;
    overview(reconnect: boolean): Promise<CodexOverview>;
    /** 确保这场对话在当前引擎进程上已打开或恢复会话；`reconnected` 为真时调用方换发了新凭据。 */
    hasOpenSession(chatId: string, sessionId: string): boolean;
    openSession(input: OpenSessionInput): Promise<OpenSessionResult>;
    /** 发起一轮对话。流式输出与收口经 `input.sink` 异步回调；启动阶段直接抛错或失败时调 `sink.onFinished`。 */
    startTurn(input: StartTurnInput): Promise<void>;
    /** 请求引擎中断这场对话当前在跑的一轮。 */
    interruptTurn(chatId: string, sessionId: string | null): void;
    /** 套餐额度耗尽时尝试现取恢复时刻（毫秒）；取不到为 null。 */
    limitResetsAt(): Promise<number | null>;
    /** 删除对话时清掉驱动里的打开态登记。 */
    forgetChat(chatId: string): void;
    /** 一轮开始时取消本引擎的空闲关停计时；一轮收口或 `prepare` 后重排空闲计时。 */
    cancelIdle(): void;
    scheduleIdle(): void;
    /** 登录态失效后，在该引擎没有在跑对话时立刻关闭进程，让用户重新登录后起新进程。 */
    closeWhenIdle(): void;
    /** 应用停止：关闭本引擎进程树。 */
    stop(): Promise<void>;
}
