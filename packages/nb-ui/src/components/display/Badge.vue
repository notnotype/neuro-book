<script setup lang="ts">
/**
 * @deprecated 新页面改用 L1 语义令牌 + Tailwind 原子类自由排布徽标/角标，不再复用带 scoped CSS 锁死样式的封闭壳。旧调用方暂保持兼容。
 */
import type {HTMLAttributes} from "vue";
import {computed} from "vue";
import type {ControlSize} from "../shared-types";
import {categoryColorTokens, isCategoryColor} from "../../utils/category-color";

/**
 * 状态徽章。
 *
 * 视觉特征：
 * 1. 形态：圆角消费 var(--radius-control) / calc，与 Button、Input 等控件一致；
 * 2. 材质：solid 模式采用纯正状态色实底 + 纯白反色文字 + 16% 微透光反光边 + 轻微柔影；
 * 3. 柔光与镂空的字色：状态色往正文色（--text-main）混一截。状态色直接当 11px 的字色，在浅底上只有 2.9 到 3.9:1（2026-11-10 面板 axe 实测），
 *    往正文色混三成多（65% 状态色），在亮色里变深、暗色里变亮，两态都到 4.5:1 以上；实心的底色仍是状态色本身（warning 往黑混一档，配反色字）；
 * 4. 支持 dot（状态圆点）、iconClass（图标）与 count（徽标）。
 */

export type BadgeTone = "neutral" | "accent" | "info" | "success" | "warning" | "danger";
export type BadgeVariant = "solid" | "soft" | "outline";
export type BadgeSize = Extract<ControlSize, "sm" | "md">;

const props = withDefaults(defineProps<{
    tone?: BadgeTone;
    /** 缺省 solid；给了 `color` 而没写 variant 时缺省 soft（浅色分类色配反白字对比度不够）。 */
    variant?: BadgeVariant;
    /** 分类色：任意 CSS 颜色，与 `tone` 互斥，同时给时它优先（同名 .md 的“分类色”）。 */
    color?: string;
    size?: BadgeSize;
    /** 在文字前渲染一个同色状态圆点 */
    dot?: boolean;
    iconClass?: string;
    count?: number | string;
} & /* @vue-ignore */ HTMLAttributes>(), {
    tone: "neutral",
    variant: undefined,
    color: undefined,
    size: "md",
    dot: false,
    iconClass: "",
    count: undefined,
});

const toneClass = computed(() => `nb-badge--${props.tone}`);
const variantClass = computed(() => `nb-badge--${props.variant ?? (props.color === undefined ? "solid" : "soft")}`);
/** 分类色写在根上，盖过 `tone` 类里的四个变量。 */
const colorStyle = computed(() => {
    if (!isCategoryColor(props.color)) return undefined;
    const tokens = categoryColorTokens(props.color);
    return {"--nb-badge-tone": tokens.fg, "--nb-badge-tone-bg": tokens.bg, "--nb-badge-tone-solid": tokens.solid, "--nb-badge-tone-border": tokens.border};
});

const sizeClass = computed(() => (props.size === "sm"
    ? "h-[calc(var(--control-h-sm)*0.68)] gap-[var(--space-1)] px-[calc(var(--control-px)*0.45)] text-[length:var(--text-2xs)] rounded-[max(2px,calc(var(--radius-control)-2px))]"
    : "h-[calc(var(--control-h-sm)*0.82)] gap-[var(--space-3)] px-[calc(var(--control-px)*0.6)] text-[length:var(--text-xs)] rounded-[var(--radius-control)]"));
</script>

<template>
    <span
        class="nb-badge inline-flex shrink-0 items-center whitespace-nowrap [font-weight:var(--weight-strong)] select-none transition-colors [transition-duration:var(--motion-fast)]"
        :class="[toneClass, variantClass, sizeClass]"
        :style="colorStyle"
    >
        <span v-if="props.dot" class="h-1.5 w-1.5 shrink-0 rounded-full bg-current shadow-[0_0_3px_currentColor]"></span>
        <span v-if="props.iconClass" :class="props.iconClass" class="h-[1.15em] w-[1.15em] shrink-0 opacity-90"></span>
        <slot />
        <span
            v-if="props.count !== undefined"
            class="px-1 py-[0.05rem] rounded font-mono text-[length:var(--text-2xs)] bg-[color-mix(in_srgb,var(--text-inverse)_20%,transparent)] shadow-inner"
        >{{ props.count }}</span>
    </span>
</template>

<style scoped>
/* 状态映射：中性/强调/提示/成功/警告/危险。info 与 accent 分开：accent 只给选中、当前与主操作，info 是不表示成败的提示性状态（口径见 Badge.md）。 */
.nb-badge {
    --nb-badge-tone: var(--text-secondary);
    --nb-badge-tone-bg: var(--bg-subtle);
    --nb-badge-tone-solid: color-mix(in srgb, var(--text-main) 65%, transparent);
    --nb-badge-tone-border: var(--border-color);
}

.nb-badge--accent {
    --nb-badge-tone: color-mix(in srgb, var(--accent-main) 65%, var(--text-main));
    --nb-badge-tone-bg: color-mix(in srgb, var(--accent-main) 12%, transparent);
    --nb-badge-tone-solid: var(--accent-main);
    --nb-badge-tone-border: color-mix(in srgb, var(--accent-main) 30%, transparent);
}

.nb-badge--info {
    --nb-badge-tone: color-mix(in srgb, var(--status-info) 65%, var(--text-main));
    --nb-badge-tone-bg: color-mix(in srgb, var(--status-info) 12%, transparent);
    --nb-badge-tone-solid: var(--status-info);
    --nb-badge-tone-border: color-mix(in srgb, var(--status-info) 30%, transparent);
}

.nb-badge--success {
    --nb-badge-tone: color-mix(in srgb, var(--status-success) 65%, var(--text-main));
    --nb-badge-tone-bg: color-mix(in srgb, var(--status-success) 12%, transparent);
    --nb-badge-tone-solid: var(--status-success);
    --nb-badge-tone-border: color-mix(in srgb, var(--status-success) 30%, transparent);
}

/* 实心是深琥珀暖金色（告别高亮刺眼黄与黑字）；柔光与镂空的字色同其它色调，往正文色混。 */
.nb-badge--warning {
    --nb-badge-tone: color-mix(in srgb, var(--status-warning) 65%, var(--text-main));
    --nb-badge-tone-bg: color-mix(in srgb, var(--status-warning) 14%, transparent);
    --nb-badge-tone-solid: color-mix(in srgb, var(--status-warning) 82%, black);
    --nb-badge-tone-border: color-mix(in srgb, var(--status-warning) 35%, transparent);
}

.nb-badge--danger {
    --nb-badge-tone: color-mix(in srgb, var(--status-danger) 65%, var(--text-main));
    --nb-badge-tone-bg: color-mix(in srgb, var(--status-danger) 12%, transparent);
    --nb-badge-tone-solid: var(--status-danger);
    --nb-badge-tone-border: color-mix(in srgb, var(--status-danger) 30%, transparent);
}

/* 实心档：纯色实心 + 纯白反色文字 + 微反光边 + 微阴影 */
.nb-badge--solid {
    border: var(--border-w) solid color-mix(in srgb, var(--text-inverse) 16%, transparent);
    background-color: var(--nb-badge-tone-solid);
    color: var(--text-inverse);
    box-shadow: 0 1px 2px color-mix(in srgb, var(--shadow-color) 12%, transparent);
}

/* 柔光模式 */
.nb-badge--soft {
    border: var(--border-w) solid var(--nb-badge-tone-border);
    background-color: var(--nb-badge-tone-bg);
    color: var(--nb-badge-tone);
}

/* 镂空模式 */
.nb-badge--outline {
    border: var(--border-w) solid var(--nb-badge-tone-border);
    background-color: transparent;
    color: var(--nb-badge-tone);
}
</style>
