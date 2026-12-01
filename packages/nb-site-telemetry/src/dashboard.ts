/**
 * 看板的六个只读查询接口（docs/specs/site/telemetry-dashboard.md 的接口表、输出 1 与失败表）。入口把子应用挂在站点地址的
 * `TELEMETRY_API_PREFIX` 下，路由是合同包的 `DASHBOARD_PATHS`。
 *
 * 一个请求依次：
 * 1. 响应一律带 `Cache-Control: no-store`；
 * 2. 问身份（`whoami`，入口的转接）：匿名 `unauthenticated`，不是管理员 `forbidden`，账号模块不可用或回答读不懂 `unavailable`
 *    （不当作匿名放行）。只看问身份的回答，不看账号模块的同意门槛。问身份在解析参数之前，所以匿名带坏参数得 401；
 * 3. 解析查询串：同一个键给了几次、多出不认识的键、取值不合规则，都是 `validation_failed`，`fields` 是这些键名。写法按合同包
 *    查询 schema 里这个键的 schema 判，范围与日历上存在与否在这里判。日期参数省略时按 `clock.now()` 的服务端日；
 * 4. 查询（`dashboard-queries.ts`）：一个请求的全部读是一个同步事务，问身份的 `await` 在它之前。
 *
 * 读统计库时库一时用不了（`isDbUnavailable`）回 503 `unavailable`；别的错误记一行只带错误类型的 error，回 500 `internal`。
 */

import {
    ActiveSeriesQuery,
    BreakdownQuery,
    DASHBOARD_FAILURE_STATUS,
    DASHBOARD_LIMITS,
    DASHBOARD_PATHS,
    ErrorsQuery,
    OnlineSeriesQuery,
    OverviewQuery,
    RetentionSeriesQuery,
    type BreakdownDimension,
    type DashboardFailureCode,
} from "@notnotype/nb-site-telemetry-contract";
import {Hono, type Context, type MiddlewareHandler} from "hono";
import type {TObject} from "typebox";
import {Value} from "typebox/value";

import type {DashboardQueries} from "./dashboard-queries";
import {HEARTBEAT_SEGMENT_MS, heartbeatSegmentAt, isoWeekMonday, isoWeekMondayOf, parseServerDay, serverDayAt} from "./days";
import {identityOf} from "./identity";
import type {TelemetryLog} from "./log";
import {isDbUnavailable} from "./store";

export interface DashboardOptions {
    readonly queries: DashboardQueries;
    /** 模块的时钟：省略的日期参数按它的服务端日，`overview` 的心跳段按它的此刻。 */
    readonly clock: {now(): number};
    readonly log: TelemetryLog;
    /** 问身份（`ModuleContext.whoami`）。 */
    readonly whoami: (request: Request) => Promise<Response>;
}

/** 业务上的拒绝：抛出它，由出口转成错误体。 */
class DashboardFailure extends Error {
    constructor(
        readonly code: DashboardFailureCode,
        readonly fields: readonly string[] = [],
    ) {
        super(code);
    }
}

const SEGMENTS_PER_HOUR = 3_600_000 / HEARTBEAT_SEGMENT_MS;

/** 读查询串时收集不合规则的键名，最后一起报。 */
interface QueryReader {
    /** 键的原文；没给、或这个键已经不合规则时为 undefined。 */
    get(key: string): string | undefined;
    /** 记下一个不合规则的键。 */
    reject(key: string): void;
    /** 有不合规则的键时抛 `validation_failed`。 */
    done(): void;
}

/**
 * 按合同包的一个查询 schema 读查询串：不认识的键与给了几次的键不合规则；认识的键按 schema 里它那一项判写法；必填的键缺了不合规则。
 * 直接读 URL 上的参数，不经 `c.req.query()`：它只给每个键的第一个值，名叫 `__proto__` 的键也看不见（同反馈模块）。
 */
function readQuery(c: Context, schema: TObject): QueryReader {
    const params = new URL(c.req.url).searchParams;
    const values = new Map<string, string>();
    const fields: string[] = [];
    for (const key of new Set(params.keys())) {
        const property = Object.hasOwn(schema.properties, key) ? schema.properties[key] : undefined;
        const all = params.getAll(key);
        if (property === undefined || all.length > 1 || !Value.Check(property, all[0])) fields.push(key);
        else values.set(key, all[0]!);
    }
    for (const key of schema.required ?? []) if (!params.has(key)) fields.push(key);
    return {
        get: (key) => values.get(key),
        reject: (key) => void fields.push(key),
        done: () => {
            if (fields.length > 0) throw new DashboardFailure("validation_failed", fields);
        },
    };
}

/** 长度参数：写法已按 schema 判过（1 到 4 位、不以 0 开头），这里判上限；没给时取缺省。 */
function lengthOf(query: QueryReader, key: string, limit: {readonly max: number; readonly default: number}): number {
    const text = query.get(key);
    if (text === undefined) return limit.default;
    const value = Number(text);
    if (value > limit.max) query.reject(key);
    return value;
}

/** 日期参数：写法已按 schema 判过，这里判日历上有这一天（`2026-02-30` 不合规则）；没给时取 `fallback`。 */
function dayOf(query: QueryReader, key: string, fallback: number): number {
    const text = query.get(key);
    if (text === undefined) return fallback;
    const day = parseServerDay(text);
    if (day === null) {
        query.reject(key);
        return fallback;
    }
    return day;
}

export function createDashboardApp(options: DashboardOptions): Hono {
    const {queries, clock} = options;

    const guard: MiddlewareHandler = async (c, next) => {
        c.header("Cache-Control", "no-store");
        const identity = await identityOf(await options.whoami(c.req.raw));
        if (identity !== "admin") throw new DashboardFailure(identity === "anonymous" ? "unauthenticated" : identity === "user" ? "forbidden" : "unavailable");
        await next();
    };

    // 问身份挂在六个路由上，不挂 `*`：前缀下没人接的地址照样落到入口的 404（`site.operations`），不因没登录变成 401。
    const app = new Hono();

    app.get(DASHBOARD_PATHS.overview, guard, (c) => {
        const now = clock.now();
        const today = serverDayAt(now);
        const query = readQuery(c, OverviewQuery);
        const day = dayOf(query, "day", today);
        query.done();
        // 最近一个已经结束的心跳段：按此刻算，与 `day` 无关；`day` 不是今天时没有这一项（Spec 输出 4）。
        return c.json(queries.overview(day, day === today ? heartbeatSegmentAt(now) - 1 : null));
    });

    app.get(DASHBOARD_PATHS.activeSeries, guard, (c) => {
        const query = readQuery(c, ActiveSeriesQuery);
        const to = dayOf(query, "to", serverDayAt(clock.now()));
        const days = lengthOf(query, "days", DASHBOARD_LIMITS.activeDays);
        query.done();
        return c.json(queries.activeSeries(to, days));
    });

    app.get(DASHBOARD_PATHS.retentionSeries, guard, (c) => {
        const today = serverDayAt(clock.now());
        const query = readQuery(c, RetentionSeriesQuery);
        // 缺省是今天所在周的上一周：最后一个满了的周。
        let to = isoWeekMondayOf(today) - 7;
        const week = query.get("to");
        if (week !== undefined) {
            const monday = isoWeekMonday(Number(week.slice(0, 4)), Number(week.slice(6)));
            if (monday === null) query.reject("to");
            else to = monday;
        }
        const weeks = lengthOf(query, "weeks", DASHBOARD_LIMITS.retentionWeeks);
        query.done();
        return c.json(queries.retentionSeries(to, weeks, today));
    });

    app.get(DASHBOARD_PATHS.onlineSeries, guard, (c) => {
        const query = readQuery(c, OnlineSeriesQuery);
        // 缺省是当前心跳段的起点：窗口 `[to - hours, to)` 只含已经结束的段。给了时向下取整到段的起点。
        let to = heartbeatSegmentAt(clock.now());
        const instant = query.get("to");
        if (instant !== undefined) {
            const ms = Date.parse(instant);
            // 写法对而日历上不存在的时刻（`2026-02-30T…`）解析出的时刻写回去不是原文。
            if (Number.isNaN(ms) || new Date(ms).toISOString() !== instant) query.reject("to");
            else to = heartbeatSegmentAt(ms);
        }
        const hours = lengthOf(query, "hours", DASHBOARD_LIMITS.onlineHours);
        query.done();
        return c.json(queries.onlineSeries(to - hours * SEGMENTS_PER_HOUR, to));
    });

    app.get(DASHBOARD_PATHS.breakdown, guard, (c) => {
        const query = readQuery(c, BreakdownQuery);
        const day = dayOf(query, "day", serverDayAt(clock.now()));
        query.done();
        // 维度的取值已按 schema 判过，是 `BREAKDOWN_DIMENSIONS` 之一。
        const dimension = query.get("dimension") as BreakdownDimension;
        return c.json(queries.breakdown(dimension, day));
    });

    app.get(DASHBOARD_PATHS.errors, guard, (c) => {
        const query = readQuery(c, ErrorsQuery);
        const to = dayOf(query, "to", serverDayAt(clock.now()));
        const days = lengthOf(query, "days", DASHBOARD_LIMITS.errorDays);
        query.done();
        return c.json(queries.errors(to - days + 1, to, query.get("appVersion") ?? null));
    });

    app.onError((error, c) => {
        c.header("Cache-Control", "no-store");
        if (error instanceof DashboardFailure) {
            const body = error.code === "validation_failed" ? {error: {code: error.code, fields: error.fields}} : {error: {code: error.code}};
            return c.json(body, DASHBOARD_FAILURE_STATUS[error.code]);
        }
        if (isDbUnavailable(error)) {
            options.log.warn("telemetry.dashboard_db_unavailable", "telemetry database is not readable; dashboard answers 503", {dbCode: error.code ?? "unknown"});
            return c.json({error: {code: "unavailable"}}, 503);
        }
        // 程序错误：同账号与反馈模块，记一行只带错误类型的 error，回 500 `internal`，不把说明与堆栈给出去。
        options.log.error("telemetry.unhandled_error", "telemetry dashboard handler threw", {errorType: error instanceof Error ? error.name : typeof error});
        return c.json({error: {code: "internal"}}, 500);
    });

    return app;
}
