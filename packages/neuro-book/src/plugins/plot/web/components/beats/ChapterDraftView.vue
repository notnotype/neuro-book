<script setup lang="ts">
/**
 * 单独摆着的草稿（同名 .md）：从“本章剧情”的纸卡里拿出来的那一面，停在右岛下半或自己浮着，IDE 模式里是一个普通视图。
 * 字、章、选区与纸卡里那一面是同一份。合同见 docs/specs/plot/author-ui.md 输出 36 的“单独摆”。
 */
import {computed, onBeforeUnmount, onMounted, useTemplateRef, watch} from "vue";
import type {Ref} from "vue";

import {DropdownMenu, OverlayScrollbar} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";
import type {ViewHeadSlots} from "nbook/plugins/workbench/shared/contracts";

import type {PlotAuthorClient} from "../../author";
import {formatBeatFailure} from "../../beats/canon-bridge";
import {cheatSessionOf} from "../../beats/chapter-cheat-session";
import {chapterDraftsOf} from "../../beats/chapter-draft-store";
import type {KnownName} from "../../beats/chapter-items";
import {draftPlaceItems, pickDraftPlace} from "../../beats/draft-place";
import type {DraftPlace} from "../../beats/draft-place";
import {chapterLineOf} from "../../beats/chapter-line";
import {useChapterSplit} from "../../beats/use-chapter-split";
import type {PlotBeatsSharedStore} from "../../beats/shared-store";
import {useChapterFocus, usePlotRoster} from "../../beats/use-chapter-focus";
import {usePlotText} from "../../text";
import ReadFailure from "../ReadFailure.vue";
import ChapterDraftClash from "./ChapterDraftClash.vue";
import ChapterDraftDock from "./ChapterDraftDock.vue";
import ChapterDraftLeaf from "./ChapterDraftLeaf.vue";
import ChapterSheetHead from "./ChapterSheetHead.vue";
import ChapterSplitNote from "./ChapterSplitNote.vue";
import ChapterSplitPanel from "./ChapterSplitPanel.vue";
import ChapterSplitStrip from "./ChapterSplitStrip.vue";
import "./chapter-plot.css";

defineOptions({name: "ChapterDraftView"});

const props = withDefaults(defineProps<{
    reads: CanonReads;
    client: PlotAuthorClient;
    beatsStore: PlotBeatsSharedStore;
    activeDocument: Readonly<Ref<string>>;
    /** 编辑区此刻画在眼前的几章，同面板。 */
    visibleChapters?: Readonly<Ref<readonly string[]>>;
    /** 场景里怎么摆；IDE 模式里没有，不画“摆法”。 */
    place?: DraftPlace | null;
    headSlots?: Pick<ViewHeadSlots, "title" | "afterTitle" | "end"> | null;
    /** 在浮窗里：整扇窗就是那张卡，头自己画，和叠着时一样。 */
    ownHead?: boolean;
    onOpenEntry?: (entryId: string) => void;
    /** 去设置里配模型（拆节拍没有可用的模型时）。 */
    onOpenModels: () => void;
}>(), {visibleChapters: undefined, place: null, headSlots: null, ownHead: false, onOpenEntry: undefined});

const text = usePlotText();
const port = useText();
const {loaded, chapterId, titleOf, named, pinned, beatState} = useChapterFocus({client: props.client, beatsStore: props.beatsStore, activeDocument: props.activeDocument, visibleChapters: props.visibleChapters, follow: null});
const {people, names} = usePlotRoster(props.beatsStore);
const drafts = chapterDraftsOf(props.client);
const session = cheatSessionOf(props.client);
const hasBeats = computed(() => beatState.value.tellings.some((telling) => telling.chapterId === chapterId.value));
const slot = computed(() => (chapterId.value === null ? null : drafts.slot(chapterId.value)));
const snapshot = computed(() => props.beatsStore.snapshot.value);
const readonlyReason = computed(() => {
    const blocked = props.reads.writeBlocked.value;
    if (blocked !== null) return port.t(blocked);
    return props.reads.connection.value === "online" ? null : text("cheat.offlineReadonly");
});
const split = useChapterSplit(props.client, chapterId, computed(() => (snapshot.value === null || chapterId.value === null ? null : chapterLineOf(snapshot.value, chapterId.value, props.reads.line.value))));
const beatTexts = computed(() => new Map((snapshot.value?.changes ?? []).map((change) => [change.id, change.text] as const)));
const {done: splitDone, open: splitOpen, gone: splitGone} = split;
const strip = computed(() => (split.state.value.kind === "failed" && split.state.value.folded !== true ? split.state.value.code : null));
/** Ctrl+回车：存下，接着就拆。 */
function saveAndSplit(id: string): void {
    void drafts.flush(id);
    if (split.plan.value.pending > 0 && readonlyReason.value === null && ["idle", "failed", "stopped"].includes(split.state.value.kind)) split.start();
}
const quote = computed(() => (session.quote.value !== null && session.quote.value.chapter === chapterId.value ? session.quote.value : null));

watch(chapterId, (next, previous) => {
    if (previous != null) void drafts.flush(previous);
    if (next !== null && drafts.slot(next) === null) void drafts.open(next);
}, {immediate: true});
watch(() => props.reads.connection.value, (connection) => {
    if (connection === "no-project") {
        pinned.value = null;
        drafts.reset();
    } else if (connection === "online" && !loaded.value) void props.beatsStore.ensureLoaded();
});
onMounted(() => {
    if (props.reads.connection.value !== "no-project") void props.beatsStore.ensureLoaded();
});
onBeforeUnmount(() => void drafts.flushAll());

function openName(name: KnownName): void {
    if (session.openName.value !== null) session.openName.value(name);
    else props.onOpenEntry?.(name.entry);
}

/** 卡头右边的字数，同面板里那张。 */
const words = computed(() => {
    const count = [...(slot.value?.draft.text ?? "").replace(/\s+/gu, "")].length;
    return count === 0 ? null : text("cheat.words", {count});
});

const scroller = useTemplateRef<HTMLElement>("scroller");
const placeItems = computed(() => (props.place === null ? [] : draftPlaceItems(props.place, text)));
/** 面板头里的位置；合同不带 DOM 类型，在这里认成元素。 */
const headAt = computed(() => {
    const slots = props.headSlots;
    return slots && slots.title instanceof HTMLElement && slots.afterTitle instanceof HTMLElement && slots.end instanceof HTMLElement ? {title: slots.title, after: slots.afterTitle, end: slots.end} : null;
});
</script>

<template>
    <div class="cdv-root cp-scope" data-plot-chapter-draft :data-cheat-chapter="chapterId ?? ''">
        <ChapterSheetHead v-if="props.ownHead" class="cdv-head" data-window-drag="" :heading="text('cheat.draft')" :chapter="chapterId !== null && loaded && named ? titleOf(chapterId) : null" :count="words" />
        <template v-else-if="headAt !== null">
            <Teleport :to="headAt.title"><span>{{ text("cheat.draft") }}</span></Teleport>
            <Teleport :to="headAt.after"><Transition name="cp-fade"><span v-if="chapterId !== null && loaded && named" :key="chapterId" class="cdv-chapter cp-scope" data-cheat-draft-chapter>{{ titleOf(chapterId) }}</span></Transition></Teleport>
            <Teleport :to="headAt.end">
                <DropdownMenu v-if="props.place !== null" :items="placeItems" align="end" @select="(id) => props.place !== null && pickDraftPlace(props.place, id)">
                    <button type="button" class="cp-icon cp-scope nb-ui-focus-ring" :aria-label="text('cheat.place')" :title="text('cheat.place')" data-cheat-place><span class="i-lucide-layout-panel-top" aria-hidden="true" /></button>
                </DropdownMenu>
            </Teleport>
        </template>
        <div v-if="props.reads.connection.value === 'no-project'" class="cdv-state"><p>{{ text("page.unbound") }}</p></div>
        <div v-else-if="!loaded && props.beatsStore.error.value !== null" class="cdv-state"><ReadFailure :failure="props.beatsStore.error.value" @retry="props.beatsStore.retry()" /></div>
        <div v-else-if="!loaded" class="cdv-state"><p role="status" aria-busy="true">{{ text("page.loading") }}</p></div>
        <div v-else-if="chapterId === null" class="cdv-state" data-cheat-empty><p>{{ text("cheat.noChapterTitle") }}</p></div>
        <template v-else>
            <div class="cdv-main">
                <div ref="scroller" class="cdv-scroll cp-scroll" :data-card="props.ownHead ? '' : undefined" data-cheat-draft-scroll data-window-scroll>
                    <section class="cdv-sheet" :class="{'cp-card': !props.ownHead}">
                        <Transition name="nb-ui-expand">
                            <div v-if="strip !== null" class="cdv-strip nb-ui-expand"><div><ChapterSplitStrip :code="strip" on-draft noteless @models="props.onOpenModels()" @dismiss="split.fold()" /></div></div>
                        </Transition>
                        <Transition name="cp-swap"><div :key="chapterId" class="cdv-leaf"><ChapterDraftLeaf
                            v-for="id in [chapterId]"
                            :key="id"
                            :model-value="slot?.draft.text ?? ''"
                            :caret="slot?.caret ?? null"
                            :names="names"
                            :people="people"
                            :disabled="slot?.phase !== 'ready'"
                            :highlight="quote"
                            @update:model-value="(words) => drafts.edit(id, {text: words})"
                            @leave="(caret) => drafts.keepCaret(id, caret)"
                            @blur="drafts.flush(id)"
                            @save="saveAndSplit(id)"
                            @open-name="openName"
                        /></div></Transition>
                    </section>
                </div>
                <OverlayScrollbar :target="scroller" />
            </div>
            <Transition name="nb-ui-expand">
                <div v-if="slot !== null && slot.theirs !== null" class="cdv-clash nb-ui-expand"><ChapterDraftClash :mine="slot.draft" :theirs="slot.theirs" @keep="(choice) => drafts.resolve(chapterId!, choice)" /></div>
            </Transition>
            <Transition name="nb-ui-expand">
                <div v-if="splitGone.length > 0 || splitOpen" class="cdv-clash nb-ui-expand"><ChapterSplitPanel :done="splitOpen ? splitDone : null" :gone="splitGone" :text-of="(beat) => beatTexts.get(beat) ?? null" :name-of="(id) => snapshot?.entryById.get(id)?.name ?? null" :failure="split.failure.value" :working="split.working.value" :blocked="readonlyReason" @drop="split.drop" @settle="split.settle" /></div>
            </Transition>
            <!-- 面板里的那张卡没有这一行：拿着它停在面板上面时先收着，离开了才展开，拿起、放回都不突然多一截少一截。 -->
            <Transition name="nb-ui-expand"><div v-if="props.place?.returning !== true" class="cdv-foot nb-ui-expand"><div><footer class="cp-dock">
                <Transition name="cp-fade">
                    <div :key="splitDone === null ? 'draft' : 'split'" class="cp-dock__line" role="status">
                        <ChapterSplitNote v-if="splitDone !== null" v-model:open="splitOpen" :done="splitDone" :blocked="readonlyReason" @hold="split.hold" @undo="props.beatsStore.undo('chapter-cheat')" />
                        <ChapterDraftDock v-else :key="chapterId" :drafts="drafts" :chapter-id="chapterId" :has-beats="hasBeats" :reason="(failure) => formatBeatFailure(failure, snapshot)" :split="split" :blocked="readonlyReason" />
                    </div>
                </Transition>
            </footer></div></div></Transition>
        </template>
    </div>
</template>

<style scoped>
.cdv-root {
    display: flex;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    flex-direction: column;
    color: var(--text-main);
    container: chapter-plot / inline-size;
    overflow: hidden;
}

.cdv-chapter {
    min-width: 0;
    color: var(--text-muted);
    font-size: 12px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cdv-main {
    position: relative;
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
}

.cdv-scroll {
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
    padding: 12px 10px;
    overflow: hidden auto;
    overscroll-behavior: contain;
}

/* 浮着时整扇窗就是那张卡，里面不再套一张。 */
.cdv-scroll[data-card] {
    padding: 0;
}

.cdv-head {
    flex: none;
}

/* 和叠着时是同一张纸卡；字少时也铺满，点空白处就能写。 */
.cdv-sheet {
    position: relative;
    display: flex;
    flex: 1 0 auto;
    flex-direction: column;
}

.cdv-foot,
.cdv-clash,
.cdv-strip {
    flex: none;
}

/* 纸卡的圆角在这里由说明条自己接着。 */
.cdv-strip > div {
    border-radius: 12px 12px 0 0;
}

.cdv-leaf,
.cdv-leaf > :deep(.cdl) {
    display: flex;
    flex: 1 0 auto;
    flex-direction: column;
}

.cdv-sheet :deep(.cdl-text) {
    min-height: 96px;
    flex: 1 0 auto;
    border-radius: 12px;
}

.cdv-state {
    display: grid;
    flex: 1;
    place-items: center;
    padding: 16px;
    color: var(--text-muted);
    font-size: 13px;
    text-align: center;
}
</style>
