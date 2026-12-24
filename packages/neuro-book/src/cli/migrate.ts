/**
 * `nbook migrate [<引用或目录>] [--state] [--all] [--status] [--dry-run] [--yes]`（docs/specs/runtime/cli.md 输出 29）：状态根迁移与
 * 作品迁移的统一入口。迁移本身在 `server/state-migrations/` 与 `server/project-migrations/`，这里只定目标、换成输出与退出码。
 *
 * 目标不明就停下，不猜：没给作品又没给 `--state`、`--all` 时，只有当前目录自己就是作品才动手。
 */

import {realpath, stat} from "node:fs/promises";
import {homedir} from "node:os";
import {join} from "node:path";

import {errno} from "@notnotype/nb-file-lock";

import {inspectProjectMigrations, previewProjectMigrations, PROJECT_LEDGER_FILE, runProjectMigrations} from "nbook/server/project-migrations/runner";
import type {ProjectMigrationFailure, ProjectMigrationItem, ProjectMigrationRun} from "nbook/server/project-migrations/runner";
import {findProject, pathReference} from "nbook/server/projects/find";
import {createProjectRegistry} from "nbook/server/projects/registry";
import {LEDGER_FILE, newerText} from "nbook/server/state-migrations/ledger";
import type {LedgerRefusal} from "nbook/server/state-migrations/ledger";
import {inspectStateMigrations, runStateMigrations} from "nbook/server/state-migrations/offline";
import type {OfflineStateOutcome, StateMigrationItem} from "nbook/server/state-migrations/offline";
import {MIGRATION_LOG} from "nbook/server/state-migrations/runner";
import {PRODUCT_VERSION} from "nbook/shared/product";
import type {ProjectRecord} from "nbook/shared/projects";

import type {ExternalContext} from "./external";
import {projectArgument} from "./external";
import {CliFailure} from "./output";

export interface MigrateFlags {
    readonly state?: boolean;
    readonly all?: boolean;
    readonly status?: boolean;
    readonly dryRun?: boolean;
    readonly yes?: boolean;
}

type Mode = "run" | "dry-run" | "status";

interface ProjectTarget {
    readonly path: string;
    /** 没登记的为 null。 */
    readonly record: ProjectRecord | null;
}

/** 一个目标的结果：`text` 给终端，`value` 是 `--json` 里 `targets` 的一项。 */
interface TargetReport {
    readonly text: string;
    readonly value: Readonly<Record<string, unknown>>;
}

/** `--json` 里的英文诊断，按码一句；具体原因在 `detail` 与别的字段里。没有列出的码用通用的一句。 */
const DIAGNOSTICS: Readonly<Record<string, string>> = {
    "format-unsupported": "The world log contains a format this command cannot convert",
    "log-invalid": "The old world log is not valid; nothing was changed",
    "binder-invalid": "The binder manifest cannot be read, so the chapter order is unknown; nothing was changed",
    "world-locked": "The world log is in use or its lock was lost; close NeuroBook and run the command again",
    "verify-failed": "The converted log did not pass verification; the original world was not changed",
    "read-failed": "The world or the manuscript cannot be read; nothing was changed",
    "write-failed": "Writing the backup or the new log failed; the original world was not changed",
    "restore-failed": "An interrupted conversion could not be restored; the original world is complete in the backup",
    "confirmation-required": "Some revisions can no longer be reverted after the conversion, see unrevertable; run again with --yes to accept that",
    "project-locked": "Another migration of this project is running or took over; run the command again when it has finished",
    "ledger-write-failed": "The migration ledger cannot be written",
};

const usage = (zh: string, en: string): CliFailure => new CliFailure("usage", {zh, en}, 2);
const MARKS: Readonly<Record<string, string>> = {applied: "已执行", pending: "待执行", interrupted: "待执行（上次没有做完）", "not-needed": "无需执行", blocked: "判断不了"};

/** 账本读不懂，或已被更新的版本整理过：两种账本同样的码与说法。 */
function refused(refusal: LedgerRefusal, subject: string, ledger: string, fields: Readonly<Record<string, unknown>>): CliFailure {
    if (refusal.reason === "ledger-unreadable") return new CliFailure("ledger-unreadable", {zh: `${subject}的迁移账本 ${ledger} 读不懂：${refusal.detail}；没有执行任何迁移。不要删掉账本，从备份或 Git 恢复它`, en: "The migration ledger cannot be read; nothing was run. Do not delete it, restore it from a backup"}, 1, {...fields, ledger, detail: refusal.detail});
    const {schema, writtenBy, unknown} = refusal;
    return new CliFailure("newer", {zh: newerText(subject, refusal), en: "The data was migrated by a newer NeuroBook; install that version or a later one"}, 1, {...fields, ledger, schema, writtenBy, unknown});
}

/* ---------- 状态根 ---------- */

function stateFailure(outcome: Exclude<OfflineStateOutcome, {ok: true}>, stateRoot: string): CliFailure {
    const fields = {kind: "state", stateRoot};
    if (outcome.reason === "ledger-unreadable" || outcome.reason === "newer") return refused(outcome, `状态根 ${stateRoot} `, join(stateRoot, LEDGER_FILE), fields);
    if (outcome.reason === "failed") {
        const log = join(stateRoot, MIGRATION_LOG);
        return new CliFailure(outcome.code, {zh: `状态根的迁移${outcome.migration === null ? "" : ` ${outcome.migration} `}没有完成（${outcome.code}）：${outcome.detail}；处理后再运行一次会接着做，详情见 ${log}`, en: DIAGNOSTICS[outcome.code] ?? `A state migration did not finish (${outcome.code}); fix the cause and run the command again`}, 1, {...fields, migration: outcome.migration, detail: outcome.detail, log});
    }
    const {claim} = outcome;
    switch (claim.reason) {
        case "running":
            return new CliFailure("instance-running", {zh: `状态根 ${stateRoot} 上有 NeuroBook 在运行（pid ${String(claim.instance.pid)}），关掉它再运行`, en: `NeuroBook is running on the state root ${stateRoot} (pid ${String(claim.instance.pid)}); stop it first`}, 1, {...fields, pid: claim.instance.pid});
        case "unresponsive":
            return new CliFailure("instance-unresponsive", {zh: `状态根 ${stateRoot} 上已有实例，但它没有应答（被暂停或卡住）；结束它之后再运行`, en: `The instance on the state root ${stateRoot} does not respond; end it first`}, 1, {...fields, detail: claim.detail});
        case "unwritable":
            return new CliFailure("state-root-unwritable", {zh: `状态根 ${stateRoot} 不可写：${claim.detail}`, en: `The state root ${stateRoot} is not writable: ${claim.detail}`}, 1, fields);
        case "failed":
            return new CliFailure("claim-failed", {zh: `无法认领状态根 ${stateRoot}：${claim.detail}`, en: `Cannot claim the state root ${stateRoot}: ${claim.detail}`}, 1, fields);
    }
}

const recorded = (item: {readonly version: string | null; readonly at: string | null}): string => (item.version === null && item.at === null ? "" : `（${[item.version, item.at].filter((part) => part !== null).join("，")}）`);
const stateLine = (item: StateMigrationItem): string => `  ${MARKS[item.state]!}  ${item.id}${item.state === "applied" ? recorded(item) : ""}`;

async function migrateState(context: ExternalContext, mode: Mode): Promise<TargetReport> {
    const {stateRoot} = context;
    const head = `状态根 ${stateRoot}`;
    if (mode === "run") {
        const outcome = await runStateMigrations({stateRoot, version: PRODUCT_VERSION, report: (event, error) => context.output.hint(`警告：${event}：${error instanceof Error ? error.message : String(error)}`)});
        if (!outcome.ok) throw stateFailure(outcome, stateRoot);
        const {applied, leftData} = outcome;
        for (const left of leftData) context.output.warn("left-data", `状态根的迁移 ${left.id} 留下了没有处理的数据（${left.event}），详情见 ${join(stateRoot, MIGRATION_LOG)}`, {migration: left.id, note: left.event, ...left.fields});
        const text = !outcome.exists ? `${head} 还不存在，不需要迁移` : applied.length === 0 ? `${head} 不需要迁移` : `${head} 迁移完成：\n${applied.map((id) => `  已执行  ${id}`).join("\n")}`;
        return {text, value: {kind: "state", path: stateRoot, state: applied.length === 0 ? "up-to-date" : "migrated", migrations: outcome.items.map((item) => ({...item, ran: applied.includes(item.id)}))}};
    }
    const inspected = await inspectStateMigrations(stateRoot);
    if (!inspected.ok) throw stateFailure(inspected, stateRoot);
    const pending = inspected.items.filter((item) => item.state !== "applied");
    const shown = mode === "status" ? inspected.items : pending;
    const text = !inspected.exists ? `${head} 还不存在，不需要迁移` : shown.length === 0 ? `${head} 不需要迁移` : [head, ...shown.map(stateLine), ...(mode === "dry-run" ? ["  （数据本来就是新布局的，执行时只记账、不改动）"] : [])].join("\n");
    return {text, value: {kind: "state", path: stateRoot, state: pending.length === 0 ? "up-to-date" : "pending", migrations: inspected.items}};
}

/* ---------- 作品 ---------- */

const nameOf = ({record, path}: ProjectTarget): string => (record === null ? `作品 ${path}` : `作品 ${record.name}（${path}）`);
const identified = ({record, path}: ProjectTarget): Record<string, unknown> => ({kind: "project", project: path, ...(record === null ? {} : {id: record.id, name: record.name})});

function projectFailure(outcome: LedgerRefusal | ProjectMigrationFailure, target: ProjectTarget): CliFailure {
    if (outcome.reason !== "failed") return refused(outcome, `${nameOf(target)} `, join(target.path, PROJECT_LEDGER_FILE), identified(target));
    const {code, detail, migration, fields} = outcome;
    return new CliFailure(code, {zh: `${nameOf(target)}：${detail}`, en: DIAGNOSTICS[code] ?? `A project migration did not finish (${code}); fix the cause and run the command again`}, code === "confirmation-required" ? 2 : 1, {...identified(target), migration, detail, ...fields});
}

function projectLine(item: ProjectMigrationItem): string {
    return `  ${MARKS[item.state === "pending" && item.interrupted ? "interrupted" : item.state]!}  ${item.id}  ${item.title}：${item.detail}${item.state === "applied" ? recorded(item) : ""}`;
}

const indented = (text: string): string => text.split("\n").map((line) => `  ${line}`).join("\n");

function itemValue({report, ...item}: ProjectMigrationRun): Record<string, unknown> {
    return {...item, ran: report !== null, ...(report === null ? {} : {changed: report.changed, result: report.details})};
}

async function migrateProject(context: ExternalContext, target: ProjectTarget, mode: Mode, accept: boolean): Promise<TargetReport> {
    const {path, record} = target;
    const base = {kind: "project", path, ...(record === null ? {} : {id: record.id, name: record.name})};
    const head = nameOf(target);
    if (mode === "status") {
        const inspected = await inspectProjectMigrations(path);
        if (!inspected.ok) throw projectFailure(inspected, target);
        const states = new Set(inspected.items.map((item) => item.state));
        return {text: [head, ...inspected.items.map(projectLine)].join("\n"), value: {...base, state: states.has("blocked") ? "blocked" : states.has("pending") ? "pending" : "up-to-date", migrations: inspected.items}};
    }
    const outcome = mode === "dry-run"
        ? await previewProjectMigrations(path)
        : await runProjectMigrations(path, {accept, report: (event, error) => context.output.hint(`警告：${event}：${error instanceof Error ? error.message : String(error)}`)});
    if (!outcome.ok) throw projectFailure(outcome, target);
    const ran = outcome.items.flatMap((item) => (item.report === null ? [] : [{id: item.id, report: item.report}]));
    for (const {id, report} of ran) for (const {code, text} of report.warnings) context.output.warn(code, text, {project: path, migration: id});
    const value = {...base, state: !outcome.changed ? "up-to-date" : mode === "dry-run" ? "pending" : "migrated", migrations: outcome.items.map(itemValue)};
    if (ran.length === 0) return {text: `${head} 不需要迁移：${outcome.items.map((item) => item.detail).join("；")}`, value};
    return {text: [`${head} ${mode === "dry-run" ? "预演，没有改动任何文件" : "迁移完成"}：`, ...ran.map(({id, report}) => `${id}\n${mode === "dry-run" ? report.text : indented(report.text)}`)].join("\n"), value};
}

/** 只有 ENOENT、ENOTDIR 算不在；没有权限这类错误照常抛出，不当成“不是作品”。 */
async function exists(path: string): Promise<boolean> {
    try {
        await stat(path);
        return true;
    } catch (error) {
        if (errno(error) === "ENOENT" || errno(error) === "ENOTDIR") return false;
        throw error;
    }
}

const isDirectory = async (path: string): Promise<boolean> => (await stat(path).catch(() => null))?.isDirectory() === true;

async function registered(context: ExternalContext): Promise<ReadonlyArray<ProjectRecord>> {
    const listed = await createProjectRegistry({cwd: context.cwd, stateRoot: context.stateRoot}).list();
    if (!listed.ok) throw new CliFailure(listed.reason, {zh: `项目登记表无法读取：${listed.detail}`, en: listed.detail}, 1);
    return listed.value;
}

/** 参数指的作品：登记过的按短名、id 或目录（含子目录）找整本，没登记的认这个目录本身（与 `project check` 相同）。 */
async function givenProject(context: ExternalContext, given: string): Promise<ProjectTarget> {
    const target = projectArgument(context.cwd, given);
    const directory = pathReference(target, {home: homedir()});
    let records: ReadonlyArray<ProjectRecord> = [];
    let unreadable: unknown = null;
    try {
        records = await registered(context);
    } catch (error) {
        // 登记表坏了而参数是目录时照样能迁移；只有按短名找才离不开登记表。
        if (directory === null || !(error instanceof CliFailure)) throw error;
        unreadable = error;
    }
    const record = await findProject(records, target);
    if (record !== null) {
        if (await isDirectory(record.path)) return {path: record.path, record};
        throw new CliFailure("project-missing", {zh: `作品 ${record.name} 的目录 ${record.path} 不在了；目录移动过的话，运行 nbook project add <新目录>`, en: `The directory of the project ${record.name} is missing: ${record.path}`}, 1, {project: record.path, id: record.id, name: record.name});
    }
    if (directory === null || !await isDirectory(directory)) {
        if (unreadable !== null) throw unreadable;
        throw new CliFailure("project-not-found", {zh: `找不到作品 ${target}，它也不是一个存在的目录；运行 nbook project list 看已登记的作品`, en: `No project ${target}, and it is not an existing directory; run nbook project list`}, 1, {project: target});
    }
    // 迁移会往目录里写账本：随手给的普通目录不动。身份文件丢了而世界还在的作品照样能迁移。
    if (!await exists(join(directory, ".nbook", "project.json")) && !await exists(join(directory, ".nbook", "world"))) throw new CliFailure("not-a-project", {zh: `${directory} 不是 NeuroBook 作品（里面没有 .nbook/project.json），没有改动它；给作品的根目录或短名`, en: `${directory} is not a NeuroBook project (no .nbook/project.json); nothing was changed`}, 1, {project: directory});
    return {path: directory, record: null};
}

/** 没给目标：当前目录自己是作品才用它。不向上找，也不认外层登记的作品，免得在子目录里动了整本书。 */
async function currentProject(context: ExternalContext): Promise<ProjectTarget> {
    if (!await exists(join(context.cwd, ".nbook", "project.json"))) {
        throw usage("当前目录不是 NeuroBook 作品，要说明迁移什么：\n  nbook migrate <作品目录>   迁移一部作品（也可以写短名）\n  nbook migrate --state      迁移状态根\n  nbook migrate --all        状态根与书架上的全部作品\n加 --status 只查看，加 --dry-run 只预演", "The current directory is not a NeuroBook project; use nbook migrate <project>, --state or --all");
    }
    const path = await realpath(context.cwd);
    // 登记表只用来显示短名，读不出来不碍事。
    const records = await registered(context).catch((error: unknown) => {
        if (error instanceof CliFailure) return [];
        throw error;
    });
    return {path, record: records.find((each) => each.path === path) ?? null};
}

/* ---------- 命令 ---------- */

/**
 * 状态根与全部已登记的作品。状态根没整理好就停：登记表也在状态根里，被更新的版本整理过时这一版更不该动作品。一部作品失败不影响
 * 后面的；最后以第一个失败的码结束，结果对象照样带全部目标。
 */
async function migrateAll(context: ExternalContext, mode: Mode, accept: boolean): Promise<void> {
    const reports: TargetReport[] = [];
    const failures: CliFailure[] = [];
    const attempt = async (identity: Readonly<Record<string, unknown>>, run: () => Promise<TargetReport>): Promise<boolean> => {
        try {
            reports.push(await run());
            return true;
        } catch (error) {
            if (!(error instanceof CliFailure)) throw error;
            failures.push(error);
            reports.push({text: `失败（${error.code}）：${error.text}`, value: {...error.fields, ...identity, state: "failed", code: error.code, message: error.message}});
            return false;
        }
    };
    if (await attempt({kind: "state", path: context.stateRoot}, () => migrateState(context, mode))) {
        for (const record of await registered(context)) {
            const base = {kind: "project", path: record.path, id: record.id, name: record.name};
            if (!await isDirectory(record.path)) {
                context.output.warn("project-missing", `作品 ${record.name} 的目录 ${record.path} 不在，跳过`, {project: record.path});
                reports.push({text: `作品 ${record.name}（${record.path}） 目录不在，跳过`, value: {...base, state: "missing", migrations: []}});
                continue;
            }
            await attempt(base, () => migrateProject(context, {path: record.path, record}, mode, accept));
        }
    }
    const text = reports.map((report) => report.text).join("\n\n");
    const targets = reports.map((report) => report.value);
    const first = failures[0];
    if (first !== undefined) throw new CliFailure(first.code, {zh: `有 ${String(failures.length)} 项没有完成\n\n${text}`, en: first.message}, first.exitCode, {mode, targets});
    context.output.result(text, {mode, targets});
}

export async function migrate(context: ExternalContext, target: string | undefined, flags: MigrateFlags): Promise<void> {
    if ([target !== undefined, flags.state === true, flags.all === true].filter(Boolean).length > 1) throw usage("作品、--state 与 --all 只能给一个", "Give only one of a project, --state and --all");
    if (flags.status === true && flags.dryRun === true) throw usage("--status 与 --dry-run 只能给一个", "Give only one of --status and --dry-run");
    if (target?.trim() === "") throw usage("作品不能为空", "The project must not be empty");
    const mode: Mode = flags.status === true ? "status" : flags.dryRun === true ? "dry-run" : "run";
    const accept = flags.yes === true;
    if (flags.all === true) return migrateAll(context, mode, accept);
    const report = flags.state === true ? await migrateState(context, mode) : await migrateProject(context, target === undefined ? await currentProject(context) : await givenProject(context, target), mode, accept);
    context.output.result(report.text, {mode, targets: [report.value]});
}
