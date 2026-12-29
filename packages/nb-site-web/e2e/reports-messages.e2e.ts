/**
 * 管理面板“Agent 的报告”“用户反馈”两页的浏览器场景（w00053 t11 计划第 8 节“测试分工”；`site.feedback` 输出 24、25 与验收 7）：
 * 构建产物加假接口（`fake-api.ts` 的报告与反馈部分，数据在 `fixtures/reports-messages.ts`，回应与请求按合同包的 schema 核对），
 * 以管理员的会话打开。这些用例只照 Spec 与页面上看得到的东西（角色、可见文字、页面已有的 `data-site-*`）写，不读页面实现。
 *
 * 量的是组件测试（`ReportsPage.dom.test.ts`、`MessagesPage.dom.test.ts`）量不了的：真实构建里的筛选到请求到列表的整条链、
 * 确认框的取消与确认、旧请求晚到时不覆盖新的、窄屏不横向溢出。等的都是可观察的状态（行数、文字、请求记录），不按固定时长等；
 * 旧请求的先后用假接口里“拦在半路”的请求排出来。
 *
 * 看不出的几件事（否定断言：没发请求、没渲染成标签、旧结果没覆盖）都做过变异检查，见交回摘要。
 */

import {AdminMessageItem, AdminReportItem, MessageListResponse, ReportListResponse, ReportSummary, UsageResponse} from "@notnotype/nb-site-feedback-contract";
import {expect, test} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";
import {readFileSync} from "node:fs";
import {Value} from "typebox/value";

import {installFakeIdentity, messagesPath, reportsPath, usagePath} from "./fake-api";
import type {FakeIdentity} from "./fake-api";
import {MARKUP_ID, MARKUP_ISSUE, feedbackMessages, feedbackReports, messageId, reportId} from "./fixtures/reports-messages";

/** 页面的错误文字在站点的文案目录里（`src/locales/zh-CN.json`），照它读，不抄一份。 */
const siteZhCN = JSON.parse(readFileSync(new URL("../src/locales/zh-CN.json", import.meta.url), "utf8")) as {
    readonly errors: {readonly feedback: {readonly unavailable: string; readonly validation_failed: string}};
};
const UNAVAILABLE = siteZhCN.errors.feedback.unavailable;
const VALIDATION_FAILED = siteZhCN.errors.feedback.validation_failed;

let fake: FakeIdentity;

test.afterEach(() => {
    expect(fake.unexpected).toEqual([]);
    expect(fake.contractViolations).toEqual([]);
});

const REPORTS = "/admin/reports";
const MESSAGES = "/admin/messages";

const list = (page: Page, name: "reports" | "messages"): Locator => page.locator(`[data-site-admin-list="${name}"]`);
const rowsOf = (page: Page, name: "reports" | "messages"): Locator => list(page, name).locator("tbody tr");
const chips = (page: Page): Locator => page.locator("[data-site-admin-reports-summary] [data-tool]");
const usageOf = (page: Page, table: "issues" | "messages"): Locator => page.locator(`[data-site-admin-usage="${table}"]`);
const toolInput = (page: Page): Locator => page.getByRole("textbox", {name: "工具", exact: true});
const versionInput = (page: Page): Locator => page.getByRole("textbox", {name: "应用版本", exact: true});
const bulkDelete = (page: Page): Locator => page.getByRole("button", {name: "删除符合筛选的报告"});
const confirm = (page: Page): Locator => page.getByRole("alertdialog");
const confirmButton = (page: Page): Locator => confirm(page).locator("[data-alert-confirm]");
const cancelButton = (page: Page): Locator => confirm(page).locator("[data-alert-cancel]");
const detail = (page: Page): Locator => page.locator("[data-site-admin-message-detail]");
const searchBox = (page: Page): Locator => page.getByRole("searchbox", {name: "按联系方式搜索"});

/** 假接口收到的某类请求（`方法 路径前缀`，连同查询串），按先后。 */
function requests(prefix: string): readonly string[] {
    return fake.feedbackRequests.map((entry) => entry.request).filter((request) => request.startsWith(prefix));
}
const GET_REPORTS = `GET ${reportsPath()}?`;
const GET_SUMMARY = `GET ${reportsPath("/summary")}`;
const POST_DELETE = `POST ${reportsPath("/delete")}`;
const GET_MESSAGES = `GET ${messagesPath()}?`;

/** 一行的各格文字（按列顺序，不含操作列的按钮名）。 */
async function cellsOf(row: Locator): Promise<string[]> {
    return (await row.locator("td").allTextContents()).map((text) => text.trim());
}

/**
 * 把第一个满足条件的请求（`方法 路径?查询串`）拦在半路，直到 `release()`；放行后它才按表回答，之后的请求照常。`arrived` 在它被拦下时完成。
 * 用来排出“旧请求比新请求晚到”，免得靠掐表去撞。
 */
function holdWhen(identity: FakeIdentity, matches: (request: string) => boolean): {readonly arrived: Promise<void>; readonly release: () => void} {
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
        release = resolve;
    });
    let signal = (): void => undefined;
    const arrived = new Promise<void>((resolve) => {
        signal = resolve;
    });
    let taken = false;
    identity.feedback = async () => {
        // 假接口先记请求再问这里，最后一条就是正在问的这个。
        const current = identity.feedbackRequests.at(-1)!.request;
        if (taken || !matches(current)) return undefined;
        taken = true;
        signal();
        await gate;
        return undefined;
    };
    return {arrived, release};
}

/** 等页面把已经到达的回应都处理完：两帧之后没有挂着的微任务了。 */
async function settle(page: Page): Promise<void> {
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

async function openReports(page: Page, initial: Parameters<typeof installFakeIdentity>[1] = {}): Promise<void> {
    fake = await installFakeIdentity(page, {session: "admin", ...initial});
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto(REPORTS);
}

async function openMessages(page: Page, initial: Parameters<typeof installFakeIdentity>[1] = {}): Promise<void> {
    fake = await installFakeIdentity(page, {session: "admin", ...initial});
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto(MESSAGES);
}

/** 日期范围的一端：在“起始日”“截止日”那一格里按年月日顺序键入。 */
async function typeDate(page: Page, label: "起始日" | "截止日", day: string): Promise<void> {
    await page.getByRole("group", {name: label}).getByRole("spinbutton").first().click();
    await page.keyboard.type(day.replaceAll("-", ""));
}

async function overflowX(page: Page): Promise<{readonly page: number; readonly main: number}> {
    return page.evaluate(() => {
        const root = document.documentElement;
        const main = document.querySelector("main")!;
        return {page: Math.max(0, root.scrollWidth - root.clientWidth), main: Math.max(0, main.scrollWidth - main.clientWidth)};
    });
}

// ---- 夹具与合同 ----

test("夹具与合同：报告、反馈、用量与汇总的回应都过合同包的 schema，两页逐一打开时假接口没有收到合同之外的请求", async ({page}) => {
    fake = await installFakeIdentity(page, {session: "admin"});
    const reports = feedbackReports();
    const messages = feedbackMessages();
    for (const item of reports) expect(Value.Check(AdminReportItem, item), item.reportId).toBe(true);
    for (const item of messages) expect(Value.Check(AdminMessageItem, item), item.messageId).toBe(true);
    expect(Value.Check(ReportListResponse, {items: reports, total: reports.length, page: 1, pageSize: 20, anchor: "d20261210"})).toBe(true);
    expect(Value.Check(MessageListResponse, {items: messages, total: messages.length, page: 1, pageSize: 20, anchor: "d20261210"})).toBe(true);
    expect(Value.Check(ReportSummary, {tools: [{tool: "edit_chapter", count: 5}]})).toBe(true);
    const table = {rows: 1, bytes: 1, maxRows: 1, maxBytes: 1};
    expect(Value.Check(UsageResponse, {issues: table, messages: table})).toBe(true);
    // 编号互不相同：删除、已读按编号找。
    expect(new Set(reports.map((item) => item.reportId)).size).toBe(reports.length);
    expect(new Set(messages.map((item) => item.messageId)).size).toBe(messages.length);

    // 页面发的查询串与请求体、假接口回的回应，都由假接口按合同核对（afterEach 断言没有违反）；这里只要两页都读过。
    await page.goto(REPORTS);
    await expect(rowsOf(page, "reports")).toHaveCount(12);
    await page.goto(MESSAGES);
    await expect(rowsOf(page, "messages")).toHaveCount(5);
    expect(requests("GET ")).toHaveLength(4);
});

// ---- 导航 ----

test("导航：管理组里有“Agent 的报告”“用户反馈”，点它们换页，当前页的入口标为当前", async ({page}) => {
    fake = await installFakeIdentity(page, {session: "admin"});
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto("/admin/surveys");
    const group = page.getByRole("group", {name: "管理"});

    await group.getByRole("link", {name: "Agent 的报告"}).click();
    await expect(page).toHaveURL(/\/admin\/reports$/u);
    await expect(rowsOf(page, "reports")).toHaveCount(12);
    await expect(group.getByRole("link", {name: "Agent 的报告"})).toHaveAttribute("aria-current", "page");
    await expect(group.getByRole("link", {name: "用户反馈"})).not.toHaveAttribute("aria-current", "page");

    await group.getByRole("link", {name: "用户反馈"}).click();
    await expect(page).toHaveURL(/\/admin\/messages$/u);
    await expect(rowsOf(page, "messages")).toHaveCount(5);
    await expect(group.getByRole("link", {name: "用户反馈"})).toHaveAttribute("aria-current", "page");
    await expect(group.getByRole("link", {name: "Agent 的报告"})).not.toHaveAttribute("aria-current", "page");
});

test("导航：普通用户的会话进不了两页，也看不到入口", async ({page}) => {
    fake = await installFakeIdentity(page, {session: "user"});
    await page.goto(REPORTS);
    // 先等外壳画好（账号一组的入口出现），再等管理一组的块有没有被拉：管理组是异步块，没等就数会空过。
    await expect(page.getByRole("link", {name: "资料", exact: true})).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(page).not.toHaveURL(/\/admin\/reports$/u);
    await expect(page.getByRole("link", {name: "Agent 的报告"})).toHaveCount(0);
    await expect(page.getByRole("link", {name: "用户反馈"})).toHaveCount(0);
    await expect(rowsOf(page, "reports")).toHaveCount(0);
    expect(requests("GET /api/feedback/v1/admin/")).toEqual([]);
});

// ---- 报告 ----

test("报告：列表按服务端日倒序显示日期、类别、工具、简述、Profile 与应用版本；汇总按份数倒序；两张表的用量", async ({page}) => {
    await openReports(page);
    await expect(rowsOf(page, "reports")).toHaveCount(12);
    // 最后一格是只有图标的删除按钮，没有文字；它的名字在下一行核对。第 2 行是 format: 2，含类别与错误码徽标。
    expect((await cellsOf(rowsOf(page, "reports").nth(1))).slice(0, 6)).toEqual(["2026-12-08", "设定", "search_canon", "timeout检索设定时一直转圈，没有结果", "writer", "0.9.3"]);
    await expect(rowsOf(page, "reports").nth(1).locator("[data-site-admin-report-error-code]")).toHaveText("timeout");
    expect((await cellsOf(rowsOf(page, "reports").last())).slice(0, 6)).toEqual(["2026-11-28", "—", "web_fetch", "重定向后丢了查询串", "researcher", "0.9.3"]);
    await expect(rowsOf(page, "reports").getByRole("button", {name: "删除这份报告"})).toHaveCount(12);
    const days = (await rowsOf(page, "reports").locator("td:first-child").allTextContents()).map((text) => text.trim());
    expect(days).toEqual([...days].sort().reverse());
    await expect(page.getByRole("columnheader", {name: "服务端日"})).toBeVisible();
    await expect(page.getByRole("columnheader", {name: "类别"})).toBeVisible();
    await expect(page.getByRole("columnheader", {name: "工具"})).toBeVisible();
    await expect(page.getByRole("columnheader", {name: "简述"})).toBeVisible();

    await expect(chips(page)).toHaveCount(3);
    expect(await chips(page).evaluateAll((items) => items.map((item) => [item.getAttribute("data-tool"), item.getAttribute("data-count")]))).toEqual([
        ["edit_chapter", "5"],
        ["search_canon", "4"],
        ["web_fetch", "3"],
    ]);
    await expect(usageOf(page, "issues")).toHaveAttribute("data-rows", "12");
    await expect(usageOf(page, "issues")).toContainText("12 / 100,000");
    await expect(usageOf(page, "messages")).toHaveAttribute("data-rows", "5");
    await expect(usageOf(page, "messages")).toContainText("5 / 20,000");
    await expect(page.getByText("第 1 到 12 条，共 12 条")).toBeVisible();
});

test("报告：按工具筛，列表、汇总与请求都带筛选；换成应用版本再清空，回到全部", async ({page}) => {
    await openReports(page);
    await expect(rowsOf(page, "reports")).toHaveCount(12);

    await toolInput(page).fill("search_canon");
    await expect(rowsOf(page, "reports")).toHaveCount(4);
    expect(await rowsOf(page, "reports").locator("td:nth-child(3)").allTextContents()).toEqual(Array(4).fill("search_canon"));
    expect(await chips(page).evaluateAll((items) => items.map((item) => [item.getAttribute("data-tool"), item.getAttribute("data-count")]))).toEqual([["search_canon", "4"]]);
    expect(requests(GET_REPORTS).at(-1)).toContain("tool=search_canon");
    expect(requests(GET_SUMMARY).at(-1)).toBe(`${GET_SUMMARY}?tool=search_canon`);
    await expect(page.getByText("第 1 到 4 条，共 4 条")).toBeVisible();

    // 工具是精确匹配：前缀不算。
    await toolInput(page).fill("search");
    await expect(rowsOf(page, "reports")).toHaveCount(1);
    await expect(page.getByText("没有符合的报告")).toBeVisible();

    await toolInput(page).fill("");
    await versionInput(page).fill("0.9.4");
    await expect(rowsOf(page, "reports")).toHaveCount(2);
    expect(await rowsOf(page, "reports").locator("td:nth-child(6)").allTextContents()).toEqual(["0.9.4", "0.9.4"]);
    expect(requests(GET_REPORTS).at(-1)).toContain("appVersion=0.9.4");
    expect(requests(GET_REPORTS).at(-1)).not.toContain("tool=");

    await versionInput(page).fill("");
    await expect(rowsOf(page, "reports")).toHaveCount(12);
    expect(requests(GET_REPORTS).at(-1)).not.toMatch(/tool=|appVersion=/u);
    await expect(bulkDelete(page)).toBeDisabled();
});

test("报告：服务端日按起始日与截止日筛（含两端），写进请求的是 YYYY-MM-DD", async ({page}) => {
    await openReports(page);
    await expect(rowsOf(page, "reports")).toHaveCount(12);

    await typeDate(page, "起始日", "2026-12-05");
    await expect(rowsOf(page, "reports")).toHaveCount(5);
    expect(requests(GET_REPORTS).at(-1)).toContain("from=2026-12-05");

    await typeDate(page, "截止日", "2026-12-07");
    await expect(rowsOf(page, "reports")).toHaveCount(3);
    expect(await rowsOf(page, "reports").locator("td:first-child").allTextContents()).toEqual(["2026-12-07", "2026-12-06", "2026-12-05"]);
    expect(requests(GET_REPORTS).at(-1)).toContain("to=2026-12-07");
    // 日期范围也是筛选：批量删除可用。
    await expect(bulkDelete(page)).toBeEnabled();
});

test("报告：批量删除带着筛选，先确认份数；取消不删；确认后列表、汇总与用量随之变化，并显示实际删掉的份数", async ({page}) => {
    await openReports(page);
    await expect(rowsOf(page, "reports")).toHaveCount(12);
    await expect(bulkDelete(page)).toBeDisabled();

    await toolInput(page).fill("edit_chapter");
    await expect(rowsOf(page, "reports")).toHaveCount(5);
    await expect(bulkDelete(page)).toBeEnabled();

    await bulkDelete(page).click();
    await expect(confirm(page)).toBeVisible();
    await expect(confirm(page)).toContainText("符合当前筛选（工具 edit_chapter）的报告大约有 5 份");
    await cancelButton(page).click();
    await expect(confirm(page)).toHaveCount(0);
    expect(requests(POST_DELETE)).toEqual([]);
    await expect(rowsOf(page, "reports")).toHaveCount(5);
    expect(fake.reports).toHaveLength(12);

    await bulkDelete(page).click();
    await confirmButton(page).click();
    await expect(page.getByRole("status").filter({hasText: "已删除 5 份报告"})).toBeVisible();
    expect(fake.feedbackRequests.filter((entry) => entry.request === POST_DELETE).map((entry) => entry.body)).toEqual([{tool: "edit_chapter"}]);
    expect(fake.reports).toHaveLength(7);
    await expect(page.getByText("没有符合的报告")).toBeVisible();
    await expect(usageOf(page, "issues")).toHaveAttribute("data-rows", "7");
    await expect(usageOf(page, "issues")).toContainText("7 / 100,000");

    await toolInput(page).fill("");
    await expect(rowsOf(page, "reports")).toHaveCount(7);
    expect(await chips(page).evaluateAll((items) => items.map((item) => [item.getAttribute("data-tool"), item.getAttribute("data-count")]))).toEqual([
        ["search_canon", "4"],
        ["web_fetch", "3"],
    ]);
    expect(await rowsOf(page, "reports").locator("td:nth-child(3)").allTextContents()).not.toContain("edit_chapter");
});

test("报告：删除的份数以服务端回的为准，与确认时写的大约份数不同也照服务端的显示", async ({page}) => {
    await openReports(page);
    await expect(rowsOf(page, "reports")).toHaveCount(12);
    await toolInput(page).fill("web_fetch");
    await expect(rowsOf(page, "reports")).toHaveCount(3);
    await bulkDelete(page).click();
    await expect(confirm(page)).toContainText("大约有 3 份");

    // 确认之前又记入、删除了别的：服务端实际删掉 2 份。
    fake.feedback = (request) => (request === POST_DELETE ? {status: 200, body: {deleted: 2}} : undefined);
    await confirmButton(page).click();
    await expect(page.getByRole("status").filter({hasText: "已删除 2 份报告"})).toBeVisible();
});

test("报告：没有筛选时批量删除不可用，点也不发请求；服务端回 validation_failed 时在页面上写出说明，列表不变", async ({page}) => {
    await openReports(page);
    await expect(rowsOf(page, "reports")).toHaveCount(12);

    await expect(bulkDelete(page)).toBeDisabled();
    await bulkDelete(page).click({force: true});
    await expect(confirm(page)).toHaveCount(0);
    expect(requests(POST_DELETE)).toEqual([]);

    // 服务端把没有筛选项的批量删除拒了（Spec 输出 22）：页面把码翻成说明，不当作删除成功。
    fake.feedback = (request) => (request === POST_DELETE ? {status: 400, body: {error: {code: "validation_failed", fields: []}}} : undefined);
    await toolInput(page).fill("web_fetch");
    await expect(rowsOf(page, "reports")).toHaveCount(3);
    await bulkDelete(page).click();
    await confirmButton(page).click();
    await expect(page.getByText(VALIDATION_FAILED).first()).toBeVisible();
    expect(requests(POST_DELETE)).toHaveLength(1);
    expect(fake.reports).toHaveLength(12);
    await expect(page.getByText(/已删除 \d+ 份报告/u)).toHaveCount(0);
});

test("报告：删除单份先确认，写明哪个工具哪一天；取消不删，确认后这一行消失、汇总与用量减一", async ({page}) => {
    await openReports(page);
    await expect(rowsOf(page, "reports")).toHaveCount(12);
    const target = rowsOf(page, "reports").filter({hasText: "检索设定时一直转圈"});

    await target.getByRole("button", {name: "删除这份报告"}).click();
    await expect(confirm(page)).toContainText("search_canon 在 2026-12-08 的这份报告会被删除");
    await cancelButton(page).click();
    await expect(confirm(page)).toHaveCount(0);
    expect(requests("DELETE ")).toEqual([]);
    await expect(rowsOf(page, "reports")).toHaveCount(12);

    await target.getByRole("button", {name: "删除这份报告"}).click();
    await confirmButton(page).click();
    await expect(rowsOf(page, "reports")).toHaveCount(11);
    await expect(page.getByText("检索设定时一直转圈")).toHaveCount(0);
    expect(requests("DELETE ")).toEqual([`DELETE ${reportsPath(`/${reportId(2)}`)}`]);
    await expect(usageOf(page, "issues")).toHaveAttribute("data-rows", "11");
    expect(await chips(page).evaluateAll((items) => items.map((item) => [item.getAttribute("data-tool"), item.getAttribute("data-count")]))).toEqual([
        ["edit_chapter", "5"],
        ["search_canon", "3"],
        ["web_fetch", "3"],
    ]);
});

test("报告：简述当纯文字显示，标签与脚本不生效", async ({page}) => {
    await openReports(page);
    await expect(rowsOf(page, "reports")).toHaveCount(12);
    // 先看有没有真的画出标签、脚本有没有跑，再看文字原样：这两条各自能抓住 v-html。
    await expect(list(page, "reports").locator("img, b")).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as {__reportXss?: boolean}).__reportXss)).toBeUndefined();
    expect((await cellsOf(rowsOf(page, "reports").first()))[3]).toBe(MARKUP_ISSUE);
    expect(fake.reports[0]!.reportId).toBe(MARKUP_ID);
});

test("报告：按问题类别筛选，点开 format: 2 详情展示结构化诊断字段且初始焦点落在关闭按钮", async ({page}) => {
    await openReports(page);
    await expect(rowsOf(page, "reports")).toHaveCount(12);

    await page.locator("[data-site-admin-filter-category]").click();
    await page.getByRole("option", {name: "设定"}).click();
    await expect(rowsOf(page, "reports")).toHaveCount(1);
    expect(requests(GET_REPORTS).at(-1)).toContain("category=canon");
    expect(await rowsOf(page, "reports").locator("td:nth-child(2)").allTextContents()).toEqual(["设定"]);

    await rowsOf(page, "reports").first().getByRole("button", {name: "检索设定时一直转圈，没有结果"}).click();
    const reportDetail = page.locator("[data-site-admin-report-detail]");
    await expect(reportDetail).toBeVisible();
    await expect(reportDetail.locator("[data-site-admin-report-detail-close]")).toBeFocused();
    await expect(reportDetail.locator("[data-site-admin-report-steps]")).toContainText("1. 打开设定面板");
    await expect(reportDetail.locator("[data-site-admin-report-expected]")).toContainText("应返回匹配的角色与地点条目");
    await expect(reportDetail.locator("[data-site-admin-report-recent-errors]")).toContainText("canon.search");
});

test("报告：没有报告时列表、汇总与批量删除都是空态", async ({page}) => {
    await openReports(page, {reports: []});
    await expect(page.getByText("没有符合的报告")).toBeVisible();
    await expect(page.getByText("还没有报告")).toBeVisible();
    await expect(rowsOf(page, "reports").locator("td:nth-child(2)")).toHaveCount(0);
    await expect(chips(page)).toHaveCount(0);
    await expect(usageOf(page, "issues")).toHaveAttribute("data-rows", "0");
    await expect(bulkDelete(page)).toBeDisabled();
});

test("报告：筛选之后列表取不到时写出原因，不画旧数据", async ({page}) => {
    await openReports(page);
    await expect(rowsOf(page, "reports")).toHaveCount(12);

    // 列表失败：筛选之后的那次请求回 503。
    fake.feedback = (request) => (request === `GET ${reportsPath()}` && fake.feedbackRequests.at(-1)!.request.includes("tool=") ? {status: 503, body: {error: {code: "unavailable"}}} : undefined);
    await toolInput(page).fill("web_fetch");
    await expect(page.getByText(UNAVAILABLE).first()).toBeVisible();
    await expect(page.getByText("检索设定时一直转圈")).toHaveCount(0);
});

test("报告：汇总取不到时只汇总那一块写原因，列表照常；点重试补上", async ({page}) => {
    fake = await installFakeIdentity(page, {session: "admin"});
    fake.feedback = (request) => (request === GET_SUMMARY ? {status: 503, body: {error: {code: "unavailable"}}} : undefined);
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto(REPORTS);
    await expect(rowsOf(page, "reports")).toHaveCount(12);
    await expect(page.getByText("汇总没有取回来")).toBeVisible();
    await expect(chips(page)).toHaveCount(0);

    fake.feedback = () => undefined;
    await page.getByRole("button", {name: "重试"}).click();
    await expect(chips(page)).toHaveCount(3);
    await expect(page.getByText("汇总没有取回来")).toHaveCount(0);
});

test("报告：用量取不到时只那一块写原因，列表与汇总照常", async ({page}) => {
    fake = await installFakeIdentity(page, {session: "admin"});
    fake.feedback = (request) => (request === `GET ${usagePath()}` ? {status: 503, body: {error: {code: "unavailable"}}} : undefined);
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto(REPORTS);
    await expect(rowsOf(page, "reports")).toHaveCount(12);
    await expect(page.getByText("用量没有取回来")).toBeVisible();
    await expect(chips(page)).toHaveCount(3);
});

test("报告：连续换筛选时，晚到的旧请求不覆盖新的结果", async ({page}) => {
    await openReports(page);
    await expect(rowsOf(page, "reports")).toHaveCount(12);

    const held = holdWhen(fake, (request) => request.startsWith(GET_REPORTS) && request.includes("tool=edit_chapter"));
    const stale = page.waitForResponse((response) => response.url().includes("/admin/reports?") && response.url().includes("tool=edit_chapter"));
    await toolInput(page).fill("edit_chapter");
    await held.arrived;
    await toolInput(page).fill("web_fetch");
    await expect(rowsOf(page, "reports")).toHaveCount(3);

    held.release();
    await stale;
    await settle(page);
    await expect(rowsOf(page, "reports")).toHaveCount(3);
    expect(await rowsOf(page, "reports").locator("td:nth-child(3)").allTextContents()).toEqual(["web_fetch", "web_fetch", "web_fetch"]);
    await expect(toolInput(page)).toHaveValue("web_fetch");
});

test("报告：连续换筛选时，晚到的旧汇总也不覆盖新的", async ({page}) => {
    await openReports(page);
    await expect(rowsOf(page, "reports")).toHaveCount(12);

    const held = holdWhen(fake, (request) => request.startsWith(GET_SUMMARY) && request.includes("tool=edit_chapter"));
    const stale = page.waitForResponse((response) => response.url().includes("/admin/reports/summary?") && response.url().includes("tool=edit_chapter"));
    await toolInput(page).fill("edit_chapter");
    await held.arrived;
    await toolInput(page).fill("web_fetch");
    await expect(chips(page)).toHaveCount(1);
    await expect(chips(page)).toHaveAttribute("data-tool", "web_fetch");

    held.release();
    await stale;
    await settle(page);
    await expect(chips(page)).toHaveCount(1);
    await expect(chips(page)).toHaveAttribute("data-tool", "web_fetch");
    await expect(chips(page)).toHaveAttribute("data-count", "3");
});

test("报告：390 宽没有页面级横向溢出，筛选与批量删除都在屏幕内", async ({page}) => {
    fake = await installFakeIdentity(page, {session: "admin"});
    await page.setViewportSize({width: 390, height: 844});
    await page.goto(REPORTS);
    await expect(rowsOf(page, "reports")).toHaveCount(12);
    expect(await overflowX(page)).toEqual({page: 0, main: 0});
    for (const control of [toolInput(page), versionInput(page), bulkDelete(page)]) {
        const box = (await control.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(390);
    }
    await toolInput(page).fill("web_fetch");
    await expect(rowsOf(page, "reports")).toHaveCount(3);
    await bulkDelete(page).click();
    const dialog = (await confirm(page).boundingBox())!;
    expect(dialog.x).toBeGreaterThanOrEqual(0);
    expect(dialog.x + dialog.width).toBeLessThanOrEqual(390);
    expect(await overflowX(page)).toEqual({page: 0, main: 0});
});

// ---- 反馈 ----

test("反馈：列表按服务端日倒序显示日期、类别、标题、联系方式与已读状态；没留联系方式的写明", async ({page}) => {
    await openMessages(page);
    await expect(rowsOf(page, "messages")).toHaveCount(5);
    expect(await cellsOf(rowsOf(page, "messages").nth(0))).toEqual(["2026-12-08", "问题", "导出之后图片丢了", "Alice@Example.com", "未读"]);
    expect(await cellsOf(rowsOf(page, "messages").nth(2))).toEqual(["2026-12-05", "其他", "<script>window.__messageXss = true</script>谢谢", "没有留联系方式", "已读"]);
    expect(await cellsOf(rowsOf(page, "messages").nth(4))).toEqual(["2026-12-01", "建议", "导入旧作品时给个进度", "没有留联系方式", "未读"]);
    const days = (await rowsOf(page, "messages").locator("td:first-child").allTextContents()).map((text) => text.trim());
    expect(days).toEqual([...days].sort().reverse());
    await expect(page.getByRole("radio", {name: "全部"})).toBeChecked();
    await expect(page.getByText("第 1 到 5 条，共 5 条")).toBeVisible();
});

test("反馈：按类别筛，请求带类别，换回“全部”后请求不再带", async ({page}) => {
    await openMessages(page);
    await expect(rowsOf(page, "messages")).toHaveCount(5);

    await page.getByRole("radio", {name: "问题"}).click();
    await expect(rowsOf(page, "messages")).toHaveCount(2);
    expect(await rowsOf(page, "messages").locator("td:nth-child(2)").allTextContents()).toEqual(["问题", "问题"]);
    expect(requests(GET_MESSAGES).at(-1)).toContain("category=problem");

    await page.getByRole("radio", {name: "其他"}).click();
    await expect(rowsOf(page, "messages")).toHaveCount(1);
    expect(requests(GET_MESSAGES).at(-1)).toContain("category=other");

    await page.getByRole("radio", {name: "全部"}).click();
    await expect(rowsOf(page, "messages")).toHaveCount(5);
    expect(requests(GET_MESSAGES).at(-1)).not.toContain("category=");
});

test("反馈：只看未读只列未读的；按联系方式搜，包含这段文字、不分大小写，搜不到时是空态", async ({page}) => {
    await openMessages(page);
    await expect(rowsOf(page, "messages")).toHaveCount(5);

    await page.getByRole("switch", {name: "只看未读"}).click();
    await expect(rowsOf(page, "messages")).toHaveCount(3);
    expect(await rowsOf(page, "messages").locator("td:last-child").allTextContents()).toEqual(["未读", "未读", "未读"]);
    expect(requests(GET_MESSAGES).at(-1)).toContain("unread=true");
    await page.getByRole("switch", {name: "只看未读"}).click();
    await expect(rowsOf(page, "messages")).toHaveCount(5);
    expect(requests(GET_MESSAGES).at(-1)).not.toContain("unread");

    await searchBox(page).fill("alice");
    await expect(rowsOf(page, "messages")).toHaveCount(1);
    expect((await cellsOf(rowsOf(page, "messages").first()))[3]).toBe("Alice@Example.com");
    expect(requests(GET_MESSAGES).at(-1)).toContain("contact=alice");

    await searchBox(page).fill("@example");
    await expect(rowsOf(page, "messages")).toHaveCount(2);

    await searchBox(page).fill("没有这个人");
    await expect(page.getByText("没有符合的反馈")).toBeVisible();

    await searchBox(page).fill("");
    await expect(rowsOf(page, "messages")).toHaveCount(5);
    expect(requests(GET_MESSAGES).at(-1)).not.toContain("contact=");
});

test("反馈：按服务端日范围筛（含两端）", async ({page}) => {
    await openMessages(page);
    await expect(rowsOf(page, "messages")).toHaveCount(5);
    await typeDate(page, "起始日", "2026-12-03");
    await typeDate(page, "截止日", "2026-12-07");
    await expect(rowsOf(page, "messages")).toHaveCount(3);
    expect(await rowsOf(page, "messages").locator("td:first-child").allTextContents()).toEqual(["2026-12-07", "2026-12-05", "2026-12-03"]);
    expect(requests(GET_MESSAGES).at(-1)).toMatch(/from=2026-12-03.*to=2026-12-07|to=2026-12-07.*from=2026-12-03/u);
});

test("反馈：点标题看全文，自动标已读；已读的再点开不重复标；能改回未读", async ({page}) => {
    await openMessages(page);
    await expect(rowsOf(page, "messages")).toHaveCount(5);
    const first = rowsOf(page, "messages").filter({hasText: "导出之后图片丢了"});
    await expect(first).toContainText("未读");

    await first.getByRole("button", {name: "导出之后图片丢了"}).click();
    await expect(detail(page)).toBeVisible();
    await expect(detail(page).getByRole("heading", {name: "导出之后图片丢了"})).toBeVisible();
    await expect(detail(page).locator("dl")).toContainText("问题");
    await expect(detail(page).locator("dl")).toContainText("2026-12-08");
    await expect(detail(page).locator("dl")).toContainText("Alice@Example.com");
    await expect(detail(page).locator("dl")).toContainText("0.9.3，stable、desktop、windows、zh-CN");
    const body = detail(page).locator("[data-site-admin-message-body]");
    await expect(body).toContainText("导出成 Markdown 之后，章节里的插图都没有了。");
    await expect(body).toContainText("第二行：我用的是桌面版。");
    // 换行照原样：两行在不同的行盒里。
    expect(await body.evaluate((element) => (element as HTMLElement).innerText)).toContain("\n第二行");

    await expect.poll(() => fake.messages.find((item) => item.messageId === messageId(1))!.read).toBe(true);
    expect(fake.feedbackRequests.filter((entry) => entry.request.startsWith("PATCH "))).toEqual([{request: `PATCH ${messagesPath(`/${messageId(1)}`)}`, body: {read: true}}]);
    await expect(detail(page).locator("[data-site-admin-message-unread]")).toHaveText("标为未读");

    // 改回未读：请求发出，列表里那一行回到未读。
    await detail(page).locator("[data-site-admin-message-unread]").click();
    await expect.poll(() => fake.messages.find((item) => item.messageId === messageId(1))!.read).toBe(false);
    await detail(page).locator("[data-site-admin-message-close]").click();
    await expect(detail(page)).toHaveCount(0);
    await expect(first).toContainText("未读");

    // 已读的再点开：不再发标已读的请求，按钮是“标为未读”。
    const before = requests("PATCH ").length;
    const read = rowsOf(page, "messages").filter({hasText: "暗色主题下按钮看不清"});
    await expect(read).toContainText("已读");
    await read.getByRole("button", {name: "暗色主题下按钮看不清"}).click();
    await expect(detail(page)).toBeVisible();
    await expect(detail(page).locator("[data-site-admin-message-unread]")).toHaveText("标为未读");
    await settle(page);
    expect(requests("PATCH ")).toHaveLength(before);
});

test("反馈：没留联系方式、没附环境的，详情里写明；标题与正文当纯文字", async ({page}) => {
    await openMessages(page);
    await expect(rowsOf(page, "messages")).toHaveCount(5);
    await rowsOf(page, "messages").nth(2).getByRole("button").click();
    await expect(detail(page)).toBeVisible();
    await expect(detail(page).locator("dl")).toContainText("没有留联系方式");
    await expect(detail(page).locator("dl")).toContainText("没有附带环境");
    await expect(detail(page).locator("[data-site-admin-message-body] b")).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as {__messageXss?: boolean}).__messageXss)).toBeUndefined();
    await expect(detail(page).getByRole("heading", {level: 2})).toHaveText("<script>window.__messageXss = true</script>谢谢");
    await expect(detail(page).locator("[data-site-admin-message-body]")).toHaveText("用了一个月，<b>很喜欢</b>。");
});

test("反馈：详情里删除先确认；取消不删，确认后详情关闭、这一行消失", async ({page}) => {
    await openMessages(page);
    await expect(rowsOf(page, "messages")).toHaveCount(5);
    await rowsOf(page, "messages").filter({hasText: "希望能按角色筛选伏笔"}).getByRole("button").click();
    await expect(detail(page)).toBeVisible();

    await detail(page).locator("[data-site-admin-message-delete]").click();
    await expect(confirm(page)).toContainText("「希望能按角色筛选伏笔」会被删除");
    await cancelButton(page).click();
    await expect(confirm(page)).toHaveCount(0);
    expect(requests("DELETE ")).toEqual([]);
    expect(fake.messages).toHaveLength(5);

    await detail(page).locator("[data-site-admin-message-delete]").click();
    await confirmButton(page).click();
    await expect(detail(page)).toHaveCount(0);
    await expect(rowsOf(page, "messages")).toHaveCount(4);
    await expect(page.getByText("希望能按角色筛选伏笔")).toHaveCount(0);
    expect(requests("DELETE ")).toEqual([`DELETE ${messagesPath(`/${messageId(2)}`)}`]);
});

test("反馈：没有反馈时是空态", async ({page}) => {
    await openMessages(page, {messages: []});
    await expect(page.getByText("没有符合的反馈")).toBeVisible();
    await expect(rowsOf(page, "messages").locator("td:nth-child(2)")).toHaveCount(0);
});

test("反馈：列表取不到时写出原因且不画旧数据", async ({page}) => {
    fake = await installFakeIdentity(page, {session: "admin"});
    fake.feedback = (request) => (request === `GET ${messagesPath()}` ? {status: 503, body: {error: {code: "unavailable"}}} : undefined);
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto(MESSAGES);
    await expect(page.getByText(UNAVAILABLE).first()).toBeVisible();
    await expect(page.getByText("导出之后图片丢了")).toHaveCount(0);
});

test("反馈：连续换类别时，晚到的旧请求不覆盖新的结果", async ({page}) => {
    await openMessages(page);
    await expect(rowsOf(page, "messages")).toHaveCount(5);

    const held = holdWhen(fake, (request) => request.startsWith(GET_MESSAGES) && request.includes("category=problem"));
    const stale = page.waitForResponse((response) => response.url().includes("/admin/messages?") && response.url().includes("category=problem"));
    await page.getByRole("radio", {name: "问题"}).click();
    await held.arrived;
    await page.getByRole("radio", {name: "建议"}).click();
    await expect(rowsOf(page, "messages")).toHaveCount(2);

    held.release();
    await stale;
    await settle(page);
    await expect(rowsOf(page, "messages")).toHaveCount(2);
    expect(await rowsOf(page, "messages").locator("td:nth-child(2)").allTextContents()).toEqual(["建议", "建议"]);
    await expect(page.getByRole("radio", {name: "建议"})).toBeChecked();
});

test("反馈：连续换联系方式搜索词时，晚到的旧请求不覆盖新的结果", async ({page}) => {
    await openMessages(page);
    await expect(rowsOf(page, "messages")).toHaveCount(5);

    const held = holdWhen(fake, (request) => request.startsWith(GET_MESSAGES) && request.includes("contact=alice"));
    const stale = page.waitForResponse((response) => response.url().includes("/admin/messages?") && response.url().includes("contact=alice"));
    await searchBox(page).fill("alice");
    await held.arrived;
    await searchBox(page).fill("carol");
    await expect(rowsOf(page, "messages")).toHaveCount(1);

    held.release();
    await stale;
    await settle(page);
    await expect(rowsOf(page, "messages")).toHaveCount(1);
    expect((await cellsOf(rowsOf(page, "messages").first()))[3]).toBe("carol@example.org");
});

test("反馈：390 宽没有页面级横向溢出，筛选在屏幕内，详情对话框不超出屏幕", async ({page}) => {
    fake = await installFakeIdentity(page, {session: "admin"});
    await page.setViewportSize({width: 390, height: 844});
    await page.goto(MESSAGES);
    await expect(rowsOf(page, "messages")).toHaveCount(5);
    expect(await overflowX(page)).toEqual({page: 0, main: 0});
    for (const control of [searchBox(page), page.getByRole("switch", {name: "只看未读"})]) {
        const box = (await control.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(390);
    }
    await rowsOf(page, "messages").first().getByRole("button").click();
    await expect(detail(page)).toBeVisible();
    const dialog = (await detail(page).boundingBox())!;
    expect(dialog.x).toBeGreaterThanOrEqual(0);
    expect(dialog.x + dialog.width).toBeLessThanOrEqual(390);
    expect(await overflowX(page)).toEqual({page: 0, main: 0});
});
