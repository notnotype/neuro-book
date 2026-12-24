/**
 * `nbook plugin …`（docs/specs/runtime/cli.md 的“plugin 子命令”）：离线读写状态根的插件登记表，不经服务端。与插件页用同一套
 * 插件管理（`createPluginInventory`）与失败码；变化在服务端下一次启动生效。
 *
 * “本次启动的集合”决定列表里的待生效变化：有运行中的实例时取它 `hello` 应答里的集合，与插件页的列表一致；没有时取
 * `previewInstalledPlugins` 算出的下一次启动，此时列表就是重启后的样子，离线也能给出不登记的原因。
 */

import {existsSync} from "node:fs";
import {appendFile, mkdir, mkdtemp, readFile, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename, join, resolve} from "node:path";

import {errno} from "@notnotype/nb-file-lock";
import {packageFileAt, PackageInvalidError, unpackPackageFile} from "@notnotype/nb-plugin-format/archive";
import type {ContributionSummary} from "@notnotype/nb-plugin-format/package";
import type {DiagnosticInput} from "@notnotype/nb-runtime/diagnostics";

import {productPlugins} from "nbook/manifest";
import {readMarketBans} from "nbook/plugin-platform/backend/markets/bans";
import {syncNoticesFromRegistry} from "nbook/plugin-platform/backend/markets/notices";
import {createMarkets} from "nbook/plugin-platform/backend/markets/markets";
import type {MarketFailure, Markets, MarketState, MarketStatus, RefreshOutcome} from "nbook/plugin-platform/backend/markets/markets";
import {marketOfPreview} from "nbook/plugin-platform/backend/markets/preview";
import {createMarketSearch} from "nbook/plugin-platform/backend/markets/search";
import type {InstalledPlugin} from "nbook/plugin-platform/backend/markets/search";
import type {MarketSearchItem} from "nbook/plugin-platform/shared/market-types";
import {createPluginInventory} from "nbook/plugin-platform/backend/inventory";
import type {InstallOptions, InventoryFailure, PluginInventory} from "nbook/plugin-platform/backend/inventory";
import {acquireRemote, failureOfThrown} from "nbook/plugin-platform/backend/sources/acquire";
import type {Acquisition} from "nbook/plugin-platform/backend/sources/acquire";
import type {SourceFailure} from "nbook/plugin-platform/backend/sources/failure";
import {parseSourceSpec} from "nbook/plugin-platform/shared/source-spec";
import {createUpdateChecker, hasUpdate, openUpdateStore, prepareUpdate} from "nbook/plugin-platform/backend/sources/updates";
import type {UpdateEntry, UpdateTarget} from "nbook/plugin-platform/backend/sources/updates";
import {NO_INSTALLED_PLUGINS, previewInstalledPlugins} from "nbook/plugin-platform/backend/startup";
import type {StartupPlugins} from "nbook/plugin-platform/backend/startup";
import type {Origin} from "nbook/plugin-platform/shared/origin";
import {hasReminders, remindersOf} from "nbook/plugin-platform/shared/update-reminders";
import type {InstallPreview, PendingChange, PluginListEntry} from "nbook/plugin-platform/shared/types";
import {NEUROBOOK_PROFILE} from "nbook/plugin-platform-profile";
import {MARKET_WARNING} from "nbook/plugins/plugins/shared/market-warning";
import {queryNeuroBook} from "nbook/server/instance";
import type {InstanceInfo} from "nbook/server/instance";
import {readLedger} from "nbook/server/state-migrations/ledger";
import {STATE_MIGRATIONS} from "nbook/server/state-migrations/migrations";

import {cliNetwork} from "./egress";
import {CliFailure, asGiven, type CliText} from "./output";
import type {Output} from "./output";

export interface PluginContext {
    readonly stateRoot: string;
    readonly output: Output;
    readonly cwd: string;
}

/** 与插件页的确认框同一句话（plugin-install 输出 2.2）。 */
const TRUST = "插件完全受信任：安装后它可以访问全部作品、服务器与本机资源。只安装你信任的来源。";
const RESTART = "重启服务后生效。";
/** 迁移 0002 之前的登记表格式；写死在这里，不随 `NEUROBOOK_PROFILE` 变。 */
const OLD_REGISTRY_SCHEMA = "nbook.plugins/v1";
/** 把登记表升到当前格式的那条迁移。 */
const REGISTRY_MIGRATION_ID = "0002-plugin-registry-origin";

/** 运行中的实例（就绪的才有本次启动的集合）；没有、开发服务或不应答为 null。 */
async function running(stateRoot: string): Promise<InstanceInfo | null> {
    const found = await queryNeuroBook(stateRoot);
    return found.state === "running" && found.instance.plugins !== null ? found.instance : null;
}

function startupOf(instance: InstanceInfo): StartupPlugins {
    const plugins = instance.plugins!;
    return {safeMode: plugins.safeMode, registryProblem: null, plugins: plugins.items.map((item) => ({...item, descriptor: null, installed: null}))};
}

/**
 * 插件管理的诊断写进状态根的日志目录（与服务端的诊断同一种一行一个 JSON）；写不了只提示，不让命令失败。插件管理同步调用
 * `record`，写入排成一列，命令结束前 `flush` 等它们写完。
 */
function recorder(context: PluginContext): {readonly record: (input: DiagnosticInput) => void; readonly flush: () => Promise<void>} {
    const logs = join(context.stateRoot, "logs");
    let tail: Promise<void> = Promise.resolve();
    return {
        record: (input) => {
            const line = `${JSON.stringify({time: new Date().toISOString(), source: "nbook-cli", ...input, ...(input.error instanceof Error ? {error: {name: input.error.name, message: input.error.message}} : {})})}\n`;
            tail = tail
                .then(() => mkdir(logs, {recursive: true}))
                .then(() => appendFile(join(logs, "cli.jsonl"), line))
                .catch((error: unknown) => context.output.hint(`写不了日志（${error instanceof Error ? error.message : String(error)}）`));
        },
        flush: () => tail,
    };
}

interface Opened {
    readonly inventory: PluginInventory;
    readonly instance: InstanceInfo | null;
    /** 等诊断写完；命令返回前调用。 */
    readonly flush: () => Promise<void>;
}

/** 登记表文件里写的 `schema`；文件不存在、读不出或不是带字符串 `schema` 的对象时为 null（后面的读取会给出自己的失败）。 */
async function registrySchemaOf(root: string): Promise<string | null> {
    let parsed: unknown;
    try {
        parsed = JSON.parse(await readFile(join(root, "plugins.json"), "utf8"));
    } catch (error) {
        if (error instanceof SyntaxError || errno(error) !== null) return null;
        throw error;
    }
    const schema = typeof parsed === "object" && parsed !== null && "schema" in parsed ? parsed.schema : null;
    return typeof schema === "string" ? schema : null;
}

/**
 * 登记表是更早的格式时，命令行不读也不写它：迁移由服务端启动或 `nbook migrate --state` 跑（docs/specs/runtime/state-migrations.md），命令行改写 v1
 * 会让迁移与它互相覆盖。只有登记表文件存在、`schema` 不是本版本的才拦；没有登记表的状态根（全新的、`plugin list` 不建的）
 * 照常可用，命令行直接写本版本的格式，之后迁移是空操作。
 *
 * 状态根已被更新的版本整理过（账本里有本版本不认识的迁移，或 `schema` 更高）时，登记表多半也是更新的格式：与 `nbook start`
 * 同一句说明、同样的码与 `causes`；命令行的退出码只有 1 与 2，所以不像 `start` 那样以 79 结束。
 */
async function assertRegistryMigrated(context: PluginContext, root: string): Promise<void> {
    const schema = await registrySchemaOf(root);
    if (schema === null || schema === NEUROBOOK_PROFILE.registrySchema) return;
    const ledger = await readLedger(context.stateRoot);
    const known = new Set(STATE_MIGRATIONS.map((migration) => migration.id));
    const writtenBy = (value: unknown): string | null => (typeof value === "string" ? value : null);
    if (ledger.kind === "newer-schema" || (ledger.kind === "ok" && ledger.ledger.entries.some((entry) => !known.has(entry.id)))) {
        const by = writtenBy(ledger.kind === "newer-schema" ? ledger.writtenBy : ledger.kind === "ok" ? ledger.ledger.top.writtenBy : null);
        const message: CliText = {
            zh: `状态根已被更新的版本（${by ?? "未知版本"}）整理过，本版本不认得它的插件登记表；请装回不低于该版本的 NeuroBook`,
            en: `The state root was migrated by a newer version (${by ?? "unknown"}) and this version does not know its plugin registry; install that version or a later one`,
        };
        throw new CliFailure("startup-failed", {zh: `数据整理没有完成：${message.zh}`, en: `The state migration did not finish: ${message.en}`}, 1, {stateRoot: context.stateRoot, causes: [{source: "state-migration", reason: "newer", message: message.en}]});
    }
    if (schema === OLD_REGISTRY_SCHEMA) {
        // 迁移已经跑过却留下了 v1：它认不出这份登记表的形状，记了“留下的数据”就算完成，不会再跑。再提示“先启动一次”没有用。
        if (ledger.kind === "ok" && ledger.ledger.entries.some((entry) => entry.id === REGISTRY_MIGRATION_ID)) {
            throw new CliFailure("registry-failed", {zh: "插件登记表的格式认不出，启动时的数据整理跳过了它：按日志目录里数据整理的说明（left-data）改成新格式，或删掉 plugins/plugins.json 后重新安装插件", en: "The format of the plugin registry is unknown and the migration skipped it; follow the left-data note in the log directory, or delete plugins/plugins.json and install the plugins again"}, 1, {stateRoot: context.stateRoot});
        }
        throw new CliFailure("state-not-migrated", {zh: "插件登记表还是旧格式，迁移在服务端启动时进行：先运行一次 nbook start、打开桌面版，或运行 nbook migrate --state，再用 nbook plugin", en: "The plugin registry still has the old format; run nbook start once, open the desktop app, or run nbook migrate --state, then use nbook plugin"}, 1, {stateRoot: context.stateRoot});
    }
}

async function inventoryFor(context: PluginContext): Promise<Opened> {
    const root = join(context.stateRoot, "plugins");
    const sourcesRoot = join(context.stateRoot, "plugin-sources");
    await assertRegistryMigrated(context, root);
    const instance = await running(context.stateRoot);
    const startup = instance !== null ? startupOf(instance) : await previewInstalledPlugins({root, profile: NEUROBOOK_PROFILE, safeMode: false, sourcesRoot});
    const diagnostics = recorder(context);
    const inventory = createPluginInventory({
        root,
        profile: NEUROBOOK_PROFILE,
        bans: () => readMarketBans(sourcesRoot, NEUROBOOK_PROFILE, (event, error) => diagnostics.record({level: "warn", event: `plugins.${event}`, message: "读市场的封禁列表出错，按没有封禁处理", error})),
        builtin: productPlugins.map(({id, version}) => ({id, version})),
        startup: startup.registryProblem === null ? startup : NO_INSTALLED_PLUGINS,
        record: diagnostics.record,
    });
    return {inventory, instance, flush: diagnostics.flush};
}

function failed(failure: InventoryFailure): CliFailure {
    const problems = failure.problems ?? [];
    // 有逐条问题时 detail 已带着第一条，只列问题，不再重复 detail。
    if (problems.length === 0) return new CliFailure(failure.code, asGiven(failure.detail), 1);
    const subject = failure.code === "catalog-invalid" ? "消息目录" : "插件清单";
    return new CliFailure(failure.code, {zh: `${subject}有 ${String(problems.length)} 处错误：\n${problems.map((problem) => `  - ${problem}`).join("\n")}`, en: `The ${failure.code === "catalog-invalid" ? "message catalog" : "manifest"} of the plugin has ${String(problems.length)} errors, see problems`}, 1, {problems});
}

const PENDING: Readonly<Record<PendingChange["kind"], string>> = {install: "重启后安装", uninstall: "重启后卸载", enable: "重启后启用", disable: "重启后禁用", upgrade: "重启后升级"};
const STATE: Readonly<Record<PluginListEntry["state"], string>> = {enabled: "已启用", disabled: "已禁用", uninstalling: "卸载中"};

function describeEntry(entry: PluginListEntry): string {
    const pending = entry.pending.map((change) => (change.kind === "upgrade" ? `${PENDING.upgrade}到 ${change.version}` : PENDING[change.kind]));
    // 被封禁的写原因（plugin-marketplace 输出 13）；已经没登记的那条与它重复，只写一句。
    const banned = entry.banned ?? [];
    const bannedNote = banned.length === 0 ? [] : [`已被封禁，下次启动起不加载：${banned.map((ban) => `${ban.market}：${ban.reason}`).join("；")}`];
    const notLoaded = entry.notLoaded === null || (entry.notLoaded.code === "banned" && banned.length > 0) ? [] : [`没有登记：${entry.notLoaded.detail || entry.notLoaded.code}`];
    const notes = [...pending, ...bannedNote, ...notLoaded];
    const name = entry.displayName === null ? "" : `  ${entry.displayName}`;
    return `${entry.id}@${entry.version}  ${entry.source === "builtin" ? "内置" : "第三方"}  ${STATE[entry.state]}${name}${notes.length === 0 ? "" : `  （${notes.join("；")}）`}`;
}

/** 打开插件管理，跑完 `task` 后（失败也一样）等诊断写完。 */
async function withInventory<T>(context: PluginContext, task: (opened: Opened) => Promise<T>): Promise<T> {
    const opened = await inventoryFor(context);
    try {
        return await task(opened);
    } finally {
        await opened.flush();
    }
}

export function listPlugins(context: PluginContext): Promise<void> {
    return withInventory(context, async ({inventory, instance}) => {
        const listed = await inventory.list();
        if (!listed.ok) throw failed(listed);
        if (instance !== null) context.output.hint(`服务端正在运行（pid ${String(instance.pid)}，${instance.url ?? ""}）：待生效的变化在重启服务后生效。`);
        context.output.hint(`入口激活失败等运行中的问题记在服务端的日志里：${join(context.stateRoot, "logs")}`);
        const text = [listed.value.safeMode ? "本次以安全模式启动，没有加载第三方插件。" : null, ...listed.value.plugins.map(describeEntry)].filter((line) => line !== null).join("\n");
        context.output.result(text, {safeMode: listed.value.safeMode, running: instance === null ? null : {pid: instance.pid, url: instance.url}, plugins: listed.value.plugins});
    });
}

/** 来源写成一句话（与确认框的来源一行同一种写法）。 */
function originText(origin: Origin): string {
    switch (origin.kind) {
        case "local": return origin.path === null ? (origin.file ? "插件包" : "文件夹") : origin.file ? `插件包 ${basename(origin.path)}（${origin.path}）` : `文件夹 ${origin.path}`;
        case "github": return `GitHub ${origin.repo}，Release ${origin.tag}`;
        case "git": return `git ${origin.url} ${origin.ref}`;
        case "market": return `市场 ${origin.market}`;
    }
}

/** 贡献摘要写成一句话：“服务端代码、3 个 Agent 工具、1 个视图”；什么也没有时写“没有贡献”。 */
function contributesText(summary: ContributionSummary): string {
    const botPresets = summary.botPresets ?? 0;
    const parts = [
        ...(summary.serverCode ? ["服务端代码"] : []),
        ...(summary.browserCode ? ["界面代码"] : []),
        ...(summary.agentTools > 0 ? [`${String(summary.agentTools)} 个 Agent 工具`] : []),
        ...(summary.views > 0 ? [`${String(summary.views)} 个视图`] : []),
        ...(summary.skills > 0 ? [`${String(summary.skills)} 个 Skill`] : []),
        ...(summary.profiles > 0 ? [`${String(summary.profiles)} 个 Profile`] : []),
        ...(botPresets > 0 ? [`${String(botPresets)} 个 bot 预设`] : []),
    ];
    return parts.length === 0 ? "没有贡献" : parts.join("、");
}

/**
 * 预览里需要用户留意的几件事（plugin-sources 输出 11、14）的文字；是哪几件由与插件页共用的 `remindersOf` 判断，这里只管措辞。
 * 重启后会受阻的插件另有一段，不在这里。
 */
function warningsOf(preview: InstallPreview): string[] {
    const reminders = remindersOf(preview);
    return [
        ...(reminders.sourceChanged && preview.originFrom !== null ? [`来源变了：已装的来自 ${originText(preview.originFrom)}`] : []),
        ...(reminders.modified ? ["安装目录里的文件与安装时不同，安装会替换它们。"] : []),
        ...(reminders.repositoryChanged ? [repositoryChangeText(preview)] : []),
        ...(reminders.addedServerCode ? ["新版本新增了服务端代码。"] : []),
        ...(reminders.addedAgentTools > 0 ? [`新版本新增了 ${String(reminders.addedAgentTools)} 个 Agent 工具。`] : []),
    ];
}

/** “代码仓库地址变了”一行：服务端给了原地址时写出原地址与新地址。 */
function repositoryChangeText(preview: InstallPreview): string {
    if (preview.previousRepository === undefined || preview.previousRepository === null) return "代码仓库地址与已装版本不同。";
    return `代码仓库地址变了：${preview.previousRepository} → ${preview.repository ?? "新版本没有写地址"}`;
}

/** 来源失败成命令行的失败：码与合同的失败码一致；限流带恢复时刻。 */
function sourceFailed(failure: SourceFailure): CliFailure {
    return new CliFailure(failure.code, asGiven(failure.detail), 1, failure.code === "rate-limited" ? {retryAt: failure.retryAt ?? null} : {});
}

/** 取得之后调用方还要用的东西：要用户确认什么，和给预览补市场信息用的市场管理（本地来源没有）。 */
interface AcquiredSource {
    readonly confirm?: Acquisition["confirm"];
    readonly markets?: Markets;
}

/**
 * 按来源写法取得插件文件夹，用完就删，再以文件夹和来源记录跑 `run`；不碰服务端的暂存区（命令行离线工作，服务端可能没在运行）：
 * - 本地文件夹：原样交给插件管理；
 * - 本地插件包（`.nbook.zip`）：解到系统临时目录，来源记为“插件包”；
 * - GitHub：经命令行自己的网络出口（`cliNetwork`）选版本、下载、解到系统临时目录，来源与固定由取得的结果给出；
 * - git：本机 `git` 克隆进系统临时目录，构建产物复制到上面那个目录（https 地址经出口选路）；
 * - 市场：`<id>`、`<市场>:<id>`（可带 `@版本`）经命令行自己的市场管理（缓存过期先刷新）选市场与版本，包按索引里的 sha256 核对。
 */
async function withSource<T>(context: PluginContext, text: string, run: (directory: string, options: InstallOptions, source: AcquiredSource) => Promise<T>): Promise<T> {
    const parsed = parseSourceSpec(text, {exists: (path) => existsSync(resolve(context.cwd, path)), packageExtension: NEUROBOOK_PROFILE.packageExtension});
    if (!parsed.ok) {
        // 写成路径却找不到：作者最常撞上的情形，告诉他这里该是什么。
        const missing = parsed.detail.startsWith("找不到路径");
        throw new CliFailure(parsed.code, {
            zh: `${parsed.detail}${missing ? "\n确认这个路径存在，并且是 nbooke build 构建出的 dist 目录，或 nbooke pack 打出的 .nbook.zip 插件包。" : ""}`,
            en: `${parsed.detail}${missing ? "; the path must be the dist directory built by nbooke build or a .nbook.zip packed by nbooke pack" : ""}`,
        }, 1);
    }
    if (parsed.hint !== undefined) context.output.hint(parsed.hint);
    const spec = parsed.spec;
    if (spec.kind === "local") {
        const source = resolve(context.cwd, spec.path);
        const file = await packageFileAt(source, NEUROBOOK_PROFILE.packageExtension);
        if (file === null) return run(source, {}, {});
        return inScratch(async (scratch) => {
            const directory = join(scratch, "package");
            try {
                await unpackPackageFile(file, directory);
            } catch (error) {
                if (error instanceof PackageInvalidError) throw new CliFailure("package-invalid", {zh: `插件包不合格：${error.message}`, en: `Invalid plugin package: ${error.message}`}, 1);
                throw error;
            }
            return run(directory, {origin: {kind: "local", path: file, file: true}}, {});
        });
    }
    const network = await cliNetwork(context.stateRoot);
    const diagnostics = recorder(context);
    const markets = cliMarkets(context, network, diagnostics);
    try {
        const acquired = await acquireRemote(spec, {profile: NEUROBOOK_PROFILE, fetch: network.egress.fetchFor(), route: network.egress.routeFor(), mirrors: network.mirrors, relaxRemote: network.relaxRemote, markets});
        if (!acquired.ok) throw sourceFailed(acquired);
        return await runAcquired(acquired, run, markets);
    } finally {
        await diagnostics.flush();
    }
}

/** 把取得的包放进系统临时目录再跑 `run`，用完删掉；来源与固定取自取得的结果。结束时释放 git 来源的克隆目录。 */
async function runAcquired<T>(acquired: Acquisition, run: (directory: string, options: InstallOptions, source: AcquiredSource) => Promise<T>, markets?: Markets): Promise<T> {
    try {
        return await inScratch(async (scratch) => {
            const directory = join(scratch, "package");
            try {
                await acquired.fill(directory, new AbortController().signal);
            } catch (error) {
                const known = failureOfThrown(error);
                if (known !== null) throw sourceFailed(known);
                throw error;
            }
            return run(directory, {origin: acquired.origin, pinned: acquired.pinned}, {...(acquired.confirm === undefined ? {} : {confirm: acquired.confirm}), ...(markets === undefined ? {} : {markets})});
        });
    } finally {
        // git 来源的克隆在另一个临时目录里；`fill` 没跑到时在这里释放。
        await acquired.release?.();
    }
}

/** 在系统临时目录里建一个目录跑 `task`，结束（成功或失败）就整个删掉。 */
async function inScratch<T>(task: (scratch: string) => Promise<T>): Promise<T> {
    const scratch = await mkdtemp(join(tmpdir(), "nbook-plugin-"));
    try {
        return await task(scratch);
    } finally {
        await rm(scratch, {recursive: true, force: true});
    }
}

/** 与确认框同一组信息：做什么、发布者、来源、仓库、贡献，再接上要留意的事、降级说明与受阻的插件。 */
/** 市场来源的预览多两行：哪个市场、官方还是第三方；索引自称的发布者与清单不同时列出来，免得当成真正的发布者。 */
function marketLines(market: InstallPreview["market"]): string[] {
    if (market === undefined) return [];
    return [
        `市场：${market.displayName ?? market.key}（${market.official ? "官方市场" : `第三方市场 ${market.key}，没有经过 NeuroBook 审核`}）`,
        ...(market.marketPublisher === undefined ? [] : [`市场写的发布者是“${market.marketPublisher}”，发布者以清单为准`]),
    ];
}

/** 给预览补上市场信息（来源是市场时）。 */
async function withMarketInfo(preview: InstallPreview, source: AcquiredSource): Promise<InstallPreview> {
    if (source.markets === undefined || preview.origin.kind !== "market") return preview;
    const read = await source.markets.entries();
    if (!read.ok) return preview;
    const market = marketOfPreview(read.entries, preview);
    return market === undefined ? preview : {...preview, market};
}

function previewLines(preview: InstallPreview, installOptions: InstallOptions): string[] {
    const {id, version, installed, relation, blocked, unchecked} = preview;
    return [
        relation === "install" ? `安装 ${id}@${version}` : relation === "same-content" ? `更新 ${id}@${version} 的来源记录（内容与已装版本相同，不复制文件）` : `${relation === "upgrade" ? "升级" : "降级"} ${id}：${installed ?? ""} → ${version}`,
        `发布者：${preview.publisher}${preview.displayName === null ? "" : `；显示名：${preview.displayName}`}`,
        `来源：${originText(preview.origin)}${installOptions.pinned === true ? "（指定了版本，装上即固定）" : ""}`,
        ...marketLines(preview.market),
        ...(preview.repository === null ? [] : [`代码仓库：${preview.repository}`]),
        `带有：${contributesText(preview.contributes)}`,
        ...warningsOf(preview),
        ...(relation === "downgrade" ? ["降级后新版本迁移过的插件数据可能读不了。"] : []),
        ...(blocked.length === 0 ? [] : ["重启后会受阻的插件：", ...blocked.map((item) => `  - ${item.plugin}（${item.entries.join("、")}）：${item.reason}${item.range === undefined ? "" : ` 要求 ${item.range}`}`)]),
        ...(unchecked.length === 0 ? [] : [`清单读不了、没有核对的插件：${unchecked.join("、")}`]),
    ];
}

export function installPlugin(context: PluginContext, source: string, options: {readonly yes: boolean}): Promise<void> {
    return withInventory(context, ({inventory}) => withSource(context, source, async (folder, installOptions, acquired) => {
        const inspected = await inventory.inspect(folder, installOptions);
        if (!inspected.ok) throw withHint(failed(inspected), inspected.code);
        const preview = {...inspected, value: await withMarketInfo(inspected.value, acquired)};
        const {relation, blocked} = preview.value;
        context.output.hint(TRUST);
        const lines = previewLines(preview.value, installOptions);
        // 与确认框同一组要用户留意的事（plugin-sources 输出 11、20）：降级、有受阻插件，或来源变了、安装目录被改过、仓库地址变了、
        // 新增服务端代码或 Agent 工具。没有 `--yes` 时只打印，不安装。
        // 只写 id 而装到第三方市场的东西（plugin-marketplace 输出 6）也要明确同意：用户没有指名过这个市场。
        if ((relation === "downgrade" || blocked.length > 0 || acquired.confirm !== undefined || hasReminders(remindersOf(preview.value))) && !options.yes) {
            throw new CliFailure("confirmation-required", {zh: `${lines.join("\n")}\n要继续，加 --yes 再运行一次。`, en: "Confirmation required, see preview; run again with --yes to continue"}, 2, {preview: preview.value, origin: preview.value.origin});
        }
        const done = await inventory.install(folder, installOptions);
        if (!done.ok) throw withHint(failed(done), done.code);
        context.output.result(`${lines.join("\n")}\n已写入 ${context.stateRoot} 的插件登记表，${RESTART}`, {preview: preview.value, origin: preview.value.origin, pinned: done.value.pinned ?? false, plugin: done.value, stateRoot: context.stateRoot, restartRequired: true});
    }));
}

/** 命令行特有的补充：作者最常撞上的两种失败，告诉他下一步。 */
function withHint(failure: CliFailure, code: string): CliFailure {
    if (code === "path-rejected") return new CliFailure(failure.code, {zh: `${failure.text}\n确认这个路径存在，并且是 nbooke build 构建出的 dist 目录，或 nbooke pack 打出的 .nbook.zip 插件包。`, en: `${failure.message}; the path must be the dist directory built by nbooke build or a .nbook.zip packed by nbooke pack`}, 1, failure.fields);
    if (code === "already-installed") return new CliFailure(failure.code, {zh: `${failure.text}\n开发中改了代码不想改版本号：用 nbooke build --dev 构建，每次得到一个更新的开发版本号。`, en: `${failure.message}; use nbooke build --dev to get a new development version on every build`}, 1, failure.fields);
    return failure;
}

export function setPluginEnabled(context: PluginContext, id: string, enabled: boolean): Promise<void> {
    return withInventory(context, async ({inventory}) => {
        const done = await inventory.setEnabled(id, enabled);
        if (!done.ok) throw failed(done);
        context.output.result(`${id} 已${enabled ? "启用" : "禁用"}，${RESTART}`, {plugin: done.value, restartRequired: true});
    });
}

export function uninstallPlugin(context: PluginContext, id: string): Promise<void> {
    return withInventory(context, async ({inventory}) => {
        const done = await inventory.uninstall(id);
        if (!done.ok) throw failed(done);
        context.output.result(`${id} 已标记为卸载，${RESTART}插件的私有数据保留。`, {plugin: done.value, restartRequired: true});
    });
}

// ---------------------------------------------------------------- 检查更新、更新、固定

/**
 * 命令行的检查更新环境：登记表里的目标、命令行自己的网络出口，以及服务端写的检查状态（只读，当缓存用：Atom 的 ETag 与包说明
 * 让重复检查只为新标签发请求）。命令行自己的检查结果只留在这一次命令里，不写回状态文件——那个文件只有服务端写
 * （plugin-sources“副作用与数据”）。
 */
async function updateEnvironment(context: PluginContext, inventory: PluginInventory) {
    const targets = await inventory.targets();
    if (!targets.ok) throw failed(targets);
    const network = await cliNetwork(context.stateRoot);
    const store = await openUpdateStore(join(context.stateRoot, "plugin-sources", "updates.json"), {readOnly: true});
    // 刷新失败的诊断不单独记：失败码已经在检查结果与命令的输出里。
    const markets = cliMarkets(context, network);
    const acquireOptions = {profile: NEUROBOOK_PROFILE, fetch: network.egress.fetchFor(), route: network.egress.routeFor(), mirrors: network.mirrors, relaxRemote: network.relaxRemote, cache: store, markets};
    const checker = createUpdateChecker({store, profile: NEUROBOOK_PROFILE, fetch: network.egress.fetchFor(), route: network.egress.routeFor(), mirrors: () => network.mirrors, relaxRemote: network.relaxRemote, now: () => Date.now(), markets});
    return {targets: targets.value, checker, acquireOptions, markets};
}

/** 检查结果里值得列出的：可更新、只有不兼容的新版本、检查失败。 */
function reportable(target: UpdateTarget, entry: UpdateEntry): boolean {
    return hasUpdate({latest: entry.latest, newestIncompatible: entry.newestIncompatible, checkedAt: entry.checkedAt, error: entry.error}, target.version) || entry.newestIncompatible !== null || entry.error !== null;
}

/** `plugin outdated`：立即检查（不受自动检查开关与 24 小时的限制），列出可更新、只有不兼容新版本与检查失败的插件。 */
export function outdatedPlugins(context: PluginContext): Promise<void> {
    return withInventory(context, async ({inventory}) => {
        const {targets, checker, markets} = await updateEnvironment(context, inventory);
        // 市场来源的检查只读缓存；这是用户要“立即检查”，所以先把启用的市场刷新一遍（失败的留旧缓存，检查里会标出）。
        await markets.refresh();
        await recordBanNotices(context);
        const checked = await checker.check(targets);
        const rows = checked.flatMap(({id, entry}) => {
            const target = targets.find((candidate) => candidate.id === id)!;
            return reportable(target, entry) ? [{target, entry}] : [];
        });
        const plugins = rows.map(({target, entry}) => ({
            id: target.id,
            installed: target.version,
            latest: entry.latest,
            newestIncompatible: entry.newestIncompatible,
            error: entry.error,
        }));
        const text = rows.length === 0
            ? "没有可更新的插件。"
            : rows.map(({target, entry}) => {
                const upgrade = hasUpdate({latest: entry.latest, newestIncompatible: entry.newestIncompatible, checkedAt: entry.checkedAt, error: entry.error}, target.version);
                const notes = [
                    ...(upgrade ? [`可更新到 ${entry.latest ?? ""}`] : []),
                    ...(entry.newestIncompatible === null ? [] : [`${entry.newestIncompatible} 要求更新 ${NEUROBOOK_PROFILE.productName}`]),
                    ...(entry.error === null ? [] : [`检查失败（${entry.error.code}）：${entry.error.detail}`]),
                ];
                return `${target.id}  ${target.version}  ${notes.join("；")}`;
            }).join("\n");
        context.output.result(text, {plugins});
    });
}

/** `plugin pin`、`plugin unpin`：只改登记表里的固定，不需要重启。 */
export function setPluginPinned(context: PluginContext, id: string, pinned: boolean): Promise<void> {
    return withInventory(context, async ({inventory}) => {
        const done = await inventory.setPinned(id, pinned);
        if (!done.ok) throw failed(done);
        const text = pinned
            ? `${id} 已固定在 ${done.value.version}，不再检查更新；取消固定用 nbook plugin unpin ${id}。`
            : `${id} 已取消固定，之后检查与更新会跟踪来源的最新版本。`;
        context.output.result(text, {plugin: done.value, pinned});
    });
}

interface UpdatedPlugin {
    readonly id: string;
    readonly from: string;
    readonly to: string;
}

/**
 * `plugin update [id…] [--yes]`：不给 id 时先立即检查，更新全部可更新的；给了 id 就只更新它们（重新求最新版本，不看检查结果）。
 * 逐个进行，遇到要确认的（降级以外的 plugin-sources 输出 11 提醒、有受阻的插件）而没有 `--yes` 就停下，已经更新好的不回滚，
 * 失败码 `confirmation-required` 的 `updated` 字段列出它们；遇到来源失败同样停下。更新写进登记表，重启后生效。
 */
export function updatePlugins(context: PluginContext, ids: ReadonlyArray<string>, options: {readonly yes: boolean}): Promise<void> {
    return withInventory(context, async ({inventory}) => {
        const {targets, checker, acquireOptions, markets} = await updateEnvironment(context, inventory);
        for (const id of ids) {
            if (!targets.some((target) => target.id === id)) throw new CliFailure("not-installed", {zh: `没有安装第三方插件 ${id}`, en: `No third-party plugin ${id} is installed`}, 1);
        }
        let chosen: UpdateTarget[];
        if (ids.length > 0) {
            chosen = ids.map((id) => targets.find((target) => target.id === id)!);
        } else {
            await markets.refresh();
            await recordBanNotices(context);
            const checked = await checker.check(targets);
            chosen = checked.flatMap(({id, entry}) => {
                const target = targets.find((candidate) => candidate.id === id)!;
                return hasUpdate({latest: entry.latest, newestIncompatible: entry.newestIncompatible, checkedAt: entry.checkedAt, error: entry.error}, target.version) ? [target] : [];
            });
        }
        const updated: UpdatedPlugin[] = [];
        const upToDate: string[] = [];
        for (const target of chosen) {
            const prepared = await prepareUpdate(target, acquireOptions);
            if (!prepared.ok) throw stoppedAfter(sourceFailed(prepared), updated);
            if (prepared.upToDate) {
                upToDate.push(target.id);
                continue;
            }
            await runAcquired(prepared.acquisition, async (folder, installOptions, acquired) => {
                const inspected = await inventory.inspect(folder, installOptions);
                if (!inspected.ok) throw stoppedAfter(withHint(failed(inspected), inspected.code), updated);
                const preview = {...inspected, value: await withMarketInfo(inspected.value, acquired)};
                const lines = previewLines(preview.value, installOptions);
                if ((preview.value.blocked.length > 0 || hasReminders(remindersOf(preview.value))) && !options.yes) {
                    context.output.hint(TRUST);
                    throw new CliFailure("confirmation-required", {zh: `${lines.join("\n")}\n要继续，加 --yes 再运行一次。${updated.length === 0 ? "" : `\n已经更新：${updated.map((item) => item.id).join("、")}（重启服务后生效）`}`, en: "Confirmation required, see preview; run again with --yes to continue. Plugins already updated are listed in updated"}, 2, {preview: preview.value, origin: preview.value.origin, updated});
                }
                const done = await inventory.install(folder, installOptions);
                if (!done.ok) throw stoppedAfter(withHint(failed(done), done.code), updated);
                context.output.hint(lines.join("\n"));
                updated.push({id: target.id, from: target.version, to: preview.value.version});
            }, markets);
        }
        const text = updated.length === 0
            ? "没有需要更新的插件。"
            : `${updated.map((item) => `${item.id}：${item.from} → ${item.to}`).join("\n")}\n已写入 ${context.stateRoot} 的插件登记表，${RESTART}`;
        context.output.result(text, {updated, upToDate, stateRoot: context.stateRoot, restartRequired: updated.length > 0});
    });
}

/** 停下的失败里带上已经更新好的插件：它们不回滚，调用方要知道。 */
function stoppedAfter(failure: CliFailure, updated: ReadonlyArray<UpdatedPlugin>): CliFailure {
    if (updated.length === 0) return failure;
    return new CliFailure(failure.code, {zh: `${failure.text}\n已经更新：${updated.map((item) => item.id).join("、")}（重启服务后生效）`, en: `${failure.message}; already updated: ${updated.map((item) => item.id).join(", ")} (effective after a restart)`}, failure.exitCode, {...failure.fields, updated});
}

// ---------------------------------------------------------------- 市场源（plugin-marketplace 输出 2 到 5、16）

/**
 * 命令行的市场管理：网络出口与镜像表同 `plugin install`（`cliNetwork`），官方市场的地址环境变量取进程环境。市场源与缓存在状态根的
 * `plugin-sources/` 下，与服务端写同一份文件、用同一个 `createMarkets`（服务端运行时命令行也能改，经写入锁互斥）。
 */
function cliMarkets(context: PluginContext, network: Awaited<ReturnType<typeof cliNetwork>>, diagnostics?: ReturnType<typeof recorder>): Markets {
    return createMarkets({
        root: join(context.stateRoot, "plugin-sources"),
        profile: NEUROBOOK_PROFILE,
        fetch: network.egress.fetchFor(),
        mirrors: () => network.mirrors,
        env: process.env,
        relaxRemote: network.relaxRemote,
        ...(diagnostics === undefined ? {} : {report: (event: string, error: unknown) => diagnostics.record({level: "warn", event, message: `市场管理：${event}`, error})}),
    });
}

async function openMarkets(context: PluginContext) {
    const network = await cliNetwork(context.stateRoot);
    const diagnostics = recorder(context);
    return {markets: cliMarkets(context, network, diagnostics), flush: diagnostics.flush};
}

/** 打开市场管理，跑完 `task` 后（失败也一样）等诊断写完。 */
async function withMarkets<T>(context: PluginContext, task: (markets: Awaited<ReturnType<typeof openMarkets>>["markets"]) => Promise<T>): Promise<T> {
    const opened = await openMarkets(context);
    try {
        return await task(opened.markets);
    } finally {
        await opened.flush();
    }
}

function marketFailed(failure: MarketFailure): CliFailure {
    return new CliFailure(failure.code, asGiven(failure.detail), 1);
}

const MARKET_STATE: Readonly<Record<MarketState, string>> = {unavailable: "官方市场尚未开放", fresh: "最新", stale: "旧副本", failed: "尚未取到"};

function marketLine(market: MarketStatus): string {
    const parts = [
        market.key,
        market.official ? "官方" : "第三方",
        market.official && !market.enabled ? "已停用" : MARKET_STATE[market.state],
        ...(market.displayName === null ? [] : [market.displayName]),
        ...(market.pluginCount === null ? [] : [`${String(market.pluginCount)} 个插件`]),
        ...(market.fetchedAt === null ? [] : [`更新于 ${new Date(market.fetchedAt).toISOString()}`]),
        market.url,
        ...(market.error === null ? [] : [`刷新失败（${market.error.code}）：${market.error.detail}`]),
    ];
    return parts.join("  ");
}

export function listMarkets(context: PluginContext): Promise<void> {
    return withMarkets(context, async (markets) => {
        const listed = await markets.list();
        if (!listed.ok) throw marketFailed(listed);
        context.output.result(listed.markets.map(marketLine).join("\n"), {markets: listed.markets});
    });
}

/** `plugin market add`：不带 `--yes` 只打印警告、以 2 退出，不联网也不写文件。 */
export function addMarket(context: PluginContext, address: string, options: {readonly yes: boolean; readonly publicKey?: string}): Promise<void> {
    if (!options.yes) {
        context.output.hint(MARKET_WARNING);
        return Promise.reject(new CliFailure("confirmation-required", {zh: `${MARKET_WARNING}\n要继续，加 --yes 再运行一次。`, en: "Confirmation required: plugins of third-party markets are not reviewed by NeuroBook; run again with --yes to continue"}, 2, {address}));
    }
    return withMarkets(context, async (markets) => {
        const added = await markets.add(address, options.publicKey);
        if (!added.ok) throw marketFailed(added);
        context.output.hint(MARKET_WARNING);
        context.output.result(`已添加市场 ${marketLine(added.market)}`, {market: added.market});
    });
}

export function removeMarket(context: PluginContext, key: string): Promise<void> {
    return withMarkets(context, async (markets) => {
        const removed = await markets.remove(key);
        if (!removed.ok) throw marketFailed(removed);
        context.output.result(`已移除市场 ${key}。从它装的插件照常使用，但不再检查更新，它的封禁也不再生效。`, {key});
    });
}

function outcomeLine(outcome: RefreshOutcome): string {
    if (!outcome.ok) return `${outcome.key}  刷新失败（${outcome.code}）：${outcome.detail}`;
    switch (outcome.kind) {
        case "unavailable": return `${outcome.key}  官方市场尚未开放，没有发请求`;
        case "disabled": return `${outcome.key}  已停用，没有刷新`;
        case "not-modified": return `${outcome.key}  没有变化（${String(outcome.pluginCount)} 个插件）`;
        case "updated": return `${outcome.key}  已更新（${String(outcome.pluginCount)} 个插件${outcome.problems.length === 0 ? "" : `，跳过 ${String(outcome.problems.length)} 项不合格的内容`}）`;
    }
}

/**
 * 刷新之后把新命中已安装插件的封禁记为待通知（plugin-marketplace 输出 12）：命令行没有窗口，服务端的窗口下次打开时补发。
 * 记不下来只提示，不让刷新失败：通知是补充，封禁本身按缓存判断，下次启动照样不加载。
 */
async function recordBanNotices(context: PluginContext): Promise<void> {
    const diagnostics = recorder(context);
    const synced = await syncNoticesFromRegistry(
        {pluginsRoot: join(context.stateRoot, "plugins"), sourcesRoot: join(context.stateRoot, "plugin-sources")},
        NEUROBOOK_PROFILE,
        {add: true, report: (event, error) => diagnostics.record({level: "warn", event: `plugins.${event}`, message: "记录待通知的封禁出错", error})},
    );
    if (!synced.ok) context.output.hint(`没有记下待通知的封禁：${synced.detail}`);
    await diagnostics.flush();
}

/** `plugin market refresh [key]`：不给 key 刷新全部启用且已开放的市场；有失败的以 1 退出，结果仍带每个市场的情形。 */
export function refreshMarkets(context: PluginContext, key: string | undefined): Promise<void> {
    return withMarkets(context, async (markets) => {
        const outcomes = await markets.refresh(key);
        await recordBanNotices(context);
        const text = outcomes.length === 0 ? "没有需要刷新的市场。" : outcomes.map(outcomeLine).join("\n");
        const failure = outcomes.find((outcome) => !outcome.ok);
        if (failure !== undefined && !failure.ok) throw new CliFailure(failure.code, {zh: text, en: "Some markets could not be refreshed, see results"}, 1, {results: outcomes});
        context.output.result(text, {results: outcomes});
    });
}

/** `plugin market enable|disable official`：只有官方市场能停用（第三方市场停用等于移除）。 */
export function setOfficialMarketEnabled(context: PluginContext, key: string, enabled: boolean): Promise<void> {
    if (key !== NEUROBOOK_PROFILE.officialMarket.key) return Promise.reject(new CliFailure("usage", {zh: `只有官方市场（${NEUROBOOK_PROFILE.officialMarket.key}）能${enabled ? "启用" : "停用"}；第三方市场用 plugin market remove 移除`, en: `Only the official market (${NEUROBOOK_PROFILE.officialMarket.key}) can be ${enabled ? "enabled" : "disabled"}; remove third-party markets with plugin market remove`}, 2));
    return withMarkets(context, async (markets) => {
        const done = await markets.setOfficialEnabled(enabled);
        if (!done.ok) throw marketFailed(done);
        context.output.result(`官方市场已${enabled ? "启用" : "停用"}。`, {key, enabled});
    });
}

// ---------------------------------------------------------------- 搜索（plugin-marketplace 输出 14、16）

/** `plugin search` 缺省与上限的项数；上限同插件页的远程合同。 */
const SEARCH_DEFAULT_LIMIT = 20;
const SEARCH_MAX_LIMIT = 200;

/** 一项结果写成一行：id、版本、市场、显示名，之后是状态说明（已装、待生效、要求更新的 NeuroBook）。 */
function searchLine(item: MarketSearchItem): string {
    const notes: string[] = [];
    if (item.installed !== null) {
        const pending = item.installed.pending.map((change) => (change.kind === "upgrade" ? `${PENDING.upgrade}到 ${change.version}` : PENDING[change.kind]));
        notes.push(`已安装 ${item.installed.version}${item.installed.fromThisMarket ? "" : "（不是从这个市场装的）"}`, ...pending);
    }
    if (item.latest === null && item.newestIncompatible !== null) {
        const {version, engines, missing} = item.newestIncompatible;
        notes.push(`没有兼容的版本：${version} ${missing === undefined ? `要求 NeuroBook ${engines}` : `需要 ${missing.join("、")}，当前 NeuroBook 没有`}`);
    }
    const parts = [
        item.id,
        item.latest === null ? "-" : item.latest.version,
        `${item.market.official ? "官方" : "第三方"}市场 ${item.market.key}`,
        ...(item.displayName === null ? [] : [item.displayName]),
        ...(item.description === null ? [] : [item.description]),
        ...(notes.length === 0 ? [] : [`（${notes.join("；")}）`]),
    ];
    return parts.join("  ");
}

/**
 * `plugin search <词> [--limit N]`：只搜启用市场的本地缓存，不联网（缓存由 `plugin market refresh` 与服务端的每日刷新更新）。
 * 与插件页的搜索同一个函数；已登记的插件标“已安装”。
 */
export function searchPlugins(context: PluginContext, query: string, options: {readonly limit?: string}): Promise<void> {
    const limit = options.limit === undefined ? SEARCH_DEFAULT_LIMIT : Number(options.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > SEARCH_MAX_LIMIT) {
        return Promise.reject(new CliFailure("usage", {zh: `--limit 要写 1 到 ${String(SEARCH_MAX_LIMIT)} 的整数：${options.limit ?? ""}`, en: `--limit takes an integer from 1 to ${String(SEARCH_MAX_LIMIT)}: ${options.limit ?? ""}`}, 2));
    }
    return withInventory(context, ({inventory}) => withMarkets(context, async (markets) => {
        const installed = async (): Promise<ReadonlyArray<InstalledPlugin>> => {
            const listed = await inventory.list();
            if (!listed.ok) throw failed(listed);
            return listed.value.plugins.filter((entry) => entry.source === "third-party").map((entry) => ({id: entry.id, version: entry.version, origin: entry.origin ?? null, pending: entry.pending}));
        };
        const found = await createMarketSearch({markets, profile: NEUROBOOK_PROFILE, installed}).search({query, limit});
        if (!found.ok) throw new CliFailure(found.code, asGiven(found.detail), 1);
        if (found.total > found.items.length) context.output.hint(`共 ${String(found.total)} 项，只列出前 ${String(found.items.length)} 项；用 --limit 多列一些，或写得更具体。`);
        const text = found.items.length === 0 ? "没有匹配的插件。" : found.items.map(searchLine).join("\n");
        context.output.result(text, {total: found.total, items: found.items});
    }));
}
