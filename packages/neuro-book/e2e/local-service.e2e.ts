/**
 * 本地服务总控台、按需状态栏胶囊与外部服务端关窗询问的浏览器验收（docs/specs/agent/mcp-server.md 输出 12 到 14，
 * docs/specs/runtime/browser-host.md 输出 10、11）：生产构建的后端与前端，本机 Chrome，隔离的 `NBOOK_INSTANCES_DIR`。
 */

import {randomUUID} from "node:crypto";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {enterIdeMode, startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";
import {openSettingsAt} from "./support/settings";

let tmp = "";
let instancesDir = "";
let projectDir = "";
let mainStateRoot = "";
let mainServer: ProductServer;
const extraServers: ProductServer[] = [];

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "local-service");
    instancesDir = join(tmp, "instances");
    projectDir = join(tmp, "Book");
    mainStateRoot = join(tmp, "state-main");
    const id = randomUUID();
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    await writeFile(join(projectDir, ".nbook/project.json"), JSON.stringify({schema: 1, id}));
    await mkdir(join(projectDir, "notes"), {recursive: true});
    await writeFile(join(projectDir, "notes/ch1.md"), "第一章\n");
    await mkdir(join(mainStateRoot, "user"), {recursive: true});
    await writeFile(join(mainStateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: projectDir}]}));
    mainServer = await startProductServer(mainStateRoot, {
        env: {NBOOK_INSTANCES_DIR: instancesDir, NBOOK_RUN_FORM: "cli"},
    });
});

test.afterEach(async () => {
    while (extraServers.length > 0) {
        const srv = extraServers.pop()!;
        await srv.stop();
    }
    await rm(join(mainStateRoot, "settings.json"), {force: true});
});

test.afterAll(async () => {
    expect(await mainServer.stop()).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

async function installDesktopShell(page: Page, initialOwned: boolean): Promise<void> {
    await page.addInitScript((owned) => {
        const messages: Array<{readonly type?: string; readonly generation?: number; readonly requestId?: number}> = [];
        let currentOwned = owned;
        (window as unknown as {__shellSent: unknown[]}).__shellSent = messages;
        (window as unknown as {__electrobunSendToHost: (message: unknown) => void}).__electrobunSendToHost = (raw) => {
            const msg = raw as {readonly type?: string; readonly generation?: number; readonly requestId?: number};
            messages.push(msg);
            if (msg.type === "page-ready") {
                queueMicrotask(() => {
                    window.dispatchEvent(new CustomEvent("nbook-desktop", {
                        detail: {
                            type: "install-facts",
                            facts: {
                                installed: true,
                                defaultStateRoot: true,
                                stateRoot: "C:\\Users\\writer\\AppData\\Local\\NeuroBook",
                                terminalCommand: true,
                            },
                        },
                    }));
                    window.dispatchEvent(new CustomEvent("nbook-desktop", {detail: {type: "server-ownership", owned: currentOwned}}));
                });
            }
            if (msg.type === "adopt-server" && typeof msg.requestId === "number") {
                currentOwned = true;
                const reqId = msg.requestId;
                queueMicrotask(() => {
                    window.dispatchEvent(new CustomEvent("nbook-desktop", {detail: {type: "server-ownership", owned: true}}));
                    window.dispatchEvent(new CustomEvent("nbook-desktop", {detail: {type: "adopt-server-result", requestId: reqId, result: {ok: true}}}));
                });
            }
        };
    }, initialOwned);
}

async function dispatchShell(page: Page, detail: unknown): Promise<void> {
    await page.evaluate((value) => window.dispatchEvent(new CustomEvent("nbook-desktop", {detail: value})), detail);
}

const closeAnswers = async (page: Page): Promise<unknown[]> =>
    (await page.evaluate(() => (window as unknown as {__shellSent: Array<{type: string}>}).__shellSent)).filter((m) => m.type === "close-answer");

test("单实例桌面托管：IDE 状态栏零胶囊打扰；设置“外部 Agent”首屏显示桌面版托管服务、收起其它实例列表并整合托盘与终端开关", async ({page}) => {
    await installDesktopShell(page, true);
    await page.goto(new URL("/?project=book", mainServer.url).href);
    await enterIdeMode(page);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await expect(page.locator("[data-status-notifications]")).toBeVisible();
    await expect(page.locator("[data-status-local-service]")).toHaveCount(0);

    await openSettingsAt(page, "external");
    const current = page.locator("[data-local-service-current]");
    await expect(current).toContainText("桌面版托管服务");
    await expect(page.locator("[data-local-service-other]")).toHaveCount(0);

    // 桌面窗口内“后台运行与外部接入”同卡整合托盘与终端 nbook 开关。
    const trayRow = page.locator("[data-settings-row='nbook.desktop/closeLastWindow']");
    const terminalRow = page.locator("[data-settings-row='nbook.desktop/terminalCommand']");
    await expect(trayRow).toBeVisible();
    await expect(terminalRow).toBeVisible();
});

test("外部 CLI 与多实例：状态栏胶囊浮层直达设置页、温和停止其它实例后自动收起、接管为桌面托管后胶囊消失，关末窗支持三选询问", async ({page}) => {
    const otherStateRoot = join(tmp, `state-other-${randomUUID().slice(0, 8)}`);
    await mkdir(join(otherStateRoot, "user"), {recursive: true});
    const otherServer = await startProductServer(otherStateRoot, {
        env: {NBOOK_INSTANCES_DIR: instancesDir, NBOOK_RUN_FORM: "cli"},
    });
    extraServers.push(otherServer);

    await installDesktopShell(page, false);
    await page.goto(new URL("/?project=book", mainServer.url).href);
    await enterIdeMode(page);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");

    // 外部 CLI 附着时状态栏按需浮现轻胶囊，点开浮层可直达本地服务设置。
    const pill = page.locator("[data-status-local-service]");
    await expect(pill).toBeVisible();
    await expect(pill).toContainText("命令行服务");
    await pill.click();
    const popover = page.locator("[data-status-local-service-popover]");
    await expect(popover).toBeVisible();
    await expect(popover.locator("[data-status-adopt-service]")).toBeVisible();
    await popover.locator("[data-status-open-service-settings]").click();

    await expect(page.locator("[data-settings-window]")).toBeVisible();
    await expect(page.locator("[data-local-service-current]")).toContainText("命令行启动的服务");
    // 测试服务端运行在独立 --state-root：默认保留直连地址，切到“nbook 命令”时自动附带 --state-root 指向该数据目录。
    const codexCode = page.locator("[data-mcp-config='codex'] code");
    await expect(codexCode).toContainText(new URL(mainServer.url).origin);
    await page.locator("[data-mcp-connection]").getByRole("radio", {name: "nbook 命令"}).click();
    await expect(codexCode).toContainText('"--state-root"');
    await expect(codexCode).toContainText(mainStateRoot);

    // “本机其它运行中的实例”列出第二个真实服务端；点“停止”经认领套接字有序停掉它（退出码 0），列表自动收起。
    const otherItem = page.locator("[data-local-service-other]");
    await expect(otherItem).toHaveCount(1);
    await otherItem.locator("[data-local-service-stop-other]").click();
    expect(await otherServer.exit).toBe(0);
    extraServers.pop();
    await expect(otherItem).toHaveCount(0);

    // 关窗前模拟桌面壳的 external-server 末窗询问：点“取消”回 deny，再问并点“一并停止服务”回 allow-and-stop-server。
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-settings-window]")).toHaveCount(0);

    await dispatchShell(page, {type: "close-query", generation: 1, reason: "external-server"});
    const prompt = page.locator("[data-close-prompt]");
    await expect(prompt).toBeVisible();
    await expect(prompt).toContainText("仅关闭窗口");
    await expect(prompt).toContainText("一并停止服务");
    await prompt.locator("[data-alert-cancel]").click();
    await expect.poll(() => closeAnswers(page)).toEqual([{type: "close-answer", generation: 1, answer: "deny"}]);
    await expect(page.locator("[data-close-layer]")).toHaveCount(0);

    // 点状态栏浮层的“切换为桌面托管”：归属变为桌面自有，单实例桌面托管下状态栏胶囊随即消失。
    await pill.click();
    await expect(popover).toBeVisible();
    await popover.locator("[data-status-adopt-service]").click();
    await expect(pill).toHaveCount(0);

    // 验证 external-server 下点“一并停止服务”（无在跑工作）回 allow-and-stop-server。
    await dispatchShell(page, {type: "server-ownership", owned: false});
    await dispatchShell(page, {type: "close-query", generation: 2, reason: "external-server"});
    await expect(prompt).toBeVisible();
    await prompt.locator("[data-alert-alternate]").click();
    await expect.poll(async () => (await closeAnswers(page)).at(-1)).toEqual({
        type: "close-answer",
        generation: 2,
        answer: "allow-and-stop-server",
    });
});

test("普通浏览器：即使设置里开了桌面终端命令也缺省选中地址；设置页停止其它实例后状态栏多实例胶囊立即同步消失", async ({page}) => {
    await writeFile(join(mainStateRoot, "settings.json"), JSON.stringify({"nbook.desktop/terminalCommand": true}));
    const otherStateRoot = join(tmp, `state-browser-other-${randomUUID().slice(0, 8)}`);
    await mkdir(join(otherStateRoot, "user"), {recursive: true});
    const otherServer = await startProductServer(otherStateRoot, {
        env: {NBOOK_INSTANCES_DIR: instancesDir, NBOOK_RUN_FORM: "cli"},
    });
    extraServers.push(otherServer);

    await page.goto(new URL("/?project=book", mainServer.url).href);
    await enterIdeMode(page);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");

    const pill = page.locator("[data-status-local-service]");
    await expect(pill).toContainText("2 个服务运行中");

    await openSettingsAt(page, "external");
    await expect(page.locator("[data-local-service-refresh]")).toBeVisible();
    // 普通浏览器不受桌面 terminalCommand 偏好影响，默认选中直连地址。
    await expect(page.locator("[data-mcp-config='codex'] code")).toContainText(new URL(mainServer.url).origin);

    const otherItem = page.locator("[data-local-service-other]");
    await expect(otherItem).toHaveCount(1);
    await otherItem.locator("[data-local-service-stop-other]").click();
    expect(await otherServer.exit).toBe(0);
    extraServers.pop();
    await expect(otherItem).toHaveCount(0);
    // 无需任何桌面归属事件，共享状态源让底部状态栏胶囊立即消失。
    await expect(pill).toHaveCount(0);
});
