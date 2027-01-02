/** 窗口里的工作流运行（docs/specs/workflow/host.md 的“窗口里的运行视图”）：真实服务端、真实远程链路，模型按脚本出字。 */

import {afterEach, describe, expect, it} from "bun:test";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import type {FlowDefinition} from "../shared/contracts";
import type {Reply} from "../testing/model";
import {streamed} from "../testing/model";
import {workflowWorld} from "../testing/world";
import {appendDelta, createRunsStore} from "./runs";
import {runsFace} from "./plugin";
import type {RunsStore} from "./runs";
import {createRunsUiSession} from "./runs-ui";

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

/** 先出几个字，然后一直等到被停下。 */
const typingThenHanging = (text: string): Reply => (request, signal, onDelta) => {
    onDelta({part: "text", text});
    return new Promise((resolve) => {
        const end = (): void => resolve({content: [], toolCalls: [], stopReason: "aborted", usage: {input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: 0, complete: false}, model: request.model});
        if (signal.aborted) end();
        else signal.addEventListener("abort", end, {once: true});
    });
};

const flow: FlowDefinition = {
    id: "test.writer.note",
    version: 1,
    title: {"zh-CN": "写一条笔记", "en-US": "Write a note"},
    defaultDurability: "durable",
    phases: {},
    asks: {},
    steps: {
        draft: {
            kind: "model",
            label: "起草",
            run: async (input, ctx) => {
                const reply = await ctx.generate({role: "main", system: "s", user: JSON.stringify(input), maxTokens: 512, stream: {channel: "prose"}});
                await ctx.putSnapshot({snapshotId: `${ctx.run}:v0`, parentSnapshotId: null, round: 0, label: "v0", content: reply.text, contentHash: `h-${String(reply.text.length)}`, gatePassed: true, status: "ready", metadata: {from: "draft"}});
                return {length: reply.text.length};
            },
        },
    },
    run: async (run, input) => run.step("draft", input),
};

/** 清单与增量都按注入的时钟攒着推：边等边推进。 */
const until = (world: Awaited<ReturnType<typeof workflowWorld>>, name: string, check: () => boolean): Promise<unknown> => waitUntil(name, async () => {
    await world.clock.advance(200);
    return check();
});

async function scene(): Promise<{readonly streams: {open: number; opened: number}; readonly world: Awaited<ReturnType<typeof workflowWorld>>; readonly store: RunsStore; readonly refused: string[]; start(id: string): Promise<string>; readonly stopWindow: () => void; disconnect(): void; reconnect(): Promise<void>}> {
    const world = await workflowWorld(await createTestTmpRoot("nbook-workflow", "runs"));
    cleanups.push(() => world.close());
    const {flows} = await world.owner("writer");
    flows.register(flow);
    const page = await world.window("w1");
    const ending = new AbortController();
    cleanups.push(() => ending.abort());
    const refused: string[] = [];
    let commands = 0;
    const streams = {open: 0, opened: 0};
    const {stream} = page.runs.events;
    const subscribe: typeof stream.subscribe = async (...args) => {
        const result = await stream.subscribe(...args);
        if (!result.ok) return result;
        streams.open += 1;
        streams.opened += 1;
        return {...result, value: {...result.value, release: () => {
            streams.open -= 1;
            result.value.release();
        }}};
    };
    const remote = {...page.runs, list: page.runs.list, events: {...page.runs.events, stream: {...stream, subscribe}}} as typeof page.runs;
    const store = createRunsStore({remote, project: "P", signal: ending.signal, commandId: () => `c${String(commands += 1)}`, refused: (action) => refused.push(action), report: () => undefined});
    return {
        streams, world, store, refused, stopWindow: () => ending.abort(), disconnect: page.disconnect, reconnect: page.reconnect,
        start: async (id) => {
            const started = await flows.start({flow: flow.id, project: "book", requestId: id, concurrencyKey: id, input: {id}});
            if (!started.ok) throw new Error(started.detail);
            return started.value.run;
        },
    };
}

describe("正在写的文字", () => {
    const delta = (streamId: string, offsetBytes: number, text: string) => ({runId: "r", stepKey: "s", streamId, channel: "prose", round: 0, offsetBytes, text}) as unknown as Parameters<typeof appendDelta>[1];

    it("按字节位置接上；中文一个字三个字节也对得上", () => {
        const first = appendDelta(undefined, delta("a", 0, "渡口"));
        expect(appendDelta(first, delta("a", 6, "落雨"))).toMatchObject({text: "渡口落雨", headless: false});
    });

    it("漏了一截或换了一次请求，从这一截重新开始，不把两段硬拼在一起", () => {
        const first = appendDelta(undefined, delta("a", 0, "渡口"));
        expect(appendDelta(first, delta("a", 12, "灯灭"))).toMatchObject({text: "灯灭", headless: true});
        expect(appendDelta(first, delta("b", 0, "重写"))).toMatchObject({text: "重写", headless: false});
    });
});

describe("Spec workflow.host 窗口里的运行视图", () => {
    it("跟踪一次运行：图与正在写的字跟着变；停下后清单与句柄都是停下，接着做能写完并读到整份候选", async () => {
        const {world, store, start} = await scene();
        world.model.queue(typingThenHanging("雨是在戌时"));
        const run = await start("one");
        const handle = store.track(run);
        await until(world, "运行读到了、有节点在跑", () => handle.state.value === "ready" && handle.graph.value?.nodes.some((node) => node.status === "running") === true);
        await until(world, "模型写的字到了", () => [...handle.live.value.values()].some((live) => live.text === "雨是在戌时"));
        await until(world, "清单里它在跑", () => store.runs.value.find((item) => item.run === run)?.state === "running");
        expect(handle.summary.value?.title).toEqual({"zh-CN": "写一条笔记", "en-US": "Write a note"});

        await handle.stop();
        expect(handle.summary.value?.state).toBe("paused");
        expect(handle.stopping.value).toBe(false);
        await until(world, "清单里它停下了", () => store.runs.value.find((item) => item.run === run)?.state === "paused");

        const long = "落雨。".repeat(60_000);
        world.model.queue(streamed([long]));
        await handle.resume();
        await until(world, "接着做，写完了", () => handle.summary.value?.state === "completed");
        const text = await handle.text(`${run}:v0`);
        if (!text.ok) throw new Error(text.detail);
        expect(text.value.text === long).toBe(true);
        expect(text.value.metadata).toEqual({from: "draft"});
        const picked = await handle.select(`${run}:v0`);
        expect(picked).toMatchObject({ok: true, value: {snapshotId: `${run}:v0`}});
        // 再选同一份不算错：交回原来的凭据。
        expect(await handle.select(`${run}:v0`)).toEqual(picked);
    });

    it("输出 21：写到很长时断线，断着又写了一截，连回来是从头到此刻的整段，接着写也接得上", async () => {
        const {world, store, start, disconnect, reconnect} = await scene();
        const opened = Promise.withResolvers<(text: string) => void>();
        world.model.queue((request, signal, onDelta, meta) => {
            opened.resolve((text) => onDelta({part: "text", text}));
            return typingThenHanging("")(request, signal, () => undefined, meta);
        });
        const run = await start("link");
        const handle = store.track(run);
        const type = await opened.promise;
        let written = "";
        // 一句一帧，远超环形缓冲留的帧数。
        const write = async (sentences: number): Promise<void> => {
            for (let index = 0; index < sentences; index += 1) {
                const text = `第${String(written.length)}字。`;
                written += text;
                type(text);
                await world.clock.advance(100);
            }
        };
        const live = (of: typeof handle) => [...of.live.value.values()].at(0);
        await write(10);
        await until(world, "断线前的字到了", () => live(handle)?.text === written);
        disconnect();
        await write(300);
        await reconnect();
        await until(world, "断着写的也补回来了", () => live(handle)?.text === written);
        await write(3);
        await until(world, "接着写的也到了", () => live(handle)?.text === written);
        expect(live(handle)?.headless).toBe(false);
        await handle.stop();
    });

    it("两处跟踪同一次运行共用一份数据；一处放开，另一处照常收到变化", async () => {
        const {world, store, start} = await scene();
        world.model.queue(typingThenHanging("一"));
        const run = await start("two");
        const [first, second] = [store.track(run), store.track(run)];
        await until(world, "第二处读到了", () => second.state.value === "ready");
        first.release();
        first.release();
        await second.stop();
        await until(world, "图上没有在走的节点", () => second.graph.value !== null && second.graph.value.activeNodeIds.length === 0);
        expect(second.summary.value?.state).toBe("paused");
    });

    it("停下的运行放开它的推送、图与摘要还在；接着做时重新接上，跟到写完再放开", async () => {
        const {world, store, streams, start} = await scene();
        world.model.queue(typingThenHanging("一"));
        const run = await start("rest");
        const handle = store.track(run);
        await until(world, "在跑，接着推送", () => handle.state.value === "ready" && handle.graph.value?.status === "running");
        expect(streams).toEqual({open: 1, opened: 1});
        await handle.stop();
        await until(world, "停下后放开", () => streams.open === 0);
        expect(handle.summary.value?.state).toBe("paused");
        expect(handle.graph.value?.nodes.length).toBeGreaterThan(0);

        world.model.queue(streamed(["写完了"]));
        await handle.resume();
        await until(world, "写完了", () => handle.summary.value?.state === "completed" && handle.graph.value?.status === "completed");
        await until(world, "写完后放开", () => streams.open === 0);
        expect(streams.opened).toBeGreaterThan(1);
        handle.release();
        expect(streams.open).toBe(0);
    });

    it("写完放开推送以后再采用：打开着的图跟着写“已采用”，不为此重新接上推送", async () => {
        const {world, store, streams, start} = await scene();
        world.model.queue(streamed(["写完了"]));
        const run = await start("adopt");
        const handle = store.track(run);
        await until(world, "写完并放开", () => handle.summary.value?.state === "completed" && handle.graph.value?.status === "completed" && streams.opened > 0 && streams.open === 0);
        const terminal = () => handle.graph.value?.nodes.find((node) => node.kind === "terminal");
        expect(terminal()?.label).not.toContain("已采用");
        const {opened} = streams;

        expect(await handle.select(`${run}:v0`)).toMatchObject({ok: true});
        await until(world, "图上写着采用了哪一稿", () => terminal()?.label === "已采用 v0");
        expect(handle.graph.value?.edges.some((edge) => edge.label === "已采纳")).toBe(true);
        expect(handle.summary.value?.selectedSnapshotId).toBe(`${run}:v0`);
        expect(streams).toEqual({open: 0, opened});
    });

    it("不是这部作品的运行写没有；写完的运行接着做不了，告诉用户一次", async () => {
        const {world, store, refused, start} = await scene();
        const missing = store.track("nope");
        await until(world, "这次运行不存在", () => missing.state.value === "missing");
        world.model.queue(streamed(["写完了"]));
        const handle = store.track(await start("three"));
        await until(world, "写完了", () => handle.summary.value?.state === "completed");
        await handle.resume();
        expect(refused).toEqual(["resume"]);
        expect(handle.summary.value?.state).toBe("completed");
    });

    it("没有绑定作品的窗口：清单一直为空，跟踪哪次都写没有", async () => {
        const {world} = await scene();
        const page = await world.window("w2");
        const store = createRunsStore({remote: page.runs, project: null, signal: new AbortController().signal, commandId: () => "c", refused: () => undefined, report: () => undefined});
        expect(store.track("any").state.value).toBe("missing");
        expect(store.runs.value).toEqual([]);
    });
});

describe("流程的主人往视图里放自己的东西", () => {
    it("只能给自己的流程放；撤下后视图不再有它", async () => {
        const {store} = await scene();
        const session = createRunsUiSession({store, bound: true});
        const opened: Array<string | null> = [];
        const service = session.serviceFor("test.writer", async (run, node) => void opened.push(run, node));
        const parts = {artifact: {}};
        const withdraw = service.contribute(["test.writer.note"], parts);
        expect(session.partsOf("test.writer.note")).toBe(parts);
        expect(session.partsOf("test.other.note")).toBeNull();
        expect(() => service.contribute(["test.other.note"], parts)).toThrow("test.other.note");
        withdraw();
        expect(session.partsOf("test.writer.note")).toBeNull();
        await service.open("run-1");
        expect(opened).toEqual(["run-1", null]);
    });
});

describe("右栏“更多”与底部入口条页签角标（docs/specs/ui/workbench-layout.md 输出 47、50）", () => {
    it("停着等用户的才算等处理并给待裁角标；在跑的给运行中角标；都没有时不写", () => {
        expect(runsFace([{state: "running"}, {state: "waiting"}, {state: "waiting"}, {state: "completed"}])).toMatchObject({
            waiting: 2,
            detail: {key: "views.runs.both", params: {running: 1, waiting: 2}},
            stripBadge: {text: {key: "views.runs.stripWaiting", params: {waiting: 2}}, tone: "warn"},
        });
        expect(runsFace([{state: "waiting"}])).toMatchObject({
            waiting: 1,
            detail: {key: "views.runs.waiting"},
            stripBadge: {text: {key: "views.runs.stripWaiting", params: {waiting: 1}}, tone: "warn"},
        });
        const running = runsFace([{state: "running"}]);
        expect(running).toMatchObject({
            detail: {key: "views.runs.running"},
            stripBadge: {text: {key: "views.runs.stripRunning", params: {running: 1}}, tone: "info"},
        });
        expect(running.waiting).toBeUndefined();
        expect(runsFace([{state: "completed"}])).toEqual({});
    });
});
