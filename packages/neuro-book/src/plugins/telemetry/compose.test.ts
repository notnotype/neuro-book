/**
 * 每日上报的组装与发送前的核对（`shared/compose.ts`，docs/specs/telemetry/client.md 输出 8、9、10）：什么时候带使用档、错误码怎样
 * 归并与截断、匿名档的几个由状态算出的字段。组出的每一份都拿合同包的 `dailyReportSchema` 核对，并检查 `errors` 里拥有者与码成对唯一
 * （schema 表达不了这一条，服务端另查）。
 */

import {describe, expect, it} from "bun:test";
import {Type} from "typebox";
import {Value} from "typebox/value";

import {dailyReportSchema, LATEST_ANONYMOUS_MANIFEST, LATEST_USAGE_MANIFEST} from "@notnotype/nb-site-telemetry-contract";
import type {DependentField, UsageManifest} from "@notnotype/nb-site-telemetry-contract";

import {ERROR_CODES_METRIC} from "nbook/plugins/stats/shared/contracts";
import type {StatsDay} from "nbook/plugins/stats/shared/contracts";

import {composeDaily, recheck} from "./shared/compose";
import type {DailyFacts, DailyManifests, DailyReport, DailyState, RecheckVerdict} from "./shared/compose";
import {CRASHES_METRIC, UPGRADE_METRIC} from "./shared/contracts";

const MANIFESTS: DailyManifests = {anonymous: LATEST_ANONYMOUS_MANIFEST, usage: LATEST_USAGE_MANIFEST};

function facts(localDay: string, overrides: Partial<DailyFacts> = {}): DailyFacts {
    return {
        reportId: "r".repeat(22),
        appVersion: "0.19.0",
        channel: "stable",
        form: "desktop",
        osVersion: "windows-11",
        arch: "x64",
        locale: "zh-CN",
        region: "east-asia",
        noticeSeen: "wizard",
        usageEnabled: true,
        utcDay: localDay,
        localDay,
        ...overrides,
    };
}

function state(overrides: Partial<DailyState> = {}): DailyState {
    return {lastServerDay: null, lastReportedLocalDay: null, usageSince: null, installDay: "2026-11-01", ...overrides};
}

function statsDay(day: string, metrics: StatsDay["metrics"] = {}): StatsDay {
    return {day, metrics};
}

/** 组出的一份合格：过合同包的 schema，`errors` 里拥有者与码成对唯一。 */
function expectValid(report: DailyReport, usage: UsageManifest = LATEST_USAGE_MANIFEST): void {
    const schema = dailyReportSchema(LATEST_ANONYMOUS_MANIFEST, report.usage === undefined ? null : usage);
    expect([...Value.Errors(schema, report)].map((error) => `${error.instancePath} ${error.message}`)).toEqual([]);
    const pairs = (report.usage?.errors ?? []).map((entry) => `${entry.owner} ${entry.code}`);
    expect(new Set(pairs).size).toBe(pairs.length);
}

/** 在使用档最新版的基础上，给 `owner` 名下加上 `codes`：第 1 版每个拥有者名下只有 `other`，测归并与截断要有具体的码。 */
function withCodes(owner: string, codes: readonly string[]): UsageManifest {
    const base = LATEST_USAGE_MANIFEST;
    const errors = base.usage.fields.errors;
    if (errors?.kind !== "list") throw new Error("usage.errors is not a list field");
    const code = errors.item.fields.code;
    if (code?.kind !== "dependent") throw new Error("errors.code is not a dependent field");
    const table = {...code.valuesBy[owner], ...Object.fromEntries(codes.map((name) => [name, {"zh-CN": name, "en-US": name}]))};
    const extended: DependentField = {
        ...code,
        valuesBy: {...code.valuesBy, [owner]: table},
        schemaBy: {...code.schemaBy, [owner]: Type.Union(Object.keys(table).map((name) => Type.Literal(name)))},
    };
    return {...base, usage: {...base.usage, fields: {...base.usage.fields, errors: {...errors, item: {...errors.item, fields: {...errors.item.fields, code: extended}}}}}};
}

describe("什么时候带使用档", () => {
    it("打开使用统计的当天整天不报：第二天的上报不带打开那天的数，usageEnabled 照实为真", () => {
        const {report, usageDay} = composeDaily(facts("2026-11-29"), statsDay("2026-11-28"), state({usageSince: "2026-11-29"}), MANIFESTS);
        expect(report.usage).toBeUndefined();
        expect(report.manifest).toEqual({anonymous: LATEST_ANONYMOUS_MANIFEST.version});
        expect(report.usageEnabled).toBe(true);
        expect(usageDay).toBeNull();
        expectValid(report);

        const next = composeDaily(facts("2026-11-30"), statsDay("2026-11-29"), state({usageSince: "2026-11-29"}), MANIFESTS);
        expect(next.report.usage).toBeUndefined();
        expect(next.usageDay).toBeNull();
    });

    it("打开那天之后的完整本机日照报，交回报的是哪一天", () => {
        const {report, usageDay} = composeDaily(facts("2026-12-01"), statsDay("2026-11-30"), state({usageSince: "2026-11-29"}), MANIFESTS);
        expect(report.usage).toEqual({errors: [], crashes: "0", upgrade: "none"});
        expect(report.manifest).toEqual({anonymous: LATEST_ANONYMOUS_MANIFEST.version, usage: LATEST_USAGE_MANIFEST.version});
        expect(usageDay).toBe("2026-11-30");
        expectValid(report);
    });

    it("同一个本机日不报两次：本机日没变而服务端日变了的那一份不再带它", () => {
        const reported = state({usageSince: "2026-11-20", lastServerDay: "2026-11-29", lastReportedLocalDay: "2026-11-28"});
        const {report, usageDay} = composeDaily(facts("2026-11-29", {utcDay: "2026-11-30"}), statsDay("2026-11-28"), reported, MANIFESTS);
        expect(report.usage).toBeUndefined();
        expect(usageDay).toBeNull();
        expectValid(report);
    });

    it("关掉期间不带，usageEnabled 为假；再打开时从新打开的那天算", () => {
        const off = composeDaily(facts("2026-11-27", {usageEnabled: false}), statsDay("2026-11-26"), state({usageSince: null, lastReportedLocalDay: "2026-11-25"}), MANIFESTS);
        expect(off.report.usage).toBeUndefined();
        expect(off.report.usageEnabled).toBe(false);
        expectValid(off.report);

        const reopened = state({usageSince: "2026-11-28", lastReportedLocalDay: "2026-11-25"});
        expect(composeDaily(facts("2026-11-29"), statsDay("2026-11-28"), reopened, MANIFESTS).report.usage).toBeUndefined();
        expect(composeDaily(facts("2026-11-30"), statsDay("2026-11-29"), reopened, MANIFESTS).usageDay).toBe("2026-11-29");
    });

    it("启动时才发现已开（打开的那天记成当天）：发现的那天整天不报，之后的照报", () => {
        const discovered = state({usageSince: "2026-11-29"});
        expect(composeDaily(facts("2026-11-29"), statsDay("2026-11-28"), discovered, MANIFESTS).report.usage).toBeUndefined();
        expect(composeDaily(facts("2026-11-30"), statsDay("2026-11-29"), discovered, MANIFESTS).report.usage).toBeUndefined();
        expect(composeDaily(facts("2026-12-01"), statsDay("2026-11-30"), discovered, MANIFESTS).usageDay).toBe("2026-11-30");
        // 设置开着而打开的那天还没记下时同样不带。
        expect(composeDaily(facts("2026-11-30"), statsDay("2026-11-29"), state({usageSince: null}), MANIFESTS).report.usage).toBeUndefined();
    });

    it("本机统计不可用（没有数）时不带使用档", () => {
        const {report, usageDay} = composeDaily(facts("2026-12-01"), null, state({usageSince: "2026-11-01"}), MANIFESTS);
        expect(report.usage).toBeUndefined();
        expect(usageDay).toBeNull();
        expectValid(report);
    });

    it("交进来的不是上一个完整本机日的数时抛 RangeError", () => {
        expect(() => composeDaily(facts("2026-12-01"), statsDay("2026-11-29"), state({usageSince: "2026-11-01"}), MANIFESTS)).toThrow(RangeError);
    });
});

describe("错误码的归并与截断", () => {
    const open = state({usageSince: "2026-11-01"});

    it("归到同一对的次数先相加再分档，runtime 记在 runtime.diagnostics 名下，表外的拥有者与码记 other", () => {
        const manifest = withCodes("nbook.files", ["not_found"]);
        const day = statsDay("2026-11-30", {
            [ERROR_CODES_METRIC]: {
                "nbook.files:not_found": 2,
                // 三个不在表里的码 3、3、1 次：归到 {nbook.files, other} 后是 7 次，分档 5-9，不是两个 2-4 加一个 1。
                "nbook.files:a": 3,
                "nbook.files:b": 3,
                // 码里可以有冒号：按第一个冒号拆，拥有者仍是 nbook.files。
                "nbook.files:x:y": 1,
                "runtime:boot_failed": 1,
                // 表外的拥有者、拆不开的、开放标签溢出的：都归 {other, other}，共 1 + 1 + 1 + 2 = 5 次。
                "acme.notes:failed": 1,
                "other:anything": 1,
                "no-colon": 1,
                $overflow: 2,
            },
        });
        const {report} = composeDaily(facts("2026-12-01"), day, open, {anonymous: LATEST_ANONYMOUS_MANIFEST, usage: manifest});
        expect(report.usage?.errors).toEqual([
            {owner: "nbook.files", code: "other", count: "5-9"},
            {owner: "other", code: "other", count: "5-9"},
            {owner: "nbook.files", code: "not_found", count: "2-4"},
            {owner: "runtime.diagnostics", code: "other", count: "1"},
        ]);
        expectValid(report, manifest);
    });

    it("超过 50 对时留次数最多的 49 对，其余连同已有的 {other, other} 并成一项", () => {
        const codes = Array.from({length: 60}, (_, index) => `c${String(index).padStart(2, "0")}`);
        const manifest = withCodes("nbook.files", codes);
        // c00 次数最多（60 次），依次少一次，c59 为 1 次；另有 4 次溢出。
        const labels = Object.fromEntries(codes.map((code, index) => [`nbook.files:${code}`, 60 - index]));
        const day = statsDay("2026-11-30", {[ERROR_CODES_METRIC]: {...labels, $overflow: 4}});
        const {report} = composeDaily(facts("2026-12-01"), day, open, {anonymous: LATEST_ANONYMOUS_MANIFEST, usage: manifest});
        const errors = report.usage?.errors ?? [];
        expect(errors).toHaveLength(50);
        expect(errors.filter((entry) => entry.owner === "nbook.files").map((entry) => entry.code)).toEqual(codes.slice(0, 49));
        // 并进来的：c49 到 c59 是 11 到 1 次，合 66 次，加 4 次溢出是 70 次。
        expect(errors.find((entry) => entry.owner === "other")).toEqual({owner: "other", code: "other", count: "50+"});
        expectValid(report, manifest);
    });

    it("正好 50 对时不截断", () => {
        const codes = Array.from({length: 50}, (_, index) => `c${String(index).padStart(2, "0")}`);
        const manifest = withCodes("nbook.files", codes);
        const day = statsDay("2026-11-30", {[ERROR_CODES_METRIC]: Object.fromEntries(codes.map((code) => [`nbook.files:${code}`, 1]))});
        const {report} = composeDaily(facts("2026-12-01"), day, open, {anonymous: LATEST_ANONYMOUS_MANIFEST, usage: manifest});
        expect(report.usage?.errors.map((entry) => entry.code)).toEqual(codes);
        expectValid(report, manifest);
    });
});

describe("崩溃与升级", () => {
    const open = state({usageSince: "2026-11-01"});
    const usageOf = (metrics: StatsDay["metrics"]): DailyReport["usage"] => composeDaily(facts("2026-12-01"), statsDay("2026-11-30", metrics), open, MANIFESTS).report.usage;

    it("crashes 是意外退出次数的分档", () => {
        expect(usageOf({[CRASHES_METRIC]: {"": 3}})?.crashes).toBe("2-4");
        expect(usageOf({})?.crashes).toBe("0");
    });

    it("一天里有没装上的升级就记 failed，否则有装上的记 succeeded，都没有记 none", () => {
        expect(usageOf({[UPGRADE_METRIC]: {succeeded: 1, failed: 1}})?.upgrade).toBe("failed");
        expect(usageOf({[UPGRADE_METRIC]: {succeeded: 2}})?.upgrade).toBe("succeeded");
        expect(usageOf({[UPGRADE_METRIC]: {}})?.upgrade).toBe("none");
    });
});

describe("由发送状态算出的匿名档字段", () => {
    it("daysSinceLast：第一份是 first，1 到 28 天发确切天数，再多是 more", () => {
        const days = (utcDay: string, lastServerDay: string | null): DailyReport["daysSinceLast"] =>
            composeDaily(facts("2026-12-30", {utcDay}), null, state({lastServerDay}), MANIFESTS).report.daysSinceLast;
        expect(days("2026-12-30", null)).toBe("first");
        expect(days("2026-12-30", "2026-12-29")).toBe(1);
        expect(days("2026-12-30", "2026-12-02")).toBe(28);
        expect(days("2026-12-30", "2026-12-01")).toBe("more");
    });

    it("服务端日不晚于上一次成功的那天时抛 RangeError，不发 0 天", () => {
        expect(() => composeDaily(facts("2026-12-30"), null, state({lastServerDay: "2026-12-30"}), MANIFESTS)).toThrow(RangeError);
    });

    it("installWeek：安装不满 12 周发 ISO 周，满了或状态根早有痕迹发 older", () => {
        const week = (localDay: string, installDay: DailyState["installDay"]): string => composeDaily(facts(localDay), null, state({installDay}), MANIFESTS).report.installWeek;
        expect(week("2026-11-29", "2026-11-29")).toBe("2026-W48");
        // 2026-09-07 之后第 83 天是 2026-11-29，第 84 天是 2026-11-30。
        expect(week("2026-11-29", "2026-09-07")).toBe("2026-W37");
        expect(week("2026-11-30", "2026-09-07")).toBe("older");
        expect(week("2026-11-29", "older")).toBe("older");
    });

    it("匿名档的事实原样写进上报，字段顺序与协议字段表相同", () => {
        const {report} = composeDaily(facts("2026-11-29"), null, state(), MANIFESTS);
        expect(Object.keys(report)).toEqual(["manifest", "reportId", "appVersion", "channel", "form", "osVersion", "arch", "locale", "region", "daysSinceLast", "installWeek", "usageEnabled", "noticeSeen"]);
        expect(report).toMatchObject({reportId: "r".repeat(22), appVersion: "0.19.0", channel: "stable", form: "desktop", osVersion: "windows-11", arch: "x64", locale: "zh-CN", region: "east-asia", noticeSeen: "wizard"});
        expectValid(report);
    });
});

describe("发送前的核对", () => {
    const stored = composeDaily(facts("2026-12-01"), statsDay("2026-11-30", {[CRASHES_METRIC]: {"": 1}}), state({usageSince: "2026-11-01"}), MANIFESTS);
    const withUsage = stored.report;
    const current = {anonymous: LATEST_ANONYMOUS_MANIFEST.version, usage: LATEST_USAGE_MANIFEST.version};
    const verdict = (overrides: Partial<RecheckVerdict> = {}): RecheckVerdict => ({anonymous: true, usage: true, usageEnabled: true, usageSince: "2026-11-01", manifests: current, ...overrides});

    it("设置与清单都没变时原样发出", () => {
        const result = recheck(stored, verdict());
        expect(result.kind).toBe("send");
        if (result.kind === "send") {
            expect(JSON.stringify(result.report)).toBe(JSON.stringify(withUsage));
            expect(result.usageDay).toBe("2026-11-30");
        }
    });

    it("存下之后关了又开（输出 9）：报的本机日不晚于新的打开日时去掉使用档，晚于时照发", () => {
        for (const reopened of ["2026-11-30", "2026-12-01"]) {
            const result = recheck(stored, verdict({usageSince: reopened}));
            if (result.kind !== "send") throw new Error(`expected send, got ${result.reason}`);
            expect(result.report.usage).toBeUndefined();
            expect(result.report.manifest).toEqual({anonymous: LATEST_ANONYMOUS_MANIFEST.version});
            expect(result.report.usageEnabled).toBe(true);
            expect(result.usageDay).toBeNull();
            expectValid(result.report);
        }
        const earlier = recheck(stored, verdict({usageSince: "2026-11-29"}));
        expect(earlier.kind === "send" && earlier.report.usage !== undefined).toBe(true);
        // 打开的本机日不明，或存下的那一份没记它报的是哪天：对不上，去掉使用档。
        for (const result of [recheck(stored, verdict({usageSince: null})), recheck({...stored, usageDay: null}, verdict())]) {
            expect(result.kind === "send" && result.report.usage === undefined).toBe(true);
        }
    });

    it("基础统计已关则丢弃", () => {
        expect(recheck(stored, verdict({anonymous: false}))).toEqual({kind: "discard", reason: "anonymous-off"});
    });

    it("使用统计已关则去掉使用档，usageEnabled 改成假，其余字段与顺序不动", () => {
        const result = recheck(stored, verdict({usage: false, usageEnabled: false}));
        if (result.kind !== "send") throw new Error(`expected send, got ${result.reason}`);
        expect(result.report.usage).toBeUndefined();
        expect(result.report.manifest).toEqual({anonymous: LATEST_ANONYMOUS_MANIFEST.version});
        expect(result.report.usageEnabled).toBe(false);
        const {usage: _usage, manifest: _manifest, usageEnabled: _enabled, ...unchanged} = withUsage;
        expect(result.report).toMatchObject(unchanged);
        expect(Object.keys(result.report)).toEqual(Object.keys(withUsage).filter((key) => key !== "usage"));
        expectValid(result.report);
    });

    it("使用档停发而设置仍开着时去掉使用档，usageEnabled 照实为真", () => {
        const result = recheck(stored, verdict({usage: false}));
        if (result.kind !== "send") throw new Error(`expected send, got ${result.reason}`);
        expect(result.report.usage).toBeUndefined();
        expect(result.report.usageEnabled).toBe(true);
        expectValid(result.report);
    });

    it("清单版本对不上则丢弃", () => {
        expect(recheck(stored, verdict({manifests: {...current, anonymous: current.anonymous + 1}}))).toEqual({kind: "discard", reason: "manifest-changed"});
        expect(recheck(stored, verdict({manifests: {...current, usage: current.usage + 1}}))).toEqual({kind: "discard", reason: "manifest-changed"});
    });
});
