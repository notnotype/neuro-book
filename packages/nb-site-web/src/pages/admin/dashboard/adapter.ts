/**
 * 查询接口的响应转成看板的视图模型（`model.ts`）：纯函数，响应进、视图模型出。`source.ts` 收到成功的回答后交到这里。
 *
 * 几个清单版本的段先按名字相加再转换（docs/specs/site/telemetry-dashboard.md 输出 6、7）：每份上报计不计入只看它自己，服务端让
 * 每段列出同样的日子（安装周、心跳段），所以按日子、取值、分档名相加等于放在一起算。看板不做分段的版式，徽章列出出现的版本。
 *
 * 按合同包的类型读，不另查形状：前后端一起发版，读不成 JSON 仍由 `http/core.ts` 报“看不懂”。认不出的取值（分档名、崩溃或升级的
 * 取值，出自服务端不认识的清单版本）不进任何一格。
 */

import {ACTIVE_WINDOWS} from "@notnotype/nb-site-telemetry-contract/constants";
import type {
    ActiveSeriesResponse,
    BreakdownResponse,
    ErrorsResponse,
    OnlineSeriesResponse,
    OverviewResponse,
    RetentionSeriesResponse,
} from "@notnotype/nb-site-telemetry-contract/constants";

import type {ActiveDay, ActiveSeries, Breakdown, BreakdownRow, DashboardToday, ErrorRow, OnlineSeries, Problems, Retention, RetentionCohort} from "./model";

/** 今天的四个数用的窗口：1 日活跃与新增。 */
const TODAY_WINDOW = ACTIVE_WINDOWS[0];

/** 错误次数的五档对使用档的分档名，由少到多。分档 `0` 合法但发送方不会发（只记出现过的错误），只算进份数、不进五档。 */
const ERROR_BUCKETS = ["1", "2-4", "5-9", "10-49", "50+"] as const;

/** 崩溃的四格对分档名：“5 次以上”是 5 到 9、10 到 49、50 以上三档之和。 */
const CRASH_BUCKETS = {none: ["0"], once: ["1"], few: ["2-4"], many: ["5-9", "10-49", "50+"]} as const;

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

/** 按取值记的份数里，几个取值之和；没有的取值按 0。 */
function countOf(counts: Readonly<Record<string, number>>, names: readonly string[]): number {
    return sum(names.map((name) => counts[name] ?? 0));
}

/** 几份按取值记的份数按取值名相加。 */
function addCounts(all: readonly Readonly<Record<string, number>>[]): Record<string, number> {
    const total: Record<string, number> = {};
    for (const counts of all) for (const [name, value] of Object.entries(counts)) total[name] = (total[name] ?? 0) + value;
    return total;
}

/** 各段里的项按 `keyOf` 归组，同组的交给 `merge` 合成一项；组的先后按第一次出现。 */
function mergeBy<Item, Merged>(items: readonly Item[], keyOf: (item: Item) => string, merge: (group: readonly Item[]) => Merged): Merged[] {
    const groups = new Map<string, Item[]>();
    for (const item of items) {
        const key = keyOf(item);
        const group = groups.get(key);
        if (group === undefined) groups.set(key, [item]);
        else group.push(item);
    }
    return [...groups.values()].map(merge);
}

/**
 * “开着”的次数：有操作的应用一定开着，所以不少于“有操作”。清单版本 1 的老应用只发“有操作”（它的 `open` 是 0，Spec 输出 4），
 * 与新版本并存的升级期里，两个版本的数直接相加会出现开着比有操作还少。按版本取较大的再相加。
 */
function opened(online: {readonly open: {readonly beats: number}; readonly active: {readonly beats: number}}): number {
    return Math.max(online.open.beats, online.active.beats);
}

export function todayOf(response: OverviewResponse): DashboardToday {
    const segments = response.segments;
    // 按 `days` 找窗口，不按下标。
    const today = segments.map((segment) => segment.windows.find((window) => window.days === TODAY_WINDOW) ?? {active: 0, fresh: 0});
    const reports = sum(segments.map((segment) => segment.reports));
    const span = response.onlineSegment;
    return {
        manifestVersions: segments.map((segment) => segment.anonymousManifest),
        active: sum(today.map((window) => window.active)),
        activeYesterday: sum(segments.map((segment) => segment.previous.active)),
        fresh: sum(today.map((window) => window.fresh)),
        freshYesterday: sum(segments.map((segment) => segment.previous.fresh)),
        onlineOpen: sum(segments.map((segment) => (segment.online === null ? 0 : opened(segment.online)))),
        onlineActive: sum(segments.map((segment) => segment.online?.active.beats ?? 0)),
        onlineFrom: span === null ? null : Date.parse(span.start),
        onlineTo: span === null ? null : Date.parse(span.end),
        usageShare: reports === 0 ? null : sum(segments.map((segment) => segment.usageEnabled)) / reports,
    };
}

export function activeOf(response: ActiveSeriesResponse): ActiveSeries {
    const days = mergeBy(
        response.segments.flatMap((segment) => segment.days),
        (day) => day.day,
        (group): ActiveDay => ({
            date: group[0]!.day,
            daily: sum(group.map((day) => day.daily)),
            weekly: sum(group.map((day) => day.weekly)),
            monthly: sum(group.map((day) => day.monthly)),
        }),
    );
    return {from: response.from, to: response.to, days: days.sort((a, b) => a.date.localeCompare(b.date))};
}

export function onlineOf(response: OnlineSeriesResponse): OnlineSeries {
    const step = response.segmentMinutes * 60 * 1000;
    const segments = mergeBy(
        response.segments.flatMap((segment) => segment.points),
        (point) => point.start,
        (group) => ({start: group[0]!.start, open: sum(group.map(opened)), active: sum(group.map((point) => point.active.beats))}),
    );
    return {
        from: response.from,
        segmentMinutes: response.segmentMinutes,
        segmentCount: Math.round((Date.parse(response.to) - Date.parse(response.from)) / step),
        segments: segments.sort((a, b) => a.start.localeCompare(b.start)),
    };
}

export function breakdownOf(response: BreakdownResponse): Breakdown {
    const rows = mergeBy(
        response.segments.flatMap((segment) => segment.rows),
        (row) => row.value,
        (group): BreakdownRow => ({value: group[0]!.value, count: sum(group.map((row) => row.reports))}),
    ).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
    const rests = response.segments.flatMap((segment) => (segment.rest === null ? [] : [segment.rest.reports]));
    return {rows: rests.length === 0 ? rows : [...rows, {value: "", count: sum(rests), rest: true}]};
}

export function retentionOf(response: RetentionSeriesResponse): Retention {
    const cohorts = mergeBy(
        response.segments.flatMap((segment) => segment.cohorts),
        (cohort) => cohort.week,
        (group): RetentionCohort => ({
            week: group[0]!.start,
            fresh: sum(group.map((cohort) => cohort.fresh)),
            // 空值只取决于周（那一周还没过完），同一个安装周在每段的同一位置一致：有一段为空就是空。
            retained: group[0]!.retained.map((_, index) => {
                let total = 0;
                for (const cohort of group) {
                    const value = cohort.retained[index] ?? null;
                    if (value === null) return null;
                    total += value;
                }
                return total;
            }),
        }),
    );
    return {cohorts: cohorts.sort((a, b) => a.week.localeCompare(b.week))};
}

export function problemsOf(response: ErrorsResponse): Problems {
    const segments = response.segments;
    const bins = (buckets: Readonly<Record<string, number>>): number[] => ERROR_BUCKETS.map((name) => buckets[name] ?? 0);
    const errors = mergeBy(
        segments.flatMap((segment) => segment.errors),
        (error) => JSON.stringify([error.owner, error.code]),
        (group): ErrorRow => ({
            owner: group[0]!.owner,
            code: group[0]!.code,
            reports: sum(group.map((error) => error.reports)),
            bins: bins(addCounts(group.map((error) => error.buckets))),
        }),
    ).sort((a, b) => b.reports - a.reports || a.owner.localeCompare(b.owner) || a.code.localeCompare(b.code));
    const rests = segments.flatMap((segment) => (segment.rest === null ? [] : [segment.rest]));
    const crashes = addCounts(segments.map((segment) => segment.crashes));
    const upgrade = addCounts(segments.map((segment) => segment.upgrade));
    return {
        reports: sum(segments.map((segment) => segment.reports)),
        errors,
        ...(rests.length === 0 ? {} : {rest: {reports: sum(rests.map((rest) => rest.reports)), bins: bins(addCounts(rests.map((rest) => rest.buckets)))}}),
        crashes: {
            none: countOf(crashes, CRASH_BUCKETS.none),
            once: countOf(crashes, CRASH_BUCKETS.once),
            few: countOf(crashes, CRASH_BUCKETS.few),
            many: countOf(crashes, CRASH_BUCKETS.many),
        },
        upgrades: {none: countOf(upgrade, ["none"]), succeeded: countOf(upgrade, ["succeeded"]), failed: countOf(upgrade, ["failed"])},
    };
}
