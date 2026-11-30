/**
 * 模块分页按版式画（w00055 t08；docs/specs/canon/author-ui.md 的模块分页与视图标签、docs/specs/canon/tags.md）在真实 Chrome 与生产构建上的验收：
 * 一部空作品里新建人物，看人物分页的默认版式（整块的 `<PersonFacts />` 加“性格、说话方式、背景”三个小标题，各自下面是能就地改的值）、改一个值，
 * 再把只有 `<PersonFacts />` 的一段写进主文字，看它在文字分页里只读；星瑕样本（带剧情，`scripts/canon-sample.ts --plot`）上看形象、数值与剧情三个
 * 模块的默认版式，以及 390 宽时分页不横向滚动。视图标签没有界面时的兜底在 e2e 里造不出，由 dom 测试覆盖。
 * 世界服务、文件服务、存储与项目子进程都是真的；等页面上可观察的变化，不按时长等。
 */

import {execFile} from "node:child_process";
import {randomUUID} from "node:crypto";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {promisify} from "node:util";

import {expect, test} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {PACKAGE_ROOT, startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";
import {selectTab} from "./support/entry-page";

test.describe.configure({mode: "serial"});
// 作者界面在 1280 宽时编辑区不到 640 像素，条目页落到窄版。
test.use({viewport: {width: 1440, height: 900}});

let tmp = "";
let server: ProductServer;

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "canon-layouts");
    const stateRoot = join(tmp, "state");
    // 一部空作品（从“新建人物”起步）与带剧情的星瑕样本。
    const blankDir = join(tmp, "Blank");
    const blankId = randomUUID();
    await mkdir(join(blankDir, ".nbook"), {recursive: true});
    await writeFile(join(blankDir, ".nbook/project.json"), JSON.stringify({schema: 1, id: blankId}));
    const bookDir = join(tmp, "Book");
    const {stdout} = await promisify(execFile)("bun", [join("scripts", "canon-sample.ts"), "--plot", bookDir], {cwd: PACKAGE_ROOT});
    const {projectId} = JSON.parse(stdout) as {projectId: string};
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id: blankId, name: "blank", path: blankDir}, {id: projectId, name: "book", path: bookDir}]}));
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

async function open(page: Page, project: string): Promise<void> {
    await page.goto(new URL(`/?project=${project}`, server.url).href);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
}

const tree = (page: Page) => page.locator("[data-tool-view=\"nbook.canon.entries\"]");
const row = (page: Page, name: string): Locator => page.locator("[data-tree-id]").filter({hasText: new RegExp(`^${name}`, "u")}).first();
const entryPage = (page: Page) => page.locator("[data-entry-page]");
const tab = (page: Page, name: string) => entryPage(page).getByRole("tab", {name: new RegExp(`^${name}`, "u")});
/** 版式（阅读视图）：模块分页与文字分页画出来的块都在它里面。 */
const layoutOf = (page: Page) => entryPage(page).locator("[data-entry-text]");
/** 视图标签单独占一段时画成整块（`div`，不套按钮）：按标签名找。 */
const blockTag = (page: Page, name: string) => layoutOf(page).locator(`.canon-tag--block[data-chip-tag="${name}"]`);
/** 版式里本模块的值（模块自己的分页里是就地改的按钮）与它的编辑卡。 */
const moduleValue = (page: Page, path: string) => layoutOf(page).locator(`[data-module-value="${path}"]`);
const editorOf = (page: Page, path: string) => page.locator(`[data-field-editor="${path}"]`);

async function openEntry(page: Page, name: string): Promise<void> {
    if (!(await row(page, "人物").isVisible())) await tree(page).click();
    const folder = row(page, "人物");
    if ((await folder.getAttribute("aria-expanded")) !== "true") await folder.locator("[data-tree-toggle]").click();
    await row(page, name).click();
    // 空作品没有章，页头没有“在看”：认标题。
    await expect(entryPage(page).locator("h1")).toHaveText(name);
}

/** 元素的上沿在另一个元素的下沿之后：版式里的先后（读起来的顺序）按位置量。 */
async function isBelow(lower: Locator, upper: Locator): Promise<boolean> {
    const [lowerBox, upperBox] = [(await lower.boundingBox())!, (await upper.boundingBox())!];
    return lowerBox.y >= upperBox.y + upperBox.height;
}

/** 视图标签画成整块：是 `div`，自己与祖先里没有按钮（交互的整块卡不能放进按钮）。 */
async function expectBlockNotInButton(block: Locator): Promise<void> {
    await expect(block).toBeVisible();
    expect(await block.evaluate((element) => ({tag: element.tagName, inButton: element.closest("button") !== null}))).toEqual({tag: "DIV", inButton: false});
}

test("人物分页按默认版式画：整块的 PersonFacts 在上（不是按钮），下面依次是“性格”“说话方式”“背景”三个小标题，各自下面是值；空值写字段的提示，点“性格”的值在浮层里改成一句话、保存，值换成新的、浮层收起、焦点回到值上", async ({page}) => {
    await open(page, "blank");
    const empty = page.locator("[data-entries-empty]");
    // 设定视图没显示时点活动栏把它打开（已显示时再点会收起侧栏）。
    if (!(await empty.isVisible())) await tree(page).click();
    await empty.getByRole("button", {name: "新建人物"}).click();
    await page.locator("[data-new-entry] input").first().fill("星瑾");
    await page.getByRole("dialog").getByRole("button", {name: "新建", exact: true}).click();
    await expect(tab(page, "人物")).toHaveAttribute("aria-selected", "true");

    const facts = blockTag(page, "PersonFacts");
    await expectBlockNotInButton(facts);
    // 资料卡是这个整块里的界面（立绘、短资料、现在的状态）；三段文字不在卡里，在版式里。
    await expect(facts.locator("[data-character-card]")).toBeVisible();
    await expect(facts.locator("[data-passage]")).toHaveCount(0);

    // 三个小标题的先后：整块的卡在最上，之后是性格、说话方式、背景，每个标题下面是它的值。
    const headings = layoutOf(page).getByRole("heading");
    await expect(headings).toHaveText(["性格", "说话方式", "背景"]);
    const fields = ["性格", "说话方式", "背景"];
    let upper: Locator = facts;
    for (const field of fields) {
        const heading = layoutOf(page).getByRole("heading", {name: field, exact: true});
        const value = moduleValue(page, `character.${field}`);
        await expect(value).toBeVisible();
        expect(await isBelow(heading, upper), `${field}的标题在上一项的下面`).toBe(true);
        expect(await isBelow(value, heading), `${field}的值在它的标题下面`).toBe(true);
        upper = value;
    }

    // 值是就地改的按钮：读屏名是“改<字段名>：<看得见的字>”，同一个字段 `data-edit` 与 `data-module-value` 同写字段地址；空着的写字段声明里的提示。
    const trait = moduleValue(page, "character.性格");
    await expect(trait).toHaveAttribute("data-edit", "character.性格");
    await expect(page.getByRole("button", {name: "改性格：遇事怎么反应，最在意什么", exact: true})).toBeVisible();
    await expect(trait).toContainText("遇事怎么反应");
    await expect(moduleValue(page, "character.说话方式")).toContainText("口头禅");
    await expect(moduleValue(page, "character.背景")).toContainText("从哪里来");

    // 点值：编辑浮层贴着它开（同原来的人物卡），改成一句话、保存；浮层收起，值换成新的，焦点回到值上。
    await trait.click();
    const editor = editorOf(page, "character.性格");
    await expect(editor.getByRole("textbox")).toBeFocused();
    await editor.getByRole("textbox").fill("嘴硬心软，最怕被人看穿。");
    await editor.getByRole("button", {name: "保存"}).click();
    await expect(editor).toHaveCount(0);
    await expect(trait).toHaveText("嘴硬心软，最怕被人看穿。");
    await expect(trait).toBeFocused();
    // 别的两段没动，仍写提示。
    await expect(moduleValue(page, "character.说话方式")).toContainText("口头禅");
});

test("形象分页是 LookFacts 加“衣柜”小标题下的 Wardrobe，数值分页是 PanelBoard，都是整块（不是按钮）", async ({page}) => {
    await open(page, "book");
    await openEntry(page, "星瑕");
    await selectTab(tab(page, "形象"));
    const look = blockTag(page, "LookFacts");
    await expectBlockNotInButton(look);
    const heading = layoutOf(page).getByRole("heading", {name: "衣柜", exact: true});
    await expect(heading).toBeVisible();
    const wardrobe = blockTag(page, "Wardrobe");
    await expectBlockNotInButton(wardrobe);
    expect(await isBelow(heading, look)).toBe(true);
    expect(await isBelow(wardrobe, heading)).toBe(true);
    // 衣柜里能加一套（专门的界面在整块里照常工作）。
    await expect(wardrobe.locator("[data-outfit-add]")).toBeVisible();

    await selectTab(tab(page, "数值"));
    await expectBlockNotInButton(blockTag(page, "PanelBoard"));
    await expect(blockTag(page, "PanelBoard").locator("[data-card]").first()).toBeVisible();
});

test("剧情的知道什么、目标与态度两个分页：视图标签在上、“字段”小标题、字段表在下，视图里没有字段表；字段表里点“改”开确认条", async ({page}) => {
    await open(page, "book");
    await openEntry(page, "星瑾");
    for (const [name, tag] of [["知道什么", "KnowingBoard"], ["目标与态度", "AttitudeBoard"]] as const) {
        await selectTab(tab(page, name));
        const view = blockTag(page, tag);
        await expectBlockNotInButton(view);
        await expect(view.locator("[data-field-table]")).toHaveCount(0);
        const heading = layoutOf(page).getByRole("heading", {name: "字段", exact: true});
        const table = layoutOf(page).locator("[data-field-table]");
        await expect(heading).toBeVisible();
        await expect(table).toBeVisible();
        expect(await isBelow(heading, view), `${name}：小标题在视图下面`).toBe(true);
        expect(await isBelow(table, heading), `${name}：字段表在小标题下面`).toBe(true);
        // `<Fields>` 同视图标签整块画：字段表不套在标签小块的按钮里，点表里的“改”不会连带打开标签的浮层。
        await expect(layoutOf(page).locator("button:has([data-field-table])")).toHaveCount(0);
    }

    // 字段表是能改的：点“改听过的说法”开确认条，取消关上。
    await selectTab(tab(page, "知道什么"));
    const confirm = entryPage(page).locator("[data-confirm-bar]");
    await expect(confirm).toHaveCount(0);
    await layoutOf(page).locator("[data-field-table]").getByRole("button", {name: "改听过的说法"}).click();
    await expect(confirm).toBeVisible();
    await expect(page.locator("[data-chip-popover]")).toHaveCount(0);
    await confirm.getByRole("button", {name: "取消"}).click();
    await expect(confirm).toHaveCount(0);
});

/** 编辑视图里整篇源文字的输入框（Monaco 进入视野才建：先等它建好再点）。 */
const textSource = (page: Page) => entryPage(page).locator("[data-text-source]");
/** 状态行左区的“富文本 / 源文字”切换（`data-text-mode` 写当前的模式）。 */
const modeSwitch = (page: Page) => entryPage(page).locator("[data-text-mode]");

test("把只有 <PersonFacts /> 的一段写进主文字：文字分页里它是整块的资料卡，值只读——点了不出编辑浮层，原因写“去‘人物’分页改”；回到人物分页同一个值照常能改", async ({page}) => {
    await open(page, "blank");
    await openEntry(page, "星瑾");
    await selectTab(tab(page, "文字"));
    // 新建的人物还没有主文字：入口是“开始写”（有文字时是“编辑”）。
    await entryPage(page).getByRole("button", {name: "开始写"}).click();
    if ((await modeSwitch(page).getAttribute("data-text-mode")) !== "source") await modeSwitch(page).getByText("源文字", {exact: true}).click();
    await expect(modeSwitch(page)).toHaveAttribute("data-text-mode", "source");
    await expect(textSource(page).locator("[data-code-input-stage=\"ready\"]")).toBeVisible();
    await textSource(page).locator(".monaco-editor").click();
    await page.keyboard.press("Control+a");
    await page.keyboard.insertText("<PersonFacts />");
    await entryPage(page).getByRole("button", {name: "提交", exact: true}).click();

    const facts = blockTag(page, "PersonFacts");
    await expectBlockNotInButton(facts);
    await expect(facts.locator("[data-character-card]")).toBeVisible();
    // 值的入口还在，但只读：停用、悬停写原因（它不是这个模块自己的分页）。
    const gender = facts.locator("[data-edit=\"character.性别\"]");
    await expect(gender).toBeVisible();
    await expect(gender).toBeDisabled();
    await expect(gender).toHaveAttribute("title", "去“人物”分页改");
    // 点了也不出编辑浮层：先确认前提（页面上此刻没有编辑器、按钮确实停用），再点，等两帧，还是没有。
    await expect(page.locator("[data-field-editor]")).toHaveCount(0);
    await gender.click({force: true});
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await expect(page.locator("[data-field-editor]")).toHaveCount(0);

    // 人物分页里同一个字段的值能改（编辑器正常出现）：只读的限制来自摆放的位置，不是字段本身。
    await selectTab(tab(page, "人物"));
    await moduleValue(page, "character.性格").click();
    await expect(editorOf(page, "character.性格")).toBeVisible();
    await editorOf(page, "character.性格").getByRole("textbox").press("Escape");
    await expect(editorOf(page, "character.性格")).toHaveCount(0);
});

/**
 * 页面或视图里会横着滚的地方：根自己、它里面 `overflow-x` 是 auto 或 scroll 的元素、它外面最近的那个滚动容器，内容比宽度宽的都算；
 * 再加上整页。空数组是没有（与 canon-author.e2e.ts 的同名函数同一个量法）。横排的分页条放不下时本来就在自己里面横向滚动，不算。
 */
async function horizontalScrolls(root: Locator): Promise<string[]> {
    return root.first().evaluate((element) => {
        const scrolls = (node: Element) => ["auto", "scroll"].includes(getComputedStyle(node).overflowX);
        const candidates = [element, ...element.querySelectorAll("*")].filter((node) => node === element || (scrolls(node) && node.getAttribute("aria-label") !== "条目的分页"));
        for (let up = element.parentElement; up !== null; up = up.parentElement) {
            if (!scrolls(up)) continue;
            candidates.push(up);
            break;
        }
        const wide = candidates.filter((node) => node.scrollWidth > node.clientWidth + 1).map((node) => `${node.tagName.toLowerCase()}.${node.className} ${String(node.scrollWidth)}>${String(node.clientWidth)}`);
        if (document.documentElement.scrollWidth > window.innerWidth + 1) wide.push(`document ${String(document.documentElement.scrollWidth)}>${String(window.innerWidth)}`);
        return wide;
    });
}

test("390 像素宽时人物分页（整块的资料卡加三段）与形象分页都没有横向滚动", async ({page}) => {
    await open(page, "book");
    await openEntry(page, "星瑕");
    await page.setViewportSize({width: 390, height: 844});
    // 窄屏时分页横排在页头下面，名字照写；先看到版式再量。
    for (const name of ["人物", "形象"]) {
        await selectTab(tab(page, name));
        await expect(blockTag(page, name === "人物" ? "PersonFacts" : "LookFacts")).toBeVisible();
        expect(await horizontalScrolls(entryPage(page)), `${name}分页`).toEqual([]);
    }
    await selectTab(tab(page, "人物"));
    await expect(moduleValue(page, "character.性格")).toBeVisible();
    expect(await horizontalScrolls(entryPage(page))).toEqual([]);
    await page.setViewportSize({width: 1440, height: 900});
});
