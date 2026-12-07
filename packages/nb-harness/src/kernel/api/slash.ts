/**
 * 斜杠命令：Agent 输入框里以 `/名字` 打出、在会话所在的进程里执行的一段代码（docs/specs/harness/extensions.md 输出 35–39、
 * docs/specs/harness/runtime.md 输出 135–140）。两个来源：插件扩展的 `slashCommands` 与宿主经 `SessionEnv.slashCommands` 给的。
 *
 * 处理函数在单写者队列之外执行：它调的会话指令各自排队受理，`emit`、`set` 先收集，处理函数交回之后才作为一个写入批写下。
 */

import type {DeepReadonly, JsonValue} from "./basics.js";
import type {slashCommandErrors} from "./codes.js";
import type {DepList, ReadResult} from "./contract.js";
import type {CoreHistory} from "./conversation.js";
import type {Resources, Writes} from "./ctx.js";
import type {EventsDecl} from "./events.js";
import type {CommandResult, ToolSessionContext} from "./host.js";
import type {ModelInfo, Spend} from "./model.js";
import type {StateDecl, StateValues} from "./state.js";
import type {ToolInfo} from "./tool.js";

/** 文字值：字面文字、按语言给的几份，或消息目录里的键（与 nb-ui 的 `Text` 同形；内核只原样交给快照）。 */
export type SlashText = string | Readonly<Record<string, string>> | {readonly kind: "text"; readonly ns?: string; readonly key: string; readonly params?: Readonly<Record<string, string | number>>};

/** 哪种会话里有这条命令：`unowned` 会话头没有 `owner`（缺省），`owned` 有，`all` 都有。 */
export type SlashSessions = "unowned" | "owned" | "all";

/** 命令收口之后，处理函数再调会话指令得到的结果。 */
export interface SlashClosed {
    readonly ok: false;
    readonly code: "slash-command-closed";
}
type Settled<K extends "compact" | "reload" | "clear" | "fork" | "setTitle" | "changeSettings"> = Promise<CommandResult<K> | SlashClosed>;

/**
 * 命令能发的会话指令：以用户身份发出，`commandId` 由内核按“命令的 `commandId`、方法、参数、同方法同参数的第几次”派生，
 * 重发同一条命令时同一个调用得到同一个 id（session.md 输出 17 交回第一次的结果）。
 */
export interface SlashSessionCommands {
    compact(args?: {readonly requirement?: string}): Settled<"compact">;
    reload(): Settled<"reload">;
    clear(): Settled<"clear">;
    fork(args?: {readonly leaf?: string | null}): Settled<"fork">;
    setTitle(title: string): Settled<"setTitle">;
}

/** 两种命令共有的上下文。 */
export interface SlashCtxBase extends SlashSessionCommands {
    readonly name: string;
    readonly commandId: string;
    /** 收口时触发：时限到、会话关闭、句柄坏，或（扩展命令）所属扩展失效。 */
    readonly signal: AbortSignal;
    readonly session: ToolSessionContext;
    /** 任一组设置此刻的值（缺省值合并改过的）；`core` 是核心设置组。会话里没有这一组时为 undefined。 */
    settingsOf(group: string): DeepReadonly<Record<string, JsonValue>> | undefined;
}

/** 扩展命令的上下文（extensions.md 输出 38）。 */
export interface SlashCtx<S extends StateDecl, E extends EventsDecl, St, Deps extends DepList> extends SlashCtxBase, Writes<S, E> {
    /** 每次读都是当前叶子上的值。 */
    readonly state: StateValues<S>;
    readonly settings: DeepReadonly<St>;
    read<D extends Deps[number] | CoreHistory>(dependency: D): ReadResult<D>;
    /** 会话此刻解析到的模型；解析不到时为 null。 */
    readonly model: ModelInfo | null;
    readonly tools: readonly ToolInfo[];
    readonly resources: Resources;
    readonly spend: Spend;
    /** 只改自己这组设置。 */
    changeSettings(values: Readonly<Record<string, JsonValue>>): Settled<"changeSettings">;
}

/** 宿主命令的上下文：没有状态、读依赖与写入，`changeSettings` 可以改任何一组。 */
export interface HostSlashCtx extends SlashCtxBase {
    changeSettings(patch: Readonly<Record<string, Readonly<Record<string, JsonValue>>>>): Settled<"changeSettings">;
}

/** 扩展命令交回什么：没有值、一个 JSON 值，或拒绝（`text` 给用户看）。 */
export type SlashReturn = void | {readonly value?: JsonValue} | {readonly reject: {readonly code: string; readonly text?: SlashText}};
/** 宿主命令交回什么：拒绝时多半是转交内核指令的拒绝（`code` 是内核的码，`detail` 是内核的详情）。 */
export type HostSlashReturn = void | {readonly value?: JsonValue} | {readonly reject: {readonly code: string; readonly detail?: JsonValue}};

export interface SlashCommandFields<Ctx, R> {
    /** 合 `^[a-z][a-z0-9-]{0,31}$`。 */
    readonly name: string;
    readonly sessions?: SlashSessions;
    /** 缺省 30 秒，超过 60 秒按 60 秒算。 */
    readonly timeoutMs?: number;
    /** `args` 是命令名之后去掉首尾空白的原文。 */
    run(args: string, ctx: Ctx): R | Promise<R>;
}

/** 扩展声明的一条命令。 */
export interface SlashCommand<Ctx = SlashCtx<any, any, any, any>> extends SlashCommandFields<Ctx, SlashReturn> {
    readonly description: SlashText;
    readonly argsHint?: SlashText;
}

/** 宿主给的一条命令；说明文字由宿主自己的界面给，内核不需要。 */
export interface HostSlashCommand extends SlashCommandFields<HostSlashCtx, HostSlashReturn> {
    /** 写了的只在这个扩展此刻生效时在命令表里。 */
    readonly requires?: string;
}

/** `SessionEnv.slashCommands`：宿主的命令与保留的名字（宿主命令与只在浏览器里执行的命令的名字）。 */
export interface HostSlashCommands {
    readonly reservedNames: readonly string[];
    readonly host: readonly HostSlashCommand[];
}

/** 快照里的一条命令（runtime.md 输出 140）。宿主命令的 `extension`、`plugin` 为 null、没有文字。 */
export interface SlashCommandInfo {
    readonly name: string;
    readonly extension: string | null;
    readonly plugin: string | null;
    readonly description?: SlashText;
    readonly argsHint?: SlashText;
}

/** `runSlashCommand` 的成功值：`written` 是收集的写入的去向（runtime.md 输出 137）。 */
export interface SlashCommandValue {
    readonly value: JsonValue | null;
    readonly written: "now" | "later" | "none";
}

export interface SlashCommandErrorDetails {
    running: {runId: string};
    /** 扩展命令：`{code, text?}`；宿主命令：`{code, detail?}`。 */
    "slash-command-rejected": JsonValue;
}
/** 重发交回记下的失败时 `replayed` 为 true。 */
export type SlashCommandFailure<C extends string> = C extends unknown ? {ok: false; code: C; replayed?: true} & (C extends keyof SlashCommandErrorDetails ? {detail: SlashCommandErrorDetails[C]} : {detail?: undefined}) : never;
export type SlashCommandResult =
    | {ok: true; value: SlashCommandValue; /** 交回时日志最新的 seq。 */ seq: number; replayed: boolean}
    | SlashCommandFailure<SlashCommandErrorCode>;
export type SlashCommandErrorCode = (typeof slashCommandErrors)[number];
