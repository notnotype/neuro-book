/**
 * 设置窗口里的“我写了多少”（docs/specs/stats/local.md 输出 14）：三个数按读到的日记录算；确认之后才清除，进行中与失败原因写在确认框里、
 * 成功后写已清除；取消不清除；失败按失败码写原因、可以在同一个框里再点。清除函数是这里给的：页面只管确认与结果，真的清除在 `stats.test.ts`，真实窗口里的一遍在 `e2e/stats-view.e2e.ts`。
 */

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {USAGE_METRICS} from "nbook/plugins/models/shared/usage";
import {WORD_METRICS} from "nbook/plugins/projects/shared/word-metrics";
import {provideText} from "nbook/shared/testing/text-port";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {STATS_TEXT_NAMESPACE} from "../../shared/text";
import type {DashboardRead, StatsClearResult} from "../dashboard-store";
import {statsCatalogs} from "../text";
import StatsSettingsPage from "./StatsSettingsPage.vue";

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

const TODAY = "2026-11-27";
/** 一天：净增的字数与一次有单价的请求。 */
const day = (at: string, added: number, usd: number) => ({day: at, metrics: {
    [WORD_METRICS.added]: {p: added},
    [WORD_METRICS.total]: {p: 10_000},
    [USAGE_METRICS.requests]: {"local/m": 1},
    [USAGE_METRICS.cost]: {"local/m": usd * 1_000_000},
}});

async function render(results: StatsClearResult[], read: DashboardRead = {status: "ready", today: TODAY, days: []}) {
    const engine = createHostTextEngine({locale: "zh-CN"});
    engine.register(STATS_TEXT_NAMESPACE, statsCatalogs.catalogs, statsCatalogs.source);
    const pending: Array<(result: StatsClearResult) => void> = [];
    let calls = 0;
    const clear = (): Promise<StatsClearResult> => {
        calls += 1;
        return new Promise((resolve) => pending.push(resolve));
    };
    const wrapper = mount(StatsSettingsPage, {global: {provide: provideText(engine.port)}, props: {clear, read}, attachTo: document.body});
    cleanup.push(() => wrapper.unmount());
    await flushPromises();
    const root = wrapper.element as HTMLElement;
    const dialog = (): HTMLElement | null => document.querySelector<HTMLElement>("[role='alertdialog']");
    const status = (): string | undefined => root.querySelector<HTMLElement>("[data-stats-clear-status]")?.dataset["statsClearStatus"];
    const failure = (): string => dialog()?.querySelector<HTMLElement>("[data-alert-failure]")?.textContent?.trim() ?? "";
    const statusText = (): string => root.querySelector("[data-stats-state]")?.textContent?.trim() ?? "";
    const open = async (): Promise<HTMLElement> => {
        root.querySelector<HTMLElement>("[data-stats-clear]")!.click();
        await waitUntil("确认框打开", () => dialog() !== null);
        return dialog()!;
    };
    const buttons = (node: HTMLElement): HTMLElement[] => [...node.querySelectorAll<HTMLElement>("button")];
    const settle = async (): Promise<void> => {
        pending.shift()?.(results.shift() ?? {ok: true});
        await flushPromises();
    };
    const figures = (): string[] => [...root.querySelectorAll("[data-stats-figure] dd")].map((item) => item.textContent?.trim() ?? "");
    return {root, figures, dialog, failure, status, statusText, open, buttons, settle, calls: () => calls};
}

describe("我写了多少", () => {
    it("写今天、这个月（从一号算起）的字数与这个月模型的费用；上个月的不算；没打开过作品写“—”；读不到写一句", async () => {
        const page = await render([], {status: "ready", today: TODAY, days: [day("2026-10-31", 9000, 9), day("2026-11-01", 1000, 1.5), day(TODAY, 204, 0.25)]});
        expect(page.figures()).toEqual(["204字", "1,204字", "$1.75"]);
        expect((await render([])).figures()).toEqual(["—", "—", "$0.00"]);
        const failed = await render([], {status: "failed", code: "stats_unavailable"});
        expect(failed.figures()).toEqual(["—", "—", "—"]);
        expect(failed.statusText()).toBe("读不到统计数据");
    });

    it("点“清除全部统计…”先弹确认框；确认后清除，框里等结果，成功后框关上、按钮旁写已清除", async () => {
        const page = await render([{ok: true}]);
        expect(page.status()).toBe("idle");
        const dialog = await page.open();
        expect(page.calls()).toBe(0);
        expect(dialog.textContent).toContain("清除全部统计数据？");

        const confirm = page.buttons(dialog).find((button) => button.textContent?.trim() === "清除")!;
        confirm.click();
        await waitUntil("开始清除", () => page.calls() === 1);
        // 等结果期间框还开着，还没有结果。
        expect(page.dialog()).not.toBeNull();
        expect(page.status()).toBe("idle");

        await page.settle();
        expect(page.status()).toBe("done");
        expect(page.statusText()).toBe("已清除");
        await waitUntil("确认框关上", () => page.dialog() === null);
        await waitUntil("焦点回到清除按钮", () => document.activeElement === page.root.querySelector("[data-stats-clear]"));
    });

    it("取消、Esc 都不清除", async () => {
        const page = await render([]);
        let dialog = await page.open();
        page.buttons(dialog).find((button) => button.textContent?.trim() === "取消")!.click();
        await waitUntil("确认框关上", () => page.dialog() === null);
        expect(page.calls()).toBe(0);
        expect(page.status()).toBe("idle");

        dialog = await page.open();
        dialog.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await waitUntil("确认框关上", () => page.dialog() === null);
        expect(page.calls()).toBe(0);
        expect(page.status()).toBe("idle");
    });

    it("失败时按失败码写在确认框里，框不关，可以在同一个框里再点", async () => {
        const page = await render([{ok: false, code: "stats_unavailable"}, {ok: false, code: "unavailable"}, {ok: true}]);
        const dialog = await page.open();
        const confirm = (): HTMLElement => page.buttons(page.dialog()!).find((button) => button.textContent?.trim() === "清除")!;

        confirm().click();
        await waitUntil("开始清除", () => page.calls() === 1);
        await page.settle();
        await waitUntil("框里写出原因", () => page.failure() !== "");
        const unavailable = page.failure();
        expect(unavailable).not.toContain("stats_unavailable");
        expect(page.dialog()).toBe(dialog);
        expect(page.status()).toBe("idle");

        confirm().click();
        await waitUntil("再次开始清除", () => page.calls() === 2);
        await page.settle();
        // 连不上本机服务与统计不可用是两种原因。
        await waitUntil("换成另一种原因", () => page.failure() !== "" && page.failure() !== unavailable);
        expect(page.status()).toBe("idle");

        confirm().click();
        await waitUntil("第三次开始清除", () => page.calls() === 3);
        await page.settle();
        await waitUntil("确认框关上", () => page.dialog() === null);
        expect(page.status()).toBe("done");
    });
});
