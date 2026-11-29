/**
 * 匿名档里由运行时信息换算出的取值（docs/specs/telemetry/protocol.md 的字段表与“匿名档版本 1 的取值表”）：系统大版本、大区、界面语言、
 * ISO 周、UTC 日与次数分档。纯函数，不读 `node:*`、不读时钟：调用方（服务端的发送器）取 `process.platform`、`os.release()`、
 * `Intl` 的时区与此刻的时刻，交给这里换算，测试因此能逐值核对。
 *
 * 这里写出的取值是合同包最新清单里的字面量；不从合同包的主入口取清单：`shared/` 也会被前端引到，前端只许从合同包的 `./constants`
 * 子路径取东西（`src/architecture.test.ts` 的 `PACKAGE_SIDES`）。取值与清单的 schema 逐值相符由 `facts.test.ts` 核对；清单加了取值时
 * 这里跟着加。
 */

import type {CountBucket} from "@notnotype/nb-site-telemetry-contract/constants";

import {dayNumber} from "nbook/plugins/stats/shared/contracts";

export type OsVersion = "windows-10" | "windows-11" | "windows" | "macos-13" | "macos-14" | "macos-15" | "macos-26" | "macos-27" | "macos" | "linux" | "other";
export type Region = "east-asia" | "southeast-asia" | "south-asia" | "europe" | "north-america" | "latin-america" | "middle-east-africa" | "oceania" | "other";
export type ReportLocale = "zh-CN" | "en-US" | "other";

/** Windows 11 的内部版本号从 22000 起；`os.release()` 在 10 与 11 上都写 `10.0.<内部版本号>`。 */
const WINDOWS_11_BUILD = 22000;

/**
 * Darwin 内核主版本对应的 macOS 大版本。macOS 26 起版本号改按年份，Darwin 25 对应 macOS 26，之后仍是加一。表外的（更旧的、
 * 还没出的）发 `macos`。
 */
const MACOS_BY_DARWIN: Readonly<Record<number, OsVersion>> = {22: "macos-13", 23: "macos-14", 24: "macos-15", 25: "macos-26", 26: "macos-27"};

/** 系统与大版本（协议的 `osVersion`）。`platform` 是 `process.platform` 的写法，`release` 是 `os.release()`；Linux 不收内核版本。 */
export function osVersionOf(platform: string, release: string): OsVersion {
    const [major, minor, build] = release.split(".").map((part) => Number.parseInt(part, 10));
    switch (platform) {
        case "win32":
            if (major !== 10 || minor !== 0 || build === undefined || !Number.isInteger(build)) return "windows";
            return build >= WINDOWS_11_BUILD ? "windows-11" : "windows-10";
        case "darwin":
            return (major === undefined ? undefined : MACOS_BY_DARWIN[major]) ?? "macos";
        case "linux":
            return "linux";
        default:
            return "other";
    }
}

/** 界面语言（协议的 `locale`）：显示语言是宿主支持的语言之一（`nbook/shared/host-locales`），清单里没有的发 `other`。 */
export function localeOf(displayLocale: string): ReportLocale {
    return displayLocale === "zh-CN" || displayLocale === "en-US" ? displayLocale : "other";
}

/**
 * 时区到大区（协议的 `region`）。归类原则：
 * - 按 IANA 名字的第一段（洲或大洋）归，`Europe/` 一律欧洲（含 `Europe/Istanbul`、`Europe/Moscow`），`Africa/` 一律并进中东与非洲，
 *   `Australia/` 与 `Pacific/` 一律大洋洲（含夏威夷）；
 * - `Asia/` 按城市分东亚、东南亚、南亚、中东（西亚，含外高加索）；中亚与俄罗斯的亚洲部分在八个大区里没有对应的，发 `other`，不硬塞进
 *   相邻的大区；`Asia/Istanbul`、`Asia/Nicosia` 是 `Europe/` 下同一时区的别名，跟着归欧洲；
 * - `America/` 按城市分：美国、加拿大、格陵兰与圣皮埃尔和密克隆归北美，其余（墨西哥、中美、加勒比、南美）归拉美；
 * - `Atlantic/`、`Indian/` 的岛屿逐个列；没列的、`Antarctica/`、`Arctic/`、`Etc/`、`UTC`、`GMT` 与按时差命名的（`EST5EDT`、`CET`）
 *   发 `other`：后几种说明不了地区。
 * 旧名字（`Asia/Calcutta`、`US/Eastern`、`PRC` 这类 IANA 的别名）也照归，系统给出的时区可能是别名。
 */
export function regionOf(timeZone: string): Region {
    const exact = REGION_BY_ZONE[timeZone];
    if (exact !== undefined) return exact;
    const slash = timeZone.indexOf("/");
    if (slash < 0) return "other";
    const area = timeZone.slice(0, slash);
    const rest = timeZone.slice(slash + 1);
    switch (area) {
        case "Europe":
            return "europe";
        case "Africa":
            return "middle-east-africa";
        case "Australia":
        case "Pacific":
            return "oceania";
        case "Asia":
            return ASIA[rest] ?? "other";
        case "America": {
            // `America/Indiana/Indianapolis`、`America/Argentina/Salta` 这类按第二段判。
            const place = rest.split("/")[0] ?? rest;
            return NORTH_AMERICA.has(place) ? "north-america" : "latin-america";
        }
        case "US":
        case "Canada":
            return "north-america";
        case "Mexico":
        case "Brazil":
        case "Chile":
            return "latin-america";
        default:
            return "other";
    }
}

function cities(region: Region, names: string): Record<string, Region> {
    return Object.fromEntries(names.split(" ").map((name) => [name, region]));
}

/** `Asia/` 下的城市；没列的（中亚、俄罗斯的亚洲部分）发 `other`。 */
const ASIA: Readonly<Record<string, Region>> = {
    ...cities("east-asia", "Shanghai Chongqing Chungking Harbin Urumqi Kashgar Hong_Kong Macau Macao Taipei Tokyo Seoul Pyongyang Ulaanbaatar Ulan_Bator Hovd Choibalsan"),
    ...cities("southeast-asia", "Bangkok Ho_Chi_Minh Saigon Phnom_Penh Vientiane Yangon Rangoon Kuala_Lumpur Kuching Singapore Jakarta Pontianak Makassar Ujung_Pandang Jayapura Manila Brunei Dili"),
    ...cities("south-asia", "Kolkata Calcutta Dhaka Dacca Karachi Kathmandu Katmandu Colombo Thimphu Thimbu Kabul"),
    ...cities("middle-east-africa", "Dubai Muscat Riyadh Aden Kuwait Qatar Bahrain Baghdad Tehran Amman Beirut Damascus Jerusalem Tel_Aviv Gaza Hebron Tbilisi Yerevan Baku"),
    ...cities("europe", "Istanbul Nicosia Famagusta"),
};

/** `America/` 下归北美的：美国、加拿大、格陵兰、圣皮埃尔和密克隆。美国的几个州名是 `America/Indiana/…` 这类的第二段。 */
const NORTH_AMERICA: ReadonlySet<string> = new Set([
    // 美国
    ..."New_York Detroit Chicago Denver Phoenix Los_Angeles Anchorage Juneau Sitka Metlakatla Yakutat Nome Adak Atka Boise Menominee Indiana Kentucky North_Dakota Indianapolis Fort_Wayne Louisville Knox_IN Shiprock".split(" "),
    // 加拿大
    ..."St_Johns Halifax Glace_Bay Moncton Goose_Bay Blanc-Sablon Toronto Montreal Nipigon Thunder_Bay Iqaluit Pangnirtung Atikokan Coral_Harbour Winnipeg Rainy_River Resolute Rankin_Inlet Regina Swift_Current Edmonton Cambridge_Bay Yellowknife Inuvik Creston Dawson_Creek Fort_Nelson Whitehorse Dawson Vancouver".split(" "),
    // 格陵兰、圣皮埃尔和密克隆
    ..."Nuuk Godthab Danmarkshavn Scoresbysund Thule Miquelon".split(" "),
]);

/** 第一段之外要单独归的：大洋里的岛屿、没有洲名的旧名字。 */
const REGION_BY_ZONE: Readonly<Record<string, Region>> = {
    ...cities("europe", "Atlantic/Reykjavik Atlantic/Faroe Atlantic/Faeroe Atlantic/Canary Atlantic/Madeira Atlantic/Azores Atlantic/Jan_Mayen Eire GB GB-Eire Iceland Poland Portugal Turkey"),
    ...cities("north-america", "Atlantic/Bermuda Navajo"),
    ...cities("latin-america", "Atlantic/Stanley Atlantic/South_Georgia Cuba Jamaica"),
    ...cities("middle-east-africa", "Atlantic/Cape_Verde Atlantic/St_Helena Indian/Mauritius Indian/Reunion Indian/Mayotte Indian/Comoro Indian/Antananarivo Indian/Mahe Egypt Libya Israel Iran"),
    ...cities("south-asia", "Indian/Maldives"),
    // `US/Hawaii`、`US/Samoa` 是 `Pacific/Honolulu`、`Pacific/Pago_Pago` 的旧名字，跟着归大洋洲，不随 `US/` 归北美。
    ...cities("oceania", "Indian/Christmas Indian/Cocos NZ NZ-CHAT Kwajalein US/Hawaii US/Samoa"),
    ...cities("east-asia", "PRC ROC ROK Japan Hongkong"),
    ...cities("southeast-asia", "Singapore"),
};

/** ISO 8601 的周，写成 `2026-W48`（协议的 `installWeek`）。`day` 是 `YYYY-MM-DD` 的日历日；不是真实存在的日期时抛 `RangeError`。 */
export function isoWeek(day: string): string {
    const number = dayNumber(day);
    if (number === null) throw new RangeError(`not a calendar day: ${day}`);
    const DAY_MS = 86_400_000;
    // 1970-01-01 是星期四；按 UTC 算日历，与本机时区无关。周一记 0。
    const weekday = (new Date(number * DAY_MS).getUTCDay() + 6) % 7;
    // ISO 周归属于这一周的星期四所在的年。
    const thursday = new Date((number - weekday + 3) * DAY_MS);
    const year = thursday.getUTCFullYear();
    const week = Math.floor((thursday.getTime() - Date.UTC(year, 0, 1)) / (7 * DAY_MS)) + 1;
    return `${String(year).padStart(4, "0")}-W${String(week).padStart(2, "0")}`;
}

/** 毫秒时刻的 UTC 日 `YYYY-MM-DD`：发送方据此判断“新的服务端日”、算 `daysSinceLast`（协议的“服务端日”按 UTC）。 */
export function utcDay(ms: number): string {
    return new Date(ms).toISOString().slice(0, 10);
}

/**
 * 次数落在哪一档（协议的“次数分档”），`buckets` 取所用使用档清单的 `countBuckets`（从小到大、首尾相接、从 0 起）。次数不是非负整数时
 * 抛 `RangeError`：本机统计只存正整数的计数，出现别的值说明调用方读错了数，不该悄悄归进某一档。
 */
export function countBucket(n: number, buckets: readonly CountBucket[]): string {
    if (!Number.isSafeInteger(n) || n < 0) throw new RangeError(`not a count: ${String(n)}`);
    const bucket = buckets.find((item) => n >= item.min && (item.max === null || n <= item.max));
    if (bucket === undefined) throw new RangeError(`no bucket for ${String(n)}`);
    return bucket.name;
}
