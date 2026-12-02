/**
 * 组件测试里看板的数据：按 `source.ts` 的 `DASHBOARD_REQUESTS` 回答 `GET`，回答是统计合同的响应形状（类型取合同包，写法与取值由
 * `tests/dashboard.test.ts` 过合同的 schema），经页面里真实的适配器转成视图模型。浏览器场景另有一份（`e2e/fixtures/dashboard.ts`），
 * 两边各自准备数据，页面不导入任何一份。
 *
 * 只给测试导入；产品代码不导入它，所以不进构建产物。
 */

import type {
    ActiveSeriesResponse,
    BreakdownResponse,
    ErrorsResponse,
    OnlineSeriesResponse,
    OverviewResponse,
    RetentionSeriesResponse,
} from "@notnotype/nb-site-telemetry-contract/constants";

import type {DashboardRange} from "../pages/admin/dashboard/model";
import {DASHBOARD_REQUESTS} from "../pages/admin/dashboard/source";

/** 看板一次要取的全部回答。活跃图按范围各一份。 */
export interface DashboardData {
    readonly today: OverviewResponse;
    readonly active: Readonly<Record<DashboardRange, ActiveSeriesResponse>>;
    readonly online: OnlineSeriesResponse;
    readonly versions: BreakdownResponse;
    readonly systems: BreakdownResponse;
    readonly retention: RetentionSeriesResponse;
    readonly problems: ErrorsResponse;
}

/** 使用档第 1 版的次数分档名，从小到大。 */
const COUNT_BUCKETS = ["0", "1", "2-4", "5-9", "10-49", "50+"] as const;

/** 按次数分档记的份数，与 `COUNT_BUCKETS` 一一对应。 */
export function bucketCounts(counts: readonly [number, number, number, number, number, number]): Record<string, number> {
    return Object.fromEntries(COUNT_BUCKETS.map((name, index) => [name, counts[index]!]));
}

const TODAY = "2026-11-26";

/** 最近一个已经结束的心跳段（服务端今天的）。 */
const ONLINE_SEGMENT = {unit: "heartbeats", start: "2026-11-26T09:00:00.000Z", end: "2026-11-26T09:15:00.000Z"} as const;

function emptyActive(from: string): ActiveSeriesResponse {
    return {unit: "reports", from, to: TODAY, segments: []};
}

/** 还没有任何上报的看板：管理员登录之后落在看板上的用例，不在乎看板时用它。每个响应都没有段（一个清单版本也没有）。 */
export const EMPTY_DASHBOARD: DashboardData = {
    today: {unit: "reports", denominator: "daily_reports", day: TODAY, previousDay: "2026-11-25", onlineSegment: ONLINE_SEGMENT, segments: []},
    active: {7: emptyActive("2026-11-20"), 28: emptyActive("2026-10-30"), 90: emptyActive("2026-08-29")},
    online: {unit: "heartbeats", from: "2026-11-25T09:15:00.000Z", to: "2026-11-26T09:15:00.000Z", segmentMinutes: 15, segments: []},
    versions: {unit: "reports", day: TODAY, dimension: "version", segments: []},
    systems: {unit: "reports", day: TODAY, dimension: "os", segments: []},
    retention: {unit: "reports", from: "2026-W44", to: "2026-W47", weeksAfter: [1, 2, 4, 8], segments: []},
    problems: {unit: "reports", from: TODAY, to: TODAY, appVersion: null, segments: []},
};

/** `series/active` 的一天，新增按 0。 */
function activeDay(day: string, daily: number, weekly: number, monthly: number) {
    return {day, daily, weekly, monthly, fresh: 0};
}

/** 只有第 1 版一段、各块都有数的看板。 */
export const SAMPLE_DASHBOARD: DashboardData = {
    today: {
        ...EMPTY_DASHBOARD.today,
        segments: [{
            anonymousManifest: 1,
            reports: 200,
            usageEnabled: 85,
            windows: [{days: 1, active: 1234, fresh: 56}, {days: 7, active: 3100, fresh: 300}, {days: 28, active: 9100, fresh: 900}],
            previous: {active: 1100, fresh: 50},
            online: {open: {beats: 90, forms: {desktop: 80, cli: 10}}, active: {beats: 78, forms: {desktop: 70, cli: 8}}},
        }],
    },
    active: {
        7: {...EMPTY_DASHBOARD.active[7], segments: [{anonymousManifest: 1, days: [activeDay("2026-11-20", 100, 300, 900), activeDay(TODAY, 120, 310, 910)]}]},
        28: {...EMPTY_DASHBOARD.active[28], segments: [{anonymousManifest: 1, days: [activeDay("2026-11-01", 90, 280, 880), activeDay(TODAY, 120, 310, 910)]}]},
        90: {...EMPTY_DASHBOARD.active[90], segments: [{anonymousManifest: 1, days: [activeDay("2026-09-01", 40, 120, 400)]}]},
    },
    online: {...EMPTY_DASHBOARD.online, segments: [{anonymousManifest: 1, points: [{start: "2026-11-25T10:00:00.000Z", open: {beats: 36, forms: {desktop: 33, cli: 3}}, active: {beats: 30, forms: {desktop: 28, cli: 2}}}]}]},
    versions: {...EMPTY_DASHBOARD.versions, segments: [{anonymousManifest: 1, reports: 100, rows: [{value: "0.15.0", reports: 60}, {value: "0.14.2", reports: 30}], rest: {reports: 10}}]},
    systems: {...EMPTY_DASHBOARD.systems, segments: [{anonymousManifest: 1, reports: 100, rows: [{value: "windows", reports: 70}, {value: "macos", reports: 30}], rest: null}]},
    retention: {...EMPTY_DASHBOARD.retention, segments: [{anonymousManifest: 1, cohorts: [{week: "2026-W45", start: "2026-11-02", fresh: 40, retained: [20, 10, null, null]}]}]},
    problems: {
        ...EMPTY_DASHBOARD.problems,
        segments: [{
            usageManifest: 1,
            buckets: [...COUNT_BUCKETS],
            reports: 200,
            errors: [{owner: "nbook", code: "store_locked", reports: 50, buckets: bucketCounts([0, 30, 10, 5, 4, 1])}],
            rest: null,
            crashes: bucketCounts([180, 15, 4, 1, 0, 0]),
            upgrade: {none: 150, succeeded: 45, failed: 5},
        }],
    },
};

/** 每条 `GET` 的路径与它回答的那份数据。 */
export function dashboardBodies(data: DashboardData): ReadonlyMap<string, unknown> {
    return new Map<string, unknown>([
        [DASHBOARD_REQUESTS.today, data.today],
        [DASHBOARD_REQUESTS.active(7), data.active[7]],
        [DASHBOARD_REQUESTS.active(28), data.active[28]],
        [DASHBOARD_REQUESTS.active(90), data.active[90]],
        [DASHBOARD_REQUESTS.online, data.online],
        [DASHBOARD_REQUESTS.breakdown("version"), data.versions],
        [DASHBOARD_REQUESTS.breakdown("os"), data.systems],
        [DASHBOARD_REQUESTS.retention, data.retention],
        [DASHBOARD_REQUESTS.problems, data.problems],
    ]);
}

/**
 * 装置（`site-harness.ts`）的处理器：键是 `"GET /api/telemetry/v1/overview"` 这样的写法，用例可以再盖掉其中几条（让它失败、晚到）。
 * 处理器不读参数，类型就不提装置的 `Handler`：`tests/dashboard.test.ts` 也导入本文件，它的类型检查不带 DOM，导入装置就要查整个站点。
 */
export function dashboardHandlers(data: DashboardData): Record<string, () => Response> {
    return Object.fromEntries([...dashboardBodies(data)].map(([path, body]) => [`GET ${path}`, () => Response.json(body)]));
}
