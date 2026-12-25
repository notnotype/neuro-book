/**
 * 版本历史（docs/specs/workspace/history.md 验收 7–9）在真实 Chrome 与生产构建上的验收：在正文里改两次存下，从章节目录打开版本历史，
 * 看旧版与现在的对照、恢复，编辑器与磁盘都换成旧版，恢复前的样子也留着。样本是 `scripts/canon-sample.ts` 的作品。
 */

import {execFile} from "node:child_process";
import {mkdir, readdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {promisify} from "node:util";

import {expect, test} from "@playwright/test";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {PACKAGE_ROOT, startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";

test.use({viewport: {width: 1440, height: 900}});

let tmp = "";
let server: ProductServer;
let manuscript = "";

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "version-history");
    const projectDir = join(tmp, "Book");
    const stateRoot = join(tmp, "state");
    const {stdout} = await promisify(execFile)("bun", [join("scripts", "canon-sample.ts"), "--plot", projectDir], {cwd: PACKAGE_ROOT});
    const {projectId} = JSON.parse(stdout) as {projectId: string};
    const binder = join(projectDir, "manuscripts.binder");
    manuscript = join(binder, (await readdir(binder)).find((name) => name.startsWith("00001"))!);
    await writeFile(manuscript, "雨停了。\n");
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id: projectId, name: "book", path: projectDir}]}));
    server = await startProductServer(stateRoot);
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

test("改过的章：右键打开版本历史，旧版与现在对照着看，恢复后编辑器与磁盘都是旧版，恢复前的样子还能换回来", async ({page}) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(`${error.name}: ${error.message}`));
    await page.goto(new URL("/?project=book", server.url).href);
    await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-mode-ready", "true");
    const chapter = page.locator("[data-chapters-view] [data-chapter='1']");
    await chapter.click();
    const editor = page.locator(".ProseMirror").first();
    await expect(editor).toContainText("雨停了。");
    await editor.click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type("她把伞留在了门口。");
    await page.keyboard.press("ControlOrMeta+s");
    await expect.poll(() => readFile(manuscript, "utf8")).toContain("她把伞留在了门口。");

    // 正文工具栏缺省不显示：标题右端的“⋯”里就有，不用先知道右键。
    const dialog = page.locator("[data-version-dialog]");
    await page.locator("[data-editor-group-head-active]").getByRole("button", {name: "更多操作"}).click();
    await page.getByRole("menuitem", {name: "版本历史"}).click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    await chapter.click({button: "right"});
    await page.getByRole("menuitem", {name: "版本历史"}).click();
    const rows = dialog.locator("[data-version-row]");
    // 改之前的样子与刚存下的一版。
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText("现在");
    await rows.last().click();
    await expect(dialog.locator("[data-version-heading]")).toContainText("最初的样子");
    await expect(dialog.locator("ins").filter({hasText: "她把伞留在了门口。"})).toHaveCount(1);
    await dialog.locator("[data-version-restore]").click();
    await expect(dialog.locator("[data-version-restored]")).toBeVisible();
    await expect.poll(() => readFile(manuscript, "utf8")).toBe("雨停了。\n");
    await expect(editor).not.toContainText("她把伞留在了门口。");

    // 恢复也记一版：恢复前的那一版还在，再点它就换回来。
    await expect(rows).toHaveCount(3);
    // 恢复成的内容与最初那版相同，“现在”只写在最新的一版，最初那版照样有字数。
    await expect(rows.filter({hasText: "现在"})).toHaveCount(1);
    await expect(rows.first()).toContainText("现在");
    await expect(rows.last()).toContainText("3 字");
    await rows.nth(1).click();
    await dialog.locator("[data-version-restore]").click();
    await expect.poll(() => readFile(manuscript, "utf8")).toContain("她把伞留在了门口。");
    await expect(editor).toContainText("她把伞留在了门口。");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    expect(errors).toEqual([]);
});
