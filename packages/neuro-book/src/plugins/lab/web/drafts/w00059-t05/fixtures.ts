/**
 * w00059 t05（官方小说站前端设计评审）第 1 轮静态稿登记：读者端三页（书库首页、作品详情、沉浸阅读与段评抽屉）。
 * 评审板在 .agents/works/w00059-site-novels/tasks/t05-novels-web-design-review/artifacts/review/。
 */
import {defineLabFixture} from "../../scene-kit";
import type NovelsLibraryR1 from "./NovelsLibraryR1.vue";
import type NovelsReaderR1 from "./NovelsReaderR1.vue";
import type NovelsWorkDetailR1 from "./NovelsWorkDetailR1.vue";

type LibraryProps = InstanceType<typeof NovelsLibraryR1>["$props"];
type WorkDetailProps = InstanceType<typeof NovelsWorkDetailR1>["$props"];
type ReaderProps = InstanceType<typeof NovelsReaderR1>["$props"];

const lib = (id: string, label: string, props: LibraryProps) => ({id, label, input: {props}});
const detail = (id: string, label: string, props: WorkDetailProps) => ({id, label, input: {props}});
const reader = (id: string, label: string, props: ReaderProps) => ({id, label, input: {props}});

export const fixtures = [
    defineLabFixture<typeof NovelsLibraryR1>({
        component: "NovelsLibraryR1",
        scenes: [
            lib("grid", "候选 1A：双列书目卡", {layout: "grid", state: "typical"}),
            lib("list", "候选 1B：单列出版目录", {layout: "list", state: "typical"}),
            lib("filtered-empty", "筛选无结果（零位移计数行）", {layout: "grid", state: "filtered-empty"}),
            lib("empty", "空态：尚无公开作品", {layout: "grid", state: "empty"}),
            lib("guest", "游客态顶栏（未登录）", {layout: "grid", state: "typical", signedIn: false}),
        ],
        load: async () => (await import("./NovelsLibraryR1Fixture.vue")).default as never,
    }),
    defineLabFixture<typeof NovelsWorkDetailR1>({
        component: "NovelsWorkDetailR1",
        scenes: [
            detail("toc-public", "公开作品 · 目录标签页", {tab: "toc", visibility: "public", coverMode: "image"}),
            detail("toc-unlisted", "仅凭链接可见（unlisted 零位移对照）", {tab: "toc", visibility: "unlisted", coverMode: "image"}),
            detail("comments", "作品评论标签页（置顶 + 两层回复 + 脱敏占位）", {tab: "comments", visibility: "public"}),
            detail("no-cover", "无封面素纸护封", {tab: "toc", visibility: "public", coverMode: "none", hasProgress: false}),
        ],
        load: async () => (await import("./NovelsWorkDetailR1Fixture.vue")).default as never,
    }),
    defineLabFixture<typeof NovelsReaderR1>({
        component: "NovelsReaderR1",
        scenes: [
            reader("margin-clean", "候选 2A：页边批注 · 安静阅读", {variant: "margin", openParagraphKey: null}),
            reader("margin-drawer", "候选 2A：页边批注 · 宽屏双栏并读", {variant: "margin", openParagraphKey: "p04"}),
            reader("inline-clean", "候选 2B：段末角标 · 常驻顶栏", {variant: "inline", openParagraphKey: null}),
            reader("inline-drawer", "候选 2B：段末角标 · 右侧磨砂覆盖", {variant: "inline", openParagraphKey: "p04"}),
            reader("pure-reading", "关闭显示段评（纯享阅读）", {variant: "margin", showBubbles: false}),
            reader("detached", "章末作者的话 + 改稿前的段评", {variant: "margin", endFocus: true, endTab: "detached"}),
            reader("outdated", "发段评遇章节刚更新（不丢草稿提示）", {variant: "margin", openParagraphKey: "p04", outdatedError: true}),
            reader("mobile-tap-bar", "390px 轻点 0 评论段底部轻确认条", {variant: "margin", mobileSelectedEmptyKey: "p03"}),
        ],
        load: async () => (await import("./NovelsReaderR1Fixture.vue")).default as never,
    }),
];
