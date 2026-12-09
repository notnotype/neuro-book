/**
 * w00062 t02 第 2 轮小说站阅读器原型（`NovelsReaderApp`）的 Component Lab 场景登记。
 * 说明：Lab 草稿发现入口 `drafts/index.ts` 当前仅扫描单层 `./<dir>/fixtures.ts`，
 * 因此所有第 2 轮场景独立定义于本文件，并由同目录 `fixtures.ts` 末尾追加展开导出（不改动任何第 1 轮条目）。
 */
import {defineLabFixture} from "../../scene-kit";
import type NovelsReaderApp from "./NovelsReaderApp.vue";

type ReaderAppProps = InstanceType<typeof NovelsReaderApp>["$props"];
const readerScene = (id: string, label: string, props: ReaderAppProps) => ({id, label, input: {props}});

export const readerFixtures = [
    defineLabFixture<typeof NovelsReaderApp>({
        component: "NovelsReaderApp",
        scenes: [
            readerScene("r2-scroll", "r2 滚动 · 沉浸阅读", {
                initialChapterId: "ch-38",
                initialReadingMode: "scroll",
            }),
            readerScene("r2-paged", "r2 单页 · 按块分页", {
                initialChapterId: "ch-38",
                initialReadingMode: "paged-single",
            }),
            readerScene("r2-spread", "r2 双页 · 宽屏对开", {
                initialChapterId: "ch-38",
                initialReadingMode: "paged-spread",
            }),
            readerScene("r2-bars-open", "r2 沉浸栏展开", {
                initialChapterId: "ch-38",
                initialReadingMode: "scroll",
                initialBarsOpen: true,
            }),
            readerScene("r2-settings", "r2 设置面板（Aa）", {
                initialChapterId: "ch-38",
                initialReadingMode: "scroll",
                initialBarsOpen: true,
                initialDrawer: "settings",
            }),
            readerScene("r2-progress", "r2 进度面板（含返回位）", {
                initialChapterId: "ch-38",
                initialReadingMode: "scroll",
                initialBarsOpen: true,
                initialDrawer: "progress",
                initialReturnAnchor: true,
            }),
            readerScene("r2-toc", "r2 目录抽屉", {
                initialChapterId: "ch-38",
                initialReadingMode: "scroll",
                initialDrawer: "toc",
            }),
            readerScene("r2-comments", "r2 段评抽屉", {
                initialChapterId: "ch-38",
                initialReadingMode: "scroll",
                initialDrawer: "paragraph",
                initialParagraphKey: "p-1",
            }),
            readerScene("r2-listen", "r2 听书演示条", {
                initialChapterId: "ch-38",
                initialReadingMode: "scroll",
                initialBarsOpen: true,
                initialListenMode: "demo",
                initialListenOpen: true,
            }),
            readerScene("r2-dialect-scroll", "r2 方言块 · 连续滚动", {
                initialChapterId: "ch-38",
                initialReadingMode: "scroll",
                initialBlockIndex: 5,
            }),
            readerScene("r2-dialect-paged", "r2 方言块 · 单页密集页", {
                initialChapterId: "ch-38",
                initialReadingMode: "paged-single",
                initialBlockIndex: 5,
            }),
            readerScene("r2-loading", "r2 章节加载骨架", {
                initialChapterId: "ch-38",
                initialLoading: true,
            }),
            readerScene("r2-missing", "r2 章节不存在", {
                initialChapterId: "ch-missing",
            }),
            readerScene("r2-unsupported", "r2 不支持的内容源", {
                initialChapterId: "ch-38",
                initialUnsupportedSource: true,
            }),
            readerScene("r3-quote-scroll", "r3 引用与标注 · 连续滚动", {
                initialChapterId: "ch-quote-showcase",
                initialReadingMode: "scroll",
            }),
            readerScene("r3-quote-dark", "r3 引用与标注 · 深色纸面", {
                initialChapterId: "ch-quote-showcase",
                initialReadingMode: "scroll",
                initialTheme: "dark",
            }),
            readerScene("r3-quote-paged", "r3 引用与标注 · 单页分页", {
                initialChapterId: "ch-quote-showcase",
                initialReadingMode: "paged-single",
            }),
        ],
        // defineLabFixture 合同要求按需懒加载 fixture 组件
        load: async () => (await import("./NovelsReaderFixture.vue")).default as never,
    }),
];
