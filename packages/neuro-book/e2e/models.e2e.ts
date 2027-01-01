/**
 * 模型服务的设置页（docs/specs/models/settings-pages.md 的“验收与 Smoke”）：生产构建的服务端、真实浏览器、本机的 OpenAI 兼容
 * 假端点。验收 1 走完一家中转站的一生；验收 2 两个窗口同开；验收 3 窄窗口、写失败与看着一本书时；验收 4 模板服务商的改名、复制、
 * 图标与模型清单；验收 5 接口格式与测全部；验收 6 本机的模型从接上到补窗口。目录里的服务商用写好的设置起，不真的去连它们。
 */

import {randomUUID} from "node:crypto";
import {chmod, mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {createServer} from "node:http";
import {deflateSync} from "node:zlib";
import type {AddressInfo} from "node:net";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {enterIdeMode, startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";
import {gotoSettings, openSettingsAt, settingsSection} from "./support/settings";

/**
 * 本机假端点：`/models` 给目录里没有的三个模型（两个类型不明的对话模型，一个 id 像向量模型、不自动加入），`listed` 数收到几次列表请求；
 * `bigList` 时改给 24 个带上下文窗口的（自动加入并启用）。只会说 OpenAI Chat Completions：别的协议的路径回 404。`posts` 记下列表之外
 * 每个请求的路径；`failNext` 时下一次补全以 401 失败。
 */
let failNext = false;
let listed = 0;
let bigList = false;
const posts: string[] = [];
const endpoint = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk: Buffer) => {
        body += chunk.toString("utf8");
    });
    request.on("end", () => {
        if (request.url?.endsWith("/models") === true) {
            listed += 1;
            response.writeHead(200, {"content-type": "application/json"});
            const data = bigList
                ? Array.from({length: 24}, (_, index) => ({id: `relay-${String(index + 1).padStart(2, "0")}`, object: "model", context_length: 32_000}))
                : [{id: "story-model-a", object: "model"}, {id: "story-model-b", object: "model"}, {id: "story-embedding", object: "model"}];
            response.end(JSON.stringify({object: "list", data}));
            return;
        }
        posts.push(new URL(request.url ?? "/", "http://localhost").pathname);
        if (request.url?.endsWith("/chat/completions") !== true) {
            response.writeHead(404, {"content-type": "application/json"});
            response.end(JSON.stringify({error: {message: `no route ${request.url ?? ""}`}}));
            return;
        }
        if (failNext) {
            failNext = false;
            response.writeHead(401, {"content-type": "application/json"});
            response.end(JSON.stringify({error: {message: "invalid api key"}}));
            return;
        }
        const chunk = (payload: object) => `data: ${JSON.stringify({id: "c", object: "chat.completion.chunk", created: 0, model: "m", ...payload})}\n\n`;
        response.writeHead(200, {"content-type": "text/event-stream"});
        response.end(chunk({choices: [{index: 0, delta: {role: "assistant", content: "好"}, finish_reason: null}]}) + chunk({choices: [{index: 0, delta: {}, finish_reason: "stop"}]}) + "data: [DONE]\n\n");
    });
});

let tmp = "";
let base = "";
let sequence = 0;
/** 本条用例的状态根与服务端：每条用例各起一套，前一条失败留下的服务商不影响后一条。 */
let stateRoot = "";
let server: ProductServer | null = null;

test.beforeAll(async () => {
    await new Promise<void>((resolve) => endpoint.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${String((endpoint.address() as AddressInfo).port)}/v1`;
    tmp = await createTestTmpRoot("neuro-book-e2e", "models");
});

test.afterEach(async () => {
    const running = server;
    server = null;
    if (running !== null) expect(await running.stop()).toBe(0);
});

test.afterAll(async () => {
    await new Promise<void>((resolve) => endpoint.close(() => resolve()));
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

/** 起一套状态根与服务端：一部叫 book 的作品，设置里有这几家服务商。 */
async function launch(providers: readonly object[] = []): Promise<void> {
    sequence += 1;
    const root = join(tmp, `case-${String(sequence)}`);
    stateRoot = join(root, "state");
    const projectDir = join(root, "Book");
    const id = randomUUID();
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    await mkdir(stateRoot, {recursive: true});
    await writeFile(join(projectDir, ".nbook", "project.json"), JSON.stringify({schema: 1, id}));
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: projectDir}]}));
    await writeFile(join(stateRoot, "settings.json"), `${JSON.stringify(providers.length === 0 ? {} : {"nbook.models/providers": providers})}\n`);
    server = await startProductServer(stateRoot);
}

/** 目录里的一家，跟着模板走。 */
const fromTemplate = (template: string, name: string): object => ({id: template, uid: randomUUID(), template, name, auth: "default", followSource: true, excluded: [], models: []});
/** 指向本机假端点的一家，还没有密钥。 */
const custom = (id: string, name: string): object => ({id, uid: randomUUID(), template: "blank-openai", name, api: "openai-completions", baseUrl: base, auth: "default", followSource: true, excluded: [], models: []});

async function openModels(page: Page, path = "/workbench"): Promise<void> {
    await page.goto(new URL(path, server!.url).href);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-window-state", "ready");
    await enterIdeMode(page);
    await openSettingsAt(page, "models");
    await expect(page.locator("[data-models-providers-page]")).toBeVisible();
}

const providers = (page: Page): Locator => page.locator("[data-provider-item]");
const provider = (page: Page, id: string): Locator => page.locator(`[data-provider-item="${id}"]`);
const toggle = (scope: Locator): Locator => scope.locator("[data-provider-toggle]");
const detail = (page: Page): Locator => page.locator("[data-provider-detail]");
const model = (page: Page, id: string): Locator => page.locator(`[data-model-row="${id}"]`);
const picked = (page: Page, id: string): Locator => model(page, id).getByRole("switch");
const pick = (page: Page, id: string): Promise<void> => picked(page, id).click();

/** 切到“服务商 / 默认模型 / 保护与压缩”（宽窗用左栏常驻项，窄窗用顶部下拉）。 */
async function switchTab(page: Page, name: string, returnProvider?: string): Promise<void> {
    if (name === "默认模型" || name === "保护与压缩") {
        const key = name === "默认模型" ? "roles" : "protection";
        const direct = page.locator(`[data-models-nav="${key}"]:visible`).first();
        if (await direct.count() > 0) {
            await direct.click();
            return;
        }
        await page.locator("[data-provider-narrow-select]:visible").first().click();
        await page.getByRole("option", {name: new RegExp(name, "u")}).click();
        return;
    }
    if (returnProvider !== undefined) {
        await selectProvider(page, returnProvider);
        return;
    }
    const firstProvider = page.locator("[data-provider-item] [data-provider-toggle]:visible").first();
    if (await firstProvider.count() > 0) {
        await firstProvider.click();
        return;
    }
    await page.locator("[data-provider-add]:visible").first().click();
}

/** 选中一家服务商并等待右侧详情切过去。 */
async function selectProvider(page: Page, id: string): Promise<void> {
    const item = toggle(provider(page, id));
    if (await item.getAttribute("aria-expanded") !== "true") await item.click();
    await expect(page.locator(`[data-provider-detail="${id}"]`)).toBeVisible();
}

/** 若健康态连接区收起，点 1 行摘要条展开。 */
async function expandConnection(page: Page): Promise<void> {
    const summary = detail(page).locator("[data-conn-summary]");
    if (await summary.isVisible()) await summary.click();
    await expect(detail(page).locator("[data-conn-expanded]")).toBeVisible();
}

async function openMore(page: Page): Promise<void> {
    await expandConnection(page);
    await expect(detail(page).locator("[data-source-status]")).toBeVisible();
}

async function setKey(page: Page, value: string): Promise<void> {
    await expandConnection(page);
    const key = detail(page).locator("[data-key-input] input, input[data-key-input]").first();
    await key.fill(value);
    await key.press("Enter");
}

/** 从粘性头部 ⋯ 菜单里点某一项。 */
async function pickHeaderMenu(page: Page, label: string): Promise<void> {
    await detail(page).locator("[data-provider-more]").click();
    await page.getByRole("menuitem", {name: label}).click();
}

/** 在“接一家”里走到中转站或本机那一页，填好地址；面板没开时先点开。 */
async function connectTo(page: Page, target: "relay" | "local", key?: string): Promise<void> {
    const panel = page.locator("[data-connect-page]");
    if (await panel.count() === 0) await page.locator("[data-provider-add]:visible").first().click();
    await panel.locator("[data-connect-others]").click();
    await panel.locator(`[data-connect-provider='${target}']`).click();
    await panel.locator("[data-connect-url]").fill(base);
    if (key !== undefined) await panel.locator("[data-connect-key]").fill(key);
    await panel.locator("[data-connect-submit]").click();
}

/**
 * 列表里的模型都没说一次能读多少：接不上，这家不留下（connect.md 输出 13），密钥还在框里。在“更多”里写一个模型与它的窗口就接上了；
 * 不点“开始用”，退出去，在它自己那一行里接着填。接上之前 `others`（另一个窗口）里一直看不到它。
 */
async function finishWithWindow(page: Page, others: readonly Page[] = []): Promise<void> {
    const panel = page.locator("[data-connect-page]");
    await expect(panel).toHaveAttribute("data-connect-failure", "window", {timeout: 30_000});
    await expect.poll(async () => (JSON.parse(await readFile(join(stateRoot, "settings.json"), "utf8")) as Record<string, unknown[] | undefined>)["nbook.models/providers"] ?? []).toHaveLength(0);
    for (const window of [page, ...others]) await expect(providers(window)).toHaveCount(0);
    await panel.locator("[data-connect-more-toggle]").click();
    await panel.locator("[data-connect-more='model']").fill("story-model-b");
    await panel.locator("[data-connect-more='window']").fill("32000");
    await panel.locator("[data-connect-submit]").click();
    await expect(page.locator("[data-connect-page='pick-model']")).toBeVisible({timeout: 30_000});
    for (let step = 0; step < 3; step += 1) await panel.locator("[data-connect-back]").click();
    await panel.locator("[data-connect-leave]").click();
    await expect(panel).toHaveCount(0);
    await expect(page.locator("[data-provider-add]:visible").first()).toBeFocused();
}

test("验收 1：接上一家中转站、换密钥与 Esc 不关窗、env:、重新拉取、补字段后启用、测试失败看原因、绑主力、停用先确认、去掉后焦点与角色", async ({page}) => {
    await launch();
    await openModels(page);
    // 一家都没有：“添加服务商”自己开着，没有“暂不添加”；切到“默认模型”也能看到默认模型表。
    await expect(page.locator("[data-connect-page='pick']")).toBeVisible();
    await expect(page.locator("[data-connect-leave]")).toHaveCount(0);
    await switchTab(page, "默认模型");
    await expect(page.locator("[data-role-row='main']")).toBeVisible();
    await expect(page.locator("[data-role-row='main'] [data-role-unbound]")).toHaveCount(1);
    await expect(page.locator("[data-role-row] [data-role-unbound]")).toHaveCount(1);
    await expect(page.locator("[data-role-row='prose']")).toBeVisible();
    await expect(page.locator("[data-role-row='plot']")).toBeVisible();
    await switchTab(page, "服务商");
    await connectTo(page, "relay", "sk-e2e-not-real-0001");
    await finishWithWindow(page);

    // 侧栏显示这一家，名字取地址的主机名；健康态连接区收成 1 行摘要。
    const relay = providers(page).first();
    await expect(relay).toContainText("127.0.0.1");
    await expect(detail(page)).toBeVisible();
    await expandConnection(page);
    // 密钥框按 Esc 只取消输入，绝不关闭设置窗口；常驻清除按钮存在。
    await expect(detail(page).locator("[data-key-clear]")).toBeVisible();
    const keyBox = detail(page).locator("[data-key-input] input, input[data-key-input]").first();
    await keyBox.fill("sk-temp-draft");
    await keyBox.press("Escape");
    await expect(keyBox).toHaveValue("");
    await expect(page.locator("[data-settings-window]")).toBeVisible();

    // 换成 env: 引用、变量不在启动环境里时标出；再换回来，提示收掉。
    await setKey(page, "env:NBOOK_E2E_NO_SUCH_KEY");
    await expect(detail(page).locator("[data-key-problem]")).toContainText("NBOOK_E2E_NO_SUCH_KEY");
    await setKey(page, "sk-e2e-not-real-0001");
    await expect(detail(page).locator("[data-key-problem]")).toHaveCount(0);
    await expect(detail(page).locator("[data-key-stored]")).toHaveCount(1);

    // 服务商的列表：空白模板里类型不明的两个模型都列出来；列表不报上下文窗口，没填过的那个标“缺上下文窗口”、不能启用。
    await openMore(page);
    const source = detail(page).locator("[data-source-status]");
    await expect(source).toContainText("更新于");
    await expect(model(page, "story-model-a")).toContainText("缺上下文窗口");
    await expect(model(page, "story-model-b")).toBeVisible();
    await expect(picked(page, "story-model-a")).toBeDisabled();
    // 重新拉取：端点再收到一次列表请求，完成后照样是这两个。
    const before = listed;
    await detail(page).locator("[data-source-refresh]").click();
    await expect.poll(() => listed).toBe(before + 1);
    await expect(source).toContainText("更新于");
    await expect(page.locator("[data-model-row]")).toHaveCount(2);

    // 挑模型：像向量模型的不自动加入，在“类型不明”一组里；加入后进列表，缺上下文窗口、不能启用。
    await detail(page).locator("[data-models-manage]").click();
    const manage = page.locator("[data-manage-models-dialog]");
    const unknown = manage.locator("[data-manage-group='unknown']");
    await expect(unknown).toContainText("类型不明");
    await expect(unknown.getByRole("checkbox", {name: "加入 story-embedding"})).not.toBeChecked();
    await unknown.locator("[data-manage-item='story-embedding'] [data-manage-toggle]").click();
    await expect(unknown.getByRole("checkbox", {name: "移出 story-embedding"})).toBeChecked();
    await manage.getByRole("button", {name: "完成"}).click();
    await expect(manage).toHaveCount(0);
    await expect(model(page, "story-embedding")).toContainText("缺上下文窗口");
    await expect(picked(page, "story-embedding")).toBeDisabled();

    // 补上下文窗口后能启用。
    await model(page, "story-model-a").getByRole("button", {name: "编辑 story-model-a"}).click();
    const edit = page.locator("[data-model-edit-dialog]");
    await edit.locator("[data-field='contextWindow'] input, input[data-field='contextWindow']").first().fill("32000");
    await edit.getByRole("button", {name: "保存"}).click();
    await expect(edit).toHaveCount(0);
    await pick(page, "story-model-a");
    await expect(picked(page, "story-model-a")).toBeChecked();

    // 测试失败：点开看归类的原因与原文，再试一次通过。
    failNext = true;
    await model(page, "story-model-a").getByRole("button", {name: "测一下 story-model-a"}).click();
    await model(page, "story-model-a").locator("[data-check-failed]").click();
    const failure = page.locator("[data-check-detail]");
    await expect(failure).toContainText("鉴权失败");
    await expect(failure).not.toContainText("sk-e2e-not-real-0001");
    await failure.getByRole("button", {name: "再试一次"}).click();
    await expect(model(page, "story-model-a").locator("[data-check-ok]")).toBeVisible();

    // 左栏切到“默认模型”：给主力选这个模型。
    await switchTab(page, "默认模型");
    const main = page.locator("[data-role-row='main']");
    const mainModel = main.locator("[data-role-model]").getByRole("combobox");
    await mainModel.click();
    await mainModel.fill("story-model-a");
    await page.getByRole("option", {name: /story-model-a/u}).click();
    await expect(main.locator("[data-role-unbound]")).toHaveCount(0);

    // 切回“服务商”，停用被主力用着的模型：先在行内确认。
    await switchTab(page, "服务商");
    await expect(model(page, "story-model-a")).toContainText("主力");
    await pick(page, "story-model-a");
    const confirm = model(page, "story-model-a").locator("[data-model-confirm]");
    await expect(confirm).toContainText("主力");
    await confirm.getByRole("button", {name: "取消"}).click();
    await expect(picked(page, "story-model-a")).toBeChecked();

    // 删除这家：从头部 ⋯ 菜单触发，确认框写明受影响的用途；删掉后回到“先添加一家服务商”，焦点在它的第一个选项。
    await pickHeaderMenu(page, "删除这家服务商…");
    const alert = page.getByRole("alertdialog");
    await expect(alert).toContainText("主力");
    await alert.getByRole("button", {name: "删除"}).click();
    await expect(providers(page)).toHaveCount(0);
    await expect(page.locator("[data-connect-provider]").first()).toBeFocused();
});

test("验收 5：测接口格式（没有可用的模型时填一个、每种恰好一次请求、换了密钥后结果置灰）；测全部超过 20 个先确认，收起什么都不发，确认后逐个测完", async ({page}) => {
    await launch([custom("relay", "中转站")]);
    await openModels(page);
    await selectProvider(page, "relay");
    await setKey(page, "sk-e2e-not-real-0002");
    await openMore(page);
    await expect(detail(page).locator("[data-source-status]")).toContainText("更新于");

    // 列表里的都类型不明、没有窗口：没有能拿来测的模型，填一个再测。
    await detail(page).locator("[data-api-detect-start]").click();
    const modelInput = detail(page).locator("[data-api-detect-model] input, input[data-api-detect-model]").first();
    await expect(modelInput).toBeVisible();
    posts.length = 0;
    await modelInput.fill("story-model-a");
    await modelInput.press("Enter");
    const rows = detail(page).locator("[data-api-detect-row]");
    await expect(rows).toHaveCount(4);
    await expect(detail(page).locator("[data-api-detect-start], [data-api-detect-cancel]")).toBeFocused();
    await expect(detail(page).locator("[data-api-detect-row='openai-completions'] [data-api-detect-using]")).toBeVisible();
    await expect(detail(page).locator("[data-api-detect-row='openai-completions']")).toHaveAttribute("data-ok", "");
    for (const api of ["openai-responses", "anthropic-messages", "google-generative-ai"]) await expect(detail(page).locator(`[data-api-detect-row='${api}']`)).toContainText("HTTP 404");
    expect(posts).toHaveLength(4);
    expect(new Set(posts.map((path) => (path.endsWith("/chat/completions") ? "completions" : path.endsWith("/responses") ? "responses" : path.endsWith("/messages") ? "anthropic" : path.includes(":streamGenerateContent") ? "gemini" : path)))).toEqual(new Set(["completions", "responses", "anthropic", "gemini"]));
    // 换了密钥：结果对不上现在的配置，整块置灰。
    await setKey(page, "sk-e2e-not-real-0003");
    await expect(detail(page).locator("[data-api-detect-stale]")).toBeVisible();

    // 测全部：列表换成 24 个带窗口的（自动加入并启用），超过 20 个先确认。
    bigList = true;
    try {
        await detail(page).locator("[data-source-refresh]").click();
        await expect(page.locator("[data-model-row]")).toHaveCount(24);
        posts.length = 0;
        const checkAll = detail(page).locator("[data-models-check-all]");
        await checkAll.click();
        const confirmAll = page.locator("[data-check-all-confirm]");
        await expect(confirmAll).toContainText("测一下 中转站 的 24 个模型？");
        await checkAll.click();
        await expect(confirmAll).toHaveCount(0);
        await expect(checkAll).toBeFocused();
        expect(posts).toHaveLength(0);
        await checkAll.click();
        await page.locator("[data-check-all-start]").click();
        await expect(page.locator("[data-model-row] [data-check-ok]")).toHaveCount(24);
        expect(posts).toHaveLength(24);
    } finally {
        bigList = false;
    }
});

test("验收 2：两个窗口同开“服务商与模型”，一处接上、改地址、去掉，另一处即时跟上", async ({browser}) => {
    await launch();
    const a = await browser.newPage();
    const b = await browser.newPage();
    try {
        await openModels(a);
        await openModels(b);
        await connectTo(a, "relay", "sk-e2e-not-real-0004");
        await finishWithWindow(a, [b]);
        await expect(providers(b)).toHaveCount(1);

        await expandConnection(a);
        const url = detail(a).locator("[data-url-input] input, input[data-url-input]").first();
        await url.fill("http://127.0.0.1:1/v1");
        await url.press("Enter");
        await expandConnection(b);
        await expect(detail(b).locator("[data-url-input] input, input[data-url-input]").first()).toHaveValue("http://127.0.0.1:1/v1");

        await pickHeaderMenu(a, "删除这家服务商…");
        await a.getByRole("alertdialog").getByRole("button", {name: "删除"}).click();
        await expect(providers(b)).toHaveCount(0);
    } finally {
        await a.close();
        await b.close();
    }
});

test("验收 3：窄窗口里侧栏收成下拉照样能改；写不进去时窗口发通知、控件回到实际值；看着一本书时这一页写淡、写控件停用，仍可滚动与换家查看，一个按钮回到“所有作品”", async ({page}) => {
    await launch([custom("relay", "窄窗口"), fromTemplate("openrouter", "OpenRouter")]);
    await page.setViewportSize({width: 720, height: 700});
    await openModels(page);
    await expect(page.locator("[data-provider-narrow-bar]")).toBeVisible();
    await expandConnection(page);

    // 设置文件只读：改地址写不进去，窗口发通知，地址框回到实际值。
    await chmod(join(stateRoot, "settings.json"), 0o444);
    try {
        const url = detail(page).locator("[data-url-input] input, input[data-url-input]").first();
        await url.fill("http://127.0.0.1:2/v1");
        await url.press("Enter");
        await expect(page.locator("[data-notification-stack]")).toContainText("设置没有保存");
        await expect(url).toHaveValue(base);
    } finally {
        await chmod(join(stateRoot, "settings.json"), 0o644);
    }

    // 绑定作品的窗口：看着这本书时，“服务商”整块写淡、写控件停用，但仍可换家查看并滚轮滚动模型表；点“去改所有作品的”恢复可写。
    await page.setViewportSize({width: 1280, height: 800});
    await openModels(page, "/?project=book");
    await page.locator("[data-settings-tabs]").getByRole("radio").nth(1).click();
    await gotoSettings(page, "models");
    await expect(page.locator("[data-settings-nav='models']")).toHaveAttribute("data-settings-nav-shared", "");
    const providersBody = settingsSection(page, "nbook.models.providers").locator(":scope > .settings-part__body");
    await expect(providersBody).toHaveAttribute("data-locked", "");
    await expect(page.locator("[data-provider-add]:visible").first()).toBeDisabled();
    // F8：看着一本书时仍可换到 OpenRouter 查看并滚动它的模型列表，同时其写控件保持停用。
    await selectProvider(page, "openrouter");
    const firstBrand = detail(page).locator(".provider-detail__series-title").first();
    await firstBrand.click();
    const scroller = detail(page).locator("[data-models-scroll]");
    // 指针落在模型表可见区域内再滚轮（展开连接卡后 scroller 下半段可能超出外层滚动视口，取刚点过的分组头确保指针在可见区内）。
    const brandBox = await firstBrand.boundingBox();
    if (brandBox === null) throw new Error("量不到模型表分组头");
    await page.mouse.move(brandBox.x + brandBox.width / 2, brandBox.y + brandBox.height / 2);
    await page.mouse.wheel(0, 320);
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await expect(detail(page).locator("[data-models-manage]")).toBeDisabled();

    // 切“默认模型”再切回“服务商”：保持选中 OpenRouter 与滚动位置（F6）。
    await switchTab(page, "默认模型");
    await expect(page.locator("[data-models-roles-page]")).toBeVisible();
    await switchTab(page, "服务商", "openrouter");
    await expect(page.locator("[data-provider-detail='openrouter']")).toBeVisible();
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);

    await page.locator("[data-settings-to-everywhere]").click();
    await expect(providersBody).not.toHaveAttribute("data-locked", "");
    await expect(page.locator("[data-provider-add]:visible").first()).toBeEnabled();
});

test("去掉一家与焦点：取消后回到头部更多按钮；去掉中间一家，焦点到下一家那一行；去掉最后一家，焦点到上一家", async ({page}) => {
    await launch([custom("jia", "甲"), custom("yi", "乙"), custom("bing", "丙")]);
    await openModels(page);
    await expect(toggle(provider(page, "yi"))).toHaveAccessibleName(/^乙/u);
    await expect(toggle(provider(page, "yi"))).toHaveAccessibleDescription("没有密钥");
    await expect(toggle(provider(page, "jia"))).toHaveAttribute("aria-expanded", "true");
    await selectProvider(page, "yi");
    await expect(toggle(provider(page, "jia"))).toHaveAttribute("aria-expanded", "false");

    await pickHeaderMenu(page, "删除这家服务商…");
    await page.getByRole("alertdialog").getByRole("button", {name: "取消"}).click();
    await expect(detail(page).locator("[data-provider-more]")).toBeFocused();
    await pickHeaderMenu(page, "删除这家服务商…");
    await page.getByRole("alertdialog").getByRole("button", {name: "删除"}).click();
    await expect(provider(page, "yi")).toHaveCount(0);
    await expect(toggle(provider(page, "bing"))).toBeFocused();

    await selectProvider(page, "bing");
    await pickHeaderMenu(page, "删除这家服务商…");
    await page.getByRole("alertdialog").getByRole("button", {name: "删除"}).click();
    await expect(toggle(provider(page, "jia"))).toBeFocused();
});

/** 一张纯色的真 PNG（边长 300，大于上传前缩图的 128），用来走一遍浏览器里真实的解码、缩图与服务端校验。 */
function solidPng(side: number): Buffer {
    const crcTable = Array.from({length: 256}, (_, n) => {
        let c = n;
        for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        return c >>> 0;
    });
    const crc = (bytes: Buffer): number => {
        let c = 0xffffffff;
        for (const byte of bytes) c = crcTable[(c ^ byte) & 0xff]! ^ (c >>> 8);
        return (c ^ 0xffffffff) >>> 0;
    };
    const chunk = (type: string, data: Buffer): Buffer => {
        const head = Buffer.alloc(4);
        head.writeUInt32BE(data.length);
        const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
        const tail = Buffer.alloc(4);
        tail.writeUInt32BE(crc(body));
        return Buffer.concat([head, body, tail]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(side, 0);
    ihdr.writeUInt32BE(side, 4);
    ihdr.set([8, 2, 0, 0, 0], 8);
    const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(side * 3, 0x3a)]);
    const raw = Buffer.concat(Array.from({length: side}, () => row));
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

test("验收 4：改名、复制一份、上传图标；模型搜索与粗品牌收起；移出一个来源模型再从挑模型加回来；390 宽没有横向溢出", async ({page}) => {
    await launch([fromTemplate("deepseek", "DeepSeek"), fromTemplate("openrouter", "OpenRouter")]);
    await openModels(page);
    await selectProvider(page, "deepseek");

    // 改名：头部直接点铅笔、回车提交；侧栏里的名字跟着变。
    await detail(page).locator("[data-provider-rename]").click();
    const nameInput = detail(page).locator("[data-provider-name-input] input, input[data-provider-name-input]").first();
    await nameInput.fill("备用 DeepSeek");
    await nameInput.press("Enter");
    await expect(toggle(provider(page, "deepseek"))).toContainText("备用 DeepSeek");

    // 复制一份：经头部 ⋯ 菜单，选中副本，焦点在侧栏对应项。
    await pickHeaderMenu(page, "复制一份");
    await expect(providers(page)).toHaveCount(3);
    const copy = provider(page, "deepseek-copy");
    await expect(toggle(copy)).toBeFocused();
    await expect(toggle(copy)).toHaveAttribute("aria-expanded", "true");

    // 上传图标：头部直接点图标按钮，浏览器缩图、服务端校验存成文件。
    await detail(page).locator("[data-provider-icon-button]").click();
    const panel = page.locator("[data-provider-icon-panel]");
    await panel.getByRole("tab", {name: "上传"}).click();
    await panel.locator("[data-icon-file]").setInputFiles({name: "logo.png", mimeType: "image/png", buffer: solidPng(300)});
    const headerImage = detail(page).locator("[data-provider-icon-button] img");
    await expect(headerImage).toHaveAttribute("src", /\/api\/nbook\.models\/icons\/[a-f0-9]{64}\.png$/u);
    const iconUrl = new URL((await headerImage.getAttribute("src"))!, server!.url).href;
    await expect(toggle(copy).locator("img")).toHaveAttribute("src", /\/api\/nbook\.models\/icons\/[a-f0-9]{64}\.png$/u);
    const served = await page.request.get(iconUrl);
    expect(served.status()).toBe(200);
    expect(served.headers()["content-type"]).toContain("image/png");
    expect(served.headers()["x-content-type-options"]).toBe("nosniff");
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);

    // 第一份：移出一个来源模型，它不在列表里了；在挑模型里加回来。
    await selectProvider(page, "deepseek");
    const rows = detail(page).locator("[data-model-row]");
    await expect(rows.first()).toBeVisible();
    const before = await rows.count();
    const victim = (await rows.first().getAttribute("data-model-row"))!;
    const victimRow = detail(page).locator(`[data-model-row="${victim}"]`);
    await detail(page).locator("[data-models-manage]").click();
    const manage = page.locator("[data-manage-models-dialog]");
    await manage.locator(`[data-manage-item="${victim}"] [data-manage-toggle]`).click();
    await manage.getByRole("button", {name: "完成"}).click();
    await expect(manage).toHaveCount(0);
    await expect(victimRow).toHaveCount(0);
    await expect(rows).toHaveCount(before - 1);
    await detail(page).locator("[data-models-manage]").click();
    await manage.locator(`[data-manage-item="${victim}"] [data-manage-toggle]`).click();
    await manage.getByRole("button", {name: "完成"}).click();
    await expect(victimRow).toBeVisible();

    // 几百个模型的模板：粗品牌默认收起、不渲染行；搜索平铺展开命中项。
    await selectProvider(page, "openrouter");
    await expect(detail(page).locator("[data-model-brand-group]").first()).toBeVisible();
    await expect(detail(page).locator("[data-model-row]")).toHaveCount(0);
    await detail(page).locator("[data-models-search] input, input[data-models-search]").first().fill("claude");
    await expect(detail(page).locator("[data-model-row]").first()).toBeVisible();
    for (const id of await detail(page).locator("[data-model-row]").evaluateAll((items) => items.map((item) => item.getAttribute("data-model-row") ?? ""))) expect(id.toLowerCase()).toContain("claude");

    // 390 宽：服务商与默认模型两个视图都没有横向溢出。
    await page.setViewportSize({width: 390, height: 800});
    const provOverflow = await page.evaluate(() => [document.documentElement, document.querySelector("[data-models-providers-page]")].map((element) => (element === null ? -1 : element.scrollWidth - element.clientWidth)));
    expect(provOverflow).toEqual([0, 0]);
    await switchTab(page, "默认模型");
    await expect(page.locator("[data-models-roles-page]")).toBeVisible();
    const rolesOverflow = await page.evaluate(() => [document.documentElement, document.querySelector("[data-models-roles-page]")].map((element) => (element === null ? -1 : element.scrollWidth - element.clientWidth)));
    expect(rolesOverflow).toEqual([0, 0]);
});

test("验收 6：接上这台电脑上的模型：没说一次能读多少的当场填，开始用只绑主力、选中新接上的这家；另一个点“缺上下文窗口”直接补，补完能启用", async ({page}) => {
    await launch();
    await openModels(page);
    const panel = page.locator("[data-connect-page]");
    await panel.locator("[data-connect-others]").click();
    await panel.locator("[data-connect-provider='local']").click();
    await expect(panel.locator("[data-connect-url]")).toHaveValue("http://localhost:11434/v1");
    await panel.locator("[data-connect-url]").fill(base);
    await panel.locator("[data-connect-submit]").click();
    await expect(panel).toHaveAttribute("data-connect-failure", "window", {timeout: 30_000});
    await expect(panel.locator("[data-connect-submit]")).toBeDisabled();
    await expect(panel.locator("input[data-connect-failure-model], [data-connect-failure-model] input").first()).toHaveValue("story-model-a");
    const connectWindow = panel.locator("input[data-connect-failure-window], [data-connect-failure-window] input").first();
    await connectWindow.fill("很多");
    await expect(panel.locator("[data-connect-submit]")).toBeDisabled();
    await connectWindow.fill("8192");
    await panel.locator("[data-connect-submit]").click();
    await expect(page.locator("[data-connect-page='pick-model']")).toBeVisible({timeout: 30_000});
    await panel.locator("[data-connect-use]").click();

    // 接好：收起“添加服务商”，选中这一家；检查启用的与缺窗口的模型，再切“默认模型”看只选了主力。
    await expect(panel).toHaveCount(0);
    const local = providers(page).first();
    await expect(toggle(local)).toHaveAttribute("aria-expanded", "true");
    await expect(picked(page, "story-model-a")).toBeChecked();
    await expect(picked(page, "story-model-b")).toBeDisabled();

    // 行内入口：点“缺上下文窗口”，编辑对话框打开、焦点在“上下文窗口”；填 8192 保存，能启用了。
    await model(page, "story-model-b").getByRole("button", {name: "缺上下文窗口：story-model-b"}).click();
    const edit = page.locator("[data-model-edit-dialog]");
    const windowField = edit.locator("input[data-field='contextWindow'], [data-field='contextWindow'] input").first();
    await expect(windowField).toBeFocused();
    await windowField.fill("8192");
    await edit.getByRole("button", {name: "保存"}).click();
    await expect(edit).toHaveCount(0);
    await expect(picked(page, "story-model-b")).toBeEnabled();

    await switchTab(page, "默认模型");
    await expect(page.locator("[data-role-row='main'] [data-role-unbound]")).toHaveCount(0);
    await expect(page.locator("[data-role-row] [data-role-unbound]")).toHaveCount(0);
    await expect(page.locator("[data-role-row='prose']")).toContainText("跟主力");
    await expect(page.locator("[data-role-row='plot']")).toContainText("跟主力");
});
