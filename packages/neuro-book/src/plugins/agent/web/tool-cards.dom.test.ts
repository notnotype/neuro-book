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
import {createToolCards, translatedApproval} from "./tool-cards";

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

    it("`outcome` 只对常显的卡片有效", () => {
        const cards = createToolCards(() => undefined);
        const receiver = cards.receiver();
        const declared = (presentation: "node" | "card") => handle({id: `nbook.feedback.${presentation}`, declaration: {tool: `nbook.feedback.${presentation}`, presentation, outcome: true}});
        receiver.published?.(declared("node") as never, undefined as never);
        receiver.published?.(declared("card") as never, undefined as never);
        expect(cards.entries.value.map((entry) => [entry.presentation, entry.outcome === true])).toEqual([["card", false], ["node", true]]);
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

describe("一行的写法", () => {
    const call = {id: "c1", name: "feedback_draft", toolId: "nbook.feedback.feedback_draft", status: "success"} as unknown as ToolCallView;
    const failedCall = {...call, status: "error", error: "存不下"} as unknown as ToolCallView;

    it("title 不给时这一行只写工具名；给了就写标题，行尾只在失败时写原因", () => {
        const cards = createToolCards(() => undefined);
        const receiver = cards.receiver();
        receiver.published?.(handle({id: "nbook.feedback.plain", declaration: {tool: "nbook.feedback.feedback_draft", presentation: "line"}}) as never, undefined as never);
        receiver.published?.(handle({id: "nbook.feedback.titled", declaration: {tool: "nbook.feedback.report_issue", presentation: "line", title: "向开发者报告了一个问题"}}) as never, undefined as never);
        const plain = cards.entries.value.find((entry) => entry.id === "nbook.feedback.plain");
        const titled = cards.entries.value.find((entry) => entry.id === "nbook.feedback.titled");
        // 有标题的那条先证明“标题”这条路是通的，没有标题的那条才有对照。
        expect([titled?.label, titled?.summary(call), titled?.summary(failedCall)]).toEqual(["向开发者报告了一个问题", "", "存不下"]);
        expect([plain?.label, plain?.summary(call), plain?.summary(failedCall)]).toEqual(["", "feedback_draft", "feedback_draft"]);
    });
});

describe("按调用写标题与折叠行的一句", () => {
    const view = (patch: Record<string, unknown>): ToolCallView => ({id: "c1", name: "w", toolId: "nbook.feedback.w", status: "success", args: {}, ...patch}) as unknown as ToolCallView;
    const line = {tool: "nbook.feedback.w", presentation: "line" as const, title: "静态标题"};

    it("实现给了 title：行标题按调用的状态、参数与结果的 details 取；返回 undefined 或抛错时退回声明的静态标题", () => {
        const seen: unknown[] = [];
        const cards = createToolCards(() => undefined);
        cards.receiver().published?.(handle({declaration: line, implementation: () => ({title: (call: unknown) => {
            seen.push(call);
            const {status, args} = call as {status: string; args: {fail?: boolean; boom?: boolean}};
            if (args.boom) throw new Error("坏了");
            return args.fail ? undefined : `状态 ${status}`;
        }})}) as never, undefined as never);
        const [entry] = cards.entries.value;
        const label = (call: ToolCallView) => (entry!.labelOf ? entry!.labelOf(call) : entry!.label);
        expect(label(view({status: "denied"}))).toBe("状态 denied");
        expect(label(view({args: {fail: true}}))).toBe("静态标题");
        expect(label(view({args: {boom: true}}))).toBe("静态标题");
        label(view({result: {text: "", truncated: false, details: {project: "p1"}}}));
        expect(seen.at(-1)).toEqual({status: "success", args: {}, details: {project: "p1"}});
    });

    it("实现给了 phrase：折叠行那一句收到这些调用；undefined 或抛错时不写（null）", () => {
        const cards = createToolCards(() => undefined);
        cards.receiver().published?.(handle({declaration: line, implementation: () => ({phrase: (calls: readonly {args: {n?: number; boom?: boolean}}[]) => {
            if (calls.some((call) => call.args.boom)) throw new Error("坏了");
            return calls.length === 0 ? undefined : `共 ${String(calls.length)} 次`;
        }})}) as never, undefined as never);
        const [entry] = cards.entries.value;
        expect(entry!.phrase?.([view({}), view({})])).toBe("共 2 次");
        expect(entry!.phrase?.([])).toBeNull();
        expect(entry!.phrase?.([view({args: {boom: true}})])).toBeNull();
    });

    it("title、phrase 抛错或返回的不是文字：退回缺省并写 tool-card-failed，同一贡献的同一回调只写一次；撤回后再发布坏了会再写", () => {
        const reports: string[] = [];
        const cards = createToolCards((code, message) => reports.push(`${code}:${message}`));
        const receiver = cards.receiver();
        const broken = handle({declaration: line, implementation: () => ({title: () => {throw new Error("标题坏了");}, phrase: () => 42})});
        receiver.published?.(broken as never, undefined as never);
        const [entry] = cards.entries.value;
        for (let round = 0; round < 3; round += 1) {
            expect(entry!.labelOf?.(view({}))).toBe("静态标题");
            expect(entry!.phrase?.([view({})])).toBeNull();
        }
        expect(reports).toHaveLength(2);
        expect(reports[0]).toMatch(/^tool-card-failed:.*title\(\).*标题坏了/);
        expect(reports[1]).toMatch(/^tool-card-failed:.*phrase\(\)/);

        receiver.revoke?.(broken as never, undefined as never, "activation-stopped");
        const again = handle({declaration: line, implementation: () => ({title: () => {throw new Error("又坏了");}})});
        receiver.published?.(again as never, undefined as never);
        cards.entries.value[0]!.labelOf?.(view({}));
        cards.entries.value[0]!.labelOf?.(view({}));
        expect(reports).toHaveLength(3);
    });

    it("都没给时登记项上没有 labelOf、phrase，行照旧", () => {
        const cards = createToolCards(() => undefined);
        cards.receiver().published?.(handle({declaration: line}) as never, undefined as never);
        const [entry] = cards.entries.value;
        expect([entry!.labelOf, entry!.phrase]).toEqual([undefined, undefined]);
    });

    it("card、line 的实现可以不给 load：生效、不带展开组件（画默认详情）；node 仍要 load", () => {
        const reports: string[] = [];
        const cards = createToolCards((code) => reports.push(code));
        cards.receiver().published?.(handle({id: "nbook.feedback.bare", declaration: line, implementation: () => ({title: () => "标题"})}) as never, undefined as never);
        expect(reports).toEqual([]);
        expect(cards.entries.value.map((entry) => [entry.id, entry.detail, entry.node])).toEqual([["nbook.feedback.bare", undefined, undefined]]);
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

    it("加载失败的结果缓存到页面重载：再画一次、别的贡献发布导致登记项重建，都不再加载，也不再写诊断", async () => {
        const reports: string[] = [];
        let loads = 0;
        const cards = createToolCards((code) => reports.push(code));
        const receiver = cards.receiver();
        receiver.published?.(handle({}, async () => {
            loads += 1;
            throw new Error("boom");
        }) as never, undefined as never);
        const first = mount(cards.entries.value[0]!.node!, {props: {call, ctx: {}}});
        await flushPromises();
        expect(first.get("[data-tool-card-failed]").text()).toBe("feedback_draft");
        expect([loads, reports]).toEqual([1, ["tool-card-failed"]]);

        // 另一个贡献发布，登记项整体重建；同一条贡献的组件还是第一次加载的结果。
        receiver.published?.(handle({id: "nbook.feedback.other", declaration: {tool: "nbook.feedback.report_issue", presentation: "line"}}) as never, undefined as never);
        const again = cards.entries.value.find((entry) => entry.id === "nbook.feedback.card")!;
        const second = mount(again.node!, {props: {call, ctx: {}}});
        await flushPromises();
        expect(second.get("[data-tool-card-failed]").text()).toBe("feedback_draft");
        expect([loads, reports]).toEqual([1, ["tool-card-failed"]]);
    });
});

describe("审批卡文字（approval）", () => {
    const withApproval = (approval: unknown, patch: Record<string, unknown> = {}) => handle({implementation: () => ({load: async () => ({default: Card}), approval}), ...patch});
    const text = (value: unknown) => String(value);

    it("按工具 id 与参数问生效的贡献；实现没给 approval、工具对不上、抛错、返回的不是卡时都是 undefined", () => {
        const cards = createToolCards(() => undefined);
        const receiver = cards.receiver();
        const asked: unknown[] = [];
        receiver.published?.(withApproval((args: unknown) => {
            asked.push(args);
            return {title: "标题", summary: "一句话"};
        }, {id: "nbook.feedback.with", declaration: {tool: "nbook.feedback.with", presentation: "line"}}) as never, undefined as never);
        receiver.published?.(handle({id: "nbook.feedback.without", declaration: {tool: "nbook.feedback.without", presentation: "line"}}) as never, undefined as never);
        receiver.published?.(withApproval(() => {
            throw new Error("坏了");
        }, {id: "nbook.feedback.throws", declaration: {tool: "nbook.feedback.throws", presentation: "line"}}) as never, undefined as never);
        receiver.published?.(withApproval(() => "不是卡", {id: "nbook.feedback.odd", declaration: {tool: "nbook.feedback.odd", presentation: "line"}}) as never, undefined as never);
        expect(cards.approval("nbook.feedback.with", {a: 1}, text)).toEqual({title: "标题", summary: "一句话"});
        expect(asked).toEqual([{a: 1}]);
        expect(cards.approval("nbook.feedback.without", {}, text)).toBeUndefined();
        expect(cards.approval("nbook.feedback.throws", {}, text)).toBeUndefined();
        expect(cards.approval("nbook.feedback.odd", {}, text)).toBeUndefined();
        expect(cards.approval("nbook.feedback.nothing", {}, text)).toBeUndefined();
    });

    it("返回的卡缺标题或一句话、或不是文字（对象、数字）：当作没有、写一次 tool-card-failed；抛错同样；正常的卡不写", () => {
        const reports: string[] = [];
        const cards = createToolCards((code, message) => reports.push(`${code}:${message}`));
        const receiver = cards.receiver();
        const publish = (name: string, approval: unknown) => receiver.published?.(withApproval(approval, {id: `nbook.feedback.${name}`, declaration: {tool: `nbook.feedback.${name}`, presentation: "line"}}) as never, undefined as never);
        publish("noSummary", () => ({title: "只有标题"}));
        publish("objectTitle", () => ({title: {kind: "table", rows: 3}, summary: "一句话"}));
        publish("numberSummary", () => ({title: "标题", summary: 7}));
        publish("throws", () => {throw new Error("坏了");});
        publish("fine", () => ({title: "标题", summary: "一句话"}));
        for (let round = 0; round < 2; round += 1) {
            for (const name of ["noSummary", "objectTitle", "numberSummary", "throws"]) expect(cards.approval(`nbook.feedback.${name}`, {}, text)).toBeUndefined();
            expect(cards.approval("nbook.feedback.fine", {}, text)).toEqual({title: "标题", summary: "一句话"});
        }
        expect(reports).toHaveLength(4);
        expect(reports.every((line) => line.startsWith("tool-card-failed:") && line.includes("approval()"))).toBe(true);
    });

    it("不生效的贡献（非内置插件、别人的工具、同一工具两条）不给审批文字，撤回对手后恢复", () => {
        const cards = createToolCards(() => undefined);
        const receiver = cards.receiver();
        const card = () => ({title: "标题", summary: "一句话"});
        const first = withApproval(card, {id: "nbook.feedback.a", declaration: {tool: "nbook.feedback.t", presentation: "line"}});
        const second = withApproval(card, {id: "nbook.feedback.b", declaration: {tool: "nbook.feedback.t", presentation: "line"}});
        receiver.published?.(withApproval(card, {id: "third.card", plugin: "third", declaration: {tool: "third.t", presentation: "line"}}) as never, undefined as never);
        receiver.published?.(first as never, undefined as never);
        expect(cards.approval("third.t", {}, text)).toBeUndefined();
        expect(cards.approval("nbook.feedback.t", {}, text)).toEqual({title: "标题", summary: "一句话"});
        receiver.published?.(second as never, undefined as never);
        expect(cards.approval("nbook.feedback.t", {}, text)).toBeUndefined();
        receiver.revoke?.(second as never, undefined as never, "activation-stopped");
        expect(cards.approval("nbook.feedback.t", {}, text)).toEqual({title: "标题", summary: "一句话"});
    });

    it("宿主的审批卡文字：翻译抛错时按显示名画（undefined），同一工具只写一次 tool-card-failed；能翻的工具不受影响", () => {
        const reports: string[] = [];
        const cards = createToolCards(() => undefined);
        const receiver = cards.receiver();
        receiver.published?.(withApproval(() => ({title: "坏引用", summary: "一句话"}), {id: "nbook.feedback.broken", declaration: {tool: "nbook.feedback.broken", presentation: "line"}}) as never, undefined as never);
        receiver.published?.(withApproval(() => ({title: "标题", summary: "一句话"}), {id: "nbook.feedback.fine", declaration: {tool: "nbook.feedback.fine", presentation: "line"}}) as never, undefined as never);
        const approvalCard = translatedApproval(cards, (value) => {
            if (value === "坏引用") throw new Error("没有这个键");
            return `译:${String(value)}`;
        }, (code, message) => reports.push(`${code}:${message}`));
        for (let round = 0; round < 3; round += 1) {
            expect(approvalCard("nbook.feedback.broken", {})).toBeUndefined();
            expect(approvalCard("nbook.feedback.fine", {})).toEqual({title: "译:标题", summary: "译:一句话"});
        }
        expect(reports).toHaveLength(1);
        expect(reports[0]).toContain("tool-card-failed:");
        expect(reports[0]).toContain("nbook.feedback.broken");
    });

    it("实现收到把文字引用翻成字符串的函数", () => {
        const cards = createToolCards(() => undefined);
        cards.receiver().published?.(withApproval((_args: unknown, ctx: {text: (value: unknown) => string}) => ({title: ctx.text("标题"), summary: ctx.text("一句话")})) as never, undefined as never);
        const seen: unknown[] = [];
        expect(cards.approval("nbook.feedback.feedback_draft", {}, (value) => {
            seen.push(value);
            return `译:${String(value)}`;
        })).toEqual({title: "译:标题", summary: "译:一句话"});
        expect(seen).toEqual(["标题", "一句话"]);
    });
});
