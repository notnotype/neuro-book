/**
 * 插件页里的市场（同名 .md、docs/specs/runtime/plugin-marketplace.md 输出 14 到 16）：“市场”入口与封禁状态、市场源（四种状态、
 * 刷新、添加、移除、停用或启用官方市场）、浏览搜索、从市场安装、详情里的封禁。两个远程合同的客户端都是按合同类型写的内存替身：
 * 页面的行为只取决于合同的输入输出，服务端的实现由 `src/plugin-platform/backend` 的测试覆盖。
 */

import {flushPromises, mount} from "@vue/test-utils";
import type {VueWrapper} from "@vue/test-utils";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {nextTick} from "vue";

import type {MarketSearchItem, MarketStatusWire} from "nbook/plugin-platform/shared/market-types";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import type {InstallPreview, PluginListEntry, PluginMarkets, PluginsRegistry} from "../../shared/contracts";
import {marketWarningRef} from "../../shared/market-warning";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import {createPluginsSettings} from "../lab/plugins-settings";
import type {PluginsSettingsHost} from "../lab/plugins-settings";
import {pluginsCatalogs} from "../text";
import PluginsPage from "./PluginsPage.vue";

const CATALOGS = {"nbook.plugins": pluginsCatalogs, "nbook.settings": settingsCatalogs};
const mounted: VueWrapper[] = [];
let preferences: PluginsSettingsHost;

beforeEach(() => {
    preferences = createPluginsSettings();
});

afterEach(() => {
    // 先卸载：打开着的对话框在全应用一份的模态列表里，只清 DOM 会留到下一条用例。
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    preferences.dispose();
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

type Settled<Client extends object, Method extends keyof Client> = Client[Method] extends (...args: never[]) => Promise<infer Result> ? Result : never;

/**
 * 假客户端共用的脚本：让某个方法的下一次调用交回指定结果（`answerNext`）、挂到调用方中止（`hangNext`）或挂到测试放行（`deferNext`）。
 * 指定的结果按该方法的合同返回类型写，写错编译不过。
 */
function script<Client extends object>() {
    const answers: Array<{method: string; outcome: unknown}> = [];
    const hangs = new Set<string>();
    const defers = new Map<string, Array<Promise<void>>>();
    const signals: AbortSignal[] = [];
    return {
        signals,
        answerNext: <Method extends keyof Client & string>(method: Method, outcome: Settled<Client, Method>): void => void answers.push({method, outcome}),
        hangNext: (method: keyof Client & string): void => void hangs.add(method),
        /** 下一次调用挂起，直到交回的函数被调用（放行后照常处理，用调用时的输入）。 */
        deferNext: (method: keyof Client & string): (() => void) => {
            let release = (): void => undefined;
            const gate = new Promise<void>((resolve) => {
                release = resolve;
            });
            defers.set(method, [...(defers.get(method) ?? []), gate]);
            return release;
        },
        /** 进入一次调用：`aborted` 是挂起后被中止，`scripted` 是指定的结果，`default` 走假客户端自己的实现。 */
        async enter<Method extends keyof Client & string>(method: Method, options?: {signal?: AbortSignal}): Promise<{kind: "aborted"} | {kind: "scripted"; outcome: Settled<Client, Method>} | {kind: "default"}> {
            if (options?.signal !== undefined) signals.push(options.signal);
            if (hangs.delete(method)) {
                await new Promise<void>((resolve) => options?.signal?.addEventListener("abort", () => resolve(), {once: true}));
                return {kind: "aborted"};
            }
            const gate = defers.get(method)?.shift();
            if (gate !== undefined) {
                await Promise.race([gate, new Promise<void>((resolve) => options?.signal?.addEventListener("abort", () => resolve(), {once: true}))]);
                if (options?.signal?.aborted === true) return {kind: "aborted"};
            }
            const at = answers.findIndex((answer) => answer.method === method);
            // 取出的是 `answerNext` 按同一方法的返回类型收进来的值。
            return at >= 0 ? {kind: "scripted", outcome: answers.splice(at, 1)[0]!.outcome as Settled<Client, Method>} : {kind: "default"};
        },
    };
}

interface FakeMarkets {
    readonly client: PluginMarkets;
    readonly calls: string[];
    /** 每次调用收到的信号（卸载后都已中止）。 */
    readonly signals: AbortSignal[];
    answerNext: ReturnType<typeof script<PluginMarkets>>["answerNext"];
    hangNext(method: keyof PluginMarkets & string): void;
    deferNext(method: keyof PluginMarkets & string): () => void;
    setSources(next: MarketStatusWire[]): void;
}

const ABORTED = {ok: false as const, code: "markets-file-failed" as const, detail: {detail: "aborted"}};

function markets(initial: MarketStatusWire[], items: MarketSearchItem[] = ITEMS): FakeMarkets {
    let sources = [...initial];
    const calls: string[] = [];
    const scripted = script<PluginMarkets>();
    const available = (source: MarketStatusWire): boolean => source.enabled && (source.state === "fresh" || source.state === "stale");
    const matches = (one: MarketSearchItem, query: string): boolean => `${one.id} ${one.displayName ?? ""}`.toLowerCase().includes(query.trim().toLowerCase());
    const client: PluginMarkets = {
        list: async (_input, options) => {
            calls.push("list");
            const entered = await scripted.enter("list", options);
            if (entered.kind === "aborted") return ABORTED;
            return entered.kind === "scripted" ? entered.outcome : {ok: true, value: {markets: sources, warning: marketWarningRef()}};
        },
        add: async ({source, publicKey}, options) => {
            calls.push(publicKey === undefined ? `add ${source}` : `add ${source} key=${publicKey}`);
            const entered = await scripted.enter("add", options);
            if (entered.kind === "aborted") return ABORTED;
            if (entered.kind === "scripted") return entered.outcome;
            const added = status("new-market", {url: source, displayName: "新市场", pluginCount: 0});
            sources = [...sources, added];
            return {ok: true, value: {market: added}};
        },
        remove: async ({key}, options) => {
            calls.push(`remove ${key}`);
            const entered = await scripted.enter("remove", options);
            if (entered.kind === "aborted") return ABORTED;
            if (entered.kind === "scripted") return entered.outcome;
            sources = sources.filter((source) => source.key !== key);
            return {ok: true, value: {}};
        },
        setOfficialEnabled: async ({enabled}, options) => {
            calls.push(`setOfficialEnabled ${String(enabled)}`);
            const entered = await scripted.enter("setOfficialEnabled", options);
            if (entered.kind === "aborted") return ABORTED;
            if (entered.kind === "scripted") return entered.outcome;
            sources = sources.map((source) => (source.official ? {...source, enabled} : source));
            return {ok: true, value: {}};
        },
        refresh: async ({key}, options) => {
            calls.push(`refresh ${key ?? "*"}`);
            const entered = await scripted.enter("refresh", options);
            if (entered.kind === "aborted") return ABORTED;
            if (entered.kind === "scripted") return entered.outcome;
            sources = sources.map((source) => (source.key === key && !source.official ? {...source, state: "fresh" as const, fetchedAt: Date.now(), error: null} : source));
            return {ok: true, value: {results: [{key: key ?? "", ok: true, kind: "updated", pluginCount: 1, problems: [], fetchedAt: Date.now()}]}};
        },
        browse: async ({key, query}, options) => {
            calls.push(`browse ${key} ${query ?? ""}`.trimEnd());
            const entered = await scripted.enter("browse", options);
            if (entered.kind === "aborted") return ABORTED;
            if (entered.kind === "scripted") return entered.outcome;
            const found = items.filter((one) => one.market.key === key && matches(one, query ?? ""));
            return {ok: true, value: {items: found, total: found.length}};
        },
        search: async ({query, limit}, options) => {
            calls.push(`search ${query}`.trimEnd());
            const entered = await scripted.enter("search", options);
            if (entered.kind === "aborted") return ABORTED;
            if (entered.kind === "scripted") return entered.outcome;
            const keys = new Set(sources.filter(available).map((source) => source.key));
            const found = items.filter((one) => keys.has(one.market.key) && matches(one, query));
            return {ok: true, value: {items: found.slice(0, limit), total: found.length}};
        },
    };
    return {
        client,
        calls,
        signals: scripted.signals,
        answerNext: scripted.answerNext,
        hangNext: scripted.hangNext,
        deferNext: scripted.deferNext,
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
    /** `stage` 每次调用收到的信号。 */
    readonly stageSignals: AbortSignal[];
    answerNext: ReturnType<typeof script<PluginsRegistry>>["answerNext"];
    deferNext(method: keyof PluginsRegistry & string): () => void;
    hangNext(method: keyof PluginsRegistry & string): void;
    setPlugins(next: PluginListEntry[]): void;
    /** 让下一次 `list` 失败（之后恢复正常）。 */
    failNextList(): void;
}

const NOT_USED = async (): Promise<never> => {
    throw new Error("这条用例不该调到这个方法");
};

function registry(initial: PluginListEntry[], preview: InstallPreview = MARKET_PREVIEW): FakeRegistry {
    let plugins = [...initial];
    let listFails = false;
    const calls: string[] = [];
    const scripted = script<PluginsRegistry>();
    const stageSignals: AbortSignal[] = [];
    const ABORT = {ok: false as const, code: "source-invalid" as const, detail: {detail: "aborted"}};
    const client: PluginsRegistry = {
        list: async () => {
            calls.push("list");
            if (listFails) {
                listFails = false;
                return {ok: false, code: "registry-failed", detail: {detail: "读不出登记表"}};
            }
            return {ok: true, value: {checkedAt: null, safeMode: false, restart: {available: true}, plugins}};
        },
        stage: async ({source}, options) => {
            calls.push(`stage ${source}`);
            if (options?.signal !== undefined) stageSignals.push(options.signal);
            const entered = await scripted.enter("stage", options);
            if (entered.kind === "aborted") return ABORT;
            if (entered.kind === "scripted") return entered.outcome;
            return {ok: true, value: {path: `/staged/${source}`, origin: preview.origin}};
        },
        inspect: async ({path}) => {
            calls.push(`inspect ${String(path)}`);
            return {ok: true, value: preview};
        },
        install: async ({path}) => {
            calls.push(`install ${String(path)}`);
            const created = third(preview.id, preview.version, {pending: [{kind: "install"}]});
            plugins = [...plugins, created];
            return {ok: true, value: {plugin: created}};
        },
        uninstall: async ({id}) => {
            calls.push(`uninstall ${id}`);
            const next: PluginListEntry = {...plugins.find((plugin) => plugin.id === id)!, state: "uninstalling", pending: [{kind: "uninstall"}]};
            plugins = plugins.map((plugin) => (plugin.id === id ? next : plugin));
            return {ok: true, value: {plugin: next}};
        },
        enable: NOT_USED,
        disable: NOT_USED,
        checkUpdates: NOT_USED,
        stageUpdate: NOT_USED,
        setPinned: NOT_USED,
        restart: NOT_USED,
    };
    return {
        client,
        calls,
        stageSignals,
        answerNext: scripted.answerNext,
        deferNext: scripted.deferNext,
        hangNext: scripted.hangNext,
        setPlugins: (next) => void (plugins = [...next]),
        failNextList: () => void (listFails = true),
    };
}

async function open(fakeRegistry: FakeRegistry, fakeMarkets: FakeMarkets, locale: "zh-CN" | "en-US" = "zh-CN"): Promise<VueWrapper> {
    const port = testTextPort(locale, CATALOGS);
    const wrapper = mount(PluginsPage, {props: {registry: fakeRegistry.client, markets: fakeMarkets.client, settings: preferences.settings, context: preferences.context, locale, windowPlugins: null, folderUpload: null}, attachTo: document.body, global: {provide: provideText(port)}});
    mounted.push(wrapper);
    await flushPromises();
    return wrapper;
}

const q = <T extends HTMLElement = HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
const qa = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const clean = (value: string | null | undefined): string => (value ?? "").replace(/\s+/gu, " ").trim();

/** 带图标或清除钮的输入框把 data-* 挂在外层容器上，不带时挂在 input 上：两种都认。 */
const inputIn = (selector: string): HTMLInputElement => {
    const element = q(selector)!;
    return element instanceof HTMLInputElement ? element : element.querySelector("input")!;
};

async function openMarket(): Promise<void> {
    q("[data-plugins-market-entry]")!.click();
    await flushPromises();
}

const marketRow = (key: string): HTMLElement => q(`[data-plugin-market-row="${key}"]`)!;
const result = (id: string, market: string): HTMLElement => q(`[data-plugin-market-result="${id}"][data-plugin-market-result-market="${market}"]`)!;
const rowState = (key: string): string => clean(marketRow(key).querySelector("[data-plugin-market-state-text]")?.textContent);
const rowButton = (key: string, attribute: string): HTMLElement => marketRow(key).querySelector<HTMLElement>(`[${attribute}]`)!;

/** 市场源一节默认收起：点摘要行展开（已展开的不动）。 */
async function expandSources(): Promise<void> {
    const toggle = q("[data-plugin-market-sources-toggle]")!;
    if (toggle.getAttribute("aria-expanded") !== "true") toggle.click();
    await flushPromises();
}

const keyDown = (target: Element, name: string): void => {
    target.dispatchEvent(new KeyboardEvent("keydown", {key: name, bubbles: true, cancelable: true}));
};

/** 像用户那样打开某一行的“更多”菜单（焦点在按钮上按↓），菜单画在 body 下；返回带这个属性的菜单项文字。 */
async function moreItem(key: string, attribute: "data-plugin-market-toggle" | "data-plugin-market-remove"): Promise<HTMLElement> {
    const button = rowButton(key, "data-plugin-market-more");
    button.focus();
    keyDown(button, "ArrowDown");
    for (let index = 0; index < 8; index += 1) await nextTick();
    return q(`[${attribute}]`)!;
}

/** 菜单项是否停用：菜单项根上没有 `aria-disabled` 或 `data-disabled` 就是可点。 */
const itemDisabled = (label: HTMLElement): boolean => {
    const item = label.closest("[role=menuitem]")!;
    return item.hasAttribute("data-disabled") || item.getAttribute("aria-disabled") === "true";
};

async function chooseMore(key: string, attribute: "data-plugin-market-toggle" | "data-plugin-market-remove"): Promise<void> {
    (await moreItem(key, attribute)).closest<HTMLElement>("[role=menuitem]")!.click();
    await flushPromises();
}
/** 停用的按钮上悬停说明写在外面包着它的元素上（停用的按钮自己收不到悬停）。 */
const reasonOf = (button: HTMLElement): string => button.closest("[title]")?.getAttribute("title") ?? "";

async function typeInto(input: HTMLInputElement, value: string): Promise<void> {
    input.value = value;
    input.dispatchEvent(new Event("input", {bubbles: true}));
    await flushPromises();
}

async function submitAddForm(): Promise<void> {
    q("[data-plugin-market-add-confirm]")!.click();
    await flushPromises();
}

/** 对话框关闭有收起动画：等它的根离开 DOM。 */
async function gone(selector: string): Promise<void> {
    await vi.waitFor(() => expect(q(selector)).toBeNull());
}

describe("市场页：入口、市场源与刷新", () => {
    it("“装着的插件”旁边是“市场”，点开换成市场、返回再换回来；打开时不刷新", async () => {
        const fake = markets([OFFICIAL_CLOSED, SHUFANG]);
        await open(registry([third("example.hello", "1.0.0"), BUILTIN]), fake);
        expect(q("[data-plugin-market-page]")).toBeNull();

        await openMarket();

        expect(q("[data-plugin-market-page]")).not.toBeNull();
        expect(q("[data-plugin-row]")).toBeNull();
        q("[data-plugins-market-back]")!.click();
        await flushPromises();
        expect(q("[data-plugin-market-page]")).toBeNull();
        expect(q("[data-plugin-row]")).not.toBeNull();
        expect(fake.calls.filter((call) => call.startsWith("refresh"))).toEqual([]);
    });

    it("市场源平时只剩一行摘要：每个源一枚状态点、市场数，旧副本与刷新失败的个数为 0 时不写；点摘要展开各行", async () => {
        await open(registry([BUILTIN]), markets([status("official", {pluginCount: 1}), SHUFANG]));
        await openMarket();
        const toggle = q("[data-plugin-market-sources-toggle]")!;
        expect(toggle.getAttribute("aria-expanded")).toBe("false");
        expect(clean(q("[data-plugin-market-sources-summary]")!.textContent)).toBe("2 个市场");
        expect(qa("[data-plugin-market-summary-dot]").map((dot) => dot.getAttribute("data-plugin-market-summary-dot"))).toEqual(["fresh", "fresh"]);
        expect(q("[data-plugin-market-row]")).toBeNull();
        expect(q("[data-plugin-market-add]")).toBeNull();

        toggle.click();
        await flushPromises();
        expect(toggle.getAttribute("aria-expanded")).toBe("true");
        expect(qa("[data-plugin-market-row]")).toHaveLength(2);
        expect(q("[data-plugin-market-add]")).not.toBeNull();
        toggle.click();
        await flushPromises();
        expect(toggle.getAttribute("aria-expanded")).toBe("false");
        await vi.waitFor(() => expect(q("[data-plugin-market-row]")).toBeNull());
    });

    it("摘要写旧副本与刷新失败的个数，状态点按各源的状态；停用与尚未开放的是空心点", async () => {
        await open(registry([BUILTIN]), markets([OFFICIAL_CLOSED, SHUFANG, MIRROR_STALE, BROKEN_FAILED]));
        await openMarket();
        expect(clean(q("[data-plugin-market-sources-summary]")!.textContent)).toBe("4 个市场 · 1 个旧副本 · 1 个刷新失败");
        expect(qa("[data-plugin-market-summary-dot]").map((dot) => dot.getAttribute("data-plugin-market-summary-dot"))).toEqual(["unavailable", "fresh", "stale", "failed"]);
        await expandSources();
        expect(marketRow("official").querySelector("[data-plugin-market-dot]")!.getAttribute("data-plugin-market-dot")).toBe("unavailable");
        expect(marketRow("broken").querySelector("[data-plugin-market-dot]")!.getAttribute("data-plugin-market-dot")).toBe("failed");
    });

    it("读列表的过程中可用数也是 0，但不能因此展开：读完有可用市场时保持收起", async () => {
        const fake = markets([OFFICIAL_CLOSED, SHUFANG]);
        const release = fake.deferNext("list");
        await open(registry([BUILTIN]), fake);
        await openMarket();

        release();
        await flushPromises();
        expect(q("[data-plugin-market-sources-toggle]")!.getAttribute("aria-expanded")).toBe("false");
        expect(q("[data-plugin-market-row]")).toBeNull();
    });

    it("没有可用市场时读完列表就自动展开；读的过程中不展开；展开之后可用数变成 1 也不自动收起", async () => {
        const fake = markets([OFFICIAL_CLOSED]);
        const release = fake.deferNext("list");
        await open(registry([BUILTIN]), fake);
        await openMarket();
        // 还在读：此时可用数也是 0，但不能展开。
        expect(q("[data-plugin-market-sources-toggle]")).toBeNull();

        release();
        await flushPromises();
        expect(q("[data-plugin-market-sources-toggle]")!.getAttribute("aria-expanded")).toBe("true");
        expect(q("[data-plugin-market-row]")).not.toBeNull();

        // 去添加一个第三方市场：可用数从 0 变 1，正在看的行不消失。
        q("[data-plugin-market-add]")!.click();
        await flushPromises();
        await typeInto(inputIn("[data-plugin-market-add-input]"), "https://new.example.org/index.json");
        await submitAddForm();
        await gone("[data-plugin-market-add-dialog]");
        expect(clean(q("[data-plugin-market-summary]")!.textContent)).toContain("1 个可用市场");
        expect(q("[data-plugin-market-sources-toggle]")!.getAttribute("aria-expanded")).toBe("true");
        expect(q("[data-plugin-market-row=\"official\"]")).not.toBeNull();
    });

    it("四种市场源状态各写各的文字，状态也在行上；失败原因写在这一行上，服务端详情只在悬停提示里", async () => {
        await open(registry([BUILTIN]), markets([OFFICIAL_CLOSED, SHUFANG, MIRROR_STALE, BROKEN_FAILED]));
        await openMarket();
        await expandSources();

        expect(rowState("official")).toBe("尚未开放");
        expect(marketRow("official").getAttribute("data-plugin-market-state")).toBe("unavailable");
        expect(rowState("shufang")).toMatch(/^更新于 /u);
        expect(marketRow("shufang").getAttribute("data-plugin-market-state")).toBe("fresh");
        // 旧副本：失败码的固定文字加“用的是 时刻 的副本”。
        expect(rowState("mirror")).toMatch(/^刷新失败：.+，用的是 .+ 的副本$/u);
        expect(marketRow("mirror").getAttribute("data-plugin-market-state")).toBe("stale");
        expect(rowState("broken")).toMatch(/^刷新失败：.+/u);
        expect(rowState("broken")).not.toContain("不是合法 JSON");
        expect(marketRow("broken").getAttribute("data-plugin-market-state")).toBe("failed");
        // 服务端的诊断原文只在悬停提示里，不进可见文字。
        expect(rowState("mirror")).not.toContain("mirror.example.org");
        expect(marketRow("mirror").querySelector("[data-plugin-market-state-text]")!.closest("[title]")!.getAttribute("title")).toContain("连不上 mirror.example.org");
        expect(marketRow("broken").querySelector("[data-plugin-market-state-text]")!.closest("[title]")!.getAttribute("title")).toContain("索引不是合法 JSON");
        // 官方尚未开放：刷新没有意义，按钮停用并说明原因。
        expect(rowButton("official", "data-plugin-market-refresh").hasAttribute("disabled")).toBe(true);
        // 官方市场的菜单只有停用或启用，第三方的只有移除。
        expect(await moreItem("official", "data-plugin-market-toggle")).not.toBeNull();
        expect(q("[data-plugin-market-remove]")).toBeNull();
        keyDown(document.activeElement ?? document.body, "Escape");
        await flushPromises();
        expect(await moreItem("shufang", "data-plugin-market-remove")).not.toBeNull();
        expect(q("[data-plugin-market-toggle]")).toBeNull();
    });

    it("市场的名字：官方写“官方市场”，第三方写索引里的名字，没有名字写 key，搜索结果上是同一个写法", async () => {
        await open(registry([BUILTIN]), markets([status("official", {pluginCount: 1}), SHUFANG, NAMELESS]));
        await openMarket();
        await expandSources();

        const names = qa("[data-plugin-market-name]").map((element) => clean(element.textContent));
        expect(names).toEqual(["官方市场", "书坊插件集", "plain"]);
        expect(clean(result("example.official-one", "official").querySelector("[data-plugin-market-result-from]")?.textContent)).toBe("官方市场");
        expect(clean(result("example.hello", "shufang").querySelector("[data-plugin-market-result-from]")?.textContent)).toBe("书坊插件集");
    });

    it("市场源行写地址与插件数：第三方写索引地址与“N 个插件”，官方尚未开放写“—”（没有数）", async () => {
        await open(registry([BUILTIN]), markets([OFFICIAL_CLOSED, SHUFANG]));
        await openMarket();
        await expandSources();

        const rowText = (key: string): string => clean(marketRow(key).textContent);
        expect(rowText("shufang")).toContain(SHUFANG_URL);
        expect(rowText("shufang")).toContain("5 个插件");
        expect(rowText("official")).toContain(OFFICIAL_CLOSED.url);
        expect(rowText("official")).toContain("—");
        expect(rowText("official")).not.toContain("个插件");
    });

    it("搜索结果行写发布者与贡献摘要；只有不兼容版本的写版本要求，不写贡献摘要", async () => {
        const forked = item("example.forked", "shufang", {latest: null, contributes: null, newestIncompatible: {version: "0.1.0", engines: ">=0.1.0", missing: ["workbench.theme-stages", "workbench.themes/glass"]}});
        await open(registry([BUILTIN]), markets([OFFICIAL_CLOSED, SHUFANG], [...ITEMS, forked]));
        await openMarket();

        const rowText = (id: string): string => clean(result(id, "shufang").textContent);
        expect(rowText("example.hello")).toContain("发布者 example · 浏览器代码、1 个视图");
        expect(rowText("example.future")).toContain("发布者 example · 3.0.0 要求 NeuroBook >=2.0.0");
        expect(rowText("example.future")).not.toContain("个视图");
        // 缺宿主特性的写缺什么：版本范围本来是满足的，写“要求 NeuroBook >=0.1.0”会自相矛盾。
        expect(rowText("example.forked")).toContain("发布者 example · 0.1.0 需要 workbench.theme-stages、workbench.themes/glass，当前 NeuroBook 没有");
    });

    it("搜索结果行写 bot 预设的个数：紧接 Profile 之后；没有预设（旧索引没有这个键、显式写 0）的不写；英文单复数各一", async () => {
        const base = {serverCode: true, browserCode: false, agentTools: 2, views: 0, skills: 0, profiles: 1} as const;
        const presets = [
            item("example.persona", "shufang", {contributes: {...base, botPresets: 1}}),
            item("example.personas", "shufang", {contributes: {...base, botPresets: 2}}),
            item("example.plain", "shufang", {contributes: base}),
            item("example.zero", "shufang", {contributes: {...base, botPresets: 0}}),
        ];
        await open(registry([BUILTIN]), markets([OFFICIAL_CLOSED, SHUFANG], presets));
        await openMarket();
        const rowText = (id: string): string => clean(result(id, "shufang").textContent);
        expect(rowText("example.persona")).toContain("发布者 example · 服务端代码、2 个 Agent 工具、1 个 Profile、1 个 bot 预设");
        expect(rowText("example.personas")).toContain("1 个 Profile、2 个 bot 预设");
        expect(rowText("example.plain")).not.toContain("bot 预设");
        expect(rowText("example.zero")).toContain("1 个 Profile");
        expect(rowText("example.zero")).not.toContain("bot 预设");
    });

    it("刷新一个市场：带 key 调用，进行中按钮在转，完成后写“刚刚更新”并重读列表", async () => {
        const fake = markets([OFFICIAL_CLOSED, MIRROR_STALE]);
        const reg = registry([BUILTIN]);
        await open(reg, fake);
        await openMarket();
        await expandSources();
        const listsBefore = reg.calls.filter((call) => call === "list").length;

        rowButton("mirror", "data-plugin-market-refresh").click();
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
        await expandSources();
        fake.answerNext("refresh", {ok: true, value: {results: [{key: "mirror", ok: false, code: "market-unreachable", detail: "连不上 mirror.example.org"}]}});

        rowButton("mirror", "data-plugin-market-refresh").click();
        await flushPromises();

        expect(marketRow("mirror").getAttribute("data-plugin-market-state")).toBe("stale");
        expect(rowState("mirror")).toMatch(/^刷新失败：/u);
        expect(q("[data-plugin-problem]")).toBeNull();
        expect(q("[data-plugin-market-notice]")).toBeNull();
    });

    it("刷新的方法本身失败：写在市场页自己的固定位置，不走页面顶部的失败说明、也不滚动页面", async () => {
        const scrolled = vi.fn();
        HTMLElement.prototype.scrollIntoView = scrolled;
        const fake = markets([OFFICIAL_CLOSED, SHUFANG]);
        await open(registry([BUILTIN]), fake);
        await openMarket();
        await expandSources();
        fake.answerNext("refresh", {ok: false, code: "markets-file-failed", detail: {detail: "EACCES"}});

        rowButton("shufang", "data-plugin-market-refresh").click();
        await flushPromises();

        const notice = q("[data-plugin-market-notice]")!;
        expect(notice.textContent).toContain("市场的数据文件读不懂或写不进");
        // 说明在标题行里（标题行是固定高度，出现与消失不推动下面的内容），不在页面顶部的失败说明区。
        expect(notice.parentElement!.tagName).toBe("HEADER");
        expect(q("[data-plugin-problem]")).toBeNull();
        expect(scrolled).not.toHaveBeenCalled();

        // 下一次操作开始就清掉上一条。
        rowButton("shufang", "data-plugin-market-refresh").click();
        await flushPromises();
        expect(q("[data-plugin-market-notice]")).toBeNull();
    });

    it("官方市场可停用与启用，停用后搜不到它的插件", async () => {
        const fake = markets([status("official", {pluginCount: 1}), SHUFANG]);
        await open(registry([BUILTIN]), fake);
        await openMarket();
        await expandSources();
        expect(result("example.official-one", "official")).not.toBeNull();
        expect(clean((await moreItem("official", "data-plugin-market-toggle")).textContent)).toBe("停用");

        await chooseMore("official", "data-plugin-market-toggle");

        expect(fake.calls).toContain("setOfficialEnabled false");
        expect(rowState("official")).toBe("已停用");
        expect(clean((await moreItem("official", "data-plugin-market-toggle")).textContent)).toBe("启用");
        expect(q('[data-plugin-market-result="example.official-one"]')).toBeNull();

        await chooseMore("official", "data-plugin-market-toggle");

        expect(fake.calls).toContain("setOfficialEnabled true");
        expect(clean((await moreItem("official", "data-plugin-market-toggle")).textContent)).toBe("停用");
        expect(result("example.official-one", "official")).not.toBeNull();
    });

    it("刷新进行中：停用启用、添加、移除、安装与别的刷新都停用并写明原因，结束后恢复", async () => {
        const fake = markets([status("official", {pluginCount: 1}), SHUFANG]);
        await open(registry([BUILTIN]), fake);
        await openMarket();
        await expandSources();
        const release = fake.deferNext("refresh");

        rowButton("shufang", "data-plugin-market-refresh").click();
        await flushPromises();

        const guarded = [
            rowButton("official", "data-plugin-market-refresh"),
            q("[data-plugin-market-add]")!,
            result("example.hello", "shufang").querySelector<HTMLElement>("[data-plugin-market-install]")!,
        ];
        for (const button of guarded) {
            expect(button.hasAttribute("disabled")).toBe(true);
            expect(reasonOf(button)).toContain("正在刷新");
        }
        // “更多”菜单里的写操作也停用，悬停说明写原因。
        for (const [key, attribute] of [["official", "data-plugin-market-toggle"], ["shufang", "data-plugin-market-remove"]] as const) {
            const label = await moreItem(key, attribute);
            expect(itemDisabled(label)).toBe(true);
            expect(reasonOf(label)).toContain("正在刷新");
            // 点不动的菜单项不会发出请求：被挡的写操作没有静默丢掉的路径。
            label.closest<HTMLElement>("[role=menuitem]")!.click();
            await flushPromises();
            keyDown(document.activeElement ?? document.body, "Escape");
            await flushPromises();
        }
        expect(fake.calls.filter((call) => call.startsWith("setOfficialEnabled"))).toEqual([]);
        expect(q("[data-plugin-market-remove-dialog]")).toBeNull();

        release();
        await flushPromises();

        for (const button of [q("[data-plugin-market-add]")!, rowButton("official", "data-plugin-market-refresh")]) {
            expect(button.hasAttribute("disabled")).toBe(false);
        }
        expect(reasonOf(q("[data-plugin-market-add]")!)).toBe("");
        expect(itemDisabled(await moreItem("shufang", "data-plugin-market-remove"))).toBe(false);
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
        const input = inputIn("[data-plugin-market-add-input]");
        const confirm = q("[data-plugin-market-add-confirm]")!;
        expect(confirm.hasAttribute("disabled")).toBe(true);

        fake.answerNext("add", {ok: false, code: "market-unreachable", detail: {detail: "连不上 bad.example.org"}});
        await typeInto(input, "https://bad.example.org/index.json");
        await submitAddForm();

        expect(q("[data-plugin-market-add-error]")!.textContent).toContain("取不到市场的索引");
        expect(q("[data-plugin-market-add-dialog]")).not.toBeNull();
        expect(q("[data-plugin-market-row=\"new-market\"]")).toBeNull();

        await typeInto(input, "https://good.example.org/index.json");
        // 改动输入就清掉上一条失败。
        expect(q("[data-plugin-market-add-error]")).toBeNull();
        await submitAddForm();

        await gone("[data-plugin-market-add-dialog]");
        expect(fake.calls).toContain("add https://good.example.org/index.json");
        expect(rowState("new-market")).toBe("刚刚更新");
        expect(clean(marketRow("new-market").querySelector("[data-plugin-market-name]")?.textContent)).toBe("新市场");
    });

    it("公钥一栏可选：填了随地址一起交出，写错时框里写原因；下次打开是空的（plugin-marketplace 输出 21）", async () => {
        const fake = markets([OFFICIAL_CLOSED]);
        await open(registry([BUILTIN]), fake);
        await openMarket();
        q("[data-plugin-market-add]")!.click();
        await flushPromises();

        fake.answerNext("add", {ok: false, code: "public-key-invalid", detail: {detail: "公钥要写成 ed25519:<base64>"}});
        await typeInto(inputIn("[data-plugin-market-add-input]"), "https://signed.example.org/index.json");
        await typeInto(inputIn("[data-plugin-market-add-key]"), "  ed25519:abc  ");
        await submitAddForm();
        expect(fake.calls).toContain("add https://signed.example.org/index.json key=ed25519:abc");
        expect(q("[data-plugin-market-add-error]")!.textContent).toContain("公钥写法不对");
        // 出错的是公钥：焦点与出错标记在公钥一栏，地址栏不标。
        expect(document.activeElement).toBe(inputIn("[data-plugin-market-add-key]"));
        expect(inputIn("[data-plugin-market-add-key]").getAttribute("aria-invalid")).toBe("true");
        expect(inputIn("[data-plugin-market-add-input]").getAttribute("aria-invalid")).toBeNull();

        await typeInto(inputIn("[data-plugin-market-add-key]"), "ed25519:def");
        expect(q("[data-plugin-market-add-error]")).toBeNull();
        fake.answerNext("add", {ok: false, code: "index-signature-invalid", detail: {detail: "对不上"}});
        await submitAddForm();
        expect(q("[data-plugin-market-add-error]")!.textContent).toContain("签名与这个公钥对不上");
        expect(document.activeElement).toBe(inputIn("[data-plugin-market-add-key]"));
        await typeInto(inputIn("[data-plugin-market-add-key]"), "ed25519:ghi");
        await submitAddForm();
        await gone("[data-plugin-market-add-dialog]");

        q("[data-plugin-market-add]")!.click();
        await flushPromises();
        expect(inputIn("[data-plugin-market-add-key]").value).toBe("");
    });

    it("添加失败时框的外形不变：原因出现在预留的槽位里，槽位在失败前就在、前后是同一个元素", async () => {
        const fake = markets([OFFICIAL_CLOSED]);
        await open(registry([BUILTIN]), fake);
        await openMarket();
        q("[data-plugin-market-add]")!.click();
        await flushPromises();
        const form = q("[data-plugin-market-add-form]")!;
        const slot = q("[data-plugin-market-add-slot]")!;
        const childrenBefore = form.children.length;
        expect(slot.textContent).toBe("");

        fake.answerNext("add", {ok: false, code: "market-unreachable", detail: {detail: "连不上 bad.example.org"}});
        await typeInto(inputIn("[data-plugin-market-add-input]"), "https://bad.example.org/index.json");
        await submitAddForm();

        expect(q("[data-plugin-market-add-slot]")).toBe(slot);
        expect(slot.querySelector("[data-plugin-market-add-error]")!.textContent).toContain("取不到市场的索引");
        // 表单里没有多出一个元素：失败只是往槽位里写字。
        expect(form.children.length).toBe(childrenBefore);
    });

    it("添加进行中：确认按钮保持进行中，框不能被取消，提示正在获取", async () => {
        const fake = markets([OFFICIAL_CLOSED]);
        await open(registry([BUILTIN]), fake);
        await openMarket();
        q("[data-plugin-market-add]")!.click();
        await flushPromises();
        await typeInto(inputIn("[data-plugin-market-add-input]"), "https://slow.example.org/index.json");
        fake.hangNext("add");

        await submitAddForm();

        expect(q("[data-plugin-market-add-dialog]")!.textContent).toContain("正在获取并校验市场索引");
        expect(q("[data-plugin-market-add-cancel]")!.hasAttribute("disabled")).toBe(true);
        expect(q("[data-plugin-market-add]")!.hasAttribute("disabled")).toBe(true);
    });

    it("移除第三方市场：确认框写明后果，确认后这一行消失", async () => {
        const fake = markets([OFFICIAL_CLOSED, SHUFANG]);
        await open(registry([BUILTIN]), fake);
        await openMarket();
        await expandSources();

        await chooseMore("shufang", "data-plugin-market-remove");
        await flushPromises();

        const dialog = q("[data-plugin-market-remove-dialog]")!;
        expect(dialog).not.toBeNull();
        expect(q("[data-plugin-market-remove-body]")!.textContent).toBe("移除“书坊插件集”？从它装的插件保留，但不再检查更新；这个市场的封禁不再生效。");

        q("[data-plugin-market-remove-dialog] [data-alert-confirm]")!.click();
        await flushPromises();

        await gone("[data-plugin-market-remove-dialog]");
        expect(fake.calls).toContain("remove shufang");
        expect(q("[data-plugin-market-row=\"shufang\"]")).toBeNull();
    });

    it("移除失败：原因写在框里（AlertDialog 的失败段落），框不关，这一行还在", async () => {
        const fake = markets([OFFICIAL_CLOSED, SHUFANG]);
        await open(registry([BUILTIN]), fake);
        await openMarket();
        await expandSources();
        fake.answerNext("remove", {ok: false, code: "markets-file-failed", detail: {detail: "EACCES"}});

        await chooseMore("shufang", "data-plugin-market-remove");
        await flushPromises();
        expect(q("[data-plugin-market-remove-dialog] [data-alert-failure]")).toBeNull();
        q("[data-plugin-market-remove-dialog] [data-alert-confirm]")!.click();
        await flushPromises();

        await vi.waitFor(() => expect(q("[data-plugin-market-remove-dialog] [data-alert-failure]")!.textContent).not.toBe(""));
        expect(q("[data-plugin-market-remove-dialog]")).not.toBeNull();
        expect(marketRow("shufang")).not.toBeNull();
    });
});

describe("市场页：浏览、搜索与从市场安装", () => {
    it("结果的四种状态：可安装、已安装、可更新、不兼容（另有待生效的安装）", async () => {
        await open(registry([BUILTIN]), markets([OFFICIAL_CLOSED, SHUFANG]));
        await openMarket();
        await expandSources();

        const hello = result("example.hello", "shufang");
        expect(hello.querySelector("[data-plugin-market-install]")).not.toBeNull();
        expect(clean(hello.querySelector("[data-plugin-market-result-name]")?.textContent)).toBe("Hello");

        const notes = result("example.notes-lite", "shufang");
        expect(notes.querySelector("[data-plugin-market-installed]")).not.toBeNull();
        expect(notes.querySelector("[data-plugin-market-install]")).toBeNull();

        const reader = result("example.reader", "shufang");
        expect(reader.querySelector("[data-plugin-market-updatable]")!.getAttribute("data-plugin-market-updatable")).toBe("1.2.0");

        const future = result("example.future", "shufang");
        expect(future.querySelector("[data-plugin-market-incompatible]")).not.toBeNull();
        expect(clean(future.querySelector("[data-plugin-market-incompatible]")!.textContent)).toBe("需要新版应用");
        expect(future.querySelector("button")).toBeNull();
        expect(future.textContent).toContain("3.0.0");

        const tts = result("example.tts", "shufang");
        expect(tts.querySelector("[data-plugin-market-pending=install]")).not.toBeNull();
        expect(tts.querySelector("[data-plugin-market-installed]")).not.toBeNull();
        expect(tts.querySelector("[data-plugin-market-install]")).toBeNull();
    });

    it("待生效的卸载与升级只带变化种类，不带“已安装”", async () => {
        const items = [
            item("example.going", "shufang", {installed: {version: "1.0.0", pending: [{kind: "uninstall"}], fromThisMarket: true}}),
            item("example.rising", "shufang", {latest: {version: "1.2.0", engines: ">=0.1.0"}, installed: {version: "1.0.0", pending: [{kind: "upgrade", version: "1.2.0"}], fromThisMarket: true}}),
        ];
        await open(registry([BUILTIN]), markets([OFFICIAL_CLOSED, SHUFANG], items));
        await openMarket();

        const going = result("example.going", "shufang");
        expect(going.querySelector("[data-plugin-market-pending=uninstall]")).not.toBeNull();
        expect(going.querySelector("[data-plugin-market-installed]")).toBeNull();
        const rising = result("example.rising", "shufang");
        expect(rising.querySelector("[data-plugin-market-pending=upgrade]")).not.toBeNull();
        expect(rising.querySelector("[data-plugin-market-installed]")).toBeNull();
    });

    it("第三方市场的结果带“第三方”标记，官方的不带", async () => {
        await open(registry([BUILTIN]), markets([status("official", {pluginCount: 1}), SHUFANG]));
        await openMarket();

        const marked = result("example.hello", "shufang").querySelector("[data-plugin-market-third-party]");
        expect(clean(marked?.textContent)).toBe("第三方");
        expect(result("example.official-one", "official").querySelector("[data-plugin-market-third-party]")).toBeNull();
    });

    it("搜索框：带清除钮，限制 200 个字符；输入后只保留匹配的结果，没有匹配时写出搜索词，清除后回到全部", async () => {
        const fake = markets([OFFICIAL_CLOSED, SHUFANG]);
        await open(registry([BUILTIN]), fake);
        await openMarket();
        const input = inputIn("[data-plugin-market-search]");
        expect(input.maxLength).toBe(200);
        const total = qa("[data-plugin-market-result]").length;
        expect(total).toBe(5);

        await typeInto(input, "read");
        expect(qa("[data-plugin-market-result]").map((element) => element.getAttribute("data-plugin-market-result"))).toEqual(["example.reader"]);
        expect(fake.calls).toContain("search read");

        // 输入框自己的清除钮：点了搜索词清空，结果回到全部。
        const searchBox = q("[data-plugin-market-search]")!;
        const clear = searchBox instanceof HTMLInputElement ? null : searchBox.querySelector<HTMLElement>("button");
        expect(clear).not.toBeNull();
        clear!.click();
        await vi.waitFor(() => expect(qa("[data-plugin-market-result]").length).toBe(total));
        expect(input.value).toBe("");

        await typeInto(input, "zzz");
        await vi.waitFor(() => expect(q("[data-plugin-market-empty=no-match]")).not.toBeNull());
        expect(q("[data-plugin-market-empty=no-match]")!.textContent).toContain("zzz");

        q("[data-plugin-market-empty=no-match] button")!.click();
        await flushPromises();
        await vi.waitFor(() => expect(qa("[data-plugin-market-result]").length).toBe(total));
        expect(input.value).toBe("");
    });

    it("两次搜索乱序返回：只采用后一次发出的", async () => {
        const fake = markets([OFFICIAL_CLOSED, SHUFANG]);
        await open(registry([BUILTIN]), fake);
        await openMarket();
        const input = inputIn("[data-plugin-market-search]");
        const releaseFirst = fake.deferNext("search");
        const releaseSecond = fake.deferNext("search");

        await typeInto(input, "hello");
        await typeInto(input, "read");
        // 后发出的先返回，先发出的后返回。
        releaseSecond();
        await flushPromises();
        expect(qa("[data-plugin-market-result]").map((element) => element.getAttribute("data-plugin-market-result"))).toEqual(["example.reader"]);
        releaseFirst();
        await flushPromises();

        expect(qa("[data-plugin-market-result]").map((element) => element.getAttribute("data-plugin-market-result"))).toEqual(["example.reader"]);
        expect(input.value).toBe("read");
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

        q("[data-plugin-confirm-dialog] [data-alert-confirm]")!.click();
        await flushPromises();
        await gone("[data-plugin-confirm-dialog]");

        expect(reg.calls.some((call) => call.startsWith("install "))).toBe(true);
        expect(q("[data-plugin-market-page]")).not.toBeNull();
        // 有改动等着重启：市场里也能直接重启。
        expect(q("[data-plugins-restart-now]")).not.toBeNull();
    });

    it("换来源的确认框：划掉的原来源是市场时写市场名（认得出的索引地址），不写索引地址；现来源照常写", async () => {
        const preview: InstallPreview = {...MARKET_PREVIEW, installed: "0.9.0", relation: "upgrade", originFrom: {kind: "market", market: SHUFANG_URL, sha256: "c".repeat(64)}, origin: {kind: "github", repo: "example/hello", tag: "v1.0.0", sha256: "d".repeat(64)}, market: undefined};
        await open(registry([BUILTIN], preview), markets([OFFICIAL_CLOSED, SHUFANG]));
        await openMarket();
        result("example.hello", "shufang").querySelector<HTMLElement>("[data-plugin-market-install]")!.click();
        await vi.waitFor(() => expect(q("[data-plugin-confirm-dialog]")).not.toBeNull());

        expect(clean(q("[data-plugin-confirm-origin-was]")!.textContent)).toBe("第三方市场 · 书坊插件集");
        expect(clean(q("[data-plugin-confirm-origin]")!.textContent)).toContain("GitHub example/hello");
        expect(q("[data-plugin-confirm-origin-changed]")!.textContent).toBe("变了");
    });

    it("确认框的发布者以清单为准：市场写的发布者与清单不同时另列一行“市场写的发布者”，相同时没有这一行", async () => {
        const differing = registry([BUILTIN], {...MARKET_PREVIEW, market: {key: "shufang", displayName: "书坊插件集", official: false, marketPublisher: "someone-else"}});
        await open(differing, markets([OFFICIAL_CLOSED, SHUFANG]));
        await openMarket();
        result("example.hello", "shufang").querySelector<HTMLElement>("[data-plugin-market-install]")!.click();
        await vi.waitFor(() => expect(q("[data-plugin-confirm-dialog]")).not.toBeNull());

        expect(clean(q("[data-plugin-confirm-publisher]")!.textContent)).toContain("发布者 example");
        expect(clean(q("[data-plugin-confirm-market-publisher]")?.textContent)).toBe("市场写的发布者：someone-else");
    });

    it("确认框：市场写的发布者与清单一致（预览里没有 marketPublisher）时不写“市场写的发布者”", async () => {
        await open(registry([BUILTIN]), markets([OFFICIAL_CLOSED, SHUFANG]));
        await openMarket();
        result("example.hello", "shufang").querySelector<HTMLElement>("[data-plugin-market-install]")!.click();
        await vi.waitFor(() => expect(q("[data-plugin-confirm-dialog]")).not.toBeNull());

        expect(q("[data-plugin-confirm-market-publisher]")).toBeNull();
    });

    it("取得期间：这一项的按钮变成“取消获取”，别的安装按钮停用；取消后中止请求、没有确认框、按钮恢复", async () => {
        const reg = registry([BUILTIN]);
        await open(reg, markets([OFFICIAL_CLOSED, SHUFANG]));
        await openMarket();
        reg.hangNext("stage");
        const hello = result("example.hello", "shufang");

        hello.querySelector<HTMLElement>("[data-plugin-market-install]")!.click();
        await flushPromises();

        const staging = hello.querySelector<HTMLElement>("[data-plugin-market-staging]")!;
        expect(clean(staging.textContent)).toBe("取消获取");
        expect(staging.hasAttribute("disabled")).toBe(false);
        const other = result("example.reader", "shufang").querySelector<HTMLElement>("[data-plugin-market-updatable]")!;
        expect(other.hasAttribute("disabled")).toBe(true);
        expect(reg.stageSignals[0]!.aborted).toBe(false);

        staging.click();
        await flushPromises();

        expect(reg.stageSignals[0]!.aborted).toBe(true);
        expect(q("[data-plugin-confirm-dialog]")).toBeNull();
        // 取消不是失败：没有失败说明。
        expect(q("[data-plugin-market-notice]")).toBeNull();
        expect(q("[data-plugin-problem]")).toBeNull();
        expect(hello.querySelector("[data-plugin-market-staging]")).toBeNull();
        expect(clean(hello.querySelector("[data-plugin-market-install]")!.textContent)).toBe("安装");
        expect(other.hasAttribute("disabled")).toBe(false);
    });

    it("从市场安装的取得失败：写在市场页的固定位置，不走页面顶部的失败说明、也不滚动页面", async () => {
        const scrolled = vi.fn();
        HTMLElement.prototype.scrollIntoView = scrolled;
        const reg = registry([BUILTIN]);
        await open(reg, markets([OFFICIAL_CLOSED, SHUFANG]));
        await openMarket();
        reg.answerNext("stage", {ok: false, code: "source-invalid", detail: {detail: "不能用"}});

        result("example.hello", "shufang").querySelector<HTMLElement>("[data-plugin-market-install]")!.click();
        await flushPromises();

        expect(q("[data-plugin-market-notice]")!.textContent).not.toBe("");
        expect(q("[data-plugin-problem]")).toBeNull();
        expect(scrolled).not.toHaveBeenCalled();
        expect(q("[data-plugin-confirm-dialog]")).toBeNull();
    });

    it("官方市场来源的确认框写“官方市场”，不带第三方提醒", async () => {
        const reg = registry([BUILTIN], {...MARKET_PREVIEW, id: "example.official-one", market: {key: "official", displayName: null, official: true}});
        await open(reg, markets([status("official", {pluginCount: 1}), SHUFANG]));
        await openMarket();

        result("example.official-one", "official").querySelector<HTMLElement>("[data-plugin-market-install]")!.click();
        await vi.waitFor(() => expect(q("[data-plugin-confirm-dialog]")).not.toBeNull());

        const line = q("[data-plugin-confirm-market=official]")!;
        expect(clean(line.textContent)).toBe("官方市场");
        expect(q("[data-plugin-confirm-market=third-party]")).toBeNull();
    });
});

describe("被封禁的已安装插件", () => {
    const BANNED = fromMarket("example.snoop", "1.2.0", {banned: [{market: "shufang", reason: "未经提示读取并上传用户的密钥文件。"}]});

    const openDetail = async (plugin: PluginListEntry, sources: MarketStatusWire[]): Promise<HTMLElement> => {
        await open(registry([plugin, BUILTIN]), markets(sources));
        q(`[data-plugin-row="${plugin.id}"]`)!.click();
        await flushPromises();
        return q("[data-plugin-detail]")!;
    };

    it("行上标“已封禁”、悬停写是哪个市场，排在待生效的前面", async () => {
        const pending = third("example.hello", "1.0.0", {pending: [{kind: "upgrade", version: "1.1.0"}]});
        await open(registry([pending, BANNED, BUILTIN]), markets([OFFICIAL_CLOSED, SHUFANG]));

        const bannedRow = q("[data-plugin-row=\"example.snoop\"]")!;
        expect(bannedRow.getAttribute("data-plugin-status")).toBe("banned");
        expect(bannedRow.querySelector("[data-plugin-primary-badge=banned]")!.getAttribute("title")).toContain("已被 书坊插件集 封禁");
        expect(qa("[data-plugin-row]").map((entry) => entry.getAttribute("data-plugin-row"))).toEqual(["example.snoop", "example.hello"]);
    });

    it("详情写封禁的市场名与原因（危险色），开关停用，卸载照常", async () => {
        const reg = registry([BANNED, BUILTIN]);
        await open(reg, markets([OFFICIAL_CLOSED, SHUFANG]));
        q("[data-plugin-row=\"example.snoop\"]")!.click();
        await flushPromises();

        const detail = q("[data-plugin-detail]")!;
        expect(detail.getAttribute("data-plugin-banned")).toBe("shufang");
        const ban = detail.querySelector("[data-plugin-ban-item=shufang]")!;
        expect(ban.textContent).toContain("书坊插件集");
        expect(ban.textContent).toContain("未经提示读取并上传用户的密钥文件。");
        expect(q("[data-plugin-toggle=\"example.snoop\"]")!.hasAttribute("disabled")).toBe(true);
        // 来源是市场：来源一行写市场名而不是索引地址。
        const origin = detail.querySelector("[data-plugin-origin=market]")!;
        expect(origin.textContent).toContain("书坊插件集");
        expect(origin.textContent).not.toContain(SHUFANG_URL);

        detail.querySelector<HTMLElement>("[data-plugin-banned-uninstall]")!.click();
        await flushPromises();
        q("[data-plugin-uninstall-dialog] [data-alert-confirm]")!.click();
        await flushPromises();
        expect(reg.calls).toContain("uninstall example.snoop");
    });

    it("官方市场的封禁写“官方市场”；市场已被移除时退回 key", async () => {
        const official = fromMarket("example.snoop", "1.2.0", {banned: [{market: "official", reason: "夹带挖矿程序。"}]});
        await open(registry([official, BUILTIN]), markets([status("official", {pluginCount: 1})]));
        q("[data-plugin-row=\"example.snoop\"]")!.click();
        await flushPromises();
        expect(q("[data-plugin-ban-item=official]")!.textContent).toContain("官方市场");
        mounted.pop()!.unmount();
        document.body.innerHTML = "";

        // 来源市场不在市场表里了（移除后）：封禁行写原样的 key。
        await open(registry([BANNED, BUILTIN]), markets([OFFICIAL_CLOSED]));
        q("[data-plugin-row=\"example.snoop\"]")!.click();
        await flushPromises();
        expect(q("[data-plugin-ban-item=shufang]")!.textContent).toContain("shufang");
    });

    it("重启后没加载的封禁：notLoaded 带着封禁，详情照样写市场与原因，加载状态写“本次启动没有加载”", async () => {
        const notLoaded = fromMarket("example.stale", "0.4.0", {notLoaded: {code: "banned", detail: "", bans: [{market: "shufang", reason: "夹带挖矿程序。"}]}});
        const detail = await openDetail(notLoaded, [OFFICIAL_CLOSED, SHUFANG]);

        expect(detail.getAttribute("data-plugin-banned")).toBe("shufang");
        expect(q("[data-plugin-ban-item=shufang]")!.textContent).toContain("夹带挖矿程序。");
        const section = detail.querySelector("[data-plugin-status-row=banned]")!;
        expect(section.textContent).toContain("本次启动没有加载这个插件");
        expect(section.textContent).not.toContain("下次启动起不再加载");
    });

    it("被封禁而且有新版本：状态区只有封禁一行与“卸载”，没有“更新”按钮", async () => {
        const detail = await openDetail({...BANNED, update: {latest: "1.3.0", newestIncompatible: null, checkedAt: 1_765_000_000_000, error: null}}, [OFFICIAL_CLOSED, SHUFANG]);

        expect([...detail.querySelectorAll("[data-plugin-status-row]")].map((entry) => entry.getAttribute("data-plugin-status-row"))).toEqual(["banned"]);
        expect(detail.querySelector("[data-plugin-update-run]")).toBeNull();
        expect(detail.querySelector("[data-plugin-banned-uninstall]")).not.toBeNull();
    });

    it("还在运行的被封禁插件，加载状态写“下次启动起不再加载”", async () => {
        const detail = await openDetail(BANNED, [OFFICIAL_CLOSED, SHUFANG]);

        const section = detail.querySelector("[data-plugin-status-row=banned]")!;
        expect(section.textContent).toContain("下次启动起不再加载");
        expect(section.textContent).not.toContain("本次启动没有加载");
    });
});

describe("详情的来源一行", () => {
    const origin = (sourceUrl: string): PluginListEntry => third("example.hello", "1.0.0", {origin: {kind: "market", market: sourceUrl, sha256: "a".repeat(64)}, publisher: "example"});
    const originLineOf = async (plugin: PluginListEntry, sources: MarketStatusWire[]): Promise<string> => {
        await open(registry([plugin, BUILTIN]), markets(sources));
        q(`[data-plugin-row="${plugin.id}"]`)!.click();
        await flushPromises();
        return clean(q("[data-plugin-origin=market]")!.textContent);
    };

    it("官方市场装的写“官方市场”，不重复写“市场”", async () => {
        const line = await originLineOf(origin(status("official").url), [status("official", {pluginCount: 1}), SHUFANG]);

        expect(line).toContain("官方市场");
        expect(line).not.toContain("市场 官方市场");
    });

    it("第三方市场装的写“第三方市场 · 名字”，与安装确认框同一个写法", async () => {
        const line = await originLineOf(origin(SHUFANG_URL), [OFFICIAL_CLOSED, SHUFANG]);

        expect(line).toContain("第三方市场 · 书坊插件集");
    });

    it("市场已被移除后，退回写索引地址", async () => {
        const line = await originLineOf(origin(SHUFANG_URL), [OFFICIAL_CLOSED]);

        expect(line).toContain("example.com/shufang");
        expect(line).not.toContain("书坊插件集");
    });
});

describe("英文界面", () => {
    it("市场页的文字、复数与名字都走英文目录", async () => {
        await open(registry([BUILTIN]), markets([OFFICIAL_CLOSED, SHUFANG, MIRROR_STALE]), "en-US");
        await openMarket();
        await expandSources();

        expect(clean(q("[data-plugin-market-summary]")!.textContent)).toBe("2 marketplaces available · 8 plugins");
        expect(rowState("official")).toBe("Not open yet");
        expect(rowState("mirror")).toMatch(/^Refresh failed: .+\. Using the copy from /u);
        expect(clean(marketRow("official").querySelector("[data-plugin-market-name]")?.textContent)).toBe("Official marketplace");
        expect(clean(result("example.reader", "shufang").querySelector("[data-plugin-market-updatable]")!.textContent)).toBe("Update to 1.2.0");
        expect(clean(result("example.future", "shufang").querySelector("[data-plugin-market-incompatible]")!.textContent)).toBe("Needs newer app");
    });

    it("市场行的 bot 预设个数走英文复数：1 个写 bot preset，2 个写 bot presets", async () => {
        const base = {serverCode: true, browserCode: false, agentTools: 2, views: 0, skills: 0, profiles: 1} as const;
        const presets = [
            item("example.persona", "shufang", {contributes: {...base, botPresets: 1}}),
            item("example.personas", "shufang", {contributes: {...base, botPresets: 2}}),
        ];
        await open(registry([BUILTIN]), markets([OFFICIAL_CLOSED, SHUFANG], presets), "en-US");
        await openMarket();
        expect(clean(result("example.persona", "shufang").textContent)).toContain("Server code, 2 Agent tools, 1 profile, and 1 bot preset");
        expect(clean(result("example.personas", "shufang").textContent)).toContain("Server code, 2 Agent tools, 1 profile, and 2 bot presets");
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

describe("市场页：外部链接添加市场（plugin-marketplace 输出 17、场景 10）", () => {
    const LINK = "nbook://market/add?url=https%3A%2F%2Fexample.com%2Fshufang%2Fnbook-marketplace.json";

    /** 同安装链接的做法：`takeFocus` 只交一次；`later` 为真时先挂载、再改 `focus`（设置窗口已开着时来的链接）。 */
    async function openWithLink(fakeMarkets: FakeMarkets, link: string | null, options: {readonly later?: boolean; readonly registry?: FakeRegistry} = {}) {
        const port = testTextPort("zh-CN", CATALOGS);
        let pending = link;
        const taken: Array<string | null> = [];
        const takeFocus = (): string | null => {
            const value = pending;
            pending = null;
            taken.push(value);
            return value;
        };
        const busyNotices: number[] = [];
        const wrapper = mount(PluginsPage, {
            props: {
                registry: (options.registry ?? registry([BUILTIN])).client, markets: fakeMarkets.client, settings: preferences.settings, context: preferences.context, locale: "zh-CN", windowPlugins: null, folderUpload: null,
                ...(options.later === true ? {} : {focus: link, takeFocus}),
                notifyBusy: () => void busyNotices.push(1),
            },
            attachTo: document.body,
            global: {provide: provideText(port)},
        });
        mounted.push(wrapper);
        await flushPromises();
        return {
            wrapper, taken, busyNotices,
            deliver: async (next: string) => {
                pending = next;
                await wrapper.setProps({focus: next, takeFocus});
                await flushPromises();
            },
        };
    }

    it("切到“市场”，打开添加框并预填地址，写明来自外部链接，焦点放“取消”；不添加、不联网", async () => {
        const fake = markets([OFFICIAL_CLOSED, SHUFANG]);
        const {taken} = await openWithLink(fake, LINK);
        await vi.waitFor(() => expect(q("[data-plugin-market-add-dialog]")).not.toBeNull());
        expect(taken).toEqual([LINK]);
        expect(q("[data-plugin-market-page]")).not.toBeNull();
        expect(inputIn("[data-plugin-market-add-input]").value).toBe(SHUFANG_URL);
        expect(q("[data-plugin-market-add-link]")!.textContent).toContain("来自外部链接");
        await vi.waitFor(() => expect(document.activeElement).toBe(q("[data-plugin-market-add-cancel]")));
        // 只读了市场列表；没有添加也没有刷新。
        expect(fake.calls.filter((call) => call.startsWith("add") || call.startsWith("refresh"))).toEqual([]);
    });

    it("点“添加”才添加；取消后再手动打开添加框，不再写来自外部链接", async () => {
        const fake = markets([OFFICIAL_CLOSED]);
        await openWithLink(fake, LINK);
        await vi.waitFor(() => expect(q("[data-plugin-market-add-dialog]")).not.toBeNull());
        q("[data-plugin-market-add-cancel]")!.click();
        await gone("[data-plugin-market-add-dialog]");
        q("[data-plugin-market-add]")!.click();
        await flushPromises();
        expect(q("[data-plugin-market-add-link]")).toBeNull();
        q("[data-plugin-market-add-cancel]")!.click();
        await gone("[data-plugin-market-add-dialog]");

        await openWithLink(fake, LINK);
        await vi.waitFor(() => expect(q("[data-plugin-market-add-link]")).not.toBeNull());
        await submitAddForm();
        await gone("[data-plugin-market-add-dialog]");
        expect(fake.calls.filter((call) => call.startsWith("add"))).toEqual([`add ${SHUFANG_URL}`]);
    });

    it("页面已在市场里、设置窗口已开着时来的链接：同样预填", async () => {
        const fake = markets([OFFICIAL_CLOSED]);
        const {deliver} = await openWithLink(fake, null, {later: true});
        await openMarket();
        expect(q("[data-plugin-market-add-dialog]")).toBeNull();
        await deliver(LINK);
        await vi.waitFor(() => expect(q("[data-plugin-market-add-dialog]")).not.toBeNull());
        expect(inputIn("[data-plugin-market-add-input]").value).toBe(SHUFANG_URL);
        expect(q("[data-plugin-market-add-link]")).not.toBeNull();
    });

    it("不合格的 focus（http、回环、本地路径）按没有处理：不切到市场，不开添加框", async () => {
        for (const bad of ["nbook://market/add?url=http%3A%2F%2Fexample.com%2Fi.json", "nbook://market/add?url=https%3A%2F%2F127.0.0.1%2Fi.json", "nbook://market/add?url=%2Fetc%2Fpasswd", "market-add"]) {
            const fake = markets([OFFICIAL_CLOSED]);
            const {taken, wrapper} = await openWithLink(fake, bad);
            expect(taken).toEqual([bad]);
            expect(q("[data-plugin-market-page]")).toBeNull();
            expect(q("[data-plugin-market-add-dialog]")).toBeNull();
            wrapper.unmount();
            mounted.splice(mounted.indexOf(wrapper), 1);
        }
    });

    it("添加框开着且里面已有输入：丢弃新链接并通知，不覆盖用户写的字", async () => {
        const fake = markets([OFFICIAL_CLOSED]);
        const {deliver, busyNotices} = await openWithLink(fake, null, {later: true});
        await openMarket();
        q("[data-plugin-market-add]")!.click();
        await flushPromises();
        await typeInto(inputIn("[data-plugin-market-add-input]"), "https://mine.example.org/index.json");
        await deliver(LINK);
        expect(busyNotices).toEqual([1]);
        expect(inputIn("[data-plugin-market-add-input]").value).toBe("https://mine.example.org/index.json");
        expect(q("[data-plugin-market-add-link]")).toBeNull();
    });

    it("添加框开着但里面是空的：照常预填，不算忙", async () => {
        const fake = markets([OFFICIAL_CLOSED]);
        const {deliver, busyNotices} = await openWithLink(fake, null, {later: true});
        await openMarket();
        q("[data-plugin-market-add]")!.click();
        await flushPromises();
        await deliver(LINK);
        expect(busyNotices).toEqual([]);
        expect(inputIn("[data-plugin-market-add-input]").value).toBe(SHUFANG_URL);
        expect(q("[data-plugin-market-add-link]")).not.toBeNull();
        // 框是已经开着的：打开时的初始焦点管不到这一次，焦点要自己移到“取消”。
        await vi.waitFor(() => expect(document.activeElement).toBe(q("[data-plugin-market-add-cancel]")));
    });

    it("正在添加或刷新市场时来的链接：丢弃并通知，不打开添加框", async () => {
        const fake = markets([OFFICIAL_CLOSED, SHUFANG]);
        const {deliver, busyNotices} = await openWithLink(fake, null, {later: true});
        await openMarket();
        await expandSources();
        const release = fake.deferNext("refresh");
        rowButton("shufang", "data-plugin-market-refresh").click();
        await flushPromises();
        await deliver(LINK);
        expect(busyNotices).toEqual([1]);
        expect(q("[data-plugin-market-add-dialog]")).toBeNull();
        release();
        await flushPromises();
    });

    it("“移除市场”确认框开着时来的链接：丢弃并通知，不在它上面再叠添加框", async () => {
        const fake = markets([OFFICIAL_CLOSED, SHUFANG]);
        const {deliver, busyNotices} = await openWithLink(fake, null, {later: true});
        await openMarket();
        await expandSources();
        await chooseMore("shufang", "data-plugin-market-remove");
        await flushPromises();
        expect(q("[data-plugin-market-remove-dialog]")).not.toBeNull();
        await deliver(LINK);
        expect(busyNotices).toEqual([1]);
        expect(q("[data-plugin-market-add-dialog]")).toBeNull();
        // 取消移除之后链接照常可用。
        q("[data-plugin-market-remove-dialog] [data-alert-cancel]")!.click();
        await gone("[data-plugin-market-remove-dialog]");
        // `focus` 不变的话页面不会再取：换一个地址。
        await deliver("nbook://market/add?url=https%3A%2F%2Fexample.com%2Fother%2Findex.json");
        expect(busyNotices).toEqual([1]);
        await vi.waitFor(() => expect(inputIn("[data-plugin-market-add-input]").value).toBe("https://example.com/other/index.json"));
    });

    it("添加框里有字时重读插件列表失败：市场与填的字都还在；返回后能重试，之后新来的链接照常预填（框随市场一起没了，不留“忙”）", async () => {
        const fake = markets([OFFICIAL_CLOSED, SHUFANG]);
        const reg = registry([BUILTIN]);
        const {deliver, busyNotices} = await openWithLink(fake, null, {later: true, registry: reg});
        await openMarket();
        await expandSources();
        q("[data-plugin-market-add]")!.click();
        await flushPromises();
        await typeInto(inputIn("[data-plugin-market-add-input]"), "https://mine.example.org/index.json");
        // 刷新市场完成后页面重读插件列表，这一次读失败：正在看的市场不受影响。
        reg.failNextList();
        rowButton("shufang", "data-plugin-market-refresh").click();
        await flushPromises();
        expect(inputIn("[data-plugin-market-add-input]").value).toBe("https://mine.example.org/index.json");
        q("[data-plugins-market-back]")!.click();
        await flushPromises();
        expect(q("[data-plugins-load-failure]")).not.toBeNull();
        expect(q("[data-plugin-market-add-dialog]")).toBeNull();
        q("[data-plugins-retry]")!.click();
        await flushPromises();
        expect(q("[data-plugins-load-failure]")).toBeNull();

        await deliver(LINK);
        expect(busyNotices).toEqual([]);
        await vi.waitFor(() => expect(q("[data-plugin-market-add-dialog]")).not.toBeNull());
        expect(inputIn("[data-plugin-market-add-input]").value).toBe(SHUFANG_URL);
    });

    it("预填之后用户改了地址，“来自外部链接”仍在（说的是这个框由外部链接打开）；关框后再手动打开没有，收起动画没放完就打开也没有", async () => {
        const fake = markets([OFFICIAL_CLOSED]);
        await openWithLink(fake, LINK);
        await vi.waitFor(() => expect(q("[data-plugin-market-add-link]")).not.toBeNull());
        await typeInto(inputIn("[data-plugin-market-add-input]"), "https://mine.example.org/index.json");
        expect(q("[data-plugin-market-add-link]")).not.toBeNull();
        q("[data-plugin-market-add-cancel]")!.click();
        q("[data-plugin-market-add]")!.click();
        await flushPromises();
        expect(inputIn("[data-plugin-market-add-input]").value).toBe("");
        expect(q("[data-plugin-market-add-link]")).toBeNull();
        q("[data-plugin-market-add-cancel]")!.click();
        await gone("[data-plugin-market-add-dialog]");
        q("[data-plugin-market-add]")!.click();
        await flushPromises();
        expect(inputIn("[data-plugin-market-add-input]").value).toBe("");
        expect(q("[data-plugin-market-add-link]")).toBeNull();
    });
});
