<script setup lang="ts">
/**
 * @deprecated 新页面直接用原生 `<kbd>` + L1 表面令牌（`--bg-subtle`、`--border-color`、`--font-mono`）与 Tailwind 原子类。旧调用方暂保持兼容。
 */
import type {ControlSize} from "../shared-types";
export type KbdSize = Extract<ControlSize, "sm" | "md" | "lg">;
/** mono 适合拉丁键名；内容混有中文词（“空格”）或整句本地化文案时用 ui，等宽字体对 CJK 的回退由主题与系统决定。 */
export type KbdFamily = "mono" | "ui";
/** inherit：跟着所在元素的字色（放进有色按钮里时不是一块亮白键帽）：底是字色的 14%、无描边无阴影、字是字色的 75%。 */
export type KbdTone = "default" | "inherit";

const props = withDefaults(defineProps<{
    size?: KbdSize;
    family?: KbdFamily;
    tone?: KbdTone;
}>(), {
    size: "md",
    family: "mono",
    tone: "default",
});

const toneClass = (): string => (props.tone === "inherit"
    ? "border border-transparent bg-[color-mix(in_srgb,currentColor_14%,transparent)] text-[color-mix(in_srgb,currentColor_75%,transparent)]"
    : "border border-[color:var(--control-outline)] bg-[var(--bg-subtle)] text-[var(--text-main)] shadow-[var(--elevation-raised)]");

function sizeClass(): string {
    if (props.size === "sm") {
        return "h-4 min-w-[16px] px-1 text-[length:var(--text-2xs)] rounded-[calc(var(--radius-control)*0.6)]";
    }
    if (props.size === "lg") {
        return "h-6 min-w-[24px] px-2 text-[length:var(--text-sm)] rounded-[calc(var(--radius-control)*0.8)]";
    }
    return "h-5 min-w-[20px] px-1.5 text-[length:var(--text-xs)] rounded-[calc(var(--radius-control)*0.7)]";
}
</script>

<template>
    <kbd
        class="inline-flex items-center justify-center font-medium select-none whitespace-nowrap"
        :class="[toneClass(), sizeClass(), props.family === 'ui' ? '[font-family:var(--font-ui)]' : 'font-mono']"
    >
        <slot />
    </kbd>
</template>
