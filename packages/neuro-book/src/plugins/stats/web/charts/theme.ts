/**
 * 图表的颜色与字体：ECharts 不认 CSS 变量，从图表容器的计算样式里读出交给配置（`options.ts`）。换明暗之后要重读（`StatsChart.vue`）。
 * 模型的类别色与净减的暖色是统计页自己的变量（`StatsPage.vue` 的 `--stats-series-*`、`--stats-other`、`--stats-negative`）。
 */

import type {ChartTheme} from "./options";

function read(style: CSSStyleDeclaration, name: string): string {
    const value = style.getPropertyValue(name).trim();
    // 读不到说明主题或统计页的变量没装上：抛出，不让图悄悄画成黑色。
    if (value === "") throw new Error(`图表容器上读不到 ${name}`);
    return value;
}

export function readChartTheme(element: HTMLElement): ChartTheme {
    const style = getComputedStyle(element);
    return {
        font: style.fontFamily,
        text: read(style, "--text-main"),
        muted: read(style, "--text-muted"),
        grid: read(style, "--divider"),
        surface: read(style, "--bg-panel"),
        accent: read(style, "--accent-main"),
        negative: read(style, "--stats-negative"),
        series: [read(style, "--stats-series-1"), read(style, "--stats-series-2"), read(style, "--stats-series-3"), read(style, "--stats-series-4")],
        other: read(style, "--stats-other"),
    };
}

/** 提示框的内容拼成元素交给 ECharts：名字来自目录与模型名，不经 `innerHTML`。 */
export function renderTooltip(tooltip: {readonly title: string; readonly rows: ReadonlyArray<{readonly color: string | null; readonly name: string; readonly value: string}>}): HTMLElement {
    const root = document.createElement("div");
    root.dataset["statsChartTooltip"] = "";
    root.style.cssText = "font-variant-numeric:tabular-nums";
    const title = document.createElement("div");
    title.textContent = tooltip.title;
    title.style.cssText = "margin-bottom:4px;font-weight:500";
    root.append(title);
    for (const row of tooltip.rows) {
        const line = document.createElement("div");
        line.style.cssText = "display:flex;align-items:center;gap:6px";
        if (row.color !== null) {
            const key = document.createElement("span");
            key.style.cssText = `flex:none;width:8px;height:8px;border-radius:2px;background:${row.color}`;
            line.append(key);
        }
        const name = document.createElement("span");
        name.textContent = row.name;
        name.style.flex = "1";
        const value = document.createElement("span");
        value.textContent = row.value;
        value.style.cssText = "margin-left:16px;font-weight:600";
        line.append(name, value);
        root.append(line);
    }
    return root;
}
