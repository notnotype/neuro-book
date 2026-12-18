<script setup lang="ts">
/**
 * 因果网图编辑页壳组件（docs/specs/plot/causal-net.md）：
 * 承接工作台编辑器页的生命周期、未开作品/初次读取失败/断线降级只读态与页签状态持久化，
 * 内部渲染真实数据驱动的 `StoryBeatNet` 并共用窗口级 `PlotBeatsSharedStore`。
 */
import {computed, onMounted, watch} from "vue";

import {MAIN_LINE} from "@notnotype/nb-canon/schema";
import {Button} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {PlotBeatsSharedStore} from "../../beats/shared-store";
import type {CausalNetPageState} from "../../pages";
import {usePlotText} from "../../text";
import ReadFailure from "../ReadFailure.vue";
import StoryBeatNet from "./StoryBeatNet.vue";

const props = defineProps<{
    reads: CanonReads;
    beatsStore: PlotBeatsSharedStore;
    state: CausalNetPageState;
    openArrange?: (chapterId?: string) => void;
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

const initialWorld = computed(() => props.state.worldId || props.reads.line.value || MAIN_LINE);

const readonlyReason = computed(() => {
    const blocked = props.reads.writeBlocked.value;
    if (blocked !== null) return port.t(blocked);
    if (props.reads.connection.value !== "online") return "世界服务暂不可用，当前只读";
    return null;
});

const isReadonly = computed(() => readonlyReason.value !== null);
</script>

<template>
    <div class="cnp-root" data-plot-page="causal-net">
        <div v-if="props.reads.connection.value === 'no-project'" class="cnp-center">
            <p class="cnp-muted">{{ text("page.unbound") }}</p>
        </div>

        <div v-else-if="props.beatsStore.snapshot.value === null && props.beatsStore.error.value !== null" class="cnp-center">
            <ReadFailure :failure="props.beatsStore.error.value" @retry="props.beatsStore.retry()" />
        </div>

        <div v-else-if="props.beatsStore.snapshot.value === null" class="cnp-center">
            <p role="status" aria-busy="true" class="cnp-muted">{{ text("page.loading") }}</p>
        </div>

        <template v-else>
            <div v-if="props.beatsStore.error.value !== null || readonlyReason !== null" class="cnp-banner" role="status" data-cnp-banner>
                <span class="i-lucide-info cnp-banner-ico" aria-hidden="true" />
                <span class="cnp-banner-text">
                    {{ props.beatsStore.error.value !== null ? "读取最新世界数据失败，当前显示上一次快照" : readonlyReason }}
                </span>
                <Button v-if="props.beatsStore.error.value !== null" size="xs" variant="secondary" @click="props.beatsStore.retry()">{{ text("page.retry") }}</Button>
            </div>
            <div class="cnp-canvas">
                <StoryBeatNet
                    :store="props.beatsStore"
                    :initial-world="initialWorld"
                    :initial-direction="props.state.direction"
                    :readonly="isReadonly"
                    :readonly-reason="readonlyReason"
                    @update:world="(w) => (props.state.worldId = w)"
                    @update:direction="(d) => (props.state.direction = d)"
                    @open-arrange="(ch) => props.openArrange?.(ch)"
                />
            </div>
        </template>
    </div>
</template>

<style scoped>
.cnp-root {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
    overflow: hidden;
    background: var(--bg-main);
    color: var(--text-main);
}

.cnp-center {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    justify-content: center;
    padding: 32px;
}

.cnp-muted {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--text-muted);
}

.cnp-banner {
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

.cnp-banner-ico {
    width: 14px;
    height: 14px;
    flex: none;
    color: var(--status-warning);
}

.cnp-banner-text {
    flex: 1 1 auto;
    min-width: 0;
}

.cnp-canvas {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
    overflow: hidden;
}
</style>
