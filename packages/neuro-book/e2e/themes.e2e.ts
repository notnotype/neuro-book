/**
 * 主题皮肤（docs/specs/theme/skins.md）：本机 Chrome、真实服务，内置的“书房”。对比度是量出来的：把文字藏起来截图，拿每个像素和文字原来的颜色算。
 */

import {randomUUID} from "node:crypto";
import {createServer} from "node:http";
import type {AddressInfo} from "node:net";
import {mkdir, readdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {fileURLToPath} from "node:url";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {productPlugins} from "nbook/manifest";
import {createPluginInventory} from "nbook/plugin-platform/backend/inventory";
import {NO_INSTALLED_PLUGINS} from "nbook/plugin-platform/backend/startup";
import {NEUROBOOK_PROFILE} from "nbook/plugin-platform-profile";

import {enterIdeMode, startDevSession, startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";
import {collapseSection} from "./support/explorer";

const PACKAGE_ROOT = fileURLToPath(new URL("..", import.meta.url));
const STUDY = "nbook.theme-study.study";
const THEME = "nbook.workbench/theme";
const APPEARANCE = "nbook.workbench/appearance";

// 够宽：右栏开着时编辑区也放得下两侧。
test.use({viewport: {width: 2200, height: 1000}});

let tmp = "";
let stateRoot = "";
let projectDir = "";
let server: ProductServer;

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "themes");
    projectDir = join(tmp, "Book");
    stateRoot = join(tmp, "state");
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    const id = randomUUID();
    await writeFile(join(projectDir, ".nbook/project.json"), JSON.stringify({schema: 1, id}));
    await mkdir(join(projectDir, "notes"), {recursive: true});
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: projectDir}]}));
    await writeFile(join(projectDir, "notes/data.json"), "{\n  \"a\": 1\n}\n");
    server = await startProductServer(stateRoot);
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const settingsFile = (): string => join(stateRoot, "settings.json");
const writeSettings = (values: Readonly<Record<string, unknown>>): Promise<void> => writeFile(settingsFile(), JSON.stringify(values));
const item = (page: Page, address: string) => page.locator(`[data-explorer-row="${address}"]`);
const activeGroup = (page: Page) => page.locator("[data-editor-group-active]");
/** 活动组的头（标签条与标题动作）：在工作台的外框里，不在 `[data-editor-group]` 里面。 */
const activeHead = (page: Page) => page.locator("[data-editor-group-head-active]");
const prose = (page: Page) => activeGroup(page).locator("[data-editor-kind=\"nbook.editor.markdown\"]:visible [data-editor-prose]");
const scene = (page: Page) => activeGroup(page).locator("[data-editor-scene]");
const margin = (page: Page, side: "left" | "right") => activeGroup(page).locator(`[data-markdown-margin="${side}"]`);

async function openProject(page: Page): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
}

async function openFile(page: Page, name: string): Promise<void> {
    await expect(async () => {
        const folder = item(page, "project://notes");
        if (await folder.getAttribute("aria-expanded") !== "true") await folder.click();
        // 文件树是虚拟滚动：别的用例留下的文件多时，这一行可能还没渲染，要滚到它出现。
        if (await item(page, `project://notes/${name}`).count() === 0) {
            await folder.hover();
            await page.mouse.wheel(0, 3000);
        }
        await item(page, `project://notes/${name}`).dblclick({timeout: 3000});
        await expect(activeHead(page).locator("[data-editor-tab]").filter({hasText: name})).toBeVisible({timeout: 3000});
    }).toPass();
}

const nextFrame = (page: Page) => page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

const HIDE_TEXT = `html[data-e2e-hide-text] *, html[data-e2e-hide-text] *::before, html[data-e2e-hide-text] *::after {
    color: transparent !important; caret-color: transparent !important; text-decoration-color: transparent !important; transition: none !important;
    outline-color: transparent !important; border-color: transparent !important; box-shadow: none !important; -webkit-text-fill-color: transparent !important;
}`;

interface Measured {
    /** 文字和背景里任一像素的最差对比度。 */
    readonly worst: number;
    /** 背景的平均亮度，正向对照用。 */
    readonly mean: number;
    readonly distinct: number;
}

/** 量一个元素：先记下它里面文字的颜色，藏起文字截图，在页面里解码（不用图片库）逐像素算。 */
async function measure(page: Page, selector: string, region?: {readonly colors: ReadonlyArray<string>; readonly bottom: number; readonly above: string}): Promise<Measured> {
    const target = page.locator(selector).first();
    await expect(target).toBeVisible();
    // 图标按钮里没有文字，量它自己的颜色（图标按 currentColor 画）。给了 region 时量元素最下面 bottom 像素里 above 那个元素之上的部分（对话输入框是实心的，带着发送按钮，不是文字所在），颜色由调用方给。
    const colors = region !== undefined ? [...region.colors] : await target.evaluate((element) => {
        const found = new Set<string>();
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
            if (node.textContent?.trim() && node.parentElement !== null) found.add(getComputedStyle(node.parentElement).color);
        }
        return found.size > 0 ? [...found] : [getComputedStyle(element).color];
    });
    const full = await target.boundingBox();
    if (full === null) throw new Error(`${selector} 不可见`);
    let box = full;
    if (region !== undefined) {
        const stop = await page.locator(region.above).first().boundingBox();
        if (stop === null) throw new Error(`${region.above} 不可见`);
        const top = full.y + full.height - region.bottom;
        // 空会话里输入框可能居中在底区之上，这时避开输入框向下取底角留白区；有消息贴底时取底区顶部到输入框之间。
        if (stop.y > top) {
            box = {...full, y: top, height: stop.y - top};
        } else {
            const below = Math.max(top, stop.y + stop.height);
            box = {...full, y: below, height: Math.max(1, full.y + full.height - below)};
        }
    }
    await page.evaluate(() => document.documentElement.setAttribute("data-e2e-hide-text", ""));
    await nextFrame(page);
    const shot = await page.screenshot({clip: box, animations: "disabled"});
    await page.evaluate(() => document.documentElement.removeAttribute("data-e2e-hide-text"));
    return page.evaluate(async ({base64, colors: textColors}) => {
        const image = new Image();
        image.src = `data:image/png;base64,${base64}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext("2d", {willReadFrequently: true}) as CanvasRenderingContext2D;
        context.drawImage(image, 0, 0);
        const {data} = context.getImageData(0, 0, canvas.width, canvas.height);
        // 文字颜色可能是 color-mix 算出来的格式，让画布转成 RGBA。
        const rgba = textColors.map((color) => {
            context.clearRect(0, 0, 1, 1);
            context.fillStyle = color;
            context.fillRect(0, 0, 1, 1);
            return [...context.getImageData(0, 0, 1, 1).data] as [number, number, number, number];
        });
        const channel = (value: number): number => {
            const s = value / 255;
            return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        };
        const luminance = (r: number, g: number, b: number): number => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
        const seen = new Set<number>();
        let worst = Number.POSITIVE_INFINITY;
        let total = 0;
        for (let index = 0; index < data.length; index += 4) {
            const [r, g, b] = [data[index] as number, data[index + 1] as number, data[index + 2] as number];
            total += (r + g + b) / 3;
            const key = (r << 16) | (g << 8) | b;
            if (seen.has(key)) continue;
            seen.add(key);
            const under = luminance(r, g, b);
            for (const [tr, tg, tb, ta] of rgba) {
                const alpha = ta / 255;
                const over = luminance(tr * alpha + r * (1 - alpha), tg * alpha + g * (1 - alpha), tb * alpha + b * (1 - alpha));
                const ratio = (Math.max(under, over) + 0.05) / (Math.min(under, over) + 0.05);
                if (ratio < worst) worst = ratio;
            }
        }
        return {worst, mean: total / (data.length / 4), distinct: seen.size};
    }, {base64: shot.toString("base64"), colors});
}

const DOCUMENT = "# 第一章\n\n第一段正文，长一些的句子才看得出字读不读得动。\n\n> 引用是次要文字\n\n[一个链接](https://example.com)\n\n<mark>高亮的正文</mark>\n\n" + "接着写下去。\n\n".repeat(60);

test("欢迎页与没开文件有场景；关闭后的空状态也有；切回 NeuroBook 不留变量", async ({page}) => {
    await writeSettings({[THEME]: STUDY, [APPEARANCE]: "light"});
    await openProject(page);
    await expect(page.locator("html")).toHaveAttribute("data-nb-skin-scene", "");
    await expect(scene(page)).toHaveCSS("background-image", /study-day/u);
    await expect(page.locator("[data-welcome-page]")).toBeVisible();

    await writeSettings({[THEME]: STUDY, [APPEARANCE]: "dark"});
    await expect(scene(page)).toHaveCSS("background-image", /study-night/u);

    await activeHead(page).locator("[data-editor-tab-close]").first().click({force: true});
    await expect(activeGroup(page).locator("[data-editor-empty]")).toBeVisible();
    await expect(scene(page)).toHaveCSS("background-image", /study-night/u);
    // 内容偏到留白上：书房的 contentX 是 0.47，标志的中心在内容区 47% 处。
    const empty = await activeGroup(page).locator("[data-editor-empty] .editor-group__mark").boundingBox();
    const area = await activeGroup(page).locator("[data-editor-content]").boundingBox();
    const center = ((empty?.x as number) + (empty?.width as number) / 2 - (area?.x as number)) / (area?.width as number);
    expect(center).toBeCloseTo(0.47, 1);
    expect(center).toBeLessThan(0.49);

    await writeSettings({[THEME]: "nbook", [APPEARANCE]: "dark"});
    await expect(page.locator("html")).toHaveAttribute("data-nb-theme", "nbook");
    await expect(page.locator("html")).not.toHaveAttribute("data-nb-skin-scene");
    await expect(scene(page)).toBeHidden();
    const leftovers = await page.evaluate(() => [document.documentElement, document.body].flatMap((element) => [...element.style].filter((name) => name.startsWith("--skin-") || name === "--font-prose")));
    expect(leftovers).toEqual([]);
    // 书架用的公共展示字体不被主题改（输出 8）。
    expect(await page.evaluate(() => document.documentElement.style.getPropertyValue("--font-display"))).toBe("");
});

test("正文两侧：滚动不动；一侧不足 120px 不画；拆分后各自判断；源码编辑器不画", async ({page}) => {
    await writeFile(join(projectDir, "notes/long.md"), DOCUMENT);
    await writeSettings({[THEME]: STUDY, [APPEARANCE]: "light"});
    await openProject(page);
    await openFile(page, "long.md");
    await expect(prose(page)).toBeVisible();
    await expect(margin(page, "left")).toBeVisible();
    await expect(margin(page, "right")).toBeVisible();
    await expect(margin(page, "left")).toHaveCSS("background-image", /study-day/u);
    expect((await margin(page, "left").boundingBox())?.width).toBeGreaterThanOrEqual(120);

    const before = await margin(page, "left").boundingBox();
    const first = prose(page).locator("p").first();
    const firstBefore = await first.boundingBox();
    await first.click();
    await page.mouse.wheel(0, 1500);
    await expect.poll(async () => (await first.boundingBox())?.y).toBeLessThan(firstBefore?.y as number);
    expect(await margin(page, "left").boundingBox()).toEqual(before);

    // 正文列在两侧中间，两侧不压正文。
    const line = await first.boundingBox();
    expect((before?.x as number) + (before?.width as number)).toBeLessThanOrEqual(line?.x as number);

    await page.keyboard.press("Control+\\");
    await expect(page.locator("[data-editor-group]")).toHaveCount(2);
    await expect(page.locator("[data-editor-group] [data-markdown-margin]:visible")).toHaveCount(0);
    await page.keyboard.press("Control+w");
    await expect(page.locator("[data-editor-group]")).toHaveCount(1);
    await expect(margin(page, "left")).toBeVisible();

    await page.setViewportSize({width: 1440, height: 900});
    await expect(margin(page, "left")).toBeHidden();
    await page.setViewportSize({width: 2200, height: 1000});
    await expect(margin(page, "left")).toBeVisible();

    await openFile(page, "data.json");
    await expect(activeGroup(page).locator(".monaco-editor")).toBeVisible();
    await expect(activeGroup(page).locator("[data-markdown-margin]:visible")).toHaveCount(0);
});

test("高对比度、强制颜色下不画场景，配色照旧", async ({page}) => {
    await writeFile(join(projectDir, "notes/a11y.md"), DOCUMENT);
    await writeSettings({[THEME]: STUDY, [APPEARANCE]: "light"});
    await openProject(page);
    await collapseSection(page, "sessions");
    await expect(scene(page)).toBeVisible();
    const corner = (part: string) => () => page.locator(`[data-panel-name="${part}"]`).first().evaluate((element) => getComputedStyle(element, "::after").display);
    const expectScenes = async (shown: boolean): Promise<void> => {
        const [welcome, left, right] = [scene(page), margin(page, "left"), margin(page, "right")];
        await expect.poll(corner("sidebar")).toBe(shown ? "block" : "none");
        await expect.poll(corner("auxiliarybar")).toBe(shown ? "block" : "none");
        await activeHead(page).locator("[data-editor-tab]").filter({hasText: "欢迎"}).click();
        await (shown ? expect(welcome).toBeVisible() : expect(welcome).toBeHidden());
        await activeHead(page).locator("[data-editor-tab]").filter({hasText: "a11y.md"}).click();
        await (shown ? expect(left).toBeVisible() : expect(left).toBeHidden());
        await (shown ? expect(right).toBeVisible() : expect(right).toBeHidden());
    };
    await openFile(page, "a11y.md");
    await expectScenes(true);
    await page.emulateMedia({contrast: "more"});
    await expectScenes(false);
    await page.emulateMedia({contrast: "no-preference"});
    await expectScenes(true);
    await page.emulateMedia({forcedColors: "active"});
    await expectScenes(false);
    await page.emulateMedia({forcedColors: "none"});
    expect(await page.evaluate(() => document.documentElement.style.getPropertyValue("--bg-panel"))).toBe("#fbf6ea");
});

/** 一个元素的 `::before` 画没画场景：有场景图（`url(...)`）且没被藏起来。 */
const paintsScene = (page: Page, selector: string): Promise<boolean> => page.locator(selector).first().evaluate((element) => {
    const style = getComputedStyle(element, "::before");
    return style.content !== "none" && style.display !== "none" && style.backgroundImage.includes("url(");
});

/** 等 `::before` 上的场景图解码完再量：图没出来时量到的是纯色底，什么都能过。 */
const pseudoSceneReady = (page: Page, selector: string) => page.locator(selector).first().evaluate(async (element) => {
    const image = new Image();
    image.src = /url\("(.+?)"\)/u.exec(getComputedStyle(element, "::before").backgroundImage)?.[1] ?? "";
    await image.decode();
});

const openShelf = async (page: Page): Promise<void> => {
    await page.goto(new URL("/", server.url).href);
    await expect(page.locator("[data-bookshelf-page]")).toBeVisible();
};

const openSettingsWindow = (page: Page): Promise<void> => expect(async () => {
    await page.keyboard.press("Control+,");
    await expect(page.locator(".settings-window")).toBeVisible({timeout: 500});
}).toPass();

for (const appearance of ["light", "dark"] as const) {
    test(`书架页 ${appearance}：书房整页铺场景，书架标题与计数不低于 4.5；高对比度不画；NeuroBook 没有`, async ({page}) => {
        await writeSettings({[THEME]: STUDY, [APPEARANCE]: appearance});
        await openShelf(page);
        await page.addStyleTag({content: HIDE_TEXT});
        await expect.poll(() => paintsScene(page, "[data-bookshelf-page]")).toBe(true);
        await pseudoSceneReady(page, "[data-bookshelf-page]");
        for (const selector of [".bookshelf-page__shelf-title", ".bookshelf-page__count", ".bookshelf-page__room"]) {
            const result = await measure(page, selector);
            console.log(`${appearance} 书架 ${selector}: ${result.worst.toFixed(2)}（${String(result.distinct)} 种像素）`);
            expect(result.worst, selector).toBeGreaterThanOrEqual(4.5);
        }
        await page.emulateMedia({contrast: "more"});
        await expect.poll(() => paintsScene(page, "[data-bookshelf-page]")).toBe(false);
        await page.emulateMedia({contrast: "no-preference"});
        await expect.poll(() => paintsScene(page, "[data-bookshelf-page]")).toBe(true);
        await page.emulateMedia({forcedColors: "active"});
        await expect.poll(() => paintsScene(page, "[data-bookshelf-page]")).toBe(false);
        await page.emulateMedia({forcedColors: "none"});

        await writeSettings({[THEME]: "nbook", [APPEARANCE]: appearance});
        await openShelf(page);
        expect(await paintsScene(page, "[data-bookshelf-page]")).toBe(false);
    });

    test(`设置窗口 ${appearance}：书房整窗铺一层淡场景，标题与行文字不低于 4.5；高对比度不画；NeuroBook 没有`, async ({page}) => {
        await writeSettings({[THEME]: STUDY, [APPEARANCE]: appearance});
        await openProject(page);
        await page.addStyleTag({content: HIDE_TEXT});
        await openSettingsWindow(page);
        // “网络代理”页短：窗口标题、压在窗口底上的大项标题与小组标题、卡片里的行、左栏都在第一屏里。
        await page.locator("[data-settings-nav='network']").click();
        await expect(page.locator("[data-network-page]")).toBeVisible();
        await expect.poll(() => paintsScene(page, ".settings-window")).toBe(true);
        expect(await page.locator(".settings-window").evaluate((element) => getComputedStyle(element, "::before").opacity)).toBe("0.16");
        await pseudoSceneReady(page, ".settings-window");
        for (const selector of [".settings-section-heading__title", "[data-settings-row=\"nbook.network/proxyMode\"] .settings-row__title label", "[data-settings-row=\"nbook.network/catalogAutoUpdate\"] .settings-row__title label", ".settings-group__title", "[data-settings-nav=\"writing\"] .settings-side__text"]) {
            const result = await measure(page, selector);
            console.log(`${appearance} 设置窗口 ${selector}: ${result.worst.toFixed(2)}（${String(result.distinct)} 种像素）`);
            expect(result.worst, selector).toBeGreaterThanOrEqual(4.5);
        }
        await page.emulateMedia({contrast: "more"});
        await expect.poll(() => paintsScene(page, ".settings-window")).toBe(false);
        await page.emulateMedia({contrast: "no-preference"});
        await page.emulateMedia({forcedColors: "active"});
        await expect.poll(() => paintsScene(page, ".settings-window")).toBe(false);
        await page.emulateMedia({forcedColors: "none"});
        await page.keyboard.press("Escape");

        await writeSettings({[THEME]: "nbook", [APPEARANCE]: appearance});
        await openProject(page);
        await openSettingsWindow(page);
        expect(await paintsScene(page, ".settings-window")).toBe(false);
    });
}

test("浮层画框：书房的菜单与设置窗口有，亮暗各取各的色；高对比度、切回 NeuroBook 没有", async ({page}) => {
    const outline = (selector: string) => page.locator(selector).first().evaluate((element) => {
        const style = getComputedStyle(element);
        return `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`;
    });
    const openMenu = async (): Promise<void> => {
        await item(page, "project://notes").click({button: "right"});
        await expect(page.locator(".nb-ui-menu-surface").first()).toBeVisible();
    };
    const openWindow = async (): Promise<void> => {
        await expect(async () => {
            await page.keyboard.press("Control+,");
            await expect(page.locator(".nb-ui-dialog-surface--window").first()).toBeVisible({timeout: 500});
        }).toPass();
    };
    const closeAll = async (): Promise<void> => {
        await page.keyboard.press("Escape");
        await expect(page.locator(".nb-ui-menu-surface, .nb-ui-dialog-surface--window")).toHaveCount(0);
    };

    await writeSettings({[THEME]: STUDY, [APPEARANCE]: "light"});
    await openProject(page);
    await openMenu();
    expect(await outline(".nb-ui-menu-surface")).toBe("solid 1px rgb(138, 90, 36)");
    await closeAll();
    await openWindow();
    expect(await outline(".nb-ui-dialog-surface--window")).toBe("solid 1px rgb(138, 90, 36)");
    await closeAll();

    await writeSettings({[THEME]: STUDY, [APPEARANCE]: "dark"});
    await openMenu();
    expect(await outline(".nb-ui-menu-surface")).toBe("solid 1px rgb(224, 172, 98)");
    await closeAll();
    // 标题栏的菜单是另一个组件，行内样式里带着 outline: none，也要有线。
    await page.locator("[data-workbench-titlebar]").getByRole("menuitem", {name: "文件"}).click();
    await expect(page.locator(".nb-ui-menu-surface").first()).toBeVisible();
    expect(await outline(".nb-ui-menu-surface")).toBe("solid 1px rgb(224, 172, 98)");
    await closeAll();

    await page.emulateMedia({contrast: "more"});
    await openMenu();
    expect(await outline(".nb-ui-menu-surface")).toMatch(/^none /u);
    await closeAll();
    await page.emulateMedia({contrast: "no-preference"});

    await writeSettings({[THEME]: "nbook", [APPEARANCE]: "light"});
    await expect(page.locator("html")).not.toHaveAttribute("data-nb-skin-frame", "");
    await openMenu();
    expect(await outline(".nb-ui-menu-surface")).toMatch(/^none /u);
});

test("图标集：书房把活动栏等处的 lucide 图标换成自己的；高对比度下不换；切回 NeuroBook 恢复", async ({page}) => {
    // 图标文件小，构建会内联成 data: 地址，不能按文件名认；比的是同一个图标类在不同主题下画的蒙版是否不同。
    const mask = (): Promise<string | null> => page.evaluate(() => {
        const element = document.querySelector(".i-lucide-settings");
        return element === null ? null : getComputedStyle(element).maskImage;
    });
    await writeSettings({[THEME]: "nbook", [APPEARANCE]: "light"});
    await openProject(page);
    const original = await mask();
    expect(original).toContain("url(");
    await expect(page.locator("style[data-nb-skin-icons]")).toHaveCount(0);

    await writeSettings({[THEME]: STUDY, [APPEARANCE]: "light"});
    await expect(page.locator("style[data-nb-skin-icons]")).toHaveCount(1);
    await expect.poll(mask).not.toBe(original);
    const study = await mask();

    // 暗色用同一批文件。
    await writeSettings({[THEME]: STUDY, [APPEARANCE]: "dark"});
    // 先等明暗真的换过去，再比蒙版：不然轮询在切换落下前就拿到亮色那一份，断言形同虚设。
    await expect(page.locator("html")).toHaveAttribute("data-nb-appearance", "dark");
    await expect.poll(mask).toBe(study);

    await page.emulateMedia({contrast: "more"});
    await expect.poll(mask).toBe(original);
    await page.emulateMedia({contrast: "no-preference"});
    await expect.poll(mask).toBe(study);

    await writeSettings({[THEME]: "nbook", [APPEARANCE]: "dark"});
    await expect(page.locator("style[data-nb-skin-icons]")).toHaveCount(0);
    await expect.poll(mask).toBe(original);
});

test("图标 SVG 当蒙版用时浏览器不加载它引用的外部资源（图标集只收 .svg 的依据）", async ({page}) => {
    const paths: string[] = [];
    let origin = "";
    const svg = (): string => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><image href="${origin}/inner-image.png" width="24" height="24"/><rect width="24" height="24" style="fill:url(${origin}/inner-paint.svg#x)"/></svg>`;
    const probe = createServer((request, response) => {
        paths.push(request.url ?? "");
        // 蒙版图是跨源取的，要带 CORS 头；SVG 本身必须取得到，里面的引用才有机会被取。
        const headers = {"access-control-allow-origin": "*"};
        if (request.url === "/icon.svg") response.writeHead(200, {...headers, "content-type": "image/svg+xml"}).end(svg());
        else response.writeHead(404, headers).end();
    });
    await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
    try {
        origin = `http://127.0.0.1:${String((probe.address() as AddressInfo).port)}`;
        await page.setContent(`<div style="width:24px;height:24px;background:#000;mask-image:url('${origin}/icon.svg')"></div>`);
        await expect.poll(() => paths).toContain("/icon.svg");
        // 对照 + 哨兵：普通 <img> 一定会取到，说明探针灵；它是在 SVG 取到之后才发的，要是 SVG 里的引用会被取，早该排在它前面。
        await page.evaluate((url) => {
            const image = document.createElement("img");
            image.src = url;
            document.body.append(image);
        }, `${origin}/control.png`);
        await expect.poll(() => paths).toContain("/control.png");
        expect(paths.filter((path) => path.startsWith("/inner-"))).toEqual([]);
    } finally {
        await new Promise((resolve) => probe.close(resolve));
    }
});

test("设置里的主题不存在：项目层退到用户层，再退到缺省，设置不改写", async ({page}) => {
    const projectSettings = join(projectDir, ".nbook/settings.json");
    await writeSettings({[THEME]: STUDY});
    await writeFile(projectSettings, JSON.stringify({[THEME]: "gone.theme"}));
    try {
        await openProject(page);
        await expect(page.locator("html")).toHaveAttribute("data-nb-skin-scene", "");
        await writeSettings({[THEME]: "also.gone"});
        await expect(page.locator("html")).toHaveAttribute("data-nb-theme", "nbook");
        await expect(page.locator("html")).not.toHaveAttribute("data-nb-skin-scene");
        expect(JSON.parse(await readFile(projectSettings, "utf8"))).toEqual({[THEME]: "gone.theme"});
        expect(JSON.parse(await readFile(settingsFile(), "utf8"))).toEqual({[THEME]: "also.gone"});
    } finally {
        await rm(projectSettings, {force: true});
    }
});

test("主题列表里有书房，在设置窗口选中就生效", async ({page}) => {
    await writeSettings({});
    await openProject(page);
    await expect(async () => {
        await page.keyboard.press("Control+,");
        await expect(page.locator("[data-settings-nav-current]")).toBeFocused({timeout: 500});
    }).toPass();
    await page.locator("[data-settings-row=\"nbook.workbench/theme\"]").getByRole("radio", {name: "书房"}).click();
    await expect(page.locator("html")).toHaveAttribute("data-nb-skin-scene", "");
    await expect.poll(async () => (JSON.parse(await readFile(settingsFile(), "utf8")) as Record<string, string>)[THEME]).toBe(STUDY);
});

test("Lab 不受主题影响", async ({page}) => {
    const devRoot = join(tmp, "lab-state");
    await mkdir(join(devRoot, "user"), {recursive: true});
    await writeFile(join(devRoot, "settings.json"), JSON.stringify({[THEME]: STUDY}));
    const dev = await startDevSession(devRoot);
    try {
        await page.goto(`${dev.pageUrl}lab`);
        // Vite 开发服务冷加载裸 `/lab` 需按需编译 2000+ 夹具模块，高负载下可能超过默认 15s。
        await expect(page.locator(".lab-root")).toBeVisible({timeout: 45_000});
        await expect(page.locator("html")).not.toHaveAttribute("data-nb-skin-scene");
        expect(await page.evaluate(() => document.documentElement.style.getPropertyValue("--skin-activitybar-surface"))).toBe("");
    } finally {
        await page.goto("about:blank");
        dev.child.kill("SIGTERM");
        expect(await dev.exit).toBe(0);
    }
});

test("不写代码的主题插件：装上重启后能选，图走插件文件端点；禁用重启退回且设置不变；启用重启恢复", async ({page}) => {
    const root = join(tmp, "third-party");
    const plugins = createPluginInventory({root: join(root, "plugins"), profile: NEUROBOOK_PROFILE, builtin: productPlugins, startup: NO_INSTALLED_PLUGINS, record: () => undefined});
    await mkdir(join(root, "user"), {recursive: true});
    await writeFile(join(root, "projects.json"), await readFile(join(stateRoot, "projects.json")));
    const installed = await plugins.install(join(PACKAGE_ROOT, "plugin-sdk/examples/external/theme-dusk"));
    if (!installed.ok) throw new Error(`安装失败：${JSON.stringify(installed)}`);
    const settings = {[THEME]: "example.theme-dusk.dusk", [APPEARANCE]: "light"};
    await writeFile(join(root, "settings.json"), JSON.stringify(settings));
    const withServer = async (check: (url: string) => Promise<void>): Promise<void> => {
        const running = await startProductServer(root);
        try {
            await check(new URL("/?project=book", running.url).href);
        } finally {
            await page.goto("about:blank");
            expect(await running.stop()).toBe(0);
        }
    };
    const open = async (url: string): Promise<void> => {
        await page.goto(url);
        await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    };
    await withServer(async (url) => {
        await open(url);
        await expect(page.locator("html")).toHaveAttribute("data-nb-skin-scene", "");
        await expect(scene(page)).toHaveCSS("background-image", /\/plugins\/example\.theme-dusk\/files\/.+dusk-day\.webp/u);
        const loaded = await scene(page).evaluate(async (element) => {
            const image = new Image();
            image.src = /url\("(.+)"\)/u.exec(getComputedStyle(element).backgroundImage)?.[1] ?? "";
            await image.decode();
            return image.naturalWidth;
        });
        expect(loaded).toBe(960);
        expect(await page.evaluate(() => document.documentElement.style.getPropertyValue("--accent-main"))).toBe("#a4552a");
        // 没写的配色取 base 的：没有未定义的。
        expect(await page.evaluate(() => document.documentElement.style.getPropertyValue("--bg-panel"))).not.toBe("");
    });
    expect((await plugins.setEnabled("example.theme-dusk", false)).ok).toBe(true);
    await withServer(async (url) => {
        await open(url);
        await expect(page.locator("html")).toHaveAttribute("data-nb-theme", "nbook");
        await expect(page.locator("html")).not.toHaveAttribute("data-nb-skin-scene");
        expect(JSON.parse(await readFile(join(root, "settings.json"), "utf8"))).toEqual(settings);
    });
    expect((await plugins.setEnabled("example.theme-dusk", true)).ok).toBe(true);
    await withServer(async (url) => {
        await open(url);
        await expect(page.locator("html")).toHaveAttribute("data-nb-skin-scene", "");
    });
});

test.describe("可读性", () => {
    // 等场景图解码完再量：图没出来时量到的是纯色底，什么都能过。
    const sceneReady = (page: Page, locator = scene(page)) => locator.evaluate(async (element) => {
        const image = new Image();
        image.src = /url\("(.+)"\)/u.exec(getComputedStyle(element).backgroundImage)?.[1] ?? "";
        await image.decode();
    });
    for (const [theme, title] of [["nbook", "米黄"], ["xiang", "缃黄"], ["eye-green", "护眼绿"], ["eye-sepia", "素笺暖"], ["moon-gray", "月影灰"]] as const) {
        for (const appearance of ["light", "dark"] as const) {
            test(`${title} ${appearance}：欢迎页、活动栏、侧栏、正文的文字不低于 4.5，没有场景`, async ({page}) => {
                await writeFile(join(projectDir, "notes/contrast.md"), DOCUMENT);
                await writeSettings({[THEME]: theme, [APPEARANCE]: appearance});
                await openProject(page);
                await page.addStyleTag({content: HIDE_TEXT});
                await page.mouse.move(1100, 900);
                await expect(page.locator("html")).toHaveAttribute("data-nb-theme", "nbook");
                await expect(page.locator("html")).not.toHaveAttribute("data-nb-skin-scene");
                await expect(scene(page)).toBeHidden();
                const report: string[] = [];
                const check = async (selector: string): Promise<void> => {
                    const result = await measure(page, selector);
                    report.push(`${title} ${appearance} ${selector}: ${result.worst.toFixed(2)}`);
                    expect(result.worst, selector).toBeGreaterThanOrEqual(4.5);
                };
                for (const selector of ["[data-welcome-title]", "[data-welcome-stats]", ".welcome-page__description", "[data-welcome-shelf]", "[data-activity-item=\"nbook.settings\"]", "[data-explorer-row=\"project://notes\"] [data-explorer-label]", "[data-status-project]", "[data-titlebar-menu-entry]"]) await check(selector);
                await openFile(page, "contrast.md");
                await expect(prose(page)).toBeVisible();
                // 展开融合单行工具条以同时核验面包屑文字对比度。
                await activeHead(page).locator("[data-editor-toolbar-toggle]").click();
                for (const selector of ["[data-editor-group-active] [data-editor-prose] p", "[data-editor-group-active] [data-editor-prose] blockquote p", "[data-editor-group-active] [data-editor-prose] a", "[data-editor-group-active] [data-editor-prose] mark", "[data-editor-breadcrumbs] .editor-crumbs__segment"]) await check(selector);
                console.log(report.join("\n"));
            });
        }
    }
    /**
     * 工作中：真实的状态要有 Agent 会话在运行（`agent-conversation.e2e` 里有那条路径），这里只量图：把场景变量换成构建产物里的
     * 工作态图，其余全是真实的页面。工作态图的桌面更忙（稿纸、茶杯），压在欢迎页与右栏下角的文字最可能被它拉低对比度。
     */
    const useWorkingScene = async (page: Page, appearance: "light" | "dark"): Promise<void> => {
        const files = await readdir(join(PACKAGE_ROOT, "dist/web/assets"));
        const file = files.find((name) => name.startsWith(`study-${appearance === "light" ? "day" : "night"}-working-`));
        if (file === undefined) throw new Error("构建产物里没有书房的工作态图，先跑 bun run build");
        await page.evaluate((url) => document.documentElement.style.setProperty("--skin-scene", `url("${url}")`), new URL(`/assets/${file}`, server.url).href);
        await sceneReady(page);
    };
    for (const appearance of ["light", "dark"] as const) for (const state of ["空闲", "工作中"] as const) {
        test(`书房 ${appearance} ${state}：欢迎页、活动栏、侧栏、正文的文字不低于 4.5`, async ({page}) => {
            await writeFile(join(projectDir, "notes/contrast.md"), DOCUMENT);
            for (const index of Array.from({length: 40}, (_, i) => i)) await writeFile(join(projectDir, `notes/章节 ${String(index).padStart(2, "0")}.md`), "x\n");
            await writeSettings({[THEME]: STUDY, [APPEARANCE]: appearance, "nbook.editor/markdownToolbar": true});
            await openProject(page);
            await page.addStyleTag({content: HIDE_TEXT});
            await page.mouse.move(1100, 900);
            await expect(scene(page)).toBeVisible();
            await sceneReady(page);
            if (state === "工作中") await useWorkingScene(page, appearance);
            // 换图可能被工作台随后重写回来，那样量到的是空闲图而测试照样通过；每次测量前都核对场景变量。
            const sceneIs = async (): Promise<void> => {
                const value = await page.evaluate(() => document.documentElement.style.getPropertyValue("--skin-scene"));
                expect(/working/u.test(value), `场景变量 ${value}`).toBe(state === "工作中");
            };
            const report: string[] = [];
            const check = async (selector: string): Promise<Measured> => {
                await sceneIs();
                const result = await measure(page, selector);
                report.push(`${appearance} ${state} ${selector}: ${result.worst.toFixed(2)}（${String(result.distinct)} 种像素）`);
                expect(result.worst, selector).toBeGreaterThanOrEqual(4.5);
                return result;
            };
            // 正向对照：欢迎页的字落在场景图上，底色不止一种。
            expect((await check("[data-welcome-title]")).distinct).toBeGreaterThan(20);
            for (const selector of ["[data-welcome-stats]", ".welcome-page__description", "[data-welcome-shelf]", "[data-activity-item=\"nbook.settings\"]", "[data-explorer-row=\"project://notes\"] [data-explorer-label]", "[data-status-project]", "[data-titlebar-menu-entry]"]) await check(selector);
            await openFile(page, "contrast.md");
            await expect(prose(page)).toBeVisible();
            for (const selector of ["[data-editor-group-active] [data-editor-prose] p", "[data-editor-group-active] [data-editor-prose] blockquote p", "[data-editor-group-active] [data-editor-prose] a", "[data-editor-group-active] [data-editor-prose] mark", "[data-editor-breadcrumbs] .editor-crumbs__segment"]) await check(selector);
            // 侧栏下角：文件多到列表压在图上时，压在图上的那几行也读得动。收起会话分节，让文件树伸到下面。
            await collapseSection(page, "sessions");
            const rows = await page.locator("[data-explorer-view=\"files\"] [data-explorer-label]").evaluateAll((labels, height) => labels.flatMap((label, index) => (label.getBoundingClientRect().bottom > height - 230 && label.getBoundingClientRect().bottom < height - 30 ? [index] : [])), page.viewportSize()?.height ?? 0);
            expect(rows.length, "要有压在下角图上的行").toBeGreaterThan(0);
            for (const index of rows) {
                await sceneIs();
                const result = await measure(page, `[data-explorer-view="files"] [data-explorer-row]:nth-child(n) [data-explorer-label] >> nth=${String(index)}`);
                report.push(`${appearance} ${state} 侧栏第 ${String(index)} 行：${result.worst.toFixed(2)}（${String(result.distinct)} 种像素）`);
                expect(result.worst, `侧栏第 ${String(index)} 行`).toBeGreaterThanOrEqual(4.5);
            }
            // 右栏下角：对话列表长了会压在图上，所以最下面 240px 里、输入框以外的部分，放正文与次要文字都读得动。
            const palette = await page.evaluate(() => ["--text-main", "--text-secondary"].map((name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()));
            await sceneIs();
            const strip = await measure(page, "[data-panel-name=\"auxiliarybar\"]", {colors: palette, bottom: 240, above: "[data-agent-composer]"});
            report.push(`${appearance} ${state} 右栏下角：${strip.worst.toFixed(2)}（${String(strip.distinct)} 种像素）`);
            expect(strip.distinct, "右栏下角要有图").toBeGreaterThan(20);
            expect(strip.worst, "右栏下角").toBeGreaterThanOrEqual(4.5);
            console.log(report.join("\n"));
        });
    }
});

/**
 * 加载页的主题（theme.skins 输出 19、runtime.browser-host 验收 12）：加载页在任何脚本之前画第一帧，只能取这个浏览器上一次记下的主题，
 * 所以先进一次工作台让提示写下，再整页重新加载。两个场景分开（引导请求没返回时书名与提示还是空的，量不了对比度）：
 * 一个让引导请求一直挂着，只看第一帧；一个让引导返回、再把 RPC 握手扣住，书名与提示出现后停在加载页上。
 */
test.describe("加载页的主题（theme.skins 输出 19）", () => {
    const STUDY_SCENE = /^\/assets\/study-(day|night)-[\w-]+\.webp$/u;
    const hint = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("nbook.host-appearance") ?? "null") as {indicator?: string; scene?: string} | null);
    // 带 `?project=` 的引导请求：模式末尾要有通配，否则带查询的地址匹配不上，请求没被拦住、页面直接进了工作台。
    const BOOTSTRAP = "**/api/runtime/browser-bootstrap*";
    const sizeOf = (page: Page) => page.locator(".nb-host-loading__bar").evaluate((element: HTMLElement) => [element.offsetWidth, element.offsetHeight]);
    /**
     * 在 `page` 里进一次工作台让提示写下，再在同一个浏览上下文（共用本地存储）里开一个新页面整页加载，并把加载停在 `hold` 指定的地方：
     * `bootstrap` 引导请求一直挂着；`rpc` 引导返回、RPC 握手扣住（书名与提示由引导填进去）。不在原页面里再导航：工作台有离开保护，会拦下它。
     */
    async function loadingPage(page: Page, hold: "bootstrap" | "rpc", before: (held: Page) => Promise<unknown> = async () => undefined): Promise<Page> {
        await openProject(page);
        await expect.poll(() => hint(page).then((value) => value?.scene !== undefined)).toBe(true);
        const held = await page.context().newPage();
        await before(held);
        if (hold === "bootstrap") await held.route(BOOTSTRAP, () => undefined);
        // 这个页面里的 WebSocket 只有内核 RPC 一条（生产外壳没有开发服务的热更新连接）。
        else await held.routeWebSocket(() => true, () => undefined);
        await held.goto(new URL("/?project=book", server.url).href, {waitUntil: "domcontentloaded"});
        return held;
    }

    /** 加载页上场景层的计算样式：背景图与显示。 */
    const layer = (page: Page) => page.locator(".nb-host-loading").evaluate((element) => {
        const style = getComputedStyle(element, "::before");
        return {image: style.backgroundImage, display: style.display};
    });

    test("没有记录（这个浏览器第一次打开）：仍是缺省的细条，没有场景图", async ({page}) => {
        await writeSettings({[THEME]: STUDY, [APPEARANCE]: "light"});
        await page.route(BOOTSTRAP, () => undefined);
        await page.goto(new URL("/?project=book", server.url).href, {waitUntil: "domcontentloaded"});
        await expect(page.locator(".nb-host-loading__bar")).toBeVisible();
        await expect(page.locator("html")).not.toHaveAttribute("data-host-scene");
        await expect(page.locator("html")).not.toHaveAttribute("data-host-indicator");
        expect((await layer(page)).image).toBe("none");
        expect(await sizeOf(page)).toEqual([160, 2]);
    });

    for (const appearance of ["light", "dark"] as const) {
        test(`书房 ${appearance}：第一帧起就按书房的场景图画、书页翻动（图取回前是底色）；高对比度与强制颜色下不画图`, async ({page}) => {
            await writeSettings({[THEME]: STUDY, [APPEARANCE]: appearance});
            // 第一帧：引导请求一直挂着。
            const held = await loadingPage(page, "bootstrap");
            await expect.poll(() => hint(held).then((value) => [value?.indicator, STUDY_SCENE.test(value?.scene ?? "")])).toEqual(["page", true]);
            const recorded = await hint(held);
            await expect(held.locator("html")).toHaveAttribute("data-host-indicator", "page");
            await expect(held.locator("html")).toHaveAttribute("data-host-scene", "");
            // 伪元素真的有背景图（只看根上的属性会漏掉选择器写错），并且图是书房那张（亮暗各取各的）。
            await expect.poll(async () => (await layer(held)).image).toContain(recorded?.scene ?? "never");
            expect((await layer(held)).display).toBe("block");
            expect(await sizeOf(held)).toEqual([28, 36]);

            // 高对比度、强制颜色：不画图，进度样式不受影响。
            for (const media of [{contrast: "more"}, {forcedColors: "active"}] as const) {
                await held.emulateMedia(media);
                await expect.poll(async () => (await layer(held)).display).toBe("none");
                await held.emulateMedia({contrast: "no-preference", forcedColors: "none"});
                await expect.poll(async () => (await layer(held)).display).toBe("block");
            }
            await held.unroute(BOOTSTRAP);
        });

        test(`书房 ${appearance}：书名与提示压在场景图上不低于 4.5，不压在进度指示上`, async ({page}) => {
            await writeSettings({[THEME]: STUDY, [APPEARANCE]: appearance});
            // 引导正常返回（书名与提示由此填进去），RPC 握手扣住：页面停在加载页上，书名与提示都在。
            const held = await loadingPage(page, "rpc");
            const recorded = await hint(held);
            const title = held.locator("[data-host-loading-title]");
            await expect(title).not.toHaveText("");
            await expect(held.locator("[data-host-loading-hint]")).not.toHaveText("");
            await expect(held.locator("[data-workbench-root]")).toHaveCount(0);
            // 等场景图解码完再量：图没出来时量到的是纯色底，什么都能过。
            await held.evaluate(async (path) => {
                const image = new Image();
                image.src = path;
                await image.decode();
            }, recorded?.scene ?? "");
            await expect.poll(async () => (await layer(held)).image).toContain(recorded?.scene ?? "never");
            await held.addStyleTag({content: HIDE_TEXT});

            const bar = await held.locator(".nb-host-loading__bar").boundingBox();
            const [titleBox, hintBox] = await Promise.all([title.boundingBox(), held.locator("[data-host-loading-hint]").boundingBox()]);
            expect((titleBox?.y ?? 0) + (titleBox?.height ?? 0)).toBeLessThanOrEqual(bar?.y ?? 0);
            expect(hintBox?.y ?? 0).toBeGreaterThanOrEqual((bar?.y ?? 0) + (bar?.height ?? 0));
            for (const selector of ["[data-host-loading-title]", "[data-host-loading-hint]"]) {
                const result = await measure(held, selector);
                // 文字所在处图压得很淡，但不是纯色：纯色说明图没画上（图本身在上面已经核对过计算样式与解码）。
                expect(result.distinct, `${selector} 的底色要有图`).toBeGreaterThan(1);
                console.log(`加载页 ${appearance} ${selector}: ${result.worst.toFixed(2)}（${String(result.distinct)} 种像素）`);
                expect(result.worst, `${appearance} ${selector}`).toBeGreaterThanOrEqual(4.5);
            }
        });
    }

    test("场景图地址失效（素材改名或重装后旧记录里的地址 404）：加载页退回纯色，书名、提示与进度条照常", async ({page}) => {
        await writeSettings({[THEME]: STUDY, [APPEARANCE]: "light"});
        const held = await loadingPage(page, "bootstrap", (fresh) => fresh.route("**/assets/study-*.webp", (route) => route.fulfill({status: 404})));
        await expect(held.locator(".nb-host-loading__bar")).toBeVisible();
        await expect(held.locator("html")).toHaveAttribute("data-host-indicator", "page");
        expect(await sizeOf(held)).toEqual([28, 36]);
    });
});
