import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";
import {markRaw, nextTick} from "vue";

import type {FeedCardItem, FeedLayoutRegistration, WatchdogStatus} from "cosmos/plugins/workbench-shell/shared/contracts";

import CosmosWorkbenchShell from "./CosmosWorkbenchShell.vue";
import MosaicFeedLayout from "./MosaicFeedLayout.vue";

const mountedWrappers: Array<ReturnType<typeof mount>> = [];

afterEach(() => {
    while (mountedWrappers.length > 0) {
        mountedWrappers.pop()!.unmount();
    }
});

const SAMPLE_WATCHDOG: WatchdogStatus = {
    state: "watching",
    summary: "值守中 · 2 路通道待命",
    activeSources: 2,
    lastBeatIso: "2026-12-17T08:00:00.000Z",
    nextCheckSeconds: 30,
    channels: [
        {id: "sqlite", name: "SQLite WAL + FTS5", status: "healthy", detail: "已就绪"},
    ],
};

const SAMPLE_ITEMS: FeedCardItem[] = [
    {
        id: "story-1",
        cardKind: "headline_note",
        signalLevel: "alert",
        sourceKind: "rss",
        sourceLabel: "SemiAnalysis",
        publishedLabel: "刚刚",
        title: "测试头条情报",
        excerpt: "这是跨列头条摘要。",
        tags: ["AI 算力"],
        guide: "这是导读内容。",
        originalParagraphs: ["这是第一段纯原文。", "这是第二段纯原文。"],
    },
    {
        id: "story-2",
        cardKind: "interactive_brief",
        signalLevel: "watch",
        sourceKind: "manual",
        sourceLabel: "安全 HTML 简报",
        publishedLabel: "5 分钟前",
        title: "交互式安全简报卡片",
        excerpt: "包含隔离沙箱。",
        tags: ["沙箱"],
        guide: "简报导读。",
        originalParagraphs: ["简报说明段落。"],
        safeHtml: {
            headline: "隔离沙箱简报",
            summary: "简报摘要",
            html: "<p>Safe Brief</p>",
            htmlSha256: "a".repeat(64),
            evidence: [{itemId: "ev-1", sourceName: "RSS", quote: "原始证据"}],
        },
    },
];

const MOSAIC_LAYOUT: FeedLayoutRegistration = {
    id: "cosmos.feed-layout.mosaic",
    label: "多态瀑布流",
    description: "默认多态瀑布流",
    order: 0,
    component: markRaw(MosaicFeedLayout),
};

describe("CosmosWorkbenchShell", () => {
    it("默认收起左侧导航轨、支持 Watchdog 胶囊展开，且瀑布流不含任何定制/召唤 Bot 卡片（R6）", async () => {
        const wrapper = mount(CosmosWorkbenchShell, {
            props: {
                layouts: [MOSAIC_LAYOUT],
                watchdog: SAMPLE_WATCHDOG,
                items: SAMPLE_ITEMS,
                mode: "sample",
                appearance: "light",
                connectionState: "online",
            },
        });
        mountedWrappers.push(wrapper);

        // 左轨默认收起
        const rail = wrapper.get("[data-cosmos-left-rail]");
        expect(rail.attributes("data-cosmos-rail-expanded")).toBe("false");
        await wrapper.get("[data-cosmos-rail-toggle]").trigger("click");
        expect(rail.attributes("data-cosmos-rail-expanded")).toBe("true");

        // Watchdog 胶囊点击展开状态下拉面板
        expect(wrapper.find("[data-cosmos-watchdog-panel]").exists()).toBe(false);
        await wrapper.get("[data-cosmos-watchdog-trigger]").trigger("click");
        expect(wrapper.find("[data-cosmos-watchdog-panel]").exists()).toBe(true);
        expect(wrapper.get("[data-cosmos-watchdog-panel]").text()).toContain("SQLite WAL + FTS5");

        // R6 铁律：主信息流里只有情报条目对应的卡片，没有“定制新板块/召唤专属 Bot”之类的运营卡片
        const cards = wrapper.findAll("[data-cosmos-card]");
        expect(cards.map((card) => card.attributes("data-cosmos-card"))).toEqual(SAMPLE_ITEMS.map((item) => item.id));
        for (const card of cards) {
            expect(["headline_note", "interactive_brief", "deep_article"]).toContain(card.attributes("data-cosmos-card-kind"));
        }
        // 列表页不挂载任何 iframe
        expect(wrapper.find("iframe").exists()).toBe(false);
    });

    function mountShell(items: FeedCardItem[] = SAMPLE_ITEMS) {
        const wrapper = mount(CosmosWorkbenchShell, {
            attachTo: document.body,
            props: {
                layouts: [MOSAIC_LAYOUT],
                watchdog: SAMPLE_WATCHDOG,
                items,
                mode: "sample",
                appearance: "light",
                connectionState: "online",
            },
        });
        mountedWrappers.push(wrapper);
        return wrapper;
    }

    // 精读弹层是 nb-ui 的 ModalDialog，传送到 body，不在 wrapper 的子树里
    const sheetEl = () => document.body.querySelector<HTMLElement>("[data-cosmos-detail-sheet]");

    it("点击卡片打开精读弹层，呈现导读与原文（无 Bot 评论区）及按需挂载沙箱；Escape 与条目消失都会关闭", async () => {
        const wrapper = mountShell();

        await wrapper.get('[data-cosmos-card="story-2"]').trigger("click");
        await flushPromises();

        const sheet = sheetEl();
        expect(sheet).not.toBeNull();
        expect(sheet!.querySelector("[data-cosmos-detail-guide]")?.textContent).toContain("简报导读");
        expect(sheet!.querySelector("[data-cosmos-detail-original]")?.textContent).toContain("简报说明段落");
        expect(sheet!.textContent).not.toContain("Bot 评论");
        expect(sheet!.querySelector("iframe[data-cosmos-sandbox-iframe]")?.getAttribute("sandbox")).toBe("allow-scripts");

        // Escape 关闭（由 ModalDialog 处理）
        document.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await vi.waitFor(() => expect(sheetEl()).toBeNull());

        // 重新打开后，条目从 items 里消失（切到空态）时弹层跟着关闭
        await wrapper.get('[data-cosmos-card="story-1"]').trigger("click");
        await flushPromises();
        expect(sheetEl()).not.toBeNull();
        await wrapper.setProps({items: []});
        await vi.waitFor(() => expect(sheetEl()).toBeNull());
    });

    it("Watchdog 面板点面板外或按 Escape 收起", async () => {
        const wrapper = mountShell();
        const open = async () => {
            await wrapper.get("[data-cosmos-watchdog-trigger]").trigger("click");
            expect(wrapper.find("[data-cosmos-watchdog-panel]").exists()).toBe(true);
        };

        await open();
        document.body.dispatchEvent(new Event("pointerdown", {bubbles: true}));
        await nextTick();
        expect(wrapper.find("[data-cosmos-watchdog-panel]").exists()).toBe(false);

        await open();
        document.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await nextTick();
        expect(wrapper.find("[data-cosmos-watchdog-panel]").exists()).toBe(false);
    });
});
