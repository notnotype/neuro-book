/**
 * 外部 Agent（Codex / Antigravity）的本机轻量快照缓存：
 * - 用于状态栏右侧额度胶囊的零冷启展示（打开应用绝不主动拉起 `codex app-server` 或 `agy acp`）与设置页首屏模型清单即时呈现；
 * - 严守隐私边界：账号 `email` 绝不写入磁盘或诊断（`docs/specs/agent/external-sessions.md`），落盘只保留 `loggedIn`、`accountKind` 与 `plan`。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {defineRecord} from "nbook/shared/storage";
import type {RecordHandle, WriteResult} from "nbook/shared/storage";

import {CodexCatalogSchema, CodexUsageSchema, ExternalAccountKindSchema, FailureSchema} from "../shared/external-chats";
import type {ChatFailure, CodexCatalog, CodexOverview, ExternalRuntime} from "../shared/external-chats";

const Nullable = Type.Union([Type.Null(), Type.String()]);

export const CachedExternalRuntimeSchema = Type.Object({
    executable: Nullable,
    version: Nullable,
    failure: Type.Union([Type.Null(), FailureSchema]),
    loggedIn: Type.Boolean(),
    accountKind: Type.Union([Type.Null(), ExternalAccountKindSchema]),
    plan: Nullable,
    catalog: CodexCatalogSchema,
    usage: CodexUsageSchema,
    at: Type.Number(),
}, {additionalProperties: false});
export type CachedExternalRuntime = Static<typeof CachedExternalRuntimeSchema>;

export const ExternalRuntimeCacheSchema = Type.Object({
    codex: Type.Optional(CachedExternalRuntimeSchema),
    antigravity: Type.Optional(CachedExternalRuntimeSchema),
}, {additionalProperties: false});
export type ExternalRuntimeCacheData = Static<typeof ExternalRuntimeCacheSchema>;

/** `shared`：装没装、登没登录是这台机器的事。按客户端分开的话，换个浏览器打开会又说没有模型。 */
export const EXTERNAL_RUNTIME_CACHE_RECORD = defineRecord({
    key: "agent.external-runtime-cache",
    scope: "user",
    locality: "shared",
    version: 1,
    schema: ExternalRuntimeCacheSchema,
});

export type ExternalRuntimeCacheHandle = Pick<RecordHandle<ExternalRuntimeCacheData>, "read" | "update" | "reset">;

export interface ExternalRuntimeCache {
    read(runtime: ExternalRuntime): Promise<CachedExternalRuntime | null>;
    writeFromOverview(runtime: ExternalRuntime, overview: CodexOverview): void;
    writeCatalog(runtime: ExternalRuntime, catalog: CodexCatalog, now: number): void;
    writeFailure?(runtime: ExternalRuntime, failure: ChatFailure, now: number): void;
}

const EMPTY_CACHE: ExternalRuntimeCacheData = {};

/** 把实时 `CodexOverview` 脱敏成可落盘的本机缓存条目（剥离 `account.email`）。 */
export function sanitizeOverviewForCache(overview: CodexOverview): CachedExternalRuntime {
    const loggedIn = overview.failure === null && overview.account !== null;
    return {
        executable: overview.executable,
        version: overview.version,
        failure: overview.failure,
        loggedIn,
        accountKind: overview.account?.kind ?? null,
        plan: overview.account?.plan ?? null,
        catalog: overview.catalog,
        usage: overview.usage,
        at: overview.at,
    };
}

/** 把本机缓存条目还原成脱敏的 `CodexOverview` 供零冷启首屏读取。 */
export function overviewFromCache(cached: CachedExternalRuntime): CodexOverview {
    return {
        executable: cached.executable,
        version: cached.version,
        failure: cached.failure,
        account: cached.loggedIn && cached.accountKind !== null
            ? {kind: cached.accountKind, email: null, plan: cached.plan}
            : null,
        catalog: cached.catalog,
        usage: cached.usage,
        at: cached.at,
    };
}

export function createExternalRuntimeCache(
    open: () => Promise<ExternalRuntimeCacheHandle | null>,
    report: (message: string) => void,
): ExternalRuntimeCache {
    const storePromise = open().catch((error: unknown) => {
        report(String(error));
        return null;
    });
    let writing: Promise<unknown> = storePromise;

    const enqueue = (apply: (current: ExternalRuntimeCacheData) => ExternalRuntimeCacheData): void => {
        writing = writing
            .then(async () => {
                const handle = await storePromise;
                if (handle === null) return;
                const write = () => handle.update((current) => apply(current ?? EMPTY_CACHE));
                let result: Awaited<ReturnType<typeof write>> | WriteResult = await write();
                // 坏记录、别的版本写下的：`update` 不会改写它，留着的话缓存从此写不进去。只是缓存，换成这一次的就行。
                if (!result.ok && "revision" in result) {
                    result = await handle.reset(apply(EMPTY_CACHE), {expect: result.revision});
                    // 另一个窗口先换好了：照常并进去。
                    if (!result.ok && result.code === "conflict") result = await write();
                }
                if (!result.ok) report(`${result.code}: ${result.detail}`);
            })
            .catch((error: unknown) => report(String(error)));
    };

    return {
        async read(runtime) {
            const handle = await storePromise;
            if (handle === null) return null;
            const snapshot = await handle.read().catch((error: unknown) => {
                report(String(error));
                return null;
            });
            return snapshot?.status === "ok" ? (snapshot.value[runtime] ?? null) : null;
        },
        writeFromOverview(runtime, overview) {
            const nextEntry = sanitizeOverviewForCache(overview);
            enqueue((current) => ({...current, [runtime]: nextEntry}));
        },
        writeCatalog(runtime, catalog, now) {
            enqueue((current) => {
                const prev = current[runtime];
                const nextEntry: CachedExternalRuntime = prev !== undefined
                    ? {...prev, failure: null, catalog: catalog.models.length > 0 ? catalog : prev.catalog, at: prev.at > 0 ? prev.at : now}
                    : {
                        executable: null,
                        version: null,
                        failure: null,
                        loggedIn: catalog.models.length > 0,
                        accountKind: null,
                        plan: null,
                        catalog,
                        usage: {state: "none"},
                        at: now,
                    };
                return {...current, [runtime]: nextEntry};
            });
        },
        writeFailure(runtime, failure, now) {
            enqueue((current) => {
                const prev = current[runtime];
                const missingBinary = failure.code === "not-installed";
                const nextEntry: CachedExternalRuntime = {
                    executable: missingBinary ? null : (prev?.executable ?? null),
                    version: missingBinary ? null : (prev?.version ?? null),
                    failure,
                    loggedIn: false,
                    accountKind: null,
                    plan: null,
                    catalog: {models: [], configured: {model: null, effort: null}},
                    usage: {state: "none"},
                    at: now,
                };
                return {...current, [runtime]: nextEntry};
            });
        },
    };
}
