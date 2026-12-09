/**
 * w00062 t03 小说站首页与搜索页第 1 轮原型的 Component Lab 场景登记。
 * 桌面以 `vp=1440x900` 查看，手机以 `vp=390x844` 查看；另为每个核心状态登记 `-mobile` 命名场景便于评审直达。
 */
import {defineLabFixture} from "../../scene-kit";
import type NovelsDiscover from "./NovelsDiscover.vue";

type DiscoverProps = InstanceType<typeof NovelsDiscover>["$props"];
const discoverScene = (id: string, label: string, props: DiscoverProps) => ({id, label, input: {props}});

export const fixtures = [
    defineLabFixture<typeof NovelsDiscover>({
        component: "NovelsDiscover",
        scenes: [
            discoverScene("r1-home-resume", "r1 首页 · 有阅读记录", {
                initialResumeMode: "multi",
            }),
            discoverScene("r1-home-resume-single", "r1 首页 · 单条阅读记录", {
                initialResumeMode: "single",
            }),
            discoverScene("r1-home-resume-hydrating", "r1 首页 · 续读标题水合中", {
                initialResumeMode: "hydrating",
            }),
            discoverScene("r1-home-guest", "r1 首页 · 无阅读记录访客", {
                initialResumeMode: "none",
                initialRole: "guest",
            }),
            discoverScene("r1-filtered", "r1 首页 · 已选筛选与排序", {
                initialResumeMode: "none",
                initialSerialStatus: "ongoing",
                initialAiDisclosure: "human",
                initialSort: "words",
            }),
            discoverScene("r1-filters-open", "r1 首页 · 筛选面板展开", {
                initialResumeMode: "multi",
                initialSerialStatus: "ongoing",
                initialFiltersOpen: true,
            }),
            discoverScene("r1-search", "r1 搜索页 · 命中“雾港”", {
                initialQuery: "雾港",
                initialResumeMode: "multi",
            }),
            discoverScene("r1-search-empty", "r1 搜索页 · 空结果", {
                initialQuery: "不存在的孤岛",
                initialResumeMode: "multi",
            }),
            discoverScene("r1-tag", "r1 标签筛选 · #悬疑", {
                initialTag: "悬疑",
                initialResumeMode: "multi",
            }),
            discoverScene("r1-loading", "r1 加载中 · 等高骨架", {
                initialResumeMode: "none",
                initialViewState: "loading",
            }),
            discoverScene("r1-error", "r1 加载失败 · 可重试", {
                initialResumeMode: "none",
                initialViewState: "error",
            }),
            discoverScene("r1-home-resume-mobile", "r1 手机 · 首页有阅读记录", {
                initialResumeMode: "multi",
            }),
            discoverScene("r1-home-guest-mobile", "r1 手机 · 首页无阅读记录", {
                initialResumeMode: "none",
                initialRole: "guest",
            }),
            discoverScene("r1-filters-open-mobile", "r1 手机 · 筛选抽屉展开", {
                initialResumeMode: "multi",
                initialSerialStatus: "ongoing",
                initialFiltersOpen: true,
            }),
            discoverScene("r1-search-mobile", "r1 手机 · 搜索“雾港”", {
                initialQuery: "雾港",
                initialResumeMode: "multi",
            }),
            discoverScene("r1-search-empty-mobile", "r1 手机 · 搜索空结果", {
                initialQuery: "不存在的孤岛",
                initialResumeMode: "multi",
            }),
            discoverScene("r1-tag-mobile", "r1 手机 · 标签 #悬疑", {
                initialTag: "悬疑",
                initialResumeMode: "multi",
            }),
            discoverScene("r1-loading-mobile", "r1 手机 · 加载骨架", {
                initialResumeMode: "none",
                initialViewState: "loading",
            }),
            discoverScene("r1-error-mobile", "r1 手机 · 加载失败", {
                initialResumeMode: "none",
                initialViewState: "error",
            }),
        ],
        load: async () => (await import("./NovelsDiscoverFixture.vue")).default as never,
    }),
];
