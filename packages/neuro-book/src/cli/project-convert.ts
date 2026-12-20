/**
 * `nbook project convert-world [<引用或目录>] [--dry-run] [--yes]`（docs/specs/canon/conversion.md）：把 0.13 到 0.20 写的世界日志换成
 * 这一版的格式。直接读写磁盘，不要求实例在运行；与实例之间靠世界日志的锁互斥。
 */

import {stat} from "node:fs/promises";
import {homedir} from "node:os";
import {join} from "node:path";

import {findProject, pathReference} from "nbook/server/projects/find";
import {createProjectRegistry} from "nbook/server/projects/registry";

import {convertWorld, ConvertFailure} from "./convert-world";
import type {ConvertFailureCode, ConvertResult} from "./convert-world";
import type {ExternalContext} from "./external";
import {projectArgument} from "./external";
import {CliFailure} from "./output";

/** `--json` 里的英文诊断，按码一句；具体的原因（磁盘的报错、哪一段哪一行）在结果对象的 `detail` 与别的字段里。 */
const DIAGNOSTICS: Readonly<Record<ConvertFailureCode, string>> = {
    "format-unsupported": "The world log contains a format this command cannot convert",
    "log-invalid": "The old world log is not valid; nothing was changed",
    "binder-invalid": "The binder manifest cannot be read, so the chapter order is unknown; nothing was changed",
    "world-locked": "The world log is in use or its lock was lost; close NeuroBook and run the command again",
    "verify-failed": "The converted log did not pass verification; the original world was not changed",
    "read-failed": "The world or the manuscript cannot be read; nothing was changed",
    "write-failed": "Writing the backup or the new log failed; the original world was not changed",
    "restore-failed": "An interrupted conversion could not be restored; the original world is complete in the backup",
    "confirmation-required": "Some revisions can no longer be reverted after the conversion, see unrevertable; run again with --yes to accept that",
};

/** 参数指的作品目录：登记过的按短名、id 或目录（含子目录）找整本作品，没登记的认这个目录本身。 */
async function projectRoot(context: ExternalContext, target: string): Promise<string> {
    const registry = createProjectRegistry({cwd: context.cwd, stateRoot: context.stateRoot});
    const listed = await registry.list();
    const record = listed.ok ? await findProject(listed.value, target) : null;
    if (record !== null) return record.path;
    const directory = pathReference(target, {home: homedir()});
    if (directory !== null && (await stat(directory).catch(() => null))?.isDirectory() === true) return directory;
    // 登记表坏了而参数是目录时照样能转换；只有按短名找才离不开登记表。
    if (!listed.ok) throw new CliFailure(listed.reason, {zh: `项目登记表无法读取：${listed.detail}`, en: listed.detail}, 1);
    throw new CliFailure("project-not-found", {zh: `找不到作品 ${target}，它也不是一个存在的目录；运行 nbook project list 看已登记的作品`, en: `No project ${target}, and it is not an existing directory; run nbook project list`}, 1, {project: target});
}

export async function projectConvertWorld(context: ExternalContext, target: string | undefined, options: {readonly dryRun?: boolean; readonly yes?: boolean}): Promise<void> {
    const root = await projectRoot(context, target === undefined ? context.cwd : projectArgument(context.cwd, target));
    let result: ConvertResult;
    try {
        result = await convertWorld(root, {dryRun: options.dryRun === true, acceptUnrevertable: options.yes === true});
    } catch (error) {
        if (error instanceof ConvertFailure) throw new CliFailure(error.code, {zh: error.message, en: DIAGNOSTICS[error.code]}, error.code === "confirmation-required" ? 2 : 1, {project: root, detail: error.message, ...error.fields});
        throw error;
    }
    if (result.state === "nothing-to-do") {
        const text = result.log === "empty" ? `${root} 里没有世界日志，不用转换` : `${root} 的世界已经是新格式，不用转换`;
        context.output.result(`${text}${result.recovered ? "（上一次转换停在收尾，这次收好了）" : ""}`, {state: result.state, project: root});
        return;
    }
    const {report} = result;
    const review = Object.fromEntries(report.sections.filter((section) => section.review).map((section) => [section.id, section.items.length]));
    const total = Object.values(review).reduce((sum, count) => sum + count, 0);
    if (result.state === "dry-run") {
        context.output.result(result.text, {state: result.state, project: root, counts: report.counts, review});
        return;
    }
    if (result.leftover !== null) context.output.warn("leftover", `世界已经转换好，但暂存文件没删干净（${result.leftover}）；再运行一次这个命令会接着收`);
    const directory = join(root, result.directory);
    const {counts} = report;
    context.output.result([
        `世界已转换：${String(counts.revisions)} 条改动记录，${String(counts.after.entries)} 个条目，${String(counts.after.changes)} 拍，${String(counts.after.labels)} 个标签`,
        `报告：${join(directory, "report.md")}${total === 0 ? "" : `（${String(total)} 处要你核对）`}`,
        `原来的日志备份在：${join(directory, "log")}`,
        "NeuroBook 正开着这部作品的话，关掉它再重新打开",
    ].join("\n"), {state: result.state, project: root, backup: join(directory, "log"), report: join(directory, "report.md"), counts, review});
}
