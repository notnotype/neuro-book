<script setup lang="ts">
/**
 * 从“本章剧情”里拿出来单独摆着的一张卡（同名 .md）：整扇浮窗就是那张卡。跟着正文走；分屏开着两章时头上才写是哪一章。内容、展开着的条目、写到一半的字和面板是同一份，
 * 换章一起换。合同见 docs/specs/plot/author-ui.md 输出 36 的“单独摆”与 docs/specs/ui/workbench-shell.md 输出 46。
 */
import {computed, nextTick, provide, useTemplateRef, watch} from "vue";
import type {Ref} from "vue";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {PlotCard} from "../../../shared/sidebar";
import type {PlotAuthorClient} from "../../author";
import {CARD_FRAME} from "../../beats/card-frame";
import {CARD_NAMES} from "../../beats/card-places";
import type {CardPlaces} from "../../beats/card-places";
import {keepTyping} from "../../beats/chapter-cheat-session";
import type {ProseSpot} from "../../beats/chapter-items";
import type {FirstChapter} from "../../beats/first-chapter-record";
import type {PlotBeatsSharedStore} from "../../beats/shared-store";
import {useSharedChapterPlot, viewKey} from "../../beats/use-chapter-plot";
import type {ReadPane} from "../../beats/use-chapter-plot";
import {useKeepFocus} from "../../beats/keep-focus";
import {useStripReveal} from "../../beats/use-split-live";
import {usePlotText} from "../../text";
import ReadFailure from "../ReadFailure.vue";
import ChapterBeatEditor from "./ChapterBeatEditor.vue";
import ChapterBeatsLeaf from "./ChapterBeatsLeaf.vue";
import ChapterCard from "./ChapterCard.vue";
import ChapterOutlineLeaf from "./ChapterOutlineLeaf.vue";
import ChapterPeoplePane from "./ChapterPeoplePane.vue";
import ChapterSeedsPane from "./ChapterSeedsPane.vue";
import ChapterSheetHead from "./ChapterSheetHead.vue";
import ChapterSplitStrip from "./ChapterSplitStrip.vue";
import "./chapter-plot.css";

defineOptions({name: "ChapterCardView"});

const props = withDefaults(defineProps<{
    card: PlotCard;
    reads: CanonReads;
    client: PlotAuthorClient;
    beatsStore: PlotBeatsSharedStore;
    activeDocument: Readonly<Ref<string>>;
    /** 编辑区此刻画在眼前的几章，同面板。 */
    visibleChapters?: Readonly<Ref<readonly string[]>>;
    places: CardPlaces;
    onOpenCausalNet: (beatId: string) => void;
    onOpenArrange: (chapterId: string) => void;
    onOpenChapter?: (chapterId: string, spot?: ProseSpot) => void;
    onOpenEntry?: (entryId: string) => void;
    onOpenLedger: () => void;
    onOpenDecisions: () => void;
    onOpenModels: () => void;
    firstChapter?: FirstChapter | null;
    /** 这张卡自己多高：窗没拉过大小时跟着它长。 */
    onFit?: (height: number) => void;
}>(), {visibleChapters: undefined, onOpenChapter: undefined, onOpenEntry: undefined, firstChapter: null, onFit: undefined});

const text = usePlotText();
const plot = useSharedChapterPlot({
    reads: props.reads, client: props.client, beatsStore: props.beatsStore, activeDocument: props.activeDocument, visibleChapters: props.visibleChapters, follow: null, firstChapter: props.firstChapter, places: props.places,
    onOpenCausalNet: props.onOpenCausalNet, onOpenArrange: props.onOpenArrange, onOpenChapter: props.onOpenChapter, onOpenEntry: props.onOpenEntry,
});
const {loaded, chapterId, chapter, nameOn, chapterNo, chapterFull, readonlyReason, people, items, written, instruct, session, writes, actor, wholeBook, secret, seeds, peopleReads, peopleView, seedsView, outlineView, outlineCount, stale, called} = plot;
const {reply} = writes;
const beatsCount = computed(() => (items.value.length === 0 ? text("cheat.beatsZero") : text("cheat.beatsCount", {total: items.value.length, written: written.value})));

const PANE = {beats: null, outline: "outline", relations: "people", knowing: "people", present: "people", wants: "seeds", seeds: "seeds", due: "seeds"} as const satisfies Readonly<Record<PlotCard, Exclude<ReadPane, "beats"> | null>>;
const pane = PANE[props.card];
plot.watchPanes(() => new Set<ReadPane>(props.card === "beats" ? ["beats"] : pane === null ? [] : [pane]));
/** 内容写的是哪一章：等着换的时候还是上一章的，窗头跟着内容走。 */
const showing = computed(() => (pane === "outline" ? outlineView.value.chapter : pane === "people" ? peopleView.value.chapter : pane === "seeds" ? seedsView.value.chapter : (chapterId.value ?? "")));
provide(CARD_FRAME, {places: props.places, floating: props.card, chapter: () => nameOn(showing.value), fit: (height) => props.onFit?.(height)});
const held = computed(() => pane !== null && stale[pane].value);

const root = useTemplateRef<HTMLElement>("root");
useKeepFocus(() => root.value);
const {split} = plot;
useStripReveal(split, root);
/** 节拍卡浮着时没拆成由这里说；粗纲也单独摆着时归它那扇说，不报两遍。 */
const strip = computed(() => (props.card === "beats" && split.state.value.kind === "failed" && split.state.value.folded !== true && !props.places.floating("draft") ? split.state.value.code : null));
function noteSelf(): void {
    split.fold();
    plot.callToAdd();
}
// 别处点到这张卡里的东西：滚到那一处，焦点过来，窗跟着到最上面。
watch(called, (now) => {
    if (now?.card !== props.card) return;
    void nextTick(() => {
        if (now.add === true) {
            const box = root.value?.querySelector<HTMLElement>("[data-cheat-add-text]");
            box?.scrollIntoView({block: "nearest"});
            box?.focus({preventScroll: true});
            return;
        }
        const row = plot.expanded.value === null ? null : root.value?.querySelector(`[data-cheat-beat="${CSS.escape(plot.expanded.value)}"]`);
        const spot = props.card !== "beats" ? null : (root.value?.querySelector('[data-cheat-spot="lit"]') ?? row ?? null);
        spot?.scrollIntoView({block: "nearest"});
        (spot?.querySelector<HTMLElement>("[data-cheat-toggle]") ?? root.value)?.focus({preventScroll: true});
    });
});
/** 换章时往哪边挪，同面板里的纸卡。 */
const dy = computed<{readonly at: number; readonly by: number}>((before) => {
    const at = plot.idx.value.chapterById.get(chapterId.value ?? "")?.order ?? 0;
    return before === undefined || before.at === at ? (before ?? {at, by: 0}) : {at, by: at > before.at ? 6 : -6};
});
</script>

<template>
    <div ref="root" class="ccw cp-scope" tabindex="-1" :data-plot-card="props.card" :data-cheat-chapter="chapterId ?? ''" :style="{'--cp-dx': 0, '--cp-dy': dy.by, '--cp-scrolled': 0}" @keydown="plot.onHistoryKey($event, root)">
        <!-- 没有章可看时也有头：窗拖得动、看得出是哪张。 -->
        <ChapterCard v-if="chapter === null" :card="props.card">
            <template #head><span>{{ text(CARD_NAMES[props.card]) }}</span></template>
            <ReadFailure v-if="!loaded && props.beatsStore.error.value !== null" :failure="props.beatsStore.error.value" @retry="props.beatsStore.retry()" />
            <p v-else class="cp-blank" role="status">{{ text(props.reads.connection.value === "no-project" ? "page.unbound" : loaded ? "cheat.noChapterTitle" : "page.loading") }}</p>
        </ChapterCard>
        <ChapterCard v-else-if="props.card === 'beats' || props.card === 'outline'" :card="props.card">
            <template #sheet="{attrs}">
                <ChapterSheetHead v-if="props.card === 'beats'" v-bind="attrs" :heading="text('cheat.items')" :chapter="nameOn(chapter.id)" :count="beatsCount" />
                <ChapterSheetHead v-else v-bind="attrs" variant="script" :heading="text('cheat.tabOutline')" :chapter="nameOn(showing)" :count="outlineCount" />
            </template>
            <Transition name="nb-ui-expand">
                <div v-if="props.card === 'beats' && strip !== null" class="nb-ui-expand"><div><ChapterSplitStrip :code="strip" :on-draft="false" :retry-disabled="readonlyReason !== null" @back="plot.go({to: 'draft', quote: null})" @retry="split.start(split.plan.value.pending === 0)" @note="noteSelf()" @models="props.onOpenModels()" @dismiss="split.fold()" /></div></div>
            </Transition>
            <div v-if="props.card === 'beats'" class="ccw__swap"><Transition name="cp-swap"><div :key="chapter.id"><ChapterBeatsLeaf v-for="id in [chapter.id]" :key="id" :plot="plot" :chapter-id="id" /></div></Transition></div>
            <ChapterOutlineLeaf v-else :plot="plot" />
            <template #foot>
                <Transition name="nb-ui-expand"><div v-if="reply !== null" class="ccw__dock nb-ui-expand"><div><p class="cp-dock" role="status" data-cheat-card-dock><span class="cp-dock__reply" :data-tone="reply.tone" :title="reply.text">{{ reply.text }}</span><button v-if="reply.undo !== null" type="button" class="cp-dock__act cp-hit nb-ui-focus-ring" :disabled="readonlyReason !== null" :title="readonlyReason ?? text('fmt.labeled', {label: text('cheat.takeBack'), value: reply.undo})" data-cheat-undo @click="plot.stepHistory('undo', root)">{{ text("cheat.takeBack") }}</button></p></div></div></Transition>
            </template>
        </ChapterCard>
        <div v-else class="ccw__pane" :class="{'cp-held': held}" :inert="held"><Transition name="cp-swap">
            <ChapterPeoplePane v-if="pane === 'people'" :key="viewKey(peopleView)" v-model:actor="actor" v-model:whole-book="wholeBook" class="ccw__pane" :only="props.card as 'relations' | 'knowing' | 'present'" :data="peopleView.data" :phase="peopleReads.phase.value" :people="people" :present="peopleView.present" :secret="secret" :items-of="peopleView.itemsOf" @show-items="(person) => plot.go({to: 'items', person})" @open-entry="(id) => props.onOpenEntry?.(id)" />
            <ChapterSeedsPane v-else :key="viewKey(seedsView)" class="ccw__pane" :only="props.card as 'wants' | 'seeds' | 'due'" :data="seedsView.data" :phase="seeds.phase.value" :decisions="seedsView.decisions" :wants="seedsView.wants" :save-wants="(words) => instruct({readerChange: words})" :typed="session.typing.value[`wants:${seedsView.chapter}`] ?? null" :blocked="readonlyReason" :chapter-no="chapterNo" :chapter-title="chapterFull" @update:typed="(words) => keepTyping(session, `wants:${seedsView.chapter}`, words)" @open-ledger="props.onOpenLedger()" @open-decisions="props.onOpenDecisions()" />
        </Transition></div>
        <ChapterBeatEditor :plot="plot" />
    </div>
</template>

<style scoped>
.ccw {
    position: relative;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    outline: none;
    color: var(--text-main);
    overflow: hidden;
}

.ccw__pane {
    position: relative;
    height: 100%;
}

.ccw__pane.cp-swap-leave-active {
    inset: 0;
}

.ccw__swap {
    position: relative;
}

.ccw__dock {
    flex: none;
    border-top: 1px solid var(--cp-line);
}
</style>
