/**
 * w00059 t05（官方小说站前端设计评审）第 1、2、3 轮静态稿登记：
 * - 第 1 轮：读者端三页（书库首页、作品详情、沉浸阅读与段评抽屉）；
 * - 第 2 轮：创作中心与作品设置、卷章管理与章节编辑器/版本历史、`.txt`/`.md` 两步导入向导；
 * - 第 3 轮：阅读页精修与可选横排分页、A1/A2 融合工作台、彻底去 Banner 的宽屏导入 Dialog。
 * 评审板在 .agents/works/w00059-site-novels/tasks/t05-novels-web-design-review/artifacts/review/。
 */
import {defineLabFixture} from "../../scene-kit";
import type NovelsChapterEditorR2 from "./NovelsChapterEditorR2.vue";
import type NovelsImportWizardR2 from "./NovelsImportWizardR2.vue";
import type NovelsLibraryR1 from "./NovelsLibraryR1.vue";
import type NovelsReaderR1 from "./NovelsReaderR1.vue";
import type NovelsStudioHomeR2 from "./NovelsStudioHomeR2.vue";
import type NovelsWorkDetailR1 from "./NovelsWorkDetailR1.vue";
import type NovelsImportDialogR3 from "./NovelsImportDialogR3.vue";
import type NovelsReaderR3 from "./NovelsReaderR3.vue";
import type NovelsStudioR3 from "./NovelsStudioR3.vue";

type LibraryProps = InstanceType<typeof NovelsLibraryR1>["$props"];
type WorkDetailProps = InstanceType<typeof NovelsWorkDetailR1>["$props"];
type ReaderProps = InstanceType<typeof NovelsReaderR1>["$props"];
type StudioHomeProps = InstanceType<typeof NovelsStudioHomeR2>["$props"];
type ChapterEditorProps = InstanceType<typeof NovelsChapterEditorR2>["$props"];
type ImportWizardProps = InstanceType<typeof NovelsImportWizardR2>["$props"];
type ReaderR3Props = InstanceType<typeof NovelsReaderR3>["$props"];
type StudioR3Props = InstanceType<typeof NovelsStudioR3>["$props"];
type ImportDialogR3Props = InstanceType<typeof NovelsImportDialogR3>["$props"];

const lib = (id: string, label: string, props: LibraryProps) => ({id, label, input: {props}});
const detail = (id: string, label: string, props: WorkDetailProps) => ({id, label, input: {props}});
const reader = (id: string, label: string, props: ReaderProps) => ({id, label, input: {props}});
const studio = (id: string, label: string, props: StudioHomeProps) => ({id, label, input: {props}});
const editor = (id: string, label: string, props: ChapterEditorProps) => ({id, label, input: {props}});
const importer = (id: string, label: string, props: ImportWizardProps) => ({id, label, input: {props}});
const readerR3 = (id: string, label: string, props: ReaderR3Props) => ({id, label, input: {props}});
const studioR3 = (id: string, label: string, props: StudioR3Props) => ({id, label, input: {props}});
const importR3 = (id: string, label: string, props: ImportDialogR3Props) => ({id, label, input: {props}});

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
    defineLabFixture<typeof NovelsStudioHomeR2>({
        component: "NovelsStudioHomeR2",
        scenes: [
            studio("works-list", "创作中心 · 四态作品管理表", {view: "works", worksState: "typical", isAdmin: true}),
            studio("works-empty", "创作中心 · 无作品空态", {view: "works", worksState: "empty"}),
            studio("settings-unlisted", "作品设置 · 仅凭链接可见与分享链接", {
                view: "settings",
                settingsMode: "unlisted",
                hasCover: true,
                dirty: false,
            }),
            studio("settings-draft-nocover", "作品设置 · 仅自己可见与素纸护封", {
                view: "settings",
                settingsMode: "draft",
                hasCover: false,
                dirty: true,
            }),
            studio("settings-removed", "作品设置 · 管理员下架冻结态", {
                view: "settings",
                settingsMode: "removed",
                hasCover: false,
            }),
            studio("create-dialog", "新建作品精简弹窗", {view: "works", worksState: "typical", createDialogOpen: true}),
        ],
        load: async () => (await import("./NovelsStudioHomeR2Fixture.vue")).default as never,
    }),
    defineLabFixture<typeof NovelsChapterEditorR2>({
        component: "NovelsChapterEditorR2",
        scenes: [
            editor("cand-a1-workbench", "候选 A1：一体化左目录树 + 右稿面", {mode: "a1-workbench"}),
            editor("cand-a2-toc", "候选 A2：作品管理多页签 · 目录与卷章", {mode: "a2-toc"}),
            editor("cand-a2-toc-conflict", "候选 A2：目录 409 并发冲突态", {mode: "a2-toc", tocConflict: true}),
            editor("cand-a2-editor", "候选 A2：独立专注章节编辑页", {mode: "a2-editor"}),
            editor("editor-publish-dialog", "发布确认弹层（改稿备注 + 重置段评）", {mode: "a2-editor", overlay: "publish"}),
            editor("editor-draft-conflict", "409 草稿冲突原地保留条", {mode: "a2-editor", editorAlert: "draft-conflict"}),
            editor("editor-malformed-comment", "422 批注标签未闭合发布阻断", {
                mode: "a2-editor",
                editorAlert: "malformed-comment",
            }),
            editor("history-dialog", "版本历史（候选 C2）：独立宽 Dialog 全文只读", {
                mode: "a2-editor",
                overlay: "history-dialog",
            }),
            editor("history-sidepanel", "版本历史（候选 C1）：右侧面板 + 原位回放", {
                mode: "a2-editor",
                overlay: "history-sidepanel",
            }),
        ],
        load: async () => (await import("./NovelsChapterEditorR2Fixture.vue")).default as never,
    }),
    defineLabFixture<typeof NovelsImportWizardR2>({
        component: "NovelsImportWizardR2",
        scenes: [
            importer("step1-upload", "步骤 1：智能拖拽上传区", {stage: "step1-upload"}),
            importer("step1-parsing", "步骤 1：解析进度与可取消态", {stage: "step1-parsing"}),
            importer("cand-b1-preview-page", "候选 B1：独立主从双栏子页（含编码乱码告警）", {
                stage: "b1-page",
                encodingWarning: true,
            }),
            importer("cand-b2-preview-dialog", "候选 B2：宽屏 Dialog 承载导入预览", {
                stage: "b2-dialog",
                encodingWarning: true,
            }),
            importer("step2-over-200-limit", "超 200 章禁用直接发布（248 章样本）", {
                stage: "b1-page",
                encodingWarning: false,
                over200Limit: true,
            }),
            importer("step2-toc-conflict", "409 目录冲突保留导入改动态", {
                stage: "b1-page",
                encodingWarning: false,
                tocConflict: true,
            }),
        ],
        load: async () => (await import("./NovelsImportWizardR2Fixture.vue")).default as never,
    }),
    defineLabFixture<typeof NovelsReaderR3>({
        component: "NovelsReaderR3",
        scenes: [
            readerR3("scroll-folio-left", "连续滚动 · 候选 A：左齐轻书扉（去框化页边批注）", {
                initialView: "reader",
                readingMode: "scroll",
                folioStyle: "left",
                initialChapterId: "ch-14",
            }),
            readerR3("scroll-folio-centered", "连续滚动 · 候选 B：居中典籍章扉（大号 Fraunces 序号）", {
                initialView: "reader",
                readingMode: "scroll",
                folioStyle: "centered",
                initialChapterId: "ch-14",
            }),
            readerR3("scroll-drawer-open", "连续滚动 · 并栏段评抽屉（纸亮器退层级）", {
                initialView: "reader",
                readingMode: "scroll",
                folioStyle: "left",
                initialChapterId: "ch-14",
                openParagraphKey: "p04",
            }),
            readerR3("scroll-drawer-outdated", "连续滚动 · 段评 409 零位移固定状态底轨", {
                initialView: "reader",
                readingMode: "scroll",
                folioStyle: "left",
                initialChapterId: "ch-14",
                openParagraphKey: "p04",
                outdatedError: true,
            }),
            readerR3("paged-single", "横排分页 · 候选 B：单页居中（恒定 34em 行长）", {
                initialView: "reader",
                readingMode: "paged-single",
                folioStyle: "left",
                initialChapterId: "ch-14",
                initialPageIndex: 0,
            }),
            readerR3("paged-spread", "横排分页 · 候选 A：双页对开（中缝折影 + 外缘批注）", {
                initialView: "reader",
                readingMode: "paged-spread",
                folioStyle: "left",
                initialChapterId: "ch-14",
                initialPageIndex: 0,
            }),
            readerR3("paged-spread-drawer", "横排分页 · 对开态打开段评（自动退单页并读）", {
                initialView: "reader",
                readingMode: "paged-spread",
                folioStyle: "left",
                initialChapterId: "ch-14",
                initialPageIndex: 0,
                openParagraphKey: "p04",
            }),
            readerR3("entry-from-detail", "读者入口 · 作品详情扉页（可点继续阅读体验展纸过渡）", {
                initialView: "detail",
                readingMode: "scroll",
                folioStyle: "left",
                initialChapterId: "ch-14",
            }),
        ],
        load: async () => (await import("./NovelsReaderR3Fixture.vue")).default as never,
    }),
    defineLabFixture<typeof NovelsStudioR3>({
        component: "NovelsStudioR3",
        scenes: [
            studioR3("write-workbench", "写作态 · 默认一体化工作台（280px 左树 + 40px 正常轨）", {
                initialTab: "write",
                sidebarCollapsed: false,
                editorAlert: "none",
            }),
            studioR3("write-focus", "写作态 · 折叠左树纯专注写作（760px 暖纸）", {
                initialTab: "write",
                sidebarCollapsed: true,
                editorAlert: "none",
            }),
            studioR3("write-draft-conflict", "写作态 · 409 草稿冲突（40px 固定轨原位危险态）", {
                initialTab: "write",
                sidebarCollapsed: false,
                editorAlert: "draft-conflict",
            }),
            studioR3("write-malformed-comment", "写作态 · 422 <comment> 未闭合（40px 固定轨原位危险态）", {
                initialTab: "write",
                sidebarCollapsed: false,
                editorAlert: "malformed-comment",
            }),
            studioR3("write-history-dialog", "写作态 · 定案 C2 版本历史宽 Dialog（40px 顶轨）", {
                initialTab: "write",
                sidebarCollapsed: false,
                initialHistoryOpen: true,
            }),
            studioR3("toc-table", "目录总表 · 正常态（40px 统计轨）", {
                initialTab: "toc",
                tocConflict: false,
            }),
            studioR3("toc-conflict", "目录总表 · 409 目录冲突（40px 固定轨原位警示态）", {
                initialTab: "toc",
                tocConflict: true,
            }),
            studioR3("settings-unlisted", "作品设置 · 仅凭链接可见（44px 状态轨 + 38px 链接槽）", {
                initialTab: "settings",
                settingsWorkId: "w-twelve-letters",
            }),
            studioR3("settings-removed", "作品设置 · 管理员已下架（44px 固定轨原位危险态）", {
                initialTab: "settings",
                settingsWorkId: "w-archived-test",
            }),
        ],
        load: async () => (await import("./NovelsStudioR3Fixture.vue")).default as never,
    }),
    defineLabFixture<typeof NovelsImportDialogR3>({
        component: "NovelsImportDialogR3",
        scenes: [
            importR3("clean", "导入核对 · UTF-8 编码正常态（基准零位移对照）", {
                encodingWarning: false,
                over200Limit: false,
                tocConflict: false,
                initialSelectedId: "imp-1",
            }),
            importR3("encoding-warning", "导入核对 · GB18030 3 处乱码（36px 顶轨原位警示）", {
                encodingWarning: true,
                over200Limit: false,
                tocConflict: false,
                initialSelectedId: "imp-2",
            }),
            importR3("over-200", "导入核对 · 超 200 章禁用直发（60px 底轨单行警示）", {
                encodingWarning: false,
                over200Limit: true,
                tocConflict: false,
                initialSelectedId: "imp-1",
            }),
            importR3("toc-conflict", "导入核对 · 409 目录冲突（60px 底轨原位危险态）", {
                encodingWarning: false,
                over200Limit: false,
                tocConflict: true,
                initialSelectedId: "imp-2",
            }),
        ],
        load: async () => (await import("./NovelsImportDialogR3Fixture.vue")).default as never,
    }),
];
