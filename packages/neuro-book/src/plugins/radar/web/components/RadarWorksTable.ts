/** 榜单表的行内走势线（docs/specs/radar/dashboard-ui.md 输出 4）。 */

import type {InlineSparklinePoint} from "@notnotype/nb-radar/contracts";

function daysBetweenDates(a: string, b: string): number {
    const msA = Date.parse(`${a}T00:00:00Z`);
    const msB = Date.parse(`${b}T00:00:00Z`);
    if (Number.isNaN(msA) || Number.isNaN(msB)) return 1;
    return Math.round((msB - msA) / 86_400_000);
}

/** 56×16 行内迷你走势线：名次轴 `#1` 在顶，热度轴大值在顶；缺值或相隔超过一天就重新起笔。 */
export function buildSparklinePath(points: readonly InlineSparklinePoint[], axis: "rank" | "metric"): string | null {
    if (points.length < 2) return null;
    const rawValues = points.map((pt) => (axis === "rank" ? pt.rankPos : pt.metricValue));
    const numericVals = rawValues.filter((v): v is number => v !== null && Number.isFinite(v));
    if (numericVals.length < 2) return null;

    let minV = Number.POSITIVE_INFINITY;
    let maxV = Number.NEGATIVE_INFINITY;
    for (const v of numericVals) {
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
    }
    const span = maxV - minV;
    const W = 56;
    const H = 16;
    const pad = 2;

    const firstMs = Date.parse(`${points[0]!.date}T00:00:00Z`);
    const lastMs = Date.parse(`${points[points.length - 1]!.date}T00:00:00Z`);
    const useTimeAxis = !Number.isNaN(firstMs) && !Number.isNaN(lastMs) && lastMs > firstMs;
    const totalIdx = Math.max(1, points.length - 1);

    const runs: Array<Array<{readonly x: number; readonly y: number}>> = [];
    let currentRun: Array<{readonly x: number; readonly y: number}> = [];
    let prevDate: string | null = null;

    points.forEach((pt, idx) => {
        const val = rawValues[idx] ?? null;
        if (val === null || !Number.isFinite(val)) {
            if (currentRun.length > 0) {
                runs.push(currentRun);
                currentRun = [];
            }
            prevDate = null;
            return;
        }
        const ptMs = Date.parse(`${pt.date}T00:00:00Z`);
        const ratioX = useTimeAxis && !Number.isNaN(ptMs)
            ? (ptMs - firstMs) / (lastMs - firstMs)
            : idx / totalIdx;
        const x = Number((pad + Math.min(1, Math.max(0, ratioX)) * (W - pad * 2)).toFixed(1));
        let norm = span === 0 ? 0.5 : (val - minV) / span;
        // 名次越小越靠顶（#1 在顶），热度越大越靠顶
        if (axis === "rank") norm = 1 - norm;
        const y = Number((H - pad - norm * (H - pad * 2)).toFixed(1));

        if (prevDate !== null && daysBetweenDates(prevDate, pt.date) > 1) {
            if (currentRun.length > 0) {
                runs.push(currentRun);
            }
            currentRun = [{x, y}];
        } else {
            currentRun.push({x, y});
        }
        prevDate = pt.date;
    });
    if (currentRun.length > 0) {
        runs.push(currentRun);
    }
    if (runs.length === 0) return null;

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
