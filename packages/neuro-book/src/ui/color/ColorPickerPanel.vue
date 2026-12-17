<script setup lang="ts">
/**
 * 应用内部取色面板（原 nb-ui `ColorPickerPanel` 下沉至此，供 `ColorSwatches` 自定义色块使用）。
 */
import {
    ColorAreaArea,
    ColorAreaRoot,
    ColorAreaThumb,
    ColorFieldInput,
    ColorFieldRoot,
    ColorSliderRoot,
    ColorSliderThumb,
    ColorSliderTrack,
    ColorSwatchPickerItem,
    ColorSwatchPickerRoot,
    colorToHex,
    convertToRgb,
    normalizeColor,
} from "reka-ui";
import type {Color, HSBColor} from "reka-ui";
import {computed, ref, watch} from "vue";
import {useUiText} from "@notnotype/nb-ui/text-port";

const props = withDefaults(defineProps<{
    modelValue: string;
    swatches?: string[];
    disabled?: boolean;
    readonly?: boolean;
}>(), {
    swatches: () => [],
    disabled: false,
    readonly: false,
});

const text = useUiText();

const emit = defineEmits<{
    (event: "update:modelValue", value: string): void;
}>();

const FALLBACK = "#3b82f6";

function toHsb(value: string): HSBColor {
    let color: Color;
    try {
        color = normalizeColor(value);
    } catch {
        color = normalizeColor(FALLBACK);
    }
    return toHsbSpace(color);
}

function toHsbSpace(color: Color): HSBColor {
    if (color.space === "hsb") return {...color, alpha: 1};
    const {r, g, b} = convertToRgb(color);
    const max = Math.max(r, g, b);
    const delta = max - Math.min(r, g, b);
    let h = 0;
    if (delta !== 0) {
        if (max === r) h = ((g - b) / delta) % 6;
        else if (max === g) h = (b - r) / delta + 2;
        else h = (r - g) / delta + 4;
        h = (h * 60 + 360) % 360;
    }
    return {space: "hsb", h, s: max === 0 ? 0 : (delta / max) * 100, b: (max / 255) * 100, alpha: 1};
}

const hexOf = (color: HSBColor): string => colorToHex({...color, alpha: 1}).toLowerCase();

const color = ref<HSBColor>(toHsb(props.modelValue));
const hex = computed(() => hexOf(color.value));
const locked = computed(() => props.disabled || props.readonly);

watch(() => props.modelValue, (value) => {
    if (value.toLowerCase() !== hex.value) color.value = toHsb(value);
});

function set(next: Color): void {
    if (locked.value) return;
    color.value = toHsbSpace(next);
    emit("update:modelValue", hex.value);
}

function pickSwatch(value: string): void {
    if (locked.value || value.toLowerCase() === hex.value) return;
    color.value = toHsb(value);
    emit("update:modelValue", hex.value);
}

const areaBackground = computed(() => `linear-gradient(to top, black, transparent), linear-gradient(to right, white, hsl(${String(Math.round(color.value.h))} 100% 50%))`);
</script>

<template>
    <div class="nb-color-panel flex w-[216px] flex-col gap-3" data-color-panel>
        <ColorAreaRoot
            :model-value="color"
            color-space="hsb"
            x-channel="saturation"
            y-channel="brightness"
            :disabled="locked"
            class="block"
            @update:color="set"
        >
            <ColorAreaArea class="nb-color-panel__area relative block h-[140px] w-full touch-none rounded-[var(--radius-control)]" :style="{background: areaBackground}">
                <ColorAreaThumb class="nb-color-panel__thumb block h-3.5 w-3.5 rounded-full" :style="{backgroundColor: hex}" />
            </ColorAreaArea>
        </ColorAreaRoot>

        <ColorSliderRoot
            :model-value="color"
            color-space="hsb"
            channel="hue"
            :disabled="locked"
            class="relative flex h-3.5 w-full touch-none items-center select-none"
            @update:color="set"
        >
            <ColorSliderTrack class="nb-color-panel__track relative h-2.5 w-full grow rounded-full" />
            <ColorSliderThumb class="nb-color-panel__thumb block h-3.5 w-3.5 rounded-full" :style="{backgroundColor: `hsl(${Math.round(color.h)} 100% 50%)`}" />
        </ColorSliderRoot>

        <div class="flex items-center gap-2">
            <span class="nb-color-panel__preview h-6 w-6 shrink-0 rounded-[calc(var(--radius-control)*0.6)]" :style="{backgroundColor: hex}" aria-hidden="true" />
            <ColorFieldRoot :model-value="hex" :disabled="props.disabled" :readonly="props.readonly" class="min-w-0 flex-1" @update:color="set">
                <ColorFieldInput
                    class="nb-ui-control nb-ui-control-h-sm w-full rounded-[var(--radius-control)] border bg-[var(--control-surface)] px-2 font-mono text-xs text-[var(--text-main)] outline-none"
                    :aria-label="text('colorPicker.value')"
                    data-color-panel-input
                />
            </ColorFieldRoot>
        </div>

        <ColorSwatchPickerRoot
            v-if="props.swatches.length > 0"
            :model-value="props.swatches.find((value) => value.toLowerCase() === hex) ?? ''"
            orientation="horizontal"
            selection-behavior="replace"
            :disabled="locked"
            class="grid grid-cols-6 gap-1.5 border-t border-[var(--divider)] pt-3 outline-none"
            :aria-label="text('colorPicker.presets')"
        >
            <ColorSwatchPickerItem
                v-for="value in props.swatches"
                :key="value"
                :value="value"
                :aria-label="value.toLowerCase()"
                class="nb-color-panel__swatch nb-ui-focus-ring h-6 w-full cursor-pointer rounded-[calc(var(--radius-control)*0.6)] outline-none"
                :style="{backgroundColor: value}"
                data-color-panel-swatch
                @select="pickSwatch(value)"
            />
        </ColorSwatchPickerRoot>
    </div>
</template>

<style scoped>
.nb-color-panel__area,
.nb-color-panel__preview,
.nb-color-panel__swatch {
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text-main) 12%, transparent);
}

.nb-color-panel__thumb {
    border: 2px solid white;
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--text-main) 35%, transparent), 0 1px 3px color-mix(in srgb, var(--shadow-color, black) 30%, transparent);
    outline: none;
}

.nb-color-panel__thumb:focus-visible {
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--text-main) 35%, transparent), var(--focus-ring);
}

.nb-color-panel__swatch[data-state="checked"] {
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text-main) 12%, transparent), 0 0 0 2px var(--bg-panel), 0 0 0 3.5px var(--text-main);
}
</style>
