/**
 * `nbook project check [<引用或目录>] [--fix]`（docs/specs/runtime/cli.md 输出 23，runtime.projects 输出 27 到 29）：作品检查的命令行别名。
 *
 * 与别的 `project` 子命令不同，`check` 不要求实例：
 * - 有实例：经实例的 `project_check` 检查（含插件加进来的检查项）。工具得 `project-not-found` 而参数是存在的目录时，目录没有登记，
 *   改为在本进程里检查这个目录。
 * - 没有实例（或实例不应答）：直接读登记表与磁盘，按 `findProject` 找整本作品，找不到而参数是目录时检查这个目录。
 * 本进程里只跑两项内置检查（直接导入，先例是 `skill init`）；插件贡献的检查在应用里才有，结果里标 `skipped` 并写明原因。
 * 结果文字与问题的形状是 `projects/shared/check.ts` 的同一份 `checkReport`，在线与离线的内置检查问题因此逐项相同。
 *
 * 实例卡住不应答（`instance-unresponsive`）时同样退到离线检查，并在结果里警告；启动中、停止中不降级。
 *
 * `--fix` 要实例且作品已登记：写入要经文件服务落在调用它的会话名下，本进程没有这条路。
 */

import {stat} from "node:fs/promises";
import {homedir} from "node:os";

import {manifestsCheck, MANIFESTS_CHECK_DECLARATION, MANIFESTS_CHECK_ID} from "nbook/plugins/files/backend/check/manifests";
import {IDENTITY_CHECK_DECLARATION, IDENTITY_CHECK_ID, identityCheck} from "nbook/plugins/projects/backend/check/identity";
import {runChecks, skippedPluginChecks} from "nbook/plugins/projects/backend/check/run";
import type {CheckEntry} from "nbook/plugins/projects/backend/check/run";
import {checkReport} from "nbook/plugins/projects/shared/check";
import {diskFiles} from "nbook/plugins/projects/backend/check/disk";
import {createProjectRegistry} from "nbook/server/projects/registry";
import {findProject, pathReference} from "nbook/server/projects/find";
import type {ProjectRecord} from "nbook/shared/projects";

import {CliFailure} from "./output";
import type {ExternalContext} from "./external";
import {projectArgument} from "./external";
import {invokeTool, printToolOutcome} from "./tool";
import type {ToolOutcome} from "./tool";

export interface CheckOptions {
    readonly fix?: boolean;
    readonly callId?: string;
}

/**
 * 两项内置检查：命令行进程里只有它们；在线时它们由各自的插件经 `projects.checks` 贡献，是同一份实现。按 id 排序与在线的
 * `CheckRegistry.entries()` 同序，结果文字里“检查项”的顺序才一致。
 */
const BUILT_IN: ReadonlyArray<CheckEntry> = [
    {id: IDENTITY_CHECK_ID, title: IDENTITY_CHECK_DECLARATION.title, implementation: identityCheck},
    {id: MANIFESTS_CHECK_ID, title: MANIFESTS_CHECK_DECLARATION.title, implementation: manifestsCheck},
].sort((a, b) => a.id.localeCompare(b.id));

const isDirectory = async (path: string): Promise<boolean> => (await stat(path).catch(() => null))?.isDirectory() === true;

/** 本进程里检查：`record` 是登记表里找到的那一本，没有时检查 `directory`。 */
async function checkHere(context: ExternalContext, record: ProjectRecord | null, directory: string, skipped: string): Promise<ToolOutcome> {
    const root = record?.path ?? directory;
    const results = await runChecks(BUILT_IN, {root, project: record === null ? null : {id: record.id, name: record.name}, files: diskFiles(root)});
    const report = checkReport(record?.name ?? directory, [...results, skippedPluginChecks(skipped)]);
    return {
        tool: "project_check",
        project: record === null ? null : {id: record.id, name: record.name, path: record.path},
        value: {status: report.failed ? "error" : "ok", ...(report.failed ? {code: "check-failed"} : {}), text: report.text, details: report.details, effect: "read"},
    };
}

function print(context: ExternalContext, outcome: ToolOutcome): void {
    const details = outcome.value.details as {readonly issues?: unknown} | undefined;
    printToolOutcome(context, outcome, details?.issues === undefined ? {} : {issues: details.issues});
}

/** 离线与“目录没有登记”共用：读登记表，找到整本作品或退到目录本身。 */
async function offline(context: ExternalContext, target: string, skipped: string): Promise<void> {
    const registry = createProjectRegistry({cwd: context.cwd, stateRoot: context.stateRoot});
    const listed = await registry.list();
    if (!listed.ok) throw new CliFailure(listed.reason, {zh: `项目登记表无法读取：${listed.detail}`, en: listed.detail}, 1);
    const record = await findProject(listed.value, target);
    if (record !== null) return print(context, await checkHere(context, record, record.path, skipped));
    const directory = pathReference(target, {home: homedir()});
    if (directory === null || !(await isDirectory(directory))) throw new CliFailure("project-not-found", {zh: `找不到作品 ${target}，它也不是一个存在的目录；运行 nbook project list 看已登记的作品`, en: `No project ${target}, and it is not an existing directory; run nbook project list`}, 1, {project: target});
    return print(context, await checkHere(context, null, directory, skipped));
}

export async function projectCheck(context: ExternalContext, target: string | undefined, options: CheckOptions): Promise<void> {
    const argument = target === undefined ? context.cwd : projectArgument(context.cwd, target);
    const fix = options.fix === true;
    let outcome: ToolOutcome;
    try {
        outcome = await invokeTool(context, {}, {tool: fix ? "project_fix" : "project_check", args: {project: argument}, ...(options.callId === undefined ? {} : {callId: options.callId})});
    } catch (error) {
        // 没有实例、或实例卡住不应答：检查读登记表与磁盘照常做（卡住时在结果里说明）；修复要实例，原样交出失败。
        // 启动中与停止中（instance-busy）不降级：它们是暂时的，等一等或重试能拿到完整的在线结果。
        if (!fix && error instanceof CliFailure && error.code === "no-instance") return offline(context, argument, "应用没有运行");
        if (!fix && error instanceof CliFailure && error.code === "instance-unresponsive") {
            context.output.warn("instance-unavailable", `实例没有应答（${error.message}），改为只跑内置检查；插件加进来的检查这次没有跑`, {cause: error.code});
            return offline(context, argument, "应用没有应答");
        }
        throw error;
    }
    if (outcome.value.status === "error" && outcome.value.code === "project-not-found") {
        const directory = pathReference(argument, {home: homedir()});
        const exists = directory !== null && await isDirectory(directory);
        if (fix) throw new CliFailure("project-not-found", {zh: exists ? `目录 ${argument} 没有登记为作品，--fix 只能修已登记的作品；先 nbook project add 登记它` : `找不到作品 ${argument}；运行 nbook project list 看已登记的作品`, en: exists ? `The directory ${argument} is not a registered project and --fix only repairs registered ones; run nbook project add first` : `No project ${argument}; run nbook project list`}, 1, {project: argument});
        if (exists) return offline(context, argument, "目录没有登记");
    }
    // 修完剩下 error 级问题时与 `check` 同样以 1 退出：脚本与 Agent 靠退出码判断“是否干净”。
    if (fix && outcome.value.status === "ok") {
        const left = (outcome.value.details as {readonly issues?: ReadonlyArray<{readonly severity?: unknown}>} | undefined)?.issues ?? [];
        if (left.some((issue) => issue.severity === "error")) outcome = {...outcome, value: {...outcome.value, status: "error", code: "check-failed"}};
    }
    print(context, outcome);
}
