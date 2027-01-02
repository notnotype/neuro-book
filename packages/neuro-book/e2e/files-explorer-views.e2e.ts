/**
 * 资源管理器的四个视图在真实 Chrome 中的验收（docs/specs/workbench/files-explorer.md）：生产构建的后端与前端，
 * 项目 `book` 先登记好，状态根里放着一个用户 Skill 与一个用户表情包。这里测分节的缺省样子、各视图列什么、
 * 以及选择、键盘、命令、确认框与全部收起按视图走。会话视图自己的行为在 files-explorer-sessions.e2e.ts，要 Agent 回合的在 files-explorer.e2e.ts。
 *
 * 每个用例是新的浏览器上下文，也就是新的客户端身份：布局与展开记录都从缺省开始。
 */

import {randomUUID} from "node:crypto";
import {lstat, mkdir, rm, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";
import {DatabaseSync} from "node:sqlite";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {findTab, removeTab, validateLayoutDoc} from "@notnotype/nb-workbench-layout";
import type {LayoutDoc} from "@notnotype/nb-workbench-layout";

import {CLIENT_IDENTITY_KEY} from "nbook/web/host/client-identity";

import {enterIdeMode, startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";
import {collapseAllButton, EXPLORER_VIEWS, expandRow, expandSection, explorerRow, rootsOf, sectionFold, sectionTitle, selectedIn, viewHead, viewRoot, viewTree, widenSidebar} from "./support/explorer";
import type {ExplorerView} from "./support/explorer";
import {sessionsEmpty} from "./support/sessions-view";

/** 1×1 的 PNG：取图路由按字节判类型。 */
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

const VIEWS = Object.keys(EXPLORER_VIEWS) as ExplorerView[];

let tmp = "";
let projectDir = "";
let server: ProductServer;

test.use({viewport: {width: 1440, height: 1100}});

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "files-explorer-views");
    projectDir = join(tmp, "Book");
    const stateRoot = join(tmp, "state");
    const id = randomUUID();
    const files: Record<string, string> = {
        [join(projectDir, ".nbook/project.json")]: JSON.stringify({schema: 1, id}),
        [join(projectDir, "a.md")]: "甲",
        [join(projectDir, "doomed.md")]: "删",
        [join(projectDir, "dir/x.md")]: "X",
        [join(stateRoot, "user/skills/style-guide/SKILL.md")]: "---\nname: style-guide\ndescription: 文风说明\n---\n\n改写时用第一人称。\n",
        [join(stateRoot, "user/stickers/mine/stickers.json")]: JSON.stringify({title: "我的表情", stickers: [{name: "开心", file: "happy.png", common: true}]}),
        [join(stateRoot, "projects.json")]: JSON.stringify({schema: 1, projects: [{id, name: "book", path: projectDir}]}),
    };
    for (const [path, text] of Object.entries(files)) {
        await mkdir(dirname(path), {recursive: true});
        await writeFile(path, text);
    }
    await writeFile(join(stateRoot, "user/stickers/mine/happy.png"), PIXEL);
    server = await startProductServer(stateRoot);
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

async function ready(page: Page): Promise<void> {
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await expect(viewTree(page, "files")).toBeVisible();
}

async function open(page: Page): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await ready(page);
}

/** 点中一行：焦点在它所在视图的树上。 */
async function pick(page: Page, view: ExplorerView, address: string): Promise<void> {
    await explorerRow(page, address).click();
    await expect(explorerRow(page, address)).toHaveAttribute("aria-selected", "true");
    await expect(viewTree(page, view)).toBeFocused();
}

const exists = (path: string): Promise<boolean> => lstat(path).then(() => true, () => false);

/** 缺省的四个分节：从上到下同一列，名字对，文件与会话展开（正文高度约 3 : 2），另两个收起。 */
async function expectDefaultSections(page: Page): Promise<void> {
    for (const view of VIEWS) {
        await expect(sectionTitle(page, view)).toHaveAccessibleName(EXPLORER_VIEWS[view].title);
        await expect(sectionFold(page, view)).toHaveAttribute("aria-expanded", String(view === "files" || view === "sessions"));
    }
    const titles = () => page.locator("[data-panel-head] [data-panel-tab^=\"view:nbook.explorer\"]").evaluateAll((nodes) => nodes
        .map((node) => ({id: node.getAttribute("data-panel-tab"), box: node.getBoundingClientRect()}))
        .sort((a, b) => a.box.top - b.box.top)
        .map((entry) => entry.id));
    // 四节的展开标记在同一条竖线上：“会话”的标记是单独的按钮，别的在标题按钮里，所以比中线，不比按钮的左缘。
    const markers = () => page.locator("[data-panel-head]:has([data-panel-tab^=\"view:nbook.explorer\"]) [data-panel-fold]").evaluateAll((nodes) => nodes
        .map((node) => node.getBoundingClientRect())
        .map((box) => Math.round(box.left + box.width / 2)));
    await expect.poll(titles).toEqual(VIEWS.map((view) => `view:${EXPLORER_VIEWS[view].id}`));
    const lines = await markers();
    expect(lines).toHaveLength(VIEWS.length);
    expect(new Set(lines).size).toBe(1);
    const heightOf = async (view: ExplorerView): Promise<number> => (await page.locator(`[data-content="view:${EXPLORER_VIEWS[view].id}"]`).boundingBox())?.height ?? 0;
    const ratio = async (): Promise<number> => {
        const sessions = await heightOf("sessions");
        return sessions === 0 ? 0 : await heightOf("files") / sessions;
    };
    // 分的是分节高度，正文要扣掉各自的头，比值略大于 1.5。
    await expect.poll(ratio).toBeGreaterThan(1.3);
    await expect.poll(ratio).toBeLessThan(1.8);
}

test("打开作品：侧栏“项目”从上到下是文件、会话、Agent 设定、参考资料四个分节；前两个展开、高度约 3 比 2，后两个收起", async ({page}) => {
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await ready(page);
    await expectDefaultSections(page);
});

for (const {view, order} of [
    {view: "files", order: ["新建文件", "全部收起", "新建文件夹", "刷新", "显示清单文件"]},
] as const) test(`${EXPLORER_VIEWS[view].title}视图的标题动作：缺省宽度下放不下的收进“⋯”，键盘打得开，露出的与收着的合起来一个不少；露出来的是“${order[0]}”与“${order[1]}”；拉宽后都画得出`, async ({page}) => {
    await open(page);
    const head = viewHead(page, view);
    const shown = (): Promise<(string | null)[]> => head.locator("[data-title-action]").evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label")));
    const more = head.getByRole("button", {name: "更多操作"});
    await expect(more).toBeVisible();
    const outside = await shown();
    expect(outside).toEqual(order.slice(0, 2));

    await more.focus();
    await page.keyboard.press("Enter");
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    const inside = await menu.locator('[role^="menuitem"]').evaluateAll((entries) => entries.map((entry) => (entry.textContent ?? "").trim()));
    expect([...outside, ...inside]).toEqual(order);
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(more).toBeFocused();

    await widenSidebar(page);
    expect(await shown()).toEqual(order);
    await expect(more).toHaveCount(0);
});

test("会话视图的标题动作：缺省宽度下三个都画得出，范围在标题旁边、不在动作里", async ({page}) => {
    await open(page);
    const head = viewHead(page, "sessions");
    await expect.poll(() => head.locator("[data-title-action]").evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label")))).toEqual(["新对话", "全部收起", "显示会话日志"]);
    await expect(head.getByRole("radiogroup").getByRole("radio")).toHaveText(["已打开", "全部"]);
});

test("每个视图只列自己的根：名字是中文（项目根是作品目录名），每个视图只有一组、没有组间分隔；参考资料的三个根只读带锁，别的没有；会话视图没有根行", async ({page}) => {
    await open(page);
    await expandSection(page, "agent");
    await expandSection(page, "reference");
    const roots: Record<ExplorerView, readonly (readonly [string, string])[]> = {
        files: [["project://", "Book"], ["user://", "用户资产"]],
        sessions: [],
        agent: [["profiles://", "Profile 笔记"], ["bots://", "Bot"]],
        reference: [["skills://", "Skill"], ["stickers://", "表情"], ["docs://", "文档"]],
    };
    // 会话视图画出来了才看得出“没有根行”。
    await expect(sessionsEmpty(page, "open")).toBeVisible();
    for (const view of VIEWS) {
        await expect.poll(() => rootsOf(page, view)).toEqual(roots[view].map(([address]) => address));
        await expect(viewRoot(page, view).locator("[data-explorer-row][data-explorer-group-start]")).toHaveCount(0);
        for (const [address, name] of roots[view]) {
            const row = explorerRow(page, address);
            await expect(row.locator("[data-explorer-label]")).toHaveText(name);
            const lock = row.locator("[data-explorer-mark=\"只读\"]");
            if (view === "reference") {
                await expect(row).toHaveAttribute("data-explorer-readonly");
                await expect(lock).toBeVisible();
            } else {
                await expect(row).not.toHaveAttribute("data-explorer-readonly");
                await expect(lock).toHaveCount(0);
            }
        }
    }
});

test("参考资料不重复列用户自己的：表情根只有内置的、Skill 根是空的；同一份在用户资产的 stickers/、skills/ 下看得到", async ({page}) => {
    await open(page);
    await expandSection(page, "reference");
    await expandRow(page, "stickers://");
    // 内置的包在场，下面的“没有用户的”才不是对着还没列出来的根断言。
    await expect(explorerRow(page, "stickers://builtin.lyra")).toBeVisible();
    await expect(explorerRow(page, "stickers://user.mine")).toHaveCount(0);
    // 这一版没有内置 Skill：滤掉用户的之后是空根。
    await expandRow(page, "skills://");
    await expect(viewRoot(page, "reference").locator("[data-explorer-empty=\"skills\"]")).toBeVisible();
    await expect(explorerRow(page, "skills://user.style-guide")).toHaveCount(0);

    await expandRow(page, "user://");
    await expandRow(page, "user://skills");
    await expect(explorerRow(page, "user://skills/style-guide")).toBeVisible();
    await expandRow(page, "user://stickers");
    await expect(explorerRow(page, "user://stickers/mine")).toBeVisible();
});

test("老布局：记录里资源管理器只有 nbook.explorer 一个分节，打开后补上另外三个，开合与高度同缺省", async ({page}) => {
    await open(page);
    const database = join(projectDir, ".nbook", "storage.sqlite");
    const saved = async (): Promise<{readonly id: number; readonly doc: LayoutDoc} | null> => {
        const client = await page.evaluate((key) => localStorage.getItem(key), CLIENT_IDENTITY_KEY);
        if (client === null) throw new Error("页面还没有客户端身份");
        const db = new DatabaseSync(database);
        try {
            const record = db.prepare("SELECT rowid AS id, value FROM records WHERE owner = 'nbook.workbench' AND key = 'workbench.layout' AND client = ?1").get(client) as {id: number; value: string} | undefined;
            return record === undefined ? null : {id: Number(record.id), doc: (JSON.parse(record.value) as {doc: LayoutDoc}).doc};
        } finally {
            db.close();
        }
    };
    // 缺省布局不落盘：隐藏右栏让记录写下来。
    await page.locator("[data-titlebar-layout=\"auxiliarybar\"]").click();
    const added = (["sessions", "agent", "reference"] as const).map((view) => `view:${EXPLORER_VIEWS[view].id}`);
    await expect.poll(async () => {
        const record = await saved();
        return record !== null && added.every((key) => findTab(record.doc, key) !== null);
    }).toBe(true);

    const stored = (await saved())!;
    let old = stored.doc;
    for (const key of added) {
        const removed = removeTab(old, key);
        if (!removed.ok) throw new Error(`去不掉 ${key}`);
        old = removed.doc;
    }
    expect(validateLayoutDoc(old).ok).toBe(true);
    expect(findTab(old, `view:${EXPLORER_VIEWS.files.id}`)).not.toBeNull();
    const db = new DatabaseSync(database);
    try {
        db.prepare("UPDATE records SET value = ?1 WHERE rowid = ?2").run(JSON.stringify({doc: old}), stored.id);
    } finally {
        db.close();
    }
    await page.reload();
    await enterIdeMode(page);
    await ready(page);
    await expectDefaultSections(page);
});

test("选择在四个视图里只有一份：在另一个视图点一行，原来视图里的选中就没了", async ({page}) => {
    await open(page);
    await expandSection(page, "agent");
    await pick(page, "files", "project://a.md");
    await pick(page, "agent", "bots://");
    await expect(selectedIn(page, "files")).toHaveCount(0);
    await pick(page, "files", "project://a.md");
    await expect(selectedIn(page, "agent")).toHaveCount(0);
});

test("键盘不跨视图：文件视图最后一行按下方向键，焦点与选中都留在文件视图", async ({page}) => {
    await open(page);
    // Agent 设定展开后有根行，跨过去的话有行可去。
    await expandSection(page, "agent");
    await expect(explorerRow(page, "bots://")).toBeVisible();
    await pick(page, "files", "project://a.md");
    await page.keyboard.press("End");
    await expect(explorerRow(page, "user://")).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowDown");
    await expect(viewTree(page, "files")).toBeFocused();
    await expect(explorerRow(page, "user://")).toHaveAttribute("aria-selected", "true");
    // 对照：紧接着往上走一行是文件视图里的上一行，说明上一次按键没有把焦点带走。
    await page.keyboard.press("ArrowUp");
    await expect(explorerRow(page, "user://")).toHaveAttribute("aria-selected", "false");
    await expect(selectedIn(page, "files")).toHaveCount(1);
    await expect(selectedIn(page, "agent")).toHaveCount(0);
});

test("全选只在本视图：文件视图里 Ctrl+A，别的视图里的行都没有选中", async ({page}) => {
    await open(page);
    await expandSection(page, "agent");
    await expandSection(page, "reference");
    await expandRow(page, "bots://");
    await expandRow(page, "stickers://");
    // 别的视图里有条目行（根不参与全选，只有根的话下面的“没有选中”看不出什么）。
    await expect(explorerRow(page, "bots://lyra")).toBeVisible();
    await expect(explorerRow(page, "stickers://builtin.lyra")).toBeVisible();
    await pick(page, "files", "project://a.md");
    await page.keyboard.press("Control+a");
    await expect.poll(() => selectedIn(page, "files").count()).toBeGreaterThan(1);
    for (const view of ["sessions", "agent", "reference"] as const) await expect(selectedIn(page, view)).toHaveCount(0);
});

test("命令按视图：参考资料里选着只读行时，文件视图的“新建文件”仍可用，输入框只出现在文件视图、建在项目根", async ({page}) => {
    await open(page);
    await expandSection(page, "reference");
    await expandRow(page, "stickers://");
    await expect(explorerRow(page, "stickers://builtin.lyra")).toBeVisible();
    await pick(page, "reference", "stickers://builtin.lyra");
    const newFile = viewHead(page, "files").locator("[data-title-action=\"nbook.files.new-file\"]");
    await expect(newFile).toBeEnabled();
    await newFile.click();
    await expect(viewRoot(page, "files").locator("[data-explorer-edit] input")).toBeFocused();
    await expect(page.locator("[data-explorer-edit]")).toHaveCount(1);
    await page.keyboard.type("from-reference.md");
    await page.keyboard.press("Enter");
    await expect.poll(() => exists(join(projectDir, "from-reference.md"))).toBe(true);
    await expect(explorerRow(page, "project://from-reference.md")).toBeVisible();
});

test("删除确认框只出现一个：四个分节都展开时在文件视图按 Delete", async ({page}) => {
    await open(page);
    await expandSection(page, "agent");
    await expandSection(page, "reference");
    await pick(page, "files", "project://doomed.md");
    await page.keyboard.press("Delete");
    const dialog = page.getByRole("alertdialog");
    await expect(dialog.first()).toContainText("doomed.md");
    await expect(dialog).toHaveCount(1);
    await dialog.getByRole("button", {name: "删除"}).click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => exists(join(projectDir, "doomed.md"))).toBe(false);
});

test("“全部收起”只收本视图的目录", async ({page}) => {
    await open(page);
    await expandSection(page, "agent");
    await expandSection(page, "reference");
    await expandRow(page, "bots://");
    await expandRow(page, "stickers://");
    // 会话视图的这个按钮要有会话才有行可收，在 files-explorer-sessions.e2e.ts。
    const folders = {files: "project://dir", agent: "bots://lyra", reference: "stickers://builtin.lyra"} as const;
    for (const view of ["files", "agent", "reference"] as const) {
        for (const address of Object.values(folders)) await expandRow(page, address);
        await collapseAllButton(page, view).click();
        await expect(explorerRow(page, folders[view])).toHaveAttribute("aria-expanded", "false");
        for (const other of Object.values(folders).filter((address) => address !== folders[view])) {
            await expect(explorerRow(page, other)).toHaveAttribute("aria-expanded", "true");
        }
    }
});
