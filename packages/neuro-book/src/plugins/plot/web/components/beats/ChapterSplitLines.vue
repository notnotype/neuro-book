<script setup lang="ts">
/** 模型正写着的几条（同名 .md）：列在节拍下面，一条条冒出来，末尾一条占位。还没写进节拍，不能点、不能拖。 */
import {ROW_MOTION} from "../../beats/pane-motion";
import {usePlotText} from "../../text";
import "./chapter-plot.css";

defineOptions({name: "ChapterSplitLines"});

const props = defineProps<{
    lines: readonly string[];
    /** 还会再来：末尾画占位。 */
    more: boolean;
}>();

const text = usePlotText();
</script>

<template>
    <TransitionGroup tag="ul" class="csl cp-scope" :css="false" v-bind="ROW_MOTION" :aria-label="text('cheat.split.listLabel')" :aria-busy="props.more" data-cheat-split-lines>
        <li v-for="(line, at) in props.lines" :key="at" class="csl-line" data-cheat-split-line><i aria-hidden="true" /><span>{{ line }}</span></li>
        <li v-if="props.more" key="more" class="csl-more" aria-hidden="true" data-cheat-split-more><i /><span /><span /></li>
    </TransitionGroup>
</template>

<style scoped>
.csl {
    margin: 0;
    padding: 0;
    list-style: none;
}

/* 跟着滚时不贴着卡片底边，那里是淡出的。 */
.csl > li {
    scroll-margin-block-end: 20px;
}

/* 和节拍的一行（`ChapterItemRow`）同一处起、同一档字，写进去换成真的时不跳。字淡一档：还没算数。 */
.csl-line {
    position: relative;
    display: flex;
    gap: 8px;
    padding: 7px 10px 7px 14px;
    color: var(--text-secondary);
    font-size: 13.5px;
    line-height: 1.55;
}

.csl-line::before {
    position: absolute;
    top: 0;
    right: 12px;
    left: 32px;
    height: 1px;
    background: var(--cp-line);
    content: "";
}

.csl-line i {
    display: grid;
    width: 10px;
    height: 21px;
    flex: none;
    place-items: center;
}

.csl-line i::before {
    width: 7.5px;
    height: 7.5px;
    border-radius: 50%;
    box-shadow: inset 0 0 0 1.7px color-mix(in srgb, var(--accent-main) 42%, transparent);
    content: "";
}

.csl-line span {
    min-width: 0;
    overflow-wrap: anywhere;
}

.csl-more {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 13px 14px 13px 32px;
}

.csl-more i {
    position: absolute;
    top: 14px;
    left: 15px;
    width: 8px;
    height: 8px;
    animation: csl-breath 1.8s var(--ease-loop) infinite;
    border-radius: 50%;
    background: var(--accent-main);
}

.csl-more span {
    width: 84%;
    height: 9px;
    animation: csl-breath 1.6s var(--ease-loop) infinite;
    border-radius: 4px;
    background: color-mix(in srgb, var(--text-main) 8%, transparent);
}

.csl-more span + span {
    width: 48%;
    height: 7px;
    animation-delay: 160ms;
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
}

@keyframes csl-breath {
    0%,
    100% {
        opacity: 0.45;
    }

    50% {
        opacity: 1;
    }
}

@media (prefers-reduced-motion: reduce) {
    .csl-more i,
    .csl-more span {
        animation: none;
    }
}
</style>
