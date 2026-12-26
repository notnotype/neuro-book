/**
 * 星河开书在真实 Chrome 中的验收（docs/specs/writing/book-opening.md 验收 1 到 4、7、8）：生产构建的后端与前端、真实的作品目录与世界引擎；
 * 有模型的一组接本机的假模型端点。两组各起自己的状态根，组内用例按次序共用同一座书架。
 */

import {spawn} from "node:child_process";
import {mkdir, readFile, readdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {localModelSettings} from "nbook/plugins/agent/testing/endpoint";

import {endpointControl} from "./agent-chat";
import {PACKAGE_ROOT, startProductServer, track} from "./fixtures";
import type {ProcessHandle, ProductServer} from "./fixtures";

interface Shelf {
    readonly root: string;
    readonly home: string;
    readonly server: ProductServer;
}

async function openWorld(name: string, settings: object | null): Promise<Shelf> {
    const root = await createTestTmpRoot("neuro-book-e2e", `book-opening-${name}`);
    const home = join(root, "home");
    const stateRoot = join(root, "state");
    await mkdir(join(home, "Documents"), {recursive: true});
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: []}));
    if (settings !== null) await writeFile(join(stateRoot, "settings.json"), JSON.stringify(settings));
    return {root, home, server: await startProductServer(stateRoot, {env: {HOME: home, XDG_CONFIG_HOME: join(home, ".config")}})};
}
async function closeWorld(shelf: Shelf): Promise<void> {
    expect(await shelf.server.stop()).toBe(0);
    await rm(shelf.root, {recursive: true, force: true});
}

const opening = (page: Page) => page.locator("[data-book-opening]");
const field = (page: Page, name: string) => page.locator(`[data-field="${name}"] textarea`);

/** 控制台里的报错：用例结束时应当一条没有。 */
function watchErrors(page: Page): string[] {
    const errors: string[] = [];
    page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
    });
    page.on("pageerror", (error) => errors.push(String(error)));
    return errors;
}

async function openShelf(page: Page, shelf: Shelf): Promise<void> {
    await page.goto(new URL("/", shelf.server.url).href);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await expect(page.locator("[data-shelf-opening]")).toBeVisible();
}
async function startOpening(page: Page, shelf: Shelf): Promise<void> {
    await openShelf(page, shelf);
    await page.locator("[data-shelf-opening]").click();
    await expect(opening(page)).toBeVisible();
}

const library = (shelf: Shelf) => join(shelf.home, "Documents", "NeuroBook");
/** 世界日志的全部文字：条目与关系写没写进去，以盘上的为准。 */
async function worldLog(shelf: Shelf, book: string): Promise<string> {
    const dir = join(library(shelf), book, ".nbook", "world", "log");
    const files = (await readdir(dir, {recursive: true, withFileTypes: true})).filter((entry) => entry.isFile());
    return (await Promise.all(files.map((entry) => readFile(join(entry.parentPath, entry.name), "utf8")))).join("\n");
}
async function landed(page: Page): Promise<void> {
    await page.waitForURL(/[?&]project=/u);
    await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-scene", "nbook.scene.writing");
}
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** 一路往左拖过三片星域，停在没去过的地方；每停一次长一批，先长的已经在画面外。 */
async function dragFar(page: Page): Promise<void> {
    for (let round = 0; round < 3; round += 1) {
        await page.mouse.move(1200, 640);
        await page.mouse.down();
        await page.mouse.move(300, 640, {steps: 8});
        await page.mouse.up();
    }
}

test.use({viewport: {width: 1440, height: 900}});

test.describe("没有模型", () => {
    test.describe.configure({mode: "serial"});
    let shelf: Shelf;
    test.beforeAll(async () => {
        shelf = await openWorld("plain", null);
    });
    test.afterAll(async () => closeWorld(shelf));

    test("从星海点一颗星，走过四幕、改掉一条规矩与一位人物，成书后停在写作景，世界里读得到它们（验收 1）", async ({page}) => {
        const errors = watchErrors(page);
        await startOpening(page, shelf);
        await expect(page.locator("[data-lyra-missing]")).toBeVisible();
        // 拖动之后松在星上不算点击：还停在寻星。
        const star = page.locator("[data-star='xianxia'] .point");
        const before = (await star.boundingBox())!;
        await page.mouse.move(before.x + 20, before.y + 20);
        await page.mouse.down();
        await page.mouse.move(before.x + 90, before.y + 60, {steps: 6});
        await page.mouse.up();
        await expect.poll(async () => (await star.boundingBox())!.x).toBeGreaterThan(before.x + 40);
        await expect(opening(page)).toHaveAttribute("data-act", "0");

        await page.locator("[data-gene='rebirth']").click();
        await expect(page.locator("[data-gene='rebirth']")).toHaveAttribute("aria-pressed", "true");
        await page.locator("[data-star='xianxia']").click();
        await expect(opening(page)).toHaveAttribute("data-act", "1");
        for (const name of ["title", "premise", "hero", "foe", "stakes"]) await expect(field(page, name)).not.toHaveValue("");
        await field(page, "title").fill("青冥渡灯人");
        await page.locator("[data-opening-next]").click();

        const rule = page.locator("[data-rule]").first();
        await rule.locator("textarea").first().fill("借灯必还");
        const place = await page.locator("[data-place] textarea").first().inputValue();
        const count = await page.locator("[data-rule]").count();
        await page.locator("[data-rule]").last().locator("[data-item-remove]").click();
        await expect(page.locator("[data-rule]")).toHaveCount(count - 1);
        await page.locator("[data-opening-next]").click();

        const seat = page.locator("[data-person]").first();
        await seat.locator("textarea").first().fill("陆行灯");
        const bond = await page.locator("[data-bond]").first().inputValue();
        expect(bond).not.toBe("");
        await page.locator("[data-opening-land]").click();
        await landed(page);

        const log = await worldLog(shelf, "青冥渡灯人");
        for (const words of ["借灯必还", "陆行灯", place, bond]) expect(log).toContain(words);
        const identity = JSON.parse(await readFile(join(library(shelf), "青冥渡灯人", ".nbook", "project.json"), "utf8")) as {title?: string; description?: string};
        expect(identity.title).toBe("青冥渡灯人");
        expect(identity.description).not.toBe("");
        // 设定景的条目树里真的看得到他，不只在日志里。
        await page.locator("[data-titlebar-scene-switch] [data-value='nbook.scene.canon']").click();
        await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-scene", "nbook.scene.canon");
        await expect(page.getByText("陆行灯").first()).toBeVisible();
        expect(errors).toEqual([]);
    });

    test("跳过星河直接手填：缺书名时指到书名，写好后成书（验收 3）", async ({page}) => {
        const errors = watchErrors(page);
        await startOpening(page, shelf);
        await page.locator("[data-start-manual]").click();
        const slot = (name: string) => page.locator(`[data-manual-slot="${name}"] textarea`);
        await slot("hero").fill("沈照 · 修钟人");
        await slot("foe").fill("守钟会");
        await slot("rule").fill("钟响一声，少一个名字");
        await slot("stakes").fill("他自己的名字");
        await page.locator("[data-opening-land]").click();
        await expect(page.locator("[data-opening-refusal]")).toBeVisible();
        await expect(page.locator("[data-manual-title]")).toBeFocused();
        await page.locator("[data-manual-title]").fill("雨钟");
        await page.locator("[data-opening-land]").click();
        await landed(page);
        const log = await worldLog(shelf, "雨钟");
        for (const words of ["沈照", "修钟人", "守钟会", "钟响一声，少一个名字", "他自己的名字"]) expect(log).toContain(words);
        expect(errors).toEqual([]);
    });

    test("写到一半回书架，再打开接着写；重新开始后是空的，作品目录里什么都没多（验收 4）", async ({page}) => {
        const books = await readdir(library(shelf));
        await startOpening(page, shelf);
        await page.locator("[data-start-atlas]").click();
        await page.locator("[data-atlas-star='wuxia']").click();
        await expect(opening(page)).toHaveAttribute("data-act", "1");
        await field(page, "title").fill("断桥听雪");
        await page.locator("[data-opening-back]").click();
        await expect(opening(page)).toHaveCount(0);
        await expect(page.locator("[data-shelf-opening]")).toBeFocused();
        await page.reload();
        await page.locator("[data-shelf-opening]").click();
        await expect(opening(page)).toHaveAttribute("data-act", "1");
        await expect(field(page, "title")).toHaveValue("断桥听雪");
        // 刚敲完、还没到定时保存就刷新：最后几个字也在。
        await field(page, "title").fill("断桥听雪声");
        await page.reload();
        await page.locator("[data-shelf-opening]").click();
        await expect(field(page, "title")).toHaveValue("断桥听雪声");
        await page.locator("[data-opening-start-over]").click();
        await page.getByRole("alertdialog").getByRole("button", {name: "清空草稿"}).click();
        await expect(opening(page)).toHaveAttribute("data-act", "0");
        expect(await readdir(library(shelf))).toEqual(books);
    });

    test("没有模型时拖到没去过的星域：内置的灵感星长出来，点它照样进题名（验收 8）", async ({page}) => {
        const errors = watchErrors(page);
        await startOpening(page, shelf);
        await dragFar(page);
        const found = page.locator("[data-star-kind='found']").last();
        await expect(found).toBeVisible();
        await found.click();
        await expect(opening(page)).toHaveAttribute("data-act", "1");
        await expect(field(page, "premise")).not.toHaveValue("");
        await page.locator("[data-opening-start-over]").click();
        await page.getByRole("alertdialog").getByRole("button", {name: "清空草稿"}).click();
        await expect(opening(page)).toHaveAttribute("data-act", "0");
        expect(errors).toEqual([]);
    });

    test("390 宽与暗色：四幕与手填都没有横向滚动，没有控制台报错（验收 7）", async ({page}) => {
        const errors = watchErrors(page);
        await page.setViewportSize({width: 390, height: 844});
        await startOpening(page, shelf);
        await page.evaluate(() => {
            document.documentElement.dataset.nbAppearance = "dark";
        });
        expect(await overflow(page)).toBe(0);
        await page.locator("[data-star='mystery-detective']").click();
        for (const act of ["1", "2", "3"]) {
            await expect(opening(page)).toHaveAttribute("data-act", act);
            expect(await overflow(page)).toBe(0);
            if (act !== "3") await page.locator("[data-opening-next]").click();
        }
        await page.locator("[data-testid='opening-manual']").click();
        await expect(page.locator("[data-manual]")).toBeVisible();
        expect(await overflow(page)).toBe(0);
        await expect(page.locator("[data-opening-land]")).toBeVisible();
        expect(errors).toEqual([]);
    });
});

test.describe("接着假模型", () => {
    let shelf: Shelf;
    let endpoint: ProcessHandle;
    let control: ReturnType<typeof endpointControl>;
    const answer = (args: object) => ({tool: "book-opening__answer", args});

    test.beforeAll(async () => {
        endpoint = track(spawn("bun", [join("e2e", "support", "agent-endpoint.ts")], {cwd: PACKAGE_ROOT, stdio: ["pipe", "pipe", "pipe"]}));
        const [, baseUrl, controlUrl] = await endpoint.waitFor(/READY (\S+) (\S+)/u);
        control = endpointControl(controlUrl!);
        shelf = await openWorld("model", localModelSettings(baseUrl!));
    });
    test.afterAll(async () => {
        await closeWorld(shelf);
        endpoint.child.stdin.end();
        await endpoint.exit;
    });

    test("星璃起草三幕；手定的书名不被盖掉，另一种写法摆在旁边；成书后世界里是她写的与我改的（验收 2、8）", async ({page}) => {
        const errors = watchErrors(page);
        await startOpening(page, shelf);
        await expect(page.locator("[data-lyra-missing]")).toHaveCount(0);
        // 拖到没去过的星域：星璃现写的灵感星长在那里；再回到中心挑星。
        await control.script(answer({stars: [{title: "倒流的渡口", seed: "船票上印着昨天的日期。", genre: "mystery-detective"}]}));
        await dragFar(page);
        await expect(page.locator("[data-star-kind='found']").first()).toHaveText("倒流的渡口");
        await page.locator("[data-sky-center]").click();
        await control.script(answer({echo: "雨先落，钟后响。", question: "谁第一个听见？", pact: {title: "雨钟", premise: "只在雨夜响的钟。", hero: "沈照 · 修钟人", foe: "守钟会", stakes: "连自己也忘掉"}}));
        await page.locator("[data-star='mystery-detective']").click();
        await expect(field(page, "hero")).toHaveValue("沈照 · 修钟人");
        await expect(page.locator("[data-lyra-question]")).toHaveText("谁第一个听见？");
        await field(page, "title").fill("听雨的人");

        await control.script(answer({echo: "那就叫它回声。", question: null, pact: {title: "钟的回声", premise: "每响一声，城里少一个名字。"}}));
        await page.locator("[data-lyra-input]").fill("把钟写得再残忍一点");
        await page.keyboard.press("Enter");
        await expect(field(page, "premise")).toHaveValue("每响一声，城里少一个名字。");
        await expect(field(page, "title")).toHaveValue("听雨的人");
        await expect(page.locator("[data-field='title'] [data-field-offer]")).toContainText("钟的回声");

        await control.script(answer({echo: "城记不住人。", question: null, rules: [{name: "钟响除名", text: "最少被念起的名字先消失。", cost: "人还在，只是没人认得。"}], places: [{name: "铜钟楼", text: "楼梯数目每晚不同。"}]}));
        await page.locator("[data-opening-next]").click();
        await expect(page.locator("[data-rule]")).toHaveCount(1);
        await expect(page.locator("[data-rule] textarea").first()).toHaveValue("钟响除名");

        await control.script(answer({echo: "他们站到一起了。", question: null, people: [{name: "沈照", role: "修钟人", want: "找回妹妹的名字", secret: "钟是祖父铸的"}, {name: "阿宁", role: "没有名字的女孩", want: "被人叫一声", secret: "她记得所有人"}], bonds: [{from: "沈照", to: "阿宁", label: "他还没认出她"}]}));
        await page.locator("[data-opening-next]").click();
        await expect(page.locator("[data-person]")).toHaveCount(2);
        await expect(page.locator("[data-bond]")).toHaveValue("他还没认出她");
        await page.locator("[data-opening-land]").click();
        await landed(page);
        const log = await worldLog(shelf, "听雨的人");
        for (const words of ["钟响除名", "铜钟楼", "沈照", "阿宁", "他还没认出她", "她记得所有人"]) expect(log).toContain(words);
        expect(errors).toEqual([]);
    });

    test("服务商拒绝密钥：写明原因；作者说的话不进草稿、还在输入框里，换好之后再试一次得到回答（验收 5）", async ({page}) => {
        await startOpening(page, shelf);
        await page.locator("[data-start-blank]").click();
        await expect(opening(page)).toHaveAttribute("data-act", "1");
        await control.script({status: 401});
        await page.locator("[data-lyra-input]").fill("主角能不能是个老人？");
        await page.keyboard.press("Enter");
        await expect(page.locator("[data-lyra-failed]")).toHaveAttribute("data-lyra-failed", "auth");
        for (const name of ["title", "premise", "hero", "foe", "stakes"]) await expect(field(page, name)).toHaveValue("");
        await expect(page.locator("[data-lyra-input]")).toHaveValue("主角能不能是个老人？");
        // 去改密钥停在这一家的密钥上；关掉设置回来，话还在。
        await page.locator("[data-lyra-fix]").click();
        await expect(page.locator("[data-settings-window]")).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(page.locator("[data-settings-window]")).toHaveCount(0);
        await expect(opening(page)).toBeVisible();
        await control.script(answer({echo: "那就让他老一点。", question: null, pact: {hero: "沈翁 · 守灯的老人"}}));
        await page.locator("[data-lyra-retry]").click();
        await expect(field(page, "hero")).toHaveValue("沈翁 · 守灯的老人");
        await expect(page.locator("[data-lyra-input]")).toHaveValue("");
        await page.locator("[data-opening-start-over]").click();
        await page.getByRole("alertdialog").getByRole("button", {name: "清空草稿"}).click();
    });
});
