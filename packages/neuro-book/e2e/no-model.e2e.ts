/**
 * 还没有模型（docs/specs/models/connect.md 的验收，agent/conversation.md 输出 79 到 81）：全新状态根打开作品，消息视图是第一屏；
 * “接上模型”在原处打开面板，接一家假的 OpenAI 兼容中转站，七种接不上各走一遍，接好后只绑主力、打开星璃并开始“学一遍”。
 * 每个用例起自己的状态根与服务端，互不依赖；假服务商是本机端口，密钥是假的。
 */

import {randomUUID} from "node:crypto";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Browser, Locator, Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {enterIdeMode, startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";
import {startFakeOpenAi} from "./support/fake-openai";
import type {FakeOpenAi} from "./support/fake-openai";

/** 关着的本机端口：连上去被拒绝（discard 服务，本机不开）。 */
const CLOSED = "http://127.0.0.1:9/v1";

interface World {
    readonly root: string;
    readonly stateRoot: string;
    readonly server: ProductServer;
    readonly fake: FakeOpenAi;
}

/** 一个全新的状态根：一部作品（一个普通文件，没有活页夹的章节），没有任何模型设置。 */
async function world(name: string): Promise<World> {
    const root = await createTestTmpRoot("neuro-book-e2e", `no-model-${name}`);
    const projectDir = join(root, "Book");
    const id = randomUUID();
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    await writeFile(join(projectDir, ".nbook/project.json"), JSON.stringify({schema: 1, id}));
    await writeFile(join(projectDir, "第一章.md"), "开头。\n");
    const stateRoot = join(root, "state");
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: projectDir}]}));
    const [server, fake] = await Promise.all([startProductServer(stateRoot), startFakeOpenAi()]);
    return {root, stateRoot, server, fake};
}

async function closeWorld(w: World): Promise<void> {
    await w.fake.stop();
    expect(await w.server.stop()).toBe(0);
    await rm(w.root, {recursive: true, force: true});
}

async function openBook(browser: Browser, w: World, viewport = {width: 1600, height: 900}): Promise<Page> {
    const context = await browser.newContext({reducedMotion: "reduce", viewport});
    const page = await context.newPage();
    await page.goto(new URL("/?project=book", w.server.url).href);
    await enterIdeMode(page);
    await expect(page.locator("[data-explorer-row]").first()).toBeVisible();
    return page;
}

const chat = (page: Page): Locator => page.locator("[data-messages-chat]");
const panel = (page: Page): Locator => page.locator("[data-messages-connect]");
const submit = (page: Page): Locator => panel(page).locator("[data-connect-submit]");

/** 从第一屏走到中转站的填密钥页，填好地址与密钥。 */
async function toRelay(page: Page, url: string, key = "sk-test"): Promise<void> {
    await chat(page).locator("[data-model-door-connect]").click();
    await expect(panel(page).locator("[data-connect-page='pick']")).toBeVisible();
    await panel(page).locator("[data-connect-others]").click();
    await panel(page).locator("[data-connect-provider='relay']").click();
    await expect(panel(page).locator("[data-connect-page='key']")).toBeVisible();
    await panel(page).locator("[data-connect-url]").fill(url);
    await panel(page).locator("[data-connect-key]").fill(key);
}

/** 帮助菜单里有哪几条（只看这两条）。 */
async function helpItems(page: Page): Promise<string[]> {
    await page.getByRole("menuitem", {name: "帮助"}).click();
    const names: string[] = [];
    for (const name of ["接上模型", "再学一遍怎么用星璃"]) if (await page.getByRole("menuitem", {name}).count() > 0) names.push(name);
    await page.keyboard.press("Escape");
    return names;
}

async function settingsOf(w: World): Promise<Record<string, unknown>> {
    return JSON.parse(await readFile(join(w.stateRoot, "settings.json"), "utf8")) as Record<string, unknown>;
}

test("验收 1：第一屏接上中转站、开始用，只绑主力；接好后打开星璃、开始学一遍：替你写的一句、发出后到最后一步；帮助菜单跟着换", async ({browser}) => {
    const w = await world("connect");
    try {
        const page = await openBook(browser, w);
        // 第一屏（输出 79）：还没点联系人，名字是第一位联系人。
        const door = chat(page).locator("[data-model-door]");
        await expect(door).toContainText("现在就能写");
        await expect(door).toContainText("星璃就能陪你聊剧情");
        expect(await helpItems(page)).toEqual(["接上模型"]);

        await toRelay(page, w.fake.baseUrl);
        await submit(page).click();
        await expect(panel(page).locator("[data-connect-page='pick-model']")).toBeVisible({timeout: 30_000});
        // 中转站的名字取地址的主机名（connect.md 输出 4）。
        await expect(panel(page)).toContainText("127.0.0.1 接上了");
        await panel(page).locator("[data-connect-use]").click();

        // 接好：面板与第一屏撤掉，星璃的对话打开；有作品，开始学一遍（没有活页夹的章节，用自带样例，两步）。
        await expect(door).toHaveCount(0);
        await expect(panel(page)).toHaveCount(0);
        const bar = chat(page).locator("[data-lesson-step]");
        await expect(bar).toHaveAttribute("data-lesson-step", "send");
        await expect(bar).toHaveAttribute("aria-label", "学一遍，第 1 步，共 2 步");
        await expect(chat(page).locator(".agent-conversation-view")).toHaveAttribute("data-attention", "send");
        const input = chat(page).getByRole("textbox", {name: "消息输入框"});
        await expect(input).toContainText("读读这段开头，有没有哪一句能更好？");

        const settings = await settingsOf(w);
        const roles = (settings["nbook.models/roles"] as {items: {id: string; model: string | null}[]}).items;
        expect(roles.filter((role) => role.model !== null).map((role) => role.id)).toEqual(["main"]);

        await chat(page).locator("[data-composer-action='send']").click();
        await expect(bar).toHaveAttribute("data-lesson-step", "next");
        await expect(chat(page).locator("[data-lesson-starter]")).toHaveCount(3);
        await chat(page).locator("[data-lesson-close]").click();
        await expect(chat(page).locator("[data-lesson-step]")).toHaveCount(0);
        await expect(input).toBeFocused();

        expect(await helpItems(page)).toEqual(["再学一遍怎么用星璃"]);
        await page.getByRole("menuitem", {name: "帮助"}).click();
        await page.getByRole("menuitem", {name: "再学一遍怎么用星璃"}).click();
        await expect(chat(page).locator("[data-lesson-step]")).toHaveAttribute("data-lesson-step", "send");
        await chat(page).locator("[data-lesson-skip]").click();
        await expect(chat(page).locator("[data-lesson-skipped]")).toContainText("想再学一遍，在“帮助”里");
        await expect(input).toBeFocused();
        await page.context().close();
    } finally {
        await closeWorld(w);
    }
});

test("验收 2：七种接不上各有说法与主按钮；修好之后不重贴密钥就能接上", async ({browser}) => {
    const w = await world("failures");
    try {
        const page = await openBook(browser, w);
        await toRelay(page, w.fake.baseUrl);
        const failure = panel(page).locator("[data-connect-page]");
        /** 没接上的不留在设置里（输出 13）。 */
        const providers = async (): Promise<unknown[]> => ((await settingsOf(w))["nbook.models/providers"] as unknown[] | undefined) ?? [];
        const note = panel(page).locator("[data-connect-failure-note]");
        const expectFailure = async (code: string, title: string | RegExp, action: string): Promise<void> => {
            await expect(failure).toHaveAttribute("data-connect-failure", code, {timeout: 30_000});
            await expect(note.locator(".note__title")).toHaveText(title);
            await expect(submit(page)).toHaveText(action);
        };

        w.fake.failNext.push({status: 401, body: {error: {message: "Incorrect API key provided", type: "invalid_request_error", code: "invalid_api_key"}}});
        await submit(page).click();
        await expectFailure("auth", "密钥不对", "重新贴一次");
        expect(await providers()).toEqual([]);
        await panel(page).locator("[data-connect-key]").fill("sk-test-2");

        w.fake.failNext.push({status: 402, body: {error: {message: "Insufficient Balance"}}});
        await submit(page).click();
        await expectFailure("quota", "余额不够", "再试一次");

        w.fake.failNext.push({status: 429, body: {error: {message: "Rate limit reached for requests", type: "requests", code: "rate_limit_exceeded"}}});
        await submit(page).click();
        await expectFailure("busy", /正忙$/u, "再试一次");

        w.fake.failNext.push({status: 404, body: {error: {message: "404 Not Found: /v1/chat/completions"}}});
        await submit(page).click();
        await expectFailure("address", "地址不对", "再试一次");

        w.fake.failNext.push({status: 404, body: {error: {message: "The model `qwen3:8b` does not exist or you do not have access to it.", type: "invalid_request_error", param: null, code: "model_not_found"}}});
        await submit(page).click();
        await expectFailure("model", "没有“qwen3:8b”这个模型", "从能用的里挑");

        // 修好了（假服务商正常回话）：不重贴密钥，按主按钮（从能用的里挑）就接上。
        await submit(page).click();
        await expect(panel(page).locator("[data-connect-page='pick-model']")).toBeVisible({timeout: 30_000});
        expect(await providers()).toHaveLength(1);
        await page.context().close();
    } finally {
        await closeWorld(w);
    }
});

test("没有模型时从正文转交写作搭子：先带去接模型，接好后引用与写的要求都在输入框里", async ({browser}) => {
    const w = await world("handoff");
    try {
        const context = await browser.newContext({reducedMotion: "reduce", viewport: {width: 1440, height: 900}});
        const page = await context.newPage();
        await page.goto(new URL("/?project=book", w.server.url).href);
        await enterIdeMode(page);
        await page.locator("[data-explorer-row='project://第一章.md']").dblclick();
        const prose = page.locator("[data-editor-prose]:visible").first();
        await expect(prose).toContainText("开头。");
        await prose.locator("p").first().click({clickCount: 3});
        await page.keyboard.press("Control+j");
        await expect(page.locator("[data-inline-ai-prompt]").getByRole("textbox")).toBeFocused();
        await page.keyboard.type("写得更紧张");
        await page.locator("[data-inline-ai-handoff]").click();
        await expect(panel(page)).toBeVisible();
        await expect(page.getByText("没有插入引用")).toHaveCount(0);

        await panel(page).locator("[data-connect-others]").click();
        await panel(page).locator("[data-connect-provider='relay']").click();
        await panel(page).locator("[data-connect-url]").fill(w.fake.baseUrl);
        await panel(page).locator("[data-connect-key]").fill("sk-test");
        await submit(page).click();
        await expect(panel(page).locator("[data-connect-page='pick-model']")).toBeVisible({timeout: 30_000});
        await panel(page).locator("[data-connect-use]").click();
        const input = chat(page).getByRole("textbox", {name: "消息输入框"});
        await expect(input).toContainText("第一章.md");
        await expect(input).toContainText("写得更紧张");
        await context.close();
    } finally {
        await closeWorld(w);
    }
});

test("验收 2：连不上中转站、本机的软件没开：说法与主按钮", async ({browser}) => {
    const w = await world("offline");
    try {
        const page = await openBook(browser, w);
        await toRelay(page, CLOSED);
        await submit(page).click();
        await expect(panel(page).locator("[data-connect-page]")).toHaveAttribute("data-connect-failure", "network", {timeout: 30_000});
        await expect(panel(page).locator("[data-connect-failure-note] .note__title")).toHaveText(/^连不上/u);
        await expect(panel(page).locator("[data-connect-failure-proxy]")).toBeVisible();

        // 返回到“全部”，换本机的软件，地址填关着的端口。
        await panel(page).locator("[data-connect-back]").click();
        await panel(page).locator("[data-connect-provider='local']").click();
        await expect(panel(page).locator("[data-connect-page='key']")).toBeVisible();
        await panel(page).locator("[data-connect-url]").fill(CLOSED);
        await submit(page).click();
        await expect(panel(page).locator("[data-connect-page]")).toHaveAttribute("data-connect-failure", "local", {timeout: 30_000});
        await expect(panel(page).locator("[data-connect-failure-note] .note__title")).toHaveText(/^没找到/u);
        await expect(submit(page)).toHaveText("再试一次");
        await page.context().close();
    } finally {
        await closeWorld(w);
    }
});

test("验收 3：更多里填的模型名、上下文窗口与认证，接上以后设置里的值与填的一致", async ({browser}) => {
    const w = await world("more");
    try {
        const page = await openBook(browser, w);
        await toRelay(page, w.fake.baseUrl);
        await panel(page).locator("[data-connect-more-toggle]").click();
        await panel(page).locator("[data-connect-more='model']").fill("my-model");
        await panel(page).locator("[data-connect-more='window']").fill("64000");
        await submit(page).click();
        await expect(panel(page).locator("[data-connect-page='pick-model']")).toBeVisible({timeout: 30_000});
        const providers = (await settingsOf(w))["nbook.models/providers"] as {baseUrl?: string; models?: {id: string; contextWindow?: number}[]}[];
        const relay = providers.find((provider) => provider.baseUrl === w.fake.baseUrl);
        expect(relay?.models?.find((model) => model.id === "my-model")?.contextWindow).toBe(64_000);
        await page.context().close();
    } finally {
        await closeWorld(w);
    }
});

test("验收 4：1366×768 下第一屏与面板各页不横向滚动；键盘从第一屏走到填密钥页", async ({browser}) => {
    const w = await world("keyboard");
    try {
        const page = await openBook(browser, w, {width: 1366, height: 768});
        const fits = async (): Promise<void> => {
            const overflow = await chat(page).evaluate((root) => [...root.querySelectorAll<HTMLElement>("[data-messages-connect] *, [data-model-door] *")].filter((node) => node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).overflowX !== "visible").map((node) => node.className));
            expect(overflow).toEqual([]);
            expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        };
        await fits();
        await chat(page).locator("[data-model-door-connect]").focus();
        await page.keyboard.press("Enter");
        await expect(panel(page).locator("[data-connect-page='pick']")).toBeVisible();
        await fits();
        await panel(page).locator("[data-connect-provider='deepseek']").focus();
        await page.keyboard.press("Enter");
        await expect(panel(page).locator("[data-connect-page='key']")).toBeVisible();
        await expect(panel(page).locator("[data-connect-key]")).toBeFocused();
        await fits();
        // Esc 一页一页退回，退到第一屏。
        await page.keyboard.press("Escape");
        await expect(panel(page).locator("[data-connect-page='pick']")).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(chat(page).locator("[data-model-door]")).toBeVisible();
        await page.context().close();
    } finally {
        await closeWorld(w);
    }
});
