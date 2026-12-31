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
const stageEditorToggle = (page: Page) => titlebar(page).locator('[data-titlebar-scene-action="stage-editor"]');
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
    const messages = page.locator("[data-messages-page=bot]");
    await expect(messages).toBeVisible();

    const groups = page.locator("[data-session-groups]");
    // 外部对话并进了消息视图，没有自己的入口。
    await expect(entry("nbook.agent.external-chats")).toHaveCount(0);

    // “会话”默认不占席位，经命令落位后才有入口；它里面有两个视图，入口按容器找。
    const sessions = band.locator('[data-tool-entry="nbook.agent.sessions-hub"]');
    await runCommand(page, "搜索会话");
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

    const boxes = async () => Promise.all(["[data-titlebar-project]", "[data-titlebar-scene-switch]", "[data-titlebar-mode-switch]"].map(async (selector) => titlebar(page).locator(selector).boundingBox()));
    const before = await boxes();
    // 场景条居中。
    expect(Math.abs(before[1]!.x + before[1]!.width / 2 - 720)).toBeLessThanOrEqual(1);
    for (const name of [...SCENES.slice(1), "writing"]) {
        await selectScene(page, name);
        expect(await boxes(), name).toEqual(before);
        if (name === "causal" || name === "arrange") {
            await expect(page.locator(name === "causal" ? "[data-beat-net]" : "[data-story-beat-arrange]")).toBeVisible();
            await expect(page.locator("[data-editor-tab]:visible")).toHaveCount(0);
        }
    }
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

test("写作景的右缘只有一样：展开搭子收起本章剧情，打开本章剧情收起搭子（输出 46）", async ({page}) => {
    await page.setViewportSize({width: 1440, height: 900});
    await open(page);
    const cheat = titlebar(page).locator('[data-titlebar-scene-action="cheat"]');
    /** 右缘此刻开着哪几样。 */
    const shown = async (): Promise<string[]> => [
        ...(await cheat.getAttribute("aria-pressed") === "true" ? ["cheat"] : []),
        ...(await companionWindow(page).getAttribute("data-mode") === "collapsed" ? [] : ["companion"]),
    ];
    await expect(titlebar(page).locator("[data-titlebar-scene-action]")).toHaveCount(2);
    await cheat.click();
    await expect.poll(shown).toEqual(["cheat"]);
    await capsule(page).click();
    await expect.poll(shown).toEqual(["companion"]);
    await cheat.click();
    await expect.poll(shown).toEqual(["cheat"]);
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

test("本章剧情摆成浮窗、拖到哪都记住：关掉、刷新后再打开还在原处，编排景与 IDE 布局不变（输出 46 的“场景自己的摆法”）", async ({page}) => {
    await page.setViewportSize({width: 1440, height: 900});
    await open(page);
    const cheat = titlebar(page).locator('[data-titlebar-scene-action="cheat"]');
    const float = page.locator("[data-scene-float]").filter({has: page.locator("[data-plot-chapter-cheat]")});
    await cheat.click();
    await page.locator('[data-panel-action="nbook.view.toggle-scene-view-float"]').click();
    await expect(float).toBeVisible();
    const from = (await float.boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + 23);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2 - 300, from.y + 23 - 60, {steps: 6});
    await page.mouse.up();
    const moved = (await float.boundingBox())!;
    expect(moved.x).toBeLessThan(from.x - 200);
    await page.reload();
    await expect(shell(page)).toHaveAttribute("data-workbench-mode-ready", "true");
    await expect(cheat).toHaveAttribute("aria-pressed", "false");
    await cheat.click();
    await expect(float).toBeVisible();
    await expect.poll(async () => { const box = await float.boundingBox(); return [Math.round(box!.x), Math.round(box!.y)]; }).toEqual([Math.round(moved.x), Math.round(moved.y)]);
});

test("390 宽：场景条是一枚下拉、右端是 IDE 按钮，页面不横向滚动；场景动作在应用菜单里点得到；明暗按钮换整页（输出 46）", async ({page}) => {
    await page.setViewportSize({width: 390, height: 844});
    await open(page);
    await expect(titlebar(page).locator("[data-titlebar-scene-switch]")).toHaveCount(0);
    const dropdown = titlebar(page).locator("[data-titlebar-scene-dropdown]");
    await dropdown.click();
    await expect(page.getByRole("menuitemcheckbox")).toHaveCount(SCENES.length + 1);
    await page.getByRole("menuitemcheckbox", {name: "Agent"}).click();
    await expect(shell(page)).toHaveAttribute("data-workbench-scene", "nbook.scene.agent");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

    await titlebar(page).locator("[data-titlebar-menu-entry]").click();
    const action = page.getByRole("menuitemcheckbox", {name: "对照文档"});
    await expect(action).toHaveAttribute("aria-checked", "false");
    await action.click();
    await expect(page.locator("[data-editor-group-active]")).toBeVisible();

    const root = page.locator("html");
    const appearance = await root.getAttribute("data-nb-appearance");
    await titlebar(page).locator("[data-titlebar-appearance]").click();
    await expect(root).toHaveAttribute("data-nb-appearance", appearance === "dark" ? "light" : "dark");
    await titlebar(page).locator("button[data-titlebar-mode-switch]").click();
    await expect(shell(page)).toHaveAttribute("data-workbench-mode", "ide");
});
