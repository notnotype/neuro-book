/**
 * 因果网图与章节编排的场景登记（docs/specs/plot/causal-net.md、chapter-arrange.md、beat-editor.md）。整张视图、页面与要派生数据的
 * 零件从样本算（`beat-sample.ts`、`beat-parts.ts`），只收现成文字的小零件在这里直接写它们的数据。界面文字目前只有中文，除了页面
 * 的读取状态（走文案目录）不另登记英文场景。
 */
import {h} from "vue";
import type {Component} from "vue";

import {defineLabFixture, defineSubjectFixture} from "nbook/plugins/lab/web/scene-kit";
import type {LabFixture, LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";

import type ArrangeIsland from "../components/beats/ArrangeIsland.vue";
import type ArrangeRhythm from "../components/beats/ArrangeRhythm.vue";
import type ArrangeStrands from "../components/beats/ArrangeStrands.vue";
import type CausalHubPage from "../components/beats/CausalHubPage.vue";
import type CausalNetPage from "../components/beats/CausalNetPage.vue";
import type ChapterArrangePage from "../components/beats/ChapterArrangePage.vue";
import type ChapterBrief from "../components/beats/ChapterBrief.vue";
import type ChapterBriefCard from "../components/beats/ChapterBriefCard.vue";
import type ChapterCardView from "../components/beats/ChapterCardView.vue";
import type ChapterCheatView from "../components/beats/ChapterCheatView.vue";
import type ChapterCheck from "../components/beats/ChapterCheck.vue";
import type ChapterDraftClash from "../components/beats/ChapterDraftClash.vue";
import type ChapterDraftDock from "../components/beats/ChapterDraftDock.vue";
import type ChapterDraftLeaf from "../components/beats/ChapterDraftLeaf.vue";
import type ChapterDraftView from "../components/beats/ChapterDraftView.vue";
import type ChapterFirstGuide from "../components/beats/ChapterFirstGuide.vue";
import type ChapterItemList from "../components/beats/ChapterItemList.vue";
import type ChapterItemRow from "../components/beats/ChapterItemRow.vue";
import type ChapterLoop from "../components/beats/ChapterLoop.vue";
import type ChapterLoopRow from "../components/beats/ChapterLoopRow.vue";
import type ChapterMetaStrip from "../components/beats/ChapterMetaStrip.vue";
import type ChapterNoteSlip from "../components/beats/ChapterNoteSlip.vue";
import type ChapterNotes from "../components/beats/ChapterNotes.vue";
import type ChapterOutlinePane from "../components/beats/ChapterOutlinePane.vue";
import type ChapterPeoplePane from "../components/beats/ChapterPeoplePane.vue";
import type ChapterSeedsPane from "../components/beats/ChapterSeedsPane.vue";
import type ChapterSheetHead from "../components/beats/ChapterSheetHead.vue";
import type RelationMap from "../components/beats/RelationMap.vue";
import type StoryBeatArrange from "../components/beats/StoryBeatArrange.vue";
import type StoryBeatArrangeCard from "../components/beats/StoryBeatArrangeCard.vue";
import type StoryBeatArrangeDock from "../components/beats/StoryBeatArrangeDock.vue";
import type StoryBeatArrangeHLanes from "../components/beats/StoryBeatArrangeHLanes.vue";
import type StoryBeatArrangePovEdit from "../components/beats/StoryBeatArrangePovEdit.vue";
import type StoryBeatArrangeRailGutter from "../components/beats/StoryBeatArrangeRailGutter.vue";
import type StoryBeatArrangeSide from "../components/beats/StoryBeatArrangeSide.vue";
import type StoryBeatArrangeThreadOverlay from "../components/beats/StoryBeatArrangeThreadOverlay.vue";
import type StoryBeatNet from "../components/beats/StoryBeatNet.vue";
import type StoryBeatNetCard from "../components/beats/StoryBeatNetCard.vue";
import type StoryBeatNetEdit from "../components/beats/StoryBeatNetEdit.vue";
import type StoryBeatNetFind from "../components/beats/StoryBeatNetFind.vue";
import type StoryBeatNetInline from "../components/beats/StoryBeatNetInline.vue";
import type StoryBeatNetLegend from "../components/beats/StoryBeatNetLegend.vue";
import type StoryBeatNetPeek from "../components/beats/StoryBeatNetPeek.vue";
import type StoryBeatNetRail from "../components/beats/StoryBeatNetRail.vue";
import type StoryBeatNetRefNode from "../components/beats/StoryBeatNetRefNode.vue";
import type StoryBeatNetSceneCard from "../components/beats/StoryBeatNetSceneCard.vue";
import type StoryBeatNetSide from "../components/beats/StoryBeatNetSide.vue";
import type {CheckRow} from "../components/beats/StoryBeatNetSide.vue";
import type StoryBeatNetTimeField from "../components/beats/StoryBeatNetTimeField.vue";
import type {Beat} from "../beats/story-beat-model";
import type {PlotText} from "../text";
import {sampleAxis, sampleStrands} from "./arrange-sample";
import type {BeatPartOf} from "./beat-fixtures";
import {SAMPLE_BRIEF_VIEW, SAMPLE_OUTLINE, SAMPLE_REPORT} from "./loop-sample";
import {BEAT_PANEL, CHECKS, NO_RESULTS, OUTLINE, QUICK_RESULTS, RESULTS} from "./net-side-sample";

const HUE = {case: "oklch(0.51 0.12 252)", old: "oklch(0.53 0.12 352)", tide: "oklch(0.51 0.11 162)"} as const;
const TAG = {
    case: {id: "l-case", name: "失踪案", hue: HUE.case},
    old: {id: "l-old", name: "旧情", hue: HUE.old},
    tide: {id: "l-tide", name: "潮汐图", hue: HUE.tide},
} as const;

/** 列表组件是泛型的，取不到实例类型：这里按“检查”一页的行登记。 */
type CheckList = abstract new () => {$props: {rows: readonly CheckRow[]; activeKey: string | null; label: string; overscan?: number}; $slots: Record<never, never>};

const side = {open: true, tab: "results" as const, drawer: false, width: 340, drawerH: 320, results: RESULTS, outline: OUTLINE, checks: CHECKS, beat: BEAT_PANEL, checkTotal: CHECKS.total};
const lanes = {
    hasAnyTier1: true, sel: null, selectedChapterId: null, kbdMode: false, canvasTabStop: null, dragActive: false, dragTargetChapterId: null, dragTargetPovId: null,
    renaming: null, lanesExpandedAll: false, activePovFocusId: null, pinnedPovId: null, editingPovId: null, threadHue: null,
};
const card = {selectedKind: null, selectedId: null, tabStopKind: null, tabStopId: null, untoldExpanded: false};
const pool = {currentChapterShort: "第 4 章", selectedId: null, dropping: false, over: false, lifted: null};
const pov = {open: true, peopleOptions: ["沈砚", "陆停", "老周", "阿芜"], placeOptions: ["旧码头", "钟楼", "档案馆"]};
const edit = {open: true, pickAt: null};
const loopRow = {label: "章节体检", status: "2 项待处理", tone: "warning", busy: false, expandable: true} as const;
const brief = {view: null, outdated: false, busy: false, failure: null};
const note = {id: "n1", text: "这段别写吵架，声音压平才更扎人。", origin: null, kept: null};
const noteDraft = {key: "n1", chapter: "2", on: {kind: "chapter" as const}, edit: {id: "n1", seen: note.text}, text: note.text};
const briefModel = {outline: SAMPLE_OUTLINE, targetWords: 3000, open: false};
const check = {phase: "none", report: null, failure: null, cancelling: false} as const;

type CardRuntime = "card" | "decor" | "rowDecors" | "indexInChapter" | "holeIds" | "liftedIds" | "recentIds" | "prevLink" | "nextLink" | "sceneUntold";
type LanesRuntime = "idx" | "data" | "decor" | "lanes" | "lifecycles" | "continuations" | "sceneUntoldMap" | "expandedUntoldCards" | "chapterCounts" | "holeIds" | "liftedIds" | "recentIds" | "expandedCards" | "collapsedCards" | "threadCardKeys" | "scrollX" | "scrollY" | "viewW" | "viewH" | "pendingChapterOps";
/** 泳道的事件签名太多，Vue 推不出逐个的监听键，只给一条笼统的 `on…`；换成唯一用得上的那条，`renameText` 才归到 `model` 层。 */
type LanesPart = BeatPartOf<typeof StoryBeatArrangeHLanes, LanesRuntime | `on${string}`> extends abstract new () => {$props: infer P; $slots: infer S}
    ? abstract new () => {$props: P & {"onUpdate:renameText"?: (text: string) => void}; $slots: S}
    : never;
type EditRuntime = "data" | "dock" | "width" | "maxHeight" | "parse" | "preview" | "tellings" | "perspectives" | "fieldErrors";

/** 登记里的讲述卡场景画哪一条讲述所在的卡；没列的画码头那一场。 */
const CARD_TELLING: Readonly<Record<string, string>> = {flashback: "b-box-t1", untold: "b-confess-t1", retold: "b-chart-t2", outline: "b-salt-t1", thread: "b-warn-t1"};
/** 窄槽场景画第 3 章的第几张卡。 */
const GUTTER_CHAPTER = {id: "c3", order: 3} as const;

type ChapterParts = typeof import("./chapter-plot-parts").chapterPlotParts;
/** “本章剧情”的零件：运行期属性从样本算，场景只登记能改的那些。宽度同右岛里的内容区。 */
async function chapterPart(component: Component, runtime: (parts: ChapterParts, text: PlotText, scene: string) => Record<string, unknown>, events: readonly string[]): Promise<Component> {
    const [{partFixture}, {chapterPlotParts}] = await Promise.all([import("./beat-fixtures"), import("./chapter-plot-parts")]);
    return partFixture(component, {events, class: "max-w-[340px]", runtime: (scene, text) => runtime(chapterPlotParts, text, scene)});
}

export const beatFixtures: LabFixture[] = [
    defineLabFixture<BeatPartOf<typeof CausalNetPage, "reads" | "beatsStore" | "openArrange">>({
        component: "CausalNetPage",
        scenes: (() => {
            const input = {props: {state: {worldId: "", direction: "auto" as const}}};
            return [
                {id: "ready", label: "读到了：整张因果网", input},
                {id: "no-project", label: "窗口没打开作品", input},
                {id: "loading", label: "还在读", input},
                {id: "failed", label: "第一次就读不到：原因与重试", input},
                {id: "stale", label: "再读失败：留着上一次的图，顶上一条横幅", input},
                {id: "read-only", label: "别的窗口占着：只读与原因", input},
                {id: "offline", label: "断线：只读", input},
                {id: "failed-english", label: "读不到、英文界面", input},
            ];
        })(),
        load: async () => (await import("./beat-fixtures")).pageFixture((await import("../components/beats/CausalNetPage.vue")).default, "openArrange"),
    }),
    defineLabFixture<BeatPartOf<typeof CausalHubPage, "reads" | "client" | "beatsStore" | "state" | "hub" | "open" | "openArrange" | "timeline">>({
        component: "CausalHubPage",
        noInput: "各页签的状态由枢纽自己建，读取与共享 store 由夹具给；场景只决定停在哪个页签",
        scenes: [
            {id: "net", label: "因果网"},
            {id: "ledger", label: "伏笔轴"},
            {id: "secrets", label: "知情表"},
            {id: "goals", label: "目标表"},
            {id: "timeline", label: "时间轴"},
            {id: "outside", label: "不在因果景里：只有网图，没有页签"},
            {id: "secrets-english", label: "英文界面"},
        ],
        load: async () => (await import("./CausalHubFixture.vue")).default,
    }),
    defineLabFixture<BeatPartOf<typeof ChapterArrangePage, "reads" | "beatsStore">>({
        component: "ChapterArrangePage",
        scenes: (() => {
            const input = {props: {state: {direction: "auto" as const, layout: "single" as const, sideOpen: null}}};
            return [
                {id: "ready", label: "读到了：整本书的编排", input},
                {id: "no-project", label: "窗口没打开作品", input},
                {id: "loading", label: "还在读", input},
                {id: "failed", label: "第一次就读不到：原因与重试", input},
                {id: "stale", label: "再读失败：留着上一次的编排，顶上一条横幅", input},
                {id: "read-only", label: "别的窗口占着：只读与原因", input},
                {id: "offline", label: "断线：只读", input},
                {id: "failed-english", label: "读不到、英文界面", input},
                {id: "scene", label: "编排景：跨章伏笔贴画布底边", input},
                {id: "ide", label: "IDE：跨章伏笔贴章列上边，底部不留条", input},
                {id: "ide-english", label: "IDE、英文界面", input},
            ];
        })(),
        load: async () => {
            const page = (await import("./beat-fixtures")).pageFixture((await import("../components/beats/ChapterArrangePage.vue")).default);
            const wired = (await import("./ChapterArrangeFixture.vue")).default;
            return (props: LabFixtureProps) => h(/^(?:scene|ide)/u.test(props.scene) ? wired : page, props);
        },
    }),
    defineLabFixture<BeatPartOf<typeof StoryBeatNet, "store">>({
        component: "StoryBeatNet",
        scenes: [
            {id: "horizontal", label: "横向：一场戏是一列里的竖排块", input: {props: {initialDirection: "horizontal"}}},
            {id: "vertical", label: "纵向", input: {props: {initialDirection: "vertical"}}},
            {id: "selected", label: "选中一拍：上下游亮着，“这一拍”开着", input: {props: {initialDirection: "horizontal", initialSelectedId: "b-chart", initialSide: "beat"}}},
            {id: "find", label: "查找“沈砚”：命中标出，结果页签开着", input: {props: {initialDirection: "horizontal", initialFind: {chips: [{kind: "person", id: "沈砚"}], mode: "mark"}}}},
            {id: "checks", label: "检查页签：时间打架、写了没下文、没排先后", input: {props: {initialDirection: "horizontal", initialSide: "checks"}}},
            {id: "outline", label: "大纲页签", input: {props: {initialDirection: "horizontal", initialSide: "outline"}}},
            {id: "rewind", label: "回溯出来的世界线：切口之前是共同的过去", input: {props: {initialWorld: "line-rewind", initialDirection: "horizontal"}}},
            {id: "read-only", label: "只读", input: {props: {initialDirection: "horizontal", readonly: true, readonlyReason: "别的窗口正在改这个世界"}}},
            {id: "empty", label: "这条线还没有拍：建第一拍", input: {props: {initialDirection: "horizontal"}}},
        ],
        load: async () => (await import("./beat-fixtures")).surfaceFixture((await import("../components/beats/StoryBeatNet.vue")).default, ["update:world", "update:direction", "open-arrange"]),
    }),
    defineLabFixture<BeatPartOf<typeof StoryBeatArrange, "store">>({
        component: "StoryBeatArrange",
        scenes: [
            {id: "horizontal", label: "横向：一章一列，侧栏是还没讲的拍与视角", input: {props: {initialDirection: "horizontal", initialSideOpen: true}, model: {}}},
            {id: "vertical", label: "纵向，视角线开着", input: {props: {initialDirection: "vertical", initialShowPovLine: true}, model: {}}},
            {id: "lanes", label: "多视角：一个视角一道", input: {props: {initialDirection: "horizontal", initialLayout: "lanes", initialLanesExpanded: true}, model: {}}},
            {id: "thread", label: "按标签“旧情”穿线", input: {props: {initialDirection: "horizontal", initialThreadTag: "l-old"}, model: {}}},
            {id: "selected", label: "选中一段：底部的因果浮条", input: {props: {initialDirection: "horizontal", initialSelected: "b-fire-t1"}, model: {}}},
            {id: "read-only", label: "只读", input: {props: {initialDirection: "horizontal", readonly: true, readonlyReason: "别的窗口正在改这个世界"}, model: {}}},
            {id: "empty", label: "还没有章", input: {props: {initialDirection: "horizontal"}, model: {}}},
        ],
        load: async () => (await import("./beat-fixtures")).surfaceFixture((await import("../components/beats/StoryBeatArrange.vue")).default, ["update:direction", "update:layout", "update:side-open"]),
    }),

    defineLabFixture<BeatPartOf<typeof ArrangeRhythm, "words" | "beats" | "written" | "nodes">>({
        component: "ArrangeRhythm",
        scenes: [
            {id: "sample", label: "写到第 42 章：有长有短、一章没读到、后面还没写", input: {props: {axis: sampleAxis(39, 1280), now: "ch-42"}}},
            {id: "dense", label: "一章里拍很多：改写数", input: {props: {axis: sampleAxis(1, 1280), now: null}}},
            {id: "sample-english", label: "英文界面", input: {props: {axis: sampleAxis(39, 1280), now: "ch-42"}}},
        ],
        load: async () => (await import("./ArrangeRhythmFixture.vue")).default,
    }),
    defineLabFixture<BeatPartOf<typeof ArrangeStrands, "status" | "chapters" | "nameOf">>({
        component: "ArrangeStrands",
        scenes: [
            {id: "coaxial", label: "卷内同轴：停在第 39 章，两头有看不见的珠子", input: {props: {...sampleStrands(), axis: sampleAxis(39, 1280)}, model: {scale: "coaxial", open: true}}},
            {id: "edge", label: "写到的章在右边视野外：朱砂章签停在边上", input: {props: {...sampleStrands(), axis: sampleAxis(12, 1280)}, model: {scale: "coaxial", open: true}}},
            {id: "book", label: "全书压缩", input: {props: {...sampleStrands(), axis: sampleAxis(39, 1280)}, model: {scale: "book", open: true}}},
            {id: "vertical", label: "画布纵排：只有全书压缩", input: {props: {...sampleStrands(), axis: sampleAxis(1, 560, false)}, model: {scale: "coaxial", open: true}}},
            {id: "dragged", label: "作者拖矮到两行", input: {props: {...sampleStrands(), axis: sampleAxis(39, 1280)}, model: {scale: "coaxial", open: true, rowsShown: 2}}},
            {id: "folded", label: "收起剩标题条", input: {props: {...sampleStrands(), axis: sampleAxis(39, 1280)}, model: {scale: "coaxial", open: false}}},
            {id: "empty", label: "还没有伏笔：展不开，也不能写", input: {props: {...sampleStrands(), lanes: [], axis: sampleAxis(1, 1280), blockedReason: "别的窗口正在改这个世界"}, model: {scale: "coaxial", open: true}}},
            {id: "book-english", label: "英文界面", input: {props: {...sampleStrands(), axis: sampleAxis(39, 1280)}, model: {scale: "book", open: true}}},
        ],
        load: async () => (await import("./ArrangeStrandsFixture.vue")).default,
    }),
    defineLabFixture<BeatPartOf<typeof ArrangeIsland, "island" | "headSlots">>({
        component: "ArrangeIsland",
        noInput: "停在哪一页与页签上的数由右岛的调度给，不是 JSON 输入",
        scenes: [
            {id: "pool", label: "停在未讲拍"},
            {id: "closed", label: "编排页关着：页签上没有数"},
            {id: "pool-english", label: "英文界面"},
        ],
        load: async () => (await import("./ArrangeIslandFixture.vue")).default,
    }),
    defineLabFixture<BeatPartOf<typeof ChapterCheatView, "reads" | "client" | "beatsStore" | "activeDocument" | "visibleChapters" | "headSlots" | "follow" | "draftPlace" | "places" | "firstChapter" | "writing" | "onOpenModels" | "initialState" | "canonSource">>({
        component: "ChapterCheatView",
        noInput: "内容全部来自共享 store 与世界的读取",
        scenes: [
            {id: "writing", label: "写作景整景：目录、稿纸与本章剧情（《星瑕》第 87 章）"},
            {id: "prose-none", label: "稿子：还没写过，从“写正文”“交代”开始"},
            {id: "prose-writing", label: "稿子：正在写第 2 版"},
            {id: "prose-polishing", label: "稿子：初稿写完，正在润"},
            {id: "prose-cut", label: "稿子：写到一半停下"},
            {id: "prose-review", label: "稿子：写好两版"},
            {id: "prose-many", label: "稿子：八版"},
            {id: "prose-used", label: "稿子：用着第 1 版，能换成别的"},
            {id: "prose-edited", label: "稿子：在用的那版手改过，换版先问"},
            {id: "prose-whole", label: "稿子：会换掉整章，先问"},
            {id: "prose-missing", label: "稿子：找不到原来那段，先问"},
            {id: "prose-withheld", label: "稿子：交代碰到保密的事"},
            {id: "prose-fail-first", label: "稿子：第一版没写出来"},
            {id: "prose-fail-keep", label: "稿子：新的一版没写出来"},
            {id: "prose-no-model", label: "稿子：没接模型"},
            {id: "prose-used-narrow", label: "稿子：右岛最窄"},
            {id: "prose-used-english", label: "稿子：英文界面"},
            {id: "story", label: "第 87 章：节拍"},
            {id: "story-draft", label: "第 87 章：粗纲"},
            {id: "story-outline", label: "第 87 章：细纲"},
            {id: "story-two", label: "第 87 章：分屏开着两章，卡头写章名"},
            {id: "story-split", label: "第 87 章：粗纲单独摆在下面"},
            {id: "story-foreshadow", label: "第 87 章：伏笔"},
            {id: "story-people", label: "第 87 章：人物"},
            {id: "first", label: "第一次写：空章与指引"},
            {id: "sample", label: "第 1 章的节拍，读不到粗纲"},
            {id: "pick", label: "一章都没打开过：列前几章，点了就打开"},
            {id: "loading", label: "读取中"},
            {id: "failed", label: "读不出来，可以重试"},
            {id: "sample-english", label: "英文界面"},
        ],
        load: async () => (await import("./ChapterCheatViewFixture.vue")).default,
    }),
    defineLabFixture<typeof ChapterSheetHead>({
        component: "ChapterSheetHead",
        scenes: [
            {id: "plain", label: "页名与条数", input: {props: {heading: "节拍", count: "4 条 · 已写 2"}}},
            {id: "named", label: "分屏开着两章，写着是哪一章", input: {props: {heading: "细纲", chapter: "87 雨夜钟楼与旧账本，以及没有署名的那封信", count: "2 场 · 4 条", dragHint: "拖出去单独摆"}}},
            {id: "empty-english", label: "没有条数，英文界面", input: {props: {heading: "Rough outline", chapter: "Chapter 88"}}},
        ],
        load: async () => chapterPart((await import("../components/beats/ChapterSheetHead.vue")).default, () => ({}), []),
    }),
    defineLabFixture<typeof ChapterFirstGuide>({
        component: "ChapterFirstGuide",
        scenes: [
            {id: "rough", label: "粗纲还空着", input: {props: {at: "rough"}}},
            {id: "drafted", label: "粗纲写了字", input: {props: {at: "drafted"}}},
            {id: "beats", label: "节拍页还空着", input: {props: {at: "beats"}}},
            {id: "outline", label: "细纲页", input: {props: {at: "outline"}}},
            {id: "people-english", label: "人物页，英文界面", input: {props: {at: "people"}}},
        ],
        load: async () => chapterPart((await import("../components/beats/ChapterFirstGuide.vue")).default, () => ({}), ["go"]),
    }),
    defineLabFixture<BeatPartOf<typeof ChapterOutlinePane, "outline" | "nameOf" | "people" | "items" | "avoid" | "lit" | "notes" | "cards" | "blocked">>({
        component: "ChapterOutlinePane",
        noInput: "细纲由服务从节拍算，场景用《星瑕》第 87 章的样本",
        scenes: [
            {id: "sample", label: "一场戏加没归场的一条"},
            {id: "touched", label: "刚改过的一条亮着"},
            {id: "notes", label: "作者注释：一拍、一场、整章，与没处挂的"},
            {id: "notes-writing", label: "正在写整章的注释"},
            {id: "notes-clash", label: "同一条注释在别处也改了"},
            {id: "sample-english", label: "英文界面"},
        ],
        load: async () => chapterPart((await import("../components/beats/ChapterOutlinePane.vue")).default, (parts, text, scene) => parts.outline(text, scene), ["open-beat"]),
    }),
    defineLabFixture<BeatPartOf<typeof ChapterNotes, "cards" | "fresh" | "notes" | "at">>({
        component: "ChapterNotes",
        scenes: [
            {id: "notes", label: "两条：整章的、没处挂的", input: {props: {blocked: null}}},
            {id: "notes-writing", label: "下面正在写一条", input: {props: {blocked: null}}},
        ],
        load: async () => chapterPart((await import("../components/beats/ChapterNotes.vue")).default, (parts, text, scene) => parts.notes(text, scene), []),
    }),
    defineLabFixture<typeof ChapterNoteSlip>({
        component: "ChapterNoteSlip",
        scenes: [
            {id: "plain", label: "一条注释", input: {props: {card: note}}},
            {id: "kept", label: "不发给写手，写到的词画着线", input: {props: {card: {...note, text: "背后对策委员会软禁的事这里绝不点破。", kept: {why: "写到了这一章不能给写手的：对策委员会", words: ["对策委员会"]}}}}},
            {id: "unplaced", label: "挂的节拍删了", input: {props: {card: {...note, origin: "原来记在“星瑾以为哥哥那几年是不想回家” · 节拍删掉了", kept: {why: "它没有地方可挂了", words: []}}}}},
            {id: "writing", label: "正在写整章的", input: {props: {card: null, whole: true, draft: {...noteDraft, edit: null, text: ""}}}},
            {id: "editing", label: "正在改", input: {props: {card: note, draft: {...noteDraft, text: "收尾带一眼蛋糕"}}}},
            {id: "failed", label: "没存上", input: {props: {card: note, draft: {...noteDraft, text: "收尾带一眼蛋糕"}, failure: "世界服务还没启动"}}},
            {id: "clash", label: "别处也改了", input: {props: {card: note, draft: {...noteDraft, text: "收尾带一眼蛋糕", theirs: "收尾留白"}, failure: "这条注释刚在别处改过"}}},
            {id: "writing-english", label: "英文界面", input: {props: {card: null, whole: true, draft: {...noteDraft, edit: null, text: ""}}}},
        ],
        load: async () => (await import("./beat-fixtures")).partFixture((await import("../components/beats/ChapterNoteSlip.vue")).default, {events: ["edit", "remove", "typing", "save", "cancel"], class: "cp-scope max-w-[340px]"}),
    }),
    defineLabFixture<BeatPartOf<typeof ChapterItemRow, "item" | "names" | "people" | "patches" | "chapterLabel" | "menu">>({
        component: "ChapterItemRow",
        scenes: [
            {id: "planned", label: "还没写：在场、伏笔、保密的事", input: {props: {expanded: false, editing: null}}},
            {id: "expanded", label: "点开", input: {props: {expanded: true, editing: null, quote: "小瓶滚下去，露出刻痕"}}},
            {id: "editing", label: "正在原处改", input: {props: {expanded: false, editing: "小瓶滑落石阶"}}},
            {id: "expanded-english", label: "英文界面", input: {props: {expanded: true, editing: null}}},
        ],
        load: async () => chapterPart((await import("../components/beats/ChapterItemRow.vue")).default, (parts, text) => parts.row(text), ["toggle", "menu", "save", "cancel", "open-person", "open-mark"]),
    }),
    defineLabFixture<BeatPartOf<typeof ChapterItemList, "items" | "names" | "people" | "patches" | "quotes" | "chapterLabel">>({
        component: "ChapterItemList",
        scenes: [
            {id: "sample", label: "写了、没写、找不到了", input: {props: {expanded: null}, model: {adding: ""}}},
            {id: "expanded", label: "点开第二条", input: {props: {expanded: "x-filter"}, model: {adding: ""}}},
            {id: "spotlight", label: "只亮星瑕在场的几条", input: {props: {expanded: null, spotlight: "xia"}, model: {adding: ""}}},
            {id: "blocked", label: "不能改", input: {props: {expanded: null, blocked: "别的窗口正在改这个世界"}, model: {adding: ""}}},
            {id: "add-failed", label: "记一条没记上", input: {model: {adding: "钟停在十一点五十九分"}, props: {expanded: null, addFailure: "世界服务还没启动"}}},
            {id: "sample-english", label: "英文界面", input: {props: {expanded: null}, model: {adding: ""}}},
        ],
        load: async () => chapterPart((await import("../components/beats/ChapterItemList.vue")).default, (parts, text) => parts.list(text), ["toggle", "action", "save", "cancel-edit", "reorder", "open-person", "open-mark", "add"]),
    }),
    defineLabFixture<BeatPartOf<typeof ChapterDraftLeaf, "names" | "people">>({
        component: "ChapterDraftLeaf",
        scenes: [
            {id: "sample", label: "写着，认出几个名字", input: {props: {}, model: {modelValue: "雨夜，星瑾自己上了旧钟楼，翻出那本旧账本。\n星瑕赶过去拦。"}}},
            {id: "empty", label: "还没写", input: {props: {}, model: {modelValue: ""}}},
            {id: "disabled", label: "不能写", input: {props: {disabled: true}, model: {modelValue: "雨夜，星瑾自己上了旧钟楼。"}}},
            {id: "sample-english", label: "英文界面", input: {props: {}, model: {modelValue: "雨夜，星瑾自己上了旧钟楼。"}}},
        ],
        load: async () => chapterPart((await import("../components/beats/ChapterDraftLeaf.vue")).default, (parts) => parts.draft(), ["open-name", "blur"]),
    }),
    defineLabFixture<BeatPartOf<typeof ChapterCardView, "card" | "reads" | "client" | "beatsStore" | "activeDocument" | "places" | "firstChapter">>({
        component: "ChapterCardView",
        noInput: "看哪一章与内容来自共享 store 与读取；场景各给一张卡，和面板摆在一起",
        scenes: [
            {id: "beats", label: "节拍单独摆着"},
            {id: "outline", label: "细纲"},
            {id: "relations", label: "人物关系"},
            {id: "knowing", label: "谁知道什么"},
            {id: "present", label: "在场人物"},
            {id: "wants", label: "读者惦记"},
            {id: "seeds", label: "本章伏笔"},
            {id: "due", label: "到期与待定"},
            {id: "beats-english", label: "英文界面"},
        ],
        load: async () => (await import("./ChapterCardViewFixture.vue")).default,
    }),
    defineLabFixture<BeatPartOf<typeof ChapterDraftView, "reads" | "client" | "beatsStore" | "activeDocument" | "visibleChapters" | "place" | "headSlots" | "ownHead">>({
        component: "ChapterDraftView",
        noInput: "看哪一章与草稿来自共享 store 与读取；和“本章剧情”摆在一起的样子在 ChapterCheatView 的 story-split",
        scenes: [
            {id: "sample", label: "单独摆着（《星瑕》第 87 章）"},
            {id: "sample-english", label: "英文界面"},
        ],
        load: async () => (await import("./ChapterDraftViewFixture.vue")).default,
    }),
    defineLabFixture<BeatPartOf<typeof ChapterDraftDock, "drafts" | "chapterId" | "reason" | "hasBeats" | "split" | "blocked" | "outline" | "replied" | "counted" | "stepless" | "onOutline">>({
        component: "ChapterDraftDock",
        noInput: "样子由草稿的存储状态定，场景各给一种",
        scenes: [
            {id: "saved", label: "存好了"},
            {id: "failed", label: "没存上：写原因，能再存"},
            {id: "unreadable", label: "读不出来，能再读"},
            {id: "conflict", label: "别处也改过，还没选"},
            {id: "failed-english", label: "英文界面"},
        ],
        load: async () => chapterPart((await import("../components/beats/ChapterDraftDock.vue")).default, (parts, _, scene) => parts.dock(scene), []),
    }),
    defineLabFixture<BeatPartOf<typeof ChapterDraftClash, "mine" | "theirs">>({
        component: "ChapterDraftClash",
        noInput: "两份草稿由夹具给",
        scenes: [
            {id: "sample", label: "两边改的不一样"},
            {id: "sample-english", label: "英文界面"},
        ],
        load: async () => chapterPart((await import("../components/beats/ChapterDraftClash.vue")).default, (parts) => parts.clash(), ["keep"]),
    }),
    defineLabFixture<BeatPartOf<typeof ChapterMetaStrip, "saveAvoid">>({
        component: "ChapterMetaStrip",
        scenes: [
            {id: "filled", label: "填了", input: {props: {avoid: ["父母的事先别说破"]}, model: {open: false, roles: ["setup", "advance"], target: 3000}}},
            {id: "open", label: "正在填", input: {props: {avoid: ["父母的事先别说破"]}, model: {open: true, roles: ["setup"], target: 3000}}},
            {id: "open-english", label: "英文界面", input: {props: {avoid: []}, model: {open: true, roles: ["setup"], target: null}}},
        ],
        load: async () => chapterPart((await import("../components/beats/ChapterMetaStrip.vue")).default, (parts) => parts.meta(), []),
    }),
    defineLabFixture<BeatPartOf<typeof RelationMap, "people" | "relations">>({
        component: "RelationMap",
        scenes: [
            {id: "two", label: "两个人：左右各一个", input: {props: {person: null, pair: null}}},
            {id: "three", label: "三个人", input: {props: {person: null, pair: null}}},
            {id: "five", label: "五个人：线上的字只在选中时写", input: {props: {person: null, pair: null}}},
            {id: "person", label: "只看一个人", input: {props: {person: "xia", pair: null}}},
            {id: "three-english", label: "英文界面", input: {props: {person: null, pair: null}}},
        ],
        load: async () => chapterPart((await import("../components/beats/RelationMap.vue")).default, (parts, _, scene) => parts.map(scene === "five" ? 5 : scene === "two" ? 2 : 3), ["person", "pair"]),
    }),
    defineLabFixture<BeatPartOf<typeof ChapterPeoplePane, "data" | "people" | "present" | "itemsOf">>({
        component: "ChapterPeoplePane",
        scenes: [
            {id: "three", label: "三个人在场", input: {props: {phase: "ready"}, model: {actor: null, wholeBook: false}}},
            {id: "two", label: "两个人：写成字，不画图", input: {props: {phase: "ready"}, model: {actor: null, wholeBook: false}}},
            {id: "none", label: "没有人在场：列主要人物", input: {props: {phase: "ready"}, model: {actor: null, wholeBook: false}}},
            {id: "actor", label: "只看一个人", input: {props: {phase: "ready"}, model: {actor: "jin", wholeBook: false}}},
            {id: "three-english", label: "英文界面", input: {props: {phase: "ready"}, model: {actor: null, wholeBook: false}}},
        ],
        load: async () => chapterPart((await import("../components/beats/ChapterPeoplePane.vue")).default, (parts, _, scene) => parts.people(scene === "two" || scene === "none" ? scene : "three"), ["open-entry", "show-items"]),
    }),
    defineLabFixture<BeatPartOf<typeof ChapterSeedsPane, "data" | "saveWants" | "chapterNo" | "chapterTitle">>({
        component: "ChapterSeedsPane",
        scenes: [
            {id: "sample", label: "有伏笔、久未提起与保密红线", input: {props: {phase: "ready", decisions: [], wants: "账本缺的那一页写着谁的名字"}, model: {typed: null}}},
            {id: "empty", label: "都没有", input: {props: {phase: "ready", decisions: [], wants: ""}, model: {typed: null}}},
            {id: "sample-english", label: "英文界面", input: {props: {phase: "ready", decisions: [], wants: ""}, model: {typed: null}}},
            {id: "editing", label: "正在改读者惦记", input: {props: {phase: "ready", decisions: [], wants: "账本缺的那一页写着谁的名字"}, model: {typed: "账本缺的那一页"}}},
        ],
        load: async () => chapterPart((await import("../components/beats/ChapterSeedsPane.vue")).default, (parts, _, scene) => parts.seeds(scene === "empty"), ["open-ledger", "open-decisions"]),
    }),
    defineLabFixture<BeatPartOf<typeof ChapterLoop, "check" | "chapterId" | "onOpenModels">>({
        component: "ChapterLoop",
        noInput: "读取与远程调用由夹具按场景给，体检的样子在 ChapterCheck 的场景里改，上面那一块是 ChapterBriefCard",
        scenes: [
            {id: "none", label: "还没体检过"},
            {id: "findings", label: "体检过，有几项待处理"},
            {id: "stale", label: "正文改过：结果过期"},
            {id: "running", label: "别处在体检，可以取消"},
            {id: "no-model", label: "没有可用的模型"},
            {id: "failed", label: "读不出来"},
            {id: "none-english", label: "英文界面"},
        ],
        load: async () => (await import("./ChapterLoopFixture.vue")).default,
    }),
    defineLabFixture<BeatPartOf<typeof ChapterBriefCard, "state" | "beatText" | "active">>({
        component: "ChapterBriefCard",
        scenes: [
            {id: "none", label: "收着，点开就拼", input: {props: {mode: "card"}, model: {open: false}}},
            {id: "failed", label: "没拼成", input: {props: {mode: "card"}, model: {open: true}}},
        ],
        load: async () => (await import("./ChapterLoopFixture.vue")).default,
    }),
    defineSubjectFixture<typeof ChapterLoopRow>({
        component: "ChapterLoopRow",
        subject: () => import("../components/beats/ChapterLoopRow.vue"),
        class: "max-w-[300px]",
        slotPresets: {default: () => "展开的内容"},
        scenes: [
            {id: "closed", label: "收起", input: {props: loopRow, model: {open: false}, slots: {default: true}}},
            {id: "open", label: "展开", input: {props: loopRow, model: {open: true}, slots: {default: true}}},
            {id: "busy", label: "进行中，没有内容可展开", input: {props: {...loopRow, status: "正在体检，通常要几分钟", tone: "info", busy: true, expandable: false}, model: {open: false}}},
        ],
    }),
    defineLabFixture<typeof ChapterBrief>({
        component: "ChapterBrief",
        scenes: [
            {id: "peek", label: "收着：露出开头几行", input: {props: {...brief, view: SAMPLE_BRIEF_VIEW}, model: briefModel}},
            {id: "none", label: "还没拼好", input: {props: {...brief, busy: true}, model: briefModel}},
            {id: "ready", label: "拼好了，展开", input: {props: {...brief, view: SAMPLE_BRIEF_VIEW}, model: {...briefModel, open: true}}},
            {id: "outdated", label: "剧情改过", input: {props: {...brief, view: SAMPLE_BRIEF_VIEW, outdated: true}, model: {...briefModel, open: true}}},
            {id: "withheld", label: "有几条没给写手", input: {props: {...brief, view: {...SAMPLE_BRIEF_VIEW, withheld: ["n1", "n2"]}, withheldBeats: ["老周认出箱上的火漆"]}, model: {...briefModel, open: true}}},
            {id: "busy", label: "正在整理", input: {props: {...brief, busy: true}, model: {...briefModel, open: true}}},
            {id: "failed", label: "没拼成", input: {props: {...brief, failure: {code: "external-failed", detail: "世界服务还没启动"}}, model: {...briefModel, open: true}}},
            {id: "ready-english", label: "英文界面", input: {props: {...brief, view: SAMPLE_BRIEF_VIEW}, model: {...briefModel, open: true}}},
        ],
        load: async () => (await import("./beat-fixtures")).partFixture((await import("../components/beats/ChapterBrief.vue")).default, {events: ["generate"], class: "max-w-[300px]"}),
    }),
    defineLabFixture<typeof ChapterCheck>({
        component: "ChapterCheck",
        scenes: [
            {id: "loading", label: "读取中", input: {props: {...check, phase: "loading"}, model: {open: false}}},
            {id: "none", label: "还没有体检", input: {props: check, model: {open: false}}},
            {id: "running", label: "体检中", input: {props: {...check, phase: "running"}, model: {open: false}}},
            {id: "cancelling", label: "正在取消", input: {props: {...check, phase: "running", cancelling: true}, model: {open: false}}},
            {id: "findings", label: "每一类各有发现", input: {props: {...check, phase: "valid", report: SAMPLE_REPORT}, model: {open: true}}},
            {id: "passed", label: "体检通过", input: {props: {...check, phase: "valid", report: {...SAMPLE_REPORT, findings: []}}, model: {open: true}}},
            {id: "stale", label: "过期", input: {props: {...check, phase: "stale"}, model: {open: false}}},
            {id: "no-model", label: "没有可用的模型", input: {props: {...check, failure: {code: "plot-check-unavailable"}}, model: {open: false}}},
            {id: "failed", label: "模型没有答完，上一次的结果还在", input: {props: {...check, phase: "valid", report: SAMPLE_REPORT, failure: {code: "plot-check-failed"}}, model: {open: false}}},
            {id: "unread", label: "读不出来", input: {props: {...check, phase: "unread", failure: {code: "external-failed", detail: "世界服务还没启动"}}, model: {open: false}}},
            {id: "findings-english", label: "英文界面", input: {props: {...check, phase: "valid", report: SAMPLE_REPORT}, model: {open: true}}},
            {id: "no-model-english", label: "英文界面：没有可用的模型", input: {props: {...check, failure: {code: "plot-check-unavailable"}}, model: {open: false}}},
        ],
        load: async () => (await import("./beat-fixtures")).partFixture((await import("../components/beats/ChapterCheck.vue")).default, {events: ["run", "cancel", "openModels"], class: "max-w-[300px]"}),
    }),

    defineLabFixture<BeatPartOf<typeof StoryBeatArrangeCard, CardRuntime>>({
        component: "StoryBeatArrangeCard",
        scenes: [
            {id: "scene", label: "一场戏：三段都写了", input: {props: card}},
            {id: "row-selected", label: "选中其中一段", input: {props: {...card, selectedKind: "telling", selectedId: "b-case-t1"}}},
            {id: "card-selected", label: "选中整张卡，键盘焦点在它上面", input: {props: {...card, selectedKind: "card", selectedId: "b-fog-t1", kbdMode: true, tabStopKind: "card", tabStopId: "b-fog-t1"}}},
            {id: "flashback", label: "没归场的一段补叙，前面分场", input: {props: card}},
            {id: "outline", label: "细纲：还没写、日常", input: {props: card}},
            {id: "retold", label: "讲过两次的拍：写着另一次在哪", input: {props: card}},
            {id: "untold", label: "本场还有拍没讲，展开", input: {props: {...card, untoldExpanded: true}}},
            {id: "lane-collapsed", label: "多视角道里收起的卡头", input: {props: {...card, inLaneMode: true, collapsed: true, hidePov: true}}},
            {id: "thread", label: "穿线命中", input: {props: {...card, threadMatched: true, threadHue: HUE.old}}},
            {id: "dimmed", label: "视角聚焦时淡出", input: {props: {...card, povDimmed: true}}},
        ],
        load: async () => {
            const [{partFixture, cardRuntime}, {loadBeatParts}, subject] = await Promise.all([import("./beat-fixtures"), import("./beat-parts"), import("../components/beats/StoryBeatArrangeCard.vue")]);
            const parts = await loadBeatParts();
            return partFixture(subject.default, {
                class: "w-full",
                events: ["select-card", "select-row", "open-edit", "toggle-written", "toggle-break", "go-elsewhere", "jump-link", "toggle-untold", "tell-untold", "toggle-expand"],
                runtime: (scene) => cardRuntime(parts, CARD_TELLING[scene] ?? "b-fog-t1"),
            });
        },
    }),
    defineLabFixture<BeatPartOf<typeof StoryBeatArrangeDock, "dock">>({
        component: "StoryBeatArrangeDock",
        scenes: [
            {id: "both", label: "前因两条、后果两条", input: {props: {compact: false}}},
            {id: "compact", label: "窄的画布：分两行", input: {props: {compact: true}}},
            {id: "untold", label: "后果还没讲", input: {props: {compact: false}}},
            {id: "no-cause", label: "开端：没有前因", input: {props: {compact: false}}},
        ],
        load: async () => {
            const [{partFixture}, {loadBeatParts}, {buildCausalDock}, subject] = await Promise.all([import("./beat-fixtures"), import("./beat-parts"), import("../beats/story-beat-arrange-model"), import("../components/beats/StoryBeatArrangeDock.vue")]);
            const parts = await loadBeatParts();
            const beatOf = (scene: string): string => (scene === "untold" ? "b-confess" : scene === "no-cause" ? "b-fog" : "b-fire");
            return partFixture(subject.default, {positioned: true, events: ["jump", "edit", "close"], runtime: (scene) => ({dock: buildCausalDock(parts.idx, parts.data, beatOf(scene), null)})});
        },
    }),
    defineLabFixture<LanesPart>({
        component: "StoryBeatArrangeHLanes",
        scenes: [
            {id: "folded", label: "道里收成卡头", input: {props: lanes, model: {renameText: ""}}},
            {id: "expanded", label: "全部展开", input: {props: {...lanes, lanesExpandedAll: true}, model: {renameText: ""}}},
            {id: "selected", label: "选中一段与它那一章", input: {props: {...lanes, lanesExpandedAll: true, sel: {kind: "telling", id: "b-warn-t1"}, selectedChapterId: "c2"}, model: {renameText: ""}}},
            {id: "focus", label: "只看陆停那一道", input: {props: {...lanes, activePovFocusId: "p-lu", pinnedPovId: "p-lu"}, model: {renameText: ""}}},
            {id: "thread", label: "标签“旧情”的穿线亮着", input: {props: lanes, model: {renameText: ""}}},
            {id: "renaming", label: "正在改章名", input: {props: {...lanes, renaming: {kind: "chapter", id: "c1", fresh: false}}, model: {renameText: "雾里的船"}}},
        ],
        load: async () => {
            const [{lanesFixture}, {loadBeatParts}, subject] = await Promise.all([import("./beat-fixtures"), import("./beat-parts"), import("../components/beats/StoryBeatArrangeHLanes.vue")]);
            return lanesFixture(subject.default, await loadBeatParts(), ["select-chapter", "select-card", "select-row", "open-edit", "col-add", "add-chapter", "start-rename", "commit-rename", "toggle-break", "jump-link", "toggle-expand", "toggle-pin-pov", "edit-pov"]);
        },
    }),
    defineLabFixture<BeatPartOf<typeof StoryBeatArrangePovEdit, "width" | "maxHeight" | "idx" | "chapters">>({
        component: "StoryBeatArrangePovEdit",
        scenes: [
            {id: "new", label: "新建视角", input: {props: {...pov, povId: null}, model: {mergeOpen: false}}},
            {id: "edit", label: "改陆停这个视角", input: {props: {...pov, povId: "p-lu"}, model: {mergeOpen: false}}},
            {id: "save-failed", label: "没存上：重名", input: {props: {...pov, povId: null, saveError: "已经有一个叫“沈砚”的视角"}, model: {mergeOpen: false}}},
            {id: "delete-refused", label: "删不掉：还有段落用着，并进另一个视角", input: {props: {...pov, povId: "p-lu", deleteRefusal: "第 2 章等 4 段用着这个视角"}, model: {mergeOpen: true}}},
        ],
        load: async () => {
            const [{povEditFixture}, {loadBeatParts}, subject] = await Promise.all([import("./beat-fixtures"), import("./beat-parts"), import("../components/beats/StoryBeatArrangePovEdit.vue")]);
            return povEditFixture(subject.default, await loadBeatParts());
        },
    }),
    defineLabFixture<BeatPartOf<typeof StoryBeatArrangeRailGutter, "packing" | "lifecycles" | "cards" | "card" | "chapterOrder">>({
        component: "StoryBeatArrangeRailGutter",
        scenes: [
            {id: "card", label: "讲述卡旁：在自己视角的线上落一个点", input: {props: {mode: "card", cardIndex: 1, activeFocusPovId: null}}},
            {id: "card-selected", label: "那张卡选中了", input: {props: {mode: "card", cardIndex: 1, activeFocusPovId: null, isSelected: true}}},
            {id: "focus", label: "聚焦一个视角：别的线淡出", input: {props: {mode: "card", cardIndex: 1, activeFocusPovId: "p-lu"}}},
            {id: "gap", label: "两张卡之间", input: {props: {mode: "gap", cardIndex: 1, gapHeight: 24, activeFocusPovId: null}}},
            {id: "pass", label: "章头旁：线从上一章过来", input: {props: {mode: "pass", passPhase: "before", activeFocusPovId: null}}},
            {id: "fade", label: "最后一章章尾：淡出", input: {props: {mode: "pass", passPhase: "after", fadeBottom: true, activeFocusPovId: null}}},
        ],
        load: async () => {
            const [{partFixture}, {loadBeatParts}, subject] = await Promise.all([import("./beat-fixtures"), import("./beat-parts"), import("../components/beats/StoryBeatArrangeRailGutter.vue")]);
            const parts = await loadBeatParts();
            const cards = parts.data.cards.get(GUTTER_CHAPTER.id) ?? [];
            return partFixture(subject.default, {
                class: "min-h-24",
                events: ["hover-pov", "toggle-pov"],
                runtime: () => ({packing: parts.packing, lifecycles: parts.lifecycles, cards, card: cards[1], chapterOrder: GUTTER_CHAPTER.order}),
            });
        },
    }),
    defineLabFixture<BeatPartOf<typeof StoryBeatArrangeSide, "idx" | "untold" | "info" | "perspectives" | "recent">>({
        component: "StoryBeatArrangeSide",
        scenes: [
            {id: "sample", label: "还没讲的拍与视角", input: {props: pool}},
            {id: "selected", label: "选中一拍，正在改一个视角", input: {props: {...pool, selectedId: "b-date", editingPovId: "p-lu"}}},
            {id: "tags", label: "几个标签、没有标签与很长的一句话", input: {props: {...pool, selectedId: "b-seal"}}},
            {id: "dropping", label: "把讲过的段落拖回来", input: {props: {...pool, dropping: true, over: true}}},
            {id: "empty", label: "空书：两区都没有内容", input: {props: {...pool, currentChapterShort: null}}},
        ],
        load: async () => {
            const [{partFixture}, {loadBeatParts}, subject] = await Promise.all([import("./beat-fixtures"), import("./beat-parts"), import("../components/beats/StoryBeatArrangeSide.vue")]);
            const [parts, none] = await Promise.all([loadBeatParts(), loadBeatParts("empty")]);
            return partFixture(subject.default, {
                class: "h-full w-full",
                events: ["select", "open", "tell", "pick", "menu", "jump-pov", "new-pov", "edit-pov", "move-pov"],
                runtime: (scene) => {
                    const from = scene === "empty" ? none : parts;
                    const beat = (id: string, patch: Partial<Beat> = {}): Beat => ({...from.idx.beatById.get(id)!, ...patch});
                    const untold = scene === "tags"
                        ? [
                            beat("b-fog"),
                            beat("b-case", {tags: []}),
                            beat("b-seal", {text: "老周认出箱上的火漆，那是档案馆十二年前就该销毁的旧章，他却说自己从来没有见过"}),
                            beat("b-ledger", {tags: ["l-case", "l-old", "l-tide"]}),
                            beat("b-pass", {tags: [], text: "巡警收走了沈砚的通行证，也收走了她能合法走进档案馆的最后一个理由"}),
                            beat("b-child"),
                        ]
                        : from.data.untold;
                    return {idx: from.idx, untold, info: from.poolInfo, perspectives: from.povs, recent: new Set()};
                },
            });
        },
    }),
    defineLabFixture<BeatPartOf<typeof StoryBeatArrangeThreadOverlay, "thread" | "chapters" | "cardsByChapter" | "scrollEl" | "selectedCardKey" | "measureKey">>({
        component: "StoryBeatArrangeThreadOverlay",
        scenes: [
            {id: "vertical", label: "纵向：标签“旧情”的几张卡按阅读次序连起来", input: {props: {direction: "vertical", layout: "single", dockReservePx: 0}}},
            {id: "selected", label: "选中其中一张：它的因果线加深", input: {props: {direction: "vertical", layout: "single", dockReservePx: 0}}},
            {id: "lanes", label: "多视角泳道上", input: {props: {direction: "horizontal", layout: "lanes", dockReservePx: 0}}},
        ],
        load: async () => {
            const [{threadFixture}, {loadBeatParts}, subject] = await Promise.all([import("./beat-fixtures"), import("./beat-parts"), import("../components/beats/StoryBeatArrangeThreadOverlay.vue")]);
            return threadFixture(subject.default, await loadBeatParts());
        },
    }),

    defineLabFixture<typeof StoryBeatNetCard>({
        component: "StoryBeatNetCard",
        scenes: (() => {
            const base = {text: "巡警收走了沈砚的通行证", look: "written" as const, tags: [TAG.case], timeLabel: "第 4 天", people: "沈砚"};
            return [
                {id: "written", label: "写了的一拍", input: {props: base}},
                {id: "unwritten", label: "没写、没讲、两个标签", input: {props: {...base, text: "信里写着下一次停钟的日子", description: "日期被水洇过，只剩下半个字。", look: "unwritten", tags: [TAG.tide, TAG.old], tellNote: "未讲", timeLabel: null, people: "沈砚、陆停 等 3 人"}}},
                {id: "idea", label: "设想、没先后", input: {props: {...base, text: "阿芜就是当年走失的那个孩子", look: "idea", tags: [TAG.old], timeLabel: null, tellNote: "未讲", people: "阿芜", unplaced: true}}},
                {id: "opening", label: "开端", input: {props: {...base, text: "浓雾封港，渡轮晚了三个钟头", opening: true, timeLabel: "第 1 天"}}},
                {id: "problem", label: "时间打架、写了没下文", input: {props: {...base, problems: "写了没下文", timeConflict: true, warn: true}}},
                {id: "selected", label: "选中，键盘焦点在上面", input: {props: {...base, selected: true, kbd: true, tabStop: true, dragHandle: true}}},
                {id: "upstream", label: "上游第 2 层，亮着", input: {props: {...base, lit: true, layerMark: "↑2"}}},
                {id: "hit", label: "查找命中", input: {props: {...base, hit: true}}},
                {id: "maybe", label: "可能命中（时间只在范围里）", input: {props: {...base, hit: true, maybe: true, timeLabel: "十二年前的夏天", timeIsQuote: true}}},
                {id: "dimmed", label: "淡化其余时", input: {props: {...base, dimmed: true}}},
                {id: "actor", label: "演员视角：他此刻信错了", input: {props: {...base, actor: {degree: "misbelieves" as const, label: "信错了", title: "信的是谁写的：信错了，以为是父亲写的"}}}},
            ];
        })(),
        load: async () => {
            const [{partFixture}, {CARD}, subject] = await Promise.all([import("./beat-fixtures"), import("../beats/story-beat-graph"), import("../components/beats/StoryBeatNetCard.vue")]);
            return partFixture(subject.default, {size: CARD, events: ["click", "dblclick", "problem"]});
        },
    }),
    defineLabFixture<typeof StoryBeatNetSceneCard>({
        component: "StoryBeatNetSceneCard",
        scenes: (() => {
            const rows = [
                {beatId: "b-warn", text: "陆停劝沈砚别再查下去", look: "written" as const, tagHue: HUE.old, tagNames: "旧情", timeLabel: "第 2 天", tellNote: "", people: "沈砚、陆停"},
                {beatId: "b-clock", text: "钟楼的钟停在三点零七分", look: "written" as const, tagHue: HUE.tide, tagNames: "潮汐图", timeLabel: "第 2 天 3 点 7 分", tellNote: "", people: "沈砚、陆停", linkedNext: true},
                {beatId: "b-chart", text: "沈砚在钟面背后找到一张潮汐图", look: "written" as const, tagHue: HUE.tide, tagNames: "潮汐图、失踪案", timeLabel: null, tellNote: "讲 2 次", people: "沈砚"},
            ];
            const at = (index: number, extra: Record<string, boolean | string>) => rows.map((row, position) => (position === index ? {...row, ...extra} : row));
            return [
                {id: "written", label: "一场三拍，后两拍连着", input: {props: {title: "钟楼夜谈", place: "钟楼", rows}}},
                {id: "selected", label: "选中其中一拍，键盘焦点在它上面", input: {props: {title: "钟楼夜谈", place: "钟楼", rows: at(1, {selected: true, kbd: true, tabStop: true})}}},
                {id: "selected-last", label: "选中最底下那一拍：描边与外框的底角同心", input: {props: {title: "钟楼夜谈", place: "钟楼", rows: at(2, {selected: true})}}},
                {id: "actor", label: "演员视角：两拍绑着他的秘密，一拍没有", input: {props: {title: "钟楼夜谈", place: "钟楼", rows: rows.map((row, index) => (index === 0 ? {...row, actor: {degree: "misbelieves" as const, label: "信错了", title: "信的是谁写的：信错了，以为是父亲写的"}} : index === 1 ? {...row, actor: {degree: "knows" as const, label: "知道", title: "钟为什么停：知道"}} : row))}}},
                {id: "upstream", label: "上游两层亮着", input: {props: {title: "钟楼夜谈", place: "钟楼", rows: at(1, {lit: true, layerMark: "↑1"}).map((row, index) => (index === 0 ? {...row, lit: true, layerMark: "↑2"} : row))}}},
                {id: "problem", label: "时间打架、没下文、没写", input: {props: {title: "没有寄出的信", place: "旧码头的雨棚下", rows: [
                    {beatId: "b-meet", text: "沈砚约陆停到旧码头见面", look: "unwritten", tagHue: HUE.old, timeLabel: "第 9 天", tellNote: "", timeConflict: true, warn: true, linkedNext: true},
                    {beatId: "b-confess", text: "陆停承认那封信是他藏的", look: "unwritten", tagHue: HUE.old, timeLabel: "第 8 天", tellNote: "", timeConflict: true, warn: true, problems: "时间打架"},
                ]}}},
                {id: "found", label: "查找：命中、可能命中与淡出", input: {props: {title: "钟楼夜谈", place: "钟楼", rows: at(0, {hit: true}).map((row, index) => (index === 1 ? {...row, hit: true, maybe: true} : index === 2 ? {...row, dimmed: true} : row))}}},
                {id: "long-text", label: "没写地点，一句话很长", input: {props: {title: "开场", rows: [{beatId: "b-fog", text: "浓雾封港，渡轮晚了三个钟头，码头上等船的人一个接一个地回去了，只剩沈砚还站在雨棚底下", look: "idea", timeLabel: "大约是入冬以后的某个傍晚", timeIsQuote: true, tellNote: "未讲", opening: true}]}}},
            ];
        })(),
        load: async () => {
            const [{partFixture}, {CARD, sceneBlockHeight}, subject] = await Promise.all([import("./beat-fixtures"), import("../beats/story-beat-graph"), import("../components/beats/StoryBeatNetSceneCard.vue")]);
            return partFixture(subject.default, {size: {w: CARD.w, h: sceneBlockHeight(3)}, events: ["select", "hover", "focus", "problem"]});
        },
    }),
    defineLabFixture<typeof StoryBeatNetRefNode>({
        component: "StoryBeatNetRefNode",
        scenes: [
            {id: "long-in", label: "远处的前因，写着为什么", input: {props: {kind: "long-in", horizontal: true, earlier: true, items: [{beatId: "b-box", text: "两个孩子在堤上埋下一只铁盒", meta: "前因 · 隔 13 列 · 已写", note: "信里问的就是那只铁盒"}]}}},
            {id: "long-out", label: "远处的后果", input: {props: {kind: "long-out", horizontal: true, items: [{beatId: "b-confess", text: "陆停承认那封信是他藏的", meta: "后果 · 隔 13 列 · 未写"}]}}},
            {id: "fork", label: "回溯到另一条世界线", input: {props: {kind: "fork-to", horizontal: true, items: [{beatId: "b-return", text: "回溯到「重来的那一晚」", meta: "在这条线上有 2 拍", sub: "沈砚赶在起火前推开档案馆的门"}]}}},
            {id: "cross", label: "前因在别的世界线", input: {props: {kind: "cross", horizontal: true, items: [{beatId: "b-name", text: "登记簿上独独少了陆停的名字", meta: "在「主线」 · 未写", note: "上一次她记住了少的是谁"}]}}},
            {id: "merged", label: "几条合成一个，放不下的写另几条；选中的拍牵着它", input: {props: {kind: "long-in", horizontal: true, earlier: true, head: "前因 4 条", lit: true, items: ["两个孩子在堤上埋下一只铁盒", "老周认出箱上的火漆", "陆停劝沈砚别再查下去", "档案馆深夜起火"].map((text, index) => ({beatId: `r-${String(index)}`, text, meta: `隔 ${String(13 - index)} 列`}))}}},
            {id: "vertical", label: "纵向的图里，淡出", input: {props: {kind: "long-in", horizontal: false, earlier: true, dimmed: true, items: [{beatId: "b-box", text: "两个孩子在堤上埋下一只铁盒", meta: "前因 · 隔 13 行 · 已写"}]}}},
        ],
        load: async () => {
            const [{partFixture}, {REF_NODE, refNodeHeight}, subject] = await Promise.all([import("./beat-fixtures"), import("../beats/story-beat-graph"), import("../components/beats/StoryBeatNetRefNode.vue")]);
            return partFixture(subject.default, {size: {w: REF_NODE.w, h: refNodeHeight({kind: "long-in", items: ["1", "2", "3", "4"].map((beatId) => ({beatId}))} as never)}, events: ["activate", "peek"]});
        },
    }),
    defineLabFixture<typeof StoryBeatNetInline>({
        component: "StoryBeatNetInline",
        scenes: [
            {id: "row", label: "竖排块里的一行：新建的拍，写着接在谁后面", input: {props: {kind: "beat", label: "一句话", placeholder: "发生了什么", meta: "在「档案馆深夜起火」之后"}, model: {modelValue: ""}}},
            {id: "card", label: "一张拍卡：改已有的一句话，全选", input: {props: {kind: "beat", size: "card", label: "一句话", selectAll: true, meta: "第 4 天"}, model: {modelValue: "巡警收走了沈砚的通行证"}}},
            {id: "why", label: "线上的“为什么”", input: {props: {kind: "why", label: "为什么", placeholder: "为什么（可不填）"}, model: {modelValue: "劝不住，就先烧掉证据"}}},
        ],
        load: async () => {
            const [{partFixture}, {CARD}, subject] = await Promise.all([import("./beat-fixtures"), import("../beats/story-beat-graph"), import("../components/beats/StoryBeatNetInline.vue")]);
            return partFixture(subject.default, {size: {w: CARD.w, h: CARD.h / 2}, events: ["commit", "cancel", "next", "blur"]});
        },
    }),
    defineLabFixture<typeof StoryBeatNetLegend>({
        component: "StoryBeatNetLegend",
        scenes: [
            {id: "tags", label: "三个标签、几种样子与全部按键", input: {props: {tags: [{...TAG.case, count: 8}, {...TAG.old, count: 6}, {...TAG.tide, count: 3}]}}},
            {id: "no-tags", label: "这本书还没有标签", input: {props: {tags: []}}},
        ],
        load: async () => (await import("./beat-fixtures")).partFixture((await import("../components/beats/StoryBeatNetLegend.vue")).default, {events: ["tag"]}),
    }),
    defineLabFixture<CheckList>({
        component: "StoryBeatNetList",
        scenes: [
            {id: "grouped", label: "分组的行，第一组收起、走到第二组的一条", input: {props: {rows: CHECKS.rows, activeKey: "dangling:b-pass", label: "检查"}}},
            {id: "long", label: "四百行：只挂看得见的几行", input: {props: {rows: Array.from({length: 400}, (_, index) => ({key: `row-${String(index)}`, kind: "item" as const, h: 44, title: `第 ${String(index + 1)} 拍`, meta: "档案馆起火"})), activeKey: "row-200", label: "检查"}}},
        ],
        load: async () => {
            const [{partFixture}, {h}, subject] = await Promise.all([import("./beat-fixtures"), import("vue"), import("../components/beats/StoryBeatNetList.vue")]);
            return partFixture(subject.default as never, {
                class: "h-full w-full",
                events: ["activate", "toggle"],
                slots: {row: ({row}: {row: CheckRow; active: boolean}) => h("div", {class: "flex h-full items-center justify-between gap-2 px-3 text-xs"}, [h("span", {class: "min-w-0 truncate"}, row.title), h("span", {class: "shrink-0 text-[var(--text-muted)]"}, row.count === undefined ? row.meta : String(row.count))])},
            });
        },
    }),
    defineLabFixture<typeof StoryBeatNetPeek>({
        component: "StoryBeatNetPeek",
        scenes: [
            {id: "beat", label: "一拍：场、地点、时间、人物与标签", input: {props: {data: {relation: "前因 · 隔 13 列", beat: {text: "两个孩子在堤上埋下一只铁盒", description: "十二年前的夏天。盒里是一张画错了潮位的潮汐图和半截红头绳。", meta: "没归场 · 十二年前的夏天 · 已写 · 讲 1 次", participants: ["陆停", "阿芜"], tags: [{name: "旧情", hue: HUE.old}]}, note: "信里问的就是那只铁盒"}}}},
            {id: "edge", label: "一条线：两头与为什么", input: {props: {data: {pair: {from: "陆停劝沈砚别再查下去", fromMeta: "钟楼夜谈 · 第 2 天", to: "档案馆深夜起火", toMeta: "档案馆起火 · 第 4 天"}, note: "劝不住，就先烧掉证据"}}}},
            {id: "bare", label: "只有一句话", input: {props: {data: {beat: {text: "阿芜就是当年走失的那个孩子", meta: "设想 · 没排先后", participants: [], tags: []}}}}},
        ],
        load: async () => (await import("./beat-fixtures")).partFixture((await import("../components/beats/StoryBeatNetPeek.vue")).default),
    }),
    defineLabFixture<BeatPartOf<typeof StoryBeatNetFind, "idx" | "index">>({
        component: "StoryBeatNetFind",
        scenes: [
            {id: "empty", label: "还没有条件", input: {props: {count: null, selectedId: null}, model: {query: {chips: [], text: "", allOf: []}}}},
            {id: "chips", label: "人物加状态，命中 4 拍", input: {props: {count: 4, selectedId: null}, model: {query: {chips: [{kind: "person", id: "沈砚"}, {kind: "status", id: "unwritten"}], text: "", allOf: []}}}},
            {id: "maybe", label: "有几拍只是可能", input: {props: {count: 6, maybe: 2, selectedId: null}, model: {query: {chips: [{kind: "tag", id: "l-old"}], text: "信", allOf: []}}}},
            {id: "none", label: "没有命中", input: {props: {count: 0, selectedId: null}, model: {query: {chips: [], text: "火星人", allOf: []}}}},
            {id: "pick", label: "挑一拍接成前因", input: {props: {count: null, selectedId: "b-confess", pick: {label: "接前因", icon: "i-lucide-corner-down-right", target: "陆停承认那封信是他藏的", text: "", groups: [{id: "s", label: "能接的拍", items: [{id: "b-warn", label: "陆停劝沈砚别再查下去"}, {id: "b-fire", label: "档案馆深夜起火"}]}], activeId: "b-warn", count: 2}}, model: {query: {chips: [], text: "", allOf: []}}}},
        ],
        load: async () => {
            const [{partFixture}, {loadBeatParts}, subject] = await Promise.all([import("./beat-fixtures"), import("./beat-parts"), import("../components/beats/StoryBeatNetFind.vue")]);
            const parts = await loadBeatParts();
            return partFixture(subject.default, {class: "w-full", events: ["walk", "leave", "pick-text", "pick-move", "pick-choose", "pick-highlight", "pick-cancel"], runtime: () => ({idx: parts.idx, index: parts.findIndex})});
        },
    }),
    defineLabFixture<BeatPartOf<typeof StoryBeatNetRail, "base" | "marks" | "window" | "describe">>({
        component: "StoryBeatNetRail",
        scenes: [
            {id: "horizontal", label: "贴下沿：疏密、时间与视野框", input: {props: {orientation: "horizontal"}}},
            {id: "marks", label: "查找命中、检查与选中的标记", input: {props: {orientation: "horizontal"}}},
            {id: "hover", label: "指着一处：那一段有什么", input: {props: {orientation: "horizontal", initialHover: 0.6}}},
            {id: "inherited", label: "子世界线：从主线继承来的一段是斜纹", input: {props: {orientation: "horizontal", inherited: [{from: 0, to: 0.55, label: "主线"}]}}},
            {id: "thin", label: "窄的画布：收成细轨", input: {props: {orientation: "horizontal", thin: true}}},
            {id: "vertical", label: "纵向：贴右边", input: {props: {orientation: "vertical"}}},
        ],
        load: async () => {
            const [{partFixture}, {loadRailBase}, {railWindow}, subject] = await Promise.all([import("./beat-fixtures"), import("./beat-parts"), import("../beats/story-beat-rail"), import("../components/beats/StoryBeatNetRail.vue")]);
            const [across, down] = await Promise.all([loadRailBase("horizontal"), loadRailBase("vertical")]);
            const none = {hits: [], current: null, time: [], unlinked: [], dangling: [], unplaced: [], recent: [], lit: null, selected: null};
            return partFixture(subject.default, {
                positioned: true,
                // 停靠的位置由画布给：横排贴满下沿，纵排贴满右边。
                class: (scene) => (scene === "vertical" ? "inset-y-0 right-0" : "inset-x-0 bottom-0"),
                events: ["jump", "dragstart", "drag", "dragend", "mark", "step"],
                runtime: (scene) => {
                    const {parts, base} = scene === "vertical" ? down : across;
                    const mark = (beatId: string) => ({beatId, at: base.beatAt.get(beatId) ?? 0});
                    const marks = {
                        ...none, hits: ["b-fog", "b-case", "b-chart", "b-meet"].map(mark), current: mark("b-chart"), time: ["b-meet", "b-confess"].map(mark),
                        dangling: [mark("b-pass")], unplaced: [mark("b-child")], selected: mark("b-fire"),
                    };
                    return {
                        base, marks: scene === "marks" ? marks : none,
                        window: railWindow(parts.idx, base, base.start + base.len * 0.35, base.start + base.len * 0.7),
                        describe: (beatId: string) => {
                            const beat = parts.idx.beatById.get(beatId);
                            return beat === undefined ? null : {text: beat.text, meta: parts.poolInfo(beat).meta};
                        },
                    };
                },
            });
        },
    }),
    defineLabFixture<typeof StoryBeatNetSide>({
        component: "StoryBeatNetSide",
        scenes: [
            {id: "results", label: "结果：按场分组，走到第 2 条", input: {props: {...side}, model: {tab: "results", drawerH: 320}}},
            {id: "quick", label: "结果：还没有条件，给几个快捷条件", input: {props: {...side, results: QUICK_RESULTS}, model: {tab: "results", drawerH: 320}}},
            {id: "no-results", label: "结果：这条线没有，别的世界线有", input: {props: {...side, results: NO_RESULTS}, model: {tab: "results", drawerH: 320}}},
            {id: "outline", label: "大纲：视野里的几场标着", input: {props: {...side}, model: {tab: "outline", drawerH: 320}}},
            {id: "checks", label: "检查：走到时间打架那一处，给修正动作", input: {props: {...side}, model: {tab: "checks", drawerH: 320}}},
            {id: "beat", label: "这一拍：前因、后果与问题", input: {props: {...side}, model: {tab: "beat", drawerH: 320}}},
            {id: "beat-none", label: "这一拍：还没选中", input: {props: {...side, beat: null}, model: {tab: "beat", drawerH: 320}}},
            {id: "drawer", label: "窄的画布：从下往上拉的抽屉", input: {props: {...side, drawer: true}, model: {tab: "results", drawerH: 360}}},
        ].map(({input: {props: {tab: _tab, drawerH: _drawerH, ...props}, model}, ...scene}) => ({...scene, input: {props, model: model as {tab: "results" | "outline" | "checks" | "beat"; drawerH: number}}})),
        load: async () => (await import("./beat-fixtures")).partFixture((await import("../components/beats/StoryBeatNetSide.vue")).default, {
            positioned: true,
            events: ["close", "activate", "toggle", "step", "mode", "quick", "world", "go", "problem", "layer", "merge", "chain-clear", "fix", "edit", "why", "unlink"],
        }),
    }),
    defineLabFixture<BeatPartOf<typeof StoryBeatNetEdit, EditRuntime>>({
        component: "StoryBeatNetEdit",
        scenes: [
            {id: "conflict", label: "时间与先后对不上的一拍", input: {props: edit}},
            {id: "written", label: "写进正文的一拍", input: {props: edit}},
            {id: "unplaced", label: "设想：没先后、没归场", input: {props: edit}},
            {id: "time-typing", label: "时间打了一半：列出读法", input: {props: {...edit, initialTimeText: "三天后"}}},
            {id: "picking", label: "正在挑前因", input: {props: {...edit, pickAt: "cause"}}},
            {id: "saving", label: "正在存", input: {props: {...edit, saving: true}}},
            {id: "read-only", label: "只读与原因", input: {props: {...edit, readonly: true, readonlyReason: "别的窗口正在改这个世界"}}},
        ],
        load: async () => {
            const [{editFixture}, {loadBeatParts}, subject] = await Promise.all([import("./beat-fixtures"), import("./beat-parts"), import("../components/beats/StoryBeatNetEdit.vue")]);
            return editFixture(subject.default, (scene) => (scene === "written" ? "b-chart" : scene === "unplaced" ? "b-child" : "b-confess"), await loadBeatParts());
        },
    }),
    defineLabFixture<BeatPartOf<typeof StoryBeatNetTimeField, "rows" | "result" | "parse" | "preview">>({
        component: "StoryBeatNetTimeField",
        scenes: [
            {id: "conflict", label: "写了日子，和先后对不上", input: {props: {initialText: ""}}},
            {id: "quote", label: "带着原话的约数", input: {props: {initialText: ""}}},
            {id: "empty", label: "还没写时间", input: {props: {initialText: ""}}},
            {id: "typing", label: "打了“三天后”：几种读法", input: {props: {initialText: "三天后"}}},
            {id: "read-only", label: "只读", input: {props: {initialText: "", readonly: true}}},
        ],
        load: async () => (await import("./beat-fixtures")).timeFieldFixture((await import("../components/beats/StoryBeatNetTimeField.vue")).default, (scene) => (scene === "quote" ? "b-box" : scene === "empty" || scene === "typing" ? "b-date" : "b-confess")),
    }),
];
