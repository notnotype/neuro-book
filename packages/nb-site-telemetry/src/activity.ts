/**
 * 看板的纯计算（docs/specs/site/telemetry-dashboard.md 输出 2、3、5）：活跃与新增、安装周留存、小格子合并、系统按前缀合计。
 * 没有库、没有时钟：查询（`dashboard-queries.ts`）把聚合表读成按服务端日的份数交进来，今天由调用方给。
 *
 * 份数按 `days_since_last` 的整数编码分：`first` 记 `DAYS_SINCE_LAST_FIRST`（0），1 到 28 记原值，`more` 记
 * `DAYS_SINCE_LAST_MORE`（29）；安装周交叉表里 8 以上合成 `aggregate.ts` 的 `COHORT_DAYS_CAP`（8）。计算只需单独认出 `first`：
 * `more`（29）不小于 28 日窗口里的任何 k，封顶档（8）不小于留存的 7 日窗口里的任何 k，按原值比较就对。编码按清单第 1 版、在存储层统一（写入时由
 * `validate.ts` 换成整数，迁移的 CHECK 守着）。出了改 `daysSinceLast` 取值的清单版本，要连同迁移、`validate.ts`、`aggregate.ts`
 * 与这里一起改。
 */

import {RETENTION_WEEKS_AFTER} from "@notnotype/nb-site-telemetry-contract";

import {DAYS_SINCE_LAST_FIRST} from "./validate";

/** 一天的份数：键是 `days_since_last` 的编码，值是份数。 */
export type DayCounts = ReadonlyMap<number, number>;

/** 按服务端日的份数；没有上报的日子不在里面。 */
export type CountsByDay = ReadonlyMap<number, DayCounts>;

export interface ActiveCount {
    readonly days: number;
    readonly active: number;
    readonly fresh: number;
}

/**
 * 截至 `day`（含）的 `days` 日活跃与新增（Spec 输出 2）。窗口里第 k 天（从 1 起）的一份计入，当且仅当它是 `first`，或
 * 它的 `daysSinceLast` 不小于 k（前一份在窗口之外）；`more` 不小于任何 k ≤ 28。新增是窗口里 `first` 的份数。
 * 交叉表的封顶档（8）不小于任何 k ≤ 7，所以 7 日窗口也可以用交叉表的份数算（留存就是这样算的）。
 */
function activeIn(countsByDay: CountsByDay, day: number, days: number): ActiveCount {
    let active = 0;
    let fresh = 0;
    for (let k = 1; k <= days; k += 1) {
        const counts = countsByDay.get(day - days + k);
        if (counts === undefined) continue;
        for (const [encoded, reports] of counts) {
            if (encoded === DAYS_SINCE_LAST_FIRST) {
                active += reports;
                fresh += reports;
            } else if (encoded >= k) {
                active += reports;
            }
        }
    }
    return {days, active, fresh};
}

/** 截至 `day` 的几个窗口（`ACTIVE_WINDOWS` 或 1、7、28 的任意几个）的活跃与新增，按 `windows` 的顺序。 */
export function activeCounts(countsByDay: CountsByDay, day: number, windows: readonly number[]): ActiveCount[] {
    return windows.map((days) => activeIn(countsByDay, day, days));
}

export interface CohortRetention {
    readonly fresh: number;
    /** 与 `RETENTION_WEEKS_AFTER` 一一对应；那一周还没过完（周日不早于 `today`）为 null。 */
    readonly retained: (number | null)[];
}

/**
 * 一个安装周要读的服务端日，相对它的周一：`[monday - BEFORE, monday + AFTER]`。新增从周一往前 7 天数起（安装周按发送方本机的周，
 * 服务端日按 UTC，周的边界上会差一天），读到最后一个留存周的周日。查询按它定读的范围。
 */
export const COHORT_READ_DAYS = {before: 7, after: 7 * RETENTION_WEEKS_AFTER[RETENTION_WEEKS_AFTER.length - 1]! + 6} as const;

/**
 * 安装周 `monday` 那一周的新增与之后第 1、2、4、8 周的留存（Spec 输出 3）。`countsByDay` 只含这一个安装周的份数（交叉表里
 * `install_week` 为这一周的行，编码封顶 8）。
 *
 * 新增是 `first` 的份数，只数 `[monday - 7, 第 8 周的周日]`：与请求的范围无关，同一个安装周在哪个请求里都是同一个数。
 * 第 n 周的留存是那一周周日的 7 日活跃；周内第 k 天一份 `daysSinceLast` 小于 k 的上报不计入（它的前一份在这一周之前），
 * 这是 Spec 输出 2 的条件本身。
 */
export function cohortRetention(countsByDay: CountsByDay, monday: number, today: number): CohortRetention {
    let fresh = 0;
    for (let day = monday - COHORT_READ_DAYS.before; day <= monday + COHORT_READ_DAYS.after; day += 1) fresh += countsByDay.get(day)?.get(DAYS_SINCE_LAST_FIRST) ?? 0;
    const retained = RETENTION_WEEKS_AFTER.map((weeksAfter) => {
        const sunday = monday + 7 * weeksAfter + 6;
        return sunday >= today ? null : activeIn(countsByDay, sunday, 7).active;
    });
    return {fresh, retained};
}

/**
 * 小格子（Spec 输出 5）：份数小于 `min` 的行进 `merged`，其余进 `kept`，各自保持原来的顺序。合计怎样算由调用方定：
 * `breakdown` 的合计是这一段份数的一部分，`errors` 的合计是几行份数之和（`ErrorsResponse` 的说明）。
 */
export function mergeSmallCells<Row extends {readonly reports: number}>(rows: readonly Row[], min: number): {kept: Row[]; merged: Row[]} {
    const kept: Row[] = [];
    const merged: Row[] = [];
    for (const row of rows) (row.reports < min ? merged : kept).push(row);
    return {kept, merged};
}

/** 单列的系统（`os` 维度）；其余前缀一律归 `other`，以后出现的新前缀不单列。 */
const OS_FAMILIES: ReadonlySet<string> = new Set(["windows", "macos", "linux"]);

/** `os_version` 的取值归哪个系统：第一个 `-` 之前的前缀（没有 `-` 时是整个取值）。 */
export function osFamily(osVersion: string): string {
    const dash = osVersion.indexOf("-");
    const prefix = dash === -1 ? osVersion : osVersion.slice(0, dash);
    return OS_FAMILIES.has(prefix) ? prefix : "other";
}
