/**
 * 编辑器区在真实 Chrome 中的验收（docs/specs/workbench/editor.md 场景 1、3、6、8、10、11）：生产构建的后端与前端，项目
 * `book` 先登记好，文件在真实目录里，Storage、项目子进程与文件监视都是真的。等页面上可观察的变化，不按时长等待。
 */

import {randomUUID} from "node:crypto";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";
import {DatabaseSync} from "node:sqlite";

import {expect, test} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {CLIENT_IDENTITY_KEY} from "nbook/web/host/client-identity";

import {enterIdeMode, startProbeServer, startProductServer} from "./fixtures";
import type {ProbeServer, ProductServer} from "./fixtures";
import {collapseSection} from "./support/explorer";
import {closeShownTab, tabBarLook} from "./support/tabs";

/** 含方言、CRLF、`*` 列表、标准 ruby 与 frontmatter 的章节：编辑器的写法与它不同，用来看字节保持。 */
const DIALECT = [
    "---",
    "title: 第三章",
    "---",
    "",
    "# 第三章",
    "",
    "* 线索一",
    "* 线索二",
    "",
    "她念出<ruby>临川<rt>línchuān</rt></ruby>这个名字。",
    "",
    "她抬头<comment body=\"节奏\">看了他一眼</comment>。",
    "",
    "雨下了一整夜。",
    "",
].join("\r\n");

/**
 * 方言 Spec 场景 1 的文件：frontmatter、CRLF、`*` 列表、`_斜体_`、下划线式标题、`~~~` 代码块、引用式链接、脚注、表格（含
 * `\|`）、数学与各种方言。
 */
const DIALECT_ALL = [
    "---",
    "title: 方言",
    "---",
    "",
    "下划线式标题",
    "===",
    "",
    "* 第一项",
    "* 第二项",
    "* 第三项",
    "",
    "_斜体_ 与 [引用][r] 与脚注[^1]，公式 $x^2$。",
    "",
    "~~~",
    "代码",
    "~~~",
    "",
    "| 名 | 值 |",
    "|---|---|",
    "| a \\| b | 1 |",
    "",
    "她抬头<comment body=\"节奏\">看了他一眼</comment>，<ruby>临川<rt>línchuān</rt></ruby>，<mark>高亮</mark>，<span style=\"color: red\">红字</span>。",
    "",
    "<bilingual text=\"译文\">",
    "原文",
    "</bilingual>",
    "",
    "<align value=\"center\">",
    "居中",
    "</align>",
    "",
    "> [!NOTE] 提示",
    "> 内容",
    "",
    "[r]: https://example.com",
    "[^1]: 脚注。",
    "",
].join("\r\n");

// 缺省的 1280 宽、两侧栏都开时编辑组只有四百来像素，三个标签就放不下、要横向滚动：用例另有要求时自己设。
test.use({viewport: {width: 1440, height: 900}});

let tmp = "";
let projectDir = "";
let stateRoot = "";
let server: ProductServer;

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "editor-area");
    projectDir = join(tmp, "Book");
    stateRoot = join(tmp, "state");
    const id = randomUUID();
    const files: Record<string, string> = {
        ".nbook/project.json": JSON.stringify({schema: 1, id}),
        "notes/a.md": "第一章\n",
        "notes/b.md": "第二章\n",
        "notes/c.md": "第三章\n",
        "notes/d.md": "第四章\n",
        "notes/e.md": "第五章\n",
        "data/f.json": "{\"f\": 1}\n",
        "notes/h.md": "甲\n",
        "moving/m.md": "迁\n",
        "moving/k.md": "复\n",
        "target/.keep": "",
        "notes/i.md": "乙\n",
        "notes/dialect.md": DIALECT,
        "notes/dialect-all.md": DIALECT_ALL,
        "notes/bold.md": "他说：“走吧。”然后离开。\n",
        "notes/tasks.md": "- [ ] 甲\n- [x] 乙\n",
        "data/g.json": "{\"g\": 2}\n",
        "notes/u.md": "基线\n",
        "notes/v.md": "收\n",
        "notes/w.md": "尾\n",
        "data/mixed.txt": "甲\r\n乙\n丙\r\n",
        "data/late.json": "{\"late\": 1}\n",
        "notes/cursor.md": "一二三四五\n",
        "notes/clamp.md": "一二三四五六七八九十\n",
        "data/cursor.txt": "甲行\n乙行之二\n丙\n",
    };
    for (const [path, text] of Object.entries(files)) {
        await mkdir(dirname(join(projectDir, path)), {recursive: true});
        await writeFile(join(projectDir, path), text);
    }
    await writeFile(join(projectDir, "data/bom.txt"), new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode("甲\r\n乙\r\n")]));
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: projectDir}]}));
    await writeSettings();
    server = await startProductServer(stateRoot);
});

/** 用户层的设置；每个用例结束时写回空的。 */
const writeSettings = (values: Readonly<Record<string, unknown>> = {}): Promise<void> => writeFile(join(stateRoot, "settings.json"), JSON.stringify(values));
/**
 * 验手动保存合同（未保存圆点、关闭时询问、冲突、离开确认）的用例在输入后去点别处，文档要仍未保存：自动保存的缺省是失焦时
 * 保存（输出 63，另由 `editor-autosave.e2e.ts` 验），这些用例开头关掉它；其余用例在缺省模式下跑。
 */
const MANUAL_SAVE = {"nbook.editor/autoSave": "off"} as const;

test.afterEach(async () => {
    // 用例自己写的设置不带到下一个用例。
    await writeSettings();
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const item = (page: Page, address: string) => page.locator(`[data-explorer-row="${address}"]`);
const tabs = (page: Page) => page.locator("[data-editor-tab]");
const labels = (page: Page) => page.locator("[data-editor-tab-label]");
/**
 * 编辑组的头（标签条、标题动作、提示条）在工作台的外框里，与正文（`[data-editor-group]`）是两个根，各按自己的组 id 标记。
 * 头的先后也不一定是屏幕上的先后：用 `.nth()` 取的地方，组的位置是用例自己摆出来的，先后没有歧义；要一一对上时按组 id 取。
 */
const heads = (page: Page) => page.locator("[data-editor-group-head]");
const headOf = (page: Page, groupId: string) => page.locator(`[data-editor-group-head="${groupId}"]`);
/** 一个正文根（`[data-editor-group]`）对应的头。 */
async function headOfGroup(group: Locator): Promise<Locator> {
    return headOf(group.page(), (await group.getAttribute("data-editor-group")) ?? "");
}
/** 活动组里 Markdown 富文本的编辑区。 */
const prose = (page: Page) => page.locator("[data-editor-group-active] [data-editor-kind=\"nbook.editor.markdown\"]:visible [data-editor-prose]");
/** 点进编辑区并把光标放到正文末尾。键要等正文拿到焦点再按：负载下点击之后编辑器还没聚焦时，按键落空。 */
async function atEnd(page: Page, editable = prose(page)): Promise<void> {
    await editable.click();
    await expect(editable).toBeFocused();
    await page.keyboard.press("Control+End");
}
const disk = (path: string): Promise<string> => readFile(join(projectDir, path), "utf8");

/** 这一刻有落点：反馈层写着动作种类（`data-drop-kind`，没有落点时是空的）。 */
const DROP_SHOWN = "[data-drop-kind]:not([data-drop-kind=\"\"])";

/** 本页客户端在项目分区里的一条记录（`local`，按客户端分行）；还没写过为 null。 */
async function projectRecord(page: Page, key: "editor.tabs" | "editor.recent" | "explorer.expanded" | "workbench.layout", owner = key.startsWith("explorer.") ? "nbook.explorer" : "nbook.editor"): Promise<Record<string, unknown> | null> {
    const client = await page.evaluate((identity) => localStorage.getItem(identity), CLIENT_IDENTITY_KEY);
    const db = new DatabaseSync(join(projectDir, ".nbook", "storage.sqlite"));
    try {
        const row = db.prepare("SELECT value FROM records WHERE owner = ?3 AND key = ?1 AND client = ?2").get(key, client, owner) as {value: string} | undefined;
        return row === undefined ? null : JSON.parse(row.value) as Record<string, unknown>;
    } finally {
        db.close();
    }
}

/**
 * 这几个标签都随会话落盘了：标签在 `editor.tabs`，在哪块面板、谁是活动的在 `workbench.layout`，两条分开写。刷新或离开页面之前
 * 等它，否则恢复出来的标签会少。没给标签（还没读到标签条）不算落盘。
 */
async function tabsSaved(page: Page, ids: ReadonlyArray<string>): Promise<boolean> {
    if (ids.length === 0) return false;
    const saved = Object.keys(((await projectRecord(page, "editor.tabs"))?.tabs ?? {}) as Record<string, unknown>);
    const layout = JSON.stringify(await projectRecord(page, "workbench.layout", "nbook.workbench"));
    return ids.every((id) => saved.includes(id) && layout.includes(id));
}

/** 标签记录里这个地址的标签记下的光标。 */
async function savedCursor(page: Page, address: string): Promise<unknown> {
    const record = await projectRecord(page, "editor.tabs") as {tabs?: Record<string, {address?: string; cursor?: unknown}>} | null;
    return Object.values(record?.tabs ?? {}).find((tab) => tab.address === address)?.cursor ?? null;
}

/**
 * 按住 `source` 拖到 `to` 再松手；根上有拖动标记之后才算拖动开始（实时布局在自己的标签条里没有拖影，标签自己跟手），`before` 在松手前做。
 * `to` 可以是函数：目标在拖动开始后才出现时，等拖动开始再量。
 */
async function dragFrom(page: Page, source: Locator, to: {x: number; y: number} | (() => Promise<{x: number; y: number}>), before?: () => Promise<void>): Promise<void> {
    const ghost = page.locator("[data-workbench-drag-ghost]");
    const from = await source.boundingBox();
    if (from === null) throw new Error("没有拖动源");
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2, {steps: 2});
    await expect(page.locator("html")).toHaveAttribute("data-workbench-dragging", "");
    const target = typeof to === "function" ? await to() : to;
    await page.mouse.move(target.x, target.y, {steps: 8});
    await before?.();
    await page.mouse.up();
    await expect(ghost).toHaveCount(0);
}

/** 资源管理器所在分节的面板 id：分节的 id 是布局起的（输出 40），内容项上写着它所在的叶。 */
async function explorerSection(page: Page): Promise<string> {
    const id = await page.locator("[data-content=\"view:nbook.explorer\"]").getAttribute("data-content-leaf");
    if (id === null) throw new Error("资源管理器不在任何面板里");
    return id;
}

/**
 * 面板上放不进去就是被拒绝（docs/specs/ui/workbench-layout.md 输出 39）：没有反馈，光标是禁止，松手取消。
 */
async function rejectedHere(page: Page): Promise<void> {
    await expect(page.locator("html")).toHaveAttribute("data-drop-rejected", "");
    await noDropShown(page);
}

/** 落点是下一帧才画出来的：等两帧再断言没有，免得断言在落点出现之前通过。 */
async function noDropShown(page: Page): Promise<void> {
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(page.locator(DROP_SHOWN)).toHaveCount(0);
}

/**
 * 展开资源管理器里的目录。打开作品时资源管理器也在展开目录（恢复展开状态、揭示恢复出的活动文件）：读到“收起”再点，可能正好
 * 把刚展开的收起来，所以点完核对，不对就重来。
 */
async function expand(page: Page, folder: string): Promise<void> {
    await expect(async () => {
        if (await item(page, folder).getAttribute("aria-expanded", {timeout: 3000}) !== "true") await item(page, folder).click({timeout: 3000});
        await expect(item(page, folder)).toHaveAttribute("aria-expanded", "true", {timeout: 1000});
    }).toPass();
}

async function open(page: Page): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await expect(page.locator("[data-editor-group]").first()).toBeVisible();
    // 虚拟列表只画视口附近的行：收起会话视图，让文件树够高。
    await collapseSection(page, "sessions");
    await expand(page, "project://notes");
    await expect(item(page, "project://notes/a.md")).toBeVisible();
}

/** 关掉页面上全部标签（用例之间不留会话）；dirty 的选“不保存”。 */
async function closeAll(page: Page): Promise<void> {
    for (let guard = 0; guard < 20 && await tabs(page).count() > 0; guard += 1) {
        await closeShownTab(page);
        const discard = page.locator("[data-editor-close-dialog] [data-alert-alternate]");
        if (await discard.isVisible()) await discard.click();
    }
}

test("单击以预览打开、再单击替换预览、双击转正；编辑后 Ctrl+S 写盘，标签的未保存标记随之消失", async ({page}) => {
    // 1280 宽、两侧栏都开：两个标签都要露面、点得到，标题动作的按钮先收进“⋯”让位（输出 34、76）。
    await page.setViewportSize({width: 1280, height: 720});
    await open(page);
    await closeAll(page);
    await item(page, "project://notes/a.md").click();
    await expect(labels(page)).toHaveText(["a.md"]);
    await expect(tabs(page).first()).toHaveAttribute("data-editor-tab-preview", "");
    await expect(prose(page)).toHaveText("第一章");
    await item(page, "project://notes/b.md").click();
    await expect(labels(page)).toHaveText(["b.md"]);
    await item(page, "project://notes/b.md").dblclick();
    await expect(tabs(page).first()).not.toHaveAttribute("data-editor-tab-preview", "");
    await item(page, "project://notes/a.md").click();
    await expect(labels(page)).toHaveText(["b.md", "a.md"]);
    await expect(page.locator("[data-editor-all-tabs]")).toHaveCount(0);
    // 标签条与标签之间不画边框线；活动标签不加粗，是与正文同色的一块；切换活动标签时各标签宽度不变（editor.md 输出 53）。
    const looks = () => page.locator("[data-editor-tabs]").evaluate((list) => {
        const wrappers = [...list.querySelectorAll("[data-editor-tab]")].map((tab) => tab.parentElement!);
        return {
            lines: [list, ...wrappers].flatMap((element) => ["top", "right", "bottom", "left"].map((side) => getComputedStyle(element).getPropertyValue(`border-${side}-width`))).filter((width) => width !== "0px"),
            weights: wrappers.map((wrapper) => getComputedStyle(wrapper).fontWeight),
            active: wrappers.map((wrapper) => wrapper.classList.contains("is-active")),
            widths: wrappers.map((wrapper) => wrapper.getBoundingClientRect().width),
        };
    });
    const settled = await looks();
    expect(settled).toMatchObject({lines: [], weights: ["400", "400"], active: [false, true]});
    await expect(page.getByRole("tab", {name: "b.md", exact: true})).toHaveCount(1);
    await tabs(page).first().click();
    await expect.poll(async () => (await looks()).active).toEqual([true, false]);
    expect((await looks()).widths).toEqual(settled.widths);
    await tabs(page).nth(1).click();
    await expect.poll(async () => (await looks()).active).toEqual([false, true]);

    await atEnd(page);
    await page.keyboard.type("（续）");
    await expect(page.locator("[data-editor-tab][aria-selected=\"true\"]")).toHaveAttribute("data-editor-tab-dirty", "");
    // 编辑把预览标签转正。
    await expect(page.locator("[data-editor-tab][aria-selected=\"true\"]")).not.toHaveAttribute("data-editor-tab-preview", "");
    await page.keyboard.press("Control+s");
    await expect.poll(() => disk("notes/a.md")).toBe("第一章（续）\n");
    await expect(page.locator("[data-editor-tab][aria-selected=\"true\"]")).not.toHaveAttribute("data-editor-tab-dirty", "");

    // 另一个窗口打开同一文件，看到保存后的正文（files 验收 1 的第二个消费者）。
    const other = await page.context().newPage();
    await open(other);
    await item(other, "project://notes/a.md").click();
    await expect(prose(other)).toHaveText("第一章（续）");
    await other.close();
});

test("外部修改：不 dirty 时换成磁盘内容；dirty 时提示，保存得到冲突，重新载入后为磁盘内容", async ({page}) => {
    await open(page);
    await closeAll(page);
    await item(page, "project://notes/c.md").dblclick();
    await expect(prose(page)).toHaveText("第三章");
    await writeFile(join(projectDir, "notes/c.md"), "第三章（外部一）\n");
    await expect(prose(page)).toHaveText("第三章（外部一）");

    await atEnd(page);
    await page.keyboard.type("我的");
    // 状态条停在内容下面：出现与消失都不让正文上下移动。
    const proseTop = async (): Promise<number> => (await prose(page).boundingBox())!.y;
    const before = await proseTop();
    await writeFile(join(projectDir, "notes/c.md"), "第三章（外部二）\n");
    await expect(page.locator("[data-editor-banner]")).toContainText("磁盘上的文件已被修改");
    expect(await proseTop()).toBe(before);
    await page.keyboard.press("Control+s");
    await expect(page.locator("[data-editor-banner]")).toContainText("保存没有写入");
    expect(await disk("notes/c.md")).toBe("第三章（外部二）\n");
    await page.locator("[data-editor-banner-action=\"reload\"]").click();
    await expect(prose(page)).toHaveText("第三章（外部二）");
    await expect(page.locator("[data-editor-banner]")).toHaveCount(0);
    expect(await proseTop()).toBe(before);
});

test("关闭 dirty 标签先问：取消不关，不保存则丢弃；向右拆分后两组共用正文；拖动两组间的分隔线调整宽度；刷新后组、标签与宽度恢复", async ({page}) => {
    await writeSettings(MANUAL_SAVE);
    // 右栏默认开着对话：要拖 120 像素，两组都得比最小宽度宽出这么多。
    await page.setViewportSize({width: 1600, height: 900});
    await open(page);
    await closeAll(page);
    await item(page, "project://notes/d.md").dblclick();
    await atEnd(page);
    await page.keyboard.type("草稿");
    await page.keyboard.press("Control+w");
    await expect(page.locator("[data-editor-close-dialog]")).toBeVisible();
    await page.locator("[data-editor-close-dialog] [data-alert-cancel]").click();
    await expect(labels(page)).toHaveText(["d.md"]);

    await prose(page).click();
    await page.keyboard.press("Control+\\");
    await expect(page.locator("[data-editor-group]")).toHaveCount(2);
    await expect(prose(page)).toHaveText("第四章草稿");
    await atEnd(page);
    await page.keyboard.type("！");
    await expect(page.locator("[data-editor-group]").first().locator("[data-editor-prose]")).toHaveText("第四章草稿！");

    // 两组之间的分隔线：拖动它，左组变窄、右组变宽；刷新后宽度照旧。分屏时每列最窄 360，只拖 60。
    const widths = () => page.locator("[data-editor-group]").evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().width)));
    const [left = 0, right = 0] = await widths();
    const sash = page.locator("[data-sash-kind=\"editors\"]");
    await expect(sash).toHaveCount(1);
    const box = await sash.boundingBox();
    if (box === null) throw new Error("分隔线没有盒");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2, {steps: 6});
    await page.mouse.up();
    await expect.poll(widths).toEqual([left - 60, right + 60]);

    await page.reload();
    await enterIdeMode(page);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await expect(page.locator("[data-editor-group]")).toHaveCount(2);
    await expect.poll(widths).toEqual([left - 60, right + 60]);
    await expect(heads(page).first().locator("[data-editor-tab-label]")).toHaveText(["d.md"]);
    // 刷新丢掉了未保存的修改（不跨刷新保留草稿）：正文是磁盘上的。
    await expect(prose(page)).toHaveText("第四章");
    await closeAll(page);
    await expect(page.locator("[data-editor-group]")).toHaveCount(1);
});

test("三组 A | B | C：拖 B | C 往左，B 到最小宽度后推着 A 走；不松手往右拖回，A | B 不动、B 先长回来；松手后就是这样（ui/nested-grid 输出 21）", async ({page}) => {
    // 宽到三组都比最小宽度（360）宽出不少，B 才有一段先缩、A 才有一段被推。
    await page.setViewportSize({width: 2800, height: 900});
    await open(page);
    await closeAll(page);
    await item(page, "project://notes/a.md").dblclick();
    await prose(page).click();
    await page.keyboard.press("Control+\\");
    await page.keyboard.press("Control+\\");
    await expect(page.locator("[data-editor-group]")).toHaveCount(3);

    const widths = () => page.locator("[data-editor-group]").evaluateAll((nodes) => nodes
        .map((node) => node.getBoundingClientRect())
        .sort((left, right) => left.x - right.x)
        .map((rect) => Math.round(rect.width)));
    const [a = 0, b = 0, c = 0] = await widths();
    expect(b - 360, "B 要有一段能先缩").toBeGreaterThan(100);
    expect(a - 360, "A 要有一段能被推").toBeGreaterThan(100);
    const boxes = await page.locator("[data-sash-kind=\"editors\"]").evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON() as {x: number; y: number; width: number; height: number}));
    expect(boxes).toHaveLength(2);
    const sash = boxes.sort((left, right) => left.x - right.x)[1]!;
    const y = sash.y + sash.height / 2;
    const x = sash.x + sash.width / 2;

    // 组的内容比它的外框窄几像素，最小宽度按拖到底时读到的算。
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - (b - 360) - 80, y, {steps: 10});
    await expect.poll(async () => (await widths())[0]!, "A 被推着变窄").toBeLessThan(a - 60);
    const [pushedA = 0, floorB = 0, pushedC = 0] = await widths();
    expect(floorB).toBeLessThanOrEqual(360);
    await page.mouse.move(x - (b - 360) - 20, y, {steps: 4});
    const back = [pushedA, floorB + 60, pushedC - 60];
    await expect.poll(widths).toEqual(back);
    await page.mouse.up();
    await expect.poll(widths).toEqual(back);
    await closeAll(page);
});

test("标签栏的样子：活动标签是与正文同色的一张纸、没有彩色边，别的首尾相接、不铺底色，中间一段短竖线；关闭按钮按标签显示；标题动作一直看得见；固定标签排在最前并随刷新保留", async ({page}) => {
    // 四个标签都要露面。
    await page.setViewportSize({width: 1920, height: 900});
    await open(page);
    await closeAll(page);
    for (const name of ["a", "b", "c", "d"]) await item(page, `project://notes/${name}.md`).dblclick();
    await expect(labels(page)).toHaveText(["a.md", "b.md", "c.md", "d.md"]);
    const style = () => page.locator("[data-editor-group-head-active]").evaluate((group) => {
        // 用同一套变量算出的参照色。
        const probe = document.createElement("div");
        group.append(probe);
        const colorOf = (value: string) => {
            probe.style.background = value;
            return getComputedStyle(probe).backgroundColor;
        };
        const panel = colorOf("var(--panel-surface)");
        probe.remove();
        const strip = group.querySelector("[data-editor-tabs]")!;
        const frames = [...strip.querySelectorAll("[data-editor-tab]")].map((tab) => tab.parentElement!);
        const reveal = (frame: Element) => getComputedStyle(frame.querySelector(".editor-tab__reveal")!).visibility;
        return {
            page: getComputedStyle(frames[3]!.querySelector(".nb-tab-marker")!).backgroundColor === panel,
            pages: frames.map((frame) => frame.querySelector(".nb-tab-marker") !== null),
            bare: getComputedStyle(frames[1]!, "::before").backgroundColor === "rgba(0, 0, 0, 0)",
            // 首尾相接，中间不留缝；没选中的两张之间有竖线，选中那张的左缘没有。
            joined: frames.slice(1).every((frame, index) => Math.abs(frame.getBoundingClientRect().left - frames[index]!.getBoundingClientRect().right) <= 0.5),
            dividers: [getComputedStyle(frames[1]!, "::after").opacity, getComputedStyle(frames[3]!, "::after").opacity],
            italic: frames.some((frame) => getComputedStyle(frame.querySelector("[data-editor-tab-label]")!).fontStyle !== "normal"),
            closes: frames.map(reveal),
            actions: getComputedStyle(group.querySelector("[data-editor-title-actions]")!).opacity,
        };
    });
    await page.locator("[data-editor-group-active] [data-editor-content]").hover();
    const shown = await style();
    expect(shown).toMatchObject({page: true, pages: [false, false, false, true], bare: true, joined: true, dividers: ["1", "0"], italic: false});
    expect(shown.closes).toEqual(["hidden", "hidden", "hidden", "visible"]);
    await expect.poll(async () => (await style()).actions).toBe("1");
    await page.locator("[data-editor-tab]").filter({hasText: "b.md"}).hover();
    await expect.poll(async () => (await style()).closes).toEqual(["hidden", "visible", "hidden", "visible"]);
    // 鼠标离开编辑组、焦点也不在组里：标题动作照样看得见。
    await item(page, "project://notes").hover();
    await page.locator("[data-explorer-row=\"project://notes\"]").focus();
    // 淡出要是还在，它的过渡就在此刻的动画里：等它们放完再看。
    await page.locator("[data-editor-group-head-active] [data-editor-title-actions]").evaluate(async (element) => {
        await Promise.all(element.getAnimations({subtree: true}).map((animation) => animation.finished));
    });
    expect((await style()).actions).toBe("1");

    // 固定：右键 c 选“固定”，c 排到最前；刷新后仍在最前。
    await page.locator("[data-editor-tab]").filter({hasText: "c.md"}).click({button: "right"});
    await page.getByRole("menu").getByRole("menuitem", {name: "固定", exact: true}).click();
    const rows = () => page.locator("[data-editor-group-head-active] [data-tab-row]").evaluateAll((nodes) => nodes.map((row) => [row.getAttribute("data-tab-row"), [...row.querySelectorAll("[data-editor-tab-label]")].map((label) => label.textContent)]));
    await expect.poll(rows).toEqual([["pinned", ["c.md"]], ["normal", ["a.md", "b.md", "d.md"]]]);
    await page.reload();
    await enterIdeMode(page);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await expect.poll(rows).toEqual([["pinned", ["c.md"]], ["normal", ["a.md", "b.md", "d.md"]]]);
    await page.locator("[data-editor-tab-unpin]").click();
    await expect(page.locator("[data-editor-tab-unpin]")).toHaveCount(0);
    expect(await rows()).toEqual([["normal", ["c.md", "a.md", "b.md", "d.md"]]]);
    await closeAll(page);
});

test("标签固定一行：组只有 120px 高时正文仍有一行、标题动作可点", async ({page}) => {
    await page.setViewportSize({width: 1000, height: 560});
    await open(page);
    await closeAll(page);
    for (const name of ["a", "b", "c", "d", "e", "h", "i", "u", "v", "w"]) await item(page, `project://notes/${name}.md`).dblclick();
    // 一直向下拆分到组的最小高度（120px）：正文至少留一行，标题动作仍在组里。
    for (let index = 0; index < 3; index += 1) {
        const count = await page.locator("[data-editor-group]").count();
        await page.locator("[data-editor-group-head-active] [data-editor-tab][aria-selected=\"true\"]").click({button: "right"});
        await page.getByRole("menu").getByRole("menuitem", {name: "向下拆分", exact: true}).click();
        await expect(page.locator("[data-editor-group]")).toHaveCount(count + 1);
    }
    // 头在外框里、正文在内容层里：整块编辑组的矩形取外框的卡片（`[data-shell-card]`，与组同 id）。
    const group = page.locator("[data-editor-group-active]");
    const card = (id: string) => `[data-shell-card="${id}"]`;
    const groupId = (await group.getAttribute("data-editor-group")) ?? "";
    await expect.poll(() => page.locator(card(groupId)).evaluate((element) => Math.round(element.getBoundingClientRect().height))).toBeLessThanOrEqual(121);
    for (const name of ["a", "b", "c", "d", "e", "h", "i", "u"]) await item(page, `project://notes/${name}.md`).dblclick();
    const room = await group.evaluate((element, selector) => {
        const box = document.querySelector(selector)!.getBoundingClientRect();
        const content = element.querySelector("[data-editor-content]")!.getBoundingClientRect();
        const head = document.querySelector(`[data-editor-group-head="${element.getAttribute("data-editor-group") ?? ""}"]`)!;
        const actions = head.querySelector("[data-editor-title-actions]")?.getBoundingClientRect();
        return {content: content.height, strip: head.querySelector("[data-editor-tabs]")!.getBoundingClientRect().height, inside: actions === undefined || (actions.top >= box.top - 0.5 && actions.bottom <= box.bottom + 0.5)};
    }, card(groupId));
    expect(room.content).toBeGreaterThanOrEqual(28);
    expect(room.strip).toBe(40);
    expect(room.inside).toBe(true);
    await closeAll(page);
});

// 覆盖 workbench/editor.md 输出 76：一行滚动时的固定标签。
test("一行滚动的固定标签：停在左边不动，普通标签自己滚；固定得太多、组太窄时整排一起滚，选中的始终完整可见", async ({page}) => {
    await page.setViewportSize({width: 1440, height: 800});
    await open(page);
    await closeAll(page);
    const names = ["a", "b", "c", "d", "e", "h", "i", "u", "v", "w"];
    const strip = page.locator("[data-editor-group-head-active] [data-editor-tabs]");
    const activeTab = strip.locator("[data-editor-tab][aria-selected=\"true\"]");
    const pin = async (): Promise<void> => {
        const count = await strip.locator("[data-editor-tab-pinned]").count();
        await activeTab.click({button: "right"});
        await page.getByRole("menu").getByRole("menuitem", {name: "固定", exact: true}).click();
        await expect(strip.locator("[data-editor-tab-pinned]")).toHaveCount(count + 1);
    };
    for (const [index, name] of names.entries()) {
        await item(page, `project://notes/${name}.md`).dblclick();
        if (index < 2) await pin();
    }
    const seenActive = async () => (await tabBarLook(strip)).tabs.find((tab) => tab.active)?.seen;
    await expect.poll(async () => (await tabBarLook(strip)).scroll.most).toBeGreaterThan(0);
    await expect.poll(seenActive).toBe(true);
    const before = await tabBarLook(strip);
    expect(before).toMatchObject({flow: false, rows: 1, overlaps: 0});
    expect(before.tabs.slice(0, 2).map((tab) => tab.pinned)).toEqual([true, true]);
    // 指着固定标签滚滚轮：普通标签滚，固定的不动。
    await strip.locator("[data-editor-tab]").first().hover();
    await page.mouse.wheel(0, -2000);
    await expect.poll(async () => (await tabBarLook(strip)).scroll.left).toBe(0);
    const after = await tabBarLook(strip);
    expect(after.tabs.slice(0, 2).map((tab) => tab.left)).toEqual(before.tabs.slice(0, 2).map((tab) => tab.left));
    expect(after.tabs[2]?.left).toBeGreaterThan(before.tabs[2]?.left ?? 0);

    for (const name of names.slice(2)) {
        await item(page, `project://notes/${name}.md`).dblclick();
        await pin();
    }
    await page.setViewportSize({width: 1000, height: 800});
    await expect.poll(async () => (await tabBarLook(strip)).flow).toBe(true);
    await expect.poll(seenActive).toBe(true);
    await expect(activeTab).toHaveText(/^w\.md/u);
    await closeAll(page);
});

// 覆盖 workbench/editor.md 输出 54、59 与验收 29：缺省一行；打开后现场换成多行，固定标签排在最前、普通标签接着排，至多三行再在标签区里滚动，↑/↓ 换行、拖动按行选落点，组矮时让出高度；关掉换回来。
test("多行标签：现场打开后普通标签接在固定标签后面、一起换行、至多三行；↑/↓ 换行，拖到下一行的标签后面；组只有 120px 高时正文仍有一行、标题动作可点；互不覆盖，关掉换回一行", async ({page}) => {
    await page.setViewportSize({width: 1000, height: 560});
    await open(page);
    await closeAll(page);
    const names = ["a", "b", "c", "d", "e", "h", "i", "u", "v", "w"];
    for (const name of names) await item(page, `project://notes/${name}.md`).dblclick();
    const strip = page.locator("[data-editor-group-head-active] [data-editor-tabs]");
    const activeTab = strip.locator("[data-editor-tab][aria-selected=\"true\"]");
    await activeTab.click({button: "right"});
    await page.getByRole("menu").getByRole("menuitem", {name: "固定", exact: true}).click();
    await expect(strip.locator("[data-editor-tab-pinned]")).toHaveText(/^w\.md/u);
    await expect(strip).not.toHaveAttribute("data-wrap", "");
    await activeTab.focus();

    await writeSettings({"nbook.editor/wrapTabs": true});
    await expect(strip).toHaveAttribute("data-wrap", "");
    // 现场切换：焦点还在原来的标签上，它完整可见。
    await expect(activeTab).toBeFocused();
    await expect(activeTab).toHaveText(/^w\.md/u);
    await expect(strip.locator("[data-editor-all-tabs]")).toHaveCount(0);
    await expect(strip.locator("[data-tab-row=\"pinned\"] [data-editor-tab]")).toHaveCount(1);
    await expect(strip.locator("[data-tab-row=\"normal\"] [data-editor-tab]")).toHaveCount(names.length - 1);
    // 右边的按钮都在。
    await expect(page.locator("[data-editor-group-head-active] [data-title-actions-more]")).toBeInViewport();
    const geometry = () => strip.evaluate((element) => [...element.querySelectorAll("[data-editor-tab]")].map((tab) => ({top: Math.round(tab.getBoundingClientRect().top), active: tab.getAttribute("aria-selected") === "true"})));
    const activeTop = async () => (await geometry()).find((tab) => tab.active)?.top ?? -1;
    await expect.poll(async () => new Set((await geometry()).map((tab) => tab.top)).size).toBeGreaterThan(2);
    // 上面留 7px，每行 33px，至多三行；更多的在标签区里滚动。
    expect((await strip.boundingBox())!.height).toBe(7 + 33 * 3);

    const first = await activeTop();
    await page.keyboard.press("ArrowDown");
    await expect.poll(activeTop).toBeGreaterThan(first);
    await expect(activeTab).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect.poll(activeTop).toBe(first);

    // 窗口变窄，标签重新折行：活动标签仍完整可见，不留在滚不到的行里；也不越过行尾的留白。
    const activeGap = () => strip.evaluate((element) => {
        const list = element.querySelector(".nb-tab-strip__list")!.getBoundingClientRect();
        const tab = element.querySelector("[data-editor-tab][aria-selected=true]")!.parentElement!.getBoundingClientRect();
        return {above: Math.max(0, list.top - tab.top), below: Math.max(0, tab.bottom - list.bottom), end: list.right - tab.right >= 19.5};
    });
    await page.setViewportSize({width: 1440, height: 560});
    // 固定标签不独占一行：宽度够时第一个普通标签紧跟在它右边。
    await expect.poll(async () => {
        const pinnedBox = (await strip.locator("[data-tab-row=\"pinned\"] [data-editor-tab]").boundingBox())!;
        const nextBox = (await strip.locator("[data-tab-row=\"normal\"] [data-editor-tab]").first().boundingBox())!;
        return Math.abs(nextBox.y - pinnedBox.y) < 1 && nextBox.x - (pinnedBox.x + pinnedBox.width) < 4;
    }).toBe(true);
    await strip.locator("[data-tab-row=\"normal\"] [data-editor-tab]").last().click();
    await expect.poll(activeGap).toEqual({above: 0, below: 0, end: true});
    const rows = async () => new Set((await geometry()).map((tab) => tab.top)).size;
    const wideRows = await rows();
    await page.setViewportSize({width: 1000, height: 560});
    await expect.poll(rows).toBeGreaterThan(wideRows);
    await expect.poll(activeGap).toEqual({above: 0, below: 0, end: true});
    await strip.locator("[data-tab-row=\"pinned\"] [data-editor-tab]").click();

    // 拖动：把普通标签的第一个拖到下一行第一个的右半边，落在它后面。先回到宽窗口：窄的时候下一行贴着标签区的下沿，停在那里会自动滚动。
    await page.setViewportSize({width: 1440, height: 560});
    await expect.poll(rows).toBe(wideRows);
    const normal = strip.locator("[data-tab-row=\"normal\"] [data-editor-tab]");
    const order = () => strip.locator("[data-tab-row=\"normal\"] [data-editor-tab-label]").allTextContents();
    const targets = await normal.evaluateAll((nodes) => {
        const boxes = nodes.map((node) => node.parentElement!.getBoundingClientRect());
        const below = boxes.findIndex((box) => box.top > boxes[0]!.top + 1);
        const box = boxes[below]!;
        return {index: below, x: box.right - 12, y: box.top + box.height / 2};
    });
    expect(targets.index).toBeGreaterThan(0);
    const [dragged, target] = [(await order())[0], (await order())[targets.index]];
    const from = (await normal.first().boundingBox())!;
    await page.mouse.move(from.x + 40, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 50, from.y + from.height / 2, {steps: 2});
    await page.mouse.move(targets.x, targets.y, {steps: 8});
    await page.mouse.up();
    await expect.poll(async () => {
        const after = await order();
        return after.indexOf(dragged ?? "") - after.indexOf(target ?? "");
    }).toBe(1);
    await page.setViewportSize({width: 1000, height: 560});

    for (let index = 0; index < 3; index += 1) {
        const count = await page.locator("[data-editor-group]").count();
        await activeTab.click({button: "right"});
        await page.getByRole("menu").getByRole("menuitem", {name: "向下拆分", exact: true}).click();
        await expect(page.locator("[data-editor-group]")).toHaveCount(count + 1);
    }
    const group = page.locator("[data-editor-group-active]");
    const groupId = (await group.getAttribute("data-editor-group")) ?? "";
    const card = page.locator(`[data-shell-card="${groupId}"]`);
    await expect.poll(() => card.evaluate((element) => Math.round(element.getBoundingClientRect().height))).toBeLessThanOrEqual(121);
    for (const name of names.slice(0, 8)) await item(page, `project://notes/${name}.md`).dblclick();
    const box = (await card.boundingBox())!;
    const tabsBox = (await strip.boundingBox())!;
    const content = (await group.locator("[data-editor-content]").boundingBox())!;
    const actions = await page.locator(`[data-editor-group-head="${groupId}"] [data-editor-title-actions]`).boundingBox();
    expect(content.height).toBeGreaterThanOrEqual(28);
    expect(tabsBox.height).toBeGreaterThanOrEqual(40);
    if (actions !== null) {
        expect(actions.y).toBeGreaterThanOrEqual(box.y - 0.5);
        expect(actions.y + actions.height).toBeLessThanOrEqual(box.y + box.height + 0.5);
    }

    await writeSettings({"nbook.editor/wrapTabs": false});
    await expect(strip).not.toHaveAttribute("data-wrap", "");
    await expect.poll(async () => (await strip.boundingBox())!.height).toBe(40);
    await expect(activeTab).toBeVisible();
    await closeAll(page);
});

test("拖动标签：组内换位置、拖到另一组的标签条、拖到正文右边拆出新组；Escape 取消；按在关闭按钮上不起拖", async ({page}) => {
    await page.setViewportSize({width: 1440, height: 900});
    await open(page);
    await closeAll(page);
    for (const name of ["a", "b", "c"]) await item(page, `project://notes/${name}.md`).dblclick();
    const groups = page.locator("[data-editor-group]");
    const names = (index: number) => heads(page).nth(index).locator("[data-editor-tab-label]").allTextContents();
    const tab = (index: number, name: string) => heads(page).nth(index).locator("[data-editor-tab]").filter({hasText: name});
    /** 按住 from 拖到 to 的某一点再松手；`before` 在松手前做（例如按 Escape）。 */
    const drag = async (from: {x: number; y: number}, to: {x: number; y: number}, before?: () => Promise<void>) => {
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(from.x + 10, from.y, {steps: 2});
        await page.mouse.move(to.x, to.y, {steps: 8});
        await expect(page.locator(DROP_SHOWN)).toHaveCount(1);
        await before?.();
        await page.mouse.up();
    };
    const center = async (locator: ReturnType<typeof tab>) => {
        const box = await locator.boundingBox();
        if (box === null) throw new Error("没有盒");
        return {x: box.x + box.width / 2, y: box.y + box.height / 2, box};
    };

    // 组内：把 c 拖到 a 的左半边，排到最前。拖动中指针右下跟着写着 c.md 的拖影，松手后撤下。
    const a = await center(tab(0, "a.md"));
    const ghost = page.locator("[data-workbench-drag-ghost]");
    await drag(await center(tab(0, "c.md")), {x: a.box.x + 4, y: a.y}, async () => {
        await expect(ghost).toHaveText("c.md");
        const box = await ghost.boundingBox();
        expect(box).not.toBeNull();
        expect(Math.round(box!.x - (a.box.x + 4))).toBe(12);
        expect(Math.round(box!.y - a.y)).toBe(12);
    });
    await expect(ghost).toHaveCount(0);
    await expect.poll(() => names(0)).toEqual(["c.md", "a.md", "b.md"]);

    // Escape：拖到别处后按 Escape，什么都不变。
    await drag(await center(tab(0, "c.md")), {x: (await center(tab(0, "b.md"))).box.x + (await center(tab(0, "b.md"))).box.width - 4, y: a.y}, async () => {
        await page.keyboard.press("Escape");
        await expect(page.locator(DROP_SHOWN)).toHaveCount(0);
        await expect(ghost).toHaveCount(0);
    });
    await expect.poll(() => names(0)).toEqual(["c.md", "a.md", "b.md"]);

    // 拖动中结构变了（按 Ctrl+W 关掉了活动的 c.md）：整场取消，松手不写。
    await tab(0, "c.md").click();
    await drag(await center(tab(0, "c.md")), {x: (await center(tab(0, "b.md"))).box.x + (await center(tab(0, "b.md"))).box.width - 4, y: a.y}, async () => {
        await page.keyboard.press("Control+w");
        await expect(tab(0, "c.md")).toHaveCount(0);
        await page.mouse.move(a.box.x + a.box.width - 4, a.y, {steps: 2});
        await expect(page.locator(DROP_SHOWN)).toHaveCount(0);
    });
    await expect.poll(() => names(0)).toEqual(["a.md", "b.md"]);
    await item(page, "project://notes/c.md").dblclick();
    await tab(0, "c.md").waitFor();
    await drag(await center(tab(0, "c.md")), {x: a.box.x + 4, y: a.y});
    await expect.poll(() => names(0)).toEqual(["c.md", "a.md", "b.md"]);

    // 按在关闭按钮上拖：不起拖，松手只是点了关闭。
    const close = page.locator(`[data-editor-tab-close="${await tab(0, "b.md").getAttribute("data-editor-tab") ?? ""}"]`);
    const closeBox = await close.boundingBox();
    if (closeBox === null) throw new Error("没有关闭按钮");
    await page.mouse.move(closeBox.x + closeBox.width / 2, closeBox.y + closeBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(closeBox.x - 120, closeBox.y + 4, {steps: 6});
    await expect(page.locator(DROP_SHOWN)).toHaveCount(0);
    await page.mouse.up();

    // 拖到正文的右边：拆出新组，c 移过去。
    const content = await groups.nth(0).locator("[data-editor-content]").boundingBox();
    if (content === null) throw new Error("没有正文区");
    await drag(await center(tab(0, "c.md")), {x: content.x + content.width - 10, y: content.y + content.height / 2});
    await expect(groups).toHaveCount(2);
    await expect.poll(() => names(1)).toEqual(["c.md"]);
    await expect(groups.nth(1)).toHaveAttribute("data-editor-group-active", "");

    // 拖到另一组的标签条末尾：a 移到右组，左组剩 b。
    const strip = await heads(page).nth(1).locator("[data-editor-tabs]").boundingBox();
    if (strip === null) throw new Error("没有标签条");
    await drag(await center(tab(0, "a.md")), {x: strip.x + strip.width - 60, y: strip.y + 17});
    await expect.poll(() => names(1)).toEqual(["c.md", "a.md"]);
    await expect.poll(() => names(0)).toEqual(["b.md"]);
    await closeAll(page);
});

test("只有一个标签的组拖到紧贴它的那条边：放下去还是现在的样子，不重建组、没有过渡；拖到另一边才换位置（输出 55、验收 30）", async ({page}) => {
    await page.emulateMedia({reducedMotion: "no-preference"});
    // 看的是落点指示的提示与高亮：实时布局没有这些。
    await writeSettings({"nbook.workbench/dragFeel": "indicator"});
    await page.setViewportSize({width: 1440, height: 900});
    await open(page);
    await closeAll(page);
    await item(page, "project://notes/a.md").dblclick();
    await expect(tabs(page)).toHaveCount(1);
    await tabs(page).first().focus();
    await page.keyboard.press("Control+\\");
    const groups = page.locator("[data-editor-group]");
    await expect(groups).toHaveCount(2);
    const moving = page.locator("[data-grid-scope] [data-moving]");
    await expect(moving).toHaveCount(0);
    // 按摆放的先后：组在内容层里，DOM 顺序不跟着树走（移动时不搬节点，内容不重建）。
    const idsOf = () => groups.evaluateAll((elements) => [...elements].sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left).map((element) => (element as HTMLElement).dataset.editorGroup));
    const before = await idsOf();
    const edgeOf = async (index: number, edge: "left" | "right") => {
        const box = await groups.nth(index).locator("[data-editor-content]").boundingBox();
        if (box === null) throw new Error("没有正文区");
        return {x: edge === "left" ? box.x + 10 : box.x + box.width - 10, y: box.y + box.height / 2};
    };
    const dragRightTabTo = async (to: {x: number; y: number}) => {
        const from = await heads(page).nth(1).locator("[data-editor-tab]").first().boundingBox();
        if (from === null) throw new Error("没有标签");
        await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
        await page.mouse.down();
        await page.mouse.move(from.x + from.width / 2 - 12, from.y + from.height / 2 + 8, {steps: 3});
        await page.mouse.move(to.x, to.y, {steps: 8});
    };

    // 右组唯一的标签拖到左组的右边：落点写“原位”，亮的是右组自己，不是左组的半边；松手什么都不变。
    await dragRightTabTo(await edgeOf(0, "right"));
    await expect(page.locator("[data-drop-feedback-label]")).toHaveText("原位");
    const rightGroup = await groups.nth(1).boundingBox();
    // 高亮比组内缩一点；它在右组里、差不多和右组一样宽，不是左组的半边。
    await expect.poll(async () => {
        const area = await page.locator("[data-drop-feedback-area]").boundingBox();
        return area !== null && rightGroup !== null && area.x >= rightGroup.x && area.x + area.width <= rightGroup.x + rightGroup.width && area.width > rightGroup.width * 0.9;
    }).toBe(true);
    await page.mouse.up();
    expect(await moving.count()).toBe(0);
    expect(await idsOf()).toEqual(before);

    // 拖到左组的左边：真的换到左边，左组让出位置。
    await dragRightTabTo(await edgeOf(0, "left"));
    await expect(page.locator("[data-drop-feedback-label]")).toHaveText("拆到这一边");
    await page.mouse.up();
    await expect(moving.first()).toHaveAttribute("data-moving", "");
    await expect.poll(async () => (await idsOf())[1]).toBe(before[0]);
    await closeAll(page);
});

test("拖动标签时按键归拖动；失去捕获、窗口失焦、焦点移到工作台外都取消且不写，松手不选中标签（docs/specs/ui/layout-drag.md 验收 1、4）", async ({page}) => {
    await page.setViewportSize({width: 1440, height: 900});
    await open(page);
    await closeAll(page);
    for (const name of ["a", "b", "c"]) await item(page, `project://notes/${name}.md`).dblclick();
    const selected = () => page.locator("[data-editor-tab][aria-selected=\"true\"] [data-editor-tab-label]").textContent();
    const ghost = page.locator("[data-workbench-drag-ghost]");
    const order = () => labels(page).allTextContents();
    const before = await order();
    const box = await tabs(page).filter({hasText: "a.md"}).boundingBox();
    if (box === null) throw new Error("标签不在页面上");
    const from = {x: box.x + box.width / 2, y: box.y + box.height / 2};
    const grab = async (): Promise<void> => {
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(from.x + 10, from.y, {steps: 2});
        await expect(ghost).toBeVisible();
    };
    /** 回到按下的标签上松手：click 要被吞掉，选中的标签不变。 */
    const releaseOnSource = async (active: string | null): Promise<void> => {
        await expect(ghost).toHaveCount(0);
        await page.mouse.move(from.x, from.y);
        await page.mouse.up();
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        expect(await selected()).toBe(active);
        expect(await order()).toEqual(before);
    };

    await grab();
    const active = await selected();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("End");
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(await selected()).toBe(active);

    // 捕获的取得与释放都在下一个指针事件时才生效：先动一下让捕获真的到根上，释放之后再动一下让 `lostpointercapture` 派发出来。
    await page.mouse.move(from.x + 11, from.y);
    await page.locator(".workbench-shell-host").evaluate((host) => host.releasePointerCapture(1));
    await page.mouse.move(from.x + 12, from.y);
    await releaseOnSource(active);

    // 窗口失焦：无头 Chrome 没有真实的窗口失焦，派发窗口自己的 blur。
    await tabs(page).filter({hasText: "c.md"}).click();
    await grab();
    const blurred = await selected();
    await page.evaluate(() => window.dispatchEvent(new FocusEvent("blur")));
    await releaseOnSource(blurred);

    await tabs(page).filter({hasText: "b.md"}).click();
    await grab();
    const next = await selected();
    // 拖动的根是整个工作台：焦点在工作台里面换地方不算（放到别的面板本来就要经过它们）。
    await page.evaluate(() => {
        const outside = document.createElement("button");
        outside.dataset.outsideShell = "";
        document.body.append(outside);
        outside.focus();
    });
    await releaseOnSource(next);
    await page.evaluate(() => document.querySelector("[data-outside-shell]")?.remove());
    await closeAll(page);
});

test("提示条占着组的顶部时，正文让出位置：底部不被裁掉", async ({page}) => {
    await page.setViewportSize({width: 1440, height: 900});
    await open(page);
    await closeAll(page);
    await item(page, "project://notes/a.md").dblclick();
    await expect(page.locator("[data-editor-group]")).toHaveCount(1);
    const bottoms = () => page.evaluate(() => ({
        group: Math.round(document.querySelector("[data-editor-group]")!.getBoundingClientRect().bottom),
        content: Math.round(document.querySelector("[data-editor-content]")!.getBoundingClientRect().bottom),
    }));
    const before = await bottoms();
    // 真实的提示条要靠特定的失败才出现，这里在组的顶部放一条同样的块级元素，量的是布局关系。
    await page.evaluate(() => {
        const notice = document.createElement("p");
        notice.dataset.fakeNotice = "";
        notice.className = "flex shrink-0 items-center gap-2 border-b px-3 py-1.5 text-xs";
        notice.textContent = "提示条";
        document.querySelector("[data-editor-group]")!.prepend(notice);
    });
    await expect.poll(bottoms).toEqual(before);
    await page.evaluate(() => document.querySelector("[data-fake-notice]")?.remove());
    await closeAll(page);
});

test("组与组之间不画线：两组在同一座岛上，两张纸之间露出的岛底色就是分界（docs/specs/workbench/editor.md 输出 2、docs/specs/ui/workbench-layout.md 输出 52）", async ({page}) => {
    await page.setViewportSize({width: 1440, height: 900});
    await open(page);
    await closeAll(page);
    await item(page, "project://notes/a.md").dblclick();
    await expect(tabs(page)).toHaveCount(1);
    await tabs(page).first().focus();
    await page.keyboard.press("Control+\\");
    await expect(page.locator("[data-editor-group]")).toHaveCount(2);
    const seam = page.locator("[data-sash-kind=\"editors\"] .sash-seam");
    await expect(seam).toHaveCount(1);
    expect(await seam.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
    // 两组的卡片连成一座岛，中间只夹着 1px 的分隔线；两张纸之间隔着主题的一整条缝。
    const boxes = await page.locator("[data-editor-group]").evaluateAll((nodes) => nodes.map((node) => {
        const card = document.querySelector(`[data-shell-card="${(node as HTMLElement).dataset.editorGroup ?? ""}"]`)!.getBoundingClientRect();
        const paper = node.getBoundingClientRect();
        return {card: {left: card.left, right: card.right}, paper: {left: paper.left, right: paper.right}};
    }).sort((a, b) => a.paper.left - b.paper.left));
    const [first, second] = boxes;
    const gap = await page.locator("[data-workbench-surface]").evaluate((element) => Number.parseFloat(getComputedStyle(element).getPropertyValue("--shell-gap")));
    expect(gap).toBeGreaterThan(0);
    expect(Math.abs(second!.paper.left - first!.paper.right - gap)).toBeLessThan(1);
    expect(second!.card.left - first!.card.right).toBeLessThanOrEqual(1);
    await closeAll(page);
});

test("拆分的过渡：旧组的标签条与正文跟着外框变窄，不露空白；新组一开始就是最终宽度，从右边滑入（docs/specs/ui/nested-grid.md 输出 37、38、39）", async ({page}) => {
    await page.emulateMedia({reducedMotion: "no-preference"});
    await page.setViewportSize({width: 1440, height: 900});
    await open(page);
    await closeAll(page);
    await item(page, "project://notes/a.md").dblclick();
    await expect(tabs(page)).toHaveCount(1);
    // 放慢：断言“还没走到终点”不靠赶在缓出的前几帧读到。
    await page.addStyleTag({content: ":root { --motion-layout: 4000ms !important; }"});
    await tabs(page).first().focus();
    await page.keyboard.press("Control+\\");
    await expect(page.locator("[data-editor-group]")).toHaveCount(2);
    // 组在内容层里，和叶外框是兄弟元素（docs/specs/ui/nested-grid.md 输出 80）。
    const during = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-editor-group]")].map((group) => ({
        frame: document.querySelector(`[data-leaf="${group.dataset.editorGroup ?? ""}"]`)!.getBoundingClientRect(),
        group: group.getBoundingClientRect(),
    })));
    expect(during).toHaveLength(2);
    const [old, fresh] = during as [typeof during[0], typeof during[0]];
    // 组和外框一起变窄：只差卡片内缩的那点缝，不露出一大块空白。
    expect(Math.abs(old.group.width - old.frame.width)).toBeLessThan(10);
    await expect(page.locator("[data-grid-scope] [data-moving]")).toHaveCount(0);
    const final = await page.locator("[data-editor-group]").evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().width));
    expect(old.frame.width).toBeGreaterThan((final[0] as number) + 20);
    expect(Math.abs(fresh.group.width - (final[1] as number))).toBeLessThan(1);
    expect(fresh.frame.width).toBeLessThan((final[1] as number) - 20);
    await closeAll(page);
});

test("扁平渲染：拆分时原来的组不重建；F6 先在组之间走，走到头交给外壳（docs/specs/ui/nested-grid.md）", async ({page}) => {
    await page.setViewportSize({width: 1440, height: 900});
    await open(page);
    await closeAll(page);
    await item(page, "project://notes/a.md").dblclick();
    const groups = page.locator("[data-editor-group]");
    const first = groups.first();
    await expect((await headOfGroup(first)).locator("[data-editor-tab]")).toHaveCount(1);
    await first.evaluate((element) => {
        (element as HTMLElement & {__testSame?: boolean}).__testSame = true;
    });
    await (await headOfGroup(first)).locator("[data-editor-tab]").first().focus();
    await page.keyboard.press("Control+\\");
    await expect(groups).toHaveCount(2);
    expect(await page.locator("[data-editor-group]").evaluateAll((elements) => elements.some((element) => (element as HTMLElement & {__testSame?: boolean}).__testSame === true))).toBe(true);

    // 焦点可以在头（标签）里，也可以在正文里：两个根都按组 id 认出是哪一组。
    const groupOfFocus = () => page.evaluate(() => {
        const root = document.activeElement?.closest<HTMLElement>("[data-editor-group], [data-editor-group-head]");
        return root?.dataset.editorGroup ?? root?.dataset.editorGroupHead ?? null;
    });
    await (await headOfGroup(groups.first())).locator("[data-editor-tab]").first().focus();
    const left = await groupOfFocus();
    await page.keyboard.press("F6");
    const right = await groupOfFocus();
    expect(right).not.toBeNull();
    expect(right).not.toBe(left);
    await page.keyboard.press("F6");
    expect(await groupOfFocus()).toBeNull();
    await page.keyboard.press("Shift+F6");
    expect(await groupOfFocus()).toBe(right);
    await closeAll(page);
});

test.describe("触摸（docs/specs/ui/layout-drag.md 验收 5）", () => {
    test.use({hasTouch: true});

    test("标签上按下带 1 px 抖动，按住后拖到别的标签前：不被隐式捕获的换手取消，顺序变了", async ({page}) => {
        await page.setViewportSize({width: 1440, height: 900});
        await open(page);
        await closeAll(page);
        for (const name of ["a", "b", "c"]) await item(page, `project://notes/${name}.md`).dblclick();
        const boxOf = async (name: string) => {
            const box = await tabs(page).filter({hasText: name}).boundingBox();
            if (box === null) throw new Error("标签不在页面上");
            return box;
        };
        const c = await boxOf("c.md");
        const a = await boxOf("a.md");
        const from = {x: c.x + c.width / 2, y: c.y + c.height / 2};
        const to = {x: a.x + 4, y: a.y + a.height / 2};
        const cdp = await page.context().newCDPSession(page);
        await cdp.send("Input.dispatchTouchEvent", {type: "touchStart", touchPoints: [from]});
        await cdp.send("Input.dispatchTouchEvent", {type: "touchMove", touchPoints: [{x: from.x + 1, y: from.y}]});
        await expect(page.locator("[data-workbench-drag-ghost]")).toBeVisible();
        for (const ratio of [0.25, 0.5, 0.75, 1]) {
            await cdp.send("Input.dispatchTouchEvent", {type: "touchMove", touchPoints: [{x: from.x + (to.x - from.x) * ratio, y: from.y + (to.y - from.y) * ratio}]});
        }
        await expect(page.locator(DROP_SHOWN)).toHaveCount(1);
        await cdp.send("Input.dispatchTouchEvent", {type: "touchEnd", touchPoints: []});
        await expect.poll(() => labels(page).allTextContents()).toEqual(["c.md", "a.md", "b.md"]);
        await closeAll(page);
    });
});

test("头在外框里：正文从头下面开始；标签再多头也不长高，正文不挪（docs/specs/ui/workbench-layout.md 输出 21）", async ({page}) => {
    await page.setViewportSize({width: 900, height: 800});
    await open(page);
    await closeAll(page);
    await item(page, "project://notes/a.md").dblclick();
    /** 同一帧里读：头多高、正文离头的下沿多远。 */
    const measure = () => page.evaluate(() => {
        const headBox = document.querySelector("[data-editor-group-head-active]")!.getBoundingClientRect();
        const bodyBox = document.querySelector("[data-editor-group-active]")!.getBoundingClientRect();
        return {head: headBox.height, top: bodyBox.top, gap: Math.abs(bodyBox.top - headBox.bottom)};
    });
    await expect.poll(async () => (await measure()).gap).toBeLessThan(2);
    const one = await measure();
    for (const name of ["b", "c", "d", "e", "h", "i", "u", "v", "w"]) await item(page, `project://notes/${name}.md`).dblclick();
    await expect(tabs(page)).toHaveCount(10);
    expect(await measure()).toEqual(one);
    await closeAll(page);
});

test("键盘拖标签：有标签滚在外面时，停靠点都在标签条里（docs/specs/ui/workbench-layout.md 输出 31）", async ({page}) => {
    // 放不下十个，条里又看得见好几个。
    await page.setViewportSize({width: 1440, height: 800});
    await open(page);
    await closeAll(page);
    for (const name of ["a", "b", "c", "d", "e", "h", "i", "u", "v", "w"]) await item(page, `project://notes/${name}.md`).dblclick();
    const strip = page.locator("[data-editor-group-head-active] [data-editor-tabs]");
    // 确实有标签滚在外面：不然这个用例什么都没验。
    await expect.poll(async () => (await tabBarLook(strip)).scroll.most).toBeGreaterThan(0);
    const stripBox = (await strip.boundingBox())!;
    await page.locator("[data-editor-group-head-active] [data-editor-tab][aria-selected=\"true\"]").focus();
    await page.keyboard.press("Space");
    await expect(page.locator("[data-workbench-drag-ghost]")).toBeVisible();
    let lines = 0;
    for (let step = 0; step < 14; step += 1) {
        // 第一下回到第一个位置，之后往后走。
        await page.keyboard.press(step === 0 ? "ArrowLeft" : "ArrowRight");
        const line = page.locator("[data-drop-kind='strip'] .nb-layout-drop-feedback__line");
        if (await line.count() === 0) continue;
        lines += 1;
        const box = (await line.first().boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(stripBox.x - 2);
        expect(box.x).toBeLessThanOrEqual(stripBox.x + stripBox.width + 2);
        expect(box.y).toBeGreaterThanOrEqual(stripBox.y - 2);
        expect(box.y + box.height).toBeLessThanOrEqual(stripBox.y + stripBox.height + 2);
    }
    // 确实走到了标签条上的位置：不是每一步都空过。
    expect(lines).toBeGreaterThan(0);
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-workbench-drag-ghost]")).toHaveCount(0);
    await closeAll(page);
});

test("拖动的边界：有标签滚在右边外面时，拖到看得见的最后一个后面落在它的后继之前；只有一个固定标签的组，拖到正文中央是添加为标签，放下固定不变", async ({page}) => {
    // 要看得见几个标签、又放不下十个：被拖的第二个标签不能正好是看得见的最后一个。
    await page.setViewportSize({width: 1440, height: 800});
    await open(page);
    await closeAll(page);
    for (const name of ["a", "b", "c", "d", "e", "h", "i", "u", "v", "w"]) await item(page, `project://notes/${name}.md`).dblclick();
    const strip = page.locator("[data-editor-group-head-active] [data-editor-tabs]");
    // 选中的是最后打开的那一张：从它走到第一张，条滚回最左。
    await page.locator("[data-editor-group-head-active] [data-editor-tab][aria-selected=\"true\"]").focus();
    await page.keyboard.press("Home");
    await expect.poll(async () => (await tabBarLook(strip)).scroll).toMatchObject({left: 0});
    expect((await tabBarLook(strip)).scroll.most).toBeGreaterThan(0);
    const names = () => page.locator("[data-editor-group-head-active] [data-editor-tab-label]").allTextContents();
    const edge = await strip.evaluate((element) => {
        const frames = [...element.querySelectorAll("[data-editor-tab]")].map((tab) => tab.parentElement!);
        // 右端 24px 是边缘滚动的带子：取整张都在它左边的最后一个。
        const end = element.querySelector('[data-tab-row="normal"]')!.getBoundingClientRect().right - 30;
        const index = frames.findLastIndex((frame) => frame.getBoundingClientRect().right <= end);
        const box = frames[index]!.getBoundingClientRect();
        return {index, right: box.right, y: box.top + box.height / 2, name: frames[index]!.querySelector("[data-editor-tab-label]")!.textContent, next: frames[index + 1]!.querySelector("[data-editor-tab-label]")!.textContent};
    });
    // 露面的至少有三个：被拖的第二个不能正好是最后一个。
    expect(edge.index).toBeGreaterThanOrEqual(2);
    // 拖第二个标签到这个标签的右缘：落在它后继之前，不是整行末尾。
    const source = page.locator("[data-editor-group-head-active] [data-editor-tab]").nth(1);
    const dragged = (await source.textContent())?.trim() ?? "";
    const from = await source.boundingBox();
    if (from === null) throw new Error("没有标签");
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2, {steps: 2});
    await page.mouse.move(edge.right - 3, edge.y, {steps: 8});
    await page.mouse.up();
    await expect.poll(async () => {
        const after = await names();
        return after.indexOf(dragged) === after.indexOf(edge.next ?? "") - 1 && after.indexOf(dragged) === after.indexOf(edge.name ?? "") + 1;
    }).toBe(true);
    await closeAll(page);

    // 只有一个固定标签：本组是最后一个编辑组，摘掉它留成空组，正文中央是添加为标签（docs/specs/ui/workbench-layout.md 输出 25 第 6 行）；松手回到原处，固定不变。
    await item(page, "project://notes/a.md").dblclick();
    await page.locator("[data-editor-tab]").filter({hasText: "a.md"}).click({button: "right"});
    await page.getByRole("menu").getByRole("menuitem", {name: "固定", exact: true}).click();
    await expect(page.locator("[data-editor-tab-pinned]")).toHaveCount(1);
    const tab = await page.locator("[data-editor-tab]").filter({hasText: "a.md"}).boundingBox();
    const content = await page.locator("[data-editor-group-active] [data-editor-content]").boundingBox();
    if (tab === null || content === null) throw new Error("没有盒");
    await page.mouse.move(tab.x + tab.width / 2, tab.y + tab.height / 2);
    await page.mouse.down();
    await page.mouse.move(tab.x + tab.width / 2 + 10, tab.y + tab.height / 2, {steps: 2});
    await page.mouse.move(content.x + content.width / 2, content.y + content.height / 2, {steps: 8});
    await expect(page.locator("[data-drop-kind=\"center\"]")).toHaveCount(1);
    await expect(page.locator("[data-drop-feedback-label]")).toHaveText("添加为标签");
    await page.mouse.up();
    await expect(page.locator("[data-editor-tab-pinned]")).toHaveCount(1);
    await page.locator("[data-editor-tab-unpin]").click();
    await expect(page.locator("[data-editor-tab-pinned]")).toHaveCount(0);
    await closeAll(page);
});

test("编辑器标签浮动（docs/specs/ui/workbench-layout.md 输出 39）：拖到标题栏上松手开窗，是同一个视图，接着输入、撤销都还在；回到停靠并回树里；关到空后焦点回树里的组", async ({page}) => {
    await writeSettings(MANUAL_SAVE);
    await page.setViewportSize({width: 1600, height: 900});
    await open(page);
    await closeAll(page);
    for (const name of ["a", "b"]) await item(page, `project://notes/${name}.md`).dblclick();
    const windows = page.locator("[data-workbench-surface] > [data-grid-scope] > [data-leaf][data-float]");
    const titlebar = await page.locator("[data-shell-titlebar]").boundingBox();
    if (titlebar === null) throw new Error("没有标题栏");
    // 让 b 有一段撤销历史：撤销栈跟着实例走，实例不重建才在。
    const prose = page.locator("[data-editor-prose]:visible").first();
    await prose.click();
    await page.keyboard.type("浮动前");
    const node = await page.locator("[data-editor-prose]:visible").first().elementHandle();
    await dragFrom(page, tabs(page).filter({hasText: "b.md"}), {x: titlebar.x + titlebar.width / 2, y: titlebar.y + titlebar.height / 2}, async () => {
        await expect(page.locator(DROP_SHOWN)).toHaveAttribute("data-drop-kind", "float");
    });
    await expect(windows).toHaveCount(1);
    await expect(page.locator("[data-editor-group]")).toHaveCount(2);
    const panel = await windows.getAttribute("data-leaf") ?? "";
    const inWindow = page.locator(`[data-content-leaf="${panel}"] [data-editor-prose]`);
    expect(await inWindow.evaluate((element, other) => element === other, node)).toBe(true);
    await inWindow.click();
    await page.keyboard.type("之后");
    await expect(inWindow).toContainText("浮动前之后");
    await page.keyboard.press("Control+z");
    await expect.poll(async () => inWindow.textContent()).not.toContain("之后");
    await expect(inWindow).toContainText("浮动前");

    // 编辑组的头只有“回到停靠”这一个框架按钮：回到树序最后一个编辑组。
    const dock = page.locator(`[data-editor-group-head="${panel}"] [data-panel-action="nbook.view.dock"]`);
    await expect(dock).toHaveCount(1);
    await dock.click();
    await expect(windows).toHaveCount(0);
    await expect(page.locator("[data-editor-group]")).toHaveCount(1);
    await expect(tabs(page)).toHaveCount(2);

    // 再浮出来，关掉：窗没了，焦点回树里的组。
    await dragFrom(page, tabs(page).filter({hasText: "b.md"}), {x: titlebar.x + titlebar.width / 2, y: titlebar.y + titlebar.height / 2});
    await expect(windows).toHaveCount(1);
    await tabs(page).filter({hasText: "b.md"}).focus();
    await page.keyboard.press("Delete");
    await page.locator("[data-editor-close-dialog] [data-alert-alternate]").click();
    await expect(windows).toHaveCount(0);
    await expect(page.locator("[data-editor-group]")).toHaveCount(1);
    await expect(page.locator("[data-editor-group-head-active]")).toHaveCount(1);
    await closeAll(page);
});

test("编辑器标签和工具面板（docs/specs/ui/workbench-layout.md 输出 26、27，验收 10）：工具面板的标题、中央与外缘都没有落点；单个标签的组整块移动，组与控件不重建；工具视图在编辑组的缝上、中央与外缘也没有落点", async ({page}) => {
    await page.setViewportSize({width: 1600, height: 900});
    await open(page);
    await closeAll(page);
    for (const name of ["a", "b"]) await item(page, `project://notes/${name}.md`).dblclick();
    const groups = page.locator("[data-editor-group]");
    const leftOf = (locator: ReturnType<Page["locator"]>) => locator.evaluate((element) => Math.round(element.getBoundingClientRect().left));
    const dragTab = (name: string, to: {x: number; y: number}, before?: () => Promise<void>) => dragFrom(page, tabs(page).filter({hasText: name}), to, before);
    const noDrop = () => rejectedHere(page);

    // 工具面板的标题（侧栏这一列只有标题）、中央、上下缘：编辑器标签都没有落点，只能浮动。
    // 侧栏是“项目”的几个分节：拿文件视图那一节。
    const head = await page.locator("[data-panel-head]:has([data-panel-tab=\"view:nbook.explorer\"])").boundingBox();
    const sidebar = await page.locator(`[data-leaf="${await explorerSection(page)}"]`).boundingBox();
    if (head === null || sidebar === null) throw new Error("没有侧栏");
    await dragTab("b.md", {x: head.x + 20, y: head.y + head.height / 2}, noDrop);
    await dragTab("b.md", {x: sidebar.x + sidebar.width / 2, y: sidebar.y + sidebar.height / 2}, noDrop);
    await dragTab("b.md", {x: sidebar.x + sidebar.width / 2, y: sidebar.y + sidebar.height - 12}, noDrop);
    await dragTab("b.md", {x: sidebar.x + 10, y: sidebar.y + sidebar.height / 2}, noDrop);
    await expect(groups).toHaveCount(1);
    await expect(tabs(page)).toHaveCount(2);

    // 往本组的右缘拆出新组：b 单独一组，在 a 的右边。
    // 正文里没有标签的字：组按 id 认（此时只有一个组）。
    const firstId = (await groups.first().getAttribute("data-editor-group")) ?? "";
    const other = page.locator(`[data-editor-group="${firstId}"]`);
    const firstContent = await other.locator("[data-editor-content]").boundingBox();
    if (firstContent === null) throw new Error("没有正文区");
    await dragTab("b.md", {x: firstContent.x + firstContent.width - 10, y: firstContent.y + firstContent.height / 2}, async () => {
        await expect(page.locator("[data-drop-kind=\"edge\"]")).toHaveCount(1);
    });
    await expect(groups).toHaveCount(2);
    const id = (await page.locator("[data-editor-group-active]").getAttribute("data-editor-group")) ?? "";
    expect(id).not.toBe(firstId);
    const lone = page.locator(`[data-editor-group="${id}"]`);
    await expect(lone).toHaveAttribute("data-editor-group-active", "");
    expect(await leftOf(lone)).toBeGreaterThan(await leftOf(other));

    // 单个标签的组移到另一组左边：同一块面板，组和控件都是原来的 DOM，输入还在。
    await lone.locator("[data-editor-prose]").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("改");
    await lone.evaluate((element) => {
        (element as HTMLElement & {__testSame?: boolean}).__testSame = true;
        (element.querySelector("[data-editor-prose]") as HTMLElement & {__testSame?: boolean}).__testSame = true;
    });
    const content = await other.locator("[data-editor-content]").boundingBox();
    if (content === null) throw new Error("没有正文区");
    await dragTab("b.md", {x: content.x + 10, y: content.y + content.height / 2});
    await expect.poll(async () => await leftOf(lone) < await leftOf(other)).toBe(true);
    expect(await lone.getAttribute("data-editor-group")).toBe(id);
    expect(await lone.evaluate((element) => [(element as HTMLElement & {__testSame?: boolean}).__testSame, (element.querySelector("[data-editor-prose]") as HTMLElement & {__testSame?: boolean}).__testSame])).toEqual([true, true]);
    await expect(lone.locator("[data-editor-prose]")).toContainText("改");

    // 工具视图：编辑组的标签条、中央、外缘和两组之间的缝都没有落点，松手不动。
    const explorer = page.locator("[data-panel-tab=\"view:nbook.explorer\"]");
    const explorerLeft = await leftOf(explorer);
    const explorerHome = await explorerSection(page);
    const seam = await page.locator("[data-sash-kind=\"editors\"]").boundingBox();
    const strip = await headOf(page, firstId).locator("[data-editor-tabs]").boundingBox();
    const body = await other.locator("[data-editor-content]").boundingBox();
    if (seam === null || strip === null || body === null) throw new Error("没有缝、标签条或正文区");
    await dragFrom(page, explorer, {x: seam.x + seam.width / 2, y: seam.y + seam.height / 2}, noDrop);
    await dragFrom(page, explorer, {x: strip.x + strip.width - 20, y: strip.y + strip.height / 2}, noDrop);
    await dragFrom(page, explorer, {x: body.x + body.width / 2, y: body.y + body.height / 2}, noDrop);
    await dragFrom(page, explorer, {x: body.x + body.width - 10, y: body.y + body.height / 2}, noDrop);
    await expect(groups).toHaveCount(2);
    expect(await leftOf(explorer)).toBe(explorerLeft);
    expect(await explorerSection(page)).toBe(explorerHome);
    await headOf(page, id).locator("[data-editor-tab-close]").click();
    const discard = page.locator("[data-editor-close-dialog] [data-alert-alternate]");
    if (await discard.isVisible()) await discard.click();
    await closeAll(page);
});

test("编辑器标签的落点（docs/specs/ui/workbench-layout.md 输出 25、26，验收 10）：放到活动栏没有落点；缝上归编辑组，工具视图在缝上归侧栏；编辑组下面挨着面板时下缘拆的是这一组，面板高度不变", async ({page}) => {
    await page.setViewportSize({width: 1600, height: 900});
    await open(page);
    await closeAll(page);
    for (const name of ["a", "b"]) await item(page, `project://notes/${name}.md`).dblclick();
    const groups = page.locator("[data-editor-group]");
    const dragTab = (name: string, to: {x: number; y: number}, before?: () => Promise<void>) => dragFrom(page, tabs(page).filter({hasText: name}), to, before);
    const explorer = page.locator("[data-panel-tab=\"view:nbook.explorer\"]");
    const center = async (locator: Locator): Promise<{x: number; y: number}> => {
        const box = await locator.boundingBox();
        if (box === null) throw new Error("元素没有盒子");
        return {x: box.x + box.width / 2, y: box.y + box.height / 2};
    };

    // 活动栏不接收编辑器标签（资源管理器在“项目”这个容器里）。
    await dragTab("b.md", await center(page.locator("[data-tool-entry=\"nbook.workbench.project\"]")), () => noDropShown(page));
    await expect(tabs(page)).toHaveCount(2);

    // 侧栏和编辑组之间的缝：工具视图归侧栏，编辑器标签归编辑组。
    // 侧栏显示几个分节，挨着编辑区的是区域的分支：只认编辑区那一侧。
    const sash = await page.getByRole("separator", {name: /^调整 \S+ 与 (?:center|g0) 的宽度$/u}).boundingBox();
    if (sash === null) throw new Error("没有侧栏与编辑区之间的分隔线");
    const seamX = sash.x + sash.width / 2;
    const seamY = sash.y + sash.height / 2;
    // 缝的这一侧在资源管理器那一节的高度范围里只有它；在它的下半段量，结果唯一。
    const explorerBox = await page.locator(`[data-leaf="${await explorerSection(page)}"]`).boundingBox();
    if (explorerBox === null) throw new Error("没有资源管理器那一节");
    const lowY = explorerBox.y + explorerBox.height * 0.75;
    // 缝左边归侧栏：分节没有外缘窄带，靠右缘也按前后两半算（输出 25 第 7 行，验收 10）。拖的就是资源管理器，放到它自己后面是原位（输出 28）。
    await dragFrom(page, explorer, {x: seamX - 2, y: lowY}, async () => {
        await expect(page.locator("[data-drop-kind=\"noop\"]")).toHaveCount(1);
        await page.keyboard.press("Escape");
    });
    // 缝里整条都归侧栏（编辑区不收工具视图，缝里不留死区），进到编辑区的卡片里才是拒绝。
    const editorCard = await page.locator(`[data-shell-card="${await groups.first().getAttribute("data-editor-group") ?? ""}"]`).boundingBox();
    if (editorCard === null) throw new Error("没有编辑区的卡片");
    await dragFrom(page, explorer, {x: seamX + 2, y: lowY}, async () => {
        await expect(page.locator("[data-drop-kind=\"noop\"]")).toHaveCount(1);
        await page.keyboard.press("Escape");
    });
    await dragFrom(page, explorer, {x: editorCard.x + 2, y: lowY}, () => rejectedHere(page));
    // 缝右边 2px 在编辑组的左缘窄带里，松手会拆出新组：看到落点就用 Escape 取消，后面接着用这一个组。
    await dragTab("b.md", {x: seamX + 2, y: seamY}, async () => {
        await expect(page.locator(DROP_SHOWN)).toHaveCount(1);
        await page.keyboard.press("Escape");
    });
    await expect(groups).toHaveCount(1);

    // 把资源管理器移进底部面板的新容器（右键分节标题的“移动到”，输出 23；底部面板默认隐藏，里面只有不让区域显示的通知、后台任务，views.md 输出 18）：编辑组的下面挨着面板。
    await explorer.click({button: "right"});
    await page.getByRole("menu").getByRole("menuitem", {name: "新容器（底部面板）", exact: true}).click();
    await expect(page.getByRole("menu")).toHaveCount(0);
    const panel = page.locator(`[data-leaf="${await explorerSection(page)}"]`);
    await expect(panel).toBeVisible();
    // 面板刚出现，尺寸还在过渡：等它稳定再量。
    let heightBefore = 0;
    await expect.poll(async () => {
        const previous = heightBefore;
        heightBefore = Math.round((await panel.boundingBox())?.height ?? 0);
        return previous === heightBefore && heightBefore > 32;
    }).toBe(true);

    const body = await groups.first().locator("[data-editor-content]").boundingBox();
    if (body === null) throw new Error("没有正文区");
    await dragTab("b.md", {x: body.x + body.width / 2, y: body.y + body.height - 6}, async () => {
        await expect(page.locator("[data-drop-kind=\"edge\"]")).toHaveCount(1);
        await expect(page.locator("[data-drop-feedback-label]")).toContainText("拆到这一边");
    });
    await expect(groups).toHaveCount(2);
    await expect.poll(async () => Math.round((await panel.boundingBox())!.height)).toBe(heightBefore);
    // 两组仍在面板上面，面板没有被编辑组挤动。
    const panelTop = (await panel.boundingBox())!.y;
    for (let index = 0; index < 2; index += 1) {
        const group = (await groups.nth(index).boundingBox())!;
        expect(group.y + group.height).toBeLessThanOrEqual(panelTop + 2);
    }
    await closeAll(page);
});

test("键盘拖编辑器标签（docs/specs/ui/workbench-layout.md 输出 31）：空格拿起停在原位，方向键换位置，Enter 放下，焦点回到标签；Escape 不动", async ({page}) => {
    await page.setViewportSize({width: 1440, height: 900});
    await open(page);
    await closeAll(page);
    for (const name of ["a", "b", "c"]) await item(page, `project://notes/${name}.md`).dblclick();
    const order = () => labels(page).allTextContents();
    const before = await order();
    const active = page.locator("[data-editor-group-head-active] [data-editor-tab][aria-selected=\"true\"]");
    await active.focus();
    const moved = (await active.textContent())?.trim() ?? "";
    await page.keyboard.press("Space");
    await expect(page.locator("[data-drop-kind=\"noop\"]")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(page.locator(DROP_SHOWN)).toHaveCount(0);
    expect(await order()).toEqual(before);

    await active.focus();
    await page.keyboard.press("Space");
    for (let step = 0; step < 4 && await page.locator("[data-drop-kind=\"strip\"]").count() === 0; step += 1) await page.keyboard.press("ArrowLeft");
    await expect(page.locator("[data-drop-kind=\"strip\"]")).toHaveCount(1);
    await page.keyboard.press("Enter");
    await expect.poll(order).not.toEqual(before);
    await expect.poll(() => page.evaluate(() => document.activeElement?.textContent?.trim() ?? "")).toContain(moved);
    await closeAll(page);
});

test("标签的记录丢了（docs/specs/ui/workbench-layout.md 输出 34）：布局里的标签显示原因，能关掉，别的标签照常恢复", async ({page}) => {
    await page.setViewportSize({width: 1440, height: 900});
    await open(page);
    await closeAll(page);
    for (const name of ["a", "b"]) await item(page, `project://notes/${name}.md`).dblclick();
    const tabIdOf = async (name: string): Promise<string> => (await tabs(page).filter({hasText: name}).getAttribute("data-editor-tab")) ?? "";
    const lostId = await tabIdOf("a.md");
    const keptId = await tabIdOf("b.md");
    const client = await page.evaluate((identity) => localStorage.getItem(identity), CLIENT_IDENTITY_KEY);
    await expect.poll(() => tabsSaved(page, [lostId, keptId])).toBe(true);
    await page.goto("about:blank");
    const db = new DatabaseSync(join(projectDir, ".nbook", "storage.sqlite"));
    try {
        const row = db.prepare("SELECT value FROM records WHERE owner = 'nbook.editor' AND key = 'editor.tabs' AND client = ?").get(client) as {value: string};
        const value = JSON.parse(row.value) as {tabs: Record<string, unknown>};
        delete value.tabs[lostId];
        db.prepare("UPDATE records SET value = ? WHERE owner = 'nbook.editor' AND key = 'editor.tabs' AND client = ?").run(JSON.stringify(value), client);
    } finally {
        db.close();
    }
    await open(page);
    await expect(labels(page)).toHaveText(["打不开的标签", "b.md"]);
    await tabs(page).filter({hasText: "打不开的标签"}).click();
    await expect(page.locator("[data-editor-tab-lost]")).toBeVisible();
    await closeAll(page);
});

test("真实控件的缓冲：Markdown 刚输入就把标签拖到另一组，保存后字在磁盘上；刚输入就“关闭已保存”，这个标签留下", async ({page}) => {
    await writeSettings(MANUAL_SAVE);
    // 拆成两组后每组仍放得下两个标签。
    await page.setViewportSize({width: 1920, height: 900});
    // 用这一例自己的两个文件：保存会改磁盘，别的用例按 fixture 的原文断言。
    await writeFile(join(projectDir, "notes/buffer-a.md"), "甲\n");
    await writeFile(join(projectDir, "notes/buffer-b.md"), "乙\n");
    await open(page);
    await closeAll(page);
    await item(page, "project://notes/buffer-a.md").dblclick();
    await item(page, "project://notes/buffer-b.md").dblclick();
    await page.locator("[data-editor-group-head-active] [data-title-action-key=\"own:split-right\"]").click();
    const groups = page.locator("[data-editor-group]");
    await expect(groups).toHaveCount(2);
    // 左组的 buffer-a.md：输入后立刻拖走（控件的输入还在 150ms 的缓冲里）。
    await heads(page).nth(0).locator("[data-editor-tab]").filter({hasText: "buffer-a.md"}).click();
    await atEnd(page, groups.nth(0).locator("[data-editor-prose]"));
    await page.keyboard.type("改");
    const from = await heads(page).nth(0).locator("[data-editor-tab]").filter({hasText: "buffer-a.md"}).boundingBox();
    const to = await heads(page).nth(1).locator("[data-editor-tabs]").boundingBox();
    if (from === null || to === null) throw new Error("没有盒");
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2, {steps: 2});
    await page.mouse.move(to.x + to.width - 40, to.y + 17, {steps: 6});
    await page.mouse.up();
    await expect(heads(page).nth(1).locator("[data-editor-tab]").filter({hasText: "buffer-a.md"})).toHaveCount(1);
    // 内容项在 DOM 里的次序不随标签移动变：按头找这一组。
    const right = page.locator(`[data-editor-group="${await heads(page).nth(1).getAttribute("data-editor-group-head") ?? ""}"]`);
    await right.locator("[data-editor-prose]").click();
    await page.keyboard.press("Control+s");
    await expect.poll(() => disk("notes/buffer-a.md")).toBe("甲改\n");

    // 右组的 buffer-b.md：输入后立刻右键“关闭已保存”，它有修改，留下。
    await heads(page).nth(1).locator("[data-editor-tab]").filter({hasText: "buffer-b.md"}).click();
    await atEnd(page, right.locator("[data-editor-prose]"));
    await page.keyboard.type("改");
    await heads(page).nth(1).locator("[data-editor-tab]").filter({hasText: "buffer-b.md"}).click({button: "right"});
    await page.getByRole("menu").getByRole("menuitem", {name: "关闭已保存"}).click();
    await expect(heads(page).nth(1).locator("[data-editor-tab]").filter({hasText: "buffer-b.md"})).toHaveCount(1);
    await expect(heads(page).nth(1).locator("[data-editor-tab]").filter({hasText: "buffer-a.md"})).toHaveCount(0);
    await closeAll(page);
});

test("面包屑：作品名 › 目录 › 文件 › 标题；点目录列出子项、选文件在本组打开；点标题列出大纲、选中跳过去；聚焦面包屑后 Escape 回到正文", async ({page}) => {
    await writeFile(join(projectDir, "notes/outline.md"), "# 起\n\n正文一。\n\n## 承\n\n正文二。\n");
    await open(page);
    await closeAll(page);
    await item(page, "project://notes/outline.md").dblclick();
    const crumbs = page.locator("[data-editor-group-active] [data-editor-breadcrumbs]");
    // 方案 A 默认 2 层顶栏：点 Tab 栏右端 Aa 展开融合条后呈现面包屑与格式工具条。
    await expect(crumbs).toHaveCount(0);
    await page.locator("[data-editor-group-head-active] [data-editor-toolbar-toggle]").click();
    const segments = crumbs.locator("[data-breadcrumb-segment]");
    await expect(segments).toHaveCount(4);
    expect(await segments.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-breadcrumb-segment")))).toEqual(["root", "dir", "file", "heading"]);
    await expect(segments.nth(1)).toHaveText("notes");
    await expect(segments.nth(2)).toHaveText("outline.md");
    await expect(segments.nth(3)).toHaveText("起");

    // 标题段：列出大纲，选“承”，光标跳过去，标题段随之变成“承”。
    await segments.nth(3).click();
    const menu = page.getByRole("menu");
    await expect(menu.getByRole("menuitemradio")).toHaveCount(2);
    await menu.getByRole("menuitemradio", {name: "承"}).click();
    await expect(segments.nth(3)).toHaveText("承");

    // 目录段：列出 notes 的子项，选 a.md 在本组打开。
    await segments.nth(1).click();
    await menu.getByRole("menuitemradio", {name: "a.md", exact: true}).click();
    // 这块内容的面包屑随之没了：焦点交给打开的视图，不掉到页面根。
    await expect.poll(() => focusInEditor(page)).toBe(true);
    await expect(page.locator("[data-editor-group-head-active] [data-editor-tab][aria-selected=\"true\"]")).toContainText("a.md");
    await expect(segments.nth(2)).toHaveText("a.md");

    // 命令面板“聚焦面包屑”：焦点到最后一段；Escape 回到正文。
    await page.keyboard.press("Control+Shift+P");
    await page.getByRole("combobox").fill("聚焦面包屑");
    await page.getByRole("option", {name: /聚焦面包屑/u}).first().click();
    await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute("data-breadcrumb-segment"))).toBe("file");
    await page.keyboard.press("Escape");
    await expect.poll(() => page.evaluate(() => document.activeElement?.closest("[data-editor-prose]") !== null)).toBe(true);
    await closeAll(page);
});

test("有未保存的修改时离开页面先请求确认；保存之后不再请求", async ({page}) => {
    await writeSettings(MANUAL_SAVE);
    // 用这一例自己的文件：前面拖动标签的用例在 b.md 里打过字，缺省的失焦时自动保存可能已把它写进磁盘。
    await writeFile(join(projectDir, "notes/leave.md"), "第二章\n");
    await open(page);
    await closeAll(page);
    await item(page, "project://notes/leave.md").dblclick();
    await atEnd(page);
    await page.keyboard.type("x");
    const dialogs: string[] = [];
    page.on("dialog", (dialog) => {
        dialogs.push(dialog.type());
        void dialog.dismiss();
    });
    await page.close({runBeforeUnload: true});
    await expect.poll(() => dialogs).toEqual(["beforeunload"]);
    expect(page.isClosed()).toBe(false);
    await prose(page).click();
    await page.keyboard.press("Control+s");
    await expect.poll(() => disk("notes/leave.md")).toBe("第二章x\n");
    // 磁盘写好了不等于回复到了：保存在途时离开同样要确认。等标签的未保存标记消失（保存完成）再离开。
    await expect(page.locator("[data-editor-tab][aria-selected=\"true\"]")).not.toHaveAttribute("data-editor-tab-dirty", "");
    await page.close({runBeforeUnload: true});
    await expect.poll(() => page.isClosed()).toBe(true);
    expect(dialogs).toEqual(["beforeunload"]);
    // 资源树是虚拟列表：不给后面的用例多留一行。
    await rm(join(projectDir, "notes/leave.md"));
});

test("Markdown：打开、切走、关闭都不改磁盘字节；编辑最后一段后保存，只有那一行变化（含 CRLF、列表标记、ruby 与 frontmatter）", async ({page}) => {
    await open(page);
    await closeAll(page);
    await item(page, "project://notes/dialect.md").dblclick();
    await expect(prose(page)).toContainText("雨下了一整夜。");
    await item(page, "project://notes/h.md").click();
    await page.locator("[data-editor-tab-label]", {hasText: "dialect.md"}).click();
    await expect(prose(page)).toContainText("雨下了一整夜。");
    await closeAll(page);
    expect(await disk("notes/dialect.md")).toBe(DIALECT);

    await item(page, "project://notes/dialect.md").dblclick();
    // 最后一段是正文末尾：Ctrl+End 把光标放到它的末尾再接着写。
    await atEnd(page);
    await page.keyboard.type("天亮了。");
    await page.keyboard.press("Control+s");
    await expect.poll(() => disk("notes/dialect.md")).toBe(DIALECT.replace("雨下了一整夜。", "雨下了一整夜。天亮了。"));
    await closeAll(page);
});

test.describe("Markdown 方言（docs/specs/workspace/markdown-dialect.md 场景 1、2、4）", () => {
    test("场景 1：含全部方言的文件打开不编辑、保存字节不变；只改列表第二项，只有那一个列表重新写出，仍是一个 `*` 列表", async ({page}) => {
        await open(page);
        await closeAll(page);
        await item(page, "project://notes/dialect-all.md").dblclick();
        await expect(prose(page)).toContainText("看了他一眼");
        await page.keyboard.press("Control+s");
        await closeAll(page);
        expect(await disk("notes/dialect-all.md")).toBe(DIALECT_ALL);

        await item(page, "project://notes/dialect-all.md").dblclick();
        await prose(page).locator("li", {hasText: "第二项"}).click();
        await page.keyboard.press("End");
        await page.keyboard.type("改");
        await page.keyboard.press("Control+s");
        await expect.poll(() => disk("notes/dialect-all.md")).toBe(DIALECT_ALL.replace("* 第二项", "* 第二项改"));
        // 不出现控制字符（编解码器内部的转义标记不漏进文件）。
        expect(await disk("notes/dialect-all.md")).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u);
        await closeAll(page);
    });

    test("场景 2：给“走吧。”连引号加粗，保存、关闭再打开仍是粗体，原文是中文友好的 `**`", async ({page}) => {
        await open(page);
        await closeAll(page);
        await item(page, "project://notes/bold.md").dblclick();
        await prose(page).click();
        await page.keyboard.press("Home");
        for (let step = 0; step < 3; step += 1) await page.keyboard.press("ArrowRight");
        for (let step = 0; step < 5; step += 1) await page.keyboard.press("Shift+ArrowRight");
        // 编辑器在 `selectionchange` 时才读页面的选区：等页面选区到位、再过一帧，加粗作用于整个选区。
        await expect.poll(() => page.evaluate(() => globalThis.getSelection()?.toString())).toBe("“走吧。”");
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await page.keyboard.press("Control+b");
        await page.keyboard.press("Control+s");
        await expect.poll(() => disk("notes/bold.md")).toBe("他说：**“走吧。”**然后离开。\n");
        await closeAll(page);
        await item(page, "project://notes/bold.md").dblclick();
        await expect(prose(page).locator("strong")).toHaveText("“走吧。”");
        await closeAll(page);
    });

    test("场景 4：任务列表里回车加一项、勾选一项、保存：原文的复选框都在，新加的项是 `- [ ] `", async ({page}) => {
        await open(page);
        await closeAll(page);
        await item(page, "project://notes/tasks.md").dblclick();
        await prose(page).locator("li", {hasText: "乙"}).click();
        await page.keyboard.press("End");
        await page.keyboard.press("Enter");
        await page.keyboard.type("丙");
        await prose(page).locator("li", {hasText: "甲"}).locator("input[type=checkbox]").check();
        await page.keyboard.press("Control+s");
        await expect.poll(() => disk("notes/tasks.md")).toBe("- [x] 甲\n- [x] 乙\n- [ ] 丙\n");
        await closeAll(page);
    });
});

test("Markdown：A 输入、切到 B 输入、回 A 撤销只作用于 A；重做回来", async ({page}) => {
    await open(page);
    await closeAll(page);
    await item(page, "project://notes/h.md").dblclick();
    await atEnd(page);
    await page.keyboard.type("一");
    await item(page, "project://notes/i.md").dblclick();
    await atEnd(page);
    await page.keyboard.type("二");
    await page.locator("[data-editor-tab-label]", {hasText: "h.md"}).click();
    await expect(prose(page)).toHaveText("甲一");
    await prose(page).click();
    await page.keyboard.press("Control+z");
    await expect(prose(page)).toHaveText("甲");
    await page.keyboard.press("Control+Shift+z");
    await expect(prose(page)).toHaveText("甲一");
    await page.locator("[data-editor-tab-label]", {hasText: "i.md"}).click();
    await expect(prose(page)).toHaveText("乙二");
    await closeAll(page);
});

test("资源管理器的结算：未保存时剪切、保存、粘贴，标签跟到新路径、正文保留；复制先问；删除确认列出未保存的文档", async ({page}) => {
    await writeSettings(MANUAL_SAVE);
    await open(page);
    await closeAll(page);
    for (const folder of ["project://moving", "project://target"]) await expand(page, folder);
    await item(page, "project://moving/m.md").dblclick();
    await atEnd(page);
    await page.keyboard.type("动");
    await item(page, "project://moving/m.md").click();
    await page.keyboard.press("Control+x");
    await prose(page).click();
    await page.keyboard.press("Control+s");
    await expect.poll(() => disk("moving/m.md")).toBe("迁动\n");
    await atEnd(page);
    await page.keyboard.type("再");
    await item(page, "project://target").click();
    await page.keyboard.press("Control+v");
    // 点目录会切换它的展开：按磁盘与标签核对，不看行。
    await expect.poll(() => disk("target/m.md").catch(() => "")).toBe("迁动\n");
    await expect(page.locator("[data-editor-tab-label]")).toHaveText(["m.md"]);
    await expect(page.locator("[data-editor-tab]").first()).toHaveAttribute("title", "project://target/m.md");
    await expect(prose(page)).toHaveText("迁动再");

    await item(page, "project://moving/k.md").dblclick();
    await atEnd(page);
    await page.keyboard.type("改");
    await item(page, "project://moving/k.md").click();
    await page.keyboard.press("Control+c");
    await item(page, "project://target").click();
    await page.keyboard.press("Control+v");
    await expect(page.locator("[data-explorer-dirty-copy]")).toContainText("project://moving/k.md");
    await page.locator("[data-explorer-dirty-copy-dialog] [data-alert-alternate]").click();
    await expect.poll(() => disk("target/k.md").catch(() => "")).toBe("复\n");

    await item(page, "project://moving/k.md").click();
    await page.keyboard.press("Delete");
    await expect(page.locator("[data-explorer-delete-unsaved]")).toHaveText("project://moving/k.md");
    await page.getByRole("alertdialog").getByRole("button", {name: "取消"}).click();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    expect(await disk("moving/k.md")).toBe("复\n");
    await closeAll(page);
});

/** Monaco 里当前模型的正文（视图行的文字，不含行号）。 */
const monacoText = (page: Page) => page.locator("[data-editor-kind=\"nbook.editor.code\"]:visible .view-lines").evaluate((element) => [...element.querySelectorAll(".view-line")].sort((a, b) => Number.parseFloat((a as HTMLElement).style.top) - Number.parseFloat((b as HTMLElement).style.top)).map((line) => (line.textContent ?? "").replaceAll("\u00a0", " ")).join("\n"));

test("源码文件用 Monaco：第一次打开源码文件之前不加载它；输入后 Ctrl+S 写盘；A→B→A 后撤销只作用于 A", async ({page}) => {
    const monacoRequests: string[] = [];
    page.on("request", (request) => {
        if (/editor\.api|monaco/iu.test(request.url())) monacoRequests.push(request.url());
    });
    await open(page);
    await closeAll(page);
    await item(page, "project://notes/a.md").dblclick();
    await expect(prose(page)).toBeVisible();
    expect(monacoRequests).toEqual([]);

    await expand(page, "project://data");
    await item(page, "project://data/f.json").dblclick();
    const editor = page.locator("[data-editor-kind=\"nbook.editor.code\"]:visible .monaco-editor");
    await expect(editor).toBeVisible();
    expect(monacoRequests.length).toBeGreaterThan(0);
    await expect.poll(() => monacoText(page)).toBe("{\"f\": 1}\n");
    await editor.click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("// f");
    await page.keyboard.press("Control+s");
    await expect.poll(() => disk("data/f.json")).toBe("{\"f\": 1}\n// f");

    await item(page, "project://data/g.json").dblclick();
    await expect.poll(() => monacoText(page)).toBe("{\"g\": 2}\n");
    await editor.click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("// g");
    await page.locator("[data-editor-tab-label]", {hasText: "f.json"}).click();
    await expect.poll(() => monacoText(page)).toBe("{\"f\": 1}\n// f");
    await editor.click();
    await page.keyboard.press("Control+z");
    // 撤销作用于 f 自己的历史：Monaco 按词撤掉最后输入的 “ f”。
    await expect.poll(() => monacoText(page)).toBe("{\"f\": 1}\n//");
    await page.locator("[data-editor-tab-label]", {hasText: "g.json"}).click();
    await expect.poll(() => monacoText(page)).toBe("{\"g\": 2}\n// g");

    // 语言服务在模型释放后用 Monaco 的取消错误 reject 在途请求，没有人接：加载 Monaco 之后它不成为页面错误，其它未处理的
    // 拒绝照常报出（只差名字或只差消息的也算其它）。取消的时机由 worker 决定，这里直接在页面里产生同样的未处理拒绝。
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(`${error.name}: ${error.message}`));
    await page.evaluate(() => {
        const rejectWith = (name: string, message: string): void => {
            const error = new Error(message);
            error.name = name;
            void Promise.reject(error);
        };
        rejectWith("Canceled", "Canceled");
        rejectWith("Canceled", "其它失败");
        rejectWith("Error", "Canceled");
    });
    await expect.poll(() => pageErrors.length).toBe(2);
    expect(pageErrors).toEqual(["Canceled: 其它失败", "Error: Canceled"]);
    await closeAll(page);
});

/** 焦点在编辑器区里（不是落到页面根）。 */
const focusInEditor = (page: Page) => page.evaluate(() => document.activeElement?.closest("[data-editor-group], [data-editor-group-head]") !== null && document.activeElement !== document.body);

test("关闭标签与空组之后焦点留在编辑器区：交给关闭后的活动视图", async ({page}) => {
    await open(page);
    await closeAll(page);
    await item(page, "project://notes/v.md").dblclick();
    await item(page, "project://notes/w.md").dblclick();
    await page.locator("[data-editor-tab]", {hasText: "w.md"}).focus();
    await page.keyboard.press("Delete");
    await expect(labels(page)).toHaveText(["v.md"]);
    await expect.poll(() => focusInEditor(page)).toBe(true);

    await prose(page).click();
    await page.keyboard.press("Control+\\");
    await expect(page.locator("[data-editor-group]")).toHaveCount(2);
    await page.locator("[data-editor-group-head-active] [data-editor-tab]").focus();
    await page.keyboard.press("Delete");
    await expect(page.locator("[data-editor-group]")).toHaveCount(1);
    await expect.poll(() => focusInEditor(page)).toBe(true);
    await closeAll(page);
});

test("关闭之后活动视图还在加载时，用户把焦点移到资源管理器：控件迟到也不抢回焦点", async ({page}) => {
    // 扣住 Monaco 的下载，让关闭后的活动标签停在“控件还没挂上”：这时焦点交接只是一个待办的意图。
    const monaco = Promise.withResolvers<void>();
    await page.route(/editor\.api/u, async (route) => {
        await monaco.promise;
        await route.continue();
    });
    // data/ 与 notes/ 都展开着时还要看得到后面的 target/：虚拟列表只画视口附近的行。
    await page.setViewportSize({width: 1280, height: 900});
    await open(page);
    await closeAll(page);
    await item(page, "project://notes/a.md").dblclick();
    await expect(prose(page)).toBeVisible();
    await expand(page, "project://data");
    await item(page, "project://data/late.json").dblclick();
    await expect(page.locator("[data-editor-tab]", {hasText: "late.json"})).toHaveAttribute("aria-selected", "true");
    await page.locator("[data-editor-tab-label]", {hasText: "a.md"}).click();
    await prose(page).click();
    await page.keyboard.press("Control+w");
    await expect(labels(page)).toHaveText(["late.json"]);

    await item(page, "project://target").click();
    await expect.poll(() => page.evaluate(() => document.activeElement?.closest("[data-tree]") !== null)).toBe(true);
    monaco.resolve();
    await expect.poll(() => monacoText(page)).toBe("{\"late\": 1}\n");
    expect(await page.evaluate(() => document.activeElement?.closest("[data-tree]") !== null)).toBe(true);
    await page.unrouteAll({behavior: "wait"});
    await closeAll(page);
});

test("Markdown 的撤销历史属于各组：拆分之后原组仍能撤销拆分前的输入；两组轮流输入，各自撤销只撤自己的", async ({page}) => {
    await open(page);
    await closeAll(page);
    await item(page, "project://notes/u.md").dblclick();
    await atEnd(page);
    await page.keyboard.type("甲");
    await page.keyboard.press("Control+\\");
    await expect(page.locator("[data-editor-group]")).toHaveCount(2);
    const left = page.locator("[data-editor-group]").first().locator("[data-editor-prose]");
    const right = page.locator("[data-editor-group]").nth(1).locator("[data-editor-prose]");
    await expect(right).toHaveText("基线甲");
    // 拆分后新组是活动组、焦点在它里面：原组重挂不把焦点与活动组抢回去。
    await expect(page.locator("[data-editor-group]").nth(1)).toHaveAttribute("data-editor-group-active", "");
    await expect.poll(() => page.evaluate(() => document.activeElement?.closest("[data-editor-group]")?.getAttribute("data-editor-group-active"))).toBe("");
    // 窄组里标签放不下：仍是一行（输出 75、76），新打开的标签在标签区里完整可见。
    for (const name of ["a.md", "b.md", "c.md", "d.md", "e.md", "v.md", "w.md"]) await item(page, `project://notes/${name}`).dblclick();
    const strip = page.locator("[data-editor-group-head-active] [data-editor-tabs]");
    await expect.poll(() => strip.evaluate((element) => {
        const active = element.querySelector("[data-editor-tab][aria-selected=\"true\"]")?.parentElement?.getBoundingClientRect();
        const view = element.getBoundingClientRect();
        const rows = new Set([...element.querySelectorAll("[data-editor-tab]")].map((tab) => Math.round(tab.getBoundingClientRect().top))).size;
        return active !== undefined && active.left >= view.left - 0.5 && active.right <= view.right + 0.5 && active.top >= view.top - 0.5 && active.bottom <= view.bottom + 0.5 && rows === 1;
    })).toBe(true);
    // u.md 是最前面的一张，可能滚在左边看不见：用 Home 走回去。
    await page.locator("[data-editor-group-head-active] [data-editor-tab][aria-selected=\"true\"]").focus();
    await page.keyboard.press("Home");
    await expect(page.locator("[data-editor-group-head-active] [data-editor-tab]", {hasText: "u.md"})).toHaveAttribute("aria-selected", "true");
    await atEnd(page, left);
    await page.keyboard.press("Control+z");
    await expect(left).toHaveText("基线");
    await expect(right).toHaveText("基线");
    await page.keyboard.press("Control+Shift+z");
    await expect(left).toHaveText("基线甲");

    await atEnd(page, left);
    await page.keyboard.type("左");
    await atEnd(page, right);
    await expect(right).toHaveText("基线甲左");
    await page.keyboard.type("右");
    await atEnd(page, left);
    await expect(left).toHaveText("基线甲左右");
    await page.keyboard.press("Control+z");
    // 原组撤销自己的输入（时间相近的输入可能合成一步，所以只看“左”没了、另一组的“右”还在）。
    await expect(left).not.toContainText("左");
    await expect(left).toContainText("右");
    await expect(right).not.toContainText("左");
    await closeAll(page);
});

test("Monaco 保持原文字节：BOM 与混用的换行打开、切走、切回不变 dirty；输入后保存只改动的那一行", async ({page}) => {
    await open(page);
    await closeAll(page);
    await expand(page, "project://data");
    const editor = page.locator("[data-editor-kind=\"nbook.editor.code\"]:visible .monaco-editor");
    // BOM 的文件在第一行开头输入（BOM 所在的那一行被改了也要留住它），混用换行的在末尾输入。
    for (const [name, key, typed, expected] of [
        ["bom.txt", "Control+Home", "零", [0xef, 0xbb, 0xbf, ...new TextEncoder().encode("零甲\r\n乙\r\n")]],
        ["mixed.txt", "Control+End", "丁", [...new TextEncoder().encode("甲\r\n乙\n丙\r\n丁")]],
    ] as const) {
        await item(page, `project://data/${name}`).dblclick();
        await expect(editor).toBeVisible();
        await item(page, "project://data/f.json").dblclick();
        await page.locator("[data-editor-tab-label]", {hasText: name}).click();
        await expect(page.locator("[data-editor-tab]", {hasText: name})).not.toHaveAttribute("data-editor-tab-dirty", "");
        await editor.click();
        await page.keyboard.press(key);
        await page.keyboard.type(typed);
        await page.keyboard.press("Control+s");
        await expect.poll(async () => [...new Uint8Array(await readFile(join(projectDir, "data", name)))]).toEqual([...expected]);
    }
    await closeAll(page);
});

test("命令面板里“用其它编辑器重新打开”：选择里列出 Markdown（当前）与源码编辑器；换成源码看得到 frontmatter，再换回富文本", async ({page}) => {
    await open(page);
    await closeAll(page);
    // 前面的用例改过这个文件：以打开前的字节为准。
    const before = await disk("notes/dialect.md");
    await item(page, "project://notes/dialect.md").dblclick();
    await expect(prose(page)).toContainText("雨下了一整夜。");
    const combobox = page.getByRole("combobox", {name: "输入命令，或输入 : 跳到某一行"});
    const picker = page.getByRole("combobox", {name: "选择打开这个文件的编辑器"});
    const run = async (editor: string): Promise<void> => {
        await expect(async () => {
            await page.keyboard.press("Control+Shift+P");
            await expect(combobox).toBeFocused({timeout: 500});
        }).toPass();
        await combobox.fill("用其它编辑器重新打开");
        await page.getByRole("option", {name: /用其它编辑器重新打开/u}).click();
        await expect(picker).toBeFocused();
        await page.getByRole("option", {name: new RegExp(editor, "u")}).click();
    };
    await run("源码编辑器");
    await expect.poll(() => monacoText(page)).toContain("title: 第三章");
    await run("Markdown 编辑器");
    await expect(prose(page)).toContainText("雨下了一整夜。");
    expect(await disk("notes/dialect.md")).toBe(before);
    await closeAll(page);
});

test("状态栏条目：Markdown 有字数、没有光标位置；输入后出现“未保存 1 个”，点它全部保存；源码编辑器给出行列并随光标移动", async ({page}) => {
    await open(page);
    await closeAll(page);
    const status = (id: string) => page.locator(`[data-workbench-status-bar] [data-workbench-item="${id}"]`);
    // 前面的用例可能改过 h.md：字数按打开时的正文算。
    const before = await disk("notes/h.md");
    await item(page, "project://notes/h.md").dblclick();
    await expect(prose(page)).toContainText(before.trim());
    await expect(status("nbook.editor.word-count")).toHaveText(`${String([...before.trim()].length)} 字`);
    await expect(status("nbook.editor.cursor")).toHaveCount(0);
    await expect(status("nbook.editor.unsaved")).toHaveCount(0);

    await atEnd(page);
    await page.keyboard.type("雨夜");
    await expect(status("nbook.editor.word-count")).toHaveText(`${String([...before.trim()].length + 2)} 字`);
    await expect(status("nbook.editor.unsaved")).toHaveText("未保存 1 个");
    await expect(status("nbook.editor.unsaved")).toHaveAttribute("title", "notes/h.md");
    await status("nbook.editor.unsaved").click();
    await expect(status("nbook.editor.unsaved")).toHaveCount(0);
    await expect.poll(() => disk("notes/h.md")).toContain("雨夜");

    await expand(page, "project://data");
    await item(page, "project://data/g.json").dblclick();
    const editor = page.locator("[data-editor-kind=\"nbook.editor.code\"]:visible .monaco-editor");
    await expect(editor).toBeVisible();
    await editor.click();
    await page.keyboard.press("Control+Home");
    await expect(status("nbook.editor.cursor")).toHaveText("第 1 行，第 1 列");
    await page.keyboard.press("End");
    await expect(status("nbook.editor.cursor")).toHaveText(/^第 1 行，第 \d+ 列$/u);
    await expect(status("nbook.editor.cursor")).not.toHaveText("第 1 行，第 1 列");
    // 切回 Markdown：光标位置不再显示。
    await page.locator("[data-editor-tab-label]", {hasText: "h.md"}).click();
    await expect(status("nbook.editor.cursor")).toHaveCount(0);
    await closeAll(page);
});

test("纸面与空态：没有标签时正中是淡色标志与三行提示，点提示执行对应命令；Markdown 正文缺省一行 36 个汉字（17px 时版心 715px）、17px、行距 1.8，编辑区是面板底色、外壳根是主题的窗体底", async ({page}) => {
    await open(page);
    await closeAll(page);
    const empty = page.locator("[data-editor-group-active] [data-editor-empty]");
    const tips = empty.locator("[data-editor-empty-tip]");
    await expect(empty.locator(".editor-group__mark")).toBeVisible();
    await expect(tips).toHaveText(["显示所有命令CtrlShiftP", "新建文件资源管理器标题行的“新建文件”", "打开欢迎页帮助 › 欢迎"]);
    await expect(empty.locator("kbd")).toHaveText(["Ctrl", "Shift", "P"]);
    const centered = await page.locator("[data-editor-group-active] [data-editor-content]").evaluate((content) => {
        const mark = content.querySelector("[data-editor-empty] .editor-group__mark")!;
        const [box, logo] = [content.getBoundingClientRect(), mark.getBoundingClientRect()];
        return {offset: Math.abs(box.x + box.width / 2 - (logo.x + logo.width / 2)), size: logo.width};
    });
    expect(centered.offset).toBeLessThan(1);
    expect(centered.size).toBe(132);

    // 点提示执行它的命令：命令面板打开；欢迎页以标签打开（关掉回到空态）。
    await tips.filter({hasText: "显示所有命令"}).click();
    await expect(page.getByRole("combobox", {name: "输入命令，或输入 : 跳到某一行"})).toBeFocused();
    await page.keyboard.press("Escape");
    await tips.filter({hasText: "打开欢迎页"}).click();
    await expect(page.locator("[data-welcome-page]")).toBeVisible();
    await closeAll(page);
    await expect(empty).toBeVisible();

    // 前面的用例可能改过 a.md：只看开头。
    await item(page, "project://notes/a.md").dblclick();
    await expect(prose(page)).toContainText("第一章");
    const paper = await page.locator("[data-editor-group-active]").evaluate((group) => {
        const probe = document.createElement("div");
        probe.style.backgroundColor = "var(--panel-surface)";
        group.append(probe);
        const surface = getComputedStyle(probe).backgroundColor;
        probe.style.backgroundColor = "var(--shell-ground, var(--panel-surface))";
        const ground = getComputedStyle(probe).backgroundColor;
        probe.remove();
        const control = group.querySelector(".markdown-control:not([hidden])")!;
        const text = getComputedStyle(group.querySelector("[data-editor-prose]")!);
        return {
            group: getComputedStyle(group).backgroundColor === surface,
            shell: getComputedStyle(document.querySelector("[data-workbench-shell]")!).backgroundColor === ground,
            measure: Math.round(Number.parseFloat(getComputedStyle(control).maxWidth)),
            size: text.fontSize,
            leading: text.lineHeight,
        };
    });
    expect(paper).toEqual({group: true, shell: true, measure: 715, size: "17px", leading: "30.6px"});
    await closeAll(page);
});

test("重新打开回到上次的光标：Markdown 放回原处并聚焦、可以直接接着写；源码编辑器回到行列，正文变短时夹到末尾；最近打开记下打开过的文件", async ({page}) => {
    await open(page);
    await closeAll(page);
    const status = (id: string) => page.locator(`[data-workbench-status-bar] [data-workbench-item="${id}"]`);
    await expand(page, "project://data");
    await item(page, "project://data/cursor.txt").dblclick();
    const code = page.locator("[data-editor-kind=\"nbook.editor.code\"]:visible .monaco-editor");
    await expect(code).toBeVisible();
    await code.click();
    // 键要等这个编辑器拿到焦点再按（atEnd 同理）。
    await expect.poll(() => code.evaluate((editor) => editor.contains(document.activeElement))).toBe(true);
    await page.keyboard.press("Control+Home");
    await page.keyboard.press("ArrowDown");
    for (let step = 0; step < 3; step += 1) await page.keyboard.press("ArrowRight");
    await expect(status("nbook.editor.cursor")).toHaveText("第 2 行，第 4 列");
    // 光标停下一秒后记到标签上、随会话记录保存。
    await expect.poll(() => savedCursor(page, "project://data/cursor.txt")).toEqual({line: 2, column: 4});

    await item(page, "project://notes/clamp.md").dblclick();
    await atEnd(page);
    await expect.poll(() => savedCursor(page, "project://notes/clamp.md")).toEqual({offset: 11});

    await item(page, "project://notes/cursor.md").dblclick();
    await prose(page).click();
    await expect(prose(page)).toBeFocused();
    await page.keyboard.press("Control+Home");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => savedCursor(page, "project://notes/cursor.md")).toEqual({offset: 3});
    await expect.poll(async () => (await projectRecord(page, "editor.recent"))?.addresses).toEqual(["project://notes/cursor.md", "project://notes/clamp.md", "project://data/cursor.txt"]);

    // 刷新前外部把两个不活动的文件改短：记下的第 2 行、第 11 个位置都已不在。
    await writeFile(join(projectDir, "data/cursor.txt"), "甲");
    await writeFile(join(projectDir, "notes/clamp.md"), "一\n");
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
    });
    await page.reload();
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await expect.poll(() => focusInEditor(page)).toBe(true);
    await page.keyboard.type("X");
    await expect(prose(page)).toHaveText("一二X三四五");
    await page.locator("[data-editor-tab-label]", {hasText: "cursor.txt"}).click();
    await expect(status("nbook.editor.cursor")).toHaveText("第 1 行，第 2 列");
    await page.locator("[data-editor-tab-label]", {hasText: "clamp.md"}).click();
    await expect(prose(page)).toHaveText("一");
    expect(errors).toEqual([]);
    await closeAll(page);
});

test("打开作品时资源管理器揭示一次恢复出的活动文件：展开它所在的目录并选中它；之后切换标签不跟着揭示", async ({page}) => {
    await open(page);
    await closeAll(page);
    await item(page, "project://notes/b.md").dblclick();
    await item(page, "project://notes/c.md").dblclick();
    await expect(page.locator("[data-editor-tab][aria-selected=\"true\"]")).toContainText("c.md");
    // 收起 notes 并等它记下：刷新后它要靠揭示重新展开。
    await item(page, "project://notes").click();
    await expect(item(page, "project://notes")).toHaveAttribute("aria-expanded", "false");
    await expect.poll(async () => ((await projectRecord(page, "explorer.expanded"))?.paths as string[] | undefined)?.includes("notes")).toBe(false);

    await page.reload();
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await expect(item(page, "project://notes")).toHaveAttribute("aria-expanded", "true");
    await expect(item(page, "project://notes/c.md")).toHaveAttribute("aria-selected", "true");
    await expect(item(page, "project://notes/b.md")).toHaveAttribute("aria-selected", "false");

    await page.locator("[data-editor-tab-label]", {hasText: "b.md"}).click();
    await expect(page.locator("[data-editor-tab][aria-selected=\"true\"]")).toContainText("b.md");
    expect(await item(page, "project://notes/c.md").getAttribute("aria-selected")).toBe("true");
    expect(await item(page, "project://notes/b.md").getAttribute("aria-selected")).toBe("false");
    await closeAll(page);
});

test("服务端重启：终态页列出未保存的正文", async ({page}) => {
    await open(page);
    await closeAll(page);
    await item(page, "project://notes/e.md").dblclick();
    await atEnd(page);
    await page.keyboard.type("来不及保存");
    const port = new URL(server.url).port;
    expect(await server.stop()).toBe(0);
    server = await startProductServer(stateRoot, Number(port));
    await expect(page.locator("[data-browser-host-status=\"server-restarted\"], [data-browser-host-status=\"project-gone\"]")).toBeVisible({timeout: 30_000});
    await expect(page.locator("[data-host-rescued-item] code")).toHaveText("project://notes/e.md");
    await expect(page.locator("[data-host-rescued-item] textarea")).toHaveValue("第五章来不及保存\n");
});

test.describe("编辑区标题（docs/specs/workbench/editor.md 输出 34，验收 21）", () => {
    let titleTmp = "";
    let probe: ProbeServer;

    test.beforeAll(async () => {
        titleTmp = await createTestTmpRoot("neuro-book-e2e", "editor-title");
        const stateRoot = join(titleTmp, "state");
        const book = join(titleTmp, "Book");
        const id = randomUUID();
        await mkdir(join(book, ".nbook"), {recursive: true});
        await mkdir(stateRoot, {recursive: true});
        await writeFile(join(book, ".nbook", "project.json"), JSON.stringify({schema: 1, id}));
        await writeFile(join(book, "a.md"), "甲\n");
        await writeFile(join(book, "b.txt"), "乙\n");
        await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: book}]}));
        // `test.menus` 往 `editor.title` 贡献一个只对 .md、带 resource 的按钮“测试编辑区按钮”。
        probe = await startProbeServer(stateRoot, {env: {NBOOK_TEST_PLUGINS: "test.menus"}});
    });

    test.afterAll(async () => {
        expect(await probe.stop()).toBe(0);
        if (titleTmp !== "") await rm(titleTmp, {recursive: true, force: true});
    });

    const actions = (page: Page) => page.locator("[data-editor-title-actions]");

    test("活动组标签条右侧：向右拆分、贡献的 .md 按钮与“⋯”（里面是用其它编辑器重新打开）；换成 .txt 时贡献的按钮消失；两个组时各画各的，按另一组的按钮作用在那一组；点贡献的按钮收到活动标签的地址", async ({page}) => {
        // 拆成两组后，活动组仍放得下贡献的按钮。
        await page.setViewportSize({width: 2100, height: 900});
        await page.goto(new URL("/?project=book", probe.url).href);
        await enterIdeMode(page);
        await item(page, "project://a.md").dblclick();
        // 作品第一次在本窗口打开时欢迎页也自动打开（workbench.bookshelf 输出 20）：只认 a.md 的标签。
        await expect(tabs(page).filter({hasText: "a.md"})).toHaveCount(1);
        const active = page.locator("[data-editor-group-head-active] [data-editor-title-actions]");
        // Markdown 的控件提供批注页边（own:comment-margin），plot 插件额外贡献本章剧情；按钮上限 4 个，其余收进“⋯”。
        await expect(active.locator("[data-title-action-key]")).toHaveCount(4);
        expect(await active.locator("[data-title-action-key], [data-title-actions-more]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-title-action-key") ?? "more"))).toEqual(["own:split-right", "own:comment-margin", "test.menus.editor-md", "nbook.plot.title.cheat", "more"]);
        await active.locator("[data-title-actions-more]").click();
        await expect(page.getByRole("menu").getByRole("menuitem", {name: "用其它编辑器重新打开"})).toBeVisible();
        await page.keyboard.press("Escape");

        await active.locator('[data-title-action-key="test.menus.editor-md"]').click();
        await expect(page.getByText(`收到 ${JSON.stringify({address: "project://a.md"})}`)).toBeVisible();

        await item(page, "project://b.txt").dblclick();
        await expect(active.locator('[data-title-action-key="test.menus.editor-md"]')).toHaveCount(0);

        await active.locator('[data-title-action-key="own:split-right"]').click();
        await expect(page.locator("[data-editor-group]")).toHaveCount(2);
        await expect(actions(page)).toHaveCount(2);
        const groups = page.locator("[data-editor-group]");
        const first = groups.first();
        const firstHead = await headOfGroup(first);
        await firstHead.locator("[data-editor-tab]").filter({hasText: "a.md"}).click();
        await expect(first).toHaveAttribute("data-editor-group-active", "");
        await expect(firstHead.locator('[data-title-action-key="test.menus.editor-md"]')).toHaveCount(1);
        // 右边那组不活动：按钮还在，只画适合 b.txt 的；按它的“向右拆分”，拆的是它。
        const secondHead = await headOfGroup(groups.nth(1));
        await expect(secondHead.locator('[data-title-action-key="test.menus.editor-md"]')).toHaveCount(0);
        await secondHead.locator('[data-title-action-key="own:split-right"]').click();
        await expect(groups).toHaveCount(3);
        await expect(page.locator("[data-editor-group-head-active] [data-editor-tab]")).toHaveText(/b\.txt/u);
    });

    test("标签的右键菜单作用于被右击的标签、不先激活它：贡献的项收到它的地址；关闭其他只关它所在组的", async ({page}) => {
        await page.setViewportSize({width: 1440, height: 900});
        await page.goto(new URL("/?project=book", probe.url).href);
        await enterIdeMode(page);
        await item(page, "project://a.md").dblclick();
        await item(page, "project://b.txt").dblclick();
        await page.locator('[data-editor-group-head-active] [data-title-action-key="own:split-right"]').click();
        await expect(page.locator("[data-editor-group]")).toHaveCount(2);
        const [left, right] = [page.locator("[data-editor-group]").first(), page.locator("[data-editor-group]").nth(1)];
        // 标签在各组的头里，激活状态标在正文根上：头按组 id 对上。
        const [leftHead, rightHead] = [await headOfGroup(left), await headOfGroup(right)];
        await expect(right).toHaveAttribute("data-editor-group-active", "");
        const menu = page.getByRole("menu");

        await leftHead.locator("[data-editor-tab]").filter({hasText: "a.md"}).click({button: "right"});
        await menu.getByRole("menuitem", {name: "测试标签菜单"}).click();
        await expect(page.getByText(`收到 ${JSON.stringify({address: "project://a.md"})}`)).toBeVisible();
        await expect(right).toHaveAttribute("data-editor-group-active", "");

        await leftHead.locator("[data-editor-tab]").filter({hasText: "a.md"}).click({button: "right"});
        await expect(menu.getByRole("menuitem", {name: "固定"})).toBeVisible();
        await expect(menu.getByRole("menuitem", {name: "用其它编辑器重新打开"})).toBeVisible();
        await menu.getByRole("menuitem", {name: "用其它编辑器重新打开"}).click();
        const picker = page.getByRole("dialog", {name: "用其它编辑器重新打开"});
        await expect(picker).toBeVisible();
        await picker.getByRole("option", {name: /源码编辑器/u}).click();
        await expect(left.locator(".monaco-editor")).toBeVisible();
        await expect(right).toHaveAttribute("data-editor-group-active", "");

        await leftHead.locator("[data-editor-tab]").filter({hasText: "a.md"}).click({button: "right"});
        await menu.getByRole("menuitem", {name: "关闭其他"}).click();
        await expect(leftHead.locator("[data-editor-tab-label]")).toHaveText(["a.md"]);
        await expect(rightHead.locator("[data-editor-tab-label]")).toHaveText(["b.txt"]);
        await leftHead.locator("[data-editor-tab]").filter({hasText: "a.md"}).focus();
        await page.keyboard.press("Shift+F10");
        await expect(menu.getByRole("menuitem", {name: "关闭"}).first()).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(menu).toHaveCount(0);
    });

    test("编辑组窄到放不下按钮时：按钮都收进“⋯”，“⋯”与至少一个标签宽的标签条都在这一组里，“⋯”里仍能执行拆分与贡献的项", async ({page}) => {
        // 编辑组至少 220px（输出 2）：窗口放不下四个最小宽度时各组按比例压缩，活动组才会窄到放不下按钮。
        await page.setViewportSize({width: 900, height: 900});
        await page.goto(new URL("/?project=book", probe.url).href);
        await enterIdeMode(page);
        await item(page, "project://a.md").dblclick();
        // 按钮、“⋯”与标签条在活动组的头里；整块编辑组的矩形取外框的卡片（头与正文各只是其中一部分）。
        const group = page.locator("[data-editor-group-head-active]");
        const more = group.locator("[data-title-actions-more]");
        /** 向右拆分活动组：按钮还在时点按钮，收进“⋯”以后从“⋯”里点。 */
        const splitRight = async (): Promise<void> => {
            const count = await page.locator("[data-editor-group]").count();
            const button = group.locator('[data-title-action-key="own:split-right"]');
            if (await button.count() > 0) await button.click();
            else {
                await more.click();
                await page.getByRole("menu").getByRole("menuitem", {name: "向右拆分编辑器"}).click();
            }
            await expect(page.locator("[data-editor-group]")).toHaveCount(count + 1);
        };
        for (let index = 0; index < 3; index += 1) await splitRight();
        const activeId = (await page.locator("[data-editor-group-active]").getAttribute("data-editor-group")) ?? "";
        const groupBox = await page.locator(`[data-shell-card="${activeId}"]`).boundingBox();
        expect(groupBox).not.toBeNull();
        // 放不下一个按钮：标题行里只剩“⋯”（editor.md 输出 34：编辑组窄时按宽度再少）。
        expect(groupBox!.width).toBeLessThan(104 + 24 + 26);
        await expect(group.locator("[data-title-action-key]")).toHaveCount(0);
        const moreBox = await more.boundingBox();
        const tabsBox = await group.getByRole("tablist").boundingBox();
        expect(moreBox).not.toBeNull();
        expect(tabsBox).not.toBeNull();
        expect(moreBox!.x).toBeGreaterThanOrEqual(groupBox!.x);
        expect(moreBox!.x + moreBox!.width).toBeLessThanOrEqual(groupBox!.x + groupBox!.width + 0.5);
        expect(tabsBox!.width).toBeGreaterThanOrEqual(groupBox!.width - 24 - 8 - 1);

        await more.click();
        const menu = page.getByRole("menu");
        const entries = await menu.locator('[role^="menuitem"], [role="separator"]').evaluateAll((nodes) => nodes.map((node) => (node.getAttribute("role") === "separator" ? "---" : (node.querySelector(".nb-ui-menu-item__label")?.textContent ?? node.textContent ?? "").trim())));
        // 核对编辑器自己的节与关键贡献项的相对次序，不写死全量：其它内置插件会按文件类型增减菜单项。
        const sections = entries.reduce<string[][]>((groups, entry) => {
            if (entry === "---") groups.push([]);
            else groups.at(-1)!.push(entry);
            return groups;
        }, [[]]);
        expect(sections[0]).toEqual(["向右拆分编辑器", "显示或隐藏批注页边", "用其它编辑器重新打开"]);
        const keyItems = ["向右拆分编辑器", "显示或隐藏批注页边", "用其它编辑器重新打开", "测试编辑区按钮", "本章剧情", "全书剧情双视图"];
        const positions = keyItems.map((label) => entries.indexOf(label));
        expect(positions.every((index) => index >= 0)).toBe(true);
        expect(positions).toEqual([...positions].sort((left, right) => left - right));
        expect(sections.findIndex((group) => group.includes("测试编辑区按钮"))).toBeGreaterThan(0);
        await menu.getByRole("menuitem", {name: "测试编辑区按钮"}).click();
        await expect(page.getByText(`收到 ${JSON.stringify({address: "project://a.md"})}`)).toBeVisible();
    });
});

test.describe("每个标签一个控件（docs/specs/workbench/editor.md 术语“视图”、输出 49）", () => {
    const CASES = [
        {name: "Markdown", a: "notes/move-a.md", b: "notes/move-b.md", control: "[data-editor-prose]"},
        {name: "源码编辑器", a: "notes/move-a.json", b: "notes/move-b.json", control: ".monaco-editor"},
    ] as const;
    const groupOf = (page: Page, head: Locator) => head.getAttribute("data-editor-group-head").then((id) => page.locator(`[data-editor-group="${id ?? ""}"]`));
    const nameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

    for (const sample of CASES) {
        test(`${sample.name}：多标签组里的标签拖到别的组，控件不重建，撤销还能撤移动前的输入，内容从旧位置滑过去`, async ({page}) => {
            await page.emulateMedia({reducedMotion: "no-preference"});
            // 对半分之后每组仍放得下两个标签。
            await page.setViewportSize({width: 1920, height: 900});
            await writeFile(join(projectDir, sample.a), "甲\n");
            await writeFile(join(projectDir, sample.b), "乙\n");
            await open(page);
            await closeAll(page);
            await item(page, `project://${sample.a}`).dblclick();
            await item(page, `project://${sample.b}`).dblclick();
            await page.locator("[data-editor-group-head-active] [data-title-action-key=\"own:split-right\"]").click();
            await expect(heads(page)).toHaveCount(2);
            const left = await groupOf(page, heads(page).nth(0));
            const right = await groupOf(page, heads(page).nth(1));
            const tabOfA = heads(page).nth(0).locator("[data-editor-tab]").filter({hasText: nameOf(sample.a)});
            await tabOfA.click();
            await left.locator(sample.control).click();
            await page.keyboard.press("Control+End");
            await page.keyboard.type("改");
            await expect(left).toContainText("改");

            const control = await left.locator(sample.control).elementHandle();
            if (control === null) throw new Error("没有控件");
            const key = await control.evaluate((element) => element.closest("[data-content]")?.getAttribute("data-content") ?? "");
            const startLeft = await control.evaluate((element) => Math.round(element.closest("[data-content]")?.getBoundingClientRect().left ?? 0));
            const strip = await heads(page).nth(1).locator("[data-editor-tabs]").boundingBox();
            if (strip === null) throw new Error("没有标签条");
            await dragFrom(page, tabOfA, {x: strip.x + strip.width - 40, y: strip.y + 17}, async () => {
                // 松手前开始逐帧记内容项的位置：一秒盖得住 470ms 的过渡。
                await page.evaluate((contentKey) => {
                    const element = document.querySelector(`[data-content="${contentKey}"]`);
                    const lefts: number[] = [];
                    (window as unknown as {__testLefts: number[]}).__testLefts = lefts;
                    const sampleFrame = (): void => {
                        lefts.push(Math.round(element?.getBoundingClientRect().left ?? 0));
                        if (lefts.length < 60) requestAnimationFrame(sampleFrame);
                    };
                    requestAnimationFrame(sampleFrame);
                }, key);
            });
            await expect(heads(page).nth(1).locator("[data-editor-tab]").filter({hasText: nameOf(sample.a)})).toHaveCount(1);
            await expect(right).toContainText("改");

            // 同一个 DOM 节点：控件没有重建。
            const moved = await right.locator(sample.control).elementHandle();
            expect(await control.evaluate((element, other) => element === other, moved)).toBe(true);

            // 内容从旧位置滑到新位置，中间有过渡的位置。
            await expect.poll(() => page.evaluate(() => (window as unknown as {__testLefts: number[]}).__testLefts.length)).toBe(60);
            const lefts = await page.evaluate(() => (window as unknown as {__testLefts: number[]}).__testLefts);
            const endLeft = lefts.at(-1) ?? 0;
            expect(endLeft).toBeGreaterThan(startLeft);
            // 从松手时卡片停的地方滑过去：它在终点的左边还是右边，看指针停在标签条的哪里。
            const released = lefts[0] ?? endLeft;
            expect(Math.abs(released - endLeft)).toBeGreaterThan(20);
            expect(lefts.some((value) => value > Math.min(released, endLeft) && value < Math.max(released, endLeft))).toBe(true);

            // 焦点交给了移过去的视图，撤销撤的是移动前的输入。
            await page.keyboard.press("Control+z");
            await expect(right).not.toContainText("改");
            await closeAll(page);
        });
    }

    test("拖到另一组的“全部标签”按钮上松手：并进那一组，不弹回（输出 55、76）", async ({page}) => {
        await page.setViewportSize({width: 1440, height: 900});
        const names = ["pile-a.md", "pile-b.md", "pile-c.md", "pile-d.md"];
        await Promise.all(names.map((name) => writeFile(join(projectDir, "notes", name), "甲\n")));
        await open(page);
        await closeAll(page);
        await item(page, "project://notes/pile-a.md").dblclick();
        await page.locator("[data-editor-group-head-active] [data-title-action-key=\"own:split-right\"]").click();
        await expect(heads(page)).toHaveCount(2);
        // 右组接着开三个：窄，放不下，出现“全部标签”按钮。左组只留一个不同的文件用来拖。
        for (const name of names.slice(1)) await item(page, `project://notes/${name}`).dblclick();
        await heads(page).nth(0).locator("[data-editor-tab]").click();
        await writeFile(join(projectDir, "notes/pile-moved.md"), "乙\n");
        await item(page, "project://notes/pile-moved.md").dblclick();
        const pile = await heads(page).nth(1).locator("[data-editor-all-tabs]").boundingBox();
        if (pile === null) throw new Error("右组没有“全部标签”按钮");
        await dragFrom(page, heads(page).nth(0).locator("[data-editor-tab]").filter({hasText: "pile-moved.md"}), {x: pile.x + pile.width / 2, y: pile.y + pile.height / 2});
        await expect(heads(page).nth(1).locator("[data-editor-tab]").filter({hasText: "pile-moved.md"})).toHaveCount(1);
        await expect(heads(page).nth(0).locator("[data-editor-tab]").filter({hasText: "pile-moved.md"})).toHaveCount(0);
        await closeAll(page);
    });

    test("不活动的控件跟着正文：别的组输入、外部改写之后切回来是新的，不出现冲突", async ({page}) => {
        await page.setViewportSize({width: 1920, height: 900});
        await writeFile(join(projectDir, "notes/follow-a.md"), "甲\n");
        await writeFile(join(projectDir, "notes/follow-b.md"), "乙\n");
        await open(page);
        await closeAll(page);
        await item(page, "project://notes/follow-a.md").dblclick();
        await page.locator("[data-editor-group-head-active] [data-title-action-key=\"own:split-right\"]").click();
        await expect(heads(page)).toHaveCount(2);
        const left = await groupOf(page, heads(page).nth(0));
        const right = await groupOf(page, heads(page).nth(1));
        // 左组切到别的文件：follow-a 在左组不活动，它的控件还留着。
        await heads(page).nth(0).locator("[data-editor-tab]").click();
        await item(page, "project://notes/follow-b.md").dblclick();
        await expect(left).toContainText("乙");

        await writeFile(join(projectDir, "notes/follow-a.md"), "外部\n");
        await expect(right).toContainText("外部");
        await right.locator("[data-editor-prose]").click();
        await page.keyboard.press("Control+End");
        await page.keyboard.type("右");
        await expect(right).toContainText("外部右");

        await heads(page).nth(0).locator("[data-editor-tab]").filter({hasText: "follow-a.md"}).click();
        await expect(left).toContainText("外部右");
        await expect(left.locator("[data-editor-banner]")).toHaveCount(0);
        await left.locator("[data-editor-prose]").click();
        await page.keyboard.press("Control+End");
        await page.keyboard.type("左");
        await page.keyboard.press("Control+s");
        await expect.poll(() => disk("notes/follow-a.md")).toBe("外部右左\n");
        await expect(right).toContainText("外部右左");
        await expect(page.locator("[data-editor-banner]")).toHaveCount(0);
        await closeAll(page);
    });

    test("恢复会话只建活动标签的控件；切过去才建；切走不卸，关闭才没", async ({page}) => {
        await page.setViewportSize({width: 1440, height: 900});
        await open(page);
        await closeAll(page);
        for (const name of ["a", "b", "c"]) await item(page, `project://notes/${name}.md`).dblclick();
        await expect(page.locator("[data-editor-kind]")).toHaveCount(3);
        await expect(tabs(page)).toHaveCount(3);
        const ids = await tabs(page).evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-editor-tab") ?? ""));
        await expect.poll(() => tabsSaved(page, ids)).toBe(true);
        await page.reload();
        await enterIdeMode(page);
        await expect(tabs(page)).toHaveCount(3);
        await expect(prose(page)).toBeVisible();
        await expect(page.locator("[data-editor-kind]")).toHaveCount(1);
        await tabs(page).filter({hasText: "a.md"}).click();
        await expect(page.locator("[data-editor-kind]")).toHaveCount(2);
        await tabs(page).filter({hasText: "c.md"}).click();
        await expect(page.locator("[data-editor-kind]")).toHaveCount(2);
        await tabs(page).filter({hasText: "a.md"}).hover();
        await page.locator(`[data-editor-tab-close="${await tabs(page).filter({hasText: "a.md"}).getAttribute("data-editor-tab") ?? ""}"]`).click();
        await expect(page.locator("[data-editor-kind]")).toHaveCount(1);
        await closeAll(page);
    });
});

test("落点分区（docs/specs/ui/workbench-layout.md“落点分区”）：编辑器标签经过编辑组正文画五块，靠右时右块是当前块；标签条上没有；工具面板不接收，也没有", async ({page}) => {
    await page.setViewportSize({width: 1440, height: 900});
    await open(page);
    await closeAll(page);
    for (const name of ["a", "b"]) await item(page, `project://notes/${name}.md`).dblclick();
    const group = page.locator("[data-editor-group-active]");
    const body = await group.locator("[data-editor-content]").boundingBox();
    const strip = await page.locator("[data-editor-group-head-active] [data-editor-tabs]").boundingBox();
    const sidebar = await page.locator(`[data-leaf="${await explorerSection(page)}"]`).boundingBox();
    if (body === null || strip === null || sidebar === null) throw new Error("没有正文区、标签条或侧栏");
    const sectors = page.locator("[data-drop-sectors]");
    await dragFrom(page, tabs(page).filter({hasText: "b.md"}), {x: body.x + body.width - 10, y: body.y + body.height / 2}, async () => {
        await expect(sectors).toHaveCount(1);
        await expect(sectors.locator("[data-drop-sector]")).toHaveCount(5);
        await expect(sectors.locator("[data-drop-sector-active]")).toHaveAttribute("data-drop-sector", "right");
        // 画在这一组的正文上：头在外框里，不算。
        const [rect, content] = [await sectors.boundingBox(), await group.boundingBox()];
        expect(rect?.x).toBeCloseTo(content?.x ?? 0, 0);
        expect(rect?.y).toBeCloseTo(content?.y ?? 0, 0);
        await page.keyboard.press("Escape");
    });
    await expect(sectors).toHaveCount(0);
    await dragFrom(page, tabs(page).filter({hasText: "b.md"}), {x: strip.x + strip.width - 40, y: strip.y + 17}, async () => {
        await expect(page.locator("[data-drop-kind=\"strip\"], [data-drop-kind=\"noop\"]")).toHaveCount(1);
        await expect(sectors).toHaveCount(0);
    });
    await dragFrom(page, tabs(page).filter({hasText: "b.md"}), {x: sidebar.x + sidebar.width / 2, y: sidebar.y + sidebar.height / 2}, async () => {
        await expect(sectors).toHaveCount(0);
        await rejectedHere(page);
    });
    await closeAll(page);
});

test.describe("实时布局（docs/specs/ui/workbench-layout.md“实时布局”）", () => {
    test("编辑器标签拆到新组：预览里新块是空位，没有头；内容还是它自己的；放下才真的拆、才有头，内容是同一个节点", async ({page}) => {
        await page.emulateMedia({reducedMotion: "no-preference"});
        await page.setViewportSize({width: 1440, height: 900});
        await open(page);
        await closeAll(page);
        for (const name of ["a", "b"]) await item(page, `project://notes/${name}.md`).dblclick();
        await expect(prose(page)).toContainText("第二章");
        const content = page.locator("[data-editor-group-active]");
        const node = await content.elementHandle();
        const tab = tabs(page).filter({hasText: "b.md"});
        const body = await content.boundingBox();
        const from = await tab.boundingBox();
        if (body === null || from === null) throw new Error("没有矩形");
        await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
        await page.mouse.down();
        await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2, {steps: 2});
        await page.mouse.move(body.x + body.width - 12, body.y + body.height / 2, {steps: 8});
        const surface = page.locator("[data-workbench-surface]");
        await expect(surface).toHaveAttribute("data-live-preview", /edge/u);
        await expect(page.locator("[data-live-slot]")).toBeVisible();
        await expect(heads(page)).toHaveCount(1);
        await expect(page.locator("[data-editor-group-head] [data-editor-tab]").filter({hasText: "b.md"})).toHaveCount(0);
        // 卡片上的内容还是 b.md，别的组也没有多出来：结构还没提交。
        const lifted = page.locator("[data-lifted]");
        await expect(lifted.locator("[data-editor-prose]")).toContainText("第二章");
        await expect(page.locator("[data-editor-group]")).toHaveCount(1);
        await page.mouse.up();
        await expect(lifted).toHaveCount(0);
        await expect(page.locator("[data-editor-group]")).toHaveCount(2);
        await expect(heads(page)).toHaveCount(2);
        await expect(page.locator("[data-editor-group-head] [data-editor-tab]").filter({hasText: "b.md"})).toHaveCount(1);
        const moved = await page.locator("[data-editor-group-active]").elementHandle();
        expect(await node?.evaluate((element, other) => element === other, moved)).toBe(true);
        await closeAll(page);
    });

    test("编辑器标签并入别的组：目标的头不变，盖一层，盖层跟着来源收起后的矩形走；放下才有这个标签", async ({page}) => {
        await page.emulateMedia({reducedMotion: "no-preference"});
        await page.setViewportSize({width: 1440, height: 900});
        await open(page);
        await closeAll(page);
        for (const name of ["a", "b"]) await item(page, `project://notes/${name}.md`).dblclick();
        const group = page.locator("[data-editor-group-active]");
        const body = await group.boundingBox();
        if (body === null) throw new Error("没有正文区");
        await dragFrom(page, tabs(page).filter({hasText: "b.md"}), {x: body.x + body.width - 12, y: body.y + body.height / 2});
        await expect(page.locator("[data-editor-group]")).toHaveCount(2);
        const target = (await page.locator("[data-editor-group-active]").getAttribute("data-editor-group")) ?? "";
        const targetBody = await page.locator("[data-editor-group-active]").boundingBox();
        const from = await tabs(page).filter({hasText: "a.md"}).boundingBox();
        if (targetBody === null || from === null) throw new Error("没有矩形");
        const node = await page.locator("[data-editor-group]").filter({hasText: "第一章"}).first().elementHandle();
        await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
        await page.mouse.down();
        await page.mouse.move(from.x + from.width / 2, from.y + 60, {steps: 3});
        await page.mouse.move(targetBody.x + targetBody.width / 2, targetBody.y + targetBody.height / 2, {steps: 8});
        // a.md 是它那一组的最后一个标签：落到别处时那一组收起，目标铺满。指针没动时落点不变；之后按收起后的布局判，指针挪到目标此刻的正中。
        await expect.poll(async () => (await page.locator(`[data-leaf="${target}"]`).boundingBox())?.width ?? 0).toBeGreaterThan(targetBody.width + 100);
        await expect(page.locator("[data-live-merge]")).toHaveAttribute("data-live-merge-panel", target);
        await expect(page.locator("[data-moving]")).toHaveCount(0);
        const widened = await page.locator(`[data-leaf="${target}"]`).boundingBox();
        if (widened === null) throw new Error("目标不见了");
        await page.mouse.move(widened.x + widened.width / 2, widened.y + widened.height / 2, {steps: 4});
        const merge = page.locator("[data-live-merge]");
        await expect(merge).toHaveAttribute("data-live-merge-panel", target);
        // 目标还只有自己的标签：a.md 放下才进来。
        await expect(page.locator("[data-editor-group-head] [data-editor-tab]").filter({hasText: "a.md"})).toHaveCount(0);
        await expect(page.locator("[data-editor-group-head] [data-editor-tab]").filter({hasText: "b.md"})).toHaveCount(1);
        await expect(page.locator("[data-moving]")).toHaveCount(0);
        const [cover, frame] = [await merge.boundingBox(), await page.locator(`[data-leaf="${target}"]`).boundingBox()];
        expect(Math.abs((cover?.width ?? 0) - (frame?.width ?? 0))).toBeLessThanOrEqual(1);
        await page.mouse.up();
        await expect(merge).toHaveCount(0);
        await expect(page.locator("[data-editor-group]")).toHaveCount(1);
        await expect(page.locator("[data-editor-group-head] [data-editor-tab]").filter({hasText: "a.md"})).toHaveCount(1);
        expect(await node?.evaluate((element) => element.isConnected)).toBe(true);
        await closeAll(page);
    });

    test("目标组已有同一文件：标签条与正文中央都是并入，盖一层写“添加为标签”，不插进标签条；落点指示同样画中央；松手并掉（workbench/editor.md 输出 55）", async ({page}) => {
        // 起拖的位置只量一次：要宽到拆分后左组的标签都放得下、不滚动。
        await page.setViewportSize({width: 1920, height: 900});
        await open(page);
        await closeAll(page);
        for (const name of ["a", "b"]) await item(page, `project://notes/${name}.md`).dblclick();
        await page.locator("[data-editor-group-head-active] [data-title-action-key=\"own:split-right\"]").click();
        await expect(heads(page)).toHaveCount(2);
        const target = (await page.locator("[data-editor-group-active]").getAttribute("data-editor-group")) ?? "";
        const leftTab = heads(page).nth(0).locator("[data-editor-tab]").filter({hasText: "b.md"});
        const rightTabs = heads(page).nth(1).locator("[data-editor-tab]");
        const strip = await heads(page).nth(1).locator("[data-editor-tabs]").boundingBox();
        const targetGroup = await page.locator(`[data-editor-group="${target}"]`).boundingBox();
        const from = await leftTab.boundingBox();
        if (strip === null || targetGroup === null || from === null) throw new Error("没有矩形");
        const press = async (): Promise<void> => {
            await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
            await page.mouse.down();
            await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2, {steps: 2});
        };

        // 落点指示（缺省减少动效）：标签条上画的是那一组的正文，写“添加为标签”，不画插入线。
        await press();
        await page.mouse.move(strip.x + strip.width - 40, strip.y + 16, {steps: 8});
        await expect(page.locator("[data-drop-feedback-label]")).toHaveText("添加为标签");
        await expect(page.locator("[data-drop-kind]")).toHaveAttribute("data-drop-kind", "center");
        const area = await page.locator("[data-drop-feedback-area]").boundingBox();
        expect(area !== null && area.x >= targetGroup.x - 1 && area.x + area.width <= targetGroup.x + targetGroup.width + 1 && area.height > targetGroup.height * 0.5).toBe(true);
        await page.keyboard.press("Escape");
        await expect(page.locator("html")).not.toHaveAttribute("data-workbench-dragging", "");
        await page.mouse.up();
        await expect(rightTabs).toHaveCount(1);

        // 实时布局：标签条上不吸收，目标盖一层，卡片头写同样的字；目标的标签条里还是它自己那一个。
        await page.emulateMedia({reducedMotion: "no-preference"});
        await press();
        await page.mouse.move(strip.x + strip.width - 40, strip.y + 16, {steps: 8});
        const merge = page.locator("[data-live-merge]");
        await expect(merge).toHaveAttribute("data-live-merge-panel", target);
        await expect(page.locator("[data-drag-card-hint]")).toHaveText("添加为标签");
        await expect(rightTabs).toHaveCount(1);
        // 正文中央同样是并入。
        await page.mouse.move(targetGroup.x + targetGroup.width / 2, targetGroup.y + targetGroup.height / 2, {steps: 4});
        await expect(merge).toHaveAttribute("data-live-merge-panel", target);
        await page.mouse.up();
        await expect(merge).toHaveCount(0);
        await expect(heads(page)).toHaveCount(2);
        await expect(heads(page).nth(0).locator("[data-editor-tab]").filter({hasText: "b.md"})).toHaveCount(0);
        await expect(rightTabs.filter({hasText: "b.md"})).toHaveCount(1);
        await closeAll(page);
    });

    test("拖回自己这一组的正文中央（docs/specs/ui/workbench-layout.md 输出 38）：一拖出标签条就拿起卡片，这一组接着显示另一个标签；中央盖一层、不写字；回到标签条里它跟着指针、盖在邻居上有不透明的底；松手回到原来的位置、成为活动标签，内容是同一个节点", async ({page}) => {
        await page.emulateMedia({reducedMotion: "no-preference"});
        await page.setViewportSize({width: 1440, height: 900});
        await open(page);
        await closeAll(page);
        for (const name of ["a", "b", "c"]) await item(page, `project://notes/${name}.md`).dblclick();
        // 拖中间那个、不活动的 b.md：松手要激活它，位置不变。
        await tabs(page).filter({hasText: "a.md"}).click();
        await expect(prose(page)).toContainText("第一章");
        const content = page.locator("[data-editor-group-active]");
        const group = (await content.getAttribute("data-editor-group")) ?? "";
        const tab = tabs(page).filter({hasText: "b.md"});
        const [body, from] = [await content.boundingBox(), await tab.boundingBox()];
        if (body === null || from === null) throw new Error("没有矩形");
        await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
        await page.mouse.down();
        await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2, {steps: 2});
        await page.mouse.move(body.x + body.width / 2, body.y + body.height / 2, {steps: 8});
        const card = page.locator("[data-lifted]");
        await expect(card).toHaveCount(1);
        await expect(card.locator("[data-editor-prose]")).toContainText("第二章");
        const node = await card.elementHandle();
        // 撕下：这一组的头里没有它（不留空位），正文是 a.md，不是空的。
        await expect(labels(page)).toHaveText(["a.md", "c.md"]);
        await expect(page.locator("[data-editor-prose]:visible", {hasText: "第一章"})).toHaveCount(1);
        const merge = page.locator("[data-live-merge]");
        await expect(merge).toHaveAttribute("data-live-merge-panel", group);
        await expect(merge).toHaveText("");
        // 回到自己标签条它原来的位置：卡片收回，它回到条里；再拖到中央又撕下。
        await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2, {steps: 8});
        await expect(card).toHaveCount(0);
        await expect(labels(page)).toHaveText(["a.md", "b.md", "c.md"]);
        // 它不是活动标签，跟着指针会盖到邻居上：底不透明，邻居的字不透上来（拖动中没有悬停的样子）。
        const frame = tab.locator("xpath=ancestor::*[contains(concat(' ', @class, ' '), ' nb-tab-frame ')][1]");
        await expect.poll(() => frame.evaluate((element) => {
            const context = document.createElement("canvas").getContext("2d");
            if (context === null) return -1;
            context.fillStyle = getComputedStyle(element, "::before").backgroundColor;
            context.fillRect(0, 0, 1, 1);
            return context.getImageData(0, 0, 1, 1).data[3];
        })).toBe(255);
        await page.mouse.move(body.x + body.width / 2, body.y + body.height / 2, {steps: 8});
        await expect(card).toHaveCount(1);
        await expect(labels(page)).toHaveText(["a.md", "c.md"]);
        await expect(merge).toHaveAttribute("data-live-merge-panel", group);
        await page.mouse.up();
        await expect(merge).toHaveCount(0);
        await expect(card).toHaveCount(0);
        await expect(page.locator("[data-editor-group]")).toHaveCount(1);
        await expect(labels(page)).toHaveText(["a.md", "b.md", "c.md"]);
        await expect(page.locator("[data-editor-tab][aria-selected=\"true\"] [data-editor-tab-label]")).toHaveText("b.md");
        await expect(prose(page)).toContainText("第二章");
        expect(await node?.evaluate((element) => element.isConnected)).toBe(true);
        await closeAll(page);
    });

    test("组内换位按被拖的标签算（docs/specs/ui/workbench-layout.md 输出 38“标签条上”）：A | B、A 活动，抓在 B 靠右的地方往左拖，B 的左沿过了 A 的中线 A 就让到后面，指针还在 A 的中线右边；往右拖到 B 的右沿过了 A 画出来的中线又回原位；松手是预览的样子", async ({page}) => {
        await page.emulateMedia({reducedMotion: "no-preference"});
        await page.setViewportSize({width: 1440, height: 900});
        await open(page);
        await closeAll(page);
        for (const name of ["a", "b"]) await item(page, `project://notes/${name}.md`).dblclick();
        await tabs(page).filter({hasText: "a.md"}).click();
        await expect(prose(page)).toContainText("第一章");
        await expect(labels(page)).toHaveText(["a.md", "b.md"]);
        const frameOf = (name: string) => tabs(page).filter({hasText: name}).locator("xpath=ancestor::*[contains(concat(' ', @class, ' '), ' nb-tab-frame ')][1]");
        const [a, b, button] = [await frameOf("a.md").boundingBox(), await frameOf("b.md").boundingBox(), await tabs(page).filter({hasText: "b.md"}).boundingBox()];
        if (a === null || b === null || button === null) throw new Error("没有矩形");
        const middleOfA = a.x + a.width / 2;
        // 抓在 B 的标签按钮右缘往左 4px（再往右是关闭按钮，按在那里不起拖）：B 的左沿在 left 时指针在 left + grab。
        const grab = button.x + button.width - 4 - b.x;
        const y = b.y + b.height / 2;
        await page.mouse.move(b.x + grab, y);
        await page.mouse.down();
        await page.mouse.move(b.x + grab - 10, y, {steps: 2});
        const leftEdgeAt = (left: number) => page.mouse.move(left + grab, y, {steps: 6});

        // B 的左沿过了 A 的中线 10px：指针离 A 的中线还有一截（按指针判的话 A 不动，B 都到了最左端 A 还没让）。
        expect(middleOfA - 10 + grab).toBeGreaterThan(middleOfA);
        await leftEdgeAt(middleOfA - 10);
        await expect(page.locator("[data-lifted]")).toHaveCount(0);
        await expect(labels(page)).toHaveText(["b.md", "a.md"]);
        // 往右：A 在预览里画在 B 后面，B 的右沿过了它画出来的中线（即左沿过了它原来的中线）才换回去；差 4px 时不换。
        await leftEdgeAt(middleOfA - 4);
        await expect(labels(page)).toHaveText(["b.md", "a.md"]);
        await leftEdgeAt(middleOfA + 10);
        await expect(labels(page)).toHaveText(["a.md", "b.md"]);
        await leftEdgeAt(middleOfA - 10);
        await expect(labels(page)).toHaveText(["b.md", "a.md"]);
        await page.mouse.up();
        await expect(page.locator("html")).not.toHaveAttribute("data-workbench-dragging", "");
        await expect(page.locator("[data-editor-group]")).toHaveCount(1);
        await expect(labels(page)).toHaveText(["b.md", "a.md"]);
        await closeAll(page);
    });
});
