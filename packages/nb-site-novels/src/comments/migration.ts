/**
 * 段落评论锚点迁移与一键回滚重锚（`site.novels-comments` 输出 7–8、ADR 0066 决策 2、I11/I12）：
 *
 * - 纯内存计算，必须在进入 SQLite 写事务之前完成；
 * - 策略：
 *   1. `reset` 或首次发布：所有可评论块分配全新唯一 `paragraphKey`；
 *   2. `auto` 迁移：
 *      - 统计旧/新可评论块的 `textHash` 频次；
 *      - 仅当某 `textHash` 两边均唯一出现、且（长度 >= 8 码点或有相邻块佐证）时作为候选精确锚点；
 *      - 用最长递增子序列（LIS）提取保序、不交叉的精确锚点集合；
 *      - 在相邻精确锚点划分的局部区间内：先处理区间内局部唯一的重复 `textHash`，再对剩余未匹配块做
 *        双向唯一最优（Mutual Best Match）2-gram Dice 模糊匹配（阈值 >= 0.72、领先双方次优 >= 0.12、长度 >= 6 码点）；
 *      - 块数或区间比较乘积超出预算时跳过模糊匹配，安全降级为新键（既有评论转 `detached`，宁脱不错挂）。
 */

import {codePointLength} from "@notnotype/nb-site-novels-contract";

import {generateId} from "../crypto";
import type {SanitizedBlock} from "../content/sanitizer";

export interface ExistingRevisionBlock {
    readonly blockIndex: number;
    readonly paragraphKey: string | null;
    readonly commentable: boolean;
    readonly plainText: string;
    readonly textHash: string;
}

export interface AssignedBlock extends SanitizedBlock {
    readonly paragraphKey: string | null;
}

const MAX_FUZZY_BLOCKS = 4_000;
const MAX_INTERVAL_COMPARISONS = 50_000;
const MIN_FUZZY_LENGTH = 6;
const MIN_GLOBAL_SHORT_LENGTH = 8;
const FUZZY_THRESHOLD = 0.72;
const FUZZY_MARGIN = 0.12;

function newParagraphKey(): string {
    return generateId("p");
}

function bigrams(text: string): Map<string, number> {
    const map = new Map<string, number>();
    const chars = [...text];
    if (chars.length < 2) return map;
    for (let i = 0; i < chars.length - 1; i += 1) {
        const bg = `${chars[i]!}${chars[i + 1]!}`;
        map.set(bg, (map.get(bg) ?? 0) + 1);
    }
    return map;
}

function diceSimilarity(a: string, b: string): number {
    if (a === b) return 1;
    const lenA = codePointLength(a);
    const lenB = codePointLength(b);
    if (lenA < MIN_FUZZY_LENGTH || lenB < MIN_FUZZY_LENGTH) return 0;
    const ratio = Math.min(lenA, lenB) / Math.max(lenA, lenB);
    if (ratio < 0.5) return 0;
    const bgA = bigrams(a);
    const bgB = bigrams(b);
    let totalA = 0;
    let totalB = 0;
    let intersect = 0;
    for (const [k, v] of bgA) {
        totalA += v;
        const vb = bgB.get(k);
        if (vb !== undefined) intersect += Math.min(v, vb);
    }
    for (const v of bgB.values()) totalB += v;
    if (totalA + totalB === 0) return 0;
    return (2 * intersect) / (totalA + totalB);
}

/** 从 `(oldIdx, newIdx)` 对中提取按 `newIdx` 严格递增的 LIS（`pairs` 已按 `oldIdx` 递增排序）。 */
function longestIncreasingAnchors(pairs: ReadonlyArray<{readonly oldIdx: number; readonly newIdx: number}>): Array<{readonly oldIdx: number; readonly newIdx: number}> {
    if (pairs.length === 0) return [];
    const tails: number[] = [];
    const prev = new Array<number>(pairs.length).fill(-1);
    for (let i = 0; i < pairs.length; i += 1) {
        const val = pairs[i]!.newIdx;
        let lo = 0;
        let hi = tails.length;
        while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (pairs[tails[mid]!]!.newIdx < val) lo = mid + 1;
            else hi = mid;
        }
        if (lo > 0) prev[i] = tails[lo - 1]!;
        tails[lo] = i;
    }
    const result: Array<{readonly oldIdx: number; readonly newIdx: number}> = [];
    let cur = tails[tails.length - 1]!;
    while (cur !== -1) {
        result.push(pairs[cur]!);
        cur = prev[cur]!;
    }
    result.reverse();
    return result;
}

/**
 * 为新修订分配稳定的 `paragraphKey`：
 * - `mode === "reset"` 或无旧块：全部分配新键；
 * - `mode === "auto"`：执行精确 LIS 锚点 + 局部唯一哈希 + 双向唯一最优模糊匹配。
 */
export function assignParagraphKeys(
    oldBlocksInput: readonly ExistingRevisionBlock[] | null,
    newBlocks: readonly SanitizedBlock[],
    mode: "auto" | "reset",
): readonly AssignedBlock[] {
    if (mode === "reset" || oldBlocksInput === null || oldBlocksInput.length === 0) {
        return newBlocks.map((block) => ({
            ...block,
            paragraphKey: block.commentable ? newParagraphKey() : null,
        }));
    }

    const oldCommentable = oldBlocksInput.filter((b) => b.commentable && b.paragraphKey !== null && b.textHash !== "");
    const newCommentableIndices: number[] = [];
    for (let i = 0; i < newBlocks.length; i += 1) {
        const b = newBlocks[i]!;
        if (b.commentable && b.textHash !== "") newCommentableIndices.push(i);
    }

    const assignedKeys = new Array<string | null>(newBlocks.length).fill(null);

    if (oldCommentable.length > 0 && newCommentableIndices.length > 0) {
        // 1. 全局哈希频次
        const oldCount = new Map<string, number>();
        const oldPos = new Map<string, number>();
        for (let oi = 0; oi < oldCommentable.length; oi += 1) {
            const h = oldCommentable[oi]!.textHash;
            oldCount.set(h, (oldCount.get(h) ?? 0) + 1);
            oldPos.set(h, oi);
        }
        const newCount = new Map<string, number>();
        const newPos = new Map<string, number>();
        for (let ni = 0; ni < newCommentableIndices.length; ni += 1) {
            const h = newBlocks[newCommentableIndices[ni]!]!.textHash;
            newCount.set(h, (newCount.get(h) ?? 0) + 1);
            newPos.set(h, ni);
        }

        // 2. 候选精确锚点（短段要求至少一侧邻居同哈希，防“好。”跨全文吸附）
        const rawCandidates: Array<{readonly oldIdx: number; readonly newIdx: number}> = [];
        for (const [h, oc] of oldCount) {
            if (oc !== 1 || newCount.get(h) !== 1) continue;
            const oi = oldPos.get(h)!;
            const ni = newPos.get(h)!;
            const oldText = oldCommentable[oi]!.plainText;
            if (codePointLength(oldText) < MIN_GLOBAL_SHORT_LENGTH) {
                const prevSame =
                    oi > 0 &&
                    ni > 0 &&
                    oldCommentable[oi - 1]!.textHash === newBlocks[newCommentableIndices[ni - 1]!]!.textHash;
                const nextSame =
                    oi + 1 < oldCommentable.length &&
                    ni + 1 < newCommentableIndices.length &&
                    oldCommentable[oi + 1]!.textHash === newBlocks[newCommentableIndices[ni + 1]!]!.textHash;
                if (!prevSame && !nextSame) continue;
            }
            rawCandidates.push({oldIdx: oi, newIdx: ni});
        }
        rawCandidates.sort((a, b) => a.oldIdx - b.oldIdx);

        // 3. LIS 保序锚点
        const anchors = longestIncreasingAnchors(rawCandidates);
        const usedOld = new Set<number>();
        const usedNew = new Set<number>();
        for (const anchor of anchors) {
            usedOld.add(anchor.oldIdx);
            usedNew.add(anchor.newIdx);
            assignedKeys[newCommentableIndices[anchor.newIdx]!] = oldCommentable[anchor.oldIdx]!.paragraphKey!;
        }

        // 4. 在每个相邻锚点切分出的局部区间内做局部唯一哈希 + 双向唯一最优模糊匹配
        const bounds: Array<{readonly oStart: number; readonly oEnd: number; readonly nStart: number; readonly nEnd: number}> = [];
        let prevO = 0;
        let prevN = 0;
        for (const anchor of anchors) {
            bounds.push({oStart: prevO, oEnd: anchor.oldIdx, nStart: prevN, nEnd: anchor.newIdx});
            prevO = anchor.oldIdx + 1;
            prevN = anchor.newIdx + 1;
        }
        bounds.push({oStart: prevO, oEnd: oldCommentable.length, nStart: prevN, nEnd: newCommentableIndices.length});

        const allowFuzzyGlobal = oldCommentable.length <= MAX_FUZZY_BLOCKS && newCommentableIndices.length <= MAX_FUZZY_BLOCKS;

        for (const interval of bounds) {
            const subOld: number[] = [];
            for (let oi = interval.oStart; oi < interval.oEnd; oi += 1) {
                if (!usedOld.has(oi)) subOld.push(oi);
            }
            const subNew: number[] = [];
            for (let ni = interval.nStart; ni < interval.nEnd; ni += 1) {
                if (!usedNew.has(ni)) subNew.push(ni);
            }
            if (subOld.length === 0 || subNew.length === 0) continue;

            // 4a. 局部唯一哈希匹配（要求至少一侧邻居已被锚定或区间长度为 1，防完全相同的孤立重复短段错配）
            const localOldCount = new Map<string, number>();
            const localOldIdx = new Map<string, number>();
            for (const oi of subOld) {
                const h = oldCommentable[oi]!.textHash;
                localOldCount.set(h, (localOldCount.get(h) ?? 0) + 1);
                localOldIdx.set(h, oi);
            }
            const localNewCount = new Map<string, number>();
            const localNewIdx = new Map<string, number>();
            for (const ni of subNew) {
                const h = newBlocks[newCommentableIndices[ni]!]!.textHash;
                localNewCount.set(h, (localNewCount.get(h) ?? 0) + 1);
                localNewIdx.set(h, ni);
            }
            const localHashPairs: Array<{readonly oldIdx: number; readonly newIdx: number}> = [];
            for (const [h, oc] of localOldCount) {
                if (oc !== 1 || localNewCount.get(h) !== 1) continue;
                const oi = localOldIdx.get(h)!;
                const ni = localNewIdx.get(h)!;
                // 如果全局该哈希出现次数 > 1 且局部区间未由锚点夹住，说明可能是重复短段增删歧义：宁脱不错挂
                const globallyAmbiguous = (oldCount.get(h) ?? 0) > 1 || (newCount.get(h) ?? 0) > 1;
                const boundedByAnchor = interval.oStart > 0 || interval.oEnd < oldCommentable.length;
                if (globallyAmbiguous && !boundedByAnchor) continue;
                // 短段在局部精确匹配阶段也必须具备上下文或锚点夹紧证据，防止被全局阶段拒绝的孤立短段在此被重新吸附（gpt-6.2-sol #8）
                if (codePointLength(oldCommentable[oi]!.plainText) < MIN_GLOBAL_SHORT_LENGTH) {
                    const prevSame =
                        oi > 0 &&
                        ni > 0 &&
                        oldCommentable[oi - 1]!.textHash === newBlocks[newCommentableIndices[ni - 1]!]!.textHash;
                    const nextSame =
                        oi + 1 < oldCommentable.length &&
                        ni + 1 < newCommentableIndices.length &&
                        oldCommentable[oi + 1]!.textHash === newBlocks[newCommentableIndices[ni + 1]!]!.textHash;
                    const tightBounded =
                        subOld.length === 1 &&
                        subNew.length === 1 &&
                        ((interval.oStart > 0 && interval.oEnd < oldCommentable.length) ||
                            (oldCommentable.length === 1 && newCommentableIndices.length === 1));
                    const anchoredPrev = oi === interval.oStart && ni === interval.nStart && interval.oStart > 0 && interval.nStart > 0;
                    const anchoredNext =
                        oi === interval.oEnd - 1 &&
                        ni === interval.nEnd - 1 &&
                        interval.oEnd < oldCommentable.length &&
                        interval.nEnd < newCommentableIndices.length;
                    if (!prevSame && !nextSame && !tightBounded && !anchoredPrev && !anchoredNext) continue;
                }
                localHashPairs.push({oldIdx: oi, newIdx: ni});
            }
            localHashPairs.sort((a, b) => a.oldIdx - b.oldIdx);
            for (const pair of longestIncreasingAnchors(localHashPairs)) {
                usedOld.add(pair.oldIdx);
                usedNew.add(pair.newIdx);
                assignedKeys[newCommentableIndices[pair.newIdx]!] = oldCommentable[pair.oldIdx]!.paragraphKey!;
            }

            // 4b. 剩余未匹配块做双向唯一最优一对一模糊匹配
            const remOld = subOld.filter((oi) => !usedOld.has(oi));
            const remNew = subNew.filter((ni) => !usedNew.has(ni));
            if (!allowFuzzyGlobal || remOld.length === 0 || remNew.length === 0) continue;
            if (remOld.length * remNew.length > MAX_INTERVAL_COMPARISONS) continue;

            const scores: number[][] = Array.from({length: remOld.length}, () => new Array<number>(remNew.length).fill(0));
            for (let i = 0; i < remOld.length; i += 1) {
                const oText = oldCommentable[remOld[i]!]!.plainText;
                if (codePointLength(oText) < MIN_GLOBAL_SHORT_LENGTH) continue;
                for (let j = 0; j < remNew.length; j += 1) {
                    const nText = newBlocks[newCommentableIndices[remNew[j]!]!]!.plainText;
                    if (codePointLength(nText) < MIN_GLOBAL_SHORT_LENGTH) continue;
                    scores[i]![j] = diceSimilarity(oText, nText);
                }
            }

            // 每个旧块的最优与次优新块
            const bestForOld = new Map<number, number>();
            for (let i = 0; i < remOld.length; i += 1) {
                let bestJ = -1;
                let bestScore = 0;
                let secondScore = 0;
                for (let j = 0; j < remNew.length; j += 1) {
                    const s = scores[i]![j]!;
                    if (s > bestScore) {
                        secondScore = bestScore;
                        bestScore = s;
                        bestJ = j;
                    } else if (s > secondScore) {
                        secondScore = s;
                    }
                }
                if (bestJ !== -1 && bestScore >= FUZZY_THRESHOLD && bestScore - secondScore >= FUZZY_MARGIN) {
                    bestForOld.set(i, bestJ);
                }
            }

            // 每个新块的最优与次优旧块，且必须双向互选
            for (let j = 0; j < remNew.length; j += 1) {
                let bestI = -1;
                let bestScore = 0;
                let secondScore = 0;
                for (let i = 0; i < remOld.length; i += 1) {
                    const s = scores[i]![j]!;
                    if (s > bestScore) {
                        secondScore = bestScore;
                        bestScore = s;
                        bestI = i;
                    } else if (s > secondScore) {
                        secondScore = s;
                    }
                }
                if (bestI !== -1 && bestScore >= FUZZY_THRESHOLD && bestScore - secondScore >= FUZZY_MARGIN && bestForOld.get(bestI) === j) {
                    const oi = remOld[bestI]!;
                    const ni = remNew[j]!;
                    usedOld.add(oi);
                    usedNew.add(ni);
                    assignedKeys[newCommentableIndices[ni]!] = oldCommentable[oi]!.paragraphKey!;
                }
            }
        }
    }

    // 5. 未匹配到的可评论块分配全新唯一键
    const usedKeySet = new Set<string>();
    for (const k of assignedKeys) {
        if (k !== null) usedKeySet.add(k);
    }

    return newBlocks.map((block, idx) => {
        if (!block.commentable) return {...block, paragraphKey: null};
        const existing = assignedKeys[idx];
        if (existing !== null) return {...block, paragraphKey: existing};
        let key = newParagraphKey();
        while (usedKeySet.has(key)) key = newParagraphKey();
        usedKeySet.add(key);
        return {...block, paragraphKey: key};
    });
}

/**
 * 一键回滚时，根据重新净化后的新块与目标历史修订 `targetBlocks` 恢复键映射：
 * - 若新可评论块与 `targetBlocks` 可评论块数量与逐块 `textHash` 完全一致，直接复用目标修订原 `paragraphKey`；
 * - 否则以目标修订为基准执行精确/自动对齐，避免带回旧净化器漏洞的同时保持安全重锚契约。
 */
export function assignRollbackParagraphKeys(
    targetBlocks: readonly ExistingRevisionBlock[],
    sanitizedBlocks: readonly SanitizedBlock[],
): readonly AssignedBlock[] {
    const targetCommentable = targetBlocks.filter((b) => b.commentable && b.paragraphKey !== null);
    const newCommentable = sanitizedBlocks.filter((b) => b.commentable);
    if (
        targetCommentable.length === newCommentable.length &&
        targetCommentable.every((tb, idx) => tb.textHash === newCommentable[idx]!.textHash)
    ) {
        let ci = 0;
        return sanitizedBlocks.map((block) => {
            if (!block.commentable) return {...block, paragraphKey: null};
            const key = targetCommentable[ci]!.paragraphKey!;
            ci += 1;
            return {...block, paragraphKey: key};
        });
    }
    return assignParagraphKeys(targetBlocks, sanitizedBlocks, "auto");
}
