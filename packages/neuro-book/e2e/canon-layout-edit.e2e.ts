/**
 * 模块分页的版式编辑（w00055 t08；docs/specs/canon/author-ui.md 的版式编辑、恢复默认、空态与两份稿并存）在真实 Chrome 与生产构建上的验收：
 * 一部空作品里新建人物“星瑾”，改版式的源文字并提交（删掉“说话方式”一段、删空、写坏被拒）、恢复默认版式、版式稿与主文字稿并存时 Ctrl+S 只提交所在的那一份、
 * 另一个模块的版式稿挡住开稿、模块被去掉后稿成孤儿、刷新后直接回到稿。
 * 世界服务、文件服务、存储与项目子进程都是真的；等页面上可观察的变化，不按时长等。
 * 用例按先后依赖服务端的状态（人物在第一条里建好，版式的改动留在服务端），浏览器的稿每条用例各自一份（每条一个新的页面环境）。
 */

import {randomUUID} from "node:crypto";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {enterIdeMode, startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";
import {selectTab, tabNames} from "./support/entry-page";

test.describe.configure({mode: "serial"});
// 作者界面在 1280 宽时编辑区不到 640 像素，条目页落到窄版。
test.use({viewport: {width: 1440, height: 900}});

let tmp = "";
let server: ProductServer;

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "canon-layout-edit");
    const stateRoot = join(tmp, "state");
    const blankDir = join(tmp, "Blank");
    const blankId = randomUUID();
    await mkdir(join(blankDir, ".nbook"), {recursive: true});
    await writeFile(join(blankDir, ".nbook/project.json"), JSON.stringify({schema: 1, id: blankId}));
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id: blankId, name: "blank", path: blankDir}]}));
    server = await startProductServer(stateRoot);
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

/** 每个用例收集页面错误与控制台的错误，结束时断言没有。 */
let errors: string[] = [];
test.beforeEach(({page}) => {
    errors = [];
    page.on("pageerror", (error) => errors.push(`${error.name}: ${error.message}`));
    page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
    });
});
test.afterEach(() => {
    expect(errors).toEqual([]);
});

/** 人物的默认版式源文字（新建人物时分页画的就是它）。 */
const DEFAULT_LAYOUT = [
    "<PersonFacts />",
    "### 性格",
    "<V of=\"character.性格\" />",
    "### 说话方式",
    "<V of=\"character.说话方式\" />",
    "### 背景",
    "<V of=\"character.背景\" />",
].join("\n");
const WITHOUT_SPEECH = [
    "<PersonFacts />",
    "### 性格",
    "<V of=\"character.性格\" />",
    "### 背景",
    "<V of=\"character.背景\" />",
].join("\n");

async function open(page: Page): Promise<void> {
    await page.goto(new URL("/?project=blank", server.url).href);
    await enterIdeMode(page);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
}

const tree = (page: Page) => page.locator("[data-tool-view=\"nbook.canon.entries\"]");
const row = (page: Page, name: string): Locator => page.locator("[data-tree-id]").filter({hasText: new RegExp(`^${name}`, "u")}).first();
const entryPage = (page: Page) => page.locator("[data-entry-page]");
const tab = (page: Page, name: string) => entryPage(page).getByRole("tab", {name: new RegExp(`^${name}`, "u")});
/** 版式（阅读视图）。 */
const layoutOf = (page: Page) => entryPage(page).locator("[data-entry-text]");
const moduleValue = (page: Page, path: string) => layoutOf(page).locator(`[data-module-value="${path}"]`);
const headings = (page: Page) => layoutOf(page).getByRole("heading");

const layoutMore = (page: Page) => entryPage(page).locator("[data-layout-more]");
const layoutEditor = (page: Page) => entryPage(page).locator("[data-layout-editor]");
const submitButton = (page: Page) => entryPage(page).getByRole("button", {name: "提交", exact: true});
const textSource = (page: Page) => entryPage(page).locator("[data-text-source]");
const sourceText = (page: Page) => textSource(page).locator(".view-lines");
const modeSwitch = (page: Page) => entryPage(page).locator("[data-text-mode]");
const tabDot = (page: Page) => page.locator("[data-editor-tab][aria-selected=\"true\"][data-editor-tab-dirty]");

/** 打开页面并进到“星瑾”的条目页（人物在第一条用例里建）。 */
async function openEntry(page: Page): Promise<void> {
    await open(page);
    if (!(await row(page, "人物").isVisible())) await tree(page).click();
    const folder = row(page, "人物");
    if ((await folder.getAttribute("aria-expanded")) !== "true") await folder.locator("[data-tree-toggle]").click();
    await row(page, "星瑾").click();
    await expect(entryPage(page).locator("h1")).toHaveText("星瑾");
    await selectTab(entryPage(page), "人物");
}

/** 进编辑版式：入口在版式右上的“…”菜单里（author-ui 输出 55；版式空着时才是单独的按钮）。 */
async function startLayoutEdit(page: Page): Promise<void> {
    await layoutMore(page).click();
    await page.getByRole("menu").getByRole("menuitem").filter({has: page.locator("[data-layout-edit]")}).click();
}

/** 切到源文字模式并等输入框建好。 */
async function useSourceMode(page: Page): Promise<void> {
    if ((await modeSwitch(page).getAttribute("data-text-mode")) !== "source") await modeSwitch(page).getByText("源文字", {exact: true}).click();
    await expect(modeSwitch(page)).toHaveAttribute("data-text-mode", "source");
    await expect(textSource(page).locator("[data-code-input-stage=\"ready\"]")).toBeVisible();
}

/** 源文字输入框里整篇文字：Monaco 把空格画成不换行空格，换回普通空格再比。 */
const sourceNormalized = (page: Page) => sourceText(page).evaluate((element) => (element as HTMLElement).innerText.replaceAll(String.fromCharCode(0xa0), " "));

/** 点“编辑版式”进编辑视图（源文字模式），把整篇换成 `text`（空串是删空）；不提交。 */
async function writeLayout(page: Page, text: string): Promise<void> {
    if ((await layoutEditor(page).count()) === 0) {
        await startLayoutEdit(page);
        await expect(layoutEditor(page)).toBeVisible();
    }
    await useSourceMode(page);
    await textSource(page).locator(".monaco-editor").click();
    await page.keyboard.press("Control+a");
    if (text === "") await page.keyboard.press("Delete");
    else await page.keyboard.insertText(text);
}

/** 放弃版式稿（有改动时问一次）。 */
async function discardLayoutDraft(page: Page): Promise<void> {
    await entryPage(page).locator("[data-text-discard]").click();
    await page.getByRole("alertdialog").getByRole("button", {name: "放弃", exact: true}).click();
    await expect(layoutEditor(page)).toHaveCount(0);
    await expect(layoutOf(page)).toBeVisible();
}

/** “…”菜单里的“恢复默认版式”。 */
async function openMore(page: Page): Promise<Locator> {
    await layoutMore(page).click();
    // `data-layout-restore` 标在菜单项里的文字上：可用与否、悬停的原因在包着它的菜单项上。
    const restore = page.getByRole("menuitem").filter({has: page.locator("[data-layout-restore]")});
    await expect(restore).toBeVisible();
    return restore;
}

/** 确认框里确认恢复。 */
async function confirmRestore(page: Page): Promise<void> {
    const dialog = page.locator("[data-layout-restore-dialog]");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", {name: "恢复默认版式", exact: true}).click();
    await expect(dialog).toHaveCount(0);
}

/** 版式回到默认：三个小标题都在。 */
async function expectDefaultLayout(page: Page): Promise<void> {
    await expect(headings(page)).toHaveText(["性格", "说话方式", "背景"]);
}

test("场景 1：新建人物、给“说话方式”填个值；编辑版式删掉“说话方式”一段并提交，阅读视图里它没有了，原始视图里值还在", async ({page}) => {
    await open(page);
    const empty = page.locator("[data-entries-empty]");
    if (!(await empty.isVisible())) await tree(page).click();
    await empty.getByRole("button", {name: "新建人物"}).click();
    await page.locator("[data-new-entry] input").first().fill("星瑾");
    await page.getByRole("dialog").getByRole("button", {name: "新建", exact: true}).click();
    await selectTab(entryPage(page), "人物");
    await expectDefaultLayout(page);

    // 先给“说话方式”填一个值。
    await moduleValue(page, "character.说话方式").click();
    const editor = page.locator("[data-field-editor=\"character.说话方式\"]");
    await editor.getByRole("textbox").fill("爱说“哼”。");
    await editor.getByRole("button", {name: "保存"}).click();
    await expect(moduleValue(page, "character.说话方式")).toHaveText("爱说“哼”。");

    // 编辑版式：编辑视图里的源文字就是默认版式；删掉“说话方式”的小标题与它的值。
    await startLayoutEdit(page);
    await expect(layoutEditor(page)).toBeVisible();
    await useSourceMode(page);
    expect(await sourceNormalized(page)).toBe(DEFAULT_LAYOUT);
    await writeLayout(page, WITHOUT_SPEECH);
    await submitButton(page).click();

    // 回到阅读视图：分页上没有“说话方式”，它的值不能再就地改。
    await expect(layoutEditor(page)).toHaveCount(0);
    await expect(headings(page)).toHaveText(["性格", "背景"]);
    await expect(entryPage(page).locator("[data-edit=\"character.说话方式\"]")).toHaveCount(0);

    // 值没丢：原始视图（轻轨右端的“原始”）里还是“说话方式”的值。
    await entryPage(page).locator("[data-entry-looks]").getByRole("radio", {name: "原始"}).click();
    await expect(entryPage(page).locator("[data-raw-initial]")).toContainText("爱说“哼”。");
});

test("场景 2：恢复默认版式——“…”菜单里点“恢复默认版式”、确认框确认，“说话方式”回来、值还是原来的；已经是默认时菜单里这一项不可用", async ({page}) => {
    await openEntry(page);
    // 起点：上一条删掉了“说话方式”；这时“恢复默认版式”可用。
    await expect(headings(page)).toHaveText(["性格", "背景"]);
    const restore = await openMore(page);
    await expect(restore).toBeEnabled();
    await restore.click();
    await confirmRestore(page);

    await expectDefaultLayout(page);
    await expect(moduleValue(page, "character.说话方式")).toHaveText("爱说“哼”。");
    // 已经是默认：这一项不可用，悬停写原因。
    const again = await openMore(page);
    await expect(again).toBeDisabled();
    await expect(again).toHaveAttribute("title", "已经是默认版式");
});

test("场景 3：把版式删空提交，分页成空态；空态里点“恢复默认版式”并确认，版式回来", async ({page}) => {
    await openEntry(page);
    await expectDefaultLayout(page);
    await expect(page.locator("[data-layout-empty]")).toHaveCount(0);
    await writeLayout(page, "");
    await submitButton(page).click();
    await expect(layoutEditor(page)).toHaveCount(0);

    const emptyState = page.locator("[data-layout-empty]");
    await expect(emptyState).toBeVisible();
    await expect(emptyState.locator("[data-layout-edit]")).toBeVisible();
    await expect(emptyState.locator("[data-layout-restore]")).toBeVisible();
    await emptyState.locator("[data-layout-restore]").click();
    await confirmRestore(page);
    await expect(emptyState).toHaveCount(0);
    await expectDefaultLayout(page);
});

test("场景 4：写坏的版式（没写完的标签）提交被拒——编辑器下面写问题、文字里带行号、仍在编辑视图；改好以后再提交成功", async ({page}) => {
    await openEntry(page);
    await writeLayout(page, "<PersonFacts />\n### 性格\n<V of=\"character.性格\"");
    await expect(layoutEditor(page)).toBeVisible();
    await submitButton(page).click();
    // 问题出在编辑器下面（本地检查的 data-source-problem 或写入被拒的 data-text-problem），文字里带“行:列”；没有提交成功，仍在编辑视图。
    const problem = layoutEditor(page).locator("[data-text-problem], [data-source-problem]").first();
    await expect(problem).toBeVisible();
    await expect(problem).toContainText(/\(\d+:\d+\)/u);
    await expect(layoutEditor(page)).toBeVisible();
    await expect(layoutOf(page)).toHaveCount(0);

    await writeLayout(page, DEFAULT_LAYOUT.replace("### 背景\n<V of=\"character.背景\" />", "### 背景\n<V of=\"character.背景\" />\n### 备注"));
    await submitButton(page).click();
    await expect(layoutEditor(page)).toHaveCount(0);
    await expect(headings(page)).toHaveText(["性格", "说话方式", "背景", "备注"]);
});

test("场景 5：两份稿并存——文字分页改主文字、人物分页改版式都不提交，标签带未提交圆点；在人物分页按 Ctrl+S 只提交版式，主文字的稿还在", async ({page}) => {
    await openEntry(page);
    await expect(headings(page)).toHaveText(["性格", "说话方式", "背景", "备注"]);
    // 文字分页：开始写，打一句，不提交。
    await selectTab(entryPage(page), "文字");
    await entryPage(page).getByRole("button", {name: "开始写"}).click();
    const rich = entryPage(page).locator("[data-rich-input][contenteditable=\"true\"], [data-rich-input] [contenteditable=\"true\"]").first();
    await expect(rich).toBeVisible();
    await rich.click();
    await page.keyboard.type("主文字还没提交。");
    await expect(entryPage(page).locator("[data-text-dirty]")).toBeVisible();

    // 人物分页：版式加一个小标题，不提交。
    await selectTab(entryPage(page), "人物");
    await expect(layoutEditor(page)).toHaveCount(0);
    await writeLayout(page, `${DEFAULT_LAYOUT}\n### 口癖`);
    await expect(entryPage(page).locator("[data-text-dirty]")).toBeVisible();
    await expect(tabDot(page)).toHaveCount(1);

    // 焦点在版式的输入框里按 Ctrl+S：只提交版式。
    await page.keyboard.press("Control+s");
    await expect(layoutEditor(page)).toHaveCount(0);
    await expect(headings(page)).toHaveText(["性格", "说话方式", "背景", "口癖"]);
    // 主文字的稿还在：标签仍有圆点，回到文字分页是编辑视图、打的字还在。
    await expect(tabDot(page)).toHaveCount(1);
    await selectTab(entryPage(page), "文字");
    await expect(entryPage(page).locator("[data-text-dirty]")).toBeVisible();
    // 编辑模式是偏好：版式里切过源文字，回来就是源文字；两种模式里都认打过的字。
    await expect(entryPage(page).locator("[data-text-editor]")).toContainText("主文字还没提交。");
});

test("场景 6：人物分页改了版式不提交，另一个模块（形象）点“编辑版式”被挡住并写原因；放弃人物的版式稿以后能进编辑", async ({page}) => {
    await openEntry(page);
    await writeLayout(page, `${DEFAULT_LAYOUT}\n### 口头禅`);
    await expect(entryPage(page).locator("[data-text-dirty]")).toBeVisible();

    await selectTab(entryPage(page), "形象");
    // 前提：形象分页是阅读视图，没有提示、没有编辑视图。
    await expect(layoutOf(page)).toBeVisible();
    await expect(layoutEditor(page)).toHaveCount(0);
    const notice = entryPage(page).getByRole("alert").filter({hasText: "先提交或放弃“人物”的版式改动"});
    await expect(notice).toHaveCount(0);
    await startLayoutEdit(page);
    await expect(notice).toBeVisible();
    await expect(layoutEditor(page)).toHaveCount(0);

    // 回人物分页放弃那份稿，再去形象分页：能进编辑，提示没了。
    await selectTab(entryPage(page), "人物");
    await expect(layoutEditor(page)).toBeVisible();
    await discardLayoutDraft(page);
    await selectTab(entryPage(page), "形象");
    await expect(notice).toHaveCount(0);
    await startLayoutEdit(page);
    await expect(layoutEditor(page)).toBeVisible();
    await expect(notice).toHaveCount(0);
    // 没有改动：按钮写“取消”，回到阅读视图。
    await entryPage(page).locator("[data-text-cancel]").click();
    await expect(layoutEditor(page)).toHaveCount(0);
});

test("场景 7：形象分页改了版式不提交，经分页菜单去掉形象模块，页头下面出孤儿稿一行；点“放弃版式的改动”、确认以后那一行消失", async ({page}) => {
    await openEntry(page);
    await selectTab(entryPage(page), "形象");
    await writeLayout(page, "<LookFacts />\n### 衣柜\n<Wardrobe />\n### 备注");
    await expect(entryPage(page).locator("[data-text-dirty]")).toBeVisible();

    const orphan = page.locator("[data-layout-orphan]");
    await expect(orphan).toHaveCount(0);
    // 分页上右键开菜单：去掉“形象”模块，确认。
    await tab(page, "形象").click({button: "right"});
    await page.getByRole("menuitem", {name: "去掉“形象”模块"}).click();
    await page.getByRole("alertdialog").getByRole("button", {name: "去掉", exact: true}).click();
    await expect.poll(() => tabNames(entryPage(page))).not.toContain("形象");

    await expect(orphan).toBeVisible();
    await expect(orphan).toContainText("“形象”已经不在这个条目上");
    await orphan.getByRole("button", {name: "放弃版式的改动"}).click();
    // 有改动：先问（模块可以加回来，改动只在这份稿里），确认以后那一行才没。
    const ask = page.getByRole("alertdialog");
    await expect(ask).toContainText("放弃没提交的修改？");
    await expect(orphan).toBeVisible();
    await ask.getByRole("button", {name: "放弃", exact: true}).click();
    await expect(orphan).toHaveCount(0);
});

test("场景 8：只有版式稿时刷新页面，直接回到人物分页的编辑视图、改动还在", async ({page}) => {
    await openEntry(page);
    await writeLayout(page, `${DEFAULT_LAYOUT}\n### 刷新以后`);
    // 稿暂存下来（状态行写已暂存）后再刷新。
    await expect(entryPage(page).locator("[data-text-saved]")).toBeVisible();
    await page.reload();
    await enterIdeMode(page);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");

    await expect(layoutEditor(page)).toBeVisible();
    await expect(tab(page, "人物")).toHaveAttribute("aria-selected", "true");
    await expect(tabDot(page)).toHaveCount(1);
    await useSourceMode(page);
    expect(await sourceNormalized(page)).toBe(`${DEFAULT_LAYOUT}\n### 刷新以后`);
    await discardLayoutDraft(page);
});

test("场景 9：富文本里照用户视图画——人物资料是真的资料卡，没填的背景写字段的提示、填了的说话方式写值；悬停块出名字（author-ui.md 输出 55）", async ({page}) => {
    await openEntry(page);
    await tab(page, "人物").click();
    await startLayoutEdit(page);
    await expect(layoutEditor(page)).toBeVisible();
    if ((await modeSwitch(page).getAttribute("data-text-mode")) !== "rich") await modeSwitch(page).getByText("富文本", {exact: true}).click();
    await expect(modeSwitch(page)).toHaveAttribute("data-text-mode", "rich");

    const card = layoutEditor(page).locator("[data-chip-view=\"live\"]");
    await expect(card.locator("[data-facts-card]")).toBeVisible();
    const value = (name: string) => layoutEditor(page).locator(`[data-entry-chip="value"][data-chip-name="${name}"]`);
    await expect(value("背景")).toHaveAttribute("data-chip-state", "empty");
    await expect(value("背景")).toContainText("从哪里来，经历过什么");
    await expect(value("说话方式")).toHaveAttribute("data-chip-state", "value");
    await expect(value("说话方式")).toContainText("爱说“哼”。");

    // 块的名字由伪元素画：常态透明，指着时淡入。
    const nameOpacity = () => card.evaluate((element) => getComputedStyle(element, "::before").opacity);
    expect(await nameOpacity()).toBe("0");
    await card.hover();
    await expect.poll(nameOpacity).toBe("1");

    // 没有改动：按钮是“取消”，直接回到阅读。
    await entryPage(page).locator("[data-text-cancel]").click();
    await expect(layoutEditor(page)).toHaveCount(0);
});
