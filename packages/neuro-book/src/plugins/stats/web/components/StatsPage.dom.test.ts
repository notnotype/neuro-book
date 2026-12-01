/**
 * “统计”页（docs/specs/stats/local.md 输出 13）：受控页面，读数与范围由宿主传入。这里用手写的几天日记录看三块的先后、汇总、换范围
 * 只换下面两块、读不到与重试、“全部”另读时下面两块的读取中与读不到。计算的边界在 `web/dashboard.test.ts`；读数与重读在
 * `dashboard-store.test.ts`，真实窗口里的一遍在 `e2e/stats-view.e2e.ts`。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";

import {USAGE_METRICS} from "nbook/plugins/models/shared/usage";
import {WORD_METRICS} from "nbook/plugins/projects/shared/word-metrics";
import type {DisplayLocale} from "nbook/shared/localized-text";
import {provideText} from "nbook/shared/testing/text-port";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import type {StatsDay} from "../../shared/contracts";
import {STATS_TEXT_NAMESPACE} from "../../shared/text";
import type {StatsRange} from "../dashboard";
import type {DashboardRead} from "../dashboard-store";
import {statsCatalogs} from "../text";
import StatsPage from "./StatsPage.vue";

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

const TODAY = "2026-11-28";

/** 2026-11-28 是周六：本周从 11-23 起；1 月 10 日在近一年里、不在近 30 天里。 */
const DAYS: StatsDay[] = [
    {day: "2026-01-10", metrics: {[WORD_METRICS.added]: {a: 1000}, [WORD_METRICS.total]: {a: 50_000}, [USAGE_METRICS.requests]: {"old/model": 4}}},
    {day: "2026-11-23", metrics: {[WORD_METRICS.added]: {a: 300}, [WORD_METRICS.total]: {a: 60_000}}},
    {day: "2026-11-27", metrics: {[USAGE_METRICS.requests]: {"local/model": 3}, [USAGE_METRICS.cost]: {"local/model": 6_840_000}}},
    {day: TODAY, metrics: {[WORD_METRICS.added]: {a: 600, b: 100}, [WORD_METRICS.total]: {a: 60_600, b: 8000}}},
];

const ready = (days: StatsDay[] = DAYS): DashboardRead => ({status: "ready", today: TODAY, days});

interface RenderOptions {
    readonly year?: DashboardRead;
    readonly all?: DashboardRead | null;
    readonly range?: StatsRange;
    readonly locale?: DisplayLocale;
}

async function render(options: RenderOptions = {}) {
    const engine = createHostTextEngine({locale: options.locale ?? "zh-CN"});
    engine.register(STATS_TEXT_NAMESPACE, statsCatalogs.catalogs, statsCatalogs.source);
    const wrapper = mount(StatsPage, {
        global: {provide: provideText(engine.port)},
        props: {year: options.year ?? ready(), all: options.all ?? null, range: options.range ?? "30d"},
        attachTo: document.body,
    });
    cleanup.push(() => wrapper.unmount());
    await flushPromises();
    const root = (): HTMLElement => wrapper.element as HTMLElement;
    const figures = (): Record<string, string> => Object.fromEntries([...root().querySelectorAll<HTMLElement>("[data-stats-figure]")].map((node) => [node.dataset["statsFigure"], node.textContent?.trim()]));
    const models = (): string[] => [...root().querySelectorAll<HTMLElement>("[data-stats-model]")].map((node) => node.dataset["statsModel"] ?? "");
    const levels = (): string => [...root().querySelectorAll<HTMLElement>("[data-stats-day]")].map((node) => `${node.dataset["statsDay"]}=${node.dataset["statsLevel"]}`).join(",");
    return {wrapper, root, figures, models, levels};
}

describe("统计页", () => {
    it("从上到下是汇总与热力图、时间范围、净增条形、模型用量", async () => {
        const {root, figures, models} = await render();
        const order = ["[data-stats-figure]", "[data-stats-day]", "[data-stats-range]", "[data-stats-bar]", "[data-stats-model]"].map((selector) => root().querySelector(selector));
        expect(order.every((node) => node !== null)).toBe(true);
        for (let index = 1; index < order.length; index += 1) {
            expect(order[index - 1]!.compareDocumentPosition(order[index]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        }
        expect(root().dataset["statsState"]).toBe("ready");
        // 今天两部作品相加；本周从周一起；近一年含 1 月那天。
        expect(figures()).toEqual({today: "+700", week: "+1,000", year: "+2,000"});
        expect(root().querySelector("[data-stats-day='2026-11-28']")?.getAttribute("data-stats-level")).toBe("2");
        expect(root().querySelector("[data-stats-day='2026-11-27']")?.getAttribute("data-stats-level")).toBe("none");
        expect(models()).toEqual(["local/model"]);
        expect(root().textContent).toContain("$6.84");
        expect(root().querySelector("[data-stats-range] button[aria-checked='true']")?.textContent?.trim()).toBe("近 30 天");
    });

    it("换范围只换下面两块：汇总与热力图不变，用量表换成那个范围的", async () => {
        const {wrapper, root, figures, models, levels} = await render();
        const before = {figures: figures(), levels: levels()};
        root().querySelector<HTMLElement>("[data-stats-range] button[data-value='1y']")!.click();
        expect(wrapper.emitted("update:range")).toEqual([["1y"]]);

        await wrapper.setProps({range: "1y"});
        await flushPromises();
        expect(figures()).toEqual(before.figures);
        expect(levels()).toBe(before.levels);
        expect(models()).toEqual(["local/model", "old/model"]);
        expect(root().textContent).toContain("近一年净增");
        // 近一年一周一根：最后一根从本周一起。
        const bars = [...root().querySelectorAll<HTMLElement>("[data-stats-bar]")].map((node) => node.dataset["statsBar"]);
        expect(bars.at(-1)).toBe("2026-11-23");
    });

    it("读不到时写读不到与重试、没有数，点重试交回给宿主", async () => {
        const {wrapper, root, figures} = await render({year: {status: "failed", code: "stats_unavailable"}});
        expect(root().dataset["statsState"]).toBe("failed");
        expect(figures()).toEqual({});
        expect(root().querySelector("[role='alert']")?.textContent).toContain("读不到统计数据");
        expect(root().textContent).not.toContain("stats_unavailable");
        root().querySelector<HTMLElement>("[data-stats-retry]")!.click();
        expect(wrapper.emitted("retry")).toHaveLength(1);
    });

    it("第一次读的时候写正在读取；版式与读到时相同，占位不让读屏读到、也没有数", async () => {
        const {root, figures} = await render({year: {status: "loading"}});
        expect(root().dataset["statsState"]).toBe("loading");
        const status = [...root().querySelectorAll("[role='status']")];
        expect(status).toHaveLength(1);
        expect(status[0]!.textContent).toContain("正在读取");
        // 时间范围那一行照常在（读到时不跳），汇总与热力图、条形与用量表的位置是看不见的占位。
        expect(root().querySelector("[data-stats-range]")).not.toBeNull();
        expect(figures()).toEqual({});
        expect(root().querySelector("[data-stats-bar], [data-stats-model]")).toBeNull();
        const ghosts = [...root().querySelectorAll<HTMLElement>("[data-stats-placeholder]")];
        expect(ghosts).toHaveLength(2);
        expect(ghosts.every((ghost) => ghost.getAttribute("aria-hidden") === "true" && ghost.hasAttribute("inert"))).toBe(true);
    });

    it("“全部”还没读到时只有下面两块在读取中，读不到时在那里重试", async () => {
        const {wrapper, root, figures} = await render({range: "all", all: null});
        expect(figures()).toEqual({today: "+700", week: "+1,000", year: "+2,000"});
        expect(root().querySelector("[data-stats-range]")).not.toBeNull();
        expect(root().querySelector("[data-stats-bar]")).toBeNull();
        expect(root().querySelector("[role='status']")?.textContent).toContain("正在读取");

        await wrapper.setProps({all: {status: "failed", code: "unavailable"}});
        await flushPromises();
        expect(figures().today).toBe("+700");
        root().querySelector<HTMLElement>("[data-stats-retry]")!.click();
        expect(wrapper.emitted("retry")).toHaveLength(1);

        const early: StatsDay = {day: "2024-05-02", metrics: {[WORD_METRICS.added]: {a: 40}, [WORD_METRICS.total]: {a: 40}}};
        await wrapper.setProps({all: ready([early, ...DAYS])});
        await flushPromises();
        expect(root().querySelector("[data-stats-bar]")).not.toBeNull();
        expect(root().textContent).toContain("全部净增");
        expect(root().textContent).toContain("+2,040");
    });

    describe("模型用量表", () => {
        /** 一个模型：5 次请求（2 次失败、2 次没有单价）、输入 1,234,567（写成 123.5万）、输出 2,500、缓存读 1,000 写 200、费用 1.50 美元；另一个模型全没有单价。 */
        const USAGE_DAYS: StatsDay[] = [{day: TODAY, metrics: {
            [USAGE_METRICS.requests]: {"m/priced": 5, "m/free": 1},
            [USAGE_METRICS.failures]: {"m/priced": 2},
            [USAGE_METRICS.input]: {"m/priced": 1_234_567, "m/free": 80},
            [USAGE_METRICS.output]: {"m/priced": 2500},
            [USAGE_METRICS.cacheRead]: {"m/priced": 1000},
            [USAGE_METRICS.cacheWrite]: {"m/priced": 200},
            [USAGE_METRICS.cost]: {"m/priced": 1_500_000},
            [USAGE_METRICS.unpriced]: {"m/priced": 2, "m/free": 1},
        }}];
        const rowOf = (root: () => HTMLElement, model: string): HTMLTableRowElement => root().querySelector(`[data-stats-model="${model}"]`)!.closest("tr")!;
        const cells = (root: () => HTMLElement, model: string): string[] => [...rowOf(root, model).querySelectorAll("td")].map((cell) => cell.textContent?.trim() ?? "");
        /** 悬停一个单元格里带提示的字（提示默认延迟 300 毫秒才出现），读出提示逐行写的字。 */
        async function hinted(root: () => HTMLElement, model: string, column: number): Promise<string[]> {
            const target = rowOf(root, model).querySelectorAll("td")[column]!.querySelector<HTMLElement>("[tabindex='0']")!;
            target.focus();
            target.dispatchEvent(new PointerEvent("pointermove", {bubbles: true, pointerType: "mouse"}));
            await vi.waitFor(() => expect(document.body.querySelector(".nb-ui-tooltip-surface .block")).not.toBeNull(), {timeout: 3000});
            const block = document.body.querySelector(".nb-ui-tooltip-surface .block")!;
            const lines = [...block.querySelectorAll(".stats-page__hint-line")].map((line) => line.textContent ?? "");
            return lines.length > 0 ? lines : [block.textContent ?? ""];
        }

        it("每个模型一行，写请求、失败（没失败留空）、输入、输出与估算费用的单元格", async () => {
            const {root} = await render({year: ready(USAGE_DAYS)});
            expect([...root().querySelectorAll("th")].map((head) => head.textContent?.trim())).toEqual(["模型", "请求", "失败", "输入", "输出", "估算费用"]);
            expect(cells(root, "m/priced")).toEqual(["m/priced", "5", "2", "123.5万", "2,500", "$1.50+"]);
            expect(cells(root, "m/free")).toEqual(["m/free", "1", "", "80", "0", "—"]);
        });

        it("输入的悬停写完整的输入数与缓存读写", async () => {
            const {root} = await render({year: ready(USAGE_DAYS)});
            expect(await hinted(root, "m/priced", 3)).toEqual(["1,234,567", "其中缓存读 1,000，缓存写 200"]);
        });

        it("费用后有“+”：悬停写几次请求没有单价、没有算进去", async () => {
            const {root} = await render({year: ready(USAGE_DAYS)});
            expect(await hinted(root, "m/priced", 5)).toEqual(["2 次请求没有单价，没有算进去"]);
        });

        it("全部请求都没有单价：费用写“—”，悬停写没有单价", async () => {
            const {root} = await render({year: ready(USAGE_DAYS)});
            expect(await hinted(root, "m/free", 5)).toEqual(["没有单价"]);
        });
    });

    it("什么都没有时汇总写“—”，条形与用量表写空态", async () => {
        const {root, figures, models} = await render({year: ready([])});
        expect(figures()).toEqual({today: "—", week: "—", year: "—"});
        expect(root().querySelectorAll("[data-stats-day][data-stats-level='none']").length).toBe(root().querySelectorAll("[data-stats-day]").length);
        expect(root().textContent).toContain("这段时间没有记下字数");
        expect(models()).toEqual([]);
        expect(root().textContent).toContain("这段时间没有用过模型");
    });

    it("英文界面按界面语言写数字与金额", async () => {
        const {root, figures} = await render({locale: "en-US"});
        expect(figures()).toEqual({today: "+700", week: "+1,000", year: "+2,000"});
        expect(root().textContent).toContain("$6.84");
        expect(root().querySelector("[data-stats-range] button[aria-checked='true']")?.textContent?.trim()).toBe("30 days");
    });
});
