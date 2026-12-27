<script setup lang="ts">
/** 稿面上缘的写作胶囊（同名 .md）：这一章在写、停下了或写好还没采用时浮出来，别的时候什么都不画。 */
import {computed, onBeforeUnmount, shallowRef, watch} from "vue";

import {Button, IconButton} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {WorkflowRunCapsule} from "@notnotype/nb-workflow-ui/vue";
import type {WorkflowRunTone} from "@notnotype/nb-workflow-ui/vue";

import type {WorkflowRunHandle} from "nbook/plugins/workflow/shared/contracts";
import {useSecondClock} from "nbook/ui/second-clock";

import {tierOf, usable} from "../chapters";
import type {WritingSession} from "../session";
import {useWritingText} from "../text";

const props = defineProps<{
    session: WritingSession;
    /** 正在编辑的文件；没有为 null。 */
    address: string | null;
}>();

const text = useWritingText();
const port = useText();

const run = computed(() => props.session.notice(props.address));
const handle = shallowRef<WorkflowRunHandle | null>(null);
watch(() => run.value?.run ?? null, (id) => {
    handle.value?.release();
    handle.value = id === null ? null : props.session.runs.track(id);
}, {immediate: true});
onBeforeUnmount(() => handle.value?.release());

const live = computed(() => run.value?.state === "running" || run.value?.state === "waiting");
const now = useSecondClock(() => live.value);
const ready = computed(() => run.value?.snapshots.some(usable) === true);
const tier = computed(() => (run.value === null ? null : tierOf(run.value.flow)));
const tone = computed<WorkflowRunTone>(() => {
    const state = run.value?.state;
    if (state === "running" || state === "waiting" || state === "completed" || state === "failed") return state;
    return "stopped";
});
/** 打开后缺省看的那一稿还要作者过目：审校没核全，或仍有没修成的硬伤。 */
const needsReview = computed(() => run.value?.snapshots.findLast(usable)?.status === "needs_review");
/** 在跑时写流程走到哪；停下来了写手里有没有稿子。 */
const status = computed(() => {
    if (live.value || !ready.value) return undefined;
    if (tone.value !== "completed") return text("capsule.stopped");
    return text(needsReview.value ? "capsule.needsReview" : "capsule.ready");
});
const title = computed(() => {
    const given = run.value?.title ?? null;
    return given === null ? text("commands.draft.title") : port.t(given);
});
const duration = computed(() => (run.value === null ? null : Math.max(0, (live.value ? now.value : run.value.endedAt ?? run.value.updatedAt) - run.value.createdAt)));
const open = (node: string | null): void => {
    if (run.value !== null) void props.session.runs.open(run.value.run, node);
};
</script>

<template>
    <Transition name="draft-capsule" appear>
        <div v-if="run !== null" class="draft-capsule" data-writing-capsule :data-state="run.state">
            <WorkflowRunCapsule
                :title="title"
                :tone="tone"
                :status-text="status"
                :graph="handle?.graph.value ?? null"
                :duration-ms="duration"
                :stoppable="run.state === 'running'"
                :stopping="handle?.stopping.value ?? false"
                :stop-label="text(ready ? 'capsule.stop' : 'capsule.stopEmpty')"
                @select="open"
                @stop="handle?.stop()"
            >
                <span v-if="tier !== null" class="draft-capsule__tier" :data-tier="tier">{{ text(`tier.${tier}`) }}</span>
                <Button v-if="!live && ready" size="xs" variant="primary" data-writing-view @click="open(null)">{{ text("capsule.view") }}</Button>
                <IconButton v-else size="xs" icon-class="i-lucide-panel-right-open" :title="text('capsule.view')" data-writing-open @click="open(null)" />
                <IconButton v-if="!live" size="xs" icon-class="i-lucide-x" :title="text('capsule.dismiss')" data-writing-dismiss @click="session.dismiss(run.run)" />
            </WorkflowRunCapsule>
        </div>
    </Transition>
</template>

<style scoped>
/* 浮在稿面上缘的留白里，不推正文；外框不接指针，胶囊两边的稿纸照常点得到。 */
.draft-capsule {
    position: absolute;
    z-index: 2;
    top: 8px;
    inset-inline: 12px;
    display: flex;
    justify-content: center;
    container-type: inline-size;
    pointer-events: none;
}

/* 分栏或拉窄时稿面放不下整枚：先去掉进度链与档位，它们点开运行视图都有；状态与按钮一直在。 */
@container (max-width: 520px) {
    .draft-capsule :deep([data-workflow-chain]),
    .draft-capsule__tier {
        display: none;
    }
}

.draft-capsule > :deep(*) {
    max-width: 100%;
    pointer-events: auto;
}

.draft-capsule__tier {
    padding: 1px var(--space-3);
    border-radius: var(--radius-pill, 999px);
    background: var(--bg-subtle);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    white-space: nowrap;
}

.draft-capsule-enter-active,
.draft-capsule-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout), transform var(--motion-enter) var(--ease-layout);
}

.draft-capsule-enter-from,
.draft-capsule-leave-to {
    opacity: 0;
    transform: translateY(-8px);
}

@media (prefers-reduced-motion: reduce) {
    .draft-capsule-enter-from,
    .draft-capsule-leave-to {
        transform: none;
    }
}
</style>
