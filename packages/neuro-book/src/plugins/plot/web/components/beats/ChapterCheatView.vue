<script setup lang="ts">
/**
 * “本章剧情”（同名 .md）：登记成 `workbench.views`，场景里是右岛或浮窗，IDE 模式里停靠或浮动。跟着正在编辑的章走，四页：粗纲
 * （粗纲与节拍两张纸叠着）、细纲、人物、伏笔。合同见 docs/specs/plot/author-ui.md 输出 33 到 38。
 */
import {computed, nextTick, onBeforeUnmount, provide, ref, shallowRef, useTemplateRef, watch} from "vue";
import type {Ref} from "vue";

import {DropdownMenu, OverlayScrollbar} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {motionMs, playContentEnter, useActiveSlide, useHoverSlide} from "@notnotype/nb-ui/composables";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";
import type {ViewHeadSlots} from "nbook/plugins/workbench/shared/contracts";

import {CHAPTER_DRAFT_VIEW, PLOT_CARD_VIEWS} from "../../../shared/sidebar";
import type {PlotCard} from "../../../shared/sidebar";
import type {PlotAuthorClient} from "../../author";
import {CARD_FRAME} from "../../beats/card-frame";
import {CARD_NAMES, cardPlaceItems, pickCardPlace} from "../../beats/card-places";
import type {CardPlaces} from "../../beats/card-places";
import {keepTyping} from "../../beats/chapter-cheat-session";
import type {ProseSpot} from "../../beats/chapter-items";
import {useChapterLoop} from "../../beats/chapter-loop";
import type {LoopNotice} from "../../beats/chapter-loop";
import {snapshotName} from "../../beats/chapter-reads";
import {MATCH_STATUS, useChapterWrite} from "../../beats/chapter-write";
import type {ChapterWriting, WriteAction} from "../../beats/chapter-write";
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
import ChapterCard from "./ChapterCard.vue";
import ChapterCardAway from "./ChapterCardAway.vue";
import ChapterDraftClash from "./ChapterDraftClash.vue";
import ChapterDraftDock from "./ChapterDraftDock.vue";
import ChapterDraftLeaf from "./ChapterDraftLeaf.vue";
import ChapterFirstGuide from "./ChapterFirstGuide.vue";
import type {GuideAt} from "./ChapterFirstGuide.vue";
import ChapterLoop from "./ChapterLoop.vue";
import ChapterMetaOf from "./ChapterMetaOf.vue";
import ChapterOutlineLeaf from "./ChapterOutlineLeaf.vue";
import ChapterPeoplePane from "./ChapterPeoplePane.vue";
import ChapterSeedsPane from "./ChapterSeedsPane.vue";
import ChapterSheetBack from "./ChapterSheetBack.vue";
import ChapterSheetHead from "./ChapterSheetHead.vue";
import ChapterSplitNote from "./ChapterSplitNote.vue";
import ChapterSplitPanel from "./ChapterSplitPanel.vue";
import ChapterSplitStrip from "./ChapterSplitStrip.vue";
import "./chapter-plot.css";

defineOptions({name: "ChapterCheatView"});

const props = withDefaults(defineProps<{
    reads: CanonReads;
    client: PlotAuthorClient;
    beatsStore: PlotBeatsSharedStore;
    /** 当前活动编辑器文件地址（来自 `nbook.editor/activeDocument`）。 */
    activeDocument: Readonly<Ref<string>>;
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
    /** 粗纲怎么摆；这里没有别的摆法时为 null，只能叠着。 */
    draftPlace?: DraftPlace | null;
    /** 别的几张卡能不能单独摆；给了它，就和单独摆着的那几扇（`ChapterCardView`）看同一份。 */
    places?: CardPlaces | null;
    /** 这位作者记过第一章没有；没给就不画指引。 */
    firstChapter?: FirstChapter | null;
    /** 从细纲写出正文；宿主没有写作能力时为 null，不画那个按钮。 */
    writing?: ChapterWriting | null;
}>(), {onOpenChapter: undefined, onOpenEntry: undefined, onOpenSecrets: undefined, onOpenSplitSettings: undefined, headSlots: null, follow: null, draftPlace: null, places: null, firstChapter: null, writing: null});

const text = usePlotText();

const LOOP_NOTICE = {checkStale: "cheat.notice.checkStale", checkPending: "cheat.notice.checkPending", checkFailed: "cheat.notice.checkFailed"} as const satisfies Readonly<Record<LoopNotice["kind"], string>>;

// ── 哪一章、这一章的条目与读取、写入：和单独摆着的几张卡共用（`use-chapter-plot.ts`） ──

const plot = (props.places === null ? useOwnChapterPlot : useSharedChapterPlot)({
    reads: props.reads, client: props.client, beatsStore: props.beatsStore, activeDocument: props.activeDocument,
    follow: props.follow === null ? null : () => props.follow!(),
    firstChapter: props.firstChapter, places: props.places,
    onOpenCausalNet: props.onOpenCausalNet, onOpenArrange: props.onOpenArrange, onOpenChapter: props.onOpenChapter, onOpenEntry: props.onOpenEntry,
});
const {pinned, loaded, beatState, idx, chapterId, chapter, snapshot, chapterNo, chapterFull, readonlyReason, people, names, entryName, items, written, slot, instruct, drafts, session, writes, split, live} = plot;
const {actor, wholeBook, secret, eager, seeds, peopleReads, outlineCount, outlineChanged, outlineView, notes, noteCards, peopleView, seedsView, stale, settled} = plot;
const {expanded, metaOpen, spotlight, openName, onAction, headProps, pickChapter} = plot;
const {reply} = writes;
const {done: splitDone, open: splitOpen, gone: splitGone, state: splitState} = split;
const beatTexts = computed(() => new Map((snapshot.value?.changes ?? []).map((change) => [change.id, change.text] as const)));
provide(CARD_FRAME, {places: props.places, floating: null});

// ── 四页 ──

type Pane = "write" | "outline" | "people" | "seeds";
const PANE_OF = {beats: "write", outline: "outline", relations: "people", knowing: "people", present: "people", wants: "seeds", seeds: "seeds", due: "seeds"} as const satisfies Readonly<Record<PlotCard, Pane>>;
const PANES: readonly Pane[] = ["write", "outline", "people", "seeds"];
const pane = ref<Pane>("write");
/** 上一章的伏笔还没换下去时照旧，不先灭一下再亮。 */
const seedsDot = computed<boolean>((before) => (seeds.held.value ? before ?? false : seeds.value.value !== null && seedsWaiting(seeds.value.value.seeds, plot.due.value)));
const tabs = computed(() => [
    {value: "write" as const, label: text("cheat.tabWrite"), dot: null},
    {value: "outline" as const, label: text("cheat.tabOutline"), dot: outlineChanged.value ? text("cheat.outlineChanged") : null},
    {value: "people" as const, label: text("cheat.tabPeople"), dot: null},
    {value: "seeds" as const, label: text("cheat.tabSeeds"), dot: pane.value !== "seeds" && seedsDot.value ? text("cheat.seedsWaiting") : null},
]);

const scroller = useTemplateRef<HTMLElement>("scroller");
const main = useTemplateRef<HTMLElement>("main");
const toTop = (): void => {
    if (scroller.value !== null) scroller.value.scrollTop = 0;
};
/** 此刻画着的那一页：页签一点就换，内容要读的先等一下（`PATIENCE_MS`），不闪一屏空的。 */
const shown = ref<Pane>("write");
/** 去过的页留着不拆：展开着的条目、秘密，等着的体检都在。 */
const visited = ref<ReadonlySet<Pane>>(new Set<Pane>(["write"]));
/** 换过去的时候往哪边挪；旧的滚到哪里（滚动随后归零，旧的那份要在原处淡出）。 */
const swap = ref({dx: 0, dy: 0, scrolled: 0});
/** 换页挪的距离与 nb-ui 的“换分区内容”同一个量；换到前面来的是整张纸，多挪一点。 */
const [SHIFT, TURN] = [6, 12];
const swapStyle = (by: {readonly dx: number; readonly dy: number; readonly scrolled: number}): Record<string, number> => ({"--cp-dx": by.dx, "--cp-dy": by.dy, "--cp-scrolled": by.scrolled});
const PATIENCE_MS = 160;
function showPane(next: Pane): void {
    // 正在改的那句留在节拍里，换页时框已经失焦存过了。
    pane.value = next;
}
/** 点页签。停在这一页时再点“粗纲”，把叠在后面的那张换到前面：看着节拍想回粗纲的人，先点的就是它。 */
function pickTab(next: Pane): void {
    if (next !== pane.value) showPane(next);
    else if (next === "write" && back.value !== null && !back.value.away) turn(back.value.turn);
}
const canShow = computed(() => pane.value === "write" || settled[pane.value].value);
/** 人物按点的那一页算，点下去就开始读；别的几页按画着的算。 */
plot.watchPanes(() => new Set<ReadPane>([...(pane.value === "people" ? ["people" as const] : []), ...(shown.value === "write" ? [] : [shown.value])]));
let patience: ReturnType<typeof setTimeout> | undefined;
function reveal(): void {
    clearTimeout(patience);
    patience = undefined;
    const [from, to] = [PANES.indexOf(shown.value), PANES.indexOf(pane.value)];
    swap.value = {dx: to > from ? SHIFT : -SHIFT, dy: 0, scrolled: scroller.value?.scrollTop ?? 0};
    visited.value = new Set([...visited.value, pane.value]);
    shown.value = pane.value;
}
watch([pane, canShow], ([to, ready]) => {
    if (to === shown.value) {
        clearTimeout(patience);
        patience = undefined;
    } else if (ready) reveal();
    else patience ??= setTimeout(reveal, PATIENCE_MS);
});
watch(shown, toTop, {flush: "post"});
onBeforeUnmount(() => clearTimeout(patience));
function warm(tab: Pane): void {
    if (tab === "people") eager.value = chapterId.value;
}
const tabStrip = useTemplateRef<HTMLElement>("tabStrip");
const tabHover = useTemplateRef<HTMLElement>("tabHover");
useActiveSlide({active: pane, marker: () => tabStrip.value?.querySelector<HTMLElement>("[data-cheat-tab-plate]") ?? null});
useHoverSlide({group: () => tabStrip.value, block: () => tabHover.value, items: "[role='tab']"});
/** 页签按方向键换，焦点跟着走。 */
function onTabKey(event: KeyboardEvent): void {
    const by = {ArrowRight: 1, ArrowLeft: -1}[event.key];
    if (by === undefined) return;
    event.preventDefault();
    const next = PANES[(PANES.indexOf(pane.value) + by + PANES.length) % PANES.length]!;
    const strip = (event.currentTarget as HTMLElement).parentElement;
    showPane(next);
    void nextTick(() => strip?.querySelector<HTMLElement>(`[data-tab-value="${next}"]`)?.focus());
}
/** 从别处（人物卡、草稿里的名字、单独摆着的卡）点过来：换到那一页、那一张。 */
function show(target: PlotTarget): void {
    if (target.to === "person" || target.to === "secret") showPane("people");
    else if (target.to === "seeds") showPane("seeds");
    else if (target.to === "draft") {
        showPane("write");
        turn("draft", target.quote);
    } else {
        if (chapterId.value !== null) drafts.turn(chapterId.value, "items");
        showPane("write");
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
    if (now !== "write") spotlight.value = null;
});

// ── 粗纲与节拍两张纸：哪张在前 ──

const away = (card: "beats" | "outline"): boolean => props.places?.available === true && props.places.floating(card);
/** 粗纲单独摆着：前面只有节拍这一张。 */
const detached = computed(() => props.draftPlace !== null && props.draftPlace.form !== "stacked");
/** 两张都单独摆着时为 null。 */
const leaf = computed<"items" | "draft" | null>(() => {
    const [draft, beats] = [drafts.available && !detached.value, !away("beats")];
    if (!draft) return beats ? "items" : null;
    return beats ? (slot.value?.leaf ?? (items.value.length > 0 ? "items" : "draft")) : "draft";
});
/** 前面这张换一份内容（换到前面、换章）时往哪边挪。 */
const sheetSwap = ref({dx: 0, dy: 0, scrolled: 0});
const leaves = useTemplateRef<HTMLElement>("leaves");
/** 前面这张上写的是哪一章的哪一份；变了就是换了一份。 */
const leafKey = computed(() => `${chapterId.value ?? ""}:${leaf.value ?? ""}`);
useHeightFollow(leafKey, () => leaves.value);
const quoted = computed(() => (session.quote.value !== null && session.quote.value.chapter === chapterId.value ? session.quote.value : null));
function turn(to: "items" | "draft", quote: string | null = null): void {
    const id = chapterId.value;
    if (id === null) return;
    if (to === "draft" && detached.value) {
        if (quote !== null) session.quote.value = {chapter: id, text: quote};
        return;
    }
    if (leaf.value === "draft") void drafts.flush(id);
    session.quote.value = null;
    drafts.turn(id, to);
    void nextTick(() => {
        toTop();
        if (quote !== null) session.quote.value = {chapter: id, text: quote};
    });
}
// 后面那张从上面落到前面来，前面这张往下退。开拆、停下时是 `ChapterSplits` 翻的，不经过 `turn`：都在这里接。拿出去、收回来不算翻。
watch([chapterId, leaf, () => detached.value || away("beats")] as const, ([id, , loose], [was, , before]) => {
    if (id === was && loose === before) sheetSwap.value = {dx: 0, dy: -TURN, scrolled: scroller.value?.scrollTop ?? 0};
});
/** Ctrl+回车：存下，接着就拆。粗纲已经和节拍对上时只存。 */
function saveAndSplit(id: string): void {
    void drafts.flush(id);
    if (split.plan.value.pending > 0 && readonlyReason.value === null && ["idle", "failed", "stopped"].includes(splitState.value.kind)) split.start();
}
const boxOf = (selector: string): HTMLTextAreaElement | null => root.value?.querySelector<HTMLTextAreaElement>(selector) ?? null;
/** 去写粗纲：换到那张，光标放在字后面。 */
function writeDraft(): void {
    showPane("write");
    turn("draft");
    void nextTick(() => boxOf("[data-cheat-draft-text]")?.focus({preventScroll: true}));
}
/** 去记一条节拍：换到那张，光标在“记一条”里。节拍单独摆着时到那扇窗里。 */
function noteBeat(): void {
    if (away("beats")) {
        plot.callToAdd();
        return;
    }
    showPane("write");
    turn("items");
    void nextTick(() => {
        const box = boxOf("[data-cheat-add-text]");
        box?.scrollIntoView({block: "nearest"});
        box?.focus({preventScroll: true});
    });
}
/** 没接模型，先自己记：说明收起，光标进“记一条”。 */
function noteSelf(): void {
    split.fold();
    noteBeat();
    // 已经有好多条时“记一条”在下面看不见的地方：等翻过来、高度走完再滚。
    if (scroller.value !== null) setTimeout(() => boxOf("[data-cheat-add-text]")?.scrollIntoView({block: "nearest"}), motionMs(scroller.value, "--motion-move"));
}
// 刚新建的一章打开以后，光标直接进粗纲：新建完接着就写，不用再点一次。
watch(() => session.fresh.value !== null && session.fresh.value === chapterId.value && leaf.value === "draft" && slot.value?.phase === "ready" && chapter.value !== null, (ready) => {
    if (!ready) return;
    session.fresh.value = null;
    writeDraft();
}, {flush: "post"});
/** 手里拿着单独摆着的一张停在面板上：先翻到它那一页，看得见松手落在哪。 */
watch(() => props.places?.returning ?? null, (card) => {
    if (card !== null) showPane(PANE_OF[card]);
});
// 节拍收回来就摆在前面：刚拿在手里的是它。
watch(() => away("beats"), (now, before) => {
    if (before && !now && chapterId.value !== null) drafts.turn(chapterId.value, "items");
}, {flush: "sync"});

// ── 发给写手的内容在细纲下面；体检收在“更多”里，过期了、有没处理的在按钮上给一个点 ──

const loop = useChapterLoop({
    reads: props.reads, client: props.client, chapterId,
    derivedOutline: computed(() => items.value.map((item) => item.text).join("\n")),
    nameOf: (target) => snapshotName(props.beatsStore, target),
    plannedWords: computed(() => slot.value?.draft.target ?? null),
});
const loopNotice = computed(() => listOf(loop.notices.value.map((notice) => text(LOOP_NOTICE[notice.kind], notice.kind === "checkPending" ? {count: notice.count} : undefined)), text));

const isStale = computed(() => shown.value !== "write" && stale[shown.value].value);
/** 细纲、人物、伏笔换成另一章的那一下：方向同纸卡，滚动这时才归零（等的时候画面不动）。 */
const paneSwap = ref({dx: 0, dy: 0, scrolled: 0});
watch(() => (shown.value === "outline" ? plot.outlineView.value.chapter : shown.value === "people" ? peopleView.value.chapter : shown.value === "seeds" ? seedsView.value.chapter : null), (now, before) => {
    if (now === null || before === null) return;
    paneSwap.value = {dx: 0, dy: sheetSwap.value.dy, scrolled: scroller.value?.scrollTop ?? 0};
    void nextTick(toTop);
});
const loopOpen = ref(false);
const briefOpen = ref(false);
/** 一条节拍都没有时没有什么可发的；作者自己点开过就照画。 */
const briefShown = computed(() => loop.brief.available && (briefOpen.value || (outlineView.value.data?.groups.length ?? 0) > 0));
watch(chapterId, (next, previous) => {
    briefOpen.value = false;
    if (next === null || previous == null) return;
    // 往后翻从下面来，往前翻从上面来，和目录里的先后一致。
    const order = (id: string): number => idx.value.chapterById.get(id)?.order ?? 0;
    sheetSwap.value = {dx: 0, dy: order(next) >= order(previous) ? SHIFT : -SHIFT, scrolled: scroller.value?.scrollTop ?? 0};
    if (shown.value === "write") void nextTick(toTop);
});
// 第一次读到：占位的位置上淡入。
watch(() => loaded.value && chapter.value !== null, (ready) => {
    if (ready) void nextTick(() => main.value !== null && playContentEnter(main.value));
});
/** 打开时很快就读到的不画占位。 */
const slow = ref(false);
const slowTimer = setTimeout(() => (slow.value = true), PATIENCE_MS);
onBeforeUnmount(() => clearTimeout(slowTimer));
/** 这张纸能拿出去单独摆的话，它是工作台的哪个视图。 */
const backDetach = (which: "draft" | "items"): string | undefined => (which === "draft" ? (props.draftPlace === null ? undefined : CHAPTER_DRAFT_VIEW) : props.places?.available === true ? PLOT_CARD_VIEWS.beats : undefined);
const hinted = (key: "cheat.turnToDraft" | "cheat.turnToItems", detach: string | undefined): string => (detach === undefined ? text(key) : [text(key), text("cheat.dragOut")].join(text("fmt.dot")));
/** 叠在后面、从上边露出来的那张；一条节拍都没有时粗纲后面没有东西，不画。单独摆着的那张也留着这一截，点了收回。 */
const back = computed((): {readonly turn: "draft" | "items"; readonly away: boolean; readonly icon: string; readonly label: string; readonly preview: string; readonly hint: string} | null => {
    if (!drafts.available || leaf.value === null) return null;
    const draft = {turn: "draft", icon: "i-lucide-feather", label: text("cheat.draft")} as const;
    const beats = {turn: "items", icon: "i-lucide-list", label: text("cheat.items")} as const;
    if (detached.value) return {...draft, away: true, preview: text("cheat.draftAway"), hint: text("cheat.takeBackDraft")};
    if (away("beats")) return {...beats, away: true, preview: text("cheat.draftAway"), hint: text("cheat.takeBackBeats")};
    if (leaf.value === "items") return {...draft, away: false, preview: slot.value?.draft.text.replace(/\s+/gu, " ").trim() || text("cheat.draftNone"), hint: hinted("cheat.turnToDraft", backDetach("draft"))};
    const total = items.value.length;
    if (live.working.value) return {...beats, away: false, preview: text("cheat.split.shoulderWorking"), hint: hinted("cheat.turnToItems", backDetach("items"))};
    return total === 0 ? null : {...beats, away: false, preview: written.value === 0 ? text("cheat.count", {count: total}) : text("cheat.writtenShort", {total, written: written.value}), hint: hinted("cheat.turnToItems", backDetach("items"))};
});
/** 前面这张能拿出去单独摆的话，它是工作台的哪个视图。 */
const detachId = computed(() => (leaf.value === null ? undefined : backDetach(leaf.value)));
/** 露出来的那一截换字：换到前面时从下面升上来，换章时跟着纸卡的方向。 */
const backFrom = computed(() => (sheetSwap.value.dy === -TURN ? TURN : sheetSwap.value.dy));
function onBack(): void {
    if (back.value === null) return;
    if (!back.value.away) turn(back.value.turn);
    else if (back.value.turn === "draft") props.draftPlace?.arrange("stacked");
    else props.places?.set("beats", false);
}
/** 前面这张上有多少：粗纲写字数，节拍写条数；空的不写。 */
const sheetCount = computed(() => {
    if (leaf.value !== "draft") return items.value.length === 0 ? null : text("cheat.count", {count: items.value.length});
    const words = [...(slot.value?.draft.text ?? "").replace(/\s+/gu, "")].length;
    return words === 0 ? null : text("cheat.words", {count: words});
});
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
const {actions: writeActions, labelOf: writeLabel, run: runWrite, status: writeStatus} = useChapterWrite({
    text, writing: props.writing, chapterId, beats: outlined, dock: dockSpeaks,
    activeDocument: computed(() => props.activeDocument.value),
    target: computed(() => slot.value?.draft.target ?? null),
});
const WRITE_ICON = {write: "i-lucide-feather", review: "i-lucide-spell-check", match: "i-lucide-text-search", retry: "i-lucide-rotate-ccw"} as const satisfies Readonly<Record<WriteAction, string>>;
const WRITE_NOTE = {write: "cheat.write.moreNote", review: "cheat.write.reviewNote", match: "cheat.write.matchNote", retry: "cheat.write.retryNote"} as const satisfies Readonly<Record<WriteAction, string>>;
const writeWays = computed<DropdownMenuItemData[]>(() => writeActions.value.slice(1).map((action) => ({id: action, label: writeLabel(action), description: text(WRITE_NOTE[action]), iconClass: WRITE_ICON[action]})));
/** 粗纲那一页只说对上正文的几句，别的在细纲页说。 */
const writeSaid = computed(() => (pane.value === "outline" || (pane.value === "write" && writeStatus.value !== null && MATCH_STATUS.has(writeStatus.value.id)) ? writeStatus.value : null));
/** 别的页上改完那句话是在哪一页说的：换到细纲页，写没写、对没对的话更要紧，不让它盖着；回去还在。 */
const repliedOn = shallowRef<Pane>(pane.value);
watch(() => reply.value?.text, () => (repliedOn.value = pane.value), {flush: "sync"});
const replySaid = computed(() => (pane.value === "outline" && repliedOn.value !== "outline" && writeStatus.value !== null ? null : reply.value));
useKeepFocus(() => root.value);
/** 拆的时候什么时候跟着滚在 `use-split-live.ts`；底栏此刻说哪件事在 `use-dock.ts`。 */
const splitPanel = useSplitPanel({plot, front: computed(() => (pane.value === "write" ? leaf.value : null)), detached, root, scroller});
const {strip} = splitPanel;
const dock = useDock({
    plot, detached, outdated: splitPanel.outdated, status: writeSaid, reply: replySaid,
    // 粗纲单独摆着时，这一页剩下的是节拍。
    page: computed(() => (pane.value === "outline" ? "outline" : pane.value !== "write" ? null : detached.value ? "items" : leaf.value)),
});
const {turn: said, key: dockKey, drafted, stepless} = dock;
/** 人物、伏笔两页没有要接着做的，不留一条空底栏。 */
const docked = computed(() => pane.value === "write" || (pane.value === "outline" && (items.value.length > 0 || reply.value !== null)));
const dockCount = computed(() => {
    const [total, noted] = [items.value.length, pane.value === "outline" ? noteCards.value.size : 0];
    if (total === 0) return text("cheat.noBeats");
    const count = written.value === 0 ? text("cheat.dockCount", {total}) : text("cheat.dockWritten", {total, written: written.value});
    return noted === 0 ? count : [count, text("cheat.note.count", {count: noted})].join(text("fmt.dot"));
});
const next = computed(() => {
    if (dock.leads.value) return null;
    if (pane.value === "outline") {
        const action = writeActions.value[0];
        return action === undefined ? null : {id: action === "match" || action === "retry" ? "match" : "prose", label: writeLabel(action), icon: WRITE_ICON[action], run: () => runWrite(action)};
    }
    if (pane.value !== "write") return null;
    // 拆的时候又改了粗纲：说完拆了几条，接着就能更新。
    if (splitPanel.outdated.value) return {id: "update", label: text("cheat.split.update"), run: () => split.start()};
    if (items.value.length > 0) return {id: "outline", label: text("cheat.goOutline"), run: () => showPane("outline")};
    return leaf.value === "draft" && !away("beats") ? {id: "note", label: text("cheat.noteFirst"), run: noteBeat} : null;
});

// ── 第一次写一章时的指引 ──

const guided = computed(() => props.firstChapter?.pending.value === true && loaded.value && items.value.length === 0 && !live.splitting.value);
const guideAt = computed((): GuideAt => {
    if (shown.value !== "write") return shown.value;
    return leaf.value !== "draft" ? "beats" : (slot.value?.draft.text.trim() ?? "") === "" ? "rough" : "drafted";
});
// ── 菜单 ──

const moreItems = computed<DropdownMenuItemData[]>(() => [
    {id: "note", label: text("cheat.addBeatMenu"), iconClass: "i-lucide-plus", disabled: readonlyReason.value !== null},
    {id: "author-note", label: text("cheat.note.menu"), iconClass: "i-lucide-pen-line", disabled: readonlyReason.value !== null},
    ...(loop.brief.available ? [{id: "brief", label: text("cheat.openBrief"), iconClass: "i-lucide-file-text"}] : []),
    ...(drafts.available ? [{id: "meta", label: text("cheat.editMeta"), iconClass: "i-lucide-sliders-horizontal"}] : []),
    ...(loop.check.available ? [{id: "loop", label: text(loopShown.value ? "cheat.closeLoop" : "cheat.openLoop"), iconClass: "i-lucide-scan-search", ...(loopNotice.value === "" ? {} : {description: loopNotice.value})}] : []),
    {id: "sep", label: "", separator: true},
    ...(props.draftPlace === null || !drafts.available ? [] : [{id: "place", label: text("cheat.placeMenu"), iconClass: "i-lucide-layout-panel-top", children: draftPlaceItems(props.draftPlace, text)}]),
    ...(props.places?.available !== true ? [] : [{id: "cards", label: text("cheat.cardsMenu"), iconClass: "i-lucide-picture-in-picture-2", children: cardPlaceItems(props.places, text)}]),
    ...(props.onOpenSplitSettings === undefined || !split.available ? [] : [{id: "split-settings", label: text("cheat.splitSettings"), iconClass: "i-lucide-settings-2"}]),
    {id: "elsewhere", label: text("cheat.elsewhere"), iconClass: "i-lucide-compass", children: [
        ...(props.follow === null ? [{id: "split", label: text("cheat.openArrange"), iconClass: "i-lucide-columns-3"}] : []),
        {id: "net", label: text("cheat.netShort"), iconClass: "i-lucide-network", disabled: items.value.length === 0},
        {id: "ledger", label: text("cheat.ledger"), iconClass: "i-lucide-flag"},
        ...(props.onOpenSecrets === undefined ? [] : [{id: "secrets", label: text("cheat.whoKnows"), iconClass: "i-lucide-users"}]),
    ]},
]);
const loopShown = computed(() => loopOpen.value && pane.value === "write");
const moreLabel = computed(() => (loopNotice.value === "" ? text("cheat.more") : text("fmt.labeled", {label: text("cheat.more"), value: loopNotice.value})));
const loopBox = useTemplateRef<HTMLElement>("loopBox");
/** 展开完才知道有多高：条目多时它在视口外面，滚到看得见。 */
function showLoop(): void {
    const box = loopBox.value;
    if (box !== null) box.scrollIntoView({block: "nearest", behavior: motionMs(box, "--motion-move") > 0 ? "smooth" : "auto"});
}
const briefBox = useTemplateRef<{readonly $el: HTMLElement}>("briefBox");
/** 从菜单里点的：翻到细纲页、也拼好了，再滚过去，先滚的话下面还没有东西。 */
const briefWanted = ref(false);
watch(() => briefWanted.value && shown.value === "outline" && !loop.brief.busy.value && (loop.brief.view.value !== null || loop.brief.failure.value !== null), (ready) => {
    if (!ready) return;
    briefWanted.value = false;
    void nextTick(() => {
        const box = briefBox.value?.$el;
        box?.scrollIntoView({block: "start", behavior: motionMs(box, "--motion-move") > 0 ? "smooth" : "auto"});
    });
}, {flush: "post"});
function onMore(id: string): void {
    if (props.draftPlace !== null && pickDraftPlace(props.draftPlace, id)) return;
    if (props.places !== null && pickCardPlace(props.places, id)) return;
    if (id === "note") noteBeat();
    else if (id === "author-note") {
        // 细纲单独摆着时，光标到那扇窗里去。
        if (!away("outline")) showPane("outline");
        notes.write({kind: "chapter"}, "outline");
    } else if (id === "brief") {
        showPane("outline");
        briefWanted.value = true;
        briefOpen.value = true;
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
        showPane("write");
    } else if (id === "meta") {
        showPane("write");
        if (leaf.value === "draft" && items.value.length > 0) turn("items");
        metaOpen.value = true;
    }
}

/** 没有章可看时给几章直接选。 */
const quickChapters = computed(() => beatState.value.chapters.filter((item) => item.order > 0).slice(0, 8));

/** 面板头里的位置；合同不带 DOM 类型，在这里认成元素。页签要能点，放在标题按钮后面那一格；没有那一格时画在自己顶上。 */
const headAt = computed(() => {
    const slots = props.headSlots;
    return slots && slots.title instanceof HTMLElement && slots.afterTitle instanceof HTMLElement && slots.end instanceof HTMLElement ? {title: slots.title, tabs: slots.afterTitle, end: slots.end} : null;
});
</script>

<template>
    <div ref="root" class="ccv-root cp-scope" tabindex="-1" data-plot-chapter-cheat :data-cheat-chapter="chapterId ?? ''" @keydown="plot.onHistoryKey($event, root)">
        <!-- 面板头给了位置就送进去；没有（几个视图叠成标签、编排景的右岛）时画在自己顶上。 -->
        <header v-show="headAt === null && chapter !== null" class="ccv-head">
            <Teleport v-if="headAt !== null" :to="headAt.title"><span :class="chapter === null ? undefined : 'sr-only'">{{ text("cheat.title") }}</span></Teleport>
            <Teleport :to="headAt?.tabs ?? 'body'" :disabled="headAt === null">
                <div v-if="chapter !== null" ref="tabStrip" class="ccv-tabs cp-scope" role="tablist" :aria-label="text('cheat.title')" data-cheat-tabs>
                    <button v-for="tab in tabs" :key="tab.value" type="button" role="tab" class="ccv-tab nb-ui-focus-ring" :aria-selected="pane === tab.value" :tabindex="pane === tab.value ? 0 : -1" :data-tab-value="tab.value" @click="pickTab(tab.value)" @pointerenter="warm(tab.value)" @focus="warm(tab.value)" @keydown="onTabKey"><span v-if="pane === tab.value" class="ccv-tab__plate nb-ui-plate" aria-hidden="true" data-cheat-tab-plate /><span class="nb-ui-bold-stable" :data-label="tab.label"><span>{{ tab.label }}</span></span><Transition name="cp-pop"><i v-if="tab.dot !== null" class="ccv-tab__dot" :data-kind="tab.value" role="img" :aria-label="tab.dot" :title="tab.dot" data-cheat-dot /></Transition></button>
                    <span ref="tabHover" class="nb-ui-hover-slide" aria-hidden="true" />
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
                    <button type="button" class="ccv-quick__item nb-ui-focus-ring" :data-cheat-pick-chapter="item.id" @click="pinned = item.id">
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
                            <div v-show="shown === 'write'" class="ccv-pane">
                                <div class="ccv-stack">
                                    <Transition :css="false" v-bind="ROW_MOTION">
                                        <ChapterSheetBack v-if="back !== null" :icon="back.icon" :label="back.label" :preview="back.preview" :badge="back.turn === 'draft' && splitPanel.outdated.value && !live.splitting.value ? text('cheat.split.shoulderChanged') : null" :hint="back.hint" :face="`${chapter.id}:${back.turn}:${back.away}`" :from="backFrom" :detach="back.away ? undefined : backDetach(back.turn)" :data-cheat-turn="back.away ? 'stack' : back.turn" :data-returning="back.away && back.turn === 'items' && props.places?.returning === 'beats' ? '' : undefined" @turn="onBack" />
                                    </Transition>
                                    <!-- 两张都单独摆着：原处各留一行。 -->
                                    <template v-if="leaf === null"><button type="button" class="ccv-away nb-ui-focus-ring" data-cheat-turn="stack" @click="props.draftPlace?.arrange('stacked')"><b>{{ text("cheat.draft") }}</b><span>{{ text("cheat.draftAway") }}</span></button><ChapterCardAway card="beats" /></template>
                                    <section v-else class="ccv-sheet cp-card" :data-stacked="back === null ? undefined : ''" :style="swapStyle(sheetSwap)" :data-cheat-leaf="leaf" :data-scene-card="detachId">
                                        <ChapterSheetHead v-bind="headProps!" :count="sheetCount" :drag-hint="detachId === undefined ? null : text('cheat.dragOut')" :data-scene-detach="detachId" @pick="pickChapter" />
                                        <Transition name="nb-ui-expand">
                                            <div v-if="strip !== null" class="nb-ui-expand"><div><ChapterSplitStrip :code="strip" :on-draft="leaf === 'draft'" @back="writeDraft()" @note="noteSelf()" @models="props.onOpenModels()" /></div></div>
                                        </Transition>
                                        <div ref="leaves" class="ccv-leaves">
                                            <Transition name="cp-swap">
                                                <div :key="leafKey" class="ccv-leaf">
                                                    <!-- 旧的那份拆掉时还会报一次选区，那时 `chapter` 已经是新的：这一份是哪一章的在画它时就定下。 -->
                                                    <template v-for="id in [chapter.id]" :key="id">
                                                        <ChapterBeatsLeaf v-if="leaf === 'items'" :plot="plot" :chapter-id="id" />
                                                        <template v-else>
                                                        <ChapterMetaOf v-if="metaOpen" :plot="plot" :chapter-id="id" />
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
                                                    </template>
                                                </div>
                                            </Transition>
                                        </div>
                                    </section>
                                </div>
                                <Transition name="nb-ui-expand" @after-enter="showLoop">
                                    <div v-if="loopOpen" class="nb-ui-expand"><div>
                                        <div ref="loopBox" class="ccv-loop cp-card" data-cheat-loop>
                                            <ChapterLoop :check="loop.check" :chapter-id="chapter.id" :on-open-models="props.onOpenModels" />
                                        </div>
                                    </div></div>
                                </Transition>
                            </div>
                        </Transition>
                        <Transition name="cp-swap">
                            <div v-show="shown === 'outline'" class="ccv-pane">
                                <ChapterCard v-if="visited.has('outline')" card="outline" class="ccv-sheet" :style="swapStyle(paneSwap)" data-cheat-outline-sheet>
                                    <template #sheet="{attrs}"><ChapterSheetHead v-bind="{...headProps!, ...attrs}" :count="outlineCount" :drag-hint="attrs['data-scene-detach'] === undefined ? null : text('cheat.dragOut')" @pick="pickChapter" /></template>
                                    <ChapterOutlineLeaf :plot="plot" />
                                </ChapterCard>
                                <Transition :css="false" v-bind="ROW_MOTION"><ChapterBriefCard v-if="visited.has('outline') && briefShown" ref="briefBox" v-model:open="briefOpen" class="ccv-brief" :state="loop.brief" :beat-text="(beat) => items.find((item) => item.beatId === beat)?.text ?? null" /></Transition>
                            </div>
                        </Transition>
                        <!-- 第一次去才挂上。写在里层：`v-if` 与 `v-show` 同在一个元素上时 Vue 会把进出各放两遍。 -->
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
                            <div v-show="shown === 'seeds'" class="ccv-pane" :class="{'cp-held': isStale}" :inert="isStale" :style="swapStyle(paneSwap)">
                                <template v-if="visited.has('seeds')">
                                    <Transition name="cp-swap">
                                        <ChapterSeedsPane :key="viewKey(seedsView)" :data="seedsView.data" :phase="seeds.phase.value" :decisions="seedsView.decisions" :wants="seedsView.wants" :save-wants="(words) => instruct({readerChange: words})" :typed="session.typing.value[`wants:${seedsView.chapter}`] ?? null" @update:typed="(words) => keepTyping(session, `wants:${seedsView.chapter}`, words)" :blocked="readonlyReason" :chapter-no="chapterNo" @open-ledger="props.onOpenLedger()" @open-decisions="props.onOpenDecisions()" :chapter-title="chapterFull" />
                                    </Transition>
                                </template>
                            </div>
                        </Transition>
                        <Transition :css="false" v-bind="ROW_MOTION"><ChapterFirstGuide v-if="guided" :at="guideAt" :split="split.available" @go="(to) => (to === 'draft' ? writeDraft() : noteBeat())" /></Transition>
                    </div>
                </div>
                <OverlayScrollbar :target="scroller" />
            </div>

            <Transition name="nb-ui-expand">
                <div v-if="!detached && slot !== null && slot.theirs !== null" class="ccv-clash nb-ui-expand"><ChapterDraftClash :mine="slot.draft" :theirs="slot.theirs" @keep="(choice) => drafts.resolve(chapter!.id, choice)" /></div>
            </Transition>

            <Transition name="nb-ui-expand">
                <div v-if="pane === 'write' && !detached && (splitGone.length > 0 || splitOpen)" class="ccv-clash nb-ui-expand"><ChapterSplitPanel :done="splitOpen ? splitDone : null" :gone="splitGone" :text-of="(beat) => beatTexts.get(beat) ?? null" :name-of="entryName" :failure="split.failure.value" :working="split.working.value" :blocked="readonlyReason" @drop="split.drop" @settle="split.settle" /></div>
            </Transition>

            <Transition name="nb-ui-expand">
                <div v-if="docked" class="ccv-dock nb-ui-expand"><div>
                    <footer class="cp-dock">
                        <Transition name="cp-fade">
                            <div :key="dockKey" class="cp-dock__line" role="status" data-cheat-dock>
                                <template v-if="said === 'reply' && replySaid !== null"><span class="cp-dock__reply" :data-tone="replySaid.tone" :title="replySaid.text" data-cheat-undo-notice>{{ replySaid.text }}</span><button v-if="replySaid.undo !== null" type="button" class="cp-dock__act cp-hit nb-ui-focus-ring" :disabled="readonlyReason !== null" :title="readonlyReason ?? text('fmt.labeled', {label: text('cheat.takeBack'), value: replySaid.undo})" data-cheat-undo @click="plot.stepHistory('undo', root)">{{ text("cheat.takeBack") }}</button></template>
                                <ChapterSplitNote v-else-if="said === 'split' && splitDone !== null" v-model:open="splitOpen" :done="splitDone" :blocked="readonlyReason" @hold="split.hold" @undo="plot.stepHistory('undo', root)" />
                                <template v-else-if="said === 'write' && writeSaid !== null">
                                    <span class="cp-dock__state" :data-tone="writeSaid.tone" :data-cheat-write="writeSaid.id"><i aria-hidden="true" /><span>{{ writeSaid.text }}</span></span>
                                    <button v-if="writeSaid.undo != null" type="button" class="cp-dock__act cp-hit nb-ui-focus-ring" :disabled="readonlyReason !== null || writeSaid.undoing" :title="readonlyReason ?? undefined" data-cheat-undo-match @click="writeSaid.undo()">{{ text("cheat.write.undoMatch") }}</button>
                                </template>
                                <ChapterDraftDock v-if="drafted" :key="chapter.id" :drafts="drafts" :chapter-id="chapter.id" :has-beats="items.length > 0" :reason="(failure) => formatBeatFailure(failure, snapshot)" :split="split" :blocked="readonlyReason" outline :replied="said !== 'draft'" :stepless="stepless" :counted="leaf === 'items' && pane === 'write'" @outline="showPane('outline')" />
                                <span v-else-if="said === 'count'" class="cp-dock__state" :data-tone="items.length > 0 ? 'ok' : undefined" data-cheat-count><i aria-hidden="true" /><span>{{ dockCount }}</span></span>
                            </div>
                        </Transition>
                        <Transition name="cp-fade">
                            <span v-if="next !== null && 'icon' in next" :key="next.id" class="cp-dock__write">
                                <DropdownMenu v-if="writeWays.length > 0" :items="writeWays" align="end" @select="(way: string) => runWrite(way as WriteAction)">
                                    <button type="button" class="cp-dock__ways nb-ui-focus-ring" :disabled="readonlyReason !== null" :title="text('cheat.write.ways')" :aria-label="text('cheat.write.ways')" data-cheat-write-ways><span class="i-lucide-chevron-down" aria-hidden="true" /></button>
                                </DropdownMenu>
                                <button type="button" class="cp-dock__go cp-dock__go--main nb-ui-focus-ring" :disabled="readonlyReason !== null" :title="readonlyReason ?? undefined" :data-cheat-next="next.id" @click="next.run()"><span :class="next.icon" aria-hidden="true" />{{ next.label }}</button>
                            </span>
                            <button v-else-if="next !== null" :key="next.id" type="button" class="cp-dock__go nb-ui-focus-ring" :data-cheat-next="next.id" @click="next.run()">{{ next.label }}</button>
                        </Transition>
                    </footer>
                </div></div>
            </Transition>

            <ChapterBeatEditor :plot="plot" />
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
}

.ccv-tabs {
    position: relative;
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 2px;
    isolation: isolate;
}

/* 选中的浮纸左缘和下面的纸卡对齐。 */
.ccv-tab {
    position: relative;
    display: inline-flex;
    height: 32px;
    flex: none;
    align-items: center;
    gap: 4px;
    padding: 0 10px;
    border-radius: 9px;
    color: var(--text-secondary);
    font-size: 13px;
    /* 加粗占位那层会裁掉溢出，行高给够，字的底边才不被削掉。 */
    line-height: 20px;
    white-space: nowrap;
    transition: color var(--motion-fast);
}

.ccv-tab:hover {
    color: var(--text-main);
}

.ccv-tab[aria-selected="true"] {
    color: var(--text-main);
    font-weight: var(--weight-strong);
}

.ccv-tab__plate {
    position: absolute;
    z-index: -1;
    border-width: var(--border-w, 1px);
    border-style: solid;
    border-radius: inherit;
    inset: 0;
}

.ccv-tab__dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--status-warning);
}

/* 细纲跟着节拍变了，不是要处理的事。 */
.ccv-tab__dot[data-kind="outline"] {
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
    padding: 12px 10px 24px;
    /* 旧的那页比新的长：多出来的不撑出滚动条。横向放开，纸边与投影不被切。 */
    overflow-y: clip;
}

/* 换着的两页都从这里起；旧的绝对定位，按内边距摆回同一处。 */
.ccv-pane {
    position: relative;
}

.ccv-content > .cp-swap-leave-active {
    position: absolute;
    top: calc(12px - var(--cp-scrolled, 0) * 1px);
    right: 10px;
    left: 10px;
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

/* ── 两张叠着的纸：后面那张从上边露出一截（`ChapterSheetBack.vue`），前面这张压着它 ── */
.ccv-stack {
    position: relative;
}

.ccv-away {
    display: flex;
    width: 100%;
    height: 36px;
    align-items: center;
    gap: 6px;
    margin-bottom: 8px;
    padding: 0 12px;
    border-radius: 10px;
    background: var(--cp-back);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--shadow-color) 8%, transparent);
    color: var(--text-muted);
    font-size: 11.5px;
    transition: background-color var(--motion-fast);
}

.ccv-away:hover {
    background: color-mix(in srgb, var(--cp-back) 45%, var(--bg-panel));
}

.ccv-away b {
    color: var(--text-main);
    font-size: 12px;
    font-weight: 600;
}

.ccv-sheet {
    position: relative;
    z-index: 2;
}

/* 压着后面那张时，上边多一道落在它上面的影子。 */
.ccv-sheet[data-stacked] {
    box-shadow: 0 -2px 6px -2px color-mix(in srgb, var(--shadow-color) 11%, transparent), var(--elevation-paper);
}

:root[data-nb-appearance="dark"] .ccv-sheet[data-stacked] {
    box-shadow: 0 -3px 10px -2px color-mix(in srgb, black 46%, transparent), var(--elevation-paper);
}

.ccv-brief {
    margin-top: 10px;
    scroll-margin-top: 12px;
}

.ccv-loop {
    margin-top: 10px;
    padding: 4px 14px;
}

/* 页签多半画在面板的头里，头自己是容器，没有名字。窗口窄到 1024 时头只有 258 像素：四个页签收紧，右端的关闭才不被挤出屏幕。 */
@container (max-width: 296px) {
    .ccv-tabs {
        gap: 1px;
    }

    .ccv-tabs .ccv-tab {
        gap: 2px;
        padding: 0 5px;
        font-size: 12.5px;
    }
}

@container chapter-plot (max-width: 336px) {
    .ccv-tab {
        padding: 0 8px;
        font-size: 12.5px;
    }
}
</style>
