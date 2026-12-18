/**
 * 按记录的各轮补分轮要的东西：每轮的提问 id 固定、开头没有提问的轮用记录里的问题补、运行中先放乐观的提问、
 * 没核实的出处挂在这一轮最后的回复上，换过的对象按原对象缓存。
 */

import {describe, expect, test} from "bun:test";

import type {AssistantMessageView, MessageView} from "@notnotype/nb-agent-ui";

import {composeMessages, createMessageCache, questionId, UNVERIFIED_REFS, type ComposeInput} from "./turns";

const user = (seq: number, text: string): MessageView => ({kind: "user", id: `h${seq}`, timestamp: seq, intent: "normal", blocks: [{kind: "text", text}], contentOmitted: false});
const reply = (seq: number, text: string): AssistantMessageView => ({kind: "assistant", id: `h${seq}`, timestamp: seq, status: "done", text, thinking: "", model: "m", toolCalls: [], contentOmitted: false});
const failure = (seq: number): MessageView => ({kind: "error", id: `h${seq}`, timestamp: seq, message: "没有密钥", retryable: false});
/** 合成消息的 id 是 `h<seq>`（上面的构造函数）；真实的 id 与 seq 的对应由 `turn-transcripts.ts` 收集，见它的测试。 */
const seqOf = (id: string): number | null => (id.startsWith("h") ? Number(id.slice(1)) : null);
/** 合成的位置提醒：Profile 事件带 `display`，适配器合成一条系统消息。 */
const reminder = (seq: number): MessageView => ({kind: "system", id: `h${seq}`, timestamp: seq, source: "custom", label: "系统提醒", text: "阅读位置从第 27 章改为第 40 章", modelVisible: true});
const compose = (messages: readonly MessageView[], input: Omit<ComposeInput, "seqOf">, cache = createMessageCache()) => composeMessages(messages, {...input, seqOf}, cache);
const turn = (question: string, logFrom: number, unverifiedRefs: string[] = [], ungrounded = false) => ({question, logFrom, unverifiedRefs, ...(ungrounded ? {ungrounded: true} : {}), startedAt: "2026-10-23T00:00:00.000Z"});

describe("按记录分轮", () => {
    test("首轮在写提问前就失败：补一条提问，错误留在这一轮，不挂到别的轮；每轮提问的 id 固定", () => {
        // 日志：1 快照，2 运行结束（缺密钥）；3 第二问，4 回复，5 用量。
        const messages = [failure(2), user(3, "第二问"), reply(4, "答")];
        const composed = compose(messages, {conversationId: "c", turns: [turn("第一问", 1), turn("第二问", 3)], running: null}, createMessageCache());
        expect(composed.map(message => [message.kind, message.id])).toEqual([["user", questionId("c", 1)], ["error", "h2"], ["user", questionId("c", 2)], ["assistant", "h4"]]);
        expect((composed[0] as {blocks: {text: string}[]}).blocks[0]!.text).toBe("第一问");
        expect((composed[0] as {delivery?: string}).delivery).toBeUndefined();
    });

    test("运行中提问还没进日志：先放乐观的提问（pending），id 与之后日志里真的那条相同", () => {
        const cache = createMessageCache();
        const before = compose([user(3, "第一问"), reply(4, "答")], {conversationId: "c", turns: [turn("第一问", 1)], running: turn("追问", 6)}, cache);
        expect(before.at(-1)).toMatchObject({id: questionId("c", 2), delivery: "pending"});
        const after = compose([user(3, "第一问"), reply(4, "答"), user(6, "追问")], {conversationId: "c", turns: [turn("第一问", 1)], running: turn("追问", 6)}, cache);
        expect(after.at(-1)).toMatchObject({id: questionId("c", 2), blocks: [{kind: "text", text: "追问"}]});
        expect((after.at(-1) as {delivery?: string}).delivery).toBeUndefined();
    });

    test("没核实的出处挂在这一轮最后有文字的回复上；换过的对象按原对象缓存，节拍时引用不变", () => {
        const cache = createMessageCache();
        const messages = [user(3, "问"), reply(4, "先说"), reply(5, "结论见 39.1")];
        const input = {conversationId: "c", turns: [turn("问", 1, ["39.1"])], running: null};
        const first = compose(messages, input, cache);
        expect((first[2] as AssistantMessageView).annotations).toEqual([{customType: UNVERIFIED_REFS, text: "没核实的出处：39.1", details: {refs: ["39.1"]}}]);
        expect((first[1] as AssistantMessageView).annotations).toBeUndefined();
        const again = compose(messages, input, cache);
        expect(again.every((message, index) => message === first[index])).toBe(true);
    });

    test("没有出处、这一轮也没读原文：挂未查原文的提醒", () => {
        const messages = [user(3, "问"), reply(4, "南小风")];
        const composed = compose(messages, {conversationId: "c", turns: [turn("问", 1, [], true)], running: null}, createMessageCache());
        expect((composed[1] as AssistantMessageView).annotations).toEqual([{customType: UNVERIFIED_REFS, text: "这一轮没有查原文", details: {refs: []}}]);
    });

    test("旧记录没有 logFrom：原样交出", () => {
        const messages = [user(3, "问"), reply(4, "答")];
        expect(compose(messages, {conversationId: "c", turns: [{question: "问", startedAt: "2026-10-23T00:00:00.000Z"}], running: null}, createMessageCache())).toEqual(messages);
    });

    test("出处复查：同一轮里第一问之后的用户消息是过程里的一行，不开新的一轮；最后的回复是复查后的", () => {
        // 日志：2 提问，3 回复（出处没读过），5 复查输入（带 payload.check，事件 id 是 h5），6 改过的回复。
        const messages = [user(2, "地狱猫是谁"), reply(3, "她是（37.8）"), user(5, "出处检查：回答里这些出处不是这个对话里读过的段落：37.8、38.1。先用 read 读这些段落核对"), reply(6, "改过的（37.8）")];
        const replyChecks = new Map([["h5", ["37.8", "38.1"]]]);
        const composed = compose(messages, {conversationId: "c", turns: [turn("地狱猫是谁", 1)], running: null, replyChecks}, createMessageCache());
        expect(composed.map(message => [message.kind, message.id])).toEqual([["user", questionId("c", 1)], ["assistant", "h3"], ["system", "h5"], ["assistant", "h6"]]);
        expect(composed[2]).toMatchObject({source: "reminder", label: "出处检查", text: "37.8、38.1 没读过，已让模型重写"});
        expect(composed.filter(message => message.kind === "user")).toHaveLength(1);
        // 没收到出处时（复查输入没带 payload.check）照样是一行，不列出处。
        expect(compose(messages, {conversationId: "c", turns: [turn("地狱猫是谁", 1)], running: null}, createMessageCache())[2]).toMatchObject({kind: "system", text: "有没读过的出处，已让模型重写"});
    });

    test("一轮开头不是提问时补一条，日志里的提问仍是提问，不当成复查", () => {
        const messages = [reply(2, "旧的错误"), user(3, "地狱猫是谁"), reply(4, "她是")];
        const composed = compose(messages, {conversationId: "c", turns: [turn("地狱猫是谁", 1)], running: null}, createMessageCache());
        expect(composed.filter(message => message.kind === "system")).toEqual([]);
    });
    test("续问带新位置：位置提醒是这一轮的第一条事件，留在提问前面，不顶替提问、不被当成复查；补提问补在它后面", () => {
        // 日志：2 提问，3 回复，5 位置提醒（第二轮的起点），6 第二问，7 回复。
        const turns = [turn("第一问", 1), turn("第二问", 5)];
        const composed = compose([user(2, "第一问"), reply(3, "答"), reminder(5), user(6, "第二问"), reply(7, "二答")], {conversationId: "c", turns, running: null});
        expect(composed.map(message => [message.kind, message.id])).toEqual([["user", questionId("c", 1)], ["assistant", "h3"], ["system", "h5"], ["user", questionId("c", 2)], ["assistant", "h7"]]);
        // 运行中第二问还没进日志：先放乐观的提问，位置提醒到了之后提问仍排在它后面。
        const running = compose([user(2, "第一问"), reply(3, "答"), reminder(5)], {conversationId: "c", turns: [turn("第一问", 1)], running: turn("第二问", 5)});
        expect(running.map(message => message.id)).toEqual([questionId("c", 1), "h3", "h5", questionId("c", 2)]);
        expect(running.at(-1)).toMatchObject({delivery: "pending"});
    });
});
