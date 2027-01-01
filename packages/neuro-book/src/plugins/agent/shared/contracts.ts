/**
 * `nbook.agent` 交给同进程服务端插件的服务（docs/specs/agent/sessions.md“输入与前置条件”）。远程合同在第 4 片加。
 */

import type {ContributionPointDefinition} from "@notnotype/nb-runtime/plugins";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

import type {CreateSessionOptions, Issuer, JsonValue, ModelPort, RunResult, SessionApi, SessionHeader, SessionIndexEntry, SessionOwner, StorageResult, UserInput} from "@notnotype/nb-harness/kernel/contracts";
import type {SessionHold} from "@notnotype/nb-harness/kit/sessions";

import type {Text} from "@notnotype/nb-ui/text";
import type {Component} from "vue";

import type {
    ExternalQuotaBrowserState,
    ExternalQuotaGroupSummary,
    ExternalQuotaProviderSummary,
    ExternalQuotaWindowSummary,
    StatusBarExternalQuota,
} from "nbook/plugins/workbench/shared/contracts";

import type {AgentProfileDeclaration, AgentToolDeclaration} from "./points";

/** 别的内置插件贡献 Profile 用（跨插件的运行时导入只能指向合同，contributions.md 输出 7）：声明的助手与贡献点 id。 */
export {agentProfile, PROFILES_POINT} from "./points";
/** 外部调用的总开关在里面：`nbook.mcp-server` 的设置页按它收起接法。 */
export {agentSettings} from "./settings";
/** 模式扩展的 id：别的插件的 Profile 在声明里按它引用（contributions.md 输出 26）。 */
export {AGENT_MODES_EXTENSION} from "./permissions";
export type {AgentProfileImplementation} from "./points";
/**
 * 规则文件扩展的 id：除了主创内嵌的那份，`nbook.agent` 也把它作为按需扩展交出，别的插件的 Profile 在声明里按这个 id 引用
 * （builtin-profiles.md 输出 20）。
 */
export const RULES_EXTENSION = "nbook.agent.rules";

/** 别的内置插件贡献工具（`agent.tools`）用的助手与类型（docs/specs/agent/contributions.md）；第三方插件经 SDK 的 `/agent` 取同一份。 */
export {agentTool, evalObject, TOOLS_POINT} from "./points";
export type {AgentToolImplementation} from "./points";
/** 别的内置插件贡献扩展（`agent.extensions`）用的助手与实现类型（contributions.md 输出 1、2）：助手同时交回要写进入口的激活事件。 */
export {agentExtension, EXTENSIONS_POINT} from "./points";
export type {AgentExtensionImplementation} from "./points";
/** 别的内置插件在扩展里交回斜杠命令界面效果用（conversation.md 输出 69）。 */
export {isSlashEffect, slashNotice, slashOpenSession, slashSubmit} from "./slash-effect";
export type {SlashEffect, SlashNoticeText} from "./slash-effect";
export type {AgentToolServices} from "./resources";
/** 归属插件登记单数地址与自有根（resources.md 输出 22）：声明写在插件描述的顶层，点与声明类型只从这里取。 */
export {OWNER_ROOTS_POINT, ownerRootsPoint} from "./owner-roots";
export type {AgentOwnerRootDeclaration} from "./owner-roots";

/**
 * 别的内置插件的浏览器入口直接用的会话远程服务与 Profile 设置页的分区 id（“Bot”页取 Profile 名字、跳到 Profile 页）。
 * `TASK_ID` 定义在 remote.ts：它是 `startTask` 的线上格式，放在这里会让 remote.ts 与本文件互相在运行时导入。
 */
export {agentSessionsContract, TASK_ID} from "./remote";
export {ANTIGRAVITY_SECTION, CODEX_SECTION, EXTERNAL_SECTION, EXTERNAL_USAGE_SECTION, PROFILES_SECTION} from "./settings";

export type ProfileStatus = "ok" | "unavailable" | "error";

/** Profile 目录的一项（contributions.md 输出 7）。 */
/** 主创：用户新建会话时默认用的 Profile（docs/specs/agent/builtin-profiles.md）。 */
export const MAIN_PROFILE = "nbook.agent.main";
/** 给前台会话生成标题和说明的 Profile；不给人选。 */
export const SESSION_TITLE_PROFILE = "nbook.agent.session-title";
/** 临时帮手：别的 Agent 派出来做一件事的子代理（builtin-profiles.md 输出 14）。 */
export const ADHOC_PROFILE = "nbook.agent.adhoc";
/** 外部会话的 Profile：外部 Agent 经命令行调 NeuroBook 工具时用的会话，没有模型循环也没有工具（backend/external/sessions.ts）。 */
export const EXTERNAL_PROFILE = "nbook.agent.external";

/**
 * 主创的工具要求（builtin-profiles.md 输出 1、15）。别的插件的岗位 Profile 要与主创同一套工具时照它声明（bots.md 输出 3）：声明在入口
 * 定义里、激活之前就要有，所以是合同里的数据。都可选的那些用户能用工具绑定换掉或去掉；`edit` 用 replace：中文一段就是一行，hashline
 * 要整段重写，输出 token 约是 replace 的三倍（w00032 t18 的实验）。
 */
export const MAIN_PROFILE_TOOLS: NonNullable<AgentProfileDeclaration["tools"]> = {
    required: ["nbook.agent.read", "nbook.agent.write", "nbook.agent.grep", "nbook.agent.glob", "nbook.agent.switch-mode"],
    optional: ["nbook.agent.edit-replace", "nbook.agent.shell", "nbook.agent.eval", "nbook.agent.ask-form", "nbook.agent.spawn", "nbook.agent.send", "nbook.agent.answer", "nbook.agent.wait", "nbook.agent.kill", "nbook.agent.jobs", "nbook.feedback.feedback_draft", "nbook.projects.create", "nbook.projects.add", "nbook.projects.fix", "nbook.radar.collect", "nbook.radar.collect_chapters", "nbook.radar.export_stylelab", "nbook.workflow.run", "nbook.workflow.stop"],
};

/**
 * 内置写入工具的贡献 id：`write` 与两种 `edit`。只有它们的结果 `details.files` 是这一次逐文件的写入结果；别的插件要认“这次写成了哪些
 * 文件”时按这组 id 认工具，不按 `details` 的形状（任何工具都能交出同形的 `details`）。压缩认的 id（`backend/builtin/ids.ts`）取这一份；
 * 贡献（`backend/builtin/index.ts`）写的是同样的字面量，改 id 时一起改。
 */
export const BUILTIN_WRITE_TOOLS = {write: "nbook.agent.write", edits: ["nbook.agent.edit", "nbook.agent.edit-replace"]} as const;

/** 不可用或有错误的原因（contributions.md 输出 15）：界面按码翻译，不带本机的绝对路径。 */
export type ProfileProblem =
    | {readonly code: "tools-missing"; readonly tools: readonly string[]}
    | {readonly code: "key-taken"}
    /** 引用的扩展没有插件声明（按清单算，不激活提供方）。 */
    | {readonly code: "extensions-missing"; readonly extensions: readonly string[]}
    /** `module` 是导入了的包；运行时才算出模块名的没有。 */
    | {readonly code: "module-not-shared"; readonly module?: string}
    /** `expectedId`：导出了 Profile，但 id 不是这个文件该有的。 */
    | {readonly code: "invalid-export"; readonly expectedId?: string}
    /** `file` 相对 `user/profiles/`。 */
    | {readonly code: "build-failed" | "load-failed"; readonly file: string; readonly line?: number; readonly message: string};

export interface ProfileEntry {
    readonly key: string;
    readonly name: string;
    readonly description: string;
    /** 贡献它的插件 id，或 `user`。 */
    readonly source: string;
    readonly status: ProfileStatus;
    /** 不可用或有错误时的原因。 */
    readonly problem?: ProfileProblem;
    /** 不给人选（contributions.md 输出 7）。 */
    readonly hidden?: true;
    /** 图标 class：会话面板每行与对话顶栏用。 */
    readonly icon?: string;
    /** 工具要求（contributions.md 输出 14）。用户级的来自上一次成功的包，从未成功时没有。 */
    readonly tools?: AgentProfileDeclaration["tools"];
    readonly defaultTools?: false;
    /** 按 id 引用的扩展（contributions.md 输出 14）：插件 Profile 来自声明，用户级来自上一次成功的包。 */
    readonly referencedExtensions?: readonly string[];
    /** 声明的缺省角色；用户级没有。 */
    readonly role?: string;
    readonly modelNeeds?: AgentProfileDeclaration["modelNeeds"];
    /** 声明的可派子代理（contributions.md 输出 19）；用户级的没有声明，白名单只来自 Profile 设置。 */
    readonly agents?: AgentProfileDeclaration["agents"];
    readonly skills?: AgentProfileDeclaration["skills"];
    /** 声明的表情包白名单（contributions.md 输出 23）；用户级的没有声明，白名单只来自 Profile 设置。 */
    readonly stickers?: AgentProfileDeclaration["stickers"];
    /** 开场指令（contributions.md 输出 21）；用户级的没有声明，所以没有。 */
    readonly starters?: AgentProfileDeclaration["starters"];
    /** 界面上按语言写的名字、说明与开场指令；界面经 `shownProfile` 取，不直接读。 */
    readonly display?: AgentProfileDeclaration["display"];
}

/** 界面里用的那一份：名字、说明与开场指令换成此刻语言的写法。`resolve` 是翻译端口的 `t`。 */
export function shownProfile(entry: ProfileEntry, resolve: (text: Text) => string): ProfileEntry {
    const {display} = entry;
    if (display === undefined) return entry;
    return {
        ...entry,
        name: resolve(display.name),
        description: resolve(display.description),
        ...(entry.starters === undefined ? {} : {starters: entry.starters.map((starter, index) => {
            const shown = display.starters?.[index];
            return shown === undefined ? starter : {...starter, text: resolve(shown)};
        })}),
    };
}

/** 工具目录的一项（contributions.md 输出 17）。 */
export interface ToolCatalogEntry {
    readonly id: string;
    /** 写给模型的说明：可能很长、不是界面语言。 */
    readonly description: string;
    /** 给人看的一句话说明，按界面语言解析；没有时取 `description` 的第一行。 */
    readonly summary?: Text;
    /** 换算后交给模型的名字：相同的只有先出现的进工具集。 */
    readonly providerName: string;
    readonly effect: AgentToolDeclaration["effect"];
    /** 贡献它的插件 id。 */
    readonly plugin: string;
    /** 装到所有 Profile 的工具集里（输出 4）。 */
    readonly defaultForAll?: true;
    /** 全局对象的方法（输出 24、25）：对象名、方法名与对象在界面上的说明；Profile 页把同一对象的方法合成一行（profile-settings.md 输出 28）。 */
    readonly object?: {readonly name: string; readonly method: string; readonly description: Text; readonly owner?: string};
}

export type CreateUserProfileResult = {readonly ok: true; readonly key: string; readonly address: string} | {readonly ok: false; readonly code: "invalid-name" | "exists"};
export type DeleteUserProfileResult = {readonly ok: true} | {readonly ok: false; readonly code: "not-found"};

/** 设置页管 Profile 用的（profile-settings.md）：只给同插件的远程实现，不进 `agentKey`。 */
export interface ProfileAdmin {
    toolCatalog(): readonly ToolCatalogEntry[];
    /** `title` 是给人看的名字，文件名由它生成；骨架里的文字由调用方按界面语言给；交回时目录里已经有它。 */
    createUser(title: string, texts: {readonly description: string; readonly system: string}): Promise<CreateUserProfileResult>;
    deleteUser(key: string): Promise<DeleteUserProfileResult>;
    /** 目录变了（contributions.md 输出 16）；交回取消订阅。 */
    onCatalogChanged(listener: () => void): () => void;
}

export type CreateResult = {readonly ok: true; readonly value: SessionApi} | {readonly ok: false; readonly code: string; readonly detail?: unknown};

/**
 * 插件经 `agentKey` 建会话的选项（sessions.md 输出 23）：`owner` 只给 `id`，`plugin` 由门面按调用方盖章，所以一个插件建不出归属别的
 * 插件的会话。
 */
export type AgentCreateOptions = Omit<CreateSessionOptions, "owner"> & {readonly owner?: {readonly id: string}};

/** `hold` 的结果（sessions.md 输出 24）：失败时是打开会话的码，或服务正在停止的 `unavailable`。 */
export type HoldResult = {readonly ok: true; readonly value: SessionHold} | {readonly ok: false; readonly code: string; readonly detail?: unknown};

/** 发起一次任务（sessions.md 输出 10、11）。`taskId` 是调用方生成的 UUID：重发同一个得到同一个结果。 */
export interface StartTaskOptions {
    readonly taskId: string;
    readonly profile: string;
    readonly initial?: JsonValue;
    readonly input: UserInput;
    readonly project?: string;
    readonly background?: boolean;
}

export type StartTaskResult = {readonly ok: true; readonly sessionId: string; readonly runId: string} | {readonly ok: false; readonly code: string; readonly detail?: unknown};

/** 任务的会话 id：内核自己生成的会话 id 不带这个前缀，普通会话不会撞上。 */
export const taskSessionId = (taskId: string): string => `task-${taskId.toLowerCase()}`;

/**
 * 插件经 `agentKey` 取视图时的身份（sessions.md 输出 21）：缺省是调用方插件的宿主身份（`source.plugin` 由门面按调用方填），
 * `source` 给出给人与模型看的来源；`asUser` 时代替用户发话（开发者 2026-11-18 允许）。冒充不了别的插件或会话。
 */
export interface SessionViewOptions {
    readonly asUser?: boolean;
    readonly source?: {readonly label: string; readonly ref?: string; readonly at?: number};
}

/** 归属调用方插件的会话树里，在跑、等用户或留着话的一条（sessions.md 输出 37）。 */
export interface OwnedActivity {
    readonly id: string;
    readonly state: "running" | "waiting" | "held";
    /** 根会话：归属在它的会话头上。 */
    readonly root: string;
    readonly owner: SessionOwner;
}

/** 归属调用方插件的一个会话实际打开了一次。 */
export interface OwnedSessionOpened {
    readonly sessionId: string;
    readonly openMs: number;
    /** 打开时日志里的事件数。 */
    readonly events: number;
    /** 那时还没取走的、调用方自己发的提醒：同 `key` 再发会顶掉它，要接着说的先并上它的文字。 */
    readonly notices: readonly {readonly key?: string; readonly text: string}[];
    /** 打开后用着的 Profile；换过之后与会话头里的不同。 */
    readonly profile: string;
}

/** 让自己的会话退役（sessions.md 输出 38）：失败时是 `not-owner`、读会话头或打开会话的码。 */
export type RetireSessionResult = {readonly ok: true} | {readonly ok: false; readonly code: string; readonly detail?: unknown};

/** 停下一个会话名下在跑的工作：`stopped` 是停下的、`left` 是停不下的后台任务与子会话的 id。 */
export type StopDescendantsResult = {readonly ok: true; readonly stopped: readonly string[]; readonly left: readonly string[]} | {readonly ok: false; readonly code: string; readonly detail?: unknown};

/** 换自己会话的 Profile（sessions.md 输出 40）：失败时是 `not-owner`、读会话头或打开会话的码，或内核 `changeProfile` 的码（在跑时 `running`）。 */
export type ChangeOwnedProfileResult = {readonly ok: true; readonly changed: boolean} | {readonly ok: false; readonly code: string; readonly detail?: unknown};

export type OwnedEntryResult = StorageResult<SessionIndexEntry> | {readonly ok: false; readonly code: "not-owner"; readonly detail?: undefined};

/**
 * 归属插件读自己的会话、让它退役（sessions.md 输出 36–38）：只说会话头 `owner.plugin` 是调用方的会话，活动另含它们的后代。三个监听都交回退订
 * 函数，调用方停止（门面作废）时一并取消；监听者抛错只写诊断。
 */
export interface OwnedSessionsAccess {
    /** 一个会话的索引条目，不打开会话。不归调用方的得 `not-owner`。 */
    entry(sessionId: string): Promise<OwnedEntryResult>;
    /** 索引写过之后调，带上一次以来写过的会话 id；调用时 `entry` 已读得到新的。两次之间至少隔 1 秒，中间的合并。 */
    onSessionsChanged(listener: (sessionIds: readonly string[]) => void): () => void;
    /** 此刻的活动，后台会话也算。只看打开着的会话。 */
    activity(): readonly OwnedActivity[];
    /** `activity()` 的内容变了才调。 */
    onActivityChanged(listener: (items: readonly OwnedActivity[]) => void): () => void;
    /** 每次实际打开之后调；复用已打开的、新建的不算。回调里同步发给这个会话的指令，排在引起这次打开的那条之前。 */
    onSessionOpened(listener: (opened: OwnedSessionOpened) => void): () => void;
    /** 自己的会话此刻是不是打开着，不为此打开它；别的会话恒为 false。 */
    isOpen(sessionId: string): boolean;
    /** 以用户的身份让自己的会话退役：交回时它没有在跑的运行，之后不再运行。重复调用照样成功。不能撤销。 */
    retire(sessionId: string): Promise<RetireSessionResult>;
    /** 以用户的身份停下它名下在跑的子代理与后台任务，不让子会话退役。先 `retire` 它，它们的回执才不会再叫醒它。 */
    stopDescendants(sessionId: string): Promise<StopDescendantsResult>;
    /**
     * 以用户的身份换自己会话的 Profile；没打开的先打开。与现在用的是同一个装配时 `changed` 为假、装配不动。远程与视图上的
     * `changeProfile` 仍得 `owned-session`。在 `onSessionOpened` 的回调里同步调时，排在引起这次打开的那条指令之前。
     */
    changeProfile(sessionId: string, profile: string): Promise<ChangeOwnedProfileResult>;
}

/** 一次工具调用没有成功时的最小摘要（不含参数、输出、路径与正文），供诊断/问题报告采集近期失败记录。 */
export interface ToolFailureNotice {
    readonly sessionId: string;
    readonly tool: string;
    readonly status: "error" | "denied" | "blocked" | "unknown";
    readonly code?: string;
    readonly at: number;
}

/**
 * 归属插件为外部引擎的对话提供的上下文：外部引擎不经内核装扩展，人设与常驻记忆要由归属插件写成一段文字交进系统说明
 * （docs/specs/agent/external-sessions.md“Bot 的外部对话”）。
 */
export interface OwnerContextProvider {
    has(ownerId: string): Promise<boolean>;
    /** 此刻的人设与常驻记忆；归属不在了为 null。 */
    instructions(ownerId: string): Promise<string | null>;
    /**
     * 会话 `sessionId` 是归属 `ownerId` 的外部对话：归属插件据此放行它写自己的目录。`nbook.agent` 在每次工具调用之前调，
     * 归属取自这场对话自己的记录，不取外部引擎传来的任何东西。
     */
    attach(ownerId: string, sessionId: string): void;
    /** 外部对话的工具调用做完了，`details` 是工具的结构化值；交回要接在工具结果后面的提示，没有为 null。 */
    wrote(ownerId: string, sessionId: string, details: unknown): Promise<string | null>;
}

/** 别的插件经 `agentKey` 拿到的门面：按调用方生成，视图的发出者见 `SessionViewOptions`。 */
export interface AgentService extends OwnedSessionsAccess {
    /** 建会话；交回的是视图（sessions.md 输出 6）。`owner` 见 `AgentCreateOptions`。 */
    create(options: AgentCreateOptions, view?: SessionViewOptions): Promise<CreateResult>;
    /** 某个会话的视图：本身不持引用，每次调用时打开。 */
    session(id: string, view?: SessionViewOptions): SessionApi;
    /** 打开会话并持有一份引用，持有期间不空闲关闭（sessions.md 输出 24）。调用方停止时它的持有一并放掉。 */
    hold(sessionId: string): Promise<HoldResult>;
    /** 只读会话头，不打开会话（sessions.md 输出 28）。 */
    header(sessionId: string): Promise<StorageResult<SessionHeader>>;
    /** 缺省不列归档的与后台的（sessions.md 输出 1），不列有归属的会话与它们的后代（输出 25）。 */
    list(filter?: {readonly project?: string; readonly archived?: boolean; readonly background?: boolean}): Promise<StorageResult<readonly SessionIndexEntry[]>>;
    profiles(): readonly ProfileEntry[];
    /** 工具目录（contributions.md 输出 17）：别的插件按工具名认出它是哪个插件的工具（例如 `nbook.feedback` 的问题报告）。 */
    toolCatalog(): readonly ToolCatalogEntry[];
    /**
     * 监听所有已打开会话里的工具失败结果（`toolResult`、`nestedToolResult` 且 `status !== "ok"`）。
     * 只交出 `{sessionId, tool, status, code, at}`，不暴露参数、输出、文件路径与正文；门面作废时自动退订。
     */
    onToolFailed?(listener: (event: ToolFailureNotice) => void): () => void;
    /**
     * Profile 目录每变一次调 `listener()`，时刻同远程事件 `profileCatalogChanged`；调用时 `profiles()` 已是新目录（sessions.md
     * 输出 33）。交回退订函数；调用方停止（门面作废）时一并取消。监听者抛错只写诊断，不影响别的监听者。
     */
    onProfilesChanged(listener: () => void): () => void;
    /** 登记调用方名下会话的外部上下文，每个插件一份，后登记的顶掉先前的；交回撤回函数，调用方停止时一并撤回。 */
    provideOwnerContext(provider: OwnerContextProvider): () => void;
    /** 打开着、正在运行的会话。 */
    running(): readonly string[];
    /**
     * 发起任务：建会话（已有就核对参数）、受理输入并开始运行，不等运行结束；`result` 在运行结束时完成，期间持有会话。
     * 参数与已有的任务不一致时 `task-conflict`。
     */
    startTask(options: StartTaskOptions, view?: SessionViewOptions): Promise<StartTaskResult & {readonly result?: Promise<RunResult>}>;
}

/** `nbook.agent` 自己用的服务：视图按给定的发出者（缺省用户），只在插件内部与远程实现里用，不进 `agentKey`。 */
export interface AgentRuntimeService {
    create(options: CreateSessionOptions, issuer?: Issuer): Promise<CreateResult>;
    session(id: string, issuer?: Issuer): SessionApi;
    hold: AgentService["hold"];
    header: AgentService["header"];
    list: AgentService["list"];
    profiles: AgentService["profiles"];
    toolCatalog: AgentService["toolCatalog"];
    onToolFailed(listener: (event: ToolFailureNotice) => void): () => void;
    onProfilesChanged: AgentService["onProfilesChanged"];
    running: AgentService["running"];
    provideOwnerContext(plugin: string, provider: OwnerContextProvider): () => void;
    ownerContext(plugin: string): OwnerContextProvider | null;
    /** 一个归属插件看得到的那一份；门面按调用方取。 */
    owned(plugin: string): OwnedSessionsAccess;
    startTask(options: StartTaskOptions, issuer?: Issuer): Promise<StartTaskResult & {readonly result?: Promise<RunResult>}>;
}

export const agentKey: ServiceKey<AgentService> = defineServiceKey<AgentService>("nbook.agent/agent");

export interface ExternalProject {
    readonly id: string;
    readonly name: string;
    readonly path: string;
}

/** 一个开放给外部的工具；`parameters` 是校验用的那一份（没有作品时带书的工具的 `project` 必填）。 */
export interface ExternalToolItem {
    readonly id: string;
    readonly name: string;
    readonly plugin: string;
    readonly description: string;
    readonly parameters: Readonly<Record<string, unknown>>;
    readonly returns?: Readonly<Record<string, unknown>>;
    readonly effect: "read" | "write" | "exec" | "varies";
    readonly group?: string;
    readonly book: boolean;
}

/** 外部 Agent 开工要知道的：作品、规则文件与两份指引（docs/specs/agent/external.md 输出 14）。 */
export interface ExternalGuide {
    readonly project: ExternalProject | null;
    readonly rules: ReadonlyArray<{readonly address: string; readonly path: string | null; readonly exists: boolean; readonly text?: string}>;
    readonly guide: {readonly work: string; readonly writing: string};
}

/** 一次外部调用的结果。`status` 为 `error` 时 `code` 是工具、审批或调用合同的失败码。 */
export interface ExternalCallResult {
    readonly status: "ok" | "error";
    readonly code?: string;
    readonly text: string;
    readonly truncated?: true;
    /** 结果太长时全文的地址（`sessions://…`）。 */
    readonly artifact?: string;
    readonly images?: ReadonlyArray<{readonly data: string; readonly mime: string}>;
    /** 工具的结构化值，与远程合同交给命令行的是同一份；结果超长时已并进产物、这里没有。 */
    readonly details?: unknown;
}

/** 一次调用来自哪场外部对话；`item` 是 Codex 的条目 id，请求没带时为 null。 */
export interface ExternalCallChat {
    readonly id: string;
    readonly item: string | null;
}

/**
 * 外部 Agent 的调用（docs/specs/agent/external.md），给同进程的入口用（MCP 服务端）：与远程合同 `nbook.agent/external` 同一份实现、
 * 同一套会话、审批与并发规则；多出来的是远程合同带不了的图片与“在等用户批准”的回告。
 *
 * 入口只负责说清是哪个客户端、哪本作品，不碰会话；NeuroBook 自己启动的外部对话带着凭据来，入口用 `chat` 认出是哪一场。
 */
export interface ExternalAgentService {
    /** 按 id、短名或目录找已登记的作品。 */
    project(reference: string): Promise<ExternalProject | null>;
    /** 能调的工具；`project` 是作品 id，没有作品时为 null。 */
    tools(project: string | null): Promise<readonly ExternalToolItem[]>;
    guide(project: ExternalProject | null, signal: AbortSignal): Promise<ExternalGuide>;
    /** 凭据属于哪场外部对话（external-sessions.md 输出 10）；认不出或已作废为 null。`project` 是它绑定的作品 id，`client` 是审批卡上显示的引擎名。 */
    chat(credential: string): {readonly id: string; readonly project: string | null; readonly client?: string} | null;
    /** 在（客户端名、作品）的外部会话里调一次工具，会话没有就建；带 `chat` 时用那场对话自己的外部会话。每次都是新的调用，没有重发。`onWaiting`：开始等用户批准。 */
    call(input: {readonly client: string; readonly project: string | null; readonly tool: string; readonly args: Readonly<Record<string, unknown>>; readonly chat?: ExternalCallChat}, options: {readonly signal: AbortSignal; readonly onWaiting?: () => void}): Promise<ExternalCallResult>;
}

export const externalAgentKey: ServiceKey<ExternalAgentService> = defineServiceKey<ExternalAgentService>("nbook.agent/external-agent");

/**
 * 让不经会话的模型请求也进“模型请求”页（agent/request-trace.md 输出 32）：调用方把自己的模型端口交来包一层，每次调用在说明里写
 * `task`（哪件事、哪一步）与 `request`（第几次）。没有写 `task` 的调用照常发、不记。开关、遮盖、保留天数与会话的请求同一套；记录写不
 * 进去不影响请求。
 */
export interface RequestTraceService {
    trace(port: ModelPort): ModelPort;
}

/** 打开“模型请求”页的命令；参数 `task` 只看那一件事（那一次工作流运行）发的。没装 Agent 时没有这条命令。 */
export const OPEN_REQUESTS_COMMAND = "nbook.agent.open-requests";

export const requestTraceKey: ServiceKey<RequestTraceService> = defineServiceKey<RequestTraceService>("nbook.agent/request-trace");

/**
 * 有归属的会话的归属插件（agent/conversation.md 输出 53）：贡献点 `agent.sessionOwners`，只收浏览器入口的贡献，贡献 id 以贡献方插件 id
 * 开头，每个插件至多一条（第二条 `nbook.agent` 不接、记诊断）。声明是空对象，实现是 `SessionOwnerProvider`：消息视图的 bot 一页列它的
 * 联系人，打开有归属的会话时顶栏写它给的身份。会话头的 `owner.plugin` 由 `nbook.agent` 按贡献句柄对上，联系人不自带插件 id，第三方插件
 * 冒不了别人的联系人。
 */
export const SESSION_OWNERS_POINT = "agent.sessionOwners";

/** 一个联系人（bot）。 */
export interface OwnerContact {
    /** 会话头 `owner.id`。 */
    readonly id: string;
    readonly name: string;
    readonly avatar?: string;
    /** 未读数；还没数完为 null。 */
    readonly unread: number | null;
    /** “看到”的位置（主对话日志的 seq）；未读还没数完时为 null。聊天区据此定这次的未读线（agent/conversation.md 输出 55）。 */
    readonly seenSeq: number | null;
    /** 最后一条消息的摘要与时间；没有为 null。 */
    readonly last: {readonly text: string; readonly at: number} | null;
    /** 主对话的会话 id；还没建为 null。 */
    readonly sessionId: string | null;
    /**
     * 联系人现在不能用时是原因文字（归属插件按当前语言写好），能用时为 null。不能用时聊天区不画它的会话、盖这段原因与“重试”，
     * 变回 null 时自己再打开一次（agent/conversation.md 输出 53）。
     */
    readonly unavailable: string | null;
    /**
     * 置顶值：越大越晚置顶，只用来比先后；没置顶为 null（agent/conversation.md 输出 53，bot 的见 bots/bots.md 输出 24）。不支持置顶的
     * 提供者可以不给（手写清单也能交实现，t30 设计审查第 10 条）：消息视图的接收边界（`gatedProvider`）把缺的归一成 null。
     */
    readonly pinnedAt?: number | null;
    /**
     * 几场聊天的合计（bots/chats.md 输出 8）：`unreadOthers` 是主对话以外各场的未读，`waiting`、`running` 是全部聊天与它们派出去的活里等用户
     * 的、在跑的。副聊天的动静据此冒到头像上。可选：只有一场聊天的提供者不给。
     */
    readonly chats?: {readonly unreadOthers: number; readonly waiting: number; readonly running: number};
}

/** 联系人列表读到没有。 */
export type OwnerContactsState = {readonly kind: "loading"} | {readonly kind: "ready"} | {readonly kind: "failed"; readonly code: string};

/**
 * 归属插件给一个联系人的会话挂的提醒（docs/specs/agent/conversation.md 输出 74）：宿主画在对话状态栏的提醒块里。`action` 的种类由宿主
 * 认，目前只有 `reload`（等价 `/reload`，重取人设与记忆）；归属插件不执行它，也不知道点没点。
 */
export interface OwnerReminder {
    /** 在这个联系人的提醒里唯一；提醒消失再出现算新的一次。 */
    readonly id: string;
    /** 短句，状态栏窄时要放得下。 */
    readonly text: string;
    readonly action?: {readonly kind: "reload"; readonly label: string};
}

/** 一个联系人的一场聊天：几个会话的 `owner` 可以相同，说到具体一场时带会话 id（agent/conversation.md 输出 53）。 */
export interface OwnedChat {
    readonly ownerId: string;
    readonly sessionId: string;
}

/** 联系人名下的一场聊天，列在名单里它的下面（bots/delegates.md“名单的三层”）。 */
export interface OwnerChat {
    /** 归属插件给的聊天 id（`remove` 用）；和会话 id 分开。 */
    readonly id: string;
    readonly sessionId: string;
    /** 主对话：排在第一个，不能改名、不能删除。 */
    readonly main: boolean;
    /** 没起名为 null，名单写缺省的名字。 */
    readonly title: string | null;
    /** 还没数完为 null。 */
    readonly unread: number | null;
    /** 最后一条消息的时间，没有消息时是新开的时间；都没有为 null。 */
    readonly at: number | null;
    /** 含它派出去的子会话。 */
    readonly activity: "idle" | "running" | "waiting";
    /** 这一场不能用时的原因文字（按当前语言写好）；能用为 null。 */
    readonly unavailable: string | null;
}

/** 联系人名下的几场聊天：看、新开、删除（改名直接改会话的标题）。`of` 是响应式的：在 Vue 的计算里读，变了跟着重画。 */
export interface OwnerChats {
    /** 开始跟着这个联系人的聊天，交回停止的函数；没有跟着的联系人 `of` 交回 `loading`。 */
    follow(ownerId: string): () => void;
    /** 读失败之后 `items` 留着上一次读到的。 */
    of(ownerId: string): {readonly state: OwnerContactsState; readonly items: readonly OwnerChat[]};
    /** 读失败后的“重试”。 */
    reload(ownerId: string): void;
    /** 新开一场，交回它的会话 id：交回时 `of` 里已经有它。 */
    create(ownerId: string): Promise<{readonly ok: true; readonly sessionId: string} | OwnerChatFailure>;
    /** 删除一场：成功时它与它派出去的活都已停下，`of` 里已经没有它。 */
    remove(ownerId: string, chatId: string): Promise<{readonly ok: true} | OwnerChatFailure>;
}

/** 新开、删除没成：`message` 是归属插件按当前语言写好的原因。 */
export interface OwnerChatFailure {
    readonly ok: false;
    readonly code: string;
    readonly message: string;
}

/** 联系人自己的文件：`persona` 是一个文件，`memory` 是放着记忆的目录（记忆目录可能还没建，给它的上一层）；地址由宿主去打开。 */
export interface OwnerFiles {
    readonly persona: string;
    /** 在资源管理器里看记忆时定位到的目录。 */
    readonly memory: string;
    /** 放记忆文件的目录，名单里就地列出它下面的 Markdown 文件；还没建时按没有记忆算。 */
    readonly memories: string;
}

/**
 * 归属插件的实现。`contacts`、`state` 是响应式的值（浏览器一侧给 Vue 的 ref；共用合同不带 Vue 类型，写成只读的 `value`），消息视图与
 * 视图的计数在计算里读它们。
 */
export interface SessionOwnerProvider {
    readonly contacts: {readonly value: readonly OwnerContact[]};
    readonly state: {readonly value: OwnerContactsState};
    /** 重读联系人（读不到时的“重试”）。 */
    reload(): void;
    /**
     * 这一场聊天上此刻要显示的提醒（conversation.md 输出 74）。响应式：在 Vue 的计算里读，读到的 `ref` 变了宿主跟着重画。可选：
     * 没有它的提供者没有提醒。
     */
    reminders?(chat: OwnedChat): readonly OwnerReminder[];
    /**
     * 取这个联系人的主对话（建或持有），交回会话 id；带 `sessionId` 时取那一场别的聊天。失败带 `unavailable` 时是归属插件标明的
     * “不能用”与原因文字：聊天区按不能用处理（同联系人带 `unavailable` 的盖层），不当成普通的打开失败。
     */
    open(id: string, sessionId?: string): Promise<{readonly ok: true; readonly sessionId: string} | {readonly ok: false; readonly code: string; readonly unavailable?: string}>;
    /** 在这一场里看到了 `seq`（聊天区已经应用到的日志 seq）。 */
    seen(chat: OwnedChat, seq: number): void;
    /**
     * 这一场“看到”的位置，没有或还没读到为 null；响应式，未读线据此画。可选：没有它的提供者，主对话取联系人的 `seenSeq`，别的场
     * 没有未读线。
     */
    seenOf?(chat: OwnedChat): number | null;
    /**
     * 置顶或取消（agent/conversation.md 输出 53）：成功后联系人的 `pinnedAt` 由归属插件推来再变，调用方不先改本地。可选：没有它的提供者
     * 不出置顶入口。
     */
    setPinned?(id: string, pinned: boolean): Promise<{readonly ok: true} | {readonly ok: false; readonly code: string}>;
    /**
     * 能添的预设（bots/view.md 输出 10 的名单加号）：`name` 是预设的显示名。可选：没有它的提供者不出加号；`presets` 与 `create` 要么都给、要么都不给。
     */
    presets?(): Promise<{readonly ok: true; readonly items: readonly OwnerPreset[]} | {readonly ok: false; readonly code: string}>;
    /** 按预设添一个联系人：交回它的 id；新联系人随后经 `contacts` 推来，调用方等它出现再打开。 */
    create?(presetId: string): Promise<{readonly ok: true; readonly id: string} | {readonly ok: false; readonly code: string}>;
    /** 联系人名下的几场聊天。可选：没有它的提供者，名单里一个联系人只有一行。 */
    readonly chats?: OwnerChats;
    /** 联系人的人设与记忆在哪。可选：没有它的提供者，名单里没有这两行。 */
    files?(ownerId: string): OwnerFiles | null;
}

/** 名单加号里的一个预设。 */
export interface OwnerPreset {
    readonly id: string;
    readonly name: string;
}
export const sessionOwnersPoint: ContributionPointDefinition<Record<string, never>> = {
    id: SESSION_OWNERS_POINT,
    implementation: "required",
    idPrefix: "plugin",
    validate: (descriptor) => (descriptor.location === "browser" ? null : `${SESSION_OWNERS_POINT} only accepts contributions from browser entries`),
};

/**
 * 表情包页改包名时问 Agent：哪些 Profile 明确选了这个表情包（声明的白名单写了它的 id，或用户在 Profile 设置里加了它），改名之后它们要重新
 * 勾选（docs/specs/agent/stickers.md 输出 33）。`nbook.agent` 的浏览器入口提供；表情包插件为设置页另开一个入口、对它可选依赖：服务依赖按
 * 入口算，这样不会与表情包的另一个入口提供给 Markdown 的 `stickerResolverKey` 成环。交回显示名；查不到（Profile 目录取不到）为 null。
 */
export interface StickerAllowlistUsage {
    profilesUsing(packId: string): Promise<readonly string[] | null>;
}
export const stickerAllowlistUsageKey: ServiceKey<StickerAllowlistUsage> = defineServiceKey<StickerAllowlistUsage>("nbook.agent/sticker-allowlist-usage");

/**
 * 别处嵌的审批模式控件（docs/specs/agent/conversation.md 输出 67）的属性。`report` 在写入没有成功时调用：`subject` 是这一项的名字、
 * `failure.reason` 是原因，都按当前语言翻好；结果未知（指令可能已经受理）时 `failure.uncertain` 为真。形状与设置页上下文的
 * `reportWriteFailure` 相同，设置页直接把它交进来。
 */
export interface ApprovalModeControlProps {
    readonly sessionId: string;
    readonly report: (subject: string, failure: {readonly reason: string; readonly uncertain?: boolean}) => void;
}

/**
 * `nbook.agent` 的浏览器入口提供：别的插件（“Bot”页）经它嵌一个会话的审批模式控件，不深导入本插件的组件。`load()` 交回绑好远程
 * 与翻译的组件（按需加载，交回同一个），属性见 `ApprovalModeControlProps`。
 */
export interface ApprovalModeControl {
    load(): Promise<Component>;
}
export const approvalModeControlKey: ServiceKey<ApprovalModeControl> = defineServiceKey<ApprovalModeControl>("nbook.agent/approvalModeControl");

/** 供“接入配置”页在外部读写总开关关闭时一键开启 `nbook.agent/externalCalls` 的内部命令 id。 */
export const ENABLE_EXTERNAL_CALLS_COMMAND = "nbook.agent.enable-external-calls";

export type {
    ExternalQuotaBrowserState,
    ExternalQuotaGroupSummary,
    ExternalQuotaProviderSummary,
    ExternalQuotaWindowSummary,
    StatusBarExternalQuota,
};
