/**
 * nb-harness 新内核的验收门（w00032 t20 第 10 片）：用新内核（`@notnotype/nb-harness/kernel` 与 `/kernel/testing`）
 * 跑 nb-story 的 `story.qa` Profile 与 `answer` 收尾工具，用 nb-story 自己的工具、读原文账本、答案校验与防剧透，
 * 真实书库与 100 章样例书，只把模型换成脚本。五个场景：两轮、收尾、校验失败再交、中止、出站过滤防剧透。
 *
 * 最初（w00032 t20）这里自己写了一份 Profile、工具包装与出站过滤，证明新内核做得到；w00047 t01 第 1 片把它们搬进产品代码
 * （`src/qa/story-qa-kernel.profile.ts`、`tools.ts` 的 `storyQaTools`、`spoiler.ts` 的 `spoilerFilter`），这里改为调用产品里的
 * 那几份，场景与断言不变，所以仍是新内核上问答需求的验收门。
 */

import {afterAll, beforeAll, describe, expect, test} from "bun:test";
import type {LogEvent, SessionEnv} from "@notnotype/nb-harness/kernel";
import {createTestSession, type TestSession} from "@notnotype/nb-harness/kernel/testing";

import {openTestBook, type TestBook} from "../../testing/api";
import {openQuestion, QA_INITIAL, testToolsOf, type TestQuestion} from "../../testing/qa-kernel";
import {createPositionChannel, storyQaProfile} from "../../src/qa/story-qa-kernel.profile";
import {createVisibility, HIDDEN_VALUE, spoilerFilter} from "../../src/qa/spoiler";
import {ANSWER_TOOL_ID} from "../../src/qa/tools";

let book: TestBook;
beforeAll(async () => {
    book = await openTestBook("kernel-acceptance");
});
afterAll(async () => {
    await book.close();
});

const read = (from: object, to: object) => ({tool: "story.read", args: {from, to}});
const answer = (fields: Record<string, unknown> = {}) => ({tool: ANSWER_TOOL_ID, args: {conclusion: "结论", conclusionType: "推断", explanation: "说明", evidence: ["38.55"], coverage: "第 38 章", ...fields}});
const dataOf = <T = Record<string, unknown>>(events: readonly LogEvent[], type: string) => events.filter((event) => event.type === type).map((event) => event.data as T);

async function sessionFor(q: TestQuestion, extra: {outbound?: SessionEnv["outbound"]; hold?: Parameters<typeof testToolsOf>[1]} = {}): Promise<TestSession> {
    return createTestSession({profile: storyQaProfile(createPositionChannel()), initial: QA_INITIAL, tools: testToolsOf(q.tools, extra.hold), ...(extra.outbound === undefined ? {} : {outbound: extra.outbound})});
}

describe("nb-story 验收门：新内核写的 story.qa", () => {
    test("场景 1、2：两轮对话；读过原文后 answer 单独调用即收尾，运行以 finished 结束、结果是答案", async () => {
        const q = await openQuestion(book);
        await using session = await sessionFor(q);
        session.model.script({tools: [read({chapter: 38, paragraph: 55}, {chapter: 38, paragraph: 55})]}, {tools: [answer()]});
        const first = await session.say("苏天晴在第 38 章做了什么？");
        expect(first.result).toMatchObject({reason: "finished", stopReason: "finished", result: {via: "tool", tool: ANSWER_TOOL_ID, valid: true, value: {evidence: ["38.55"]}}});
        expect(q.state.answer).toMatchObject({conclusion: "结论"});
        expect(dataOf(first.events, "toolResult").map((data) => [data.tool, data.status, data.text])).toEqual([["story.read", "ok", expect.stringContaining("38.55")], [ANSWER_TOOL_ID, "ok", "已交卷"]]);
        expect(first.requests).toHaveLength(2);

        session.model.script("她答应和南嘉鱼交朋友。");
        const second = await session.say("那她后来和谁成了朋友？");
        expect(second.result).toMatchObject({reason: "completed", text: "她答应和南嘉鱼交朋友。"});
        // 第二轮的请求带着第一轮：读原文的调用、结果与交卷都在历史里。
        expect(second.requests[0]!.outline()).toEqual([
            "system: fixed:profile | fixed:profile | fixed:profile | fixed:profile | fixed:profile",
            "user: event:input",
            "assistant: call:story.read",
            "tool: event:toolResult",
            "assistant: call:story.answer",
            "tool: event:toolResult",
            "user: event:input",
        ]);
    });

    test("场景 3：出处没读过时 answer 被 nb-story 的校验退回（普通工具错误），模型读了原文再交，运行以 finished 结束", async () => {
        const q = await openQuestion(book);
        await using session = await sessionFor(q);
        session.model.script({tools: [answer({evidence: ["38.20"]})]}, {tools: [read({chapter: 38, paragraph: 20}, {chapter: 38, paragraph: 20})]}, {tools: [answer({evidence: ["38.20"]})]});
        const report = await session.say("第 38 章开头发生了什么？");
        const results = dataOf<{tool: string; status: string; text: string}>(report.events, "toolResult");
        expect(results[0]).toMatchObject({tool: ANSWER_TOOL_ID, status: "error"});
        expect(results[0]!.text).toContain("答案没有通过校验");
        expect(report.result).toMatchObject({reason: "finished", result: {value: {evidence: ["38.20"]}}});
        expect(report.requests).toHaveLength(3);
    });

    test("场景 4：查书时中止，运行以 aborted 收口；之后的提问照常", async () => {
        let started!: () => void;
        const running = new Promise<void>((resolve) => {
            started = resolve;
        });
        let release!: () => void;
        const until = new Promise<void>((resolve) => {
            release = resolve;
        });
        const q = await openQuestion(book);
        await using session = await sessionFor(q, {hold: {tool: "story.card", until, started}});
        session.model.script({tools: [{tool: "story.card", args: {entity: "苏天晴"}}]});
        const sent = await session.raw.send({commandId: "ask-1", input: {text: "苏天晴是谁？"}});
        if (!sent.ok || sent.value.runId === null) throw new Error("send did not start a run");
        await running;
        const aborting = session.raw.abort({commandId: "stop"});
        release();
        await aborting;
        expect((await session.raw.waitRun(sent.value.runId)).reason).toBe("aborted");
        session.model.script("她是狐狸。");
        expect((await session.say("简单说说？")).result).toMatchObject({reason: "completed", text: "她是狐狸。"});
    });

    test("场景 5：出站过滤用 nb-story 的防剧透：给人看的日志与流式增量里搜不到位置之后才出现的词，模型与存下的日志原样", async () => {
        const later = "夏桃桃";
        const q = await openQuestion(book);
        let visibility = createVisibility(q.state.book, q.reach);
        // 重启后过滤器的状态是新的：包一层，每次事件按当前的 visibility 过滤；产品的 spoilerFilter 自己走遍内容字段。
        const outbound: SessionEnv["outbound"] = {
            event: (event, reader, context) => spoilerFilter(visibility).event(event, reader, context),
            delta: (frame, reader, context) => spoilerFilter(visibility).delta!(frame, reader, context),
        };
        await using session = await sessionFor(q, {outbound});
        session.model.script(
            {thinking: `想想${later}`, tools: [{tool: "story.search", args: {query: later}}, {tool: "story.search", args: {query: "苏天晴"}}, {tool: "story.card", args: {entity: later}}]},
            {tools: [read({chapter: 38, paragraph: 55}, {chapter: 38, paragraph: 55})]},
            {tools: [answer()]},
        );
        const shown: string[] = [];
        const stop = session.raw.subscribe((frame) => {
            if (frame.type === "log" || frame.type === "delta") shown.push(JSON.stringify(frame));
        });
        // 另一个读者看到的增量是原样的：流式路径确实走到了，而且带着原词。
        const internalDeltas: string[] = [];
        const stopInternal = session.raw.as({kind: "session", id: "internal"}).subscribe((frame) => {
            if (frame.type === "delta") internalDeltas.push(frame.text);
        });
        const report = await session.say("那个新角色是谁？");
        expect(report.result.reason).toBe("finished");
        const forUser = (await session.raw.log({afterSeq: 0})).events;
        const userCalls = dataOf<{toolCalls: {args: {query?: string; entity?: string}}[]}>(forUser, "assistant")[0]!.toolCalls.map((call) => call.args.query ?? call.args.entity);
        expect(userCalls).toEqual([HIDDEN_VALUE, "苏天晴", HIDDEN_VALUE]);
        expect(JSON.stringify(forUser)).not.toContain(later);
        // 从中途读起、过滤器的状态是新的（重启之后）：card 的结果回显了查的对象名，照样查得到这次调用隐藏的词。
        visibility = createVisibility(q.state.book, q.reach);
        const cardResult = forUser.find((event) => event.type === "toolResult" && (event.data as {tool: string}).tool === "story.card")!;
        expect(JSON.stringify((await session.raw.log({afterSeq: cardResult.seq - 1, limit: 1})).events)).not.toContain(later);
        expect(JSON.stringify((await session.raw.as({kind: "session", id: "internal"}).log({afterSeq: cardResult.seq - 1, limit: 1})).events)).toContain(later);
        stop();
        stopInternal();
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(shown.join("")).not.toContain(later);
        expect(internalDeltas.join("")).toContain(later);
        // 模型看到的、日志本身没有被改：给另一个读者（父会话）看的是原样，下一次请求里还带着原词。
        const raw = (await session.raw.as({kind: "session", id: "internal"}).log({afterSeq: 0})).events;
        expect(JSON.stringify(raw)).toContain(later);
        expect(JSON.stringify(report.requests[1]!.raw.messages)).toContain(later);
    });
});
