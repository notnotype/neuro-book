/**
 * 假接口的数据与合同对过（t10 计划 3.10“假接口的数据”）：`e2e/fixtures/` 的每一份过一遍合同 schema 的 `Value.Check`。
 * 类型（`satisfies`）只管形状，用户名、时间这类 pattern 要在这里查；不合格的假数据会让浏览器场景测的是合同里不存在的回答。
 */

import {describe, expect, it} from "bun:test";

import {Value} from "typebox/value";

import * as dashboardFixtures from "../e2e/fixtures/dashboard";
import * as identityFixtures from "../e2e/fixtures/identity";

const {IDENTITY_FIXTURES, ...exported} = identityFixtures;
const {DASHBOARD_FIXTURES, ...dashboardExported} = dashboardFixtures;

describe("假接口的数据", () => {
    it("账号模块的每一份都在检查清单里", () => {
        expect(IDENTITY_FIXTURES.map((fixture) => fixture.name).sort()).toEqual(Object.keys(exported).sort());
    });

    it("账号模块的每一份都符合合同的 schema", () => {
        const failing = IDENTITY_FIXTURES.filter((fixture) => !Value.Check(fixture.schema, fixture.value)).map((fixture) => fixture.name);
        expect(failing).toEqual([]);
    });

    it("反例：形状对、pattern 不对的数据被拦下", () => {
        const fixture = IDENTITY_FIXTURES.find((candidate) => candidate.name === "userMe")!;
        expect(Value.Check(fixture.schema, {...(fixture.value as object), createdAt: "2026-11-01"})).toBe(false);
    });

    // 统计看板的几份（t11）：一个单位是“一个 schema 加一份取值”，同一个 schema 可以有几份。名单只对以响应为名的导出对账：
    // `dashboard` 开头的导出是响应或按范围、按块分的字典，别的（`LAST_DAY`、`activeDays` 等辅助值）不入名单。
    it("统计看板的每一份都在检查清单里", () => {
        const listed = [...new Set(DASHBOARD_FIXTURES.map((fixture) => fixture.name.split(/[.[]/u)[0]!))].sort();
        expect(listed).toEqual(Object.keys(dashboardExported).filter((name) => name.startsWith("dashboard")).sort());
    });

    it("统计看板的每一份都符合合同的 schema", () => {
        const failing = DASHBOARD_FIXTURES.filter((fixture) => !Value.Check(fixture.schema, fixture.value)).map((fixture) => fixture.name);
        expect(failing).toEqual([]);
    });

    it("统计看板的六个响应 schema 各有一份检查：多一个键、unit 不对、日期写法不对的数据被拦下", () => {
        const schemas = [...new Set(DASHBOARD_FIXTURES.map((fixture) => fixture.schema))];
        expect(schemas).toHaveLength(6);
        for (const schema of schemas) {
            const fixture = DASHBOARD_FIXTURES.find((candidate) => candidate.schema === schema)!;
            const value = fixture.value as Record<string, unknown>;
            expect(Value.Check(schema, {...value, extra: 1}), `${fixture.name} 多一个键`).toBe(false);
            expect(Value.Check(schema, {...value, unit: "views"}), `${fixture.name} unit 不对`).toBe(false);
        }
        const overview = DASHBOARD_FIXTURES.find((candidate) => candidate.name === "dashboardOverview")!;
        expect(Value.Check(overview.schema, {...(overview.value as object), day: "11-26"})).toBe(false);
    });

    it("统计看板的数据特征：rest 非空、retained 含 null、overview 带 previous 与在线段、在线每 15 分钟一段", () => {
        const {dashboardOverview, dashboardOnline, dashboardRetention, dashboardVersions, dashboardSystems, dashboardProblems} = dashboardFixtures;
        expect(dashboardOverview.segments[0]!.previous).toBeDefined();
        expect(dashboardOverview.segments[0]!.online).not.toBeNull();
        expect(dashboardOverview.onlineSegment).not.toBeNull();
        expect(dashboardRetention.segments[0]!.cohorts.some((cohort) => cohort.retained.includes(null))).toBe(true);
        for (const breakdown of [dashboardVersions, dashboardSystems]) expect(breakdown.segments[0]!.rest).not.toBeNull();
        expect(dashboardProblems.segments[0]!.rest).not.toBeNull();
        expect(dashboardOnline.segmentMinutes).toBe(15);
        // 96 段里有两段没有心跳；日期里有两天没有上报、一天新增为 0。
        expect(dashboardOnline.segments[0]!.points).toHaveLength(94);
        const days = dashboardFixtures.activeDays(dashboardFixtures.dashboardActive[28]);
        expect(days).toHaveLength(26);
        expect(days.filter((day) => day.fresh === 0).map((day) => day.date)).toEqual([dashboardFixtures.NO_FRESH_DAY]);
    });
});
