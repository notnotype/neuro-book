/**
 * 日历热力图（docs/specs/stats/local.md 输出 13），按统计页写作页的接法（档位 `levelOf`、提示 `hintLines`）挂上：悬停与键盘的当前格共用一个提示，写日期、净增或“没有打开作品”与总字数；方向键上下
 * 一天、左右一周，停在最早一格与今天之间，Esc 收起提示。周列与分档的边界在 `web/dashboard.test.ts`。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {provideText} from "nbook/shared/testing/text-port";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {STATS_TEXT_NAMESPACE} from "../../shared/text";
import {boundText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../locales/zh-CN.json";
import type {LocalDay} from "../../shared/contracts";
import {formatDay, levelOf} from "../dashboard";
import type {DayWords} from "../dashboard";
import {hintLines} from "../hint";
import {statsCatalogs} from "../text";
import StatsHeatmap from "./StatsHeatmap.vue";

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

const TODAY = "2026-11-28";

async function render() {
    const engine = createHostTextEngine({locale: "zh-CN"});
    engine.register(STATS_TEXT_NAMESPACE, statsCatalogs.catalogs, statsCatalogs.source);
    const words = new Map<string, DayWords>([
        ["2026-11-28", {day: "2026-11-28", added: 1234, total: 56_000}],
        ["2026-11-21", {day: "2026-11-21", added: -80, total: 54_766}],
        ["2026-11-27", {day: "2026-11-27", added: 0, total: 54_846}],
    ]);
    const text = boundText<typeof zhCN>(engine.port, STATS_TEXT_NAMESPACE);
    const props = {
        today: TODAY,
        level: (day: LocalDay) => levelOf(words.get(day)),
        hint: (day: LocalDay) => hintLines(text, formatDay(day, "zh-CN"), words.get(day) ?? null),
        label: "近一年每天的净增字数",
        legend: {none: "没打开作品", zero: "没有增加"},
    };
    const wrapper = mount(StatsHeatmap, {global: {provide: provideText(engine.port)}, props, attachTo: document.body});
    cleanup.push(() => wrapper.unmount());
    await flushPromises();
    const root = wrapper.element as HTMLElement;
    const hint = (): {open: boolean; lines: string[]} => {
        const node = root.querySelector<HTMLElement>("[data-stats-hint]")!;
        return {open: node.hasAttribute("data-open"), lines: [...node.children].map((line) => line.textContent?.trim() ?? "")};
    };
    const cell = (day: string): HTMLElement => root.querySelector<HTMLElement>(`[data-stats-day='${day}']`)!;
    const grid = root.querySelector<HTMLElement>("[role='group']")!;
    const press = async (key: string): Promise<void> => {
        grid.dispatchEvent(new KeyboardEvent("keydown", {key, bubbles: true}));
        await flushPromises();
    };
    const current = (): string | undefined => root.querySelector<HTMLElement>("[data-stats-day][data-current]")?.dataset["statsDay"];
    /** 读屏听到的：组指着的格子、实时区里的文字。 */
    const spoken = (): {active: string | undefined; live: string} => {
        const id = grid.getAttribute("aria-activedescendant");
        return {active: id === null ? undefined : document.getElementById(id)?.dataset["statsDay"], live: root.querySelector("[data-stats-live]")?.textContent?.trim() ?? ""};
    };
    return {root, hint, cell, grid, press, current, spoken};
}

describe("写作热力图", () => {
    it("悬停一格时提示写那天的净增与总字数，没打开作品的写“没有打开作品”，移开就收起", async () => {
        const {root, hint, cell} = await render();
        expect(hint().open).toBe(false);

        cell("2026-11-28").dispatchEvent(new PointerEvent("pointerover", {bubbles: true}));
        await flushPromises();
        expect(hint().open).toBe(true);
        expect(hint().lines.slice(1)).toEqual(["净增 1,234 字", "当天打开的作品共 56,000 字"]);
        expect(hint().lines[0]).toContain("28");

        cell("2026-11-21").dispatchEvent(new PointerEvent("pointerover", {bubbles: true}));
        await flushPromises();
        expect(hint().lines.slice(1)).toEqual(["净减 80 字", "当天打开的作品共 54,766 字"]);

        cell("2026-11-27").dispatchEvent(new PointerEvent("pointerover", {bubbles: true}));
        await flushPromises();
        expect(hint().lines.slice(1)).toEqual(["字数没有变", "当天打开的作品共 54,846 字"]);

        cell("2026-11-26").dispatchEvent(new PointerEvent("pointerover", {bubbles: true}));
        await flushPromises();
        expect(hint().lines.slice(1)).toEqual(["没有打开作品"]);
        // 悬停不播报：看得见的提示不进读屏，实时区只跟键盘。
        expect(root.querySelector("[data-stats-hint]")!.getAttribute("aria-hidden")).toBe("true");
        expect(root.querySelector("[data-stats-live]")!.textContent?.trim()).toBe("");

        root.querySelector("[role='group']")!.dispatchEvent(new PointerEvent("pointerleave"));
        await flushPromises();
        expect(hint().open).toBe(false);
        // 只有一个提示，不给每格各挂一个。
        expect(root.querySelectorAll("[data-stats-hint]")).toHaveLength(1);
    });

    it("键盘聚焦网格后当前格从今天起，上下一天、左右一周，到边上停住，Esc 收起提示；读屏跟着当前格", async () => {
        const {grid, press, current, hint, spoken} = await render();
        expect(spoken()).toEqual({active: undefined, live: ""});
        grid.focus();
        await flushPromises();
        expect(current()).toBe(TODAY);
        expect(hint().open).toBe(true);
        expect(hint().lines.slice(1)).toEqual(["净增 1,234 字", "当天打开的作品共 56,000 字"]);
        expect(spoken().active).toBe(TODAY);
        expect(spoken().live).toContain("净增 1,234 字");

        await press("ArrowLeft");
        expect(current()).toBe("2026-11-21");
        expect(hint().lines.slice(1)).toEqual(["净减 80 字", "当天打开的作品共 54,766 字"]);
        expect(spoken().active).toBe("2026-11-21");
        expect(spoken().live).toContain("净减 80 字");
        await press("ArrowDown");
        expect(current()).toBe("2026-11-22");
        await press("ArrowRight");
        await press("ArrowRight");
        expect(current()).toBe(TODAY);
        await press("ArrowDown");
        expect(current()).toBe(TODAY);

        await press("Home");
        // 最早一格是 52 周前那一周的周一。
        expect(current()).toBe("2025-11-24");
        await press("ArrowUp");
        expect(current()).toBe("2025-11-24");
        await press("End");
        expect(current()).toBe(TODAY);

        await press("Escape");
        expect(hint().open).toBe(false);
        await press("ArrowUp");
        expect(current()).toBe("2026-11-27");
        expect(hint().open).toBe(true);
    });
});
