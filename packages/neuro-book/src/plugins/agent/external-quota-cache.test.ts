/**
 * 外部 Agent 本机脱敏缓存、零冷启状态水合、逐模型覆盖过滤、权限规则人话翻译与底部状态栏额度状态源的纯单元测试。
 */

import {Database} from "bun:sqlite";
import {describe, expect, it} from "bun:test";
import {rm} from "node:fs/promises";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {storageWorld} from "nbook/plugins/storage/testing/world";
import {testTextPort} from "nbook/shared/testing/text-port";
import {resolverFor} from "nbook/shared/localized-text";
import type {StorageService} from "nbook/shared/storage";

import {applyExternalModelSettings} from "./shared/external-chats";
import type {CodexOverview} from "./shared/external-chats";
import {removeRule} from "./shared/permission-rules";
import type {Rule} from "./shared/permissions";
import {createCodexStatus} from "./web/codex-status";
import {createExternalQuotaBrowserState} from "./web/external-quota-status";
import {createExternalRuntimeCache, EXTERNAL_RUNTIME_CACHE_RECORD, overviewFromCache, sanitizeOverviewForCache} from "./web/external-runtime-cache";
import type {ExternalRuntimeCacheData} from "./web/external-runtime-cache";
import {codexOverviewSample} from "./web/lab/codex-samples";
import {formatPermissionRule} from "./web/permission-rule-text";
import {agentCatalogs} from "./web/text";

describe("external-runtime-cache & CodexStatus 零冷启水合", () => {
    it("落盘前彻底剥离 account.email，水合后保留登录态、套餐名、模型清单与上次额度且不发起任何子进程请求", async () => {
        let stored: ExternalRuntimeCacheData = {};
        const handle = {
            read: async () => ({status: "ok" as const, value: stored, revision: "1" as never}),
            update: async (fn: (prev: ExternalRuntimeCacheData | null) => ExternalRuntimeCacheData) => {
                stored = fn(stored);
                return {ok: true as const, value: stored, revision: "1" as never};
            },
            reset: async () => ({ok: false as const, code: "io-error" as const, detail: "not used"}),
        };
        const cache = createExternalRuntimeCache(async () => handle, () => undefined);
        const live = codexOverviewSample("ready");
        expect(live.account?.email).toBe("writer@example.com");

        const sanitized = sanitizeOverviewForCache(live);
        expect("email" in sanitized).toBe(false);
        expect(JSON.stringify(sanitized)).not.toContain("writer@example.com");
        expect(overviewFromCache(sanitized).account).toEqual({kind: "chatgpt", email: null, plan: "plus"});

        cache.writeFromOverview("codex", live);
        await Promise.resolve();
        await Promise.resolve();
        expect(JSON.stringify(stored)).not.toContain("writer@example.com");

        // 新开窗口启动：只读缓存水合，asked() 保持 false，0 次远程调用
        let remoteCalls = 0;
        const status = createCodexStatus({
            prepare: async () => {
                remoteCalls += 1;
                return {ok: false, code: "agent-stopping"} as never;
            },
            overview: async () => {
                remoteCalls += 1;
                return {ok: true, value: live} as never;
            },
        }, () => undefined, "codex", {cache});

        // 等待异步缓存读取微任务完成
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        await new Promise<void>((resolve) => queueMicrotask(resolve));

        expect(remoteCalls).toBe(0);
        expect(status.asked()).toBe(false);
        expect(status.overview.value?.account).toEqual({kind: "chatgpt", email: null, plan: "plus"});
        expect(status.overview.value?.usage.state).toBe("ready");
        expect(status.catalog.value?.models).toHaveLength(3);

        // prepare() 检出已登出时，同步把失效状态与 loggedIn:false 回写本机缓存，下次冷启动不再闪现旧已登录胶囊
        let nextPrepareFailure: {readonly code: "not-logged-in" | "not-installed"} = {code: "not-logged-in"};
        const activeWindowStatus = createCodexStatus({
            prepare: async () => ({ok: true, value: {ok: false, failure: nextPrepareFailure}}) as never,
            overview: async () => ({ok: true, value: live}) as never,
        }, () => undefined, "codex", {cache, now: () => 2_000});
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        await activeWindowStatus.prepare();
        await Promise.resolve();
        await Promise.resolve();
        expect(stored.codex?.loggedIn).toBe(false);
        expect(stored.codex?.failure).toEqual({code: "not-logged-in"});

        const coldRestartStatus = createCodexStatus({
            prepare: async () => ({ok: false, code: "agent-stopping"}) as never,
            overview: async () => ({ok: true, value: live}) as never,
        }, () => undefined, "codex", {cache});
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        expect(coldRestartStatus.overview.value?.account).toBeNull();
        expect(coldRestartStatus.overview.value?.failure).toEqual({code: "not-logged-in"});

        nextPrepareFailure = {code: "not-installed"};
        await activeWindowStatus.prepare();
        await Promise.resolve();
        await Promise.resolve();
        expect(stored.codex?.loggedIn).toBe(false);
        expect(stored.codex?.failure).toEqual({code: "not-installed"});
        expect(stored.codex?.executable).toBeNull();
    });

    it("存着的是坏记录或别的版本写下的：读作没有，下一次写入换掉它，之后读写照常", async () => {
        const root = await createTestTmpRoot("neuro-book-external-cache", "reset");
        const world = await storageWorld(root, []);
        try {
            let storage: StorageService | null = null;
            await world.window("window", "client", [{
                id: "nbook.agent",
                entries: [{id: "browser", location: "browser", activationEvents: ["onStartup"], dependencies: [{key: storageKey}], activate: (context) => {
                    storage = context.services.require(storageKey);
                    return {};
                }}],
            }]);
            const problems: string[] = [];
            const open = () => createExternalRuntimeCache(async () => {
                const opened = await storage!.open(EXTERNAL_RUNTIME_CACHE_RECORD);
                return opened.ok ? opened.handle : null;
            }, (message) => problems.push(message));
            const live = codexOverviewSample("ready");
            open().writeFromOverview("codex", live);
            await waitUntil("写进去", async () => await open().read("codex"));

            for (const damaged of [{value: "{", version: 1}, {value: "{}", version: 99}]) {
                const db = new Database(world.userPath);
                db.query("UPDATE records SET value = ?1, version = ?2, revision = revision + 1 WHERE key = ?3").run(damaged.value, damaged.version, EXTERNAL_RUNTIME_CACHE_RECORD.key);
                db.close();
                const cache = open();
                expect(await cache.read("codex")).toBeNull();
                cache.writeFromOverview("codex", live);
                await waitUntil("换掉了坏的那份", async () => await cache.read("codex"));
                cache.writeFromOverview("antigravity", live);
                await waitUntil("之后照常并进去", async () => await cache.read("antigravity"));
                expect(await cache.read("codex")).toMatchObject({loggedIn: true, plan: "plus"});
            }
            expect(problems).toEqual([]);
        } finally {
            await world.close();
            await rm(root, {recursive: true, force: true});
        }
    });
});

describe("applyExternalModelSettings & permission-rule-text", () => {
    it("过滤已关掉的单模型并应用单模型默认思考档覆盖，被关掉的旧 configured.model 自动清空回退", () => {
        const base = codexOverviewSample("ready").catalog;
        const applied = applyExternalModelSettings(
            {...base, configured: {model: "gpt-6-sol", effort: "medium"}},
            {
                "gpt-6-luna": {defaultEffort: "xhigh"},
                "gpt-6-sol": {enabled: false},
            },
        );
        expect(applied.models.map((m) => m.id)).toEqual(["gpt-6-luna", "gpt-6-mini"]);
        expect(applied.models[0]!.defaultEffort).toBe("xhigh");
        expect(applied.configured.model).toBeNull();
    });

    it("把 permissionRules 翻成直白的中英文人话，并精准撤回目标规则", () => {
        const rules: readonly Rule[] = [
            {action: "allow", tool: "nbook.agent.edit-replace", when: {type: "path", access: "write", glob: "chapters/**"}},
            {action: "allow", tool: "canon_write"},
            {action: "deny", tool: "nbook.agent.shell", when: {type: "command", pattern: "rm -rf *"}},
        ];
        expect(formatPermissionRule(rules[0]!, "zh-CN").summary).toBe("允许编辑文件（edit） · 修改路径：chapters/**");
        expect(formatPermissionRule(rules[1]!, "zh-CN").summary).toBe("允许写入世界设定（canon_write）");
        expect(formatPermissionRule(rules[2]!, "en-US").summary).toBe("Deny command rm -rf *");
        expect(removeRule(rules, {action: "allow", tool: "canon_write"})).toEqual([rules[0]!, rules[2]!]);
    });
});

describe("createExternalQuotaBrowserState（底部状态栏额度状态源）", () => {
    function setupState(options: {
        codex?: CodexOverview | null;
        antigravity?: CodexOverview | null;
        codexEnabled?: boolean;
        antigravityEnabled?: boolean;
        preferred?: "codex" | "antigravity" | null;
    }) {
        const calls: string[] = [];
        const make = (engine: "codex" | "antigravity", initial: CodexOverview | null) => {
            const cache = initial === null
                ? null
                : {
                    read: async () => sanitizeOverviewForCache(initial),
                    writeFromOverview: () => undefined,
                    writeCatalog: () => undefined,
                };
            return createCodexStatus({
                prepare: async () => ({ok: false, code: "agent-stopping"}) as never,
                overview: async () => {
                    calls.push(engine);
                    return {ok: true, value: initial ?? codexOverviewSample("ready")} as never;
                },
            }, () => undefined, engine, {cache});
        };
        const codex = make("codex", options.codex ?? null);
        const antigravity = make("antigravity", options.antigravity ?? null);
        const port = testTextPort("zh-CN", {"nbook.agent": agentCatalogs});
        const abort = new AbortController();
        const state = createExternalQuotaBrowserState({
            runtimes: {codex, antigravity},
            isEnabled: (rt) => (rt === "codex" ? (options.codexEnabled ?? true) : (options.antigravityEnabled ?? true)),
            preferredRuntime: () => options.preferred ?? null,
            now: () => Date.UTC(2026, 11, 24, 6, 30),
            formatTime: (at) => `@${String(at)}`,
            text: resolverFor(() => "zh-CN", port),
            openSettings: () => undefined,
            signal: abort.signal,
        });
        return {state, calls, abort};
    }

    it("两家都未登录或已停用时返回 null（纯自接 API 用户状态栏零打扰）", async () => {
        const {state, calls, abort} = setupState({
            codex: codexOverviewSample("logged-out"),
            antigravity: codexOverviewSample("ready"),
            antigravityEnabled: false,
        });
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        expect(calls).toEqual([]);
        expect(state.snapshot()).toBeNull();
        abort.abort();
    });

    it("至少一家启用且已登录时返回胶囊与双家总览：未指定当前引擎时取更紧的一家，指定当前可见外部引擎时优先显示它", async () => {
        const tight = setupState({
            codex: codexOverviewSample("ready"), // 最高 86%
            antigravity: codexOverviewSample("antigravity-ready"), // 最高 72%
        });
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        const snap1 = tight.state.snapshot();
        expect(snap1).not.toBeNull();
        expect(snap1?.primary.runtime).toBe("codex");
        expect(snap1?.primary.usedPercent).toBe(86);
        expect(snap1?.primary.tone).toBe("warning");
        expect(snap1?.providers).toHaveLength(2);
        expect(snap1?.providers[1]?.groups).toHaveLength(2);
        tight.abort.abort();

        const preferred = setupState({
            codex: codexOverviewSample("ready"),
            antigravity: codexOverviewSample("antigravity-ready"),
            preferred: "antigravity",
        });
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        expect(preferred.state.snapshot()?.primary.runtime).toBe("antigravity");
        expect(preferred.state.snapshot()?.primary.usedPercent).toBe(72);
        expect(preferred.state.snapshot()?.primary.tone).toBe("normal");
        preferred.abort.abort();
    });
});
