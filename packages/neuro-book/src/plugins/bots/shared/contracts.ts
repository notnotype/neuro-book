/**
 * bot 的合同（docs/specs/bots/bots.md、main-conversation.md）：贡献点 `bots.presets`、远程服务 `nbook.bots/bots` 与主对话的持有状态。
 * 前后端共用，不引 Node。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import type {ContributionPointDefinition} from "@notnotype/nb-runtime/plugins";
import {defineRemoteService} from "@notnotype/nb-runtime/remote";

export const BOTS_PLUGIN = "nbook.bots";
export const PRESETS_POINT = "bots.presets";
/**
 * 岗位 Profile（bots.md 输出 3）。key 沿用已发布的名字，岗位现在是星璃（v0.19.2 及以前是一个不绑书的常驻岗位）；已有 bot 记录、会话头、Profile 设置与笔记目录
 * 都按这个 key 存，换 key 要迁移用户状态，所以不换。
 */
export const COMPANION_PROFILE = "nbook.bots.companion";
/** 缺省预设与缺省 bot（bots.md 输出 2、4）：首次启动建的 bot 的 id 固定是它；之后新建的 id 由服务端分配（输出 22）。 */
export const DEFAULT_PRESET = "nbook.bots.lyra";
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

/**
 * 头像的地址（bots.md 输出 9）：浏览器拿它当 `<img>` 的 `src`。带上头像版本（`list()` 项的 `avatar.version`）：换了头像地址就变，浏览器
 * 不拿同一地址的旧图（view.md 输出 2）；路由不看查询参数。
 */
export const avatarUrl = (botId: string, version: string | null): string => `/api/${BOTS_PLUGIN}/avatar/${encodeURIComponent(botId)}${version === null ? "" : `?v=${encodeURIComponent(version)}`}`;

/** 预设头像路由在 `nbook.bots` 路由下的路径（bots.md 输出 20）：服务端按它挂路由，浏览器按它拼地址（`presetAvatarUrl`）。 */
export const PRESET_AVATAR_PATH = "/preset-avatar";

/** 预设头像的地址（bots.md 输出 20）：新建对话框拿它当 `<img>` 的 `src`，图取不到时画名字的第一个字。 */
export const presetAvatarUrl = (presetId: string): string => `/api/${BOTS_PLUGIN}${PRESET_AVATAR_PATH}/${encodeURIComponent(presetId)}`;

/** bot 名字的上限（bots.md“输入与前置条件”），按码点数。 */
export const BOT_NAME_MAX = 40;
/** `rename` 与 `create` 收的名字的上限：更长的由通道按 `invalid-input` 拒收，不进名字的规则（bots.md 输出 10、21）。 */
export const RENAME_INPUT_MAX = 1000;

export type BotNameProblem = "empty" | "too-long" | "control";
export type BotNameCheck = {readonly ok: true; readonly name: string} | {readonly ok: false; readonly problem: BotNameProblem; readonly detail: string};

/**
 * bot 名字的规则（bots.md“输入与前置条件”）：去掉首尾空白后 1–40 个码点、不含 Unicode 的 Cc 控制字符。改名、“Bot”页与预设的校验都用这
 * 一份。交回去掉空白的名字；不合时交回哪一条不合（`problem` 给程序分支，`detail` 给人看）。
 */
export function normalizeBotName(raw: string): BotNameCheck {
    const name = raw.trim();
    if (name === "") return {ok: false, problem: "empty", detail: "名字是空的"};
    const length = [...name].length;
    if (length > BOT_NAME_MAX) return {ok: false, problem: "too-long", detail: `名字至多 ${String(BOT_NAME_MAX)} 个字符，这个有 ${String(length)} 个`};
    if (/\p{Cc}/u.test(name)) return {ok: false, problem: "control", detail: "名字里不能有换行、制表这类控制字符"};
    return {ok: true, name};
}

/** 预设文件的上限（bots.md“输入与前置条件”）。 */
export const PERSONA_MAX_BYTES = 256 * 1024;
export const AVATAR_MAX_BYTES = 1024 * 1024;
export const AVATAR_EXTENSIONS = ["png", "jpg", "jpeg", "webp"] as const;
export const SEED_MAX_FILES = 200;
export const SEED_MAX_BYTES = 4 * 1024 * 1024;

/** `bots.presets` 的声明；贡献 id 就是预设 id。名字照 bot 名字的规则，由贡献点的 `validate` 核对（`normalizeBotName`）。 */
export const PresetDeclarationSchema = Type.Object({
    name: Type.String({minLength: 1}),
    avatar: Type.String({minLength: 1}),
    profile: Type.String({minLength: 1}),
    persona: Type.String({minLength: 1}),
    memorySeed: Type.Optional(Type.String({minLength: 1})),
}, {additionalProperties: false});
export type BotPresetDeclaration = Static<typeof PresetDeclarationSchema>;

/** 插件包里的相对路径：用 `/` 分段，没有空段、`.`、`..`，不以 `/` 开头，没有反斜杠与冒号（协议、盘符）。 */
export function presetPathProblem(field: string, path: string): string | null {
    if (path.startsWith("/") || path.includes("\\") || path.includes(":")) return `${field} 要写成插件包里的相对路径（用 / 分段，不带协议或盘符）：${path}`;
    if (path.split("/").some((segment) => segment === "" || segment === "." || segment === "..")) return `${field} 不能有空段、. 或 ..：${path}`;
    return null;
}

export const presetsPoint: ContributionPointDefinition<BotPresetDeclaration> = {
    id: PRESETS_POINT,
    implementation: "none",
    idPrefix: "plugin",
    schema: PresetDeclarationSchema,
    validate: ({declaration}) => {
        // 预设的名字原样成为 bot 的名字：首尾带空白的不收，免得存下的与 `rename` 存下的形状不同。
        const name = normalizeBotName(declaration.name);
        if (!name.ok) return `name 不合 bot 名字的规则：${name.detail}`;
        if (name.name !== declaration.name) return "name 的首尾不能有空白";
        const paths: [string, string | undefined][] = [["avatar", declaration.avatar], ["persona", declaration.persona], ["memorySeed", declaration.memorySeed]];
        for (const [field, path] of paths) {
            const problem = path === undefined ? null : presetPathProblem(field, path);
            if (problem !== null) return problem;
        }
        return null;
    },
};

/**
 * bot 为什么不可用（main-conversation.md 输出 10）：`code` 是原因，`profile` 是 bot 的 Profile 的 key，`problem` 是 Profile 目录给的原因
 * （或持有后快照只读的 `tools-missing`），有才带。`problem` 只约定有 `code`，别的键照目录原样带上（目录的原因以后可能多出种类）。
 */
export type UnavailableCode = "unknown-profile" | "profile-unavailable" | "profile-invalid";
const UnavailableShape = {
    code: Type.Union([Type.Literal("unknown-profile"), Type.Literal("profile-unavailable"), Type.Literal("profile-invalid")]),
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
}, {additionalProperties: false});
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

/**
 * 远程服务（bots.md 输出 7）：先订阅 `botsChanged` 再取 `list`，`onResync` 时重取。版本 2：`list` 的项多了必有的 `last`，版本 1 的客户端读不了。
 * 版本 3：`ensureMain` 会得 `session-incomplete`（main-conversation.md 输出 9）；调用方按自己那份合同核对失败码，旧窗口会把它报成
 * `provider-error`，升版本让它得 `version-changed`。版本 4：`list` 的项多了必有的 `avatar` 与 `profile`，多了 `rename`（bots.md 输出 7、10、17）。
 * 版本 5：持有状态多了 `unavailable`，`ensureMain` 会得 `bot-unavailable`（main-conversation.md 输出 3、10）；版本 4 的窗口读不了这个状态、
 * 不认识这个码，升版本让它得 `version-changed`。版本 6：多了新建、删除与置顶的方法，`list` 的项多了必有的 `pinnedAt`（bots.md 输出
 * 20–24）。
 *
 * 停止中在途的 `create`、`remove`、`setPinned` 不能以业务码 `unavailable` 交回（那是通道保留的码，合同里不能声明）：服务端按提供方失败交回，见入口。
 */
export const botsContract = defineRemoteService({
    id: "nbook.bots/bots",
    version: 6,
    provider: "server",
    callers: ["browser"],
    methods: {
        list: {input: Type.Object({}, {additionalProperties: false}), output: Type.Array(BotItemSchema), effect: "read"},
        ensureMain: {
            input: Type.Object({botId: Type.String()}, {additionalProperties: false}),
            output: Type.Object({sessionId: Type.String()}, {additionalProperties: false}),
            effect: "write",
            errors: {
                "unknown-bot": NoDetail,
                "owner-mismatch": NoDetail,
                "bot-unavailable": UnavailableDetail,
                ...(Object.fromEntries(MAIN_CODES.map((code) => [code, OpenDetail])) as {readonly [Code in (typeof MAIN_CODES)[number]]: typeof OpenDetail}),
            },
        },
        /** 记“看到”（main-conversation.md 的未读）：`through` 截到最新的计数消息，小于已存的不动。 */
        markSeen: {
            input: Type.Object({botId: Type.String(), through: Type.Integer({minimum: 0})}, {additionalProperties: false}),
            output: Type.Object({seenSeq: Type.Integer({minimum: 0})}, {additionalProperties: false}),
            effect: "write",
            errors: {"unknown-bot": NoDetail, "storage-failed": Type.Object({detail: Type.String()}, {additionalProperties: false})},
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
        setPinned: {
            input: Type.Object({botId: Type.String(), pinned: Type.Boolean()}, {additionalProperties: false}),
            output: Type.Object({pinnedAt: Type.Union([Type.Number(), Type.Null()])}, {additionalProperties: false}),
            effect: "write",
            errors: {"unknown-bot": NoDetail, "storage-failed": Detail},
        },
    },
    events: {
        botsChanged: {filter: Type.Object({}, {additionalProperties: false}), payload: Type.Array(BotItemSchema)},
    },
});
