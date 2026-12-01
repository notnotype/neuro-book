/**
 * 看板的数据从哪来（docs/specs/site/telemetry-dashboard.md 的接口表）：页面只认这个接口，不直接导入数据。每个方法发一个统计模块的
 * 查询请求，成功的回答交 `adapter.ts` 转成视图模型；失败照 `http/core.ts` 原样交回，由面板显示原因与重试。
 *
 * 组件测试由注入的 `fetch` 回答（`testing/dashboard-answers.ts`），浏览器场景由假接口（`e2e/fake-api.ts`）回答，两边各自准备
 * 合同形状的响应，都按 `DASHBOARD_REQUESTS` 的路径对上请求。
 */

import {DASHBOARD_PATHS, TELEMETRY_API_PREFIX} from "@notnotype/nb-site-telemetry-contract/constants";
import type {BreakdownDimension} from "@notnotype/nb-site-telemetry-contract/constants";

import type {ApiCore, Result} from "../../../http/core";
import {activeOf, breakdownOf, onlineOf, problemsOf, retentionOf, todayOf} from "./adapter";
import {RETENTION_SHOWN_WEEKS, type ActiveSeries, type Breakdown, type DashboardRange, type DashboardToday, type OnlineSeries, type Problems, type Retention} from "./model";

/** 看板用到的 `breakdown` 维度：版本与系统（按家族合计）。 */
export type ShownDimension = Extract<BreakdownDimension, "version" | "os">;

export interface DashboardSource {
    /** 今天的四个数与清单版本（`overview`）。 */
    today(): Promise<Result<DashboardToday>>;
    /** 最近 `range` 天的活跃（`series/active`）。 */
    active(range: DashboardRange): Promise<Result<ActiveSeries>>;
    /** 近 24 小时的心跳（`series/online`）。 */
    online(): Promise<Result<OnlineSeries>>;
    /** 今天按一个维度分的份数（`breakdown`）。 */
    breakdown(dimension: ShownDimension): Promise<Result<Breakdown>>;
    /** 最近几个安装周的留存（`series/retention`）。 */
    retention(): Promise<Result<Retention>>;
    /** 今天的错误、崩溃与升级（`errors`）。 */
    problems(): Promise<Result<Problems>>;
}

/**
 * 看板发的每个请求的完整路径（带查询串），由合同包的前缀与 `DASHBOARD_PATHS` 拼成；键与 `DashboardSource` 的方法同名。
 * 组件测试与假接口按它回答。日期参数都省略，由服务端按它的今天算；跨度只给长度。
 */
export const DASHBOARD_REQUESTS = {
    today: `${TELEMETRY_API_PREFIX}${DASHBOARD_PATHS.overview}`,
    active: (range: DashboardRange): string => `${TELEMETRY_API_PREFIX}${DASHBOARD_PATHS.activeSeries}?days=${range}`,
    online: `${TELEMETRY_API_PREFIX}${DASHBOARD_PATHS.onlineSeries}`,
    breakdown: (dimension: ShownDimension): string => `${TELEMETRY_API_PREFIX}${DASHBOARD_PATHS.breakdown}?dimension=${dimension}`,
    retention: `${TELEMETRY_API_PREFIX}${DASHBOARD_PATHS.retentionSeries}?weeks=${RETENTION_SHOWN_WEEKS}`,
    problems: `${TELEMETRY_API_PREFIX}${DASHBOARD_PATHS.errors}`,
} as const;

export function createDashboardSource(api: ApiCore): DashboardSource {
    const get = async <Response, View>(path: string, adapt: (response: Response) => View): Promise<Result<View>> => {
        const result = await api.request<Response>({method: "GET", path});
        return result.ok ? {ok: true, value: adapt(result.value)} : result;
    };
    return {
        today: () => get(DASHBOARD_REQUESTS.today, todayOf),
        active: (range) => get(DASHBOARD_REQUESTS.active(range), activeOf),
        online: () => get(DASHBOARD_REQUESTS.online, onlineOf),
        breakdown: (dimension) => get(DASHBOARD_REQUESTS.breakdown(dimension), breakdownOf),
        retention: () => get(DASHBOARD_REQUESTS.retention, retentionOf),
        problems: () => get(DASHBOARD_REQUESTS.problems, problemsOf),
    };
}
