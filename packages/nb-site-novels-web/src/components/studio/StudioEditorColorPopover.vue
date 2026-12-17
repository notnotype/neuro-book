<script setup lang="ts">
/**
 * 文字颜色与高亮底色的选择气泡，工具条用。
 * 色板的值由宿主采样主题变量得到 6 位十六进制串（`editor-palette.ts`），满足 nb-markdown 的 `onlyColor` 校验。
 */
import {IconButton, Popover, Separator, Tooltip} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";

import {useNovelsText} from "../../text";
import type {PaletteSwatch} from "./editor-tools-model";

const props = withDefaults(
    defineProps<{
        textColors: readonly PaletteSwatch[];
        highlightColors: readonly PaletteSwatch[];
        currentTextColor: string | null;
        currentHighlightColor: string | null;
        disabled?: boolean;
        buttonSize?: "sm" | "touch";
        side?: "top" | "bottom";
        /** 触控布局：色块用触控档。 */
        touch?: boolean;
    }>(),
    {disabled: false, buttonSize: "sm", side: "bottom", touch: false},
);

const emit = defineEmits<{
    (event: "pick-text", color: string | null): void;
    (event: "pick-highlight", color: string | null): void;
}>();

const t = useNovelsText();
const open = ref(false);

const textOptions = computed(() => props.textColors.map((item) => ({color: item.value, label: t(item.labelKey)})));
const highlightOptions = computed(() => props.highlightColors.map((item) => ({color: item.value, label: t(item.labelKey)})));
const hasActiveColor = computed(() => props.currentTextColor !== null || props.currentHighlightColor !== null);
const sameColor = (a: string | null, b: string): boolean => a !== null && a.toLowerCase() === b.toLowerCase();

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
    <!-- 外层的提示只在禁用（只读）时启用：禁用的按钮收不到指针与焦点，原因由这层可聚焦的 span 给出。 -->
    <Tooltip :text="t('studio.editor.tools.readonlyReason')" :disabled="!disabled">
        <span class="set-tip-host" :tabindex="disabled ? 0 : undefined">
            <Popover v-model:open="open" :side="side" align="center" :label="t('studio.editor.tools.colorMenu')">
                <template #trigger>
                    <Tooltip :text="t('studio.editor.tools.colorMenu')" :disabled="open">
                        <IconButton
                            icon-class="i-lucide-palette"
                            :size="buttonSize"
                            :variant="hasActiveColor ? 'accent' : 'default'"
                            :disabled="disabled"
                            :aria-label="t('studio.editor.tools.colorMenu')"
                            :aria-pressed="hasActiveColor"
                            data-editor-action="color"
                            data-studio-tool="color"
                            @mousedown.prevent
                        />
                    </Tooltip>
                </template>

                <!--
                    Esc 在这里再收一次：焦点落在色块上时色块的提示（nb-ui 的 ColorSwatches 自带，调用方关不掉）随焦点冒出来，成了最上层，
                    reka 把第一次 Esc 给了它，色板要按两次才收起。按键事件仍会冒泡到这里，直接关色板；色板一卸载，提示随它一起没了。
                -->
                <div
                    class="set-color-panel"
                    :class="{'set-color-panel--touch': touch}"
                    data-editor-color-panel
                    @mousedown.prevent
                    @keydown.esc="open = false"
                >
                    <div class="set-color-group">
                        <span class="set-color-label">{{ t("studio.editor.tools.colorText") }}</span>
                        <div
                            class="set-swatches"
                            :class="touch ? 'set-swatches--touch' : 'set-swatches--sm'"
                            role="radiogroup"
                            :aria-label="t('studio.editor.tools.colorText')"
                            data-editor-text-swatches
                        >
                            <Tooltip :text="t('studio.editor.tools.colorAuto')">
                                <button
                                    type="button"
                                    role="radio"
                                    class="set-swatch set-swatch--auto"
                                    :aria-label="t('studio.editor.tools.colorAuto')"
                                    :aria-checked="currentTextColor === null"
                                    :data-state="currentTextColor === null ? 'checked' : 'unchecked'"
                                    :disabled="disabled"
                                    data-color-swatch="auto"
                                    @click="handlePickText(null)"
                                >
                                    <span class="set-swatch__fill" style="background: var(--page-ink)" />
                                    <span class="set-swatch__mark i-lucide-sparkles" aria-hidden="true" />
                                </button>
                            </Tooltip>
                            <Tooltip v-for="swatch in textOptions" :key="swatch.color" :text="swatch.label" :disabled="swatch.label === ''">
                                <button
                                    type="button"
                                    role="radio"
                                    class="set-swatch"
                                    :aria-label="swatch.label || swatch.color.toLowerCase()"
                                    :aria-checked="sameColor(currentTextColor, swatch.color)"
                                    :data-state="sameColor(currentTextColor, swatch.color) ? 'checked' : 'unchecked'"
                                    :disabled="disabled"
                                    :data-color-swatch="swatch.color.toLowerCase()"
                                    @click="handlePickText(swatch.color)"
                                >
                                    <span class="set-swatch__fill" :style="{background: swatch.color}" />
                                </button>
                            </Tooltip>
                        </div>
                    </div>
                    <Separator />
                    <div class="set-color-group">
                        <span class="set-color-label">{{ t("studio.editor.tools.colorHighlight") }}</span>
                        <div
                            class="set-swatches"
                            :class="touch ? 'set-swatches--touch' : 'set-swatches--sm'"
                            role="radiogroup"
                            :aria-label="t('studio.editor.tools.colorHighlight')"
                            data-editor-highlight-swatches
                        >
                            <Tooltip :text="t('studio.editor.tools.colorClear')">
                                <button
                                    type="button"
                                    role="radio"
                                    class="set-swatch set-swatch--auto"
                                    :aria-label="t('studio.editor.tools.colorClear')"
                                    :aria-checked="currentHighlightColor === null"
                                    :data-state="currentHighlightColor === null ? 'checked' : 'unchecked'"
                                    :disabled="disabled"
                                    data-color-swatch="auto"
                                    @click="handlePickHighlight(null)"
                                >
                                    <span class="set-swatch__fill set-swatch__fill--empty" />
                                    <span class="set-swatch__mark i-lucide-sparkles" aria-hidden="true" />
                                </button>
                            </Tooltip>
                            <Tooltip v-for="swatch in highlightOptions" :key="swatch.color" :text="swatch.label" :disabled="swatch.label === ''">
                                <button
                                    type="button"
                                    role="radio"
                                    class="set-swatch"
                                    :aria-label="swatch.label || swatch.color.toLowerCase()"
                                    :aria-checked="sameColor(currentHighlightColor, swatch.color)"
                                    :data-state="sameColor(currentHighlightColor, swatch.color) ? 'checked' : 'unchecked'"
                                    :disabled="disabled"
                                    :data-color-swatch="swatch.color.toLowerCase()"
                                    @click="handlePickHighlight(swatch.color)"
                                >
                                    <span class="set-swatch__fill" :style="{background: swatch.color}" />
                                </button>
                            </Tooltip>
                        </div>
                    </div>
                </div>
            </Popover>
        </span>
    </Tooltip>
</template>

<style scoped>
.set-tip-host {
    display: inline-flex;
    flex-shrink: 0;
}

.set-color-panel {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    min-width: 196px;
    user-select: none;
}

.set-color-panel--touch {
    min-width: 0;
    max-width: calc(100vw - var(--space-6));
}

.set-color-group {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}

.set-color-label {
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
    line-height: 1.2;
}

.set-swatches {
    --set-swatch: 18px;
    --set-swatch-gap: 6px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--set-swatch-gap);
}

.set-swatches--touch {
    --set-swatch: 28px;
    --set-swatch-gap: 16px;
}

.set-swatch {
    position: relative;
    display: inline-grid;
    width: var(--set-swatch);
    height: var(--set-swatch);
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: transparent;
    cursor: pointer;
    outline: none;
    transition: box-shadow var(--motion-fast) var(--ease-layout);
}

.set-swatches--touch .set-swatch::after {
    content: "";
    position: absolute;
    inset: -8px;
}

.set-swatch__fill {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text-main) 14%, transparent);
}

.set-swatch__fill--empty {
    background: var(--control-surface);
    box-shadow: inset 0 0 0 1px var(--control-outline);
}

.set-swatch__mark {
    position: relative;
    width: 12px;
    height: 12px;
    color: var(--text-inverse);
}

.set-swatch__fill--empty + .set-swatch__mark {
    color: var(--text-muted);
}

.set-swatch[data-state="checked"] {
    box-shadow: 0 0 0 2px var(--bg-panel), 0 0 0 3.5px var(--text-main);
}

.set-swatch:focus-visible {
    box-shadow: 0 0 0 2px var(--bg-panel), var(--focus-ring);
}

.set-swatch[data-state="checked"]:focus-visible {
    box-shadow: 0 0 0 2px var(--bg-panel), 0 0 0 3.5px var(--text-main), var(--focus-ring);
}

.set-swatch:disabled {
    cursor: not-allowed;
    opacity: 0.5;
}
</style>
