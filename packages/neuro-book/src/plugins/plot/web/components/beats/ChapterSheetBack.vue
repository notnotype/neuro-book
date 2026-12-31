<script setup lang="ts">
/** 叠在后面的那张纸（同名 .md）：从前面那张的上边露出一截，写着它是什么、里面有什么，点了换到前面；能单独摆的，按住这一截就能把它拿出来。 */
import "./chapter-plot.css";

defineOptions({name: "ChapterSheetBack"});

const props = defineProps<{
    icon: string;
    /** 这张纸叫什么。 */
    label: string;
    /** 里面有什么，一行。 */
    preview: string;
    /** 里面有还没处理的，写在右端：几个字。 */
    badge?: string | null;
    /** 变了就是换了另一张；里面的字改了不算。 */
    face: string;
    hint: string;
    /** 换字往哪边挪（像素）。 */
    from: number;
    /** 能单独摆时，它是工作台的哪个视图。 */
    detach?: string;
}>();
const emit = defineEmits<{turn: []}>();
</script>

<template>
    <button type="button" class="csb nb-ui-focus-ring" :title="props.hint" :data-scene-detach="props.detach" :data-scene-card="props.detach" :data-scene-card-peek="props.detach === undefined ? undefined : ''" @click="emit('turn')" :style="{'--cp-dx': 0, '--cp-dy': props.from, '--cp-scrolled': 0}">
        <span class="csb-window">
            <Transition name="cp-swap">
                <span :key="props.face" class="csb-face">
                    <span class="csb-icon" :class="props.icon" aria-hidden="true" />
                    <span class="csb-label">{{ props.label }}</span>
                    <span class="csb-preview">{{ props.preview }}</span>
                    <Transition name="cp-pop"><span v-if="props.badge" class="csb-badge" data-cheat-back-badge><i aria-hidden="true" />{{ props.badge }}</span></Transition>
                </span>
            </Transition>
        </span>
        <span class="csb-pull i-lucide-chevrons-up-down" aria-hidden="true" />
        <span v-if="props.detach !== undefined" class="cp-grip i-lucide-grip-vertical" aria-hidden="true" />
    </button>
</template>

<style scoped>
.csb {
    position: relative;
    z-index: 1;
    display: flex;
    width: calc(100% - 16px);
    align-items: center;
    gap: 6px;
    margin: 0 8px -11px;
    padding: 7px 11px 17px;
    border-radius: 10px 10px 0 0;
    background: linear-gradient(to bottom, var(--cp-back) 62%, var(--cp-back-edge));
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--shadow-color) 9%, transparent), 0 2px 5px -2px color-mix(in srgb, var(--shadow-color) 12%, transparent);
    color: var(--text-secondary);
    line-height: 18px;
    text-align: start;
    transition: transform var(--motion-move) var(--ease-layout), color var(--motion-fast);
}

:root[data-nb-appearance="dark"] .csb {
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--text-main) 7%, transparent);
}

.csb::before {
    position: absolute;
    border-radius: inherit;
    background: color-mix(in srgb, var(--bg-panel) 62%, transparent);
    content: "";
    inset: 0;
    opacity: 0;
    transition: opacity var(--motion-fast);
}

.csb:hover {
    color: var(--text-main);
    transform: translateY(-3.5px);
}

.csb:hover::before {
    opacity: 1;
}

.csb:active {
    transform: translateY(-1px);
}

/* 它自己正拿在手里、停在面板上面：松手就回到这里。 */
.csb[data-returning] {
    background: color-mix(in srgb, var(--cp-back) 45%, var(--bg-panel));
    box-shadow: 0 0 0 1.5px color-mix(in srgb, var(--accent-main) 22%, var(--cp-back));
    transform: translateY(-3.5px);
}

/* 换过来的字从下面升上来、换走的往上收：像前面那张退到了后面。只在这一截里看得见。 */
.csb-window {
    position: relative;
    display: block;
    height: 18px;
    min-width: 0;
    flex: 1;
    overflow: hidden;
}

.csb-face {
    display: flex;
    align-items: center;
    gap: 6px;
}

.csb-icon {
    width: 12.5px;
    height: 12.5px;
    flex: none;
    color: var(--text-muted);
    transition: color var(--motion-fast);
}

.csb:hover .csb-icon {
    color: var(--accent-text);
}

.csb-label {
    flex: none;
    color: var(--text-main);
    font-size: 12px;
    font-weight: 600;
}

.csb-preview {
    min-width: 0;
    flex: 1;
    color: var(--text-muted);
    font-size: 11.5px;
    font-variant-numeric: tabular-nums;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.csb-badge {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 4px;
    padding: 1px 6px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--status-warning) 13%, transparent);
    color: var(--status-warning);
    font-size: 11px;
    font-weight: 500;
    line-height: 16px;
}

.csb-badge i {
    width: 5.5px;
    height: 5.5px;
    border-radius: 50%;
    background: var(--status-warning);
}

.csb-pull {
    position: relative;
    width: 12px;
    height: 12px;
    flex: none;
    color: var(--text-muted);
    opacity: 0.55;
    transition: opacity var(--motion-fast), color var(--motion-fast), transform var(--motion-move) var(--ease-layout);
}

.csb:hover .csb-pull {
    color: var(--accent-text);
    opacity: 1;
    transform: translateY(-1px);
}

@container chapter-plot (max-width: 336px) {
    .csb {
        width: calc(100% - 10px);
        margin: 0 5px -10px;
        padding: 7px 9px 16px;
    }
}

@media (prefers-reduced-motion: reduce) {
    .csb,
    .csb:hover,
    .csb:active,
    .csb:hover .csb-pull {
        transform: none;
    }
}
</style>
