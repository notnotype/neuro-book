<script setup lang="ts">
/**
 * 应用内部单选色板（原 nb-ui `ColorSwatches` 下沉至此，供作品信息与编辑器色板共用）。
 */
import {ColorSwatchPickerItem, ColorSwatchPickerRoot, injectListboxRootContext, PopoverAnchor, PopoverContent, PopoverPortal, PopoverRoot} from "reka-ui";
import {computed, defineComponent, hasInjectionContext, inject, onBeforeUnmount, ref, watchEffect} from "vue";
import {Tooltip} from "@notnotype/nb-ui/components";
import type {ControlSize} from "@notnotype/nb-ui/components";
import {NB_POPOVER_Z_INDEX, NB_Z_INDEX} from "@notnotype/nb-ui/theme";
import {useUiText} from "@notnotype/nb-ui/text-port";

import ColorPickerPanel from "./ColorPickerPanel.vue";

export type ColorSwatchesSize = Extract<ControlSize, "sm" | "md" | "touch">;
export type ColorSwatchesColor = string | {readonly color: string; readonly label: string};

const props = withDefaults(defineProps<{
    modelValue: string | null;
    colors: ReadonlyArray<ColorSwatchesColor>;
    autoLabel?: string;
    autoColor?: string;
    customLabel?: string;
    columns?: number;
    size?: ColorSwatchesSize;
    disabled?: boolean;
    label?: string;
    /** 选中圈的颜色：`text` 是正文色，`own` 是这一格自己的颜色，给颜色本来就够深的色板用。缝的颜色取 `--nb-swatch-gap-color`，缺省是纸面。 */
    ring?: "text" | "own";
}>(), {
    autoLabel: "",
    autoColor: "",
    customLabel: "",
    columns: 0,
    size: "md",
    disabled: false,
    ring: "text",
});

const text = useUiText();
const labelText = computed(() => props.label ?? text("colorSwatches.label"));

const emit = defineEmits<{
    (event: "update:modelValue", value: string | null): void;
    (event: "pick", value: string | null): void;
}>();

const AUTO = "auto";
const CUSTOM = "custom";

const popoverStyle = {zIndex: hasInjectionContext() ? inject(NB_POPOVER_Z_INDEX, NB_Z_INDEX.popover) : NB_Z_INDEX.popover};

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
const swatches = computed(() => props.colors.map((entry) => (typeof entry === "string" ? {color: entry, label: ""} : entry)));
const listed = (value: string): string | undefined => swatches.value.find((swatch) => same(swatch.color, value))?.color;

const customColor = computed(() => (props.modelValue !== null && listed(props.modelValue) === undefined ? props.modelValue : null));
const selected = computed(() => {
    if (props.modelValue === null) return props.autoLabel !== "" ? AUTO : "";
    return listed(props.modelValue) ?? (props.customLabel !== "" ? CUSTOM : "");
});
const customOpen = ref(false);

function choose(value: string | null): void {
    if (props.disabled) return;
    emit("pick", value);
    const unchanged = value === null ? props.modelValue === null : props.modelValue !== null && same(props.modelValue, value);
    if (!unchanged) emit("update:modelValue", value);
}

function onCustomSelect(event: Event): void {
    event.preventDefault();
    if (!props.disabled) customOpen.value = true;
}

const HoldListboxFocus = defineComponent({
    props: {hold: {type: Boolean, required: true}},
    setup(holdProps) {
        const listbox = injectListboxRootContext();
        watchEffect(() => {
            listbox.focusable.value = !holdProps.hold;
        });
        onBeforeUnmount(() => {
            listbox.focusable.value = true;
        });
        return () => null;
    },
});

const rootRef = ref<HTMLElement | null>(null);

function onPanelCloseAutoFocus(event: Event): void {
    event.preventDefault();
    const active = document.activeElement;
    const nobodyTookFocus = active === null || active === document.body || !active.isConnected || active.closest("[data-color-swatches-panel]") !== null;
    if (nobodyTookFocus) rootRef.value?.querySelector<HTMLElement>("[data-color-swatch='custom']")?.focus({preventScroll: true});
}

const layout = computed(() => (props.columns > 0 ? {gridTemplateColumns: `repeat(${String(props.columns)}, var(--nb-swatch))`, justifyContent: "space-between"} : undefined));
</script>

<template>
    <div ref="rootRef" class="nb-swatches" :class="[`nb-swatches--${props.size}`, `nb-swatches--ring-${props.ring}`]" data-color-swatches>
        <ColorSwatchPickerRoot
            :model-value="selected"
            orientation="horizontal"
            selection-behavior="replace"
            :disabled="props.disabled"
            class="outline-none"
            :class="props.columns > 0 ? 'grid min-w-0 flex-1' : 'flex min-w-0 flex-1 flex-wrap'"
            :style="[{gap: 'var(--nb-swatch-gap)'}, layout ?? {}]"
            :aria-label="labelText"
        >
            <Tooltip v-if="props.autoLabel !== ''" :text="props.autoLabel">
                <ColorSwatchPickerItem :value="AUTO" :aria-label="props.autoLabel" class="nb-swatches__item nb-swatches__item--auto" data-color-swatch="auto" @select="choose(null)">
                    <span class="nb-swatches__fill" :style="props.autoColor !== '' ? {background: props.autoColor} : undefined" />
                    <span class="nb-swatches__mark i-lucide-sparkles" aria-hidden="true" />
                </ColorSwatchPickerItem>
            </Tooltip>
            <Tooltip v-for="swatch in swatches" :key="swatch.color" :text="swatch.label" :disabled="swatch.label === ''">
                <ColorSwatchPickerItem
                    :value="swatch.color"
                    :aria-label="swatch.label || swatch.color.toLowerCase()"
                    class="nb-swatches__item"
                    :style="{'--nb-swatch-color': swatch.color}"
                    :data-color-swatch="swatch.color.toLowerCase()"
                    @select="choose(swatch.color)"
                >
                    <span class="nb-swatches__fill" :style="{background: swatch.color}" />
                </ColorSwatchPickerItem>
            </Tooltip>
            <HoldListboxFocus :hold="customOpen" />
            <PopoverRoot v-if="props.customLabel !== ''" v-model:open="customOpen">
                <PopoverAnchor as-child>
                    <Tooltip :text="props.customLabel" :disabled="customOpen">
                        <ColorSwatchPickerItem
                            :value="CUSTOM"
                            :aria-label="customColor === null ? props.customLabel : `${props.customLabel} ${customColor.toLowerCase()}`"
                            class="nb-swatches__item nb-swatches__item--custom"
                            data-color-swatch="custom"
                            @select="onCustomSelect"
                        >
                            <span v-if="customColor !== null" class="nb-swatches__fill" :style="{background: customColor}" />
                            <span v-else class="nb-swatches__mark nb-swatches__mark--plain i-lucide-pipette" aria-hidden="true" />
                        </ColorSwatchPickerItem>
                    </Tooltip>
                </PopoverAnchor>
                <PopoverPortal>
                    <PopoverContent
                        side="bottom"
                        align="start"
                        :side-offset="6"
                        :style="popoverStyle"
                        class="nb-ui-popover-surface nb-ui-menu-surface nb-ui-popover-motion [--menu-pad:var(--space-5)] text-[var(--text-main)] outline-none select-none"
                        data-color-swatches-panel
                        @close-auto-focus="onPanelCloseAutoFocus"
                    >
                        <ColorPickerPanel :model-value="customColor ?? swatches[0]?.color ?? ''" :disabled="props.disabled" @update:model-value="(value: string) => emit('update:modelValue', value)" />
                    </PopoverContent>
                </PopoverPortal>
            </PopoverRoot>
        </ColorSwatchPickerRoot>
    </div>
</template>

<style scoped>
.nb-swatches {
    --nb-swatch: 22px;
    --nb-swatch-gap: 8px;
    display: flex;
    align-items: flex-start;
}

.nb-swatches::before {
    content: "\200b";
    content: "\200b" / "";
    flex: none;
    width: 0;
    line-height: var(--nb-swatch);
}

.nb-swatches--sm {
    --nb-swatch: 19px;
    --nb-swatch-gap: 7px;
}

.nb-swatches--touch {
    --nb-swatch: 28px;
    --nb-swatch-gap: 16px;
}

.nb-swatches--touch .nb-swatches__item::after {
    content: "";
    position: absolute;
    inset: -8px;
}

.nb-swatches__item {
    position: relative;
    display: inline-grid;
    width: var(--nb-swatch);
    height: var(--nb-swatch);
    place-items: center;
    border-radius: 999px;
    cursor: pointer;
    outline: none;
    transition: box-shadow var(--motion-fast) var(--ease-layout);
}

.nb-swatches__fill {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text-main) 14%, transparent);
}

.nb-swatches__item--auto .nb-swatches__fill:not([style]),
.nb-swatches__item--custom:not(:has(.nb-swatches__fill)) {
    background: var(--control-surface);
    box-shadow: inset 0 0 0 1px var(--control-outline);
}

.nb-swatches__mark {
    position: relative;
    width: 12px;
    height: 12px;
    color: var(--text-inverse);
}

.nb-swatches__mark--plain {
    color: var(--text-muted);
}

.nb-swatches__item {
    --nb-swatch-ring: 0 0 0 2px var(--nb-swatch-gap-color, var(--bg-panel)), 0 0 0 3.5px var(--text-main);
}

.nb-swatches--ring-own .nb-swatches__item {
    --nb-swatch-ring: 0 0 0 2px var(--nb-swatch-gap-color, var(--bg-panel)), 0 0 0 3.8px var(--nb-swatch-color, var(--text-main));
    transition:
        box-shadow var(--motion-fast) var(--ease-layout),
        transform var(--motion-fast) var(--ease-layout);
}

.nb-swatches--ring-own .nb-swatches__item:hover:not([data-disabled]) {
    transform: scale(1.08);
}

.nb-swatches--ring-own .nb-swatches__fill {
    box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.16);
}

.nb-swatches--ring-own .nb-swatches__item[data-state="checked"] .nb-swatches__fill {
    box-shadow: none;
}

.nb-swatches__item[data-state="checked"] {
    box-shadow: var(--nb-swatch-ring);
}

.nb-swatches__item:focus-visible {
    box-shadow: 0 0 0 2px var(--bg-panel), var(--focus-ring);
}

.nb-swatches__item[data-state="checked"]:focus-visible {
    box-shadow: var(--nb-swatch-ring), var(--focus-ring);
}

.nb-swatches__item[data-disabled] {
    cursor: not-allowed;
    opacity: 0.5;
}
</style>
