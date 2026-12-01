/**
 * 看板的数据从哪来（t10 计划 3.5“与 t11 的分界”）：页面只认这个接口，不直接导入数据。组件测试由注入的 `fetch` 回答，
 * 浏览器场景由假接口（`e2e/fake-api.ts`）回答，两边各自准备数据。
 *
 * 请求的路径与查询串已按统计合同包的 `DASHBOARD_PATHS` 拼好（`DASHBOARD_REQUESTS`）；回答现在仍直接当作视图模型
 * （`model.ts`），不是接口的响应形状，与真实服务的回答对不上（适配器归 t11 第 5 片）。
 */

import {DASHBOARD_PATHS, TELEMETRY_API_PREFIX} from "@notnotype/nb-site-telemetry-contract/constants";

import type {ApiCore, Result} from "../../../http/core";
import {RETENTION_SHOWN_WEEKS, type ActiveSeries, type Breakdown, type DashboardRange, type DashboardToday, type OnlineSeries, type Problems, type Retention} from "./model";

/** 版本与系统两个维度（接口表里 `breakdown` 的维度还有别的，看板只用这两个）。 */
export type BreakdownDimension = "version" | "os";

export interface DashboardSource {
    /** 今天的四个数与清单版本（暂取 `overview`；其中几项 `overview` 给不了，见 `DashboardToday`）。 */
    today(): Promise<Result<DashboardToday>>;
    /** 最近 `range` 天的活跃（`series/active`）。 */
    active(range: DashboardRange): Promise<Result<ActiveSeries>>;
    /** 近 24 小时的心跳（`series/online`）。 */
    online(): Promise<Result<OnlineSeries>>;
    /** 今天按一个维度分的份数（`breakdown`）。 */
    breakdown(dimension: BreakdownDimension): Promise<Result<Breakdown>>;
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
    breakdown: (dimension: BreakdownDimension): string => `${TELEMETRY_API_PREFIX}${DASHBOARD_PATHS.breakdown}?dimension=${dimension}`,
    retention: `${TELEMETRY_API_PREFIX}${DASHBOARD_PATHS.retentionSeries}?weeks=${RETENTION_SHOWN_WEEKS}`,
    problems: `${TELEMETRY_API_PREFIX}${DASHBOARD_PATHS.errors}`,
} as const;

export function createDashboardSource(api: ApiCore): DashboardSource {
    const get = <T>(path: string): Promise<Result<T>> => api.request<T>({method: "GET", path});
    return {
        today: () => get(DASHBOARD_REQUESTS.today),
        active: (range) => get(DASHBOARD_REQUESTS.active(range)),
        online: () => get(DASHBOARD_REQUESTS.online),
        breakdown: (dimension) => get(DASHBOARD_REQUESTS.breakdown(dimension)),
        retention: () => get(DASHBOARD_REQUESTS.retention),
        problems: () => get(DASHBOARD_REQUESTS.problems),
    };
}
