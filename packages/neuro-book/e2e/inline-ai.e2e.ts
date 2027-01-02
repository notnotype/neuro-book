/**
 * 稿纸上的 AI（docs/specs/workbench/inline-ai.md）在真实 Chrome 与生产构建上：样例作品《星瑕》的第二章，模型是本机的假端点。看真实浏览器才看得到的：
 * 选区保活、改写框贴着选中的字而不盖住它、新稿画在正文原处、收下写进磁盘、换章回来稿子还在、`Ctrl+Z` 一次退回，拍卡起稿，三档 AI 协助程度，右缘同时只开一样，纸顶撤回助手落盘的改动。
 */

import {execFile, spawn} from "node:child_process";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {promisify} from "node:util";

import {expect, test} from "@playwright/test";
import type {Browser, Locator, Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {localModelSettings} from "nbook/plugins/agent/testing/endpoint";

import {endpointControl} from "./agent-chat";
import {PACKAGE_ROOT, startProductServer, track} from "./fixtures";
import type {ProcessHandle, ProductServer} from "./fixtures";

test.describe.configure({mode: "serial"});
test.use({viewport: {width: 1440, height: 900}});

const CHAPTER = "manuscripts.binder/00002-用钱说话.md";
const ORIGINAL = "星瑾没去碰那张卡。";
const REWRITTEN = "星瑾没去碰那张卡，指尖在桌沿上停了一下。";
const ASSISTANT = "她的声音很平，像在念一张收据，";
const COMMENTED = "她看着蛋糕上的字";
/** 各种格式都有的一章：看收下以后写进文件的全文。 */
const MARKED = "manuscripts.binder/00003-.md";
const MARKED_TEXT = `雨檐很窄，<ruby text="shuí">谁</ruby>也没有先开口，水从檐角落下来。

星瑕<comment body="补一个小动作">看着地上的水洼，半天没动</comment>，然后点了点头。

他想起**很久以前的那个夏天**，也是这样的雨。

门上写着\\*请勿打扰\\*四个字，她敲了两下。

*她在等我先开口。*
`;
const BATCH_CHAPTER = "manuscripts.binder/00004-先标后改.md";
const BATCH_TEXT = [
    "雨停了。星瑾轻哼一声叫了声“老哥”，转身进了屋。门关上了。",
    "他看了一眼表，没有说话。",
    "桌上的蛋糕已经塌了。",
].join("\n\n") + "\n";
const ELEVEN_CHAPTER = "manuscripts.binder/00005-十一条批注.md";
const ELEVEN_TEXT = Array.from({length: 11}, (_, i) => `第${String(i + 1)}段里的<comment body="意见${String(i + 1)}">词${String(i + 1)}</comment>结束。`).join("\n\n") + "\n";

let tmp = "";
let book = "";
let endpoint: ProcessHandle & {readonly control: string; readonly child: ReturnType<typeof spawn>};
let server: ProductServer;

type Assist = "manual" | "light" | "deep";
/** 引导里选的 AI 协助程度：写进用户设置文件再开页面。 */
let settings: Record<string, unknown> = {};
const setAssist = (assist: Assist): Promise<void> => writeFile(join(tmp, "state", "settings.json"), JSON.stringify({...settings, "nbook.onboarding/aiAssist": assist}));

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "inline-ai");
    book = join(tmp, "Book");
    const stateRoot = join(tmp, "state");
    const run = promisify(execFile);
    const {stdout} = await run("bun", [join("scripts", "canon-sample.ts"), "--plot", book], {cwd: PACKAGE_ROOT});
    const {projectId} = JSON.parse(stdout) as {projectId: string};
    const file = join(book, CHAPTER);
    const text = await readFile(file, "utf8");
    await writeFile(file, text.replace(COMMENTED, `<comment body="补一个小动作">${COMMENTED}</comment>`));
    await writeFile(join(book, MARKED), MARKED_TEXT);
    await writeFile(join(book, BATCH_CHAPTER), BATCH_TEXT);
    await writeFile(join(book, ELEVEN_CHAPTER), ELEVEN_TEXT);
    const binderPath = join(book, "manuscripts.binder/binder.xml");
    const binderXml = await readFile(binderPath, "utf8");
    await writeFile(
        binderPath,
        binderXml.replace(/nextId="\d+"/u, 'nextId="6"').replace("</binder>", '<chapter id="4"/><chapter id="5"/></binder>'),
    );
    // 服务起来以前写进账本的一轮助手改动：之后账本由打开作品的进程独占。
    await run("bun", [join("e2e", "support", "seed-agent-edit.ts"), book, CHAPTER, "她的声音很平，", ASSISTANT, "加强质问的冷淡"], {cwd: PACKAGE_ROOT});

    const child = spawn("bun", [join("e2e", "support", "agent-endpoint.ts")], {cwd: PACKAGE_ROOT, stdio: ["pipe", "pipe", "pipe"]});
    const handle = track(child);
    const [, baseUrl, control] = await handle.waitFor(/READY (\S+) (\S+)/u);
    endpoint = {...handle, control: control!, child};
    settings = localModelSettings(baseUrl!);
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id: projectId, name: "book", path: book}]}));
    await setAssist("light");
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
test.afterEach(() => {
    expect(errors).toEqual([]);
});

const prose = (page: Page) => page.locator("[data-editor-prose]:visible").first();
const disk = (): Promise<string> => readFile(join(book, CHAPTER), "utf8");

/** 画在正文原处、还没写进文档的新字。 */
const added = (page: Page) => prose(page).locator("ins");
/** 改写框不压着这几行。 */
async function expectClear(page: Page, rows: Locator): Promise<void> {
    const row = (await rows.first().boundingBox())!;
    const card = (await page.locator("[data-markdown-float]").boundingBox())!;
    expect(card.y >= row.y + row.height || card.y + card.height <= row.y).toBe(true);
}
/** 正文每一段此刻在屏幕上的高度位置。 */
const lines = (page: Page): Promise<number[]> => prose(page).evaluate((root) => [...root.children].map((element) => Math.round(element.getBoundingClientRect().top)));

async function openChapter(page: Page): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await page.locator("[data-workbench-shell]").getByText("用钱说话").first().click();
    await expect(prose(page)).toContainText("星瑕决定从第二条开始");
}

/** 圈着的几处在正文里的号；正看着的那一处 `data-current="true"`。 */
const marks = (page: Page): Locator => prose(page).locator(".nb-inline-draft-number");
/** 写总的那句话的输入框（PromptEditor）；各处自己的意见另有输入框。 */
const line = (page: Page): Locator => page.locator('[data-inline-ai-line] [role="textbox"]');
/** 读取 PromptEditor 的纯文本内容（按段落 `\n` 拼接，与序列化口径一致）。 */
const promptText = (locator: Locator): Promise<string> => locator.evaluate((el) => {
    const blocks = [...el.querySelectorAll("p")];
    if (blocks.length > 0) return blocks.map((p) => (p.textContent ?? "").replace(/\u200b/gu, "")).join("\n").trim();
    return (el as HTMLElement).innerText.replace(/\r\n/gu, "\n").trim();
});
/** 清空 PromptEditor 的内容。 */
async function clearPrompt(page: Page, locator: Locator): Promise<void> {
    await locator.click();
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Backspace");
}
/** 触发一体式“收下第 N 处 | ▾”的批量操作（全部收下 / 全部退回）。 */
async function clickBatch(page: Page, action: "全部收下" | "全部退回"): Promise<void> {
    const batch = page.locator("[data-inline-ai-batch]");
    if (await batch.count() === 0) {
        await page.locator(action === "全部收下" ? "[data-inline-ai-accept]" : "[data-inline-ai-reject]").click();
        return;
    }
    await batch.click();
    await page.getByRole("menuitem", {name: new RegExp(`^${action}`)}).click();
}
/** 从框里跳到第 `number` 处（≤4 处直接点顶栏进度珠，>4 处亦支持翻页钮）。 */
async function goTo(page: Page, number: string): Promise<void> {
    const current = prose(page).locator('.nb-inline-draft-number[data-current="true"]');
    const bead = page.locator(`[data-inline-ai-bead="${number}"]`);
    if (await bead.count() > 0) {
        await bead.click();
        await expect(current).toHaveAttribute("data-number", number);
        return;
    }
    for (let step = 0; step < 10 && await current.getAttribute("data-number") !== number; step += 1) await page.locator("[data-inline-ai-next]").click();
    await expect(current).toHaveAttribute("data-number", number);
}

/** 两帧以后：该出的都出了。 */
const frames = (page: Page): Promise<void> => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

/** 选中正文里的一段字，等编辑器自己的选区跟上（`docs/testing/browser-tests.md` 的键盘选字一节同理）。 */
async function select(page: Page, text: string): Promise<void> {
    await prose(page).click({position: {x: 80, y: 20}});
    await prose(page).evaluate((root, wanted) => {
        // 正文标记把名字切成单独的一截文字，要选的字可能跨几个文字节点。
        for (const block of root.children) {
            const nodes: Array<{node: Node; from: number}> = [];
            let whole = "";
            const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
            for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
                nodes.push({node, from: whole.length});
                whole += node.textContent ?? "";
            }
            const at = whole.indexOf(wanted);
            if (at < 0) continue;
            const start = nodes.findLast(({from}) => from <= at)!;
            const end = nodes.findLast(({from}) => from < at + wanted.length)!;
            const range = document.createRange();
            range.setStart(start.node, at - start.from);
            range.setEnd(end.node, at + wanted.length - end.from);
            getSelection()!.removeAllRanges();
            getSelection()!.addRange(range);
            return;
        }
        throw new Error(`正文里没有 ${wanted}`);
    }, text);
    await expect.poll(() => selected(page)).toBe(text);
}
/** 编辑器状态里选着的字：焦点在别处时也读得到。 */
const selected = (page: Page): Promise<string> => prose(page).evaluate((root) => {
    const {state} = (root as HTMLElement & {editor: {state: {doc: {textBetween(from: number, to: number): string}; selection: {from: number; to: number}}}}).editor;
    return state.doc.textBetween(state.selection.from, state.selection.to);
});

test("Ctrl+K 仍是链接、Ctrl+J 是改稿；改写框浮着不盖住选中的字，新稿画在原处，回车收下写进磁盘，Ctrl+Z 一次退回", async ({page}) => {
    await openChapter(page);
    await select(page, ORIGINAL);
    await page.keyboard.press("Control+k");
    await expect(page.locator("[data-inline-ai-prompt]")).toHaveCount(0);
    await expect(page.locator("[data-markdown-text-prompt] input")).toBeFocused();
    await page.keyboard.press("Escape");

    await select(page, ORIGINAL);
    await page.keyboard.press("Control+j");
    const prompt = page.locator("[data-inline-ai-prompt]");
    const before = await lines(page);
    await expect(prompt.getByRole("textbox")).toBeFocused();
    expect(await selected(page)).toBe(ORIGINAL);
    // 预设清单走共用 DropdownMenu，撑高不影响正文；Escape 只收清单，焦点留在输入框。
    await page.keyboard.press("ArrowDown");
    const presetItems = page.getByRole("menuitem");
    await expect(presetItems).toHaveCount(5);
    await expect(presetItems.last()).toBeInViewport();
    expect(await lines(page)).toEqual(before);
    await page.keyboard.press("Escape");
    await expect(presetItems).toHaveCount(0);
    await expect(prompt.getByRole("textbox")).toBeFocused();
    // 选预设只填字：回车不连带生成；填进去的字 Ctrl+Z 退得回。
    const box = prompt.getByRole("textbox");
    await page.keyboard.press("ArrowDown");
    await page.getByRole("menuitem", {name: /^扩写/u}).click();
    await expect.poll(() => promptText(box)).toBe("写得更展开，补上动作、神态与感官，情节不变");
    await expect(page.locator("[data-inline-ai-review]")).toHaveCount(0);
    await page.keyboard.press("Control+z");
    await expect.poll(() => promptText(box)).toBe("");
    await page.keyboard.type("对白别动");
    await prompt.locator("[data-inline-ai-presets]").click();
    await page.getByRole("menuitem", {name: /^短一点/u}).click();
    await expect.poll(() => promptText(box)).toBe("对白别动\n删掉多余修饰与解释，句子收短，节奏更紧");
    await expect(box).toBeFocused();
    await page.keyboard.press("Control+z");
    await expect.poll(() => promptText(box)).toBe("对白别动");
    await expect(page.locator("[data-inline-ai-review]")).toHaveCount(0);
    await clearPrompt(page, box);
    await page.keyboard.type("补一个指尖的动作");

    await endpointControl(endpoint.control).script({chunks: [REWRITTEN.slice(0, 9), REWRITTEN.slice(9)]});
    await page.keyboard.press("Enter");
    await expect(page.locator('[data-inline-ai-review="ready"]')).toBeVisible();
    await expect(added(page)).toContainText("指尖在桌沿上停了一下");
    // 新字就在那一句里，它和它前面的各段都没挪。
    const at = await prose(page).evaluate((root) => [...root.children].findIndex((block) => block.querySelector("ins") !== null));
    expect((await lines(page)).slice(0, at + 1)).toEqual(before.slice(0, at + 1));
    await expectClear(page, added(page));
    // 还没收下：正文文件一个字没动。
    expect(await disk()).toContain(ORIGINAL);

    // 读完直接回车。刚写完那一下的回车不算，所以按到收下为止。
    await expect(async () => {
        await page.keyboard.press("Enter");
        await expect(page.locator("[data-inline-ai-undo]")).toBeVisible({timeout: 300});
    }).toPass();
    await page.keyboard.press("Control+s");
    await expect.poll(disk).toContain(REWRITTEN);
    await expect(page.locator("[data-inline-ai-undo]")).toBeVisible();
    await prose(page).press("Control+z");
    await expect(prose(page)).not.toContainText("指尖在桌沿上停了一下");
    await page.keyboard.press("Control+s");
    await expect.poll(disk).not.toContain(REWRITTEN);
});

test("改稿没定就换章：正文照旧，回来还在原处；开着时别处按 Ctrl+J 回到框里，打的字不落进正文", async ({page}) => {
    await openChapter(page);
    await select(page, ORIGINAL);
    await page.keyboard.press("Control+j");
    await endpointControl(endpoint.control).script(REWRITTEN);
    await page.keyboard.press("Enter");
    await expect(added(page)).toContainText("指尖在桌沿上停了一下");
    await page.locator("[data-workbench-shell]").getByText("好哥哥真难当").first().click();
    await expect(prose(page)).not.toContainText(ORIGINAL);
    await expect(page.locator("[data-inline-ai-review]")).toHaveCount(0);
    await page.locator("[data-workbench-shell]").getByText("用钱说话").first().click();
    await expect(added(page)).toContainText("指尖在桌沿上停了一下");
    expect(await disk()).toContain(ORIGINAL);

    await prose(page).locator("p").last().click();
    await page.keyboard.press("Control+j");
    const box = page.locator("[data-inline-ai-review]").getByRole("textbox");
    await expect(box).toBeFocused();
    await page.keyboard.type("再短一点");
    await expect.poll(() => promptText(box)).toBe("再短一点");
    await page.locator("[data-inline-ai-reject]").click();
    await expect(prose(page)).not.toContainText("再短一点");
    await expect(added(page)).toHaveCount(0);
});

test("深度共创：`/` 把没写的拍排在最前，选它就在原地写，菜单开着时文末入口让开；退回后正文不变", async ({page}) => {
    await setAssist("deep");
    await openChapter(page);
    const before = await disk();
    // 深度共创缺省展开搭子，拍标要左边有地方才画：收起来。
    await page.getByRole("button", {name: "收起", exact: true}).click();
    await expect(page.locator("[data-inline-ai-beat-mark]").first()).toBeVisible();
    await expect(page.locator('[data-inline-ai-continue="beat"]')).toBeVisible();
    await page.locator("[data-inline-ai-pick]").click();
    await expect(page.getByRole("option").first()).toContainText("节拍 1");
    await expect(page.locator("[data-inline-ai-continue]")).toHaveCount(0);

    await endpointControl(endpoint.control).script("雨檐很窄。\n\n*她在等我先开口。*");
    await page.keyboard.press("Enter");
    await expect(page.locator('[data-inline-ai-review="ready"]')).toBeVisible();
    // 稿画在正文原处，框停在底部，不压着它。
    await expect(added(page).last()).toContainText("她在等我先开口。");
    await expectClear(page, added(page));
    // 心声不斜：强调换成楷体。
    const voice = added(page).locator("em", {hasText: "她在等我先开口"});
    await expect(voice).toHaveCSS("font-style", "normal");
    await page.locator("[data-inline-ai-reject]").click();
    await expect(prose(page)).not.toContainText("她在等我先开口。");
    await page.keyboard.press("Control+s");
    // 焦点离开正文时可能先存过一次带空段的：以按下保存之后落盘的为准。
    await expect.poll(disk).toBe(before);
});

test("近底时改写框在选区上面、往上长，正文不动；菜单放不下时从右往左收进“⋯”", async ({page}) => {
    await setAssist("light");
    await openChapter(page);
    const all = ["block", "bold", "italic", "strike", "code", "link", "text-color", "highlight", "ruby", "comment", "clear-format"];
    const shown = (): Promise<string[]> => page.locator("[data-selection-item]").evaluateAll((elements) => elements.map((element) => (element as HTMLElement).dataset.selectionItem!));
    await select(page, ORIGINAL);
    await page.keyboard.press("Shift");
    await expect.poll(shown).toEqual(all);
    await expect(page.locator("[data-selection-more]")).toHaveCount(0);

    await page.setViewportSize({width: 700, height: 800});
    await expect(page.locator("[data-selection-more]")).toBeVisible();
    const kept = await shown();
    expect(kept).toEqual(all.slice(0, kept.length));
    await page.locator("[data-selection-more]").click();
    await expect(page.getByRole("menuitem", {name: "清除格式"})).toBeVisible();
    await page.keyboard.press("Escape");

    await page.setViewportSize({width: 1440, height: 640});
    // 把选中的一行滚到稿面底边附近，再从菜单打开。
    await prose(page).evaluate((root) => {
        let scroller = root.parentElement!;
        while (!/auto|scroll/u.test(getComputedStyle(scroller).overflowY) || scroller.scrollHeight <= scroller.clientHeight) scroller = scroller.parentElement!;
        scroller.scrollTop += getSelection()!.getRangeAt(0).getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom + 40;
    });
    const before = await lines(page);
    await page.locator("[data-inline-ai-entry=rewrite]").click();
    const float = page.locator("[data-markdown-float]");
    await expect(float).toHaveAttribute("data-side", "above");
    // 菜单与改写框是同一块在变：按键打开也不另起一块。
    await page.keyboard.press("Escape");
    await expect(float).toHaveAttribute("data-mode", "menu");
    const same = await float.elementHandle();
    await page.keyboard.press("Control+j");
    await expect(float).toHaveAttribute("data-mode", "card");
    expect(await same!.evaluate((element) => element.isConnected)).toBe(true);
    await expect(float).toHaveAttribute("data-side", "above");
    await endpointControl(endpoint.control).script(REWRITTEN);
    await page.keyboard.press("Enter");
    await expect(page.locator('[data-inline-ai-review="ready"]')).toBeVisible();
    const card = (await float.boundingBox())!;
    const row = (await prose(page).locator("[data-draft-hunk]").first().boundingBox())!;
    expect(card.y + card.height).toBeLessThanOrEqual(row.y);
    await page.keyboard.press("Escape");
    await expect(float).toHaveAttribute("data-mode", "menu");
});

async function footOf(browser: Browser, assist: Assist): Promise<{foot: string | null; menu: boolean}> {
    await setAssist(assist);
    const page = await (await browser.newContext({viewport: {width: 1440, height: 900}, reducedMotion: "reduce"})).newPage();
    await openChapter(page);
    const foot = page.locator("[data-inline-ai-continue]");
    if (assist === "deep") await expect(foot).toBeVisible();
    await select(page, "星瑕决定从第二条开始。");
    await expect(page.getByRole("toolbar").filter({visible: true}).first()).toBeVisible();
    // 选区菜单画出来时章节内容早已到了，这时再读文末，“没有带子”才算数。
    const kind = await foot.count() === 0 ? null : await foot.getAttribute("data-inline-ai-continue");
    const menu = await page.locator("[data-inline-ai-entry]").count() > 0;
    await page.context().close();
    return {foot: kind, menu};
}

// 每一档要重新开一次页面，各自一条，不挤在一个总时限里。
for (const [assist, name, seen] of [
    ["manual", "纯手搓：什么入口都没有", {foot: null, menu: false}],
    ["light", "轻量协作：只有选区菜单的入口", {foot: null, menu: true}],
    ["deep", "深度共创：选区菜单有入口，文末摆着下一拍", {foot: "beat", menu: true}],
] as const) test(name, async ({browser}) => {
    expect(await footOf(browser, assist)).toEqual(seen);
});

test("批注页边给本章剧情、搭子让位；哪样开着都不盖住稿纸，页边也不压着收起的搭子", async ({page}) => {
    await setAssist("light");
    await openChapter(page);
    const cards = page.locator("[data-markdown-comment-margin] [data-markdown-comment-card]");
    const margin = page.getByRole("button", {name: "显示或隐藏批注页边"});
    const paper = async (): Promise<{left: number; right: number}> => {
        const box = (await prose(page).boundingBox())!;
        return {left: box.x, right: box.x + box.width};
    };
    await margin.click();
    await expect(cards.first()).toBeVisible();
    const card = (await cards.first().boundingBox())!;
    expect(card.x).toBeGreaterThan((await paper()).right);
    const capsule = (await page.locator("[data-companion-capsule]").boundingBox())!;
    expect(card.x + card.width).toBeLessThan(capsule.x);

    await page.getByRole("button", {name: "本章剧情", exact: true}).first().click();
    await expect(cards).toHaveCount(0);
    // 开关没动：按批注页边，占着的让开，页边回来。
    await margin.click();
    await expect(cards.first()).toBeVisible();
});

test("批注转入改写：选中它批注的字、意见填进要求；纸顶撤回助手落盘的一轮，能重做，磁盘跟着变", async ({page}) => {
    await setAssist("light");
    await openChapter(page);
    const cards = page.locator("[data-markdown-comment-margin] [data-markdown-comment-card]");
    if (await cards.count() === 0) await page.getByRole("button", {name: "显示或隐藏批注页边"}).click();
    await cards.first().hover();
    await cards.first().getByRole("button", {name: "按批注改写"}).click();
    await expect.poll(() => promptText(page.locator("[data-inline-ai-prompt]").getByRole("textbox"))).toBe("补一个小动作");
    expect(await selected(page)).toBe(COMMENTED);
    await page.locator("[data-inline-ai-cancel]").click();
    expect(await disk()).toContain(`<comment body="补一个小动作">${COMMENTED}</comment>`);

    await page.locator("[data-inline-ai-safety]").click();
    await expect(page.locator("[data-inline-ai-safety-panel]")).toContainText("加强质问的冷淡");
    const action = page.locator("[data-inline-ai-safety-action]");
    await action.click();
    await expect.poll(disk).not.toContain(ASSISTANT);
    await expect(prose(page)).not.toContainText("像在念一张收据");
    await expect(action).toHaveText("重做");
    await action.click();
    await expect.poll(disk).toContain(ASSISTANT);
    await expect(prose(page)).toContainText("像在念一张收据");
});

test("禅模式里改稿照常：小卡、选中菜单、改写框各在各的位置，Escape 一次收一层，收下与撤回不离开禅模式", async ({page}) => {
    await setAssist("light");
    await openChapter(page);
    await page.keyboard.press("F9");
    const bar = page.locator("[data-zen-bar]");
    await expect(bar).toBeVisible();

    // 停在名字上出小卡；接着选字，小卡当场收，菜单贴着选中的字。
    const name = prose(page).locator(".nb-mark-name").first();
    const card = page.locator("[data-annotation-card]");
    await name.hover();
    await expect(card).toHaveAttribute("data-state", "ready");
    await select(page, ORIGINAL);
    const menu = page.locator("[data-markdown-selection-menu]");
    await expect(menu).toBeVisible();
    await expect(card).toHaveCount(0);
    await name.hover();
    await frames(page);
    await expect(card).toHaveCount(0);

    await page.keyboard.press("Control+j");
    await expect(page.locator("[data-inline-ai-prompt]").getByRole("textbox")).toBeFocused();
    const held = (await prose(page).locator(".nb-markdown-held-selection").first().boundingBox())!;
    const box = (await page.locator("[data-markdown-float]").boundingBox())!;
    const gap = box.y >= held.y ? box.y - (held.y + held.height) : held.y - (box.y + box.height);
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThan(40);
    // Escape 先退改写框，再收菜单，都不退出禅模式。
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-inline-ai-prompt]")).toHaveCount(0);
    await expect(bar).toHaveCount(1);

    await select(page, ORIGINAL);
    await page.keyboard.press("Control+j");
    await page.keyboard.type("补一个指尖的动作");
    await endpointControl(endpoint.control).script({chunks: [REWRITTEN]});
    await page.keyboard.press("Enter");
    await expect(page.locator('[data-inline-ai-review="ready"]')).toBeVisible();
    await page.locator("[data-inline-ai-accept]").click();
    await expect(prose(page)).toContainText(REWRITTEN);
    await prose(page).press("Control+z");
    await expect(prose(page)).not.toContainText(REWRITTEN);
    await expect(bar).toHaveCount(1);
});

/** 选中 `chosen`（某一段里的字），按 Ctrl+J。在编辑器里选，不在页面上选：注音的读音画在字旁边，页面上的文字里夹着它。 */
async function circle(page: Page, chosen: string): Promise<void> {
    await prose(page).evaluate((root, wanted) => {
        interface TextBlock {readonly isTextblock: boolean; readonly textContent: string}
        const {editor} = root as HTMLElement & {editor: {state: {doc: {descendants(visit: (node: TextBlock, pos: number) => boolean): void}}; commands: {focus(): void; setTextSelection(range: {from: number; to: number}): void}}};
        let from = -1;
        editor.state.doc.descendants((node, pos) => {
            if (!node.isTextblock) return true;
            const at = node.textContent.indexOf(wanted);
            if (at >= 0) from = pos + 1 + at;
            return false;
        });
        if (from < 0) throw new Error(`正文里没有 ${wanted}`);
        editor.commands.focus();
        editor.commands.setTextSelection({from, to: from + wanted.length});
    }, chosen);
    await expect.poll(() => selected(page)).toBe(chosen);
    await page.keyboard.press("Control+j");
    await expect(line(page)).toBeFocused();
}
/** 把 `chosen` 改一版，等它写完。 */
async function rewrite(page: Page, chosen: string, reply: string, cut = false): Promise<void> {
    await circle(page, chosen);
    await page.keyboard.type("改一下");
    await endpointControl(endpoint.control).script({chunks: [reply], cut});
    await page.keyboard.press("Enter");
    await expect(page.locator('[data-inline-ai-review="ready"]')).toBeVisible();
}

test("写进文件的全文：拆段、停在半截、星号写法都不丢格式、不重字，Ctrl+Z 存盘后逐字回原样", async ({page}) => {
    await setAssist("light");
    await openChapter(page);
    await page.locator("[data-workbench-shell]").getByText("第 3 章").first().click();
    await expect(prose(page)).toContainText("雨檐很窄");
    const file = (): Promise<string> => readFile(join(book, MARKED), "utf8");
    const written = async (chosen: string, reply: string, was: string, now: string, cut = false): Promise<void> => {
        await rewrite(page, chosen, reply, cut);
        expect(await file()).toBe(MARKED_TEXT);
        await page.locator("[data-inline-ai-accept]").click();
        await page.keyboard.press("Control+s");
        await expect.poll(file).toBe(MARKED_TEXT.replace(was, now));
        await prose(page).press("Control+z");
        await page.keyboard.press("Control+s");
        await expect.poll(file).toBe(MARKED_TEXT);
    };
    const ruby = `<ruby text="shuí">谁</ruby>也没有先开口，水从檐角落下来。`;
    await written("雨檐很窄，谁也没有先开口，水从檐角落下来。", "雨檐很窄，\n谁也没有先开口，水从檐角落下来。", `雨檐很窄，${ruby}`, `雨檐很窄，\n\n${ruby}`);
    await written("他想起很久以前的那个夏天，也是这样的雨。", "他想起很久以前的\n那个夏天，也是这样的雨。", "**很久以前的那个夏天**", "**很久以前的**\n\n**那个夏天**");
    // 写到上限停在“，水”：停下的地方正好也是原文的字。
    await written("雨檐很窄，谁也没有先开口，水从檐角落下来。", "雨檐很窄，两个人站着，谁也没有先开口，水", "雨檐很窄，", "雨檐很窄，两个人站着，", true);
    await written("她在等我先开口。", "*她在等我开口。*", "*她在等我先开口。*", "*她在等我开口。*");
    // 作者写的星号还是字：重写这一段时只转义用得着的那一个，另一个单独一颗星本来就是字。
    await written("门上写着*请勿打扰*四个字，她敲了两下。", "门上写着*请勿打扰*四个字，她**只**敲了一下。", "打扰\\*四个字，她敲了两下。", "打扰*四个字，她**只**敲了一下。");
});

/** 把稿面滚到 `element` 的下缘离露出来那一块的上缘 `left` 像素：不大于 0 时它整个滚没了。 */
async function scrollPast(element: Locator, left: number): Promise<void> {
    await element.evaluate((node, bottom) => {
        let scroller = node.parentElement!;
        while (!/auto|scroll/u.test(getComputedStyle(scroller).overflowY) || scroller.scrollHeight <= scroller.clientHeight) scroller = scroller.parentElement!;
        scroller.scrollTop += node.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top - bottom;
    }, left);
    await expect(element).not.toBeInViewport();
}

test("一句话改几处：框停在底部，各处在正文原处出字；退一处、收一处、看不见时不收，最后一处停在半截；磁盘全文逐字对，撤回条整轮退回", async ({page}) => {
    await setAssist("light");
    await openChapter(page);
    await page.locator("[data-workbench-shell]").getByText("第 3 章").first().click();
    await expect(prose(page)).toContainText("雨檐很窄");
    const file = (): Promise<string> => readFile(join(book, MARKED), "utf8");
    // 矮一点，几处不能同时露在框上面。
    await page.setViewportSize({width: 1440, height: 420});
    for (const chosen of ["谁也没有先开口，", "半天没动", "很久以前的那个夏天", "她在等我先开口。"]) await circle(page, chosen);
    const places = page.locator("[data-inline-ai-place]");
    await expect(places).toHaveCount(4);
    await page.keyboard.type("都收一点");
    await endpointControl(endpoint.control).script({cut: true, chunks: [
        "<edit id=\"1\">谁也没开口，</edit>\n<ed", "it id=\"2\">一动不动</edit>\n<edit id=\"3\">很久以前的\n那个夏天</edit>", "\n<edit id=\"4\">她在等我，等我先",
    ]});
    await page.keyboard.press("Enter");
    const box = page.locator('[data-inline-ai-review="ready"]').getByRole("textbox");
    await expect(box).toBeVisible();
    expect(await file()).toBe(MARKED_TEXT);
    await expect(marks(page)).toHaveCount(4);
    await expect(marks(page).first()).toHaveAttribute("data-current", "true");
    await expectClear(page, added(page).first());

    // 滚走了：回车不收看不见的那一处，只滚回来。远远滚开的，和字刚好滚没、只剩行下小字露着的都一样。第一处只删字，看划掉的那几个。
    const gone = prose(page).locator("del").first();
    await expect(gone).toBeInViewport();
    for (const left of [-60, 0]) {
        await scrollPast(gone, left);
        await box.focus();
        // 刚写完那一下的回车不算，所以按到滚回来为止；万一收下了，处数就少了。
        await expect(async () => {
            await page.keyboard.press("Enter");
            await expect(gone).toBeInViewport({timeout: 300});
        }).toPass();
        await expect(marks(page)).toHaveCount(4);
    }

    // 退掉第二处，收下第一处。
    await goTo(page, "2");
    await page.locator("[data-inline-ai-reject]").click();
    await expect(marks(page)).toHaveCount(3);
    await goTo(page, "1");
    await page.locator("[data-inline-ai-accept]").click();
    await expect(marks(page)).toHaveCount(2);
    await page.keyboard.press("Control+s");
    const one = MARKED_TEXT.replace(`<ruby text="shuí">谁</ruby>也没有先开口，`, `<ruby text="shuí">谁</ruby>也没开口，`);
    await expect.poll(file).toBe(one);
    await clickBatch(page, "全部收下");
    await page.keyboard.press("Control+s");
    await expect.poll(file).toBe(one.replace("**很久以前的那个夏天**", "**很久以前的**\n\n**那个夏天**").replace("*她在等我先开口。*", "*她在等我，等我先开口。*"));
    await page.locator("[data-inline-ai-undo-action]").click();
    await page.keyboard.press("Control+s");
    await expect.poll(file).toBe(MARKED_TEXT);
});

test("续写的稿滚没了、光标那一段还露着：回车不收、Esc 不丢，只滚回来；收下前后每一段都不挪", async ({page}) => {
    await setAssist("light");
    await openChapter(page);
    const before = await disk();
    await page.setViewportSize({width: 1440, height: 420});
    await prose(page).press("Control+End");
    await page.keyboard.press("Control+j");
    await expect(page.locator("[data-inline-ai-prompt]").getByRole("textbox")).toBeFocused();
    await endpointControl(endpoint.control).script("她把卡推了回去。\n\n谁也没有再说话。");
    await page.keyboard.press("Enter");
    const box = page.locator('[data-inline-ai-review="ready"]').getByRole("textbox");
    await expect(box).toBeVisible();
    await expectClear(page, added(page).last());
    // 新写的是正文的墨色，靠淡底认出来。
    expect(await added(page).last().evaluate((node) => [getComputedStyle(node).color === getComputedStyle(node.closest("[data-editor-prose]")!.querySelector("p")!).color, getComputedStyle(node).backgroundColor !== "rgba(0, 0, 0, 0)"])).toEqual([true, true]);
    // 往回翻到稿子整个在框的下面，上一段还看得见。
    const last = prose(page).locator("> p").last();
    for (const key of ["Enter", "Escape"]) {
        const card = (await page.locator("[data-markdown-float]").boundingBox())!;
        await added(page).first().evaluate((node, top) => {
            let scroller = node.closest("[data-editor-prose]")!.parentElement!;
            while (!/auto|scroll/u.test(getComputedStyle(scroller).overflowY) || scroller.scrollHeight <= scroller.clientHeight) scroller = scroller.parentElement!;
            scroller.scrollTop += node.getBoundingClientRect().top - top;
        }, card.y);
        await expect(last).toBeInViewport();
        await box.focus();
        // 刚写完那一下的回车不算，所以按到滚回来为止；万一收下、丢掉了，框就没了。
        await expect(async () => {
            await page.keyboard.press(key);
            await expectClear(page, added(page).first());
        }).toPass();
        await expect(added(page)).toHaveCount(2);
        expect(await disk()).toBe(before);
    }
    const tops = (): Promise<number[]> => prose(page).evaluate((root) => {
        const at = [...root.querySelectorAll("p")].map((element) => element.getBoundingClientRect().top);
        return at.map((top) => Math.round(top - at[0]!));
    });
    const drawn = await tops();
    await page.locator("[data-inline-ai-accept]").click();
    await expect(added(page)).toHaveCount(0);
    expect(await tops()).toEqual(drawn);
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+s");
    await expect.poll(disk).toBe(before);
});

test("窄窗口里几处的“收下”整个点得到；全部退回以后能找回来", async ({page}) => {
    await setAssist("light");
    await openChapter(page);
    const before = await disk();
    await page.setViewportSize({width: 760, height: 800});
    for (const chosen of [ORIGINAL, "蛋糕在桌上放到半夜"]) await circle(page, chosen);
    await page.keyboard.type("改一下");
    await endpointControl(endpoint.control).script(`<edit id="1">${REWRITTEN}</edit><edit id='2'>蛋糕在桌上放到后半夜</edit>`);
    await page.keyboard.press("Enter");
    const accept = page.locator("[data-inline-ai-accept]");
    await expect(accept).toBeVisible();
    await expect.poll(() => accept.evaluate((button) => {
        const box = button.getBoundingClientRect();
        return [0.02, 0.5, 0.98].every((part) => button.contains(document.elementFromPoint(box.left + box.width * part, box.top + box.height / 2)));
    })).toBe(true);
    await clickBatch(page, "全部退回");
    await expect(added(page)).toHaveCount(0);
    await page.locator("[data-inline-ai-restore]").click();
    await expect(marks(page)).toHaveCount(2);
    await clickBatch(page, "全部收下");
    await page.keyboard.press("Control+s");
    await expect.poll(disk).toBe(before.replace(ORIGINAL, REWRITTEN).replace("蛋糕在桌上放到半夜", "蛋糕在桌上放到后半夜"));
    await page.locator("[data-inline-ai-undo-action]").click();
    await page.keyboard.press("Control+s");
    await expect.poll(disk).toBe(before);
});

test("没定的稿不会不声不响地没了：切去设定再回来还在；框滚出视野后回车、Esc 只滚回来；往改着的字里打字时框晃一下", async ({page}) => {
    await setAssist("light");
    await openChapter(page);
    const before = await disk();
    await rewrite(page, ORIGINAL, REWRITTEN);
    const scene = (name: string): Locator => page.locator("[data-titlebar-scenes]").getByText(name, {exact: true}).first();
    await scene("设定").click();
    await expect(added(page)).toHaveCount(0);
    await scene("写作").click();
    await expect(added(page)).toContainText("指尖在桌沿上停了一下");

    const box = page.locator("[data-inline-ai-review]").getByRole("textbox");
    const away = page.locator("[data-inline-ai-away]");
    await page.setViewportSize({width: 1440, height: 450});
    for (const key of ["Enter", "Escape"]) {
        await box.focus();
        await prose(page).hover({position: {x: 80, y: 20}, force: true});
        await page.mouse.wheel(0, -4000);
        await expect(away).toBeVisible();
        await page.keyboard.press(key);
        await expect(away).toHaveCount(0);
        await expect(added(page)).toContainText("指尖在桌沿上停了一下");
        await expect(added(page).first()).toBeInViewport();
    }
    await page.setViewportSize({width: 1440, height: 900});

    const changing = prose(page).locator("p", {hasText: COMMENTED});
    await changing.click({position: {x: 60, y: 10}});
    await page.keyboard.type("坏");
    await expect(page.locator("[data-markdown-float]")).toHaveAttribute("data-nudged", "");
    await expect(prose(page)).not.toContainText("坏");
    expect(await disk()).toBe(before);
});

test("分屏的另一栏改到那一句：这一次作废，能拿回文字", async ({page, context}) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await setAssist("light");
    await openChapter(page);
    const before = await disk();
    await rewrite(page, ORIGINAL, REWRITTEN);
    await page.locator('[data-editor-group-head-active] [data-title-action-key="own:split-right"]').click();
    const second = page.locator("[data-editor-prose]:visible").nth(1);
    await second.locator("p", {hasText: COMMENTED}).click({position: {x: 60, y: 10}});
    await page.keyboard.type("又");
    const lost = page.locator("[data-inline-ai-lost]");
    await expect(lost).toBeVisible();
    await expect(added(page)).toHaveCount(0);
    await lost.locator("[data-inline-ai-lost-copy]").click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(REWRITTEN);
    await second.press("Control+z");
    await page.keyboard.press("Control+s");
    await expect.poll(disk).toBe(before);
});

test("松烟墨收起条与呼吸式轻舱：贴底升落、没选字可接着写或再去圈字、选着字为第一处、分屏独立、禅模式与 520px/480px 窄区 0 重叠、非正文页不出现", async ({page}) => {
    await setAssist("light");
    await page.goto(new URL("/?project=book", server.url).href);
    // 欢迎页（没有正文）不出现松烟墨收起条
    await expect(page.locator("[data-inline-ai-dock]")).toHaveCount(0);

    // 打开无批注的第一章
    await page.locator("[data-workbench-shell]").getByText("好哥哥真难当").first().click();
    await expect(prose(page)).toContainText("煎蛋");
    const dock = page.locator("[data-inline-ai-dock]").first();
    await expect(dock).toBeVisible();
    await expect(dock).toHaveAttribute("data-kind", "idle");
    await expect(dock).toHaveAccessibleName(/打开行内编辑器/u);

    // 没选字点收起条：轻舱贴底升起，点收起回到松烟墨底条
    await dock.click();
    await expect(page.locator('[data-markdown-float][data-side="docked"]')).toBeVisible();
    await expect(dock).toHaveCount(0);

    // 没选字打开后也能再去正文选字圈上改写
    const sampleLine = await prose(page).locator("p").first().textContent();
    const snippet = sampleLine!.trim().slice(0, 8);
    await select(page, snippet);
    await expect(page.locator("[data-inline-ai-circle]")).toBeVisible();
    await page.locator("[data-inline-ai-circle]").click();
    await expect(page.locator("[data-inline-ai-place]")).toHaveCount(1);
    // 点收起回松烟墨底条
    await page.locator("[data-inline-ai-collapse]").click();
    await expect(dock).toBeVisible();
    await expect(page.locator("[data-inline-ai-prompt]")).toHaveCount(0);

    // 选着字点收起条：那几个字直接作为第一处；按 Esc 逐层收口（先收总览抽屉，再落回底条）
    await select(page, snippet);
    await dock.click();
    await expect(page.locator("[data-inline-ai-place]")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-inline-ai-places]")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(dock).toBeVisible();

    // 键盘可达：聚焦收起条按回车打开，再按 Esc 收起
    await dock.focus();
    await expect(dock).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator('[data-markdown-float][data-side="docked"]')).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dock).toBeVisible();

    // 分屏各管各的
    await page.locator('[data-editor-group-head-active] [data-title-action-key="own:split-right"]').click();
    const docks = page.locator("[data-inline-ai-dock]:visible");
    await expect(docks).toHaveCount(2);
    await docks.nth(0).click();
    await expect(page.locator('[data-markdown-float][data-side="docked"]')).toHaveCount(1);
    await expect(docks).toHaveCount(1);
    await page.locator("[data-inline-ai-collapse]").click();
    await expect(docks).toHaveCount(2);
    // 关掉右侧分屏
    await page.locator("[data-editor-tab-close]").last().click({force: true});
    await expect(docks).toHaveCount(1);

    // 禅模式可用
    await page.keyboard.press("F9");
    await expect(page.locator("[data-zen-bar]")).toBeVisible();
    await expect(dock).toBeVisible();
    await dock.click();
    await expect(page.locator('[data-markdown-float][data-side="docked"]')).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dock).toBeVisible();
    await page.keyboard.press("F9");
    await expect(page.locator("[data-zen-bar]")).toBeHidden();

    // 480px 窄编辑区可用：圈住正文时轻舱不把圈住的字全盖住，且不压右下角搭子
    await page.setViewportSize({width: 480, height: 800});
    await expect(dock).toBeVisible();
    await select(page, snippet);
    await dock.click();
    await expect(page.locator("[data-inline-ai-submit]")).toBeVisible();
    await expect.poll(async () => {
        const held = await prose(page).locator(".nb-markdown-held-selection").first().boundingBox();
        const card = await page.locator('[data-markdown-float][data-side="docked"]').boundingBox();
        if (held === null || card === null) return false;
        return held.y >= 0 && held.y < card.y;
    }).toBe(true);
    await page.locator("[data-inline-ai-collapse]").click();
    await expect(dock).toBeVisible();
    await page.setViewportSize({width: 1440, height: 900});
});

test("先标后改：标三处回车快存、点松烟墨条一起改（短批注带整句）、收两退一、一次撤回、刷新后状态还在；另有十一条批注分批不漏", async ({page}) => {
    await setAssist("light");
    const batchFile = join(book, BATCH_CHAPTER);
    const readBatch = (): Promise<string> => readFile(batchFile, "utf8");

    await page.goto(new URL("/?project=book", server.url).href);
    await page.locator("[data-workbench-shell]").getByText("先标后改").first().click();
    await expect(prose(page)).toContainText("星瑾轻哼一声叫了声“老哥”");

    // 标三处（第一处只标两个字“老哥”）：选中 -> Ctrl+Alt+M -> 写意见 -> 直接回车存下，光标回正文继续读
    const mark = async (phrase: string, body: string): Promise<void> => {
        await select(page, phrase);
        await page.keyboard.press("Control+Alt+m");
        const input = page.locator("[data-markdown-comment-card] textarea");
        await expect(input).toBeFocused();
        await input.fill(body);
        await page.keyboard.press("Enter");
        await expect(input).toHaveCount(0);
        await expect(prose(page)).toBeFocused();
    };
    await mark("老哥", "她只叫哥哥");
    await mark("看了一眼表", "补个抬腕动作");
    await mark("蛋糕已经塌了", "换个具体细节");

    // 收起条上显示未处理批注条数 3
    const dock = page.locator("[data-inline-ai-dock]").first();
    await expect(dock.locator("[data-inline-ai-dock-count]")).toContainText("3");

    // 打开后能看到三处和各自意见，再写一句管所有处的话一起改
    await dock.click();
    const places = page.locator("[data-inline-ai-place]");
    await expect(places).toHaveCount(3);
    await expect(places.nth(0)).toContainText("老哥");
    for (const [at, note] of ["她只叫哥哥", "补个抬腕动作", "换个具体细节"].entries()) await expect(places.nth(at).locator("input[data-inline-ai-place-note]")).toHaveValue(note);

    const promptBox = line(page);
    await promptBox.click();
    await page.keyboard.type("整体克制一点");
    const ctrl = endpointControl(endpoint.control);
    const readReqs = async (): Promise<unknown[]> => (await fetch(`${endpoint.control}/requests`)).json() as Promise<unknown[]>;
    const reqBefore = (await readReqs()).length;
    await ctrl.script(
        `<edit id="1">星瑾轻哼一声叫了声“哥哥”，转身进了屋。</edit>`
        + `<edit id="2">他抬腕看了一眼表，没有说话。</edit>`
        + `<edit id="3">桌上的蛋糕边缘已经发软。</edit>`,
    );
    await page.locator("[data-inline-ai-submit]").click();
    await expect(page.locator('[data-inline-ai-review="ready"]')).toBeVisible();

    // 确认发给模型的请求带上了完整句子、局部标出“老哥”、三处意见与总体要求
    const reqs = await readReqs();
    const sent = JSON.stringify(reqs.at(-1));
    expect(reqs.length).toBeGreaterThan(reqBefore);
    for (const part of ["星瑾轻哼一声叫了声“老哥”，转身进了屋。", "她只叫哥哥", "补个抬腕动作", "换个具体细节", "整体克制一点"]) {
        expect(sent).toContain(part);
    }

    // 退回第 2 处，一起收下第 1 与第 3 处（收两退一）
    await goTo(page, "2");
    await page.locator("[data-inline-ai-reject]").click();
    await expect(marks(page)).toHaveCount(2);
    await clickBatch(page, "全部收下");
    await expect(page.locator("[data-inline-ai-undo]")).toBeVisible();

    // 存盘核对：收下的两处标 done="true"，退回的一处留着
    await page.keyboard.press("Control+s");
    await expect.poll(readBatch).toContain(`body="她只叫哥哥"`);
    await expect.poll(readBatch).toContain(`done="true">哥哥</comment>`);
    await expect.poll(readBatch).toContain(`body="补个抬腕动作"`);
    const afterAccept = await readBatch();
    expect(afterAccept).toMatch(/<comment body="补个抬腕动作"[^>]*>看了一眼表<\/comment>/u);
    expect(afterAccept).not.toMatch(/body="补个抬腕动作"[^>]*done="true"/u);
    expect(afterAccept).toMatch(/body="换个具体细节"[^>]*done="true"/u);

    // 一次 Ctrl+Z 撤回：两处正文和批注一起回到收下前
    await prose(page).press("Control+z");
    await page.keyboard.press("Control+s");
    await expect.poll(readBatch).not.toContain(`done="true"`);
    await expect.poll(readBatch).toContain("老哥");
    await expect.poll(readBatch).toContain("蛋糕已经塌了");

    // 再重做、保存并刷新页面：刷新后收两退一的状态和底条条数（1）都在
    await prose(page).press("Control+y");
    await page.keyboard.press("Control+s");
    await expect.poll(readBatch).toContain(`done="true"`);
    await page.reload();
    await expect(prose(page)).toContainText("星瑾轻哼一声叫了声“哥哥”");
    await expect(prose(page)).toContainText("桌上的蛋糕边缘已经发软。");
    await expect(page.locator("[data-inline-ai-dock] [data-inline-ai-dock-count]").first()).toContainText("1");

    // 十一条批注：先载入前 10 条并明确提示还有 1 条待处理；收下前 10 条后底条显示 1 条继续改
    await page.locator("[data-workbench-shell]").getByText("十一条批注").first().click();
    await expect(prose(page)).toContainText("第11段里的词11结束。");
    await expect(page.locator("[data-inline-ai-dock] [data-inline-ai-dock-count]").first()).toContainText("11");
    await page.locator("[data-inline-ai-dock]").first().click();
    await expect(page.locator("[data-inline-ai-place]")).toHaveCount(10);
    await expect(page.locator("[data-inline-ai-overflow]")).toContainText("10");
    await expect(page.locator("[data-inline-ai-overflow]")).toContainText("1");

    await ctrl.script(Array.from({length: 10}, (_, i) => `<edit id="${String(i + 1)}">第${String(i + 1)}段里的新${String(i + 1)}结束。</edit>`).join(""));
    await page.locator("[data-inline-ai-submit]").click();
    await expect(page.locator('[data-inline-ai-review="ready"]')).toBeVisible();
    await clickBatch(page, "全部收下");
    await page.locator('[data-inline-ai-undo] button[aria-label="关闭提示"]').click();
    await expect(page.locator("[data-inline-ai-dock] [data-inline-ai-dock-count]").first()).toContainText("1");
    await page.locator("[data-inline-ai-dock]").first().click();
    await expect(page.locator("[data-inline-ai-place]")).toHaveCount(1);
    await expect(page.locator("[data-inline-ai-place] input[data-inline-ai-place-note]")).toHaveValue("意见11");
    await expect(page.locator("[data-inline-ai-overflow]")).toHaveCount(0);
});

test("同一场对话：正在写时补充、稍后发送，停下以后留着；刷新页面都在，点继续接着写；说过的能往回看", async ({page}) => {
    await setAssist("light");
    await openChapter(page);
    const before = await disk();
    const queue = page.locator("[data-inline-ai-queue] li[data-queued]");
    await circle(page, ORIGINAL);
    await page.keyboard.type("补一个指尖的动作");
    await endpointControl(endpoint.control).script({chunks: [REWRITTEN.slice(0, 9), REWRITTEN.slice(9)], pause: {after: 1, name: "first"}, broken: true});
    await page.keyboard.press("Enter");
    await expect(page.locator('[data-inline-ai-review="streaming"]')).toBeVisible();

    await line(page).click();
    await page.keyboard.type("别加新道具");
    await page.keyboard.press("Enter");
    await page.locator("[data-inline-ai-drawer-queue]").click();
    await expect(queue).toHaveText([/补充说明.*别加新道具/u]);
    await circle(page, "蛋糕在桌上放到半夜");
    await page.keyboard.type("收短");
    await page.keyboard.press("Control+Enter");
    if (await page.locator("[data-inline-ai-queue]").count() === 0) await page.locator("[data-inline-ai-drawer-queue]").click();
    await expect(queue).toHaveText([/补充说明.*别加新道具/u, /稍后发送.*收短/u]);

    // 停下：那句话回到框里，排着的留着且队列抽屉自动展开。
    await page.locator("[data-inline-ai-stop]").click();
    await expect(page.locator("[data-queued-head]")).toBeVisible();
    await expect.poll(() => promptText(line(page))).toBe("补一个指尖的动作");
    await expect(queue).toHaveCount(2);
    expect(await disk()).toBe(before);

    await page.reload();
    await expect(prose(page)).toContainText("星瑕决定从第二条开始");
    await expect(queue).toHaveCount(2);
    await expect(marks(page)).toHaveCount(2);
    await endpointControl(endpoint.control).script(REWRITTEN, "蛋糕在桌上放到后半夜");
    await page.locator("[data-queued-continue]").click();
    await expect(page.locator("[data-inline-ai-batch]")).toBeVisible();
    await expect(queue).toHaveCount(0);
    await clickBatch(page, "全部收下");
    await page.keyboard.press("Control+s");
    await expect.poll(disk).toBe(before.replace(ORIGINAL, REWRITTEN).replace("蛋糕在桌上放到半夜", "蛋糕在桌上放到后半夜"));
    await page.locator("[data-inline-ai-undo-action]").click();
    await page.keyboard.press("Control+s");
    await expect.poll(disk).toBe(before);

    await page.locator("[data-inline-ai-dock]").first().click();
    await page.locator("[data-inline-ai-drawer-thread]").click();
    await expect(page.locator("[data-inline-ai-turn]").last()).toContainText("收短");
});

test("R7 呼吸式轻舱：7 任务共用下拉、模型选择器、⤢ 大框、单处存为批注、1440/900/520 零遮挡改稿末行与零重叠写作搭子", async ({page}) => {
    await setAssist("light");
    await openChapter(page);

    // 1. 打开轻舱，核对空态无「打开到右栏」、无机械术语「当前行内会话」、7 种任务共用 DropdownMenu + 对话模式纯问答不改正文
    await page.locator("[data-inline-ai-dock]").first().click();
    await expect(page.locator("[data-inline-ai-promote]")).toHaveCount(0);
    await expect(page.locator("[data-inline-ai-rail]")).not.toContainText("当前行内会话");
    await page.locator("[data-inline-ai-task]").click();
    const taskItems = page.getByRole("menuitemradio");
    await expect(taskItems).toHaveCount(7);
    await page.getByRole("menuitemradio", {name: /^对话/u}).click();
    await line(page).click();
    await page.keyboard.type("这章两人为什么僵持？");
    await endpointControl(endpoint.control).script("星瑾介意哥哥瞒着自己偷偷打工，所以不愿碰那张卡。");
    await page.keyboard.press("Enter");
    await expect(page.locator("[data-inline-ai-reply]")).toContainText("星瑾介意哥哥瞒着自己偷偷打工");
    await expect(added(page)).toHaveCount(0);

    // 2. 核对共用 AgentRoleModelPicker 弹出层（align="start"）
    const modelSlot = page.locator("[data-inline-ai-model-picker]");
    if (await modelSlot.count() > 0) {
        await modelSlot.locator("button").first().click();
        await expect(page.locator("[data-role-model-popover], [role='dialog'], [role='listbox']").first()).toBeVisible();
        await page.keyboard.press("Escape");
    }

    // 3. ⤢ 一键放大多行编辑区：回车换行，Esc 逐层收口
    await page.locator("[data-inline-ai-expand]").click();
    await expect(page.locator("[data-inline-ai-box]")).toHaveClass(/is-expanded/);
    await line(page).click();
    await page.keyboard.type("第一行");
    await page.keyboard.press("Enter");
    await page.keyboard.type("第二行");
    await expect.poll(() => promptText(line(page))).toBe("第一行\n第二行");
    // 逐层 Esc：先关还开着的回复抽屉，再收起大编辑框
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-inline-ai-reply]")).toHaveCount(0);
    await expect(page.locator("[data-inline-ai-box]")).toHaveClass(/is-expanded/);
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-inline-ai-box]")).not.toHaveClass(/is-expanded/);
    await page.locator("[data-inline-ai-collapse]").click();

    // 4. 三档视口（1440 / 900 / 520）对照态：改稿末行距轻舱上缘留足安全距、轻舱居中对称且星璃自动让位 0 重叠
    await select(page, ORIGINAL);
    await page.locator("[data-inline-ai-dock]").first().click();
    await endpointControl(endpoint.control).script(REWRITTEN);
    await page.locator("[data-inline-ai-submit]").click();
    await expect(page.locator('[data-inline-ai-review="ready"]')).toBeVisible();

    for (const width of [1440, 900, 520]) {
        await page.setViewportSize({width, height: 820});
        await frames(page);
        await expect.poll(async () => {
            const card = await page.locator('[data-markdown-float][data-side="docked"]').boundingBox();
            const scroller = await page.locator(".markdown-control__scroller:visible").first().boundingBox();
            const ins = await added(page).last().boundingBox();
            const companion = await page.locator("[data-companion-capsule]").first().boundingBox();
            if (card === null || scroller === null || ins === null) return {ok: false, reason: "missing"};
            const clearGap = card.y - (ins.y + ins.height);
            const leftGap = card.x - scroller.x;
            const rightGap = (scroller.x + scroller.width) - (card.x + card.width);
            const centered = Math.abs(leftGap - rightGap) <= 4;
            const companionOverlap = companion !== null
                && !(card.x + card.width <= companion.x + 1 || card.x >= companion.x + companion.width - 1 || card.y + card.height <= companion.y + 1 || card.y >= companion.y + companion.height - 1);
            return {ok: clearGap >= 24 && centered && !companionOverlap, clearGap: Math.round(clearGap), leftGap: Math.round(leftGap), rightGap: Math.round(rightGap), companionOverlap};
        }).toMatchObject({ok: true});
    }
    await page.setViewportSize({width: 1440, height: 900});
    await page.locator("[data-inline-ai-reject]").click();
});

test("星璃悬浮球：双侧栏开着轻舱居中对称 + 自动让位零重叠 + 收起回弹 + 拖拽贴左并持久化", async ({page}) => {
    await setAssist("light");
    await openChapter(page);
    await page.setViewportSize({width: 1280, height: 820});

    // 打开右侧「本章剧情」右岛，形成左右双栏 + 中间约 600px 编辑区
    const cheat = page.locator('[data-scene-action="cheat"]');
    await cheat.click();
    const orb = page.locator("[data-companion-orb]").first();
    const capsule = page.locator("[data-companion-capsule]").first();
    await expect(capsule).toBeVisible();
    await expect(orb).toHaveAttribute("data-orb-side", "right");

    const restBox = (await capsule.boundingBox())!;

    // 展开底部轻舱：轻舱左右对称居中，星璃自动上移让位且 0 重叠
    await page.locator("[data-inline-ai-dock]").first().click();
    const cabin = page.locator('[data-markdown-float][data-side="docked"]');
    await expect(cabin).toBeVisible();
    await expect(orb).toHaveAttribute("data-orb-yielded", "true");
    await expect.poll(async () => {
        const card = await cabin.boundingBox();
        const scroller = await page.locator(".markdown-control__scroller:visible").first().boundingBox();
        const ball = await capsule.boundingBox();
        if (card === null || scroller === null || ball === null) return {ok: false};
        const leftGap = card.x - scroller.x;
        const rightGap = (scroller.x + scroller.width) - (card.x + card.width);
        const centered = Math.abs(leftGap - rightGap) <= 4;
        const clearAbove = ball.y + ball.height <= card.y - 8;
        return {ok: centered && clearAbove, leftGap: Math.round(leftGap), rightGap: Math.round(rightGap), gap: Math.round(card.y - (ball.y + ball.height))};
    }).toMatchObject({ok: true});

    // 收起轻舱：星璃平滑回到右下角原位
    await page.locator("[data-inline-ai-collapse]").click();
    await expect(page.locator("[data-inline-ai-dock]").first()).toBeVisible();
    await expect(orb).toHaveAttribute("data-orb-yielded", "false");
    await expect.poll(async () => {
        const now = await capsule.boundingBox();
        return now !== null && Math.abs(now.y - restBox.y) <= 4;
    }).toBe(true);

    // 拖拽星璃到编辑区左侧边缘松手吸附（不误展开浮窗），刷新后保持在左侧
    const start = (await capsule.boundingBox())!;
    const scrollerBox = (await page.locator(".markdown-control__scroller:visible").first().boundingBox())!;
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(scrollerBox.x + 40, scrollerBox.y + 240, {steps: 10});
    await page.mouse.up();

    await expect(page.locator("[data-writing-companion]")).toHaveAttribute("data-mode", "collapsed");
    await expect(orb).toHaveAttribute("data-orb-side", "left");

    await page.reload();
    await expect(prose(page)).toContainText("星瑕决定从第二条开始");
    await expect(page.locator("[data-companion-orb]").first()).toHaveAttribute("data-orb-side", "left");
    // 清理测试持久化的落位，避免影响后续用例
    await page.evaluate(() => window.localStorage.removeItem("nbook.agent.companion-orb.v1"));
});

test("在写作助手展开、连续多行打字、删字、切任务与收起全程不滚动正文（0px 偏移）", async ({page}) => {
    await setAssist("light");
    const chapterFile = join(book, CHAPTER);
    const originalFile = await readFile(chapterFile, "utf8");
    const extraParagraphs = Array.from({length: 30}, (_, index) => `第${String(index + 1)}段：窗外细雨未停，星瑕把茶杯放回桌面，听见楼道里传来轻轻的脚步声。`).join("\n\n");
    const longChapter = `${originalFile.replace(/<comment[^>]*>([\s\S]*?)<\/comment>/gu, "$1").trim()}\n\n${extraParagraphs}\n`;
    await writeFile(chapterFile, longChapter, "utf8");
    try {
        await openChapter(page);

        const scrollInfo = () => prose(page).evaluate((root) => {
            let scroller: HTMLElement | null = root.parentElement;
            while (scroller !== null && (!/auto|scroll/u.test(getComputedStyle(scroller).overflowY) || scroller.scrollHeight <= scroller.clientHeight)) {
                scroller = scroller.parentElement;
            }
            return scroller === null ? null : {top: Math.round(scroller.scrollTop), max: scroller.scrollHeight - scroller.clientHeight};
        });
        const setScrollTop = (top: number) => prose(page).evaluate((root, targetTop) => {
            let scroller: HTMLElement | null = root.parentElement;
            while (scroller !== null && (!/auto|scroll/u.test(getComputedStyle(scroller).overflowY) || scroller.scrollHeight <= scroller.clientHeight)) {
                scroller = scroller.parentElement;
            }
            if (scroller !== null) scroller.scrollTop = targetTop;
        }, top);

        await expect.poll(async () => (await scrollInfo())?.max ?? 0).toBeGreaterThan(400);

        for (const startScroll of [0, 200]) {
            await setScrollTop(startScroll);
            await frames(page);
            const before = (await scrollInfo())!.top;

            // 1. 展开底条
            await page.locator("[data-inline-ai-dock]").first().click();
            await expect(page.locator("[data-inline-ai-box]")).toBeVisible();
            await expect(page.locator("[data-inline-ai-guide]")).toHaveCount(0);
            await frames(page);
            expect((await scrollInfo())!.top).toBe(before);

            // 2. 聚焦输入并连续输入多段文字（含 Shift+Enter 换行增高）
            await line(page).click();
            await page.keyboard.type("帮我看看这一段的情绪收放是否自然");
            await page.keyboard.press("Shift+Enter");
            await page.keyboard.type("再补一个动作细节，让节奏慢下来");
            await page.keyboard.press("Shift+Enter");
            await page.keyboard.type("第三行继续补充氛围");
            await frames(page);
            expect((await scrollInfo())!.top).toBe(before);

            // 3. 删除文字并切换任务模式
            await page.keyboard.press("Control+a");
            await page.keyboard.press("Backspace");
            await page.locator("[data-inline-ai-task]").click();
            await page.getByRole("menuitemradio", {name: /^对话/u}).click();
            await frames(page);
            expect((await scrollInfo())!.top).toBe(before);

            // 4. 收起底条
            await page.locator("[data-inline-ai-collapse]").click();
            await expect(page.locator("[data-inline-ai-dock]").first()).toBeVisible();
            await frames(page);
            expect((await scrollInfo())!.top).toBe(before);
        }
    } finally {
        await writeFile(chapterFile, originalFile, "utf8");
    }
});

test("默认续写档多轮对话与内联思考：突发思考 600ms 反闪退、原地展开思考不藏回答、多轮轻对话流一键折展、0px 滚动偏移且可追问续写", async ({page}) => {
    await setAssist("light");
    const chapterFile = join(book, CHAPTER);
    const originalFile = await readFile(chapterFile, "utf8");
    // 去掉原批注以便点底条直接进入默认续写档
    const cleanChapter = originalFile.replace(/<comment[^>]*>([\s\S]*?)<\/comment>/gu, "$1");
    await writeFile(chapterFile, cleanChapter, "utf8");
    try {
        await openChapter(page);
        const beforeText = await prose(page).innerText();

        const scrollTopOf = () => prose(page).evaluate((root) => {
            let scroller: HTMLElement | null = root.parentElement;
            while (scroller !== null && (!/auto|scroll/u.test(getComputedStyle(scroller).overflowY) || scroller.scrollHeight <= scroller.clientHeight)) {
                scroller = scroller.parentElement;
            }
            return scroller === null ? 0 : Math.round(scroller.scrollTop);
        });
        const initialScrollTop = await scrollTopOf();

        await page.locator("[data-inline-ai-dock]").first().click();
        await expect(page.locator("[data-inline-ai-box]")).toBeVisible();
        // 前序用例共用同一服务端会话，若已有历史先点 `+` 新开话题，从干净 0 轮开始验证多轮轻对话流
        const newSessionBtn = page.locator("[data-inline-ai-new-session]");
        if (await newSessionBtn.count() > 0) {
            await newSessionBtn.click();
            await expect(page.locator("[data-inline-ai-drawer-thread]")).toHaveCount(0);
        }
        await expect(page.locator("[data-inline-ai-task]")).toContainText("续写");

        // 1) 脚本：先吐 2 段思考流并暂停，验证无需点击即在轻对话流原地展开实时滚动思考视口；放行后吐 `<reply>` 纯回答
        await endpointControl(endpoint.control).script({
            thinking: [
                "先梳理本章主线：星瑕办了两万块银行卡并订了草莓蛋糕。",
                "用户是在询问本章内容概括，而非要求续写正文，应当通过 reply 直接回答。",
            ],
            chunks: [
                "<reply>这一章写了**星瑕**办卡买蛋糕想弥补妹妹，",
                "但星瑾因当年失联仍心存芥蒂，最终两人不欢而散。</reply>",
            ],
            pause: {after: 2, name: "live-think-e2e"},
        });

        await line(page).click();
        await page.keyboard.type("这一章写了什么？");
        await page.keyboard.press("Enter");

        const liveThink = page.locator("[data-inline-ai-thinking-live]");
        await expect(liveThink).toBeVisible();
        await expect(liveThink).toContainText("先梳理本章主线");
        await expect(added(page)).toHaveCount(0);
        expect(await scrollTopOf()).toBe(initialScrollTop);

        // 2) 放行进入纯回复：回复以 Markdown 排版直接落于宣纸面，600ms 反闪退结束后思考视口自动平滑折回回答正上方单行
        await fetch(`${endpoint.control}/resume`, {method: "POST", body: JSON.stringify({name: "live-think-e2e"})});
        const firstReply = page.locator("[data-inline-ai-reply]").first();
        await expect(firstReply).toContainText("星瑕办卡买蛋糕想弥补妹妹");
        await expect(firstReply).toContainText("两人不欢而散");
        await expect(liveThink).toHaveCount(0, {timeout: 3000});
        await expect(page.locator("[data-inline-ai-review]")).toHaveCount(0);
        await expect(added(page)).toHaveCount(0);
        expect(await prose(page).innerText()).toBe(beforeText);

        // 3) 原地点击思考行展开全文：回答依然同屏可见，绝不隐藏下方回答
        await page.locator("[data-inline-ai-thinking-toggle]").first().click();
        await expect(page.locator("[data-inline-ai-thinking-full]").first()).toContainText("而非要求续写正文");
        await expect(firstReply).toBeVisible();

        // 4) 第二轮短突发思考（无暂停，模拟 Gemini 突发）：思考视口在 600ms 反闪退期可见，随后折回单行；多轮连续可见且可一键折展
        await endpointControl(endpoint.control).script({
            thinking: ["结合上文伏笔给出一个自然推进建议。"],
            chunks: ["<reply>可以让星瑾在收走蛋糕盒时意外看到那张小票，心里松动一丝。</reply>"],
        });
        await line(page).click();
        await page.keyboard.type("后面怎么写比较好？");
        await page.keyboard.press("Enter");
        await expect(page.locator("[data-inline-ai-turn]")).toHaveCount(2);
        await expect(page.locator("[data-inline-ai-reply]").nth(1)).toContainText("意外看到那张小票");
        await expect(page.locator("[data-inline-ai-drawer-thread]")).toContainText("2 轮");
        expect(await scrollTopOf()).toBe(initialScrollTop);

        // 一键折展对话流
        await page.locator("[data-inline-ai-drawer-thread]").click();
        await expect(page.locator("[data-inline-ai-thread]")).toHaveCount(0);
        await page.locator("[data-inline-ai-drawer-thread]").click();
        await expect(page.locator("[data-inline-ai-turn]")).toHaveCount(2);
        expect(await scrollTopOf()).toBe(initialScrollTop);

        // 5) 追问要求写入：自然切回写入正文，进入对照态后自动收折对话流释放稿纸视野
        await endpointControl(endpoint.control).script("<edit id=\"1\">桌角还沾着一点化开的淡黄奶油，没人去擦。</edit>");
        await line(page).click();
        await page.keyboard.type("好，按刚才的氛围往下续写一句");
        await page.keyboard.press("Enter");
        await expect(page.locator('[data-inline-ai-review="ready"]')).toBeVisible();
        await expect(page.locator("[data-inline-ai-thread]")).toHaveCount(0);
        await expect(added(page)).toContainText("桌角还沾着一点化开的淡黄奶油");
        await page.locator("[data-inline-ai-reject]").click();
    } finally {
        await writeFile(chapterFile, originalFile, "utf8");
    }
});
