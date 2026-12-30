<script setup lang="ts">
/** 页头左侧的藏书票（同名 .md，docs/specs/canon/author-ui.md 输出 6）：有图画图，没有图时画名字的一个字与种类小印，同一个条目每次一样。 */
import {computed} from "vue";

import {kindSeal, plateGlyph} from "../../telemetry";
import {useCanonText} from "../../text";
import "../../sheet-tone.css";
import CanonImage from "../groups/CanonImage.vue";

const props = withDefaults(defineProps<{
    name: string;
    kind?: string;
    /** 这个位置上的图；没有时为 null，画单字。 */
    portrait?: {readonly path: string; readonly alt: string} | null;
    /** 点了能做什么：看图所在的分页、加一张，或什么也不能做（只显示）。 */
    action?: "open" | "add" | "none";
    /** 现在加不了的原因（世界只读、算着计划）；为空时能点。 */
    reason?: string;
}>(), {kind: "", portrait: null, action: "none", reason: ""});
const emit = defineEmits<{(event: "pick"): void}>();

const text = useCanonText();
const glyph = computed(() => plateGlyph(props.name));
const seal = computed(() => kindSeal(props.kind));
const label = computed(() => (props.action === "none" ? "" : text(props.action === "open" ? "entry.portrait" : "plate.add")));
const disabled = computed(() => props.action === "add" && props.reason !== "");
</script>

<template>
    <component
        :is="props.action === 'none' ? 'div' : 'button'"
        :type="props.action === 'none' ? undefined : 'button'"
        class="bookplate"
        :class="props.action === 'none' ? '' : 'bookplate--active nb-ui-focus-ring-offset'"
        :disabled="disabled || undefined"
        :aria-label="label === '' ? undefined : label"
        :title="disabled ? props.reason : undefined"
        :data-entry-portrait="props.portrait === null ? 'glyph' : 'image'"
        @click="props.action !== 'none' && emit('pick')"
    >
        <span class="bookplate__inner">
            <CanonImage v-if="props.portrait !== null" class="bookplate__image" :path="props.portrait.path" :alt="props.portrait.alt" />
            <template v-else>
                <span class="bookplate__caption" aria-hidden="true">{{ text("plate.caption") }}</span>
                <span class="bookplate__glyph" aria-hidden="true">{{ glyph }}</span>
                <span v-if="seal !== ''" class="bookplate__seal" aria-hidden="true">{{ seal }}</span>
            </template>
        </span>
        <span class="bookplate__corners" aria-hidden="true"><i /><i /><i /><i /></span>
        <span v-if="props.action !== 'none'" class="bookplate__hint" aria-hidden="true">{{ label }}</span>
    </component>
</template>

<style scoped>
.bookplate {
    position: relative;
    display: block;
    width: 120px;
    aspect-ratio: 4 / 5;
    flex-shrink: 0;
    overflow: hidden;
    border: var(--border-w) solid var(--border-color);
    border-radius: 12px;
    background: var(--canon-inset-bg);
    box-shadow: 0 1px 3px color-mix(in srgb, var(--shadow-color) 8%, transparent);
    padding: 4px;
    text-align: center;
    transition:
        border-color var(--motion-fast) var(--ease-layout),
        transform var(--motion-fast) var(--ease-layout),
        outline-color var(--motion-fast) var(--ease-layout);
}
.bookplate--active:hover:not(:disabled) {
    border-color: var(--border-accent);
}
.bookplate--active:active:not(:disabled) {
    transform: scale(0.985);
}
.bookplate:disabled {
    cursor: not-allowed;
}
.bookplate__inner {
    container-type: size;
    position: relative;
    display: flex;
    width: 100%;
    height: 100%;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    border: var(--border-w) solid var(--divider);
    border-radius: 7px;
}
.bookplate__image {
    position: absolute;
    inset: 0;
}
.bookplate__image :deep(img) {
    object-position: top;
}
/* 竖排的小标与大字、小印各占一角，互不压住：大字居中、按票框的宽取字号（手机上票框缩小），小标贴左上，小印贴右下。 */
.bookplate__caption {
    position: absolute;
    top: 7px;
    left: 6px;
    color: var(--text-muted);
    font-family: var(--font-display);
    font-size: 10px;
    letter-spacing: 0.14em;
    line-height: 1;
    writing-mode: vertical-rl;
}
.bookplate__glyph {
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: 40cqw;
    font-weight: 700;
    line-height: 1;
}
.bookplate__seal {
    position: absolute;
    right: 6px;
    bottom: 6px;
    display: flex;
    width: 18px;
    height: 18px;
    align-items: center;
    justify-content: center;
    border: var(--border-w) solid var(--status-danger-border);
    border-radius: 4px;
    background: var(--status-danger-bg);
    color: var(--status-danger);
    font-family: var(--font-display);
    font-size: 10px;
    font-weight: 700;
    line-height: 1;
}
.bookplate__corners > i {
    position: absolute;
    width: 7px;
    height: 7px;
    border: 0 solid var(--border-accent);
    pointer-events: none;
}
.bookplate__corners > i:nth-child(1) {
    top: 2px;
    left: 2px;
    border-top-width: 1px;
    border-left-width: 1px;
}
.bookplate__corners > i:nth-child(2) {
    top: 2px;
    right: 2px;
    border-top-width: 1px;
    border-right-width: 1px;
}
.bookplate__corners > i:nth-child(3) {
    bottom: 2px;
    left: 2px;
    border-bottom-width: 1px;
    border-left-width: 1px;
}
.bookplate__corners > i:nth-child(4) {
    right: 2px;
    bottom: 2px;
    border-right-width: 1px;
    border-bottom-width: 1px;
}
.bookplate__hint {
    position: absolute;
    bottom: 8px;
    left: 50%;
    border: var(--border-w) solid var(--border-strong);
    border-radius: var(--radius-pill);
    background: var(--bg-panel);
    padding: 3px 8px;
    color: var(--text-main);
    font-size: 11px;
    line-height: 1.3;
    opacity: 0;
    pointer-events: none;
    transform: translate(-50%, 4px);
    transition: opacity var(--motion-fast) var(--ease-layout), transform var(--motion-fast) var(--ease-layout);
    white-space: nowrap;
}
.bookplate:hover:not(:disabled) .bookplate__hint,
.bookplate:focus-visible .bookplate__hint {
    opacity: 1;
    transform: translate(-50%, 0);
}
@media (prefers-reduced-motion: reduce) {
    .bookplate--active:active:not(:disabled) {
        transform: none;
    }
    .bookplate__hint {
        transform: translate(-50%, 0);
        transition-property: opacity;
    }
}
</style>
