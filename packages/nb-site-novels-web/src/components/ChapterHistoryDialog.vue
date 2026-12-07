<script setup lang="ts">
import {Badge, Button, Dialog, EmptyState} from "@notnotype/nb-ui/components";
import type {RevisionDetail, RevisionSummary} from "@notnotype/nb-site-novels-contract/constants";
import {ref, watch} from "vue";

import {useAppContext} from "../app-context";
import SanitizedBlockHtml from "./SanitizedBlockHtml.vue";
import {useNovelsText} from "../text";

const props = defineProps<{
    readonly open: boolean;
    readonly chapterId: string;
    readonly draftVersion: number;
    readonly readonlyMode?: boolean;
}>();

const emit = defineEmits<{
    (e: "update:open", value: boolean): void;
    (e: "rolledBack"): void;
}>();

const ctx = useAppContext();
const t = useNovelsText();

const revisions = ref<RevisionSummary[]>([]);
const selectedId = ref<string | null>(null);
const selectedDetail = ref<RevisionDetail | null>(null);
const loading = ref(false);
const detailLoading = ref(false);
const rollingBack = ref(false);
const statusMsg = ref("");

async function loadRevisions(): Promise<void> {
    if (!props.chapterId) return;
    loading.value = true;
    statusMsg.value = "";
    const res = await ctx.api.listChapterRevisions(props.chapterId);
    loading.value = false;
    if (!res.ok) {
        statusMsg.value = ctx.formatFailure(res.failure);
        return;
    }
    revisions.value = [...res.value.items];
    if (revisions.value.length > 0) {
        await selectRevision(revisions.value[0]!.id);
    } else {
        selectedId.value = null;
        selectedDetail.value = null;
    }
}

async function selectRevision(revisionId: string): Promise<void> {
    selectedId.value = revisionId;
    detailLoading.value = true;
    const res = await ctx.api.getChapterRevision(props.chapterId, revisionId);
    detailLoading.value = false;
    if (res.ok) selectedDetail.value = res.value;
    else statusMsg.value = ctx.formatFailure(res.failure);
}

async function rollbackSelected(): Promise<void> {
    if (!selectedId.value || props.readonlyMode) return;
    rollingBack.value = true;
    const res = await ctx.api.rollbackChapter(props.chapterId, selectedId.value, {
        expectedDraftVersion: props.draftVersion,
    });
    rollingBack.value = false;
    if (!res.ok) {
        statusMsg.value = ctx.formatFailure(res.failure);
        return;
    }
    statusMsg.value = `已回滚至新修订 v${String(res.value.versionNo)}（重挂载历史段评 ${String(res.value.reattachedCount)} 条）。`;
    emit("rolledBack");
    await loadRevisions();
}

watch(
    () => props.open,
    (open) => {
        if (open) void loadRevisions();
    },
);
</script>

<template>
    <Dialog
        :open="props.open"
        size="lg"
        :title="t('studio.history')"
        @update:open="emit('update:open', $event)"
    >
        <div class="history-layout">
            <aside class="history-list">
                <p v-if="loading" class="history-hint">{{ t("common.loading") }}</p>
                <EmptyState v-else-if="revisions.length === 0" title="暂无已发布修订" />
                <button
                    v-for="rev in revisions"
                    :key="rev.id"
                    type="button"
                    class="history-item"
                    :class="{'history-item--active': selectedId === rev.id}"
                    @click="selectRevision(rev.id)"
                >
                    <div class="history-item__head">
                        <span class="tabular-nums">v{{ rev.versionNo }}</span>
                        <Badge tone="neutral" size="sm">{{ rev.sourceKind }}</Badge>
                    </div>
                    <div class="history-item__meta tabular-nums">
                        <span>{{ rev.wordCount }} 字</span>
                        <span>·</span>
                        <span>{{ rev.createdAt.slice(0, 16).replace("T", " ") }}</span>
                    </div>
                </button>
            </aside>

            <section class="history-preview">
                <p v-if="statusMsg" class="history-status">{{ statusMsg }}</p>
                <p v-if="detailLoading" class="history-hint">{{ t("common.loading") }}</p>
                <template v-else-if="selectedDetail">
                    <div class="history-preview__head">
                        <h3>{{ selectedDetail.title }}（v{{ selectedDetail.versionNo }}）</h3>
                        <Button
                            v-if="!props.readonlyMode"
                            variant="secondary"
                            size="sm"
                            :disabled="rollingBack"
                            @click="rollbackSelected"
                        >
                            回滚至此版本
                        </Button>
                    </div>
                    <div class="history-preview__body">
                        <SanitizedBlockHtml
                            v-for="(blk, i) in selectedDetail.blocks"
                            :key="blk.paragraphKey ?? i"
                            :html="blk.renderedHtml"
                        />
                    </div>
                </template>
            </section>
        </div>
    </Dialog>
</template>

<style scoped>
.history-layout {
    display: grid;
    grid-template-columns: 220px minmax(0, 1fr);
    gap: 16px;
    min-height: 360px;
    max-height: 62vh;
}

@media (max-width: 720px) {
    .history-layout {
        grid-template-columns: minmax(0, 1fr);
    }
}

.history-list {
    overflow-y: auto;
    border-right: var(--border-w) solid var(--border-color);
    padding-right: 10px;
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.history-item {
    width: 100%;
    text-align: left;
    padding: 8px 10px;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.history-item--active {
    border-color: var(--accent-primary);
    background: var(--bg-surface, var(--bg-main));
}

.history-item__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-weight: 600;
    color: var(--text-main);
}

.history-item__meta {
    display: flex;
    gap: 6px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.history-preview {
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
}

.history-preview__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}

.history-preview__head h3 {
    margin: 0;
    font-size: var(--text-base, 15px);
}

.history-preview__body {
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.history-status,
.history-hint {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.tabular-nums {
    font-variant-numeric: tabular-nums;
}
</style>
