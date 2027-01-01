/**
 * 一个对话位置（右栏的视图、编辑区的页面）的宿主（docs/specs/agent/conversation.md）：持有这个位置的当前会话，把日志与帧合成视图要的 `ctx`，
 * 把视图的 action 换成远程指令。组件只是它的消费者，所以放在插件级：编辑区页面切标签就卸载，也没有“被关闭”的信号，未提交的答案、收起状态
 * 放在这里，切回来还在。组件借用并计数，归零后 30 秒取消订阅。
 *
 * 打开一个会话（输出 5）的先后：先订阅并缓存帧；取快照，得 `head`、`leaf` 与会话级基线；固定这个 `leaf` 分页取路径；再处理缓存。
 * seq 不大于 `head` 的日志帧由适配器丢掉；快照之前的状态帧过时了，这里丢掉。内联放不下的事件要经 `eventChunk` 拼回，拼的时候后面的帧排队，
 * 按 seq 保序。收到 `leafChanged` 按新叶子重取路径，不把各分支的日志接在一起。
 *
 * 用 `bun test` 跑真实的服务端（`agentWorld`），所以这里不导入 `.vue`。
 */

import {computed, nextTick, ref, shallowRef, watch} from "vue";
import type {ComputedRef, ShallowRef} from "vue";

import {createAgentContext, createKernelTranscript, startsTurnGroup} from "@notnotype/nb-agent-ui";
import {decodeTarget, findPromptLinks, pathPart} from "@notnotype/nb-markdown";
import type {KernelNotice, KernelQueued} from "@notnotype/nb-agent-ui";
import type {AgentConversationContext, AgentViewAction, ApprovalPreviewView, ComposerEffortView, ComposerGroupView, ComposerIcon, ComposerModelAlternativeView, ComposerModelFaultView, ComposerModelView, BranchView, ComposerRoleView, ComposerThinkingStyle, ContextInspectionView, EditingView, HostReminderView, KernelAnchor, KernelIssuer, MessageView, ModelSwitchView, SessionTreeNodeView, SessionTreeView, KernelTranscript, PendingInputView, SystemPromptView} from "@notnotype/nb-agent-ui";
import type {RemoteClient} from "@notnotype/nb-runtime/remote";
import type {Text} from "@notnotype/nb-ui/text";
import {isText, isTextRef} from "@notnotype/nb-ui/text";

import type {TextResolver} from "nbook/shared/localized-text";
import type {TextRef} from "@notnotype/nb-ui/text";
import type {BranchPoint, EffortSource, ModelReasoning, PreviewResult, RewindTarget, SessionOwner, SlashCommandInfo} from "@notnotype/nb-harness/kernel/contracts";

import {modelsText, roleOfReference, roleReference, splitReference} from "nbook/plugins/models/shared/contracts";
import {parseAddress} from "nbook/plugins/files/shared/contracts";
import {agentGlobalAddress} from "../shared/addresses";
import {BOT_OWNER_PLUGIN} from "../shared/external-chats";
import type {ExternalRuntime} from "../shared/external-chats";
import {ownerRootAddress} from "../shared/owner-roots";
import type {OwnerRoots} from "../shared/owner-roots";
import {MAIN_PROFILE} from "../shared/contracts";
import {isSlashEffect} from "../shared/slash-effect";
import type {SlashEffect} from "../shared/slash-effect";
import {AGENT_MODE_NAMES, AGENT_MODES_EXTENSION} from "../shared/permissions";
import type {AgentMode, Rule} from "../shared/permissions";
import {fetchApprovalPreview, pendingView, resolvePending} from "./pending-view";
import type {PendingResolution, PendingViewDeps} from "./pending-view";
import type {SettingWriteResult} from "nbook/shared/settings";
import type {OwnerReminder, ProfileEntry} from "../shared/contracts";
import {modelNeedsText} from "./profile-view";
import {CONNECT_MODEL_ACTION, DISMISS_FAULT_ACTION, ENABLE_MODEL_ACTION, MODEL_KEYS, modelNotice, runtimeModelFault} from "./model-notice";
import type {ModelFailure, ModelNotice, ModelNoticeInput} from "./model-notice";
import type {ModelPicks} from "./model-picks";
import {parseModelSwitchMark} from "../shared/model-switch";
import {switchView} from "./external-legs";
import {originIcon} from "./external-models";
import type {agentSessionsContract, LogItem, RemoteFrame} from "../shared/remote";
import type {AncestorItem, JobItem, TreeItem} from "../shared/subagents";
import {agentText} from "../shared/text";
import {parseReceiptSections} from "./receipt-parse";
import {heldReason} from "./held-reason";
import {approvalSource} from "./approval-cause";
import {displayToolName, readChunks} from "./approval-view";
import {toolFailureText} from "./tool-failure-text";
import {mergeHeld} from "./resume-merge";
import {APPROVAL_OPTIONS, shownApproval, UNKNOWN_OUTCOME} from "./session-settings";
import type {SubagentStore} from "./subagent-store";
import {OPEN_REQUEST_ACTION, OPEN_REQUESTS_ACTION} from "./request-entries";

type SessionsRemote = RemoteClient<typeof agentSessionsContract>;

/** 归零之后等这么久才取消订阅：切标签回来不用重新打开。 */
export const RELEASE_DELAY_MS = 30_000;
/** 切走的会话至多记这么多个的向导与停靠区状态。 */
const KEPT_UI_STATES = 20;
const TICK_MS = 1_000;
/** 提醒的动作被服务端受理后，提醒还没消失就放开忙碌的时限（`actOnReminder`）。 */
const REMINDER_BUSY_LIMIT_MS = 15_000;

/** 发出去、结果还没定的一句话：重发用同一个指令 id 和同一份附件，明确被拒时 `restore` 把附件放回输入框。 */
/**
 * 发出去还没确认的一条。合并留着的话发出的那一条带 `replaces`（重发沿用）与 `typed`（用户这次写的字；被拒时只放回它，空着继续时为 null，
 * 合成的文字不放回输入框，conversation.md 输出 50）。
 */
type PendingSend = {
    readonly commandId: string;
    readonly input: {readonly text: string; readonly attachments?: readonly UploadedAttachment[]};
    readonly replaces?: readonly {readonly id: string; readonly edits: number}[];
    /** 运行中或等批准/提问挂着时的投递方式（重发沿用同一指令 id 与方式，不带 settlePending）。 */
    readonly mode?: "steer" | "followup";
    /** 恢复方式不是合并、写了字时的放行方式。 */
    readonly release?: "keep" | "followups";
    readonly typed?: string | null;
    restore(): void;
};

const REJECT_KEYS = {
    "empty-input": "conversation.reject.emptyInput",
    "input-too-large": "conversation.reject.inputTooLarge",
    "input-rejected": "conversation.reject.inputRejected",
    "read-only": "conversation.reject.readOnly",
    "session-retired": "conversation.reject.sessionRetired",
} as const;
/** `compact` 被拒的码（runtime.md 输出 52）。 */
const COMPACT_REJECT_KEYS = {
    "nothing-to-compact": "conversation.compact.nothingToCompact",
    "no-compaction-model": "conversation.compact.noModel",
    "read-only": "conversation.reject.readOnly",
    "session-retired": "conversation.reject.sessionRetired",
} as const;
/** `reload`、`clear` 被拒的码（agent/conversation.md 输出 65、66）；别的码走 `conversation.history.failed`：这两个命令没有发送任何话，不说“发送失败”。 */
const RELOAD_REJECT_KEYS = {
    running: "conversation.reload.running",
    "read-only": "conversation.reject.readOnly",
    "session-retired": "conversation.reject.sessionRetired",
} as const;
const CLEAR_REJECT_KEYS = {
    running: "conversation.clear.running",
    "read-only": "conversation.reject.readOnly",
    "session-retired": "conversation.reject.sessionRetired",
} as const;
/**
 * 内置命令在输入框里的先后。`new`、`model` 在浏览器里执行，其余是 `nbook.agent` 登记的宿主命令，在服务端执行（agent/conversation.md
 * 输出 68）：会话打开后清单取自快照，会话档与 bot 档各有哪些由服务端的登记定（输出 30、52）。
 */
const BUILTIN_ORDER = ["compact", "new", "fork", "rename", "model", "plan", "mode", "reload", "clear"] as const;
const BROWSER_COMMANDS: readonly string[] = ["new", "model"];
/** 以 `/名字` 开头的输入（名字的规则同 harness/extensions.md 输出 35）。 */
const SLASH_PREFIX = /^\/([a-z][a-z0-9-]{0,31})(?:\s+([\s\S]*))?$/u;
/** 插件命令失败时的说明（conversation.md 输出 69 的表）；不在表里的照通用码表。 */
const SLASH_FAILURE_KEYS = {
    running: "conversation.slash.runBusy",
    "unknown-slash-command": "conversation.slash.unknown",
    "slash-command-busy": "conversation.slash.busy",
    "slash-command-threw": "conversation.slash.failed",
    "slash-command-invalid-output": "conversation.slash.invalidOutput",
    "leaf-changed": "conversation.slash.leafChanged",
    "extension-revoked": "conversation.slash.revoked",
    "args-too-large": "conversation.slash.argsTooLarge",
} as const;
/**
 * 快照到之前的清单：没有会话时（`/plan`、`/mode` 记下模式，其余宿主命令说明还没有对话），以及会话快照还在读时，按会话档与 bot 档照现有的列。
 * 会话档不列 `clear`：输入 `/clear` 按普通文字发出（输出 66）；bot 档不换会话、不分叉、不改名（输出 52、53）。
 */
const HOST_COMMANDS: readonly string[] = ["compact", "new", "fork", "rename", "model", "plan", "mode", "reload"];
const OWNED_COMMANDS: readonly string[] = ["compact", "plan", "mode", "reload", "clear"];
/**
 * 能切 Agent 模式的 Profile：目录项按 id 引用了模式扩展（modes.md；`switch_mode` 工具只决定 Agent 能不能主动申请，不影响这里）。
 * 目录里还没有它（还在加载）时按能算，免得选择器闪一下。只看目录、不追会话自己的装配：两边不一致只在用户级 Profile 改了引用、
 * 会话还没重新装配时出现，那时切换得 `unknown-extension`，提示见 `setMode`。
 */
const hasModes = (entry: ProfileEntry | undefined): boolean => entry === undefined || (entry.referencedExtensions ?? []).includes(AGENT_MODES_EXTENSION);
/** 宿主总是做了的触发字符；表情的 `:` 只在有表情选择器时做（`SessionHostDeps.triggers`）。 */
const HOST_TRIGGERS: readonly string[] = ["@", "/", "$"];
/** 打字时攒一下再写草稿。 */
const DRAFT_SAVE_DELAY_MS = 500;
/** 上方向键最多翻多少条。 */
const RECALL_LIMIT = 50;
/** 打开时第一页取的事件数：够凑出最近几轮，又能很快回来先画。 */
const FIRST_PATH_PAGE = 128;
/** 之后每页的事件数：取大些，少几次往返；服务端另按字节封顶。 */
const PATH_PAGE = 1_000;
/** 一次放进视图的消息数的下限（`startFor`）。 */
const VISIBLE_STEP = 40;
/** 写明作品的全局地址的前缀（`projects://<项目 id 或短名>/…`）。 */
const PROJECTS_PREFIX = "projects://";
const ROLE_STATUS_KEYS = {
    unbound: MODEL_KEYS["role-unbound"],
    "unknown-model": MODEL_KEYS["unknown-model"],
    "no-credentials": MODEL_KEYS["no-credentials"],
} as const;
/** `preview` 的 `tokens.byArea` 里的几块，按它们在请求里的位置。 */
const AREA_KEYS = ["system", "tools", "opening", "history", "turn"] as const;
const PHASE_KEYS = {
    requesting: "conversation.phase.requesting",
    streaming: "conversation.phase.streaming",
    tools: "conversation.phase.tools",
    compacting: "conversation.phase.compacting",
} as const;

const MODE_OPTIONS: readonly {readonly key: AgentMode; readonly icon: string}[] = [
    {key: "normal", icon: "i-lucide-feather"},
    {key: "discuss", icon: "i-lucide-messages-square"},
    {key: "plan", icon: "i-lucide-clipboard-list"},
];

/** 选择器里思考档的状态：能力、夹取后的有效档与来源由内核按这次解析算好（`effectiveEffort`、`effortSource`），这里只翻成视图。 */
function effortViewFor(reasoning: ModelReasoning, effective: string | null, source: EffortSource | null, follow: ComposerEffortView["follow"]): ComposerEffortView {
    if (reasoning.kind !== "levels") return {kind: reasoning.kind, levels: [], canOff: false, verified: true, value: null, source: null, follow: null};
    return {kind: "levels", levels: [...reasoning.levels], canOff: reasoning.off === "disable", verified: reasoning.verified, value: effective, source, follow};
}

/**
 * “用默认”会回到哪里：内核这次解析走的角色设了默认档时是它，否则是模型自己的默认（线上不指定档时模型决定，
 * 不一定知道具体是哪一档）。会话钉了档之后总能回到跟随，所以只要模型能调档就有去处。
 * 角色与它的默认档来自内核的解析（Profile 声明的角色、会话选的角色、设置覆盖都已经算进去），这里不再自己推。
 */
function followOf(model: {readonly role?: string; readonly defaultEffort?: string}, roles: readonly ComposerRoleView[]): ComposerEffortView["follow"] {
    if (model.role !== undefined && model.defaultEffort !== undefined) {
        const matched = roles.find((item) => item.key === roleReference(model.role!));
        // 非主力角色未绑定、实际跟随主力时，思考档来源于主力。
        const effective = matched?.followingMain ? roles.find((item) => item.key === roleReference("main")) ?? matched : matched;
        return {source: "role", name: effective?.name ?? model.role};
    }
    return {source: "model"};
}

/** 上方向键翻的内容：当前路径上用户说的话，最新在前，去重。补充说明与命令不算；回退掉的分支不在路径上，也不算（输出 29）。 */
function recallOf(messages: readonly MessageView[]): string[] {
    const seen = new Set<string>();
    for (let index = messages.length - 1; index >= 0 && seen.size < RECALL_LIMIT; index -= 1) {
        const message = messages[index]!;
        // 父 Agent 发来的话（带 `author`）不是用户说的。
        if (message.kind !== "user" || message.intent !== "normal" || message.delivery !== undefined || message.author !== undefined) continue;
        const text = message.blocks.flatMap((block) => (block.kind === "text" ? [block.text] : [])).join("");
        if (text !== "") seen.add(text);
    }
    return [...seen];
}

/** 这条日志事件会不会让解析到的模型变：核心设置里的模型与推理档，或换了 Profile（解析按 Profile 声明的角色，默认档随之变）。 */
function changesResolvedModel(event: unknown): boolean {
    const {type, data} = event as {readonly type?: unknown; readonly data?: {readonly extension?: unknown; readonly patch?: Readonly<Record<string, unknown>>}};
    if (type === "profileChanged") return true;
    return type === "settingsChanged" && data?.extension === "core" && data.patch !== undefined && ("model" in data.patch || "effort" in data.patch);
}

/**
 * 进行中的调用（ctx `activeCalls`，含它们的那一轮不自动收起，conversation.md 输出 33、36）：在跑、等用户或等父 Agent 的后代
 * 跟着的那次调用，在跑或在问的任务，以及结束了而回执还没交进会话的任务。最后一种也要算：子树推送常先于父会话取回执的那次运行
 * 到窗口，不算的话这一轮先收起，那次运行一开始又展开。子代理的任务在两边都有（后代的 `runInvocation` 与任务的 `invocation`
 * 是同一次调用），去重；按字典序排好，内容没变时调用方据此不换引用。
 */
export function activeCallsOf(tree: readonly TreeItem[], jobs: readonly JobItem[]): string[] {
    return [...new Set([
        ...tree.flatMap((item) => (item.state !== "idle" && item.runInvocation !== undefined ? [item.runInvocation] : [])),
        ...jobs.flatMap((item) => (item.state === "running" || item.state === "question" || item.awaitingReceipt === true ? [item.invocation] : [])),
    ])].sort();
}

export interface ProfileModelOverride {
    /** `<服务商>/<模型>`：与 `role` 同在时优先，与后端 `chooseModel` 一致直接按模型引用解析（不走 `role:*`）。 */
    readonly model?: string;
    /** 角色 id（如 `"deep"`）：`model` 未设置时覆盖岗位声明的默认角色。 */
    readonly role?: string;
}

export interface SessionHostDeps {
    readonly remote: SessionsRemote;
    /** 归属插件登记的单数地址（resources.md 输出 22）：消息里的 `bot://` 这类地址按打开的会话的归属改写。 */
    readonly ownerRoots: OwnerRoots;
    /** 窗口绑定的作品；新建的会话归它。 */
    readonly project: string | null;
    /** 窗口绑定的作品的短名（`WindowProject.project.name`）；没有绑定时为 null。认消息里的 `projects://<短名>/…` 用。 */
    readonly projectName: string | null;
    readonly now: () => number;
    readonly schedule: (run: () => void, delayMs: number) => () => void;
    readonly text: TextResolver;
    /** 等批准的工具调用的卡片标题与一句话：工具的 `agent.toolCards` 实现给了 `approval` 才有（contributions.md 输出 28）；没有时审批卡按显示名画。 */
    readonly approvalCard?: (toolId: string, args: unknown) => {readonly title: string; readonly summary: string} | undefined;
    readonly newId: () => string;
    /** 这个位置最近用过的会话（`nbook.storage` 的本地记录）。 */
    readonly recent: {read(): Promise<string | null>; write(id: string | null): void};
    /**
     * 恢复最近的会话时不自己打开、交给它（消息视图的宿主：联系人的打开流程 `ContactOpener.openSession`，主对话的联系人不能用时盖原因、
     * 不订阅，agent/conversation.md 输出 53）。它多半会回头调本宿主的 `open`。不给时自己打开。`wanted` 回答“恢复还要不要”：它在等联系人
     * 列表、等模型、取主对话的每一步之后问，用户这期间新建了会话就不再打开（新建要等建好才打开，它自己看不到）。
     */
    readonly route?: (id: string, wanted: () => boolean) => Promise<void>;
    /** 上传附件（docs/specs/agent/sessions.md 的“附件”）；地址给 `<img>` 用。 */
    readonly attachments: {
        upload(session: string, file: File): Promise<{readonly ok: true; readonly value: UploadedAttachment} | {readonly ok: false; readonly code: string}>;
    };
    /** 按会话的草稿；写是尽力而为，丢了只是少一份没发的字。 */
    readonly drafts: {read(session: string): Promise<string | null>; write(session: string, text: string): void};
    readonly warnCost: () => number;
    /** 有留着的话时继续怎么发（conversation.md 输出 47）；点继续时现读。 */
    readonly resumeMode: () => "merge" | "keep" | "followups";
    /** “以后都允许”：加到用户规则末尾（permissions.md 输出 23）。 */
    readonly rememberRules: (rules: readonly Rule[]) => Promise<SettingWriteResult>;
    /** 模型下拉；模型服务不在时为 null。 */
    readonly models: () => readonly ComposerModelView[] | null;
    /** 模型角色；模型服务不在时为 null。`status` 是模型服务按解析规则算的有效性。 */
    readonly roles: () => readonly RoleOption[] | null;
    /** 模型库的分组（服务商的名字与图标引用）；模型行只带 `groupId`。 */
    readonly groups: () => readonly ComposerGroupView[];
    /** 标过星的与最近用过的模型；不给时选择器里没有标星。 */
    readonly picks?: ModelPicks;
    /** 思考滑杆的动画样式；不给时用选择器的缺省。 */
    readonly thinkingStyle?: () => ComposerThinkingStyle;
    /** 高档的星辉要不要漫过整个浮层；不给时关着。 */
    readonly thinkingLush?: () => boolean;
    /** 模型服务快照里的服务商（提示卡查名字、判断一家都没有）；还没读到、模型服务不在时为 null。 */
    readonly providers: () => ModelNoticeInput["providers"];
    /** 角色当前绑定的模型引用（`<服务商>/<模型>`）；未绑定或未知时为 null。 */
    readonly roleModel?: (roleId: string) => string | null;
    /** 岗位在用户设置里覆盖的模型与角色（`profileSettings[profile]`）；未配置时为 null。 */
    readonly profileModel?: (profile: string) => ProfileModelOverride | null;
    /** 按引用查模型行（含已停用的行）；未读到时为 undefined，不存在时为 null。 */
    readonly lookupModel?: ModelNoticeInput["lookupModel"];
    /** 登记当前会话直接选中的模型引用，供选用数据按引用补齐模型行（含已停用的行）。 */
    readonly wantModelReference?: (reference: string | null) => void;
    /** 将已停用的模型一步重新启用；成功交回 true，失败交回 false（回退到打开设置）。 */
    readonly enableModel?: (reference: string) => Promise<boolean>;
    readonly profiles: () => readonly ProfileEntry[];
    readonly copy: (text: string) => void;
    /** 打开设置；给了 `target` 时到那个分区、交给那一页 `focus`（settings-window.md 输出 15）。 */
    readonly openSettings: (target?: {readonly section: string; readonly focus?: string; readonly layer?: "user" | "project"}) => void;
    /** 没有服务商的提示卡上的“接上模型”：在消息视图里打开接上模型的面板（conversation.md 输出 79）。不给时去设置的服务商页。 */
    readonly connectModel?: () => void;
    /** 打开“模型请求”页，只看这个会话；带 `request` 时选中那一次（request-trace.md 的入口）。 */
    readonly openRequests: (target: {readonly sessionId: string; readonly request?: number}) => void;
    readonly openAddress: (address: string) => void;
    readonly openLink: (href: string) => void;
    /** 宿主在 `@`、`/`、`$` 之外做了的触发字符（有表情选择器时是 `:`，docs/specs/agent/stickers.md 输出 42）；不给时没有。 */
    readonly triggers?: readonly string[];
    /** `:` 菜单里选了一个表情（`id` 是写法）：记进最近用过（输出 43）。 */
    readonly stickerSelected?: (raw: string) => void;
    /** Skill（skills.md 输出 26–28）：`$` 菜单选中之后的事、点开标签的地址；`profile` 是当前会话的 Profile。 */
    readonly skills: {
        selected(id: string, profile: string): void;
        /** 认不到时交回 null，视图上提示。 */
        address(name: string, profile: string): string | null;
    };
    /**
     * 会话的归属（agent/conversation.md 输出 53）：有归属的会话（bot 的主对话）按 bot 档画，档位跟着打开的会话走。表在插件级，几个宿主共用。
     * 不给时都没有归属。
     */
    readonly owners?: SessionOwners;
    /** 视图要换新的会话面板（点标题）；打开列表的动作归面板。 */
    readonly report: (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
}

export interface SessionOwners {
    /** 表里有的同步交回；还没读过为 undefined。 */
    known(id: string): SessionOwner | null | undefined;
    /**
     * 查表，没有再读会话头。会话不在为 `"missing"`（照常打开、失败，恢复时清记录）；别的读不出来为 `"unreadable"`（不当成没有归属：那会
     * 放宽限制；恢复时记录留着，可能只是服务端刚重启）。
     */
    ownerOf(id: string): Promise<SessionOwner | null | "unreadable" | "missing">;
    /** 归属插件给的身份（名字与头像）；归属插件不在或没有这个联系人时为 null，头回落到会话标题与 Profile 图标。读的是响应式数据。 */
    identity(owner: SessionOwner): {readonly name: string; readonly avatar?: string} | null;
    /** 这一场聊天“看到”的位置；归属插件不在、没有这个联系人、未读还没数完时为 null。读的是响应式数据。 */
    seenOf(owner: SessionOwner, sessionId: string): number | null;
    /** 归属插件给这一场聊天挂的提醒（conversation.md 输出 74）；归属插件不在或没有这个口子时为空。读的是响应式数据。可选：不给等于没有。 */
    reminders?(owner: SessionOwner, sessionId: string): readonly OwnerReminder[];
    /**
     * 只有编辑区页面的宿主给：有归属的会话不在这里开，交给它（打开到消息视图），等它打开完或失败。页面没有联系人列表，也不记“看到”。
     */
    elsewhere?(id: string): Promise<void>;
    /**
     * 已知是子会话（别的会话的后代，或会话头带调用方）：开它时祖先链还要一次读取，读到之前判不出树根有没有归属，资源管理器的“开着的”
     * 先不列它（`SessionHost.ownedTree` 的 `"pending"`）。不知道的按不是，照旧先列。可选：不给等于都不知道。
     */
    child?(id: string): boolean;
    /** 一个会话的后代读到了：记下它们是子会话。可选，同 `child`。 */
    noteChildren?(ids: readonly string[]): void;
}

export interface UploadedAttachment {
    readonly uri: string;
    readonly kind: "image" | "file";
    readonly name?: string;
    readonly mime?: string;
    readonly width?: number;
    readonly height?: number;
}

/** 宿主从模型服务的快照映射来，界面文字在这里按 `status` 取。 */
export interface RoleOption {
    readonly key: string;
    /** 角色 id（`key` 去掉 `role:` 前缀）。 */
    readonly id: string;
    /** 内置角色的名字是文字引用，按界面语言显示。 */
    readonly name: string | TextRef;
    readonly axis: "gradient" | "specialist";
    /** 是否内置角色：自建用途与内置重名时用于标出区分标签。 */
    readonly builtin?: boolean;
    readonly modelLabel: string | null;
    /** 非主力角色未单独选模型、自动跟随主力时为 true。 */
    readonly followingMain?: boolean;
    readonly status: "ok" | "unbound" | "unknown-model" | "no-credentials";
    readonly icon?: ComposerIcon;
    readonly modelIcon?: ComposerIcon;
    /** 角色的默认思考档（`off` 或档位）；没设为 null。 */
    readonly effort: string | null;
    /** 干什么用，一句话。 */
    readonly description?: string | TextRef;
}

export interface SessionHost {
    readonly ctx: ComputedRef<AgentConversationContext>;
    /** 开着的那一场；统一宿主开着没有承载会话的外部对话时是它的 id（`isChatId`）。 */
    readonly sessionId: Readonly<ShallowRef<string | null>>;
    /** 当前会话已经应用到的日志 seq（快照的 `head` 与之后到的日志帧）：bot 视图据此报“看到”。没有会话时为 0。 */
    readonly shownSeq: ShallowRef<number>;
    /**
     * 每打开一次会话（不论从哪里：列表、命令、新建、恢复）加一：消息视图与书房的面板据此知道聊天区被别处换了，撤掉自己的盖层。
     * 借用时重新订阅同一个会话（借用数归零 30 秒后放开过）不算打开。
     */
    readonly opened: Readonly<ShallowRef<number>>;
    /** 当前会话的归属：没有会话、没有归属为 null；还没读到为 undefined。消息视图据此切标签、交“看到”。 */
    readonly owner: ComputedRef<SessionOwner | null | undefined>;
    /** 当前会话所在树的根归属：自己有归属取自己，子会话取祖先链根节点的归属；没有会话或树根无归属为 null。 */
    readonly rootOwner: ComputedRef<SessionOwner | null>;
    /**
     * 当前会话所在的树有没有归属（conversation.md 输出 72）：自己有归属，或祖先链的根有归属为 true；两处都读到了且没有归属为 false；
     * 没有会话为 false；归属或祖先还没读到、读失败时为 undefined。同步读，不发请求；每次载入重算，不记成终值。
     * 例外是 `"pending"`：已知是子会话（`SessionOwners.child`）、正在载入、祖先还没读到：树根有没有归属还不知道，资源管理器先不列它，
     * 读到之后再定，免得有归属的树先列出来又收起（载入失败后读不到祖先时回到 undefined，照旧先留着）。
     * 资源管理器的“开着的”据此不列有归属的会话树。
     */
    readonly ownedTree: ComputedRef<boolean | "pending" | undefined>;
    /** 这个位置正用着外部 Agent 时是哪个引擎、画着哪一场（`unified-host.ts` 给）；只有内置会话的宿主没有。 */
    readonly external?: {readonly runtime: Readonly<ShallowRef<ExternalRuntime | null>>; readonly shownChat: Readonly<ShallowRef<string | null>>};
    /** 子代理与后台命令卡片的数据与动作（见 `subagent-store.ts`）。 */
    readonly subagents: SubagentStore;
    /** 回到这个位置最近用过的会话；不在了就显示未选择。 */
    restore(): Promise<void>;
    open(id: string): Promise<void>;
    /** 新建并打开；`profile` 缺省用主创。 */
    create(profile?: string): Promise<string | null>;
    act(action: AgentViewAction): void;
    /** 当前会话的 Profile；还没有会话时是新建要用的主创。`$` 菜单按它取白名单。响应式：快照到了会跟着变。 */
    profileKey(): string;
    /** 开着的会话的 Profile；没开会话、或会话头的快照还没到时为 null（不像 `profileKey` 那样退回主创）。响应式，同上。 */
    sessionProfile(): string | null;
    /** 当前会话最后一轮说完了没有：停下、出错、中断都不算；没有会话、还没说过话的算。 */
    turnCompleted(): boolean;
    /** 当前会话实际用的模型看不看得了图（角色、跟随默认都已落到具体的模型）；还不知道为 null。响应式。 */
    readonly seesImages: ComputedRef<boolean | null>;
    /** 组件借用，交回归还函数。 */
    borrow(): () => void;
    /**
     * 退订当前会话、不再显示它（`sessionId` 变 null），作废还在打开的那一次：有归属的会话的联系人不能用时（conversation.md 输出 53）。
     * 不算一次打开（不加 `opened`），不动最近的会话记录；没发的字照常存进这个会话的草稿。
     */
    detach(): void;
    /**
     * 这个聊天又一次出现在用户面前（书房的面板打开）：未读线按此刻重新定（agent/conversation.md 输出 55）。还没开着会话、或接着要开
     * 别的会话时什么都不用做，`open` 会重新定。
     */
    markOpened(): void;
    /**
     * 这次打开的计时（输出 56 的首屏指标）：`openHere` 开始时换一个新对象，快照与路径都应用完后再换一个带 `loaded` 的。没打开过为 null。
     */
    readonly painting: ShallowRef<PaintStart | null>;
    dispose(): void;
}

export interface PaintStart {
    readonly sessionId: string;
    readonly startedAt: number;
    /** 借用放开之后重新订阅（不是一次打开，见 `opened`）。 */
    readonly reattach: boolean;
    /** 快照与路径都应用完：`events` 是快照的 `head`。还在读、或打开失败为 null。 */
    readonly loaded: {readonly events: number} | null;
}

type Current = {
    readonly id: string;
    readonly transcript: KernelTranscript;
    /** `transcript.problems()` 里已经看过的条数与记过的内容（`reportProblems`）。 */
    problemsRead: number;
    readonly reported: Set<string>;
    release: (() => void) | null;
    /** 正在拼大事件或重取路径时，后面的帧排在这里。 */
    chain: Promise<void>;
    /** 这个会话打开失败的说明。 */
    failed: {readonly code: string} | null;
    /**
     * 快照和整条路径还没到齐：视图显示加载中，不说“还没有消息”。路径从最近处往回取，到齐之前转录器里可能已有最近的几轮，
     * 只供阅读：更早的待答事项、编辑目标与能不能接着跑都还不知道，所以凡是要看整条路径的动作都等它变成 false。
     */
    loading: boolean;
    /**
     * 视图从哪条消息开始画；更早的已经在转录器里，读者往上翻时再放进视图。`undefined` 是还没定（取最近一段），`null` 是从头画。
     * 定下以后不随新回复往后挪；重取路径后这条还在就沿用，不在了（切到别的分支）再取最近一段。
     */
    firstVisible: string | null | undefined;
    /** 正在把更早的一段放进视图（`history.loadPrevious`）。 */
    historyLoading: boolean;
    /** 树上的分叉；空闲时取，运行中不会变。 */
    branchPoints: readonly BranchPoint[];
    /** 后代与它们的进度（`treeChanged` 推整份）：卡片、停靠区里后代的事项、`activeCalls` 都读它。 */
    tree: readonly TreeItem[];
    /** 这个会话启动的任务（`jobsChanged` 推整份）。 */
    jobs: readonly JobItem[];
    /** 祖先，从父会话起：顶栏路径与父 Agent 发来的话的作者。 */
    ancestors: readonly AncestorItem[];
    /** `ancestors` 是读到的（空数组也算读到：这是树根）；读失败时为假，`ownedTree` 据此区分“没有祖先”与“没读到”。 */
    ancestorsRead: boolean;
    /** 会话头的归属；还没读到为 undefined（这时按最严的档：加载中也画不出可操作的东西）。 */
    owner: SessionOwner | null | undefined;
    /** 读不到会话头（不是“不在了”）：档位留在最严的一档；恢复时不清“最近的会话”的记录。与 `failed` 分开记，不和快照的失败码互相覆盖。 */
    headerUnreadable: boolean;
    /** 快照里的斜杠命令（harness/runtime.md 输出 140）；快照还没到为 null。打开、重取快照与 `profileChanged` 之后更新。 */
    slashCommands: readonly SlashCommandInfo[] | null;
    /**
     * 本窗口在这个会话上点了“停止并清空”、清空还没了结的那些 `abort` 的指令 id（agent/conversation.md 输出 49）：非空期间收到的
     * `inputRemoved{reason: "aborted"}` 才可能是本窗口点击清掉的，用户自己的话才还回输入框。可以同时有几条（连点）。
     * 一条在三种时候收掉：`abort` 没停下运行或调用失败（清空不会发生）；处理到它的 `commandAccepted` 帧（内核把它写在收口批里、
     * 所有 `inputRemoved` 之后，不看运行是否回到空闲：收口批可能紧接着开下一次运行）。换会话会换掉 `Current`，标记随之消失；
     * 重连不换 `Current`（`onResync` 只刷新）：刷新时会话已空闲就整张清掉（`refreshAfterResync`），兜住重连期间丢了的受理帧。
     */
    clearing: Set<string>;
    /** 最近一次以模型凭据/额度错误收口的对话运行及其当时的模型与凭据指纹；换模型、更新密钥或用户确认已外部恢复后眉区即刻收起。 */
    faultedRun: {readonly runId: unknown; readonly fingerprint: string; readonly dismissed?: boolean} | null;
};

/** 子代理卡片与后台命令卡片读的数据：按会话一份，宿主经 `provide` 交给卡片，不进 ctx（推送只替换变了的项）。 */
export interface SubagentData {
    readonly sessionId: string | null;
    /** 按子会话 id。 */
    readonly tree: ReadonlyMap<string, TreeItem>;
    /** 按任务 id。 */
    readonly jobs: ReadonlyMap<string, JobItem>;
}

export function createSessionHost(deps: SessionHostDeps): SessionHost {
    const {remote} = deps;
    const sessionId = shallowRef<string | null>(null);
    const shownSeq = shallowRef(0);
    const painting = shallowRef<PaintStart | null>(null);

    /**
     * 这次打开的未读线（agent/conversation.md 输出 55）：只标打开时就已经未读的回复，定下来就不再挪。宿主打开另一个会话、或书房面板
     * 打开（`markOpened`）时重来；重试与借用后的重新订阅打开的是同一个会话，沿用。
     *
     * 先后：`baseline` 是联系人的“看到”，在这次打开之后第一次读到时拍下，之后不再读。自己交的“看到”（`contact-opener` 的 `watchSeen`，
     * 路径应用完 `shownSeq` 才前进）要等服务端往返、`botsChanged` 回来才改联系人的值，拍的那一刻读到的是交之前的。`from` 在基线拍到、
     * 路径读完之后算一次：`undefined` 是还没算，算出来（消息 id 或 null）就不再变，之后到的回复不画线。
     */
    let unreadMark: {readonly sessionId: string; baseline: number | null; from: string | null | undefined} | null = null;
    /** 这一场的“看到”。归属插件是别的插件，读它出错时记诊断、当作没读到：这次不画未读线，聊天照常打开。 */
    const seenOf = (owner: SessionOwner, sessionId: string): number | null => {
        try {
            return deps.owners?.seenOf(owner, sessionId) ?? null;
        } catch (error) {
            deps.report("conversation-owner-failed", `seen of ${owner.plugin}/${owner.id}: ${error instanceof Error ? error.message : String(error)}`);
            return null;
        }
    };
    const captureUnread = (target: Current): void => {
        const mark = unreadMark;
        if (mark === null || mark.sessionId !== target.id || current !== target) return;
        if (mark.baseline === null && target.owner !== null && target.owner !== undefined) mark.baseline = seenOf(target.owner, target.id);
        if (mark.baseline === null || mark.from !== undefined || target.loading) return;
        const baseline = mark.baseline;
        mark.from = target.transcript.messages().find((message) => (target.transcript.countedSeq(message.id) ?? 0) > baseline)?.id ?? null;
        bump();
    };
    const showUpTo = (target: Current, seq: number): void => {
        if (current === target && seq > shownSeq.value) shownSeq.value = seq;
    };
    const revision = ref(0);
    const nowValue = ref(deps.now());
    const bump = (): void => {
        revision.value += 1;
    };

    let current: Current | null = null;
    /** 打开的代数：切走之后，还在路上的结果不再算数。 */
    let generation = 0;
    let disposed = false;

    // 输入框
    let draft = {text: "", version: 0};
    let draftText = "";
    let notice: Text | null = null;
    /** 运行中受理压缩时给的那句话：运行结束就收掉。 */
    let queuedCompactNotice: Text | null = null;
    /** 说明挂上时路径上已有的压缩分隔线条数：多出一条就是排着的压缩做完了。 */
    let queuedCompactDividers = 0;
    /** 结果未知的乐观消息，可以重发（同一个指令 id）或移除。 */
    const unknownSends = new Map<string, PendingSend>();

    // 向导与停靠区
    let wizardState: AgentConversationContext["wizardState"];
    let dockState: AgentConversationContext["dockState"];
    /** 进行中的调用；集合没变就不换引用，轮次不因此重算（ctx `activeCalls`）。 */
    let activeCalls: readonly string[] = [];
    /** 上次推给视图的后代事项（会话 id 与事项 id）：子树推送只有它或 `activeCalls` 变了才重建 ctx。 */
    let descendantPending = "";
    /**
     * 切走的会话的向导与停靠区状态（conversation.md 输出 37：按会话存，切走再回来还在），最近的在后，至多 `KEPT_UI_STATES` 个。
     * 事项答完了的话，回来时 `afterChange` 会清。
     */
    const keptUiStates = new Map<string, {readonly wizard: AgentConversationContext["wizardState"]; readonly dock: AgentConversationContext["dockState"]}>();
    function keepUiState(id: string): void {
        keptUiStates.delete(id);
        if (wizardState !== undefined || dockState !== undefined) keptUiStates.set(id, {wizard: wizardState, dock: dockState});
        for (const oldest of keptUiStates.keys()) {
            if (keptUiStates.size <= KEPT_UI_STATES) break;
            keptUiStates.delete(oldest);
        }
    }
    const subagentData = shallowRef<SubagentData>({sessionId: null, tree: new Map(), jobs: new Map()});
    const subagentNow = ref(deps.now());
    let cancelSubagentTick: (() => void) | null = null;
    /** 卡片的 `now`：有进行中的项时每秒走，没有就停（不拖着整个 ctx）。 */
    const syncSubagentTicker = (active: boolean): void => {
        if (active && cancelSubagentTick === null) {
            const tick = (): void => {
                subagentNow.value = deps.now();
                cancelSubagentTick = deps.schedule(tick, TICK_MS);
            };
            tick();
        } else if (!active && cancelSubagentTick !== null) {
            cancelSubagentTick();
            cancelSubagentTick = null;
            subagentNow.value = deps.now();
        }
    };
    const subagents: SubagentStore = {
        data: subagentData,
        now: subagentNow,
        tail: async (jobId, lines) => {
            const session = subagentData.value.sessionId;
            if (session === null) return null;
            const tail = await remote.jobTail({sessionId: session, jobId, lines});
            return tail.ok ? tail.value : null;
        },
        status: async (jobId) => {
            const session = subagentData.value.sessionId;
            if (session === null) return null;
            const statuses = await remote.jobStatuses({sessionId: session, jobIds: [jobId]});
            return statuses.ok ? statuses.value[0] ?? null : null;
        },
        kill: async (jobId) => {
            const session = subagentData.value.sessionId;
            if (session === null) return;
            const killed = await remote.killJob({sessionId: session, jobId});
            if (!killed.ok && killed.code !== "job-unknown") {
                // 停不下来（jobs.md 输出 4）：它可能还在跑，原因里的码是会话给的。
                const stuck = killed.code === "stop-failed" ? (killed.detail as {code?: unknown} | undefined)?.code : undefined;
                notice = killed.code === "stop-failed" ? agentText("conversation.reject.stopFailed", {code: typeof stuck === "string" ? stuck : killed.code}) : agentText("conversation.reject.other", {code: killed.code});
                bump();
            }
        },
        stopRun: async (child) => {
            const stopped = await remote.abort({sessionId: child, commandId: deps.newId(), keepQueue: true});
            if (!stopped.ok) {
                notice = agentText("conversation.reject.other", {code: stopped.code});
                bump();
            }
        },
        runResult: async (child, runId) => {
            const result = await remote.runResult({sessionId: child, runId});
            return result.ok ? result.value : null;
        },
    };
    let previews = new Map<string, ApprovalPreviewView>();
    let stopRequestedAt: number | null = null;
    /** 用户已点过“已恢复，继续”的运行时故障轮次（`<sessionId>\0<runId>`）：同一会话重连或切回后不再重复锁住这一轮。 */
    const dismissedFaultRuns = new Set<string>();
    const faultRunKey = (session: string, runId: unknown): string => `${session}\u0000${String(runId)}`;

    /** 还没写下去的草稿：`at` 是哪个会话的。切会话、发送时先写，定时写的是最新的字。 */
    let cancelDraftSave: (() => void) | null = null;
    let unsavedDraft: {readonly session: string; readonly text: string} | null = null;
    const flushDraft = (): void => {
        cancelDraftSave?.();
        cancelDraftSave = null;
        if (unsavedDraft !== null) deps.drafts.write(unsavedDraft.session, unsavedDraft.text);
        unsavedDraft = null;
    };
    const noteDraft = (text: string): void => {
        if (sessionId.value === null) return;
        unsavedDraft = {session: sessionId.value, text};
        cancelDraftSave?.();
        cancelDraftSave = deps.schedule(flushDraft, DRAFT_SAVE_DELAY_MS);
    };

    /** `transient` 填进去的那一句（教学）：编辑器把它报回来时不存成草稿。用户改了它、或别的填入之后清掉。 */
    let transientText: string | null = null;

    /** 换视图里的草稿，不算用户改的：切会话、读回存着的。 */
    const setDraftSilently = (text: string): void => {
        draft = {text, version: draft.version + 1};
        draftText = text;
    };

    const setDraft = (text: string): void => {
        setDraftSilently(text);
        noteDraft(text);
    };

    /**
     * 把一段话接在输入框已有的字后面（输入框不空时换一行，不丢已有的字）：“取出来改”与“停止并清空”还话共用，多条按调用顺序各占一行。
     */
    const appendToDraft = (text: string): void => {
        setDraft(draftText === "" ? text : `${draftText}\n${text}`);
        bump();
    };

    /** 把一条日志条目还原成事件；放不下的经 `eventChunk` 拼回。拼不回的跳过并写诊断，别的事件照常。 */
    async function eventOf(id: string, item: LogItem): Promise<unknown | null> {
        if (item.kind === "event") return item.event;
        const text = await readChunks((index) => remote.eventChunk({sessionId: id, seq: item.seq, index}));
        if (text !== null) return JSON.parse(text) as unknown;
        deps.report("conversation-event-unreadable", `event ${String(item.seq)} of session ${id} could not be read`);
        return null;
    }

    /**
     * 固定叶子，从最近处往回分页取路径（打开、重连、切分支时；回退后不能把各分支的日志接在一起），到齐了才整份交给转录器。
     * 打开时例外：凑到最近一次运行的开头就先交一次，让读者看到最近几轮，其余继续取。这时 `loading` 仍为 true，不开放要看整条路径的动作。
     */
    async function loadPath(target: Current, leaf: string | null): Promise<boolean> {
        /** 已取到的事件，最近的一页在前；每页内按路径正序。 */
        const pages: unknown[][] = [];
        const whole = (): unknown[] => [...pages].reverse().flat();
        let next = leaf;
        let shown = false;
        for (;;) {
            const page = await remote.pathPage({sessionId: target.id, leaf: next, limit: pages.length === 0 ? FIRST_PATH_PAGE : PATH_PAGE});
            if (current !== target) return false;
            if (!page.ok) return false;
            const events: unknown[] = [];
            for (const item of page.value.items) {
                const event = await eventOf(target.id, item);
                if (current !== target) return false;
                if (event !== null) events.push(event);
            }
            pages.push(events);
            next = page.value.next;
            if (next === null) break;
            if (!target.loading || shown) continue;
            const loaded = whole();
            const start = loaded.findIndex((event) => (event as {type?: unknown}).type === "runStarted");
            if (start < 0) continue;
            shown = true;
            target.transcript.applyPath(loaded.slice(start));
            bump();
        }
        target.transcript.applyPath(whole());
        const messages = target.transcript.messages();
        if (target.firstVisible !== null && !messages.some((message) => message.id === target.firstVisible)) target.firstVisible = startFor(messages, messages.length);
        return true;
    }

    /**
     * 往前多放一段时从哪条开始：`end` 之前至少 `VISIBLE_STEP` 条，再退到一轮的开头，不把一轮切成两半（一轮很长时整轮都放进来）。
     * 前面没有更早的就是 null。
     */
    function startFor(messages: readonly MessageView[], end: number): string | null {
        let index = end - VISIBLE_STEP;
        while (index > 0 && !startsTurnGroup(messages[index]!)) index -= 1;
        return index > 0 ? messages[index]!.id : null;
    }

    /**
     * 视图画的第一条在全部消息里的位置。未读线那条总在里面：有归属的会话一打开就要看得到“从这里起没看过”，积了几百条未读也一样。
     */
    function visibleFrom(target: Current, messages: readonly MessageView[]): number {
        const first = target.firstVisible === undefined ? startFor(messages, messages.length) : target.firstVisible;
        const start = first === null ? 0 : Math.max(0, messages.findIndex((message) => message.id === first));
        const unread = unreadMark?.sessionId === target.id ? unreadMark.from ?? null : null;
        const unreadAt = unread === null ? -1 : messages.findIndex((message) => message.id === unread);
        return unreadAt < 0 ? start : Math.min(start, unreadAt);
    }

    const SUBAGENT_TOOLS = new Set(["agent_spawn", "agent_send", "agent_answer", "nbook.agent.spawn", "nbook.agent.send", "nbook.agent.answer"]);

    /** 收集当前会话所有子代理工具调用对应的后台任务 jobId，仅这些任务的回执才由批活折叠条承接（conversation.md 输出 83）。 */
    function subagentJobIds(all: readonly MessageView[]): ReadonlySet<string> {
        const ids = new Set<string>();
        for (const message of all) {
            if (message.kind !== "assistant") continue;
            for (const call of message.toolCalls) {
                if (!SUBAGENT_TOOLS.has(call.name) && (call.toolId === undefined || !SUBAGENT_TOOLS.has(call.toolId))) continue;
                const jobId = (call.result?.details as {readonly jobId?: unknown} | undefined)?.jobId;
                if (typeof jobId === "string" && jobId !== "") ids.add(jobId);
            }
        }
        return ids;
    }

    /** 只隐藏整条回执的每一段都属于本会话子代理批活的回执；后台命令、插件任务、混装回执与短回执照旧显示。 */
    function isFoldableSubagentReceipt(message: MessageView, jobIds: ReadonlySet<string>): boolean {
        if (jobIds.size === 0 || message.kind !== "system" || message.source !== "custom") return false;
        const sections = parseReceiptSections(message.text);
        return sections.length > 0 && sections.every((section) => section.jobId !== "" && jobIds.has(section.jobId));
    }

    /** 上次切出的那一段：消息、起点与是否折叠回执都没变就给同一个数组，视图不因此重算。 */
    let visible: {readonly all: readonly MessageView[]; readonly from: number; readonly foldReceipts: boolean; readonly shown: readonly MessageView[]} | null = null;
    function visibleMessages(all: readonly MessageView[], from: number, foldReceipts: boolean): readonly MessageView[] {
        if (visible?.all !== all || visible.from !== from || visible.foldReceipts !== foldReceipts) {
            const sliced = from === 0 ? all : all.slice(from);
            const jobIds = foldReceipts ? subagentJobIds(all) : null;
            const shown = jobIds !== null && jobIds.size > 0 && sliced.some((message) => isFoldableSubagentReceipt(message, jobIds))
                ? sliced.map((message) => (isFoldableSubagentReceipt(message, jobIds) ? {...message, hiddenInTurns: true as const} : message))
                : sliced;
            visible = {all, from, foldReceipts, shown};
        }
        return visible.shown;
    }

    /** 读者翻到顶上：把更早的一段放进视图。消息都在转录器里，不用再取。 */
    async function showEarlier(target: Current): Promise<void> {
        if (target.loading || target.historyLoading) return;
        target.historyLoading = true;
        bump();
        // 等视图先按“正在加载”更新一次：它要在插入之前记下正在读的位置（nb-ui `useStreamScroll`），也靠这个状态的起落判断要不要接着放。
        await nextTick();
        if (current !== target) return;
        const messages = target.transcript.messages();
        target.firstVisible = startFor(messages, visibleFrom(target, messages));
        target.historyLoading = false;
        bump();
    }

    /** 快照交给视图，斜杠命令另存（nb-agent-ui 的快照不带它）。 */
    function applySnapshot(target: Current, snapshot: Parameters<KernelTranscript["applySnapshot"]>[0] & {readonly slashCommands: readonly SlashCommandInfo[]}): void {
        target.transcript.applySnapshot(snapshot);
        target.slashCommands = snapshot.slashCommands;
    }

    async function refresh(target: Current): Promise<void> {
        const epoch = modelEpoch;
        const snapshot = await remote.snapshot({sessionId: target.id});
        if (!snapshot.ok || current !== target) return;
        applySnapshot(target, snapshot.value);
        if (epoch !== modelEpoch) void refreshModel(target);
        await loadPath(target, snapshot.value.leaf);
        showUpTo(target, snapshot.value.head);
        void loadBranchPoints(target);
        bump();
    }

    /**
     * 重连之后的兜底：断线期间丢了“停止并清空”的 `commandAccepted` 帧，标记不会再被它收掉（`Current.clearing`）。重取读到会话空闲时，
     * 本窗口点的清空都已了结（要还的话在那批 `inputRemoved` 里，丢了就丢了，列表以重取为准），清掉标记，免得它把之后别的窗口发起的清空当成本窗口的。
     */
    async function refreshAfterResync(target: Current): Promise<void> {
        await refresh(target);
        if (current === target && target.transcript.run().status === "idle") target.clearing.clear();
    }

    /**
     * 解析到的模型只在快照里，日志与帧都不带：模型库变了（绑定角色、设密钥）或会话的模型设置变了，就重读一次，只取这一个字段
     * （不走 `refresh`：它重建路径，会清掉正在生成的那条）。`modelEpoch` 记变化的次数：只有最新一次的结果算数，
     * 打开或重连的整份快照若取得比变化早，读完再补一次。
     */
    let modelEpoch = 0;
    async function refreshModel(target: Current): Promise<void> {
        modelEpoch += 1;
        const epoch = modelEpoch;
        const snapshot = await remote.snapshot({sessionId: target.id});
        if (!snapshot.ok || current !== target || epoch !== modelEpoch) return;
        target.transcript.setModel(snapshot.value.model);
        // `profileChanged` 也经这里：重新装配之后命令清单可能变了（conversation.md 输出 68）。
        target.slashCommands = snapshot.value.slashCommands;
        bump();
    }

    /**
     * 这一帧是本窗口点的“停止并清空”清掉的、用户自己的话：交回要还回输入框的文字，否则 null（agent/conversation.md 输出 49）。
     * 以内核写的 `inputRemoved{reason: "aborted"}` 为准，不按点击那一刻的缓冲区快照：点击到内核登记之间缓冲区可能已变，先“停止”后
     * “停止并清空”时清空发生在收口批里，只有帧知道哪些话真被清掉。别的发出者的话（转录器里带 `by`）、别的原因的移除不还。
     */
    function clearedUserWords(target: Current, event: unknown): string | null {
        if (target.clearing.size === 0) return null;
        const {type, data} = event as {type?: unknown; data?: {id?: unknown; reason?: unknown}};
        if (type !== "inputRemoved" || data?.reason !== "aborted" || typeof data.id !== "string") return null;
        const queued = target.transcript.queue().find((item) => item.id === data.id);
        if (queued === undefined || queued.by !== undefined || queued.text.trim() === "") return null;
        return queued.text;
    }

    /**
     * 清空了结：处理到本窗口某次“停止并清空”的 `commandAccepted` 帧。内核把它写在收口批里、该批所有 `inputRemoved` 之后，
     * 所以标记活到要还的话都处理完；它只由指令 id 认，与帧和 `abort` 结果谁先到无关（帧走订阅、结果走响应，没有先后合同），
     * 也不依赖运行回到空闲（收口批可能紧接着开下一次运行）。
     */
    function settleCleared(target: Current, event: unknown): void {
        if (target.clearing.size === 0) return;
        const {type, data} = event as {type?: unknown; data?: {commandId?: unknown}};
        if (type === "commandAccepted" && typeof data?.commandId === "string") target.clearing.delete(data.commandId);
    }

    /** 处理一帧。只有要拼大事件、要重取路径时才真的异步；这之前的先后由 `take` 排好。 */
    async function processFrame(target: Current, frame: RemoteFrame): Promise<void> {
        if (frame.type !== "log") {
            target.transcript.applyFrame(frame);
        } else {
            const event = frame.item.kind === "event" ? frame.item.event : await eventOf(target.id, frame.item);
            if (current !== target) return;
            // 还话要在应用这一帧之前取：应用之后它已不在转录器的队列里。
            const cleared = event === null ? null : clearedUserWords(target, event);
            if (event !== null && target.transcript.applyEvent(event) === "leaf-changed") await refresh(target);
            if (cleared !== null) appendToDraft(cleared);
            if (event !== null) settleCleared(target, event);
            if (event !== null && changesResolvedModel(event)) void refreshModel(target);
            if (event !== null) showUpTo(target, (event as {seq: number}).seq);
        }
        afterChange(target);
    }

    /**
     * 一个接一个处理帧：大事件拼回来之前，后面的帧不能先走。没有活在排队、这一帧又不用等的时候同步处理，流式增量不多绕一个微任务。
     */
    let working = 0;
    function queueWork(target: Current, run: () => Promise<void>): void {
        working += 1;
        target.chain = target.chain.then(run).catch((error: unknown) => {
            deps.report("conversation-frame-failed", error instanceof Error ? error.message : String(error));
        }).finally(() => {
            working -= 1;
        });
    }

    function take(target: Current, frame: RemoteFrame): void {
        const immediate = working === 0 && (frame.type !== "log" || frame.item.kind === "event" && frame.item.event.type !== "leafChanged");
        if (immediate) void processFrame(target, frame);
        else queueWork(target, () => processFrame(target, frame));
    }

    /**
     * 会话里认不出的事件多半来自更新的版本，用户做不了什么，只记诊断。重取路径会把同样的事件再读一遍，所以一个会话里同一条只记一次。
     */
    function reportProblems(target: Current): void {
        for (const {source, reason} of target.transcript.problems().slice(target.problemsRead)) {
            const key = `${source}: ${reason}`;
            if (target.reported.has(key)) continue;
            target.reported.add(key);
            deps.report("conversation-event-unrecognized", `session ${target.id}: ${key}`);
        }
        target.problemsRead = target.transcript.problems().length;
    }

    /** 等用户的事项变了：给新的审批取预览；运行状态变了：开关计时。 */
    function afterChange(target: Current): void {
        if (current !== target || disposed) return;
        reportProblems(target);
        const turnErr = target.loading ? null : target.transcript.turnError();
        if (turnErr === null) {
            target.faultedRun = null;
        } else if (target.faultedRun?.runId !== turnErr.runId) {
            const dismissed = dismissedFaultRuns.has(faultRunKey(target.id, turnErr.runId));
            target.faultedRun = {
                runId: turnErr.runId,
                fingerprint: faultFingerprintOf(target),
                ...(dismissed ? {dismissed: true} : {}),
            };
        }
        // 一次运行写了新的路径：可能多出分叉（重试、编辑重发），结束时取一次。
        const status = target.transcript.run().status;
        if (status === "idle" && lastRunStatus !== "idle") void loadBranchPoints(target);
        lastRunStatus = status;
        const pending = target.transcript.pending();
        for (const item of pending) if (item.kind === "approval" && !previews.has(item.id)) loadPreview(target, item.id, target.id);
        for (const child of target.tree) for (const item of child.pending ?? []) if (item.kind === "approval" && !previews.has(item.id)) loadPreview(target, item.id, child.id);
        // 这一批答完了：下一批从头来，不沿用“收起”和第几步。只看阻塞的：异步提问与后代的事项在停靠区，状态另存；有归属的会话（停靠档）
        // 自己的同步事项也在停靠区。
        if (!pending.some((item) => item.async !== true)) wizardState = undefined;
        const docked = (item: {readonly async?: boolean}): boolean => target.owner !== null || item.async === true;
        if (!pending.some(docked) && !target.tree.some((child) => (child.pending?.length ?? 0) > 0)) dockState = undefined;
        syncTicker(target);
        bump();
    }

    /** 事项 id 全局唯一（内核随机生成），所以预览按 id 存；取的时候按事项所在的会话。 */
    function loadPreview(target: Current, id: string, session: string): void {
        previews.set(id, {state: "loading"});
        void (async () => {
            const view = await fetchApprovalPreview(remote, session, id);
            if (current !== target) return;
            previews.set(id, view);
            bump();
        })();
    }

    // ─── 附件 ───────────────────────────────────────────────────────────

    /** 这一条草稿的附件，按编辑器给的 `localId`。切会话时清掉：迟到的上传结果找不到自己，就不算数。 */
    type Uploading = {readonly file: File; state: "uploading" | "failed" | "ready"; error?: string; uploaded?: UploadedAttachment};
    let uploads = new Map<string, Uploading>();

    async function startUpload(localId: string, file: File): Promise<void> {
        const entry: Uploading = {file, state: "uploading"};
        uploads.set(localId, entry);
        bump();
        const owner = uploads;
        // 第一次加附件就建会话：地址要带会话 id。迟到时用户已经去了别的会话：`create` 不抢界面，这个附件标失败。
        const session = sessionId.value ?? await createOnce();
        if (owner !== uploads || uploads.get(localId) !== entry) return;
        if (session === null) {
            entry.state = "failed";
            entry.error = deps.text.t(agentText("conversation.attachment.noSession"));
            bump();
            return;
        }
        const result = await deps.attachments.upload(session, file);
        if (owner !== uploads || uploads.get(localId) !== entry) return;
        if (result.ok) {
            entry.state = "ready";
            entry.uploaded = result.value;
        } else {
            entry.state = "failed";
            entry.error = deps.text.t(agentText(result.code === "too-large" ? "conversation.attachment.tooLarge" : "conversation.attachment.failed", {code: result.code}));
        }
        bump();
    }

    /**
     * 这句话带哪些附件：按文字里的标签算，一个标签一项，范围指向标签，图片放在那个位置。用户删掉标签的不带；同一张图的标签出现两次，
     * 两处都放（内容相同的两次上传地址相同，也走这里）。代码片段与转义里的地址不是标签。
     */
    function attachmentsFor(text: string, candidates: readonly UploadedAttachment[]): UploadedAttachment[] {
        const byUri = new Map(candidates.map((candidate) => [candidate.uri, candidate]));
        return findPromptLinks(text).flatMap((link) => {
            const found = byUri.get(link.destination);
            if (found === undefined) return [];
            // 逐项取字段：路由还交回 `bytes` 这些，指令的校验不收多余的字段。
            const {uri, kind, name, mime, width, height} = found;
            return [{uri, kind, ...(name === undefined ? {} : {name}), ...(mime === undefined ? {} : {mime}), ...(width === undefined ? {} : {width}), ...(height === undefined ? {} : {height}), from: link.start, to: link.end} as UploadedAttachment];
        });
    }

    /** 发送时取走附件。交回的 `restore` 在明确被拒时放回：文字回到输入框，附件也得回去，不然用户要重选文件。 */
    function takeAttachments(text: string): {readonly attachments: readonly UploadedAttachment[]; restore(): void} {
        const taken = uploads;
        const ready = [...taken.values()].flatMap((entry) => (entry.uploaded === undefined ? [] : [entry.uploaded]));
        uploads = new Map();
        return {attachments: attachmentsFor(text, ready), restore: () => {
            uploads = new Map([...taken, ...uploads]);
        }};
    }

    // ─── 改写历史 ───────────────────────────────────────────────────────

    let editing: EditingView | null = null;
    let lastRunStatus: string = "idle";

    /** 打开、重连、运行结束都会取，并发时只有最新发起的算数：先发的可能读到分叉出现之前，结果却后到。 */
    let branchPointsToken = 0;
    async function loadBranchPoints(target: Current): Promise<void> {
        const token = ++branchPointsToken;
        const points = await remote.branchPoints({sessionId: target.id});
        if (current !== target || token !== branchPointsToken) return;
        if (!points.ok) {
            deps.report("conversation-branches-failed", points.code);
            return;
        }
        target.branchPoints = points.value;
        bump();
    }

    /**
     * 消息上的分支切换：分叉的孩子里，当前路径走的是哪个；切换器放在分叉之后第一条消息上。同一条消息是几处分叉之后的第一条时，
     * 取最近的那处：按路径顺序走，后面的盖前面的。
     */
    function branchesOf(target: Current): {views: Record<string, BranchView>; nodes: Map<string, readonly string[]>} {
        const views: Record<string, BranchView> = {};
        const nodes = new Map<string, readonly string[]>();
        const path = target.transcript.pathIds();
        const positions = new Map(path.map((id, index) => [id, index]));
        const messageIds = new Set(target.transcript.messages().map((message) => message.id));
        const located = target.branchPoints.flatMap((point) => {
            const at = point.parent === null ? -1 : positions.get(point.parent);
            return at === undefined ? [] : [{point, at}];
        }).sort((a, b) => a.at - b.at);
        for (const {point, at} of located) {
            const index = point.children.findIndex((child) => child.node === path[at + 1]);
            const message = path.slice(at + 1).find((id) => messageIds.has(id));
            if (index < 0 || message === undefined) continue;
            views[message] = {index: index + 1, total: point.children.length};
            nodes.set(message, point.children.map((child) => child.node));
        }
        return {views, nodes};
    }

    /** 按操作选回退目标（输出 25）。找不到就交回 null，不猜最近的。 */
    function rewindTargetFor(targets: readonly RewindTarget[], anchor: KernelAnchor, action: "retry" | "edit" | "branch", isUser: boolean): RewindTarget | null {
        const turn = targets.filter((item) => item.turnId === anchor.turnId);
        if (action === "edit") return turn.find((item) => item.kind === "before-turn") ?? null;
        const firstStep = turn.find((item) => item.kind === "after-step") ?? null;
        if (isUser) return firstStep;
        const step = turn.findIndex((item) => item.kind === "after-step" && item.id === anchor.modelParent);
        if (step < 0) return null;
        // 重试回到这条回复之前；从此处分支要留下这条回复，回到它之后：下一步之前，或这一轮结束处。
        return action === "retry" ? turn[step]! : turn[step + 1] ?? null;
    }

    /**
     * 同一个操作结果未知时再来一次，用同一个指令 id（内核按它幂等）：不然服务端其实受理了的话，会多写一条分支、多跑一轮。键是操作的
     * 全部身份：换了目标或文字就是新的操作。明确成功或被拒就忘掉。
     */
    const pendingCommands = new Map<string, string>();
    const commandIdOf = (key: string): string => {
        const known = pendingCommands.get(key);
        if (known !== undefined) return known;
        const id = commandId();
        pendingCommands.set(key, id);
        return id;
    };
    const settleCommand = (key: string, code?: string): void => {
        if (code === undefined || !UNKNOWN_OUTCOME.has(code)) pendingCommands.delete(key);
    };

    /** 复合操作（回退再开始）进行中：双击或连点两条消息时，第二次不算，免得后一次回退夹在前一次的回退和开始之间。 */
    let rewriting = false;

    /** 交回是否成功。失败时说明只写给还在看这个会话的人。 */
    async function rewriteHistory(messageId: string, action: "retry" | "edit" | "branch", resend?: string): Promise<boolean> {
        const target = current;
        // 路径没到齐时算不准回退目标。
        if (target === null || target.loading || rewriting) return false;
        rewriting = true;
        const fail = (code: string): false => {
            if (current === target) {
                notice = UNKNOWN_OUTCOME.has(code) ? agentText("conversation.history.unknown") : agentText("conversation.history.failed", {code});
                bump();
            }
            return false;
        };
        try {
            const anchor = target.transcript.anchorOf(messageId);
            const message = target.transcript.messages().find((item) => item.id === messageId);
            if (anchor === null || message === undefined) return fail("unknown-message");
            const targets = await remote.rewindTargets({sessionId: target.id});
            if (current !== target) return false;
            if (!targets.ok) return fail(targets.code);
            const to = rewindTargetFor(targets.value, anchor, action, message.kind === "user");
            // 已经退到这句话之后（从此处分支留下的暂停）：这句话的第一次请求还不存在，没有目标，直接接着跑。
            const pausedHere = to === null && action === "retry" && message.kind === "user" && target.transcript.messages().at(-1)?.id === messageId;
            if (to === null && !pausedHere) return fail("no-target");
            if (to !== null) {
                const key = `rewind:${target.id}:${to.id}:${resend ?? ""}`;
                const attachments = resend === undefined ? [] : attachmentsFor(resend, target.transcript.attachmentsOf(messageId) as unknown as readonly UploadedAttachment[]);
                const rewound = await remote.rewind({sessionId: target.id, commandId: commandIdOf(key), to: to.id, ...(resend === undefined ? {} : {resend: attachments.length === 0 ? {text: resend} : {text: resend, attachments}})});
                settleCommand(key, rewound.ok ? undefined : rewound.code);
                if (!rewound.ok) return fail(rewound.code);
            }
            if (action !== "retry") return true;
            // 用户已经离开这个会话：回退算做了，不再替他开跑。
            if (current !== target) return true;
            const key = `start:${target.id}:${to?.id ?? messageId}`;
            const started = await remote.start({sessionId: target.id, commandId: commandIdOf(key)});
            settleCommand(key, started.ok ? undefined : started.code);
            return started.ok ? true : fail(started.code);
        } finally {
            rewriting = false;
        }
    }

    async function switchBranch(messageId: string, direction: "previous" | "next"): Promise<void> {
        const target = current;
        if (target === null) return;
        const {views, nodes} = branchesOf(target);
        const view = views[messageId];
        const node = nodes.get(messageId)?.[(view?.index ?? 0) - 1 + (direction === "next" ? 1 : -1)];
        if (view === undefined || node === undefined) return;
        const result = await remote.switchBranch({sessionId: target.id, commandId: commandId(), node});
        if (!result.ok && current === target) {
            notice = agentText("conversation.history.failed", {code: result.code});
            bump();
        }
    }

    // ─── 分支树 ─────────────────────────────────────────────────────────

    let sessionTree: SessionTreeView | null = null;
    let treeToken = 0;

    function closeTree(): void {
        treeToken += 1;
        sessionTree = null;
    }

    /** 分页读整棵树的结构；读的时候不挡对话。 */
    async function loadTree(): Promise<void> {
        const target = current;
        const token = ++treeToken;
        if (target === null) return;
        sessionTree = {state: "loading", loaded: 0};
        bump();
        const nodes: SessionTreeNodeView[] = [];
        let afterSeq = 0;
        for (;;) {
            const page = await remote.treeNodes({sessionId: target.id, afterSeq});
            if (token !== treeToken || current !== target) return;
            if (!page.ok) {
                sessionTree = {state: "unavailable", reason: deps.text.t(agentText("conversation.history.failed", {code: page.code}))};
                bump();
                return;
            }
            for (const {id, parent, type, label} of page.value.nodes) nodes.push({id, parent, type, ...(label === undefined ? {} : {label})});
            afterSeq = page.value.through;
            if (!page.value.more) break;
            sessionTree = {state: "loading", loaded: nodes.length};
            bump();
        }
        sessionTree = {state: "ready", nodes, activePath: [...target.transcript.pathIds()]};
        bump();
    }

    async function activateTreeNode(node: string): Promise<void> {
        const target = current;
        if (target === null) return;
        const result = await remote.switchBranch({sessionId: target.id, commandId: commandId(), node});
        if (!result.ok && current === target) {
            notice = agentText("conversation.history.failed", {code: result.code});
            bump();
        }
    }

    // ─── 上下文详情 ─────────────────────────────────────────────────────

    /** 弹窗开着时的数据。系统提示词随同一次 `preview` 回来，展开时才交给视图，不常驻 `ctx`。 */
    let inspection: ContextInspectionView | null = null;
    let inspectionPrompt: SystemPromptView | null = null;
    let inspectionSystem: string | null = null;
    let inspectionToken = 0;

    function closeInspection(): void {
        inspectionToken += 1;
        inspection = null;
        inspectionPrompt = null;
        inspectionSystem = null;
    }

    async function refreshInspection(): Promise<void> {
        const target = current;
        const token = ++inspectionToken;
        const hadPrompt = inspectionPrompt !== null;
        if (target === null) return;
        inspection = {state: "loading"};
        bump();
        const preview = await fetchRequestPreview(target.id);
        if (token !== inspectionToken || current !== target) return;
        if (preview === null) {
            inspection = {state: "unavailable", reason: deps.text.t(agentText("conversation.context.unavailable"))};
            inspectionSystem = null;
            inspectionPrompt = null;
        } else {
            const {tokens} = preview;
            inspection = {
                state: "ready",
                estimated: tokens.estimated,
                window: tokens.window,
                threshold: tokens.threshold,
                areas: AREA_KEYS.map((key) => ({key, tokens: tokens.byArea[key]})),
                slots: preview.slots.map(({name, extension, tokens: slotTokens, placed}) => ({name, extension, tokens: slotTokens, placed})),
                diagnostics: preview.diagnostics.map(({id, level, message}) => ({id, level, message})),
            };
            inspectionSystem = preview.request.system.flatMap((block) => (block.kind === "text" ? [block.text] : [])).join("\n\n");
            inspectionPrompt = hadPrompt ? {text: inspectionSystem} : null;
        }
        bump();
    }

    async function fetchRequestPreview(session: string): Promise<PreviewResult | null> {
        const result = await remote.preview({sessionId: session});
        if (!result.ok) return null;
        if (result.value.kind === "inline") return result.value.preview;
        const {token} = result.value;
        const text = await readChunks((index) => remote.previewChunk({token, index}));
        return text === null ? null : JSON.parse(text) as PreviewResult;
    }

    let cancelTick: (() => void) | null = null;
    function syncTicker(target: Current): void {
        const running = target.transcript.run().status !== "idle";
        if (!running) stopRequestedAt = null;
        // 排着的压缩已经做过或运行已结束：“将在这一步结束后压缩”不再成立。
        if (queuedCompactNotice !== null && (!running || countCompactions(target) > queuedCompactDividers)) {
            if (notice === queuedCompactNotice) notice = null;
            queuedCompactNotice = null;
        }
        if (running && cancelTick === null) {
            const tick = (): void => {
                nowValue.value = deps.now();
                cancelTick = deps.schedule(tick, TICK_MS);
            };
            nowValue.value = deps.now();
            cancelTick = deps.schedule(tick, TICK_MS);
        } else if (!running && cancelTick !== null) {
            cancelTick();
            cancelTick = null;
            nowValue.value = deps.now();
        }
    }

    function closeCurrent(): void {
        current?.release?.();
        current = null;
        cancelTick?.();
        cancelTick = null;
        previews = new Map();
        wizardState = undefined;
        dockState = undefined;
        activeCalls = [];
        descendantPending = "";
        subagentData.value = {sessionId: null, tree: new Map(), jobs: new Map()};
        syncSubagentTicker(false);
        stopRequestedAt = null;
        unknownSends.clear();
        notice = null;
        closeInspection();
        closeTree();
        editing = null;
    }

    /**
     * 别的发出者的话的作者：宿主（插件）写它给的显示名（ui/agent-conversation-view.md）；父 Agent 写父会话的 Profile 名字与图标，
     * 读不到祖先时写“另一个会话”。
     */
    function authorOf(target: Current, by: KernelIssuer): {label: string; icon: string} {
        if (by.kind === "host") return {label: by.source.label, icon: "i-lucide-puzzle"};
        const ancestor = target.ancestors.find((item) => item.id === by.id);
        const profile = ancestor?.profile === null || ancestor?.profile === undefined ? undefined : deps.profiles().find((entry) => entry.key === ancestor.profile);
        return {label: profile?.name ?? deps.text.t(agentText("conversation.author.otherSession")), icon: ancestor?.icon ?? profile?.icon ?? "i-lucide-bot"};
    }

    /**
     * 子树与任务换了：卡片的数据经 `subagentData` 给（不进 ctx），只替换变了的项。ctx 只在后代的事项（停靠区）或进行中的调用
     * （`activeCalls`）变了时重建：后代每走一步工具都推一次，不能每次都让整个对话重算。
     */
    function publishSubtree(target: Current): void {
        if (current !== target) return;
        const previous = subagentData.value;
        const same = <T>(before: T | undefined, item: T): T => (before !== undefined && JSON.stringify(before) === JSON.stringify(item) ? before : item);
        const tree = new Map(target.tree.map((item) => [item.id, same(previous.tree.get(item.id), item)]));
        const jobs = new Map(target.jobs.map((item) => [item.id, same(previous.jobs.get(item.id), item)]));
        subagentData.value = {sessionId: target.id, tree, jobs};
        deps.owners?.noteChildren?.(target.tree.map((item) => item.id));
        const active = activeCallsOf(target.tree, target.jobs);
        const callsChanged = active.join(" ") !== activeCalls.join(" ");
        if (callsChanged) activeCalls = active;
        // 还在加载时不走：页面显示的是加载中，加载失败也不该留下一个走着的计时器；到齐之后 `open` 会再推一次。
        if (!target.loading) syncSubagentTicker(active.length > 0);
        const pending = target.tree.flatMap((item) => (item.pending ?? []).map((entry) => `${item.id}/${entry.id}`)).join(" ");
        const pendingChanged = pending !== descendantPending;
        descendantPending = pending;
        if (!callsChanged && !pendingChanged) return;
        // 路径还没到时事项表是空的：这时走 `afterChange` 会把重开前保留的向导状态当成“答完了”清掉。到齐之后 `open` 会走一次。
        if (target.loading) bump();
        else afterChange(target);
    }

    /**
     * 跟着这个会话的后代与任务：先订阅再取（重连时重取）。后代等用户的事项进停靠区，所以它们的审批也要取预览（`afterChange`）。
     * 交回取消订阅的函数。
     */
    async function followSubtree(target: Current): Promise<() => void> {
        // 取不到时卡片退回调用自己的结果、停靠区里没有后代的事项：界面上没有别的线索，留诊断。
        const reloadTree = async () => {
            const tree = await remote.tree({sessionId: target.id});
            if (!tree.ok) deps.report("conversation-subtree-failed", `tree of session ${target.id}: ${tree.code}`);
            else if (current === target) {
                target.tree = tree.value;
                publishSubtree(target);
            }
        };
        const reloadJobs = async () => {
            const jobs = await remote.jobs({sessionId: target.id});
            if (!jobs.ok) deps.report("conversation-subtree-failed", `jobs of session ${target.id}: ${jobs.code}`);
            else if (current === target) {
                target.jobs = jobs.value;
                publishSubtree(target);
            }
        };
        const [treeSubscription, jobsSubscription] = await Promise.all([
            remote.events.treeChanged.subscribe({sessionId: target.id}, (items) => {
                target.tree = items;
                publishSubtree(target);
            }, {onResync: () => void reloadTree()}),
            remote.events.jobsChanged.subscribe({sessionId: target.id}, (items) => {
                target.jobs = items;
                publishSubtree(target);
            }, {onResync: () => void reloadJobs()}),
        ]);
        for (const [name, subscription] of [["tree", treeSubscription], ["jobs", jobsSubscription]] as const) {
            if (!subscription.ok) deps.report("conversation-subtree-failed", `subscribing to ${name} of session ${target.id}: ${subscription.code}`);
        }
        await Promise.all([reloadTree(), reloadJobs()]);
        return () => {
            if (treeSubscription.ok) treeSubscription.value.release();
            if (jobsSubscription.ok) jobsSubscription.value.release();
        };
    }

    /** 每打开一次会话加一，借用时重新订阅同一个会话不算（`SessionHost.opened`）。 */
    const opened = shallowRef(0);
    /**
     * 打开会话的入口。编辑区页面的宿主（`owners.elsewhere`）先读会话头：有归属的交给消息视图，不在这里开；读会话头期间又打开了别的
     * （`routing` 变了），这次作废。其余宿主直接打开，档位在打开时按归属定（`openHere`）。
     */
    let routing = 0;
    async function open(id: string, options: {readonly keepDraft?: boolean} = {}): Promise<void> {
        const owners = deps.owners;
        if (owners?.elsewhere === undefined) return openHere(id, options);
        // 编辑区页面：有归属的会话交给消息视图。读会话头期间又打开了别的，这次作废。
        const asked = (routing += 1);
        const known = owners.known(id);
        const owner = known !== undefined ? known : await owners.ownerOf(id);
        if (asked !== routing || disposed) return;
        if (owner !== null && owner !== "unreadable" && owner !== "missing") {
            await owners.elsewhere(id);
            return;
        }
        await openHere(id, options);
    }

    /**
     * `reattach`：借用数归零放开订阅之后，再借用时重新订阅同一个会话（`borrow()`）。它不是一次打开：不加 `opened`、不写最近的会话。
     * 书房的面板随开关挂卸，若算一次打开，会作废用户刚点的联系人（`contact-opener.ts` 把不是自己引起的打开当成聊天区被别处换了）。
     */
    async function openHere(id: string, options: {readonly keepDraft?: boolean; readonly reattach?: boolean} = {}): Promise<void> {
        routing += 1;
        generation += 1;
        const token = generation;
        // 向导与停靠区的状态按会话记：切走时记下这一个的，再取要打开的那个的（同一个会话重新打开也是这样拿回来）。
        if (sessionId.value !== null) keepUiState(sessionId.value);
        const kept = keptUiStates.get(id);
        const switching = sessionId.value !== id;
        // 还没有会话时选的模式只属于接下来新建的那一个；打开别的会话就作废，否则会悄悄带到以后新建的会话。
        draftMode = "normal";
        flushDraft();
        closeCurrent();
        wizardState = kept?.wizard;
        dockState = kept?.dock;
        // A 会话没发的字不带到 B；还没有会话时写的字留着（第一次发送才建会话）。附件的地址带会话 id，只有为它们新建的会话（`keepDraft`）才能接着用。
        if (switching && !options.keepDraft) {
            if (sessionId.value !== null) setDraftSilently("");
            uploads = new Map();
        }
        // 作者按祖先算：祖先与路径一起取，路径上的话应用之前就到了（`authorOf` 读的是 `target.ancestors`）。
        const owners = deps.owners;
        const target: Current = {id, transcript: createKernelTranscript({toolName: displayToolName, switchOf: switchOfMark, authorOf: (by) => authorOf(target, by), pinned: () => target.owner !== null && target.owner !== undefined, approvalTextOf: (approval) => approvalSource(approval, (ref) => deps.text.t(ref)), toolFailureTextOf: toolFailureText}), problemsRead: 0, reported: new Set(), release: null, chain: Promise.resolve(), failed: null, loading: true, firstVisible: undefined, historyLoading: false, branchPoints: [], tree: [], jobs: [], ancestors: [], ancestorsRead: false, owner: owners === undefined ? null : owners.known(id), headerUnreadable: false, slashCommands: null, clearing: new Set(), faultedRun: null};
        current = target;
        // 换了会话之后不再沿用结果未知的插件命令的指令 id（conversation.md 输出 69），切回来也不沿用。
        pendingPlugin = null;
        sessionId.value = id;
        shownSeq.value = 0;
        if (unreadMark?.sessionId !== id) unreadMark = {sessionId: id, baseline: null, from: undefined};
        painting.value = {sessionId: id, startedAt: deps.now(), reattach: options.reattach === true, loaded: null};
        captureUnread(target);
        if (options.reattach !== true) {
            opened.value += 1;
            deps.recent.write(id);
        }
        bump();
        // 归属与快照同时读；读到之前按最严的档。读不到记打开失败、走现有的重试，不当成没有归属。路径等它读到再应用：适配器在合成消息
        // 时按归属选说法（`pinned`），合成之后不改。
        let ownerRead: Promise<void> = Promise.resolve();
        if (owners !== undefined && target.owner === undefined) {
            ownerRead = owners.ownerOf(id).then((owner) => {
                if (current !== target) return;
                if (owner === "unreadable") {
                    target.headerUnreadable = true;
                    // 快照那边已有更具体的失败码时留着它；画面上照样是打开失败、可重试。
                    target.failed ??= {code: "header-unreadable"};
                } else target.owner = owner === "missing" ? null : owner;
                afterChange(target);
                captureUnread(target);
                bump();
            }).catch((error: unknown) => {
                // 归属插件的身份读出错（`afterChange` 重算档位时读）：与读不到会话头同样处理，不让打开卡在读取中。
                deps.report("conversation-owner-failed", `owner of session ${id}: ${error instanceof Error ? error.message : String(error)}`);
                if (current !== target) return;
                target.headerUnreadable = true;
                target.failed ??= {code: "header-unreadable"};
                bump();
            });
        }
        void deps.drafts.read(id).then((saved) => {
            // 读回来之前用户已经打了字：不盖掉。
            if (saved !== null && current === target && draftText === "") setDraftSilently(saved);
            bump();
        }).catch((error: unknown) => deps.report("conversation-draft-failed", String(error)));

        const early: RemoteFrame[] = [];
        /** 快照返回时 `early` 有多长：这之前的状态帧过时了，这之后的是快照之后的变化，不能丢（输出 5）。 */
        let staleUntil = 0;
        let live = false;
        /** 打开途中重连过：`early` 可能缺帧。等打开做完再重取，免得两次取路径交错着改同一个转录器。 */
        let resynced = false;
        const subscription = await remote.events.frames.subscribe({sessionId: id}, (frame) => {
            if (current !== target) return;
            if (live) take(target, frame);
            else early.push(frame);
        }, {
            // 重连期间丢的帧不补增量：按现在的快照与路径重建，正在生成的那条从下一个增量接着显示。
            onResync: () => {
                if (live) queueWork(target, () => refreshAfterResync(target));
                else resynced = true;
            },
            onEnd: (reason) => {
                if (current !== target) return;
                // 服务端换了进程走应用的重新加载页，这里不用再说一遍。
                if (reason !== "server-restarted") target.failed = {code: String(reason)};
                bump();
            },
        });
        if (token !== generation) {
            if (subscription.ok) subscription.value.release();
            return;
        }
        if (!subscription.ok) {
            target.failed = {code: subscription.code};
            bump();
            return;
        }
        // 子树与快照、祖先互不依赖，一起取（子树自己先订阅再取）。
        const epoch = modelEpoch;
        const [releaseSubtree, snapshot, ancestors] = await Promise.all([followSubtree(target), remote.snapshot({sessionId: id}), remote.ancestors({sessionId: id})]);
        target.release = () => {
            subscription.value.release();
            releaseSubtree();
        };
        if (token !== generation) {
            target.release();
            return;
        }
        if (ancestors.ok) {
            target.ancestors = ancestors.value;
            target.ancestorsRead = true;
        } else deps.report("conversation-ancestors-failed", `ancestors of session ${id}: ${ancestors.code}`);
        if (!snapshot.ok) {
            target.failed = {code: snapshot.code};
            bump();
            return;
        }
        staleUntil = early.length;
        applySnapshot(target, snapshot.value);
        if (epoch !== modelEpoch) void refreshModel(target);
        await ownerRead;
        if (token !== generation) return;
        const loaded = await loadPath(target, snapshot.value.leaf);
        if (token !== generation) return;
        if (loaded) showUpTo(target, snapshot.value.head);
        if (!loaded) {
            target.failed = {code: "path-unavailable"};
            bump();
            return;
        }
        target.loading = false;
        live = true;
        syncSubagentTicker(activeCalls.length > 0);
        void loadBranchPoints(target);
        // 日志帧不大于 `head` 的由适配器丢掉。
        early.forEach((frame, index) => {
            if (frame.type !== "status" || index >= staleUntil) take(target, frame);
        });
        if (resynced) queueWork(target, () => refreshAfterResync(target));
        await target.chain;
        afterChange(target);
        if (current !== target) return;
        painting.value = {...painting.value!, loaded: {events: snapshot.value.head}};
        captureUnread(target);
    }

    async function createSession(profile: string): Promise<string | null> {
        // 新建是用户的动作：还在读会话头的恢复让给它（`routing`），不在建好之后把“最近的会话”盖上来。
        routing += 1;
        // 建好之前用户去了别的会话：不抢界面。建好的空会话留在列表里。
        const started = generation;
        const created = await remote.create({profile, ...(deps.project === null ? {} : {project: deps.project})});
        if (!created.ok) {
            notice = agentText("conversation.createFailed", {code: created.code});
            bump();
            return null;
        }
        if (generation !== started) return null;
        const mode = draftMode;
        await openHere(created.value.sessionId, {keepDraft: sessionId.value === null});
        // 要建的 Profile 有模式才提交草稿的模式。`open` 已经把草稿的模式清了，所以先取出来。
        if (mode !== "normal" && profileHasModes(profile)) await setMode(mode);
        return created.value.sessionId;
    }

    /**
     * 正在建的会话，不论是新建命令、第一次发送还是加附件发起的。隐式的新建（`createOnce`）遇到它就等它、用它建出的会话：用户点了新建
     * 紧接着加附件或发话时不再建第二个（后建好的那个作废，附件跟着丢）；几个附件一起加也只建一个。`create` 没有幂等键：失败或结果未知
     * 不重试，免得多建，附件标失败，用户再加。
     */
    let creating: Promise<string | null> | null = null;
    function create(profile = MAIN_PROFILE): Promise<string | null> {
        const started: Promise<string | null> = createSession(profile).finally(() => {
            if (creating === started) creating = null;
        });
        creating = started;
        return started;
    }
    function createOnce(): Promise<string | null> {
        return creating ?? create();
    }

    const failedToOpen = (id: string): boolean => current?.id === id && current.failed !== null;
    /** 经函数读：`await` 之后 TypeScript 仍按之前的判断把 `current` 收窄成 null。 */
    const headerUnreadable = (): boolean => current?.headerUnreadable === true;

    /** 日志里的换模型记号；图标按此刻的模型表取，取不到就不画。 */
    function switchOfMark(data: unknown): ModelSwitchView | null {
        const mark = parseModelSwitchMark(data);
        return mark === null ? null : switchView(mark.from, mark.to, !mark.digest ? null : current?.owner?.plugin === BOT_OWNER_PLUGIN ? "bot" : "chat", originIcon(mark.to.key, deps.models() ?? [], deps.groups?.() ?? []));
    }

    async function restore(): Promise<void> {
        // 恢复期间用户又打开了别的会话（`open` 记了号，还在读会话头）：让给它，不恢复。
        const asked = routing;
        const id = await deps.recent.read();
        if (id === null || current !== null || asked !== routing || disposed) return;
        // 有归属的会话照常恢复：它就在消息视图里（编辑区页面的宿主经 `open` 交给消息视图，自己不开）。消息视图的宿主交给联系人的打开
        // 流程（`route`）：主对话的联系人不能用时它盖原因、不订阅。
        if (deps.route !== undefined) await deps.route(id, () => asked === routing && current === null && !disposed);
        else if (deps.owners?.elsewhere !== undefined) await open(id);
        else await openHere(id);
        // 记录里的会话不在了：显示未选择，不留一个打不开的。读不到会话头不等于不在了（服务端刚重启），记录留着。
        if (failedToOpen(id) && !headerUnreadable()) {
            closeCurrent();
            sessionId.value = null;
            deps.recent.write(null);
            bump();
        }
    }

    const commandId = (): string => deps.newId();

    /** 排队区的一条（conversation.md 输出 48）：别人排的带作者、只能取消；留着的带原因。 */
    function queuedView(target: Current, item: KernelQueued) {
        return {
            id: item.id,
            text: item.text,
            delivery: item.mode,
            ...(item.by === undefined ? {} : {author: authorOf(target, item.by), editable: false}),
            ...(item.state === "held" ? {held: {reason: heldReason(item, (ref) => deps.text.t(ref))}} : {}),
        };
    }

    /** 当前会话挂着的同步待处理事项数（不含异步提问与后代会话；conversation.md 输出 52）。 */
    const pendingSyncCount = (target: Current | null): number => (target === null ? 0 : target.transcript.pending().filter((item) => item.async !== true).length);

    /**
     * 待发的提醒排在话的后面（conversation.md 输出 51）：标签“提醒 · 来源”，只能取消。门关着、又没有运行时按留着画，计进“已暂停 N 条”，
     * “继续”与空着回车把它们送出去；有运行时下一次请求就会带上它们，不算留着。
     */
    function noticeViews(target: Current) {
        const held = target.transcript.wakeGateOpen() || target.transcript.run().status !== "idle" ? {} : {held: {reason: deps.text.t(agentText("conversation.held.notice"))}};
        return target.transcript.notices().map((notice: KernelNotice) => ({
            id: notice.id,
            text: notice.summary,
            delivery: "steer" as const,
            author: {label: deps.text.t(agentText("conversation.author.notice", {name: authorOf(target, notice.by).label})), icon: "i-lucide-bell"},
            editable: false,
            ...(notice.senderOnly ? {removable: false} : {}),
            ...held,
        }));
    }

    /** 停止的第二个选项（输出 49）：在跑、缓冲区里有用户自己的话时给出，条数是全部条数（用户的停止清空全部）。 */
    function stopClearingOf(target: Current | null): {readonly count: number} | null {
        if (target === null || target.transcript.run().status === "idle") return null;
        const queue = target.transcript.queue();
        return queue.some((item) => item.by === undefined) ? {count: queue.length} : null;
    }

    /** 发送结果未知：消息标出来，可以重发或移除，重发带上原来的附件。明确被拒：撤掉，文字与附件放回输入框，说明原因。 */
    function settleSend(target: Current, optimisticId: string, sent: PendingSend, result: {ok: boolean; code?: string; value?: {readonly replayed?: boolean; readonly value?: {readonly placement?: string; readonly runId?: string | null}}}): void {
        if (current !== target) return;
        if (result.ok) {
            // 与 kernel-transcript 的 `commandAccepted` 同口径：只有开启了新运行（`placement === "taken"` 且 `runId` 为字符串）才保留乐观消息等 `input` 帧；
            // 排进已有运行/待审批队列（`runId === null`）的撤掉乐观消息，交由排队区展示。若命中幂等重放且本地队列尚无此条（之前丢了实时帧），补拉一次快照同步。
            const payload = result.value?.value;
            const opened = payload?.placement === undefined ? typeof payload?.runId === "string" : payload.placement === "taken" && typeof payload.runId === "string";
            if (!opened) target.transcript.removeOptimistic(optimisticId);
            if (result.value?.replayed === true && !opened && !target.transcript.queue().some((item) => item.commandId === sent.commandId)) {
                queueWork(target, () => refreshAfterResync(target));
            }
            bump();
            return;
        }
        if (UNKNOWN_OUTCOME.has(result.code ?? "")) {
            // 在途重连后的快照或路径可能已确认这条入队/落盘：不再重新标成 unknown。
            if (!target.transcript.hasOptimistic(optimisticId) || target.transcript.queue().some((item) => item.commandId === sent.commandId)) {
                target.transcript.removeOptimistic(optimisticId);
                bump();
                return;
            }
            target.transcript.markOptimisticUnknown(optimisticId);
            unknownSends.set(optimisticId, sent);
        } else {
            target.transcript.removeOptimistic(optimisticId);
            const typed = sent.typed === undefined ? sent.input.text : sent.typed;
            if (typed !== null) setDraft(draftText === "" ? typed : `${draftText}\n${typed}`);
            sent.restore();
            const key = REJECT_KEYS[result.code as keyof typeof REJECT_KEYS];
            notice = key === undefined ? agentText("conversation.reject.other", {code: result.code ?? ""}) : agentText(key);
        }
        bump();
    }

    async function submit(text: string, delivery: "prompt" | "steer" | "followup"): Promise<void> {
        notice = null;
        setDraft("");
        bump();
        if (current === null && (await createOnce()) === null) {
            setDraft(text);
            bump();
            return;
        }
        const target = current!;
        const {attachments, restore} = takeAttachments(text);
        const input = attachments.length === 0 ? {text} : {text, attachments: [...attachments]};
        if (delivery === "prompt" && target.transcript.queue().some((item) => item.state === "held")) {
            await continueRun(target, {text, attachments, restore});
            return;
        }
        await deliver(target, input, delivery, text, restore);
    }

    /**
     * 发出一条话（`submit` 的后半段，也给插件命令的 `submit` 效果用）。`typed` 是被拒时放回输入框的文字，为 null 时不放回、只说明
     * （插件命令发的话不动输入框，conversation.md 输出 69）。
     */
    async function deliver(target: Current, input: PendingSend["input"], delivery: "prompt" | "steer" | "followup", typed: string | null, restore: () => void): Promise<void> {
        // 等批准或同步提问挂着时发话不算拒绝：统一以 followup 进排队，不带 settlePending，批完或答完后自动送到（conversation.md 输出 52）。
        // 所有发话路径统一走 send + 乐观消息 + settleSend：结果未知（断线、超时、重启）时保留消息、附件与重发按钮，同一 commandId 幂等重发，不静默丢话（输出 6、52）。
        const hasPendingSync = pendingSyncCount(target) > 0;
        const mode: "steer" | "followup" | undefined = hasPendingSync ? "followup" : delivery === "prompt" ? undefined : delivery;
        const id = commandId();
        const optimisticId = `optimistic-${id}`;
        target.transcript.addOptimistic({id: optimisticId, commandId: id, text: input.text, timestamp: deps.now(), queued: mode !== undefined});
        bump();
        const sent: PendingSend = {commandId: id, input, restore, typed, ...(mode === undefined ? {} : {mode})};
        settleSend(target, optimisticId, sent, await remote.send({sessionId: target.id, commandId: id, input, ...(mode === undefined ? {} : {mode})}));
    }

    /** 继续进行中（含两步之间）：头行的“继续”与发送键不可用（conversation.md 输出 50）。 */
    let continuing = false;

    /**
     * 有留着的话或中断的运行时的继续（conversation.md 输出 50 的表）。`typed` 是空闲时写了字回车的那句（连同它的附件），空着继续为 null。
     * 合并：用户留着的话（与写的字）合成一条走 `send{replaces}`；空着继续且用户留着的不到两条时走 `resume{keep}`；中断的运行先 `start`
     * 接着跑，再在这次运行里发。保留与按排队顺序：`resume{mode}`，写了字时 `send{release: mode}`。
     */
    async function continueRun(target: Current, typed: {readonly text: string; readonly attachments: readonly UploadedAttachment[]; restore(): void} | null): Promise<void> {
        if (continuing) {
            if (typed !== null) {
                setDraft(typed.text);
                typed.restore();
            }
            return;
        }
        continuing = true;
        bump();
        const fail = (code: string): void => {
            if (current !== target) return;
            if (typed !== null) {
                setDraft(draftText === "" ? typed.text : `${draftText}\n${typed.text}`);
                typed.restore();
            }
            notice = agentText("conversation.continue.failed", {code});
            bump();
        };
        try {
            const mode = deps.resumeMode();
            const idle = target.transcript.run().status === "idle";
            const input = typed === null ? null : typed.attachments.length === 0 ? {text: typed.text} : {text: typed.text, attachments: [...typed.attachments]};
            if (mode !== "merge" && input === null) {
                const done = await remote.resume({sessionId: target.id, commandId: commandId(), mode});
                if (!done.ok && done.code !== "nothing-to-resume") fail(done.code);
                return;
            }
            if (mode !== "merge" && input !== null) {
                // 写了字：与普通发送一样有乐观消息，结果未知时可以用同一个指令 id 重发（带上放行方式）。
                const id = commandId();
                const optimisticId = `optimistic-${id}`;
                target.transcript.addOptimistic({id: optimisticId, commandId: id, text: input.text, timestamp: deps.now(), queued: mode !== undefined});
                bump();
                const sent: PendingSend = {commandId: id, input, release: mode, typed: typed!.text, restore: typed!.restore};
                settleSend(target, optimisticId, sent, await remote.send({sessionId: target.id, commandId: id, input, release: mode}));
                return;
            }
            // 合并：中断的运行先接着跑（空闲时）；第二步之前它已被停止或已收口就不再发。
            if (idle && target.transcript.continuable() === "interrupted") {
                const started = await remote.start({sessionId: target.id, commandId: commandId()});
                if (!started.ok) {
                    fail(started.code);
                    return;
                }
                if (current !== target) return;
                // 按这次运行自己的结果判断，不看转录器的状态：`start` 的回应可能先于状态帧到达。
                const ended = await remote.runResult({sessionId: target.id, runId: started.value.value.runId});
                if (current !== target) return;
                if (!ended.ok || ended.value !== null || target.transcript.run().status === "stopping") {
                    if (typed !== null) {
                        setDraft(draftText === "" ? typed.text : `${draftText}\n${typed.text}`);
                        typed.restore();
                    }
                    notice = agentText("conversation.continue.stopped");
                    bump();
                    return;
                }
            }
            await sendMerged(target, typed, input);
        } finally {
            continuing = false;
            if (current === target) bump();
        }
    }

    /**
     * 没有留着的话时的继续：直接 `start`，接着跑中断或出错的那一轮。与 `continueRun` 共用 `continuing`：状态帧到达前的窗口里连点两次，
     * 第二次的 `start` 会得 `already-running`，那是自己刚发出的上一次，不能当成失败提示。
     * 被拒（只读、模型解析失败、已有运行在跑）时给原因，与留着的话那条路同一句；成功后状态帧自会把输入框换回原样。
     */
    async function startInterrupted(target: Current): Promise<void> {
        if (continuing) return;
        continuing = true;
        bump();
        try {
            const started = await remote.start({sessionId: target.id, commandId: commandId()});
            if (!started.ok && current === target) {
                notice = agentText("conversation.continue.failed", {code: started.code});
                bump();
            }
        } finally {
            continuing = false;
            if (current === target) bump();
        }
    }

    /** 合并的一条：用户留着的话（与写的字）合成；空着继续、用户留着的不到两条时只放行。`input-stale` 时按新的快照重新合成、再发一次。 */
    async function sendMerged(target: Current, typed: {readonly text: string; readonly attachments: readonly UploadedAttachment[]; restore(): void} | null, input: {readonly text: string; readonly attachments?: readonly UploadedAttachment[]} | null): Promise<void> {
        for (let attempt = 0; attempt < 2; attempt += 1) {
            const userHeld = target.transcript.queue().filter((item) => item.state === "held" && item.by === undefined);
            if (typed === null && userHeld.length < 2) {
                const resumed = await remote.resume({sessionId: target.id, commandId: commandId(), mode: "keep"});
                if (!resumed.ok && resumed.code !== "nothing-to-resume" && current === target) {
                    notice = agentText("conversation.continue.failed", {code: resumed.code});
                    bump();
                }
                return;
            }
            const merged = mergeHeld(userHeld.map((item) => ({id: item.id, edits: item.edits, text: item.text, attachments: (item.attachments ?? []) as unknown as readonly UploadedAttachment[]})), input);
            const id = commandId();
            const optimisticId = `optimistic-${id}`;
            target.transcript.addOptimistic({id: optimisticId, commandId: id, text: merged.input.text, timestamp: deps.now()});
            bump();
            const sent: PendingSend = {commandId: id, input: merged.input, ...(merged.replaces.length === 0 ? {} : {replaces: merged.replaces}), typed: typed?.text ?? null, restore: typed?.restore ?? (() => undefined)};
            const result = await remote.send({sessionId: target.id, commandId: id, input: merged.input, ...(sent.replaces === undefined ? {} : {replaces: sent.replaces})});
            // 留着的话在读到之后被改过或取消了：撤掉这条，按新的快照再合成一次（不重做 `start`）。
            if (!result.ok && result.code === "input-stale" && attempt === 0) {
                target.transcript.removeOptimistic(optimisticId);
                // 缓冲区按快照重取：改动的帧未必先于这次回应到达。快照只换会话级的状态（缓冲区、标题、设置），不动路径。
                const snapshot = await remote.snapshot({sessionId: target.id});
                if (current !== target) return;
                if (snapshot.ok) applySnapshot(target, snapshot.value);
                continue;
            }
            settleSend(target, optimisticId, sent, result);
            return;
        }
    }

    const countCompactions = (target: Current): number => target.transcript.messages().filter((message) => message.kind === "system" && message.source === "compaction").length;

    async function newCommand(): Promise<void> {
        setDraft("");
        uploads = new Map();
        bump();
        await create();
    }

    /** 结果未知时再来一次用同一个指令 id：服务端其实建好了的话交回同一个新会话，不多建（runtime.md 输出 37）。 */
    let pendingFork: {readonly session: string; readonly commandId: string} | null = null;
    async function forkCommand(): Promise<void> {
        const target = current;
        const typed = draftText;
        setDraft("");
        bump();
        if (target === null) {
            notice = agentText("conversation.compact.noSession");
            bump();
            return;
        }
        const id = pendingFork?.session === target.id ? pendingFork.commandId : commandId();
        pendingFork = {session: target.id, commandId: id};
        const result = await runBuiltin(target, "fork", "", id);
        if (result.ok) {
            pendingFork = null;
            if (current === target) await open((result.value as {readonly sessionId: string}).sessionId);
            return;
        }
        if (current !== target) return;
        if (UNKNOWN_OUTCOME.has(result.code)) {
            notice = agentText("conversation.fork.unknown");
        } else {
            pendingFork = null;
            setDraft(typed);
            notice = agentText("conversation.history.failed", {code: result.code});
        }
        bump();
    }

    async function renameCommand(title: string): Promise<void> {
        const target = current;
        if (target === null || title.trim() === "") {
            notice = agentText("conversation.renameCommand.needTitle");
            bump();
            return;
        }
        const typed = draftText;
        setDraft("");
        bump();
        const result = await runBuiltin(target, "rename", title.trim());
        if (!result.ok && current === target) {
            setDraft(typed);
            notice = agentText("conversation.history.failed", {code: result.code});
            bump();
        }
    }

    /** 手动压缩（docs/specs/agent/conversation.md 输出 20）：不新建会话，不发送文字，被拒时文字放回输入框。 */
    async function compactCommand(argsText: string): Promise<void> {
        const typed = argsText === "" ? "/compact" : `/compact ${argsText}`;
        const target = current;
        notice = null;
        if (target === null) {
            notice = agentText("conversation.compact.noSession");
            bump();
            return;
        }
        setDraft("");
        bump();
        const result = await runBuiltin(target, "compact", argsText);
        if (current !== target) return;
        if (result.ok) {
            // 运行中受理的在下一个边界做：给一句话，运行结束时收掉。
            // 回复到的时候运行可能已经结束：那就没有“下一步”可等，不挂说明。
            if ((result.value as {readonly scheduled: string}).scheduled === "next-boundary" && target.transcript.run().status !== "idle") {
                notice = agentText("conversation.compact.queued");
                queuedCompactNotice = notice;
                queuedCompactDividers = countCompactions(target);
            }
        } else if (UNKNOWN_OUTCOME.has(result.code)) {
            notice = agentText("conversation.compact.unknown");
        } else {
            setDraft(typed);
            const key = COMPACT_REJECT_KEYS[result.code as keyof typeof COMPACT_REJECT_KEYS];
            notice = key === undefined ? agentText("conversation.reject.other", {code: result.code}) : agentText(key);
        }
        bump();
    }

    /**
     * 重取开场与清空上下文（agent/conversation.md 输出 65、66）：不新建会话；受理后的线来自日志，成功不挂说明。结果未知时文字不放回，
     * 再执行一次用同一个指令 id（按会话与命令记），服务端其实受理过的就按受理记录重放，不会写第二条线。
     */
    let pendingContextCommand: {readonly session: string; readonly name: "reload" | "clear"; readonly commandId: string} | null = null;
    /**
     * `fromInput` 为假（状态栏提醒的动作）时不碰输入框：成功不清草稿，被拒也不把 `/reload` 放回去，只给与命令相同的通知文字
     * （输出 65、74）；输入框里正写着的话不受影响。结果未知时的说明按入口写（键入的让人再执行命令，点按钮的让人再点按钮）。
     * 两个入口共用 `pendingContextCommand`：点按钮结果未知后再键入 `/reload`（或反过来）复用同一个指令 id，服务端其实受理过的
     * 按受理记录重放，不写第二条线。交回“服务端受理了”与否：受理了动作才算做出去了。
     */
    async function contextCommand(name: "reload" | "clear", fromInput = true): Promise<boolean> {
        const target = current;
        notice = null;
        if (target === null) {
            notice = agentText(name === "reload" ? "conversation.reload.noSession" : "conversation.clear.noSession");
            bump();
            return false;
        }
        if (fromInput) setDraft("");
        bump();
        const reuse = pendingContextCommand !== null && pendingContextCommand.session === target.id && pendingContextCommand.name === name;
        const id = reuse ? pendingContextCommand!.commandId : commandId();
        pendingContextCommand = {session: target.id, name, commandId: id};
        const result = await runBuiltin(target, name, "", id);
        const unknown = !result.ok && UNKNOWN_OUTCOME.has(result.code);
        if (!unknown && pendingContextCommand?.commandId === id) pendingContextCommand = null;
        if (current !== target) return result.ok;
        if (result.ok) return true;
        if (unknown) {
            notice = agentText(name === "reload" ? (fromInput ? "conversation.reload.unknown" : "conversation.reload.unknownAction") : "conversation.clear.unknown");
        } else {
            if (fromInput) setDraft(`/${name}`);
            const keys = name === "reload" ? RELOAD_REJECT_KEYS : CLEAR_REJECT_KEYS;
            const key = keys[result.code as keyof typeof keys];
            notice = key === undefined ? agentText("conversation.history.failed", {code: result.code}) : agentText(key);
        }
        bump();
        return false;
    }

    /**
     * 状态栏提醒的动作在进行中（输出 74）：按“会话与提醒”记，不是宿主全局一个布尔：人设提醒的 id 在各 bot 之间相同，一个会话里的
     * 重新载入在飞着，不能让另一个会话的同 id 提醒显示忙碌、点击被吞。忙碌从点下去一直留到这条提醒从归属插件的数组里消失（重新读取
     * 之后人设对上了）；服务端不受理（被拒、结果未知）时马上放开；受理了而提醒一直不消失（又改了人设、检查没回来）到时限也放开，
     * 并说明没有生效。
     */
    interface ReminderBusy {
        readonly session: string;
        readonly owner: SessionOwner;
        readonly id: string;
        cancel: (() => void) | null;
    }
    const reminderBusy = new Map<string, ReminderBusy>();
    const busyKey = (session: string, id: string): string => `${session}\u0000${id}`;
    /** `reminderBusy` 不是响应式的：增减时碰一下，监视提醒消失的 `watch` 才重新读。 */
    const busyEpoch = ref(0);
    function settleBusy(entry: ReminderBusy): void {
        entry.cancel?.();
        if (reminderBusy.get(busyKey(entry.session, entry.id)) === entry) reminderBusy.delete(busyKey(entry.session, entry.id));
        busyEpoch.value += 1;
        bump();
    }
    async function actOnReminder(id: string): Promise<void> {
        const target = current;
        if (target === null || target.owner === null || target.owner === undefined) return;
        const key = busyKey(target.id, id);
        if (reminderBusy.has(key)) return;
        const reminder = remindersFor(target.owner, target.id).find((item) => item.id === id);
        if (reminder?.action === undefined) return;
        const entry: ReminderBusy = {session: target.id, owner: target.owner, id, cancel: null};
        reminderBusy.set(key, entry);
        busyEpoch.value += 1;
        bump();
        const accepted = await contextCommand("reload", false);
        // 等待期间提醒已经消失（或被限时放开）：不再有忙碌可言。
        if (reminderBusy.get(key) !== entry) return;
        if (!accepted || disposed) {
            settleBusy(entry);
            return;
        }
        entry.cancel = deps.schedule(() => {
            entry.cancel = null;
            if (reminderBusy.get(key) !== entry) return;
            settleBusy(entry);
            if (current?.id === entry.session) {
                notice = agentText("conversation.reload.noEffect");
                bump();
            }
        }, REMINDER_BUSY_LIMIT_MS);
    }
    /** 同一个提供者的同一个错误只记一次诊断（`remindersFor` 在计算里调用，流式输出每一块都会重算）；提供者恢复后再出错再记。 */
    const reportedReminderFailure = new Map<string, string>();
    /** 这一场聊天的提醒此刻有哪些；提供者抛错时记诊断、当作没有（提醒只是提示，不让对话打不开）。 */
    function remindersFor(owner: SessionOwner, sessionId: string): readonly OwnerReminder[] {
        if (deps.owners?.reminders === undefined) return [];
        const ownerKey = `${owner.plugin}\u0000${owner.id}\u0000${sessionId}`;
        try {
            const reminders = deps.owners.reminders(owner, sessionId);
            reportedReminderFailure.delete(ownerKey);
            return reminders;
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            if (reportedReminderFailure.get(ownerKey) !== message) {
                reportedReminderFailure.set(ownerKey, message);
                deps.report("conversation-reminders-failed", `reminders of ${owner.plugin}/${owner.id}: ${message}`);
            }
            return [];
        }
    }
    const remindersOf = (target: Current): readonly OwnerReminder[] => target.owner === null || target.owner === undefined ? [] : remindersFor(target.owner, target.id);

    /** `sessionId`：事项所在的会话（停靠区里后代的事项）；缺省是当前会话。 */
    async function resolveInput(id: string, resolution: PendingResolution, sessionId?: string): Promise<void> {
        const target = current;
        if (target === null) return;
        const session = sessionId ?? target.id;
        const request = session === target.id
            ? target.transcript.pending().find((item) => item.id === id)?.request
            : target.tree.find((child) => child.id === session)?.pending?.find((item) => item.id === id)?.request;
        const problem = await resolvePending({sessionId: session, id, request}, resolution, {remote, rememberRules: deps.rememberRules, newId: commandId, translate: (ref) => deps.text.t(ref)});
        if (problem !== null && current === target) {
            notice = problem;
            bump();
        }
    }

    const modeLabel = (mode: string): string => deps.text.t(AGENT_MODE_NAMES[mode as AgentMode]);
    /** 还没有会话时选的模式：建好会话、第一次发送之前提交，这样能先开 `plan` 再发第一条（modes.md 输出 7）。 */
    let draftMode: AgentMode = "normal";
    const modeOfCurrent = (target: Current | null): AgentMode => (target === null ? draftMode : ((target.transcript.meta()?.extensionSettings[AGENT_MODES_EXTENSION]?.mode ?? "normal") as AgentMode));

    /** 这个 Profile 有没有 Agent 模式：按目录判。控件、`/plan`、`/mode`、新建时提交草稿模式都经这里。 */
    const profileHasModes = (key: string | undefined): boolean => hasModes(key === undefined ? undefined : deps.profiles().find((entry) => entry.key === key));
    /** 这个会话（没有会话时是隐式新建的主创）有没有 Agent 模式。 */
    const modesAvailable = (target: Current | null): boolean => profileHasModes(target === null ? MAIN_PROFILE : (target.transcript.meta()?.profile ?? undefined));

    /**
     * 这个会话的内置命令（conversation.md 输出 68）：快照到了按快照里的宿主命令，加上会话档在浏览器里做的 `new`、`model`；没有会话或
     * 快照还没到时按档位照现有的名单。
     */
    function commandsOf(target: Current | null): readonly string[] {
        const owned = target !== null && target.owner !== null;
        if (target === null || target.slashCommands === null) return owned ? OWNED_COMMANDS : HOST_COMMANDS;
        const host = new Set(target.slashCommands.filter((item) => item.extension === null).map((item) => item.name));
        return BUILTIN_ORDER.filter((name) => host.has(name) || (!owned && BROWSER_COMMANDS.includes(name)));
    }

    /**
     * 在服务端执行一条内置命令（harness/runtime.md 输出 136）。宿主命令转交的内核拒绝（`slash-command-rejected` 带 `{code, detail}`）
     * 摊平成内核的码与详情，各命令照原来的码表说明（输出 20、30、65、66）。
     */
    async function runBuiltin(target: Current, name: string, argsText: string, id: string = commandId()): Promise<{readonly ok: true; readonly value: unknown} | {readonly ok: false; readonly code: string; readonly detail?: unknown}> {
        const result = await remote.runSlashCommand({sessionId: target.id, commandId: id, name, argsText});
        if (result.ok) return {ok: true, value: result.value.value.value};
        if (result.code === "slash-command-rejected") {
            const rejected = result.detail as {readonly code: string; readonly detail?: unknown};
            return {ok: false, code: rejected.code, ...(rejected.detail === undefined ? {} : {detail: rejected.detail})};
        }
        return {ok: false, code: result.code};
    }

    /** 切模式；交回切成了没有。控件、`/plan`、`/mode` 都经这里：没有模式的会话不发请求，提示原因。 */
    async function setMode(mode: AgentMode): Promise<boolean> {
        const target = current;
        if (!modesAvailable(target)) {
            notice = agentText("conversation.mode.unavailable");
            bump();
            return false;
        }
        if (target === null) {
            draftMode = mode;
            bump();
            return true;
        }
        const result = await remote.changeSettings({sessionId: target.id, commandId: commandId(), patch: {[AGENT_MODES_EXTENSION]: {mode}}});
        if (!result.ok && current === target) {
            // 目录说有模式、会话的装配里却没有（用户级 Profile 改了引用，会话还没重新装配）。
            notice = result.code === "unknown-extension" ? agentText("conversation.mode.unavailable") : agentText("conversation.reject.other", {code: result.code});
            bump();
        }
        return result.ok;
    }

    /** `/plan [文字]`：切到 `plan`，已在 `plan` 不动；带文字时切完发出去。没切成就不发（那句话是要在计划模式下处理的），文字留在输入框。 */
    async function planCommand(argsText: string): Promise<void> {
        const target = current;
        const text = argsText.trim();
        // 有会话时在服务端切（已在 `plan` 不动）；没有会话时记下模式，第一次发送时提交（modes.md 输出 12）。
        if (target !== null ? !(await modeResult(target, await runBuiltin(target, "plan", ""))) : !(await setMode("plan"))) return;
        // 切的这段时间用户去了别的会话：那句话是给原来那个会话的，不发到新会话里。
        if (text !== "" && current === target) await submit(text, "prompt");
    }

    /** `/mode [名字]`：只管 Agent 模式，接 key 与显示名；没写切下一种。 */
    async function modeCommand(argsText: string): Promise<void> {
        const target = current;
        if (target !== null) {
            const result = await runBuiltin(target, "mode", argsText.trim());
            if (!result.ok && result.code === "unknown-mode" && current === target) {
                setDraft(`/mode ${argsText.trim()}`);
                notice = agentText("conversation.mode.unknown", {options: ((result.detail as {readonly options?: readonly string[]} | undefined)?.options ?? []).join("、")});
                bump();
                return;
            }
            await modeResult(target, result);
            return;
        }
        // 没有会话时：先看隐式新建的主创有没有模式，没有就报“没有 Agent 模式”，不报名字不对（modes.md 输出 12）。
        if (!modesAvailable(current)) {
            await setMode(modeOfCurrent(current));
            return;
        }
        const name = argsText.trim();
        const index = MODE_OPTIONS.findIndex((option) => option.key === modeOfCurrent(current));
        const found = name === "" ? MODE_OPTIONS[(index + 1) % MODE_OPTIONS.length] : MODE_OPTIONS.find((option) => option.key === name || Object.values(AGENT_MODE_NAMES[option.key]).includes(name));
        if (found === undefined) {
            setDraft(`/mode ${name}`);
            notice = agentText("conversation.mode.unknown", {options: MODE_OPTIONS.map((option) => option.key).join("、")});
            bump();
            return;
        }
        await setMode(found.key);
    }

    /** 快照里插件扩展的命令（宿主命令另由 `commandsOf` 管）。 */
    function pluginCommandsOf(target: Current): readonly SlashCommandInfo[] {
        return (target.slashCommands ?? []).filter((item) => item.extension !== null);
    }

    /** 只重取命令清单（快照里的一个字段）；交回读到没有。 */
    async function refreshCommands(target: Current): Promise<boolean> {
        const snapshot = await remote.snapshot({sessionId: target.id});
        if (!snapshot.ok) return false;
        target.slashCommands = snapshot.value.slashCommands;
        bump();
        return true;
    }

    /**
     * 清单里没有的 `/名字`：先重取清单，期间再到的发送不处理；重取后有这条命令就执行，没有就照常发出；读不到清单时文字留在输入框并说明。
     */
    let refetchingCommands = false;
    async function retryWithFreshList(target: Current, name: string, argsText: string, text: string, delivery: "prompt" | "steer" | "followup"): Promise<void> {
        if (refetchingCommands) return;
        refetchingCommands = true;
        const typedDraft = draftText;
        try {
            const fresh = await refreshCommands(target);
            // 重取期间用户换了会话或改了草稿：这次回车作废，不发旧文字、不清新写的。
            if (current !== target || draftText !== typedDraft) return;
            if (!fresh) {
                notice = agentText("conversation.slash.listFailed");
                bump();
                return;
            }
            if (pluginCommandsOf(target).some((item) => item.name === name) || commandsOf(target).includes(name)) await run({type: "command.run", name, argsText});
            else await submit(text, delivery);
        } finally {
            refetchingCommands = false;
        }
    }

    /** 插件给的文字值里没写命名空间的文字引用补成所属插件（快照里的说明在服务端补过，交回的值与拒绝的文字在这里补）。 */
    const scopedText = (value: unknown, plugin: string | null): Text | null => {
        if (!isText(value)) return null;
        return isTextRef(value) && value.ns === undefined && plugin !== null ? {...value, ns: plugin} : value;
    };

    /** 结果未知后再执行同一条（同一会话、同名、同参数）用同一个指令 id；有了确定结果或换了会话之后不再沿用。 */
    let pendingPlugin: {readonly session: string; readonly name: string; readonly argsText: string; readonly commandId: string} | null = null;

    /** 执行插件的命令（conversation.md 输出 69）：像发送一样清空输入框，结果到了换掉“正在执行”的说明，界面效果只作用于发起的会话。 */
    async function pluginCommand(target: Current, name: string, argsText: string): Promise<void> {
        const plugin = pluginCommandsOf(target).find((item) => item.name === name)?.plugin ?? null;
        setDraft("");
        const running = agentText("conversation.slash.running", {name});
        notice = running;
        bump();
        const reuse = pendingPlugin !== null && pendingPlugin.session === target.id && pendingPlugin.name === name && pendingPlugin.argsText === argsText;
        const id = reuse ? pendingPlugin!.commandId : commandId();
        pendingPlugin = {session: target.id, name, argsText, commandId: id};
        const result = await remote.runSlashCommand({sessionId: target.id, commandId: id, name, argsText});
        const unknown = !result.ok && UNKNOWN_OUTCOME.has(result.code);
        if (!unknown && pendingPlugin?.commandId === id) pendingPlugin = null;
        // 用户已换到别的会话：说明与界面效果都丢掉。
        if (current !== target) return;
        // 说明被别的说明盖掉了就不再改。
        const show = (next: Text | null): void => {
            if (notice !== running) return;
            notice = next;
            bump();
        };
        if (!result.ok) {
            // 这个会话没有这条命令了、或所属插件停用了：清单旧了，重取。
            if (result.code === "unknown-slash-command" || result.code === "extension-revoked") void refreshCommands(target);
            if (result.code === "slash-command-rejected") {
                const text = scopedText((result.detail as {readonly text?: unknown}).text, plugin);
                show(text ?? agentText("conversation.slash.rejected", {name}));
                return;
            }
            const key = unknown ? "conversation.slash.outcomeUnknown" : SLASH_FAILURE_KEYS[result.code as keyof typeof SLASH_FAILURE_KEYS];
            // 表外的码：只读照通用的说明，其余写码（命令没有发送任何话，不说“发送失败”）。
            show(key !== undefined ? agentText(key, {name}) : result.code === "read-only" ? agentText("conversation.reject.readOnly") : agentText("conversation.history.failed", {code: result.code}));
            return;
        }
        const value: unknown = result.value.value.value;
        // 服务端已经核对过；这里兜底旧服务端与版本错开，读不懂时的说明同服务端交回失败码时一样，不记诊断。
        if (value !== null && value !== undefined && !isSlashEffect(value)) {
            show(agentText("conversation.slash.invalidOutput", {name}));
            return;
        }
        const later = result.value.value.written === "later" ? agentText("conversation.slash.later", {name}) : null;
        if (value === null || value === undefined) {
            show(later);
            return;
        }
        const effect = value as SlashEffect;
        switch (effect.kind) {
            case "notice":
                // `isSlashEffect` 已保证文字读得出（非空字符串、文字引用、有非空值的语言映射），这里不会得到 null。
                show(scopedText(effect.text, plugin));
                return;
            case "open-session":
                show(later);
                await open(effect.sessionId);
                return;
            case "submit":
                show(later);
                await deliver(target, {text: effect.text}, target.transcript.run().status === "idle" ? "prompt" : "steer", null, () => undefined);
                return;
        }
    }

    /** `/plan`、`/mode` 在服务端切换的结果：没切成时说明原因（同模式控件），交回切成了没有。 */
    async function modeResult(target: Current, result: {readonly ok: true} | {readonly ok: false; readonly code: string}): Promise<boolean> {
        if (result.ok || current !== target) return result.ok;
        // 会话的装配里没有模式扩展（用户级 Profile 改了引用，会话还没重新装配）。
        notice = result.code === "unknown-extension" ? agentText("conversation.mode.unavailable") : agentText("conversation.reject.other", {code: result.code});
        bump();
        return false;
    }

    async function changeSettings(patch: Readonly<Record<string, unknown>>): Promise<void> {
        const target = current;
        if (target === null) return;
        const result = await remote.changeSettings({sessionId: target.id, commandId: commandId(), patch: {core: patch as never}});
        if (!result.ok && current === target) {
            notice = agentText("conversation.reject.other", {code: result.code});
            bump();
        }
    }

    function messageText(id: string): string {
        const message = current?.transcript.messages().find((item) => item.id === id);
        if (message?.kind === "assistant") return message.text;
        if (message?.kind === "user") return message.blocks.flatMap((block) => (block.kind === "text" ? [block.text] : [])).join("\n");
        return "";
    }

    function toolText(id: string): string {
        for (const message of current?.transcript.messages() ?? []) {
            if (message.kind !== "assistant") continue;
            const call = message.toolCalls.find((item) => item.id === id);
            if (call !== undefined) return JSON.stringify({args: call.args, result: call.result?.text}, null, 2);
        }
        return "";
    }

    /**
     * 消息里的单数地址（`session://` 等）按这个会话与它此刻的 Profile 改写成全局地址，编辑器才打得开；工具结果记下的全局地址、
     * 别的方案原样。没有会话时原样。归属插件登记的单数地址按会话头的归属改写（resources.md 输出 22）；归属还没读到（`undefined`）与
     * 没有归属（`null`）都改写不了，原样交给编辑器，由它说明打不开。
     */
    function globalOf(address: string): string {
        const parsed = parseAddress(address);
        const session = sessionId.value;
        if (!parsed.ok || session === null) return address;
        if (deps.ownerRoots.has(parsed.address.scheme)) {
            const owned = ownerRootAddress(parsed.address.scheme, parsed.address.path, current?.owner ?? undefined, deps.ownerRoots);
            return owned?.ok === true ? owned.address : address;
        }
        // 会话头的快照还没到时不知道它的 Profile：`profile://` 不按缺省的 main 猜，原样交出去，编辑器说明打不开。
        const profile = current?.transcript.meta()?.profile ?? null;
        if (parsed.address.scheme === "profile" && profile === null) return address;
        return agentGlobalAddress(parsed.address.scheme, parsed.address.path, {sessionId: session, profile: profile ?? MAIN_PROFILE}) ?? address;
    }

    /**
     * 打开消息里的地址（引用与文件改动标签）。`project://` 指消息所属会话的作品：会话属于别的作品或没有作品时不打开、提示一句，
     * 不在窗口的作品里打开一个同路径的文件（docs/specs/agent/conversation.md 输出 58）。会话的作品要读会话头；读不到时照常打开。
     * `projects://<引用>/…` 写明了哪部作品，不看会话，见 `openProjectsLink`。
     */
    function openFromMessage(address: string): void {
        const target = globalOf(address);
        if (target.startsWith(PROJECTS_PREFIX)) {
            openProjectsLink(target);
            return;
        }
        const session = sessionId.value;
        if (session === null || deps.project === null || !target.startsWith("project://")) {
            deps.openAddress(target);
            return;
        }
        void remote.header({sessionId: session}).then((header) => {
            if (sessionId.value !== session) return;
            // 会话没有作品：它的 `project://` 在服务端也解析不了（`no-project`），不能拿窗口的作品顶替。
            if (header.ok && header.value.project !== deps.project) {
                notice = agentText(header.value.project === undefined ? "reference.noProject" : "reference.otherProject");
                bump();
                return;
            }
            // 读不到会话头：核对不了，照常交给编辑器（它按窗口的作品打开）。
            deps.openAddress(target);
        }).catch((error: unknown) => {
            deps.report("reference-open-failed", `header of session ${session}: ${error instanceof Error ? error.message : String(error)}`);
            if (sessionId.value === session) deps.openAddress(target);
        });
    }

    /**
     * 消息里的 `projects://<引用>/…`（旧会话的工具结果与回复里的链接，conversation.md 输出 58）：引用是本窗口作品的 id 或短名时按
     * `project://<余下>` 打开。链接写明了哪部作品，与消息属于哪个会话无关，所以不读会话头；递归进 `project://` 那条路会把别的作品的
     * 会话里指向本书的链接说成“属于另一部作品”。
     *
     * 引用只解一次百分号编码再比：展示器交出的是原文，模型也可能写编码过的。比较是精确相等、不转小写不规范化，因为服务端按引用解析
     * 项目也是精确相等，两边判定不能分叉。余下部分原样接到 `project://` 后，和现有的 `project://` 链接走同一条解码路径，不解第二次。
     */
    function openProjectsLink(target: string): void {
        if (deps.project === null) {
            notice = agentText("reference.projectLinkNeedsProject");
            bump();
            return;
        }
        const rest = target.slice(PROJECTS_PREFIX.length);
        const end = rest.search(/[/#?]/u);
        const reference = end === -1 ? rest : rest.slice(0, end);
        const path = end === -1 || rest[end] !== "/" ? "" : rest.slice(end + 1);
        // 只有作品的根、没有文件（`projects://雾港`、`projects://雾港/`，后面只跟 `#…`、`?…` 的也算）：没有对应的 `project://` 文件可开，原样交给编辑器。
        if (pathPart(path) === "") {
            deps.openAddress(target);
            return;
        }
        const decoded = decodeTarget(reference);
        if (decoded !== deps.project && decoded !== deps.projectName) {
            notice = agentText("reference.notThisProject");
            bump();
            return;
        }
        deps.openAddress(`project://${path}`);
    }

    function sessionProfile(): string | null {
        void revision.value;
        return current?.transcript.meta()?.profile ?? null;
    }

    const seesImages = computed((): boolean | null => {
        void revision.value;
        const model = (current?.transcript.meta()?.model ?? null) as {readonly ok?: boolean; readonly id?: string} | null;
        return model?.ok === true ? deps.models()?.find((item) => item.key === model.id)?.supportsImages ?? null : null;
    });

    function profileKey(): string {
        // `current` 与 transcript 不是响应式的：先读 `revision`，渲染函数与 computed 读它时，快照到了（meta 填上 Profile）会跟着重算。
        void revision.value;
        return current?.transcript.meta()?.profile ?? MAIN_PROFILE;
    }

    function act(action: AgentViewAction): void {
        void run(action).catch((error: unknown) => {
            deps.report("conversation-action-failed", `${action.type}: ${error instanceof Error ? error.message : String(error)}`);
        });
    }

    async function run(action: AgentViewAction): Promise<void> {
        const target = current;
        // 本插件登记在注册表里的入口（`request-entries.ts`）：补上当前会话再交出去。
        if (action.type === OPEN_REQUESTS_ACTION || action.type === OPEN_REQUEST_ACTION) {
            const request = (action.payload as {request?: unknown} | null | undefined)?.request;
            if (target !== null) deps.openRequests({sessionId: target.id, ...(typeof request === "number" ? {request} : {})});
            return;
        }
        switch (action.type) {
            case "history.loadPrevious":
                if (target !== null) await showEarlier(target);
                return;
            case "composer.draftChanged":
                draftText = action.text;
                // 原地改、版本不变：已挂着的输入框不重载（光标不跳），之后新挂的输入框（切场景、切模式）从这里取到最新的字。
                draft.text = action.text;
                // 编辑器对替用户填的那一句的回声不算用户打的字：不存，存着的草稿不动（conversation.md 输出 80）。
                if (action.text === transientText) return;
                transientText = null;
                noteDraft(action.text);
                return;
            // 第一屏的开场指令：换掉输入框里的文字，与在输入框里打的字一样存成草稿（conversation.md 输出 41）。
            // `transient` 的（教学替用户写的一句）只换输入框里的字，不存。
            case "composer.fill":
                if (action.transient === true) {
                    transientText = action.text;
                    setDraftSilently(action.text);
                } else {
                    transientText = null;
                    setDraft(action.text);
                }
                bump();
                return;
            case "composer.attachmentAdded":
                await startUpload(action.localId, action.file);
                return;
            case "composer.attachmentRetry": {
                const entry = uploads.get(action.localId);
                if (entry !== undefined) await startUpload(action.localId, entry.file);
                return;
            }
            case "composer.attachmentRemoved":
                uploads.delete(action.localId);
                bump();
                return;
            case "composer.commandHandled":
                setDraft("");
                bump();
                return;
            case "composer.submit": {
                // 以 `/名字` 开头、名字不在清单里：清单可能旧了，先重取再定执行还是发出（conversation.md 输出 69 最后一句）。
                const typed = SLASH_PREFIX.exec(action.text.trim());
                if (typed !== null && target !== null && !commandsOf(target).includes(typed[1]!) && !pluginCommandsOf(target).some((item) => item.name === typed[1])) {
                    await retryWithFreshList(target, typed[1]!, (typed[2] ?? "").trim(), action.text, action.delivery);
                    return;
                }
                await submit(action.text, action.delivery);
                return;
            }
            case "command.run":
                // 插件的命令（conversation.md 输出 69）。
                if (current !== null && pluginCommandsOf(current).some((item) => item.name === action.name)) {
                    await pluginCommand(current, action.name, action.argsText);
                    return;
                }
                // 有会话时只做它清单里的命令（输入框也只列这些；这里再挡一次，免得别处发来的 `/new`、`/fork` 改写 bot 的会话）。没有会话时
                // 各命令自己处理：`/new`、`/model` 照常，`/plan`、`/mode` 记下模式，其余说明还没有对话（conversation.md 输出 68）。
                if (current !== null && !commandsOf(current).includes(action.name)) return;
                if (action.name === "compact") await compactCommand(action.argsText);
                else if (action.name === "reload") await contextCommand("reload");
                else if (action.name === "clear") await contextCommand("clear");
                else if (action.name === "new") await newCommand();
                else if (action.name === "fork") await forkCommand();
                else if (action.name === "rename") await renameCommand(action.argsText);
                else if (action.name === "plan") await planCommand(action.argsText);
                else if (action.name === "mode") await modeCommand(action.argsText);
                return;
            case "composer.stop":
            case "input.cancelRun":
                if (target === null) return;
                stopRequestedAt = deps.now();
                bump();
                {
                    // 待发消息留着（开发者 2026-11-05 定）；“停止并清空”不留，用户自己的话由 `processFrame` 在内核真的清掉时还回输入框（输出 49）。
                    const clearing = action.type === "composer.stop" && action.clearQueue === true;
                    // 标记按这次点击的指令 id 记：连点两次各收各的，后一次没停下不会收掉前一次的。
                    const id = commandId();
                    if (clearing) target.clearing.add(id);
                    const stopped = await remote.abort({sessionId: target.id, commandId: id, ...(clearing ? {} : {keepQueue: true})});
                    // 受理了的由 `commandAccepted` 帧收；没停下运行（空闲、已在收口）或调用失败：清空不会发生，不再等帧；
                    // 结果未知（连接断开）时也不还。
                    if (clearing && !(stopped.ok && stopped.value.value.aborted)) target.clearing.delete(id);
                }
                return;
            case "run.continue":
                if (target === null) return;
                // 有留着的话或待发的提醒：按恢复方式继续（输出 50、51）；只有提醒时最后都落到 `resume`，内核接着跑中断的那一轮或开一次运行，
                // 提醒随第一次请求带上（harness/runtime.md 输出 114）。只有中断的运行：照旧接着跑（输出 9）。
                if (target.transcript.queue().some((item) => item.state === "held") || target.transcript.notices().length > 0) await continueRun(target, null);
                else await startInterrupted(target);
                return;
            case "input.submit":
                await resolveInput(action.batchKey, action.resolutions as PendingResolution, action.sessionId);
                return;
            case "wizard.state":
                wizardState = action.state;
                return;
            case "dock.state":
                dockState = action.state;
                return;
            case "queued.remove":
                if (target === null) return;
                // 提醒与话在同一个排队区里，按 id 分开取消（conversation.md 输出 51）。
                if (target.transcript.notices().some((item) => item.id === action.id)) await remote.removeNotice({sessionId: target.id, commandId: commandId(), noticeId: action.id});
                else await remote.remove({sessionId: target.id, commandId: commandId(), inputId: action.id});
                return;
            case "queued.edit": {
                // 取出来就是取出来：从队列删掉、放进输入框，改了再发是一条新消息。输入框里已有的不丢，接在后面。
                const queued = target?.transcript.queue().find((item) => item.id === action.id);
                if (queued === undefined || target === null) return;
                const removed = await remote.remove({sessionId: target.id, commandId: commandId(), inputId: queued.id});
                if (!removed.ok) return;
                appendToDraft(queued.text);
                return;
            }
            case "message.resend": {
                const sent = unknownSends.get(action.messageId);
                if (sent === undefined || target === null) return;
                unknownSends.delete(action.messageId);
                target.transcript.markOptimisticPending(action.messageId);
                bump();
                settleSend(target, action.messageId, sent, await remote.send({sessionId: target.id, commandId: sent.commandId, input: sent.input, ...(sent.mode === undefined ? {} : {mode: sent.mode}), ...(sent.replaces === undefined ? {} : {replaces: sent.replaces}), ...(sent.release === undefined ? {} : {release: sent.release})}));
                return;
            }
            case "message.dismiss":
                unknownSends.delete(action.messageId);
                target?.transcript.removeOptimistic(action.messageId);
                bump();
                return;
            case "mode.set":
                await setMode(action.mode as AgentMode);
                return;
            case "approval.set":
                await changeSettings({approvalMode: action.mode});
                return;
            case "model.set":
                // 角色与跟随默认不算“用过的模型”。
                if (action.modelKey !== "" && roleOfReference(action.modelKey) === null) deps.picks?.used(action.modelKey);
                await changeSettings({model: action.modelKey === "" ? null : action.modelKey});
                return;
            case "model.star":
                deps.picks?.star(action.modelKey, action.starred);
                return;
            case "thinking.set":
                await changeSettings({effort: action.level});
                return;
            case "thinking.reset":
                await changeSettings({effort: null});
                return;
            case "message.editStart": {
                if (target === null || target.loading) return;
                const message = target.transcript.messages().find((item) => item.id === action.messageId);
                if (message?.kind !== "user") return;
                editing = {messageId: message.id, text: message.blocks.flatMap((block) => (block.kind === "text" ? [block.text] : [])).join(""), loading: false};
                bump();
                return;
            }
            case "message.editCancel":
                editing = null;
                bump();
                return;
            case "message.editSubmit": {
                // 受理了才退出编辑态：被拒时用户改的字还在编辑器里，说明也写清楚了。
                if (await rewriteHistory(action.messageId, "edit", action.text)) {
                    editing = null;
                    bump();
                }
                return;
            }
            case "message.retry":
                await rewriteHistory(action.messageId, "retry");
                return;
            case "message.branchFrom":
                await rewriteHistory(action.messageId, "branch");
                return;
            case "branch.switch":
                await switchBranch(action.messageId, action.direction);
                return;
            case "tree.refresh":
                await loadTree();
                return;
            case "tree.closed":
                closeTree();
                bump();
                return;
            case "tree.activate":
                await activateTreeNode(action.entryId);
                return;
            case "tree.copyId":
                deps.copy(action.entryId);
                return;
            case "context.refresh":
                await refreshInspection();
                return;
            case "context.closed":
                closeInspection();
                bump();
                return;
            case "systemPrompt.load":
                if (inspectionSystem !== null) inspectionPrompt = {text: inspectionSystem};
                bump();
                return;
            case "model.manage":
                deps.openSettings();
                return;
            case "session.create":
                await create(action.profileKey);
                return;
            case "session.select":
                await open(action.sessionId);
                return;
            case "session.rename":
                await remote.setTitle({sessionId: action.sessionId, commandId: commandId(), title: action.title});
                return;
            case "session.archive":
                await remote.archive({sessionId: action.sessionId, commandId: commandId(), archived: true});
                return;
            case "session.restore":
                await remote.archive({sessionId: action.sessionId, commandId: commandId(), archived: false});
                return;
            case "message.copy":
                deps.copy(messageText(action.messageId));
                return;
            case "tool.copy":
                deps.copy(toolText(action.toolCallId));
                return;
            case "reference.open":
                openFromMessage(action.target);
                return;
            case "menu.selected":
                if (action.trigger === "$") deps.skills.selected(action.id, profileKey());
                else if (action.trigger === ":") deps.stickerSelected?.(action.id);
                return;
            case "skill.open": {
                const address = deps.skills.address(action.name, profileKey());
                if (address !== null) deps.openAddress(address);
                else {
                    notice = agentText("skills.open.missing", {name: action.name});
                    bump();
                }
                return;
            }
            case "file.openDiff":
                openFromMessage(action.path);
                return;
            case "link.open":
                deps.openLink(action.href);
                return;
            case "reminder.act":
                await actOnReminder(action.id);
                return;
            case "availability.act": {
                const configCard = modelNotice(noticeInput());
                const runtimeCard = configCard === null ? activeRuntimeFault(target) : null;
                if (runtimeCard !== null && action.action === DISMISS_FAULT_ACTION && target?.faultedRun != null) {
                    const key = faultRunKey(target.id, target.faultedRun.runId);
                    dismissedFaultRuns.delete(key);
                    dismissedFaultRuns.add(key);
                    for (const oldest of dismissedFaultRuns) {
                        if (dismissedFaultRuns.size <= 64) break;
                        dismissedFaultRuns.delete(oldest);
                    }
                    target.faultedRun = {...target.faultedRun, dismissed: true};
                    bump();
                    return;
                }
                const activeCard = configCard ?? runtimeCard;
                if (activeCard !== null && action.action === activeCard.action.id) {
                    if (activeCard.action.id === CONNECT_MODEL_ACTION && deps.connectModel !== undefined) {
                        deps.connectModel();
                    } else if (activeCard.action.id === ENABLE_MODEL_ACTION && activeCard.enableReference !== undefined && deps.enableModel !== undefined) {
                        const enabled = await deps.enableModel(activeCard.enableReference);
                        if (!enabled) deps.openSettings(activeCard.target);
                    } else {
                        deps.openSettings(activeCard.target);
                    }
                }
                else if (action.action === "restore" && target !== null) await remote.archive({sessionId: target.id, commandId: commandId(), archived: false});
                else if (action.action === "retry" && target !== null) await open(target.id);
                return;
            }
            default:
                // 第二批的动作（编辑重发、分支、附件、命令）：视图的 `interaction` 已经关掉入口，这里不用处理。
                return;
        }
    }

    const pendingDeps: PendingViewDeps = {card: deps.approvalCard, translate: (ref) => deps.text.t(ref), preview: (id) => previews.get(id)};

    /** 这个会话自己的事项（同步的阻塞、异步的停靠），加上后代等用户的事项（停靠，标来源；conversation.md 输出 34）。 */
    function pendingViews(target: Current): PendingInputView[] {
        const settings = (target.transcript.meta()?.settings ?? {}) as {approvalMode?: string};
        // 路径到齐之前不给自己的事项：最近几轮里看着没答的，不代表全部，先答了会漏掉更早的。后代的事项另有推送，照给。
        const own = target.loading ? [] : target.transcript.pending().map((item) => pendingView(item, {...(item.async === true ? {async: true as const} : {}), ...(settings.approvalMode === undefined ? {} : {approvalMode: settings.approvalMode})}, pendingDeps));
        const descendants = target.tree.flatMap((child) => (child.pending ?? []).map((item) => pendingView(item, {source: {sessionId: child.id, name: child.name ?? deps.profiles().find((entry) => entry.key === child.profile)?.name ?? child.id, icon: child.profileIcon ?? "i-lucide-bot"}}, pendingDeps)));
        return [...own, ...descendants];
    }

    function faultFingerprintOf(target: Current): string {
        const meta = target.transcript.meta();
        const settings = (meta?.settings ?? {}) as {readonly model?: string | null};
        const model = (meta?.model ?? null) as {readonly ok?: boolean; readonly id?: string} | null;
        const modelId = model?.ok === true && typeof model.id === "string" ? model.id : "";
        const split = modelId === "" ? null : splitReference(modelId);
        const provider = split === null ? undefined : deps.providers()?.find((item) => item.id === split.provider);
        return `${settings.model ?? ""}\u0000${modelId}\u0000${provider?.connection ?? ""}\u0000${provider?.loginState ?? ""}`;
    }

    /** 当前会话不经角色、直接指定的模型引用（会话自身选了具体模型，或会话跟随默认且岗位在设置里直接指了 `model`）；走角色时为 null。 */
    function directModelReferenceOf(meta: ReturnType<KernelTranscript["meta"]> | undefined): string | null {
        const chosen = (meta?.settings as {readonly model?: string | null} | undefined)?.model ?? null;
        if (chosen !== null && chosen !== "") {
            return roleOfReference(chosen) === null ? chosen : null;
        }
        const override = meta?.profile == null || meta.profile === "" ? null : deps.profileModel?.(meta.profile) ?? null;
        if (override?.model !== undefined && override.model !== "") {
            return override.model;
        }
        return null;
    }

    function targetReferenceOf(meta: ReturnType<KernelTranscript["meta"]> | undefined, failure: ModelFailure | null): string | null {
        const chosen = (meta?.settings as {readonly model?: string | null} | undefined)?.model ?? null;
        if (chosen !== null && chosen !== "") {
            const role = roleOfReference(chosen);
            if (role === null) return chosen;
            return deps.roleModel?.(role) ?? (failure?.role === undefined ? null : deps.roleModel?.(failure.role) ?? null);
        }
        if (failure?.role !== undefined) {
            return deps.roleModel?.(failure.role) ?? null;
        }
        const override = meta?.profile == null || meta.profile === "" ? null : deps.profileModel?.(meta.profile) ?? null;
        if (override?.model !== undefined && override.model !== "") {
            return override.model;
        }
        const role = override?.role !== undefined && override.role !== ""
            ? override.role
            : deps.profiles().find((item) => item.key === meta?.profile)?.role ?? "main";
        return deps.roleModel?.(role) ?? null;
    }

    /** 按常用（标星）→ 最近用过 → 已绑定角色（主力/快速/深度）→ 其余可用内置模型，动态挑至多 2 个当前可直接发话的模型。 */
    function recommendAlternatives(options: {
        readonly excludeModels: ReadonlySet<string>;
        readonly excludeProvider?: string | null;
        readonly deprioritizeProvider?: string | null;
    }): ComposerModelAlternativeView[] {
        const providers = deps.providers();
        if (providers !== null && providers.length === 0) return [];
        const allModels = deps.models();
        if (allModels === null || allModels.length === 0) return [];
        const usable = allModels.filter((item) => (
            item.key !== ""
            && item.unavailable === undefined
            && !options.excludeModels.has(item.key)
            && (options.excludeProvider == null || item.groupId !== options.excludeProvider)
        ));
        if (usable.length === 0) return [];
        const byKey = new Map(usable.map((item) => [item.key, item] as const));
        const picks = deps.picks?.current();
        const roleBound = ["main", "fast", "deep"]
            .map((roleId) => deps.roleModel?.(roleId) ?? null)
            .filter((key): key is string => key !== null);
        const candidates: ComposerModelView[] = [];
        const seen = new Set<string>();
        const push = (key: string): void => {
            if (seen.has(key)) return;
            const found = byKey.get(key);
            if (found === undefined) return;
            seen.add(key);
            candidates.push(found);
        };
        for (const key of picks?.starred ?? []) push(key);
        for (const key of picks?.recent ?? []) push(key);
        for (const key of roleBound) push(key);
        for (const item of usable) push(item.key);
        const ordered = options.deprioritizeProvider == null
            ? candidates
            : [
                ...candidates.filter((item) => item.groupId !== options.deprioritizeProvider),
                ...candidates.filter((item) => item.groupId === options.deprioritizeProvider),
            ];
        const groups = deps.groups();
        return ordered.slice(0, 2).map((item) => {
            const icon = item.groupId === undefined ? undefined : groups.find((group) => group.id === item.groupId)?.icon;
            return {
                modelKey: item.key,
                label: item.label,
                ...(icon === undefined ? {} : {icon}),
            };
        });
    }

    /** 发话后遇到的运行时密钥被拒或额度用完：只要用户尚未换模型、尚未更新该服务商凭据也尚未确认外部恢复，就返回眉区数据。 */
    function activeRuntimeFault(target: Current | null): ModelNotice | null {
        if (target === null || target.loading) return null;
        const turnErr = target.transcript.turnError();
        if (turnErr === null || target.faultedRun === null || target.faultedRun.runId !== turnErr.runId) return null;
        if (target.faultedRun.dismissed === true) return null;
        if (target.faultedRun.fingerprint !== faultFingerprintOf(target)) return null;
        const meta = target.transcript.meta();
        const resolved = (meta?.model ?? null) as {readonly ok?: boolean; readonly id?: string} | null;
        const modelId = resolved?.ok === true && typeof resolved.id === "string" ? resolved.id : null;
        return runtimeModelFault({
            cause: turnErr.cause,
            modelId,
            providers: deps.providers(),
            text: deps.text,
        });
    }

    /** 提示卡的输入（model-notice.ts）：组上下文与处理按钮按同一份算。 */
    const noticeInput = (): ModelNoticeInput => {
        const meta = current?.transcript.meta();
        const model = (meta?.model ?? null) as ({readonly ok: boolean} & Partial<ModelFailure>) | null;
        const failure = model === null || model.ok ? null : {code: model.code ?? "no-model", ...(model.role === undefined ? {} : {role: model.role}), ...(model.provider === undefined ? {} : {provider: model.provider})};
        const directRef = failure?.role !== undefined ? null : directModelReferenceOf(meta);
        const targetReference = targetReferenceOf(meta, failure);
        const roles = deps.roles() ?? [];
        return {
            session: current !== null && meta !== undefined,
            failure,
            providers: deps.providers(),
            roleName: (role) => {
                const found = roles.find((item) => item.key === roleReference(role));
                return found === undefined ? null : deps.text.t(found.name);
            },
            profileName: deps.profiles().find((item) => item.key === meta?.profile)?.name ?? meta?.profile ?? "",
            modelName: directRef === null ? null : deps.models()?.find((item) => item.key === directRef)?.label ?? deps.lookupModel?.(directRef)?.name ?? directRef,
            targetReference,
            ...(deps.lookupModel === undefined ? {} : {lookupModel: deps.lookupModel}),
            text: deps.text,
        };
    };

    const ctx = computed<AgentConversationContext>(() => {
        void revision.value;
        const now = nowValue.value;
        const target = current;
        const meta = target?.transcript.meta();
        const profile = deps.profiles().find((item) => item.key === meta?.profile);
        // bot 档：当前会话有归属（还没读到时也按这一档，最严）。
        const owned = target !== null && target.owner !== null;
        const identity = target?.owner === null || target?.owner === undefined ? null : deps.owners?.identity(target.owner) ?? null;
        const model = (meta?.model ?? null) as {ok: true; id: string; contextWindow: number; efforts: readonly string[]; reasoning?: ModelReasoning; effectiveEffort?: string | null; effortSource?: EffortSource | null; role?: string; defaultEffort?: string} | ({ok: false} & ModelFailure) | null;
        const messages = target?.transcript.messages() ?? [];
        const from = target === null ? 0 : visibleFrom(target, messages);
        const usage = target?.transcript.usage();
        const run = target?.transcript.run();
        // 归属插件的提醒（输出 74）：运行中照常显示、动作禁用（重新载入在运行中会被拒，与 /reload 一致）；动作在进行中时显示忙碌。
        const hostReminders = target === null ? [] : remindersOf(target).map((item): HostReminderView => ({
            id: item.id,
            text: item.text,
            ...(item.action === undefined ? {} : {action: {label: item.action.label, ...(run !== undefined && run.status !== "idle" ? {disabled: true} : {}), ...(reminderBusy.has(busyKey(target.id, item.id)) ? {busy: true} : {})}}),
        }));
        const warnCost = deps.warnCost();
        const models = deps.models();
        const settings = (meta?.settings ?? {}) as {model?: string | null; effort?: string | null; approvalMode?: string};
        /**
         * “跟随默认”会用哪个角色。正跟随着时看内核这次解析走到的（Profile 设置里改过角色的也算进去了；直接指定了模型的没有角色），
         * 会话自己选了模型时没有这次解析，取 Profile 声明的。
         */
        const profileOverride = meta?.profile == null || meta.profile === "" ? null : deps.profileModel?.(meta.profile) ?? null;
        const fallbackRole = profileOverride?.model !== undefined && profileOverride.model !== ""
            ? undefined
            : profileOverride?.role !== undefined && profileOverride.role !== ""
                ? profileOverride.role
                : profile?.role ?? "main";
        const followed = (settings.model ?? null) === null && model?.ok === true ? model.role : fallbackRole;
        const defaultRole = followed === undefined ? null : roleReference(followed);
        const rawRoles = deps.roles() ?? [];
        const resolvedRoleNames = rawRoles.map((role) => deps.text.t(role.name));
        const builtinNames = new Set(rawRoles.filter((role) => role.builtin === true).map((role, index) => resolvedRoleNames[rawRoles.indexOf(role)]!.trim()).filter((name) => name !== ""));
        const collidingNames = new Set(rawRoles.filter((role) => role.builtin === false).map((role) => resolvedRoleNames[rawRoles.indexOf(role)]!.trim()).filter((name) => name !== "" && builtinNames.has(name)));
        const roles = rawRoles.map((role, index): ComposerRoleView => {
            const name = resolvedRoleNames[index]!;
            const tag = role.builtin !== undefined && collidingNames.has(name.trim()) ? deps.text.t(modelsText(role.builtin ? "roles.builtinTag" : "roles.customTag")) : undefined;
            return {
                key: role.key,
                name,
                axis: role.axis,
                modelLabel: role.modelLabel,
                ...(role.followingMain ? {followingMain: true} : {}),
                ...(role.status === "ok" ? {} : {unavailable: deps.text.t(agentText(ROLE_STATUS_KEYS[role.status]))}),
                ...(role.icon === undefined ? {} : {icon: role.icon}),
                ...(role.modelIcon === undefined ? {} : {modelIcon: role.modelIcon}),
                effort: role.effort,
                ...(role.description === undefined ? {} : {description: deps.text.t(role.description)}),
                ...(role.key === defaultRole ? {isDefault: true} : {}),
                ...(tag === undefined ? {} : {tag}),
            };
        });
        /**
         * 模型能力提示（conversation.md 输出 32）：`ready` 时的 `message` 不拦发送。模型列表是懒取的、只有可用的模型，查不到时不说：
         * 用不了的情况上面已经按 `profile-unavailable` 说了。
         */
        const modelGapMessage = (): string => {
            if (profile?.modelNeeds === undefined || model === null || !model.ok) return "";
            const found = models?.find((candidate) => candidate.key === model.id);
            if (found === undefined) return "";
            return modelNeedsText(profile.modelNeeds, {vision: found.supportsImages, reasoning: found.reasoning ?? false, contextWindow: found.contextWindow ?? null}, deps.text);
        };
        const currentNoticeInput = noticeInput();
        const modelCard = modelNotice(currentNoticeInput);
        const configAlternatives = modelCard === null ? [] : recommendAlternatives({
            excludeModels: new Set([
                ...(settings.model != null && settings.model !== "" ? [settings.model] : []),
                ...(currentNoticeInput.targetReference != null ? [currentNoticeInput.targetReference] : []),
            ]),
            excludeProvider: currentNoticeInput.failure?.code === "no-credentials" ? currentNoticeInput.failure.provider ?? null : null,
        });
        // 快照或归属还没到：加载中（归属没读到时档位按最严的一档，这时画不出可操作的东西）。
        const availability = target !== null && (target.loading || target.owner === undefined) && target.failed === null
            ? {status: "loading" as const, message: "", actions: []}
            : target?.failed !== null && target?.failed !== undefined
            ? {status: "load-error" as const, message: deps.text.t(agentText("conversation.openFailed", {code: target.failed.code})), actions: [{id: "retry", label: deps.text.t(agentText("conversation.retry"))}]}
            : meta?.archived === true
                ? {status: "archived" as const, message: deps.text.t(agentText("conversation.archived")), actions: [{id: "restore", label: deps.text.t(agentText("conversation.restore"))}]}
                : modelCard !== null
                    ? {
                        status: "profile-unavailable" as const,
                        ...(modelCard.tone === undefined ? {} : {tone: modelCard.tone}),
                        title: modelCard.title,
                        message: modelCard.message,
                        icon: modelCard.icon,
                        actions: [modelCard.action],
                        ...(configAlternatives.length === 0 ? {} : {alternatives: configAlternatives}),
                    }
                    : {status: "ready" as const, message: modelGapMessage(), actions: []};
        const runtimeCard = availability.status === "ready" ? activeRuntimeFault(target ?? null) : null;
        const runtimeCause = target === null || target.loading ? null : target.transcript.turnError()?.cause ?? null;
        const runtimeSplit = model?.ok === true ? splitReference(model.id) : null;
        const runtimeAlternatives = runtimeCard === null ? [] : recommendAlternatives({
            excludeModels: new Set([
                ...(model?.ok === true ? [model.id] : []),
                ...(settings.model != null && settings.model !== "" ? [settings.model] : []),
            ]),
            excludeProvider: runtimeCause?.kind === "auth" ? runtimeSplit?.provider ?? null : null,
            deprioritizeProvider: runtimeCause?.kind === "quota" ? runtimeSplit?.provider ?? null : null,
        });
        const composerFault: ComposerModelFaultView | null = runtimeCard === null ? null : {
            ...(runtimeCard.tone === undefined ? {} : {tone: runtimeCard.tone}),
            title: runtimeCard.title,
            message: runtimeCard.message,
            icon: runtimeCard.icon,
            actions: [runtimeCard.action, ...(runtimeCard.dismissAction === undefined ? [] : [runtimeCard.dismissAction])],
            ...(runtimeAlternatives.length === 0 ? {} : {alternatives: runtimeAlternatives}),
        };
        return createAgentContext({
            session: target === null || meta === undefined ? null : {
                id: target.id,
                // 归属 Bot 的身份名已就绪时直接保持显示，切换同一位 Bot 的主/副聊天期间不闪回“正在加载…”导致头部按钮右移抖动（C2）。
                title: identity?.name ?? (target.loading ? deps.text.t(agentText("conversation.loading")) : meta.title ?? ""),
                ...(identity?.avatar === undefined ? {} : {avatar: identity.avatar}),
                // 第一屏读 identity，不读 title：联系人读不到时 title 回落成会话自己的标题（agent/conversation 输出 75）。
                ...(identity === null ? {} : {identity: {name: identity.name, ...(identity.avatar === undefined ? {} : {avatar: identity.avatar})}}),
                summary: meta.description ?? "",
                // 目录读到了才给显示名；没读到（晚到、读失败、岗位已删）给空串，视图的角色行回落“助手”，不露出原始 key。
                profileName: profile?.name ?? "",
                profileIcon: profile?.icon ?? "i-lucide-bot",
                archived: meta.archived,
                summaryState: "idle",
                // 祖先从父会话起交回，面包屑从根排起。
                // 根有归属（bot 的主对话）时写它的身份名，不写会话标题。
                ...(target.ancestors.length === 0 ? {} : {path: [...target.ancestors].reverse().map((item) => ({id: item.id, title: item.profile === null ? null : (item.owner === undefined ? null : deps.owners?.identity(item.owner)?.name) ?? item.title ?? "", ...(item.icon === undefined ? {} : {icon: item.icon})}))}),
            },
            availability,
            interaction: {canSend: true, continuing, stopClearing: stopClearingOf(target ?? null), canSteer: pendingSyncCount(target ?? null) === 0, canQueue: true, canAnswer: true, canStop: true, canChangeRuntime: target !== null, canChangeMode: true, canArchive: !owned, canRestore: !owned, canManageModels: true, canRegisterAttachments: true, triggers: [...HOST_TRIGGERS, ...(deps.triggers ?? [])], canInspectContext: target !== null, canOpenTree: !owned && target !== null, canMutateHistory: !owned && target !== null && !target.loading && meta?.archived !== true && meta?.readOnly === null, commands: commandsOf(target ?? null), slashCommands: target === undefined || target === null ? [] : pluginCommandsOf(target).map((item) => ({name: item.name, description: item.description ?? item.name, ...(item.argsHint === undefined ? {} : {argsHint: item.argsHint})})), placement: owned ? "dock" : "wizard", canCreate: !owned},
            run: run === undefined ? {} : {
                status: run.status,
                phase: run.phase === null ? "" : deps.text.t(agentText(PHASE_KEYS[run.phase])),
                startedAt: run.startedAt,
                retry: run.retry,
                ...(run.kind === null ? {} : {kind: run.kind}),
            },
            messages: visibleMessages(messages, from, owned),
            // 打开失败时说明与重试在 `availability` 里，这里不再画一行加载。
            history: target === null || target.failed !== null ? {hasMore: false, loading: false, error: null} : {hasMore: messages.length > 0 && (target.loading || from > 0), loading: messages.length > 0 && (target.loading || target.historyLoading), error: null},
            ...(target === null || target === undefined ? {} : {runSpans: target.transcript.runSpans()}),
            branches: target === null || target === undefined ? {} : branchesOf(target).views,
            editing,
            panels: {
                ...(inspection === null ? {} : {contextInspection: inspection}),
                ...(inspectionPrompt === null ? {} : {systemPrompt: inspectionPrompt}),
                ...(sessionTree === null ? {} : {sessionTree}),
            },
            pendingInputs: target === null || target === undefined ? [] : pendingViews(target),
            wizardState,
            dockState,
            activeCalls,
            ...(stopRequestedAt === null ? {} : {stopRequestedAt}),
            composer: {
                models: models === null ? [] : [{key: "", label: deps.text.t(agentText("conversation.followDefault")), supportsImages: false}, ...models, ...(settings.model !== null && settings.model !== undefined && !models.some((item) => item.key === settings.model) && !roles.some((item) => item.key === settings.model) ? [{key: settings.model, label: settings.model, supportsImages: false, unavailable: deps.text.t(agentText("conversation.model.unavailable"))}] : [])],
                roles,
                effectiveModel: model?.ok === true ? models?.find((item) => item.key === model.id)?.label ?? model.id : null,
                modelKey: settings.model ?? "",
                thinkingLevels: model?.ok === true ? [...model.efforts] : [],
                thinking: settings.effort ?? null,
                ...(model?.ok === true && model.reasoning !== undefined ? {effort: effortViewFor(model.reasoning, model.effectiveEffort ?? null, model.effortSource ?? null, followOf(model, roles))} : {}),
                groups: [...deps.groups()],
                ...(deps.picks === undefined ? {} : {handy: deps.picks.current()}),
                ...(deps.thinkingStyle === undefined ? {} : {thinkingStyle: deps.thinkingStyle()}),
                ...(deps.thinkingLush === undefined ? {} : {thinkingLush: deps.thinkingLush()}),
                approval: {options: [...APPROVAL_OPTIONS], value: shownApproval(settings.approvalMode)},
                // 按目录判 Profile 有没有模式；还没有会话时隐式新建的是主创。
                modes: !modesAvailable(target ?? null) ? [] : MODE_OPTIONS.map((option) => ({...option, label: modeLabel(option.key)})),
                mode: modeOfCurrent(target ?? null),
                resume: target === null || target.loading ? null : target.transcript.continuable(),
                queued: target === null || target === undefined ? [] : [...target.transcript.queue().map((item) => queuedView(target, item)), ...noticeViews(target)],
                draft,
                recall: target === null || target === undefined ? [] : recallOf(messages),
                attachments: [...uploads].map(([localId, entry]) => (entry.state === "ready"
                    ? {localId, state: "ready" as const, target: entry.uploaded!.uri}
                    : entry.state === "failed" ? {localId, state: "failed" as const, error: entry.error ?? ""} : {localId, state: "uploading" as const})),
                ...(composerFault === null ? {} : {fault: composerFault}),
                ...(notice !== null ? {notice} : {}),
            },
            usage: usage === undefined ? {} : {
                contextTokens: usage.context ?? 0,
                contextLimit: model?.ok === true && model.contextWindow > 0 ? model.contextWindow : null,
                totalTokens: usage.input + usage.output + usage.cacheRead + usage.cacheWrite,
                input: usage.input,
                output: usage.output,
                cacheRead: usage.cacheRead,
                cacheWrite: usage.cacheWrite,
                // 没有读写缓存的数据时不算：有的服务商不报缓存，写成 0% 会误导。
                cacheHitRate: usage.cacheRead + usage.cacheWrite === 0 ? null : usage.cacheRead / (usage.input + usage.cacheRead + usage.cacheWrite),
                lastCacheHitRate: usage.lastCacheHitRate,
                cost: usage.cost === 0 && usage.unpriced > 0 ? null : usage.cost,
                costState: warnCost > 0 && usage.cost >= warnCost ? "warned" : usage.unpriced > 0 ? "unpriced" : "ok",
            },
            now,
            ...(hostReminders.length === 0 ? {} : {reminders: hostReminders}),
            // 有归属的会话画按天与未读的线（agent/conversation.md 输出 55）；普通会话不给，画面不变。
            ...(target !== null && target.owner !== null && target.owner !== undefined ? {dividers: {day: true, unreadFrom: unreadMark?.sessionId === target.id ? unreadMark.from ?? null : null}} : {}),
        });
    });

    // 模型库的快照换了（绑定角色、设密钥、改模型）：当前会话解析到的模型可能跟着变。
    const stopWatchingModels = watch(() => deps.models(), () => {
        if (current !== null && !current.loading) void refreshModel(current);
        else modelEpoch += 1;
    }, {flush: "sync"});

    // 岗位设置里的默认模型或角色换了：同样重读当前会话解析到的模型（打开会话、无 Profile 会话或刚拿到首份快照填上 profile 时不额外重取）。
    const stopWatchingProfileModel = watch(() => {
        void revision.value;
        const id = current?.id ?? "";
        const profile = current?.transcript.meta()?.profile ?? "";
        const override = deps.profileModel?.(profile) ?? null;
        return {id, profile, model: override?.model ?? "", role: override?.role ?? ""};
    }, (now, was) => {
        if (was === undefined || now.id !== was.id || now.profile === "" || now.profile !== was.profile) return;
        if (now.model === was.model && now.role === was.role) return;
        if (current !== null && !current.loading) void refreshModel(current);
        else modelEpoch += 1;
    }, {flush: "sync"});

    // 当前会话不经角色、直接选了某个模型引用（含会话跟随默认但岗位在设置里直接指了模型）时，登记给选用数据，以便该模型被停用后仍能查到名字并支持一步重新启用。
    const stopWatchingDirectModel = watch(() => {
        void revision.value;
        return directModelReferenceOf(current?.transcript.meta());
    }, (directRef) => {
        deps.wantModelReference?.(directRef);
    }, {immediate: true, flush: "sync"});

    let borrowers = 0;
    let cancelRelease: (() => void) | null = null;

    const owner = computed(() => {
        void revision.value;
        return current === null ? null : current.owner;
    });

    const rootOwner = computed((): SessionOwner | null => {
        void revision.value;
        if (current === null) return null;
        return current.owner ?? current.ancestors.at(-1)?.owner ?? null;
    });

    const ownedTree = computed((): boolean | "pending" | undefined => {
        void revision.value;
        if (current === null) return false;
        if (current.owner !== null && current.owner !== undefined) return true;
        // 归属只在树根上：祖先链最后一个就是根，读到它有归属，不必等自己的会话头。
        if (current.ancestors.at(-1)?.owner !== undefined) return true;
        if (current.owner === null && current.ancestorsRead) return false;
        return current.loading && current.failed === null && deps.owners?.child?.(current.id) === true ? "pending" : undefined;
    });

    // 联系人的“看到”晚到（开会话时联系人还没读到、未读还没数完）：读到的那一刻同步拍下基线，不等下一次重算 ctx（见 `unreadMark`）。
    const stopWatchingSeen = watch(() => {
        const value = owner.value;
        const id = sessionId.value;
        return value === null || value === undefined || id === null ? null : seenOf(value, id);
    }, () => {
        if (current !== null) captureUnread(current);
    }, {flush: "sync"});

    // 提醒从归属插件的数组里消失（重新读取之后人设对上了、检查结果回来）：那一块的忙碌到此为止。提醒消失再出现算新的一次，不带着旧的忙碌。
    const stopWatchingReminders = watch(() => {
        void busyEpoch.value;
        return [...reminderBusy.values()].filter((entry) => !remindersFor(entry.owner, entry.session).some((item) => item.id === entry.id)).map((entry) => busyKey(entry.session, entry.id)).join("\u0001");
    }, (gone) => {
        if (gone === "") return;
        for (const key of gone.split("\u0001")) {
            const entry = reminderBusy.get(key);
            if (entry !== undefined) settleBusy(entry);
        }
    }, {flush: "sync"});

    return {
        ctx,
        sessionId,
        shownSeq,
        opened,
        owner,
        rootOwner,
        ownedTree,
        subagents,
        restore,
        open,
        create,
        act,
        profileKey,
        sessionProfile,
        turnCompleted: () => current?.transcript.turnCompleted() ?? true,
        seesImages,
        borrow() {
            borrowers += 1;
            cancelRelease?.();
            cancelRelease = null;
            // 归零期间取消了订阅：回来时重新打开同一个会话（归属从插件级的表里取，档位不变）。
            if (current === null && sessionId.value !== null) void openHere(sessionId.value, {reattach: true});
            let returned = false;
            return () => {
                if (returned) return;
                returned = true;
                borrowers -= 1;
                if (borrowers > 0 || disposed) return;
                cancelRelease = deps.schedule(() => {
                    cancelRelease = null;
                    if (borrowers === 0) {
                        // 只放开订阅，当前会话的记号留着。未提交的答案跟着事项走：还在等的话，回来时事项还在、答案也在。
                        const keptState = wizardState;
                        const keptDock = dockState;
                        const keptDraft = draftText;
                        closeCurrent();
                        wizardState = keptState;
                        dockState = keptDock;
                        draftText = keptDraft;
                    }
                }, RELEASE_DELAY_MS);
            };
        },
        detach() {
            routing += 1;
            const id = sessionId.value;
            if (id === null) return;
            generation += 1;
            keepUiState(id);
            flushDraft();
            // 没发的字已经存进这个会话的草稿：不带到之后打开的别的会话（`openHere` 只在从一个会话切走时清）。
            setDraftSilently("");
            uploads = new Map();
            closeCurrent();
            sessionId.value = null;
            shownSeq.value = 0;
            bump();
        },
        markOpened() {
            if (current === null || unreadMark?.sessionId !== current.id) return;
            unreadMark = {sessionId: current.id, baseline: null, from: undefined};
            captureUnread(current);
            bump();
        },
        painting,
        dispose() {
            flushDraft();
            disposed = true;
            stopWatchingModels();
            stopWatchingProfileModel();
            stopWatchingDirectModel();
            deps.wantModelReference?.(null);
            stopWatchingSeen();
            stopWatchingReminders();
            for (const entry of reminderBusy.values()) entry.cancel?.();
            reminderBusy.clear();
            generation += 1;
            cancelRelease?.();
            closeCurrent();
        },
    };
}
