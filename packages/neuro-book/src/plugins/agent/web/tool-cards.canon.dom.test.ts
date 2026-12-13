/**
 * 写设定（`nbook.canon.write`）经真实的 `agent.toolCards` 接收者登记（docs/specs/agent/contributions.md 输出 28、conversation.md 输出 71）：
 * 声明与实现取自 canon 的真入口（`canon/web/tool-cards.ts`），调用是真实写设定调用的形状（`toolId`、`args`）。
 */

import {flushPromises, mount} from "@vue/test-utils";
import type {ToolCallView} from "@notnotype/nb-agent-ui";
import type {ContributionHandle} from "@notnotype/nb-runtime/plugins";
import {afterEach, describe, expect, it, vi} from "vitest";

import {AGENT_TOOL_IDS} from "nbook/plugins/canon/backend/agent-tools";
import {canonCatalogs} from "nbook/plugins/canon/web/text";
import {canonToolCardsEntry, WRITE_CARD, WRITE_CARD_IMPLEMENTATION} from "nbook/plugins/canon/web/tool-cards";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {TOOL_CARDS_POINT} from "../shared/tool-card-point";
import type {AgentToolCardDeclaration, AgentToolCardImplementation} from "../shared/tool-card-point";
import {createToolCards} from "./tool-cards";

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0).reverse()) dispose();
    document.body.innerHTML = "";
});

/** 把 canon 真入口里的声明与实现发布给真实的接收者。 */
function published() {
    const reports: string[] = [];
    const cards = createToolCards((code, message) => reports.push(`${code}: ${message}`));
    const contribution = canonToolCardsEntry.contributions?.find((candidate) => candidate.id === WRITE_CARD);
    expect(contribution?.capability).toBe(TOOL_CARDS_POINT);
    cards.receiver().published?.({
        capability: TOOL_CARDS_POINT,
        id: WRITE_CARD,
        plugin: "nbook.canon",
        entry: "tool-cards",
        generation: 1,
        kind: "entry",
        declaration: contribution?.declaration as AgentToolCardDeclaration,
        published: true,
        implementation: (): AgentToolCardImplementation => WRITE_CARD_IMPLEMENTATION,
    } as unknown as ContributionHandle<AgentToolCardDeclaration, AgentToolCardImplementation>, undefined as never);
    return {cards, reports};
}

describe("canon 的写设定卡经 agent.toolCards 登记", () => {
    it("声明的工具就是写设定的工具 id，接收者认它（没有诊断）；折进过程、标题写“修改设定”", () => {
        const {cards, reports} = published();
        expect(reports).toEqual([]);
        expect(cards.entries.value.map((entry) => [entry.toolIds, entry.presentation])).toEqual([[[AGENT_TOOL_IDS.write], "line"]]);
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
        expect(cards.approval(AGENT_TOOL_IDS.read, args, (value) => String(value))).toBeUndefined();
        expect(cards.approval("nbook.agent.write", args, (value) => String(value))).toBeUndefined();
    });

    it("展开的一行用真实调用画出同一句话", async () => {
        const {cards} = published();
        const [entry] = cards.entries.value;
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
