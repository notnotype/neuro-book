/**
 * 外部会话开会话时遇到别的进程或别的路径正在建同一个目录（`session-busy`）：按退避重读会话头，读到完整的就复用，5 次后仍忙就原样交回。
 * 真实的内核在单进程里复现不出持续的 `session-busy`，所以这里用手写的会话服务与手动时钟，只测退避这一段；`agent/external.test.ts` 用真实服务测
 * 其余部分。
 */

import {describe, expect, test} from "bun:test";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import type {SessionHeader} from "@notnotype/nb-harness/kernel/contracts";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {EXTERNAL_PROFILE} from "../../shared/contracts";
import type {AgentRuntimeService} from "../../shared/contracts";
import {ExternalSessions, OPEN_BACKOFF_MS} from "./sessions";
import type {OpenResult} from "./sessions";

const input = {client: {name: "claude-code"}, cwd: "/nonexistent/some-dir", project: null, session: null} as const;

/** `readableAfter` 次 `create` 之后会话头才读得到（别人建完了）；`Infinity` 是一直忙。 */
function sessionsWith(readableAfter: number) {
    const clock = new ManualClock();
    const state = {creates: 0};
    const service: Pick<AgentRuntimeService, "create" | "header"> = {
        create: async () => {
            state.creates += 1;
            return {ok: false, code: "session-busy"};
        },
        header: async (id) => state.creates >= readableAfter
            ? {ok: true, value: {format: 1, id, createdAt: 0, profile: EXTERNAL_PROFILE, questions: "user", owner: {plugin: "nbook.agent", id}} satisfies SessionHeader}
            : {ok: false, code: "session-not-found"},
    };
    // 开会话不碰工具与作品服务。
    const sessions = new ExternalSessions({service, tools: null as never, clock, projects: null, report: () => undefined});
    return {sessions, clock, state};
}

/** 推着手动时钟让退避等待到期，直到这次 `open` 有结果。 */
async function settled(clock: ManualClock, pending: Promise<OpenResult>): Promise<OpenResult> {
    let result: OpenResult | undefined;
    void pending.then((value) => {
        result = value;
    });
    await waitUntil("open 有结果", () => {
        clock.advance(1000);
        return result;
    });
    return result!;
}

describe("外部会话开会话遇到 session-busy", () => {
    test("别人建完后读到完整的会话头：复用它，不算自己建的", async () => {
        const {sessions, clock, state} = sessionsWith(2);
        const result = await settled(clock, sessions.open(input));
        expect(result).toMatchObject({ok: true, created: false});
        expect(state.creates).toBe(2);
    });

    test("一直忙：退避 5 次后原样交回 session-busy", async () => {
        const {sessions, clock, state} = sessionsWith(Infinity);
        const result = await settled(clock, sessions.open(input));
        expect(result).toMatchObject({ok: false, code: "session-busy"});
        expect(state.creates).toBe(OPEN_BACKOFF_MS.length + 1);
    });
});
