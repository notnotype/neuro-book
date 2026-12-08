/**
 * 资源管理器在真实 Chrome 中的验收（docs/specs/workbench/files-explorer.md 验收 1–4、10、14–16）：生产构建的
 * 后端与前端，项目 `book` 先按 runtime/projects.md 的格式登记好，文件在真实目录里。Storage、项目子进程、文件监视都是
 * 真的；重新加载同一页面是同一个客户端，用来看偏好与展开记录的恢复。
 */

import {spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {lstat, mkdir, readdir, readFile, rm, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {localModelSettings} from "nbook/plugins/agent/testing/endpoint";

import {approveWrites, chatInput, endpointControl, newAgentSession, openConversationAt, sendMessage, sessionIdsIn} from "./agent-chat";
import {PACKAGE_ROOT, startProbeServer, startProductServer, track} from "./fixtures";
import type {ProbeServer, ProcessHandle, ProductServer} from "./fixtures";

const MANIFEST = `<?xml version="1.0" encoding="UTF-8"?>
<content>
  <item name="alice" title="爱丽丝"/>
  <item name="bob" title="鲍勃"/>
</content>
`;

const ORDER = `<?xml version="1.0" encoding="UTF-8"?>
<content>
  <item name="x"/>
  <item name="y"/>
  <item name="z"/>
</content>
`;

/** 大目录的文件数：远多于一屏，看虚拟滚动与焦点行。 */
const PLACE = `<?xml version="1.0" encoding="UTF-8"?>
<content>
  <item name="p1">
    <item name="k1.md"/>
    <item name="k2.md"/>
  </item>
  <item name="p2.md"/>
  <item name="p3.md"/>
</content>
`;

const MANY = 400;

let tmp = "";
let projectDir = "";
let stateDir = "";
let server: ProductServer;

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "files-explorer");
    projectDir = join(tmp, "Book");
    const stateRoot = join(tmp, "state");
    stateDir = stateRoot;
    const id = randomUUID();
    const files: Record<string, string> = {
        ".nbook/project.json": JSON.stringify({schema: 1, id}),
        "lore.content/content.xml": MANIFEST,
        "lore.content/alice/notes.md": "A",
        "lore.content/bob/index.md": "BOB",
        "lore.content/stray.md": "S",
        "ops/keep.md": "K",
        "ops/doomed.md": "D",
        "ops/old.md": "O",
        "plain/index.md": "PI",
        "story.binder/binder.xml": "<binder/>",
        "story.binder/ch1.md": "C1",
        "aaa-prefix.binder/binder.xml": "<binder/>",
        ...Object.fromEntries(Array.from({length: MANY}, (_, index) => [`aaa-prefix.binder/${String(index).padStart(5, "0")}.md`, "前置行"])),
        "manuscripts.binder/binder.xml": "<binder/>",
        ...Object.fromEntries(Array.from({length: 120}, (_, index) => [`manuscripts.binder/${String(index).padStart(5, "0")}-章节.md`, `第 ${String(index)} 章`])),
        "plain/a.md": "PA",
        "moves/m1.md": "M1",
        "moves/m2.md": "M2",
        "moves/into/i.md": "I",
        "moves/keep/k.md": "K2",
        "drags/d1.md": "D1",
        "drags/d2.md": "D2",
        "drags/shut/s.md": "S",
        "drags/folder/f.md": "F",
        "卷/第二卷/a.md": "A2",
        "卷/第一卷/a.md": "A1",
        "卷/第十二章.md": "12",
        "卷/第三章.md": "3",
        "order.content/content.xml": ORDER,
        "order.content/x/index.md": "X",
        "order.content/y/index.md": "Y",
        "order.content/z/index.md": "Z",
        "r4/place.content/content.xml": PLACE,
        "r4/place.content/p1/index.md": "P1",
        "r4/place.content/p1/k1.md": "K1",
        "r4/place.content/p1/k2.md": "K2",
        "r4/place.content/p2.md": "P2",
        "r4/place.content/p3.md": "P3",
        "r4/loose/w.md": "W",
        "r4/anim/open/o.md": "O",
        "r4/anim/box/b.md": "B",
        "r4/anim/a1.md": "A1",
        "r4/anim/a2.md": "A2",
        "r4/anim/a3.md": "A3",
        "r4/anim/a4.md": "A4",
        ...Object.fromEntries(Array.from({length: MANY}, (_, index) => [`big/file-${String(index).padStart(4, "0")}.md`, String(index)])),
    };
    for (const [path, text] of Object.entries(files)) {
        await mkdir(dirname(join(projectDir, path)), {recursive: true});
        await writeFile(join(projectDir, path), text);
    }
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "user", "notes.md"), "U");
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: projectDir}]}));
    server = await startProductServer(stateRoot);
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const tree = (page: Page) => page.getByRole("tree", {name: "文件"});
/** 编辑组的头（标签条与标题动作）在工作台的外框里，与正文（`[data-editor-group]`）是两个根，按组 id 对上。 */
const headOf = async (group: Locator): Promise<Locator> => group.page().locator(`[data-editor-group-head="${(await group.getAttribute("data-editor-group")) ?? ""}"]`);
const item = (page: Page, address: string) => page.locator(`[data-explorer-row="${address}"]`);

const WIDE_SIDEBAR = 400;

/** 资源管理器那一节的头：侧栏是“项目”容器的会话、资源管理器两个分节（docs/specs/ui/workbench-layout.md 输出 4、40），分节的 id 是布局起的。 */
const explorerHead = (page: Page) => page.locator("[data-panel-head]:has([data-panel-tab=\"view:nbook.explorer\"])");

/** 资源管理器所在分节的叶：内容项上写着它所在的叶。 */
async function explorerLeaf(page: Page): Promise<Locator> {
    const id = await page.locator("[data-content=\"view:nbook.explorer\"]").getAttribute("data-content-leaf");
    if (id === null) throw new Error("资源管理器不在任何面板里");
    return page.locator(`[data-leaf="${id}"]`);
}

async function open(page: Page, bound = true): Promise<void> {
    // 没有项目的 `/` 是书架页；外壳（含资源管理器）在 `/workbench`。
    await page.goto(new URL(bound ? "/?project=book" : "/workbench", server.url).href);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await expect(tree(page)).toBeVisible();
    // 标题动作放不下的收进“⋯”（ui/workbench-layout.md 输出 20）。这里测的是动作本身，把侧栏拉到五个都放得下。
    const sidebar = await (await explorerLeaf(page)).boundingBox();
    if (sidebar !== null && sidebar.width < WIDE_SIDEBAR) {
        const edge = {x: sidebar.x + sidebar.width, y: sidebar.y + 100};
        await page.mouse.move(edge.x, edge.y);
        await page.mouse.down();
        await page.mouse.move(edge.x + WIDE_SIDEBAR - sidebar.width, edge.y, {steps: 3});
        await page.mouse.up();
        await expect(explorerHead(page).locator("[data-title-action]")).toHaveCount(5);
    }
}

/**
 * 沿用 sevenfate 的 PR #271 逐帧量子树与相邻行的判据；同时覆盖虚拟窗口只渲染部分子项的长目录。
 * 裁剪后的矩形才是实际绘制范围，退场节点在 DOM 里仍参与检查。
 */
async function sampleFolderMotion(page: Page, folder: string) {
    return page.evaluateHandle((folder) => {
        const tree = document.querySelector<HTMLElement>("[data-tree]")!;
        const samples: Array<{overlap: number; pair: string[]; fading: boolean; children: number; scrollTop: number}> = [];
        let request: number;
        function sample(): void {
            const viewport = tree.getBoundingClientRect();
            const boxes = [...tree.querySelectorAll<HTMLElement>("[data-tree-row]")].flatMap((element) => {
                const style = getComputedStyle(element);
                const opacity = Number(style.opacity);
                if (opacity <= 0 || style.visibility === "hidden") return [];
                const box = element.getBoundingClientRect();
                const [insetTop = 0, , insetBottom = insetTop] = style.clipPath.startsWith("inset(")
                    ? style.clipPath.slice(6, -1).split(" ").map(Number.parseFloat)
                    : [];
                const top = Math.max(viewport.top, box.top + Math.max(0, insetTop));
                const bottom = Math.min(viewport.bottom, box.bottom - Math.max(0, insetBottom));
                return top < bottom ? [{id: element.dataset.treeRow!, top, bottom, opacity}] : [];
            });
            const children = boxes.filter((box) => box.id.startsWith(folder + "/"));
            let overlap = 0;
            let pair: string[] = [];
            for (let index = 0; index < boxes.length; index += 1) {
                const child = boxes[index]!;
                for (const neighbor of boxes.slice(index + 1)) {
                    if (!child.id.startsWith(folder + "/") && !neighbor.id.startsWith(folder + "/")) continue;
                    const distance = Math.min(child.bottom, neighbor.bottom) - Math.max(child.top, neighbor.top);
                    if (distance > overlap) {
                        overlap = distance;
                        pair = [child.id, neighbor.id];
                    }
                }
            }
            samples.push({overlap, pair, fading: children.some((child) => child.opacity < 1), children: children.length, scrollTop: tree.scrollTop});
            request = requestAnimationFrame(sample);
        }
        request = requestAnimationFrame(sample);
        return {stop: () => {cancelAnimationFrame(request); return samples;}};
    }, folder);
}

test("项目根是作品名、标题行五个动作；目录开合子项不盖相邻行，已滚动长活页夹同样成立；鼠标与键盘焦点线、减少动态（验收 18、19）", async ({page}, testInfo) => {
    await page.emulateMedia({reducedMotion: "no-preference"});
    await open(page);
    // 作品没有书名：项目根显示目录原名。
    await expect(item(page, "project://").locator("[data-explorer-label]")).toHaveText("Book");
    const actions = explorerHead(page).locator("[data-title-action]");
    await expect(actions).toHaveCount(5);
    for (const box of await actions.evaluateAll((buttons) => buttons.map((button) => [button.getBoundingClientRect().width, button.getBoundingClientRect().height]))) expect(box).toEqual([24, 24]);
    await expect(page.locator("[data-explorer-view] [role=toolbar]")).toHaveCount(0);

    // 记下树上展开标记的开关与进场的行。
    const record = () => page.evaluate(() => {
        const log: string[] = [];
        (window as unknown as {__expanding: string[]}).__expanding = log;
        const treeElement = document.querySelector("[data-tree]")!;
        new MutationObserver((records) => {
            for (const changed of records) {
                const target = changed.target as Element;
                if (changed.attributeName === "data-motion") log.push(target.hasAttribute("data-motion") ? "on" : "off");
                else if (target.classList.contains("nb-virtual-tree-row-enter-active") && !log.includes("enter")) log.push("enter");
            }
        }).observe(treeElement, {subtree: true, attributes: true, attributeFilter: ["data-motion", "class"]});
    });
    const log = () => page.evaluate(() => (window as unknown as {__expanding: string[]}).__expanding);
    await record();
    await item(page, "project://ops").click();
    await expect(item(page, "project://ops/keep.md")).toBeVisible();
    // 标记与进场的行在同一次渲染里出现，记录里谁先谁后不定；最后撤掉标记。
    await expect.poll(log).toEqual(expect.arrayContaining(["on", "enter", "off"]));
    expect((await log()).at(-1)).toBe("off");

    const active = () => page.evaluate(() => getComputedStyle(document.querySelector(".explorer-row[data-active=\"true\"]")!).boxShadow);
    await item(page, "project://ops/keep.md").click();
    expect(await active()).toBe("none");
    await page.keyboard.press("ArrowDown");
    await expect.poll(active).toMatch(/0px 0px 0px 1\.5px inset$/u);
    await item(page, "project://ops").click();
    await expect(item(page, "project://ops/keep.md")).toHaveCount(0);

    // 短目录有相邻行一起让位；长活页夹只挂载视口与余量内的章节，目录行已经离开列表顶部。
    const motions = [];
    for (const folder of ["project://ops", "project://manuscripts.binder"]) {
        if (folder.endsWith(".binder")) {
            await item(page, "project://aaa-prefix.binder").click();
            await expect(item(page, "project://aaa-prefix.binder/00000.md")).toBeVisible();
            // 先等前置目录让位完成，再按终点位置滚动；动画中的旧行不能作 scrollIntoView 的目标。
            await expect(tree(page)).not.toHaveAttribute("data-motion");
            await tree(page).evaluate((element) => {element.scrollTop = element.scrollHeight;});
            await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
            await expect(item(page, folder)).toBeVisible();
            await item(page, folder).evaluate((element) => element.scrollIntoView({block: "center"}));
            await expect(item(page, folder)).toBeInViewport();
            await expect.poll(() => tree(page).evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
            await expect(tree(page)).not.toHaveAttribute("data-motion");
        }
        for (const opening of [true, false]) {
            const frames = await sampleFolderMotion(page, folder);
            await item(page, folder).locator("[data-explorer-twisty]").click();
            await expect(item(page, folder)).toHaveAttribute("aria-expanded", String(opening));
            await expect(tree(page)).not.toHaveAttribute("data-motion");
            const samples = await frames.evaluate(({stop}) => stop());
            await frames.dispose();
            motions.push({folder, opening, samples});
            console.log(JSON.stringify({folder, opening, frames: samples.length, overlapFrames: samples.filter((sample) => sample.overlap > 0.5).length, maxOverlap: Math.max(...samples.map((sample) => sample.overlap)), fadingFrames: samples.filter((sample) => sample.fading).length, minScrollTop: Math.min(...samples.map((sample) => sample.scrollTop))}));
        }
    }
    await testInfo.attach("folder-motion.json", {body: JSON.stringify(motions, null, 2), contentType: "application/json"});
    for (const {folder, opening, samples} of motions) {
        expect(samples.some((sample) => sample.fading), `${folder} ${String(opening)} 保留淡入淡出`).toBe(true);
        expect(samples.filter((sample) => sample.overlap > 0.5), `${folder} ${String(opening)} 子项与相邻行不重叠`).toEqual([]);
        if (folder.endsWith(".binder")) expect(samples.every((sample) => sample.scrollTop > 0), "长活页夹的每个采样帧都已滚动").toBe(true);
    }

    const binder = "project://manuscripts.binder";
    const chapter = item(page, binder + "/00000-章节.md");
    // 动画没有结束就反向，再次展开的章节不能沿用退场节点的 inert 或 hidden。
    const reversing = await sampleFolderMotion(page, binder);
    for (const opening of [true, false, true]) {
        await item(page, binder).locator("[data-explorer-twisty]").evaluate((element) => (element as HTMLElement).click());
        await expect(item(page, binder)).toHaveAttribute("aria-expanded", String(opening));
        await expect(tree(page)).toHaveAttribute("data-folder-motion");
    }
    await expect(tree(page)).not.toHaveAttribute("data-motion");
    const reversingSamples = await reversing.evaluate(({stop}) => stop());
    await reversing.dispose();
    await testInfo.attach("folder-reverse-motion.json", {body: JSON.stringify(reversingSamples, null, 2), contentType: "application/json"});
    console.log(JSON.stringify({folder: binder, reversing: true, frames: reversingSamples.length, overlapFrames: reversingSamples.filter((sample) => sample.overlap > 0.5).length, maxOverlap: Math.max(...reversingSamples.map((sample) => sample.overlap))}));
    expect(reversingSamples.filter((sample) => sample.overlap > 0.5), "快速开合不叠字").toEqual([]);
    await expect(chapter).toBeVisible();
    expect(await chapter.evaluate((element) => (element as HTMLElement).inert)).toBe(false);
    await chapter.click();
    await expect(chapter).toHaveAttribute("aria-selected", "true");
    await item(page, binder).locator("[data-explorer-twisty]").click();
    await expect(tree(page)).not.toHaveAttribute("data-motion");

    // 动画中滚动会换掉虚拟窗口的一批行，新进入的行不能与旧动画中的行叠在一起。
    const scrolling = await sampleFolderMotion(page, binder);
    await item(page, binder).locator("[data-explorer-twisty]").click();
    await expect(tree(page)).toHaveAttribute("data-folder-motion");
    await tree(page).evaluate((element) => {element.scrollTop += 100;});
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const scrollingMotion = await tree(page).getAttribute("data-folder-motion");
    const scrollingSamples = await scrolling.evaluate(({stop}) => stop());
    await scrolling.dispose();
    await testInfo.attach("folder-scroll-motion.json", {body: JSON.stringify(scrollingSamples, null, 2), contentType: "application/json"});
    console.log(JSON.stringify({folder: binder, scrolling: true, frames: scrollingSamples.length, overlapFrames: scrollingSamples.filter((sample) => sample.overlap > 0.5).length, maxOverlap: Math.max(...scrollingSamples.map((sample) => sample.overlap))}));
    expect(scrollingSamples.filter((sample) => sample.overlap > 0.5), "动画中滚动不叠字").toEqual([]);
    expect(scrollingMotion, "滚动改变虚拟窗口后终止旧动画").toBeNull();

    await page.emulateMedia({reducedMotion: "reduce"});
    await tree(page).evaluate((element) => {element.scrollTop = element.scrollHeight;});
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await expect(item(page, "project://ops")).toBeVisible();
    await item(page, "project://ops").evaluate((element) => element.scrollIntoView({block: "center"}));
    await record();
    await item(page, "project://ops").click();
    await expect(item(page, "project://ops/keep.md")).toBeVisible();
    await item(page, "project://ops").click();
    await expect(item(page, "project://ops/keep.md")).toHaveCount(0);
    expect(await log()).not.toContain("on");
});

test("手机活动栏可以打开被收起的资源管理器和 Agent，关闭侧栏后焦点回到正文", async ({page}, info) => {
    await page.setViewportSize({width: 390, height: 844});
    await page.goto(new URL("/?project=book", server.url).href);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    const entry = page.locator('[data-tool-view="nbook.explorer"]');
    await entry.click();
    await expect(entry).toHaveAttribute("aria-pressed", "true");
    await item(page, "project://plain").click();
    await item(page, "project://plain/a.md").click();
    const prose = page.locator("[data-editor-group-active] [data-editor-prose]:visible");
    await expect(prose).toHaveText("PA");
    await expect(entry).toHaveAttribute("aria-pressed", "false");
    await entry.click();
    const back = page.getByRole("button", {name: "返回正文", exact: true});
    await expect(back).toBeInViewport();
    await page.screenshot({path: info.outputPath("mobile-explorer.png")});
    await back.click();
    await expect(entry).toHaveAttribute("aria-pressed", "false");
    await expect(prose).toBeInViewport();
    await expect(prose).toBeFocused();

    const agent = page.locator('[data-tool-view="nbook.agent.conversation"]');
    const conversation = page.locator('[data-content="view:nbook.agent.conversation"]');
    await agent.click();
    await expect(conversation).toBeInViewport();
    await back.click();
    await expect(agent).toHaveAttribute("aria-pressed", "false");
    await expect(prose).toBeFocused();
    await agent.click();
    await expect(conversation).toBeInViewport();
    await agent.click();
    await expect(agent).toHaveAttribute("aria-pressed", "false");
    await expect(prose).toBeFocused();
});

test("三类文件夹按呈现规则显示；点普通目录展开、点文件在编辑器里以预览打开；用户资产根默认折叠", async ({page}) => {
    await open(page);
    await expect(item(page, "project://lore.content")).toBeVisible();
    await expect(item(page, "user://")).toHaveAttribute("aria-expanded", "false");
    await item(page, "project://lore.content").click();
    await expect(item(page, "project://lore.content/alice")).toContainText("爱丽丝");
    await expect(item(page, "project://lore.content/alice")).toHaveAttribute("aria-description", /无正文/u);
    await expect(item(page, "project://lore.content/bob")).toContainText("鲍勃");
    await expect(item(page, "project://lore.content/content.xml")).toHaveCount(0);
    await expect(item(page, "project://story.binder")).toHaveAttribute("aria-description", /需要剧情插件/u);
    await item(page, "project://plain").click();
    await expect(item(page, "project://plain/index.md")).toBeVisible();
    await item(page, "project://plain/a.md").click();
    await expect(item(page, "project://plain/a.md")).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("[data-editor-tab][data-editor-tab-preview] [data-editor-tab-label]")).toHaveText("a.md");
    await expect(page.locator("[data-explorer-feedback]")).toHaveCount(0);
});

test("显示清单文件与展开记录：重新加载后恢复；收起再展开不丢", async ({page}) => {
    await open(page);
    await item(page, "project://lore.content").click();
    await expect(item(page, "project://lore.content/alice")).toBeVisible();
    await page.locator("[data-title-action=\"nbook.files.toggle-manifests\"]").click();
    await expect(item(page, "project://lore.content/content.xml")).toBeVisible();
    await expect(page.locator("[data-title-action=\"nbook.files.toggle-manifests\"]")).toHaveAttribute("aria-pressed", "true");
    await item(page, "user://").click();
    await expect(item(page, "user://notes.md")).toBeVisible();

    await page.reload();
    await expect(tree(page)).toBeVisible();
    await expect(item(page, "project://lore.content/content.xml")).toBeVisible();
    await expect(item(page, "user://notes.md")).toBeVisible();
    await expect(page.locator("[data-title-action=\"nbook.files.toggle-manifests\"]")).toHaveAttribute("aria-pressed", "true");

    // 恢复原状，后面的用例不受影响。
    await page.locator("[data-title-action=\"nbook.files.toggle-manifests\"]").click();
    await page.locator("[data-title-action=\"nbook.files.collapse-all\"]").click();
    await expect(item(page, "project://lore.content/alice")).toHaveCount(0);
    await item(page, "user://").click();
    await expect(item(page, "user://notes.md")).toHaveCount(0);
});

test("大目录：只渲染视口附近的行；键盘走到末尾，焦点行滚入视口，aria-activedescendant 指向它", async ({page}) => {
    await open(page);
    await item(page, "project://big").click();
    await expect(item(page, "project://big/file-0000.md")).toBeVisible();
    expect(await page.locator("[data-explorer-row^=\"project://big/\"]").count()).toBeLessThan(120);
    await item(page, "project://big/file-0000.md").click();
    await expect(tree(page)).toBeFocused();
    await page.keyboard.press("End");
    await expect(item(page, "user://")).toBeInViewport();
    // 大目录之后还有几个同层目录与挂载方案的几个根（个数随方案表变）：往上走到最后一个文件为止。
    const lastFile = `project://big/file-${String(MANY - 1).padStart(4, "0")}.md`;
    for (let step = 0; step < 40 && await item(page, lastFile).getAttribute("aria-selected") !== "true"; step += 1) await page.keyboard.press("ArrowUp");
    await expect(item(page, lastFile)).toBeInViewport();
    await expect(item(page, lastFile)).toHaveAttribute("aria-selected", "true");
    const active = await tree(page).getAttribute("aria-activedescendant");
    expect(await page.evaluate((id) => document.getElementById(id ?? "")?.getAttribute("data-explorer-row"), active)).toBe(lastFile);
    expect(await item(page, "project://big/file-0000.md").count()).toBe(0);
    await page.keyboard.press("Home");
    await expect(item(page, "project://")).toBeInViewport();

    // 焦点在顶上，滚到中段；外部在前面插入一项：阅读位置不动，不被拉回焦点行。
    await item(page, "project://big/file-0000.md").click();
    // 第 200 个文件滚到视口中间：大目录前面只有一两行，按行高算，不写死像素（树的高度随侧栏里的分节变）。
    await tree(page).evaluate((element) => {
        const row = element.querySelector<HTMLElement>("[data-explorer-row]")!;
        element.scrollTop = 202 * row.getBoundingClientRect().height - element.clientHeight / 2;
    });
    const middle = item(page, "project://big/file-0200.md");
    await expect(middle).toBeInViewport();
    const before = (await middle.boundingBox())?.y;
    await writeFile(join(projectDir, "big", "000-inserted.md"), "I");
    await expect(item(page, "project://big/file-0200.md")).toHaveAttribute("aria-setsize", String(MANY + 1));
    await expect(middle).toBeInViewport();
    const after = (await middle.boundingBox())?.y;
    expect(Math.abs((after ?? 0) - (before ?? 0))).toBeLessThan(2);
    await rm(join(projectDir, "big", "000-inserted.md"));
    await expect(item(page, "project://big/file-0200.md")).toHaveAttribute("aria-setsize", String(MANY));

    // 主题改了行高（--control-h-sm）：阅读位置停在同一资源上，不按旧的像素位置漂到别的行。
    const anchorTop = async (): Promise<number> => ((await middle.boundingBox())?.y ?? 0) - ((await tree(page).boundingBox())?.y ?? 0);
    const anchored = await anchorTop();
    const height = (await middle.boundingBox())?.height ?? 0;
    await page.evaluate(() => document.documentElement.style.setProperty("--control-h-sm", "40px"));
    await expect.poll(async () => (await middle.boundingBox())?.height).toBe(40);
    await expect.poll(async () => Math.abs(await anchorTop() - anchored * (40 / height))).toBeLessThan(1.5);
    await page.evaluate(() => document.documentElement.style.removeProperty("--control-h-sm"));
    await expect.poll(async () => (await middle.boundingBox())?.height).toBe(height);
    await expect.poll(async () => Math.abs(await anchorTop() - anchored)).toBeLessThan(1.5);

    // 视口下面、已经渲染出来的行：先把它滚进来再双击（自动化测试点行之前就这样做，滚动事件下一帧才到），打开的就是这一行，树不被滚回旧位置。
    await tree(page).evaluate((element) => {
        element.scrollTop = 0;
    });
    // 窗口跟上滚动位置以后再找：中段的行卸载了，剩下的才是这个位置上渲染的行。
    await expect(middle).toHaveCount(0);
    for (let round = 0; round < 3; round += 1) {
        const below = await tree(page).evaluate((element) => {
            const bottom = element.getBoundingClientRect().bottom;
            return [...element.querySelectorAll<HTMLElement>("[data-explorer-row^=\"project://big/\"]")].find((row) => row.getBoundingClientRect().top >= bottom)?.dataset.explorerRow ?? null;
        });
        if (below === null) throw new Error("视口下面没有渲染出来的行");
        await item(page, below).dblclick();
        await expect(page.locator("[data-editor-tab][aria-selected=\"true\"]")).toHaveAttribute("title", below);
    }

    await page.locator("[data-title-action=\"nbook.files.collapse-all\"]").click();
    await expect(item(page, "project://big/file-0000.md")).toHaveCount(0);
});

test("命令面板执行资源管理器的命令：全部收起", async ({page}) => {
    await open(page);
    if (await item(page, "project://ops").getAttribute("aria-expanded") !== "true") await item(page, "project://ops").click();
    await expect(item(page, "project://ops/keep.md")).toBeVisible();
    await page.keyboard.press("Control+Shift+P");
    const palette = page.getByRole("combobox", {name: "输入命令，或输入 : 跳到某一行"});
    await expect(palette).toBeFocused();
    await page.keyboard.type("全部收起");
    await expect(page.getByRole("option").filter({hasText: "全部收起"})).toHaveCount(1);
    await page.keyboard.press("Enter");
    await expect(item(page, "project://ops/keep.md")).toHaveCount(0);
    await expect(item(page, "project://")).toHaveAttribute("aria-expanded", "true");
});

test("外部新建的文件出现在已展开的目录里", async ({page}) => {
    await open(page);
    await item(page, "project://plain").click();
    await expect(item(page, "project://plain/a.md")).toBeVisible();
    await writeFile(join(projectDir, "plain", "external.md"), "E");
    await expect(item(page, "project://plain/external.md")).toBeVisible();
    await item(page, "project://plain").click();
});

test("没有绑定项目：提示“尚未打开项目”，用户资产照常浏览", async ({page}) => {
    await open(page, false);
    await expect(page.locator("[data-explorer-unbound]")).toContainText("尚未打开项目");
    await expect(item(page, "project://")).toContainText("尚未打开项目");
    await item(page, "user://").click();
    await expect(item(page, "user://notes.md")).toBeVisible();
    await item(page, "user://").click();
});

const exists = (path: string): Promise<boolean> => lstat(path).then(() => true, () => false);

/**
 * 页面经窗口的 RPC 套接字发给 Files 的写请求（方法名），在打开页面之前挂上。“没有写入”看它而不只看字节：同字节的
 * 写回也换了文件身份、发了事件。断言前先等屏障（`barrier`），让之前发出的请求都已记下。
 */
function recordWrites(page: Page): string[] {
    const writes: string[] = [];
    page.on("websocket", (socket) => socket.on("framesent", (frame) => {
        if (typeof frame.payload !== "string" || !frame.payload.includes("\"type\":\"request\"")) return;
        const parsed = JSON.parse(frame.payload) as {type?: string; effect?: string; contract?: string; method?: string};
        if (parsed.type === "request" && parsed.effect === "write" && parsed.contract?.startsWith("nbook.files/") === true) writes.push(parsed.method ?? "");
    }));
    return writes;
}
const manifest = (): Promise<string> => readFile(join(projectDir, "lore.content", "content.xml"), "utf8");
const focused = (page: Page) => page.locator(":focus");

/** 点一下选中一行（文件与内容节点不展开），焦点随之到树上；之后只用键盘。 */
async function pick(page: Page, address: string): Promise<void> {
    await item(page, address).click();
    await expect(item(page, address)).toHaveAttribute("aria-selected", "true");
    await expect(tree(page)).toBeFocused();
}

/** 用键盘打开焦点行的右键菜单，用方向键走到 `label` 那一项再按 Enter。 */
async function menuByKeyboard(page: Page, label: string): Promise<void> {
    await page.keyboard.press("Shift+F10");
    // 只看右键菜单里的项：标题栏的应用菜单组标题也是 menuitem。
    await expect(page.getByRole("menu").getByRole("menuitem").first()).toBeFocused();
    for (let step = 0; step < 12; step += 1) {
        if ((await focused(page).textContent())?.includes(label) === true) break;
        await page.keyboard.press("ArrowDown");
    }
    await expect(focused(page)).toContainText(label);
    await page.keyboard.press("Enter");
}

test("只用键盘：创建内容、修改展示名、加入清单、上移，都只做该做的写入", async ({page}) => {
    await open(page);
    if (await item(page, "project://lore.content").getAttribute("aria-expanded") !== "true") await item(page, "project://lore.content").click();
    await expect(item(page, "project://lore.content/alice")).toBeVisible();

    await pick(page, "project://lore.content/alice");
    await menuByKeyboard(page, "创建内容");
    await expect.poll(() => exists(join(projectDir, "lore.content", "alice", "index.md"))).toBe(true);
    await expect(item(page, "project://lore.content/alice")).not.toHaveAttribute("aria-description", /无正文/u);

    await menuByKeyboard(page, "修改展示名与图标");
    const title = page.getByRole("dialog").locator("[data-explorer-display-title] input, input[data-explorer-display-title]").first();
    await expect(title).toBeFocused();
    await page.keyboard.press("Control+A");
    await page.keyboard.type("艾丽斯");
    for (let step = 0; step < 6 && !((await focused(page).textContent())?.includes("保存") ?? false); step += 1) await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect.poll(manifest).toContain('title="艾丽斯"');
    await expect(item(page, "project://lore.content/alice")).toContainText("艾丽斯");

    await pick(page, "project://lore.content/stray.md");
    await menuByKeyboard(page, "加入清单");
    await expect.poll(manifest).toContain('name="stray.md"');
    await expect(item(page, "project://lore.content/stray.md")).not.toHaveAttribute("aria-description", /未列入/u);

    await page.keyboard.press("Alt+ArrowUp");
    await expect.poll(async () => [...(await manifest()).matchAll(/name="([^"]+)"/gu)].map((match) => match[1])).toEqual(["alice", "stray.md", "bob"]);
    await expect(tree(page)).toBeFocused();
});

test("只用键盘：F2 改名（Escape 取消不写）、Delete 删除（确认框默认在取消上，删除后焦点回到树）", async ({page}) => {
    const sent = recordWrites(page);
    await open(page);
    if (await item(page, "project://ops").getAttribute("aria-expanded") !== "true") await item(page, "project://ops").click();
    await expect(item(page, "project://ops/old.md")).toBeVisible();

    await pick(page, "project://ops/old.md");
    await page.keyboard.press("F2");
    const input = page.locator("[data-explorer-edit] input");
    await expect(input).toBeFocused();
    // 输入框里的 Delete 与剪切快捷键属于输入框：不删文件，也不改文件剪贴板。
    await page.keyboard.press("Delete");
    await page.keyboard.press("Control+X");
    await page.keyboard.press("Escape");
    await expect(input).toHaveCount(0);
    await expect(tree(page)).toBeFocused();
    await barrier(page, "ops");
    expect(sent).toEqual([]);
    expect(await readFile(join(projectDir, "ops", "old.md"), "utf8")).toBe("O");
    await item(page, "project://ops").click({button: "right"});
    await expect(page.getByRole("menuitem", {name: /粘贴/u})).toBeDisabled();
    await page.keyboard.press("Escape");
    await pick(page, "project://ops/old.md");

    await page.keyboard.press("F2");
    await expect(input).toBeFocused();
    await page.keyboard.press("Control+A");
    await page.keyboard.type("new.md");
    await page.keyboard.press("Enter");
    await expect.poll(() => exists(join(projectDir, "ops", "new.md"))).toBe(true);
    await expect(item(page, "project://ops/new.md")).toHaveAttribute("aria-selected", "true");
    await expect(tree(page)).toBeFocused();

    await pick(page, "project://ops/doomed.md");
    await page.keyboard.press("Delete");
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("project://ops/doomed.md");
    await expect(dialog.getByRole("button", {name: "取消"})).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("button", {name: "删除"})).toBeFocused();
    await page.keyboard.press("Enter");
    await expect.poll(() => exists(join(projectDir, "ops", "doomed.md"))).toBe(false);
    await expect(tree(page)).toBeFocused();
    expect(await readFile(join(projectDir, "ops", "keep.md"), "utf8")).toBe("K");
    // 记录器确实看得到写请求：前面的“没有写入”不是空断言。
    expect(sent).toEqual(["rename", "delete"]);
});

test("工具栏新建（验收 29）：输入行出现在选中的目录里、输入框收在行里，Enter 后排他新建空文件并选中它", async ({page}) => {
    await open(page);
    if (await item(page, "project://ops").getAttribute("aria-expanded") !== "true") await item(page, "project://ops").click();
    await pick(page, "project://ops/keep.md");
    await page.locator("[data-title-action=\"nbook.files.new-file\"]").click();
    const input = page.locator("[data-explorer-edit] input");
    await expect(input).toBeFocused();
    await page.keyboard.type("keep.md");
    await page.keyboard.press("Enter");
    await expect(page.locator("[data-explorer-input-error]")).toContainText("已存在同名项");
    expect(await readFile(join(projectDir, "ops", "keep.md"), "utf8")).toBe("K");
    // 输入框收在行里（比行矮、没有外扩光环），原因贴在输入框正下方、左右与它对齐（验收 29）。
    const looks = await page.locator("[data-explorer-edit]").evaluate((edit) => {
        const field = edit.querySelector("input")!;
        const error = edit.querySelector("[data-explorer-input-error]")!;
        const row = edit.getBoundingClientRect();
        const box = field.getBoundingClientRect();
        const note = error.getBoundingClientRect();
        return {rowHeight: row.height, boxHeight: box.height, shadow: getComputedStyle(field).boxShadow, gapTop: note.top - box.bottom, left: note.left - box.left, right: note.right - box.right};
    });
    expect(looks.boxHeight).toBeLessThan(looks.rowHeight);
    expect(looks.shadow).toBe("none");
    expect(Math.abs(looks.gapTop)).toBeLessThanOrEqual(1);
    expect(Math.abs(looks.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(looks.right)).toBeLessThanOrEqual(1);
    await page.keyboard.press("Control+A");
    await page.keyboard.type("fresh.md");
    await page.keyboard.press("Enter");
    await expect.poll(() => exists(join(projectDir, "ops", "fresh.md"))).toBe(true);
    expect(await readFile(join(projectDir, "ops", "fresh.md"), "utf8")).toBe("");
    await expect(item(page, "project://ops/fresh.md")).toHaveAttribute("aria-selected", "true");
    await item(page, "project://ops").click();
});

const center = async (page: Page, address: string): Promise<{x: number; y: number}> => {
    const box = await item(page, address).boundingBox();
    if (box === null) throw new Error(`${address} 不在页面上`);
    return {x: box.x + box.width / 2, y: box.y + box.height / 2};
};

/** 在一行上按下并越过拖动门槛，停在另一行的 `offset`（相对行高的比例）处，不松手。 */
async function dragOver(page: Page, from: string, to: string, offset = 0.5): Promise<void> {
    // 刚展开的目录里行还在滑动：先等动画走完再量位置，否则按下时指针下面已经换成别的行。
    await expect(page.locator("[data-tree]")).not.toHaveAttribute("data-motion");
    const start = await center(page, from);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x, start.y + 8, {steps: 2});
    const box = await item(page, to).boundingBox();
    if (box === null) throw new Error(`${to} 不在页面上`);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * offset, {steps: 6});
}

const order = async (): Promise<string[]> => [...(await readFile(join(projectDir, "order.content", "content.xml"), "utf8")).matchAll(/name="([^"]+)"/gu)].map((match) => match[1] as string);

/** 写一个屏障文件并等它出现在树上：在它之前发出的写入都已经反映到磁盘与树上。 */
async function barrier(page: Page, directory: string): Promise<void> {
    const name = `barrier-${randomUUID()}.md`;
    await writeFile(join(projectDir, directory, name), "B");
    await expect(item(page, `project://${directory}/${name}`)).toBeVisible();
}

test("拖动：移入目录显示“移入”反馈并移动；内容文件夹里两行之间调整顺序，只改清单", async ({page}) => {
    await open(page);
    await item(page, "project://moves").click();
    await expect(item(page, "project://moves/m1.md")).toBeVisible();
    await dragOver(page, "project://moves/m1.md", "project://moves/into");
    const feedback = page.locator("[data-tree-drop=\"move\"] [data-tree-drop-band]");
    await expect(feedback).toBeVisible();
    await expect(page.locator("[data-tree-drop-live]")).toHaveText("移入 into");
    await page.mouse.up();
    await expect(feedback).toHaveCount(0);
    await expect.poll(() => exists(join(projectDir, "moves", "into", "m1.md"))).toBe(true);
    expect(await exists(join(projectDir, "moves", "m1.md"))).toBe(false);
    // 拖动结束吞掉末尾的 click：没有因此打开或选中落点行。
    await expect(item(page, "project://moves/into")).toHaveAttribute("aria-selected", "false");

    await item(page, "project://order.content").click();
    await expect(item(page, "project://order.content/z")).toBeVisible();
    await dragOver(page, "project://order.content/z", "project://order.content/x", 0.1);
    await expect(page.locator("[data-tree-drop=\"reorder\"] [data-tree-drop-line]")).toBeVisible();
    await page.mouse.up();
    await expect.poll(order).toEqual(["z", "x", "y"]);
    expect(await readFile(join(projectDir, "order.content", "z", "index.md"), "utf8")).toBe("Z");
    await item(page, "project://order.content").click();
    await item(page, "project://moves").click();
});

test("拖动（验收 25、26）：拖到别的文件夹里的文件上移入它的文件夹，拖影写着名字、源行淡化；停在收起的目录上展开；拖到空白移入根；拖到编辑组在那一组打开；靠下边缘自动滚动", async ({page}) => {
    // 后面要拖到最后一行之下的空白：窗口要高到展开的几层放下之后还有空白，不随字号刻度变动就失效。
    // 资源管理器多了会话、Profile 笔记等六个根（各占一行），900 不再够，抬到 1200。
    await page.setViewportSize({width: 1280, height: 1200});
    await open(page);
    await item(page, "project://drags").click();
    await item(page, "project://plain").click();
    await expect(item(page, "project://plain/a.md")).toBeVisible();

    // 拖到 plain 里的文件 a.md 上：移入 plain，整个 plain 的范围画浅底，拖影跟着指针。
    await dragOver(page, "project://drags/d1.md", "project://plain/a.md", 0.7);
    await expect(page.locator("[data-tree-drop=\"move\"] [data-tree-drop-band]")).toBeVisible();
    await expect(page.locator("[data-tree-drop-live]")).toHaveText("移入 plain");
    await expect(page.locator("[data-tree-drag-ghost]")).toContainText("d1.md");
    await expect(page.locator("[data-tree-drag-ghost]")).toContainText("移入 plain");
    await expect(item(page, "project://drags/d1.md")).toHaveAttribute("data-tree-drag-source", "");
    await page.mouse.up();
    await expect(page.locator("[data-tree-drag-ghost]")).toHaveCount(0);
    await expect.poll(() => exists(join(projectDir, "plain", "d1.md"))).toBe(true);

    // 停在收起的 shut 中段：600 毫秒后展开，再落到它里面的文件上。
    await expect(item(page, "project://drags/shut")).toHaveAttribute("aria-expanded", "false");
    await dragOver(page, "project://drags/d2.md", "project://drags/shut");
    await expect(item(page, "project://drags/shut")).toHaveAttribute("aria-expanded", "true");
    await expect(item(page, "project://drags/shut/s.md")).toBeVisible();
    const inner = await center(page, "project://drags/shut/s.md");
    await page.mouse.move(inner.x, inner.y + 4, {steps: 3});
    await expect(page.locator("[data-tree-drop-live]")).toHaveText("移入 shut");
    await page.mouse.up();
    await expect.poll(() => exists(join(projectDir, "drags", "shut", "d2.md"))).toBe(true);

    // 树里最后一行之下的空白：移入项目根。
    await item(page, "project://drags/folder").click();
    await expect(item(page, "project://drags/folder/f.md")).toBeVisible();
    // 先让之前的移动引起的刷新都落地：拖动中树变了会撤下落点、放下不写（这是规则，不是这里要测的）。
    await barrier(page, "drags");
    const treeBox = await tree(page).boundingBox();
    if (treeBox === null) throw new Error("树不在页面上");
    const start = await center(page, "project://drags/folder/f.md");
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x, start.y + 8, {steps: 2});
    // 最后一行之下一点：行数随场地变，按行容器的底边算，不按树的高度。
    const rowsBox = await page.locator("[data-tree-rows]").boundingBox();
    if (rowsBox === null || rowsBox.y + rowsBox.height + 30 > treeBox.y + treeBox.height) throw new Error("树里没有留出空白");
    await page.mouse.move(start.x, rowsBox.y + rowsBox.height + 20, {steps: 6});
    await expect(page.locator("[data-tree-drop-live]")).toHaveText("移入 Book");
    await page.mouse.up();
    await expect.poll(() => exists(join(projectDir, "f.md"))).toBe(true);

    // 拖到编辑组：在那一组以正式标签打开，不移动文件。
    await expect(item(page, "project://plain/d1.md")).toBeVisible();
    await barrier(page, "plain");
    const group = page.locator("[data-editor-group]").first();
    const groupBox = await group.boundingBox();
    if (groupBox === null) throw new Error("编辑组不在页面上");
    const from = await center(page, "project://plain/d1.md");
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x, from.y + 8, {steps: 2});
    await page.mouse.move(groupBox.x + groupBox.width / 2, groupBox.y + groupBox.height / 2, {steps: 8});
    await expect(page.locator("[data-drop-kind=\"center\"]")).toBeVisible();
    await page.mouse.up();
    await expect(page.locator("[data-editor-tab][aria-selected=\"true\"] [data-editor-tab-label]")).toHaveText("d1.md");
    await expect(page.locator("[data-editor-tab][aria-selected=\"true\"]")).not.toHaveAttribute("data-editor-tab-preview", "");
    expect(await readFile(join(projectDir, "plain", "d1.md"), "utf8")).toBe("D1");

    // 靠树的下边缘：自己往下滚。
    await page.locator("[data-title-action=\"nbook.files.collapse-all\"]").click();
    await item(page, "project://big").click();
    await expect(item(page, "project://big/file-0003.md")).toBeVisible();
    await barrier(page, "big");
    await item(page, "project://big/file-0003.md").scrollIntoViewIfNeeded();
    const before = await tree(page).evaluate((element) => element.scrollTop);
    const first = await center(page, "project://big/file-0003.md");
    await page.mouse.move(first.x, first.y);
    await page.mouse.down();
    await page.mouse.move(first.x, first.y + 8, {steps: 2});
    await page.mouse.move(first.x, treeBox.y + treeBox.height - 6, {steps: 6});
    await expect.poll(() => tree(page).evaluate((element) => element.scrollTop)).toBeGreaterThan(before + 100);
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await page.locator("[data-title-action=\"nbook.files.collapse-all\"]").click();
});

test("行的样子与设置（验收 21、23、29）：中文数字排序、内容文件夹去后缀、叶子节点没有展开控件、有类型图标；改设置后参考线与隐藏 .md 即时生效", async ({page}) => {
    await open(page);
    await item(page, "project://卷").click();
    await expect(item(page, "project://卷/第三章.md")).toBeVisible();
    const names = await page.locator("[data-explorer-row^=\"project://卷/\"]").evaluateAll((rows) => rows.map((row) => row.getAttribute("data-explorer-row")));
    expect(names).toEqual(["project://卷/第一卷", "project://卷/第二卷", "project://卷/第三章.md", "project://卷/第十二章.md"]);
    await expect(item(page, "project://卷/第三章.md").locator("[data-file-icon]")).toHaveAttribute("data-icon", "markdown");
    // 选中块左右离树的内容区一样远，右端不压进滚动条的槽位被裁掉。
    const insets = await item(page, "project://卷").evaluate((row) => {
        const scroller = row.closest("[data-tree]")!;
        const box = row.getBoundingClientRect();
        const left = scroller.getBoundingClientRect().left;
        return {left: box.left - left, right: left + scroller.clientWidth - box.right};
    });
    expect(insets.left).toBeGreaterThan(0);
    expect(Math.abs(insets.right - insets.left)).toBeLessThanOrEqual(1);
    // 选中按树有没有焦点分两种：焦点到编辑区后换成灰底与普通字色，回到树里换回强调色（验收 29）。
    const paint = () => item(page, "project://卷").evaluate((row) => ({background: getComputedStyle(row).backgroundColor, color: getComputedStyle(row).color}));
    await expect(tree(page)).toBeFocused();
    const focused = await paint();
    await page.locator("[data-editor-group-active]").click();
    await expect(tree(page)).not.toBeFocused();
    // 底色与字色有过渡：等到字色与没选中的行相同，再比底色。
    const plain = await item(page, "project://卷/第三章.md").evaluate((row) => getComputedStyle(row).color);
    await expect.poll(async () => (await paint()).color).toBe(plain);
    expect(plain).not.toBe(focused.color);
    expect((await paint()).background).not.toBe(focused.background);
    await tree(page).focus();
    await expect.poll(paint).toEqual(focused);
    // 标签的右键菜单（“移动到”）盖在选中的行上：树里给行与落点反馈分的层不越出树，菜单项上最上面的元素属于菜单。
    await page.locator('[data-panel-tab="view:nbook.explorer"]').click({button: "right"});
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    const covered = await menu.getByRole("menuitem").evaluateAll((items) => items.filter((entry) => {
        const box = entry.getBoundingClientRect();
        const top = document.elementFromPoint(box.left + 12, box.top + box.height / 2);
        return top === null || !entry.contains(top);
    }).length);
    expect(covered).toBe(0);
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);

    await item(page, "project://lore.content").click();
    await expect(item(page, "project://lore.content").locator("[data-explorer-label]")).toHaveText("lore");
    await expect(item(page, "project://lore.content").locator("[data-explorer-subtitle]")).toHaveText(".content");
    // bob 里只有正文：叶子，没有展开控件；alice 另有文件，可展开。
    await expect(item(page, "project://lore.content/bob")).not.toHaveAttribute("aria-expanded");
    await expect(item(page, "project://lore.content/alice")).toHaveAttribute("aria-expanded", "false");

    // 设置写进用户层的 settings.json：一直显示参考线、隐藏 .md；改回缺省后复原。
    await expect(tree(page)).toHaveAttribute("data-guides", "hover");
    await writeFile(join(stateDir, "settings.json"), JSON.stringify({"nbook.explorer/indentGuides": "always", "nbook.explorer/hideMarkdownExtension": true}));
    await expect(tree(page)).toHaveAttribute("data-guides", "always");
    await expect(item(page, "project://卷/第三章.md").locator("[data-explorer-label]")).toHaveText("第三章");
    await expect(item(page, "project://卷/第一卷/a.md")).toHaveCount(0);
    await writeFile(join(stateDir, "settings.json"), "{}");
    await expect(tree(page)).toHaveAttribute("data-guides", "hover");
    await expect(item(page, "project://卷/第三章.md").locator("[data-explorer-label]")).toHaveText("第三章.md");
    await page.locator("[data-title-action=\"nbook.files.collapse-all\"]").click();
});

test("右键菜单（验收 24、26）：在侧边打开拆出右边的组；复制相对路径写进系统剪贴板；把文件拖到右边的组在那一组打开", async ({page, context}) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await open(page);
    await item(page, "project://plain").click();
    await expect(item(page, "project://plain/index.md")).toBeVisible();

    await item(page, "project://plain/index.md").click({button: "right"});
    await page.getByRole("menuitem", {name: "复制相对路径"}).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("plain/index.md");

    const groups = page.locator("[data-editor-group]");
    const before = await groups.count();
    await item(page, "project://plain/index.md").click({button: "right"});
    await page.getByRole("menuitem", {name: /在侧边打开/u}).click();
    await expect(groups).toHaveCount(before + 1);
    await expect(page.locator("[data-editor-group-head-active] [data-editor-tab][aria-selected=\"true\"] [data-editor-tab-label]")).toHaveText("index.md");

    // 把另一个文件拖到右边的组（不是活动组的那一个也行）：在那一组打开、它成为活动组。
    const right = groups.last();
    const box = await right.boundingBox();
    if (box === null) throw new Error("右边的组不在页面上");
    const from = await center(page, "project://plain/a.md");
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x, from.y + 8, {steps: 2});
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, {steps: 8});
    await expect(page.locator("[data-drop-kind=\"center\"]")).toBeVisible();
    await page.mouse.up();
    await expect(right).toHaveAttribute("data-editor-group-active", "");
    await expect((await headOf(right)).locator("[data-editor-tab][aria-selected=\"true\"] [data-editor-tab-label]")).toHaveText("a.md");
    await page.locator("[data-title-action=\"nbook.files.collapse-all\"]").click();
});

/** 内容文件夹一层的清单条目名（`level` 为空是根这一层）。 */
async function placeOrder(level: ReadonlyArray<string> = []): Promise<string[]> {
    const text = await readFile(join(projectDir, "r4", "place.content", "content.xml"), "utf8");
    let scope = text;
    for (const name of level) {
        const opening = `<item name="${name}">`;
        const start = scope.indexOf(opening);
        if (start < 0) return [];
        scope = scope.slice(start + opening.length, scope.indexOf("</item>", start));
    }
    // 只取这一层：去掉更深的嵌套。
    const flat = scope.replace(/<item name="[^"]+">[\s\S]*?<\/item>/gu, (match) => match.slice(0, match.indexOf(">") + 1));
    return [...flat.matchAll(/<item name="([^"]+)"/gu)].map((match) => match[1] as string);
}

test("拖动（验收 27）：内容文件夹里跨层放到两行之间、子树末尾按横向位置选层、从普通文件夹拖进来放到指定位置", async ({page}) => {
    await open(page);
    await item(page, "project://r4").click();
    await item(page, "project://r4/place.content").click();
    await item(page, "project://r4/place.content/p1").locator("[data-explorer-twisty]").click();
    await expect(item(page, "project://r4/place.content/p1/k2.md")).toBeVisible();

    // 节点 p1 里的 k1.md 拖到 p2.md 与 p3.md 之间：插入线缩进到那一层，place 整段铺底。
    await dragOver(page, "project://r4/place.content/p1/k1.md", "project://r4/place.content/p3.md", 0.1);
    await expect(page.locator("[data-tree-drop=\"place\"] [data-tree-drop-line]")).toBeVisible();
    await expect(page.locator("[data-tree-drop=\"place\"] [data-tree-drop-band]")).toBeVisible();
    await expect(page.locator("[data-tree-drop-live]")).toHaveText("放到 p2.md 之后（移入 place）");
    await page.mouse.up();
    await expect.poll(() => exists(join(projectDir, "r4", "place.content", "k1.md"))).toBe(true);
    await expect.poll(() => placeOrder()).toEqual(["p1", "p2.md", "k1.md", "p3.md"]);
    await barrier(page, "r4/place.content");

    // 子树末尾（k2.md 的下沿）指针在名字上：放进 p1、排在最后。
    await dragOver(page, "project://r4/place.content/p3.md", "project://r4/place.content/p1/k2.md", 0.9);
    await expect(page.locator("[data-tree-drop-live]")).toHaveText("放到 k2.md 之后（移入 p1）");
    await page.mouse.up();
    await expect.poll(() => exists(join(projectDir, "r4", "place.content", "p1", "p3.md"))).toBe(true);
    await expect.poll(() => placeOrder(["p1"])).toEqual(["k2.md", "p3.md"]);
    await barrier(page, "r4/place.content");

    // 同一条缝（p3.md 的下沿）指针移到 p1 的箭头左边：放到 p1 之后，和 p1 同层；源来自普通文件夹。
    await item(page, "project://r4/loose").click();
    await expect(item(page, "project://r4/loose/w.md")).toBeVisible();
    await dragOver(page, "project://r4/loose/w.md", "project://r4/place.content/p1/p3.md", 0.9);
    const p1 = await item(page, "project://r4/place.content/p1").boundingBox();
    const last = await item(page, "project://r4/place.content/p1/p3.md").boundingBox();
    if (p1 === null || last === null) throw new Error("行不在页面上");
    await page.mouse.move(p1.x + 12, last.y + last.height * 0.9, {steps: 4});
    await expect(page.locator("[data-tree-drop-live]")).toHaveText("放到 p1 之后（移入 place）");
    await page.mouse.up();
    await expect.poll(() => exists(join(projectDir, "r4", "place.content", "w.md"))).toBe(true);
    await expect.poll(() => placeOrder()).toEqual(["p1", "w.md", "p2.md", "k1.md"]);
    await item(page, "project://r4").click();
});

test("拖动（验收 28）：放下后滑到新位置、落进收起的目录时目录行亮一下、取消时拖影飞回；减少动态效果时没有这些标记", async ({page}) => {
    await page.emulateMedia({reducedMotion: "no-preference"});
    await open(page);
    await item(page, "project://r4").click();
    await item(page, "project://r4/anim").click();
    await item(page, "project://r4/anim/open").click();
    await expect(item(page, "project://r4/anim/open/o.md")).toBeVisible();
    // 记下出现过的动画标记：标记只留几百毫秒，轮询可能错过。
    await page.evaluate(() => {
        const seen = new Set<string>();
        (window as unknown as {__motion: Set<string>}).__motion = seen;
        const names = ["data-motion-moved", "data-motion-glow", "data-tree-drag-return"];
        const note = (element: Element): void => {
            for (const name of names) if (element.hasAttribute(name)) seen.add(`${name}:${element.getAttribute("data-explorer-row") ?? ""}`);
        };
        new MutationObserver((records) => {
            for (const record of records) {
                if (record.type === "attributes") note(record.target as Element);
                for (const added of record.addedNodes) if (added instanceof Element) [added, ...added.querySelectorAll("*")].forEach(note);
            }
        }).observe(document.body, {subtree: true, childList: true, attributes: true, attributeFilter: names});
    });
    const seen = () => page.evaluate(() => [...(window as unknown as {__motion: Set<string>}).__motion]);
    const forget = () => page.evaluate(() => (window as unknown as {__motion: Set<string>}).__motion.clear());

    await barrier(page, "r4/anim");
    await dragOver(page, "project://r4/anim/a1.md", "project://r4/anim/open", 0.5);
    await page.mouse.up();
    await expect(item(page, "project://r4/anim/open/a1.md")).toBeVisible();
    await expect.poll(seen).toEqual(expect.arrayContaining(["data-motion-moved:project://r4/anim/open/a1.md", "data-motion-glow:project://r4/anim/open/a1.md"]));

    await barrier(page, "r4/anim");
    await dragOver(page, "project://r4/anim/a2.md", "project://r4/anim/box", 0.5);
    await page.mouse.up();
    await expect.poll(() => exists(join(projectDir, "r4", "anim", "box", "a2.md"))).toBe(true);
    await expect.poll(seen).toContain("data-motion-glow:project://r4/anim/box");

    await barrier(page, "r4/anim");
    await dragOver(page, "project://r4/anim/a3.md", "project://r4/anim/open", 0.5);
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await expect.poll(seen).toContain("data-tree-drag-return:");
    await expect(page.locator("[data-tree-drag-return]")).toHaveCount(0);
    expect(await exists(join(projectDir, "r4", "anim", "a3.md"))).toBe(true);

    await page.emulateMedia({reducedMotion: "reduce"});
    await forget();
    await barrier(page, "r4/anim");
    await dragOver(page, "project://r4/anim/a4.md", "project://r4/anim/open", 0.5);
    await page.mouse.up();
    await expect(item(page, "project://r4/anim/open/a4.md")).toBeVisible();
    await dragOver(page, "project://r4/anim/a3.md", "project://r4/anim/open", 0.5);
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await barrier(page, "r4/anim");
    expect(await seen()).toEqual([]);
    await page.emulateMedia({reducedMotion: "no-preference"});
    await item(page, "project://r4").click();
});

test("拖到编辑组经外壳的落点登记查到，不读 data-editor-group（docs/specs/ui/layout-drag.md 验收 2）", async ({page}) => {
    await open(page);
    await item(page, "project://plain").click();
    await expect(item(page, "project://plain/a.md")).toBeVisible();
    await barrier(page, "plain");
    const head = await headOf(page.locator("[data-editor-group]").first());
    await page.locator("[data-editor-group]").first().evaluate((group: HTMLElement) => {
        group.dataset.testGroup = "";
        group.removeAttribute("data-editor-group");
    });
    const group = page.locator("[data-test-group]");
    const box = await group.boundingBox();
    if (box === null) throw new Error("编辑组不在页面上");
    const from = await center(page, "project://plain/a.md");
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x, from.y + 8, {steps: 2});
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, {steps: 8});
    await expect(page.locator("[data-drop-kind=\"center\"]")).toBeVisible();
    await page.mouse.up();
    await expect(head.locator("[data-editor-tab][aria-selected=\"true\"] [data-editor-tab-label]")).toHaveText("a.md");
    await page.locator("[data-title-action=\"nbook.files.collapse-all\"]").click();
});

/** 按下资源树的一行、拖到 `to`：拖动在这一步之后进行中。 */
async function dragRow(page: Page, address: string, to: {x: number; y: number}): Promise<void> {
    const from = await center(page, address);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x, from.y + 8, {steps: 2});
    await page.mouse.move(to.x, to.y, {steps: 8});
}

test("文件拖出树走工作台的落点（docs/specs/ui/workbench-layout.md 输出 39）：标签条插入、四边拆分；没有落点浮动打开；拖影写落点的字；树所在的面板里取消", async ({page}) => {
    await open(page);
    // 前面的用例可能留着展开的目录，点一下会收起。
    await page.locator("[data-title-action=\"nbook.files.collapse-all\"]").click();
    // 这个文件的用例共用项目，别的用例会把文件搬走：用自己的。
    for (const name of ["drop-one.md", "drop-two.md"]) await writeFile(join(projectDir, "plain", name), name);
    await item(page, "project://plain").click();
    await expect(item(page, "project://plain/drop-two.md")).toBeVisible();
    await barrier(page, "plain");
    const ghost = page.locator("[data-tree-drag-ghost]");
    const windows = page.locator("[data-workbench-surface] > [data-grid-scope] > [data-leaf][data-float]");
    const groups = page.locator("[data-editor-group]");
    const openedLabel = (scope: Locator) => scope.locator("[data-editor-tab][aria-selected=\"true\"] [data-editor-tab-label]");

    // 中央：正文高亮，拖影写落点的字。
    const firstBody = (await groups.first().boundingBox())!;
    await dragRow(page, "project://plain/a.md", {x: firstBody.x + firstBody.width / 2, y: firstBody.y + firstBody.height / 2});
    await expect(page.locator("[data-drop-kind=\"center\"]")).toBeVisible();
    await expect(ghost).toContainText("添加为标签");
    await page.mouse.up();
    const head = await headOf(groups.first());
    await expect(openedLabel(head)).toHaveText("a.md");

    // 标签条：一条插入线，放下插在那个位置。
    // 最后一个标签后面的空白：标题动作在更右边，那是按钮区。
    const lastTab = (await head.locator("[data-editor-tab]").last().boundingBox())!;
    await dragRow(page, "project://plain/index.md", {x: lastTab.x + lastTab.width + 12, y: lastTab.y + lastTab.height / 2});
    await expect(page.locator("[data-drop-kind=\"strip\"]")).toBeVisible();
    await expect(page.locator("[data-drop-feedback-line]")).toBeVisible();
    await page.mouse.up();
    await expect(openedLabel(head)).toHaveText("index.md");
    // 放下之后外壳的反馈撤了；新标签确实插在标签条的那一处：这条标签条最后一个，不是别的位置。
    await expect(page.locator("[data-drop-kind]:not([data-drop-kind=\"\"])")).toHaveCount(0);
    await expect(head.locator("[data-editor-tab-label]").last()).toHaveText("index.md");

    // 右缘：拆出新组。
    await dragRow(page, "project://plain/drop-one.md", {x: firstBody.x + firstBody.width - 6, y: firstBody.y + firstBody.height / 2});
    await expect(page.locator("[data-drop-kind=\"edge\"]")).toBeVisible();
    await page.mouse.up();
    await expect(groups).toHaveCount(2);
    await expect(windows).toHaveCount(0);
    await expect(openedLabel(page.locator("[data-editor-group-head-active]"))).toHaveText("drop-one.md");

    // Esc：反馈撤了，不开窗。
    // 拆出新组之后第一组的矩形变了（窄了、左缘也动了）：左缘的落点按此刻的矩形取，不用拆分之前量的 firstBody。
    const firstNow = (await groups.first().boundingBox())!;
    await dragRow(page, "project://plain/drop-two.md", {x: firstNow.x + 6, y: firstNow.y + firstNow.height / 2});
    await expect(page.locator("[data-drop-kind=\"edge\"]")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-drop-kind]:not([data-drop-kind=\"\"])")).toHaveCount(0);
    await page.mouse.up();
    await expect(groups).toHaveCount(2);

    // 没有落点（用状态栏）：浮动打开。
    const statusBar = (await page.locator("[data-leaf=\"statusbar\"]").boundingBox())!;
    const nowhere = {x: statusBar.x + statusBar.width / 2, y: statusBar.y + statusBar.height / 2};
    await dragRow(page, "project://plain/drop-two.md", nowhere);
    await expect(page.locator("[data-drop-kind=\"float\"]")).toBeVisible();
    await expect(ghost).toContainText("浮动打开");
    await page.mouse.up();
    await expect(windows).toHaveCount(1);
    await expect(openedLabel(page.locator(`[data-editor-group-head="${await windows.getAttribute("data-leaf")}"]`))).toHaveText("drop-two.md");

    // 树所在的面板里（面板头）：取消，不开窗。
    const sidebarHead = (await explorerHead(page).boundingBox())!;
    await dragRow(page, "project://plain/a.md", {x: sidebarHead.x + 20, y: sidebarHead.y + sidebarHead.height / 2});
    await expect(page.locator("[data-drop-kind]:not([data-drop-kind=\"\"])")).toHaveCount(0);
    await page.mouse.up();
    await expect(windows).toHaveCount(1);

    // 活动栏上段的空白（不是条目按钮）：放不进，不开窗。
    const band = (await page.locator("[data-rail=sidebar] [data-tool-band]").boundingBox())!;
    await dragRow(page, "project://plain/a.md", {x: band.x + band.width / 2, y: band.y + band.height - 6});
    await expect(page.locator("[data-drop-kind]:not([data-drop-kind=\"\"])")).toHaveCount(0);
    await page.mouse.up();
    await expect(windows).toHaveCount(1);

    // 目录：没有落点，也不开窗。
    await dragRow(page, "project://plain", nowhere);
    await expect(page.locator("[data-drop-kind]:not([data-drop-kind=\"\"])")).toHaveCount(0);
    await page.mouse.up();
    await expect(windows).toHaveCount(1);

    // 收拾：窗与新组不留给后面的用例。
    for (let guard = 0; guard < 8 && await page.locator("[data-editor-tab-close]").count() > 0; guard += 1) await page.locator("[data-editor-tab-close]").first().click();
    await expect(windows).toHaveCount(0);
    await page.locator("[data-title-action=\"nbook.files.collapse-all\"]").click();
});

test("拖动中按键归拖动；失去捕获、窗口失焦、焦点移到树外都取消且不写，松手不算点击（docs/specs/ui/layout-drag.md 验收 1、4）", async ({page}) => {
    await open(page);
    await item(page, "project://plain").click();
    await expect(item(page, "project://plain/a.md")).toBeVisible();
    await barrier(page, "plain");
    const ghost = page.locator("[data-tree-drag-ghost]");
    const row = item(page, "project://plain/a.md");
    const from = await center(page, "project://plain/a.md");
    const grab = async (): Promise<void> => {
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(from.x, from.y + 8, {steps: 2});
        await expect(ghost).toBeVisible();
    };
    const settled = (): Promise<unknown> => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

    await grab();
    const active = await tree(page).getAttribute("aria-activedescendant");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("End");
    await settled();
    expect(await tree(page).getAttribute("aria-activedescendant")).toBe(active);

    // 捕获的取得与释放都在下一个指针事件时才生效：先动一下让捕获真的到根上，释放之后再动一下让 `lostpointercapture` 派发出来。
    await page.mouse.move(from.x, from.y + 9);
    await tree(page).evaluate((element) => element.releasePointerCapture(1));
    await page.mouse.move(from.x, from.y + 10);
    await expect(ghost).toHaveCount(0);
    await page.mouse.move(from.x, from.y);
    await page.mouse.up();
    await settled();
    await expect(row).not.toHaveAttribute("aria-selected", "true");

    // 窗口失焦：无头 Chrome 没有真实的窗口失焦，派发窗口自己的 blur。
    await grab();
    await page.evaluate(() => window.dispatchEvent(new FocusEvent("blur")));
    await expect(ghost).toHaveCount(0);
    await page.mouse.move(from.x, from.y);
    await page.mouse.up();
    await settled();
    await expect(row).not.toHaveAttribute("aria-selected", "true");

    await grab();
    await page.locator("[data-title-action=\"nbook.files.collapse-all\"]").evaluate((button: HTMLElement) => button.focus());
    await expect(ghost).toHaveCount(0);
    await page.mouse.move(from.x, from.y);
    await page.mouse.up();
    await settled();
    await expect(row).not.toHaveAttribute("aria-selected", "true");
    expect(await exists(join(projectDir, "plain", "a.md"))).toBe(true);
    await page.locator("[data-title-action=\"nbook.files.collapse-all\"]").click();
});

test("边缘滚动中松手：文件落到松手时指针下的位置（docs/specs/ui/layout-drag.md 验收 6）", async ({page}) => {
    await open(page);
    await writeFile(join(projectDir, "plain", "edge-drop.md"), "E");
    await item(page, "project://plain").click();
    await expect(item(page, "project://plain/edge-drop.md")).toBeVisible();
    await barrier(page, "plain");
    await item(page, "project://big").click();
    await expect(item(page, "project://big/file-0003.md")).toBeVisible();
    await tree(page).evaluate((element) => {
        element.scrollTop = element.scrollHeight;
    });
    await expect(item(page, "project://plain/edge-drop.md")).toBeVisible();
    const box = await tree(page).boundingBox();
    if (box === null) throw new Error("树不在页面上");
    const from = await center(page, "project://plain/edge-drop.md");
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x, from.y - 8, {steps: 2});
    const edge = {x: from.x, y: box.y + 4};
    await page.mouse.move(edge.x, edge.y, {steps: 6});
    // 往上滚，直到指针下是 big 里的文件：落在那里就是移入 big。
    await expect.poll(() => page.evaluate(({x, y}) => document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-explorer-row]")?.dataset.explorerRow ?? "", edge)).toMatch(/^project:\/\/big\/file-/u);
    await page.mouse.up();
    await expect.poll(() => exists(join(projectDir, "big", "edge-drop.md"))).toBe(true);
    await page.locator("[data-title-action=\"nbook.files.collapse-all\"]").click();
});

test.describe("触摸（docs/specs/ui/layout-drag.md 验收 5）", () => {
    test.use({hasTouch: true});

    test("行上按下带 1 px 抖动，按住后拖到别的目录：不被隐式捕获的换手取消，也不让给树的滚动", async ({page}) => {
        await open(page);
        await writeFile(join(projectDir, "plain", "touch-drop.md"), "T");
        await item(page, "project://plain").click();
        await expect(item(page, "project://plain/touch-drop.md")).toBeVisible();
        await barrier(page, "plain");
        await expect(page.locator("[data-tree]")).not.toHaveAttribute("data-motion");
        // 前面的用例往 plain 里写过屏障文件，这一行可能排到了资源树的视口下面：行还渲染着，触点却落在树外。先把它滚进来。
        const source = item(page, "project://plain/touch-drop.md");
        await source.scrollIntoViewIfNeeded();
        await expect(source).toBeInViewport({ratio: 1});
        await expect(item(page, "project://drags")).toBeInViewport({ratio: 1});
        const from = await center(page, "project://plain/touch-drop.md");
        const to = await center(page, "project://drags");
        const cdp = await page.context().newCDPSession(page);
        await cdp.send("Input.dispatchTouchEvent", {type: "touchStart", touchPoints: [from]});
        await cdp.send("Input.dispatchTouchEvent", {type: "touchMove", touchPoints: [{x: from.x + 1, y: from.y}]});
        await expect(page.locator("[data-tree-drag-ghost]")).toBeVisible();
        for (const ratio of [0.25, 0.5, 0.75, 1]) {
            await cdp.send("Input.dispatchTouchEvent", {type: "touchMove", touchPoints: [{x: from.x + (to.x - from.x) * ratio, y: from.y + (to.y - from.y) * ratio}]});
        }
        await expect(page.locator("[data-tree-drop-live]")).toHaveText("移入 drags");
        await cdp.send("Input.dispatchTouchEvent", {type: "touchEnd", touchPoints: []});
        await expect.poll(() => exists(join(projectDir, "drags", "touch-drop.md"))).toBe(true);
        await page.locator("[data-title-action=\"nbook.files.collapse-all\"]").click();
    });
});

test("拖动中按 Escape、切换显示清单文件、滚动后原地放下：都不写", async ({page}) => {
    const sent = recordWrites(page);
    await open(page);
    await item(page, "project://moves").click();
    await expect(item(page, "project://moves/m2.md")).toBeVisible();

    await dragOver(page, "project://moves/m2.md", "project://moves/keep");
    await expect(page.locator("[data-tree-drop=\"move\"] [data-tree-drop-band]")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-tree-drop]")).toHaveCount(0);
    await page.mouse.up();

    await dragOver(page, "project://moves/m2.md", "project://moves/keep");
    await expect(page.locator("[data-tree-drop=\"move\"] [data-tree-drop-band]")).toBeVisible();
    // 指针还按着：用 DOM 事件按下工具栏的切换按钮，不动指针。
    await page.locator("[data-title-action=\"nbook.files.toggle-manifests\"]").dispatchEvent("click");
    await expect(page.locator("[data-title-action=\"nbook.files.toggle-manifests\"]")).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("[data-tree-drop]")).toHaveCount(0);
    await page.mouse.up();
    await page.locator("[data-title-action=\"nbook.files.toggle-manifests\"]").click();

    // 树要能滚动：展开大目录（moves 在它之后），滚到底让 moves 出现，从它开始拖，滚轮让指针下换了一行。
    await item(page, "project://big").click();
    await expect(item(page, "project://big/file-0000.md")).toBeVisible();
    await tree(page).evaluate((element) => {
        element.scrollTop = element.scrollHeight;
    });
    await expect(item(page, "project://moves/keep")).toBeInViewport();
    await dragOver(page, "project://moves/m2.md", "project://moves/keep");
    await expect(page.locator("[data-tree-drop=\"move\"] [data-tree-drop-band]")).toBeVisible();
    await page.mouse.wheel(0, -120);
    await expect(page.locator("[data-tree-drop]")).toHaveCount(0);
    await page.mouse.up();

    await barrier(page, "moves");
    expect(sent).toEqual([]);
    expect(await readFile(join(projectDir, "moves", "m2.md"), "utf8")).toBe("M2");
    expect(await exists(join(projectDir, "moves", "keep", "m2.md"))).toBe(false);
    await page.locator("[data-title-action=\"nbook.files.collapse-all\"]").click();
});

test.describe("右键菜单的贡献项（docs/specs/workbench/files-explorer.md 的“右键菜单”，验收 20）", () => {
    let menusTmp = "";
    let probe: ProbeServer;

    test.beforeAll(async () => {
        menusTmp = await createTestTmpRoot("neuro-book-e2e", "explorer-context");
        const stateRoot = join(menusTmp, "state");
        const book = join(menusTmp, "Book");
        const id = randomUUID();
        await mkdir(join(book, ".nbook"), {recursive: true});
        await mkdir(stateRoot, {recursive: true});
        await writeFile(join(book, ".nbook", "project.json"), JSON.stringify({schema: 1, id}));
        await writeFile(join(book, "a.md"), "甲\n");
        await writeFile(join(book, "b.txt"), "乙\n");
        await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: book}]}));
        // `test.menus` 往 `explorer.context` 贡献两项：只对 .md、带选择的“测试右键项”，与带固定参数的“测试固定参数”。
        probe = await startProbeServer(stateRoot, {env: {NBOOK_TEST_PLUGINS: "test.menus"}});
    });

    test.afterAll(async () => {
        expect(await probe.stop()).toBe(0);
        if (menusTmp !== "") await rm(menusTmp, {recursive: true, force: true});
    });

    const entries = (page: Page) => page.getByRole("menu").locator('[role^="menuitem"], [role="separator"]').evaluateAll((nodes) => nodes.map((node) => (node.getAttribute("role") === "separator" ? "---" : (node.textContent ?? "").trim())));

    test("贡献项排在固定动作之后、每节前一条分隔线；只对 .md 的项只在右键 .md 时出现，执行时收到选择的地址；多选里有别的后缀时不出现；根行没有贡献项", async ({page}) => {
        await page.goto(new URL("/?project=book", probe.url).href);
        await expect(item(page, "project://a.md")).toBeVisible();

        await item(page, "project://a.md").click({button: "right"});
        await expect(page.getByRole("menu")).toBeVisible();
        // 最后一节“引用到对话”是 nbook.agent 往同一个贡献点贡献的（w00058 t02），每个贡献节前都有一条分隔线。
        expect((await entries(page)).slice(-7)).toEqual(["删除Delete", "---", "测试右键项", "---", "测试固定参数", "---", "引用到对话"]);
        await page.getByRole("menuitem", {name: "测试右键项"}).click();
        await expect(page.getByText(`收到 ${JSON.stringify({addresses: ["project://a.md"]})}`)).toBeVisible();

        await item(page, "project://b.txt").click({button: "right"});
        await expect(page.getByRole("menu")).toBeVisible();
        expect((await entries(page)).slice(-5)).toEqual(["删除Delete", "---", "测试固定参数", "---", "引用到对话"]);
        await page.getByRole("menuitem", {name: "测试固定参数"}).click();
        await expect(page.getByText(`收到 ${JSON.stringify({from: "explorer"})}`)).toBeVisible();

        // a.md 与 b.txt 一起选中后右键：后缀不全匹配，只对 .md 的项不出现。
        await item(page, "project://a.md").click({modifiers: ["Control"]});
        await item(page, "project://b.txt").click({button: "right"});
        await expect(page.getByRole("menu")).toBeVisible();
        expect(await entries(page)).not.toContain("测试右键项");
        await page.keyboard.press("Escape");

        await item(page, "project://").click({button: "right"});
        await expect(page.getByRole("menu")).toBeVisible();
        expect(await entries(page)).not.toContain("测试固定参数");
        await page.keyboard.press("Escape");
    });
});

test.describe("Agent 的资源在资源管理器里（w00058 t01 切片 4、5）", () => {
    // 后两条用例要用前面建出来的会话（`sessionId`），按顺序跑，前面失败时后面不再跑。
    test.describe.configure({mode: "serial"});
    // 这一组自带状态根、本机模型端点与服务：上面的用例会把用户层 settings.json 写成 `{}`，会抹掉模型设置。
    let agentTmp = "";
    let agentState = "";
    let agentServer: ProductServer;
    let endpoint: ProcessHandle & {control: string; child: ReturnType<typeof spawn>};
    let model: ReturnType<typeof endpointControl>;

    test.beforeAll(async () => {
        agentTmp = await createTestTmpRoot("neuro-book-e2e", "files-explorer-agent");
        const book = join(agentTmp, "Book");
        agentState = join(agentTmp, "state");
        const id = randomUUID();
        await mkdir(join(book, ".nbook"), {recursive: true});
        await writeFile(join(book, ".nbook/project.json"), JSON.stringify({schema: 1, id}));
        await writeFile(join(book, "a.md"), "甲\n");
        // 垫高：展开 pad/ 之后会话根被挤到视野外，才看得出切换对话时滚动。
        for (let index = 0; index < 40; index += 1) {
            await mkdir(join(book, "pad"), {recursive: true});
            await writeFile(join(book, "pad", `p${String(index).padStart(2, "0")}.md`), "垫\n");
        }
        await mkdir(join(agentState, "user/skills/style-guide"), {recursive: true});
        await writeFile(join(agentState, "user/skills/style-guide/SKILL.md"), "---\nname: style-guide\ndescription: 文风说明\n---\n\n改写时用第一人称。\n");
        await writeFile(join(agentState, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: book}]}));
        const child = spawn("bun", [join("e2e", "support", "agent-endpoint.ts")], {cwd: PACKAGE_ROOT, stdio: ["pipe", "pipe", "pipe"]});
        const handle = track(child);
        const [, baseUrl, controlUrl] = await handle.waitFor(/READY (\S+) (\S+)/u);
        endpoint = {...handle, control: controlUrl!, child};
        model = endpointControl(controlUrl!);
        await writeFile(join(agentState, "settings.json"), JSON.stringify(localModelSettings(baseUrl!, {compactionRole: true})));
        agentServer = await startProductServer(agentState);
    });

    test.afterAll(async () => {
        expect(await agentServer.stop()).toBe(0);
        endpoint.child.stdin?.end();
        await endpoint.exit;
        if (agentTmp !== "") await rm(agentTmp, {recursive: true, force: true});
    });

    const label = (page: Page, address: string) => item(page, address).locator("[data-explorer-label]");
    /** 点开一行：已经展开的不再点（跟随当前对话会替用户展开）。 */
    const expand = async (page: Page, address: string): Promise<void> => {
        await expect(item(page, address)).toBeVisible();
        if (await item(page, address).getAttribute("aria-expanded") !== "true") await item(page, address).click();
        await expect(item(page, address)).toHaveAttribute("aria-expanded", "true");
    };
    /** 新建一个会话并让 Agent 往 `session://` 写一个文件，返回新会话的 id（写会话自己的目录不问，直接等回复）。 */
    const startSessionWith = async (page: Page, name: string, content: string): Promise<string> => {
        const before = await sessionIdsIn(agentState);
        await newAgentSession(page);
        await model.script({tool: "write", args: {path: `session://${name}`, content}}, `${name} 写好了`);
        await sendMessage(page, `写 ${name}`);
        await expect(page.getByText(`${name} 写好了`)).toBeVisible();
        await expect.poll(async () => (await sessionIdsIn(agentState)).filter((id) => !before.includes(id)).length).toBe(1);
        return (await sessionIdsIn(agentState)).find((id) => !before.includes(id)) as string;
    };

    test("根与分组：九个根按作品、Agent、参考资料排列，名字是中文（项目根是作品目录名）；会话根与 Skill 根带分隔标记；Skill、表情、文档只读带锁", async ({page}) => {
        await page.goto(new URL("/?project=book", agentServer.url).href);
        await expect(tree(page)).toBeVisible();
        const roots = [
            ["project://", "Book", "work"],
            ["user://", "用户资产", "work"],
            ["sessions://", "会话", "agent"],
            ["profiles://", "Profile 笔记", "agent"],
            ["temps://", "临时文件", "agent"],
            ["bots://", "Bot", "agent"],
            ["skills://", "Skill", "reference"],
            ["stickers://", "表情", "reference"],
            ["docs://", "文档", "reference"],
        ] as const;
        for (const [address, name, group] of roots) {
            await expect(item(page, address)).toBeVisible();
            await expect(label(page, address)).toHaveText(name);
            await expect(item(page, address)).toHaveAttribute("data-explorer-group", group);
        }
        // 先后：按上表的顺序从上到下。
        const order = await page.locator("[data-explorer-row][data-explorer-group]").evaluateAll((rows) => rows.map((row) => row.getAttribute("data-explorer-row")));
        expect(order).toEqual(roots.map(([address]) => address));
        // 每组第一个根（第一组除外）带分隔线标记。
        const starts = await page.locator("[data-explorer-row][data-explorer-group-start]").evaluateAll((rows) => rows.map((row) => row.getAttribute("data-explorer-row")));
        expect(starts).toEqual(["sessions://", "skills://"]);
        // 只读的根带标记与行尾的锁；可写的根没有。
        for (const address of ["skills://", "stickers://", "docs://"]) {
            await expect(item(page, address)).toHaveAttribute("data-explorer-readonly");
            await expect(item(page, address).locator("[data-explorer-mark=\"只读\"]")).toBeVisible();
        }
        for (const address of ["project://", "user://", "sessions://", "profiles://", "temps://", "bots://"]) {
            await expect(item(page, address)).not.toHaveAttribute("data-explorer-readonly");
            await expect(item(page, address).locator("[data-explorer-mark=\"只读\"]")).toHaveCount(0);
        }
    });

    test("临时文件为空：展开临时文件根，没有临时目录时是一行淡字", async ({page}) => {
        await page.goto(new URL("/?project=book", agentServer.url).href);
        await expect(tree(page)).toBeVisible();
        // 对照：别的虚拟根没有条目时才有这一行，有条目的根没有。
        await expect(page.locator("[data-explorer-empty]")).toHaveCount(0);
        await expand(page, "temps://");
        await expect(page.locator("[data-explorer-empty=\"temps\"]")).toHaveCount(1);
        await expect(page.locator("[data-explorer-empty=\"temps\"]")).toBeVisible();
    });

    /** 右键这一行，读出右键菜单里的项名（菜单栏的“文件”等也是 menuitem，所以限定在 role=menu 里）；读完按 Esc 收起并等它收净。 */
    const menuItems = async (page: Page, address: string): Promise<string[]> => {
        const menu = page.getByRole("menu");
        await expect(menu).toHaveCount(0);
        await item(page, address).click({button: "right"});
        await expect(menu).toBeVisible();
        const names = await menu.getByRole("menuitem").evaluateAll((nodes) => nodes.map((node) => (node.textContent ?? "").trim()));
        await page.keyboard.press("Escape");
        await expect(menu).toHaveCount(0);
        return names;
    };

    let sessionId = "";

    test("新对话先展开再写：会话那一层显示标题，home/ 在 Agent 第一次写 session:// 后出现并展开，不点刷新；session.jsonl 只读", async ({page}) => {
        await openConversationAt(page, agentServer.url);
        const before = await sessionIdsIn(agentState);
        await newAgentSession(page);
        // 第一轮不写文件：会话目录有了（日志在），home/ 还没有。
        await model.script("先聊一句");
        await sendMessage(page, "先打个招呼");
        await expect(page.getByText("先聊一句")).toBeVisible();
        await expect.poll(async () => (await sessionIdsIn(agentState)).filter((id) => !before.includes(id)).length).toBe(1);
        sessionId = (await sessionIdsIn(agentState)).find((id) => !before.includes(id)) as string;
        const mount = `sessions://${sessionId}`;
        await expand(page, "sessions://");
        await expand(page, mount);
        // 会话行显示的是会话标题，不是目录名；日志调淡标只读。
        await expect(label(page, mount)).toHaveText("先打个招呼");
        await expect(item(page, `${mount}/session.jsonl`)).toHaveAttribute("data-explorer-readonly");
        await expect(item(page, `${mount}/home`)).toHaveCount(0);

        // 第二轮写 session://x.md：树上不点刷新就出现 home/ 与 x.md，home/ 跟着展开。
        await model.script({tool: "write", args: {path: "session://x.md", content: "# 稿子\n"}}, "x.md 写好了");
        await sendMessage(page, "写 x.md");
        await expect(page.getByText("x.md 写好了")).toBeVisible();
        await expect(item(page, `${mount}/home`)).toHaveAttribute("aria-expanded", "true");
        await expect(item(page, `${mount}/home/x.md`)).toBeVisible();
        await expect(item(page, `${mount}/home`)).not.toHaveAttribute("data-explorer-readonly");
        await expect(item(page, `${mount}/home/x.md`)).not.toHaveAttribute("data-explorer-readonly");
        await expect(item(page, `${mount}/session.jsonl`)).toHaveAttribute("data-explorer-readonly");

        // 再写一个：同样不刷新就出现。
        await model.script({tool: "write", args: {path: "session://y.md", content: "# 第二份\n"}}, "y.md 写好了");
        await sendMessage(page, "写 y.md");
        await expect(page.getByText("y.md 写好了")).toBeVisible();
        await expect(item(page, `${mount}/home/y.md`)).toBeVisible();
    });

    test("结构保护：会话行、home/、Skill 根下的文件右键没有重命名、删除（Skill 下也没有剪切、新建文件）；会话根本身不弹菜单", async ({page}) => {
        await openConversationAt(page, agentServer.url);
        const mount = `sessions://${sessionId}`;
        await expand(page, "sessions://");
        await expand(page, mount);
        await expand(page, "skills://");
        await expand(page, "skills://user.style-guide");
        await expect(item(page, "skills://user.style-guide/SKILL.md")).toBeVisible();

        // 对照：普通文件的菜单有这些项，下面的“没有”才不是空过。
        const normal = await menuItems(page, "project://a.md");
        for (const name of ["重命名", "删除", "剪切"]) expect(normal.some((entry) => entry.startsWith(name))).toBe(true);

        const has = (names: string[], name: string) => names.some((entry) => entry.startsWith(name));
        // 会话行（挂载点那一层）、home/：不能改名、删除；home/ 里的文件可以动，所以 home/ 本身仍能新建。
        const mountMenu = await menuItems(page, mount);
        for (const name of ["重命名", "删除"]) expect(has(mountMenu, name)).toBe(false);
        const homeMenu = await menuItems(page, `${mount}/home`);
        for (const name of ["重命名", "删除"]) expect(has(homeMenu, name)).toBe(false);
        // 只读方案下的文件：改名、删除、剪切、新建都没有。
        const skillMenu = await menuItems(page, "skills://user.style-guide/SKILL.md");
        for (const name of ["重命名", "删除", "剪切", "新建文件"]) expect(has(skillMenu, name)).toBe(false);
        // 会话根本身：不弹菜单。
        await item(page, "sessions://").click({button: "right"});
        await expect(page.getByRole("menu")).toHaveCount(0);
        // 对照：紧接着右键普通行，菜单照常出现，说明上一次右键已经处理完、不是菜单还没来。
        expect(has(await menuItems(page, "project://a.md"), "重命名")).toBe(true);
    });

    /** 会话根下各会话行的地址，自上而下（虚拟列表的行是绝对定位，DOM 顺序不算，按位置排）。 */
    const sessionOrder = (page: Page): Promise<string[]> => page.locator("[data-explorer-row]").evaluateAll((rows) => rows
        .filter((row) => /^sessions:\/\/[^/]+$/u.test(row.getAttribute("data-explorer-row") ?? ""))
        .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
        .map((row) => row.getAttribute("data-explorer-row") as string));
    /** 在右轨的会话列表里按标题切到那个会话。 */
    const switchTo = async (page: Page, title: string): Promise<void> => {
        const list = page.locator("[data-messages-list-panel]");
        if (!(await list.isVisible())) await page.locator("[data-messages-open=\"sessions\"]").click();
        await expect(list).toBeVisible();
        await list.locator("[data-panel-row]").filter({hasText: title}).click();
        await expect(list.locator("[data-panel-row][aria-current=\"true\"]").filter({hasText: title})).toBeVisible();
    };
    /** 两帧：切换后的展开与滚动在下一次渲染里做，要断言“没有发生”时先等过它。 */
    const settle = (page: Page): Promise<void> => page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

    test("当前对话与跟随：当前会话排第一、带圆点；切换后新的当前会话排第一并展开、滚进视野；关掉“跟随当前对话”后只改排序与圆点，不展开收起着的会话", async ({page}) => {
        await openConversationAt(page, agentServer.url);
        const first = sessionId;
        const second = await startSessionWith(page, "z.md", "# z\n");
        const mountA = `sessions://${first}`;
        const mountB = `sessions://${second}`;
        const inView = async (address: string): Promise<boolean> => {
            // 虚拟列表：视野外的行不在 DOM 里。
            if (await item(page, address).count() === 0) return false;
            const row = await item(page, address).boundingBox();
            const area = await tree(page).boundingBox();
            return row !== null && area !== null && row.y >= area.y && row.y + row.height <= area.y + area.height;
        };
        const scrollTree = (to: "top" | "bottom") => tree(page).evaluate((element, target) => {
            for (let node: Element | null = element; node !== null; node = node.parentElement) {
                if (node.scrollHeight > node.clientHeight) node.scrollTop = target === "top" ? 0 : node.scrollHeight;
            }
        }, to);
        await expand(page, "sessions://");
        await expect.poll(() => sessionOrder(page)).toEqual([mountB, mountA]);
        await expect(item(page, mountB)).toHaveAttribute("data-explorer-current");
        await expect(item(page, mountA)).not.toHaveAttribute("data-explorer-current");

        // 把 A 收起来，再切回 A：它排第一、带圆点，目录与 home/ 跟着展开，行在视野里。
        await expand(page, mountA);
        await item(page, mountA).click();
        await expect(item(page, mountA)).toHaveAttribute("aria-expanded", "false");
        // 展开垫高的目录并滚回顶：会话根在视野外，切换之后才看得出“滚进视野”。
        await item(page, "project://pad").click();
        await expect(item(page, "project://pad")).toHaveAttribute("aria-expanded", "true");
        await scrollTree("top");
        await expect.poll(() => inView(mountA)).toBe(false);
        await switchTo(page, "先打个招呼");
        await expect.poll(() => sessionOrder(page)).toEqual([mountA, mountB]);
        await expect(item(page, mountA)).toHaveAttribute("data-explorer-current");
        await expect(item(page, mountB)).not.toHaveAttribute("data-explorer-current");
        await expect(item(page, mountA)).toHaveAttribute("aria-expanded", "true");
        await expect(item(page, `${mountA}/home`)).toHaveAttribute("aria-expanded", "true");
        await expect.poll(() => inView(mountA)).toBe(true);
        // 收起垫高的目录，后面按地址找行。
        await scrollTree("top");
        await item(page, "project://pad").click();
        await expect(item(page, "project://pad")).toHaveAttribute("aria-expanded", "false");

        // 关掉跟随：两个会话都收起，切到 B，只有排序与圆点变。
        const settingsFile = join(agentState, "settings.json");
        const original = await readFile(settingsFile, "utf8");
        try {
            await writeFile(settingsFile, JSON.stringify({...JSON.parse(original), "nbook.explorer/followConversation": false}));
            await item(page, mountA).click();
            await expect(item(page, mountA)).toHaveAttribute("aria-expanded", "false");
            await expect(item(page, mountB)).toHaveAttribute("aria-expanded", "true");
            await item(page, mountB).click();
            await expect(item(page, mountB)).toHaveAttribute("aria-expanded", "false");
            await switchTo(page, "写 z.md");
            await expect.poll(() => sessionOrder(page)).toEqual([mountB, mountA]);
            await expect(item(page, mountB)).toHaveAttribute("data-explorer-current");
            await expect(item(page, mountA)).not.toHaveAttribute("data-explorer-current");
            await settle(page);
            await expect(item(page, mountB)).toHaveAttribute("aria-expanded", "false");
            await expect(item(page, mountA)).toHaveAttribute("aria-expanded", "false");
        } finally {
            await writeFile(settingsFile, original);
        }
    });

    test("Bot 根（files-explorer 验收 38）：根叫“Bot”不带锁，挂载点写“星璃”，下面是 persona.md、memory/ 与头像、没有凭据文件；改 persona.md 保存落盘；星璃行不能改名删除而 memory/ 可以；头像删不掉并提示；编辑区标签的“在资源管理器中显示”揭示 bots:// 的地址", async ({page}) => {
        const botDir = join(agentState, "bots", "lyra");
        const avatar = (await readdir(botDir)).find((name) => name.startsWith("avatar."));
        expect(avatar).toBeDefined();
        await page.goto(new URL("/?project=book", agentServer.url).href);
        await expect(tree(page)).toBeVisible();

        await expect(label(page, "bots://")).toHaveText("Bot");
        await expect(item(page, "bots://")).not.toHaveAttribute("data-explorer-readonly");
        await expect(item(page, "bots://").locator("[data-explorer-mark=\"只读\"]")).toHaveCount(0);
        // 组首仍在会话根上，Bot 根不是组首。
        await expect(item(page, "bots://")).not.toHaveAttribute("data-explorer-group-start");
        await expand(page, "bots://");
        await expect(label(page, "bots://lyra")).toHaveText("星璃");
        await expand(page, "bots://lyra");
        for (const name of ["persona.md", "memory", avatar as string]) await expect(item(page, `bots://lyra/${name}`)).toBeVisible();
        await expect(item(page, "bots://lyra/.created.json")).toHaveCount(0);
        // 没有调淡的条目：调淡的条目带只读标记（上面三行都在页面上，不是空集）。
        await expect(page.locator("[data-explorer-row^=\"bots://lyra/\"][data-explorer-readonly]")).toHaveCount(0);

        // 菜单：星璃行没有改名与删除，memory/ 有新建、改名与删除（memory/ 的菜单有这些项，星璃行没有的不是空菜单）。
        const has = (names: string[], name: string) => names.some((entry) => entry.startsWith(name));
        const mountMenu = await menuItems(page, "bots://lyra");
        for (const name of ["重命名", "删除"]) expect(has(mountMenu, name)).toBe(false);
        const memoryMenu = await menuItems(page, "bots://lyra/memory");
        for (const name of ["新建文件", "重命名", "删除"]) expect(has(memoryMenu, name)).toBe(true);

        // 双击 persona.md 改一句并保存：磁盘上是新内容。
        await item(page, "bots://lyra/persona.md").dblclick();
        const tab = page.locator("[data-editor-tab][aria-selected='true']");
        await expect(tab).toHaveAttribute("title", "bots://lyra/persona.md");
        const prose = page.locator("[data-editor-group-active] [data-editor-kind='nbook.editor.markdown']:visible [data-editor-prose]");
        await prose.locator("p").last().click();
        await expect(prose).toBeFocused();
        await page.keyboard.press("Control+End");
        await page.keyboard.type("她说话时总带一点慢半拍的笑意。");
        await page.keyboard.press("Control+s");
        await expect.poll(() => readFile(join(botDir, "persona.md"), "utf8")).toContain("她说话时总带一点慢半拍的笑意。");

        // 揭示：收起 Bot 根后从标签右键“在资源管理器中显示”，祖先逐层展开、persona.md 被选中。
        await item(page, "bots://").click();
        await expect(item(page, "bots://")).toHaveAttribute("aria-expanded", "false");
        await expect(item(page, "bots://lyra/persona.md")).toHaveCount(0);
        await tab.click({button: "right"});
        await page.getByRole("menuitem", {name: "在资源管理器中显示"}).click();
        await expect(item(page, "bots://")).toHaveAttribute("aria-expanded", "true");
        await expect(item(page, "bots://lyra")).toHaveAttribute("aria-expanded", "true");
        await expect(item(page, "bots://lyra/persona.md")).toHaveAttribute("aria-selected", "true");

        // 头像文件只经“Bot”页改：删除有失败提示，文件还在。
        await pick(page, `bots://lyra/${avatar as string}`);
        await page.keyboard.press("Delete");
        const dialog = page.getByRole("alertdialog");
        await expect(dialog).toContainText(`bots://lyra/${avatar as string}`);
        await dialog.getByRole("button", {name: "删除"}).click();
        await expect(page.locator("[data-explorer-notice], [data-explorer-report]")).toBeVisible();
        expect(await lstat(join(botDir, avatar as string)).then(() => true, () => false)).toBe(true);
        await expect(item(page, `bots://lyra/${avatar as string}`)).toBeVisible();
    });

    test("用户资产根里没有 bot 的东西（memory 已知限制里搬迁的一条、验收 7）：展开 user:// 有自己的文件，没有 bots 目录，也没有 .removed- 开头的墓碑；bot 的文件只在“Bot”根下", async ({page}) => {
        // 先放一个用户文件：根里有别的条目，下面“没有 bots”才不是对着空根断言。
        await writeFile(join(agentState, "user", "notes.md"), "用户自己的笔记\n");
        await page.goto(new URL("/?project=book", agentServer.url).href);
        await expect(tree(page)).toBeVisible();
        await expand(page, "user://");
        await expect(item(page, "user://notes.md")).toBeVisible();
        const names = await page.locator("[data-explorer-row^=\"user://\"] [data-explorer-label]").evaluateAll((labels) => labels.map((node) => node.textContent ?? ""));
        expect(names).toContain("notes.md");
        expect(names.filter((name) => name === "bots" || name.startsWith(".removed-"))).toEqual([]);
        await expect(item(page, "user://bots")).toHaveCount(0);
        // 同一批文件在 Bot 根下只出现一次。
        await expand(page, "bots://");
        await expect(item(page, "bots://lyra")).toBeVisible();
    });

    const composer = (page: Page) => page.locator("[data-agent-composer]");
    /** 输入框里的引用小块：`[名字](地址)` 在编辑器里画成一块，地址在 title 里（“引用：名字 · 地址”）。 */
    const references = (page: Page) => chatInput(page).locator("[data-inline-chip=\"reference\"]");
    const openTitles = (page: Page) => page.locator("[data-editor-tab]").evaluateAll((tabs) => tabs.map((tab) => tab.getAttribute("title")));
    const centerOf = async (locator: Locator): Promise<{x: number; y: number}> => {
        const box = await locator.boundingBox();
        if (box === null) throw new Error("目标不在页面上");
        return {x: box.x + box.width / 2, y: box.y + box.height / 2};
    };

    test("拖到输入框插引用（conversation.md 输出 28、files-explorer.md 拖动）：拖在输入框上画落点、拖离撤掉；放下插入引用、焦点进输入框、不开标签；文件夹的链接文字是文件夹名；拖到消息列表或编辑区仍是打开", async ({page}) => {
        await openConversationAt(page, agentServer.url);
        const id = await startSessionWith(page, "plan.md", "# 计划\n");
        // 再写一个子目录里的文件，home/ 下有一个文件夹可拖。
        // notes/ 还不存在：父目录取不到的写入不算只写自有目录（permissions.md 输出 26），仍要批准。
        await model.script({tool: "write", args: {path: "session://notes/n.md", content: "# 笔记\n"}}, "notes 写好了");
        await sendMessage(page, "写 notes/n.md");
        await approveWrites(page, 1);
        await expect(page.getByText("notes 写好了")).toBeVisible();
        const file = `sessions://${id}/home/plan.md`;
        const folder = `sessions://${id}/home/notes`;
        await expect(item(page, file)).toBeVisible();
        await expect(item(page, folder)).toBeVisible();
        await expect(references(page)).toHaveCount(0);
        const tabsBefore = await openTitles(page);

        // 拖在输入框上：落点画在输入框根上；挪到编辑区或消息列表上撤掉，回到输入框上再画。
        const start = await center(page, file);
        await page.mouse.move(start.x, start.y);
        await page.mouse.down();
        await page.mouse.move(start.x, start.y + 8, {steps: 2});
        await page.mouse.move((await centerOf(composer(page))).x, (await centerOf(composer(page))).y, {steps: 8});
        await expect(composer(page)).toHaveAttribute("data-agent-reference-drop");
        await page.mouse.move((await centerOf(page.locator("[data-agent-stream]"))).x, (await centerOf(page.locator("[data-agent-stream]"))).y, {steps: 6});
        await expect(composer(page)).not.toHaveAttribute("data-agent-reference-drop");
        await page.mouse.move((await centerOf(page.locator("[data-editor-group]").first())).x, (await centerOf(page.locator("[data-editor-group]").first())).y, {steps: 6});
        await expect(composer(page)).not.toHaveAttribute("data-agent-reference-drop");
        await page.mouse.move((await centerOf(composer(page))).x, (await centerOf(composer(page))).y, {steps: 8});
        await expect(composer(page)).toHaveAttribute("data-agent-reference-drop");
        await page.mouse.up();

        // 放下：反馈撤了，引用在输入框里，焦点在输入框里，没有开标签。
        await expect(composer(page)).not.toHaveAttribute("data-agent-reference-drop");
        await expect(references(page)).toHaveCount(1);
        await expect(references(page).first()).toHaveAttribute("title", `引用：plan.md · ${file}`);
        await expect(references(page).first().locator("[data-inline-chip-label], .nb-chip__label").first()).toHaveText("plan.md");
        await expect(chatInput(page)).toBeFocused();
        expect(await openTitles(page)).toEqual(tabsBefore);

        // 文件夹：链接文字是文件夹名。
        await dragRow(page, folder, await centerOf(composer(page)));
        await expect(composer(page)).toHaveAttribute("data-agent-reference-drop");
        await page.mouse.up();
        await expect(references(page)).toHaveCount(2);
        await expect(references(page).nth(1)).toHaveAttribute("title", `引用：notes · ${folder}`);
        await expect(chatInput(page)).toBeFocused();
        expect(await openTitles(page)).toEqual(tabsBefore);

        // 拖到消息列表：不插引用，也不画输入框的落点。消息列表在右侧面板里，外壳对面板没有落点（与拖到资源管理器的面板头同），放下什么都不发生。
        await dragRow(page, file, await centerOf(page.locator("[data-agent-stream]")));
        await expect(composer(page)).not.toHaveAttribute("data-agent-reference-drop");
        await expect(page.locator("[data-drop-kind]:not([data-drop-kind=\"\"])")).toHaveCount(0);
        await page.mouse.up();
        await expect(references(page)).toHaveCount(2);
        expect(await openTitles(page)).toEqual(tabsBefore);

        // 拖到编辑区：同样打开，不插引用。
        const second = `sessions://${id}/home/notes/n.md`;
        await expand(page, folder);
        await expect(item(page, second)).toBeVisible();
        const group = page.locator("[data-editor-group]").first();
        await dragRow(page, second, await centerOf(group));
        await expect(page.locator("[data-drop-kind=\"center\"]")).toBeVisible();
        await expect(composer(page)).not.toHaveAttribute("data-agent-reference-drop");
        await page.mouse.up();
        await expect.poll(() => openTitles(page)).toContain(second);
        await expect(references(page)).toHaveCount(2);
    });

    test("右键“引用到对话”（conversation.md 输出 28）：文件行的菜单里有，点了引用插进输入框、焦点在输入框里；根行没有；消息视图没有画出来时先展开它再插", async ({page}) => {
        // 刚打开页面，对话还没带到前面：消息视图没有画着的输入框。
        await page.goto(new URL("/?project=book", agentServer.url).href);
        await expect(tree(page)).toBeVisible();
        await expect(item(page, "project://a.md")).toBeVisible();
        await expect(composer(page)).toHaveCount(0);
        // 根行没有这一项（对照：同一个菜单里有别的项，不是空菜单）。
        const rootMenu = await menuItems(page, "project://");
        expect(rootMenu.length).toBeGreaterThan(0);
        expect(rootMenu.some((entry) => entry.startsWith("引用到对话"))).toBe(false);

        await item(page, "project://a.md").click({button: "right"});
        await page.getByRole("menuitem", {name: "引用到对话"}).click();
        await expect(composer(page)).toBeVisible();
        await expect(references(page)).toHaveCount(1);
        await expect(references(page).first()).toHaveAttribute("title", "引用：a.md · project://a.md");
        await expect(chatInput(page)).toBeFocused();

        // 对话已经画着：再引用一个会话里的文件，接在后面。
        const mount = `sessions://${sessionId}`;
        await expand(page, "sessions://");
        await expand(page, mount);
        await expand(page, `${mount}/home`);
        const address = `${mount}/home/x.md`;
        await item(page, address).click({button: "right"});
        await page.getByRole("menuitem", {name: "引用到对话"}).click();
        await expect(references(page)).toHaveCount(2);
        await expect(references(page).nth(1)).toHaveAttribute("title", `引用：x.md · ${address}`);
        await expect(chatInput(page)).toBeFocused();
    });
});
