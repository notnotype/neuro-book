<script setup lang="ts">
/** 候选稿的动作（同名 .md）：收下此刻看的这一稿、在它上面再精修一轮、回到初稿。 */
import {computed} from "vue";

import {AlertDialog, Button} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";

import type {WorkflowRunHandle} from "nbook/plugins/workflow/shared/contracts";

import {isCutSnapshot} from "../../shared/landing";
import {usable} from "../chapters";
import type {WritingSession} from "../session";
import {useWritingText} from "../text";

const props = defineProps<{session: WritingSession; handle: WorkflowRunHandle}>();

const text = useWritingText();
const port = useText();
const draft = computed(() => props.session.draft(props.handle));
const shown = computed(() => draft.value.shown.value);
const summary = computed(() => props.handle.summary.value);
const running = computed(() => summary.value?.state === "running" || summary.value?.state === "waiting");
const first = computed(() => draft.value.first.value);
/** 选定只能选一次；已经写进正文的那一稿不再重复写。选定了却没写成的还能再试，记录没读到之前先不给点。 */
const locked = computed(() => summary.value?.selectedSnapshotId ?? null);
const settled = computed(() => draft.value.settled.value === true);
const canAdopt = computed(() => shown.value !== null && usable(shown.value) && draft.value.settled.value === false && (locked.value === null || locked.value === shown.value.snapshotId));
/** 还在审修时收下等于让后台停下，按钮上写明是哪一稿、之后会怎样。 */
const adoptLabel = computed(() => {
    if (settled.value) return text("actions.adopted");
    const current = shown.value;
    if (!running.value || current === null) return text("actions.adopt");
    return current.snapshotId === first.value?.snapshotId ? text("actions.adoptFirstNow") : text("actions.adoptRoundNow", {round: current.round});
});
</script>

<template>
    <div v-if="shown !== null" class="draft-actions" data-writing-actions>
        <p v-if="draft.failure.value !== null" class="draft-actions__failure" role="alert" data-writing-failure>{{ port.t(draft.failure.value) }}</p>
        <Button v-if="first !== null && first.snapshotId !== shown.snapshotId && usable(first) && !settled" size="sm" variant="ghost" :disabled="draft.busy.value !== null" data-writing-restore @click="draft.show(first.snapshotId)">{{ text("actions.restoreFirst") }}</Button>
        <Button v-if="!settled" size="sm" :disabled="running || !usable(shown) || isCutSnapshot(shown.snapshotId) || draft.busy.value === 'adopt'" :loading="draft.busy.value === 'refine'" data-writing-refine @click="draft.refine()">{{ text("actions.refine") }}</Button>
        <Button size="sm" variant="primary" :disabled="!canAdopt || draft.busy.value === 'refine'" :loading="draft.busy.value === 'adopt'" data-writing-adopt @click="draft.adopt()">{{ adoptLabel }}</Button>
        <AlertDialog
            :open="draft.confirming.value"
            tone="neutral"
            :title="text('adopt.changedTitle')"
            :description="text('adopt.changed', {label: shown.label})"
            :confirm-label="text('adopt.confirm')"
            @update:open="(open: boolean) => { if (!open) draft.confirming.value = false; }"
            @confirm="draft.adopt({replace: true})"
        />
    </div>
</template>

<style scoped>
.draft-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-4);
}

.draft-actions__failure {
    margin: 0;
    color: var(--status-danger);
    font-size: var(--text-xs);
}
</style>
