/** 外部对话的记录折成消息（docs/specs/agent/external-sessions.md 输出 4、11、12，验收 1、2、4、6、7 的界面一侧）。 */

import {describe, expect, it} from "bun:test";

import type {AssistantMessageView, MessageView} from "@notnotype/nb-agent-ui";

import type {ChatEvent} from "../shared/external-chats";
import {createChatTranscript} from "./external-chat-messages";

/** 每条记录隔 1 秒，编号从 1 起。 */
function fold(...events: ChatEvent[]) {
    const transcript = createChatTranscript((failure) => `出错：${failure.code}`);
    events.forEach((event, index) => transcript.apply({seq: index + 1, at: (index + 1) * 1000, event}));
    return transcript;
}
const assistants = (messages: readonly MessageView[]): AssistantMessageView[] => messages.filter((message) => message.kind === "assistant");
const hello: ChatEvent = {type: "user", text: "你好"};
const started: ChatEvent = {type: "turn-started", model: "gpt-x"};

describe("外部对话的消息", () => {
    it("增量拼成一段，全文到了以全文为准；思考、文字、工具在一条消息里，工具之后的话另起一条", () => {
        const transcript = fold(
            hello, started,
            {type: "thinking", item: "r1", delta: "先"}, {type: "thinking", item: "r1", delta: "看看"},
            {type: "text", item: "m1", delta: "我来"}, {type: "text", item: "m1", delta: "读"}, {type: "assistant", item: "m1", text: "我来读一下。"},
            {type: "tool-started", item: "t1", name: "read", args: {path: "project://a.md"}},
            {type: "tool-called", item: "t1", tool: "nbook.agent.read", args: {path: "project://a.md"}},
            {type: "tool-result", item: "t1", ok: true, text: "正文"}, {type: "tool-finished", item: "t1", ok: true, text: "别的说法"},
            {type: "assistant", item: "m2", text: "读完了。"},
        );
        expect(transcript.runningSince()).toBe(1000);
        const [first, second] = assistants(transcript.messages());
        expect(first).toMatchObject({status: "done", model: "gpt-x", thinking: "先看看", text: "我来读一下。"});
        expect(first!.toolCalls).toHaveLength(1);
        expect(first!.toolCalls[0]).toMatchObject({id: "t1", name: "read", toolId: "nbook.agent.read", status: "success", result: {text: "正文"}});
        expect(second).toMatchObject({status: "streaming", text: "读完了。", toolCalls: []});
    });

    it("MCP 的调用先到、Codex 的条目后到，也只有一张卡，名字与参数取真实的工具", () => {
        const transcript = fold(hello, {type: "tool-called", item: "t1", tool: "nbook.agent.edit-replace", args: {path: "a"}}, {type: "tool-started", item: "t1", name: "edit_file", args: {}}, {type: "tool-finished", item: "t1", ok: true, text: "x"}, {type: "tool-result", item: "t1", ok: false, code: "conflict", text: "文件变了"});
        const calls = assistants(transcript.messages()).flatMap((message) => message.toolCalls);
        expect(calls).toHaveLength(1);
        expect(calls[0]).toMatchObject({name: "edit", toolId: "nbook.agent.edit-replace", args: {path: "a"}, status: "error", code: "conflict", error: "文件变了"});
        expect(calls[0]!.failure).toBeDefined();
    });

    it("拒绝的调用写成没有执行，后到的结果不把它改成出错；结局写在一轮结束之后也认", () => {
        const denied = fold(hello, {type: "tool-called", item: "t1", tool: "nbook.agent.write", args: {}}, {type: "approval", item: "t1", tool: "nbook.agent.write", outcome: "denied", note: "先别改"}, {type: "tool-result", item: "t1", ok: false, code: "user-denied", text: "先别改"});
        expect(assistants(denied.messages())[0]!.toolCalls[0]).toMatchObject({status: "denied", error: "先别改"});

        const late = fold(hello, {type: "tool-called", item: "t1", tool: "nbook.agent.write", args: {}}, {type: "turn-finished", outcome: "stopped"}, {type: "approval", item: "t1", tool: "nbook.agent.write", outcome: "cancelled"});
        expect(assistants(late.messages())[0]).toMatchObject({status: "stopped"});
        expect(assistants(late.messages())[0]!.toolCalls[0]!.status).toBe("denied");
    });

    it("停下、中断时留着半截话，没有结果的调用写成不确定", () => {
        for (const [outcome, status] of [["stopped", "stopped"], ["interrupted", "interrupted"]] as const) {
            const transcript = fold(hello, {type: "text", item: "m1", delta: "说到一"}, {type: "tool-started", item: "t1", name: "shell", args: {command: "ls"}}, {type: "turn-finished", outcome});
            expect(assistants(transcript.messages())).toHaveLength(1);
            expect(assistants(transcript.messages())[0]).toMatchObject({status, text: "说到一", toolCalls: [{status: "unknown"}]});
            expect(transcript.runningSince()).toBeNull();
            expect(transcript.runSpans()).toEqual([{from: 1000, to: 4000}]);
        }
    });

    it("一个字没回就出错的一轮有一条写着原因的消息；答完的空一轮不多出一条", () => {
        const failed = fold(hello, {type: "turn-finished", outcome: "failed", failure: {code: "usage-limit"}});
        expect(assistants(failed.messages())).toHaveLength(1);
        expect(assistants(failed.messages())[0]).toMatchObject({status: "error", error: "出错：usage-limit"});
        expect(fold(hello, {type: "turn-finished", outcome: "completed"}).messages()).toHaveLength(1);
    });

    it("重复送来的记录不算；没变的消息还是同一个对象", () => {
        const transcript = fold(hello, {type: "assistant", item: "m1", text: "在"}, {type: "turn-finished", outcome: "completed"});
        const before = transcript.messages();
        transcript.apply({seq: 1, at: 9000, event: hello});
        expect(transcript.messages()).toBe(before);
        transcript.apply({seq: 4, at: 9000, event: {type: "user", text: "再来"}});
        transcript.apply({seq: 5, at: 9500, event: {type: "text", item: "m2", delta: "好"}});
        expect(transcript.messages()).toHaveLength(4);
        expect(transcript.messages()[0]).toBe(before[0]!);
        expect(transcript.messages()[1]).toBe(before[1]!);
    });

    it("工具回图与截断标记透传，多段思考以空行分隔，乱序迟到的全文替换就地更新原消息而不重复开新气泡", () => {
        const transcript = fold(
            {type: "user", text: "看图", attachments: [{uri: "extchat-media://c1/u.png", name: "u.png", mime: "image/png", bytes: 68}]},
            started,
            {type: "thinking", item: "th1", delta: "第一段思考"},
            {type: "thinking", item: "th2", delta: "第二段思考"},
            {type: "text", item: "m1", delta: "先说"},
            {type: "tool-started", item: "t1", name: "shell", args: {command: "cat big.log"}},
            {type: "tool-finished", item: "t1", ok: true, text: "日志片段", truncated: true, images: [{uri: "extchat-media://c1/out.png", mime: "image/png", name: "out.png"}]},
            {type: "text", item: "m2", delta: "后说"},
            // m1 的全文完成事件迟到在 m2 之后：应原位更新第 1 条助手消息，不额外新建第 3 条消息。
            {type: "assistant", item: "m1", text: "先说完整。"},
            {type: "turn-finished", outcome: "completed"},
        );
        const all = transcript.messages();
        expect(all[0]).toMatchObject({
            kind: "user",
            blocks: [
                {kind: "text", text: "看图"},
                {kind: "attachment", locator: "extchat-media://c1/u.png", name: "u.png", mimeType: "image/png", bytes: 68},
            ],
        });
        const [first, second, third] = assistants(all);
        expect(third).toBeUndefined();
        expect(first).toMatchObject({
            thinking: "第一段思考\n\n第二段思考",
            text: "先说完整。",
            toolCalls: [{
                id: "t1",
                status: "success",
                result: {
                    text: "日志片段",
                    truncated: true,
                    images: [{locator: "extchat-media://c1/out.png", mimeType: "image/png", name: "out.png"}],
                },
            }],
        });
        expect(second).toMatchObject({text: "后说", status: "done"});
    });
});
