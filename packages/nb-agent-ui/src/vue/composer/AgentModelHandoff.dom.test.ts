/**
 * 换模型接着聊（docs/specs/ui/agent-conversation-view.md 的“换模型接着聊”）：输入框上方的浮签每一步写什么、有哪些按钮；
 * 它与选模型浮层、审批、故障签之间怎么让位，焦点各去哪里；消息流里的轻痕与“说完再换”。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {defineComponent, h, shallowRef} from "vue";

import {createAgentContext} from "../../context";
import {createAgentViewRegistry} from "../../registry";
import type {AgentViewAction, ComposerHandoffStep, ComposerHandoffView, MessageView} from "../../types";
import AgentConversationView from "../AgentConversationView.vue";
import {builtinComposerContribution} from "../builtin-composer";
import AgentModelHandoff from "./AgentModelHandoff.vue";

const roles = [{key: "role:main", name: "主力", axis: "gradient" as const, isDefault: true, modelLabel: "DeepSeek V4", effort: null}];
const models = [
    {key: "ds/v4", label: "DeepSeek V4", supportsImages: false, group: "DeepSeek"},
    {key: "external:codex/gpt-6", label: "GPT-6 Sol", supportsImages: true, group: "Codex"},
];
const at = (step: ComposerHandoffStep): ComposerHandoffView => ({
    to: {name: "GPT-6 Sol"},
    tag: "还是星璃",
    note: "星璃的人设、记忆和原记录留在原地，带前情摘要接着聊（随时能换回）",
    step,
});
const panel = () => document.body.querySelector<HTMLElement>("[data-model-picker-panel]");
const card = () => document.body.querySelector<HTMLElement>("[data-model-handoff]");
const choice = (id: string) => card()!.querySelector<HTMLButtonElement>(`[data-handoff-choice="${id}"]`)!;
const choices = () => [...card()!.querySelectorAll<HTMLElement>("[data-handoff-choice]")].map((item) => [item.dataset.handoffChoice, item.textContent?.trim()]);
const title = () => card()!.querySelector("[data-slip-title]")!.textContent;
const message = () => card()!.querySelector("[data-slip-message]")!.textContent;
const escape = (target: Element) => target.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));

afterEach(() => {
    document.body.replaceChildren();
});

describe("浮签每一步写什么、有哪些按钮", () => {
    const NOTE = "星璃的人设、记忆和原记录留在原地，带前情摘要接着聊（随时能换回）";
    it.each<[string, ComposerHandoffStep, string, string, string[][]]>([
        ["确认", {kind: "confirm"}, "换用 GPT-6 Sol 接着聊 · 还是星璃", NOTE, [["back", "重选"], ["confirm", "换过去接着聊"]]],
        ["正在回复", {kind: "running", text: "星璃还在说这一条"}, "星璃还在说这一条 · 换用 GPT-6 Sol", NOTE, [["back", "先不换"], ["stop", "停下马上换"], ["wait", "等说完再换"]]],
        ["等批准", {kind: "approval", text: "对话里还有一处等你点头"}, "对话里还有一处等你点头 · 换用 GPT-6 Sol", NOTE, [["back", "先不换"], ["withdraw", "撤下并换"], ["review", "先去处理"]]],
        ["收口中", {kind: "settling", text: "正在停下这一条…"}, "正在换用 GPT-6 Sol", "正在停下这一条…", [["cancel", "取消"]]],
        ["交接中", {kind: "moving", text: "正在整理前情…"}, "正在换用 GPT-6 Sol", "正在整理前情…", [["cancel", "取消"]]],
        ["取消中", {kind: "moving", text: "正在整理前情…", cancelling: true}, "正在换用 GPT-6 Sol", "正在取消…", [["cancel", "取消"]]],
        ["失败，有修复动作", {kind: "failed", title: "Codex 没登录", reason: "重新登录后再试。", fix: "去登录"}, "Codex 没登录", "重新登录后再试。原对话和草稿都没动。", [["back", "返回选单"], ["fix", "去登录"], ["retry", "再试一次"]]],
        ["失败，没有原因", {kind: "failed", title: "没有换成", reason: ""}, "没有换成", "原对话和草稿都没动。", [["back", "返回选单"], ["retry", "再试一次"]]],
    ])("%s", (_name, step, heading, line, buttons) => {
        const slip = mount(AgentModelHandoff, {attachTo: document.body, props: {handoff: at(step)}});
        expect(title()).toBe(heading);
        expect(message()).toBe(line);
        expect(choices()).toEqual(buttons);
        for (const [id] of buttons) if (!choice(id!).disabled) choice(id!).click();
        const live = step.kind === "moving" && step.cancelling === true ? undefined : buttons.map(([id]) => [id]);
        expect(slip.emitted("choose")).toEqual(live);
        // 进度只在真的在做事时有，而且不报数。
        const progress = card()!.querySelector("[role=progressbar]");
        expect(progress !== null).toBe(step.kind === "moving" || step.kind === "settling");
        expect(progress?.hasAttribute("aria-valuenow") ?? false).toBe(false);
        expect(card()!.textContent).not.toMatch(/\d+\s*%/u);
        slip.unmount();
    });

    it("Esc 是不换；交接途中不理，只有“取消”能停", async () => {
        const slip = mount(AgentModelHandoff, {attachTo: document.body, props: {handoff: at({kind: "moving", text: "正在核对…"})}});
        escape(choice("cancel"));
        expect(slip.emitted("dismiss")).toBeUndefined();
        await slip.setProps({handoff: at({kind: "confirm"})});
        escape(choice("confirm"));
        expect(slip.emitted("dismiss")).toHaveLength(1);
        slip.unmount();
    });
});

describe("浮签与选模型浮层", () => {
    /** 最小的宿主：选外部模型就先问，点了“重选”一类就收走。 */
    const conversation = (first: ComposerHandoffStep = {kind: "confirm"}, patch: Record<string, unknown> = {}) => {
        const actions: AgentViewAction[] = [];
        const handoff = shallowRef<ComposerHandoffView | null>(null);
        const Host = defineComponent({setup: () => () => h(AgentConversationView, {
            ctx: createAgentContext({interaction: {canSend: true, canChangeRuntime: true}, ...patch, composer: {models, roles, modelKey: "ds/v4", handoff: handoff.value, ...(patch.composer as object | undefined)}} as never),
            services: {}, registry: createAgentViewRegistry([builtinComposerContribution]), viewMode: "turns",
            onAction: (action: AgentViewAction) => {
                actions.push(action);
                if (action.type === "model.set" && action.modelKey.startsWith("external:")) handoff.value = at(first);
                if (action.type === "model.handoff" && action.choice === "back") handoff.value = null;
            },
        } as never)});
        const host = mount(Host, {attachTo: document.body});
        const trigger = () => host.get<HTMLElement>("[data-model-picker]").element;
        const pick = async () => {
            trigger().click();
            await flushPromises();
            panel()!.querySelectorAll<HTMLElement>("[data-model-picker-pages] button")[1]!.click();
            await flushPromises();
            panel()!.querySelector<HTMLElement>('[data-model-picker-model="external:codex/gpt-6"]')!.click();
            await flushPromises();
        };
        const chosen = () => actions.flatMap((action) => (action.type === "model.handoff" ? [action.choice] : []));
        return {host, handoff, trigger, pick, chosen};
    };

    it("选了要先问的模型：选模型浮层关上，浮签出现在输入框上方，焦点在主按钮", async () => {
        const {host, pick} = conversation();
        await pick();
        expect(panel()).toBeNull();
        expect(host.get("[data-agent-composer]").element.contains(card())).toBe(true);
        expect(card()!.compareDocumentPosition(host.get("[data-composer-layout]").element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(document.activeElement).toBe(choice("confirm"));
        host.unmount();
    });

    it.each<ComposerHandoffStep>([{kind: "confirm"}, {kind: "failed", title: "没有换成", reason: "没连上。"}])("$kind 时点返回：浮签收走，选模型浮层回到刚才那一页", async (step) => {
        const {host, pick, chosen} = conversation(step);
        await pick();
        choice("back").click();
        await flushPromises();
        expect(card()).toBeNull();
        expect(chosen()).toEqual(["back"]);
        expect(panel()!.querySelector("[data-model-picker-model]")).not.toBeNull();
        expect(panel()!.contains(document.activeElement)).toBe(true);
        host.unmount();
    });

    it.each<ComposerHandoffStep>([{kind: "running", text: "星璃还在说这一条"}, {kind: "approval", text: "对话里还有一处等你点头"}])("$kind 时焦点落在“先不换”；点了只收起，不弹选单，焦点回到模型按钮", async (step) => {
        const {host, pick, trigger} = conversation(step);
        await pick();
        expect(document.activeElement).toBe(choice("back"));
        choice("back").click();
        await flushPromises();
        expect(card()).toBeNull();
        expect(panel()).toBeNull();
        expect(document.activeElement).toBe(trigger());
        host.unmount();
    });

    it("确认时按 Esc：收起浮签，不弹选单", async () => {
        const {host, pick, chosen} = conversation();
        await pick();
        escape(choice("confirm"));
        await flushPromises();
        expect(chosen()).toEqual(["back"]);
        expect(card()).toBeNull();
        expect(panel()).toBeNull();
        host.unmount();
    });

    it("浮签还在时点模型按钮：先作罢这一次，再打开选单；交接途中按钮停用", async () => {
        const {host, handoff, pick, trigger, chosen} = conversation();
        await pick();
        trigger().click();
        await flushPromises();
        expect(chosen()).toEqual(["back"]);
        expect(card()).toBeNull();
        expect(panel()).not.toBeNull();
        trigger().click();
        handoff.value = at({kind: "settling", text: "正在停下这一条…"});
        await flushPromises();
        expect(host.get<HTMLButtonElement>("[data-model-picker]").element.disabled).toBe(true);
        host.unmount();
    });

    it("换了一步：焦点还在签上就跟到新按钮，用户已经回去打字就不抢", async () => {
        const {host, handoff, pick, trigger} = conversation();
        await pick();
        handoff.value = at({kind: "running", text: "星璃还在说这一条"});
        await flushPromises();
        expect(document.activeElement).toBe(choice("back"));
        trigger().focus();
        handoff.value = at({kind: "confirm"});
        await flushPromises();
        expect(document.activeElement).toBe(trigger());
        host.unmount();
    });

    it("模型故障时换模型：同一处只画换模型的签，作罢后故障签回来", async () => {
        const fault = {title: "OpenRouter 密钥被拒", message: "换一把密钥。", actions: []};
        const {host, handoff, pick} = conversation({kind: "confirm"}, {composer: {fault}});
        expect(host.find("[data-fault-brow] [data-notice-card]").exists()).toBe(true);
        await pick();
        expect(host.find("[data-notice-card]").exists()).toBe(false);
        handoff.value = null;
        await flushPromises();
        expect(host.find("[data-fault-brow] [data-notice-card]").exists()).toBe(true);
        host.unmount();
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

    it("等批准的向导替掉输入框时，换模型的浮签照样画出来，审批还在；点“先去处理”焦点到向导上", async () => {
        const pendingInputs = [{kind: "approval", id: "p1", toolCallId: "c1", toolName: "edit", title: "改第三章", args: {}, preview: {state: "loading"}, risk: "write"}];
        const patch = (handoff: ComposerHandoffView | null) => ({run: {status: "waiting"}, pendingInputs, composer: {handoff}}) as never;
        const {view: waiting, actions} = view(patch(null));
        await flushPromises();
        const composer = () => waiting.get<HTMLElement>("[data-agent-composer]").element;
        expect(composer().style.display).toBe("none");
        await waiting.setProps({ctx: createAgentContext({messages, interaction: {canSend: true, canChangeRuntime: true, canAnswer: true}, ...(patch(at({kind: "approval", text: "还有一处等你点头。"})) as object), composer: {models, roles, modelKey: "external:codex/gpt-6", handoff: at({kind: "approval", text: "还有一处等你点头。"})}} as never)} as never);
        await flushPromises();
        expect(composer().style.display).not.toBe("none");
        expect(waiting.find("[data-agent-wizard]").exists()).toBe(true);
        choice("review").click();
        await flushPromises();
        expect(actions).toContainEqual({type: "model.handoff", choice: "review"});
        expect(waiting.get("[data-agent-wizard]").element.contains(document.activeElement)).toBe(true);
        waiting.unmount();
    });
});
