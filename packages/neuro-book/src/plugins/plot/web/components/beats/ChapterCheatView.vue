<script setup lang="ts">
/**
 * “本章剧情”（同名 .md）：登记成 `workbench.views`，场景里是右岛或浮窗，IDE 模式里停靠或浮动。跟着正在编辑的章走，三页：写这章
 * （条目与草稿是同一张纸卡的两面）、人物、伏笔。合同见 docs/specs/plot/author-ui.md 输出 33 到 38。
 */
import {computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch} from "vue";
import type {Ref} from "vue";

import {MAIN_LINE} from "@notnotype/nb-canon/schema";
import {DropdownMenu, OverlayScrollbar} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {motionMs, playContentEnter, useActiveSlide, useHoverSlide} from "@notnotype/nb-ui/composables";
import {useText} from "@notnotype/nb-ui/text-port";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";
import type {ViewHeadSlots} from "nbook/plugins/workbench/shared/contracts";

import {CHAPTER_DRAFT_VIEW} from "../../../shared/sidebar";
import type {PlotAuthorClient} from "../../author";
import {useRealBeatEditHost} from "../../beats/beat-edit-host";
import {chapterPlace} from "../../beats/chapter-cheat";
import {cheatSessionOf} from "../../beats/chapter-cheat-session";
import {chapterDraftsOf} from "../../beats/chapter-draft-store";
import {chapterItems} from "../../beats/chapter-items";
import type {ItemMark, KnownName, ProseSpot} from "../../beats/chapter-items";
import {UNKNOWN_TINT} from "../../beats/chapter-people";
import {beatsSeen, chapterLineOf, stateSeen} from "../../beats/chapter-line";
import {useChapterLoop} from "../../beats/chapter-loop";
import type {LoopNotice} from "../../beats/chapter-loop";
import {useChapterPlotReads} from "../../beats/chapter-plot-reads";
import type {PeopleReads, SeedReads} from "../../beats/chapter-plot-reads";
import {snapshotName} from "../../beats/chapter-reads";
import {dueDecisions, seedsWaiting} from "../../beats/chapter-seeds";
import {draftPlaceItems, pickDraftPlace} from "../../beats/draft-place";
import type {DraftPlace} from "../../beats/draft-place";
import {patchLook} from "../../beats/item-patch";
import {formatBeatFailure} from "../../beats/canon-bridge";
import type {PlotBeatsSharedStore} from "../../beats/shared-store";
import {buildBeatIndex, buildWorldView, solveBeatTimes} from "../../beats/story-beat-model";
import type {BeatState} from "../../beats/story-beat-model";
import {EMPTY_BEAT_STATE, useChapterFocus, usePlotRoster} from "../../beats/use-chapter-focus";
import {useHeightFollow, useWidthFollow} from "../../beats/pane-motion";
import {useChapterWrites} from "../../beats/use-chapter-writes";
import {lineNameOf, listOf} from "../../labels";
import {usePlotText} from "../../text";
import ReadFailure from "../ReadFailure.vue";
import ChapterDraftClash from "./ChapterDraftClash.vue";
import ChapterDraftDock from "./ChapterDraftDock.vue";
import ChapterDraftLeaf from "./ChapterDraftLeaf.vue";
import ChapterItemList from "./ChapterItemList.vue";
import ChapterLoop from "./ChapterLoop.vue";
import ChapterMetaStrip from "./ChapterMetaStrip.vue";
import ChapterPeoplePane from "./ChapterPeoplePane.vue";
import ChapterSeedsPane from "./ChapterSeedsPane.vue";
import StoryBeatNetEdit from "./StoryBeatNetEdit.vue";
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
    /** 面板头给的位置；没有时页签画在自己顶上。 */
    headSlots?: Pick<ViewHeadSlots, "title" | "afterTitle" | "end"> | null;
    /** 放在编排景的右岛里：跟着编排页当前的章走（不看编辑器）。 */
    follow?: (() => string | null) | null;
    /** 草稿怎么摆；这里没有别的摆法时为 null，只能翻面。 */
    draftPlace?: DraftPlace | null;
}>(), {onOpenChapter: undefined, onOpenEntry: undefined, onOpenSecrets: undefined, headSlots: null, follow: null, draftPlace: null});

const text = usePlotText();
const port = useText();

const LOOP_NOTICE = {briefOutdated: "cheat.notice.briefOutdated", briefFailed: "cheat.notice.briefFailed", checkStale: "cheat.notice.checkStale", checkPending: "cheat.notice.checkPending", checkFailed: "cheat.notice.checkFailed"} as const satisfies Readonly<Record<LoopNotice["kind"], string>>;

// ── 看哪一章：正在编辑的章；编辑的不是章时留着上一次的，或跟着别处选中的那一拍 ──

const {pinned, activeChapter, loaded, beatState, idx, chapterId, chapter, titleOf} = useChapterFocus({client: props.client, beatsStore: props.beatsStore, activeDocument: props.activeDocument, follow: props.follow === null ? null : () => props.follow!()});
/** 这一章按哪条线算：条目、条数、关系、知情与写入都用它。拍还没读到时为 null。 */
const viewLine = computed(() => (snapshot.value === null || chapterId.value === null ? null : chapterLineOf(snapshot.value, chapterId.value, props.reads.line.value)));
/** 这条线上看得到的拍；`beatState` 是全书各条线的，给换章、编辑更多用。 */
const lineState = computed<BeatState>(() => {
    const view = viewLine.value === null ? null : props.beatsStore.canonView(viewLine.value);
    return view === null ? EMPTY_BEAT_STATE : stateSeen(beatState.value, beatsSeen(view));
});
const lineIdx = computed(() => (lineState.value === beatState.value ? idx.value : buildBeatIndex(lineState.value)));
const place = computed(() => (chapterId.value === null ? null : chapterPlace(beatState.value, chapterId.value)));
const named = computed(() => chapter.value !== null && chapter.value.title.trim() !== "" && chapter.value.title.trim() !== chapter.value.label);
const chapterNo = (id: string): string => String(idx.value.chapterById.get(id)?.order ?? id);
const chapterTight = (id: string): string => (idx.value.chapterById.has(id) ? text("cheat.chapterTight", {index: chapterNo(id)}) : id);

/** 正在编辑正文时换章就是换开着的正文，两边不会各看各的；别的时候只换这里看的章。 */
function goChapter(id: string | null): void {
    if (id === null) return;
    if (activeChapter.value !== null && props.onOpenChapter !== undefined) props.onOpenChapter(id);
    else pinned.value = id;
}

const readonlyReason = computed(() => {
    const blocked = props.reads.writeBlocked.value;
    if (blocked !== null) return port.t(blocked);
    if (props.reads.connection.value !== "online") return text("cheat.offlineReadonly");
    return null;
});

// ── 名册：印章、颜色、句子里认得出的名字 ──

const snapshot = computed(() => props.beatsStore.snapshot.value);
const {people, names} = usePlotRoster(props.beatsStore);
const entryName = (id: string): string | null => snapshot.value?.entryById.get(id)?.name ?? null;

// ── 三页 ──

type Pane = "write" | "people" | "seeds";
const PANES: readonly Pane[] = ["write", "people", "seeds"];
const pane = ref<Pane>("write");
const actor = ref<string | null>(null);
const wholeBook = ref(false);
const secret = ref<string | null>(null);
const present = computed(() => [...new Set(items.value.flatMap((item) => item.cast.map((person) => person.id)))]);
/** 指着或聚焦“人物”页签时先读：点下去时多半已经读到了。 */
const eager = ref<string | null>(null);
const {changes, seeds, people: peopleReads} = useChapterPlotReads({
    reads: props.reads, client: props.client, beatsStore: props.beatsStore, chapterId, line: viewLine, text, actor, wholeBook,
    nameOf: (target) => snapshotName(props.beatsStore, target),
    peopleShown: computed(() => pane.value === "people" || (eager.value !== null && eager.value === chapterId.value)),
    present: computed(() => present.value),
});

const writes = useChapterWrites({store: props.beatsStore, chapterId, line: viewLine, blocked: readonlyReason, changes: () => changes.fresh(), text});
const {reply, editing, aside, adding, addBusy, addFailure} = writes;

const items = computed(() => {
    const now = snapshot.value;
    if (now === null || chapterId.value === null) return [];
    const saving = writes.saving.value;
    return chapterItems(chapterId.value, {state: lineState.value, index: lineIdx.value, changes: now.changes, tellings: now.tellings, entries: now.entryById, patches: changes.value.value ?? []})
        .map((item) => (saving?.beat === item.beatId ? {...item, text: saving.text} : item));
});
const looks = computed(() => new Map((changes.value.value ?? []).map((item) => [item.change, item.patches.map((patch) => patchLook(patch, entryName, text))])));
const written = computed(() => items.value.filter((item) => item.state === "written").length);
const due = computed(() => {
    if (chapterId.value === null || seeds.value.value === null) return [];
    const near = new Set(items.value.flatMap((item) => [item.beatId, ...item.cast.map((person) => person.id), ...item.marks.map((mark) => mark.id)]));
    return dueDecisions(chapterId.value, seeds.value.value.decisions, near);
});
/** 上一章的伏笔还没换下去时照旧，不先灭一下再亮。 */
const seedsDot = computed<boolean>((before) => (seeds.held.value ? before ?? false : seeds.value.value !== null && seedsWaiting(seeds.value.value.seeds, due.value)));
const tabs = computed(() => [
    {value: "write" as const, label: text("cheat.tabWrite"), dot: false},
    {value: "people" as const, label: text("cheat.tabPeople"), dot: false},
    {value: "seeds" as const, label: text("cheat.tabSeeds"), dot: pane.value !== "seeds" && seedsDot.value},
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
/** 换页挪的距离与 nb-ui 的“换分区内容”同一个量；翻面是整张纸，多挪一点。 */
const [SHIFT, TURN] = [6, 12];
const swapStyle = (by: {readonly dx: number; readonly dy: number; readonly scrolled: number}): Record<string, number> => ({"--cp-dx": by.dx, "--cp-dy": by.dy, "--cp-scrolled": by.scrolled});
const PATIENCE_MS = 160;
/** 再等这么久还没读到，就不留着上一章的了。 */
const TOO_LONG_MS = 450;
function showPane(next: Pane): void {
    // 正在改的那句留在“写这章”里，换页时框已经失焦存过了。
    pane.value = next;
}
const canShow = computed(() => pane.value === "write" || (pane.value === "people" ? peopleReads.value.value !== null && !peopleReads.held.value : seedsSettled.value));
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
function openPerson(id: string | null): void {
    actor.value = id;
    wholeBook.value = false;
    showPane("people");
}
/** 从人物卡过来只看他的条目；点别处、换页或换章就恢复。 */
const spotlight = ref<string | null>(null);
const countOf = (list: typeof items.value, person: string): number => list.filter((item) => item.cast.some((member) => member.id === person)).length;
function showItemsOf(person: string): void {
    if (chapterId.value !== null) drafts.turn(chapterId.value, "items");
    showPane("write");
    spotlight.value = person;
    void nextTick(() => root.value?.querySelector('[data-cheat-spot="lit"]')?.scrollIntoView({block: "nearest"}));
}
function endSpotlight(event: Event): void {
    if (event.target instanceof Element && event.target.closest('[data-cheat-spot="lit"]') !== null) return;
    spotlight.value = null;
}
watch(spotlight, (on, was) => {
    if (on !== null && was === null) document.addEventListener("pointerdown", endSpotlight, true);
    if (on === null && was !== null) document.removeEventListener("pointerdown", endSpotlight, true);
});
watch([chapterId, pane], ([chapter], [before]) => {
    if (chapter !== before || pane.value !== "write") spotlight.value = null;
});
onBeforeUnmount(() => document.removeEventListener("pointerdown", endSpotlight, true));
function openMark(mark: ItemMark): void {
    if (mark.kind === "seed") showPane("seeds");
    else {
        secret.value = mark.id;
        openPerson(null);
    }
}
function openName(name: KnownName): void {
    if (name.kind === "person") openPerson(name.entry);
    else if (name.kind === "entry") props.onOpenEntry?.(name.entry);
    else if (name.kind === "secret") openMark({kind: "secret", id: name.entry, name: name.word});
    else showPane("seeds");
}
// 选着的人被删了：回到在场的人，不留一个没有名字的。
watch(people, (all) => {
    if (loaded.value && actor.value !== null && !all.has(actor.value)) actor.value = null;
});

// ── 草稿：跟着窗口走的一份，换章、换页、关掉面板时把没存的先存掉 ──

const drafts = chapterDraftsOf(props.client);
const session = cheatSessionOf(props.client);
session.openName.value = openName;
onBeforeUnmount(() => {
    if (session.openName.value === openName) session.openName.value = null;
});
const slot = computed(() => (chapterId.value === null ? null : drafts.slot(chapterId.value)));
/** 草稿单独摆着：纸卡只有条目这一面。 */
const detached = computed(() => props.draftPlace !== null && props.draftPlace.form !== "stacked");
const leaf = computed<"items" | "draft">(() => (!drafts.available || detached.value ? "items" : (slot.value?.leaf ?? (items.value.length > 0 ? "items" : "draft"))));
/** 纸卡里换一份内容（翻面、换章）时往哪边挪。 */
const sheetSwap = ref({dx: 0, dy: 0, scrolled: 0});
const leaves = useTemplateRef<HTMLElement>("leaves");
const pickName = useTemplateRef<HTMLElement>("pickName");
/** 纸卡上写的是哪一章的哪一面；变了就是换了一份。 */
const leafKey = computed(() => `${chapterId.value ?? ""}:${leaf.value}`);
useHeightFollow(leafKey, () => leaves.value);
useWidthFollow(() => chapter.value?.id, () => pickName.value);
const quoted = computed(() => (session.quote.value !== null && session.quote.value.chapter === chapterId.value ? session.quote.value : null));
const quotes = computed(() => new Map((slot.value?.draft.sources ?? []).map((source) => [source.beat, source.quote])));
function turn(to: "items" | "draft", quote: string | null = null): void {
    const id = chapterId.value;
    if (id === null) return;
    if (to === "draft" && detached.value) {
        if (quote !== null) session.quote.value = {chapter: id, text: quote};
        return;
    }
    if (leaf.value === "draft") void drafts.flush(id);
    session.quote.value = null;
    if (leaf.value !== to) sheetSwap.value = {dx: to === "draft" ? TURN : -TURN, dy: 0, scrolled: scroller.value?.scrollTop ?? 0};
    drafts.turn(id, to);
    void nextTick(() => {
        toTop();
        if (quote !== null) session.quote.value = {chapter: id, text: quote};
    });
}
async function instruct(patch: {readonly readerChange?: string; readonly avoid?: readonly string[]}): Promise<string | null> {
    const id = chapterId.value;
    if (id === null) return null;
    const failure = await drafts.instruct(id, patch);
    return failure === null ? null : formatBeatFailure(failure, snapshot.value);
}

// ── 写前简报与体检：收在“更多”里，过期了、有没处理的在按钮上给一个点 ──

const loop = useChapterLoop({
    reads: props.reads, client: props.client, chapterId,
    derivedOutline: computed(() => items.value.map((item) => item.text).join("\n")),
    nameOf: (target) => snapshotName(props.beatsStore, target),
    plannedWords: computed(() => slot.value?.draft.target ?? null),
});
const loopNotice = computed(() => listOf(loop.notices.value.map((notice) => text(LOOP_NOTICE[notice.kind], notice.kind === "checkPending" ? {count: notice.count} : undefined)), text));

// ── 人物与伏笔两页写的是哪一章：这一章的读到以后整份一起换，等的时候照旧 ──

/** 一页要的全部东西，连同它是哪一章的。等着换的时候别的来源（条目、写作指示）已经是新一章的，不能掺进来。 */
interface PeopleView {readonly chapter: string; readonly data: PeopleReads | null; readonly present: readonly string[]; readonly itemsOf: (person: string) => number}
interface SeedsView {readonly chapter: string; readonly data: SeedReads | null; readonly decisions: typeof due.value; readonly wants: string | null}
const seedsSettled = computed(() => seeds.value.value !== null && !seeds.held.value && (!drafts.available || slot.value?.phase !== "reading"));
const peopleView = computed<PeopleView>((before) => {
    if (before !== undefined && peopleReads.held.value && !tooLong.value) return before;
    const now = items.value;
    return {chapter: chapterId.value ?? "", data: peopleReads.held.value ? null : peopleReads.value.value, present: present.value, itemsOf: (person) => countOf(now, person)};
});
const seedsView = computed<SeedsView>((before) => {
    if (before !== undefined && before.chapter !== chapterId.value && before.data !== null && !seedsSettled.value && seeds.phase.value !== "failed" && !tooLong.value) return before;
    // 伏笔与“读者惦记”是两次读取，都到了一起出来：先出一半，另一半会把它推下去。
    const settled = seedsSettled.value || seeds.phase.value === "failed";
    return {chapter: chapterId.value ?? "", data: seedsSettled.value ? seeds.value.value : null, decisions: due.value, wants: settled && slot.value?.phase === "ready" ? slot.value.wants : null};
});
const stale = computed(() => (shown.value === "people" ? peopleView.value.chapter !== chapterId.value : shown.value === "seeds" && seedsView.value.chapter !== chapterId.value));
/** 人物、伏笔换成另一章的那一下：方向同纸卡，滚动这时才归零（等的时候画面不动）。 */
const paneSwap = ref({dx: 0, dy: 0, scrolled: 0});
watch(() => (shown.value === "people" ? peopleView.value.chapter : shown.value === "seeds" ? seedsView.value.chapter : null), (now, before) => {
    if (now === null || before === null) return;
    paneSwap.value = {dx: 0, dy: sheetSwap.value.dy, scrolled: scroller.value?.scrollTop ?? 0};
    void nextTick(toTop);
});
const tooLong = ref(false);
let longer: ReturnType<typeof setTimeout> | undefined;
watch([() => (shown.value === "people" ? peopleReads.held.value : shown.value === "seeds" && !seedsSettled.value), chapterId], ([waiting]) => {
    clearTimeout(longer);
    tooLong.value = false;
    if (waiting) longer = setTimeout(() => (tooLong.value = true), TOO_LONG_MS);
});
onBeforeUnmount(() => clearTimeout(longer));

const metaOpen = ref(false);
const loopOpen = ref(false);
const expanded = ref<string | null>(null);
watch(chapterId, (next, previous) => {
    if (previous != null) void drafts.flush(previous);
    if (next !== null) void drafts.open(next);
    writes.leave();
    expanded.value = null;
    metaOpen.value = false;
    session.quote.value = null;
    secret.value = null;
    if (next === null || previous == null) return;
    // 往后翻从下面来，往前翻从上面来，和目录里的先后一致。
    const order = (id: string): number => idx.value.chapterById.get(id)?.order ?? 0;
    sheetSwap.value = {dx: 0, dy: order(next) >= order(previous) ? SHIFT : -SHIFT, scrolled: scroller.value?.scrollTop ?? 0};
    if (shown.value === "write") void nextTick(toTop);
}, {immediate: true});
// 第一次读到：占位的位置上淡入。
watch(() => loaded.value && chapter.value !== null, (ready) => {
    if (ready) void nextTick(() => main.value !== null && playContentEnter(main.value));
});
/** 打开时很快就读到的不画占位。 */
const slow = ref(false);
const slowTimer = setTimeout(() => (slow.value = true), PATIENCE_MS);
onBeforeUnmount(() => clearTimeout(slowTimer));
watch(() => props.reads.connection.value, (connection, before) => {
    if (connection === "no-project") {
        pinned.value = null;
        actor.value = null;
        writes.reset();
        drafts.reset();
    } else if (connection === "online") {
        if (!loaded.value) void props.beatsStore.ensureLoaded();
        // 断开时没存上的先存，再看别处改没改。
        if (before !== undefined && chapterId.value !== null) {
            const id = chapterId.value;
            void drafts.flush(id).then(() => drafts.open(id));
        }
    }
});
const flushHidden = (): void => {
    if (document.visibilityState === "hidden") void drafts.flushAll();
};
onMounted(() => {
    if (props.reads.connection.value !== "no-project") void props.beatsStore.ensureLoaded();
    document.addEventListener("visibilitychange", flushHidden);
});
onBeforeUnmount(() => {
    document.removeEventListener("visibilitychange", flushHidden);
    void drafts.flushAll();
});

// ── 条目上的动作 ──

function select(beat: string): void {
    const item = items.value.find((other) => other.beatId === beat);
    if (item !== undefined) props.beatsStore.select(beat, "chapter-cheat", item.tellingId);
}
function toggle(beat: string): void {
    expanded.value = expanded.value === beat ? null : beat;
    select(beat);
}
const MOVE = "move:";
function onAction(action: string, beat: string): void {
    const item = items.value.find((other) => other.beatId === beat);
    const here = chapterId.value;
    if (item === undefined || here === null) return;
    if (action.startsWith(MOVE)) {
        const to = action.slice(MOVE.length);
        void writes.moveTo(beat, to, "end", titleOf(to));
        return;
    }
    if (action === "edit") writes.edit(beat, item.text);
    else if (action === "quote") turn("draft", quotes.value.get(beat) ?? null);
    else if (action === "prose") props.onOpenChapter?.(here, item.spot ?? undefined);
    else if (action === "more") {
        select(beat);
        props.beatsStore.openBeatEditor("chapter-cheat", beat, "text");
    } else if (action === "next" && place.value?.next != null) void writes.moveTo(beat, place.value.next, "start", titleOf(place.value.next));
    else if (action === "net") {
        select(beat);
        props.onOpenCausalNet(beat);
    } else if (action === "arrange") {
        select(beat);
        props.onOpenArrange(here);
    } else if (action === "key") void writes.setKey(beat, !item.keyed);
    else if (action === "aside") void writes.setAside(beat);
}
/** 纸卡右上角那一枚：翻去草稿、翻回条目，草稿单独摆着时收回来。 */
const turnTo = computed<"stack" | "draft" | "items">(() => (detached.value ? "stack" : leaf.value === "items" ? "draft" : "items"));
function onTurn(): void {
    if (turnTo.value === "stack") props.draftPlace?.arrange("stacked");
    else turn(turnTo.value);
}
/** 底栏此刻说的是哪件事；换一件才淡一下，条数变了直接改。 */
const dock = computed(() => (reply.value !== null ? `reply:${reply.value.text}` : !detached.value && (leaf.value === "draft" || slot.value?.saving === "failed") ? "draft" : "count"));
/** 从占位到读到也是换一份。 */
const paneKey = (view: {readonly chapter: string; readonly data: unknown}): string => `${view.chapter}:${view.data === null ? "wait" : "ready"}`;
/** 收起以后变回去的每一处：这一拍改后的值写在前面。 */
const asideLines = computed(() => (aside.value?.patches ?? []).map((patch) => ({entry: patch.entry, look: patchLook(patch, entryName, text)})));

// ── 菜单 ──

const chaptersByVolume = computed(() => {
    const chapters = beatState.value.chapters.filter((item) => item.order > 0).sort((a, b) => a.order - b.order);
    const volumes = beatState.value.volumes.map((volume) => ({id: volume.id, label: volume.title.trim() || volume.label, chapters: chapters.filter((item) => item.volumeId === volume.id)}));
    const loose = chapters.filter((item) => !beatState.value.volumes.some((volume) => volume.id === item.volumeId));
    return [...volumes, ...(loose.length > 0 ? [{id: "", label: text("cheat.noVolume"), chapters: loose}] : [])].filter((volume) => volume.chapters.length > 0);
});
const GO = "go:";
const LINE = "line:";
/** 这一卷的章直接列，别的卷各是一级：几百章的书一张平铺的单子找不到东西。 */
const pickerItems = computed<DropdownMenuItemData[]>(() => {
    const here = chapterId.value;
    const option = (id: string): DropdownMenuItemData => ({id: `${GO}${id}`, label: titleOf(id), type: "radio", group: "chapter", checked: id === here});
    const mine = chaptersByVolume.value.find((volume) => volume.chapters.some((item) => item.id === here));
    const others = chaptersByVolume.value.filter((volume) => volume !== mine);
    const [previous, next] = [place.value?.previous ?? null, place.value?.next ?? null];
    const line = props.reads.line.value;
    return [
        {id: "previous", label: previous === null ? text("cheat.previousChapter") : text("cheat.previousTo", {title: titleOf(previous)}), disabled: previous === null},
        {id: "next", label: next === null ? text("cheat.nextChapter") : text("cheat.nextTo", {title: titleOf(next)}), disabled: next === null},
        {id: "sep-1", label: "", separator: true},
        ...(mine?.chapters ?? []).map((item) => option(item.id)),
        ...(others.length > 0 ? [{id: "sep-2", label: "", separator: true}, ...others.map((volume): DropdownMenuItemData => ({id: `v:${volume.id}`, label: volume.label, children: volume.chapters.map((item) => option(item.id))}))] : []),
        ...(props.reads.lineOptions.value.length > 1 ? [{id: "sep-3", label: "", separator: true}, {id: "lines", label: text("cheat.lines"), children: [
            {id: LINE, label: text("cheat.lineFollow"), type: "radio" as const, group: "line", checked: line === ""},
            ...props.reads.lineOptions.value.map((item): DropdownMenuItemData => ({id: `${LINE}${item.id}`, label: lineNameOf(item.id, props.reads.lineOptions.value, text), type: "radio", group: "line", checked: item.id === line})),
        ]}] : []),
    ];
});
function pickChapter(id: string): void {
    if (id === "previous" || id === "next") goChapter(place.value?.[id] ?? null);
    else if (id.startsWith(LINE)) props.reads.setLine(id.slice(LINE.length));
    else if (id.startsWith(GO) && id.slice(GO.length) !== chapterId.value) goChapter(id.slice(GO.length));
}
const lineChip = computed(() => {
    const line = props.reads.line.value;
    return line === "" || line === MAIN_LINE ? null : lineNameOf(line, props.reads.lineOptions.value, text);
});
const moveTargets = computed<DropdownMenuItemData[]>(() => {
    const groups = chaptersByVolume.value.map((volume) => ({...volume, chapters: volume.chapters.filter((item) => item.id !== chapterId.value)})).filter((volume) => volume.chapters.length > 0);
    const list = (chapters: readonly {readonly id: string}[]): DropdownMenuItemData[] => chapters.map((item) => ({id: `${MOVE}${item.id}`, label: titleOf(item.id)}));
    return groups.length === 1 ? list(groups[0]!.chapters) : groups.map((volume) => ({id: `mv:${volume.id}`, label: volume.label, children: list(volume.chapters)}));
});
const moreItems = computed<DropdownMenuItemData[]>(() => [
    ...(props.follow === null ? [{id: "split", label: text("cheat.splitArrange"), iconClass: "i-lucide-columns-3"}] : []),
    {id: "net", label: text("cheat.locateNet"), iconClass: "i-lucide-network", disabled: items.value.length === 0},
    {id: "ledger", label: text("cheat.ledger"), iconClass: "i-lucide-flag"},
    ...(props.onOpenSecrets === undefined ? [] : [{id: "secrets", label: text("cheat.whoKnows"), iconClass: "i-lucide-users"}]),
    {id: "loop", label: text(loopShown.value ? "cheat.closeLoop" : "cheat.openLoop"), iconClass: "i-lucide-scroll-text", ...(loopNotice.value === "" ? {} : {description: loopNotice.value})},
    ...(props.draftPlace === null || !drafts.available ? [] : [{id: "place", label: text("cheat.placeMenu"), iconClass: "i-lucide-layout-panel-top", children: draftPlaceItems(props.draftPlace, text)}]),
    ...(drafts.available ? [{id: "sep", label: "", separator: true}, {id: "meta", label: text("cheat.editMeta"), iconClass: "i-lucide-sliders-horizontal"}] : []),
]);
const loopShown = computed(() => loopOpen.value && pane.value === "write");
const moreLabel = computed(() => (loopNotice.value === "" ? text("cheat.more") : text("fmt.labeled", {label: text("cheat.more"), value: loopNotice.value})));
const loopBox = useTemplateRef<HTMLElement>("loopBox");
/** 展开完才知道有多高：条目多时它在视口外面，滚到看得见。 */
function showLoop(): void {
    const box = loopBox.value;
    if (box !== null) box.scrollIntoView({block: "nearest", behavior: motionMs(box, "--motion-move") > 0 ? "smooth" : "auto"});
}
function onMore(id: string): void {
    if (props.draftPlace !== null && pickDraftPlace(props.draftPlace, id)) return;
    if (id === "split") props.onOpenArrangeSplit(chapterId.value ?? undefined);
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

// ── 编辑更多：与因果网、编排共用的窗口 ──

const editOpen = computed(() => props.beatsStore.editWindow.value.open && props.beatsStore.editWindow.value.owner === "chapter-cheat");
const editBeatId = computed(() => (editOpen.value ? props.beatsStore.selection.value.beatId : null));
const editWorldId = computed(() => {
    const bid = editBeatId.value;
    return (bid ? idx.value.beatById.get(bid)?.worldId : null) ?? MAIN_LINE;
});
const editWorldView = computed(() => buildWorldView(idx.value, editWorldId.value));
const editTimes = computed(() => solveBeatTimes(idx.value, editWorldView.value));
const editRef = ref<InstanceType<typeof StoryBeatNetEdit> | null>(null);
const isReadonly = computed(() => readonlyReason.value !== null);
const editHost = useRealBeatEditHost({
    store: props.beatsStore,
    origin: "chapter-cheat",
    worldId: editWorldId,
    beatId: editBeatId,
    state: beatState,
    idx,
    view: editWorldView,
    times: editTimes,
    onStartPick: (_kind, beatId) => {
        // 挑拍要在图上点：关掉这里的编辑窗，到因果网接着做
        props.beatsStore.closeBeatEditor();
        props.onOpenCausalNet(beatId);
    },
    onGoBeat: (targetBeatId) => {
        props.beatsStore.select(targetBeatId, "chapter-cheat");
    },
    onRestoreDraft: (field, value) => {
        editRef.value?.restoreDraft(field, value);
    },
});

const root = useTemplateRef<HTMLElement>("root");
async function stepHistory(kind: "undo" | "redo"): Promise<void> {
    await writes.step(kind);
    // “撤回”按钮随这一行换掉时焦点会掉到页面上，接着按的 Ctrl+Z 就到不了这里；作者已经去了别处就不抢。
    if (document.activeElement === document.body) root.value?.focus({preventScroll: true});
}
function onKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.altKey || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z") return;
    if ((event.target as Element | null)?.closest?.("input, textarea, [contenteditable='true']")) return;
    event.preventDefault();
    void stepHistory(event.shiftKey ? "redo" : "undo");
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
    <div ref="root" class="ccv-root cp-scope" tabindex="-1" data-plot-chapter-cheat :data-cheat-chapter="chapterId ?? ''" @keydown="onKeydown">
        <!-- 面板头给了位置就送进去；没有（几个视图叠成标签、编排景的右岛）时画在自己顶上。 -->
        <header v-show="headAt === null && chapter !== null" class="ccv-head">
            <Teleport v-if="headAt !== null" :to="headAt.title"><span :class="chapter === null ? undefined : 'sr-only'">{{ text("cheat.title") }}</span></Teleport>
            <Teleport :to="headAt?.tabs ?? 'body'" :disabled="headAt === null">
                <div v-if="chapter !== null" ref="tabStrip" class="ccv-tabs cp-scope" role="tablist" :aria-label="text('cheat.title')" data-cheat-tabs>
                    <button v-for="tab in tabs" :key="tab.value" type="button" role="tab" class="ccv-tab nb-ui-focus-ring" :aria-selected="pane === tab.value" :tabindex="pane === tab.value ? 0 : -1" :data-tab-value="tab.value" @click="showPane(tab.value)" @pointerenter="warm(tab.value)" @focus="warm(tab.value)" @keydown="onTabKey"><span v-if="pane === tab.value" class="ccv-tab__plate nb-ui-plate" aria-hidden="true" data-cheat-tab-plate /><span class="nb-ui-bold-stable" :data-label="tab.label"><span>{{ tab.label }}</span></span><Transition name="cp-pop"><i v-if="tab.dot" class="ccv-tab__dot" role="img" :aria-label="text('cheat.seedsWaiting')" data-cheat-dot /></Transition></button>
                    <span ref="tabHover" class="nb-ui-hover-slide" aria-hidden="true" />
                </div>
            </Teleport>
            <Teleport :to="headAt?.end ?? 'body'" :disabled="headAt === null">
                <DropdownMenu v-if="chapter !== null" root-class="ccv-more" :items="moreItems" align="end" @select="onMore">
                    <button type="button" class="cp-icon cp-scope nb-ui-focus-ring" :aria-label="moreLabel" :title="moreLabel" data-cheat-more><span class="i-lucide-ellipsis" aria-hidden="true" /><Transition name="cp-pop"><i v-if="loopNotice !== '' && !loopShown" class="cp-icon__dot" aria-hidden="true" data-cheat-more-dot /></Transition></button>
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
                <div ref="scroller" class="ccv-scroll cp-scroll" tabindex="-1" data-cheat-scroll>
                    <div class="ccv-content" role="tabpanel" :aria-label="tabs.find((tab) => tab.value === shown)?.label" :style="swapStyle(swap)" :data-cheat-pane="shown">
                        <!-- 换页时只藏不拆。三页在同一处起，旧的浮着淡出、新的淡入。 -->
                        <Transition name="cp-swap">
                            <div v-show="shown === 'write'" class="ccv-pane">
                                <div class="ccv-spread">
                                    <button v-if="leaf === 'items' && drafts.available && !detached" type="button" class="ccv-peek ccv-peek--right" tabindex="-1" aria-hidden="true" :title="text('cheat.turnToDraft')" @click="turn('draft')" />
                                    <button v-if="leaf === 'draft' && items.length > 0" type="button" class="ccv-peek ccv-peek--left" tabindex="-1" aria-hidden="true" :title="text('cheat.turnToItems')" @click="turn('items')" />
                                    <section class="ccv-sheet cp-card" :style="swapStyle(sheetSwap)" :data-cheat-leaf="leaf">
                                        <header class="ccv-sheet__head" data-cheat-head :data-scene-detach="leaf === 'draft' && props.draftPlace !== null ? CHAPTER_DRAFT_VIEW : undefined">
                                            <DropdownMenu :items="pickerItems" root-class="ccv-pick" @select="pickChapter">
                                                <button type="button" class="ccv-pick__button nb-ui-focus-ring" :title="titleOf(chapter.id)" data-cheat-pick>
                                                    <h2 ref="pickName" class="ccv-pick__name" data-cheat-label><Transition name="cp-swap"><span :key="chapter.id" class="ccv-pick__words"><span v-if="named" class="ccv-pick__no">{{ String(chapter.order).padStart(2, "0") }}</span><span class="ccv-pick__title">{{ named ? chapter.title : chapter.label }}</span></span></Transition></h2>
                                                    <span v-if="lineChip !== null" class="ccv-pick__line" data-cheat-line>{{ lineChip }}</span>
                                                    <span class="i-lucide-chevron-down" aria-hidden="true" />
                                                </button>
                                            </DropdownMenu>
                                            <!-- 翻过去、翻回来、收回是同一枚按钮：换字时焦点不丢，接着按就翻回去。 -->
                                            <button v-if="drafts.available" type="button" class="ccv-turn nb-ui-focus-ring" :data-cheat-turn="turnTo" @click="onTurn">
                                                <Transition name="cp-fade">
                                                    <span :key="turnTo" class="ccv-turn__face">
                                                        <template v-if="turnTo === 'stack'"><span><span class="ccv-turn__verb">{{ text("cheat.takeBackDraft") }}</span>{{ text("cheat.draft") }}</span><span class="i-lucide-feather" aria-hidden="true" /></template>
                                                        <template v-else-if="turnTo === 'draft'"><span><span class="ccv-turn__verb">{{ text("cheat.turnTo") }}</span>{{ text("cheat.draft") }}</span><span class="i-lucide-feather" aria-hidden="true" /></template>
                                                        <template v-else><span class="i-lucide-chevron-left" aria-hidden="true" /><span><span class="ccv-turn__verb">{{ text("cheat.turnBack") }}</span>{{ items.length > 0 ? text("cheat.itemsCount", {count: items.length}) : text("cheat.items") }}</span></template>
                                                    </span>
                                                </Transition>
                                            </button>
                                        </header>
                                        <div ref="leaves" class="ccv-leaves">
                                            <Transition name="cp-swap">
                                                <div :key="leafKey" class="ccv-leaf">
                                                    <!-- 旧的那份拆掉时还会报一次选区，那时 `chapter` 已经是新的：这一份是哪一章的在画它时就定下。 -->
                                                    <template v-for="id in [chapter.id]" :key="id">
                                                        <ChapterMetaStrip
                                                            v-if="slot !== null && (leaf === 'items' || metaOpen)"
                                                            :open="metaOpen && slot.phase === 'ready'"
                                                            :roles="slot.draft.roles"
                                                            :target="slot.draft.target"
                                                            :avoid="slot.avoid"
                                                            :blocked="readonlyReason"
                                                            :save-avoid="(avoid) => instruct({avoid})"
                                                            @update:open="(open) => (metaOpen = open)"
                                                            @update:roles="(roles) => drafts.edit(id, {roles: [...roles]})"
                                                            @update:target="(target) => drafts.edit(id, {target})"
                                                        />
                                                        <ChapterItemList
                                                            v-if="leaf === 'items'"
                                                            :items="items"
                                                            :names="names"
                                                            :people="people"
                                                            :patches="looks"
                                                            :quotes="quotes"
                                                            :chapter-label="chapterTight"
                                                            :expanded="expanded"
                                                            :editing="editing"
                                                            :blocked="readonlyReason"
                                                            :has-next="place?.next != null"
                                                            :move-targets="moveTargets"
                                                            :adding="adding"
                                                            :add-busy="addBusy"
                                                            :add-failure="addFailure"
                                                            :spotlight="spotlight"
                                                            @toggle="toggle"
                                                            @action="onAction"
                                                            @save="writes.saveText"
                                                            @cancel-edit="writes.stopEdit"
                                                            @reorder="writes.reorder"
                                                            @open-person="openPerson"
                                                            @open-mark="openMark"
                                                            @update:adding="writes.typeNew"
                                                            @add="writes.addNew"
                                                        />
                                                        <ChapterDraftLeaf
                                                            v-else
                                                            :model-value="slot?.draft.text ?? ''"
                                                            :names="names"
                                                            :people="people"
                                                            :disabled="slot?.phase !== 'ready'"
                                                            :highlight="quoted"
                                                            :caret="slot?.caret ?? null"
                                                            @leave="(caret) => drafts.keepCaret(id, caret)"
                                                            @update:model-value="(words) => drafts.edit(id, {text: words})"
                                                            @blur="drafts.flush(id)"
                                                            @open-name="openName"
                                                        />
                                                    </template>
                                                </div>
                                            </Transition>
                                        </div>
                                        <Transition name="nb-ui-expand">
                                            <div v-if="aside !== null && leaf === 'items'" class="nb-ui-expand"><div>
                                                <div class="ccv-aside" role="group" :aria-label="text('cheat.asideHeading')" data-cheat-aside>
                                                    <p class="ccv-aside__head"><span>{{ text("cheat.asideHeading") }}</span><button type="button" class="ccv-aside__cancel nb-ui-focus-ring" data-cheat-aside-cancel @click="writes.cancelAside()">{{ text("cheat.asideCancel") }}</button><button type="button" class="ccv-aside__go nb-ui-focus-ring" data-cheat-aside-confirm @click="writes.confirmAside()">{{ text("cheat.asideConfirm") }}</button></p>
                                                    <p v-for="(line, at) in asideLines" :key="at" class="ccv-aside__line" data-cheat-aside-line><i :style="{background: people.get(line.entry)?.hue ?? `var(--cp-tint-${people.get(line.entry)?.tint ?? UNKNOWN_TINT})`}" aria-hidden="true" /><span><b>{{ line.look.who }}</b>{{ text("cheat.asideField", {field: line.look.field}) }}<template v-if="line.look.before !== null && line.look.after !== null"> {{ line.look.after }} → {{ line.look.before }}</template><template v-else> {{ text("cheat.asideGone", {value: line.look.after ?? line.look.field}) }}</template></span></p>
                                                </div>
                                            </div></div>
                                        </Transition>
                                    </section>
                                </div>
                                <Transition name="nb-ui-expand" @after-enter="showLoop">
                                    <div v-if="loopOpen" class="nb-ui-expand"><div>
                                        <div ref="loopBox" class="ccv-loop cp-card" data-cheat-loop>
                                            <ChapterLoop :state="loop" :chapter-id="chapter.id" :on-open-models="props.onOpenModels" />
                                        </div>
                                    </div></div>
                                </Transition>
                            </div>
                        </Transition>
                        <!-- 第一次去才挂上。写在里层：`v-if` 与 `v-show` 同在一个元素上时 Vue 会把进出各放两遍。 -->
                        <Transition name="cp-swap">
                            <div v-show="shown === 'people'" class="ccv-pane" :class="{'cp-held': stale}" :inert="stale" :style="swapStyle(paneSwap)">
                                <template v-if="visited.has('people')">
                                    <Transition name="cp-swap">
                                        <ChapterPeoplePane :key="paneKey(peopleView)" v-model:actor="actor" v-model:whole-book="wholeBook" :data="peopleView.data" :phase="peopleReads.phase.value" :people="people" :present="peopleView.present" :secret="secret" :items-of="peopleView.itemsOf" @show-items="showItemsOf" @open-entry="(id) => props.onOpenEntry?.(id)" />
                                    </Transition>
                                </template>
                            </div>
                        </Transition>
                        <Transition name="cp-swap">
                            <div v-show="shown === 'seeds'" class="ccv-pane" :class="{'cp-held': stale}" :inert="stale" :style="swapStyle(paneSwap)">
                                <template v-if="visited.has('seeds')">
                                    <Transition name="cp-swap">
                                        <ChapterSeedsPane :key="paneKey(seedsView)" :data="seedsView.data" :phase="seeds.phase.value" :decisions="seedsView.decisions" :wants="seedsView.wants" :save-wants="(words) => instruct({readerChange: words})" :blocked="readonlyReason" :chapter-no="chapterNo" :here="seedsView.chapter" @open-ledger="props.onOpenLedger()" @open-decisions="props.onOpenDecisions()" />
                                    </Transition>
                                </template>
                            </div>
                        </Transition>
                    </div>
                </div>
                <OverlayScrollbar :target="scroller" />
            </div>

            <Transition name="nb-ui-expand">
                <div v-if="!detached && slot !== null && slot.theirs !== null" class="ccv-clash nb-ui-expand"><ChapterDraftClash :mine="slot.draft" :theirs="slot.theirs" @keep="(choice) => drafts.resolve(chapter!.id, choice)" /></div>
            </Transition>

            <footer class="cp-dock">
                <Transition name="cp-fade">
                    <div v-if="pane === 'write'" :key="dock" class="cp-dock__line" role="status" data-cheat-dock>
                        <template v-if="reply !== null"><span class="cp-dock__reply" :data-tone="reply.tone" :title="reply.text" data-cheat-undo-notice>{{ reply.text }}</span><button v-if="reply.canUndo" type="button" class="cp-dock__act nb-ui-focus-ring" :disabled="isReadonly" :title="readonlyReason ?? undefined" data-cheat-undo @click="stepHistory('undo')">{{ text("cheat.takeBack") }}</button></template>
                        <ChapterDraftDock v-else-if="dock === 'draft'" :key="chapter.id" :drafts="drafts" :chapter-id="chapter.id" :reason="(failure) => formatBeatFailure(failure, snapshot)" />
                        <span v-else class="cp-dock__state" :data-tone="items.length > 0 ? 'ok' : undefined" data-cheat-count><i aria-hidden="true" /><span>{{ items.length === 0 ? text("cheat.noBeats") : written === 0 ? text("cheat.dockCount", {total: items.length}) : text("cheat.dockWritten", {total: items.length, written}) }}</span></span>
                    </div>
                    <div v-else key="links" class="cp-dock__line" data-cheat-footer>
                        <button v-if="props.follow === null" type="button" class="cp-dock__go nb-ui-focus-ring" data-cheat-split-arrange @click="props.onOpenArrangeSplit(chapterId ?? undefined)"><span class="i-lucide-columns-3" aria-hidden="true" />{{ text("cheat.splitArrange") }}</button>
                        <Transition name="cp-fade">
                            <button v-if="pane === 'people' && props.onOpenSecrets !== undefined" key="secrets" type="button" class="cp-dock__go nb-ui-focus-ring" data-end data-cheat-open-secrets @click="props.onOpenSecrets()"><span class="i-lucide-users" aria-hidden="true" />{{ text("cheat.stageOpenSecrets") }}</button>
                            <button v-else-if="pane === 'seeds'" key="ledger" type="button" class="cp-dock__go nb-ui-focus-ring" data-end data-cheat-open-ledger @click="props.onOpenLedger()"><span class="i-lucide-flag" aria-hidden="true" />{{ text("cheat.ledger") }}</button>
                        </Transition>
                    </div>
                </Transition>
            </footer>

            <!-- 编辑更多 -->
            <StoryBeatNetEdit
                ref="editRef"
                :open="editOpen"
                :data="editHost.panel.value"
                :pick-at="null"
                dock="body"
                :width="420"
                :max-height="620"
                :parse="editHost.parse"
                :preview="editHost.preview"
                :tellings="editHost.tellings.value"
                :perspectives="editHost.perspectives.value"
                :telling-go="false"
                :telling-add="false"
                :readonly="isReadonly"
                :readonly-reason="readonlyReason"
                :saving="props.beatsStore.busy.value"
                :field-errors="editHost.fieldErrors.value"
                @close="props.beatsStore.closeBeatEditor()"
                @text="editHost.handlers.text"
                @description="editHost.handlers.description"
                @certainty="editHost.handlers.certainty"
                @booked="editHost.handlers.booked"
                @opening="editHost.handlers.opening"
                @ending="editHost.handlers.ending"
                @standalone="editHost.handlers.standalone"
                @order="editHost.handlers.order"
                @take-out="editHost.handlers.takeOut"
                @join-scene="editHost.handlers.joinScene"
                @participants="editHost.handlers.participants"
                @place="editHost.handlers.place"
                @tags="editHost.handlers.tags"
                @tag-create-attach="editHost.handlers.tagCreateAttach"
                @tag-update="editHost.handlers.tagUpdate"
                @tag-delete="editHost.handlers.tagDelete"
                @time-add="editHost.handlers.timeAdd"
                @time-remove="editHost.handlers.timeRemove"
                @time-edge="editHost.handlers.timeEdge"
                @pick="editHost.handlers.pick"
                @why="editHost.handlers.why"
                @unlink="editHost.handlers.unlink"
                @go="editHost.handlers.go"
                @telling-perspective="editHost.handlers.tellingPerspective"
                @telling-remove="editHost.handlers.tellingRemove"
            />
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
    padding: 0 8px 0 12px;
}

.ccv-tabs {
    position: relative;
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 2px;
    isolation: isolate;
}

/* 选中的浮纸左缘和下面的纸卡对齐，页签的字和卡里的字对齐。 */
.ccv-tab {
    position: relative;
    display: inline-flex;
    height: 30px;
    flex: none;
    align-items: center;
    gap: 5px;
    padding: 0 14px;
    border-radius: var(--radius-control);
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
    padding: 8px 12px 18px;
    /* 旧的那页比新的长：多出来的不撑出滚动条。横向放开，纸边与投影不被切。 */
    overflow-y: clip;
}

/* 换着的两页都从这里起；旧的绝对定位，按内边距摆回同一处。 */
.ccv-pane {
    position: relative;
}

.ccv-content > .cp-swap-leave-active {
    position: absolute;
    top: calc(8px - var(--cp-scrolled, 0) * 1px);
    right: 12px;
    left: 12px;
}

.ccv-first {
    position: relative;
    flex: 1;
    padding: 8px 12px;
}

.ccv-leaves {
    position: relative;
}

.ccv-clash {
    flex: none;
}

/* ── 纸卡：条目与草稿是它的两面，另一面在边上露出一条纸边 ── */
.ccv-spread {
    position: relative;
}

.ccv-peek {
    position: absolute;
    z-index: 1;
    top: 10px;
    bottom: 10px;
    width: 12px;
    outline: 1px solid transparent;
    background: var(--bg-panel);
    box-shadow: var(--elevation-paper);
    transition: transform var(--motion-move) var(--ease-layout), outline-color var(--motion-base);
}

.ccv-peek--right {
    right: -5px;
    border-radius: 0 10px 10px 0;
    background: var(--bg-subtle);
}

.ccv-peek:hover {
    outline-color: color-mix(in srgb, var(--accent-main) 38%, transparent);
}

.ccv-peek--right:hover {
    transform: translateX(2px);
}

.ccv-peek--left {
    left: -5px;
    border-radius: 10px 0 0 10px;
}

.ccv-peek--left:hover {
    transform: translateX(-2px);
}

.ccv-sheet {
    position: relative;
    z-index: 2;
}

.ccv-sheet__head {
    display: flex;
    height: 44px;
    align-items: center;
    gap: 6px;
    padding: 0 8px 0 14px;
}

.ccv-sheet__head > :deep(.ccv-pick) {
    min-width: 0;
    flex: 0 1 auto;
}

.ccv-pick__button {
    display: inline-flex;
    max-width: 100%;
    height: 32px;
    align-items: center;
    gap: 5px;
    margin-inline-start: -6px;
    padding: 0 5px 0 6px;
    border-radius: 8px;
    transition: background-color var(--motion-fast);
}

.ccv-pick__button:hover,
.ccv-pick__button[data-state="open"] {
    background: var(--cp-press);
}

.ccv-pick__name {
    position: relative;
    display: inline-flex;
    min-width: 0;
    align-items: baseline;
    margin: 0;
    font: 600 17px/1 var(--cp-serif);
}

.ccv-pick__words {
    display: inline-flex;
    min-width: 0;
    align-items: baseline;
    gap: 6px;
}

.ccv-pick__words.cp-swap-leave-active {
    top: auto;
    right: auto;
}

.ccv-pick__no {
    flex: none;
    color: var(--text-secondary);
    font: 500 13px/1 var(--cp-serif);
    font-variant-numeric: tabular-nums;
}

/* 行高 1 时下伸的笔画会被省略号那层裁掉，上下各让一点。 */
.ccv-pick__title {
    min-width: 0;
    margin-block: -4px;
    padding-block: 4px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ccv-pick__line {
    max-width: 132px;
    flex: 0 1 auto;
    padding: 0 6px;
    border-radius: 6px;
    background: var(--cp-wash);
    color: var(--text-secondary);
    font: 500 13px/20px var(--font-ui);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ccv-pick__button > .i-lucide-chevron-down {
    width: 13px;
    height: 13px;
    flex: none;
    margin-inline-start: -1px;
    color: var(--text-secondary);
}

.ccv-turn {
    position: relative;
    display: inline-flex;
    height: 26px;
    flex: none;
    align-items: center;
    justify-content: flex-end;
    margin-inline-start: auto;
    padding: 0 8px;
    border-radius: 7px;
    color: var(--text-secondary);
    font-size: 13px;
    font-variant-numeric: tabular-nums;
    line-height: 1;
    white-space: nowrap;
    transition: background-color var(--motion-fast), color var(--motion-fast);
}

.ccv-turn:hover {
    background: var(--cp-wash);
    color: var(--text-main);
}

.ccv-turn__face {
    display: inline-flex;
    align-items: center;
    gap: 5px;
}

.ccv-turn__face > [class^="i-"] {
    width: 12.5px;
    height: 12.5px;
    color: var(--text-muted);
}

.ccv-turn:hover .ccv-turn__face > [class^="i-"] {
    color: var(--text-main);
}

/* ── 收起前核对 ── */
.ccv-aside {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 8px 12px 9px 14px;
    border-top: 1px solid color-mix(in srgb, var(--text-main) 7%, transparent);
    border-radius: 0 0 12px 12px;
    background: color-mix(in srgb, var(--bg-subtle) 45%, transparent);
}

.ccv-aside__head {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-bottom: 2px;
    font-size: 11.5px;
    font-weight: 600;
}

.ccv-aside__head button {
    padding: 2px 8px;
    border-radius: 5px;
    font-size: 11.5px;
    font-weight: 400;
}

.ccv-aside__cancel {
    margin-inline-start: auto;
    color: var(--text-muted);
}

.ccv-aside__cancel:hover {
    background: var(--cp-wash-2);
    color: var(--text-main);
}

.ccv-aside__go {
    background: var(--accent-bg);
    color: var(--accent-text);
}

.ccv-aside__line {
    display: flex;
    align-items: baseline;
    gap: 7px;
    padding: 5px 0;
    border-top: 1px solid var(--cp-line);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    line-height: 1.4;
}

.ccv-aside__line i {
    width: 7px;
    height: 7px;
    flex: none;
    border-radius: 50%;
}

.ccv-aside__line b {
    font-weight: 600;
}

.ccv-loop {
    margin-top: 10px;
    padding: 4px 14px;
}

@container chapter-plot (max-width: 336px) {
    .ccv-turn__verb {
        display: none;
    }
}
</style>
