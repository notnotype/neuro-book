/**
 * 写作用的模型请求看得见、管得着（docs/specs/agent/request-trace.md 输出 32，docs/specs/plot/split.md 输出 13，docs/specs/writing/record.md
 * 输出 8）：从“本章剧情”的菜单进“拆节拍”设置，选模型、写要求；拆节拍、写正文、对正文各问一次模型，在“模型请求”页里点开都看得到完整的
 * 往来；停下的标已中止，没额度的只发一次；密钥不进记录。真实 Chrome、生产构建，模型是本机的假端点。
 */

import {readdir, readFile} from "node:fs/promises";
import {join} from "node:path";
import {gunzipSync} from "node:zlib";

import {expect, test} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";

import {cheat, matchButton, openBeats, progress, ready, useButton, writeButton, writingVenue} from "./support/chapter-writing";
import type {WritingVenue} from "./support/chapter-writing";

test.use({viewport: {width: 1440, height: 900}});
test.setTimeout(240_000);

const KEY = "sk-fake-e2e-0123456789abcdef";
const EXTRA = "打斗拆细一点，对话多的并成一条";
const ROUGH = "星瑕在车站等星瑾。";
const PROSE = "星瑾推开房门，窗台上坐着一只魔偶。";

let venue: WritingVenue;
test.beforeAll(async () => {
    venue = await writingVenue("chapter-model-requests", {headers: {"X-Api-Key": KEY}, settings: {"nbook.agent/requestTraceHeaders": true}});
});
test.afterAll(async () => {
    await venue.close();
});

/** 一件事名下的请求：组头写着是哪件事、哪一章。 */
const rows = (page: Page, task: string): Locator => page.locator(".art .arl__group").filter({has: page.locator("[data-request-task]", {hasText: task})}).locator("[data-request-row]");
const detail = (page: Page): Locator => page.locator(".art .ard");
async function openRequests(page: Page): Promise<void> {
    await page.keyboard.press("Control+Shift+P");
    await page.keyboard.type("查看模型请求");
    await page.keyboard.press("Enter");
    await expect(page.locator(".art")).toBeVisible();
}
/** 发出去的正文收成一行，点开看全文。 */
const openSent = (page: Page): Promise<void> => detail(page).locator(".ard__item[data-role='user']").locator("button, [role='button'], summary").first().click();
/** 记录目录里全部文件的文字（请求体解压）。 */
async function recorded(directory = join(venue.stateRoot, "agent", "requests")): Promise<string> {
    const parts = await Promise.all((await readdir(directory, {withFileTypes: true})).map(async (entry) => {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) return recorded(path);
        const data = await readFile(path);
        return path.endsWith(".gz") ? gunzipSync(data).toString("utf8") : data.toString("utf8");
    }));
    return parts.join("\n");
}

/** 在粗纲页点“拆出节拍”；没拆成、停下以后停在节拍页，先翻回来。 */
async function split(page: Page): Promise<void> {
    await page.locator('[data-tab-value="draft"]:visible').click();
    await cheat(page).locator('[data-cheat-split="split"]').click();
}

test("在设置里选模型、写要求，拆、写、对正文各一次：记录里都点得开、看得全；停下的、没额度的写得清，密钥不在里面", async ({page}) => {
    await openBeats(page, venue);

    await page.locator("[data-cheat-more]:visible").click();
    await page.getByRole("menuitem", {name: "拆节拍设置…"}).click();
    const section = page.locator("[data-split-settings]");
    await expect(section).toBeInViewport({ratio: 0.9});
    const modelLink = section.locator("[data-split-model-link]");
    await expect(modelLink).toContainText("剧情整理");
    await expect(modelLink).toContainText("跟主力");
    await expect(modelLink).toContainText("m");
    await section.locator("textarea").fill(EXTRA);
    await section.locator("textarea").blur();
    await section.locator("[data-split-prompt-toggle]").click();
    await expect(section.locator('[data-split-prompt-part="user"]')).toContainText(EXTRA);
    await modelLink.click();
    await expect(page.locator("[data-role-row='plot']")).toBeVisible();
    await expect(page.locator("[data-role-row='plot'] [data-role-model] input[role='combobox']")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-role-row='plot']")).toHaveCount(0);

    // 拆：第一次停下，第二次拆完。
    const splitFromDraft = async (): Promise<void> => {
        await page.locator('[data-tab-value="draft"]:visible').click();
        await cheat(page).locator('[data-cheat-split="split"]').click();
    };
    await page.locator('[data-tab-value="draft"]:visible').click();
    await cheat(page).locator("[data-cheat-draft-text]").fill(ROUGH);
    // 没额度时“去设置”跳到默认模型页的“剧情整理”行；写了额外要求后回话认不出来，“去设置”停在“拆节拍”那一处。
    const strip = cheat(page).locator("[data-cheat-split-strip]");
    await venue.control("/scriptFor", {text: "<draft>", replies: [{status: 402}]});
    await cheat(page).locator('[data-cheat-split="split"]').click();
    await expect(strip).toContainText("额度用完了");
    await strip.locator("[data-cheat-split-models]").click();
    await expect(page.locator("[data-role-row='plot'] [data-role-model] input[role='combobox']")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-role-row='plot']")).toHaveCount(0);

    await venue.control("/scriptFor", {text: "<draft>", replies: ["好的，这一章写得很有张力。"]});
    await splitFromDraft();
    await expect(strip).toContainText("可能是额外要求");
    await strip.locator("[data-cheat-split-models]").click();
    await expect(section).toBeInViewport({ratio: 0.9});
    await page.keyboard.press("Escape");
    await expect(section).toHaveCount(0);
    await venue.splits({车站: {text: "星瑕在车站等星瑾", people: ["星瑕"]}});
    await venue.control("/hold");
    await splitFromDraft();
    await venue.control("/hold/arrived");
    // 开拆 0.7 秒以内点的不算停下（split.md 输出 11）：等它写出过了一秒。
    await expect(cheat(page).locator("[data-cheat-split-progress]")).toContainText(/[1-9]\d* 秒/u);
    await cheat(page).locator('[data-cheat-split="stop"]').click();
    await venue.control("/hold/release");
    await splitFromDraft();
    await expect(cheat(page).locator("[data-cheat-split-done]")).toBeVisible();

    // 写正文：用了以后自动去对，头一次没额度；底栏说用了哪一版，也说没对上。
    await page.locator('[data-tab-value="beats"]:visible').click();
    await venue.reply(PROSE);
    await venue.control("/scriptFor", {text: "<beats>", replies: [{status: 402}]});
    await writeButton(page).click();
    await ready(page);
    await useButton(page).click();
    await expect(progress(page)).toHaveAttribute("data-cheat-write", "used");
    await expect(progress(page)).toContainText("额度用完了");
    await expect(page.locator("[data-notification-stack]").getByRole("button", {name: "去设置"})).toBeVisible();
    await venue.matches({星瑾在自己房间发现那只魔偶: "窗台上坐着一只魔偶"});
    await matchButton(page).click();
    await expect(progress(page)).toContainText("对上 1 条节拍");

    await openRequests(page);
    await page.locator('.art [data-request-filter="task"]').click();
    const splits = rows(page, "拆成节拍");
    await expect(splits).toHaveCount(4);
    expect((await splits.evaluateAll((items) => items.map((item) => item.getAttribute("data-status")))).toSorted()).toEqual(["aborted", "error", "ok", "ok"]);
    // 最新的在最上面：头一条答完的是后来拆成的那次。
    await splits.and(page.locator('[data-status="ok"]')).first().click();
    await expect(detail(page).locator("[data-role='reply']")).toContainText("星瑕在车站等星瑾");
    await openSent(page);
    await expect(detail(page)).toContainText(`[1] ${ROUGH}`);
    await expect(detail(page)).toContainText(EXTRA);
    await detail(page).getByText("系统提示词", {exact: true}).first().click();
    await expect(detail(page)).toContainText("你帮一位长篇小说作者整理一章的粗纲");

    const write = rows(page, "写正文");
    await expect(write).toHaveCount(1);
    await write.click();
    // 停在哪一页跟着人走：换一条请求还是系统提示词那一页。
    await detail(page).getByText("消息", {exact: true}).first().click();
    await expect(detail(page).locator("[data-role='reply']")).toContainText(PROSE);

    const match = rows(page, "把节拍对上正文");
    // 没额度的那次只发了一次：加上后来对成的，一共两条。
    await expect(match.and(page.locator('[data-status="error"]'))).toHaveCount(1);
    await match.and(page.locator('[data-status="error"]')).click();
    await expect(detail(page)).toContainText("Insufficient Balance");
    await openSent(page);
    await expect(detail(page)).toContainText(PROSE);

    const text = await recorded();
    expect(text).toContain(EXTRA);
    expect(text.toLowerCase()).toContain("x-api-key");
    expect(text).not.toContain(KEY);
});
