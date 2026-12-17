/**
 * 新内核的 `story.qa` Profile（docs/specs/story/qa.md 输出 1、9、41）：系统提示词与版本 4 逐字相同；位置事件经内核写入后
 * 显示成“系统提醒”、模型下一轮看到提醒原文；出处复查的输入能带 `payload.check`。都经 `createTestSession` 跑真内核，
 * 假的只有模型。
 */

import {describe, expect, test} from "bun:test";
import {renderProfile} from "@notnotype/nb-profile";
import type {AnyProfile, LogEvent, RequestBlock} from "@notnotype/nb-harness/kernel/contracts";
import {createTestSession, type TestSession} from "@notnotype/nb-harness/kernel/testing";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {positionReminder} from "./engine";
import oldProfile from "./story-qa.profile";
import {createPositionChannel, STORY_QA_POSITION_EVENT, STORY_QA_PROFILE_ID, STORY_QA_PROFILE_VERSION, storyQaProfile, type StoryQaPositionData} from "./story-qa-kernel.profile";

type Initial = Parameters<typeof oldProfile.context>[0]["initial"];

const base = {title: "我的狐狸女友是魔法少女", at: "38.57", mode: "graph", maxChapters: 3, answer: "structured"} satisfies Initial;

/** 版本 4 渲染出的系统提示词：每个 `<System>` 一段。 */
function legacySystem(initial: Initial): string[] {
    const node = oldProfile.context({initial, tools: new Set(), history: []});
    return [...renderProfile(node, {history: [], tools: new Set()}).systemPrompt];
}

/** 新 Profile 经内核渲染、交给模型的系统块（第一次请求）。 */
async function kernelSystem(initial: Initial): Promise<string[]> {
    await using session = await createTestSession({profile: storyQaProfile(createPositionChannel()), initial});
    session.model.script("好");
    await session.say("问题");
    return session.requests[0]!.raw.system.map(block => (block.kind === "text" ? block.text : `<${block.kind}>`));
}

describe("系统提示词与版本 4 逐字相同", () => {
    const cases: [string, Initial][] = [
        ["图当目录、结构化作答", base],
        ["图当目录、Markdown 作答", {...base, answer: "markdown"}],
        ["图当目录、这本书不记数值", {...base, ledger: false}],
        ["图当目录、这本书记数值（显式写 true）", {...base, ledger: true}],
        ["全读、结构化作答", {...base, mode: "full", maxChapters: null}],
        ["全读、Markdown 作答、位置停在章末", {...base, mode: "full", maxChapters: null, answer: "markdown", at: "38.100"}],
    ];
    test.each(cases)("%s", async (_name, initial) => {
        const expected = legacySystem(initial);
        expect(expected).toHaveLength(5);
        expect(await kernelSystem(initial)).toEqual(expected);
    });

    test("初始输入按版本 4 的字段校验：缺 answer 的建不起会话", async () => {
        const {answer: _answer, ...incomplete} = base;
        await expect(createTestSession({profile: storyQaProfile(createPositionChannel()), initial: incomplete})).rejects.toThrow("createTestSession failed");
    });
});

describe("Profile 的身份", () => {
    test("同一个工厂每次交回的 Profile，id 与版本都是 story.qa 与 5", () => {
        const [one, other] = [storyQaProfile(createPositionChannel()), storyQaProfile(createPositionChannel())] as [AnyProfile, AnyProfile];
        expect([one.id, one.version]).toEqual([STORY_QA_PROFILE_ID, STORY_QA_PROFILE_VERSION]);
        expect([other.id, other.version]).toEqual([one.id, one.version]);
        expect(STORY_QA_POSITION_EVENT).toBe("story.qa/position");
    });
});

const POSITION: StoryQaPositionData = {
    chapter: 38,
    paragraph: 20,
    from: {chapter: 38, paragraph: 57},
    graphThrough: 30,
    text: positionReminder({chapter: 38, paragraph: 57}, {chapter: 38, paragraph: 20}, [], 30),
};

const positionEvents = async (session: TestSession): Promise<LogEvent[]> => (await session.raw.log({afterSeq: 0, limit: 2000})).events.filter(event => event.type === STORY_QA_POSITION_EVENT);
const eventBlocks = (session: TestSession, request: number): RequestBlock[] => session.requests[request]!.raw.messages.flatMap(message => message.content).filter(block => block.origin.kind === "event" && block.origin.type === STORY_QA_POSITION_EVENT);

describe("位置事件（输出 41）", () => {
    test("对话空闲时经通道写入：事件带“系统提醒”标题，下一问的请求里有提醒原文，之前的请求没有", async () => {
        const channel = createPositionChannel();
        await using session = await createTestSession({profile: storyQaProfile(channel), initial: base});
        session.model.script("第一答", "第二答");
        await session.say("第一问");
        expect(channel.write(POSITION)).toBe(true);
        const [written] = await waitUntil("位置事件写进日志", async () => {
            const found = await positionEvents(session);
            return found.length === 1 ? found : null;
        });
        expect(written!.data).toEqual(POSITION);
        // 显示文字就是 data.text：不另存一份，界面读 data.text；标题是声明里写的。
        expect(written!.display).toEqual({label: "系统提醒", modelVisible: true});

        await session.say("第二问");
        expect(eventBlocks(session, 0)).toEqual([]);
        expect(eventBlocks(session, 1).map(block => (block.kind === "text" ? block.text : null))).toEqual([POSITION.text]);
        // 提醒与第二问的输入同在一条用户消息里，提醒在前（与旧“提醒并进下一条用户消息”对模型等价）。
        expect(session.requests[1]!.outline().at(-1)).toBe("user: event:story.qa/position | event:input");
    });

    test("会话关闭之后通道写不进；重开之后又装上，写得进去", async () => {
        const channel = createPositionChannel();
        await using session = await createTestSession({profile: storyQaProfile(channel), initial: base});
        expect(channel.write(POSITION)).toBe(true);
        await waitUntil("位置事件写进日志", async () => ((await positionEvents(session)).length === 1 ? true : null));
        // 重开 = 摘下再装上：同一份日志、新的装上，通道交出新的写入函数。
        await session.reopen();
        expect(channel.write({...POSITION, paragraph: 21})).toBe(true);
        await waitUntil("重开后位置事件写进日志", async () => ((await positionEvents(session)).length === 2 ? true : null));
        expect((await positionEvents(session)).map(event => (event.data as StoryQaPositionData).paragraph)).toEqual([20, 21]);
        await session.close();
        expect(channel.write(POSITION)).toBe(false);
    });
});

describe("出处复查的输入（输出 28）", () => {
    test("第二次输入带 payload.check：日志里的 input 事件原样存着，模型的请求照常发出", async () => {
        await using session = await createTestSession({profile: storyQaProfile(createPositionChannel()), initial: base});
        session.model.script("第一答", "改写后的答案");
        await session.say("第一问");
        const sent = await session.raw.send({commandId: "recheck", input: {text: "出处检查：……", payload: {check: ["38.56", "38.58"]}}});
        if (!sent.ok || sent.value.runId === null) throw new Error("send did not start a run");
        expect((await session.raw.waitRun(sent.value.runId)).reason).toBe("completed");
        const inputs = (await session.raw.log({afterSeq: 0, limit: 2000})).events.filter(event => event.type === "input");
        expect(inputs.map(event => (event.data as {payload?: unknown}).payload)).toEqual([undefined, {check: ["38.56", "38.58"]}]);
    });
});
