/**
 * 第 8a 段从 canon/shared/causal.ts 原样搬来：因果检查的判据属于剧情插件（docs/specs/canon/agent-tools.md 输出 23b 的 `causal` 筛选只留入口），
 * 这份是第一版作者工作台还在用的旧算法，随剧情插件重做（t58）改写或删除；canon 里不再有它。
 *
 * 因果网提示与待收编分类的纯函数计算（docs/specs/canon/model.md 输出 39、docs/specs/plot/author-ui.md）。
 *
 * 始终在完整有效图（裁剪、分页、剧情线筛选前）上按全书先后键（`at`，第二版剧情变更）计算；第 8 片随 Agent 工具与作者界面整体改写，
 * 现在只让它在新形状上读得出、算得出：
 * - 三类待收编互斥：`unlinked`（未接因）、`rootless`（无根拍）、`dangling`（悬尾未接）；
 * - 倒置提示 `inversions`：当前拍在全序上严格早于有效前因；未排章与原章已移出的拍不判倒置。
 */

import type {StoryChange} from "@notnotype/nb-canon/schema";

export type CausalInboxKind = "unlinked" | "rootless" | "dangling";

export interface CausalInversion {
    readonly causeId: string;
    readonly causeAt: string;
    readonly selfAt: string;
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
    _chapterOrder: readonly string[],
    _revisionOrder?: RevisionOrder,
): CausalHintsResult {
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
        for (const {change: causeId} of change.causedBy ?? []) {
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
        if (activeCauses.length === 0) {
            if (activeEffects.length === 0 && change.standalone !== true) {
                inbox = "unlinked";
                unlinked.push(change.id);
            } else if (activeEffects.length > 0) {
                inbox = "rootless";
                rootless.push(change.id);
            }
        } else if (activeCauses.length > 0 && change.booked === true && activeEffects.length === 0) {
            inbox = "dangling";
            dangling.push(change.id);
        }

        const inversions: CausalInversion[] = [];
        // 键是全书单调的字符串，同一个键只会落在一条变更上，不需要再比修订版本与 id。
        if (change.at !== undefined && activeCauses.length > 0) {
            for (const causeId of activeCauses) {
                const cause = activeById.get(causeId)!;
                if (cause.at === undefined) continue;
                if (change.at < cause.at) inversions.push({causeId, causeAt: cause.at, selfAt: change.at});
            }
        }
        if (inversions.length > 0) inverted.push(change.id);

        byId.set(change.id, {activeCauses, activeEffects, danglingCauses, inbox, inversions});
    }

    return {byId, unlinked, rootless, dangling, inverted};
}
