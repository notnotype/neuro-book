<script setup lang="ts">
import {computed} from "vue";
import {DropdownMenu} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {THINKING_LEVEL_KEYS} from "../../composer-actions";
import type {ComposerModelView} from "../../types";
import {useAgentText} from "../host";
import AgentThinkingMark from "./AgentThinkingMark.vue";

const props = withDefaults(defineProps<{
    models: readonly ComposerModelView[];
    modelKey: string | null;
    thinkingLevels: readonly string[];
    thinking: string | null;
    disabled?: boolean;
    /** 停用的原因，写在悬停提示里。 */
    disabledReason?: string | null;
    /** 不支持图片的模型标不标图标；宿主收不了附件时标了只是噪声。 */
    showImageSupport?: boolean;
    /** 末尾有“管理模型…”。 */
    canManage?: boolean;
    /** 当前会话存在模型故障时透传语调，在触发器左侧点亮克制语义小圆点与淡描边。 */
    faultTone?: "warning" | "danger" | null;
}>(), {
    disabled: false,
    disabledReason: null,
    showImageSupport: true,
    canManage: false,
    faultTone: null,
});

const emit = defineEmits<{
    (e: "select-model", modelKey: string): void;
    (e: "select-thinking", level: string): void;
    (e: "manage"): void;
}>();

defineOptions({inheritAttrs: false});

const {t} = useAgentText();

const MODEL_PREFIX = "model:";
const THINKING_PREFIX = "thinking:";
const MANAGE = "manage";

function thinkingLabel(level: string): string {
    const key = THINKING_LEVEL_KEYS[level];
    return key === undefined ? level : t(key);
}

const noImageValues = computed(() => new Set(props.showImageSupport ? props.models.filter((model) => !model.supportsImages).map((model) => `${MODEL_PREFIX}${model.key}`) : []));

const currentModel = computed(() => props.models.find((model) => model.key === props.modelKey) ?? null);
const currentThinking = computed(() => props.thinking === null ? null : thinkingLabel(props.thinking));

/** 停用时没有清单（那个 Agent 用不了）：不说“未选择”，用户可能选过。 */
const modelText = computed(() => currentModel.value?.label ?? t(props.disabled ? "composer.model.unavailable" : "composer.model.none"));

const items = computed<DropdownMenuItemData[]>(() => {
    const models: DropdownMenuItemData[] = props.models.map((model) => ({
        id: `${MODEL_PREFIX}${model.key}`,
        label: model.label,
        type: "radio",
        group: "model",
        checked: model.key === props.modelKey,
        // 组名（服务商）写在右侧：同名模型分得清。用不了的灰掉，悬停看原因。
        ...(model.group === undefined ? {} : {shortcut: model.group}),
        ...(model.unavailable !== undefined ? {disabled: true, title: model.unavailable} : props.showImageSupport && !model.supportsImages ? {title: t("composer.model.noImages")} : {}),
    }));
    const manage: DropdownMenuItemData[] = props.canManage
        ? [{id: "sep-manage", label: "", separator: true}, {id: MANAGE, label: t("composer.model.manage"), iconClass: "i-lucide-settings-2"}]
        : [];
    if (props.thinkingLevels.length === 0) {
        return [...models, ...manage];
    }
    return [
        ...models,
        {id: "sep-thinking", label: "", separator: true},
        {
            id: "thinking",
            label: currentThinking.value === null ? t("composer.model.thinking") : `${t("composer.model.thinking")} · ${currentThinking.value}`,
            iconClass: "i-lucide-brain",
            children: props.thinkingLevels.map((level) => ({
                id: `${THINKING_PREFIX}${level}`,
                label: thinkingLabel(level),
                type: "radio",
                group: "thinking",
                checked: level === props.thinking,
            })),
        },
        ...manage,
    ];
});

function onSelect(value: string): void {
    if (value.startsWith(MODEL_PREFIX)) {
        emit("select-model", value.slice(MODEL_PREFIX.length));
    }
    else if (value.startsWith(THINKING_PREFIX)) {
        emit("select-thinking", value.slice(THINKING_PREFIX.length));
    }
    else if (value === MANAGE) {
        emit("manage");
    }
}
</script>

<template>
    <DropdownMenu :items="items" root-class="acv-model-picker" side="top" :disabled="props.disabled" @select="onSelect">
        <button
            type="button"
            class="acv-model-picker__trigger"
            :data-fault-tone="props.faultTone ?? undefined"
            :disabled="props.disabled"
            :title="props.disabled && props.disabledReason !== null ? props.disabledReason : modelText"
            v-bind="$attrs"
            data-model-picker
        >
            <span v-if="props.faultTone !== null" class="acv-model-picker__fault-dot" data-model-picker-fault-dot aria-hidden="true" />
            <span class="acv-model-picker__model">{{ modelText }}</span>
            <template v-if="currentThinking !== null">
                <span class="acv-model-picker__sep" aria-hidden="true" />
                <span class="acv-model-picker__thinking"><AgentThinkingMark v-if="props.thinking !== null" :level="props.thinking" :size="13" /><b>{{ currentThinking }}</b></span>
            </template>
            <span class="i-lucide-chevron-down acv-model-picker__chevron" aria-hidden="true" />
        </button>
        <!-- 不支持图片的模型在右侧标一个图标；DropdownMenu 的 rightIconClass 目前不渲染，所以用插槽画。 -->
        <template #item-right="{item}">
            <span v-if="noImageValues.has(item.id)" class="i-lucide-image-off acv-model-picker__no-images" aria-hidden="true" />
        </template>
    </DropdownMenu>
</template>

<style scoped>
.acv-model-picker__trigger {
    /* 原生按钮，没有 nb-ui 按钮自带的不可选（nb-ui 规范的“文字能否选中”）。 */
    user-select: none;
    display: inline-flex;
    min-width: 0;
    height: 28px;
    align-items: center;
    gap: 4px;
    padding: 0 7px;
    border: var(--border-w) solid color-mix(in srgb, var(--border-color) 88%, transparent);
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--bg-subtle) 40%, var(--surface-elevated, var(--bg-input)));
    color: var(--text-secondary);
    font-size: var(--text-xs);
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}

.acv-model-picker__trigger:hover:not(:disabled) {
    border-color: var(--border-strong);
    background: color-mix(in srgb, var(--bg-subtle) 78%, var(--surface-elevated, var(--bg-input)));
    color: var(--text-main);
}

.acv-model-picker__trigger[data-fault-tone="warning"] {
    border-color: color-mix(in srgb, var(--status-warning) 22%, var(--border-color));
    background: color-mix(in srgb, var(--status-warning) 5%, var(--surface-subtle-on-paper, var(--bg-subtle)));
    color: var(--text-main);
}

.acv-model-picker__trigger[data-fault-tone="warning"]:hover:not(:disabled) {
    border-color: color-mix(in srgb, var(--status-warning) 36%, var(--border-color));
    background: color-mix(in srgb, var(--status-warning) 9%, var(--surface-subtle-on-paper, var(--bg-subtle)));
}

.acv-model-picker__trigger[data-fault-tone="danger"] {
    border-color: color-mix(in srgb, var(--status-danger) 22%, var(--border-color));
    background: color-mix(in srgb, var(--status-danger) 5%, var(--surface-subtle-on-paper, var(--bg-subtle)));
    color: var(--text-main);
}

.acv-model-picker__trigger[data-fault-tone="danger"]:hover:not(:disabled) {
    border-color: color-mix(in srgb, var(--status-danger) 36%, var(--border-color));
    background: color-mix(in srgb, var(--status-danger) 9%, var(--surface-subtle-on-paper, var(--bg-subtle)));
}

.acv-model-picker__fault-dot {
    flex: none;
    width: 6px;
    height: 6px;
    margin-right: 1px;
    border-radius: 50%;
    background: var(--status-warning);
}

.acv-model-picker__trigger[data-fault-tone="danger"] .acv-model-picker__fault-dot {
    background: var(--status-danger);
}

.acv-model-picker__trigger:focus-visible {
    outline: 2px solid var(--focus-outline);
    outline-offset: 1px;
}

.acv-model-picker__trigger:disabled {
    cursor: not-allowed;
    opacity: 0.5;
}

.acv-model-picker__icon,
.acv-model-picker__chevron {
    flex: none;
    width: 13px;
    height: 13px;
}

.acv-model-picker__chevron {
    color: var(--text-muted);
}

.acv-model-picker__no-images {
    width: 14px;
    height: 14px;
    color: var(--text-muted);
}

.acv-model-picker__model {
    min-width: 0;
    overflow: hidden;
    color: var(--text-secondary);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-model-picker__sep {
    flex: none;
    width: 1px;
    height: 11px;
    background: color-mix(in srgb, var(--text-main) 14%, transparent);
}

.acv-model-picker__thinking {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 3px;
}

.acv-model-picker__trigger[data-fault-tone] .acv-model-picker__model {
    color: var(--text-main);
}

/* 和 AgentRoleModelPicker 的触发器同样的颜色。 */
.acv-model-picker__thinking b {
    color: var(--sky-text);
    font-weight: inherit;
}
</style>

<style>
.acv-model-picker {
    display: inline-flex;
    min-width: 0;
}
</style>
