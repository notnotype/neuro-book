/**
 * 关卡（`backend/gate.ts`，docs/specs/telemetry/client.md 输出 1、4、5、14、15、17）：每条发送路径放不放行、不放行时报哪个原因。
 * 先报构建与这次运行的原因，再报用户能改的开关（设置页据此写“此构建不上报”）。
 */

import {describe, expect, it} from "bun:test";

import {envTurnsOff} from "nbook/shared/telemetry-env";

import {decide} from "./backend/gate";
import type {GateInput} from "./backend/gate";
import type {GateItem, GateReason} from "./shared/contracts";

const OPEN: GateInput = {
    release: true,
    envValue: undefined,
    origin: "https://ingest.example",
    notice: "earlier",
    settings: {basic: true, heartbeat: true, usage: true},
    paused: {anonymous: false, usage: false},
    statsAvailable: true,
};

const ok: GateItem = {ok: true};
const closed = (reason: GateReason): GateItem => ({ok: false, reason});

describe("decide", () => {
    it("都放行时每条路径都放行", () => {
        expect(decide(OPEN)).toEqual({daily: {anonymous: ok, usage: ok}, heartbeat: ok, event: ok});
    });

    it("构建、环境变量、地址、告知、基础统计按这个先后报，四条路径都关", () => {
        const cases: Array<[Partial<GateInput>, GateReason]> = [
            [{release: false, envValue: "off", origin: "", notice: "missing"}, "not-release"],
            [{envValue: "off", origin: "", notice: "missing", settings: {basic: false, heartbeat: true, usage: true}}, "env-off"],
            [{origin: "", notice: "missing"}, "no-address"],
            [{notice: "missing", settings: {basic: false, heartbeat: true, usage: true}}, "no-notice"],
            [{notice: "this-run"}, "notice-this-run"],
            [{settings: {basic: false, heartbeat: true, usage: true}}, "basic-off"],
            // 只有“不是发行构建”这一样不放行（地址、告知、设置都放行）：照样四条都关。
            [{release: false}, "not-release"],
        ];
        for (const [change, reason] of cases) {
            const item = closed(reason);
            expect(decide({...OPEN, ...change})).toEqual({daily: {anonymous: item, usage: item}, heartbeat: item, event: item});
        }
    });

    it("心跳与使用统计各管各的路径（输出 5）", () => {
        expect(decide({...OPEN, settings: {basic: true, heartbeat: false, usage: true}})).toEqual({daily: {anonymous: ok, usage: ok}, heartbeat: closed("setting-off"), event: ok});
        expect(decide({...OPEN, settings: {basic: true, heartbeat: true, usage: false}})).toEqual({daily: {anonymous: ok, usage: closed("setting-off")}, heartbeat: ok, event: closed("setting-off")});
    });

    it("本机统计不在时每日上报只发匿名档，立即事件照发", () => {
        expect(decide({...OPEN, statsAvailable: false})).toEqual({daily: {anonymous: ok, usage: closed("stats-unavailable")}, heartbeat: ok, event: ok});
    });

    it("清单停发（输出 14）：匿名档停发时整份每日上报与心跳都不发，使用档停发只关使用档与立即事件", () => {
        const paused = closed("manifest-paused");
        expect(decide({...OPEN, paused: {anonymous: true, usage: false}})).toEqual({daily: {anonymous: paused, usage: paused}, heartbeat: paused, event: ok});
        expect(decide({...OPEN, paused: {anonymous: false, usage: true}})).toEqual({daily: {anonymous: ok, usage: paused}, heartbeat: ok, event: paused});
    });
});

describe("NBOOK_TELEMETRY 只认关", () => {
    it("off 不分大小写、去掉首尾空白时关；别的值什么都不做", () => {
        for (const value of ["off", "OFF", " Off\n"]) expect(envTurnsOff(value)).toBe(true);
        for (const value of [undefined, "", "on", "1", "true", "of f", "offline"]) expect(envTurnsOff(value)).toBe(false);
        expect(decide({...OPEN, envValue: "on"})).toEqual(decide(OPEN));
    });
});
