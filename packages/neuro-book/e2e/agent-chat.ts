/**
 * 对话界面的 e2e 辅助：打开作品并把对话带到前面、发消息、新建会话、批准写入、读本机模型端点的控制接口。
 * 与 `agent-conversation.e2e.ts` 里的同名做法一致，只是不绑定那个文件的模块级服务；其它文件要在自己的服务上用对话时共用这里。
 */

import {readdir} from "node:fs/promises";
import {join} from "node:path";

import {expect} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";

import {enterIdeMode} from "./fixtures";

/** 本机模型端点的控制接口：排脚本回复、读请求（`e2e/support/agent-endpoint.ts`）。 */
export function endpointControl(controlUrl: string): {script: (...replies: unknown[]) => Promise<unknown>} {
    const post = async (path: string, body: unknown): Promise<unknown> => {
        const response = await fetch(`${controlUrl}${path}`, {method: "POST", body: JSON.stringify(body)});
        return response.json();
    };
    return {script: (...replies) => post("/script", replies)};
}

export const chatInput = (page: Page) => page.getByRole("textbox", {name: "消息输入框"});

/** 打开作品，经命令面板把对话带到前面。 */
export async function openConversationAt(page: Page, serverUrl: string): Promise<void> {
    await page.goto(new URL("/?project=book", serverUrl).href);
    // 冷启动：机器忙时第一次打开可能超过默认 15s，同 chapter-writing.ts openOutline 先等 RPC 就绪。
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online", {timeout: 60_000});
    await enterIdeMode(page);
    await expect(page.locator("[data-explorer-row]").first()).toBeVisible();
    await page.keyboard.press("Control+Shift+P");
    await page.keyboard.type("打开对话");
    await page.keyboard.press("Enter");
    await expect(chatInput(page)).toBeVisible();
}

export async function sendMessage(page: Page, text: string): Promise<void> {
    await chatInput(page).click();
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
}

/**
 * 新建会话先弹出的 Profile 选择框（docs/specs/agent/conversation.md 输出 1）：书里有写作助手与星璃两个可选的，所以每条新建的路径都会弹。
 * 确定地等它出现再按名字选；不写成“出现时才选”，否则漏改的路径会空过。
 */
export async function choosePickedProfile(page: Page, name = "写作助手"): Promise<void> {
    await expect(page.getByRole("combobox", {name: "选择 Profile"})).toBeVisible();
    await page.getByRole("option", {name: new RegExp(`^${name}`, "u")}).click();
}

/**
 * 揭示“会话”容器里的“普通会话”（docs/specs/agent/conversation.md 输出 82），返回它的根：经命令“搜索会话”，不依赖它的入口停在哪一栏；
 * 搜索框随之打开、拿到焦点，它画在面板头上，不在这个根里。它上面是“Bot 对话”（`[data-bot-sessions]`）。
 */
export async function openSessionsView(page: Page): Promise<Locator> {
    await page.keyboard.press("Control+Shift+P");
    await page.keyboard.type("搜索会话");
    await page.keyboard.press("Enter");
    const view = page.locator("[data-session-groups]");
    await expect(view).toBeVisible();
    return view;
}

/** “普通会话”的标题行：放大镜与搜索框、过滤、新建都在这里（输出 82）。 */
export const sessionsHead = (page: Page): Locator => page.locator("[data-panel-head]", {has: page.locator('[data-nb-key="nbook.agent.session-groups"]')});

/** 新建一段会话：经命令面板，不依赖右轨视图段里的“新对话”在不在；选写作助手。 */
export async function newAgentSession(page: Page): Promise<void> {
    await page.keyboard.press("Control+Shift+P");
    await page.keyboard.type("新建 Agent 会话");
    await page.keyboard.press("Enter");
    await choosePickedProfile(page);
    await expect(page.locator("[data-agent-welcome]")).toBeVisible();
}

/** 状态根下现有的会话 id（页面上没有现成的会话 id）：写文件前后各取一次，差出来的就是这一例新建的会话。 */
export async function sessionIdsIn(stateRoot: string): Promise<string[]> {
    return (await readdir(join(stateRoot, "agent/sessions")).catch(() => [] as string[])).sort();
}

/** 批准向导里排着的 `count` 个写入并提交（只有一个时不分页，点一次允许就结束）。 */
export async function approveWrites(page: Page, count: number): Promise<void> {
    const wizard = page.locator("[data-agent-wizard]");
    await expect(wizard).toBeVisible();
    for (let index = 1; index <= count; index += 1) {
        if (count > 1) await expect(wizard.locator("[data-wizard-count]")).toHaveText(`第 ${index} / ${count} 个`);
        await wizard.locator("[data-approval-decision='allow']").click();
    }
    if (count > 1) await wizard.locator("[data-approval-submit]").click();
}

/**
 * 一次工具调用详情里“放行来源”一行（conversation.md 输出 64）：整轮与思维链收着就先展开，再点开摘要含 `rowText` 的那一行（已展开不再点），
 * 取这一行自己的详情。不按调用 id 找：详情的 `data-tool-call-id` 是内核的调用身份，模型给的调用 id 跨回复会重复。返回的是定位器，由调用方断言文字。
 */
export async function approvedByOf(page: Page, rowText: string): Promise<ReturnType<Page["locator"]>> {
    for (const selector of ["[data-turn-summary]", "[data-chain-summary]"]) {
        const summary = page.locator(selector).last();
        if (await summary.count() > 0 && await summary.getAttribute("aria-expanded") !== "true") await summary.click();
    }
    const row = page.locator(".nb-collapsible-row__row").filter({hasText: rowText}).last();
    await expect(row).toBeVisible();
    if (await row.getAttribute("aria-expanded") !== "true") await row.click();
    return row.locator("xpath=..").locator("[data-tool-approved-by]");
}
