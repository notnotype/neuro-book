import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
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
            htmlSha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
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

        // R6 铁律：主信息流绝不放“定制新板块/召唤专属 Bot”卡片
        const feedText = wrapper.get("[data-cosmos-mosaic-layout]").text();
        expect(feedText).not.toContain("定制新板块");
        expect(feedText).not.toContain("召唤专属 Bot");
        // 列表页不挂载任何 iframe
        expect(wrapper.find("iframe").exists()).toBe(false);
    });

    it("点击卡片打开 R6-A 92vw 精读弹层，呈现导读与纯原文（无 Bot 评论区）及按需挂载沙箱", async () => {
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

        await wrapper.get('[data-cosmos-card="story-2"]').trigger("click");
        await nextTick();

        const sheet = wrapper.get("[data-cosmos-detail-sheet]");
        expect(sheet.find("[data-cosmos-detail-guide]").text()).toContain("简报导读");
        expect(sheet.find("[data-cosmos-detail-original]").text()).toContain("简报说明段落");
        expect(sheet.text()).not.toContain("Bot 评论");
        expect(sheet.find("iframe[data-cosmos-sandbox-iframe]").attributes("sandbox")).toBe("allow-scripts");

        // 关闭精读弹层
        await wrapper.get("[data-cosmos-detail-close]").trigger("click");
        await nextTick();
        expect(wrapper.find("[data-cosmos-detail-sheet]").exists()).toBe(false);
    });
});
