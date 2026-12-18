/**
 * 登记的标签在作者界面里的验收（w00055 t06，docs/specs/canon/tags.md、docs/specs/canon/author-ui.md 输出 10、48）：星瑕样本作品上，
 * 在条目主文字的富文本里从“插入”或 `{` 的列表选内置的“进度条”（`StatBar`）、在属性浮层里选字段并“应用”才插入、插入后光标在小块后面；
 * 改已有进度条的属性；阅读视图点标签小块看它读的字段；样本里存着一个没登记的标签（`Gauge`），富文本与阅读视图里是“需要插件”、
 * 提交别处的改动时原样保留。“没有界面”“有问题”两种状态要停插件或改声明才造得出，由组件的 dom 测试与 Lab 场景覆盖，这里不测。
 * 世界服务、存储与项目子进程都是真的；等页面上可观察的变化，不按时长等。
 * 用例共用一部作品、按顺序跑：后面的用前面提交的进度条。
 */

import {execFile} from "node:child_process";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {promisify} from "node:util";

import {expect, test} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {enterIdeMode, PACKAGE_ROOT, startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";
import {selectTab} from "./support/entry-page";

test.describe.configure({mode: "serial"});
// 作者界面在 1280 宽时编辑区不到 640 像素，条目页落到窄版。
test.use({viewport: {width: 1440, height: 900}});

let tmp = "";
let server: ProductServer;

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "canon-tags");
    const stateRoot = join(tmp, "state");
    const bookDir = join(tmp, "Book");
    const run = promisify(execFile);
    const {stdout} = await run("bun", [join("scripts", "canon-sample.ts"), bookDir], {cwd: PACKAGE_ROOT});
    const {projectId} = JSON.parse(stdout) as {projectId: string};
    // 再给样本加一个主文字里存着没登记的标签的条目（脚本的文件头讲为什么要这样存）。
    await run("bun", [join("e2e", "support", "seed-needs-plugin.ts"), bookDir], {cwd: PACKAGE_ROOT});
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id: projectId, name: "book", path: bookDir}]}));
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

async function open(page: Page): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
}

const tree = (page: Page) => page.locator("[data-tool-view=\"nbook.canon.entries\"]");
const row = (page: Page, name: string): Locator => page.locator("[data-tree-id]").filter({hasText: new RegExp(`^${name}`, "u")}).first();
const entryPage = (page: Page) => page.locator("[data-entry-page]");
const activeTabLabel = (page: Page) => page.locator("[data-editor-tab][aria-selected=\"true\"] [data-editor-tab-label]");
const tabDot = (page: Page) => page.locator("[data-editor-tab][aria-selected=\"true\"][data-editor-tab-dirty]");

/** 设定视图没显示时点活动栏把它打开（已显示时再点会收起侧栏）。 */
async function showTree(page: Page, visible: Locator): Promise<void> {
    if (!(await visible.isVisible())) await tree(page).click();
    await expect(visible).toBeVisible();
}

/** 展开分组，点开条目的页。 */
async function openEntry(page: Page, folder: string, name: string): Promise<void> {
    await showTree(page, row(page, folder));
    const item = row(page, folder);
    if ((await item.getAttribute("aria-expanded")) !== "true") await item.click();
    await row(page, name).click();
    await expect(activeTabLabel(page)).toHaveText(name);
    await expect(entryPage(page).locator("h1")).toHaveText(name);
}

/** 进条目的“文字”分页（阅读视图）。 */
async function openText(page: Page, name: string): Promise<void> {
    await open(page);
    await openEntry(page, "人物", name);
    await selectTab(entryPage(page).getByRole("tab", {name: "文字"}));
    await expect(entryPage(page).locator("[data-entry-text]")).toBeVisible();
}

const textSource = (page: Page) => entryPage(page).locator("[data-text-source]");
/** 富文本输入框与它里面能打字的那一层：只认 `data-rich-input` 与 `contenteditable`。 */
const richInput = (page: Page) => entryPage(page).locator("[data-rich-input]");
const richEditable = (page: Page) => entryPage(page).locator("[data-rich-input][contenteditable=\"true\"], [data-rich-input] [contenteditable=\"true\"]").first();
async function focusRich(page: Page): Promise<void> {
    await expect(richEditable(page)).toBeVisible();
    await richEditable(page).click();
}

/** 状态行左区的“富文本 / 源文字”切换（`data-text-mode` 写当前的模式）。 */
const modeSwitch = (page: Page) => entryPage(page).locator("[data-text-mode]");
async function setMode(page: Page, mode: "rich" | "source"): Promise<void> {
    if ((await modeSwitch(page).getAttribute("data-text-mode")) !== mode) {
        await modeSwitch(page).getByText(mode === "rich" ? "富文本" : "源文字", {exact: true}).click();
    }
    await expect(modeSwitch(page)).toHaveAttribute("data-text-mode", mode);
    if (mode === "source") await expect(textSource(page).locator("[data-code-input-stage=\"ready\"], [data-code-input-fallback]").first()).toBeVisible();
    else await expect(richInput(page)).toBeVisible();
}
/** 源文字输入框里的整篇文字：Monaco 把空格画成不换行空格，换回普通空格再比。 */
const sourceNormalized = (page: Page) => textSource(page).locator(".view-lines").evaluate((element) => (element as HTMLElement).innerText.replaceAll(String.fromCharCode(0xa0), " "));

/** 进到条目的编辑，焦点在富文本里、光标在文末新起的一段。 */
async function editEntry(page: Page, name: string): Promise<void> {
    await openText(page, name);
    await entryPage(page).getByRole("button", {name: "编辑", exact: true}).click();
    await focusRich(page);
    await page.keyboard.press("Control+End");
    await page.keyboard.press("Enter");
}
/** 不留稿，回到阅读视图：有改动时是“放弃”加确认，没改动时是“取消”。 */
async function discardDraft(page: Page): Promise<void> {
    const cancel = entryPage(page).locator("[data-text-cancel]");
    if (await cancel.isVisible()) {
        await cancel.click();
    } else {
        await entryPage(page).locator("[data-text-discard]").click();
        await page.getByRole("alertdialog").getByRole("button", {name: "放弃", exact: true}).click();
    }
    await expect(entryPage(page).locator("[data-entry-text]")).toBeVisible();
    await expect(tabDot(page)).toHaveCount(0);
}
/** 提交，回到阅读视图。 */
async function commitDraft(page: Page): Promise<void> {
    await entryPage(page).getByRole("button", {name: "提交", exact: true}).click();
    await expect(entryPage(page).locator("[data-entry-text]")).toBeVisible();
    await expect(tabDot(page)).toHaveCount(0);
}

/** 富文本里的标签小块（`name`：标签名）。 */
const richTag = (page: Page, name: string) => richInput(page).locator(`[data-entry-chip="tag"][data-chip-tag="${name}"]`);
/** 阅读视图里的标签小块：只认 `data-chip-tag`（整块是一个按钮），不猜它的外壳。 */
const readTag = (page: Page, name: string) => entryPage(page).locator("[data-entry-text]").locator(`[data-chip-tag="${name}"]`);
/** `{` 弹出的列表顶上的搜索框所在的块。 */
const chipMenu = (page: Page) => page.locator("[data-chip-menu]");
/** 小块的属性浮层（传送到 body）：同一时间只开一个。控件按 `data-chip-attr="<属性名>"` 找。 */
const popover = (page: Page) => page.locator("[data-chip-popover]");
const attr = (page: Page, name: string) => popover(page).locator(`[data-chip-attr="${name}"]`);
const applyButton = (page: Page) => popover(page).locator("[data-chip-action=\"apply\"]");
/** 控件现在显示什么：下拉可能是按钮里的字，也可能是搜索框里的值，两种都读。 */
const shownIn = (control: Locator) => control.evaluate((element) => {
    const own = element instanceof HTMLInputElement ? element.value : "";
    return `${element.textContent ?? ""}${own}${[...element.querySelectorAll("input")].map((input) => input.value).join("")}`;
});
/** 焦点在这个控件里（控件本身或它里面的输入框）。 */
const hasFocus = (control: Locator) => control.evaluate((element) => element === document.activeElement || element.contains(document.activeElement));

/** 在属性浮层里给地址属性选字段：候选列表没自己展开时先点控件。`name` 按显示名匹配（候选的文字是“模块 · 字段”）。 */
async function pickField(page: Page, name: string, field: RegExp): Promise<void> {
    const option = page.getByRole("option", {name: field}).first();
    // 点行里的下拉本身：整行的中心可能落在属性名与下拉之间的空隙上。
    if (!(await option.isVisible())) await attr(page, name).getByRole("combobox").click();
    await expect(option).toBeVisible();
    await option.click();
    await expect.poll(() => shownIn(attr(page, name))).toMatch(field);
}
/** 魔力与魔力上限是两个字段：前一个的正则要避开后一个。 */
const MANA = /魔力(?!上限)/u;
const MANA_MAX = /魔力上限/u;

test("插入（author-ui 输出 48）：打 { 列表最后一组是“插件的标签”，选“进度条”直接在光标处开属性浮层、焦点在必填的字段上；没选字段时“应用”不可用并写原因，选了字段才可用；点“应用”才插入，插入后光标在小块后面，接着打的字落在它后面；源文字是规范写法", async ({page}) => {
    await editEntry(page, "星瑕");
    await page.keyboard.type("进度：");
    await expect(richTag(page, "StatBar")).toHaveCount(0);
    await page.keyboard.type("{");
    await expect(chipMenu(page)).toBeVisible();
    await expect(chipMenu(page).locator("input")).toBeFocused();
    await page.keyboard.type("进度");
    const item = page.getByRole("option", {name: /进度条/u}).first();
    await expect(item).toBeVisible();
    await item.click();
    await expect(chipMenu(page)).toHaveCount(0);

    // 不经过字段列表，直接在光标处出属性浮层；还没应用，文档里没有小块。
    await expect(popover(page)).toBeVisible();
    await expect(richTag(page, "StatBar")).toHaveCount(0);
    await expect(attr(page, "of")).toBeVisible();
    await expect.poll(() => hasFocus(attr(page, "of"))).toBe(true);
    // 必填的“读数字段”没选：应用不可用，状态行写原因（`role="status"`，不当成错误）。
    await expect(applyButton(page)).toBeDisabled();
    await expect(popover(page).locator("[data-chip-blocked]")).not.toHaveText("");
    await expect(popover(page).locator("[data-chip-problem]")).toHaveCount(0);

    await pickField(page, "of", MANA);
    await expect(applyButton(page)).toBeEnabled();
    await expect(richTag(page, "StatBar")).toHaveCount(0);
    await applyButton(page).click();
    await expect(popover(page)).toHaveCount(0);
    const bar = richTag(page, "StatBar");
    await expect(bar).toHaveCount(1);
    // 值表回来以前不闪成别的状态：不是“需要插件”，最后落在正常的状态上。
    await expect(bar).not.toHaveAttribute("data-chip-state", "needs-plugin");
    await expect(bar).toHaveAttribute("data-chip-state", /^(?!needs-plugin$|pending$|invalid$|view-missing$)/u);

    // 光标在新小块后面：接着打的字跟在它后面，小块还在。
    await page.keyboard.type("再写");
    await expect(richEditable(page)).toContainText("再写");
    await expect(richTag(page, "StatBar")).toHaveCount(1);
    await setMode(page, "source");
    await expect.poll(() => sourceNormalized(page)).toContain(`进度：<StatBar of="panel.魔力" />再写`);
    await setMode(page, "rich");
    await commitDraft(page);
});

test("插入的另一条入口与取消（author-ui 输出 48）：“插入”菜单里选“进度条”同样在光标处开属性浮层；按 Esc 取消，文档里没有多出小块、焦点回到编辑区，没存下的选择不留", async ({page}) => {
    await editEntry(page, "星瑕");
    const before = await richTag(page, "StatBar").count();
    await entryPage(page).locator("[data-text-insert]").click();
    await expect(page.getByRole("menuitem").first()).toBeVisible();
    // “插入”菜单的最后一项是“插件的标签”，下一级是各个登记的标签。
    const entryItem = page.getByRole("menuitem", {name: /进度条/u}).first();
    await page.getByRole("menuitem", {name: "插件的标签", exact: true}).click();
    await expect(entryItem).toBeVisible();
    await entryItem.click();

    await expect(popover(page)).toBeVisible();
    await expect.poll(() => hasFocus(attr(page, "of"))).toBe(true);
    await expect(applyButton(page)).toBeDisabled();
    await pickField(page, "of", MANA);
    await expect(applyButton(page)).toBeEnabled();
    await page.keyboard.press("Escape");
    await expect(popover(page)).toHaveCount(0);
    await expect(richTag(page, "StatBar")).toHaveCount(before);
    await expect.poll(() => richInput(page).evaluate((element) => element.contains(document.activeElement))).toBe(true);
    await discardDraft(page);
});

test("阅读视图（author-ui 输出 10）：标签小块整个是一个按钮，点开浮层列出它读的字段与值，值是同阅读视图的值按钮", async ({page}) => {
    await openText(page, "星瑕");
    const bar = readTag(page, "StatBar");
    await expect(bar).toHaveCount(1);
    await expect(bar).not.toHaveAttribute("data-chip-state", "needs-plugin");
    // 样本正文里本来就有“魔力”的取值按钮：标签浮层里的值应当与它一致。
    const shown = (await entryPage(page).locator("[data-entry-text] [data-value$=\"|panel.魔力\"]").first().innerText()).trim();
    expect(shown).not.toBe("");

    await bar.click();
    await expect(popover(page)).toBeVisible();
    const mana = popover(page).locator("[data-value$=\"|panel.魔力\"]");
    await expect(mana).toHaveCount(1);
    await expect(mana).toContainText(shown);
    // 点值展开来历（同阅读视图）。
    await mana.click();
    await expect(page.locator("[data-origin-popover]")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(popover(page)).toHaveCount(0);
});

test("改属性（author-ui 输出 48）：点已有的进度条开属性浮层，控件按属性名定位、带着当前的字段；加上限字段并应用，源文字随之变、小块跟着值；提交后阅读视图的浮层列出两个字段", async ({page}) => {
    await editEntry(page, "星瑕");
    const bar = richTag(page, "StatBar");
    await expect(bar).toHaveCount(1);
    await bar.click();
    await expect(popover(page)).toBeVisible();
    await expect.poll(() => shownIn(attr(page, "of"))).toMatch(MANA);
    await expect(attr(page, "max")).toBeVisible();
    // 没有必填缺着，应用可用；上限没选时不写 max。
    await expect(applyButton(page)).toBeEnabled();
    await pickField(page, "max", MANA_MAX);
    // 能应用时在文字框里按回车就应用（浮层是表单，“应用”是提交按钮）。
    await attr(page, "label").locator("input").focus();
    await page.keyboard.press("Enter");
    await expect(popover(page)).toHaveCount(0);
    await expect(bar).toHaveCount(1);
    await expect(bar).toHaveAttribute("data-chip-state", /^(?!needs-plugin$|invalid$|view-missing$)/u);
    await setMode(page, "source");
    await expect.poll(() => sourceNormalized(page)).toContain(`<StatBar of="panel.魔力" max="panel.魔力上限" />`);
    await setMode(page, "rich");
    await commitDraft(page);

    // 读两个字段：浮层里两个值，与正文里同一字段的取值按钮显示的一样。
    const manaShown = (await entryPage(page).locator("[data-entry-text] [data-value$=\"|panel.魔力\"]").first().innerText()).trim();
    const maxShown = (await entryPage(page).locator("[data-entry-text] [data-value$=\"|panel.魔力上限\"]").first().innerText()).trim();
    await readTag(page, "StatBar").click();
    await expect(popover(page)).toBeVisible();
    await expect(popover(page).locator("[data-value$=\"|panel.魔力\"]")).toContainText(manaShown);
    await expect(popover(page).locator("[data-value$=\"|panel.魔力上限\"]")).toContainText(maxShown);
    await page.keyboard.press("Escape");
});

test("需要插件（author-ui 输出 10、48；rendering 输出 19）：样本里存着没登记的 <Gauge />，富文本与阅读视图里是“需要插件”的状态；提交别处的改动时它原样保留", async ({page}) => {
    await openText(page, "仪表员");
    const read = readTag(page, "Gauge");
    await expect(read).toHaveCount(1);
    await expect(read).toHaveAttribute("data-chip-state", "needs-plugin");

    await entryPage(page).getByRole("button", {name: "编辑", exact: true}).click();
    await focusRich(page);
    const rich = richTag(page, "Gauge");
    await expect(rich).toHaveCount(1);
    await expect(rich).toHaveAttribute("data-chip-state", "needs-plugin");
    // 改别处：在文末加一句，提交。
    await page.keyboard.press("Control+End");
    await page.keyboard.type("补一句");
    await commitDraft(page);

    await expect(readTag(page, "Gauge")).toHaveAttribute("data-chip-state", "needs-plugin");
    await expect(entryPage(page).locator("[data-entry-text]")).toContainText("补一句");
    // 存下的整篇里它还是原来的写法。
    await entryPage(page).getByRole("button", {name: "编辑", exact: true}).click();
    await setMode(page, "source");
    await expect.poll(() => sourceNormalized(page)).toContain(`<Gauge of="panel.魔力" />`);
    expect(await sourceNormalized(page)).toContain("补一句");
    await discardDraft(page);
});
