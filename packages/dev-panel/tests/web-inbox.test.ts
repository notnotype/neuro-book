import {describe, expect, test} from "bun:test";
import {groupInbox, pendingCount} from "../src/web/host/inbox.js";
import type {InboxItem, SwarmSummary} from "../src/web/host/types.js";

/** 首页收件箱按产物合并提问（t15 阶段 4 第 1 批，t29 第 1 批补充必答计数）。 */
const question = (artifactId: string, questionId: string, askedBy: string | null = null, askerActive: boolean | null = null, required = false): InboxItem => ({kind: "question", workId: "w1", taskId: "t1", artifactId, artifactTitle: artifactId === "uxq" ? "侧栏宽度方案" : null, questionId, label: questionId, type: "single", required, version: 1, since: 1, askedBy, askerActive});

describe("收件箱按产物合并", () => {
    test("同一产物的题合成一行，按第一次出现的位置排；撞号照旧一条一行；提问的会话去重，有一道还在就算在；汇总必答题数", () => {
        const rows = groupInbox([
            question("uxq", "q1", "claude:a", false, true),
            {kind: "number_conflict", label: "w00003/t05", live: false, ids: []},
            question("review", "r1"),
            question("uxq", "q2", "claude:a", true, false),
            question("uxq", "q3", "claude:b", null, true),
        ]);
        expect(rows.map((row) => (row.kind === "artifact" ? [row.artifactId, row.title, row.questions.map((item) => item.questionId), row.requiredCount, row.askers] : [row.label]))).toEqual([
            ["uxq", "侧栏宽度方案", ["q1", "q2", "q3"], 2, [{key: "claude:a", active: true}, {key: "claude:b", active: null}]],
            ["w00003/t05"],
            ["review", null, ["r1"], 0, []],
        ]);
    });
});

describe("等你处理的总件数", () => {
    const swarms = [{needsOwnerCount: 2}, {needsOwnerCount: 1}] as SwarmSummary[];
    const inbox = [question("uxq", "q1"), question("uxq", "q2")];
    test("还没读到时是 null，不当成 0；有服务端合计就用它（含停下来等人的代理），没有时按板子与蜂群的事项加", () => {
        expect(pendingCount(null)).toBeNull();
        expect(pendingCount({inbox, swarms, nowCounts: {workingCount: 5, waitingTotal: 6, orcaAvailable: true}} as Parameters<typeof pendingCount>[0])).toBe(6);
        expect(pendingCount({inbox, swarms} as Parameters<typeof pendingCount>[0])).toBe(4);
    });
});
