/**
 * 问答转录与分轮：真实内核写出的事件（引擎问几轮，`testing/qa-web-samples.ts` 收下服务端交给网页的那一份）经
 * `createQaTranscript` 与 `composeMessages` 合成页面看到的消息。断言：整份日志按各轮的 `logFrom` 分到各轮、位置提醒、
 * 出处复查、出错与停止的块落在自己那一轮、运行中帧到日志事件落定、重连时同样的事件不重复，适配器认得全部事件。
 */

import {afterAll, beforeAll, describe, expect, test} from "bun:test";

import type {LogEvent} from "@notnotype/nb-harness/kernel/contracts";
import type {MessageView} from "@notnotype/nb-agent-ui";

import {openTestBook, type TestBook} from "../../../testing/api";
import {answerCall, call} from "../../../testing/qa";
import {recordConversation, type RecordedConversation} from "../../../testing/qa-web-samples";
import {createQaTranscript, type QaTranscript} from "./turn-transcripts";
import {composeMessages, createMessageCache, questionId, type TurnInfo} from "./turns";

const AT = "2026-10-23T08:00:00.000Z";
const P = {chapter: 38, paragraph: 57};
const read = (paragraph: number) => call("read", {from: {chapter: 38, paragraph}, to: {chapter: 38, paragraph}});

let book: TestBook;
/** 结构化作答、第二问带新位置的文字回复。 */
let withPosition: RecordedConversation;
/** Markdown 作答：第一次回复里有没读过的出处，复查后改对。 */
let rechecked: RecordedConversation;
/** 第二轮在模型开口前被停止。 */
let stopped: RecordedConversation;
/** 第二轮模型请求失败。 */
let failed: RecordedConversation;
/** 全读对话的第一轮。 */
let fullRead: RecordedConversation;

beforeAll(async () => {
    book = await openTestBook("web-qa-transcripts");
    withPosition = await recordConversation(book, [
        {question: "测试问题", steps: [[read(55)], [answerCall()]], input: {at: P}},
        {question: "第二问", steps: ["第二轮的回复"], input: {at: {chapter: 30}}},
    ]);
    rechecked = await recordConversation(book, [{question: "她是谁", steps: [[read(55)], "她是地狱猫（38.55、38.56）。", [read(56)], "她是地狱猫（38.55、38.56），核对过了。"], input: {at: P, answer: "markdown"}}]);
    const controller = new AbortController();
    stopped = await recordConversation(book, [
        {question: "第一问", steps: ["第一答"], input: {at: P}},
        {question: "第二问", steps: [{reply: {hold: true, text: "不会到这里"}, before: () => controller.abort()}], input: {signal: controller.signal}},
    ]);
    failed = await recordConversation(book, [
        {question: "第一问", steps: ["第一答"], input: {at: P}},
        {question: "第二问", steps: [{fail: "provider", message: "上游断开", retryable: false}]},
    ]);
    fullRead = await recordConversation(book, [{question: "这一章讲了什么", steps: [[answerCall({evidence: ["1.1"]})]], input: {at: P, mode: "full"}}]);
});

afterAll(async () => {
    await book.close();
});

function transcriptOf(events: readonly LogEvent[]): QaTranscript {
    const transcript = createQaTranscript();
    for (const event of events) transcript.applyEvent(event);
    return transcript;
}

const turnInfos = (conversation: RecordedConversation): TurnInfo[] => conversation.turns.map(turn => ({question: turn.question, logFrom: turn.logFrom, startedAt: AT}));

/** 页面看到的消息：记录各轮加上整份日志。 */
function composed(conversation: RecordedConversation, transcript: QaTranscript = transcriptOf(conversation.events), running: TurnInfo & {logFrom: number} | null = null, turns = turnInfos(conversation)): MessageView[] {
    return composeMessages(transcript.messages(), {conversationId: "c", turns, running, seqOf: transcript.seqOf, replyChecks: transcript.replyChecks()}, createMessageCache());
}

const shown = (messages: readonly MessageView[]) =>
    messages.map(message => {
        if (message.kind === "user") return `问:${(message.blocks[0] as {text: string}).text}${message.delivery === "pending" ? "（待）" : ""}`;
        if (message.kind === "assistant") return `答:${message.text}(${message.status}${message.toolCalls.length === 0 ? "" : `:${message.toolCalls.map(item => item.name).join("+")}`})`;
        if (message.kind === "system") return `系统:${typeof message.label === "string" ? message.label : "?"}`;
        return message.kind;
    });

describe("整份日志按各轮的 logFrom 分轮", () => {
    test("结构化作答加续问带新位置：每轮一条提问（id 固定），位置提醒是第二轮的第一条、留在提问前面，适配器认得全部事件", () => {
        expect(withPosition.turns.map(turn => turn.logFrom)).toEqual([1, withPosition.turns[1]!.logFrom]);
        const transcript = transcriptOf(withPosition.events);
        expect(transcript.problems()).toEqual([]);
        const messages = composed(withPosition, transcript);
        expect(shown(messages)).toEqual(["问:测试问题", "答:(done:read)", "答:(done:answer)", "系统:系统提醒", "问:第二问", "答:第二轮的回复(done)"]);
        // 日志里的提问换成固定的 id；位置提醒不被当成提问或复查。
        expect(messages.filter(message => message.kind === "user").map(message => message.id)).toEqual([questionId("c", 1), questionId("c", 2)]);
        expect(messages.filter(message => message.kind === "system")).toHaveLength(1);
    });

    test("一轮的消息按 seq 查得到来源事件；复查输入登记它的 payload.check", () => {
        const transcript = transcriptOf(withPosition.events);
        const input = withPosition.events.find(event => event.type === "input")!;
        expect(transcript.seqOf(input.id)).toBe(input.seq);
        expect(transcript.seqOf("live-1")).toBeNull();
        expect(transcript.replyChecks().size).toBe(0);

        const check = rechecked.events.filter(event => event.type === "input").map(event => [event.seq, (event.data as {payload?: {check?: string[]}}).payload?.check]);
        expect(check).toEqual([[expect.any(Number), undefined], [expect.any(Number), ["38.56"]]]);
        const second = rechecked.events.filter(event => event.type === "input")[1]!;
        expect([...transcriptOf(rechecked.events).replyChecks()]).toEqual([[second.id, ["38.56"]]]);
    });

    test("出处复查：第二次输入换成过程里的一行，不开新的一轮；没读过的出处取自它的 payload.check", () => {
        const transcript = transcriptOf(rechecked.events);
        expect(transcript.problems()).toEqual([]);
        const messages = composed(rechecked, transcript);
        expect(shown(messages)).toEqual(["问:她是谁", "答:(done:read)", "答:她是地狱猫（38.55、38.56）。(done)", "系统:出处检查", "答:(done:read)", "答:她是地狱猫（38.55、38.56），核对过了。(done)"]);
        expect(messages.filter(message => message.kind === "user")).toHaveLength(1);
        expect(messages.find(message => message.kind === "system")).toMatchObject({source: "reminder", text: "38.56 没读过，已让模型重写"});
    });

    test("第二轮在模型开口前被停止：第一轮的回复不被改成已停止，已停止那一条在第二轮里", () => {
        const transcript = transcriptOf(stopped.events);
        expect(transcript.problems()).toEqual([]);
        expect(shown(composed(stopped, transcript))).toEqual(["问:第一问", "答:第一答(done)", "问:第二问", "答:(stopped)"]);
    });

    test("第二轮模型请求失败：错误块在第二轮里，第一轮的回复不变", () => {
        const transcript = transcriptOf(failed.events);
        expect(transcript.problems()).toEqual([]);
        expect(shown(composed(failed, transcript))).toEqual(["问:第一问", "答:第一答(done)", "问:第二问", "error"]);
    });

    test("全读对话的第一轮：后端已缩短提问的文字，网页原样显示", () => {
        const input = fullRead.events.find(event => event.type === "input")!;
        const text = (input.data as {text: string}).text;
        expect(text).toContain("这一章讲了什么");
        expect(text.length).toBeLessThan(200);
        const messages = composed(fullRead);
        expect(messages[0]).toMatchObject({kind: "user", blocks: [{kind: "text", text}]});
    });

    test("记录没有 logFrom（不是新内核写的）：不分轮，原样交出", () => {
        const transcript = transcriptOf(stopped.events);
        const turns = stopped.turns.map(turn => ({question: turn.question, startedAt: AT}));
        expect(composed(stopped, transcript, null, turns)).toEqual([...transcript.messages()]);
    });
});

describe("运行中", () => {
    /** 第二轮运行中送出的批，按发生顺序喂给转录；`until` 为批的个数。 */
    function replayed(until: number) {
        const turn = withPosition.turns[1]!;
        const transcript = transcriptOf(withPosition.turns[0]!.events);
        for (const batch of turn.batches.slice(0, until)) {
            if ("events" in batch) for (const event of batch.events) transcript.applyEvent(event);
            else transcript.applyFrame(batch.frame);
        }
        return transcript;
    }
    const running = (): TurnInfo & {logFrom: number} => ({question: "第二问", logFrom: withPosition.turns[1]!.logFrom, startedAt: AT});
    const firstDelta = () => withPosition.turns[1]!.batches.findIndex(batch => "frame" in batch && batch.frame.type === "delta");

    test("增量帧画正在生成的那条，属于运行中的这一轮；日志事件落定后换成正式的回复，与整份日志合成的一样", () => {
        const midway = replayed(firstDelta() + 1);
        expect(shown(composed(withPosition, midway, running(), [turnInfos(withPosition)[0]!]))).toEqual(["问:测试问题", "答:(done:read)", "答:(done:answer)", "系统:系统提醒", "问:第二问", "答:第二轮(streaming)"]);

        const settled = replayed(withPosition.turns[1]!.batches.length);
        expect(settled.problems()).toEqual([]);
        expect(composed(withPosition, settled, running(), [turnInfos(withPosition)[0]!])).toEqual(composed(withPosition));
    });

    test("提问还没写进日志时先放乐观的提问；位置提醒先到时提问排在它后面", () => {
        const transcript = transcriptOf(withPosition.turns[0]!.events);
        const turn = withPosition.turns[1]!;
        const first = turn.batches[0] as {events: readonly LogEvent[]};
        expect(first.events[0]!.type).toBe("story.qa/position");
        for (const event of first.events) transcript.applyEvent(event);
        expect(shown(composed(withPosition, transcript, running(), [turnInfos(withPosition)[0]!]))).toEqual(["问:测试问题", "答:(done:read)", "答:(done:answer)", "系统:系统提醒", "问:第二问（待）"]);
    });

    test("重连后同一个运行的快照再带一遍已收到的事件：消息不重复，已画的消息数组与对象不变；增量帧重新从 1 编号", () => {
        const all = withPosition.events;
        const transcript = transcriptOf(all);
        const before = transcript.messages();
        for (const event of all) transcript.applyEvent(event);
        expect(transcript.messages()).toBe(before);
        expect(shown(composed(withPosition, transcript))).toEqual(shown(composed(withPosition)));

        // 运行中重连：快照从这一轮的起点再带一遍，再接着往下走。
        const turn = withPosition.turns[1]!;
        const live = replayed(firstDelta() + 1);
        const seen = live.messages();
        const received = turn.batches.slice(0, firstDelta() + 1).flatMap(batch => ("events" in batch ? batch.events : []));
        for (const event of received) live.applyEvent(event);
        expect(live.messages()).toBe(seen);
    });
});
