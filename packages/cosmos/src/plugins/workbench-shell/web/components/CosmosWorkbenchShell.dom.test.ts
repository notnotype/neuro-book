/**
 * 工作台外壳的行为：真实的工作台状态、真实的组件与后端生成的示例数据；只有数据加载、记忆仓库与时钟是测试给的。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";
import {defineComponent, h, markRaw, ref} from "vue";

import {createNotificationQueue} from "@notnotype/nb-ui/notifications";
import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";

import {safeHtmlService} from "cosmos/plugins/safe-html/backend/plugin";
import {buildSamplePayload} from "cosmos/plugins/workbench-shell/backend/seed";
import type {FeedLayoutRegistration} from "cosmos/plugins/workbench-shell/shared/contracts";
import type {SampleMode} from "cosmos/plugins/workbench-shell/shared/dto";

import {createCosmosServices} from "../api/services";
import {createApiRequest} from "../api/http";
import type {MemoryPort} from "../data/memory";
import {createDataSource, createSampleSource} from "../data/source";
import type {CosmosDataSource} from "../data/source";
import {createWorkbench, MUTE_UNDO_MS} from "../state/workbench";
import CosmosShellHost from "./CosmosShellHost.vue";
import MagazineFeedLayout from "./feed/MagazineFeedLayout.vue";

const LAYOUT: FeedLayoutRegistration = {id: "cosmos.feed-layout.magazine", label: "期刊版面", description: "", order: 0, component: markRaw(MagazineFeedLayout)};

const mounted: Array<() => void> = [];

afterEach(() => {
    while (mounted.length > 0) mounted.pop()!();
    document.body.innerHTML = "";
});

function memoryFolder(): MemoryPort & {readonly files: Map<string, string>} {
    const files = new Map<string, string>();
    return {
        files,
        async read(path) {
            const content = files.get(path);
            return content === undefined ? null : {content, hash: content};
        },
        async write(path, content, expectedHash) {
            if (expectedHash === null ? files.has(path) : files.get(path) !== expectedHash) return {status: "conflict"};
            files.set(path, content);
            return {status: "ok", hash: content};
        },
    };
}

interface ShellOptions {
    readonly mode?: SampleMode;
    readonly loadSource?: () => Promise<CosmosDataSource>;
    /** 从示例首页里只留这几类卡片。 */
    readonly only?: ReadonlyArray<string>;
    /** 开箱与研究 Bot 的后端；缺省没装。 */
    readonly fetch?: Parameters<typeof createApiRequest>[0];
}

function mountShell(options: ShellOptions = {}) {
    const clock = new ManualClock();
    const memory = memoryFolder();
    const sample = async () => {
        const payload = await buildSamplePayload(options.mode ?? "sample", safeHtmlService, new Date().toISOString());
        if (options.only === undefined) return payload;
        return {...payload, feed: {...payload.feed, cards: payload.feed.cards.filter((card) => options.only!.includes(card.kind))}};
    };
    const workbench = createWorkbench({
        loadSource: options.loadSource ?? (async () => createSampleSource(sample, memory, () => Date.now())),
        services: createCosmosServices(createApiRequest(options.fetch ?? (async () => new Response("404 Not Found", {status: 404})))),
        memory,
        clock,
        notifications: createNotificationQueue(),
        applyAppearance: () => undefined,
        copyText: async () => undefined,
        connection: {state: () => "online", onChange: () => () => undefined},
    });
    const layouts = ref<ReadonlyArray<FeedLayoutRegistration>>([LAYOUT]);
    const Root = defineComponent({setup: () => () => h(CosmosShellHost, {workbench, layouts, locale: "zh-CN"})});
    const wrapper = mount(Root, {attachTo: document.body});
    mounted.push(() => {
        wrapper.unmount();
        workbench.dispose();
    });
    return {wrapper, workbench, clock, memory};
}

// 弹层、侧滑面板与通知传送到 body
const inBody = (selector: string): HTMLElement | null => document.body.querySelector<HTMLElement>(selector);
const click = async (selector: string): Promise<void> => {
    const target = inBody(selector);
    expect(target, selector).not.toBeNull();
    target!.click();
    await flushPromises();
};
const type = async (selector: string, value: string): Promise<void> => {
    const host = inBody(selector);
    expect(host, selector).not.toBeNull();
    const field = host!.matches("input, textarea") ? host as HTMLInputElement : host!.querySelector("input, textarea") as HTMLInputElement;
    field.value = value;
    field.dispatchEvent(new Event("input", {bubbles: true}));
    await flushPromises();
};
const buttonByText = (label: string): HTMLButtonElement | undefined => [...document.body.querySelectorAll("button")].find((button) => button.textContent?.trim() === label);
const cardKeys = (): string[] => [...document.body.querySelectorAll("[data-cosmos-layout] [data-cosmos-card]:not([data-cosmos-pulse-entry])")].map((card) => card.getAttribute("data-cosmos-card")!);

async function mountReady(options: Parameters<typeof mountShell>[0] = {}) {
    const shell = mountShell(options);
    await vi.waitFor(() => expect(shell.workbench.phase.value).toBe("ready"));
    await flushPromises();
    return shell;
}

describe("CosmosWorkbenchShell", () => {
    it("首页排出四类内容与头版，切频道只留这一类，左栏默认收起", async () => {
        await mountReady();

        expect(inBody("[data-cosmos-hero]")).not.toBeNull();
        const kinds = new Set(cardKeys().map((key) => key.split(":")[0]));
        expect(kinds).toEqual(new Set(["article", "brief", "topic", "vocab"]));
        // 主看板只有情报内容，没有召唤 Bot、定制板块之类的占位卡；列表页不挂沙箱
        expect(cardKeys().every((key) => /^(article|brief|topic):|^vocab$/u.test(key))).toBe(true);
        expect(inBody("iframe")).toBeNull();

        expect(inBody("[data-cosmos-rail-toggle]")!.getAttribute("aria-expanded")).toBe("false");
        await click("[data-cosmos-rail-toggle]");
        expect(inBody("[data-cosmos-rail-toggle]")!.getAttribute("aria-expanded")).toBe("true");

        await click('[data-cosmos-nav="qq_topic"]');
        expect(new Set(cardKeys().map((key) => key.split(":")[0]))).toEqual(new Set(["topic"]));
        expect(inBody("[data-cosmos-hero]")).toBeNull();
    });

    it("左栏收起态锁定 56px 不可拖拽或键盘改宽；展开后可拖拽改宽并限幅，收起再展开记住宽度", async () => {
        await mountReady();

        const splitter = inBody("[data-splitter]")!;
        const railPanel = inBody('[data-panel-id="rail"]')!;
        const sash = inBody("[data-sash]")!;
        const stage = inBody("[data-cosmos-stage]")!;
        const railNav = inBody("[data-cosmos-rail]")!;

        expect(splitter.classList.contains("cosmos-shell-splitter")).toBe(true);
        expect(stage.classList.contains("isolate")).toBe(true);
        expect(railNav.classList.contains("isolate")).toBe(true);

        const railWidthPx = (): number => Number.parseFloat(railPanel.style.width);
        const setSashX = (left: number): void => {
            sash.getBoundingClientRect = () => ({
                left,
                right: left + 1,
                top: 0,
                bottom: 800,
                x: left,
                y: 0,
                width: 1,
                height: 800,
                toJSON: () => ({left, right: left + 1, top: 0, bottom: 800}),
            }) as DOMRect;
        };
        const dragSash = async (fromX: number, toX: number): Promise<void> => {
            setSashX(fromX);
            const init = (x: number, buttons: number) => ({
                clientX: x,
                clientY: 200,
                button: 0,
                buttons,
                pointerId: 1,
                pointerType: "mouse",
                isPrimary: true,
                bubbles: true,
                cancelable: true,
            });
            splitter.dispatchEvent(new PointerEvent("pointerdown", init(fromX, 1)));
            splitter.dispatchEvent(new PointerEvent("pointermove", init(toX, 1)));
            splitter.dispatchEvent(new PointerEvent("pointerup", init(toX, 0)));
            await flushPromises();
        };

        // 收起态：锁定 56px、分隔线禁用、指针拖拽与键盘均不可拉开。
        expect(railWidthPx()).toBe(56);
        expect(sash.getAttribute("aria-disabled")).toBe("true");
        expect(sash.getAttribute("tabindex")).toBe("-1");

        await dragSash(56, 240);
        expect(railWidthPx()).toBe(56);
        expect(inBody("[data-cosmos-rail-toggle]")!.getAttribute("aria-expanded")).toBe("false");
        expect(sash.getAttribute("data-sash-active")).toBeNull();

        sash.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowRight", bubbles: true, cancelable: true}));
        sash.dispatchEvent(new KeyboardEvent("keyup", {key: "ArrowRight", bubbles: true}));
        sash.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}));
        sash.dispatchEvent(new KeyboardEvent("keyup", {key: "Enter", bubbles: true}));
        await flushPromises();
        expect(railWidthPx()).toBe(56);
        expect(inBody("[data-cosmos-rail-toggle]")!.getAttribute("aria-expanded")).toBe("false");

        // 点击展开：回到默认 228px，分隔线恢复可交互，可拖拽改宽并遵守 196..320 范围。
        await click("[data-cosmos-rail-toggle]");
        expect(railWidthPx()).toBe(228);
        expect(sash.getAttribute("aria-disabled")).toBeNull();
        expect(sash.getAttribute("tabindex")).toBe("0");

        await dragSash(228, 264);
        expect(railWidthPx()).toBe(264);

        // 往左拖过下界停在 196px，不误收成 56px；往右拖过上界停在 320px。
        await dragSash(264, 80);
        expect(railWidthPx()).toBe(196);
        expect(inBody("[data-cosmos-rail-toggle]")!.getAttribute("aria-expanded")).toBe("true");

        await dragSash(196, 420);
        expect(railWidthPx()).toBe(320);

        // 再次收起：重新锁定 56px 且不可拖拽；重新展开恢复记住的 320px。
        await click("[data-cosmos-rail-toggle]");
        expect(railWidthPx()).toBe(56);
        expect(sash.getAttribute("aria-disabled")).toBe("true");
        await dragSash(56, 240);
        expect(railWidthPx()).toBe(56);

        await click("[data-cosmos-rail-toggle]");
        expect(railWidthPx()).toBe(320);
    });

    it("居中灵动岛支持即时搜索过滤与清空，右侧伴读抽屉可一键滑出并切换研究 Bot", async () => {
        await mountReady();

        expect(inBody("[data-cosmos-floating-pill]")).not.toBeNull();
        expect(inBody("[data-cosmos-rail]")!.classList.contains("cosmos-nav-island")).toBe(true);
        expect(inBody("[data-cosmos-stage]")!.classList.contains("cosmos-gallery-island")).toBe(true);

        const initialCount = cardKeys().length;
        expect(initialCount).toBeGreaterThan(1);

        await type("[data-cosmos-search-input]", "不可能命中的超长随机词XYZ");
        expect(inBody("[data-cosmos-clear-search]")).not.toBeNull();
        await click("[data-cosmos-clear-search]");
        expect(cardKeys().length).toBe(initialCount);

        // 伴读抽屉默认关闭，点击灵动岛伴读按钮滑出，可一键切入研究 Bot
        expect(inBody("[data-cosmos-companion]")).toBeNull();
        await click("[data-cosmos-companion-toggle]");
        await vi.waitFor(() => expect(inBody("[data-cosmos-companion]")).not.toBeNull());
        await click("[data-cosmos-companion-bot]");
        await vi.waitFor(() => expect(inBody("[data-cosmos-research]")).not.toBeNull());
    });

    it("少看把卡片收起并给撤销；撤销后卡片回来，过了撤销时间就不再能撤", async () => {
        const {clock} = await mountReady();
        const hero = inBody("[data-cosmos-hero]")!.getAttribute("data-cosmos-card")!;

        await click("[data-cosmos-hero] [data-cosmos-mute]");
        expect(cardKeys()).not.toContain(hero);
        const undo = (): HTMLButtonElement | undefined => buttonByText("撤销");
        undo()!.click();
        await flushPromises();
        expect(cardKeys()).toContain(hero);

        await click("[data-cosmos-hero] [data-cosmos-mute]");
        clock.advance(MUTE_UNDO_MS);
        // 撤销窗口过了，撤销入口跟着收走
        await vi.waitFor(() => expect(undo()).toBeUndefined());
        expect(cardKeys()).not.toContain(hero);
    });

    it("头版没有可做焦点的稿件时词卡照常排出；翻面后焦点在背面，写回过的词不能再记一次", async () => {
        const {memory} = await mountReady({only: ["vocab_app", "qq_topic"]});
        expect(inBody("[data-cosmos-hero]")).toBeNull();

        await click("[data-cosmos-vocab-flip]");
        expect(document.activeElement?.getAttribute("data-cosmos-vocab-review")).toBe("know");
        await click('[data-cosmos-vocab-review="know"]');
        await vi.waitFor(() => expect(inBody("[data-cosmos-vocab-saved]")).not.toBeNull());
        expect(memory.files.get("vocab.md")).toBeDefined();
        expect((inBody('[data-cosmos-vocab-review="know"]') as HTMLButtonElement).disabled).toBe(true);
    });

    it("记忆文件里没保存的字，关掉研究面板再打开还在", async () => {
        const {workbench, memory} = await mountReady();
        const openEditor = async (): Promise<void> => {
            await workbench.openPanel("research");
            await flushPromises();
            buttonByText(workbench.memoryEditor.dirty.value ? "memory/ 仓库 •" : "memory/ 仓库")!.click();
            await vi.waitFor(() => expect(inBody("[data-cosmos-memory-editor]")).not.toBeNull());
            await flushPromises();
        };

        await openEditor();
        await type("[data-cosmos-memory-editor]", "# 还没保存的笔记");
        await click("[data-cosmos-research-close]");
        await vi.waitFor(() => expect(inBody("[data-cosmos-memory-editor]")).toBeNull());
        await openEditor();

        const editor = inBody("[data-cosmos-memory-editor]")!;
        const field = editor.matches("textarea") ? editor as HTMLTextAreaElement : editor.querySelector("textarea")!;
        expect(field.value).toBe("# 还没保存的笔记");
        await click("[data-cosmos-memory-save]");
        await vi.waitFor(() => expect(memory.files.get("notes.md")).toBe("# 还没保存的笔记"));
    });

    it("重跑开箱时密钥留空不会把已有的密钥配置改成无需密钥", async () => {
        const saved: unknown[] = [];
        const status = {
            stage1: {done: true, completedAt: 1},
            stage2: {done: false, completedAt: null, log: null},
            profile: {domains: ["系统架构"], sourceTypes: ["RSS 订阅"], microApps: []},
            credentials: {model: {configured: true, hasKey: true, modelId: "m"}, qq: {baseUrl: "", hasToken: false}, smtp: {configured: false, hasCredentials: false}},
        };
        const {workbench} = await mountReady({fetch: async (path, init) => {
            if (path === "/api/cosmos.onboarding/status") return Response.json(status);
            if (path === "/api/cosmos.onboarding/stage1") saved.push(JSON.parse(String(init?.body)));
            if (path === "/api/cosmos.onboarding/stage1") return Response.json({ok: true, status});
            return Response.json({ok: true, log: {startedAt: 0, finishedAt: 0, steps: []}});
        }});

        workbench.onboardingOpen.value = true;
        await vi.waitFor(() => expect(inBody("[data-cosmos-model-keyless]")).not.toBeNull());
        await type('input[aria-label="接口地址"]', "http://127.0.0.1:1/v1");
        await type('input[aria-label="模型名"]', "m2");
        inBody('[data-cosmos-onboarding-step="1"]')!.dispatchEvent(new Event("submit", {cancelable: true}));
        await vi.waitFor(() => expect(saved).toHaveLength(1));
        expect((saved[0] as {model: unknown}).model).toEqual({baseUrl: "http://127.0.0.1:1/v1", modelId: "m2"});
    });

    it("点头版打开精读弹层：导读与原文、没有评论区、可切换字号；摘录写进 notes.md；关闭后收起", async () => {
        const {workbench, memory} = await mountReady();

        await click("[data-cosmos-hero] [data-cosmos-open]");
        await vi.waitFor(() => expect(inBody("[data-cosmos-guide]")).not.toBeNull());
        const sheet = inBody("[data-cosmos-sheet]")!;
        expect(sheet.getAttribute("data-cosmos-sheet")).toBe("deep_article");
        expect(sheet.textContent).not.toContain("评论");

        const largeRadio = inBody('[data-cosmos-sheet-size] [role="radio"][data-value="lg"]');
        expect(largeRadio).not.toBeNull();
        largeRadio!.click();
        await flushPromises();
        expect(workbench.preferences.value.readingFontSize).toBe(20);
        expect(largeRadio!.getAttribute("aria-checked")).toBe("true");

        await click("[data-cosmos-capsule-excerpt]");
        await vi.waitFor(() => expect(memory.files.get("notes.md")).toContain(">"));

        await click("[data-cosmos-sheet-close]");
        await vi.waitFor(() => expect(inBody("[data-cosmos-sheet]")).toBeNull());
    });

    it("群聊研报在精读弹层内可按群筛选原群发言并切回全部", async () => {
        await mountReady();

        await click('[data-cosmos-nav="qq_topic"]');
        await click("[data-cosmos-layout] [data-cosmos-open]");
        await vi.waitFor(() => expect(inBody("[data-cosmos-group-filter]")).not.toBeNull());

        const messageCount = (): number => document.body.querySelectorAll("[data-cosmos-message]").length;
        expect(messageCount()).toBe(5);

        await click('[data-cosmos-group-filter] [data-filter-value="机器人开发组"]');
        expect(messageCount()).toBe(2);
        expect(inBody('[data-cosmos-group-filter] [data-filter-value="机器人开发组"]')?.getAttribute("aria-pressed")).toBe("true");

        await click('[data-cosmos-group-filter] [data-filter-value=""]');
        expect(messageCount()).toBe(5);
    });

    it("有几个推送目标时点“推 QQ”出目标菜单，选中一个推给它", async () => {
        const pushed: unknown[] = [];
        const article = {kind: "deep_article", itemId: "item-1", title: "一篇长文", summary: "摘要", sourceName: "RSS", publishedAt: null, readMinutes: 3, score: 1, reasons: []};
        const rule = (id: string, name: string, targetLabel: string) => ({id, name, targetLabel, enabled: true});
        const request = createApiRequest(async (path, init) => {
            if (path.startsWith("/api/cosmos.digest/feed?")) return Response.json({cards: [article], generatedAt: 0, domains: []});
            if (path.startsWith("/api/cosmos.digest/items/")) return Response.json({itemId: "item-1", title: "一篇长文", guide: {summary: "摘要", keyPoints: []}, paragraphs: ["正文"], provenance: {kind: "rss", sourceName: "RSS", webUrl: null, publishedAt: null, capturedAt: 0}});
            if (path === "/api/cosmos.channels.qq/rules") return Response.json({rules: [rule("rule_a", "值班推送", "值班"), rule("rule_b", "周报推送", "周报")]});
            if (path === "/api/cosmos.digest/push") {
                const body = JSON.parse(String(init?.body)) as {ruleId?: string};
                pushed.push(body);
                return body.ruleId === undefined
                    ? Response.json({error: {code: "target_required", message: "选一个"}}, {status: 409})
                    : Response.json({status: "sent", errorCode: null, target: "周报"});
            }
            return new Response("404 Not Found", {status: 404});
        });
        await mountReady({loadSource: () => createDataSource({request, loadSample: () => Promise.reject(new Error("不该读示例")), memory: memoryFolder(), now: () => 0})});
        await click("[data-cosmos-hero] [data-cosmos-open]");
        await vi.waitFor(() => expect(inBody("[data-cosmos-capsule-push]")).not.toBeNull());

        await click("[data-cosmos-capsule-push]");
        await vi.waitFor(() => expect(inBody("[data-cosmos-push-targets]")).not.toBeNull());
        const items = [...inBody("[data-cosmos-push-targets]")!.querySelectorAll<HTMLElement>("[role=menuitem]")];
        expect(items.map((item) => item.textContent?.trim())).toEqual(["值班 · 值班推送", "周报 · 周报推送"]);
        items[1]!.click();
        await vi.waitFor(() => expect(document.body.textContent).toContain("已推送到 周报"));

        expect(pushed).toEqual([{kind: "deep_article", id: "item-1"}, {kind: "deep_article", id: "item-1", ruleId: "rule_b"}]);
        expect(inBody("[data-cosmos-push-targets]")).toBeNull();

        const press = async (key: string): Promise<void> => {
            inBody("[data-cosmos-capsule-push]")!.dispatchEvent(new KeyboardEvent("keydown", {key, bubbles: true, cancelable: true}));
            await flushPromises();
        };
        // 向下键是菜单触发器的“打开”手势，在这里会直接推出去；回车照常推
        await press("ArrowDown");
        expect(pushed).toHaveLength(2);
        await press("Enter");
        await vi.waitFor(() => expect(pushed).toHaveLength(3));
    });

    it("简报在隔离沙箱里打开", async () => {
        await mountReady();

        await click('[data-cosmos-nav="interactive_brief"]');
        await click("[data-cosmos-layout] [data-cosmos-open]");
        await vi.waitFor(() => expect(inBody("[data-cosmos-sheet] iframe")?.getAttribute("sandbox")).toBe("allow-scripts"));
    });

    it("通道异常时给重连，探通后值守胶囊离开异常态", async () => {
        const {workbench} = await mountReady({mode: "degraded"});

        expect(inBody("[data-cosmos-watchdog]")!.getAttribute("data-cosmos-watchdog")).toBe("degraded");
        await click("[data-cosmos-reconnect]");
        await vi.waitFor(() => expect(workbench.recovery.value).toBe("recovered"));
        await flushPromises();
        expect(inBody("[data-cosmos-watchdog]")!.getAttribute("data-cosmos-watchdog")).not.toBe("degraded");
    });

    it("没有内容时给空态和去处，加载失败时能重试", async () => {
        await mountReady({mode: "empty"});
        expect(inBody('[data-cosmos-notice="empty"]')).not.toBeNull();

        let attempts = 0;
        const failing = mountShell({loadSource: async () => {
            attempts += 1;
            throw new Error("连不上本地服务");
        }});
        await vi.waitFor(() => expect(failing.wrapper.find('[data-cosmos-notice="failed"]').exists()).toBe(true));
        expect(failing.wrapper.text()).toContain("连不上本地服务");
        await failing.wrapper.get("[data-cosmos-retry]").trigger("click");
        await vi.waitFor(() => expect(attempts).toBe(2));
    });

    it("开箱弹窗在后端没装时说明缺什么，不提供保存", async () => {
        const {workbench} = await mountReady();

        workbench.onboardingOpen.value = true;
        await vi.waitFor(() => expect(inBody("[data-cosmos-onboarding-unavailable]")).not.toBeNull());
        expect(inBody("[data-cosmos-onboarding-next]")).toBeNull();
    });

    it("R12-B 主浮岛全幅设置工作区：多入口直达、B 站自动扫码、X 加密录入、RSS 增删启停、模型/值守/画像切换与返回首页", async () => {
        const rssList = [
            {id: "rss-1", name: "少数派", enabled: true, url: "https://sspai.com/feed", intervalMinutes: 30, lastRunAt: null, lastError: null},
        ];
        const qqGroups: Array<{id: string; alias: string; maskedId: string; enabled: boolean; lastPolledAt: number | null; lastError: string | null; messageCount: number}> = [];
        const watchdogRules: Array<{id: string; name: string; enabled: boolean; kind: "keyword" | "regex" | "mention" | "semantic"; pattern: string; sourceId: string | null; severity: "normal" | "watch" | "alert"; cooldownSeconds: number; notify: Record<string, unknown>; lastHitAt: number | null; snoozedUntil: number | null; disabledReason: null}> = [];
        let modelView = {configured: false, baseUrl: null as string | null, modelId: null as string | null, keyless: false, hasKey: false};
        let emailView = {configured: false, host: null as string | null, port: null as number | null, security: "tls" as const, from: null as string | null, to: [] as string[], hasCredentials: false};
        let networkView = {
            global: {mode: "system" as "system" | "custom" | "direct", protocol: "http" as "http" | "https" | "socks5" | "socks4", host: "", port: null as number | null, hasCredentials: false, username: null as string | null},
            env: {detected: false, origin: null as string | null, hasCredentials: false, envKey: null as string | null},
            channels: {
                bilibili: {channel: "bilibili" as const, policy: "global" as const, protocol: "http" as const, host: "", port: null as number | null, hasCredentials: false, username: null as string | null},
                x: {channel: "x" as const, policy: "global" as const, protocol: "http" as const, host: "", port: null as number | null, hasCredentials: false, username: null as string | null},
                rss: {channel: "rss" as const, policy: "global" as const, protocol: "http" as const, host: "", port: null as number | null, hasCredentials: false, username: null as string | null},
                media: {channel: "media" as const, policy: "global" as const, protocol: "http" as const, host: "", port: null as number | null, hasCredentials: false, username: null as string | null},
            },
            loopbackHosts: ["127.0.0.1", "localhost", "::1"],
        };
        let maintenanceView = {
            stateRoot: "/tmp/cosmos-state",
            database: {path: "/tmp/cosmos-state/cosmos.sqlite", byteSize: 40960, walByteSize: 8192, counts: {items: 12, sources: 4, stories: 3, briefs: 1, mediaAssets: 5, ingestRuns: 2}},
            media: {cacheDir: "/tmp/cosmos-state/media-cache", entryCount: 5, totalBytes: 128000, diskFileCount: 5, diskBytes: 128000, oldestAccessedAt: 1000},
            memory: {rootDir: "/tmp/cosmos-state/memory", files: [{path: "PROFILE.md", byteSize: 120, hash: "h1"}]},
            recentRuns: [{id: "run-1", sourceId: "rss-1", sourceName: "少数派", sourceKind: "rss", triggerKind: "manual", status: "succeeded", fetchedCount: 5, createdCount: 2, updatedCount: 0, duplicateCount: 3, errorCode: null, errorSummary: null, startedAt: Date.now() - 60_000, finishedAt: Date.now()}],
        };
        let biliQrCalls = 0;
        let xSavedSecret = "";
        let proxySavedPass = "";

        const request = createApiRequest(async (path, init) => {
            const method = init?.method ?? "GET";
            const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
            if (path.startsWith("/api/cosmos.digest/feed?")) return Response.json({cards: [], generatedAt: 0, domains: []});
            if (path === "/api/cosmos.digest/vocab/today") return Response.json({day: "2026-12-18", hash: null, cards: [], dueCount: 0, newCount: 0, masteredCount: 0, total: 0});
            if (path === "/api/cosmos.watchdog/status") return Response.json({state: "watching", summary: "值守中", activeSources: rssList.length, lastBeatIso: "2026-12-18T00:00:00.000Z", nextCheckSeconds: 30, openAlerts: 0, channels: []});
            if (path.startsWith("/api/cosmos.watchdog/alerts?")) return Response.json({alerts: []});
            if (path === "/api/cosmos.collectors.rss/sources" && method === "GET") return Response.json({sources: [...rssList]});
            if (path === "/api/cosmos.collectors.rss/probe" && method === "POST") {
                return Response.json({ok: true, status: "ok", httpStatus: 200, latencyMs: 12, format: "rss2", feedTitle: "试采博客", itemCount: 5, latestTitles: ["文章1"], message: "ok"});
            }
            if (path === "/api/cosmos.collectors.rss/sources" && method === "POST") {
                const created = {id: `rss-${String(rssList.length + 1)}`, name: String(body.name), enabled: true, url: String(body.url), intervalMinutes: 30, lastRunAt: null, lastError: null};
                rssList.push(created);
                return Response.json({source: created}, {status: 201});
            }
            if (path.startsWith("/api/cosmos.collectors.rss/sources/") && method === "PATCH") {
                const id = path.split("/").pop()!;
                const target = rssList.find((entry) => entry.id === id)!;
                if (typeof body.enabled === "boolean") target.enabled = body.enabled;
                return Response.json({source: target});
            }
            if (path.startsWith("/api/cosmos.collectors.rss/sources/") && method === "DELETE") {
                const id = path.split("/").pop()!;
                const idx = rssList.findIndex((entry) => entry.id === id);
                if (idx >= 0) rssList.splice(idx, 1);
                return Response.json({removed: true});
            }
            if (path === "/api/cosmos.channels.qq/connection" && method === "GET") return Response.json({baseUrl: "http://127.0.0.1:3000", hasToken: false});
            if (path === "/api/cosmos.channels.qq/groups" && method === "GET") return Response.json({groups: [...qqGroups]});
            if (path === "/api/cosmos.channels.qq/groups" && method === "POST") {
                const created = {id: "qq-g1", alias: String(body.alias), maskedId: "group_***888", enabled: true, lastPolledAt: null, lastError: null, messageCount: 0};
                qqGroups.push(created);
                return Response.json({group: created}, {status: 201});
            }
            if (path === "/api/cosmos.collectors.bilibili/status") {
                return Response.json({loggedIn: false, nickname: null, maskedUid: null, rcmdEnabled: true, dynamicEnabled: true, fetchAiSummary: true, intervalMinutes: 30, streams: []});
            }
            if (path === "/api/cosmos.collectors.bilibili/auth/qrcode") {
                biliQrCalls += 1;
                return Response.json({qrcodeKey: "qr_test_1", url: "https://passport.bilibili.com/scan", svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M1,1h1v1h-1z"/></svg>', expiresAt: Date.now() + 180_000});
            }
            if (path.startsWith("/api/cosmos.collectors.bilibili/auth/poll")) {
                return Response.json({status: "waiting", loggedIn: false, nickname: null, maskedUid: null, message: "等待扫码"});
            }
            if (path === "/api/cosmos.collectors.x/status") {
                return Response.json({configured: xSavedSecret !== "", screenName: null, hasProxy: false, proxyHost: null, forYouEnabled: true, followingEnabled: true, intervalMinutes: 30, paused: false, pausedCode: null, pausedReason: null, pausedAt: null, streams: []});
            }
            if (path === "/api/cosmos.collectors.x/auth/credentials") {
                xSavedSecret = String(body.authToken ?? "");
                return Response.json({configured: true, screenName: "@cosmos", hasProxy: false, proxyHost: null, forYouEnabled: true, followingEnabled: true, intervalMinutes: 30, paused: false, pausedCode: null, pausedReason: null, pausedAt: null, streams: []});
            }
            if (path === "/api/cosmos.agent/model" && method === "GET") return Response.json(modelView);
            if (path === "/api/cosmos.agent/model" && method === "PUT") {
                modelView = {configured: true, baseUrl: String(body.baseUrl), modelId: String(body.modelId), keyless: Boolean(body.keyless), hasKey: Boolean(body.apiKey)};
                return Response.json(modelView);
            }
            if (path === "/api/cosmos.watchdog/rules" && method === "GET") return Response.json({rules: [...watchdogRules]});
            if (path === "/api/cosmos.watchdog/rules" && method === "POST") {
                const created = {id: "wd-1", name: String(body.name), enabled: true, kind: "keyword" as const, pattern: String(body.pattern ?? ""), sourceId: null, severity: "watch" as const, cooldownSeconds: 600, notify: {}, lastHitAt: null, snoozedUntil: null, disabledReason: null};
                watchdogRules.push(created);
                return Response.json({rule: created}, {status: 201});
            }
            if (path === "/api/cosmos.watchdog/email" && method === "GET") return Response.json(emailView);
            if (path === "/api/cosmos.watchdog/email" && method === "PUT") {
                emailView = {configured: true, host: String(body.host), port: Number(body.port), security: "tls", from: String(body.from), to: body.to as string[], hasCredentials: Boolean(body.password)};
                return Response.json(emailView);
            }
            if (path === "/api/cosmos.network/config" && method === "GET") return Response.json(networkView);
            if (path === "/api/cosmos.network/config" && method === "PUT") {
                const g = body.global as Record<string, unknown> | undefined;
                if (g !== undefined) {
                    if (typeof g.password === "string") proxySavedPass = g.password;
                    networkView = {
                        ...networkView,
                        global: {
                            ...networkView.global,
                            mode: (g.mode as "system" | "custom" | "direct") ?? networkView.global.mode,
                            host: typeof g.host === "string" ? g.host : networkView.global.host,
                            port: typeof g.port === "number" ? g.port : networkView.global.port,
                            hasCredentials: proxySavedPass !== "",
                        },
                    };
                }
                return Response.json(networkView);
            }
            if (path === "/api/cosmos.network/test" && method === "POST") {
                return Response.json({ok: true, channel: "global", targetUrl: "https://example.com", route: "proxy", proxyOrigin: "http://127.0.0.1:7890", status: 200, latencyMs: 36, message: "出口连通（HTTP 200）"});
            }
            if (path === "/api/cosmos.workbench-shell/maintenance/overview" && method === "GET") {
                return Response.json(maintenanceView);
            }
            if (path === "/api/cosmos.media/prune" && method === "POST") {
                maintenanceView = {...maintenanceView, media: {...maintenanceView.media, entryCount: 0, diskFileCount: 0, diskBytes: 0}};
                return Response.json({removedEntries: 5, removedFiles: 5, freedBytes: 128000, remainingEntries: 0, remainingBytes: 0});
            }
            return new Response("404 Not Found", {status: 404});
        });

        const {workbench, memory} = await mountReady({
            loadSource: () => createDataSource({request, loadSample: () => Promise.reject(new Error("unexpected sample")), memory: memoryFolder(), now: () => Date.now()}),
        });

        // 首页同时具备左下角设置按钮与顶栏灵动岛设置按钮，点击后原地切入主浮岛全幅设置工作区（不弹 ModalDialog）
        expect(inBody("[data-cosmos-open-settings]")).not.toBeNull();
        expect(inBody("[data-cosmos-masthead-settings]")).not.toBeNull();
        await click("[data-cosmos-masthead-settings]");

        await vi.waitFor(() => expect(inBody("[data-cosmos-settings-workspace]")).not.toBeNull());
        expect(inBody("[data-cosmos-rail]")!.getAttribute("data-mode")).toBe("settings");
        expect(inBody("[data-cosmos-settings-back]")).not.toBeNull();
        expect(inBody("[data-cosmos-settings-stage='bilibili']")).not.toBeNull();

        // B 站舞台自动生成离线二维码
        await vi.waitFor(() => expect(inBody("[data-cosmos-bilibili-qr]")).not.toBeNull());
        expect(biliQrCalls).toBeGreaterThanOrEqual(1);

        // 切 X 平台录入凭据后提交即清且永不回显明文
        await click('[data-cosmos-settings-platform="x"]');
        await vi.waitFor(() => expect(inBody('[data-cosmos-settings-stage="x"]')).not.toBeNull());
        await type("[data-cosmos-x-auth-token]", "x_secret_token_9999");
        await type("[data-cosmos-x-ct0]", "x_secret_ct0_8888");
        await click("[data-cosmos-x-save]");
        await vi.waitFor(() => expect(xSavedSecret).toBe("x_secret_token_9999"));
        expect(document.body.textContent).not.toContain("x_secret_token_9999");

        // 切 QQ 平台新增脱敏监听群
        await click('[data-cosmos-settings-platform="qq"]');
        await vi.waitFor(() => expect(inBody('[data-cosmos-settings-stage="qq"]')).not.toBeNull());
        await type("[data-cosmos-qq-group-alias]", "系统讨论群");
        await type("[data-cosmos-qq-group-id]", "123456789");
        inBody('[data-cosmos-settings-stage="qq"] form')!.dispatchEvent(new Event("submit", {cancelable: true}));
        await vi.waitFor(() => expect(inBody('[data-cosmos-qq-group="qq-g1"]')).not.toBeNull());
        expect(document.body.textContent).not.toContain("123456789");

        // 切 RSS 平台新增并删除订阅源
        await click('[data-cosmos-settings-platform="rss"]');
        await vi.waitFor(() => expect(inBody('[data-cosmos-rss-card="rss-1"]')).not.toBeNull());
        await type("[data-cosmos-rss-url-input]", "https://blog.example.com/feed.xml");
        inBody('[data-cosmos-settings-stage="rss"] form')!.dispatchEvent(new Event("submit", {cancelable: true}));
        await vi.waitFor(() => expect(inBody('[data-cosmos-rss-card="rss-2"]')).not.toBeNull());
        await click('[data-cosmos-rss-delete="rss-2"]');
        await vi.waitFor(() => expect(inBody('[data-cosmos-rss-card="rss-2"]')).toBeNull());

        // 切模型与加密密钥并保存
        await click('[data-cosmos-settings-nav="models"]');
        await vi.waitFor(() => expect(inBody('[data-cosmos-settings-section="models"]')).not.toBeNull());
        await type("[data-cosmos-model-baseurl]", "https://api.deepseek.com/v1");
        await type("[data-cosmos-model-id]", "deepseek-chat");
        await type("[data-cosmos-model-apikey]", "sk-top-secret-key-1234");
        await click("[data-cosmos-model-save-key]");
        await vi.waitFor(() => expect(modelView.hasKey).toBe(true));
        expect(document.body.textContent).not.toContain("sk-top-secret-key-1234");

        // 切值守与邮件告警并新增规则
        await click('[data-cosmos-settings-nav="watchdog"]');
        await vi.waitFor(() => expect(inBody('[data-cosmos-settings-section="watchdog"]')).not.toBeNull());
        await type("[data-cosmos-watchdog-rule-name]", "液冷告警");
        await type("[data-cosmos-watchdog-rule-pattern]", "液冷");
        inBody('[data-cosmos-settings-section="watchdog"] form')!.dispatchEvent(new Event("submit", {cancelable: true}));
        await vi.waitFor(() => expect(inBody('[data-cosmos-watchdog-rule="wd-1"]')).not.toBeNull());

        // 切网络与代理：配置自定义代理与加密密码（不回显）并一键测速
        await click('[data-cosmos-settings-nav="network"]');
        await vi.waitFor(() => expect(inBody('[data-cosmos-settings-section="network"]')).not.toBeNull());
        await click('[data-cosmos-network-mode="custom"]');
        await type("[data-cosmos-network-global-host]", "127.0.0.1");
        await type("[data-cosmos-network-global-port]", "7890");
        await type("[data-cosmos-network-global-pass]", "proxy_secret_777");
        await click("[data-cosmos-network-global-save]");
        await vi.waitFor(() => expect(proxySavedPass).toBe("proxy_secret_777"));
        expect(document.body.textContent).not.toContain("proxy_secret_777");
        await click("[data-cosmos-network-test-btn]");
        await vi.waitFor(() => expect(inBody("[data-cosmos-network-test-result]")?.textContent).toContain("36 ms"));

        // 切外观与排版：测试五套昼夜主题、字号档位、字体预设、自定义字体与动效偏好
        await click('[data-cosmos-settings-nav="appearance"]');
        await vi.waitFor(() => expect(inBody('[data-cosmos-settings-section="appearance"]')).not.toBeNull());
        await click('[data-cosmos-theme-card="deep-pine"]');
        expect(workbench.themeId.value).toBe("deep-pine");
        expect(workbench.appearance.value).toBe("dark");
        await click('[data-cosmos-ui-size="relaxed"]');
        expect(workbench.preferences.value.uiFontSize).toBe("relaxed");
        await click('[data-cosmos-font-preset="book-serif"]');
        expect(workbench.preferences.value.fontPreset).toBe("book-serif");
        await type("[data-cosmos-custom-font-input]", "LXGW WenKai");
        await click("[data-cosmos-custom-font-apply]");
        expect(workbench.preferences.value.customFont).toBe("LXGW WenKai");
        await click('[data-cosmos-motion-option="reduced"]');
        expect(workbench.preferences.value.motionPreference).toBe("reduced");

        // 切记忆文档与画像：按需加载 nb-markdown 编辑器、切换源码模式编辑保存 PROFILE.md 并切 notes.md
        await click('[data-cosmos-settings-nav="profile"]');
        await vi.waitFor(() => expect(inBody("[data-cosmos-memory-rich-editor]")).not.toBeNull(), {timeout: 10_000});
        await click('[data-cosmos-md-mode="source"]');
        await vi.waitFor(() => expect(inBody("[data-cosmos-profile-editor]")).not.toBeNull());
        await type("[data-cosmos-profile-editor]", "# 我的画像\n- AI Infra\n");
        await click("[data-cosmos-profile-save]");
        await vi.waitFor(() => expect(memory.files.get("PROFILE.md")).toContain("AI Infra"));
        await click('[data-cosmos-memory-tab="notes.md"]');
        await vi.waitFor(() => expect(inBody('[data-cosmos-memory-tab="notes.md"]')?.getAttribute("aria-selected")).toBe("true"));

        // 切数据与维护：展示目录与体积统计并一键清理图片缓存
        await click('[data-cosmos-settings-nav="maintenance"]');
        await vi.waitFor(() => expect(inBody('[data-cosmos-settings-section="maintenance"]')).not.toBeNull());
        expect(inBody("[data-cosmos-maintenance-root]")?.textContent).toContain("/tmp/cosmos-state");
        await click("[data-cosmos-maintenance-prune-expired]");
        await vi.waitFor(() => expect(inBody("[data-cosmos-maintenance-prune-result]")?.textContent).toContain("5"));

        // 点「返回今日头版」流畅返回并恢复首页视图
        await click("[data-cosmos-settings-back]");
        await vi.waitFor(() => expect(inBody("[data-cosmos-settings-workspace]")).toBeNull());
        expect(inBody("[data-cosmos-rail]")!.getAttribute("data-mode")).toBe("home");
        expect(inBody("[data-cosmos-floating-pill]")).not.toBeNull();
    });

    it("Phase 2 智能推荐流交互：排序视图切换、理由调教弹层、跨源多视角精读与推荐设置页", async () => {
        const {workbench} = await mountReady();

        // 1. 排序视图切换、隐藏已读与换一批
        expect(inBody("[data-cosmos-rec-bar]")).not.toBeNull();
        await click('[data-cosmos-sort="hot"]');
        expect(workbench.sortMode.value).toBe("hot");
        await click('[data-cosmos-sort="latest"]');
        expect(workbench.sortMode.value).toBe("latest");
        await click('[data-cosmos-sort="recommended"]');
        expect(workbench.sortMode.value).toBe("recommended");
        await click("[data-cosmos-hide-read]");
        expect(workbench.hideRead.value).toBe(true);
        await click("[data-cosmos-hide-read]");
        expect(workbench.hideRead.value).toBe(false);
        await click("[data-cosmos-shuffle]");
        expect(workbench.refreshSeed.value).toBe(1);

        // 2. 点击焦点卡的推荐理由打开调教 Popover（不误触打开精读），可见得分拆解并可执行写入 PROFILE.md
        await click("[data-cosmos-hero] [data-cosmos-reason-trigger]");
        await vi.waitFor(() => expect(inBody("[data-cosmos-reason-popover]")).not.toBeNull());
        expect(inBody("[data-cosmos-sheet]")).toBeNull();
        expect(inBody("[data-cosmos-score-breakdown]")).not.toBeNull();
        await click("[data-cosmos-tune-add-profile]");
        await vi.waitFor(() => expect(inBody("[data-cosmos-reason-popover]")).toBeNull());

        // 3. 点击跨源聚合胶囊进精读浮岛，并平滑切换到同事件的另一平台视角
        expect(inBody("[data-cosmos-cluster-badge]")).not.toBeNull();
        await click("[data-cosmos-cluster-badge]");
        await vi.waitFor(() => expect(inBody("[data-cosmos-cluster-switcher]")).not.toBeNull());
        await click('[data-cosmos-cluster-option="item-blackwell-x-thread"]');
        await vi.waitFor(() => expect(inBody("[data-cosmos-sheet]")?.textContent).toContain("现场拆解 GB200"));
        await click("[data-cosmos-sheet-close]");
        await vi.waitFor(() => expect(inBody("[data-cosmos-sheet]")).toBeNull());

        // 4. 设置中心 -> 「推荐与兴趣权重」页：查看双周期兴趣标签、一键删除、改探索滑块与触发重算
        await click("[data-cosmos-masthead-settings]");
        await vi.waitFor(() => expect(inBody("[data-cosmos-settings-workspace]")).not.toBeNull());
        await click('[data-cosmos-settings-nav="recommendation"]');
        await vi.waitFor(() => expect(inBody('[data-cosmos-settings-section="recommendation"]')).not.toBeNull());
        await vi.waitFor(() => expect(inBody('[data-cosmos-interest-row="long:ai 算力"]')).not.toBeNull());

        await click('[data-cosmos-rec-delete-interest="topic:ai 算力"]');
        await vi.waitFor(() => expect(inBody('[data-cosmos-interest-row="long:ai 算力"]')).toBeNull());

        await click('[data-cosmos-rec-role="fast"]');
        await vi.waitFor(() => expect(workbench.recommendationOverview.value?.config.enrichmentRole).toBe("fast"));

        await click("[data-cosmos-rec-recompute]");
        await vi.waitFor(() => expect(workbench.recomputing.value).toBe(false));
    });
});
