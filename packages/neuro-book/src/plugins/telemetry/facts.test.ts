/**
 * 匿名档取值的换算（`shared/facts.ts`，docs/specs/telemetry/protocol.md 的字段表与“匿名档版本 1 的取值表”）：每个函数的边界，以及
 * 换算出的每个取值都被合同包最新清单里那个字段的 schema 接受。
 */

import {describe, expect, it} from "bun:test";
import {Value} from "typebox/value";

import {LATEST_ANONYMOUS_MANIFEST, LATEST_USAGE_MANIFEST} from "@notnotype/nb-site-telemetry-contract";

import {countBucket, isoWeek, localeOf, osVersionOf, regionOf, utcDay} from "./shared/facts";

/** 匿名档最新版的每日上报字段的 schema。 */
function accepts(field: string, value: unknown): boolean {
    const definition = LATEST_ANONYMOUS_MANIFEST.daily[field];
    if (definition === undefined) throw new Error(`no anonymous field ${field}`);
    return Value.Check(definition.schema, value);
}

describe("osVersionOf", () => {
    it("Windows 按内部版本号分 10 与 11，22000 起是 11", () => {
        expect(osVersionOf("win32", "10.0.19045")).toBe("windows-10");
        expect(osVersionOf("win32", "10.0.21999")).toBe("windows-10");
        expect(osVersionOf("win32", "10.0.22000")).toBe("windows-11");
        expect(osVersionOf("win32", "10.0.26100")).toBe("windows-11");
    });

    it("不是 10.0.<内部版本号> 的 Windows 记成其他版本的 Windows", () => {
        expect(osVersionOf("win32", "6.3.9600")).toBe("windows");
        expect(osVersionOf("win32", "10.0")).toBe("windows");
        expect(osVersionOf("win32", "")).toBe("windows");
    });

    it("macOS 按 Darwin 主版本对应，表外的记成其他版本的 macOS", () => {
        const darwin: Array<[string, string]> = [
            ["21.6.0", "macos"],
            ["22.6.0", "macos-13"],
            ["23.0.0", "macos-14"],
            ["24.1.0", "macos-15"],
            ["25.0.0", "macos-26"],
            ["26.0.0", "macos-27"],
            ["27.0.0", "macos"],
        ];
        expect(darwin.map(([release]) => [release, osVersionOf("darwin", release)])).toEqual(darwin);
    });

    it("Linux 不看内核版本，别的系统记成 other", () => {
        expect(osVersionOf("linux", "7.2.11-arch1-1")).toBe("linux");
        expect(osVersionOf("linux", "")).toBe("linux");
        expect(osVersionOf("freebsd", "14.1-RELEASE")).toBe("other");
    });

    it("换算出的每个取值都被清单接受", () => {
        const samples: Array<[string, string]> = [
            ["win32", "10.0.19045"],
            ["win32", "10.0.22631"],
            ["win32", "6.1.7601"],
            ...["21", "22", "23", "24", "25", "26", "27"].map((major): [string, string] => ["darwin", `${major}.0.0`]),
            ["linux", "6.8.0"],
            ["sunos", "5.11"],
        ];
        for (const [platform, release] of samples) expect(accepts("osVersion", osVersionOf(platform, release))).toBe(true);
    });
});

describe("localeOf", () => {
    it("宿主的两种显示语言照发，别的记成 other", () => {
        expect(["zh-CN", "en-US", "en-GB", "ja-JP", ""].map(localeOf)).toEqual(["zh-CN", "en-US", "other", "other", "other"]);
        for (const locale of ["zh-CN", "en-US", "fr-FR"]) expect(accepts("locale", localeOf(locale))).toBe(true);
    });
});

/** `Asia/` 下归不进八个大区的：中亚与俄罗斯的亚洲部分（`shared/facts.ts` 的归类原则）。 */
const ASIA_WITHOUT_REGION = new Set(
    "Almaty Anadyr Aqtau Aqtobe Ashgabat Ashkhabad Atyrau Barnaul Bishkek Chita Dushanbe Irkutsk Kamchatka Khandyga Krasnoyarsk Magadan Novokuznetsk Novosibirsk Omsk Oral Qostanay Qyzylorda Sakhalin Samarkand Srednekolymsk Tashkent Tomsk Ust-Nera Vladivostok Yakutsk Yekaterinburg"
        .split(" ")
        .map((city) => `Asia/${city}`),
);

describe("regionOf", () => {
    it("按洲与城市归到八个大区", () => {
        const zones: Array<[string, string]> = [
            ["Asia/Shanghai", "east-asia"],
            ["Asia/Tokyo", "east-asia"],
            ["Asia/Singapore", "southeast-asia"],
            ["Asia/Jakarta", "southeast-asia"],
            ["Asia/Kolkata", "south-asia"],
            ["Asia/Karachi", "south-asia"],
            ["Asia/Dubai", "middle-east-africa"],
            ["Asia/Jerusalem", "middle-east-africa"],
            ["Africa/Cairo", "middle-east-africa"],
            ["Africa/Lagos", "middle-east-africa"],
            ["Europe/London", "europe"],
            ["Europe/Istanbul", "europe"],
            ["Europe/Moscow", "europe"],
            ["Asia/Nicosia", "europe"],
            ["America/New_York", "north-america"],
            ["America/Indiana/Indianapolis", "north-america"],
            ["America/Toronto", "north-america"],
            ["America/Nuuk", "north-america"],
            ["America/Mexico_City", "latin-america"],
            ["America/Sao_Paulo", "latin-america"],
            ["America/Argentina/Buenos_Aires", "latin-america"],
            ["America/Havana", "latin-america"],
            ["Australia/Sydney", "oceania"],
            ["Pacific/Auckland", "oceania"],
            ["Pacific/Honolulu", "oceania"],
            ["Atlantic/Reykjavik", "europe"],
            ["Atlantic/Bermuda", "north-america"],
            ["Indian/Maldives", "south-asia"],
            ["Indian/Mauritius", "middle-east-africa"],
        ];
        expect(zones.map(([zone]) => [zone, regionOf(zone)])).toEqual(zones);
    });

    it("系统给出旧名字（IANA 的别名）时照样归", () => {
        const zones: Array<[string, string]> = [
            ["Asia/Calcutta", "south-asia"],
            ["Asia/Saigon", "southeast-asia"],
            ["Asia/Chongqing", "east-asia"],
            ["PRC", "east-asia"],
            ["Japan", "east-asia"],
            ["US/Eastern", "north-america"],
            ["US/Hawaii", "oceania"],
            ["Canada/Pacific", "north-america"],
            ["Brazil/East", "latin-america"],
            ["GB", "europe"],
            ["Egypt", "middle-east-africa"],
            ["NZ", "oceania"],
        ];
        expect(zones.map(([zone]) => [zone, regionOf(zone)])).toEqual(zones);
    });

    it("说明不了地区的时区记成 other", () => {
        expect(["UTC", "Etc/UTC", "Etc/GMT+8", "GMT", "EST5EDT", "CET", "Antarctica/McMurdo", "Arctic/Longyearbyen", "Asia/Almaty", "Asia/Novosibirsk", "Indian/Chagos", "", "Mars/Olympus"].map(regionOf)).toEqual(
            Array.from({length: 13}, () => "other"),
        );
    });

    it("运行环境认得的每个时区都换算成清单里的大区；Asia/ 下记成 other 的只有中亚与俄罗斯的亚洲部分", () => {
        const unexpected: string[] = [];
        for (const zone of Intl.supportedValuesOf("timeZone")) {
            const region = regionOf(zone);
            expect(accepts("region", region)).toBe(true);
            if (zone.startsWith("Asia/") && region === "other" && !ASIA_WITHOUT_REGION.has(zone)) unexpected.push(zone);
        }
        expect(unexpected).toEqual([]);
    });
});

describe("isoWeek", () => {
    it("年初年末按星期四所在的年算", () => {
        const days: Array<[string, string]> = [
            // 2026-01-01 是星期四：属于 2026 年第 1 周，前一天 2025-12-31 也是。
            ["2025-12-29", "2026-W01"],
            ["2026-01-01", "2026-W01"],
            ["2026-01-04", "2026-W01"],
            ["2026-01-05", "2026-W02"],
            // 2027-01-01 是星期五：属于 2026 年第 53 周。
            ["2026-12-31", "2026-W53"],
            ["2027-01-03", "2026-W53"],
            ["2027-01-04", "2027-W01"],
            // 2021-01-01 是星期五：属于 2020 年第 53 周。
            ["2021-01-03", "2020-W53"],
            ["2026-11-29", "2026-W48"],
        ];
        expect(days.map(([day]) => [day, isoWeek(day)])).toEqual(days);
        for (const [day] of days) expect(accepts("installWeek", isoWeek(day))).toBe(true);
    });

    it("不是真实存在的日期时抛 RangeError", () => {
        expect(() => isoWeek("2026-02-30")).toThrow(RangeError);
        expect(() => isoWeek("2026-W48")).toThrow(RangeError);
    });
});

describe("utcDay", () => {
    it("按 UTC 跨零点", () => {
        const midnight = Date.UTC(2026, 10, 29);
        expect(utcDay(midnight - 1)).toBe("2026-11-28");
        expect(utcDay(midnight)).toBe("2026-11-29");
        expect(utcDay(midnight + 86_400_000 - 1)).toBe("2026-11-29");
    });
});

describe("countBucket", () => {
    const buckets = LATEST_USAGE_MANIFEST.countBuckets;

    it("每一档的两端都落在这一档", () => {
        const edges: Array<[number, string]> = [
            [0, "0"],
            [1, "1"],
            [2, "2-4"],
            [4, "2-4"],
            [5, "5-9"],
            [9, "5-9"],
            [10, "10-49"],
            [49, "10-49"],
            [50, "50+"],
            [Number.MAX_SAFE_INTEGER, "50+"],
        ];
        expect(edges.map(([n]) => [n, countBucket(n, buckets)])).toEqual(edges);
    });

    it("分档的名字就是使用档里次数字段的取值", () => {
        const usage = LATEST_USAGE_MANIFEST.usage.fields.crashes;
        if (usage?.kind !== "value") throw new Error("crashes is not a value field");
        for (const n of [0, 1, 3, 7, 20, 500]) expect(Value.Check(usage.schema, countBucket(n, buckets))).toBe(true);
    });

    it("不是非负整数的次数抛 RangeError，不归进任何一档", () => {
        for (const n of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => countBucket(n, buckets)).toThrow(RangeError);
    });
});
