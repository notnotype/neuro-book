/**
 * nb-agent-ui 在 Lab 场景里的真实浏览器行为（docs/specs/ui/agent-conversation-view.md 验收 4、7、9、10、11、12 与
 * “历史与滚动”）：消息流随时间变化的跟随与阅读位置、历史分页与重试、原始视图、投递状态未知、已发送消息的标签与原图
 * 预览、回复 Markdown 的点击，以及输入框的投递方式、命令、附件、展开与模型下拉。这些都要真实的布局、滚动与焦点，
 * happy-dom 给不出，所以在这里测。迁自旧应用的 smoke（归档提交 865c9f593 的 scripts/smoke/agent-*.ts）。
 *
 * 场景里的“模拟宿主”按钮在 Lab 的控制抽屉里，按 `data-lab-action` 定位，用 DOM click 触发，不把焦点从消息流里抢走。
 * 动作从事件页签读（`tab=events`）。
 */

import {rm} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import type {LabDebugState} from "nbook/plugins/lab/shared/debug-api";

import {startDevSession} from "./fixtures";
import type {DevSession} from "./fixtures";

let tmp = "";
let dev: DevSession;

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "lab-agent-ui");
    dev = await startDevSession(join(tmp, "state"));
});

test.afterAll(async () => {
    dev.child.kill("SIGTERM");
    expect(await dev.exit).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

/** 位置比较的容差：小数像素取整后最多差 1px。 */
const TOLERANCE_PX = 1.5;

const labState = (page: Page) => page.evaluate(() => (window as unknown as {__nbLab?: {state(): LabDebugState}}).__nbLab?.state() ?? null);

async function openScene(page: Page, component: string, scene: string, viewport = "phone"): Promise<void> {
    await page.setViewportSize({width: 1440, height: 1100});
    await page.goto(`${dev.pageUrl}lab?c=${component}&s=${scene}&vp=${viewport}&tab=events`);
    // Lab 走 Vite 开发服务、首次加载约两千余个 ESM 模块，高负载下可能超过缺省 15s。
    await expect.poll(async () => (await labState(page))?.ready, {timeout: 45_000}).toBe(true);
    await frames(page);
}

const stage = (page: Page) => page.locator(".lab-main [data-lab-stage]");

/** 等两帧：界面更新之后的布局与 ResizeObserver 校正都已完成。 */
async function frames(page: Page): Promise<void> {
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

/** 点“模拟宿主”的按钮；用 DOM click，不把焦点从消息流里抢走。 */
async function labAction(page: Page, action: string): Promise<void> {
    await page.locator(`[data-lab-action="${action}"]`).evaluate((element) => (element as HTMLElement).click());
    await frames(page);
}

/** 事件页签里的 action，最早的在前；正文变化太频繁，不计入。 */
async function actions(page: Page): Promise<Array<Record<string, unknown>>> {
    const rows = await page.locator('[data-lab-panel="events"] .nb-lab-event-chip').evaluateAll((chips) => chips.map((chip) => ({
        name: chip.textContent?.trim() ?? "",
        payload: chip.nextElementSibling?.textContent?.trim() ?? "",
    })));
    return rows
        .filter((row) => row.name === "action")
        .map((row) => JSON.parse(row.payload) as Record<string, unknown>)
        .filter((payload) => payload.type !== "composer.draftChanged")
        .reverse();
}

const lastAction = async (page: Page) => (await actions(page)).at(-1);

async function streamMetrics(page: Page): Promise<{scrollTop: number; distance: number}> {
    return page.evaluate(() => {
        const stream = document.querySelector<HTMLElement>("[data-agent-stream]")!;
        return {scrollTop: stream.scrollTop, distance: stream.scrollHeight - stream.scrollTop - stream.clientHeight};
    });
}

async function scrollStreamTo(page: Page, top: number): Promise<void> {
    await page.evaluate((value) => {
        document.querySelector<HTMLElement>("[data-agent-stream]")!.scrollTop = value;
    }, top);
    await frames(page);
}

/** 记下探针元素（选择器匹配、且含有 text 的第一个；text 为 null 时取第一个），返回它相对消息流顶部的位置。 */
async function markProbe(page: Page, selector: string, text: string | null): Promise<number | null> {
    return page.evaluate(({selector, text}) => {
        const element = [...document.querySelectorAll(selector)].find((item) => text === null || item.textContent?.includes(text)) ?? null;
        (window as unknown as {__acvProbe?: Element | null}).__acvProbe = element;
        const stream = document.querySelector<HTMLElement>("[data-agent-stream]")!;
        return element === null ? null : element.getBoundingClientRect().top - stream.getBoundingClientRect().top;
    }, {selector, text});
}

/** 把匹配的元素滚到消息流顶部下方 40px 处并记为探针，返回它的位置。 */
async function readAt(page: Page, selector: string, text: string): Promise<number | null> {
    await page.evaluate(({selector, text}) => {
        const stream = document.querySelector<HTMLElement>("[data-agent-stream]")!;
        const element = [...document.querySelectorAll(selector)].find((item) => item.textContent?.includes(text));
        if (element !== undefined) stream.scrollTop += element.getBoundingClientRect().top - stream.getBoundingClientRect().top - 40;
    }, {selector, text});
    await frames(page);
    return markProbe(page, selector, text);
}

async function probeOffset(page: Page): Promise<number | null> {
    return page.evaluate(() => {
        const element = (window as unknown as {__acvProbe?: Element | null}).__acvProbe;
        const stream = document.querySelector<HTMLElement>("[data-agent-stream]")!;
        return element?.isConnected === true ? element.getBoundingClientRect().top - stream.getBoundingClientRect().top : null;
    });
}

function expectSameOffset(actual: number | null, expected: number | null, message: string): void {
    expect(actual, message).not.toBeNull();
    expect(expected, message).not.toBeNull();
    expect(Math.abs(actual! - expected!), message).toBeLessThanOrEqual(TOLERANCE_PX);
}

/** 历史行不再是加载中（夹具的模拟延迟是 700ms），并且校正已完成。 */
async function waitForHistoryIdle(page: Page): Promise<void> {
    await expect(page.locator("[data-history='loading']")).toHaveCount(0, {timeout: 10_000});
    await frames(page);
}

/** 从顶栏溢出菜单选一项，并等菜单关掉。 */
async function chooseOverflow(page: Page, item: string): Promise<void> {
    await stage(page).getByRole("button", {name: "更多操作"}).click();
    await page.getByRole("menuitem", {name: item}).click();
    await expect(page.getByRole("menu")).toBeHidden();
}

test.describe("对话视图的消息流", () => {
    test("停在底部时跟随；离开底部后下方的输出与整轮收起都不移动正在读的内容；回到最新（验收 4）", async ({page}) => {
        await openScene(page, "AgentConversationView", "running");
        expect((await streamMetrics(page)).distance).toBeLessThanOrEqual(24);

        await labAction(page, "stream");
        await labAction(page, "stream");
        expect((await streamMetrics(page)).distance, "停在底部时流式输出应跟随").toBeLessThanOrEqual(24);

        // 读第一轮的回复：它下面还有很多内容，下方的轮次收起后视口也不会被迫贴底。
        const before = await readAt(page, "[data-final-reply]", "主角叫林默");
        expect((await streamMetrics(page)).distance).toBeGreaterThan(24);
        await expect(page.locator("[data-jump-latest]")).toBeVisible();

        await labAction(page, "stream");
        await labAction(page, "step");
        await labAction(page, "stream");
        expectSameOffset(await probeOffset(page), before, "下方的流式输出与新步骤不应移动正在读的内容");

        await labAction(page, "finish");
        expectSameOffset(await probeOffset(page), before, "下方的轮次结束并整轮收起时，正在读的内容不应移动");

        await page.locator("[data-jump-latest]").click();
        await expect.poll(async () => (await streamMetrics(page)).distance).toBeLessThanOrEqual(24);
        await expect(page.locator("[data-jump-latest]")).toBeHidden();

        // 往上翻着读时发出一条消息：回到最新并恢复跟随。
        await readAt(page, "[data-final-reply]", "主角叫林默");
        await expect(page.locator("[data-jump-latest]")).toBeVisible();
        await stage(page).locator(".ProseMirror").click();
        await page.keyboard.type("继续写下一章");
        await page.keyboard.press("Enter");
        await expect.poll(async () => (await actions(page)).some((action) => action.type === "composer.submit")).toBe(true);
        await expect.poll(async () => (await streamMetrics(page)).distance).toBeLessThanOrEqual(24);
        await expect(page.locator("[data-jump-latest]")).toBeHidden();
    });

    test("滚到顶部再离开：顶端渐隐随之切换，消息流始终不画原生滚动条（workbench/views.md 输出 12，nb-ui 规范“滚动条”）", async ({page}) => {
        await openScene(page, "AgentConversationView", "long-conversation");
        const stream = page.locator("[data-agent-stream]");
        // 无头 Chromium 的滚动条不占宽，量 offsetWidth 与 clientWidth 之差看不出来；读计算样式。
        const state = () => stream.evaluate((element: HTMLElement) => ({scrollbar: getComputedStyle(element).scrollbarWidth, faded: element.classList.contains("acv-stream--faded")}));
        expect(await stream.evaluate((element) => element.scrollHeight > element.clientHeight), "场景要能滚").toBe(true);
        // 顶端渐隐的类随滚动位置切换，Vue 借此重写 class：先断言它确实切换了，再看原生滚动条仍不画。
        for (const top of [0, 300, 0]) {
            await scrollStreamTo(page, top);
            expect(await state(), `滚到 ${String(top)} 之后`).toEqual({scrollbar: "none", faded: top > 0});
        }
    });

    test("正在读过程时运行结束：最终回复停在原处，焦点从过程移到整轮摘要行", async ({page}) => {
        await openScene(page, "AgentConversationView", "running", "390x520");
        await labAction(page, "stream");
        const collapsed = page.locator(".acv-process [data-chain-summary][aria-expanded='false']");
        for (let round = 0; round < 8 && await collapsed.count() > 0; round += 1) await collapsed.first().click();
        await frames(page);
        await readAt(page, "[data-intermediate]", "平铺直叙");
        expect((await streamMetrics(page)).distance).toBeGreaterThan(24);
        const reply = await markProbe(page, "[data-final-reply]", "深夜来客");
        expect(reply).not.toBeNull();
        await page.evaluate(() => document.querySelector<HTMLElement>(".acv-process [data-chain-summary]")?.focus({preventScroll: true}));

        await labAction(page, "finish");
        expectSameOffset(await probeOffset(page), reply, "运行结束整轮收起时，最终回复应停在原处");
        expect(await page.evaluate(() => document.activeElement?.hasAttribute("data-turn-summary") ?? false)).toBe(true);
    });

    test("加载更早一页后可见内容不动，开头不完整的一轮沿用同一个组件；全部加载后各轮收起（验收 7）", async ({page}) => {
        await openScene(page, "AgentConversationView", "history-paged");
        await waitForHistoryIdle(page);
        await page.evaluate(() => {
            (window as unknown as {__acvFirstTurn?: Element | null}).__acvFirstTurn = document.querySelector(".acv-turn");
        });
        const firstTurn = () => page.evaluate(() => {
            const turn = (window as unknown as {__acvFirstTurn?: Element | null}).__acvFirstTurn;
            return {connected: turn?.isConnected ?? false, hasUser: turn?.querySelector("[data-role='user']") != null};
        });
        await scrollStreamTo(page, 0);
        const before = await markProbe(page, ".acv-turn [data-role='assistant'] .acv-message__head", null);
        await expect(page.locator("[data-history='loading']")).toHaveCount(1);
        await waitForHistoryIdle(page);
        expectSameOffset(await probeOffset(page), before, "加载更早一页后，原来可见的内容不应移动");
        expect((await firstTurn()).connected).toBe(true);

        for (let round = 0; round < 6 && await page.locator("[data-history]").count() > 0; round += 1) {
            await scrollStreamTo(page, 0);
            await waitForHistoryIdle(page);
        }
        await expect(page.locator("[data-history]")).toHaveCount(0);
        expect(await firstTurn()).toEqual({connected: true, hasUser: true});
        await expect(page.locator("[data-turn-summary][aria-expanded='true']")).toHaveCount(0);
    });

    test("加载失败时顶部显示错误与重试，重试成功后多出更早的轮次", async ({page}) => {
        await openScene(page, "AgentConversationView", "history-error");
        const error = page.locator("[data-history='error']");
        await expect(error).toBeVisible();
        const count = await page.locator(".acv-turn").count();
        await error.locator("button").click();
        await waitForHistoryIdle(page);
        await expect(error).toHaveCount(0);
        expect(await page.locator(".acv-turn").count()).toBeGreaterThan(count);
    });

    test("溢出菜单切到原始视图：每条消息一块，系统条目全文可见；再切回分轮视图（验收 9）", async ({page}) => {
        await openScene(page, "AgentConversationView", "long-conversation");
        await chooseOverflow(page, "原始视图");
        await expect(page.locator("[data-raw-view] > article")).toHaveCount(22);
        await expect(page.locator("[data-raw-view] > article[data-raw-kind='system']")).toHaveCount(4);
        await expect(page.locator("[data-raw-view]")).toContainText("不要改动");
        await chooseOverflow(page, "分轮视图");
        await expect(page.locator(".acv-turn").first()).toBeVisible();
        await expect(page.locator("[data-raw-view]")).toHaveCount(0);
    });

    test("投递状态未知：有说明、没有编辑；重新发送后经发送中确认，移除后消息消失（验收 10）", async ({page}) => {
        await openScene(page, "AgentConversationView", "message-states");
        const users = page.locator(".acv-message[data-role='user']");
        const lastUser = users.last();
        await expect(lastUser.getByText("可能已发送，重新发送可能产生重复")).toBeVisible();
        await expect(lastUser.getByRole("button", {name: "编辑"})).toHaveCount(0);
        await lastUser.getByRole("button", {name: "重新发送"}).click();
        await expect(lastUser.getByText("发送中").first()).toBeVisible();
        await expect(lastUser.getByText("发送中")).toHaveCount(0, {timeout: 5_000});
        await expect(lastUser.getByRole("button", {name: "编辑"})).toHaveCount(1);

        await openScene(page, "AgentConversationView", "message-states");
        const count = await users.count();
        await users.last().getByRole("button", {name: "移除"}).click();
        await expect(users).toHaveCount(count - 1);
    });

    test("已发送消息按文字写法显示：点引用发出 reference.open，点图片打开原图预览且整张留在画布里，没有地址的图片不打开", async ({page}) => {
        await openScene(page, "AgentConversationView", "message-states");
        const message = page.locator(".acv-user-content", {hasText: "先读"});
        await message.scrollIntoViewIfNeeded();
        await expect(message.locator("[data-prompt-card]")).toHaveCount(3);
        await expect(message.locator("[data-prompt-paste] [data-prompt-paste-action='expand']")).toHaveCount(1);
        await message.locator("[data-inline-chip='reference']").first().click();
        await expect.poll(async () => (await lastAction(page))?.type).toBe("reference.open");

        await message.locator("[data-inline-chip='image']").nth(1).click();
        await frames(page);
        await expect(page.locator("[role='dialog']")).toHaveCount(0);
        await message.locator("[data-inline-chip='image']").first().click();
        const image = page.locator("[role='dialog'] img");
        await expect(image).toBeVisible();
        const [canvasBox, dialogBox, imageBox] = await Promise.all([page.locator("[data-lab-canvas]").boundingBox(), page.locator("[role='dialog']").boundingBox(), image.boundingBox()]);
        const inside = (inner: typeof canvasBox, outer: typeof canvasBox) => inner !== null && outer !== null
            && inner.x >= outer.x - 0.5 && inner.y >= outer.y - 0.5 && inner.x + inner.width <= outer.x + outer.width + 0.5 && inner.y + inner.height <= outer.y + outer.height + 0.5;
        expect(inside(dialogBox, canvasBox) && inside(imageBox, dialogBox), "原图预览应整个留在画布里，图片不被裁掉").toBe(true);
        await page.keyboard.press("Escape");
        await expect(page.locator("[role='dialog']")).toHaveCount(0);
    });

    test("运行中逐步展开：思维链与工具组不用点就逐项列出（验收 22）", async ({page}) => {
        await openScene(page, "AgentConversationView", "running-live");
        await expect(stage(page).locator(".acv-steps").first()).toBeVisible();
        // 思考折叠时露出去掉 Markdown 标记的第一段（验收 30）。
        const steps = stage(page).locator(".acv-steps").first();
        await expect(steps.locator(".nb-collapsible-row__detail", {hasText: "读第六章开头"})).toBeVisible();
        expect(await steps.innerText()).not.toContain("**");
        await openScene(page, "AgentConversationView", "running");
        await expect(stage(page).locator(".acv-steps")).toHaveCount(0);
    });

    test("运行中不能补充说明与稍后发送：回车与 Ctrl+回车都不发送，发送键禁用；登记的命令照常执行（验收 23）", async ({page}) => {
        await openScene(page, "AgentConversationView", "running-no-steer");
        const editor = stage(page).locator(".ProseMirror");
        await editor.click();
        await page.keyboard.type("加快节奏");
        await expect(page.locator("[data-composer-action='send']")).toBeDisabled();
        await page.keyboard.press("Enter");
        await page.keyboard.press("Control+Enter");
        expect((await actions(page)).some((action) => action.type === "composer.submit")).toBe(false);
        await page.keyboard.press("Control+A");
        await page.keyboard.press("Backspace");
        await page.keyboard.type("/ren");
        await expect(page.getByRole("option")).toHaveCount(1);
        await page.keyboard.press("Enter");
        await page.keyboard.type("第三章 雨夜");
        await page.keyboard.press("Enter");
        await expect.poll(() => lastAction(page)).toEqual({type: "command.run", name: "rename", argsText: "第三章 雨夜"});
    });

    test("嵌入别的页面：没有顶栏与模型下拉，答案卡片照常显示（验收 24）", async ({page}) => {
        await openScene(page, "AgentConversationView", "embedded");
        const body = stage(page);
        await expect(body.locator("[data-lab-answer]")).toHaveCount(1);
        await expect(body.getByRole("button", {name: "更多操作"})).toHaveCount(0);
        await expect(body.locator(".acv-model-picker__trigger")).toHaveCount(0);
    });

    test("结果节点：整轮收起后答案卡片仍露出，被退回的那次收在过程里；卡片里的出处与复制分别到达宿主（验收 20、21）", async ({page}) => {
        await openScene(page, "AgentConversationView", "answer");
        const body = stage(page);
        await expect(body.locator("[data-lab-answer]")).toHaveCount(1);
        await expect(body.locator("[data-lab-answer]")).toContainText("第十二下钟声");
        await expect(body.locator("[data-turn-summary]")).toHaveCount(1);
        await body.locator("[data-answer-ref]").first().click();
        await expect.poll(() => lastAction(page)).toEqual({type: "reference.open", target: "paragraph://3.4"});
        await body.locator("[data-role='assistant'] .acv-message__actions").getByRole("button", {name: "复制"}).click();
        await expect.poll(() => lastAction(page)).toEqual({type: "tool.copy", toolCallId: "w7"});
        // 展开整轮与思维链：被退回的那次是一行、写着退回原因，答案卡片仍只有一张（验收 29）。
        await body.locator("[data-turn-summary]").click();
        await body.locator("[data-chain-summary]").first().click();
        await expect(body.locator(".acv-steps")).toContainText("退回：evidence 不能为空");
        await expect(body.locator("[data-lab-answer]")).toHaveCount(1);
    });

    test("附注：整轮收起后没核实的出处仍在回复气泡里，点出处到达宿主；没登记的附注显示为淡色一行（验收 28）", async ({page}) => {
        await openScene(page, "AgentConversationView", "reply-unverified");
        const body = stage(page);
        const replies = body.locator("[data-final-reply]");
        await expect(body.locator("[data-turn-summary]").first()).toBeVisible();
        await expect(replies.first().locator("[data-lab-unverified]")).toContainText("41.20");
        await replies.first().locator("[data-unverified-ref]").click();
        await expect.poll(() => lastAction(page)).toEqual({type: "reference.open", target: "paragraph://41.20"});
        await expect(replies.last().locator("[data-annotation='nb-story.reading-position']")).toHaveText("这一轮按读到 41.30 的位置回答");
    });

    test("会话列表：点一行发 session.select，点新建发 session.create，出错时重试发 sessions.refresh（验收 26、27）", async ({page}) => {
        await openScene(page, "AgentSessionList", "list");
        const body = stage(page);
        await expect(body.locator("[data-session]")).toHaveCount(6);
        await expect(body.locator("[data-session='c-overview']")).toHaveAttribute("aria-current", "true");
        // 场景里有带提醒、没有说明、运行中与带标记的行：同一列表的行等高。
        const heights = await body.locator("[data-session]").evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().height));
        expect(new Set(heights).size).toBe(1);
        await body.locator("[data-session='c-early']").click();
        await expect.poll(() => lastAction(page)).toEqual({type: "session.select", sessionId: "c-early"});
        await body.locator("[data-session-create]").click();
        await expect.poll(() => lastAction(page)).toEqual({type: "session.create"});
        await openScene(page, "AgentSessionList", "error");
        await stage(page).locator("[data-session-retry]").click();
        await expect.poll(() => lastAction(page)).toEqual({type: "sessions.refresh"});
    });

    test("回复里 Markdown 的引用、外链与图片：分别发出 reference.open、link.open 与视图内部的原图预览请求", async ({page}) => {
        await openScene(page, "AgentMarkdown", "links");
        const body = stage(page);
        await body.locator("[data-reference-link]").first().click();
        await body.getByRole("link", {name: "排版指南"}).click();
        await body.locator("img").first().click();
        await expect.poll(async () => (await actions(page)).map((action) => action.type)).toEqual(["reference.open", "link.open", "image.preview"]);
        expect((await actions(page))[1]).toEqual({type: "link.open", href: "https://example.com/guide"});
    });

    test("英文界面：视图自己的文字（顶栏、溢出菜单）与子组件的文字都是英文", async ({page}) => {
        await openScene(page, "AgentConversationView", "english");
        const more = stage(page).getByRole("button", {name: "More actions"});
        await expect(more).toBeVisible();
        await expect(stage(page).locator("[data-turn-summary]").first()).toContainText("Process");
        await more.click();
        await expect(page.getByRole("menuitem", {name: "Raw view"})).toBeVisible();
    });

    test("没有注入渲染组件：回复按纯文字显示，输入框是普通文本框", async ({page}) => {
        await openScene(page, "AgentConversationView", "plain");
        await expect(stage(page).locator("[data-final-reply]").first()).toBeVisible();
        await expect(stage(page).locator(".nb-markdown")).toHaveCount(0);
        await expect(stage(page).locator(".plain-markdown").first()).toBeVisible();
        await expect(stage(page).locator("textarea.plain-prompt-editor")).toHaveCount(1);
        await expect(stage(page).locator(".ProseMirror")).toHaveCount(0);
    });

    test("普通文本框的空态占位：比宽度长时是单行（不折成两行被裁半行）", async ({page}) => {
        await openScene(page, "PlainPromptEditor", "long-placeholder", "360x800");
        const whiteSpace = await stage(page).locator("textarea.plain-prompt-editor").evaluate((element) => getComputedStyle(element, "::placeholder").whiteSpace);
        expect(whiteSpace).toBe("nowrap");
    });

    test("内核日志回放：真实内核的日志画成一轮，过程摘要计入两次工具调用，最终回复是 Markdown", async ({page}) => {
        await openScene(page, "AgentConversationView", "harness-replay", "1400x900");
        await expect(stage(page).locator(".acv-turn")).toHaveCount(1);
        await expect(stage(page).locator("[data-turn-summary]")).toContainText("2 次操作");
        const reply = stage(page).locator("[data-final-reply]");
        await expect(reply).toContainText("只有林默听见了第十二下钟声");
        await expect(reply.locator("strong")).toHaveText("林默");
    });

    test("角色行（ui/agent-conversation-view.md 验收 59）：会话档写岗位名、bot 档写 bot 名字；名字不全大写、字距不拉开", async ({page}) => {
        await openScene(page, "AgentConversationView", "role-row", "390x844");
        const role = stage(page).locator('[data-role="assistant"] .acv-role');
        await expect(role).toHaveText("写作助手");
        const style = await role.evaluate((element) => {
            const computed = getComputedStyle(element);
            return {transform: computed.textTransform, spacing: computed.letterSpacing};
        });
        expect(style).toEqual({transform: "none", spacing: "normal"});
        await openScene(page, "AgentConversationView", "role-row-bot", "390x844");
        await expect(stage(page).locator('[data-role="assistant"] .acv-role')).toHaveText("小星");
        await expect(stage(page).locator('[data-role="user"] .acv-role')).toHaveText("我");
        await openScene(page, "AgentConversationView", "role-row-en", "390x844");
        const english = stage(page).locator('[data-role="assistant"] .acv-role');
        // 岗位名不随界面语言（bots 输出 31）：英文界面里助手一侧是中文岗位名，用户一侧是 You。
        await expect(english).toHaveText("通用助手");
        await expect(stage(page).locator('[data-role="user"] .acv-role')).toHaveText("You");
        expect(await english.evaluate((element) => getComputedStyle(element).textTransform)).toBe("none");
    });

    test("角色行：很长的岗位名单行省略并给全名提示，模型标签与右端操作条仍在头部之内", async ({page}) => {
        await openScene(page, "AgentConversationView", "role-row-long", "390x844");
        const head = stage(page).locator('[data-role="assistant"] .acv-message__head');
        const role = head.locator(".acv-role");
        await expect(role).toHaveAttribute("title", "给长篇小说《雨夜钟楼》专用的责任编辑星璃（第三版）");
        const measured = await head.evaluate((element) => {
            const roleEl = element.querySelector(".acv-role") as HTMLElement;
            const model = element.querySelector("[data-model-plate]") as HTMLElement;
            const actions = element.querySelector(".acv-message__actions") as HTMLElement;
            const box = element.getBoundingClientRect();
            return {
                ellipsized: roleEl.scrollWidth > roleEl.clientWidth,
                headOverflows: element.scrollWidth > element.clientWidth,
                modelInside: model.getBoundingClientRect().right <= box.right + 0.5,
                actionsInside: actions.getBoundingClientRect().right <= box.right + 0.5,
            };
        });
        expect(measured).toEqual({ellipsized: true, headOverflows: false, modelInside: true, actionsInside: true});
    });

    test("消息头：放不下时操作钮换到下一行，短岗位名“星璃”与模型铭牌都完整显示、不被省略", async ({page}) => {
        // 390 宽与更窄的头部各量一次：名字没被省略，头部不溢出；铭牌在 390 宽里写全。
        for (const viewport of ["390x844", "220x700"] as const) {
            await openScene(page, "AgentConversationView", "role-row-short-name-long-model", viewport);
            const head = stage(page).locator('[data-role="assistant"] .acv-message__head');
            const measured = await head.evaluate((element) => {
                const role = element.querySelector(".acv-role") as HTMLElement;
                const model = element.querySelector("[data-model-plate]") as HTMLElement;
                return {
                    roleShown: role.scrollWidth <= role.clientWidth,
                    plateShown: [...model.children].every((part) => part.scrollWidth <= part.clientWidth + 1),
                    headOverflows: element.scrollWidth > element.clientWidth,
                };
            });
            expect(measured, viewport).toEqual({roleShown: true, plateShown: viewport === "390x844" ? true : measured.plateShown, headOverflows: false});
        }
    });

    test("bot 档第一屏（验收 57、58）：头像、名字与起手式，没有最近对话；岗位不可用时起手式不可点；头像读不出来退回徽章", async ({page}) => {
        await openScene(page, "AgentConversationView", "bot-welcome", "390x844");
        const welcome = stage(page).locator("[data-agent-welcome]");
        await expect(welcome.locator("h2")).toHaveText("星璃");
        await expect(welcome.locator("[data-welcome-avatar]")).toBeVisible();
        await expect(welcome.locator("[data-welcome-starter]")).toHaveCount(3);
        await expect(welcome.locator("[data-welcome-recent]")).toHaveCount(0);
        await openScene(page, "AgentConversationView", "bot-welcome-unavailable", "390x844");
        await expect(stage(page).locator("[data-welcome-starter]").first()).toHaveAttribute("aria-disabled", "true");
        await expect(stage(page).locator("[data-welcome-action='add-provider']")).toBeVisible();
        await openScene(page, "AgentConversationView", "bot-welcome-broken-avatar", "390x844");
        await expect(stage(page).locator(".acv-welcome__badge")).toBeVisible();
        await expect(stage(page).locator("[data-welcome-avatar]")).toHaveCount(0);
    });

    test("bot 档第一屏：起手式标题行在“点击填入输入框”提示与恢复按钮之间等高，下面的起手式列表不随互换位移", async ({page}) => {
        // 标题行高度取最高的一项：提示是小字，恢复按钮是 sm 高。两个场景标题行的高度与它到第一条起手式的距离必须相同。
        const measure = async (scene: string) => {
            await openScene(page, "AgentConversationView", scene, "390x844");
            return stage(page).locator("[data-agent-welcome]").evaluate((welcome) => {
                const head = welcome.querySelector(".acv-welcome__group-head--starters") as HTMLElement;
                const first = welcome.querySelector("[data-welcome-starter]") as HTMLElement;
                return {headHeight: head.getBoundingClientRect().height, firstStarterBelowHead: first.getBoundingClientRect().top - head.getBoundingClientRect().top};
            });
        };
        const hint = await measure("bot-welcome");
        const actions = await measure("bot-welcome-unavailable");
        test.info().annotations.push({type: "starters-head", description: JSON.stringify({hint, actions})});
        expect(actions).toEqual(hint);
    });

    test("思考与提醒是淡色小字：注入的 Markdown 显示也用所在位置的颜色与字号", async ({page}) => {
        await openScene(page, "AgentConversationView", "long-conversation", "1400x900");
        // 思考收在整轮、思维链与思考行三层折叠里：逐层点开，直到消息流里没有收起的项。
        const collapsed = page.locator("[data-agent-stream] [aria-expanded='false']");
        for (let round = 0; round < 40 && await collapsed.count() > 0; round += 1) await collapsed.first().evaluate((element) => (element as HTMLElement).click());
        const thinking = page.locator(".acv-thinking .nb-markdown").first();
        await expect(thinking).toBeVisible();
        const [body, muted] = await Promise.all([
            page.locator("[data-final-reply] .nb-markdown").first().evaluate((element) => {
                const style = getComputedStyle(element);
                return {color: style.color, size: style.getPropertyValue("--markdown-font-size").trim()};
            }),
            thinking.evaluate((element) => {
                const style = getComputedStyle(element);
                return {color: style.color, size: style.getPropertyValue("--markdown-font-size").trim()};
            }),
        ]);
        expect(muted.color).not.toBe(body.color);
        expect(muted.size).not.toBe(body.size);
    });

    test("步骤行在过程区里收窄到 6px 内边距，单独挂载时是缺省的 8px", async ({page}) => {
        await openScene(page, "CollapsibleRow", "plain");
        const padding = (locator: ReturnType<Page["locator"]>) => locator.evaluate((element) => getComputedStyle(element).paddingLeft);
        expect(await padding(stage(page).locator(".nb-collapsible-row__row").first())).toBe("8px");

        await openScene(page, "AgentConversationView", "running");
        const collapsed = page.locator(".acv-process [data-chain-summary][aria-expanded='false']").first();
        await collapsed.click();
        await expect(page.locator(".acv-steps .nb-collapsible-row__row").first()).toBeVisible();
        expect(await padding(page.locator(".acv-steps .nb-collapsible-row__row").first())).toBe("6px");
    });
});

test.describe("重取开场与清空上下文的线（ui/agent-conversation-view.md 验收 48）", () => {
    /** 场景里各句话的文字：线夹在前后两轮之间，所以先后用文字在消息流里的位置判断。 */
    const TEXTS = {
        "zh-CN": {
            scene: "bot-context-lines", empty: "bot-empty-context-lines",
            reloaded: "已重新读取人设与记忆", cleared: "已清空上下文", reloadHelp: "重新读取人设与记忆", clearHelp: "清空模型看到的上下文，旧消息留在这里",
            firstAnswer: "写到雨夜进药铺", secondAsk: "明早帮我把读者评论整理一下。", secondAnswer: "好，明早整理好放在这里。", thirdAnswer: "昨晚的评论整理好了",
        },
        "en-US": {
            scene: "bot-context-lines-en", empty: "bot-empty-context-lines-en",
            reloaded: "Persona and memory reloaded", cleared: "Context cleared", reloadHelp: "Reload persona and memory", clearHelp: "Clear the context the model sees; earlier messages stay here",
            firstAnswer: "At the rainy night in the apothecary", secondAsk: "Sort the reader comments for me tomorrow morning.", secondAnswer: "Sure, they will be here in the morning.", thirdAnswer: "Last night's comments are sorted",
        },
    } as const;
    const streamLines = (page: Page) => page.locator("[data-agent-stream] [data-divider]");

    for (const locale of ["zh-CN", "en-US"] as const) {
        const texts = TEXTS[locale];

        test(`${locale}：两轮之间是重取的线、第二轮（有过程，整轮收起）之后是清空的线，结果仍露出；两条线都不能展开`, async ({page}) => {
            await openScene(page, "AgentConversationView", texts.scene);
            await expect(streamLines(page)).toHaveText([texts.reloaded, texts.cleared]);
            // 第二轮有工具调用，整轮收起成一行摘要；结果与清空的线仍在页面上。
            const summary = page.locator("[data-agent-stream] [data-turn-summary]");
            await expect(summary).toHaveCount(1);
            await expect(summary).toHaveAttribute("aria-expanded", "false");
            await expect(page.locator("[data-agent-stream]").getByText(texts.secondAnswer)).toBeVisible();
            await expect(streamLines(page).nth(1)).toBeVisible();

            // 先后：第一轮的回复、重取的线、第二轮的提问与回复、清空的线、第三轮的回复。
            const order = await page.locator("[data-agent-stream]").evaluate((element, parts) => {
                const all = element.textContent ?? "";
                return parts.map((part) => all.indexOf(part));
            }, [texts.firstAnswer, texts.reloaded, texts.secondAsk, texts.secondAnswer, texts.cleared, texts.thirdAnswer]);
            expect(order.every((index) => index >= 0), `文字都在消息流里：${JSON.stringify(order)}`).toBe(true);
            expect([...order].sort((a, b) => a - b)).toEqual(order);

            // 线没有可点的东西：不是按钮、没有展开状态，点一下什么也不多出来。
            await expect(streamLines(page).locator("button, [aria-expanded]")).toHaveCount(0);
            for (const index of [0, 1]) await streamLines(page).nth(index).click();
            await frames(page);
            await expect(streamLines(page)).toHaveText([texts.reloaded, texts.cleared]);
            await expect(page.locator("[data-compaction-detail]")).toHaveCount(0);

            // 命令列了 reload、clear：/ 菜单有这两条，说明是 bot 档的写法。
            await stage(page).locator(".ProseMirror").click();
            await page.keyboard.type("/re");
            await expect(page.getByRole("option", {name: /\/reload/u})).toContainText(texts.reloadHelp);
            await page.keyboard.press("Control+A");
            await page.keyboard.press("Backspace");
            await page.keyboard.type("/cl");
            await expect(page.getByRole("option", {name: /\/clear/u})).toContainText(texts.clearHelp);
        });

        test(`${locale}：空对话里先清空、再重取：两条线单独成行，不在助手的气泡里；390 宽不横向溢出`, async ({page}) => {
            // 前提：有轮次的场景里，助手气泡、头像与整轮摘要这些选择器确实选得到，下面“没有”才有意义。
            await openScene(page, "AgentConversationView", texts.scene, "390x700");
            await expect(page.locator("[data-agent-stream] [data-role='assistant']").first()).toBeVisible();
            await expect(page.locator("[data-agent-stream] .acv-avatar, [data-agent-stream] [data-turn-avatar]").first()).toBeVisible();
            await expect(page.locator("[data-agent-stream] [data-turn-summary]")).toHaveCount(1);
            await expectNoHorizontalOverflow(page);

            await openScene(page, "AgentConversationView", texts.empty, "390x700");
            await expect(streamLines(page)).toHaveText([texts.cleared, texts.reloaded]);
            await expect(page.locator("[data-agent-stream] [data-role]")).toHaveCount(0);
            await expect(page.locator("[data-agent-stream] .acv-avatar, [data-agent-stream] [data-turn-avatar]")).toHaveCount(0);
            await expect(page.locator("[data-agent-stream] [data-turn-summary]")).toHaveCount(0);
            // 线本身：不在助手或用户一侧的消息里，也不在气泡里（没有轮次时它们挂在一个只装线的外层里，外层不画头像与角色名）。
            expect(await streamLines(page).evaluateAll((items) => items.map((item) => item.closest("[data-role], .acv-bubble") !== null))).toEqual([false, false]);
            await expect(streamLines(page).locator("button, [aria-expanded]")).toHaveCount(0);
            await expectNoHorizontalOverflow(page);
        });
    }

    /** 消息流与每条线都放得进可见宽度：scrollWidth 不超过 clientWidth，线的右缘不越过消息流。 */
    async function expectNoHorizontalOverflow(page: Page): Promise<void> {
        const metrics = await page.locator("[data-agent-stream]").evaluate((stream) => {
            const box = stream.getBoundingClientRect();
            return {
                scroll: stream.scrollWidth - stream.clientWidth,
                lines: Array.from(stream.querySelectorAll<HTMLElement>("[data-divider]")).map((line) => ({over: line.scrollWidth - line.clientWidth, right: line.getBoundingClientRect().right - box.right})),
            };
        });
        expect(metrics.scroll).toBeLessThanOrEqual(1);
        for (const line of metrics.lines) {
            expect(line.over).toBeLessThanOrEqual(1);
            expect(line.right).toBeLessThanOrEqual(1);
        }
    }
});

test.describe("输入框", () => {
    const editor = (page: Page) => stage(page).locator(".ProseMirror");
    const cardStates = (page: Page) => stage(page).locator("[data-prompt-card-state]").evaluateAll((elements) => elements.map((element) => element.getAttribute("data-prompt-card-state") ?? ""));

    async function attach(page: Page, files: Array<{name: string; mimeType: string}>): Promise<void> {
        const chooser = page.waitForEvent("filechooser");
        await page.locator("[data-composer-action='plus']").click();
        await page.getByRole("menuitem", {name: "添加附件"}).click();
        await (await chooser).setFiles(files.map((file) => ({...file, buffer: Buffer.from("lab")})));
    }

    test("插件的命令列在内置命令之后，说明照文字值翻译；选中后发出 command.run", async ({page}) => {
        await openScene(page, "AgentConversationComposer", "plugin-commands");
        await editor(page).click();
        await page.keyboard.type("/");
        const options = page.getByRole("option");
        await expect(options).toHaveCount(5);
        expect(await options.evaluateAll((items) => items.map((item) => item.textContent ?? ""))).toEqual([
            expect.stringContaining("/compact"), expect.stringContaining("/reload"), expect.stringContaining("/rename"),
            expect.stringContaining("按当前章节生成大纲 · 章节名"), expect.stringContaining("/timeline"),
        ]);
        await page.keyboard.type("out");
        await page.keyboard.press("Enter");
        await page.keyboard.type("第三章");
        await page.keyboard.press("Enter");
        await expect.poll(() => lastAction(page)).toEqual({type: "command.run", name: "outline", argsText: "第三章"});
    });

    test("空闲：回车以 prompt 发送并由宿主清空；开头的 / 列出命令与参数提示并发出 command.run；Shift+Tab 切换模式（验收 12）", async ({page}) => {
        await openScene(page, "AgentConversationComposer", "idle");
        await editor(page).click();
        await page.keyboard.type("把第三章改紧凑");
        await page.keyboard.press("Enter");
        await expect.poll(() => lastAction(page)).toEqual({type: "composer.submit", text: "把第三章改紧凑", delivery: "prompt"});
        await expect(editor(page)).toHaveText("");

        await page.keyboard.type("/ren");
        // 菜单传送到页面上的浮层，不在舞台里。
        const options = page.getByRole("option");
        await expect(options).toHaveCount(1);
        await expect(options.first()).toContainText("/rename");
        await expect(options.first()).toContainText("新标题");
        await page.keyboard.press("Enter");
        await page.keyboard.type("第三章 雨夜");
        await page.keyboard.press("Enter");
        await expect.poll(() => lastAction(page)).toEqual({type: "command.run", name: "rename", argsText: "第三章 雨夜"});

        await page.keyboard.press("Shift+Tab");
        await expect.poll(() => lastAction(page)).toEqual({type: "mode.set", mode: "discuss"});
        await expect(page.locator("[data-composer-action='mode'].is-accent")).toHaveCount(1);
    });

    test("运行中：正文为空时是停止；回车是 steer、Ctrl+回车是 followup，两条依次进待发消息列表（验收 11）", async ({page}) => {
        await openScene(page, "AgentConversationComposer", "running");
        await expect(page.locator("[data-composer-action='stop']")).toHaveCount(1);
        await editor(page).click();
        await page.keyboard.type("保留雨夜那段");
        await expect(page.locator("[data-composer-action='send']")).toHaveCount(1);
        await page.keyboard.press("Enter");
        await page.keyboard.type("下一轮查错别字");
        await page.keyboard.press("Control+Enter");
        await expect.poll(async () => (await actions(page)).filter((action) => action.type === "composer.submit").map((action) => action.delivery)).toEqual(["steer", "followup"]);
        await expect.poll(() => stage(page).locator("[data-queued]").evaluateAll((elements) => elements.map((element) => element.getAttribute("data-queued")))).toEqual(["steer", "followup"]);
        await page.locator("[data-composer-action='stop']").click();
        await expect.poll(async () => (await lastAction(page))?.type).toBe("composer.stop");
    });

    test("停止的第二个选项（验收 39）：Tab 从停止键到下拉箭头，回车打开、回车选“停止并清空待发消息”，发出 clearQueue、焦点回编辑器；点停止键本身不带", async ({page}) => {
        await openScene(page, "AgentConversationComposer", "stop-menu");
        const more = stage(page).locator("[data-composer-action='stop-more']");
        await stage(page).locator("[data-composer-action='stop']").focus();
        await page.keyboard.press("Tab");
        await expect(more).toBeFocused();
        await page.keyboard.press("Enter");
        await expect(more).toHaveAttribute("aria-expanded", "true");
        await expect(page.getByRole("menuitem", {name: "停止并清空待发消息（2 条）"})).toBeVisible();
        await page.keyboard.press("Enter");
        await expect.poll(() => lastAction(page)).toEqual({type: "composer.stop", clearQueue: true});
        await expect(editor(page)).toBeFocused();
        // 清空时用户自己的话回到输入框（agent/conversation.md 输出 49）：两条依次在里面，列表空了。
        await expect(editor(page)).toContainText("保留雨夜那段对话，别删。");
        await expect(editor(page)).toContainText("第二段有个“的地得”。");
        await expect(stage(page).locator("li[data-queued]")).toHaveCount(0);
        // Lab 的宿主停下就收口运行，停止键随之消失：重开场景。点菜单外面的按钮关上时不抢焦点，焦点在被点的按钮上。
        await openScene(page, "AgentConversationComposer", "stop-menu");
        await stage(page).locator("[data-composer-action='stop-more']").click();
        await expect(page.getByRole("menuitem", {name: "停止并清空待发消息（2 条）"})).toBeVisible();
        // 点的是输入框之外的按钮（夹具的“下次上传失败”）。
        const outside = page.locator("[data-lab-action='fail-upload']");
        await outside.click();
        await expect(page.getByRole("menuitem")).toHaveCount(0);
        // 编辑器的聚焦会晚一帧：等两帧再看焦点仍在被点的按钮上。
        await frames(page);
        await expect(outside).toBeFocused();
        await stage(page).locator("[data-composer-action='stop']").click();
        await expect.poll(() => lastAction(page)).toEqual({type: "composer.stop"});
    });

    test("暂停的待发消息（验收 38）：390 宽英文场景里原因先截断、Continue 完整；点 Continue 发 run.continue", async ({page}) => {
        await openScene(page, "AgentConversationView", "held-english");
        const head = stage(page).locator("[data-queued-head]");
        await expect(head).toContainText("3 pending messages paused");
        const reason = await head.locator(".acv-queued__head-reason").evaluate((element) => ({scroll: element.scrollWidth, client: element.clientWidth}));
        expect(reason.scroll).toBeGreaterThan(reason.client);
        const box = await head.boundingBox();
        const button = await head.locator("[data-queued-continue]").boundingBox();
        expect(button!.x + button!.width).toBeLessThanOrEqual(box!.x + box!.width + TOLERANCE_PX);
        expect(await head.locator("[data-queued-continue]").evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
        await expect(stage(page).locator("li[data-queued][data-held='true']")).toHaveCount(3);
        await head.locator("[data-queued-continue]").click();
        await expect.poll(() => lastAction(page)).toEqual({type: "run.continue"});
    });

    test("附件：模型不支持图片时也能加（发送时换一行字，conversation.md 输出 31）；上传中与失败时不能发送；重试后就绪，发送的文字里有图片标签", async ({page}) => {
        await openScene(page, "AgentConversationComposer", "no-images");
        await attach(page, [{name: "草图.png", mimeType: "image/png"}, {name: "设定.txt", mimeType: "text/plain"}]);
        await expect(stage(page).locator("[role='status']").filter({hasText: "不支持图片"})).toHaveCount(0);
        await expect.poll(async () => (await cardStates(page)).length).toBe(2);

        await openScene(page, "AgentConversationComposer", "idle");
        await labAction(page, "fail-upload");
        await editor(page).click();
        await page.keyboard.type("看图");
        await attach(page, [{name: "草图.png", mimeType: "image/png"}]);
        const send = page.locator("[data-composer-action='send']");
        await expect(send).toBeDisabled();
        await expect(send).toHaveAttribute("title", /上传/u);
        await page.keyboard.press("Enter");
        expect((await actions(page)).some((action) => action.type === "composer.submit")).toBe(false);
        await expect.poll(() => cardStates(page)).toEqual(["failed"]);
        await expect(send).toHaveAttribute("title", /失败/u);
        await stage(page).locator("[data-prompt-card-action='retry']").click();
        await expect.poll(() => cardStates(page)).toEqual(["ready"]);
        await expect(send).toBeEnabled();
        await editor(page).click();
        await page.keyboard.press("End");
        await page.keyboard.press("Enter");
        await expect.poll(async () => String((await lastAction(page))?.text ?? "")).toMatch(/!\[image #1\]\(session:\/\/attachments\/.+\)/u);
    });

    test("展开：输入框长高，回车换行、Ctrl+回车发送；模型下拉发出 model.set", async ({page}) => {
        await openScene(page, "AgentConversationComposer", "idle", "free");
        const composer = page.locator("[data-agent-composer]");
        const before = (await composer.boundingBox())!.height;
        await page.locator("[data-composer-action='expand']").click();
        await expect.poll(async () => (await composer.boundingBox())!.height).toBeGreaterThan(before * 2);
        await page.keyboard.type("第一行");
        await page.keyboard.press("Enter");
        await page.keyboard.type("第二行");
        expect((await actions(page)).some((action) => action.type === "composer.submit")).toBe(false);
        await page.keyboard.press("Control+Enter");
        await expect.poll(() => lastAction(page)).toEqual({type: "composer.submit", text: "第一行\n第二行", delivery: "prompt"});

        await page.locator("[data-model-picker]").click();
        await page.getByRole("menuitemradio", {name: "DeepSeek Chat"}).click();
        await expect.poll(() => lastAction(page)).toEqual({type: "model.set", modelKey: "deepseek-chat"});
    });

    test("角色模型选择器：窄面板与英文下面板与说明没有横向溢出，触发器的长名字被省略、档位留着；选档、回到跟随在 Lab 里来回", async ({page}) => {
        for (const scene of ["narrow", "narrow-long-names", "english-narrow-seven", "wide"]) {
            await openScene(page, "AgentRoleModelPicker", scene);
            await page.locator("[data-model-picker]").click();
            const panel = page.locator("[data-model-picker-panel]");
            await expect(panel).toBeVisible();
            // 面板里的字与按钮都不超出面板：溢出会被面板裁掉，看不见的只有量得出。思考的画布故意比滑杆大一圈，不算。
            const overflow = await panel.evaluate((element) => {
                const box = element.getBoundingClientRect();
                const outside = [...element.querySelectorAll<HTMLElement>("*:not(canvas)")].filter((child) => {
                    const rect = child.getBoundingClientRect();
                    return rect.width > 0 && (rect.right > box.right + 1 || rect.left < box.left - 1);
                });
                return {scroll: element.scrollWidth - element.clientWidth, outside: outside.slice(0, 3).map((child) => child.className || child.tagName)};
            });
            expect(overflow, scene).toEqual({scroll: 0, outside: []});
            await page.keyboard.press("Escape");
        }

        // 长名字：触发器里省略名字与模型，档位留着。
        await openScene(page, "AgentRoleModelPicker", "narrow-long-names");
        const trigger = page.locator("[data-model-picker]");
        const ellipsis = await trigger.locator(".acv-role-picker__name").evaluate((element) => ({clipped: element.scrollWidth > element.clientWidth, overflow: getComputedStyle(element).textOverflow}));
        expect(ellipsis).toEqual({clipped: true, overflow: "ellipsis"});
        await expect(trigger.locator(".acv-role-picker__level")).toBeVisible();

        // 选档：停在选的档上（Lab 里没有服务端，场景自己回写），“还原”回到跟随。
        await openScene(page, "AgentRoleModelPicker", "role");
        await page.locator("[data-model-picker]").click();
        const slider = page.locator("[data-model-picker-thinking]");
        await page.locator("[data-thinking-level='low']").click();
        await expect(slider).toHaveAttribute("aria-valuetext", "低");
        // test-lint-allow fixed-wait: 断言“选了不会自己弹回”：控件的放手计时器是 1.5 秒（THINKING_RELEASE_MS），只有等过它才看得出弹没弹回
        await page.waitForTimeout(1_800);
        await expect(slider).toHaveAttribute("aria-valuetext", "低");
        await page.locator("[data-model-picker-reset]").click();
        await expect(page.locator("[data-model-picker-effort-note]")).toContainText("跟随");
    });

    test("选模型的浮层：切页、搜索、换档、换到不思考的角色，外框都不动；三套思考动画都只在 Max 发一次光波；“低”与减弱动效时不跑，关掉浮层没有报错", async ({page}) => {
        // 三个场景各自整页加载一次开发服务的 Lab，慢机器上缺省的一分钟不够。
        test.setTimeout(180_000);
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(error.message));
        const canvas = page.locator("[data-model-picker-panel] canvas[data-sky-style]");
        const level = (name: string) => page.locator(`[data-thinking-level='${name}']`);
        for (const [scene, style] of [["theme-f1", "star-river"], ["theme-f3", "eclipse"], ["roles-f2", "armillary"]] as const) {
            await page.emulateMedia({reducedMotion: "no-preference"});
            await openScene(page, "AgentRoleModelPicker", scene);
            await expect(canvas).toHaveAttribute("data-sky-style", style);
            await level("high").click();
            await expect(canvas).toHaveAttribute("data-sky-running", "true");
            await level("low").click();
            // 停稳之后循环才关：到这里“高”“低”两次落位都已经发生，光波仍是 0。
            await expect(canvas).toHaveAttribute("data-sky-running", "false");
            await expect(canvas).toHaveAttribute("data-sky-waves", "0");
            await level("max").click();
            await expect(canvas).toHaveAttribute("data-sky-waves", "1");
            await page.emulateMedia({reducedMotion: "reduce"});
            await expect(canvas).toHaveAttribute("data-sky-running", "false");
        }

        const panel = page.locator("[data-model-picker-panel]");
        const box = await panel.boundingBox();
        await panel.locator("[data-model-picker-pages] button").last().click();
        await expect(panel.locator("[data-model-picker-handy] [data-model-row]")).toHaveCount(4);
        expect(await panel.boundingBox()).toEqual(box);
        await page.keyboard.type("gemini");
        await expect(panel.locator("[data-model-picker-model]")).toHaveCount(2);
        expect(await panel.boundingBox()).toEqual(box);
        await panel.locator("[data-model-picker-search-close]").click();
        await panel.locator("[data-model-picker-pages] button").first().click();
        await panel.locator("[data-model-picker-role='role:fast']").click();
        await expect(canvas).toHaveCount(0);
        expect(await panel.boundingBox()).toEqual(box);
        await panel.locator("[data-model-picker-default]").click();
        await expect(canvas).toHaveCount(1);
        expect(await panel.boundingBox()).toEqual(box);

        await page.emulateMedia({reducedMotion: "no-preference"});
        await level("max").click();
        await expect(canvas).toHaveAttribute("data-sky-running", "true");
        // 点过之后接着按方向键就能调；焦点框只在按键之后出现。
        const slider = page.locator("[data-model-picker-thinking]");
        await expect(slider).toBeFocused();
        await expect(slider).toHaveCSS("outline-style", "none");
        await page.keyboard.press("ArrowLeft");
        await expect(slider).toHaveAttribute("aria-valuetext", "极高");
        await expect(slider).toHaveCSS("outline-style", "solid");
        await page.keyboard.press("Escape");
        await expect(panel).toHaveCount(0);
        expect(errors).toEqual([]);
    });

    test("模型浮层：“管理”的小菜单是实底，盖得住下面的列表；大段收起时外框不动", async ({page}) => {
        await openScene(page, "AgentRoleModelPicker", "external-ready");
        const panel = page.locator("[data-model-picker-panel]");
        await expect(panel.locator("[data-model-picker-realm='external']")).toBeAttached();
        const manage = panel.locator("[data-model-picker-manage]");
        await manage.click();
        const menu = panel.locator("[data-model-picker-manage-menu]");
        await expect(menu).toHaveCSS("opacity", "1");
        // 底色没有透明度，也没有列表的行画在它上面。
        await expect(menu).toHaveCSS("background-color", /^rgb\(/u);
        expect(await menu.evaluate((element) => {
            const {left, right, top, bottom} = element.getBoundingClientRect();
            const covered: string[] = [];
            for (let x = left + 8; x < right - 8; x += 12) {
                for (let y = top + 6; y < bottom - 6; y += 6) if (!element.contains(document.elementFromPoint(x, y))) covered.push(`${String(x)},${String(y)}`);
            }
            return covered;
        })).toEqual([]);
        await page.keyboard.press("Escape");
        await expect(menu).toHaveCount(0);

        const box = await panel.boundingBox();
        const head = panel.locator("[data-model-picker-realm-head='provider']");
        await head.press("Enter");
        await expect(head).toHaveAttribute("aria-expanded", "false");
        await expect(panel.locator("[data-model-picker-realm='provider'] [data-group]")).toHaveCount(0);
        expect(await panel.boundingBox()).toEqual(box);
        await head.press("Space");
        await expect(head).toHaveAttribute("aria-expanded", "true");
    });

    test("只读：编辑器只读，添加附件、发送、模式与模型都不可用", async ({page}) => {
        await openScene(page, "AgentConversationComposer", "readonly");
        await expect(editor(page)).toHaveAttribute("aria-readonly", "true");
        for (const action of ["plus", "send", "mode"]) await expect(page.locator(`[data-composer-action='${action}']`)).toBeDisabled();
        await expect(page.locator("[data-model-picker]")).toBeDisabled();
    });

    test("没有注入编辑器：普通文本框，没有添加附件；登记的 /命令 照常执行", async ({page}) => {
        await openScene(page, "AgentConversationComposer", "plain");
        await expect(editor(page)).toHaveCount(0);
        await page.locator("[data-composer-action='plus']").click();
        await expect(page.getByRole("menuitem", {name: "添加附件"})).toHaveCount(0);
        await page.keyboard.press("Escape");
        const textarea = stage(page).locator("textarea");
        await expect(textarea).toHaveValue("/rename 雨夜");
        await textarea.focus();
        await page.keyboard.press("Enter");
        await expect.poll(() => lastAction(page)).toEqual({type: "command.run", name: "rename", argsText: "雨夜"});
    });
});

test.describe("向导与状态栏（docs/specs/agent/conversation.md 输出 10–15）", () => {
    const box = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!;

    test("向导贴在消息流底部，不盖最后一条；往上滚时浮在内容上；最高占视图的 60%", async ({page}) => {
        await openScene(page, "AgentConversationView", "approval-long", "tablet");
        const wizard = page.locator("[data-agent-wizard]");
        await expect(wizard).toBeVisible();
        const stream = await box(page, "[data-agent-stream]");
        expect(await wizard.locator(".acv-wizard-frame").evaluate((element) => element.getBoundingClientRect().height)).toBeLessThanOrEqual(stream.height * 0.6 + TOLERANCE_PX);
        // 贴底：最后一条在向导上方。
        await scrollStreamTo(page, 1_000_000);
        const covered = await page.evaluate(() => {
            const content = document.querySelector(".acv-stream__content")!;
            const wizardTop = document.querySelector("[data-agent-wizard]")!.getBoundingClientRect().top;
            const siblings = [...content.children].filter((element) => !element.hasAttribute("data-agent-wizard"));
            return siblings.at(-1)!.getBoundingClientRect().bottom - wizardTop;
        });
        expect(covered).toBeLessThanOrEqual(TOLERANCE_PX);
        // 往上滚：还在视图底部，内容从它后面过去。
        const bottom = (await wizard.boundingBox())!;
        await scrollStreamTo(page, 0);
        const scrolled = (await wizard.boundingBox())!;
        expect(Math.abs(scrolled.y + scrolled.height - (bottom.y + bottom.height))).toBeLessThanOrEqual(TOLERANCE_PX);
    });

    test("等用户时输入框隐藏、不能操作，但草稿还在；焦点在向导容器，不在批准按钮", async ({page}) => {
        await openScene(page, "AgentConversationView", "approval-edit");
        await expect(page.locator("[data-agent-composer]")).toBeHidden();
        await expect(page.locator("[data-agent-composer]")).toHaveAttribute("inert", "");
        const focused = await page.evaluate(() => document.activeElement?.hasAttribute("data-agent-wizard") ?? false);
        expect(focused).toBe(true);
    });

    test("收起成小条，没有批准按钮；Esc 不提交；用 action 提交一个事项一条", async ({page}) => {
        await openScene(page, "AgentConversationView", "approval-batch");
        await page.locator("[data-approval-decision='allow']").click();
        await expect(page.locator("[data-wizard-count]")).toHaveText("第 2 / 3 个");
        await page.keyboard.press("Escape");
        await expect(page.locator("[data-wizard-collapsed]")).toBeVisible();
        await expect(page.locator("[data-approval-decision='allow']")).toHaveCount(0);
        await expect(page.locator("[data-wizard-expand]")).toBeFocused();
        expect((await actions(page)).filter((action) => action.type === "input.submit")).toEqual([]);
        await page.locator("[data-wizard-expand]").click();
        await expect(page.locator("[data-wizard-count]")).toHaveText("第 2 / 3 个");
    });

    test("提问：选项、其它、表单都能填；表单不对不能提交", async ({page}) => {
        await openScene(page, "AgentConversationView", "ask-form");
        const submit = page.locator("[data-question-submit]");
        await expect(submit).toBeDisabled();
        await page.getByRole("textbox", {name: "名字"}).fill("苏晴");
        await page.getByRole("textbox", {name: "名字"}).blur();
        // 必填的年龄还没填：表单不对。
        await expect(submit).toBeDisabled();
        await page.getByRole("textbox", {name: "年龄"}).fill("27");
        await page.getByRole("textbox", {name: "年龄"}).blur();
        await expect(submit).toBeEnabled();
        await submit.click();
        const sent = (await actions(page)).find((action) => action.type === "input.submit") as {resolutions: {answer: {data: {answers: {form: unknown}[]}}}};
        expect(sent.resolutions.answer.data.answers[0]!.form).toMatchObject({name: "苏晴", age: 27});
    });

    test("继续按钮和发送按钮一样大，图标在按钮正中；写了字变回发送", async ({page}) => {
        await openScene(page, "AgentConversationView", "host-resume");
        const button = page.locator("[data-composer-action='resume']");
        await expect(button).toBeVisible();
        const geometry = await button.evaluate((element) => {
            const outer = element.getBoundingClientRect();
            const icon = element.querySelector("span, svg")!.getBoundingClientRect();
            return {width: outer.width, height: outer.height, dx: Math.abs(outer.left + outer.width / 2 - (icon.left + icon.width / 2)), dy: Math.abs(outer.top + outer.height / 2 - (icon.top + icon.height / 2)), iconWidth: icon.width};
        });
        expect(geometry.iconWidth).toBeGreaterThan(8);
        expect(geometry.dx).toBeLessThanOrEqual(0.5);
        expect(geometry.dy).toBeLessThanOrEqual(0.5);
        await button.click();
        expect(await lastAction(page)).toEqual({type: "run.continue"});
        await page.getByRole("textbox", {name: "消息输入框"}).click();
        await page.keyboard.type("再写点");
        await expect(page.locator("[data-composer-action='send']")).toBeVisible();
    });

    for (const [viewport, name] of [["phone", "窄屏"], ["desktop", "宽屏"]] as const) {
        test(`${name}：气泡、输入框、向导的左右边界对齐，滚动条不占宽度`, async ({page}) => {
            await openScene(page, "AgentConversationView", "idle-host", viewport);
            const stream = await box(page, "[data-agent-stream]");
            const composer = await box(page, ".acv-composer__frame");
            const width = await page.locator(".acv-stream__content").evaluate((element) => element.getBoundingClientRect().width);
            // 滚动条是叠加的，不占宽度：内容只比消息流少左右各 12 的边距。
            expect(Math.abs(width - (stream.width - 24))).toBeLessThanOrEqual(TOLERANCE_PX);
            const left = stream.x + 12;
            const right = stream.x + stream.width - 12;
            if (stream.width <= 824) {
                expect(Math.abs(composer.x - left)).toBeLessThanOrEqual(TOLERANCE_PX);
                expect(Math.abs(composer.x + composer.width - right)).toBeLessThanOrEqual(TOLERANCE_PX);
            }
        });
    }
});

// 覆盖 conversation.md 输出 63、64 与 ui.agent-conversation-view 验收 45、46 的新 Lab 场景：宿主写好的第一行与放行来源按场景的文字显示，
// 记住类按钮的有无随 `remember`、`always`，长句折行不横向溢出；每个场景留一张截图在用例输出里，改外观时对着看。
test.describe("审批的第一行与放行来源（docs/specs/agent/conversation.md 输出 63、64）", () => {
    /** 没有横向溢出：元素自己与它的向导、详情容器都装得下。 */
    const noHorizontalOverflow = (page: Page, selector: string) => page.locator(selector).first().evaluate((element) => {
        const container = element.closest("[data-agent-wizard], .agent-tool-detail") ?? element;
        return element.scrollWidth <= element.clientWidth + 1 && container.scrollWidth <= container.clientWidth + 1;
    });
    const decisions = (page: Page, decision: string) => page.locator(`[data-approval-decision='${decision}']`);

    for (const [scene, reason, session, always] of [
        ["reason-mode", "审批模式是“执行前先问”", 1, 1],
        ["reason-rule", "这本书的规则要求询问：定稿的章节改动前先确认", 1, 0],
        ["reason-gate", "计划模式下只改会话自己的目录，这次调用要你批准", 0, 0],
    ] as const) {
        test(`向导 ${scene}：第一行写 ${reason}，“本会话都批准”${session === 1 ? "在" : "不在"}、“以后都允许”${always === 1 ? "在" : "不在"}`, async ({page}, testInfo) => {
            await openScene(page, "AgentApprovalWizard", scene);
            await expect(page.locator("[data-approval-reason]")).toHaveText(reason);
            await expect(decisions(page, "allow-session")).toHaveCount(session);
            await expect(decisions(page, "allow-always")).toHaveCount(always);
            expect(await noHorizontalOverflow(page, "[data-approval-reason]")).toBe(true);
            await page.screenshot({path: testInfo.outputPath(`${scene}.png`)});
        });
    }

    test("向导 reason-long-en：英文长理由换行、不截断，390 宽也不横向溢出", async ({page}, testInfo) => {
        await openScene(page, "AgentApprovalWizard", "reason-long-en", "390x700");
        const reason = page.locator("[data-approval-reason]");
        await expect(reason).toContainText("cannot be undone from the session");
        // 换行而不是截断：高度不止一行，且没有省略号样式。
        const metrics = await reason.evaluate((element) => ({height: element.getBoundingClientRect().height, line: parseFloat(getComputedStyle(element).lineHeight), overflow: getComputedStyle(element).textOverflow}));
        expect(metrics.height).toBeGreaterThan(metrics.line * 1.5);
        expect(metrics.overflow).not.toBe("ellipsis");
        expect(await noHorizontalOverflow(page, "[data-approval-reason]")).toBe(true);
        await page.screenshot({path: testInfo.outputPath("reason-long-en.png")});
    });

    for (const [scene, text] of [
        ["approved-by", "放行：会话自己的目录"],
        ["approved-by-overrode", "放行：审批模式“都放手”，略过了一次询问（这本书的规则要求询问：定稿的章节改动前先确认）"],
        ["approved-by-en", "Allowed: approval mode “Never ask”; skipped an approval prompt: This book's rules require approval"],
    ] as const) {
        test(`工具详情 ${scene}：最后一行写放行来源，长句折行不溢出`, async ({page}, testInfo) => {
            await openScene(page, "AgentToolDetail", scene, "390x700");
            const line = page.locator("[data-tool-approved-by]");
            await expect(line).toHaveText(text);
            await expect(page.locator("[data-tool-call-id]")).toHaveCount(1);
            // 是详情的最后一块：它后面没有别的兄弟。
            expect(await line.evaluate((element) => element.nextElementSibling === null)).toBe(true);
            expect(await noHorizontalOverflow(page, "[data-tool-approved-by]")).toBe(true);
            await page.screenshot({path: testInfo.outputPath(`${scene}.png`)});
        });
    }
});

test.describe("状态栏的可选项（docs/specs/agent/conversation.md 输出 45）", () => {
    const item = (page: Page, id: string) => page.locator(`[data-agent-status] [data-status-item="${id}"]`);
    const box = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!;

    test("缺省：右边用量与费用；设置打开模型与插件的项、改了次序后按设置排", async ({page}) => {
        await openScene(page, "AgentStatusBar", "idle");
        await expect(item(page, "usage")).toBeVisible();
        await expect(item(page, "cost")).toBeVisible();
        await expect(item(page, "model")).toHaveCount(0);

        await openScene(page, "AgentStatusBar", "model-and-plugin");
        const order = await page.locator("[data-status-right] [data-status-item]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-status-item")));
        expect(order).toEqual(["model", "cost", "usage"]);
        await expect(item(page, "lab.words")).toBeVisible();
    });

    test("窄（280px）：右边从前往后收进“…”，费用最后收；收起的不占位也看不见；悬停写收起的项", async ({page}) => {
        await openScene(page, "AgentStatusBar", "narrow", "desktop");
        await expect(page.locator("[data-status-more]")).toBeVisible();
        await expect(item(page, "cost")).toBeVisible();
        await expect(item(page, "model")).toBeHidden();
        await expect(item(page, "usage")).toBeHidden();
        const bar = await box(page, "[data-agent-status]");
        const cost = await box(page, "[data-status-item='cost']");
        expect(cost.x + cost.width).toBeLessThanOrEqual(bar.x + bar.width + TOLERANCE_PX);
        await page.locator("[data-status-more]").hover();
        await expect(page.locator(".nb-ui-tooltip-surface")).toContainText("Claude Sonnet");
    });

    test("用量换到左边：画在上下文后面、提醒前面", async ({page}) => {
        await openScene(page, "AgentStatusBar", "left-usage", "desktop");
        const left = await page.locator("[data-agent-status] .acv-status__left [data-status-item]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-status-item")));
        expect(left).toEqual(["context", "usage"]);
        const usage = await box(page, "[data-status-item='usage']");
        const reminder = await box(page, "[data-status-phase]");
        expect(usage.x + usage.width).toBeLessThanOrEqual(reminder.x);
    });

    test("窄（280px）且用量在左边：右边收完再收左边的用量；提醒完整，上下文留着；悬停按呈现顺序写收起的项", async ({page}) => {
        await openScene(page, "AgentStatusBar", "narrow-left-usage", "desktop");
        await expect(page.locator("[data-status-more]")).toBeVisible();
        await expect(item(page, "context")).toBeVisible();
        await expect(item(page, "usage")).toBeHidden();
        await expect(item(page, "cost")).toBeHidden();
        await expect(item(page, "model")).toBeHidden();
        const bar = await box(page, "[data-agent-status]");
        const reminder = await box(page, "[data-status-phase]");
        expect(reminder.x + reminder.width).toBeLessThanOrEqual(bar.x + bar.width + TOLERANCE_PX);
        await expect(page.locator("[data-status-phase]")).toHaveText("等你回答");
        await page.locator("[data-status-more]").hover();
        await expect(page.locator(".nb-ui-tooltip-surface")).toContainText(/^162\.4k · .*\$0\.07 · Claude Sonnet/u);
    });

    test("宿主提醒（agent-conversation-view.md 验收 51）：并排显示、动作可点；运行中动作禁用、忙碌时标忙碌", async ({page}) => {
        const reminder = (id: string) => page.locator(`[data-agent-status] [data-status-reminder="${id}"]`);
        const action = (id: string) => reminder(id).locator("[data-status-reminder-action]");

        await openScene(page, "AgentStatusBar", "reminder-both", "desktop");
        await expect(reminder("persona")).toContainText("星璃的人设改过了");
        await expect(reminder("memory")).toContainText("记忆有 2 处待整理");
        await expect(action("persona")).toContainText("应用");
        await expect(action("persona")).not.toHaveAttribute("aria-disabled", "true");
        await expect(reminder("memory").locator("[data-status-reminder-action]")).toHaveCount(0);
        const first = await box(page, "[data-status-reminder='persona']");
        const second = await box(page, "[data-status-reminder='memory']");
        expect(first.x + first.width).toBeLessThanOrEqual(second.x + TOLERANCE_PX);

        await openScene(page, "AgentStatusBar", "reminder-running", "desktop");
        await expect(action("persona")).toHaveAttribute("aria-disabled", "true");
        await openScene(page, "AgentStatusBar", "reminder-busy", "desktop");
        await expect(action("persona")).toHaveAttribute("aria-busy", "true");
    });

    /**
     * 状态栏里提醒的几何（真实布局）：被左边那一块裁掉的东西既不在命中测试里，也不在可见右缘内，所以量“右缘不超出左块”与
     * “元素中心、右端点打得到它自己”，不用 `toBeVisible`（只看盒子非空，裁掉的也算可见）。
     */
    const reminderGeometry = (page: Page, selector: string) => page.evaluate((target) => {
        const element = document.querySelector<HTMLElement>(target);
        if (element === null) return null;
        const bounds = element.getBoundingClientRect();
        const leftBox = document.querySelector(".acv-status__left")!.getBoundingClientRect();
        const hits = (x: number, y: number): boolean => element.contains(document.elementFromPoint(x, y));
        const y = bounds.y + bounds.height / 2;
        return {
            width: bounds.width,
            inside: bounds.right <= leftBox.right + 1.5,
            // 中心与右端（往里 2px）都打得到它：右半截被裁掉时右端点打到的是别的东西。
            visible: hits(bounds.x + bounds.width / 2, y) && hits(bounds.right - 2, y),
        };
    }, selector);
    const expectWhole = async (page: Page, selector: string): Promise<void> => {
        const geometry = await reminderGeometry(page, selector);
        expect(geometry, selector).not.toBeNull();
        expect(geometry!.width, selector).toBeGreaterThan(0);
        expect(geometry!.inside, `${selector} 右缘在左块之内`).toBe(true);
        expect(geometry!.visible, `${selector} 没被裁掉`).toBe(true);
    };

    for (const [scene, flags] of [
        ["phone-reminder-both-en", []],
        ["phone-reminder-warned-en", ["[data-status-cost-warned]", "[data-status-connection]"]],
        ["narrow-reminder-both-en", []],
        ["narrow-reminder-connection-en", ["[data-status-cost-warned]", "[data-status-connection]"]],
        ["narrow-reminder-wide-first-en", []],
    ] as const) {
        test(`宿主提醒放不下（${scene}）：断线、告警按自然宽度完整保留，动作词总看得见，被截的文字画省略号`, async ({page}) => {
            await openScene(page, "AgentStatusBar", scene, "desktop");
            for (const flag of flags) await expectWhole(page, flag);
            await expectWhole(page, "[data-status-reminder='persona'] [data-status-reminder-label]");

            // 文字被截的地方要有省略号（computed 的 text-overflow），且场景里确实有被截的文字：否则上面的断言没有遇到“放不下”。
            const texts = await page.locator("[data-status-reminder-text]").evaluateAll((nodes) => nodes.map((node) => ({
                truncated: node.scrollWidth > node.clientWidth,
                ellipsis: getComputedStyle(node).textOverflow === "ellipsis",
            })));
            expect(texts.some((entry) => entry.truncated)).toBe(true);
            expect(texts.every((entry) => entry.ellipsis)).toBe(true);
            // 没有断线、告警占位时，第一块（带动作）比后面的块后收：它的文字至少还能看见一部分（有它们占位时只剩动作词与省略号也算）。
            if (flags.length === 0) expect((await page.locator("[data-status-reminder='persona'] [data-status-reminder-text]").boundingBox())!.width).toBeGreaterThan(16);
            // 后面的块先收（验收 51）：放不下时第二块（记忆）被截掉的比第一块多出一截；按比例各截一点会让两块差不多。
            if (flags.length === 0) {
                const [first, second] = await page.locator("[data-status-reminder-text]").evaluateAll((nodes) => nodes.map((node) => ({cut: node.scrollWidth - node.clientWidth})));
                expect(second!.cut).toBeGreaterThan(first!.cut + 8);
            }
        });
    }

    test("宿主提醒放不下：数据项先收，上下文留着；左边第一项（模型）很宽时它先收起，宿主提醒不被挤成 0 宽", async ({page}) => {
        await openScene(page, "AgentStatusBar", "narrow-reminder-both-en", "desktop");
        await expect(page.locator("[data-status-more]")).toBeVisible();
        await expect(item(page, "context")).toBeVisible();
        const bar = await box(page, "[data-agent-status]");
        const group = await box(page, "[data-status-host-reminders]");
        expect(group.x + group.width).toBeLessThanOrEqual(bar.x + bar.width + TOLERANCE_PX);

        await openScene(page, "AgentStatusBar", "narrow-reminder-wide-first-en", "desktop");
        await expect(item(page, "model")).toBeHidden();
        await expect(item(page, "context")).toBeHidden();
        expect((await box(page, "[data-status-host-reminders]")).width).toBeGreaterThanOrEqual(120);
    });

    test("右键弹勾选菜单，勾一项发 statusLine.toggle，最后一项发 statusLine.openSettings", async ({page}) => {
        await openScene(page, "AgentConversationView", "status-line");
        await page.locator("[data-agent-status]").click({button: "right", position: {x: 20, y: 10}});
        await expect(page.getByRole("menuitemcheckbox", {name: "用量与缓存命中"})).toBeVisible();
        await page.getByRole("menuitemcheckbox", {name: "用量与缓存命中"}).click();
        expect(await lastAction(page)).toEqual({type: "statusLine.toggle", id: "usage"});
        await page.locator("[data-agent-status]").click({button: "right", position: {x: 20, y: 10}});
        await page.getByRole("menuitem", {name: "状态栏设置…"}).click();
        expect(await lastAction(page)).toEqual({type: "statusLine.openSettings"});
    });
});

test.describe("状态栏设置页（docs/specs/agent/conversation.md 输出 46）", () => {
    const rows = (page: Page, side: "left" | "right") => page.locator(`[data-sortable-section='${side}'] [data-status-row]`).evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-status-row")));
    const previewIn = (page: Page, side: "left" | "right") => page.locator(`[data-status-line-preview] .acv-status__${side} [data-status-item]`).evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-status-item")));
    /** 在一行的标题上按下，竖直挪 `dy`（分多步，每步都过会话的帧合并），松手。 */
    async function dragRow(page: Page, id: string, dy: number): Promise<void> {
        const box = (await page.locator(`[data-status-row='${id}']`).boundingBox())!;
        const x = box.x + 60;
        const y = box.y + 10;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x, y + Math.sign(dy) * 8, {steps: 2});
        await page.mouse.move(x, y + dy, {steps: 12});
        await page.mouse.up();
    }

    test("缺省：左右两组按目录次序；预览与列表一致；左边第一项不能上移、右边最后一项不能下移", async ({page}) => {
        await openScene(page, "StatusLinePage", "default");
        expect(await rows(page, "left")).toEqual(["context"]);
        expect(await rows(page, "right")).toEqual(["usage", "cost", "model"]);
        await expect(page.locator("[data-status-row='context'] [data-status-move-up]")).toBeDisabled();
        await expect(page.locator("[data-status-row='usage'] [data-status-move-up]")).toBeEnabled();
        await expect(page.locator("[data-status-row='model'] [data-status-move-down]")).toBeDisabled();
        await expect(page.locator("[data-status-line-preview] [data-status-item='usage']")).toBeVisible();
        await expect(page.locator("[data-status-line-preview] [data-status-item='model']")).toHaveCount(0);
    });

    test("改过的设置：次序按设置排，插件的项带“插件”标记、预览里画着", async ({page}) => {
        await openScene(page, "StatusLinePage", "customized");
        expect(await rows(page, "right")).toEqual(["cost", "usage", "model"]);
        expect(await rows(page, "left")).toEqual(["context", "x.words"]);
        await expect(page.locator("[data-status-row='x.words']")).toContainText("插件");
        await expect(page.locator("[data-status-line-preview] [data-status-item='x.words']")).toBeVisible();
    });

    test("配置写不了：勾选、上移下移与拖动把手都停用", async ({page}) => {
        await openScene(page, "StatusLinePage", "readonly");
        await expect(page.locator("[data-status-row='cost'] [data-status-move-down]")).toBeDisabled();
        await expect(page.locator("[data-status-row='cost'] input[type='checkbox'], [data-status-row='cost'] [role='checkbox']").first()).toBeDisabled();
        await expect(page.locator("[data-sortable-key='cost'] [data-sortable-handle]")).toBeDisabled();
    });

    test("拖到另一组：用量拖到左边第一位，写完后两组与预览都跟着变；没有落点线", async ({page}) => {
        await openScene(page, "StatusLinePage", "default", "desktop");
        const from = (await page.locator("[data-status-row='usage']").boundingBox())!;
        const to = (await page.locator("[data-status-row='context']").boundingBox())!;
        await dragRow(page, "usage", to.y - from.y - 8);
        await expect.poll(() => rows(page, "left")).toEqual(["usage", "context"]);
        expect(await rows(page, "right")).toEqual(["cost", "model"]);
        await expect.poll(() => previewIn(page, "left")).toEqual(["usage", "context"]);
        await expect(page.locator(".is-over, .is-over-after")).toHaveCount(0);
    });

    test("左边唯一的一项慢慢拖过右边的分区头：左边只换一次，不来回跳", async ({page}) => {
        await openScene(page, "StatusLinePage", "default", "desktop");
        // 记下拖动中左边出现过的每一种样子（MutationObserver 每次改动都记），之后去掉连续重复的。
        await page.evaluate(() => {
            const list = document.querySelector("[data-sortable-list]")!;
            const seen: string[] = [];
            (window as unknown as {__left: string[]}).__left = seen;
            new MutationObserver(() => {
                seen.push([...list.querySelectorAll("[data-sortable-section='left'][data-sortable-key]")].map((element) => element.getAttribute("data-sortable-key")).join(","));
            }).observe(list, {childList: true, subtree: true});
        });
        const from = (await page.locator("[data-status-row='context']").boundingBox())!;
        const head = (await page.locator("[data-sortable-head][data-sortable-section='right']").boundingBox())!;
        const x = from.x + 60;
        const y = from.y + 10;
        await page.mouse.move(x, y);
        await page.mouse.down();
        // 一像素一步，从行上到分区头下面 30px：途中正好扫过换边的那一带。
        const distance = Math.round(head.y + head.height + 30 - y);
        for (let step = 1; step <= distance; step += 1) await page.mouse.move(x, y + step);
        await expect.poll(() => rows(page, "left")).toEqual([]);
        expect(await rows(page, "right")).toContain("context");
        const left = await page.evaluate(() => (window as unknown as {__left: string[]}).__left.filter((entry, index, all) => index === 0 || entry !== all[index - 1]));
        // 换到右边以后（左边空了），左边再没出现过“上下文”：没有来回跳。
        expect(left).toContain("");
        expect(left.slice(left.indexOf(""))).toEqual([""]);
        await page.keyboard.press("Escape");
        await page.mouse.up();
        await expect.poll(() => rows(page, "left")).toEqual(["context"]);
    });

    test("上移跨组：右边第一项上移到左边最后；左边第一项不能上移", async ({page}) => {
        await openScene(page, "StatusLinePage", "default", "desktop");
        await expect(page.locator("[data-status-row='context'] [data-status-move-up]")).toBeDisabled();
        await page.locator("[data-status-row='usage'] [data-status-move-up]").click();
        await expect.poll(() => rows(page, "left")).toEqual(["context", "usage"]);
        expect(await rows(page, "right")).toEqual(["cost", "model"]);
    });

    test("换过边的设置：两组与预览按设置画", async ({page}) => {
        await openScene(page, "StatusLinePage", "crossed", "desktop");
        expect(await rows(page, "left")).toEqual(["usage"]);
        expect(await rows(page, "right")).toEqual(["cost", "model", "context"]);
        await expect.poll(() => previewIn(page, "left")).toEqual(["usage"]);
    });

    test("写入失败：拖动中两组跟着变，放下后回到原样", async ({page}) => {
        await openScene(page, "StatusLinePage", "write-fails", "desktop");
        const from = (await page.locator("[data-status-row='usage']").boundingBox())!;
        const to = (await page.locator("[data-status-row='context']").boundingBox())!;
        const x = from.x + 60;
        const y = from.y + 10;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x, y - 8, {steps: 2});
        await page.mouse.move(x, y + to.y - from.y - 8, {steps: 12});
        // 先确认真的拖起来了，再看放下后回原样：没拿起时“回到原样”也成立，证明不了什么。
        await expect.poll(() => rows(page, "left")).toEqual(["usage", "context"]);
        await page.mouse.up();
        await expect.poll(() => rows(page, "left")).toEqual(["context"]);
        expect(await rows(page, "right")).toEqual(["usage", "cost", "model"]);
    });
});

/*
 * 文字选择（docs/specs/runtime/browser-host.md 输出 12 的“文字选择”）：桌面壳在 `<html>` 上设 `data-desktop-frame`，根上默认不可选；
 * 对话里的内容由组件自己声明可选。判法同 text-selection.e2e.ts：把含某段文案的文本节点整个选中，读 `Selection.toString()`（不可选的读出空串）。
 */
test.describe("桌面壳里的文字选择", () => {
    test.beforeEach(async ({page}) => {
        await page.addInitScript(() => {
            const mark = (): boolean => document.documentElement !== null && (document.documentElement.setAttribute("data-desktop-frame", ""), true);
            if (!mark()) {
                const observer = new MutationObserver(() => void (mark() && observer.disconnect()));
                observer.observe(document, {childList: true});
            }
        });
    });

    /** 区域里第一个含 `needle` 的文本节点整个选中后能复制走的文字；没有这样的节点时是 `null`。 */
    const copyable = (page: Page, selector: string, needle: string): Promise<string | null> => page.locator(selector).first().evaluate((root, wanted) => {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
            if (!(node.textContent ?? "").includes(wanted)) continue;
            const selection = getSelection()!;
            selection.setBaseAndExtent(node, 0, node, node.textContent!.length);
            const text = selection.toString();
            selection.removeAllRanges();
            return text;
        }
        return null;
    }, needle);

    test("消息流里的回复可选", async ({page}) => {
        await openScene(page, "AgentConversationView", "answer");
        await expect(page.locator("html")).toHaveAttribute("data-desktop-frame", "");
        await expect(stage(page).locator("[data-lab-answer]")).toContainText("第十二下钟声");
        expect(await copyable(page, ".lab-main [data-agent-stream]", "第十二下钟声")).toContain("第十二下钟声");
        // 消息流里的折叠标题是按钮：继承不到消息流的可选。
        const summary = stage(page).locator("[data-turn-summary]").first();
        const label = await summary.evaluate((element) => {
            const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
            for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) if ((node.textContent ?? "").trim() !== "") return node.textContent!.trim();
            return "";
        });
        expect(label).not.toBe("");
        expect(await copyable(page, ".lab-main [data-turn-summary]", label)).toBe("");
    });

    test("停靠区里的审批向导（在消息流之外）：要改的路径与正文里的改动可选，标题不可选", async ({page}) => {
        await openScene(page, "AgentDock", "approval");
        const frame = stage(page).locator(".acv-wizard-frame").first();
        await expect(frame.locator(".acv-wizard-frame__body")).toContainText("他回头看了一眼");
        // diff 按词拆成几个文本节点，判新增的那一段。
        expect(await copyable(page, ".lab-main .acv-wizard-frame__body", "看了一眼")).toBe("看了一眼");
        expect(await copyable(page, ".lab-main .acv-wizard-frame__detail", "第三章")).toContain("第三章");
        const title = (await frame.locator(".acv-wizard-frame__title").innerText()).trim();
        expect(title).not.toBe("");
        expect(await copyable(page, ".lab-main .acv-wizard-frame__title", title)).toBe("");
    });
});

/**
 * “消息”视图的侧轨版式（AgentMessages.md、AgentMessagesSegment.md；docs/specs/agent/conversation.md 输出 57）：Lab 里 `docked*` 场景挂一条替身侧轨
 * （入口一列、`main`、`foot`），视图段送进它的两个位置，展开收起按钮是视图段自己画的；宿主那一半照真实宿主做（`show-list` 时展开并切页，展开好了聚焦搜索）。
 * 收着与展开的画法、焦点、按钮按下与 Esc 都要真实的布局与焦点，happy-dom 给不出。真实工作台里的预算、揭示与最近会话在 `agent-messages-rail.e2e.ts`。
 */
test.describe("消息视图的侧轨版式", () => {
    const rail = (page: Page) => stage(page).locator("[data-lab-rail]");
    const segment = (page: Page) => stage(page).locator("[data-messages-segment]");
    const listPanel = (page: Page) => stage(page).locator("[data-messages-list-panel]");
    const toggle = (page: Page) => stage(page).locator("[data-rail-toggle]");
    /** 名单顶行（输出 57“展开，一个 bot 一行”）：搜索按钮多于 8 个才有，点了整行换成搜索框。 */
    const head = (page: Page) => stage(page).locator("[data-messages-head]");
    const search = (page: Page) => stage(page).locator("[data-messages-search] input");
    const widthOf = async (page: Page, locator: ReturnType<typeof stage>) => Math.round((await locator.boundingBox())!.width);
    /** 展开时没有 48 的入口列：列表占满替身侧轨（AgentMessagesFixture.vue），差只有侧轨自己的 1 像素边线。 */
    const RAIL_BORDER = 2;
    const eventNames = async (page: Page) => page.locator('[data-lab-panel="events"] .nb-lab-event-chip').evaluateAll((chips) => chips.map((chip) => chip.textContent?.trim() ?? ""));

    // 覆盖 conversation.md 输出 57“收着，一组头像”、views.md 输出 21：收着时只有 bot 一组与底段的展开按钮，每一项带 data-rail-item；当前 bot 带 aria-current，
    // 等你处理的 bot 带 data-strip-waiting；没有新对话、最近会话与“全部 bot”“会话历史”。
    test("收着：bot 一组与底段的展开按钮，各项都带 data-rail-item；当前 bot 与等你处理的标出来，没有新对话与最近会话", async ({page}) => {
        await openScene(page, "AgentMessages", "docked", "900x560");
        await expect(segment(page)).toHaveAttribute("data-messages-segment-state", "collapsed");
        await expect(listPanel(page)).toHaveCount(0);
        await expect.poll(() => widthOf(page, rail(page))).toBe(48);
        await expect(stage(page).locator("[data-strip-contact]")).toHaveCount(3);
        await expect(stage(page).locator("[data-strip-contact='nbook.bots/lyra']")).toHaveAttribute("aria-current", "true");
        await expect(stage(page).locator("[data-strip-contact][aria-current]")).toHaveCount(1);
        await expect(stage(page).locator("[data-strip-contact='nbook.bots/vega']")).toHaveAttribute("data-strip-waiting", /.*/u);
        await expect(stage(page).locator("[data-strip-contact='nbook.bots/lyra']")).not.toHaveAttribute("data-strip-waiting");
        await expect(stage(page).locator("[data-messages-new-session], [data-strip-session], [data-messages-open], [data-messages-summary]")).toHaveCount(0);
        // 展开收起按钮在最下面（底段），也是 roving 的成员。
        await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");
        expect(await stage(page).locator("[data-rail-item]").last().evaluate((element) => element.hasAttribute("data-rail-toggle"))).toBe(true);
        // 每个可聚焦项都是侧轨 roving 的成员。
        const items = stage(page).locator("[data-strip-contact], [data-strip-more], [data-rail-toggle]");
        const marked = stage(page).locator("[data-strip-contact][data-rail-item], [data-strip-more][data-rail-item], [data-rail-toggle][data-rail-item]");
        await expect(marked).toHaveCount(await items.count());
    });

    // 覆盖 conversation.md 输出 57“收着，一组头像”：聊天区开着没有归属的会话，或视图段常驻（右栏当前是别的视图）时，没有哪个头像是当前。
    for (const scene of ["docked-session", "docked-guest"] as const) {
        test(`收着（${scene}）：头像都在、没有哪个是当前`, async ({page}) => {
            await openScene(page, "AgentMessages", scene, "900x560");
            await expect(stage(page).locator("[data-strip-contact]")).toHaveCount(3);
            await expect(stage(page).locator("[data-strip-contact][aria-current]")).toHaveCount(0);
        });
    }

    // 覆盖 conversation.md 输出 57“收着”（区域隐藏或拖到零时当前退成弱描边）：只有 weak 场景的视图段根上写 data-rail-weak。
    test("收着：区域隐藏或拖到零时视图段根上写 data-rail-weak，平时没有", async ({page}) => {
        await openScene(page, "AgentMessages", "docked-weak", "900x560");
        await expect(segment(page)).toHaveAttribute("data-rail-weak", /.*/u);
        await openScene(page, "AgentMessages", "docked", "900x560");
        await expect(segment(page)).not.toHaveAttribute("data-rail-weak");
    });

    // 覆盖 conversation.md 输出 57“收着，一组头像”（太多时并成“+N”，点了展开名单）：高度不够时 bot 并成“+N”，当前 bot 仍在；点“+N”发 show-list、展开。
    test("收着、高度不够：bot 并成“+N”，当前 bot 仍在；点“+N”展开名单", async ({page}) => {
        await openScene(page, "AgentMessages", "docked-short", "900x560");
        const more = stage(page).locator("[data-strip-more]");
        await expect(more).toBeVisible();
        expect(await stage(page).locator("[data-strip-contact]").count()).toBeLessThan(8);
        await expect(stage(page).locator("[data-strip-contact='nbook.bots/extra-4']")).toHaveAttribute("aria-current", "true");
        await more.click();
        await expect(segment(page)).toHaveAttribute("data-messages-segment-state", "expanded");
        await expect(listPanel(page)).toBeVisible();
        expect(await eventNames(page)).toContain("show-list");
    });

    // 覆盖 conversation.md 输出 57“展开，一个 bot 一行”：没有页签与底部导航，名单顶部常驻搜索框与 Bots 分组加号；名单占满轨宽，收起按钮还在底段。
    test("展开：名单一个 bot 一行，没有页签与底部导航；顶部有搜索与加号，名单占满轨宽，收起按钮在底段", async ({page}) => {
        await openScene(page, "AgentMessages", "docked-expanded", "900x560");
        await expect(listPanel(page)).toBeVisible();
        await expect(listPanel(page).locator("[data-messages-contact]")).toHaveCount(3);
        await expect(stage(page).locator("[data-messages-nav], [data-messages-switch]")).toHaveCount(0);
        await expect(stage(page).getByRole("tab")).toHaveCount(0);
        await expect(listPanel(page).locator("[data-messages-add-bot]")).toBeVisible();
        await expect(search(page)).toBeVisible();
        await expect(toggle(page)).toHaveAttribute("aria-expanded", "true");
        expect((await toggle(page).boundingBox())!.y).toBeGreaterThan((await listPanel(page).locator("[data-messages-contact]").last().boundingBox())!.y);
        await expect.poll(async () => (await widthOf(page, rail(page))) - (await widthOf(page, listPanel(page)))).toBeLessThanOrEqual(RAIL_BORDER);
        expect(await widthOf(page, rail(page))).toBe(300);
    });

    // 覆盖 conversation.md 输出 57“展开，一个 bot 一行”（常驻搜索框按名字与聊天标题筛；Esc 先清空，已空时发 escape-search，不收起）。
    test("12 个 bot：常驻搜索框按名字筛；Esc 先清空，已空时发 escape-search，不收起", async ({page}) => {
        await openScene(page, "AgentMessages", "docked-expanded-twelve", "900x560");
        const rows = listPanel(page).locator("[data-messages-contact]");
        await expect(rows).toHaveCount(12);
        await search(page).click();
        await expect(search(page)).toBeFocused();
        await page.keyboard.type("天");
        await expect(rows).toHaveCount(4);
        await page.keyboard.press("Escape");
        await expect(search(page)).toHaveValue("");
        await expect(search(page)).toBeFocused();
        await expect(rows).toHaveCount(12);
        expect(await eventNames(page)).not.toContain("escape-search");
        await page.keyboard.press("Escape");
        await expect.poll(async () => (await eventNames(page)).filter((event) => event === "escape-search").length).toBe(1);
        await expect(search(page)).toBeVisible();
        await expect(segment(page)).toHaveAttribute("data-messages-segment-state", "expanded");
    });

    // 覆盖 conversation.md 输出 57“展开”（缺省 300，200–420）：轨宽 200、420 时名单宽跟着，顶行的按钮都在轨之内。
    for (const [width, scene] of [[200, "docked-expanded-200"], [300, "docked-expanded"], [420, "docked-expanded-420"]] as const) {
        test(`展开到轨宽 ${width}：名单占满轨宽，顶行的加号在轨之内`, async ({page}) => {
            await openScene(page, "AgentMessages", scene, "900x560");
            await expect.poll(() => widthOf(page, rail(page))).toBe(width);
            await expect.poll(async () => width - (await widthOf(page, listPanel(page)))).toBeLessThanOrEqual(RAIL_BORDER);
            const [railBox, add] = [(await rail(page).boundingBox())!, (await listPanel(page).locator("[data-messages-add-bot]").boundingBox())!];
            expect(add.x).toBeGreaterThanOrEqual(railBox.x - TOLERANCE_PX);
            expect(add.x + add.width).toBeLessThanOrEqual(railBox.x + railBox.width + TOLERANCE_PX);
        });
    }

    // 覆盖 conversation.md 输出 57“收着”“展开”（英文界面）：英文 390 宽下收着时 bot 的名称是英文，展开时长名字与长摘要截断，列表不横向溢出。
    test("英文：收着时名称是英文；展开后长名字与长摘要截断，列表不横向溢出", async ({page}) => {
        await openScene(page, "AgentMessages", "docked-390-english", "900x560");
        await expect(stage(page).locator("[data-strip-contact='nbook.bots/lyra']")).toHaveAttribute("aria-label", /Lyra the very long-named companion/u);
        await openScene(page, "AgentMessages", "docked-expanded-390-english", "900x560");
        await expect(listPanel(page)).toBeVisible();
        const overflow = await listPanel(page).evaluate((element) => ({scroll: element.scrollWidth, client: element.clientWidth}));
        expect(overflow.scroll).toBeLessThanOrEqual(overflow.client + 1);
    });

    // 覆盖 conversation.md 输出 53“置顶入口”（用户置顶的那一行滚进视野，收到消息引起的重排不滚）：滚动与可见都要真实的布局。
    // 场景的宿主替身照真实宿主做：置顶后按显示次序重排再交回；“回了话”让排在最后、没置顶的那个挪到没置顶的最前。
    test("展开、bot 多到要滚动：用户置顶最后一行后那一行滚进视野；收到消息引起的重排不滚动", async ({page}) => {
        await openScene(page, "AgentMessages", "docked-expanded-short-many", "900x560");
        const rows = stage(page).locator("[data-messages-page=bot] [data-messages-contact]");
        await expect(rows).toHaveCount(8);
        const last = rows.last();
        const lastKey = (await last.getAttribute("data-messages-contact"))!;
        const row = (key: string) => stage(page).locator(`[data-messages-page=bot] [data-messages-contact="${key}"]`);
        /** 行所在的滚动容器：往上找第一个能滚的祖先。 */
        const scrollState = (key: string) => row(key).evaluate((element) => {
            let scroller: HTMLElement | null = element.parentElement;
            while (scroller !== null && !["auto", "scroll"].includes(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
            if (scroller === null) throw new Error("行上面没有滚动容器");
            const box = scroller.getBoundingClientRect();
            const rect = element.getBoundingClientRect();
            return {top: scroller.scrollTop, max: scroller.scrollHeight - scroller.clientHeight, inView: rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1};
        });
        const scrollToBottom = () => last.evaluate((element) => {
            let scroller: HTMLElement | null = element.parentElement;
            while (scroller !== null && !["auto", "scroll"].includes(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
            scroller!.scrollTop = scroller!.scrollHeight;
        });

        // 前提：列表放不下，滚到底之后最后一行看得见、第一行看不见。
        expect((await scrollState(lastKey)).max).toBeGreaterThan(0);
        await scrollToBottom();
        await expect.poll(async () => (await scrollState(lastKey)).inView).toBe(true);
        const firstKey = (await rows.first().getAttribute("data-messages-contact"))!;
        expect((await scrollState(firstKey)).inView).toBe(false);

        // 右键最后一行选“置顶”：它排到最前，用户的操作让它滚进视野。
        await last.click({button: "right"});
        await page.locator("[data-menu-panel] [role=menuitem]", {hasText: /^置顶$/u}).click();
        await expect(rows.first()).toHaveAttribute("data-messages-contact", lastKey);
        await expect(rows.first()).toHaveAttribute("data-contact-pinned", /.*/u);
        await expect.poll(async () => (await scrollState(lastKey)).inView).toBe(true);

        // 收到消息引起的重排：先滚到底，让会动的那一行（没置顶的最后一个）挪到最前时在视野之外；重排发生了，滚动位置不变。
        await scrollToBottom();
        const bottom = (await scrollState(lastKey)).top;
        expect(bottom).toBeGreaterThan(0);
        const before = await rows.evaluateAll((elements) => elements.map((element) => element.getAttribute("data-messages-contact")));
        await labAction(page, "reply");
        await expect.poll(() => rows.evaluateAll((elements) => elements.map((element) => element.getAttribute("data-messages-contact")))).not.toEqual(before);
        await frames(page);
        // 挪上来的那一行（原来排在没置顶的最后）带了一句摘要所以高了一点，浏览器的滚动锚定会补偿几像素；真滚到那一行要差上百像素。
        const moved = before.at(-1)!;
        expect(await rows.evaluateAll((elements, key) => elements.map((element) => element.getAttribute("data-messages-contact")).indexOf(key), moved)).toBe(1);
        expect(Math.abs((await scrollState(moved)).top - bottom)).toBeLessThanOrEqual(4);
        expect((await scrollState(moved)).inView).toBe(false);
    });

    // 覆盖 conversation.md 输出 57“浮动”：视图段画在视图自己的右边缘，收着 48、展开 300，贴着视图的右缘；没有替身侧轨。
    for (const [state, scene, width] of [["收着", "edge", 48], ["展开", "edge-expanded", 300]] as const) {
        test(`浮动窗的右边缘（${state}）：视图段宽 ${width}，贴着视图的右缘，聊天区在左边`, async ({page}) => {
            await openScene(page, "AgentMessages", scene, "900x560");
            await expect(stage(page).locator("[data-messages-placement='edge']")).toHaveCount(1);
            await expect(rail(page)).toHaveCount(0);
            await expect(segment(page)).toHaveAttribute("data-messages-segment-state", state === "收着" ? "collapsed" : "expanded");
            const root = (await stage(page).locator("[data-messages-placement='edge']").boundingBox())!;
            const edge = (await segment(page).boundingBox())!;
            expect(Math.abs(edge.width - width)).toBeLessThanOrEqual(TOLERANCE_PX);
            expect(Math.abs(edge.x + edge.width - (root.x + root.width))).toBeLessThanOrEqual(TOLERANCE_PX);
            const chat = (await stage(page).getByText("聊天区（AgentConversationView）").boundingBox())!;
            expect(chat.x + chat.width).toBeLessThanOrEqual(edge.x + TOLERANCE_PX);
        });
    }
});
