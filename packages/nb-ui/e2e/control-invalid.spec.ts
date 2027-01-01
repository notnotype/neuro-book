import type {Locator, Page} from "@playwright/test";
import {test, expect} from "./fixtures";

/**
 * 出错的输入框悬停、聚焦时保持柔和出错边与外环，不被常态/聚焦规则盖成强调色（w00030 t02；w00076 重做）。
 *
 * 出错样式由 styles.css 的 `.nb-ui-control.nb-ui-control-invalid` 给，与它同层的 `.nb-ui-control:focus` 等规则
 * 靠双类选择器压过；控件模板上的原子类在 utilities 层，不设 border-color。这条用例读计算样式，
 * 样式层的裁决只有真实浏览器能给出答案。
 */

async function probeColor(page: Page, expr: string): Promise<string> {
    return page.evaluate((value) => {
        const probe = document.createElement("span");
        probe.style.color = value;
        document.body.append(probe);
        const color = getComputedStyle(probe).color;
        probe.remove();
        return color;
    }, expr);
}

const borderColor = (input: Locator): Promise<string> => input.evaluate((element) => getComputedStyle(element).borderTopColor);
const boxShadow = (input: Locator): Promise<string> => input.evaluate((element) => getComputedStyle(element).boxShadow);

test("出错的输入框在常态、悬停与聚焦时保持出错调和边与外环，且不被普通聚焦色覆盖", async ({page}) => {
    await page.goto("/acceptance/control-invalid?scene=default&theme=nbook&colorway=nbook-light");
    const invalid = page.locator("[data-fixture-invalid]");
    const normal = page.locator("[data-fixture-normal]");
    await expect(invalid).toBeVisible({timeout: 30_000});

    const normalBorder = await borderColor(normal);
    const focusOutline = await probeColor(page, "var(--focus-outline)");
    const restDanger = await probeColor(page, "color-mix(in srgb, var(--status-danger) 56%, var(--control-outline, var(--border-color)))");
    const hoverDanger = await probeColor(page, "color-mix(in srgb, var(--status-danger) 68%, var(--control-outline, var(--border-color)))");
    const focusDanger = await probeColor(page, "color-mix(in srgb, var(--status-danger) 78%, var(--control-outline, var(--border-color)))");

    expect(normalBorder, "正常输入框的边框不是出错色").not.toBe(restDanger);

    await expect.poll(() => borderColor(invalid), {message: "常态边框是调和出错色"}).toBe(restDanger);
    expect(await boxShadow(invalid), "常态带有平滑外环").not.toBe("none");

    await invalid.hover();
    await expect.poll(() => borderColor(invalid), {message: "悬停时边框按出错阶加深"}).toBe(hoverDanger);

    await invalid.focus();
    await expect.poll(() => borderColor(invalid), {message: "聚焦时边框保持出错聚焦色而非普通聚焦色"}).toBe(focusDanger);
    expect(await borderColor(invalid), "聚焦时不被普通焦点边框色覆盖").not.toBe(focusOutline);
});
