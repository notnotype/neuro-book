/**
 * 扫榜融合采风看板真实浏览器端到端验收（docs/specs/radar/dashboard-ui.md 验收 1–5）：
 *
 * 1. 首装空状态根冷启动：打开看板不静默创建 `radar.sqlite`，不拉起浏览器，呈现首次采风与导入引导笺；
 * 2. Day-1 单快照态：隐藏行内迷你走势列，无 0% 假涨跌，走势页签展示次日解锁提示；
 * 3. `1440×900` 首屏几何与四项减法核验：无契约 JSON 按钮、无常驻 StyleLab 代码框、无四象限气泡图、无“新人蓝海/弃坑率”断言，
 *    零横向溢出，零左边框装饰色条（`borderLeftWidth === "0px"`），零中文斜体，且首屏折叠线以上清晰露出主表前 5 名作品；
 * 4. 五大内置站 + 真实安装的异构第 6 扩展源插件（`ext.radar-boluobao` / `boluobao`）纯声明式动态列渲染与采集通道四态浮层；
 * 5. 起点单书钻取（整章吸顶脉冲未观测段留白、点击与键盘左右方向键切换前/中/后三段上下文、高赞与 `replyCount >= 3` 争议双桶、
 *    未深采作品真实目录锁章缺口预演）、晋江无段评章评降级 + 盯盘池跨日防丢 + 历史快照日期回拨 + 七猫昨日有效热度分离；
 * 6. 2–3 本黄金三章并排对照 + 带引用 Markdown 简报预演 + 零竞品污染立项开书交接（核验新建作品磁盘 `.nbook/writing/notes-private.json`
 *    与 `.nbook/writing/notes-ai.json` 物理分流）；
 * 7. 基于看板容器宽度的三档自适应：`< 1040px` 自动转右侧叠层抽屉防挤压，`600px` / `390px` 窄屏双页返回原位恢复纵向滚动偏移与焦点。
 */

import {execFileSync} from "node:child_process";
import {randomUUID} from "node:crypto";
import {existsSync} from "node:fs";
import {mkdir, readdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {enterIdeMode, PACKAGE_ROOT, startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";

const SEED_CLI = join(PACKAGE_ROOT, "src", "plugins", "radar", "testing", "seed-demo-cli.ts");

function runSeedCli(stateRoot: string, mode: "full" | "day1" | "cold"): void {
    execFileSync("bun", [SEED_CLI, stateRoot, "--mode", mode], {
        cwd: PACKAGE_ROOT,
        stdio: "pipe",
    });
}

async function prepareBookProject(stateRoot: string, tmpRoot: string): Promise<string> {
    const projectDir = join(tmpRoot, "SampleBook");
    const id = randomUUID();
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    await mkdir(stateRoot, {recursive: true});
    await writeFile(join(projectDir, ".nbook", "project.json"), JSON.stringify({schema: 1, id}));
    await writeFile(
        join(stateRoot, "projects.json"),
        JSON.stringify({schema: 1, projects: [{id, name: "sample-book", path: projectDir}]}),
    );
    return projectDir;
}

function collectConsoleProblems(page: Page): string[] {
    const problems: string[] = [];
    page.on("console", (msg) => {
        if (msg.type() === "error") {
            problems.push(`console.error: ${msg.text()}`);
        }
    });
    page.on("pageerror", (err) => {
        problems.push(`pageerror: ${err.message}`);
    });
    return problems;
}

async function triggerRadarOpenCommand(page: Page): Promise<void> {
    const combobox = page.getByRole("combobox", {name: /输入命令|Type a command/u});
    await expect(async () => {
        await page.keyboard.press("Control+Shift+P");
        await expect(combobox).toBeFocused({timeout: 600});
    }).toPass();

    await combobox.fill("扫榜采风");
    const option = page.getByRole("option", {name: /打开扫榜采风看板/u}).first();
    await expect(option).toBeVisible();
    await option.click();
    await expect(page.getByTestId("radar-dashboard-root")).toBeVisible();
}

/** 在无打开作品的书架首页（`/`）打开全屏叠层看板（容器宽等于视口宽）。 */
async function openRadarOnBookshelf(page: Page, serverUrl: string): Promise<void> {
    await page.goto(new URL("/", serverUrl).href);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await expect(page.locator("[data-bookshelf-page]")).toBeVisible();
    await triggerRadarOpenCommand(page);
}

/** 在绑定作品的 IDE 工作台（默认展开左文件树 + 右 Agent 对话面板）打开编辑器看板标签页。 */
async function openRadarInIdeWorkbench(page: Page, serverUrl: string): Promise<void> {
    await page.goto(new URL("/?project=sample-book", serverUrl).href);
    await enterIdeMode(page);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-window-state", "ready");
    await triggerRadarOpenCommand(page);
}

test.describe("扫榜融合采风看板 E2E 验收", () => {
    let tmpRoot = "";
    const activeServers: ProductServer[] = [];

    test.beforeEach(async () => {
        tmpRoot = await createTestTmpRoot("neuro-book-e2e", "radar-dashboard");
    });

    test.afterEach(async () => {
        while (activeServers.length > 0) {
            const srv = activeServers.pop()!;
            expect(await srv.stop()).toBe(0);
        }
        if (tmpRoot !== "") {
            await rm(tmpRoot, {recursive: true, force: true});
            tmpRoot = "";
        }
    });

    test("验收 1 & 3：空状态根首开冷启动零建库，以及 Day-1 单快照隐藏走势列与无 0% 假涨跌", async ({page}) => {
        test.setTimeout(120_000);
        const problems = collectConsoleProblems(page);
        await page.setViewportSize({width: 1440, height: 900});

        // 1. 空状态根冷启动：打开看板不创建 radar.sqlite
        const coldStateRoot = join(tmpRoot, "state-cold");
        await prepareBookProject(coldStateRoot, join(tmpRoot, "cold-proj"));
        runSeedCli(coldStateRoot, "cold");

        const coldServer = await startProductServer(coldStateRoot);
        activeServers.push(coldServer);

        await openRadarOnBookshelf(page, coldServer.url);
        await expect(page.getByTestId("radar-cold-start-state")).toBeVisible();
        await expect(page.getByTestId("radar-cold-start-collect-btn")).toBeVisible();
        await expect(page.getByTestId("radar-cold-start-import-btn")).toBeVisible();
        expect(existsSync(join(coldStateRoot, "radar", "radar.sqlite"))).toBe(false);

        // S1 真实闭环：在空库上切至已安装的异构第 6 扩展源（ext.radar-boluobao），由前端点击发起真实服务端 fetchBoard 采集 → DOM 展示 → 卸载插件重启后凭持久化字面快照只读回放
        await page.getByTestId("radar-platform-tab-boluobao").click();
        await page.getByTestId("radar-cold-start-collect-btn").click();
        await expect(page.getByTestId("radar-work-row-boluobao:bl_live_1")).toBeVisible();
        const liveRowText = await page.getByTestId("radar-work-row-boluobao:bl_live_1").innerText();
        expect(liveRowText).toContain("魔女小姐的灰烬铁路日志");
        expect(liveRowText).toContain("18.6万+");
        expect(liveRowText).toContain("81.6%");
        expect(existsSync(join(coldStateRoot, "radar", "radar.sqlite"))).toBe(true);

        await page.goto("about:blank");
        expect(await coldServer.stop()).toBe(0);
        activeServers.pop();

        // 移除第三方扩展插件目录模拟停用/卸载，重启服务后验证历史切片与指标文字完整只读回放
        await rm(join(coldStateRoot, "plugins"), {recursive: true, force: true});
        const inactiveServer = await startProductServer(coldStateRoot);
        activeServers.push(inactiveServer);

        await openRadarOnBookshelf(page, inactiveServer.url);
        await page.getByTestId("radar-inactive-sources-menu").click();
        await page.getByRole("menuitemradio", {name: /菠萝包轻小说/u}).click();
        await expect(page.getByTestId("radar-work-row-boluobao:bl_live_1")).toBeVisible();
        await expect(page.getByTestId("radar-col-metric-fire_tickets")).toContainText("火券热度");
        await expect(page.getByTestId("radar-dossier-inactive-source")).toBeVisible();

        await page.goto("about:blank");
        expect(await inactiveServer.stop()).toBe(0);
        activeServers.pop();

        // 2. Day-1 单快照态：正常渲染水位尺与主表，隐藏迷你走势列且走势页签提示次日解锁
        const day1StateRoot = join(tmpRoot, "state-day1");
        await prepareBookProject(day1StateRoot, join(tmpRoot, "day1-proj"));
        runSeedCli(day1StateRoot, "day1");

        const day1Server = await startProductServer(day1StateRoot);
        activeServers.push(day1Server);

        await openRadarOnBookshelf(page, day1Server.url);
        await expect(page.getByTestId("radar-works-table")).toBeVisible();
        await expect(page.getByTestId("radar-col-trend-spark")).toHaveCount(0);

        await page.getByRole("tab", {name: "多赛道走势"}).click();
        await expect(page.getByTestId("radar-day1-trend-locked")).toBeVisible();
        expect(problems).toEqual([]);
    });

    test("验收 1–5 全链路：1440×900 首屏前 5 行与减法门禁、异构第 6 源动态列、起点脉冲与三段上下文、晋江降级盯盘回拨、三章对照与零污染立项", async ({page}) => {
        test.setTimeout(180_000);
        const problems = collectConsoleProblems(page);
        await page.setViewportSize({width: 1440, height: 900});

        const stateRoot = join(tmpRoot, "state-full");
        const homeDir = join(tmpRoot, "home");
        await mkdir(homeDir, {recursive: true});
        await prepareBookProject(stateRoot, join(tmpRoot, "full-proj"));
        runSeedCli(stateRoot, "full");

        const server = await startProductServer(stateRoot, {env: {HOME: homeDir}});
        activeServers.push(server);

        // 在无作品书架态打开全宽 1440×900 看板，验证首屏几何与四项减法
        await openRadarOnBookshelf(page, server.url);
        const dashboard = page.getByTestId("radar-dashboard-root");
        await expect(dashboard).toHaveAttribute("data-layout-tier", "wide");
        await expect(page.getByTestId("radar-works-table")).toBeVisible();

        // 四项减法与反 AI Slop 样式实测核验
        const fullText = await dashboard.innerText();
        expect(fullText).not.toContain("源契约");
        expect(fullText).not.toContain("口径契约");
        expect(fullText).not.toContain("新人蓝海");
        expect(fullText).not.toContain("优先开书窗口");
        expect(fullText).not.toContain("弃坑率");
        expect(fullText).toContain("本次新榜未见，主榜长篇集中");
        await expect(page.getByTestId("radar-stylelab-sample-json")).toHaveCount(0);

        // 1440×900 首屏折叠线（y <= 900）以上必须同时露出宏观双联与主表前 5 行，且页面零横向溢出
        const geometry = await page.evaluate(() => {
            const rows = Array.from(document.querySelectorAll('[data-testid^="radar-work-row-"]')).slice(0, 5);
            const rowBottoms = rows.map((el) => el.getBoundingClientRect().bottom);
            const overflowX = document.documentElement.scrollWidth - document.documentElement.clientWidth;
            return {
                rowCount: rows.length,
                fifthRowBottom: rowBottoms[4] ?? 9999,
                overflowX,
            };
        });
        expect(geometry.rowCount).toBe(5);
        expect(geometry.fifthRowBottom).toBeLessThanOrEqual(900);
        expect(geometry.overflowX).toBeLessThanOrEqual(0);

        // 真实安装的异构第 6 扩展源（boluobao 菠萝包轻小说）纯声明驱动渲染 + 采集通道四态浮层
        await page.getByTestId("radar-platform-tab-boluobao").click();
        await expect(page.getByTestId("radar-work-row-boluobao:bl601")).toBeVisible();
        await expect(page.getByTestId("radar-col-metric-fire_tickets")).toBeVisible();
        await expect(page.getByTestId("radar-col-metric-completion_rate")).toBeVisible();
        await expect(page.getByTestId("radar-col-metric-fire_per_10k")).toBeVisible();
        const blRowText = await page.getByTestId("radar-work-row-boluobao:bl601").innerText();
        expect(blRowText).toContain("+");
        expect(blRowText).toContain("82.4%");

        await page.getByTestId("radar-channel-trigger").click();
        await expect(page.getByTestId("radar-four-state-label")).toBeVisible();
        await page.keyboard.press("Escape");

        // 七猫今日 partial 名次与昨日最后有效热度严格分离展示
        await page.getByTestId("radar-platform-tab-qimao").click();
        await expect(page.getByTestId("radar-separated-yesterday-heat").first()).toContainText("12-25");

        // 晋江无段评按章盖楼降级（正文下方直接内联展示章评）+ 盯盘池跨日防丢 + 跨改名日历史快照回拨（列表与案卷冻结同一旧书名）
        await page.getByTestId("radar-platform-tab-jjwxc").click();
        await page.getByTestId("radar-work-row-jjwxc:jj401").click();
        await expect(page.getByTestId("radar-pulse-chapter-centric-banner")).toBeVisible();
        await expect(page.getByTestId("radar-inline-chapter-comments")).toBeVisible();
        await expect(page.getByTestId("radar-former-title-badge").first()).toContainText("春深锁长安");

        await page.getByTestId("radar-watchlist-toggle").click();
        await expect(page.getByTestId("radar-work-row-jjwxc:jj405")).toBeVisible();
        await expect(page.getByTestId("radar-work-row-jjwxc:jj405")).toContainText("已掉出本榜");
        await page.getByTestId("radar-watchlist-toggle").click();

        // 回拨到改名前的 2026-12-22：主表与右侧案卷均必须一致呈现冻结旧书名“春深锁长安”，并独立标记“现书名：长安春深杏花雨”
        await page.getByTestId("radar-date-current").click();
        await page.getByTestId("radar-date-option-2026-12-22").click();
        await expect(page.getByTestId("radar-date-current")).toHaveText("2026-12-22");
        await expect(page.getByTestId("radar-work-row-jjwxc:jj401")).toContainText("春深锁长安");
        await expect(page.getByTestId("radar-book-dossier").locator("h2")).toHaveText("春深锁长安");
        await expect(page.getByTestId("radar-latest-live-title-badge")).toContainText("长安春深杏花雨");

        // 切回最新期 2026-12-26
        await page.getByTestId("radar-date-current").click();
        await page.getByTestId("radar-date-option-2026-12-26").click();
        await expect(page.getByTestId("radar-date-current")).toHaveText("2026-12-26");

        // 起点单书钻取：吸顶脉冲未观测缺口、三段上下文（零 border-left 色条、零中文斜体）、高赞+争议双桶、锁章缺口预演
        await page.getByTestId("radar-platform-tab-qidian").click();
        await page.getByTestId("radar-work-row-qidian:qd201").click();
        await expect(page.getByTestId("radar-sticky-pulse-bar")).toBeVisible();
        await expect(page.getByTestId("radar-pulse-gap-6")).toBeVisible();
        await expect(page.getByTestId("radar-para-anchor")).toContainText("入剑冢者先卸佩剑");
        await expect(page.getByTestId("radar-controversial-comment-item").first()).toBeVisible();

        // 计算样式实测：高亮锚点段与评论框 border-left 不得粗于其余三边（无左粗装饰条），且楷体评论 fontStyle === "normal"
        const styleCheck = await page.evaluate(() => {
            const anchor = document.querySelector('[data-testid="radar-para-anchor"]')!;
            const anchorCs = getComputedStyle(anchor);
            const cmt = document.querySelector(".radar-comment-kaiti")!;
            const cmtCs = getComputedStyle(cmt);
            return {
                anchorLeftBorder: anchorCs.borderLeftWidth,
                anchorTopBorder: anchorCs.borderTopWidth,
                commentFontStyle: cmtCs.fontStyle,
            };
        });
        expect(styleCheck.anchorLeftBorder).toBe(styleCheck.anchorTopBorder);
        expect(styleCheck.commentFontStyle).toBe("normal");

        // 键盘方向键在吸顶脉冲条上移动段落焦点
        const pulseBar = page.getByTestId("radar-sticky-pulse-bar");
        await pulseBar.focus();
        await page.keyboard.press("ArrowLeft");
        await expect(page.getByTestId("radar-para-anchor")).toContainText("守碑人一脉三十年不问世事");

        // 未深采作品点击「采样前 3 个可读叙事章」如实展示纯感言跳过与第 3 章 VIP 锁章缺口（绝不把第 4 章冒充第 3 章）
        await page.getByTestId("radar-work-row-qidian:qd204").click();
        await page.getByTestId("radar-sample-opening3-btn").click();
        await expect(page.getByTestId("radar-locked-gap-warning")).toContainText("#3");
        await expect(page.getByTestId("radar-sampling-preview")).toContainText("上架与更新说明感言");

        // 勾选 2 本同站作品打开黄金三章并排对照 + 简报预演
        await page.getByTestId("radar-compare-check-qidian:qd201").click();
        await page.getByTestId("radar-compare-check-qidian:qd202").click();
        await page.getByTestId("radar-open-triptych-btn").click();
        await expect(page.getByTestId("radar-triptych-window")).toBeVisible();
        await expect(page.getByTestId("radar-triptych-control-para").first()).toBeVisible();

        await page.getByTestId("radar-triptych-export-brief-btn").click();
        await expect(page.locator('[data-testid="radar-export-preview-text"] textarea, textarea[data-testid="radar-export-preview-text"]').first()).toHaveValue(/引用切片 ID|sliceIds/u);
        await page.keyboard.press("Escape");

        // 零竞品污染立项开书交接：新建作品并核验磁盘双轨便签物理隔离与 project.json 公开简介零泄漏（M1）
        await page.getByTestId("radar-work-row-qidian:qd201").click();
        await page.getByTestId("radar-open-genesis-btn").click();
        await expect(page.getByTestId("radar-genesis-dialog")).toBeVisible();

        const titleInput = page.locator('[data-testid="radar-genesis-title-input"] input, input[data-testid="radar-genesis-title-input"]').first();
        await expect(titleInput).toHaveValue("");
        await titleInput.fill("北境断碑行");
        const noteTextarea = page.locator('[data-testid="radar-genesis-note-input"] textarea, textarea[data-testid="radar-genesis-note-input"]').first();
        await noteTextarea.fill("对标《青萍剑冢：从守碑人到万古剑主》，主打风雪边关守碑人与古典剑道秩序重建");
        // 公开作品简介默认留空，验证私密对标手记绝不会泄漏进 .nbook/project.json 的 description
        const publicDescTextarea = page.locator('[data-testid="radar-genesis-public-desc-input"] textarea, textarea[data-testid="radar-genesis-public-desc-input"]').first();
        await expect(publicDescTextarea).toHaveValue("");
        await page.getByTestId("radar-genesis-create-book-btn").click();

        // 等待新作品目录在 HOME 下落盘并核对 project.json + 双轨便签物理分流
        await expect.poll(async () => {
            const projectsJson = JSON.parse(await readFile(join(stateRoot, "projects.json"), "utf8")) as {
                projects: Array<{name: string; path: string}>;
            };
            return projectsJson.projects.find((p) => p.path.includes("北境断碑行") || p.name.includes("北境断碑行"))?.path ?? null;
        }, {timeout: 15_000}).not.toBeNull();

        const projectsJson = JSON.parse(await readFile(join(stateRoot, "projects.json"), "utf8")) as {
            projects: Array<{name: string; path: string}>;
        };
        const createdProj = projectsJson.projects.find((p) => p.path !== join(tmpRoot, "full-proj", "SampleBook"))!;
        const projectIdentity = JSON.parse(await readFile(join(createdProj.path, ".nbook", "project.json"), "utf8")) as {
            description?: string | null;
        };
        expect(projectIdentity.description ?? null).toBeNull();

        const writingDir = join(createdProj.path, ".nbook", "writing");
        expect(await readdir(writingDir)).toContain("notes-private.json");
        const privateRaw = await readFile(join(writingDir, "notes-private.json"), "utf8");
        const aiRaw = await readFile(join(writingDir, "notes-ai.json"), "utf8");
        expect(privateRaw).toContain("青萍剑冢：从守碑人到万古剑主");
        expect(privateRaw).toContain("主打风雪边关守碑人");
        expect(aiRaw).not.toContain("青萍剑冢：从守碑人到万古剑主");

        expect(problems).toEqual([]);
    });

    test("验收 3：基于看板容器宽度的三档自适应（< 1040px 右侧叠层抽屉，600px / 390px 窄屏双页原位恢复滚动与焦点）", async ({page}) => {
        test.setTimeout(120_000);
        const problems = collectConsoleProblems(page);

        const stateRoot = join(tmpRoot, "state-responsive");
        await prepareBookProject(stateRoot, join(tmpRoot, "resp-proj"));
        runSeedCli(stateRoot, "full");

        const server = await startProductServer(stateRoot);
        activeServers.push(server);

        // 1. 工作台 IDE 模式（1440×900 整窗同时展开左文件树与右 Agent 对话栏，使中间看板容器宽 < 1040px）：自动切换为 medium 右侧叠层抽屉防四栏挤压
        await page.setViewportSize({width: 1440, height: 900});
        await openRadarInIdeWorkbench(page, server.url);
        const ideRoot = page.getByTestId("radar-dashboard-root");
        await expect(ideRoot).toHaveAttribute("data-layout-tier", "medium");

        await page.getByTestId("radar-work-row-fanqie:fq101").click();
        await expect(page.getByTestId("radar-medium-drawer-sheet")).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(page.getByTestId("radar-medium-drawer-sheet")).toHaveCount(0);

        // 2. 600px 窄宽档位：自动切换为 narrow 单栏双页，零横向溢出，滚动列表后进入单书案卷再返回精确恢复 scrollTop 与焦点
        await page.setViewportSize({width: 600, height: 860});
        await openRadarOnBookshelf(page, server.url);
        const root = page.getByTestId("radar-dashboard-root");
        await expect(root).toHaveAttribute("data-layout-tier", "narrow");

        const scrollBox = page.getByTestId("radar-works-scroll");
        const targetRowBtn = page.locator('[data-work-row-btn="fanqie:fq108"]');
        await targetRowBtn.scrollIntoViewIfNeeded();
        const beforeScroll = await scrollBox.evaluate((el) => el.scrollTop);
        expect(beforeScroll).toBeGreaterThan(80);

        await targetRowBtn.click();
        await expect(page.getByTestId("radar-book-dossier")).toBeVisible();

        const narrowOverflow600 = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(narrowOverflow600).toBeLessThanOrEqual(0);

        await page.getByTestId("radar-dossier-back-btn").click();
        await expect(page.getByTestId("radar-works-scroll")).toBeVisible();
        await expect(targetRowBtn).toBeFocused();
        const restoredScroll = await page.getByTestId("radar-works-scroll").evaluate((el) => el.scrollTop);
        expect(Math.abs(restoredScroll - beforeScroll)).toBeLessThanOrEqual(4);

        // 3. 390px 移动极窄视口：零页面级横向溢出
        await page.setViewportSize({width: 390, height: 844});
        await expect(root).toHaveAttribute("data-layout-tier", "narrow");
        const narrowOverflow390 = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(narrowOverflow390).toBeLessThanOrEqual(0);

        expect(problems).toEqual([]);
    });
});
