/**
 * 统计看板六个只读查询接口的黑盒合同（docs/specs/site/telemetry-dashboard.md 的接口表、输出 1 到 8 与失败表；
 * docs/specs/site/telemetry-ingest.md 的“记入后在聚合里看到”与验收 1 的“聚合数不变”；docs/specs/telemetry/protocol.md 验收 1 的
 * “聚合里只算一份”）。起真实的 `nb-site` 进程，经写入口造数、经测试控制入口拨钟与跑 `aggregate`、`purge`，只经看板接口读数。
 * 成功的响应先用合同包的 schema 核对形状。权限用真实的账号模块：管理员由 `create-admin` 建，普通用户经注册建。
 *
 * 起进程与造数的约定：
 * - 每组一个进程，起进程、建账号、登录、造数都在 `beforeAll` 里；用例只发看板请求、断言。登录放在拨钟之前，组内累计拨钟
 *   不超过会话的 30 天（`site.accounts` 输出 7，问身份不延长会话）。
 * - 要按日子算的组先把时钟拨到下一天的开头之后一分钟（`toNextDay`），之后的步骤跑多久都不会跨天；期望值按
 *   `advanceClock` 返回的当前时间算，不假定今天是周几。
 * - 版本号写 `LATEST_*_MANIFEST.version`：样例上报用最新的清单，合同包加了版本时用例不跟着失败。只有一版时恰好一段（输出 6）；
 *   多段与服务端不认识的版本碰不到，不测（t11 计划的已知限制）。
 *
 * 本文件测不到、在别处的：
 * - 账号模块不可用、回答读不懂时回 `unavailable`：要让问身份失败，在统计包的 `dashboard.test.ts`。
 * - 活跃、留存的逐份条件的边角（封顶档、`more`、周内第 k 天小于 k）：在统计包的 `activity.test.ts`。
 * - 统计库读失败的 503：WAL 下读几乎碰不到忙，没有用例（t11 计划的已知限制）。
 */

import {beforeAll, describe, expect, it} from "bun:test";
import type {TSchema} from "typebox";
import {Value} from "typebox/value";

import {IDENTITY_PATHS, type RegistrationCodeItem} from "@notnotype/nb-site-identity-contract";
import {
    ActiveSeriesResponse,
    BreakdownResponse,
    DASHBOARD_PATHS,
    DashboardErrorBody,
    ErrorsResponse,
    LATEST_ANONYMOUS_MANIFEST,
    LATEST_USAGE_MANIFEST,
    OnlineSeriesResponse,
    OverviewResponse,
    RetentionSeriesResponse,
} from "@notnotype/nb-site-telemetry-contract";

import {dashboardRequest, recordReport, signInDashboardAdmin, type DashboardPath} from "./testing/dashboard";
import {holdWriteLock} from "./testing/fault";
import {cookieJar, createAdmin, IDENTITY_SITE_ENV, identityRequest, type CookieJar} from "./testing/identity";
import {useSiteSandbox, type JsonResponse, type SiteProcess} from "./testing/site";
import {dailyReport, errorOwners, heartbeatReport, type Report} from "./testing/telemetry";

const sandbox = useSiteSandbox("nb-site-contract-tests telemetry-dashboard.test.ts");

const SETUP_TIMEOUT_MS = 30_000;
const PASSWORD = "dashboard-PW-q7Lm25";
const MEMBER_PASSWORD = "member-PW-v3Kd81";
const TERMS_VERSION = "2026-11-20";
const ADMIN_SOURCE = "192.0.2.1";

/** 写入口的额度设到碰不到：几组要发几十份上报（`telemetry-ingest.test.ts` 同样做）。 */
const LARGE_LIMIT = {NB_SITE_TELEMETRY_RATE_LIMIT: "100000"};

const DAY_MS = 86_400_000;
const SEGMENT_MS = 900_000;

const ANONYMOUS_VERSION = LATEST_ANONYMOUS_MANIFEST.version;
const USAGE_VERSION = LATEST_USAGE_MANIFEST.version;

interface Site {
    readonly process: SiteProcess;
    readonly dataDir: string;
    readonly jar: CookieJar;
}

async function startSite(): Promise<Site> {
    const dataDir = await sandbox.dataDir();
    await createAdmin(sandbox, dataDir, ["analyst"], PASSWORD);
    const process = await sandbox.start({dataDir, env: {...IDENTITY_SITE_ENV, ...LARGE_LIMIT}});
    return {process, dataDir, jar: await signInDashboardAdmin(process.url, "analyst", PASSWORD, ADMIN_SOURCE)};
}

/** 第 `day` 天（UTC 1970-01-01 起）写成 `YYYY-MM-DD`。 */
function dayText(day: number): string {
    return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** 以第 `monday` 天开始的 ISO 周写成 `YYYY-Www`：按这一周的周四所在的年份算第几周。 */
function isoWeekStarting(monday: number): string {
    const thursday = new Date((monday + 3) * DAY_MS);
    const year = thursday.getUTCFullYear();
    const week = Math.floor((monday + 3 - Date.UTC(year, 0, 1) / DAY_MS) / 7) + 1;
    return `${String(year)}-W${String(week).padStart(2, "0")}`;
}

/** 把时钟拨到下一天的开头之后一分钟，返回那一天（UTC 1970-01-01 起的天数）。 */
async function toNextDay(site: SiteProcess): Promise<number> {
    const now = await site.advanceClock(1);
    const next = Math.floor(now / DAY_MS) + 1;
    await site.advanceClock(next * DAY_MS + 60_000 - now);
    return next;
}

/** 把时钟往后拨整 `days` 天。 */
async function advanceDays(site: SiteProcess, days: number): Promise<void> {
    await site.advanceClock(days * DAY_MS);
}

async function aggregate(site: SiteProcess): Promise<void> {
    const response = await site.runJob("telemetry", "aggregate");
    if (response.status !== 200) throw new Error(`aggregate answered ${String(response.status)}: ${JSON.stringify(response.body)}`);
}

/** 一份每日上报：`daysSinceLast` 与别的字段盖在合格的样例上。 */
function daily(overrides: Report = {}): Report {
    return {...dailyReport(), ...overrides};
}

/** 读一个看板接口：先核对 200 与合同包的 schema，再返回响应体。 */
async function read<T>(site: Site, path: DashboardPath, schema: TSchema, query = ""): Promise<T> {
    const response = await dashboardRequest(site.process.url, site.jar, path, query);
    expect({path, query, status: response.status, valid: Value.Check(schema, response.body)}).toEqual({path, query, status: 200, valid: true});
    return response.body as T;
}

const overview = (site: Site, query = "") => read<OverviewResponse>(site, DASHBOARD_PATHS.overview, OverviewResponse, query);
const activeSeries = (site: Site, query = "") => read<ActiveSeriesResponse>(site, DASHBOARD_PATHS.activeSeries, ActiveSeriesResponse, query);
const retentionSeries = (site: Site, query = "") => read<RetentionSeriesResponse>(site, DASHBOARD_PATHS.retentionSeries, RetentionSeriesResponse, query);
const onlineSeries = (site: Site, query = "") => read<OnlineSeriesResponse>(site, DASHBOARD_PATHS.onlineSeries, OnlineSeriesResponse, query);
const breakdown = (site: Site, query: string) => read<BreakdownResponse>(site, DASHBOARD_PATHS.breakdown, BreakdownResponse, query);
const errors = (site: Site, query = "") => read<ErrorsResponse>(site, DASHBOARD_PATHS.errors, ErrorsResponse, query);


/** 只有一版清单时的那一段；不是恰好一段、或版本不对时让用例失败（输出 6）。 */
function onlySegment<Segment extends {readonly anonymousManifest: number}>(body: {readonly segments: readonly Segment[]}): Segment {
    expect(body.segments.map((segment) => segment.anonymousManifest)).toEqual([ANONYMOUS_VERSION]);
    return body.segments[0]!;
}

/** 六个接口各一个能成功的请求：路径与查询串。 */
const ENDPOINTS: readonly (readonly [path: DashboardPath, query: string])[] = [
    [DASHBOARD_PATHS.overview, ""],
    [DASHBOARD_PATHS.activeSeries, ""],
    [DASHBOARD_PATHS.retentionSeries, ""],
    [DASHBOARD_PATHS.onlineSeries, ""],
    [DASHBOARD_PATHS.breakdown, "?dimension=version"],
    [DASHBOARD_PATHS.errors, ""],
];

/** 失败的回应：先核对错误体的形状（`site.accounts` 输出 22），再给出状态码与响应体。 */
function failure(response: JsonResponse): {readonly status: number; readonly body: unknown} {
    expect(Value.Check(DashboardErrorBody, response.body)).toBe(true);
    return {status: response.status, body: response.body};
}

describe("权限（输出 1）", () => {
    let site: Site;
    let member: CookieJar;
    let beforeConsent: JsonResponse[];

    beforeAll(async () => {
        site = await startSite();
        // D2：`create-admin` 建的管理员还没补交同意。要在下面为造普通用户补交同意之前取下，补交之后再取就空过了。
        beforeConsent = [];
        for (const [path, query] of ENDPOINTS) beforeConsent.push(await dashboardRequest(site.process.url, site.jar, path, query));

        // 普通用户：经注册建出来（合同里能建普通账号的只有注册）；发注册码要账号模块的管理员先补交同意。
        const consent = await identityRequest(site.process.url, IDENTITY_PATHS.meConsent, {method: "POST", from: ADMIN_SOURCE, jar: site.jar, body: {termsVersion: TERMS_VERSION, overseasStorage: true}});
        if (consent.status !== 200) throw new Error(`the admin could not consent: ${String(consent.status)}`);
        const issued = await identityRequest(site.process.url, IDENTITY_PATHS.adminRegistrationCodes, {method: "POST", from: ADMIN_SOURCE, jar: site.jar, body: {maxUses: 1}});
        member = cookieJar();
        const registered = await identityRequest(site.process.url, IDENTITY_PATHS.register, {
            method: "POST",
            from: "192.0.2.2",
            jar: member,
            body: {username: "plain", email: "plain@example.com", password: MEMBER_PASSWORD, registrationCode: (issued.body as RegistrationCodeItem).code, termsVersion: TERMS_VERSION, overseasStorage: true},
        });
        if (registered.status !== 200) throw new Error(`registering the member answered ${String(registered.status)}`);
    }, SETUP_TIMEOUT_MS);

    it("D1 没有登录：六个接口各得 401 unauthenticated；普通用户各得 403 forbidden", async () => {
        for (const [path, query] of ENDPOINTS) {
            expect({path, ...failure(await dashboardRequest(site.process.url, null, path, query))}).toEqual({path, status: 401, body: {error: {code: "unauthenticated"}}});
            expect({path, ...failure(await dashboardRequest(site.process.url, member, path, query))}).toEqual({path, status: 403, body: {error: {code: "forbidden"}}});
        }
    });

    it("D2 还没补交条款同意的管理员：六个接口照常 200（同意门槛不管统计的接口）", () => {
        expect(beforeConsent.map((response) => response.status)).toEqual(ENDPOINTS.map(() => 200));
    });
});

describe("活跃数与没有数据的日子（输出 2、6、7，验收 1）", () => {
    let site: Site;
    let first: number;

    beforeAll(async () => {
        site = await startSite();
        first = await toNextDay(site.process);
        await recordReport(site.process.url, "daily", daily({daysSinceLast: "first"}));
        await advanceDays(site.process, 1);
        await recordReport(site.process.url, "daily", daily({daysSinceLast: 1}));
        await advanceDays(site.process, 7);
        await recordReport(site.process.url, "daily", daily({daysSinceLast: 7}));
        await aggregate(site.process);
    }, SETUP_TIMEOUT_MS);

    it("D3 第 1 天 first、第 2 天隔 1 天、第 9 天隔 7 天：第 2 天与第 9 天的 7 日活跃各 1，第 9 天的 28 日活跃 1", async () => {
        const body = await activeSeries(site, `?to=${dayText(first + 8)}&days=9`);
        expect({from: body.from, to: body.to}).toEqual({from: dayText(first), to: dayText(first + 8)});
        const segment = onlySegment(body);
        expect(segment.days).toEqual([
            {day: dayText(first), daily: 1, weekly: 1, monthly: 1, fresh: 1},
            {day: dayText(first + 1), daily: 1, weekly: 1, monthly: 1, fresh: 0},
            {day: dayText(first + 8), daily: 1, weekly: 1, monthly: 1, fresh: 0},
        ]);
        // 只请求第 9 天：它的 28 日活跃来自第 1 天的 first，在请求的范围之外，服务端要往前多读才算得出 1。
        expect(onlySegment(await activeSeries(site, `?to=${dayText(first + 8)}&days=1`)).days).toEqual([{day: dayText(first + 8), daily: 1, weekly: 1, monthly: 1, fresh: 0}]);
    });

    it("D6 没有上报的日子不列出；今天没有上报而前几天有：段照样在，份数与日活跃 0，7 日与 28 日活跃不为 0，previous 是昨天的数", async () => {
        await advanceDays(site.process, 1);
        const body = await overview(site);
        expect({day: body.day, previousDay: body.previousDay}).toEqual({day: dayText(first + 9), previousDay: dayText(first + 8)});
        const segment = onlySegment(body);
        expect(segment).toMatchObject({reports: 0, usageEnabled: 0, previous: {active: 1, fresh: 0}});
        expect(segment.windows).toEqual([
            {days: 1, active: 0, fresh: 0},
            {days: 7, active: 1, fresh: 0},
            {days: 28, active: 1, fresh: 1},
        ]);
    });
});

describe("同一天的几份上报（验收 2，Smoke，protocol 验收 1）", () => {
    let site: Site;
    let today: number;

    beforeAll(async () => {
        site = await startSite();
        today = await toNextDay(site.process);
        const resent = daily();
        await recordReport(site.process.url, "daily", resent);
        await recordReport(site.process.url, "daily", resent);
        await recordReport(site.process.url, "daily", daily());
        await recordReport(site.process.url, "daily", daily({daysSinceLast: "first"}));
        await aggregate(site.process);
    }, SETUP_TIMEOUT_MS);

    it("D4 同一天不同的上报都计入：那天的日活跃是份数，overview 的 1 日窗口同样", async () => {
        const series = onlySegment(await activeSeries(site, `?to=${dayText(today)}&days=1`));
        expect(series.days).toMatchObject([{day: dayText(today), daily: 3, fresh: 1}]);
        const body = await overview(site, `?day=${dayText(today)}`);
        expect(onlySegment(body).windows[0]).toEqual({days: 1, active: 3, fresh: 1});
    });

    it("D7 记入 N 份、跑 aggregate 之后 overview 的今天就是 N（记入后在聚合里看到）", async () => {
        const segment = onlySegment(await overview(site));
        expect({reports: segment.reports, active: segment.windows[0].active}).toEqual({reports: 3, active: 3});
    });

    it("D8 同一份每日上报发两次只算一份：四次发送里有一次是重发，那天是 3 不是 4", async () => {
        const series = onlySegment(await activeSeries(site, `?to=${dayText(today)}&days=1`));
        expect(series.days[0]?.daily).toBe(3);
    });
});

describe("删除原始上报之后（site.telemetry-ingest 验收 1）", () => {
    let site: Site;
    let day: number;
    let before: number | undefined;

    beforeAll(async () => {
        site = await startSite();
        day = await toNextDay(site.process);
        await recordReport(site.process.url, "daily", daily());
        await aggregate(site.process);
        before = onlySegment(await activeSeries(site, `?to=${dayText(day)}&days=1`)).days[0]?.daily;
        // 拨过最长的保留期 7 天，再跑删除。
        await advanceDays(site.process, 8);
        const purge = await site.process.runJob("telemetry", "purge");
        if (purge.status !== 200) throw new Error(`purge answered ${String(purge.status)}`);
    }, SETUP_TIMEOUT_MS);

    it("D9 记入那天的数在删除原始上报前后都是 1", async () => {
        const after = onlySegment(await activeSeries(site, `?to=${dayText(day)}&days=1`)).days[0]?.daily;
        expect({before, after}).toEqual({before: 1, after: 1});
    });
});

describe("分维度与小格子（输出 5、8）", () => {
    let site: Site;

    beforeAll(async () => {
        site = await startSite();
        await toNextDay(site.process);
        for (let index = 0; index < 5; index += 1) await recordReport(site.process.url, "daily", daily({osVersion: "windows-11"}));
        for (let index = 0; index < 2; index += 1) await recordReport(site.process.url, "daily", daily({osVersion: "linux"}));
        await aggregate(site.process);
    }, SETUP_TIMEOUT_MS);

    it("D5 系统按前缀合计：windows 5 份单列，linux 2 份合进合计；原样的系统同样合并", async () => {
        const os = await breakdown(site, "?dimension=os");
        expect(os.dimension).toBe("os");
        expect(onlySegment(os)).toEqual({anonymousManifest: ANONYMOUS_VERSION, reports: 7, rows: [{value: "windows", reports: 5}], rest: {reports: 2}});
        const osVersion = await breakdown(site, "?dimension=osVersion");
        expect(onlySegment(osVersion)).toEqual({anonymousManifest: ANONYMOUS_VERSION, reports: 7, rows: [{value: "windows-11", reports: 5}], rest: {reports: 2}});
    });

    it("D5 没有被合并的取值时合计为 null", async () => {
        const version = await breakdown(site, "?dimension=version");
        expect(onlySegment(version)).toEqual({anonymousManifest: ANONYMOUS_VERSION, reports: 7, rows: [{value: "0.17.0", reports: 7}], rest: null});
    });
});

describe("错误、崩溃与升级（输出 5、7，接口表 errors）", () => {
    let site: Site;
    const [main, rareA, rareB] = errorOwners();
    const codes = LATEST_USAGE_MANIFEST.usage.fields.errors;

    /** `owner` 名下第一个错误码（第 1 版每个拥有者只收 `other`）。 */
    function codeOf(owner: string): string {
        if (codes?.kind !== "list") throw new Error("manifest usage.errors is not a list");
        const code = codes.item.fields.code;
        if (code?.kind !== "dependent") throw new Error("manifest usage.errors.code is not a dependent field");
        const first = Object.keys(code.valuesBy[owner] ?? {})[0];
        if (first === undefined) throw new Error(`manifest has no code for ${owner}`);
        return first;
    }

    function usageReport(appVersion: string, errorItems: readonly (readonly [owner: string, count: string])[], crashes = "0", upgrade = "none"): Report {
        return {
            ...dailyReport({withUsage: true}),
            appVersion,
            usage: {errors: errorItems.map(([owner, count]) => ({owner, code: codeOf(owner), count})), crashes, upgrade},
        };
    }

    const BUCKETS = LATEST_USAGE_MANIFEST.countBuckets.map((bucket) => bucket.name);
    const zeros = (names: readonly string[]): Record<string, number> => Object.fromEntries(names.map((name) => [name, 0]));
    const upgradeValues = (() => {
        const upgrade = LATEST_USAGE_MANIFEST.usage.fields.upgrade;
        if (upgrade?.kind !== "value" || upgrade.values === undefined) throw new Error("manifest usage.upgrade has no listed values");
        return Object.keys(upgrade.values);
    })();

    beforeAll(async () => {
        site = await startSite();
        await toNextDay(site.process);
        // 0.17.0 的 5 份都带 main；其中一份另带两个少见的错误、崩溃 50+、升级失败。
        await recordReport(site.process.url, "daily", usageReport("0.17.0", [[main!, "1"], [rareA!, "2-4"], [rareB!, "1"]], "50+", "failed"));
        for (let index = 0; index < 4; index += 1) await recordReport(site.process.url, "daily", usageReport("0.17.0", [[main!, "1"]]));
        await recordReport(site.process.url, "daily", usageReport("0.18.0", [[main!, "1"]]));
        // 只带匿名档的两份：不进 errors 的分母。
        await recordReport(site.process.url, "daily", daily());
        await recordReport(site.process.url, "daily", daily());
        await aggregate(site.process);
    }, SETUP_TIMEOUT_MS);

    it("D10 分母是带使用段的份数；少见的两个错误合进合计、同一份上报里的两个计 2；分档补 0", async () => {
        const body = await errors(site);
        expect(body.appVersion).toBeNull();
        expect(body.segments).toEqual([
            {
                usageManifest: USAGE_VERSION,
                buckets: BUCKETS,
                reports: 6,
                errors: [{owner: main, code: codeOf(main!), reports: 6, buckets: {...zeros(BUCKETS), "1": 6}}],
                rest: {reports: 2, buckets: {...zeros(BUCKETS), "1": 1, "2-4": 1}},
                crashes: {...zeros(BUCKETS), "0": 5, "50+": 1},
                upgrade: {...zeros(upgradeValues), none: 5, failed: 1},
            },
        ]);
    });

    it("D10 按应用版本筛：只数那个版本的份数，少于 5 份的行进合计", async () => {
        const v17 = await errors(site, "?appVersion=0.17.0");
        expect(v17.appVersion).toBe("0.17.0");
        expect(v17.segments[0]).toMatchObject({reports: 5, errors: [{owner: main, reports: 5}], rest: {reports: 2}});
        const v18 = await errors(site, "?appVersion=0.18.0");
        expect(v18.segments[0]).toMatchObject({reports: 1, errors: [], rest: {reports: 1, buckets: {...zeros(BUCKETS), "1": 1}}});
    });
});

describe("在线（输出 4）", () => {
    let site: Site;
    let segment: number;
    let today: number;
    const FORMS = Object.keys(LATEST_ANONYMOUS_MANIFEST.heartbeat.form?.values ?? {});
    const form = heartbeatReport().form as string;
    const instant = (segmentIndex: number) => new Date(segmentIndex * SEGMENT_MS).toISOString();
    const forms = (beats: number): Record<string, number> => ({...Object.fromEntries(FORMS.map((name) => [name, 0])), [form]: beats});
    /** 两种心跳各给次数：open 是应用开着，active 是有用户操作。 */
    const online = (open: number, active: number) => ({open: {beats: open, forms: forms(open)}, active: {beats: active, forms: forms(active)}});

    beforeAll(async () => {
        site = await startSite();
        // 拨到下一天开头之后一分钟：落在那天的第一个心跳段里，之后两段都在同一天。
        today = await toNextDay(site.process);
        segment = (today * DAY_MS) / SEGMENT_MS;
        for (let index = 0; index < 3; index += 1) await recordReport(site.process.url, "heartbeat", heartbeatReport());
        for (let index = 0; index < 2; index += 1) await recordReport(site.process.url, "heartbeat", heartbeatReport("open"));
        await site.process.advanceClock(SEGMENT_MS);
        await recordReport(site.process.url, "heartbeat", heartbeatReport());
        await recordReport(site.process.url, "heartbeat", heartbeatReport("open"));
    }, SETUP_TIMEOUT_MS);

    it("D11 缺省的窗口只含已经结束的段；再过一段两段都在，forms 补齐；overview 是最近一个已经结束的段", async () => {
        const now = onlySegment(await onlineSeries(site));
        expect(now.points).toEqual([{start: instant(segment), ...online(2, 3)}]);

        await site.process.advanceClock(SEGMENT_MS);
        const later = await onlineSeries(site);
        expect({from: later.from, to: later.to, segmentMinutes: later.segmentMinutes}).toEqual({from: instant(segment + 2 - 96), to: instant(segment + 2), segmentMinutes: 15});
        expect(onlySegment(later).points).toEqual([
            {start: instant(segment), ...online(2, 3)},
            {start: instant(segment + 1), ...online(1, 1)},
        ]);

        const body = await overview(site);
        expect(body.onlineSegment).toEqual({unit: "heartbeats", start: instant(segment + 1), end: instant(segment + 2)});
        expect(body.segments.map((item) => item.online)).toEqual([online(1, 1)]);

        const yesterday = await overview(site, `?day=${dayText(today - 1)}`);
        expect(yesterday.onlineSegment).toBeNull();
        expect(yesterday.segments.map((item) => item.online)).toEqual(yesterday.segments.map(() => null));
    });
});

describe("安装周留存（输出 3）", () => {
    let site: Site;
    let monday: number;

    beforeAll(async () => {
        site = await startSite();
        const today = await toNextDay(site.process);
        monday = today - ((today + 3) % 7);
        const week = isoWeekStarting(monday);
        await recordReport(site.process.url, "daily", daily({daysSinceLast: "first", installWeek: week}));
        await recordReport(site.process.url, "daily", daily({daysSinceLast: "first", installWeek: week}));
        await aggregate(site.process);
        // W+1 那一周的周一：隔 7 天的一份，周内哪一天都计入（第 k 天要求不小于 k，k 至多 7）。
        await site.process.advanceClock((monday + 7 - today) * DAY_MS);
        await recordReport(site.process.url, "daily", daily({daysSinceLast: 7, installWeek: week}));
        await aggregate(site.process);
        // 拨到 W+2 的周一：W+1 过完了，W+2 还没有。
        await advanceDays(site.process, 7);
    }, SETUP_TIMEOUT_MS);

    it("D12 安装周的新增 2，第 1 周留存 1，第 2 周还没过完为 null", async () => {
        const body = await retentionSeries(site);
        expect({from: body.from, to: body.to, weeksAfter: body.weeksAfter}).toEqual({from: isoWeekStarting(monday - 14), to: isoWeekStarting(monday + 7), weeksAfter: [1, 2, 4, 8]});
        const cohort = onlySegment(body).cohorts.find((item) => item.week === isoWeekStarting(monday));
        expect(cohort).toEqual({week: isoWeekStarting(monday), start: dayText(monday), fresh: 2, retained: [1, null, null, null]});
    });
});

describe("参数与口径（失败表，输出 8）", () => {
    let site: Site;

    beforeAll(async () => {
        site = await startSite();
        await recordReport(site.process.url, "daily", daily());
        await recordReport(site.process.url, "heartbeat", heartbeatReport());
        await aggregate(site.process);
    }, SETUP_TIMEOUT_MS);

    it("D13 超出上限、不认识的键、重复的键、不认识的维度、不存在的日子：400 validation_failed，fields 是那个键", async () => {
        const cases: readonly (readonly [path: DashboardPath, query: string, field: string])[] = [
            [DASHBOARD_PATHS.activeSeries, "?days=401", "days"],
            [DASHBOARD_PATHS.retentionSeries, "?weeks=27", "weeks"],
            [DASHBOARD_PATHS.onlineSeries, "?hours=337", "hours"],
            [DASHBOARD_PATHS.errors, "?days=8", "days"],
            [DASHBOARD_PATHS.overview, "?extra=1", "extra"],
            [DASHBOARD_PATHS.activeSeries, "?days=7&days=7", "days"],
            [DASHBOARD_PATHS.breakdown, "?dimension=foo", "dimension"],
            [DASHBOARD_PATHS.breakdown, "", "dimension"],
            [DASHBOARD_PATHS.overview, "?day=2026-02-30", "day"],
        ];
        for (const [path, query, field] of cases) {
            const response = await dashboardRequest(site.process.url, site.jar, path, query);
            expect({path, query, ...failure(response)}).toEqual({path, query, status: 400, body: {error: {code: "validation_failed", fields: [field]}}});
        }
    });

    it("D14 每个响应带口径 unit，overview 另带 denominator 与心跳段的 unit；成功与失败的响应都不许缓存", async () => {
        const units: Record<string, unknown> = {};
        for (const [path, query] of ENDPOINTS) {
            const response = await dashboardRequest(site.process.url, site.jar, path, query);
            expect({path, status: response.status, cache: response.headers.get("Cache-Control")}).toEqual({path, status: 200, cache: "no-store"});
            units[path] = (response.body as {readonly unit: unknown}).unit;
        }
        expect(units).toEqual({
            [DASHBOARD_PATHS.overview]: "reports",
            [DASHBOARD_PATHS.activeSeries]: "reports",
            [DASHBOARD_PATHS.retentionSeries]: "reports",
            [DASHBOARD_PATHS.onlineSeries]: "heartbeats",
            [DASHBOARD_PATHS.breakdown]: "reports",
            [DASHBOARD_PATHS.errors]: "reports",
        });
        const body = await overview(site);
        expect({denominator: body.denominator, online: body.onlineSegment?.unit}).toEqual({denominator: "daily_reports", online: "heartbeats"});
        const rejected = await dashboardRequest(site.process.url, null, DASHBOARD_PATHS.overview);
        expect({status: rejected.status, cache: rejected.headers.get("Cache-Control")}).toEqual({status: 401, cache: "no-store"});
    });
});

describe("读不被写挡住（时序）", () => {
    let site: Site;

    beforeAll(async () => {
        site = await startSite();
        await recordReport(site.process.url, "daily", daily());
        await aggregate(site.process);
    }, SETUP_TIMEOUT_MS);

    it("D15 别的进程占着统计库的写锁时，六个接口照常 200", async () => {
        const release = holdWriteLock(site.dataDir, "telemetry");
        try {
            for (const [path, query] of ENDPOINTS) {
                const response = await dashboardRequest(site.process.url, site.jar, path, query);
                expect({path, status: response.status}).toEqual({path, status: 200});
            }
        } finally {
            release();
        }
    });
});
