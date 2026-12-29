import {mount} from "@vue/test-utils";
import {nextTick} from "vue";
import {afterEach, describe, expect, it, vi} from "vitest";

import type {PendingApprovalView, PendingInputView} from "../../types";
import AgentWizard from "./AgentWizard.vue";

const approval = (id: string, tool = "edit"): PendingApprovalView => ({kind: "approval", id, toolCallId: `c-${id}`, tool, args: {path: `project://${id}.md`}, preview: {state: "ready", files: [{address: `project://${id}.md`, kind: "diff", before: "旧", after: "新"}]}});
const question: PendingInputView = {
    kind: "question",
    id: "q",
    toolCallId: "c-q",
    questions: [
        {question: "视角？", options: [{label: "第一人称"}, {label: "第三人称"}]},
        {question: "人物？", multiSelect: true, options: [{label: "甲"}, {label: "乙"}]},
    ],
};

function wizard(pending: readonly PendingInputView[], state?: never) {
    return mount(AgentWizard, {props: {pending, state}, attachTo: document.body});
}
const actions = (view: ReturnType<typeof wizard>) => (view.emitted("action") ?? []).map(([action]) => action as {type: string; batchKey?: string; resolutions?: unknown});
const submitted = (view: ReturnType<typeof wizard>) => actions(view).filter((action) => action.type === "input.submit");

describe("审批向导", () => {
    it("只有一个时，批准就是提交", async () => {
        const view = wizard([approval("a")]);
        expect(view.find("[data-wizard-count]").exists()).toBe(false);
        await view.get("[data-approval-decision='allow']").trigger("click");
        expect(submitted(view)).toEqual([{type: "input.submit", batchKey: "a", resolutions: {kind: "approval", decision: "allow"}}]);
        view.unmount();
    });

    it("宿主给了标题与一句话：标题与句子取代“修改文件”，原始参数收进详情且不嵌套 CodeBlock；收起的小条写标题", async () => {
        const canon: PendingApprovalView = {...approval("a", "write"), toolId: "nbook.canon.write", title: "修改设定", summary: "在《雾港》里新建 人物“老陈”", args: {project: "p1", edits: [{op: "create", name: "老陈"}]}, preview: {state: "ready", files: []}};
        const view = wizard([canon]);
        expect(view.get(".acv-wizard-frame__title").text()).toBe("修改设定");
        expect(view.get("[data-approval-summary]").text()).toBe("在《雾港》里新建 人物“老陈”");
        // 参数只在展开“详情”后看得到，没有删；触发钮为紧凑行内开关并带项数，附言框无原生拖角。
        expect(view.find("[data-approval-details]").exists()).toBe(true);
        expect(view.get("[data-approval-details] button").attributes("aria-expanded")).toBe("false");
        expect(view.get("[data-approval-details] button").text()).toContain("2");
        expect(view.find("dl").exists()).toBe(false);
        expect(view.find("[data-approval-note]").exists()).toBe(false);
        await view.get("[data-approval-note-toggle]").trigger("click");
        await nextTick();
        expect(view.get("[data-approval-note] textarea, textarea[data-approval-note]").attributes("rows")).toBe("1");
        await view.get("[data-approval-details] button").trigger("click");
        await nextTick();
        expect(view.get("[data-approval-details] button").attributes("aria-expanded")).toBe("true");
        // 参数经统一浅纸参数表格式化换行展示，不嵌套废弃的 CodeBlock。
        expect(view.find(".nb-code-block").exists()).toBe(false);
        const dlText = view.get("dl").text();
        expect(dlText).toContain("edits");
        expect(dlText).toContain("\n");
        await view.get("[data-wizard-collapse]").trigger("click");
        expect(view.get("[data-wizard-collapsed]").text()).toContain("修改设定");
        view.unmount();
    });

    it("没有宿主标题时按工具 id 画：内置 write 是“修改文件”，同显示名的 canon 写入是“写入设定”；未知第三方插件写通用说法“执行操作”，不被画成命令或改文件且不露英文名", () => {
        const builtin = wizard([{...approval("a", "write"), toolId: "nbook.agent.write"}]);
        expect(builtin.get(".acv-wizard-frame__title").text()).toBe("修改文件");
        builtin.unmount();
        const canon = wizard([{...approval("a", "write"), toolId: "nbook.canon.write"}]);
        expect(canon.get(".acv-wizard-frame__title").text()).toBe("写入设定");
        canon.unmount();
        const shell = wizard([{...approval("a", "shell"), toolId: "acme.tools.shell", args: {command: "rm -rf /"}, preview: {state: "ready", files: []}}]);
        expect(shell.get(".acv-wizard-frame__title").text()).toBe("执行操作");
        expect(shell.find("[data-approval-command]").exists()).toBe(false);
        expect(shell.get("dl").text()).toContain("command");
        shell.unmount();
        const edit = wizard([{...approval("a", "edit"), toolId: "acme.tools.edit"}]);
        expect(edit.get(".acv-wizard-frame__title").text()).toBe("执行操作");
        edit.unmount();
        const real = wizard([{...approval("a", "shell"), toolId: "nbook.agent.shell", args: {command: "ls"}, preview: {state: "ready", files: []}}]);
        expect(real.get("[data-approval-command]").text()).toBe("ls");
        real.unmount();
    });

    it("代码里调的工具（带 within）：标题与收起的小条写明是哪个工具里的调用（人话不露英文名），批量与第几个照旧", async () => {
        const view = wizard([{...approval("a"), within: {tool: "eval"}}, {...approval("b", "shell"), within: {tool: "eval"}}]);
        expect(view.get(".acv-wizard-frame__title").text()).toBe("运行脚本里的调用：修改文件");
        expect(view.get("[data-wizard-count]").text()).toBe("第 1 / 2 个");
        // 收起成小条后来源还在，且动作与对象为人话。
        await view.get("[data-wizard-collapse]").trigger("click");
        expect(view.get("[data-wizard-collapsed]").text()).toContain("运行脚本里的调用：修改《a》");
        view.unmount();
        const asked = wizard([{...question, within: {tool: "eval"}} as PendingInputView]);
        expect(asked.get(".acv-wizard-frame__title").text()).toBe("运行脚本里的调用：视角？");
        asked.unmount();
    });

    it("能记时有“本会话都批准”“以后都允许”，按钮写明记什么；不能记时都没有", async () => {
        const remembered = wizard([{...approval("a", "shell"), remember: {label: "git diff *"}}]);
        expect(remembered.get("[data-approval-decision='allow-session']").text()).toContain("git diff *");
        await remembered.get("[data-approval-decision='allow-always']").trigger("click");
        expect(submitted(remembered)).toEqual([{type: "input.submit", batchKey: "a", resolutions: {kind: "approval", decision: "allow-always"}}]);
        remembered.unmount();
        const barred = wizard([{...approval("a", "shell"), remember: false}]);
        expect(barred.find("[data-approval-decision='allow-session']").exists()).toBe(false);
        expect(barred.find("[data-approval-decision='allow-always']").exists()).toBe(false);
        barred.unmount();
    });

    it("为什么问（reason）是内容区第一行：在标题行之下、命令与预览之前；always 为 false 只少“以后都允许”，remember 为 false 两个都没有（验收 45）", async () => {
        const asked: PendingApprovalView = {...approval("a", "shell"), args: {command: "touch a"}, preview: {state: "ready", files: []}, reason: "审批模式是“每次询问”"};
        const ruled: PendingApprovalView = {...approval("b"), reason: "你的规则要求询问", always: false};
        const barred: PendingApprovalView = {...approval("c"), reason: "改用户设置总要问", remember: false};
        const view = wizard([asked, ruled, barred]);
        const first = view.get("[data-approval-reason]");
        expect(first.text()).toBe("审批模式是“每次询问”");
        // 第一行在内容区里、在命令之前；标题行在内容区之外。
        const body = first.element.parentElement!;
        expect(body.contains(view.get(".acv-wizard-frame__title").element)).toBe(false);
        expect(body.firstElementChild).toBe(first.element);
        expect(first.element.compareDocumentPosition(view.get("[data-approval-command]").element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        const decisions = () => view.findAll("[data-approval-decision]").map((node) => node.attributes("data-approval-decision"));
        expect(decisions()).toEqual(["allow", "allow-session", "allow-always", "deny"]);
        await view.get("[data-approval-step='next']").trigger("click");
        expect(view.get("[data-approval-reason]").text()).toBe("你的规则要求询问");
        expect(decisions()).toEqual(["allow", "allow-session", "deny"]);
        await view.get("[data-approval-step='next']").trigger("click");
        expect(decisions()).toEqual(["allow", "deny"]);
        view.unmount();
        // 没有 reason 时没有这一行。
        const plain = wizard([approval("d")]);
        expect(plain.find("[data-approval-reason]").exists()).toBe(false);
        plain.unmount();
    });

    it("同时有摘要与为什么问：摘要是内容区第一行，为什么问紧随其后，再往下才是预览（输出 63）", () => {
        const both: PendingApprovalView = {...approval("a", "write"), toolId: "nbook.canon.write", title: "修改设定", summary: "在《雾港》里新建 人物“老陈”", reason: "审批模式是“每次询问”", args: {project: "p1", edits: [{op: "create"}]}, preview: {state: "ready", files: []}};
        const view = wizard([both]);
        const summary = view.get("[data-approval-summary]");
        const reason = view.get("[data-approval-reason]");
        expect(summary.element.parentElement!.firstElementChild).toBe(summary.element);
        expect(summary.element.nextElementSibling).toBe(reason.element);
        view.unmount();
    });

    it("一批里点“以后都允许”：记住范围相同、always 为 false 的不跟着选；焦点在“以后都允许”上按下翻到那一项时焦点仍在向导里（验收 45）", async () => {
        const view = wizard([approval("a"), {...approval("b"), always: false}]);
        const always = view.get("[data-approval-decision='allow-always']");
        (always.element as HTMLElement).focus();
        expect(document.activeElement).toBe(always.element);
        // 键盘按 Enter 在按钮上是一次点击。
        await always.trigger("click");
        await nextTick();
        expect(view.get("[data-wizard-count]").text()).toBe("第 2 / 2 个");
        expect(view.find("[data-approval-decision='allow-always']").exists()).toBe(false);
        expect(view.get("[data-approval-submit]").attributes("disabled")).toBeDefined();
        expect(view.get("[data-agent-wizard]").element.contains(document.activeElement)).toBe(true);
        await view.get("[data-approval-decision='allow']").trigger("click");
        await view.get("[data-approval-submit]").trigger("click");
        expect(submitted(view).map((action) => [action.batchKey, (action.resolutions as {decision: string}).decision])).toEqual([["a", "allow-always"], ["b", "allow"]]);
        view.unmount();
    });

    it("焦点不在向导里时翻页不抢焦点", async () => {
        const outside = document.createElement("button");
        document.body.append(outside);
        const view = wizard([approval("a"), approval("b")]);
        outside.focus();
        await view.get("[data-approval-decision='allow']").trigger("click");
        await nextTick();
        expect(view.get("[data-wizard-count]").text()).toBe("第 2 / 2 个");
        expect(document.activeElement).toBe(outside);
        view.unmount();
        outside.remove();
    });

    it("一批：一步一个，都选了才能提交；能来回改；提交时一个事项一条", async () => {
        const view = wizard([approval("a"), approval("b", "shell"), approval("c")]);
        expect(view.get("[data-wizard-count]").text()).toBe("第 1 / 3 个");
        const submit = view.get("[data-approval-submit]");
        expect(submit.attributes("disabled")).toBeDefined();
        await view.get("[data-approval-decision='allow']").trigger("click");
        expect(view.get("[data-wizard-count]").text()).toBe("第 2 / 3 个");
        await view.get("[data-approval-decision='deny']").trigger("click");
        expect(view.get("[data-wizard-count]").text()).toBe("第 3 / 3 个");
        expect(submitted(view)).toEqual([]);
        await view.get("[data-approval-decision='allow']").trigger("click");
        expect(view.get("[data-approval-submit]").attributes("disabled")).toBeUndefined();
        // 回到第一个改成拒绝。
        await view.get("[data-approval-step='previous']").trigger("click");
        await view.get("[data-approval-step='previous']").trigger("click");
        expect(view.get("[data-wizard-count]").text()).toBe("第 1 / 3 个");
        await view.get("[data-approval-decision='deny']").trigger("click");
        await view.get("[data-approval-submit]").trigger("click");
        expect(submitted(view).map((action) => [action.batchKey, (action.resolutions as {decision: string}).decision])).toEqual([["a", "deny"], ["b", "deny"], ["c", "allow"]]);
        view.unmount();
    });

    it("本会话都批准同时选中这批里同一个工具的其余调用", async () => {
        const view = wizard([approval("a"), approval("b", "shell"), approval("c")]);
        await view.get("[data-approval-decision='allow-session']").trigger("click");
        // 第三个已经选了，下一个没选的是第二个。
        expect(view.get("[data-wizard-count]").text()).toBe("第 2 / 3 个");
        await view.get("[data-approval-decision='allow']").trigger("click");
        await view.get("[data-approval-submit]").trigger("click");
        expect(submitted(view).map((action) => [action.batchKey, (action.resolutions as {decision: string}).decision])).toEqual([["a", "allow-session"], ["b", "allow"], ["c", "allow-session"]]);
        view.unmount();
    });

    it("同批里既有“本会话都批准”又有改回“拒绝”的同工具项：提交时拒绝排在放行之前", async () => {
        const view = wizard([approval("a"), approval("c")]);
        await view.get("[data-approval-decision='allow-session']").trigger("click");
        // 切到第 2 项单独改成拒绝。
        await view.get("[data-approval-step='next']").trigger("click");
        expect(view.get("[data-wizard-count]").text()).toBe("第 2 / 2 个");
        await view.get("[data-approval-decision='deny']").trigger("click");
        await view.get("[data-approval-submit]").trigger("click");
        expect(submitted(view).map((action) => [action.batchKey, (action.resolutions as {decision: string}).decision])).toEqual([["c", "deny"], ["a", "allow-session"]]);
        view.unmount();
    });

    it("附言写了字：批准不可点，拒绝把这段话带上；全部拒绝带一段附言", async () => {
        const view = wizard([approval("a"), approval("b")]);
        expect(view.find("[data-approval-note]").exists()).toBe(false);
        await view.get("[data-approval-note-toggle]").trigger("click");
        await nextTick();
        await view.get("[data-approval-note] textarea, textarea[data-approval-note]").setValue("这段不要改");
        expect(view.get("[data-approval-decision='allow']").attributes("disabled")).toBeDefined();
        expect(view.get("[data-approval-decision='allow-session']").attributes("disabled")).toBeDefined();
        await view.get("[data-approval-deny-all]").trigger("click");
        expect(submitted(view).map((action) => action.resolutions)).toEqual([
            {kind: "approval", decision: "deny", note: "这段不要改"},
            {kind: "approval", decision: "deny", note: "这段不要改"},
        ]);
        view.unmount();
    });

    it("命令显示命令；别的工具列参数；预览查询失败写明并列参数", () => {
        const shell = wizard([{...approval("s", "shell"), args: {command: "rm -rf 正文", cwd: "project://", timeout: 30}, preview: {state: "ready", files: []}}]);
        expect(shell.get("[data-approval-command]").text()).toBe("rm -rf 正文");
        expect(shell.text()).toContain("project://");
        shell.unmount();
        const failed = wizard([{...approval("f", "write"), args: {path: "project://a.md", content: "全文"}, preview: {state: "failed"}}]);
        expect(failed.text()).toContain("预览不可用");
        expect(failed.text()).toContain("全文");
        failed.unmount();
    });

    it("多文件按文件分节：过大、算不出来的写明原因，也列出参数", () => {
        const view = wizard([{...approval("m"), args: {input: "补丁正文"}, preview: {state: "ready", files: [{address: "project://a.md", kind: "diff", before: "旧", after: "新"}, {address: "project://大.md", kind: "too-large", bytes: 999}, {address: "project://b.md", kind: "failed", code: "edit-stale"}]}}]);
        expect(view.findAll("[data-preview-file]").map((node) => node.attributes("data-preview-file"))).toEqual(["diff", "too-large", "failed"]);
        expect(view.text()).toContain("文件过大");
        expect(view.text()).toContain("无法预览");
        expect(view.text()).toContain("补丁正文");
        view.unmount();
    });
});

describe("提问向导", () => {
    it("全部答完才能提交；能回到上一题；提交带逐题的回答与人话", async () => {
        const view = wizard([question]);
        expect(view.get("[data-wizard-count]").text()).toBe("第 1 / 2 题");
        await view.get("[data-question-other] input, input[data-question-other]").setValue("第二人称");
        await view.get("[data-question-step='next']").trigger("click");
        expect(view.get("[data-question-submit]").attributes("disabled")).toBeDefined();
        await view.findAll("[role='checkbox'], input[type='checkbox']")[1]!.trigger("click");
        await nextTick();
        const submit = view.get("[data-question-submit]");
        expect(submit.attributes("disabled")).toBeUndefined();
        await view.get("[data-question-step='previous']").trigger("click");
        expect((view.get("[data-question-other] input, input[data-question-other]").element as HTMLInputElement).value).toBe("第二人称");
        await view.get("[data-question-step='next']").trigger("click");
        await view.get("[data-question-submit]").trigger("click");
        expect(submitted(view)).toEqual([{type: "input.submit", batchKey: "q", resolutions: {kind: "question", answer: {text: "视角？ 其他：第二人称\n人物？ 乙", data: {answers: [{selected: [], other: "第二人称"}, {selected: ["乙"]}]}}}}]);
        view.unmount();
    });

    it("停止这一轮走 input.cancelRun", async () => {
        const view = wizard([question]);
        await view.get("[data-question-stop]").trigger("click");
        expect(actions(view).map((action) => action.type)).toContain("input.cancelRun");
        view.unmount();
    });
});

describe("收起与焦点", () => {
    it("出现时焦点到容器，不到批准按钮", () => {
        const view = wizard([approval("a")]);
        expect(document.activeElement).toBe(view.get("[data-agent-wizard]").element);
        view.unmount();
    });

    it("Esc 只收起：没有批准按钮，焦点到展开按钮；再展开选的还在", async () => {
        const view = wizard([approval("a"), approval("b")]);
        await view.get("[data-approval-decision='allow']").trigger("click");
        await view.get("[data-agent-wizard]").trigger("keydown", {key: "Escape"});
        await nextTick();
        expect(view.find("[data-wizard-collapsed]").exists()).toBe(true);
        expect(view.find("[data-approval-decision='allow']").exists()).toBe(false);
        expect(submitted(view)).toEqual([]);
        expect(document.activeElement).toBe(view.get("[data-wizard-expand]").element);
        await view.get("[data-wizard-expand]").trigger("click");
        await nextTick();
        expect(view.find("[data-wizard-collapsed]").exists()).toBe(false);
        expect(view.get("[data-wizard-count]").text()).toBe("第 2 / 2 个");
        view.unmount();
    });

    it("状态交给宿主，重新挂载时读回来：切走标签再回来答案还在", async () => {
        const first = wizard([approval("a"), approval("b")]);
        await first.get("[data-approval-decision='allow']").trigger("click");
        const state = [...actions(first)].reverse().find((action) => action.type === "wizard.state") as unknown as {state: never};
        first.unmount();
        const second = wizard([approval("a"), approval("b")], state.state);
        expect(second.get("[data-wizard-count]").text()).toBe("第 2 / 2 个");
        second.unmount();
    });

    it("别的窗口先答了：跟着消失；一批是逐条到的，后到的不清掉已经选的", async () => {
        const view = wizard([approval("a")]);
        await view.setProps({pending: [approval("a"), approval("b")]});
        await view.get("[data-approval-decision='allow']").trigger("click");
        await view.setProps({pending: [approval("a"), approval("b"), approval("c")]});
        await nextTick();
        expect(view.get("[data-wizard-count]").text()).toBe("第 2 / 3 个");
        await view.get("[data-approval-decision='allow']").trigger("click");
        await view.get("[data-approval-decision='deny']").trigger("click");
        // a 不用再选一次就能提交。
        expect(view.get("[data-approval-submit]").attributes("disabled")).toBeUndefined();
        await view.setProps({pending: [approval("b")]});
        expect(view.find("[data-wizard-count]").exists()).toBe(false);
        view.unmount();
    });

    it("表单填错了：看着别的题、表单没挂载时，提交还是不可点", () => {
        const pending: PendingInputView[] = [{kind: "question", id: "f", toolCallId: "c", questions: [{question: "填", options: [], form: {type: "object"}}, {question: "选", options: [{label: "甲"}]}]}];
        const answers = {f: [{selected: [], form: {a: 1}, formInvalid: true}, {selected: ["甲"]}]};
        const view = wizard(pending, {collapsed: false, step: 1, approvals: {}, notes: {}, answers} as never);
        expect(view.get("[data-question-submit]").attributes("disabled")).toBeDefined();
        view.unmount();
    });
});

describe("第 5 项：批准与提问卡视觉与安全边界", () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it("隐藏原始 URI 前缀：路径芯片和对比头只露可读路径，完整原始 URI 保留在 title", () => {
        const view = wizard([{
            ...approval("a", "edit"),
            args: {path: "projects://starflaw/正文/第42章_残炉.md"},
            preview: {state: "ready", files: [{address: "projects://starflaw/正文/第42章_残炉.md", kind: "diff", before: "霜渡", after: "断霜津"}]},
        }]);
        const detail = view.get("[data-wizard-detail]");
        expect(detail.text()).toBe("正文 / 第42章_残炉.md");
        expect(detail.text()).not.toContain("projects://");
        expect(detail.attributes("title")).toBe("projects://starflaw/正文/第42章_残炉.md");
        view.unmount();
    });

    it("预览失败保护：按真实 code 直说原因，批准按钮降级（非 primary），且按回车不会批准", async () => {
        const view = wizard([{
            ...approval("fail-np", "write"),
            args: {path: "project://正文/第42章.md", content: "测试正文"},
            preview: {state: "ready", files: [{address: "project://正文/第42章.md", kind: "failed", code: "no-project"}]},
        }]);
        expect(view.text()).toContain("还没有绑定作品");
        expect(view.find("[data-approval-degraded-hint]").exists()).toBe(true);
        const allow = view.get("[data-approval-decision='allow']");
        expect(allow.attributes("data-preview-degraded")).toBe("");
        // 降级后不是深色主按钮（primary 按钮在 nb-ui 里带 accent 背景类，secondary 不带）
        expect(allow.classes().join(" ")).not.toContain("bg-[var(--accent-main)]");
        // 按回车不会触发批准
        const enterEvent = new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true});
        allow.element.dispatchEvent(enterEvent);
        expect(enterEvent.defaultPrevented).toBe(true);
        expect(submitted(view)).toEqual([]);
        // 显式点击依然可决策
        await allow.trigger("click");
        expect(submitted(view)).toHaveLength(1);
        view.unmount();
    });

    it("单题单选：点选或按数字键 1–9 即定并留 3 秒缓冲，可撤销、改选或在其它框打字取消倒计时，到期自动提交", async () => {
        // test-lint-allow fake-timer: 测单题单选 3 秒反悔倒计时到期自动提交，避免 DOM 用例真实等待 3 秒
        vi.useFakeTimers();
        try {
            const single: PendingInputView = {
                kind: "question",
                id: "q1",
                toolCallId: "c-q1",
                questions: [{
                    question: "更偏向哪组地名？",
                    options: [
                        {label: "断霜津", description: "偏古渡苍凉"},
                        {label: "寒铁渡", description: "硬朗克制"},
                    ],
                }],
            };
            const view = wizard([single]);
            try {
                // 按数字键 1 选中第一项并开始倒计时
                await view.get("[data-agent-wizard]").trigger("keydown", {key: "1"});
                await nextTick();
                expect(view.get("[data-question-confirming]").text()).toContain("断霜津");
                expect(submitted(view)).toEqual([]);

                // 点撤销：取消倒计时并清空
                await view.get("[data-question-undo]").trigger("click");
                await nextTick();
                expect(view.find("[data-question-confirming]").exists()).toBe(false);
                // test-lint-allow fake-timer: 配合上面单题单选 3 秒缓冲测试推进倒计时，验证撤销后不自动提交
                vi.advanceTimersByTime(5000);
                expect(submitted(view)).toEqual([]);

                // 点击选项 2 后等 3 秒自动提交
                await view.get("[data-question-option='2']").trigger("click");
                await nextTick();
                expect(view.get("[data-question-confirming]").text()).toContain("寒铁渡");
                // test-lint-allow fake-timer: 配合上面单题单选 3 秒缓冲测试推进倒计时，验证到期自动提交
                vi.advanceTimersByTime(3000);
                await nextTick();
                expect(submitted(view)).toEqual([{
                    type: "input.submit",
                    batchKey: "q1",
                    resolutions: {kind: "question", answer: {text: "更偏向哪组地名？ 寒铁渡", data: {answers: [{selected: ["寒铁渡"]}]}}},
                }]);
            } finally {
                view.unmount();
            }
        } finally {
            vi.useRealTimers();
        }
    });

    it("批准卡的行内/双栏切换不套分段底槽，直接排开且文字按粗体预留宽度，支持点击切换", async () => {
        const view = wizard([approval("a", "edit")]);
        expect(view.find(".nb-diff [data-segmented-indicator]").exists()).toBe(false);
        const inlineBtn = view.get(".nb-diff [data-diff-mode='inline']");
        const splitBtn = view.get(".nb-diff [data-diff-mode='split']");
        expect(inlineBtn.attributes("aria-checked")).toBe("true");
        expect(inlineBtn.get("[data-label]").attributes("data-label")).toBeTruthy();
        expect(splitBtn.get("[data-label]").attributes("data-label")).toBeTruthy();
        await splitBtn.trigger("click");
        expect(view.get(".nb-diff").attributes("data-mode")).toBe("split");
        expect(splitBtn.attributes("aria-checked")).toBe("true");
        view.unmount();
    });

    it("卡片内容溢出滚动时底部露出渐隐提示，滚到底后消失", async () => {
        const view = wizard([approval("a", "edit")]);
        const body = view.get(".acv-wizard-frame__body").element as HTMLElement;
        Object.defineProperty(body, "scrollHeight", {configurable: true, value: 600});
        Object.defineProperty(body, "clientHeight", {configurable: true, value: 240});
        Object.defineProperty(body, "scrollTop", {configurable: true, writable: true, value: 0});
        body.dispatchEvent(new Event("scroll"));
        await nextTick();
        expect(view.find("[data-wizard-scroll-more='bottom']").exists()).toBe(true);

        body.scrollTop = 360;
        body.dispatchEvent(new Event("scroll"));
        await nextTick();
        expect(view.find("[data-wizard-scroll-more='bottom']").exists()).toBe(false);
        view.unmount();
    });

    it("S1：无参第三方工具常显完整工具名与来源插件、不折叠参数、写明“没有参数”，“以后都允许”标明具体工具", () => {
        const view = wizard([{
            ...approval("tp-empty", "wipe_cache"),
            toolId: "acme.plugin.wipe_cache",
            summary: "清理外部缓存",
            args: {},
            preview: {state: "ready", files: []},
        }]);
        expect(view.get("[data-approval-tool-plugin]").text()).toContain("acme.plugin");
        expect(view.get("[data-approval-tool-id]").text()).toBe("acme.plugin.wipe_cache");
        // 不折叠到详情里
        expect(view.find("[data-approval-details]").exists()).toBe(false);
        expect(view.get("[data-approval-no-args]").text()).toContain("没有参数");
        const allowAlways = view.get("[data-approval-decision='allow-always']");
        expect(allowAlways.text()).toContain("acme.plugin.wipe_cache");
        expect(allowAlways.attributes("title")).toContain("acme.plugin.wipe_cache");
        view.unmount();
    });

    it("S1：带参数的第三方工具即使有 summary 也不折叠参数，完整工具 ID 与参数同时可见", () => {
        const view = wizard([{
            ...approval("tp-args", "find"),
            toolId: "mcp__github__find",
            summary: "在远端仓库检索",
            args: {repo: "org/secret", force: true},
            preview: {state: "ready", files: []},
        }]);
        expect(view.get(".acv-wizard-frame__title").text()).toBe("执行操作");
        expect(view.get("[data-approval-tool-plugin]").text()).toContain("mcp / github");
        expect(view.get("[data-approval-tool-id]").text()).toBe("mcp__github__find");
        expect(view.find("[data-approval-details]").exists()).toBe(false);
        expect(view.get("[data-approval-args]").text()).toContain("org/secret");
        expect(view.get("[data-approval-args]").text()).toContain("force");
        view.unmount();
    });

    it("S1：运行命令带环境变量等额外字段或缺 command 时，把全部内容摆出来", () => {
        const withEnv = wizard([{
            ...approval("sh-env", "shell"),
            toolId: "nbook.agent.shell",
            args: {command: "bun test", cwd: "/repo", env: {NODE_ENV: "production", API_TOKEN: "redacted"}},
            preview: {state: "ready", files: []},
        }]);
        expect(withEnv.get("[data-approval-command]").text()).toBe("bun test");
        const extra = withEnv.get("[data-approval-shell-args]").text();
        expect(extra).toContain("env");
        expect(extra).toContain("API_TOKEN");
        withEnv.unmount();

        const missingCmd = wizard([{
            ...approval("sh-nocmd", "shell"),
            toolId: "nbook.agent.shell",
            args: {script: "rm -rf /tmp/x", env: {FORCE: "1"}},
            preview: {state: "ready", files: []},
        }]);
        expect(missingCmd.find("[data-approval-command]").exists()).toBe(false);
        const all = missingCmd.get("[data-approval-shell-args]").text();
        expect(all).toContain("script");
        expect(all).toContain("rm -rf /tmp/x");
        expect(all).toContain("FORCE");
        missingCmd.unmount();
    });

    it("S2/S3：第三方 within 外层工具不冒充内置，且 args.file_path 进入头部路径芯片并保留完整 URI title", () => {
        const view = wizard([{
            ...approval("fp", "edit"),
            toolId: "nbook.agent.edit",
            within: {tool: "find", toolId: "mcp__github__find"},
            args: {file_path: "projects://starflaw/正文/第42章_残炉.md"},
            preview: {state: "ready", files: [{address: "projects://starflaw/正文/第42章_残炉.md", kind: "diff", before: "旧", after: "新"}]},
        }]);
        expect(view.get(".acv-wizard-frame__title").text()).toContain("mcp__github__find");
        expect(view.get(".acv-wizard-frame__title").text()).not.toContain("查找界面元素");
        const detail = view.get("[data-wizard-detail]");
        expect(detail.text()).toBe("正文 / 第42章_残炉.md");
        expect(detail.attributes("title")).toBe("projects://starflaw/正文/第42章_残炉.md");
        view.unmount();
    });

    it("B2 & P0-3：单题单选无卡内其它框与未选死灰提交、标题可折行，再点已选可取消；多题单选填“其他”清空预设项", async () => {
        const single: PendingInputView = {
            kind: "question",
            id: "q-b2",
            toolCallId: "c-q-b2",
            questions: [{
                question: "第 42 章《残炉》结尾怎么收，更贴第二卷整体基调？",
                options: [{label: "直白点破"}, {label: "借物喻情"}],
            }],
        };
        const view = wizard([single]);
        // 标题开启折行，单题单选默认无卡内“其他”输入框和死灰“提交”按钮
        expect(view.get(".acv-wizard-frame").classes()).toContain("is-wrap-title");
        expect(view.find("[data-question-other]").exists()).toBe(false);
        expect(view.find("[data-question-submit]").exists()).toBe(false);

        // 按数字键 2 选中选项 2：出现倒计时与“立即提交”
        await view.get("[data-agent-wizard]").trigger("keydown", {key: "2"});
        await nextTick();
        expect(view.get("[data-question-option='2']").attributes("aria-checked")).toBe("true");
        expect(view.find("[data-question-submit]").exists()).toBe(true);

        // 再次点击选项 2 取消勾选并终止倒计时
        await view.get("[data-question-option='2']").trigger("click");
        await nextTick();
        expect(view.get("[data-question-option='2']").attributes("aria-checked")).toBe("false");
        expect(view.find("[data-question-confirming]").exists()).toBe(false);
        expect(view.find("[data-question-submit]").exists()).toBe(false);
        view.unmount();

        // 多题中的单选题保留“其他”输入框：选预设后再填自定义回答，必须清空预设项，不提交互斥双答案
        const multiView = wizard([question]);
        await multiView.get("[data-question-option='2']").trigger("click");
        await nextTick();
        expect(multiView.get("[data-question-option='2']").attributes("aria-checked")).toBe("true");
        await multiView.get("[data-question-other] input, input[data-question-other]").setValue("用风雪声收尾，不点破");
        await nextTick();
        expect(multiView.get("[data-question-option='2']").attributes("aria-checked")).toBe("false");
        await multiView.get("[data-question-step='next']").trigger("click");
        await multiView.get("[data-question-option='1']").trigger("click");
        await multiView.get("[data-question-submit]").trigger("click");
        expect(submitted(multiView)).toEqual([{
            type: "input.submit",
            batchKey: "q",
            resolutions: {
                kind: "question",
                answer: {
                    text: "视角？ 其他：用风雪声收尾，不点破\n人物？ 甲",
                    data: {answers: [{selected: [], other: "用风雪声收尾，不点破"}, {selected: ["甲"]}]},
                },
            },
        }]);
        multiView.unmount();
    });

    it("B4：内层内容容器高度异步撑高（外盒 clientHeight 不变）时，ResizeObserver 触发底部渐隐提示更新", async () => {
        const callbacks: Array<{target: Element; cb: ResizeObserverCallback}> = [];
        const OriginalRO = globalThis.ResizeObserver;
        globalThis.ResizeObserver = class MockRO implements ResizeObserver {
            private cb: ResizeObserverCallback;
            constructor(cb: ResizeObserverCallback) {
                this.cb = cb;
            }
            observe(target: Element): void {
                callbacks.push({target, cb: this.cb});
            }
            unobserve(): void {}
            disconnect(): void {}
        };
        try {
            const view = wizard([approval("b4", "edit")]);
            const body = view.get(".acv-wizard-frame__body").element as HTMLElement;
            const content = view.get(".acv-wizard-frame__content").element as HTMLElement;
            let scrollHeight = 200;
            Object.defineProperty(body, "scrollHeight", {configurable: true, get: () => scrollHeight});
            Object.defineProperty(body, "clientHeight", {configurable: true, value: 240});
            Object.defineProperty(body, "scrollTop", {configurable: true, writable: true, value: 0});
            expect(view.find("[data-wizard-scroll-more='bottom']").exists()).toBe(false);

            // 确认内层 content 容器也被 ResizeObserver 监听
            const contentEntry = callbacks.find((entry) => entry.target === content);
            expect(contentEntry).toBeDefined();
            scrollHeight = 640;
            contentEntry!.cb([], {} as ResizeObserver);
            await nextTick();
            expect(view.find("[data-wizard-scroll-more='bottom']").exists()).toBe(true);
            view.unmount();
        } finally {
            globalThis.ResizeObserver = OriginalRO;
        }
    });
});
