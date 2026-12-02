/**
 * 看板接口的读（docs/specs/site/telemetry-dashboard.md 输出 2 到 8）。只读聚合表，不碰原始上报；算法在 `activity.ts` 的纯函数里。
 *
 * 每个方法是一个同步的 `db.transaction(...)`（普通的 DEFERRED，只读），里面没有 `await`：同一次请求读到的各张表出自同一个快照。
 * 聚合一批也是同一条连接上的同步事务（`aggregate.ts`），所以一次读不会落在一批的中间；`overview` 的今天、前一天与心跳段
 * 都在这一个事务里读。
 *
 * 分段与补零（Spec 输出 6、7，合同包 `dashboard.ts` 的文件头）：
 * - 每日上报与心跳按匿名档版本分段，错误按使用档版本分段；一个版本在这次读的行里有任何一行就得到一段，按版本从小到大。
 * - 一个日子（安装周、心跳段）只要有一段有数据，就列在每一段里，没有的段给 0。
 * - 取值的全表（心跳的 `form`、错误次数的分档、崩溃、升级）按版本从合同包的清单取；服务端不认识的版本取不到，只给读到的取值。
 */

import type {Database} from "bun:sqlite";
import {
    ACTIVE_WINDOWS,
    ANONYMOUS_MANIFESTS,
    HEARTBEAT_SEGMENT_MINUTES,
    RETENTION_WEEKS_AFTER,
    SMALL_CELL_MIN,
    USAGE_MANIFESTS,
    type ActiveSeriesResponse,
    type BreakdownDimension,
    type BreakdownResponse,
    type ErrorsResponse,
    type OnlineSeriesResponse,
    type OverviewResponse,
    type RetentionSeriesResponse,
    type ValueTable,
} from "@notnotype/nb-site-telemetry-contract";

import {activeCounts, COHORT_READ_DAYS, cohortRetention, mergeSmallCells, osFamily, type CountsByDay} from "./activity";
import {formatIsoWeek, formatServerDay, HEARTBEAT_SEGMENT_MS} from "./days";

/** 看板的六个读；参数都已解析成服务端日、周一或心跳段号（`dashboard.ts`）。 */
export interface DashboardQueries {
    /** `onlineSegment` 是最近一个已经结束的心跳段；`day` 不是今天时为 null，不读心跳。 */
    overview(day: number, onlineSegment: number | null): OverviewResponse;
    activeSeries(to: number, days: number): ActiveSeriesResponse;
    /** `to` 是最后一个安装周的周一；`today` 判一周过完了没有。 */
    retentionSeries(to: number, weeks: number, today: number): RetentionSeriesResponse;
    /** 心跳段 `[from, to)`。 */
    onlineSeries(from: number, to: number): OnlineSeriesResponse;
    breakdown(dimension: BreakdownDimension, day: number): BreakdownResponse;
    /** 服务端日 `[from, to]`；`appVersion` 为 null 时不按版本筛。 */
    errors(from: number, to: number, appVersion: string | null): ErrorsResponse;
}

/** 活跃数要往前多读几天：28 日窗口的第一天在截止日之前 27 天。 */
const LONGEST_WINDOW = ACTIVE_WINDOWS[ACTIVE_WINDOWS.length - 1];

/** 每日上报按单维度的份数（`telemetry_daily_count` 的 `dimension`）；`os` 读原样的系统再按前缀合计。 */
const DIMENSION_COLUMNS: Readonly<Record<BreakdownDimension, string>> = {
    version: "app_version",
    channel: "channel",
    form: "form",
    os: "os_version",
    osVersion: "os_version",
    arch: "arch",
    locale: "locale",
    region: "region",
    noticeSeen: "notice_seen",
};

/** 交叉表里没有具体安装周的那一档（`installWeek` 满 12 周发 `older`）。 */
const OLDER_INSTALL_WEEK = "older";

interface ActivityRow {
    readonly day: number;
    readonly version: number;
    readonly encoded: number;
    readonly reports: number;
}

/** 按版本、再按服务端日收份数。 */
function countsByVersion(rows: readonly ActivityRow[]): Map<number, Map<number, Map<number, number>>> {
    const byVersion = new Map<number, Map<number, Map<number, number>>>();
    for (const row of rows) {
        const byDay = getOrCreate(byVersion, row.version, () => new Map<number, Map<number, number>>());
        const counts = getOrCreate(byDay, row.day, () => new Map<number, number>());
        counts.set(row.encoded, (counts.get(row.encoded) ?? 0) + row.reports);
    }
    return byVersion;
}

function getOrCreate<Key, Value>(map: Map<Key, Value>, key: Key, create: () => Value): Value {
    let value = map.get(key);
    if (value === undefined) map.set(key, (value = create()));
    return value;
}

/** 几组版本合起来，从小到大。 */
function versionsOf(...groups: readonly Iterable<number>[]): number[] {
    const versions = new Set<number>();
    for (const group of groups) for (const version of group) versions.add(version);
    return [...versions].sort((a, b) => a - b);
}

/** 取值表的全部取值记 0，再加上读到的（服务端不认识的版本没有取值表，只有读到的）。 */
function filled(table: ValueTable | undefined, read: ReadonlyMap<string, number> | undefined): Record<string, number> {
    const result: Record<string, number> = {};
    for (const value of Object.keys(table ?? {})) result[value] = 0;
    for (const [value, count] of read ?? []) result[value] = (result[value] ?? 0) + count;
    return result;
}

function add(map: Map<string, number>, key: string, count: number): void {
    map.set(key, (map.get(key) ?? 0) + count);
}

/** 按码位比较两个取值（不随语言环境变）；行按份数从多到少、同数按它排（Spec 输出 5 的排序在合同包的说明里）。 */
function compareText(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

function instant(segment: number): string {
    return new Date(segment * HEARTBEAT_SEGMENT_MS).toISOString();
}

function heartbeatForms(version: number): ValueTable | undefined {
    return ANONYMOUS_MANIFESTS.get(version)?.heartbeat.form?.values;
}

const EMPTY_COUNTS: CountsByDay = new Map();

export function createDashboardQueries(db: Database): DashboardQueries {
    const activity = db.query<ActivityRow, [number, number]>(
        "SELECT server_day AS day, manifest_anonymous AS version, days_since_last AS encoded, reports FROM telemetry_daily_activity WHERE server_day BETWEEN ?1 AND ?2",
    );
    const dailyCounts = db.query<{version: number; value: string; reports: number}, [number, string]>(
        "SELECT manifest_anonymous AS version, value, reports FROM telemetry_daily_count WHERE server_day = ?1 AND dimension = ?2",
    );
    const heartbeatQuery = (table: "telemetry_heartbeat" | "telemetry_heartbeat_open") =>
        db.query<{segment: number; version: number; form: string; beats: number}, [number, number]>(
            `SELECT segment, manifest_anonymous AS version, form, sum(beats) AS beats FROM ${table} WHERE segment >= ?1 AND segment < ?2 GROUP BY segment, manifest_anonymous, form`,
        );
    const heartbeats = {active: heartbeatQuery("telemetry_heartbeat"), open: heartbeatQuery("telemetry_heartbeat_open")};
    const cohorts = db.query<{day: number; version: number; week: string; encoded: number; reports: number}, [number, number]>(
        `SELECT server_day AS day, manifest_anonymous AS version, install_week AS week, days_since_last AS encoded, reports FROM telemetry_daily_cohort
         WHERE server_day BETWEEN ?1 AND ?2 AND install_week <> '${OLDER_INSTALL_WEEK}'`,
    );
    const usageCounts = db.query<{version: number; dimension: string; value: string; reports: number}, [number, number, string | null]>(
        `SELECT manifest_usage AS version, dimension, value, sum(reports) AS reports FROM telemetry_usage_count
         WHERE server_day BETWEEN ?1 AND ?2 AND (?3 IS NULL OR app_version = ?3) GROUP BY manifest_usage, dimension, value`,
    );
    const usageErrors = db.query<{version: number; owner: string; code: string; bucket: string; reports: number}, [number, number, string | null]>(
        `SELECT manifest_usage AS version, owner, code, count_bucket AS bucket, sum(reports) AS reports FROM telemetry_usage_error
         WHERE server_day BETWEEN ?1 AND ?2 AND (?3 IS NULL OR app_version = ?3) GROUP BY manifest_usage, owner, code, count_bucket`,
    );

    /** 一个心跳段范围里某一种心跳按段、版本与形态的次数。 */
    const beatsIn = (kind: "open" | "active", from: number, to: number) => {
        const bySegment = new Map<number, Map<number, Map<string, number>>>();
        for (const row of heartbeats[kind].all(from, to)) add(getOrCreate(getOrCreate(bySegment, row.segment, () => new Map()), row.version, () => new Map()), row.form, row.beats);
        return bySegment;
    };

    /** 一个版本在一个心跳段里的两种心跳：`forms` 补齐那一版的全部取值，`beats` 是它们的和。 */
    const onlineOf = (version: number, open: Map<string, number> | undefined, active: Map<string, number> | undefined) => {
        const one = (forms: Map<string, number> | undefined) => ({beats: [...(forms?.values() ?? [])].reduce((sum, beats) => sum + beats, 0), forms: filled(heartbeatForms(version), forms)});
        return {open: one(open), active: one(active)};
    };

    const overview = db.transaction((day: number, onlineSegment: number | null): OverviewResponse => {
        const byVersion = countsByVersion(activity.all(day - LONGEST_WINDOW + 1, day));
        const totals = new Map(dailyCounts.all(day, "total").map((row) => [row.version, row.reports]));
        const enabled = new Map(dailyCounts.all(day, "usage_enabled").flatMap((row) => (row.value === "true" ? [[row.version, row.reports] as const] : [])));
        const open = onlineSegment === null ? undefined : beatsIn("open", onlineSegment, onlineSegment + 1).get(onlineSegment);
        const active = onlineSegment === null ? undefined : beatsIn("active", onlineSegment, onlineSegment + 1).get(onlineSegment);
        return {
            unit: "reports",
            denominator: "daily_reports",
            day: formatServerDay(day),
            previousDay: formatServerDay(day - 1),
            onlineSegment: onlineSegment === null ? null : {unit: "heartbeats", start: instant(onlineSegment), end: instant(onlineSegment + 1)},
            segments: versionsOf(byVersion.keys(), totals.keys(), enabled.keys(), open?.keys() ?? [], active?.keys() ?? []).map((version) => {
                const counts = byVersion.get(version) ?? EMPTY_COUNTS;
                const [daily, weekly, monthly] = activeCounts(counts, day, ACTIVE_WINDOWS);
                const [previous] = activeCounts(counts, day - 1, [1]);
                return {
                    anonymousManifest: version,
                    reports: totals.get(version) ?? 0,
                    usageEnabled: enabled.get(version) ?? 0,
                    windows: [
                        {days: 1, active: daily!.active, fresh: daily!.fresh},
                        {days: 7, active: weekly!.active, fresh: weekly!.fresh},
                        {days: 28, active: monthly!.active, fresh: monthly!.fresh},
                    ],
                    previous: {active: previous!.active, fresh: previous!.fresh},
                    online: onlineSegment === null ? null : onlineOf(version, open?.get(version), active?.get(version)),
                };
            }),
        };
    });

    const activeSeries = db.transaction((to: number, days: number): ActiveSeriesResponse => {
        const from = to - days + 1;
        const rows = activity.all(from - LONGEST_WINDOW + 1, to);
        const byVersion = countsByVersion(rows);
        const listed = [...new Set(rows.filter((row) => row.day >= from).map((row) => row.day))].sort((a, b) => a - b);
        return {
            unit: "reports",
            from: formatServerDay(from),
            to: formatServerDay(to),
            segments: versionsOf(byVersion.keys()).map((version) => {
                const counts = byVersion.get(version)!;
                return {
                    anonymousManifest: version,
                    days: listed.map((day) => {
                        const [daily, weekly, monthly] = activeCounts(counts, day, ACTIVE_WINDOWS);
                        return {day: formatServerDay(day), daily: daily!.active, weekly: weekly!.active, monthly: monthly!.active, fresh: daily!.fresh};
                    }),
                };
            }),
        };
    });

    const retentionSeries = db.transaction((to: number, weeks: number, today: number): RetentionSeriesResponse => {
        const mondays = Array.from({length: weeks}, (_, index) => to - 7 * (weeks - 1 - index));
        const mondayOf = new Map(mondays.map((monday) => [formatIsoWeek(monday), monday]));
        // 版本 → 周一 → 服务端日 → 编码 → 份数。
        const byVersion = new Map<number, Map<number, Map<number, Map<number, number>>>>();
        for (const row of cohorts.all(mondays[0]! - COHORT_READ_DAYS.before, to + COHORT_READ_DAYS.after)) {
            const monday = mondayOf.get(row.week);
            if (monday === undefined) continue;
            const byDay = getOrCreate(getOrCreate(byVersion, row.version, () => new Map()), monday, () => new Map<number, Map<number, number>>());
            const counts = getOrCreate(byDay, row.day, () => new Map<number, number>());
            counts.set(row.encoded, (counts.get(row.encoded) ?? 0) + row.reports);
        }
        const listed = mondays.filter((monday) => [...byVersion.values()].some((byMonday) => byMonday.has(monday)));
        return {
            unit: "reports",
            from: formatIsoWeek(mondays[0]!),
            to: formatIsoWeek(to),
            weeksAfter: [...RETENTION_WEEKS_AFTER],
            segments: versionsOf(byVersion.keys()).map((version) => ({
                anonymousManifest: version,
                cohorts: listed.map((monday) => {
                    const {fresh, retained} = cohortRetention(byVersion.get(version)!.get(monday) ?? EMPTY_COUNTS, monday, today);
                    return {week: formatIsoWeek(monday), start: formatServerDay(monday), fresh, retained};
                }),
            })),
        };
    });

    const onlineSeries = db.transaction((from: number, to: number): OnlineSeriesResponse => {
        const open = beatsIn("open", from, to);
        const active = beatsIn("active", from, to);
        const segments = [...new Set([...open.keys(), ...active.keys()])].sort((a, b) => a - b);
        return {
            unit: "heartbeats",
            from: instant(from),
            to: instant(to),
            segmentMinutes: HEARTBEAT_SEGMENT_MINUTES,
            segments: versionsOf(...[...open.values(), ...active.values()].map((byVersion) => byVersion.keys())).map((version) => ({
                anonymousManifest: version,
                points: segments.map((segment) => ({start: instant(segment), ...onlineOf(version, open.get(segment)?.get(version), active.get(segment)?.get(version))})),
            })),
        };
    });

    const breakdown = db.transaction((dimension: BreakdownDimension, day: number): BreakdownResponse => {
        const totals = new Map(dailyCounts.all(day, "total").map((row) => [row.version, row.reports]));
        const byVersion = new Map<number, Map<string, number>>();
        for (const row of dailyCounts.all(day, DIMENSION_COLUMNS[dimension])) {
            add(getOrCreate(byVersion, row.version, () => new Map()), dimension === "os" ? osFamily(row.value) : row.value, row.reports);
        }
        return {
            unit: "reports",
            day: formatServerDay(day),
            dimension,
            segments: versionsOf(totals.keys(), byVersion.keys()).map((version) => {
                const rows = [...(byVersion.get(version) ?? [])].map(([value, reports]) => ({value, reports})).sort((a, b) => b.reports - a.reports || compareText(a.value, b.value));
                const {kept, merged} = mergeSmallCells(rows, SMALL_CELL_MIN);
                return {
                    anonymousManifest: version,
                    reports: totals.get(version) ?? 0,
                    rows: kept,
                    rest: merged.length === 0 ? null : {reports: merged.reduce((sum, row) => sum + row.reports, 0)},
                };
            }),
        };
    });

    const errors = db.transaction((from: number, to: number, appVersion: string | null): ErrorsResponse => {
        // 版本 → 维度（reports、crashes、upgrade）→ 取值 → 份数。
        const counts = new Map<number, Map<string, Map<string, number>>>();
        for (const row of usageCounts.all(from, to, appVersion)) add(getOrCreate(getOrCreate(counts, row.version, () => new Map()), row.dimension, () => new Map()), row.value, row.reports);
        // 版本 → 拥有者与码 → 分档 → 份数。
        const items = new Map<number, Map<string, {owner: string; code: string; buckets: Map<string, number>}>>();
        for (const row of usageErrors.all(from, to, appVersion)) {
            const item = getOrCreate(getOrCreate(items, row.version, () => new Map()), JSON.stringify([row.owner, row.code]), () => ({owner: row.owner, code: row.code, buckets: new Map<string, number>()}));
            add(item.buckets, row.bucket, row.reports);
        }
        return {
            unit: "reports",
            from: formatServerDay(from),
            to: formatServerDay(to),
            appVersion,
            segments: versionsOf(counts.keys(), items.keys()).map((version) => {
                const manifest = USAGE_MANIFESTS.get(version);
                const fields = manifest?.usage.fields;
                const errorFields = fields?.errors?.kind === "list" ? fields.errors.item.fields : undefined;
                const bucketTable = errorFields?.count?.kind === "value" ? errorFields.count.values : undefined;
                const crashTable = fields?.crashes?.kind === "value" ? fields.crashes.values : undefined;
                const upgradeTable = fields?.upgrade?.kind === "value" ? fields.upgrade.values : undefined;
                const dimensions = counts.get(version);
                const rows = [...(items.get(version)?.values() ?? [])]
                    .map((item) => ({
                        owner: item.owner,
                        code: item.code,
                        reports: [...item.buckets.values()].reduce((sum, reports) => sum + reports, 0),
                        buckets: filled(bucketTable, item.buckets),
                    }))
                    .sort((a, b) => b.reports - a.reports || compareText(a.owner, b.owner) || compareText(a.code, b.code));
                const {kept, merged} = mergeSmallCells(rows, SMALL_CELL_MIN);
                const restBuckets = new Map<string, number>();
                for (const row of merged) for (const [bucket, reports] of Object.entries(row.buckets)) add(restBuckets, bucket, reports);
                const buckets = manifest?.countBuckets.map((bucket) => bucket.name) ?? [...new Set(rows.flatMap((row) => Object.keys(row.buckets)))];
                return {
                    usageManifest: version,
                    buckets,
                    reports: dimensions?.get("reports")?.get("") ?? 0,
                    errors: kept,
                    rest: merged.length === 0 ? null : {reports: merged.reduce((sum, row) => sum + row.reports, 0), buckets: filled(bucketTable, restBuckets)},
                    crashes: filled(crashTable, dimensions?.get("crashes")),
                    upgrade: filled(upgradeTable, dimensions?.get("upgrade")),
                };
            }),
        };
    });

    return {overview, activeSeries, retentionSeries, onlineSeries, breakdown, errors};
}
