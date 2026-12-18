/**
 * Agent 报告遇到的问题的界面（docs/specs/feedback/issue-reports.md 输出 7 到 17，验收 1、3、4）：探针服务端装配时注入发行标记与收件地址，
 * 收件端是测试进程之外 Bun 子进程里的真实反馈模块（`support/feedback-ingest.ts`）；`report_issue` 由真实 Agent 会话里模型端点脚本出来的
 * 调用触发（`support/feedback-world.ts`），不伪造调用方。
 *
 * 前提成立要“告知记录在这次运行之前写下”：场地先起一次不带收件地址的运行并关掉遥测告知。服务端入口是可推时钟的那个
 * （`plugins/feedback/testing/probe.ts` 的可推时钟）：Agent 报告发送前的随机延迟缩短，“满 14 天再问”靠推时钟。
 * 等页面上可观察的状态，不按固定时长等待。
 */

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";

import {newAgentSession, openConversationAt} from "./agent-chat";
import {
    activateWindow,
    feedbackTab,
    feedbackWindow,
    inquiryNotice,
    issueChoice,
    issueRow,
    issueSetting,
    openFeedbackFromHelp,
    openFeedbackTab,
    reassertPresence,
    surveyPage,
} from "./support/feedback";
import {modelCalls, startFeedbackWorld} from "./support/feedback-world";
import type {FeedbackWorld} from "./support/feedback-world";
import {closeSettingsWindow, openPrivacyPage, privacySwitch} from "./support/telemetry";
import {enterIdeMode} from "./fixtures";

// 窗口、通知栈与对话同屏：默认 1280 宽时工作台落到窄版，1440 起版式稳定。
test.use({viewport: {width: 1440, height: 900}});

const DAY_MS = 86_400_000;

let world: FeedbackWorld | null = null;

test.afterEach(async () => {
    if (world !== null) await world.stop();
    world = null;
});

/** 打开作品里的对话并新建一个会话（报告的限额与去重按会话算，每个用例一个会话）。 */
async function openSession(page: Page): Promise<void> {
    await openConversationAt(page, world!.url);
    await newAgentSession(page);
    await activateWindow(page);
}

let reportCount = 0;

/** 让模型调一次 `report_issue`，等工具结果回到模型。每次的回复文字不同，免得页面上留着上一次的同名文字。 */
async function report(page: Page, issue: string, tool = "write"): Promise<void> {
    reportCount += 1;
    await modelCalls(world!, page, "report_issue", {tool, issue}, `报告第 ${String(reportCount)} 个问题`, `第 ${String(reportCount)} 次报告已记下。`);
}

/** 收件端收到的、发往报告地址的 POST：每个请求里的报告数。 */
async function postedIssueBatches(): Promise<number[]> {
    const requests = await world!.ingest.requests();
    return requests.filter((request) => request.method === "POST" && request.path.endsWith("/issues")).map((request) => ((JSON.parse(request.body) as {reports: unknown[]}).reports).length);
}

test("验收 1（输出 1、7、9、10、12）：前提成立：第一次报告之后出询问，“查看”进“Agent 遇到的问题”页看到原文与两个按钮；选“自动发送”后随机延迟之后两份在一批里发出，页面变“已发送”，收件端记入", async ({page, browser}) => {
    world = await startFeedbackWorld(browser, {name: "feedback-issues", acknowledged: true, clock: true});
    await openSession(page);

    await report(page, `读取 ${world.stateRoot}/agent/sessions/a.jsonl 时返回了空内容`);
    // 询问：标题、正文写份数与“不带哪些标识”，动作“查看”（输出 9）。
    await expect(inquiryNotice(page)).toBeVisible();
    await expect(inquiryNotice(page)).toContainText("1 份问题报告");
    await expect(inquiryNotice(page)).toContainText("不包含账号、设备或安装标识");
    await report(page, "第二次：工具的结果与说明对不上");
    await inquiryNotice(page).getByRole("button", {name: "查看"}).click();

    // 询问页：页顶写“选了自动发送……”，下面是全部待发报告的原文，两个按钮；还没有请求发出。
    await expect(feedbackTab(page, "issues")).toHaveAttribute("aria-selected", "true");
    await expect(issueSetting(page)).toHaveAttribute("data-feedback-issue-setting", "unasked");
    await expect(feedbackWindow(page)).toContainText("选了自动发送，下面这些和以后的都会发出");
    await expect(issueRow(page)).toHaveCount(2);
    await expect(issueRow(page).first()).toHaveAttribute("data-status", "pending");
    await expect(issueRow(page).nth(1)).toHaveAttribute("data-status", "pending");
    await expect(issueRow(page).filter({hasText: "第二次：工具的结果与说明对不上"})).toHaveCount(1);
    await expect(issueChoice(page, "auto")).toBeEnabled();
    await expect(issueChoice(page, "never")).toBeEnabled();
    // 脱敏：状态根路径在记下时就换成占位，页面上与收件端都看不到原路径（输出 5）。
    const redacted = issueRow(page).filter({hasText: "读取"});
    await expect(redacted).toContainText("<state>");
    await expect(redacted).not.toContainText(world.stateRoot);
    expect(await postedIssueBatches()).toEqual([]);

    // 选“自动发送”：两份按记下的先后在一批里发出（输出 12），页面状态变“已发送”。
    await issueChoice(page, "auto").click();
    await expect(issueRow(page).filter({hasText: "第二次"})).toHaveAttribute("data-status", "sent");
    await expect(issueRow(page).filter({hasText: "读取"})).toHaveAttribute("data-status", "sent");
    await expect(inquiryNotice(page)).toHaveCount(0);
    expect(await postedIssueBatches()).toEqual([2]);
    const stored = await world.ingest.storedIssues();
    expect(stored.map((issue) => issue.tool)).toEqual(["write", "write"]);
    // 界面显示的与发出的逐字相同（输出 5）。
    const sentText = stored.find((issue) => issue.issue.startsWith("读取"))!.issue;
    await expect(issueRow(page).filter({hasText: "读取"})).toContainText(sentText);
    expect(sentText).not.toContain(world.stateRoot);
    // 回答之后页顶写当前取值，没有按钮（输出 7）。
    await expect(feedbackWindow(page)).toContainText("已选择自动发送");
    await expect(issueSetting(page)).toHaveAttribute("data-feedback-issue-setting", "auto");
    await expect(issueChoice(page, "auto")).toHaveCount(0);
});

test("验收 3（输出 1、7、9）：前提不成立（基础统计关着）：调工具照样成功，不询问、不发送，页面写明原因；基础统计再开之后才询问", async ({page, browser}) => {
    world = await startFeedbackWorld(browser, {name: "feedback-issues", acknowledged: true, clock: true});
    await openSession(page);
    // 经设置页关掉基础统计（真实的设置路径；遥测的告知已经写下）。
    await openPrivacyPage(page);
    await privacySwitch(page, "basic").click();
    await expect(privacySwitch(page, "basic")).not.toBeChecked();
    await closeSettingsWindow(page);

    await report(page, "基础统计关着时的报告");
    // 工具成功：对话里有这一次调用的一行，页面上能看到这份报告（输出 1 的“待发送”，前提不成立时也是）。
    await openFeedbackFromHelp(page);
    await openFeedbackTab(page, "issues");
    await expect(issueRow(page)).toHaveCount(1);
    await expect(issueRow(page)).toContainText("基础统计关着时的报告");
    await expect(issueRow(page)).toHaveAttribute("data-status", "pending");
    // 不询问：没有通知；窗口里的两个选项不可用，原因写在页顶。
    await expect(inquiryNotice(page)).toHaveCount(0);
    await expect(feedbackWindow(page)).toContainText("基础统计已关");
    await expect(issueSetting(page).locator("[data-feedback-issue-block]").first()).toBeVisible();
    expect(await postedIssueBatches()).toEqual([]);

    // 基础统计再开：前提成立，询问来了（证明前面没有询问是因为前提，不是没人在看）。
    await page.keyboard.press("Escape");
    await expect(feedbackWindow(page)).toHaveCount(0);
    await openPrivacyPage(page);
    await privacySwitch(page, "basic").click();
    await expect(privacySwitch(page, "basic")).toBeChecked();
    await closeSettingsWindow(page);
    await activateWindow(page);
    await expect(inquiryNotice(page)).toBeVisible();
    expect(await postedIssueBatches()).toEqual([]);
});

test("验收 3（输出 12）：选了自动发送之后基础统计关掉：新记的报告不发，页面写明原因；再打开后发出", async ({page, browser}) => {
    world = await startFeedbackWorld(browser, {name: "feedback-issues", acknowledged: true, clock: true});
    await openSession(page);

    // 先走通一次：询问、选自动发送、发出。
    await report(page, "基础统计关掉之前的报告");
    await inquiryNotice(page).getByRole("button", {name: "查看"}).click();
    await issueChoice(page, "auto").click();
    await expect(issueRow(page)).toHaveAttribute("data-status", "sent");
    expect(await postedIssueBatches()).toEqual([1]);
    await page.keyboard.press("Escape");
    await expect(feedbackWindow(page)).toHaveCount(0);

    // 基础统计关掉：新报告记下但不发（随机延迟已缩到毫秒级，页面上看到它还是“待发送”时发送早该有动静）。
    await openPrivacyPage(page);
    await privacySwitch(page, "basic").click();
    await expect(privacySwitch(page, "basic")).not.toBeChecked();
    await closeSettingsWindow(page);
    await report(page, "基础统计关掉之后的报告");
    await openFeedbackFromHelp(page);
    await openFeedbackTab(page, "issues");
    await expect(issueRow(page).filter({hasText: "基础统计关掉之后的报告"})).toHaveAttribute("data-status", "pending");
    await expect(feedbackWindow(page)).toContainText("基础统计已关");
    expect(await postedIssueBatches()).toEqual([1]);

    // 再打开：前提重新成立，待发的这份发出。
    await page.keyboard.press("Escape");
    await expect(feedbackWindow(page)).toHaveCount(0);
    await openPrivacyPage(page);
    await privacySwitch(page, "basic").click();
    await expect(privacySwitch(page, "basic")).toBeChecked();
    await closeSettingsWindow(page);
    await expect.poll(postedIssueBatches).toEqual([1, 1]);
});

test("验收 4（输出 11）：关掉询问通知不选，不算回答；13 天后的新报告不问，满 14 天的新报告再问", async ({page, browser}) => {
    world = await startFeedbackWorld(browser, {name: "feedback-issues", acknowledged: true, clock: true});
    await openSession(page);

    await report(page, "第一份报告，之后的询问由它起头");
    await expect(inquiryNotice(page)).toBeVisible();
    await inquiryNotice(page).getByRole("button", {name: "关闭通知"}).click();
    await expect(inquiryNotice(page)).toHaveCount(0);

    // 13 天后：窗口重新有过操作，新报告不问。
    await world.advanceClock(13 * DAY_MS);
    await reassertPresence(page);
    await report(page, "十三天之后的新报告");
    await expect(inquiryNotice(page)).toHaveCount(0);
    // 它记下了：窗口里能看到两份（第一份还没满 7 天丢弃之前的判定与本用例无关，只数新的这份）。
    await openFeedbackFromHelp(page);
    await openFeedbackTab(page, "issues");
    await expect(issueRow(page).filter({hasText: "十三天之后的新报告"})).toHaveCount(1);
    await expect(issueSetting(page)).toHaveAttribute("data-feedback-issue-setting", "unasked");
    await page.keyboard.press("Escape");
    await expect(feedbackWindow(page)).toHaveCount(0);

    // 满 14 天：再有新报告就再问。
    await world.advanceClock(DAY_MS);
    await reassertPresence(page);
    await report(page, "满十四天之后的新报告");
    await expect(inquiryNotice(page)).toBeVisible();
});

test("验收 4（输出 8、10）：询问交给窗口一之后，在窗口二的设置页选“不发送”，窗口一的通知撤掉；设置页上发送设置一行与询问页同步，没有“恢复默认”", async ({page, browser}) => {
    world = await startFeedbackWorld(browser, {name: "feedback-issues", acknowledged: true, clock: true});
    await openSession(page);

    // 窗口二：同一个浏览器里另开一页，进设置页的“反馈”。窗口一在前台、有过操作，询问交给它。
    const second = await page.context().newPage();
    await second.setViewportSize({width: 1440, height: 900});
    await second.goto(new URL("/?project=book", world.url).href);
    await enterIdeMode(second);
    await expect(second.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await page.bringToFront();
    await activateWindow(page);

    await report(page, "要先问再回答的报告");
    await expect(inquiryNotice(page)).toBeVisible();
    await expect(inquiryNotice(second)).toHaveCount(0);

    // 窗口二的设置页：发送设置一行写着“没问过”（两个选项都没选），选“不发送”。
    await second.bringToFront();
    await second.locator("[data-shelf-settings], [data-activity-item='nbook.settings']").first().click();
    await second.locator("[data-settings-nav='nbook.feedback']").click();
    await expect(surveyPage(second)).toBeVisible();
    const row = surveyPage(second).locator("[data-feedback-issue-setting]");
    await expect(row).toHaveAttribute("data-feedback-issue-setting", "unasked");
    await expect(row.getByText("恢复默认")).toHaveCount(0);
    await row.getByText("不发送", {exact: true}).click();

    // 窗口一的询问通知撤掉；两边的发送设置同步成“不发送”，没有“恢复默认”。
    await expect(inquiryNotice(page)).toHaveCount(0);
    await expect(row).toHaveAttribute("data-feedback-issue-setting", "never");
    await expect(row.getByText("恢复默认")).toHaveCount(0);
    await page.bringToFront();
    await openFeedbackFromHelp(page);
    await openFeedbackTab(page, "issues");
    await expect(issueSetting(page)).toHaveAttribute("data-feedback-issue-setting", "never");
    await expect(feedbackWindow(page)).toContainText("已选择不发送");
    // 改成不发送：待发的全部标“不发送”，没有发出去（输出 14）。
    await expect(issueRow(page)).toHaveAttribute("data-status", "never");
    expect(await postedIssueBatches()).toEqual([]);
    await second.close();
});

test("验收 4（输出 7）：报告列表：删除一份、全部清空先确认“清空全部 n 份问题报告？”；含路径的报告页面上是脱敏后的文字", async ({page, browser}) => {
    world = await startFeedbackWorld(browser, {name: "feedback-issues", acknowledged: true, clock: true});
    await openSession(page);
    await report(page, `读 ${world.stateRoot}/agent/sessions/b.jsonl 失败`);
    await report(page, "第二份：说明对不上");
    await report(page, "第三份：能力用不了");
    await expect(inquiryNotice(page)).toBeVisible();

    await openFeedbackFromHelp(page);
    await openFeedbackTab(page, "issues");
    await expect(issueRow(page)).toHaveCount(3);
    // 脱敏：页面上看到的是换过占位的文字（输出 5）。
    const withPath = issueRow(page).filter({hasText: "失败"});
    await expect(withPath).toContainText("<state>");
    await expect(withPath).not.toContainText(world.stateRoot);
    await expect(feedbackTab(page, "issues")).toContainText("3");

    // 删一份：只删这一份。
    await issueRow(page).filter({hasText: "第二份"}).locator("[data-feedback-issue-delete]").click();
    await expect(issueRow(page)).toHaveCount(2);
    await expect(issueRow(page).filter({hasText: "第二份"})).toHaveCount(0);
    await expect(feedbackTab(page, "issues")).toContainText("2");

    // 全部清空：先确认，取消不清；确认之后清空，写“还没有问题报告”。
    await feedbackWindow(page).locator("[data-feedback-issue-clear]").click();
    const confirm = page.getByRole("alertdialog");
    await expect(confirm).toContainText("清空全部 2 份问题报告？");
    await confirm.getByRole("button", {name: "取消"}).click();
    await expect(confirm).toHaveCount(0);
    await expect(issueRow(page)).toHaveCount(2);
    await feedbackWindow(page).locator("[data-feedback-issue-clear]").click();
    await page.getByRole("alertdialog").getByRole("button", {name: "全部清空"}).click();
    await expect(issueRow(page)).toHaveCount(0);
    await expect(feedbackWindow(page)).toContainText("还没有问题报告");
    await expect(feedbackTab(page, "issues")).toContainText("0");
});
