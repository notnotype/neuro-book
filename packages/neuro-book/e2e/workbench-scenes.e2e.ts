/**
 * 场景模式在真实 Chrome 中的验收（docs/specs/ui/workbench-shell.md 外壳验收 46–48）：生产构建的后端与前端，项目 `book` 先登记好。
 * 别的外壳用例先切到 IDE 模式（`enterIdeMode`），这里专门看默认的场景模式：写作景、收起的写作助手与通知、Agent 景的 Bot 页与对照文档、
 * 场景画不出的视图换到 IDE。等页面上可观察的变化，不按时长等待。
 */

import {randomUUID} from "node:crypto";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {localModelSettings} from "nbook/plugins/agent/testing/endpoint";

import {startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";
import {NOTICE_TITLE, TELEMETRY_ON} from "./support/telemetry";

let tmp = "";
let server: ProductServer;

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "workbench-scenes");
    const projectDir = join(tmp, "Book");
    const stateRoot = join(tmp, "state");
    const id = randomUUID();
    const files: Record<string, string> = {".nbook/project.json": JSON.stringify({schema: 1, id}), "notes/a.md": "第一章\n", "notes/b.md": "第二份\n第二行\n"};
    for (const [path, text] of Object.entries(files)) {
        await mkdir(dirname(join(projectDir, path)), {recursive: true});
        await writeFile(join(projectDir, path), text);
    }
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: projectDir}]}));
    // 首次启动的统计告知是一条常驻通知，正好落在右下角：用它看通知与收起的写作助手不重叠。
    server = await startProductServer(stateRoot, {env: TELEMETRY_ON});
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const shell = (page: Page) => page.locator("[data-workbench-shell]");
const titlebar = (page: Page) => page.locator("[data-workbench-titlebar]");
const capsule = (page: Page) => page.locator("[data-companion-capsule]");
const companionWindow = (page: Page) => page.locator("[data-writing-companion]");
const stageEditorToggle = (page: Page) => page.locator('[data-scene-action="stage-editor"]');
const editorTab = (page: Page, name: string) => page.locator("[data-editor-tab]").filter({hasText: `${name}.md`});
/** 常用的五景；实验性的“扮演”排在第六，场景条放不下，收在“更多场景”里。 */
const SCENES = ["writing", "canon", "causal", "arrange", "agent"];

/** 点场景条里的一段，等外壳换过去。 */
async function selectScene(page: Page, name: string): Promise<void> {
    await titlebar(page).locator(`[data-titlebar-scene-switch] [data-value="nbook.scene.${name}"]`).click();
    await expect(shell(page)).toHaveAttribute("data-workbench-scene", `nbook.scene.${name}`);
}

async function open(page: Page): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await expect(shell(page)).toHaveAttribute("data-workbench-mode-ready", "true");
}

async function runCommand(page: Page, title: string): Promise<void> {
    const combobox = page.getByRole("combobox", {name: "输入命令，或输入 : 跳到某一行"});
    // 命令宿主随页面异步加载：按到面板出现为止。
    await expect(async () => {
        await page.keyboard.press("Control+Shift+P");
        await expect(combobox).toBeFocused({timeout: 500});
    }).toPass();
    await page.keyboard.type(title);
    await page.getByRole("option", {name: title}).first().click();
}

test("默认进写作景：没有状态栏；写作助手收起成右下角的胶囊、稿面没被浮窗压住；首启通知整列在胶囊上方；点胶囊展开（输出 46、47）", async ({page}) => {
    await open(page);
    await expect(shell(page)).toHaveAttribute("data-workbench-mode", "scene");
    await expect(shell(page)).toHaveAttribute("data-workbench-scene", "nbook.scene.writing");
    await expect(page.locator("[data-workbench-status-bar]")).toHaveCount(0);
    await expect(page.locator("[data-workbench-scene-bottom-bar]")).toBeVisible();
    await expect(page.locator("[data-chapters-view]")).toBeVisible();

    await expect(capsule(page)).toBeVisible();
    await expect(companionWindow(page)).toHaveAttribute("data-mode", "collapsed");

    const notice = page.locator("[data-notification-stack] [role='status']").filter({hasText: NOTICE_TITLE});
    await expect(notice).toBeVisible();
    await expect.poll(async () => {
        const noticeBox = await notice.boundingBox();
        const capsuleBox = await capsule(page).boundingBox();
        if (noticeBox === null || capsuleBox === null) return false;
        return noticeBox.y + noticeBox.height <= capsuleBox.y;
    }).toBe(true);

    await capsule(page).click();
    await expect(companionWindow(page)).toHaveAttribute("data-mode", "float");
    await expect(capsule(page)).toHaveCount(0);
});

test("写作景选“满宽”时，稿纸照样让开右下角没拖动过的浮窗（editor 输出 52）", async ({page}) => {
    await page.setViewportSize({width: 1440, height: 900});
    const settings = join(tmp, "state", "settings.json");
    await writeFile(settings, JSON.stringify({"nbook.editor/markdown.lineWidth": "full"}));
    try {
        await open(page);
        await titlebar(page).locator('[data-titlebar-mode-switch] [data-value="ide"]').click();
        await page.locator('[data-explorer-row="project://notes"]').click();
        await page.locator('[data-explorer-row="project://notes/a.md"]').dblclick();
        await titlebar(page).locator('[data-titlebar-mode-switch] [data-value="scene"]').click();
        await editorTab(page, "a").click();
        await expect(page.locator('[data-line-width="full"]:visible')).toBeVisible();
        await capsule(page).click();
        await expect(companionWindow(page)).toHaveAttribute("data-mode", "float");
        const paper = page.locator(".markdown-control:visible");
        await expect.poll(async () => {
            const [paperBox, windowBox] = [await paper.boundingBox(), await companionWindow(page).boundingBox()];
            return paperBox !== null && windowBox !== null && paperBox.x + paperBox.width <= windowBox.x;
        }).toBe(true);
    } finally {
        await rm(settings, {force: true});
    }
});

test("Agent 景：右栏仅展示 Bot 列表且无底部“Bot / 会话”切换导航、默认直达主 Bot；别处在编辑区打开对话时对照文档自动展开（输出 48）", async ({page}) => {
    await open(page);
    await selectScene(page, "agent");
    await expect(page.locator("[data-messages-page=bot]")).toBeVisible();
    await expect(page.locator("[data-messages-nav]")).toHaveCount(0);
    await expect(page.locator('[data-messages-contact][aria-current="true"]')).toBeVisible();
    await expect(page.locator("[data-messages-pick-bot]")).toHaveCount(0);
    await expect(stageEditorToggle(page)).toHaveAttribute("aria-pressed", "false");

    await runCommand(page, "在编辑区打开对话");
    await expect(stageEditorToggle(page)).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("[data-editor-group-active]")).toBeVisible();
    await expect(shell(page)).toHaveAttribute("data-workbench-mode", "scene");
});

test("Agent 景：右栏的几个入口各自切得动，点当前那个不收起舞台；IDE 模式右栏停在哪不受影响，刷新后回到消息视图（输出 48）", async ({page}) => {
    await open(page);
    await selectScene(page, "agent");
    const band = page.locator('[data-rail="auxiliarybar"] [data-tool-band]');
    const entry = (view: string) => band.locator(`[data-tool-view="${view}"]`);
    // 限定在消息视图的侧栏名单内：会话容器里的 Bot 对话（`[data-bot-sessions]`）也用同一个名单组件。
    const messages = page.locator("[data-messages-list-panel] [data-messages-page=bot]");
    await expect(messages).toBeVisible();

    const groups = page.locator("[data-session-groups]");
    // 外部对话并进了消息视图，没有自己的入口。
    await expect(entry("nbook.agent.external-chats")).toHaveCount(0);

    // “会话”默认不占席位，经命令落位后才有入口；它里面有两个视图，入口按容器找。
    const sessions = band.locator('[data-tool-entry="nbook.agent.sessions-hub"]');
    await runCommand(page, "搜索会话");
    await expect(shell(page)).toHaveAttribute("data-workbench-mode", "scene");
    await expect(shell(page)).toHaveAttribute("data-workbench-scene", "nbook.scene.agent");
    await expect(groups).toBeVisible();
    await expect(messages).toBeHidden();
    await expect(sessions).toHaveAttribute("aria-pressed", "true");
    // 再点当前这个：舞台还在，不收成一条。
    await sessions.click();
    await expect(groups).toBeVisible();

    await entry("nbook.agent.conversation").click();
    await expect(groups).toBeHidden();
    await expect(messages).toBeVisible();

    await sessions.click();
    await expect(groups).toBeVisible();
    await page.reload();
    await expect(shell(page)).toHaveAttribute("data-workbench-scene", "nbook.scene.agent");
    await expect(messages).toBeVisible();
    await expect(groups).toBeHidden();
});

test("Agent 景：名单树不再重复列“人设与记忆”，面板头“记忆与文件”页可查看空记忆并定位 Bot 目录，不报资源管理器没打开", async ({page}) => {
    const settings = join(tmp, "state", "settings.json");
    await writeFile(settings, JSON.stringify(localModelSettings("http://127.0.0.1:1/v1")));
    try {
        await open(page);
        await selectScene(page, "agent");
        const toggle = page.locator("[data-messages-tree-toggle]").first();
        await expect(toggle).toHaveAttribute("aria-expanded", "false");
        await toggle.click();
        await expect(page.locator("[data-tree-files-toggle]")).toHaveCount(0);
        const filesTab = page.locator('[data-delegates-switch] [data-value="files"]');
        await expect(filesTab).toBeVisible();
        await filesTab.click();
        await expect(page.locator("[data-bot-files-empty]")).toBeVisible();
        await page.locator("[data-bot-files-reveal]").click();
        await expect(page.locator('[data-explorer-row="bots://lyra"]')).toBeVisible();
        await expect(page.getByText("资源管理器尚未打开")).toHaveCount(0);
    } finally {
        await rm(settings, {force: true});
    }
});

test("写作景里用命令打开文件视图：场景画不出它，换到 IDE 模式后可见（输出 48）", async ({page}) => {
    await open(page);
    await expect(shell(page)).toHaveAttribute("data-workbench-scene", "nbook.scene.writing");
    await runCommand(page, "打开视图");
    await page.keyboard.type("文件");
    await page.getByRole("option", {name: /^文件$/}).first().click();
    await expect(shell(page)).toHaveAttribute("data-workbench-mode", "ide");
    await expect(page.locator('[data-explorer-row="project://notes"]')).toBeVisible();
});

test("五个场景来回换：顶栏三段都不移动，写作景仍停在第二份、标签一个不少；因果与编排直接是画布、没有标签条（输出 46）", async ({page}) => {
    await page.setViewportSize({width: 1440, height: 900});
    await open(page);
    await titlebar(page).locator('[data-titlebar-mode-switch] [data-value="ide"]').click();
    for (const name of ["a", "b"]) {
        const row = page.locator(`[data-explorer-row="project://notes/${name}.md"]`);
        if (await row.count() === 0) await page.locator('[data-explorer-row="project://notes"]').click();
        await row.dblclick();
        await expect(editorTab(page, name)).toHaveAttribute("aria-selected", "true");
    }
    await titlebar(page).locator('[data-titlebar-mode-switch] [data-value="scene"]').click();
    await expect(shell(page)).toHaveAttribute("data-workbench-scene", "nbook.scene.writing");
    // 活动标签跟着走：在 IDE 模式里看的是第二份，切回写作景仍是它（刚打开时写作景停在欢迎页）；在这边换了，切过去也跟着换。
    await expect(editorTab(page, "b")).toHaveAttribute("aria-selected", "true");
    await editorTab(page, "a").click();
    await titlebar(page).locator('[data-titlebar-mode-switch] [data-value="ide"]').click();
    await expect(editorTab(page, "a")).toHaveAttribute("aria-selected", "true");
    await editorTab(page, "b").click();
    await titlebar(page).locator('[data-titlebar-mode-switch] [data-value="scene"]').click();
    await expect(editorTab(page, "b")).toHaveAttribute("aria-selected", "true");

    const boxes = async () => Promise.all(["[data-titlebar-project]", "[data-titlebar-scene-switch]", "[data-titlebar-mode-switch]", "[data-titlebar-appearance]", "[data-titlebar-settings]", "[data-titlebar-account]"].map(async (selector) => titlebar(page).locator(selector).boundingBox()));
    const before = await boxes();
    // 场景条居中。
    expect(Math.abs(before[1]!.x + before[1]!.width / 2 - 720)).toBeLessThanOrEqual(1);
    for (const name of [...SCENES.slice(1), "roleplay", "writing"]) {
        await selectScene(page, name);
        expect(await boxes(), name).toEqual(before);
        await expect(titlebar(page).locator("[data-scene-action]")).toHaveCount(0);
        if (name === "causal" || name === "arrange") {
            await expect(page.locator(name === "causal" ? "[data-beat-net]" : "[data-story-beat-arrange]")).toBeVisible();
            await expect(page.locator("[data-editor-tab]:visible")).toHaveCount(0);
        }
    }
    // 场景模式 ↔ IDE 模式切换时，顶栏最右端的「场景/IDE + 日夜 + 设置 + 头像」保持稳固对齐。
    await titlebar(page).locator('[data-titlebar-mode-switch] [data-value="ide"]').click();
    await expect(shell(page)).toHaveAttribute("data-workbench-mode", "ide");
    const ideRight = await Promise.all(["[data-titlebar-mode-switch]", "[data-titlebar-appearance]", "[data-titlebar-settings]", "[data-titlebar-account]"].map(async (selector) => titlebar(page).locator(selector).boundingBox()));
    expect(ideRight).toEqual(before.slice(2));
    await titlebar(page).locator('[data-titlebar-mode-switch] [data-value="scene"]').click();
    await expect(shell(page)).toHaveAttribute("data-workbench-mode", "scene");
    await expect(editorTab(page, "b")).toHaveAttribute("aria-selected", "true");
    await expect(editorTab(page, "a")).toBeVisible();
});

test("写作助手浮窗里按 Escape 收成胶囊", async ({page}) => {
    await page.setViewportSize({width: 1440, height: 900});
    await open(page);
    await capsule(page).click();
    await expect(companionWindow(page)).toHaveAttribute("data-mode", "float");
    // 这里没配模型，输入框被“接上模型”盖着：焦点放在它的按钮上。
    const door = companionWindow(page).locator("[data-model-door-connect]");
    await expect(async () => {
        await door.focus();
        await expect(door).toBeFocused({timeout: 500});
    }).toPass();
    await page.keyboard.press("Escape");
    await expect(companionWindow(page)).toHaveAttribute("data-mode", "collapsed");
});

test("写作助手浮窗里焦点在输入框时，按 Escape 也收成胶囊", async ({page}) => {
    const settings = join(tmp, "state", "settings.json");
    // 配好模型，输入框才不被“接上模型”盖着；这里不发话，端点不用真的在。
    await writeFile(settings, JSON.stringify(localModelSettings("http://127.0.0.1:1/v1")));
    try {
        await page.setViewportSize({width: 1440, height: 900});
        await open(page);
        await capsule(page).click();
        const companion = companionWindow(page);
        await expect(companion).toHaveAttribute("data-mode", "float");
        const input = companion.locator("[contenteditable='true'], textarea").first();
        await expect(async () => {
            await input.focus();
            await expect(input).toBeFocused({timeout: 500});
        }).toPass();
        await expect(companion.locator("[data-model-door-connect]")).toHaveCount(0);
        await page.keyboard.press("Escape");
        await expect(companion).toHaveAttribute("data-mode", "collapsed");
    } finally {
        await rm(settings, {force: true});
    }
});

test("右岛与展开的搭子一起开：搭子停在右岛左边，稿纸不变窄；右岛收起后回到右下角（输出 46）", async ({page}) => {
    await page.setViewportSize({width: 1440, height: 900});
    await open(page);
    const cheat = page.locator('[data-scene-action="cheat"]');
    const island = page.locator('[data-leaf][data-leaf]:has([data-plot-chapter-cheat]), [data-content-leaf]:has([data-plot-chapter-cheat])').first();
    const paper = page.locator("[data-editor-prose]").first();
    const box = async (target: ReturnType<Page["locator"]>) => (await target.boundingBox())!;
    /** 右缘此刻开着哪几样。 */
    const shown = async (): Promise<string[]> => [
        ...(await cheat.getAttribute("aria-pressed") === "true" ? ["cheat"] : []),
        ...(await companionWindow(page).getAttribute("data-mode") === "collapsed" ? [] : ["companion"]),
    ];
    await expect(titlebar(page).locator("[data-scene-action]")).toHaveCount(0);
    await expect(cheat).toHaveCount(1);
    // 量稿纸宽度要先开着一份稿子：新开的写作景停在欢迎页。
    await titlebar(page).locator('[data-titlebar-mode-switch] [data-value="ide"]').click();
    const row = page.locator('[data-explorer-row="project://notes/a.md"]');
    if (await row.count() === 0) await page.locator('[data-explorer-row="project://notes"]').click();
    await row.dblclick();
    await titlebar(page).locator('[data-titlebar-mode-switch] [data-value="scene"]').click();
    await editorTab(page, "a").click();
    await expect(paper).toBeVisible();
    await cheat.click();
    await expect.poll(shown).toEqual(["cheat"]);
    await expect(island).toBeVisible();
    const before = (await box(paper)).width;
    await capsule(page).click();
    await expect.poll(shown).toEqual(["cheat", "companion"]);
    await expect.poll(async () => {
        const [companion, right] = [await box(companionWindow(page)), await box(island)];
        return companion.x + companion.width <= right.x;
    }).toBe(true);
    expect((await box(paper)).width).toBe(before);
    // 这么宽放不下右岛和停靠的搭子：按钮不可用，不是按了没反应。
    await expect(companionWindow(page).locator("[data-companion-dock]")).toBeDisabled();
    await cheat.click();
    await expect.poll(shown).toEqual(["companion"]);
    await expect.poll(async () => 1440 - (await box(companionWindow(page))).x - (await box(companionWindow(page))).width).toBeLessThan(40);
});

test("场景里的拖放只动场景：左岛的标题拿不起来；编辑器标签分屏时预览仍是场景的样子，两种模式都是两组（输出 46 的“场景里的拖放”）", async ({page}) => {
    await page.setViewportSize({width: 1440, height: 900});
    // 实时布局才摆预览；减弱动效时只有落点指示。
    await page.emulateMedia({reducedMotion: "no-preference"});
    await open(page);
    const mode = (value: string) => titlebar(page).locator(`[data-titlebar-mode-switch] [data-value="${value}"]`).click();
    await mode("ide");
    for (const name of ["a", "b"]) {
        const row = page.locator(`[data-explorer-row="project://notes/${name}.md"]`);
        if (await row.count() === 0) await page.locator('[data-explorer-row="project://notes"]').click();
        await row.dblclick();
        await expect(editorTab(page, name)).toHaveAttribute("aria-selected", "true");
    }
    await mode("scene");
    await expect(shell(page)).toHaveAttribute("data-workbench-scene", "nbook.scene.writing");
    const ideParts = page.locator("[data-rail], [data-explorer-row], [data-panel-toggle]").filter({visible: true});
    const outline = page.locator('[data-panel-tab="view:nbook.canon.chapters"]');
    const groups = page.locator("[data-editor-group-head]").filter({visible: true});
    const dragging = page.locator("html[data-workbench-dragging]");
    await expect(ideParts).toHaveCount(0);

    /** 按住 `source`，停在 `to`，不松手。 */
    const hold = async (source: ReturnType<Page["locator"]>, to: {readonly x: number; readonly y: number}): Promise<void> => {
        const box = (await source.boundingBox())!;
        await page.mouse.move(box.x + 20, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + 50, box.y + box.height / 2 + 8, {steps: 3});
        await page.mouse.move(to.x, to.y, {steps: 6});
    };
    const placed = await outline.boundingBox();
    await hold(outline, {x: 760, y: 500});
    await expect(dragging).toHaveCount(0);
    await page.mouse.up();
    expect(await outline.boundingBox()).toEqual(placed);

    const paper = (await page.locator("[data-editor-group-active]").boundingBox())!;
    await hold(editorTab(page, "b"), {x: paper.x + paper.width - 40, y: paper.y + paper.height / 2});
    await expect(dragging).toHaveCount(1);
    await expect(page.locator("[data-live-slot]")).toBeVisible();
    await expect(ideParts).toHaveCount(0);
    expect(await outline.boundingBox()).toEqual(placed);
    await page.mouse.up();
    await expect(groups).toHaveCount(2);
    await mode("ide");
    await expect(groups).toHaveCount(2);
});

/** 场景右侧那个视图浮着时的窗：头与外框在一层，内容在另一层。 */
const sceneWindow = (page: Page) => page.locator('[data-leaf^="scene-float:"]');
type Box = {readonly x: number; readonly y: number; readonly width: number; readonly height: number};
const overlap = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
/** 等过渡走完：连着两次量到的一样。 */
async function settledBox(locator: ReturnType<Page["locator"]>): Promise<Box> {
    let last = "";
    await expect.poll(async () => {
        const now = JSON.stringify(await locator.boundingBox());
        const same = now === last && now !== "null";
        last = now;
        return same;
    }).toBe(true);
    return JSON.parse(last) as Box;
}

test("本章剧情在右岛与浮窗之间拖：拖出来浮在松手处，关掉、刷新后再打开还在原处；拖到画布右缘停回右岛；IDE 布局不变（输出 46 的“右岛与浮窗”“场景自己的摆法”）", async ({page}) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.emulateMedia({reducedMotion: "no-preference"});
    await open(page);
    const cheat = page.locator('[data-scene-action="cheat"]');
    const view = page.locator("[data-plot-chapter-cheat]");
    const float = sceneWindow(page);
    /** 按住视图的头（它的框架按钮左边那一段空白），停在 `to`，不松手。 */
    const hold = async (to: {readonly x: number; readonly y: number}): Promise<void> => {
        const button = (await page.locator('[data-panel-action="nbook.view.toggle-scene-view-float"]').boundingBox())!;
        const from = {x: button.x - 90, y: button.y + button.height / 2};
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(from.x - 12, from.y + 12, {steps: 3});
        await page.mouse.move(to.x, to.y, {steps: 8});
    };
    await cheat.click();
    const island = await settledBox(view);
    await expect(float).toHaveCount(0);

    // 从右岛拖到一半又拖回来：和没拖过一样。
    await hold({x: 700, y: 400});
    await expect(page.locator("html[data-workbench-dragging]")).toHaveCount(1);
    await page.mouse.move(island.x + island.width / 2, 400, {steps: 6});
    await page.mouse.up();
    await expect(float).toHaveCount(0);
    expect(await settledBox(view)).toEqual(island);

    await hold({x: 620, y: 200});
    await page.mouse.up();
    await expect(float).toBeVisible();
    const placed = await settledBox(float);
    expect(placed.x).toBeLessThan(620);
    expect(placed.x + placed.width).toBeGreaterThan(620);
    // 四角能缩放，大小也记住。
    await page.mouse.move(placed.x + placed.width - 2, placed.y + placed.height - 2);
    await page.mouse.down();
    await page.mouse.move(placed.x + placed.width + 60, placed.y + placed.height - 80, {steps: 5});
    await page.mouse.up();
    const sized = await settledBox(float);
    expect(sized.width).toBeGreaterThan(placed.width + 40);

    await page.reload();
    await expect(shell(page)).toHaveAttribute("data-workbench-mode-ready", "true");
    await expect(cheat).toHaveAttribute("aria-pressed", "false");
    await cheat.click();
    await expect(float).toBeVisible();
    expect(await settledBox(float)).toEqual(sized);

    // 停到右侧：岛占的地方先画出来，松手停过去。
    await hold({x: 1424, y: 420});
    await expect(page.locator("[data-drop-feedback-label]")).toContainText("停到右侧");
    await page.mouse.up();
    await expect(float).toHaveCount(0);
    expect(await settledBox(view)).toEqual(island);

    // 焦点在里面按 Escape 只关浮窗；焦点回到打开它的那一枚。
    await page.locator('[data-panel-action="nbook.view.toggle-scene-view-float"]').click();
    await expect(float).toBeVisible();
    await page.locator('[data-panel-action="nbook.view.toggle-scene-view-float"]').focus();
    await page.keyboard.press("Escape");
    await expect(float).toHaveCount(0);
    await expect(cheat).toBeFocused();

    await titlebar(page).locator('[data-titlebar-mode-switch] [data-value="ide"]').click();
    await expect(view.filter({visible: true})).toHaveCount(0);
    await expect(float).toHaveCount(0);
});

test("浮着的本章剧情能和展开的写作助手同时开：都没动过时互不盖住，稿纸不窄于 480；拖开一样，另一样回到自己的大小（输出 46 的“不盖住正文与按钮”）", async ({page}) => {
    await page.setViewportSize({width: 1440, height: 900});
    await open(page);
    const float = sceneWindow(page);
    const assistant = companionWindow(page);
    await page.locator('[data-scene-action="cheat"]').click();
    await page.locator('[data-panel-action="nbook.view.toggle-scene-view-float"]').click();
    await expect(float).toBeVisible();
    await capsule(page).click();
    await expect(assistant).toHaveAttribute("data-mode", "float");
    for (const size of [{width: 1440, height: 900}, {width: 1920, height: 1080}, {width: 1280, height: 720}]) {
        await page.setViewportSize(size);
        const [plot, chat] = [await settledBox(float), await settledBox(assistant)];
        expect(overlap(plot, chat), JSON.stringify({size, plot, chat})).toBe(false);
        const paper = await settledBox(page.locator("[data-editor-group-active]"));
        expect(Math.min(plot.x, chat.x) - paper.x, JSON.stringify(size)).toBeGreaterThanOrEqual(480);
    }
    await page.setViewportSize({width: 1440, height: 900});
    const halved = await settledBox(assistant);
    const plot = await settledBox(float);
    const button = (await page.locator('[data-panel-action="nbook.view.toggle-scene-view-float"]').boundingBox())!;
    await page.mouse.move(button.x - 90, button.y + button.height / 2);
    await page.mouse.down();
    await page.mouse.move(plot.x - 300, plot.y + 60, {steps: 8});
    await page.mouse.up();
    await expect.poll(async () => (await assistant.boundingBox())!.height).toBeGreaterThan(halved.height + 100);
});

test("390 宽：场景条是一枚下拉、右端是 IDE 按钮，页面不横向滚动；场景动作留在主画布头右端；明暗按钮换整页（输出 46）", async ({page}) => {
    await page.setViewportSize({width: 390, height: 844});
    await open(page);
    await expect(titlebar(page).locator("[data-titlebar-scene-switch]")).toHaveCount(0);
    const dropdown = titlebar(page).locator("[data-titlebar-scene-dropdown]");
    await dropdown.click();
    await expect(page.getByRole("menuitemcheckbox")).toHaveCount(SCENES.length + 1);
    await page.getByRole("menuitemcheckbox", {name: "Agent"}).click();
    await expect(shell(page)).toHaveAttribute("data-workbench-scene", "nbook.scene.agent");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

    await expect(titlebar(page).locator("[data-scene-action]")).toHaveCount(0);
    await expect(stageEditorToggle(page)).toHaveAttribute("aria-pressed", "false");
    await stageEditorToggle(page).click();
    await expect(page.locator("[data-editor-group-active]")).toBeVisible();

    const root = page.locator("html");
    const appearance = await root.getAttribute("data-nb-appearance");
    await expect(titlebar(page).locator("[data-titlebar-settings]")).toBeVisible();
    await expect(titlebar(page).locator("[data-titlebar-account]")).toBeVisible();
    await titlebar(page).locator("[data-titlebar-appearance]").click();
    await expect(root).toHaveAttribute("data-nb-appearance", appearance === "dark" ? "light" : "dark");
    await titlebar(page).locator("button[data-titlebar-mode-switch]").click();
    await expect(shell(page)).toHaveAttribute("data-workbench-mode", "ide");
});

test("场景最底细栏与底部面板：默认收起、开关/高度/页签/最大化完全独立于 IDE、设定待处理直达、通知/任务/工作流留在场景底部打开（输出 46–48）", async ({page}) => {
    await page.setViewportSize({width: 1440, height: 900});
    await open(page);
    const bar = page.locator("[data-workbench-scene-bottom-bar]");
    const panelToggle = bar.locator("[data-scene-bottom-panel-toggle]");
    const panelStrip = page.locator('[data-region-strip="panel"]');
    const idePanelToggle = titlebar(page).locator('[data-titlebar-layout="panel"]');
    const modeSwitch = (value: "scene" | "ide") => titlebar(page).locator(`[data-titlebar-mode-switch] [data-value="${value}"]`).click();
    const activePanelEntry = async (): Promise<string> => (await panelStrip.locator('[data-region-entry][aria-pressed="true"]').first().textContent())?.trim() ?? "";
    const dragPanelSash = async (dy: number): Promise<void> => {
        const stripBox = (await panelStrip.boundingBox())!;
        const sash = await page.locator("[data-sash]").evaluateAll((els, stripY) => {
            for (const el of els) {
                const r = el.getBoundingClientRect();
                if (r.width > r.height && Math.abs(r.y + r.height / 2 - stripY) < 16) return {x: r.x + r.width / 2, y: r.y + r.height / 2};
            }
            return null;
        }, stripBox.y);
        expect(sash).not.toBeNull();
        await page.mouse.move(sash!.x, sash!.y);
        await page.mouse.down();
        await page.mouse.move(sash!.x, sash!.y + dy, {steps: 10});
        await page.mouse.up();
    };

    // 日夜、设置与头像统一在顶栏右上角；最底细栏左端干净留空、右端保留禅模式/统计/面板；禅模式禁用时读屏名仍含“禅模式”
    await expect(bar).toBeVisible();
    await expect(titlebar(page).locator("[data-titlebar-appearance]")).toBeVisible();
    await expect(titlebar(page).locator("[data-titlebar-settings]")).toBeVisible();
    await expect(titlebar(page).locator("[data-titlebar-account] [data-account-avatar]")).toBeVisible();
    await expect(bar.locator("[data-scene-bottom-account]")).toHaveCount(0);
    await expect(bar.locator("[data-scene-bottom-settings]")).toHaveCount(0);
    await expect(bar.locator("[data-scene-bottom-appearance]")).toHaveCount(0);
    await expect(bar.locator("[data-scene-bottom-zen]")).toBeVisible();
    await expect(bar.locator("[data-scene-bottom-zen]")).toHaveAttribute("aria-label", /禅模式/u);
    await expect(bar.locator("[data-scene-bottom-stats]")).toBeVisible();
    await expect(panelToggle).toHaveAttribute("aria-pressed", "false");

    // 切换到非写作场景：细栏仍在，禅模式隐藏
    await selectScene(page, "causal");
    await expect(bar).toBeVisible();
    await expect(bar.locator("[data-scene-bottom-zen]")).toHaveCount(0);
    await selectScene(page, "writing");

    // 先设好 IDE 基线：打开面板、切到“工作流”、拉高 60px、再测试最大化不漏进场景
    await modeSwitch("ide");
    await expect(shell(page)).toHaveAttribute("data-workbench-mode", "ide");
    await idePanelToggle.click();
    await expect(idePanelToggle).toHaveAttribute("aria-pressed", "true");
    await expect(panelStrip).toBeVisible();
    await panelStrip.locator("[data-region-entry]").filter({hasText: "工作流"}).first().click();
    await expect.poll(activePanelEntry).toContain("工作流");
    await dragPanelSash(-60);
    const ideBaselineTop = Math.round((await panelStrip.boundingBox())!.y);

    // IDE 最大化面板 -> 切到场景时目录仍可见、场景不被最大化盖住；切回 IDE 仍是最大化
    const ideMaxBtn = panelStrip.locator('[data-panel-action="nbook.view.toggle-panel-maximized"]');
    const ideMaxPressed = page.locator('[data-panel-action="nbook.view.toggle-panel-maximized"][aria-pressed="true"]:visible');
    await ideMaxBtn.click();
    await expect(ideMaxPressed).toHaveCount(1);
    await modeSwitch("scene");
    await expect(shell(page)).toHaveAttribute("data-workbench-mode", "scene");
    await expect(page.locator("[data-chapters-view]")).toBeVisible();
    await expect(panelToggle).toHaveAttribute("aria-pressed", "false");
    await modeSwitch("ide");
    await expect(ideMaxPressed).toHaveCount(1);
    await ideMaxPressed.first().click();
    await expect(ideMaxBtn).toHaveAttribute("aria-pressed", "false");
    expect(Math.abs(Math.round((await panelStrip.boundingBox())!.y) - ideBaselineTop)).toBeLessThanOrEqual(2);

    // 切回场景：面板默认仍收起；展开后面板头不给“最大化”和“浮动”按钮
    await modeSwitch("scene");
    await expect(panelToggle).toHaveAttribute("aria-pressed", "false");
    await panelToggle.click();
    await expect(panelToggle).toHaveAttribute("aria-pressed", "true");
    await expect(panelStrip).toBeVisible();
    await expect(panelStrip.locator('[data-panel-action="nbook.view.toggle-panel-maximized"]')).toHaveCount(0);
    await expect(panelStrip.locator('[data-panel-action="nbook.view.float"]')).toHaveCount(0);

    // 场景里拖高 120px + 用命令依次打开“通知”“后台任务”“工作流”：全部留在场景底部，且不改 IDE 的高度、页签、最大化、显隐
    await dragPanelSash(-120);
    const sceneDraggedTop = Math.round((await panelStrip.boundingBox())!.y);
    for (const viewName of ["通知", "后台任务", "工作流", "通知"] as const) {
        await runCommand(page, "打开视图");
        await page.keyboard.type(viewName);
        await page.getByRole("option", {name: new RegExp(`^${viewName}$`, "u")}).first().click();
        await expect(shell(page)).toHaveAttribute("data-workbench-mode", "scene");
        await expect(panelToggle).toHaveAttribute("aria-pressed", "true");
        await expect.poll(activePanelEntry).toContain(viewName);
    }

    // 设定景“待处理”按钮：面板正停在“通知”时不显示按下态；点了切到“待处理”并亮按下态；再点才收起
    await selectScene(page, "canon");
    const pendingBtn = page.locator('[data-scene-action="pending"]');
    await expect(pendingBtn).toHaveAttribute("aria-pressed", "false");
    await pendingBtn.click();
    await expect.poll(activePanelEntry).toContain("待处理");
    await expect(pendingBtn).toHaveAttribute("aria-pressed", "true");
    await pendingBtn.click();
    await expect(panelToggle).toHaveAttribute("aria-pressed", "false");
    await expect(pendingBtn).toHaveAttribute("aria-pressed", "false");
    // 面板收着时再点“待处理”直接打开并停在待处理
    await pendingBtn.click();
    await expect(panelToggle).toHaveAttribute("aria-pressed", "true");
    await expect.poll(activePanelEntry).toContain("待处理");
    await selectScene(page, "writing");

    // 切回 IDE 核验四项全未变：显隐（开）、页签（工作流）、最大化（假）、高度（ideBaselineTop）
    await modeSwitch("ide");
    await expect(idePanelToggle).toHaveAttribute("aria-pressed", "true");
    await expect.poll(activePanelEntry).toContain("工作流");
    await expect(ideMaxBtn).toHaveAttribute("aria-pressed", "false");
    expect(Math.abs(Math.round((await panelStrip.boundingBox())!.y) - ideBaselineTop)).toBeLessThanOrEqual(2);

    // IDE 拖到零收起面板后，场景里打开“通知”不许把 IDE 拖到零的面板重新打开
    await dragPanelSash(500);
    await expect(idePanelToggle).toHaveAttribute("aria-pressed", "false");
    await modeSwitch("scene");
    await runCommand(page, "打开视图");
    await page.keyboard.type("通知");
    await page.getByRole("option", {name: /^通知$/u}).first().click();
    await expect(panelToggle).toHaveAttribute("aria-pressed", "true");
    await expect.poll(activePanelEntry).toContain("通知");

    // 刷新后：场景记住自己的开合、高度与页签，IDE 仍保持收起与自己的基线
    await page.reload();
    await expect(shell(page)).toHaveAttribute("data-workbench-mode-ready", "true");
    await expect(shell(page)).toHaveAttribute("data-workbench-mode", "scene");
    await expect(panelToggle).toHaveAttribute("aria-pressed", "true");
    await expect.poll(activePanelEntry).toContain("通知");
    expect(Math.abs(Math.round((await panelStrip.boundingBox())!.y) - sceneDraggedTop)).toBeLessThanOrEqual(3);
    await modeSwitch("ide");
    await expect(idePanelToggle).toHaveAttribute("aria-pressed", "false");
});

test("写作景主画布头右端的“本章剧情”：分屏只在最右栏出现一次，关完标签不留空条并浮在原位，三态样式与按下态准确（输出 46）", async ({page}) => {
    await page.setViewportSize({width: 1440, height: 900});
    await open(page);
    await expect(titlebar(page).locator("[data-scene-action]")).toHaveCount(0);
    const cheat = page.locator('[data-scene-action="cheat"]');
    await expect(cheat).toHaveCount(1);
    await expect(cheat).toHaveAttribute("data-scene-action-form", "closed");
    await expect(cheat).toHaveAttribute("aria-pressed", "false");

    // 停靠态与浮动态样式切得准。
    await cheat.click();
    await expect(cheat).toHaveAttribute("data-scene-action-form", "dock");
    await expect(cheat).toHaveAttribute("aria-pressed", "true");
    await page.locator('[data-panel-action="nbook.view.toggle-scene-view-float"]').click();
    await expect(cheat).toHaveAttribute("data-scene-action-form", "float");
    await expect(cheat).toHaveAttribute("aria-pressed", "true");
    await cheat.click();
    await expect(cheat).toHaveAttribute("data-scene-action-form", "closed");
    await expect(cheat).toHaveAttribute("aria-pressed", "false");

    // 在 IDE 打开两份并向右分屏，再回写作景：两个编辑组里只在最右一栏出现一次。
    await titlebar(page).locator('[data-titlebar-mode-switch] [data-value="ide"]').click();
    for (const name of ["a", "b"]) {
        const row = page.locator(`[data-explorer-row="project://notes/${name}.md"]`);
        if (await row.count() === 0) await page.locator('[data-explorer-row="project://notes"]').click();
        await row.dblclick();
        await expect(editorTab(page, name)).toHaveAttribute("aria-selected", "true");
    }
    await runCommand(page, "向右拆分编辑器");
    await expect(page.locator("[data-editor-group-head]:visible")).toHaveCount(2);
    await titlebar(page).locator('[data-titlebar-mode-switch] [data-value="scene"]').click();
    await expect(page.locator("[data-editor-group-head]:visible")).toHaveCount(2);
    await expect(cheat).toHaveCount(1);
    const [headBoxes, cheatBox] = [
        await page.locator("[data-editor-group-head]:visible").evaluateAll((els) => els.map((el) => el.getBoundingClientRect().x)),
        await settledBox(cheat),
    ];
    const rightmostHeadX = Math.max(...headBoxes);
    expect(cheatBox.x).toBeGreaterThan(rightmostHeadX);

    // 关闭所有标签：没有空白标签条，按钮浮在主画布右上角且坐标与有标签时一致。
    const closeVisibleTabs = async (): Promise<void> => {
        while (await page.locator("[data-editor-tab-close]:visible").count() > 0) {
            await page.locator("[data-editor-tab-close]:visible").first().click();
        }
    };
    await closeVisibleTabs();
    await expect(page.locator("[data-editor-tab]:visible")).toHaveCount(0);
    await expect(page.locator("[data-scene-stage-actions]")).toBeVisible();
    await expect(cheat).toHaveCount(1);
    const emptyBox = await settledBox(cheat);
    expect(Math.abs(emptyBox.y - cheatBox.y)).toBeLessThanOrEqual(2);
    expect(Math.abs((emptyBox.x + emptyBox.width) - (cheatBox.x + cheatBox.width))).toBeLessThanOrEqual(2);

    // 无标签空态下打开停靠右岛：浮放按钮向左让出右岛宽度、y 不动、不与右岛重叠。
    await cheat.click();
    if (await cheat.getAttribute("data-scene-action-form") === "float") {
        await page.locator('[data-panel-action="nbook.view.toggle-scene-view-float"]').click();
    }
    await expect(cheat).toHaveAttribute("data-scene-action-form", "dock");
    const dockedIsland = page.locator('[data-leaf]:has([data-plot-chapter-cheat]), [data-content-leaf]:has([data-plot-chapter-cheat])').first();
    await expect(dockedIsland).toBeVisible();
    const [emptyDockedBtn, islandBox] = [await settledBox(cheat), await settledBox(dockedIsland)];
    expect(Math.abs(emptyDockedBtn.y - emptyBox.y)).toBeLessThanOrEqual(2);
    expect(emptyDockedBtn.x + emptyDockedBtn.width).toBeLessThanOrEqual(islandBox.x);
    await cheat.click();
    await expect(cheat).toHaveAttribute("data-scene-action-form", "closed");
});

test("因果、编排、Agent、扮演四景：主舞台头栏流式承接场景动作，外壳不叠浮放层，动作与舞台头栏按钮包围盒零相交且均可点（输出 46）", async ({page}) => {
    await page.setViewportSize({width: 1440, height: 900});
    await open(page);
    const checkNoOverlap = async (scene: string, stageSelector: string): Promise<void> => {
        await expect(titlebar(page).locator("[data-scene-action]"), `${scene} 顶栏无场景动作`).toHaveCount(0);
        await expect(page.locator("[data-scene-stage-actions]"), `${scene} 不走外壳浮放层`).toHaveCount(0);
        const actions = page.locator("[data-scene-action]:visible");
        const actionCount = await actions.count();
        expect(actionCount, `${scene} 至少一枚场景动作`).toBeGreaterThan(0);
        const stageButtons = page.locator(stageSelector);
        const stageCount = await stageButtons.count();
        expect(stageCount, `${scene} 舞台头栏按钮可见`).toBeGreaterThan(0);
        for (let i = 0; i < actionCount; i += 1) {
            const ab = await settledBox(actions.nth(i));
            for (let j = 0; j < stageCount; j += 1) {
                const sb = await stageButtons.nth(j).boundingBox();
                if (sb === null || sb.width === 0 || sb.height === 0) continue;
                expect(overlap(ab, sb), `${scene} action#${i} 与 stage#${j} 重叠: ${JSON.stringify({ab, sb})}`).toBe(false);
            }
        }
    };

    // 1. 因果景
    await selectScene(page, "causal");
    await expect(page.locator("[data-beat-net]")).toBeVisible();
    await expect(page.locator("[data-bn-checks-trigger]")).toBeVisible();
    await checkNoOverlap("causal", "[data-bn-region='head'] button:visible");
    await page.locator("[data-bn-checks-trigger]").click();
    await expect(page.locator("[data-bn-checks-trigger]")).toHaveAttribute("aria-pressed", "true");
    await page.locator("[data-bn-checks-trigger]").click();
    await page.locator('[data-scene-action="dual-view"]').click();
    await expect(page.locator('[data-scene-action="dual-view"]')).toHaveAttribute("aria-pressed", "true");
    await page.locator('[data-scene-action="dual-view"]').click();
    await expect(page.locator('[data-scene-action="dual-view"]')).toHaveAttribute("aria-pressed", "false");

    // 2. 编排景
    await selectScene(page, "arrange");
    await expect(page.locator("[data-story-beat-arrange]")).toBeVisible();
    await expect(page.locator("[data-ba-new]")).toBeVisible();
    await checkNoOverlap("arrange", "[data-ba-region='head'] button:not([data-scene-action]):visible");
    await page.locator("[data-ba-new]").click();
    await page.keyboard.press("Escape");
    await page.locator('[data-scene-action="cheat"]').click();
    await expect(page.locator('[data-scene-action="cheat"]')).toHaveAttribute("aria-pressed", "true");
    await page.locator('[data-scene-action="cheat"]').click();
    await expect(page.locator('[data-scene-action="cheat"]')).toHaveAttribute("aria-pressed", "false");

    // 3. Agent 景
    await selectScene(page, "agent");
    await expect(page.locator("[data-messages-page=bot]")).toBeVisible();
    await checkNoOverlap("agent", "[data-panel-head] button:not([data-scene-action]):visible");
    await stageEditorToggle(page).click();
    await expect(stageEditorToggle(page)).toHaveAttribute("aria-pressed", "true");
    await stageEditorToggle(page).click();
    await expect(stageEditorToggle(page)).toHaveAttribute("aria-pressed", "false");

    // 4. 扮演景
    await selectScene(page, "roleplay");
    await expect(page.locator("[data-rp-shelf], [data-rp-stage]").first()).toBeVisible();
    await checkNoOverlap("roleplay", "[data-rp-shelf] header button:not([data-scene-action]):visible, [data-rp-stage] header button:not([data-scene-action]):visible");
    if (await page.locator("[data-rp-import]:visible").count() > 0) {
        await page.locator("[data-rp-import]").click();
        await expect(page.getByRole("dialog")).toBeVisible();
        await page.keyboard.press("Escape");
    }
    await page.locator('[data-scene-action="radar"]').click();
    await expect(page.locator('[data-scene-action="radar"]')).toHaveAttribute("aria-pressed", "true");
    await page.locator('[data-scene-action="radar"]').click();
    await expect(page.locator('[data-scene-action="radar"]')).toHaveAttribute("aria-pressed", "false");
});
