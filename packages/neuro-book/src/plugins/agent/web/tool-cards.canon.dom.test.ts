/**
 * 写设定（`nbook.canon.write`）经真实的 `agent.toolCards` 接收者登记（docs/specs/agent/contributions.md 输出 28、conversation.md 输出 71）：
 * 声明与实现取自 canon 的真入口（`canon/web/tool-cards.ts`），调用是真实写设定调用的形状（`toolId`、`args`）。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {createAgentViewRegistry} from "@notnotype/nb-agent-ui";
import type {AssistantMessageView, ToolCallView, UserMessageView} from "@notnotype/nb-agent-ui";
import {builtinContributions} from "@notnotype/nb-agent-ui/vue";
import {buildTurns} from "@notnotype/nb-agent-ui/lab";
import type {ChainBlock} from "@notnotype/nb-agent-ui/lab";
import type {ContributionHandle} from "@notnotype/nb-runtime/plugins";
import {afterEach, describe, expect, it, vi} from "vitest";

import {AGENT_TOOL_IDS} from "nbook/plugins/canon/backend/agent-tools";
import {canonCatalogs} from "nbook/plugins/canon/web/text";
import {canonToolCardsEntry, LOOKUP_CARD, READ_CARD, READ_CARD_IMPLEMENTATION, TREE_CARD, WRITE_CARD, WRITE_CARD_IMPLEMENTATION} from "nbook/plugins/canon/web/tool-cards";
import {provideWriteLineEnv} from "nbook/plugins/canon/web/write-line-env";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {TOOL_CARDS_POINT} from "../shared/tool-card-point";
import type {AgentToolCardDeclaration, AgentToolCardImplementation} from "../shared/tool-card-point";
import {createToolCards} from "./tool-cards";

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0).reverse()) dispose();
    document.body.innerHTML = "";
});

/** 把 canon 真入口里的声明与实现发布给真实的接收者（四张卡都发布）。 */
function published() {
    const reports: string[] = [];
    const cards = createToolCards((code, message) => reports.push(`${code}: ${message}`));
    const implementations: Record<string, AgentToolCardImplementation> = {[WRITE_CARD]: WRITE_CARD_IMPLEMENTATION, [READ_CARD]: READ_CARD_IMPLEMENTATION, [LOOKUP_CARD]: READ_CARD_IMPLEMENTATION, [TREE_CARD]: READ_CARD_IMPLEMENTATION};
    for (const contribution of canonToolCardsEntry.contributions ?? []) {
        expect(contribution.capability).toBe(TOOL_CARDS_POINT);
        cards.receiver().published?.({
            capability: TOOL_CARDS_POINT,
            id: contribution.id,
            plugin: "nbook.canon",
            entry: "tool-cards",
            generation: 1,
            kind: "entry",
            declaration: contribution.declaration as AgentToolCardDeclaration,
            published: true,
            implementation: (): AgentToolCardImplementation => implementations[contribution.id]!,
        } as unknown as ContributionHandle<AgentToolCardDeclaration, AgentToolCardImplementation>, undefined as never);
    }
    return {cards, reports};
}

describe("canon 的写设定卡经 agent.toolCards 登记", () => {
    it("声明的四个工具就是 canon 的工具 id，接收者都认（没有诊断）；都折进过程", () => {
        const {cards, reports} = published();
        expect(reports).toEqual([]);
        expect(cards.entries.value.map((entry) => [entry.toolIds?.[0], entry.presentation]).sort()).toEqual(
            [AGENT_TOOL_IDS.write, AGENT_TOOL_IDS.read, AGENT_TOOL_IDS.lookup, AGENT_TOOL_IDS.tree].map((id) => [id, "line"]).sort(),
        );
    });

    it("行标题按调用写，折叠行写“改了设定”“查了设定”；折叠行不再把查设定算进“读了 N 个文件”", () => {
        const {cards} = published();
        const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs});
        const entryOf = (toolId: string) => cards.entries.value.find((entry) => entry.toolIds?.[0] === toolId)!;
        const write = entryOf(AGENT_TOOL_IDS.write);
        const view = (status: ToolCallView["status"], args: ToolCallView["args"] = {title: "改", edits: [{op: "create", name: "甲", kind: "人物"}]}) => ({id: "c1", name: "write", toolId: AGENT_TOOL_IDS.write, status, args}) as ToolCallView;
        expect((["running", "success", "denied", "error"] as const).map((status) => port.t(write.labelOf!(view(status))))).toEqual(["正在改设定", "改了设定", "没改设定", "改设定没成功"]);
        expect(port.t(write.labelOf!(view("success", {title: "撤", revert: {revision: "r1"}})))).toBe("还原了设定");
        expect(port.t(write.phrase!([view("success")])!)).toBe("改了设定");
        const read = entryOf(AGENT_TOOL_IDS.read);
        expect(port.t(read.labelOf!({...view("success", {entry: "甲"}), name: "read", toolId: AGENT_TOOL_IDS.read}))).toBe("查了设定");
        expect(port.t(read.phrase!([view("success", {entry: "甲"})])!)).toBe("查了设定");
        // 查设定的卡没有展开组件：画对话视图的默认详情（原始参数与结果）。
        expect([read.detail, read.node]).toEqual([undefined, undefined]);
        expect(read.effects).toBeUndefined();
    });

    it("审批卡的标题与一句话取自参数，中英文各一份；写设定以外的工具没有", () => {
        const {cards} = published();
        const args = {title: "建老陈", project: "雾港", edits: [{op: "create", name: "老陈", kind: "人物"}]};
        const zh = testTextPort("zh-CN", {"nbook.canon": canonCatalogs});
        const en = testTextPort("en-US", {"nbook.canon": canonCatalogs});
        const translated = (port: typeof zh) => {
            const card = cards.approval(AGENT_TOOL_IDS.write, args, (value) => port.t(value));
            return card === undefined ? undefined : {title: port.t(card.title), summary: port.t(card.summary)};
        };
        expect(translated(zh)).toEqual({title: "修改设定", summary: "在《雾港》里新建 人物“老陈”"});
        expect(translated(en)).toEqual({title: "Edit canon", summary: "In “雾港”: Create 人物 “老陈”"});
        // 同时给了 revert 与 edits：后端只执行 revert，审批卡也只写还原。
        const both = cards.approval(AGENT_TOOL_IDS.write, {...args, revert: {revision: "r1"}}, (value) => zh.t(value));
        expect(both === undefined ? undefined : zh.t(both.summary)).toBe("在《雾港》里还原一次修订");
        expect(cards.approval(AGENT_TOOL_IDS.read, args, (value) => String(value))).toBeUndefined();
        expect(cards.approval("nbook.agent.write", args, (value) => String(value))).toBeUndefined();
    });

    it("展开的一行用真实调用画出同一句话", async () => {
        const {cards} = published();
        const entry = cards.entries.value.find((candidate) => candidate.toolIds?.[0] === AGENT_TOOL_IDS.write);
        const call = {id: "c1", name: "write", toolId: AGENT_TOOL_IDS.write, status: "success", args: {title: "建老陈", edits: [{op: "create", name: "老陈", kind: "人物"}, {op: "set", entry: "老陈", field: "人物.性格", value: "沉稳"}]}} satisfies ToolCallView;
        const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs});
        const wrapper = mount(entry!.detail!, {props: {call, ctx: {session: {id: "s-1"}}}, global: {provide: provideText(port)}, attachTo: document.body});
        cleanup.push(() => wrapper.unmount());
        await vi.waitFor(() => expect(wrapper.find("[data-canon-write-line]").exists()).toBe(true), {timeout: 15_000});
        await flushPromises();
        expect(wrapper.get("[data-canon-write-line]").text()).toBe("新建 1 个、修改 1 个");
        expect(wrapper.find("[data-tool-card-failed]").exists()).toBe(false);
    }, 30_000);
});

describe("折叠行与整轮摘要里的设定（真实登记的四张卡经真实注册表进 buildTurns）", () => {
    const call = (id: string, tool: keyof typeof AGENT_TOOL_IDS, args: ToolCallView["args"], details?: unknown): ToolCallView => ({
        id, name: tool, toolId: AGENT_TOOL_IDS[tool], status: "success", args,
        ...(details === undefined ? {} : {result: {text: "", truncated: false, details}}),
    }) as ToolCallView;
    const turnOf = (toolCalls: ToolCallView[]) => {
        const {cards} = published();
        const registry = createAgentViewRegistry([...builtinContributions, {source: "agent.toolCards", tools: cards.entries.value}]);
        const user: UserMessageView = {kind: "user", id: "u1", timestamp: 1, intent: "normal", blocks: [{kind: "text", text: "查一下"}], contentOmitted: false};
        const calls: AssistantMessageView = {kind: "assistant", id: "a1", timestamp: 2, status: "done", text: "", thinking: "", model: "m", toolCalls, contentOmitted: false};
        const reply: AssistantMessageView = {...calls, id: "a2", timestamp: 3, text: "好了。", toolCalls: []};
        const [turn] = buildTurns({messages: [user, calls, reply], registry, run: {status: "idle", phase: ""}, history: {hasMore: false, loading: false, error: null}, now: 60_000});
        return {turn: turn!, chain: turn!.blocks.find((block): block is ChainBlock => block.kind === "chain")!};
    };

    it("同一轮里查目录、查条目、读设定：折叠行与整轮摘要只写一次“查了设定”，且不剩“其余操作”", () => {
        const {turn, chain} = turnOf([call("c1", "tree", {}), call("c2", "lookup", {names: ["甲"]}), call("c3", "read", {entry: "甲"})]);
        expect(chain.summary).toMatchObject({phrases: [{key: "toolCard.readDone"}], others: 0});
        expect(turn.metrics.phrases).toHaveLength(1);
    });

    it("什么都没改的写入（details.unchanged）不写“改了设定”，也不凭空多出一句；真有改动的照写", () => {
        const noop = call("c1", "write", {title: "改", edits: [{op: "set", entry: "甲", field: "a", value: 1}]}, {unchanged: true, project: "p1"});
        const alone = turnOf([noop]);
        expect(alone.chain.summary.phrases).toEqual([]);
        // 这句被滤光，那次调用仍算进“另有 N 次操作”，折叠行才不会写成什么都没做。
        expect(alone.chain.summary.others).toBe(1);
        expect(alone.turn.metrics.phrases).toEqual([]);
        const mixed = turnOf([noop, call("c2", "write", {title: "建", edits: [{op: "create", name: "乙", kind: "人物"}]}, {revision: "r1", project: "p1"})]);
        expect(mixed.chain.summary.phrases).toHaveLength(1);
        // 同一个渲染器的几次调用合起来问一句，写出来了就都算这一句说到的。
        expect(mixed.chain.summary.others).toBe(0);
    });
});

describe("写设定的结果行里的条目（输出 71 新增 8）", () => {
    const created = {id: "c1", name: "write", toolId: AGENT_TOOL_IDS.write, status: "success", args: {title: "建", project: "雾港", edits: [{op: "create", key: "xia", name: "星瑕", kind: "人物"}]}, result: {text: "", truncated: false, details: {revision: "r2", version: 2, ids: {"tmp:xia": "e1"}, project: "p-book"}}} satisfies ToolCallView;
    const fieldOnly = {...created, args: {title: "改", edits: [{op: "set", entry: "星瑕", field: "a.b", value: 1}]}, result: {text: "", truncated: false, details: {revision: "r3", version: 3, ids: {}, project: "p-book"}}} satisfies ToolCallView;

    /** 窗口绑定的书与点击记下的命令；`bound` 为 null 是没绑书。 */
    function mountLine(call: ToolCallView, bound: string | null, opened: string[] = []) {
        cleanup.push(provideWriteLineEnv({boundProject: () => bound, openEntry: (id) => opened.push(`entry:${id}`), openReceipt: (revision) => opened.push(`receipt:${revision}`)}));
        const {cards} = published();
        const entry = cards.entries.value.find((candidate) => candidate.toolIds?.[0] === AGENT_TOOL_IDS.write)!;
        const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs});
        const wrapper = mount(entry.detail!, {props: {call, ctx: {session: {id: "s-1"}}}, global: {provide: provideText(port)}, attachTo: document.body});
        cleanup.push(() => wrapper.unmount());
        return wrapper;
    }
    const settled = async (wrapper: ReturnType<typeof mountLine>) => {
        await vi.waitFor(() => expect(wrapper.find("[data-canon-write-line]").exists()).toBe(true), {timeout: 15_000});
        await flushPromises();
    };

    it("窗口绑定的就是被写的那本书：新建的条目是可点的名字，点了打开条目页", async () => {
        const opened: string[] = [];
        const wrapper = mountLine(created, "p-book", opened);
        await settled(wrapper);
        expect(wrapper.get("[data-canon-write-entry=\"e1\"]").text()).toContain("星瑕");
        expect(wrapper.get("[data-canon-write-entry=\"e1\"]").text()).toContain("人物");
        // 读屏名带“打开条目”，名字被截断时完整名字也在悬停提示里。
        expect(wrapper.get("[data-canon-write-entry-open]").attributes("aria-label")).toBe("打开条目 星瑕");
        expect(wrapper.get("[data-canon-write-entry-open]").attributes("title")).toBe("星瑕");
        await wrapper.get("[data-canon-write-entry-open]").trigger("click");
        expect(opened).toEqual(["entry:e1"]);
    }, 30_000);

    it("换一本书（或窗口没绑书、结果里没有 project）：名字只是文字，不可点", async () => {
        for (const bound of ["p-other", null]) {
            const wrapper = mountLine(created, bound);
            await settled(wrapper);
            expect(wrapper.get("[data-canon-write-entry-plain]").text()).toBe("星瑕");
            expect(wrapper.find("[data-canon-write-entry-open]").exists()).toBe(false);
            wrapper.unmount();
        }
        const old = {...created, result: {text: "", truncated: false, details: {revision: "r2", ids: {"tmp:xia": "e1"}}}} satisfies ToolCallView;
        const wrapper = mountLine(old, "p-book");
        await settled(wrapper);
        expect(wrapper.find("[data-canon-write-entry-open]").exists()).toBe(false);
    }, 30_000);

    it("只改了字段的：同一本书里给修订回执的入口，别的书没有", async () => {
        const opened: string[] = [];
        const wrapper = mountLine(fieldOnly, "p-book", opened);
        await settled(wrapper);
        await wrapper.get("[data-canon-write-receipt]").trigger("click");
        expect(opened).toEqual(["receipt:r3"]);
        const other = mountLine(fieldOnly, "p-other");
        await settled(other);
        expect(other.find("[data-canon-write-receipt]").exists()).toBe(false);
    }, 30_000);

    it("成功但没有改动的调用（details.unchanged）：同一本书里也只有那句话，没有条目也没有回执入口", async () => {
        const unchanged = {...created, result: {text: "", truncated: false, details: {unchanged: true, project: "p-book"}}} satisfies ToolCallView;
        const wrapper = mountLine(unchanged, "p-book");
        await settled(wrapper);
        expect(wrapper.get("[data-canon-write-summary]").text()).not.toBe("");
        expect(wrapper.find("[data-canon-write-entries]").exists()).toBe(false);
        expect(wrapper.find("[data-canon-write-receipt]").exists()).toBe(false);
        expect(wrapper.find("[data-canon-write-entry-open]").exists()).toBe(false);
    }, 30_000);

    it("没成功的调用（被拒、出错）只有那句话，没有条目与回执", async () => {
        for (const status of ["denied", "error"] as const) {
            const wrapper = mountLine({...created, status}, "p-book");
            await settled(wrapper);
            expect(wrapper.find("[data-canon-write-entries]").exists()).toBe(false);
            expect(wrapper.find("[data-canon-write-receipt]").exists()).toBe(false);
            wrapper.unmount();
        }
    }, 30_000);
});
