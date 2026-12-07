/** w00039 t48（剧情与设定统一）静态稿（第 1–3 轮）；评审板在 t48-plot-unify/artifacts/review。 */
import {defineLabFixture} from "../../fixtures/define";
import type CharacterPlotDraft from "./CharacterPlotDraft.vue";
import type PlotTablesEditDraft from "./PlotTablesEditDraft.vue";
import type StoryOutlineDraft from "./StoryOutlineDraft.vue";
import type StoryOutlineR2Draft from "./StoryOutlineR2Draft.vue";
import type StoryWorkshopDraft from "./StoryWorkshopDraft.vue";
import type StorySidebarDraft from "./StorySidebarDraft.vue";

export const fixtures = [
    defineLabFixture<typeof StorySidebarDraft>({
        component: "StorySidebarDraft",
        scenes: [
            {id: "r1-unified", label: "推荐 A：单一「故事」侧栏（4 行总览 + 统一树）", input: {props: {mode: "unified", activeNav: "outline"}}},
            {id: "r1-split", label: "对比 B：保留「设定」「剧情」双侧栏分工", input: {props: {mode: "split", activeNav: "outline"}}},
        ],
        load: async () => (await import("./StorySidebarDraftFixture.vue")).default as never,
    }),
    defineLabFixture<typeof StoryOutlineDraft>({
        component: "StoryOutlineDraft",
        scenes: [
            {id: "r1-chapter", label: "按章推进：前史折叠 + 已写分界线 + 4 轨对齐", input: {props: {initialView: "chapter"}}},
            {id: "r1-line", label: "按剧情线：纵向节拍 + 跨章间隔折断行", input: {props: {initialView: "line"}}},
            {id: "r1-pool", label: "展开「未排章」灵感池（支持一键排入）", input: {props: {initialView: "chapter", unscheduledOpen: true}}},
            {id: "r1-narrow", label: "390 宽：两行等高节拍", input: {props: {initialView: "chapter", narrow: true}}},
        ],
        load: async () => (await import("./StoryOutlineDraftFixture.vue")).default as never,
    }),
    defineLabFixture<typeof StoryOutlineR2Draft>({
        component: "StoryOutlineR2Draft",
        scenes: [
            {id: "r2-docflow", label: "候选 A（推荐）：分章文档块流 + 停靠灵感池", input: {props: {mode: "docflow", poolOpen: true}}},
            {id: "r2-docflow-line", label: "候选 A · 单线视角（长跨度间隔带 + 直接编辑）", input: {props: {mode: "docflow", initialLine: "官方的腐败", poolOpen: false}}},
            {id: "r2-master-detail", label: "候选 B：左章线骨架 + 右常驻编辑器", input: {props: {mode: "master-detail", selectedBeatId: "c4-1"}}},
            {id: "r2-matrix", label: "候选 C：章节 × 剧情线矩阵画板 + 右侧细编栏", input: {props: {mode: "matrix", matrixInspectorId: "c4-1"}}},
        ],
        load: async () => (await import("./StoryOutlineR2DraftFixture.vue")).default as never,
    }),
    defineLabFixture<typeof StoryWorkshopDraft>({
        component: "StoryWorkshopDraft",
        scenes: [
            {id: "r3-write-chapter", label: "模式 1 写章编排：左承载树 + 中本章纸面 + 右局部因果", input: {props: {initialMode: "chapter", initialChapterId: "ch-4", initialSelectedBeatId: "c4-1", showLocalCausal: true}}},
            {id: "r3-attach-unlinked", label: "写章顺手收编：「未接因」锚定搜前因 / 一键标日常", input: {props: {initialMode: "chapter", initialChapterId: "ch-4", initialSelectedBeatId: "c4-3", openAttachFor: "c4-3", showLocalCausal: true}}},
            {id: "r3-causal-outline", label: "模式 2 因果梳理（大纲树）：左待收编 + 缩进引导 + 双因汇合 + 倒置修复", input: {props: {initialMode: "causal", initialCausalView: "outline", initialDrawer: "inbox", initialSelectedBeatId: "c4-1", simulateInversion: true, openFixFor: "c4-2"}}},
            {id: "r3-causal-canvas", label: "模式 2 因果梳理（连线画布）：纸片节点 + 贝塞尔主/汇合/倒置线", input: {props: {initialMode: "causal", initialCausalView: "canvas", initialDrawer: "inbox", initialSelectedBeatId: "c4-1", simulateInversion: true}}},
        ],
        load: async () => (await import("./StoryWorkshopDraftFixture.vue")).default as never,
    }),
    defineLabFixture<typeof CharacterPlotDraft>({
        component: "CharacterPlotDraft",
        scenes: [
            {id: "r1-goals-inline", label: "人物首页（候选 A：目标嵌进人物首页，4 个核心分页）", input: {props: {initialTab: "person", goalsPlace: "inline"}}},
            {id: "r1-goals-tab", label: "目标独立分页（候选 B：5 个核心分页）", input: {props: {initialTab: "goals", goalsPlace: "tab"}}},
            {id: "r1-relations", label: "合并后的「关系」（原关系 + 态度，共轨对齐）", input: {props: {initialTab: "relations", goalsPlace: "inline"}}},
            {id: "r1-knowing", label: "清理后的「知道什么」（去裸字段重复 + 就地编辑浮层）", input: {props: {initialTab: "knowing", goalsPlace: "inline", openKnowingId: "k1"}}},
            {id: "r1-timeline", label: "合并后的「经历」（合入情节 + 一键补前史）", input: {props: {initialTab: "timeline", goalsPlace: "inline"}}},
        ],
        load: async () => (await import("./CharacterPlotDraftFixture.vue")).default as never,
    }),
    defineLabFixture<typeof PlotTablesEditDraft>({
        component: "PlotTablesEditDraft",
        scenes: [
            {id: "r1-ledger", label: "伏笔账本：统一口径、等高对齐 + 行尾加节点浮层", input: {props: {table: "ledger", openTarget: "f1"}}},
            {id: "r1-secrets", label: "谁知道什么：点击格子浮出就地编辑卡", input: {props: {table: "secrets", openTarget: "s2:星瑾"}}},
            {id: "r1-decisions", label: "待定与约束：两段式极简清单", input: {props: {table: "decisions"}}},
        ],
        load: async () => (await import("./PlotTablesEditDraftFixture.vue")).default as never,
    }),
];
