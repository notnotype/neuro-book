/**
 * 本站后端调账号站。两条路二选一，不做回退：配了内网地址走固定路径的 HTTP（不跟跳转、3 秒超时），没配走进程内的函数
 * （`ModuleContext.firstPartyIdentity`、`oauthBackchannel`）。
 */

import {Value} from "typebox/value";

import {FirstPartySessionCheckResponse, FirstPartyUserStatusResponse, IDENTITY_API_PREFIX, IDENTITY_PATHS} from "@notnotype/nb-site-identity-contract";

import type {BffOptions} from "./types";

const MAX_BACKCHANNEL_BYTES = 256 * 1024;
const BACKCHANNEL_TIMEOUT_MS = 3_000;

export function basicAuth(clientId: string, clientSecret: string): string {
    return `Basic ${Buffer.from(`${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret)}`, "utf8").toString("base64")}`;
}

export async function readResponseText(response: Response): Promise<string> {
    const reader = response.body?.getReader();
    if (reader === undefined) return "";
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        if (value !== undefined) {
            total += value.byteLength;
            if (total > MAX_BACKCHANNEL_BYTES) {
                await reader.cancel().catch(() => {});
                throw new Error("backchannel response exceeds limit");
            }
            chunks.push(value);
        }
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return new TextDecoder("utf-8").decode(merged);
}

export async function callBackchannel(
    options: BffOptions,
    inProcess: ((request: Request) => Promise<Response>) | undefined,
    path: string,
    init: RequestInit,
): Promise<Response> {
    const internalUrl = options.config.internalUrl;
    if (internalUrl === null && inProcess !== undefined) return inProcess(new Request(`${options.siteUrl}${path}`, init));
    const headers = new Headers(init.headers);
    if (internalUrl !== null) headers.set("Host", new URL(options.siteUrl).host);
    return fetch(`${internalUrl ?? options.siteUrl}${path}`, {...init, headers, redirect: "manual", signal: AbortSignal.timeout(BACKCHANNEL_TIMEOUT_MS)});
}

function callFirstParty(options: BffOptions, subPath: string, body: unknown): Promise<Response> {
    return callBackchannel(options, options.firstPartyIdentity, `${IDENTITY_API_PREFIX}${subPath}`, {
        method: "POST",
        headers: {Authorization: basicAuth(options.config.clientId, options.config.clientSecret), "Content-Type": "application/json"},
        body: JSON.stringify(body),
    });
}

/** 问账号站这个一方授权还作不作数。账号站不可达、配置错或回答读不懂时抛 `unavailable`，调用方保留会话。 */
export async function introspectGrant(options: BffOptions, grantId: string): Promise<FirstPartySessionCheckResponse> {
    const prefix = options.logEventPrefix;
    let response: Response;
    try {
        response = await callFirstParty(options, IDENTITY_PATHS.oauthFirstPartySessionCheck, {grantId});
    } catch (error) {
        options.log.error(`${prefix}.identity_check_failed`, "first-party session-check network error", {
            errorType: error instanceof Error ? error.name : typeof error,
        });
        throw options.fail("unavailable", "identity service unavailable");
    }
    // 401、403 是本站的客户端凭证或能力配错了：报 503，不能当成用户的会话失效。
    if (response.status === 401 || response.status === 403) {
        options.log.error(`${prefix}.identity_client_auth_failed`, "first-party client credentials or capability rejected", {status: response.status});
        throw options.fail("unavailable", "identity client configuration error");
    }
    if (response.status !== 200) {
        options.log.warn(`${prefix}.identity_check_status`, "unexpected status from first-party session-check", {status: response.status});
        throw options.fail("unavailable", "identity service unavailable");
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(await readResponseText(response));
    } catch {
        throw options.fail("unavailable", "invalid response from identity service");
    }
    if (!Value.Check(FirstPartySessionCheckResponse, parsed)) throw options.fail("unavailable", "unexpected schema from identity service");
    return parsed;
}

export interface UserStatus {
    /** 账号站认得这个用户（经换码为本客户端登录过）。不认得时 `banned` 恒为 false，调用方不能当“没被封”用。 */
    readonly known: boolean;
    readonly banned: boolean;
}

/**
 * 问账号站一批用户是否被封禁（`site.oauth-provider` 输出 19）。失败语义同 `introspectGrant`：账号站不可达、配置错、回答读不懂都抛
 * `unavailable`。另校验回答恰好覆盖请求的每个 id、不多不少不重复：账号站出错或被改写时多回的 id 会让调用方去冻结没问到的人。
 */
export async function lookupUserStatus(options: BffOptions, userIds: readonly number[]): Promise<ReadonlyMap<number, UserStatus>> {
    const prefix = options.logEventPrefix;
    let response: Response;
    try {
        response = await callFirstParty(options, IDENTITY_PATHS.oauthFirstPartyUserStatus, {userIds});
    } catch (error) {
        options.log.error(`${prefix}.identity_user_status_failed`, "first-party user-status network error", {errorType: error instanceof Error ? error.name : typeof error});
        throw options.fail("unavailable", "identity service unavailable");
    }
    if (response.status === 401 || response.status === 403) {
        options.log.error(`${prefix}.identity_client_auth_failed`, "first-party client credentials or capability rejected", {status: response.status});
        throw options.fail("unavailable", "identity client configuration error");
    }
    if (response.status !== 200) {
        options.log.warn(`${prefix}.identity_user_status_status`, "unexpected status from first-party user-status", {status: response.status});
        throw options.fail("unavailable", "identity service unavailable");
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(await readResponseText(response));
    } catch {
        throw options.fail("unavailable", "invalid response from identity service");
    }
    if (!Value.Check(FirstPartyUserStatusResponse, parsed)) throw options.fail("unavailable", "unexpected schema from identity service");
    const answer = new Map<number, UserStatus>();
    for (const item of parsed.users) answer.set(item.id, {known: item.known, banned: item.banned});
    const asked = new Set(userIds);
    if (answer.size !== parsed.users.length || answer.size !== asked.size || [...answer.keys()].some((id) => !asked.has(id))) {
        options.log.error(`${prefix}.identity_user_status_mismatch`, "first-party user-status answered different ids than asked", {asked: asked.size, answered: parsed.users.length});
        throw options.fail("unavailable", "unexpected answer from identity service");
    }
    return answer;
}

export async function bestEffortRevokeGrant(options: BffOptions, grantId: string): Promise<void> {
    try {
        await callFirstParty(options, IDENTITY_PATHS.oauthFirstPartySessionRevoke, {grantId});
    } catch (error) {
        options.log.warn(`${options.logEventPrefix}.identity_revoke_failed`, "best-effort grant revoke failed during logout", {
            errorType: error instanceof Error ? error.name : typeof error,
        });
    }
}
