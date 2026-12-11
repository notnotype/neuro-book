<script setup lang="ts">
/**
 * 文字颜色与高亮底色的选择气泡，工具条用。
 * 色板的值由宿主采样主题变量得到 6 位十六进制串（`editor-palette.ts`），满足 nb-markdown 的 `onlyColor` 校验。
 */
import {ColorSwatches, IconButton, Popover, Separator, Tooltip} from "@notnotype/nb-ui/components";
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
                        <ColorSwatches
                            :model-value="currentTextColor"
                            :colors="textOptions"
                            :auto-label="t('studio.editor.tools.colorAuto')"
                            auto-color="var(--page-ink)"
                            :label="t('studio.editor.tools.colorText')"
                            :size="touch ? 'touch' : 'sm'"
                            :disabled="disabled"
                            data-editor-text-swatches
                            @pick="handlePickText"
                        />
                    </div>
                    <Separator />
                    <div class="set-color-group">
                        <span class="set-color-label">{{ t("studio.editor.tools.colorHighlight") }}</span>
                        <ColorSwatches
                            :model-value="currentHighlightColor"
                            :colors="highlightOptions"
                            :auto-label="t('studio.editor.tools.colorClear')"
                            :label="t('studio.editor.tools.colorHighlight')"
                            :size="touch ? 'touch' : 'sm'"
                            :disabled="disabled"
                            data-editor-highlight-swatches
                            @pick="handlePickHighlight"
                        />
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
</style>
