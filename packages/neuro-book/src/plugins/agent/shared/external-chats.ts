/**
 * 远程合同 `nbook.agent/external-chats`（docs/specs/agent/external-sessions.md）：外部对话的列表、记录与指令。记录（`ChatEvent`）是界面
 * 唯一的依据：服务端把 Codex 的条目归一成它、按先后编号存盘，窗口按 `seq` 补读与接着听，再在本地折成消息（`web/external-chat-messages.ts`）。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {defineRemoteService} from "@notnotype/nb-runtime/remote";

export const CHAT_ID_PATTERN = "^chat-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$";
const CHAT_ID = new RegExp(CHAT_ID_PATTERN, "u");
/** 是外部对话的 id，不是内置会话的：两种 id 的写法不重叠，会话名单、最近记录与“打开一场对话”的入口据此认出是哪一种。 */
export const isChatId = (id: string): boolean => CHAT_ID.test(id);
export const DRAFT_SCOPE_PATTERN = "^draft-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$";
export const EXTERNAL_MEDIA_SCHEME = "extchat-media";
/** 登记 `bot://` 的插件（docs/specs/bots/memory.md）：Bot 的外部对话里，工具按这个归属改写单数地址。 */
export const BOT_OWNER_PLUGIN = "nbook.bots";
export const CHAT_TEXT_LIMIT = 200_000;
export const CHAT_TITLE_LIMIT = 200;
export const CHAT_IMAGE_LIMIT = 8;

/** 外部对话支持的官方引擎（docs/specs/agent/external-sessions.md“术语与参与者”）。 */
export const externalRuntimes = ["codex", "antigravity"] as const;
export type ExternalRuntime = (typeof externalRuntimes)[number];
export const ExternalRuntimeSchema = Type.Unsafe<ExternalRuntime>(Type.Union(externalRuntimes.map((runtime) => Type.Literal(runtime))));

export const externalAccountKinds = ["chatgpt", "google", "gcp", "api-key", "other"] as const;
export type ExternalAccountKind = (typeof externalAccountKinds)[number];
export const ExternalAccountKindSchema = Type.Unsafe<ExternalAccountKind>(Type.Union(externalAccountKinds.map((kind) => Type.Literal(kind))));

/** `prepare` 的失败与一轮出错的原因用同一组码（失败与恢复的表）。 */
export const chatFailures = [
    "not-installed",
    "invalid-path",
    "not-logged-in",
    "usage-limit",
    "model-unavailable",
    "tools-unavailable",
    "memory-not-isolated",
    "thread-gone",
    "network",
    "start-failed",
    "failed",
    "image-unsupported",
    "project-unavailable",
    /** 这场对话归一个 Bot，但人设与常驻记忆读不出或交不给引擎：不带着空白人设继续说话。 */
    "persona-unavailable",
] as const;
export type ChatFailureCode = (typeof chatFailures)[number];

export const FailureSchema = Type.Object({
    code: Type.Unsafe<ChatFailureCode>(Type.Union(chatFailures.map((code) => Type.Literal(code)))),
    /** Codex 的原话，只进“详情”。 */
    detail: Type.Optional(Type.String()),
    /** 额度恢复的时刻（毫秒），知道时才有。 */
    resetsAt: Type.Optional(Type.Number()),
}, {additionalProperties: false});
export type ChatFailure = {readonly code: ChatFailureCode; readonly detail?: string; readonly resetsAt?: number};

const Nullable = Type.Union([Type.Null(), Type.String()]);

/** 账号用得了的一个模型。`efforts` 是它支持的思考等级（照 Codex 给的次序），不支持思考等级的是空数组；`supportsImages` 未知时可省或为 null。 */
const CodexModelSchema = Type.Object({
    id: Type.String(),
    name: Type.String(),
    efforts: Type.Array(Type.String()),
    defaultEffort: Nullable,
    isDefault: Type.Boolean(),
    supportsImages: Type.Optional(Type.Union([Type.Boolean(), Type.Null()])),
}, {additionalProperties: false});
export type CodexModel = Static<typeof CodexModelSchema>;

/** 选了哪个模型、哪一档思考等级；null 是没有选，跟着后面的来源。 */
export const RuntimePickSchema = Type.Object({model: Nullable, effort: Nullable}, {additionalProperties: false});
export type RuntimePick = Static<typeof RuntimePickSchema>;

/** Codex 给的模型清单与用户在 Codex 自己的配置里写的那一份。用自己的服务商（不是 OpenAI 账号）时清单为空。 */
export const CodexCatalogSchema = Type.Object({models: Type.Array(CodexModelSchema), configured: RuntimePickSchema}, {additionalProperties: false});
export type CodexCatalog = Static<typeof CodexCatalogSchema>;

/** 按用户在设置页里的逐模型开关与默认思考档过滤并覆盖外部引擎清单；全部被关掉时交回空模型列表。 */
export function applyExternalModelSettings(
    catalog: CodexCatalog,
    overrides: Readonly<Record<string, {readonly enabled?: boolean; readonly defaultEffort?: string}>>,
): CodexCatalog {
    const models = catalog.models
        .filter((model) => overrides[model.id]?.enabled !== false)
        .map((model) => {
            const preferred = overrides[model.id]?.defaultEffort;
            if (preferred === undefined || preferred === "") return model;
            if (!model.efforts.includes(preferred)) return model;
            return {...model, defaultEffort: preferred};
        });
    const configuredModel = catalog.configured.model !== null && overrides[catalog.configured.model]?.enabled === false
        ? null
        : catalog.configured.model;
    return {models, configured: {...catalog.configured, model: configuredModel}};
}

/**
 * 实际用哪个模型与思考等级：`picks` 从最优先的来源排起（这场对话选的、设置里的默认），最后是 Codex 自己的配置与清单的缺省项。
 * 清单里没有的模型、所选模型不支持的等级跳过，接着看下一个来源，所以交给 Codex 的总是账号用得了的。清单为空时没有东西可核对，
 * 照 Codex 自己的配置来。服务端发话与界面显示用同一份算法。
 */
export function resolveRuntime({models, configured}: CodexCatalog, picks: readonly RuntimePick[]): RuntimePick {
    if (models.length === 0) return {model: configured.model, effort: null};
    const sources = [...picks, configured];
    const model = sources.map((pick) => models.find(({id}) => id === pick.model)).find((found) => found !== undefined) ?? models.find(({isDefault}) => isDefault) ?? models[0]!;
    return {model: model.id, effort: sources.map(({effort}) => effort).find((effort) => effort !== null && model.efforts.includes(effort)) ?? model.defaultEffort};
}

/**
 * 套餐额度：`limits` 一项是一组限额，第一项是 Codex 的主限额（没有名字），其余是个别模型另算的。窗口多长由 `minutes` 说（300 是 5 小时，
 * 10080 是一周），各套餐不一样，不能写死。`none`：这个账号没有套餐额度（按 API 用量计费等）；`failed`：这次没有取到。
 */
export const CodexUsageSchema = Type.Union([
    Type.Object({
        state: Type.Literal("ready"),
        limits: Type.Array(Type.Object({
            name: Nullable,
            windows: Type.Array(Type.Object({minutes: Type.Union([Type.Null(), Type.Number()]), usedPercent: Type.Number(), resetsAt: Type.Union([Type.Null(), Type.Number()])}, {additionalProperties: false})),
        }, {additionalProperties: false})),
    }, {additionalProperties: false}),
    Type.Object({state: Type.Literal("none")}, {additionalProperties: false}),
    Type.Object({state: Type.Literal("failed"), detail: Type.String()}, {additionalProperties: false}),
]);
export type CodexUsage = Static<typeof CodexUsageSchema>;
export type CodexUsageWindow = Extract<CodexUsage, {state: "ready"}>["limits"][number]["windows"][number];

const CodexOverviewSchema = Type.Object({
    /** 找到的程序；没找到为 null。 */
    executable: Nullable,
    version: Nullable,
    /** 用不了的原因；能用时为 null。用不了时下面几项都是空的。 */
    failure: Type.Union([Type.Null(), FailureSchema]),
    /** `email` 与 `plan` 是外部程序报的，只给用户自己看，不存盘、不进诊断。 */
    account: Type.Union([Type.Null(), Type.Object({kind: ExternalAccountKindSchema, email: Nullable, plan: Nullable}, {additionalProperties: false})]),
    catalog: CodexCatalogSchema,
    usage: CodexUsageSchema,
    /** 什么时候取的（毫秒）。 */
    at: Type.Number(),
}, {additionalProperties: false});
export type CodexOverview = Static<typeof CodexOverviewSchema>;

export type TurnOutcome = "completed" | "stopped" | "failed" | "interrupted";
export type ApprovalOutcome = "allowed" | "denied" | "expired" | "cancelled" | "stopping" | "disabled";

export const ChatImageAttachmentSchema = Type.Object({
    uri: Type.String({minLength: 1, maxLength: 512}),
    kind: Type.Optional(Type.Literal("image")),
    name: Type.Optional(Type.String({maxLength: 512})),
    mime: Type.Optional(Type.String({minLength: 1, maxLength: 64})),
    bytes: Type.Optional(Type.Integer({minimum: 0})),
    width: Type.Optional(Type.Integer({minimum: 1})),
    height: Type.Optional(Type.Integer({minimum: 1})),
    from: Type.Optional(Type.Integer({minimum: 0})),
    to: Type.Optional(Type.Integer({minimum: 0})),
}, {additionalProperties: false});
export type ChatImageAttachment = Static<typeof ChatImageAttachmentSchema>;

export interface ChatToolImage {
    readonly uri: string;
    readonly mime: string;
    readonly name?: string;
}

/**
 * 一条记录。`item` 是外部引擎的条目 id。`text`、`thinking` 是增量，`assistant`、`thought` 是说完时的全文，以全文为准。
 * NeuroBook 自己的工具有两个来源：引擎报的 `tool-started`、`tool-finished`，与经 MCP 进来的 `tool-called`、`tool-result`（带真实的工具 id、
 * 失败码、结构化值与工具图片快照）；两边到达的先后不定，同一个 `item` 合成一张卡。
 */
export type ChatEvent =
    | {readonly type: "user"; readonly text: string; readonly attachments?: readonly ChatImageAttachment[]}
    | {readonly type: "turn-started"; readonly model: string | null}
    | {readonly type: "text"; readonly item: string; readonly delta: string}
    | {readonly type: "assistant"; readonly item: string; readonly text: string}
    | {readonly type: "thinking"; readonly item: string; readonly delta: string}
    | {readonly type: "thought"; readonly item: string; readonly text: string}
    | {readonly type: "tool-started"; readonly item: string; readonly name: string; readonly args: unknown}
    | {readonly type: "tool-finished"; readonly item: string; readonly ok: boolean; readonly text: string; readonly truncated?: true; readonly images?: readonly ChatToolImage[]}
    | {readonly type: "tool-called"; readonly item: string; readonly tool: string; readonly args: unknown}
    | {readonly type: "tool-result"; readonly item: string; readonly ok: boolean; readonly text: string; readonly code?: string; readonly details?: unknown; readonly truncated?: true; readonly images?: readonly ChatToolImage[]}
    | {readonly type: "approval"; readonly item: string | null; readonly tool: string; readonly outcome: ApprovalOutcome; readonly note?: string}
    | {readonly type: "turn-finished"; readonly outcome: TurnOutcome; readonly failure?: ChatFailure};

export interface ChatRecordItem {
    readonly seq: number;
    readonly at: number;
    readonly event: ChatEvent;
}

/** 一场外部对话是从别的模型换过来接着聊的：从谁换到谁、什么时候，前一段若也是外部对话则是它的 id。 */
const SwitchedSchema = Type.Object({
    from: Type.Object({key: Type.String(), name: Type.String()}, {additionalProperties: false}),
    to: Type.Object({key: Type.String(), name: Type.String()}, {additionalProperties: false}),
    at: Type.Number(),
    previous: Type.Optional(Type.String()),
}, {additionalProperties: false});

const ChatItemSchema = Type.Object({
    id: Type.String(),
    runtime: ExternalRuntimeSchema,
    title: Type.String(),
    /** 绑定的作品：`name` 是短名，登记表里已没有时为 null。 */
    project: Type.Union([Type.Null(), Type.Object({id: Type.String(), name: Type.Union([Type.String(), Type.Null()])}, {additionalProperties: false})]),
    /** 承载它的内置会话：在那个会话里选了外部模型开的，重开那个会话时据此接回。 */
    caller: Type.Optional(Type.String()),
    /** 以哪个 Bot 的身份说话；没有时是普通对话。 */
    botId: Type.Optional(Type.String()),
    running: Type.Boolean(),
    waiting: Type.Boolean(),
    /** 最近一轮的结局；还没有完过一轮时为 null。 */
    outcome: Type.Union([Type.Null(), Type.Literal("completed"), Type.Literal("stopped"), Type.Literal("failed"), Type.Literal("interrupted")]),
    /** 引擎回过话、想过或动过工具；一个字没回就失败或停掉的是 false。 */
    answered: Type.Boolean(),
    unread: Type.Boolean(),
    archived: Type.Boolean(),
    createdAt: Type.Number(),
    updatedAt: Type.Number(),
    /** 这场对话选的模型与思考等级；还没有定下时为 null。 */
    pick: RuntimePickSchema,
    switched: Type.Optional(SwitchedSchema),
    /** 内容已经迁回承载它的内置会话：那个会话不再接着它。 */
    returned: Type.Optional(Type.Literal(true)),
}, {additionalProperties: false});
export type ChatItem = Static<typeof ChatItemSchema>;

type ChainLink = {readonly id: string; readonly caller?: string; readonly returned?: boolean; readonly archived: boolean; readonly answered: boolean; readonly createdAt: number; readonly switched?: {readonly previous?: string}};

/**
 * 一个内置会话此刻接着哪几场外部对话，从早到晚。最新的一场是末尾，再沿 `switched.previous` 往前；迁回去的（`returned`）不算，归了档又没答过话的
 * 是换模型时丢下的空场，也不算。服务端交接与窗口画时间线用同一份算法。
 */
export function activeChain<T extends ChainLink>(chats: readonly T[], caller: string): T[] {
    const mine = chats.filter((chat) => chat.caller === caller && chat.returned !== true && (!chat.archived || chat.answered));
    const chain: T[] = [];
    let next: T | undefined = mine.toSorted((a, b) => b.createdAt - a.createdAt)[0];
    while (next !== undefined && !chain.includes(next)) {
        chain.unshift(next);
        const earlier: string | undefined = next.switched?.previous;
        next = mine.find((chat) => chat.id === earlier);
    }
    return chain;
}

const KEY_PREFIX = "external:";

/** 选模型时外部模型的键：`external:<引擎>/<模型 id>`。模型 id 为空是“照引擎自己的配置”。 */
export const externalModelKey = (runtime: ExternalRuntime, model: string | null): string => `${KEY_PREFIX}${runtime}/${model ?? ""}`;

export function parseExternalModelKey(key: string): {readonly runtime: ExternalRuntime; readonly model: string | null} | null {
    const found = /^external:(codex|antigravity)\/(.*)$/su.exec(key);
    return found === null ? null : {runtime: found[1] as ExternalRuntime, model: found[2] === "" ? null : found[2]!};
}

const NoDetail = Type.Undefined();
const None = Type.Object({}, {additionalProperties: false});
const Chat = {chat: Type.String({pattern: CHAT_ID_PATTERN})};
const ById = Type.Object(Chat, {additionalProperties: false});
const NotFound = {"not-found": NoDetail} as const;
const Stopping = {"agent-stopping": NoDetail} as const;
const WriteFailed = {"write-failed": NoDetail} as const;
/** 模型与等级的名字以后会有新的，只限长度；有没有、支不支持在用的时候按清单核对。 */
const PickName = Type.Union([Type.Null(), Type.String({minLength: 1, maxLength: 200})]);
const OwnerName = Type.String({minLength: 1, maxLength: 200});
const PickInput = Type.Object({model: PickName, effort: PickName}, {additionalProperties: false});
const RecordItem = Type.Unsafe<ChatRecordItem>(Type.Object({}, {additionalProperties: true}));

const RuntimeInput = Type.Object({runtime: Type.Optional(ExternalRuntimeSchema)}, {additionalProperties: false});
const SendInput = Type.Object({
    ...Chat,
    text: Type.String({maxLength: CHAT_TEXT_LIMIT}),
    attachments: Type.Optional(Type.Array(ChatImageAttachmentSchema, {maxItems: CHAT_IMAGE_LIMIT})),
}, {additionalProperties: false});

const methods = {
    /** 找到并启动所选外部程序、核对登录。失败也是结果，不是合同失败。 */
    prepare: {
        input: RuntimeInput,
        output: Type.Union([Type.Object({ok: Type.Literal(true), catalog: CodexCatalogSchema}, {additionalProperties: false}), Type.Object({ok: Type.Literal(false), failure: FailureSchema}, {additionalProperties: false})]),
        effect: "write",
        errors: Stopping,
    },
    /** 设置页与额度弹层看的全貌。`reconnect`：该引擎没有对话在跑时先重启进程，刚装的版本、刚换的账号才认得到。 */
    overview: {input: Type.Object({reconnect: Type.Boolean(), runtime: Type.Optional(ExternalRuntimeSchema)}, {additionalProperties: false}), output: CodexOverviewSchema, effect: "write", errors: Stopping},
    /** 受控拉起本机官方程序的登录命令（`codex login` / `agy login`），不反代、不读写凭据；结束后关闭空闲旧连接供重检。 */
    login: {
        input: RuntimeInput,
        output: Type.Union([Type.Object({ok: Type.Literal(true)}, {additionalProperties: false}), Type.Object({ok: Type.Literal(false), failure: FailureSchema}, {additionalProperties: false})]),
        effect: "write",
        errors: Stopping,
    },
    list: {input: None, output: Type.Object({items: Type.Array(ChatItemSchema)}, {additionalProperties: false}), effect: "read"},
    create: {
        input: Type.Object({project: Type.Union([Type.Null(), Type.String({minLength: 1, maxLength: 4096})]), runtime: Type.Optional(ExternalRuntimeSchema), pick: Type.Optional(PickInput), botId: Type.Optional(OwnerName), caller: Type.Optional(OwnerName)}, {additionalProperties: false}),
        output: ById,
        effect: "write",
        errors: {...Stopping, ...WriteFailed, "project-not-found": NoDetail, "bot-not-found": NoDetail, "engine-disabled": NoDetail},
    },
    send: {
        input: SendInput,
        output: None,
        effect: "write",
        errors: {...NotFound, ...Stopping, ...WriteFailed, "running": NoDetail, "archived": NoDetail, "invalid-attachment": NoDetail, "engine-disabled": NoDetail},
    },
    /** 换这场对话的模型与思考等级，下一轮起用；在跑时也能换。 */
    configure: {input: Type.Object({...Chat, pick: PickInput}, {additionalProperties: false}), output: None, effect: "write", errors: {...NotFound, ...WriteFailed}},
    stop: {input: ById, output: None, effect: "write", errors: NotFound},
    rename: {input: Type.Object({...Chat, title: Type.String({maxLength: 2000})}, {additionalProperties: false}), output: None, effect: "write", errors: {...NotFound, ...WriteFailed, "invalid-title": NoDetail}},
    archive: {input: Type.Object({...Chat, archived: Type.Boolean()}, {additionalProperties: false}), output: None, effect: "write", errors: {...NotFound, ...WriteFailed, running: NoDetail}},
    remove: {input: ById, output: None, effect: "write", errors: {...NotFound, running: NoDetail}},
    /** 看到了 `seq` 为止；比已记的小时什么也不做。 */
    seen: {input: Type.Object({...Chat, seq: Type.Integer({minimum: 0})}, {additionalProperties: false}), output: None, effect: "write", errors: {...NotFound, ...WriteFailed}},
    /** `seq` 大于 `after` 的记录，一页不超过 `CHAT_PAGE_BYTES`；`done` 为假时从最后一条接着读。 */
    read: {
        input: Type.Object({...Chat, after: Type.Integer({minimum: 0})}, {additionalProperties: false}),
        output: Type.Object({items: Type.Array(RecordItem), done: Type.Boolean()}, {additionalProperties: false}),
        effect: "read",
        errors: NotFound,
    },
} as const;

/** 一页记录的上限；单条超过时单独成页。 */
export const CHAT_PAGE_BYTES = 256 * 1024;

const events = {
    /** 列表里的任何一项变了：没有载荷，重取 `list`。流式的回复不触发它。 */
    changed: {filter: None, payload: None},
    /** 这场对话新写下的记录。先订阅再 `read`，`onResync` 时从手里最后的 `seq` 补读。 */
    log: {filter: ById, payload: RecordItem},
} as const;

export const externalChatsContract = defineRemoteService({id: "nbook.agent/external-chats", version: 4, provider: "server", callers: ["browser"], methods, events});
