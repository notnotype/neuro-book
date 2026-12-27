/** 稿件地址与写作管线的章节怎么对上（docs/specs/writing/pipeline.md 的“窗口里的写作”）。 */

import type {FlowRunSummary} from "nbook/plugins/workflow/shared/contracts";

const PROJECT = "project://";
const BINDER = "manuscripts.binder/";
/** 写完没采用的稿子在稿面上缘提醒这么久；再久的从运行视图里找。 */
export const DRAFT_NOTICE_MS = 24 * 60 * 60 * 1000;

export const WRITING_FLOWS = {fast: "nbook.writing.fast", quality: "nbook.writing.quality", refine: "nbook.writing.refine-snapshot"} as const;
export type WritingTier = keyof typeof WRITING_FLOWS;

export interface ChapterTarget {
    /** `project://` 开头的地址。 */
    readonly address: string;
    readonly chapterId: string;
    /** 作品目录里的相对路径。 */
    readonly path: string;
}

/**
 * 活页夹里的章用章号（剧情那边也按它认章），别处的 Markdown 用相对路径：都稳定，也都不会撞。
 * 文件名的规则与 `canon/shared/binder-files.ts` 同源。
 */
export function chapterTarget(address: string | null | undefined): ChapterTarget | null {
    if (typeof address !== "string" || !address.startsWith(PROJECT) || !address.endsWith(".md")) return null;
    const path = address.slice(PROJECT.length);
    const number = path.startsWith(BINDER) ? /^(\d+)-/u.exec(path.slice(path.lastIndexOf("/") + 1))?.[1] : undefined;
    return {address, chapterId: number === undefined || Number(number) === 0 ? path : String(Number(number)), path};
}

export const tierOf = (flow: string): WritingTier | null => (Object.keys(WRITING_FLOWS) as WritingTier[]).find((tier) => WRITING_FLOWS[tier] === flow) ?? null;

/** 这一章最近的一次写作；`runs` 新的在前。 */
export function latestRun(runs: readonly FlowRunSummary[], chapterId: string): FlowRunSummary | null {
    return runs.find((run) => tierOf(run.flow) !== null && run.concurrencyKey === `writing:chapter:${chapterId}`) ?? null;
}

/** 能采用的候选：通过了硬门、没被回退。 */
export const usable = (snapshot: FlowRunSummary["snapshots"][number]): boolean => snapshot.gatePassed && snapshot.status !== "rolled_back";

/**
 * 稿面上缘要不要出现：在写、停下了还没处理，或写好了还没写进正文。写进去的、收起过的、放久了的都不出现。
 * `settled` 由调用方按服务端的提交记录判：运行上的“已选定”不等于写进去了。
 */
export function needsNotice(run: FlowRunSummary, settled: boolean, dismissed: ReadonlySet<string>, now: number): boolean {
    if (run.state === "running" || run.state === "waiting") return true;
    if (settled || dismissed.has(run.run) || run.state === "abandoned") return false;
    if (now - (run.endedAt ?? run.updatedAt) > DRAFT_NOTICE_MS) return false;
    return run.state === "failed" || run.snapshots.some(usable);
}
