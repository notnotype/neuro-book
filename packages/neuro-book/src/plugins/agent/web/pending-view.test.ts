import {describe, expect, it} from "bun:test";

import {pendingView} from "./pending-view";

describe("pendingView（S2：保留 within 完整工具 ID）", () => {
    const deps = {
        translate: (value: unknown) => (typeof value === "string" ? value : JSON.stringify(value)),
        preview: () => ({state: "ready" as const, files: []}),
    };

    it("审批与提问的 within 均保留原始完整 toolId，不提前剥离第三方命名空间", () => {
        const approval = pendingView(
            {
                id: "a1",
                callId: "c1",
                kind: "approval",
                request: {tool: "nbook.agent.write", args: {path: "project://a.md"}},
                within: {tool: "mcp__github__find"},
            },
            {},
            deps,
        );
        expect(approval.within).toEqual({tool: "mcp__github__find", toolId: "mcp__github__find"});

        const dots = pendingView(
            {
                id: "a2",
                callId: "c2",
                kind: "approval",
                request: {tool: "nbook.agent.write", args: {}, within: {tool: "acme.plugin.find"}},
            },
            {},
            deps,
        );
        expect(dots.within).toEqual({tool: "find", toolId: "acme.plugin.find"});

        const question = pendingView(
            {
                id: "q1",
                callId: "c3",
                kind: "question",
                request: {data: {questions: [{question: "选哪项？", options: [{label: "一"}]}]}},
                within: {tool: "github:wait"},
            },
            {},
            deps,
        );
        expect(question.within).toEqual({tool: "github:wait", toolId: "github:wait"});
    });
});
