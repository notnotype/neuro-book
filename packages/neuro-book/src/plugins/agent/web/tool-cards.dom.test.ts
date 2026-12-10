/**
 * 插件的工具卡片（docs/specs/agent/contributions.md 输出 28）：贡献点校验、接收者的核对与登记项、卡片组件拿到的属性。
 * 接收者用真的句柄形状；组件是真的 Vue 组件，经注册表里生成的登记项挂载。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {describe, expect, it} from "vitest";
import {defineComponent, h} from "vue";
import type {ContributionDescriptor} from "@notnotype/nb-runtime/plugins";
import type {ToolCallView} from "@notnotype/nb-agent-ui";

import {validateToolCardContribution} from "../shared/tool-card-point";
import {createToolCards} from "./tool-cards";

const descriptor = (patch: Partial<ContributionDescriptor> = {}): ContributionDescriptor => ({capability: "agent.toolCards", id: "nbook.feedback.card", plugin: "nbook.feedback", location: "browser", declaration: {tool: "nbook.feedback.feedback_draft", presentation: "node"}, ...patch} as ContributionDescriptor);

const Card = defineComponent({
    props: {call: {type: Object, required: true}, sessionId: {type: String, default: null}},
    setup: (props) => () => h("div", {"data-card": "x"}, `${(props.call as ToolCallView).name}|${String(props.sessionId)}`),
});

function handle(patch: Record<string, unknown> = {}, load: () => Promise<unknown> = async () => ({default: Card})) {
    return {capability: "agent.toolCards", id: "nbook.feedback.card", plugin: "nbook.feedback", entry: "browser", generation: 1, kind: "entry" as const, declaration: {tool: "nbook.feedback.feedback_draft", presentation: "node" as const}, published: true, implementation: () => ({load}), ...patch};
}

describe("贡献点校验", () => {
    it("只接受浏览器入口的、形状对的声明", () => {
        expect(validateToolCardContribution(descriptor())).toBeNull();
        expect(validateToolCardContribution(descriptor({location: "server"}))).toContain("browser");
        expect(validateToolCardContribution(descriptor({declaration: {tool: "x", presentation: "banner"}}))).toContain("invalid");
        expect(validateToolCardContribution(descriptor({declaration: {tool: "", presentation: "line"}}))).toContain("invalid");
        expect(validateToolCardContribution(descriptor({declaration: {tool: "x", presentation: "line", extra: 1}}))).toContain("invalid");
    });
});

describe("接收者", () => {
    it("发布后按工具 id 登记，撤回后消失", () => {
        const reports: string[] = [];
        const cards = createToolCards((_code, message) => reports.push(message));
        const receiver = cards.receiver();
        const published = handle();
        receiver.published?.(published as never, undefined as never);
        expect(cards.entries.value.map((entry) => [entry.toolIds, entry.presentation])).toEqual([[["nbook.feedback.feedback_draft"], "node"]]);
        receiver.revoke?.(published as never, undefined as never, "activation-stopped");
        expect(cards.entries.value).toEqual([]);
        expect(reports).toEqual([]);
    });

    it("不合格的贡献不生效并写诊断：别人的工具、非内置插件", () => {
        const reports: string[] = [];
        const cards = createToolCards((code, message) => reports.push(`${code}:${message}`));
        const receiver = cards.receiver();
        receiver.published?.(handle({id: "nbook.feedback.other", declaration: {tool: "nbook.agent.read", presentation: "line"}}) as never, undefined as never);
        receiver.published?.(handle({id: "third.card", plugin: "third", declaration: {tool: "third.t", presentation: "line"}}) as never, undefined as never);
        expect(cards.entries.value).toEqual([]);
        expect(reports).toHaveLength(2);
        expect(reports.every((line) => line.startsWith("tool-card-invalid:"))).toBe(true);
    });

    // 同一个工具的两条贡献：两条都不生效、各写一条诊断，与发布先后（也与 id 的字典序）无关；撤回一条后另一条恢复。
    it.each([
        {name: "id 小的先发布", order: ["nbook.feedback.card", "nbook.feedback.card2"]},
        {name: "id 大的先发布", order: ["nbook.feedback.card2", "nbook.feedback.card"]},
    ])("同一工具的两条贡献（$name）：都不生效，各写 tool-card-invalid；撤回一条后另一条生效", ({order}) => {
        const reports: string[] = [];
        const cards = createToolCards((code, message) => reports.push(`${code}:${message}`));
        const receiver = cards.receiver();
        const [first, second] = order.map((id) => handle({id}));
        receiver.published?.(first as never, undefined as never);
        expect(cards.entries.value.map((entry) => entry.id)).toEqual([order[0]]);
        expect(reports).toEqual([]);

        receiver.published?.(second as never, undefined as never);
        expect(cards.entries.value).toEqual([]);
        expect(reports).toHaveLength(2);
        expect(reports.every((line) => line.startsWith("tool-card-invalid:"))).toBe(true);
        expect(order.every((id) => reports.some((line) => line.includes(`Tool card ${id} `)))).toBe(true);

        receiver.revoke?.(second as never, undefined as never, "activation-stopped");
        expect(cards.entries.value.map((entry) => entry.id)).toEqual([order[0]]);
        expect(reports).toHaveLength(2);
    });

    it("自己就无效的贡献（别人的工具、非内置插件）不算对手：合法的那条照常生效", () => {
        const reports: string[] = [];
        const cards = createToolCards((code) => reports.push(code));
        const receiver = cards.receiver();
        // 别的内置插件声明了同一个工具 id（不是它自己的工具），id 排在合法那条前面。
        receiver.published?.(handle({id: "nbook.a.card", plugin: "nbook.a"}) as never, undefined as never);
        receiver.published?.(handle({id: "third.card", plugin: "third"}) as never, undefined as never);
        receiver.published?.(handle() as never, undefined as never);
        expect(cards.entries.value.map((entry) => entry.id)).toEqual(["nbook.feedback.card"]);
        expect(reports).toEqual(["tool-card-invalid", "tool-card-invalid"]);
    });

    it("没有 load 的实现不生效", () => {
        const reports: string[] = [];
        const cards = createToolCards((code) => reports.push(code));
        cards.receiver().published?.(handle({implementation: () => ({})}) as never, undefined as never);
        expect(cards.entries.value).toEqual([]);
        expect(reports).toEqual(["tool-card-invalid"]);
    });
});

describe("卡片组件", () => {
    const call = {id: "c1", name: "feedback_draft", toolId: "nbook.feedback.feedback_draft"} as unknown as ToolCallView;

    it("加载后收到调用与会话编号；没有选中会话时是 null", async () => {
        const cards = createToolCards(() => undefined);
        cards.receiver().published?.(handle() as never, undefined as never);
        const component = cards.entries.value[0]!.node!;
        const withSession = mount(component, {props: {call, ctx: {session: {id: "s-1"}}}});
        await flushPromises();
        expect(withSession.get("[data-card]").text()).toBe("feedback_draft|s-1");
        const without = mount(component, {props: {call, ctx: {}}});
        await flushPromises();
        expect(without.get("[data-card]").text()).toBe("feedback_draft|null");
    });

    it("加载失败写 tool-card-failed，画成只有工具名的一行", async () => {
        const reports: string[] = [];
        const cards = createToolCards((code) => reports.push(code));
        cards.receiver().published?.(handle({}, async () => {throw new Error("boom");}) as never, undefined as never);
        const mounted = mount(cards.entries.value[0]!.node!, {props: {call, ctx: {}}});
        await flushPromises();
        expect(reports).toEqual(["tool-card-failed"]);
        expect(mounted.get("[data-tool-card-failed]").text()).toBe("feedback_draft");
    });
});
