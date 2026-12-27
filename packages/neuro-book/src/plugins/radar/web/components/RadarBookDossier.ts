/**
 * 单书伴读岛轨迹 SVG 几何与长章（>120 段）脉冲分桶/局部缩放纯函数（docs/specs/radar/dashboard-ui.md 输出 5）。
 *
 * - 轨迹曲线遇到缺失值或相邻日期跨度 > 1 天时立即以 `M` 重新起笔，绝不跨缺日画伪连线；
 * - 超过 120 段的长章默认聚合为不超过 60 个区间峰值桶，点击任意桶可放大其前后 `±30` 段的真实段落明细，避免一次创建上千个 DOM 节点。
 */

import type {ParagraphPulsePoint, WorkTimelinePoint, WorkTimelineReport} from "@notnotype/nb-radar/contracts";

export const LONG_CHAPTER_PULSE_THRESHOLD = 120;
export const PULSE_BUCKET_TARGET = 60;
export const PULSE_ZOOM_RADIUS = 30;

function daysBetween(a: string, b: string): number {
    const msA = Date.parse(`${a}T00:00:00Z`);
    const msB = Date.parse(`${b}T00:00:00Z`);
    if (Number.isNaN(msA) || Number.isNaN(msB)) return 1;
    return Math.round((msB - msA) / 86_400_000);
}

export type DossierTrajectoryChartModel =
    | {
        readonly ready: false;
        readonly singleDate?: string | null;
        readonly singleRank?: number | null;
    }
    | {
        readonly ready: true;
        readonly width: number;
        readonly height: number;
        readonly startDate: string;
        readonly endDate: string;
        readonly minRank: number;
        readonly maxRank: number;
        readonly rankPath: string;
        readonly metricPath: string;
        readonly comparePath: string;
        readonly compareTitle: string | null;
    };

export function buildDossierTrajectoryChart(
    tl: WorkTimelineReport | null | undefined,
): DossierTrajectoryChartModel {
    if (!tl || tl.points.length === 0) return {ready: false};

    const points = tl.points;
    const cmpPoints = tl.compareWorks?.[0]?.points ?? [];
    const allDates = [...new Set([...points.map((p) => p.snapshotDate), ...cmpPoints.map((p) => p.snapshotDate)])].sort();
    if (allDates.length < 2) {
        return {
            ready: false,
            singleDate: allDates[0] ?? null,
            singleRank: points[0]?.rankPos ?? null,
        };
    }

    const W = 360;
    const H = 92;
    const padX = 10;
    const padY = 10;
    const firstMs = Date.parse(`${allDates[0]!}T00:00:00Z`);
    const lastMs = Date.parse(`${allDates[allDates.length - 1]!}T00:00:00Z`);
    const useTimeAxis = !Number.isNaN(firstMs) && !Number.isNaN(lastMs) && lastMs > firstMs;
    const xOf = (dateStr: string, idx: number): number => {
        const ms = Date.parse(`${dateStr}T00:00:00Z`);
        const ratio = useTimeAxis && !Number.isNaN(ms)
            ? (ms - firstMs) / (lastMs - firstMs)
            : idx / (allDates.length - 1);
        return padX + Math.min(1, Math.max(0, ratio)) * (W - padX * 2);
    };

    const rankVals = [...points, ...cmpPoints]
        .map((p) => p.rankPos)
        .filter((v): v is number => v !== null && Number.isFinite(v));
    const minRank = rankVals.length > 0 ? Math.min(...rankVals) : 1;
    const maxRank = rankVals.length > 0 ? Math.max(...rankVals) : 30;
    const rankSpan = Math.max(1, maxRank - minRank);

    const metricVals = points
        .map((p) => p.primaryMetricValue)
        .filter((v): v is number => v !== null && Number.isFinite(v));
    const minMetric = metricVals.length > 0 ? Math.min(...metricVals) : 0;
    const maxMetric = metricVals.length > 0 ? Math.max(...metricVals) : 1;
    const metricSpan = maxMetric - minMetric || 1;

    function buildLine(
        pts: readonly WorkTimelinePoint[],
        pickY: (pt: WorkTimelinePoint) => number | null,
    ): string {
        const byDate = new Map(pts.map((p) => [p.snapshotDate, p]));
        const runs: Array<Array<{readonly x: number; readonly y: number}>> = [];
        let currentRun: Array<{readonly x: number; readonly y: number}> = [];
        let prevDate: string | null = null;

        allDates.forEach((d, idx) => {
            const pt = byDate.get(d);
            const rawY = pt ? pickY(pt) : null;
            if (rawY === null || !Number.isFinite(rawY)) {
                if (currentRun.length > 0) {
                    runs.push(currentRun);
                    currentRun = [];
                }
                prevDate = null;
                return;
            }
            const x = Number(xOf(d, idx).toFixed(1));
            const y = Number(rawY.toFixed(1));
            if (prevDate !== null && daysBetween(prevDate, d) > 1) {
                if (currentRun.length > 0) runs.push(currentRun);
                currentRun = [{x, y}];
            } else {
                currentRun.push({x, y});
            }
            prevDate = d;
        });
        if (currentRun.length > 0) runs.push(currentRun);

        return runs
            .map((run) => {
                if (run.length === 1) {
                    const p = run[0]!;
                    return `M ${p.x} ${p.y} L ${p.x} ${p.y}`;
                }
                return run.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ");
            })
            .join(" ");
    }

    const rankPath = buildLine(points, (pt) => {
        if (pt.rankPos === null) return null;
        const norm = rankVals.length <= 1 || rankSpan === 0 ? 0.2 : (pt.rankPos - minRank) / rankSpan;
        return padY + norm * (H - padY * 2);
    });

    const metricPath = metricVals.length >= 2
        ? buildLine(points, (pt) => {
            if (pt.primaryMetricValue === null) return null;
            const norm = (pt.primaryMetricValue - minMetric) / metricSpan;
            return H - padY - norm * (H - padY * 2);
        })
        : "";

    const comparePath = cmpPoints.length >= 2
        ? buildLine(cmpPoints, (pt) => {
            if (pt.rankPos === null) return null;
            const norm = rankSpan === 0 ? 0.5 : (pt.rankPos - minRank) / rankSpan;
            return padY + norm * (H - padY * 2);
        })
        : "";

    return {
        ready: true,
        width: W,
        height: H,
        startDate: allDates[0]!,
        endDate: allDates[allDates.length - 1]!,
        minRank,
        maxRank,
        rankPath,
        metricPath,
        comparePath,
        compareTitle: tl.compareWorks?.[0]?.title ?? null,
    };
}

export interface PulseBucketItem {
    readonly bucketIdx: number;
    readonly startParaIndex: number;
    readonly endParaIndex: number;
    readonly peakParaIndex: number;
    readonly allUnobserved: boolean;
    readonly maxCommentCount: number | null;
    readonly containsActive: boolean;
    readonly allShortOrTailMeme: boolean;
}

export function buildPulseBuckets(
    pulses: readonly ParagraphPulsePoint[],
    selectedParaIndex: number | null,
): PulseBucketItem[] {
    if (pulses.length === 0) return [];
    const bucketSize = Math.max(1, Math.ceil(pulses.length / PULSE_BUCKET_TARGET));
    const buckets: PulseBucketItem[] = [];

    for (let offset = 0; offset < pulses.length; offset += bucketSize) {
        const slice = pulses.slice(offset, offset + bucketSize);
        if (slice.length === 0) continue;
        const observed = slice.filter((p) => p.observed);
        const allUnobserved = observed.length === 0;
        let maxCommentCount: number | null = null;
        let peakParaIndex = slice[0]!.paraIndex;
        for (const p of observed) {
            const c = p.commentCount ?? 0;
            if (maxCommentCount === null || c > maxCommentCount) {
                maxCommentCount = c;
                peakParaIndex = p.paraIndex;
            }
        }
        const containsActive = selectedParaIndex !== null && slice.some((p) => p.paraIndex === selectedParaIndex);
        const allShortOrTailMeme = observed.length > 0 && observed.every((p) => p.isShortOrTailMeme);
        buckets.push({
            bucketIdx: buckets.length,
            startParaIndex: slice[0]!.paraIndex,
            endParaIndex: slice[slice.length - 1]!.paraIndex,
            peakParaIndex,
            allUnobserved,
            maxCommentCount,
            containsActive,
            allShortOrTailMeme,
        });
    }
    return buckets;
}

export function sliceZoomedPulses(
    pulses: readonly ParagraphPulsePoint[],
    centerParaIndex: number,
): {
    readonly items: readonly ParagraphPulsePoint[];
    readonly startParaIndex: number;
    readonly endParaIndex: number;
} {
    if (pulses.length === 0) {
        return {items: [], startParaIndex: 0, endParaIndex: 0};
    }
    const foundIdx = pulses.findIndex((p) => p.paraIndex === centerParaIndex);
    const centerArrIdx = foundIdx >= 0 ? foundIdx : 0;
    const from = Math.max(0, centerArrIdx - PULSE_ZOOM_RADIUS);
    const to = Math.min(pulses.length, centerArrIdx + PULSE_ZOOM_RADIUS + 1);
    const items = pulses.slice(from, to);
    return {
        items,
        startParaIndex: items[0]!.paraIndex,
        endParaIndex: items[items.length - 1]!.paraIndex,
    };
}
