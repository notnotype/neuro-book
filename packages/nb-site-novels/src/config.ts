/**
 * 小说站模块配置解析（`site.novels` 输入与前置条件）：
 * 仅在 `NB_SITE_NOVELS_URL` 非空启用时由入口调用；问题只返回变量名与问题词，绝不泄露密钥取值。
 */

import {isIP} from "node:net";

import {codePointLength} from "@notnotype/nb-site-novels-contract";

export interface NovelsConfigProblem {
    readonly name: string;
    readonly problem: string;
}

export interface NovelsConfig {
    readonly oidcClientId: string;
    readonly oidcClientSecret: string;
    readonly sessionSecret: string;
    readonly oidcInternalUrl: string | null;
    readonly sessionCheckTtlSec: number;
    /** 磁盘剩余空间安全水位（字节），默认 100 MB；测试可通过 `NB_SITE_NOVELS_MIN_FREE_BYTES` 覆盖。 */
    readonly minFreeBytes: number;
    /** 写操作限流覆盖（供运维或合同测试快速触发双维 429）。 */
    readonly writeRateLimitIp: number;
    readonly writeRateLimitUser: number;
    readonly commentRateLimitIp: number;
    readonly commentRateLimitUser: number;
}

export type NovelsConfigResult =
    | {readonly ok: true; readonly config: NovelsConfig}
    | {readonly ok: false; readonly problems: readonly NovelsConfigProblem[]};

function present(value: string | undefined): string | undefined {
    if (value === undefined) return undefined;
    const trimmed = value.trim();
    return trimmed === "" ? undefined : trimmed;
}

function parseIntInRange(raw: string | undefined, fallback: number, min: number, max: number, name: string, problems: NovelsConfigProblem[]): number {
    if (raw === undefined) return fallback;
    if (!/^\d+$/u.test(raw)) {
        problems.push({name, problem: "not_integer"});
        return fallback;
    }
    const parsed = Number(raw);
    if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
        problems.push({name, problem: "out_of_range"});
        return fallback;
    }
    return parsed;
}

function isLoopbackOrPrivateHost(hostname: string): boolean {
    const clean = hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
    const lower = clean.toLowerCase();
    if (lower === "localhost" || lower === "::1") return true;
    const ipVersion = isIP(clean);
    if (ipVersion === 4) {
        const parts = clean.split(".").map(Number);
        const [a, b] = parts;
        if (a === 127 || a === 10) return true;
        if (a === 172 && b !== undefined && b >= 16 && b <= 31) return true;
        if (a === 192 && b === 168) return true;
        return false;
    }
    if (ipVersion === 6) {
        return lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe80:");
    }
    return false;
}

function parseInternalUrl(raw: string | undefined, problems: NovelsConfigProblem[]): string | null {
    if (raw === undefined) return null;
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        problems.push({name: "NB_SITE_NOVELS_OIDC_INTERNAL_URL", problem: "bad_format"});
        return null;
    }
    if (url.username !== "" || url.password !== "") {
        problems.push({name: "NB_SITE_NOVELS_OIDC_INTERNAL_URL", problem: "bad_format"});
        return null;
    }
    if (url.pathname !== "/" || url.search !== "" || url.hash !== "") {
        problems.push({name: "NB_SITE_NOVELS_OIDC_INTERNAL_URL", problem: "has_path"});
        return null;
    }
    if (url.protocol === "https:") return url.origin;
    if (url.protocol === "http:" && isLoopbackOrPrivateHost(url.hostname)) return url.origin;
    problems.push({name: "NB_SITE_NOVELS_OIDC_INTERNAL_URL", problem: "not_https"});
    return null;
}

export function isNovelsEnabled(env: Readonly<Record<string, string | undefined>>): boolean {
    return present(env.NB_SITE_NOVELS_URL) !== undefined;
}

export function parseNovelsConfig(env: Readonly<Record<string, string | undefined>>): NovelsConfigResult {
    const problems: NovelsConfigProblem[] = [];

    const oidcClientId = present(env.NB_SITE_NOVELS_OIDC_CLIENT_ID);
    if (oidcClientId === undefined) problems.push({name: "NB_SITE_NOVELS_OIDC_CLIENT_ID", problem: "missing"});

    const oidcClientSecret = present(env.NB_SITE_NOVELS_OIDC_CLIENT_SECRET);
    if (oidcClientSecret === undefined) problems.push({name: "NB_SITE_NOVELS_OIDC_CLIENT_SECRET", problem: "missing"});

    const sessionSecret = present(env.NB_SITE_NOVELS_SESSION_SECRET);
    if (sessionSecret === undefined) {
        problems.push({name: "NB_SITE_NOVELS_SESSION_SECRET", problem: "missing"});
    } else if (codePointLength(sessionSecret) < 32) {
        problems.push({name: "NB_SITE_NOVELS_SESSION_SECRET", problem: "too_short"});
    }

    const oidcInternalUrl = parseInternalUrl(present(env.NB_SITE_NOVELS_OIDC_INTERNAL_URL), problems);
    const sessionCheckTtlSec = parseIntInRange(
        present(env.NB_SITE_NOVELS_SESSION_CHECK_TTL_SEC),
        60,
        1,
        3_600,
        "NB_SITE_NOVELS_SESSION_CHECK_TTL_SEC",
        problems,
    );
    const minFreeBytes = parseIntInRange(
        present(env.NB_SITE_NOVELS_MIN_FREE_BYTES),
        100 * 1024 * 1024,
        0,
        Number.MAX_SAFE_INTEGER,
        "NB_SITE_NOVELS_MIN_FREE_BYTES",
        problems,
    );
    const writeRateLimitIp = parseIntInRange(present(env.NB_SITE_NOVELS_WRITE_RATE_LIMIT_IP), 120, 1, 100_000, "NB_SITE_NOVELS_WRITE_RATE_LIMIT_IP", problems);
    const writeRateLimitUser = parseIntInRange(
        present(env.NB_SITE_NOVELS_WRITE_RATE_LIMIT_USER),
        60,
        1,
        100_000,
        "NB_SITE_NOVELS_WRITE_RATE_LIMIT_USER",
        problems,
    );
    const commentRateLimitIp = parseIntInRange(
        present(env.NB_SITE_NOVELS_COMMENT_RATE_LIMIT_IP),
        60,
        1,
        100_000,
        "NB_SITE_NOVELS_COMMENT_RATE_LIMIT_IP",
        problems,
    );
    const commentRateLimitUser = parseIntInRange(
        present(env.NB_SITE_NOVELS_COMMENT_RATE_LIMIT_USER),
        30,
        1,
        100_000,
        "NB_SITE_NOVELS_COMMENT_RATE_LIMIT_USER",
        problems,
    );

    if (problems.length > 0) return {ok: false, problems};
    return {
        ok: true,
        config: {
            oidcClientId: oidcClientId!,
            oidcClientSecret: oidcClientSecret!,
            sessionSecret: sessionSecret!,
            oidcInternalUrl,
            sessionCheckTtlSec,
            minFreeBytes,
            writeRateLimitIp,
            writeRateLimitUser,
            commentRateLimitIp,
            commentRateLimitUser,
        },
    };
}
