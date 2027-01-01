<script setup lang="ts">
/** “稿子”页的那张卡（同名 .md）：一版一行，正在写的那一版也在它最后待的那一行里写；没写出来时在这里说为什么、能怎么办。 */
import {nextTick, useTemplateRef, watch} from "vue";

import {CopyButton} from "@notnotype/nb-ui/components";

import {ROW_MOTION} from "../../beats/pane-motion";
import {quoteWords} from "../../beats/use-chapter-prose";
import type {ChapterProseUi, ProseRow} from "../../beats/use-chapter-prose";
import {usePlotText} from "../../text";
import ChapterSheetHead from "./ChapterSheetHead.vue";
import "./chapter-plot.css";

defineOptions({name: "ChapterProsePane"});

const props = withDefaults(defineProps<{
    prose: ChapterProseUi;
    /** 分屏开着两章时写在页名后面；平时为 null。 */
    chapter?: string | null;
    /** 这部作品此刻只读的原因：不能写进正文。 */
    blocked?: string | null;
    /** 这一页正画着：藏着的时候量不到、也不该滚。 */
    shown?: boolean;
}>(), {chapter: null, blocked: null, shown: true});
const emit = defineEmits<{back: []; settings: [which: "roles" | "providers", focus?: string | null]}>();

const text = usePlotText();
const {rows, live, viewed, notice, busy, count} = props.prose;
const headCount = (): string => (live.value !== null ? text("cheat.prose.headWriting") : count.value === 0 ? text("cheat.prose.headNone") : text("cheat.prose.headCount", {count: count.value}));
const countOf = (row: ProseRow): string => (row.words === 0 ? "" : text("cheat.words", {count: row.words}));

// 版多的时候新的一版、正看着的那一版可能排在看不到的地方：打开这一页、换了一版、开始写就滚到它。
const list = useTemplateRef<HTMLElement>("list");
watch([() => live.value?.version ?? viewed.value?.version, () => props.shown], ([version, shown]) => {
    if (version !== undefined && shown) void nextTick(() => list.value?.querySelector(`[data-prose-version="${String(version)}"]`)?.scrollIntoView({block: "nearest"}));
}, {immediate: true, flush: "post"});
</script>

<template>
    <section class="cpp cp-card cp-scope" data-prose-sheet>
        <ChapterSheetHead :heading="text('cheat.prose.tab')" :chapter="props.chapter" :count="headCount()" />

        <div v-if="notice !== null && notice.kind === 'first'" class="cpp-empty" role="alert" data-prose-notice="first">
            <strong>{{ notice.title }}</strong>
            <p>{{ notice.text }}</p>
            <p v-if="notice.kept !== ''" class="cpp-empty__kept">{{ text("cheat.prose.kept", {text: notice.kept}) }}</p>
            <div class="cpp-empty__acts">
                <template v-if="notice.settings !== null">
                    <button type="button" class="cp-dock__go cp-dock__go--main cpp-main nb-ui-focus-ring" data-prose-settings @click="emit('settings', notice.settings, notice.focus)">{{ text(notice.unbound ? "cheat.prose.connect" : "cheat.prose.providers") }}</button>
                    <button type="button" class="cp-dock__go cpp-plain nb-ui-focus-ring" :disabled="busy" data-prose-retry @click="props.prose.again('')">{{ text("cheat.prose.retry") }}</button>
                </template>
                <template v-else>
                    <button type="button" class="cp-dock__go cp-dock__go--main cpp-main nb-ui-focus-ring" :disabled="busy" data-prose-retry @click="props.prose.again('')">{{ text("cheat.prose.retry") }}</button>
                    <button type="button" class="cp-dock__go cpp-plain nb-ui-focus-ring" data-prose-back @click="emit('back')">{{ text("cheat.prose.back") }}</button>
                </template>
            </div>
        </div>

        <Transition :css="false" v-bind="ROW_MOTION">
            <div v-if="notice !== null && notice.kind !== 'first'" class="cpp-notice" role="alert" :data-prose-notice="notice.kind">
                <p>{{ notice.text }}<template v-if="notice.kept !== ''">{{ text("fmt.note", {text: text("cheat.prose.keptShort", {text: notice.kept})}) }}</template></p>
                <div class="cpp-notice__acts">
                    <button v-if="notice.settings !== null" type="button" class="cp-dock__act cp-hit nb-ui-focus-ring" data-prose-settings @click="emit('settings', notice.settings, notice.focus)">{{ text(notice.unbound ? "cheat.prose.connect" : "cheat.prose.providers") }}</button>
                    <button v-if="notice.kind === 'again'" type="button" class="cp-dock__act cp-hit nb-ui-focus-ring" :disabled="busy" data-prose-retry @click="props.prose.again('')">{{ text(notice.kept === "" ? "cheat.prose.retry" : "cheat.prose.retrySame") }}</button>
                    <CopyButton v-if="notice.copy !== null" class="cpp-copy" :text="notice.copy" :label="text('cheat.prose.copy')" />
                    <button type="button" class="cpp-quiet cp-hit nb-ui-focus-ring" :disabled="busy" data-prose-dismiss @click="props.prose.dismiss()">{{ text("cheat.prose.dismiss") }}</button>
                </div>
            </div>
        </Transition>

        <div v-if="rows.length > 0" ref="list" class="cpp-clip">
            <TransitionGroup tag="ul" class="cpp-list" :css="false" v-bind="ROW_MOTION">
                <li v-for="row in rows" :key="row.version" class="cpp-row" :data-viewing="row.viewing ? '' : undefined" :data-live="row.phase === 'ready' ? undefined : ''" :data-prose-version="row.version" :data-prose-live="row.phase === 'ready' ? undefined : row.phase">
                    <button type="button" class="cpp-hit nb-ui-focus-ring" :aria-pressed="row.viewing" :aria-label="text('fmt.labeled', {label: row.title, value: row.opening})" :disabled="live !== null || busy" data-prose-view @click="props.prose.view(row.run)" />
                    <div class="cpp-head">
                        <i class="cpp-dot" aria-hidden="true" />
                        <strong>{{ row.title }}</strong>
                        <span class="cpp-tags">
                            <span class="cpp-words">{{ countOf(row) }}</span>
                            <span v-for="flag in row.flags" :key="flag.id" class="cpp-flag" :data-flag="flag.id">{{ flag.text }}</span>
                        </span>
                        <button v-if="row.phase !== 'ready'" type="button" class="cpp-act nb-ui-focus-ring" data-tone="stop" :disabled="busy" data-prose-stop-row @click="props.prose.stop()">{{ text("cheat.prose.stop") }}</button>
                        <button v-else-if="row.swap !== null" type="button" class="cpp-act nb-ui-focus-ring" :disabled="busy || props.blocked !== null" :title="props.blocked ?? undefined" data-prose-swap @click="props.prose.use(row.run)">{{ row.swap }}</button>
                        <span v-else-if="row.viewing" class="cpp-now">{{ text("cheat.prose.viewing") }}</span>
                    </div>
                    <p class="cpp-opening" :data-empty="row.opening === '' ? '' : undefined">{{ row.opening === "" ? text("cheat.prose.starting") : quoteWords(row.opening, text) }}</p>
                    <p class="cpp-origin" :data-withheld="row.withheld ? '' : undefined" :title="row.withheld ? text('cheat.prose.withheld') : row.origin">
                        <span>{{ row.withheld ? text("cheat.prose.withheld") : row.origin }}</span><time v-if="row.time !== ''">{{ row.time }}</time>
                    </p>
                </li>
            </TransitionGroup>
        </div>
    </section>
</template>

<style scoped>
.cpp {
    position: relative;
    z-index: 2;
}

.cpp :deep(.csh) {
    border-bottom: 1px solid var(--cp-line);
}

/* 底色铺到卡边：在这一层按卡的圆角收住，不让卡自己裁，它的投影在外面。 */
.cpp-clip {
    border-radius: 0 0 12px 12px;
    overflow: clip;
}

.cpp-list {
    margin: 0;
    padding: 0;
    list-style: none;
}

.cpp-row {
    position: relative;
    padding: 10px 14px 11px;
    /* 滚动区上下两头淡出，滚过来时让开那一截。 */
    scroll-margin-block: 12px 26px;
    transition: background-color var(--motion-fast);
}

.cpp-row + .cpp-row::before {
    position: absolute;
    top: 0;
    right: 14px;
    left: 14px;
    height: 1px;
    background: var(--cp-line);
    content: "";
}

.cpp-row:has(> .cpp-hit:hover:not(:disabled)) {
    background: color-mix(in srgb, var(--bg-hover) 50%, transparent);
}

.cpp-row[data-viewing] {
    background: color-mix(in srgb, var(--accent-main) 8%, transparent);
}

.cpp-row[data-live] {
    background: color-mix(in srgb, var(--accent-main) 6%, transparent);
}

/* 整行都点得到；右边那个按钮浮在它上面。 */
.cpp-hit {
    position: absolute;
    border-radius: 6px;
    inset: 2px;
    cursor: pointer;
}

.cpp-hit:disabled {
    cursor: default;
}

.cpp-head {
    display: flex;
    height: 22px;
    align-items: center;
    gap: 6px;
    color: var(--text-main);
    font-size: 13px;
    pointer-events: none;
}

.cpp-head strong {
    flex: none;
    font-weight: 600;
    white-space: nowrap;
}

.cpp-dot {
    width: 6px;
    height: 6px;
    flex: none;
    border: 1.4px solid var(--border-strong);
    border-radius: 50%;
    transition: background-color var(--motion-fast), border-color var(--motion-fast);
}

.cpp-row:is([data-viewing], [data-live]) .cpp-dot {
    border-color: var(--accent-main);
    background: var(--accent-main);
}

.cpp-row[data-live] .cpp-dot {
    animation: cpp-pulse 1.3s ease-in-out infinite;
}

@keyframes cpp-pulse {
    50% {
        opacity: 0.35;
        transform: scale(0.84);
    }
}

/* 一行放不下的记号整个换到下一行去、看不见，不裁掉半个字，也不把这一行撑高。 */
.cpp-tags {
    display: flex;
    height: 18px;
    min-width: 0;
    flex: 1;
    flex-wrap: wrap;
    column-gap: 6px;
    line-height: 18px;
    overflow: hidden;
    white-space: nowrap;
}

.cpp-words {
    color: var(--text-muted);
    font-size: 11.5px;
    font-variant-numeric: tabular-nums;
}

.cpp-flag {
    font-size: 11px;
}

.cpp-flag[data-flag="active"] {
    color: var(--status-success);
    font-weight: 500;
}

.cpp-flag:is([data-flag="edited"], [data-flag="cut"], [data-flag="unchecked"]) {
    color: var(--status-warning);
}

.cpp-flag[data-flag="polished"] {
    color: var(--accent-text);
}

.cpp-act {
    position: relative;
    height: 22px;
    flex: none;
    margin-inline-end: -6px;
    padding: 0 6px;
    border-radius: 5px;
    color: var(--accent-text);
    font-size: 11.5px;
    pointer-events: auto;
    white-space: nowrap;
    transition: background-color var(--motion-fast);
}

.cpp-act:hover:not(:disabled) {
    background: var(--accent-bg);
}

.cpp-act[data-tone="stop"] {
    color: var(--status-danger);
    font-weight: 500;
}

.cpp-act[data-tone="stop"]:hover:not(:disabled) {
    background: var(--status-danger-bg);
}

.cpp-act:disabled {
    opacity: 0.5;
}

.cpp-now {
    flex: none;
    color: var(--accent-text);
    font-size: 11px;
    white-space: nowrap;
}

.cpp-opening {
    margin-top: 5px;
    padding-inline-start: 12px;
    color: var(--text-secondary);
    font-family: var(--font-emphasis);
    font-size: 12.5px;
    line-height: 18px;
    overflow: hidden;
    pointer-events: none;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cpp-opening[data-empty] {
    color: var(--text-muted);
}

.cpp-origin {
    display: flex;
    gap: 8px;
    margin-top: 3px;
    padding-inline-start: 12px;
    color: var(--text-muted);
    font-size: 11.5px;
    line-height: 17px;
    white-space: nowrap;
}

.cpp-origin > span {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
}

.cpp-origin > time {
    flex: none;
    font-variant-numeric: tabular-nums;
}

.cpp-row[data-viewing] .cpp-origin {
    color: var(--text-secondary);
}

.cpp-origin[data-withheld] > span {
    color: var(--status-warning);
}

.cpp-notice {
    padding: 10px 14px;
    border-bottom: 1px solid var(--cp-line);
    background: color-mix(in srgb, var(--status-danger) 7%, var(--bg-panel));
    color: var(--text-main);
    font-size: 12px;
    line-height: 1.5;
    overflow-wrap: anywhere;
}

.cpp-notice__acts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin-top: 8px;
}

.cpp-quiet {
    height: 24px;
    padding: 0 8px;
    border-radius: 6px;
    color: var(--text-secondary);
    font-size: 11.5px;
    transition: background-color var(--motion-fast);
}

.cpp-quiet:hover:not(:disabled) {
    background: var(--cp-wash);
}

.cpp-empty {
    padding: 22px 16px;
    color: var(--text-secondary);
    font-size: 13px;
    line-height: 1.65;
}

.cpp-empty strong {
    display: block;
    margin-bottom: 4px;
    color: var(--text-main);
    font-size: 13.5px;
    font-weight: 600;
}

.cpp-empty__kept {
    margin-top: 6px;
    color: var(--text-muted);
    font-size: 12px;
    overflow-wrap: anywhere;
    text-wrap: pretty;
}

.cpp-empty__acts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-top: 14px;
}

.cpp-main {
    padding: 0 14px;
}

.cpp-plain {
    margin-inline-start: 0;
}

@container chapter-plot (max-width: 280px) {
    .cpp-row {
        padding-inline: 12px;
    }

    .cpp-origin > time {
        display: none;
    }
}

@media (prefers-reduced-motion: reduce) {
    .cpp-row[data-live] .cpp-dot {
        animation: none;
    }
}
</style>
