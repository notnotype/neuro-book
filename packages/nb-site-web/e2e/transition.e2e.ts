/**
 * 站点外壳里换页、换节的过渡（构建产物加假接口），开与不开减弱动效各跑一遍：旧页先淡出、新页后淡入，两页的字不同时看得见；
 * 旧页还看得见时版式不动（滚动位置、内容列的宽度都等它走了才换），新页淡入时已经在落定后的位置；走完只剩一页。另核对旧页在场时
 * 看不见的新页接不到点击与键盘焦点，旧看板的图跟着页面淡出、移出页面后才释放。组件测试看不到样式，样式入口没导入、过渡类被
 * 别的规则盖住时只有这里会失败。
 *
 * 过渡只有几百毫秒，不按时长等、也不逐帧抓：量不透明度与位置时在页面里等到两页都带着过渡，把动画停在指定时刻读；要在过渡中途
 * 做几步操作时把旧页的淡出时长拉长。机器忙时结果也一样。
 */

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";

import {installFakeIdentity} from "./fake-api";
import type {FakeIdentity} from "./fake-api";

let fake: FakeIdentity;

test.afterEach(() => {
    expect(fake.unexpected).toEqual([]);
});

/** 外壳按路由换页的那一层。 */
const PAGES = "[data-nb-site-section-page] > [data-nb-site-transition]";
/** 账号页里按节换的那一层。 */
const SECTIONS = '[data-site-page="account"] > [data-nb-site-transition]';
const LEAVING = ".nb-site-page-leave-active";

interface Place {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly scrollTop: number;
}

/** 这一层里现在这一页的位置，连同内容区滚到哪。 */
async function placeOf(page: Page, layer: string): Promise<Place> {
    return page.evaluate((selector) => {
        const rect = document.querySelector(`${selector} > :not([inert])`)!.getBoundingClientRect();
        return {left: rect.left, top: rect.top, width: rect.width, scrollTop: document.querySelector("main")!.scrollTop};
    }, layer);
}

interface Switch {
    /** 旧页淡出到一半时：它的位置，两页各自的不透明度；`newOpacityAtEnd` 是旧页快淡完时新页的不透明度。 */
    readonly leaving: Place & {readonly oldOpacity: number; readonly newOpacity: number; readonly newOpacityAtEnd: number};
    /** 旧页刚移出页面、新页淡入到一半时：新页的位置与不透明度。 */
    readonly entering: Place & {readonly newOpacity: number};
}

/** 点一下 `trigger` 换页，记下过渡中途两个时刻的样子；这一层没有走过渡时回 `null`。 */
async function watchSwitch(page: Page, layer: string, trigger: string): Promise<Switch | null> {
    return page.evaluate(
        ({selector, target, leavingClass}) =>
            new Promise<Switch | null>((resolve) => {
                const container = document.querySelector(selector)!;
                const main = document.querySelector("main")!;
                const place = (element: Element): Place => {
                    const rect = element.getBoundingClientRect();
                    return {left: rect.left, top: rect.top, width: rect.width, scrollTop: main.scrollTop};
                };
                /** 把元素上的过渡停在它自己进行到 `progress` 的时刻，读不透明度，再放它接着走。 */
                const halfway = (animated: Element, read: Element[] = [], progress = 0.5): number[] => {
                    const animations = [...animated.getAnimations()];
                    const timing = animations[0]!.effect!.getComputedTiming();
                    const at = (timing.delay ?? 0) + Number(timing.duration) * progress;
                    const others = read.flatMap((element) => element.getAnimations());
                    for (const animation of [...animations, ...others]) {
                        animation.pause();
                        animation.currentTime = at;
                    }
                    const values = [animated, ...read].map((element) => Number(getComputedStyle(element).opacity));
                    for (const animation of [...animations, ...others]) animation.play();
                    return values;
                };
                let leaving: Switch["leaving"] | undefined;
                let frames = 0;
                const tick = (): void => {
                    const old = container.querySelector(`:scope > ${leavingClass}`);
                    const next = container.querySelector(`:scope > :not(${leavingClass})`);
                    if (leaving === undefined) {
                        if (old !== null && next !== null && old.getAnimations().length > 0 && next.getAnimations().length > 0) {
                            const [, newOpacityAtEnd] = halfway(old, [next], 0.95) as [number, number];
                            const [oldOpacity, newOpacity] = halfway(old, [next]) as [number, number];
                            leaving = {...place(old), oldOpacity, newOpacity, newOpacityAtEnd};
                        }
                    } else if (old === null && next !== null && next.getAnimations().length > 0) {
                        const [newOpacity] = halfway(next) as [number];
                        resolve({leaving, entering: {...place(next), newOpacity}});
                        return;
                    }
                    // 过渡一共几百毫秒；过了这么多帧还没看到，就是没走过渡。
                    frames += 1;
                    if (frames > 600) resolve(null);
                    else requestAnimationFrame(tick);
                };
                document.querySelector<HTMLElement>(target)!.click();
                tick();
            }),
        {selector: layer, target: trigger, leavingClass: LEAVING},
    );
}

async function settled(page: Page, layer: string): Promise<void> {
    await expect(page.locator("[data-nb-site-transitioning]")).toHaveCount(0);
    await expect(page.locator(`${layer} > *`)).toHaveCount(1);
}

/** 内容区滚到底，回滚了多少：要大于 0，“回到顶上”才有东西可看。 */
async function scrollToBottom(page: Page): Promise<number> {
    return page.locator("main").evaluate((main) => {
        main.scrollTop = main.scrollHeight;
        return main.scrollTop;
    });
}

function expectFadeThrough(seen: Switch | null, before: Place): asserts seen is Switch {
    expect(seen, "没有走过渡").not.toBeNull();
    const {leaving, entering} = seen!;
    expect(leaving.oldOpacity).toBeGreaterThan(0);
    expect(leaving.oldOpacity).toBeLessThan(1);
    expect(leaving.newOpacity).toBe(0);
    expect(leaving.newOpacityAtEnd).toBe(0);
    expect(entering.newOpacity).toBeGreaterThan(0);
    expect(entering.newOpacity).toBeLessThan(1);
    // 旧页还看得见时一像素都不动。
    expect({left: leaving.left, top: leaving.top, width: leaving.width, scrollTop: leaving.scrollTop}).toEqual(before);
    expect(entering.scrollTop).toBe(0);
}

for (const {name, reducedMotion} of [
    {name: "不开减弱动效", reducedMotion: "no-preference"},
    {name: "减弱动效", reducedMotion: "reduce"},
] as const) {
    test.describe(name, () => {
        test.use({contextOptions: {reducedMotion}});

        test("管理面板的长页换到账号页：旧页淡出时滚动位置与内容列宽度不动，新页淡入时已在落定的位置，走完只剩一页", async ({page}) => {
            fake = await installFakeIdentity(page, {session: "admin"});
            await page.setViewportSize({width: 1920, height: 700});
            await page.goto("/admin");
            await expect(page.locator('[data-site-chart="active"] canvas').first()).toBeVisible();
            await settled(page, PAGES);
            expect(await scrollToBottom(page)).toBeGreaterThan(0);
            const before = await placeOf(page, PAGES);

            const seen = await watchSwitch(page, PAGES, '[data-site-account-nav="profile"]');

            expectFadeThrough(seen, before);
            await settled(page, PAGES);
            const after = await placeOf(page, PAGES);
            expect({left: seen.entering.left, top: seen.entering.top, width: seen.entering.width}).toEqual({left: after.left, top: after.top, width: after.width});
            // 前提：两页的内容列确实不一样宽，上面“旧页不动”才量得出提前换宽。
            expect(after.width).toBeLessThan(before.width);
        });

        test("账号里从长的一节换到短的一节：旧节淡出时内容区不回顶，新节淡入时已在落定的位置", async ({page}) => {
            fake = await installFakeIdentity(page, {session: "user"});
            await page.setViewportSize({width: 1440, height: 420});
            await page.goto("/account/profile");
            await expect(page.locator('[data-site-account-section="profile"]')).toBeVisible();
            await settled(page, SECTIONS);
            expect(await scrollToBottom(page)).toBeGreaterThan(0);
            const before = await placeOf(page, SECTIONS);

            const seen = await watchSwitch(page, SECTIONS, '[data-site-account-nav="security"]');

            expectFadeThrough(seen, before);
            await settled(page, SECTIONS);
            const after = await placeOf(page, SECTIONS);
            expect({left: seen.entering.left, top: seen.entering.top, width: seen.entering.width}).toEqual({left: after.left, top: after.top, width: after.width});
            await expect(page.locator("[data-site-account-section]")).toHaveAttribute("data-site-account-section", "security");
        });
    });
}

test.describe("旧页淡出途中", () => {
    test.use({contextOptions: {reducedMotion: "no-preference"}});

    /** 把旧页的淡出（连带新页的延迟）拉长到几秒，过渡中途的几步操作都落在这段里。 */
    async function slowLeave(page: Page): Promise<void> {
        await page.addStyleTag({content: ":root { --motion-fast: 5s !important; }"});
    }

    test("看不见的新节接不到点击与键盘焦点；旧节走了以后照常能用", async ({page}) => {
        fake = await installFakeIdentity(page, {session: "user"});
        const ended: string[] = [];
        page.on("request", (request) => {
            if (request.method() === "DELETE") ended.push(new URL(request.url()).pathname);
        });
        await page.setViewportSize({width: 1440, height: 900});
        await page.goto("/account/profile");
        await expect(page.locator('[data-site-account-section="profile"]')).toBeVisible();
        await settled(page, SECTIONS);
        await slowLeave(page);

        await page.locator('[data-site-account-nav="sessions"]').click();
        await expect(page.locator(`${SECTIONS} > ${LEAVING}`)).toHaveCount(1);
        const end = page.locator('[data-site-account-session="2"] button');
        const target = (await end.boundingBox())!;
        await page.mouse.click(target.x + target.width / 2, target.y + target.height / 2);
        // 从点过的导航项一路 Tab：两节叠在一起的这段时间里，焦点不进任何一节。
        await page.locator('[data-site-account-nav="sessions"]').focus();
        const focusedInContent: string[] = [];
        for (let step = 0; step < 12; step += 1) {
            await page.keyboard.press("Tab");
            const inside = await page.evaluate((selector) => (document.querySelector(selector)!.contains(document.activeElement) ? document.activeElement!.textContent : null), SECTIONS);
            if (inside !== null) focusedInContent.push(inside);
        }
        // 前提：上面的操作做完时旧节还在场。
        await expect(page.locator(`${SECTIONS} > ${LEAVING}`)).toHaveCount(1);
        // 软断言：焦点进去了时，下面点击有没有发出请求照样核对。
        expect.soft(focusedInContent).toEqual([]);

        await settled(page, SECTIONS);
        await end.click();
        // 上面那一下要是发出了请求，这里会看到两次。
        await expect(page.locator('[data-site-account-session="2"]')).toHaveCount(0);
        expect(ended).toHaveLength(1);
    });

    test("旧看板的图跟着页面淡出，页面移出后图才释放", async ({page}) => {
        fake = await installFakeIdentity(page, {session: "admin"});
        await page.setViewportSize({width: 1440, height: 900});
        await page.goto("/admin");
        await expect(page.locator('[data-site-chart="active"] canvas').first()).toBeVisible();
        await expect(page.locator('[data-site-chart="online"] canvas').first()).toBeVisible();
        await settled(page, PAGES);
        const charts = await Promise.all(["active", "online"].map(async (id) => (await page.locator(`[data-site-chart="${id}"]`).elementHandle())!));
        const canvases = (): Promise<{connected: boolean; drawn: boolean}[]> =>
            Promise.all(charts.map((chart) => chart.evaluate((element) => ({connected: element.isConnected, drawn: element.querySelector("canvas") !== null}))));
        await slowLeave(page);

        await page.locator('[data-site-account-nav="profile"]').click();
        await expect(page.locator(`${PAGES} > ${LEAVING}`)).toHaveCount(1);
        expect(await canvases()).toEqual([{connected: true, drawn: true}, {connected: true, drawn: true}]);

        await settled(page, PAGES);
        await expect.poll(canvases).toEqual([{connected: false, drawn: false}, {connected: false, drawn: false}]);
    });
});
