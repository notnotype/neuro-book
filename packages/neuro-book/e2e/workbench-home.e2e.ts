/**
 * 主工作台首页的验收（生产构建的后端与前端，本机 Chrome）：标签放不下时怎么滚、全部标签的名单、连续关闭、分屏与合并
 * （docs/specs/workbench/editor.md 输出 75 到 77、验收 56、57），章节标签写章名（输出 78、验收 58）、面包屑整段收起（输出 60、验收 59），三座浮岛的对齐（docs/specs/ui/workbench-shell.md 输出 50、验收 50），
 * 米黄与缃黄各自的亮暗（docs/specs/theme/skins.md 输出 20、验收 20）。过渡的中间帧在 `workbench-motion.e2e.ts`。
 */

import {randomUUID} from "node:crypto";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {enterIdeMode, startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";
import {tabBarLook} from "./support/tabs";

let tmp = "";
let stateRoot = "";
let server: ProductServer;

/** 长短不一的名字：全宽、收窄和放不下要横向滚动都遇得到。 */
const NAMES = ["第一章 归途", "第二章 旧信里的地图", "第三章 雨夜", "第四章 码头上的陌生人与三封没有寄出的信", "第五章 灯", "第六章 回声", "第七章 一场迟到的审判", "第八章 北风", "第九章 守塔人的账本", "第十章 潮水退去以后", "第十一章 门", "第十二章 无人认领的行李", "第十三章 归还", "第十四章 夜航", "第十五章 尾声"];
/** 作品的章节：第 3 章没有章名，第 2、4 章重名。 */
const CHAPTERS = ["00001-好哥哥真难当.md", "00002-雨.md", "00003-.md", "00004-雨.md"];
const chapterAddress = (name: string): string => `project://manuscripts.binder/${name}`;
const fileOf = (name: string): string => `${name}.md`;

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "workbench-home");
    const projectDir = join(tmp, "Book");
    stateRoot = join(tmp, "state");
    const id = randomUUID();
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    await writeFile(join(projectDir, ".nbook/project.json"), JSON.stringify({schema: 1, id}));
    await mkdir(join(projectDir, "notes"), {recursive: true});
    for (const name of NAMES) await writeFile(join(projectDir, "notes", fileOf(name)), `${name}的正文。\n`);
    await mkdir(join(projectDir, "manuscripts.binder"), {recursive: true});
    for (const name of CHAPTERS) await writeFile(join(projectDir, "manuscripts.binder", name), "# 起\n\n正文。\n");
    await writeFile(join(projectDir, "manuscripts.binder/binder.xml"), '<binder nextId="5"><chapter id="1"/><chapter id="2"/><chapter id="3"/><chapter id="4"/></binder>');
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: projectDir}]}));
    server = await startProductServer(stateRoot);
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const heads = (page: Page) => page.locator("[data-editor-group-head]");
const activeHead = (page: Page) => page.locator("[data-editor-group-head-active]");
const tabs = (page: Page) => activeHead(page).locator("[data-editor-tab]");
const tab = (page: Page, name: string) => tabs(page).filter({hasText: name});
const allTabs = (page: Page) => activeHead(page).locator("[data-editor-all-tabs]");
const strip = (page: Page) => tabBarLook(activeHead(page).locator("[data-editor-tabs]"));

async function open(page: Page, width = 1440): Promise<void> {
    await page.setViewportSize({width, height: 900});
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    const folder = page.locator('[data-explorer-row="project://notes"]');
    await expect(folder).toBeVisible();
    if (await folder.getAttribute("aria-expanded") !== "true") await folder.click();
    // 第一次打开作品时有一张“欢迎”，它会算进张数。
    const close = page.locator("[data-editor-tab-close]");
    while (await close.count() > 0) {
        const left = await close.count();
        await close.first().click();
        await expect(close).toHaveCount(left - 1);
    }
}

async function openTabs(page: Page, count: number): Promise<void> {
    for (const name of NAMES.slice(0, count)) {
        await page.locator(`[data-explorer-row="project://notes/${fileOf(name)}"]`).dblclick();
        await expect(tab(page, name)).toHaveAttribute("aria-selected", "true");
    }
}

for (const count of [2, 7, 15]) {
    test(`${String(count)} 个标签：始终一行、互不覆盖，选中的完整可见；放不下才滚动，才有“全部标签”按钮`, async ({page}) => {
        await open(page);
        await openTabs(page, count);
        await expect.poll(async () => (await strip(page)).tabs.find((entry) => entry.active)?.seen).toBe(true);
        const seen = await strip(page);
        expect(seen).toMatchObject({rows: 1, overlaps: 0});
        expect(seen.tabs).toHaveLength(count);
        const active = seen.tabs.find((entry) => entry.active);
        // 名字显示全，或者已经到一张标签的上限 224px（输出 76）。
        expect(active?.name).toBe(fileOf(NAMES[count - 1] as string));
        expect(active?.cut === false || (active?.right ?? 0) - (active?.left ?? 0) >= 223.5).toBe(true);
        // 没选中的收窄，不低于 120px；名字短的按全宽。
        for (const entry of seen.tabs) if (entry.cut && !entry.active) expect(entry.right - entry.left).toBeGreaterThanOrEqual(119.5);
        // 标题动作先让：摆得下时按钮露着，摆不下时都收进“⋯”，标签栏右边不空着一块。
        const buttons = activeHead(page).locator("[data-title-action-key]");
        if (count === 2) {
            expect(seen.tabs.map((entry) => entry.cut)).toEqual([false, false]);
            await expect(buttons).not.toHaveCount(0);
        } else {
            await expect(buttons).toHaveCount(0);
            await expect(activeHead(page).locator("[data-title-actions-more]")).toBeVisible();
        }
        if (count === 15) expect(seen.scroll.most).toBeGreaterThan(0);
        await expect(allTabs(page)).toHaveCount(seen.scroll.most > 0 ? 1 : 0);
    });
}

test("放不下时：滚轮横着滚，“全部标签”名单写全部名字、当前项打勾，选一个就打开并滚到可见；Home、End 与方向键走到的都完整可见并有焦点", async ({page}) => {
    await open(page);
    await openTabs(page, 15);
    const fullySeen = (index: number) => expect.poll(async () => (await strip(page)).tabs[index]?.seen).toBe(true);
    await tabs(page).last().focus();
    await page.keyboard.press("Home");
    await expect(tabs(page).first()).toBeFocused();
    await expect(tabs(page).first()).toHaveAttribute("aria-selected", "true");
    await expect.poll(async () => (await strip(page)).scroll.left).toBe(0);

    await tabs(page).first().hover();
    await page.mouse.wheel(0, 300);
    await expect.poll(async () => (await strip(page)).scroll.left).toBeGreaterThan(200);

    await allTabs(page).click();
    const entries = page.getByRole("menu").getByRole("menuitemradio");
    await expect(entries).toHaveCount(15);
    await expect(entries.first()).toHaveAttribute("aria-checked", "true");
    expect((await entries.allTextContents()).map((name) => name.trim())).toEqual(NAMES.slice(0, 15).map(fileOf));
    await entries.last().click();
    await expect(tabs(page).last()).toHaveAttribute("aria-selected", "true");
    await fullySeen(14);
    await expect(page.locator("[data-editor-group-active] [data-editor-prose]:visible")).toContainText("第十五章 尾声的正文");

    // 当前项在名单末尾：打开就滚到它。
    await allTabs(page).click();
    await expect(entries.last()).toHaveAttribute("aria-checked", "true");
    await expect(entries.last()).toBeInViewport({ratio: 0.9});
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);

    await tabs(page).last().focus();

    await page.keyboard.press("Home");
    for (let step = 1; step < 15; step += 1) {
        await page.keyboard.press("ArrowRight");
        await expect(tabs(page).nth(step)).toBeFocused();
        await fullySeen(step);
    }
    await page.keyboard.press("ArrowRight");
    await expect(tabs(page).first()).toBeFocused();
});

test("拖标签到标签条的一端：条自己滚过去，放在滚出来的位置上", async ({page}) => {
    await open(page);
    await openTabs(page, 15);
    await tabs(page).last().focus();
    await page.keyboard.press("Home");
    await expect.poll(async () => (await strip(page)).scroll.left).toBe(0);
    const source = await tabs(page).nth(1).boundingBox();
    const bar = await activeHead(page).locator('[data-tab-row="normal"]').boundingBox();
    if (source === null || bar === null) throw new Error("没有标签条");
    const y = source.y + source.height / 2;
    await page.mouse.move(source.x + 40, y);
    await page.mouse.down();
    await page.mouse.move(source.x + 60, y, {steps: 3});
    await page.mouse.move(bar.x + bar.width - 6, y, {steps: 8});
    await expect.poll(async () => {
        const {left, most} = (await strip(page)).scroll;
        return most > 0 && left >= most - 2;
    }).toBe(true);
    await page.mouse.up();
    await expect.poll(async () => (await tabs(page).locator("[data-editor-tab-label]").allTextContents()).indexOf(fileOf(NAMES[1] as string))).toBeGreaterThanOrEqual(12);
});

test("连续关闭：指针不动连点三次，关掉三张不同的标签，每次之后指针下仍是关闭按钮；离开标签栏后重新摆匀", async ({page}) => {
    await open(page);
    await openTabs(page, 7);
    await tab(page, NAMES[1] as string).click();
    const close = activeHead(page).locator("[data-editor-tab-close]");
    const target = await tab(page, NAMES[1] as string).locator("xpath=..").locator("[data-editor-tab-close]").boundingBox();
    if (target === null) throw new Error("没有关闭按钮");
    const at = {x: target.x + target.width / 2, y: target.y + target.height / 2};
    await page.mouse.move(at.x, at.y);
    for (let left = 6; left > 3; left -= 1) {
        const under = () => page.evaluate(({x, y}) => document.elementFromPoint(x, y)?.closest("[data-editor-tab-close]")?.getAttribute("data-editor-tab-close") ?? null, at);
        const id = await under();
        expect(id).not.toBeNull();
        await page.mouse.down();
        await page.mouse.up();
        await expect(close).toHaveCount(left);
        await expect(activeHead(page).locator(`[data-editor-tab-close="${id ?? ""}"]`)).toHaveCount(0);
        await expect.poll(under).not.toBeNull();
    }
    await page.locator("[data-editor-group-active] [data-editor-content]").hover();
    await expect.poll(async () => (await strip(page)).tabs.find((entry) => entry.active)?.cut).toBe(false);
    const settled = await strip(page);
    expect(settled).toMatchObject({overlaps: 0});
    expect(settled.tabs).toHaveLength(4);
});

test("分屏：两张纸在同一座岛上，中间的缝露出岛的底色；各组的标签各摆各的；关掉一组后剩下的占满", async ({page}) => {
    await open(page);
    await openTabs(page, 3);
    const look = () => page.evaluate(() => {
        const heads = [...document.querySelectorAll<HTMLElement>("[data-editor-group-head]")].sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
        return heads.map((head) => {
            const card = document.querySelector<HTMLElement>(`[data-shell-card="${head.dataset.editorGroupHead ?? ""}"]`)!;
            const paper = document.querySelector<HTMLElement>(`[data-editor-group="${head.dataset.editorGroupHead ?? ""}"]`)!.getBoundingClientRect();
            const style = getComputedStyle(card);
            return {left: paper.left, right: paper.right, top: paper.top, base: style.backgroundColor, corners: [style.borderTopLeftRadius, style.borderTopRightRadius]};
        });
    });
    const [whole] = await look();
    // 三个长名字占满了标签栏，“向右拆分”收在“⋯”里：用按键。
    await tabs(page).last().focus();
    await page.keyboard.press("Control+\\");
    await expect(heads(page)).toHaveCount(2);
    await expect(page.locator("[data-moving]")).toHaveCount(0);
    const [left, right] = await look();
    expect(right?.top).toBe(left?.top);
    // 分屏的列宽可以落在半个像素上，缝是 5px（docs/specs/ui/workbench-layout.md 输出 52）。
    expect(Math.abs((right?.left ?? 0) - (left?.right ?? 0) - 5)).toBeLessThanOrEqual(1);
    // 新组占一半；两边的内边距不同，差几个像素。
    const widthOf = (paper: typeof left): number => (paper?.right ?? 0) - (paper?.left ?? 0);
    expect(Math.abs(widthOf(left) - widthOf(right))).toBeLessThanOrEqual(10);
    expect(right?.base).toBe(left?.base);
    // 一座岛：只有最外面的角是圆的。
    expect(left?.corners[1]).toBe("0px");
    expect(right?.corners[0]).toBe("0px");
    expect(left?.corners[0]).not.toBe("0px");
    expect(right?.corners[1]).not.toBe("0px");
    // 缝里画出来的是岛的底色，不是窗体底。
    const gap = await page.evaluate(({x, y}) => {
        const chain = document.elementsFromPoint(x, y).map((element) => [getComputedStyle(element).backgroundColor, getComputedStyle(element, "::before").backgroundColor]).flat();
        return chain.find((color) => color !== "rgba(0, 0, 0, 0)" && color !== "") ?? null;
    }, {x: ((left?.right ?? 0) + (right?.left ?? 0)) / 2, y: (left?.top ?? 0) + 200});
    expect(gap).toBe(left?.base);

    await tabs(page).first().focus();
    await page.keyboard.press("Delete");
    await expect(heads(page)).toHaveCount(1);
    await expect(page.locator("[data-moving]")).toHaveCount(0);
    expect(await look()).toEqual([whole]);
});

test("章节的标签写章名，和章节目录一样：没有章名的写第几章，重名的附第几章；悬停提示是完整地址；读屏名称与“全部标签”的名单跟着", async ({page}) => {
    await open(page);
    const folder = page.locator('[data-explorer-row="project://manuscripts.binder"]');
    if (await folder.getAttribute("aria-expanded") !== "true") await folder.click();
    const labels = () => tabs(page).locator("[data-editor-tab-label]").allTextContents();
    for (const name of CHAPTERS.slice(0, 3)) {
        await page.locator(`[data-explorer-row="${chapterAddress(name)}"]`).dblclick();
        await expect(activeHead(page).locator(`[data-editor-tab][title="${chapterAddress(name)}"]`)).toHaveAttribute("aria-selected", "true");
    }
    await expect.poll(labels).toEqual(["好哥哥真难当", "雨", "第 3 章"]);
    await expect(activeHead(page).locator("[data-editor-tab-hint]")).toHaveCount(0);
    await page.locator(`[data-explorer-row="${chapterAddress(CHAPTERS[3]!)}"]`).dblclick();
    await expect.poll(labels).toEqual(["好哥哥真难当", "雨", "第 3 章", "雨"]);
    await expect(activeHead(page).locator("[data-editor-tab-hint]")).toHaveText(["第 2 章", "第 4 章"]);
    await expect(activeHead(page).getByRole("button", {name: "关闭 第 3 章"})).toHaveCount(1);

    // 再开几份文件，放不下时“全部标签”的名单里照样写章名与第几章。
    await openTabs(page, 9);
    await allTabs(page).click();
    const names = await page.getByRole("menuitemradio").allTextContents();
    expect(names.map((name) => name.trim())).toEqual(expect.arrayContaining(["好哥哥真难当", "雨 · 第 2 章", "第 3 章"]));
    await page.keyboard.press("Escape");

    // 左边的章节目录写的是同样的名字。
    await page.locator('[data-titlebar-mode-switch] [data-value="scene"]').click();
    await expect(page.locator("[data-chapters-view] [data-chapter] .chapters-row__name")).toHaveText(["好哥哥真难当", "雨", "第 3 章", "雨"]);
});

test("面包屑放不下时整段收起：先收中间的目录，再只留最后一段，再不显示；任何宽度都没有半截的字，宽回来时恢复", async ({page}) => {
    await open(page);
    const folder = page.locator('[data-explorer-row="project://manuscripts.binder"]');
    if (await folder.getAttribute("aria-expanded") !== "true") await folder.click();
    await page.locator(`[data-explorer-row="${chapterAddress(CHAPTERS[0]!)}"]`).dblclick();
    await activeHead(page).locator("[data-editor-toolbar-toggle]").click();
    const crumbs = page.locator("[data-editor-group-active] [data-editor-breadcrumbs]");
    await expect(crumbs).toBeVisible();
    const look = () => crumbs.evaluate((nav) => {
        const box = nav.getBoundingClientRect();
        const shown = [...nav.querySelectorAll<HTMLElement>("button, [data-crumb-arrow], [data-crumb=more]")].filter((element) => element.getClientRects().length > 0);
        return {
            kinds: shown.filter((element) => element.matches("button")).map((element) => element.dataset.breadcrumbSegment ?? ""),
            more: shown.some((element) => element.dataset.crumb === "more"),
            cut: shown.filter((element) => element.getBoundingClientRect().right > box.right + 0.5 || element.scrollWidth > element.clientWidth + 1).length,
            arrowFirst: shown[0]?.dataset.crumbArrow !== undefined,
        };
    });
    const whole = ["root", "dir", "file", "heading"];
    const seen = new Set<string>();
    const widths = Array.from({length: 24}, (_, index) => 1900 - index * 50);
    for (const width of [...widths, ...widths.toReversed()]) {
        await page.setViewportSize({width, height: 900});
        await expect.poll(async () => (await look()).cut).toBe(0);
        const now = await look();
        expect(now.arrowFirst).toBe(false);
        expect([whole, ["root", "file", "heading"], ["heading"], []]).toContainEqual(now.kinds);
        expect(now.more).toBe(now.kinds.length === 3);
        seen.add(now.kinds.join(" "));
    }
    expect((await look()).kinds).toEqual(whole);
    expect(seen.size).toBeGreaterThanOrEqual(3);
});

for (const width of [1440, 1280]) {
    test(`${String(width)} 宽：三座岛顶边齐平、左右留 5px、岛间 5px；岛顶一行的文字同一条中线；标题栏与状态栏的高度`, async ({page}) => {
        await open(page, width);
        await openTabs(page, 2);
        const seen = await page.evaluate(() => {
            const rect = (element: Element) => element.getBoundingClientRect();
            // 一列里的几节拼成一张：按左边归成一列，上下取最外面的。
            const columns = new Map<number, {id: string; left: number; right: number; top: number; bottom: number}>();
            for (const card of document.querySelectorAll<HTMLElement>("[data-shell-card]")) {
                const {left, right, top, bottom, width, height} = rect(card);
                if (width === 0 || height === 0) continue;
                const column = columns.get(left);
                columns.set(left, {id: column?.id ?? card.dataset.shellCard ?? "", left, right, top: Math.min(top, column?.top ?? top), bottom: Math.max(bottom, column?.bottom ?? bottom)});
            }
            const middle = (element: Element | null) => {
                if (element === null) return null;
                const range = document.createRange();
                range.selectNodeContents(element);
                const {top, height} = range.getBoundingClientRect();
                return top + height / 2;
            };
            return {
                cards: [...columns.values()].sort((a, b) => a.left - b.left),
                titlebar: rect(document.querySelector("[data-workbench-titlebar]")!).height,
                status: rect(document.querySelector("[data-workbench-status-bar]")!).height,
                // 侧栏叠着几节时每节的头是 36px，和编辑区标签同一中线的是右栏最上面一节（docs/specs/ui/workbench-layout.md 输出 52 的“岛顶行”）。
                title: middle(document.querySelector("[data-panel-head=\"section:nbook.agent.conversation\"] [data-panel-tab]")),
                tab: middle(document.querySelector("[data-editor-tab][aria-selected=true] [data-editor-tab-label]")),
                strip: rect(document.querySelector("[data-editor-tabs]")!).height,
                // 岛的软边画在卡片外面，留白从它的外沿算。
                line: Number.parseFloat(getComputedStyle(document.querySelector("[data-workbench-surface]")!).getPropertyValue("--shell-island-line-width")) || 0,
            };
        });
        expect(seen).toMatchObject({titlebar: 44, status: 28, strip: 40});
        expect(new Set(seen.cards.map((card) => card.top)).size).toBe(1);
        expect(new Set(seen.cards.map((card) => card.bottom)).size).toBe(1);
        const {line} = seen;
        expect(seen.cards[0]).toMatchObject({left: 5 + line, top: 44 + line});
        expect(seen.cards.at(-1)?.right).toBe(width - 5 - line);
        const editor = seen.cards.findIndex((card) => card.id === "g0");
        expect((seen.cards[editor]?.left ?? 0) - (seen.cards[editor - 1]?.right ?? 0)).toBe(5 + 2 * line);
        expect((seen.cards[editor + 1]?.left ?? 0) - (seen.cards[editor]?.right ?? 0)).toBe(5 + 2 * line);
        expect(Math.abs((seen.title ?? 0) - (seen.tab ?? 0))).toBeLessThanOrEqual(1);
        // 新用户的缺省栏宽（docs/specs/ui/workbench-layout.md 输出 6）：整座岛连侧轨，左约 320、右约 385（缝在正中，岛边落在半个像素上）。
        expect(Math.abs((seen.cards[editor - 1]?.right ?? 0) - (seen.cards[0]?.left ?? 0) + 2 * line - 320)).toBeLessThanOrEqual(2);
        expect(Math.abs((seen.cards.at(-1)?.right ?? 0) - (seen.cards[editor + 1]?.left ?? 0) + 2 * line - 385)).toBeLessThanOrEqual(2);
    });
}

test("米黄是缺省主题、缃黄可以换上；各自的亮色与深色，正文那张纸与选中的标签同色，窗体、岛、纸三档分得开", async ({page}) => {
    const settings = join(stateRoot, "settings.json");
    const surfaces = () => page.evaluate(() => {
        const color = (element: Element | null) => (element === null ? "" : getComputedStyle(element).backgroundColor);
        const probe = document.createElement("div");
        document.body.append(probe);
        probe.style.background = "var(--shell-ground)";
        const ground = color(probe);
        probe.remove();
        return {
            scheme: document.documentElement.dataset.nbAppearance,
            ground,
            island: color(document.querySelector('[data-shell-card="g0"]')),
            leftRail: color(document.querySelector('[data-rail="sidebar"]')),
            leftPanel: color(document.querySelector('[data-panel-name="sidebar"]')),
            rightPanel: color(document.querySelector('[data-panel-name="auxiliarybar"]')),
            rightRail: color(document.querySelector('[data-rail="auxiliarybar"]')),
            rightCover: color(document.querySelector("[data-messages-cover]")),
            paper: color(document.querySelector("[data-editor-group-active]")),
            page: color(document.querySelector("[data-editor-tab][aria-selected=true]")!.parentElement!.querySelector(".nb-tab-marker")),
        };
    });
    try {
        await page.emulateMedia({colorScheme: "light"});
        await open(page);
        await openTabs(page, 3);
        const seen: string[] = [];
        for (const theme of [null, "xiang"]) {
            for (const appearance of ["light", "dark"]) {
                await writeFile(settings, JSON.stringify({...(theme === null ? {} : {"nbook.workbench/theme": theme}), "nbook.workbench/appearance": appearance}));
                await expect.poll(async () => {
                    const look = await surfaces();
                    return look.scheme === appearance && !seen.includes(look.paper);
                }).toBe(true);
                const look = await surfaces();
                expect(look.page).toBe(look.paper);
                expect([look.leftRail, look.leftPanel, look.rightPanel, look.rightRail]).toEqual([look.island, look.island, look.island, look.island]);
                expect(["", "rgba(0, 0, 0, 0)", "transparent"]).toContain(look.rightCover);
                expect(new Set([look.ground, look.island, look.paper]).size).toBe(3);
                seen.push(look.paper);
                // 换主题不动标签。
                await expect(tabs(page)).toHaveCount(3);
                await expect(tabs(page).last()).toHaveAttribute("aria-selected", "true");
            }
        }
        expect(seen[0]).toBe("rgb(255, 253, 247)");

        // 平铺的主题换回来：入口跟着岛的软边横挪了，活动栏按下的底色仍盖在按钮上。
        const offset = () => page.evaluate(() => {
            const band = document.querySelector('[data-rail="sidebar"] [data-tool-band]')!;
            const marker = band.querySelector("[data-tool-indicator]")!.getBoundingClientRect();
            const button = band.querySelector('[data-tool-entry][aria-pressed="true"]')!.getBoundingClientRect();
            return [marker.left - button.left, marker.top - button.top, marker.width - button.width];
        });
        for (const theme of ["macos", "nbook"]) {
            await writeFile(settings, JSON.stringify({"nbook.workbench/theme": theme, "nbook.workbench/appearance": "light"}));
            await expect(page.locator("html")).toHaveAttribute("data-nb-theme", theme);
            await expect.poll(offset).toEqual([0, 0, 0]);
        }
    } finally {
        await rm(settings, {force: true});
    }
});
