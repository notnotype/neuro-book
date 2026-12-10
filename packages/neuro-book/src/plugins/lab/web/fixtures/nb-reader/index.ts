/**
 * nb-reader 的 Lab 场景（组件树里 `nb-reader` 一组，docs/specs/site/novels.md 输出 14）。组件索引里只有外壳 `ReaderShell`：
 * 栏、舞台与各面板是它的零件，只在外壳里看（同名 `.md` 说明各自的状态）。外壳经 `@notnotype/nb-reader/lab` 取。
 *
 * 版式看容器宽度：手机场景用画布尺寸 `vp=390x844` 看，桌面场景在默认画布上看；对开要容器至少 1160 宽。
 * 字体三个场景（`font-*`）看宋体、楷体、黑体各自的字面；宋体与楷体来自 `@notnotype/nb-reader/fonts.css`，夹具引入它。
 * 需要“已经打开着”的面板由夹具在挂载后经外壳的 expose 打开，见 `ReaderShellFixture.vue`。
 */

import type {ReaderShell} from "@notnotype/nb-reader/lab";

import {defineLabFixture} from "../define";
import {CHAPTER_COMMENT_COUNT, fontSampleBlocks, oversizedBlocks, PARAGRAPH_COMMENT_COUNTS, READER_BLOCKS, READER_CHAPTER, READER_VOLUMES, TOTAL_COMMENT_COUNT} from "./samples";

const BASE = {
    source: {kind: "blocks" as const, blocks: READER_BLOCKS},
    chapter: READER_CHAPTER,
    bookTitle: "青灯录",
    volumes: READER_VOLUMES,
};

const WITH_COMMENTS = {
    ...BASE,
    paragraphCommentCounts: PARAGRAPH_COMMENT_COUNTS,
    commentCount: TOTAL_COMMENT_COUNT,
    chapterCommentCount: CHAPTER_COMMENT_COUNT,
};

const COMMENTS_SLOT = {comments: true};

export const nbReaderFixtures = [
    defineLabFixture<typeof ReaderShell>({
        component: "ReaderShell",
        slots: ["comments"],
        scenes: [
            {id: "desktop-scroll", label: "桌面 · 连续滚动", input: {props: WITH_COMMENTS, slots: COMMENTS_SLOT}},
            {id: "desktop-paged", label: "桌面 · 单页分页", input: {props: WITH_COMMENTS, slots: COMMENTS_SLOT}},
            {id: "desktop-spread", label: "桌面 · 双页对开（画布至少 1160 宽）", input: {props: WITH_COMMENTS, slots: COMMENTS_SLOT}},
            {id: "desktop-comments", label: "桌面 · 评论并栏（第四段的段评）", input: {props: WITH_COMMENTS, slots: COMMENTS_SLOT}},
            {id: "mobile-immersive", label: "手机 · 沉浸（栏收起，用 vp=390x844 看）", input: {props: WITH_COMMENTS, slots: COMMENTS_SLOT}},
            {id: "mobile-bars", label: "手机 · 栏展开", input: {props: WITH_COMMENTS, slots: COMMENTS_SLOT}},
            {id: "mobile-toc", label: "手机 · 目录面板", input: {props: WITH_COMMENTS, slots: COMMENTS_SLOT}},
            {id: "mobile-progress", label: "手机 · 进度面板", input: {props: WITH_COMMENTS, slots: COMMENTS_SLOT}},
            {id: "mobile-settings", label: "手机 · 设置面板（Aa）", input: {props: WITH_COMMENTS, slots: COMMENTS_SLOT}},
            {id: "mobile-comments", label: "手机 · 评论面板（第四段的段评）", input: {props: WITH_COMMENTS, slots: COMMENTS_SLOT}},
            {id: "font-serif", label: "桌面 · 字体：宋体（内置思源宋体，缺省）", input: {props: {...WITH_COMMENTS, source: {kind: "blocks", blocks: fontSampleBlocks()}}, slots: COMMENTS_SLOT}},
            {id: "font-kai", label: "桌面 · 字体：楷体（内置霞鹜文楷，没有粗体）", input: {props: {...WITH_COMMENTS, source: {kind: "blocks", blocks: fontSampleBlocks()}}, slots: COMMENTS_SLOT}},
            {id: "font-sans", label: "桌面 · 字体：黑体（系统界面字体）", input: {props: {...WITH_COMMENTS, source: {kind: "blocks", blocks: fontSampleBlocks()}}, slots: COMMENTS_SLOT}},
            {id: "dark", label: "桌面 · 深色", input: {props: WITH_COMMENTS, slots: COMMENTS_SLOT}},
            {id: "oversized", label: "单页分页 · 超高块独占一页", input: {props: {...WITH_COMMENTS, source: {kind: "blocks", blocks: oversizedBlocks()}}, slots: COMMENTS_SLOT}},
            {id: "no-comments", label: "没有评论插槽（作者预览）：不画任何评论入口", input: {props: BASE}},
            {id: "loading", label: "章节加载中", input: {props: {...WITH_COMMENTS, loading: true}, slots: COMMENTS_SLOT}},
            {id: "missing", label: "章节不存在", input: {props: {...WITH_COMMENTS, chapter: null}, slots: COMMENTS_SLOT}},
            {id: "unsupported", label: "内容来源不支持", input: {props: {...WITH_COMMENTS, source: {kind: "html"} as never}, slots: COMMENTS_SLOT}},
        ],
        load: async () => (await import("./ReaderShellFixture.vue")).default,
    }),
];
