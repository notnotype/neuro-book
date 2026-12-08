<script setup lang="ts">
import {AlertDialog, Badge, Button, ModalDialog, EmptyState} from "@notnotype/nb-ui/components";
import type {RevisionDetail, RevisionSummary} from "@notnotype/nb-site-novels-contract/constants";
import {computed, ref, watch} from "vue";

import {useAppContext} from "../app-context";
import {useNovelsText} from "../text";

const props = withDefaults(
    defineProps<{
        readonly open: boolean;
        readonly chapterId: string | null;
        readonly chapterTitle?: string;
        readonly publishedRevisionId?: string | null;
        readonly draftVersion?: number;
        readonly readonlyMode?: boolean;
    }>(),
    {chapterTitle: "", publishedRevisionId: null, draftVersion: 1, readonlyMode: false},
);

const emit = defineEmits<{
    (e: "update:open", value: boolean): void;
    (e: "rolledBack"): void;
}>();

const ctx = useAppContext();
const t = useNovelsText();

const loading = ref(false);
const detailLoading = ref(false);
const errorMsg = ref("");
const items = ref<RevisionSummary[]>([]);
const selectedId = ref<string | null>(null);
const selectedDetail = ref<RevisionDetail | null>(null);
const rollbackConfirmOpen = ref(false);
const rollbackTarget = ref<RevisionSummary | null>(null);
const rollingBack = ref(false);
let loadSeq = 0;
let detailSeq = 0;
const selectedSummary = computed(
    () => items.value.find((it) => it.id === selectedId.value) ?? items.value[0] ?? null,
);

const latestVersionNo = computed(() =>
    items.value.reduce((max, r) => Math.max(max, r.versionNo), 0),
);

const isSelectedCurrent = computed(
    () =>
        selectedSummary.value !== null &&
        props.publishedRevisionId !== null &&
        selectedSummary.value.id === props.publishedRevisionId,
);

const previewParagraphs = computed(() => {
    const raw = selectedDetail.value?.contentMd ?? "";
    return raw
        .split(/\n{2,}/)
        .map((p: string) => p.trim())
        .filter((p: string) => p.length > 0);
});

function formatWordCount(count: number): string {
    if (count >= 10_000) return `${(count / 10_000).toFixed(1)} 万字`;
    return `${count.toLocaleString("zh-CN")} 字`;
}

function formatTime(iso: string): string {
    return iso.slice(0, 16).replace("T", " ");
}

function sourceLabel(rev: RevisionSummary): string {
    if (rev.sourceKind === "rollback") return "回滚";
    if (rev.sourceKind === "import") return "导入";
    return "发布";
}

async function loadList(): Promise<void> {
    if (!props.chapterId) return;
    const seq = ++loadSeq;
    detailSeq += 1;
    const chapterId = props.chapterId;
    loading.value = true;
    errorMsg.value = "";
    items.value = [];
    selectedId.value = null;
    selectedDetail.value = null;
    const res = await ctx.api.listChapterRevisions(chapterId);
    if (seq !== loadSeq) return;
    loading.value = false;
    if (!res.ok) {
        errorMsg.value = ctx.formatFailure(res.failure);
        return;
    }
    items.value = [...res.value.items];
    if (items.value[0]) {
        await selectRevision(items.value[0].id);
    }
}

async function selectRevision(revId: string): Promise<void> {
    if (!props.chapterId) return;
    const seq = ++detailSeq;
    const chapterId = props.chapterId;
    selectedId.value = revId;
    detailLoading.value = true;
    errorMsg.value = "";
    const res = await ctx.api.getChapterRevision(chapterId, revId);
    if (seq !== detailSeq) return;
    detailLoading.value = false;
    if (!res.ok) {
        errorMsg.value = ctx.formatFailure(res.failure);
        return;
    }
    selectedDetail.value = res.value;
}

function openRollbackConfirm(): void {
    if (props.readonlyMode || !selectedSummary.value || isSelectedCurrent.value || rollingBack.value) return;
    rollbackTarget.value = selectedSummary.value;
    rollbackConfirmOpen.value = true;
}

async function confirmRollback(): Promise<void> {
    const target = rollbackTarget.value;
    if (!props.chapterId || !target || rollingBack.value || props.readonlyMode) return;
    rollingBack.value = true;
    rollbackConfirmOpen.value = false;
    const res = await ctx.api.rollbackChapter(props.chapterId, target.id, {
        expectedDraftVersion: props.draftVersion,
    });
    rollingBack.value = false;
    rollbackTarget.value = null;
    if (!res.ok) {
        errorMsg.value = ctx.formatFailure(res.failure);
        return;
    }
    emit("rolledBack");
    emit("update:open", false);
}
watch(
    () => [props.open, props.chapterId] as const,
    ([open]) => {
        if (open) void loadList();
    },
    {immediate: true},
);
</script>

<template>
    <ModalDialog
        :open="open"
        size="xl"
        :title="chapterTitle ? `${t('studio.history')} · ${chapterTitle}` : t('studio.history')"
        :closable="true"
        :show-footer="true"
        body-class="!p-0 flex flex-col overflow-hidden"
        @update:open="emit('update:open', $event)"
    >
        <div class="chd-wrap" data-history-dialog>
            <!-- 常驻 40px 顶部版本摘要轨（0px 位移） -->
            <div
                class="chd-top-rail"
                :class="{
                    'chd-top-rail--danger': Boolean(errorMsg),
                    'chd-top-rail--info': !errorMsg && selectedSummary && !isSelectedCurrent,
                }"
                :role="errorMsg ? 'alert' : 'status'"
                aria-live="polite"
            >
                <template v-if="errorMsg">
                    <div class="chd-top-rail__left">
                        <span class="i-lucide-circle-alert chd-rail-icon chd-rail-icon--danger" aria-hidden="true" />
                        <span class="chd-top-rail__copy"><strong>{{ errorMsg }}</strong></span>
                    </div>
                </template>
                <template v-else-if="selectedSummary">
                    <div class="chd-top-rail__left">
                        <span
                            class="chd-rail-icon"
                            :class="isSelectedCurrent ? 'i-lucide-check-circle-2 chd-rail-icon--success' : 'i-lucide-history chd-rail-icon--info'"
                            aria-hidden="true"
                        />
                        <span class="chd-top-rail__copy">
                            <strong>
                                第 {{ selectedSummary.versionNo }} 版{{ isSelectedCurrent ? "（当前线上）" : "（只读历史）" }}
                            </strong>
                            <span>
                                {{ formatTime(selectedSummary.createdAt) }}
                                <template v-if="selectedSummary.changeNote"> · {{ selectedSummary.changeNote }}</template>
                            </span>
                        </span>
                    </div>
                    <span class="chd-words">{{ formatWordCount(selectedSummary.wordCount) }}</span>
                </template>
                <template v-else>
                    <div class="chd-top-rail__left">
                        <span class="chd-top-rail__copy">
                            <span>{{ loading ? t("common.loading") : "暂无已发布历史版本" }}</span>
                        </span>
                    </div>
                </template>
            </div>

            <!-- 固定高度双栏 -->
            <div v-if="items.length === 0 && !loading" class="chd-empty">
                <EmptyState icon-class="i-lucide-history" title="暂无已发布历史版本" description="章节发布后会自动记录历史修订，可随时预览或回滚。" />
            </div>

            <div v-else class="chd-split">
                <ul class="chd-list" aria-label="历史版本清单">
                    <li v-for="rev in items" :key="rev.id">
                        <button
                            type="button"
                            class="chd-item"
                            :class="{'is-active': rev.id === selectedSummary?.id}"
                            :data-revision-id="rev.id"
                            @click="selectRevision(rev.id)"
                        >
                            <div class="chd-item__top">
                                <span class="chd-item__ver">v{{ rev.versionNo }}</span>
                                <Badge v-if="rev.id === publishedRevisionId" size="sm" variant="soft" tone="success">
                                    当前
                                </Badge>
                                <Badge v-else size="sm" variant="outline" tone="neutral">
                                    {{ sourceLabel(rev) }}
                                </Badge>
                                <span class="chd-item__time">{{ formatTime(rev.createdAt) }}</span>
                            </div>
                            <p class="chd-item__note">{{ rev.changeNote || formatWordCount(rev.wordCount) }}</p>
                        </button>
                    </li>
                </ul>

                <article class="chd-preview select-text">
                    <p v-if="detailLoading" class="chd-preview__muted">{{ t("common.loading") }}</p>
                    <template v-else-if="selectedDetail">
                        <h3 class="chd-preview__title">{{ selectedDetail.title }}</h3>
                        <p v-for="(p, idx) in previewParagraphs" :key="idx" class="chd-preview__p">{{ p }}</p>
                    </template>
                </article>
            </div>
        </div>

        <template #footer>
            <div class="chd-foot">
                <span class="chd-foot__hint">
                    回滚会创建新修订 v{{ latestVersionNo + 1 }}，不覆盖历史记录。
                </span>
                <div class="chd-foot__btns">
                    <Button variant="ghost" size="sm" @click="emit('update:open', false)">{{ t("common.close") }}</Button>
                    <Button
                        variant="primary"
                        size="sm"
                        :disabled="props.readonlyMode || !selectedSummary || isSelectedCurrent || rollingBack"
                        data-history-rollback
                        @click="openRollbackConfirm"
                    >
                        {{ selectedSummary ? `回滚到 v${selectedSummary.versionNo}` : "回滚到此版本" }}
                    </Button>
                </div>
            </div>
        </template>
    </ModalDialog>

    <AlertDialog
        :open="rollbackConfirmOpen"
        title="确认回滚到此版本"
        :description="rollbackTarget ? `将以第 ${rollbackTarget.versionNo} 版正文创建新的线上修订（v${latestVersionNo + 1}），可随时再次回滚。` : ''"
        confirm-label="确认回滚"
        cancel-label="取消"
        tone="neutral"
        @update:open="(v) => { rollbackConfirmOpen = v; }"
        @cancel="rollbackTarget = null"
        @confirm="confirmRollback"
    />
</template>

<style scoped>
.chd-wrap {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    border-top: 1px solid var(--divider);
    border-bottom: 1px solid var(--divider);
}

.chd-top-rail {
    height: 40px;
    padding: 0 20px;
    border-bottom: 1px solid var(--divider);
    background: var(--bg-subtle);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.chd-top-rail--info {
    background: var(--status-info-bg);
    border-bottom-color: var(--status-info-border);
    box-shadow: inset 3px 0 0 var(--status-info);
    color: var(--text-main);
}

.chd-top-rail--danger {
    background: var(--status-danger-bg);
    border-bottom-color: var(--status-danger-border);
    box-shadow: inset 3px 0 0 var(--status-danger);
    color: var(--text-main);
}

.chd-top-rail__left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex: 1;
}

.chd-rail-icon {
    width: 15px;
    height: 15px;
    flex-shrink: 0;
}

.chd-rail-icon--success {
    color: var(--status-success);
}

.chd-rail-icon--info {
    color: var(--status-info);
}

.chd-rail-icon--danger {
    color: var(--status-danger);
}

.chd-top-rail__copy {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.chd-top-rail__copy strong {
    font-weight: 600;
    color: var(--text-main);
    flex-shrink: 0;
}

.chd-words {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    flex-shrink: 0;
}

.chd-empty {
    flex: 1;
    min-height: 280px;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
}

.chd-split {
    flex: 1;
    display: grid;
    grid-template-columns: 270px minmax(0, 1fr);
    min-height: 0;
}

.chd-list {
    list-style: none;
    margin: 0;
    padding: 8px;
    border-right: 1px solid var(--divider);
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 4px;
    background: var(--bg-sidebar);
}

.chd-item {
    width: 100%;
    padding: 10px;
    border: 1px solid transparent;
    border-radius: var(--radius-control);
    background: transparent;
    text-align: left;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-family: inherit;
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout);
}

.chd-item:hover {
    background: var(--bg-hover);
}

.chd-item.is-active {
    background: var(--accent-bg);
    border-color: color-mix(in srgb, var(--accent-main) 28%, transparent);
}

.chd-item__top {
    display: flex;
    align-items: center;
    gap: 6px;
}

.chd-item__ver {
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-main);
    font-variant-numeric: tabular-nums;
}

.chd-item__time {
    margin-left: auto;
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.chd-item__note {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.chd-preview {
    overflow-y: auto;
    padding: 24px 32px;
    background: var(--page-surface, var(--bg-panel));
    color: var(--page-ink, var(--text-main));
    font-family: var(--font-display);
}

.chd-preview__muted {
    margin: 0;
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.chd-preview__title {
    margin: 0 0 14px;
    font-size: 20px;
    font-weight: 600;
}

.chd-preview__p {
    margin: 0 0 0.85em;
    font-size: 15.5px;
    line-height: 1.88;
    text-indent: 2em;
    white-space: pre-wrap;
}

.chd-foot {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
}

.chd-foot__hint {
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.chd-foot__btns {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
}

@media (max-width: 720px) {
    .chd-split {
        grid-template-columns: minmax(0, 1fr);
        height: auto;
        max-height: 62vh;
        overflow-y: auto;
    }

    .chd-list {
        border-right: 0;
        border-bottom: 1px solid var(--divider);
        max-height: 180px;
    }

    .chd-foot__hint {
        display: none;
    }
}
</style>
