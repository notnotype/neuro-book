import type {Locator, Page} from "@playwright/test";
import {test, expect} from "./fixtures";

/**
 * 浮层触发器里直接放 `Tooltip`：点击要打开浮层，浮层贴着那个按钮定位，Esc 后焦点回到它。
 * 定位要真实布局：`Tooltip` 的根不是元素，浮层找错锚点时会画到窗口角上。
 */

async function gotoPage(page: Page): Promise<void> {
    await page.goto("/acceptance/tooltip-trigger?theme=nbook&colorway=nbook-light");
    await expect(page.locator("[data-fixture-popover]")).toBeVisible();
}

/** 浮层在按钮下方、左缘对齐（`align="start"`）。浮层有进场动画，等位置稳定。 */
async function expectBelow(button: Locator, panel: Locator): Promise<void> {
    await expect.poll(async () => {
        const anchor = (await button.boundingBox())!;
        const box = (await panel.boundingBox())!;
        return {gap: box.y - anchor.y - anchor.height >= 0 && box.y - anchor.y - anchor.height <= 12, left: Math.abs(box.x - anchor.x) <= 2};
    }).toEqual({gap: true, left: true});
}

test("Popover：悬停出提示，点击开浮层且贴着按钮，Esc 关掉后焦点回到按钮", async ({page}) => {
    await gotoPage(page);
    const button = page.locator("[data-fixture-popover]");
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await button.hover();
    await expect(page.locator(".nb-ui-tooltip-surface")).toContainText("颜色");

    await button.click();
    const panel = page.locator("[role='dialog']");
    await expect(panel).toContainText("色板");
    await expect(button).toHaveAttribute("aria-expanded", "true");
    await expectBelow(button, panel);

    // 悬停提示还开着时，第一下 Esc 先收提示。
    await page.mouse.move(0, 0);
    await expect(page.locator(".nb-ui-tooltip-surface")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(button).toBeFocused();
});

test("DropdownMenu：点击开菜单且贴着按钮，选一项后焦点回到按钮", async ({page}) => {
    await gotoPage(page);
    const button = page.locator("[data-fixture-menu]");
    await expect(button).toHaveAttribute("aria-haspopup", "menu");
    await button.click();
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    await expect(button).toHaveAttribute("aria-expanded", "true");
    await expectBelow(button, menu);

    await menu.getByRole("menuitem", {name: "二级标题"}).click();
    await expect(page.locator("[data-fixture-picked]")).toHaveText("h2");
    await expect(menu).toHaveCount(0);
    await expect(button).toBeFocused();
});
