<script setup lang="ts">
import type {TextareaHTMLAttributes} from "vue";
import {computed, nextTick, onBeforeUnmount, onMounted, useTemplateRef, watch} from "vue";
import type {ControlSize} from "../shared-types";
import {useFieldContext} from "./field-context";

/** `bare`：放在已有外框的容器里原地编辑，没有字段的外框；`inline`：平时像正文、聚焦才是字段（同名 .md 的“布局”）。 */
export type TextareaVariant = "default" | "bare" | "inline";
/** `sm`、`md` 的字号跟主题的 `--text-xs`、`--text-sm`；`touch` 单行时高 44px。 */
export type TextareaSize = Extract<ControlSize, "sm" | "md" | "touch">;

const props = withDefaults(defineProps<{
    modelValue?: string;
    id?: string;
    name?: string;
    placeholder?: string;
    disabled?: boolean;
    readonly?: boolean;
    /** 出错外观与 `aria-invalid`；与 `Field` 上下文的出错取或。 */
    invalid?: boolean;
    required?: boolean;
    autofocus?: boolean;
    rows?: number;
    size?: TextareaSize;
    variant?: TextareaVariant;
    /** 高度随内容增减，夹在 `minRows` 与 `maxRows` 行之间，再多在里面滚动；带框的仍可拖高，拖出的高度作为下限。 */
    autosize?: boolean;
    minRows?: number;
    maxRows?: number;
    minlength?: number;
    maxlength?: number;
    /** 行高（CSS `line-height` 的值，例如 `1.7`）；不给就按 `size` 的行高（md 20px、sm 18px）。写正文、批注这类要松一点的文字用，自动长高按它算行数。 */
    lineHeight?: string;
} & /* @vue-ignore */ TextareaHTMLAttributes>(), {
    modelValue: "",
    id: "",
    name: "",
    placeholder: "",
    disabled: false,
    readonly: false,
    invalid: false,
    required: false,
    autofocus: false,
    rows: 4,
    size: "md",
    variant: "default",
    autosize: false,
    minRows: 1,
    maxRows: 12,
});

const emit = defineEmits<{
    (e: "update:modelValue", value: string): void;
}>();

const field = useFieldContext();
const isInvalid = computed(() => props.invalid || field?.invalid.value === true);
const isBare = computed(() => props.variant === "bare");
const isSmall = computed(() => props.size === "sm");
const isTouch = computed(() => props.size === "touch");
const textareaStyle = computed(() => ({
    ...(props.variant === "inline" ? {width: "var(--nb-control-inline-width)"} : {}),
    // 行内样式压过 `size` 的行高类，调用方不用靠样式顺序去盖。
    ...(props.lineHeight === undefined ? {} : {lineHeight: props.lineHeight}),
}));
const frameClass = computed(() => {
    // 只写字号的类不带行高：行高要写明（md 20px 同原来的 `text-sm`），自动长高按它算行数。
    const text = isTouch.value ? "text-[length:max(16px,var(--text-lg))] leading-6" : isSmall.value ? "text-[length:var(--text-xs)] leading-[18px]" : "text-[length:var(--text-sm)] leading-5";
    if (isBare.value) return [text, "bg-transparent p-0"];
    // 字号与行高从容器继承（styles.css 的 `.nb-ui-control-inline`），不按 `size`。
    if (props.variant === "inline") return ["nb-ui-control-inline", isInvalid.value ? "nb-ui-control-invalid" : ""];
    // touch：24px 行高加上下各 9px 与边框，单行正好 44px。
    const padding = isTouch.value ? "min-h-[44px] px-3.5 py-[9px]" : isSmall.value ? "px-[calc(var(--control-px)*0.75)] py-[5px]" : "px-3 py-2";
    return [text, padding, "nb-ui-control rounded-[var(--radius-control)] border bg-[var(--control-surface)]", isInvalid.value ? "nb-ui-control-invalid" : ""];
});

/*
 * 自动长高：先把高度放开量内容高度，再夹在 `minRows` 与 `maxRows` 行之间；内容比最后的高度多时在里面滚动。行高取计算样式（行高是
 * `normal` 时按字号的 1.2 倍估），换字号、换宽度（折行变了）都要重量，所以观察元素自己的宽度。`border-box` 时 `height` 含边框与
 * 内边距：量到的 `scrollHeight` 含内边距、不含边框，上下限是行高乘行数再加内边距与边框；`content-box` 时 `height` 只是内容区。
 *
 * 用户拖拽把手时浏览器直接改行内的 `height`：重量时行内高度不是自己上次写的那个，就是被拖过，记作下限（可以高过 `maxRows`），
 * 之后内容再多也从这个高度往上长。拖矮到内容以下的，下次重量又长回内容的高度。
 */
const box = useTemplateRef<HTMLTextAreaElement>("box");
/** 上次自动长高写的行内高度；行内高度和它不同就是用户拖过。 */
let written = "";
/** 用户拖出的高度（与 `height` 同一口径）；没拖过是 0。 */
let dragged = 0;
function fit(): void {
    const element = box.value;
    if (!props.autosize || element === null) return;
    if (written !== "" && element.style.height !== written) dragged = Number.parseFloat(element.style.height) || 0;
    const style = getComputedStyle(element);
    const parsedLine = Number.parseFloat(style.lineHeight);
    const line = Number.isFinite(parsedLine) ? parsedLine : (Number.parseFloat(style.fontSize) || 16) * 1.2;
    const padding = (Number.parseFloat(style.paddingTop) || 0) + (Number.parseFloat(style.paddingBottom) || 0);
    const border = (Number.parseFloat(style.borderTopWidth) || 0) + (Number.parseFloat(style.borderBottomWidth) || 0);
    const borderBox = style.boxSizing === "border-box";
    const frame = borderBox ? padding + border : 0;
    element.style.height = "auto";
    const needed = borderBox ? element.scrollHeight + border : element.scrollHeight - padding;
    const floor = line * Math.max(1, props.minRows) + frame;
    const limit = Math.max(floor, line * props.maxRows + frame);
    const height = Math.max(Math.min(Math.max(needed, floor), limit), dragged);
    written = `${height}px`;
    element.style.height = written;
    element.style.overflowY = needed > height ? "auto" : "hidden";
}
let observer: ResizeObserver | null = null;
let width = 0;
onMounted(() => {
    fit();
    if (typeof ResizeObserver === "undefined" || box.value === null) return;
    width = box.value.clientWidth;
    // 不论 `autosize` 初值：之后才打开的也要跟着宽度重量（`fit` 自己判断开没开）。
    observer = new ResizeObserver(() => {
        // 只看宽度：高度是自己设的，不能因为高度变化再量一次。
        const next = box.value?.clientWidth ?? 0;
        if (next === width) return;
        width = next;
        fit();
    });
    observer.observe(box.value);
});
onBeforeUnmount(() => observer?.disconnect());
watch(() => [props.modelValue, props.autosize, props.minRows, props.maxRows, props.lineHeight, props.size], () => void nextTick(fit));
</script>

<template>
    <textarea
        ref="box"
        :value="props.modelValue"
        :id="props.id || field?.inputId.value || undefined"
        :name="props.name || undefined"
        :placeholder="props.placeholder"
        :disabled="props.disabled"
        :readonly="props.readonly"
        :required="props.required || field?.required.value"
        :autofocus="props.autofocus"
        :rows="props.rows"
        :minlength="props.minlength"
        :maxlength="props.maxlength"
        :aria-describedby="field?.ariaDescribedby.value"
        :aria-invalid="isInvalid || undefined"
        class="text-[var(--text-main)] outline-none placeholder:text-[var(--text-muted)] disabled:cursor-not-allowed disabled:opacity-60"
        :class="[frameClass, props.variant === 'default' ? 'resize-y' : 'resize-none', props.variant === 'inline' ? '' : 'w-full']"
        :style="textareaStyle"
        @input="emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)"
    ></textarea>
</template>
