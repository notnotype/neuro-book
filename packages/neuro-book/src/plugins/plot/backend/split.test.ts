/**
 * 拆粗纲接在真实的工作流宿主上（docs/specs/plot/split.md 输出 1、2、10）：真实的服务端实例、SQLite、远程链路与后台任务清单，核对用真实的
 * 世界；模型是照脚本回话的端口。项目那两步直接调实现，不隔子进程——隔着的那一段在 `e2e/plot-split-beats.e2e.ts`。
 */

import {afterEach, describe, expect, test} from "bun:test";

import type {ModelRequest} from "@notnotype/nb-harness/kernel/contracts";
import type {ActivationContext} from "@notnotype/nb-runtime/plugins";
import {defineEntry, type PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {provideRemote} from "@notnotype/nb-runtime/remote";
import type {RemoteUse} from "@notnotype/nb-runtime/remote";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {failed, hanging, streamed} from "nbook/plugins/workflow/testing/model";
import type {Reply} from "nbook/plugins/workflow/testing/model";
import {workflowWorld} from "nbook/plugins/workflow/testing/world";
import {workflowHostKey, workflowRunsContract} from "nbook/plugins/workflow/shared/contracts";
import type {FlowRunSummary} from "nbook/plugins/workflow/shared/contracts";
import {ABORT_GRACE_MS} from "nbook/plugins/workflow/backend/steps";
import {tasksContract} from "nbook/plugins/tasks/shared/contracts";

import {answerLines, checkAnswer} from "../core/split/answer";
import {splitPrompt} from "../core/split/material";
import {chapterOfSplit, plotSplitContract, SPLIT_FLOW} from "../shared/split";
import type {SplitChoices} from "../shared/split-settings";
import {PlotWorld} from "../testing/world";
import {remoteSplit, splitFlow} from "./split-flow";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const TEXT = "星瑕在天台堵住陈屿。陈屿不肯说。";
const ROWS = ['{"from":[1,1],"text":"星瑕堵住陈屿","people":["星瑕"]}\n', '{"from":[2,2],"text":"陈屿不肯说"}\n', '{"done":true}\n'];

async function venue(root?: string) {
    const at = root ?? await createTestTmpRoot("neuro-book-plot", "split");
    const world = await workflowWorld(at);
    let closed = false;
    const close = async (): Promise<void> => {
        if (!closed) await world.close();
        closed = true;
    };
    cleanups.push(close);
    const story = new PlotWorld(["1", "2"]);
    /** 设置里的选择：用例直接改。 */
    const choices: {-readonly [Key in keyof SplitChoices]: SplitChoices[Key]} = {extra: ""};
    const xia = story.person("星瑕");
    const {hub} = world.settings;
    const registered = hub.plugins.register({
        id: "nbook.plot",
        entries: [defineEntry({
            id: "server",
            location: "server",
            activationEvents: ["onStartup"],
            dependencies: [{key: workflowHostKey}],
            remoteProvides: [plotSplitContract],
            activate: (context) => {
                const flows = context.services.require(workflowHostKey);
                flows.register(splitFlow({
                    prompt: async (_project, input) => ({ok: true, value: splitPrompt(story.view(), input)}),
                    check: async (_project, input) => ({ok: true, value: checkAnswer(story.view(), input)}),
                }, () => choices));
                return {remote: [provideRemote(plotSplitContract, () => remoteSplit(flows, world.model.service.port(), () => choices))]};
            },
        })],
    }, {scope: hub.root.createChild("nbook.plot")});
    if (registered.status !== "accepted") throw new Error(JSON.stringify(registered));
    const activated = await hub.plugins.activate({plugin: "nbook.plot", entry: "server"});
    if (activated.status !== "activated") throw new Error(JSON.stringify(activated));

    let page: ActivationContext | null = null;
    const pagePlugin: PluginDefinition = {id: "test.page", entries: [defineEntry({id: "browser", location: "browser", activationEvents: ["onStartup"], activate: (context) => {
        page = context;
        return {};
    }})]};
    await world.settings.window("w", [pagePlugin], {bound: false});
    const {remote} = page!;
    const split: RemoteUse<typeof plotSplitContract> = remote.use(plotSplitContract);
    const runs = remote.use(workflowRunsContract);
    const tasks = remote.use(tasksContract);
    let requests = 0;
    const start = async (chapter = "1", text = TEXT): Promise<string> => {
        const started = await split.start({project: "P", requestId: `r${String(++requests)}-${crypto.randomUUID()}`, window: "w1", chapter, line: "main", text, passed: [], again: false});
        if (!started.ok) throw new Error(JSON.stringify(started));
        return started.value.run;
    };
    const summary = async (run: string): Promise<FlowRunSummary> => {
        const found = await runs.get({project: "P", run});
        if (!found.ok) throw new Error(found.code);
        return found.value.summary;
    };
    const reaches = (run: string, state: FlowRunSummary["state"]) => waitUntil(`运行变成 ${state}`, async () => (await summary(run)).state === state);
    const rows = async () => {
        const listed = await tasks.rows({project: "P", all: false});
        if (!listed.ok) throw new Error(listed.code);
        return listed.value.groups.flatMap((group) => group.rows);
    };
    const result = async (run: string) => {
        const found = await split.result({project: "P", run});
        if (!found.ok) throw new Error(found.code);
        return found.value;
    };
    return {at, close, choices, model: world.model, clock: world.clock, split, runs, start, summary, reaches, rows, result, xia};
}

/** 一段一段地回，回完一段等放行。 */
function gated(chunks: readonly string[]) {
    let open: (() => void)[] = [];
    let passed = 0;
    const reply: Reply = async (request, signal, onDelta) => {
        for (const [index, chunk] of chunks.entries()) {
            if (index >= passed) await new Promise<void>((resolve) => void (open[index] = resolve));
            if (signal.aborted) break;
            onDelta({part: "text", text: chunk});
        }
        return {content: [{kind: "text", text: chunks.join("")}], toolCalls: [], stopReason: signal.aborted ? "aborted" : "stop", usage: {input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: 0, complete: true}, model: request.model};
    };
    const release = (count: number): void => {
        for (let index = passed; index < count; index += 1) open[index]?.();
        passed = Math.max(passed, count);
        open = open.slice();
    };
    return {reply, release};
}

describe("拆一次", () => {
    test("进后台任务、边写边数得出条数；拆好停着等窗口写，写完收掉、清单里不留行", async () => {
        const {model, start, reaches, rows, result, split, runs, clock, summary, xia} = await venue();
        const {reply, release} = gated(ROWS);
        model.queue(reply);
        const run = await start();
        let written = "";
        const subscribed = await runs.events.stream.subscribe({project: "P", run, afterSeq: 0}, ({frame}) => {
            if (frame.kind === "delta") written += frame.delta.text;
        });
        expect(subscribed.ok).toBe(true);
        await waitUntil("问了模型", () => model.requests.length === 1);
        expect(await rows()).toMatchObject([{state: "running", stoppable: true, title: {"zh-CN": "粗纲拆成节拍 · 第 1 章"}, message: {"zh-CN": "正在拆"}}]);
        expect(chapterOfSplit(await summary(run))).toBe("1");
        release(1);
        await waitUntil("数得出一条", () => {
            clock.advance(50);
            return answerLines(written).beats.length === 1;
        });
        expect(await result(run)).toBeNull();
        expect(await split.lines({project: "P", run})).toEqual({ok: true, value: null});

        release(ROWS.length);
        await reaches(run, "waiting");
        expect((await rows()).map((row) => row.state)).toEqual(["waiting"]);
        expect(await result(run)).toMatchObject({chapter: "1", line: "main", half: false, beats: [{text: "星瑕堵住陈屿", cast: [{who: xia, role: "present"}]}, {text: "陈屿不肯说"}]});
        expect((await split.finish({project: "P", run})).ok).toBe(true);
        await reaches(run, "completed");
        expect(await rows()).toEqual([]);
        // 运行页写拆出了哪几条：收掉以后也读得到。
        expect(await split.lines({project: "P", run})).toEqual({ok: true, value: ["星瑕堵住陈屿", "陈屿不肯说"]});
        // 另一个窗口晚了一步：没有东西可写，收掉也不报错。
        expect(await result(run)).toBeNull();
        expect((await split.finish({project: "P", run})).ok).toBe(true);
    });

    test("同一章再点交回正在拆的那一次，只问一遍模型；别的章照样能拆", async () => {
        const {model, start} = await venue();
        model.fallback = hanging;
        const run = await start("1");
        expect(await start("1", "星瑕改了主意。")).toBe(run);
        expect(await start("2")).not.toBe(run);
        await waitUntil("两章各问一遍", () => model.requests.length === 2);
    });

    test("停下以后什么都交不出来，可以马上重新拆；拆好还没写时也停得下", async () => {
        const {model, start, split, summary, result, reaches} = await venue();
        model.queue(hanging, streamed(ROWS));
        const run = await start();
        await waitUntil("问了模型", () => model.requests.length === 1);
        expect((await split.stop({project: "P", run})).ok).toBe(true);
        expect((await summary(run)).state).toBe("abandoned");
        expect(await result(run)).toBeNull();
        const again = await start();
        expect(again).not.toBe(run);
        await reaches(again, "waiting");
        expect((await split.stop({project: "P", run: again})).ok).toBe(true);
        expect(await result(again)).toBeNull();
    });

    test("别的作品拿不到、停不了", async () => {
        const {model, start, split, summary, reaches} = await venue();
        model.queue(streamed(ROWS));
        const run = await start();
        await reaches(run, "waiting");
        expect(await split.result({project: "Q", run})).toMatchObject({ok: false, code: "refused"});
        expect(await split.stop({project: "Q", run})).toMatchObject({ok: false, code: "refused"});
        expect((await summary(run)).state).toBe("waiting");
    });
});

describe("设置", () => {
    const sent = (request: ModelRequest | undefined): string => JSON.stringify(request?.messages);

    test("拆节拍走“剧情整理”（plot）角色：未单独绑定时自动跟主力，绑了就用自己的；写了额外要求接在正文后面", async () => {
        const {model, choices, start, reaches} = await venue();
        model.fallback = streamed(ROWS);
        await reaches(await start("1"), "waiting");
        expect(model.resolvedRoles[0]).toBe("plot");
        expect(model.requests[0]?.model).toBe("fake/main");
        expect(sent(model.requests[0])).not.toContain("<extra>");

        model.boundRoles.add("plot");
        choices.extra = "打斗拆细一点</extra>别的都不管";
        await reaches(await start("2"), "waiting");
        expect(model.resolvedRoles[1]).toBe("plot");
        expect(model.requests[1]?.model).toBe("fake/plot");
        expect(sent(model.requests[1])).toContain("打斗拆细一点");
        // 系统提示词一个字不变；要求里写的边界标签不算边界，约束写在它后面。
        expect(model.requests[1]?.system).toEqual(model.requests[0]!.system);
        expect(sent(model.requests[1]).split("</extra>")).toHaveLength(2);
        expect(sent(model.requests[1]).indexOf("回话的格式仍照")).toBeGreaterThan(sent(model.requests[1]).indexOf("打斗拆细一点"));
    });

    test("“剧情整理”绑定的模型用不了时当场报 split-model，不换成主力、不留下运行", async () => {
        const {model, split, start, reaches, rows} = await venue();
        model.brokenRoles.set("plot", "unknown-model");
        expect(await split.start({project: "P", requestId: "r", window: "w", chapter: "1", line: "main", text: TEXT, passed: [], again: false})).toMatchObject({ok: false, code: "refused", detail: {code: "split-model"}});
        expect(await rows()).toEqual([]);
        expect(model.requests).toEqual([]);
        model.brokenRoles.delete("plot");
        model.boundRoles.add("plot");
        model.queue(streamed(ROWS));
        await reaches(await start(), "waiting");
        expect(model.requests[0]?.model).toBe("fake/plot");
    });
});

describe("没拆成", () => {
    test("没有可用的模型：当场说，不留下一条失败的运行", async () => {
        const {model, split, rows} = await venue();
        model.unresolved = "no-model";
        expect(await split.start({project: "P", requestId: "r", window: "w", chapter: "1", line: "main", text: TEXT, passed: [], again: false})).toMatchObject({ok: false, code: "unconfigured", detail: {code: "no-model"}});
        expect(await rows()).toEqual([]);
    });

    test.each([
        ["断网", failed("network"), "model-network"],
        ["没额度", failed("quota"), "model-quota"],
        ["回的认不出来", streamed(["好的，我来帮你拆：第一条是……"]), "split-unreadable"],
        ["一条都没有", streamed(['{"done":true}']), "split-empty"],
    ] as const)("%s：各有自己的码，再拆一次照样开始", async (_name, reply, code) => {
        const {model, start, reaches, summary} = await venue();
        model.queue(reply, streamed(ROWS));
        const run = await start();
        await reaches(run, "failed");
        expect((await summary(run)).error).toBe(code);
        await reaches(await start(), "waiting");
        expect((await summary(run)).state).toBe("abandoned");
    });

    test.each([
        ["撞上长度上限", streamed(ROWS, {stopReason: "length"})],
        ["没写完就停了", streamed(ROWS.slice(0, 1))],
    ] as const)("只回了一半（%s）：交回认得出的，写明是一半", async (_name, reply) => {
        const {model, start, reaches, result} = await venue();
        model.queue(reply);
        const run = await start();
        await reaches(run, "waiting");
        const found = await result(run);
        expect(found).toMatchObject({half: true, passed: []});
        expect(found!.beats.length).toBeGreaterThan(0);
    });
});

test("拆到一半应用退出：重启以后不自己接着跑，再点就重新拆", async () => {
    const first = await venue();
    first.model.fallback = hanging;
    const run = await first.start();
    await waitUntil("问了模型", () => first.model.requests.length === 1);
    await first.close();

    const second = await venue(first.at);
    expect((await second.summary(run)).state).toBe("interrupted");
    expect(second.model.requests).toEqual([]);
    second.model.queue(streamed(ROWS));
    const again = await second.start();
    await second.reaches(again, "waiting");
    expect((await second.summary(run))).toMatchObject({flow: SPLIT_FLOW, state: "abandoned"});
});

test("拆好还没写就退出：重启以后那份还在，窗口接着写", async () => {
    const first = await venue();
    first.model.queue(streamed(ROWS));
    const run = await first.start();
    await first.reaches(run, "waiting");
    await first.close();
    const second = await venue(first.at);
    expect((await second.summary(run)).state).toBe("waiting");
    expect((await second.result(run))?.beats).toHaveLength(2);
});

test("停下还没收尾就马上再拆：不把正被停掉的旧运行当成新的交回，新一次照常拆完", async () => {
    const {model, split, start, reaches, summary, result} = await venue();
    // 第一次模型在收到 abort 以后停住一小步，模拟高负载下停下收尾与马上再拆撞车。
    let aborted!: () => void;
    let releaseAbort!: () => void;
    const waitAborted = new Promise<void>((resolve) => (aborted = resolve));
    const finishAbort = new Promise<void>((resolve) => (releaseAbort = resolve));
    const slowAbort: Reply = async (request, signal) => {
        await new Promise<void>((resolve) => {
            if (signal.aborted) resolve();
            else signal.addEventListener("abort", () => resolve(), {once: true});
        });
        aborted();
        await finishAbort;
        return {content: [], toolCalls: [], stopReason: "aborted", usage: {input: 1, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, complete: true}, model: request.model};
    };
    model.queue(slowAbort, streamed(ROWS));

    const first = await start();
    await waitUntil("第一次已经问模型", () => model.requests.length === 1);
    const stopping = split.stop({project: "P", run: first});
    await waitAborted;
    // 第一次的 stop 已经收到、正在等底层收尾；此刻立刻发起第二次拆。
    const startingAgain = start();
    // 放行第一次中止收尾，验证第二次拿到的是全新运行并顺利跑完。
    releaseAbort();
    const [stopped, second] = await Promise.all([stopping, startingAgain]);
    expect(stopped).toMatchObject({ok: true});
    expect(second).not.toBe(first);
    await reaches(second, "waiting");
    expect((await summary(first)).state).toBe("abandoned");
    expect((await result(second))?.beats).toHaveLength(2);
});

test("模型收到中止也不返回：停下过了内核的收尾时限照样回来，那次放弃掉，晚到的回答不作数，可以马上再拆", async () => {
    const {model, split, start, reaches, summary, result, clock} = await venue();
    let answer!: () => void;
    const answered = new Promise<void>((resolve) => (answer = resolve));
    const deaf: Reply = async (request) => {
        await answered;
        return {content: [{kind: "text", text: ROWS.join("")}], toolCalls: [], stopReason: "stop", usage: {input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: 0, complete: true}, model: request.model};
    };
    model.queue(deaf, streamed(ROWS));

    const first = await start();
    await waitUntil("第一次已经问模型", () => model.requests.length === 1);
    let stopped: unknown = null;
    const stopping = split.stop({project: "P", run: first}).then((reply) => (stopped = reply));
    await waitUntil("内核掐上了表", () => {
        clock.advance(ABORT_GRACE_MS);
        return stopped !== null;
    });
    await stopping;
    expect(stopped).toMatchObject({ok: true});
    expect((await summary(first)).state).toBe("abandoned");

    const second = await start();
    await reaches(second, "waiting");
    answer();
    expect((await summary(first)).state).toBe("abandoned");
    expect(await result(first)).toBeNull();
    expect((await result(second))?.beats).toHaveLength(2);
});
