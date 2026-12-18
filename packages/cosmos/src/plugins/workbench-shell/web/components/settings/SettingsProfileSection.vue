<script setup lang="ts">
import {computed, defineAsyncComponent, onMounted, ref} from "vue";

import {Button} from "@notnotype/nb-ui/components";

import {MEMORY_FILES} from "../../state/memory-editor";
import type {MemoryFileName} from "../../state/memory-editor";
import type {Workbench} from "../../state/workbench";
import {cosmosRef, useCosmosText} from "../../text";

const MemoryRichEditor = defineAsyncComponent(() => import("./MemoryRichEditor.vue"));

const props = defineProps<{
    workbench: Workbench;
}>();

const emit = defineEmits<{
    openVocab: [event: Event];
    openOnboarding: [];
}>();

const text = useCosmosText();
const readError = ref("");
const activeFile = ref<MemoryFileName>("PROFILE.md");
const richEditorRef = ref<{flush: () => void} | null>(null);

const draft = computed(() => props.workbench.memoryEditor.drafts.value[activeFile.value]);
const dirty = computed(() => draft.value.text !== draft.value.base);
const lineCount = computed(() => (draft.value.text.trim() === "" ? 0 : draft.value.text.split("\n").length));
const charCount = computed(() => draft.value.text.replace(/\s+/gu, "").length);
const hasVocabCard = computed(() => props.workbench.allCards.value.some((card) => card.kind === "vocab_app"));

function isFileDirty(name: MemoryFileName): boolean {
    const item = props.workbench.memoryEditor.drafts.value[name];
    return item.text !== item.base;
}

async function openFile(name: MemoryFileName): Promise<void> {
    readError.value = "";
    activeFile.value = name;
    props.workbench.memoryEditor.file.value = name;
    try {
        await props.workbench.memoryEditor.open();
    } catch (error) {
        readError.value = error instanceof Error ? error.message : String(error);
    }
}

onMounted(() => {
    void openFile("PROFILE.md");
});

function onSelectFile(name: MemoryFileName): void {
    if (activeFile.value === name) return;
    richEditorRef.value?.flush();
    void openFile(name);
}

function onEdit(value: string): void {
    props.workbench.memoryEditor.file.value = activeFile.value;
    props.workbench.memoryEditor.edit(value);
}

function appendHint(): void {
    richEditorRef.value?.flush();
    const current = draft.value.text.trimEnd();
    if (activeFile.value === "PROFILE.md") {
        const addition = "- 本地优先架构、AI Agent Harness 与高质量工程实践";
        onEdit(current === "" ? `# Cosmos Reader Profile\n\n## 关注领域\n${addition}\n` : `${current}\n${addition}\n`);
    } else if (activeFile.value === "notes.md") {
        const addition = "> 记录一条新的研究洞察，可随时供研究 Bot 检索引用。";
        onEdit(current === "" ? `# 研究笔记\n\n${addition}\n` : `${current}\n\n${addition}\n`);
    } else {
        const addition = "- **local-first** — 本地优先架构，数据默认归属用户本机";
        onEdit(current === "" ? `# 个人词汇表\n\n${addition}\n` : `${current}\n${addition}\n`);
    }
}

async function onReload(): Promise<void> {
    readError.value = "";
    props.workbench.memoryEditor.file.value = activeFile.value;
    try {
        await props.workbench.memoryEditor.discard();
    } catch (error) {
        readError.value = error instanceof Error ? error.message : String(error);
    }
}

async function onSave(): Promise<void> {
    richEditorRef.value?.flush();
    props.workbench.memoryEditor.file.value = activeFile.value;
    try {
        const outcome = await props.workbench.memoryEditor.save();
        if (outcome === "saved") {
            props.workbench.notifications.notify({tone: "success", message: cosmosRef("toast.saved")});
        } else if (outcome === "conflict") {
            props.workbench.notifications.notify({tone: "warning", message: cosmosRef("toast.conflict")});
        }
    } catch (error) {
        props.workbench.notifications.notify({tone: "danger", message: error instanceof Error ? error.message : String(error)});
    }
}
</script>

<template>
    <section class="flex flex-col gap-5" data-cosmos-settings-section="profile">
        <!-- 主卡：全幅 nb-markdown 记忆文档双模编辑器（无缝切换 PROFILE.md / notes.md / vocab.md） -->
        <article class="cosmos-settings-card">
            <div class="flex flex-wrap items-start justify-between gap-3">
                <div class="min-w-0">
                    <h2 class="text-[length:var(--text-lg)] font-semibold leading-snug" style="color: var(--text-main);">
                        {{ text.t("settings.profile.editorTitle") }}
                    </h2>
                    <p class="mt-1 text-[length:var(--text-xs)] leading-relaxed" style="color: var(--text-muted);">
                        {{ text.t("settings.profile.editorSubtitle") }}
                    </p>
                </div>

                <div class="flex flex-wrap items-center gap-2">
                    <span class="cosmos-pill tabular-nums" :class="dirty ? 'cosmos-pill-clay' : 'cosmos-pill-pine'" data-cosmos-profile-status>
                        {{ dirty ? text.t("settings.profile.dirtyBadge") : text.t("settings.profile.syncedBadge", {lines: lineCount}) }}
                    </span>
                    <span class="cosmos-pill tabular-nums">
                        {{ text.t("settings.profile.statsBadge", {chars: charCount, lines: lineCount}) }}
                    </span>
                </div>
            </div>

            <!-- 顶部记忆文档无缝切换胶囊 -->
            <div class="flex flex-wrap items-center justify-between gap-3">
                <div class="cosmos-seg-tray" role="tablist" :aria-label="text.t('settings.profile.filesTabLabel')">
                    <button
                        v-for="fileName in MEMORY_FILES"
                        :key="fileName"
                        type="button"
                        role="tab"
                        class="cosmos-seg-option inline-flex items-center gap-1.5 font-[family-name:var(--font-mono)]"
                        :aria-selected="activeFile === fileName"
                        :data-active="activeFile === fileName"
                        :data-cosmos-memory-tab="fileName"
                        @click="onSelectFile(fileName)"
                    >
                        <span>memory/{{ fileName }}</span>
                        <span
                            v-if="isFileDirty(fileName)"
                            class="size-1.5 rounded-full"
                            style="background: var(--cosmos-clay);"
                            aria-hidden="true"
                        />
                    </button>
                </div>

                <span class="text-[length:var(--text-xs)]" style="color: var(--text-muted);">
                    {{ text.t("settings.profile.saveShortcutHint") }}
                </span>
            </div>

            <p v-if="readError !== ''" role="alert" class="cosmos-settings-well text-[length:var(--text-xs)]" style="background: var(--cosmos-clay-bg); color: var(--cosmos-clay);">
                {{ readError }}
            </p>
            <p v-if="draft.conflict" role="alert" class="cosmos-settings-well text-[length:var(--text-xs)]" style="background: var(--cosmos-clay-bg); color: var(--cosmos-clay);">
                {{ text.t("research.conflictNote") }}
            </p>

            <!-- 按需异步加载 nb-markdown 富文本/源码双模编辑器 -->
            <Suspense>
                <MemoryRichEditor
                    ref="richEditorRef"
                    :model-value="draft.text"
                    :disabled="draft.status === 'loading'"
                    :aria-label="`memory/${activeFile}`"
                    :placeholder="text.t('settings.profile.editorPlaceholder')"
                    @update:model-value="onEdit"
                    @save="void onSave()"
                />
                <template #fallback>
                    <div class="cosmos-skeleton h-[340px] w-full" aria-busy="true" />
                </template>
            </Suspense>

            <div class="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span class="font-[family-name:var(--font-mono)] text-[length:var(--text-xs)]" style="color: var(--text-muted);">
                    memory/{{ activeFile }}
                </span>
                <div class="flex flex-wrap items-center gap-2">
                    <Button size="xs" variant="subtle" data-cosmos-profile-append @click="appendHint">
                        {{ text.t("settings.profile.appendHint") }}
                    </Button>
                    <Button size="xs" variant="subtle" data-cosmos-profile-reload @click="void onReload()">
                        {{ text.t("settings.profile.reloadBtn") }}
                    </Button>
                    <Button
                        size="sm"
                        variant="primary"
                        :disabled="!dirty && !draft.conflict"
                        :loading="draft.saving"
                        data-cosmos-profile-save
                        @click="void onSave()"
                    >
                        {{ text.t("settings.profile.saveBtn") }}
                    </Button>
                </div>
            </div>
        </article>

        <!-- 下方双卡：已同步关注领域 + 每日微应用与开箱向导 -->
        <div class="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <article class="cosmos-settings-card">
                <div>
                    <h2 class="text-[length:var(--text-lg)] font-semibold leading-snug" style="color: var(--text-main);">
                        {{ text.t("settings.profile.domainsLabel") }}
                    </h2>
                    <p class="mt-1 text-[length:var(--text-xs)] leading-relaxed" style="color: var(--text-muted);">
                        {{ text.t("settings.profile.domainsSubtitle") }}
                    </p>
                </div>
                <div v-if="props.workbench.profileDomains.value.length > 0" class="flex flex-wrap gap-2">
                    <span v-for="domain in props.workbench.profileDomains.value" :key="domain" class="cosmos-pill cosmos-pill-pine">
                        {{ domain }}
                    </span>
                </div>
                <p v-else class="cosmos-settings-well text-[length:var(--text-xs)]" style="color: var(--text-muted);">
                    {{ text.t("settings.profile.noDomains") }}
                </p>
            </article>

            <article class="cosmos-settings-card">
                <div>
                    <h2 class="text-[length:var(--text-lg)] font-semibold leading-snug" style="color: var(--text-main);">
                        {{ text.t("settings.profile.microTitle") }}
                    </h2>
                    <p class="mt-1 text-[length:var(--text-xs)] leading-relaxed" style="color: var(--text-muted);">
                        {{ text.t("settings.profile.microSubtitle") }}
                    </p>
                </div>

                <div class="flex flex-col gap-2.5">
                    <div class="cosmos-settings-well flex items-center justify-between gap-3">
                        <div class="min-w-0">
                            <p class="text-[length:var(--cosmos-body-sm)] font-medium" style="color: var(--text-main);">
                                {{ text.t("settings.profile.vocabTitle") }}
                            </p>
                            <p class="mt-0.5 text-[length:var(--text-xs)]" style="color: var(--text-muted);">
                                {{ text.t("settings.profile.vocabDesc") }}
                            </p>
                        </div>
                        <Button
                            size="xs"
                            variant="subtle"
                            :disabled="!hasVocabCard"
                            data-cosmos-profile-open-vocab
                            @click="(event: MouseEvent) => emit('openVocab', event)"
                        >
                            {{ text.t("settings.profile.vocabPractice") }}
                        </Button>
                    </div>

                    <div class="cosmos-settings-well flex items-center justify-between gap-3">
                        <div class="min-w-0">
                            <p class="text-[length:var(--cosmos-body-sm)] font-medium" style="color: var(--text-main);">
                                {{ text.t("settings.profile.onboardingTitle") }}
                            </p>
                            <p class="mt-0.5 text-[length:var(--text-xs)]" style="color: var(--text-muted);">
                                {{ text.t("settings.profile.onboardingDesc") }}
                            </p>
                        </div>
                        <Button
                            size="xs"
                            variant="primary"
                            icon-class="i-lucide-wand-sparkles"
                            data-cosmos-rerun-onboarding
                            @click="emit('openOnboarding')"
                        >
                            {{ text.t("settings.profile.rerunOnboarding") }}
                        </Button>
                    </div>
                </div>
            </article>
        </div>
    </section>
</template>
