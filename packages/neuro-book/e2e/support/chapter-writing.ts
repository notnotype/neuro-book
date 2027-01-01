/**
 * 从细纲写正文的场地（`chapter-write.e2e.ts`、`writing-draft.e2e.ts`、`chapter-record.e2e.ts` 共用）：样例作品《星瑕》的真实服务端，模型是本机的假端点。第 3 章是空的，
 * 有三条还没写的节拍。
 */

import {execFile, spawn} from "node:child_process";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {promisify} from "node:util";

import {expect} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {localModelSettings} from "nbook/plugins/agent/testing/endpoint";
import type {SeenRequest} from "nbook/plugins/agent/testing/endpoint";

import {PACKAGE_ROOT, startProductServer, track} from "../fixtures";
import type {ProductServer} from "../fixtures";

export const CHAPTER = "manuscripts.binder/00003-.md";
/** 第 3 章的三条节拍。 */
export const BEAT = "星瑾在自己房间发现那只魔偶";
export const PARENTS = "揭开父母的下落";
export const CARD = "星瑾把卡推回来";
/** 只有发给写手的话里有它，假端点按它认是不是写手来要。 */
const WRITER = "## 细纲";

export interface SplitRow {
    readonly text: string;
    readonly people?: readonly string[];
    readonly pays?: {readonly from: string; readonly to: string; readonly amount: number};
}
export interface WritingVenue {
    readonly server: ProductServer;
    readonly book: string;
    readonly stateRoot: string;
    control(path: string, body?: unknown): Promise<unknown>;
    /** 写手的下一次回复。 */
    reply(...replies: unknown[]): Promise<unknown>;
    /** 把节拍对上正文时模型认得出哪些：节拍写的字，对正文里的哪一句。那一句不在正文里就答没写到。 */
    matches(sentences: Readonly<Record<string, string>>): Promise<unknown>;
    /** 拆粗纲时模型怎么答：粗纲里写着哪几个字的那一段，拆成哪一条。 */
    splits(rows: Readonly<Record<string, SplitRow>>): Promise<unknown>;
    /** 磁盘上这一章的节拍，与星瑕在章末的存款。 */
    plot(chapter: string): Promise<{readonly beats: readonly {readonly id: string; readonly text: string}[]; readonly value: number}>;
    /** 一章在磁盘上的全文，缺省第 3 章。 */
    disk(file?: string): Promise<string>;
    /** 写手收到的几次请求，每次是全部消息连起来的字。 */
    asked(): Promise<string[]>;
    close(): Promise<void>;
}

/** `settings` 盖在场地的设置上；`headers` 是给假服务商的每次请求带的头。 */
export async function writingVenue(name: string, options: {readonly settings?: Readonly<Record<string, unknown>>; readonly headers?: Readonly<Record<string, string>>} = {}): Promise<WritingVenue> {
    const tmp = await createTestTmpRoot("neuro-book-e2e", name);
    const book = join(tmp, "Book");
    const stateRoot = join(tmp, "state");
    const {stdout} = await promisify(execFile)("bun", [join("scripts", "canon-sample.ts"), "--plot", book], {cwd: PACKAGE_ROOT});
    const {projectId} = JSON.parse(stdout) as {projectId: string};
    const child = spawn("bun", [join("e2e", "support", "agent-endpoint.ts")], {cwd: PACKAGE_ROOT, stdio: ["pipe", "pipe", "pipe"]});
    const endpoint = track(child);
    const [, baseUrl, controlUrl] = await endpoint.waitFor(/READY (\S+) (\S+)/u);
    const models = localModelSettings(baseUrl!);
    if (options.headers !== undefined) models["nbook.models/providers"] = (models["nbook.models/providers"] as readonly object[]).map((provider) => ({...provider, headers: options.headers}));
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id: projectId, name: "book", path: book}]}));
    await writeFile(join(stateRoot, "settings.json"), JSON.stringify({...models, "nbook.onboarding/aiAssist": "light", ...options.settings}));
    const server = await startProductServer(stateRoot);
    const control = async (path: string, body: unknown = {}): Promise<unknown> => (await fetch(`${controlUrl!}${path}`, {method: "POST", body: JSON.stringify(body)})).json();
    let copies = 0;
    return {
        server, book, stateRoot, control,
        splits: (rows) => control("/splits", {rows}),
        plot: async (chapter) => {
            copies += 1;
            const read = await promisify(execFile)("bun", [join("e2e", "support", "read-plot.ts"), book, join(tmp, `copy-${String(copies)}`), chapter, "星瑕", "panel.存款"], {cwd: PACKAGE_ROOT});
            return JSON.parse(read.stdout) as Awaited<ReturnType<WritingVenue["plot"]>>;
        },
        reply: (...replies) => control("/scriptFor", {text: WRITER, replies}),
        matches: (sentences) => control("/matches", {sentences}),
        disk: (file = CHAPTER) => readFile(join(book, file), "utf8"),
        asked: async () => (await control("/requests") as readonly SeenRequest[]).map((request) => request.messages.map((message) => (typeof message.content === "string" ? message.content : JSON.stringify(message.content))).join("\n")).filter((text) => text.includes(WRITER)),
        close: async () => {
            expect(await server.stop()).toBe(0);
            child.stdin.end();
            await endpoint.exit;
            await rm(tmp, {recursive: true, force: true});
        },
    };
}

export const prose = (page: Page): Locator => page.locator("[data-editor-prose]:visible").first();
/** 稿纸上看得到的每一段，画着的稿也算；被它盖住、让开的那一段不算。 */
export const paper = (page: Page): Promise<string[]> => prose(page).evaluate((element) => [...element.querySelectorAll<HTMLElement>("p")].filter((item) => item.checkVisibility()).map((item) => item.innerText.replaceAll("\u200b", "").trim()).filter((text) => text !== ""));
export const cheat = (page: Page): Locator => page.locator("[data-plot-chapter-cheat]:visible");
export const writeButton = (page: Page): Locator => cheat(page).locator('[data-cheat-next="prose"]');
/** 正文里可能写过几条、还没对过时，底栏的主按钮是它，“继续写正文”在旁边的菜单里。 */
export const matchButton = (page: Page): Locator => cheat(page).locator('[data-cheat-next="match"]');
export async function pickWay(page: Page, name: string): Promise<void> {
    await cheat(page).locator("[data-cheat-write-ways]").click();
    await page.getByRole("menuitem", {name}).click();
}
/** 正文不空时接着写：这一章对没对过由前面的用例定，按钮在外面还是在菜单里都行。 */
export async function writeMore(page: Page): Promise<void> {
    await expect(matchButton(page).or(writeButton(page))).toBeVisible();
    if (await matchButton(page).isVisible()) await pickWay(page, "继续写正文");
    else await writeButton(page).click();
}
/** 右边开着“本章剧情”：上一条用例收起来的，这一条打开页面时还收着。 */
async function openCheat(page: Page): Promise<void> {
    const toggle = page.locator('[data-titlebar-scene-action="cheat"]');
    await expect(toggle).toBeVisible();
    if (await toggle.getAttribute("aria-pressed") !== "true") await toggle.click();
}
/** 翻到某一页：页签在面板头那一行，不在视图里面；右栏窄得放不下时收成一个下拉。 */
async function pickPane(page: Page, pane: string, name: string): Promise<void> {
    const picker = page.locator("[data-cheat-tab-picker]:visible");
    const tab = page.locator(`[data-tab-value="${pane}"]:visible`);
    await expect(tab.or(picker).first()).toBeVisible();
    if (await picker.count() === 0) return tab.click();
    if (await picker.getAttribute("data-tab-value") === pane) return;
    await picker.click();
    await page.getByRole("menuitemradio", {name}).click();
}

// “稿子”页：写出来的几版都在这里挑（docs/specs/plot/author-ui.md 输出 41）。

/** 页签在面板头那一行；这一章一版都没写过时没有它。 */
export const proseTab = (page: Page): Locator => page.locator('[data-tab-value="prose"]:visible');
export const sheet = (page: Page): Locator => cheat(page).locator("[data-prose-sheet]:visible");
export const versions = (page: Page): Locator => sheet(page).locator("[data-prose-version]");
/** 正在写的那一行。 */
export const live = (page: Page): Locator => sheet(page).locator("[data-prose-live]");
export const notice = (page: Page): Locator => sheet(page).locator("[data-prose-notice]");
/** 这一页唯一的主按钮。 */
export const useButton = (page: Page): Locator => cheat(page).locator("[data-prose-use]:visible");
export async function showProse(page: Page): Promise<void> {
    await openCheat(page);
    await pickPane(page, "prose", "稿子");
    await expect(sheet(page)).toBeVisible();
}
/** 新的一版写完了，稿纸上就是它，还没用。 */
export async function ready(page: Page): Promise<void> {
    await showProse(page);
    await expect(live(page)).toHaveCount(0);
    await expect(versions(page).last()).toHaveAttribute("data-viewing", "");
    await expect(versions(page).last().locator('[data-flag="active"]')).toHaveCount(0);
    await expect(useButton(page)).toBeEnabled();
}
/** 用了以后回到节拍，底栏说用了哪一版、对上了几条。 */
export const taken = (page: Page): Promise<void> => expect(progress(page)).toHaveAttribute("data-cheat-write", "used");
export async function stop(page: Page): Promise<void> {
    await cheat(page).locator("[data-prose-stop]").click();
}
/** 稿子页三个点里的一样。 */
export async function pickMore(page: Page, name: string): Promise<void> {
    await cheat(page).locator("[data-prose-more]").click();
    await page.getByRole("menuitem", {name}).click();
}

/** 节拍页上画成已写的几条节拍。 */
export const writtenBeats = (page: Page): Locator => cheat(page).locator('[data-cheat-beat][data-cheat-status="written"]');
/** 底栏左边写着写到了哪一步；换一句话时旧的那句淡出，不算。 */
export const progress = (page: Page): Locator => cheat(page).locator("[data-cheat-dock]:not(.cp-fade-leave-active) [data-cheat-write]");

/**
 * 选中点着的这一段。编辑器要等浏览器报了选区才知道选了什么，按键之间只隔十毫秒时它还停在段首，紧接着的删除就删到上一段去；每一步过两帧。
 */
export async function selectParagraph(page: Page, paragraph: Locator): Promise<void> {
    const frames = (): Promise<void> => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    await paragraph.click();
    await frames();
    await page.keyboard.press("Home");
    await frames();
    await page.keyboard.press("Shift+End");
    await frames();
}

export async function goChapter(page: Page, chapter: string): Promise<void> {
    await page.locator(`[data-chapters-view] [data-chapter="${chapter}"]`).click();
    await expect(page.locator("[data-workbench-shell]").locator(`[data-editor-group-active] [data-editor-prose]:visible`)).toBeVisible();
}

/** 写作景里开着第 3 章的正文，右边是它的节拍页。 */
export async function openBeats(page: Page, venue: WritingVenue): Promise<void> {
    await page.goto(new URL("/?project=book", venue.server.url).href);
    // 冷启动：机器忙时第一次打开要二十几秒。
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online", {timeout: 60_000});
    await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-mode-ready", "true");
    await goChapter(page, "3");
    await showBeats(page);
    // 上一条用例记下的，跟着清空的正文退回去了。
    await expect(cheat(page).locator("[data-cheat-beat]")).toHaveCount(3);
    await expect(writtenBeats(page)).toHaveCount(0);
}

/** 右边开着“节拍”页。 */
export async function showBeats(page: Page, chapter = "3"): Promise<void> {
    await openCheat(page);
    await expect(cheat(page)).toHaveAttribute("data-cheat-chapter", chapter);
    await pickPane(page, "beats", "节拍");
    await expect(cheat(page).locator('[data-cheat-pane="beats"]')).toBeVisible();
}
