<script setup lang="ts">
/**
 * 章节编排工作台编辑页壳组件（docs/specs/plot/chapter-arrange.md）：
 * 承接工作台编辑器页生命周期、未开作品/初次读取失败/断线降级只读态与页签状态持久化，
 * 内部渲染真实数据驱动的 `StoryBeatArrange` 并与因果网共用窗口级 `PlotBeatsSharedStore`。
 */
import {computed, onMounted, watch} from "vue";

import {Button} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {PlotBeatsSharedStore} from "../../beats/shared-store";
import type {ChapterArrangePageState} from "../../pages";
import {usePlotText} from "../../text";
import ReadFailure from "../ReadFailure.vue";
import StoryBeatArrange from "./StoryBeatArrange.vue";

const props = defineProps<{
    reads: CanonReads;
    beatsStore: PlotBeatsSharedStore;
    state: ChapterArrangePageState;
    openCausalNet?: (beatId: string | null) => void;
}>();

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
    if (props.reads.connection.value !== "online") return "世界服务暂不可用，当前只读";
    return null;
});

const isReadonly = computed(() => readonlyReason.value !== null);

function handleOpenCausalNet(beatId: string | null) {
    props.openCausalNet?.(beatId);
}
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
                    {{ props.beatsStore.error.value !== null ? "读取最新世界数据失败，当前显示上一次快照" : readonlyReason }}
                </span>
                <Button v-if="props.beatsStore.error.value !== null" size="xs" variant="secondary" @click="props.beatsStore.retry()">{{ text("page.retry") }}</Button>
            </div>
            <div class="cap-canvas">
                <StoryBeatArrange
                    :store="props.beatsStore"
                    :initial-direction="props.state.direction"
                    :initial-layout="props.state.layout"
                    :initial-side-open="props.state.sideOpen"
                    :readonly="isReadonly"
                    :readonly-reason="readonlyReason"
                    @update:direction="(d) => (props.state.direction = d)"
                    @update:layout="(l) => (props.state.layout = l)"
                    @update:side-open="(open) => (props.state.sideOpen = open)"
                    @open-causal-net="handleOpenCausalNet"
                />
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
    background: var(--bg-main);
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

.cap-canvas {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
    overflow: hidden;
}
</style>
