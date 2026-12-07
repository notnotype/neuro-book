/**
 * 作者用的双树「故事编排」工作台有界视图（docs/specs/plot/author-ui.md 输出 7–9）。
 *
 * 始终先在完整有效变更图（裁剪、分页、剧情线筛选前）上调用 `computeCausalHints` 算出互斥三类待收编
 * （`unlinked` / `rootless` / `dangling`）与非阻断倒置提示（`inversions`），以及各承载节点（前史 / 每章 / 未排章 /
 * 原章已移出）的计数；再按请求筛选并生成 160 字截断的轻量摘要拍 `WorkshopBeat` 供 `nbook.plot/author` 游标分页。
 * 单拍完整 `text` / `patches` / `told` 由前端点开拍时按 id 调 `canonWorldContract.object` 读取。
 */

import {ChapterOrder, compareIds, compareRanks, placementRank} from "@notnotype/nb-canon/schema";
import type {BinderNode, CanonReadView, ChapterItem, Mode, Placement, ReadPosition, StoryChange} from "@notnotype/nb-canon/schema";

import {computeCausalHints} from "nbook/plugins/canon/shared/contracts";
import type {CausalChangeHint, CausalInboxKind, CausalInversion} from "nbook/plugins/canon/shared/contracts";

import {MARK_IDS} from "../../shared/declarations";
import {perViewCache} from "../view-cache";
import {plotLineDetails} from "./lines";
import type {PlotLineSummary} from "./lines";

/** 摘要拍短文本上限（按 Unicode 码点计，避免截断代理对）。 */
export const WORKSHOP_TEXT_LIMIT = 160;
const WORKSHOP_CAST_LIMIT = 12;
const WORKSHOP_PATCH_ENTRIES_LIMIT = 8;

export type WorkshopCarrierFilter =
    | {readonly kind: "prehistory"}
    | {readonly kind: "unscheduled"}
    | {readonly kind: "orphaned"}
    | {readonly kind: "chapter"; readonly chapter: string};

export type WorkshopCausalFilter = CausalInboxKind | "inverted";

export interface WorkshopFilter {
    readonly carrier?: WorkshopCarrierFilter;
    readonly plotline?: string;
    readonly causal?: WorkshopCausalFilter;
    readonly includeInactive?: boolean;
}

export interface WorkshopCastSummary {
    readonly who?: string;
    readonly as?: string;
    readonly label?: string;
    readonly role: "present" | "mentioned";
}

export interface WorkshopMarkSummary {
    readonly kind: "node" | "reveal" | "presentLearns" | "other";
    readonly target?: string;
    readonly role?: string;
    readonly mode?: string;
    readonly rawKind?: string;
}

export interface WorkshopBeat {
    readonly id: string;
    readonly kind: StoryChange["kind"];
    readonly status: StoryChange["status"];
    readonly nature: "event" | "narration" | "fork";
    readonly at: Placement;
    readonly placedOn: string;
    /** 章节安放的章已不在当前活页夹章序中（归入「原章已移出」，保留原 `at`）。 */
    readonly orphaned: boolean;
    readonly text: string;
    readonly textTruncated?: true;
    readonly lines: readonly string[];
    readonly causedBy: readonly string[];
    readonly standalone: boolean;
    readonly cast: readonly WorkshopCastSummary[];
    readonly castTotal: number;
    readonly patchCount: number;
    readonly patchEntries: readonly string[];
    readonly marksSummary: readonly WorkshopMarkSummary[];
    readonly links: readonly {readonly kind: string; readonly plan: string}[];
    readonly hasChapterTelling: boolean;
    readonly causal: CausalChangeHint;
}

export interface ChapterBeatCounts {
    readonly total: number;
    readonly written: number;
    readonly plan: number;
    readonly unlinked: number;
    readonly inverted: number;
    readonly crossChapterEdges: number;
}

export interface WorkshopCounts {
    readonly totalActive: number;
    readonly prehistory: number;
    readonly unscheduled: number;
    readonly orphaned: number;
    readonly byChapter: Readonly<Record<string, ChapterBeatCounts>>;
    readonly causal: {
        readonly unlinked: number;
        readonly rootless: number;
        readonly dangling: number;
        readonly inverted: number;
    };
}

export interface WorkshopSnapshotInput {
    readonly chapters: readonly ChapterItem[];
    readonly groups: readonly BinderNode[];
}

export interface WorkshopBuildResult {
    readonly chapters: readonly ChapterItem[];
    readonly groups: readonly BinderNode[];
    readonly counts: WorkshopCounts;
    readonly orphanedChapters: readonly {readonly chapter: string; readonly count: number}[];
    readonly plotLines: readonly PlotLineSummary[];
    readonly items: readonly WorkshopBeat[];
    readonly total: number;
}

const EMPTY_CAUSAL: CausalChangeHint = {activeCauses: [], activeEffects: [], danglingCauses: [], inbox: null, inversions: []};

function truncateText(text: string): {readonly text: string; readonly truncated: boolean} {
    if (text.length <= WORKSHOP_TEXT_LIMIT) return {text, truncated: false};
    const points = [...text];
    if (points.length <= WORKSHOP_TEXT_LIMIT) return {text, truncated: false};
    return {text: `${points.slice(0, WORKSHOP_TEXT_LIMIT).join("")}…`, truncated: true};
}

function summarizeMarks(change: StoryChange): WorkshopMarkSummary[] {
    const out: WorkshopMarkSummary[] = [];
    for (const telling of change.told) {
        for (const mark of telling.marks ?? []) {
            if (mark.kind === MARK_IDS.node && typeof mark.foreshadow === "string") {
                out.push({kind: "node", target: mark.foreshadow, ...(typeof mark.role === "string" ? {role: mark.role} : {})});
            } else if (mark.kind === MARK_IDS.reveal && typeof mark.point === "string") {
                out.push({kind: "reveal", target: mark.point, ...(typeof mark.mode === "string" ? {mode: mark.mode} : {})});
            } else if (mark.kind === MARK_IDS.presentLearns && typeof mark.point === "string") {
                out.push({kind: "presentLearns", target: mark.point});
            } else {
                out.push({kind: "other", rawKind: mark.kind});
            }
        }
    }
    return out;
}

function carrierGroup(at: Placement, chapterSet: ReadonlySet<string>): number {
    if (at.kind === "prehistory") return 0;
    if (at.kind === "chapter") return chapterSet.has(at.chapter) ? 1 : 2;
    return 3;
}

function compareChanges(order: ChapterOrder, chapterSet: ReadonlySet<string>, left: StoryChange, right: StoryChange): number {
    const rankLeft = placementRank(order, left.at);
    const rankRight = placementRank(order, right.at);
    if (rankLeft !== null && rankRight !== null) {
        const cmp = compareRanks(rankLeft, rankRight);
        if (cmp !== 0) return cmp;
    } else {
        const groupCmp = carrierGroup(left.at, chapterSet) - carrierGroup(right.at, chapterSet);
        if (groupCmp !== 0) return groupCmp;
        if (left.at.kind === "chapter" && right.at.kind === "chapter") {
            const chapterCmp = compareIds(left.at.chapter, right.at.chapter);
            if (chapterCmp !== 0) return chapterCmp;
            const keyCmp = left.at.key - right.at.key;
            if (keyCmp !== 0) return keyCmp;
        }
    }
    return compareIds(left.id, right.id);
}

interface IndexedWorkshop {
    readonly beats: readonly WorkshopBeat[];
    readonly counts: WorkshopCounts;
    readonly orphanedChapters: readonly {readonly chapter: string; readonly count: number}[];
}

const graphCache = perViewCache<IndexedWorkshop>();

function indexWorkshop(view: CanonReadView): IndexedWorkshop {
    return graphCache(view, "", () => {
        const all = view.changes();
        const order = new ChapterOrder(view.chapters);
        const chapterSet = new Set(view.chapters);
        const hints = computeCausalHints(all, view.chapters);
        const activeById = new Map<string, StoryChange>();
        for (const change of all) {
            if (change.status === "active") activeById.set(change.id, change);
        }

        const chapterBuckets = new Map<string, {total: number; written: number; plan: number; unlinked: number; inverted: number; crossChapterEdges: number}>();
        const ensureBucket = (chapter: string) => {
            let bucket = chapterBuckets.get(chapter);
            if (bucket === undefined) {
                bucket = {total: 0, written: 0, plan: 0, unlinked: 0, inverted: 0, crossChapterEdges: 0};
                chapterBuckets.set(chapter, bucket);
            }
            return bucket;
        };
        const orphanCounts = new Map<string, number>();
        let totalActive = 0;
        let prehistory = 0;
        let unscheduled = 0;
        let orphaned = 0;

        for (const change of activeById.values()) {
            totalActive += 1;
            const hint = hints.byId.get(change.id) ?? EMPTY_CAUSAL;
            if (change.at.kind === "prehistory") {
                prehistory += 1;
            } else if (change.at.kind === "unscheduled") {
                unscheduled += 1;
            } else if (!chapterSet.has(change.at.chapter)) {
                orphaned += 1;
                orphanCounts.set(change.at.chapter, (orphanCounts.get(change.at.chapter) ?? 0) + 1);
            } else {
                const chapter = change.at.chapter;
                const bucket = ensureBucket(chapter);
                bucket.total += 1;
                if (change.kind === "written") bucket.written += 1;
                else bucket.plan += 1;
                if (hint.inbox === "unlinked") bucket.unlinked += 1;
                if (hint.inversions.length > 0) bucket.inverted += 1;
                for (const causeId of hint.activeCauses) {
                    const cause = activeById.get(causeId);
                    if (cause === undefined) continue;
                    if (cause.at.kind !== "chapter" || cause.at.chapter !== chapter) bucket.crossChapterEdges += 1;
                }
                for (const effectId of hint.activeEffects) {
                    const effect = activeById.get(effectId);
                    if (effect === undefined) continue;
                    if (effect.at.kind !== "chapter" || effect.at.chapter !== chapter) bucket.crossChapterEdges += 1;
                }
            }
        }

        const sorted = [...all].sort((left, right) => compareChanges(order, chapterSet, left, right));
        const beats: WorkshopBeat[] = sorted.map((change) => {
            const short = truncateText(change.text);
            const castAll = change.cast ?? [];
            const patchEntries: string[] = [];
            const seenEntries = new Set<string>();
            for (const patch of change.patches) {
                if (seenEntries.has(patch.at.entry)) continue;
                seenEntries.add(patch.at.entry);
                patchEntries.push(patch.at.entry);
                if (patchEntries.length >= WORKSHOP_PATCH_ENTRIES_LIMIT) break;
            }
            const rawNature = (change as {readonly nature?: unknown}).nature;
            const nature: WorkshopBeat["nature"] = rawNature === "narration" ? "narration" : rawNature === "fork" ? "fork" : "event";
            return {
                id: change.id,
                kind: change.kind,
                status: change.status,
                nature,
                at: change.at,
                placedOn: change.at.line ?? "main",
                orphaned: change.at.kind === "chapter" && !chapterSet.has(change.at.chapter),
                text: short.text,
                ...(short.truncated ? {textTruncated: true as const} : {}),
                lines: [...change.lines],
                causedBy: [...(change.causedBy ?? [])],
                standalone: change.standalone === true,
                cast: castAll.slice(0, WORKSHOP_CAST_LIMIT).map((member) => ({
                    ...(member.who === undefined ? {} : {who: member.who}),
                    ...(member.as === undefined ? {} : {as: member.as}),
                    ...(member.label === undefined ? {} : {label: member.label}),
                    role: member.role,
                })),
                castTotal: castAll.length,
                patchCount: change.patches.length,
                patchEntries,
                marksSummary: summarizeMarks(change),
                links: change.links.map((link) => ({kind: link.kind, plan: link.plan})),
                hasChapterTelling: change.told.some((telling) => telling.source === "chapter"),
                causal: change.status === "active" ? (hints.byId.get(change.id) ?? EMPTY_CAUSAL) : EMPTY_CAUSAL,
            };
        });

        const byChapter: Record<string, ChapterBeatCounts> = {};
        for (const [chapter, bucket] of chapterBuckets) byChapter[chapter] = bucket;

        const orphanedChapters = [...orphanCounts.entries()]
            .sort((left, right) => compareIds(left[0], right[0]))
            .map(([chapter, count]) => ({chapter, count}));

        return {
            beats,
            counts: {
                totalActive,
                prehistory,
                unscheduled,
                orphaned,
                byChapter,
                causal: {
                    unlinked: hints.unlinked.length,
                    rootless: hints.rootless.length,
                    dangling: hints.dangling.length,
                    inverted: hints.inverted.length,
                },
            },
            orphanedChapters,
        };
    });
}

function matchesCarrier(beat: WorkshopBeat, carrier: WorkshopCarrierFilter): boolean {
    switch (carrier.kind) {
        case "prehistory":
            return beat.at.kind === "prehistory";
        case "unscheduled":
            return beat.at.kind === "unscheduled";
        case "orphaned":
            return beat.orphaned;
        case "chapter":
            return beat.at.kind === "chapter" && beat.at.chapter === carrier.chapter;
    }
}

function matchesCausal(beat: WorkshopBeat, causal: WorkshopCausalFilter): boolean {
    if (beat.status !== "active") return false;
    return causal === "inverted" ? beat.causal.inversions.length > 0 : beat.causal.inbox === causal;
}

export function authorWorkshop(
    snapshot: WorkshopSnapshotInput,
    view: CanonReadView,
    position: ReadPosition,
    mode: Mode,
    filter: WorkshopFilter = {},
): WorkshopBuildResult {
    const indexed = indexWorkshop(view);
    const items = indexed.beats.filter((beat) => {
        if (filter.includeInactive !== true && beat.status !== "active") return false;
        if (filter.carrier !== undefined && !matchesCarrier(beat, filter.carrier)) return false;
        if (filter.plotline !== undefined && !beat.lines.includes(filter.plotline)) return false;
        if (filter.causal !== undefined && !matchesCausal(beat, filter.causal)) return false;
        return true;
    });
    return {
        chapters: snapshot.chapters,
        groups: snapshot.groups,
        counts: indexed.counts,
        orphanedChapters: indexed.orphanedChapters,
        plotLines: plotLineDetails(view, position, mode),
        items,
        total: items.length,
    };
}

export type {CausalChangeHint, CausalInboxKind, CausalInversion};
