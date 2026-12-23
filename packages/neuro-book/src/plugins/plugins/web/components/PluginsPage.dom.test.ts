/**
 * 设置窗口的插件页（同名 .md）：装着的插件与就地展开的详情、安装与确认对话框、检查更新与全部更新、下载镜像。远程合同的客户端是按合同类型写的内存
 * 替身：页面的行为只取决于合同的输入输出，服务端的实现与经内核的往返由 `../../plugins.test.ts` 与
 * `src/plugin-platform/backend/plugins.test.ts` 覆盖（真实实现用 Bun 的 API，进不了 Vitest）。替身的写方法可以先挂起、
 * 再由用例结算，用来看进行中的界面。
 */

import {flushPromises, mount} from "@vue/test-utils";
import type {VueWrapper} from "@vue/test-utils";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {nextTick, ref} from "vue";

import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";
import {SETTINGS_PAGE_CHROME, createPageChrome} from "nbook/ui/settings/page-chrome";

import type {InstallPreview, Origin, PluginListEntry, PluginListItem, PluginMarkets, PluginProblem, PluginsRegistry, RestartAvailability, UpdateInfoWire} from "../../shared/contracts";
import {marketWarningRef} from "../../shared/market-warning";
import type {FolderUploadClient, UploadOutcome} from "../folder-upload";
import {autoCheckSetting, mirrorsSetting} from "../../shared/settings";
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

type Registry = PluginsRegistry;
type Outcome = {readonly ok: true; readonly value: unknown} | {readonly ok: false; readonly code: string; readonly detail?: unknown};

/** 列表才有的字段：显示名、说明与问题；写操作的结果没有它们。 */
const LISTED: Pick<PluginListEntry, "displayName" | "description" | "problems"> = {displayName: null, description: null, problems: []};
const BUILTIN: PluginListEntry = {id: "nbook.settings", version: "0.1.0", source: "builtin", state: "enabled", pending: [], notLoaded: null, ...LISTED};
const HELLO: PluginListEntry = {id: "example.hello", version: "1.0.0", source: "third-party", state: "enabled", pending: [], notLoaded: null, ...LISTED};

const CHECKED_AT = Date.UTC(2026, 11, 9, 9, 30);
const github = (name: string, tag: string): Origin => ({kind: "github", repo: `example/${name}`, tag, sha256: "0".repeat(64)});
const updateInfo = (latest: string | null, extra: Partial<UpdateInfoWire> = {}): UpdateInfoWire => ({latest, newestIncompatible: null, checkedAt: CHECKED_AT, error: null, ...extra});
const CONTRIBUTES = {serverCode: false, browserCode: true, agentTools: 0, views: 1, skills: 0, profiles: 0} as const;
/** 从 GitHub 装的第三方插件：有来源、发布者、仓库与贡献摘要。 */
const fromGithub = (name: string, version: string, extra: Partial<PluginListEntry> = {}): PluginListEntry => ({
    ...HELLO, id: `example.${name}`, version, origin: github(name, `v${version}`), publisher: "example", repository: `https://github.com/example/${name}`, contributes: CONTRIBUTES, update: null, ...extra,
});

interface Fake {
    readonly client: Registry;
    readonly calls: string[];
    /** 让下一次 `list` 返回这个结果（之后恢复正常）。 */
    failNextList(outcome: Outcome): void;
    /** 让下一次写操作（给了方法名则是下一次这个方法）挂起，返回结算它的函数。 */
    holdNext(method?: string): () => void;
    /** 下一次写操作（给了方法名则是下一次这个方法）返回这个结果。 */
    answerNext(outcome: Outcome, method?: string): void;
    /** 让下一次 `list` 挂起，永不结算。 */
    hangNextList(): void;
    /** 让下一次 `list` 先挂起，返回放行它的函数；放行后结果照常（含这之前写操作的改动）。 */
    holdNextList(): () => void;
    /** 之后的 `list` 报告的重启可用性（服务端的托管者在页面打开之后没了）。 */
    setRestart(availability: RestartAvailability): void;
    /** 下一次 `stage` 成功时交回这个结果，而不是本地路径。 */
    stageNext(value: {readonly upload?: string; readonly path?: string; readonly origin: Origin; readonly hint?: string}): void;
    /** 下一次 `checkUpdates` 时服务端查到的结果：改这个插件的检查结果。 */
    willFind(id: string, update: UpdateInfoWire | null): void;
    /** 换掉服务端的插件列表（别的会话装了、卸载了插件）：页面下一次读列表时看到新的。 */
    setPlugins(next: PluginListEntry[]): void;
}

/** 预览里与来源、已装版本比较有关的字段：缺省都是“没有可提醒的事”。 */
const PREVIEW_FACTS = {
    publisher: "example",
    displayName: null,
    repository: null,
    contributes: {serverCode: false, browserCode: false, agentTools: 0, views: 0, skills: 0, profiles: 0},
    origin: {kind: "local", path: null, file: false},
    originFrom: null,
    modified: false,
    repositoryChanged: false,
    addedContributions: {serverCode: false, agentTools: 0},
} as const satisfies Partial<InstallPreview>;

const INSTALL_PREVIEW: InstallPreview = {...PREVIEW_FACTS, id: "example.new", version: "1.0.0", installed: null, relation: "install", blocked: [], unchecked: []};

interface FakeOptions {
    readonly safeMode?: boolean;
    /** 路径安装与上传安装的预览；缺省是首次安装 `example.new`。 */
    readonly preview?: InstallPreview;
    /** 一键更新（`staged:<id>`）的预览，按插件 id；缺省是升级到检查结果里的最新版、没有提醒。 */
    readonly previews?: Readonly<Record<string, Partial<InstallPreview>>>;
    readonly restart?: RestartAvailability;
    readonly checkedAt?: number | null;
}

/** 列表条目里属于“写操作结果”的那部分（服务端不在写操作的结果里带显示名、问题与检查结果）。 */
function itemOf(entry: PluginListEntry): PluginListItem {
    const {displayName: _name, description: _description, problems: _problems, publisher: _publisher, repository: _repository, contributes: _contributes, update: _update, ...rest} = entry;
    return rest;
}

function registry(initial: PluginListEntry[], options: FakeOptions = {}): Fake {
    let plugins = [...initial];
    let restartNow = options.restart;
    let checkedAt = options.checkedAt ?? null;
    const calls: string[] = [];
    let nextList: Outcome | null = null;
    let hangList = false;
    let listGate: Promise<void> | null = null;
    let stageValue: Parameters<Fake["stageNext"]>[0] | null = null;
    const holds = new Map<string, Promise<void>>();
    const answers: Array<{readonly method: string | null; readonly outcome: Outcome}> = [];
    const finds: Array<{readonly id: string; readonly update: UpdateInfoWire | null}> = [];
    const patch = (id: string, change: Partial<PluginListEntry>): PluginListEntry => {
        const next = {...plugins.find((plugin) => plugin.id === id)!, ...change};
        plugins = plugins.map((plugin) => (plugin.id === id ? next : plugin));
        return next;
    };
    const find = (id: string): PluginListEntry => plugins.find((plugin) => plugin.id === id)!;
    const previewFor = (upload: string | undefined): InstallPreview => {
        if (upload?.startsWith("staged:") === true) {
            const id = upload.slice("staged:".length);
            const entry = find(id);
            return {
                ...PREVIEW_FACTS, id, version: entry.update?.latest ?? entry.version, installed: entry.version, relation: "upgrade", blocked: [], unchecked: [],
                origin: github(id.replace(/^example\./u, ""), `v${entry.update?.latest ?? entry.version}`), originFrom: entry.origin ?? null,
                ...options.previews?.[id],
            };
        }
        return options.preview ?? INSTALL_PREVIEW;
    };
    const aborted = (signal: AbortSignal | undefined) => new Promise<void>((resolve) => signal?.addEventListener("abort", () => resolve(), {once: true}));
    const write = async <T>(name: string, run: () => T, signal?: AbortSignal): Promise<T | Outcome> => {
        calls.push(name);
        const method = name.split(" ")[0]!;
        const gateKey = holds.has(method) ? method : holds.has("") ? "" : null;
        if (gateKey !== null) {
            const gate = holds.get(gateKey)!;
            holds.delete(gateKey);
            await Promise.race([gate, aborted(signal)]);
        }
        if (signal?.aborted === true) return {ok: false, code: "cancelled"};
        const at = answers.findIndex((answer) => answer.method === null || answer.method === method);
        if (at >= 0) return answers.splice(at, 1)[0]!.outcome;
        return run();
    };
    const client = {
        list: async () => {
            calls.push("list");
            if (hangList) {
                hangList = false;
                return new Promise<never>(() => undefined);
            }
            if (listGate !== null) {
                const gate = listGate;
                listGate = null;
                await gate;
            }
            if (nextList !== null) {
                const outcome = nextList;
                nextList = null;
                return outcome;
            }
            return {ok: true as const, value: {checkedAt, safeMode: options.safeMode ?? false, restart: restartNow ?? (options.safeMode === true ? {available: false, reason: "safe-mode" as const} : {available: true}), plugins}};
        },
        stage: ({source}: {source: string}, call?: {signal?: AbortSignal}) => write(`stage ${source}`, () => {
            const value = stageValue ?? {path: source, origin: {kind: "local" as const, path: source, file: false}};
            stageValue = null;
            return {ok: true as const, value};
        }, call?.signal),
        inspect: ({path, upload}: {path?: string; upload?: string}, call?: {signal?: AbortSignal}) => write(`inspect ${path ?? `upload:${String(upload)}`}`, () => ({ok: true as const, value: previewFor(upload)}), call?.signal),
        install: ({path, upload}: {path?: string; upload?: string}) => write(`install ${path ?? `upload:${String(upload)}`}`, () => {
            const preview = previewFor(upload);
            const existing = plugins.find((plugin) => plugin.id === preview.id);
            if (existing !== undefined) return {ok: true as const, value: {plugin: itemOf(patch(preview.id, {pending: [{kind: "upgrade", version: preview.version}], update: null}))}};
            const created: PluginListEntry = {...HELLO, id: preview.id, version: preview.version, pending: [{kind: "install"}]};
            plugins = [...plugins, created];
            return {ok: true as const, value: {plugin: itemOf(created)}};
        }),
        checkUpdates: () => write("checkUpdates", () => {
            checkedAt = CHECKED_AT;
            for (const found of finds.splice(0)) patch(found.id, {update: found.update});
            return {ok: true as const, value: {checkedAt, throttled: false}};
        }),
        stageUpdate: ({id}: {id: string}) => write(`stageUpdate ${id}`, () => {
            const latest = find(id).update?.latest ?? null;
            return {ok: true as const, value: latest === null ? {upToDate: true} : {upToDate: false, upload: `staged:${id}`, origin: github(id.replace(/^example\./u, ""), `v${latest}`)}};
        }),
        setPinned: ({id, pinned}: {id: string; pinned: boolean}) => write(`setPinned ${id} ${String(pinned)}`, () => ({ok: true as const, value: {plugin: itemOf(patch(id, {pinned, ...(pinned ? {update: null} : {})}))}})),
        enable: ({id}: {id: string}) => write(`enable ${id}`, () => ({ok: true as const, value: {plugin: itemOf(patch(id, {state: "enabled", pending: []}))}})),
        disable: ({id}: {id: string}) => write(`disable ${id}`, () => ({ok: true as const, value: {plugin: itemOf(patch(id, {state: "disabled", pending: [{kind: "disable"}]}))}})),
        restart: ({force}: {force: boolean}) => write(`restart force=${String(force)}`, () => ({ok: true as const, value: {}})),
        uninstall: ({id}: {id: string}) => write(`uninstall ${id}`, () => ({ok: true as const, value: {plugin: itemOf(patch(id, {state: "uninstalling", pending: [{kind: "uninstall"}]}))}})),
    };
    return {
        client: client as unknown as Registry,
        calls,
        failNextList: (outcome) => {
            nextList = outcome;
        },
        holdNext: (method = "") => {
            const {promise, resolve} = Promise.withResolvers<void>();
            holds.set(method, promise);
            return () => resolve();
        },
        answerNext: (outcome, method) => {
            answers.push({method: method ?? null, outcome});
        },
        hangNextList: () => {
            hangList = true;
        },
        holdNextList: () => {
            const {promise, resolve} = Promise.withResolvers<void>();
            listGate = promise;
            return () => resolve();
        },
        setRestart: (availability) => {
            restartNow = availability;
        },
        stageNext: (value) => {
            stageValue = value;
        },
        willFind: (id, update) => {
            finds.push({id, update});
        },
        setPlugins: (next) => {
            plugins = [...next];
        },
    };
}

/** 这个文件的用例不碰市场：一个没有市场源的空替身（市场页的用例在 `PluginMarketPage.dom.test.ts`）。 */
const NO_MARKETS: PluginMarkets = {
    list: async () => ({ok: true as const, value: {markets: [], warning: marketWarningRef()}}),
    search: async () => ({ok: true as const, value: {items: [], total: 0}}),
    browse: async () => ({ok: true as const, value: {items: [], total: 0}}),
    refresh: async () => ({ok: true as const, value: {results: []}}),
    add: async () => ({ok: false as const, code: "markets-file-failed" as const, detail: {detail: "unused"}}),
    remove: async () => ({ok: true as const, value: {}}),
    setOfficialEnabled: async () => ({ok: true as const, value: {}}),
};

async function open(client: Registry, locale: "zh-CN" | "en-US" = "zh-CN", windowPlugins: {problems(): ReadonlyArray<PluginProblem>; onChange(listener: () => void): () => void} | null = null, folderUpload: FolderUploadClient | null = null, host: HTMLElement = document.body) {
    // 页面的文字来自窗口的翻译端口：用宿主引擎登记本插件的目录，语言与 `locale` 属性同一个来源。
    const port = testTextPort(locale, CATALOGS);
    const wrapper = mount(PluginsPage, {props: {registry: client, markets: NO_MARKETS, settings: preferences.settings, context: preferences.context, locale, windowPlugins, folderUpload}, attachTo: host, global: {provide: provideText(port)}});
    mounted.push(wrapper);
    await flushPromises();
    return wrapper;
}

/** 打开页面并展开第一行：看详情的用例都从这里开始。 */
async function openFirst(...args: Parameters<typeof open>): ReturnType<typeof open> {
    const wrapper = await open(...args);
    await select(q("[data-plugin-row]")!.getAttribute("data-plugin-row")!);
    return wrapper;
}

const q = <T extends HTMLElement = HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
const qa = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const texts = (selector: string): Array<string | null> => qa(selector).map((element) => element.textContent);

/** 这个插件那一行的按钮（名字、版本与来源、标记都在里面）。 */
function row(id: string): HTMLElement {
    return q(`[data-plugin-row="${id}"]`)!;
}

/** 现在展开着的那一行；没有为 null。 */
const openRow = (): HTMLElement | null => q("[data-plugin-row][aria-expanded=true]");
const openId = (): string | null => openRow()?.getAttribute("data-plugin-row") ?? null;

/** 展开这一行（已经展开着就不动），等详情出来。 */
async function select(id: string): Promise<void> {
    if (openId() !== id) row(id).click();
    await flushPromises();
}

/** 展开着的那一行下面的详情：正在收起的那一行不算。 */
const detail = (): HTMLElement => openRow()!.closest("[data-settings-disclosure]")!.querySelector<HTMLElement>("[data-plugin-detail]")!;

const rowIds = (): Array<string | null> => qa("[data-plugin-row]").map((entry) => entry.getAttribute("data-plugin-row"));

/** “上一次检查”那一行下面的结果说明。 */
const note = (): string => q("[data-plugins-check-row] [data-settings-action-status]")?.textContent ?? "";

function click(selector: string): void {
    q(selector)!.click();
}

function disabled(element: Element | null): boolean {
    return element?.hasAttribute("disabled") === true;
}

const key = (target: Element, name: string): void => {
    target.dispatchEvent(new KeyboardEvent("keydown", {key: name, bubbles: true, cancelable: true}));
};

/** 像用户那样打开第一行的“更多”菜单（焦点在按钮上按↓），菜单画在 body 下。 */
async function openMenu(): Promise<HTMLElement[]> {
    const button = q("[data-plugin-more]")!;
    button.focus();
    key(button, "ArrowDown");
    for (let index = 0; index < 8; index += 1) await nextTick();
    return qa("[role=menuitem]");
}

/** 打开“更多”菜单，选带这个属性的那一项。 */
async function chooseMenu(attribute: "data-plugin-pin" | "data-plugin-unpin" | "data-plugin-uninstall"): Promise<void> {
    await openMenu();
    q(`[${attribute}]`)!.closest<HTMLElement>("[role=menuitem]")!.click();
    await flushPromises();
}

/** 路径输入框：`data-plugin-path` 落在 `Input` 的根上，根可能就是 input。 */
function pathInput(): HTMLInputElement {
    const root = q("[data-plugin-path]")!;
    return (root.tagName === "INPUT" ? root : root.querySelector("input")) as HTMLInputElement;
}

async function openInstall(): Promise<void> {
    click("[data-plugins-install-open]");
    await flushPromises();
}

async function typeSource(value: string): Promise<void> {
    const input = pathInput();
    input.value = value;
    input.dispatchEvent(new Event("input", {bubbles: true}));
    await flushPromises();
}

/** 在安装对话框里写来源并提交（对话框没开就先打开）。 */
async function submitSource(value: string): Promise<void> {
    if (q("[data-plugin-install-dialog]") === null) await openInstall();
    await typeSource(value);
    q("#nbook-plugins-install-form")!.dispatchEvent(new Event("submit", {bubbles: true, cancelable: true}));
    await flushPromises();
}

/** 确认框出现：安装对话框先收起（`closed`），确认框才开。 */
async function confirmShown(): Promise<HTMLElement> {
    await vi.waitFor(() => expect(q("[data-plugin-confirm-dialog]")).not.toBeNull());
    return q("[data-plugin-confirm-dialog]")!;
}

async function confirmGone(): Promise<void> {
    await vi.waitFor(() => expect(q("[data-plugin-confirm-dialog]")).toBeNull());
}

/** 页面失败说明区或安装对话框里的失败：第一段是原因，其余是详情行（同一时刻只有一处带 `data-plugin-problem`）。 */
const problemReason = (): string => q("[data-plugin-problem] p:first-child")?.textContent?.trim() ?? "";
const problemLines = (): string[] => qa("[data-plugin-problem] p:not(:first-child)").map((line) => line.textContent?.trim() ?? "");

/** 上传客户端替身：记下调用；文件夹是按 `FileSystemDirectoryEntry` 真实形状写的替身。 */
const UPLOAD_ID = "00000000-0000-4000-8000-000000000001";

interface FakeUpload {
    readonly client: FolderUploadClient;
    readonly calls: string[];
    /** 下一次上传的结果。 */
    answerNext(outcome: UploadOutcome): void;
    /** 让下一次上传挂起，返回结算它的函数。 */
    holdNext(): () => void;
}

function uploader(): FakeUpload {
    const calls: string[] = [];
    let next: UploadOutcome | null = null;
    let hold: Promise<void> | null = null;
    return {
        calls,
        answerNext: (outcome) => {
            next = outcome;
        },
        holdNext: () => {
            const {promise, resolve} = Promise.withResolvers<void>();
            hold = promise;
            return () => resolve();
        },
        client: {
            upload: async (folder) => {
                calls.push(`upload ${folder.name} ${folder.files.map((file) => file.path).join(",")}`);
                if (hold !== null) {
                    const waiting = hold;
                    hold = null;
                    await waiting;
                }
                const answer = next;
                next = null;
                return answer ?? {ok: true as const, id: UPLOAD_ID, files: folder.files.length, bytes: folder.bytes};
            },
            discard: (id, options) => {
                calls.push(`discard ${id}${options?.keepalive === true ? " keepalive" : ""}`);
                return Promise.resolve();
            },
        },
    };
}

describe("PluginsPage 装着的插件", () => {
    it("第三方插件一个一行，有问题的在前；待生效变化与没有登记的原因写在展开的详情里，行上只带一枚主徽标；内置插件收在最后一行，没有操作", async () => {
        const fake = registry([
            BUILTIN,
            {...HELLO, pending: [{kind: "upgrade", version: "2.0.0"}]},
            {...HELLO, id: "example.old", notLoaded: {code: "incompatible-engine", detail: "要求 NeuroBook >=2.0.0，当前是 0.1.0"}},
            {...HELLO, id: "example.gutted", notLoaded: {code: "entry-missing", detail: "入口文件不存在：dist/browser.js"}},
            {...HELLO, id: "example.locked", notLoaded: {code: "unreadable", detail: "EACCES"}},
        ]);
        await open(fake.client);
        expect(rowIds()).toEqual(["example.gutted", "example.locked", "example.old", "example.hello"]);
        expect(row("example.hello").getAttribute("data-plugin-status")).toBe("pending");
        expect(row("example.old").getAttribute("data-plugin-status")).toBe("problem");
        // 一打开没有哪一行展开。
        expect(openRow()).toBeNull();
        expect(row("example.hello").querySelector("[data-plugin-primary-badge=pending]")?.textContent).toContain("重启后升级到 2.0.0");
        expect(q("[data-plugin-toggle=\"example.hello\"]")).not.toBeNull();
        await select("example.hello");
        expect(detail().querySelector("[data-plugin-pending=upgrade]")?.textContent).toContain("重启后升级到 2.0.0");

        await select("example.old");
        expect(detail().querySelector("[data-plugin-not-loaded=incompatible-engine]")?.textContent).toContain("不兼容");
        expect(detail().textContent).toContain("要求 NeuroBook >=2.0.0");
        await select("example.gutted");
        expect(detail().querySelector("[data-plugin-not-loaded=entry-missing]")?.textContent).toContain("入口文件缺失");
        expect(detail().textContent).toContain("入口文件不存在：dist/browser.js");
        await select("example.locked");
        expect(detail().querySelector("[data-plugin-not-loaded=unreadable]")?.textContent).toContain("安装目录读不了");
        expect(detail().textContent).toContain("EACCES");

        // 内置的点开才列出来，只有名字与一句说明。
        expect(q("[data-plugin-builtin]")).toBeNull();
        click("[data-plugins-builtin-toggle]");
        await flushPromises();
        expect(texts("[data-plugin-builtin] > span")).toEqual(["设置", "设置窗口与设置项的读写。"]);
        expect(qa("[data-plugin-toggle]")).toHaveLength(4);
        expect(q("[data-plugins-restart]")?.textContent).toContain("1 处改动，重启后生效");
    });

    it("再点一次收起；点另一行时换成那一行，一次只展开一个", async () => {
        await open(registry([BUILTIN, fromGithub("a", "1.0.0"), fromGithub("b", "1.0.0")]).client);
        row("example.a").click();
        await flushPromises();
        expect(openId()).toBe("example.a");
        row("example.b").click();
        await flushPromises();
        expect(qa("[data-plugin-row][aria-expanded=true]").map((entry) => entry.getAttribute("data-plugin-row"))).toEqual(["example.b"]);
        row("example.b").click();
        await flushPromises();
        expect(openRow()).toBeNull();
    });

    it("行上写版本与来源；没有第三方插件时写一句", async () => {
        await open(registry([BUILTIN, fromGithub("hello", "1.0.0"), {...HELLO, id: "example.plain"}]).client);
        expect(row("example.hello").textContent).toMatch(/1\.0\.0，来自.*example\/hello/u);
        expect(row("example.plain").textContent).toContain("1.0.0");
        expect(row("example.plain").textContent).not.toContain("来自");
        expect(q("[data-plugins-empty]")).toBeNull();
        for (const wrapper of mounted.splice(0)) wrapper.unmount();
        await open(registry([BUILTIN]).client);
        expect(q("[data-plugins-empty]")?.textContent).toBe("还没装别的插件");
    });

    it("出了问题的内置插件单独成行、能展开看原因，没有开关与菜单", async () => {
        const failed: PluginProblem = {kind: "entry-failed", plugin: "nbook.settings", entry: "browser", location: "browser", stage: "activate", reason: "activation-threw", message: "boom"};
        await open(registry([{...BUILTIN, problems: [failed]}, {...BUILTIN, id: "nbook.editor"}, HELLO]).client);
        expect(rowIds()).toEqual(["nbook.settings", "example.hello"]);
        await select("nbook.settings");
        expect(detail().querySelector("[data-plugin-problem-line]")?.textContent).toContain("激活失败");
        expect(q("[data-plugin-toggle=\"nbook.settings\"]")).toBeNull();
        expect(q("[data-plugin-more=\"nbook.settings\"]")).toBeNull();
        click("[data-plugins-builtin-toggle]");
        await flushPromises();
        expect(qa("[data-plugin-builtin]").map((entry) => entry.getAttribute("data-plugin-builtin"))).toEqual(["nbook.editor"]);
    });

    it("同时命中几种状态：主徽标按“待生效、问题、可更新”的顺序取第一个，其余各占状态区的一行", async () => {
        const failed: PluginProblem = {kind: "entry-failed", plugin: "example.hello", entry: "server", location: "server", stage: "activate", reason: "activation-threw", message: "boom"};
        const fake = registry([BUILTIN, fromGithub("hello", "1.0.0", {state: "disabled", pending: [{kind: "enable"}], problems: [failed], update: updateInfo("2.0.0")})]);
        await openFirst(fake.client);
        expect(row("example.hello").getAttribute("data-plugin-status")).toBe("pending");
        expect(texts("[data-plugin-primary-badge]")).toEqual(["重启后启用"]);
        // 每种状态一行，顺序同主徽标。
        expect(qa("[data-plugin-status-row]").map((entry) => entry.getAttribute("data-plugin-status-row"))).toEqual(["pending", "problem", "update"]);
        expect(detail().querySelector("[data-plugin-status-row=problem]")?.textContent).toContain("1 个问题");
        expect(detail().querySelector("[data-plugin-status-row=update]")?.textContent).toContain("可更新到 2.0.0");
        // 只有第一行（主状态）带标记。
        expect(qa("[data-plugin-status-main]").map((entry) => entry.getAttribute("data-plugin-status-row"))).toEqual(["pending"]);
    });

    it("有可更新版本时，同时记着的不兼容新版本不另占一行：状态区只有“可更新”，且它是主状态", async () => {
        await openFirst(registry([BUILTIN, fromGithub("hello", "1.0.0", {update: updateInfo("1.1.0", {newestIncompatible: "3.0.0"})})]).client);
        expect(qa("[data-plugin-status-row]").map((entry) => entry.getAttribute("data-plugin-status-row"))).toEqual(["update"]);
        expect(detail().querySelector("[data-plugin-status-row=update]")?.hasAttribute("data-plugin-status-main")).toBe(true);
        expect(detail().querySelector("[data-plugin-incompatible]")).toBeNull();
    });

    it("卸载中的插件：属性里的“取消固定”停用", async () => {
        await openFirst(registry([BUILTIN, fromGithub("hello", "1.0.0", {pinned: true, state: "uninstalling", pending: [{kind: "uninstall"}]})]).client);
        expect(disabled(detail().querySelector("[data-plugin-pinned-unpin]"))).toBe(true);
    });

    it("已禁用且没有待生效的启用：开关是关的，行上没有标记，状态区不开", async () => {
        await openFirst(registry([BUILTIN, fromGithub("hello", "1.0.0", {state: "disabled"})]).client);
        expect(q("[data-plugin-toggle]")?.getAttribute("aria-checked")).toBe("false");
        expect(q("[data-plugin-primary-badge]")).toBeNull();
        expect(qa("[data-plugin-status-row]")).toHaveLength(0);
    });

    it("行上写显示名、详情里写说明与 id；服务端与本窗口的问题逐条写出原因，本窗口的随变化通知更新；换到更低的版本写“降级”", async () => {
        const failed: PluginProblem = {kind: "entry-failed", plugin: "example.goal", entry: "server", location: "server", stage: "activate", reason: "activation-threw", message: "local 记录需要客户端身份"};
        const rejected: PluginProblem = {kind: "contribution-rejected", plugin: "example.goal", entry: "browser", location: "browser", capability: "workbench.views", id: "other.goal", reason: "invalid-declaration", detail: "前缀不对"};
        const blocked: PluginProblem = {kind: "entry-blocked", plugin: "example.goal", entry: "browser", location: "browser", reason: "missing-service", key: "example.goal/progress"};
        let windowProblems: ReadonlyArray<PluginProblem> = [rejected];
        let notify: () => void = () => undefined;
        const fake = registry([
            BUILTIN,
            {...HELLO, id: "example.goal", displayName: "Daily Goal", description: "每天写多少字", problems: [failed]},
            {...HELLO, pending: [{kind: "upgrade", version: "0.9.0"}]},
        ]);
        await openFirst(fake.client, "zh-CN", {problems: () => windowProblems, onChange: (listener) => {
            notify = listener;
            return () => undefined;
        }});
        expect(row("example.goal").textContent).toContain("Daily Goal");
        expect(detail().querySelector("[data-plugin-props]")?.textContent).toContain("example.goal");
        expect(detail().querySelector("[data-plugin-description]")?.textContent).toBe("每天写多少字");
        // 每条分段：标签（出问题的入口或能力）、什么问题、原因、哪里不合规；激活错误的原文只在“详情”里。
        const lines = () => qa("[data-plugin-problem-line]").map((line) => {
            const tag = line.querySelector("[data-plugin-problem-tag]")?.textContent ?? "";
            const [what, ...rest] = [...line.querySelectorAll("p")].map((paragraph) => paragraph.textContent ?? "");
            return [tag, (what ?? "").replace(tag, ""), ...rest].join("｜");
        });
        expect(lines()).toEqual(["server｜激活失败", "browser｜workbench.views 的 other.goal 被拒｜声明不合规则｜前缀不对"]);
        click("[data-plugin-problem-line] [data-failure-detail-toggle]");
        await flushPromises();
        expect(texts("[data-plugin-problem-line] [data-failure-detail-text]")).toEqual(["local 记录需要客户端身份"]);
        expect(qa("[data-plugin-problems=entries]")).toHaveLength(1);
        expect(qa("[data-plugin-problems=contributions]")).toHaveLength(1);
        expect(texts("[data-plugin-primary-badge]")).toEqual(["2 个问题", "重启后降级到 0.9.0"]);
        // 服务端报的问题是列表读取那一刻的快照：写出截至时刻。
        expect(detail().querySelector("[data-plugin-problems-snapshot]")?.textContent).toContain("服务端的问题截至");
        await select("example.hello");
        expect(detail().querySelector("[data-plugin-problem-line]")).toBeNull();
        expect(detail().querySelector("[data-plugin-pending=upgrade]")?.textContent).toContain("重启后降级到 0.9.0");

        await select("example.goal");
        windowProblems = [blocked];
        notify();
        await flushPromises();
        expect(lines()).toEqual(["server｜激活失败", "browser｜受阻｜需要的服务 example.goal/progress 没有提供"]);
        expect(qa("[data-plugin-problems=entries]")).toHaveLength(2);
        expect(qa("[data-plugin-problems=contributions]")).toHaveLength(0);

        // 本窗口没取到的消息目录：另一种问题，不算进入口。
        windowProblems = [blocked, {kind: "catalog-unavailable", plugin: "example.goal", location: "browser", locale: "en-US", reason: "invalid", detail: "menu.open：值必须是字符串或嵌套的对象，这里是number"}];
        notify();
        await flushPromises();
        expect(qa("[data-plugin-problems=entries]")).toHaveLength(2);
        expect(qa("[data-plugin-problems=catalogs]")).toHaveLength(1);
        expect(lines().at(-1)).toBe("en-US｜文字没有取到｜目录内容不合规则｜menu.open：值必须是字符串或嵌套的对象，这里是number");
    });

    it("只有本窗口的问题时，状态区不写“服务端的问题截至”；有服务端的问题才写", async () => {
        const rejected: PluginProblem = {kind: "contribution-rejected", plugin: "example.goal", entry: "browser", location: "browser", capability: "workbench.views", id: "other.goal", reason: "invalid-declaration", detail: "前缀不对"};
        const failed: PluginProblem = {kind: "entry-failed", plugin: "example.goal", entry: "server", location: "server", stage: "activate", reason: "activation-threw", message: "boom"};
        const windowOnly = await openFirst(registry([BUILTIN, {...HELLO, id: "example.goal"}]).client, "zh-CN", {problems: () => [rejected], onChange: () => () => undefined});
        expect(qa("[data-plugin-problem-line]")).toHaveLength(1);
        expect(q("[data-plugin-problems-snapshot]")).toBeNull();
        windowOnly.unmount();
        mounted.splice(mounted.indexOf(windowOnly), 1);

        await openFirst(registry([BUILTIN, {...HELLO, id: "example.goal", problems: [failed]}]).client);
        expect(q("[data-plugin-problems-snapshot]")).not.toBeNull();
    });

    it("英文界面里内置插件的名称与说明是英文；名称表里没有的内置插件只显示 id", async () => {
        await open(registry([BUILTIN, {...BUILTIN, id: "nbook.unknown"}]).client, "en-US");
        click("[data-plugins-builtin-toggle]");
        await flushPromises();
        expect(texts("[data-plugin-builtin=\"nbook.settings\"] > span")).toEqual(["Settings", "The settings window and setting values."]);
        expect(texts("[data-plugin-builtin=\"nbook.unknown\"] > span")).toEqual(["nbook.unknown"]);
    });

    it("顶层声明被拒时服务端与本窗口各有一条，合成一条显示；没有问题时不显示快照说明；卸载后不再听本窗口的变化", async () => {
        const top = (location: string): PluginProblem => ({kind: "contribution-rejected", plugin: "example.goal", entry: null, location, capability: "settings.sections", id: "other.main", reason: "invalid-declaration", detail: "前缀不对"});
        let windowProblems: ReadonlyArray<PluginProblem> = [];
        let listening = 0;
        const windowPlugins = {problems: () => windowProblems, onChange: () => {
            listening += 1;
            return () => void (listening -= 1);
        }};
        const quiet = await openFirst(registry([BUILTIN, {...HELLO, id: "example.goal"}]).client, "zh-CN", windowPlugins);
        expect(q("[data-plugin-problems-snapshot]")).toBeNull();
        quiet.unmount();
        mounted.splice(mounted.indexOf(quiet), 1);
        expect(listening).toBe(0);

        windowProblems = [top("browser")];
        await openFirst(registry([BUILTIN, {...HELLO, id: "example.goal", problems: [top("server")]}]).client, "zh-CN", windowPlugins);
        expect(qa("[data-plugin-problem-line]")).toHaveLength(1);
        expect(detail().querySelector("[data-plugin-problems=contributions]")?.textContent).toContain("other.main 被拒");
    });

    it("展开的插件不随列表变化换人：列表前面多出插件，展开的仍是原来那一个；它不在新列表里了就没有哪一行展开", async () => {
        const fake = registry([BUILTIN, fromGithub("hello", "1.0.0")]);
        await openFirst(fake.client);
        fake.setPlugins([BUILTIN, fromGithub("aaa", "1.0.0"), fromGithub("hello", "1.0.0")]);
        click("[data-plugins-check]");
        await flushPromises();
        expect(rowIds()).toEqual(["example.aaa", "example.hello"]);
        expect(openId()).toBe("example.hello");
        fake.setPlugins([BUILTIN, fromGithub("aaa", "1.0.0")]);
        click("[data-plugins-check]");
        await flushPromises();
        expect(rowIds()).toEqual(["example.aaa"]);
        expect(openRow()).toBeNull();
    });

    it("有问题的排最前、可更新的其后，别的照原来的次序；每个插件只有一行，标记写条数或版本", async () => {
        const failed: PluginProblem = {kind: "entry-failed", plugin: "example.bad", entry: "server", location: "server", stage: "activate", reason: "activation-threw", message: "boom"};
        const fake = registry([BUILTIN, fromGithub("good", "1.0.0"), fromGithub("new", "1.0.0", {update: updateInfo("1.1.0")}), fromGithub("bad", "1.0.0", {problems: [failed]})]);
        await open(fake.client);
        expect(rowIds()).toEqual(["example.bad", "example.new", "example.good"]);
        expect(row("example.bad").querySelector("[data-plugin-primary-badge=problem]")?.textContent).toBe("1 个问题");
        expect(row("example.new").querySelector("[data-plugin-primary-badge=update]")?.getAttribute("title")).toBe("可更新到 1.1.0");
        expect(row("example.good").querySelector("[data-plugin-primary-badge]")).toBeNull();
    });

    it("安全模式下显示安全模式说明，第三方插件的详情写中性的“安全模式未加载”，行上没有标记", async () => {
        const fake = registry([BUILTIN, {...HELLO, notLoaded: {code: "safe-mode", detail: "安全模式下不加载第三方插件"}}], {safeMode: true});
        await openFirst(fake.client);
        expect(q("[data-plugins-safe-mode]")?.textContent).toContain("安全模式");
        expect(detail().querySelector("[data-plugin-not-loaded=safe-mode]")?.textContent).toContain("安全模式未加载");
        expect(detail().textContent).not.toContain("安全模式下不加载第三方插件");
        expect(row("example.hello").getAttribute("data-plugin-status")).toBeNull();
    });

    it("英文界面：文字取英文目录，数量取英文的复数形，列表按英文连接", async () => {
        const failed: PluginProblem = {kind: "entry-failed", plugin: "example.hello", entry: "server", location: "server", stage: "activate", reason: "activation-threw", message: "boom"};
        const fake = registry([BUILTIN, {...HELLO, problems: [failed]}], {preview: {
            ...PREVIEW_FACTS,
            id: "example.hello",
            version: "2.0.0",
            installed: "1.0.0",
            relation: "upgrade",
            blocked: [{plugin: "example.reader", entries: ["main", "ui"], reason: "version-mismatch", range: "^1.0.0"}],
            unchecked: [],
            contributes: {serverCode: true, browserCode: true, agentTools: 2, views: 1, skills: 0, profiles: 0},
        }});
        await openFirst(fake.client, "en-US");
        expect(texts("[data-plugin-primary-badge]")).toEqual(["1 problem"]);
        expect(qa("[data-plugin-problem-line]").map((line) => line.textContent)).toEqual(["serverFailed to activateDetails"]);
        await submitSource("/plugins/new");
        await confirmShown();
        expect(q("[data-plugin-confirm-dialog]")?.textContent).toContain("Upgrade plugin");
        expect(texts("[data-plugin-preview-blocked-item]")).toEqual(["example.reader (main and ui): requires version ^1.0.0"]);
        // 贡献摘要单独成行：英文只有首字母大写，其余各项照目录里的小写。
        expect(q("[data-plugin-confirm-contributes]")?.textContent).toContain("Server code, browser code, 2 Agent tools, and 1 view");
    });

    it("英文确认框的贡献摘要写 bot 预设（单数形），紧接 Profile 之后", async () => {
        const one = registry([BUILTIN], {preview: {...PREVIEW_FACTS, id: "example.hello", version: "2.0.0", installed: null, relation: "install", blocked: [], unchecked: [], contributes: {serverCode: true, browserCode: false, agentTools: 0, views: 0, skills: 0, profiles: 1, botPresets: 1}}});
        await open(one.client, "en-US");
        await submitSource("/plugins/new");
        await confirmShown();
        expect(q("[data-plugin-confirm-contributes]")?.textContent).toContain("Server code, 1 profile, and 1 bot preset");
    });
});

describe("PluginsPage 的安装与确认", () => {
    it("安装先预览：确认框写明首次安装与完全信任；取消不安装；确认后清空输入框、展开新装的那一行写“重启后安装”", async () => {
        const fake = registry([BUILTIN]);
        await open(fake.client);
        expect(q("[data-plugins-restart]")).toBeNull();
        await submitSource("/plugins/new");
        // 本地路径不暂存：`stage` 原样交回路径，之后对路径预览。
        expect(fake.calls).toEqual(["list", "stage /plugins/new", "inspect /plugins/new"]);
        const dialog = await confirmShown();
        expect(dialog.textContent).toContain("安装插件");
        expect(dialog.textContent).toContain("example.new");
        expect(dialog.textContent).toContain("1.0.0");
        expect(dialog.textContent).toContain("插件能访问你的全部作品和这台电脑");
        click("[data-plugin-confirm-dialog] [data-alert-cancel]");
        await confirmGone();
        expect(fake.calls.some((call) => call.startsWith("install"))).toBe(false);

        // 取消之后再提交同一个来源（输入框还留着文字）。
        await openInstall();
        expect(pathInput().value).toBe("/plugins/new");
        q("#nbook-plugins-install-form")!.dispatchEvent(new Event("submit", {bubbles: true, cancelable: true}));
        await flushPromises();
        await confirmShown();
        click("[data-plugin-confirm-dialog] [data-alert-confirm]");
        await flushPromises();
        await confirmGone();
        expect(fake.calls).toContain("install /plugins/new");
        expect(row("example.new").getAttribute("data-plugin-status")).toBe("pending");
        // 展开新装的插件在框收起（`closed`）之后。
        await vi.waitFor(() => expect(openId()).toBe("example.new"));
        await flushPromises();
        expect(detail().querySelector("[data-plugin-pending=install]")?.textContent).toContain("重启后安装");
        await openInstall();
        expect(pathInput().value).toBe("");
    });

    it("来源为空时只把焦点放进输入框，不取得", async () => {
        const fake = registry([BUILTIN]);
        await open(fake.client);
        await submitSource("  ");
        expect(fake.calls.some((call) => call.startsWith("stage"))).toBe(false);
        expect(document.activeElement).toBe(pathInput());
    });

    it("获取中：提交按钮换成“正在获取…”，状态行写来源；点它放弃获取，输入保留、没有确认框、不预览", async () => {
        const fake = registry([BUILTIN]);
        await open(fake.client);
        const settle = fake.holdNext("stage");
        await submitSource("acme/nbook-tts");
        expect(q("[data-plugin-staging]")?.getAttribute("aria-busy")).toBe("true");
        expect(q("[data-plugin-staging-status]")?.textContent).toContain("acme/nbook-tts");
        expect(q("[data-plugin-install]")).toBeNull();
        expect(disabled(pathInput())).toBe(true);
        // 获取中“取消”页脚按钮的文字是“取消获取”，也是放弃获取而不是关框。
        expect(q("[data-plugin-install-close]")?.textContent).toContain("取消获取");
        click("[data-plugin-staging]");
        await flushPromises();
        expect(q("[data-plugin-staging]")).toBeNull();
        expect(q("[data-plugin-install-dialog]")).not.toBeNull();
        expect(q("[data-plugin-confirm-dialog]")).toBeNull();
        expect(pathInput().value).toBe("acme/nbook-tts");
        expect(document.activeElement).toBe(pathInput());
        expect(q("[data-plugin-problem]")).toBeNull();
        expect(fake.calls.some((call) => call.startsWith("inspect"))).toBe(false);
        settle();
        await flushPromises();
        expect(q("[data-plugin-confirm-dialog]")).toBeNull();
    });

    it("取得之后预览时取消：已暂存的上传随之删掉", async () => {
        const fake = registry([BUILTIN]);
        const up = uploader();
        await open(fake.client, "zh-CN", null, up.client);
        fake.stageNext({upload: "staged-1", origin: github("new", "v1.0.0")});
        const settle = fake.holdNext("inspect");
        await submitSource("acme/new");
        expect(fake.calls).toContain("inspect upload:staged-1");
        click("[data-plugin-staging]");
        await flushPromises();
        settle();
        await flushPromises();
        expect(up.calls).toEqual(["discard staged-1"]);
        expect(q("[data-plugin-confirm-dialog]")).toBeNull();
    });

    it("取得失败：原因写在安装对话框里，来源码有自己的文字，限流写出恢复时刻", async () => {
        const fake = registry([BUILTIN]);
        await open(fake.client);
        fake.answerNext({ok: false, code: "source-not-found", detail: {detail: "没有 acme/missing"}}, "stage");
        await submitSource("acme/missing");
        expect(q("[data-plugin-install-dialog] [data-plugin-problem=source-not-found]")).not.toBeNull();
        expect(problemReason()).toBe("找不到这个仓库、Release、标签或包说明");
        expect(problemLines()).toEqual([]);
        fake.answerNext({ok: false, code: "rate-limited", detail: {detail: "限流", retryAt: "2026-12-09T10:00:00.000Z"}}, "stage");
        await submitSource("acme/missing");
        expect(q("[data-plugin-problem]")?.getAttribute("data-plugin-problem")).toBe("rate-limited");
        expect(problemReason()).toMatch(/后可再试$/u);
        // 页面一侧没有第二份失败说明。
        expect(qa("[data-plugin-problem]")).toHaveLength(1);
    });

    it("确认框写明来源：GitHub 来源与代码仓库、贡献摘要、发布者；本地路径安装没有提醒时没有“需要注意的变化”", async () => {
        const fake = registry([BUILTIN], {preview: {
            ...PREVIEW_FACTS, id: "example.new", version: "1.0.0", installed: null, relation: "install", blocked: [], unchecked: [],
            repository: "https://github.com/acme/new", origin: github("new", "v1.0.0"), contributes: {serverCode: true, browserCode: true, agentTools: 2, views: 1, skills: 0, profiles: 1, botPresets: 2},
        }});
        await open(fake.client);
        fake.stageNext({upload: "staged-1", origin: github("new", "v1.0.0")});
        await submitSource("acme/new");
        const dialog = await confirmShown();
        expect(dialog.querySelector("[data-plugin-confirm-origin-kind=github]")?.textContent).toContain("GitHub example/new，Release v1.0.0");
        expect(dialog.querySelector("[data-plugin-confirm-publisher]")?.textContent).toContain("发布者 example");
        expect(dialog.querySelector("[data-plugin-confirm-repository]")?.textContent).toContain("github.com/acme/new");
        expect(dialog.querySelector("[data-plugin-confirm-repository] a")?.getAttribute("href")).toBe("https://github.com/acme/new");
        expect(dialog.querySelector("[data-plugin-confirm-contributes]")?.textContent).toContain("服务端代码、浏览器代码、2 个 Agent 工具、1 个视图、1 个 Profile、2 个 bot 预设");
        expect(dialog.querySelector("[data-plugin-confirm-hint]")).toBeNull();
        expect(dialog.querySelector("[data-plugin-confirm-modified]")).toBeNull();
        expect(dialog.querySelector("[data-plugin-confirm-origin-changed]")).toBeNull();
        expect(dialog.querySelector("[data-plugin-confirm-added]")).toBeNull();
        expect(dialog.querySelector("[role=region]")).toBeNull();
    });

    it("本机路径盖住了 owner/repo 的写法：stage 交回的提示写在确认框的来源一行下面（真实路径：来源是路径，不是上传）；换一个来源再提交时不带上一次的提示", async () => {
        const fake = registry([BUILTIN]);
        await open(fake.client);
        fake.stageNext({path: "acme/new", origin: {kind: "local", path: "acme/new", file: false}, hint: "按本机路径取得；要装 GitHub 的 acme/new，写成完整地址"});
        await submitSource("acme/new");
        let dialog = await confirmShown();
        expect(fake.calls).toContain("inspect acme/new");
        expect(dialog.querySelector("[data-plugin-confirm-hint]")?.textContent).toBe("按本机路径取得；要装 GitHub 的 acme/new，写成完整地址");
        expect(dialog.querySelector("[data-plugin-preview-source]")).toBeNull();
        click("[data-plugin-confirm-dialog] [data-alert-cancel]");
        await confirmGone();
        await submitSource("/plugins/other");
        dialog = await confirmShown();
        expect(dialog.querySelector("[data-plugin-confirm-hint]")).toBeNull();
    });

    it("确认框的提醒行：来源变了、本地改动、仓库地址变了、新增服务端代码与工具各一行；降级、受阻与没核对的插件另有写法", async () => {
        const fake = registry([BUILTIN, fromGithub("hello", "1.0.0")], {preview: {
            ...PREVIEW_FACTS, id: "example.hello", version: "1.1.0", installed: "1.0.0", relation: "upgrade",
            repository: "https://github.com/other/hello", origin: {kind: "github", repo: "other/hello", tag: "v1.1.0", sha256: "1".repeat(64)}, originFrom: github("hello", "v1.0.0"),
            modified: true, repositoryChanged: true, previousRepository: "https://github.com/example/hello", addedContributions: {serverCode: true, agentTools: 3},
            blocked: [{plugin: "example.panel", entries: ["main"], reason: "provider-blocked"}, {plugin: "example.reader", entries: ["main", "ui"], reason: "version-mismatch", range: "^1.0.0"}],
            unchecked: ["example.broken"],
        }});
        await open(fake.client);
        await submitSource("/plugins/hello");
        const dialog = await confirmShown();
        expect(dialog.textContent).toContain("升级插件");
        expect(dialog.querySelector("[data-plugin-confirm-version]")?.textContent).toBe("1.0.0 → 1.1.0");
        // 来源与仓库变了：在原行上划掉原值，行尾是“变了”徽标。
        const originRow = dialog.querySelector("[data-plugin-confirm-origin]")!;
        expect(originRow.querySelector("[data-plugin-confirm-origin-was]")?.textContent).toBe("GitHub example/hello，Release v1.0.0");
        expect(originRow.textContent).toContain("GitHub other/hello，Release v1.1.0");
        expect(dialog.querySelector("[data-plugin-confirm-origin-changed]")?.textContent).toBe("变了");
        const repositoryRow = dialog.querySelector("[data-plugin-confirm-repository]")!;
        expect(repositoryRow.querySelector("s")?.textContent).toBe("github.com/example/hello");
        expect(repositoryRow.textContent).toContain("github.com/other/hello");
        expect(dialog.querySelector("[data-plugin-confirm-repository-changed]")?.textContent).toBe("变了");
        // 三层提醒：会丢东西的、能做的事变多了、重启后受阻，按这个顺序。
        expect(qa("[data-plugin-confirm-layer]").map((layer) => layer.getAttribute("data-plugin-confirm-layer"))).toEqual(["danger", "scope", "blocked"]);
        expect(qa("[data-plugin-confirm-layer]").map((layer) => layer.getAttribute("aria-label"))).toEqual(["会丢失改动的提醒", "权限范围的提醒", "受阻插件的提醒"]);
        expect(dialog.querySelector("[data-plugin-confirm-layer=danger] [data-plugin-confirm-modified]")?.textContent).toContain("会覆盖你在安装目录里的改动");
        expect(dialog.querySelector("[data-plugin-confirm-layer=scope] [data-plugin-confirm-added=server]")?.textContent).toContain("服务端代码");
        expect(dialog.querySelector("[data-plugin-confirm-layer=scope] [data-plugin-confirm-added=tools]")?.textContent).toContain("3 个 Agent 工具");
        expect(dialog.querySelector("[data-plugin-confirm-layer=blocked] [data-plugin-preview-blocked]")?.textContent).toContain("重启后 2 个插件受阻");
        expect(texts("[data-plugin-preview-blocked-item]")).toEqual(["example.panel（main）：依赖的插件不可用", "example.reader（main、ui）：要求版本 ^1.0.0"]);
        expect(dialog.querySelector("[data-plugin-confirm-layer=blocked] [data-plugin-preview-unchecked]")?.textContent).toContain("example.broken");
        expect(disabled(q("[data-plugin-confirm-dialog] [data-alert-confirm]"))).toBe(false);
        // 焦点在“取消”上：确认的是完全受信任的代码，不让回车直接确认。
        expect(document.activeElement).toBe(q("[data-plugin-confirm-dialog] [data-alert-cancel]"));
    });

    it("安装进行中：确认按钮显示进行中，Esc 与“取消”关不掉对话框；结算后关闭", async () => {
        const fake = registry([BUILTIN]);
        await open(fake.client);
        await submitSource("/plugins/new");
        await confirmShown();
        const settle = fake.holdNext();
        click("[data-plugin-confirm-dialog] [data-alert-confirm]");
        await flushPromises();
        expect(q("[data-plugin-confirm-dialog] [data-alert-confirm]")?.getAttribute("aria-busy")).toBe("true");
        expect(disabled(q("[data-plugin-confirm-dialog] [data-alert-cancel]"))).toBe(true);
        q("[data-plugin-confirm-dialog]")!.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await flushPromises();
        expect(q("[data-plugin-confirm-dialog]")).not.toBeNull();
        settle();
        await flushPromises();
        await confirmGone();
        expect(row("example.new")).not.toBeNull();
    });

    it("安装成功后重读列表期间：确认按钮保持进行中、取消停用，再点不发第二次安装；重读完成后框才关", async () => {
        const fake = registry([BUILTIN]);
        await open(fake.client);
        await submitSource("/plugins/new");
        await confirmShown();
        const settleList = fake.holdNextList();
        click("[data-plugin-confirm-dialog] [data-alert-confirm]");
        await flushPromises();
        // 安装已经成功，页面在等列表。
        expect(fake.calls.slice(-2)).toEqual(["install /plugins/new", "list"]);
        expect(q("[data-plugin-confirm-dialog] [data-alert-confirm]")?.getAttribute("aria-busy")).toBe("true");
        expect(disabled(q("[data-plugin-confirm-dialog] [data-alert-cancel]"))).toBe(true);
        click("[data-plugin-confirm-dialog] [data-alert-confirm]");
        await flushPromises();
        expect(fake.calls.filter((call) => call.startsWith("install"))).toEqual(["install /plugins/new"]);
        settleList();
        await flushPromises();
        await confirmGone();
        expect(fake.calls.filter((call) => call.startsWith("install"))).toEqual(["install /plugins/new"]);
        expect(row("example.new").getAttribute("data-plugin-status")).toBe("pending");
    });

    it("降级的确认框写出版本变化与数据提示", async () => {
        const fake = registry([BUILTIN, HELLO], {preview: {...PREVIEW_FACTS, id: "example.hello", version: "0.9.0", installed: "1.0.0", relation: "downgrade", blocked: [], unchecked: []}});
        await open(fake.client);
        await submitSource("/plugins/old");
        const dialog = await confirmShown();
        expect(dialog.textContent).toContain("降级插件");
        expect(dialog.querySelector("[data-plugin-confirm-version]")?.textContent).toBe("1.0.0 → 0.9.0");
        expect(dialog.querySelector("[data-plugin-confirm-downgrade]")?.textContent).toContain("新版本已迁移过的数据");
        expect(q("[data-plugin-confirm-dialog] [data-alert-confirm]")?.textContent).toContain("降级");
    });

    it("确认框没有需要留意的变化时不画提醒区；仓库地址变了而服务端没给原地址时没有可划的原值，徽标的悬停说明写“与已安装版本不同”；新版本没写地址时这一行仍画", async () => {
        const plain = registry([BUILTIN]);
        await open(plain.client);
        await submitSource("/plugins/plain");
        const first = await confirmShown();
        expect(qa("[data-plugin-confirm-layer]")).toHaveLength(0);
        expect(first.querySelector("[data-plugin-confirm-origin-changed]")).toBeNull();
        expect(first.querySelector("[data-plugin-confirm-repository-changed]")).toBeNull();
        click("[data-plugin-confirm-dialog] [data-alert-cancel]");
        await flushPromises();
        await confirmGone();
        mounted.splice(0).forEach((wrapper) => wrapper.unmount());

        const unknown = registry([BUILTIN, HELLO], {preview: {...PREVIEW_FACTS, id: "example.hello", version: "1.1.0", installed: "1.0.0", relation: "upgrade", repository: "https://github.com/other/hello", repositoryChanged: true, previousRepository: null, blocked: [], unchecked: []}});
        await open(unknown.client);
        await submitSource("/plugins/hello");
        const second = await confirmShown();
        expect(second.querySelector("[data-plugin-confirm-repository] s")).toBeNull();
        expect(second.querySelector("[data-plugin-confirm-repository-changed]")?.getAttribute("title")).toBe("与已安装版本不同");
        click("[data-plugin-confirm-dialog] [data-alert-cancel]");
        await flushPromises();
        await confirmGone();
        mounted.splice(0).forEach((wrapper) => wrapper.unmount());

        const removed = registry([BUILTIN, HELLO], {preview: {...PREVIEW_FACTS, id: "example.hello", version: "1.1.0", installed: "1.0.0", relation: "upgrade", repository: null, repositoryChanged: true, previousRepository: "https://github.com/example/hello", blocked: [], unchecked: []}});
        await open(removed.client);
        await submitSource("/plugins/hello");
        const third = await confirmShown();
        const row = third.querySelector("[data-plugin-confirm-repository]")!;
        expect(row.querySelector("s")?.textContent).toBe("github.com/example/hello");
        expect(row.textContent).toContain("新版本没写地址");
    });

    it("同版本换来源（same-content）的确认框写“更新插件的来源”，确认按钮是“更新来源”，不写降级提示；装成后写一句", async () => {
        const fake = registry([BUILTIN, HELLO], {preview: {...PREVIEW_FACTS, id: "example.hello", version: "1.0.0", installed: "1.0.0", relation: "same-content", blocked: [], unchecked: []}});
        await open(fake.client);
        await submitSource("/plugins/copy");
        const dialog = await confirmShown();
        expect(dialog.textContent).toContain("更新插件的来源");
        expect(dialog.textContent).toContain("不复制文件");
        expect(dialog.querySelector("[data-plugin-confirm-downgrade]")).toBeNull();
        expect(q("[data-plugin-confirm-dialog] [data-alert-confirm]")?.textContent).toContain("更新来源");
        click("[data-plugin-confirm-dialog] [data-alert-confirm]");
        await flushPromises();
        await vi.waitFor(() => expect(note()).toContain("已更新 example.hello 的来源记录"));
    });

    it("失败按码显示：清单无效带出错字段；只说原因的码不重复详情；不认识的码给通用文字与路由层的说明，全部写在安装对话框里", async () => {
        const fake = registry([BUILTIN]);
        await open(fake.client);
        fake.answerNext({ok: false, code: "manifest-invalid", detail: {detail: "清单有错误：name：必须是单个小写 id 段", problems: ["name：必须是单个小写 id 段"]}}, "inspect");
        await submitSource("/plugins/broken");
        expect(q("[data-plugin-problem]")?.getAttribute("data-plugin-problem")).toBe("manifest-invalid");
        // 出错字段本身就是原因，服务端那句不再重复。
        expect(qa("[data-plugin-problem] p").map((line) => line.textContent?.trim())).toEqual(["插件的清单无效", "name：必须是单个小写 id 段"]);
        const first = q("[data-plugin-problem] p");

        fake.answerNext({ok: false, code: "manifest-invalid", detail: {detail: "清单有错误：name：必须是单个小写 id 段", problems: ["name：必须是单个小写 id 段"]}}, "inspect");
        await submitSource("/plugins/broken");
        // 同一个失败再来一次：文字换成新节点，读屏会再播报一次。
        expect(q("[data-plugin-problem] p")).not.toBe(first);
        expect(q("[data-plugin-confirm-dialog]")).toBeNull();

        fake.answerNext({ok: false, code: "catalog-invalid", detail: {detail: "消息目录有错误：locales/en-US.json：title：……", problems: ["locales/en-US.json：title：值必须是字符串或嵌套的对象，这里是number"]}}, "inspect");
        await submitSource("/plugins/catalogs");
        expect(q("[data-plugin-problem]")?.getAttribute("data-plugin-problem")).toBe("catalog-invalid");
        expect([problemReason(), ...problemLines()]).toEqual(["插件的消息目录无效", "locales/en-US.json：title：值必须是字符串或嵌套的对象，这里是number"]);

        // 不带详情的码只显示码的文字一次（详情不重复一遍）。
        fake.answerNext({ok: false, code: "already-installed", detail: {detail: "example.hello@1.0.0 已安装或等待重启后切换"}}, "inspect");
        await submitSource("/plugins/again");
        expect(q("[data-plugin-problem]")?.textContent?.match(/已经安装/gu)).toHaveLength(1);

        // 路由层的码用宿主的文案，服务端详情是诊断原文，不列。
        fake.answerNext({ok: false, code: "denied", detail: "调用方没有权限"}, "inspect");
        await submitSource("/plugins/denied");
        expect([problemReason(), ...problemLines()]).toEqual(["没有权限执行这个操作"]);

        // 不认识的码（服务端比页面新）：宿主的中性文案附上码，列出服务端详情。
        fake.answerNext({ok: false, code: "quota-reached", detail: "too many plugins"}, "inspect");
        await submitSource("/plugins/quota");
        expect([problemReason(), ...problemLines()]).toEqual(["收到了无法识别的结果（quota-reached）", "too many plugins"]);
    });

    it("安装时失败：原因写在还开着的确认框里，不关框；列表过时的码写完原因后重读", async () => {
        const fake = registry([BUILTIN]);
        await open(fake.client);
        await submitSource("/plugins/new");
        await confirmShown();
        const before = fake.calls.filter((call) => call === "list").length;
        fake.answerNext({ok: false, code: "already-installed", detail: {detail: "example.new@1.0.0 已安装"}}, "install");
        click("[data-plugin-confirm-dialog] [data-alert-confirm]");
        await flushPromises();
        expect(q("[data-plugin-confirm-dialog]")?.textContent).toContain("这个版本已经安装");
        expect(fake.calls.filter((call) => call === "list").length).toBe(before + 1);
        expect(disabled(q("[data-plugin-confirm-dialog] [data-alert-confirm]"))).toBe(false);
    });

    it("结果未知：写出原因并重新读列表", async () => {
        const fake = registry([BUILTIN, HELLO]);
        await open(fake.client);
        const before = fake.calls.filter((call) => call === "list").length;
        fake.answerNext({ok: false, code: "unknown-outcome"});
        click("[data-plugin-toggle]");
        await flushPromises();
        expect(q("[data-plugin-problem]")?.textContent).toContain("不知道操作有没有完成");
        expect(fake.calls.filter((call) => call === "list").length).toBe(before + 1);
    });
});

describe("PluginsPage 的启停、固定与卸载", () => {
    it("进行中：正在操作的开关保持可用，别的写控件停用、不发起第二个写操作；结算后恢复", async () => {
        const fake = registry([BUILTIN, HELLO, {...HELLO, id: "example.other"}]);
        await open(fake.client);
        const settle = fake.holdNext();
        click("[data-plugin-toggle]");
        await flushPromises();
        expect(disabled(q("[data-plugin-toggle]"))).toBe(false);
        expect(disabled(q("[data-plugin-more]"))).toBe(true);
        expect(disabled(q("[data-plugins-install-open]"))).toBe(true);
        expect(disabled(q("[data-plugins-check]"))).toBe(true);
        click("[data-plugin-toggle]");
        expect(fake.calls.filter((call) => call.startsWith("disable") || call.startsWith("enable"))).toEqual(["disable example.hello"]);
        // 看别的插件不是写操作，仍可以展开；它的开关在这期间停用。
        await select("example.other");
        expect(openId()).toBe("example.other");
        expect(disabled(q("[data-plugin-toggle=\"example.other\"]"))).toBe(true);
        settle();
        await flushPromises();
        expect(row("example.hello").getAttribute("data-plugin-status")).toBe("pending");
        expect(disabled(q("[data-plugin-toggle=\"example.other\"]"))).toBe(false);
        await select("example.hello");
        expect(detail().querySelector("[data-plugin-pending=disable]")).not.toBeNull();
    });

    it("固定：菜单里“固定在此版本”，之后固定不是状态（行上没有标记）、只在详情的属性里写、菜单变成“取消固定”；取消固定后恢复", async () => {
        const fake = registry([BUILTIN, fromGithub("hello", "1.0.0", {update: updateInfo(null)})]);
        await openFirst(fake.client);
        expect(detail().querySelector("[data-plugin-pinned]")).toBeNull();
        await chooseMenu("data-plugin-pin");
        expect(fake.calls).toContain("setPinned example.hello true");
        expect(row("example.hello").getAttribute("data-plugin-status")).toBeNull();
        expect(q("[data-plugin-primary-badge]")).toBeNull();
        expect(detail().querySelector("[data-plugin-pinned]")?.textContent).toContain("固定在 1.0.0");
        expect(note()).toContain("已将 example.hello 固定在 1.0.0");
        // 结果以服务端为准：固定后重新读了列表。
        expect(fake.calls.at(-1)).toBe("list");

        await openMenu();
        expect(q("[data-plugin-pin]")).toBeNull();
        expect(q("[data-plugin-unpin]")).not.toBeNull();
        q("[data-plugin-unpin]")!.closest<HTMLElement>("[role=menuitem]")!.click();
        await flushPromises();
        expect(fake.calls).toContain("setPinned example.hello false");
        expect(detail().querySelector("[data-plugin-pinned]")).toBeNull();
        expect(row("example.hello").getAttribute("data-plugin-status")).toBeNull();
        expect(note()).toContain("已取消固定 example.hello");
    });

    it("本地来源的插件不能固定：菜单项停用", async () => {
        const fake = registry([BUILTIN, {...HELLO, origin: {kind: "local", path: "/work/hello", file: false}}]);
        await open(fake.client);
        const items = await openMenu();
        expect(items.find((item) => item.querySelector("[data-plugin-pin]") !== null)?.getAttribute("aria-disabled")).toBe("true");
    });

    it("卸载：确认框说明不能撤回，确认按钮是危险操作；之后这一行只剩“重启后卸载”、没有开关与菜单，焦点在这一行上", async () => {
        const fake = registry([BUILTIN, HELLO, {...HELLO, id: "example.next"}]);
        await open(fake.client);
        await chooseMenu("data-plugin-uninstall");
        const dialog = q("[data-plugin-uninstall-dialog]")!;
        expect(dialog.textContent).toContain("重启之前不能撤回");
        expect(q("[data-plugin-uninstall-dialog] [data-alert-confirm]")?.className).toContain("danger");
        click("[data-plugin-uninstall-dialog] [data-alert-confirm]");
        await flushPromises();
        expect(row("example.hello").getAttribute("data-plugin-status")).toBe("pending");
        // 卸载框收起（`closed`）之后焦点才到这一行。
        await vi.waitFor(() => expect(document.activeElement).toBe(row("example.hello")));
        await select("example.hello");
        expect(detail().querySelector("[data-plugin-pending=uninstall]")).not.toBeNull();
        expect(q("[data-plugin-toggle=\"example.hello\"]")).toBeNull();
        expect(q("[data-plugin-more=\"example.hello\"]")).toBeNull();
    });

    it("卸载失败、重读的列表里这个插件已经不在了：取消后焦点到“安装…”，不落到 body", async () => {
        const fake = registry([BUILTIN, HELLO]);
        await open(fake.client);
        await chooseMenu("data-plugin-uninstall");
        fake.answerNext({ok: false, code: "not-installed"});
        fake.setPlugins([BUILTIN]);
        click("[data-plugin-uninstall-dialog] [data-alert-confirm]");
        await flushPromises();
        expect(rowIds()).toEqual([]);
        click("[data-plugin-uninstall-dialog] [data-alert-cancel]");
        await vi.waitFor(() => expect(document.activeElement).toBe(q("[data-plugins-install-open]")));
    });

    it("卸载失败、重读的列表里这一行已在卸载中：原因写在框里，取消后焦点到这一行，不落到 body", async () => {
        const fake = registry([BUILTIN, HELLO]);
        await open(fake.client);
        await chooseMenu("data-plugin-uninstall");
        fake.answerNext({ok: false, code: "uninstall-pending"});
        fake.failNextList({ok: true, value: {checkedAt: null, safeMode: false, restart: {available: true}, plugins: [BUILTIN, {...HELLO, state: "uninstalling", pending: [{kind: "uninstall"}]}]}});
        click("[data-plugin-uninstall-dialog] [data-alert-confirm]");
        await flushPromises();
        // 失败原因写在还开着的确认框里；重读的列表里这一行已没有操作。
        expect(q("[data-plugin-uninstall-dialog] [data-alert-failure]")?.textContent).toContain("插件正在卸载");
        expect(q("[data-plugin-problem]")).toBeNull();
        expect(q("[data-plugin-more]")).toBeNull();
        click("[data-plugin-uninstall-dialog] [data-alert-cancel]");
        await vi.waitFor(() => expect(document.activeElement).toBe(row("example.hello")));
    });

    it("读取列表失败：原位显示原因与重试，没有市场与安装入口，两项设置照样能改；重试成功后焦点到“安装…”", async () => {
        const fake = registry([BUILTIN]);
        fake.failNextList({ok: false, code: "registry-failed", detail: {detail: "插件登记表不是合法 JSON"}});
        const wrapper = await open(fake.client);
        expect(wrapper.find("[data-plugins-page]").attributes("data-plugins-state")).toBe("failed");
        expect(q("[data-plugins-market-entry]")).toBeNull();
        expect(q("[data-plugins-install-open]")).toBeNull();
        expect(q(`[data-settings-row="${autoCheckSetting.key}"]`)).not.toBeNull();
        expect(q("[data-plugin-mirrors]")).not.toBeNull();
        expect(q("[data-plugins-load-failure]")?.textContent).not.toContain("插件登记表不是合法 JSON");
        click("[data-plugins-load-failure] [data-failure-detail-toggle]");
        await flushPromises();
        expect(q("[data-plugins-load-failure] [data-failure-detail-text]")?.textContent).toBe("插件登记表不是合法 JSON");
        // 再失败一次：焦点到新的“重试”；成功后到“安装…”。
        fake.failNextList({ok: false, code: "registry-failed", detail: {detail: "插件登记表不是合法 JSON"}});
        click("[data-plugins-retry]");
        await flushPromises();
        expect(document.activeElement?.hasAttribute("data-plugins-retry")).toBe(true);
        click("[data-plugins-retry]");
        await flushPromises();
        expect(wrapper.find("[data-plugins-page]").attributes("data-plugins-state")).toBe("ready");
        expect(document.activeElement).toBe(q("[data-plugins-install-open]"));
    });

    it("读取中：根标 loading，加载区域 aria-busy，带名称的进行中指示", async () => {
        const fake = registry([BUILTIN]);
        fake.hangNextList();
        const wrapper = await open(fake.client);
        expect(wrapper.find("[data-plugins-page]").attributes("data-plugins-state")).toBe("loading");
        expect(q("[aria-busy=true] [role=status]")?.getAttribute("aria-label")).toBe("正在读取插件…");
    });
});

describe("PluginsPage 的检查更新与更新", () => {
    it("现在检查：进行中按钮写“正在检查”、别的写控件停用；完成后写上次检查的时刻与结果；没有可检查的（全部固定）也更新时刻", async () => {
        const fake = registry([BUILTIN, fromGithub("hello", "1.0.0", {pinned: true})]);
        await open(fake.client);
        expect(q("[data-plugins-checked-at]")?.textContent).toBe("还没检查过");
        expect(q("[data-plugins-update-all]")).toBeNull();
        const settle = fake.holdNext("checkUpdates");
        click("[data-plugins-check]");
        await flushPromises();
        expect(q("[data-plugins-check]")?.textContent).toContain("正在检查");
        expect(disabled(q("[data-plugins-install-open]"))).toBe(true);
        settle();
        await flushPromises();
        expect(q("[data-plugins-check]")?.textContent).toContain("现在检查");
        expect(q("[data-plugins-checked-at]")?.textContent).toMatch(/\d{1,2}:\d{2}/u);
        expect(note()).toContain("检查完成，都是最新兼容版本");
        // 检查之后重读了列表。
        expect(fake.calls.slice(-2)).toEqual(["checkUpdates", "list"]);
    });

    it("检查到可更新：行上标“可更新”、出现“全部更新”（哪怕只有一个）并写个数；详情的“更新”区写版本与检查时刻", async () => {
        const fake = registry([BUILTIN, fromGithub("hello", "1.0.0", {update: updateInfo(null)}), fromGithub("other", "2.0.0", {update: updateInfo(null)})]);
        await openFirst(fake.client);
        fake.willFind("example.hello", updateInfo("1.1.0"));
        click("[data-plugins-check]");
        await flushPromises();
        expect(row("example.hello").getAttribute("data-plugin-status")).toBe("update");
        expect(row("example.other").getAttribute("data-plugin-status")).toBeNull();
        expect(q("[data-plugins-update-all]")?.textContent).toContain("全部更新");
        expect(q("[data-plugins-updates]")?.textContent).toContain("1 个插件能更新");
        expect(note()).toContain("检查完成，1 个可更新");
        expect(detail().querySelector("[data-plugin-update=\"1.1.0\"]")?.textContent).toContain("当前 1.0.0");
        expect(detail().querySelector("[data-plugin-update=\"1.1.0\"]")?.textContent).toContain("上次检查：");
    });

    it("详情的贡献摘要写 bot 预设；没有这个键（旧包说明）与显式写 0 的插件不写", async () => {
        const base = {serverCode: true, browserCode: false, agentTools: 0, views: 0, skills: 0, profiles: 1} as const;
        const fake = registry([BUILTIN, fromGithub("persona", "1.0.0", {contributes: {...base, botPresets: 2}}), fromGithub("plain", "1.0.0", {contributes: base}), fromGithub("zero", "1.0.0", {contributes: {...base, botPresets: 0}})]);
        await open(fake.client);
        await select("example.persona");
        expect(detail().querySelector("[data-plugin-contributes]")?.textContent).toBe("服务端代码、1 个 Profile、2 个 bot 预设");
        await select("example.plain");
        expect(detail().querySelector("[data-plugin-contributes]")?.textContent).toBe("服务端代码、1 个 Profile");
        await select("example.zero");
        expect(detail().querySelector("[data-plugin-contributes]")?.textContent).toBe("服务端代码、1 个 Profile");
    });

    it("详情的来源区：安装来源、仓库链接、发布者、固定状态与贡献摘要；本地来源写不参与检查更新", async () => {
        const fake = registry([BUILTIN, fromGithub("hello", "1.0.0"), {...HELLO, id: "example.local", origin: {kind: "local", path: "/work/local/dist", file: false}}]);
        await openFirst(fake.client);
        expect(detail().getAttribute("data-plugin-source")).toBe("third-party");
        expect(detail().querySelector("[data-plugin-origin=github]")?.textContent).toContain("GitHub example/hello，Release v1.0.0");
        expect(detail().querySelector("[data-plugin-repository-link]")?.getAttribute("href")).toBe("https://github.com/example/hello");
        expect(detail().querySelector("[data-plugin-publisher]")?.textContent).toContain("example");
        expect(detail().querySelector("[data-plugin-contributes]")?.textContent).toBe("浏览器代码、1 个视图");
        expect(detail().querySelector("[data-plugin-pinned]")).toBeNull();
        await select("example.local");
        expect(detail().querySelector("[data-plugin-origin=local]")?.textContent).toContain("文件夹 /work/local/dist");
        expect(detail().textContent).toContain("本地来源，不参与检查更新");
    });

    it("检查失败：详情写失败原因与检查时刻、有“重试”；条目标“检查失败”；只有不兼容的新版本时写要求更新的 NeuroBook", async () => {
        const fake = registry([
            BUILTIN,
            fromGithub("hello", "1.0.0", {update: updateInfo(null, {error: {code: "source-unreachable", detail: "连不上 github.com"}})}),
            fromGithub("future", "1.0.0", {update: updateInfo(null, {newestIncompatible: "3.0.0"})}),
            fromGithub("odd", "1.0.0", {update: updateInfo(null, {error: {code: "weird", detail: "?"}})}),
        ]);
        await openFirst(fake.client);
        expect(row("example.hello").getAttribute("data-plugin-status")).toBe("check-failed");
        expect(detail().querySelector("[data-plugin-update-error=source-unreachable]")?.textContent).toContain("连不上来源");
        expect(detail().querySelector("[data-plugin-update-error]")?.textContent).toContain("上次检查：");
        click("[data-plugin-retry-check]");
        await flushPromises();
        expect(fake.calls).toContain("checkUpdates");

        await select("example.future");
        expect(row("example.future").getAttribute("data-plugin-status")).toBe("incompatible");
        expect(detail().querySelector("[data-plugin-incompatible=\"3.0.0\"]")?.textContent).toContain("3.0.0 要求更新的 NeuroBook");
        expect(q("[data-plugins-update-all]")).toBeNull();
        // 不认识的检查失败码：写“没有成功（码）”，不丢掉信息。
        await select("example.odd");
        expect(detail().querySelector("[data-plugin-update-error=weird]")?.textContent).toContain("检查更新没有成功（weird）");
    });

    it("更新单个插件：没有提醒时直接装、不弹确认框；装完详情是“重启后升级到”", async () => {
        const fake = registry([BUILTIN, fromGithub("hello", "1.0.0", {update: updateInfo("1.1.0")})]);
        await openFirst(fake.client);
        const settle = fake.holdNext("install");
        click("[data-plugin-update-run]");
        await flushPromises();
        // 进行中：按钮转圈，别的写控件停用。
        expect(q("[data-plugin-update-run]")?.textContent).toContain("正在更新…");
        expect(disabled(q("[data-plugins-install-open]"))).toBe(true);
        settle();
        await flushPromises();
        expect(fake.calls.filter((call) => /^(stageUpdate|inspect|install)/u.test(call))).toEqual(["stageUpdate example.hello", "inspect upload:staged:example.hello", "install upload:staged:example.hello"]);
        expect(q("[data-plugin-confirm-dialog]")).toBeNull();
        expect(row("example.hello").getAttribute("data-plugin-status")).toBe("pending");
        expect(detail().querySelector("[data-plugin-pending=upgrade]")?.textContent).toContain("重启后升级到 1.1.0");
        // 目标版本换了，上次的检查结果作废：不再有“更新”一行。
        expect(detail().querySelector("[data-plugin-update]")).toBeNull();
    });

    it("更新单个插件时有需要留意的变化：停在确认框（按钮写“升级”），确认后装；取消则删掉暂存的上传", async () => {
        const fake = registry([BUILTIN, fromGithub("hello", "1.0.0", {update: updateInfo("1.1.0")})], {previews: {"example.hello": {modified: true}}});
        const up = uploader();
        await openFirst(fake.client, "zh-CN", null, up.client);
        click("[data-plugin-update-run]");
        await flushPromises();
        const dialog = await confirmShown();
        expect(dialog.querySelector("[data-plugin-confirm-modified]")).not.toBeNull();
        expect(q("[data-plugin-confirm-dialog] [data-alert-confirm]")?.textContent).toContain("升级");
        expect(q("[data-plugin-confirm-pause]")).toBeNull();
        expect(fake.calls.some((call) => call.startsWith("install"))).toBe(false);
        click("[data-plugin-confirm-dialog] [data-alert-cancel]");
        await confirmGone();
        expect(up.calls).toEqual(["discard staged:example.hello"]);

        click("[data-plugin-update-run]");
        await flushPromises();
        await confirmShown();
        click("[data-plugin-confirm-dialog] [data-alert-confirm]");
        await flushPromises();
        await confirmGone();
        expect(fake.calls).toContain("install upload:staged:example.hello");
        expect(row("example.hello").getAttribute("data-plugin-status")).toBe("pending");
    });

    it("更新时服务端说已是最新：写一句，重读列表", async () => {
        const fake = registry([BUILTIN, fromGithub("hello", "1.0.0", {update: updateInfo("1.1.0")})]);
        await openFirst(fake.client);
        // 页面里的检查结果过时了：服务端重新求值后没有更新的版本。
        fake.answerNext({ok: true, value: {upToDate: true}}, "stageUpdate");
        click("[data-plugin-update-run]");
        await flushPromises();
        expect(note()).toContain("example.hello 已是最新兼容版本");
        expect(fake.calls.at(-1)).toBe("list");
    });

    it("更新失败：原因写在页面的失败说明区，不弹确认框", async () => {
        const fake = registry([BUILTIN, fromGithub("hello", "1.0.0", {update: updateInfo("1.1.0")})]);
        await openFirst(fake.client);
        fake.answerNext({ok: false, code: "source-unreachable", detail: {detail: "连不上"}}, "stageUpdate");
        click("[data-plugin-update-run]");
        await flushPromises();
        expect(q("[data-plugin-problem]")?.getAttribute("data-plugin-problem")).toBe("source-unreachable");
        expect(problemReason()).toContain("连不上来源");
        expect(q("[data-plugin-confirm-dialog]")).toBeNull();
    });

    it("全部更新：没有提醒的逐个直接装，装完写共几个", async () => {
        const fake = registry([BUILTIN, fromGithub("hello", "1.0.0", {update: updateInfo("1.1.0")}), fromGithub("notes", "0.2.0", {update: updateInfo("0.3.0")}), fromGithub("fresh", "1.0.0", {update: updateInfo(null)})]);
        await open(fake.client);
        expect(q("[data-plugins-updates]")?.textContent).toContain("2 个插件能更新");
        click("[data-plugins-update-all]");
        await flushPromises();
        expect(fake.calls.filter((call) => call.startsWith("install"))).toEqual(["install upload:staged:example.hello", "install upload:staged:example.notes"]);
        expect(q("[data-plugin-confirm-dialog]")).toBeNull();
        expect(note()).toContain("已完成全部更新（共 2 个）");
        expect(q("[data-plugins-update-all]")).toBeNull();
    });

    it("全部更新在要确认的插件处暂停：确认框写进度，“升级”后接着更新其余的", async () => {
        const fake = registry(
            [BUILTIN, fromGithub("a", "1.0.0", {update: updateInfo("1.1.0")}), fromGithub("b", "1.0.0", {update: updateInfo("1.1.0")}), fromGithub("c", "1.0.0", {update: updateInfo("1.1.0")})],
            {previews: {"example.b": {modified: true}}},
        );
        await open(fake.client);
        click("[data-plugins-update-all]");
        await flushPromises();
        const dialog = await confirmShown();
        // 停下的是 b：a 已自动更新，c 在后面；展开的是 b。
        expect(openId()).toBe("example.b");
        expect(dialog.querySelector("[data-plugin-confirm-modified]")).not.toBeNull();
        expect(q("[data-plugin-confirm-pause]")?.textContent).toBe("已自动更新 1 个；升级后继续更新其余 1 个");
        expect(fake.calls.filter((call) => call.startsWith("install"))).toEqual(["install upload:staged:example.a"]);
        // 停在确认框时“全部更新”不在转，没有别的写操作在进行。
        expect(disabled(q("[data-plugins-update-all]"))).toBe(false);

        click("[data-plugin-confirm-dialog] [data-alert-confirm]");
        await flushPromises();
        await vi.waitFor(() => expect(fake.calls.filter((call) => call.startsWith("install"))).toEqual(["install upload:staged:example.a", "install upload:staged:example.b", "install upload:staged:example.c"]));
        await vi.waitFor(() => expect(note()).toContain("已完成全部更新（共 3 个）"));
        expect(q("[data-plugin-confirm-dialog]")).toBeNull();
    });

    it("全部更新暂停后“取消”：停止，其余保持原版本，删掉暂停那个暂存的上传，写一句", async () => {
        const fake = registry(
            [BUILTIN, fromGithub("a", "1.0.0", {update: updateInfo("1.1.0")}), fromGithub("b", "1.0.0", {update: updateInfo("1.1.0")}), fromGithub("c", "1.0.0", {update: updateInfo("1.1.0")})],
            {previews: {"example.a": {modified: true}}},
        );
        const up = uploader();
        await open(fake.client, "zh-CN", null, up.client);
        click("[data-plugins-update-all]");
        await flushPromises();
        await confirmShown();
        expect(q("[data-plugin-confirm-pause]")?.textContent).toBe("升级后继续更新其余 2 个；取消则停止");
        click("[data-plugin-confirm-dialog] [data-alert-cancel]");
        await confirmGone();
        await vi.waitFor(() => expect(note()).toContain("已停止全部更新，其余 2 个保持原版本"));
        expect(fake.calls.some((call) => call.startsWith("install"))).toBe(false);
        expect(up.calls).toEqual(["discard staged:example.a"]);
        // 其余的仍是可更新，“全部更新”还在、可以再点。
        expect(q("[data-plugins-updates]")?.textContent).toContain("3 个插件能更新");
        expect(disabled(q("[data-plugins-update-all]"))).toBe(false);
    });

    it("英文界面：全部更新暂停与停止的进度按其余插件的个数分单复数", async () => {
        for (const [others, paused, stopped] of [
            [1, "After upgrading, the other plugin continues; cancel stops here", "Update all stopped; the other plugin keeps its version"],
            [2, "After upgrading, the other 2 plugins continue; cancel stops here", "Update all stopped; the other 2 plugins keep their versions"],
        ] as const) {
            const names = ["b", "c"].slice(0, others);
            const fake = registry([BUILTIN, fromGithub("a", "1.0.0", {update: updateInfo("1.1.0")}), ...names.map((name) => fromGithub(name, "1.0.0", {update: updateInfo("1.1.0")}))], {previews: {"example.a": {modified: true}}});
            const wrapper = await open(fake.client, "en-US");
            click("[data-plugins-update-all]");
            await flushPromises();
            await confirmShown();
            expect(q("[data-plugin-confirm-pause]")?.textContent).toBe(paused);
            click("[data-plugin-confirm-dialog] [data-alert-cancel]");
            await confirmGone();
            await vi.waitFor(() => expect(note()).toContain(stopped));
            wrapper.unmount();
            mounted.splice(mounted.indexOf(wrapper), 1);
            document.body.innerHTML = "";
        }
    });

    it("页面离开时全部更新停下：取得之后才到的暂存上传删掉，不再预览与安装；预览途中离开则只删一次", async () => {
        for (const held of ["stageUpdate", "inspect"] as const) {
            const fake = registry([BUILTIN, fromGithub("a", "1.0.0", {update: updateInfo("1.1.0")}), fromGithub("b", "1.0.0", {update: updateInfo("1.1.0")})]);
            const up = uploader();
            const wrapper = await open(fake.client, "zh-CN", null, up.client);
            const settle = fake.holdNext(held);
            click("[data-plugins-update-all]");
            await flushPromises();
            wrapper.unmount();
            mounted.splice(mounted.indexOf(wrapper), 1);
            settle();
            await flushPromises();
            expect(fake.calls.filter((call) => call.startsWith("install"))).toEqual([]);
            expect(fake.calls.filter((call) => call.startsWith("stageUpdate"))).toEqual(["stageUpdate example.a"]);
            expect(up.calls).toEqual(["discard staged:example.a keepalive"]);
            document.body.innerHTML = "";
        }
    });

    it("全部更新途中某个失败：停下，原因写在失败说明区，其余不再更新", async () => {
        const fake = registry([BUILTIN, fromGithub("a", "1.0.0", {update: updateInfo("1.1.0")}), fromGithub("b", "1.0.0", {update: updateInfo("1.1.0")}), fromGithub("c", "1.0.0", {update: updateInfo("1.1.0")})]);
        await open(fake.client);
        fake.answerNext({ok: true, value: {upToDate: false, upload: "staged:example.a", origin: github("a", "v1.1.0")}}, "stageUpdate");
        fake.answerNext({ok: false, code: "source-unreachable", detail: {detail: "连不上"}}, "stageUpdate");
        click("[data-plugins-update-all]");
        await flushPromises();
        expect(fake.calls.filter((call) => call.startsWith("install"))).toEqual(["install upload:staged:example.a"]);
        expect(fake.calls.filter((call) => call.startsWith("stageUpdate"))).toHaveLength(2);
        expect(q("[data-plugin-problem]")?.getAttribute("data-plugin-problem")).toBe("source-unreachable");
        expect(openId()).toBe("example.b");
        expect(disabled(q("[data-plugins-update-all]"))).toBe(false);
    });
});

describe("PluginsPage 里的市场一层", () => {
    it("点“市场”换成市场，窗口的标题区写“市场”、能返回；返回后焦点回到“市场”按钮，展开的那一行还展开着", async () => {
        const chrome = createPageChrome(ref(true));
        const wrapper = mount(PluginsPage, {
            props: {registry: registry([BUILTIN, HELLO]).client, markets: NO_MARKETS, settings: preferences.settings, context: preferences.context, locale: "zh-CN"},
            attachTo: document.body,
            global: {provide: {...provideText(testTextPort("zh-CN", CATALOGS)), [SETTINGS_PAGE_CHROME as symbol]: chrome}},
        });
        mounted.push(wrapper);
        await flushPromises();
        await select("example.hello");
        expect(chrome.titleClaim.value).toBeNull();

        click("[data-plugins-market-entry]");
        await flushPromises();
        expect(q("[data-plugin-market-page]")).not.toBeNull();
        expect(q("[data-plugins-list]")).toBeNull();
        expect(chrome.titleClaim.value?.title).toBe("市场");
        // 返回在窗口的标题区，页面里不另画一个。
        expect(q("[data-plugins-market-back]")).toBeNull();

        chrome.titleClaim.value!.back();
        await flushPromises();
        expect(chrome.titleClaim.value).toBeNull();
        expect(document.activeElement).toBe(q("[data-plugins-market-entry]"));
        expect(openId()).toBe("example.hello");
    });

    it("市场开着时离开这一页：标题区的替换随之撤销", async () => {
        const chrome = createPageChrome(ref(true));
        const wrapper = mount(PluginsPage, {
            props: {registry: registry([BUILTIN]).client, markets: NO_MARKETS, settings: preferences.settings, context: preferences.context, locale: "zh-CN"},
            attachTo: document.body,
            global: {provide: {...provideText(testTextPort("zh-CN", CATALOGS)), [SETTINGS_PAGE_CHROME as symbol]: chrome}},
        });
        await flushPromises();
        click("[data-plugins-market-entry]");
        await flushPromises();
        expect(chrome.titleClaim.value).not.toBeNull();
        wrapper.unmount();
        expect(chrome.titleClaim.value).toBeNull();
    });
});

describe("PluginsPage 的两项设置", () => {
    const mirrorRows = (): HTMLElement[] => qa("[data-plugin-mirror]");
    const box = (index: number, side: "from" | "to"): HTMLInputElement => {
        const root = mirrorRows()[index]!.querySelector<HTMLElement>(`[data-plugin-mirror-${side}]`)!;
        return (root.tagName === "INPUT" ? root : root.querySelector("input")) as HTMLInputElement;
    };
    const fill = async (index: number, side: "from" | "to", value: string): Promise<void> => {
        const input = box(index, side);
        input.focus();
        input.value = value;
        input.dispatchEvent(new Event("input", {bubbles: true}));
        await flushPromises();
    };
    const enter = async (index: number, side: "from" | "to"): Promise<void> => {
        key(box(index, side), "Enter");
        await flushPromises();
    };
    const saved = (): unknown => preferences.settings.get(mirrorsSetting);

    it("每天检查一次：开关写进用户层", async () => {
        await open(registry([BUILTIN]).client);
        const toggle = q(`[data-settings-row="${autoCheckSetting.key}"] [role=switch]`)!;
        expect(toggle.getAttribute("aria-checked")).toBe("true");
        toggle.click();
        await flushPromises();
        expect(preferences.settings.get(autoCheckSetting)).toBe(false);
    });

    it("加一条镜像：两格都填好才写进去；只填一格时说明还不算数，不写", async () => {
        await open(registry([BUILTIN]).client);
        click("[data-plugin-mirror-add]");
        await flushPromises();
        await fill(0, "from", "https://github.com/");
        await enter(0, "from");
        expect(q("[data-plugin-mirrors]")?.textContent).toContain("两格都填上才会用");
        expect(saved()).toEqual([]);
        await fill(0, "to", "https://mirror.example/github/");
        await enter(0, "to");
        expect(saved()).toEqual([{from: "https://github.com/", to: "https://mirror.example/github/"}]);
        expect(q("[data-plugin-mirrors]")?.textContent).not.toContain("两格都填上才会用");
    });

    it("换成的地址不是 https（内网以外的 http）：写出原因，原来的值不动；去掉一条就少一条", async () => {
        preferences.dispose();
        preferences = createPluginsSettings({[mirrorsSetting.key]: [{from: "https://a.example/", to: "https://m.example/a/"}, {from: "https://b.example/", to: "https://m.example/b/"}]});
        await open(registry([BUILTIN]).client);
        expect(mirrorRows()).toHaveLength(2);
        await fill(1, "to", "ftp://m.example/b/");
        await enter(1, "to");
        expect(q("[data-plugin-mirrors]")?.textContent).toContain("换成的地址要以 https:// 开头");
        expect(saved()).toEqual([{from: "https://a.example/", to: "https://m.example/a/"}, {from: "https://b.example/", to: "https://m.example/b/"}]);
        mirrorRows()[1]!.querySelector<HTMLElement>("[data-plugin-mirror-remove]")!.click();
        await flushPromises();
        expect(saved()).toEqual([{from: "https://a.example/", to: "https://m.example/a/"}]);
    });
});

/** 拖入、选出的文件夹（plugin-install 输出 11）：上传客户端是替身，记下调用。 */
describe("PluginsPage 的文件夹上传", () => {
    type Tree = {readonly [name: string]: string | Tree};
    const fileEntry = (name: string, content: string) => ({isFile: true, isDirectory: false, name, file: (success: (file: File) => void) => success(new File([content], name))});
    function directory(name: string, tree: Tree): unknown {
        const children = Object.entries(tree).map(([child, value]) => (typeof value === "string" ? fileEntry(child, value) : directory(child, value)));
        return {
            isFile: false,
            isDirectory: true,
            name,
            createReader: () => {
                let done = false;
                return {readEntries: (success: (entries: unknown[]) => void) => (done ? success([]) : ((done = true), success(children)))};
            },
        };
    }

    /** 在这个元素上派发一个拖放事件，`dataTransfer` 是替身；交回事件，用来看有没有被 `preventDefault`。 */
    function drag(target: Element | Window, type: string, entries: unknown[] = [], types: string[] = ["Files"], related: EventTarget | null = null): Event {
        const event = Object.assign(new Event(type, {bubbles: true, cancelable: true}), {
            dataTransfer: {types, dropEffect: "none", items: entries.map((entry) => ({kind: "file", webkitGetAsEntry: () => entry, getAsFile: () => ((entry as {isFile: boolean}).isFile ? new File(["PK"], (entry as {name: string}).name) : null)}))},
            relatedTarget: related,
        });
        target.dispatchEvent(event);
        return event;
    }

    const PLUGIN = {"package.json": "{}", dist: {"index.js": "1"}, node_modules: {dep: {"a.js": "x"}}};
    const root = (): Element => q("[data-plugins-page]")!;

    async function drop(entries: unknown[]): Promise<void> {
        drag(root(), "drop", entries);
        await flushPromises();
    }

    it("没有给上传客户端（Lab、测试）：对话框里没有“选择文件夹”，拖入不被接管", async () => {
        await open(registry([BUILTIN]).client);
        await openInstall();
        expect(q("[data-plugin-choose-folder]")).toBeNull();
        expect(drag(root(), "dragover").defaultPrevented).toBe(false);
        expect(drag(root(), "drop", [directory("plugin", PLUGIN)]).defaultPrevented).toBe(false);
    });

    it("拖着文件经过：覆盖层出现、允许复制；离开页面收起；页面内部元素的拖动（没有 Files）不理", async () => {
        await open(registry([BUILTIN]).client, "zh-CN", null, uploader().client);
        expect(drag(root(), "dragover", [], ["text/plain"]).defaultPrevented).toBe(false);
        expect(q("[data-plugin-drop]")).toBeNull();
        const over = drag(root(), "dragover");
        await flushPromises();
        expect(over.defaultPrevented).toBe(true);
        expect((over as unknown as {dataTransfer: {dropEffect: string}}).dataTransfer.dropEffect).toBe("copy");
        expect(q("[data-plugin-drop]")?.textContent).toContain("松开以安装插件");
        // 在页面内部从一个子元素移到另一个：不收起；离开页面（relatedTarget 为空）才收起。
        drag(root(), "dragleave", [], ["Files"], q("[data-plugins-list]"));
        await flushPromises();
        expect(q("[data-plugin-drop]")).not.toBeNull();
        drag(root(), "dragleave");
        await flushPromises();
        expect(q("[data-plugin-drop]")).toBeNull();
    });

    it("拖入文件夹：不带 node_modules 上传，对上传的文件夹预览，确认框写“拖入的文件夹”与文件数；确认后装上传的，页面不再删它", async () => {
        const fake = registry([BUILTIN]);
        const up = uploader();
        await open(fake.client, "zh-CN", null, up.client);
        await drop([directory("plugin", PLUGIN)]);
        expect(up.calls).toEqual(["upload plugin dist/index.js,package.json"]);
        expect(fake.calls).toEqual(["list", `inspect upload:${UPLOAD_ID}`]);
        const dialog = await confirmShown();
        expect(dialog.textContent).toContain("安装插件");
        expect(dialog.querySelector("[data-plugin-preview-source]")?.textContent).toBe("拖入的文件夹 plugin（2 个文件，1 KiB）");

        click("[data-plugin-confirm-dialog] [data-alert-confirm]");
        await flushPromises();
        expect(fake.calls).toContain(`install upload:${UPLOAD_ID}`);
        expect(up.calls.filter((call) => call.startsWith("discard"))).toEqual([]);
        await confirmGone();
        expect(row("example.new")).not.toBeNull();
    });

    it("拖入单个 .nbook.zip：按只有一个文件的上传交给服务端解包，不做文件夹的清单与撞名检查；确认框的来源写“拖入的插件包”，确认后装上传的", async () => {
        const fake = registry([BUILTIN]);
        const up = uploader();
        await open(fake.client, "zh-CN", null, up.client);
        await drop([fileEntry("hello-1.0.0.nbook.zip", "PK")]);
        expect(up.calls).toEqual(["upload hello-1.0.0.nbook.zip hello-1.0.0.nbook.zip"]);
        expect(fake.calls).toEqual(["list", `inspect upload:${UPLOAD_ID}`]);
        await confirmShown();
        expect(q("[data-plugin-preview-source]")?.textContent).toBe("拖入的插件包 hello-1.0.0.nbook.zip（1 个文件）");
        click("[data-plugin-confirm-dialog] [data-alert-confirm]");
        await flushPromises();
        expect(fake.calls).toContain(`install upload:${UPLOAD_ID}`);
        expect(up.calls.filter((call) => call.startsWith("discard"))).toEqual([]);
    });

    it("包不合格：服务端的 package-invalid 写出原因与详情，不开确认框", async () => {
        const fake = registry([BUILTIN]);
        const up = uploader();
        await open(fake.client, "zh-CN", null, up.client);
        up.answerNext({ok: false, code: "package-invalid", detail: "插件包里的路径不合格：../evil.txt"});
        await drop([fileEntry("bad.nbook.zip", "PK")]);
        expect(q("[data-plugin-confirm-dialog]")).toBeNull();
        expect(problemReason()).toBe("这个插件包不合格，没有安装");
        expect(problemLines()).toEqual(["插件包里的路径不合格：../evil.txt"]);
        expect(fake.calls).toEqual(["list"]);
    });

    it("取消预览：删掉页面上传的文件夹；预览失败也删，原因按失败码写；上传失效（path-rejected）写“已经失效”，不是“路径不能用”", async () => {
        const fake = registry([BUILTIN]);
        const up = uploader();
        await open(fake.client, "zh-CN", null, up.client);
        await drop([directory("plugin", PLUGIN)]);
        await confirmShown();
        click("[data-plugin-confirm-dialog] [data-alert-cancel]");
        await flushPromises();
        expect(up.calls.at(-1)).toBe(`discard ${UPLOAD_ID}`);
        await confirmGone();

        fake.answerNext({ok: false, code: "manifest-invalid", detail: {detail: "清单有错", problems: ["name：必填"]}}, "inspect");
        await drop([directory("plugin", PLUGIN)]);
        expect(up.calls.at(-1)).toBe(`discard ${UPLOAD_ID}`);
        expect(q("[data-plugin-confirm-dialog]")).toBeNull();
        expect(problemReason()).toBe("插件的清单无效");

        fake.answerNext({ok: false, code: "path-rejected", detail: {detail: "上传已失效，重新拖入文件夹"}}, "inspect");
        await drop([directory("plugin", PLUGIN)]);
        expect(problemReason()).toBe("上传的文件夹已经失效，重新选择或拖入");
    });

    it("上传失败：按失败码写原因、不开确认框、没有残留的上传可删（服务端已删）", async () => {
        const fake = registry([BUILTIN]);
        const up = uploader();
        await open(fake.client, "zh-CN", null, up.client);
        up.answerNext({ok: false, code: "upload-path-invalid", detail: "路径里不能有 .."});
        await drop([directory("plugin", PLUGIN)]);
        expect(problemReason()).toBe("文件夹里有不能上传的文件名");
        expect(problemLines()).toEqual(["路径里不能有 .."]);
        expect(q("[data-plugin-confirm-dialog]")).toBeNull();
        expect(fake.calls).toEqual(["list"]);
        expect(up.calls.filter((call) => call.startsWith("discard"))).toEqual([]);
        up.answerNext({ok: false, code: "unreachable", detail: ""});
        await drop([directory("plugin", PLUGIN)]);
        expect(problemReason()).toBe("读取或上传没有完成");
    });

    it("上传之前就拒绝并说明：单个文件、压缩包、多个条目、没有 package.json、多拖了一层；都不上传", async () => {
        const up = uploader();
        await open(registry([BUILTIN]).client, "zh-CN", null, up.client);
        const cases: Array<[unknown[], string]> = [
            [[fileEntry("a.txt", "x")], "拖入一个插件文件夹"],
            [[fileEntry("plugin.zip", "x")], "先解压，再拖入解出的文件夹"],
            [[directory("a", PLUGIN), directory("b", PLUGIN)], "拖入一个插件文件夹"],
            [[], "拖入一个插件文件夹"],
            [[directory("plugin", {"readme.md": "x"})], "这个文件夹的根目录没有 package.json，不像是构建好的插件"],
            [[directory("outer", {"my-plugin": {"package.json": "{}", "a.js": "1"}, "notes.txt": "n"})], "插件好像在 my-plugin 里，选它或把它拖进来"],
        ];
        for (const [entries, expected] of cases) {
            await drop(entries);
            expect([expected, problemReason()]).toEqual([expected, expected]);
        }
        expect(up.calls).toEqual([]);
    });

    it("上传中、预览或确认框开着时再拖入：提示正在处理上一个文件夹，不发第二个上传", async () => {
        const up = uploader();
        await open(registry([BUILTIN]).client, "zh-CN", null, up.client);
        const settle = up.holdNext();
        drag(root(), "drop", [directory("plugin", PLUGIN)]);
        await flushPromises();
        expect(q("[data-plugin-upload-progress]")?.textContent).toContain("正在上传");
        // 上传中“选择文件夹”保持可聚焦（键盘用户不丢焦点），只是不响应：用 `aria-disabled`，不是 `disabled`。
        expect(q("[data-plugin-choose-folder]")?.getAttribute("aria-disabled")).toBe("true");
        expect(disabled(q("[data-plugin-choose-folder]"))).toBe(false);
        await drop([directory("plugin", PLUGIN)]);
        expect(problemReason()).toBe("正在处理上一个文件夹");
        settle();
        await flushPromises();
        // 预览开着：同样不收。
        await confirmShown();
        await drop([directory("plugin", PLUGIN)]);
        expect(problemReason()).toBe("正在处理上一个文件夹");
        expect(up.calls.filter((call) => call.startsWith("upload"))).toHaveLength(1);
    });

    it("松手落在页面以外（确认框遮罩等）：窗口兜底拦下默认动作、不让页面被导航走，并提示拖到内容区；不是文件的拖动不管", async () => {
        const up = uploader();
        const wrapper = await open(registry([BUILTIN]).client, "zh-CN", null, up.client);
        const outside = document.createElement("div");
        document.body.append(outside);
        expect(drag(outside, "dragover").defaultPrevented).toBe(true);
        expect(drag(outside, "drop", [directory("plugin", PLUGIN)]).defaultPrevented).toBe(true);
        await flushPromises();
        expect(problemReason()).toBe("拖到插件页的内容区");
        expect(up.calls).toEqual([]);
        expect(drag(outside, "drop", [], ["text/plain"]).defaultPrevented).toBe(false);
        // 页面卸载后窗口上不再有兜底。
        wrapper.unmount();
        mounted.splice(mounted.indexOf(wrapper), 1);
        expect(drag(outside, "drop", [directory("plugin", PLUGIN)]).defaultPrevented).toBe(false);
    });

    it("页面离开：还没交给安装的上传用 keepalive 删掉；已经发出安装请求的上传页面不删（服务端在安装结束时删）", async () => {
        const up = uploader();
        const fake = registry([BUILTIN]);
        const first = await open(fake.client, "zh-CN", null, up.client);
        await drop([directory("plugin", PLUGIN)]);
        first.unmount();
        mounted.splice(mounted.indexOf(first), 1);
        expect(up.calls.at(-1)).toBe(`discard ${UPLOAD_ID} keepalive`);

        const second = await open(fake.client, "zh-CN", null, up.client);
        await drop([directory("plugin", PLUGIN)]);
        await confirmShown();
        const settle = fake.holdNext("install");
        click("[data-plugin-confirm-dialog] [data-alert-confirm]");
        await flushPromises();
        const before = up.calls.length;
        second.unmount();
        mounted.splice(mounted.indexOf(second), 1);
        settle();
        await flushPromises();
        expect(up.calls.slice(before)).toEqual([]);
    });

    it("“选择文件夹”：选出的文件走同一条路（相对路径来自 webkitRelativePath，node_modules 不收）", async () => {
        const up = uploader();
        await open(registry([BUILTIN]).client, "zh-CN", null, up.client);
        await openInstall();
        const input = q<HTMLInputElement>("[data-plugin-folder-input]")!;
        expect(input.hasAttribute("webkitdirectory")).toBe(true);
        const picked = (relative: string): File => Object.defineProperty(new File(["x"], relative.split("/").pop()!), "webkitRelativePath", {value: relative});
        Object.defineProperty(input, "files", {configurable: true, value: [picked("plugin/package.json"), picked("plugin/dist/index.js"), picked("plugin/node_modules/dep/a.js")]});
        input.dispatchEvent(new Event("change", {bubbles: true}));
        await flushPromises();
        expect(up.calls).toEqual(["upload plugin dist/index.js,package.json"]);
        await confirmShown();
    });

    it("设置窗口里页面根以外的位置（侧栏、列表下面的空白）也是落点；窗口以外才提示拖到插件页", async () => {
        const up = uploader();
        const region = document.createElement("div");
        region.setAttribute("data-settings-window", "");
        const mountPoint = document.createElement("div");
        const sidebar = document.createElement("aside");
        region.append(sidebar, mountPoint);
        document.body.append(region);
        await open(registry([BUILTIN]).client, "zh-CN", null, up.client, mountPoint);
        const over = drag(sidebar, "dragover");
        await flushPromises();
        expect(over.defaultPrevented).toBe(true);
        expect((over as unknown as {dataTransfer: {dropEffect: string}}).dataTransfer.dropEffect).toBe("copy");
        expect(q("[data-plugin-drop]")).not.toBeNull();
        drag(sidebar, "drop", [directory("plugin", PLUGIN)]);
        await flushPromises();
        expect(up.calls).toEqual(["upload plugin dist/index.js,package.json"]);
        // 窗口以外：不安装，拖动的效果是不允许。
        const outside = document.createElement("div");
        document.body.append(outside);
        const outsideOver = drag(outside, "dragover");
        expect((outsideOver as unknown as {dataTransfer: {dropEffect: string}}).dataTransfer.dropEffect).toBe("none");
        await flushPromises();
        expect(q("[data-plugin-drop]")).toBeNull();
    });

    it("收集或上传途中页面卸载：上传到了的用 keepalive 删掉，不再预览、不再往页面里写", async () => {
        const up = uploader();
        const fake = registry([BUILTIN]);
        const wrapper = await open(fake.client, "zh-CN", null, up.client);
        const settle = up.holdNext();
        drag(root(), "drop", [directory("plugin", PLUGIN)]);
        await flushPromises();
        wrapper.unmount();
        mounted.splice(mounted.indexOf(wrapper), 1);
        settle();
        await flushPromises();
        expect(up.calls.at(-1)).toBe(`discard ${UPLOAD_ID} keepalive`);
        expect(fake.calls).toEqual(["list"]);
    });

    it("选出的文件夹是空的：说明没有清单，不是什么反应都没有；同一批里撞名的路径在上传之前就拒绝", async () => {
        const up = uploader();
        await open(registry([BUILTIN]).client, "zh-CN", null, up.client);
        await openInstall();
        const input = q<HTMLInputElement>("[data-plugin-folder-input]")!;
        Object.defineProperty(input, "files", {configurable: true, value: []});
        input.dispatchEvent(new Event("change", {bubbles: true}));
        await flushPromises();
        expect(problemReason()).toBe("这个文件夹的根目录没有 package.json，不像是构建好的插件");

        await drop([directory("plugin", {"package.json": "{}", "Index.js": "1", "index.js": "2"})]);
        expect(problemReason()).toBe("文件夹里有不能上传的文件名");
        expect(problemLines().join("\n")).toContain("index.js");
        expect(up.calls).toEqual([]);
    });
});

describe("PluginsPage 的现在重启（plugin-install 输出 12）", () => {
    const PENDING: PluginListEntry = {...HELLO, state: "disabled", pending: [{kind: "disable"}]};
    const restartButton = (): HTMLButtonElement | null => q<HTMLButtonElement>("[data-plugins-restart-now]");
    const WORK = {ok: false as const, code: "work-running", detail: {work: {items: [{plugin: "nbook.agent", project: null, text: "Agent 会话“改第三章”正在回答"}, {plugin: "nbook.agent", project: "月光", text: "检查《月光》"}], failed: [{plugin: null, project: "旧稿"}]}}};
    const dialogButton = (label: string): HTMLButtonElement => [...document.querySelectorAll<HTMLButtonElement>("[role=alertdialog] button")].find((button) => button.textContent?.trim() === label)!;

    it("按钮只在有待生效变化且服务端可重启时出现：没有待生效变化、没有托管者、安全模式都没有", async () => {
        await open(registry([BUILTIN, PENDING]).client);
        expect(restartButton()?.textContent).toContain("现在重启");
        expect(q("[data-plugins-restart]")?.textContent).toContain("1 处改动，重启后生效");
        for (const wrapper of mounted.splice(0)) wrapper.unmount();

        await open(registry([BUILTIN, HELLO]).client);
        expect(q("[data-plugins-restart]")).toBeNull();
        for (const wrapper of mounted.splice(0)) wrapper.unmount();

        await open(registry([BUILTIN, PENDING], {restart: {available: false, reason: "not-supervised"}}).client);
        expect(restartButton()).toBeNull();
        expect(q("[data-plugins-restart]")?.textContent).toContain("1 处改动，重启后生效");
        for (const wrapper of mounted.splice(0)) wrapper.unmount();

        await open(registry([BUILTIN, PENDING], {safeMode: true}).client);
        expect(restartButton()).toBeNull();
        expect(q("[data-plugins-safe-mode]")).not.toBeNull();
    });

    it("安装成功后出现按钮", async () => {
        await open(registry([BUILTIN]).client);
        expect(restartButton()).toBeNull();
        await submitSource("/plugins/new");
        await confirmShown();
        click("[data-plugin-confirm-dialog] [data-alert-confirm]");
        await flushPromises();
        expect(restartButton()).not.toBeNull();
    });

    it("点“现在重启”：先不带 force 请求；成功后写“正在重启”、按钮停用，别的写控件也停用", async () => {
        const fake = registry([BUILTIN, PENDING]);
        await open(fake.client);
        const settle = fake.holdNext();
        restartButton()!.click();
        await flushPromises();
        expect(fake.calls.at(-1)).toBe("restart force=false");
        expect(restartButton()?.getAttribute("aria-busy")).toBe("true");
        expect(restartButton()?.hasAttribute("data-plugins-restarting")).toBe(false);
        settle();
        await flushPromises();
        expect(restartButton()?.hasAttribute("data-plugins-restarting")).toBe(true);
        expect(disabled(restartButton())).toBe(true);
        // 屏幕阅读器经 live region 得到“正在重启”；焦点在这一行上，不落到被停用的按钮或 body。
        const status = q("[data-plugins-restart] [role=status]");
        expect(status?.textContent).toBe("正在重启");
        expect(document.activeElement).toBe(status);
        expect(disabled(q("[data-plugin-toggle]"))).toBe(true);
        expect(disabled(q("[data-plugins-install-open]"))).toBe(true);
        expect(q("[role=alertdialog]")).toBeNull();
        expect(fake.calls.filter((call) => call.startsWith("restart"))).toEqual(["restart force=false"]);
    });

    it("有在跑的工作：确认框列出工作、焦点在“取消”；取消不再发请求；“仍然重启”带 force", async () => {
        const fake = registry([BUILTIN, PENDING]);
        await open(fake.client);
        fake.answerNext(WORK);
        restartButton()!.click();
        await flushPromises();
        expect(texts("[data-plugins-restart-work] li")).toEqual(["Agent 会话“改第三章”正在回答", "月光：检查《月光》", "项目“旧稿”的工作没有取到"]);
        expect(document.activeElement?.hasAttribute("data-alert-cancel")).toBe(true);
        expect(restartButton()?.textContent).toContain("现在重启");

        dialogButton("取消").click();
        await flushPromises();
        expect(q("[role=alertdialog]")).toBeNull();
        expect(fake.calls.filter((call) => call.startsWith("restart"))).toEqual(["restart force=false"]);
        expect(disabled(restartButton())).toBe(false);

        fake.answerNext(WORK);
        restartButton()!.click();
        await flushPromises();
        const settle = fake.holdNext();
        dialogButton("仍然重启").click();
        await flushPromises();
        expect(fake.calls.at(-1)).toBe("restart force=true");
        expect(q("[role=alertdialog]")).not.toBeNull();
        settle();
        await flushPromises();
        expect(q("[role=alertdialog]")).toBeNull();
        expect(restartButton()?.hasAttribute("data-plugins-restarting")).toBe(true);
        // 确认框关闭、焦点栈释放之后焦点才放到“正在重启”那句（`closed`）：框把焦点还给停用的按钮不算数。
        await vi.waitFor(() => expect(document.activeElement).toBe(q("[data-plugins-restart] [role=status]")));
    });

    it("确认框的列表：文字相同的两项各占一行；取不到的工作写显示名，列表里没有的插件才写 id，两样都没有时写通用的话", async () => {
        const fake = registry([BUILTIN, PENDING, {...HELLO, id: "example.named", displayName: "你好插件"}]);
        await open(fake.client);
        const item = (text: string) => ({plugin: "nbook.agent", project: null, text});
        fake.answerNext({ok: false, code: "work-running", detail: {work: {items: [item("同一项"), item("同一项")], failed: [{plugin: "example.named", project: null}, {plugin: "example.gone", project: null}, {plugin: null, project: null}]}}});
        restartButton()!.click();
        await flushPromises();
        expect(texts("[data-plugins-restart-work] li")).toEqual(["同一项", "同一项", "你好插件 的工作没有取到", "example.gone 的工作没有取到", "有些工作没有取到"]);
    });

    it("服务端说不能重启（页面状态过期）：写出原因，重读列表，按钮随之收起；别的失败给页内错误提示", async () => {
        const fake = registry([BUILTIN, PENDING]);
        await open(fake.client);
        // 服务端的托管者在页面打开之后没了：被拒之后重读的列表说不能重启。
        fake.setRestart({available: false, reason: "not-supervised"});
        fake.answerNext({ok: false, code: "restart-unavailable", detail: {detail: "服务端现在不能重启"}});
        restartButton()!.click();
        await flushPromises();
        expect(q("[data-plugin-problem]")?.getAttribute("data-plugin-problem")).toBe("restart-unavailable");
        expect(q(".plugins-page__problem-reason")?.textContent).toContain("现在不能重启");
        expect(fake.calls.at(-1)).toBe("list");
        expect(restartButton()).toBeNull();
        expect(q("[data-plugins-restart]")?.textContent).toContain("1 处改动，重启后生效");
    });

    it("别的失败：给页内错误提示，按钮恢复、仍可再点", async () => {
        const fake = registry([BUILTIN, PENDING]);
        await open(fake.client);

        fake.answerNext({ok: false, code: "timeout"});
        restartButton()!.click();
        await flushPromises();
        expect(q("[data-plugin-problem]")?.getAttribute("data-plugin-problem")).toBe("timeout");
        expect(disabled(restartButton())).toBe(false);
    });
});

describe("PluginsPage 的外部链接（plugin-sources 输出 22 到 24、场景 12）", () => {
    const LINK = "nbook://install?source=github%3Aexample%2Fhello%401.0.0";
    const CANONICAL = "github:example/hello@1.0.0";

    /** 带 `focus` 挂载：`takeFocus` 只交一次（同设置窗口的合同），记下取走的次数与忙时的通知次数。 */
    async function openWithLink(client: Registry, link: string | null, extra: {readonly notifyBusy?: boolean} = {}) {
        const port = testTextPort("zh-CN", CATALOGS);
        let pending = link;
        const taken: Array<string | null> = [];
        const busyNotices: number[] = [];
        const wrapper = mount(PluginsPage, {
            props: {
                registry: client, markets: NO_MARKETS, settings: preferences.settings, context: preferences.context, locale: "zh-CN", windowPlugins: null, folderUpload: null,
                focus: link,
                takeFocus: () => {
                    const value = pending;
                    pending = null;
                    taken.push(value);
                    return value;
                },
                ...(extra.notifyBusy === true ? {notifyBusy: () => void busyNotices.push(1)} : {}),
            },
            attachTo: document.body,
            global: {provide: provideText(port)},
        });
        mounted.push(wrapper);
        await flushPromises();
        return {wrapper, taken, busyNotices};
    }

    it("安装链接：打开安装框并预填规范写法，写明来自外部链接，焦点放在“取消”；不暂存、不预览、不安装", async () => {
        const fake = registry([BUILTIN]);
        const {taken} = await openWithLink(fake.client, LINK);
        await vi.waitFor(() => expect(q("[data-plugin-install-dialog]")).not.toBeNull());
        expect(taken).toEqual([LINK]);
        expect(pathInput().value).toBe(CANONICAL);
        expect(q("[data-plugin-install-link]")?.textContent).toContain("来自外部链接");
        await vi.waitFor(() => expect(document.activeElement).toBe(q("[data-plugin-install-close]")));
        // 预填之后要用户点了才联网：服务端只收到读列表的那一次。
        expect(fake.calls).toEqual(["list"]);
    });

    it("用户改了来源，来自外部链接的提示仍在（说的是这个框由外部链接打开）；之后正常提交走原来的流程", async () => {
        const fake = registry([BUILTIN]);
        await openWithLink(fake.client, LINK);
        await vi.waitFor(() => expect(q("[data-plugin-install-link]")).not.toBeNull());
        await typeSource("/plugins/new");
        expect(q("[data-plugin-install-link]")).not.toBeNull();
        q("#nbook-plugins-install-form")!.dispatchEvent(new Event("submit", {bubbles: true, cancelable: true}));
        await flushPromises();
        await confirmShown();
        expect(fake.calls).toEqual(["list", "stage /plugins/new", "inspect /plugins/new"]);
    });

    it("取消之后再手动打开安装框：是空框，没有来自外部链接的提示（被拒绝的来源不能留在回车就联网的输入框里）", async () => {
        const fake = registry([BUILTIN]);
        await openWithLink(fake.client, LINK);
        await vi.waitFor(() => expect(q("[data-plugin-install-dialog]")).not.toBeNull());
        click("[data-plugin-install-close]");
        await vi.waitFor(() => expect(q("[data-plugin-install-dialog]")).toBeNull());
        await openInstall();
        expect(q("[data-plugin-install-link]")).toBeNull();
        expect(pathInput().value).toBe("");
        expect(document.activeElement).toBe(pathInput());
    });

    it("链接预填后用户改过来源再取消：同样是空框（手动输入的与链接预填的一并清掉，同市场的添加框）", async () => {
        const fake = registry([BUILTIN]);
        await openWithLink(fake.client, LINK);
        await vi.waitFor(() => expect(q("[data-plugin-install-dialog]")).not.toBeNull());
        await typeSource("/plugins/mine");
        click("[data-plugin-install-close]");
        await vi.waitFor(() => expect(q("[data-plugin-install-dialog]")).toBeNull());
        await openInstall();
        expect(pathInput().value).toBe("");
        expect(q("[data-plugin-install-link]")).toBeNull();
    });

    const UNACCEPTABLE: ReadonlyArray<readonly [string, string]> = [
        ["本地路径", "nbook://install?source=%2Fplugins%2Fhello"],
        ["带片段", `${LINK}#x`],
        ["重复参数", `${LINK}&source=o/r`],
        ["不是 nbook 链接", "https://example.com/"],
        ["普通文字（别的调用方给的 focus）", "plugin-detail"],
    ];
    for (const [name, link] of UNACCEPTABLE) {
        it(`页面不信 focus：${name}按没有处理，不开安装框`, async () => {
            const fake = registry([BUILTIN]);
            const {taken} = await openWithLink(fake.client, link);
            expect(taken).toEqual([link]);
            expect(q("[data-plugin-install-dialog]")).toBeNull();
            expect(fake.calls).toEqual(["list"]);
        });
    }

    it("列表还没读到时先不取：读到之后才取走并预填（读失败时链接留着，重试成功后再接）", async () => {
        const fake = registry([BUILTIN]);
        fake.failNextList({ok: false, code: "registry-failed"});
        const {taken} = await openWithLink(fake.client, LINK);
        expect(taken).toEqual([]);
        expect(q("[data-plugin-install-dialog]")).toBeNull();
        click("[data-plugins-retry]");
        await flushPromises();
        await vi.waitFor(() => expect(q("[data-plugin-install-dialog]")).not.toBeNull());
        expect(taken).toEqual([LINK]);
        expect(pathInput().value).toBe(CANONICAL);
    });

    it("页面已打开时来的链接（设置窗口已开）：focus 变化后同样预填", async () => {
        const fake = registry([BUILTIN]);
        const {wrapper, taken} = await openWithLink(fake.client, null);
        expect(q("[data-plugin-install-dialog]")).toBeNull();
        let pending: string | null = LINK;
        await wrapper.setProps({focus: LINK, takeFocus: () => {
            const value = pending;
            pending = null;
            taken.push(value);
            return value;
        }});
        await vi.waitFor(() => expect(q("[data-plugin-install-dialog]")).not.toBeNull());
        expect(pathInput().value).toBe(CANONICAL);
    });

    describe("页面正忙时丢弃并发通知（输出 24）", () => {
        it("获取中：不改输入框，不另起获取，发一条忙的通知", async () => {
            const fake = registry([BUILTIN]);
            const settle = fake.holdNext("stage");
            const {wrapper, busyNotices} = await openWithLink(fake.client, null, {notifyBusy: true});
            await submitSource("acme/nbook-tts");
            expect(q("[data-plugin-staging]")).not.toBeNull();
            let pending: string | null = LINK;
            await wrapper.setProps({focus: LINK, takeFocus: () => {
                const value = pending;
                pending = null;
                return value;
            }});
            await flushPromises();
            expect(busyNotices).toEqual([1]);
            expect(pathInput().value).toBe("acme/nbook-tts");
            expect(q("[data-plugin-install-link]")).toBeNull();
            expect(fake.calls).toEqual(["list", "stage acme/nbook-tts"]);
            settle();
            await flushPromises();
        });

        it("更新进行中（没有对话框开着）：同样丢弃并通知，不开安装框", async () => {
            const fake = registry([BUILTIN, fromGithub("hello", "1.0.0", {update: updateInfo("1.1.0")})]);
            const settle = fake.holdNext("install");
            const {wrapper, busyNotices} = await openWithLink(fake.client, null, {notifyBusy: true});
            await select("example.hello");
            click("[data-plugin-update-run]");
            await flushPromises();
            expect(q("[data-plugin-update-run]")?.textContent).toContain("正在更新…");
            let pending: string | null = LINK;
            await wrapper.setProps({focus: LINK, takeFocus: () => {
                const value = pending;
                pending = null;
                return value;
            }});
            await flushPromises();
            expect(busyNotices).toEqual([1]);
            expect(q("[data-plugin-install-dialog]")).toBeNull();
            settle();
            await flushPromises();
        });

        it("确认框开着：不换掉确认的内容，没有通知服务时写在页面里", async () => {
            const fake = registry([BUILTIN]);
            const {wrapper} = await openWithLink(fake.client, null);
            await submitSource("/plugins/new");
            const dialog = await confirmShown();
            let pending: string | null = LINK;
            await wrapper.setProps({focus: LINK, takeFocus: () => {
                const value = pending;
                pending = null;
                return value;
            }});
            await flushPromises();
            expect(q("[data-plugin-confirm-dialog]")).toBe(dialog);
            expect(dialog.textContent).toContain("example.new");
            expect(note()).toContain("正在处理别的插件操作");
            expect(fake.calls.some((call) => call.startsWith("install"))).toBe(false);
        });

        it("安装框开着且里面已有输入：不覆盖用户写的字", async () => {
            const fake = registry([BUILTIN]);
            const {wrapper, busyNotices} = await openWithLink(fake.client, null, {notifyBusy: true});
            await openInstall();
            await typeSource("acme/mine");
            let pending: string | null = LINK;
            await wrapper.setProps({focus: LINK, takeFocus: () => {
                const value = pending;
                pending = null;
                return value;
            }});
            await flushPromises();
            expect(busyNotices).toEqual([1]);
            expect(pathInput().value).toBe("acme/mine");
            expect(q("[data-plugin-install-link]")).toBeNull();
        });

        it("安装框开着但里面是空的：照常预填，不算忙", async () => {
            const fake = registry([BUILTIN]);
            const {wrapper, busyNotices} = await openWithLink(fake.client, null, {notifyBusy: true});
            await openInstall();
            let pending: string | null = LINK;
            await wrapper.setProps({focus: LINK, takeFocus: () => {
                const value = pending;
                pending = null;
                return value;
            }});
            await flushPromises();
            expect(busyNotices).toEqual([]);
            expect(pathInput().value).toBe(CANONICAL);
            expect(q("[data-plugin-install-link]")).not.toBeNull();
            await vi.waitFor(() => expect(document.activeElement).toBe(q("[data-plugin-install-close]")));
        });
    });
});
