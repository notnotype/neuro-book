/**
 * 发给写手的内容（写前简报）与章节体检在真实 Chrome 与生产构建上的验收（docs/specs/plot/author-ui.md 输出 25、26）：没有模型时体检写明原因并能去设置；
 * 有模型时（本机假端点）从“本章剧情”生成简报、跑体检、看到发现与原句，写作景里是同一份结果，改了正文结果过期。
 */

import {execFile} from "node:child_process";
import {cp, mkdir, rm, writeFile} from "node:fs/promises";
import {createServer} from "node:http";
import type {Server} from "node:http";
import type {AddressInfo} from "node:net";
import {join} from "node:path";
import {promisify} from "node:util";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {localModelSettings} from "nbook/plugins/agent/testing/endpoint";

import {enterIdeMode, PACKAGE_ROOT, startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";

test.describe.configure({mode: "serial", timeout: 180_000});
test.use({viewport: {width: 1440, height: 900}, permissions: ["clipboard-read", "clipboard-write"]});

const QUOTE = "蛋糕店的价目表，她根本没看。";

let tmp = "";
let endpoint: Server;
let bare: ProductServer;
let wired: ProductServer;
/** 之后的请求等它 resolve 才回；缺省不等。 */
let gate: Promise<void> = Promise.resolve();

/** OpenAI 形状的端点：体检的整章问题答一条“有人按没记的事行动”，其余一律答没有。 */
async function startEndpoint(): Promise<Server> {
    const server = createServer((request, response) => void (async () => {
        if (request.method === "GET") {
            response.setHeader("content-type", "application/json");
            response.end(JSON.stringify({object: "list", data: [{id: "m", object: "model"}]}));
            return;
        }
        const parts: Buffer[] = [];
        for await (const part of request) parts.push(part as Buffer);
        const body = JSON.parse(Buffer.concat(parts).toString("utf8")) as {model: string; messages: Array<{role: string; content: unknown}>; tools?: Array<{function: {name: string}}>};
        await gate;
        const asked = JSON.stringify(body.messages.findLast((message) => message.role === "user")?.content);
        const answer = asked.includes("规则项") ? {items: [], newFacts: [{kind: "knowing", text: "星瑕早就留意过蛋糕店的价钱", quotes: [QUOTE]}]} : {answer: "no", quotes: []};
        const chunk = (payload: object): string => `data: ${JSON.stringify({id: "c", object: "chat.completion.chunk", created: 0, model: body.model, ...payload})}\n\n`;
        response.setHeader("content-type", "text/event-stream");
        response.end(
            chunk({choices: [{index: 0, delta: {role: "assistant", tool_calls: [{index: 0, id: "call-1", type: "function", function: {name: body.tools?.[0]?.function.name ?? "", arguments: JSON.stringify(answer)}}]}, finish_reason: null}]})
            + chunk({choices: [{index: 0, delta: {}, finish_reason: "tool_calls"}], usage: {prompt_tokens: 1200, completion_tokens: 60, total_tokens: 1260}})
            + "data: [DONE]\n\n",
        );
    })());
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return server;
}

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "plot-chapter-loop");
    const sample = join(tmp, "sample");
    const {stdout} = await promisify(execFile)("bun", [join("scripts", "canon-sample.ts"), "--plot", sample], {cwd: PACKAGE_ROOT});
    const {projectId} = JSON.parse(stdout) as {projectId: string};
    endpoint = await startEndpoint();
    const start = async (name: string, settings: object | null): Promise<ProductServer> => {
        const project = join(tmp, name, "Book");
        const stateRoot = join(tmp, name, "state");
        await cp(sample, project, {recursive: true});
        await mkdir(join(stateRoot, "user"), {recursive: true});
        await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id: projectId, name: "book", path: project}]}));
        if (settings !== null) await writeFile(join(stateRoot, "settings.json"), JSON.stringify(settings));
        return startProductServer(stateRoot);
    };
    bare = await start("bare", null);
    const settings = localModelSettings(`http://127.0.0.1:${String((endpoint.address() as AddressInfo).port)}/v1`);
    // 体检另用快速的角色试读，两个都要有模型。
    const roles = settings["nbook.models/roles"] as {items: Array<{id: string; model: string | null}>};
    roles.items = roles.items.map((role) => (role.id === "fast" ? {...role, model: "local/m"} : role));
    wired = await start("wired", settings);
});

test.afterAll(async () => {
    expect(await bare.stop()).toBe(0);
    expect(await wired.stop()).toBe(0);
    endpoint.closeAllConnections();
    endpoint.close();
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

let errors: string[] = [];
test.beforeEach(({page}) => {
    errors = [];
    page.on("pageerror", (error) => errors.push(`${error.name}: ${error.message}`));
    page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
    });
});
test.afterEach(() => {
    expect(errors).toEqual([]);
});

/** 从“更多”点一项；“更多”在面板头那一行，不在视图里面。 */
async function pickMore(page: Page, name: string): Promise<void> {
    await page.locator("[data-cheat-more]:visible").click();
    await page.getByRole("menuitem", {name}).click();
}
const openLoop = (page: Page): Promise<void> => pickMore(page, "章节体检");
/** 翻到细纲页：发给写手的内容紧跟在细纲卡下面，不用点就拼好。 */
const openBrief = (page: Page): Promise<void> => page.locator('[data-tab-value="outline"]:visible').click();

/** IDE 模式里开着第 2 章正文，旁边是它的“本章剧情”。 */
async function openChapterTwo(page: Page, server: ProductServer) {
    await page.goto(new URL("/?project=book", server.url).href);
    // 机器忙的时候整页要十几秒才起得来。
    await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-mode-ready", "true", {timeout: 60_000});
    await enterIdeMode(page);
    const binder = page.locator('[data-explorer-row="project://manuscripts.binder"]');
    await expect(binder).toBeVisible();
    const row = page.locator('[data-explorer-row^="project://manuscripts.binder/00002-"]').first();
    if (!(await row.isVisible())) await binder.click();
    await row.click();
    await expect(page.locator("[data-editor-group-active] [data-editor-prose]")).toBeVisible();
    // 按钮是开关，上一条用例可能把它留在右栏里开着：没开着才按。
    const toggle = page.locator("[data-editor-group-head-active] [data-editor-title-actions]").getByRole("button", {name: "本章剧情"});
    await expect(toggle).toBeVisible();
    if (await toggle.getAttribute("aria-pressed") !== "true") await toggle.click();
    const cheat = page.locator("[data-plot-chapter-cheat]");
    await expect(cheat).toHaveAttribute("data-cheat-chapter", "2");
    return {cheat, brief: cheat.locator("[data-chapter-brief]"), check: cheat.locator("[data-chapter-check]")};
}

test("没有模型：简报照样能拼，体检写明原因、不报错，“去设置”打开模型设置", async ({page}) => {
    const {brief, check} = await openChapterTwo(page, bare);
    await openBrief(page);
    await expect(brief).toHaveAttribute("data-brief-state", "ready");

    await openLoop(page);
    await expect(check).toHaveAttribute("data-check-phase", "none");
    await check.locator("[data-check-run]").click();
    await expect(check).toHaveAttribute("data-check-failure", "plot-check-unavailable");
    await expect(check.locator("[data-loop-status]")).toHaveText("还没有可用的模型，配好后再体检");
    await expect(check.locator("[data-check-run]")).toBeEnabled();
    await check.locator("[data-check-open-models]").click();
    await expect(page.locator("[data-settings-window]")).toBeVisible();
});

test("生成简报、复制全文、跑体检看到发现与原句；写作景里是同一份；改了正文结果过期", async ({page}) => {
    const {brief, check} = await openChapterTwo(page, wired);

    await openBrief(page);
    // 收着时露出开头几行，点开是整份；复制的和写着的一字不差。
    const paper = brief.locator("[data-brief-text]");
    await expect(paper).toContainText("哥哥就是星瑕");
    const closed = (await paper.boundingBox())!.height;
    expect(closed).toBeGreaterThan(60);
    await brief.locator("[data-brief-toggle]").click();
    await expect(brief.locator("[data-brief-toggle]")).toHaveAttribute("aria-expanded", "true");
    await expect.poll(async () => (await paper.boundingBox())!.height).toBeGreaterThan(closed * 2);
    expect(await paper.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1);
    // 缺场景条件不提，也不列空的一段：界面上没有写它的地方（author-ui.md 输出 25）。
    await expect(brief.locator("[data-brief-note='nbook.plot.brief.noSceneConditions']")).toHaveCount(0);
    await brief.locator("[data-brief-copy]").click();
    await expect(brief.locator("[data-brief-copy]")).toHaveAttribute("data-copied", "copied");
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain("这一场的秘密");
    const bare = (text: string): string => text.replaceAll(/[\s#*`>-]/gu, "");
    expect(bare(await paper.innerText())).toBe(bare(copied));
    await brief.locator("[data-brief-toggle]").click();
    await expect.poll(async () => (await paper.boundingBox())!.height).toBeLessThanOrEqual(closed + 1);
    await openLoop(page);

    const release = Promise.withResolvers<void>();
    gate = release.promise;
    try {
        await check.locator("[data-check-run]").click();
        await expect(check).toHaveAttribute("data-check-phase", "running");
        // 刷新页面不打断它：检查在项目进程里跑，回来以后接着显示体检中。
        await page.reload();
        await openLoop(page);
        await expect(check).toHaveAttribute("data-check-phase", "running");
        await expect(check.locator("[data-check-cancel]")).toBeVisible();
    } finally {
        release.resolve();
    }
    await expect(check).toHaveAttribute("data-check-phase", "valid");
    await expect(check.locator("[data-loop-status]")).toHaveText("1 项待处理");
    await check.locator("[data-loop-toggle]").click();
    const fact = check.locator("[data-check-group='newFact']");
    await expect(fact).toContainText("星瑕早就留意过蛋糕店的价钱");
    await expect(fact.locator("[data-check-quote]")).toHaveText(QUOTE);
    const style = await fact.locator("[data-check-quote]").evaluate((element) => {
        const computed = getComputedStyle(element);
        return {italic: computed.fontStyle, bar: computed.borderInlineStartWidth, family: computed.fontFamily, emphasis: computed.getPropertyValue("--font-emphasis").trim()};
    });
    expect(style).toMatchObject({italic: "normal", bar: "0px"});
    expect(style.family.split(",")[0]!.replaceAll('"', "")).toBe(style.emphasis.split(",")[0]!.replaceAll(/["']/gu, ""));
    await expect(check.locator("[data-check-usage]")).toContainText("调用");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1440);

    // 写作景的右岛：同一章、同一份结果。
    await page.locator('[data-titlebar-mode-switch] [data-value="scene"]').click();
    await page.getByRole("tab", {name: "用钱说话"}).first().click();
    await page.locator('[data-titlebar-scene-action="cheat"]').click();
    const island = page.locator("[data-plot-chapter-cheat]:visible");
    await expect(island).toHaveAttribute("data-cheat-chapter", "2");
    if (await island.locator("[data-chapter-check]").count() === 0) await openLoop(page);
    await expect(island.locator("[data-chapter-check] [data-loop-status]")).toHaveText("1 项待处理");

    const prose = page.locator("[data-editor-group-active] [data-editor-prose]");
    await prose.click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("她把卡收了回去。");
    await page.keyboard.press("Control+s");
    await expect(island.locator("[data-chapter-check]")).toHaveAttribute("data-check-phase", "stale");
    await expect(island.locator("[data-check-finding]")).toHaveCount(0);
});
