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
    const files: Record<string, string> = {".nbook/project.json": JSON.stringify({schema: 1, id}), "notes/a.md": "第一章\n"};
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
const companionToggle = (page: Page) => titlebar(page).locator("[data-titlebar-companion]:visible");
const stageEditorToggle = (page: Page) => titlebar(page).locator("[data-titlebar-stage-editor]:visible");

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
    await expect(companionToggle(page)).toHaveAttribute("aria-pressed", "false");

    const notice = page.locator("[data-notification-stack] [role='status']").filter({hasText: NOTICE_TITLE});
    await expect(notice).toBeVisible();
    await expect.poll(async () => {
        const noticeBox = await notice.boundingBox();
        const capsuleBox = await capsule(page).boundingBox();
        if (noticeBox === null || capsuleBox === null) return false;
        return noticeBox.y + noticeBox.height <= capsuleBox.y;
    }).toBe(true);

    await capsule(page).click();
    await expect(companionToggle(page)).toHaveAttribute("aria-pressed", "true");
    await expect(capsule(page)).toHaveCount(0);
});

test("Agent 景：右栏仅展示 Bot 列表且无底部“Bot / 会话”切换导航、默认直达主 Bot；别处在编辑区打开对话时对照文档自动展开（输出 48）", async ({page}) => {
    await open(page);
    await titlebar(page).locator('[data-titlebar-scene-switch] [data-value="nbook.scene.agent"]').click();
    await expect(shell(page)).toHaveAttribute("data-workbench-scene", "nbook.scene.agent");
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

test("写作景里用命令打开文件视图：场景画不出它，换到 IDE 模式后可见（输出 48）", async ({page}) => {
    await open(page);
    await expect(shell(page)).toHaveAttribute("data-workbench-scene", "nbook.scene.writing");
    await runCommand(page, "打开视图");
    await page.keyboard.type("文件");
    await page.getByRole("option", {name: /^文件$/}).first().click();
    await expect(shell(page)).toHaveAttribute("data-workbench-mode", "ide");
    await expect(page.locator('[data-explorer-row="project://notes"]')).toBeVisible();
});
