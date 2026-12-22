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

/* 样子全在 `.nb-ui-kbd`（styles.css），这里只按属性挑修饰类。 */
const kbdClass = (): string[] => [
    "nb-ui-kbd",
    props.size === "sm" ? "nb-ui-kbd--sm" : props.size === "lg" ? "nb-ui-kbd--lg" : "",
    props.family === "ui" ? "nb-ui-kbd--ui" : "",
    props.tone === "inherit" ? "nb-ui-kbd--inherit" : "",
];
</script>

<template>
    <kbd :class="kbdClass()">
        <slot />
    </kbd>
</template>
