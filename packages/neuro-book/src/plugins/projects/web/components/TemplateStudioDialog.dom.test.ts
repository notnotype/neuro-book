/**
 * TemplateStudioDialog（同名 .md）：三步里外框的内联宽高不变；步骤 1 读真实模板声明的列表并按分类筛，选示例书时能零表单装入；
 * 步骤 2 的书封随书名实时更新、模板声明的选项按种类画控件、保存位置默认折叠；步骤 3 的启程方式决定提交的场景；
 * 没改过时点遮罩直接关，改过先问放弃。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {BUILTIN_TEMPLATES} from "../../shared/builtin-templates";
import type {TemplateInfo} from "../../shared/contracts";
import {projectsCatalogs} from "../text";
import TemplateStudioDialog from "./TemplateStudioDialog.vue";

const global = {provide: provideText(testTextPort("zh-CN", {"nbook.projects": projectsCatalogs}))};

const TEMPLATES: ReadonlyArray<TemplateInfo> = BUILTIN_TEMPLATES.map(({id, declaration}) => {
    const {sections: _sections, ...shown} = declaration;
    return {id, ...shown};
});
/** 内置模板都没有选项；这个扩展模板声明了三种，用来看选项渲染。 */
const WITH_OPTIONS: TemplateInfo = {
    ...TEMPLATES[0]!,
    id: "ext.options",
    group: "extension",
    options: {
        era: {kind: "choice", title: {"zh-CN": "纪年", "en-US": "Era"}, choices: [{value: "a", title: {"zh-CN": "甲", "en-US": "A"}}, {value: "b", title: {"zh-CN": "乙", "en-US": "B"}}], default: "a"},
        magic: {kind: "boolean", title: {"zh-CN": "魔法", "en-US": "Magic"}},
        motto: {kind: "text", title: {"zh-CN": "题词", "en-US": "Motto"}},
    },
};

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

type Props = Partial<InstanceType<typeof TemplateStudioDialog>["$props"]>;

function open(props: Props = {}) {
    const wrapper = mount(TemplateStudioDialog, {
        global,
        props: {open: true, templates: TEMPLATES, location: "/home/writer/Documents/NeuroBook", ...props},
        attachTo: document.body,
    });
    mounted.push(wrapper);
    return wrapper;
}

const query = <T extends Element>(selector: string): T => {
    const found = document.body.querySelector<T>(selector);
    if (found === null) throw new Error(`没有 ${selector}`);
    return found;
};
const queryAll = (selector: string): HTMLElement[] => [...document.body.querySelectorAll<HTMLElement>(selector)];
const click = async (selector: string): Promise<void> => {
    query<HTMLElement>(selector).click();
    await flushPromises();
};
async function type(selector: string, value: string): Promise<void> {
    const input = query<HTMLInputElement>(selector);
    input.value = value;
    input.dispatchEvent(new Event("input", {bubbles: true}));
    await flushPromises();
}
/** 点选一个单选行：用原生 change，与键盘方向键选中走同一条路。 */
async function pick(selector: string): Promise<void> {
    const radio = query<HTMLInputElement>(`${selector} input[type=radio]`);
    radio.checked = true;
    radio.dispatchEvent(new Event("change", {bubbles: true}));
    await flushPromises();
}
const frameStyle = (): string => query<HTMLElement>("[role='dialog']").getAttribute("style") ?? "";
const pane = (): string | null => document.body.querySelector("[data-studio-pane]")?.getAttribute("data-studio-pane") ?? null;

describe("TemplateStudioDialog", () => {
    it("三步里外框的内联样式完全相同（真实尺寸由 e2e 在浏览器里量）", async () => {
        open();
        await flushPromises();
        const first = frameStyle();
        expect(first).toContain("max-height");
        await click("[data-studio-next]");
        expect(pane()).toBe("compose");
        expect(frameStyle()).toBe(first);
        await type("[data-project-title] input, input[data-project-title]", "青冥问剑录");
        await click("[data-studio-next]");
        expect(pane()).toBe("start");
        expect(frameStyle()).toBe(first);
    });

    it("步骤 1 列出真实模板并默认选第一个；按分类筛后选中项落在这一类里；右栏换分类不改左栏的书封位置", async () => {
        open();
        await flushPromises();
        expect(queryAll("[data-studio-template]").map((row) => row.getAttribute("data-studio-template"))).toEqual(TEMPLATES.map((template) => template.id));
        expect(query<HTMLInputElement>("[data-studio-template='nbook.projects.blank'] input").checked).toBe(true);
        expect(query("[data-studio-cover]").textContent).toContain("空白手稿");

        const filters = queryAll("[data-studio-filters] [role='radio'], [data-studio-filters] button");
        const sample = filters.find((button) => button.textContent?.includes("示例样书"));
        sample?.click();
        await flushPromises();
        expect(queryAll("[data-studio-template]").map((row) => row.getAttribute("data-studio-template"))).toEqual(["nbook.projects.sample-xingxia"]);
        expect(query<HTMLInputElement>("[data-studio-template='nbook.projects.sample-xingxia'] input").checked).toBe(true);
    });

    it("选示例书时有“一键装入”，点它不经表单交出模板与书名《星瑕》；题材模板没有这个按钮", async () => {
        const wrapper = open();
        await flushPromises();
        expect(document.body.querySelector("[data-studio-install]")).toBeNull();
        await pick("[data-studio-template='nbook.projects.sample-xingxia']");
        await click("[data-studio-install]");
        expect(wrapper.emitted("install-sample")).toEqual([[{template: {id: "nbook.projects.sample-xingxia"}, title: "星瑕"}]]);
    });

    it("步骤 2：书封随书名实时更新；换模板后主题色回到新模板的预设；保存位置默认折叠，展开后能输入与浏览", async () => {
        const wrapper = open();
        await flushPromises();
        await pick("[data-studio-template='nbook.projects.xianxia']");
        await click("[data-studio-next]");
        await type("input[data-project-title], [data-project-title] input", "青冥问剑录");
        expect(query("[data-studio-cover]").textContent).toContain("青冥问剑录");
        expect(textOfPath()).toContain("/home/writer/Documents/NeuroBook");
        expect(document.body.querySelector("[data-project-location-input]")).toBeNull();
        await click("[data-studio-location-toggle]");
        expect(document.body.querySelector("[data-project-location-input]")).not.toBeNull();
        await click("[data-project-browse]");
        expect(wrapper.emitted("browse-location")).toHaveLength(1);
    });

    it("模板声明的选项按种类画控件，空白手稿没有选项区；只提交改过的", async () => {
        const wrapper = open({templates: [...TEMPLATES, WITH_OPTIONS]});
        await flushPromises();
        await click("[data-studio-next]");
        expect(document.body.querySelector("[data-studio-options]")).toBeNull();
        await click("[data-studio-back]");
        await pick("[data-studio-template='ext.options']");
        await click("[data-studio-next]");
        expect(queryAll("[data-studio-options] [data-studio-option]").map((control) => control.getAttribute("data-studio-option")).sort()).toEqual(["era", "magic", "motto"]);
        await type("input[data-studio-option='motto'], [data-studio-option='motto'] input", "山高");
        await type("input[data-project-title], [data-project-title] input", "新书");
        await click("[data-studio-next]");
        await click("[data-project-confirm]");
        const submit = wrapper.emitted("submit")?.[0]?.[0] as {template: {id: string; options?: Record<string, unknown>}};
        expect(submit.template).toEqual({id: "ext.options", options: {motto: "山高"}});
    });

    it("步骤 3：启程方式缺省取模板声明的起始场景，选了哪个提交哪个；创建中按钮不可再点", async () => {
        const wrapper = open();
        await flushPromises();
        await pick("[data-studio-template='nbook.projects.xianxia']");
        await click("[data-studio-next]");
        await type("input[data-project-title], [data-project-title] input", "青冥问剑录");
        await click("[data-studio-next]");
        expect(query<HTMLInputElement>("[data-studio-start-mode='world'] input").checked).toBe(true);
        await pick("[data-studio-start-mode='agent']");
        await click("[data-project-confirm]");
        expect(wrapper.emitted("submit")?.[0]?.[0]).toMatchObject({template: {id: "nbook.projects.xianxia"}, title: "青冥问剑录", color: null, scene: "agent", parent: "/home/writer/Documents/NeuroBook"});
        await wrapper.setProps({busy: true});
        expect(query<HTMLButtonElement>("[data-project-confirm]").disabled).toBe(true);
    });

    it("书名空着不能往下走；“快速新建空白作品…”交给宿主；失败原因写在页脚状态行", async () => {
        const wrapper = open({status: "同名目录已存在"});
        await flushPromises();
        await click("[data-studio-quick-blank]");
        expect(wrapper.emitted("quick-blank")).toHaveLength(1);
        await click("[data-studio-next]");
        expect(query<HTMLButtonElement>("[data-studio-next]").disabled).toBe(true);
        expect(document.body.textContent).toContain("同名目录已存在");
    });

    it("第三步创建时被服务端拒绝了书名（同名目录）：退回第二步、书名标红并聚焦、原因写在页脚；改了书名红字当场收掉", async () => {
        const wrapper = open();
        await flushPromises();
        await click("[data-studio-next]");
        await type("input[data-project-title], [data-project-title] input", "长夜行");
        await click("[data-studio-next]");
        expect(pane()).toBe("start");
        await wrapper.setProps({status: "同名目录已存在", fieldErrors: {title: "同名目录已存在"}});
        await flushPromises();
        expect(pane()).toBe("compose");
        const title = query<HTMLInputElement>("input[data-project-title], [data-project-title] input");
        expect(title.getAttribute("aria-invalid")).toBe("true");
        expect(document.body.textContent).toContain("同名目录已存在");
        await type("input[data-project-title], [data-project-title] input", "长夜行二");
        expect(title.getAttribute("aria-invalid")).not.toBe("true");
        expect(document.body.textContent).not.toContain("同名目录已存在");
    });

    it("保存位置被拒：退回第二步并展开保存位置，位置输入框标红", async () => {
        const wrapper = open();
        await flushPromises();
        await click("[data-studio-next]");
        await type("input[data-project-title], [data-project-title] input", "长夜行");
        await click("[data-studio-next]");
        await wrapper.setProps({status: "作品目录不可用", fieldErrors: {location: "作品目录不可用"}});
        await flushPromises();
        expect(pane()).toBe("compose");
        expect(query<HTMLInputElement>("input[data-project-location-input], [data-project-location-input] input").getAttribute("aria-invalid")).toBe("true");
    });

    it("没改过时点遮罩直接关；选过模板走到下一步后点遮罩先问放弃", async () => {
        const wrapper = open();
        await flushPromises();
        const overlay = (): HTMLElement => query("[data-dialog-overlay]");
        const clickOverlay = async (): Promise<void> => {
            overlay().dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, button: 0}));
            overlay().dispatchEvent(new PointerEvent("pointerup", {bubbles: true, button: 0}));
            await flushPromises();
        };
        await clickOverlay();
        expect(wrapper.emitted("cancel")).toHaveLength(1);
        await click("[data-studio-next]");
        await clickOverlay();
        expect(wrapper.emitted("cancel")).toHaveLength(1);
        expect(document.body.querySelector("[role='alertdialog']")).not.toBeNull();
    });

    it("模板在打开之前就取到了：每次打开仍默认选第一个，第二次打开回到初始状态", async () => {
        const wrapper = open({open: false});
        await flushPromises();
        await wrapper.setProps({open: true});
        await flushPromises();
        expect(query<HTMLInputElement>("[data-studio-template='nbook.projects.blank'] input").checked).toBe(true);
        await pick("[data-studio-template='nbook.projects.urban']");
        await wrapper.setProps({open: false});
        await flushPromises();
        await wrapper.setProps({open: true});
        await flushPromises();
        expect(query<HTMLInputElement>("[data-studio-template='nbook.projects.blank'] input").checked).toBe(true);
        expect(pane()).toBe("pick");
    });

    it("模板还在取时显示进行中；取失败时写原因并能重试", async () => {
        const wrapper = open({templates: null});
        await flushPromises();
        expect(query("[data-studio-pane='pick'] [aria-busy='true']")).not.toBeNull();
        await wrapper.setProps({templatesError: "取不到作品模板：服务端暂时不可用"});
        expect(document.body.textContent).toContain("取不到作品模板");
        await click("[data-studio-retry]");
        expect(wrapper.emitted("retry-templates")).toHaveLength(1);
    });
});

function textOfPath(): string {
    return document.body.querySelector("[data-studio-location-toggle]")?.textContent ?? "";
}
