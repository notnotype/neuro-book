/**
 * 作者用的「待定与约束」决策视图（docs/specs/plot/author-ui.md 输出 14–15）。
 *
 * 待定问题按到期章紧迫度排序（已到期在前，再按到期章序升序，无到期章在后）；已定与已关闭（放弃 / 被取代）按 id 稳定排序。
 */

import {compareIds} from "@notnotype/nb-canon/schema";
import type {CanonReadView, Decision, ReadPosition} from "@notnotype/nb-canon/schema";

import {MARK_IDS} from "../../shared/declarations";
import {perViewCache} from "../view-cache";

export const DECISION_SEGMENTS = ["pending", "decided", "closed", "all"] as const;
export type AuthorDecisionSegment = (typeof DECISION_SEGMENTS)[number];
export type DecisionStatus = Decision["status"];

export type AuthorDecisionAbout =
    | {readonly kind: "entry"; readonly id: string}
    | {readonly kind: "change"; readonly id: string}
    | {readonly kind: "address"; readonly entry: string; readonly path: string}
    | {readonly kind: "chapter"; readonly id: string}
    | {readonly kind: "decision"; readonly id: string}
    | {readonly kind: "diagnostic"; readonly id: string};

export interface AuthorDecisionSuggestion {
    readonly conclusion: string;
    readonly reason: string | null;
    readonly by: string | null;
}

export interface AuthorDecisionGroup {
    readonly id: string;
    readonly label: string;
    readonly changes: readonly string[];
}

export interface AuthorDecisionItem {
    readonly id: string;
    readonly text: string;
    readonly status: DecisionStatus;
    readonly due: string | null;
    /** 仅对 `pending` 且到期章存在于章序中且不晚于读取位置所在章时为 true。 */
    readonly overdue: boolean;
    readonly scope: {readonly from: string | null; readonly to: string | null} | null;
    readonly candidates: readonly string[];
    /** 几组设想拍的候选（与 `candidates` 二选一；在因果网里管，待定与约束页只读列出）。 */
    readonly groups: readonly AuthorDecisionGroup[];
    readonly chosen: string | null;
    readonly suggestion: AuthorDecisionSuggestion | null;
    readonly conclusion: string | null;
    readonly reason: string | null;
    readonly risks: string | null;
    readonly constraints: readonly string[];
    readonly supersededBy: string | null;
    readonly quote: string | null;
    readonly about: readonly AuthorDecisionAbout[];
    readonly marksCount: number;
    readonly guardPoints: readonly string[];
    readonly hintsCount: number;
}

export interface AuthorDecisionCounts {
    readonly pending: number;
    readonly decided: number;
    readonly superseded: number;
    readonly dropped: number;
    readonly closed: number;
    readonly all: number;
}

export interface AuthorDecisionsFilter {
    readonly segment?: AuthorDecisionSegment;
    readonly status?: DecisionStatus;
    readonly about?: {readonly kind: "entry" | "change" | "chapter" | "decision"; readonly id: string};
}

const cache = perViewCache<{readonly rows: readonly AuthorDecisionItem[]; readonly counts: AuthorDecisionCounts}>();

function actorKindOf(by: unknown): string | null {
    if (by === null || typeof by !== "object") return null;
    const kind = (by as {readonly kind?: unknown}).kind;
    return typeof kind === "string" ? kind : null;
}

function projectAbout(about: Decision["about"][number]): AuthorDecisionAbout {
    switch (about.kind) {
        case "address":
            return {kind: "address", entry: about.at.entry, path: about.at.path};
        case "diagnostic":
            return {kind: "diagnostic", id: about.id};
        default:
            return {kind: about.kind, id: about.id};
    }
}

function matchesAbout(decision: AuthorDecisionItem, target: NonNullable<AuthorDecisionsFilter["about"]>): boolean {
    return decision.about.some((item) => {
        if (target.kind === "entry" && item.kind === "address") return item.entry === target.id;
        return item.kind === target.kind && item.id === target.id;
    });
}

export function authorDecisions(
    view: CanonReadView,
    position: ReadPosition,
    filter: AuthorDecisionsFilter = {},
): {readonly rows: readonly AuthorDecisionItem[]; readonly counts: AuthorDecisionCounts} {
    const positionChapter = position.kind === "chapter" ? position.chapter : null;
    const base = cache(view, positionChapter ?? "", () => {
        const chapterIndex = new Map(view.chapters.map((id, index) => [id, index]));
        const nowIndex = positionChapter === null ? -1 : (chapterIndex.get(positionChapter) ?? -1);
        const all = view.decisions();

        let pending = 0;
        let decided = 0;
        let superseded = 0;
        let dropped = 0;

        const rows: AuthorDecisionItem[] = all.map((decision) => {
            if (decision.status === "pending") pending += 1;
            else if (decision.status === "decided") decided += 1;
            else if (decision.status === "superseded") superseded += 1;
            else dropped += 1;

            const due = decision.due ?? null;
            const dueIndex = due === null ? undefined : chapterIndex.get(due);
            const overdue = decision.status === "pending" && nowIndex >= 0 && dueIndex !== undefined && dueIndex <= nowIndex;
            const guardPoints: string[] = [];
            for (const mark of decision.marks ?? []) {
                if (mark.kind === MARK_IDS.guardReader && typeof mark.point === "string" && !guardPoints.includes(mark.point)) {
                    guardPoints.push(mark.point);
                }
            }
            const suggestion = decision.suggestion === undefined
                ? null
                : {conclusion: decision.suggestion.conclusion, reason: decision.suggestion.reason ?? null, by: actorKindOf(decision.suggestion.by)};

            return {
                id: decision.id,
                text: decision.text,
                status: decision.status,
                due,
                overdue,
                scope: decision.scope === undefined ? null : {from: decision.scope.from ?? null, to: decision.scope.to ?? null},
                candidates: [...(decision.candidates ?? [])],
                groups: (decision.groups ?? []).map((group) => ({id: group.id, label: group.label, changes: [...group.changes]})),
                chosen: decision.chosen ?? null,
                suggestion,
                conclusion: decision.conclusion ?? null,
                reason: decision.reason ?? null,
                risks: decision.risks ?? null,
                constraints: [...(decision.constraints ?? [])],
                supersededBy: decision.supersededBy ?? null,
                quote: decision.quote ?? null,
                about: decision.about.map(projectAbout),
                marksCount: (decision.marks ?? []).length,
                guardPoints,
                hintsCount: decision.hints.length,
            };
        });

        const statusRank: Readonly<Record<DecisionStatus, number>> = {pending: 0, decided: 1, superseded: 2, dropped: 3};
        rows.sort((left, right) => {
            const rankCmp = statusRank[left.status] - statusRank[right.status];
            if (rankCmp !== 0) return rankCmp;
            if (left.status === "pending") {
                if (left.overdue !== right.overdue) return left.overdue ? -1 : 1;
                const leftDue = left.due === null ? Number.POSITIVE_INFINITY : (chapterIndex.get(left.due) ?? Number.MAX_SAFE_INTEGER);
                const rightDue = right.due === null ? Number.POSITIVE_INFINITY : (chapterIndex.get(right.due) ?? Number.MAX_SAFE_INTEGER);
                if (leftDue !== rightDue) return leftDue - rightDue;
            }
            return compareIds(left.id, right.id);
        });

        return {
            rows,
            counts: {pending, decided, superseded, dropped, closed: superseded + dropped, all: all.length},
        };
    });

    const filtered = base.rows.filter((row) => {
        if (filter.status !== undefined && row.status !== filter.status) return false;
        if (filter.status === undefined && filter.segment !== undefined && filter.segment !== "all") {
            if (filter.segment === "closed") {
                if (row.status !== "dropped" && row.status !== "superseded") return false;
            } else if (row.status !== filter.segment) {
                return false;
            }
        }
        if (filter.about !== undefined && !matchesAbout(row, filter.about)) return false;
        return true;
    });

    return {rows: filtered, counts: base.counts};
}
