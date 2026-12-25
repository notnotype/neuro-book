/**
 * 用户反馈与 Agent 代写草稿的界面（docs/specs/feedback/messages.md 输出 1 到 23 与验收 4）：探针服务端装配时注入发行标记与收件地址，
 * 收件端是测试进程之外 Bun 子进程里的真实反馈模块（`support/feedback-ingest.ts`），Agent 的工具调用是真实会话里模型端点脚本出来的
 * （`support/feedback-world.ts`）。生产构建的前端（e2e 外壳），本机 Chrome，浏览器形态。
 *
 * 属性与文字按 w00053 t11 计划第 8 节与 Spec 写，不读实现。每个用例一个新的状态根、一个新的收件端库。
 * 等页面上可观察的状态，不按固定时长等待。
 */

import {expect, test} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";

import {newAgentSession, openConversationAt} from "./agent-chat";
import {
    activateWindow,
    aiBadge,
    backButton,
    closeButton,
    composeEnvToggle,
    composeField,
    composeMessage,
    draftReminder,
    draftRow,
    feedbackStatus,
    feedbackTab,
    feedbackWindow,
    inviteNotice,
    nextStep,
    openFeedbackFromHelp,
    openFeedbackTab,
    openWorkbench,
    pendingRow,
    previewDestination,
    previewRaw,
    previewSummary,
    resultOf,
    sendButton,
    sentRow,
    winterSurvey,
} from "./support/feedback";
import {modelCalls, startFeedbackWorld} from "./support/feedback-world";
import type {FeedbackWorld} from "./support/feedback-world";

// 窗口与通知栈同屏：默认 1280 宽时工作台落到窄版，1440 起版式稳定。
test.use({viewport: {width: 1440, height: 900}});

let world: FeedbackWorld | null = null;

test.afterEach(async () => {
    if (world !== null) await world.stop();
    world = null;
});

test("验收 4（输出 1、9、10、11、20、21）：从帮助菜单写一份反馈、下一步、勾上环境后原文随之变化，回去改，发送得到“已发送”，已发送页与收件端都有这一份", async ({page}) => {
    world = await startFeedbackWorld(null, {name: "feedback-messages"});
    await openWorkbench(page, world.url);
    await openFeedbackFromHelp(page);
    await expect(feedbackTab(page, "compose")).toHaveAttribute("aria-selected", "true");

    await composeMessage(page, {category: "建议", title: "想要夜间模式", body: "夜里写作时屏幕太亮，希望有深色主题。", contact: "me@example.com"});
    await nextStep(page).click();

    // 清样：摘要、去向、默认收起的原文（输出 20）。
    await expect(previewSummary(page)).toContainText("想要夜间模式");
    await expect(previewSummary(page)).toContainText("夜里写作时屏幕太亮");
    await expect(previewSummary(page)).toContainText("me@example.com");
    await expect(previewDestination(page)).toContainText("发给 NeuroBook 官方站");
    await expect(previewRaw(page)).toHaveAttribute("data-collapsed");
    await previewRaw(page).getByText("将要发送的原文").click();
    await expect(previewRaw(page)).not.toHaveAttribute("data-collapsed");
    await expect(previewRaw(page)).toContainText("想要夜间模式");
    await expect(previewRaw(page)).not.toContainText("environment");

    // 勾“附上应用版本与环境”：摘要多出环境几项，原文多出 environment（输出 9）。
    // 窗口的摘要行没有逐行的属性（PreviewStep.md 记着这个缺口），环境几项按展开的列表与它的文字读。
    const environmentList = previewSummary(page).locator("[data-feedback-env-list]");
    await expect(environmentList).toBeHidden();
    await composeEnvToggle(page).click();
    await expect(previewRaw(page)).toContainText("environment");
    await expect(previewRaw(page)).toContainText("appVersion");
    await expect(environmentList).toBeVisible();
    for (const label of ["应用版本", "发行渠道", "运行形态", "系统", "界面语言"]) await expect(environmentList).toContainText(label);

    // 回去改：上一步回到编辑，字段是刚写的；改了标题再下一步，清样显示新标题。
    await backButton(page).click();
    await expect(composeField(page, "title")).toHaveValue("想要夜间模式");
    await composeField(page, "title").fill("想要深色主题");
    await nextStep(page).click();
    await expect(previewSummary(page)).toContainText("想要深色主题");
    await expect(previewSummary(page)).not.toContainText("想要夜间模式");

    await sendButton(page).click();
    await expect(resultOf(page, "recorded")).toBeVisible();
    await expect(feedbackWindow(page)).toContainText("已发送，谢谢");
    await feedbackWindow(page).getByRole("button", {name: "查看已发送"}).click();

    await expect(feedbackTab(page, "sent")).toHaveAttribute("aria-selected", "true");
    await expect(sentRow(page)).toHaveCount(1);
    await expect(sentRow(page)).toContainText("想要深色主题");
    await expect(sentRow(page)).toContainText("夜里写作时屏幕太亮");
    await expect(pendingRow(page)).toHaveCount(0);

    // 收件端记入的就是发送的那一份：类别、标题、正文、联系方式与环境。
    await expect.poll(async () => (await world!.ingest.storedMessages()).length).toBe(1);
    const [stored] = await world.ingest.storedMessages();
    expect(stored).toMatchObject({category: "suggestion", title: "想要深色主题", body: "夜里写作时屏幕太亮，希望有深色主题。", contact: "me@example.com"});
    expect(stored!.environment).not.toBeNull();
});

/** 草稿行右端的菜单：点开再点菜单项（可见文字）。 */
async function draftMenu(page: Page, row: Locator, item: "打开" | "删除草稿"): Promise<void> {
    await row.getByRole("button", {name: "草稿操作"}).click();
    await page.getByRole("menuitem", {name: item}).click();
}

test("输出 1：从帮助菜单打开，光标在正文；关窗后再从同一个菜单打开仍在正文（菜单关闭后还焦点不盖掉窗口的初始焦点）", async ({page}) => {
    world = await startFeedbackWorld(null, {name: "feedback-messages"});
    await openWorkbench(page, world.url);
    for (const round of [1, 2]) {
        await openFeedbackFromHelp(page);
        // 菜单的关闭过渡走完、再让出两个宏任务（还焦点的定时器在其中）之后，焦点仍在正文里。
        await expect(page.getByRole("menu")).toHaveCount(0);
        await page.evaluate(() => new Promise<void>((resolve) => setTimeout(() => setTimeout(resolve, 0), 0)));
        await expect(composeField(page, "body"), `第 ${String(round)} 次打开，菜单关闭之后`).toBeFocused();
        await closeButton(page).click();
        await expect(feedbackWindow(page)).toHaveCount(0);
    }
});

test("输出 3、16、22：写到一半关窗再开，草稿在草稿页，点它回到编辑；刷新页面后仍在；删除草稿先确认", async ({page}) => {
    world = await startFeedbackWorld(null, {name: "feedback-messages"});
    await openWorkbench(page, world.url);
    await openFeedbackFromHelp(page);
    await composeMessage(page, {category: "问题", title: "写到一半的标题", body: "还没写完的正文"});
    // 自动保存：状态写“已自动保存”之后关窗不丢字（输出 3、19）。
    await expect(feedbackWindow(page).locator("[data-feedback-save-state='saved']")).toBeVisible();
    await closeButton(page).click();
    await expect(feedbackWindow(page)).toHaveCount(0);

    // 再开：编辑过的那份不是“空白草稿”，所以另开一份新的；旧的在草稿页，新开的那份还没写字，不列出来。
    await openFeedbackFromHelp(page);
    await openFeedbackTab(page, "drafts");
    await expect(draftRow(page)).toHaveCount(1);
    const written = draftRow(page).filter({hasText: "写到一半的标题"});
    await expect(written).toHaveCount(1);
    await expect(draftRow(page).filter({hasText: "无标题草稿"})).toHaveCount(0);
    await expect(feedbackTab(page, "drafts")).toContainText("1");
    await written.click();
    await expect(feedbackTab(page, "compose")).toHaveAttribute("aria-selected", "true");
    await expect(composeField(page, "title")).toHaveValue("写到一半的标题");
    await expect(composeField(page, "body")).toHaveValue("还没写完的正文");

    // 刷新页面：草稿在服务端插件里，窗口按它重画。空白的那份直接复用，不再多开（输出 1）。
    await closeButton(page).click();
    await page.reload();
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await openFeedbackFromHelp(page);
    await openFeedbackTab(page, "drafts");
    await expect(draftRow(page)).toHaveCount(1);
    await draftMenu(page, draftRow(page).filter({hasText: "写到一半的标题"}), "打开");
    await expect(composeField(page, "body")).toHaveValue("还没写完的正文");

    // 删除先确认：取消不删，确认才删（输出 16）。
    await openFeedbackTab(page, "drafts");
    const target = draftRow(page).filter({hasText: "写到一半的标题"});
    await draftMenu(page, target, "删除草稿");
    const confirm = page.getByRole("alertdialog");
    await expect(confirm).toContainText("删除这份草稿？");
    await confirm.getByRole("button", {name: "取消"}).click();
    await expect(confirm).toHaveCount(0);
    await expect(target).toHaveCount(1);
    await draftMenu(page, target, "删除草稿");
    await page.getByRole("alertdialog").getByRole("button", {name: "删除草稿"}).click();
    await expect(target).toHaveCount(0);
    await expect(draftRow(page)).toHaveCount(0);
});

const agentCard = (page: Page): Locator => page.locator("[data-feedback-card='draft']");

test("输出 4、6、7、8、19、23：Agent 经 feedback_draft 写草稿：提醒出现，点“审阅”打开窗口并定位那份草稿，带“写作助手起草”，归用户之后刷新仍在；对话里的卡片显示草稿状态", async ({page, browser}) => {
    // 告知记录要在这次运行之前写下，否则遥测的告知通知会盖住对话的输入框。
    world = await startFeedbackWorld(browser, {name: "feedback-messages", acknowledged: true});
    await openConversationAt(page, world.url);
    await newAgentSession(page);
    await modelCalls(world, page, "feedback_draft", {title: "导出章节时丢了脚注", body: "把第三章导出成 Markdown 之后，脚注全没了。\n希望导出时保留。"}, "帮我把这个问题反馈给开发者", "草稿已经交给你审阅了。");

    // 卡片：草稿标题、正文前两行、可点“审阅”；状态是草稿（输出 7、23）。这一轮结束后整轮收起（同子代理卡片的用例），卡片在过程里，展开看。
    await page.locator("[data-turn-summary]").last().click();
    await expect(agentCard(page)).toHaveCount(1);
    await expect(agentCard(page)).toHaveAttribute("data-state", "draft");
    await expect(agentCard(page)).toContainText("导出章节时丢了脚注");
    await expect(agentCard(page)).toContainText("脚注全没了");
    // 提醒：右下角常驻通知，点“审阅”打开窗口、定位到这份草稿（输出 8、18）。
    await expect(draftReminder(page)).toBeVisible();
    await draftReminder(page).getByRole("button", {name: "审阅"}).click();
    await expect(feedbackTab(page, "compose")).toHaveAttribute("aria-selected", "true");
    await expect(composeField(page, "title")).toHaveValue("导出章节时丢了脚注");
    await expect(composeField(page, "body")).toHaveValue("把第三章导出成 Markdown 之后，脚注全没了。\n希望导出时保留。");
    await expect(aiBadge(page)).toBeVisible();
    await expect(aiBadge(page)).toContainText("写作助手起草");

    // 卡片的“审阅”同样打开窗口并选中这份草稿（输出 7）。
    await closeButton(page).click();
    await expect(feedbackWindow(page)).toHaveCount(0);
    await agentCard(page).locator("[data-feedback-card-review]").click();
    await expect(composeField(page, "title")).toHaveValue("导出章节时丢了脚注");

    // 打开之后它归用户，但来源标记仍在：关窗、刷新页面、从草稿页再打开，仍写“写作助手起草”（输出 6、19）。
    await closeButton(page).click();
    await expect(feedbackWindow(page)).toHaveCount(0);
    await page.reload();
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await openFeedbackFromHelp(page);
    await openFeedbackTab(page, "drafts");
    const row = draftRow(page).filter({hasText: "导出章节时丢了脚注"});
    await expect(row).toHaveCount(1);
    await row.click();
    await expect(composeField(page, "title")).toHaveValue("导出章节时丢了脚注");
    await expect(aiBadge(page)).toBeVisible();

    // 发送后记入的是这一份。
    await nextStep(page).click();
    await sendButton(page).click();
    await expect(resultOf(page, "recorded")).toBeVisible();
    await expect.poll(async () => (await world!.ingest.storedMessages()).map((message) => message.title)).toEqual(["导出章节时丢了脚注"]);
    await expect.poll(async () => (await world!.ingest.storedMessages())[0]?.category).toBe("other");

    // 卡片跟着草稿的去向换状态文字：已发送（输出 7）。结果页的“完成”回到新的空白草稿，窗口留着；关窗后看卡片。
    await feedbackWindow(page).locator("[data-feedback-done]").click();
    await closeButton(page).click();
    await expect(feedbackWindow(page)).toHaveCount(0);
    await page.locator("[data-turn-summary]").last().click();
    await expect(agentCard(page)).toHaveAttribute("data-state", "sent");
});

/** 收件端收到的、发往反馈地址的 POST 的请求体（解析成对象）。 */
async function postedMessages(): Promise<Array<{messageId: string; title: string}>> {
    const requests = await world!.ingest.requests();
    return requests.filter((request) => request.method === "POST" && request.path.endsWith("/messages")).map((request) => JSON.parse(request.body) as {messageId: string; title: string});
}

/** 打开窗口、写一份反馈、走到清样（还没点发送）。 */
async function composeAndPreview(page: Page, title: string, body: string): Promise<void> {
    await openFeedbackFromHelp(page);
    await composeMessage(page, {title, body});
    await nextStep(page).click();
    await expect(previewSummary(page)).toContainText(title);
}

test("验收 1（输出 11、12、21、22）：回执丢失：窗口写“已保存，稍后自动发送”，已发送页有“正在发送”一组；重启后用同一个编号重发，收件端只记一份，本机移到“已发送”", async ({page}) => {
    world = await startFeedbackWorld(null, {name: "feedback-messages"});
    await openWorkbench(page, world.url);
    await composeAndPreview(page, "回执丢了的反馈", "收件端记下了，回执在路上丢了。");
    await world.ingest.loseNextResponse();
    await sendButton(page).click();

    // 结果不明：保留待发的反馈。收件端其实已经记入。
    await expect(resultOf(page, "uncertain")).toBeVisible();
    await expect(feedbackWindow(page)).toContainText("已保存，稍后自动发送");
    await expect.poll(async () => (await world!.ingest.storedMessages()).length).toBe(1);
    await feedbackWindow(page).getByRole("button", {name: "查看正在发送"}).click();
    await expect(feedbackTab(page, "sent")).toHaveAttribute("aria-selected", "true");
    await expect(pendingRow(page)).toHaveCount(1);
    await expect(pendingRow(page)).toContainText("回执丢了的反馈");
    await expect(pendingRow(page)).toContainText("请求已发出过");
    await expect(sentRow(page)).toHaveCount(0);
    // “正在发送”的不计入已发送的份数（输出 17）；请求发出过的不能取消，只能放弃（输出 13）。
    await expect(feedbackTab(page, "sent")).toContainText(/已发送\s*0/u);
    await expect(pendingRow(page).locator("[data-feedback-cancel]")).toHaveCount(0);
    await expect(pendingRow(page).locator("[data-feedback-abandon]")).toBeVisible();
    const firstId = (await postedMessages())[0]!.messageId;

    // 重启：每次启动之后再试，同一个编号；服务端按编号去重，只记一份。
    await world.restart();
    await page.reload();
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await openFeedbackFromHelp(page);
    await openFeedbackTab(page, "sent");
    await expect(sentRow(page)).toHaveCount(1);
    await expect(sentRow(page)).toContainText("回执丢了的反馈");
    await expect(pendingRow(page)).toHaveCount(0);
    await expect(feedbackTab(page, "sent")).toContainText(/已发送\s*1/u);
    const posted = await postedMessages();
    expect(posted).toHaveLength(2);
    expect(posted.map((message) => message.messageId)).toEqual([firstId, firstId]);
    expect(await world.ingest.storedMessages()).toHaveLength(1);
});

test("输出 13、22：请求没发出过时可以取消发送，内容回到草稿，再发一次记入；发出过的只能放弃：行内确认，保留不动，确认放弃之后不再重发也不回草稿", async ({page}) => {
    world = await startFeedbackWorld(null, {name: "feedback-messages"});
    await openWorkbench(page, world.url);

    // 取消发送：收件端停着，请求在建立连接之前失败，没有请求发出过。
    await world.ingest.stop();
    await composeAndPreview(page, "取消发送的反馈", "收件端连不上。");
    await sendButton(page).click();
    await expect(resultOf(page, "uncertain")).toBeVisible();
    await feedbackWindow(page).getByRole("button", {name: "查看正在发送"}).click();
    await expect(pendingRow(page)).toHaveCount(1);
    await expect(pendingRow(page)).toContainText("还没发出过");
    await expect(pendingRow(page).locator("[data-feedback-abandon]")).toHaveCount(0);
    await pendingRow(page).locator("[data-feedback-cancel]").click();
    await expect(pendingRow(page)).toHaveCount(0);
    await openFeedbackTab(page, "drafts");
    const back = draftRow(page).filter({hasText: "取消发送的反馈"});
    await expect(back).toHaveCount(1);
    expect(await world.ingest.storedMessages()).toHaveLength(0);

    // 回到草稿的内容可以再发：收件端回来之后记入一份。
    await world.ingest.listen();
    await back.click();
    await expect(composeField(page, "body")).toHaveValue("收件端连不上。");
    await nextStep(page).click();
    await sendButton(page).click();
    await expect(resultOf(page, "recorded")).toBeVisible();
    await expect.poll(async () => (await world!.ingest.storedMessages()).map((message) => message.title)).toEqual(["取消发送的反馈"]);
    await feedbackWindow(page).locator("[data-feedback-done]").click();

    // 放弃发送：回执丢了，请求发出过。
    await composeMessage(page, {title: "放弃发送的反馈", body: "回执又丢了。"});
    await nextStep(page).click();
    await world.ingest.loseNextResponse();
    await sendButton(page).click();
    await expect(resultOf(page, "uncertain")).toBeVisible();
    await feedbackWindow(page).getByRole("button", {name: "查看正在发送"}).click();
    const pending = pendingRow(page).filter({hasText: "放弃发送的反馈"});
    await expect(pending).toHaveCount(1);
    await pending.locator("[data-feedback-abandon]").click();
    // 行内确认，不弹框；“保留”收起确认、行不动。
    const confirm = pending.locator("[data-feedback-abandon-confirm]");
    await expect(confirm).toContainText("开发者可能已经收到，确定放弃发送？");
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await confirm.locator("[data-feedback-abandon-keep]").click();
    await expect(confirm).toBeHidden();
    await expect(pending).toHaveCount(1);
    await pending.locator("[data-feedback-abandon]").click();
    await confirm.locator("[data-feedback-abandon-ok]").click();
    await expect(pending).toHaveCount(0);
    // 放弃之后既不在草稿里也不在已发送里。
    await openFeedbackTab(page, "drafts");
    await expect(draftRow(page).filter({hasText: "放弃发送的反馈"})).toHaveCount(0);
    await openFeedbackTab(page, "sent");
    await expect(sentRow(page).filter({hasText: "放弃发送的反馈"})).toHaveCount(0);
    await expect(sentRow(page).filter({hasText: "取消发送的反馈"})).toHaveCount(1);
});

test("验收 4（输出 11、19）：收件端回 400 invalid_message 时回到草稿，原因留着，改字后仍在，再点“发送”才清除", async ({page}) => {
    world = await startFeedbackWorld(null, {name: "feedback-messages"});
    await openWorkbench(page, world.url);
    await composeAndPreview(page, "会被退回的反馈", "第一次发送收件端说字段不对。");
    await world.ingest.script({status: 400, body: JSON.stringify({code: "invalid_message", field: "title"})});
    await sendButton(page).click();

    // 回到“写反馈”页，内容是发送的那一份，原因写在页脚（输出 11、19）。
    await expect(feedbackTab(page, "compose")).toHaveAttribute("aria-selected", "true");
    await expect(composeField(page, "title")).toHaveValue("会被退回的反馈");
    await expect(feedbackStatus(page)).toContainText("发送失败，可以修改后再发");
    await expect(pendingRow(page)).toHaveCount(0);
    expect(await world.ingest.storedMessages()).toHaveLength(0);

    // 改了字，原因仍在：改了一半不等于改好了。
    // 页脚的状态行被原因占着，看不到“已自动保存”：点“下一步”会先把改动存下，清样里是改过的字，回到上一步原因还在。
    await composeField(page, "body").fill("改过了的正文。");
    await expect(feedbackStatus(page)).toContainText("发送失败，可以修改后再发");
    await nextStep(page).click();
    await expect(previewSummary(page)).toContainText("改过了的正文。");
    await backButton(page).click();
    await expect(composeField(page, "body")).toHaveValue("改过了的正文。");
    await expect(feedbackStatus(page)).toContainText("发送失败，可以修改后再发");
    await nextStep(page).click();
    await sendButton(page).click();
    await expect(resultOf(page, "recorded")).toBeVisible();
    await expect(feedbackWindow(page)).not.toContainText("发送失败，可以修改后再发");
    await expect.poll(async () => (await world!.ingest.storedMessages()).map((message) => message.body)).toEqual(["改过了的正文。"]);
});

test("验收 4（输出 19）：标题留空点“下一步”：页脚写“请填写标题”、焦点回到标题，不进清样；补上标题后能进清样", async ({page}) => {
    world = await startFeedbackWorld(null, {name: "feedback-messages"});
    await openWorkbench(page, world.url);
    await openFeedbackFromHelp(page);
    await composeField(page, "body").fill("只写了正文，标题还空着。");
    // 焦点先放在正文：点“下一步”之后回到标题，才说明是校验把它拉回去的，不是它本来就在那里。
    await expect(composeField(page, "body")).toBeFocused();
    await nextStep(page).click();

    await expect(feedbackStatus(page)).toContainText("请填写标题");
    await expect(composeField(page, "title")).toBeFocused();
    await expect(previewSummary(page)).toHaveCount(0);

    await composeField(page, "title").fill("补上的标题");
    await nextStep(page).click();
    await expect(previewSummary(page)).toContainText("补上的标题");
});

test("输出 8（issue-reports 输出 15）：同一窗口里问卷邀请显示着时草稿提醒等着，邀请关掉之后提醒才出现", async ({page, browser}) => {
    // 要问卷邀请：自动取清单的延迟由可推时钟的入口缩短（探针入口的“第一次取随机数固定”被问题报告的发送器抢走，见交回摘要）。
    world = await startFeedbackWorld(browser, {name: "feedback-messages", acknowledged: true, survey: winterSurvey(), clock: true});
    await openConversationAt(page, world.url);
    await newAgentSession(page);
    // 邀请先到：窗口在前台、有过操作，启动后自动取到清单。
    await activateWindow(page);
    await expect(inviteNotice(page)).toBeVisible();

    await modelCalls(world, page, "feedback_draft", {title: "等邀请关掉之后再提醒", body: "两条通知不同时出现。"}, "写一份反馈草稿", "草稿写好了。");
    await page.locator("[data-turn-summary]").last().click();
    // 草稿已经存下（卡片按草稿编号画出了草稿状态；提醒在存下的那一刻就会交出，早于工具的结果回到模型与这句话出现），提醒还在等：邀请还显示着。
    await expect(page.locator("[data-feedback-card='draft']")).toHaveAttribute("data-state", "draft");
    await expect(inviteNotice(page)).toBeVisible();
    await expect(draftReminder(page)).toHaveCount(0);

    // 邀请关掉之后提醒出现。
    await inviteNotice(page).getByRole("button", {name: "关闭通知"}).click();
    await expect(inviteNotice(page)).toHaveCount(0);
    await expect(draftReminder(page)).toBeVisible();
});
