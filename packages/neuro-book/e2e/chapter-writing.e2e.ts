/**
 * 写作景里写一章的几件高频事，在真实 Chrome 与生产构建上的验收（docs/specs/workbench/editor.md 输出 29 与“章内查找与替换”、
 * docs/specs/canon/author-ui.md 的“章节目录”、docs/specs/stats/local.md 输出 8、docs/specs/workbench/quick-open.md）：
 * 点开一章马上打字不丢字；落盘后今日字数、目录字数与统计页跟着走，不用刷新页面；查找与替换；目录与资源管理器同步；
 * 命令面板不露给 Agent 看的英文说明。样本同 chapter-outline-edit；每个用例写不同的章，互不依赖。
 */

import {execFile} from "node:child_process";
import {mkdir, readdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {promisify} from "node:util";

import {expect, test} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {enterIdeMode, PACKAGE_ROOT, startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";

test.use({viewport: {width: 1440, height: 900}});

let tmp = "";
let binder = "";
let server: ProductServer;

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "chapter-writing");
    const projectDir = join(tmp, "Book");
    const stateRoot = join(tmp, "state");
    const {stdout} = await promisify(execFile)("bun", [join("scripts", "canon-sample.ts"), "--plot", projectDir], {cwd: PACKAGE_ROOT});
    const {projectId} = JSON.parse(stdout) as {projectId: string};
    binder = join(projectDir, "manuscripts.binder");
    await writeFile(join(binder, "00004-旧账.md"), "灯塔亮了。\n\n他望着灯塔，灯塔也望着他。\n");
    await writeFile(join(binder, "00005-归途.md"), "车开了。\n");
    await writeFile(join(binder, "00006-夜雨.md"), "雨一直下。\n");
    await writeFile(join(binder, "binder.xml"), "<binder nextId=\"7\">\n<group title=\"卷一 入学\"><chapter id=\"1\"/><chapter id=\"2\"/><chapter id=\"3\"/></group>\n<group title=\"卷二 回家\"><chapter id=\"4\"/><chapter id=\"5\"/><chapter id=\"6\"/></group>\n</binder>\n");
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id: projectId, name: "book", path: projectDir}]}));
    server = await startProductServer(stateRoot);
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const outline = (page: Page): Locator => page.locator("[data-chapters-view]");
const chapter = (page: Page, id: string): Locator => outline(page).locator(`[data-chapter="${id}"]`);
const editor = (page: Page): Locator => page.locator("[data-editor-control=\"markdown\"] .ProseMirror:visible");
const activeTab = (page: Page): Locator => page.locator("[data-editor-tab][aria-selected=\"true\"] [data-editor-tab-label]");
const text = (file: string): Promise<string> => readFile(join(binder, file), "utf8");

async function open(page: Page): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-mode-ready", "true");
    await expect(chapter(page, "1")).toBeVisible();
}

test("点开没打开过的一章马上打字：正文到了以后先敲的字还在，保存进文件", async ({page}) => {
    await open(page);
    await chapter(page, "6").click();
    // 不等正文：点完就敲。
    await page.keyboard.type("先敲的字。");
    await expect(editor(page)).toContainText("雨一直下。");
    await expect(editor(page)).toContainText("先敲的字。");
    await page.keyboard.press("Control+s");
    await expect.poll(() => text("00006-夜雨.md")).toMatch(/先敲的字。/u);
    expect(await text("00006-夜雨.md")).toContain("雨一直下。");
});

test("Ctrl+S 之后今日字数、目录字数与脏点跟着变；开着的统计页也变，都不刷新页面", async ({page}) => {
    await open(page);
    const today = page.locator("[data-chapters-today]");
    await expect(today).toHaveText(/今日/u);
    const added = async (): Promise<number> => Number(/-?\d+/u.exec((await today.innerText()).replaceAll(",", "").replace("−", "-"))![0]);
    const before = await added();
    await chapter(page, "5").click();
    await expect(editor(page)).toContainText("车开了。");
    await editor(page).click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("窗外是一片麦田。");
    await expect(page.locator("[data-editor-tab][aria-selected=\"true\"]")).toHaveAttribute("data-editor-tab-dirty", "");
    await page.keyboard.press("Control+s");
    await expect(page.locator("[data-editor-tab][aria-selected=\"true\"]")).not.toHaveAttribute("data-editor-tab-dirty", "");
    await expect(chapter(page, "5")).toContainText("10");
    await expect.poll(added).toBe(before + 7);

    await page.keyboard.press("Control+Shift+P");
    await page.keyboard.type("打开统计");
    await page.keyboard.press("Enter");
    const figure = page.locator("[data-stats-figure='today']");
    await expect(figure).toHaveText(`+${String(before + 7)} 字`);
    await page.locator("[data-editor-tab]").filter({hasText: "归途"}).click();
    await editor(page).click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("风很大。");
    await page.keyboard.press("Control+s");
    await page.locator("[data-editor-tab]").filter({hasText: "统计"}).click();
    await expect(figure).toHaveText(`+${String(before + 10)} 字`);
});

test("章内查找与替换：Ctrl+F 高亮并报第几处，上一处下一处绕回；Ctrl+H 替换一处、全部替换，一次撤销全部还原；Escape 关闭、焦点回正文", async ({page}) => {
    await open(page);
    await chapter(page, "4").click();
    await expect(editor(page)).toContainText("灯塔亮了。");
    await editor(page).click();
    await page.keyboard.press("Control+Home");
    await page.keyboard.press("Control+f");
    const bar = page.locator("[data-markdown-find]");
    await expect(bar).toBeVisible();
    await page.keyboard.type("灯塔");
    const status = bar.locator("[data-markdown-find-status]");
    await expect(status).toHaveText(/1\D+3/u);
    await expect(editor(page).locator(".nb-markdown-find-current")).toHaveCount(1);
    await bar.locator("[data-markdown-find-previous]").click();
    await expect(status).toHaveText(/3\D+3/u);
    await bar.locator("[data-markdown-find-next]").click();
    await expect(status).toHaveText(/1\D+3/u);

    await page.keyboard.press("Control+h");
    await bar.locator("[data-markdown-find-field=\"replacement\"] input, input[data-markdown-find-field=\"replacement\"]").fill("望楼");
    await bar.locator("[data-markdown-find-replace]").click();
    await expect(editor(page)).toContainText("望楼亮了。");
    await expect(status).toHaveText(/\D2$|2\D*$/u);
    await bar.locator("[data-markdown-find-replace-all]").click();
    await expect(editor(page)).toContainText("他望着望楼，望楼也望着他。");
    await page.keyboard.press("Escape");
    await expect(bar).toHaveCount(0);
    await expect(editor(page)).toBeFocused();
    await page.keyboard.press("Control+z");
    await expect(editor(page)).toContainText("他望着灯塔，灯塔也望着他。");
    await expect(editor(page)).toContainText("望楼亮了。");
    await page.keyboard.press("Control+s");
    await expect.poll(() => text("00004-旧账.md")).toContain("望楼亮了。");
});

test("命令面板里搜“查找”“替换”：都搜得到，执行后查找框打开、焦点在里面；面板开着时 Ctrl+F 不隔着面板打开查找框；设置窗口上打开的面板里没有它们", async ({page}) => {
    await open(page);
    await chapter(page, "5").click();
    await expect(editor(page)).toContainText("车开了。");
    await editor(page).click();
    const bar = page.locator("[data-markdown-find]");
    const field = (name: string): Locator => bar.locator(`[data-markdown-find-field="${name}"] input, input[data-markdown-find-field="${name}"]`);
    const palette = page.locator("[data-workbench-palette]");
    // 按读屏名开头认：标题里命中的几个字单独标亮，“在全书中查找”里也有一段正好是“查找”。
    const option = (name: string): Locator => palette.getByRole("option", {name: new RegExp(`^${name}(\\s|$)`, "u")});
    const search = async (name: string): Promise<void> => {
        await page.keyboard.press("Control+Shift+P");
        await expect(palette.locator("[role=\"option\"]").first()).toBeVisible();
        await page.keyboard.type(name);
    };

    await search("查找");
    await expect(option("查找")).toBeVisible();
    await page.keyboard.press("Control+f");
    await page.keyboard.press("Control+h");
    // 没被隔着面板执行：等一次往返之后仍然只有面板，字还敲在面板里。
    await page.keyboard.press("Backspace");
    await page.keyboard.type("找");
    await expect(palette.getByRole("combobox")).toHaveValue(/查找$/u);
    await expect(bar).toHaveCount(0);
    await option("查找").click();
    await expect(palette).toHaveCount(0);
    await expect(field("query")).toBeFocused();
    await page.keyboard.type("车");
    await expect(bar.locator("[data-markdown-find-status]")).toHaveText(/1\D+1/u);
    await page.keyboard.press("Escape");
    await expect(bar).toHaveCount(0);
    await expect(editor(page)).toBeFocused();

    await search("替换");
    await expect(option("替换")).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(palette).toHaveCount(0);
    await expect(field("replacement")).toBeVisible();
    await expect(bar.locator("input:focus")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(bar).toHaveCount(0);

    await page.keyboard.press("Control+,");
    const settings = page.locator("[role=\"dialog\"]").first();
    await expect(settings).toBeVisible();
    await expect(settings.locator(":focus")).toHaveCount(1);
    await search("查找");
    await expect(option("查找")).toHaveCount(0);
});

test("查找框里撤销替换：Ctrl+Z 一次撤一处，撤完再按不动正文，也不清掉填好的字；又打了字以后撤的是框里的字", async ({page}) => {
    await open(page);
    await chapter(page, "6").click();
    await expect(editor(page)).toContainText("雨一直下。");
    await editor(page).click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("雨停了，雨又来。");
    await page.keyboard.press("Control+h");
    const bar = page.locator("[data-markdown-find]");
    const field = (name: string): Locator => bar.locator(`[data-markdown-find-field="${name}"] input, input[data-markdown-find-field="${name}"]`);
    await field("query").click();
    await page.keyboard.type("雨");
    await field("replacement").click();
    await page.keyboard.type("雪");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await expect(editor(page)).toContainText("雪一直下。雪停了，雨又来。");
    await page.keyboard.press("Control+z");
    await expect(editor(page)).toContainText("雪一直下。雨停了，雨又来。");
    await page.keyboard.press("Control+z");
    await expect(editor(page)).toContainText("雨一直下。雨停了，雨又来。");
    for (let again = 0; again < 3; again += 1) await page.keyboard.press("Control+z");
    await expect(field("replacement")).toHaveValue("雪");
    await expect(field("query")).toHaveValue("雨");
    await expect(editor(page)).toContainText("雨一直下。雨停了，雨又来。");

    await page.keyboard.type("花");
    await expect(field("replacement")).toHaveValue("雪花");
    await page.keyboard.press("Control+z");
    await expect(field("replacement")).not.toHaveValue("雪花");
    await expect(editor(page)).toContainText("雨一直下。雨停了，雨又来。");
});

test("在资源管理器里往活页夹新建一章：清单与目录都有它，标签写章名；IDE 与场景来回切，活动标签都是它", async ({page}) => {
    await open(page);
    await enterIdeMode(page);
    await page.locator("[data-explorer-row=\"project://manuscripts.binder\"]").click({button: "right"});
    await page.getByRole("menuitem", {name: /^新建文件(?!夹)/u}).click();
    const input = page.locator("[data-explorer-edit] input");
    await expect(input).toBeFocused();
    await input.fill("夜航.md");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await readdir(binder)).filter((name) => name.endsWith("-夜航.md"))).toHaveLength(1);
    const id = String(Number.parseInt((await readdir(binder)).find((name) => name.endsWith("-夜航.md"))!, 10));
    await expect.poll(() => text("binder.xml")).toContain(`id="${id}"`);
    const row = page.locator(`[data-explorer-row="project://manuscripts.binder/${id.padStart(5, "0")}-夜航.md"]`);
    await row.dblclick();
    await expect(activeTab(page)).toHaveText("夜航");

    await page.locator("[data-titlebar-mode-switch] [data-value=\"scene\"]").click();
    await expect(chapter(page, id)).toContainText("夜航");
    await expect(activeTab(page)).toHaveText("夜航");
    await chapter(page, "2").click();
    await expect(activeTab(page)).toHaveText("用钱说话");
    await enterIdeMode(page);
    await expect(activeTab(page)).toHaveText("用钱说话");
});

test("命令面板：候选不露英文说明；搜“新建章节”得到它，执行后目录多一章；卷名查非法字符与重名", async ({page}) => {
    await open(page);
    const before = (await readdir(binder)).length;
    await page.keyboard.press("Control+Shift+P");
    const options = page.locator("[role=\"option\"]");
    await expect(options.first()).toBeVisible();
    // 作者界面是中文：任何一条候选里都没有三个以上连着的英文词。
    expect((await options.allInnerTexts()).filter((label) => /[A-Za-z]+ [a-z]+ [a-z]+/u.test(label))).toEqual([]);
    await page.keyboard.type("新建章节");
    await expect(options.first()).toContainText("新建章节");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await readdir(binder)).length).toBe(before + 1);

    await page.locator("[data-chapters-create]").click();
    await page.getByRole("menuitem", {name: "新建卷"}).click();
    const name = outline(page).locator("[data-outline-name]");
    const error = outline(page).locator("[data-outline-name-error]");
    await name.fill("<script>alert(1)</script>");
    await page.keyboard.press("Enter");
    await expect(error).toHaveText(/不能有/u);
    await name.fill("卷一 入学");
    await page.keyboard.press("Enter");
    await expect(error).toBeVisible();
    await expect(error).not.toHaveText(/不能有/u);
    await name.fill("长".repeat(100));
    await page.keyboard.press("Enter");
    await expect(error).toHaveText(/太长/u);
});
