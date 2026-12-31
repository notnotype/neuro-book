/**
 * 弹到最外层的东西（窗口、菜单、提示、命令面板）用主题字体（docs/specs/theme/system.md）。它们经 Portal 挂在 body 下，不在工作台的
 * 容器里，只能从根上继承。比的是 `font-family` 的完整取值：在只装了一款中文黑体的机器上，两套不同的字体栈截图看不出差别。
 */

import {randomUUID} from "node:crypto";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {enterIdeMode, startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";

let tmp = "";
let server: ProductServer;

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "portal-font");
    const [id, projectDir, stateRoot] = [randomUUID(), join(tmp, "Book"), join(tmp, "state")];
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(projectDir, "note.md"), "灯塔熄灭了。\n");
    await writeFile(join(projectDir, ".nbook/project.json"), JSON.stringify({schema: 1, id, title: "雾港"}));
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: projectDir}]}));
    server = await startProductServer(stateRoot);
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

/** 一处最外层的界面：先等它出来，再确认它真在工作台之外，读它自己继承到的字体。 */
async function outerFont(page: Page, selector: string): Promise<string> {
    const surface = page.locator(selector).last();
    await expect(surface).toBeVisible();
    return surface.evaluate((element) => (element.closest("#app") === null ? getComputedStyle(element).fontFamily : "在工作台里面"));
}

test("书籍信息、设置窗口、菜单、右键菜单、提示与命令面板的字体和工作台里是同一串", async ({page}) => {
    await page.goto(new URL("/?project=book", server.url).href);
    await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-mode-ready", "true");
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    // 主题写的那一串，照浏览器的写法读出来：两边的引号与空格一致才能直接比。
    const theme = await page.evaluate(() => {
        const probe = document.createElement("span");
        probe.style.fontFamily = "var(--font-ui)";
        document.querySelector("#app")!.append(probe);
        const value = getComputedStyle(probe).fontFamily;
        probe.remove();
        return value;
    });
    expect(theme).toContain("Microsoft YaHei");
    expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toBe(theme);

    await page.locator("button.titlebar-book:not([inert] *)").click();
    expect(await outerFont(page, "[data-book-info]")).toBe(theme);
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-book-info]")).toHaveCount(0);

    await page.locator("button[data-titlebar-menu-entry]").hover();
    expect(await outerFont(page, ".nb-ui-tooltip-surface")).toBe(theme);
    await page.locator("button[data-titlebar-menu-entry]").click();
    expect(await outerFont(page, '[role="menu"][data-state="open"]')).toBe(theme);
    await page.getByRole("menuitem", {name: "软件设置"}).click();
    expect(await outerFont(page, '[role="dialog"]')).toBe(theme);
    await page.keyboard.press("Escape");
    await expect(page.locator('[role="dialog"]:visible')).toHaveCount(0);

    await page.keyboard.press("Control+Shift+P");
    expect(await outerFont(page, '[role="dialog"]')).toBe(theme);
    await page.keyboard.press("Escape");

    await enterIdeMode(page);
    await page.locator('[data-panel-tab="view:nbook.explorer"]').click({button: "right"});
    expect(await outerFont(page, '[role="menu"][data-state="open"]')).toBe(theme);
});
