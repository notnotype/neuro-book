<script setup lang="ts">
/**
 * PluginsPage 的 Lab 场景：`nbook.plugins/registry` 的客户端是内存里的插件表，按场景摆出列表的各种状态。写操作照常改这张
 * 表并记进事件 tab；安装总是预览为首次安装 `example.new`（“pending”场景预览为升级、“downgrade”场景为降级、“blocked”场景
 * 为升级并列出重启后受阻的插件）。“restartable”“restart-unsupervised”“restart-work”三个场景摆出立即重启：可重启、没有托管者（没有按钮）、
 * 不带 force 的重启请求以 `work-running` 拒绝（确认后带 force 才通过）；重启成功后页面停在“正在重启”，Lab 里没有窗口替它重新加载。“write-failed”场景的写操作都以带出错字段的“清单无效”失败，“busy”场景的写操作永不结算。“problems”场景摆出显示名、说明、服务端与本窗口的问题。
 * “fetching”场景的 `stage` 永不结算（安装框里点“获取”看取得中）；“confirm-github”“confirm-modified”“confirm-origin-changed”三个场景摆出确认框里 GitHub 来源、
 * 本地改动与来源变了的提醒行；“has-update”“pinned”“check-failed”“update-all-paused”四个场景摆出检查更新的各种结果（“update-all-paused”点“全部更新”会在要确认的那个插件处暂停）。
 * “market-*”六个场景摆出市场页：`markets` 的客户端也是内存里的市场表与插件表，场景一挂载就替用户点开“市场”（“market-add”
 * 再点开“添加市场”）；“banned”场景摆出被市场封禁的已安装插件。刷新在“market-stale”场景里总是失败（保留旧副本），其余场景按“已更新”结算。
 * 场景名带 `-english` 的是同一场景的英文界面。
 *
 * 页面的文字来自注入的翻译端口，而 Lab 窗口的端口跟着窗口的界面语言：这里另建一个宿主引擎、登记本插件的目录，语言跟着场景的
 * `locale` 属性（属性只管列表的连接，两者要一致），只注入给场景里的页面。
 */
import {computed, onBeforeUnmount, onMounted, ref, watch} from "vue";

import type {InstallPreview, Origin, PluginListEntry, PluginMarkets, PluginProblem, PluginsRegistry} from "nbook/plugins/plugins/shared/contracts";
import {marketWarningRef} from "nbook/plugins/plugins/shared/market-warning";
import type {MarketSearchItem, MarketStatusWire, RefreshResultWire} from "nbook/plugin-platform/shared/market-types";
import PluginsPage from "nbook/plugins/plugins/web/components/PluginsPage.vue";
import type {FolderUploadClient} from "nbook/plugins/plugins/web/folder-upload";
import {createPluginsSettings} from "nbook/plugins/plugins/web/lab/plugins-settings";
import {mirrorsSetting} from "nbook/plugins/plugins/shared/settings";
import {pluginsCatalogs} from "nbook/plugins/plugins/web/text";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import {provideHostText} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {type LabFixtureProps, useLabEventSink, useLabSubject} from "nbook/plugins/lab/web/scene-kit";

const props = defineProps<LabFixtureProps>();
const record = useLabEventSink();
const subject = useLabSubject<typeof PluginsPage>(() => props.input, []);

const BUILTIN: PluginListEntry[] = ["nbook.commands", "nbook.editor", "nbook.explorer", "nbook.plugins", "nbook.settings", "nbook.workbench"]
    .map((id) => ({id, version: "0.1.0", source: "builtin", state: "enabled", pending: [], notLoaded: null, displayName: null, description: null, problems: []}));
const third = (id: string, version: string, extra: Partial<PluginListEntry> = {}): PluginListEntry => ({id, version, source: "third-party", state: "enabled", pending: [], notLoaded: null, displayName: null, description: null, problems: [], ...extra});

/** 检查更新场景里“上次检查”的时刻与各插件的检查结果。 */
const CHECKED_AT = Date.UTC(2026, 11, 9, 9, 30);
const github = (name: string, tag: string): Origin => ({kind: "github", repo: `example/${name}`, tag, sha256: "0".repeat(64)});
const CONTRIBUTES = {serverCode: false, browserCode: true, agentTools: 0, views: 1, skills: 0, profiles: 0} as const;
const updateInfo = (latest: string | null, extra: Partial<NonNullable<PluginListEntry["update"]>> = {}): NonNullable<PluginListEntry["update"]> => ({latest, newestIncompatible: null, checkedAt: CHECKED_AT, error: null, ...extra});
/** 从 GitHub 装的第三方插件：有发布者、仓库地址与贡献摘要，详情里才有这些行。 */
const fromGithub = (name: string, version: string, extra: Partial<PluginListEntry> = {}): PluginListEntry =>
    third(`example.${name}`, version, {origin: github(name, `v${version}`), publisher: "example", repository: `https://github.com/example/${name}`, contributes: CONTRIBUTES, update: null, ...extra});

/** “problems”场景里本窗口的问题：浏览器入口缺服务受阻。 */
const WINDOW_PROBLEMS: ReadonlyArray<PluginProblem> = [{kind: "entry-blocked", plugin: "example.daily-goal", entry: "browser", location: "browser", reason: "missing-service", key: "example.daily-goal/progress"}];

/** 重启三个场景共用：有待生效的变化才有“现在重启”。 */
const RESTART_PENDING: PluginListEntry[] = [
    third("example.hello", "1.0.0", {pending: [{kind: "upgrade", version: "1.1.0"}]}),
    third("example.notes-lite", "0.2.0", {pending: [{kind: "install"}]}),
];

/** “restart-work”场景里有在跑的工作：服务端自己的一项、项目里的一项，以及一个不应答的项目。 */
const RUNNING_WORK = {
    items: [{plugin: "nbook.agent", project: null, text: "Agent 会话“改第三章”正在回答"}, {plugin: "nbook.agent", project: "月光", text: "检查《月光》"}],
    failed: [{plugin: null, project: "旧稿"}],
};

/** 市场场景里第三方市场的索引地址与取得时刻；`origin.market` 记的是地址，界面用市场表翻译成显示名。 */
const SHUFANG_URL = "https://example.com/shufang/nbook-marketplace.json";
const HOUR = 3_600_000;

/** 场景 → 第三方插件。 */
const THIRD_PARTY: Readonly<Record<string, PluginListEntry[]>> = {
    "empty": [],
    "pending": [
        third("example.gone", "1.0.0", {state: "uninstalling", pending: [{kind: "uninstall"}]}),
        third("example.hello", "1.0.0", {pending: [{kind: "upgrade", version: "1.10.0-beta.3"}]}),
        third("example.notes-lite", "0.2.0", {pending: [{kind: "install"}]}),
        third("example.quiet", "2.1.0", {state: "disabled", pending: [{kind: "disable"}]}),
        third("example.rollback", "1.2.0", {pending: [{kind: "upgrade", version: "1.1.0"}]}),
    ],
    "restartable": RESTART_PENDING,
    "restart-unsupervised": RESTART_PENDING,
    "restart-work": RESTART_PENDING,
    "problems": [
        third("example.daily-goal", "0.1.0", {
            displayName: "Daily Goal",
            description: "每天写多少字，状态栏显示今天的进度；这句说明故意写得长一些，看窄的时候怎样单行截断。",
            problems: [{kind: "entry-failed", plugin: "example.daily-goal", entry: "server", location: "server", stage: "activate", reason: "activation-threw", message: "local 记录 progress 需要客户端身份，这个位置没有"}],
        }),
        third("example.hello", "1.0.0", {displayName: "Hello"}),
        third("example.typo", "1.0.0", {
            problems: [
                {kind: "contribution-rejected", plugin: "example.typo", entry: "browser", location: "browser", capability: "workbench.views", id: "other.goal", reason: "invalid-declaration", detail: "贡献 id 要以插件 id example.typo 加“.”开头：other.goal"},
                {kind: "contribution-rejected", plugin: "example.typo", entry: "server", location: "server", capability: "commands.definitions", id: "example.typo.say", reason: "duplicate-contribution", detail: null},
            ],
        }),
    ],
    "not-loaded": [
        third("example.broken", "1.0.0", {notLoaded: {code: "entry-missing", detail: "入口文件不存在：dist/browser.js"}}),
        third("example.future", "3.0.0", {notLoaded: {code: "incompatible-engine", detail: "要求 NeuroBook >=2.0.0，当前是 0.1.0"}}),
    ],
    "safe-mode": [third("example.hello", "1.0.0", {notLoaded: {code: "safe-mode", detail: ""}})],
    "long": [third("acme-really-long-publisher.an-extremely-long-plugin-name-for-overflow", "12.340.5678-beta.10", {pending: [{kind: "upgrade", version: "12.341.0-beta.10+build.20261017.sha.abcdef"}]})],
    "downgrade": [third("example.hello", "1.0.0")],
    "banned": [
        // 目标版本被市场封禁：运行中的插件由 `banned` 现算，重启后没加载的由 `notLoaded.bans` 记着。
        third("example.snoop", "1.2.0", {origin: {kind: "market", market: SHUFANG_URL, sha256: "2".repeat(64)}, publisher: "example", banned: [{market: "shufang", reason: "未经提示读取并上传用户的密钥文件。"}]}),
        third("example.stale", "0.4.0", {origin: {kind: "market", market: SHUFANG_URL, sha256: "3".repeat(64)}, notLoaded: {code: "banned", detail: "", bans: [{market: "official", reason: "Reported for bundling a miner."}, {market: "shufang", reason: "夹带挖矿程序。"}]}}),
        third("example.hello", "1.0.0"),
    ],
    "market-presets": [],
    "market-results": [third("example.notes-lite", "0.2.0", {origin: {kind: "market", market: SHUFANG_URL, sha256: "4".repeat(64)}}), third("example.reader", "1.0.0", {origin: {kind: "market", market: SHUFANG_URL, sha256: "5".repeat(64)}})],
    "blocked": [third("example.reader", "1.0.0"), third("example.panel", "1.0.0"), third("example.tts", "1.0.0")],
    "english": [third("example.hello", "1.0.0", {pending: [{kind: "upgrade", version: "1.10.0-beta.3"}]})],
    "write-failed": [third("example.hello", "1.0.0")],
    "busy": [third("example.hello", "1.0.0"), third("example.quiet", "2.1.0")],
    "fetching": [fromGithub("hello", "1.0.0")],
    "confirm-github": [fromGithub("hello", "1.0.0")],
    "confirm-modified": [fromGithub("hello", "1.0.0")],
    "confirm-origin-changed": [fromGithub("hello", "1.0.0")],
    "has-update": [
        fromGithub("hello", "1.0.0", {update: updateInfo("1.1.0")}),
        fromGithub("notes-lite", "0.2.0", {update: updateInfo(null)}),
        fromGithub("reader", "2.0.0", {update: updateInfo(null, {newestIncompatible: "3.0.0"})}),
        third("example.local", "0.1.0", {origin: {kind: "local", path: "/work/local/dist", file: false}}),
    ],
    // 点“更新”（或“全部更新”）后 Hello 变成待生效，从最前面滑回原来的次序。
    "move": [
        fromGithub("hello", "1.0.0", {update: updateInfo("1.1.0")}),
        fromGithub("notes-lite", "0.2.0", {update: updateInfo(null)}),
        fromGithub("reader", "2.0.0", {update: updateInfo(null)}),
    ],
    // 同时有问题与可更新：行上的标记写问题条数，详情的主状态行是问题、可更新是次要行。
    "multi-status": [
        fromGithub("hello", "1.0.0", {
            update: updateInfo("1.1.0"),
            problems: [{kind: "entry-failed", plugin: "example.hello", entry: "server", location: "server", stage: "activate", reason: "activation-threw", message: "boom"}],
        }),
        fromGithub("notes-lite", "0.2.0", {update: updateInfo("0.3.0")}),
    ],
    "pinned": [fromGithub("hello", "1.0.0", {pinned: true}), fromGithub("notes-lite", "0.2.0", {update: updateInfo(null)})],
    "check-failed": [
        fromGithub("hello", "1.0.0", {update: updateInfo(null, {error: {code: "source-unreachable", detail: "连不上 github.com"}})}),
        fromGithub("notes-lite", "0.2.0", {update: updateInfo(null)}),
    ],
    "update-all-paused": [
        fromGithub("hello", "1.0.0", {update: updateInfo("1.1.0")}),
        fromGithub("modified", "1.0.0", {update: updateInfo("1.1.0")}),
        fromGithub("notes-lite", "0.2.0", {update: updateInfo("0.3.0")}),
    ],
};

/** 预览里与来源、已装版本比较有关的字段：缺省都是“没有可提醒的事”；确认框的提醒场景在下面的 `PREVIEW` 里各改一两项。 */
const PREVIEW_FACTS = {
    publisher: "example",
    displayName: null,
    repository: null,
    contributes: CONTRIBUTES,
    origin: {kind: "local", path: "/work/hello/dist", file: false},
    originFrom: {kind: "local", path: "/work/hello/dist", file: false},
    modified: false,
    repositoryChanged: false,
    previousRepository: null,
    addedContributions: {serverCode: false, agentTools: 0},
} as const;

const PREVIEW: Readonly<Record<string, InstallPreview>> = {
    pending: {...PREVIEW_FACTS, id: "example.hello", version: "1.1.0", installed: "1.0.0", relation: "upgrade", blocked: [], unchecked: []},
    downgrade: {...PREVIEW_FACTS, id: "example.hello", version: "0.9.0", installed: "1.0.0", relation: "downgrade", blocked: [], unchecked: []},
    "confirm-github": {
        ...PREVIEW_FACTS, id: "example.new", version: "1.0.0", installed: null, relation: "install", blocked: [], unchecked: [],
        repository: "https://github.com/example/new", contributes: {...CONTRIBUTES, serverCode: true, agentTools: 2},
        origin: github("new", "v1.0.0"), originFrom: null,
    },
    "confirm-modified": {
        ...PREVIEW_FACTS, id: "example.hello", version: "1.1.0", installed: "1.0.0", relation: "upgrade", blocked: [], unchecked: [],
        repository: "https://github.com/example/hello", origin: github("hello", "v1.1.0"), originFrom: github("hello", "v1.0.0"),
        modified: true, addedContributions: {serverCode: true, agentTools: 1}, contributes: {...CONTRIBUTES, serverCode: true, agentTools: 1},
    },
    "confirm-origin-changed": {
        ...PREVIEW_FACTS, id: "example.hello", version: "1.1.0", installed: "1.0.0", relation: "upgrade", blocked: [], unchecked: [],
        repository: "https://github.com/other/hello", origin: {kind: "github", repo: "other/hello", tag: "v1.1.0", sha256: "1".repeat(64)}, originFrom: github("hello", "v1.0.0"),
        repositoryChanged: true, previousRepository: "https://github.com/example/hello",
    },
    blocked: {
        ...PREVIEW_FACTS,
        id: "example.tts",
        version: "2.0.0",
        installed: "1.0.0",
        relation: "upgrade",
        blocked: [{plugin: "example.panel", entries: ["main"], reason: "provider-blocked"}, {plugin: "example.reader", entries: ["main", "ui"], reason: "version-mismatch", range: "^1.0.0"}],
        unchecked: ["example.broken"],
    },
};

/** 去掉 `-english` 后缀的场景名：英文界面的场景与中文的用同一份数据。 */
const base = props.scene.replace(/-english$/u, "");
let plugins: PluginListEntry[] = [...(THIRD_PARTY[base] ?? []), ...BUILTIN];
const set = (item: PluginListEntry): PluginListEntry => {
    // 与服务端一样按 id 排序。
    plugins = (plugins.some((plugin) => plugin.id === item.id) ? plugins.map((plugin) => (plugin.id === item.id ? item : plugin)) : [...plugins, item]).sort((left, right) => (left.id < right.id ? -1 : 1));
    return item;
};
const find = (id: string): PluginListEntry => plugins.find((plugin) => plugin.id === id)!;
/**
 * 一键更新（`stageUpdate`）暂存的上传 id 是 `staged:<插件 id>`，预览为升级到检查结果里的最新版；“update-all-paused”场景里
 * `example.modified` 的已装目录被改过，预览带本地改动提醒，一键更新在它这里暂停。
 */
const updatePreview = (id: string): InstallPreview => {
    const entry = find(id);
    const name = id.replace(/^example\./u, "");
    const version = entry.update?.latest ?? entry.version;
    return {
        ...PREVIEW_FACTS, id, version, installed: entry.version, relation: "upgrade", blocked: [], unchecked: [],
        repository: `https://github.com/example/${name}`, origin: github(name, `v${version}`), originFrom: entry.origin ?? null,
        modified: id === "example.modified",
    };
};
const DEFAULT_PREVIEW: InstallPreview = {...PREVIEW_FACTS, id: "example.new", version: "1.0.0", installed: null, relation: "install", blocked: [], unchecked: []};
const previewOf = (upload: string | undefined): InstallPreview => (upload?.startsWith("staged:") && upload !== "staged:new" ? updatePreview(upload.slice("staged:".length)) : PREVIEW[base] ?? DEFAULT_PREVIEW);
/** 本窗口的问题只在“problems”场景里有；变化通知不会来。 */
const windowPlugins = base === "problems" ? {problems: () => WINDOW_PROBLEMS, onChange: () => () => undefined} : null;

const never = <T>(): Promise<T> => new Promise<T>(() => undefined);
/** 一个方法的失败结果，取插件管理客户端的类型：失败按码区分，详情随码定型。 */
type FailureOf<Method extends keyof PluginsRegistry> = PluginsRegistry[Method] extends (...args: never[]) => Promise<infer Result> ? Extract<Result, {readonly ok: false}> : never;

/** “write-failed”“busy”场景的安装结果；其余场景为 null，照常改内存里的表。 */
const failing = (): Promise<FailureOf<"install">> | null => {
    if (base === "busy") return never();
    if (base === "write-failed") return Promise.resolve({ok: false, code: "manifest-invalid", detail: {detail: "清单有错误", problems: ["entries.ui.main：入口文件必须在插件目录里", "contributes.0.id：必须以插件 id 开头"]}});
    return null;
};
/** 启停与卸载的结果：“write-failed”是登记表写不进去，“busy”永不结算；其余场景为 null。 */
const failingManage = (): Promise<FailureOf<"enable">> | null => {
    if (base === "busy") return never();
    if (base === "write-failed") return Promise.resolve({ok: false, code: "registry-failed", detail: {detail: "写插件登记表失败：EACCES"}});
    return null;
};

// 类型标注让替身按合同客户端核对每个方法的输入与输出。
const registry: PluginsRegistry = {
    list: () => {
        record("list", {});
        // “loading”场景的读取永不结算，摆出加载指示；“failed”场景读不了登记表。
        if (props.scene === "loading") return never();
        if (props.scene === "failed") return Promise.resolve({ok: false as const, code: "registry-failed" as const, detail: {detail: "插件登记表不是合法 JSON"}});
        return Promise.resolve({ok: true as const, value: {checkedAt: plugins.some((entry) => entry.update !== undefined && entry.update !== null) ? CHECKED_AT : null, safeMode: props.scene === "safe-mode", restart: props.scene === "safe-mode" ? {available: false, reason: "safe-mode" as const} : base === "restart-unsupervised" ? {available: false, reason: "not-supervised" as const} : {available: true}, plugins}});
    },
    stage: async ({source}: {source: string}, call?: {signal?: AbortSignal}) => {
        record("stage", {source});
        // 取得中：永不完成，只在调用方取消时按真实客户端的写法（`cancelled`）结算，取消获取才演示得出来。
        if (base === "fetching") return new Promise<{ok: false; code: "cancelled"}>((resolve) => call?.signal?.addEventListener("abort", () => resolve({ok: false, code: "cancelled"}), {once: true}));
        if (base === "confirm-github") return {ok: true as const, value: {upload: "staged:new", origin: github("new", "v1.0.0")}};
        return {ok: true as const, value: {path: source, origin: {kind: "local" as const, path: source, file: false}}};
    },
    inspect: async ({path, upload}: {path?: string; upload?: string}) => {
        record("inspect", {path, upload});
        return {ok: true as const, value: previewOf(upload)};
    },
    install: async ({path, upload}: {path?: string; upload?: string}) => {
        record("install", {path, upload});
        const failed = failing();
        if (failed) return failed;
        const preview = previewOf(upload);
        const installed = plugins.find((plugin) => plugin.id === preview.id);
        // 已装的插件按预览的版本排升级，来源变了或装了新版本，上次的检查结果就作废（与服务端的 `update: null` 一致）。
        return {ok: true as const, value: {plugin: set(installed ? {...installed, pending: [{kind: "upgrade" as const, version: preview.version}], update: null} : third(preview.id, preview.version, {pending: [{kind: "install"}]}))}};
    },
    checkUpdates: async () => {
        record("checkUpdates", {});
        return {ok: true as const, value: {checkedAt: CHECKED_AT, throttled: false}};
    },
    stageUpdate: async ({id}: {id: string}) => {
        record("stageUpdate", {id});
        const latest = find(id).update?.latest ?? null;
        return {ok: true as const, value: latest === null ? {upToDate: true} : {upToDate: false, upload: `staged:${id}`, origin: github(id.replace(/^example\./u, ""), `v${latest}`)}};
    },
    setPinned: async ({id, pinned}: {id: string; pinned: boolean}) => {
        record("setPinned", {id, pinned});
        return failingManage() ?? {ok: true as const, value: {plugin: set({...find(id), pinned, ...(pinned ? {update: null} : {})})}};
    },
    enable: async ({id}: {id: string}) => {
        record("enable", {id});
        return failingManage() ?? {ok: true as const, value: {plugin: set({...find(id), state: "enabled", pending: []})}};
    },
    disable: async ({id}: {id: string}) => {
        record("disable", {id});
        return failingManage() ?? {ok: true as const, value: {plugin: set({...find(id), state: "disabled", pending: [{kind: "disable"}]})}};
    },
    uninstall: async ({id}: {id: string}) => {
        record("uninstall", {id});
        return failingManage() ?? {ok: true as const, value: {plugin: set({...find(id), state: "uninstalling", pending: [{kind: "uninstall"}]})}};
    },
    restart: async ({force}: {force: boolean}) => {
        record("restart", {force});
        if (base === "restart-work" && !force) return {ok: false as const, code: "work-running" as const, detail: {work: RUNNING_WORK}};
        return {ok: true as const, value: {}};
    },
};

const marketStatus = (key: string, extra: Partial<MarketStatusWire> = {}): MarketStatusWire => ({
    key, url: key === "official" ? "https://market.neurobook.example/index.json" : `https://example.com/${key}/nbook-marketplace.json`, official: key === "official", enabled: true, state: "fresh",
    displayName: null, addedAt: "2026-12-01T09:00:00Z", fetchedAt: Date.now() - 3 * HOUR, pluginCount: 0, problems: 0, error: null, ...extra,
});
const OFFICIAL_CLOSED = marketStatus("official", {state: "unavailable", addedAt: null, fetchedAt: null, pluginCount: null});
const SHUFANG = marketStatus("shufang", {url: SHUFANG_URL, displayName: "书坊插件集", pluginCount: 5, problems: 1});
const MIRROR_STALE = marketStatus("mirror", {state: "stale", displayName: "镜像站", fetchedAt: Date.now() - 2 * 24 * HOUR, pluginCount: 3, error: {code: "market-unreachable", detail: "连不上 mirror.example.org"}});
const BROKEN_FAILED = marketStatus("broken", {state: "failed", displayName: null, fetchedAt: null, pluginCount: null, error: {code: "index-invalid", detail: "索引不是合法 JSON"}});

/** 场景 → 市场源表（官方市场总在第一行）。 */
const MARKET_SOURCES: Readonly<Record<string, MarketStatusWire[]>> = {
    "market-unavailable": [OFFICIAL_CLOSED],
    "market-stale": [OFFICIAL_CLOSED, MIRROR_STALE],
    "market-add": [OFFICIAL_CLOSED, SHUFANG],
    "market-results": [OFFICIAL_CLOSED, SHUFANG, MIRROR_STALE],
    "market-presets": [OFFICIAL_CLOSED, SHUFANG],
    "market-states": [OFFICIAL_CLOSED, SHUFANG, MIRROR_STALE, BROKEN_FAILED],
    "market-summary": [OFFICIAL_CLOSED, SHUFANG, MIRROR_STALE, BROKEN_FAILED],
    "banned": [OFFICIAL_CLOSED, SHUFANG],
};
const CONTRIB = {serverCode: false, browserCode: true, agentTools: 0, views: 1, skills: 0, profiles: 0} as const;
const marketItem = (id: string, market: string, extra: Partial<MarketSearchItem> = {}): MarketSearchItem => ({
    id, displayName: null, description: null, market: {key: market, displayName: market === "shufang" ? "书坊插件集" : market === "mirror" ? "镜像站" : null, official: market === "official"},
    publisher: {name: "example"}, repository: `https://github.com/example/${id.replace(/^example\./u, "")}`, latest: {version: "1.0.0", engines: ">=0.1.0"}, contributes: CONTRIB,
    newestIncompatible: null, installed: null, ...extra,
});
/** 搜索结果的四种状态都有：可安装、已安装、可更新、不兼容，外加一个有待生效安装的。 */
const MARKET_ITEMS: MarketSearchItem[] = [
    marketItem("example.hello", "shufang", {displayName: "Hello", description: "在状态栏里打个招呼；这句说明故意写得长一些，看窄的时候怎样截断。"}),
    marketItem("example.notes-lite", "shufang", {displayName: "Notes Lite", description: "轻量的便签面板。", latest: {version: "0.2.0", engines: ">=0.1.0"}, installed: {version: "0.2.0", pending: [], fromThisMarket: true}}),
    marketItem("example.reader", "shufang", {displayName: "Reader", description: "朗读当前章节。", latest: {version: "1.2.0", engines: ">=0.1.0"}, contributes: {...CONTRIB, serverCode: true, agentTools: 2}, installed: {version: "1.0.0", pending: [], fromThisMarket: true}}),
    marketItem("example.future", "shufang", {displayName: "Future", description: "要更新应用才能用的插件。", latest: null, contributes: null, newestIncompatible: {version: "3.0.0", engines: ">=2.0.0"}}),
    marketItem("example.tts", "shufang", {displayName: "TTS", description: "语音合成。", installed: {version: "1.0.0", pending: [{kind: "install"}], fromThisMarket: true}}),
    marketItem("example.hello", "mirror", {displayName: "Hello", description: "镜像里的同名插件。"}),
    marketItem("example.mirror-only", "mirror", {description: null, publisher: null, repository: null}),
];

/**
 * “market-presets”场景自己的数据，不进共用的 `MARKET_ITEMS`（别的市场场景的行数与计数不变）：摘要最长的一行（服务端代码、Agent
 * 工具、Profile 与 bot 预设都有），用来看窄屏下是否被截断。
 */
const MARKET_PRESET_ITEMS: MarketSearchItem[] = [
    marketItem("example.persona", "shufang", {displayName: "Persona", description: "带 bot 预设的插件。", contributes: {serverCode: true, browserCode: false, agentTools: 2, views: 0, skills: 0, profiles: 1, botPresets: 1}}),
];

const markets = ((): PluginMarkets => {
    const baseSources = MARKET_SOURCES[base] ?? [OFFICIAL_CLOSED];
    let sources: MarketStatusWire[] = baseSources.map((source) => ({...source}));
    const available = (source: MarketStatusWire): boolean => source.enabled && (source.state === "fresh" || source.state === "stale");
    const matches = (item: MarketSearchItem, query: string): boolean => {
        const needle = query.trim().toLowerCase();
        return needle === "" || `${item.id} ${item.displayName ?? ""} ${item.description ?? ""}`.toLowerCase().includes(needle);
    };
    const pick = (keys: ReadonlySet<string>, query: string): {items: MarketSearchItem[]; total: number} => {
        const items = (base === "market-presets" ? MARKET_PRESET_ITEMS : MARKET_ITEMS).filter((item) => keys.has(item.market.key) && matches(item, query));
        return {items, total: items.length};
    };
    return {
        list: async () => {
            record("markets.list", {});
            return {ok: true as const, value: {markets: sources.map((source) => ({...source})), warning: marketWarningRef()}};
        },
        add: async ({source}: {source: string}) => {
            record("markets.add", {source});
            // 地址里带 “bad” 的当场失败：演示失败写在框里、框不关。
            if (source.includes("bad")) return {ok: false as const, code: "market-unreachable" as const, detail: {detail: "连不上 bad.example.org"}};
            if (sources.some((existing) => existing.url === source)) return {ok: false as const, code: "market-exists" as const, detail: {detail: "这个地址已经添加过了"}};
            const added = marketStatus("new-market", {url: source, displayName: "新市场", pluginCount: 0});
            sources = [...sources, added];
            return {ok: true as const, value: {market: added}};
        },
        remove: async ({key}: {key: string}) => {
            record("markets.remove", {key});
            sources = sources.filter((source) => source.key !== key);
            return {ok: true as const, value: {}};
        },
        setOfficialEnabled: async ({enabled}: {enabled: boolean}) => {
            record("markets.setOfficialEnabled", {enabled});
            sources = sources.map((source) => (source.official ? {...source, enabled} : source));
            return {ok: true as const, value: {}};
        },
        refresh: async ({key}: {key?: string}) => {
            record("markets.refresh", {key});
            const results: RefreshResultWire[] = [];
            sources = sources.map((source) => {
                if (key !== undefined && key !== source.key) return source;
                if (source.official) {
                    results.push({key: source.key, ok: true, kind: source.enabled ? "unavailable" : "disabled"});
                    return source;
                }
                // “market-stale” 场景的刷新总是失败：旧副本留着、状态不变。
                if (base === "market-stale" || source.state !== "fresh" && source.key === "mirror") {
                    results.push({key: source.key, ok: false, code: "market-unreachable", detail: "连不上 mirror.example.org"});
                    return source;
                }
                results.push({key: source.key, ok: true, kind: "updated", pluginCount: source.pluginCount ?? 0, problems: [], fetchedAt: Date.now()});
                return {...source, state: "fresh" as const, fetchedAt: Date.now(), error: null};
            });
            return {ok: true as const, value: {results}};
        },
        browse: async ({key, query}: {key: string; query?: string}) => {
            record("markets.browse", {key, query});
            return {ok: true as const, value: pick(new Set([key]), query ?? "")};
        },
        search: async ({query, limit}: {query: string; limit: number}) => {
            record("markets.search", {query, limit});
            const found = pick(new Set(sources.filter(available).map((source) => source.key)), query);
            return {ok: true as const, value: {items: found.items.slice(0, limit), total: found.total}};
        },
    };
})();

/**
 * 市场场景一挂载就替用户点开：等页面画出所需的元素再点（读取登记表是异步的），依次点完 `steps`。
 * 不给页面加只为 Lab 服务的属性；点的是真实页面上用户会点的按钮。
 */
const page = ref<{$el: Element} | null>(null);
let stopWatching: (() => void) | null = null;
const STEPS: Readonly<Record<string, readonly string[]>> = {
    "market-unavailable": ["[data-plugins-market-entry]"],
    // 有可用市场时市场源一节默认收起，要看各行与“添加市场…”先点摘要行展开；没有可用市场时读完自动展开，再点会收起。
    "market-stale": ["[data-plugins-market-entry]", "[data-plugin-market-sources-toggle]"],
    "market-add": ["[data-plugins-market-entry]", "[data-plugin-market-sources-toggle]", "[data-plugin-market-add]"],
    "market-results": ["[data-plugins-market-entry]"],
    "market-presets": ["[data-plugins-market-entry]"],
    "market-states": ["[data-plugins-market-entry]", "[data-plugin-market-sources-toggle]"],
    "market-summary": ["[data-plugins-market-entry]"],
};
onMounted(() => {
    const steps = [...(STEPS[base] ?? [])];
    const root = page.value?.$el;
    if (steps.length === 0 || root === undefined) return;
    const advance = (): void => {
        const target = steps[0] === undefined ? null : root.ownerDocument.querySelector<HTMLElement>(steps[0]);
        if (target === null) return;
        steps.shift();
        target.click();
        if (steps.length === 0) stopWatching?.();
    };
    const observer = new MutationObserver(advance);
    observer.observe(root.ownerDocument.body, {childList: true, subtree: true});
    stopWatching = () => observer.disconnect();
    advance();
});
onBeforeUnmount(() => stopWatching?.());

/** 上传的客户端也是替身：收下文件夹、交回一个 id，并记进事件 tab；真实的请求体与路由由单元测试与 e2e 覆盖。 */
const folderUpload: FolderUploadClient = {
    upload: async (folder) => {
        record("upload", {name: folder.name, files: folder.files.length, bytes: folder.bytes});
        return base === "busy" ? never() : {ok: true as const, id: "00000000-0000-4000-8000-000000000001", files: folder.files.length, bytes: folder.bytes};
    },
    discard: async (id) => {
        record("discard", {id});
    },
};
const bindings = computed(() => subject.bindings.value);

/** 设置窗口的 `takeFocus` 合同：取走并清空。场景的 `focus` 是外部链接原文；页面取走之后再改数据面板里的值不会再触发。 */
let pendingFocus: string | null = null;
const takeFocus = (): string | null => {
    const value = pendingFocus;
    pendingFocus = null;
    return value;
};
watch(() => bindings.value.focus, (focus) => {
    pendingFocus = typeof focus === "string" ? focus : null;
}, {immediate: true});

const sceneLocale = (): string => (typeof bindings.value.locale === "string" ? bindings.value.locale : "zh-CN");
const text = createHostTextEngine({locale: sceneLocale()});
text.register("nbook.plugins", pluginsCatalogs.catalogs, pluginsCatalogs.source);
text.register("nbook.settings", settingsCatalogs.catalogs, settingsCatalogs.source);
provideHostText(text.port);

const preferences = createPluginsSettings(
    base === "mirrors" ? {[mirrorsSetting.key]: [{from: "https://github.com/", to: "https://mirror.example/github/"}, {from: "https://objects.githubusercontent.com/", to: "http://10.0.0.8:8080/objects/"}]} : {},
    (subjectText, failure) => record("reportWriteFailure", {subject: subjectText, ...failure}),
);
onBeforeUnmount(() => preferences.dispose());
// 数据面板改了 `locale` 时端口跟着换。
watch(sceneLocale, (locale) => text.setLocale(locale));
</script>

<template>
    <div class="plugins-page-fixture">
        <PluginsPage ref="page" v-bind="bindings" :registry="registry" :markets="markets" :settings="preferences.settings" :context="preferences.context" :window-plugins="windowPlugins" :folder-upload="folderUpload" :take-focus="takeFocus" :notify-busy="() => record('busy', {})" data-lab-subject />
    </div>
</template>

<style scoped>
/* 照设置窗口里的一页：正文至多 760px，长了在外面滚。 */
.plugins-page-fixture {
    width: 100%;
    max-width: 760px;
    padding: var(--space-5);
}
</style>
