/**
 * 包入口的 smoke：按包名导入（与宿主一样经 package.json 的 exports 解析），跑一条最小的真实路径。内部模块各自的测试
 * 用相对路径，测不到入口漏导出或 exports 写错。
 */

import {describe, expect, it} from "bun:test";

import {acceptSubmission, agentRef, createAgentContext, createKernelTranscript, formatText} from "@notnotype/nb-agent-ui";
import {createTestSession} from "@notnotype/nb-harness/kernel/testing";
import {NB_AGENT_UI_CATALOGS, NB_AGENT_UI_NAMESPACE} from "@notnotype/nb-agent-ui/locales";
import {resolveLocaleMap} from "@notnotype/nb-ui/text";
import {createMinimalTranslator} from "@notnotype/nb-ui/text/minimal";

describe("核心入口", () => {
    it("从包名导入：适配器把真实内核的一轮日志画成消息放进起步的 ctx，受理发送后草稿换版本，文字按语言取", async () => {
        await using session = await createTestSession();
        session.model.script({text: "在。"});
        await session.say("你好");
        const transcript = createKernelTranscript();
        transcript.applyPath(await session.events());
        expect(transcript.problems()).toEqual([]);
        const ctx = createAgentContext({messages: transcript.messages(), composer: {draft: {text: "你好", version: 1}}});
        expect(ctx.messages.map((message) => message.kind)).toEqual(["user", "assistant"]);
        expect(acceptSubmission(ctx.composer, "你好").draft).toEqual({text: "", version: 2});
        expect(resolveLocaleMap(formatText({"zh-CN": "{n} 条", "en-US": "{n} messages"}, {n: ctx.messages.length}), "en-US")).toBe("2 messages");
    });

    it("从包名导入目录（`./locales`）：宿主登记它之后，本包的引用翻得出文字", () => {
        const translator = createMinimalTranslator({catalogs: {[NB_AGENT_UI_NAMESPACE]: NB_AGENT_UI_CATALOGS}, strict: true});
        expect(translator.translate(agentRef("harness.compaction"), "en-US")).toBe("Context compacted");
    });
});
