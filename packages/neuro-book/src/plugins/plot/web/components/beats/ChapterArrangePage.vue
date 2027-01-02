<script setup lang="ts">
/**
 * 章节编排工作台编辑页壳组件（docs/specs/plot/chapter-arrange.md）：
 * 承接工作台编辑器页生命周期、未开作品/初次读取失败/断线降级只读态与页签状态持久化，
 * 内部渲染真实数据驱动的 `StoryBeatArrange` 并与因果网共用窗口级 `PlotBeatsSharedStore`。
 *
 * 结构节奏带与跨章伏笔也在这里配上数据：拍归画布，字数来自 canon 的共用缓存，伏笔来自作者账本（与伏笔页同一份
 * 读法与编辑抽屉）。没有账本客户端时只画画布。编排景里把“未讲拍”“伏笔构想”两页的内容交给右岛（`beats/arrange-island.ts`）。
 */
import {computed, onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch} from "vue";

import {Button} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import SceneActionStrip from "nbook/ui/menus/SceneActionStrip.vue";
import {useSceneStageActions} from "nbook/ui/menus/scene-actions";

import type {ChapterWordCounts} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";
import {ARRANGE_SCENE_ID} from "../../../shared/scenes";

import type {PlotAuthorClient} from "../../author";
import {nodesPerChapter} from "../../beats/arrange-axis";
import type {ArrangeAxis} from "../../beats/arrange-axis";
import type {ArrangeIslandController, ArrangeIslandPage} from "../../beats/arrange-island";
import {memoryArrangeStrands} from "../../beats/arrange-strands-record";
import type {ArrangeStrandsPrefs} from "../../beats/arrange-strands-record";
import type {PlotBeatsSharedStore} from "../../beats/shared-store";
import {useForeshadowDesk} from "../../foreshadow-desk";
import {useForeshadowLedger} from "../../foreshadow-ledger";
import type {ChapterArrangePageState} from "../../pages";
import {usePlotText} from "../../text";
import {bt} from "../../beats/beat-text";
import ForeshadowEditing from "../ForeshadowEditing.vue";
import ForeshadowIdeaList from "../ForeshadowIdeaList.vue";
import ReadFailure from "../ReadFailure.vue";
import ArrangeRhythm from "./ArrangeRhythm.vue";
import ArrangeStrands from "./ArrangeStrands.vue";
import StoryBeatArrange from "./StoryBeatArrange.vue";

const props = withDefaults(defineProps<{
    reads: CanonReads;
    beatsStore: PlotBeatsSharedStore;
    state: ChapterArrangePageState;
    /** 作者账本的客户端；没有时不读伏笔、不画跨章伏笔。 */
    client?: PlotAuthorClient | null;
    /** 跨章伏笔的开合与高，按作品记着；没给时只在这一页里记着。 */
    strands?: ArrangeStrandsPrefs | null;
    /** 各章正文字数；没有时章头不写字数，节奏带不画字数柱。 */
    chapterWords?: ChapterWordCounts | null;
    island?: ArrangeIslandController | null;
    openEntry?: ((id: string) => void) | undefined;
    /** 打开一章的正文。 */
    openChapter?: ((id: string) => void) | undefined;
}>(), {client: null, strands: null, chapterWords: null, island: null, openEntry: undefined, openChapter: undefined});

const text = usePlotText();
const port = useText();
const stageActions = useSceneStageActions(ARRANGE_SCENE_ID);
const rootRef = useTemplateRef<HTMLElement>("rootRef");
const arrangeWidth = shallowRef(1200);
const arrangeCompact = computed(() => arrangeWidth.value < 720);
let arrangeObserver: ResizeObserver | null = null;

onMounted(() => {
    if (props.reads.connection.value !== "no-project") {
        void props.beatsStore.ensureLoaded();
    }
    if (rootRef.value !== null && rootRef.value.clientWidth > 0) {
        arrangeWidth.value = Math.round(rootRef.value.clientWidth);
    }
    if (typeof ResizeObserver !== "undefined" && rootRef.value !== null) {
        arrangeObserver = new ResizeObserver((entries) => {
            const w = entries[entries.length - 1]?.contentRect.width ?? rootRef.value?.clientWidth ?? 0;
            if (w > 0) arrangeWidth.value = Math.round(w);
        });
        arrangeObserver.observe(rootRef.value);
    }
});

watch(
    () => props.reads.connection.value,
    (conn) => {
        if (conn === "online" && props.beatsStore.snapshot.value === null) {
            void props.beatsStore.ensureLoaded();
        }
    },
);

const readonlyReason = computed(() => {
    const blocked = props.reads.writeBlocked.value;
    if (blocked !== null) return port.t(blocked);
    if (props.reads.connection.value !== "online") return bt("theWorldServiceIsUnavailableRead");
    return null;
});

const isReadonly = computed(() => readonlyReason.value !== null);

/* ---------- 跨章伏笔 ---------- */
// 读取跟着组件走，只在挂载时决定一次；客户端在一页的一生里不换。
const ledger = props.client === null ? null : useForeshadowLedger({reads: props.reads, client: props.client, position: () => "", planned: () => false});
const desk = ledger === null
    ? null
    : useForeshadowDesk({
          rows: () => ledger.rows.value,
          names: () => ledger.names.value,
          chapters: () => ledger.chapters.value,
          now: () => ledger.now.value,
          snapshot: () => ledger.snapshot.value,
          blockedReason: () => ledger.blockedReason.value,
          writer: () => ledger.writer,
          loadEntries: ledger.loadEntries,
      });
const nodeCounts = computed(() => nodesPerChapter(desk?.lanes.value ?? []));
const nodesOf = (chapter: string): number => nodeCounts.value.get(chapter) ?? 0;
const nowChapter = computed(() => ledger?.chapters.value.find((chapter) => chapter.index === ledger.now.value)?.id ?? null);

/** 首次冷切编排景时把重画布延后一帧挂载，点击下一帧立刻响应。 */
const canvasReady = shallowRef(typeof requestAnimationFrame !== "function");
let canvasReadyFrame = 0;
const strandsPrefs = props.strands ?? memoryArrangeStrands();
/** 横排单轴才读写按作品记着的开合：纵排与多视角里弦和章列对不上，总是收着打开，在那里展开只管那一种排法。 */
const arrangedAs = (axis: ArrangeAxis): "single" | "lanes" | "vertical" => (!axis.horizontal ? "vertical" : axis.coveredLeft > 0 ? "lanes" : "single");
const openedElsewhere = shallowRef<"lanes" | "vertical" | null>(null);
const strandsOpen = (axis: ArrangeAxis): boolean => {
    const as = arrangedAs(axis);
    return as === "single" ? strandsPrefs.value.value.open : openedElsewhere.value === as;
};
const openStrands = (axis: ArrangeAxis, open: boolean): void => {
    const as = arrangedAs(axis);
    if (as === "single") strandsPrefs.set({open});
    else openedElsewhere.value = open ? as : null;
};

/* ---------- 节奏带与字数 ---------- */
const rhythmOpen = computed(() => props.state.rhythm ?? false);
const wordsOf = (chapter: string): number | null => {
    const count = props.chapterWords?.counts().get(chapter);
    return count?.kind === "ready" ? count.words : null;
};
watch(
    () => (props.beatsStore.snapshot.value?.chapters ?? []).map((chapter) => chapter.id),
    (chapters) => props.chapterWords?.want(chapters),
    {immediate: true},
);

/* ---------- 编排景的右岛 ---------- */
const arrange = useTemplateRef<InstanceType<typeof StoryBeatArrange>>("arrange");
// 换了排法就忘掉：再切回多视角、纵排时仍是收着的。
watch(() => (arrange.value === null ? null : arrangedAs(arrange.value.axis)), () => { openedElsewhere.value = null; });
const islandPage: ArrangeIslandPage = {
    chapter: () => arrange.value?.activeChapterId ?? null,
    goChapter: (chapter) => arrange.value?.goChapter(chapter),
    untold: () => arrange.value?.untoldCount ?? 0,
    ideas: () => desk?.unplaced.value.length ?? 0,
};
const ideasHost = computed(() => {
    const host = props.island?.hosted.value === true && desk !== null ? props.island.ideasHost.value : null;
    return host instanceof HTMLElement ? host : null;
});
onMounted(() => {
    if (props.island !== null) props.island.page.value = islandPage;
    if (!canvasReady.value) {
        canvasReadyFrame = requestAnimationFrame(() => {
            canvasReadyFrame = 0;
            canvasReady.value = true;
        });
    }
});
onBeforeUnmount(() => {
    arrangeObserver?.disconnect();
    if (canvasReadyFrame) cancelAnimationFrame(canvasReadyFrame);
    if (props.island?.page.value === islandPage) props.island.page.value = null;
    props.chapterWords?.want([]);
});
</script>

<template>
    <div ref="rootRef" class="cap-root" data-plot-page="arrange">
        <div v-if="props.reads.connection.value === 'no-project'" class="cap-center">
            <p class="cap-muted">{{ text("page.unbound") }}</p>
        </div>

        <div v-else-if="props.beatsStore.snapshot.value === null && props.beatsStore.error.value !== null" class="cap-center">
            <ReadFailure :failure="props.beatsStore.error.value" @retry="props.beatsStore.retry()" />
        </div>

        <div v-else-if="props.beatsStore.snapshot.value === null" class="cap-center">
            <p role="status" aria-busy="true" class="cap-muted">{{ text("page.loading") }}</p>
        </div>

        <template v-else>
            <div v-if="props.beatsStore.error.value !== null || readonlyReason !== null" class="cap-banner" role="status" data-cap-banner>
                <span class="i-lucide-info cap-banner-ico" aria-hidden="true" />
                <span class="cap-banner-text">
                    {{ props.beatsStore.error.value !== null ? bt('couldntReadTheLatestWorldData') : readonlyReason }}
                </span>
                <Button v-if="props.beatsStore.error.value !== null" size="xs" variant="secondary" @click="props.beatsStore.retry()">{{ text("page.retry") }}</Button>
            </div>
            <div class="cap-canvas">
                <StoryBeatArrange
                    v-if="canvasReady"
                    ref="arrange"
                    :store="props.beatsStore"
                    :initial-direction="props.state.direction"
                    :initial-layout="props.state.layout"
                    :initial-side-open="props.state.sideOpen"
                    :readonly="isReadonly"
                    :readonly-reason="readonlyReason"
                    :rhythm-open="rhythmOpen"
                    :strands-shown="props.state.strands ?? true"
                    :words="wordsOf"
                    :now-chapter="nowChapter"
                    :island="props.island"
                    :open-chapter="props.openChapter"
                    @update:direction="(d) => (props.state.direction = d)"
                    @update:layout="(l) => (props.state.layout = l)"
                    @update:side-open="(open) => (props.state.sideOpen = open)"
                    @update:rhythm-open="(open) => (props.state.rhythm = open)"
                    @update:strands-shown="(shown) => (props.state.strands = shown)"
                >
                    <template v-if="stageActions.actions.value.length > 0" #scene-actions>
                        <SceneActionStrip :actions="stageActions.actions.value" :compact="arrangeCompact" divider @run="stageActions.run" />
                    </template>
                    <template #rhythm="{axis, beats, written}">
                        <ArrangeRhythm :axis="axis" :words="wordsOf" :beats="beats" :written="written" :nodes="nodesOf" :now="nowChapter" />
                    </template>
                    <template v-if="ledger !== null && desk !== null" #strands="{axis}">
                        <ArrangeStrands
                            :axis="axis"
                            :lanes="desk.lanes.value"
                            :chapters="desk.index.value"
                            :now="ledger.now.value"
                            :scale="props.state.strandScale ?? 'coaxial'"
                            :open="strandsOpen(axis)"
                            :rows-shown="strandsPrefs.value.value.rows"
                            :name-of="desk.nameOf"
                            :status="desk.status"
                            :selected="desk.drawer.target.value?.row ?? null"
                            :loading="ledger.loading.value"
                            :blocked-reason="ledger.blockedReason.value"
                            @update:scale="(value) => (props.state.strandScale = value)"
                            @update:open="(open) => openStrands(axis, open)"
                            @update:rows-shown="(rows) => strandsPrefs.set({rows})"
                            @select="desk.select"
                            @jump="(chapter) => arrange?.goChapter(chapter)"
                            @create="desk.openCreate(false)"
                        />
                    </template>
                </StoryBeatArrange>
                <ForeshadowEditing v-if="desk !== null" :desk="desk" @open-entry="(id) => props.openEntry?.(id)" @open-chapter="(chapter) => arrange?.goChapter(chapter)" />
                <Teleport v-if="ideasHost !== null && desk !== null && ledger !== null" :to="ideasHost">
                    <ForeshadowIdeaList
                        :items="desk.unplaced.value"
                        :names="ledger.names.value"
                        :total="desk.total.value"
                        :blocked-reason="ledger.blockedReason.value"
                        :place="desk.place"
                        :open="(id: string) => desk?.select(id, null)"
                    />
                    <Button size="sm" variant="ghost" class="cap-idea-new" :disabled="ledger.blockedReason.value !== ''" :title="ledger.blockedReason.value || undefined" data-ba-ideas-new @click="desk.openCreate(true)">
                        <span class="i-lucide-plus size-3.5" aria-hidden="true" />
                        <span>{{ text("timeline.unplaced.newIdea") }}</span>
                    </Button>
                </Teleport>
            </div>
        </template>
    </div>
</template>

<style scoped>
.cap-root {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
    overflow: hidden;
    background: var(--bg-panel);
    color: var(--text-main);
}

.cap-center {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    justify-content: center;
    padding: 32px;
}

.cap-muted {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--text-muted);
}

.cap-banner {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 12px;
    border-bottom: var(--border-w) solid var(--divider);
    background: var(--bg-panel);
    font-size: var(--text-xs);
    color: var(--text-muted);
    flex-shrink: 0;
}

.cap-banner-ico {
    width: 14px;
    height: 14px;
    flex: none;
    color: var(--status-warning);
}

.cap-banner-text {
    flex: 1 1 auto;
    min-width: 0;
}

.cap-idea-new {
    margin: 4px 0 0 -10px;
}

.cap-canvas {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
    overflow: hidden;
}
</style>
