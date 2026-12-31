/**
 * 写完再审修、运行图与写盘失败（docs/specs/writing/pipeline.md 的“窗口里的写作”、docs/specs/workflow/host.md 的“窗口里的运行视图”）在真实
 * Chrome 与生产构建上：样例作品《星瑕》，模型是本机的假端点。直出、停下、换章与逐字核对在 `chapter-write.e2e.ts`。
 */

import {access, chmod, readFile, rename, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";

import {buildParagraphSpans} from "nbook/plugins/writing/shared/hard-gate";

import {newAgentSession, openConversationAt, sendMessage} from "./agent-chat";
import {box, CHAPTER, goChapter, openOutline, pickWay, prose, showOutline, writeButton, writingVenue} from "./support/chapter-writing";
import type {WritingVenue} from "./support/chapter-writing";

test.describe.configure({mode: "serial"});
test.use({viewport: {width: 1440, height: 900}});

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

let venue: WritingVenue;
test.beforeAll(async () => {
    venue = await writingVenue("writing-draft");
});
test.afterAll(async () => {
    await venue.close();
});

let errors: string[] = [];
test.beforeEach(async ({page}) => {
    errors = [];
    page.on("pageerror", (error) => errors.push(`${error.name}: ${error.message}`));
    page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
    });
    await writeFile(join(venue.book, CHAPTER), `${HEAD}星瑕还没有想好。\n`);
    await venue.matches({});
});
test.afterEach(async () => {
    await venue.control("/reset");
    expect(errors).toEqual([]);
});

const run = (page: Page) => page.locator("[data-workflow-run]:visible");

/** 模型的一次结构化答案；工具名是 `nbook.workflow.answer` 发给模型时的写法。 */
const answer = (args: unknown) => ({tool: "nbook__workflow__answer", args});

/** 审校尺按段落编号报问题，编号由正文算出来。 */
const paraOf = (quote: string): string => buildParagraphSpans(V0).find((span) => V0.slice(span.startOffset, span.endOffset).includes(quote))!.paraId;

test.setTimeout(150_000);

test("写完再审修：运行图画出循环，候选稿对照上一稿，留住的原句标出来；收下的是修过的那一稿，章节属性还在", async ({page}) => {
    await openOutline(page, venue);
    const issue = {category: "ai_cliche", severity: "blocker", paraId: paraOf(BLOCKER), quote: BLOCKER, summary: "总结腔，替读者下了结论。", fixInstruction: "换成一个动作。"};
    const keep = {paraId: paraOf(KEEP), quote: KEEP, reason: "声音写得具体"};
    // 按首条消息里的字认是谁来要，先登记的先认：写手的消息里也有承重墙一节，所以先认它的细纲。
    await venue.control("/scriptFor", {text: "## 细纲", replies: [V0]});
    const passed = answer({invariantViolations: [], spanIssues: []});
    await venue.control("/scriptFor", {text: "<SELECTION>", replies: [answer({replacement: FIXED})]});
    await venue.control("/scriptFor", {text: "不可违背承重墙", replies: [passed, passed]});
    await venue.control("/scriptFor", {text: "待审草稿段落", replies: [answer({spanIssues: [issue], keepSpans: [keep]}), answer({spanIssues: [], keepSpans: [keep]})]});
    await pickWay(page, "写完再审修");
    await expect(box(page)).toHaveAttribute("data-phase", "ready", {timeout: 30_000});
    await expect(prose(page)).toContainText(FIXED);
    await expect(prose(page)).not.toContainText(BLOCKER);
    await box(page).locator("[data-chapter-draft-details]").click();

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

    expect(await venue.disk()).toBe(`${HEAD}星瑕还没有想好。\n`);
    await run(page).locator("[data-writing-adopt]").click();
    await expect.poll(() => venue.disk()).toBe(`${HEAD}星瑕还没有想好。\n\n${V0.replace(`这一刻，${BLOCKER}。`, FIXED)}\n`);
});

test("没写进磁盘：稿还在，刷新后再收下写进同一稿；这一章改名以后收下被拒绝，旧路径上不新建", async ({page}) => {
    await openOutline(page, venue);
    const write = async (start: () => Promise<void>): Promise<void> => {
        await venue.reply(V0);
        await start();
        await expect(box(page)).toHaveAttribute("data-phase", "ready");
    };
    const accept = box(page).locator("[data-inline-ai-accept]");
    const folder = join(venue.book, "manuscripts.binder");
    const before = await venue.disk();
    await write(() => pickWay(page, "继续写正文"));
    // 目录只读：服务端的写入真的失败。
    await chmod(folder, 0o555);
    try {
        await accept.click();
        await expect(box(page).getByRole("alert")).toBeVisible();
    } finally {
        await chmod(folder, 0o755);
    }
    expect(await venue.disk()).toBe(before);
    await expect(prose(page)).toContainText("你留着交电费");

    await page.reload();
    await showOutline(page);
    await expect(box(page)).toHaveAttribute("data-phase", "ready");
    await accept.click();
    await expect.poll(() => venue.disk()).toBe(`${before}\n${V0}\n`);
    await expect(box(page)).toHaveCount(0);

    await writeFile(join(venue.book, CHAPTER), before);
    // 剩下的这句上次收下时对过了，不用再对，主按钮直接接着写。
    await write(() => writeButton(page).click());
    const renamed = join(folder, "00003-改过的名字.md");
    await rename(join(venue.book, CHAPTER), renamed);
    try {
        // 旧稿纸上没有这份稿了；从目录打开改过名的这一章，稿在那里等着。
        await expect(box(page)).toHaveCount(0);
        await expect(prose(page)).not.toContainText("你留着交电费");
        await goChapter(page, "3");
        await expect(prose(page)).toContainText("你留着交电费");
        await accept.click();
        await expect(box(page).getByRole("alert")).toContainText("已经改名或删掉");
        expect(await readFile(renamed, "utf8")).toBe(before);
        expect(await access(join(venue.book, CHAPTER)).then(() => "在", () => "不在")).toBe("不在");
    } finally {
        await rename(renamed, join(venue.book, CHAPTER));
    }
});

test("对话里启动的工作流只留两行卡片，点开是同一张运行图", async ({page}) => {
    await openConversationAt(page, venue.server.url);
    await newAgentSession(page);
    const outline = "星瑕把卡推回去，三";
    await venue.control("/script",
        [{tool: "workflow_run", args: {flow: "nbook.writing.fast", input: {chapterId: "2", chapterPath: "manuscripts.binder/00002-用钱说话.md", outline}}}, "已经开始写了。"]);
    await venue.control("/scriptFor", {text: outline, replies: [V0]});
    await sendMessage(page, "帮我起草第二章");
    const card = page.locator("[data-workflow-card]");
    await expect(card).toBeVisible();
    expect((await card.boundingBox())!.height).toBeLessThan(90);
    await expect(card).toContainText("已完成");
    await card.locator("[data-workflow-open]").click();
    await expect(run(page).locator("[data-writing-draft]")).toContainText("你留着交电费");
});
