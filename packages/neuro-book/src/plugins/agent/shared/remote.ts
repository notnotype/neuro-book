/**
 * 远程合同 `nbook.agent/sessions`（docs/specs/agent/sessions.md“输入与前置条件”与输出 2、3、7–11）：窗口经它建会话、发指令、
 * 读日志、订阅帧。版本 1，服务端提供，只给浏览器调用。
 *
 * 从浏览器来的输入在这里按结构校验（用户的话、附件、提问的回答、设置补丁），只有 Profile 自己定义的 `payload`、`data`
 * 是自由 JSON；服务端交出的结构（事件、快照、预览）用 `Type.Unsafe` 带上内核的类型、schema 只核对是对象，形状由内核产生。
 * 业务失败码按指令取内核的码表（`commandErrors`），各码的详情 schema 照内核的 `CommandErrorDetails`，没有详情的码不收详情；
 * 打开会话遇到的存储码带可选的详情对象；通道保留的码不进这张表。
 */

import {Type} from "typebox";
import type {Static, TSchema} from "typebox";

import {defineRemoteService} from "@notnotype/nb-runtime/remote";

import {commandErrors, slashCommandErrors, storageErrors} from "@notnotype/nb-harness/kernel/contracts";
import type {BranchPoint, CommandErrorDetails, CommandMap, JsonValue, SlashCommandErrorDetails, SlashCommandValue, CommandName, Diagnostic, HostOnlyCommand, DiagnosticLevel, DeltaFrame, Frame, InputFate, InputMode, LogEvent, PendingNotice, PreviewResult, RewindTarget, TreeNode, RunResult, RunStatus, SessionHeader, SessionIndexEntry, SessionSnapshot} from "@notnotype/nb-harness/kernel/contracts";
import type {FilePreview} from "@notnotype/nb-harness/kit/shapes";

import {RulesSchema} from "./permissions";
import type {ProfileEntry, ToolCatalogEntry} from "./contracts";
import type {SkillEntry, SkillInitPlan} from "./skills";
import type {AncestorItem, CommandStatus, JobItem, TreeItem} from "./subagents";

/** `taskId` 的格式：UUID（小写或大写都行）。服务入口按同一个格式校验（contracts.ts 重新导出）。 */
export const TASK_ID = "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$";

const object = <T>() => Type.Unsafe<T>(Type.Object({}, {additionalProperties: true}));
const Nullable = <S extends TSchema>(schema: S) => Type.Union([schema, Type.Null()]);

/** 存储与打开会话的失败：详情是可选的对象（`StorageResult` 的 `detail`）。 */
const Detail = Type.Union([Type.Undefined(), Type.Record(Type.String(), Type.Unknown())]);
const NoDetail = Type.Undefined();

/** 指令失败码的详情，照内核的 `CommandErrorDetails` 逐个写；下面的类型核对保证内核交出的详情过得了它。 */
const RejectionParams = Type.Optional(Type.Record(Type.String(), Type.Union([Type.String(), Type.Number(), Type.Boolean()])));
const COMMAND_DETAILS = {
    "input-rejected": Type.Object({code: Type.String(), params: RejectionParams, by: Type.String()}, {additionalProperties: false}),
    "already-answered": Type.Object({by: Type.String(), decision: Type.String()}, {additionalProperties: false}),
    "invalid-value": Type.Object({extension: Type.String(), key: Type.String(), message: Type.String()}, {additionalProperties: false}),
    "unknown-key": Type.Object({extension: Type.String(), key: Type.String()}, {additionalProperties: false}),
    "already-running": Type.Object({runId: Type.String()}, {additionalProperties: false}),
    running: Type.Object({runId: Type.String()}, {additionalProperties: false}),
    "dependency-missing": Type.Object({extension: Type.String(), dependency: Type.String()}, {additionalProperties: false}),
    "nothing-to-release": Type.Object({ids: Type.Array(Type.String())}, {additionalProperties: false}),
} as const;
type DetailCode = keyof typeof COMMAND_DETAILS;

/** 打开会话会遇到的码（存储的码，加上宿主打开时抛错的 `open-failed`）。 */
const OPEN_CODES = [...storageErrors, "open-failed"] as const;
type OpenCode = (typeof OPEN_CODES)[number];

function errorsOf<const Codes extends readonly string[]>(codes: Codes): {readonly [Code in Codes[number]]: typeof Detail} {
    return Object.fromEntries(codes.map((code) => [code, Detail])) as {readonly [Code in Codes[number]]: typeof Detail};
}

/**
 * 指令的失败码表：内核的码按 `COMMAND_DETAILS` 给详情、没列的不收详情；打开会话的码收可选的对象。同一个码两边都有（`log-broken`、
 * `session-closed` 这类）时按打开会话的收：指令可能在打开那一步就失败（例如打开时恢复批写不下），那时带存储给的详情。
 */
function commandErrorsOf<const Codes extends readonly string[]>(codes: Codes) {
    const table: Record<string, TSchema> = {};
    const opening = new Set<string>(OPEN_CODES);
    for (const code of codes) table[code] = code in COMMAND_DETAILS ? COMMAND_DETAILS[code as DetailCode] : opening.has(code) ? Detail : NoDetail;
    for (const code of OPEN_CODES) table[code] ??= Detail;
    return table as {readonly [Code in Codes[number] | OpenCode]: Code extends DetailCode ? (typeof COMMAND_DETAILS)[Code] : Code extends OpenCode ? typeof Detail : typeof NoDetail};
}

/** 自由的 JSON（Profile 定义的 `payload`、提问回答的 `data`、设置补丁的值）：经过 JSON 链路的本来就是 JSON。 */
const Json = Type.Unsafe<JsonValue>(Type.Unknown());
const SessionId = Type.String({minLength: 1});
const CommandId = Type.String({minLength: 1, maxLength: 200});
const Offset = Type.Integer({minimum: 0});
const Attachment = Type.Object({
    kind: Type.Union([Type.Literal("image"), Type.Literal("file")]),
    uri: Type.String({minLength: 1}),
    name: Type.Optional(Type.String()),
    mime: Type.Optional(Type.String()),
    width: Type.Optional(Type.Integer({minimum: 0})),
    height: Type.Optional(Type.Integer({minimum: 0})),
    from: Type.Optional(Offset),
    to: Type.Optional(Offset),
}, {additionalProperties: false});
const Input = Type.Object({text: Type.String(), payload: Type.Optional(Json), attachments: Type.Optional(Type.Array(Attachment))}, {additionalProperties: false});
const Mode = Type.Unsafe<InputMode>(Type.Union([Type.Literal("steer"), Type.Literal("followup")]));

/** 放行出来的话怎么跑（harness/runtime.md 输出 105）。 */
const ReleaseMode = Type.Union([Type.Literal("keep"), Type.Literal("followups")]);

/** 各指令的参数（不含会话 id 与 `commandId`），逐个写字段：与内核的 `CommandMap` 由下面的类型核对锁住。 */
const commandArgs = {
    send: {
        input: Input,
        mode: Type.Optional(Mode),
        release: Type.Optional(ReleaseMode),
        replaces: Type.Optional(Type.Array(Type.Object({id: Type.String(), edits: Type.Integer({minimum: 0})}, {additionalProperties: false}))),
        /** 发话时一并以 `deny` 结算挂着的审批与提问（harness/runtime.md 输出 111；sessions.md 输出 27）。 */
        settlePending: Type.Optional(Type.Literal("deny")),
    },
    enqueue: {input: Input, mode: Mode},
    edit: {inputId: Type.String(), input: Input},
    remove: {inputId: Type.String()},
    /** 用户取消一条还没取走的提醒（harness/runtime.md 输出 112）；发提醒的 `notice` 只给宿主，不在这里。 */
    removeNotice: {noticeId: Type.String()},
    resolve: {
        id: Type.String(),
        decision: Type.Union([Type.Literal("allow"), Type.Literal("allow-session"), Type.Literal("deny"), Type.Literal("answer")]),
        answer: Type.Optional(Type.Object({text: Type.String(), data: Type.Optional(Json)}, {additionalProperties: false})),
        note: Type.Optional(Type.String()),
    },
    start: {},
    resume: {mode: Type.Optional(ReleaseMode)},
    release: {inputIds: Type.Array(Type.String())},
    abort: {keepQueue: Type.Optional(Type.Boolean()), runId: Type.Optional(Type.String())},
    rewind: {to: Nullable(Type.String()), resend: Type.Optional(Input)},
    switchBranch: {node: Type.String()},
    fork: {leaf: Type.Optional(Nullable(Type.String()))},
    compact: {requirement: Type.Optional(Type.String())},
    reload: {},
    clear: {},
    changeSettings: {patch: Type.Record(Type.String(), Type.Record(Type.String(), Json))},
    changeProfile: {profile: Type.String({minLength: 1})},
    setTitle: {title: Type.String()},
    archive: {archived: Type.Boolean()},
} as const;

/** 远程快照里的一条待发提醒：正文只给开头（sessions.md 输出 29），全文在取走之后经日志读；快照的大小因此有界。 */
export interface RemoteNotice {
    readonly id: string;
    readonly by: PendingNotice["by"];
    readonly key?: string;
    readonly wake: boolean;
    /** 只有发送方能撤回（后台任务的回执）。 */
    readonly senderOnly?: true;
    readonly queuedAt: number;
    readonly summary: string;
    /** 正文的 UTF-8 字节数。 */
    readonly bytes: number;
}
export type RemoteSessionSnapshot = Omit<SessionSnapshot, "notices"> & {readonly notices: readonly RemoteNotice[]};

/** 摘要至多多少个字符。 */
export const NOTICE_SUMMARY_CHARS = 200;

/** 提醒正文的开头，按字符（码点）截，不切开代理对；只走到第 200 个字符，不展开全文。 */
export function noticeSummary(text: string): string {
    let out = "";
    let taken = 0;
    for (const char of text) {
        if (taken === NOTICE_SUMMARY_CHARS) break;
        out += char;
        taken += 1;
    }
    return out;
}

export function remoteNotice(notice: PendingNotice): RemoteNotice {
    return {id: notice.id, by: notice.by, ...(notice.key === undefined ? {} : {key: notice.key}), wake: notice.wake, ...(notice.senderOnly === true ? {senderOnly: true as const} : {}), queuedAt: notice.queuedAt, summary: noticeSummary(notice.text), bytes: new TextEncoder().encode(notice.text).length};
}

/** 暴露给远程的指令：只给宿主的不进合同（harness/runtime.md 输出 72）。 */
export type RemoteCommandName = Exclude<CommandName, HostOnlyCommand>;

/**
 * 有归属的会话不改写历史、不换 Profile（sessions.md 输出 26）：`nbook.agent` 在进内核之前按会话头拒绝，码不在内核的表里，在这里补上。
 * 与句柄表的 `REFUSABLE_COMMANDS` 同一组；这里是浏览器也加载的合同，不引句柄表。
 */
const OWNED_REFUSED = new Set<RemoteCommandName>(["rewind", "switchBranch", "archive", "changeProfile"]);
type OwnedRefused = "rewind" | "switchBranch" | "archive" | "changeProfile";
type RemoteErrorsOf<K extends RemoteCommandName> = K extends OwnedRefused ? readonly [...(typeof commandErrors)[K], "owned-session"] : (typeof commandErrors)[K];

type CommandMethods = {
    readonly [K in RemoteCommandName]: {
        readonly input: TSchema;
        readonly output: ReturnType<typeof object<{value: CommandMap[K]["value"]; seq: number; replayed: boolean}>>;
        readonly effect: "write";
        readonly errors: ReturnType<typeof commandErrorsOf<RemoteErrorsOf<K>>>;
    };
};

const commandMethods = Object.fromEntries((Object.keys(commandArgs) as RemoteCommandName[]).map((name) => [name, {
    input: Type.Object({sessionId: SessionId, commandId: CommandId, ...commandArgs[name]}, {additionalProperties: false}),
    output: object<unknown>(),
    effect: "write",
    errors: commandErrorsOf(OWNED_REFUSED.has(name) ? [...commandErrors[name], "owned-session"] : commandErrors[name]),
}])) as unknown as CommandMethods;

/**
 * 斜杠命令（harness/runtime.md 输出 136–138）：不是内核指令，码表另写。`running` 带运行的 id，`slash-command-rejected` 带命令给的
 * `{code, text?}` 或宿主命令转交的内核拒绝 `{code, detail?}`；打开会话的码同指令。
 */
const SLASH_DETAILS = {
    running: COMMAND_DETAILS.running,
    "slash-command-rejected": Type.Object({code: Type.String(), text: Type.Optional(Json), detail: Type.Optional(Json)}, {additionalProperties: false}),
} as const;
function slashErrors() {
    const table: Record<string, TSchema> = {};
    // 两边都有的码（`log-broken`、`session-closed`）按打开会话的收：命令可能在打开那一步就失败，那时带存储给的详情（同 `commandErrorsOf`）。
    const opening = new Set<string>(OPEN_CODES);
    for (const code of slashCommandErrors) table[code] = code in SLASH_DETAILS ? SLASH_DETAILS[code as keyof typeof SLASH_DETAILS] : opening.has(code) ? Detail : NoDetail;
    for (const code of OPEN_CODES) table[code] ??= Detail;
    return table as {readonly [Code in (typeof slashCommandErrors)[number] | OpenCode]: Code extends keyof typeof SLASH_DETAILS ? (typeof SLASH_DETAILS)[Code] : Code extends OpenCode ? typeof Detail : typeof NoDetail};
}
/** 参数的上限交给内核判（`args-too-large`，32 KiB）；这里只挡明显超出一条消息的。 */
const SLASH_ARGS_CHARS = 64 * 1024;

const BySession = {sessionId: SessionId};
const queryErrors = errorsOf(OPEN_CODES);
/** 单个结果编码后放不进一条消息（快照、运行结果这类不分页的）：明确失败，不让链路收到超过上限的消息（sessions.md 输出 9）。 */
const wholeErrors = errorsOf([...OPEN_CODES, "result-too-large"] as const);

/** 一条日志：放得下就是事件本身，太大就是占位，内容经 `eventChunk` 分段读（sessions.md 输出 9）。 */
export type LogItem = {readonly kind: "event"; readonly event: LogEvent} | {readonly kind: "oversized"; readonly seq: number; readonly type: string; readonly bytes: number};
export type PreviewItem = {readonly kind: "inline"; readonly preview: PreviewResult} | {readonly kind: "oversized"; readonly token: string; readonly bytes: number};

/** `root`：这个会话所在会话树的根（自己就是根时是自己），状态栏按根数“运行中”（sessions.md 输出 19）。 */
/** `held`：空闲、有只有用户能放行的留着的话（sessions.md 输出 15）。 */
export type ActivityItem = {readonly id: string; readonly state: "running" | "waiting" | "held"; readonly root: string};

/** `list` 的条目：会话头的调用方是会话时带 `parent`（sessions.md 输出 18）。 */
export type ListedSession = SessionIndexEntry & {readonly parent?: string};

/** `page` 一批缺省与至多几条，搜索词至多几个字符。 */
export const SESSION_PAGE_DEFAULT = 20;
export const SESSION_PAGE_MAX = 50;
export const SESSION_QUERY_CHARS = 200;

/** `page` 的条目（sessions.md 输出 34）：`updatedAt` 是自己与各级子会话里最近的活动，`hasTemps` 是有没有临时目录。 */
export type PagedSessionItem = Omit<ListedSession, "runs"> & {readonly updatedAt: number; readonly hasTemps: boolean};
export type SessionPage = {readonly items: readonly PagedSessionItem[]; readonly nextCursor: string | null; readonly total: number};

/** 后台命令输出的最后几行与 `status.json`（jobs.md 输出 10）。 */
export type JobTail = {readonly lines: readonly string[]; readonly status: CommandStatus | null};

const JobId = Type.String({pattern: "^job-[0-9a-f]{12}$"});

/** 审批预览（builtin-tools.md 输出 26）：按文件分组。 */
export type ApprovalPreview = FilePreview;
/** 放不进一条消息时和 `preview` 一样经 `previewChunk` 分段读。 */
export type ApprovalPreviewItem = {readonly kind: "inline"; readonly preview: ApprovalPreview} | {readonly kind: "oversized"; readonly token: string; readonly bytes: number};

/** `frames` 推的帧：日志帧用 `LogItem` 投影，其余照内核的帧。 */
export type RemoteFrame = {readonly type: "log"; readonly item: LogItem} | Exclude<Frame, {type: "log"}>;

const methods = {
    ...commandMethods,
    /** 执行一条斜杠命令；同一个 `commandId` 在会话打开期间有过确定结果的交回同一个结果（`replayed`）。 */
    runSlashCommand: {
        input: Type.Object({sessionId: SessionId, commandId: CommandId, name: Type.String({minLength: 1, maxLength: 64}), argsText: Type.String({maxLength: SLASH_ARGS_CHARS})}, {additionalProperties: false}),
        output: object<{value: SlashCommandValue; seq: number; replayed: boolean}>(),
        effect: "write",
        errors: slashErrors(),
    },
    list: {
        input: Type.Object({project: Type.Optional(Type.String()), archived: Type.Optional(Type.Boolean()), background: Type.Optional(Type.Boolean())}, {additionalProperties: false}),
        output: Type.Unsafe<readonly ListedSession[]>(Type.Array(Type.Object({}, {additionalProperties: true}))),
        effect: "read",
        errors: errorsOf(storageErrors),
    },
    /** 一批顶层会话，或按 `ids` 取摘要，或取 `tree` 所在的会话树（sessions.md 输出 34）。给 `ids`、`tree` 时别的字段不起作用，都给时按 `ids`。 */
    page: {
        input: Type.Object({
            project: Type.Optional(Type.String()),
            query: Type.Optional(Type.String({maxLength: SESSION_QUERY_CHARS})),
            cursor: Type.Optional(Type.String({maxLength: 400})),
            limit: Type.Optional(Type.Integer({minimum: 1, maximum: SESSION_PAGE_MAX})),
            ids: Type.Optional(Type.Array(SessionId, {maxItems: SESSION_PAGE_MAX})),
            tree: Type.Optional(SessionId),
        }, {additionalProperties: false}),
        output: Type.Unsafe<SessionPage>(Type.Object({}, {additionalProperties: true})),
        effect: "read",
        errors: errorsOf([...storageErrors, "invalid-cursor"] as const),
    },
    /** 祖先链，从父会话起；不受归档与作品范围过滤（subagents.md 输出 25）。 */
    ancestors: {input: Type.Object(BySession, {additionalProperties: false}), output: Type.Unsafe<readonly AncestorItem[]>(Type.Array(Type.Unknown())), effect: "read"},
    /** 全部后代与它们的进度（subagents.md 输出 21）：先订阅 `treeChanged` 再取。 */
    tree: {input: Type.Object(BySession, {additionalProperties: false}), output: Type.Unsafe<readonly TreeItem[]>(Type.Array(Type.Unknown())), effect: "read", errors: errorsOf(["result-too-large"] as const)},
    /** 这个会话启动、还在任务中心里的任务（jobs.md 输出 9）：先订阅 `jobsChanged` 再取。 */
    jobs: {input: Type.Object(BySession, {additionalProperties: false}), output: Type.Unsafe<readonly JobItem[]>(Type.Array(Type.Unknown())), effect: "read"},
    /** 后台命令输出的最后 `lines` 行（缺省 50），按文件读（jobs.md 输出 10）。 */
    jobTail: {
        input: Type.Object({...BySession, jobId: JobId, lines: Type.Optional(Type.Integer({minimum: 0, maximum: 200}))}, {additionalProperties: false}),
        output: object<JobTail>(),
        effect: "read",
        errors: errorsOf(["job-unknown"] as const),
    },
    /** 一次读多个后台命令的 `status.json`，读不到的是 null。 */
    jobStatuses: {
        input: Type.Object({...BySession, jobIds: Type.Array(JobId, {maxItems: 100})}, {additionalProperties: false}),
        output: Type.Unsafe<readonly (CommandStatus | null)[]>(Type.Array(Type.Unknown())),
        effect: "read",
    },
    /** 以用户的身份停这个会话启动的任何任务（jobs.md 输出 11）。 */
    killJob: {
        input: Type.Object({...BySession, jobId: JobId}, {additionalProperties: false}),
        output: Type.Object({outcome: Type.Union([Type.Literal("killed"), Type.Literal("already-ended")])}, {additionalProperties: false}),
        effect: "write",
        errors: errorsOf(["job-unknown", "stop-failed"] as const),
    },
    create: {
        input: Type.Object({profile: Type.String({minLength: 1}), initial: Type.Optional(Type.Unknown()), project: Type.Optional(Type.String())}, {additionalProperties: false}),
        output: Type.Object({sessionId: Type.String()}, {additionalProperties: false}),
        effect: "write",
        errors: errorsOf([...storageErrors, "profile-invalid", "invalid-initial", "open-failed"] as const),
    },
    snapshot: {input: Type.Object(BySession, {additionalProperties: false}), output: object<RemoteSessionSnapshot>(), effect: "read", errors: wholeErrors},
    /** 只读会话头、不打开会话（sessions.md 输出 28）：浏览器据此看归属定档位、决定打开到哪里（conversation.md 输出 52、53）。 */
    header: {input: Type.Object(BySession, {additionalProperties: false}), output: object<SessionHeader>(), effect: "read", errors: queryErrors},
    log: {
        input: Type.Object({...BySession, afterSeq: Type.Integer({minimum: 0}), limit: Type.Optional(Type.Integer({minimum: 1, maximum: 2000}))}, {additionalProperties: false}),
        output: object<{items: LogItem[]; head: number; more: boolean; through: number}>(),
        effect: "read",
        errors: queryErrors,
    },
    rewindTargets: {input: Type.Object(BySession, {additionalProperties: false}), output: Type.Unsafe<RewindTarget[]>(Type.Array(Type.Unknown())), effect: "read", errors: wholeErrors},
    /** 按页读路径：`from` 是从根数起的下标，下一页从交回的 `next` 读。 */
    path: {input: Type.Object({...BySession, leaf: Type.Optional(Nullable(Type.String())), from: Type.Optional(Type.Integer({minimum: 0}))}, {additionalProperties: false}), output: object<{items: LogItem[]; more: boolean; next: number}>(), effect: "read", errors: queryErrors},
    /** 从 `leaf`（缺省当前叶子）向根读一页，条目仍按路径正序；`limit` 缺省 128。`next` 是下一页的叶子，null 表示到根。 */
    pathPage: {input: Type.Object({...BySession, leaf: Type.Optional(Nullable(Type.String())), limit: Type.Optional(Type.Integer({minimum: 1, maximum: 2000}))}, {additionalProperties: false}), output: object<{items: LogItem[]; next: string | null}>(), effect: "read", errors: errorsOf([...OPEN_CODES, "unknown-node"] as const)},
    /** 整棵树的结构（runtime.md 输出 80、81）。节点小，分页不用按字节算。 */
    treeNodes: {input: Type.Object({...BySession, afterSeq: Type.Optional(Type.Integer({minimum: 0}))}, {additionalProperties: false}), output: object<{nodes: TreeNode[]; more: boolean; through: number}>(), effect: "read", errors: wholeErrors},
    branchPoints: {input: Type.Object(BySession, {additionalProperties: false}), output: Type.Unsafe<BranchPoint[]>(Type.Array(Type.Unknown())), effect: "read", errors: wholeErrors},
    siblings: {input: Type.Object({...BySession, node: Type.String()}, {additionalProperties: false}), output: Type.Unsafe<{node: string; latestLeaf: string}[]>(Type.Array(Type.Unknown())), effect: "read", errors: wholeErrors},
    runResult: {input: Type.Object({...BySession, runId: Type.String()}, {additionalProperties: false}), output: Type.Unsafe<RunResult | null>(Type.Unknown()), effect: "read", errors: wholeErrors},
    inputFate: {input: Type.Object({...BySession, inputId: Type.String()}, {additionalProperties: false}), output: Type.Unsafe<InputFate | null>(Type.Unknown()), effect: "read", errors: wholeErrors},
    preview: {
        input: Type.Object({...BySession, leaf: Type.Optional(Nullable(Type.String()))}, {additionalProperties: false}),
        output: object<PreviewItem>(),
        effect: "read",
        errors: errorsOf([...OPEN_CODES, "preview-unavailable", "result-too-large"] as const),
    },
    approvalPreview: {
        input: Type.Object({...BySession, interactionId: Type.String()}, {additionalProperties: false}),
        output: object<ApprovalPreviewItem>(),
        effect: "read",
        errors: errorsOf([...OPEN_CODES, "unknown-interaction", "result-too-large"] as const),
    },
    /** 运行中与等用户的前台会话（sessions.md 输出 15）：先订阅事件 `activityChanged`，再取这份。 */
    activity: {input: Type.Object({}, {additionalProperties: false}), output: Type.Unsafe<readonly ActivityItem[]>(Type.Array(Type.Unknown())), effect: "read"},
    /** 按页读诊断：`after` 是上一页最后一条的 id（诊断按 id 合并、按出现先后排）；长文字截短。 */
    diagnostics: {
        input: Type.Object({...BySession, afterSeq: Type.Optional(Type.Integer({minimum: 0})), extension: Type.Optional(Type.String()), level: Type.Optional(Type.Unsafe<DiagnosticLevel>(Type.String())), after: Type.Optional(Type.String())}, {additionalProperties: false}),
        output: object<{items: Diagnostic[]; more: boolean; next: string | null}>(),
        effect: "read",
        errors: queryErrors,
    },
    eventChunk: {
        input: Type.Object({...BySession, seq: Type.Integer({minimum: 1}), index: Type.Integer({minimum: 0})}, {additionalProperties: false}),
        output: Type.Object({text: Type.String(), last: Type.Boolean()}, {additionalProperties: false}),
        effect: "read",
        errors: errorsOf([...OPEN_CODES, "unknown-event", "out-of-range"] as const),
    },
    previewChunk: {
        input: Type.Object({token: Type.String(), index: Type.Integer({minimum: 0})}, {additionalProperties: false}),
        output: Type.Object({text: Type.String(), last: Type.Boolean()}, {additionalProperties: false}),
        effect: "read",
        errors: errorsOf(["unknown-token", "out-of-range"] as const),
    },
    profiles: {input: Type.Object({}, {additionalProperties: false}), output: Type.Unsafe<readonly ProfileEntry[]>(Type.Array(Type.Unknown())), effect: "read"},
    toolCatalog: {input: Type.Object({}, {additionalProperties: false}), output: Type.Unsafe<readonly ToolCatalogEntry[]>(Type.Array(Type.Unknown())), effect: "read"},
    /** Skill 目录（skills.md 输出 1）：先订阅 `skillsChanged` 再取。 */
    skills: {input: Type.Object({}, {additionalProperties: false}), output: Type.Unsafe<readonly SkillEntry[]>(Type.Array(Type.Unknown())), effect: "read"},
    /** 初始化之前给用户确认的内容（skills.md 输出 18）。 */
    skillInitPlan: {
        input: Type.Object({id: Type.String({minLength: 1})}, {additionalProperties: false}),
        output: Type.Unsafe<SkillInitPlan>(Type.Object({}, {additionalProperties: true})),
        effect: "read",
        errors: errorsOf(["skill-not-found", "not-initializable"] as const),
    },
    /** 初始化（skills.md 输出 19–21）：装完才结算；同一个 Skill 已在装时并入那一次。`resolve` 允许没有 bun.lock 时生成它。 */
    initSkill: {
        input: Type.Object({id: Type.String({minLength: 1}), resolve: Type.Optional(Type.Boolean())}, {additionalProperties: false}),
        output: Type.Object({}, {additionalProperties: false}),
        effect: "write",
        // `install-failed` 带安装输出的最后几行（确认框的“最后几行输出”）。
        errors: {...errorsOf(["skill-not-found", "not-initializable", "busy", "lock-missing", "interrupted"] as const), "install-failed": Type.Object({output: Type.String()}, {additionalProperties: false})},
    },
    /** 用系统的文件管理器打开用户的 Skill 文件夹（skills.md 输出 25）；失败都带文件夹的路径，界面写进通知。 */
    openSkillsFolder: {
        input: Type.Object({}, {additionalProperties: false}),
        output: Type.Object({}, {additionalProperties: false}),
        effect: "write",
        errors: {"no-desktop": Type.Object({path: Type.String()}, {additionalProperties: false}), "open-failed": Type.Object({path: Type.String(), detail: Type.String()}, {additionalProperties: false})},
    },
    /** 骨架里的文字由窗口按界面语言给（contributions.md 输出 18）。 */
    createUserProfile: {
        input: Type.Object({
            name: Type.String({minLength: 1, maxLength: 64}),
            description: Type.String({maxLength: 500}),
            system: Type.String({maxLength: 4000}),
        }, {additionalProperties: false}),
        output: Type.Object({key: Type.String(), address: Type.String()}, {additionalProperties: false}),
        effect: "write",
        errors: errorsOf(["invalid-name", "exists"] as const),
    },
    deleteUserProfile: {
        input: Type.Object({key: Type.String({minLength: 1})}, {additionalProperties: false}),
        output: Type.Object({}, {additionalProperties: false}),
        effect: "write",
        errors: errorsOf(["not-found"] as const),
    },
    /** 设置页列出的这本书的规则（permissions.md 输出 22）：文件不给浏览器直接读（`.nbook/` 是控制目录）。 */
    projectPermissionRules: {
        input: Type.Object({project: Type.String({minLength: 1})}, {additionalProperties: false}),
        output: Type.Union([RulesSchema, Type.Literal("invalid")]),
        effect: "read",
    },
    /** 发起任务、立即返回（sessions.md 输出 10、11）；结果经 `runResult` 与 `frames` 取。同一个 `taskId` 重发得到同一个结果。 */
    startTask: {
        input: Type.Object({
            taskId: Type.String({pattern: TASK_ID}),
            profile: Type.String({minLength: 1}),
            initial: Type.Optional(Type.Unknown()),
            input: Input,
            project: Type.Optional(Type.String()),
            background: Type.Optional(Type.Boolean()),
        }, {additionalProperties: false}),
        output: Type.Object({sessionId: Type.String(), runId: Type.String()}, {additionalProperties: false}),
        effect: "write",
        errors: errorsOf([...OPEN_CODES, ...commandErrors.send, "profile-invalid", "invalid-initial", "task-conflict", "invalid-task-id", "already-running"] as const),
    },
} as const;

const events = {
    /** 先订阅、再用 `log` 补到 `through`；`onResync` 时按最后收到的 seq 再补（sessions.md 输出 7、8）。 */
    frames: {filter: Type.Object(BySession, {additionalProperties: false}), payload: object<RemoteFrame>()},
    activityChanged: {filter: Type.Object({}, {additionalProperties: false}), payload: Type.Unsafe<readonly ActivityItem[]>(Type.Array(Type.Unknown()))},
    /** `page` 与 `list` 看得到的内容变了，没有载荷，至多每秒一次：先订阅、再取，`onResync` 时重取（sessions.md 输出 35）。 */
    sessionsChanged: {filter: Type.Object({}, {additionalProperties: false}), payload: Type.Object({}, {additionalProperties: false})},
    /** 任一后代变化时推整份，合并后至多每秒 4 次（subagents.md 输出 22）；`onResync` 时重取 `tree`。 */
    treeChanged: {filter: Type.Object(BySession, {additionalProperties: false}), payload: Type.Unsafe<readonly TreeItem[]>(Type.Array(Type.Unknown()))},
    /** 任一任务变化时推整份，合并后至多每秒 4 次（jobs.md 输出 9）；`onResync` 时重取 `jobs`。 */
    jobsChanged: {filter: Type.Object(BySession, {additionalProperties: false}), payload: Type.Unsafe<readonly JobItem[]>(Type.Array(Type.Unknown()))},
    /** 只说目录变了，没有载荷：先订阅、再取 `profiles` 与 `toolCatalog`，`onResync` 时重取（sessions.md 输出 17）。 */
    profileCatalogChanged: {filter: Type.Object({}, {additionalProperties: false}), payload: Type.Object({}, {additionalProperties: false})},
    /** 只说 Skill 目录变了，没有载荷：先订阅、再取 `skills`，`onResync` 时重取（skills.md 输出 5）。 */
    skillsChanged: {filter: Type.Object({}, {additionalProperties: false}), payload: Type.Object({}, {additionalProperties: false})},
} as const;

/**
 * 版本 2：快照的待发提醒只带摘要，加了 `removeNotice`（sessions.md 输出 29）。版本 3：打开、查询与指令会得 `session-incomplete`
 * （只有会话头的日志，sessions.md 输出 32）。版本 4：`changeProfile` 会得 `owned-session`（有归属的会话不换 Profile，sessions.md
 * 输出 26）。版本 5：各指令会得 `session-retired`（已退役的会话，sessions.md 输出 38）。调用方按自己那份合同核对失败码，没刷新的窗口会把这些新码报成 `provider-error`；升版本让它整个得 `version-changed`、提示刷新。
 *
 * 只加指令、加内核事件类型（`reload`、`clear` 与 `reloaded`、`contextCleared`）、加方法与快照字段（`runSlashCommand` 与 `slashCommands`）不升：旧窗口不调新指令；日志帧与 `log`、`path` 的条目
 * 是不按事件类型校验的对象，旧窗口的适配器把不认识的事件记进 `problems()`、跳过（nb-agent-ui 的 `kernel-transcript.ts`），不会失败。
 */
export const agentSessionsContract = defineRemoteService({id: "nbook.agent/sessions", version: 5, provider: "server", callers: ["browser"], methods, events});

/**
 * 远程合同与内核的对照，内核改了这里编译不过：每条指令的参数字段相同、校验过的输入能交给内核（输入方向）；内核交出的
 * 失败详情过得了详情 schema（输出方向）。
 */
type ArgsOf<K extends RemoteCommandName> = Static<ReturnType<typeof Type.Object<(typeof commandArgs)[K]>>>;
type Matches<K extends RemoteCommandName> = [keyof ArgsOf<K>] extends [keyof CommandMap[K]["args"]] ? ([keyof CommandMap[K]["args"]] extends [keyof ArgsOf<K>] ? (ArgsOf<K> extends CommandMap[K]["args"] ? true : false) : false) : false;
const argsMatchKernel: {readonly [K in RemoteCommandName]: Matches<K>} = {
    send: true, enqueue: true, edit: true, remove: true, removeNotice: true, resolve: true, start: true, resume: true, release: true, abort: true, rewind: true, switchBranch: true, fork: true, compact: true, reload: true, clear: true, changeSettings: true, changeProfile: true, setTitle: true, archive: true,
};
const detailsMatchKernel: {readonly [C in DetailCode]: CommandErrorDetails[C] extends Static<(typeof COMMAND_DETAILS)[C]> ? true : false} = {
    "input-rejected": true, "already-answered": true, "invalid-value": true, "unknown-key": true, "already-running": true, running: true, "dependency-missing": true, "nothing-to-release": true,
};
const allDetailCodesListed: [Exclude<keyof CommandErrorDetails, DetailCode>] extends [never] ? true : false = true;
const slashDetailsMatchKernel: {readonly [C in keyof SlashCommandErrorDetails]: C extends keyof typeof SLASH_DETAILS ? true : false} = {running: true, "slash-command-rejected": true};
void slashDetailsMatchKernel;
void argsMatchKernel;
void detailsMatchKernel;
void allDetailCodesListed;

export type {DeltaFrame, RunStatus};
