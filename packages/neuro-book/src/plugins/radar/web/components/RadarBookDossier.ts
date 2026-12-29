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
export const TRAJECTORY_HEIGHT = 126;
export const TRAJECTORY_PAD = {left: 34, right: 12, top: 10, bottom: 20} as const;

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
        readonly rankTicks: ReadonlyArray<{readonly rank: number; readonly y: number}>;
        /** 日期轴标首、中、尾三处。 */
        readonly dateTicks: ReadonlyArray<{readonly date: string; readonly x: number}>;
        /** 最新一天的名次点；那天没有名次时为 null。 */
        readonly endPoint: {readonly x: number; readonly y: number; readonly rank: number; readonly metric: number | null; readonly date: string} | null;
        /** 热度底影；断开的每一段各自封口，缺采日不涂。 */
        readonly metricArea: string;
        readonly rankPath: string;
        readonly metricPath: string;
        readonly comparePath: string;
        readonly compareTitle: string | null;
    };

export function buildDossierTrajectoryChart(
    tl: WorkTimelineReport | null | undefined,
    width = 360,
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

    const W = width;
    const H = TRAJECTORY_HEIGHT;
    const {left, right, top, bottom} = TRAJECTORY_PAD;
    const plotH = H - top - bottom;
    const firstMs = Date.parse(`${allDates[0]!}T00:00:00Z`);
    const lastMs = Date.parse(`${allDates[allDates.length - 1]!}T00:00:00Z`);
    const useTimeAxis = !Number.isNaN(firstMs) && !Number.isNaN(lastMs) && lastMs > firstMs;
    const xOf = (dateStr: string, idx: number): number => {
        const ms = Date.parse(`${dateStr}T00:00:00Z`);
        const ratio = useTimeAxis && !Number.isNaN(ms)
            ? (ms - firstMs) / (lastMs - firstMs)
            : idx / (allDates.length - 1);
        return left + Math.min(1, Math.max(0, ratio)) * Math.max(1, W - left - right);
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

    /** 按日期切成若干连续段：缺值或相隔超过一天就断开。 */
    function buildRuns(
        pts: readonly WorkTimelinePoint[],
        pickY: (pt: WorkTimelinePoint) => number | null,
    ): Array<Array<{readonly x: number; readonly y: number}>> {
        const byDate = new Map(pts.map((p) => [p.snapshotDate, p]));
        const runs: Array<Array<{readonly x: number; readonly y: number}>> = [];
        let prevDate: string | null = null;
        allDates.forEach((d, idx) => {
            const pt = byDate.get(d);
            const rawY = pt ? pickY(pt) : null;
            if (rawY === null || !Number.isFinite(rawY)) {
                prevDate = null;
                return;
            }
            const point = {x: Number(xOf(d, idx).toFixed(1)), y: Number(rawY.toFixed(1))};
            if (prevDate === null || daysBetween(prevDate, d) > 1) runs.push([point]);
            else runs[runs.length - 1]!.push(point);
            prevDate = d;
        });
        return runs;
    }

    function toLine(runs: ReadonlyArray<ReadonlyArray<{readonly x: number; readonly y: number}>>): string {
        return runs
            .map((run) => (run.length === 1
                ? `M ${run[0]!.x} ${run[0]!.y} L ${run[0]!.x} ${run[0]!.y}`
                : run.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ")))
            .join(" ");
    }

    const rankY = (rank: number): number => top + (rankVals.length <= 1 ? 0.2 : (rank - minRank) / rankSpan) * plotH;
    const rankPath = toLine(buildRuns(points, (pt) => (pt.rankPos === null ? null : rankY(pt.rankPos))));

    // 底影留出上方两成，不与名次线贴在一起
    const metricRuns = metricVals.length >= 2
        ? buildRuns(points, (pt) => (pt.primaryMetricValue === null
            ? null
            : H - bottom - (0.06 + ((pt.primaryMetricValue - minMetric) / metricSpan) * 0.72) * plotH))
        : [];
    const metricPath = toLine(metricRuns);
    const metricArea = metricRuns
        .filter((run) => run.length > 1)
        .map((run) => `M ${run[0]!.x} ${H - bottom} ${run.map((p) => `L ${p.x} ${p.y}`).join(" ")} L ${run[run.length - 1]!.x} ${H - bottom} Z`)
        .join(" ");

    const comparePath = cmpPoints.length >= 2
        ? toLine(buildRuns(cmpPoints, (pt) => (pt.rankPos === null ? null : rankY(pt.rankPos))))
        : "";

    const midRank = Math.round((minRank + maxRank) / 2);
    const rankTicks = [...new Set([minRank, midRank, maxRank])].map((rank) => ({rank, y: rankY(rank)}));
    const dateTicks = [...new Set([0, Math.floor((allDates.length - 1) / 2), allDates.length - 1])]
        .map((idx) => ({date: allDates[idx]!, x: xOf(allDates[idx]!, idx)}));
    const lastPoint = [...points].sort((a, b) => a.snapshotDate.localeCompare(b.snapshotDate)).pop()!;
    const endPoint = lastPoint.rankPos === null
        ? null
        : {
            x: xOf(lastPoint.snapshotDate, allDates.indexOf(lastPoint.snapshotDate)),
            y: rankY(lastPoint.rankPos),
            rank: lastPoint.rankPos,
            metric: lastPoint.primaryMetricValue,
            date: lastPoint.snapshotDate,
        };

    return {
        ready: true,
        width: W,
        height: H,
        startDate: allDates[0]!,
        endDate: allDates[allDates.length - 1]!,
        minRank,
        maxRank,
        rankTicks,
        dateTicks,
        endPoint,
        metricArea,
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
    /** 桶内最高的章内中位倍率；整桶没有倍率时为 null。 */
    readonly maxMedianRatio: number | null;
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
        const ratios = observed.map((p) => p.chapterMedianRatio).filter((v): v is number => v !== null);
        const containsActive = selectedParaIndex !== null && slice.some((p) => p.paraIndex === selectedParaIndex);
        const allShortOrTailMeme = observed.length > 0 && observed.every((p) => p.isShortOrTailMeme);
        buckets.push({
            bucketIdx: buckets.length,
            startParaIndex: slice[0]!.paraIndex,
            endParaIndex: slice[slice.length - 1]!.paraIndex,
            peakParaIndex,
            allUnobserved,
            maxCommentCount,
            maxMedianRatio: ratios.length > 0 ? Math.max(...ratios) : null,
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

/** 达到章内中位的这么多倍，才算突刺。 */
export const PULSE_PEAK_RATIO = 3;

/** 突刺最高的几段，按段落先后排列；短句与章末求票的互动不算。 */
export function pickPulsePeaks(pulses: readonly ParagraphPulsePoint[], limit = 4): ParagraphPulsePoint[] {
    return pulses
        .filter((p) => p.observed && !p.isShortOrTailMeme && (p.chapterMedianRatio ?? 0) >= PULSE_PEAK_RATIO)
        .sort((a, b) => (b.chapterMedianRatio ?? 0) - (a.chapterMedianRatio ?? 0))
        .slice(0, limit)
        .sort((a, b) => a.paraIndex - b.paraIndex);
}

/** 章内每段评论数的中位；一段都没观测到时为 null。 */
export function medianCommentCount(pulses: readonly ParagraphPulsePoint[]): number | null {
    const counts = pulses.filter((p) => p.observed && p.commentCount !== null).map((p) => p.commentCount!).sort((a, b) => a - b);
    if (counts.length === 0) return null;
    const mid = Math.floor(counts.length / 2);
    return counts.length % 2 === 1 ? counts[mid]! : (counts[mid - 1]! + counts[mid]!) / 2;
}
