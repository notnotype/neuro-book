<script setup lang="ts">
import {computed, ref, watch} from "vue";

import {Button, Input, Switch} from "@notnotype/nb-ui/components";

import type {Workbench} from "../../state/workbench";
import {useCosmosText} from "../../text";

const props = defineProps<{
    workbench: Workbench;
}>();

const text = useCosmosText();

const current = computed(() => props.workbench.modelConnection.value);

const baseUrl = ref("");
const modelId = ref("");
const keyless = ref(false);
const apiKey = ref("");
const saving = ref(false);
const clearing = ref(false);

watch(
    current,
    (value) => {
        if (value === null) return;
        if (baseUrl.value === "" && value.baseUrl) baseUrl.value = value.baseUrl;
        if (modelId.value === "" && value.modelId) modelId.value = value.modelId;
        keyless.value = value.keyless;
    },
    {immediate: true},
);

const PRESETS = [
    {label: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", modelId: "deepseek-chat", keyless: false},
    {label: "OpenAI", baseUrl: "https://api.openai.com/v1", modelId: "gpt-4.1-mini", keyless: false},
    {label: "Ollama (本机)", baseUrl: "http://127.0.0.1:11434/v1", modelId: "qwen2.5:14b", keyless: true},
] as const;

function applyPreset(preset: (typeof PRESETS)[number]): void {
    baseUrl.value = preset.baseUrl;
    modelId.value = preset.modelId;
    keyless.value = preset.keyless;
}

const canSave = computed(() => baseUrl.value.trim() !== "" && modelId.value.trim() !== "" && !saving.value);

async function onSave(): Promise<void> {
    if (!canSave.value) return;
    const rawKey = apiKey.value.trim();
    // 立即清除页面明文输入，绝不滞留。
    apiKey.value = "";
    saving.value = true;
    try {
        await props.workbench.saveModelConnection({
            baseUrl: baseUrl.value.trim(),
            modelId: modelId.value.trim(),
            keyless: keyless.value,
            ...(rawKey !== "" ? {apiKey: rawKey} : {}),
        });
    } finally {
        saving.value = false;
    }
}

async function onClearKey(): Promise<void> {
    if (clearing.value) return;
    apiKey.value = "";
    clearing.value = true;
    try {
        await props.workbench.clearModelKey();
    } finally {
        clearing.value = false;
    }
}
</script>

<template>
    <section class="grid grid-cols-1 gap-5 lg:grid-cols-2" data-cosmos-settings-section="models">
        <article class="cosmos-settings-card">
            <div class="flex items-start justify-between gap-3">
                <div>
                    <h2 class="text-base font-semibold leading-snug" style="color: var(--text-main);">{{ text.t("settings.models.routeTitle") }}</h2>
                    <p class="mt-1 text-xs leading-relaxed" style="color: var(--text-muted);">{{ text.t("settings.models.routeSubtitle") }}</p>
                </div>
                <span class="cosmos-pill font-medium" :class="current?.configured ? 'cosmos-pill-pine' : ''">
                    {{ current?.configured ? text.t("settings.models.badgeReady") : text.t("settings.models.badgeUnset") }}
                </span>
            </div>

            <div class="flex flex-col gap-3">
                <label class="flex flex-col gap-1.5">
                    <span class="text-xs font-medium" style="color: var(--text-secondary);">{{ text.t("settings.models.baseUrlLabel") }}</span>
                    <Input v-model="baseUrl" autocomplete="off" :placeholder="text.t('settings.models.baseUrlPlaceholder')" data-cosmos-model-baseurl />
                </label>

                <label class="flex flex-col gap-1.5">
                    <span class="text-xs font-medium" style="color: var(--text-secondary);">{{ text.t("settings.models.modelIdLabel") }}</span>
                    <Input v-model="modelId" autocomplete="off" :placeholder="text.t('settings.models.modelIdPlaceholder')" data-cosmos-model-id />
                </label>

                <div class="cosmos-settings-well flex items-center justify-between gap-3">
                    <span class="text-xs font-medium" style="color: var(--text-main);">{{ text.t("settings.models.keylessLabel") }}</span>
                    <Switch v-model="keyless" :aria-label="text.t('settings.models.keylessLabel')" data-cosmos-model-keyless-switch />
                </div>

                <div class="flex flex-wrap items-center gap-2 text-xs" style="color: var(--text-muted);">
                    <span>{{ text.t("settings.models.presetsLabel") }}</span>
                    <button
                        v-for="preset in PRESETS"
                        :key="preset.label"
                        type="button"
                        class="rounded-[var(--radius-pill)] px-2.5 py-1 text-[length:var(--text-xs)] transition-colors duration-[var(--motion-fast)] hover:bg-[var(--accent-bg)] hover:text-[var(--accent-text)]"
                        style="background: var(--bg-subtle); color: var(--text-secondary);"
                        @click="applyPreset(preset)"
                    >{{ preset.label }}</button>
                </div>
            </div>

            <div class="mt-auto flex justify-end pt-1">
                <Button size="sm" variant="primary" :disabled="!canSave" :loading="saving" data-cosmos-model-save @click="void onSave()">
                    {{ text.t("settings.models.saveModel") }}
                </Button>
            </div>
        </article>

        <article class="cosmos-settings-card">
            <div class="flex items-start justify-between gap-3">
                <div>
                    <h2 class="text-base font-semibold leading-snug" style="color: var(--text-main);">{{ text.t("settings.models.vaultTitle") }}</h2>
                    <p class="mt-1 text-xs leading-relaxed" style="color: var(--text-muted);">{{ text.t("settings.models.vaultSubtitle") }}</p>
                </div>
                <span class="cosmos-pill font-medium" :class="current?.hasKey ? 'cosmos-pill-pine' : ''">
                    {{
                        current?.keyless
                            ? text.t("settings.models.keyStatusKeyless")
                            : current?.hasKey
                                ? text.t("settings.models.keyStatusReady")
                                : text.t("settings.models.keyStatusEmpty")
                    }}
                </span>
            </div>

            <label class="flex flex-col gap-1.5">
                <span class="text-xs font-medium" style="color: var(--text-secondary);">{{ text.t("settings.models.apiKeyLabel") }}</span>
                <Input
                    v-model="apiKey"
                    type="password"
                    autocomplete="off"
                    :placeholder="text.t('settings.models.apiKeyPlaceholder')"
                    data-cosmos-model-apikey
                />
            </label>

            <div class="cosmos-settings-well flex items-start gap-2.5">
                <span class="mt-0.5 grid size-7 shrink-0 place-items-center rounded-[9px]" style="background: var(--accent-bg); color: var(--accent-text);" aria-hidden="true">
                    <span class="i-lucide-shield-check size-4" />
                </span>
                <div>
                    <p class="text-xs font-semibold" style="color: var(--text-main);">{{ text.t("settings.models.guardTitle") }}</p>
                    <p class="mt-0.5 text-xs leading-relaxed" style="color: var(--text-secondary);">{{ text.t("settings.models.guardDesc") }}</p>
                </div>
            </div>

            <div class="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
                <Button v-if="current?.hasKey" size="sm" variant="subtle" :loading="clearing" data-cosmos-model-clear-key @click="void onClearKey()">
                    {{ text.t("settings.models.clearKey") }}
                </Button>
                <Button size="sm" variant="primary" class="ml-auto" :disabled="!canSave" :loading="saving" data-cosmos-model-save-key @click="void onSave()">
                    {{ text.t("settings.models.saveKey") }}
                </Button>
            </div>
        </article>
    </section>
</template>
