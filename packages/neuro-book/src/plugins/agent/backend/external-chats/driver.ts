/**
 * 外部对话引擎的适配层接口（docs/specs/agent/external-sessions.md）：`ExternalChats` 管会话记录、流式节流、MCP 凭据与一轮状态机，每个官方
 * 引擎（`codex app-server`、`agy acp`）实现一份 `ExternalRuntimeDriver` 管自己的子进程生命周期、协议握手、会话恢复与额度读取。
 */

import type {ToolImage} from "@notnotype/nb-harness/kernel/contracts";

import type {ChatEvent, ChatFailure, CodexCatalog, CodexOverview, ExternalRuntime, RuntimePick, TurnOutcome} from "../../shared/external-chats";
import type {TurnInputPart} from "./media";

/** 内嵌对话专用的 MCP 服务名：与设置页导出的全局命令行 `[mcp_servers.neurobook]` 错开，避免 Codex 递归合并同名表时报传输类型冲突。 */
export const EMBEDDED_MCP_SERVER = "neurobook_chat";
export const LEGACY_MCP_SERVER = "neurobook";

export function isNeurobookMcpServer(name: unknown): boolean {
    return name === EMBEDDED_MCP_SERVER || name === LEGACY_MCP_SERVER;
}

/**
 * `persona`：Bot 的人设与常驻记忆（归属插件写好的整段文字），接在引擎说明之后；普通对话没有。`history`：从别的模型换过来接着聊时的
 * 前情，放在最后。
 */
export function externalInstructions(cwdKind: "project" | "home" = "project", persona?: string, history?: string): string {
    const base = [
        "你在 NeuroBook 里和作者对话，用中文回答。帮他写小说，也帮他做别的事：写代码、给出并运行终端命令、操作这台电脑、读写作品里的文件，都直接做。",
        cwdKind === "project"
            ? `开工前先调一次 ${EMBEDDED_MCP_SERVER} 的 guide。当前对话绑定了作品，你的工作目录就是这本作品的根目录。`
            : `开工前先调一次 ${EMBEDDED_MCP_SERVER} 的 guide。当前对话未绑定在架作品，你的工作目录是用户主目录。`,
        `世界设定与剧情账是结构化的数据，优先用 ${EMBEDDED_MCP_SERVER} 这组工具读写，账本才前后一致，改动的来源也记得下来。`,
        "不要直接修改作品的 `.nbook/` 目录：里面是 NeuroBook 的控制数据，改坏了作品可能打不开。",
    ];
    const before = history === undefined ? [] : ["", history];
    if (persona === undefined) return [...base, ...before].join("\n");
    return [
        ...base,
        `bot:// 开头的地址只有 ${EMBEDDED_MCP_SERVER} 这组文件工具认得，你自带的命令与补丁工具读写不到。`,
        "",
        "下面是你在这场对话里的身份与记忆，始终按它说话：",
        "",
        persona,
        ...before,
    ].join("\n");
}

export const EXTERNAL_INSTRUCTIONS = externalInstructions("project");

export interface OpenSessionInput {
    readonly chatId: string;
    readonly existingSessionId: string | null;
    /** 记录里是否已有任何一轮到达过引擎（思考、文字或工具条目）：未曾跑过一轮的空会话续不上时可换建新会话，跑过的必须报 `thread-gone`。 */
    readonly hasDeliveredTurn: boolean;
    readonly cwd: string;
    readonly cwdKind: "project" | "home";
    /** 上一轮停止超时未获远端确认、或工作目录已变更时强制重开会话并轮换凭据。 */
    readonly forceReopen?: boolean;
    readonly chatPick: RuntimePick;
    readonly defaults: RuntimePick;
    /** 用户在设置页对本引擎配置的逐模型启用开关与单模型默认思考档覆盖。 */
    readonly modelOverrides?: Readonly<Record<string, {readonly enabled?: boolean; readonly defaultEffort?: string}>>;
    readonly toolTimeoutSeconds: number;
    /** Bot 的人设与常驻记忆；新建、恢复会话时都要交给引擎，交不了就报 `persona-unavailable`。 */
    readonly persona?: string;
    /** 从别的模型换过来接着聊时的前情；同人设一样，新建、恢复会话时都带着。 */
    readonly history?: string;
    /** 仅在驱动确认需要新建或重开远端会话时当场签发新的 MCP 地址与凭据；缓存命中时绝不调用。 */
    readonly acquireMcpAccess: () => {readonly endpoint: string; readonly credential: string} | null;
}

export type OpenSessionResult =
    /** `instructed: false`：引擎没有收系统说明的地方，前情要由第一句话带过去。 */
    | {readonly ok: true; readonly sessionId: string; readonly catalog: CodexCatalog; readonly pick: RuntimePick; readonly instructed?: false}
    | {readonly ok: false; readonly failure: ChatFailure};

/** 驱动把一轮里的流式增量、工具条目与收口交回编排层的回调。 */
export interface TurnSink {
    /** 这一轮是否仍是当前活跃的一轮。 */
    active(): boolean;
    /** 用户是否已按下停止。 */
    stopping(): boolean;
    /** 已经由 NeuroBook MCP 直接写下结果的条目 id：引擎随后报的同名完成事件不再重复写。 */
    readonly answered: ReadonlySet<string>;
    /** 登记一个不带 `_meta.callId` 的在途 NeuroBook MCP 工具条目（如 ACP 的 `call_mcp_tool`），供紧随而来的 MCP 请求按工具名与参数认领。 */
    registerMcpToolCall(item: string, toolName: string, args?: unknown): void;
    /** 引擎中途把模型改路由到另一模型时更新本轮记录。 */
    onModelRerouted?(model: string): void;
    /** 未关联到本机 MCP 的外部工具完成事件携带了合法图片块时，拍成快照并落入 `tool-finished`。 */
    onToolFinishedWithImages?(event: Extract<ChatEvent, {type: "tool-finished"}>, images: readonly ToolImage[]): void;
    onDelta(type: "text" | "thinking", item: string, delta: string): void;
    onEvent(event: ChatEvent): void;
    onFinished(outcome: TurnOutcome, failure?: ChatFailure): void;
}

export interface StartTurnInput {
    readonly chatId: string;
    readonly sessionId: string;
    readonly text: string;
    readonly parts: readonly TurnInputPart[];
    readonly pick: RuntimePick;
    readonly sink: TurnSink;
}

export interface ExternalRuntimeDriver {
    readonly runtime: ExternalRuntime;
    /** 审批卡上显示的客户端名（`"Codex"` 或 `"Antigravity"`）。 */
    readonly clientName: string;
    prepare(): Promise<{readonly ok: true; readonly catalog: CodexCatalog} | {readonly ok: false; readonly failure: ChatFailure}>;
    overview(reconnect: boolean): Promise<CodexOverview>;
    /** 受控拉起官方命令行登录（不读写凭据、不反代）；退出后回收空闲旧进程以便重检。 */
    login(): Promise<{readonly ok: true} | {readonly ok: false; readonly failure: ChatFailure}>;
    /** 检查这场对话在当前引擎进程上是否已打开且工作目录未变、也没有遗留未确认收口的停止轮次。 */
    hasOpenSession(chatId: string, sessionId: string, cwd: string): boolean;
    openSession(input: OpenSessionInput): Promise<OpenSessionResult>;
    /** 发起一轮对话。流式输出与收口经 `input.sink` 异步回调；启动阶段直接抛错或失败时调 `sink.onFinished`。 */
    startTurn(input: StartTurnInput): Promise<void>;
    /** 请求引擎中断这场对话当前在跑的一轮。 */
    interruptTurn(chatId: string, sessionId: string | null): void;
    /** 停止等待超时后放弃当前轮次：清掉驱动侧活跃轮登记并把该会话标成需隔离重开，防止旧轮输出串入下一轮。 */
    abandonTurn(chatId: string, sessionId: string | null): void;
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
