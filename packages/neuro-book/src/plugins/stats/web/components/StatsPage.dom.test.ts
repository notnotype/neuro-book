/**
 * “统计”页（docs/specs/stats/local.md 输出 13）：受控页面，读数、分页、范围与模型图的画法由宿主传入。这里用手写的几天日记录看两个
 * 分页的关键数与各块、换分页与范围交回给宿主、读不到与重试、“全部”另读时的读取中与读不到、用量表。计算的边界在
 * `web/dashboard.test.ts`，图的配置在 `charts/options.test.ts`（组件测试里容器没有尺寸，不建图）；读数与重读在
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
    readonly tab?: "writing" | "models";
    readonly locale?: DisplayLocale;
}

/** 书架上的作品名：b 已从书架移除。 */
const PROJECTS: ReadonlyMap<string, string> = new Map([["a", "星匣"]]);

async function render(options: RenderOptions = {}) {
    const engine = createHostTextEngine({locale: options.locale ?? "zh-CN"});
    engine.register(STATS_TEXT_NAMESPACE, statsCatalogs.catalogs, statsCatalogs.source);
    const wrapper = mount(StatsPage, {
        global: {provide: provideText(engine.port)},
        props: {year: options.year ?? ready(), all: options.all ?? null, range: options.range ?? "30d", tab: options.tab ?? "writing", metric: "tokens" as const, chart: "line" as const, projects: PROJECTS},
        attachTo: document.body,
    });
    cleanup.push(() => wrapper.unmount());
    await flushPromises();
    const root = (): HTMLElement => wrapper.element as HTMLElement;
    const figures = (): Record<string, string> => Object.fromEntries([...root().querySelectorAll<HTMLElement>("[data-stats-figure]")].map((node) => [node.dataset["statsFigure"], node.textContent?.trim()]));
    const models = (): string[] => [...root().querySelectorAll<HTMLElement>("[data-stats-model]")].map((node) => node.dataset["statsModel"] ?? "");
    const levels = (): string => [...root().querySelectorAll<HTMLElement>("[data-stats-day]")].map((node) => `${node.dataset["statsDay"]}=${node.dataset["statsLevel"]}`).join(",");
    /** 每个关键数的副标。 */
    const notes = (): Record<string, string> => Object.fromEntries([...root().querySelectorAll<HTMLElement>("[data-stats-figure]")].map((node) => [node.dataset["statsFigure"], node.nextElementSibling?.textContent?.trim() ?? ""]));
    return {wrapper, root, figures, notes, models, levels};
}

describe("统计页", () => {
    it("写作页从上到下：四个关键数、热力图、净增走势、按作品与周几", async () => {
        const {root, figures, notes} = await render();
        const order = ["[data-stats-figure]", "[data-stats-day]", "[data-stats-net]", "[data-stats-projects]", "[data-stats-weekdays]"].map((selector) => root().querySelector(selector));
        expect(order.every((node) => node !== null)).toBe(true);
        for (let index = 1; index < order.length; index += 1) {
            expect(order[index - 1]!.compareDocumentPosition(order[index]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        }
        expect(root().dataset["statsState"]).toBe("ready");
        // 今天两部作品相加；连续写作只有今天（昨天没打开作品）；近 30 天含 11-23 与今天；单日最高是今天。
        expect(figures()).toEqual({today: "+700 字", streak: "1 天", range: "+1,000 字", best: "+700 字"});
        expect(notes()).toMatchObject({today: "本周 +1,000 字", streak: "最长 1 天", range: "写了 2 天"});
        expect(root().querySelector("[data-stats-day='2026-11-28']")?.getAttribute("data-stats-level")).toBe("2");
        expect(root().querySelector("[data-stats-day='2026-11-27']")?.getAttribute("data-stats-level")).toBe("none");
        expect(root().querySelector("[data-stats-net] [role='img']")?.getAttribute("aria-label")).toBe("每日净增");
        expect(root().querySelector("[data-stats-net]")?.textContent).toContain("平均 +500 字");
        // 按作品：名字从书架来，b 已移除。
        const projects = [...root().querySelectorAll<HTMLElement>("[data-stats-project]")].map((node) => [...node.children].map((child) => child.textContent?.trim()).filter((part) => part !== "").join(" "));
        expect(projects).toEqual(["星匣 +900 字 共 6.1万 字", "已移除的作品 +100 字 共 8,000 字"]);
        // 周几：周一（11-23）与周六（今天）打开过。
        const weekdays = [...root().querySelectorAll<HTMLElement>("[data-stats-weekday] [tabindex='0']")].map((node) => node.getAttribute("aria-label"));
        expect(weekdays[0]).toBe("一 平均 +300 字");
        expect(weekdays[5]).toBe("六 平均 +700 字");
        expect(weekdays[1]).toBe("二 没有打开作品");
        expect(root().querySelector("[data-stats-range]")?.textContent?.trim()).toBe("近 30 天");
    });

    it("换分页、换范围都交回给宿主；换了范围关键数与各块跟着换，热力图不变", async () => {
        const {wrapper, root, figures, levels} = await render();
        const before = levels();
        root().querySelector<HTMLElement>("[data-stats-tab='models']")!.click();
        expect(wrapper.emitted("update:tab")).toEqual([["models"]]);
        const rangeTrigger = root().querySelector<HTMLElement>("[data-stats-range]")!;
        rangeTrigger.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}));
        await flushPromises();
        const yearOption = [...document.querySelectorAll<HTMLElement>("[role='option']")].find((item) => item.textContent?.trim() === "近一年")!;
        yearOption.focus();
        yearOption.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}));
        await flushPromises();
        expect(wrapper.emitted("update:range")).toEqual([["1y"]]);

        await wrapper.setProps({range: "1y"});
        await flushPromises();
        expect(levels()).toBe(before);
        expect(figures().range).toBe("+2,000 字");
        expect(root().textContent).toContain("近一年净增");
        expect(root().querySelector("[data-stats-net] [role='img']")?.getAttribute("aria-label")).toBe("每周净增");
    });

    it("模型用量页：四个关键数、按天的热力图、走势与它的两个切换、用量表；切换交回给宿主", async () => {
        const {wrapper, root, figures, notes, models} = await render({tab: "models", range: "1y"});
        expect(root().querySelector("[data-stats-panel='models']")).not.toBeNull();
        expect(root().querySelector("[data-stats-panel='writing']")).toBeNull();
        // 近一年：old/model 4 次、local/model 3 次（有 6.84 美元）。
        // 最常用只写模型名，全名在悬停里。
        expect(figures()).toEqual({cost: "$6.84", tokens: "0", cache: "—", favourite: "model"});
        expect(root().querySelector("[data-stats-figure='favourite']")?.getAttribute("title")).toBe("old/model");
        expect(notes().favourite).toBe("占请求 57%");
        expect(models()).toEqual(["local/model", "old/model"]);
        expect(root().querySelector("[data-stats-day='2026-11-27']")?.getAttribute("data-stats-level")).not.toBe("none");
        expect(root().querySelector("[data-stats-day='2026-11-26']")?.getAttribute("data-stats-level")).toBe("none");
        root().querySelector<HTMLElement>("[data-stats-metric] button[data-value='cost']")!.click();
        root().querySelector<HTMLElement>("[data-stats-chart-kind] button[data-value='bar']")!.click();
        expect(wrapper.emitted("update:metric")).toEqual([["cost"]]);
        expect(wrapper.emitted("update:chart")).toEqual([["bar"]]);
        expect([...root().querySelectorAll("[data-stats-legend-models] li")].map((node) => node.textContent?.trim())).toEqual(["local/model", "old/model"]);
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

    it("第一次读的时候写正在读取，分页与范围照常在", async () => {
        const {root, figures} = await render({year: {status: "loading"}});
        expect(root().dataset["statsState"]).toBe("loading");
        expect(root().querySelector("[role='status']")?.textContent).toContain("正在读取");
        expect(root().querySelector("[data-stats-range]")).not.toBeNull();
        expect(root().querySelector("[data-stats-tab='writing']")).not.toBeNull();
        expect(figures()).toEqual({});
    });

    it("“全部”还没读到时写读取中，读不到时重试，读到后按全部算", async () => {
        const {wrapper, root, figures} = await render({range: "all", all: null});
        expect(root().querySelector("[role='status']")?.textContent).toContain("正在读取");
        expect(figures()).toEqual({});

        await wrapper.setProps({all: {status: "failed", code: "unavailable"}});
        await flushPromises();
        // 状态行换成失败后重试按钮才出现，按钮随过渡进来：等它在了再点，否则 click 落在 null 上
        await vi.waitFor(() => expect(root().querySelector("[data-stats-retry]")).not.toBeNull());
        root().querySelector<HTMLElement>("[data-stats-retry]")!.click();
        expect(wrapper.emitted("retry")).toHaveLength(1);

        const early: StatsDay = {day: "2024-05-02", metrics: {[WORD_METRICS.added]: {a: 40}, [WORD_METRICS.total]: {a: 40}}};
        await wrapper.setProps({all: ready([early, ...DAYS])});
        await flushPromises();
        expect(root().textContent).toContain("全部净增");
        expect(figures().range).toBe("+2,040 字");
        expect(root().querySelector("[data-stats-net] [role='img']")?.getAttribute("aria-label")).toBe("每月净增");
    });

    describe("模型用量表", () => {
        /**
         * 一个模型：5 次请求（2 次失败、2 次没有单价）、输入 1,234,567（写成 123.5万）、输出 2,500、缓存读 3,500,000 写 265,433（三部分合
         * 500 万，命中 70%）、费用 1.50 美元；另一个模型输入 200 万、不报缓存、全没有单价（合计命中 50%）。
         */
        const USAGE_DAYS: StatsDay[] = [{day: TODAY, metrics: {
            [USAGE_METRICS.requests]: {"m/priced": 5, "m/free": 1},
            [USAGE_METRICS.failures]: {"m/priced": 2},
            [USAGE_METRICS.input]: {"m/priced": 1_234_567, "m/free": 2_000_000},
            [USAGE_METRICS.output]: {"m/priced": 2500},
            [USAGE_METRICS.cacheRead]: {"m/priced": 3_500_000},
            [USAGE_METRICS.cacheWrite]: {"m/priced": 265_433},
            [USAGE_METRICS.cost]: {"m/priced": 1_500_000},
            [USAGE_METRICS.unpriced]: {"m/priced": 2, "m/free": 1},
        }}];
        const rowOf = (root: () => HTMLElement, model: string): HTMLTableRowElement => root().querySelector(`[data-stats-model="${model}"]`)!.closest("tr")!;
        const cells = (row: HTMLTableRowElement): string[] => [...row.querySelectorAll("td")].map((cell) => cell.textContent?.trim() ?? "");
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

        it("每个模型一行，按费用排，写请求、失败率、输入与输出 token、缓存命中与估算费用，最后一行合计", async () => {
            const {root} = await render({year: ready(USAGE_DAYS), tab: "models"});
            expect([...root().querySelectorAll("th")].map((head) => head.textContent?.trim())).toEqual(["模型", "请求", "失败率", "输入 token", "输出 token", "缓存命中", "估算费用"]);
            expect(cells(rowOf(root, "m/priced"))).toEqual(["m/priced", "5", "40%", "123.5万", "2,500", "70%", "$1.50+"]);
            expect(cells(rowOf(root, "m/free"))).toEqual(["m/free", "1", "0%", "200.0万", "0", "0%", "—"]);
            const total = root().querySelector("[data-stats-model][data-total], [data-total]")!.closest("tr")!;
            expect(cells(total)).toEqual(["合计", "6", "33.3%", "323.5万", "2,500", "50%", "$1.50+"]);
            // 失败率到 3% 用警示色。
            expect(rowOf(root, "m/priced").querySelector(".stats-page__warn")?.textContent).toBe("40%");
            expect(rowOf(root, "m/free").querySelector(".stats-page__warn")).toBeNull();
        });

        it("关键数的缓存命中与合计行一致，副标写缓存读", async () => {
            const {figures, notes} = await render({year: ready(USAGE_DAYS), tab: "models"});
            expect(figures()).toMatchObject({tokens: "323.7万", cache: "50%"});
            expect(notes()).toMatchObject({tokens: "输入 323.5万，输出 2,500", cache: "缓存读 350.0万"});
        });

        it("输入的悬停写完整的输入数，另写不在其中的缓存读写", async () => {
            const {root} = await render({year: ready(USAGE_DAYS), tab: "models"});
            expect(await hinted(root, "m/priced", 3)).toEqual(["1,234,567", "另有缓存读 3,500,000，缓存写 265,433"]);
        });

        it("费用后有“+”：悬停写几次请求没有单价、没有算进去", async () => {
            const {root} = await render({year: ready(USAGE_DAYS), tab: "models"});
            expect(await hinted(root, "m/priced", 6)).toEqual(["2 次请求没有单价，没有算进去"]);
        });

        it("全部请求都没有单价：费用写“—”，悬停写没有单价", async () => {
            const {root} = await render({year: ready(USAGE_DAYS), tab: "models"});
            expect(await hinted(root, "m/free", 6)).toEqual(["没有单价"]);
        });
    });

    it("什么都没有时关键数写“—”，各块写空态", async () => {
        const {root, figures} = await render({year: ready([])});
        expect(figures()).toEqual({today: "—", streak: "0 天", range: "—", best: "—"});
        expect(root().querySelectorAll("[data-stats-day][data-stats-level='none']").length).toBe(root().querySelectorAll("[data-stats-day]").length);
        expect(root().textContent).toContain("这段时间没有记下字数");
        expect(root().textContent).toContain("这段时间没有打开作品");

        const models = await render({year: ready([]), tab: "models"});
        expect(models.figures()).toEqual({cost: "—", tokens: "—", cache: "—", favourite: "—"});
        expect(models.root().textContent).toContain("这段时间没有用过模型");
        expect(models.root().querySelector("table")).toBeNull();
    });

    it("英文界面按界面语言写文字、数字与金额", async () => {
        const {root, figures} = await render({locale: "en-US"});
        expect(figures()).toEqual({today: "+700 words", streak: "1 day", range: "+1,000 words", best: "+700 words"});
        expect(root().querySelector("[data-stats-range]")?.textContent?.trim()).toBe("30 days");
        const models = await render({locale: "en-US", tab: "models", range: "1y"});
        expect(models.figures().cost).toBe("$6.84");
    });
});
