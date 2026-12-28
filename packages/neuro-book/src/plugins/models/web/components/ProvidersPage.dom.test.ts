/**
 * “服务商”这一段（docs/specs/models/settings-pages.md 输出 1 到 12、19 到 22）：
 * 安静内侧栏选中/键盘导航/删除、接一家、头部直接改名/换图标与 `⋯` 菜单、连接区健康收成 1 行/故障自动展开、
 * Esc 只取消密钥不冒泡、常驻清除密钥、80 模型粗品牌默认展开、600 模型默认收起与筛选弹层、协议检测与测全部确认、
 * 补上下文窗口后焦点落到 Switch、全部模型按服务商收起。数据经 Lab 场景同一份假远端（`fake-remote.ts`）。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import type {ModelsSnapshot} from "@notnotype/nb-models/contract";
import {systemClock} from "@notnotype/nb-runtime/lifecycle";
import {Select} from "@notnotype/nb-ui/components";

import {createFakeModelsRemote} from "nbook/plugins/models/web/lab/fake-remote";
import {generatedRows, SAMPLE_ROWS, SAMPLE_SNAPSHOT, sampleRow} from "nbook/plugins/models/web/lab/sample";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {MODELS_TEXT_NAMESPACE} from "../../shared/text";
import {createConnectPanel} from "../connect/panel-state";
import {checkKey, createModelsStore} from "../models-store";
import type {ModelsRemote} from "../models-store";
import {modelsCatalogs} from "../text";
import ProvidersPage from "./ProvidersPage.vue";

const global = {provide: provideText(testTextPort("zh-CN", {[MODELS_TEXT_NAMESPACE]: modelsCatalogs}))};
const mounted: Array<{unmount(): void}> = [];
const stores: Array<{dispose(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    for (const store of stores.splice(0)) store.dispose();
    document.body.innerHTML = "";
});

function mountPage(remote: ModelsRemote) {
    const store = createModelsStore(remote);
    const connect = createConnectPanel({remote, clock: systemClock});
    stores.push(store, connect);
    const wrapper = mount(ProvidersPage, {global, props: {store, connect, writable: true, reportWriteFailure: () => undefined}, attachTo: document.body});
    mounted.push(wrapper);
    return {wrapper, store};
}
async function render(options: Parameters<typeof createFakeModelsRemote>[1] = {}, wrap: (remote: ModelsRemote) => ModelsRemote = (remote) => remote, snapshot: ModelsSnapshot = SAMPLE_SNAPSHOT) {
    const page = mountPage(wrap(createFakeModelsRemote(snapshot, options).remote));
    await waitUntil("服务商详情", () => document.querySelector("[data-provider-detail]") !== null, {timeoutMs: 10_000});
    return page;
}
const query = <T extends Element>(selector: string): T => {
    const found = document.body.querySelector<T>(selector);
    if (found === null) throw new Error(`没有 ${selector}`);
    return found;
};
const type = async (input: HTMLInputElement, value: string): Promise<void> => {
    input.value = value;
    input.dispatchEvent(new Event("input", {bubbles: true}));
    await flushPromises();
};
const selected = (): string | null => document.querySelector("[data-provider-item]:has([data-provider-toggle][aria-expanded='true'])")?.getAttribute("data-provider-item") ?? null;
const items = (): (string | null)[] => [...document.querySelectorAll("[data-provider-item]")].map((item) => item.getAttribute("data-provider-item"));

async function selectProvider(id: string): Promise<void> {
    query<HTMLButtonElement>(`[data-provider-item='${id}'] [data-provider-toggle]`).click();
    await waitUntil(`详情切到 ${id}`, () => document.querySelector("[data-provider-detail]")?.getAttribute("data-provider-detail") === id, {timeoutMs: 10_000});
}

/** 若当前连接区处于健康收起态，点摘要条展开。 */
async function expandConnection(): Promise<void> {
    const summary = document.querySelector<HTMLButtonElement>("[data-conn-summary]");
    if (summary !== null) {
        summary.click();
        await waitUntil("连接区展开", () => document.querySelector("[data-conn-expanded]") !== null);
    }
}

/** 展开连接区里的“认证、代理与请求头”。 */
async function openAdvanced(): Promise<void> {
    await expandConnection();
    const trigger = query<HTMLButtonElement>("[data-provider-advanced]");
    if (trigger.getAttribute("aria-expanded") !== "true") {
        trigger.click();
        await waitUntil("高级展开", () => document.querySelector("[data-source-status]") !== null);
    }
}

/** 打开头部 `⋯` 菜单并点击指定文案的菜单项。 */
async function pickHeaderMenu(label: string): Promise<void> {
    query<HTMLButtonElement>("[data-provider-more]").dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowDown", bubbles: true}));
    await waitUntil("头部菜单展开", () => document.body.querySelector("[role='menuitem']") !== null);
    const item = [...document.body.querySelectorAll<HTMLElement>("[role='menuitem']")].find((el) => el.textContent?.includes(label));
    if (item === undefined) throw new Error(`头部菜单没有 ${label}`);
    item.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, pointerType: "mouse", button: 0}));
    item.dispatchEvent(new PointerEvent("pointerup", {bubbles: true, pointerType: "mouse", button: 0}));
    item.click();
    await flushPromises();
}

const focusedToggle = (): string | null => (document.activeElement?.matches("[data-provider-toggle]") === true ? document.activeElement.closest("[data-provider-item]")!.getAttribute("data-provider-item") : null);

async function connectWithKey(target: string): Promise<void> {
    await waitUntil("别的接法", () => document.querySelector("[data-connect-others]") !== null, {timeoutMs: 10_000});
    query<HTMLButtonElement>("[data-connect-others]").click();
    await waitUntil("名单", () => document.querySelector(`[data-connect-provider='${target}']`) !== null, {timeoutMs: 10_000});
    query<HTMLButtonElement>(`[data-connect-provider='${target}']`).click();
    await waitUntil("填密钥页", () => document.querySelector("[data-connect-key]") !== null, {timeoutMs: 10_000});
    await type(query<HTMLInputElement>("[data-connect-key]"), "sk-test-0123456789");
    query<HTMLButtonElement>("[data-connect-submit]").click();
}
const NOTHING: ModelsSnapshot = {...SAMPLE_SNAPSHOT, providers: [], roles: SAMPLE_SNAPSHOT.roles.map((role) => ({...role, model: null, status: "unbound" as const}))};

describe("服务商侧栏与键盘导航", () => {
    it("先选中第一家；点别家切换，支持方向键漫游与 Delete 触发删除确认", async () => {
        await render();
        expect(selected()).toBe("deepseek");
        await selectProvider("volcengine");
        expect(selected()).toBe("volcengine");
        const toggle = query<HTMLButtonElement>("[data-provider-item='volcengine'] [data-provider-toggle]");
        toggle.focus();
        toggle.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowUp", bubbles: true, cancelable: true}));
        await waitUntil("上键切到上一家", () => selected() === "anthropic");
        const active = query<HTMLButtonElement>("[data-provider-item='anthropic'] [data-provider-toggle]");
        active.dispatchEvent(new KeyboardEvent("keydown", {key: "Delete", bubbles: true, cancelable: true}));
        await waitUntil("Delete 弹出确认框", () => document.querySelector("[role=alertdialog]") !== null);
    });
});

describe("连接区折叠、Esc 取消与常驻清除密钥", () => {
    it("健康服务商连接区默认收成 1 行摘要；点开后密钥框常驻清除，按 Esc 只取消本次输入且不向上冒泡", async () => {
        const {store} = await render();
        // DeepSeek 有已存密钥且无故障：默认收成 1 行摘要。
        expect(document.querySelector("[data-conn-summary]")).not.toBeNull();
        expect(document.querySelector("[data-conn-expanded]")).toBeNull();

        await expandConnection();
        expect(document.querySelector("[data-key-clear]")).not.toBeNull();
        const keyInput = query<HTMLInputElement>("[data-key-input] input, input[data-key-input]");
        let escapedToWindow = false;
        const onWindowEsc = (event: KeyboardEvent) => {
            if (event.key === "Escape") escapedToWindow = true;
        };
        document.body.addEventListener("keydown", onWindowEsc);
        try {
            await type(keyInput, "sk-draft-not-saved");
            expect(document.querySelector("[data-key-save]")).not.toBeNull();
            expect(document.querySelector("[data-key-cancel]")).not.toBeNull();
            keyInput.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
            await flushPromises();
            expect(keyInput.value).toBe("");
            expect(escapedToWindow).toBe(false);
        } finally {
            document.body.removeEventListener("keydown", onWindowEsc);
        }

        // 缺密钥的服务商（openai）连接区自动展开，且故障条旁直给“换一把”。
        await selectProvider("openai");
        expect(document.querySelector("[data-conn-expanded]")).not.toBeNull();
        expect(document.querySelector("[data-conn-alert]")).not.toBeNull();
        expect(document.querySelector("[data-conn-fix-key]")).not.toBeNull();
        expect(store.snapshot.value?.providers.find((p) => p.id === "openai")?.key.kind).toBe("none");
    });
});

describe("接一家", () => {
    it("主力已经有模型：接通就收起，主力不变，选中新接上的这家、焦点在侧栏对应项", async () => {
        const {store} = await render();
        const main = store.snapshot.value?.roles.find((role) => role.id === "main")?.model;
        expect(main).not.toBeNull();
        query<HTMLButtonElement>("[data-provider-add]").click();
        await connectWithKey("zai");
        await waitUntil("展开新接上的", () => focusedToggle() === "z.ai", {timeoutMs: 10_000});
        expect(selected()).toBe("z.ai");
        expect(document.querySelector("[data-connect-page]")).toBeNull();
        expect(store.snapshot.value?.providers.find((provider) => provider.id === "z.ai")).toMatchObject({template: "zai", name: "Z.AI", key: {kind: "stored"}});
        expect(store.snapshot.value?.roles.find((role) => role.id === "main")?.model).toBe(main);
    });

    it("先不接：收起，焦点回到“接一家”", async () => {
        await render();
        query<HTMLButtonElement>("[data-provider-add]").click();
        await waitUntil("先不接", () => document.querySelector("[data-connect-leave]") !== null, {timeoutMs: 10_000});
        query<HTMLButtonElement>("[data-connect-leave]").click();
        await waitUntil("焦点回去", () => document.activeElement?.matches("[data-provider-add]") === true);
        expect(document.querySelector("[data-connect-page]")).toBeNull();
    });

    it("一家都没有：直接开着、没有“先不接”；接到选模型那一页时这家已经在侧栏，面板不收，点“开始用”绑上主力才收起", async () => {
        const {store} = mountPage(createFakeModelsRemote(NOTHING).remote);
        await connectWithKey("zai");
        await waitUntil("停在选模型", () => document.querySelector("[data-connect-page='pick-model']") !== null, {timeoutMs: 10_000});
        await flushPromises();
        expect(items()).toEqual(["z.ai"]);
        expect(document.querySelector("[data-connect-page='pick-model']")).not.toBeNull();
        query<HTMLButtonElement>("[data-connect-use]").click();
        await waitUntil("选中新接上的", () => focusedToggle() === "z.ai", {timeoutMs: 10_000});
        expect(document.querySelector("[data-connect-page]")).toBeNull();
        expect(store.snapshot.value?.roles.find((role) => role.id === "main")?.model).toMatch(/^z\.ai\//u);
    });

    it("一家都没有时不给离开的出口", async () => {
        mountPage(createFakeModelsRemote(NOTHING).remote);
        await waitUntil("选一家", () => document.querySelector("[data-connect-page='pick']") !== null, {timeoutMs: 10_000});
        await flushPromises();
        expect(document.querySelector("[data-connect-leave]")).toBeNull();
        expect(document.querySelector("[data-provider-add]")).toBeNull();
    });
});

describe("去掉一家", () => {
    const confirmDialog = (): HTMLElement | null => document.querySelector<HTMLElement>("[role=alertdialog]");
    async function askRemove(): Promise<void> {
        await pickHeaderMenu("删除这家服务商");
        await waitUntil("确认框", () => confirmDialog() !== null);
    }
    const answer = (label: string): void => [...confirmDialog()!.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === label)!.click();

    it("取消：焦点回到头部更多按钮；确认：这家没了，焦点到下一家那一行", async () => {
        const {store} = await render();
        const [first, second] = items();
        await askRemove();
        answer("取消");
        await waitUntil("焦点回到更多按钮", () => document.activeElement?.matches("[data-provider-more]") === true);
        expect(items()[0]).toBe(first);
        await askRemove();
        expect(confirmDialog()!.textContent).toContain("存着的密钥一起删掉");
        answer("去掉");
        await waitUntil("焦点到下一家", () => focusedToggle() === second, {timeoutMs: 10_000});
        expect(store.snapshot.value?.providers.some((provider) => provider.id === first)).toBe(false);
    });

    it("去掉最后一家：换成“先接上一家模型”，焦点在第一个选项", async () => {
        await render({}, undefined, {...SAMPLE_SNAPSHOT, providers: [SAMPLE_SNAPSHOT.providers[0]!]});
        await askRemove();
        answer("去掉");
        await waitUntil("焦点在第一个选项", () => document.activeElement?.closest("[data-connect-provider]") != null, {timeoutMs: 10_000});
        expect(items()).toEqual([]);
        expect(query("[data-connect-page]").textContent).toContain("先接上一家模型");
    });
});

describe("头部改名、图标与复制", () => {
    it("改名：头部直接改，回车提交；重名在输入框下写原因；空名回退；组字回车不提交、Esc 取消不关窗并还焦点给铅笔", async () => {
        const {store} = await render();
        query<HTMLButtonElement>("[data-provider-rename]").click();
        await flushPromises();
        const input = (): HTMLInputElement => query<HTMLInputElement>("[data-provider-name-input] input, input[data-provider-name-input]");
        await type(input(), "火山方舟");
        input().dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}));
        await flushPromises();
        expect(document.querySelector("[data-name-problem]")?.textContent).toContain("已有同名服务商");
        expect(store.snapshot.value?.providers[0]?.name).toBe("DeepSeek");
        await type(input(), "深度求索");
        input().dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}));
        await waitUntil("改名写进去", () => store.snapshot.value?.providers[0]?.name === "深度求索", {timeoutMs: 10_000});
        expect(query("[data-provider-name]").textContent).toBe("深度求索");
        query<HTMLButtonElement>("[data-provider-rename]").click();
        await flushPromises();
        await type(input(), "   ");
        input().dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}));
        await flushPromises();
        expect(query("[data-provider-name]").textContent).toBe("深度求索");

        query<HTMLElement>("[data-provider-name]").click();
        await flushPromises();
        await type(input(), "组字中");
        input().dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true, isComposing: true}));
        await flushPromises();
        expect(document.querySelector("[data-provider-name-input]")).not.toBeNull();
        input().dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        await waitUntil("焦点回到铅笔", () => document.activeElement?.matches("[data-provider-rename]") === true, {timeoutMs: 5_000});
        expect(document.querySelector("[data-provider-name-input]")).toBeNull();
        expect(query("[data-provider-name]").textContent).toBe("深度求索");
        expect(store.snapshot.value?.providers[0]?.name).toBe("深度求索");
    });

    it("复制一份（头部更多菜单）：选中副本、焦点在侧栏对应项；头部直接换内置图标与恢复模板图标", async () => {
        const {store} = await render();
        await pickHeaderMenu("复制一份");
        await waitUntil("焦点在副本那一行", () => focusedToggle() === "deepseek-copy", {timeoutMs: 10_000});
        expect(selected()).toBe("deepseek-copy");
        expect(store.snapshot.value?.providers.find((provider) => provider.id === "deepseek-copy")?.name).toBe("DeepSeek 2");
        query<HTMLButtonElement>("[data-provider-icon-button]").click();
        await waitUntil("图标面板", () => document.querySelector("[data-icon-choice]") !== null, {timeoutMs: 10_000});
        query<HTMLButtonElement>("[data-icon-choice='openai']").click();
        await waitUntil("图标写进去", () => store.snapshot.value?.providers.find((provider) => provider.id === "deepseek-copy")?.icon?.kind === "builtin", {timeoutMs: 10_000});
        await waitUntil("恢复按钮可点", () => document.querySelector<HTMLButtonElement>("[data-icon-restore]")?.disabled === false, {timeoutMs: 10_000});
        query<HTMLButtonElement>("[data-icon-restore]").click();
        await waitUntil("恢复模板的图标", () => store.snapshot.value?.providers.find((provider) => provider.id === "deepseek-copy")?.icon === null, {timeoutMs: 10_000});
    });
});

describe("粗品牌分组、筛选弹层与几百个模型", () => {
    it("80 个模型按 6 大粗品牌默认展开，支持筛选弹层与可移除已选芯片条", async () => {
        const relayRows = [
            ...Array.from({length: 10}, (_, i) => sampleRow(`claude-sonnet-${i}`, {name: `Claude Sonnet ${i}`, vision: true, reasoning: true})),
            ...Array.from({length: 10}, (_, i) => sampleRow(`gpt-5-${i}`, {name: `GPT-5 ${i}`, vision: true, reasoning: false})),
            ...Array.from({length: 10}, (_, i) => sampleRow(`deepseek-v4-${i}`, {name: `DeepSeek V4 ${i}`, vision: false, reasoning: true})),
        ];
        await render({rows: {...SAMPLE_ROWS, deepseek: relayRows}});
        await waitUntil("粗品牌分组渲染", () => document.querySelectorAll("[data-model-brand-group]").length === 3, {timeoutMs: 10_000});
        // ≤ 200 默认全部展开。
        expect(document.querySelectorAll("[data-model-row]").length).toBe(30);

        // 打开筛选弹层，按能看图过滤，显示可移除芯片条。
        query<HTMLButtonElement>("[data-models-filter]").click();
        await waitUntil("筛选弹层打开", () => document.querySelector("[data-models-filter-panel]") !== null);
        query<HTMLButtonElement>("[data-filter-flag='vision']").click();
        await flushPromises();
        expect(document.querySelectorAll("[data-model-row]").length).toBe(20);
        expect(query("[data-models-active-filters]").textContent).toContain("能看图");
        query<HTMLButtonElement>("[data-remove-filter='vision']").click();
        await flushPromises();
        expect(document.querySelector("[data-models-active-filters]")).toBeNull();
        expect(document.querySelectorAll("[data-model-row]").length).toBe(30);
    });

    it("600 个模型默认收起且不渲染；搜索平铺最多画 200 行；筛选弹层里的自动加入开关写 followSource", async () => {
        const {store} = await render();
        await store.call("addProvider", {template: "openrouter"});
        await waitUntil("OpenRouter 出现", () => items().includes("openrouter"), {timeoutMs: 10_000});
        await selectProvider("openrouter");
        await waitUntil("行读完", () => store.rowsOf("openrouter").rows.length === 600, {timeoutMs: 10_000});
        await flushPromises();
        expect(document.querySelectorAll("[data-model-row]").length).toBe(0);
        expect(document.querySelectorAll("[data-model-brand-group]").length).toBeGreaterThanOrEqual(1);
        query<HTMLButtonElement>(".provider-detail__series-title").click();
        await flushPromises();
        expect(document.querySelectorAll("[data-model-row]").length).toBeGreaterThan(0);
        await type(query<HTMLInputElement>("[data-models-search] input, input[data-models-search]"), "model");
        expect(document.querySelectorAll("[data-model-row]").length).toBe(200);
        expect(query("[data-models-more]").textContent).toContain("还有 400 条");

        query<HTMLButtonElement>("[data-models-filter]").click();
        await waitUntil("筛选弹层打开", () => document.querySelector("[data-follow-source]") !== null);
        query<HTMLElement>("[data-follow-source]").click();
        await waitUntil("followSource 关了", () => store.snapshot.value?.providers.find((provider) => provider.id === "openrouter")?.followSource === false, {timeoutMs: 10_000});
    });

    it("全部模型：每家一节默认收起、不渲染行；展开才读这家的行", async () => {
        const {wrapper, store} = await render();
        query<HTMLButtonElement>("[data-provider-all]").click();
        await waitUntil("全部模型", () => document.querySelector("[data-all-models-provider]") !== null, {timeoutMs: 10_000});
        expect(document.querySelectorAll("[data-all-models-row]").length).toBe(0);
        query<HTMLButtonElement>("[data-all-models-provider='moonshot'] button").click();
        await waitUntil("moonshot 的行出现", () => document.querySelector("[data-all-models-row='moonshot/kimi-k2']") !== null, {timeoutMs: 10_000});
        expect(document.querySelector("[data-all-models-row='openai/gpt-5-mini']")).toBeNull();
        expect(store.rowsOf("moonshot").rows.length).toBe(1);
        wrapper.unmount();
    });
});

describe("模型来源（service.md“模型来源”）", () => {
    it("重新拉取：写正在拉取（按钮不停用），列表到了写更新时间；管理模型里类型不明的单独一组，加入没有窗口的先停用", async () => {
        const {store} = await render();
        await selectProvider("volcengine");
        await openAdvanced();
        expect(query("[data-source-status]").textContent).toContain("还没有拉到服务商的模型列表");
        query<HTMLButtonElement>("[data-source-refresh]").click();
        await flushPromises();
        expect(query("[data-source-status]").textContent).toContain("正在拉取");
        expect(query<HTMLButtonElement>("[data-source-refresh]").disabled).toBe(false);
        await waitUntil("列表到了", () => query("[data-source-status]").textContent?.includes("更新于") === true, {timeoutMs: 10_000});
        expect(query<HTMLButtonElement>("[data-source-refresh]").disabled).toBe(false);

        query<HTMLButtonElement>("[data-models-manage]").click();
        await waitUntil("管理模型列出候选", () => document.querySelector("[data-manage-item='house-router']") !== null, {timeoutMs: 10_000});
        const unknown = query("[data-manage-group='unknown']");
        expect(unknown.textContent).toContain("类型不明");
        expect(unknown.querySelector("[data-manage-item='house-router']")).not.toBeNull();
        expect(unknown.querySelector("[data-manage-item='doubao-seed-2-0-mini']")).toBeNull();
        query<HTMLButtonElement>("[data-manage-item='house-router'] [data-manage-toggle]").click();
        await flushPromises();
        [...document.querySelectorAll<HTMLButtonElement>("[data-manage-models-dialog] button")].find((button) => button.textContent?.trim() === "完成")!.click();
        await waitUntil("加入了", () => store.rowsOf("volcengine").rows.some((row) => row.id === "house-router"), {timeoutMs: 10_000});
        expect(store.rowsOf("volcengine").rows.find((row) => row.id === "house-router")?.enabled).toBe(false);
    });

    it("没有密钥时“重新拉取”停用", async () => {
        await render();
        await selectProvider("openai");
        await openAdvanced();
        expect(query<HTMLButtonElement>("[data-source-refresh]").disabled).toBe(true);
        expect(query("[data-source-needs-key]").textContent).toContain("先填密钥");
        expect(query("[data-source-status]").textContent).toContain("用内置的模型目录");
    });
});

describe("协议检测（输出 21）", () => {
    it("地址框里改了地址直接点检测：先写地址再检测、焦点留在按钮上；四行结果，当前的“正在用”，点“用这个”后跟着换；之后换了密钥整块置灰、不能再采纳；换服务商时结果不留", async () => {
        const held = Promise.withResolvers<undefined>();
        const {store} = await render({slowWrites: true}, (remote) => ({...remote, detectApi: async (...input) => {
            const result = await remote.detectApi(...input);
            await held.promise;
            return result;
        }}));
        const relay = "https://relay.example.com/v1";
        await expandConnection();
        const url = query<HTMLInputElement>("[data-url-input] input, input[data-url-input]");
        await type(url, relay);
        url.dispatchEvent(new FocusEvent("focusout", {bubbles: true}));
        const start = query<HTMLButtonElement>("[data-api-detect-start]");
        start.focus();
        start.click();
        await flushPromises();
        expect(document.activeElement).toBe(start);
        expect(start.hasAttribute("data-api-detect-cancel")).toBe(true);
        expect(start.textContent).toContain("不测了");
        held.resolve(undefined);
        await waitUntil("结果出来", () => document.querySelectorAll("[data-api-detect-row]").length === 4, {timeoutMs: 10_000});
        expect(query("[data-api-detect-announce]").textContent).toBe("测完了：2 种格式能用");
        expect(store.snapshot.value?.providers[0]?.baseUrl).toBe(relay);
        expect(query("[data-api-detect-row='openai-completions']").textContent).toContain(`${relay}/chat/completions`);
        expect(query("[data-api-detect-row='openai-completions'] [data-api-detect-using]")).not.toBeNull();
        expect(query("[data-api-detect-row='anthropic-messages']").textContent).toContain("HTTP 404");
        expect(document.querySelector("[data-api-detect-row='anthropic-messages'] [data-api-detect-adopt]")).toBeNull();
        expect(document.querySelector("[data-api-detect-row='anthropic-messages'] [data-api-detect-copy]")).not.toBeNull();

        query<HTMLButtonElement>("[data-api-detect-row='openai-responses'] [data-api-detect-adopt]").click();
        await waitUntil("协议改了", () => store.snapshot.value?.providers[0]?.api === "openai-responses", {timeoutMs: 10_000});
        await flushPromises();
        expect(query("[data-api-detect-row='openai-responses'] [data-api-detect-using]")).not.toBeNull();
        expect(document.querySelector("[data-api-detect-stale]")).toBeNull();

        await store.call("clearKey", {provider: "deepseek"});
        await waitUntil("整块置灰", () => document.querySelector("[data-api-detect-stale]") !== null, {timeoutMs: 10_000});
        expect(query<HTMLButtonElement>("[data-api-detect-row='openai-completions'] [data-api-detect-adopt]").disabled).toBe(true);
        expect(query<HTMLButtonElement>("[data-api-detect-start]").disabled).toBe(true);
        expect(query("[data-api-detect-needs-key]").textContent).toContain("先填密钥");

        await selectProvider("volcengine");
        await selectProvider("deepseek");
        expect(document.querySelector("[data-api-detect]")).toBeNull();
    });

    it("密钥框里换了密钥直接点检测：等密钥写完再检测，结果对得上新密钥（不置灰）", async () => {
        const {store} = await render({slowWrites: true});
        const before = store.snapshot.value?.providers[0]?.connection;
        await expandConnection();
        const key = query<HTMLInputElement>("[data-key-input] input, input[data-key-input]");
        await type(key, "sk-new-key-0123456789");
        key.dispatchEvent(new FocusEvent("focusout", {bubbles: true}));
        query<HTMLButtonElement>("[data-api-detect-start]").click();
        await waitUntil("结果出来", () => document.querySelectorAll("[data-api-detect-row]").length === 4, {timeoutMs: 10_000});
        await waitUntil("密钥写完", () => store.snapshot.value?.providers[0]?.connection !== before, {timeoutMs: 10_000});
        await flushPromises();
        expect(document.querySelector("[data-api-detect-stale]")).toBeNull();
        expect(query("[data-api-detect-row='openai-completions'] [data-api-detect-using]")).not.toBeNull();
    });

    it("地址框里的草稿不合格：不检测，焦点回到地址框", async () => {
        await render();
        await expandConnection();
        const input = query<HTMLInputElement>("[data-url-input] input, input[data-url-input]");
        await type(input, "not a url");
        query<HTMLButtonElement>("[data-api-detect-start]").click();
        await flushPromises();
        expect(document.querySelector("[data-url-problem]")).not.toBeNull();
        expect(document.querySelector("[data-api-detect]")).toBeNull();
        expect(document.activeElement).toBe(input);
    });
});

describe("检测全部", () => {
    it("超过 20 个先在按钮旁确认个数，确认后检测的正是这一份、进度写已检几个；收起则什么都不发、不挡页面", async () => {
        const many = generatedRows(25);
        const {store} = await render({rows: {...SAMPLE_ROWS, deepseek: many}, slowWrites: true});
        await waitUntil("模型行读到", () => store.rowsOf("deepseek").rows.length === 25, {timeoutMs: 10_000});

        query<HTMLButtonElement>("[data-models-check-all]").click();
        await waitUntil("确认浮层", () => document.querySelector("[data-check-all-confirm]") !== null, {timeoutMs: 10_000});
        expect(query("[data-check-all-confirm]").textContent).toContain("测一下 DeepSeek 的 25 个模型？");
        expect(query("[data-check-all-confirm]").textContent).toContain("同时测 4 个");
        expect(document.querySelector("[role='alertdialog']")).toBeNull();
        query<HTMLButtonElement>("[data-models-check-all]").click();
        await waitUntil("浮层收起", () => document.querySelector("[data-check-all-confirm]") === null, {timeoutMs: 10_000});
        expect(many.some((row) => store.checks.has(checkKey("deepseek", row.id)))).toBe(false);

        query<HTMLButtonElement>("[data-models-check-all]").click();
        await waitUntil("确认浮层", () => document.querySelector("[data-check-all-confirm]") !== null, {timeoutMs: 10_000});
        query<HTMLButtonElement>("[data-check-all-start]").click();
        await waitUntil("进度写已检几个", () => /^测了 [1-9]\d* \/ 25$/u.test(document.querySelector("[data-models-check-progress]")?.textContent?.trim() ?? ""), {timeoutMs: 10_000});
        expect(document.querySelector("[data-check-all-confirm]")).toBeNull();
        expect(query("[data-models-check-announce]").textContent).toBe("正在测 25 个模型");
        await waitUntil("全部检完", () => many.every((row) => store.checks.get(checkKey("deepseek", row.id))?.status === "done"), {timeoutMs: 10_000});
        expect(store.checkRuns.has("deepseek")).toBe(false);
        await flushPromises();
        expect(document.querySelector("[data-models-check-progress]")).toBeNull();
        expect(query("[data-models-check-announce]").textContent).toBe("全部测完了");
    });

    it("20 个以内不确认，直接检测", async () => {
        const {store} = await render();
        query<HTMLButtonElement>("[data-models-check-all]").click();
        await waitUntil("两个都检完", () => store.checks.get(checkKey("deepseek", "deepseek-flash"))?.status === "done" && store.checks.get(checkKey("deepseek", "deepseek-pro"))?.status === "done", {timeoutMs: 10_000});
        expect(document.querySelector("[data-check-all-confirm]")).toBeNull();
    });
});

describe("服务商的代理（高级）", () => {
    const proxyOf = (store: Awaited<ReturnType<typeof render>>["store"]) => store.snapshot.value?.providers.find((item) => item.id === selected())?.proxy;
    async function openProxySelect(wrapper: Awaited<ReturnType<typeof render>>["wrapper"]) {
        await openAdvanced();
        await flushPromises();
        const select = wrapper.findAllComponents(Select).find((item) => (item.vm.$attrs as Record<string, unknown>)["data-proxy-select"] !== undefined);
        if (select === undefined) throw new Error("没有代理下拉");
        return select;
    }

    it("选直连写进去；选自定义先停在自定义、地址框出现并拿到焦点，不合规的原位写原因不写，合规的回车写进去；选跟随应用清掉", async () => {
        const {wrapper, store} = await render();
        const select = await openProxySelect(wrapper);
        select.vm.$emit("update:modelValue", "direct");
        await waitUntil("写进直连", () => proxyOf(store)?.mode === "direct");
        select.vm.$emit("update:modelValue", "custom");
        await waitUntil("地址框出现", () => document.querySelector("[data-proxy-input]") !== null);
        const input = query<HTMLInputElement>("[data-proxy-input] input, input[data-proxy-input]");
        await waitUntil("焦点进地址框", () => document.activeElement === input);
        expect(proxyOf(store)?.mode).toBe("direct");
        await type(input, "socks5://127.0.0.1:1080");
        input.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true}));
        await flushPromises();
        expect(query("[data-proxy-problem]").getAttribute("role")).toBe("alert");
        expect(proxyOf(store)?.mode).toBe("direct");
        await type(input, "http://127.0.0.1:7890");
        input.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true}));
        await waitUntil("写进自定义", () => proxyOf(store)?.mode === "custom");
        expect(proxyOf(store)).toEqual({mode: "custom", url: "http://127.0.0.1:7890"});

        input.dispatchEvent(new FocusEvent("focusout", {bubbles: true}));
        input.dispatchEvent(new FocusEvent("focusin", {bubbles: true}));
        await type(input, "");
        input.dispatchEvent(new FocusEvent("focusout", {bubbles: true}));
        await flushPromises();
        expect(input.value).toBe("http://127.0.0.1:7890");
        expect(proxyOf(store)).toEqual({mode: "custom", url: "http://127.0.0.1:7890"});

        select.vm.$emit("update:modelValue", "app");
        await waitUntil("跟随应用", () => proxyOf(store) === null);
    });

    it("写失败：框里不留没保存的地址，也不停在没写进去的“自定义”", async () => {
        const fake = createFakeModelsRemote(SAMPLE_SNAPSHOT);
        const {wrapper, store} = mountPage(fake.remote);
        await waitUntil("服务商详情", () => document.querySelector("[data-provider-detail]") !== null, {timeoutMs: 10_000});
        const select = await openProxySelect(wrapper);
        select.vm.$emit("update:modelValue", "custom");
        await flushPromises();
        await flushPromises();
        fake.failWrites(true);
        const input = query<HTMLInputElement>("[data-proxy-input] input, input[data-proxy-input]");
        await type(input, "http://127.0.0.1:7890");
        input.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true}));
        await waitUntil("代理地址框收起", () => document.querySelector("[data-proxy-input]") === null);
        expect(proxyOf(store)).toBeNull();

        fake.failWrites(false);
        select.vm.$emit("update:modelValue", "custom");
        await waitUntil("地址框出现", () => document.querySelector("[data-proxy-input]") !== null);
        const saved = query<HTMLInputElement>("[data-proxy-input] input, input[data-proxy-input]");
        await type(saved, "http://127.0.0.1:7890");
        saved.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true}));
        await waitUntil("写进自定义", () => proxyOf(store)?.mode === "custom");
        saved.dispatchEvent(new FocusEvent("focusout", {bubbles: true}));
        fake.failWrites(true);
        saved.dispatchEvent(new FocusEvent("focusin", {bubbles: true}));
        await type(saved, "http://10.0.0.1:3128");
        saved.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true}));
        await waitUntil("退回已保存的地址", () => saved.value === "http://127.0.0.1:7890");
        expect(proxyOf(store)).toEqual({mode: "custom", url: "http://127.0.0.1:7890"});
    });
});

describe("未在最新名单的已配置模型", () => {
    it("行上标“未在最新名单”，照常可用", async () => {
        const rows = {...SAMPLE_ROWS, deepseek: [...SAMPLE_ROWS.deepseek!, sampleRow("deepseek-v4-flash", {name: "DeepSeek V4 Flash", unlisted: true})]};
        await render({rows});
        await waitUntil("行出来", () => document.querySelector("[data-model-row='deepseek-v4-flash']") !== null);
        expect(query("[data-model-row='deepseek-v4-flash'] [data-model-unlisted]").textContent?.trim()).toBe("未在最新名单");
        expect(document.querySelectorAll("[data-model-unlisted]")).toHaveLength(1);
    });
});

describe("缺上下文窗口的行就地补", () => {
    async function fillWindowAndSave(beforeSave: () => void = () => undefined): Promise<void> {
        await waitUntil("选中 DeepSeek", () => selected() === "deepseek", {timeoutMs: 10_000});
        await selectProvider("volcengine");
        await waitUntil("缺窗口的行", () => document.querySelector("[data-model-row='doubao-embedding'] [data-model-fill-window]") !== null, {timeoutMs: 10_000});
        query<HTMLButtonElement>("[data-model-row='doubao-embedding'] [data-model-fill-window]").click();
        await waitUntil("编辑窗口打开", () => document.querySelector("[data-model-edit-dialog]") !== null);
        await waitUntil("焦点在窗口字段", () => document.activeElement?.closest("[data-field='contextWindow']") != null);
        await type(query<HTMLInputElement>("[data-model-edit-dialog] [data-field='contextWindow'] input, [data-model-edit-dialog] input[data-field='contextWindow']"), "32000");
        beforeSave();
        [...document.body.querySelectorAll<HTMLButtonElement>("button")].find((item) => item.textContent?.trim() === "保存")!.click();
    }
    const rowSwitch = (): Element | null => document.querySelector("[data-model-row='doubao-embedding'] [data-model-switch]");

    it("点“缺上下文窗口”打开编辑窗口，补上窗口保存后这一行变成可用、按钮被摘掉，焦点落到这一行的启用开关，不掉到 body", async () => {
        await render();
        await fillWindowAndSave();
        await waitUntil("窗口关了", () => document.querySelector("[data-model-edit-dialog]") === null);
        await waitUntil("按钮摘掉", () => document.querySelector("[data-model-row='doubao-embedding'] [data-model-fill-window]") === null);
        await waitUntil("焦点在这一行的开关", () => document.activeElement === rowSwitch());
    });

    it("保存之后行数据的重读回得晚：窗口已关、按钮还在时焦点不乱放，行数据一到按钮摘掉、焦点落到这一行的开关", async () => {
        let held: Promise<void> | null = null;
        let release!: () => void;
        let heldCalls = 0;
        await render({}, (remote) => ({
            ...remote,
            providerModels: async (input) => {
                if (held !== null) {
                    heldCalls += 1;
                    await held;
                }
                return remote.providerModels(input);
            },
        }));
        await fillWindowAndSave(() => {
            held = new Promise<void>((resolve) => {
                release = resolve;
            });
        });
        await waitUntil("窗口关了", () => document.querySelector("[data-model-edit-dialog]") === null);
        await waitUntil("保存之后的重读已发出、卡着", () => heldCalls > 0);
        expect(document.querySelector("[data-model-row='doubao-embedding'] [data-model-fill-window]")).not.toBeNull();
        expect(document.activeElement).not.toBe(rowSwitch());
        release();
        await waitUntil("按钮摘掉", () => document.querySelector("[data-model-row='doubao-embedding'] [data-model-fill-window]") === null);
        await waitUntil("焦点在这一行的开关", () => document.activeElement === rowSwitch());
    });
});

describe("模型编辑窗口（一个窗口、同一时刻编辑一个模型）", () => {
    const editButton = (name: string): HTMLButtonElement => query<HTMLButtonElement>(`button[aria-label='编辑 ${name}']`);
    const editWindows = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>("[data-model-edit-dialog]")];
    const discardConfirm = (): HTMLElement | null => document.querySelector<HTMLElement>("[role=alertdialog]");
    const idInput = (): HTMLInputElement => query<HTMLInputElement>("[data-model-edit-dialog] [data-field='id'] input, [data-model-edit-dialog] input[data-field='id']");

    it("再点同一个模型不开第二个窗口；没改动时点别的模型换到它；有改动时先问放弃，选“继续编辑”留着、选“放弃”才换", async () => {
        await render();
        await waitUntil("选中 DeepSeek", () => selected() === "deepseek", {timeoutMs: 10_000});
        await waitUntil("模型行画出", () => document.querySelector("button[aria-label='编辑 DeepSeek Flash']") !== null, {timeoutMs: 10_000});

        editButton("DeepSeek Flash").click();
        await waitUntil("编辑窗口打开", () => editWindows().length === 1);
        expect(idInput().value).toBe("deepseek-flash");
        editButton("DeepSeek Flash").click();
        await flushPromises();
        expect(editWindows()).toHaveLength(1);

        editButton("DeepSeek Pro").click();
        await waitUntil("换到 Pro", () => editWindows().length === 1 && idInput().value === "deepseek-pro");

        const name = query<HTMLInputElement>("[data-model-edit-dialog] [data-field='name'] input, [data-model-edit-dialog] input[data-field='name']");
        await type(name, "我的 Pro");
        editButton("DeepSeek Flash").click();
        await waitUntil("问放弃", () => discardConfirm() !== null);
        const answer = (label: string) => [...(discardConfirm()?.querySelectorAll<HTMLButtonElement>("button") ?? [])].find((button) => button.textContent?.trim() === label)!;
        answer("继续编辑").click();
        await waitUntil("确认收起", () => discardConfirm() === null);
        expect(editWindows()).toHaveLength(1);
        expect(idInput().value).toBe("deepseek-pro");
        expect(name.value).toBe("我的 Pro");

        editButton("DeepSeek Flash").click();
        await waitUntil("问放弃", () => discardConfirm() !== null);
        answer("放弃").click();
        await waitUntil("换到 Flash", () => editWindows().length === 1 && idInput().value === "deepseek-flash");
    });
});
