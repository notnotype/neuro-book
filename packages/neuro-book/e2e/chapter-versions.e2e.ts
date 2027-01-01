/**
 * “稿子”页（docs/specs/plot/author-ui.md 输出 41）：写几版、翻看、照这版改、用一版、手改以后换另一版、撤回；右边收着、禅模式里怎么知道写好了。真实
 * Chrome、生产构建、真实的服务端与磁盘，模型是本机的假端点。看别的版只是看：每翻一下都核对磁盘。
 */

import {writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";

import {BEAT, CHAPTER, cheat, goChapter, live, notice, openBeats, paper, progress, prose, proseTab, ready, selectParagraph, sheet, showBeats, showProse, taken, useButton, versions, writeButton, writeMore, writingVenue} from "./support/chapter-writing";
import type {WritingVenue} from "./support/chapter-writing";

test.use({viewport: {width: 1440, height: 900}});
test.setTimeout(150_000);

// 两版都写得够长：不到四十个字的，作者自己也写得出一样的，换的时候会先问（docs/specs/writing/pipeline.md 输出 16）。
const FIRST = ["星瑾推开自己房间的门，灯没开，走廊的光只照进来窄窄的一条。", "窗台上坐着一只魔偶，脸朝着她，裙摆上别着一枚她没见过的纽扣。"];
const SECOND = ["门推开一条缝，屋里黑着，闻得到雨水和旧木头的味道。", "魔偶坐在窗台上，像是等了很久，影子一直拖到她的脚边。", "星瑾没有进去。"];
const text = (lines: readonly string[]): string => `${lines.join("\n\n")}\n`;

let venue: WritingVenue;
test.beforeAll(async () => {
    venue = await writingVenue("chapter-versions");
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
    await venue.matches({});
});
test.afterEach(async () => {
    await venue.control("/reset");
    expect(errors).toEqual([]);
});

const sees = (page: Page, lines: readonly string[]): Promise<void> => expect.poll(() => paper(page)).toEqual(lines);
const row = (page: Page, no: number) => sheet(page).locator(`[data-prose-version="${String(no)}"]`);
const ask = (page: Page) => page.getByRole("alertdialog");
/** 屏上只有一个实心的主按钮。 */
const onePrimary = (page: Page): Promise<void> => expect(page.locator(".cp-dock__go--main:visible")).toHaveCount(1);

// 排在最前：别的用例写过以后，这一章就不再是“一版都没有”。
test("头一版就没写出来：整张卡说为什么，交代的那句还留着；回节拍时放回“交代”里，不用重写", async ({page}) => {
    await openBeats(page, venue);
    await expect(proseTab(page)).toHaveCount(0);
    await cheat(page).locator("[data-cheat-prewrite]").click();
    await page.locator("[data-prewrite-text]").fill("从她推门写起");
    // 常用说法只填进去，不直接开写。
    await page.locator('[data-prewrite-phrase="short"]').click();
    await expect(page.locator("[data-prewrite-text]")).toHaveValue("从她推门写起，写短些，多留白");
    await venue.reply({status: 402});
    await page.locator("[data-prewrite-text]").press("Enter");
    await expect(notice(page)).toHaveAttribute("data-prose-notice", "first");
    await expect(notice(page)).toContainText("额度用完了");
    await expect(notice(page)).toContainText("从她推门写起，写短些，多留白");
    expect(await venue.disk()).toBe("");
    await cheat(page).locator("[data-prose-dock-back]").click();
    await expect(proseTab(page)).toHaveCount(0);
    await cheat(page).locator("[data-cheat-prewrite]").click();
    await expect(page.locator("[data-prewrite-text]")).toHaveValue("从她推门写起，写短些，多留白");
});

test("写两版、翻看、用一版、手改、换另一版：改过的字先问一句，不换就一字不动，换了能撤回", async ({page}) => {
    await venue.matches({[BEAT]: "窗台上坐着一只魔偶"});
    await openBeats(page, venue);
    await cheat(page).locator("[data-cheat-prewrite]").click();
    await page.locator("[data-prewrite-text]").fill("从她推门写起");
    await venue.reply(text(FIRST).trim());
    await page.locator("[data-prewrite-start]").click();
    await ready(page);
    await sees(page, FIRST);
    expect((await venue.asked()).at(-1)).toContain("从她推门写起");
    const one = Number(await versions(page).last().getAttribute("data-prose-version"));
    const two = one + 1;
    await expect(row(page, one)).toContainText("照节拍写，交代“从她推门写起”");
    await onePrimary(page);
    // 稿和正文是同一种墨色，没有底色。
    const ink = await prose(page).locator("[data-chapter-ink]").first().evaluate((element) => [getComputedStyle(element).color, getComputedStyle(element).backgroundColor]);
    expect(ink).toEqual([await prose(page).evaluate((element) => getComputedStyle(element).color), "rgba(0, 0, 0, 0)"]);

    // 照这版说一句再改。
    await venue.reply(text(SECOND).trim());
    await cheat(page).locator("[data-prose-refine-text]").fill("结尾收住");
    await cheat(page).locator("[data-prose-refine-text]").press("Enter");
    await expect(row(page, two)).toHaveAttribute("data-viewing", "");
    await sees(page, SECOND);
    await expect(row(page, two)).toContainText(`照第 ${String(one)} 版改“结尾收住”`);
    expect((await venue.asked()).at(-1)).toContain(FIRST[1]);
    // 各行一样高，翻来翻去不跳。
    const heights = (): Promise<number[]> => versions(page).evaluateAll((rows) => [...new Set(rows.map((item) => item.getBoundingClientRect().height))]);
    expect(await heights()).toHaveLength(1);

    // 翻看只是看。
    await row(page, one).locator("[data-prose-view]").click();
    await sees(page, FIRST);
    await row(page, two).locator("[data-prose-view]").click();
    await sees(page, SECOND);
    await row(page, one).locator("[data-prose-view]").click();
    await sees(page, FIRST);
    expect(await venue.disk()).toBe("");
    await onePrimary(page);

    await expect(useButton(page)).toHaveText("用这一版");
    await useButton(page).click();
    await taken(page);
    await expect.poll(() => venue.disk()).toBe(text(FIRST));
    await sees(page, FIRST);

    // 手改一句，没有存盘就去换。
    const notes = page.locator("[data-prose-note]:visible");
    await expect(notes.first()).toBeVisible();
    const noted = await notes.count();
    await selectParagraph(page, prose(page).locator("p").first());
    await page.keyboard.press("End");
    await page.keyboard.type("她把伞放下。");
    const edited = [`${FIRST[0]!}她把伞放下。`, FIRST[1]!];
    await sees(page, edited);
    await showProse(page);
    await expect(row(page, one).locator('[data-flag="active"]')).toBeVisible();
    await expect(row(page, one).locator('[data-flag="edited"]')).toBeVisible();
    // 让开的那一段连同行下的小字一起让开，不压在画着的字上；翻回来都在。
    await row(page, two).locator("[data-prose-view]").click();
    await sees(page, SECOND);
    await expect(notes).toHaveCount(0);
    await row(page, one).locator("[data-prose-view]").click();
    await sees(page, edited);
    await expect(notes).toHaveCount(noted);

    await row(page, two).locator("[data-prose-swap]").click();
    await expect(ask(page)).toContainText("会盖掉你改过的字");
    await expect(ask(page).locator("[data-swap-authored]")).toContainText("她把伞放下");
    await ask(page).getByRole("button", {name: "先不换"}).click();
    await expect(ask(page)).toHaveCount(0);
    await showBeats(page);
    await sees(page, edited);
    await expect.poll(() => venue.disk()).toBe(text(edited));

    await showProse(page);
    await row(page, two).locator("[data-prose-swap]").click();
    await ask(page).getByRole("button", {name: `换成第 ${String(two)} 版`}).click();
    await expect.poll(() => venue.disk()).toBe(text(SECOND));
    await sees(page, SECOND);
    await taken(page);

    // 撤回：回到手改过的那一版，作者的字一个不少。
    await cheat(page).locator("[data-cheat-undo-match]").click();
    await expect.poll(() => venue.disk()).toBe(text(edited));
    await sees(page, edited);
    await showProse(page);
    await expect(row(page, one).locator('[data-flag="active"]')).toBeVisible();
    await expect(row(page, two)).toBeVisible();
});

test("前后都有作者自己的字：换版只换那一段，别处一字不动", async ({page}) => {
    await writeFile(join(venue.book, CHAPTER), "作者自己写的开头。\n");
    await openBeats(page, venue);
    await venue.reply(text(FIRST).trim(), text(SECOND).trim());
    await writeMore(page);
    await ready(page);
    const one = Number(await versions(page).last().getAttribute("data-prose-version"));
    await cheat(page).locator("[data-prose-again]").click();
    await expect(row(page, one + 1)).toHaveAttribute("data-viewing", "");
    await expect(useButton(page)).toHaveText("用这一版，接在后面");
    await useButton(page).click();
    await expect.poll(() => venue.disk()).toBe(text(["作者自己写的开头。", ...SECOND]));
    await taken(page);
    await prose(page).click();
    await page.keyboard.press("Control+End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("作者自己写的结尾。");
    await page.keyboard.press("Control+s");
    await expect.poll(() => venue.disk()).toBe(text(["作者自己写的开头。", ...SECOND, "作者自己写的结尾。"]));

    await showProse(page);
    await row(page, one).locator("[data-prose-view]").click();
    await sees(page, ["作者自己写的开头。", ...FIRST, "作者自己写的结尾。"]);
    await expect(useButton(page)).toHaveText(`换成第 ${String(one)} 版`);
    await useButton(page).click();
    await expect(ask(page)).toHaveCount(0);
    await expect.poll(() => venue.disk()).toBe(text(["作者自己写的开头。", ...FIRST, "作者自己写的结尾。"]));
});

test("右边收着、禅模式里：写着、写好了都在“本章剧情”上点一下亮，点开直接到稿子页", async ({page}) => {
    await openBeats(page, venue);
    const toggle = page.locator('[data-titlebar-scene-action="cheat"]');
    const dot = toggle.locator("[data-scene-action-dot]");
    await venue.reply({chunks: [FIRST[0]!, `\n\n${FIRST[1]!}`], pause: {after: 1, name: "收着"}});
    await writeButton(page).click();
    await expect(live(page)).toBeVisible();
    await expect(dot).toHaveCount(0);
    await toggle.click();
    await expect(cheat(page)).toHaveCount(0);
    await venue.control("/resume", {name: "收着"});
    await expect(dot).toBeVisible();
    await toggle.click();
    await expect(sheet(page)).toBeVisible();
    await expect(dot).toHaveCount(0);
    await ready(page);

    await toggle.click();
    await page.keyboard.press("F9");
    const bar = page.locator("[data-zen-bar]");
    await expect(bar).toBeVisible();
    await expect(page.locator(".zen-bar-tick")).toHaveAttribute("data-notice", "");
    await page.mouse.move(720, 12);
    const zen = bar.locator('[data-zen-action="cheat"]');
    await expect(zen.locator("[data-zen-action-dot]")).toBeVisible();
    await zen.click();
    await expect(sheet(page)).toBeVisible();
    await useButton(page).click();
    await expect.poll(() => venue.disk()).toBe(text(FIRST));
    await page.keyboard.press("F9");
    await expect(bar).toBeHidden();
    await expect(dot).toHaveCount(0);
});

test("写着的时候换章、刷新：那一章的稿子页接着写，别的章没有这一页；没用过的各版刷新以后都在", async ({page}) => {
    await openBeats(page, venue);
    await venue.reply({chunks: [FIRST[0]!, `\n\n${FIRST[1]!}`], pause: {after: 1, name: "换章"}});
    await writeButton(page).click();
    await sees(page, [FIRST[0]!]);
    await goChapter(page, "1");
    await expect(proseTab(page)).toHaveCount(0);
    await expect(cheat(page).locator("[data-cheat-pane]:visible")).toBeVisible();
    await goChapter(page, "3");
    await showProse(page);
    await expect(live(page)).toHaveAttribute("data-prose-live", "writing");
    await page.reload();
    await goChapter(page, "3");
    await showProse(page);
    await expect(live(page)).toBeVisible();
    await sees(page, [FIRST[0]!]);
    await venue.control("/resume", {name: "换章"});
    await ready(page);
    const count = await versions(page).count();
    await page.reload();
    await showProse(page);
    await expect(versions(page)).toHaveCount(count);
    await sees(page, FIRST);
    await expect(progress(page)).toHaveCount(0);
    expect(await venue.disk()).toBe("");
});
