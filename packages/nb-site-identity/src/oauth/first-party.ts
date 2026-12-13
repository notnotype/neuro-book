/**
 * 一方派生会话检验与主动撤销（`site.oauth-provider` 输出 18、验收 23；ADR 0065 决策 3）。
 *
 * - 独立子应用 `firstPartyApp` 自带 `Cache-Control: no-store`、`bodySizeLimit` 与 `onError`，既挂在 `createIdentityApp` 下
 *   对外提供 HTTP 接口（仅精确两个 POST 路径豁免 `requireSameOrigin`），又通过同进程函数桥 `firstPartyIdentity` 直接调用，
 *   保证同进程与跨进程 HTTPS 走完全相同的鉴权、校验与错误处理链。
 * - 鉴权只认 `Authorization: Basic`（`client_secret_basic`），绝不读 Cookie：
 *   - 缺头、格式错、客户端不存在、已停用、机密客户端密钥错 → 401 `invalid_credentials`（附 `WWW-Authenticate: Basic`）；
 *   - 客户端存在且未停用，但为公开客户端或未授予 `first_party_session_introspect` → 403 `forbidden`。
 * - 换码签发 `grant_id`：配合 `identity_first_party_revocation_log` 持久化单调水位与权威 `oauthAccessToken` 行核对，
 *   封闭“认领授权码→插令牌”与“插令牌→插 grant”两个并发撤权窗口。
 */

import {createHash, randomBytes, timingSafeEqual} from "node:crypto";

import {Hono, type Context} from "hono";

import {
    FirstPartySessionCheckRequest,
    FirstPartySessionRevokeRequest,
    FirstPartyUserStatusRequest,
    IDENTITY_API_PREFIX,
    IDENTITY_PATHS,
    type FirstPartySessionCheckResponse,
    type FirstPartyUserStatusResponse,
    type Role,
} from "@notnotype/nb-site-identity-contract";

import type {IdentityConnection, IdentityTx} from "../db/connection";
import {libDate} from "../db/library-rows";
import {bodySizeLimit, failureFor, failureResponse, readBody, respondFailure} from "../errors";
import type {IdentityLog} from "../index";
import {consentRequiredIn} from "../session";
import {clientSecretHash} from "./client-secret";
import {revokeAccessTokenById, revokeFirstPartyGrantByHash} from "./revoke";

/** 一方派生会话凭证的最长寿命：14 天（`site.oauth-provider` 输出 18）。 */
export const FIRST_PARTY_GRANT_TTL_MS = 14 * 86_400_000;

/** 域分隔前缀：库内只存 `grant_hash`，不存明文 `grant_id`。 */
const GRANT_HASH_DOMAIN = "nb-site-identity/first-party-grant/v1\0";

/** `Authorization: Basic ...` 方案前缀，按 RFC 7235 不区分大小写且允许多个空格（与库 `decodeBasicCredentials` 一致）。 */
const BASIC_SCHEME = /^Basic +(.*)$/iu;
const BASE64_CHARS = /^[A-Za-z0-9+/]+={0,2}$/u;
export function hashFirstPartyGrant(grantId: string): string {
    return createHash("sha256").update(GRANT_HASH_DOMAIN, "utf8").update(grantId, "utf8").digest("base64url");
}

export function generateFirstPartyGrantId(): string {
    return randomBytes(32).toString("base64url");
}

/**
 * Better Auth 1.7.27 `oauthProvider` 缺省对不透明访问令牌存进 `oauthAccessToken.token` 的哈希（`defaultHasher`：无填充
 * base64url 的 SHA-256）。升级库时若改了默认存法，`first-party.test.ts` 的换码用例会立即失败（登记在包说明升级清单）。
 */
export function hashLibraryOpaqueToken(token: string): string {
    return createHash("sha256").update(token, "utf8").digest("base64url");
}

function formUrlDecode(value: string): string {
    return new URLSearchParams(`v=${value}`).get("v") ?? value;
}

/**
 * 解析 HTTP Basic 客户端凭证（对齐 `@better-auth/core/oauth2` `decodeBasicCredentials`，额外允许空 `clientSecret` 以便
 * 公开客户端可被认出并按 Spec 输出 18 返回 403 `forbidden`）。
 */
export function parseFirstPartyBasicAuth(header: string | null | undefined): {readonly clientId: string; readonly clientSecret: string} | null {
    if (header === null || header === undefined) return null;
    const match = BASIC_SCHEME.exec(header);
    if (match === null) return null;
    const encoded = match[1] ?? "";
    if (encoded === "" || encoded.length % 4 === 1 || !BASE64_CHARS.test(encoded)) return null;
    const decoded = Buffer.from(encoded, "base64").toString("utf8");
    const colon = decoded.indexOf(":");
    if (colon <= 0) return null;
    const rawClientId = decoded.slice(0, colon);
    const rawClientSecret = decoded.slice(colon + 1);
    const clientId = formUrlDecode(rawClientId);
    if (clientId === "") return null;
    return {clientId, clientSecret: rawClientSecret === "" ? "" : formUrlDecode(rawClientSecret)};
}

function secretMatches(presentedSecret: string, storedHash: string | null): boolean {
    if (presentedSecret === "" || storedHash === null) return false;
    const actual = Buffer.from(clientSecretHash(presentedSecret), "utf8");
    const expected = Buffer.from(storedHash, "utf8");
    return actual.byteLength === expected.byteLength && timingSafeEqual(actual, expected);
}

interface ClientAuthRow {
    readonly clientId: string;
    readonly clientSecret: string | null;
    readonly tokenEndpointAuthMethod: string | null;
    readonly disabled: number | null;
    readonly introspect: number;
}

type ClientAuthOutcome = {readonly ok: true; readonly clientId: string} | {readonly ok: false; readonly code: "invalid_credentials" | "forbidden"};

function authenticateFirstPartyClient(tx: IdentityTx, header: string | null | undefined): ClientAuthOutcome {
    const credentials = parseFirstPartyBasicAuth(header);
    if (credentials === null) return {ok: false, code: "invalid_credentials"};
    const row = tx
        .query<ClientAuthRow, [string]>(
            `SELECT o."clientId" AS clientId, o."clientSecret" AS clientSecret, o."tokenEndpointAuthMethod" AS tokenEndpointAuthMethod,
                    o."disabled" AS disabled, COALESCE(fp.introspect, 0) AS introspect
               FROM "oauthClient" o
               LEFT JOIN identity_first_party_client fp ON fp.client_id = o."clientId"
              WHERE o."clientId" = ?`,
        )
        .get(credentials.clientId);
    if (row === null || row.disabled === 1) return {ok: false, code: "invalid_credentials"};
    // 公开客户端未停用：按 Spec 输出 18 回 403 forbidden，不要求密钥。
    if (row.tokenEndpointAuthMethod === "none") return {ok: false, code: "forbidden"};
    if (!secretMatches(credentials.clientSecret, row.clientSecret)) return {ok: false, code: "invalid_credentials"};
    if (row.introspect !== 1) return {ok: false, code: "forbidden"};
    return {ok: true, clientId: row.clientId};
}

function respondClientAuthFailure(c: Context, code: "invalid_credentials" | "forbidden"): Response {
    if (code === "invalid_credentials") c.header("WWW-Authenticate", 'Basic realm="first-party"');
    return respondFailure(c, failureResponse(code));
}

function normalizeRole(role: string | null): Role {
    return role === "admin" ? "admin" : "user";
}

interface GrantJoinRow {
    readonly client_id: string;
    readonly user_id: number;
    readonly expires_at: string;
    readonly revoked_at: string | null;
    readonly username: string | null;
    readonly display_name: string;
    readonly role: string | null;
    readonly banned: number | null;
}

export interface FirstPartyAppOptions {
    readonly conn: IdentityConnection;
    readonly clock: {now(): number};
    readonly termsVersion: string;
    readonly log: Pick<IdentityLog, "warn" | "error">;
}

/** 一方接口挂在 `IDENTITY_API_PREFIX` 下的公共前缀。 */
export const FIRST_PARTY_MOUNT_PREFIX = "/oauth/first-party";

const SESSION_CHECK_SUBPATH = IDENTITY_PATHS.oauthFirstPartySessionCheck.slice(FIRST_PARTY_MOUNT_PREFIX.length);
const SESSION_REVOKE_SUBPATH = IDENTITY_PATHS.oauthFirstPartySessionRevoke.slice(FIRST_PARTY_MOUNT_PREFIX.length);
const USER_STATUS_SUBPATH = IDENTITY_PATHS.oauthFirstPartyUserStatus.slice(FIRST_PARTY_MOUNT_PREFIX.length);

/**
 * 构造一方派生会话检验与主动撤销子应用。
 * 挂在 `FIRST_PARTY_MOUNT_PREFIX`（`/oauth/first-party`）下，自带 `Cache-Control: no-store`、`bodySizeLimit` 与 `onError`。
 */
export function createFirstPartyApp(options: FirstPartyAppOptions): Hono {
    const {conn, clock, termsVersion, log} = options;
    const app = new Hono();

    app.use("*", async (c, next) => {
        await next();
        c.res.headers.set("Cache-Control", "no-store");
    });
    app.use("*", bodySizeLimit);

    app.post(SESSION_CHECK_SUBPATH, async (c) => {
        const authResult = await conn.read((tx) => authenticateFirstPartyClient(tx, c.req.header("Authorization")));
        if (!authResult.ok) return respondClientAuthFailure(c, authResult.code);
        const body = await readBody(c, FirstPartySessionCheckRequest);
        const grantHash = hashFirstPartyGrant(body.grantId);
        const nowIso = libDate(clock.now());
        const response = await conn.read((tx): FirstPartySessionCheckResponse => {
            const row = tx
                .query<GrantJoinRow, [string]>(
                    `SELECT g.client_id, g.user_id, g.expires_at, g.revoked_at,
                            u."username" AS username, u."name" AS display_name, u."role" AS role, u."banned" AS banned
                       FROM identity_first_party_grant g
                       JOIN "user" u ON u."id" = g.user_id
                      WHERE g.grant_hash = ?`,
                )
                .get(grantHash);
            // 凭证不存在或不属于当前客户端：统一按 revoked 处理，不泄漏是否属于其他客户端。
            if (row === null || row.client_id !== authResult.clientId) return {active: false, reason: "revoked"};
            if (row.banned === 1) return {active: false, reason: "banned"};
            if (row.revoked_at !== null) return {active: false, reason: "revoked"};
            if (row.expires_at <= nowIso) return {active: false, reason: "expired"};
            if (consentRequiredIn(tx, row.user_id, termsVersion)) return {active: false, reason: "consent_required"};
            if (row.username === null || row.username === "") throw new Error("first-party grant references a user without username");
            return {
                active: true,
                user: {
                    id: row.user_id,
                    username: row.username,
                    displayName: row.display_name,
                    role: normalizeRole(row.role),
                },
            };
        });
        return c.json(response);
    });

    app.post(SESSION_REVOKE_SUBPATH, async (c) => {
        const authResult = await conn.read((tx) => authenticateFirstPartyClient(tx, c.req.header("Authorization")));
        if (!authResult.ok) return respondClientAuthFailure(c, authResult.code);
        const body = await readBody(c, FirstPartySessionRevokeRequest);
        const grantHash = hashFirstPartyGrant(body.grantId);
        await conn.write((tx) => {
            revokeFirstPartyGrantByHash(tx, grantHash, authResult.clientId, clock.now());
        });
        return c.json({});
    });

    // 输出 19：按用户 id 问本客户端用户的封禁位。范围限定在 identity_first_party_subject（经换码为本客户端登录过的用户）：
    // 不在里面的 id（不存在的、别的客户端的用户）一律回 known:false，彼此不可区分。只回封禁位，不回角色与姓名。
    app.post(USER_STATUS_SUBPATH, async (c) => {
        const authResult = await conn.read((tx) => authenticateFirstPartyClient(tx, c.req.header("Authorization")));
        if (!authResult.ok) return respondClientAuthFailure(c, authResult.code);
        const body = await readBody(c, FirstPartyUserStatusRequest);
        const ids = [...body.userIds].sort((a, b) => a - b);
        const response = await conn.read((tx): FirstPartyUserStatusResponse => {
            const placeholders = ids.map(() => "?").join(", ");
            const rows = tx
                .query<{id: number; banned: number | null}, (string | number)[]>(
                    `SELECT u."id" AS id, u."banned" AS banned
                       FROM identity_first_party_subject s
                       JOIN "user" u ON u."id" = s.user_id
                      WHERE s.client_id = ? AND s.user_id IN (${placeholders})`,
                )
                .all(authResult.clientId, ...ids);
            const known = new Map(rows.map((row) => [row.id, row.banned === 1]));
            return {users: ids.map((id) => ({id, known: known.has(id), banned: known.get(id) === true}))};
        });
        return c.json(response);
    });

    app.all("*", (c) => respondFailure(c, failureResponse("not_found")));
    app.onError((error, c) => respondFailure(c, failureFor(error, log)));
    return app;
}

/**
 * 进程内调用一方接口的函数桥：接受与跨进程 HTTPS 完全相同的完整路径（`/api/identity/v1/oauth/first-party/session-check`、
 * `session-revoke`、`user-status`），不复制请求体流，直接走同一个 `firstPartyApp`。
 */
export function createFirstPartyIdentityHandler(app: Hono): (request: Request) => Promise<Response> {
    const router = new Hono();
    router.route(`${IDENTITY_API_PREFIX}${FIRST_PARTY_MOUNT_PREFIX}`, app);
    router.all("*", (c) => {
        c.header("Cache-Control", "no-store");
        return respondFailure(c, failureResponse("not_found"));
    });
    return (request: Request) => Promise.resolve(router.fetch(request));
}

/** 读当前撤权日志的最大水位（供 `tokenEndpoint` 在调库换码前记录基准）。 */
export function readRevocationWatermark(tx: IdentityTx): number {
    return tx.query<{max_id: number}, []>(`SELECT COALESCE(MAX(id), 0) AS max_id FROM identity_first_party_revocation_log`).get()!.max_id;
}

interface IssuedTokenRow {
    readonly id: number;
    readonly clientId: string;
    readonly userId: number | null;
    readonly authorizationCodeId: string | null;
    readonly revoked: string | null;
}

interface ClientAndUserCheckRow {
    readonly disabled: number | null;
    readonly tokenEndpointAuthMethod: string | null;
    readonly introspect: number;
    readonly userBanned: number | null;
}

export type FirstPartyGrantIssueOutcome =
    | {readonly kind: "not_applicable"}
    | {readonly kind: "issued"; readonly grantId: string}
    | {readonly kind: "rejected"; readonly oauthError: "invalid_grant" | "invalid_client"; readonly status: 400 | 401};

/**
 * 授权码换码返回 200 后，先用只读事务判断本次换码是否涉及一方客户端（当前具一方能力，或 `watermark` 之后发生过
 * 针对该用户/客户端的撤权水位记录且客户端存在）：
 * - 纯第三方客户端且无一方撤权记录：直接返回 `false`，避免为第三方换码额外争抢账号库写锁（`BEGIN IMMEDIATE`）；
 * - 查不到刚发的令牌行（异常情况）：记录告警并放行，避免无端破坏第三方流程。
 */
export function needsFirstPartyGrantIssuance(
    tx: IdentityTx,
    accessToken: string,
    watermark: number,
    log: Pick<IdentityLog, "warn">,
): boolean {
    const tokenHash = hashLibraryOpaqueToken(accessToken);
    const tokenRow = tx
        .query<IssuedTokenRow, [string]>(
            `SELECT "id" AS id, "clientId" AS clientId, "userId" AS userId, "authorizationCodeId" AS authorizationCodeId, "revoked" AS revoked
               FROM "oauthAccessToken"
              WHERE "token" = ?`,
        )
        .get(tokenHash);
    if (tokenRow === null || tokenRow.userId === null) {
        log.warn("identity.oauth_first_party_token_missing", "issued access token row was not found when checking first-party grant eligibility", {});
        return false;
    }
    const client = tx
        .query<{tokenEndpointAuthMethod: string | null; introspect: number; hasFirstPartyRow: number}, [string]>(
            `SELECT o."tokenEndpointAuthMethod" AS tokenEndpointAuthMethod,
                    COALESCE(fp.introspect, 0) AS introspect,
                    CASE WHEN fp.client_id IS NOT NULL THEN 1 ELSE 0 END AS hasFirstPartyRow
               FROM "oauthClient" o
               LEFT JOIN identity_first_party_client fp ON fp.client_id = o."clientId"
              WHERE o."clientId" = ?`,
        )
        .get(tokenRow.clientId);
    if (client === null) return false;
    if (client.introspect === 1 && client.tokenEndpointAuthMethod !== "none") return true;
    // 曾配置过一方能力且在换码窗口内刚被关闭/停用的客户端仍需进写事务拦截。
    if (client.hasFirstPartyRow === 1) {
        const racedClient = tx
            .query<{hit: number}, [number, string]>(
                `SELECT 1 AS hit FROM identity_first_party_revocation_log
                  WHERE id > ? AND client_id = ?
                  LIMIT 1`,
            )
            .get(watermark, tokenRow.clientId);
        if (racedClient !== null) return true;
    }
    return false;
}

/**
 * 授权码换码返回 200 后，根据刚落库的 `oauthAccessToken` 权威行决定是否为一方客户端签发 `grant_id`：
 * - 非一方客户端（`introspect !== 1` 且无换码窗口内针对该客户端的撤权记录）：返回 `not_applicable`，外部保持库的 200 响应逐字节不变；
 * - 一方客户端：在同一写事务内核对令牌行未撤、客户端未停用/机密/仍具能力、用户未封禁，且 `watermark` 之后无针对该用户或
 *   该客户端的撤权水位记录；全部通过才插入 `identity_first_party_grant` 并返回 `grantId`；
 * - 若并发窗口内发生了撤权/封禁/停用/取消能力：在同一事务内仅撤掉刚发的这一枚访问令牌并返回 `rejected`。
 */
export function issueFirstPartyGrantForAccessToken(
    tx: IdentityTx,
    accessToken: string,
    watermark: number,
    nowMs: number,
): FirstPartyGrantIssueOutcome {
    const tokenHash = hashLibraryOpaqueToken(accessToken);
    const tokenRow = tx
        .query<IssuedTokenRow, [string]>(
            `SELECT "id" AS id, "clientId" AS clientId, "userId" AS userId, "authorizationCodeId" AS authorizationCodeId, "revoked" AS revoked
               FROM "oauthAccessToken"
              WHERE "token" = ?`,
        )
        .get(tokenHash);
    if (tokenRow === null || tokenRow.userId === null) return {kind: "not_applicable"};

    const state = tx
        .query<ClientAndUserCheckRow, [number, string]>(
            `SELECT o."disabled" AS disabled, o."tokenEndpointAuthMethod" AS tokenEndpointAuthMethod,
                    COALESCE(fp.introspect, 0) AS introspect, u."banned" AS userBanned
               FROM "oauthClient" o
               LEFT JOIN identity_first_party_client fp ON fp.client_id = o."clientId"
               LEFT JOIN "user" u ON u."id" = ?
              WHERE o."clientId" = ?`,
        )
        .get(tokenRow.userId, tokenRow.clientId);
    if (state === null) return {kind: "not_applicable"};

    const isFirstPartyNow = state.introspect === 1 && state.tokenEndpointAuthMethod !== "none";
    const racedClient = tx
        .query<{hit: number}, [number, string]>(
            `SELECT 1 AS hit FROM identity_first_party_revocation_log
              WHERE id > ? AND user_id IS NULL AND client_id = ?
              LIMIT 1`,
        )
        .get(watermark, tokenRow.clientId);
    // 既非当前一方客户端，又未在换码窗口内被撤掉一方客户端能力：按第三方原样放行。
    if (!isFirstPartyNow && racedClient === null) {
        return {kind: "not_applicable"};
    }

    const racedRevocation =
        racedClient ??
        tx
            .query<{hit: number}, [number, number, number, string]>(
                `SELECT 1 AS hit FROM identity_first_party_revocation_log
                  WHERE id > ?
                    AND (
                        (user_id = ? AND client_id IS NULL)
                        OR (user_id = ? AND client_id = ?)
                    )
                  LIMIT 1`,
            )
            .get(watermark, tokenRow.userId, tokenRow.userId, tokenRow.clientId);

    if (state.disabled === 1) {
        revokeAccessTokenById(tx, tokenRow.id, nowMs);
        return {kind: "rejected", oauthError: "invalid_client", status: 401};
    }
    if (tokenRow.revoked !== null || !isFirstPartyNow || state.userBanned === null || state.userBanned === 1 || racedRevocation !== null) {
        revokeAccessTokenById(tx, tokenRow.id, nowMs);
        return {kind: "rejected", oauthError: "invalid_grant", status: 400};
    }

    const grantId = generateFirstPartyGrantId();
    const createdAt = libDate(nowMs);
    const expiresAt = libDate(nowMs + FIRST_PARTY_GRANT_TTL_MS);
    tx.query(
        `INSERT INTO identity_first_party_grant (grant_hash, client_id, user_id, authorization_code_id, created_at, expires_at, revoked_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL)`,
    ).run(hashFirstPartyGrant(grantId), tokenRow.clientId, tokenRow.userId, tokenRow.authorizationCodeId, createdAt, expiresAt);
    // 与 grant 同一事务进客户端的用户集（输出 19）：授权码换码是签发 grant 的唯一路径，被并发撤权拒绝的换码走不到这里。
    tx.query(`INSERT OR IGNORE INTO identity_first_party_subject (client_id, user_id) VALUES (?, ?)`).run(tokenRow.clientId, tokenRow.userId);
    return {kind: "issued", grantId};
}

/** 换码插 grant 遇库不可用时尽力撤销刚发令牌（撤销失败记 warn 且不抛出，保留外层 503）。 */
export async function bestEffortRevokeIssuedToken(
    conn: IdentityConnection,
    accessToken: string,
    nowMs: number,
    log: Pick<IdentityLog, "warn">,
): Promise<void> {
    const tokenHash = hashLibraryOpaqueToken(accessToken);
    try {
        await conn.write((tx) => {
            const row = tx.query<{id: number}, [string]>(`SELECT "id" AS id FROM "oauthAccessToken" WHERE "token" = ?`).get(tokenHash);
            if (row !== null) revokeAccessTokenById(tx, row.id, nowMs);
        });
    } catch (error) {
        log.warn("identity.oauth_first_party_revoke_rollback_failed", "failed to revoke access token after first-party grant issuance failed", {
            errorType: error instanceof Error ? error.name : typeof error,
        });
    }
}

/** 供 `requireSameOrigin` 判断是否为一方机器接口（精确路径 + POST；挂载在 `IDENTITY_API_PREFIX` 下）。 */
export function isFirstPartyMachineRequest(method: string, path: string): boolean {
    if (method !== "POST") return false;
    return (
        path === `${IDENTITY_API_PREFIX}${IDENTITY_PATHS.oauthFirstPartySessionCheck}` ||
        path === `${IDENTITY_API_PREFIX}${IDENTITY_PATHS.oauthFirstPartySessionRevoke}` ||
        path === `${IDENTITY_API_PREFIX}${IDENTITY_PATHS.oauthFirstPartyUserStatus}`
    );
}
