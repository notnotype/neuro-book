/**
 * 因果网提示与待收编分类的纯函数计算（docs/specs/canon/model.md 输出 39、docs/specs/plot/author-ui.md）。
 *
 * 始终在完整有效图（裁剪、分页、剧情线筛选前）上按内核全序（安放 + 修订版本 + 变更 id 决胜键）计算：
 * - 三类待收编互斥：`unlinked`（未接因）、`rootless`（无根拍）、`dangling`（悬尾未接）；
 * - 倒置提示 `inversions`：当前拍在全序上严格早于有效前因；未排章与原章已移出的拍不判倒置。
 */

import {ChapterOrder, compareRanks, compareTie, placementRank} from "@notnotype/nb-canon/schema";
import type {Placement, StoryChange} from "@notnotype/nb-canon/schema";

export type CausalInboxKind = "unlinked" | "rootless" | "dangling";

export interface CausalInversion {
    readonly causeId: string;
    readonly causeAt: Placement;
    readonly selfAt: Placement;
}

export interface CausalChangeHint {
    /** 指向有效变更的前因 id。 */
    readonly activeCauses: readonly string[];
    /** 承接本拍的有效后果 id。 */
    readonly activeEffects: readonly string[];
    /** 原样保留但目标不在有效图中的前因 id（如前因已撤销或待定）。 */
    readonly danglingCauses: readonly string[];
    /** 互斥三类待收编归属；正常接好因果、前史或日常独立拍为 null。 */
    readonly inbox: CausalInboxKind | null;
    /** 早于有效前因的倒置明细（非阻断）。 */
    readonly inversions: readonly CausalInversion[];
}

export interface CausalHintsResult {
    readonly byId: ReadonlyMap<string, CausalChangeHint>;
    readonly unlinked: readonly string[];
    readonly rootless: readonly string[];
    readonly dangling: readonly string[];
    readonly inverted: readonly string[];
}

export type RevisionOrder = ReadonlyMap<string, number> | ((changeId: string) => number);

/**
 * 在完整有效变更集合上计算每条变更的因果提示与互斥三类待收编桶。
 * 传入数组若混有非 `active` 变更，会先过滤掉，避免已撤销/待定边污染计数。
 */
export function computeCausalHints(
    allChanges: readonly StoryChange[],
    chapterOrder: readonly string[],
    revisionOrder?: RevisionOrder,
): CausalHintsResult {
    const order = new ChapterOrder(chapterOrder);
    const active: StoryChange[] = [];
    const activeById = new Map<string, StoryChange>();
    for (const change of allChanges) {
        if (change.status !== "active") continue;
        active.push(change);
        activeById.set(change.id, change);
    }

    const effectsById = new Map<string, string[]>();
    const activeCausesById = new Map<string, string[]>();
    const danglingCausesById = new Map<string, string[]>();
    for (const change of active) {
        const activeCauses: string[] = [];
        const danglingCauses: string[] = [];
        for (const causeId of change.causedBy ?? []) {
            if (activeById.has(causeId)) {
                activeCauses.push(causeId);
                const list = effectsById.get(causeId);
                if (list === undefined) effectsById.set(causeId, [change.id]);
                else list.push(change.id);
            } else {
                danglingCauses.push(causeId);
            }
        }
        activeCausesById.set(change.id, activeCauses);
        danglingCausesById.set(change.id, danglingCauses);
    }

    const versionOf = (id: string): number => {
        if (revisionOrder === undefined) return 0;
        return typeof revisionOrder === "function" ? revisionOrder(id) : (revisionOrder.get(id) ?? 0);
    };

    const byId = new Map<string, CausalChangeHint>();
    const unlinked: string[] = [];
    const rootless: string[] = [];
    const dangling: string[] = [];
    const inverted: string[] = [];

    for (const change of active) {
        const activeCauses = activeCausesById.get(change.id) ?? [];
        const activeEffects = effectsById.get(change.id) ?? [];
        const danglingCauses = danglingCausesById.get(change.id) ?? [];

        let inbox: CausalInboxKind | null = null;
        if (change.at.kind !== "prehistory" && activeCauses.length === 0) {
            if (activeEffects.length === 0 && change.standalone !== true) {
                inbox = "unlinked";
                unlinked.push(change.id);
            } else if (activeEffects.length > 0) {
                inbox = "rootless";
                rootless.push(change.id);
            }
        } else if (activeCauses.length > 0 && change.kind === "written" && activeEffects.length === 0) {
            inbox = "dangling";
            dangling.push(change.id);
        }

        const inversions: CausalInversion[] = [];
        const selfRank = placementRank(order, change.at);
        if (selfRank !== null && activeCauses.length > 0) {
            const selfTie = {version: versionOf(change.id), id: change.id};
            for (const causeId of activeCauses) {
                const cause = activeById.get(causeId)!;
                const causeRank = placementRank(order, cause.at);
                if (causeRank === null) continue;
                const cmp = compareRanks(selfRank, causeRank) || compareTie(selfTie, {version: versionOf(causeId), id: causeId});
                if (cmp < 0) inversions.push({causeId, causeAt: cause.at, selfAt: change.at});
            }
        }
        if (inversions.length > 0) inverted.push(change.id);

        byId.set(change.id, {activeCauses, activeEffects, danglingCauses, inbox, inversions});
    }

    return {byId, unlinked, rootless, dangling, inverted};
}
