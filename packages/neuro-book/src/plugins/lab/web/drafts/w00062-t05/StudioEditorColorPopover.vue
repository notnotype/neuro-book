<script setup lang="ts">
/**
 * 文字颜色与高亮底色选择气泡，供候选 A 固定工具条与候选 B 选区浮动菜单共用。
 * 色板取值由宿主经主题变量采样换算为 6 位十六进制串，满足 onlyColor() 校验。
 */
import {IconButton, Popover, Separator, Tooltip} from "@notnotype/nb-ui/components";
import ColorSwatches from "nbook/ui/color/ColorSwatches.vue";
import {computed, ref} from "vue";

import {READONLY_REASON} from "./model";
import type {PaletteSwatch} from "./model";

const props = withDefaults(defineProps<{
    textColors: readonly PaletteSwatch[];
    highlightColors: readonly PaletteSwatch[];
    currentTextColor: string | null;
    currentHighlightColor: string | null;
    disabled?: boolean;
    readonly?: boolean;
    readonlyDescId?: string;
    buttonSize?: "xs" | "sm" | "touch";
    side?: "top" | "bottom";
    testIdPrefix?: string;
    touchTargets?: boolean;
    collisionBoundary?: Element | null;
}>(), {
    disabled: false,
    readonly: false,
    readonlyDescId: undefined,
    buttonSize: "sm",
    side: "bottom",
    testIdPrefix: "toolbar",
    touchTargets: false,
    collisionBoundary: null,
});

const emit = defineEmits<{
    (event: "pick-text", color: string | null): void;
    (event: "pick-highlight", color: string | null): void;
}>();

const open = ref(false);

const textOptions = computed(() => props.textColors.map((item) => ({color: item.value, label: item.label})));
const highlightOptions = computed(() => props.highlightColors.map((item) => ({color: item.value, label: item.label})));
const hasActiveColor = computed(() => props.currentTextColor !== null || props.currentHighlightColor !== null);
const tipText = computed(() => (props.readonly ? READONLY_REASON : "文字与高亮颜色"));

function handlePickText(value: string | null): void {
    emit("pick-text", value);
    open.value = false;
}

function handlePickHighlight(value: string | null): void {
    emit("pick-highlight", value);
    open.value = false;
}
</script>

<template>
    <Popover v-model:open="open" :side="side" align="center" :collision-boundary="collisionBoundary" label="文字与高亮颜色" content-class="nse-color-popover">
        <template #trigger>
            <span
                class="nse-tip-host"
                :tabindex="disabled && readonly ? 0 : undefined"
                :aria-describedby="disabled && readonly ? readonlyDescId : undefined"
            >
                <Tooltip :text="tipText" :disabled="open">
                    <IconButton
                        icon-class="i-lucide-palette"
                        :size="buttonSize"
                        :variant="hasActiveColor ? 'accent' : 'default'"
                        :disabled="disabled"
                        aria-label="文字与高亮颜色"
                        :aria-pressed="hasActiveColor"
                        :data-editor-action="`${testIdPrefix}-color`"
                        @mousedown.prevent
                    />
                </Tooltip>
            </span>
        </template>

        <div class="nse-color-panel" :class="{'nse-color-panel--touch': touchTargets}" data-editor-color-panel @mousedown.prevent>
            <div class="nse-color-group">
                <span class="nse-color-label">文字颜色</span>
                <ColorSwatches
                    :model-value="currentTextColor"
                    :colors="textOptions"
                    auto-label="默认"
                    auto-color="var(--page-ink)"
                    label="文字颜色"
                    :size="touchTargets ? 'md' : 'sm'"
                    :disabled="disabled"
                    data-editor-text-swatches
                    @pick="handlePickText"
                />
            </div>
            <Separator />
            <div class="nse-color-group">
                <span class="nse-color-label">高亮底色</span>
                <ColorSwatches
                    :model-value="currentHighlightColor"
                    :colors="highlightOptions"
                    auto-label="清除"
                    label="高亮底色"
                    :size="touchTargets ? 'md' : 'sm'"
                    :disabled="disabled"
                    data-editor-highlight-swatches
                    @pick="handlePickHighlight"
                />
            </div>
        </div>
    </Popover>
</template>

<style scoped>
.nse-tip-host {
    display: inline-flex;
    flex-shrink: 0;
}

.nse-color-panel {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    min-width: 196px;
    user-select: none;
}

.nse-color-panel--touch {
    min-width: 0;
    max-width: calc(100vw - var(--space-6));
}

.nse-color-group {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}

.nse-color-label {
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
    line-height: 1.2;
}
</style>
