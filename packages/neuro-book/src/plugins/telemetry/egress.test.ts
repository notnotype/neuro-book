/**
 * 出口 `post()`（`backend/egress.ts`，docs/specs/telemetry/client.md 输出 1、15、17 与“失败与恢复”）：发出之前再问一次关卡，关卡不放行
 * 时不建立连接；每日上报带着使用档时使用档也要放行。发送器在核对与发出之间隔着一次写入，用户这时关掉设置只有这一道拦得住，所以这里
 * 直接调出口，不经发送器的提前判断。写入口是真实的测试写入口（`testing/ingest.ts`），数它收到的请求。
 */

import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import {rm} from "node:fs/promises";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {LATEST_ANONYMOUS_MANIFEST, LATEST_USAGE_MANIFEST} from "@notnotype/nb-site-telemetry-contract";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {createPost, MIN_RETRY_AFTER_MS} from "./backend/egress";
import type {Post} from "./backend/egress";
import {decide} from "./backend/gate";
import type {GateInput} from "./backend/gate";
import {heartbeatBody} from "./backend/heartbeat";
import {composeDaily} from "./shared/compose";
import type {DailyFacts} from "./shared/compose";
import type {GateDecision, GateReason} from "./shared/contracts";
import {startTestIngest} from "./testing/ingest";
import type {TestIngest} from "./testing/ingest";

let root = "";
let clock: ManualClock;
let ingest: TestIngest;

beforeEach(async () => {
    root = await createTestTmpRoot("neuro-book-telemetry", "egress");
    clock = new ManualClock();
    clock.advance(Date.UTC(2026, 10, 27, 12));
    ingest = startTestIngest(root, clock);
});

afterEach(async () => {
    await ingest.close();
    await rm(root, {recursive: true, force: true});
});

const OPEN: GateInput = {
    release: true,
    envValue: undefined,
    origin: "http://127.0.0.1",
    notice: "earlier",
    settings: {basic: true, heartbeat: true, usage: true},
    paused: {anonymous: false, usage: false},
    statsAvailable: true,
};

function post(gate: GateDecision): Post {
    return createPost({fetch, clock, origin: ingest.origin, gate: () => gate, signal: new AbortController().signal});
}

const FACTS: DailyFacts = {
    reportId: "e".repeat(22),
    appVersion: "0.19.0",
    channel: "canary",
    form: "cli",
    osVersion: "linux",
    arch: "x64",
    locale: "zh-CN",
    region: "europe",
    noticeSeen: "wizard",
    usageEnabled: true,
    utcDay: "2026-11-27",
    localDay: "2026-11-27",
};
const MANIFESTS = {anonymous: LATEST_ANONYMOUS_MANIFEST, usage: LATEST_USAGE_MANIFEST};
const STATE = {lastServerDay: null, lastReportedLocalDay: null, installDay: "older" as const};
/** 只有匿名档的一份、带着使用档的一份：都是合格的每日上报。 */
const anonymousOnly = JSON.stringify(composeDaily(FACTS, null, {...STATE, usageSince: null}, MANIFESTS).report);
const withUsage = JSON.stringify(composeDaily(FACTS, {day: "2026-11-26", metrics: {}}, {...STATE, usageSince: "2026-11-01"}, MANIFESTS).report);
const BODIES = {daily: anonymousOnly, heartbeat: heartbeatBody({appVersion: "0.19.0", form: "cli"}, "open"), event: JSON.stringify({})} as const;

describe("发出之前再问一次关卡（client.md 输出 1、15、17）", () => {
    it("关卡不放行时三类都回 blocked，写入口收不到请求", async () => {
        const cases: Array<[Partial<GateInput>, "daily" | "heartbeat" | "event", GateReason]> = [
            [{release: false}, "daily", "not-release"],
            [{release: false}, "heartbeat", "not-release"],
            [{release: false}, "event", "not-release"],
            [{envValue: "off"}, "daily", "env-off"],
            [{notice: "this-run"}, "heartbeat", "notice-this-run"],
            [{settings: {basic: false, heartbeat: true, usage: true}}, "daily", "basic-off"],
            [{settings: {basic: true, heartbeat: false, usage: true}}, "heartbeat", "setting-off"],
            [{settings: {basic: true, heartbeat: true, usage: false}}, "event", "setting-off"],
        ];
        for (const [change, kind, reason] of cases) {
            expect(await post(decide({...OPEN, ...change}))(kind, BODIES[kind])).toEqual({kind: "blocked", reason});
        }
        expect(ingest.requests).toHaveLength(0);
    });

    it("每日上报带着使用档时使用档也要放行；不带使用档时只看匿名档", async () => {
        const usageOff = decide({...OPEN, settings: {basic: true, heartbeat: true, usage: false}});
        expect(await post(usageOff)("daily", withUsage)).toEqual({kind: "blocked", reason: "setting-off"});
        const statsGone = decide({...OPEN, statsAvailable: false});
        expect(await post(statsGone)("daily", withUsage)).toEqual({kind: "blocked", reason: "stats-unavailable"});
        expect(ingest.requests).toHaveLength(0);

        expect(await post(usageOff)("daily", anonymousOnly)).toMatchObject({kind: "accepted", status: 200});
        expect(await post(decide(OPEN))("daily", withUsage)).toMatchObject({kind: "accepted", status: 200});
        expect(ingest.requests.map((request) => request.body)).toEqual([anonymousOnly, withUsage]);
    });

    it("每日上报不是 JSON：看不出带不带使用档，丢弃，不发", async () => {
        expect(await post(decide(OPEN))("daily", "{not json")).toEqual({kind: "discard", reason: "unreadable-body", status: null});
        expect(ingest.requests).toHaveLength(0);
    });
});

describe("Retry-After 的下限（client.md 输出 7）", () => {
    it("0 与已经过去的日期都按 1 分钟", async () => {
        ingest.script({status: 429, headers: {"retry-after": "0"}}, {status: 429, headers: {"retry-after": new Date(clock.now() - 60_000).toUTCString()}});
        for (let index = 0; index < 2; index += 1) {
            expect(await post(decide(OPEN))("daily", anonymousOnly)).toEqual({kind: "retry", reason: "rate-limited", status: 429, waitMs: MIN_RETRY_AFTER_MS});
        }
    });
});
