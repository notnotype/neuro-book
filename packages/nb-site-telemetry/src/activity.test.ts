import {describe, expect, it} from "bun:test";

import {RETENTION_WEEKS_AFTER, SMALL_CELL_MIN} from "@notnotype/nb-site-telemetry-contract";

import {activeCounts, cohortRetention, type CountsByDay, mergeSmallCells, osFamily} from "./activity";
import {COHORT_DAYS_CAP} from "./aggregate";
import {DAYS_SINCE_LAST_FIRST, DAYS_SINCE_LAST_MORE} from "./validate";

/** 一份份地列上报：`[服务端日, daysSinceLast 的编码]`，按日与编码数成份数表。 */
function counts(reports: readonly (readonly [day: number, encoded: number])[]): CountsByDay {
    const byDay = new Map<number, Map<number, number>>();
    for (const [day, encoded] of reports) {
        const day_ = byDay.get(day) ?? new Map<number, number>();
        day_.set(encoded, (day_.get(encoded) ?? 0) + 1);
        byDay.set(day, day_);
    }
    return byDay;
}

const FIRST = DAYS_SINCE_LAST_FIRST;

describe("活跃与新增（Spec 输出 2）", () => {
    it("验收 1：第 1 天 first、第 2 天隔 1 天、第 9 天隔 7 天的三份，在两个 7 日窗口里各算 1", () => {
        const byDay = counts([
            [1, FIRST],
            [2, 1],
            [9, 7],
        ]);
        expect(activeCounts(byDay, 2, [1, 7])).toEqual([
            {days: 1, active: 1, fresh: 0},
            {days: 7, active: 1, fresh: 1},
        ]);
        expect(activeCounts(byDay, 9, [7, 28])).toEqual([
            {days: 7, active: 1, fresh: 0},
            {days: 28, active: 1, fresh: 1},
        ]);
    });

    it("验收 2：同一天两份不同的上报，日活跃算 2", () => {
        expect(activeCounts(counts([[5, 3], [5, FIRST]]), 5, [1])).toEqual([{days: 1, active: 2, fresh: 1}]);
    });

    it("窗口里第 k 天的一份，daysSinceLast 不小于 k 才计入：前一份在窗口之内的不重复计", () => {
        // 7 日窗口截至第 10 天：第 4 天是窗口的第 1 天，第 6 天是第 3 天。
        expect(activeCounts(counts([[6, 2]]), 10, [7])).toEqual([{days: 7, active: 0, fresh: 0}]);
        expect(activeCounts(counts([[6, 3]]), 10, [7])).toEqual([{days: 7, active: 1, fresh: 0}]);
        expect(activeCounts(counts([[4, 1]]), 10, [7])).toEqual([{days: 7, active: 1, fresh: 0}]);
    });

    it("more 在 28 日窗口的最后一天也计入；窗口外的日子不计", () => {
        const byDay = counts([
            [28, DAYS_SINCE_LAST_MORE],
            [0, FIRST],
        ]);
        expect(activeCounts(byDay, 28, [1, 28])).toEqual([
            {days: 1, active: 1, fresh: 0},
            {days: 28, active: 1, fresh: 0},
        ]);
    });
});

describe("安装周留存（Spec 输出 3）", () => {
    const MONDAY = 700;

    it("新增是这一周 first 的份数；之后的周按那一周周日的 7 日活跃算，没有上报为 0、没过完为 null", () => {
        const byDay = counts([
            [MONDAY + 1, FIRST],
            [MONDAY + 3, FIRST],
            // 第 1 周的周日，daysSinceLast 7：周内第 7 天，计入。
            [MONDAY + 13, 7],
        ]);
        // 今天是第 2 周的周日：第 1 周已过完，第 2 周没有。
        expect(cohortRetention(byDay, MONDAY, MONDAY + 20)).toEqual({fresh: 2, retained: [1, null, null, null]});
        // 第 2 周的周日已过：第 2 周过完了、没有上报，为 0。
        expect(cohortRetention(byDay, MONDAY, MONDAY + 21)).toEqual({fresh: 2, retained: [1, 0, null, null]});
        expect(RETENTION_WEEKS_AFTER).toEqual([1, 2, 4, 8]);
    });

    it("周内第 k 天的一份 daysSinceLast 小于 k 时不计入（前一份在这一周之内）", () => {
        // 第 1 周的周三（k = 3）先有一份隔 3 天的、周五（k = 5）再一份隔 2 天的：周五那份的前一份是周三，同一个人只计一次。
        const byDay = counts([
            [MONDAY + 9, 3],
            [MONDAY + 11, 2],
        ]);
        expect(cohortRetention(byDay, MONDAY, MONDAY + 100).retained[0]).toBe(1);
    });

    it("封顶档（8 以上合成 8）在周内哪一天都计入", () => {
        const byDay = counts([[MONDAY + 7 * 8 + 6, COHORT_DAYS_CAP]]);
        expect(cohortRetention(byDay, MONDAY, MONDAY + 100).retained).toEqual([0, 0, 0, 1]);
    });

    it("新增只数从周一往前 7 天到第 8 周的周日，与请求的范围无关", () => {
        const byDay = counts([
            [MONDAY - 7, FIRST],
            [MONDAY - 8, FIRST],
            [MONDAY + 7 * 8 + 6, FIRST],
            [MONDAY + 7 * 8 + 7, FIRST],
        ]);
        expect(cohortRetention(byDay, MONDAY, MONDAY + 100).fresh).toBe(2);
    });
});

describe("小格子与系统（Spec 输出 5）", () => {
    it("份数小于门槛的进合并，等于门槛的留下，各自保持顺序", () => {
        const rows = [
            {value: "a", reports: 9},
            {value: "b", reports: SMALL_CELL_MIN - 1},
            {value: "c", reports: SMALL_CELL_MIN},
            {value: "d", reports: 1},
        ];
        expect(mergeSmallCells(rows, SMALL_CELL_MIN)).toEqual({kept: [rows[0]!, rows[2]!], merged: [rows[1]!, rows[3]!]});
        expect(mergeSmallCells(rows.slice(0, 1), SMALL_CELL_MIN).merged).toEqual([]);
    });

    it("系统按第一个 - 之前的前缀合计，不认识的前缀归 other", () => {
        expect(["windows-11", "windows", "macos-14", "linux", "other", "freebsd-14", "android"].map(osFamily)).toEqual([
            "windows",
            "windows",
            "macos",
            "linux",
            "other",
            "other",
            "other",
        ]);
    });
});
