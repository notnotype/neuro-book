/**
 * w00062 t02 小说站阅读页原型的 Component Lab 场景登记。
 * 默认方案为详情页版式 A（单列纵排）与手机阅读器 A（顶部常驻细条），另登记 B 方案对照场景。
 */
import {defineLabFixture} from "../../scene-kit";
import type NovelsReading from "./NovelsReading.vue";
import {readerFixtures} from "./reader-fixtures";

type ReadingProps = InstanceType<typeof NovelsReading>["$props"];
const readingScene = (id: string, label: string, props: ReadingProps) => ({id, label, input: {props}});

export const fixtures = [
    defineLabFixture<typeof NovelsReading>({
        component: "NovelsReading",
        scenes: [
            readingScene("r1-work", "r1 详情页 · 已登录续读（版式 A）", {
                initialView: "work",
                initialWorkId: "qingdeng-lu",
                initialRole: "user",
                workLayout: "a",
            }),
            readingScene("r1-work-new", "r1 详情页 · 无阅读记录", {
                initialView: "work",
                initialWorkId: "shuanglin-ji",
                initialRole: "user",
                workLayout: "a",
            }),
            readingScene("r1-work-guest", "r1 详情页 · 游客视角", {
                initialView: "work",
                initialWorkId: "qingdeng-lu",
                initialRole: "guest",
                workLayout: "a",
            }),
            readingScene("r1-work-done", "r1 详情页 · 已完结作品", {
                initialView: "work",
                initialWorkId: "guiyu-ce",
                initialRole: "user",
                workLayout: "a",
            }),
            readingScene("r1-work-nocomments", "r1 详情页 · 评论关闭", {
                initialView: "work",
                initialWorkId: "moshui-ting",
                initialRole: "user",
                workLayout: "a",
            }),
            readingScene("r1-work-b", "r1 详情页 · 两栏粘性左扉（版式 B）", {
                initialView: "work",
                initialWorkId: "qingdeng-lu",
                initialRole: "user",
                workLayout: "b",
            }),
            readingScene("r1-reader-scroll", "r1 阅读器 · 连续滚动", {
                initialView: "reader",
                initialWorkId: "qingdeng-lu",
                initialChapterId: "ch-38",
                initialReadingMode: "scroll",
                mobileBarMode: "bar",
            }),
            readingScene("r1-reader-paged", "r1 阅读器 · 横向单页", {
                initialView: "reader",
                initialWorkId: "qingdeng-lu",
                initialChapterId: "ch-38",
                initialReadingMode: "paged-single",
            }),
            readingScene("r1-reader-spread", "r1 阅读器 · 宽屏双页对开", {
                initialView: "reader",
                initialWorkId: "qingdeng-lu",
                initialChapterId: "ch-38",
                initialReadingMode: "paged-spread",
            }),
            readingScene("r1-reader-drawer", "r1 阅读器 · 段评抽屉展开", {
                initialView: "reader",
                initialWorkId: "qingdeng-lu",
                initialChapterId: "ch-38",
                initialReadingMode: "scroll",
                initialDrawer: "paragraph",
                initialParagraphKey: "p-1",
            }),
            readingScene("r1-reader-toc", "r1 阅读器 · 目录抽屉展开", {
                initialView: "reader",
                initialWorkId: "qingdeng-lu",
                initialChapterId: "ch-38",
                initialDrawer: "toc",
            }),
            readingScene("r1-reader-settings", "r1 阅读器 · 阅读设置展开", {
                initialView: "reader",
                initialWorkId: "qingdeng-lu",
                initialChapterId: "ch-38",
                initialSettingsOpen: true,
            }),
            readingScene("r1-reader-immersive", "r1 阅读器 · 手机沉浸（方案 B）", {
                initialView: "reader",
                initialWorkId: "qingdeng-lu",
                initialChapterId: "ch-38",
                initialReadingMode: "scroll",
                mobileBarMode: "immersive",
                initialImmersiveBarsOpen: false,
            }),
            readingScene("r1-reader-loading", "r1 阅读器 · 章节加载骨架", {
                initialView: "reader",
                initialWorkId: "qingdeng-lu",
                initialChapterId: "ch-38",
                initialLoading: true,
            }),
            readingScene("r1-reader-missing", "r1 阅读器 · 章节不存在", {
                initialView: "reader",
                initialWorkId: "qingdeng-lu",
                initialMissingChapter: true,
            }),
        ],
        // Lab 的 defineLabFixture 要求惰性加载 fixture 模块，避免启动时同步引入全部草稿视图。
        load: async () => (await import("./NovelsReadingFixture.vue")).default as never,
    }),
    ...readerFixtures,
];
