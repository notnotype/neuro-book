/**
 * 跑一组检查与修复（docs/specs/runtime/projects.md 输出 27 到 29）：在线的工具与命令行离线共用这一份。差别只在传进来哪些检查：
 * 在线是 `projects.checks` 上全部已发布的贡献，离线只有两项内置检查。
 *
 * 一项检查抛错只让这一项变成 `failed`，其余照常；修复同理，抛错时这一项的可修问题留在 `left` 里并写明原因。
 */

import type {CheckContext, CheckImplementation, CheckIssue, CheckResult, FixContext, FixOutcome} from "nbook/plugins/projects/shared/check";

export interface CheckEntry {
    readonly id: string;
    readonly title: string;
    readonly implementation: CheckImplementation;
}

const reasonOf = (error: unknown): string => error instanceof Error ? error.message : String(error);

/** 检查之间不互相等：各读各的磁盘；结果顺序同入参。 */
export async function runChecks(entries: ReadonlyArray<CheckEntry>, context: CheckContext): Promise<CheckResult[]> {
    return Promise.all(entries.map(async (entry): Promise<CheckResult> => {
        try {
            return {id: entry.id, title: entry.title, status: "done", issues: await entry.implementation.run(context)};
        } catch (error) {
            return {id: entry.id, title: entry.title, status: "failed", reason: reasonOf(error)};
        }
    }));
}

/** 没有参与这次检查的“其它插件贡献的检查”：命令行离线（应用没有运行）或目录没有登记时，用一条跳过的结果交代。 */
export const skippedPluginChecks = (reason: string): CheckResult => ({id: "plugin-checks", title: "其它插件贡献的检查", status: "skipped", reason});

/**
 * 逐项修复：只对跑成了的检查里 `fixable` 的问题调它的 `fix`；写入是顺序的（一项修完再修下一项），因为都落在同一把清单锁与同一个
 * 项目实例上，并发没有好处。不可修的问题原样进 `left`。
 */
export async function fixChecks(entries: ReadonlyArray<CheckEntry>, results: ReadonlyArray<CheckResult>, context: FixContext): Promise<FixOutcome> {
    const fixed: CheckIssue[] = [];
    const left: CheckIssue[] = [];
    for (const result of results) {
        if (result.status !== "done") continue;
        const entry = entries.find((candidate) => candidate.id === result.id);
        const fixable = result.issues.filter((issue) => issue.fixable);
        left.push(...result.issues.filter((issue) => !issue.fixable && issue.severity !== "info"));
        if (fixable.length === 0) continue;
        if (entry?.implementation.fix === undefined) {
            left.push(...fixable);
            continue;
        }
        try {
            const outcome = await entry.implementation.fix(context, result.issues);
            fixed.push(...outcome.fixed);
            left.push(...outcome.left);
        } catch (error) {
            left.push(...fixable.map((issue) => ({...issue, message: `${issue.message}；修复没成：${reasonOf(error)}`})));
        }
    }
    return {fixed, left};
}
