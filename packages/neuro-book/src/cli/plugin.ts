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
import type {DiagnosticInput} from "@notnotype/nb-runtime/diagnostics";

import {productPlugins} from "nbook/manifest";
import {createPluginInventory} from "nbook/plugin-platform/backend/inventory";
import type {InstallOptions, InventoryFailure, PluginInventory} from "nbook/plugin-platform/backend/inventory";
import {PackageInvalidError, packageFileAt, unpackPackageFile} from "nbook/plugin-platform/backend/sources/archive";
import {acquireRemote, failureOfThrown} from "nbook/plugin-platform/backend/sources/acquire";
import type {SourceFailure} from "nbook/plugin-platform/backend/sources/failure";
import {parseSourceSpec} from "nbook/plugin-platform/backend/sources/spec";
import {NO_INSTALLED_PLUGINS, previewInstalledPlugins} from "nbook/plugin-platform/backend/startup";
import type {StartupPlugins} from "nbook/plugin-platform/backend/startup";
import {originSourceChanged} from "nbook/plugin-platform/shared/origin";
import type {Origin} from "nbook/plugin-platform/shared/origin";
import type {ContributionSummary} from "nbook/plugin-platform/shared/package-format";
import type {InstallPreview, PendingChange, PluginListEntry} from "nbook/plugin-platform/shared/types";
import {NEUROBOOK_PROFILE} from "nbook/plugin-platform-profile";
import {queryNeuroBook} from "nbook/server/instance";
import type {InstanceInfo} from "nbook/server/instance";
import {readLedger} from "nbook/server/state-migrations/ledger";
import {STATE_MIGRATIONS} from "nbook/server/state-migrations/migrations";

import {cliNetwork} from "./egress";
import {CliFailure} from "./output";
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
 * 登记表是更早的格式时，命令行不读也不写它：迁移只在服务端启动时跑（docs/specs/runtime/state-migrations.md），命令行改写 v1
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
    const writtenBy = (value: unknown): string => (typeof value === "string" ? value : "未知版本");
    if (ledger.kind === "newer-schema" || (ledger.kind === "ok" && ledger.ledger.entries.some((entry) => !known.has(entry.id)))) {
        const by = writtenBy(ledger.kind === "newer-schema" ? ledger.writtenBy : ledger.kind === "ok" ? ledger.ledger.top.writtenBy : null);
        const message = `状态根已被更新的版本（${by}）整理过，本版本不认得它的插件登记表；请装回不低于该版本的 NeuroBook`;
        throw new CliFailure("startup-failed", `数据整理没有完成：${message}`, 1, {stateRoot: context.stateRoot, causes: [{source: "state-migration", reason: "newer", message}]});
    }
    if (schema === OLD_REGISTRY_SCHEMA) {
        // 迁移已经跑过却留下了 v1：它认不出这份登记表的形状，记了“留下的数据”就算完成，不会再跑。再提示“先启动一次”没有用。
        if (ledger.kind === "ok" && ledger.ledger.entries.some((entry) => entry.id === REGISTRY_MIGRATION_ID)) {
            throw new CliFailure("registry-failed", "插件登记表的格式认不出，启动时的数据整理跳过了它：按日志目录里数据整理的说明（left-data）改成新格式，或删掉 plugins/plugins.json 后重新安装插件", 1, {stateRoot: context.stateRoot});
        }
        throw new CliFailure("state-not-migrated", "插件登记表还是旧格式，迁移在服务端启动时进行：先运行一次 nbook start 或打开桌面版，再用 nbook plugin", 1, {stateRoot: context.stateRoot});
    }
}

async function inventoryFor(context: PluginContext): Promise<Opened> {
    const root = join(context.stateRoot, "plugins");
    await assertRegistryMigrated(context, root);
    const instance = await running(context.stateRoot);
    const startup = instance !== null ? startupOf(instance) : await previewInstalledPlugins({root, profile: NEUROBOOK_PROFILE, safeMode: false});
    const diagnostics = recorder(context);
    const inventory = createPluginInventory({
        root,
        profile: NEUROBOOK_PROFILE,
        builtin: productPlugins.map(({id, version}) => ({id, version})),
        startup: startup.registryProblem === null ? startup : NO_INSTALLED_PLUGINS,
        record: diagnostics.record,
    });
    return {inventory, instance, flush: diagnostics.flush};
}

function failed(failure: InventoryFailure): CliFailure {
    const problems = failure.problems ?? [];
    // 有逐条问题时 detail 已带着第一条，只列问题，不再重复 detail。
    if (problems.length === 0) return new CliFailure(failure.code, failure.detail, 1);
    const subject = failure.code === "catalog-invalid" ? "消息目录" : "插件清单";
    return new CliFailure(failure.code, `${subject}有 ${String(problems.length)} 处错误：\n${problems.map((problem) => `  - ${problem}`).join("\n")}`, 1, {problems});
}

const PENDING: Readonly<Record<PendingChange["kind"], string>> = {install: "重启后安装", uninstall: "重启后卸载", enable: "重启后启用", disable: "重启后禁用", upgrade: "重启后升级"};
const STATE: Readonly<Record<PluginListEntry["state"], string>> = {enabled: "已启用", disabled: "已禁用", uninstalling: "卸载中"};

function describeEntry(entry: PluginListEntry): string {
    const pending = entry.pending.map((change) => (change.kind === "upgrade" ? `${PENDING.upgrade}到 ${change.version}` : PENDING[change.kind]));
    const notes = [...pending, ...(entry.notLoaded === null ? [] : [`没有登记：${entry.notLoaded.detail || entry.notLoaded.code}`])];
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
    const parts = [
        ...(summary.serverCode ? ["服务端代码"] : []),
        ...(summary.browserCode ? ["界面代码"] : []),
        ...(summary.agentTools > 0 ? [`${String(summary.agentTools)} 个 Agent 工具`] : []),
        ...(summary.views > 0 ? [`${String(summary.views)} 个视图`] : []),
        ...(summary.skills > 0 ? [`${String(summary.skills)} 个 Skill`] : []),
        ...(summary.profiles > 0 ? [`${String(summary.profiles)} 个 Profile`] : []),
    ];
    return parts.length === 0 ? "没有贡献" : parts.join("、");
}

/** 预览里需要用户留意的几件事（plugin-sources 输出 11、14）；只提醒，不挡安装。 */
function warningsOf(preview: InstallPreview): string[] {
    return [
        ...(preview.originFrom !== null && originSourceChanged(preview.originFrom, preview.origin) ? [`来源变了：已装的来自 ${originText(preview.originFrom)}`] : []),
        ...(preview.modified ? ["安装目录里的文件与安装时不同，安装会替换它们。"] : []),
        ...(preview.repositoryChanged ? ["代码仓库地址与已装版本不同。"] : []),
        ...(preview.addedContributions.serverCode ? ["新版本新增了服务端代码。"] : []),
        ...(preview.addedContributions.agentTools > 0 ? [`新版本新增了 ${String(preview.addedContributions.agentTools)} 个 Agent 工具。`] : []),
    ];
}

/** 来源失败成命令行的失败：码与合同的失败码一致；限流带恢复时刻。 */
function sourceFailed(failure: SourceFailure): CliFailure {
    return new CliFailure(failure.code, failure.detail, 1, failure.code === "rate-limited" ? {retryAt: failure.retryAt ?? null} : {});
}

/**
 * 按来源写法取得插件文件夹，用完就删，再以文件夹和来源记录跑 `run`；不碰服务端的暂存区（命令行离线工作，服务端可能没在运行）：
 * - 本地文件夹：原样交给插件管理；
 * - 本地插件包（`.nbook.zip`）：解到系统临时目录，来源记为“插件包”；
 * - GitHub：经命令行自己的网络出口（`cliNetwork`）选版本、下载、解到系统临时目录，来源与固定由取得的结果给出；
 * - git：本机 `git` 克隆进系统临时目录，构建产物复制到上面那个目录（https 地址经出口选路）；
 * - 市场：这一版回 `source-invalid` 说明尚未支持（`acquireRemote` 的接入点）。
 */
async function withSource<T>(context: PluginContext, text: string, run: (directory: string, options: InstallOptions) => Promise<T>): Promise<T> {
    const parsed = parseSourceSpec(text, {exists: (path) => existsSync(resolve(context.cwd, path)), packageExtension: NEUROBOOK_PROFILE.packageExtension});
    if (!parsed.ok) {
        // 写成路径却找不到：作者最常撞上的情形，告诉他这里该是什么。
        const hint = parsed.detail.startsWith("找不到路径") ? "\n确认这个路径存在，并且是 nbooke build 构建出的 dist 目录，或 nbooke pack 打出的 .nbook.zip 插件包。" : "";
        throw new CliFailure(parsed.code, `${parsed.detail}${hint}`, 1);
    }
    if (parsed.hint !== undefined) context.output.hint(parsed.hint);
    const spec = parsed.spec;
    if (spec.kind === "local") {
        const source = resolve(context.cwd, spec.path);
        const file = await packageFileAt(source, NEUROBOOK_PROFILE.packageExtension);
        if (file === null) return run(source, {});
        return inScratch(async (scratch) => {
            const directory = join(scratch, "package");
            try {
                await unpackPackageFile(file, directory);
            } catch (error) {
                if (error instanceof PackageInvalidError) throw new CliFailure("package-invalid", `插件包不合格：${error.message}`, 1);
                throw error;
            }
            return run(directory, {origin: {kind: "local", path: file, file: true}});
        });
    }
    const network = await cliNetwork(context.stateRoot);
    const acquired = await acquireRemote(spec, {profile: NEUROBOOK_PROFILE, fetch: network.egress.fetchFor(), route: network.egress.routeFor(), mirrors: network.mirrors, relaxRemote: network.relaxRemote});
    if (!acquired.ok) throw sourceFailed(acquired);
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
            return run(directory, {origin: acquired.origin, pinned: acquired.pinned});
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

export function installPlugin(context: PluginContext, source: string, options: {readonly yes: boolean}): Promise<void> {
    return withInventory(context, ({inventory}) => withSource(context, source, async (folder, installOptions) => {
        const preview = await inventory.inspect(folder, installOptions);
        if (!preview.ok) throw withHint(failed(preview), preview.code);
        const {id, version, installed, relation, blocked, unchecked} = preview.value;
        context.output.hint(TRUST);
        const warnings = warningsOf(preview.value);
        const lines = [
            relation === "install" ? `安装 ${id}@${version}` : relation === "same-content" ? `更新 ${id}@${version} 的来源记录（内容与已装版本相同，不复制文件）` : `${relation === "upgrade" ? "升级" : "降级"} ${id}：${installed ?? ""} → ${version}`,
            `发布者：${preview.value.publisher}${preview.value.displayName === null ? "" : `；显示名：${preview.value.displayName}`}`,
            `来源：${originText(preview.value.origin)}${installOptions.pinned === true ? "（指定了版本，装上即固定）" : ""}`,
            ...(preview.value.repository === null ? [] : [`代码仓库：${preview.value.repository}`]),
            `带有：${contributesText(preview.value.contributes)}`,
            ...warnings,
            ...(relation === "downgrade" ? ["降级后新版本迁移过的插件数据可能读不了。"] : []),
            ...(blocked.length === 0 ? [] : ["重启后会受阻的插件：", ...blocked.map((item) => `  - ${item.plugin}（${item.entries.join("、")}）：${item.reason}${item.range === undefined ? "" : ` 要求 ${item.range}`}`)]),
            ...(unchecked.length === 0 ? [] : [`清单读不了、没有核对的插件：${unchecked.join("、")}`]),
        ];
        // 与确认框同一组要用户留意的事（plugin-sources 输出 11、20）：降级、有受阻插件，或来源变了、安装目录被改过、仓库地址变了、
        // 新增服务端代码或 Agent 工具。没有 `--yes` 时只打印，不安装。
        if ((relation === "downgrade" || blocked.length > 0 || warnings.length > 0) && !options.yes) {
            throw new CliFailure("confirmation-required", `${lines.join("\n")}\n要继续，加 --yes 再运行一次。`, 2, {preview: preview.value, origin: preview.value.origin});
        }
        const done = await inventory.install(folder, installOptions);
        if (!done.ok) throw withHint(failed(done), done.code);
        context.output.result(`${lines.join("\n")}\n已写入 ${context.stateRoot} 的插件登记表，${RESTART}`, {preview: preview.value, origin: preview.value.origin, pinned: done.value.pinned ?? false, plugin: done.value, stateRoot: context.stateRoot, restartRequired: true});
    }));
}

/** 命令行特有的补充：作者最常撞上的两种失败，告诉他下一步。 */
function withHint(failure: CliFailure, code: string): CliFailure {
    if (code === "path-rejected") return new CliFailure(failure.code, `${failure.message}\n确认这个路径存在，并且是 nbooke build 构建出的 dist 目录，或 nbooke pack 打出的 .nbook.zip 插件包。`, 1, failure.fields);
    if (code === "already-installed") return new CliFailure(failure.code, `${failure.message}\n开发中改了代码不想改版本号：用 nbooke build --dev 构建，每次得到一个更新的开发版本号。`, 1, failure.fields);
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
