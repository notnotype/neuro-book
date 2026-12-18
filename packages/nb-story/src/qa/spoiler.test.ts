/**
 * 问答过程不剧透（docs/specs/story/qa.md 输出 43、防剧透；viewer.md 输出 42）在 nb-harness 新内核上的出站过滤：在线（`spoilerFilter`，
 * 内核给读者的帧与日志）与离线（`spoilerFilterEvents`，网页读存下的整份日志）是同一套规则。真实内核、真实书库与样例书，
 * 假的只有模型。在线的完整场景（含从中途读起）见验收门第 5 场景；这里测两种用法的一致、读者、增量与边角。
 */

import {afterAll, beforeAll, describe, expect, test} from "bun:test";
import type {DeltaFrame, LogEvent, OutboundContext} from "@notnotype/nb-harness/kernel/contracts";
import {createTestSession, type TestSession} from "@notnotype/nb-harness/kernel/testing";

import {openTestBook, type TestBook} from "../../testing/api";
import {openQuestion, QA_INITIAL, testToolsOf, type TestQuestion} from "../../testing/qa-kernel";
import {createPositionChannel, storyQaProfile} from "./story-qa.profile";
import {createVisibility, HIDDEN_VALUE, spoilerFilter, spoilerFilterEvents} from "./spoiler";

let book: TestBook;
beforeAll(async () => {
    book = await openTestBook("qa-spoiler-kernel");
});
afterAll(async () => {
    await book.close();
});

/** 夏桃桃第 60 章之后才出场：阅读位置 38.57 之前搜不到。 */
const LATER = "夏桃桃";
const INTERNAL = {kind: "session", id: "internal"} as const;

/** 一问：模型用位置之后的词搜索、查人物卡（结果回显对象名），带着位置之后的词思考，最后读原文交卷。 */
async function leakyRun(question: TestQuestion): Promise<{session: TestSession; user: LogEvent[]; raw: LogEvent[]; filter: ReturnType<typeof spoilerFilter>}> {
    const filter = spoilerFilter(createVisibility(question.state.book, question.reach));
    const session = await createTestSession({profile: storyQaProfile(createPositionChannel()), initial: QA_INITIAL, tools: testToolsOf(question.tools), outbound: filter});
    session.model.script(
        {thinking: `想想${LATER}`, tools: [{tool: "story.search", args: {query: LATER}}, {tool: "story.search", args: {query: "苏天晴"}}, {tool: "story.card", args: {entity: LATER}}]},
        {tools: [{tool: "story.read", args: {from: {chapter: 38, paragraph: 55}, to: {chapter: 38, paragraph: 55}}}]},
        {tools: [{tool: "story.answer", args: {conclusion: "结论", conclusionType: "推断", explanation: "说明", evidence: ["38.55"], coverage: "第 38 章"}}]},
    );
    await session.say("那个新角色是谁？");
    return {
        session,
        filter,
        user: (await session.raw.log({afterSeq: 0, limit: 2000})).events,
        raw: (await session.raw.as(INTERNAL).log({afterSeq: 0, limit: 2000})).events,
    };
}

describe("在线与离线", () => {
    test("对内核原样的整份日志做离线过滤，得到的与在线给用户的一模一样；位置之后的词一处都不剩", async () => {
        const question = await openQuestion(book);
        const {session, user, raw} = await leakyRun(question);
        await using _ = session;
        expect(JSON.stringify(raw)).toContain(LATER);
        expect(JSON.stringify(user)).not.toContain(LATER);

        const offline = await spoilerFilterEvents(createVisibility(question.state.book, question.reach), raw);
        expect(offline).toEqual(user);
        // 条数与次序不变；被换掉的是工具参数里的词，调用本身还在。
        expect(offline.map(event => event.seq)).toEqual(raw.map(event => event.seq));
        const calls = (offline.find(event => event.type === "assistant")!.data as {toolCalls: {args: {query?: string; entity?: string}}[]}).toolCalls;
        expect(calls.map(call => call.args.query ?? call.args.entity)).toEqual([HIDDEN_VALUE, "苏天晴", HIDDEN_VALUE]);
        // card 的结果回显了查的对象名：按这次调用实际执行的参数查到隐藏的词，换成省略号。
        const card = offline.find(event => event.type === "toolResult" && (event.data as {tool: string}).tool === "story.card")!;
        expect(JSON.stringify(card.data)).not.toContain(LATER);
    });

    test("读者不是用户（内部会话读到的）时原样：在线、离线都不改", async () => {
        const question = await openQuestion(book);
        const {session, raw, filter} = await leakyRun(question);
        await using _ = session;
        const visibility = createVisibility(question.state.book, question.reach);
        expect(await spoilerFilterEvents(visibility, raw, INTERNAL)).toEqual(raw);
        const context: OutboundContext = {sessionId: "x", toolCall: () => undefined};
        expect(await filter.event(raw[0]!, INTERNAL, context)).toBe(raw[0]!);
    });

    test("阅读位置在能到达的最后一段（没有可剧透的内容）：整份日志原样，思考块也留着（qa.md 输出 43）", async () => {
        const question = await openQuestion(book, {at: {chapter: 100}});
        const {session, raw} = await leakyRun(question);
        await using _ = session;
        const offline = await spoilerFilterEvents(createVisibility(question.state.book, question.reach), raw);
        expect(offline).toEqual(raw);
        expect(JSON.stringify(offline)).toContain(LATER);
    });
});

describe("流式增量", () => {
    const delta = (part: DeltaFrame["part"]): DeltaFrame => ({type: "delta", request: 1, purpose: "turn", n: 1, part, text: `${LATER}的片段`});
    const context = {sessionId: "x", toolCall: () => undefined, before: ""};

    test("思考与工具参数整类不推，文字照推；别的读者什么都推", async () => {
        const question = await openQuestion(book);
        const filter = spoilerFilter(createVisibility(question.state.book, question.reach));
        expect(await filter.delta!(delta("thinking"), {kind: "user"}, context)).toBeNull();
        expect(await filter.delta!(delta("toolArgs"), {kind: "user"}, context)).toBeNull();
        expect(await filter.delta!(delta("text"), {kind: "user"}, context)).toEqual(delta("text"));
        expect(await filter.delta!(delta("thinking"), INTERNAL, context)).toEqual(delta("thinking"));
    });

    test("阅读位置在书末时没有词要藏：思考与工具参数的增量照推（同旧版）", async () => {
        const question = await openQuestion(book, {at: {chapter: 100, paragraph: 94}});
        const visibility = createVisibility(question.state.book, question.reach);
        expect(visibility.bounded).toBe(false);
        const filter = spoilerFilter(visibility);
        expect(await filter.delta!(delta("thinking"), {kind: "user"}, context)).toEqual(delta("thinking"));
        expect(await filter.delta!(delta("toolArgs"), {kind: "user"}, context)).toEqual(delta("toolArgs"));
    });

    test("阅读位置在书末时，日志里的思考块留着；在中间时去掉", async () => {
        const thinking = {id: "e1", seq: 1, at: "2026-12-18T00:00:00.000Z", parent: null, scope: "path", kind: "log", type: "assistant", version: 1, source: {kind: "session"}, data: {request: 1, content: [{kind: "thinking", text: `想${LATER}`}, {kind: "text", text: "好"}], toolCalls: []}} as unknown as LogEvent;
        const atEnd = createVisibility((await openQuestion(book, {at: {chapter: 100, paragraph: 94}})).state.book, (await openQuestion(book, {at: {chapter: 100, paragraph: 94}})).reach);
        const middle = await openQuestion(book);
        const [kept] = await spoilerFilterEvents(atEnd, [thinking]);
        const [dropped] = await spoilerFilterEvents(createVisibility(middle.state.book, middle.reach), [thinking]);
        expect((kept!.data as {content: {kind: string}[]}).content.map(block => block.kind)).toEqual(["thinking", "text"]);
        expect((dropped!.data as {content: {kind: string}[]}).content.map(block => block.kind)).toEqual(["text"]);
    });
});

describe("模型失败时留下的半截内容", () => {
    test("modelFailed 里的思考块给用户看时去掉，文字块照旧", async () => {
        const question = await openQuestion(book);
        const filter = spoilerFilter(createVisibility(question.state.book, question.reach));
        const failed = {
            id: "e1", seq: 5, at: 0, parent: null, scope: "path", kind: "ctrl", type: "modelFailed", version: 1, source: "kernel",
            data: {request: 1, kind: "network", partial: [{kind: "thinking", text: `想${LATER}`}, {kind: "text", text: "半截回答"}]},
        } as unknown as LogEvent;
        const shown = await filter.event(failed, {kind: "user"}, {sessionId: "x", toolCall: () => undefined});
        expect((shown!.data as {partial: unknown[]}).partial).toEqual([{kind: "text", text: "半截回答"}]);
    });
});

describe("适配器随调用存的元数据", () => {
    test("参数被换掉的调用不带 provider（里面有拼参数时的原始 JSON）；没换过的原样", async () => {
        const question = await openQuestion(book);
        const visibility = createVisibility(question.state.book, question.reach);
        const call = (id: string, query: string) => ({id, tool: "story.search", args: {query}, provider: {partialArgs: JSON.stringify({query}), streamIndex: 0}});
        const assistant = {
            id: "e1", seq: 5, at: 0, parent: null, scope: "path", kind: "conv", type: "assistant", version: 1, source: "kernel",
            data: {request: 1, content: [], toolCalls: [call("c1", LATER), call("c2", "苏天晴")], stopReason: "tool"},
        } as unknown as LogEvent;
        const online = await spoilerFilter(visibility).event(assistant, {kind: "user"}, {sessionId: "x", toolCall: () => undefined});
        const [offline] = await spoilerFilterEvents(visibility, [assistant]);
        expect(offline).toEqual(online!);
        expect(JSON.stringify(online)).not.toContain(LATER);
        const calls = (online!.data as {toolCalls: unknown[]}).toolCalls;
        expect(calls[0]).toEqual({id: "c1", tool: "story.search", args: {query: HIDDEN_VALUE}});
        expect(calls[1]).toEqual(call("c2", "苏天晴"));
    });
});
