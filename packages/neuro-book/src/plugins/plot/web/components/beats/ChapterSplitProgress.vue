<script setup lang="ts">
/** 拆的时候纸卡标题下面那一行（同名 .md）：在做哪一步、拆出几条了、过了几秒。 */
import {computed} from "vue";

import {useSecondClock} from "nbook/ui/second-clock";

import {usePlotText} from "../../text";
import "./chapter-plot.css";

defineOptions({name: "ChapterSplitProgress"});

const props = defineProps<{
    /** 从什么时候开始的；正在写进节拍时为 null，不再数秒。 */
    since: number | null;
    /** 已经拆出几条。 */
    count: number;
    /** 这一章拆过，是在更新。 */
    update: boolean;
    /** 这次还没开，前一次还在停。 */
    held?: boolean;
}>();

const text = usePlotText();
const now = useSecondClock(() => props.since !== null);
const seconds = computed(() => (props.since === null ? 0 : Math.max(0, Math.floor((now.value - props.since) / 1000))));
const said = computed(() => {
    if (props.since === null) return {id: "writing", text: text("cheat.split.writing")};
    if (props.held === true) return {id: "held", text: text("cheat.split.held")};
    if (props.count > 0) return {id: "counted", text: text("cheat.split.counted", {count: props.count})};
    return {id: "phase", text: text(props.update ? "cheat.split.phaseUpdate" : "cheat.split.phaseStart")};
});
</script>

<template>
    <div class="cpr cp-scope" data-cheat-split-progress>
        <i class="cpr-mark" aria-hidden="true" />
        <span class="cpr-said"><Transition name="cp-fade"><span :key="said.id">{{ said.text }}</span></Transition></span>
        <span v-if="props.since !== null" class="cpr-time" data-cheat-split-seconds>{{ text("cheat.split.seconds", {count: seconds}) }}</span>
    </div>
</template>

<style scoped>
.cpr {
    position: relative;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 9px 14px 8px;
    border-bottom: 1px solid var(--cp-line);
    color: var(--text-secondary);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    line-height: 1.45;
}

/* 上边一道墨色，来回洇开。 */
.cpr::before {
    position: absolute;
    top: 0;
    right: 14px;
    left: 14px;
    height: 1.5px;
    animation: cpr-veil 2.4s var(--ease-loop) infinite;
    background: radial-gradient(55% 100% at 50% 50%, color-mix(in srgb, var(--accent-main) 75%, transparent), transparent 100%);
    content: "";
}

.cpr-mark {
    width: 7px;
    height: 7px;
    flex: none;
    animation: cpr-drop 2s var(--ease-loop) infinite;
    border-radius: 50%;
    background: var(--accent-main);
}

.cpr-said {
    position: relative;
    min-width: 0;
    flex: 1;
}

.cpr-time {
    flex: none;
    color: var(--text-muted);
    font-size: 11.5px;
}

@keyframes cpr-veil {
    0%,
    100% {
        opacity: 0.22;
        transform: scaleX(0.62);
    }

    50% {
        opacity: 0.9;
        transform: scaleX(1);
    }
}

@keyframes cpr-drop {
    0%,
    100% {
        box-shadow: 0 0 0 0 color-mix(in srgb, var(--accent-main) 38%, transparent);
        opacity: 0.45;
    }

    50% {
        box-shadow: 0 0 0 5px transparent;
        opacity: 1;
    }
}

@media (prefers-reduced-motion: reduce) {
    .cpr::before,
    .cpr-mark {
        animation: none;
    }
}
</style>
