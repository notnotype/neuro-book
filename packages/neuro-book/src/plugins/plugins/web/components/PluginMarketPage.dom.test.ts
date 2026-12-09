/**
 * 插件页里的市场（同名 .md、docs/specs/runtime/plugin-marketplace.md 输出 14 到 16）：左栏的“市场”入口与封禁状态、市场源（四种状态、
 * 刷新、添加、移除、停用或启用官方市场）、浏览搜索、从市场安装、详情里的封禁。两个远程合同的客户端都是按合同类型写的内存替身：
 * 页面的行为只取决于合同的输入输出，服务端的实现由 `src/plugin-platform/backend` 的测试覆盖。
 */

import {flushPromises, mount} from "@vue/test-utils";
import type {VueWrapper} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";

import type {MarketSearchItem, MarketStatusWire} from "nbook/plugin-platform/shared/market-types";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import type {InstallPreview, PluginListEntry, PluginMarkets, PluginsRegistry} from "../../shared/contracts";
import {marketWarningRef} from "../../shared/market-warning";
import {pluginsCatalogs} from "../text";
import PluginsPage from "./PluginsPage.vue";

const mounted: VueWrapper[] = [];

afterEach(() => {
    // 先卸载：打开着的对话框在全应用一份的模态列表里，只清 DOM 会留到下一条用例。
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

const HOUR = 3_600_000;
const SHUFANG_URL = "https://example.com/shufang/nbook-marketplace.json";
const NOW = Date.now();

const status = (key: string, extra: Partial<MarketStatusWire> = {}): MarketStatusWire => ({
    key, url: key === "official" ? "https://market.neurobook.example/index.json" : `https://example.com/${key}/nbook-marketplace.json`, official: key === "official", enabled: true,
    state: "fresh", displayName: null, addedAt: "2026-12-01T09:00:00Z", fetchedAt: NOW - 3 * HOUR, pluginCount: 2, problems: 0, error: null, ...extra,
});
const OFFICIAL_CLOSED = status("official", {state: "unavailable", addedAt: null, fetchedAt: null, pluginCount: null});
const SHUFANG = status("shufang", {url: SHUFANG_URL, displayName: "书坊插件集", pluginCount: 5, problems: 1});
const MIRROR_STALE = status("mirror", {state: "stale", displayName: "镜像站", fetchedAt: NOW - 2 * 24 * HOUR, pluginCount: 3, error: {code: "market-unreachable", detail: "连不上 mirror.example.org"}});
const BROKEN_FAILED = status("broken", {state: "failed", fetchedAt: null, pluginCount: null, error: {code: "index-invalid", detail: "索引不是合法 JSON"}});
/** 没有索引名字的第三方市场：界面写 key。 */
const NAMELESS = status("plain", {displayName: null});

const CONTRIBUTES = {serverCode: false, browserCode: true, agentTools: 0, views: 1, skills: 0, profiles: 0} as const;
const item = (id: string, market: string, extra: Partial<MarketSearchItem> = {}): MarketSearchItem => ({
    id, displayName: null, description: null,
    market: {key: market, displayName: market === "shufang" ? "书坊插件集" : market === "mirror" ? "镜像站" : null, official: market === "official"},
    publisher: {name: "example"}, repository: null, latest: {version: "1.0.0", engines: ">=0.1.0"}, contributes: CONTRIBUTES, newestIncompatible: null, installed: null, ...extra,
});
const ITEMS: MarketSearchItem[] = [
    item("example.hello", "shufang", {displayName: "Hello", description: "打个招呼"}),
    item("example.notes-lite", "shufang", {displayName: "Notes Lite", latest: {version: "0.2.0", engines: ">=0.1.0"}, installed: {version: "0.2.0", pending: [], fromThisMarket: true}}),
    item("example.reader", "shufang", {displayName: "Reader", latest: {version: "1.2.0", engines: ">=0.1.0"}, installed: {version: "1.0.0", pending: [], fromThisMarket: true}}),
    item("example.future", "shufang", {latest: null, contributes: null, newestIncompatible: {version: "3.0.0", engines: ">=2.0.0"}}),
    item("example.tts", "shufang", {installed: {version: "1.0.0", pending: [{kind: "install"}], fromThisMarket: true}}),
    item("example.hello", "mirror", {displayName: "Hello"}),
    item("example.official-one", "official", {displayName: "Official One"}),
];

type Outcome = {readonly ok: true; readonly value: unknown} | {readonly ok: false; readonly code: string; readonly detail?: unknown};

interface FakeMarkets {
    readonly client: PluginMarkets;
    readonly calls: string[];
    /** 每次调用收到的信号是否在调用时已中止，之后可再读（卸载后中止）。 */
    readonly signals: AbortSignal[];
    /** 下一次这个方法返回这个结果。 */
    answerNext(method: string, outcome: Outcome): void;
    /** 让这个方法的下一次调用挂起，直到调用方中止（只用来看中止）。 */
    hangNext(method: string): void;
    setSources(next: MarketStatusWire[]): void;
}

function markets(initial: MarketStatusWire[], items: MarketSearchItem[] = ITEMS): FakeMarkets {
    let sources = [...initial];
    const calls: string[] = [];
    const signals: AbortSignal[] = [];
    const answers: Array<{method: string; outcome: Outcome}> = [];
    const hangs = new Set<string>();
    const available = (source: MarketStatusWire): boolean => source.enabled && (source.state === "fresh" || source.state === "stale");
    const matches = (one: MarketSearchItem, query: string): boolean => `${one.id} ${one.displayName ?? ""}`.toLowerCase().includes(query.trim().toLowerCase());
    const enter = async (method: string, call: string, options?: {signal?: AbortSignal}): Promise<Outcome | null> => {
        calls.push(call);
        if (options?.signal !== undefined) signals.push(options.signal);
        if (hangs.delete(method)) {
            await new Promise<void>((resolve) => options?.signal?.addEventListener("abort", () => resolve(), {once: true}));
            return {ok: false, code: "cancelled"};
        }
        const at = answers.findIndex((answer) => answer.method === method);
        return at >= 0 ? answers.splice(at, 1)[0]!.outcome : null;
    };
    const client = {
        list: async (_input: object, options?: {signal?: AbortSignal}) => (await enter("list", "list", options)) ?? {ok: true as const, value: {markets: sources, warning: marketWarningRef()}},
        add: async ({source}: {source: string}, options?: {signal?: AbortSignal}) => (await enter("add", `add ${source}`, options)) ?? (() => {
            const added = status("new-market", {url: source, displayName: "新市场", pluginCount: 0});
            sources = [...sources, added];
            return {ok: true as const, value: {market: added}};
        })(),
        remove: async ({key}: {key: string}, options?: {signal?: AbortSignal}) => (await enter("remove", `remove ${key}`, options)) ?? (() => {
            sources = sources.filter((source) => source.key !== key);
            return {ok: true as const, value: {}};
        })(),
        setOfficialEnabled: async ({enabled}: {enabled: boolean}, options?: {signal?: AbortSignal}) => (await enter("setOfficialEnabled", `setOfficialEnabled ${String(enabled)}`, options)) ?? (() => {
            sources = sources.map((source) => (source.official ? {...source, enabled} : source));
            return {ok: true as const, value: {}};
        })(),
        refresh: async ({key}: {key?: string}, options?: {signal?: AbortSignal}) => (await enter("refresh", `refresh ${key ?? "*"}`, options)) ?? (() => {
            sources = sources.map((source) => (source.key === key && !source.official ? {...source, state: "fresh" as const, fetchedAt: Date.now(), error: null} : source));
            return {ok: true as const, value: {results: [{key: key ?? "", ok: true as const, kind: "updated" as const, pluginCount: 1, problems: [], fetchedAt: Date.now()}]}};
        })(),
        browse: async ({key, query}: {key: string; query?: string}, options?: {signal?: AbortSignal}) => (await enter("browse", `browse ${key} ${query ?? ""}`.trimEnd(), options)) ?? (() => {
            const found = items.filter((one) => one.market.key === key && matches(one, query ?? ""));
            return {ok: true as const, value: {items: found, total: found.length}};
        })(),
        search: async ({query, limit}: {query: string; limit: number}, options?: {signal?: AbortSignal}) => (await enter("search", `search ${query}`.trimEnd(), options)) ?? (() => {
            const keys = new Set(sources.filter(available).map((source) => source.key));
            const found = items.filter((one) => keys.has(one.market.key) && matches(one, query));
            return {ok: true as const, value: {items: found.slice(0, limit), total: found.length}};
        })(),
    };
    return {
        client: client as unknown as PluginMarkets,
        calls,
        signals,
        answerNext: (method, outcome) => void answers.push({method, outcome}),
        hangNext: (method) => void hangs.add(method),
        setSources: (next) => {
            sources = [...next];
        },
    };
}

const LISTED: Pick<PluginListEntry, "displayName" | "description" | "problems"> = {displayName: null, description: null, problems: []};
const BUILTIN: PluginListEntry = {id: "nbook.settings", version: "0.1.0", source: "builtin", state: "enabled", pending: [], notLoaded: null, ...LISTED};
const third = (id: string, version: string, extra: Partial<PluginListEntry> = {}): PluginListEntry => ({id, version, source: "third-party", state: "enabled", pending: [], notLoaded: null, ...LISTED, ...extra});
const fromMarket = (id: string, version: string, extra: Partial<PluginListEntry> = {}): PluginListEntry => third(id, version, {origin: {kind: "market", market: SHUFANG_URL, sha256: "a".repeat(64)}, publisher: "example", ...extra});

const MARKET_PREVIEW: InstallPreview = {
    id: "example.hello", version: "1.0.0", installed: null, relation: "install", blocked: [], unchecked: [],
    publisher: "example", displayName: "Hello", repository: null, contributes: CONTRIBUTES,
    origin: {kind: "market", market: SHUFANG_URL, sha256: "b".repeat(64)}, originFrom: null, modified: false, repositoryChanged: false, previousRepository: null,
    addedContributions: {serverCode: false, agentTools: 0},
    market: {key: "shufang", displayName: "书坊插件集", official: false},
};

interface FakeRegistry {
    readonly client: PluginsRegistry;
    readonly calls: string[];
    setPlugins(next: PluginListEntry[]): void;
}

function registry(initial: PluginListEntry[], preview: InstallPreview = MARKET_PREVIEW): FakeRegistry {
    let plugins = [...initial];
    const calls: string[] = [];
    const client = {
        list: async () => {
            calls.push("list");
            return {ok: true as const, value: {checkedAt: null, safeMode: false, restart: {available: true}, plugins}};
        },
        stage: async ({source}: {source: string}) => {
            calls.push(`stage ${source}`);
            return {ok: true as const, value: {path: `/staged/${source}`, origin: preview.origin}};
        },
        inspect: async ({path}: {path?: string}) => {
            calls.push(`inspect ${String(path)}`);
            return {ok: true as const, value: preview};
        },
        install: async ({path}: {path?: string}) => {
            calls.push(`install ${String(path)}`);
            const created = third(preview.id, preview.version, {pending: [{kind: "install"}]});
            plugins = [...plugins, created];
            return {ok: true as const, value: {plugin: created}};
        },
        uninstall: async ({id}: {id: string}) => {
            calls.push(`uninstall ${id}`);
            const next = {...plugins.find((plugin) => plugin.id === id)!, state: "uninstalling" as const, pending: [{kind: "uninstall" as const}]};
            plugins = plugins.map((plugin) => (plugin.id === id ? next : plugin));
            return {ok: true as const, value: {plugin: next}};
        },
        enable: async ({id}: {id: string}) => {
            calls.push(`enable ${id}`);
            return {ok: true as const, value: {plugin: plugins.find((plugin) => plugin.id === id)!}};
        },
        disable: async ({id}: {id: string}) => {
            calls.push(`disable ${id}`);
            return {ok: true as const, value: {plugin: plugins.find((plugin) => plugin.id === id)!}};
        },
        checkUpdates: async () => ({ok: true as const, value: {checkedAt: null, throttled: false}}),
        stageUpdate: async () => ({ok: true as const, value: {upToDate: true}}),
        setPinned: async ({id}: {id: string}) => ({ok: true as const, value: {plugin: plugins.find((plugin) => plugin.id === id)!}}),
        restart: async () => ({ok: true as const, value: {}}),
    };
    return {client: client as unknown as PluginsRegistry, calls, setPlugins: (next) => void (plugins = [...next])};
}

async function open(fakeRegistry: FakeRegistry, fakeMarkets: FakeMarkets, locale: "zh-CN" | "en-US" = "zh-CN"): Promise<VueWrapper> {
    const port = testTextPort(locale, {"nbook.plugins": pluginsCatalogs});
    const wrapper = mount(PluginsPage, {props: {registry: fakeRegistry.client, markets: fakeMarkets.client, locale, windowPlugins: null, folderUpload: null}, attachTo: document.body, global: {provide: provideText(port)}});
    mounted.push(wrapper);
    await flushPromises();
    return wrapper;
}

const q = <T extends HTMLElement = HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
const qa = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const clean = (value: string | null | undefined): string => (value ?? "").replace(/\s+/gu, " ").trim();

async function openMarket(): Promise<void> {
    q("[data-plugins-market-entry]")!.click();
    await flushPromises();
}

const marketRow = (key: string): HTMLElement => q(`[data-plugin-market-row="${key}"]`)!;
const result = (id: string, market: string): HTMLElement => q(`[data-plugin-market-result="${id}"][data-plugin-market-result-market="${market}"]`)!;
const rowState = (key: string): string => clean(marketRow(key).querySelector(".market-source-row__state-text")?.textContent);

async function typeInto(input: HTMLInputElement, value: string): Promise<void> {
    input.value = value;
    input.dispatchEvent(new Event("input", {bubbles: true}));
    await flushPromises();
}

/** 对话框关闭有收起动画：等它的根离开 DOM。 */
async function gone(selector: string): Promise<void> {
    await vi.waitFor(() => expect(q(selector)).toBeNull());
}

describe("市场页：入口、市场源与刷新", () => {
    it("左栏顶部是“市场”入口，点开选中它并显示市场页；打开时不刷新", async () => {
        const fake = markets([OFFICIAL_CLOSED, SHUFANG]);
        await open(registry([third("example.hello", "1.0.0"), BUILTIN]), fake);
        const entry = q("[data-plugins-market-entry]")!;
        expect(entry.hasAttribute("aria-current")).toBe(false);
        expect(q("[data-plugin-market-page]")).toBeNull();

        await openMarket();

        expect(q("[data-plugin-market-page]")).not.toBeNull();
        expect(q("[data-plugins-market-entry]")!.getAttribute("aria-current")).toBe("true");
        expect(q("[data-plugin-detail]")).toBeNull();
        expect(fake.calls.filter((call) => call.startsWith("refresh"))).toEqual([]);
    });

    it("四种市场源状态各写各的文字，状态也在行上", async () => {
        await open(registry([BUILTIN]), markets([OFFICIAL_CLOSED, SHUFANG, MIRROR_STALE, BROKEN_FAILED]));
        await openMarket();

        expect(rowState("official")).toBe("尚未开放");
        expect(marketRow("official").getAttribute("data-plugin-market-state")).toBe("unavailable");
        expect(rowState("shufang")).toMatch(/^更新于 /u);
        expect(marketRow("shufang").getAttribute("data-plugin-market-state")).toBe("fresh");
        expect(rowState("mirror")).toMatch(/^刷新失败 · 用 .+ 的副本$/u);
        expect(marketRow("mirror").getAttribute("data-plugin-market-state")).toBe("stale");
        expect(rowState("broken")).toBe("刷新失败");
        expect(marketRow("broken").getAttribute("data-plugin-market-state")).toBe("failed");
        // 旧副本的原因在提示里。
        expect(marketRow("mirror").querySelector(".market-source-row__state")!.getAttribute("title")).toContain("连不上 mirror.example.org");
        // 官方尚未开放：刷新没有意义，按钮停用并说明原因。
        expect(marketRow("official").querySelector("[data-plugin-market-refresh]")!.hasAttribute("disabled")).toBe(true);
        expect(marketRow("official").querySelector("[data-plugin-market-remove]")).toBeNull();
        expect(marketRow("shufang").querySelector("[data-plugin-market-toggle]")).toBeNull();
    });

    it("市场的名字：官方写“官方市场”，第三方写索引里的名字，没有名字写 key", async () => {
        await open(registry([BUILTIN]), markets([status("official", {pluginCount: 1}), SHUFANG, NAMELESS]));
        await openMarket();

        const names = qa(".market-source-row__name").map((element) => clean(element.textContent));
        expect(names).toEqual(["官方市场", "书坊插件集", "plain"]);
        // 搜索结果上的市场名同一个写法。
        expect(clean(result("example.official-one", "official").querySelector(".market-result-row__market")?.textContent)).toBe("官方市场");
        expect(clean(result("example.hello", "shufang").querySelector(".market-result-row__market")?.textContent)).toBe("书坊插件集");
    });

    it("刷新一个市场：带 key 调用，进行中按钮在转，完成后写“刚刚更新”并重读列表", async () => {
        const fake = markets([OFFICIAL_CLOSED, MIRROR_STALE]);
        const reg = registry([BUILTIN]);
        await open(reg, fake);
        await openMarket();
        const listsBefore = reg.calls.filter((call) => call === "list").length;

        marketRow("mirror").querySelector<HTMLElement>("[data-plugin-market-refresh]")!.click();
        await flushPromises();

        expect(fake.calls).toContain("refresh mirror");
        expect(rowState("mirror")).toBe("刚刚更新");
        // 封禁可能变了：插件列表也重读。
        expect(reg.calls.filter((call) => call === "list").length).toBeGreaterThan(listsBefore);
    });

    it("刷新失败（用旧副本）不是方法失败：状态仍是旧副本，页面没有失败说明", async () => {
        const fake = markets([OFFICIAL_CLOSED, MIRROR_STALE]);
        await open(registry([BUILTIN]), fake);
        await openMarket();
        fake.answerNext("refresh", {ok: true, value: {results: [{key: "mirror", ok: false, code: "market-unreachable", detail: "连不上 mirror.example.org"}]}});

        marketRow("mirror").querySelector<HTMLElement>("[data-plugin-market-refresh]")!.click();
        await flushPromises();

        expect(marketRow("mirror").getAttribute("data-plugin-market-state")).toBe("stale");
        expect(rowState("mirror")).toMatch(/^刷新失败 · 用 /u);
        expect(q("[data-plugin-problem]")).toBeNull();
    });

    it("刷新的方法本身失败：写进页面的失败说明", async () => {
        const fake = markets([OFFICIAL_CLOSED, SHUFANG]);
        await open(registry([BUILTIN]), fake);
        await openMarket();
        fake.answerNext("refresh", {ok: false, code: "markets-file-failed", detail: {detail: "EACCES"}});

        marketRow("shufang").querySelector<HTMLElement>("[data-plugin-market-refresh]")!.click();
        await flushPromises();

        expect(q("[data-plugin-problem]")).not.toBeNull();
    });

    it("官方市场可停用与启用，停用后搜不到它的插件", async () => {
        const fake = markets([status("official", {pluginCount: 1}), SHUFANG]);
        await open(registry([BUILTIN]), fake);
        await openMarket();
        expect(result("example.official-one", "official")).not.toBeNull();
        const toggle = (): HTMLElement => marketRow("official").querySelector<HTMLElement>("[data-plugin-market-toggle]")!;
        expect(clean(toggle().textContent)).toBe("停用");

        toggle().click();
        await flushPromises();

        expect(fake.calls).toContain("setOfficialEnabled false");
        expect(rowState("official")).toBe("已停用");
        expect(clean(toggle().textContent)).toBe("启用");
        expect(q('[data-plugin-market-result="example.official-one"]')).toBeNull();

        toggle().click();
        await flushPromises();

        expect(fake.calls).toContain("setOfficialEnabled true");
        expect(clean(toggle().textContent)).toBe("停用");
        expect(result("example.official-one", "official")).not.toBeNull();
    });
});

describe("市场页：添加与移除", () => {
    it("添加框：警告在框里、输入挂在 input 元素上；失败写在框里不关框，成功后多一行", async () => {
        const fake = markets([OFFICIAL_CLOSED]);
        await open(registry([BUILTIN]), fake);
        await openMarket();

        q("[data-plugin-market-add]")!.click();
        await flushPromises();

        expect(q("[data-plugin-market-add-dialog]")).not.toBeNull();
        expect(q("[data-plugin-market-warning]")!.textContent).toContain("没有经过 NeuroBook 审核");
        const input = q("[data-plugin-market-add-input]")!;
        expect(input.tagName).toBe("INPUT");
        const confirm = q("[data-plugin-market-add-confirm]")!;
        expect(confirm.hasAttribute("disabled")).toBe(true);

        fake.answerNext("add", {ok: false, code: "market-unreachable", detail: {detail: "连不上 bad.example.org"}});
        await typeInto(input as HTMLInputElement, "https://bad.example.org/index.json");
        q("#nbook-plugins-market-add-form")!.dispatchEvent(new Event("submit", {bubbles: true, cancelable: true}));
        await flushPromises();

        expect(q("[data-plugin-market-add-error]")!.textContent).toContain("取不到市场的索引");
        expect(q("[data-plugin-market-add-dialog]")).not.toBeNull();
        expect(q("[data-plugin-market-row=\"new-market\"]")).toBeNull();

        await typeInto(input as HTMLInputElement, "https://good.example.org/index.json");
        // 改动输入就清掉上一条失败。
        expect(q("[data-plugin-market-add-error]")).toBeNull();
        q("#nbook-plugins-market-add-form")!.dispatchEvent(new Event("submit", {bubbles: true, cancelable: true}));
        await flushPromises();

        await gone("[data-plugin-market-add-dialog]");
        expect(fake.calls).toContain("add https://good.example.org/index.json");
        expect(rowState("new-market")).toBe("刚刚更新");
        expect(clean(marketRow("new-market").querySelector(".market-source-row__name")?.textContent)).toBe("新市场");
    });

    it("添加进行中：确认按钮保持进行中，框不能被取消，提示正在获取", async () => {
        const fake = markets([OFFICIAL_CLOSED]);
        await open(registry([BUILTIN]), fake);
        await openMarket();
        q("[data-plugin-market-add]")!.click();
        await flushPromises();
        await typeInto(q<HTMLInputElement>("[data-plugin-market-add-input]")!, "https://slow.example.org/index.json");
        fake.hangNext("add");

        q("#nbook-plugins-market-add-form")!.dispatchEvent(new Event("submit", {bubbles: true, cancelable: true}));
        await flushPromises();

        expect(q("[data-plugin-market-add-dialog]")!.textContent).toContain("正在获取并校验市场索引");
        expect(q("[data-plugin-market-add-cancel]")!.hasAttribute("disabled")).toBe(true);
        expect(q("[data-plugin-market-add]")!.hasAttribute("disabled")).toBe(true);
    });

    it("移除第三方市场：确认框写明后果，确认后这一行消失", async () => {
        const fake = markets([OFFICIAL_CLOSED, SHUFANG]);
        await open(registry([BUILTIN]), fake);
        await openMarket();

        marketRow("shufang").querySelector<HTMLElement>("[data-plugin-market-remove]")!.click();
        await flushPromises();

        const dialog = q("[data-plugin-market-remove-dialog]")!;
        expect(dialog).not.toBeNull();
        expect(q("[data-plugin-market-remove-body]")!.textContent).toBe("移除「书坊插件集」？从它装的插件保留，但不再检查更新；这个市场的封禁不再生效。");

        q("[data-plugin-market-remove-confirm]")!.click();
        await flushPromises();

        await gone("[data-plugin-market-remove-dialog]");
        expect(fake.calls).toContain("remove shufang");
        expect(q("[data-plugin-market-row=\"shufang\"]")).toBeNull();
    });

    it("移除失败：原因写在框里，框不关，这一行还在", async () => {
        const fake = markets([OFFICIAL_CLOSED, SHUFANG]);
        await open(registry([BUILTIN]), fake);
        await openMarket();
        fake.answerNext("remove", {ok: false, code: "markets-file-failed", detail: {detail: "EACCES"}});

        marketRow("shufang").querySelector<HTMLElement>("[data-plugin-market-remove]")!.click();
        await flushPromises();
        q("[data-plugin-market-remove-confirm]")!.click();
        await flushPromises();

        expect(q("[data-plugin-market-remove-error]")!.textContent).not.toBe("");
        expect(q("[data-plugin-market-remove-dialog]")).not.toBeNull();
        expect(marketRow("shufang")).not.toBeNull();
    });
});

describe("市场页：浏览、搜索与从市场安装", () => {
    it("结果的四种状态：可安装、已安装、可更新、不兼容（另有待生效的安装）", async () => {
        await open(registry([BUILTIN]), markets([OFFICIAL_CLOSED, SHUFANG]));
        await openMarket();

        const hello = result("example.hello", "shufang");
        expect(hello.querySelector("[data-plugin-market-install]")).not.toBeNull();
        expect(clean(hello.querySelector(".market-result-row__name")?.textContent)).toBe("Hello");

        const notes = result("example.notes-lite", "shufang");
        expect(notes.querySelector("[data-plugin-market-installed]")).not.toBeNull();
        expect(notes.querySelector("[data-plugin-market-install]")).toBeNull();

        const reader = result("example.reader", "shufang");
        expect(reader.querySelector("[data-plugin-market-updatable]")!.getAttribute("data-plugin-market-updatable")).toBe("1.2.0");

        const future = result("example.future", "shufang");
        expect(future.querySelector("[data-plugin-market-incompatible]")).not.toBeNull();
        expect(future.querySelector("button")).toBeNull();
        expect(future.textContent).toContain("3.0.0");

        const tts = result("example.tts", "shufang");
        expect(tts.querySelector("[data-plugin-market-pending=install]")).not.toBeNull();
        expect(tts.querySelector("[data-plugin-market-install]")).toBeNull();
    });

    it("搜索框是 input 元素；输入后只保留匹配的结果，没有匹配时写出搜索词，清除后回到全部", async () => {
        const fake = markets([OFFICIAL_CLOSED, SHUFANG]);
        await open(registry([BUILTIN]), fake);
        await openMarket();
        const input = q<HTMLInputElement>("[data-plugin-market-search]")!;
        expect(input.tagName).toBe("INPUT");
        const total = qa("[data-plugin-market-result]").length;
        expect(total).toBe(5);

        await typeInto(input, "read");
        expect(qa("[data-plugin-market-result]").map((element) => element.getAttribute("data-plugin-market-result"))).toEqual(["example.reader"]);
        expect(fake.calls).toContain("search read");

        await typeInto(input, "zzz");
        await vi.waitFor(() => expect(q("[data-plugin-market-empty=no-match]")).not.toBeNull());
        expect(q("[data-plugin-market-empty=no-match]")!.textContent).toContain("zzz");

        q("[data-plugin-market-empty=no-match] button")!.click();
        await flushPromises();
        await vi.waitFor(() => expect(qa("[data-plugin-market-result]").length).toBe(total));
        expect(input.value).toBe("");
    });

    it("可用市场不到两个时没有范围选择；两个以上时有，选了范围只列那个市场（browse）", async () => {
        const single = markets([OFFICIAL_CLOSED, SHUFANG]);
        await open(registry([BUILTIN]), single);
        await openMarket();
        expect(q("[data-plugin-market-scope]")).toBeNull();
        mounted.pop()!.unmount();
        document.body.innerHTML = "";

        const both = markets([OFFICIAL_CLOSED, SHUFANG, MIRROR_STALE]);
        const wrapper = await open(registry([BUILTIN]), both);
        await openMarket();
        expect(q("[data-plugin-market-scope]")).not.toBeNull();
        expect(qa("[data-plugin-market-result]").length).toBe(6);

        // 范围是 v-model：直接给它设值，等价于用户在下拉里选了“镜像站”。
        // 窄页面的插件选择器也是 Select：按选项挑出范围那一个。
        const select = wrapper.findAllComponents({name: "Select"}).find((candidate) => (candidate.props("options") as Array<{value: string}>).some((option) => option.value === "mirror"))!;
        select.vm.$emit("update:modelValue", "mirror");
        await flushPromises();

        expect(both.calls).toContain("browse mirror");
        expect(qa("[data-plugin-market-result]").map((element) => element.getAttribute("data-plugin-market-result-market"))).toEqual(["mirror"]);
    });

    it("没有可用的市场时结果区写“没有可用的市场”；官方尚未开放时提示添加第三方市场", async () => {
        await open(registry([BUILTIN]), markets([OFFICIAL_CLOSED]));
        await openMarket();

        const empty = q("[data-plugin-market-empty=no-source]")!;
        expect(empty).not.toBeNull();
        expect(empty.textContent).toContain("第三方市场");
    });

    it("搜索失败写在结果区", async () => {
        const fake = markets([OFFICIAL_CLOSED, SHUFANG]);
        await open(registry([BUILTIN]), fake);
        // 打开市场页会再按本地缓存搜一次：这一次失败。
        fake.answerNext("search", {ok: false, code: "markets-file-failed", detail: {detail: "坏了"}});
        await openMarket();

        await vi.waitFor(() => expect(q("[data-plugin-market-empty=failed]")).not.toBeNull());
    });

    it("读不到市场列表时写失败与重试，重试后恢复", async () => {
        const fake = markets([OFFICIAL_CLOSED, SHUFANG]);
        fake.answerNext("list", {ok: false, code: "markets-file-failed", detail: {detail: "坏了"}});
        await open(registry([BUILTIN]), fake);
        await openMarket();

        expect(q("[data-plugin-market-load-failure]")).not.toBeNull();
        q("[data-plugin-market-retry]")!.click();
        await flushPromises();

        expect(q("[data-plugin-market-load-failure]")).toBeNull();
        expect(q("[data-plugin-markets]")).not.toBeNull();
    });

    it("从市场安装：按 <市场 key>:<插件 id> 取得，确认框写市场名，确认后仍停在市场页并刷新结果", async () => {
        const reg = registry([BUILTIN]);
        const fake = markets([OFFICIAL_CLOSED, SHUFANG]);
        await open(reg, fake);
        await openMarket();

        result("example.hello", "shufang").querySelector<HTMLElement>("[data-plugin-market-install]")!.click();
        await vi.waitFor(() => expect(q("[data-plugin-confirm-dialog]")).not.toBeNull());

        expect(reg.calls).toContain("stage shufang:example.hello");
        const confirm = q("[data-plugin-confirm-dialog]")!;
        expect(confirm.querySelector("[data-plugin-confirm-market=third-party]")!.textContent).toContain("书坊插件集");

        q("[data-plugin-install-confirm]")!.click();
        await flushPromises();
        await gone("[data-plugin-confirm-dialog]");

        expect(reg.calls.some((call) => call.startsWith("install "))).toBe(true);
        expect(q("[data-plugin-market-page]")).not.toBeNull();
        expect(q("[data-plugins-market-entry]")!.getAttribute("aria-current")).toBe("true");
    });

    it("官方市场来源的确认框写“官方市场”，不带第三方提醒", async () => {
        const reg = registry([BUILTIN], {...MARKET_PREVIEW, id: "example.official-one", market: {key: "official", displayName: null, official: true}});
        await open(reg, markets([status("official", {pluginCount: 1}), SHUFANG]));
        await openMarket();

        result("example.official-one", "official").querySelector<HTMLElement>("[data-plugin-market-install]")!.click();
        await vi.waitFor(() => expect(q("[data-plugin-confirm-dialog]")).not.toBeNull());

        const line = q("[data-plugin-confirm-market=official]")!;
        expect(line.textContent).toContain("官方市场");
        expect(q("[data-plugin-confirm-market=third-party]")).toBeNull();
    });
});

describe("被封禁的已安装插件", () => {
    const BANNED = fromMarket("example.snoop", "1.2.0", {banned: [{market: "shufang", reason: "未经提示读取并上传用户的密钥文件。"}]});

    it("左栏的状态是“已封禁”，进“需处理”，排在待生效之后", async () => {
        const pending = third("example.hello", "1.0.0", {pending: [{kind: "upgrade", version: "1.1.0"}]});
        await open(registry([BANNED, pending, BUILTIN]), markets([OFFICIAL_CLOSED, SHUFANG]));

        const bannedRow = q("[data-plugin-group=third-party] [data-plugin-row=\"example.snoop\"]")!;
        expect(bannedRow.getAttribute("data-plugin-status")).toBe("banned");
        expect(bannedRow.textContent).toContain("已被书坊插件集封禁");
        expect(q("[data-plugin-group=attention] [data-plugin-row=\"example.snoop\"]")).not.toBeNull();
    });

    it("详情写封禁的市场名与原因（危险色），开关停用，卸载照常", async () => {
        const reg = registry([BANNED, BUILTIN]);
        await open(reg, markets([OFFICIAL_CLOSED, SHUFANG]));
        q("[data-plugin-group=third-party] [data-plugin-row=\"example.snoop\"]")!.click();
        await flushPromises();

        const detail = q("[data-plugin-detail]")!;
        expect(detail.getAttribute("data-plugin-banned")).toBe("shufang");
        const ban = detail.querySelector("[data-plugin-ban-item=shufang]")!;
        expect(ban.textContent).toContain("书坊插件集");
        expect(ban.textContent).toContain("未经提示读取并上传用户的密钥文件。");
        expect(detail.querySelector("[data-plugin-toggle]")!.hasAttribute("disabled")).toBe(true);
        // 来源是市场：来源一行写市场名而不是索引地址。
        const origin = detail.querySelector("[data-plugin-origin=market]")!;
        expect(origin.textContent).toContain("书坊插件集");
        expect(origin.textContent).not.toContain(SHUFANG_URL);

        detail.querySelector<HTMLElement>("[data-plugin-banned-uninstall]")!.click();
        await flushPromises();
        q("[data-plugin-uninstall-confirm]")!.click();
        await flushPromises();
        expect(reg.calls).toContain("uninstall example.snoop");
    });

    it("官方市场的封禁写“官方市场”；市场已被移除时退回 key", async () => {
        const official = fromMarket("example.snoop", "1.2.0", {banned: [{market: "official", reason: "夹带挖矿程序。"}]});
        await open(registry([official, BUILTIN]), markets([status("official", {pluginCount: 1})]));
        q("[data-plugin-group=third-party] [data-plugin-row=\"example.snoop\"]")!.click();
        await flushPromises();
        expect(q("[data-plugin-ban-item=official]")!.textContent).toContain("官方市场");
        mounted.pop()!.unmount();
        document.body.innerHTML = "";

        // 来源市场不在市场表里了（移除后）：封禁行写原样的 key。
        await open(registry([BANNED, BUILTIN]), markets([OFFICIAL_CLOSED]));
        q("[data-plugin-group=third-party] [data-plugin-row=\"example.snoop\"]")!.click();
        await flushPromises();
        expect(q("[data-plugin-ban-item=shufang]")!.textContent).toContain("shufang");
    });

    it("重启后没加载的封禁：notLoaded 带着封禁，详情照样写市场与原因", async () => {
        const notLoaded = fromMarket("example.stale", "0.4.0", {notLoaded: {code: "banned", detail: "", bans: [{market: "shufang", reason: "夹带挖矿程序。"}]}});
        await open(registry([notLoaded, BUILTIN]), markets([OFFICIAL_CLOSED, SHUFANG]));
        q("[data-plugin-group=third-party] [data-plugin-row=\"example.stale\"]")!.click();
        await flushPromises();

        expect(q("[data-plugin-detail]")!.getAttribute("data-plugin-banned")).toBe("shufang");
        expect(q("[data-plugin-ban-item=shufang]")!.textContent).toContain("夹带挖矿程序。");
    });
});

describe("英文界面", () => {
    it("市场页的文字、复数与名字都走英文目录", async () => {
        await open(registry([BUILTIN]), markets([OFFICIAL_CLOSED, SHUFANG, MIRROR_STALE]), "en-US");
        await openMarket();

        expect(clean(q("[data-plugin-market-summary]")!.textContent)).toBe("2 marketplaces available · 8 plugins");
        expect(rowState("official")).toBe("Not open yet");
        expect(rowState("mirror")).toMatch(/^Refresh failed · using copy from /u);
        expect(clean(marketRow("official").querySelector(".market-source-row__name")?.textContent)).toBe("Official marketplace");
        expect(clean(result("example.reader", "shufang").querySelector("[data-plugin-market-updatable]")!.textContent)).toBe("Update to 1.2.0");
    });
});

describe("页面卸载", () => {
    it("在途的市场请求随卸载中止", async () => {
        const fake = markets([OFFICIAL_CLOSED, SHUFANG]);
        fake.hangNext("search");
        const wrapper = await open(registry([BUILTIN]), fake);
        expect(fake.signals.length).toBeGreaterThan(0);
        expect(fake.signals.every((signal) => signal.aborted)).toBe(false);

        wrapper.unmount();
        mounted.splice(mounted.indexOf(wrapper), 1);

        expect(fake.signals.every((signal) => signal.aborted)).toBe(true);
    });
});
