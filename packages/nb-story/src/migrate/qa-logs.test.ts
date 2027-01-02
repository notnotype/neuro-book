/**
 * 旧会话日志的转换（`nbstory qa migrate`，docs/specs/story/qa.md 的会话日志与迁移）。
 *
 * 旧日志是换引擎之前在同一本样例书上真实跑出来的（tests/fixtures/legacy-qa-logs/，生成方法见那里的 README）。每份转出来的
 * 日志都要过内核的存储与打开，网页的 transcript 不报问题，并且画出来的消息与“同一个对话在新引擎里跑一遍”画出来的相同：
 * 后者用脚本化模型照旧日志里的调用与回复重放。
 */

import {afterAll, beforeAll, describe, expect, test} from "bun:test";
import {readdirSync, readFileSync} from "node:fs";
import {join} from "node:path";

import {createKernelTranscript} from "@notnotype/nb-agent-ui";
import type {LogEvent} from "@notnotype/nb-harness/kernel/contracts";

import {detailText} from "../contract/problems";
import {QaRecords, type QaConversation} from "../core/qa-records";
import {askQuestion, changePosition, continuationProblem} from "../qa/engine";
import {parseSessionLog} from "../qa/session-log";
import {openTestBook, type TestBook} from "../../testing/api";
import {answerCall, askScripted, call, testConfig, type Step} from "../../testing/qa";
import {checkConvertedLog, convertLegacyLog, semanticsProblem, type ConvertedLog} from "./qa-logs";

const FIXTURES = join(import.meta.dir, "..", "..", "tests", "fixtures", "legacy-qa-logs");

interface Fixture {
    readonly conversation: QaConversation;
    readonly jsonl: string;
}

function fixture(scenario: string): Fixture {
    const dir = join(FIXTURES, scenario);
    const files = readdirSync(dir);
    const record = files.find(name => name.endsWith(".json") && name !== "scenario.json")!;
    const log = files.find(name => name.endsWith(".session.jsonl"))!;
    return {conversation: JSON.parse(readFileSync(join(dir, record), "utf8")) as QaConversation, jsonl: readFileSync(join(dir, log), "utf8")};
}

function converted(item: Fixture): ConvertedLog {
    const result = convertLegacyLog(item.jsonl, {conversation: item.conversation});
    if (!result.ok) throw new Error(`转换失败：${result.problem}`);
    return result;
}

const toolName = (id: string): string => (id.startsWith("story.") ? id.slice("story.".length) : id);

/**
 * 网页画的消息，去掉每份日志各不相同的东西（id、时间、用量与耗时、模型名、调用 id、工具调用的 invocation）。`request` 也去掉：
 * 它让界面打开那次请求的查看器，查看器读 `modelStarted` 记的请求原文；旧日志没有存请求原文，迁移不合成 `modelStarted`，
 * 迁移过来的回复本来就没有可看的请求。`detail` 也去掉：旧日志里失败记录只有当时的错误文案，没有新引擎的错误码与环境变量提示。
 */
function drawn(events: readonly LogEvent[]): {messages: unknown[]; problems: readonly unknown[]} {
    const transcript = createKernelTranscript({toolName});
    for (const event of events) transcript.applyEvent(event);
    const strip = (value: unknown): unknown => {
        if (Array.isArray(value)) return value.map(strip);
        if (typeof value !== "object" || value === null) return value;
        return Object.fromEntries(
            Object.entries(value)
                .filter(([key]) => !["id", "timestamp", "usage", "model", "durationMs", "startedAt", "endedAt", "callId", "toolCallId", "invocation", "request", "detail"].includes(key))
                .map(([key, item]) => [key, strip(item)]),
        );
    };
    return {messages: transcript.messages().map(strip) as unknown[], problems: transcript.problems()};
}

let book: TestBook;
const at = {chapter: 38, paragraph: 57};
const read = (from: [number, number], to: [number, number]) => call("read", {from: {chapter: from[0], paragraph: from[1]}, to: {chapter: to[0], paragraph: to[1]}});

/** 在新引擎里跑一个对话：每一轮一个脚本；`between` 在两轮之间做（改位置）。交回保存下来的日志事件。 */
async function replay(turns: readonly {question: string; steps: readonly Step[]; overrides?: Parameters<typeof askScripted>[2]; between?: (id: string) => Promise<void>}[]): Promise<{events: LogEvent[]; conversation: QaConversation}> {
    let id: string | undefined;
    for (const turn of turns) {
        if (id !== undefined) await turn.between?.(id);
        // 续问不带位置：带了就是续问时改位置（会写一条位置事件）。
        const asked = await askScripted(book, turn.steps, {question: turn.question, ...(id === undefined ? {at} : {continueFrom: id}), ...turn.overrides});
        id ??= asked.outcome.result.id;
    }
    return saved(id!);
}

/** 新引擎保存下来的一个对话与它的日志事件。 */
async function saved(id: string): Promise<{events: LogEvent[]; conversation: QaConversation}> {
    const {generation} = await book.api.library.readMeta("fox");
    const {conversation, log} = await new QaRecords(book.api.library, "fox").getWithLog(id, generation);
    if (!log.ok) throw new Error(detailText(log.problem));
    const parsed = parseSessionLog(log.jsonl);
    if (!parsed.ok) throw new Error(parsed.problem);
    return {events: parsed.events, conversation};
}

/** 每份旧日志在新引擎里的同一个对话。脚本照旧日志里的调用参数与回复写。 */
const REPLAYS: Record<string, () => Promise<{events: LogEvent[]; conversation: QaConversation}>> = {
    "graph-structured": () =>
        replay([
            {question: "苏天晴和南嘉鱼是什么关系？", steps: [[call("card", {entity: "苏天晴"}), call("between", {entity: "苏天晴", other: "南嘉鱼"})], [read([38, 55], [38, 56])], [answerCall({conclusion: "第一轮的结论", evidence: ["38.55—38.56"]})]]},
            {question: "她后来呢？", steps: [[answerCall({conclusion: "第二轮的结论"})]]},
        ]),
    "markdown-recheck": () =>
        replay([{question: "她是谁？", steps: [[read([38, 55], [38, 55])], {text: "她是地狱猫（38.55、38.56）。"}, [read([38, 56], [38, 56])], {text: "她是地狱猫（38.55、38.56），核对过了。"}], overrides: {config: testConfig({answer: "markdown"})}}]),
    "position-change": () =>
        replay([
            {question: "第一问", steps: [[read([26, 1], [26, 3])], [answerCall({evidence: ["26.1"]})]]},
            {question: "第二问", steps: [[read([40, 1], [40, 1])], [answerCall({evidence: ["40.1"]})]], between: async id => void (await changePosition({api: book.api, book: undefined, conversation: id, at: {chapter: 40}}))},
        ]),
    "aborted": () => {
        const stopped = new AbortController();
        return replay([
            {question: "第一问", steps: [[read([26, 1], [26, 3])], [answerCall({evidence: ["26.1"]})]]},
            {question: "第二问（会被中断）", steps: [{reply: {hold: true, text: "不会到这里"}, before: () => stopped.abort()}], overrides: {signal: stopped.signal}},
            {question: "第三问", steps: [{text: "还在。"}]},
        ]);
    },
    "failed": () => replay([{question: "会失败的一问", steps: [[read([38, 55], [38, 55])], {fail: "network", message: "上游不可用"}]}]),
    "full-read": () =>
        replay([
            {question: "全读的问题", steps: [[answerCall({evidence: ["1.1", "3.1"], coverage: "第 1 到 3 章"})]], overrides: {mode: "full", at: {chapter: 3, paragraph: 87}}},
            {question: "全读的追问", steps: [[answerCall({evidence: ["2.1"], coverage: "第 2 章"})]]},
        ]),
};

beforeAll(async () => {
    book = await openTestBook("qa-migrate");
});

afterAll(async () => {
    await book.close();
});

describe("旧会话日志的转换", () => {
    for (const scenario of Object.keys(REPLAYS)) {
        test(`${scenario}：内核收下并打开，网页不报问题，画出的消息与新引擎跑同一个对话相同，各轮的结果原样保留`, async () => {
            const item = fixture(scenario);
            const result = converted(item);
            expect(await checkConvertedLog(result)).toBeNull();

            const mine = drawn(result.events);
            expect(mine.problems).toEqual([]);
            const real = await REPLAYS[scenario]!();
            const theirs = drawn(real.events);
            expect(theirs.problems).toEqual([]);
            // 旧日志记下了 HTTP 状态（503），迁移把它带进失败的请求，界面按它说“服务忙”；脚本化模型的失败没有状态，说“连不上”。
            // 这是迁移比重放多保留的信息：核对之后换成重放的那句再比其余部分。
            if (scenario === "failed") {
                const last = mine.messages.length - 1;
                expect(mine.messages[last]).toMatchObject({kind: "error", message: {key: "harness.causeLine.overloaded", params: {status: 503}}});
                mine.messages[last] = theirs.messages.at(-1);
            }
            expect(mine.messages).toEqual(theirs.messages);

            // 只改了 logFrom：答案、回复、状态、位置等原样带过来。
            const {log: _log, ...before} = item.conversation;
            expect({...result.conversation, turns: result.conversation.turns.map(({logFrom: _from, ...turn}) => turn)}).toEqual({...before, turns: before.turns.map(({logFrom: _from, ...turn}) => turn)});
            // 迁移过来的对话只能查看（计划的决定 2）。
            expect(continuationProblem(result.events)).not.toBeNull();
        });
    }

    test("各轮的 logFrom 指向这一轮的第一条事件：第一轮是会话开头，之后是运行的开头（单独改位置写的位置事件在它之前）", () => {
        for (const scenario of Object.keys(REPLAYS)) {
            const result = converted(fixture(scenario));
            const inputs = result.events.filter(event => event.type === "input" && (event.data as {payload?: unknown}).payload === undefined);
            // 第一轮从会话的第一条事件算起（同新引擎），之后的从各自运行的开头。
            expect(result.conversation.turns.map(turn => result.events[turn.logFrom! - 1]!.type)).toEqual(result.conversation.turns.map((_, index) => (index === 0 ? "sessionCreated" : "runStarted")));
            // 每一轮从它自己的提问开始。
            expect(result.conversation.turns.map(turn => result.events.find(event => event.seq > turn.logFrom! && event.type === "input")!.id)).toEqual(inputs.map(event => event.id));
        }
        const moved = converted(fixture("position-change"));
        const position = moved.events.find(event => event.type === "story.qa/position")!;
        expect(position.seq).toBeLessThan(moved.conversation.turns[1]!.logFrom!);
        expect(position.seq).toBeGreaterThan(moved.events.findLast(event => event.type === "runEnded" && event.seq < position.seq)!.seq);
    });

    test("同一份旧日志每次转出同一份结果（只报告与 --apply 一致）", () => {
        const item = fixture("graph-structured");
        expect(converted(item).jsonl).toBe(converted(item).jsonl);
    });

    test("交过卷的运行收成 finished，result 是那次 answer 调用的参数；没交卷的是 completed 且没有 result", () => {
        const events = converted(fixture("graph-structured")).events;
        const answers = events.filter(event => event.type === "toolStarted" && (event.data as {tool: string}).tool === "story.answer").map(event => (event.data as {args: unknown}).args);
        const ends = events.filter(event => event.type === "runEnded").map(event => event.data as {reason: string; result?: {via: string; tool: string; value: unknown; valid: boolean}});
        expect(answers.length).toBe(2);
        expect(ends.map(end => end.reason)).toEqual(["finished", "finished"]);
        expect(ends.map(end => end.result)).toEqual(answers.map(value => ({via: "tool", tool: "story.answer", value, valid: true})));

        const spoken = converted(fixture("markdown-recheck")).events.filter(event => event.type === "runEnded").map(event => event.data as {reason: string; result?: unknown});
        expect(spoken.map(end => end.reason)).toEqual(["completed", "completed"]);
        expect(spoken.every(end => end.result === undefined)).toBe(true);
    });
});

/** 手写一份旧日志：会话快照加若干条目，seq 与时间按顺序补上。 */
function legacyLog(entries: readonly Record<string, unknown>[]): string {
    const snapshot = {kind: "session_snapshot", profile: {key: "story-qa", version: "4"}, initial: {title: "小书", at: "38.57", mode: "graph", maxChapters: 3, answer: "structured"}, tools: [{id: "story.read", name: "read"}, {id: "story.answer", name: "answer"}]};
    return [snapshot, ...entries].map((entry, index) => `${JSON.stringify({...entry, seq: index + 1, at: new Date(Date.UTC(2026, 11, 17, 8, 0, index)).toISOString()})}\n`).join("");
}

const userMessage = (text: string) => ({kind: "agent_message", message: {role: "user", content: text}});
const textReply = (text: string) => ({kind: "agent_message", message: {role: "assistant", content: [{type: "text", text}], stopReason: "stop", provider: "test", model: "scripted"}});
const usageLine = {kind: "usage", input: 10, output: 5, cacheRead: 0, cacheWrite: 0, cost: null};

function legacyConversation(turns: readonly {question: string; logFrom?: number}[]): QaConversation {
    const base = fixture("graph-structured").conversation;
    return {...base, turns: turns.map((turn, index) => ({...base.turns[index % base.turns.length]!, question: turn.question, ...(turn.logFrom === undefined ? {logFrom: undefined} : {logFrom: turn.logFrom})}))};
}

describe("开口前就结束的运行（缺密钥、开口前停止）", () => {
    test("只有一条 run_end 的一轮：用记录里的问题补上提问，失败的原因留在失败的请求里；与新引擎缺密钥时画得一样", async () => {
        const jsonl = legacyLog([{kind: "run_end", stopReason: "error", error: {kind: "auth", status: null, message: "没有找到模型 test/scripted 的密钥"}}]);
        const result = convertLegacyLog(jsonl, {conversation: legacyConversation([{question: "缺密钥", logFrom: 1}])});
        if (!result.ok) throw new Error(result.problem);
        expect(await checkConvertedLog(result)).toBeNull();
        expect(result.events.map(event => event.type)).toEqual(["sessionCreated", "profileChanged", "runStarted", "turnStarted", "input", "modelFailed", "turnEnded", "runEnded"]);
        expect(result.events.find(event => event.type === "input")!.data).toMatchObject({text: "缺密钥"});
        expect(result.events.find(event => event.type === "modelFailed")!.data).toMatchObject({kind: "auth", message: "没有找到模型 test/scripted 的密钥"});
        expect(result.conversation.turns[0]!.logFrom).toBe(1);

        const mine = drawn(result.events);
        expect(mine.problems).toEqual([]);
        const base = testConfig();
        const asked = await askQuestion({api: book.api, at, mode: "graph", question: "缺密钥", config: {...base, providers: {test: {...base.providers!.test!, apiKeyEnv: "NBSTORY_QA_TEST_UNSET_CREDENTIAL"}}}});
        const theirs = drawn((await saved(asked.result.id)).events);
        expect(theirs.problems).toEqual([]);
        expect(mine.messages).toEqual(theirs.messages);
    });

    test("续问开口前被停止：与上一轮的收口分开，成为新的一轮；上一轮的回复与状态不变", async () => {
        const jsonl = legacyLog([userMessage("第一问"), textReply("第一答"), usageLine, {kind: "run_end", stopReason: "aborted", error: null}]);
        const conversation = legacyConversation([{question: "第一问", logFrom: 1}, {question: "第二问", logFrom: 5}]);
        const result = convertLegacyLog(jsonl, {conversation});
        if (!result.ok) throw new Error(result.problem);
        expect(await checkConvertedLog(result)).toBeNull();
        const inputs = result.events.filter(event => event.type === "input").map(event => (event.data as {text: string}).text);
        expect(inputs).toEqual(["第一问", "第二问"]);
        const ends = result.events.filter(event => event.type === "runEnded").map(event => (event.data as {reason: string}).reason);
        expect(ends).toEqual(["completed", "aborted"]);
        expect(result.conversation.turns.map(turn => turn.status)).toEqual(conversation.turns.map(turn => turn.status));
        expect(result.events[result.conversation.turns[1]!.logFrom! - 1]!.type).toBe("runStarted");
        expect(drawn(result.events).problems).toEqual([]);

        // 记录没写 logFrom（更早的版本）时按“上一次运行已经说完”判断，结果相同。
        const unmarked = convertLegacyLog(jsonl, {conversation: legacyConversation([{question: "第一问"}, {question: "第二问"}])});
        if (!unmarked.ok) throw new Error(unmarked.problem);
        expect(unmarked.events.map(event => event.type)).toEqual(result.events.map(event => event.type));
        expect(unmarked.conversation.turns.map(turn => turn.logFrom)).toEqual(result.conversation.turns.map(turn => turn.logFrom));
    });

    test("复查在开口前被取消：第一次运行照常收成 completed，复查是同一轮的第二次运行（带 payload.check）并收成 aborted；与新引擎同一情形的画法一致", async () => {
        const first = {kind: "agent_message", message: {role: "assistant", content: [{type: "text", text: "她是地狱猫（38.55、38.56）。"}], stopReason: "stop", provider: "test", model: "scripted"}};
        const jsonl = legacyLog([userMessage("她是谁？"), first, usageLine, {kind: "meta", key: "nb-story.reply-check", value: {unverified: ["38.56"]}}, {kind: "run_end", stopReason: "aborted", error: null}]);
        const conversation = legacyConversation([{question: "她是谁？", logFrom: 1}]);
        const result = convertLegacyLog(jsonl, {conversation});
        if (!result.ok) throw new Error(result.problem);
        expect(await checkConvertedLog(result)).toBeNull();

        const runs = result.events.filter(event => event.type === "runEnded").map(event => (event.data as {reason: string}).reason);
        expect(runs).toEqual(["completed", "aborted"]);
        const inputs = result.events.filter(event => event.type === "input").map(event => event.data as {payload?: {check: string[]}});
        expect(inputs.map(input => input.payload)).toEqual([undefined, {check: ["38.56"]}]);
        // 复查运行属于同一轮：记录里只有一轮，logFrom 指向会话开头。
        expect(result.conversation.turns.map(turn => turn.logFrom)).toEqual([1]);

        const mine = drawn(result.events);
        expect(mine.problems).toEqual([]);
        // 第一次回复完整留着（done），复查那一轮标成已停止（stopped）；复查的提问照常显示。
        const assistants = mine.messages.filter(message => (message as {kind: string}).kind === "assistant") as {status: string; text: string}[];
        expect(assistants.map(message => message.status)).toEqual(["done", "stopped"]);
        expect(assistants[0]!.text).toBe("她是地狱猫（38.55、38.56）。");
    });

    test("复查的标记后面没有复查的运行（日志到此为止）：整份不转，给出原因", () => {
        const first = {kind: "agent_message", message: {role: "assistant", content: [{type: "text", text: "答"}], stopReason: "stop", provider: "test", model: "scripted"}};
        const jsonl = legacyLog([userMessage("问"), first, usageLine, {kind: "meta", key: "nb-story.reply-check", value: {unverified: ["1.1"]}}]);
        const result = convertLegacyLog(jsonl, {conversation: legacyConversation([{question: "问", logFrom: 1}])});
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.problem).toMatch(/复查/);
    });
});

describe("调用 id 按运行对上", () => {
    test("服务商按序号生成的调用 id 在不同的轮里重复：照常转换，网页各自对上自己那一轮的结果", async () => {
        const readCall = () => ({kind: "agent_message", message: {role: "assistant", content: [{type: "toolCall", id: "call_0", name: "read", arguments: {from: {chapter: 1, paragraph: 1}}}], stopReason: "toolUse", provider: "test", model: "scripted"}});
        const readResult = (text: string) => ({kind: "agent_message", message: {role: "toolResult", toolCallId: "call_0", toolName: "read", content: [{type: "text", text}], isError: false}});
        const jsonl = legacyLog([userMessage("第一问"), readCall(), usageLine, readResult("第一段"), textReply("第一答"), usageLine, userMessage("第二问"), readCall(), usageLine, readResult("第二段"), textReply("第二答"), usageLine]);
        const result = convertLegacyLog(jsonl, {conversation: legacyConversation([{question: "第一问", logFrom: 1}, {question: "第二问", logFrom: 8}])});
        if (!result.ok) throw new Error(result.problem);
        expect(await checkConvertedLog(result)).toBeNull();
        const {messages, problems} = drawn(result.events);
        expect(problems).toEqual([]);
        const results = messages.flatMap(message => ((message as {toolCalls?: {result?: {text: string}}[]}).toolCalls ?? []).map(call => call.result?.text));
        expect(results).toEqual(["第一段", "第二段"]);
    });
});

describe("读不懂的旧日志整份不转，给出原因", () => {
    const cases: [string, () => {jsonl: string; conversation: QaConversation}, RegExp][] = [
        ["问答没写过的条目（压缩）", () => ({jsonl: legacyLog([userMessage("问"), {kind: "compaction", summary: "……"}]), conversation: legacyConversation([{question: "问", logFrom: 1}])}), /compaction/],
        ["轮数与记录不符", () => ({jsonl: legacyLog([userMessage("问"), textReply("答"), usageLine]), conversation: legacyConversation([{question: "问", logFrom: 1}, {question: "再问", logFrom: 5}])}), /1 轮.*2 轮/],
        ["工具结果没有对应的调用", () => ({jsonl: legacyLog([userMessage("问"), {kind: "agent_message", message: {role: "toolResult", toolCallId: "x", content: [{type: "text", text: "?"}]}}]), conversation: legacyConversation([{question: "问", logFrom: 1}])}), /找不到对应的调用/],
        ["第一行不是会话快照", () => ({jsonl: `${JSON.stringify({kind: "usage", seq: 1, at: "2026-12-17T08:00:00.000Z"})}\n`, conversation: legacyConversation([{question: "问", logFrom: 1}])}), /会话快照/],
        ["不是 JSON", () => ({jsonl: "{\n", conversation: legacyConversation([{question: "问", logFrom: 1}])}), /不是 JSON/],
    ];
    for (const [name, make, problem] of cases) {
        test(name, () => {
            const {jsonl, conversation} = make();
            const result = convertLegacyLog(jsonl, {conversation});
            expect(result.ok).toBe(false);
            if (!result.ok) expect(result.problem).toMatch(problem);
        });
    }
});

describe("语义层校验会拦下标错的收口", () => {
    const good = (): LogEvent[] => structuredClone(converted(fixture("graph-structured")).events) as LogEvent[];
    const recheck = (): LogEvent[] => structuredClone(converted(fixture("markdown-recheck")).events) as LogEvent[];
    const first = (events: LogEvent[], type: string): LogEvent => events.find(event => event.type === type)!;
    const data = (event: LogEvent): Record<string, unknown> => event.data as Record<string, unknown>;

    test("转换器自己的输出通过", () => {
        for (const scenario of Object.keys(REPLAYS)) expect(semanticsProblem(converted(fixture(scenario)).events)).toBeNull();
    });

    const bad: [string, () => LogEvent[], RegExp][] = [
        ["轮的开始落在运行之外", () => good().filter(event => event.type !== "runStarted"), /运行之外|不在一轮/],
        ["一次运行里开了两轮", () => {
            const events = good();
            const index = events.findIndex(event => event.type === "turnStarted");
            events.splice(index + 1, 0, structuredClone(events[index]!));
            return events;
        }, /不止一轮/],
        ["缺轮的收口", () => good().filter(event => event.type !== "turnEnded"), /没有轮的收口|轮收口/],
        ["轮收口了两次", () => {
            const events = good();
            const index = events.findIndex(event => event.type === "turnEnded");
            events.splice(index + 1, 0, structuredClone(events[index]!));
            return events;
        }, /不止一次/],
        ["轮的收口原因与运行不一致", () => {
            const events = good();
            data(first(events, "turnEnded")).reason = "aborted";
            return events;
        }, /不一致/],
        ["交过卷的运行收成没交卷的 completed", () => {
            const events = good();
            const end = data(first(events, "runEnded"));
            end.reason = "completed";
            delete end.result;
            return events;
        }, /交过卷/],
        ["没交卷却收成 completed 又带着结果", () => {
            const events = recheck();
            data(first(events, "runEnded")).result = {via: "tool", tool: "story.answer", value: {}, valid: true};
            return events;
        }, /没有交卷，却带着结果/],
        ["收成交卷却没有结果", () => {
            const events = good();
            delete data(first(events, "runEnded")).result;
            return events;
        }, /没有收尾工具的结果/],
        ["收成交卷但运行里没有通过的收尾调用", () => {
            const events = recheck();
            const end = data(first(events, "runEnded"));
            end.reason = "finished";
            end.result = {via: "tool", tool: "story.answer", value: {}, valid: true};
            return events;
        }, /没有通过的/],
        ["中断了没记是谁停的", () => {
            const events = converted(fixture("aborted")).events.map(event => structuredClone(event)) as LogEvent[];
            delete data(events.findLast(event => event.type === "runEnded" && data(event).reason === "aborted")!).stoppedBy;
            return events;
        }, /是谁停的/],
        ["已经说完的运行被收成中断", () => {
            const events = recheck();
            const end = data(first(events, "runEnded"));
            end.reason = "aborted";
            end.stoppedBy = {kind: "user"};
            const turn = data(first(events, "turnEnded"));
            turn.reason = "aborted";
            return events;
        }, /已经说完/],
        ["出错了没记归类", () => {
            const events = converted(fixture("failed")).events.map(event => structuredClone(event)) as LogEvent[];
            delete data(events.findLast(event => event.type === "runEnded")!).error;
            return events;
        }, /归类/],
        ["复查输入出现在第一次运行里", () => {
            const events = recheck();
            data(first(events, "input")).payload = {check: ["1.1"]};
            return events;
        }, /复查的输入前面没有/],
        ["调用没有结果", () => good().filter(event => event.type !== "toolResult"), /条结果/],
        ["运行缺输入", () => good().filter(event => event.type !== "input"), /不在一轮里|没有轮与输入/],
        ["最后一次运行没有收口", () => good().slice(0, -1), /没有收口/],
    ];
    for (const [name, make, problem] of bad) {
        test(name, () => {
            expect(semanticsProblem(make())).toMatch(problem);
        });
    }
});
