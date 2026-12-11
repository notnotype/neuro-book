import type {Database} from "bun:sqlite";
import type {Context} from "hono";

/** 本包要让请求失败时用的码；由模块的 `fail` 构造成它自己的失败类型。 */
export type BffFailureCode = "unauthenticated" | "forbidden" | "consent_required" | "account_banned" | "unavailable" | "bad_request" | "payload_too_large";

export type BffFail = (code: BffFailureCode, message: string) => Error;

export interface BffUser {
    readonly id: number;
    readonly username: string;
    readonly displayName: string;
    readonly role: "user" | "admin";
}

export interface AuthenticatedUser {
    readonly sessionHash: string;
    readonly grantId: string;
    readonly userId: number;
    readonly username: string;
    readonly displayName: string;
    readonly role: "user" | "admin";
    /** 管理员实时复核完成时的单调时钟时间戳（用于写事务内 2 秒门控）。 */
    readonly checkedMonoMs: number;
}

/**
 * - `public_read`：只读本地未过期会话，不问账号站（公开页面上可选的登录身份）；
 * - `checked`：距上次复核超过 `recheckSeconds` 时问账号站（读自己的东西与普通写）；
 * - `admin_realtime`：每次都问，且要求复核结果是管理员。
 */
export type SessionMode = "public_read" | "checked" | "admin_realtime";

export interface BffOptions {
    /** 模块自己的库连接；本包只在同步语句与同步事务里用它。 */
    readonly db: Database;
    readonly clock: {now(): number};
    readonly log: {
        warn(event: string, message: string, fields?: Readonly<Record<string, unknown>>): void;
        error(event: string, message: string, fields?: Readonly<Record<string, unknown>>): void;
    };
    /** 日志事件名的前缀，例如 `novels`。 */
    readonly logEventPrefix: string;
    /** 账号站的 origin，也是 OIDC 的签发者。 */
    readonly siteUrl: string;
    /** 本站的 origin：回调地址与同源检查用它。 */
    readonly origin: string;
    readonly config: {
        readonly clientId: string;
        readonly clientSecret: string;
        /** 账号站的内网地址；为 null 时后端调用走进程内的两个函数。 */
        readonly internalUrl: string | null;
        readonly recheckSeconds: number;
    };
    readonly cookieNames: {readonly session: string; readonly oidcBind: string};
    readonly hashDomains: {readonly session: string; readonly oidcState: string; readonly oidcBind: string};
    /** 登录失败页的 `<title>`。 */
    readonly errorPageTitle: string;
    /** 超限时抛出模块自己的限流失败。 */
    readonly loginLimiter: {checkIp(ip: string | null): void};
    readonly clientIp: (c: Context) => string | null;
    readonly oauthBackchannel: ((request: Request) => Promise<Response>) | undefined;
    readonly firstPartyIdentity: (request: Request) => Promise<Response>;
    /** 模块里账号资料的投影：会话本身只记账号 id。 */
    readonly projection: {
        read(userId: number): Omit<BffUser, "id"> | null;
        write(user: BffUser, nowMs: number): void;
    };
    readonly fail: BffFail;
    /** 认出模块自己的失败并给出它的 HTTP 状态；认不出的返回 undefined。登录回调的错误页按它定状态码。 */
    readonly failureStatus: (error: unknown) => number | undefined;
    /** 与写下会话行在同一个事务里调用。 */
    readonly onLogin: (login: {readonly userId: number; readonly grantId: string; readonly issuedAt: number}) => void;
    /** 复核得知账号被封禁时调用，在删掉本地会话之前。 */
    readonly onAccountInactive: (userId: number, reason: "banned") => void;
}
