/**
 * 设置窗口里编辑器的两张页面（TypographyPage.md、WritingPage.md，docs/specs/workbench/editor.md 输出 52、63）：画面照配置画，
 * 从画面与控件上改的都写进当前范围。配置服务是产品里那一份，各层在内存里（`settings/web/lab/page-scene.ts`）；真实的排版、
 * 拖动与模糊由截图和 e2e 看。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";
import type {Component} from "vue";

import {createSettingsPageScene} from "nbook/plugins/settings/web/lab/page-scene";
import type {SettingsPageSceneOptions} from "nbook/plugins/settings/web/lab/page-scene";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import type {SettingDefinition} from "nbook/shared/settings";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {autoSaveDelaySetting, autoSaveSetting, breadcrumbsSetting, codeSettings, enablePreviewSetting, imageFolderSetting, imageLocationSetting, markdownSettings, markdownToolbarPlacementSetting, markdownToolbarSetting, wrapTabsSetting} from "../../../shared/settings";
import {editorCatalogs} from "../../text";
import {PROSE_FONTS, proseFontOf} from "./prose-fonts";
import TypographyPage from "./TypographyPage.vue";
import WritingPage from "./WritingPage.vue";

const port = testTextPort("zh-CN", {"nbook.editor": editorCatalogs, "nbook.settings": settingsCatalogs});
const SETTINGS = [autoSaveDelaySetting, autoSaveSetting, breadcrumbsSetting, enablePreviewSetting, imageFolderSetting, imageLocationSetting, markdownToolbarPlacementSetting, markdownToolbarSetting, wrapTabsSetting, ...Object.values(markdownSettings), ...Object.values(codeSettings)] as unknown as ReadonlyArray<SettingDefinition<unknown>>;

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

async function open(page: Component, options: Partial<SettingsPageSceneOptions> = {}) {
    const failures: string[] = [];
    const scene = createSettingsPageScene({plugin: "nbook.editor", settings: SETTINGS, strict: true, onWriteFailure: (subject) => void failures.push(subject), ...options});
    const wrapper = mount(page, {props: {context: scene.context, settings: scene.settings}, global: {provide: provideText(port)}, attachTo: document.body});
    cleanup.push(() => {
        wrapper.unmount();
        scene.host.dispose();
    });
    await flushPromises();
    return {...scene, wrapper, failures, user: () => scene.host.user.values(), book: () => scene.host.project?.values()};
}
type Opened = Awaited<ReturnType<typeof open>>;

const row = ({wrapper}: Opened, key: string) => wrapper.get(`[data-settings-row="${key}"]`);
/** 选块组里选着的那一项、和点名字对得上的那一项。 */
const chosen = (scope: {findAll: Opened["wrapper"]["findAll"]}) => scope.findAll("[role='radio']").find((item) => item.attributes("aria-checked") === "true")?.text();
async function choose(scope: {findAll: Opened["wrapper"]["findAll"]}, label: string): Promise<void> {
    await scope.findAll("[role='radio']").find((item) => item.text() === label)!.trigger("click");
    await flushPromises();
}
async function chooseSelect(trigger: HTMLElement, label: string): Promise<void> {
    trigger.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}));
    await flushPromises();
    const option = [...document.querySelectorAll<HTMLElement>("[role='option']")].find((item) => item.textContent?.trim() === label)!;
    option.focus();
    option.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}));
    await flushPromises();
}

describe("稿纸", () => {
    const paper = ({wrapper}: Opened) => wrapper.get<HTMLElement>("[data-typography-preview]").element.style;
    const size = markdownSettings["markdown.fontSize"];
    const family = markdownSettings["markdown.fontFamily"];

    it("正文按设置里的字体、字号与行距排；跟随主题时不写字体", async () => {
        const plain = await open(TypographyPage);
        expect(paper(plain).getPropertyValue("--paper-font")).toBe("");
        expect(chosen(plain.wrapper.get("[data-typography-font]"))).toBe("跟主题");
        const set = await open(TypographyPage, {user: {values: {[family.key]: "霞鹜文楷", [size.key]: 22, [markdownSettings["markdown.lineHeight"].key]: 160}}});
        expect([paper(set).getPropertyValue("--paper-font"), paper(set).getPropertyValue("--paper-font-size"), paper(set).getPropertyValue("--paper-line-height")]).toEqual(["霞鹜文楷", "22px", "1.6"]);
    });

    it("段首空两格缺省开：示例带首行缩进；关掉写进设置，示例跟着顶格", async () => {
        const page = await open(TypographyPage);
        const preview = () => page.wrapper.get("[data-typography-preview]").attributes("data-first-line-indent");
        expect(preview()).toBeDefined();
        await page.wrapper.get("[data-typography-indent] [role='switch']").trigger("click");
        await flushPromises();
        expect(preview()).toBeUndefined();
        expect(page.settings.get(markdownSettings["markdown.firstLineIndent"])).toBe(false);
    });

    it("段首空两格可由单本书盖过全局：读到的是这本书的值，没写时用全局；稿纸页仍显示并只改全局那一份", async () => {
        const indent = markdownSettings["markdown.firstLineIndent"];
        const inherited = await open(TypographyPage, {user: {values: {[indent.key]: false}}, project: {values: {}}});
        expect(inherited.settings.get(indent)).toBe(false);
        const page = await open(TypographyPage, {user: {values: {[indent.key]: true}}, project: {values: {[indent.key]: false}}});
        expect(page.settings.get(indent)).toBe(false);
        expect(page.wrapper.get("[data-typography-preview]").attributes("data-first-line-indent")).toBeDefined();
        await page.wrapper.get("[data-typography-indent] [role='switch']").trigger("click");
        await flushPromises();
        expect(page.user()).toEqual({[indent.key]: false});
        expect(page.book()).toEqual({[indent.key]: false});
    });

    it("选一种字体就写下它的写法；自己填的显示在框里、上面没有一项选中，清空后回到跟随主题", async () => {
        const page = await open(TypographyPage);
        await choose(page.wrapper.get("[data-typography-font]"), "楷体");
        expect(page.user()).toEqual({[family.key]: PROSE_FONTS.find((font) => font.id === "kai")!.stack});
        const custom = page.wrapper.get<HTMLInputElement>("input[data-typography-font-custom], [data-typography-font-custom] input");
        expect(custom.element.value).toBe("");
        await custom.setValue("  霞鹜文楷 ");
        await custom.trigger("keydown", {key: "Enter"});
        await flushPromises();
        expect(page.user()).toEqual({[family.key]: "霞鹜文楷"});
        expect(chosen(page.wrapper.get("[data-typography-font]"))).toBeUndefined();
        await custom.setValue("");
        await custom.trigger("focusout");
        await flushPromises();
        expect(chosen(page.wrapper.get("[data-typography-font]"))).toBe("跟主题");
    });

    it("离开没填的框不会把选好的字体清掉", async () => {
        const kai = PROSE_FONTS.find((font) => font.id === "kai")!.stack;
        const page = await open(TypographyPage, {user: {values: {[family.key]: kai}}});
        await page.wrapper.get("input[data-typography-font-custom], [data-typography-font-custom] input").trigger("focusout");
        await flushPromises();
        expect(page.user()).toEqual({[family.key]: kai});
    });

    it("滑块按一下方向键：纸上与旁边的数一起变，写进设置", async () => {
        const page = await open(TypographyPage);
        const before = page.settings.get(size);
        const slider = page.wrapper.get("[data-typography-size] [role='slider']");
        (slider.element as HTMLElement).focus();
        await slider.trigger("keydown", {key: "ArrowRight"});
        await flushPromises();
        expect(page.wrapper.get("[data-typography-size] output").text()).toBe(String(before + 1));
        expect(paper(page).getPropertyValue("--paper-font-size")).toBe(`${String(before + 1)}px`);
        await vi.waitFor(() => expect(page.user()).toEqual({[size.key]: before + 1}));
    });

    it("几种字体的写法各不相同，认得回来；自己填的认不出", () => {
        expect(new Set(PROSE_FONTS.map((font) => font.stack)).size).toBe(PROSE_FONTS.length);
        for (const font of PROSE_FONTS) expect(proseFontOf(font.stack)).toBe(font.id);
        expect(proseFontOf("霞鹜文楷")).toBeNull();
    });
});

describe("写作与编辑", () => {
    const mock = ({wrapper}: Opened) => wrapper.get("[data-editor-mock]");

    it("图照设置画：点标签换行、点路径收起，写进设置，下面的行跟着变", async () => {
        const page = await open(WritingPage);
        expect([mock(page).attributes("data-wrap"), mock(page).attributes("data-crumbs")]).toEqual([undefined, ""]);
        await page.wrapper.get("[data-mock-part='tabs']").trigger("click");
        await page.wrapper.get("[data-mock-part='crumbs']").trigger("click");
        await flushPromises();
        expect(page.user()).toEqual({[wrapTabsSetting.key]: true, [breadcrumbsSetting.key]: false});
        expect([mock(page).attributes("data-wrap"), mock(page).attributes("data-crumbs")]).toEqual(["", undefined]);
        expect(row(page, wrapTabsSetting.key).get("[role='switch']").attributes("aria-checked")).toBe("true");
    });

    it("指着一行，图里对应的那块描一圈；移开就没有", async () => {
        const page = await open(WritingPage);
        const part = () => page.wrapper.get("[data-mock-part='toolbar']").attributes("data-lit");
        await row(page, markdownToolbarSetting.key).trigger("pointerenter");
        expect(part()).toBe("");
        await row(page, markdownToolbarSetting.key).trigger("pointerleave");
        expect(part()).toBeUndefined();
    });

    it("自动保存：选法与停多久都写进设置；圆点按方向键一次半秒，不停在线外", async () => {
        const page = await open(WritingPage);
        await chooseSelect(page.wrapper.get<HTMLElement>("[data-auto-save-mode]").element, "停手以后");
        expect(page.user()).toEqual({[autoSaveSetting.key]: "afterDelay"});
        const knob = () => page.wrapper.get("[data-auto-save-knob]");
        const from = page.settings.get(autoSaveDelaySetting);
        await knob().trigger("keydown", {key: "ArrowRight"});
        await flushPromises();
        expect(page.user()).toMatchObject({[autoSaveDelaySetting.key]: from + 500});
        expect(knob().attributes("aria-valuenow")).toBe(String(from + 500));
        await chooseSelect(page.wrapper.get<HTMLElement>("[data-auto-save-mode]").element, "离开编辑器");
        expect(page.wrapper.find("[data-auto-save-knob]").exists()).toBe(false);
    });

    it("插图的去处按产品的规则写出来；文件夹名不能用时看得到退回了“插图”", async () => {
        const at = async (values: Record<string, unknown>) => (await open(WritingPage, {user: {values}})).wrapper.findAll("[data-image-path] span").map((part) => part.text());
        expect(await at({[imageLocationSetting.key]: "folder", [imageFolderSetting.key]: "资源/图"})).toEqual(["星瑕", "资源", "图", "钟楼.png"]);
        expect(await at({[imageLocationSetting.key]: "root"})).toEqual(["星瑕", "钟楼.png"]);
        expect(await at({[imageLocationSetting.key]: "folder", [imageFolderSetting.key]: "../外面"})).toEqual(["星瑕", "插图", "钟楼.png"]);
    });

    it("代码样张跟着字号、缩进、行号与换行变", async () => {
        const sample = ({wrapper}: Opened) => wrapper.get<HTMLElement>("[data-code-sample]");
        const relative = await open(WritingPage, {user: {values: {[codeSettings["code.fontSize"].key]: 18, [codeSettings["code.lineNumbers"].key]: "relative", [codeSettings["code.wordWrap"].key]: true}}});
        expect(sample(relative).findAll("i").map((line) => line.text())).toEqual(["2", "1", "3", "1", "2", "3", "4"]);
        expect([sample(relative).element.style.getPropertyValue("--sample-font-size"), sample(relative).element.style.whiteSpace]).toEqual(["18px", "pre-wrap"]);
        const none = await open(WritingPage, {user: {values: {[codeSettings["code.lineNumbers"].key]: "off"}}});
        expect(sample(none).findAll("i")).toHaveLength(0);
    });

    it("看着一本书：从图上改的写进这本书，所有作品的不动；只有共用一份的代码字号拨不动", async () => {
        const page = await open(WritingPage, {layer: "project", user: {}, project: {values: {}}, projectTitle: "雾港"});
        await page.wrapper.get("[data-mock-part='tabs']").trigger("click");
        await flushPromises();
        expect([page.user(), page.book()]).toEqual([{}, {[wrapTabsSetting.key]: true}]);
        expect(row(page, codeSettings["code.fontSize"].key).attributes("data-settings-row-state")).toBe("shared");
    });

    it("设置文件写不了：图也拨不动", async () => {
        const page = await open(WritingPage, {user: {values: {}, invalid: "第 3 行：缺少逗号"}});
        expect(mock(page).attributes("data-disabled")).toBe("");
        await page.wrapper.get("[data-mock-part='tabs']").trigger("click");
        await flushPromises();
        expect([page.user(), page.failures]).toEqual([{}, []]);
    });
});
