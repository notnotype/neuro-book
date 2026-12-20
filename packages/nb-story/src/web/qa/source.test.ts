/**
 * 问答页的数据源：记录与运行怎么接、看着运行结束后重读、断线按退避重连且不闪也不重复、基于旧记录的运行不接、换对话后旧的
 * 回调不再生效。客户端是按合同（contract.ts 的 `qa.get` 与 `QaFrame`）写的替身；日志事件与不进日志的帧是真实内核写的
 * （`testing/qa-web-samples.ts`：引擎问几轮，收下服务端交给网页的那一份）；真实的服务与推送见 src/server/qa.test.ts，
 * 页面里的整条链路见 e2e。
 */

import {afterAll, beforeAll, describe, expect, test} from "bun:test";

import type {LogEvent} from "@notnotype/nb-harness/kernel/contracts";

import {openTestBook, type TestBook} from "../../../testing/api";
import {recordConversation, type Batch, type RecordedConversation} from "../../../testing/qa-web-samples";
import {QA_FIRST_TURN_RUNNING, QA_FIRST_TURN_UNSAVED, type QaFrame, type QaRecordView, type QaRunView, type ViewerResult} from "../../contract/contract";
import {StoryCallError, type QaSubscriber, type StoryClient} from "../host/client";
import {createQaSource, retryDelay, type QaSourceState} from "./source";

const AT = "2026-10-23T08:00:00.000Z";
const P = {chapter: 38, paragraph: 57};

let book: TestBook;
/** 两轮文字对话；第二轮是追问。 */
let two: RecordedConversation;
/** 第二轮在模型开口前被停止。 */
let stoppedEarly: RecordedConversation;

beforeAll(async () => {
    book = await openTestBook("web-qa-source");
    two = await recordConversation(book, [
        {question: "第一问", steps: ["第一答"], input: {at: P}},
        {question: "追问", steps: ["追答"]},
    ]);
    const controller = new AbortController();
    stoppedEarly = await recordConversation(book, [
        {question: "第一问", steps: ["第一答"], input: {at: P}},
        {question: "第二问", steps: [{reply: {hold: true, text: "不会到这里"}, before: () => controller.abort()}], input: {signal: controller.signal}},
    ]);
});

afterAll(async () => {
    await book.close();
});

const turn = (question: string, logFrom: number) => ({question, status: "answered" as const, answer: null, reply: {text: "答", truncated: false, unverifiedRefs: []}, error: null, chaptersRead: [], rejections: 0, usage: {input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: null, complete: true}, ms: 1, model: "m", startedAt: AT, logFrom});
const record = (turns: QaRecordView["turns"]): QaRecordView => ({id: "c", at: {chapter: 38, paragraph: 57}, mode: "graph", answer: "markdown", maxChapters: 20, turns, startedAt: AT});
const run = (fields: Partial<QaRunView> = {}): QaRunView => ({runId: "r1", conversation: "c", turn: 2, baseTurns: 1, baseChanges: 0, logFrom: 4, question: "追问", at: {chapter: 38, paragraph: 57}, mode: "graph", model: "test/m", startedAt: AT, state: "running", result: null, saved: null, ...fields});

type Got = ViewerResult<"qa.get">;
/** 第一轮已保存、没有运行时 `qa.get` 给的东西。 */
const got = (fields: Partial<Got> = {}): Got => ({record: record([turn("第一问", 1)]), log: {ok: true, events: two.turns[0]!.events}, continuable: {ok: true}, run: null, ...fields});
/** 两轮都保存后的 `qa.get`。 */
const savedBoth = (): Got => got({record: record([turn("第一问", 1), turn("追问", two.turns[1]!.logFrom)]), log: {ok: true, events: two.events}});
/** 追问这一轮运行中、结束并保存。 */
const secondRun = (fields: Partial<QaRunView> = {}) => run({logFrom: two.turns[1]!.logFrom, ...fields});
const savedRun = () => secondRun({state: "ended", saved: {ok: true}});
/** 运行中送出的一批：日志事件是 `log` 帧，不进日志的帧是 `frame` 帧。 */
const frameOf = (batch: Batch, runId = "r1"): QaFrame => ("events" in batch ? {type: "log", runId, events: batch.events} : {type: "frame", runId, frame: batch.frame});

function harness(gets: (Got | Error)[]) {
    const subscribers: {subscriber: QaSubscriber; closed: boolean}[] = [];
    const timers: {ms: number; run: () => void; cancelled: boolean}[] = [];
    const states: QaSourceState[] = [];
    let gets_ = 0;
    const client: StoryClient = {
        async call(method) {
            if (method !== "qa.get") throw new Error(`不该调用 ${method}`);
            gets_ += 1;
            const next = gets.shift();
            if (next === undefined) throw new Error("qa.get 的脚本用完了");
            if (next instanceof Error) throw next;
            return next as never;
        },
        subscribe(_book, _conversation, subscriber) {
            const item = {subscriber, closed: false};
            subscribers.push(item);
            return {close: () => void (item.closed = true)};
        },
    };
    const source = createQaSource({
        client,
        book: "fox",
        conversation: "c",
        onChange: state => states.push(state),
        // 帧合并同步做：测试按帧断言。
        schedule: flush => flush(),
        setTimer: (run, ms) => {
            const timer = {ms, run, cancelled: false};
            timers.push(timer);
            return () => void (timer.cancelled = true);
        },
    });
    const settle = () => new Promise(resolve => setTimeout(resolve, 0));
    const send = (frame: QaFrame) => subscribers.at(-1)!.subscriber.frame(frame);
    return {source, subscribers, timers, states, settle, send, gets: () => gets_};
}

const texts = (state: QaSourceState) => state.messages.map(message => (message.kind === "user" ? `问:${(message.blocks[0] as {text: string}).text}${message.delivery === "pending" ? "（待）" : ""}` : message.kind === "assistant" ? `答:${message.text}${message.status === "streaming" ? "(streaming)" : ""}` : message.kind));

describe("记录与运行", () => {
    test("没有运行：只按记录与日志显示，不订阅", async () => {
        const h = harness([got()]);
        await h.settle();
        expect(h.source.state()).toMatchObject({phase: "ready", detached: false, logProblem: null});
        expect(texts(h.source.state())).toEqual(["问:第一问", "答:第一答"]);
        expect(h.subscribers).toHaveLength(0);
    });

    test("运行中：订阅，先放乐观的提问，日志事件与增量帧到了接在记录后面；看着它结束就重读、不再订阅", async () => {
        const h = harness([got({run: secondRun()}), {...savedBoth(), run: savedRun()}]);
        await h.settle();
        expect(h.subscribers).toHaveLength(1);
        expect(texts(h.source.state())).toEqual(["问:第一问", "答:第一答", "问:追问（待）"]);

        const batches = two.turns[1]!.batches;
        const delta = batches.findIndex(batch => "frame" in batch && batch.frame.type === "delta");
        h.send({type: "snapshot", run: secondRun(), events: []});
        for (const batch of batches.slice(0, delta + 1)) h.send(frameOf(batch));
        // 提问写进日志后，乐观的那条换成真的（id 不变）；正在生成的半截文字接在后面。
        expect(texts(h.source.state())).toEqual(["问:第一问", "答:第一答", "问:追问", "答:追(streaming)"]);
        expect(h.source.state().messages.map(message => message.id)).toContain("q:c:2");
        // 别的运行的帧不算。
        h.send({type: "log", runId: "r0", events: [{...two.events.at(-1)!, seq: 99}]});
        expect(texts(h.source.state())).toHaveLength(4);
        for (const batch of batches.slice(delta + 1)) h.send(frameOf(batch));
        expect(texts(h.source.state())).toEqual(["问:第一问", "答:第一答", "问:追问", "答:追答"]);

        h.send({type: "ended", run: savedRun()});
        h.subscribers[0]!.subscriber.end("closed");
        await h.settle();
        expect(h.gets()).toBe(2);
        expect(texts(h.source.state())).toEqual(["问:第一问", "答:第一答", "问:追问", "答:追答"]);
        expect(h.subscribers).toHaveLength(1);
    });

    test("读的时候在跑、订阅时已经结束并保存：重读一次，之后不再订阅；重读到的运行已保存就不再管它", async () => {
        const h = harness([got({run: secondRun()}), {...savedBoth(), run: savedRun()}]);
        await h.settle();
        h.send({type: "snapshot", run: savedRun(), events: []});
        h.subscribers[0]!.subscriber.end("closed");
        await h.settle();
        expect(h.gets()).toBe(2);
        expect(h.subscribers).toHaveLength(1);
        expect(texts(h.source.state())).toEqual(["问:第一问", "答:第一答", "问:追问", "答:追答"]);
    });

    test("看着它结束并保存、重读回来之前：这一轮照样接在记录后面，提问 id 不变", async () => {
        // 重读的 qa.get 还没回（脚本里只有第一次的结果，第二次会抛错，但检查在它之前）。
        const h = harness([got({run: secondRun()})]);
        await h.settle();
        h.send({type: "snapshot", run: secondRun(), events: two.turns[1]!.events});
        const ids = () => h.source.state().messages.map(message => message.id);
        const before = ids();
        expect(before).toContain("q:c:2");
        h.send({type: "ended", run: savedRun()});
        expect(ids()).toEqual(before);
    });

    test("首轮运行中读到的“还在运行”：看着它结束并保存，重读回来之前就不再说不能续问（issue 269）", async () => {
        const first = run({turn: 1, baseTurns: 0, logFrom: 1, question: "第一问"});
        // 重读的 qa.get 没有回（脚本里只有第一次的结果）：横幅与输入框此刻看到的就是 ended 帧之后的状态。
        const h = harness([got({record: null, log: {ok: true, events: []}, continuable: {ok: false, reason: QA_FIRST_TURN_RUNNING}, run: first})]);
        await h.settle();
        expect(h.source.state().continuable).toEqual({ok: false, reason: QA_FIRST_TURN_RUNNING});
        h.send({type: "snapshot", run: first, events: []});
        h.send({type: "ended", run: {...first, state: "ended", saved: {ok: true}}});
        expect(h.source.state().continuable).toEqual({ok: true});
    });

    test("首轮运行中读到的“还在运行”：看着它结束但没保存，换成没保存的原因", async () => {
        const first = run({turn: 1, baseTurns: 0, logFrom: 1, question: "第一问"});
        const h = harness([got({record: null, log: {ok: true, events: []}, continuable: {ok: false, reason: QA_FIRST_TURN_RUNNING}, run: first})]);
        await h.settle();
        h.send({type: "snapshot", run: first, events: []});
        h.send({type: "ended", run: {...first, state: "ended", saved: {ok: false, reason: "write_failed", message: "磁盘满"}}});
        expect(h.source.state().continuable).toEqual({ok: false, reason: QA_FIRST_TURN_UNSAVED});
    });

    test("追问结束：已有记录的对话本来就能续问，结束帧不改 continuable", async () => {
        const h = harness([got({run: secondRun()})]);
        await h.settle();
        h.send({type: "snapshot", run: secondRun(), events: []});
        h.send({type: "ended", run: secondRun({state: "ended", saved: {ok: false, reason: "write_failed", message: "磁盘满"}})});
        expect(h.source.state().continuable).toEqual({ok: true});
    });

    test("运行基于较早的记录（命令行先保存了一轮）：不接进来，标为 detached", async () => {
        const h = harness([got({record: record([turn("第一问", 1), turn("命令行的", two.turns[1]!.logFrom)]), run: secondRun({baseTurns: 1})})]);
        await h.settle();
        expect(h.source.state().detached).toBe(true);
        expect(h.subscribers).toHaveLength(0);
    });

    test("运行开始后位置被别处改了（轮数没变，位置改动次数变了）：不接进来，标为 detached", async () => {
        const h = harness([got({record: {...record([turn("第一问", 1)]), currentAt: {chapter: 20, paragraph: 3}, positionChanges: 1}, run: secondRun({baseChanges: 0})})]);
        await h.settle();
        expect(h.source.state().detached).toBe(true);
        expect(h.subscribers).toHaveLength(0);
    });

    test("结束了但没保存的首轮：没有记录，订阅一次拿它的事件显示", async () => {
        const ended = run({turn: 1, baseTurns: 0, logFrom: 1, question: "第一问", state: "ended", saved: {ok: false, reason: "write_failed", message: "磁盘满"}});
        const h = harness([got({record: null, log: {ok: true, events: []}, continuable: {ok: false, reason: "第一轮没有保存，不能续问"}, run: ended})]);
        await h.settle();
        expect(h.source.state().detached).toBe(false);
        h.send({type: "snapshot", run: ended, events: two.turns[0]!.events});
        h.subscribers[0]!.subscriber.end("closed");
        await h.settle();
        expect(texts(h.source.state())).toEqual(["问:第一问", "答:第一答"]);
        expect(h.gets()).toBe(1);
    });

    test("第二轮开始后模型开口前就停了：第一轮的回复不被改成已停止，第二轮单独显示", async () => {
        const stoppedTurn = {...turn("第二问", stoppedEarly.turns[1]!.logFrom), status: "interrupted" as const, reply: null};
        const h = harness([got({record: record([turn("第一问", 1), stoppedTurn]), log: {ok: true, events: stoppedEarly.events}})]);
        await h.settle();
        expect(h.source.state().messages.map(message => [message.kind, message.kind === "assistant" ? message.status : ""])).toEqual([["user", ""], ["assistant", "done"], ["user", ""], ["assistant", "stopped"]]);
    });

    test("日志读不成：只按记录显示", async () => {
        const h = harness([got({log: {ok: false, problem: "会话日志不在了"}, continuable: {ok: false, reason: "会话日志不在了"}})]);
        await h.settle();
        expect(h.source.state().logProblem).toBe("会话日志不在了");
        expect(h.source.state().messages.map(message => message.kind)).toEqual(["user", "assistant"]);
    });
});

describe("断线与换对话", () => {
    /** 追问运行的前半段：快照里已有的事件（到提问写进日志为止）。 */
    const early = (): LogEvent[] => two.turns[1]!.events.filter(event => event.seq <= two.turns[1]!.events.find(item => item.type === "input")!.seq);

    test("推送断开：按 1、2、4… 秒退避重连；同一个运行还在跑就沿用原来的转录，已画的消息对象不变，重复的事件不重复画", async () => {
        const h = harness([got({run: secondRun()}), new StoryCallError({code: "network", message: "offline"}), got({run: secondRun()})]);
        await h.settle();
        h.send({type: "snapshot", run: secondRun(), events: early()});
        const before = h.source.state().messages;
        expect(texts(h.source.state())).toEqual(["问:第一问", "答:第一答", "问:追问"]);
        h.subscribers[0]!.subscriber.end("dropped");
        expect(h.timers.map(timer => timer.ms)).toEqual([1000]);
        h.timers[0]!.run();
        await h.settle();
        // 重读也连不上：再等更久。
        expect(h.timers.map(timer => timer.ms)).toEqual([1000, 2000]);
        h.timers[1]!.run();
        await h.settle();
        expect(h.subscribers).toHaveLength(2);
        // 新的快照从这一轮的起点再带一遍，其中已经收到的部分不再画第二遍。
        h.send({type: "snapshot", run: secondRun(), events: two.turns[1]!.events});
        const after = h.source.state().messages;
        expect(after.slice(0, before.length).every((message, index) => message === before[index])).toBe(true);
        expect(texts(h.source.state())).toEqual(["问:第一问", "答:第一答", "问:追问", "答:追答"]);
        expect([0, 1, 2, 3, 4, 5].map(retryDelay)).toEqual([1000, 2000, 4000, 8000, 15000, 15000]);
    });

    test("正在生成时断线重连：增量帧从 1 重新编号，半截文字清掉重来，不拼成两遍", async () => {
        const h = harness([got({run: secondRun()}), got({run: secondRun()})]);
        await h.settle();
        const batches = two.turns[1]!.batches;
        const deltas = batches.flatMap(batch => ("frame" in batch && batch.frame.type === "delta" ? [batch.frame] : []));
        h.send({type: "snapshot", run: secondRun(), events: early()});
        h.send({type: "frame", runId: "r1", frame: deltas[0]!});
        expect(texts(h.source.state()).at(-1)).toBe("答:追(streaming)");
        h.subscribers[0]!.subscriber.end("dropped");
        h.timers[0]!.run();
        await h.settle();
        h.send({type: "snapshot", run: secondRun(), events: early()});
        h.send({type: "frame", runId: "r1", frame: deltas[0]!});
        h.send({type: "frame", runId: "r1", frame: deltas[1]!});
        expect(texts(h.source.state()).at(-1)).toBe("答:追答(streaming)");
    });

    test("推送一连上就断（qa.get 照常成功）：重连间隔照样 1、2、4 秒变长；收到快照才清零", async () => {
        const h = harness([got({run: secondRun()}), got({run: secondRun()}), got({run: secondRun()}), got({run: secondRun()})]);
        await h.settle();
        for (let round = 0; round < 3; round += 1) {
            h.subscribers.at(-1)!.subscriber.end("dropped");
            h.timers.at(-1)!.run();
            await h.settle();
        }
        expect(h.timers.map(timer => timer.ms)).toEqual([1000, 2000, 4000]);
        h.send({type: "snapshot", run: secondRun(), events: []});
        h.subscribers.at(-1)!.subscriber.end("dropped");
        expect(h.timers.at(-1)!.ms).toBe(1000);
    });

    test("dispose 之后，晚到的读取结果与帧都不再生效", async () => {
        const h = harness([got({run: secondRun()})]);
        await h.settle();
        const seen = h.states.length;
        h.source.dispose();
        expect(h.subscribers[0]!.closed).toBe(true);
        h.send({type: "log", runId: "r1", events: early()});
        h.subscribers[0]!.subscriber.end("dropped");
        expect(h.states).toHaveLength(seen);
        expect(h.timers).toHaveLength(0);
    });

    test("对话读不到（被删了）：给出失败的码", async () => {
        const h = harness([new StoryCallError({code: "qa_record_not_found", message: "No QA record c"})]);
        await h.settle();
        expect(h.source.state()).toMatchObject({phase: "failed", error: {code: "qa_record_not_found"}});
    });
});
