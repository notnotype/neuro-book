/** 仪带与正文引处（同名 .md，docs/specs/canon/author-ui.md 输出 6、49、65）：能点的格、对比时的次数点与幽灵条，引处的小签与浮层。 */
import {mount, type VueWrapper} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {CITATIONS_KEY} from "../../citations";
import type {TelemetryCell} from "../../telemetry";
import {canonCatalogs} from "../../text";
import FieldCitations from "../groups/FieldCitations.vue";
import TelemetryBand from "./TelemetryBand.vue";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs});
const mounted: VueWrapper[] = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});
const cell = (key: string, extra: Partial<TelemetryCell>): TelemetryCell => ({key, label: key, kind: "number", value: "1", suffix: "", sub: "", ratio: null, filled: 0, total: 0, amount: 1, path: key, ...extra});

describe("TelemetryBand", () => {
    it("有字段的格是按钮、点了发 pick；算出来的格不能点；开着的那一格描出来", async () => {
        const wrapper = mount(TelemetryBand, {props: {cells: [cell("panel.存款", {}), cell("people", {path: null})], open: "panel.存款"}, global: {provide: provideText(port)}});
        mounted.push(wrapper);
        expect(wrapper.findAll("button")).toHaveLength(1);
        expect(wrapper.get("[data-open]").attributes("data-telemetry-cell")).toBe("panel.存款");
        await wrapper.get("button").trigger("click");
        expect(wrapper.emitted("pick")).toEqual([["panel.存款"]]);
    });
    it("对比时：用掉的次数点与新得的分开标，刻度条下面叠着基准，读屏名写出原来的值", () => {
        const wrapper = mount(TelemetryBand, {props: {cells: [cell("a", {kind: "pips", value: "2", filled: 2, total: 5}), cell("b", {kind: "pips", value: "2", filled: 2, total: 3}), cell("c", {kind: "gauge", ratio: 0.5})], changes: {a: {before: "4", delta: "−2", trend: "down", ratio: 0.8, filled: 4}, b: {before: "1", delta: "+1", trend: "up", ratio: 0.3, filled: 1}, c: {before: "9", delta: "−8", trend: "down", ratio: 0.9, filled: 0}}}, global: {provide: provideText(port)}});
        mounted.push(wrapper);
        const pips = (key: string) => wrapper.findAll(`[data-telemetry-cell='${key}'] [data-pip]`).map((pip) => pip.attributes("data-pip"));
        expect(pips("a")).toEqual(["filled", "filled", "lost", "lost", "empty"]);
        expect(pips("b")).toEqual(["filled", "gained", "empty"]);
        expect((wrapper.get("[data-telemetry-cell='c'] [data-ghost]").element as HTMLElement).style.width).toBe("90%");
        expect(wrapper.get("[data-telemetry-cell='a']").attributes("aria-label")).toContain("4");
    });
});

describe("FieldCitations", () => {
    const quotes = [1, 2, 3, 4].map((index) => ({quote: `原文${String(index)}`, where: `第 ${String(index)} 章`}));
    const chips = (count: number) => {
        const wrapper = mount(FieldCitations, {props: {path: "look.外貌"}, global: {provide: {...provideText(port), [CITATIONS_KEY as symbol]: () => quotes.slice(0, count)}}, attachTo: document.body});
        mounted.push(wrapper);
        return wrapper;
    };
    const panel = () => document.body.querySelector("[data-citation-panel]");

    it("没有引处时什么也不画；三处以内一处一枚，多了把其余收进最后一枚", () => {
        expect(chips(0).find("[data-citations]").exists()).toBe(false);
        expect(chips(3).findAll("[data-citation]")).toHaveLength(3);
        expect(chips(4).findAll("[data-citation]")).toHaveLength(3);
    });
    it("收成一个图标时只有一枚，点开一起列", async () => {
        const wrapper = chips(4);
        await wrapper.setProps({compact: true});
        expect(wrapper.findAll("[data-citation]")).toHaveLength(1);
        await wrapper.get("[data-citation]").trigger("click");
        await waitUntil("全部引处", () => panel()?.textContent?.includes("原文4") === true && panel()?.textContent?.includes("原文1") === true);
    });
    it("点一枚浮出那一句原文，再点收起；最后一枚列出其余的", async () => {
        const wrapper = chips(4);
        await wrapper.findAll("[data-citation]")[0]!.trigger("click");
        await waitUntil("原文", () => panel()?.textContent?.includes("原文1") === true);
        expect(panel()!.textContent).not.toContain("原文2");
        await wrapper.findAll("[data-citation]")[2]!.trigger("click");
        await waitUntil("其余的", () => panel()?.textContent?.includes("原文4") === true);
        expect(panel()!.textContent).toContain("原文3");
        await wrapper.findAll("[data-citation]")[2]!.trigger("click");
        await waitUntil("收起", () => panel() === null);
    });
});
