/**
 * 写作的一整圈（docs/specs/writing/record.md）：从目录里新建一章、写粗纲、记节拍（或从粗纲拆出来，docs/specs/plot/split.md）、看细纲、写正文、收下，节拍自动记成已写，接着写下一章，直到
 * 两章都写完；中间停在半截、撤回、没对成、刷新各来一次。真实 Chrome、生产构建、真实的服务端与磁盘，模型是本机的假端点：它真去读发来的正文，
 * 句子不在就答没写到。每走一步都核对磁盘上的全文，与目录、粗纲、细纲、底栏四处的说法。
 */

import {readdir} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";

import {box, cheat, goChapter, matchButton, pickWay, progress, prose, selectParagraph, showOutline, writeButton, writingVenue} from "./support/chapter-writing";
import type {WritingVenue} from "./support/chapter-writing";

test.use({viewport: {width: 1440, height: 900}});
test.setTimeout(240_000);

/** 一章的计划：每条节拍与它写成的那一句。 */
interface Draft {
    readonly name: string;
    readonly rough: string;
    readonly beats: readonly {readonly text: string; readonly line: string}[];
}
/** 建好了的一章，`id` 是它的章号。 */
interface Plan extends Draft {
    readonly id: string;
}
const UMBRELLA: Draft = {
    name: "旧伞", rough: "下雨，星瑾没带伞。星瑕去校门口等，两个人一路没说话，到家才开口。",
    beats: [
        {text: "星瑕在校门口等星瑾", line: "星瑕站在校门口的雨棚底下，手里攥着那把旧伞。"},
        {text: "两个人撑一把伞走回家", line: "伞小，星瑾往外让了半步，肩膀湿了一片。"},
        {text: "星瑾先开口问晚饭", line: "“晚上吃什么？”星瑾换着鞋，没有抬头。"},
    ],
};
const DINNER: Draft = {
    name: "晚饭", rough: "星瑕做饭，糊了一锅。星瑾吃完了，没说好吃。",
    beats: [
        {text: "星瑕把菜炒糊了", line: "锅底黑了一圈，星瑕拿铲子刮，越刮越响。"},
        {text: "星瑾把一碗饭吃完了", line: "星瑾把碗放进水池，碗是空的。"},
    ],
};
const EXTRA = "雨下到半夜才停。";
const lines = (plan: Draft): readonly string[] => plan.beats.map((beat) => beat.line);

let venue: WritingVenue;
test.beforeAll(async () => {
    venue = await writingVenue("chapter-record");
});
test.afterAll(async () => {
    await venue.close();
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
    await venue.control("/reset");
    expect(errors).toEqual([]);
});

const accept = (page: Page) => box(page).locator("[data-inline-ai-accept]");
const ready = (page: Page) => expect(box(page)).toHaveAttribute("data-phase", "ready");
const notice = (page: Page, text: string | RegExp) => page.locator("[data-notification-stack] [role='status']").filter({hasText: text});
const row = (page: Page, plan: Plan) => page.locator(`[data-chapters-view] [data-chapter="${plan.id}"]`);
const BINDER = "manuscripts.binder";
const body = async (plan: Plan): Promise<string> => (await venue.disk(join(BINDER, `${plan.id.padStart(5, "0")}-${plan.name}.md`))).trim();

/** 这一章此刻：正文、每条节拍写了没有，目录、粗纲、细纲三处说的是不是一样。 */
async function expectChapter(page: Page, plan: Plan, state: {readonly prose: readonly string[]; readonly written: readonly boolean[]; readonly progress: "blank" | "outline" | "writing" | "written"}): Promise<void> {
    await expect.poll(() => body(plan)).toBe(state.prose.join("\n\n"));
    const marks = state.written.map((written) => (written ? "已写" : "未写"));
    const outline = cheat(page).locator("[data-cheat-outline-beat]");
    await expect.poll(() => outline.evaluateAll((beats) => beats.map((beat) => (beat.querySelector("[data-written]") === null ? "未写" : "已写")))).toEqual(marks);
    // 粗纲那一页只是收着，说法同样要跟上。
    await expect.poll(() => cheat(page).locator("[data-cheat-beat]").evaluateAll((beats) => beats.map((beat) => (beat.getAttribute("data-cheat-status") === "written" ? "已写" : "未写")))).toEqual(marks);
    await expect(row(page, plan)).toHaveAttribute("data-progress", state.progress);
    const left = state.written.filter((written) => !written).length;
    await expect(row(page, plan).locator("[data-chapter-beats-mark]")).toContainText(left === 0 ? "节拍都写了" : `${String(left)} 条未写`);
}

/** 在目录里接着上一章新建，右边打开它的粗纲。 */
async function newChapter<T extends Draft>(page: Page, after: string, draft: T): Promise<T & Plan> {
    await page.locator(`[data-chapters-view] [data-chapter="${after}"]`).click({button: "right"});
    await page.getByRole("menuitem", {name: "在后面新建章"}).click();
    await page.keyboard.type(draft.name);
    await page.keyboard.press("Enter");
    const created = async (): Promise<string | undefined> => (await readdir(join(venue.book, BINDER))).find((name) => name.endsWith(`-${draft.name}.md`));
    await expect.poll(created).toBeDefined();
    const plan = {...draft, id: String(Number((await created())!.slice(0, 5)))};
    await expect(row(page, plan)).toHaveAttribute("data-progress", "blank");
    const toggle = page.locator('[data-titlebar-scene-action="cheat"]');
    if (await toggle.getAttribute("aria-pressed") !== "true") await toggle.click();
    await expect(cheat(page)).toHaveAttribute("data-cheat-chapter", plan.id);
    await page.locator('[data-tab-value="write"]:visible').click();
    return plan;
}

/** 新建一章，写粗纲、自己记节拍，停在细纲页。 */
async function planChapter(page: Page, after: string, draft: Draft): Promise<Plan> {
    const plan = await newChapter(page, after, draft);
    await cheat(page).locator("[data-cheat-draft-text]").fill(plan.rough);
    // 粗纲写了字，底栏给的是“拆出节拍”；自己记从“更多”进。
    await page.locator("[data-cheat-more]:visible").click();
    await page.getByRole("menuitem", {name: "记一条节拍"}).click();
    const add = cheat(page).locator("[data-cheat-add-text]");
    for (const [at, beat] of plan.beats.entries()) {
        await add.fill(beat.text);
        await add.press("Enter");
        await expect(cheat(page).locator("[data-cheat-beat]")).toHaveCount(at + 1);
    }
    await cheat(page).locator('[data-cheat-next="outline"]').click();
    await expect(cheat(page).locator("[data-cheat-outline-beat]")).toHaveCount(plan.beats.length);
    await expectChapter(page, plan, {prose: [], written: plan.beats.map(() => false), progress: "outline"});
    return plan;
}

test("从空章写到两章都写完：收下就记成已写，停在半截只记写到的，接着写只给剩下的；一步能撤，撤了不自己记回来，刷新还在", async ({page}) => {
    await venue.matches(Object.fromEntries([...UMBRELLA.beats, ...DINNER.beats].map((beat) => [beat.text, beat.line])));
    await page.goto(new URL("/?project=book", venue.server.url).href);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online", {timeout: 60_000});
    await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-mode-ready", "true");
    const four = await planChapter(page, "3", UMBRELLA);
    const [first, second, third] = lines(four) as [string, string, string];

    // 写到一半停下，收下半截：写到的那条记上，别的留着。
    await expect(writeButton(page)).toHaveText("写正文");
    await venue.reply({chunks: [first, `\n\n${second.slice(0, 5)}`, "后面没有写出来"], pause: {after: 2, name: "半截"}});
    await writeButton(page).click();
    await expect(prose(page)).toContainText(second.slice(0, 5));
    await expectChapter(page, four, {prose: [], written: [false, false, false], progress: "outline"});
    await box(page).locator("[data-inline-ai-stop]").click();
    await ready(page);
    await accept(page).click();
    await expectChapter(page, four, {prose: [first, second.slice(0, 5)], written: [true, false, false], progress: "writing"});
    // 右边开着：底栏说，不弹通知，也不并进正文底下那一条。
    await expect(progress(page)).toHaveText("对上 1 条节拍");
    await expect(notice(page, "对上")).toHaveCount(0);

    // 接着写：写过的那条不再交给写手，收下以后只补新的。
    await expect(writeButton(page)).toHaveText("继续写正文");
    const before = (await venue.asked()).length;
    await venue.reply(`${second.slice(5)}\n\n${third}`);
    await writeButton(page).click();
    await ready(page);
    const asked = (await venue.asked())[before]!;
    expect(four.beats.map((beat) => asked.includes(beat.text))).toEqual([false, true, true]);
    await accept(page).click();
    await expectChapter(page, four, {prose: [first, second, third], written: [true, true, true], progress: "written"});
    await expect(progress(page)).toHaveText("对上 2 条节拍");
    await expect(writeButton(page)).toHaveCount(0);

    // 撤回的是这一次记的两条，正文一字不动，半截那次记的还在。作者接着写别的，它也不自己记回来。
    await cheat(page).locator("[data-cheat-undo-match]").click();
    await expectChapter(page, four, {prose: [first, second, third], written: [true, false, false], progress: "writing"});
    await expect(matchButton(page)).toHaveText("对上正文");
    await prose(page).click();
    await page.keyboard.press("Control+End");
    await page.keyboard.press("Enter");
    await page.keyboard.type(EXTRA);
    await page.keyboard.press("Control+s");
    await expectChapter(page, four, {prose: [first, second, third, EXTRA], written: [true, false, false], progress: "writing"});
    await page.reload();
    await expect(prose(page)).toContainText(EXTRA);
    await showOutline(page, four.id);
    await expectChapter(page, four, {prose: [first, second, third, EXTRA], written: [true, false, false], progress: "writing"});

    // 作者点“对上正文”：头一次模型没额度，说一句、正文与节拍都不动；再对一次就好。
    await venue.control("/scriptFor", {text: "<beats>", replies: [{status: 402}]});
    await matchButton(page).click();
    await expect(progress(page)).toHaveAttribute("data-cheat-write", "match-failed");
    await expect(progress(page)).toContainText("额度用完了");
    // 去设置里才解决得了，底栏又没有去设置的地方：弹一条带着。
    const broke = notice(page, "节拍没对上正文");
    await expect(broke.getByRole("button", {name: "去设置"})).toBeVisible();
    await expectChapter(page, four, {prose: [first, second, third, EXTRA], written: [true, false, false], progress: "writing"});
    await matchButton(page).click();
    await expectChapter(page, four, {prose: [first, second, third, EXTRA], written: [true, true, true], progress: "written"});
    await expect(progress(page)).toHaveText("对上 2 条节拍");
    await expect(broke).toHaveCount(0);

    // 下一章：收下以后把右边收起来，对上几条就并进正文底下那一条，两个撤回各管各的。
    const five = await planChapter(page, four.id, DINNER);
    await expect(writeButton(page)).toHaveText("写正文");
    await venue.reply(lines(five).join("\n\n"));
    await writeButton(page).click();
    await ready(page);
    await venue.control("/holdFor", {text: "<beats>"});
    await accept(page).click();
    await page.locator('[data-titlebar-scene-action="cheat"]').click();
    await expect(cheat(page)).toHaveCount(0);
    await venue.control("/holdFor/release", {text: "<beats>"});
    const said = page.locator("[data-inline-ai-undo]:visible");
    await expect(said).toContainText("已写进正文 · 对上 2 条节拍");
    await said.hover();
    await expect(said.locator("button").filter({hasText: "撤回"})).toHaveText([/撤回正文/u, "撤回对上"]);
    await expect(notice(page, "对上")).toHaveCount(0);
    await said.locator("[data-inline-ai-undo-match]").click();
    await expect(row(page, five).locator("[data-chapter-beats-mark]")).toContainText("2 条未写");
    await expect.poll(() => body(five)).toBe(lines(five).join("\n\n"));

    // 去别的章等着：这一章对完了弹一条通知，通知里也撤得了。
    await showOutline(page, five.id);
    await venue.control("/holdFor", {text: "<beats>"});
    await matchButton(page).click();
    await expect(progress(page)).toHaveAttribute("data-cheat-write", "matching");
    await goChapter(page, four.id);
    await venue.control("/holdFor/release", {text: "<beats>"});
    await expect(notice(page, "对上 2 条节拍").getByRole("button", {name: "撤回对上"})).toBeVisible();
    await goChapter(page, five.id);
    await showOutline(page, five.id);
    await expectChapter(page, five, {prose: lines(five), written: [true, true], progress: "written"});
    await expect(progress(page)).toHaveText("对上 2 条节拍");

    // 每次对都是后台任务里的一条，写着是哪一章；上一章没有跟着变。
    await page.reload();
    await goChapter(page, four.id);
    await showOutline(page, four.id);
    await expectChapter(page, four, {prose: [first, second, third, EXTRA], written: [true, true, true], progress: "written"});
    await expect(row(page, five)).toHaveAttribute("data-progress", "written");
});

test("作者自己写的一章：点“对上正文”才对，对上以后删一段、撤销，节拍跟着退回又标上；整段重写以后要再对", async ({page}) => {
    await venue.matches(Object.fromEntries(UMBRELLA.beats.map((beat) => [beat.text, beat.line])));
    await page.goto(new URL("/?project=book", venue.server.url).href);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online", {timeout: 60_000});
    await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-mode-ready", "true");
    const own = await planChapter(page, "3", {...UMBRELLA, name: "手写"});
    await prose(page).click();
    for (const [at, line] of lines(own).entries()) {
        if (at > 0) await page.keyboard.press("Enter");
        await page.keyboard.type(line);
    }
    await page.keyboard.press("Control+s");
    await expect(matchButton(page)).toHaveText("对上正文");
    await expectChapter(page, own, {prose: lines(own), written: [false, false, false], progress: "writing"});
    await matchButton(page).click();
    await expectChapter(page, own, {prose: lines(own), written: [true, true, true], progress: "written"});

    await selectParagraph(page, prose(page).locator("p").nth(1));
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Control+s");
    await expectChapter(page, own, {prose: [own.beats[0]!.line, own.beats[2]!.line], written: [true, false, true], progress: "writing"});
    await expect(writeButton(page)).toHaveText("继续写正文");
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+s");
    await expectChapter(page, own, {prose: lines(own), written: [true, true, true], progress: "written"});

    // 换个写法重写这一段：认不出是同一句，退回未写；作者觉得写过，从菜单里再对一次。
    const other = "星瑾把伞柄推回去，自己走在雨里。";
    await venue.matches({...Object.fromEntries(own.beats.map((beat) => [beat.text, beat.line])), [own.beats[1]!.text]: other});
    await selectParagraph(page, prose(page).locator("p").nth(1));
    await page.keyboard.type(other);
    await page.keyboard.press("Control+s");
    const rewritten = [own.beats[0]!.line, other, own.beats[2]!.line];
    await expectChapter(page, own, {prose: rewritten, written: [true, false, true], progress: "writing"});
    await pickWay(page, "对上正文");
    await expectChapter(page, own, {prose: rewritten, written: [true, true, true], progress: "written"});
});

/** 从粗纲拆出来的一章：三条写进正文以后粗纲又改，写过的不动，没写的跟着变。 */
const STATION: Draft = {
    name: "车站", rough: "星瑕一个人去了车站。星瑕把三百块钱塞给星瑾。星瑾转身就走了。夜里下起了雨。",
    beats: [
        {text: "星瑕逃了课去车站", line: "下午第一节课的铃响过，星瑕已经站在车站的牌子底下。"},
        {text: "星瑕把三百块钱塞给星瑾", line: "他把三张一百的折成一小块，塞进星瑾手里。"},
        {text: "星瑾摔了杯子才走", line: "星瑾把杯子摔在地上，头也不回地上了车。"},
        {text: "夜里下起了大雪", line: "夜里雪落得很密，路灯底下白茫茫一片。"},
        {text: "星瑾在楼下等到天亮", line: "星瑾没有上楼，在楼道口一直坐到天亮。"},
    ],
};

test("从粗纲到写完：拆出节拍、改两条、写注释、写正文、收下就标成已写；改了粗纲再更新，写过的一字不动，没写的跟着变，接着写完", async ({page}) => {
    const [went, paid, left, snowed, waited] = STATION.beats.map((beat) => beat.text) as [string, string, string, string, string];
    const people = ["星瑕", "星瑾"];
    const pays = (words: string, amount: number) => ({text: `星瑕把${words}块钱塞给星瑾`, people, pays: {from: "星瑕", to: "星瑾", amount}});
    await venue.matches(Object.fromEntries(STATION.beats.map((beat) => [beat.text, beat.line])));
    await venue.splits({
        车站: {text: "星瑕一个人去了车站", people: ["星瑕"]}, 三百块钱: pays("三百", 300), 五百块钱: pays("五百", 500),
        头也不回: {text: "星瑾头也不回地转身就走了", people: ["星瑾"]}, 转身就走: {text: "星瑾转身就走了", people: ["星瑾"]}, 下起了雨: {text: "夜里下起了雨"}, 大雪: {text: snowed}, 冻雨: {text: "夜里下起了冻雨"}, 等到天亮: {text: waited, people: ["星瑾"]},
    });
    await page.goto(new URL("/?project=book", venue.server.url).href);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online", {timeout: 60_000});
    await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-mode-ready", "true");
    const mine = await newChapter(page, "3", STATION);
    const rows = cheat(page).locator("[data-cheat-beat]");
    const row = (text: string) => rows.filter({hasText: text});
    const done = cheat(page).locator("[data-cheat-split-done]");
    /** 翻到粗纲那张，写成 `rough`，点主按钮，等拆完。 */
    const split = async (rough: string): Promise<void> => {
        await page.locator('[data-tab-value="write"]:visible').click();
        if (await cheat(page).locator('[data-cheat-turn="draft"]').count() > 0) await cheat(page).locator('[data-cheat-turn="draft"]').click();
        await cheat(page).locator("[data-cheat-draft-text]").fill(rough);
        await cheat(page).locator('[data-cheat-split="split"]').click();
        await expect(done).toBeVisible();
    };
    const before = (await venue.plot(mine.id)).value;

    // 粗纲拆成四条，改两条，给一条写注释。
    await split(mine.rough);
    await expect(done).toContainText("拆出 4 条 · 1 条改设定");
    for (const [old, now] of [["星瑕一个人去了车站", went], ["星瑾转身就走了", left]] as const) {
        await row(old).locator("[data-cheat-toggle]").dblclick();
        await cheat(page).locator("[data-cheat-edit-text]").fill(now);
        await cheat(page).locator("[data-cheat-edit-text]").press("Enter");
        await expect(row(now)).toHaveCount(1);
    }
    await row(paid).locator("[data-cheat-toggle]").click();
    await row(paid).locator('[data-cheat-act="note"]').click();
    await row(paid).locator("[data-note-text]").fill("这里压着写");
    await row(paid).locator("[data-note-save]").click();
    await expect(row(paid).locator("[data-note-body]")).toHaveText(["这里压着写"]);
    const planned = await venue.plot(mine.id);
    expect(planned.beats.map((beat) => beat.text)).toEqual([went, paid, left, "夜里下起了雨"]);
    expect(planned.value).toBe(before - 300);

    // 写正文、收下：写到的三条标成已写，注释也交给了写手。
    const [first, second, third, fourth, fifth] = lines(mine) as [string, string, string, string, string];
    await showOutline(page, mine.id);
    await expect(writeButton(page)).toHaveText("写正文");
    await venue.reply([first, second, third].join("\n\n"));
    await writeButton(page).click();
    await ready(page);
    expect((await venue.asked()).at(-1)).toContain("这里压着写");
    await accept(page).click();
    await expectChapter(page, mine, {prose: [first, second, third], written: [true, true, true, false], progress: "writing"});
    await expect(progress(page)).toHaveText("对上 3 条节拍，还有 1 条没认出来");

    // 粗纲四句全改，又加一句：写过的三条连存款都不动，没写的那条跟着变，新的一条排在最后。底栏先说拆了什么，不同时说对上几条。
    await split("星瑕一早去了车站。星瑕把五百块钱塞给星瑾。星瑾头也不回地转身就走了。夜里下起了大雪。星瑾在楼下等到天亮。");
    await expect(done).toHaveText("拆出 1 条 · 改了 1 条 · 3 条你改过，没动");
    await expect(cheat(page).locator("[data-cheat-undo-match]")).toHaveCount(0);
    const updated = await venue.plot(mine.id);
    expect(updated.beats.map((beat) => beat.text)).toEqual([went, paid, left, snowed, waited]);
    expect(updated.beats.slice(0, 4).map((beat) => beat.id)).toEqual(planned.beats.map((beat) => beat.id));
    expect(updated.value).toBe(before - 300);
    await expect(row(paid).locator("[data-note-body]")).toHaveText(["这里压着写"]);
    await expectChapter(page, mine, {prose: [first, second, third], written: [true, true, true, false, false], progress: "writing"});

    // 接着写：只交给写手剩下的两条，收下以后都写完了。
    await showOutline(page, mine.id);
    await expect(writeButton(page)).toHaveText("继续写正文");
    await venue.reply([fourth, fifth].join("\n\n"));
    await writeButton(page).click();
    await ready(page);
    const asked = (await venue.asked()).at(-1)!;
    expect([went, paid, left, snowed, waited].map((beat) => asked.includes(beat))).toEqual([false, false, false, true, true]);
    await accept(page).click();
    await expectChapter(page, mine, {prose: lines(mine), written: [true, true, true, true, true], progress: "written"});
    await expect(progress(page)).toHaveText("对上 2 条节拍");

    // 都写完了再改粗纲：一条也不动。刷新以后还是这样。
    await split("星瑕一早去了车站。星瑕把五百块钱塞给星瑾。星瑾头也不回地转身就走了。夜里下起了冻雨。星瑾在楼下等到天亮。");
    await expect(done).toHaveText("1 条你改过，没动");
    expect(await venue.plot(mine.id)).toEqual(expect.objectContaining({value: before - 300, beats: updated.beats.map((beat) => expect.objectContaining({id: beat.id, text: beat.text}))}));
    await page.reload();
    await goChapter(page, mine.id);
    await showOutline(page, mine.id);
    await expectChapter(page, mine, {prose: lines(mine), written: [true, true, true, true, true], progress: "written"});
});
