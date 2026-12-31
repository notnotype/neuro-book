/**
 * 从细纲写出正文的整条路（docs/specs/writing/pipeline.md 输出 13 到 21、docs/specs/workbench/inline-ai.md 的“整章的稿”、docs/specs/plot/
 * author-ui.md 输出 40）：真实 Chrome、生产构建、真实的服务端与磁盘，模型是本机的假端点。每一步都核对磁盘上的全文：收下以前一字不变，收下
 * 以后正好多出那一稿，不丢、不重、不错位。
 */

import {writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";

import {enterIdeMode} from "./fixtures";
import {BEAT, box, CARD, CHAPTER, goChapter, openOutline, paper, PARENTS, progress, prose, selectParagraph, showOutline, writeButton, writeMore, writingVenue, writtenBeats} from "./support/chapter-writing";
import type {WritingVenue} from "./support/chapter-writing";

test.use({viewport: {width: 1440, height: 900}});

const PARTS = ["星瑾推开自己房间的门，", "灯没开。", "\n\n窗台上坐着一只魔偶，", "脸朝着她。", "\n\n星瑕说起爸妈的下落，把卡递过去，又被星瑾推了回来。"] as const;
const DRAFT = PARTS.join("");
/** 凑一份长稿的第几段：每段的字都打散，复读的稿会被硬门拦下。 */
const WORDS = "旧伞纸箱魔偶牛奶钥匙课本灯火窗帘走廊雨声指尖门缝影子脚步薄荷纽扣外套地板水管台阶夜风杯沿书脊衣角墙灰";
const filler = (index: number): string => {
    let seed = index + 1;
    return `${Array.from({length: 44}, () => WORDS[(seed = (seed * 48271) % 2147483647) % WORDS.length]).join("")}。`;
};
const LINES = ["星瑾推开自己房间的门，灯没开。", "窗台上坐着一只魔偶，脸朝着她。", "星瑕说起爸妈的下落，把卡递过去，又被星瑾推了回来。"];
/** 三条节拍各写在哪一句；最后一句里写了两条。 */
const SENTENCES = {[BEAT]: "窗台上坐着一只魔偶，", [PARENTS]: LINES[2]!, [CARD]: LINES[2]!};

let venue: WritingVenue;
test.beforeAll(async () => {
    venue = await writingVenue("chapter-write");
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
    await writeFile(join(venue.book, CHAPTER), "");
    await venue.matches(SENTENCES);
});
test.afterEach(async () => {
    await venue.control("/reset");
    expect(errors).toEqual([]);
});

/** 三条都写到了。前面的用例写过一字不差的几句，稿子一回来节拍就跟着标上，轮到对的时候已经没有新对上的：两种说法都对。 */
const allWritten = (page: Page) => expect(progress(page)).toHaveAttribute("data-cheat-write", /^(?:matched|done)$/u);
const accept = (page: Page) => box(page).locator("[data-inline-ai-accept]");
const ready = (page: Page) => expect(box(page)).toHaveAttribute("data-phase", "ready");
const failure = (page: Page) => box(page).getByRole("alert");
/** 收下以后框没了、换成撤回条。 */
const taken = (page: Page) => expect(box(page)).toHaveCount(0);

/** 冷启动、几次刷新与切换都在一条里，机器忙时一分钟不够。 */
test.setTimeout(150_000);

test("空章：写的字直接出现在稿纸上，换章、刷新、切禅模式与 IDE 回来都接得上；收下以前磁盘不变，收下以后正好是这一稿，一步撤回", async ({page}) => {
    await openOutline(page, venue);
    await expect(writeButton(page)).toHaveText("写正文");
    await venue.reply({chunks: PARTS, pause: {after: 3, name: "半路"}});
    await writeButton(page).click();

    const half = [LINES[0]!, "窗台上坐着一只魔偶，"];
    const sees = (lines: readonly string[]): Promise<void> => expect.poll(() => paper(page)).toEqual(lines);
    await sees(half);
    await expect(progress(page)).toHaveAttribute("data-cheat-write", "writing");
    await expect(writeButton(page)).toHaveCount(0);
    expect(await venue.disk()).toBe("");

    await goChapter(page, "1");
    await expect(prose(page)).toContainText("锅里的蛋煎得有点焦");
    await expect(box(page)).toHaveCount(0);
    expect((await paper(page)).join("")).not.toContain("窗台上坐着");
    await goChapter(page, "3");
    await sees(half);

    await page.reload();
    // 开着哪个标签过一会儿才存下，刷新得快时停在上一个：稿跟着章，点回来就接上。
    await goChapter(page, "3");
    await sees(half);
    await showOutline(page);
    await expect(progress(page)).toHaveAttribute("data-cheat-write", "writing");
    await page.keyboard.press("F9");
    await expect(page.locator("[data-zen-bar]")).toBeVisible();
    await sees(half);
    await expect(box(page)).toBeVisible();
    await page.keyboard.press("F9");
    await expect(page.locator("[data-zen-bar]")).toBeHidden();
    await enterIdeMode(page);
    await sees(half);
    await page.locator('[data-titlebar-mode-switch] [data-value="scene"]').click();
    await sees(half);
    expect(await venue.disk()).toBe("");

    await venue.control("/resume", {name: "半路"});
    await ready(page);
    await sees(LINES);
    expect(await venue.disk()).toBe("");
    await accept(page).click();
    await taken(page);
    await expect.poll(() => venue.disk()).toBe(`${DRAFT}\n`);
    await sees(LINES);
    await showOutline(page);
    await expect(writeButton(page)).toHaveCount(0);
    await expect(progress(page)).toHaveAttribute("data-cheat-write", "matched");

    // 一步退回空章，按钮回到“写正文”；再重做，仍是一份。
    await prose(page).press("Control+z");
    await sees([]);
    await page.keyboard.press("Control+s");
    await expect.poll(async () => (await venue.disk()).trim()).toBe("");
    await expect(writeButton(page)).toHaveText("写正文");
    await expect(writtenBeats(page)).toHaveCount(0);
    await prose(page).press("Control+Shift+z");
    await page.keyboard.press("Control+s");
    await expect.poll(() => venue.disk()).toBe(`${DRAFT}\n`);
    await sees(LINES);
    await expect(progress(page)).toHaveAttribute("data-cheat-write", "matched");
});

test("收下整稿以后删掉结尾：那几条节拍回到未写，还能接着写，交给写手的只有剩下的", async ({page}) => {
    await openOutline(page, venue);
    await venue.reply(DRAFT);
    await writeButton(page).click();
    await ready(page);
    await accept(page).click();
    await allWritten(page);
    await expect(writtenBeats(page)).toHaveCount(3);

    await selectParagraph(page, prose(page).locator("p").last());
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Control+s");
    await expect.poll(async () => (await venue.disk()).trim()).toBe(LINES.slice(0, 2).join("\n\n"));
    await expect(writtenBeats(page)).toHaveCount(1);
    await expect(writeButton(page)).toHaveText("继续写正文");
    const before = (await venue.asked()).length;
    await venue.reply(LINES[2]);
    await writeButton(page).click();
    await ready(page);
    const asked = (await venue.asked())[before]!;
    expect(asked).toContain(PARENTS);
    expect(asked).toContain(CARD);
    expect(asked).not.toContain(BEAT);
    await accept(page).click();
    await expect.poll(async () => (await venue.disk()).trim()).toBe(DRAFT);
    await allWritten(page);
});

test("停在半截也能收下，“继续写正文”从断的那句接着写，拼起来一字不差", async ({page}) => {
    await openOutline(page, venue);
    await venue.reply({chunks: PARTS, pause: {after: 3, name: "停"}});
    await writeButton(page).click();
    await expect.poll(() => paper(page)).toEqual([LINES[0], "窗台上坐着一只魔偶，"]);
    await box(page).locator("[data-inline-ai-stop]").click();
    await ready(page);
    await expect(box(page).locator("[data-inline-ai-cut]")).toBeVisible();
    expect(await venue.disk()).toBe("");
    await accept(page).click();
    await expect.poll(() => venue.disk()).toBe(`${PARTS.slice(0, 3).join("")}\n`);

    await expect(writeButton(page)).toHaveText("继续写正文");
    const before = (await venue.asked()).length;
    await venue.reply({chunks: PARTS.slice(3)});
    await writeButton(page).click();
    await ready(page);
    await expect.poll(() => paper(page)).toEqual(LINES);
    const asked = (await venue.asked())[before]!;
    expect(asked).toContain("窗台上坐着一只魔偶，");
    // 半截里已经写到的那条不再交给写手，没写到的两条都在。
    expect(asked).not.toContain(BEAT);
    expect(asked).toContain(PARENTS);
    expect(asked).toContain(CARD);
    await accept(page).click();
    await expect.poll(() => venue.disk()).toBe(`${DRAFT}\n`);
    await taken(page);
    await allWritten(page);
});

test("作者自己写过一部分、写的时候又打了字、收下之前文件在别处也改了：都还在，新稿接在最后", async ({page}) => {
    const own = "作者自己写的开头。\n";
    await writeFile(join(venue.book, CHAPTER), own);
    await openOutline(page, venue);
    const before = (await venue.asked()).length;
    await venue.reply({chunks: PARTS, pause: {after: 2, name: "打字"}});
    await writeMore(page);
    await expect.poll(() => paper(page)).toEqual(["作者自己写的开头。", LINES[0]]);
    expect((await venue.asked())[before]).toContain("作者自己写的开头。");
    await prose(page).locator("p").first().click();
    await page.keyboard.press("End");
    await page.keyboard.type("又添了一句。");
    await expect.poll(() => paper(page)).toEqual(["作者自己写的开头。又添了一句。", LINES[0]]);
    await venue.control("/resume", {name: "打字"});
    await ready(page);
    await accept(page).click();
    await expect.poll(() => venue.disk()).toBe(`作者自己写的开头。又添了一句。\n\n${DRAFT}\n`);
    await expect.poll(() => paper(page)).toEqual(["作者自己写的开头。又添了一句。", ...LINES]);
    // 撤回只退掉新稿，作者打的那句还在。
    await prose(page).press("Control+z");
    await page.keyboard.press("Control+s");
    await expect.poll(() => venue.disk()).toBe("作者自己写的开头。又添了一句。\n");

    await venue.reply(DRAFT);
    await writeButton(page).click();
    await ready(page);
    await writeFile(join(venue.book, CHAPTER), "在别处改过的开头。\n");
    await expect.poll(() => paper(page)).toEqual(["在别处改过的开头。", ...LINES]);
    await accept(page).click();
    await expect.poll(() => venue.disk()).toBe(`在别处改过的开头。\n\n${DRAFT}\n`);
});

test("写长了：正在写的那一行一直露在框上面；滚开以后收下、退回的第一下只滚回来，第二下才写进去", async ({page}) => {
    const own = Array.from({length: 24}, (_, index) => `第${String(index + 1)}段，作者自己写的，占一行。`).join("\n\n");
    await writeFile(join(venue.book, CHAPTER), `${own}\n`);
    await openOutline(page, venue);
    const long = Array.from({length: 24}, (_, index) => filler(index));
    await venue.reply({chunks: long.map((text, index) => (index === 0 ? text : `\n\n${text}`)), pause: {after: 12, name: "一半"}});
    await writeMore(page);
    const caret = prose(page).locator(".nb-inline-draft-caret");
    /** 正在写的那一行的底边到框的上边。 */
    const clear = async (): Promise<number> => (await box(page).boundingBox())!.y - await caret.evaluate((element) => element.getBoundingClientRect().bottom);
    await expect.poll(async () => (await paper(page)).at(-1)).toBe(long[11]);
    expect(await clear()).toBeGreaterThan(0);
    await venue.control("/resume", {name: "一半"});
    await ready(page);
    await expect.poll(async () => (await paper(page)).at(-1)).toBe(long[23]);

    const drawn = page.locator(".nb-inline-draft-added:visible");
    const scroller = page.locator("[data-editor-control=\"markdown\"]:visible").first();
    const top = (): Promise<void> => scroller.evaluate((element) => element.scrollTo({top: 0, behavior: "instant"}));
    await top();
    await expect(drawn.first()).not.toBeInViewport();
    await box(page).locator("[data-inline-ai-reject]").click();
    await expect(drawn.first()).toBeInViewport();
    await expect(box(page)).toBeVisible();
    await top();
    await expect(drawn.first()).not.toBeInViewport();
    await accept(page).click();
    await expect(drawn.first()).toBeInViewport();
    expect(await venue.disk()).toBe(`${own}\n`);
    await accept(page).click();
    await expect.poll(() => venue.disk()).toBe(`${own}\n\n${long.join("\n\n")}\n`);
});

test("退回：正文一字不变，刷新也不再出现；换一版以后能翻回上一版，收下的是正看着的那一版", async ({page}) => {
    await openOutline(page, venue);
    await venue.reply(DRAFT);
    await writeButton(page).click();
    await ready(page);
    await box(page).locator("[data-inline-ai-reject]").click();
    await taken(page);
    await expect.poll(() => paper(page)).toEqual([]);
    expect(await venue.disk()).toBe("");
    await page.reload();
    await showOutline(page);
    await expect(writeButton(page)).toHaveText("写正文");
    await expect(box(page)).toHaveCount(0);

    await venue.reply(DRAFT, "另一版只有这一句。");
    await writeButton(page).click();
    await ready(page);
    await box(page).locator("[data-inline-ai-again]").click();
    await expect.poll(() => paper(page)).toEqual(["另一版只有这一句。"]);
    await expect(box(page).locator("[data-inline-ai-version]")).toHaveText("2/2");
    await box(page).getByRole("button", {name: "上一版"}).click();
    await expect.poll(() => paper(page)).toEqual(LINES);
    await accept(page).click();
    await expect.poll(() => venue.disk()).toBe(`${DRAFT}\n`);
    await taken(page);
});

test("没额度、写出来不成样子、写到一半断了：原因和下一步都在稿纸底部，再试一次能写成，磁盘上没有多余的字", async ({page}) => {
    await openOutline(page, venue);
    // 端点交回的错误码浏览器不经手，服务端的调用失败不进控制台。
    await venue.reply({status: 402});
    await writeButton(page).click();
    await expect(failure(page)).toContainText("额度用完了");
    await expect(failure(page).getByRole("button")).toBeVisible();
    await expect(progress(page)).toHaveAttribute("data-cheat-write", "failed");
    expect(await venue.disk()).toBe("");

    await venue.reply({chunks: [PARTS[0], PARTS[1], "没说完"], pause: {after: 2, name: "断"}, broken: true});
    await box(page).locator("[data-inline-ai-write]").click();
    await expect.poll(() => paper(page)).toEqual([LINES[0]]);
    await venue.control("/resume", {name: "断"});
    await ready(page);
    await expect(failure(page)).toContainText("连不上模型服务");
    await expect.poll(() => paper(page)).toEqual([LINES[0]]);
    await expect(accept(page)).toBeEnabled();
    expect(await venue.disk()).toBe("");

    // 再试一次又没写成：前面写好的半截还在，刷新也在，收得下。
    await venue.reply({status: 402});
    await box(page).locator("[data-inline-ai-again]").click();
    await expect(failure(page)).toContainText("额度用完了");
    await expect.poll(() => paper(page)).toEqual([LINES[0]]);
    await page.reload();
    await expect(failure(page)).toContainText("额度用完了");
    await expect.poll(() => paper(page)).toEqual([LINES[0]]);
    await accept(page).click();
    await expect.poll(venue.disk).toBe(`${LINES[0]!}\n`);
    await taken(page);

    await writeFile(join(venue.book, CHAPTER), "");
    await showOutline(page);
    await venue.reply(DRAFT);
    await writeButton(page).click();
    await expect.poll(() => paper(page)).toEqual(LINES);
    await ready(page);
    await expect(failure(page)).toHaveCount(0);
    await accept(page).click();
    await expect.poll(() => venue.disk()).toBe(`${DRAFT}\n`);
    await taken(page);
});

test("点了收下马上接着打字：字和稿都在，稿只有一份，不弹磁盘冲突", async ({page}) => {
    const own = "作者自己写的开头。\n";
    await writeFile(join(venue.book, CHAPTER), own);
    await openOutline(page, venue);
    // 打得快、打得慢：稿写进来的那一刻落在头几个字里、中间，或整句之后。
    for (const delay of [8, 35, 100]) {
        await writeFile(join(venue.book, CHAPTER), own);
        await expect.poll(() => paper(page)).toEqual(["作者自己写的开头。"]);
        await venue.reply(DRAFT);
        await writeButton(page).click();
        await ready(page);
        await expect.poll(() => paper(page)).toEqual(["作者自己写的开头。", ...LINES]);
        await prose(page).locator("p").first().click();
        await page.keyboard.press("End");
        // 点击不挪走光标，下一刻就打字。
        await accept(page).evaluate((element: HTMLElement) => element.click());
        await page.keyboard.type("接着打的一二三四五六七。", {delay});
        const all = (await paper(page)).join("");
        expect(all).toContain("一二三四五六七。");
        await taken(page);
        await page.keyboard.press("Control+s");
        // 打在稿写进来之前的在它前面，之后的在它后面；一个字不少、稿只有一份。
        await expect.poll(async () => (await venue.disk()).split(DRAFT).length).toBe(2);
        await expect.poll(async () => [...(await venue.disk()).replace(DRAFT, "").replace("作者自己写的开头。", "").replace(/\s/gu, "")].sort().join("")).toBe([..."接着打的一二三四五六七。"].sort().join(""));
        await expect(page.locator('[data-editor-group-active] [role="alert"]').filter({hasText: /\S/u})).toHaveCount(0);
    }
});

test("行内改稿还没定时写整章：看得到正在写、停得下来；定完那一处，整章的框回来，照样收得下", async ({page}) => {
    await writeFile(join(venue.book, CHAPTER), "作者自己写的开头。\n");
    await openOutline(page, venue);
    await prose(page).locator("p").first().click();
    await page.keyboard.press("Control+j");
    const inline = page.locator(".markdown-inline-ai__card:visible");
    await expect(inline).toBeVisible();
    await venue.reply({chunks: PARTS, pause: {after: 2, name: "条"}});
    await writeButton(page).click();
    const strip = page.locator("[data-chapter-draft-strip]:visible");
    await expect(strip).toContainText("正在写整章");
    await expect(box(page)).toHaveCount(0);
    // 两样叠不到一起。
    await expect.poll(async () => (await strip.locator("> *").boundingBox())!.y - await inline.evaluate((element) => element.getBoundingClientRect().bottom)).toBeGreaterThan(0);
    await expect.poll(() => paper(page)).toContain(LINES[0]);
    await strip.locator("[data-chapter-draft-strip-stop]").click();
    await expect(strip).toContainText("先定好这一处");
    await inline.locator("textarea").press("Escape");
    await ready(page);
    await expect(strip).toHaveCount(0);
    await accept(page).click();
    await expect.poll(venue.disk).toBe(`作者自己写的开头。\n\n${LINES[0]!}\n`);
});

test("窗口 900 宽：“本章剧情”照样开在右边，从那里写得了正文", async ({page}) => {
    await page.setViewportSize({width: 900, height: 900});
    await openOutline(page, venue);
    await venue.reply(DRAFT);
    await writeButton(page).click();
    await ready(page);
    await accept(page).click();
    await expect.poll(venue.disk).toBe(`${DRAFT}\n`);
});

test("去写别的章：写好了有一条能点回来的通知；从稿纸点到运行图，在那里收下，稿纸同时收下，只写进一次", async ({page}) => {
    await openOutline(page, venue);
    await venue.reply({chunks: PARTS, pause: {after: 2, name: "别处"}});
    await writeButton(page).click();
    await expect.poll(() => paper(page)).toEqual([LINES[0]]);
    await goChapter(page, "1");
    await expect(box(page)).toHaveCount(0);
    await venue.control("/resume", {name: "别处"});
    const notice = page.locator("[data-notification-stack] [role='status']").filter({hasText: "正文写好了"});
    await notice.getByRole("button", {name: "去看"}).click();
    await expect.poll(() => paper(page)).toEqual(LINES);
    expect(await venue.disk()).toBe("");

    await box(page).locator("[data-chapter-draft-details]").click();
    const run = page.locator("[data-workflow-run]:visible");
    await expect(run.locator("[data-writing-draft]")).toContainText("脸朝着她");
    // 停在运行图上，细纲页照样知道这一章有稿在等，不再给“写正文”。
    await expect(progress(page)).toHaveAttribute("data-cheat-write", "ready");
    await expect(writeButton(page)).toHaveCount(0);
    await run.locator("[data-writing-adopt]").click();
    await expect.poll(() => venue.disk()).toBe(`${DRAFT}\n`);
    await expect(run.locator("[data-writing-adopt]")).toHaveText("已收下");
    await goChapter(page, "3");
    await taken(page);
    await expect.poll(() => paper(page)).toEqual(LINES);
    await allWritten(page);
    expect(await venue.disk()).toBe(`${DRAFT}\n`);
});

// 排在最后：它把第 3 章从目录里删掉了。
test("写的时候删掉这一章：写完说清楚已经删了，带去看稿、能复制，不在原处新建文件", async ({page, context}) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openOutline(page, venue);
    await venue.reply({chunks: PARTS, pause: {after: 2, name: "删章"}});
    await writeButton(page).click();
    await expect.poll(() => paper(page)).toEqual([LINES[0]]);
    await page.locator('[data-chapters-view] [data-chapter="3"]').click({button: "right"});
    await page.getByRole("menuitem", {name: /删除/u}).click();
    await page.getByRole("alertdialog").getByRole("button", {name: "删除", exact: true}).click();
    await expect.poll(() => venue.disk().catch(() => "没有")).toBe("没有");
    await expect(box(page)).toHaveCount(0);
    await venue.control("/resume", {name: "删章"});
    const notices = page.locator("[data-notification-stack] [role='status'], [data-notification-stack] [role='alert']");
    const gone = notices.filter({hasText: "这一章已经删了，写好的稿还能复制出来"});
    await expect(gone).toBeVisible();
    await expect(page.locator("[data-notification-stack]").getByRole("button", {name: "去看"})).toHaveCount(0);
    await gone.getByRole("button", {name: "看稿"}).click();
    const run = page.locator("[data-workflow-run]:visible");
    await expect(run.locator("[data-writing-draft]")).toContainText("脸朝着她");
    await run.locator("[data-writing-copy]").click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain(LINES[2]!);
    expect(await venue.disk().catch(() => "没有")).toBe("没有");
});
