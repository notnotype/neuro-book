/**
 * 时间轴（docs/specs/plot/timeline-worldlines-ui.md）在真实 Chrome 与生产构建上的端到端验收：作品由 `support/seed-timeline.ts` 生成，
 * 用自定义历法、各种时间说法、一处打架、一条回溯线与一条到此为止的 IF 线；另一部只有主线、多出上千拍，看精简态与画布只画看得到的。
 */

import {execFile} from "node:child_process";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {promisify} from "node:util";

import {expect, test} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {enterIdeMode, PACKAGE_ROOT, startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";

// 两侧边栏都开着时，编辑区仍放得下宽版的工具条与右栏
test.use({viewport: {width: 1600, height: 900}});

let tmp = "";
let server: ProductServer;
let ids: Record<string, string> = {};

const seed = async (args: readonly string[], dir: string): Promise<{projectId: string; ids: Record<string, string>}> => {
    const {stdout} = await promisify(execFile)("bun", [join("e2e", "support", "seed-timeline.ts"), ...args, dir], {cwd: PACKAGE_ROOT});
    return JSON.parse(stdout) as {projectId: string; ids: Record<string, string>};
};

test.beforeAll(async () => {
    // 两部作品都经真实的世界写入生成，机器忙时要一两分钟
    test.setTimeout(240_000);
    tmp = await createTestTmpRoot("neuro-book-e2e", "plot-timeline");
    const stateRoot = join(tmp, "state");
    const book = await seed([], join(tmp, "Book"));
    const solo = await seed(["--main-only", "--long", "1200"], join(tmp, "Solo"));
    ids = book.ids;
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id: book.projectId, name: "book", path: join(tmp, "Book")}, {id: solo.projectId, name: "solo", path: join(tmp, "Solo")}]}));
    server = await startProductServer(stateRoot);
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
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

const timeline = (page: Page): Locator => page.locator('[data-plot-page="timeline"]');
const beat = (page: Page, key: string): Locator => timeline(page).locator(`[data-tl-beat="${ids[key]!}"]`);
const panel = (page: Page): Locator => page.locator("[data-tl-beat-panel]");
const SCALE_LABELS: Readonly<Record<string, string>> = {era: "纪", year: "年", month: "月", day: "日", hour: "时段"};
const side = async (page: Page, tab: "beat" | "loose" | "problems"): Promise<void> => {
    const btn = page.getByTestId(`tl-side-${tab}`);
    if ((await btn.count()) > 0) await btn.click();
};
const scale = async (page: Page, value: string): Promise<void> => {
    await timeline(page).locator("[data-tl-scale]").click();
    await page.getByRole("option", {name: SCALE_LABELS[value] ?? value, exact: true}).click();
};
const activeTab = (page: Page): Locator => page.locator('[data-editor-tab][aria-selected="true"] [data-editor-tab-label]');
/** 换一条线看：经工具条的下拉。 */
const pickLine = async (page: Page, name: string): Promise<void> => {
    await page.locator("[data-tl-line]").first().click();
    await page.getByRole("menuitemradio", {name}).click();
};

/** 画布只画看得见的几行：从头往下滚，到这一拍露出来。 */
async function reach(page: Page, key: string): Promise<Locator> {
    const target = beat(page, key);
    const canvas = timeline(page).locator("[data-tl-canvas]");
    await expect(canvas).toBeVisible();
    await expect(async () => {
        const height = await canvas.evaluate((element) => element.scrollHeight);
        for (let top = 0; (await target.count()) === 0 && top < height; top += 300) {
            await canvas.evaluate((element, to) => element.scrollTo({top: to}), top);
            await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
        }
        await expect(target).toBeVisible({timeout: 500});
    }).toPass();
    return target;
}

async function openTimeline(page: Page, project = "book"): Promise<void> {
    await page.goto(new URL(`/?project=${project}`, server.url).href);
    // 机器忙时项目进程第一次可能来不及起来，页面给的是“重试”
    const retry = page.getByRole("button", {name: "重试", exact: true});
    await expect(async () => {
        if (await retry.isVisible()) await retry.click();
        await expect(page.locator("[data-workbench-shell]")).toBeVisible({timeout: 10_000});
    }).toPass({timeout: 120_000});
    await enterIdeMode(page);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    const nav = page.locator("[data-sidebar-items]");
    if (!(await nav.isVisible())) await page.locator('[data-tool-view="nbook.canon.entries"]').click();
    await nav.getByRole("button", {name: "时间轴", exact: true}).click();
    await expect(activeTab(page)).toHaveText("时间轴");
    await expect(timeline(page).locator("[data-tl-toolbar]")).toBeVisible({timeout: 20_000});
}

/** 从没落格的那一列里选一拍，看它的详情。 */
async function pickLoose(page: Page, key: string): Promise<void> {
    await side(page, "loose");
    await page.locator(`[data-tl-loose-beat="${ids[key]!}"]`).click();
    await side(page, "beat");
    await expect(panel(page)).toHaveAttribute("data-tl-panel-beat", ids[key]!);
}

test("按作品自己的历法落格，没落格的按原因分开，换刻度与第 N 天", async ({page}) => {
    await openTimeline(page);
    // 打开时停在书里讲到的第一拍，不停在最早的前史
    await expect(beat(page, "egg")).toBeInViewport();
    await expect(timeline(page).locator("[data-tl-row]").filter({hasText: "金月"}).first()).toBeVisible();
    await expect(timeline(page).locator("[data-tl-fold]").first()).toBeAttached();
    await (await reach(page, "egg")).click();
    await expect(panel(page)).toContainText("星纪 21 年金月 26 日 清晨");

    // 打架的几拍、只有原话的、没写的都不在格子里
    for (const key of ["knock", "front", "mirror"]) await expect(beat(page, key)).toHaveCount(0);
    await side(page, "loose");
    await expect(page.locator('[data-tl-loose="conflict"]')).toContainText("门缝下的暗号");
    await expect(page.locator('[data-tl-loose="quote"]')).toContainText("打仗的那两年");
    await expect(page.locator('[data-tl-loose="none"]')).toContainText("镜子里露出银白长发");

    await timeline(page).getByRole("switch", {name: "按故事第 N 天"}).click();
    await side(page, "beat");
    await expect(panel(page)).toContainText("第 1 天 清晨");
    await timeline(page).getByRole("switch", {name: "按故事第 N 天"}).click();

    for (const value of ["month", "year", "era"]) {
        await scale(page, value);
        await expect(timeline(page).locator("[data-tl-canvas]")).toHaveClass(new RegExp(`is-${value}`, "u"));
        await expect(timeline(page).locator("[data-tl-cell]").first()).toBeVisible();
    }
    await scale(page, "hour");
    await expect(page.locator("[data-tl-day]")).toBeVisible();
    await scale(page, "day");
    await expect(beat(page, "egg")).toBeInViewport();
});

test("方向键在画布上走；从这一拍去因果网、条目页与正文，因果网照自定义历法写日期", async ({page}) => {
    await openTimeline(page);
    await (await reach(page, "egg")).click();
    await beat(page, "egg").press("ArrowRight");
    await expect(beat(page, "card")).toHaveAttribute("aria-pressed", "true");
    await expect(beat(page, "card")).toBeFocused();

    await page.locator('[data-tl-go="net"]').click();
    await expect(activeTab(page)).toHaveText("因果网");
    const net = page.locator("[data-beat-net]");
    await expect(net).toHaveAttribute("data-layout-ready", "true", {timeout: 20_000});
    await expect(net).toHaveAttribute("data-selected", ids.card!);
    // 按作品自己的历法算才是第 3 天：公历里没有金月
    await expect(net.locator("[data-node-id], [data-scene-row]").filter({hasText: "存进两万"}).first()).toContainText("第 3 天下午");

    await page.locator("[data-editor-tab]").filter({hasText: "时间轴"}).click();
    await page.locator('[data-tl-go="entry"]').first().click();
    await expect(activeTab(page)).toHaveText("星瑕");
    await page.locator("[data-editor-tab]").filter({hasText: "时间轴"}).click();
    await page.locator('[data-tl-go="chapter"]').first().click();
    await expect(activeTab(page)).toContainText("用钱说话");
});

test("写一句中文就落格，读不出的留原话，撤销回到没写", async ({page}) => {
    await openTimeline(page);
    await pickLoose(page, "mirror");
    await page.locator("[data-tl-add-when]").click();
    const input = page.locator("input[data-tl-when-input], [data-tl-when-input] input");
    await input.fill("第二天夜里");
    await expect(page.locator("[data-tl-landing]")).toContainText("金月 27 日 夜里");
    await page.locator("[data-tl-save]").click();
    await expect(await reach(page, "mirror")).toBeVisible();
    await page.locator("[data-tl-undo]").click();
    await expect(beat(page, "mirror")).toHaveCount(0);

    await pickLoose(page, "mirror");
    await page.locator("[data-tl-add-when]").click();
    await input.fill("天晓得哪一天");
    await expect(page.locator("[data-tl-unread]")).toBeVisible();
    await page.locator("[data-tl-save-quote]").click();
    await expect(page.locator("[data-tl-statement]")).toContainText("天晓得哪一天");
    await page.locator("[data-tl-undo]").click();
    await expect(page.locator("[data-tl-statement]")).toHaveCount(0);

    // 逐项填
    await page.locator("[data-tl-add-when]").click();
    await page.getByTestId("tl-when-form").click();
    await expect(page.locator("[data-tl-form-kind]")).toBeVisible();
    await expect(page.locator("[data-tl-landing]")).toContainText("星纪 21 年");
    await page.locator("input[data-tl-form-year], [data-tl-form-year] input").fill("");
    await expect(page.locator("[data-tl-landing]")).toContainText("写哪一年");
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-tl-when]")).toHaveCount(0);
});

test("对账：看出差多少，照建议改一句就解开，撤销以后又回来", async ({page}) => {
    await openTimeline(page);
    await page.locator("[data-tl-problems]").click();
    const conflicts = page.locator('[data-tl-problem="time-conflict"]');
    await expect(conflicts).toHaveCount(1);
    await conflicts.click();
    await expect(page.locator("[data-tl-ledger-title]")).toContainText("句话对不上，差");
    await expect(page.locator("[data-tl-tear]")).toBeVisible();
    await page.locator(`[data-tl-line="${ids.code!}"]`).filter({hasText: "整整五十天"}).locator("[data-tl-fix]").click();
    await expect(page.locator("[data-tl-ledger]")).toHaveCount(0);
    await expect(await reach(page, "knock")).toBeVisible();
    await expect(conflicts).toHaveCount(0);

    await page.locator("[data-tl-undo]").click();
    await side(page, "problems");
    await expect(conflicts).toHaveCount(1);
    await expect(beat(page, "knock")).toHaveCount(0);

    // 先后与时间不合：把早的那一拍挪到前面
    const order = page.locator('[data-tl-problem="time-placement-mismatch"]');
    await expect(order).toHaveCount(1);
    await order.click();
    await page.locator("[data-tl-reorder]").click();
    await expect(order).toHaveCount(0);
    await page.locator("[data-tl-undo]").click();
    await expect(order).toHaveCount(1);
});

test("标出年龄：过了生日长一岁，没写出生的在右栏说", async ({page}) => {
    await openTimeline(page);
    await page.locator("[data-tl-ages]").click();
    await page.locator(`[data-tl-person="${ids.jin!}"]`).click();
    await page.locator(`[data-tl-person="${ids.hui!}"]`).click();
    await page.keyboard.press("Escape");
    await expect(beat(page, "egg").locator("[data-tl-age]")).toContainText("星瑾 14 岁");
    await expect((await reach(page, "cake")).locator("[data-tl-age]")).toContainText("星瑾 14 到 15 岁");
    await expect((await reach(page, "signal")).locator("[data-tl-age]")).toHaveText("星瑾 15 岁");
    await (await reach(page, "egg")).click();
    await expect(page.locator(`[data-tl-panel-age="${ids.hui!}"]`)).toContainText("还没写出生");
});

test("改短一个月：先看到掉出去的日子与影响，照样保存后列进问题，改回上一份就都好了", async ({page}) => {
    await openTimeline(page);
    await page.locator("[data-tl-calendar]").click();
    const editor = page.locator("[data-calendar-editor]");
    await expect(editor.locator("[data-cal-status]")).toBeVisible();
    const days = editor.locator('input[data-cal-days="ye"], [data-cal-days="ye"] input');
    await editor.locator('[data-cal-tile="ye"]').click();
    await expect(days).toHaveValue("37");
    await days.fill("36");
    await expect(editor.locator("[data-cal-out-line]")).toContainText("彗录下证词");
    await editor.locator("[data-cal-hurt]").click();
    await expect(editor.locator("[data-cal-hurts]")).toContainText("旧历书上的最后一天");
    await editor.locator("[data-cal-save]").click();
    await expect(page.locator("[data-tl-notice]")).toContainText("历法已保存");
    await expect(page.locator("[data-tl-problems]")).toBeVisible();
    await page.locator("[data-tl-notice]").getByRole("button", {name: "恢复上一版"}).click();
    await expect(page.locator("[data-tl-notice]")).toContainText("已恢复");

    await page.locator("[data-tl-problems]").click();
    await expect(page.locator('[data-tl-problem="time-conflict"]')).toHaveCount(1);
    await expect(page.locator('[data-tl-problem="time-invalid"]')).toHaveCount(0);
    // 又存一次，这回不改回去，确认真的列成问题
    await page.locator("[data-tl-calendar]").click();
    await editor.locator('[data-cal-tile="ye"]').click();
    await days.fill("36");
    await expect(editor.locator("[data-cal-hurt]")).toBeVisible();
    await editor.locator("[data-cal-save]").click();
    await expect(page.locator('[data-tl-problem="time-invalid"]')).toContainText("在这一年只有 36 天");
    await page.locator("[data-tl-notice]").getByRole("button", {name: "恢复上一版"}).click();
    await expect(page.locator('[data-tl-problem="time-invalid"]')).toHaveCount(0);
});

test("历法改到一半：去别的标签、关掉标签再回来都还在，标签上有圆点；刷新先问，丢掉以后不再问", async ({page}) => {
    await openTimeline(page);
    await page.locator("[data-tl-calendar]").click();
    const days = page.locator('input[data-cal-days="ye"], [data-cal-days="ye"] input');
    await page.locator('[data-cal-tile="ye"]').click();
    await days.fill("36");
    const tab = page.locator("[data-editor-tab]").filter({hasText: "时间轴"});
    await expect(tab).toHaveAttribute("data-editor-tab-dirty", "");

    const nav = page.locator("[data-sidebar-items]");
    await nav.getByRole("button", {name: "章节编排", exact: true}).click();
    await expect(days).toHaveCount(0);
    await expect(tab).toHaveAttribute("data-editor-tab-dirty", "");
    await tab.click();
    await expect(days).toHaveValue("36");
    await expect(page.locator("[data-cal-hurt]")).toBeVisible();

    await page.locator(`[data-editor-tab-close="${await tab.getAttribute("data-editor-tab") ?? ""}"]`).click();
    await expect(tab).toHaveCount(0);
    await nav.getByRole("button", {name: "时间轴", exact: true}).click();
    await expect(days).toHaveValue("36");

    // 浏览器问要不要离开：先选留下，页面还在、草稿也在
    const asked: string[] = [];
    page.on("dialog", (dialog) => {
        asked.push(dialog.type());
        void dialog.dismiss();
    });
    await page.close({runBeforeUnload: true});
    await expect.poll(() => asked).toEqual(["beforeunload"]);
    await expect(days).toHaveValue("36");

    await page.locator("[data-cal-back]").click();
    await page.locator("[data-cal-discard]").click();
    await expect(page.locator("[data-tl-canvas]")).toBeVisible();
    await expect(tab).not.toHaveAttribute("data-editor-tab-dirty", "");
    await page.reload();
    await expect(page.locator("[data-tl-canvas]")).toBeVisible({timeout: 60_000});
    expect(asked).toEqual(["beforeunload"]);
});

test("换到回溯线：没发生过的划掉，同一天的两遍并排；开着的章讲别的线时提醒", async ({page}) => {
    await openTimeline(page);
    await expect(page.locator("[data-tl-rail]")).toBeVisible();
    await page.locator(`[data-tl-rail-line="${ids.rewind!}"]`).click();
    await expect(page.locator("[data-tl-rail]")).toContainText("星瑕带着星核裂纹");
    await expect(await reach(page, "fall")).toHaveClass(/is-ghost/u);
    await (await reach(page, "nofall")).click();
    await scale(page, "hour");
    await expect(page.locator("[data-tl-passes]")).toContainText("2 遍");
    await expect(page.locator(`[data-tl-block="${ids.fall!}"]`)).toHaveAttribute("data-tl-wiped", "true");
    await expect(page.locator(`[data-tl-block="${ids.nofall!}"]`)).toBeVisible();
    await expect(page.locator("[data-tl-loop]").first()).toBeAttached();

    await page.locator('[data-tl-go="chapter"]').first().click();
    await expect(activeTab(page)).toContainText("第二次的清晨");
    await page.locator("[data-editor-tab]").filter({hasText: "时间轴"}).click();
    await expect(page.locator("[data-tl-chapter-line]")).toHaveCount(0);

    await pickLine(page, "主线");
    await expect(page.locator("[data-tl-passes]")).toContainText("2 遍");
    await scale(page, "day");
    await expect(await reach(page, "fall")).not.toHaveClass(/is-ghost/u);

    await expect(page.locator("[data-tl-chapter-line]")).toContainText("第 7 章讲的是第二次的清晨");
    await page.locator("[data-tl-chapter-switch]").click();
    await expect(page.locator("[data-tl-chapter-line]")).toHaveCount(0);
    await expect(page.locator(`[data-tl-rail-line="${ids.rewind!}"]`)).toHaveAttribute("aria-pressed", "true");
});

test("从一拍倒回去：没讲的勾上抄过来，一次撤销全部收回", async ({page}) => {
    await openTimeline(page);
    await (await reach(page, "alarm")).click();
    await page.locator("[data-tl-beat-fork]").click();
    await page.getByRole("menuitem", {name: "从这里分叉"}).click();
    const form = page.locator("[data-tl-fork-name]");
    await expect(form).toBeVisible();
    await page.locator("input[data-tl-fork-name], [data-tl-fork-name] input").fill("没有上钟楼");
    const copy = page.locator(`[data-tl-fork-copy="${ids.leave!}"]`);
    await copy.scrollIntoViewIfNeeded();
    await copy.click();
    await page.locator("[data-tl-fork-save]").click();
    const line = page.locator("[data-tl-rail-line]").filter({hasText: "没有上钟楼"});
    await expect(line).toHaveAttribute("aria-pressed", "true");
    await side(page, "loose");
    await expect(page.locator('[data-tl-loose="idea"]')).toContainText("星瑾办休学");
    await page.locator("[data-tl-undo]").click();
    await expect(line).toHaveCount(0);
    await expect(page.locator('[data-tl-rail-line="main"]')).toHaveAttribute("aria-pressed", "true");
});

test("改分叉：倒回太久时列进问题，从对账直接回到那一格，撤销就好了", async ({page}) => {
    await openTimeline(page);
    await page.locator(`[data-tl-rail-line="${ids.rewind!}"]`).click();
    await page.locator("[data-tl-rail-edit]").click();
    const back = page.locator("[data-tl-fork-back]");
    await expect(back.locator("input").first()).toHaveValue("8");
    await back.locator("input").first().fill("300");
    await back.locator("input").nth(1).fill("300");
    await expect(page.locator("[data-tl-fork-landing]")).toContainText("还早");
    await page.locator("[data-tl-fork-save]").click();
    await expect(page.locator("[data-tl-fork-name]")).toHaveCount(0);
    await side(page, "problems");
    const late = page.locator('[data-tl-problem="fork-time-mismatch"]');
    await expect(late).toContainText("第二次的清晨");
    await late.click();
    await page.locator("[data-tl-ledger-fork]").click();
    await expect(back.locator("input").first()).toHaveValue("300");
    await expect(back.locator("input").first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(back).toHaveCount(0);
    await page.locator("[data-tl-undo]").click();
    await expect(late).toHaveCount(0);

    // 什么都不带：存下来就是空的，不会又照字段的声明补上；之后只改名字也一样
    const rail = page.locator("[data-tl-rail]");
    await expect(rail).toContainText("星瑕带着星核裂纹");
    await page.locator("[data-tl-rail-edit]").click();
    const carry = page.locator("[data-tl-fork-carry]");
    await expect(carry).toBeVisible();
    const kept = carry.locator("label").filter({has: page.getByRole("checkbox", {checked: true})});
    await expect(kept.filter({hasText: "星核裂纹"})).toHaveCount(1);
    for (let left = await kept.count(); left > 0; left -= 1) {
        await kept.first().click();
        await expect(kept).toHaveCount(left - 1);
    }
    await page.locator("[data-tl-fork-save]").click();
    await expect(page.locator("[data-tl-fork-name]")).toHaveCount(0);
    await expect(rail).not.toContainText("带着星核裂纹");
    await page.locator("[data-tl-rail-edit]").click();
    await page.locator("input[data-tl-fork-name], [data-tl-fork-name] input").fill("第三次的清晨");
    await page.locator("[data-tl-fork-save]").click();
    await expect(rail).toContainText("第三次的清晨");
    await expect(rail).not.toContainText("带着星核裂纹");
    await page.locator("[data-tl-undo]").click();
    await page.locator("[data-tl-undo]").click();
    await expect(rail).toContainText("星瑕带着星核裂纹");
});

test("只有主线时没有世界线轨；上千拍只画看得到的；窄到 600 也不横着滚", async ({page}) => {
    await openTimeline(page, "solo");
    await expect(page.locator("[data-tl-rail]")).toHaveCount(0);
    const labels = timeline(page).locator("[data-tl-beat]");
    await expect(labels.first()).toBeVisible();
    expect(await labels.count()).toBeLessThan(200);
    const canvas = timeline(page).locator("[data-tl-canvas]");
    await canvas.evaluate((element) => element.scrollTo({top: element.scrollHeight}));
    // 最后一个月每天一拍，一行写不下的收成“还有几拍”
    await expect(labels.filter({hasText: /巡夜第 1[12]\d\d 夜/u}).first()).toBeVisible();
    await expect(timeline(page).locator("[data-tl-more]").last()).toBeVisible();
    expect(await labels.count()).toBeLessThan(200);

    // 两侧边栏都开着时编辑区比窗口窄 707 像素：这时正好 600
    await page.setViewportSize({width: 1307, height: 900});
    expect(await timeline(page).evaluate((element) => element.clientWidth)).toBeLessThanOrEqual(600);
    await expect(timeline(page)).toHaveClass(/is-narrow/u);
    // 格子窄得写不下两位数：有拍的那天把日子写到名字旁边，每一拍都看得出是哪天
    const placed = await labels.evaluateAll((items) => items.map((item) => item.textContent ?? ""));
    expect(placed.length).toBeGreaterThan(0);
    expect(placed.filter((text) => !/\d+ 日/u.test(text))).toEqual([]);
    for (const target of [canvas, timeline(page), timeline(page).locator("[data-tl-toolbar]")]) {
        const {scroll, client} = await target.evaluate((element) => ({scroll: element.scrollWidth, client: element.clientWidth}));
        expect(scroll).toBeLessThanOrEqual(client);
    }
});

test("场景里：因果景的第五个页签就是时间轴，工具条与历法的头都让开页签、保存按钮不被写作搭子盖住；编排景从左边的侧栏打开", async ({page}) => {
    await page.goto(new URL("/?project=book", server.url).href);
    await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-mode-ready", "true", {timeout: 60_000});
    const scene = (name: string): Promise<void> => page.locator(`[data-titlebar-scene-switch] [data-value="nbook.scene.${name}"]`).click();
    await scene("causal");
    const hub = page.locator("[data-causal-hub]");
    const tabs = page.locator("[data-causal-hub-tabs]");
    await tabs.getByRole("radio", {name: "时间轴", exact: true}).click();
    await expect(hub).toHaveAttribute("data-causal-hub", "timeline");
    await (await reach(page, "egg")).click();
    await expect(panel(page)).toHaveAttribute("data-tl-panel-beat", ids.egg!);

    const right = async (target: Locator): Promise<number> => target.evaluate((element) => element.getBoundingClientRect().right);
    const left = async (target: Locator): Promise<number> => target.evaluate((element) => element.getBoundingClientRect().left);
    expect(await left(page.locator("[data-tl-line]").first())).toBeGreaterThanOrEqual(await right(tabs));
    const toolbar = page.locator("[data-tl-toolbar]");
    expect(await toolbar.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
    await page.locator("[data-tl-calendar]").click();
    expect(await left(page.locator("[data-cal-back]"))).toBeGreaterThanOrEqual(await right(tabs));
    // 右下角收着写作搭子：保存按钮不被它盖住
    expect(await page.locator("[data-cal-save]").evaluate((button) => {
        const box = button.getBoundingClientRect();
        return button.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
    })).toBe(true);
    await page.locator("[data-cal-back]").click();

    // 去因果网是换回第一个页签，不另开一页
    await panel(page).getByRole("button", {name: "因果网", exact: true}).click();
    await expect(hub).toHaveAttribute("data-causal-hub", "net");

    await scene("arrange");
    await page.locator("[data-sidebar-items]").getByRole("button", {name: "时间轴", exact: true}).click();
    await expect(page.locator("[data-tl-canvas]").filter({visible: true})).toHaveCount(1);
});
