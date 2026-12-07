<script setup lang="ts">
import {Badge, Button, Dialog, Input, RadioGroup} from "@notnotype/nb-ui/components";
import {NOVELS_LIMITS, type ImportInitialStatus, type ImportPreviewResponse} from "@notnotype/nb-site-novels-contract/constants";
import {computed, ref, watch} from "vue";

import {useAppContext} from "../app-context";
import {useNovelsText} from "../text";

const props = defineProps<{
    readonly open: boolean;
    readonly workId: string;
    readonly tocVersion: number;
}>();

const emit = defineEmits<{
    (e: "update:open", value: boolean): void;
    (e: "committed"): void;
    (e: "tocConflict"): void;
}>();

const ctx = useAppContext();
const t = useNovelsText();

interface EditableItem {
    readonly itemId: string;
    title: string;
    excluded: boolean;
    mergeIntoPrevious: boolean;
    readonly wordCount: number;
    readonly warnings: readonly string[];
}

const files = ref<File[]>([]);
const uploading = ref(false);
const committing = ref(false);
const preview = ref<ImportPreviewResponse | null>(null);
const items = ref<EditableItem[]>([]);
const selectedItemId = ref<string | null>(null);
const selectedContentMd = ref<string>("");
const initialStatus = ref<ImportInitialStatus>("draft");
const errorMsg = ref("");
const commitIdempotencyKey = ref<string>("");

const statusOptions = computed(() => [
    {value: "draft", label: t("imports.initialStatusDraft")},
    {value: "published", label: t("imports.initialStatusPublished")},
]);

const includedCount = computed(() => items.value.filter((x) => !x.excluded).length);

function onFilesChanged(event: Event): void {
    const input = event.target as HTMLInputElement | null;
    const picked = input?.files ? Array.from(input.files) : [];
    errorMsg.value = "";
    const totalBytes = picked.reduce((acc, f) => acc + f.size, 0);
    if (picked.length > NOVELS_LIMITS.importMaxFiles) {
        errorMsg.value = `最多选择 ${String(NOVELS_LIMITS.importMaxFiles)} 个文件。`;
        return;
    }
    if (totalBytes > NOVELS_LIMITS.importMaxBytes) {
        errorMsg.value = "所选文件总大小超过 15 MiB 限制，请分批导入。";
        return;
    }
    files.value = picked;
}

async function uploadPreview(): Promise<void> {
    if (files.value.length === 0) return;
    uploading.value = true;
    errorMsg.value = "";
    const res = await ctx.api.previewImport(props.workId, files.value);
    uploading.value = false;
    if (!res.ok) {
        errorMsg.value = ctx.formatFailure(res.failure);
        return;
    }
    preview.value = res.value;
    commitIdempotencyKey.value = `imp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    items.value = res.value.items.map((it) => ({
        itemId: it.id,
        title: it.title,
        excluded: false,
        mergeIntoPrevious: false,
        wordCount: it.wordCount,
        warnings: it.warnings,
    }));
    if (items.value.length > 0) {
        await inspectItem(items.value[0]!.itemId);
    }
}

async function inspectItem(itemId: string): Promise<void> {
    if (!preview.value) return;
    selectedItemId.value = itemId;
    selectedContentMd.value = "";
    const res = await ctx.api.getImportItemContent(props.workId, preview.value.importId, itemId);
    if (res.ok) selectedContentMd.value = res.value.contentMd;
}

function moveItem(index: number, delta: -1 | 1): void {
    const target = index + delta;
    if (target < 0 || target >= items.value.length) return;
    const next = [...items.value];
    const [picked] = next.splice(index, 1);
    next.splice(target, 0, picked!);
    items.value = next;
}

async function submitCommit(): Promise<void> {
    if (!preview.value || includedCount.value === 0) return;
    committing.value = true;
    errorMsg.value = "";
    const res = await ctx.api.commitImport(props.workId, preview.value.importId, {
        expectedTocVersion: props.tocVersion,
        initialStatus: initialStatus.value,
        idempotencyKey: commitIdempotencyKey.value,
        items: items.value.map((it, idx) => ({
            itemId: it.itemId,
            title: it.title.trim() || `第 ${String(idx + 1)} 章`,
            exclude: it.excluded,
            mergeWithPrevious: it.mergeIntoPrevious,
        })),
    });
    committing.value = false;
    if (!res.ok) {
        if (res.failure.kind === "code" && res.failure.code === "toc_conflict") {
            emit("tocConflict");
            errorMsg.value = "目录版本已更新，已刷新最新目录版本，请重新点击提交导入。";
            return;
        }
        errorMsg.value = ctx.formatFailure(res.failure);
        return;
    }
    items.value = [];
    files.value = [];
    emit("committed");
    emit("update:open", false);
}

async function cancelAndClose(): Promise<void> {
    // 关闭导入对话框主动 DELETE 暂存会话释放单人 3 槽限额（I6）
    if (preview.value) {
        const id = preview.value.importId;
        preview.value = null;
        await ctx.api.cancelImport(props.workId, id);
    }
    items.value = [];
    files.value = [];
    selectedContentMd.value = "";
    errorMsg.value = "";
    emit("update:open", false);
}

watch(
    () => props.open,
    (open) => {
        if (!open && preview.value) {
            const id = preview.value.importId;
            preview.value = null;
            void ctx.api.cancelImport(props.workId, id);
        }
    },
);
</script>

<template>
    <Dialog
        :open="props.open"
        size="xl"
        :title="t('imports.title')"
        :busy="uploading || committing"
        @update:open="(v) => (!v ? cancelAndClose() : emit('update:open', true))"
    >
        <div class="import-body">
            <template v-if="!preview">
                <p class="import-hint">{{ t("imports.fileHint") }}</p>
                <input
                    type="file"
                    accept=".md,.markdown,.txt,text/plain,text/markdown"
                    multiple
                    class="import-file-input"
                    data-import-file-input
                    @change="onFilesChanged"
                >
                <p v-if="files.length > 0" class="import-picked tabular-nums">
                    已选择 {{ files.length }} 个文件（共 {{ Math.ceil(files.reduce((s, f) => s + f.size, 0) / 1024) }} KB）
                </p>
            </template>

            <template v-else>
                <div class="import-step2-top">
                    <span class="tabular-nums">
                        共识别 {{ items.length }} 章，将导入 {{ includedCount }} 章
                    </span>
                    <RadioGroup v-model="initialStatus" :options="statusOptions" variant="plain" :columns="2" />
                </div>

                <div class="import-split">
                    <div class="import-items">
                        <div
                            v-for="(it, idx) in items"
                            :key="it.itemId"
                            class="import-item"
                            :class="{
                                'import-item--excluded': it.excluded,
                                'import-item--active': selectedItemId === it.itemId,
                            }"
                            @click="inspectItem(it.itemId)"
                        >
                            <div class="import-item__row">
                                <Input v-model="it.title" size="sm" @click.stop />
                                <span class="import-item__words tabular-nums">{{ it.wordCount }} 字</span>
                            </div>
                            <div class="import-item__controls">
                                <Badge v-for="w in it.warnings" :key="w" tone="warning" size="sm">{{ w }}</Badge>
                                <Button variant="ghost" size="sm" :disabled="idx === 0" @click.stop="moveItem(idx, -1)">↑</Button>
                                <Button variant="ghost" size="sm" :disabled="idx === items.length - 1" @click.stop="moveItem(idx, 1)">↓</Button>
                                <Button variant="ghost" size="sm" @click.stop="it.excluded = !it.excluded">
                                    {{ it.excluded ? t("imports.includeItem") : t("imports.excludeItem") }}
                                </Button>
                                <Button
                                    v-if="idx > 0 && !it.excluded"
                                    variant="ghost"
                                    size="sm"
                                    @click.stop="it.mergeIntoPrevious = !it.mergeIntoPrevious"
                                >
                                    {{ it.mergeIntoPrevious ? "取消并入" : t("imports.mergePrev") }}
                                </Button>
                            </div>
                        </div>
                    </div>

                    <div class="import-raw-preview">
                        <div class="import-raw-preview__label">原始文本预览（纯文本，非 HTML）</div>
                        <pre class="import-raw-preview__pre">{{ selectedContentMd || "选择左侧章节查看文本预览" }}</pre>
                    </div>
                </div>
            </template>

            <p v-if="errorMsg" class="import-error" role="alert">{{ errorMsg }}</p>
        </div>

        <template #footer>
            <Button variant="ghost" @click="cancelAndClose">{{ t("common.cancel") }}</Button>
            <Button
                v-if="!preview"
                variant="primary"
                :disabled="files.length === 0 || uploading"
                data-import-preview-btn
                @click="uploadPreview"
            >
                {{ t("imports.previewButton") }}
            </Button>
            <Button
                v-else
                variant="primary"
                :disabled="includedCount === 0 || committing"
                data-import-commit-btn
                @click="submitCommit"
            >
                {{ t("imports.commitButton") }}
            </Button>
        </template>
    </Dialog>
</template>

<style scoped>
.import-body {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.import-hint,
.import-picked {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.import-file-input {
    padding: 12px;
    border: var(--border-w) dashed var(--border-color);
    border-radius: var(--radius-control);
    background: var(--bg-surface, var(--bg-main));
}

.import-step2-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.import-split {
    display: grid;
    grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
    gap: 14px;
    max-height: 54vh;
}

@media (max-width: 820px) {
    .import-split {
        grid-template-columns: minmax(0, 1fr);
    }
}

.import-items {
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.import-item {
    padding: 8px 10px;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    display: flex;
    flex-direction: column;
    gap: 6px;
    cursor: pointer;
}

.import-item--active {
    border-color: var(--accent-primary);
}

.import-item--excluded {
    opacity: 0.55;
}

.import-item__row {
    display: flex;
    align-items: center;
    gap: 8px;
}

.import-item__words {
    font-size: var(--text-xs);
    color: var(--text-muted);
    white-space: nowrap;
}

.import-item__controls {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-wrap: wrap;
}

.import-raw-preview {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-height: 0;
    overflow: hidden;
}

.import-raw-preview__label {
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.import-raw-preview__pre {
    flex: 1;
    margin: 0;
    padding: 10px;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--bg-surface, var(--bg-main));
    overflow: auto;
    white-space: pre-wrap;
    word-break: break-word;
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    line-height: 1.55;
}

.import-error {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--color-danger);
}

.tabular-nums {
    font-variant-numeric: tabular-nums;
}
</style>
