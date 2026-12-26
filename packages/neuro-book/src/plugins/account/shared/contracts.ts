/**
 * `nbook.account` 的合同（docs/specs/runtime/account-login.md）：两项设置、登录状态的记录与远程服务 `nbook.account/account`。
 * 两端共用，不碰 DOM、Bun 与 Node API。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";
import type {Ref} from "vue";

import type {WrittenSettingsSectionDeclaration} from "nbook/plugins/settings/shared/sections";
import {defineSetting} from "nbook/shared/settings";
import {defineRecord} from "nbook/shared/storage";

/** 官方站上登记的 NeuroBook 公开客户端 id（不是密钥，写在代码里没有问题）。 */
export const OFFICIAL_CLIENT_ID = "qAbNwwsdhosZMIXZBinXMGDYjjZLfeAE";

/** 设置窗口“高级”页里的“账号服务”：平时不用动，切到测试站时才改。 */
export const ACCOUNT_SECTION = "nbook.account";
export const ACCOUNT_SECTION_DECLARATION: WrittenSettingsSectionDeclaration = {
    title: {"zh-CN": "账号服务", "en-US": "Account Service"},
    icon: "i-lucide-circle-user-round",
    category: "app",
    place: "advanced",
    order: 50,
    keywords: [{"zh-CN": "登录、账号客户端 id", "en-US": "sign in, issuer, account client id"}],
};

/** 官方站账号服务的签发者地址（origin）；缺省是生产站。 */
export const issuerSetting = defineSetting({
    plugin: "nbook.account",
    name: "issuer",
    schema: Type.String(),
    default: "https://account.neurobook.net",
    title: {"zh-CN": "账号服务的地址", "en-US": "Account service address"},
    description: {"zh-CN": "只写到域名与端口", "en-US": "Host and port only"},
    layers: ["user"],
    section: ACCOUNT_SECTION,
    order: 10,
});

/**
 * 登记在官方站的公开客户端 id（公开客户端：没有密钥，走 PKCE；回调 `http://127.0.0.1/api/nbook.account/callback`）。
 * 缺省是正式站上登记的那个；用户层可覆盖（切到测试站时换成测试站的），显式写成空串表示关掉登录，登录按钮不可用。
 */
export const clientIdSetting = defineSetting({
    plugin: "nbook.account",
    name: "clientId",
    schema: Type.String(),
    default: OFFICIAL_CLIENT_ID,
    title: {"zh-CN": "客户端 ID", "en-US": "Client ID"},
    description: {"zh-CN": "留空就不能登录", "en-US": "Leave empty to turn sign-in off"},
    layers: ["user"],
    section: ACCOUNT_SECTION,
    order: 20,
});

const Profile = Type.Object({sub: Type.String({minLength: 1}), username: Type.Union([Type.String(), Type.Null()]), name: Type.Union([Type.String(), Type.Null()])}, {additionalProperties: false});

/**
 * 持久化的登录状态：用户 user 分区的一条记录（服务端入口独占读写，令牌不进作品目录、不发往浏览器）。官方站不发刷新令牌，
 * 访问令牌 1 小时后过期，过期后保留资料、要求重新登录。
 */
export const SessionSchema = Type.Object({
    profile: Profile,
    accessToken: Type.String({minLength: 1}),
    /** 访问令牌过期的时刻（毫秒时间戳）。 */
    expiresAt: Type.Number(),
    signedInAt: Type.Number(),
    /** 是哪个签发者与客户端发的：设置改了就当作没有登录（别的站发的令牌不能拿去问新站）。 */
    issuer: Type.String(),
    clientId: Type.String(),
}, {additionalProperties: false});
export type Session = Static<typeof SessionSchema>;

export const ACCOUNT_RECORD = defineRecord({
    key: "account.state",
    scope: "user",
    locality: "shared",
    version: 1,
    schema: Type.Object({
        /** 用户在引导里选了“先不登录”；登录成功后清掉。 */
        skipped: Type.Boolean(),
        session: Type.Union([SessionSchema, Type.Null()]),
    }, {additionalProperties: false}),
});

export type AccountPhase = "signed-out" | "pending" | "signed-in" | "expired";

export const AccountStatusSchema = Type.Object({
    phase: Type.Union([Type.Literal("signed-out"), Type.Literal("pending"), Type.Literal("signed-in"), Type.Literal("expired")]),
    /** 这个版本配置了登录（客户端 id 非空且签发者地址合格）；没有时界面不给登录入口。 */
    configured: Type.Boolean(),
    skipped: Type.Boolean(),
    /** `signed-in` 与 `expired` 时有；`expired` 保留上次的资料，让界面写“某某，请重新登录”。 */
    account: Type.Union([Profile, Type.Null()]),
    expiresAt: Type.Union([Type.Number(), Type.Null()]),
    /** 最近一次登录失败的原因码；开始新的登录、成功或退出时清掉。 */
    lastError: Type.Union([Type.String(), Type.Null()]),
    /** 免费额度位：额度服务上线前恒为 null，界面按“没有额度信息”处理。 */
    quota: Type.Null(),
}, {additionalProperties: false});
export type AccountStatus = Static<typeof AccountStatusSchema>;

const Empty = Type.Object({}, {additionalProperties: false});

export const accountRemoteContract = defineRemoteService({
    id: "nbook.account/account",
    version: 1,
    provider: "server",
    callers: ["browser", "tui"],
    methods: {
        status: {input: Empty, output: AccountStatusSchema, effect: "read"},
        /**
         * 开始登录：返回要在浏览器里打开的授权地址。`origin` 是发起页面的 origin（回调要回到这个服务端，端口取它的）。
         * 之后界面轮询 `status`：`pending` 变成 `signed-in` 或带 `lastError` 的 `signed-out`。
         */
        login: {
            input: Type.Object({origin: Type.String({minLength: 1})}, {additionalProperties: false}),
            output: Type.Object({url: Type.String()}, {additionalProperties: false}),
            effect: "write",
            errors: {
                "not-configured": Empty,
                "invalid-origin": Empty,
                "invalid-issuer": Empty,
                "discovery-failed": Type.Object({detail: Type.String()}, {additionalProperties: false}),
            },
        },
        /** 放弃进行中的登录。 */
        cancel: {input: Empty, output: Empty, effect: "write"},
        /** 退出：先清本地，再向官方站撤销令牌（失败只记诊断，不影响退出）。 */
        logout: {input: Empty, output: Type.Object({revoked: Type.Boolean()}, {additionalProperties: false}), effect: "write"},
        /** 记下“先不登录”（引导里的跳过）；`skipped: false` 取消。 */
        skip: {input: Type.Object({skipped: Type.Boolean()}, {additionalProperties: false}), output: Empty, effect: "write"},
    },
});

/** 发起登录没有成功的原因：前四个是 `login` 的业务码，`unavailable` 是连不上本机服务。 */
export type LoginStartError = "not-configured" | "invalid-origin" | "invalid-issuer" | "discovery-failed" | "unavailable";

/** 窗口里账号的当前样子：界面只画它。 */
export interface AccountView {
    /** 最近一次读到的状态；第一次读到之前为 null。 */
    readonly status: AccountStatus | null;
    /** 读状态失败（服务端入口没激活或已停止）：界面按“暂时连不上”处理。 */
    readonly unavailable: boolean;
    /** `login` 在途：授权地址还没拿到。 */
    readonly starting: boolean;
    /** 这个窗口发起的登录的授权地址：等待授权时一直给用户留着（登录页被关掉、开到了别的窗口后面时能再点开）；不在等待或刷新过页面时为 null。 */
    readonly loginUrl: string | null;
    /** 浏览器拦了弹出窗口：登录页没有打开，要用户自己点 `loginUrl`。 */
    readonly blocked: boolean;
    readonly startError: LoginStartError | null;
}

/**
 * 账号的窗口服务（向导的登录步骤与书架头像共用同一份状态与轮询）：状态只在 `pending` 时轮询，入口停止时停。
 * 令牌不在这里：服务端不把它给界面（account-login.md 输出 4）。
 */
export interface AccountWindowService {
    readonly view: Readonly<Ref<AccountView>>;
    refresh(): Promise<void>;
    /** 取授权地址并在浏览器里打开；返回时登录已发起（之后看 `view.status.phase`）或失败（看 `view.startError`）。 */
    login(): Promise<void>;
    cancel(): Promise<void>;
    logout(): Promise<void>;
    skip(skipped: boolean): Promise<void>;
}

export const accountWindowKey: ServiceKey<AccountWindowService> = defineServiceKey<AccountWindowService>("nbook.account/window");
