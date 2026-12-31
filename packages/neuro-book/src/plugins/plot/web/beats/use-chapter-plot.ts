/**
 * “本章剧情”看的是哪一章、那一章的条目、细纲、人物与伏笔，以及写入与点来点去的状态（docs/specs/plot/author-ui.md 输出 33 到 38）。
 *
 * 面板（`ChapterCheatView.vue`）与从里面拿出来单独摆的几张卡（`ChapterCardView.vue`）看同一份：换章一起换，展开着的、选着的人、写到一半的字
 * 两边不会各有各的。怎么翻页、怎么滚动归各自的组件，这里没有。
 */

import {computed, effectScope, nextTick, onScopeDispose, ref, shallowRef, watch} from "vue";
import type {EffectScope, Ref} from "vue";

import {MAIN_LINE} from "@notnotype/nb-canon/schema";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import {draftMarkOf} from "../../core/split/align";
import type {PlotCard} from "../../shared/sidebar";
import type {AuthorOutputs, PlotAuthorClient} from "../author";
import {lineNameOf} from "../labels";
import {usePlotText} from "../text";
import {formatBeatFailure} from "./canon-bridge";
import type {CardPlaces} from "./card-places";
import {chapterPlace} from "./chapter-cheat";
import {cheatSessionOf} from "./chapter-cheat-session";
import {chapterDraftsOf} from "./chapter-draft-store";
import {chapterItems} from "./chapter-items";
import type {ChapterItem, ItemMark, KnownName, ProseSpot} from "./chapter-items";
import {noteCards as cardsOf} from "./chapter-outline-view";
import {beatsSeen, chapterLineOf, stateSeen} from "./chapter-line";
import {useChapterPlotReads} from "./chapter-plot-reads";
import type {PeopleReads, SeedReads} from "./chapter-plot-reads";
import {snapshotName} from "./chapter-reads";
import {dueDecisions} from "./chapter-seeds";
import type {FirstChapter} from "./first-chapter-record";
import {changesNothing, patchLook} from "./item-patch";
import type {PlotBeatsSharedStore} from "./shared-store";
import {buildBeatIndex} from "./story-beat-model";
import type {BeatState} from "./story-beat-model";
import {EMPTY_BEAT_STATE, useChapterFocus, usePlotRoster} from "./use-chapter-focus";
import {useChapterSplit} from "./use-chapter-split";
import {useChapterWrites} from "./use-chapter-writes";
import {useOutlineNotes} from "./use-outline-notes";
import {useSplitLive} from "./use-split-live";
import {useTouchedBeats} from "./use-touched-beats";

export interface ChapterPlotOptions {
    readonly reads: CanonReads;
    readonly client: PlotAuthorClient;
    readonly beatsStore: PlotBeatsSharedStore;
    readonly activeDocument: Readonly<Ref<string>>;
    readonly follow: (() => string | null) | null;
    readonly firstChapter: FirstChapter | null;
    readonly places: CardPlaces | null;
    readonly onOpenCausalNet: (beatId: string) => void;
    readonly onOpenArrange: (chapterId: string) => void;
    readonly onOpenChapter?: (chapterId: string, spot?: ProseSpot) => void;
    readonly onOpenEntry?: (entryId: string) => void;
}

/** 要读的三页；谁正画着哪一页由画的人报上来，没人看的不读、不计时。 */
export type ReadPane = "outline" | "people" | "seeds";

/** 点一处名字、标记或条目要去看的地方。 */
export type PlotTarget =
    | {readonly to: "person"; readonly id: string | null}
    | {readonly to: "secret"; readonly id: string}
    | {readonly to: "seeds"}
    /** 只看这个人的条目。 */
    | {readonly to: "items"; readonly person: string}
    | {readonly to: "beat"; readonly beat: string}
    /** 粗纲；给了 `quote` 时选中那一句。 */
    | {readonly to: "draft"; readonly quote: string | null};
const CARD_OF = {person: "present", secret: "knowing", seeds: "seeds", items: "beats", beat: "beats"} as const satisfies Readonly<Record<Exclude<PlotTarget["to"], "draft">, PlotCard>>;

/** 一页要的全部东西，连同它是哪一章的。等着换的时候别的来源（条目、写作指示）已经是新一章的，不能掺进来。 */
export interface OutlineView {readonly chapter: string; readonly data: AuthorOutputs["chapterOutline"] | null; readonly items: readonly ChapterItem[]; readonly avoid: readonly string[]}
export interface PeopleView {readonly chapter: string; readonly data: PeopleReads | null; readonly present: readonly string[]; readonly itemsOf: (person: string) => number}
export interface SeedsView {readonly chapter: string; readonly data: SeedReads | null; readonly decisions: ReturnType<typeof dueDecisions>; readonly wants: string | null}
/** 从占位到读到也是换一份。 */
export const viewKey = (view: {readonly chapter: string; readonly data: unknown}): string => `${view.chapter}:${view.data === null ? "wait" : "ready"}`;

/** 等这么久还没读到，就不留着上一章的了。 */
const TOO_LONG_MS = 610;
export const MOVE = "move:";
const SCENE = "scene:";
const GO = "go:";
const LINE = "line:";

export type ChapterPlot = ReturnType<typeof createChapterPlot>;

/** 在组件的 `setup` 里、自己的 `effectScope` 里建；作用域收掉时没存的先存。 */
function createChapterPlot(options: ChapterPlotOptions) {
    const {reads, client, beatsStore, places, onOpenChapter, onOpenEntry} = options;
    const text = usePlotText();
    const port = useText();

    // ── 看哪一章：正在编辑的章；编辑的不是章时留着上一次的，或跟着别处选中的那一拍 ──

    const {pinned, activeChapter, loaded, beatState, idx, chapterId, chapter, titleOf} = useChapterFocus({client, beatsStore, activeDocument: options.activeDocument, follow: options.follow});
    const snapshot = computed(() => beatsStore.snapshot.value);
    /** 这一章按哪条线算：条目、条数、关系、知情与写入都用它。拍还没读到时为 null。 */
    const viewLine = computed(() => (snapshot.value === null || chapterId.value === null ? null : chapterLineOf(snapshot.value, chapterId.value, reads.line.value)));
    /** 这条线上看得到的拍；`beatState` 是全书各条线的，给换章、编辑更多用。 */
    const lineState = computed<BeatState>(() => {
        const view = viewLine.value === null ? null : beatsStore.canonView(viewLine.value);
        return view === null ? EMPTY_BEAT_STATE : stateSeen(beatState.value, beatsSeen(view));
    });
    const lineIdx = computed(() => (lineState.value === beatState.value ? idx.value : buildBeatIndex(lineState.value)));
    const place = computed(() => (chapterId.value === null ? null : chapterPlace(beatState.value, chapterId.value)));
    const named = computed(() => chapter.value !== null && chapter.value.title.trim() !== "" && chapter.value.title.trim() !== chapter.value.label);
    const chapterNo = (id: string): string => String(idx.value.chapterById.get(id)?.order ?? id);
    const chapterTight = (id: string): string => (idx.value.chapterById.has(id) ? text("cheat.chapterTight", {index: chapterNo(id)}) : id);
    /** 一句话里写整个的：第 1 章《章名》，没起名的只写第几章。 */
    const chapterFull = (id: string): string => {
        const title = idx.value.chapterById.get(id)?.title.trim() ?? "";
        return title === "" || title === idx.value.chapterById.get(id)?.label ? chapterTight(id) : text("cheat.chapterNamed", {index: chapterNo(id), title});
    };
    /** 正在编辑正文时换章就是换开着的正文，两边不会各看各的；别的时候只换这里看的章。 */
    function goChapter(id: string | null): void {
        if (id === null) return;
        if (activeChapter.value !== null && onOpenChapter !== undefined) onOpenChapter(id);
        else pinned.value = id;
    }

    const readonlyReason = computed(() => {
        const blocked = reads.writeBlocked.value;
        if (blocked !== null) return port.t(blocked);
        if (reads.connection.value !== "online") return text("cheat.offlineReadonly");
        return null;
    });

    // ── 名册：印章、颜色、句子里认得出的名字 ──

    const {people, names} = usePlotRoster(beatsStore);
    const entryName = (id: string): string | null => snapshot.value?.entryById.get(id)?.name ?? null;

    // ── 读：谁正画着哪一页 ──

    const watchers = shallowRef<ReadonlyArray<() => ReadonlySet<ReadPane>>>([]);
    /** 报上正画着哪几页，到调用它的组件卸下为止。 */
    function watchPanes(shown: () => ReadonlySet<ReadPane>): void {
        watchers.value = [...watchers.value, shown];
        onScopeDispose(() => (watchers.value = watchers.value.filter((item) => item !== shown)));
    }
    const isShown = (pane: ReadPane): boolean => watchers.value.some((shown) => shown().has(pane));

    const actor = ref<string | null>(null);
    const wholeBook = ref(false);
    const secret = ref<string | null>(null);
    const present = computed(() => [...new Set(items.value.flatMap((item) => item.cast.map((person) => person.id)))]);
    /** 指着或聚焦“人物”页签时先读：点下去时多半已经读到了。 */
    const eager = ref<string | null>(null);
    const {changes, outline: outlineReads, seeds, people: peopleReads} = useChapterPlotReads({
        reads, client, beatsStore, chapterId, line: viewLine, text, actor, wholeBook,
        nameOf: (target) => snapshotName(beatsStore, target),
        peopleShown: computed(() => isShown("people") || (eager.value !== null && eager.value === chapterId.value)),
        present: computed(() => present.value),
    });

    const session = cheatSessionOf(client);
    const writes = useChapterWrites({store: beatsStore, chapterId, line: viewLine, blocked: readonlyReason, changes: () => changes.fresh(), text, session});
    const items = computed((): readonly ChapterItem[] => {
        const now = snapshot.value;
        if (now === null || chapterId.value === null) return [];
        const saving = writes.saving.value;
        return chapterItems(chapterId.value, {state: lineState.value, index: lineIdx.value, changes: now.changes, tellings: now.tellings, entries: now.entryById, patches: changes.value.value ?? []})
            .map((item) => (saving?.beat === item.beatId ? {...item, text: saving.text} : item));
    });
    const looks = computed(() => new Map((changes.value.value ?? []).map((item) => [item.change, item.patches.filter((patch) => !changesNothing(patch)).map((patch) => patchLook(patch, entryName, text))])));
    const written = computed(() => items.value.filter((item) => item.state === "written").length);
    const due = computed(() => {
        if (chapterId.value === null || seeds.value.value === null) return [];
        const near = new Set(items.value.flatMap((item) => [item.beatId, ...item.cast.map((person) => person.id), ...item.marks.map((mark) => mark.id)]));
        return dueDecisions(chapterId.value, seeds.value.value.decisions, near);
    });
    // 选着的人被删了：回到在场的人，不留一个没有名字的。
    watch(people, (all) => {
        if (loaded.value && actor.value !== null && !all.has(actor.value)) actor.value = null;
    });

    // ── 粗纲：跟着窗口走的一份 ──

    const drafts = chapterDraftsOf(client);
    const slot = computed(() => (chapterId.value === null ? null : drafts.slot(chapterId.value)));
    /** 每条节拍说的是粗纲里的哪句话。 */
    const quotes = computed(() => new Map((snapshot.value?.changes ?? []).flatMap((change) => {
        const mark = draftMarkOf(change);
        return mark === null || mark.chapter !== chapterId.value ? [] : [[change.id, mark.quote] as const];
    })));
    const split = useChapterSplit(client, chapterId, viewLine);
    const live = useSplitLive(split, items);
    // 又开拆了：上一句回话说的已经是更早的事。
    watch(() => split.state.value.kind === "running", (running) => {
        if (running) writes.hush();
    }, {flush: "sync"});
    async function instruct(patch: {readonly readerChange?: string; readonly avoid?: readonly string[]}): Promise<string | null> {
        const id = chapterId.value;
        if (id === null) return null;
        const failure = await drafts.instruct(id, patch);
        return failure === null ? null : formatBeatFailure(failure, snapshot.value);
    }

    // ── 细纲、人物与伏笔写的是哪一章：这一章的读到以后整份一起换，等的时候照旧 ──

    /** 有人在看、等得太久了没有。 */
    function lateOf(held: () => boolean): Readonly<Ref<boolean>> {
        const late = ref(false);
        let timer: ReturnType<typeof setTimeout> | undefined;
        watch([held, chapterId], ([waiting]) => {
            clearTimeout(timer);
            late.value = false;
            if (waiting) timer = setTimeout(() => (late.value = true), TOO_LONG_MS);
        });
        onScopeDispose(() => clearTimeout(timer));
        return late;
    }
    const outlineLate = lateOf(() => isShown("outline") && outlineReads.held.value);
    const outlineView = computed<OutlineView>((before) => {
        if (before !== undefined && outlineReads.held.value && !outlineLate.value) return before;
        return {chapter: chapterId.value ?? "", data: outlineReads.held.value ? null : outlineReads.value.value, items: items.value, avoid: slot.value?.avoid ?? []};
    });
    const notes = useOutlineNotes({
        session, chapterId, blocked: readonlyReason, write: writes.write, text,
        outline: () => (outlineReads.held.value || outlineReads.value.value?.chapter !== chapterId.value ? null : outlineReads.value.value),
    });
    const noteCards = computed(() => {
        const {data} = outlineView.value;
        const wordsOf = (id: string): readonly string[] => {
            const entry = snapshot.value?.entryById.get(id);
            return [...new Set([data?.names[id]?.name ?? entry?.name ?? id, ...(entry?.aliases ?? [])])];
        };
        return data === null ? new Map<string, never>() : cardsOf(data, {text, wordsOf});
    });
    const outlineCount = computed(() => {
        const groups = outlineView.value.data?.groups ?? [];
        const count = groups.reduce((sum, group) => sum + group.beats.length, 0);
        const scenes = new Set(groups.flatMap((group) => (group.scene === null ? [] : [group.scene]))).size;
        return count === 0 ? null : scenes === 0 ? text("cheat.count", {count}) : text("cheat.outline.scenes", {scenes, count});
    });
    const {lit, waiting: outlineChanged} = useTouchedBeats({
        outline: computed(() => (outlineReads.held.value || outlineReads.value.value?.chapter !== chapterId.value ? null : outlineReads.value.value)),
        scope: computed(() => `${viewLine.value ?? ""}:${chapterId.value ?? ""}`),
        shown: computed(() => isShown("outline")),
    });

    const countOf = (list: readonly ChapterItem[], person: string): number => list.filter((item) => item.cast.some((member) => member.id === person)).length;
    const peopleLate = lateOf(() => isShown("people") && peopleReads.held.value);
    const peopleView = computed<PeopleView>((before) => {
        if (before !== undefined && peopleReads.held.value && !peopleLate.value) return before;
        const now = items.value;
        return {chapter: chapterId.value ?? "", data: peopleReads.held.value ? null : peopleReads.value.value, present: present.value, itemsOf: (person) => countOf(now, person)};
    });

    const seedsSettled = computed(() => seeds.value.value !== null && !seeds.held.value && (!drafts.available || slot.value?.phase !== "reading"));
    const seedsLate = lateOf(() => isShown("seeds") && !seedsSettled.value);
    const seedsView = computed<SeedsView>((before) => {
        if (before !== undefined && before.chapter !== chapterId.value && before.data !== null && !seedsSettled.value && seeds.phase.value !== "failed" && !seedsLate.value) return before;
        // 伏笔与“读者惦记”是两次读取，都到了一起出来：先出一半，另一半会把它推下去。
        const settled = seedsSettled.value || seeds.phase.value === "failed";
        return {chapter: chapterId.value ?? "", data: seedsSettled.value ? seeds.value.value : null, decisions: due.value, wants: settled && slot.value?.phase === "ready" ? slot.value.wants : null};
    });
    /** 手头画着的是上一章的。 */
    const stale = {
        outline: computed(() => outlineView.value.chapter !== chapterId.value),
        people: computed(() => peopleView.value.chapter !== chapterId.value),
        seeds: computed(() => seedsView.value.chapter !== chapterId.value),
    } as const;
    const settled = {
        outline: computed(() => outlineReads.value.value !== null && !outlineReads.held.value),
        people: computed(() => peopleReads.value.value !== null && !peopleReads.held.value),
        seeds: seedsSettled,
    } as const;

    // ── 点来点去：单独摆着的在它自己那扇窗里看，叠着的到面板里看，面板没开就打开它 ──

    const expanded = ref<string | null>(null);
    const metaOpen = ref(false);
    /** 从人物卡过来只看他的条目；点别处、换页或换章就恢复。 */
    const spotlight = ref<string | null>(null);
    const panel = shallowRef<((target: PlotTarget) => void) | null>(null);
    /** 面板还没开时要去的地方；面板挂上时接着去。 */
    let pending: PlotTarget | null = null;
    /** 刚叫到的那扇窗：它自己滚过去、拿焦点。每次都换一个对象。 */
    const called = shallowRef<{readonly card: PlotCard; readonly add?: boolean} | null>(null);
    /** 去单独摆着的节拍里记一条。 */
    const callToAdd = (): void => void (called.value = {card: "beats", add: true});
    function attachPanel(show: (target: PlotTarget) => void): void {
        panel.value = show;
        onScopeDispose(() => {
            if (panel.value === show) panel.value = null;
        });
        const waiting = pending;
        pending = null;
        if (waiting !== null) void nextTick(() => show(waiting));
    }
    function select(beat: string): void {
        const item = items.value.find((other) => other.beatId === beat);
        if (item !== undefined) beatsStore.select(beat, "chapter-cheat", item.tellingId);
    }
    function toggle(beat: string): void {
        expanded.value = expanded.value === beat ? null : beat;
        select(beat);
    }
    function go(target: PlotTarget): void {
        if (target.to === "person" || target.to === "secret") {
            actor.value = target.to === "person" ? target.id : null;
            wholeBook.value = false;
        }
        if (target.to === "secret") secret.value = target.id;
        else if (target.to === "beat") {
            expanded.value = target.beat;
            select(target.beat);
        }
        if (target.to !== "draft" && places?.floating(CARD_OF[target.to]) === true) {
            if (target.to === "items") spotlight.value = target.person;
            called.value = {card: CARD_OF[target.to]};
        } else if (target.to === "draft" && places?.floating("draft") === true) {
            if (target.quote !== null && chapterId.value !== null) session.quote.value = {chapter: chapterId.value, text: target.quote};
        } else if (panel.value !== null) panel.value(target);
        else {
            pending = target;
            places?.showPanel();
        }
    }
    function openMark(mark: ItemMark): void {
        go(mark.kind === "seed" ? {to: "seeds"} : {to: "secret", id: mark.id});
    }
    function openName(name: KnownName): void {
        if (name.kind === "person") go({to: "person", id: name.entry});
        else if (name.kind === "entry") onOpenEntry?.(name.entry);
        else if (name.kind === "secret") go({to: "secret", id: name.entry});
        else go({to: "seeds"});
    }
    session.openName.value = openName;
    onScopeDispose(() => {
        if (session.openName.value === openName) session.openName.value = null;
    });
    function endSpotlight(event: Event): void {
        if (event.target instanceof Element && event.target.closest('[data-cheat-spot="lit"]') !== null) return;
        spotlight.value = null;
    }
    watch(spotlight, (on, was) => {
        if (on !== null && was === null) document.addEventListener("pointerdown", endSpotlight, true);
        if (on === null && was !== null) document.removeEventListener("pointerdown", endSpotlight, true);
    });
    onScopeDispose(() => document.removeEventListener("pointerdown", endSpotlight, true));

    // ── 条目上的动作 ──

    /** 这一章讲到的几场，按先讲到的排。 */
    const scenes = computed(() => {
        const all = new Map<string, {readonly id: string; readonly title: string; readonly beats: Set<string>}>();
        for (const {beatId} of items.value) {
            const id = lineIdx.value.beatById.get(beatId)?.sceneId;
            const title = id === undefined ? undefined : lineIdx.value.sceneById.get(id)?.title;
            if (id === undefined || title === undefined) continue;
            (all.get(id) ?? all.set(id, {id, title, beats: new Set()}).get(id)!).beats.add(beatId);
        }
        return [...all.values()];
    });
    const sceneMenu = (beat: string): readonly DropdownMenuItemData[] => {
        const now = scenes.value.find((scene) => scene.beats.has(beat));
        return [
            ...scenes.value.map((scene): DropdownMenuItemData => ({id: `${SCENE}${scene.id}`, label: scene.title, ...(scene === now ? {shortcut: text("cheat.here")} : {})})),
            ...(now === undefined ? [] : [{id: "sep", label: "", separator: true}, {id: SCENE, label: text("cheat.leaveScene")}]),
        ];
    };

    function onAction(action: string, beat: string): void {
        const item = items.value.find((other) => other.beatId === beat);
        const here = chapterId.value;
        if (item === undefined || here === null) return;
        if (action.startsWith(MOVE)) {
            const to = action.slice(MOVE.length);
            void writes.moveTo(beat, to, "end", titleOf(to));
            return;
        }
        if (action.startsWith(SCENE)) {
            const to = action.slice(SCENE.length);
            const now = scenes.value.find((scene) => scene.beats.has(beat));
            if (to === "") void writes.setScene(beat, null, now?.title ?? "");
            else if (to !== now?.id) void writes.setScene(beat, to, scenes.value.find((scene) => scene.id === to)?.title ?? "");
            return;
        }
        if (action === "edit") writes.edit(beat, item.text);
        else if (action === "note") notes.write({kind: "beat", beat}, "beats");
        else if (action === "quote") go({to: "draft", quote: quotes.value.get(beat) ?? null});
        else if (action === "prose") onOpenChapter?.(here, item.spot ?? undefined);
        else if (action === "more") {
            select(beat);
            beatsStore.openBeatEditor("chapter-cheat", beat, "text");
        } else if (action === "next" && place.value?.next != null) void writes.moveTo(beat, place.value.next, "start", titleOf(place.value.next));
        else if (action === "net") {
            select(beat);
            options.onOpenCausalNet(beat);
        } else if (action === "arrange") {
            select(beat);
            options.onOpenArrange(here);
        } else if (action === "key") void writes.setKey(beat, !item.keyed);
        else if (action === "aside") void writes.setAside(beat);
    }
    async function addNew(): Promise<void> {
        if (await writes.addNew()) options.firstChapter?.done();
    }

    // ── 菜单 ──

    const chaptersByVolume = computed(() => {
        const chapters = beatState.value.chapters.filter((item) => item.order > 0).sort((a, b) => a.order - b.order);
        const volumes = beatState.value.volumes.map((volume) => ({id: volume.id, label: volume.title.trim() || volume.label, chapters: chapters.filter((item) => item.volumeId === volume.id)}));
        const loose = chapters.filter((item) => !beatState.value.volumes.some((volume) => volume.id === item.volumeId));
        return [...volumes, ...(loose.length > 0 ? [{id: "", label: text("cheat.noVolume"), chapters: loose}] : [])].filter((volume) => volume.chapters.length > 0);
    });
    /** 每一章讲到几条，按看着的那条线，和目录的数一样。 */
    const beatsIn = computed(() => {
        const all = new Map<string, Set<string>>();
        for (const {chapterId: id, beatId} of lineState.value.tellings) (all.get(id) ?? all.set(id, new Set()).get(id)!).add(beatId);
        return all;
    });
    /** 这一卷的章直接列，别的卷各是一级：几百章的书一张平铺的单子找不到东西。 */
    const pickerItems = computed<DropdownMenuItemData[]>(() => {
        const here = chapterId.value;
        const option = (id: string): DropdownMenuItemData => {
            const count = beatsIn.value.get(id)?.size ?? 0;
            return {id: `${GO}${id}`, label: titleOf(id), ...(id === here ? {shortcut: text("cheat.here")} : count === 0 ? {} : {shortcut: text("cheat.count", {count})})};
        };
        const mine = chaptersByVolume.value.find((volume) => volume.chapters.some((item) => item.id === here));
        const others = chaptersByVolume.value.filter((volume) => volume !== mine);
        const [previous, next] = [place.value?.previous ?? null, place.value?.next ?? null];
        const line = reads.line.value;
        return [
            {id: "previous", label: previous === null ? text("cheat.previousChapter") : text("cheat.previousTo", {title: titleOf(previous)}), disabled: previous === null},
            {id: "next", label: next === null ? text("cheat.nextChapter") : text("cheat.nextTo", {title: titleOf(next)}), disabled: next === null},
            {id: "sep-1", label: "", separator: true},
            ...(mine?.chapters ?? []).map((item) => option(item.id)),
            ...(others.length > 0 ? [{id: "sep-2", label: "", separator: true}, ...others.map((volume): DropdownMenuItemData => ({id: `v:${volume.id}`, label: volume.label, children: volume.chapters.map((item) => option(item.id))}))] : []),
            ...(reads.lineOptions.value.length > 1 ? [{id: "sep-3", label: "", separator: true}, {id: "lines", label: text("cheat.lines"), children: [
                {id: LINE, label: text("cheat.lineFollow"), type: "radio" as const, group: "line", checked: line === ""},
                ...reads.lineOptions.value.map((item): DropdownMenuItemData => ({id: `${LINE}${item.id}`, label: lineNameOf(item.id, reads.lineOptions.value, text), type: "radio", group: "line", checked: item.id === line})),
            ]}] : []),
        ];
    });
    function pickChapter(id: string): void {
        if (id === "previous" || id === "next") goChapter(place.value?.[id] ?? null);
        else if (id.startsWith(LINE)) reads.setLine(id.slice(LINE.length));
        else if (id.startsWith(GO) && id.slice(GO.length) !== chapterId.value) goChapter(id.slice(GO.length));
    }
    const lineChip = computed(() => {
        const line = reads.line.value;
        return line === "" || line === MAIN_LINE ? null : lineNameOf(line, reads.lineOptions.value, text);
    });
    const moveTargets = computed<DropdownMenuItemData[]>(() => {
        const groups = chaptersByVolume.value.map((volume) => ({...volume, chapters: volume.chapters.filter((item) => item.id !== chapterId.value)})).filter((volume) => volume.chapters.length > 0);
        const list = (chapters: readonly {readonly id: string}[]): DropdownMenuItemData[] => chapters.map((item) => ({id: `${MOVE}${item.id}`, label: titleOf(item.id)}));
        return groups.length === 1 ? list(groups[0]!.chapters) : groups.map((volume) => ({id: `mv:${volume.id}`, label: volume.label, children: list(volume.chapters)}));
    });
    /** 几张纸共用的卡头；没有章时为 null。 */
    const headProps = computed(() => (chapter.value === null ? null : {
        chapterId: chapter.value.id,
        no: named.value ? String(chapter.value.order).padStart(2, "0") : null,
        title: named.value ? chapter.value.title : chapter.value.label,
        fullTitle: titleOf(chapter.value.id),
        line: lineChip.value,
        items: pickerItems.value,
    }));

    // ── 换章、断开、关页：没存的先存 ──

    watch(chapterId, (next, previous) => {
        if (previous != null) void drafts.flush(previous);
        if (next !== null) void drafts.open(next);
        writes.leave();
        expanded.value = null;
        metaOpen.value = false;
        spotlight.value = null;
        session.quote.value = null;
        secret.value = null;
    }, {immediate: true});
    watch(() => reads.connection.value, (connection, before) => {
        if (connection === "no-project") {
            pinned.value = null;
            actor.value = null;
            writes.reset();
            drafts.reset();
        } else if (connection === "online") {
            if (!loaded.value) void beatsStore.ensureLoaded();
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
    document.addEventListener("visibilitychange", flushHidden);
    if (reads.connection.value !== "no-project") void beatsStore.ensureLoaded();
    onScopeDispose(() => {
        document.removeEventListener("visibilitychange", flushHidden);
        // 正在改的那句照样存。
        writes.leave();
        void drafts.flushAll();
    });

    /** 从哪里按下撤销、重做都是同一摞。 */
    async function stepHistory(kind: "undo" | "redo", root: HTMLElement | null): Promise<void> {
        await writes.step(kind);
        // “撤回”按钮随这一行换掉时焦点会掉到页面上，接着按的 Ctrl+Z 就到不了这里；作者已经去了别处就不抢。
        if (document.activeElement === document.body) root?.focus({preventScroll: true});
    }
    function onHistoryKey(event: KeyboardEvent, root: HTMLElement | null): void {
        if (event.defaultPrevented || event.altKey || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z") return;
        if ((event.target as Element | null)?.closest?.("input, textarea, [contenteditable='true']")) return;
        event.preventDefault();
        void stepHistory(event.shiftKey ? "redo" : "undo", root);
    }

    /** “编辑更多”的窗口由先挂上的那一块画，几块都开着时只有一扇。 */
    const editors = shallowRef<readonly symbol[]>([]);
    function claimEditor(): Readonly<Ref<boolean>> {
        const mine = Symbol("chapter-plot-editor");
        editors.value = [...editors.value, mine];
        onScopeDispose(() => (editors.value = editors.value.filter((item) => item !== mine)));
        return computed(() => editors.value[0] === mine);
    }

    return {
        options, text, session, drafts, writes, places, reads, beatsStore,
        pinned, loaded, beatState, idx, chapterId, chapter, titleOf, snapshot, place, chapterNo, chapterTight, chapterFull, readonlyReason,
        people, names, entryName, items, looks, written, due, quotes, slot, instruct, split, live,
        actor, wholeBook, secret, eager, seeds, outlineReads, peopleReads, outlineView, outlineCount, notes, noteCards, lit, outlineChanged, peopleView, seedsView, stale, settled, watchPanes,
        sceneMenu, expanded, metaOpen, spotlight, called, callToAdd, attachPanel, select, toggle, go, openMark, openName, onAction, addNew,
        moveTargets, headProps, pickChapter, stepHistory, onHistoryKey, claimEditor,
    };
}

/** 这个组件自己的一份：IDE 模式的分屏、编排景的右岛。 */
export function useOwnChapterPlot(options: ChapterPlotOptions): ChapterPlot {
    const scope = effectScope(true);
    onScopeDispose(() => scope.stop());
    return scope.run(() => createChapterPlot(options))!;
}

const shared = new WeakMap<PlotAuthorClient, {readonly plot: ChapterPlot; readonly scope: EffectScope; users: number}>();
/**
 * 写作景里面板与单独摆着的几张卡共用的一份：先挂上的建、最后卸下的收。几处传的 `options` 要是同一套对象，建的人卸下以后别的还在用它。
 * 在组件的 `setup` 里调用。
 */
export function useSharedChapterPlot(options: ChapterPlotOptions): ChapterPlot {
    let held = shared.get(options.client);
    if (held === undefined) {
        const scope = effectScope(true);
        held = {scope, plot: scope.run(() => createChapterPlot(options))!, users: 0};
        shared.set(options.client, held);
    }
    const mine = held;
    mine.users += 1;
    onScopeDispose(() => {
        mine.users -= 1;
        if (mine.users > 0) return;
        shared.delete(options.client);
        mine.scope.stop();
    });
    return mine.plot;
}
