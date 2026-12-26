/**
 * 结构漂移探测器（Schema Drift Detector，radar.data-layer 输出 6）：
 * 目标站点虽然返回 HTTP 200，但若改版导致有效书目数为 0、低于榜单最小阈值、含有未解开密文码点，
 * 或书名 / 分类 / 必选主热度指标的非空完整率低于 50%，立即熔断并拒绝覆盖当日已有正常快照。
 */

import type {NormalizedRankEntry} from "../contracts";
import {containsCipherCodepoints} from "../fonts/qidian-ttf";

export interface BoardQualityCheckOptions {
    readonly minEntries?: number;
    readonly minCompletenessRatio?: number;
    readonly requireCategory?: boolean;
    readonly requirePrimaryMetric?: boolean;
}

export type BoardQualityResult =
    | {readonly ok: true; readonly itemCount: number; readonly fieldCompleteness: number; readonly warnings: readonly string[]}
    | {readonly ok: false; readonly code: "schema_drift" | "font_unmapped"; readonly itemCount: number; readonly fieldCompleteness: number; readonly reason: string};

export function evaluateBoardQuality(
    entries: readonly NormalizedRankEntry[],
    options: BoardQualityCheckOptions = {},
): BoardQualityResult {
    const minEntries = Math.max(1, options.minEntries ?? 1);
    const threshold = options.minCompletenessRatio ?? 0.5;
    const requireCategory = options.requireCategory ?? true;
    const requirePrimaryMetric = options.requirePrimaryMetric ?? false;

    if (entries.length < minEntries) {
        return {
            ok: false,
            code: "schema_drift",
            itemCount: entries.length,
            fieldCompleteness: 0,
            reason: `extracted ${String(entries.length)} entries (minimum required: ${String(minEntries)})`,
        };
    }

    for (const entry of entries) {
        if (containsCipherCodepoints(entry.work.title) || containsCipherCodepoints(entry.work.authorRaw)) {
            return {
                ok: false,
                code: "font_unmapped",
                itemCount: entries.length,
                fieldCompleteness: 0,
                reason: `cipher/PUA codepoints remain in work "${entry.work.platformWorkId}"`,
            };
        }
    }

    const total = entries.length;
    const validTitles = entries.filter((e) => e.work.title.trim().length > 0).length;
    const validCategories = entries.filter((e) => e.work.mainCategory.trim().length > 0).length;
    const validMetrics = entries.filter((e) => e.primaryMetricValue !== null && Number.isFinite(e.primaryMetricValue)).length;

    const titleRatio = validTitles / total;
    const categoryRatio = validCategories / total;
    const metricRatio = validMetrics / total;

    const trackedRatios = [titleRatio];
    if (requireCategory) trackedRatios.push(categoryRatio);
    if (requirePrimaryMetric) trackedRatios.push(metricRatio);

    const minRatio = Math.min(...trackedRatios);
    const avgCompleteness = Number((trackedRatios.reduce((sum, r) => sum + r, 0) / trackedRatios.length).toFixed(4));

    const problems: string[] = [];
    if (titleRatio < threshold) problems.push(`title completeness ${(titleRatio * 100).toFixed(1)}% < ${(threshold * 100).toFixed(0)}%`);
    if (requireCategory && categoryRatio < threshold) problems.push(`category completeness ${(categoryRatio * 100).toFixed(1)}% < ${(threshold * 100).toFixed(0)}%`);
    if (requirePrimaryMetric && metricRatio < threshold) problems.push(`primary metric completeness ${(metricRatio * 100).toFixed(1)}% < ${(threshold * 100).toFixed(0)}%`);

    if (problems.length > 0 || minRatio < threshold) {
        return {
            ok: false,
            code: "schema_drift",
            itemCount: total,
            fieldCompleteness: avgCompleteness,
            reason: problems.join("; "),
        };
    }

    const warnings: string[] = [];
    if (!requireCategory && categoryRatio < 0.5) {
        warnings.push(`category completeness is low (${(categoryRatio * 100).toFixed(1)}%)`);
    }
    if (!requirePrimaryMetric && metricRatio > 0 && metricRatio < 0.5) {
        warnings.push(`primary metric partially missing (${(metricRatio * 100).toFixed(1)}%)`);
    }

    return {ok: true, itemCount: total, fieldCompleteness: avgCompleteness, warnings};
}
