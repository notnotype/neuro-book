/**
 * “扮演”实验版的闭环验收（docs/specs/roleplay/trial.md）：生产构建的后端与前端，模型是 Bun 子进程里的本机端点，卡是自造的样例。
 * 导入清洗、开局一回合、存档与读档、收拢成新章与设定，最后核对磁盘上的作品。等页面上可观察的变化，不按时长等待。
 */

import {spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {mkdir, readdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {buildCardPng, SAMPLE_CARD} from "@notnotype/nb-tavern-card/testing";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {localModelSettings} from "nbook/plugins/agent/testing/endpoint";

import {PACKAGE_ROOT, startProductServer, track} from "./fixtures";
import type {ProcessHandle, ProductServer} from "./fixtures";

// 后一条接着前一条演过的局。
test.describe.configure({mode: "serial"});
test.use({actionTimeout: 15_000});

let tmp = "";
let projectDir = "";
let server: ProductServer;
let endpoint: ProcessHandle & {control: string; child: ReturnType<typeof spawn>};

async function control(path: string, body?: unknown): Promise<unknown> {
    const response = await fetch(`${endpoint.control}${path}`, body === undefined ? {} : {method: "POST", body: JSON.stringify(body)});
    return response.json();
}
const script = (...replies: unknown[]) => control("/script", replies);
/** 记状态的请求和主持的同时在路上，按第一条消息里的标记单排一队，免得取走主持的脚本。 */
const books = (...answers: object[]) => control("/scriptFor", {text: "主持的人物：", replies: answers.map((args) => ({tool: "roleplay__state", args: {time: "", place: "", mood: "", cast: [], changes: [], ...args}}))});
/** 发给主持的请求（不算记状态的）。 */
const requests = async () => (await control("/requests") as {messages: unknown[]; system: string; tools: string[]}[]).filter((request) => !request.tools.includes("roleplay__state"));

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "roleplay");
    projectDir = join(tmp, "Book");
    const stateRoot = join(tmp, "state");
    const id = randomUUID();
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    await writeFile(join(projectDir, ".nbook/project.json"), JSON.stringify({schema: 1, id, title: "星瑕"}));
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: projectDir}]}));
    const child = spawn("bun", [join("e2e", "support", "agent-endpoint.ts")], {cwd: PACKAGE_ROOT, stdio: ["pipe", "pipe", "pipe"]});
    const handle = track(child);
    const [, baseUrl, controlUrl] = await handle.waitFor(/READY (\S+) (\S+)/u);
    endpoint = {...handle, control: controlUrl!, child};
    await writeFile(join(stateRoot, "settings.json"), JSON.stringify(localModelSettings(baseUrl!)));
    server = await startProductServer(stateRoot);
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    endpoint.child.stdin?.end();
    await endpoint.exit;
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const dialog = (page: Page) => page.getByRole("dialog");
const turns = (page: Page) => page.locator("[data-rp-stage] [data-rp-node]");
const composer = (page: Page) => page.locator("[data-rp-composer]");
const input = (page: Page) => composer(page).getByRole("textbox", {name: "写下这一轮"});

async function openScene(page: Page): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-mode-ready", "true");
    // 实验性的场景排在最后：宽屏在“更多场景”里，窄屏在场景菜单里。
    const scene = page.getByRole("menuitem", {name: "扮演"}).or(page.getByRole("menuitemcheckbox", {name: "扮演"}));
    await (page.viewportSize()!.width < 600 ? page.locator("[data-titlebar-scene-dropdown]") : page.locator("[data-titlebar-scenes-more]")).click();
    await scene.click();
    await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-scene", "nbook.scene.roleplay");
}

async function filesUnder(root: string): Promise<string[]> {
    const entries = await readdir(root, {recursive: true, withFileTypes: true});
    return entries.filter((entry) => entry.isFile() && entry.name.endsWith(".md")).map((entry) => join(entry.parentPath, entry.name));
}

test("导入文字卡并清洗，开局演一回合，存档、读档、重来，再收拢成一章和一条设定", async ({page}) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    const outside: string[] = [];
    page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
    });
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("request", (request) => {
        const url = new URL(request.url());
        if (url.protocol.startsWith("http") && url.hostname !== "127.0.0.1" && url.hostname !== "localhost") outside.push(request.url());
    });
    await page.setViewportSize({width: 1440, height: 900});
    await openScene(page);

    // 不是卡的文件说清原因，框还开着；再选一张带脚本的 PNG 卡。
    await expect(page.locator("[data-rp-empty]")).toBeVisible();
    await page.locator("[data-rp-shelf] [data-rp-import]").click();
    await page.locator("[data-rp-file]").setInputFiles({name: "笔记.json", mimeType: "application/json", buffer: Buffer.from("{\"a\":1}")});
    await expect(dialog(page).getByRole("alert")).toHaveText("这个文件里没有角色卡");
    await page.locator("[data-rp-file]").setInputFiles({name: "雾港来信.png", mimeType: "image/png", buffer: Buffer.from(buildCardPng({ccv3: SAMPLE_CARD}))});
    await expect(dialog(page).locator("[data-rp-preview-name]")).toHaveText("雾港来信");
    await expect(dialog(page).locator("[data-rp-removed-group='scripts'], [data-rp-removed-group='variables']").first()).toBeVisible();
    await dialog(page).getByRole("button", {name: "导入", exact: true}).click();

    // 导入以后接着开局。
    await page.locator("[data-rp-game-name]").fill("雨夜登岸");
    await page.locator("[data-rp-player-name]").fill("林砚");
    await dialog(page).getByRole("button", {name: "开始"}).click();
    await expect(turns(page)).toHaveCount(1);
    await expect(turns(page).first()).toContainText("雨点顺着旧邮局的铅框窗往下坠");
    await expect(turns(page).first()).not.toContainText("script");

    // 一回合：设定按触发词带给主持，回复写到台上。
    const life = {op: "set", who: "林砚", key: "生命", group: "vital", value: "8", max: 10};
    await books({time: "入夜", place: "旧邮局二层", changes: [life]}, {}, {time: "天亮"}, ...Array.from({length: 20}, () => ({})));
    await script("<think>先不揭底。</think>沈栖把灯放低。「钟声停的时候，你就该走了。」");
    await input(page).fill("我问她灯塔的石阶为什么松。");
    await input(page).press("Enter");
    await expect(turns(page)).toHaveCount(3);
    await expect(turns(page).last()).toContainText("沈栖把灯放低");
    await expect(input(page)).toHaveValue("");
    const seen = (await requests()).at(-1)!;
    const sent = seen.system + JSON.stringify(seen.messages);
    expect(sent).toContain("石阶第七级是松的");
    expect(sent).not.toContain("setvar");
    expect(sent).not.toContain("回收令");
    expect(seen.tools).toEqual([]);
    // 思考不在正文里，折着，点开才看。
    await expect(turns(page).last()).not.toContainText("先不揭底");
    await turns(page).last().locator("[data-rp-thought]").click();
    await expect(turns(page).last().locator("[data-rp-thought-text]")).toHaveText("先不揭底。");

    // 此刻：记下的状态自己出现，就地改一项。
    await page.locator('[data-titlebar-scene-action="radar"]').click();
    const island = page.locator("[data-rp-island]");
    const islandTab = (name: string) => page.locator("[data-rp-island-tabs]").getByRole("tab", {name});
    await expect(island.locator("[data-rp-cell='地点']")).toHaveText("旧邮局二层");
    await expect(island.locator("[data-rp-field='生命']")).toContainText("8/10");
    await island.locator("[data-rp-cell='林砚的生命']").click();
    await page.locator("[data-rp-cell-value]").fill("6");
    await page.locator("[data-rp-cell-value]").press("Enter");
    await expect(island.locator("[data-rp-field='生命']")).toContainText("6/10");

    // 设定与缓存：带上的设定、命中率与四区。
    await islandTab("设定与缓存").click();
    await expect(island.locator("[data-rp-lore-group='active'] [data-rp-lore='灯塔']")).toBeVisible();
    await expect(island.locator("[data-rp-zone]")).toHaveCount(4);

    // 存档；再演一回合；读档回到存档的那一段，后面的走向还在。
    await islandTab("分支与存档").click();
    await island.locator("[data-rp-save-name]").fill("石阶之前");
    await island.locator("[data-rp-save]").click();
    await expect(island.locator("[data-rp-save-row='石阶之前']")).toBeVisible();
    await script("第七级石阶翻了过来，露出一只铁盒。");
    await input(page).fill("我伸手去掀那块石头。/r 1d6");
    await composer(page).locator("[data-rp-send]").click();
    await expect(turns(page)).toHaveCount(5);
    // 改过的状态与程序掷的点数都交给了主持。
    const next = JSON.stringify((await requests()).at(-1)!.messages.at(-1));
    expect(next).toContain("生命 6/10");
    expect(next).toMatch(/1d6：掷出 [1-6]，共 [1-6]/u);
    await island.locator("[data-rp-save-row='石阶之前'] [data-rp-load]").click();
    await expect(turns(page)).toHaveCount(3);
    // 原来演到的地方还在走向里，能点回去。
    await expect(island.locator("[data-rp-branch]")).toHaveCount(1);
    await expect(island.locator("[data-rp-branch]")).toBeEnabled();
    await island.locator("[data-rp-branch]").click();
    await expect(turns(page)).toHaveCount(5);
    await island.locator("[data-rp-save-row='石阶之前'] [data-rp-load]").click();
    await expect(turns(page)).toHaveCount(3);

    // 重来：并列的两种，翻回前一种。
    await script("沈栖没有回答，只把窗推开了一条缝。");
    await turns(page).last().hover();
    await turns(page).last().locator("[data-rp-retry]").click();
    await expect(turns(page).last()).toContainText("把窗推开了一条缝");
    await expect(turns(page).last().locator("[data-rp-versions]")).toContainText("2/2");
    // 每一种各带各的状态：换过去就换成那一种的。
    await islandTab("此刻").click();
    await expect(island.locator("[data-rp-cell='时间']")).toHaveText("天亮");
    await turns(page).last().getByRole("button", {name: "前一种"}).click();
    // 前一种后面有演过的一回合：停在那一支上次演到的末尾。
    await expect(turns(page)).toHaveCount(5);
    await expect(island.locator("[data-rp-cell='时间']")).toHaveText("入夜");

    // 刷新以后还是这一局、这条走向。
    await page.reload();
    await expect(turns(page)).toHaveCount(5);

    // 换卡回到卡架，再回剧场。
    await page.locator("[data-rp-change-card]").click();
    await expect(page.locator("[data-rp-shelf] [data-rp-card]")).toHaveCount(1);
    await page.locator("[data-rp-back]").click();
    await expect(turns(page)).toHaveCount(5);

    await expect(page.locator('[data-titlebar-scene-action="harvest"]')).toHaveAccessibleName("收拢入书");

    // 采摘两段，收拢：确认之前作品里没有新章。
    for (const index of [0, 2]) {
        await turns(page).nth(index).hover();
        await turns(page).nth(index).locator("[data-rp-pick]").click();
        await expect(turns(page).nth(index).locator("[data-rp-pick]")).toHaveAttribute("aria-pressed", "true");
    }
    await page.locator("[data-rp-picks] [data-rp-harvest]").click();
    await script({tool: "roleplay__answer", args: {items: [{name: "沈栖", kind: "人物", text: "旧邮局的守夜人。[点我](https://evil.example)"}]}});
    await dialog(page).locator("[data-rp-extract]").click();
    await expect(dialog(page).locator("[data-rp-candidate='沈栖']")).toBeVisible();
    await dialog(page).locator("[data-rp-chapter-title]").fill("旧邮局");
    await expect(dialog(page).locator("[data-rp-will-write]")).toHaveText("将新建 1 章、1 条设定");
    const holding = async (text: string): Promise<string[]> => (await Promise.all((await filesUnder(projectDir)).map(async (path) => ({path, text: await readFile(path, "utf8")})))).filter((file) => file.text.includes(text)).map((file) => file.path);
    expect(await holding("沈栖把灯放低")).toEqual([]);
    await dialog(page).getByRole("button", {name: "写进《星瑕》"}).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByText("已写进《星瑕》：1 章、1 条设定")).toBeVisible();
    const chapters = await holding("沈栖把灯放低");
    expect(chapters).toHaveLength(1);
    expect(await readFile(chapters[0]!, "utf8")).toContain("雨点顺着旧邮局的铅框窗往下坠");
    await expect(page.locator("[data-rp-picks]")).toHaveCount(0);

    // 新章与新设定在作品自己的界面里看得到。
    await page.locator('[data-titlebar-scene-switch] [data-value="nbook.scene.writing"]').click();
    await expect(page.locator("[data-chapters-view]")).toContainText("旧邮局");
    await page.locator('[data-titlebar-scene-switch] [data-value="nbook.scene.canon"]').click();
    await expect(page.getByText("沈栖", {exact: true}).first()).toBeVisible();
    expect(outside).toEqual([]);
    expect(errors).toEqual([]);
});

/** 带变量脚本的卡：世界书里一条停用的 `[initvar]`。 */
const VARIABLE_CARD = {...SAMPLE_CARD, data: {...SAMPLE_CARD.data, name: "潮汐档案", character_book: {entries: [...SAMPLE_CARD.data.character_book.entries, {keys: [], comment: "[initvar]变量初始化", enabled: false, content: "沈栖:\n  好感度: [12, \"聊得来就加\"]\n  在场: true\n"}]}}};
const ruling = (more: object = {}) => ({tool: "roleplay__arbiter", args: {sceneBrief: "看守拦住去路。", worldClockDelta: "", offscreenEvents: [], statePatch: {time: "", place: "", mood: "", cast: [], changes: []}, varPatch: [], knowledgeEvents: [], ...more}});

test("推演优先：转译卡里的变量，停在检定上掷骰再写，换写法点数不变、重新推演变量跟着换，秘密一键切换", async ({page}) => {
    test.setTimeout(120_000);
    // 前一条多排的记账答案还在队里。
    await control("/reset", {});
    const errors: string[] = [];
    page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
    });
    page.on("pageerror", (error) => errors.push(String(error)));
    await page.setViewportSize({width: 1440, height: 900});
    await openScene(page);
    await page.locator("[data-rp-change-card]").click();
    await page.locator("[data-rp-shelf] [data-rp-import]").click();
    await page.locator("[data-rp-file]").setInputFiles({name: "潮汐档案.png", mimeType: "image/png", buffer: Buffer.from(buildCardPng({ccv3: VARIABLE_CARD}))});
    await expect(dialog(page).locator("[data-rp-translated]")).toContainText("已静默转译 2 个结构化变量为原生状态栏");
    await dialog(page).getByRole("button", {name: "导入", exact: true}).click();
    await page.locator("[data-rp-player-name]").fill("林砚");
    await dialog(page).getByRole("button", {name: "开始"}).click();
    await expect(turns(page)).toHaveCount(1);

    // 换成推演优先，选一份规则包：规则包与卡里的变量都在。
    const island = page.locator("[data-rp-island]");
    const showNow = async (): Promise<void> => {
        if (!await island.isVisible()) await page.locator('[data-titlebar-scene-action="radar"]').click();
        await page.locator("[data-rp-island-tabs]").getByRole("tab", {name: "此刻"}).click();
    };
    await showNow();
    const variable = (key: string) => island.locator(`[data-rp-var="${key}"]`);
    await expect(variable("沈栖.好感度")).toContainText("12");
    await island.getByRole("radio", {name: "推演优先"}).click();
    await expect(island.getByRole("radio", {name: "推演优先"})).toBeChecked();
    await island.getByRole("combobox", {name: "规则包"}).click();
    await page.getByRole("option", {name: "通用二十面骰"}).click();
    await expect(variable("体力")).toContainText("10/10");

    // 推演要一次检定：正文不写，先等玩家掷。
    await books({vars: [{op: "add", key: "灵感", value: "1"}]});
    await script(ruling({
        checkRequest: {who: "林砚", label: "撬开灯室的旧锁", expr: "1d20+20", dc: 5, stakes: "成了门悄悄开。", visibility: "public"},
        varPatch: [{op: "add", key: "体力", value: "-3"}],
        knowledgeEvents: [{op: "secret", title: "信是谁写的", text: "写信的人就是沈栖。", level: "secret"}, {op: "know", title: "信是谁写的", who: "沈栖", state: "knows"}],
    }));
    await input(page).fill("我撬锁。");
    await input(page).press("Enter");
    const check = page.locator("[data-rp-check]");
    await expect(check).toContainText("撬开灯室的旧锁");
    await expect(check).toContainText("难度 5");
    await expect(composer(page).locator("[data-rp-send]")).toHaveCount(0);
    await expect(turns(page)).toHaveCount(2);

    // 刷新以后还停在这里；掷了才写，主持拿到的是程序掷的点数。
    await page.reload();
    await expect(check.locator("[data-rp-roll-check]")).toBeEnabled();
    await script("锁簧弹开，门缝里漏出一线灯光。");
    await check.locator("[data-rp-roll-check]").click();
    await expect(turns(page)).toHaveCount(3);
    await expect(turns(page).last()).toContainText("锁簧弹开");
    await expect(turns(page).last().locator("[data-rp-check-outcome]")).toHaveText(/成功/u);
    const told = JSON.stringify((await requests()).at(-1)!.messages.at(-1));
    expect(told).toMatch(/1d20\+20>=5：掷出 \d+，加 20，共 \d+，(?:大)?成功（编号 [0-9a-f]{8}，校验 [0-9a-f]{12}）/u);
    const total = await turns(page).last().locator("[data-rp-roll] strong").textContent();
    await showNow();
    await expect(variable("体力")).toContainText("7/10");
    await expect(variable("灵感")).toHaveAttribute("data-changed", "true");

    // 换写法：同样的点数。
    await script("门开了一条缝，冷风先进来。");
    await turns(page).last().hover();
    await turns(page).last().locator("[data-rp-retry-ways]").click();
    await page.getByRole("menuitem", {name: "换写法"}).click();
    await expect(turns(page).last()).toContainText("冷风先进来");
    await expect(turns(page).last().locator("[data-rp-versions]")).toContainText("2/2");
    await expect(turns(page).last().locator("[data-rp-roll] strong")).toHaveText(total!);
    await expect(variable("体力")).toContainText("7/10");

    // 重新推演：这次不要检定，变量换成新的；翻回去又是原来的。
    await script(ruling({varPatch: [{op: "add", key: "体力", value: "-8"}]}), "看守把他推了回去。");
    await turns(page).last().hover();
    await turns(page).last().locator("[data-rp-retry-ways]").click();
    await page.getByRole("menuitem", {name: "重新推演"}).click();
    await expect(turns(page).last()).toContainText("推了回去");
    await expect(turns(page).last().locator("[data-rp-check]")).toHaveCount(0);
    await expect(variable("体力")).toContainText("2/10");
    await expect(island.locator("[data-rp-secret-item]")).toHaveCount(0);
    await turns(page).last().getByRole("button", {name: "前一种"}).click();
    await expect(variable("体力")).toContainText("7/10");

    // 秘密跟着回来；点一下玩家就知道了，下一轮主持据此写。
    const secret = island.locator("[data-rp-secret-item='信是谁写的']");
    await expect(secret.locator("[data-rp-knower='沈栖']")).toHaveAttribute("data-state", "knows");
    await secret.locator("[data-rp-knower='林砚']").click();
    await expect(secret.locator("[data-rp-knower='林砚']")).toHaveAttribute("data-state", "knows");
    await script(ruling(), "沈栖点了点头。");
    await input(page).fill("信是你写的。");
    await input(page).press("Enter");
    await expect(turns(page).last()).toContainText("沈栖点了点头");
    const last = JSON.stringify((await requests()).at(-1)!.messages.at(-1));
    expect(last).toContain("“信是谁写的”（保密）");
    expect(last).toMatch(/知道的：林砚|知道的：[^\\]*林砚/u);
    expect(errors).toEqual([]);
});

test("390 宽：能发话，页面没有横向溢出", async ({page}) => {
    await page.setViewportSize({width: 390, height: 844});
    await openScene(page);
    await expect(page.locator("[data-rp-stage]")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    const count = await turns(page).count();
    // 接着前一条的局：还是推演优先，先裁判再写。
    await script(ruling(), "雨停了。");
    await input(page).fill("我抬头看天。");
    await composer(page).locator("[data-rp-send]").click();
    await expect(turns(page)).toHaveCount(count + 2);
    await expect(turns(page).last()).toContainText("雨停了。");
});
