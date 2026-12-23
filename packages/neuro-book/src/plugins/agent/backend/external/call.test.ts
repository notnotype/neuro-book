/**
 * 外部调用在服务停止与调用已被取消时的行为。真实的服务端停止时，远程层先撤掉提供方，调用方看不到 `agent-stopping`；会话服务在
 * 停止窗口里抛 `unavailable` 的现场在单进程测试里没法稳定停在那一刻，所以这里用手写的会话服务，只测这两段：
 * 其余外部调用的行为见 `agent/external.test.ts`（真实内核与真实链路）。
 */

import {describe, expect, test} from "bun:test";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";

import type {SettingsService} from "nbook/shared/settings";

import type {AgentRuntimeService} from "../../shared/contracts";
import type {ExternalTool} from "../tools";
import {ExternalAgent} from "./agent";
import {ExternalApprovals} from "./approvals";
import {ExternalCalls} from "./call";
import type {CallInput} from "./call";
import {externalRemote} from "./remote";
import {ExternalSessions} from "./sessions";

const SESSION = "external-0123456789abcdef";
const TOOL = "test.fake.write";
const tool: ExternalTool = {
    id: TOOL,
    plugin: "test.fake",
    declaration: {description: "写", parameters: {type: "object", additionalProperties: false}, version: "1", effect: "write", concurrency: "exclusive", external: true},
    names: [TOOL],
};

/** 读会话头时抛服务停止的错（内核会话表关门之后的行为：错误带码 `unavailable`）。 */
function stoppedService(): Pick<AgentRuntimeService, "create" | "header"> {
    const stopped = (): never => {
        throw Object.assign(new Error("the session table is stopping"), {code: "unavailable"});
    };
    return {create: stopped, header: stopped};
}

function calls(service: Pick<AgentRuntimeService, "create" | "header">) {
    const sessions = new ExternalSessions({service, tools: null as never, clock: new ManualClock(), projects: null, report: () => undefined});
    const external = new ExternalCalls({
        approve: async () => ({verdict: "allow", by: "test"}),
        approvals: new ExternalApprovals(new ManualClock()),
        sessions,
        tools: {externalTools: () => [tool]} as never,
        settings: {get: () => true} as unknown as SettingsService,
        files: null as never,
        record: () => undefined,
        report: () => undefined,
    });
    return {sessions, external};
}

const call = (external: ExternalCalls, given: CallInput, signal: AbortSignal = new AbortController().signal) => external.call(given, {signal});
const input = {session: SESSION, callId: "call-000001", tool: TOOL, args: {}} as const;

describe("服务停止", () => {
    test("读会话头撞上停止：call 与 lease 得 agent-stopping，别的错原样抛出；会话锁不留", async () => {
        const {sessions, external} = calls(stoppedService());
        expect(await call(external, input)).toEqual({ok: false, code: "agent-stopping"});
        expect(external.lockCount).toBe(0);
        expect(await sessions.lease(SESSION)).toEqual({ok: false, code: "agent-stopping"});
        expect(await sessions.open({client: {name: "c"}, cwd: null, project: null, session: SESSION})).toEqual({ok: false, code: "agent-stopping"});
        // 工具名不存在时同样先看会话：停止窗口里说停止，不说没有这个工具。
        expect(await call(external, {...input, tool: "test.fake.missing"})).toEqual({ok: false, code: "agent-stopping"});

        const broken = calls({create: stoppedService().create, header: () => Promise.reject(new Error("disk on fire"))});
        await expect(broken.sessions.lease(SESSION)).rejects.toThrow("disk on fire");
    });

    test("tools、context、resolve 撞上停止时交回 agent-stopping，不是链路错误", async () => {
        const {sessions, external} = calls(stoppedService());
        const remote = externalRemote({sessions, calls: external, agent: new ExternalAgent({sessions, calls: external, chats: null as never, tools: null as never, files: null as never, ownerRoots: null as never, projectNames: null as never}), files: null as never, ownerRoots: null as never, projectNames: null as never});
        const context = {ok: (value: unknown) => ({ok: true, value}), fail: (code: string) => ({ok: false, code}), signal: new AbortController().signal} as never;
        expect(await remote.methods.tools({session: SESSION}, context)).toEqual({ok: false, code: "agent-stopping"});
        expect(await remote.methods.context({session: SESSION}, context)).toEqual({ok: false, code: "agent-stopping"});
        expect(await remote.methods.resolve({session: SESSION, address: "user://AGENTS.md"}, context)).toEqual({ok: false, code: "agent-stopping"});
        expect(await remote.methods.call(input, context)).toEqual({ok: false, code: "agent-stopping"});
    });
});

describe("会话锁的清理", () => {
    test("到达时已取消的调用：call-cancelled，不执行，也不在表里留一把空锁", async () => {
        const {external} = calls(stoppedService());
        const controller = new AbortController();
        controller.abort();
        expect(await call(external, input, controller.signal)).toEqual({ok: false, code: "call-cancelled"});
        expect(external.lockCount).toBe(0);
    });
});
