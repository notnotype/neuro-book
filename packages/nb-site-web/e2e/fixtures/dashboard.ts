/**
 * 假接口回答的看板数据，按统计合同包 `@notnotype/nb-site-telemetry-contract` 的响应形状写（`src/dashboard.ts`）：每份用合同类型
 * `satisfies` 管形状，`tests/e2e-fixtures.test.ts` 再用合同的 schema 把 `DASHBOARD_FIXTURES` 里的每份过一遍 `Value.Check`
 * （类型查不出的：日期、周、时刻的写法，多带的键）。页面把响应转成视图模型是适配器的事，这里只给服务端会回的样子。
 *
 * 数据照真实的样子：活跃图近 28 天里有两天没有任何上报（响应里没有那两天，线在那里断开）、一天有上报而新增为 0；在线图近 24 小时
 * 里有两段没有心跳（响应里没有那两段）。只有清单第 1 版，所以每个响应只有一段。
 * 组件测试另有一份（`src/testing/dashboard-answers.ts`），两边各自准备，页面不导入任何一份。
 */

import {
    ActiveSeriesResponse,
    BreakdownResponse,
    ErrorsResponse,
    HEARTBEAT_SEGMENT_MINUTES,
    LATEST_ANONYMOUS_MANIFEST,
    LATEST_USAGE_MANIFEST,
    OnlineSeriesResponse,
    OverviewResponse,
    RetentionSeriesResponse,
} from "@notnotype/nb-site-telemetry-contract";
import type {TSchema} from "typebox";

import type {DashboardRange} from "../../src/pages/admin/dashboard/model";

/** 范围的最后一天（服务端的“今天”）。 */
export const LAST_DAY = "2026-11-26";

const DAY_MS = 24 * 60 * 60 * 1000;
const dateBefore = (days: number): string => new Date(Date.parse(`${LAST_DAY}T00:00:00Z`) - days * DAY_MS).toISOString().slice(0, 10);

const ANONYMOUS_VERSION = LATEST_ANONYMOUS_MANIFEST.version;
const USAGE_VERSION = LATEST_USAGE_MANIFEST.version;

/** 近 28 天里没有任何上报的两天，与有上报而新增为 0 的那天。 */
export const MISSING_DAYS = [dateBefore(9), dateBefore(8)] as const;
export const NO_FRESH_DAY = dateBefore(4);

/** 第 `offset` 天（0 是范围的第一天）的数：日活跃有周末的起伏，7 日、28 日活跃平缓上升。 */
function day(date: string, offset: number): ActiveSeriesResponse["segments"][number]["days"][number] {
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    const weekend = weekday === 0 || weekday === 6;
    return {
        day: date,
        daily: Math.round((weekend ? 820 : 1180) + offset * 6 + ((offset * 37) % 90)),
        weekly: 2400 + offset * 18,
        monthly: 5200 + offset * 25,
        fresh: date === NO_FRESH_DAY ? 0 : 20 + ((offset * 7) % 25),
    };
}

function activeSeries(range: DashboardRange): ActiveSeriesResponse {
    const days = Array.from({length: range}, (_, offset) => dateBefore(range - 1 - offset))
        .map((date, offset) => day(date, offset))
        .filter((entry) => !(MISSING_DAYS as readonly string[]).includes(entry.day));
    return {unit: "reports", from: dateBefore(range - 1), to: LAST_DAY, segments: [{anonymousManifest: ANONYMOUS_VERSION, days}]};
}

/** 一天的几个数，页面显示的是视图模型的样子（日期记作 `date`）；用例读逐日的数时用它，不自己拆 `segments`。 */
export interface ActiveDayRow {
    readonly date: string;
    readonly daily: number;
    readonly weekly: number;
    readonly monthly: number;
    readonly fresh: number;
}

/** 把一个 `series/active` 响应摊平成逐日列表：几段里同一天的数按名字相加（`site.telemetry-dashboard` 输出 7）。 */
export function activeDays(response: ActiveSeriesResponse): ActiveDayRow[] {
    const byDate = new Map<string, ActiveDayRow>();
    for (const segment of response.segments) {
        for (const entry of segment.days) {
            const previous = byDate.get(entry.day);
            byDate.set(entry.day, {
                date: entry.day,
                daily: (previous?.daily ?? 0) + entry.daily,
                weekly: (previous?.weekly ?? 0) + entry.weekly,
                monthly: (previous?.monthly ?? 0) + entry.monthly,
                fresh: (previous?.fresh ?? 0) + entry.fresh,
            });
        }
    }
    return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** 最近一个已经结束的心跳段：它的终点也是 `series/online` 缺省的 `to`（当前段的起点）。 */
const ONLINE_TO = `${LAST_DAY}T10:00:00.000Z`;
const SEGMENT_MS = HEARTBEAT_SEGMENT_MINUTES * 60 * 1000;

export const dashboardOverview = {
    unit: "reports",
    denominator: "daily_reports",
    day: LAST_DAY,
    previousDay: dateBefore(1),
    onlineSegment: {unit: "heartbeats", start: new Date(Date.parse(ONLINE_TO) - SEGMENT_MS).toISOString(), end: ONLINE_TO},
    segments: [
        {
            anonymousManifest: ANONYMOUS_VERSION,
            reports: 1248,
            usageEnabled: 479,
            windows: [
                {days: 1, active: 1248, fresh: 42},
                {days: 7, active: 2886, fresh: 291},
                {days: 28, active: 5875, fresh: 1013},
            ],
            // 昨天全天：与今天的数差得开，才看得出说明文字读的是 `previous`。
            previous: {active: 1212, fresh: 47},
            online: {open: {beats: 401, forms: {desktop: 366, cli: 35}}, active: {beats: 317, forms: {desktop: 289, cli: 28}}},
        },
    ],
} satisfies OverviewResponse;

export const dashboardActive = {7: activeSeries(7), 28: activeSeries(28), 90: activeSeries(90)} satisfies Record<DashboardRange, ActiveSeriesResponse>;

const ONLINE_SEGMENTS = (24 * 60) / HEARTBEAT_SEGMENT_MINUTES;
const ONLINE_FROM = Date.parse(ONLINE_TO) - 24 * 60 * 60 * 1000;
/** 近 24 小时、每 15 分钟一段（96 段）；凌晨有两段没有心跳（不在里面）。 */
export const dashboardOnline = {
    unit: "heartbeats",
    from: new Date(ONLINE_FROM).toISOString(),
    to: ONLINE_TO,
    segmentMinutes: HEARTBEAT_SEGMENT_MINUTES,
    segments: [
        {
            anonymousManifest: ANONYMOUS_VERSION,
            points: Array.from({length: ONLINE_SEGMENTS}, (_, index) => index)
                .filter((index) => index !== 60 && index !== 61)
                .map((index) => {
                    const beats = 60 + Math.round(100 * Math.abs(Math.sin(index / 15.2)));
                    const forms = (total: number) => ({beats: total, forms: {desktop: Math.round(total * 0.9), cli: total - Math.round(total * 0.9)}});
                    // 开着的应用多于有操作的：挂着没人用的也算。
                    return {start: new Date(ONLINE_FROM + index * SEGMENT_MS).toISOString(), open: forms(Math.round(beats * 1.3)), active: forms(beats)};
                }),
        },
    ],
} satisfies OnlineSeriesResponse;

export const dashboardVersions = {
    unit: "reports",
    day: LAST_DAY,
    dimension: "version",
    segments: [
        {
            anonymousManifest: ANONYMOUS_VERSION,
            reports: 1248,
            rows: [
                {value: "0.15.0", reports: 812},
                {value: "0.14.2", reports: 301},
                {value: "0.14.1", reports: 96},
                {value: "0.13.0", reports: 27},
            ],
            rest: {reports: 12},
        },
    ],
} satisfies BreakdownResponse;

/** 系统按家族合计（`windows`、`macos`、`linux`），不足 5 份的合并进 `rest`。 */
export const dashboardSystems = {
    unit: "reports",
    day: LAST_DAY,
    dimension: "os",
    segments: [
        {
            anonymousManifest: ANONYMOUS_VERSION,
            reports: 1248,
            rows: [
                {value: "windows", reports: 721},
                {value: "macos", reports: 386},
                {value: "linux", reports: 138},
            ],
            rest: {reports: 3},
        },
    ],
} satisfies BreakdownResponse;

/** `weeks=4` 的回答：最近四个已经过完的安装周；还没过完的周后面的格子是 null。 */
export const dashboardRetention = {
    unit: "reports",
    from: "2026-W44",
    to: "2026-W47",
    weeksAfter: [1, 2, 4, 8],
    segments: [
        {
            anonymousManifest: ANONYMOUS_VERSION,
            cohorts: [
                {week: "2026-W44", start: "2026-10-26", fresh: 210, retained: [118, 96, null, null]},
                {week: "2026-W45", start: "2026-11-02", fresh: 236, retained: [131, 104, null, null]},
                {week: "2026-W46", start: "2026-11-09", fresh: 198, retained: [106, null, null, null]},
                {week: "2026-W47", start: "2026-11-16", fresh: 251, retained: [null, null, null, null]},
            ],
        },
    ],
} satisfies RetentionSeriesResponse;

/** 使用档第 1 版的次数分档名，从小到大。 */
export const COUNT_BUCKETS = ["0", "1", "2-4", "5-9", "10-49", "50+"] as const;

/** 按 `COUNT_BUCKETS` 的顺序给各档的份数，列全。 */
export function bucketCounts(counts: readonly [number, number, number, number, number, number]): Record<string, number> {
    return Object.fromEntries(COUNT_BUCKETS.map((name, index) => [name, counts[index]!]));
}

export const dashboardProblems = {
    unit: "reports",
    from: LAST_DAY,
    to: LAST_DAY,
    appVersion: null,
    segments: [
        {
            usageManifest: USAGE_VERSION,
            buckets: [...COUNT_BUCKETS],
            reports: 980,
            errors: [
                {owner: "nbook", code: "store_locked", reports: 64, buckets: bucketCounts([0, 30, 18, 9, 5, 2])},
                {owner: "agent", code: "model_timeout", reports: 41, buckets: bucketCounts([0, 25, 10, 4, 2, 0])},
                {owner: "nbook", code: "plugin_failed", reports: 17, buckets: bucketCounts([0, 12, 4, 1, 0, 0])},
                {owner: "story", code: "index_corrupt", reports: 6, buckets: bucketCounts([0, 5, 1, 0, 0, 0])},
            ],
            // 合并掉的各行份数之和：同一份上报带几个被合并的错误时计几次，所以可以大于当天的份数，页面不给占比。
            rest: {reports: 9, buckets: bucketCounts([0, 6, 2, 1, 0, 0])},
            // 崩溃的 5 到 9 次、10 到 49 次、50 次以上三档页面合成一格“5 次以上”（合计 4）。
            crashes: bucketCounts([921, 41, 14, 3, 1, 0]),
            upgrade: {none: 802, succeeded: 163, failed: 15},
        },
    ],
} satisfies ErrorsResponse;

/** 还没有任何上报的看板：每块都是“没有数据”。`overview` 的心跳段仍按服务端时钟给出，只是各段为空。 */
export const dashboardEmpty = {
    overview: {...dashboardOverview, segments: []} satisfies OverviewResponse,
    active: {unit: "reports", from: dateBefore(27), to: LAST_DAY, segments: []} satisfies ActiveSeriesResponse,
    online: {...dashboardOnline, segments: []} satisfies OnlineSeriesResponse,
    versions: {unit: "reports", day: LAST_DAY, dimension: "version", segments: []} satisfies BreakdownResponse,
    systems: {unit: "reports", day: LAST_DAY, dimension: "os", segments: []} satisfies BreakdownResponse,
    retention: {unit: "reports", from: "2026-W44", to: "2026-W47", weeksAfter: [1, 2, 4, 8], segments: []} satisfies RetentionSeriesResponse,
    problems: {unit: "reports", from: LAST_DAY, to: LAST_DAY, appVersion: null, segments: []} satisfies ErrorsResponse,
};

/**
 * 合同 schema 的检查清单：一个单位是“一个 schema 加一份取值”，同一个 schema 可以有几份（`days=7|28|90`、空库）。名字是导出名，
 * 按范围或按块分的字典写成 `dashboardActive[7]`、`dashboardEmpty.overview`，`tests/e2e-fixtures.test.ts` 按前面的导出名对账。
 * 辅助值（`LAST_DAY`、`MISSING_DAYS`、`activeDays` 等）不入名单。
 */
export const DASHBOARD_FIXTURES: readonly {readonly name: string; readonly schema: TSchema; readonly value: unknown}[] = [
    {name: "dashboardOverview", schema: OverviewResponse, value: dashboardOverview},
    {name: "dashboardActive[7]", schema: ActiveSeriesResponse, value: dashboardActive[7]},
    {name: "dashboardActive[28]", schema: ActiveSeriesResponse, value: dashboardActive[28]},
    {name: "dashboardActive[90]", schema: ActiveSeriesResponse, value: dashboardActive[90]},
    {name: "dashboardOnline", schema: OnlineSeriesResponse, value: dashboardOnline},
    {name: "dashboardVersions", schema: BreakdownResponse, value: dashboardVersions},
    {name: "dashboardSystems", schema: BreakdownResponse, value: dashboardSystems},
    {name: "dashboardRetention", schema: RetentionSeriesResponse, value: dashboardRetention},
    {name: "dashboardProblems", schema: ErrorsResponse, value: dashboardProblems},
    {name: "dashboardEmpty.overview", schema: OverviewResponse, value: dashboardEmpty.overview},
    {name: "dashboardEmpty.active", schema: ActiveSeriesResponse, value: dashboardEmpty.active},
    {name: "dashboardEmpty.online", schema: OnlineSeriesResponse, value: dashboardEmpty.online},
    {name: "dashboardEmpty.versions", schema: BreakdownResponse, value: dashboardEmpty.versions},
    {name: "dashboardEmpty.systems", schema: BreakdownResponse, value: dashboardEmpty.systems},
    {name: "dashboardEmpty.retention", schema: RetentionSeriesResponse, value: dashboardEmpty.retention},
    {name: "dashboardEmpty.problems", schema: ErrorsResponse, value: dashboardEmpty.problems},
];
