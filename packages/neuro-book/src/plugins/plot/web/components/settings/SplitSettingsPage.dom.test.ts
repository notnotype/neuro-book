/** 设置里的“拆节拍”（SplitSettingsPage.md，docs/specs/plot/split.md 输出 13）：选模型、额外要求、只读的完整提示词。排版与展开的动画由截图看。 */

import {flushPromises, mount} from "@vue/test-utils";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import type {ModelsSnapshot} from "@notnotype/nb-models/contract";
import {afterEach, expect, it} from "vitest";

import {createFakeModelsRemote} from "nbook/plugins/models/web/lab/fake-remote";
import {SAMPLE_ROWS, SAMPLE_SNAPSHOT} from "nbook/plugins/models/web/lab/sample";
import {modelsCatalogs} from "nbook/plugins/models/web/text";
import {createSettingsPageScene} from "nbook/plugins/settings/web/lab/page-scene";
import type {SettingsPageSceneOptions} from "nbook/plugins/settings/web/lab/page-scene";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import type {SettingDefinition} from "nbook/shared/settings";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {SPLIT_SYSTEM} from "../../../core/split/prompt";
import {splitSettings} from "../../../shared/split-settings";
import {createSplitModels} from "../../split-models";
import {plotCatalogs} from "../../text";
import SplitSettingsPage from "./SplitSettingsPage.vue";

const port = testTextPort("zh-CN", {"nbook.plot": plotCatalogs, "nbook.models": modelsCatalogs, "nbook.settings": settingsCatalogs});
const MODEL = splitSettings.settings["split.model"].key;
const EXTRA = splitSettings.settings["split.extra"].key;

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

async function open(user: Record<string, string> = {}, snapshot: ModelsSnapshot = SAMPLE_SNAPSHOT) {
    const options: SettingsPageSceneOptions = {plugin: "nbook.plot", settings: Object.values(splitSettings.settings) as ReadonlyArray<SettingDefinition<unknown>>, strict: true, user: {values: user}};
    const scene = createSettingsPageScene(options);
    const models = createSplitModels(createFakeModelsRemote(snapshot, {rows: SAMPLE_ROWS}).remote as unknown as Parameters<typeof createSplitModels>[0]);
    const wrapper = mount(SplitSettingsPage, {props: {context: scene.context, settings: scene.settings, models}, global: {provide: provideText(port)}, attachTo: document.body});
    cleanup.push(() => {
        wrapper.unmount();
        models.dispose();
        scene.host.dispose();
    });
    const input = (): HTMLInputElement => wrapper.get<HTMLInputElement>("input[role='combobox']").element;
    await waitUntil("能选模型", () => !input().disabled, {timeoutMs: 10_000});
    await waitUntil("选用数据到齐", () => models.rows.value.rows.length > 0, {timeoutMs: 10_000});
    await flushPromises();
    const pick = async (label: string): Promise<void> => {
        input().focus();
        input().click();
        await flushPromises();
        const option = [...document.querySelectorAll<HTMLElement>("[role='option']")].find((item) => item.textContent!.trim().startsWith(label))!;
        option.dispatchEvent(new MouseEvent("mousedown", {bubbles: true}));
        option.click();
        await flushPromises();
    };
    const part = (name: string): string => wrapper.get(`[data-split-prompt-part="${name}"] pre`).text();
    return {wrapper, input, pick, part, user: () => scene.host.user.values()};
}

it("缺省跟着“主力”；选用途、选模型都写进设置，选回跟随就清掉", async () => {
    // 样例里“主力”绑的那家没有密钥；这里看平常的样子。
    const page = await open({}, {...SAMPLE_SNAPSHOT, roles: SAMPLE_SNAPSHOT.roles.map((role) => (role.id === "main" ? {...role, status: "ok" as const} : role))});
    expect(page.input().value).toBe("跟随默认");
    expect(page.wrapper.get("[data-split-model-follow]").text()).toContain("主力");
    const row = SAMPLE_ROWS.anthropic![0]!;
    await page.pick(row.name);
    expect(page.user()).toEqual({[MODEL]: `anthropic/${row.id}`});
    expect(page.input().value).toBe(row.name);
    await page.pick("跟随默认");
    expect(page.user()[MODEL] ?? "").toBe("");
});

it("选着的模型没了：写明用不了，下拉里仍看得到选的是谁", async () => {
    const page = await open({[MODEL]: "anthropic/gone"});
    await waitUntil("写出用不了", () => page.wrapper.find("[data-split-model-warning]").exists(), {timeoutMs: 10_000});
    expect(page.wrapper.get("[data-split-model-warning]").text()).toContain("用不了");
    expect(page.input().value).toBe("anthropic/gone");
});

it("额外要求离开输入框就存；提示词是完整的两段，要求接在正文后面、约束在它之后；复制的就是这两段", async () => {
    const page = await open();
    await page.wrapper.get("[data-split-prompt-toggle]").trigger("click");
    await flushPromises();
    expect(page.part("system")).toBe(SPLIT_SYSTEM);
    expect(page.part("user")).not.toContain("<extra>");

    const box = page.wrapper.get<HTMLTextAreaElement>("textarea");
    await box.trigger("focusin");
    await box.setValue("打斗拆细一点");
    await box.trigger("focusout");
    await waitUntil("存好了", () => page.user()[EXTRA] === "打斗拆细一点", {timeoutMs: 10_000});
    await flushPromises();
    const user = page.part("user");
    expect(user.indexOf("打斗拆细一点")).toBeGreaterThan(user.indexOf("</draft>"));
    expect(user.indexOf("回话的格式仍照")).toBeGreaterThan(user.indexOf("打斗拆细一点"));
    expect(page.wrapper.find("[data-split-prompt] textarea, [data-split-prompt] [contenteditable]").exists()).toBe(false);

    await page.wrapper.get("[data-split-prompt-copy]").trigger("click");
    await waitUntil("复制了", () => page.wrapper.get("[data-split-prompt-copy]").text() === "已复制", {timeoutMs: 10_000});
    expect(await navigator.clipboard.readText()).toBe(`${SPLIT_SYSTEM}\n\n${user}`);
});
