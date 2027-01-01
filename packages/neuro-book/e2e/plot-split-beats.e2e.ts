/**
 * 粗纲拆成节拍（docs/specs/plot/split.md）在真实 Chrome 与真实服务端上：样例作品《星瑕》，模型是本机的假端点，答案照真实提示词里的代号写。
 * 只看接起来才看得到的：刷新以后接着拆、两个窗口只写一份、后台任务里有这一行、写进真实的世界再一步撤回，改了粗纲再拆以后磁盘上剩下什么。
 * 各种失败的说法、停下、只回一半在 `src/plugins/plot/web/beats/chapter-split.dom.test.ts`，拆、核对与再拆的规则在
 * `src/plugins/plot/core/split/`。
 *
 * 跑的是开发会话，不用先构建。
 */

import {execFile, spawn} from "node:child_process";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {promisify} from "node:util";

import {expect, test} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {localModelSettings} from "nbook/plugins/agent/testing/endpoint";

import {enterIdeMode, PACKAGE_ROOT, startDevSession, track} from "./fixtures";
import type {DevSession, ProcessHandle} from "./fixtures";

// 开发会话第一次打开页面要现转换源码。
test.describe.configure({mode: "serial", timeout: 240_000});
test.use({viewport: {width: 1440, height: 900}});

const DRAFT = "放学以后星瑕一个人去了车站，最后把三百块钱塞给了星瑾，说是学校退的。星瑾没信，晚上翻了她的书包。";
const GONE = "星瑕一个人去了车站";
const PAID = "星瑕把三百块钱塞给星瑾，说是学校退的";
const DOUBT = "星瑾没信，晚上翻了星瑕的书包";

let tmp = "";
let book = "";
let copies = 0;
let endpoint: ProcessHandle & {readonly control: string; readonly child: ReturnType<typeof spawn>};
let session: DevSession;
const control = async (path: string, body: unknown = {}): Promise<unknown> => (await fetch(`${endpoint.control}${path}`, {method: "POST", body: JSON.stringify(body)})).json();

test.beforeAll(async () => {
    test.setTimeout(180_000);
    tmp = await createTestTmpRoot("neuro-book-e2e", "plot-split-beats");
    book = join(tmp, "Book");
    const stateRoot = join(tmp, "state");
    const {stdout} = await promisify(execFile)("bun", [join("scripts", "canon-sample.ts"), "--plot", book], {cwd: PACKAGE_ROOT});
    const {projectId} = JSON.parse(stdout) as {projectId: string};
    const child = spawn("bun", [join("e2e", "support", "agent-endpoint.ts")], {cwd: PACKAGE_ROOT, stdio: ["pipe", "pipe", "pipe"]});
    const handle = track(child);
    const [, baseUrl, controlUrl] = await handle.waitFor(/READY (\S+) (\S+)/u);
    endpoint = {...handle, control: controlUrl!, child};
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id: projectId, name: "book", path: book}]}));
    await writeFile(join(stateRoot, "settings.json"), JSON.stringify({...localModelSettings(baseUrl!), "nbook.onboarding/aiAssist": "light"}));
    session = await startDevSession(stateRoot);
});

test.afterAll(async () => {
    session.child.kill("SIGTERM");
    await session.exit;
    endpoint.child.stdin?.end();
    await endpoint.exit;
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

test.afterEach(async () => {
    await control("/reset");
});

/** 磁盘上这一章的节拍，与星瑕在章末的存款。 */
async function onDisk(chapter: string): Promise<{readonly beats: readonly {readonly id: string; readonly text: string; readonly quote: string | null}[]; readonly value: number}> {
    copies += 1;
    const {stdout} = await promisify(execFile)("bun", [join("e2e", "support", "read-plot.ts"), book, join(tmp, `copy-${String(copies)}`), chapter, "星瑕", "panel.存款"], {cwd: PACKAGE_ROOT});
    return JSON.parse(stdout) as Awaited<ReturnType<typeof onDisk>>;
}

const tab = (page: Page, name: "draft" | "beats" | "outline" | "people" | "seeds"): Locator => page.locator(`[data-tab-value="${name}"]:visible`);

/** 开着一章和它的“本章剧情”，翻到粗纲页。 */
async function openDraft(page: Page, {id, name} = {id: "2", name: "用钱说话"}): Promise<Locator> {
    await page.goto(new URL("/?project=book", session.pageUrl).href);
    await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-mode-ready", "true", {timeout: 90_000});
    const cheat = page.locator("[data-plot-chapter-cheat]:visible");
    await page.locator("[data-workbench-shell]").getByText(name).first().click();
    await expect(page.locator("[data-editor-prose]:visible").first()).toBeVisible();
    if (await cheat.count() === 0) await page.locator('[data-titlebar-scene-action="cheat"]').click();
    await expect(cheat).toHaveAttribute("data-cheat-chapter", id);
    await tab(page, "draft").click();
    await expect(cheat.locator('[data-cheat-pane="draft"]')).toBeVisible();
    await expect(cheat.locator("[data-cheat-draft-text]")).toBeEnabled();
    return cheat;
}

type Row = Readonly<Record<string, unknown>>;
/** 等这次请求到了端点，照它给的代号写出答案；端点还压着不回。 */
async function answerWith(rows: (code: (name: string) => string) => readonly Row[]): Promise<string[]> {
    await control("/hold/arrived");
    const requests = await (await fetch(`${endpoint.control}/requests`)).json() as Array<{messages: Array<{role: string; content: unknown}>}>;
    const asked = JSON.stringify(requests.at(-1)!.messages.findLast((message) => message.role === "user")!.content);
    const code = (name: string): string => new RegExp(String.raw`(e\d+) ${name}：`, "u").exec(asked)![1]!;
    return [...rows(code), {done: true}].map((line) => `${JSON.stringify(line)}\n`);
}
const answerFor = (): Promise<string[]> => answerWith((code) => [
    {from: [1, 1], text: GONE, people: [code("星瑕")], place: "车站"},
    {from: [2, 3], text: PAID, people: [code("星瑕"), code("星瑾")], because: ["#1"], change: [{who: code("星瑕"), field: "panel.存款", add: -300, state: "done"}, {who: code("星瑾"), field: "panel.存款", add: 300, state: "done"}]},
    {from: [4, 5], text: DOUBT, people: [code("星瑾")], because: ["#2"]},
]);
/** 把粗纲写成 `draft`，点右下角那一枚，等模型回完、写进去。 */
async function splitDraft(page: Page, cheat: Locator, draft: string, rows: Parameters<typeof answerWith>[0]): Promise<Locator> {
    await tab(page, "draft").click();
    await cheat.locator("[data-cheat-draft-text]").fill(draft);
    await control("/hold");
    await cheat.locator('[data-cheat-split="split"]').click();
    // 一开拆就自动切到节拍页，看着它拆。
    await expect(tab(page, "beats")).toHaveAttribute("aria-selected", "true");
    await expect(cheat.locator('[data-cheat-pane="beats"]')).toBeVisible();
    await expect(cheat.locator("[data-cheat-split-progress]")).toBeVisible();
    await expect(cheat.locator("[data-cheat-split-gone]")).toHaveCount(0);
    await control("/script", [{chunks: await answerWith(rows)}]);
    await control("/hold/release");
    const done = cheat.locator("[data-cheat-split-done]");
    await expect(done).toBeVisible();
    // 拆完了，旁边有一步去看细纲。
    await expect(cheat.locator("[data-cheat-split-outline]")).toBeVisible();
    return done;
}

const beats = (cheat: Locator): Locator => cheat.locator("[data-cheat-beat] [data-cheat-toggle]");

test("拆到一半刷新：接着拆、写进去，说清改了什么；去掉一处以后仍是一步撤回，粗纲一字不动", async ({page}) => {
    let cheat = await openDraft(page);
    await tab(page, "beats").click();
    const before = await beats(cheat).allInnerTexts();
    await tab(page, "draft").click();
    await cheat.locator("[data-cheat-draft-text]").fill(DRAFT);
    await control("/hold");
    // 双击的第二下落在换上来的“停下”上，不能停掉刚开始的这次。
    await cheat.locator('[data-cheat-split="split"]').dblclick();
    await expect(tab(page, "beats")).toHaveAttribute("aria-selected", "true");
    await expect(cheat.locator('[data-cheat-split="stop"]')).toBeVisible();
    const reply = await answerFor();

    // 后台任务里有这一行，停止和打开都在。
    await enterIdeMode(page);
    await page.locator('[data-workbench-item="nbook.tasks.status"]').click();
    await expect(page.locator("[data-tasks-view]")).toContainText("粗纲拆成节拍");
    await page.locator('[data-titlebar-mode-switch] [data-value="scene"]').click();

    cheat = await openDraft(page);
    await expect(cheat.locator("[data-cheat-draft-state]")).toContainText("正在拆");
    await control("/script", [{chunks: reply}]);
    await control("/hold/release");
    const done = cheat.locator("[data-cheat-split-done]");
    await expect(done).toContainText("拆出 3 条 · 1 条改设定");
    // 粗纲页上节拍已经对得上：下一步是去看细纲，刚拆出来的几条在里面。
    await cheat.locator('[data-cheat-next="outline"]').click();
    await expect(cheat.locator('[data-cheat-pane="outline"]')).toBeVisible();
    await expect(cheat.locator("[data-cheat-outline-beat]")).toContainText([GONE, PAID, DOUBT]);
    await tab(page, "beats").click();
    await expect(beats(cheat)).toHaveText([...before, GONE, PAID, DOUBT]);

    await done.click();
    await expect(cheat.locator("[data-cheat-split-setting]")).toContainText("存款 1.15万 → 1.12万");
    await cheat.locator("[data-cheat-split-drop]").click();
    await expect(cheat.locator("[data-cheat-split-setting]")).toHaveCount(0);
    await expect(done).toHaveText("拆出 3 条");
    await cheat.locator("[data-cheat-split-undo]").click();
    await expect(beats(cheat)).toHaveText(before);
    await tab(page, "draft").click();
    await expect(cheat.locator("[data-cheat-draft-text]")).toHaveValue(DRAFT);
    await expect(cheat.locator('[data-cheat-split="split"]')).toBeEnabled();
});

test("两个窗口开着同一章：都看得到在拆，只写一份；再加一句，插在原话的位置，别的不动", async ({page, context}) => {
    const cheat = await openDraft(page);
    const second = await context.newPage();
    const other = await openDraft(second);
    await cheat.locator("[data-cheat-draft-text]").fill(DRAFT);
    await control("/hold");
    await cheat.locator("[data-cheat-draft-text]").press("Control+Enter");
    const reply = await answerFor();
    await expect(other.locator("[data-cheat-draft-state]")).toContainText("正在拆");
    await control("/script", [{chunks: reply}]);
    await control("/hold/release");
    await expect(cheat.locator("[data-cheat-split-done]")).toContainText("拆出 3 条");
    await expect(other.locator("[data-cheat-draft-state]")).toContainText("已与节拍同步");
    await expect(beats(cheat).filter({hasText: PAID})).toHaveCount(1);
    const kept = await cheat.locator("[data-cheat-beat]").evaluateAll((rows) => rows.map((row) => row.getAttribute("data-cheat-beat")!));

    await expect(await splitDraft(page, cheat, DRAFT.replace("星瑾没信", "夜里下起了雨。星瑾没信"), () => [{from: [4, 4], text: "夜里下起了雨"}])).toHaveText("拆出 1 条");
    await expect.poll(() => beats(cheat).allInnerTexts().then((all) => all.slice(-4))).toEqual([GONE, PAID, "夜里下起了雨", DOUBT]);
    const now = await cheat.locator("[data-cheat-beat]").evaluateAll((rows) => rows.map((row) => row.getAttribute("data-cheat-beat")!));
    // 只多了那一条：另一个窗口没有再写一份，原来的几条身份与先后都没变。
    expect(now).toHaveLength(kept.length + 1);
    expect(now.filter((id) => kept.includes(id))).toEqual(kept);
    await second.close();
});

test("改几个字、加一句、删一句再拆：没动过的跟着新的说法，作者改过的一字不变，存款只算最后一遍；磁盘上没有重复的，也不停在“更新节拍”", async ({page}) => {
    const cheat = await openDraft(page, {id: "3", name: "第 3 章"});
    const before = await onDisk("3");
    const pay = (words: string, amount: number) => (code: (name: string) => string): Row => ({from: [2, 2], text: `星瑕把${words}块钱塞给星瑾`, people: [code("星瑕"), code("星瑾")], change: [{who: code("星瑕"), field: "panel.存款", add: -amount, state: "done"}, {who: code("星瑾"), field: "panel.存款", add: amount, state: "done"}]});
    await splitDraft(page, cheat, "星瑕去了车站。星瑕把三百块钱塞给星瑾。星瑾转身就走了。", (code) => [{from: [1, 1], text: "星瑕去了车站"}, pay("三百", 300)(code), {from: [3, 3], text: "星瑾转身就走了"}]);
    const first = await onDisk("3");
    const mine = first.beats.slice(before.beats.length);
    expect(mine.map((beat) => beat.text)).toEqual(["星瑕去了车站", "星瑕把三百块钱塞给星瑾", "星瑾转身就走了"]);
    expect(first.value).toBe(before.value - 300);

    // 作者自己改一条。
    await beats(cheat).filter({hasText: "星瑾转身就走了"}).dblclick();
    await cheat.locator("[data-cheat-edit-text]").fill("星瑾摔了杯子才走");
    await cheat.locator("[data-cheat-edit-text]").press("Enter");
    await expect(beats(cheat).filter({hasText: "星瑾摔了杯子才走"})).toHaveCount(1);

    // 粗纲改过以后：粗纲页和节拍页都看得出来，两边都能点“更新节拍”。
    await tab(page, "draft").click();
    await cheat.locator("[data-cheat-draft-text]").fill("星瑕去了车站。星瑕把五百块钱塞给星瑾。星瑾头也不回地转身就走了。");
    await expect(cheat.locator('[data-cheat-split="split"]')).toHaveText("更新节拍");
    await expect(tab(page, "beats").locator("[data-cheat-dot]")).toBeVisible();
    await tab(page, "beats").click();
    await expect(cheat.locator('[data-cheat-split="split"], [data-cheat-next="update"]')).toHaveText("更新节拍");

    await control("/hold");
    await cheat.locator('[data-cheat-split="split"], [data-cheat-next="update"]').click();
    await expect(cheat.locator("[data-cheat-split-progress]")).toBeVisible();
    await control("/script", [{chunks: await answerWith((code) => [pay("五百", 500)(code), {from: [3, 3], text: "星瑾头也不回地走了"}])}]);
    await control("/hold/release");
    const done = cheat.locator("[data-cheat-split-done]");
    await expect(done).toHaveText("改了 1 条 · 1 条改设定 · 1 条你改过，没动");
    const second = await onDisk("3");
    expect(second.beats.slice(before.beats.length).map(({id, text}) => ({id, text}))).toEqual([
        {id: mine[0]!.id, text: "星瑕去了车站"},
        {id: mine[1]!.id, text: "星瑕把五百块钱塞给星瑾"},
        {id: mine[2]!.id, text: "星瑾摔了杯子才走"},
    ]);
    expect(second.value).toBe(before.value - 500);

    await splitDraft(page, cheat, "星瑕把五百块钱塞给星瑾。星瑾头也不回地转身就走了。夜里下起了雨。", () => [{from: [3, 3], text: "夜里下起了雨"}]);
    const gone = cheat.locator("[data-cheat-split-gone]");
    await expect(gone).toContainText("粗纲里没再提这件事");
    await expect(gone.locator("li")).toHaveText(["星瑕去了车站"]);
    await gone.locator("[data-cheat-split-remove]").click();
    await expect(gone).toHaveCount(0);
    await tab(page, "draft").click();
    await expect(cheat.locator('[data-cheat-split="split"]')).toHaveCount(0);
    const third = await onDisk("3");
    expect(third.beats.slice(0, before.beats.length)).toEqual(before.beats);
    expect(third.beats.slice(before.beats.length).map((beat) => beat.text)).toEqual(["星瑕把五百块钱塞给星瑾", "星瑾摔了杯子才走", "夜里下起了雨"]);
    expect(third.value).toBe(before.value - 500);
});

test("节拍多到一屏放不下：开拆以后末尾正在冒的那一格滚到眼前；作者自己往上滚了，拆完也不抢", async ({page}) => {
    await page.setViewportSize({width: 1440, height: 480});
    const cheat = await openDraft(page, {id: "3", name: "第 3 章"});
    const draft = await cheat.locator("[data-cheat-draft-text]").inputValue();
    await cheat.locator("[data-cheat-draft-text]").fill(`${draft}天亮以后雨停了。`);
    await control("/hold");
    await cheat.locator('[data-cheat-split="split"]').click();
    const scroller = cheat.locator("[data-cheat-scroll]");
    const overflow = (): Promise<number> => scroller.evaluate((box) => box.scrollHeight - box.clientHeight);
    await expect.poll(overflow).toBeGreaterThan(120);
    await expect(cheat.locator("[data-cheat-split-more]")).toBeInViewport({ratio: 1});

    await scroller.hover();
    await page.mouse.wheel(0, -4_000);
    await expect.poll(() => scroller.evaluate((box) => box.scrollTop)).toBe(0);
    await control("/script", [{chunks: await answerWith(() => [{from: [4, 4], text: "天亮以后雨停了"}])}]);
    await control("/hold/release");
    await expect(cheat.locator("[data-cheat-split-done]")).toHaveText("拆出 1 条");
    const added = beats(cheat).filter({hasText: "天亮以后雨停了"});
    await expect(added).toHaveCount(1);
    await expect(added).not.toBeInViewport();
    expect(await scroller.evaluate((box) => box.scrollTop)).toBe(0);
});
