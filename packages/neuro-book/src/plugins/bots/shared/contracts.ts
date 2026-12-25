/**
 * bot 的合同（docs/specs/bots/bots.md、main-conversation.md）：贡献点 `bots.presets`、远程服务 `nbook.bots/bots` 与主对话的持有状态。
 * 前后端共用，不引 Node。预设声明的形状与名字、路径规则在叶子 `preset.ts`，这里再导出。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {defineRemoteService} from "@notnotype/nb-runtime/remote";

export const BOTS_PLUGIN = "nbook.bots";
/**
 * 岗位 Profile（bots.md 输出 3）。key 沿用已发布的名字，岗位现在是星璃（v0.19.2 及以前是一个不绑书的常驻岗位）；已有 bot 记录、会话头、Profile 设置与笔记目录
 * 都按这个 key 存，换 key 要迁移用户状态，所以不换。
 */
export const COMPANION_PROFILE = "nbook.bots.companion";
/** 通用助手岗位（bots.md 输出 30）：预设“助手”建出的 bot 用它；没有写作的底色，称呼用户为“用户”。 */
export const GENERAL_PROFILE = "nbook.bots.general";
/** 缺省预设与缺省 bot（bots.md 输出 2、4）：首次启动建的 bot 的 id 固定是它；之后新建的 id 由服务端分配（输出 22）。 */
export const DEFAULT_PRESET = "nbook.bots.lyra";
/** 内置的通用预设（bots.md 输出 2）：与岗位 `GENERAL_PROFILE` 同一个串，但一个是预设 id、一个是 Profile key，属不同的命名空间。 */
export const GENERAL_PRESET = "nbook.bots.general";
export const DEFAULT_BOT = "lyra";

/**
 * 两个自动扩展（memory.md 输出 5、8）：交官方槽位 `persona`、`memory` 的，与写入人设、记忆之后提示常驻部分超出上限的。Profile 作者按 id
 * 认出它们（`pluginExtensions` 的排除、请求追踪里的槽来源）。
 */
export const MEMORY_EXTENSION = "nbook.bots.memory";
export const MEMORY_LIMIT_EXTENSION = "nbook.bots.memory-limit";

/** bot id（bots.md 输出 5）：记录、创建凭据与目录名都按它核对。 */
export const BOT_ID_PATTERN = "^[a-z0-9-]{1,40}$";
export const BOT_ID = new RegExp(BOT_ID_PATTERN, "u");
/** 主对话的 id 由 bot id 定（main-conversation.md 输出 1）。 */
export const mainSessionId = (botId: string): string => `bot-${botId}`;

/** 主聊天的聊天 id（chats.md“术语”）；副聊天是 `c<序号>`。 */
export const MAIN_CHAT = "main";
export const CHAT_ID_PATTERN = "^c[1-9][0-9]*$";
export const CHAT_ID = new RegExp(CHAT_ID_PATTERN, "u");
/** 新开副聊天时给它的会话 id（chats.md 输出 1）。只在建的时候用：别处按记录里的会话 id，不从聊天 id 推。 */
export const chatSessionId = (botId: string, seq: number): string => `${mainSessionId(botId)}.c${String(seq)}`;
/** 新开时给的标题的上限（chats.md“输入与前置条件”）。 */
export const CHAT_TITLE_MAX = 200;

/**
 * 头像的地址（bots.md 输出 9）：浏览器拿它当 `<img>` 的 `src`。带上头像版本（`list()` 项的 `avatar.version`）：换了头像地址就变，浏览器
 * 不拿同一地址的旧图（view.md 输出 2）；路由不看查询参数。
 */
export const avatarUrl = (botId: string, version: string | null): string => `/api/${BOTS_PLUGIN}/avatar/${encodeURIComponent(botId)}${version === null ? "" : `?v=${encodeURIComponent(version)}`}`;

/** 预设头像路由在 `nbook.bots` 路由下的路径（bots.md 输出 20）：服务端按它挂路由，浏览器按它拼地址（`presetAvatarUrl`）。 */
export const PRESET_AVATAR_PATH = "/preset-avatar";

/** 预设头像的地址（bots.md 输出 20）：新建对话框拿它当 `<img>` 的 `src`，图取不到时画名字的第一个字。 */
export const presetAvatarUrl = (presetId: string): string => `/api/${BOTS_PLUGIN}${PRESET_AVATAR_PATH}/${encodeURIComponent(presetId)}`;

/** `rename` 与 `create` 收的名字的上限：更长的由通道按 `invalid-input` 拒收，不进名字的规则（bots.md 输出 10、21）。 */
export const RENAME_INPUT_MAX = 1000;

export {
    AVATAR_EXTENSIONS, AVATAR_MAX_BYTES, BOT_NAME_MAX, PERSONA_MAX_BYTES, PresetDeclarationSchema, PRESETS_POINT, presetPathProblem, presetsPoint, SEED_MAX_BYTES, SEED_MAX_FILES, normalizeBotName,
} from "./preset";
export type {BotNameCheck, BotNameProblem, BotPresetDeclaration} from "./preset";

/**
 * bot 为什么不可用（main-conversation.md 输出 10）：`code` 是原因，`profile` 是 bot 的 Profile 的 key，`problem` 是 Profile 目录给的原因
 * （或持有后快照只读的 `tools-missing`），有才带。`problem` 只约定有 `code`，别的键照目录原样带上（目录的原因以后可能多出种类）。
 * `record-invalid`、`unsupported-runtime` 说的是 bot 记录里的这一项（bots.md 输出 6），`profile` 读不出时是空串。
 */
export type UnavailableCode = "unknown-profile" | "profile-unavailable" | "profile-invalid" | "record-invalid" | "unsupported-runtime";
const UnavailableCodeSchema = Type.Union([Type.Literal("unknown-profile"), Type.Literal("profile-unavailable"), Type.Literal("profile-invalid"), Type.Literal("record-invalid"), Type.Literal("unsupported-runtime")]);
const UnavailableShape = {
    code: UnavailableCodeSchema,
    profile: Type.String(),
    problem: Type.Optional(Type.Object({code: Type.String()}, {additionalProperties: true})),
};
export type BotUnavailable = {readonly code: UnavailableCode; readonly profile: string; readonly problem?: {readonly code: string; readonly [key: string]: unknown}};

/** 主对话的持有状态（main-conversation.md 输出 3）。 */
export type MainState =
    | {readonly state: "none"}
    | {readonly state: "opening"}
    | {readonly state: "held"}
    | {readonly state: "failed"; readonly code: string}
    | ({readonly state: "unavailable"} & BotUnavailable);

const MainStateSchema = Type.Union([
    Type.Object({state: Type.Literal("none")}, {additionalProperties: false}),
    Type.Object({state: Type.Literal("opening")}, {additionalProperties: false}),
    Type.Object({state: Type.Literal("held")}, {additionalProperties: false}),
    Type.Object({state: Type.Literal("failed"), code: Type.String()}, {additionalProperties: false}),
    Type.Object({state: Type.Literal("unavailable"), ...UnavailableShape}, {additionalProperties: false}),
]);

/**
 * `unread`：“看到”之后的计数消息数，还没数完（持有之后补数之前、没有持有）为 null；`latestSeq` 是最新一条计数消息的 seq，没有未读时
 * 等于 `seenSeq`；`seenSeq` 是“看到”的位置（main-conversation.md 的未读）。`last` 是最后一条计数消息的摘要与时间（bots.md 输出 7），
 * 没有持有、还没补完时只有补数期间到的，再往前找不到为 null。
 */
const BotLastSchema = Type.Object({text: Type.String(), at: Type.Number()}, {additionalProperties: false});
export type BotLast = Static<typeof BotLastSchema>;
/** 头像（bots.md 输出 7）：`version` 是头像版本（路由此刻给的那份图的 ETag 值，给不出图时为 null），`custom` 是有没有用户头像。 */
const BotAvatarSchema = Type.Object({version: Type.Union([Type.String(), Type.Null()]), custom: Type.Boolean()}, {additionalProperties: false});
export type BotAvatar = Static<typeof BotAvatarSchema>;
/**
 * 一场聊天的人设与记忆状态（memory.md 输出 11）：`personaChanged` 是磁盘上的人设与这一场取快照时的不同；`memory` 是记忆的问题（读不了、
 * frontmatter 写坏、常驻部分放不全），没有问题为空数组。主对话没持有、副聊天没打开时是“没有问题”。
 */
const MemoryProblemSchema = Type.Union([Type.Literal("unreadable"), Type.Literal("frontmatter"), Type.Literal("incomplete")]);
export type MemoryProblem = Static<typeof MemoryProblemSchema>;
const BotHealthSchema = Type.Object({personaChanged: Type.Boolean(), memory: Type.Array(MemoryProblemSchema)}, {additionalProperties: false});
export type BotHealth = Static<typeof BotHealthSchema>;
const Count = Type.Integer({minimum: 0});
const DispatchedSchema = Type.Object({running: Count, waiting: Count}, {additionalProperties: false});
/** 一个 bot 全部聊天的合计（chats.md 输出 8）。 */
const BotChatsSummarySchema = Type.Object({count: Count, unreadOthers: Count, waiting: Count, dispatched: DispatchedSchema}, {additionalProperties: false});
export type BotChatsSummary = Static<typeof BotChatsSummarySchema>;

/** 聊天记录里的一项不能用的原因（chats.md 输出 9）。 */
const ChatUnavailableCodeSchema = Type.Union([Type.Literal("record-invalid"), Type.Literal("unsupported-backend")]);
export type ChatUnavailableCode = Static<typeof ChatUnavailableCodeSchema>;
/** 一场聊天（chats.md 输出 2）：`unavailable` 是这一场的记录不能用，或整个 bot 不能用的原因。 */
const ChatItemSchema = Type.Object({
    chatId: Type.String(),
    sessionId: Type.String(),
    title: Type.Union([Type.String(), Type.Null()]),
    folded: Type.Boolean(),
    project: Type.Union([Type.String(), Type.Null()]),
    createdAt: Type.Union([Type.Integer(), Type.Null()]),
    unread: Type.Union([Count, Type.Null()]),
    unreadMore: Type.Boolean(),
    seenSeq: Count,
    latestSeq: Count,
    last: Type.Union([BotLastSchema, Type.Null()]),
    activity: Type.Union([Type.Literal("idle"), Type.Literal("running"), Type.Literal("waiting")]),
    dispatched: DispatchedSchema,
    main: Type.Union([MainStateSchema, Type.Null()]),
    unavailable: Type.Union([Type.Object({code: Type.Union([UnavailableCodeSchema, ChatUnavailableCodeSchema])}, {additionalProperties: false}), Type.Null()]),
    health: BotHealthSchema,
}, {additionalProperties: false});
export type ChatItem =Static<typeof ChatItemSchema>;

const BotItemSchema = Type.Object({
    id: Type.String(),
    name: Type.String(),
    main: MainStateSchema,
    unread: Type.Union([Type.Integer({minimum: 0}), Type.Null()]),
    latestSeq: Type.Integer({minimum: 0}),
    seenSeq: Type.Integer({minimum: 0}),
    last: Type.Union([BotLastSchema, Type.Null()]),
    avatar: BotAvatarSchema,
    /** 主对话用的 Profile 的键（bot 记录里的 `profile`）：设置页的“岗位”行按它显示名字、打开 Profile 页。 */
    profile: Type.String(),
    /** 置顶值（bots.md 输出 24）：越大越晚置顶，只用来比先后；没置顶为 null。`list()` 的次序不按它排。 */
    pinnedAt: Type.Union([Type.Number(), Type.Null()]),
    health: BotHealthSchema,
    chats: BotChatsSummarySchema,
},{additionalProperties: false});
export type BotItem = Static<typeof BotItemSchema>;

const NoDetail = Type.Object({}, {additionalProperties: false});
const Detail = Type.Object({detail: Type.String()}, {additionalProperties: false});
/** `invalid-name` 的详情（bots.md 输出 10）：`problem` 给页面写原因，`detail` 是说明。 */
const NameProblem = Type.Object({problem: Type.Union([Type.Literal("empty"), Type.Literal("too-long"), Type.Literal("control")]), detail: Type.String()}, {additionalProperties: false});
/** `ensureMain` 的失败：`header`、`create`、`hold` 交回的码带可选的详情（main-conversation.md“失败与恢复”）。 */
const AnyDetail = Type.Optional(Type.Record(Type.String(), Type.Unknown()));
const OpenDetail = Type.Object({detail: AnyDetail}, {additionalProperties: false});
/** `bot-unavailable` 的详情同持有状态里的 `{code, profile, problem?}`（main-conversation.md“失败与恢复”）。 */
const UnavailableDetail = Type.Object(UnavailableShape, {additionalProperties: false});
const MAIN_CODES = ["session-busy", "log-corrupt", "log-broken", "needs-migration", "storage-failed", "session-not-found", "session-exists", "invalid-session-id", "session-incomplete", "unknown-profile", "open-failed", "profile-invalid", "invalid-initial", "invalid-owner", "extension-missing", "dependency-missing", "dependency-cycle"] as const;
const ENSURE_ERRORS = {
    "unknown-bot": NoDetail,
    "owner-mismatch": NoDetail,
    "bot-unavailable": UnavailableDetail,
    ...(Object.fromEntries(MAIN_CODES.map((code) => [code, OpenDetail])) as {readonly [Code in (typeof MAIN_CODES)[number]]: typeof OpenDetail}),
};
/** `chat-unavailable` 的详情（chats.md 输出 9）。 */
const ChatUnavailableDetail = Type.Object({code: ChatUnavailableCodeSchema}, {additionalProperties: false});

/**
 * 远程服务（bots.md 输出 7）：先订阅 `botsChanged` 再取 `list`，`onResync` 时重取。版本 2：`list` 的项多了必有的 `last`，版本 1 的客户端读不了。
 * 版本 3：`ensureMain` 会得 `session-incomplete`（main-conversation.md 输出 9）；调用方按自己那份合同核对失败码，旧窗口会把它报成
 * `provider-error`，升版本让它得 `version-changed`。版本 4：`list` 的项多了必有的 `avatar` 与 `profile`，多了 `rename`（bots.md 输出 7、10、17）。
 * 版本 5：持有状态多了 `unavailable`，`ensureMain` 会得 `bot-unavailable`（main-conversation.md 输出 3、10）；版本 4 的窗口读不了这个状态、
 * 不认识这个码，升版本让它得 `version-changed`。版本 6：多了新建、删除与置顶的方法，`list` 的项多了必有的 `pinnedAt`（bots.md 输出
 * 20–24）。版本 7：`list` 的项多了必有的 `health`（memory.md 输出 11）；版本 6 的窗口读不了它，升版本让它得 `version-changed`。版本 8：
 * 多了几场聊天的方法与事件（chats.md），`markSeen` 收 `chatId`，`list` 的项多了必有的 `chats`，不可用的原因多了两种。版本 9：多了
 * `setProfile`（bots.md 输出 33）。
 *
 * 停止中在途的 `create`、`remove`、`setProfile`、`setPinned`、`createChat`、`setFolded`、`removeChat` 不能以业务码 `unavailable` 交回（那是通道保留的码，合同里不能声明）：服务端按提供方失败交回，见入口。
 */
export const botsContract = defineRemoteService({
    id: "nbook.bots/bots",
    version: 9,
    provider: "server",
    callers: ["browser"],
    methods: {
        list: {input: Type.Object({}, {additionalProperties: false}), output: Type.Array(BotItemSchema), effect: "read"},
        ensureMain: {
            input: Type.Object({botId: Type.String()}, {additionalProperties: false}),
            output: Type.Object({sessionId: Type.String()}, {additionalProperties: false}),
            effect: "write",
            errors: ENSURE_ERRORS,
        },
        /** 记“看到”（main-conversation.md 的未读，chats.md 输出 6）：不给 `chatId` 是主聊天；`through` 截到最新的计数消息，小于已存的不动。 */
        markSeen: {
            input: Type.Object({botId: Type.String(), chatId: Type.Optional(Type.String()), through: Type.Integer({minimum: 0})}, {additionalProperties: false}),
            output: Type.Object({seenSeq: Type.Integer({minimum: 0})}, {additionalProperties: false}),
            effect: "write",
            errors: {"unknown-bot": NoDetail, "unknown-chat": NoDetail, "storage-failed": Type.Object({detail: Type.String()}, {additionalProperties: false})},
        },
        /** 一个 bot 的几场聊天，主聊天在第一个（chats.md 输出 2）；先订阅 `chatsChanged` 再取，`onResync` 时重取。 */
        chats: {input: Type.Object({botId: Type.String()}, {additionalProperties: false}), output: Type.Array(ChatItemSchema), effect: "read", errors: {"unknown-bot": NoDetail}},
        /** 新开一场（chats.md 输出 3）：交回时 `chats` 里已有它、`chatsChanged` 已推出。`chat-create-failed` 的 `code` 是断在哪一步交回的码。 */
        createChat: {
            input: Type.Object({botId: Type.String(), title: Type.Optional(Type.String({maxLength: CHAT_TITLE_MAX}))}, {additionalProperties: false}),
            output: Type.Object({chatId: Type.String(), sessionId: Type.String()}, {additionalProperties: false}),
            effect: "write",
            errors: {"unknown-bot": NoDetail, "bot-unavailable": UnavailableDetail, "too-many-chats": NoDetail, "chat-create-failed": Type.Object({code: Type.String()}, {additionalProperties: false}), "storage-failed": Detail},
        },
        /** 核对这一场能用、交回会话 id（chats.md 输出 5）；主聊天同 `ensureMain`。 */
        openChat: {
            input: Type.Object({botId: Type.String(), chatId: Type.String()}, {additionalProperties: false}),
            output: Type.Object({sessionId: Type.String()}, {additionalProperties: false}),
            effect: "write",
            errors: {...ENSURE_ERRORS, "unknown-chat": NoDetail, "chat-unavailable": ChatUnavailableDetail},
        },
        /** 收起或展开（chats.md 输出 4），几个窗口共用。 */
        setFolded: {
            input: Type.Object({botId: Type.String(), chatId: Type.String(), folded: Type.Boolean()}, {additionalProperties: false}),
            output: Type.Object({folded: Type.Boolean()}, {additionalProperties: false}),
            effect: "write",
            errors: {"unknown-bot": NoDetail, "unknown-chat": NoDetail, "main-chat": NoDetail, "chat-unavailable": ChatUnavailableDetail, "storage-failed": Detail},
        },
        /** 删除一场（chats.md 输出 11）：交回时 `chats` 里已没有它、`chatsChanged` 已推出，它不会再运行。`chat-remove-failed` 时什么都没变。 */
        removeChat: {
            input: Type.Object({botId: Type.String(), chatId: Type.String()}, {additionalProperties: false}),
            output: Type.Object({}, {additionalProperties: false}),
            effect: "write",
            errors: {"unknown-bot": NoDetail, "unknown-chat": NoDetail, "main-chat": NoDetail, "chat-remove-failed": Type.Object({code: Type.String()}, {additionalProperties: false}), "storage-failed": Detail},
        },
        /** 改名（bots.md 输出 10）：交回存下的名字；交回时 `list()` 已是新名字、`botsChanged` 已推出。 */
        rename: {
            input: Type.Object({botId: Type.String(), name: Type.String({maxLength: RENAME_INPUT_MAX})}, {additionalProperties: false}),
            output: Type.Object({name: Type.String()}, {additionalProperties: false}),
            effect: "write",
            errors: {
                "unknown-bot": NoDetail,
                "invalid-name": NameProblem,
                "storage-failed": Detail,
            },
        },
        /** 此刻可用的预设（bots.md 输出 20），按插件 id、再按预设 id 排。 */
        presets: {
            input: Type.Object({}, {additionalProperties: false}),
            output: Type.Array(Type.Object({id: Type.String(), name: Type.String(), plugin: Type.String()}, {additionalProperties: false})),
            effect: "read",
        },
        /** 从预设新建 bot（bots.md 输出 21、22）：交回时 `list()` 的末尾已有它、`botsChanged` 已推出。 */
        create: {
            input: Type.Object({preset: Type.String(), name: Type.String({maxLength: RENAME_INPUT_MAX})}, {additionalProperties: false}),
            output: Type.Object({botId: Type.String()}, {additionalProperties: false}),
            effect: "write",
            errors: {
                "unknown-preset": NoDetail,
                "invalid-name": NameProblem,
                "storage-failed": Detail,
                "create-failed": Detail,
            },
        },
        /** 删除 bot（bots.md 输出 23）：交回时 `list()` 已没有它、`botsChanged` 已推出。`remove-failed` 是提交点之前的失败，bot 原样。 */
        remove: {
            input: Type.Object({botId: Type.String()}, {additionalProperties: false}),
            output: Type.Object({}, {additionalProperties: false}),
            effect: "write",
            errors: {
                "unknown-bot": NoDetail,
                "last-bot": NoDetail,
                "storage-failed": Detail,
                "remove-failed": Type.Object({step: Type.Union([Type.Literal("abort"), Type.Literal("mark")]), detail: Type.String()}, {additionalProperties: false}),
            },
        },
        /** 置顶或取消（bots.md 输出 24）：交回此刻的置顶值；值变了的话交回时 `list()` 已是新值、`botsChanged` 已推出。 */
        /**
         * 换岗位（bots.md 输出 33）：交回时 `list` 已是新岗位、`botsChanged` 已推出。`busy` 是有一场聊天正在回复或等审批；`bot-unavailable`
         * 是要换的岗位不能用。除了 `storage-failed` 之外的失败都什么都没变。
         */
        setProfile: {
            input: Type.Object({botId: Type.String(), profile: Type.String({maxLength: RENAME_INPUT_MAX})}, {additionalProperties: false}),
            output: Type.Object({profile: Type.String()}, {additionalProperties: false}),
            effect: "write",
            errors: {
                "unknown-bot": NoDetail,
                "bot-unavailable": UnavailableDetail,
                busy: NoDetail,
                "switch-failed": Type.Object({code: Type.String()}, {additionalProperties: false}),
                "storage-failed": Detail,
            },
        },
        setPinned: {
            input: Type.Object({botId: Type.String(), pinned: Type.Boolean()}, {additionalProperties: false}),
            output: Type.Object({pinnedAt: Type.Union([Type.Number(), Type.Null()])}, {additionalProperties: false}),
            effect: "write",
            errors: {"unknown-bot": NoDetail, "storage-failed": Detail},
        },
    },
    events: {
        botsChanged: {filter: Type.Object({}, {additionalProperties: false}), payload: Type.Array(BotItemSchema)},
        /** 这个 bot 的 `chats` 结果变了（chats.md 输出 7）。 */
        chatsChanged: {filter: Type.Object({}, {additionalProperties: false}), payload: Type.Object({botId: Type.String()}, {additionalProperties: false})},
    },
});
