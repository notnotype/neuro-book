import {describe, expect, test} from "bun:test";

import type {PendingApprovalView} from "./types";
import {allChosen, answered, approvalDrawing, approvalLabel, choose, EMPTY_DOCK, EMPTY_WIZARD, isDocked, nextUnchosen, questionResolution, readDockState, readWizardState} from "./wizard";

const approval = (id: string, tool: string): PendingApprovalView => ({kind: "approval", id, toolCallId: `c-${id}`, tool, args: {}, preview: {state: "loading"}});
const items = [approval("a", "edit"), approval("b", "shell"), approval("c", "edit")];

describe("审批向导", () => {
    test("都选了才能提交；可以改选", () => {
        let state = choose(EMPTY_WIZARD, items, "a", "allow");
        expect(allChosen(state, items)).toBe(false);
        state = choose(state, items, "b", "deny", "不要跑");
        state = choose(state, items, "c", "allow");
        expect(allChosen(state, items)).toBe(true);
        expect(state.approvals.b).toEqual({decision: "deny", note: "不要跑"});
        expect(choose(state, items, "b", "allow").approvals.b).toEqual({decision: "allow"});
    });

    test("本会话都批准不改已经选了的：拒绝还是拒绝，附言还在", () => {
        const denied = choose(EMPTY_WIZARD, items, "c", "deny", "这个不要");
        expect(choose(denied, items, "a", "allow-session").approvals).toEqual({a: {decision: "allow-session"}, c: {decision: "deny", note: "这个不要"}});
    });

    test("本会话都批准同时选中这批里同一个工具的其余调用，别的工具不动", () => {
        const state = choose(EMPTY_WIZARD, items, "a", "allow-session");
        expect(state.approvals).toEqual({a: {decision: "allow-session"}, c: {decision: "allow-session"}});
    });

    test("以后都允许同样联动", () => {
        const state = choose(EMPTY_WIZARD, items, "a", "allow-always");
        expect(state.approvals).toEqual({a: {decision: "allow-always"}, c: {decision: "allow-always"}});
    });

    test("记规则时只联动记同一条的：别的前缀不动，不能记的不动", () => {
        const shell = (id: string, remember: PendingApprovalView["remember"]): PendingApprovalView => ({...approval(id, "shell"), ...(remember === undefined ? {} : {remember})});
        const batch = [shell("a", {label: "git diff *"}), shell("b", {label: "touch *"}), shell("c", {label: "git diff *"}), shell("d", false)];
        expect(choose(EMPTY_WIZARD, batch, "a", "allow-session").approvals).toEqual({a: {decision: "allow-session"}, c: {decision: "allow-session"}});
    });

    test("以后都允许不选记住范围相同、always 为 false 的事项（留给用户逐个定）；本会话都批准照旧跟着选（ui/agent-conversation-view.md 验收 45）", () => {
        const ruled: PendingApprovalView = {...approval("b", "edit"), always: false};
        const batch = [approval("a", "edit"), ruled, approval("c", "edit")];
        expect(choose(EMPTY_WIZARD, batch, "a", "allow-always").approvals).toEqual({a: {decision: "allow-always"}, c: {decision: "allow-always"}});
        expect(choose(EMPTY_WIZARD, batch, "a", "allow-session").approvals).toEqual({a: {decision: "allow-session"}, b: {decision: "allow-session"}, c: {decision: "allow-session"}});
    });

    test("按工具 id 选画法：插件里显示名叫 shell、edit、write 的工具不被画成命令或改文件；没有工具 id 的宿主按显示名", () => {
        const plugin = (tool: string, id: string): PendingApprovalView => ({...approval("p", tool), toolId: id});
        expect(approvalDrawing(plugin("shell", "nbook.agent.shell"))).toBe("shell");
        expect(approvalDrawing(plugin("write", "nbook.agent.write"))).toBe("edit");
        expect(approvalDrawing(plugin("edit", "nbook.agent.edit-replace"))).toBe("edit");
        expect(approvalDrawing(plugin("shell", "acme.tools.shell"))).toBe("other");
        expect(approvalDrawing(plugin("edit", "acme.tools.edit"))).toBe("other");
        expect(approvalDrawing(plugin("write", "nbook.canon.write"))).toBe("other");
        expect(approvalDrawing(approval("p", "shell"))).toBe("shell");
        expect(approvalDrawing(approval("p", "write"))).toBe("edit");
        expect(approvalDrawing(approval("p", "grep"))).toBe("other");
    });

    test("卡上写的名字：宿主给了标题写标题，否则写显示名", () => {
        expect(approvalLabel({tool: "write"})).toBe("write");
        expect(approvalLabel({tool: "write", title: "修改设定"})).toBe("修改设定");
    });

    test("本会话都批准按工具 id 认同一个工具：显示名都是 write 的 canon 写入与内置 write 互不带过去", () => {
        const canon = (id: string): PendingApprovalView => ({...approval(id, "write"), toolId: "nbook.canon.write"});
        const builtin = (id: string): PendingApprovalView => ({...approval(id, "write"), toolId: "nbook.agent.write"});
        const batch = [canon("a"), builtin("b"), canon("c"), builtin("d")];
        expect(choose(EMPTY_WIZARD, batch, "a", "allow-session").approvals).toEqual({a: {decision: "allow-session"}, c: {decision: "allow-session"}});
        expect(choose(EMPTY_WIZARD, batch, "b", "allow-always").approvals).toEqual({b: {decision: "allow-always"}, d: {decision: "allow-always"}});
    });

    test("下一个没选的：往后找，转一圈；都选了是 null", () => {
        const state = choose(EMPTY_WIZARD, items, "b", "allow");
        expect(nextUnchosen(state, items, 0)).toBe(2);
        expect(nextUnchosen(state, items, 2)).toBe(0);
        expect(nextUnchosen(choose(choose(state, items, "a", "allow"), items, "c", "allow"), items, 0)).toBeNull();
    });

    test("宿主放回来读不懂的按空的来", () => {
        expect(readWizardState(null)).toEqual(EMPTY_WIZARD);
        expect(readWizardState("乱的")).toEqual(EMPTY_WIZARD);
        expect(readWizardState({step: 2})).toEqual({...EMPTY_WIZARD, step: 2});
    });
});

describe("提问向导", () => {
    const question = {question: "视角？", options: [{label: "第一人称"}, {label: "第三人称"}]};
    const formQuestion = {...question, form: {type: "object"}};

    test("选了选项、写了其它、填了对的表单才算答了", () => {
        expect(answered(question, undefined)).toBe(false);
        expect(answered(question, {selected: []})).toBe(false);
        expect(answered(question, {selected: [], other: "   "})).toBe(false);
        expect(answered(question, {selected: ["第一人称"]})).toBe(true);
        expect(answered(question, {selected: [], other: "第二人称"})).toBe(true);
        expect(answered(formQuestion, {selected: [], form: {a: 1}})).toBe(true);
        expect(answered(formQuestion, {selected: [], form: {a: 1}, formInvalid: true})).toBe(false);
    });

    test("提交的回答：文字非空，给人看；结构化的值逐题；其它去掉空白", () => {
        const resolution = questionResolution([question, {...question, question: "人物？", multiSelect: true}, formQuestion], [{selected: ["第三人称"]}, {selected: ["第一人称", "第三人称"], other: "  丁 "}, {selected: [], form: {a: 1}}], {other: "其它：", form: "表单："});
        expect(resolution).toEqual({kind: "question", answer: {
            text: '视角？ 第三人称\n人物？ 第一人称、第三人称、其它：丁\n视角？ 表单：{"a":1}',
            data: {answers: [{selected: ["第三人称"]}, {selected: ["第一人称", "第三人称"], other: "丁"}, {selected: [], form: {a: 1}}]},
        }});
    });
});

describe("停靠区", () => {
    const base = {kind: "approval" as const, id: "a", toolCallId: "c", tool: "write", args: {}, preview: {state: "loading" as const}};
    test("带来源的与异步提问进停靠区，其余阻塞", () => {
        expect(isDocked(base)).toBe(false);
        expect(isDocked({...base, source: {sessionId: "s", name: "子", icon: "i"}})).toBe(true);
        expect(isDocked({kind: "question", id: "q", toolCallId: "c", async: true, questions: []})).toBe(true);
    });

    test("宿主放回的状态读不懂的按空的来，第几个只收非负整数", () => {
        expect(readDockState(undefined)).toEqual(EMPTY_DOCK);
        expect(readDockState("坏的")).toEqual(EMPTY_DOCK);
        expect(readDockState({collapsed: true, index: -1})).toEqual({...EMPTY_DOCK, collapsed: true});
        expect(readDockState({index: 2, wizard: {step: 1}})).toMatchObject({index: 2, wizard: {step: 1, approvals: {}}});
    });
});
