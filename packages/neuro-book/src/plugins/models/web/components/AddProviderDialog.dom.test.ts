/**
 * AddProviderDialog（同名 .md）的关闭：自定义服务商表单里，页脚的“返回”退回目录、窗口不关；关闭按钮与 Esc 关窗；
 * 表单里填过东西（`dirty`）时关窗先问“放弃没保存的修改？”，目录一步与没动过的表单直接关。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {MODELS_TEXT_NAMESPACE} from "../../shared/text";
import {modelsCatalogs} from "../text";
import type {Template} from "@notnotype/nb-models/contract";

import AddProviderDialog from "./AddProviderDialog.vue";

/** 注入窗口同款的翻译端口（严格模式，缺键或缺参数直接抛错）。 */
const global = {provide: provideText(testTextPort("zh-CN", {[MODELS_TEXT_NAMESPACE]: modelsCatalogs}))};

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

const query = <T extends Element>(selector: string): T => {
    const found = document.body.querySelector<T>(selector);
    if (found === null) throw new Error(`没有 ${selector}`);
    return found;
};

const buttonNamed = (name: string): HTMLButtonElement => {
    const found = [...document.body.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.getAttribute("aria-label") === name || button.textContent?.trim() === name);
    if (found === undefined) throw new Error(`没有名为 ${name} 的按钮`);
    return found;
};

const TEMPLATES = [
    {id: "deepseek", name: "DeepSeek", group: "china", logo: "deepseek", blank: false, addable: true, reason: null, modelCount: 4, regions: [], routes: [], access: "key"},
    {id: "moonshot", name: "Moonshot", group: "china", logo: "moonshot", blank: false, addable: true, reason: null, modelCount: 17, regions: [{id: "global", baseUrl: "https://api.moonshot.ai/v1"}, {id: "cn", baseUrl: "https://api.moonshot.cn/v1"}], routes: [], access: "key"},
    {id: "ollama", name: "Ollama", group: "other", logo: "ollama", blank: false, addable: true, reason: null, modelCount: 3, regions: [], routes: [], access: "keyless"},
    {id: "openai-codex", name: "OpenAI Codex", group: "international", logo: "openai-codex", blank: false, addable: false, reason: "login", modelCount: 0, regions: [], routes: [], access: "login"},
    {id: "blank-openai", name: "blank-openai", group: "custom", logo: null, blank: true, addable: true, reason: null, modelCount: 0, regions: [], routes: [], access: "key"},
    {id: "blank-local", name: "blank-local", group: "custom", logo: null, blank: true, addable: true, reason: null, modelCount: 0, regions: [], routes: [], access: "keyless"},
] as unknown as readonly Template[];

/** 打开窗口。窗口经 Teleport 挂到 body 上，所以查 document.body。 */
async function openDialog(patch: {added?: string[]} = {}) {
    const wrapper = mount(AddProviderDialog, {global, props: {open: true, templates: TEMPLATES, ...patch}, attachTo: document.body});
    mounted.push(wrapper);
    await flushPromises();
    return wrapper;
}

async function openCustomForm() {
    const wrapper = await openDialog();
    query<HTMLButtonElement>("[data-add-provider='blank-openai']").click();
    await flushPromises();
    return wrapper;
}

describe("AddProviderDialog 的第一步", () => {
    it("按分组列出模板：打开时焦点在搜索框；登录类在同一张表里停用并写原因；已添加的不停用、可访问名称带“已添加”；普通模板点一下就发 add", async () => {
        const wrapper = await openDialog({added: ["deepseek"]});
        await waitUntil("焦点在搜索框", () => document.activeElement?.closest("[data-add-provider-search]") != null || document.activeElement?.matches("[data-add-provider-search]") === true, {timeoutMs: 5_000});
        expect([...document.body.querySelectorAll("[data-add-group]")].map((group) => group.getAttribute("data-add-group"))).toEqual(["international", "china", "other", "custom"]);
        const login = query<HTMLButtonElement>("[data-add-provider='openai-codex']");
        expect(login.disabled).toBe(true);
        expect(login.textContent).toContain("要登录");
        const added = query<HTMLButtonElement>("[data-add-provider='deepseek']");
        expect(added.disabled).toBe(false);
        expect(added.getAttribute("aria-label")).toBeNull();
        expect(added.textContent).toContain("已添加");
        expect(added.textContent).toContain("再添加一份");
        added.click();
        expect(wrapper.emitted("add")).toEqual([[{template: "deepseek"}]]);
    });

    it("搜索按名称与地区名匹配；搜索框里回车选第一个能点的，组字时的回车不算", async () => {
        const wrapper = await openDialog();
        const search = query<HTMLInputElement>("[data-add-provider-search] input, input[data-add-provider-search]");
        search.value = "大陆";
        search.dispatchEvent(new Event("input", {bubbles: true}));
        await flushPromises();
        expect([...document.body.querySelectorAll("[data-add-provider]")].map((row) => row.getAttribute("data-add-provider"))).toEqual(["moonshot"]);
        // 输入法组字时的回车是选字：不选模板。
        search.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true, isComposing: true}));
        await flushPromises();
        expect(document.querySelector("[data-region-group]")).toBeNull();
        search.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}));
        await flushPromises();
        // 有地区的模板进第二步：选地区。
        [...document.body.querySelectorAll<HTMLElement>("[data-region-group] [role='radio']")].find((radio) => radio.closest("label")?.textContent?.includes("中国大陆"))!.click();
        buttonNamed("添加").click();
        await flushPromises();
        expect(wrapper.emitted("add")).toEqual([[{template: "moonshot", region: "cn"}]]);
    });

    it("搜索也按提示语与分组名匹配：搜“LM Studio”“自定义”都命中本机服务，原有的名称命中不变", async () => {
        await openDialog();
        const search = query<HTMLInputElement>("[data-add-provider-search] input, input[data-add-provider-search]");
        const found = async (value: string): Promise<(string | null)[]> => {
            search.value = value;
            search.dispatchEvent(new Event("input", {bubbles: true}));
            await flushPromises();
            return [...document.body.querySelectorAll("[data-add-provider]")].map((row) => row.getAttribute("data-add-provider"));
        };
        expect(await found("lm studio")).toEqual(["blank-local"]);
        expect(await found("自定义")).toEqual(["blank-openai", "blank-local"]);
        expect(await found("deepseek")).toEqual(["deepseek"]);
    });

    it("本机服务：第一步行末有“不要密钥”；第二步名称预填模板名、地址预填 Ollama 的端口、地址下有三个端口的小字、没有密钥行，添加发出模板 id", async () => {
        const wrapper = await openDialog();
        expect(query("[data-add-provider='blank-local']").textContent).toContain("不要密钥");
        expect(query("[data-add-provider='blank-openai']").textContent).not.toContain("不要密钥");
        query<HTMLButtonElement>("[data-add-provider='blank-local']").click();
        await flushPromises();
        expect(query<HTMLInputElement>("[data-field='name'] input, input[data-field='name']").value).toBe("本机服务");
        expect(query<HTMLInputElement>("[data-field='baseUrl'] input, input[data-field='baseUrl']").value).toBe("http://localhost:11434/v1");
        expect(query("[data-add-ports]").textContent).toContain("Ollama 11434");
        expect(query("[data-add-ports]").textContent).toContain("LM Studio 1234");
        expect(query("[data-add-ports]").textContent).toContain("vLLM 8000");
        // 端口小字不并进输入框的名称：在 label 外，用 aria-describedby 挂回输入框。
        const url = query<HTMLInputElement>("[data-field='baseUrl'] input, input[data-field='baseUrl']");
        expect(url.closest("label")!.textContent).not.toContain("Ollama");
        expect(query("[data-add-ports]").closest("label")).toBeNull();
        expect(url.getAttribute("aria-describedby")).toBe(query("[data-add-ports]").id);
        expect([...document.body.querySelectorAll(".add-provider__form [data-field]")].map((field) => field.getAttribute("data-field"))).toEqual(["name", "baseUrl"]);
        // 预填算“没动过”：直接关窗不问；点“添加”就发。
        buttonNamed("添加").click();
        await flushPromises();
        expect(wrapper.emitted("add")).toEqual([[{template: "blank-local", name: "本机服务", baseUrl: "http://localhost:11434/v1", api: "openai-completions"}]]);
    });

    it("别的空白模板进第二步时名称与地址是空的，也没有端口小字", async () => {
        await openCustomForm();
        expect(query<HTMLInputElement>("[data-field='name'] input, input[data-field='name']").value).toBe("");
        expect(query<HTMLInputElement>("[data-field='baseUrl'] input, input[data-field='baseUrl']").value).toBe("");
        expect(document.body.querySelector("[data-add-ports]")).toBeNull();
    });

    it("空白模板进第二步：名称与地址必填、地址要合格才发 add；返回之后焦点回到被点的模板", async () => {
        const wrapper = await openCustomForm();
        buttonNamed("添加").click();
        await flushPromises();
        expect(wrapper.emitted("add")).toBeUndefined();
        query<HTMLInputElement>("[data-field='name'] input, input[data-field='name']").value = "本机";
        query<HTMLInputElement>("[data-field='name'] input, input[data-field='name']").dispatchEvent(new Event("input", {bubbles: true}));
        const url = query<HTMLInputElement>("[data-field='baseUrl'] input, input[data-field='baseUrl']");
        url.value = "http://127.0.0.1:11434/v1";
        url.dispatchEvent(new Event("input", {bubbles: true}));
        buttonNamed("添加").click();
        await flushPromises();
        expect(wrapper.emitted("add")).toEqual([[{template: "blank-openai", name: "本机", baseUrl: "http://127.0.0.1:11434/v1", api: "openai-completions"}]]);
        buttonNamed("返回").click();
        await flushPromises();
        expect(document.activeElement).toBe(query("[data-add-provider='blank-openai']"));
    });
});

describe("AddProviderDialog 的关闭", () => {
    it("页脚的“返回”退回目录，窗口不关", async () => {
        const wrapper = await openCustomForm();
        buttonNamed("返回").click();
        await flushPromises();
        expect(wrapper.emitted("update:open")).toBeUndefined();
        expect(document.body.querySelector("[data-add-provider='blank-openai']")).not.toBeNull();
    });

    it("关闭按钮与 Esc 关窗", async () => {
        const wrapper = await openCustomForm();
        buttonNamed("关闭").click();
        query("[data-dialog-surface]").dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        await flushPromises();
        expect(wrapper.emitted("update:open")).toEqual([[false], [false]]);
    });

    it("表单填过东西：关窗先问，“继续编辑”不关，“放弃”才关；填了又清空不算", async () => {
        const wrapper = await openCustomForm();
        const confirmOf = (): HTMLElement | null => document.body.querySelector<HTMLElement>("[role=alertdialog]");
        const name = query<HTMLInputElement>("[data-field='name'] input, input[data-field='name']");
        name.value = "本机";
        name.dispatchEvent(new Event("input", {bubbles: true}));
        await flushPromises();
        buttonNamed("关闭").click();
        await waitUntil("出现放弃确认", () => confirmOf() !== null);
        expect(confirmOf()!.textContent).toContain("放弃没保存的修改？");
        expect(wrapper.emitted("update:open")).toBeUndefined();

        [...confirmOf()!.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === "继续编辑")!.click();
        await waitUntil("确认收起", () => confirmOf() === null);
        expect(wrapper.emitted("update:open")).toBeUndefined();

        name.value = "";
        name.dispatchEvent(new Event("input", {bubbles: true}));
        await flushPromises();
        buttonNamed("关闭").click();
        await flushPromises();
        expect(confirmOf()).toBeNull();
        expect(wrapper.emitted("update:open")).toEqual([[false]]);
    });

    it("目录一步（还没选模板）直接关，不问", async () => {
        const wrapper = await openDialog();
        buttonNamed("关闭").click();
        await flushPromises();
        expect(document.body.querySelector("[role=alertdialog]")).toBeNull();
        expect(wrapper.emitted("update:open")).toEqual([[false]]);
    });
});
