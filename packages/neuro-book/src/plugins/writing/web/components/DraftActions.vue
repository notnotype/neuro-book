<script setup lang="ts">
/** 候选稿的动作（同名 .md）：收下此刻看的这一稿、在它上面再精修一轮、回到初稿、复制。做不到的不画。 */
import {computed, ref, watch} from "vue";

import {AlertDialog, Button, IconButton} from "@notnotype/nb-ui/components";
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
const adoptable = computed(() => settled.value || (shown.value !== null && usable(shown.value) && (locked.value === null || locked.value === shown.value.snapshotId)));
const refinable = computed(() => shown.value !== null && !settled.value && !running.value && usable(shown.value) && !isCutSnapshot(shown.value.snapshotId));
const copied = ref(false);
watch(() => shown.value?.snapshotId, () => void (copied.value = false));
async function copy(): Promise<void> {
    const found = shown.value === null ? null : await draft.value.read(shown.value.snapshotId);
    if (found === null) return;
    // 浏览器没给剪贴板（没授权、页面不在前台）时按钮不变成“已复制”。
    copied.value = await navigator.clipboard.writeText(found.text).then(() => true, () => false);
}
/** 收下之前要作者拿主意的：会删掉他的字，或找不到原来那一段。 */
const undecided = computed(() => draft.value.undecided.value);
const authored = computed(() => (undecided.value?.kind === "edited" ? undecided.value.span.authored : []));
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
        <IconButton size="sm" :icon-class="copied ? 'i-lucide-check' : 'i-lucide-copy'" :title="text(copied ? 'actions.copied' : 'actions.copy')" :aria-label="text(copied ? 'actions.copied' : 'actions.copy')" data-writing-copy @click="copy" />
        <Button v-if="refinable" size="sm" :disabled="draft.busy.value === 'adopt'" :loading="draft.busy.value === 'refine'" data-writing-refine @click="draft.refine()">{{ text("actions.refine") }}</Button>
        <Button v-if="adoptable" size="sm" variant="primary" :disabled="draft.settled.value !== false || draft.busy.value === 'refine'" :loading="draft.busy.value === 'adopt'" data-writing-adopt @click="draft.adopt()">{{ adoptLabel }}</Button>
        <AlertDialog
            :open="undecided !== null"
            tone="neutral"
            :title="text(undecided?.kind === 'missing' ? 'adopt.missingTitle' : undecided?.span.whole === true ? 'adopt.changedTitle' : 'adopt.editedTitle')"
            :confirm-label="text(undecided?.kind === 'missing' ? 'adopt.append' : 'adopt.confirm')"
            @cancel="draft.answer(false)"
            @confirm="draft.answer(true)"
        >
            <template #description>
                {{ text(undecided?.kind === "missing" ? "adopt.missing" : "adopt.changed", {label: shown.label}) }}
                <span v-if="authored.length > 0" class="draft-actions__authored" data-writing-authored>
                    <span class="draft-actions__authored-title">{{ text("adopt.authored") }}</span>
                    <span v-for="(words, index) in authored" :key="index">{{ words }}</span>
                </span>
            </template>
        </AlertDialog>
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

/* 要删掉的话可能很长：框自己滚，按钮一直看得见。 */
.draft-actions__authored {
    display: flex;
    max-height: 240px;
    flex-direction: column;
    gap: var(--space-4);
    margin-top: var(--space-8);
    overflow-y: auto;
    color: var(--text-main);
}

.draft-actions__authored-title {
    color: var(--text-muted);
    font-size: var(--text-xs);
}
</style>
