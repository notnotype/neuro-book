/**
 * 结构漂移分级门禁（Schema Drift Detector，docs/specs/radar/data-layer.md 输出 6、14）：
 * - 校验分页无重复名次、无循环或断档、无跨 `sourcePeriodKey` 混合分页；
 * - 校验有效条目数 `>= minExpectedItems`（源站显式声明的合法空分类除外）；
 * - 校验 `requiredFields` 中每一项非空完整率 `>= 0.5`；
 * - `optionalFields`（如七猫 Mode A 直连缺失 `popularity_heat`）全空时按 `partial` 合法放行，不误触发 `schema-drift`。
 */

import type {FetchedBoardPayload, NormalizedRankEntry, RadarBoardDescriptor} from "../contracts";
import {containsCipherCodepoints} from "../fonts/qidian-ttf";

export interface BoardQualityCheckOptions {
    readonly board?: RadarBoardDescriptor;
    readonly minEntries?: number;
    readonly minCompletenessRatio?: number;
    readonly requiredFields?: readonly string[];
    readonly optionalFields?: readonly string[];
    readonly requireCategory?: boolean;
    readonly requirePrimaryMetric?: boolean;
    readonly isExplicitEmptyCategory?: boolean;
    readonly mixedSourcePeriods?: boolean;
}

export type BoardQualityResult =
    | {
          readonly ok: true;
          readonly itemCount: number;
          readonly fieldCompleteness: number;
          readonly warnings: readonly string[];
          readonly partialMissingFields: readonly string[];
      }
    | {
          readonly ok: false;
          readonly code: "schema-drift";
          readonly fontUnmapped?: boolean;
          readonly itemCount: number;
          readonly fieldCompleteness: number;
          readonly reason: string;
      };

function checkFieldPresent(entry: NormalizedRankEntry, field: string): boolean {
    switch (field) {
        case "title":
            return entry.work.title.trim().length > 0;
        case "author":
        case "authorRaw":
            return entry.work.authorRaw.trim().length > 0;
        case "category":
        case "mainCategory":
            return entry.work.mainCategory.trim().length > 0;
        case "primaryMetric":
        case "primaryMetricValue":
            return entry.primaryMetricValue !== null && Number.isFinite(entry.primaryMetricValue);
        case "wordCount":
            return entry.work.wordCount !== null && Number.isFinite(entry.work.wordCount) && entry.work.wordCount > 0;
        case "sourceUrl":
            return typeof entry.work.sourceUrl === "string" && entry.work.sourceUrl.trim().length > 0;
        default: {
            const val = entry.extraMetrics[field] ?? entry.work.extraMetrics[field];
            if (typeof val === "number") return Number.isFinite(val);
            if (typeof val === "string") return val.trim().length > 0;
            if (typeof val === "boolean") return true;
            if (entry.primaryMetricKey === field) {
                return entry.primaryMetricValue !== null && Number.isFinite(entry.primaryMetricValue);
            }
            return false;
        }
    }
}

export function evaluateBoardQuality(
    entriesOrPayload: readonly NormalizedRankEntry[] | FetchedBoardPayload,
    options: BoardQualityCheckOptions = {},
): BoardQualityResult {
    const isPayload = !Array.isArray(entriesOrPayload) && "entries" in entriesOrPayload;
    const entries: readonly NormalizedRankEntry[] = isPayload
        ? (entriesOrPayload as FetchedBoardPayload).entries
        : (entriesOrPayload as readonly NormalizedRankEntry[]);
    const mixedSourcePeriods = options.mixedSourcePeriods ?? (isPayload ? (entriesOrPayload as FetchedBoardPayload).mixedSourcePeriods : undefined);
    const isExplicitEmptyCategory = options.isExplicitEmptyCategory ?? (isPayload ? (entriesOrPayload as FetchedBoardPayload).isExplicitEmptyCategory : undefined);

    if (mixedSourcePeriods === true) {
        return {
            ok: false,
            code: "schema-drift",
            itemCount: entries.length,
            fieldCompleteness: 0,
            reason: "board pagination crossed sourcePeriodKey reset boundary; refusing mixed-period slice",
        };
    }

    if (entries.length === 0 && isExplicitEmptyCategory === true) {
        return {
            ok: true,
            itemCount: 0,
            fieldCompleteness: 1,
            warnings: ["source explicitly reported an empty category"],
            partialMissingFields: [],
        };
    }

    const minEntries = Math.max(1, options.minEntries ?? options.board?.minExpectedItems ?? 1);
    const threshold = options.minCompletenessRatio ?? 0.5;

    if (entries.length < minEntries) {
        return {
            ok: false,
            code: "schema-drift",
            itemCount: entries.length,
            fieldCompleteness: 0,
            reason: `extracted ${String(entries.length)} entries (minimum required: ${String(minEntries)})`,
        };
    }

    // 校验同子分类内无重复 (subGenreKey, rankPos) 并列碰撞或密文码点残留
    const rankSlots = new Set<string>();
    for (const entry of entries) {
        if (containsCipherCodepoints(entry.work.title) || containsCipherCodepoints(entry.work.authorRaw)) {
            return {
                ok: false,
                code: "schema-drift",
                fontUnmapped: true,
                itemCount: entries.length,
                fieldCompleteness: 0,
                reason: `cipher/PUA codepoints remain in work "${entry.work.platformWorkId}"`,
            };
        }
        const slotKey = `${entry.subGenreKey || "all"}::${String(entry.rankPos)}`;
        if (rankSlots.has(slotKey)) {
            return {
                ok: false,
                code: "schema-drift",
                itemCount: entries.length,
                fieldCompleteness: 0,
                reason: `duplicate rank slot ${slotKey} detected in board pagination`,
            };
        }
        rankSlots.add(slotKey);
    }

    const derivedRequired = options.requiredFields ?? options.board?.requiredFields ?? [
        "title",
        ...(options.requireCategory !== false ? ["mainCategory"] : []),
        ...(options.requirePrimaryMetric === true ? ["primaryMetric"] : []),
    ];
    const optionalFields = options.optionalFields ?? options.board?.optionalFields ?? [];

    const total = entries.length;
    const trackedRatios: number[] = [];
    const problems: string[] = [];

    for (const field of derivedRequired) {
        const present = entries.filter((e) => checkFieldPresent(e, field)).length;
        const ratio = present / total;
        trackedRatios.push(ratio);
        if (ratio < threshold) {
            problems.push(`required field "${field}" completeness ${(ratio * 100).toFixed(1)}% < ${(threshold * 100).toFixed(0)}%`);
        }
    }

    const avgCompleteness = trackedRatios.length > 0
        ? Number((trackedRatios.reduce((sum, r) => sum + r, 0) / trackedRatios.length).toFixed(4))
        : 1;

    if (problems.length > 0) {
        return {
            ok: false,
            code: "schema-drift",
            itemCount: total,
            fieldCompleteness: avgCompleteness,
            reason: problems.join("; "),
        };
    }

    const warnings: string[] = [];
    const partialMissingFields: string[] = [];
    for (const optField of optionalFields) {
        const present = entries.filter((e) => checkFieldPresent(e, optField)).length;
        if (present < total) {
            partialMissingFields.push(optField);
            warnings.push(`optional field "${optField}" missing on ${String(total - present)}/${String(total)} entries`);
        }
    }

    return {
        ok: true,
        itemCount: total,
        fieldCompleteness: avgCompleteness,
        warnings,
        partialMissingFields,
    };
}
