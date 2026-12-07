/**
 * `nbook.agent` 的宿主斜杠命令（docs/specs/agent/conversation.md 输出 68、docs/specs/harness/runtime.md 输出 135）在真内核上：
 * 内核指令的拒绝原样转交（码与详情）。经远程链路的用例在 `sessions.test.ts`。
 */

import {describe, expect, test} from "bun:test";

import {blockingTool, createTestSession} from "@notnotype/nb-harness/kernel/testing";

import {agentSlashCommands} from "./backend/slash-commands";

describe("宿主斜杠命令", () => {
    test("运行中 /fork 被内核拒绝：交回 slash-command-rejected，detail 带内核的码与详情（runId）", async () => {
        const block = blockingTool();
        await using session = await createTestSession({tools: [block.tool], slashCommands: agentSlashCommands});
        session.model.script({tools: [{tool: "lab.block"}]}, "完成");
        const sent = await session.raw.send({commandId: "send-1", input: {text: "跑起来"}});
        if (!sent.ok || sent.value.runId === null) throw new Error("no run");
        await block.started;
        expect(await session.raw.runSlashCommand({commandId: "fork-1", name: "fork", argsText: ""})).toEqual({ok: false, code: "slash-command-rejected", detail: {code: "running", detail: {runId: sent.value.runId}}});
        block.release();
        await session.raw.waitRun(sent.value.runId);
    });
});
