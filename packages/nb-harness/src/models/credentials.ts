/**
 * 凭据库：OMP 的 `AuthStorage`（SQLite），只经它公开的 `credentials` 接口读写，不碰它的表（软删除、多行、版本迁移由
 * OMP 管）。一家服务商可以有两种行（docs/specs/models/service.md 输出 2）：
 *
 * - API Key 行：读 `credentials.list(provider)` 里 `type === "api_key"` 的活动行。不用 OMP 的 `has`／`get`，它们把 OAuth 也算上。
 * - 登录行（`type === "oauth"`，用订阅账号登录得到的令牌）：只有登录型服务商有，形状见 `LoginCredential`。
 *
 * 写入按行：写 API Key 插入新行、再删这家旧的 API Key 行，不碰登录行；写登录行经 OMP 的 `upsert`（按账号身份更新同一行；OMP
 * 同时删掉这家的 API Key 行），再删这家别的登录行，一家只留一个账号。不用 OMP 的 `set`：它整家替换，会连另一种行一起删。
 * 内存里的快照以本进程的写为准（一个状态根只有一个服务端，ADR 0033）；库被外部工具改了要重开才看得到。
 */

import {AuthStorage} from "@oh-my-pi/pi-ai";

/**
 * 登录行：订阅账号登录得到的令牌与刷新、注销要用的注册信息。令牌是凭据，和 API Key 一样只进凭据库，不进设置、快照与诊断。
 */
export interface LoginCredential {
    /** 访问令牌；`needsLogin` 时为空串。 */
    readonly access: string;
    /** 刷新令牌（会轮换，存最新的那枚）；`needsLogin` 时为空串。 */
    readonly refresh: string;
    /** 访问令牌到期的时刻（毫秒）。 */
    readonly expires: number;
    /** 这次注册发回的 client（刷新、注销、重新登录都用它）。 */
    readonly clientId: string;
    /** 登录时用的主机 id；同一个状态根不变。 */
    readonly hostId: string;
    /** 账号身份（ID 令牌的 `sub`）。 */
    readonly subject: string;
    readonly email?: string;
    /** 上次的 ID 令牌：重新登录时作 `id_token_hint`，免得用户再选账号。 */
    readonly idToken?: string;
    /** 授予的 scope。 */
    readonly scopes: readonly string[];
    /** 刷新遇到失效码之后为真：令牌已清空，要重新登录；注册信息留着给重新登录用。 */
    readonly needsLogin?: true;
}

export interface CredentialStore {
    /** 有 API Key 的服务商。同步，读 OMP 的内存快照。 */
    providers(): ReadonlySet<string>;
    /** 这家的 API Key；没有时为 null。多行时取最新写的那行。 */
    get(provider: string): string | null;
    /** 写 API Key：写入后才 resolve，之后 `get`、`providers` 立即反映。不碰这家的登录行。 */
    set(provider: string, key: string): Promise<void>;
    /** 删掉这家在库里的全部凭据（两种行都删）。 */
    clear(provider: string): Promise<void>;
    /** 这家的登录行；没有时为 null。 */
    login(provider: string): LoginCredential | null;
    /** 写登录行：同一账号更新原行，换了账号时旧账号的行删掉；这家的 API Key 行一并删掉。 */
    setLogin(provider: string, credential: LoginCredential): Promise<void>;
    /** 只删这家的登录行。 */
    clearLogin(provider: string): Promise<void>;
    /** 本进程的写完成后调用（OMP 的快照代次变了）。 */
    onChange(listener: () => void): () => void;
    close(): void;
}

/** 登录行在 OMP 里的标记：只认本层写的登录行，OMP 自己的 OAuth 行（形状不同）不当成登录。 */
const LOGIN_MARK = "nb-login/v1";

const isText = (value: unknown): value is string => typeof value === "string";

/** 库里的一行读回成 `LoginCredential`；不是本层写的或字段不全时为 null。 */
function loginOf(stored: Record<string, unknown>): LoginCredential | null {
    if (stored.nbLogin !== LOGIN_MARK) return null;
    const {access, refresh, expires, clientId, hostId, accountId, email, idToken, scopes, needsLogin} = stored;
    if (!isText(access) || !isText(refresh) || typeof expires !== "number" || !isText(clientId) || !isText(hostId) || !isText(accountId)) return null;
    return {
        access, refresh, expires, clientId, hostId, subject: accountId,
        ...(isText(email) ? {email} : {}),
        ...(isText(idToken) ? {idToken} : {}),
        scopes: Array.isArray(scopes) ? scopes.filter(isText) : [],
        ...(needsLogin === true ? {needsLogin: true as const} : {}),
    };
}

/**
 * 打开（必要时创建）凭据库：目录不存在时 OMP 以 0700 建，库文件 0600；已有目录不改权限，做不到的平台（Windows）按 OMP
 * 尽力而为。返回前先读一次库，返回时快照已就绪。
 */
export async function openCredentials(path: string): Promise<CredentialStore> {
    const storage = await AuthStorage.create(path);
    const pool = storage.credentials;
    // 打开只建连接，内存快照要先读一次库才有内容。读失败（库损坏、权限）时先关掉已建的连接再抛：调用方拿不到句柄，收不了它。
    try {
        await pool.reload();
    } catch (error) {
        storage.close();
        throw error;
    }
    const active = (provider?: string) => pool.list(provider).filter((row) => row.disabledCause === null);
    const apiKeyRows = (provider?: string) => active(provider).filter((row) => row.credential.type === "api_key");
    const loginRows = (provider: string) => active(provider).flatMap((row) => {
        if (row.credential.type !== "oauth") return [];
        const login = loginOf(row.credential as unknown as Record<string, unknown>);
        return login === null ? [] : [{id: row.id, login}];
    });
    const newest = <T extends {id: number}>(rows: readonly T[]): T | undefined => rows.reduce<T | undefined>((a, b) => (a === undefined || b.id > a.id ? b : a), undefined);
    return {
        providers: () => new Set(apiKeyRows().map((row) => row.provider)),
        get: (provider) => {
            const row = newest(apiKeyRows(provider));
            return row?.credential.type === "api_key" ? row.credential.key : null;
        },
        set: async (provider, key) => {
            // OMP 的 upsert 对 API Key 只在值相同时更新原行，否则插入新行；新行之外的 API Key 行删掉，登录行不动。
            const rows = await pool.upsert(provider, {type: "api_key", key});
            const kept = newest(rows.filter((row) => row.credential.type === "api_key" && row.credential.key === key));
            for (const row of rows) if (row.credential.type === "api_key" && row.id !== kept?.id) await pool.removeById(provider, row.id);
        },
        clear: (provider) => pool.remove(provider),
        login: (provider) => newest(loginRows(provider))?.login ?? null,
        setLogin: async (provider, login) => {
            const {subject, ...rest} = login;
            // `accountId` 是 OMP 认的账号身份：同一账号再登录、刷新都更新原行。
            const rows = await pool.upsert(provider, {type: "oauth", ...rest, accountId: subject, nbLogin: LOGIN_MARK} as never);
            const kept = newest(rows.filter((row) => row.credential.type === "oauth" && row.credential.accountId === subject));
            for (const row of rows) if (row.credential.type === "oauth" && row.id !== kept?.id) await pool.removeById(provider, row.id);
        },
        clearLogin: async (provider) => {
            for (const row of loginRows(provider)) await pool.removeById(provider, row.id);
        },
        onChange: (listener) => pool.onGeneration(() => listener()),
        close: () => storage.close(),
    };
}
