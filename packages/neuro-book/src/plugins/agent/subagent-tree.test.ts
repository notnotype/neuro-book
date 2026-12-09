/**
 * 子代理的会话树（docs/specs/agent/subagents.md 输出 21）：真实内核、内存存储与句柄表，读索引的函数包一层改时序。
 */

import {describe, expect, test} from "bun:test";

import {createAgentHost, createMemoryStore} from "@notnotype/nb-harness/kernel";
import {createTestClock, createTestModel, defaultTestProfile} from "@notnotype/nb-harness/kernel/testing";
import {SessionTable} from "@notnotype/nb-harness/kit/sessions";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import {JobCenter} from "./backend/jobs/center";
import {SessionRelations} from "./backend/subagents/relations";
import {fitTree, SubagentTree, TREE_PUSH_MS} from "./backend/subagents/tree";
import type {TreeItem} from "./shared/subagents";
import {PushThrottle} from "nbook/shared/push-throttle";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

describe("会话树（subagents.md 输出 21）", () => {
    test("读索引的途中后代写了日志：读到的旧索引不留在缓存里，下一次取到这次运行的收口", async () => {
        const model = createTestModel();
        const store = createMemoryStore();
        const host = createAgentHost({
            store,
            profiles: {resolve: (key) => (key === defaultTestProfile.id ? defaultTestProfile : undefined)},
            models: model.port,
            tools: {declarations: () => [], create: (id) => Promise.reject(new Error(`no tool ${id}`))},
            resources: () => ({read: async () => undefined, resolve: (uri) => uri}),
            sessions: {get: (id) => Promise.reject(new Error(`no session ${id}`))},
            clock: createTestClock(),
            approve: async () => ({verdict: "allow", by: "test-policy"}),
        });
        const table = new SessionTable({host, clock: {schedule: () => () => undefined, now: () => 0}, beforeOpen: async () => undefined, report: (code, message) => {
            throw new Error(`${code}: ${message}`);
        }});
        for (const id of ["p", "c"]) {
            const created = await table.create({profile: defaultTestProfile.id, id});
            if (!created.ok) throw new Error(created.code);
        }
        const relations = new SessionRelations();
        relations.register({id: "c", caller: {kind: "session", id: "p", callId: "k1", invocation: "inv-1"}});
        // 第一次读索引：先读到（运行之前的）索引，再挂住，等子会话跑完一次运行才交回。
        let release: () => void = () => undefined;
        let hold: Promise<void> | null = new Promise<void>((resolve) => {
            release = resolve;
        });
        let arrived: () => void = () => undefined;
        const readStarted = new Promise<void>((resolve) => {
            arrived = resolve;
        });
        const tree = new SubagentTree({
            relations,
            table,
            jobs: new JobCenter({clock: createTestClock(), limits: () => ({perSession: 8, global: 16}), newId: () => crypto.randomUUID()}),
            entry: async (id) => {
                const read = await store.entry(id);
                if (id === "c" && hold !== null) {
                    const waiting = hold;
                    hold = null;
                    arrived();
                    await waiting;
                }
                return read;
            },
            catalog: () => [],
            clock: {now: () => 0, schedule: () => () => undefined} as unknown as RuntimeClock,
        });
        try {
            const reading = tree.tree("p");
            await readStarted;
            model.script("好了。");
            const sent = await table.view("c").send({commandId: "c-1", input: {text: "做"}});
            if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
            await table.view("c").waitRun(sent.value.runId);
            release();
            await reading;
            const [item] = await tree.tree("p");
            expect(item!.runs).toContainEqual(expect.objectContaining({runId: sent.value.runId, reason: "completed"}));
        } finally {
            release();
            await table.stop();
        }
    });

    test("放不进一条消息时先去掉历史运行的首句、再去掉全部首句，后代与状态不丢；仍放不下交回 null", () => {
        const run = (runId: string) => ({runId, reason: "completed", endedAt: 1, line: "长".repeat(100)});
        const item = (id: string): TreeItem => ({id, parent: "p", callId: null, invocation: null, forked: false, profile: null, name: id, state: "idle", runs: [run(`${id}-1`), run(`${id}-2`), run(`${id}-3`)]});
        const items = [item("a"), item("b")];
        const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value), "utf8");
        expect(fitTree(items, bytes(items))).toBe(items);
        const lastOnly = fitTree(items, bytes(items) - 1)!;
        expect(lastOnly.map((entry) => entry.runs.map((entry) => entry.line !== undefined))).toEqual([[false, false, true], [false, false, true]]);
        const none = fitTree(items, bytes(lastOnly) - 1)!;
        expect(none.map((entry) => entry.runs.some((entry) => entry.line !== undefined))).toEqual([false, false]);
        expect(none.map((entry) => [entry.id, entry.runs.length])).toEqual([["a", 3], ["b", 3]]);
        expect(fitTree(items, 10)).toBeNull();
    });
});

/** 手动时钟：只在 `advance` 时让到期的计时触发，没有任何真实等待。 */
function manualClock(): RuntimeClock & {advance(ms: number): void} {
    let now = 0;
    const timers = new Set<{due: number; callback: () => void}>();
    return {
        now: () => now,
        schedule(callback, ms) {
            const timer = {due: now + ms, callback};
            timers.add(timer);
            return () => void timers.delete(timer);
        },
        advance(ms) {
            now += ms;
            for (const timer of [...timers].filter((item) => item.due <= now)) {
                timers.delete(timer);
                timer.callback();
            }
        },
    };
}

const until = <T>(what: string, check: () => T | Promise<T>) => waitUntil(what, check, {timeoutMs: 15_000});

describe("订阅子树的推送（subagents.md 输出 22）", () => {
    test("后代的活动变化立即推、不等间隔；只写日志的变化要等间隔到点", async () => {
        const model = createTestModel();
        const store = createMemoryStore();
        const host = createAgentHost({
            store,
            profiles: {resolve: (key) => (key === defaultTestProfile.id ? defaultTestProfile : undefined)},
            models: model.port,
            tools: {declarations: () => [], create: (id) => Promise.reject(new Error(`no tool ${id}`))},
            resources: () => ({read: async () => undefined, resolve: (uri) => uri}),
            sessions: {get: (id) => Promise.reject(new Error(`no session ${id}`))},
            clock: createTestClock(),
            approve: async () => ({verdict: "allow", by: "test-policy"}),
        });
        const table = new SessionTable({host, clock: {schedule: () => () => undefined, now: () => 0}, beforeOpen: async () => undefined, report: (code, message) => {
            throw new Error(`${code}: ${message}`);
        }});
        for (const id of ["p", "c"]) {
            const created = await table.create({profile: defaultTestProfile.id, id});
            if (!created.ok) throw new Error(created.code);
        }
        const relations = new SessionRelations();
        relations.register({id: "c", caller: {kind: "session", id: "p", callId: "k1", invocation: "inv-1"}});
        const clock = manualClock();
        const tree = new SubagentTree({
            relations,
            table,
            jobs: new JobCenter({clock: createTestClock(), limits: () => ({perSession: 8, global: 16}), newId: () => crypto.randomUUID()}),
            entry: (id) => store.entry(id),
            catalog: () => [],
            clock,
        });
        const pushes: TreeItem[][] = [];
        const stop = tree.watch("p", (items) => void pushes.push(items), (error) => {
            throw error;
        });
        try {
            model.script("好了。");
            const sent = await table.view("c").send({commandId: "c-1", input: {text: "做"}});
            if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
            await table.view("c").waitRun(sent.value.runId);
            // 时钟没有推进过：这一份只能来自活动变化的立即推送。
            await until("子会话跑完这一项变成 idle", () => pushes.at(-1)?.[0]?.state === "idle" && pushes.at(-1)?.[0]?.runs.length === 1);
            expect(pushes.some((items) => items[0]?.state === "running")).toBe(true);

            // 对照：改标题只写日志、不改活动，要等间隔到点。写入走子会话自己的队列，等它的读回来就是已经写完、监听已经跑过。
            const before = pushes.length;
            expect((await table.view("c").setTitle({commandId: "c-2", title: "新标题"})).ok).toBe(true);
            await table.view("c").snapshot();
            expect(pushes).toHaveLength(before);
            clock.advance(TREE_PUSH_MS);
            await until("间隔到点后推出新标题", () => pushes.at(-1)?.[0]?.name === "新标题");
        } finally {
            stop();
            await table.stop();
        }
    });
});

describe("合并推送 PushThrottle.triggerNow", () => {
    /** 每次计算挂在一道闸上，测试放行才交回；`computed` 数已开始的计算。 */
    function gated() {
        const clock = manualClock();
        const gates: (() => void)[] = [];
        const pushed: number[] = [];
        let computed = 0;
        const throttle = new PushThrottle<number>({
            clock,
            intervalMs: TREE_PUSH_MS,
            compute: () => {
                computed += 1;
                const value = computed;
                return new Promise<number>((resolve) => void gates.push(() => resolve(value)));
            },
            push: (value) => void pushed.push(value),
            failed: (error) => {
                throw error;
            },
        });
        return {clock, throttle, pushed, computed: () => computed, release: (index: number) => gates[index]!()};
    }

    test("立即重算并推送，取消在等的计时；之后到点也不再多算一次", async () => {
        const g = gated();
        g.throttle.trigger();
        g.throttle.triggerNow();
        expect(g.computed()).toBe(1);
        g.release(0);
        await until("推出", () => g.pushed.length === 1);
        g.clock.advance(TREE_PUSH_MS);
        // 第一次触发排的计时若没取消，上面的推进已经让它多算了一次：再 triggerNow 并放行，数总共算了几次。
        g.throttle.triggerNow();
        expect(g.computed()).toBe(2);
        g.release(1);
        await until("第二份", () => g.pushed.length === 2);
        expect(g.computed()).toBe(2);
    });

    test("正在算时又来 triggerNow，算完立刻再算一次、不等间隔；trigger 则要等间隔", async () => {
        const g = gated();
        g.throttle.triggerNow();
        g.throttle.triggerNow();
        expect(g.computed()).toBe(1);
        g.release(0);
        await until("立刻再算", () => g.computed() === 2);
        g.release(1);
        await until("两份都推出", () => g.pushed.length === 2);

        g.throttle.trigger();
        g.clock.advance(0);
        expect(g.computed()).toBe(2);
        g.clock.advance(TREE_PUSH_MS);
        expect(g.computed()).toBe(3);
        g.release(2);
        await until("第三份", () => g.pushed.length === 3);

        g.throttle.triggerNow();
        g.throttle.trigger();
        g.release(3);
        // 算的途中 trigger 只记一笔，要等间隔到点。
        await until("第四份", () => g.pushed.length === 4);
        expect(g.computed()).toBe(4);
        g.clock.advance(TREE_PUSH_MS);
        expect(g.computed()).toBe(5);
        g.release(4);
        await until("第五份", () => g.pushed.length === 5);
    });

    test("关闭之后不做事", () => {
        const g = gated();
        g.throttle.close();
        g.throttle.triggerNow();
        expect(g.computed()).toBe(0);
    });
});
