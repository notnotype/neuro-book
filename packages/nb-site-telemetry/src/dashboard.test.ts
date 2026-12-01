/**
 * 看板接口的问身份与查询串（docs/specs/site/telemetry-dashboard.md 输出 1、接口表与失败表）。经 HTTP 的黑盒用例在
 * `nb-site-contract-tests/src/telemetry-dashboard.test.ts`；那里没法让账号模块不可用或回读不懂的回答，参数的边界与缺省也只测了几条，
 * 所以在这里测。
 *
 * 模块用真实的 `createTelemetryModule`、真的库；问身份的实现由测试给，类型同入口的 `ModuleContext.whoami`
 * （回账号模块原样的回答，或 503 `unavailable`）。
 */

import {afterEach, beforeEach, describe, expect, it} from "bun:test";

import {DASHBOARD_PATHS} from "@notnotype/nb-site-telemetry-contract";

import {formatIsoWeek, formatServerDay, HEARTBEAT_SEGMENT_MS, heartbeatSegmentAt, isoWeekMondayOf} from "./days";
import {createTestDbRoot, type TestDbRoot} from "./testing/db";
import {createTestModule} from "./testing/module";
import {NOW, TODAY} from "./testing/reports";

type WhoamiAnswer = () => Response;

const admin: WhoamiAnswer = () => Response.json({state: "authenticated", user: {id: "u1", username: "root", role: "admin"}});
const ordinaryUser: WhoamiAnswer = () => Response.json({state: "authenticated", user: {id: "u2", username: "writer", role: "user"}});
const anonymous: WhoamiAnswer = () => Response.json({state: "anonymous"});
/** 账号模块读不了账号库、或入口的转接没接上（`nb-site-server/src/whoami.ts`）时的回答。 */
const accountsDown: WhoamiAnswer = () => Response.json({error: {code: "unavailable"}}, {status: 503});

/** 账号模块这一侧的各种“读不懂”：状态码是 200，但内容不是 `site.accounts` 输出 7 写的两种形状。 */
const UNREADABLE: readonly [string, WhoamiAnswer][] = [
    ["200 但不是 JSON", () => new Response("<html>bad gateway</html>", {status: 200, headers: {"content-type": "text/html"}})],
    ["200 但是 JSON 的 null", () => Response.json(null)],
    ["200 但没有 state", () => Response.json({})],
    ["200 但 state 不认识", () => Response.json({state: "weird"})],
    ["authenticated 却没有 user", () => Response.json({state: "authenticated"})],
    ["500", () => new Response("boom", {status: 500})],
];

let root: TestDbRoot;
let whoami: WhoamiAnswer;

beforeEach(async () => {
    root = await createTestDbRoot("dashboard");
    whoami = admin;
});

afterEach(async () => {
    await root.cleanup();
});

async function get(path: string, query = ""): Promise<{status: number; body: unknown; cache: string | null}> {
    const {module} = createTestModule(root.open(), {whoami: async () => whoami()});
    const response = await module.site.request(`${path}${query}`);
    return {status: response.status, body: await response.json(), cache: response.headers.get("Cache-Control")};
}

describe("问身份（输出 1）", () => {
    it("管理员 200；匿名 401；普通用户 403；都不许缓存", async () => {
        expect(await get(DASHBOARD_PATHS.overview)).toMatchObject({status: 200, cache: "no-store"});
        whoami = anonymous;
        expect(await get(DASHBOARD_PATHS.overview)).toEqual({status: 401, body: {error: {code: "unauthenticated"}}, cache: "no-store"});
        whoami = ordinaryUser;
        expect(await get(DASHBOARD_PATHS.overview)).toEqual({status: 403, body: {error: {code: "forbidden"}}, cache: "no-store"});
    });

    it("账号模块不可用、或回答读不懂：503 unavailable，不当作匿名", async () => {
        for (const [name, answer] of [["503", accountsDown] as const, ...UNREADABLE]) {
            whoami = answer;
            expect({name, ...(await get(DASHBOARD_PATHS.overview))}).toEqual({name, status: 503, body: {error: {code: "unavailable"}}, cache: "no-store"});
        }
    });

    it("先问身份再看参数：匿名带不合规则的参数得 401", async () => {
        whoami = anonymous;
        expect((await get(DASHBOARD_PATHS.activeSeries, "?days=0&extra=1")).status).toBe(401);
    });
});

describe("查询串（接口表、失败表）", () => {
    const rejected = (fields: string[]) => ({status: 400, body: {error: {code: "validation_failed", fields}}});

    it("上限本身收，超一个拒；长度不许以 0 开头、不许为 0", async () => {
        expect((await get(DASHBOARD_PATHS.activeSeries, "?days=400")).status).toBe(200);
        expect((await get(DASHBOARD_PATHS.retentionSeries, "?weeks=26")).status).toBe(200);
        expect((await get(DASHBOARD_PATHS.onlineSeries, "?hours=336")).status).toBe(200);
        expect((await get(DASHBOARD_PATHS.errors, "?days=7")).status).toBe(200);
        expect(await get(DASHBOARD_PATHS.activeSeries, "?days=0")).toMatchObject(rejected(["days"]));
        expect(await get(DASHBOARD_PATHS.activeSeries, "?days=07")).toMatchObject(rejected(["days"]));
        expect(await get(DASHBOARD_PATHS.retentionSeries, "?weeks=27")).toMatchObject(rejected(["weeks"]));
    });

    it("几个键同时不合规则时一起报出", async () => {
        // 键名的先后不是合同的一部分，排过序再比。
        const {status, body} = await get(DASHBOARD_PATHS.errors, "?days=8&appVersion=v1&foo=1");
        const fields = (body as {error: {fields: string[]}}).error.fields;
        expect({status, fields: [...fields].sort()}).toEqual({status: 400, fields: ["appVersion", "days", "foo"]});
    });

    it("日期、周与时刻要在日历上存在", async () => {
        expect(await get(DASHBOARD_PATHS.breakdown, "?dimension=os&day=2026-02-30")).toMatchObject(rejected(["day"]));
        expect((await get(DASHBOARD_PATHS.retentionSeries, "?to=2026-W53")).status).toBe(200);
        expect(await get(DASHBOARD_PATHS.retentionSeries, "?to=2025-W53")).toMatchObject(rejected(["to"]));
        expect(await get(DASHBOARD_PATHS.onlineSeries, "?to=2026-02-30T00:00:00.000Z")).toMatchObject(rejected(["to"]));
        expect(await get(DASHBOARD_PATHS.onlineSeries, "?to=2026-11-24T00:00:00Z")).toMatchObject(rejected(["to"]));
    });

    it("错误可按协议写法的应用版本或 other 筛", async () => {
        expect(await get(DASHBOARD_PATHS.errors, "?appVersion=other")).toMatchObject({status: 200, body: {appVersion: "other"}});
        expect(await get(DASHBOARD_PATHS.errors, "?appVersion=0.17.0")).toMatchObject({status: 200, body: {appVersion: "0.17.0"}});
    });

    it("省略时按服务端的今天：活跃 28 天、留存是上一周往前 4 周、在线是当前段之前 24 小时、错误是今天", async () => {
        expect((await get(DASHBOARD_PATHS.activeSeries)).body).toMatchObject({from: formatServerDay(TODAY - 27), to: formatServerDay(TODAY)});
        const lastFull = isoWeekMondayOf(TODAY) - 7;
        expect((await get(DASHBOARD_PATHS.retentionSeries)).body).toMatchObject({from: formatIsoWeek(lastFull - 21), to: formatIsoWeek(lastFull)});
        const current = heartbeatSegmentAt(NOW) * HEARTBEAT_SEGMENT_MS;
        expect((await get(DASHBOARD_PATHS.onlineSeries)).body).toMatchObject({from: new Date(current - 86_400_000).toISOString(), to: new Date(current).toISOString()});
        expect((await get(DASHBOARD_PATHS.errors)).body).toMatchObject({from: formatServerDay(TODAY), to: formatServerDay(TODAY), appVersion: null});
        expect((await get(DASHBOARD_PATHS.overview)).body).toMatchObject({
            day: formatServerDay(TODAY),
            previousDay: formatServerDay(TODAY - 1),
            onlineSegment: {start: new Date(current - HEARTBEAT_SEGMENT_MS).toISOString(), end: new Date(current).toISOString()},
        });
    });

    it("在线的截止向下取整到段的起点", async () => {
        const start = heartbeatSegmentAt(NOW) * HEARTBEAT_SEGMENT_MS;
        const inside = new Date(start + 60_000).toISOString();
        expect((await get(DASHBOARD_PATHS.onlineSeries, `?to=${inside}&hours=1`)).body).toMatchObject({from: new Date(start - 3_600_000).toISOString(), to: new Date(start).toISOString()});
    });
});
