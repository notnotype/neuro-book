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

import type {ChapterWordCounts} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {PlotAuthorClient} from "../../author";
import {nodesPerChapter} from "../../beats/arrange-axis";
import type {ArrangeIslandController, ArrangeIslandPage} from "../../beats/arrange-island";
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
    /** 各章正文字数；没有时节奏带不画字数柱。 */
    chapterWords?: ChapterWordCounts | null;
    island?: ArrangeIslandController | null;
    openEntry?: ((id: string) => void) | undefined;
}>(), {client: null, chapterWords: null, island: null, openEntry: undefined});

const text = usePlotText();
const port = useText();

onMounted(() => {
    if (props.reads.connection.value !== "no-project") {
        void props.beatsStore.ensureLoaded();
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

const canvas = useTemplateRef<HTMLElement>("canvas");
/** 首次冷切编排景时把重画布延后一帧挂载，点击下一帧立刻响应。 */
const canvasReady = shallowRef(typeof requestAnimationFrame !== "function");
let canvasReadyFrame = 0;
/** 量到之前当作放得下：先收着再展开，打开页面会看到弦顶上来。 */
const roomy = shallowRef(true);
/** 展开的弦占 200 多像素：画布矮于这个高，或窄到只放得下一列章时，缺省收成标题条。 */
const STRANDS_MIN_HEIGHT = 620;
const STRANDS_MIN_WIDTH = 720;
const strandsOpen = computed(() => props.state.strandsOpen ?? roomy.value);
/** 编排景里伏笔贴画布底边；IDE 里编辑区下面是工作台自己的底部面板，伏笔改贴章列上边，底部只留那一条。 */
const strandsEdge = computed(() => (props.island?.hosted.value === true ? "bottom" : "top"));
let canvasObserver: ResizeObserver | null = null;
// 画布要等第一次读到才有；优先从 ResizeObserver 读内容盒，避免挂载时同步强排。
watch(canvas, (element) => {
    canvasObserver?.disconnect();
    canvasObserver = null;
    if (element === null) return;
    if (typeof ResizeObserver === "function") {
        canvasObserver = new ResizeObserver((entries) => {
            const rect = entries[entries.length - 1]?.contentRect;
            if (rect !== undefined && rect.width > 0 && rect.height > 0) {
                roomy.value = rect.height >= STRANDS_MIN_HEIGHT && rect.width >= STRANDS_MIN_WIDTH;
            }
        });
        canvasObserver.observe(element);
    } else {
        roomy.value = element.clientHeight >= STRANDS_MIN_HEIGHT && element.clientWidth >= STRANDS_MIN_WIDTH;
    }
}, {flush: "post"});

/* ---------- 节奏带 ---------- */
const rhythmOpen = computed(() => props.state.rhythm ?? true);
const wordsOf = (chapter: string): number | null => {
    const count = props.chapterWords?.counts().get(chapter);
    return count?.kind === "ready" ? count.words : null;
};
watch(
    () => (rhythmOpen.value ? (props.beatsStore.snapshot.value?.chapters ?? []).map((chapter) => chapter.id) : []),
    (chapters) => props.chapterWords?.want(chapters),
    {immediate: true},
);

/* ---------- 编排景的右岛 ---------- */
const arrange = useTemplateRef<InstanceType<typeof StoryBeatArrange>>("arrange");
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
    canvasObserver?.disconnect();
    if (canvasReadyFrame) cancelAnimationFrame(canvasReadyFrame);
    if (props.island?.page.value === islandPage) props.island.page.value = null;
    props.chapterWords?.want([]);
});
</script>

<template>
    <div class="cap-root" data-plot-page="arrange">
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
            <div ref="canvas" class="cap-canvas">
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
                    :strands-edge="strandsEdge"
                    :words="wordsOf"
                    :now-chapter="nowChapter"
                    :island="props.island"
                    @update:direction="(d) => (props.state.direction = d)"
                    @update:layout="(l) => (props.state.layout = l)"
                    @update:side-open="(open) => (props.state.sideOpen = open)"
                    @update:rhythm-open="(open) => (props.state.rhythm = open)"
                >
                    <template #rhythm="{axis, beats}">
                        <ArrangeRhythm :axis="axis" :words="wordsOf" :beats="beats" :nodes="nodesOf" :now="nowChapter" />
                    </template>
                    <template v-if="ledger !== null && desk !== null" #strands="{axis}">
                        <ArrangeStrands
                            :axis="axis"
                            :lanes="desk.lanes.value"
                            :chapters="desk.index.value"
                            :now="ledger.now.value"
                            :scale="props.state.strandScale ?? 'coaxial'"
                            :open="strandsOpen"
                            :edge="strandsEdge"
                            :name-of="desk.nameOf"
                            :status="desk.status"
                            :selected="desk.drawer.target.value?.row ?? null"
                            :loading="ledger.loading.value"
                            :blocked-reason="ledger.blockedReason.value"
                            @update:scale="(value) => (props.state.strandScale = value)"
                            @update:open="(open) => (props.state.strandsOpen = open)"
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
