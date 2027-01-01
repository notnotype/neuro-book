/** 设置里的“拆节拍”（SplitSettingsPage.md，docs/specs/plot/split.md 输出 13）：展示“剧情整理”当前模型并可点过去改、额外要求、只读的完整提示词。 */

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
    let openedRole = 0;
    const wrapper = mount(SplitSettingsPage, {props: {context: scene.context, settings: scene.settings, models, openRole: () => void (openedRole += 1)}, global: {provide: provideText(port)}, attachTo: document.body});
    cleanup.push(() => {
        wrapper.unmount();
        models.dispose();
        scene.host.dispose();
    });
    await waitUntil("快照到达", () => models.snapshot.value !== null, {timeoutMs: 10_000});
    const wanted = new Set(snapshot.roles.filter((role) => (role.id === "plot" || role.id === "main") && role.model !== null).map((role) => role.model!));
    await waitUntil("引用取到", () => [...wanted].every((ref) => models.rows.value.lookup.has(ref)), {timeoutMs: 10_000});
    await flushPromises();
    const part = (name: string): string => wrapper.get(`[data-split-prompt-part="${name}"] pre`).text();
    return {wrapper, part, user: () => scene.host.user.values(), openedRole: () => openedRole};
}

it("展示“剧情整理”和当前实际模型：跟主力时写出主力模型，单独绑定时写出自己的模型，点击后跳到默认模型页", async () => {
    const healthyFollow = {
        ...SAMPLE_SNAPSHOT,
        roles: SAMPLE_SNAPSHOT.roles.map((role) => (role.id === "main" || role.id === "plot" ? {...role, status: "ok" as const} : role)),
    };
    const page = await open({}, healthyFollow);
    expect(page.wrapper.find("input[role='combobox']").exists()).toBe(false);
    expect(page.wrapper.get("[data-split-model-summary]").text()).toContain("剧情整理");
    expect(page.wrapper.get("[data-split-model-summary]").text()).toContain("跟主力");
    expect(page.wrapper.get("[data-split-model-summary]").text()).toContain("Claude Sonnet 4.5");
    await page.wrapper.get("[data-split-model-link]").trigger("click");
    expect(page.openedRole()).toBe(1);

    const boundPlot = {
        ...healthyFollow,
        roles: healthyFollow.roles.map((role) => (role.id === "plot" ? {...role, model: "deepseek/deepseek-pro", status: "ok" as const} : role)),
    };
    const page2 = await open({}, boundPlot);
    expect(page2.wrapper.get("[data-split-model-summary]").text()).toContain("剧情整理");
    expect(page2.wrapper.get("[data-split-model-summary]").text()).toContain("DeepSeek Pro");
    expect(page2.wrapper.get("[data-split-model-summary]").text()).not.toContain("跟主力");
});

it("“剧情整理”所选模型不可用时写明用不了", async () => {
    const brokenPlot = {
        ...SAMPLE_SNAPSHOT,
        roles: SAMPLE_SNAPSHOT.roles.map((role) => (role.id === "plot" ? {...role, model: "anthropic/gone", status: "unknown-model" as const} : role)),
    };
    const page = await open({}, brokenPlot);
    expect(page.wrapper.get("[data-split-model-summary]").text()).toContain("剧情整理");
    expect(page.wrapper.get("[data-split-model-summary]").text()).toContain("用不了");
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
