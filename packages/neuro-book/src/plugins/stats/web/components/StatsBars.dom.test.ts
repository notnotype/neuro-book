/**
 * 净增条形（docs/specs/stats/local.md 输出 13）：每段一根，按净增分成向上、向下、零与缺测；悬停一段写那段的起始与净增；整段都缺测时
 * 写空态。分段的规则在 `web/dashboard.test.ts`。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {provideText} from "nbook/shared/testing/text-port";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {STATS_TEXT_NAMESPACE} from "../../shared/text";
import type {BarSeries} from "../dashboard";
import {statsCatalogs} from "../text";
import StatsBars from "./StatsBars.vue";

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

const bar = (key: string, added: number | null, total: number | null = added === null ? null : 10_000) => ({key, from: key, to: key, added, total});

async function render(series: BarSeries) {
    const engine = createHostTextEngine({locale: "zh-CN"});
    engine.register(STATS_TEXT_NAMESPACE, statsCatalogs.catalogs, statsCatalogs.source);
    const wrapper = mount(StatsBars, {global: {provide: provideText(engine.port)}, props: {series}, attachTo: document.body});
    cleanup.push(() => wrapper.unmount());
    await flushPromises();
    return wrapper.element as HTMLElement;
}

describe("净增条形", () => {
    it("每段一根：净增为正向上、为负向下、为零贴着零线、缺测不画", async () => {
        const root = await render({unit: "day", bars: [bar("2026-11-25", 1200), bar("2026-11-26", -300), bar("2026-11-27", 0), bar("2026-11-28", null)]});
        const kinds = [...root.querySelectorAll<HTMLElement>("[data-stats-bar]")].map((node) => `${node.dataset["statsBar"]}=${node.dataset["statsBarKind"]}`);
        expect(kinds).toEqual(["2026-11-25=up", "2026-11-26=down", "2026-11-27=zero", "2026-11-28=none"]);
        expect(root.querySelector("h3")?.textContent).toBe("每日净增");

        root.querySelector("[data-stats-slot='2026-11-26']")!.dispatchEvent(new PointerEvent("pointerover", {bubbles: true}));
        await flushPromises();
        const hint = root.querySelector<HTMLElement>("[data-stats-hint]")!;
        expect(hint.hasAttribute("data-open")).toBe(true);
        expect([...hint.children].slice(1).map((line) => line.textContent)).toEqual(["净减 300 字", "当天打开的作品共 10,000 字"]);

        root.querySelector("[data-stats-slot='2026-11-28']")!.dispatchEvent(new PointerEvent("pointerover", {bubbles: true}));
        await flushPromises();
        expect([...hint.children].slice(1).map((line) => line.textContent)).toEqual(["没有打开作品"]);
    });

    it("读屏读一张表：每段一行，时间、净增与那天打开的作品共多少字；图本身不进读屏", async () => {
        const root = await render({unit: "day", bars: [bar("2026-11-27", 1200), bar("2026-11-28", null)]});
        expect(root.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
        const table = root.querySelector<HTMLTableElement>("[data-stats-bars-table]")!;
        expect(document.getElementById(table.getAttribute("aria-labelledby")!)?.textContent).toBe("每日净增");
        const rows = [...table.querySelectorAll("tbody tr")].map((row) => [...row.children].map((cell) => cell.textContent?.trim()));
        expect(rows).toHaveLength(2);
        expect(rows[0]!.slice(1)).toEqual(["+1,200", "10,000"]);
        expect(rows[0]![0]).toContain("27");
        expect(rows[1]!.slice(1)).toEqual(["没有打开作品", ""]);
    });

    it("换了一份条（换范围、重读）时收起提示", async () => {
        const engine = createHostTextEngine({locale: "zh-CN"});
        engine.register(STATS_TEXT_NAMESPACE, statsCatalogs.catalogs, statsCatalogs.source);
        const wrapper = mount(StatsBars, {global: {provide: provideText(engine.port)}, props: {series: {unit: "day", bars: [bar("2026-11-28", 300)]}}, attachTo: document.body});
        cleanup.push(() => wrapper.unmount());
        await flushPromises();
        const root = wrapper.element as HTMLElement;
        root.querySelector("[data-stats-slot='2026-11-28']")!.dispatchEvent(new PointerEvent("pointerover", {bubbles: true}));
        await flushPromises();
        expect(root.querySelector("[data-stats-hint]")!.hasAttribute("data-open")).toBe(true);
        await wrapper.setProps({series: {unit: "day", bars: [bar("2026-11-28", 500)]}});
        await flushPromises();
        expect(root.querySelector("[data-stats-hint]")!.hasAttribute("data-open")).toBe(false);
    });

    it("按周的提示写起始日", async () => {
        const root = await render({unit: "week", bars: [{key: "2026-11-23", from: "2026-11-23", to: "2026-11-28", added: 900, total: 20_000}]});
        expect(root.querySelector("h3")?.textContent).toBe("每周净增");
        root.querySelector("[data-stats-slot='2026-11-23']")!.dispatchEvent(new PointerEvent("pointerover", {bubbles: true}));
        await flushPromises();
        expect(root.querySelector("[data-stats-hint]")?.firstElementChild?.textContent).toMatch(/起$/u);
    });

    it("整段都没有记下字数时写空态，不画图", async () => {
        const root = await render({unit: "day", bars: [bar("2026-11-27", null), bar("2026-11-28", null)]});
        expect(root.querySelector("svg")).toBeNull();
        expect(root.textContent).toContain("这段时间没有记下字数");
    });
});
