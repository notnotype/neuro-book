/** 稿件地址与写作管线的章节怎么对上，哪几次运行还等着作者决定（docs/specs/writing/pipeline.md 的“窗口里的写作”）。 */

import type {FlowRunSummary} from "nbook/plugins/workflow/shared/contracts";

import type {SettledDraft} from "../shared/contracts";
import {RECORD_FLOW_ID, RECORD_KEY} from "../shared/match";

const PROJECT = "project://";
const BINDER = "manuscripts.binder/";
/** 没决定的稿在稿纸上留这么久；再久的从运行图里找，免得翻开旧章冒出早忘了的一稿。 */
export const DRAFT_WAIT_MS = 7 * 24 * 60 * 60 * 1000;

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

/** 能收下的候选：通过了硬门、没被回退。停在半截的也算，写出来的部分是好的。 */
export const usable = (snapshot: FlowRunSummary["snapshots"][number]): boolean => snapshot.gatePassed && snapshot.status !== "rolled_back";
/** 这次运行里要给作者看的一稿：最后一个能收下的。 */
export const bestOf = (run: FlowRunSummary): FlowRunSummary["snapshots"][number] | null => run.snapshots.findLast(usable) ?? null;

export const isWriting = (run: FlowRunSummary): boolean => run.state === "running" || run.state === "waiting";
/** 停着没做完：占着这一章，另写一版时让它让位；写出来的稿还在。 */
export const isStuck = (run: FlowRunSummary): boolean => run.state === "paused" || run.state === "failed" || run.state === "interrupted" || run.state === "incompatible";

const keyOf = (chapterId: string): string => `writing:chapter:${chapterId}`;
/** 写的是哪一章；不是写作的运行为 null。 */
export const chapterOfRun = (run: FlowRunSummary): string | null => (tierOf(run.flow) !== null && run.concurrencyKey.startsWith(keyOf("")) ? run.concurrencyKey.slice(keyOf("").length) : null);

/** 把节拍对上正文的那几次对的是哪一章；别的运行为 null。 */
export const matchedChapterOf = (run: FlowRunSummary): string | null => (run.flow === RECORD_FLOW_ID ? run.concurrencyKey.slice(RECORD_KEY.length) : null);

const writtenAt = (run: FlowRunSummary): number => (run.state === "abandoned" ? Date.parse(bestOf(run)?.createdAt ?? "") : run.updatedAt);

/**
 * 这一章还等着作者决定的运行，早的在前，一次一版：在写的，与上一次收下、退回之后写的。给下一版让了位的运行，写出来的稿照样等着，按写成的
 * 时候算。没写成的只留最新的一次（要说为什么），作者自己停下、一个字没留的不算。
 */
export function waitingRuns(runs: readonly FlowRunSummary[], decisions: readonly SettledDraft[], chapterId: string, now: number): readonly FlowRunSummary[] {
    const mine = decisions.filter((item) => item.chapterId === chapterId);
    const last = Math.max(-Infinity, ...mine.map((item) => item.at));
    const waiting = runs
        .filter((run) => chapterOfRun(run) === chapterId && (bestOf(run) !== null || (run.state !== "abandoned" && run.state !== "paused")) && !mine.some((item) => item.run === run.run))
        .filter((run) => isWriting(run) || (writtenAt(run) > last && now - writtenAt(run) < DRAFT_WAIT_MS))
        .sort((a, b) => a.createdAt - b.createdAt);
    return waiting.filter((run, index) => index === waiting.length - 1 || isWriting(run) || bestOf(run) !== null);
}
