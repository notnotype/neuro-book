/**
 * 问答工具的新内核形状（docs/specs/story/qa.md 输出 3 到 8）：与旧 `storyQaPlugin` 同一组工具、同样的参数 schema 与执行逻辑，
 * 声明换成内核的 `ToolDeclaration`。真实书库与 100 章样例书；两轮、收尾、校验退回、中止在内核里的整段行为见验收门
 * （tests/kernel-acceptance），这里测声明的形状与单个工具的结果。
 */

import {afterAll, beforeAll, describe, expect, test} from "bun:test";

import {openQuestion} from "../../testing/qa-kernel";
import {openTestBook, type TestBook} from "../../testing/api";
import {ANSWER_TOOL_ID, QUERY_TOOL_IDS, storyQaPlugin} from "./tools";

let book: TestBook;
beforeAll(async () => {
    book = await openTestBook("qa-tools-kernel");
});
afterAll(async () => {
    await book.close();
});

const ANSWER = {conclusion: "结论", conclusionType: "推断", explanation: "说明", evidence: ["38.55"], coverage: "第 38 章"};

describe("声明", () => {
    test("结构化对话：查询工具加 answer；交给模型的名字是旧的 name，answer 是收尾工具，全部只读", async () => {
        const {tools} = await openQuestion(book);
        const ids = tools.declarations.map(declaration => declaration.id);
        expect(ids).toEqual([...QUERY_TOOL_IDS, ANSWER_TOOL_ID]);
        expect(tools.declarations.map(declaration => declaration.providerName)).toEqual([...QUERY_TOOL_IDS, ANSWER_TOOL_ID].map(id => id.slice("story.".length)));
        expect(tools.declarations.filter(declaration => declaration.finish).map(declaration => declaration.id)).toEqual([ANSWER_TOOL_ID]);
        expect(new Set(tools.declarations.map(declaration => declaration.effect))).toEqual(new Set(["read"]));
        // read 改账本，同一条消息里的几次要依次执行；其余查询并发；answer 单独调用。
        const concurrency = Object.fromEntries(tools.declarations.map(declaration => [declaration.id, declaration.concurrency]));
        expect(concurrency["story.read"]).toBe("exclusive");
        expect(concurrency["story.card"]).toBe("shared");
        expect(concurrency[ANSWER_TOOL_ID]).toBe("exclusive");
    });

    test("Markdown 对话没有 answer；书关掉数值时没有 ledger、track，没有秘密时没有 knows", async () => {
        const markdown = await openQuestion(book, {answer: "markdown"});
        expect(markdown.tools.declarations.map(declaration => declaration.id)).not.toContain(ANSWER_TOOL_ID);
        const plain = await openQuestion(book, {features: {ledger: false, secrets: false}});
        const ids = plain.tools.declarations.map(declaration => declaration.id);
        expect(ids).not.toContain("story.ledger");
        expect(ids).not.toContain("story.track");
        expect(ids).not.toContain("story.knows");
        expect(ids).toContain("story.read");
    });

    test("参数 schema、说明与旧插件的声明逐个相同：一份实现，两种形状", async () => {
        const {state, reach, tools} = await openQuestion(book);
        const legacy = storyQaPlugin(state, reach.features, "structured").tools ?? [];
        expect(legacy.map(tool => tool.declaration.id)).toEqual(tools.declarations.map(declaration => declaration.id));
        for (const [index, {declaration}] of legacy.entries()) {
            const kernel = tools.declarations[index]!;
            expect(kernel.parameters).toEqual(declaration.parameters as never);
            expect(kernel.description).toBe(declaration.description ?? "");
            expect(kernel.providerName).toBe(declaration.name ?? declaration.id);
            expect(kernel.concurrency).toBe(declaration.concurrency ?? "exclusive");
            expect(kernel.finish).toBe(declaration.finish === true);
        }
    });

    test("没有声明过的工具 id 要实现：抛错", async () => {
        const {tools} = await openQuestion(book, {answer: "markdown"});
        expect(() => tools.create(ANSWER_TOOL_ID)).toThrow("story.answer");
    });
});

describe("执行", () => {
    const context = undefined as never;

    test("read 读原文：结果是“章.段 正文”，账本记下读过的段", async () => {
        const {state, tools} = await openQuestion(book);
        const result = await tools.create("story.read").execute({from: {chapter: 38, paragraph: 55}, to: {chapter: 38, paragraph: 55}}, context);
        expect(result).toMatchObject({status: "ok", text: expect.stringContaining("38.55")});
        expect(state.ledger.snapshot()).toEqual([[38, 55, 55]]);
    });

    test("查询失败是普通工具错误（status error），文字交给模型改参数；参数里写 at 被明确拒绝", async () => {
        const {tools} = await openQuestion(book);
        const missing = await tools.create("story.card").execute({entity: "不存在的人物名"}, context);
        expect(missing).toMatchObject({status: "error", text: expect.stringContaining("查询失败")});
        const fixed = await tools.create("story.info").execute({at: "1"}, context);
        expect(fixed).toMatchObject({status: "error", text: expect.stringContaining("不能写 book 或 at")});
    });

    test("answer：出处没读过时被退回（error，逐条写问题），读过之后通过、答案记在状态里", async () => {
        const {state, tools} = await openQuestion(book);
        const answer = tools.create(ANSWER_TOOL_ID);
        const rejected = await answer.execute({...ANSWER, evidence: ["38.20"]}, context);
        expect(rejected).toMatchObject({status: "error", text: expect.stringContaining("答案没有通过校验")});
        expect(state.answer).toBeNull();
        await tools.create("story.read").execute({from: {chapter: 38, paragraph: 55}, to: {chapter: 38, paragraph: 55}}, context);
        expect(await answer.execute(ANSWER, context)).toMatchObject({status: "ok", text: "已交卷"});
        expect(state.answer).toMatchObject({conclusion: "结论"});
    });
});
