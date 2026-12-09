/**
 * nb-reader 的 `ReaderShell` 在 Lab 场景里的真实浏览器行为（docs/specs/site/novels.md 输出 14 的 14a、14b、14c、14e、14f 与方言块对比度）：
 * 手机沉浸、底栏与顶栏、分页的三等分热区与滑动、分页不裁切不重复、桌面纸面与列宽、评论并栏、双页对开。
 * 这些都要真实的布局、滚动与触摸，happy-dom 给不出，所以在这里量。
 *
 * 画布看 `vp=宽x高`，夹具把外壳放进一个 760 高的盒子（`[data-lab-subject]`）：“正文区等于视口”指等于这个盒子。
 * 外壳的版式看容器宽度，不看浏览器视口宽。手机场景的阅读方式默认是滚动，要分页就像读者一样在设置面板里切。
 *
 * 需要链接的用例（点链接不翻页）在小说站的 `reader.e2e.ts`：Lab 的样本章里没有链接。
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
    tmp = await createTestTmpRoot("neuro-book-e2e", "lab-nb-reader");
    dev = await startDevSession(join(tmp, "state"));
});

test.afterAll(async () => {
    dev.child.kill("SIGTERM");
    expect(await dev.exit).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

/** 全部选择器。属性取值与挂载位置以 `packages/nb-reader/src/vue` 里的真实模板为准。 */
const SEL = {
    subject: "[data-lab-subject]",
    root: "[data-reader-root]",
    stage: "[data-reader-stage]",
    scrollBody: "[data-reader-scroll-body]",
    pagedBody: "[data-reader-paged-body]",
    leaf: "[data-reader-leaf]",
    paper: "[data-reader-paper]",
    prose: "[data-reader-prose]",
    block: "[data-block-index]",
    topbar: "[data-reader-topbar]",
    bottombar: "[data-reader-bottombar]",
    bottomSlot: "[data-bottom-slot]",
    action: (name: string) => `[data-reader-action="${name}"]`,
    bubble: (paragraphKey: string) => `[data-para-bubble="${paragraphKey}"]`,
    dock: "[data-reader-comments-dock]",
    mobileComments: "[data-reader-mobile-comments]",
    toc: "[data-reader-toc]",
    progressPanel: "[data-reader-progress-panel]",
    settingsPanel: "[data-reader-settings-panel]",
    modeOption: (mode: string) => `[data-testid="reader-setting-mode-${mode}"]`,
    measureOption: (measure: number) => `[data-testid="reader-setting-measure-${String(measure)}"]`,
    pager: (side: "prev" | "next") => `[data-reader-pager="${side}"]`,
} as const;

/** 舞台属性：`data-current-page`（从 1 起）、`data-page-count`、`data-measure-state`、`data-stage-mode`。 */
const labState = (page: Page) => page.evaluate(() => (window as unknown as {__nbLab?: {state(): LabDebugState}}).__nbLab?.state() ?? null);

/** 等两帧：界面更新之后的布局与 ResizeObserver 校正都已完成。 */
async function frames(page: Page): Promise<void> {
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

interface OpenOptions {
    readonly viewport?: {readonly width: number; readonly height: number};
    /** 主题配色：给 `dark` 时宿主纸面也是深色。 */
    readonly colorway?: "light" | "dark";
}

/** 打开一个场景并等外壳就绪（Lab 就绪、外壳挂载、版式判断落定）。浏览器窗口足够大，画布大小由 `vp` 定。 */
async function openScene(page: Page, scene: string, vp: string, options: OpenOptions = {}): Promise<void> {
    await page.setViewportSize(options.viewport ?? {width: 1800, height: 1600});
    const colorway = options.colorway === undefined ? "" : `&theme=nbook&cw=${options.colorway}`;
    await page.goto(`${dev.pageUrl}lab?c=ReaderShell&s=${scene}&vp=${vp}${colorway}`);
    await expect.poll(async () => (await labState(page))?.ready).toBe(true);
    await expect(page.locator(SEL.root)).toBeVisible();
    // 内容加载完（骨架没了）、外壳读完容器宽度。
    await expect(page.locator(SEL.root).locator("[data-reader-state='loading']")).toHaveCount(0);
    await frames(page);
}

interface Box {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly right: number;
    readonly bottom: number;
}

/** 元素当前的矩形；不存在时返回 null（不用 `boundingBox`，它会等元素出现）。 */
async function rectOf(page: Page, selector: string): Promise<Box | null> {
    return page.evaluate((target) => {
        const element = document.querySelector(target);
        if (element === null) return null;
        const box = element.getBoundingClientRect();
        return {x: box.x, y: box.y, width: box.width, height: box.height, right: box.right, bottom: box.bottom};
    }, selector);
}

async function mustRect(page: Page, selector: string): Promise<Box> {
    const box = await rectOf(page, selector);
    expect(box, `${selector} 应在页面里`).not.toBeNull();
    return box!;
}

/** 连着两次取样一致才算几何稳定（并栏的内边距过渡、翻页的换页都会让矩形先动后停）。 */
async function settledRect(page: Page, selector: string): Promise<Box> {
    let previous = "";
    let stable: Box | null = null;
    await expect
        .poll(async () => {
            const box = await rectOf(page, selector);
            const key = JSON.stringify(box);
            const same = key === previous;
            previous = key;
            stable = box;
            return same && box !== null;
        })
        .toBe(true);
    return stable!;
}

/**
 * 相对外壳左上角的矩形（连续两次取样一致才算稳定）。
 * Lab 画布比外壳宽，收起的并栏停在外壳右侧之外，点气泡、点关闭会让文档横向滚几十到几百像素（实测 24 到 397），
 * 所以比较前后位置要用外壳坐标，不用视口坐标。
 */
async function settledRelRect(page: Page, selector: string): Promise<Box> {
    const root = await settledRect(page, SEL.root);
    const box = await settledRect(page, selector);
    return {x: box.x - root.x, y: box.y - root.y, width: box.width, height: box.height, right: box.right - root.x, bottom: box.bottom - root.y};
}

/** 页面上点一下：外壳刚挂载时第一下常没选上，所以点完看谓词，没成就再点一次（成了就不再点，免得切两回）。 */
async function tapUntil(page: Page, tap: () => Promise<void>, done: () => Promise<boolean>): Promise<void> {
    for (let attempt = 0; attempt < 4; attempt += 1) {
        await frames(page);
        await tap();
        await frames(page);
        for (let wait = 0; wait < 10; wait += 1) {
            if (await done()) return;
            await frames(page);
        }
    }
    expect(await done(), "点击多次后状态仍没变").toBe(true);
}

const barsOpen = async (page: Page): Promise<string | null> => page.locator(SEL.root).getAttribute("data-bars-open");

/** 在外壳的某个横向比例、纵向居中处点一下（鼠标）。 */
async function clickAtRatio(page: Page, ratio: number): Promise<void> {
    const box = await settledRect(page, SEL.root);
    await page.mouse.click(box.x + box.width * ratio, box.y + box.height / 2);
}

async function pageNumber(page: Page): Promise<number> {
    return Number(await page.locator(SEL.stage).getAttribute("data-current-page"));
}

async function pageCount(page: Page): Promise<number> {
    return Number(await page.locator(SEL.stage).getAttribute("data-page-count"));
}

/** 分页排好版：测量层完成、页数与当前页都有。 */
async function waitPagedReady(page: Page): Promise<void> {
    await expect(page.locator(SEL.stage)).toHaveAttribute("data-measure-state", "ready");
    await expect(page.locator(SEL.stage)).toHaveAttribute("data-current-page", /^\d+$/u);
    await frames(page);
}

/** 手机上像读者一样切到“单页”分页：唤出栏、打开设置、选分页、关面板、再点一下收栏。 */
async function switchToPagedOnMobile(page: Page): Promise<void> {
    await tapUntil(page, () => clickAtRatio(page, 0.5), async () => (await barsOpen(page)) === "true");
    await page.locator(SEL.bottombar).locator(SEL.action("settings")).click();
    await expect(page.locator(SEL.root)).toHaveAttribute("data-drawer", "settings");
    await page.locator(SEL.modeOption("paged-single")).click();
    await expect(page.locator(SEL.root)).toHaveAttribute("data-effective-mode", "paged-single");
    await page.keyboard.press("Escape");
    await expect(page.locator(SEL.root)).toHaveAttribute("data-drawer", "closed");
    await waitPagedReady(page);
    // 栏开着时点正文先收栏。
    await tapUntil(page, () => clickAtRatio(page, 0.5), async () => (await barsOpen(page)) === "false");
}

// ---- 对比度 ----

/** 在页面里算一组元素的文字对比度（WCAG）：背景沿祖先合成到不透明为止。返回每个元素的名字与比值。 */
async function textContrasts(page: Page, targets: readonly {readonly name: string; readonly selector: string}[]): Promise<{name: string; ratio: number | null}[]> {
    return page.evaluate((list) => {
        const canvas = document.createElement("canvas");
        canvas.width = 1;
        canvas.height = 1;
        const context = canvas.getContext("2d", {willReadFrequently: true})!;
        /** 任何 CSS 颜色写法（含 `color(srgb …)`）经画布读成 RGBA。 */
        const parse = (css: string): [number, number, number, number] => {
            context.clearRect(0, 0, 1, 1);
            context.fillStyle = "#000";
            context.fillStyle = css;
            context.fillRect(0, 0, 1, 1);
            const data = context.getImageData(0, 0, 1, 1).data;
            return [data[0]!, data[1]!, data[2]!, data[3]! / 255];
        };
        const over = (top: [number, number, number, number], bottom: [number, number, number]): [number, number, number] => [
            top[0] * top[3] + bottom[0] * (1 - top[3]),
            top[1] * top[3] + bottom[1] * (1 - top[3]),
            top[2] * top[3] + bottom[2] * (1 - top[3]),
        ];
        const channel = (value: number): number => {
            const unit = value / 255;
            return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
        };
        const luminance = (rgb: [number, number, number]): number => 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
        return list.map(({name, selector}) => {
            const element = document.querySelector<HTMLElement>(selector);
            if (element === null) return {name, ratio: null};
            const layers: [number, number, number, number][] = [];
            for (let node: HTMLElement | null = element; node !== null; node = node.parentElement) {
                const layer = parse(getComputedStyle(node).backgroundColor);
                if (layer[3] > 0) layers.push(layer);
                if (layer[3] >= 0.999) break;
            }
            // 最里层往外合成；没有不透明层时垫页面的白。
            let background: [number, number, number] = [255, 255, 255];
            for (const layer of layers.reverse()) background = over(layer, background);
            const text = parse(getComputedStyle(element).color);
            const ink = over(text, background);
            const [light, dark] = [luminance(ink), luminance(background)].sort((a, b) => b - a) as [number, number];
            return {name, ratio: (light + 0.05) / (dark + 0.05)};
        });
    }, targets);
}

// ---- 手机 ----

test.describe("手机（390 宽）", () => {
    test.use({hasTouch: true});

    test("14a 沉浸：栏收起时正文区铺满外壳；唤出栏不推动首块；不横向溢出", async ({page}) => {
        await openScene(page, "mobile-immersive", "390x844");
        const root = page.locator(SEL.root);
        await expect(root).toHaveAttribute("data-viewport-kind", "mobile");
        await expect(root).toHaveAttribute("data-bars-open", "false");

        const subject = await settledRect(page, SEL.subject);
        const body = await settledRect(page, SEL.scrollBody);
        // 栏悬浮在正文上，收起时正文区与外壳一样高、一样靠顶。
        expect(Math.abs(body.height - subject.height), `正文区高 ${String(body.height)} 与外壳高 ${String(subject.height)}`).toBeLessThanOrEqual(0.5);
        expect(Math.abs(body.y - subject.y)).toBeLessThanOrEqual(0.5);

        const before = {first: await mustRect(page, `${SEL.block}[data-block-index="0"]`), scrollTop: await page.locator(SEL.scrollBody).evaluate((element) => element.scrollTop)};
        await tapUntil(page, () => clickAtRatio(page, 0.5), async () => (await barsOpen(page)) === "true");
        const after = {first: await settledRect(page, `${SEL.block}[data-block-index="0"]`), scrollTop: await page.locator(SEL.scrollBody).evaluate((element) => element.scrollTop), body: await settledRect(page, SEL.scrollBody)};

        expect(Math.abs(after.first.y - before.first.y), "唤出栏后首块的位置").toBeLessThanOrEqual(0.5);
        expect(after.scrollTop).toBe(before.scrollTop);
        expect(Math.abs(after.body.height - body.height), "唤出栏后正文区高度").toBeLessThanOrEqual(0.5);

        // 再点中部收栏，回到沉浸。
        await tapUntil(page, () => clickAtRatio(page, 0.5), async () => (await barsOpen(page)) === "false");

        const overflow = await page.evaluate(
            ({scrollBody, rootSelector}) => {
                const scroller = document.querySelector<HTMLElement>(scrollBody)!;
                const shell = document.querySelector<HTMLElement>(rootSelector)!;
                return {body: scroller.scrollWidth - scroller.clientWidth, shell: shell.scrollWidth - shell.clientWidth, page: document.documentElement.scrollWidth - document.documentElement.clientWidth};
            },
            {scrollBody: SEL.scrollBody, rootSelector: SEL.root},
        );
        expect(overflow.body, "正文区横向溢出").toBeLessThanOrEqual(0);
        expect(overflow.shell, "外壳横向溢出").toBeLessThanOrEqual(0);
        expect(overflow.page, "页面横向溢出").toBeLessThanOrEqual(0);
    });

    test("14b 底栏五个入口、面板与顶栏；栏隐藏态不可聚焦也不可读", async ({page}) => {
        await openScene(page, "mobile-immersive", "390x844");
        const root = page.locator(SEL.root);
        const top = page.locator(SEL.topbar);
        const bottom = page.locator(SEL.bottombar);

        // 隐藏态：不可聚焦（inert）、读屏看不到（aria-hidden）、数据属性给出可见性。
        await expect(root).toHaveAttribute("data-bars-open", "false");
        for (const bar of [top, bottom]) {
            await expect(bar).toHaveAttribute("data-bar-visible", "false");
            await expect(bar).toHaveAttribute("aria-hidden", "true");
            expect(await bar.evaluate((element) => element.hasAttribute("inert"))).toBe(true);
        }

        await tapUntil(page, () => clickAtRatio(page, 0.5), async () => (await barsOpen(page)) === "true");
        for (const bar of [top, bottom]) {
            await expect(bar).toHaveAttribute("data-bar-visible", "true");
            await expect(bar).not.toHaveAttribute("aria-hidden", /.*/u);
            expect(await bar.evaluate((element) => element.hasAttribute("inert"))).toBe(false);
        }

        // 顶栏：返回与章名；这个场景给了评论插槽，所以有评论入口。
        await expect(top.locator(SEL.action("back"))).toBeVisible();
        await expect(top.locator("[data-reader-topbar-title]")).toBeVisible();
        await expect(top.locator(SEL.action("comments"))).toBeVisible();

        // 底栏：五个槽，次序固定，都在屏内；听书灰显。
        await expect(bottom.locator(SEL.bottomSlot)).toHaveCount(5);
        expect(await bottom.locator(SEL.bottomSlot).evaluateAll((slots) => slots.map((slot) => slot.getAttribute("data-bottom-slot")))).toEqual(["toc", "progress", "theme", "settings", "listen"]);
        const inside = await bottom.locator(`${SEL.bottomSlot} button`).evaluateAll((buttons) =>
            buttons.map((button) => {
                const box = button.getBoundingClientRect();
                return {action: button.getAttribute("data-reader-action"), visible: box.width > 0 && box.height > 0, left: box.left, right: box.right};
            }),
        );
        const barBox = await mustRect(page, SEL.bottombar);
        for (const item of inside) {
            expect(item.visible, `${String(item.action)} 可见`).toBe(true);
            expect(item.left, `${String(item.action)} 在底栏左缘内`).toBeGreaterThanOrEqual(barBox.x - 0.5);
            expect(item.right, `${String(item.action)} 在底栏右缘内`).toBeLessThanOrEqual(barBox.right + 0.5);
        }
        await expect(bottom.locator(SEL.action("listen"))).toBeDisabled();

        // 目录、进度、Aa 各开自己的面板；开面板时栏不收。
        const panels = [
            ["toc", "toc", SEL.toc],
            ["progress", "progress", SEL.progressPanel],
            ["settings", "settings", SEL.settingsPanel],
        ] as const;
        for (const [action, drawer, panel] of panels) {
            await bottom.locator(SEL.action(action)).click();
            await expect(root).toHaveAttribute("data-drawer", drawer);
            await expect(page.locator(panel)).toBeVisible();
            await expect(root).toHaveAttribute("data-bars-open", "true");
            await page.keyboard.press("Escape");
            await expect(root).toHaveAttribute("data-drawer", "closed");
            await expect(page.locator(panel)).toHaveCount(0);
        }

        // 外观是一键轮换，不开面板：跟随、浅、深、回到跟随。
        const modes: string[] = [];
        for (let press = 0; press < 4; press += 1) {
            modes.push((await root.getAttribute("data-theme-mode")) ?? "");
            await bottom.locator(SEL.action("theme")).click();
            await expect(root).not.toHaveAttribute("data-theme-mode", modes.at(-1)!);
            await expect(root).toHaveAttribute("data-drawer", "closed");
        }
        expect(modes).toEqual(["follow", "light", "dark", "follow"]);
        await expect(root).toHaveAttribute("data-theme-mode", "light");
    });

    test("14c 分页的三等分热区：左翻上页、右翻下页、中间唤栏；栏开着时先收栏", async ({page}) => {
        await openScene(page, "mobile-immersive", "390x844");
        await switchToPagedOnMobile(page);
        const total = await pageCount(page);
        expect(total, "手机分页至少三页才测得出来回翻").toBeGreaterThanOrEqual(3);
        expect(await pageNumber(page)).toBe(1);

        const turnTo = async (ratio: number, expectedPage: number): Promise<void> => {
            const from = await pageNumber(page);
            await tapUntil(
                page,
                () => clickAtRatio(page, ratio),
                async () => (await pageNumber(page)) === expectedPage,
            );
            expect(await barsOpen(page), `在 ${String(ratio)} 处点（第 ${String(from)} 页）不唤栏`).toBe("false");
        };

        // 右三分之一：下一页；位置越靠近三分之二线越要覆盖到。
        await turnTo(0.85, 2);
        await turnTo(0.7, 3);
        // 左三分之一：上一页。
        await turnTo(0.15, 2);
        await turnTo(0.3, 1);

        // 中间三分之一：唤栏，页码不动；栏开着时再点任何位置只收栏、不翻页。
        for (const ratio of [0.4, 0.6]) {
            await tapUntil(page, () => clickAtRatio(page, ratio), async () => (await barsOpen(page)) === "true");
            expect(await pageNumber(page), `在 ${String(ratio)} 处点唤栏时页码`).toBe(1);
            await tapUntil(page, () => clickAtRatio(page, 0.85), async () => (await barsOpen(page)) === "false");
            expect(await pageNumber(page), "栏开着时点右侧只收栏").toBe(1);
        }
    });

    test("14c 横向滑动翻页；竖向与过短的拖动不翻页", async ({page}) => {
        await openScene(page, "mobile-immersive", "390x844");
        await switchToPagedOnMobile(page);
        expect(await pageNumber(page)).toBe(1);
        const box = await settledRect(page, SEL.root);
        const y = box.y + box.height / 2;
        const cdp = await page.context().newCDPSession(page);

        /** 一次触摸滑动：按下、分几步移动、抬起；总时长约 100ms，速度够判为滑动。 */
        const swipe = async (fromX: number, toX: number, fromY = y, toY = y): Promise<void> => {
            await cdp.send("Input.dispatchTouchEvent", {type: "touchStart", touchPoints: [{x: fromX, y: fromY}]});
            for (let step = 1; step <= 5; step += 1) {
                await cdp.send("Input.dispatchTouchEvent", {type: "touchMove", touchPoints: [{x: fromX + ((toX - fromX) * step) / 5, y: fromY + ((toY - fromY) * step) / 5}]});
            }
            await cdp.send("Input.dispatchTouchEvent", {type: "touchEnd", touchPoints: []});
        };

        // 不够长（30px）或斜得太多的拖动不算滑动。
        await swipe(box.x + 250, box.x + 220);
        await swipe(box.x + 300, box.x + 180, y - 80, y + 80);
        await frames(page);
        expect(await pageNumber(page), "过短或过斜的拖动不翻页").toBe(1);

        // 向左滑：下一页；向右滑：上一页。
        await swipe(box.x + 300, box.x + 90);
        await expect.poll(() => pageNumber(page)).toBe(2);
        await swipe(box.x + 90, box.x + 300);
        await expect.poll(() => pageNumber(page)).toBe(1);
        expect(await barsOpen(page)).toBe("false");
    });

    test("14c 选区中点右侧不翻页只清选区；点评论气泡开评论、不翻页", async ({page}) => {
        await openScene(page, "mobile-immersive", "390x844");
        await switchToPagedOnMobile(page);
        const box = await settledRect(page, SEL.root);
        expect(await pageNumber(page)).toBe(1);

        // 选中第一段的字，再点右三分之一：只清选区。
        await page.evaluate(() => {
            const paragraph = document.querySelector('[data-block-index="1"] p')!;
            const selection = window.getSelection()!;
            selection.removeAllRanges();
            const range = document.createRange();
            range.selectNodeContents(paragraph);
            selection.addRange(range);
        });
        await expect.poll(() => page.evaluate(() => window.getSelection()?.toString().length ?? 0)).toBeGreaterThan(10);
        await page.touchscreen.tap(box.x + box.width * 0.85, box.y + box.height * 0.5);
        await expect.poll(() => page.evaluate(() => window.getSelection()?.toString().length ?? 0), {message: "选区被清掉"}).toBe(0);
        await frames(page);
        expect(await pageNumber(page), "选区中点右侧不翻页").toBe(1);
        expect(await barsOpen(page)).toBe("false");
        // 选区没了，同一处再点就翻页：证明上一条是被选区拦下，不是点不动。
        await tapUntil(page, () => page.touchscreen.tap(box.x + box.width * 0.85, box.y + box.height * 0.5), async () => (await pageNumber(page)) === 2);
        await page.keyboard.press("ArrowLeft");
        await expect.poll(() => pageNumber(page)).toBe(1);

        // 评论气泡：p_0 有 12 条评论，气泡常显。点它开段评抽屉，页码不变，不唤栏。
        const bubble = page.locator(SEL.bubble("p_0"));
        await expect(bubble).toBeVisible();
        await bubble.tap();
        await expect(page.locator(SEL.root)).toHaveAttribute("data-drawer", "paragraph");
        await expect(page.locator(SEL.mobileComments)).toBeVisible();
        expect(await pageNumber(page), "点气泡不翻页").toBe(1);
    });
});

// ---- 桌面 ----

/**
 * 把外壳里当前一页上的内容读出来：每个叶子的块序号、是否声明页内滚动，以及有没有被裁。
 * 裁切盒：单页是叶子本身（`overflow: hidden`，超高块页改成 `auto`）；对开是叶子里的 `[data-reader-prose]`（叶子另含页眉页脚）。
 */
async function readLeaves(page: Page): Promise<{side: string; blocks: number[]; declaredScroll: boolean; scrollHeight: number; clientHeight: number; overflowY: string; clippedBlocks: number[]}[]> {
    return page.evaluate(
        ({leafSelector, blockSelector}) =>
            [...document.querySelectorAll<HTMLElement>(leafSelector)].map((leaf) => {
                const clip = leaf.getAttribute("data-reader-leaf") === "single" ? leaf : (leaf.querySelector<HTMLElement>("[data-reader-prose]") ?? leaf);
                const clipBox = clip.getBoundingClientRect();
                const blocks = [...leaf.querySelectorAll<HTMLElement>(blockSelector)];
                return {
                    side: leaf.getAttribute("data-reader-leaf") ?? "",
                    blocks: blocks.map((block) => Number(block.dataset.blockIndex)),
                    declaredScroll: leaf.getAttribute("data-leaf-overflow") === "true",
                    scrollHeight: clip.scrollHeight,
                    clientHeight: clip.clientHeight,
                    overflowY: getComputedStyle(clip).overflowY,
                    clippedBlocks: blocks.filter((block) => block.getBoundingClientRect().bottom > clipBox.bottom + 1).map((block) => Number(block.dataset.blockIndex)),
                };
            }),
        {leafSelector: SEL.leaf, blockSelector: SEL.block},
    );
}

/** 滚动模式里正文的全部块序号：分页要逐块对上它。 */
async function allBlockIndexes(page: Page): Promise<number[]> {
    return page.locator(SEL.scrollBody).locator(SEL.block).evaluateAll((rows) => rows.map((row) => Number((row as HTMLElement).dataset.blockIndex)));
}

/**
 * 从第一页翻到最后一页，每页读一次。翻页用键盘（桌面与手机都响应）。
 * 对开时页码按叶子数，一次翻两页（1、3、5……）；换页是 out-in 过渡，所以页码对上之后还要等叶子里的块换成新的一批。
 */
async function readAllPages(page: Page): Promise<Awaited<ReturnType<typeof readLeaves>>[]> {
    await waitPagedReady(page);
    expect(await pageNumber(page)).toBe(1);
    const total = await pageCount(page);
    const spread = (await page.locator(SEL.root).getAttribute("data-effective-mode")) === "paged-spread";
    const step = spread ? 2 : 1;
    const pages: Awaited<ReturnType<typeof readLeaves>>[] = [];
    let previousKey = "";
    for (let index = 1; index <= total; index += step) {
        await expect.poll(() => pageNumber(page), {message: `翻到第 ${String(index)} 页`}).toBe(index);
        let leaves: Awaited<ReturnType<typeof readLeaves>> = [];
        await expect
            .poll(async () => {
                leaves = await readLeaves(page);
                const key = JSON.stringify(leaves.map((leaf) => leaf.blocks));
                return leaves.length === (spread ? 2 : 1) && key !== previousKey;
            }, {message: `第 ${String(index)} 页的叶子换成新内容`})
            .toBe(true);
        await frames(page);
        leaves = await readLeaves(page);
        previousKey = JSON.stringify(leaves.map((leaf) => leaf.blocks));
        pages.push(leaves);
        if (index + step <= total) await page.keyboard.press("ArrowRight");
    }
    return pages;
}

function assertNoClipping(pages: Awaited<ReturnType<typeof readLeaves>>[], label: string): void {
    for (const [pageIndex, leaves] of pages.entries()) {
        for (const leaf of leaves) {
            const where = `${label} 第 ${String(pageIndex + 1)} 页 ${leaf.side}`;
            if (leaf.declaredScroll) {
                // 超高块独占一页、页内自己滚：内容确实比盒子高，盒子允许纵向滚动。
                expect(leaf.scrollHeight, `${where} 声明了页内滚动`).toBeGreaterThan(leaf.clientHeight);
                expect(leaf.overflowY, `${where} 页内可滚`).toMatch(/auto|scroll/u);
                continue;
            }
            expect(leaf.scrollHeight - leaf.clientHeight, `${where} 内容高 ${String(leaf.scrollHeight)} 超出盒高 ${String(leaf.clientHeight)}`).toBeLessThanOrEqual(1);
            expect(leaf.clippedBlocks, `${where} 有块的下沿越过了盒子`).toEqual([]);
        }
    }
}

function assertEachBlockOnce(pages: Awaited<ReturnType<typeof readLeaves>>[], expected: readonly number[], label: string): void {
    const seen = pages.flatMap((leaves) => leaves.flatMap((leaf) => leaf.blocks));
    expect(seen, `${label} 每个块恰好出现一次，且按顺序`).toEqual([...expected]);
}

test.describe("桌面（1440 宽画布）", () => {
    test("14f 纸面宽 960；正文列宽三档 640、700、760，在设置里切", async ({page}) => {
        await openScene(page, "desktop-scroll", "1440x900");
        await expect(page.locator(SEL.root)).toHaveAttribute("data-viewport-kind", "desktop");
        const paper = await settledRect(page, SEL.paper);
        expect(Math.round(paper.width), "纸面宽").toBe(960);

        const prose = (): Promise<Box> => settledRect(page, SEL.prose);
        expect(Math.round((await prose()).width), "缺省列宽").toBe(700);

        for (const measure of [640, 760, 700]) {
            await page.locator(SEL.topbar).locator(SEL.action("settings")).click();
            await expect(page.locator(SEL.settingsPanel)).toBeVisible();
            await page.locator(SEL.measureOption(measure)).click();
            await expect.poll(async () => Math.round((await rectOf(page, SEL.prose))?.width ?? 0), {message: `列宽 ${String(measure)}`}).toBe(measure);
            await page.keyboard.press("Escape");
            await expect(page.locator(SEL.settingsPanel)).toHaveCount(0);
            // 纸面不随列宽变。
            expect(Math.round((await settledRect(page, SEL.paper)).width)).toBe(960);
        }
    });

    test("14f 打开段评并栏前后正文列宽不变、只平移，且不压住并栏", async ({page}) => {
        await openScene(page, "desktop-scroll", "1440x900");
        // 取最宽一档：最容易在并栏时被挤窄。
        await page.locator(SEL.topbar).locator(SEL.action("settings")).click();
        await page.locator(SEL.measureOption(760)).click();
        await page.keyboard.press("Escape");
        await expect(page.locator(SEL.settingsPanel)).toHaveCount(0);
        const before = await settledRelRect(page, SEL.prose);
        expect(Math.round(before.width)).toBe(760);

        // 气泡平时淡出，鼠标移上去才显；点它走读者真实路径。
        await tapUntil(
            page,
            async () => {
                await page.locator(`${SEL.block}[data-block-index="3"]`).hover();
                await page.locator(SEL.bubble("p_3")).click();
            },
            async () => (await page.locator(SEL.root).getAttribute("data-drawer")) === "paragraph",
        );
        await expect(page.locator(SEL.dock)).toHaveAttribute("data-reader-paragraph-drawer", "");
        const after = await settledRelRect(page, SEL.prose);
        const dock = await settledRelRect(page, SEL.dock);

        expect(Math.abs(after.width - before.width), "并栏前后列宽").toBeLessThanOrEqual(0.5);
        expect(after.x, "正文向左让出位置").toBeLessThan(before.x - 1);
        expect(Math.round(dock.width), "并栏宽").toBe(380);
        expect(after.right, "正文列不压住并栏").toBeLessThanOrEqual(dock.x + 0.5);

        // 关掉后回到原位。
        await page.locator("[data-reader-dock-close]").click();
        await expect(page.locator(SEL.root)).toHaveAttribute("data-drawer", "closed");
        const closed = await settledRelRect(page, SEL.prose);
        expect(Math.abs(closed.x - before.x)).toBeLessThanOrEqual(0.5);
        expect(Math.abs(closed.width - before.width)).toBeLessThanOrEqual(0.5);
    });

    test("14f 双页对开在够宽时出现；开并栏时落回单页，关掉又回来；窄画布不提供对开", async ({page}) => {
        await openScene(page, "desktop-spread", "1440x900");
        await waitPagedReady(page);
        const root = page.locator(SEL.root);
        await expect(root).toHaveAttribute("data-effective-mode", "paged-spread");
        await expect(page.locator(SEL.leaf)).toHaveCount(2);
        const spreadPaper = await settledRect(page, SEL.paper);
        expect(Math.round(spreadPaper.width), "对开的纸面宽").toBe(1260);

        // 开并栏：容器放不下两页，落回单页（偏好仍是对开）。
        await page.locator(`${SEL.block}[data-block-index="3"]`).first().hover();
        await tapUntil(
            page,
            () => page.locator(SEL.bubble("p_3")).first().click(),
            async () => (await root.getAttribute("data-drawer")) === "paragraph",
        );
        await expect(root).toHaveAttribute("data-effective-mode", "paged-single");
        await expect(page.locator(SEL.leaf)).toHaveCount(1);
        await page.locator("[data-reader-dock-close]").click();
        await expect(root).toHaveAttribute("data-drawer", "closed");
        await expect(root).toHaveAttribute("data-effective-mode", "paged-spread");
        await expect(page.locator(SEL.leaf)).toHaveCount(2);

        // 窄画布：同样的偏好落回单页，设置里没有对开这一项。
        await openScene(page, "desktop-spread", "1100x900");
        await waitPagedReady(page);
        await expect(root).toHaveAttribute("data-viewport-kind", "desktop");
        await expect(root).toHaveAttribute("data-effective-mode", "paged-single");
        await expect(page.locator(SEL.leaf)).toHaveCount(1);
        await page.locator(SEL.topbar).locator(SEL.action("settings")).click();
        await expect(page.locator(SEL.modeOption("paged-single"))).toBeVisible();
        await expect(page.locator(SEL.modeOption("paged-spread"))).toHaveCount(0);
    });

    test("14e 单页分页：逐页内容不裁切，每个块出现一次且按顺序", async ({page}) => {
        await openScene(page, "desktop-scroll", "1440x900");
        const blocks = await allBlockIndexes(page);
        expect(blocks.length, "滚动模式里的块").toBeGreaterThanOrEqual(10);

        await openScene(page, "desktop-paged", "1440x900");
        const pages = await readAllPages(page);
        expect(pages.length, "分出多页").toBeGreaterThanOrEqual(2);
        assertNoClipping(pages, "单页");
        assertEachBlockOnce(pages, blocks, "单页");
        // 尾部操作（作者的话、章评与下一章）在最后一页，也不能把最后一页撑出盒子：assertNoClipping 已量到。
    });

    test("14e 双页对开：每一页的左右叶子都不裁切，块不重复", async ({page}) => {
        await openScene(page, "desktop-scroll", "1440x900");
        const blocks = await allBlockIndexes(page);
        await openScene(page, "desktop-spread", "1440x900");
        const pages = await readAllPages(page);
        assertNoClipping(pages, "对开");
        // 对开：先左叶后右叶，页与页之间按顺序。
        assertEachBlockOnce(pages, blocks, "对开");
    });

    test("14e 双页对开：奇数页与偶数页的章末都有收尾屏，下一章按钮看得见、不被裁", async ({page}) => {
        // 页数奇偶由字号改变：每次重开场景，在设置里把字号加或减几档，直到奇数页与偶数页各量过一次。
        test.setTimeout(240_000);
        const parities = new Set<string>();
        for (const steps of [0, 1, 2, -1]) {
            if (parities.size === 2) break;
            await openScene(page, "desktop-spread", "1440x900");
            await waitPagedReady(page);
            if (steps !== 0) {
                await page.locator(SEL.topbar).locator(SEL.action("settings")).click();
                await expect(page.locator(SEL.settingsPanel)).toBeVisible();
                const button = page.locator(`[data-reader-setting="${steps > 0 ? "font-inc" : "font-dec"}"]`);
                for (let i = 0; i < Math.abs(steps); i += 1) await button.click();
                await page.keyboard.press("Escape");
                await expect(page.locator(SEL.settingsPanel)).toHaveCount(0);
                await waitPagedReady(page);
            }
            const total = await pageCount(page);
            parities.add(total % 2 === 0 ? "even" : "odd");
            const end = page.locator(".nbr-leaf-end");
            // 翻页键按到收尾屏出现为止；收尾屏之后再按就是换章，所以出现就停。
            for (let presses = 0; presses <= total && (await end.count()) === 0; presses += 1) {
                await page.keyboard.press("ArrowRight");
                await frames(page);
            }
            await expect(end, `字号 ${String(steps)} 档（共 ${String(total)} 页）`).toHaveCount(1);
            const next = end.locator("[data-reader-nav='next-chapter']");
            await expect(next).toBeVisible();
            const [endBox, nextBox, paperBox] = await Promise.all([mustRect(page, ".nbr-leaf-end"), mustRect(page, ".nbr-leaf-end [data-reader-nav='next-chapter']"), mustRect(page, SEL.paper)]);
            expect(nextBox.bottom, "下一章按钮在收尾屏内").toBeLessThanOrEqual(endBox.bottom + 1);
            expect(endBox.bottom, "收尾屏在纸面内").toBeLessThanOrEqual(paperBox.bottom + 1);
            // 偶数页时收尾在左叶、右叶是空白纸；奇数页时收尾在右叶。
            const side = total % 2 === 0 ? "left" : "right";
            await expect(page.locator(`[data-reader-leaf="${side}"] .nbr-leaf-end`)).toHaveCount(1);
        }
        expect([...parities].sort(), "样本字号要覆盖奇数页与偶数页").toEqual(["even", "odd"]);
    });

    test("14e 超高块独占一页、在页内自己滚；其余页不裁切、块不重复", async ({page}) => {
        await openScene(page, "desktop-scroll", "1440x900");
        const blocks = await allBlockIndexes(page);
        await openScene(page, "oversized", "1440x900");
        const pages = await readAllPages(page);
        assertNoClipping(pages, "超高块");
        assertEachBlockOnce(pages, blocks, "超高块");

        const scrolling = pages.flatMap((leaves, index) => leaves.filter((leaf) => leaf.declaredScroll).map(() => index));
        expect(scrolling, "恰好有一页声明了页内滚动").toHaveLength(1);
        const alone = pages[scrolling[0]!]![0]!;
        expect(alone.blocks, "超高块独占这一页").toEqual([7]);

        // 翻回那一页（读完时停在最后一页），真的滚一滚。
        const target = scrolling[0]! + 1;
        for (let current = pages.length; current > target; current -= 1) await page.keyboard.press("ArrowLeft");
        await expect.poll(() => pageNumber(page)).toBe(target);
        await expect(page.locator(SEL.stage)).toHaveAttribute("data-page-overflow", "true");
        const scrolled = await page.locator(`${SEL.leaf}[data-leaf-overflow="true"]`).evaluate(async (leaf) => {
            const last = leaf.querySelector("li:last-child")!;
            const hiddenBefore = last.getBoundingClientRect().bottom > leaf.getBoundingClientRect().bottom;
            leaf.scrollTop = leaf.scrollHeight;
            await new Promise((resolve) => requestAnimationFrame(resolve));
            return {hiddenBefore, scrollTop: leaf.scrollTop, lastBottom: last.getBoundingClientRect().bottom, boxBottom: leaf.getBoundingClientRect().bottom};
        });
        expect(scrolled.hiddenBefore, "滚之前最后一条在盒外").toBe(true);
        expect(scrolled.scrollTop, "页内确实滚动了").toBeGreaterThan(0);
        expect(scrolled.lastBottom, "滚到底后最后一条在盒内").toBeLessThanOrEqual(scrolled.boxBottom + 1);
    });

    test("方言块外的正文文字：亮、暗两色下对比度不低于 4.5（段落与引用）", async ({page}) => {
        for (const colorway of ["light", "dark"] as const) {
            await openScene(page, "desktop-scroll", "1440x900", {colorway});
            await frames(page);
            const ratios = await textContrasts(page, [
                {name: "段落", selector: `${SEL.block}[data-block-type="paragraph"] p`},
                {name: "标题", selector: `${SEL.block}[data-block-type="heading"] h2`},
                {name: "引用", selector: `${SEL.block}[data-block-type="quote"] blockquote p`},
            ]);
            for (const item of ratios) {
                expect(item.ratio, `${colorway} ${item.name}`).not.toBeNull();
                expect(item.ratio!, `${colorway} ${item.name} 对比度`).toBeGreaterThanOrEqual(4.5);
            }
        }
    });
});
