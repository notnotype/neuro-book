<script setup lang="ts">
import {computed, onMounted, ref} from "vue";

import {Button, Textarea} from "@notnotype/nb-ui/components";

import type {Workbench} from "../../state/workbench";
import {cosmosRef, useCosmosText} from "../../text";

const props = defineProps<{
    workbench: Workbench;
}>();

const emit = defineEmits<{
    openVocab: [event: Event];
    openOnboarding: [];
}>();

const text = useCosmosText();
const readError = ref("");

const draft = computed(() => props.workbench.memoryEditor.drafts.value["PROFILE.md"]);
const dirty = computed(() => draft.value.text !== draft.value.base);
const lineCount = computed(() => (draft.value.text.trim() === "" ? 0 : draft.value.text.split("\n").length));
const hasVocabCard = computed(() => props.workbench.allCards.value.some((card) => card.kind === "vocab_app"));

async function openProfile(): Promise<void> {
    readError.value = "";
    props.workbench.memoryEditor.file.value = "PROFILE.md";
    try {
        await props.workbench.memoryEditor.open();
    } catch (error) {
        readError.value = error instanceof Error ? error.message : String(error);
    }
}

onMounted(() => {
    void openProfile();
});

function onEdit(value: string): void {
    props.workbench.memoryEditor.file.value = "PROFILE.md";
    props.workbench.memoryEditor.edit(value);
}

function appendHint(): void {
    const current = draft.value.text.trimEnd();
    const addition = "- 本地优先架构、AI Agent Harness 与高质量工程实践";
    onEdit(current === "" ? `# Cosmos Reader Profile\n\n## 关注领域\n${addition}\n` : `${current}\n${addition}\n`);
}

async function onReload(): Promise<void> {
    readError.value = "";
    props.workbench.memoryEditor.file.value = "PROFILE.md";
    try {
        await props.workbench.memoryEditor.discard();
    } catch (error) {
        readError.value = error instanceof Error ? error.message : String(error);
    }
}

async function onSave(): Promise<void> {
    props.workbench.memoryEditor.file.value = "PROFILE.md";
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
    <section class="grid grid-cols-1 gap-5 lg:grid-cols-[1.16fr_1fr]" data-cosmos-settings-section="profile">
        <!-- 左卡：PROFILE.md 画像编辑器 -->
        <article class="cosmos-settings-card">
            <div class="flex items-start justify-between gap-3">
                <div>
                    <h2 class="text-base font-semibold leading-snug" style="color: var(--text-main);">{{ text.t("settings.profile.editorTitle") }}</h2>
                    <p class="mt-1 text-xs leading-relaxed" style="color: var(--text-muted);">{{ text.t("settings.profile.editorSubtitle") }}</p>
                </div>
                <span class="cosmos-pill tabular-nums" :class="dirty ? 'cosmos-pill-clay' : 'cosmos-pill-pine'">
                    {{ dirty ? text.t("settings.profile.dirtyBadge") : text.t("settings.profile.syncedBadge", {lines: lineCount}) }}
                </span>
            </div>

            <div class="flex flex-col gap-1.5">
                <span class="text-xs font-medium" style="color: var(--text-secondary);">{{ text.t("settings.profile.domainsLabel") }}</span>
                <div v-if="props.workbench.profileDomains.value.length > 0" class="flex flex-wrap gap-1.5">
                    <span v-for="domain in props.workbench.profileDomains.value" :key="domain" class="cosmos-pill cosmos-pill-pine">{{ domain }}</span>
                </div>
                <p v-else class="text-xs" style="color: var(--text-muted);">{{ text.t("settings.profile.noDomains") }}</p>
            </div>

            <p v-if="readError !== ''" role="alert" class="cosmos-settings-well text-xs" style="background: var(--cosmos-clay-bg); color: var(--cosmos-clay);">
                {{ readError }}
            </p>
            <p v-if="draft.conflict" role="alert" class="cosmos-settings-well text-xs" style="background: var(--cosmos-clay-bg); color: var(--cosmos-clay);">
                {{ text.t("research.conflictNote") }}
            </p>

            <Textarea
                :model-value="draft.text"
                :rows="12"
                class="font-[family-name:var(--font-mono)] text-xs leading-relaxed"
                :aria-label="text.t('settings.profile.editorTitle')"
                data-cosmos-profile-editor
                @update:model-value="onEdit"
            />

            <div class="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
                <span class="font-[family-name:var(--font-mono)] text-[11.5px]" style="color: var(--text-muted);">memory/PROFILE.md</span>
                <div class="flex flex-wrap items-center gap-2">
                    <Button size="xs" variant="subtle" @click="appendHint">{{ text.t("settings.profile.appendHint") }}</Button>
                    <Button size="xs" variant="subtle" @click="void onReload()">{{ text.t("settings.profile.reloadBtn") }}</Button>
                    <Button size="sm" variant="primary" :disabled="!dirty && !draft.conflict" :loading="draft.saving" data-cosmos-profile-save @click="void onSave()">
                        {{ text.t("settings.profile.saveBtn") }}
                    </Button>
                </div>
            </div>
        </article>

        <!-- 右侧上下双卡：每日微应用与开箱向导 + 昼夜纸墨外观 -->
        <div class="flex flex-col gap-5">
            <article class="cosmos-settings-card">
                <div>
                    <h2 class="text-base font-semibold leading-snug" style="color: var(--text-main);">{{ text.t("settings.profile.microTitle") }}</h2>
                    <p class="mt-1 text-xs leading-relaxed" style="color: var(--text-muted);">{{ text.t("settings.profile.microSubtitle") }}</p>
                </div>

                <div class="flex flex-col gap-2.5">
                    <div class="cosmos-settings-well flex items-center justify-between gap-3">
                        <div class="min-w-0">
                            <p class="text-[13.5px] font-medium" style="color: var(--text-main);">{{ text.t("settings.profile.vocabTitle") }}</p>
                            <p class="mt-0.5 text-xs" style="color: var(--text-muted);">{{ text.t("settings.profile.vocabDesc") }}</p>
                        </div>
                        <Button size="xs" variant="subtle" :disabled="!hasVocabCard" data-cosmos-profile-open-vocab @click="(event: MouseEvent) => emit('openVocab', event)">
                            {{ text.t("settings.profile.vocabPractice") }}
                        </Button>
                    </div>

                    <div class="cosmos-settings-well flex items-center justify-between gap-3">
                        <div class="min-w-0">
                            <p class="text-[13.5px] font-medium" style="color: var(--text-main);">{{ text.t("settings.profile.onboardingTitle") }}</p>
                            <p class="mt-0.5 text-xs" style="color: var(--text-muted);">{{ text.t("settings.profile.onboardingDesc") }}</p>
                        </div>
                        <Button size="xs" variant="primary" icon-class="i-lucide-wand-sparkles" data-cosmos-rerun-onboarding @click="emit('openOnboarding')">
                            {{ text.t("settings.profile.rerunOnboarding") }}
                        </Button>
                    </div>
                </div>
            </article>

            <article class="cosmos-settings-card">
                <div>
                    <h2 class="text-base font-semibold leading-snug" style="color: var(--text-main);">{{ text.t("settings.profile.appearanceTitle") }}</h2>
                    <p class="mt-1 text-xs leading-relaxed" style="color: var(--text-muted);">{{ text.t("settings.profile.appearanceSubtitle") }}</p>
                </div>

                <div class="grid grid-cols-2 gap-3">
                    <button
                        type="button"
                        class="flex flex-col gap-2.5 rounded-[15px] border p-3.5 text-left transition-[background-color,border-color,box-shadow] duration-[var(--motion-fast)]"
                        :style="{
                            background: props.workbench.appearance.value === 'light' ? 'var(--bg-panel)' : 'var(--bg-subtle)',
                            borderColor: props.workbench.appearance.value === 'light' ? 'var(--accent-main)' : 'var(--cosmos-line)',
                            boxShadow: props.workbench.appearance.value === 'light' ? 'var(--shadow-panel)' : 'none',
                        }"
                        :aria-pressed="props.workbench.appearance.value === 'light'"
                        data-cosmos-theme-card="light"
                        @click="props.workbench.setAppearance('light')"
                    >
                        <div class="flex items-center gap-1.5" aria-hidden="true">
                            <span class="h-4 w-6 rounded-[6px] border border-[var(--cosmos-line)]" style="background: var(--cosmos-frame-bg);" />
                            <span class="h-4 w-6 rounded-[6px] border border-[var(--cosmos-line)]" style="background: var(--bg-main);" />
                            <span class="h-4 w-6 rounded-[6px]" style="background: var(--accent-main);" />
                        </div>
                        <div>
                            <p class="text-[13.5px] font-semibold" style="color: var(--text-main);">{{ text.t("settings.profile.lightCardTitle") }}</p>
                            <p class="mt-0.5 text-[11.5px]" style="color: var(--text-muted);">{{ text.t("settings.profile.lightCardDesc") }}</p>
                        </div>
                    </button>

                    <button
                        type="button"
                        class="flex flex-col gap-2.5 rounded-[15px] border p-3.5 text-left transition-[background-color,border-color,box-shadow] duration-[var(--motion-fast)]"
                        :style="{
                            background: props.workbench.appearance.value === 'dark' ? 'var(--bg-panel)' : 'var(--bg-subtle)',
                            borderColor: props.workbench.appearance.value === 'dark' ? 'var(--accent-main)' : 'var(--cosmos-line)',
                            boxShadow: props.workbench.appearance.value === 'dark' ? 'var(--shadow-panel)' : 'none',
                        }"
                        :aria-pressed="props.workbench.appearance.value === 'dark'"
                        data-cosmos-theme-card="dark"
                        @click="props.workbench.setAppearance('dark')"
                    >
                        <div class="flex items-center gap-1.5" aria-hidden="true">
                            <span class="h-4 w-6 rounded-[6px] border border-[var(--cosmos-line)]" style="background: var(--text-main);" />
                            <span class="h-4 w-6 rounded-[6px] border border-[var(--cosmos-line)]" style="background: var(--text-secondary);" />
                            <span class="h-4 w-6 rounded-[6px]" style="background: var(--accent-main);" />
                        </div>
                        <div>
                            <p class="text-[13.5px] font-semibold" style="color: var(--text-main);">{{ text.t("settings.profile.darkCardTitle") }}</p>
                            <p class="mt-0.5 text-[11.5px]" style="color: var(--text-muted);">{{ text.t("settings.profile.darkCardDesc") }}</p>
                        </div>
                    </button>
                </div>
            </article>
        </div>
    </section>
</template>
