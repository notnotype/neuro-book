/**
 * 整章起草与审修（docs/specs/writing/pipeline.md 的“窗口里的写作”、docs/specs/workflow/host.md 的“窗口里的运行视图”）在真实 Chrome 与生产构建上：
 * 样例作品《星瑕》，模型是本机的假端点。看真实浏览器与真实服务端接起来才看得到的：入口在哪、胶囊浮在稿面上缘、边写边出、运行图跟着走、
 * 采用写进磁盘并留住章节属性，以及对话里的工作流卡片打开同一张图。
 */

import {execFile, spawn} from "node:child_process";
import {access, chmod, mkdir, readFile, rename, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {promisify} from "node:util";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {localModelSettings} from "nbook/plugins/agent/testing/endpoint";
import {buildParagraphSpans} from "nbook/plugins/writing/shared/hard-gate";

import {newAgentSession, openConversationAt, sendMessage} from "./agent-chat";
import {PACKAGE_ROOT, startProductServer, track} from "./fixtures";
import type {ProcessHandle, ProductServer} from "./fixtures";

test.describe.configure({mode: "serial"});
test.use({viewport: {width: 1440, height: 900}});

const CHAPTER = "manuscripts.binder/00002-用钱说话.md";
const HEAD = "---\nstatus: draft\n---\n\n";
const V0 = [
    "星瑕把那张卡推回桌子中间，卡面朝下。",
    "窗外的雨停了，楼下有人在收伞，伞骨磕在台阶上，一声一声。",
    "这一刻，她终于明白了金钱与尊严之间那种难以言喻的重量。",
    "“我不要。”她说，“你留着交电费。”",
].join("\n\n");
const BLOCKER = "她终于明白了金钱与尊严之间那种难以言喻的重量";
const KEEP = "伞骨磕在台阶上，一声一声";
const FIXED = "她用指甲把卡边翘起的一角压平，压了两次才平。";

let tmp = "";
let book = "";
let endpoint: ProcessHandle & {readonly control: string; readonly child: ReturnType<typeof spawn>};
let server: ProductServer;

const control = async (path: string, body: unknown = {}): Promise<unknown> => (await fetch(`${endpoint.control}${path}`, {method: "POST", body: JSON.stringify(body)})).json();
const disk = (): Promise<string> => readFile(join(book, CHAPTER), "utf8");

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "writing-draft");
    book = join(tmp, "Book");
    const stateRoot = join(tmp, "state");
    const {stdout} = await promisify(execFile)("bun", [join("scripts", "canon-sample.ts"), "--plot", book], {cwd: PACKAGE_ROOT});
    const {projectId} = JSON.parse(stdout) as {projectId: string};
    await writeFile(join(book, CHAPTER), `${HEAD}星瑕还没有想好。\n`);
    const child = spawn("bun", [join("e2e", "support", "agent-endpoint.ts")], {cwd: PACKAGE_ROOT, stdio: ["pipe", "pipe", "pipe"]});
    const handle = track(child);
    const [, baseUrl, controlUrl] = await handle.waitFor(/READY (\S+) (\S+)/u);
    endpoint = {...handle, control: controlUrl!, child};
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id: projectId, name: "book", path: book}]}));
    await writeFile(join(stateRoot, "settings.json"), JSON.stringify({...localModelSettings(baseUrl!), "nbook.onboarding/aiAssist": "light"}));
    server = await startProductServer(stateRoot);
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    endpoint.child.stdin?.end();
    await endpoint.exit;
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
test.afterEach(async () => {
    await control("/reset");
    expect(errors).toEqual([]);
});

const capsule = (page: Page) => page.locator("[data-writing-capsule]");
const run = (page: Page) => page.locator("[data-workflow-run]");

async function openChapter(page: Page): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await page.locator("[data-workbench-shell]").getByText("用钱说话").first().click();
    await expect(page.locator("[data-editor-prose]:visible").first()).toContainText("星瑕");
}

/** 从标题栏的“更多”菜单打开窗口，填好大纲开始写。 */
async function start(page: Page, outline: string, tier: "直出初稿" | "写完再审修"): Promise<void> {
    await page.locator("[data-editor-group-head-active] [data-editor-title-actions]").getByRole("button", {name: "更多"}).click();
    await page.getByRole("menuitem", {name: "写这一章"}).click();
    const dialog = page.locator("[data-writing-start]");
    await dialog.getByRole("textbox").first().fill(outline);
    await dialog.getByRole("radio", {name: tier}).click();
    await dialog.getByRole("button", {name: "开始写"}).click();
    await expect(dialog).toHaveCount(0);
}

/** 模型的一次结构化答案；工具名是 `nbook.workflow.answer` 发给模型时的写法。 */
const answer = (args: unknown) => ({tool: "nbook__workflow__answer", args});

/** 审校尺按段落编号报问题，编号由正文算出来。 */
const paraOf = (quote: string): string => buildParagraphSpans(V0).find((span) => V0.slice(span.startOffset, span.endOffset).includes(quote))!.paraId;

test("安静时稿面上没有多余的东西；直出一稿：胶囊浮出来、边写边出，采用前正文不动，采用后章节属性还在", async ({page}) => {
    await openChapter(page);
    await expect(capsule(page)).toHaveCount(0);

    const outline = "星瑕把卡推回去，一";
    await control("/holdFor", {text: outline});
    await control("/scriptFor", {text: outline, replies: [{chunks: [V0.slice(0, 20), V0.slice(20)]}]});
    await start(page, outline, "直出初稿");
    await expect(capsule(page)).toHaveAttribute("data-state", "running");
    // 胶囊浮在正文上缘的留白里，不推正文。
    const [edge, prose] = await Promise.all([capsule(page).boundingBox(), page.locator("[data-editor-prose]:visible").first().boundingBox()]);
    expect(edge!.y + edge!.height).toBeLessThan(prose!.y + 64);

    await control("/holdFor/release", {text: outline});
    await expect(capsule(page)).toHaveAttribute("data-state", "completed");
    expect(await disk()).toBe(`${HEAD}星瑕还没有想好。\n`);
    await capsule(page).locator("[data-writing-view]").click();
    // 一步的流程只留一行，图不占地方。
    await expect(run(page).locator("[data-writing-draft]")).toContainText("你留着交电费");
    await expect(run(page).locator("[data-workflow-graph]")).toHaveCount(0);

    await run(page).locator("[data-writing-adopt]").click();
    await expect.poll(disk).toContain("你留着交电费");
    expect((await disk()).startsWith(HEAD.trimEnd())).toBe(true);
    await expect(page.locator("[data-editor-prose]:visible").first()).toContainText("你留着交电费");
    await expect(capsule(page)).toHaveCount(0);
});

test("写完再审修：运行图画出循环，候选稿对照上一稿，留住的原句标出来；正文改过再采用要先问", async ({page}) => {
    await openChapter(page);
    const outline = "星瑕把卡推回去，二";
    const issue = {category: "ai_cliche", severity: "blocker", paraId: paraOf(BLOCKER), quote: BLOCKER, summary: "总结腔，替读者下了结论。", fixInstruction: "换成一个动作。"};
    const keep = {paraId: paraOf(KEEP), quote: KEEP, reason: "声音写得具体"};
    // 按首条消息里的字认是谁来要，先登记的先认：写手的消息里也有承重墙一节，所以先认它的细纲。
    await control("/scriptFor", {text: "## 细纲", replies: [V0]});
    const passed = answer({invariantViolations: [], spanIssues: []});
    await control("/scriptFor", {text: "<SELECTION>", replies: [answer({replacement: FIXED})]});
    await control("/scriptFor", {text: "不可违背承重墙", replies: [passed, passed]});
    await control("/scriptFor", {text: "待审草稿段落", replies: [answer({spanIssues: [issue], keepSpans: [keep]}), answer({spanIssues: [], keepSpans: [keep]})]});
    await start(page, outline, "写完再审修");
    await expect(capsule(page)).toHaveAttribute("data-state", "completed", {timeout: 30_000});
    await capsule(page).locator("[data-writing-view]").click();

    await expect(run(page).locator("[data-workflow-graph]")).toBeVisible();
    await expect(run(page).locator("[data-workflow-graph]")).toContainText("局部修补");
    const draft = run(page).locator("[data-writing-draft]");
    await expect(draft).toHaveAttribute("data-version", "v1");
    await expect(draft.locator("del").first()).toBeVisible();
    await expect(draft).toContainText(FIXED);
    await expect(draft.locator(".draft__keep")).toContainText(KEEP);

    // 点一个节点看得到它做了什么；时间线与图共用选中。
    await run(page).locator("[data-workflow-graph]").getByRole("button", {name: /局部修补/u}).first().click();
    await expect(run(page).locator("[data-workflow-inspector]")).toContainText("局部修补");
    await run(page).getByRole("radio", {name: "耗时时间线"}).click();
    await expect(run(page).locator("[data-workflow-inspector]")).toContainText("局部修补");
    await page.keyboard.press("Escape");

    // 作者这时在正文里又写了一句：采用前先问，取消什么也不动。
    const before = await disk();
    await page.locator("[data-editor-prose]:visible").first().click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("作者自己加的一句。");
    await run(page).locator("[data-writing-adopt]").click();
    const ask = page.getByRole("alertdialog");
    await expect(ask).toContainText("换掉这一章现在的正文");
    expect(await disk()).toContain("作者自己加的一句");
    await ask.getByRole("button", {name: "取消"}).click();
    expect(await disk()).toContain(before.trimEnd());
    await run(page).locator("[data-writing-adopt]").click();
    await ask.getByRole("button", {name: "换成这一稿"}).click();
    await expect.poll(disk).toContain(FIXED);
    expect(await disk()).not.toContain("作者自己加的一句");
});

test("选定了却没写进磁盘：刷新后胶囊与“采用”还在，接着写进同一稿；这一章改名以后采用被拒绝，旧路径上不新建", async ({page}) => {
    await openChapter(page);
    const draft = async (outline: string): Promise<void> => {
        await control("/scriptFor", {text: outline, replies: [V0]});
        await start(page, outline, "直出初稿");
        await expect(capsule(page)).toHaveAttribute("data-state", "completed");
        await capsule(page).locator("[data-writing-view]").click();
        await expect(run(page).locator("[data-writing-draft]")).toContainText("你留着交电费");
    };
    const adopt = run(page).locator("[data-writing-adopt]");
    const failure = run(page).locator("[data-writing-failure]");
    const folder = join(book, "manuscripts.binder");
    await draft("星瑕把卡推回去，四");
    const before = await disk();
    // 目录只读：服务端的写入真的失败，选定已经落库。
    await chmod(folder, 0o555);
    try {
        await adopt.click();
        await expect(failure).toBeVisible();
    } finally {
        await chmod(folder, 0o755);
    }
    expect(await disk()).toBe(before);

    await openChapter(page);
    await expect(capsule(page)).toBeVisible();
    await capsule(page).locator("[data-writing-view]").click();
    await expect(adopt).toHaveText("采用当前稿");
    await adopt.click();
    // 重载后已经不知道开写时正文是什么样：先问。
    await page.getByRole("alertdialog").getByRole("button", {name: "换成这一稿"}).click();
    await expect.poll(disk).toContain("你留着交电费");
    await expect(adopt).toHaveText("已采用");
    await expect(capsule(page)).toHaveCount(0);

    await draft("星瑕把卡推回去，五");
    const renamed = join(folder, "00002-改过的名字.md");
    await rename(join(book, CHAPTER), renamed);
    try {
        await adopt.click();
        await expect(failure).toContainText("已经改名或删掉");
        await expect(adopt).toHaveText("采用当前稿");
        expect(await access(join(book, CHAPTER)).then(() => "在", () => "不在")).toBe("不在");
    } finally {
        await rename(renamed, join(book, CHAPTER));
    }
});

test("对话里启动的工作流只留两行卡片，点开是同一张运行图", async ({page}) => {
    await openConversationAt(page, server.url);
    await newAgentSession(page);
    const outline = "星瑕把卡推回去，三";
    await control("/script",
        [{tool: "workflow_run", args: {flow: "nbook.writing.fast", input: {chapterId: "3", chapterPath: "manuscripts.binder/00003-第三章.md", outline}}}, "已经开始写了。"]);
    await control("/scriptFor", {text: outline, replies: [V0]});
    await sendMessage(page, "帮我起草第三章");
    const card = page.locator("[data-workflow-card]");
    await expect(card).toBeVisible();
    expect((await card.boundingBox())!.height).toBeLessThan(90);
    await expect(card).toContainText("已完成");
    await card.locator("[data-workflow-open]").click();
    await expect(run(page).locator("[data-writing-draft]")).toContainText("你留着交电费");
});
