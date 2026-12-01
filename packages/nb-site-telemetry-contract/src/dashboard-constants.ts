/**
 * 看板的六个只读查询接口里不带 TypeBox 运行时的部分（docs/specs/site/telemetry-dashboard.md 的接口表、失败表与输出 2 到 5）：
 * 路径、失败码与状态、维度、窗口、上限与缺省、口径的单位。官网的看板只从 `./constants` 入口取这些（见 `constants.ts` 的文件头），
 * 所以这个文件不导入 TypeBox；响应与查询的 schema 在 `dashboard.ts`。
 */

/** 六个接口的路径，相对 `TELEMETRY_API_PREFIX`；都只有 `GET`。 */
export const DASHBOARD_PATHS = {
    overview: "/overview",
    activeSeries: "/series/active",
    retentionSeries: "/series/retention",
    onlineSeries: "/series/online",
    breakdown: "/breakdown",
    errors: "/errors",
} as const;

/**
 * 看板接口的失败码（Spec 的失败表）。第一个是 `validation_failed`，只有它带 `fields`（错误体的 schema 按这个位置拆开）。
 * 错误体的形状同 `site.accounts` 输出 22：`{"error":{"code","fields"?}}`。
 */
export const DASHBOARD_FAILURE_CODES = ["validation_failed", "unauthenticated", "forbidden", "unavailable"] as const;

export type DashboardFailureCode = (typeof DASHBOARD_FAILURE_CODES)[number];

/** 每个失败码的 HTTP 状态（Spec 的失败表）。 */
export const DASHBOARD_FAILURE_STATUS = {validation_failed: 400, unauthenticated: 401, forbidden: 403, unavailable: 503} as const satisfies Record<DashboardFailureCode, number>;

/**
 * `breakdown` 的维度。`os` 按系统合计（`os_version` 第一个 `-` 之前的前缀是 `windows`、`macos`、`linux` 的各成一行，其余归
 * `other`）；`osVersion` 是原样的系统与大版本。其余与每日上报的同名字段一一对应（`version` 是 `appVersion`）。
 */
export const BREAKDOWN_DIMENSIONS = ["version", "channel", "form", "os", "osVersion", "arch", "locale", "region", "noticeSeen"] as const;

export type BreakdownDimension = (typeof BREAKDOWN_DIMENSIONS)[number];

/** `overview` 给的几个活跃窗口（天数，Spec 输出 2 的 N）。 */
export const ACTIVE_WINDOWS = [1, 7, 28] as const;

/** 留存给的几个“安装周之后第 n 周”（Spec 输出 3）。 */
export const RETENTION_WEEKS_AFTER = [1, 2, 4, 8] as const;

/** 份数小于它的格子合并成一行合计（Spec 输出 5）；在每个清单版本的段里各自判。 */
export const SMALL_CELL_MIN = 5;

/** 心跳段的长度（分钟），同 `site.telemetry-ingest` 的心跳段。 */
export const HEARTBEAT_SEGMENT_MINUTES = 15;

/**
 * 查询跨度的上限与缺省（接口表）：活跃的天数、留存的周数、在线的小时数、错误的天数。跨度用“截止加长度”给，截止省略时
 * 按服务端的今天（留存是最后一个满了的周，在线是当前心跳段的起点）。
 */
export const DASHBOARD_LIMITS = {
    activeDays: {max: 400, default: 28},
    retentionWeeks: {max: 26, default: 4},
    onlineHours: {max: 336, default: 24},
    errorDays: {max: 7, default: 1},
} as const;

/** 响应里口径字段 `unit` 的取值（Spec 输出 8）：每日上报的份数，或心跳次数。 */
export const DASHBOARD_UNITS = ["reports", "heartbeats"] as const;

export type DashboardUnit = (typeof DASHBOARD_UNITS)[number];

/** `overview` 的开启比例的分母（Spec 输出 8）：每日上报的份数。 */
export const DASHBOARD_DENOMINATOR = "daily_reports";
