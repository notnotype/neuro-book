/**
 * 看板的六个只读查询接口的查询串与响应（docs/specs/site/telemetry-dashboard.md 的接口表、输出 1 到 8 与失败表）。路径、失败码、
 * 维度与上限在不导入 TypeBox 的 `dashboard-constants.ts`。
 *
 * 响应的约定（各接口一样）：
 * - `segments` 按清单版本分段、按版本从小到大（Spec 输出 6）：读每日上报与心跳的按匿名档版本（`anonymousManifest`），`errors`
 *   按使用档版本（`usageManifest`）。接口不跨段相加。一个版本在这次读的范围里有任何一行就得到一段。
 * - 一个日子（安装周、心跳段）只要有一段有数据，就出现在每一段里，没有的段给 0（Spec 输出 7）；所以几段按名字相加是对的。
 * - 每个响应带口径字段 `unit`（Spec 输出 8）。
 * - 响应都拒收多余的键：合同测试与前端的 fixture 用 `Value.Check` 核对，多带的字段也拦下。
 *
 * 查询串的 schema 给合同测试拼参数、给读文档的人看；服务端逐键判，报出不合规则的键名，不拿它们做 `Value.Check`。查询串的值
 * 都是字符串：长度参数是 1 到 4 位不以 0 开头的整数，范围（`DASHBOARD_LIMITS`）写在说明里，由服务端判。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {BREAKDOWN_DIMENSIONS, DASHBOARD_FAILURE_CODES, DASHBOARD_LIMITS, HEARTBEAT_SEGMENT_MINUTES} from "./dashboard-constants";
import {LATEST_ANONYMOUS_MANIFEST} from "./manifest";
import {literalUnion, nullable, strictObject} from "./schema";

/** 非负的份数或次数。 */
const Count = Type.Integer({minimum: 0});

/** 清单版本号。 */
const Version = Type.Integer({minimum: 1});

/** 服务端日：`YYYY-MM-DD`，UTC。 */
export const ServerDay = Type.String({pattern: "^\\d{4}-\\d{2}-\\d{2}$"});

/** ISO 周：`YYYY-Www`，与清单里 `installWeek` 的写法相同。 */
export const IsoWeek = Type.String({pattern: "^\\d{4}-W(0[1-9]|[1-4]\\d|5[0-3])$"});

/** 时刻：到毫秒的 UTC，与 `Date.prototype.toISOString()` 同形。 */
export const Instant = Type.String({pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$"});

/** 按取值记的份数：键是取值名。 */
const Counts = Type.Record(Type.String(), Count);

const BreakdownDimensionSchema = literalUnion(BREAKDOWN_DIMENSIONS);

/** 查询串里的长度参数：1 到 4 位、不以 0 开头的整数；上限由服务端按 `DASHBOARD_LIMITS` 判。 */
function lengthParam(description: string) {
    return Type.Optional(Type.String({pattern: "^[1-9][0-9]{0,3}$", description}));
}

// ---------- 查询串 ----------

export const OverviewQuery = strictObject({day: Type.Optional(ServerDay)});

export const ActiveSeriesQuery = strictObject({
    to: Type.Optional(ServerDay),
    days: lengthParam(`1 到 ${String(DASHBOARD_LIMITS.activeDays.max)}，缺省 ${String(DASHBOARD_LIMITS.activeDays.default)}`),
});

export const RetentionSeriesQuery = strictObject({
    to: Type.Optional(IsoWeek),
    weeks: lengthParam(`1 到 ${String(DASHBOARD_LIMITS.retentionWeeks.max)}，缺省 ${String(DASHBOARD_LIMITS.retentionWeeks.default)}`),
});

export const OnlineSeriesQuery = strictObject({
    to: Type.Optional(Instant),
    hours: lengthParam(`1 到 ${String(DASHBOARD_LIMITS.onlineHours.max)}，缺省 ${String(DASHBOARD_LIMITS.onlineHours.default)}`),
});

export const BreakdownQuery = strictObject({dimension: BreakdownDimensionSchema, day: Type.Optional(ServerDay)});

export const ErrorsQuery = strictObject({
    to: Type.Optional(ServerDay),
    days: lengthParam(`1 到 ${String(DASHBOARD_LIMITS.errorDays.max)}，缺省 ${String(DASHBOARD_LIMITS.errorDays.default)}`),
    /** 协议 `appVersion` 的写法，或聚合里超出版本上限的 `other`。 */
    appVersion: Type.Optional(Type.Union([LATEST_ANONYMOUS_MANIFEST.daily.appVersion!.schema, Type.Literal("other")])),
});

// ---------- 错误体 ----------

/** 不带 `fields` 的码（第一个是 `validation_failed`，用解构取元组）。 */
const [, ...CODES_WITHOUT_FIELDS] = DASHBOARD_FAILURE_CODES;

/** 失败的响应体，同 `site.accounts` 输出 22：只有 `validation_failed` 带 `fields`，是不合规则的查询键名。 */
export const DashboardErrorBody = Type.Union([
    strictObject({error: strictObject({code: Type.Literal("validation_failed"), fields: Type.Array(Type.String())})}),
    strictObject({error: strictObject({code: literalUnion(CODES_WITHOUT_FIELDS)})}),
]);

// ---------- 响应 ----------

function activeWindow<const Days extends number>(days: Days) {
    return strictObject({days: Type.Literal(days), active: Count, fresh: Count});
}

/** 一个心跳段里两种心跳各自的次数与按运行形态分的次数（Spec 输出 4）：`open` 是应用开着，`active` 是有用户操作。 */
const Online = strictObject({open: strictObject({beats: Count, forms: Counts}), active: strictObject({beats: Count, forms: Counts})});

/**
 * `overview`：`day` 那一天的份数、开启的份数、1、7、28 日活跃与新增，`previousDay` 全天的 1 日活跃与新增（`previous`），
 * 与最近一个已经结束的心跳段的心跳次数。`onlineSegment` 按请求时的服务端时钟取，与 `day` 无关；`day` 不是服务端今天时它为
 * null，各段的 `online` 也为 null。`forms` 列出那一版匿名档心跳 `form` 的全部取值，没有的给 0。
 */
export const OverviewResponse = strictObject({
    unit: Type.Literal("reports"),
    denominator: Type.Literal("daily_reports"),
    day: ServerDay,
    previousDay: ServerDay,
    onlineSegment: nullable(strictObject({unit: Type.Literal("heartbeats"), start: Instant, end: Instant})),
    segments: Type.Array(
        strictObject({
            anonymousManifest: Version,
            reports: Count,
            usageEnabled: Count,
            windows: Type.Tuple([activeWindow(1), activeWindow(7), activeWindow(28)]),
            previous: strictObject({active: Count, fresh: Count}),
            online: nullable(Online),
        }),
    ),
});

/** `series/active`：`[from, to]` 里有上报的日子，每天的日、7 日、28 日活跃与新增（Spec 输出 2、7）。 */
export const ActiveSeriesResponse = strictObject({
    unit: Type.Literal("reports"),
    from: ServerDay,
    to: ServerDay,
    segments: Type.Array(
        strictObject({
            anonymousManifest: Version,
            days: Type.Array(strictObject({day: ServerDay, daily: Count, weekly: Count, monthly: Count, fresh: Count})),
        }),
    ),
});

/**
 * `series/retention`：`[from, to]` 里每个安装周的新增，与之后第 1、2、4、8 周的 7 日活跃（Spec 输出 3）。`start` 是那一周的周一；
 * `retained` 与 `weeksAfter` 一一对应，那一周还没过完时为 null，过完了而没有上报为 0。
 */
export const RetentionSeriesResponse = strictObject({
    unit: Type.Literal("reports"),
    from: IsoWeek,
    to: IsoWeek,
    weeksAfter: Type.Tuple([Type.Literal(1), Type.Literal(2), Type.Literal(4), Type.Literal(8)]),
    segments: Type.Array(
        strictObject({
            anonymousManifest: Version,
            cohorts: Type.Array(strictObject({week: IsoWeek, start: ServerDay, fresh: Count, retained: Type.Array(nullable(Count), {minItems: 4, maxItems: 4})})),
        }),
    ),
});

/** `series/online`：`[from, to)` 里有心跳的段，每段两种心跳各自的次数与按运行形态分的次数（Spec 输出 4）；`forms` 补齐那一版的全部取值。 */
export const OnlineSeriesResponse = strictObject({
    unit: Type.Literal("heartbeats"),
    from: Instant,
    to: Instant,
    segmentMinutes: Type.Literal(HEARTBEAT_SEGMENT_MINUTES),
    segments: Type.Array(
        strictObject({
            anonymousManifest: Version,
            points: Type.Array(strictObject({start: Instant, ...Online.properties})),
        }),
    ),
});

/**
 * `breakdown`：那一天按一个维度分的份数（Spec 输出 5）。`rows` 按份数从多到少、同数按取值；份数小于 `SMALL_CELL_MIN` 的取值
 * 合并进 `rest`，没有被合并的取值时 `rest` 为 null。每份上报在一维上只有一个取值，`rows` 与 `rest` 之和等于这一段的 `reports`。
 */
export const BreakdownResponse = strictObject({
    unit: Type.Literal("reports"),
    day: ServerDay,
    dimension: BreakdownDimensionSchema,
    segments: Type.Array(
        strictObject({
            anonymousManifest: Version,
            reports: Count,
            rows: Type.Array(strictObject({value: Type.String(), reports: Count})),
            rest: nullable(strictObject({reports: Count})),
        }),
    ),
});

/**
 * `errors`：`[from, to]` 里带使用段的每日上报（`reports` 是份数），按拥有者加错误码的份数与次数分档，崩溃与升级的分布。
 * `buckets` 是这一版的分档名、从小到大；每行的 `buckets`、`crashes`、`upgrade` 列出这一版的全部取值，没有的给 0，不合并。
 * 错误的行按份数从多到少、同数按拥有者与码；份数小于 `SMALL_CELL_MIN` 的行合并进 `rest`。`rest.reports` 是合并掉的各行份数之和：
 * 一份上报可以带几个错误，同一份上报带几个被合并的错误时计几次，所以它可以大于这一段的 `reports`。
 */
export const ErrorsResponse = strictObject({
    unit: Type.Literal("reports"),
    from: ServerDay,
    to: ServerDay,
    appVersion: nullable(Type.String()),
    segments: Type.Array(
        strictObject({
            usageManifest: Version,
            buckets: Type.Array(Type.String()),
            reports: Count,
            errors: Type.Array(strictObject({owner: Type.String(), code: Type.String(), reports: Count, buckets: Counts})),
            rest: nullable(strictObject({reports: Count, buckets: Counts})),
            crashes: Counts,
            upgrade: Counts,
        }),
    ),
});

export type OverviewQuery = Static<typeof OverviewQuery>;
export type ActiveSeriesQuery = Static<typeof ActiveSeriesQuery>;
export type RetentionSeriesQuery = Static<typeof RetentionSeriesQuery>;
export type OnlineSeriesQuery = Static<typeof OnlineSeriesQuery>;
export type BreakdownQuery = Static<typeof BreakdownQuery>;
export type ErrorsQuery = Static<typeof ErrorsQuery>;
export type DashboardErrorBody = Static<typeof DashboardErrorBody>;
export type OverviewResponse = Static<typeof OverviewResponse>;
export type ActiveSeriesResponse = Static<typeof ActiveSeriesResponse>;
export type RetentionSeriesResponse = Static<typeof RetentionSeriesResponse>;
export type OnlineSeriesResponse = Static<typeof OnlineSeriesResponse>;
export type BreakdownResponse = Static<typeof BreakdownResponse>;
export type ErrorsResponse = Static<typeof ErrorsResponse>;
