/**
 * 外部 Agent 的审批卡（同名 .md，docs/specs/agent/external.md 输出 20）：来源与三个放行选项、应答交出什么、不抢焦点与焦点还给谁、
 * 读屏播报、第一次有事项才加载组件。数据层对真实服务端的测试在 `external-approvals.test.ts`。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {computed, defineComponent, h, nextTick, shallowRef} from "vue";

import type {PendingApprovalView} from "@notnotype/nb-agent-ui";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {AGENT_TEXT_NAMESPACE} from "../../shared/text";
import {externalApprovalsOverlay} from "../external-approvals";
import type {ExternalAnswer} from "../external-approvals";
import {agentCatalogs} from "../text";
import ExternalApprovals from "./ExternalApprovals.vue";

const global = {provide: provideText(testTextPort("zh-CN", {[AGENT_TEXT_NAMESPACE]: agentCatalogs}))};

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

const item = (id: string, over: Partial<PendingApprovalView> = {}): PendingApprovalView => ({
    kind: "approval",
    id,
    toolCallId: id,
    tool: "write",
    toolId: "nbook.agent.write",
    args: {path: `projects://xingxia/正文/${id}.md`},
    preview: {state: "ready", files: [{address: `projects://xingxia/正文/${id}.md`, kind: "diff", before: "旧的一句", after: "新的一句"}]},
    source: {sessionId: "codex\nxingxia", name: "codex", icon: "i-lucide-plug", kind: "external", place: "星瑕"},
    ...over,
});

function setup(items: readonly PendingApprovalView[]) {
    const wrapper = mount(ExternalApprovals, {props: {items}, global, attachTo: document.body});
    mounted.push(wrapper);
    return wrapper;
}

const card = (): HTMLElement | null => document.querySelector("[data-external-approvals]");
const decision = (name: string): HTMLButtonElement => document.querySelector<HTMLButtonElement>(`[data-approval-decision="${name}"]`)!;
const status = (): string => document.querySelector("[data-external-approvals-status]")?.textContent ?? "";

describe("外部 Agent 的审批卡", () => {
    it("写明是谁、在哪本作品，有改前改后与三个放行选项；点批准交出这个事项", async () => {
        const wrapper = setup([item("a")]);
        await flushPromises();
        expect(card()?.textContent).toContain("「codex」在《星瑕》：修改文件");
        expect(card()?.textContent).toContain("新的一句");
        expect([...document.querySelectorAll("[data-approval-decision]")].map((button) => button.textContent?.trim())).toEqual(["批准", "本次运行期间都批准", "以后都允许", "拒绝"]);
        decision("allow").click();
        await nextTick();
        expect(wrapper.emitted("answer")).toEqual([["a", {decision: "allow"}]]);
    });

    it("写了附言就是拒绝，附言一起交出", async () => {
        const wrapper = setup([item("a")]);
        await flushPromises();
        document.querySelector<HTMLButtonElement>("[data-approval-note-toggle]")!.click();
        await nextTick();
        const note = document.querySelector<HTMLTextAreaElement>("[data-approval-note] textarea, textarea[data-approval-note]")!;
        note.value = "第三段别动";
        note.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
        expect(decision("allow").disabled).toBe(true);
        decision("deny").click();
        await nextTick();
        expect(wrapper.emitted("answer")).toEqual([["a", {decision: "deny", note: "第三段别动"}]]);
    });

    it("出现时不抢焦点，读屏播报是谁、几个；都答完后播报清空", async () => {
        const editor = document.body.appendChild(document.createElement("textarea"));
        editor.focus();
        const wrapper = setup([]);
        await flushPromises();
        expect(card()).toBeNull();
        expect(status()).toBe("");
        await wrapper.setProps({items: [item("a"), item("b")]});
        await flushPromises();
        expect(document.activeElement).toBe(editor);
        expect(status()).toBe("「codex」等你批准（共 2 个）");
        await wrapper.setProps({items: []});
        expect(status()).toBe("");
    });

    it("焦点在卡里时答完一个：还有下一个就落到卡上，没有了还给原来写字的地方", async () => {
        const editor = document.body.appendChild(document.createElement("textarea"));
        editor.focus();
        const wrapper = setup([item("a"), item("b")]);
        await flushPromises();
        decision("allow").focus();
        await wrapper.setProps({items: [item("b")]});
        await flushPromises();
        expect(document.activeElement).toBe(document.querySelector("[data-agent-dock]"));
        decision("allow").focus();
        await wrapper.setProps({items: []});
        await flushPromises();
        expect(document.activeElement).toBe(editor);
    });

    it("浮层第一次有事项时才加载组件，应答转给数据层", async () => {
        const items = shallowRef<readonly PendingApprovalView[]>([]);
        const answers: Array<[string, ExternalAnswer]> = [];
        const overlay = externalApprovalsOverlay({items: computed(() => items.value), answer: async (id, answer) => void answers.push([id, answer]), forChat: () => [], start: async () => undefined}, (message) => {
            throw new Error(message);
        });
        const Overlay = await overlay.load();
        mounted.push(mount(defineComponent({setup: () => () => h(Overlay)}), {global, attachTo: document.body}));
        await flushPromises();
        expect(document.querySelector("[data-external-approvals-status]")).toBeNull();
        items.value = [item("a")];
        await expect.poll(() => card()).not.toBeNull();
        decision("allow-session").click();
        await nextTick();
        expect(answers).toEqual([["a", {decision: "allow-session"}]]);
    });
});
