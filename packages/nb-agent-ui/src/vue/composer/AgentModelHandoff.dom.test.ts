/**
 * 换模型接着聊（docs/specs/ui/agent-conversation-view.md 的“换模型接着聊”）：在选模型浮层里原地翻页，不另开对话框；
 * 返回、换好、交接途中与出错时浮层与焦点各去哪里；消息流里的轻痕与输入框上方的“说完再换”。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {defineComponent, h, shallowRef} from "vue";

import {createAgentContext} from "../../context";
import {createAgentViewRegistry} from "../../registry";
import type {AgentViewAction, ComposerHandoffStep, ComposerHandoffView, MessageView} from "../../types";
import AgentConversationView from "../AgentConversationView.vue";
import {builtinComposerContribution} from "../builtin-composer";
import AgentRoleModelPicker from "./AgentRoleModelPicker.vue";

const roles = [{key: "role:main", name: "主力", axis: "gradient" as const, isDefault: true, modelLabel: "DeepSeek V4", effort: null}];
const models = [
    {key: "ds/v4", label: "DeepSeek V4", supportsImages: false, group: "DeepSeek"},
    {key: "external:codex/gpt-6", label: "GPT-6 Sol", supportsImages: true, group: "Codex"},
];
const at = (step: ComposerHandoffStep): ComposerHandoffView => ({
    from: {name: "DeepSeek V4", origin: "自己接的服务商"},
    to: {name: "GPT-6 Sol", origin: "外部 Agent"},
    tag: "换用外部 Agent",
    companion: {still: "还是星璃"},
    stays: "人设、记忆和前面的记录都在，随时能换回。",
    carries: "带前情摘要与原记录位置。",
    step,
});
const panel = () => document.body.querySelector<HTMLElement>("[data-model-picker-panel]");
const page = () => document.body.querySelector<HTMLElement>("[data-model-handoff]");
const choice = (id: string) => page()!.querySelector<HTMLButtonElement>(`.acv-handoff__foot [data-handoff-choice="${id}"]`)!;
const choices = () => [...page()!.querySelectorAll<HTMLElement>(".acv-handoff__foot [data-handoff-choice]")].map((item) => [item.dataset.handoffChoice, item.textContent?.trim()]);

afterEach(() => {
    document.body.replaceChildren();
});

describe("选模型浮层翻到换模型那一页", () => {
    const base = {roles, models, modelKey: "ds/v4", effectiveModel: null, thinkingLevels: [], thinking: null};
    const mounted = async (handoff: ComposerHandoffView | null, more: object = {}) => {
        const picker = mount(AgentRoleModelPicker, {attachTo: document.body, props: {...base, handoff, ...more}});
        await flushPromises();
        return picker;
    };

    it("宿主给了 handoff：浮层自己打开，写清谁交给谁、什么留下、什么带走，焦点在主按钮；换模型被停用时也照开", async () => {
        const picker = await mounted(null);
        expect(panel()).toBeNull();
        await picker.setProps({handoff: at({kind: "confirm"}), disabled: true});
        await flushPromises();
        const text = page()!.textContent!;
        for (const part of ["换模型接着聊", "换用外部 Agent", "DeepSeek V4", "GPT-6 Sol", "还是星璃", "留在原地：人设、记忆和前面的记录都在", "带给新模型：带前情摘要与原记录位置"]) expect(text).toContain(part);
        expect(choices()).toEqual([["back", "返回选单"], ["confirm", "换过去接着聊"]]);
        expect(document.activeElement).toBe(choice("confirm"));
        choice("confirm").click();
        expect(picker.emitted("handoff")).toEqual([["confirm"]]);
        picker.unmount();
    });

    it("在浮层里选了要交接的模型：浮层不收起，原地翻页；不用交接的照旧关掉", async () => {
        const handoff = shallowRef<ComposerHandoffView | null>(null);
        const Host = defineComponent({setup: () => () => h(AgentRoleModelPicker, {...base, handoff: handoff.value, onSelectModel: (key: string) => {
            if (key.startsWith("external:")) handoff.value = at({kind: "confirm"});
        }})});
        const host = mount(Host, {attachTo: document.body});
        const open = async (key: string) => {
            if (panel() === null) await host.get("[data-model-picker]").trigger("click");
            await flushPromises();
            panel()!.querySelectorAll<HTMLElement>("[data-model-picker-pages] button")[1]!.click();
            await flushPromises();
            panel()!.querySelector<HTMLElement>(`[data-model-picker-model="${key}"]`)!.click();
        };
        await open("external:codex/gpt-6");
        const same = panel();
        await flushPromises();
        expect(panel()).toBe(same);
        expect(page()).not.toBeNull();
        handoff.value = null;
        await flushPromises();
        expect(panel()).toBeNull();
        await open("ds/v4");
        await flushPromises();
        expect(panel()).toBeNull();
        host.unmount();
    });

    it("输入框和浮层同一拍才露出来：按露出来之后的宽度开，不停在最窄", async () => {
        const frame = document.createElement("div");
        let shown = 0;
        frame.getBoundingClientRect = () => new DOMRect(0, 0, shown, 100);
        const picker = await mounted(null, {anchor: frame});
        const opened = picker.setProps({handoff: at({kind: "approval", text: "对话里还有一处等你点头。"})});
        // 接着这一拍里，输入框才露出来。
        queueMicrotask(() => { shown = 350; });
        await opened;
        await flushPromises();
        expect(panel()!.style.width).toBe("350px");
        picker.unmount();
    });

    it("返回选单：回到原来那一页、浮层留着；换好了（宿主收走 handoff）浮层关掉、焦点回到触发器", async () => {
        const picker = await mounted(at({kind: "confirm"}));
        choice("back").click();
        await picker.setProps({handoff: null});
        await flushPromises();
        expect(page()).toBeNull();
        expect(panel()!.querySelector("[data-model-picker-view]")).not.toBeNull();
        await picker.setProps({handoff: at({kind: "moving", text: "正在核对 Codex…"})});
        await picker.setProps({handoff: null});
        await flushPromises();
        expect(panel()).toBeNull();
        expect(document.activeElement).toBe(picker.get("[data-model-picker]").element);
        picker.unmount();
    });

    it("回复中与等批准各三选一；换了一步焦点跟到新的按钮上", async () => {
        const picker = await mounted(at({kind: "running", text: "星璃还在写这一条。"}));
        expect(choices()).toEqual([["back", "先不换"], ["stop", "停下马上换"], ["wait", "等说完再换"]]);
        expect(document.activeElement).toBe(choice("back"));
        await picker.setProps({handoff: at({kind: "approval", text: "还有一处改稿等你点头。"})});
        await flushPromises();
        expect(choices()).toEqual([["back", "先不换"], ["withdraw", "撤下并换"], ["review", "先去处理"]]);
        expect(page()!.contains(document.activeElement)).toBe(true);
        picker.unmount();
    });

    it("交接途中：写真实的阶段、没有百分比，点外面与 Esc 都不关；只有取消能停，取消中不能再点", async () => {
        const picker = await mounted(at({kind: "moving", text: "正在整理前情…"}));
        expect(page()!.querySelector("[data-handoff-stage]")!.textContent).toBe("正在整理前情…");
        expect(page()!.textContent).not.toMatch(/\d+\s*%/u);
        expect(page()!.querySelector("[role=progressbar]")!.hasAttribute("aria-valuenow")).toBe(false);
        document.body.dispatchEvent(new Event("pointerdown", {bubbles: true}));
        panel()!.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        panel()!.dispatchEvent(new KeyboardEvent("keydown", {key: "a", bubbles: true}));
        await flushPromises();
        expect(page()).not.toBeNull();
        expect(picker.emitted("handoff")).toBeUndefined();
        expect(page()!.querySelector<HTMLButtonElement>(".acv-handoff__head button")!.disabled).toBe(true);
        choice("cancel").click();
        expect(picker.emitted("handoff")).toEqual([["cancel"]]);
        await picker.setProps({handoff: at({kind: "moving", text: "正在整理前情…", cancelling: true})});
        expect(choice("cancel").disabled).toBe(true);
        picker.unmount();
    });

    it("失败：写原因与“原对话和草稿都没动”，有修复动作时给按钮；Esc 等于返回并收起浮层", async () => {
        const picker = await mounted(at({kind: "failed", title: "Codex 的登录过期了。", reason: "重新登录后再试。", fix: "去登录"}));
        expect(page()!.querySelector("[data-handoff-failure]")!.textContent).toContain("Codex 的登录过期了。重新登录后再试。原对话和草稿都没动。");
        expect(choices()).toEqual([["back", "返回选单"], ["fix", "去登录"], ["retry", "再试一次"]]);
        await picker.setProps({handoff: at({kind: "failed", title: "没连上。", reason: ""})});
        expect(choices().map((item) => item[0])).toEqual(["back", "retry"]);
        panel()!.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await flushPromises();
        expect(picker.emitted("handoff")).toEqual([["back"]]);
        expect(panel()).toBeNull();
        picker.unmount();
    });
});

describe("对话视图里的换模型", () => {
    const messages: MessageView[] = [
        {kind: "user", id: "u1", timestamp: 1, intent: "normal", blocks: [{kind: "text", text: "读第三章"}], contentOmitted: false},
        {kind: "assistant", id: "a1", timestamp: 2, status: "done", text: "读完了。", thinking: "", model: "ds/v4", toolCalls: [], contentOmitted: false},
        {kind: "system", id: "s1", timestamp: 3, source: "model_switch", label: "改用 GPT-6 Sol", text: "", modelSwitch: {model: "GPT-6 Sol", note: "已带前情摘要", back: {modelKey: "ds/v4", label: "DeepSeek V4"}}},
    ];
    const view = (patch: Parameters<typeof createAgentContext>[0] = {}) => {
        const actions: AgentViewAction[] = [];
        const mountedView = mount(AgentConversationView, {attachTo: document.body, props: {
            ctx: createAgentContext({messages, interaction: {canSend: true, canChangeRuntime: true}, ...patch, composer: {models, roles, modelKey: "external:codex/gpt-6", ...patch.composer}}),
            services: {}, registry: createAgentViewRegistry([builtinComposerContribution]), viewMode: "turns", onAction: (action: AgentViewAction) => void actions.push(action),
        } as never});
        return {view: mountedView, actions};
    };

    it("轻痕写“改用谁”、带了什么；“换回”发的是平常的选模型；正在换时按不动", async () => {
        const {view: idle, actions} = view();
        await flushPromises();
        const trace = idle.get("[data-model-switch]");
        expect(trace.text()).toContain("改用 GPT-6 Sol");
        expect(trace.text()).toContain("已带前情摘要");
        await trace.get("[data-model-switch-back]").trigger("click");
        expect(actions).toContainEqual({type: "model.set", modelKey: "ds/v4"});
        idle.unmount();
        const {view: moving} = view({composer: {handoff: at({kind: "moving", text: "正在核对…"})}});
        await flushPromises();
        expect(moving.get<HTMLButtonElement>("[data-model-switch-back]").element.disabled).toBe(true);
        moving.unmount();
    });

    it("输入框上方写“说完这一条后自动换用”，能取消", async () => {
        const {view: queued, actions} = view({run: {status: "running"}, composer: {handoffQueued: {model: "DeepSeek V4"}}});
        await flushPromises();
        expect(queued.get("[data-model-handoff-queued]").text()).toContain("说完这一条后自动换用 DeepSeek V4");
        await queued.get("[data-model-handoff-unqueue]").trigger("click");
        expect(actions).toContainEqual({type: "model.handoff", choice: "unqueue"});
        queued.unmount();
    });

    it("等批准的向导替掉输入框时，换模型那一页照样有地方长；点“先去处理”焦点到向导上", async () => {
        const pendingInputs = [{kind: "approval", id: "p1", toolCallId: "c1", toolName: "edit", title: "改第三章", args: {}, preview: {state: "loading"}, risk: "write"}];
        const patch = (handoff: ComposerHandoffView | null) => ({run: {status: "waiting"}, pendingInputs, composer: {handoff}}) as never;
        const {view: waiting, actions} = view(patch(null));
        await flushPromises();
        const composer = () => waiting.get<HTMLElement>("[data-agent-composer]").element;
        expect(composer().style.display).toBe("none");
        await waiting.setProps({ctx: createAgentContext({messages, interaction: {canSend: true, canChangeRuntime: true, canAnswer: true}, ...(patch(at({kind: "approval", text: "还有一处等你点头。"})) as object), composer: {models, roles, modelKey: "external:codex/gpt-6", handoff: at({kind: "approval", text: "还有一处等你点头。"})}} as never)} as never);
        await flushPromises();
        expect(composer().style.display).not.toBe("none");
        choice("review").click();
        await flushPromises();
        expect(actions).toContainEqual({type: "model.handoff", choice: "review"});
        expect(waiting.get("[data-agent-wizard]").element.contains(document.activeElement)).toBe(true);
        waiting.unmount();
    });
});
