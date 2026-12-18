/**
 * 前端组件验收测试：
 * - 渠道面板 B 站页内二维码扫码 + 开关/采集/退出，X 加密凭据录入（提交即清、不回显明文）+ 风控暂停提示；
 * - 信息流卡片（HeroFeature / MagazineCard）与精读视图（ArticleReader）渲染真实 cosmos.media 封面与多图、
 *   无图时克制退回纯排版卡（零占位 SVG）、以及 B 站 AI 视频导读与 X 引用推文结构。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {defineComponent, h} from "vue";

import type {BilibiliQrCodeView, BilibiliQrPollView, BilibiliStatusView} from "cosmos/plugins/collectors-bilibili/shared/contracts";
import type {XCredentialsInput, XStatusView} from "cosmos/plugins/collectors-x/shared/contracts";
import type {DeepArticleCard, DeepReadView} from "cosmos/plugins/workbench-shell/shared/dto";

import {provideCosmosText} from "../text";
import HeroFeature from "./feed/HeroFeature.vue";
import MagazineCard from "./feed/MagazineCard.vue";
import ChannelsPanel from "./panels/ChannelsPanel.vue";
import ArticleReader from "./reading/ArticleReader.vue";
import {articleSections} from "./reading/article-sections";

const cleanups: Array<() => void> = [];
afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()!();
    document.body.innerHTML = "";
});

function mountWithText(render: () => ReturnType<typeof h>) {
    const Host = defineComponent({
        setup() {
            provideCosmosText("zh-CN");
            return render;
        },
    });
    const wrapper = mount(Host, {attachTo: document.body});
    cleanups.push(() => wrapper.unmount());
    return wrapper;
}

const NOW = Date.parse("2026-12-17T08:00:00.000Z");

describe("真图与多平台卡片/精读渲染", () => {
    it("有真实封面时渲染本地 cosmos.media 图片，无图时纯排版不画占位 SVG；支持 B 站 AI 导读与 X 多图/引用推文", () => {
        const plainCard: DeepArticleCard = {
            kind: "deep_article",
            itemId: "item-no-cover",
            title: "纯排版长文卡片",
            summary: "没有封面时应当直接呈现克制的纸面排版，不画占位图。",
            sourceName: "工程博客",
            publishedAt: NOW - 600_000,
            readMinutes: 4,
            score: 90,
            reasons: ["最近更新"],
        };
        const heroNoCover = mountWithText(() => h(HeroFeature, {card: plainCard, now: NOW, canRate: true}));
        expect(heroNoCover.find("[data-cosmos-cover]").exists()).toBe(false);
        expect(heroNoCover.find("svg").exists()).toBe(false);

        const xCard: DeepArticleCard = {
            kind: "deep_article",
            itemId: "item-x-1",
            title: "AI Builder：Local-first benchmarks",
            summary: "Multi-image X post with quote.",
            sourceName: "X · For You",
            sourceKind: "x",
            authorName: "AI Builder",
            authorHandle: "@ai_builder",
            publishedAt: NOW - 120_000,
            readMinutes: 1,
            score: 95,
            reasons: ["最近更新"],
            coverUrl: "/api/cosmos.media/assets/med_x1",
            mediaUrls: ["/api/cosmos.media/assets/med_x1", "/api/cosmos.media/assets/med_x2"],
            platformMeta: {
                platform: "x",
                feedType: "for_you",
                tweetId: "20001",
                authorHandle: "@ai_builder",
                likes: 1200,
                retweets: 340,
                replies: 52,
                views: 48000,
                quotedTweet: {
                    tweetId: "19999",
                    authorName: "Quoted Lab",
                    authorHandle: "@quoted_lab",
                    text: "Original thread details",
                    webUrl: "https://x.com/quoted_lab/status/19999",
                },
            },
        };
        const cardWrapper = mountWithText(() => h(MagazineCard, {card: xCard, now: NOW, canRate: true}));
        const imgs = cardWrapper.findAll("[data-cosmos-cover] img");
        expect(imgs).toHaveLength(2);
        expect(imgs[0]?.attributes("src")).toBe("/api/cosmos.media/assets/med_x1");
        expect(cardWrapper.find("[data-cosmos-quoted-preview]").text()).toContain("Original thread details");

        const biliRead: DeepReadView = {
            itemId: "item-bili-1",
            title: "SQLite WAL 深度拆解",
            guide: {
                summary: "AI 视频导读：拆解 WAL 锁与 FTS5。",
                keyPoints: ["先设 busy_timeout 再切 WAL"],
            },
            paragraphs: ["第一段原文内容", "第二段原文内容"],
            media: [{id: "med_b1", url: "/api/cosmos.media/assets/med_b1", mimeType: "image/png", kind: "cover"}],
            platformMeta: {
                platform: "bilibili",
                feedType: "rcmd",
                bvid: "BV1CosmosTest1",
                durationSeconds: 754,
                views: 128500,
                likes: 9600,
                upName: "系统架构研究所",
                aiSummary: {summary: "AI 视频导读：拆解 WAL 锁与 FTS5。", outline: [{title: "要点", points: ["先设 busy_timeout 再切 WAL"]}]},
            },
            provenance: {
                kind: "bilibili",
                sourceName: "B 站 · 首页推荐",
                authorName: "系统架构研究所",
                webUrl: "https://www.bilibili.com/video/BV1CosmosTest1",
                publishedAt: NOW - 300_000,
                capturedAt: NOW,
            },
        };
        const reader = mountWithText(() => h(ArticleReader, {
            view: biliRead,
            sections: articleSections(biliRead.paragraphs, true),
            plain: true,
            now: NOW,
        }));
        expect(reader.find("[data-cosmos-reader-media] img").attributes("src")).toBe("/api/cosmos.media/assets/med_b1");
        expect(reader.find("[data-cosmos-bili-meta]").text()).toContain("BV1CosmosTest1");
        expect(reader.find("[data-cosmos-guide]").text()).toContain("B 站 AI 视频导读");
    });
});

describe("渠道面板 B 站扫码与 X 安全凭据配置", () => {
    it("B 站一键生成页内 SVG 二维码并轮询状态；X 录入凭据提交后立即清空且展示风控暂停提醒", async () => {
        const bilibiliStatus: BilibiliStatusView = {
            loggedIn: false,
            nickname: null,
            maskedUid: null,
            rcmdEnabled: true,
            dynamicEnabled: true,
            fetchAiSummary: true,
            intervalMinutes: 30,
            streams: [],
        };
        const xStatus: XStatusView = {
            configured: true,
            screenName: "@cosmos_reader",
            hasProxy: false,
            proxyHost: null,
            forYouEnabled: true,
            followingEnabled: false,
            intervalMinutes: 30,
            paused: true,
            pausedCode: "x_226",
            pausedReason: "登录态失效/触发风控，请重新同步（风控码 226）",
            pausedAt: NOW,
            streams: [],
        };

        const savedCreds: XCredentialsInput[] = [];
        let pollCalls = 0;

        const wrapper = mountWithText(() => h(ChannelsPanel, {
            snapshot: {
                rss: [],
                qqGroups: [],
                qqConnection: null,
                bilibili: bilibiliStatus,
                x: xStatus,
            },
            failure: "",
            probes: {},
            syncing: false,
            now: NOW,
            requestBilibiliQr: async (): Promise<BilibiliQrCodeView> => ({
                qrcodeKey: "qr_ui_1",
                url: "https://passport.bilibili.com/scan?key=qr_ui_1",
                svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M1,1h1v1h-1z"/></svg>',
                expiresAt: NOW + 180_000,
            }),
            pollBilibiliQr: async (): Promise<BilibiliQrPollView> => {
                pollCalls += 1;
                return {status: "waiting", loggedIn: false, nickname: null, maskedUid: null, message: "请使用哔哩哔哩 App 扫码"};
            },
            onXSaveCredentials: (input: XCredentialsInput) => {
                savedCreds.push(input);
            },
        }));

        // B 站扫码按钮生成页内二维码并立即轮询一次
        await wrapper.find("[data-cosmos-bilibili-scan]").trigger("click");
        await flushPromises();
        const qrImg = wrapper.find("[data-cosmos-bilibili-qr]");
        expect(qrImg.exists()).toBe(true);
        expect(qrImg.attributes("src")?.startsWith("data:image/svg+xml")).toBe(true);
        expect(pollCalls).toBe(1);
        expect(wrapper.find("[data-cosmos-bilibili-qr-status]").text()).toContain("扫码");

        // X 展示风控暂停提醒，录入凭据提交后立即清空输入框
        expect(wrapper.find("[data-cosmos-x-paused]").text()).toContain("风控");
        const tokenInput = wrapper.find("[data-cosmos-x-auth-token] input, input[data-cosmos-x-auth-token]");
        const ct0Input = wrapper.find("[data-cosmos-x-ct0] input, input[data-cosmos-x-ct0]");
        await tokenInput.setValue("token_secret_ui_123456");
        await ct0Input.setValue("ct0_secret_ui_654321");
        await wrapper.find("[data-cosmos-x-save]").trigger("click");
        await flushPromises();

        expect(savedCreds).toEqual([{authToken: "token_secret_ui_123456", ct0: "ct0_secret_ui_654321"}]);
        expect((tokenInput.element as HTMLInputElement).value).toBe("");
        expect((ct0Input.element as HTMLInputElement).value).toBe("");
        expect(wrapper.text()).not.toContain("token_secret_ui_123456");
    });
});
