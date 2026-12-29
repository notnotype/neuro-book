/**
 * 在章节目录里改章与卷（docs/specs/canon/author-ui.md 输出 62、验收 24）在真实 Chrome 与生产构建上的验收：新建、改名、拖动、删除，
 * 以及编辑器里开着的那一章跟着走、IDE 模式的章节编排与活页夹清单里是同一个次序。样本是 `scripts/canon-sample.ts --plot` 的作品，
 * 另写一份两卷的清单；用例共用一部作品、按顺序跑，前面的改动后面看得到。等可观察的变化，不按时长等。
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

test.describe.configure({mode: "serial"});
test.use({viewport: {width: 1440, height: 900}});

let tmp = "";
let binder = "";
let server: ProductServer;

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "chapter-outline-edit");
    const projectDir = join(tmp, "Book");
    const stateRoot = join(tmp, "state");
    const {stdout} = await promisify(execFile)("bun", [join("scripts", "canon-sample.ts"), "--plot", projectDir], {cwd: PACKAGE_ROOT});
    const {projectId} = JSON.parse(stdout) as {projectId: string};
    binder = join(projectDir, "manuscripts.binder");
    await writeFile(join(binder, "00004-旧账.md"), "旧账要一笔一笔算。\n");
    await writeFile(join(binder, "00005-归途.md"), "车开了。\n");
    await writeFile(join(binder, "binder.xml"), [
        "<binder nextId=\"6\">",
        "<group title=\"卷一 入学\"><chapter id=\"1\"/><chapter id=\"2\"/><chapter id=\"3\"/></group>",
        "<group title=\"卷二 回家\"><chapter id=\"4\"/><chapter id=\"5\"/></group>",
        "</binder>",
        "",
    ].join("\n"));
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id: projectId, name: "book", path: projectDir}]}));
    server = await startProductServer(stateRoot);
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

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

const outline = (page: Page): Locator => page.locator("[data-chapters-view]");
const chapter = (page: Page, id: string): Locator => outline(page).locator(`[data-chapter="${id}"]`);
const volume = (page: Page, title: string): Locator => outline(page).locator(`[data-group="${title}"]`);
const nameInput = (page: Page): Locator => outline(page).locator("[data-outline-name]");
const live = (page: Page): Locator => page.locator("[data-tree-drop-live]");
const ghost = (page: Page): Locator => page.locator("[data-tree-drag-ghost]");
const activeTab = (page: Page): Locator => page.locator("[data-editor-tab][aria-selected=\"true\"] [data-editor-tab-label]");
/** 目录从上到下的行：卷写卷名，章写 id。 */
const rows = async (page: Page): Promise<string[]> => outline(page).locator("[role=treeitem]").evaluateAll((items) => items.map((item) => item.getAttribute("data-group") ?? item.getAttribute("data-chapter") ?? ""));
/** 清单里的次序，写法同 `rows`。 */
const listed = async (): Promise<string[]> => [...(await readFile(join(binder, "binder.xml"), "utf8")).matchAll(/<group title="([^"]*)"|<chapter id="(\d+)"/gu)].map((match) => match[1] ?? match[2] ?? "");
/** 目录与清单都是这个次序。 */
async function expectOrder(page: Page, order: readonly string[]): Promise<void> {
    await expect.poll(() => rows(page)).toEqual(order);
    await expect.poll(listed).toEqual(order);
}

async function open(page: Page): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-mode-ready", "true");
    await expect(chapter(page, "1")).toBeVisible();
    // 剧情插件的来源登记以后才有“新建”；它画在面板头上，不在目录的元素里。
    await expect(page.locator("[data-chapters-create]")).toBeEnabled();
}

/** 按住 `from` 拖到 `to` 的 `offset`（相对行高）处，不松手。 */
async function dragOver(page: Page, from: Locator, to: Locator, offset: number): Promise<void> {
    const start = (await from.boundingBox())!;
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2 + 10, {steps: 3});
    const box = (await to.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * offset, {steps: 6});
}

test("新建：卷头右键在卷里建章，起名后写进清单、正文打开；头上的“新建”建卷；Escape 放弃不留东西", async ({page}) => {
    await open(page);
    await volume(page, "卷二 回家").click({button: "right"});
    await page.getByRole("menuitem", {name: "在卷里新建章"}).click();
    await expect(nameInput(page)).toBeFocused();
    await page.keyboard.type("临时起意");
    await page.keyboard.press("Enter");
    await expectOrder(page, ["卷一 入学", "1", "2", "3", "卷二 回家", "4", "5", "6"]);
    await expect(chapter(page, "6")).toContainText("临时起意");
    await expect(activeTab(page)).toHaveText("临时起意");
    expect(await readdir(binder)).toContain("00006-临时起意.md");

    await page.locator("[data-chapters-create]").click();
    await page.getByRole("menuitem", {name: "新建卷"}).click();
    await expect(nameInput(page)).toBeFocused();
    await page.keyboard.type("卷三 远行");
    await page.keyboard.press("Enter");
    await expectOrder(page, ["卷一 入学", "1", "2", "3", "卷二 回家", "4", "5", "6", "卷三 远行"]);

    await chapter(page, "1").click({button: "right"});
    await page.getByRole("menuitem", {name: "在后面新建章"}).click();
    await expect(nameInput(page)).toBeFocused();
    await page.keyboard.type("不要了");
    await page.keyboard.press("Escape");
    await expect(nameInput(page)).toHaveCount(0);
    expect(await listed()).toEqual(["卷一 入学", "1", "2", "3", "卷二 回家", "4", "5", "6", "卷三 远行"]);
});

test("改名：F2 就地改；写不进文件名的字符说明原因；没保存的字跟到新文件，标签跟着改；卷名也能改", async ({page}) => {
    await open(page);
    await chapter(page, "4").click();
    await expect(activeTab(page)).toHaveText("旧账");
    const editor = page.locator('[data-editor-control="markdown"] .ProseMirror');
    await editor.click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("还差一百块。");
    await expect(editor).toContainText("还差一百块。");

    await chapter(page, "4").click();
    await page.keyboard.press("F2");
    await expect(nameInput(page)).toHaveValue("旧账");
    await nameInput(page).fill("新账/旧账");
    await page.keyboard.press("Enter");
    await expect(outline(page).locator("[data-outline-name-error]")).toHaveText("名字里不能有 \\ / : * ? \" < > |");
    await nameInput(page).fill("新账");
    await page.keyboard.press("Enter");
    await expect(nameInput(page)).toHaveCount(0);
    await expect(chapter(page, "4")).toContainText("新账");
    await expect(activeTab(page)).toHaveText("新账");
    await expect.poll(() => readdir(binder)).toContain("00004-新账.md");
    expect(await readdir(binder)).not.toContain("00004-旧账.md");
    expect(await readFile(join(binder, "00004-新账.md"), "utf8")).toContain("还差一百块。");

    // 改名以后接着写，存进的是新文件，旧文件不会又冒出来。
    await editor.click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("下月还。");
    await page.keyboard.press("Control+s");
    await expect.poll(() => readFile(join(binder, "00004-新账.md"), "utf8")).toContain("下月还。");
    expect(await readdir(binder)).not.toContain("00004-旧账.md");

    await volume(page, "卷三 远行").click({button: "right"});
    await page.getByRole("menuitem", {name: "重命名"}).click();
    await nameInput(page).fill("卷三 出海");
    await page.keyboard.press("Enter");
    await expectOrder(page, ["卷一 入学", "1", "2", "3", "卷二 回家", "4", "5", "6", "卷三 出海"]);
});

test("拖动：同卷里排、挪到别的卷的两章之间、放进空卷、卷换次序；Escape 取消；只按一下照样打开；IDE 的章节编排是同一个次序", async ({page}) => {
    await open(page);
    await dragOver(page, chapter(page, "1"), chapter(page, "2"), 0.8);
    await expect(live(page)).toHaveText(/后面$/u);
    await expect(ghost(page)).toBeVisible();
    await expect(outline(page).locator("[data-outline-drop] > *")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(ghost(page)).toHaveCount(0);
    await page.mouse.up();
    expect(await listed()).toEqual(["卷一 入学", "1", "2", "3", "卷二 回家", "4", "5", "6", "卷三 出海"]);

    await dragOver(page, chapter(page, "1"), chapter(page, "2"), 0.8);
    await expect(live(page)).toHaveText(/后面$/u);
    await page.mouse.up();
    await expectOrder(page, ["卷一 入学", "2", "1", "3", "卷二 回家", "4", "5", "6", "卷三 出海"]);

    await dragOver(page, chapter(page, "3"), chapter(page, "5"), 0.2);
    await expect(live(page)).toHaveText("放在 归途 前面");
    await page.mouse.up();
    await expectOrder(page, ["卷一 入学", "2", "1", "卷二 回家", "4", "3", "5", "6", "卷三 出海"]);

    await dragOver(page, chapter(page, "6"), volume(page, "卷三 出海"), 0.5);
    await expect(live(page)).toHaveText("移到 卷三 出海");
    await page.mouse.up();
    await expectOrder(page, ["卷一 入学", "2", "1", "卷二 回家", "4", "3", "5", "卷三 出海", "6"]);

    await dragOver(page, volume(page, "卷三 出海"), volume(page, "卷一 入学"), 0.2);
    await expect(live(page)).toHaveText("放在 卷一 入学 前面");
    await page.mouse.up();
    const order = ["卷三 出海", "6", "卷一 入学", "2", "1", "卷二 回家", "4", "3", "5"];
    await expectOrder(page, order);

    await chapter(page, "5").click();
    await expect(activeTab(page)).toHaveText("归途");
    expect(await listed()).toEqual(order);

    // 刷新后不变；切到 IDE 模式，章节编排也是这个次序（编辑区窄时自动纵排，一章一段；宽时一章一列）。
    await page.reload();
    await expectOrder(page, order);
    await enterIdeMode(page);
    const nav = page.locator("[data-sidebar-items]");
    if (!(await nav.isVisible())) await page.locator("[data-tool-view=\"nbook.canon.entries\"]").click();
    await nav.getByRole("button", {name: "章节编排", exact: true}).click();
    await expect(page.locator("[data-story-beat-arrange]")).toHaveAttribute("data-ba-ready", "true", {timeout: 15_000});
    await expect.poll(() => page.locator("[data-ba-chapter-col], [data-ba-v-chapter]").evaluateAll((columns) => columns.map((column) => column.getAttribute("data-ba-chapter-col") ?? column.getAttribute("data-ba-v-chapter")))).toEqual(order.filter((id) => /^\d+$/u.test(id)));
});

test("删除：有正文的章不删并写原因；删掉开着的空章，标签关掉、打开相邻的一章；空卷能删", async ({page}) => {
    await open(page);
    await chapter(page, "5").click();
    await expect(activeTab(page)).toHaveText("归途");
    // 点开一章焦点就去正文；再点一下，它已经是当前章，焦点留在目录，Delete 归目录管。
    await expect(page.locator("[data-editor-group-active] [data-editor-prose]")).toBeFocused();
    await chapter(page, "5").click();
    await page.keyboard.press("Delete");
    await expect(page.locator("[data-notification-stack]")).toContainText("这一章已有正文");
    await expect(page.getByRole("alertdialog")).toHaveCount(0);

    await chapter(page, "6").click();
    await expect(activeTab(page)).toHaveText("临时起意");
    await chapter(page, "6").click({button: "right"});
    await page.getByRole("menuitem", {name: "删除"}).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("删除“临时起意”？");
    await dialog.getByRole("button", {name: "删除"}).click();
    await expect(dialog).toHaveCount(0);
    await expectOrder(page, ["卷三 出海", "卷一 入学", "2", "1", "卷二 回家", "4", "3", "5"]);
    await expect(page.locator("[data-editor-tab]").filter({hasText: "临时起意"})).toHaveCount(0);
    await expect(activeTab(page)).toHaveText("用钱说话");
    await expect(outline(page).locator("[data-chapter][aria-current=\"true\"]")).toHaveAttribute("data-chapter", "2");
    expect((await readdir(binder)).filter((name) => name.startsWith("00006"))).toEqual([]);

    await volume(page, "卷三 出海").click({button: "right"});
    await page.getByRole("menuitem", {name: "删除"}).click();
    await dialog.getByRole("button", {name: "删除"}).click();
    await expectOrder(page, ["卷一 入学", "2", "1", "卷二 回家", "4", "3", "5"]);
});

test("多选挪章与单步撤销：正交双态不切当前章，多源拖拽显示“移动 N 章”保阅读序，批量“移到”与目录 Ctrl+Z 一步恢复且不误撤正文", async ({page}) => {
    await open(page);
    const baseline = ["卷一 入学", "2", "1", "卷二 回家", "4", "3", "5"];
    await expectOrder(page, baseline);

    // 打开第 2 章并在正文敲入未保存的新句子，验证后续多选与目录 Ctrl+Z 绝不干扰或误撤正文
    await chapter(page, "2").click();
    await expect(activeTab(page)).toHaveText("用钱说话");
    await expect(chapter(page, "2")).toHaveAttribute("aria-current", "true");
    await expect(chapter(page, "2")).toHaveAttribute("aria-selected", "false");

    const editor = page.locator('[data-editor-control="markdown"] .ProseMirror');
    await editor.click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("这句正在写的正文绝不被目录撤销吃掉。");
    await expect(editor).toContainText("这句正在写的正文绝不被目录撤销吃掉。");

    // 1. 倒序跨卷 Control 点选第 5 章、第 1 章：右侧编辑器仍停在第 2 章
    await chapter(page, "5").click({modifiers: ["Control"]});
    await chapter(page, "1").click({modifiers: ["Control"]});
    await expect(activeTab(page)).toHaveText("用钱说话");
    await expect(chapter(page, "2")).toHaveAttribute("aria-current", "true");
    await expect(chapter(page, "2")).toHaveAttribute("aria-selected", "false");
    await expect(chapter(page, "1")).toHaveAttribute("aria-selected", "true");
    await expect(chapter(page, "5")).toHaveAttribute("aria-selected", "true");

    // 按住已选的第 5 章拖到第 4 章上半边：拖影显示“移动 2 章”，放下后按原阅读相对序 [1, 5] 排在 4 前面
    await dragOver(page, chapter(page, "5"), chapter(page, "4"), 0.2);
    await expect(ghost(page)).toContainText("移动 2 章");
    await expect(live(page)).toHaveText("放在 新账 前面");
    await page.mouse.up();
    await expectOrder(page, ["卷一 入学", "2", "卷二 回家", "1", "5", "4", "3"]);

    // 目录聚焦态按一次 Control+Z：一步整体恢复两章原位，且右侧编辑器未保存正文完好无损
    await outline(page).locator("[role=tree]").focus();
    await page.keyboard.press("Control+z");
    await expectOrder(page, baseline);
    await expect(editor).toContainText("这句正在写的正文绝不被目录撤销吃掉。");

    // 2. Shift 跨卷范围连选（从第 1 章 Shift 点到第 4 章，自动跳过中间的「卷二 回家」卷头）+ 右键批量「移动 2 章到 ▸ 卷一 入学」
    await page.keyboard.press("Escape");
    await chapter(page, "1").click({modifiers: ["Control"]});
    await chapter(page, "4").click({modifiers: ["Shift"]});
    await expect(volume(page, "卷二 回家")).toHaveAttribute("aria-selected", "false");
    await expect(chapter(page, "1")).toHaveAttribute("aria-selected", "true");
    await expect(chapter(page, "4")).toHaveAttribute("aria-selected", "true");

    await chapter(page, "4").click({button: "right"});
    await page.getByRole("menuitem", {name: "移动 2 章到"}).hover();
    await page.getByRole("menuitem", {name: "卷一 入学"}).click();
    await expectOrder(page, ["卷一 入学", "2", "1", "4", "卷二 回家", "3", "5"]);

    // 再按一次 Control+Z 单步恢复，再按 Control+Shift+Z 单步重做，最后恢复基线
    await outline(page).locator("[role=tree]").focus();
    await page.keyboard.press("Control+z");
    await expectOrder(page, baseline);
    await page.keyboard.press("Control+Shift+Z");
    await expectOrder(page, ["卷一 入学", "2", "1", "4", "卷二 回家", "3", "5"]);
    await page.keyboard.press("Control+z");
    await expectOrder(page, baseline);
    await expect(editor).toContainText("这句正在写的正文绝不被目录撤销吃掉。");
});
