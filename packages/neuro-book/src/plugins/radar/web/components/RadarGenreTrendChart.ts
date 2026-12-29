/**
 * 多赛道走势画布的几何（docs/specs/radar/dashboard-ui.md 输出 2 的 `多赛道走势` 页签）。
 *
 * 缺采日没有点，折线在那里断开：相邻两点相隔超过一天就重新起笔，不连成一条直线假装有数据。
 */

import type {GenreDailyTrendSeries} from "@notnotype/nb-radar/contracts";

export const TREND_PAD = {left: 48, right: 76, top: 12, bottom: 22} as const;
/** 赛道名直接写在线尾，两行之间至少留这么高才不叠字。 */
const LABEL_MIN_GAP = 14;
const Y_TICKS = 4;

export interface TrendDot {
    readonly dateIdx: number;
    readonly x: number;
    readonly y: number;
    readonly val: number;
}

export interface TrendSeriesModel {
    readonly genre: string;
    readonly path: string;
    readonly dots: readonly TrendDot[];
    /** 线尾赛道名的基线；没有任何有效点时为 null。 */
    readonly labelY: number | null;
    readonly stroke: string;
    readonly source: GenreDailyTrendSeries;
}

export interface TrendChartModel {
    readonly width: number;
    readonly height: number;
    readonly dates: readonly string[];
    readonly yTicks: ReadonlyArray<{readonly y: number; readonly val: number}>;
    /** 日期轴只标首、中、尾，窄画布也不叠字。 */
    readonly xTickIdx: readonly number[];
    readonly series: readonly TrendSeriesModel[];
    readonly xOf: (dateIdx: number) => number;
}

/** 线色同时写在线尾的名字上，不单靠颜色认线。 */
const STROKES = [
    "var(--accent-main)",
    "var(--status-success)",
    "var(--status-warning)",
    "color-mix(in srgb, var(--status-danger) 55%, var(--accent-main))",
] as const;

export function daysBetween(a: string, b: string): number {
    return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

export function buildTrendChart(rawSeries: readonly GenreDailyTrendSeries[], width: number, height: number): TrendChartModel | null {
    const dates = [...new Set(rawSeries.flatMap((s) => s.points.map((p) => p.snapshotDate)))].sort();
    const values = rawSeries.flatMap((s) => s.points.map((p) => p.boardMedian)).filter((v): v is number => v !== null && Number.isFinite(v));
    if (dates.length < 2 || values.length === 0) return null;

    const rawMin = Math.min(...values);
    const rawMax = Math.max(...values);
    // 几条线贴在一起或全程不变时也留出上下余量，线不压在边框上
    const margin = Math.max((rawMax - rawMin) * 0.12, rawMax * 0.02, 1);
    const min = Math.max(0, rawMin - margin);
    const max = rawMax + margin;
    const plotW = Math.max(1, width - TREND_PAD.left - TREND_PAD.right);
    const plotH = Math.max(1, height - TREND_PAD.top - TREND_PAD.bottom);
    const firstDate = dates[0]!;
    const totalDays = Math.max(1, daysBetween(firstDate, dates[dates.length - 1]!));
    const xOf = (idx: number): number => TREND_PAD.left + (daysBetween(firstDate, dates[idx] ?? firstDate) / totalDays) * plotW;
    const yOf = (v: number): number => TREND_PAD.top + (1 - (v - min) / (max - min)) * plotH;

    const drawn = rawSeries.map((source, sIdx) => {
        const byDate = new Map(source.points.map((p) => [p.snapshotDate, p.boardMedian]));
        const dots: TrendDot[] = [];
        let path = "";
        let prevDate: string | null = null;
        dates.forEach((date, dateIdx) => {
            const val = byDate.get(date) ?? null;
            if (val === null || !Number.isFinite(val)) {
                prevDate = null;
                return;
            }
            const x = Number(xOf(dateIdx).toFixed(1));
            const y = Number(yOf(val).toFixed(1));
            path += `${prevDate === null || daysBetween(prevDate, date) > 1 ? "M" : "L"} ${x} ${y} `;
            prevDate = date;
            dots.push({dateIdx, x, y, val});
        });
        return {genre: source.genre, path: path.trim(), dots, stroke: STROKES[sIdx % STROKES.length]!, source};
    });

    const labelYs = spreadLabels(drawn.map((s) => s.dots[s.dots.length - 1]?.y ?? null), TREND_PAD.top, height - TREND_PAD.bottom);
    return {
        width,
        height,
        dates,
        yTicks: Array.from({length: Y_TICKS}, (_, i) => {
            const val = max - ((max - min) * i) / (Y_TICKS - 1);
            return {val, y: yOf(val)};
        }),
        xTickIdx: [...new Set([0, Math.floor((dates.length - 1) / 2), dates.length - 1])],
        series: drawn.map((s, i) => ({...s, labelY: labelYs[i] ?? null})),
        xOf,
    };
}

/** 把线尾的名字上下错开：先从上往下推够间距，末尾超出画布时再从下往上推回来。 */
function spreadLabels(ys: ReadonlyArray<number | null>, top: number, bottom: number): Array<number | null> {
    const order = ys.flatMap((y, i) => (y === null ? [] : [{i, y}])).sort((a, b) => a.y - b.y);
    for (let k = 1; k < order.length; k += 1) order[k]!.y = Math.max(order[k]!.y, order[k - 1]!.y + LABEL_MIN_GAP);
    let limit = bottom;
    for (let k = order.length - 1; k >= 0; k -= 1) {
        order[k]!.y = Math.max(top, Math.min(order[k]!.y, limit));
        limit = order[k]!.y - LABEL_MIN_GAP;
    }
    const out: Array<number | null> = ys.map(() => null);
    for (const item of order) out[item.i] = item.y;
    return out;
}
