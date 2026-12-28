/**
 * 图鉴墙的筛选条行为（GalleryPage.md；docs/specs/canon/author-ui.md 输出 64）：
 * 单行浮纸筛选每项带线条图标、隐藏 0 条种类、开启“只看牵着伏笔的”后动态收起无伏笔种类但保留当前所停种类。
 */

import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import type {CatalogItem} from "../../entry-catalog";
import {canonCatalogs} from "../../text";
import GalleryPage from "./GalleryPage.vue";
import {GALLERY_LOOK} from "./gallery";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs});

const item = (id: string, name: string, kind: string): CatalogItem => ({
    id,
    name,
    kind,
    summary: `${name}简介`,
    aliases: [],
    parent: null,
    appeared: true,
    changes: 2,
    first: "c1",
    latest: "c1",
    volumes: new Set([0]),
    perVolume: [2],
    companions: [],
});

const ITEMS: readonly CatalogItem[] = [
    item("e1", "星瑕", "人物"),
    item("e2", "星瑾", "人物"),
    item("e3", "对策委员会", "组织"),
    item("e4", "旧钟楼", "地点"),
];

const KINDS = [
    {kind: "人物", count: 2, iconClass: "i-lucide-user-round"},
    {kind: "组织", count: 1, iconClass: "i-lucide-building-2"},
    {kind: "地点", count: 1, iconClass: "i-lucide-map-pin"},
    {kind: "民俗", count: 0, iconClass: "i-lucide-landmark"},
];

afterEach(() => {
    document.body.innerHTML = "";
});

describe("GalleryPage 种类单行筛选", () => {
    it("每项带线条图标、隐藏 0 条类、点击切换发出新的 look，且不再使用分段底槽", async () => {
        const wrapper = mount(GalleryPage, {
            props: {
                status: "ready",
                items: ITEMS,
                look: GALLERY_LOOK,
                kinds: KINDS,
                volumes: ["第一卷"],
                chapters: [{id: "c1", index: 1, title: "序"}],
                counted: true,
                foreshadows: new Map([["e1", 2]]),
                creatable: true,
            },
            global: {provide: provideText(port)},
        });

        const strip = wrapper.get("[data-gallery-kinds]");
        expect(strip.classes()).not.toContain("nb-ui-trough");
        const buttons = strip.findAll("button[data-filter-value]");
        // 民俗为 0 条，默认不出现。
        expect(buttons.map((button) => button.attributes("aria-label"))).toEqual(["全部", "人物", "组织", "地点"]);
        expect(buttons[0]!.find(".i-lucide-layout-grid").exists()).toBe(true);
        expect(buttons[1]!.find(".i-lucide-user-round").exists()).toBe(true);
        expect(buttons[2]!.find(".i-lucide-building-2").exists()).toBe(true);
        expect(buttons[3]!.find(".i-lucide-map-pin").exists()).toBe(true);

        await buttons[2]!.trigger("click");
        expect(wrapper.emitted("update:look")).toEqual([[{...GALLERY_LOOK, kind: "组织"}]]);
    });

    it("开启“只看牵着伏笔的”后，没有伏笔的种类计为 0 并自动隐藏；当前正停在它上面时保留", async () => {
        const wrapper = mount(GalleryPage, {
            props: {
                status: "ready",
                items: ITEMS,
                look: {...GALLERY_LOOK, foreshadowed: true},
                kinds: KINDS,
                volumes: ["第一卷"],
                chapters: [{id: "c1", index: 1, title: "序"}],
                counted: true,
                foreshadows: new Map([["e1", 2]]),
                creatable: true,
            },
            global: {provide: provideText(port)},
        });

        const labels = () => wrapper.get("[data-gallery-kinds]").findAll("button[data-filter-value]").map((button) => button.attributes("aria-label"));
        expect(labels()).toEqual(["全部", "人物"]);

        // 停在没有伏笔的“地点”上时，保留该项不脚下踏空。
        await wrapper.setProps({look: {...GALLERY_LOOK, kind: "地点", foreshadowed: true}});
        expect(labels()).toEqual(["全部", "人物", "地点"]);
    });
});
