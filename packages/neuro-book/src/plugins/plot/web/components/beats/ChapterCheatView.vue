<script setup lang="ts">
/**
 * “本章剧情”（同名 .md）：登记成 `workbench.views`，场景里是右岛或浮窗，IDE 模式里停靠或浮动。跟着正文走：光标在哪一章的稿面里就是哪一章。七页：
 * 粗纲、节拍、细纲、人物、设定、伏笔；这一章有稿子时末尾隔竖线多一页稿子。合同见 docs/specs/plot/author-ui.md 输出 33 到 41。
 */
import {computed, nextTick, onBeforeUnmount, onMounted, provide, ref, useId, useTemplateRef, watch} from "vue";
import type {Ref, WritableComputedRef} from "vue";

import {DropdownMenu, IconButton, OverlayScrollbar, Tooltip} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {motionMs, playContentEnter, useActiveSlide, useHoverSlide} from "@notnotype/nb-ui/composables";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";
import type {ViewHeadSlots} from "nbook/plugins/workbench/shared/contracts";

import {CHAPTER_DRAFT_VIEW} from "../../../shared/sidebar";
import type {PlotCard} from "../../../shared/sidebar";
import type {PlotAuthorClient} from "../../author";
import {CARD_FRAME} from "../../beats/card-frame";
import {isComposing} from "../../beats/composing";
import {cardPlaceItems, pickCardPlace} from "../../beats/card-places";
import type {CardPlaces} from "../../beats/card-places";
import {keepTyping} from "../../beats/chapter-cheat-session";
import type {ProseSpot} from "../../beats/chapter-items";
import {useChapterLoop} from "../../beats/chapter-loop";
import type {LoopNotice} from "../../beats/chapter-loop";
import {CHEAT_PANES, migrateCheatPane} from "../../beats/chapter-pane";
import type {CheatPane, LegacyCheatPane} from "../../beats/chapter-pane";
import {snapshotName} from "../../beats/chapter-reads";
import {MATCH_STATUS, useChapterWrite} from "../../beats/chapter-write";
import type {ChapterWriting, WriteAction} from "../../beats/chapter-write";
import {useChapterProse} from "../../beats/use-chapter-prose";
import {useChapterCanon} from "../../beats/use-chapter-canon";
import type {ChapterCanonSource, ProseTermHit} from "../../beats/use-chapter-canon";
import {seedsWaiting} from "../../beats/chapter-seeds";
import {draftPlaceItems, pickDraftPlace} from "../../beats/draft-place";
import type {DraftPlace} from "../../beats/draft-place";
import type {FirstChapter} from "../../beats/first-chapter-record";
import {formatBeatFailure} from "../../beats/canon-bridge";
import {ROW_MOTION, useHeightFollow} from "../../beats/pane-motion";
import type {PlotBeatsSharedStore} from "../../beats/shared-store";
import {useOwnChapterPlot, useSharedChapterPlot, viewKey} from "../../beats/use-chapter-plot";
import type {PlotTarget, ReadPane} from "../../beats/use-chapter-plot";
import {useDock} from "../../beats/use-dock";
import {useSplitPanel} from "../../beats/use-split-live";
import {listOf} from "../../labels";
import {useKeepFocus} from "../../beats/keep-focus";
import {usePlotText} from "../../text";
import ReadFailure from "../ReadFailure.vue";
import ChapterBeatEditor from "./ChapterBeatEditor.vue";
import ChapterBeatsLeaf from "./ChapterBeatsLeaf.vue";
import ChapterBriefCard from "./ChapterBriefCard.vue";
import ChapterCanonPane from "./ChapterCanonPane.vue";
import ChapterCard from "./ChapterCard.vue";
import ChapterDraftClash from "./ChapterDraftClash.vue";
import ChapterDraftDock from "./ChapterDraftDock.vue";
import ChapterDraftLeaf from "./ChapterDraftLeaf.vue";
import ChapterFirstGuide from "./ChapterFirstGuide.vue";
import type {GuideAt} from "./ChapterFirstGuide.vue";
import ChapterLoop from "./ChapterLoop.vue";
import ChapterMetaOf from "./ChapterMetaOf.vue";
import ChapterOutlineLeaf from "./ChapterOutlineLeaf.vue";
import ChapterPeoplePane from "./ChapterPeoplePane.vue";
import ChapterPrewrite from "./ChapterPrewrite.vue";
import ChapterProseDock from "./ChapterProseDock.vue";
import ChapterProsePane from "./ChapterProsePane.vue";
import ChapterSeedsPane from "./ChapterSeedsPane.vue";
import ChapterSheetHead from "./ChapterSheetHead.vue";
import ChapterSplitNote from "./ChapterSplitNote.vue";
import ChapterSplitPanel from "./ChapterSplitPanel.vue";
import ChapterSplitStrip from "./ChapterSplitStrip.vue";
import ChapterSwapAsk from "./ChapterSwapAsk.vue";
import "./chapter-plot.css";

defineOptions({name: "ChapterCheatView"});

const props = withDefaults(defineProps<{
    reads: CanonReads;
    client: PlotAuthorClient;
    beatsStore: PlotBeatsSharedStore;
    /** 当前活动编辑器文件地址（来自 `nbook.editor/activeDocument`）。 */
    activeDocument: Readonly<Ref<string>>;
    /** 编辑区此刻画在眼前的几章；两章以上时卡头才写章名。 */
    visibleChapters?: Readonly<Ref<readonly string[]>>;
    /** 在稿面旁边打开因果网并定位这一拍；编辑一拍里要挑拍时也走它。 */
    onOpenCausalNet: (beatId: string) => void;
    /** 在章节编排里看这一章。 */
    onOpenArrange: (chapterId: string) => void;
    /** 右分屏打开章节编排并定位本章。 */
    onOpenArrangeSplit: (chapterId?: string) => void;
    /** 打开一章的正文；给了 `spot` 时停在那一句。 */
    onOpenChapter?: (chapterId: string, spot?: ProseSpot) => void;
    /** 打开一个条目的设定页。 */
    onOpenEntry?: (entryId: string) => void;
    /** 打开设定场景新建一条词条。 */
    onNewEntry?: () => void;
    /** 在左侧打开的正文编辑器中定位并柔光高亮一处设定词命中。 */
    onLocateProse?: (chapterId: string, hit: ProseTermHit) => void;
    /** 「设定」页签读取正文与词表规则的宿主入口。 */
    canonSource?: ChapterCanonSource | null;
    /** 打开伏笔账本。 */
    onOpenLedger: () => void;
    /** 打开待定与约束。 */
    onOpenDecisions: () => void;
    /** 打开「谁知道什么」保密表。 */
    onOpenSecrets?: () => void;
    /** 去设置里配模型（章节体检没有可用的模型时）。 */
    onOpenModels: () => void;
    /** 打开设置里“拆节拍”那一处；拆不了的地方不给，菜单里没有这一项。 */
    onOpenSplitSettings?: () => void;
    /** 面板头给的位置；没有时页签画在自己顶上。 */
    headSlots?: Pick<ViewHeadSlots, "title" | "afterTitle" | "end"> | null;
    /** 放在编排景的右岛里：跟着编排页当前的章走（不看编辑器）。 */
    follow?: (() => string | null) | null;
    /** 粗纲怎么摆；这里没有别的摆法时为 null，只留在粗纲页。 */
    draftPlace?: DraftPlace | null;
    /** 别的几张卡能不能单独摆；给了它，就和单独摆着的那几扇（`ChapterCardView`）看同一份。 */
    places?: CardPlaces | null;
    /** 这位作者记过第一章没有；没给就不画指引。 */
    firstChapter?: FirstChapter | null;
    /** 从细纲写出正文；宿主没有写作能力时为 null，不画那个按钮。 */
    writing?: ChapterWriting | null;
    /** 以前存下的分页或旧版叠放状态；兼容迁到现行分页。 */
    initialState?: LegacyCheatPane | null;
}>(), {visibleChapters: undefined, onOpenChapter: undefined, onOpenEntry: undefined, onNewEntry: undefined, onLocateProse: undefined, canonSource: null, onOpenSecrets: undefined, onOpenSplitSettings: undefined, headSlots: null, follow: null, draftPlace: null, places: null, firstChapter: null, writing: null, initialState: null});

const text = usePlotText();

const LOOP_NOTICE = {checkStale: "cheat.notice.checkStale", checkPending: "cheat.notice.checkPending", checkFailed: "cheat.notice.checkFailed"} as const satisfies Readonly<Record<LoopNotice["kind"], string>>;

// ── 哪一章、这一章的条目与读取、写入：和单独摆着的几张卡共用（`use-chapter-plot.ts`） ──

const plot = (props.places === null ? useOwnChapterPlot : useSharedChapterPlot)({
    reads: props.reads, client: props.client, beatsStore: props.beatsStore, activeDocument: props.activeDocument, visibleChapters: props.visibleChapters,
    follow: props.follow === null ? null : () => props.follow!(),
    firstChapter: props.firstChapter, places: props.places,
    onOpenCausalNet: props.onOpenCausalNet, onOpenArrange: props.onOpenArrange, onOpenChapter: props.onOpenChapter, onOpenEntry: props.onOpenEntry,
});
const {loaded, beatState, idx, chapterId, chapter, viewLine, present, snapshot, chapterNo, chapterFull, readonlyReason, people, names, entryName, items, written, slot, instruct, drafts, session, writes, split, live} = plot;
const {actor, wholeBook, secret, eager, seeds, outlineReads, peopleReads, outlineView, outlineCount, beatsChanged, outlineChanged, notes, noteCards, peopleView, seedsView, stale, settled} = plot;
const {expanded, metaOpen, spotlight, openName, onAction, lineItems, pickLine, openChapter, nameOn} = plot;
const {reply} = writes;
const {done: splitDone, open: splitOpen, gone: splitGone, state: splitState} = split;
const beatTexts = computed(() => new Map((snapshot.value?.changes ?? []).map((change) => [change.id, change.text] as const)));
/** 人物、伏笔换章时先留着上一章的：章名跟着画面上的内容走。 */
provide(CARD_FRAME, {places: props.places, floating: null, chapter: () => nameOn(shown.value === "people" ? peopleView.value.chapter : shown.value === "seeds" ? seedsView.value.chapter : (chapterId.value ?? ""))});

// ── 稿子：写出来的几版、再改、用哪一版（`use-chapter-prose.ts`）；开写之前交代的一句 ──

/** 按章留着的一格字，关掉面板、刷新以后还在。 */
const typed = (slotName: string): WritableComputedRef<string> => computed({
    get: () => session.typing.value[`${slotName}:${chapterId.value ?? ""}`] ?? "",
    set: (words) => chapterId.value !== null && keepTyping(session, `${slotName}:${chapterId.value}`, words === "" ? null : words),
});
const prewrite = typed("prewrite");
const refine = typed("refine");
const {actions: writeActions, labelOf: writeLabel, run: runWrite, status: writeStatus, draft: proseDraft, searching: proseSearching, waitsInProse} = useChapterWrite({
    text, writing: props.writing, chapterId, beats: computed(() => outlined.value), dock: () => dockSpeaks(),
    activeDocument: computed(() => props.activeDocument.value),
    target: computed(() => slot.value?.draft.target ?? null),
    onStart: () => {
        if (chapterId.value !== null) keepTyping(session, `prewrite:${chapterId.value}`, null);
        showPane("prose");
    },
});
const prose = useChapterProse({text, chapterId, draft: proseDraft, searching: proseSearching, onUsed: () => {
    split.fold();
    writes.hush();
    showPane("beats");
}});

// ── 几页：粗纲、节拍、细纲、人物、伏笔，有稿子时多一页稿子 ──

const PANE_OF = {beats: "beats", outline: "outline", relations: "people", knowing: "people", present: "people", wants: "seeds", seeds: "seeds", due: "seeds"} as const satisfies Readonly<Record<PlotCard, CheatPane>>;
const hasExplicitInitial = props.initialState?.pane !== undefined || props.initialState?.leaf !== undefined;
const pane = ref<CheatPane>(session.pane.value ?? migrateCheatPane(props.initialState, false));
/** 首次读完这一章之前还没决定过默认页时，有节拍先看节拍、没有先看粗纲；之后换章保持当前页。 */
let paneChosen = session.pane.value !== null || hasExplicitInitial;
/** 粗纲改过、节拍还没跟上（正在拆或没拆成时不重复点亮页签提醒点）。 */
const draftBehind = computed(() => split.available && split.plan.value.before && split.behind.value && !live.working.value && !live.splitting.value && splitState.value.kind !== "failed");
/** 上一章的伏笔还没换下去时照旧，不先灭一下再亮。 */
const seedsDot = computed<boolean>((before) => (seeds.held.value ? before ?? false : seeds.value.value !== null && seedsWaiting(seeds.value.value.seeds, plot.due.value)));
interface Tab {
    readonly value: CheatPane;
    readonly label: string;
    readonly icon: string;
    /** 跟在页名后面的数，比页名轻一档。 */
    readonly count?: number;
    readonly dot: string | null;
    readonly dotKind: string;
}
/** 7 页统一用轮廓互异的 Lucide 图标：窄栏藏字只显图标时一眼可辨，且与 plot 卡片图标体系保持一致。 */
const TAB_ICON = {
    draft: "i-lucide-pen-line",
    beats: "i-lucide-list-checks",
    outline: "i-lucide-list-tree",
    people: "i-lucide-users",
    canon: "i-lucide-book-open",
    seeds: "i-lucide-flag",
    prose: "i-lucide-file-text",
} as const satisfies Readonly<Record<CheatPane, string>>;
/** 稿子排在最后，这一章写过才有；正在写时数还没定，先不写。 */
const proseTab = computed<readonly Tab[]>(() => {
    if (!prose.available.value) return [];
    const writing = prose.live.value !== null;
    return [{
        value: "prose", label: text("cheat.prose.tab"), icon: TAB_ICON.prose, dotKind: writing ? "live" : "updated",
        ...(writing || prose.count.value === 0 ? {} : {count: prose.count.value}),
        dot: writing ? text("cheat.prose.tabWriting") : pane.value !== "prose" && prose.undecided.value ? text("cheat.prose.tabWaiting") : null,
    }];
});
const tabs = computed<readonly Tab[]>(() => [
    {value: "draft" as const, label: text("cheat.tabWrite"), icon: TAB_ICON.draft, dot: null, dotKind: "draft"},
    {value: "beats" as const, label: text("cheat.tabBeats"), icon: TAB_ICON.beats, dot: pane.value !== "beats" ? (draftBehind.value ? text("cheat.split.beatsOutdated") : beatsChanged.value ? text("cheat.beatsChanged") : null) : null, dotKind: draftBehind.value ? "beats" : "updated"},
    {value: "outline" as const, label: text("cheat.tabOutline"), icon: TAB_ICON.outline, dot: pane.value !== "outline" && outlineChanged.value ? text("cheat.outlineChanged") : null, dotKind: "updated"},
    {value: "people" as const, label: text("cheat.tabPeople"), icon: TAB_ICON.people, dot: null, dotKind: "people"},
    {value: "canon" as const, label: text("cheat.tabCanon"), icon: TAB_ICON.canon, dot: null, dotKind: "canon"},
    {value: "seeds" as const, label: text("cheat.tabSeeds"), icon: TAB_ICON.seeds, dot: pane.value !== "seeds" && seedsDot.value ? text("cheat.seedsWaiting") : null, dotKind: "seeds"},
    ...proseTab.value,
]);
const tabHint = (tab: Tab): string => {
    const base = tab.count === undefined ? tab.label : `${tab.label} ${String(tab.count)}`;
    return tab.dot === null ? base : [base, tab.dot].join(text("fmt.dot"));
};
const activeTab = computed<Tab>(() => tabs.value.find((tab) => tab.value === pane.value) ?? tabs.value[0]!);
const hiddenAlertDot = computed(() => tabs.value.find((tab) => tab.value !== pane.value && tab.dot !== null) ?? null);
const compactTabItems = computed<DropdownMenuItemData[]>(() => tabs.value.map((tab) => ({
    id: tab.value,
    type: "radio",
    group: "cheat-pane",
    label: tab.count === undefined ? tab.label : `${tab.label} ${String(tab.count)}`,
    iconClass: tab.icon,
    checked: pane.value === tab.value,
    ...(tab.dot === null ? {} : {description: tab.dot}),
})));

const scroller = useTemplateRef<HTMLElement>("scroller");
const main = useTemplateRef<HTMLElement>("main");
const toTop = (): void => {
    if (scroller.value !== null) scroller.value.scrollTop = 0;
};
/** 此刻画着的那一页：页签一点就换，内容要读的先等一下（`PATIENCE_MS`），不闪一屏空的。 */
const shown = ref<CheatPane>(pane.value);
/** 去过的页留着不拆：展开着的条目、秘密，等着的体检都在。 */
const visited = ref<ReadonlySet<CheatPane>>(new Set<CheatPane>([pane.value]));
/** 换过去的时候往哪边挪；旧的滚到哪里（滚动随后归零，旧的那份要在原处淡出）。 */
const swap = ref({dx: 0, dy: 0, scrolled: 0});
const SHIFT = 6;
const swapStyle = (by: {readonly dx: number; readonly dy: number; readonly scrolled: number}): Record<string, number> => ({"--cp-dx": by.dx, "--cp-dy": by.dy, "--cp-scrolled": by.scrolled});
const PATIENCE_MS = 160;
function showPane(next: CheatPane): void {
    // 离开粗纲时立刻把未存的字存下。
    if (pane.value === "draft" && next !== "draft" && chapterId.value !== null) void drafts.flush(chapterId.value);
    paneChosen = true;
    pane.value = next;
    session.pane.value = next;
}
function pickTab(next: CheatPane): void {
    if (next !== pane.value) showPane(next);
}
// 外部流程（如开拆自动切到节拍、停下切回粗纲、关窗拦截切到粗纲）改了 `session.pane` 时跟上。
watch(() => session.pane.value, (next) => {
    if (next !== null && next !== pane.value) {
        paneChosen = true;
        pane.value = next;
    }
}, {flush: "sync"});
// 首次加载完成：没指定过页时，有节拍进节拍页，空章进粗纲页。
watch(() => loaded.value && chapter.value !== null, (ready) => {
    if (!ready || paneChosen) return;
    const initial = migrateCheatPane(props.initialState, items.value.length > 0);
    paneChosen = true;
    pane.value = initial;
    shown.value = initial;
    visited.value = new Set<CheatPane>([initial]);
    session.pane.value = initial;
}, {immediate: true, flush: "sync"});
const eagerCanon = ref<string | null>(null);
const canonPaneRef = useTemplateRef<InstanceType<typeof ChapterCanonPane>>("canonPaneRef");
const canon = useChapterCanon({
    reads: props.reads,
    client: props.client,
    beatsStore: props.beatsStore,
    chapterId,
    line: viewLine,
    active: computed(() => pane.value === "canon" || shown.value === "canon" || (eagerCanon.value !== null && eagerCanon.value === chapterId.value)),
    presentPeople: present,
    draftText: computed(() => slot.value?.draft.text ?? ""),
    source: props.canonSource ?? undefined,
    text,
});
function locateCanonHit(payload: {readonly entryId: string; readonly hit: ProseTermHit}): void {
    const id = chapterId.value;
    if (id === null) return;
    if (props.onLocateProse !== undefined) {
        props.onLocateProse(id, payload.hit);
    } else {
        props.onOpenChapter?.(id, {paragraph: payload.hit.paragraph, offset: payload.hit.offset, quote: payload.hit.matchedText});
    }
}
/** 双向联动：右侧「设定」页签打开且作者点击左侧正文中的设定词（`.nb-mark-name[data-nb-mark-detail]`）时，高亮并展开右侧对应词条卡。 */
function onProseCanonClick(event: MouseEvent): void {
    if (shown.value !== "canon") return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const mark = target.closest<HTMLElement>(".nb-mark-name[data-nb-mark-detail]");
    if (mark === null || mark.closest(".ProseMirror") === null) return;
    if (!(document.getSelection()?.isCollapsed ?? true)) return;
    const detail = mark.getAttribute("data-nb-mark-detail")?.trim() ?? "";
    if (detail === "") return;
    canonPaneRef.value?.focusEntry(detail.split(/\s+/u));
}
onMounted(() => document.addEventListener("click", onProseCanonClick));
onBeforeUnmount(() => document.removeEventListener("click", onProseCanonClick));

const canShow = computed(() => pane.value === "draft" || pane.value === "beats" || pane.value === "canon" || (pane.value === "prose" ? prose.settled.value : settled[pane.value].value));
/** 人物按点的那一页算，点下去就开始读；别的几页按画着的算。 */
plot.watchPanes(() => new Set<ReadPane>([...(pane.value === "people" ? ["people" as const] : []), ...(shown.value === "draft" || shown.value === "prose" || shown.value === "canon" ? [] : [shown.value])]));
let patience: ReturnType<typeof setTimeout> | undefined;
function reveal(): void {
    clearTimeout(patience);
    patience = undefined;
    const [from, to] = [CHEAT_PANES.indexOf(shown.value), CHEAT_PANES.indexOf(pane.value)];
    swap.value = {dx: to > from ? SHIFT : -SHIFT, dy: 0, scrolled: scroller.value?.scrollTop ?? 0};
    // 换页只藏不拆：焦点若留在即将藏起来的旧页里（例如粗纲输入框按 Ctrl+回车开拆），收回到面板本身，避免留在隐藏输入框或掉回 body。
    if (document.activeElement instanceof Node && main.value?.contains(document.activeElement) === true) {
        root.value?.focus({preventScroll: true});
    }
    visited.value = new Set([...visited.value, pane.value]);
    shown.value = pane.value;
}
watch([pane, canShow], ([to, ready]) => {
    if (to === shown.value) {
        clearTimeout(patience);
        patience = undefined;
    } else if (ready) reveal();
    else patience ??= setTimeout(reveal, PATIENCE_MS);
}, {flush: "sync"});
watch(shown, toTop, {flush: "post"});
onBeforeUnmount(() => clearTimeout(patience));
function warm(tab: CheatPane): void {
    if (tab === "people") eager.value = chapterId.value;
    if (tab === "canon") eagerCanon.value = chapterId.value;
}

// ── 按容器实测宽度响应式切态：宽时图标 + 文字，宽度不够整体隐藏文字只显图标；仅连纯图标都塞不下的极端场景才退回下拉 ──

type TabMode = "full" | "icon" | "picker";
type IconTier = "wide" | "mid" | "tight";
const tabStrip = useTemplateRef<HTMLElement>("tabStrip");
const tabHover = useTemplateRef<HTMLElement>("tabHover");
const tabMode = ref<TabMode>("full");
const iconTier = ref<IconTier>("wide");
const compactTabs = computed(() => tabMode.value === "picker");
let fullTabsWidth = 0;
/** 按 `@container` 断点分档缓存纯图标自然宽，避免宽档进 picker 后在窄档被旧宽档缓存困死。 */
const ICON_MID_MAX_PX = 344;
const ICON_TIGHT_MAX_PX = 296;
const iconTierOf = (headWidth: number): IconTier => (headWidth <= ICON_TIGHT_MAX_PX ? "tight" : headWidth <= ICON_MID_MAX_PX ? "mid" : "wide");
const iconTabsWidth: Record<IconTier, number> = {wide: 0, mid: 0, tight: 0};
let lastIconTier: IconTier | null = null;
/** 记录从哪一档掉进 picker：同档位恢复需走滞回防抖，跨到另一档（如缩进极窄档）则按新档位真实容量直接恢复。 */
let pickerFromTier: IconTier | null = null;
let headObserver: ResizeObserver | null = null;
/** 平铺图文时离右端按钮至少留出的空当。 */
const TAB_BUFFER_PX = 8;
/** 纯图标态留出最小安全空当，保证 240px 下 7 页（含两位数稿子数）完整平铺不收下拉。 */
const ICON_BUFFER_PX = 2;
/** 切回上一档的滞回（18px），防止在临界宽度拖动时来回抖动。 */
const TAB_HYSTERESIS_PX = 18;
const FALLBACK_END_PX = 96;

function availableTabWidth(header: HTMLElement, strip: HTMLElement): number {
    const headWidth = header.clientWidth;
    if (headWidth <= 0) return -1;
    const endEl = header.querySelector<HTMLElement>(".workbench-panel-head__end, .ccv-more");
    const endWidth = endEl !== null && endEl.offsetWidth > 0 ? Math.ceil(endEl.offsetWidth) : FALLBACK_END_PX;
    const headerRect = header.getBoundingClientRect();
    const stripRect = strip.getBoundingClientRect();
    const style = getComputedStyle(header);
    const padRight = Number.parseFloat(style.paddingRight) || 8;
    const gap = Number.parseFloat(style.columnGap) || 0;
    // 真实浏览器里直接量页签栏左缘、右内边距与 flex gap；无布局引擎（如 happy-dom）时退回 12 + 12 估算。
    const leftUsed = headerRect.width > 0 ? Math.max(0, Math.ceil(stripRect.left - headerRect.left)) : 12;
    const rightUsed = headerRect.width > 0 ? Math.ceil(padRight + gap) : 12;
    return headWidth - leftUsed - endWidth - rightUsed;
}

function resetIconWidthCache(): void {
    iconTabsWidth.wide = 0;
    iconTabsWidth.mid = 0;
    iconTabsWidth.tight = 0;
    pickerFromTier = null;
}

function resetTabHover(): void {
    const hover = tabHover.value;
    if (hover === null) return;
    hover.removeAttribute("data-on");
    hover.style.width = "0px";
    hover.style.transform = "";
}

/**
 * 量出页签条真实的自然内容宽度：真机优先取首尾 `[role="tab"]` 的几何跨度，避免 `nb-ui-hover-slide`
 * 残留在旧宽档的定位坐标污染 `strip.scrollWidth`；无布局引擎（happy-dom）回退 `strip.scrollWidth`。
 */
function naturalStripWidth(strip: HTMLElement): number {
    const items = strip.querySelectorAll<HTMLElement>("[role='tab']");
    if (items.length > 0) {
        const first = items[0]!.getBoundingClientRect();
        const last = items[items.length - 1]!.getBoundingClientRect();
        if (last.right > first.left) return Math.ceil(last.right - first.left);
    }
    return Math.ceil(strip.scrollWidth);
}

function measureTabs(): void {
    const strip = tabStrip.value;
    if (strip === null) return;
    const header = strip.closest("header");
    if (header === null) return;
    const available = availableTabWidth(header, strip);
    if (available < 0) {
        tabMode.value = "full";
        return;
    }
    const tier = iconTierOf(header.clientWidth);
    const tierChanged = iconTier.value !== tier;
    if (tierChanged) {
        iconTier.value = tier;
        if (tabMode.value === "icon") {
            resetTabHover();
            lastIconTier = tier;
            // 等新档位（data-icon-tier）生效后再测量紧凑纯图标真实宽度，避免用旧宽档宽度误掉进 picker。
            void nextTick(measureTabs);
            return;
        }
    }
    if (tabMode.value === "icon" && lastIconTier !== null && lastIconTier !== tier) {
        resetTabHover();
    }
    lastIconTier = tier;

    // 并发触发（如 ResizeObserver 与 attachHeadObserver 同帧连调）时，DOM 可能尚未 flush 最新的 tabMode 或 iconTier；
    // 必须等 data-tab-mode 与 data-icon-tier 对齐后再采样宽度与决定降级，否则会把旧态宽度误写进 iconTabsWidth 并锁死 picker。
    const domMode = strip.getAttribute("data-tab-mode");
    const domTier = strip.getAttribute("data-icon-tier");
    if (domMode !== tabMode.value || (tabMode.value === "icon" && domTier !== tier)) {
        void nextTick(measureTabs);
        return;
    }

    const measured = naturalStripWidth(strip);
    if (tabMode.value === "full" && measured > 0) fullTabsWidth = measured;
    else if (tabMode.value === "icon" && measured > 0) iconTabsWidth[tier] = measured;

    if (tabMode.value === "full") {
        if (fullTabsWidth > 0 && available < fullTabsWidth + TAB_BUFFER_PX) {
            tabMode.value = "icon";
            void nextTick(measureTabs);
        }
        return;
    }
    if (tabMode.value === "icon") {
        if (fullTabsWidth > 0 && available >= fullTabsWidth + TAB_BUFFER_PX + TAB_HYSTERESIS_PX) {
            tabMode.value = "full";
            return;
        }
        const tierWidth = iconTabsWidth[tier];
        if (tierWidth > 0 && available < tierWidth + ICON_BUFFER_PX) {
            pickerFromTier = tier;
            tabMode.value = "picker";
        }
        return;
    }
    if (fullTabsWidth > 0 && available >= fullTabsWidth + TAB_BUFFER_PX + TAB_HYSTERESIS_PX) {
        pickerFromTier = null;
        tabMode.value = "full";
    } else {
        // 同档位恢复走滞回防抖；跨到另一档位时直接按新档位实测宽（或先探测）决定是否恢复 icon 态。
        const tierWidth = iconTabsWidth[tier];
        const hysteresis = pickerFromTier === tier ? TAB_HYSTERESIS_PX : 0;
        if (tierWidth === 0 || available >= tierWidth + ICON_BUFFER_PX + hysteresis) {
            pickerFromTier = null;
            tabMode.value = "icon";
            void nextTick(measureTabs);
        }
    }
}
function attachHeadObserver(): void {
    headObserver?.disconnect();
    headObserver = null;
    if (typeof ResizeObserver !== "function") return;
    const header = tabStrip.value?.closest("header") ?? null;
    if (header === null) return;
    headObserver = new ResizeObserver(measureTabs);
    headObserver.observe(header);
    const endEl = header.querySelector<HTMLElement>(".workbench-panel-head__end, .ccv-more");
    if (endEl !== null) headObserver.observe(endEl);
    measureTabs();
}
/** 面板头里的位置；合同不带 DOM 类型，在这里认成元素。页签要能点，放在标题按钮后面那一格；没有那一格时画在自己顶上。 */
const headAt = computed(() => {
    const slots = props.headSlots;
    return slots && slots.title instanceof HTMLElement && slots.afterTitle instanceof HTMLElement && slots.end instanceof HTMLElement ? {title: slots.title, tabs: slots.afterTitle, end: slots.end} : null;
});
onMounted(() => void nextTick(attachHeadObserver));
onBeforeUnmount(() => headObserver?.disconnect());
watch(() => [headAt.value?.tabs ?? null, chapter.value !== null] as const, () => void nextTick(attachHeadObserver));
// 换语言、多出或收掉稿子页、稿子数字位数变化时页签总宽变化：清掉全部档位缓存并重测；
// 窄栏下不先闪切回 full 再退 icon，仅在 wide 档探测是否恢复图文态。
watch(() => tabs.value.map((tab) => `${tab.label}${String(tab.count ?? "")}`).join("|"), () => {
    fullTabsWidth = 0;
    resetIconWidthCache();
    const header = tabStrip.value?.closest("header") ?? null;
    if (header === null || header.clientWidth === 0 || iconTierOf(header.clientWidth) === "wide") {
        tabMode.value = "full";
    }
    void nextTick(measureTabs);
});
watch(tabMode, () => {
    resetTabHover();
});

useActiveSlide({active: computed(() => (compactTabs.value ? "" : pane.value)), marker: () => tabStrip.value?.querySelector<HTMLElement>("[data-cheat-tab-plate]") ?? null});
useHoverSlide({group: () => (compactTabs.value ? null : tabStrip.value), block: () => tabHover.value, items: "[role='tab']"});
/** 页签按方向键换，焦点跟着走。 */
function onTabKey(event: KeyboardEvent): void {
    const by = {ArrowRight: 1, ArrowLeft: -1}[event.key];
    if (by === undefined) return;
    event.preventDefault();
    const order = tabs.value.map((tab) => tab.value);
    const next = order[(order.indexOf(pane.value) + by + order.length) % order.length]!;
    const strip = (event.currentTarget as HTMLElement).parentElement;
    showPane(next);
    void nextTick(() => strip?.querySelector<HTMLElement>(`[data-tab-value="${next}"]`)?.focus());
}
/** 从别处（人物卡、细纲条目、草稿里的名字、单独摆着的卡）点过来：换到那一页。 */
function show(target: PlotTarget): void {
    if (target.to === "person" || target.to === "secret") showPane("people");
    else if (target.to === "seeds") showPane("seeds");
    else if (target.to === "draft") {
        if (detached.value) {
            if (target.quote !== null && chapterId.value !== null) session.quote.value = {chapter: chapterId.value, text: target.quote};
            return;
        }
        session.quote.value = null;
        showPane("draft");
        void nextTick(() => {
            toTop();
            if (target.quote !== null && chapterId.value !== null) session.quote.value = {chapter: chapterId.value, text: target.quote};
        });
    } else {
        showPane("beats");
        if (target.to === "items") {
            spotlight.value = target.person;
            void nextTick(() => root.value?.querySelector('[data-cheat-spot="lit"]')?.scrollIntoView({block: "nearest"}));
        } else void nextTick(() => {
            const row = root.value?.querySelector(`[data-cheat-beat="${CSS.escape(target.beat)}"]`);
            row?.scrollIntoView({block: "center"});
            row?.querySelector<HTMLElement>("[data-cheat-toggle]")?.focus({preventScroll: true});
        });
    }
}
plot.attachPanel(show);
watch(pane, (now) => {
    if (now !== "beats") spotlight.value = null;
});

// ── 粗纲与节拍各自独立成页，两张卡均可单独摆 ──

const away = (card: "beats" | "outline"): boolean => props.places?.available === true && props.places.floating(card);
/** 粗纲单独摆着（浮窗或右岛上下摆）。 */
const detached = computed(() => props.draftPlace !== null && props.draftPlace.form !== "stacked");
const draftDetachId = computed(() => (props.draftPlace === null ? undefined : CHAPTER_DRAFT_VIEW));
const draftSheet = useTemplateRef<HTMLElement>("draftSheet");
const draftAwayHeight = ref(0);
watch(detached, (now) => {
    if (now) draftAwayHeight.value = draftSheet.value?.offsetHeight ?? 0;
});
const draftReturning = computed(() => props.places?.returning === "draft");
const draftGap = computed(() => (draftReturning.value ? `${String(draftAwayHeight.value > 0 ? draftAwayHeight.value : 220)}px` : undefined));
const chapterSwap = ref({dx: 0, dy: 0, scrolled: 0});
const draftLeaves = useTemplateRef<HTMLElement>("draftLeaves");
const beatsLeaves = useTemplateRef<HTMLElement>("beatsLeaves");
useHeightFollow(() => chapterId.value ?? "", () => draftLeaves.value);
useHeightFollow(() => chapterId.value ?? "", () => beatsLeaves.value);
const quoted = computed(() => (session.quote.value !== null && session.quote.value.chapter === chapterId.value ? session.quote.value : null));
const draftHasText = computed(() => (slot.value?.draft.text.trim() ?? "") !== "");

/** Ctrl+回车：存下，接着就拆。粗纲已经和节拍对上时只存。 */
function saveAndSplit(id: string): void {
    void drafts.flush(id);
    if (split.plan.value.pending > 0 && readonlyReason.value === null && ["idle", "failed", "stopped"].includes(splitState.value.kind)) split.start();
}
const boxOf = (selector: string): HTMLTextAreaElement | null =>
    root.value?.querySelector<HTMLTextAreaElement>(`.ccv-leaf:not(.cp-swap-leave-active) ${selector}`)
    ?? root.value?.querySelector<HTMLTextAreaElement>(selector)
    ?? null;
const wantDraftFocus = ref(false);
/** 去写粗纲：换到粗纲页，光标放在字后面（粗纲还在读时等读完立刻聚焦）。 */
function writeDraft(): void {
    showPane("draft");
    if (slot.value?.phase === "ready") {
        wantDraftFocus.value = false;
        void nextTick(() => boxOf("[data-cheat-draft-text]")?.focus({preventScroll: true}));
    } else {
        wantDraftFocus.value = true;
    }
}
watch(() => wantDraftFocus.value && pane.value === "draft" && shown.value === "draft" && slot.value?.phase === "ready", (ready) => {
    if (!ready) return;
    wantDraftFocus.value = false;
    void nextTick(() => boxOf("[data-cheat-draft-text]")?.focus({preventScroll: true}));
}, {flush: "post"});
watch(pane, (now) => {
    if (now !== "draft") wantDraftFocus.value = false;
});
/** 聚焦节拍卡末尾的“记一条”。 */
function focusAddBeat(): void {
    void nextTick(() => {
        const box = boxOf("[data-cheat-add-text]");
        box?.scrollIntoView({block: "nearest"});
        box?.focus({preventScroll: true});
    });
}
/** 去记一条节拍：换到节拍页，光标在“记一条”里。节拍单独摆着时到那扇窗里。 */
function noteBeat(): void {
    if (away("beats")) {
        plot.callToAdd();
        return;
    }
    showPane("beats");
    focusAddBeat();
}
function onGuideGo(to: "draft" | "beats" | "note"): void {
    if (to === "draft") writeDraft();
    else if (to === "note") focusAddBeat();
    else noteBeat();
}
/** 没接模型，先自己记：说明收起，换到节拍页、光标进“记一条”。 */
function noteSelf(): void {
    split.fold();
    noteBeat();
    if (scroller.value !== null) setTimeout(() => boxOf("[data-cheat-add-text]")?.scrollIntoView({block: "nearest"}), motionMs(scroller.value, "--motion-move"));
}
// 刚新建的一章打开以后，光标直接进粗纲：新建完接着就写，不用再点一次。
watch(() => session.fresh.value !== null && session.fresh.value === chapterId.value && slot.value?.phase === "ready" && chapter.value !== null, (ready) => {
    if (!ready) return;
    session.fresh.value = null;
    writeDraft();
}, {flush: "post"});
/** 手里拿着单独摆着的一张停在面板上：先翻到它那一页，看得见松手落在哪。 */
watch(() => props.places?.returning ?? null, (card) => {
    if (card !== null) showPane(card === "draft" ? "draft" : PANE_OF[card]);
});

// ── 发给写手的内容紧跟在细纲卡下面；体检收在“更多”里，过期了、有没处理的在按钮上给一个点 ──

const loop = useChapterLoop({
    reads: props.reads, client: props.client, chapterId,
    derivedOutline: computed(() => items.value.map((item) => item.text).join("\n")),
    nameOf: (target) => snapshotName(props.beatsStore, target),
    plannedWords: computed(() => slot.value?.draft.target ?? null),
});
const loopNotice = computed(() => listOf(loop.notices.value.map((notice) => text(LOOP_NOTICE[notice.kind], notice.kind === "checkPending" ? {count: notice.count} : undefined)), text));

const isStale = computed(() => (shown.value === "people" || shown.value === "seeds") && stale[shown.value].value);
/** 细纲、人物、伏笔换成另一章的那一下：方向同纸卡，滚动这时才归零（等的时候画面不动）。 */
const paneSwap = ref({dx: 0, dy: 0, scrolled: 0});
watch(() => (shown.value === "outline" ? outlineView.value.chapter : shown.value === "people" ? peopleView.value.chapter : shown.value === "seeds" ? seedsView.value.chapter : null), (now, before) => {
    if (now === null || before === null) return;
    paneSwap.value = {dx: 0, dy: chapterSwap.value.dy, scrolled: scroller.value?.scrollTop ?? 0};
    void nextTick(toTop);
});
const loopOpen = ref(false);
const briefOpen = ref(false);
const briefDrawerId = useId();
const briefDrawerEl = useTemplateRef<HTMLElement>("briefDrawerEl");
let briefReturnFocus: HTMLElement | null = null;
watch(pane, (now) => {
    if (now !== "outline") briefOpen.value = false;
});
watch(briefOpen, (open) => {
    if (open) {
        briefReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        void nextTick(() => {
            briefDrawerEl.value?.querySelector<HTMLElement>("[data-brief-close]")?.focus({preventScroll: true});
        });
    } else if (briefReturnFocus !== null) {
        const target = briefReturnFocus.isConnected ? briefReturnFocus : root.value?.querySelector<HTMLElement>("[data-brief-toggle]") ?? null;
        briefReturnFocus = null;
        void nextTick(() => target?.focus({preventScroll: true}));
    }
});
function onDrawerEsc(event: KeyboardEvent): void {
    if (!briefOpen.value || event.key !== "Escape" || event.defaultPrevented || isComposing(event)) return;
    event.preventDefault();
    briefOpen.value = false;
}
onMounted(() => document.addEventListener("keydown", onDrawerEsc));
onBeforeUnmount(() => document.removeEventListener("keydown", onDrawerEsc));
watch(chapterId, (next, previous) => {
    briefOpen.value = false;
    if (next === null || previous == null) return;
    // 往后翻从下面来，往前翻从上面来，和目录里的先后一致。
    const order = (id: string): number => idx.value.chapterById.get(id)?.order ?? 0;
    chapterSwap.value = {dx: 0, dy: order(next) >= order(previous) ? SHIFT : -SHIFT, scrolled: scroller.value?.scrollTop ?? 0};
    if (shown.value === "draft" || shown.value === "beats") void nextTick(toTop);
});
// 第一次读到：占位的位置上淡入。
watch(() => loaded.value && chapter.value !== null, (ready) => {
    if (ready) void nextTick(() => main.value !== null && playContentEnter(main.value));
});
/** 打开时很快就读到的不画占位。 */
const slow = ref(false);
const slowTimer = setTimeout(() => (slow.value = true), PATIENCE_MS);
onBeforeUnmount(() => clearTimeout(slowTimer));

/** 粗纲卡右上角写字数；空的不写。 */
const draftCount = computed(() => {
    const words = [...(slot.value?.draft.text ?? "").replace(/\s+/gu, "")].length;
    return words === 0 ? null : text("cheat.words", {count: words});
});
/** 节拍卡右上角始终看得见有几条、写了几条。 */
const beatsCount = computed(() => (items.value.length === 0 ? text("cheat.beatsZero") : text("cheat.beatsCount", {total: items.value.length, written: written.value})));

const root = useTemplateRef<HTMLElement>("root");
/** 细纲里算数的节拍；设想、待定的不写，也就不等它。 */
const outlined = computed(() => {
    const outline = plot.outlineReads.value.value;
    if (outline === null || outline.chapter !== chapterId.value) return null;
    const read = new Map(items.value.map((item) => [item.beatId, item]));
    return outline.groups.flatMap((group) => group.beats.flatMap((beat) => {
        const item = read.get(beat.beat);
        // 对上正文时世界不收、整条先待定的，还是写到了的那条。
        return beat.idea || (beat.held && item?.stuck !== true) ? [] : [{id: beat.beat, written: item?.state === "written", retired: item?.retired === true, stuck: item?.stuck === true}];
    }));
});
/** 右岛收起时这里还挂着，要量一下露没露着。 */
const dockSpeaks = (): boolean => items.value.length > 0 && dock.speaks() && (root.value?.getBoundingClientRect().width ?? 0) > 0 && root.value?.checkVisibility() === true;
const WRITE_ICON = {write: "i-lucide-feather", match: "i-lucide-text-search", retry: "i-lucide-rotate-ccw"} as const satisfies Readonly<Record<WriteAction, string>>;
const WRITE_NOTE = {write: "cheat.write.moreNote", match: "cheat.write.matchNote", retry: "cheat.write.retryNote"} as const satisfies Readonly<Record<WriteAction, string>>;
const writeWays = computed<DropdownMenuItemData[]>(() => writeActions.value.slice(1).map((action) => ({id: action, label: writeLabel(action), description: text(WRITE_NOTE[action]), iconClass: WRITE_ICON[action]})));
/** 节拍、细纲两页说写正文与对上正文的全部状态；粗纲页只在正在对时借去说一句。 */
const onBeats = computed(() => pane.value === "beats" || pane.value === "outline");
const writeSaid = computed(() => {
    if (onBeats.value) return writeStatus.value;
    if (pane.value === "draft" && writeStatus.value !== null && writeStatus.value.tone === "busy" && MATCH_STATUS.has(writeStatus.value.id)) return writeStatus.value;
    return null;
});

// ── 稿子页的来去；开写之前交代的那一格 ──

const prewriteOpen = ref(false);
const dockBar = useTemplateRef<HTMLElement>("dockBar");
const proseUsable = computed(() => props.writing !== null);
/** 一版都没写出来就回节拍：那句交代放回“交代”里，不用重写。 */
function leaveFailed(): void {
    const kept = prose.notice.value?.kept ?? "";
    if (kept !== "" && prewrite.value === "") prewrite.value = kept;
    prose.dismiss();
    showPane("beats");
}
// 这一章没有稿子（换到了没写过的章、没写出来又说了知道了）：这一页没有了，回到写之前的那一页。
watch(() => pane.value === "prose" && loaded.value && chapter.value !== null && prose.known.value && !prose.available.value, (gone) => {
    if (gone) showPane(items.value.length > 0 ? "beats" : "draft");
});
// 离开这一页、收起右岛时，稿纸回到正文：只有在这一页上翻看时才画别的版。
watch(pane, (_now, before) => {
    if (before === "prose") prose.leave();
});
let islandObserver: ResizeObserver | null = null;
onMounted(() => {
    if (!proseUsable.value || typeof ResizeObserver !== "function" || root.value === null) return;
    islandObserver = new ResizeObserver(([entry]) => {
        if (entry !== undefined && entry.contentRect.width === 0 && pane.value === "prose") prose.leave();
    });
    islandObserver.observe(root.value);
});
onBeforeUnmount(() => {
    islandObserver?.disconnect();
    if (pane.value === "prose") prose.leave();
});

/** 开始写正文或对上正文时收起早先的“拆出 N 条”和“刚改了什么”，不挡住正在写、写好了与对上几条。 */
function startWrite(action: WriteAction): void {
    split.fold();
    writes.hush();
    prewriteOpen.value = false;
    runWrite(action, {instruction: prewrite.value, review: session.polish.value});
}
// 正在写、正在对、刚用了一版或刚对上正文时，早先的编辑回话不再挡在底栏前面。
watch(() => writeStatus.value?.tone === "busy" || writeStatus.value?.id === "matched" || writeStatus.value?.id === "used", (active) => {
    if (active) writes.hush();
}, {flush: "sync"});
useKeepFocus(() => root.value);
/** 拆的时候什么时候跟着滚在 `use-split-live.ts`；底栏此刻说哪件事在 `use-dock.ts`。 */
const splitPanel = useSplitPanel({plot, front: computed(() => (pane.value === "draft" ? "draft" : pane.value === "beats" ? "items" : null)), detached, beatsAway: computed(() => away("beats")), root, scroller});
const {strip} = splitPanel;
/** 没拆成，而说明在作者此刻看不到的节拍页上：底栏说一句，带一条过去的路。 */
const failedElsewhere = computed(() => strip.value !== null && pane.value !== "draft" && pane.value !== "beats" && pane.value !== "prose");
const dock = useDock({
    plot, detached, outdated: splitPanel.outdated, elsewhere: failedElsewhere, status: writeSaid, reply,
    page: computed(() => (pane.value === "draft" || pane.value === "outline" || pane.value === "prose" ? pane.value : pane.value === "beats" ? "items" : null)),
});
const {turn: said, key: dockKey, drafted, stepless} = dock;
const dockCount = computed(() => {
    const [total, noted] = [items.value.length, onBeats.value ? noteCards.value.size : 0];
    // 空节拍页卡片下面已有引导，底栏不再重复说“这一章还没有节拍”。
    if (total === 0) return null;
    const count = written.value === 0 ? text("cheat.dockCount", {total}) : text("cheat.dockWritten", {total, written: written.value});
    return noted === 0 ? count : [count, text("cheat.note.count", {count: noted})].join(text("fmt.dot"));
});
/** 粗纲拆好、节拍有了，接着去看汇总出来的细纲；细纲单独摆着时就在眼前，不用去。 */
const toOutline = computed(() => (items.value.length === 0 || away("outline") ? null : {id: "outline", label: text("cheat.goOutline"), run: () => showPane("outline")}));
const next = computed(() => {
    if (failedElsewhere.value && !onBeats.value) return {id: "failure", label: text("cheat.split.look"), run: () => showPane("beats")};
    if (dock.leads.value || pane.value === "prose") return null;
    if (onBeats.value) {
        // 拆的时候又改了粗纲：说完拆了几条，接着就能更新；拆失败且已有节拍时（stepless）照常给写正文或对上正文。
        if (splitPanel.outdated.value && !stepless.value) return {id: "update", label: text("cheat.split.update"), run: () => split.start()};
        if (waitsInProse.value) return {id: "prose-page", label: text("cheat.prose.look"), run: () => showPane("prose")};
        const action = writeActions.value[0];
        if (action !== undefined) return {id: action === "match" || action === "retry" ? "match" : "prose", label: writeLabel(action), icon: WRITE_ICON[action], run: () => startWrite(action)};
        if (pane.value === "beats" && items.value.length === 0 && !detached.value && split.available && split.behind.value && !split.plan.value.before) {
            return {id: "split", label: text("cheat.split.start"), primary: true, run: () => split.start()};
        }
        return null;
    }
    if (pane.value === "draft") {
        if (items.value.length > 0) return toOutline.value;
        return away("beats") ? null : {id: "note", label: text("cheat.noteFirst"), run: noteBeat};
    }
    return null;
});
/** 人物、伏笔两页平时没有要接着做的，不留一条空底栏；空节拍页既无状态也无按钮时不留空底栏；粗纲单独摆着时粗纲页自己的底栏在那边。 */
const docked = computed(() => (pane.value === "prose" ? prose.available.value : failedElsewhere.value) || (pane.value === "draft" && (!detached.value || reply.value !== null)) || (pane.value === "outline" && (items.value.length > 0 || reply.value !== null)) || (pane.value === "beats" && (said.value !== "count" || dockCount.value !== null || next.value !== null)));

// ── 第一次写一章与空节拍页的指引（都放在卡片下面空白处） ──

const guided = computed(() => props.firstChapter?.pending.value === true && loaded.value && items.value.length === 0 && !live.splitting.value && strip.value === null);
const emptyBeatsGuide = computed(() => !guided.value && shown.value === "beats" && loaded.value && items.value.length === 0 && !live.working.value && !live.splitting.value && strip.value === null && !away("beats"));
const guideAt = computed((): GuideAt => {
    if (shown.value === "draft") return draftHasText.value ? "drafted" : "rough";
    if (shown.value === "beats") return draftHasText.value ? "beats-drafted" : "beats";
    // 稿子页与设定页不画 plot 首次指引：稿子页已动笔，设定页自有空态引导。
    return shown.value === "prose" || shown.value === "canon" ? "beats" : shown.value;
});

// ── 菜单 ──

const loopShown = computed(() => loopOpen.value && (pane.value === "draft" || pane.value === "beats"));
const moreItems = computed<DropdownMenuItemData[]>(() => [
    {id: "note", label: text("cheat.addBeatMenu"), iconClass: "i-lucide-plus", disabled: readonlyReason.value !== null},
    {id: "author-note", label: text("cheat.note.menu"), iconClass: "i-lucide-pen-line", disabled: readonlyReason.value !== null},
    ...(drafts.available ? [{id: "meta", label: text("cheat.editMeta"), iconClass: "i-lucide-sliders-horizontal"}] : []),
    ...(loop.check.available ? [{id: "loop", label: text(loopShown.value ? "cheat.closeLoop" : "cheat.openLoop"), iconClass: "i-lucide-scan-search", ...(loopNotice.value === "" ? {} : {description: loopNotice.value})}] : []),
    {id: "sep", label: "", separator: true},
    ...(props.draftPlace === null || !drafts.available ? [] : [{id: "place", label: text("cheat.placeMenu"), iconClass: "i-lucide-layout-panel-top", children: draftPlaceItems(props.draftPlace, text)}]),
    ...(props.places?.available !== true ? [] : [{id: "cards", label: text("cheat.cardsMenu"), iconClass: "i-lucide-picture-in-picture-2", children: cardPlaceItems(props.places, text)}]),
    ...lineItems.value,
    ...(props.onOpenSplitSettings === undefined || !split.available ? [] : [{id: "split-settings", label: text("cheat.splitSettings"), iconClass: "i-lucide-settings-2"}]),
    {id: "elsewhere", label: text("cheat.elsewhere"), iconClass: "i-lucide-compass", children: [
        ...(props.follow === null ? [{id: "split", label: text("cheat.openArrange"), iconClass: "i-lucide-columns-3"}] : []),
        {id: "net", label: text("cheat.netShort"), iconClass: "i-lucide-network", disabled: items.value.length === 0},
        {id: "ledger", label: text("cheat.ledger"), iconClass: "i-lucide-flag"},
        ...(props.onOpenSecrets === undefined ? [] : [{id: "secrets", label: text("cheat.whoKnows"), iconClass: "i-lucide-users"}]),
    ]},
]);
const moreLabel = computed(() => (loopNotice.value === "" ? text("cheat.more") : text("fmt.labeled", {label: text("cheat.more"), value: loopNotice.value})));
const loopBox = useTemplateRef<HTMLElement>("loopBox");
/** 展开完才知道有多高：条目多时它在视口外面，滚到看得见。 */
function showLoop(): void {
    const box = loopBox.value;
    if (box !== null) box.scrollIntoView({block: "nearest", behavior: motionMs(box, "--motion-move") > 0 ? "smooth" : "auto"});
}
function onMore(id: string): void {
    if (props.draftPlace !== null && pickDraftPlace(props.draftPlace, id)) return;
    if (props.places !== null && pickCardPlace(props.places, id)) return;
    if (pickLine(id)) return;
    if (id === "note") noteBeat();
    else if (id === "author-note") {
        // 两页上是同一份：停在细纲就写在细纲上，别处去节拍。那张卡单独摆着时，光标到那扇窗里去。
        const at = pane.value === "outline" || (away("outline") && !away("beats")) ? "outline" : "beats";
        if (!away(at)) showPane(at);
        notes.write({kind: "chapter"}, at);
    }
    else if (id === "split") props.onOpenArrangeSplit(chapterId.value ?? undefined);
    else if (id === "split-settings") props.onOpenSplitSettings?.();
    else if (id === "ledger") props.onOpenLedger();
    else if (id === "secrets") props.onOpenSecrets?.();
    else if (id === "net") {
        const beat = expanded.value ?? items.value[0]?.beatId;
        if (beat !== undefined) onAction("net", beat);
    } else if (id === "loop") {
        loopOpen.value = !loopShown.value;
        if (pane.value !== "draft" && pane.value !== "beats") showPane(items.value.length > 0 ? "beats" : "draft");
    } else if (id === "meta") {
        if (pane.value !== "draft" && pane.value !== "beats") showPane(items.value.length > 0 ? "beats" : "draft");
        metaOpen.value = true;
    }
}

/** 没有章可看时给几章直接选。 */
const quickChapters = computed(() => beatState.value.chapters.filter((item) => item.order > 0).slice(0, 8));
</script>

<template>
    <div ref="root" class="ccv-root cp-scope" tabindex="-1" data-plot-chapter-cheat :data-cheat-chapter="chapterId ?? ''" @keydown="plot.onHistoryKey($event, root)">
        <!-- 面板头给了位置就送进去；没有（几个视图叠成标签、编排景的右岛）时画在自己顶上。 -->
        <header v-show="headAt === null && chapter !== null" class="ccv-head">
            <Teleport v-if="headAt !== null" :to="headAt.title"><span :class="chapter === null ? undefined : 'sr-only'" :data-panel-title-sr="chapter === null ? undefined : ''">{{ text("cheat.title") }}</span></Teleport>
            <Teleport :to="headAt?.tabs ?? 'body'" :disabled="headAt === null">
                <div v-if="chapter !== null" ref="tabStrip" class="ccv-tabs cp-scope" :role="compactTabs ? undefined : 'tablist'" :aria-label="text('cheat.title')" :data-tab-mode="tabMode" :data-icon-tier="iconTier" :data-compact="compactTabs ? '' : undefined" data-cheat-tabs>
                    <DropdownMenu v-if="compactTabs" :items="compactTabItems" align="start" @select="(id: string) => pickTab(id as CheatPane)">
                        <button type="button" class="ccv-tab ccv-tab--picker nb-ui-focus-ring" :aria-label="text('cheat.tabPicker')" data-cheat-tab-picker :data-tab-value="activeTab.value">
                            <span class="ccv-tab__plate nb-ui-plate" aria-hidden="true" />
                            <span class="ccv-tab__icon" :class="activeTab.icon" aria-hidden="true" />
                            <span>{{ activeTab.label }}</span>
                            <span v-if="activeTab.count !== undefined" class="ccv-tab__count">{{ activeTab.count }}</span>
                            <Transition name="cp-pop"><i v-if="hiddenAlertDot !== null" class="ccv-tab__dot" :data-kind="hiddenAlertDot.dotKind" role="img" :aria-label="hiddenAlertDot.dot!" :title="hiddenAlertDot.dot!" data-cheat-dot /></Transition>
                            <span class="ccv-tab__chevron i-lucide-chevron-down" aria-hidden="true" />
                        </button>
                    </DropdownMenu>
                    <template v-else>
                        <template v-for="tab in tabs" :key="tab.value"><i v-if="tab.value === 'prose'" class="ccv-tab-sep" aria-hidden="true" /><Tooltip :text="tabHint(tab)" side="bottom" :delay="220" :disabled="tabMode !== 'icon'"><button type="button" role="tab" class="ccv-tab nb-ui-focus-ring" :aria-selected="pane === tab.value" :aria-label="tabMode === 'icon' ? tabHint(tab) : undefined" :tabindex="pane === tab.value ? 0 : -1" :data-tab-value="tab.value" @click="pickTab(tab.value)" @pointerenter="warm(tab.value)" @focus="warm(tab.value)" @keydown="onTabKey"><span v-if="pane === tab.value" class="ccv-tab__plate nb-ui-plate" aria-hidden="true" data-cheat-tab-plate /><span class="ccv-tab__icon" :class="tab.icon" aria-hidden="true" /><span v-if="tabMode === 'full'" class="ccv-tab__label nb-ui-bold-stable" :data-label="tab.label"><span>{{ tab.label }}</span></span><span v-if="tab.count !== undefined" class="ccv-tab__count">{{ tab.count }}</span><Transition name="cp-pop"><i v-if="tab.dot !== null" class="ccv-tab__dot" :data-kind="tab.dotKind" role="img" :aria-label="tab.dot" :title="tabMode === 'icon' ? undefined : tab.dot" data-cheat-dot /></Transition></button></Tooltip></template>
                        <span ref="tabHover" class="nb-ui-hover-slide" aria-hidden="true" />
                    </template>
                </div>
            </Teleport>
            <Teleport :to="headAt?.end ?? 'body'" :disabled="headAt === null">
                <DropdownMenu v-if="chapter !== null" root-class="ccv-more" :items="moreItems" align="end" @select="onMore">
                    <button type="button" class="cp-icon cp-scope cp-hit nb-ui-focus-ring" :aria-label="moreLabel" :title="moreLabel" data-cheat-more><span class="i-lucide-ellipsis" aria-hidden="true" /><Transition name="cp-pop"><i v-if="loopNotice !== '' && !loopShown" class="cp-icon__dot" aria-hidden="true" data-cheat-more-dot /></Transition></button>
                </DropdownMenu>
            </Teleport>
        </header>

        <div v-if="props.reads.connection.value === 'no-project'" class="ccv-state">
            <p>{{ text("page.unbound") }}</p>
        </div>
        <div v-else-if="!loaded && props.beatsStore.error.value !== null" class="ccv-state">
            <ReadFailure :failure="props.beatsStore.error.value" @retry="props.beatsStore.retry()" />
        </div>
        <div v-else-if="!loaded" class="ccv-first" role="status" aria-busy="true">
            <span class="sr-only">{{ text("page.loading") }}</span>
            <Transition name="cp-fade"><div v-if="slow" class="cp-wait cp-stack" aria-hidden="true"><div class="cp-card" /><div class="cp-card" /></div></Transition>
        </div>
        <div v-else-if="chapter === null" class="ccv-state" data-cheat-empty>
            <p class="ccv-state__title">{{ text("cheat.noChapterTitle") }}</p>
            <ul v-if="quickChapters.length > 0" class="ccv-quick">
                <li v-for="item in quickChapters" :key="item.id">
                    <button type="button" class="ccv-quick__item nb-ui-focus-ring" :data-cheat-pick-chapter="item.id" @click="openChapter(item.id)">
                        <span class="ccv-quick__no">{{ item.label }}</span>
                        <span class="truncate">{{ item.title === item.label ? "" : item.title }}</span>
                    </button>
                </li>
            </ul>
            <p v-else>{{ text("cheat.noChapters") }}</p>
        </div>

        <template v-else>
            <div ref="main" class="ccv-main">
                <div ref="scroller" class="ccv-scroll cp-scroll" tabindex="-1" data-cheat-scroll @scroll.passive="splitPanel.onScroll">
                    <div class="ccv-content" role="tabpanel" :aria-label="tabs.find((tab) => tab.value === shown)?.label" :style="swapStyle(swap)" :data-cheat-pane="shown">
                        <!-- 换页时只藏不拆。几页在同一处起，旧的浮着淡出、新的淡入。 -->
                        <Transition name="cp-swap">
                            <div v-show="shown === 'draft'" class="ccv-pane">
                                <button v-if="detached" type="button" class="ccv-away cp-scope nb-ui-focus-ring" :data-returning="draftReturning ? '' : undefined" :style="{height: draftGap}" data-cheat-away="draft" :data-scene-slot="CHAPTER_DRAFT_VIEW" :data-scene-slot-estimated="draftAwayHeight > 0 ? undefined : ''" @click="props.draftPlace?.arrange('stacked')">
                                    <span class="ccv-away__words"><b>{{ text("cheat.draft") }}</b><span>{{ text("cheat.draftAway") }}</span><span class="ccv-away__pull i-lucide-arrow-down-left" aria-hidden="true" /></span>
                                </button>
                                <section v-else-if="drafts.available" ref="draftSheet" class="ccv-sheet cp-card" :style="swapStyle(chapterSwap)" data-cheat-draft-sheet :data-scene-card="draftDetachId">
                                    <ChapterSheetHead :heading="text('cheat.draft')" :chapter="nameOn(chapter.id)" :count="draftCount" :drag-hint="draftDetachId === undefined ? null : text('cheat.dragOut')" :data-scene-detach="draftDetachId" />
                                    <Transition name="nb-ui-expand">
                                        <div v-if="strip !== null && shown === 'draft'" class="nb-ui-expand"><div><ChapterSplitStrip :code="strip" :on-draft="true" @back="writeDraft()" @note="noteSelf()" @models="props.onOpenModels()" @dismiss="split.fold()" /></div></div>
                                    </Transition>
                                    <div ref="draftLeaves" class="ccv-leaves">
                                        <Transition name="cp-swap">
                                            <div :key="chapter.id" class="ccv-leaf">
                                                <template v-for="id in [chapter.id]" :key="id">
                                                    <ChapterMetaOf v-if="metaOpen && shown === 'draft'" :plot="plot" :chapter-id="id" />
                                                    <ChapterDraftLeaf
                                                        :model-value="slot?.draft.text ?? ''"
                                                        :names="names"
                                                        :people="people"
                                                        :disabled="slot?.phase !== 'ready'"
                                                        :highlight="quoted"
                                                        :caret="slot?.caret ?? null"
                                                        @leave="(caret) => drafts.keepCaret(id, caret)"
                                                        @update:model-value="(words) => drafts.edit(id, {text: words})"
                                                        @blur="drafts.flush(id)"
                                                        @save="saveAndSplit(id)"
                                                        @open-name="openName"
                                                    />
                                                </template>
                                            </div>
                                        </Transition>
                                    </div>
                                </section>
                                <section v-else class="ccv-sheet cp-card" data-cheat-draft-sheet>
                                    <ChapterSheetHead :heading="text('cheat.draft')" :chapter="nameOn(chapter.id)" />
                                    <p class="cp-blank">{{ text("cheat.draftUnreadable") }}</p>
                                </section>
                            </div>
                        </Transition>
                        <Transition name="cp-swap">
                            <div v-show="shown === 'beats'" class="ccv-pane">
                                <ChapterCard card="beats" class="ccv-sheet" :style="swapStyle(chapterSwap)" data-cheat-beats-sheet>
                                    <template #sheet="{attrs}">
                                        <ChapterSheetHead
                                            v-bind="attrs"
                                            :heading="text('cheat.items')"
                                            :chapter="nameOn(chapter.id)"
                                            :count="beatsCount"
                                            :drag-hint="attrs['data-scene-detach'] === undefined ? null : text('cheat.dragOut')"
                                        />
                                    </template>
                                    <Transition name="nb-ui-expand">
                                        <div v-if="strip !== null && shown === 'beats'" class="nb-ui-expand"><div><ChapterSplitStrip :code="strip" :on-draft="false" :retry-disabled="readonlyReason !== null" @back="writeDraft()" @retry="split.start(split.plan.value.pending === 0)" @note="noteSelf()" @models="props.onOpenModels()" @dismiss="split.fold()" /></div></div>
                                    </Transition>
                                    <div ref="beatsLeaves" class="ccv-leaves">
                                        <Transition name="cp-swap">
                                            <div :key="chapter.id" class="ccv-leaf">
                                                <ChapterBeatsLeaf v-for="id in [chapter.id]" :key="id" :plot="plot" :chapter-id="id" />
                                            </div>
                                        </Transition>
                                    </div>
                                </ChapterCard>
                            </div>
                        </Transition>
                        <!-- 第一次去才挂上。写在里层：`v-if` 与 `v-show` 同在一个元素上时 Vue 会把进出各放两遍。 -->
                        <Transition name="cp-swap">
                            <div v-show="shown === 'outline'" class="ccv-pane">
                                <template v-if="visited.has('outline')">
                                    <ChapterCard card="outline" class="ccv-sheet ccv-sheet--script" :style="swapStyle(paneSwap)" data-cheat-outline-sheet>
                                        <template #sheet="{attrs}">
                                            <ChapterSheetHead v-bind="attrs" variant="script" :heading="text('cheat.tabOutline')" :chapter="nameOn(outlineView.chapter)" :count="outlineCount" :drag-hint="attrs['data-scene-detach'] === undefined ? null : text('cheat.dragOut')">
                                                <template #actions>
                                                    <IconButton size="xs" icon-class="i-lucide-pen-line" :disabled="readonlyReason !== null" :title="readonlyReason ?? text('cheat.note.onChapterOutline')" :aria-label="text('cheat.note.onChapterOutline')" data-no-drag data-cheat-outline-head-note @click.stop="notes.write({kind: 'chapter'}, 'outline')" />
                                                </template>
                                            </ChapterSheetHead>
                                        </template>
                                        <ChapterOutlineLeaf :plot="plot" />
                                    </ChapterCard>
                                    <!-- 退居细纲卡尾的一行极简触发条：0px 干扰日常阅读，点击展开面板内完整抽屉。 -->
                                    <Transition :css="false" v-bind="ROW_MOTION"><ChapterBriefCard v-if="loop.brief.available && !stale.outline.value && (outlineView.data?.groups.length ?? 0) > 0" v-model:open="briefOpen" mode="bar" :panel-id="briefDrawerId" class="ccv-brief" :active="shown === 'outline' && !stale.outline.value" :state="loop.brief" :beat-text="(beat) => items.find((item) => item.beatId === beat)?.text ?? null" /></Transition>
                                </template>
                            </div>
                        </Transition>
                        <Transition name="cp-swap">
                            <div v-show="shown === 'people'" class="ccv-pane" :class="{'cp-held': isStale}" :inert="isStale" :style="swapStyle(paneSwap)">
                                <template v-if="visited.has('people')">
                                    <Transition name="cp-swap">
                                        <ChapterPeoplePane :key="viewKey(peopleView)" v-model:actor="actor" v-model:whole-book="wholeBook" :data="peopleView.data" :phase="peopleReads.phase.value" :people="people" :present="peopleView.present" :secret="secret" :items-of="peopleView.itemsOf" @show-items="(person) => plot.go({to: 'items', person})" @open-entry="(id) => props.onOpenEntry?.(id)" />
                                    </Transition>
                                </template>
                            </div>
                        </Transition>
                        <Transition name="cp-swap">
                            <div v-show="shown === 'canon'" class="ccv-pane" :class="{'cp-held': canon.held.value}" :inert="canon.held.value" :style="swapStyle(paneSwap)">
                                <template v-if="visited.has('canon')">
                                    <ChapterCanonPane
                                        ref="canonPaneRef"
                                        :data="canon.data.value"
                                        :phase="canon.phase.value"
                                        @locate-prose="locateCanonHit"
                                        @open-entry="(id) => props.onOpenEntry?.(id)"
                                        @new-entry="props.onNewEntry?.()"
                                        @retry="canon.retry()"
                                    />
                                </template>
                            </div>
                        </Transition>
                        <Transition name="cp-swap">
                            <div v-show="shown === 'seeds'" class="ccv-pane" :class="{'cp-held': isStale}" :inert="isStale" :style="swapStyle(paneSwap)">
                                <template v-if="visited.has('seeds')">
                                    <Transition name="cp-swap">
                                        <ChapterSeedsPane :key="viewKey(seedsView)" :data="seedsView.data" :phase="seeds.phase.value" :decisions="seedsView.decisions" :wants="seedsView.wants" :save-wants="(words) => instruct({readerChange: words})" :typed="session.typing.value[`wants:${seedsView.chapter}`] ?? null" @update:typed="(words) => keepTyping(session, `wants:${seedsView.chapter}`, words)" :blocked="readonlyReason" :chapter-no="chapterNo" @open-ledger="props.onOpenLedger()" @open-decisions="props.onOpenDecisions()" :chapter-title="chapterFull" />
                                    </Transition>
                                </template>
                            </div>
                        </Transition>
                        <Transition name="cp-swap">
                            <div v-show="shown === 'prose'" class="ccv-pane" :inert="!prose.settled.value" :style="swapStyle(paneSwap)">
                                <ChapterProsePane v-if="visited.has('prose') && prose.available.value" :shown="shown === 'prose'" :prose="prose" :chapter="nameOn(chapter.id)" :blocked="readonlyReason" @back="leaveFailed()" @settings="(which, focus) => props.writing?.openSettings(which, focus)" />
                                <div v-else-if="shown === 'prose'" class="cp-wait" aria-hidden="true"><div class="cp-card" /></div>
                            </div>
                        </Transition>
                        <Transition name="nb-ui-expand" @after-enter="showLoop">
                            <div v-if="loopOpen && (shown === 'draft' || shown === 'beats')" class="nb-ui-expand"><div>
                                <div ref="loopBox" class="ccv-loop cp-card" data-cheat-loop>
                                    <ChapterLoop :check="loop.check" :chapter-id="chapter.id" :on-open-models="props.onOpenModels" />
                                </div>
                            </div></div>
                        </Transition>
                        <Transition :css="false" v-bind="ROW_MOTION">
                            <ChapterFirstGuide v-if="(guided && shown !== 'prose' && shown !== 'canon') || emptyBeatsGuide" :at="guideAt" :flow="guided" :split="split.available" @go="onGuideGo" />
                        </Transition>
                    </div>
                </div>
                <OverlayScrollbar :target="scroller" />

                <!-- 面板内「发给写手的内容」完整抽屉（仅展开时覆盖右栏主体） -->
                <Transition name="ccv-drawer-fade">
                    <div v-if="briefOpen && shown === 'outline' && loop.brief.available" class="ccv-brief-backdrop" data-brief-backdrop @click="briefOpen = false" />
                </Transition>
                <Transition name="ccv-drawer-slide">
                    <div v-if="briefOpen && shown === 'outline' && loop.brief.available" ref="briefDrawerEl" class="ccv-brief-drawer" role="dialog" :aria-label="text('loop.brief.title')" data-brief-drawer>
                        <ChapterBriefCard
                            v-model:open="briefOpen"
                            mode="drawer"
                            :panel-id="briefDrawerId"
                            :active="true"
                            :state="loop.brief"
                            :beat-text="(beat) => items.find((item) => item.beatId === beat)?.text ?? null"
                        />
                    </div>
                </Transition>
            </div>

            <Transition name="nb-ui-expand">
                <div v-if="!detached && slot !== null && slot.theirs !== null" class="ccv-clash nb-ui-expand"><ChapterDraftClash :mine="slot.draft" :theirs="slot.theirs" @keep="(choice) => drafts.resolve(chapter!.id, choice)" /></div>
            </Transition>

            <Transition name="nb-ui-expand">
                <div v-if="(pane === 'draft' || onBeats) && !detached && (splitGone.length > 0 || splitOpen)" class="ccv-clash nb-ui-expand"><ChapterSplitPanel :done="splitOpen ? splitDone : null" :gone="splitGone" :text-of="(beat) => beatTexts.get(beat) ?? null" :name-of="entryName" :failure="split.failure.value" :working="split.working.value" :blocked="readonlyReason" @drop="split.drop" @settle="split.settle" /></div>
            </Transition>

            <Transition name="nb-ui-expand">
                <div v-if="docked" class="ccv-dock nb-ui-expand"><div>
                    <ChapterProseDock v-if="said === 'prose'" v-model="refine" :prose="prose" :blocked="readonlyReason" @back="leaveFailed()" />
                    <footer v-else ref="dockBar" class="cp-dock" :data-said="said === 'write' && writeSaid?.swap === true ? 'used' : undefined">
                        <Transition name="cp-fade">
                            <div :key="dockKey" class="cp-dock__line" role="status" data-cheat-dock>
                                <template v-if="said === 'reply' && reply !== null"><span class="cp-dock__reply" :data-tone="reply.tone" :title="reply.text" data-cheat-undo-notice>{{ reply.text }}</span><button v-if="reply.undo !== null" type="button" class="cp-dock__act cp-hit nb-ui-focus-ring" :disabled="readonlyReason !== null" :title="readonlyReason ?? text('fmt.labeled', {label: text('cheat.takeBack'), value: reply.undo})" data-cheat-undo @click="plot.stepHistory('undo', root)">{{ text("cheat.takeBack") }}</button></template>
                                <ChapterSplitNote v-else-if="said === 'split' && splitDone !== null" v-model:open="splitOpen" :done="splitDone" :blocked="readonlyReason" :outline="pane === 'beats' && toOutline !== null" @outline="showPane('outline')" @hold="split.hold" @undo="plot.stepHistory('undo', root)" />
                                <template v-else-if="said === 'write' && writeSaid !== null">
                                    <span class="cp-dock__state" :data-tone="writeSaid.tone" :title="writeSaid.text" :data-cheat-write="writeSaid.id"><i aria-hidden="true" /><span>{{ writeSaid.text }}</span></span>
                                    <button v-if="writeSaid.undo != null" type="button" class="cp-dock__act cp-hit nb-ui-focus-ring" :class="{'cp-dock__act--link': writeSaid.swap === true}" :disabled="readonlyReason !== null || writeSaid.undoing" :title="readonlyReason ?? undefined" data-cheat-undo-match @click="writeSaid.undo()">{{ text(writeSaid.id === "matched" ? "cheat.write.undoMatch" : "cheat.prose.undo") }}</button>
                                    <button v-if="writeSaid.swap === true && prose.count.value > 1" type="button" class="cp-dock__act cp-dock__act--link cp-hit nb-ui-focus-ring" data-cheat-swap @click="showPane('prose')">{{ text("cheat.prose.switch") }}</button>
                                </template>
                                <template v-else-if="said === 'elsewhere'"><span class="cp-dock__state" data-tone="warn" :title="text('cheat.split.failedElsewhere')" data-cheat-split-elsewhere><i aria-hidden="true" /><span>{{ text("cheat.split.failedElsewhere") }}</span></span><button v-if="onBeats" type="button" class="cp-dock__act cp-hit nb-ui-focus-ring" data-cheat-split-look @click="showPane('beats')">{{ text("cheat.split.look") }}</button></template>
                                <ChapterDraftDock v-if="drafted" :key="chapter.id" :drafts="drafts" :chapter-id="chapter.id" :has-beats="items.length > 0" :reason="(failure) => formatBeatFailure(failure, snapshot)" :split="split" :blocked="readonlyReason" :replied="said !== 'draft'" :stepless="stepless" :counted="pane === 'beats'" :outline="pane === 'draft' && toOutline !== null" @outline="showPane('outline')" />
                                <span v-else-if="said === 'count' && dockCount !== null" class="cp-dock__state" :data-tone="items.length > 0 ? 'ok' : undefined" :title="dockCount" data-cheat-count><i aria-hidden="true" /><span>{{ dockCount }}</span></span>
                            </div>
                        </Transition>
                        <Transition name="cp-fade">
                            <span v-if="next !== null && 'icon' in next" :key="next.id" class="cp-dock__write">
                                <ChapterPrewrite v-if="writeActions.includes('write')" v-model="prewrite" v-model:open="prewriteOpen" v-model:polish="session.polish.value" :dock="dockBar" :blocked="readonlyReason" @start="startWrite('write')" />
                                <span class="cp-dock__split">
                                    <DropdownMenu v-if="writeWays.length > 0" :items="writeWays" align="end" @select="(way: string) => startWrite(way as WriteAction)">
                                        <button type="button" class="cp-dock__ways cp-hit nb-ui-focus-ring" :disabled="readonlyReason !== null" :title="text('cheat.write.ways')" :aria-label="text('cheat.write.ways')" data-cheat-write-ways><span class="i-lucide-chevron-down" aria-hidden="true" /></button>
                                    </DropdownMenu>
                                    <button type="button" class="cp-dock__go nb-ui-focus-ring" :class="{'cp-dock__go--main': !prewriteOpen, 'cp-dock__go--icon': prewriteOpen}" :disabled="readonlyReason !== null" :title="readonlyReason ?? undefined" :data-cheat-next="next.id" @click="next.run()"><span :class="next.icon" aria-hidden="true" />{{ next.label }}</button>
                                </span>
                            </span>
                            <button v-else-if="next !== null && 'primary' in next && next.primary" :key="next.id" type="button" class="cp-dock__go ccv-go-primary nb-ui-focus-ring" :disabled="readonlyReason !== null" :title="readonlyReason ?? undefined" data-cheat-split="split" @click="(event) => event.detail <= 1 && next?.run()">{{ next.label }}</button>
                            <button v-else-if="next !== null" :key="next.id" type="button" class="cp-dock__go nb-ui-focus-ring" :data-cheat-next="next.id" @click="next.run()">{{ next.label }}</button>
                        </Transition>
                    </footer>
                </div></div>
            </Transition>

            <ChapterBeatEditor :plot="plot" />
            <ChapterSwapAsk :prose="prose" />
        </template>
    </div>
</template>

<style scoped>
.ccv-root {
    display: flex;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    flex-direction: column;
    outline: none;
    color: var(--text-main);
    container: chapter-plot / inline-size;
    overflow: hidden;
}

.ccv-head {
    display: flex;
    height: 48px;
    flex: none;
    align-items: center;
    padding: 0 8px 0 10px;
    container-type: inline-size;
}

.ccv-tabs {
    position: relative;
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 1px;
    isolation: isolate;
}

/* 选中的浮纸左缘和下面的纸卡对齐；精致 26px 轻量浮块，与甲稿顶栏同体量。 */
.ccv-tab {
    position: relative;
    display: inline-flex;
    height: 26px;
    flex: none;
    align-items: center;
    gap: 3px;
    padding: 0 5.5px;
    border-radius: var(--radius-button-sm);
    color: var(--text-muted);
    font-size: 11.5px;
    line-height: 18px;
    white-space: nowrap;
    transition: color var(--motion-fast);
}

/* 六页与七页图文态渐进收紧内边距，保证 440px 宽栏下 7 页签含稿子数字完整平铺。 */
.ccv-tabs[data-tab-mode="full"]:has(> .ccv-tab:nth-of-type(6)) > .ccv-tab {
    padding: 0 5px;
    font-size: 11.5px;
}

.ccv-tabs[data-tab-mode="full"]:has(> .ccv-tab:nth-of-type(7)) > .ccv-tab {
    gap: 2.5px;
    padding: 0 3.5px;
    font-size: 11.5px;
}

.ccv-tabs[data-tab-mode="full"]:has(> .ccv-tab:nth-of-type(7)) > .ccv-tab > .ccv-tab__icon {
    width: 12px;
    height: 12px;
}

.ccv-tabs[data-tab-mode="full"]:has(> .ccv-tab:nth-of-type(7)) > .ccv-tab-sep {
    margin: 0 1.5px;
}

.ccv-tab__icon {
    width: 12px;
    height: 12px;
    flex: none;
    color: currentColor;
    opacity: 0.78;
    transition: color var(--motion-fast), opacity var(--motion-fast);
}

.ccv-tab:hover,
.ccv-tab:hover > .ccv-tab__icon {
    color: var(--text-main);
    opacity: 1;
}

.ccv-tab[aria-selected="true"],
.ccv-tab--picker {
    color: var(--text-main);
    font-weight: var(--weight-strong);
}

.ccv-tab[aria-selected="true"] > .ccv-tab__icon,
.ccv-tab--picker > .ccv-tab__icon {
    color: var(--text-main);
    opacity: 1;
}

/* 宽度不足时整体切为纯图标态：同高浮纸、清晰图标、保留稿子数与状态微点，绝不参差。 */
.ccv-tabs[data-tab-mode="icon"] {
    gap: 2px;
}

.ccv-tabs[data-tab-mode="icon"] > .ccv-tab {
    min-width: 30px;
    justify-content: center;
    gap: 2.5px;
    padding: 0 7px;
}

.ccv-tabs[data-tab-mode="icon"] > .ccv-tab > .ccv-tab__icon {
    width: 14.5px;
    height: 14.5px;
    color: currentColor;
}

.ccv-tabs[data-tab-mode="icon"] > .ccv-tab > .ccv-tab__count {
    font-size: 10.5px;
    line-height: 1;
}

.ccv-tab--picker {
    gap: 5px;
    padding: 0 8px 0 9px;
}

.ccv-tab__chevron {
    width: 12.5px;
    height: 12.5px;
    flex: none;
    color: var(--text-muted);
}

.ccv-tab__plate {
    position: absolute;
    z-index: -1;
    border: 1px solid color-mix(in srgb, var(--border-color) 75%, transparent);
    border-radius: inherit;
    background: var(--bg-panel);
    box-shadow: 0 1px 2px color-mix(in srgb, var(--shadow-color) 8%, transparent);
    inset: 0;
}

/* 稿子和前面六页不是一类：中间隔一道短短的竖线。 */
.ccv-tab-sep {
    width: 1px;
    height: 12px;
    flex: none;
    margin: 0 3px;
    background: var(--border-strong);
    opacity: 0.45;
}

.ccv-tab__count {
    color: var(--text-muted);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    font-weight: 400;
}

:is(.ccv-tab[aria-selected="true"], .ccv-tab--picker) > .ccv-tab__count {
    color: var(--accent-text);
}

.ccv-tab__dot {
    width: 5px;
    height: 5px;
    flex: none;
    border-radius: 50%;
    background: var(--status-warning);
}

/* 压在页签右上角，不占宽：点亮、熄掉时页签不挪。收成下拉时还跟在字后面。 */
.ccv-tab:not(.ccv-tab--picker) > .ccv-tab__dot {
    position: absolute;
    top: 5px;
    right: 2px;
}

.ccv-tabs[data-tab-mode="icon"] > .ccv-tab > .ccv-tab__dot {
    top: 4px;
    right: 3px;
}

/* 节拍在别处刚更新过，不是要处理的告警。 */
.ccv-tab__dot:is([data-kind="updated"], [data-kind="live"]) {
    background: var(--accent-main);
}

.ccv-head > :deep(.ccv-more) {
    margin-inline-start: auto;
}

.ccv-state {
    display: flex;
    flex: 1;
    flex-direction: column;
    justify-content: center;
    gap: var(--space-4);
    padding: var(--space-5) 16px;
    color: var(--text-muted);
    font-size: var(--text-sm);
}

.ccv-state__title {
    color: var(--text-main);
    font-weight: var(--weight-medium);
}

.ccv-quick__item {
    display: flex;
    width: 100%;
    min-width: 0;
    gap: var(--space-4);
    padding: 6px 8px;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    text-align: start;
    transition: background-color var(--motion-fast), color var(--motion-fast);
}

.ccv-quick__item:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.ccv-quick__no {
    flex: none;
    font-variant-numeric: tabular-nums;
}

.ccv-main {
    position: relative;
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
}

.ccv-scroll {
    min-height: 0;
    flex: 1;
    outline: none;
    overflow: hidden auto;
    overscroll-behavior: contain;
}

.ccv-content {
    position: relative;
    min-height: 100%;
    padding: 12px 12px 20px;
    /* 旧的那页比新的长：多出来的不撑出滚动条。横向放开，纸边与投影不被切。 */
    overflow-y: clip;
}

.ccv-sheet--script {
    background: var(--cp-paper-script);
    box-shadow: inset 0 0 0 1px var(--cp-sheet-border), var(--cp-sheet-shadow);
}

/* 换着的两页都从这里起；旧的绝对定位，按内边距摆回同一处。 */
.ccv-pane {
    position: relative;
}

.ccv-content > .cp-swap-leave-active {
    position: absolute;
    top: calc(12px - var(--cp-scrolled, 0) * 1px);
    right: 12px;
    left: 12px;
}

@container chapter-plot (max-width: 280px) {
    .ccv-content {
        padding: 8px 8px 16px;
    }

    .ccv-content > .cp-swap-leave-active {
        top: calc(8px - var(--cp-scrolled, 0) * 1px);
        right: 8px;
        left: 8px;
    }
}

.ccv-first {
    position: relative;
    flex: 1;
    padding: 12px 10px;
}

.ccv-leaves {
    position: relative;
}

.ccv-clash,
.ccv-dock {
    flex: none;
}

.ccv-away {
    display: block;
    width: 100%;
    height: 36px;
    margin-bottom: 10px;
    padding: 0 12px;
    border-radius: 10px;
    background: var(--cp-back);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--shadow-color) 8%, transparent);
    color: var(--text-muted);
    font-size: 11.5px;
    text-align: start;
    transition: height var(--motion-move) var(--ease-layout), background-color var(--motion-base), box-shadow var(--motion-base), color var(--motion-fast);
}

.ccv-away:hover {
    background: color-mix(in srgb, var(--cp-back) 45%, var(--bg-panel));
    color: var(--text-secondary);
}

.ccv-away__words {
    display: flex;
    height: 36px;
    align-items: center;
    gap: 6px;
    transition: opacity var(--motion-fast);
}

.ccv-away__words b {
    color: var(--text-main);
    font-size: 12px;
    font-weight: 600;
}

.ccv-away__pull {
    width: 12px;
    height: 12px;
    margin-inline-start: auto;
    opacity: 0.55;
    transition: opacity var(--motion-fast), color var(--motion-fast);
}

.ccv-away:hover .ccv-away__pull {
    color: var(--accent-text);
    opacity: 1;
}

.ccv-away[data-returning] {
    border-radius: 12px;
    background: color-mix(in srgb, var(--cp-back) 70%, var(--bg-panel));
    box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--accent-main) 22%, var(--cp-back));
}

.ccv-away[data-returning] .ccv-away__words {
    opacity: 0;
}

.ccv-sheet {
    position: relative;
    z-index: 2;
}

.ccv-brief {
    margin-top: 14px;
    scroll-margin-top: 12px;
}

.ccv-brief-backdrop {
    position: absolute;
    z-index: 30;
    inset: 0;
    background: color-mix(in srgb, var(--shadow-color) 22%, transparent);
}

.ccv-brief-drawer {
    position: absolute;
    z-index: 35;
    top: 8px;
    right: 6px;
    bottom: 6px;
    left: 6px;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-dialog);
    background: var(--bg-panel);
    box-shadow: var(--elevation-drawer, var(--elevation-popover));
}

.ccv-drawer-fade-enter-active,
.ccv-drawer-fade-leave-active {
    transition: opacity var(--motion-base);
}

.ccv-drawer-fade-enter-from,
.ccv-drawer-fade-leave-to {
    opacity: 0;
}

.ccv-drawer-slide-enter-active,
.ccv-drawer-slide-leave-active {
    transition: transform var(--motion-move) var(--ease-layout), opacity var(--motion-base);
}

.ccv-drawer-slide-enter-from,
.ccv-drawer-slide-leave-to {
    opacity: 0;
    transform: translateY(14px);
}

.ccv-loop {
    margin-top: 10px;
    padding: 4px 14px;
}

.ccv-go-primary {
    background: var(--accent-main);
    box-shadow: none;
    color: var(--text-inverse);
}

.ccv-go-primary:hover:not(:disabled) {
    background: color-mix(in srgb, var(--accent-main) 88%, var(--text-main));
}

.ccv-go-primary:disabled {
    background: var(--cp-wash);
    box-shadow: none;
    color: var(--text-muted);
    cursor: default;
}

/* 纯图标态按容器宽度与 data-icon-tier 渐进收紧间距（同时兼容 Teleport 进 WorkbenchPanelHead 脱离 @container 上下文的场景），
 * 保证 240px 至宽屏每一像素下 6 页与 7 页（含两位数稿子数字与竖线）都完整平铺且不挤右端按钮。 */
.ccv-tabs[data-tab-mode="icon"][data-icon-tier="mid"] {
    gap: 1px;
}

.ccv-tabs[data-tab-mode="icon"][data-icon-tier="mid"] > .ccv-tab {
    min-width: 24px;
    gap: 2px;
    padding: 0 4.5px;
}

.ccv-tabs[data-tab-mode="icon"][data-icon-tier="mid"] > .ccv-tab-sep {
    margin: 0 2px;
}

.ccv-tabs[data-tab-mode="icon"][data-icon-tier="tight"] {
    gap: 0;
}

.ccv-tabs[data-tab-mode="icon"][data-icon-tier="tight"] > .ccv-tab {
    min-width: 17px;
    height: 28px;
    gap: 1px;
    padding: 0 1.5px;
    border-radius: 7px;
}

.ccv-tabs[data-tab-mode="icon"][data-icon-tier="tight"] > .ccv-tab > .ccv-tab__icon {
    width: 13px;
    height: 13px;
}

.ccv-tabs[data-tab-mode="icon"][data-icon-tier="tight"] > .ccv-tab > .ccv-tab__count {
    font-size: 9.5px;
    letter-spacing: -0.02em;
}

.ccv-tabs[data-tab-mode="icon"][data-icon-tier="tight"] > .ccv-tab > .ccv-tab__dot {
    top: 3px;
    right: 1px;
    width: 4.5px;
    height: 4.5px;
}

.ccv-tabs[data-tab-mode="icon"][data-icon-tier="tight"] > .ccv-tab-sep {
    margin: 0 0.5px;
}
</style>
