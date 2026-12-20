/**
 * 重新打开回到原处（docs/specs/workbench/editor.md 输出 74、场景 54、55）：生产构建的后端与前端、真实 Chrome。滚动位置只有
 * 真实排版里才量得出来；看的是视野顶端是哪一段、哪一行，不比像素。
 */

import {randomUUID} from "node:crypto";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";
import {DatabaseSync} from "node:sqlite";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {CLIENT_IDENTITY_KEY} from "nbook/web/host/client-identity";

import {enterIdeMode, startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";
import {closeShownTab} from "./support/tabs";

const paragraphs = (count: number): string => `${Array.from({length: count}, (_, index) => `第 ${String(index + 1)} 段。山路上没有别的行人。`).join("\n\n")}\n`;
const lines = (count: number): string => `${Array.from({length: count}, (_, index) => `第 ${String(index + 1)} 行`).join("\n")}\n`;

let tmp = "";
let projectDir = "";
let server: ProductServer;

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "editor-positions");
    projectDir = join(tmp, "Book");
    const stateRoot = join(tmp, "state");
    const id = randomUUID();
    const files: Record<string, string> = {
        ".nbook/project.json": JSON.stringify({schema: 1, id}),
        "notes/long.md": paragraphs(120),
        "notes/clamp.md": paragraphs(120),
        "notes/other.md": "别的一章。\n",
        "notes/long.txt": lines(300),
    };
    for (const [path, text] of Object.entries(files)) {
        await mkdir(dirname(join(projectDir, path)), {recursive: true});
        await writeFile(join(projectDir, path), text);
    }
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: projectDir}]}));
    server = await startProductServer(stateRoot);
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const item = (page: Page, address: string) => page.locator(`[data-explorer-row="${address}"]`);
const labels = (page: Page) => page.locator("[data-editor-tab-label]");
const markdown = "[data-editor-group-active] [data-editor-kind=\"nbook.editor.markdown\"]:visible";
const prose = (page: Page) => page.locator(`${markdown} [data-editor-prose]`);
const scroller = (page: Page) => page.locator(`${markdown} [data-editor-control="markdown"]`);
const code = (page: Page) => page.locator("[data-editor-kind=\"nbook.editor.code\"]:visible .monaco-editor");

async function open(page: Page): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await expect(page.locator("[data-editor-group]").first()).toBeVisible();
    await expect(async () => {
        const folder = item(page, "project://notes");
        if (await folder.getAttribute("aria-expanded", {timeout: 3000}) !== "true") await folder.click({timeout: 3000});
        await expect(item(page, "project://notes/long.md")).toBeVisible({timeout: 1000});
    }).toPass();
    for (let guard = 0; guard < 10 && await page.locator("[data-editor-tab-close]").count() > 0; guard += 1) await closeShownTab(page);
}

/** 关闭按钮在标签按钮之外，按标签 id 对上。 */
const closeTab = async (page: Page, name: string): Promise<string> => {
    const id = await page.locator("[data-editor-tab]").filter({hasText: name}).getAttribute("data-editor-tab") ?? "";
    await page.locator(`[data-editor-tab-close="${id}"]`).click();
    return id;
};
/** 两帧：滚动事件与 Tiptap 聚焦后的滚动都排在下一帧。 */
const frames = (page: Page) => page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

/** 富文本视野顶端的那一段的开头（“第 N 段”）。 */
const topParagraph = (page: Page): Promise<string> => scroller(page).evaluate((box) => {
    const edge = box.getBoundingClientRect().top;
    const found = [...box.querySelectorAll("[data-editor-prose] > p")].find((block) => block.getBoundingClientRect().bottom > edge + 1);
    return found?.textContent?.split("。")[0] ?? "";
});

async function scrollProse(page: Page, top: number): Promise<void> {
    await scroller(page).evaluate((box, value) => {
        box.scrollTop = value;
    }, top);
    await frames(page);
}

/** 源码编辑器视野顶端那一行的文字。 */
const topLine = (page: Page): Promise<string> => code(page).evaluate((element) => {
    const edge = (element.querySelector(".monaco-scrollable-element") as HTMLElement).getBoundingClientRect().top;
    const shown = [...element.querySelectorAll<HTMLElement>(".view-line")]
        .filter((line) => line.getBoundingClientRect().bottom > edge + 1)
        .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
    return (shown[0]?.textContent ?? "").replaceAll(" ", " ");
});

/** 本页客户端在项目分区里一条记录的原文；还没写过为空串。 */
async function record(page: Page, key: "editor.tabs" | "editor.positions" | "workbench.layout"): Promise<string> {
    const client = await page.evaluate((identity) => localStorage.getItem(identity), CLIENT_IDENTITY_KEY);
    const db = new DatabaseSync(join(projectDir, ".nbook", "storage.sqlite"));
    try {
        const row = db.prepare("SELECT value FROM records WHERE key = ? AND client = ?").get(key, client) as {value: string} | undefined;
        return row?.value ?? "";
    } finally {
        db.close();
    }
}

test("富文本（场景 54）：光标在开头、滚到后面，预览标签被替换后再点回来，视野回到那一段而不是光标处", async ({page}) => {
    await open(page);
    await item(page, "project://notes/long.md").click();
    await prose(page).locator("p").first().click();
    await expect(prose(page)).toBeFocused();
    await scrollProse(page, 1500);
    const seen = await topParagraph(page);
    expect(seen).not.toBe("第 1 段");

    await item(page, "project://notes/other.md").click();
    await expect(labels(page)).toHaveText(["other.md"]);
    await item(page, "project://notes/long.md").click();
    await expect(labels(page)).toHaveText(["long.md"]);
    await expect.poll(() => topParagraph(page)).toBe(seen);
    await frames(page);
    expect(await topParagraph(page)).toBe(seen);
});

test("富文本：关掉旁边的标签、焦点交回时视野不跳回光标；关掉再打开还在原处", async ({page}) => {
    await open(page);
    await item(page, "project://notes/long.md").dblclick();
    await prose(page).locator("p").first().click();
    await expect(prose(page)).toBeFocused();
    await scrollProse(page, 1500);
    const seen = await topParagraph(page);

    await item(page, "project://notes/other.md").dblclick();
    await expect(prose(page)).toContainText("别的一章");
    await closeTab(page, "other.md");
    await expect(prose(page)).toBeFocused();
    await frames(page);
    expect(await topParagraph(page)).toBe(seen);

    await closeTab(page, "long.md");
    await expect(labels(page)).toHaveCount(0);
    await item(page, "project://notes/long.md").dblclick();
    await expect.poll(() => topParagraph(page)).toBe(seen);
});

test("富文本：关着的时候文件变短，停在末尾", async ({page}) => {
    await open(page);
    await item(page, "project://notes/clamp.md").dblclick();
    await expect(prose(page)).toBeVisible();
    await scrollProse(page, 3000);
    await closeTab(page, "clamp.md");
    await expect(labels(page)).toHaveCount(0);
    // 变短后仍长于一屏，记下的那一段已经没有了。
    await writeFile(join(projectDir, "notes/clamp.md"), paragraphs(30));
    await item(page, "project://notes/clamp.md").dblclick();
    await expect(prose(page).getByText("第 30 段。")).toBeInViewport();
    await expect(prose(page).getByText("第 1 段。", {exact: false}).first()).not.toBeInViewport();
});

test("富文本：拆分出的组和刷新后恢复的标签照旧滚到记下的光标（输出 30）", async ({page}) => {
    await open(page);
    await item(page, "project://notes/long.md").dblclick();
    await prose(page).getByText("第 60 段。").click();
    await page.keyboard.press("Control+\\");
    await expect(page.locator("[data-editor-group]")).toHaveCount(2);
    await expect(prose(page).getByText("第 60 段。")).toBeInViewport();
    const split = page.locator("[data-editor-group-active] [data-editor-prose]");
    await expect(split.getByText("第 60 段。")).toBeInViewport();
    // 刷新前等光标与这个标签在布局里的位置都落盘。
    await expect.poll(async () => {
        const saved = /"([^"]+)":\{"address":"project:\/\/notes\/long\.md"[^}]*"cursor":\{"offset":(\d+)\}/u.exec(await record(page, "editor.tabs"));
        return saved !== null && Number(saved[2]) > 100 && (await record(page, "workbench.layout")).includes(saved[1] ?? "-");
    }).toBe(true);
    await page.reload();
    await enterIdeMode(page);
    await expect(prose(page).getByText("第 60 段。")).toBeInViewport();
    await expect(page.locator("[data-editor-group]")).toHaveCount(2);
});

test("源码编辑器（场景 55）：关掉标签、刷新页面后重新打开回到原来的行；关着的时候文件变短，停在末尾", async ({page}) => {
    await open(page);
    await item(page, "project://notes/long.txt").dblclick();
    await expect(code(page)).toBeVisible();
    await code(page).locator(".view-line").first().click();
    await code(page).hover();
    // Monaco 把一次滚轮折成固定的一小段，多滚几次。
    for (let notch = 0; notch < 40; notch += 1) {
        await page.mouse.wheel(0, 500);
        await frames(page);
    }
    await expect.poll(() => topLine(page)).not.toBe("第 1 行");
    await frames(page);
    const seen = await topLine(page);

    // 同一个页面里关掉再打开。
    await closeTab(page, "long.txt");
    await expect(labels(page)).toHaveCount(0);
    await item(page, "project://notes/long.txt").dblclick();
    await expect.poll(() => topLine(page)).toBe(seen);

    const closed = await closeTab(page, "long.txt");
    // 刷新前等位置记下、关掉也落盘：布局还没存时刷新，这个标签会作为会话的一部分恢复出来，不算重新打开。
    await expect.poll(async () => (await record(page, "editor.positions")).includes("notes/long.txt")).toBe(true);
    await expect.poll(async () => (await record(page, "workbench.layout")).includes(closed) || (await record(page, "editor.tabs")).includes(closed)).toBe(false);
    await page.reload();
    await enterIdeMode(page);
    await expect(item(page, "project://notes/long.txt")).toBeVisible();
    await item(page, "project://notes/long.txt").dblclick();
    await expect.poll(() => topLine(page)).toBe(seen);

    await closeTab(page, "long.txt");
    await expect(labels(page)).toHaveCount(0);
    // 变短后仍长于一屏，记下的那一行已经没有了。
    await writeFile(join(projectDir, "notes/long.txt"), lines(60));
    await item(page, "project://notes/long.txt").dblclick();
    await expect(code(page).locator(".view-line").filter({hasText: /第.60.行/u})).toBeVisible();
    await expect.poll(() => topLine(page)).not.toBe("第 1 行");
});
