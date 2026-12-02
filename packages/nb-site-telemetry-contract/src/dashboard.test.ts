/**
 * 看板接口的响应 schema（docs/specs/site/telemetry-dashboard.md 输出 1 到 8）：每个收一份合格的样例，拒多带一个键的；
 * 错误体同 `site.accounts` 输出 22，只有 `validation_failed` 带 `fields`。
 */

import {describe, expect, it} from "bun:test";
import type {TSchema} from "typebox";
import {Value} from "typebox/value";

import {
    ActiveSeriesResponse,
    BreakdownQuery,
    BreakdownResponse,
    DashboardErrorBody,
    ErrorsQuery,
    ErrorsResponse,
    OnlineSeriesResponse,
    OverviewResponse,
    RetentionSeriesResponse,
} from "./index";

const SAMPLES: readonly (readonly [name: string, schema: TSchema, sample: Record<string, unknown>])[] = [
    [
        "overview",
        OverviewResponse,
        {
            unit: "reports",
            denominator: "daily_reports",
            day: "2026-12-01",
            previousDay: "2026-11-30",
            onlineSegment: {unit: "heartbeats", start: "2026-12-01T10:00:00.000Z", end: "2026-12-01T10:15:00.000Z"},
            segments: [
                {
                    anonymousManifest: 1,
                    reports: 12,
                    usageEnabled: 3,
                    windows: [
                        {days: 1, active: 12, fresh: 2},
                        {days: 7, active: 30, fresh: 5},
                        {days: 28, active: 60, fresh: 9},
                    ],
                    previous: {active: 20, fresh: 1},
                    online: {open: {beats: 6, forms: {desktop: 5, cli: 1}}, active: {beats: 4, forms: {desktop: 3, cli: 1}}},
                },
            ],
        },
    ],
    [
        "series/active",
        ActiveSeriesResponse,
        {unit: "reports", from: "2026-11-04", to: "2026-12-01", segments: [{anonymousManifest: 1, days: [{day: "2026-11-30", daily: 3, weekly: 5, monthly: 8, fresh: 0}]}]},
    ],
    [
        "series/retention",
        RetentionSeriesResponse,
        {
            unit: "reports",
            from: "2026-W45",
            to: "2026-W48",
            weeksAfter: [1, 2, 4, 8],
            segments: [{anonymousManifest: 1, cohorts: [{week: "2026-W48", start: "2026-11-23", fresh: 2, retained: [1, null, null, null]}]}],
        },
    ],
    [
        "series/online",
        OnlineSeriesResponse,
        {
            unit: "heartbeats",
            from: "2026-11-30T10:00:00.000Z",
            to: "2026-12-01T10:00:00.000Z",
            segmentMinutes: 15,
            segments: [{anonymousManifest: 1, points: [{start: "2026-12-01T09:45:00.000Z", open: {beats: 5, forms: {desktop: 5, cli: 0}}, active: {beats: 3, forms: {desktop: 3, cli: 0}}}]}],
        },
    ],
    [
        "breakdown",
        BreakdownResponse,
        {unit: "reports", day: "2026-12-01", dimension: "os", segments: [{anonymousManifest: 1, reports: 7, rows: [{value: "windows", reports: 5}], rest: {reports: 2}}]},
    ],
    [
        "errors",
        ErrorsResponse,
        {
            unit: "reports",
            from: "2026-12-01",
            to: "2026-12-01",
            appVersion: null,
            segments: [
                {
                    usageManifest: 1,
                    buckets: ["0", "1", "2-4", "5-9", "10-49", "50+"],
                    reports: 6,
                    errors: [{owner: "nbook.agent", code: "other", reports: 5, buckets: {"0": 0, "1": 5, "2-4": 0, "5-9": 0, "10-49": 0, "50+": 0}}],
                    rest: {reports: 2, buckets: {"0": 0, "1": 2, "2-4": 0, "5-9": 0, "10-49": 0, "50+": 0}},
                    crashes: {"0": 6, "1": 0, "2-4": 0, "5-9": 0, "10-49": 0, "50+": 0},
                    upgrade: {none: 6, succeeded: 0, failed: 0},
                },
            ],
        },
    ],
];

describe("看板响应的 schema", () => {
    it("每个接口收一份合格的样例", () => {
        for (const [name, schema, sample] of SAMPLES) expect({name, valid: Value.Check(schema, sample)}).toEqual({name, valid: true});
    });

    it("多带一个键的响应不合格（外层与段里都拦）", () => {
        for (const [name, schema, sample] of SAMPLES) {
            expect({name, valid: Value.Check(schema, {...sample, extra: 1})}).toEqual({name, valid: false});
            const [segment] = sample.segments as Record<string, unknown>[];
            expect({name, valid: Value.Check(schema, {...sample, segments: [{...segment, extra: 1}]})}).toEqual({name, valid: false});
        }
    });

    it("留存的值与 weeksAfter 一一对应：少一位不合格", () => {
        const [, schema, sample] = SAMPLES[2]!;
        const segments = [{anonymousManifest: 1, cohorts: [{week: "2026-W48", start: "2026-11-23", fresh: 2, retained: [1, null, null]}]}];
        expect(Value.Check(schema, {...sample, segments})).toBe(false);
    });
});

describe("错误体与查询串", () => {
    it("只有 validation_failed 带 fields", () => {
        expect(Value.Check(DashboardErrorBody, {error: {code: "validation_failed", fields: ["days"]}})).toBe(true);
        expect(Value.Check(DashboardErrorBody, {error: {code: "forbidden"}})).toBe(true);
        expect(Value.Check(DashboardErrorBody, {error: {code: "forbidden", fields: []}})).toBe(false);
        expect(Value.Check(DashboardErrorBody, {error: {code: "internal"}})).toBe(false);
    });

    it("breakdown 的维度必填、只收维度表里的；errors 的 appVersion 收语义化版本与 other", () => {
        expect(Value.Check(BreakdownQuery, {dimension: "os"})).toBe(true);
        expect(Value.Check(BreakdownQuery, {})).toBe(false);
        expect(Value.Check(BreakdownQuery, {dimension: "foo"})).toBe(false);
        expect(Value.Check(ErrorsQuery, {appVersion: "0.17.0", days: "7"})).toBe(true);
        expect(Value.Check(ErrorsQuery, {appVersion: "other"})).toBe(true);
        expect(Value.Check(ErrorsQuery, {appVersion: "v0.17"})).toBe(false);
        expect(Value.Check(ErrorsQuery, {days: "07"})).toBe(false);
    });
});
