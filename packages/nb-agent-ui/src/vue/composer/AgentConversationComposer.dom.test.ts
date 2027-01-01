/**
 * 输入框的单行版式、前置的触发按钮、上下文大小与“管理模型…”（同名 .md 的“单行版式”）。编辑器用包内真实的
 * PlainPromptEditor；注入 nb-markdown 的 PromptEditor 时 openTrigger 的补空格与开菜单在那边测（PromptEditor.dom.test.ts）。
 */

import {describe, expect, it, vi} from "vitest";
import {DOMWrapper, flushPromises, mount} from "@vue/test-utils";
import {DropdownMenu} from "@notnotype/nb-ui/components";

import {createAgentContext, type AgentContextPatch} from "../../context";
import {createAgentViewRegistry, type AgentViewContribution, type ToolbarPopoverProps} from "../../registry";
import {builtinComposerContribution} from "../builtin-composer";
import {provideAgentView} from "../host";
import AgentConversationComposer from "./AgentConversationComposer.vue";
import AgentModelPicker from "./AgentModelPicker.vue";
import AgentRoleModelPicker from "./AgentRoleModelPicker.vue";
import PlainPromptEditor from "../fallback/PlainPromptEditor.vue";
import {defineComponent, h, nextTick, shallowRef} from "vue";
import type {PropType} from "vue";

const plus: AgentViewContribution = {source: "test-plus", toolbarButtons: [{id: "insert-ref", icon: "i-lucide-plus", label: "插入引用", placement: "leading", trigger: "@"}]};
const registry = createAgentViewRegistry([builtinComposerContribution, plus]);

function ctx(patch: AgentContextPatch = {}) {
    return createAgentContext({
        ...patch,
        interaction: {canSend: true, canChangeRuntime: true, ...patch.interaction},
        composer: {models: [{key: "a", label: "模型 A", supportsImages: false}], modelKey: "a", ...patch.composer},
    });
}

/** 输入框要视图提供的宿主（语言与渲染组件）：包一层只做 provide 的父组件。 */
function mountComposer(props: {ctx: ReturnType<typeof ctx>; layout?: "stacked" | "inline"; injectedEditor?: boolean; followUp?: {title: string}}) {
    const Host = defineComponent({
        setup() {
            // 显式注入编辑器时视图认为它收得了附件（缺省的普通文本框收不了）。
            provideAgentView({locale: () => "zh-CN", renderers: () => (props.injectedEditor === true ? {promptEditor: PlainPromptEditor} : {})});
            return () => h(AgentConversationComposer, {ctx: props.ctx, services: {}, registry, ...(props.layout === undefined ? {} : {layout: props.layout}), ...(props.followUp === undefined ? {} : {followUp: props.followUp})});
        },
    });
    return mount(Host, {attachTo: document.body});
}

describe("AgentConversationComposer 单行版式", () => {
    it("正文与控件同一行，前置按钮在正文前；允许登记附件时退回两层", () => {
        const inline = mountComposer({ctx: ctx(), layout: "inline"});
        const frame = inline.get("[data-composer-layout]");
        expect(frame.attributes("data-composer-layout")).toBe("inline");
        const order = [...frame.element.children].map((child) => (child as HTMLElement).className);
        expect(order[0]).toContain("acv-composer__leading");
        expect(order[1]).toContain("acv-composer__editor");
        inline.unmount();

        const withFiles = mountComposer({ctx: ctx({interaction: {canRegisterAttachments: true}}), layout: "inline", injectedEditor: true});
        expect(withFiles.get("[data-composer-layout]").attributes("data-composer-layout")).toBe("stacked");
        withFiles.unmount();

        const stacked = mountComposer({ctx: ctx()});
        expect(stacked.get("[data-composer-layout]").attributes("data-composer-layout")).toBe("stacked");
        // 两层版式里前置按钮在工具栏最前。
        expect(stacked.find(".acv-composer__tools [data-composer-toolbar='insert-ref']").exists()).toBe(true);
        stacked.unmount();
    });

    it("带 trigger 的按钮往编辑器末尾插触发字符（中文结尾先补空格），不发登记的 action", async () => {
        const view = mountComposer({ctx: ctx({composer: {draft: {text: "介绍一下", version: 1}}}), layout: "inline"});
        await view.get("[data-composer-toolbar='insert-ref']").trigger("click");
        await flushPromises();
        expect((view.get("textarea").element as HTMLTextAreaElement).value).toBe("介绍一下 @");
        const actions = (view.findComponent(AgentConversationComposer).emitted("action") ?? []).map((args) => args[0]);
        expect(actions).toEqual([{type: "composer.draftChanged", text: "介绍一下 @"}]);
        view.unmount();
    });

    it("上下文大小：70% 起黄、90% 起红，超过窗口时写实际百分比；没有用量、不知道窗口或两层版式时不画", () => {
        const tone = (contextTokens: number, contextLimit: number | null, layout: "stacked" | "inline" = "inline") => {
            const view = mountComposer({ctx: ctx({usage: {contextTokens, contextLimit}}), layout});
            const meter = view.find("[data-context-meter]");
            const result = meter.exists() ? [meter.attributes("data-tone"), meter.attributes("aria-label")] : null;
            view.unmount();
            return result;
        };
        expect(tone(41_820, 200_000)).toEqual(["normal", "上下文 41,820 / 200,000（21%）"]);
        expect(tone(150, 200)?.[0]).toBe("warning");
        expect(tone(180, 200)?.[0]).toBe("danger");
        expect(tone(240, 200)).toEqual(["danger", "上下文 240 / 200（120%）"]);
        expect(tone(0, 200)).toBeNull();
        expect(tone(330, 1_050_000)?.[1]).toBe("上下文 330 / 1,050,000（<1%）");
        expect(tone(10, null)).toBeNull();
        expect(tone(150, 200, "stacked")).toBeNull();
    });
});

describe("AgentRoleModelPicker", () => {
    const roles = [
        {key: "role:main", name: "主力", axis: "gradient" as const, modelLabel: "DeepSeek V4", isDefault: true, description: "写正文与日常对话"},
        {key: "role:deep", name: "深度", axis: "gradient" as const, modelLabel: null, unavailable: "还没有绑定"},
        {key: "role:lore", name: "设定考据", axis: "specialist" as const, modelLabel: "GPT"},
    ];
    const models = [
        {key: "", label: "跟随默认", supportsImages: false},
        {key: "d/v4", label: "DeepSeek V4", supportsImages: false, group: "DeepSeek", contextWindow: 1_000_000, reasoning: true, price: {input: 0.3, output: 1.2}},
        {key: "o/g", label: "GPT", supportsImages: true, group: "OpenAI"},
        {key: "o/x", label: "坏的", supportsImages: true, group: "OpenAI", unavailable: "没有密钥"},
    ];
    const panel = (): HTMLElement => document.body.querySelector<HTMLElement>("[data-model-picker-panel]")!;
    const inside = (selector: string): HTMLElement => panel().querySelector<HTMLElement>(selector)!;
    /** 外框的退场由上游原语收尾，等它从文档里没了。 */
    const closed = () => vi.waitFor(() => expect(document.body.querySelector("[data-model-picker-panel]")).toBeNull());
    const open = async (props: Partial<InstanceType<typeof AgentRoleModelPicker>["$props"]> = {}) => {
        const picker = mount(AgentRoleModelPicker, {attachTo: document.body, props: {roles, models, modelKey: "role:main", effectiveModel: "DeepSeek V4", thinkingLevels: ["low", "high"], thinking: "high", canManage: true, ...props}});
        await picker.get("[data-model-picker]").trigger("click");
        // 浮层内容经 reka 的传送与就位要走若干个微任务，个数随版本变：等微任务队列清空。
        await flushPromises();
        return picker;
    };

    it("触发器写选的角色、实际用的模型与档位；直接选模型时不重复", async () => {
        const byRole = mount(AgentRoleModelPicker, {props: {roles, models, modelKey: "role:main", effectiveModel: "DeepSeek V4", thinkingLevels: ["high"], thinking: "high"}});
        expect(byRole.get("[data-model-picker]").attributes("title")).toBe("主力 · DeepSeek V4 · 高");
        expect(byRole.get("[data-model-picker]").text().replace(/\s+/gu, "")).toBe("主力·DeepSeekV4高");
        // 档位前是滑杆那颗星，不再是间隔点。
        expect(byRole.get("[data-model-picker] [data-thinking-mark]").attributes("data-thinking-mark")).toBe("high");
        byRole.unmount();
        const byModel = mount(AgentRoleModelPicker, {props: {roles, models, modelKey: "o/g", effectiveModel: "GPT", thinkingLevels: [], thinking: null}});
        expect(byModel.get("[data-model-picker]").attributes("title")).toBe("GPT");
        byModel.unmount();
    });

    /** 搜索框：先点“搜索”换出来。 */
    const search = async (text: string): Promise<HTMLInputElement> => {
        panel().querySelector<HTMLElement>("[data-model-picker-search-open]")?.click();
        await nextTick();
        const input = inside("[data-model-picker-search] input, input[data-model-picker-search]") as HTMLInputElement;
        input.value = text;
        input.dispatchEvent(new Event("input"));
        await nextTick();
        return input;
    };
    const press = (target: Element, key: string) => target.dispatchEvent(new KeyboardEvent("keydown", {key, bubbles: true, cancelable: true}));

    it("两页：按角色、全部模型（带个数）；角色行写名字、“默认”、用途与绑定的模型，没有单独的“跟随默认”行", async () => {
        const picker = await open();
        expect([...panel().querySelectorAll<HTMLElement>("[data-model-picker-pages] button[role='radio']")].map((button) => button.textContent?.replace(/\s+/gu, ""))).toEqual(["按角色", "全部模型3"]);
        expect([...panel().querySelectorAll("[data-model-picker-role]")].map((row) => row.getAttribute("data-model-picker-role"))).toEqual(["role:main", "role:deep", "role:lore"]);
        const main = inside("[data-model-picker-role='role:main']").textContent!;
        for (const part of ["主力", "默认", "写正文与日常对话", "DeepSeek V4"]) expect(main).toContain(part);
        expect(inside("[data-model-picker-role='role:lore']").textContent).not.toContain("默认");
        expect(panel().textContent).toContain("专门用途");
        expect(panel().textContent).not.toContain("跟随默认");
        picker.unmount();
    });

    it("跟随默认时默认角色算选中；换走后两页都有“用回默认”，点了回到跟随；选默认角色也是回到跟随", async () => {
        const picker = await open({modelKey: ""});
        expect(picker.get("[data-model-picker]").attributes("title")).toBe("主力 · DeepSeek V4 · 高");
        expect(inside("[data-model-picker-role='role:main']").getAttribute("aria-current")).toBe("true");
        expect(inside("[data-model-picker-default]")).toBeNull();

        await picker.setProps({modelKey: "role:lore"});
        inside("[data-model-picker-default]").click();
        inside("[data-model-picker-role='role:main']").click();
        await picker.setProps({modelKey: "o/g"});
        inside("[data-model-picker-pages] button:last-child").click();
        await nextTick();
        inside("[data-model-picker-default]").click();
        expect(picker.emitted("select-model")).toEqual([[""], [""], [""]]);
        picker.unmount();
    });

    it("选角色不关面板，没绑定的也能选；跟随主力时标“跟主力”与主力模型而不是报错；选模型关面板，用不了的不能选", async () => {
        const picker = await open({
            roles: [
                ...roles,
                {key: "role:prose", name: "写正文", axis: "specialist" as const, modelLabel: "DeepSeek V4", followingMain: true, tag: "内置"},
                {key: "role:custom-1", name: "写正文", axis: "specialist" as const, modelLabel: "GPT", tag: "自建"},
            ],
        });
        inside("[data-model-picker-role='role:deep']").click();
        expect(picker.emitted("select-model")).toEqual([["role:deep"]]);
        expect(panel()).not.toBeNull();
        expect(inside("[data-model-picker-role='role:deep']").textContent).toContain("还没选模型");

        const proseRow = inside("[data-model-picker-role='role:prose']");
        expect(proseRow.textContent).toContain("跟主力");
        expect(proseRow.textContent).toContain("DeepSeek V4");
        expect(proseRow.textContent).not.toContain("还没选模型");
        expect(proseRow.querySelector("[data-model-picker-role-tag]")?.textContent?.trim()).toBe("内置");
        expect(inside("[data-model-picker-role='role:custom-1']").querySelector("[data-model-picker-role-tag]")?.textContent?.trim()).toBe("自建");
        proseRow.click();
        expect(picker.emitted("select-model")).toEqual([["role:deep"], ["role:prose"]]);

        inside("[data-model-picker-pages] button:last-child").click();
        await nextTick();
        expect(inside("[data-model-picker-model='o/x']").hasAttribute("disabled")).toBe(true);
        // 原因直接写在行里，不靠悬停。
        expect(inside("[data-model-picker-model='o/x']").textContent).toContain("没有密钥");
        inside("[data-model-picker-model='d/v4']").click();
        expect(picker.emitted("select-model")).toEqual([["role:deep"], ["role:prose"], ["d/v4"]]);
        await closed();
        picker.unmount();
    });

    it("模型行只有一行：名字、窗口与单价；整组用不了时原因在组头，组里的模型仍在原位", async () => {
        const listed = [{...models[1]!, groupId: "ds"}, {...models[2]!, groupId: "oa"}];
        const picker = await open({models: listed, groups: [{id: "ds", name: "DeepSeek"}, {id: "oa", name: "OpenAI", unavailable: "没有设置密钥"}]});
        inside("[data-model-picker-pages] button:last-child").click();
        await nextTick();
        const row = inside("[data-model-picker-model='d/v4']").textContent!;
        for (const part of ["1M", "$0.3 / $1.2"]) expect(row).toContain(part);
        expect(inside("[data-group-head='oa']").textContent).toContain("没有设置密钥");
        expect(inside("[data-model-picker-model='o/g']").hasAttribute("disabled")).toBe(true);
        picker.unmount();
    });

    it("常用：标星的在前、最近的在后，最多 4 个；开着时标星只发事件、行不增减，下次打开才重排", async () => {
        const many = Array.from({length: 6}, (_, index) => ({key: `p/${String(index)}`, label: `M${String(index)}`, supportsImages: true, group: "P"}));
        const picker = await open({models: many, modelKey: "p/0", handy: {starred: ["p/3", "不在了"], recent: ["p/1", "p/3", "p/2", "p/4", "p/5"]}});
        inside("[data-model-picker-pages] button:last-child").click();
        await nextTick();
        const handy = () => [...panel().querySelectorAll("[data-model-picker-handy] [data-model-picker-model]")].map((row) => row.getAttribute("data-model-picker-model"));
        expect(handy()).toEqual(["p/3", "p/1", "p/2", "p/4"]);
        const starOf = (key: string) => inside(`[data-model-picker-star='${key}']`);
        expect(starOf("p/3").getAttribute("aria-pressed")).toBe("true");
        starOf("p/3").click();
        inside("[data-group='P'] [data-model-picker-star='p/5']").click();
        expect(picker.emitted("star-model")).toEqual([["p/3", false], ["p/5", true]]);
        await picker.setProps({handy: {starred: ["p/5"], recent: ["p/1"]}});
        expect(handy()).toEqual(["p/3", "p/1", "p/2", "p/4"]);
        expect(picker.emitted("select-model")).toBeUndefined();
        await picker.get("[data-model-picker]").trigger("click");
        await closed();
        await picker.get("[data-model-picker]").trigger("click");
        await flushPromises();
        inside("[data-model-picker-pages] button:last-child").click();
        await nextTick();
        expect(handy()).toEqual(["p/5", "p/1"]);
        picker.unmount();
    });

    describe("外部 Agent", () => {
        const groups = [
            {id: "deepseek", name: "DeepSeek"},
            {id: "external:codex", name: "Codex", origin: "external" as const},
            {id: "external:antigravity", name: "Antigravity", origin: "external" as const, unavailable: "没有登录", notice: {text: "登录后就能选它的模型", action: {id: "login", label: "去登录"}}},
        ];
        const mixed = [
            {key: "", label: "跟随默认", supportsImages: false},
            {key: "deepseek/v4", label: "DeepSeek V4", supportsImages: false, groupId: "deepseek", contextWindow: 1_000_000, price: {input: 0.3, output: 1.2}},
            {key: "external:codex/big", label: "GPT Codex", supportsImages: true, reasoning: true, groupId: "external:codex", priceText: "订阅含"},
        ];
        const all = async (props: Parameters<typeof open>[0] = {}) => {
            const picker = await open({models: mixed, groups, modelKey: "", handy: {starred: ["external:codex/big"], recent: ["deepseek/v4"]}, ...props});
            inside("[data-model-picker-pages] button:last-child").click();
            await nextTick();
            return picker;
        };

        it("按来路分两块；常用里写出来自哪一家；外部模型写“订阅含”，没给窗口就不写", async () => {
            const picker = await all();
            expect([...panel().querySelectorAll("[data-model-picker-realm]")].map((realm) => [realm.getAttribute("data-model-picker-realm"), [...realm.querySelectorAll("[data-group]")].map((group) => group.getAttribute("data-group"))])).toEqual([["provider", ["deepseek"]], ["external", ["external:codex", "external:antigravity"]]]);
            const handy = [...panel().querySelectorAll("[data-model-picker-handy] [data-model-row]")].map((row) => row.textContent);
            expect(handy[0]).toContain("Codex");
            expect(handy[1]).toContain("DeepSeek");
            const row = inside("[data-group='external:codex'] [data-model-row]").textContent!;
            expect(row).toContain("订阅含");
            expect(row).not.toMatch(/\d+[KM]\b/u);
            picker.unmount();
        });

        it("大段各自能收起：段头写有几个模型，收起后只剩段头、别的段不动；搜索时照样画出命中的，清空后还收着；下次打开又全开着", async () => {
            const picker = await all();
            const head = (id: string) => inside(`[data-model-picker-realm-head='${id}']`);
            const groupsShown = () => [...panel().querySelectorAll("[data-group]")].map((group) => group.getAttribute("data-group"));
            const handyRows = () => panel().querySelectorAll("[data-model-picker-handy] [data-model-row]").length;
            expect(["handy", "provider", "external"].map((id) => [head(id).getAttribute("aria-label"), head(id).getAttribute("aria-expanded")])).toEqual([
                ["常用与最近，2 个模型", "true"], ["自己接的服务商，1 个模型", "true"], ["外部 Agent · 本机程序，1 个模型", "true"],
            ]);

            // 组自己收起过的，跟着大段收起再展开还是收着。
            inside("[data-group-head='external:codex']").click();
            head("external").click();
            await nextTick();
            expect(head("external").getAttribute("aria-expanded")).toBe("false");
            expect(groupsShown()).toEqual(["deepseek"]);
            expect(handyRows()).toBe(2);
            head("handy").click();
            await nextTick();
            expect(handyRows()).toBe(0);

            inside("[data-model-picker-search-open]").click();
            await nextTick();
            await new DOMWrapper(inside("input")).setValue("codex");
            expect(groupsShown()).toEqual(["external:codex"]);
            expect(inside("[data-model-picker-model='external:codex/big']")).not.toBeNull();
            // 搜索时点段头不改收起状态。
            head("external").click();
            await new DOMWrapper(inside("input")).setValue("");
            expect(head("external").getAttribute("aria-expanded")).toBe("false");
            expect(groupsShown()).toEqual(["deepseek"]);
            head("external").click();
            await nextTick();
            expect(groupsShown()).toEqual(["deepseek", "external:codex", "external:antigravity"]);
            expect(inside("[data-group-head='external:codex']").getAttribute("aria-expanded")).toBe("false");

            head("provider").click();
            await picker.get("[data-model-picker]").trigger("click");
            await closed();
            await picker.get("[data-model-picker]").trigger("click");
            await flushPromises();
            inside("[data-model-picker-pages] button:last-child").click();
            await nextTick();
            expect(["handy", "provider", "external"].map((id) => head(id).getAttribute("aria-expanded"))).toEqual(["true", "true", "true"]);
            picker.unmount();
        });

        it("段头在方向键序列里，收起的内容不在；搜到的行随清空收走时，焦点回到那一段的段头", async () => {
            const picker = await all({handy: null, modelKey: "deepseek/v4"});
            const head = (id: string) => inside(`[data-model-picker-realm-head='${id}']`);
            const press = (key: string) => new DOMWrapper(document.activeElement!).trigger("keydown", {key});
            head("provider").focus();
            head("provider").click();
            await nextTick();
            await press("ArrowDown");
            expect(document.activeElement).toBe(head("external"));
            await press("ArrowDown");
            expect(document.activeElement).toBe(inside("[data-group-head='external:codex']"));
            await press("ArrowUp");
            await press("ArrowUp");
            expect(document.activeElement).toBe(head("provider"));

            picker.vm.openPicker("v4");
            await flushPromises();
            inside("[data-model-picker-model='deepseek/v4']").focus();
            picker.vm.openPicker();
            await flushPromises();
            expect(document.activeElement).toBe(head("provider"));
            picker.unmount();
        });

        it("挑不了的一家留在原位，写原因与一步动作；点动作只告诉宿主，浮层不关；搜它的名字也找得到", async () => {
            const picker = await all();
            expect(inside("[data-group='external:antigravity']").textContent).toContain("登录后就能选它的模型");
            inside("[data-model-picker-group-act='login']").click();
            expect(picker.emitted("group-act")).toEqual([["external:antigravity", "login"]]);
            expect(picker.emitted("select-model")).toBeUndefined();
            expect(panel()).not.toBeNull();
            inside("[data-model-picker-search-open]").click();
            await nextTick();
            await new DOMWrapper(inside("input")).setValue("antigrav");
            expect([...panel().querySelectorAll("[data-group]")].map((group) => group.getAttribute("data-group"))).toEqual(["external:antigravity"]);
            picker.unmount();
        });

        it("这场对话换不过去的一边：看得到、写“要新开一场”、点不动；角色全换不过去时直接开在全部模型", async () => {
            const locked = "要新开一场";
            const picker = await open({
                models: mixed.map((model) => (model.key.startsWith("external:") ? model : {...model, locked})),
                roles: roles.map((role) => ({...role, locked})),
                groups, modelKey: "external:codex/big", effectiveModel: null,
            });
            expect(inside("[data-model-picker-view]").getAttribute("data-model-picker-view")).toBe("models");
            const row = inside("[data-model-picker-model='deepseek/v4']") as HTMLButtonElement;
            expect(row.disabled).toBe(true);
            expect(row.textContent).toContain(locked);
            expect(panel().querySelector("[data-model-picker-default]")).toBeNull();
            expect((inside("[data-model-picker-model='external:codex/big']") as HTMLButtonElement).disabled).toBe(false);
            inside("[data-model-picker-pages] button:first-child").click();
            await nextTick();
            const role = inside("[data-model-picker-role='role:main']") as HTMLButtonElement;
            expect(role.disabled).toBe(true);
            expect(role.textContent).toContain(locked);
            picker.unmount();
        });

        it("管理分两处时先选去哪一处；Esc 先收小菜单、焦点回按钮，再关浮层", async () => {
            const picker = await open({models: mixed, groups, canManageExternal: true});
            const manage = inside("[data-model-picker-manage]");
            manage.click();
            await flushPromises();
            expect(picker.emitted("manage")).toBeUndefined();
            expect(document.activeElement).toBe(inside("[data-model-picker-manage-models]"));
            await new DOMWrapper(document.activeElement!).trigger("keydown", {key: "ArrowDown"});
            expect(document.activeElement).toBe(inside("[data-model-picker-manage-external]"));
            await new DOMWrapper(document.activeElement!).trigger("keydown", {key: "Escape"});
            expect(manage.getAttribute("aria-expanded")).toBe("false");
            expect(document.activeElement).toBe(manage);
            manage.click();
            await flushPromises();
            inside("[data-model-picker-manage-external]").click();
            expect(picker.emitted("manage-external")).toHaveLength(1);
            await closed();
            picker.unmount();
        });
    });

    it("宿主没给常用记录时没有星", async () => {
        const picker = await open();
        inside("[data-model-picker-pages] button:last-child").click();
        await nextTick();
        expect(panel().querySelector("[data-model-picker-star]")).toBeNull();
        picker.unmount();
    });

    it("搜索在两页都找全部模型；没有匹配时能清空；Esc 先收起搜索，再按才关面板", async () => {
        const picker = await open();
        const input = await search("openai");
        expect([...panel().querySelectorAll("[data-model-picker-model]")].map((item) => item.getAttribute("data-model-picker-model"))).toEqual(["o/g", "o/x"]);
        await search("没有这个");
        expect(panel().querySelectorAll("[data-model-picker-model]")).toHaveLength(0);
        expect(panel().textContent).toContain("没有匹配的模型");
        inside("[data-model-picker-search-clear]").click();
        await nextTick();
        expect(document.activeElement).toBe(input);
        press(input, "Escape");
        await nextTick();
        expect(panel().querySelector("[data-model-picker-search]")).toBeNull();
        expect(document.activeElement).toBe(panel());
        press(panel(), "Escape");
        await closed();
        picker.unmount();
    });

    it("打开面板直接打字就是搜索", async () => {
        const picker = await open();
        press(panel(), "g");
        await flushPromises();
        const input = inside("[data-model-picker-search] input, input[data-model-picker-search]") as HTMLInputElement;
        expect(input.value).toBe("g");
        expect(document.activeElement).toBe(input);
        picker.unmount();
    });

    it("Esc 与点外面关闭；Esc 把焦点还给触发器；顶栏的“管理模型…”两页都在，发出 manage", async () => {
        const picker = await open();
        panel().dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await closed();
        expect(document.activeElement).toBe(picker.get("[data-model-picker]").element);

        await picker.get("[data-model-picker]").trigger("click");
        await nextTick();
        document.body.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true}));
        await closed();

        await picker.get("[data-model-picker]").trigger("click");
        await nextTick();
        const manage = () => inside("[data-model-picker-manage]");
        expect(manage().getAttribute("aria-label")).toBe("管理模型…");
        inside("[data-model-picker-pages] button:last-child").click();
        await nextTick();
        manage().click();
        await nextTick();
        expect(picker.emitted("manage")).toHaveLength(1);
        picker.unmount();
    });

    const levels = (patch: Partial<NonNullable<InstanceType<typeof AgentRoleModelPicker>["$props"]["effort"]>> = {}) => ({kind: "levels" as const, levels: ["low", "medium", "high"], canOff: true, verified: true, value: "low", source: "session" as const, follow: {source: "role" as const, name: "主力"}, ...patch});
    const slider = () => inside("[data-model-picker-thinking]");
    /** 拨到第几档：测试环境没有布局，用键盘拨。 */
    const dial = async (at: number): Promise<void> => {
        while (Number(slider().getAttribute("aria-valuenow")) !== at) {
            const before = Number(slider().getAttribute("aria-valuenow"));
            press(slider(), before < at ? "ArrowRight" : "ArrowLeft");
            await nextTick();
            if (Number(slider().getAttribute("aria-valuenow")) === before) throw new Error(`拨不动：停在第 ${String(before)} 档`);
        }
    };
    const level = () => slider().getAttribute("aria-valuetext");
    const waves = () => Number(panel().querySelector<HTMLElement>("canvas[data-sky-style]")!.dataset.skyWaves);

    it("思考档：选了立刻显示、停下才发一次；连选只发最后一档（方向键即选中，宿主不会收到每一档）", async () => {
        const picker = await open({effort: levels()});
        expect([...slider().querySelectorAll("[data-thinking-level]")].map((item) => item.textContent?.trim())).toEqual(["关", "低", "中", "高"]);
        expect(slider().getAttribute("aria-valuemax")).toBe("3");
        // 合并窗口是 200 毫秒的真实计时器：只有拨假时钟才能断言“窗口内不发、窗口一到只发最后一档”。
        vi.useFakeTimers(); // test-lint-allow fake-timer: 见上
        try {
            await dial(2);
            await dial(3);
            expect(level()).toBe("高");
            vi.advanceTimersByTime(199); // test-lint-allow fake-timer: 见上
            expect(picker.emitted("select-thinking")).toBeUndefined();
            vi.advanceTimersByTime(1); // test-lint-allow fake-timer: 见上
            expect(picker.emitted("select-thinking")).toEqual([["high"]]);
        } finally {
            vi.useRealTimers();
        }
        picker.unmount();
    });

    it("写出去之后到宿主回写之前控件停在选的档上：1.5 秒后写失败才放手；第二次选档不被上一次的放手计时清掉", async () => {
        // 合并窗口与放手都是真实计时器：只有拨假时钟才能断言窗口内的状态。
        vi.useFakeTimers(); // test-lint-allow fake-timer: 见上一条
        try {
            const picker = await open({effort: levels({value: "low", source: "session"})});
            await dial(2);
            vi.advanceTimersByTime(200); // test-lint-allow fake-timer: 见上
            expect(picker.emitted("select-thinking")).toEqual([["medium"]]);
            // 宿主还没回写：仍停在选的“中”，没有跳回“低”。
            await nextTick();
            expect(level()).toBe("中");
            // 1.3 秒后再选一档：上一次的放手计时（到点会清掉待写的档）不能影响这一次。
            vi.advanceTimersByTime(1_300); // test-lint-allow fake-timer: 见上
            await dial(3);
            vi.advanceTimersByTime(200); // test-lint-allow fake-timer: 见上
            expect(picker.emitted("select-thinking")).toEqual([["medium"], ["high"]]);
            vi.advanceTimersByTime(1_000); // test-lint-allow fake-timer: 见上
            await nextTick();
            expect(level()).toBe("高");
            // 一直没有回写（写失败）：写出去 1.5 秒后放手，回到宿主的值。
            vi.advanceTimersByTime(600); // test-lint-allow fake-timer: 见上
            await nextTick();
            expect(level()).toBe("低");
            picker.unmount();
        } finally {
            vi.useRealTimers();
        }
    });

    it("宿主回写之后控件不再停在选的档上；点“用默认”取消还没发的选择；组件在窗口内卸载时选的档照样发出", async () => {
        vi.useFakeTimers(); // test-lint-allow fake-timer: 见上
        try {
            const written = await open({effort: levels({value: "low", source: "session"})});
            await dial(2);
            vi.advanceTimersByTime(200); // test-lint-allow fake-timer: 见上
            // 宿主写回了这一档、随后又被别处改成“高”：回写之后不能再被 pending 压着。
            await written.setProps({effort: levels({value: "medium", source: "session"})});
            await written.setProps({effort: levels({value: "high", source: "session"})});
            expect(level()).toBe("高");
            written.unmount();

            const reset = await open({effort: levels({value: "low", source: "session"})});
            await dial(3);
            inside("[data-model-picker-reset]").click();
            vi.advanceTimersByTime(2_000); // test-lint-allow fake-timer: 见上
            expect(reset.emitted("select-thinking")).toBeUndefined();
            expect(reset.emitted("reset-thinking")).toHaveLength(1);
            reset.unmount();

            const leaving = await open({effort: levels({value: "low", source: "session"})});
            await dial(2);
            leaving.unmount();
            expect(leaving.emitted("select-thinking")).toEqual([["medium"]]);
        } finally {
            vi.useRealTimers();
        }
    });

    it("跟随来的档写跟随谁，说明挂在滑杆上；自己拨过之后才有“还原”，点了回到跟随、焦点留在滑杆", async () => {
        const picker = await open({effort: levels({value: "medium", source: "role"})});
        expect(slider().getAttribute("aria-describedby")).toBe(inside("[data-model-picker-effort-note]").id);
        expect(inside("[data-model-picker-effort-note]").textContent).toContain("跟随主力");
        expect(inside("[data-model-picker-reset]")).toBeNull();
        await dial(3);
        const reset = inside("[data-model-picker-reset]");
        expect(reset).toBeNull();
        await picker.setProps({effort: levels({value: "high", source: "session"})});
        expect(inside("[data-model-picker-effort-note]").textContent).not.toContain("跟随");
        expect(inside("[data-model-picker-reset]").textContent).toContain("还原");
        inside("[data-model-picker-reset]").click();
        expect(picker.emitted("reset-thinking")).toHaveLength(1);
        expect(document.activeElement).toBe(slider());
        picker.unmount();
    });

    it("Home、End 到两头，到头再按不发", async () => {
        const picker = await open({effort: levels({value: "low", source: "session"})});
        press(slider(), "End");
        await nextTick();
        expect(level()).toBe("高");
        press(slider(), "ArrowRight");
        press(slider(), "Home");
        await nextTick();
        expect(level()).toBe("关闭");
        picker.unmount();
        expect(picker.emitted("select-thinking")).toEqual([["off"]]);
    });

    it("只有自己拨到最高档时发一次光波；宿主改到最高档、保存失败退回去都不发", async () => {
        const picker = await open({effort: levels({value: "low", source: "session"})});
        await dial(2);
        await vi.waitFor(() => expect(picker.emitted("select-thinking")).toEqual([["medium"]]));
        expect(waves()).toBe(0);
        await dial(3);
        await vi.waitFor(() => expect(waves()).toBe(1));
        // 一直没有回写：1.5 秒后退回宿主的“低”，不再发。
        await vi.waitFor(() => expect(level()).toBe("低"), {timeout: 4_000});
        await picker.setProps({effort: levels({value: "high", source: "session"})});
        expect(level()).toBe("高");
        await vi.waitFor(() => expect(panel().querySelector<HTMLElement>("canvas[data-sky-style]")!.dataset.skyRunning).toBe("true"));
        await picker.setProps({effort: levels({value: "off", source: "session"})});
        await vi.waitFor(() => expect(panel().querySelector<HTMLElement>("canvas[data-sky-style]")!.dataset.skyRunning).toBe("false"));
        expect(waves()).toBe(1);
        picker.unmount();
    });

    it("点了还原、宿主一直没改成：之后别处把档位改到最高，不发光波", async () => {
        // 最高只到“低”的模型：落位之后画面就停，“停了”正好说明这次落位已经算过。
        const only = (value: string) => levels({levels: ["low"], value, follow: {source: "role", name: "主力", value: "low"}});
        const running = () => panel().querySelector<HTMLElement>("canvas[data-sky-style]")!.dataset.skyRunning;
        const picker = await open({effort: only("off")});
        vi.useFakeTimers({toFake: ["setTimeout", "clearTimeout"]});
        inside("[data-model-picker-reset]").click();
        vi.advanceTimersByTime(1500);
        vi.useRealTimers();
        await picker.setProps({effort: only("low")});
        expect(running()).toBe("true");
        await vi.waitFor(() => expect(running()).toBe("false"));
        expect(waves()).toBe(0);
        // 宿主照着还原改了的，算用户拨到的。
        await picker.setProps({effort: only("off")});
        await vi.waitFor(() => expect(running()).toBe("false"));
        inside("[data-model-picker-reset]").click();
        await picker.setProps({effort: only("low")});
        await vi.waitFor(() => expect(waves()).toBe(1));
        picker.unmount();
    });

    it("高、极高、Max 才给浮层染星辉；低档与不能思考的模型没有", async () => {
        const six = ["low", "medium", "high", "xhigh", "max"];
        const picker = await open({effort: levels({levels: six, value: "low"})});
        const mood = () => panel().getAttribute("data-sky-mood");
        expect(mood()).toBeNull();
        for (const value of ["high", "xhigh", "max"]) {
            await picker.setProps({effort: levels({levels: six, value})});
            expect(mood()).toBe(value);
        }
        await picker.setProps({effort: {kind: "none", levels: [], canOff: false, verified: true, value: null, source: null}});
        expect(mood()).toBeNull();
        picker.unmount();
    });

    it("三套动画样式能换，换了不动当前档；缺省是星渊天仪；面板关上动画就停", async () => {
        const picker = await open({effort: levels({value: "high", source: "session"})});
        const canvas = () => panel().querySelector<HTMLElement>("canvas[data-sky-style]")!;
        expect(canvas().dataset.skyStyle).toBe("armillary");
        for (const thinkingStyle of ["star-river", "eclipse"] as const) {
            await picker.setProps({thinkingStyle});
            expect(canvas().dataset.skyStyle).toBe(thinkingStyle);
            expect(level()).toBe("高");
            expect(waves()).toBe(0);
        }
        const last = canvas();
        expect(last.dataset.skyRunning).toBe("true");
        await picker.get("[data-model-picker]").trigger("click");
        expect(last.dataset.skyRunning).toBe("false");
        picker.unmount();
    });

    it("华丽漫溢缺省关着；打开后高档的浮层带上标记，低档照样是素的，开关不动档位也不发光波", async () => {
        const six = ["low", "medium", "high", "xhigh", "max"];
        const picker = await open({effort: levels({levels: six, value: "max", source: "session"})});
        const lush = () => panel().hasAttribute("data-sky-lush");
        const sky = () => panel().querySelector(".acv-thinking-sky")!.classList.contains("is-lush");
        expect([lush(), sky()]).toEqual([false, false]);
        for (const thinkingStyle of ["armillary", "star-river", "eclipse"] as const) {
            await picker.setProps({thinkingStyle, thinkingLush: true});
            expect([lush(), sky(), level(), waves()]).toEqual([true, true, "Max", 0]);
            await picker.setProps({thinkingLush: false});
            expect([lush(), sky()]).toEqual([false, false]);
        }
        await picker.setProps({thinkingLush: true, effort: levels({levels: six, value: "low", source: "session"})});
        expect(panel().getAttribute("data-sky-mood")).toBeNull();
        await vi.waitFor(() => expect(panel().querySelector<HTMLElement>("canvas[data-sky-style]")!.dataset.skyRunning).toBe("false"));
        picker.unmount();
    });

    it("不能思考的模型整块收走；固定思考的写一句；没验证的档位加问号；只能降档的模型没有“关闭”", async () => {
        const none = await open({effort: {kind: "none", levels: [], canOff: false, verified: true, value: null, source: null}});
        expect(slider()).toBeNull();
        expect(panel().textContent).not.toContain("思考");
        expect(inside("[data-model-picker-manage]")).not.toBeNull();
        none.unmount();

        const fixed = await open({effort: {kind: "fixed", levels: [], canOff: false, verified: true, value: null, source: null}});
        expect(slider()).toBeNull();
        expect(inside("[data-model-picker-effort-note]").textContent).toContain("固定开启深度思考");
        fixed.unmount();

        const unverified = await open({effort: levels({verified: false, canOff: false})});
        expect([...slider().querySelectorAll("[data-thinking-level]")].map((item) => item.textContent?.trim())).toEqual(["低", "中", "高"]);
        expect(inside("[data-model-picker-effort-note] [role='img']").getAttribute("aria-label")).toContain("没写支持哪几档");
        unverified.unmount();
    });

    it("旧宿主只给档位列表时照旧：多于一档才有控件", async () => {
        const single = await open({thinkingLevels: ["high"]});
        expect(panel().querySelector("[data-model-picker-thinking]")).toBeNull();
        single.unmount();
        const several = await open({thinkingLevels: ["off", "low", "high"], thinking: "low"});
        expect([...slider().querySelectorAll("[data-thinking-level]")].map((item) => item.getAttribute("title"))).toEqual(["关闭", "低", "高"]);
        several.unmount();
    });

    describe("模型库的大组", () => {
        const big = Array.from({length: 587}, (_, index) => ({key: `or/m-${String(index)}`, label: `模型 ${String(index)}`, supportsImages: true, groupId: "or"}));
        const bigModels = [{key: "", label: "跟随默认", supportsImages: false}, ...big, {key: "d/v4", label: "DeepSeek V4", supportsImages: false, groupId: "ds"}];
        const groups = [{id: "or", name: "OpenRouter"}, {id: "ds", name: "DeepSeek"}];
        const rows = () => panel().querySelectorAll("[data-model-picker-model]").length;
        const toModels = async () => {
            inside("[data-model-picker-pages] button:last-child").click();
            await nextTick();
        };

        it("多于 8 个的组先出 6 个；当前模型不在前面时出它附近的 6 个，“展开全部”才出整组", async () => {
            const away = await open({models: bigModels, groups, modelKey: "d/v4", roles: []});
            await toModels();
            expect(rows()).toBe(6 + 1);
            expect(inside("[data-group-head='or']").getAttribute("aria-label")).toBe("OpenRouter，587 个模型");
            inside("[data-group-head='or']").click();
            await nextTick();
            expect(rows()).toBe(1);
            expect(inside("[data-group-head='or']").getAttribute("aria-expanded")).toBe("false");
            away.unmount();

            const here = await open({models: bigModels, groups, modelKey: "or/m-300", roles: []});
            await toModels();
            expect(rows()).toBe(6 + 1);
            expect(inside("[data-model-picker-model='or/m-300']").getAttribute("aria-current")).toBe("true");
            inside("[data-model-picker-show-all]").click();
            await nextTick();
            expect(rows()).toBe(588);
            expect(panel().querySelector("[data-model-picker-show-all]")).toBeNull();
            here.unmount();
        });

        it("搜索时只渲染命中项，清空后回到先出 6 个；焦点所在的行没了时落到那一组的组头", async () => {
            const picker = await open({models: bigModels, groups, modelKey: "d/v4", roles: []});
            await toModels();
            const input = await search("模型 58");
            expect(rows()).toBe(8);
            inside("[data-model-picker-model='or/m-58']").focus();
            input.value = "";
            input.dispatchEvent(new Event("input"));
            await nextTick();
            await vi.waitFor(() => expect(document.activeElement).toBe(inside("[data-group-head='or']")));
            expect(rows()).toBe(6 + 1);
            picker.unmount();
        });

        it("键盘：搜索框、组头、行在同一条方向键序列里；Home、End 到首末；左右键在行与它的星之间来回", async () => {
            const picker = await open({models: bigModels, groups, modelKey: "or/m-300", roles: [], handy: {starred: [], recent: []}});
            await toModels();
            const input = await search("");
            input.focus();
            press(input, "ArrowDown");
            expect(document.activeElement).toBe(inside("[data-group-head='or']"));
            press(document.activeElement!, "ArrowDown");
            expect((document.activeElement as HTMLElement).dataset.modelPickerModel).toBe("or/m-297");
            press(document.activeElement!, "ArrowLeft");
            expect((document.activeElement as HTMLElement).dataset.modelPickerStar).toBe("or/m-297");
            press(document.activeElement!, "ArrowRight");
            press(document.activeElement!, "ArrowUp");
            press(document.activeElement!, "ArrowUp");
            expect(document.activeElement).toBe(input);
            press(inside("[data-group-head='or']"), "End");
            expect(document.activeElement).toBe(inside("[data-model-picker-model='d/v4']"));
            press(document.activeElement!, "Home");
            expect(document.activeElement).toBe(input);
            picker.unmount();
        });
    });

    it("按角色 ↔ 全部模型切页：data-model-picker-view 随页签切换，不打断搜索展开与收起", async () => {
        const picker = await open();
        expect(inside("[data-model-picker-view]").dataset.modelPickerView).toBe("roles");
        inside("[data-model-picker-pages] button:last-child").click();
        await nextTick();
        expect(inside("[data-model-picker-view]").dataset.modelPickerView).toBe("models");
        const input = await search("DeepSeek");
        expect(inside("[data-model-picker-view]").dataset.modelPickerView).toBe("search");
        expect(document.activeElement).toBe(input);
        inside("[data-model-picker-search-close]").click();
        await nextTick();
        expect(inside("[data-model-picker-view]").dataset.modelPickerView).toBe("models");
        inside("[data-model-picker-pages] button:first-child").click();
        await nextTick();
        expect(inside("[data-model-picker-view]").dataset.modelPickerView).toBe("roles");
        picker.unmount();
    });

    it("图标只是视图里的键：表晚到时首字母块换成图标，不用重建视图", async () => {
        const table = shallowRef<Record<string, string>>({});
        const Host = defineComponent({
            setup() {
                provideAgentView({locale: () => "zh-CN", renderers: () => ({icons: (icon) => (icon.kind === "key" && table.value[icon.key] !== undefined ? {kind: "image", src: table.value[icon.key]!} : null)})});
                return () => h(AgentRoleModelPicker, {roles: [{key: "role:main", name: "主力", axis: "gradient", modelLabel: "DeepSeek V4", modelIcon: {kind: "key", set: "provider", key: "deepseek", fallback: "DeepSeek"}}], models, modelKey: "role:main", effectiveModel: "DeepSeek V4", thinkingLevels: [], thinking: null});
            },
        });
        const view = mount(Host, {attachTo: document.body});
        await view.get("[data-model-picker]").trigger("click");
        await nextTick();
        const row = () => document.body.querySelector("[data-model-picker-role='role:main']")!;
        expect(row().querySelector("img")).toBeNull();
        expect(row().textContent).toContain("D");
        table.value = {deepseek: "data:image/svg+xml,%3Csvg%3E%3C/svg%3E"};
        await nextTick();
        expect(row().querySelector("img")?.getAttribute("src")).toContain("data:image/svg+xml");
        view.unmount();
    });
});

describe("AgentModelPicker", () => {
    it("“管理模型…”只在 canManage 时有，选中发出 manage；用不了的模型灰掉并写原因；组名写在右侧", () => {
        const models = [{key: "a", label: "Sonnet", supportsImages: true, group: "OpenRouter"}, {key: "b", label: "Sonnet", supportsImages: true, group: "Anthropic", unavailable: "ANTHROPIC_API_KEY 没有值"}];
        const picker = mount(AgentModelPicker, {props: {models, modelKey: "a", thinkingLevels: [], thinking: null, canManage: true}});
        const items = picker.getComponent(DropdownMenu).props("items") as {id: string; disabled?: boolean; title?: string; shortcut?: string}[];
        expect(items.map((item) => item.id)).toEqual(["model:a", "model:b", "sep-manage", "manage"]);
        expect(items[0]).toMatchObject({shortcut: "OpenRouter"});
        expect(items[1]).toMatchObject({disabled: true, title: "ANTHROPIC_API_KEY 没有值", shortcut: "Anthropic"});
        picker.getComponent(DropdownMenu).vm.$emit("select", "manage");
        expect(picker.emitted("manage")).toHaveLength(1);
        picker.unmount();

        const plain = mount(AgentModelPicker, {props: {models, modelKey: "a", thinkingLevels: [], thinking: null}});
        expect((plain.getComponent(DropdownMenu).props("items") as {id: string}[]).some((item) => item.id === "manage")).toBe(false);
        plain.unmount();
    });

    it("那个 Agent 用不了、清单已经清空：照样画着、停用，不写“未选择”，悬停写原因", () => {
        const picker = mount(AgentModelPicker, {props: {models: [], modelKey: null, thinkingLevels: [], thinking: null, disabled: true, disabledReason: "自定义 Codex 路径无效"}});
        const trigger = picker.get("[data-model-picker]");
        expect(trigger.text()).toBe("模型不可用");
        expect(trigger.attributes()).toMatchObject({disabled: "", title: "自定义 Codex 路径无效"});
        picker.unmount();
    });
});

describe("AgentConversationComposer 可用性的说明（ui/agent-conversation-view.md 的“输入框与待处理区”）", () => {
    function mountWith(context: ReturnType<typeof ctx>) {
        const actions: unknown[] = [];
        const Host = defineComponent({
            setup() {
                provideAgentView({locale: () => "zh-CN", renderers: () => ({})});
                return () => h(AgentConversationComposer, {ctx: context, services: {}, registry, onAction: (action: unknown) => actions.push(action)});
            },
        });
        return {wrapper: mount(Host, {attachTo: document.body}), actions};
    }
    const placeholder = (wrapper: ReturnType<typeof mount>) => wrapper.get("textarea").attributes("placeholder");

    it("模型配置解析失败时内嵌故障眉区：不锁输入框、保留草稿可编辑，发送与继续停用并写明原因；点修复发 availability.act，点推荐模型发 model.set", async () => {
        const {wrapper, actions} = mountWith(ctx({
            availability: {
                status: "profile-unavailable",
                title: "“深度”还没选模型",
                message: "主创默认用“深度”的模型对话。",
                icon: "i-lucide-link-2-off",
                actions: [{id: "bind-role", label: "去选模型"}],
                alternatives: [
                    {modelKey: "deepseek/v3.2", label: "DeepSeek V3.2"},
                    {modelKey: "anthropic/sonnet", label: "Claude Sonnet 4.5"},
                ],
            },
            composer: {
                resume: "interrupted",
                draft: {text: "先保留这段打好的草稿", version: 1},
            },
        }));
        const card = wrapper.get("[data-fault-brow] [data-notice-card]");
        expect(wrapper.find(".acv-composer__frame [data-notice-card]").exists()).toBe(false);
        expect(card.attributes("data-fault-tone")).toBe("warning");
        expect(card.get("[data-slip-title]").text()).toBe("“深度”还没选模型");
        expect(card.get("[data-slip-message]").text()).toBe("主创默认用“深度”的模型对话。");
        expect(card.find(".i-lucide-link-2-off").exists()).toBe(true);
        // 极简单层轻浮纸签不再堆冗余换模芯片排，改由下方模型选择触发器点亮原位状态圆点与语调描边。
        expect(card.find("[data-fault-alternative]").exists()).toBe(false);
        const pickerTrigger = wrapper.get("[data-model-picker]");
        expect(pickerTrigger.attributes("data-fault-tone")).toBe("warning");
        expect(pickerTrigger.find("[data-model-picker-fault-dot]").exists()).toBe(true);
        // 输入框绝不锁死成只读，草稿原样留着且可继续编辑。
        expect(wrapper.get("[data-agent-composer]").attributes("data-readonly")).toBeUndefined();
        const textarea = wrapper.get("textarea");
        expect(textarea.attributes("readonly")).toBeUndefined();
        expect(textarea.attributes("disabled")).toBeUndefined();
        expect((textarea.element as HTMLTextAreaElement).value).toBe("先保留这段打好的草稿");
        expect(placeholder(wrapper)).toBe("上次运行已中断。按回车继续，或输入内容后继续");
        // 发送键被拦住且悬停写明故障原因，回车不提交、不清空草稿。
        const sendBtn = wrapper.get(".acv-composer__primary");
        expect(sendBtn.attributes("disabled")).toBeDefined();
        expect(sendBtn.attributes("title")).toBe("“深度”还没选模型");
        await textarea.trigger("keydown", {key: "Enter"});
        expect(actions).toEqual([]);
        expect((textarea.element as HTMLTextAreaElement).value).toBe("先保留这段打好的草稿");

        await card.get("[data-availability-action='bind-role']").trigger("click");
        expect(actions).toEqual([
            {type: "availability.act", action: "bind-role"},
        ]);
        wrapper.unmount();
    });

    it("发话后遇到运行时模型故障（composer.fault）：独立危险语调纸签悬停框上，保留草稿与图片附件，模型触发器联动危险状态点", async () => {
        const {wrapper, actions} = mountWith(ctx({
            composer: {
                roles: [{key: "role:main", name: "主力", axis: "gradient", isDefault: true, modelLabel: "GPT-5.4", effort: "low"}],
                modelKey: "role:main",
                effectiveModel: "GPT-5.4",
                resume: "error-fix",
                draft: {text: "对照 ![image #1](sessions://s1/home/attachments/a.png) 再核对一次", version: 1},
                fault: {
                    tone: "danger",
                    title: "OpenRouter 密钥被拒（401）",
                    message: "换好密钥后点“已恢复，继续”，或在下方换用其他模型。",
                    icon: "i-lucide-key-round",
                    actions: [{id: "set-key", label: "去换密钥"}, {id: "dismiss-fault", label: "已恢复，继续"}],
                    alternatives: [{modelKey: "deepseek/chat", label: "DeepSeek Chat"}],
                },
            },
        }));
        const card = wrapper.get("[data-fault-brow] [data-notice-card]");
        expect(wrapper.find(".acv-composer__frame [data-notice-card]").exists()).toBe(false);
        expect(card.attributes("data-fault-tone")).toBe("danger");
        expect(card.get("[data-slip-title]").text()).toBe("OpenRouter 密钥被拒（401）");
        expect(card.find("[data-fault-alternative]").exists()).toBe(false);
        const roleTrigger = wrapper.get("[data-model-picker]");
        expect(roleTrigger.attributes("data-fault-tone")).toBe("danger");
        expect(roleTrigger.find("[data-model-picker-fault-dot]").exists()).toBe(true);
        expect(wrapper.get("textarea").attributes("readonly")).toBeUndefined();
        expect(wrapper.get(".acv-composer__primary").attributes("disabled")).toBeDefined();
        expect(wrapper.get(".acv-composer__primary").attributes("title")).toBe("OpenRouter 密钥被拒（401）");
        await card.get("[data-availability-action='set-key']").trigger("click");
        expect(actions).toEqual([{type: "availability.act", action: "set-key"}]);
        wrapper.unmount();
    });

    it("模型故障态放行不依赖当前故障模型的斜杠命令（/clear、/new 等），并支持点“已恢复，继续”次要动作", async () => {
        const {wrapper, actions} = mountWith(ctx({
            composer: {
                resume: "error-fix",
                fault: {
                    title: "DeepSeek 额度或余额已用完",
                    message: "充值或恢复额度后即可继续发话。",
                    icon: "i-lucide-gauge",
                    actions: [{id: "check-provider", label: "去查看服务商"}, {id: "dismiss-fault", label: "已恢复，继续"}],
                },
            },
        }));
        // 次要动作按钮“已恢复，继续”照常发出 availability.act。
        await wrapper.get("[data-availability-action='dismiss-fault']").trigger("click");
        expect(actions.splice(0)).toEqual([{type: "availability.act", action: "dismiss-fault"}]);

        // 普通文字与依赖模型推理的 `/compact` 在故障未解除时仍被拦下。
        const input = wrapper.get("textarea");
        await input.setValue("继续往下写");
        actions.splice(0);
        expect(wrapper.get(".acv-composer__primary").attributes("disabled")).toBeDefined();
        await input.trigger("keydown", {key: "Enter"});
        expect(actions).toEqual([]);

        await input.setValue("/compact");
        actions.splice(0);
        expect(wrapper.get(".acv-composer__primary").attributes("disabled")).toBeDefined();
        await input.trigger("keydown", {key: "Enter"});
        expect(actions).toEqual([]);

        // 不依赖当前故障模型推理的 `/clear` 与 `/new`：发送键解锁，回车与点击发送均可执行。
        await input.setValue("/clear");
        actions.splice(0);
        expect(wrapper.get(".acv-composer__primary").attributes("disabled")).toBeUndefined();
        await input.trigger("keydown", {key: "Enter"});
        expect(actions.splice(0)).toEqual([{type: "command.run", name: "clear", argsText: ""}]);

        await input.setValue("/new");
        actions.splice(0);
        await wrapper.get(".acv-composer__primary").trigger("click");
        expect(actions.splice(0)).toEqual([{type: "command.run", name: "new", argsText: ""}]);
        wrapper.unmount();
    });

    it("别的不可用状态保留一行，占位写说明；ready 时的能力提示也是一行，占位照常", () => {
        const archived = mountWith(ctx({availability: {status: "archived", message: "此会话已归档。", actions: [{id: "restore", label: "恢复"}]}}));
        expect(archived.wrapper.find("[data-notice-card]").exists()).toBe(false);
        expect(archived.wrapper.get("[data-composer-availability]").text()).toContain("此会话已归档。");
        expect(placeholder(archived.wrapper)).toBe("此会话已归档。");
        archived.wrapper.unmount();

        const gap = mountWith(ctx({availability: {status: "ready", message: "这个模型不能看图。", actions: []}}));
        expect(gap.wrapper.find("[data-notice-card]").exists()).toBe(false);
        expect(gap.wrapper.get("[data-composer-availability]").text()).toContain("这个模型不能看图。");
        expect(placeholder(gap.wrapper)).toBe("输入消息，回车发送");
        gap.wrapper.unmount();
    });
});

describe("AgentConversationComposer 带弹层的按钮（ui/agent-conversation-view.md 的“输入框与待处理区”）", () => {
    /** 宿主登记的弹层组件：两个按钮，一个插一段文字、一个关上。 */
    const Picker = defineComponent({
        props: {
            insert: {type: Function as PropType<ToolbarPopoverProps["insert"]>, required: true},
            close: {type: Function as PropType<ToolbarPopoverProps["close"]>, required: true},
        },
        setup: (props) => () => h("div", [
            h("button", {"data-test-insert": "", onClick: () => props.insert(":lyra/开心:")}, "插"),
            h("button", {"data-test-close": "", onClick: () => props.close()}, "关"),
            h("button", {"data-test-blur": "", onClick: () => props.close({restoreFocus: false})}, "失焦"),
        ]),
    });
    const stickers: AgentViewContribution = {source: "test-stickers", toolbarButtons: [{id: "stickers", icon: "i-lucide-smile-plus", label: "表情", placement: "after-add", popover: async () => Picker}]};
    const withStickers = createAgentViewRegistry([builtinComposerContribution, plus, stickers]);
    function mountWith(context: ReturnType<typeof ctx>, layout: "stacked" | "inline" = "stacked") {
        const Host = defineComponent({
            setup() {
                // 显式注入编辑器：`+` 菜单才列出触发字符（缺省的普通文本框没有触发菜单）。
                provideAgentView({locale: () => "zh-CN", renderers: () => ({promptEditor: PlainPromptEditor})});
                return () => h(AgentConversationComposer, {ctx: context, services: {}, registry: withStickers, layout});
            },
        });
        return mount(Host, {attachTo: document.body});
    }

    it("两层版式里在 `+` 后面；单行版式里并入前置按钮", () => {
        const stacked = mountWith(ctx({interaction: {triggers: ["/"]}}));
        const tools = [...stacked.get(".acv-composer__tools").element.querySelectorAll<HTMLElement>("[data-composer-action='plus'], [data-composer-toolbar]")].map((element) => element.dataset.composerAction ?? element.dataset.composerToolbar);
        expect(tools.indexOf("stickers")).toBe(tools.indexOf("plus") + 1);
        stacked.unmount();
        const inline = mountWith(ctx(), "inline");
        expect(inline.find(".acv-composer__leading [data-composer-toolbar='stickers']").exists()).toBe(true);
        inline.unmount();
    });

    it("点了开弹层；组件插的文字落在光标处；关上后焦点回编辑器、光标不动；再点按钮关上", async () => {
        const wrapper = mountWith(ctx({composer: {draft: {text: "今天写完啦明天见", version: 1}}}));
        const textarea = wrapper.get("textarea").element as HTMLTextAreaElement;
        textarea.focus();
        textarea.setSelectionRange(5, 5);
        await wrapper.get("[data-composer-toolbar='stickers']").trigger("click");
        await flushPromises();
        expect(wrapper.get("[data-composer-toolbar='stickers']").attributes("aria-expanded")).toBe("true");
        document.querySelector<HTMLButtonElement>("[data-composer-popover] [data-test-insert]")!.click();
        await nextTick();
        expect(textarea.value).toBe("今天写完啦:lyra/开心:明天见");
        document.querySelector<HTMLButtonElement>("[data-composer-popover] [data-test-close]")!.click();
        await flushPromises();
        expect(document.activeElement).toBe(textarea);
        expect(textarea.selectionStart).toBe(5 + ":lyra/开心:".length);
        expect(wrapper.get("[data-composer-toolbar='stickers']").attributes("aria-expanded")).toBe("false");
        // 按钮按下不夺焦点：开着时再点，面板不会先失焦关上、再被这次点击打开。
        const press = new MouseEvent("mousedown", {bubbles: true, cancelable: true});
        wrapper.get("[data-composer-toolbar='stickers']").element.dispatchEvent(press);
        expect(press.defaultPrevented).toBe(true);
        await wrapper.get("[data-composer-toolbar='stickers']").trigger("click");
        await flushPromises();
        await wrapper.get("[data-composer-toolbar='stickers']").trigger("click");
        expect(wrapper.get("[data-composer-toolbar='stickers']").attributes("aria-expanded")).toBe("false");
        // 组件说焦点已到别处：关上，不把焦点抢回编辑器。
        await wrapper.get("[data-composer-toolbar='stickers']").trigger("click");
        await flushPromises();
        const blur = document.querySelector<HTMLButtonElement>("[data-composer-popover] [data-test-blur]")!;
        blur.focus();
        blur.click();
        await flushPromises();
        expect(wrapper.get("[data-composer-toolbar='stickers']").attributes("aria-expanded")).toBe("false");
        expect(document.activeElement).not.toBe(textarea);
        wrapper.unmount();
    });

    it("不能发送时按钮禁用", () => {
        const wrapper = mountWith(ctx({interaction: {canSend: false}}));
        expect(wrapper.get("[data-composer-toolbar='stickers']").attributes("disabled")).toBeDefined();
        wrapper.unmount();
    });
});

describe("AgentConversationComposer 暂停的待发消息与停止的两个选项", () => {
    const heldItem = {id: "h1", text: "留着的", delivery: "followup" as const, held: {reason: "你停止了运行"}};
    const actionsOf = (view: ReturnType<typeof mountComposer>) => (view.findComponent(AgentConversationComposer).emitted("action") ?? []).map((args) => args[0]);
    const placeholderOf = (view: ReturnType<typeof mountComposer>) => view.get("textarea").attributes("placeholder");

    it("空闲有留着的：占位与发送键是继续，空着发送与头行的继续都发 run.continue；中断与留着同时成立时占位合成一句", async () => {
        const view = mountComposer({ctx: ctx({composer: {queued: [heldItem]}})});
        expect(placeholderOf(view)).toBe("按回车发出暂停的待发消息，或输入新消息一起发");
        const primary = view.get(".acv-composer__primary");
        expect(primary.attributes("data-composer-action")).toBe("resume");
        await primary.trigger("click");
        await view.get("[data-queued-continue]").trigger("click");
        expect(actionsOf(view)).toEqual([{type: "run.continue"}, {type: "run.continue"}]);
        view.unmount();

        const both = mountComposer({ctx: ctx({composer: {queued: [heldItem], resume: "interrupted"}})});
        expect(placeholderOf(both)).toBe("上次运行已中断，待发消息已暂停。按回车继续");
        both.unmount();
    });

    it("暂停的待发消息发完之后（宿主给空的 queued、resume 为 null），占位回到普通占位，不留着上一句", async () => {
        const current = shallowRef(ctx({composer: {queued: [heldItem]}}));
        const Host = defineComponent({
            setup() {
                provideAgentView({locale: () => "zh-CN", renderers: () => ({})});
                return () => h(AgentConversationComposer, {ctx: current.value, services: {}, registry});
            },
        });
        const view = mount(Host, {attachTo: document.body});
        expect(placeholderOf(view as unknown as ReturnType<typeof mountComposer>)).toBe("按回车发出暂停的待发消息，或输入新消息一起发");
        current.value = ctx({composer: {queued: [], resume: null}});
        await nextTick();
        expect(placeholderOf(view as unknown as ReturnType<typeof mountComposer>)).toBe("输入消息，回车发送");
        view.unmount();
    });

    it("出错三档：占位按处理方式分档、发送键是继续、data-resume 带档名；与留着的话同时时三档共用一句", async () => {
        const tiers = [
            ["error", "上一轮出错了。按回车继续，或输入内容后发送"],
            ["error-fix", "上一轮出错了。处理后按回车继续，或输入内容后发送"],
            ["error-wait", "请求太频繁。稍等片刻按回车继续，或输入内容后发送"],
        ] as const;
        for (const [resume, expected] of tiers) {
            const view = mountComposer({ctx: ctx({composer: {resume}})});
            expect(placeholderOf(view)).toBe(expected);
            expect(view.get("[data-agent-composer]").attributes("data-resume")).toBe(resume);
            const primary = view.get(".acv-composer__primary");
            expect(primary.attributes("data-composer-action")).toBe("resume");
            expect(primary.attributes("title")).toBe("继续");
            await primary.trigger("click");
            expect(actionsOf(view)).toEqual([{type: "run.continue"}]);
            view.unmount();

            const held = mountComposer({ctx: ctx({composer: {resume, queued: [heldItem]}})});
            expect(placeholderOf(held)).toBe("上一轮出错了，待发消息已暂停。按回车继续");
            held.unmount();
        }
    });

    it("没有继续态：不给 resume 字段与 null 都是普通占位、发送键是发送、不带 data-resume；写了字时出错档也是发送", () => {
        const none = mountComposer({ctx: ctx()});
        expect(placeholderOf(none)).toBe("输入消息，回车发送");
        expect(none.get("[data-agent-composer]").attributes("data-resume")).toBeUndefined();
        expect(none.get(".acv-composer__primary").attributes("data-composer-action")).toBe("send");
        none.unmount();

        // 旧宿主不给字段：undefined 不进继续态。createAgentContext 会补 null，所以直接改字面对象。
        const base = ctx();
        const legacy = mountComposer({ctx: {...base, composer: {...base.composer, resume: undefined as never}}});
        expect(legacy.get(".acv-composer__primary").attributes("data-composer-action")).toBe("send");
        expect(legacy.get("[data-agent-composer]").attributes("data-resume")).toBeUndefined();
        legacy.unmount();

        const typed = mountComposer({ctx: ctx({composer: {resume: "error", draft: {text: "换个写法", version: 1}}})});
        expect(typed.get(".acv-composer__primary").attributes("data-composer-action")).toBe("send");
        typed.unmount();
    });

    it("宿主正在继续：编辑器照常可写，发送键与头行的继续不可用、写明原因；点头行的继续后焦点回编辑器", async () => {
        const busy = mountComposer({ctx: ctx({interaction: {continuing: true}, composer: {queued: [heldItem]}})});
        expect(busy.get("textarea").attributes("readonly")).toBeUndefined();
        expect(busy.get(".acv-composer__primary").attributes("disabled")).toBeDefined();
        expect(busy.get("[data-queued-continue]").attributes("title")).toBe("正在继续");
        busy.unmount();

        const view = mountComposer({ctx: ctx({composer: {queued: [heldItem]}})});
        (view.get("[data-queued-continue]").element as HTMLElement).focus();
        await view.get("[data-queued-continue]").trigger("click");
        await flushPromises();
        expect(document.activeElement).toBe(view.get("textarea").element);
        view.unmount();
    });

    it("运行中有留着的按运行中的规则；停止中、不可用、不允许发送时头行的继续不可用", () => {
        const running = mountComposer({ctx: ctx({run: {status: "running"}, interaction: {canStop: true, canSteer: true, canQueue: true}, composer: {queued: [heldItem]}})});
        expect(running.get(".acv-composer__primary").attributes("data-composer-action")).toBe("stop");
        expect(running.get("[data-queued-continue]").attributes("aria-disabled")).toBe("false");
        expect(placeholderOf(running)).toBe("回车补充说明，Ctrl+回车稍后发送");
        running.unmount();

        const cannotSend = mountComposer({ctx: ctx({interaction: {canSend: false}, composer: {queued: [heldItem]}})});
        expect(cannotSend.get("[data-queued-continue]").attributes("aria-disabled")).toBe("true");
        cannotSend.unmount();

        const stopping = mountComposer({ctx: ctx({run: {status: "stopping"}, composer: {queued: [heldItem]}})});
        expect(stopping.get("[data-queued-continue]").attributes("aria-disabled")).toBe("true");
        stopping.unmount();

        const archived = mountComposer({ctx: ctx({availability: {status: "archived", message: "此会话已归档。", actions: []}, composer: {queued: [heldItem]}})});
        expect(archived.get("[data-queued-continue]").attributes("title")).toBe("此会话已归档。");
        archived.unmount();
    });

    /** 像用户一样打开停止旁的下拉：聚焦箭头、按下方向键，等菜单挂到 body 上（测试写法的“组件测试经用户操作触发子组件的事件”）。 */
    async function openStopMenu(view: ReturnType<typeof mountComposer>): Promise<void> {
        const more = view.get("[data-composer-action='stop-more']");
        (more.element as HTMLElement).focus();
        await more.trigger("keydown", {key: "ArrowDown"});
        for (let round = 0; round < 5; round += 1) await nextTick();
    }
    const menuItems = () => [...document.body.querySelectorAll("[role=menuitem]")] as HTMLElement[];

    it("stopClearing 不为空时停止旁有下拉箭头，选“停止并清空待发消息”发出 clearQueue；点停止本身不带；停止中箭头 aria-disabled、不开菜单；有字时不出现", async () => {
        const base = {run: {status: "running" as const}, interaction: {canStop: true, canQueue: true, stopClearing: {count: 3}}};
        const view = mountComposer({ctx: ctx(base)});
        const more = view.get("[data-composer-action='stop-more']");
        expect(more.attributes("aria-haspopup")).toBe("menu");
        expect(more.attributes("aria-label")).toBe("更多停止方式");
        await openStopMenu(view);
        expect(menuItems().map((item) => item.textContent?.trim())).toEqual(["停止并清空待发消息（3 条）"]);
        menuItems()[0]!.click();
        await flushPromises();
        await view.get(".acv-composer__primary").trigger("click");
        expect(actionsOf(view)).toEqual([{type: "composer.stop", clearQueue: true}, {type: "composer.stop"}]);
        view.unmount();

        const stopping = mountComposer({ctx: ctx({...base, run: {status: "stopping"}})});
        expect(stopping.get("[data-composer-action='stop-more']").attributes("aria-disabled")).toBe("true");
        await openStopMenu(stopping);
        expect(menuItems()).toEqual([]);
        expect(stopping.get("[data-composer-action='stop-more']").attributes("aria-expanded")).toBe("false");
        stopping.unmount();

        const typed = mountComposer({ctx: ctx({...base, composer: {draft: {text: "还要说", version: 1}}})});
        expect(typed.find("[data-composer-action='stop-more']").exists()).toBe(false);
        typed.unmount();

        const none = mountComposer({ctx: ctx({...base, interaction: {canStop: true, stopClearing: null}})});
        expect(none.find("[data-composer-action='stop-more']").exists()).toBe(false);
        none.unmount();
    });

    it("菜单开着时 stopClearing 变空：菜单关上、箭头消失；之后箭头再出现时菜单不自己打开", async () => {
        const running = ctx({run: {status: "running"}, interaction: {canStop: true, canQueue: true, stopClearing: {count: 2}}});
        const current = shallowRef(running);
        const Host = defineComponent({
            setup() {
                provideAgentView({locale: () => "zh-CN", renderers: () => ({})});
                return () => h(AgentConversationComposer, {ctx: current.value, services: {}, registry});
            },
        });
        const view = mount(Host, {attachTo: document.body});
        await openStopMenu(view as ReturnType<typeof mountComposer>);
        expect(menuItems()).toHaveLength(1);
        // 用户的话都被取走了，运行还在跑。
        current.value = ctx({run: {status: "running"}, interaction: {canStop: true, canQueue: true, stopClearing: null}});
        for (let round = 0; round < 5; round += 1) await nextTick();
        await flushPromises();
        expect(menuItems()).toEqual([]);
        expect(view.find("[data-composer-action='stop-more']").exists()).toBe(false);
        // 又排了一条：箭头回来，菜单是关着的。
        current.value = running;
        for (let round = 0; round < 5; round += 1) await nextTick();
        await flushPromises();
        expect(view.find("[data-composer-action='stop-more']").attributes("aria-expanded")).toBe("false");
        expect(menuItems()).toEqual([]);
        view.unmount();
    });
});

describe("审批模式控件（agent/modes.md 输出 11）", () => {
    const approval = {value: "ask", options: [{key: "ask", label: "每次询问", description: "读取与只写会话自己目录的调用不问，其余每次都要批准", icon: "i-lucide-shield-question"}]};
    const modes = [{key: "normal", label: "普通"}, {key: "plan", label: "计划"}];

    it("非普通模式时写明此刻由模式定：只改会话自己的目录，切回普通模式后按审批模式走；普通模式只写审批模式", () => {
        const gated = mountComposer({ctx: ctx({composer: {modes, mode: "plan", approval}})});
        expect(gated.get("[data-composer-action='approval']").attributes("aria-label")).toBe("审批模式：每次询问（计划模式下只改会话自己的目录，切回普通模式后按它走）");
        gated.unmount();
        const normal = mountComposer({ctx: ctx({composer: {modes, mode: "normal", approval}})});
        expect(normal.get("[data-composer-action='approval']").attributes("aria-label")).not.toContain("模式下");
        normal.unmount();
    });
});

describe("AgentConversationComposer 追问一件活", () => {
    const actionsOf = (view: ReturnType<typeof mountComposer>) => (view.findComponent(AgentConversationComposer).emitted("action") ?? []).map((args) => args[0]);

    it("运行中也只发文字：发送键发 work.followUp（去掉首尾空白），不换停止；✕ 发 work.followUpEnd", async () => {
        const view = mountComposer({ctx: ctx({run: {status: "running"}, interaction: {canSteer: true, canStop: true}, composer: {draft: {text: "  改查清代的  ", version: 1}}}), followUp: {title: "查霜降的旧俗"}});
        expect(view.get("[data-composer-follow-up]").text()).toContain("追问“查霜降的旧俗”");
        expect(view.get("textarea").attributes("placeholder")).toBe("想让它改查什么，直接说");
        const primary = view.get(".acv-composer__primary");
        expect(primary.attributes("data-composer-action")).toBe("send");
        await primary.trigger("click");
        await view.get("[data-composer-follow-up-end]").trigger("click");
        expect(actionsOf(view)).toEqual([{type: "work.followUp", text: "改查清代的"}, {type: "work.followUpEnd"}]);
        view.unmount();
    });

    it("空的不发；不追问时没有那一行", async () => {
        const empty = mountComposer({ctx: ctx(), followUp: {title: "查霜降的旧俗"}});
        await empty.get(".acv-composer__primary").trigger("click");
        expect(actionsOf(empty)).toEqual([]);
        empty.unmount();

        const plain = mountComposer({ctx: ctx()});
        expect(plain.find("[data-composer-follow-up]").exists()).toBe(false);
        plain.unmount();
    });
});

describe("仅图片附件与 sendBlockedReason", () => {
    const actionsOf = (view: ReturnType<typeof mountComposer>) => (view.findComponent(AgentConversationComposer).emitted("action") ?? []).map((args) => args[0]);

    it("canRegisterImages 开启图片文件框（限制常见图片格式），sendBlockedReason 挡住发送但保留输入与模型切换可用", async () => {
        const view = mountComposer({
            injectedEditor: true,
            ctx: ctx({
                interaction: {canSend: true, canRegisterImages: true, canRegisterAttachments: false, canChangeRuntime: true},
                composer: {
                    draft: {text: "看看这张图 ![image #1](extchat-media://c1/a.png)", version: 1},
                    models: [{key: "m1", label: "Text Model", supportsImages: false}],
                    modelKey: "m1",
                    sendBlockedReason: "当前模型不支持看图",
                },
            }),
        });
        const fileInput = view.get("input[type='file']");
        expect(fileInput.attributes("accept")).toBe("image/png,image/jpeg,image/gif,image/webp");
        expect(view.get("[data-agent-composer]").attributes("data-readonly")).toBeUndefined();
        expect(view.get("[data-model-picker]").attributes("disabled")).toBeUndefined();
        const sendBtn = view.get(".acv-composer__primary");
        expect(sendBtn.attributes("disabled")).toBeDefined();
        expect(sendBtn.attributes("title")).toBe("当前模型不支持看图");
        await sendBtn.trigger("click");
        await view.get("textarea").trigger("keydown", {key: "Enter"});
        expect(actionsOf(view).filter((item) => (item as {type?: string}).type === "composer.submit")).toEqual([]);
        view.unmount();
    });
});
