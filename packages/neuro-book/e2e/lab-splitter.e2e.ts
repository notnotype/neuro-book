/**
 * 独立 `Splitter` 的分隔线在真实浏览器里的样子（packages/nb-layout/src/vue/Splitter.md）：光标、悬停线的像素位置、面板内容的层级。
 * 这几样由浏览器的样式、层叠与栅格化决定，dom 测试量不到；手势与几何在 nb-layout 的 `splitter.dom.test.ts`。
 */
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import type {LabDebugState} from "nbook/plugins/lab/shared/debug-api";

import {startDevSession} from "./fixtures";
import type {DevSession} from "./fixtures";

let tmp = "";
let dev: DevSession;

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "lab-splitter");
    dev = await startDevSession(join(tmp, "state"));
});

test.afterAll(async () => {
    dev.child.kill("SIGTERM");
    expect(await dev.exit).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const labState = (page: Page) => page.evaluate(() => (window as unknown as {__nbLab?: {state(): LabDebugState}}).__nbLab?.state());

async function open(page: Page, scene: string): Promise<void> {
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto(`${dev.pageUrl}lab?c=Splitter&s=${scene}&theme=nbook&cw=light&vp=900x400`);
    await expect.poll(async () => (await labState(page))?.ready).toBe(true);
    await expect(page.locator("[data-splitter]")).toBeVisible();
}

const sash = (page: Page, index: number): Locator => page.locator("[data-splitter] > [data-sash]").nth(index);

/** 指针停在分隔线中段，返回那一点的元素用的光标。 */
async function cursorOver(page: Page, line: Locator): Promise<string> {
    const box = (await line.boundingBox())!;
    const point = {x: box.x + box.width / 2, y: box.y + box.height / 2};
    await page.mouse.move(point.x, point.y);
    return page.evaluate(({x, y}) => getComputedStyle(document.elementFromPoint(x, y)!).cursor, point);
}

/**
 * 距分隔线顶端 `offsetY` 的那一行像素里，画成悬停线颜色的设备像素列，相对静止接缝的近端边（设备像素）。
 * 按屏幕截图数，不读样式：线被盖住一半、落在半个像素上，计算样式都看不出来。
 */
async function paintedColumns(page: Page, line: Locator, offsetY: number): Promise<number[]> {
    const MARGIN_PX = 6;
    const spot = await line.evaluate((element) => {
        const seam = element.querySelector(".sash-seam")!.getBoundingClientRect();
        return {left: seam.left, top: element.getBoundingClientRect().top, dpr: window.devicePixelRatio, color: getComputedStyle(element.querySelector(".sash-line")!, "::before").backgroundColor};
    });
    const clip = {x: Math.floor(spot.left) - MARGIN_PX, y: Math.round(spot.top + offsetY), width: MARGIN_PX * 2 + 1, height: 1};
    const shot = (await page.screenshot({clip})).toString("base64");
    const columns = await page.evaluate(async ({data, color}) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = 1;
        const context = canvas.getContext("2d")!;
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        const wanted = [...context.getImageData(0, 0, 1, 1).data];
        context.drawImage(image, 0, 0);
        const pixels = context.getImageData(0, 0, image.width, 1).data;
        return Array.from({length: image.width}, (_, column) => column)
            .filter((column) => wanted.every((channel, index) => Math.abs(channel - pixels[column * 4 + index]!) <= 2));
    }, {data: shot, color: spot.color});
    const seamColumn = Math.round((spot.left - clip.x) * spot.dpr);
    return columns.map((column) => column - seamColumn);
}

test("拖得动的分隔线悬停时是缩放光标，停用的不换光标、也不亮线", async ({page}) => {
    await open(page, "horizontal");
    expect(await cursorOver(page, sash(page, 0))).toBe("ew-resize");
    await expect(sash(page, 0)).toHaveAttribute("data-sash-revealed", "true");

    await open(page, "disabled");
    await expect(sash(page, 0)).toHaveAttribute("aria-disabled", "true");
    expect(await cursorOver(page, sash(page, 0))).toBe("auto");
    await expect(page.locator("html")).not.toHaveAttribute("data-nb-sash-cursor");
});

test("上下分区里两侧都挪不动的分隔线同样不换光标", async ({page}) => {
    await open(page, "sections");
    expect(await cursorOver(page, sash(page, 0))).toBe("ns-resize");
    await page.locator("[data-section-toggle=outline]").click();
    await expect(sash(page, 0)).toHaveAttribute("aria-disabled", "true");
    expect(await cursorOver(page, sash(page, 0))).toBe("auto");
});

for (const dpr of [1, 2]) {
    test.describe(`设备像素比 ${dpr}`, () => {
        test.use({deviceScaleFactor: dpr});

        test("悬停线在静止接缝两侧各宽 1px、边缘是实的，层级更高的吸顶栏压不掉它", async ({page}) => {
            await open(page, "stacking");
            // 接缝起点左边 1px 到右边 2px：3 个 CSS 像素，按设备像素数列。
            const expected = Array.from({length: 3 * dpr}, (_, index) => index - dpr);
            for (const index of [0, 1]) {
                const line = sash(page, index);
                const box = (await line.boundingBox())!;
                await page.mouse.move(box.x + box.width / 2, box.y + 200);
                await expect(line).toHaveAttribute("data-sash-revealed", "true");
                // 吸顶栏高 64，主题让线的两端各缩进 16：40 在吸顶栏里，200 在它下面。
                expect(await paintedColumns(page, line, 40)).toEqual(expected);
                expect(await paintedColumns(page, line, 200)).toEqual(expected);
            }
        });
    });
}

test("写了 overflow: visible 的面板里，就地渲染的 fixed 浮层盖得住两边的面板与分隔线", async ({page}) => {
    await open(page, "stacking");
    const points: {x: number; y: number}[] = [];
    for (const target of [page.locator("[data-sticky=outline]"), page.locator("[data-sticky=notes]"), sash(page, 0), sash(page, 1)]) {
        const box = (await target.boundingBox())!;
        points.push({x: box.x + box.width / 2, y: box.y + box.height / 2});
    }
    const covered = () => page.evaluate((spots) => spots.map(({x, y}) => document.elementFromPoint(x, y)?.closest("[data-overlay]") != null), points);
    expect(await covered()).toEqual([false, false, false, false]);
    await page.locator("[data-overlay-open]").click();
    expect(await covered()).toEqual([true, true, true, true]);
});
