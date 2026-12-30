<script setup lang="ts">
/**
 * w00039 t48 第 1 轮静态稿：「故事编排」主视图。
 * 纸面节拍大纲（无卡片边框、无左色条、4 轨等高对齐）：支持按章推进、按剧情线（含长跨度间隔折断行）与按需呼出的「未排章」灵感池。
 */
import {computed, ref} from "vue";

import {Button, Select, ViewSwitch} from "@notnotype/nb-ui/components";

import {BEATS, PLOTLINES, UNSCHEDULED_BEATS} from "./samples";
import type {BeatSample} from "./samples";

const props = withDefaults(defineProps<{
    initialView?: "chapter" | "line";
    initialLine?: string;
    unscheduledOpen?: boolean;
    narrow?: boolean;
}>(), {initialView: "chapter", initialLine: "all", unscheduledOpen: false, narrow: false});

const view = ref<"chapter" | "line">(props.initialView);
const lineFilter = ref<string>(props.initialLine);
const showPool = ref<boolean>(props.unscheduledOpen);
const backstoryOpen = ref<boolean>(true);
const poolItems = ref<BeatSample[]>([...UNSCHEDULED_BEATS]);
const scheduledExtra = ref<BeatSample[]>([]);
const scheduleMenuId = ref<string | null>(null);

const lineOptions = [
    {value: "all", label: "全部剧情线"},
    ...PLOTLINES.map((line) => ({value: line.name, label: `${line.name}（${line.tier === "main" ? "主线" : "支线"}）`})),
];

const allBeats = computed(() => [...BEATS, ...scheduledExtra.value]);
const filteredBeats = computed(() => (lineFilter.value === "all" ? allBeats.value : allBeats.value.filter((b) => b.lines.includes(lineFilter.value))));

const backstoryBeats = computed(() => filteredBeats.value.filter((b) => b.at === "backstory"));

interface ChapterSection {
    readonly chapter: number;
    readonly title: string;
    readonly planned: boolean;
    readonly beats: readonly BeatSample[];
}

const chapterSections = computed<readonly ChapterSection[]>(() => {
    const map = new Map<number, {title: string; beats: BeatSample[]}>();
    for (const beat of filteredBeats.value) {
        if (beat.at !== "chapter" || beat.chapter === undefined) continue;
        let bucket = map.get(beat.chapter);
        if (!bucket) {
            bucket = {title: beat.chapterTitle ?? "", beats: []};
            map.set(beat.chapter, bucket);
        }
        bucket.beats.push(beat);
    }
    return [...map.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([chapter, bucket]) => ({
            chapter,
            title: bucket.title,
            planned: bucket.beats.every((b) => b.status === "planned"),
            beats: bucket.beats,
        }));
});

const WRITTEN_THROUGH = 3;

const lineGroups = computed(() => {
    const activeLines = lineFilter.value === "all" ? PLOTLINES : PLOTLINES.filter((l) => l.name === lineFilter.value);
    return activeLines.map((line) => {
        const beats = allBeats.value.filter((b) => b.lines.includes(line.name));
        return {line, beats};
    });
});

const gapBetween = (prev: BeatSample | undefined, cur: BeatSample): number | null => {
    if (!prev || prev.at !== "chapter" || cur.at !== "chapter") return null;
    if (prev.chapter === undefined || cur.chapter === undefined) return null;
    const diff = cur.chapter - prev.chapter - 1;
    return diff >= 4 ? diff : null;
};

const isMainLine = (name: string): boolean => PLOTLINES.find((l) => l.name === name)?.tier === "main";

const scheduleTo = (beat: BeatSample, target: "backstory" | number): void => {
    poolItems.value = poolItems.value.filter((item) => item.id !== beat.id);
    scheduledExtra.value = [
        ...scheduledExtra.value,
        target === "backstory"
            ? {...beat, at: "backstory"}
            : {...beat, at: "chapter", chapter: target, chapterTitle: target === 4 ? "家长会与旧账" : `第 ${target} 章`},
    ];
    scheduleMenuId.value = null;
};
</script>

<template>
    <div class="ol-root" :class="{'ol-root--narrow': props.narrow}" data-t48-outline-draft>
        <header class="ol-head">
            <div class="ol-head__inner">
                <div class="ol-head__title-row">
                    <h1 class="ol-title">故事编排</h1>
                    <ViewSwitch
                        size="sm"
                        aria-label="编排视角"
                        :model-value="view"
                        :options="[
                            {value: 'chapter', label: '按章', iconClass: 'i-lucide-list-ordered'},
                            {value: 'line', label: '按剧情线', iconClass: 'i-lucide-git-branch'},
                        ]"
                        @update:model-value="(v) => (view = v as 'chapter' | 'line')"
                    />
                </div>
                <div class="ol-head__tools">
                    <Select
                        size="sm"
                        class="ol-line-select"
                        aria-label="筛选剧情线"
                        :model-value="lineFilter"
                        :options="lineOptions"
                        @update:model-value="(v) => (lineFilter = String(v))"
                    />
                    <Button size="sm" :variant="showPool ? 'secondary' : 'ghost'" @click="showPool = !showPool">
                        <span class="i-lucide-inbox mr-1 size-3.5" aria-hidden="true" />
                        未排章
                        <span class="ol-num ml-1">{{ poolItems.length }}</span>
                    </Button>
                    <Button size="sm" variant="primary">
                        <span class="i-lucide-plus mr-1 size-3.5" aria-hidden="true" />
                        记一笔事件
                    </Button>
                </div>
            </div>
        </header>

        <div class="ol-body" :class="{'ol-body--with-pool': showPool && !props.narrow}">
            <main class="ol-main">
                <!-- 按章视图 -->
                <template v-if="view === 'chapter'">
                    <section class="ol-section">
                        <div class="ol-sec-head">
                            <button type="button" class="ol-sec-toggle" :aria-expanded="backstoryOpen" @click="backstoryOpen = !backstoryOpen">
                                <span class="size-3.5" :class="backstoryOpen ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'" aria-hidden="true" />
                                <span class="ol-sec-title">前史</span>
                                <span class="ol-sec-count ol-num">{{ backstoryBeats.length }}</span>
                            </button>
                            <Button size="sm" variant="ghost">+ 补前史</Button>
                        </div>
                        <ol v-if="backstoryOpen" class="ol-list">
                            <li v-for="beat in backstoryBeats" :key="beat.id" class="ol-beat">
                                <span class="ol-beat__status" :data-status="beat.status" :title="beat.status === 'written' ? '已定前史' : '待定前史'" />
                                <div class="ol-beat__main">
                                    <span class="ol-beat__summary">{{ beat.summary }}</span>
                                    <span class="ol-beat__actors">{{ beat.actors.join("、") }}</span>
                                </div>
                                <span class="ol-beat__line">
                                    <span class="ol-dot" :class="{'ol-dot--main': isMainLine(beat.lines[0]!)}" />
                                    <span class="ol-beat__line-name">{{ beat.lines[0] }}</span>
                                    <span v-if="beat.lines.length > 1" class="ol-beat__line-more ol-num">+{{ beat.lines.length - 1 }}</span>
                                </span>
                                <span class="ol-beat__actions">
                                    <button type="button" class="ol-row-btn" aria-label="更多操作">···</button>
                                </span>
                            </li>
                        </ol>
                    </section>

                    <template v-for="(sec, idx) in chapterSections" :key="sec.chapter">
                        <div v-if="sec.chapter > WRITTEN_THROUGH && (idx === 0 || chapterSections[idx - 1]!.chapter <= WRITTEN_THROUGH)" class="ol-written-cut" role="separator">
                            <span>已写至第 {{ WRITTEN_THROUGH }} 章 · 以下为计划</span>
                        </div>

                        <section class="ol-section">
                            <div class="ol-sec-head">
                                <div class="ol-sec-heading">
                                    <span class="ol-sec-title ol-num">第 {{ sec.chapter }} 章</span>
                                    <span v-if="sec.title" class="ol-sec-sub">{{ sec.title }}</span>
                                    <span v-if="sec.planned" class="ol-sec-flag">计划</span>
                                </div>
                                <Button size="sm" variant="ghost">+ 记事件</Button>
                            </div>
                            <ol class="ol-list">
                                <li v-for="beat in sec.beats" :key="beat.id" class="ol-beat">
                                    <span class="ol-beat__status" :data-status="beat.status" :title="beat.status === 'written' ? '已写' : '计划'" />
                                    <div class="ol-beat__main">
                                        <span class="ol-beat__summary" :class="{'ol-beat__summary--planned': beat.status === 'planned'}">{{ beat.summary }}</span>
                                        <span class="ol-beat__actors">{{ beat.actors.join("、") }}</span>
                                    </div>
                                    <span class="ol-beat__line">
                                        <span class="ol-dot" :class="{'ol-dot--main': isMainLine(beat.lines[0]!)}" />
                                        <span class="ol-beat__line-name">{{ beat.lines[0] }}</span>
                                        <span v-if="beat.lines.length > 1" class="ol-beat__line-more ol-num">+{{ beat.lines.length - 1 }}</span>
                                    </span>
                                    <span class="ol-beat__actions">
                                        <button type="button" class="ol-row-btn" aria-label="更多操作">···</button>
                                    </span>
                                </li>
                            </ol>
                        </section>
                    </template>
                </template>

                <!-- 按剧情线视图（纵向分组 + 跨度折断行） -->
                <template v-else>
                    <section v-for="group in lineGroups" :key="group.line.id" class="ol-section">
                        <div class="ol-sec-head">
                            <div class="ol-sec-heading">
                                <span class="ol-dot" :class="{'ol-dot--main': group.line.tier === 'main'}" />
                                <span class="ol-sec-title">{{ group.line.name }}</span>
                                <span class="ol-sec-flag">{{ group.line.tier === "main" ? "主线" : "支线" }}</span>
                            </div>
                            <div class="ol-line-meta ol-num">
                                <span>{{ group.line.span }}</span>
                                <span>·</span>
                                <span>共 {{ group.beats.length }} 场</span>
                                <template v-if="group.line.silentChapters">
                                    <span>·</span>
                                    <span class="ol-warn">跨度停 {{ group.line.silentChapters }} 章</span>
                                </template>
                            </div>
                        </div>
                        <ol class="ol-list">
                            <template v-for="(beat, idx) in group.beats" :key="beat.id">
                                <li v-if="gapBetween(group.beats[idx - 1], beat) !== null" class="ol-gap-row">
                                    <span class="ol-gap-line" />
                                    <span class="ol-gap-text ol-num">间隔 {{ gapBetween(group.beats[idx - 1], beat) }} 章（第 {{ (group.beats[idx - 1]?.chapter ?? 0) + 1 }}–{{ (beat.chapter ?? 0) - 1 }} 章由其他线推进）</span>
                                    <span class="ol-gap-line" />
                                </li>
                                <li class="ol-beat">
                                    <span class="ol-beat__status" :data-status="beat.status" />
                                    <span class="ol-beat__where ol-num">{{ beat.at === "backstory" ? "前史" : `第 ${beat.chapter} 章` }}</span>
                                    <div class="ol-beat__main">
                                        <span class="ol-beat__summary" :class="{'ol-beat__summary--planned': beat.status === 'planned'}">{{ beat.summary }}</span>
                                        <span class="ol-beat__actors">{{ beat.actors.join("、") }}</span>
                                    </div>
                                    <span class="ol-beat__actions">
                                        <button type="button" class="ol-row-btn" aria-label="更多操作">···</button>
                                    </span>
                                </li>
                            </template>
                        </ol>
                    </section>
                </template>
            </main>

            <!-- 未排章灵感池（按需滑出） -->
            <aside v-if="showPool" class="ol-pool" aria-label="未排章灵感池">
                <div class="ol-pool__head">
                    <span class="ol-pool__title">未排章 <span class="ol-num">{{ poolItems.length }}</span></span>
                    <Button size="sm" variant="ghost">+ 记灵感</Button>
                </div>
                <ul class="ol-pool__list">
                    <li v-for="item in poolItems" :key="item.id" class="ol-pool__item">
                        <div class="ol-pool__summary">{{ item.summary }}</div>
                        <div class="ol-pool__foot">
                            <span class="ol-pool__line">
                                <span class="ol-dot" :class="{'ol-dot--main': isMainLine(item.lines[0]!)}" />
                                {{ item.lines[0] }}
                            </span>
                            <div class="ol-pool__schedule">
                                <button type="button" class="ol-schedule-btn" @click="scheduleMenuId = scheduleMenuId === item.id ? null : item.id">
                                    排入…
                                </button>
                                <div v-if="scheduleMenuId === item.id" class="ol-schedule-pop nb-ui-popover-surface nb-ui-menu-surface">
                                    <button type="button" class="nb-ui-menu-item" @click="scheduleTo(item, 'backstory')">排入前史</button>
                                    <button type="button" class="nb-ui-menu-item" @click="scheduleTo(item, 4)">排入第 4 章</button>
                                    <button type="button" class="nb-ui-menu-item" @click="scheduleTo(item, 5)">排入第 5 章</button>
                                </div>
                            </div>
                        </div>
                    </li>
                </ul>
            </aside>
        </div>
    </div>
</template>

<style scoped>
.ol-root {
    width: 100%;
    min-height: 540px;
    background: var(--bg-panel);
    color: var(--text-main);
    font-family: var(--font-ui);
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-panel);
    overflow: hidden;
}
.ol-root--narrow {
    width: 390px;
}
.ol-head {
    border-bottom: var(--border-w) solid var(--divider);
    background: var(--panel-surface);
    padding: var(--space-4) var(--space-6);
}
.ol-root--narrow .ol-head {
    padding: var(--space-3) var(--space-4);
}
.ol-head__inner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    max-width: 1080px;
    margin: 0 auto;
}
.ol-head__title-row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
}
.ol-title {
    margin: 0;
    font-size: var(--text-xl);
    font-weight: 600;
    color: var(--text-main);
}
.ol-head__tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
}
.ol-line-select {
    width: 172px;
}
.ol-root--narrow .ol-line-select {
    width: 150px;
}
.ol-body {
    display: flex;
    align-items: stretch;
    max-width: 1080px;
    margin: 0 auto;
}
.ol-main {
    flex: 1;
    min-width: 0;
    max-width: 820px;
    margin: 0 auto;
    padding: var(--space-5) var(--space-6) var(--space-7);
}
.ol-body--with-pool .ol-main {
    margin: 0;
    max-width: none;
}
.ol-root--narrow .ol-main {
    padding: var(--space-3) var(--space-4) var(--space-5);
}
.ol-section + .ol-section {
    margin-top: var(--space-6);
}
.ol-sec-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    margin-bottom: var(--space-2);
}
.ol-sec-toggle,
.ol-sec-heading {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    border: 0;
    padding: 0;
    background: transparent;
    color: var(--text-main);
}
.ol-sec-toggle {
    cursor: pointer;
}
.ol-sec-title {
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--text-main);
}
.ol-sec-sub {
    font-size: var(--text-sm);
    color: var(--text-secondary);
}
.ol-sec-count,
.ol-sec-flag {
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.ol-line-meta {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.ol-warn {
    color: var(--status-warning);
}
.ol-written-cut {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    margin: var(--space-6) 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.ol-written-cut::before,
.ol-written-cut::after {
    content: "";
    flex: 1;
    height: var(--border-w);
    background: var(--divider);
}
.ol-list {
    list-style: none;
    margin: 0;
    padding: 0;
    border-top: var(--border-w) solid var(--divider);
}
.ol-beat {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: 40px;
    padding: var(--space-2) 0;
    border-bottom: var(--border-w) solid var(--divider);
    font-size: var(--text-sm);
}
.ol-root--narrow .ol-beat {
    display: grid;
    grid-template-columns: 14px minmax(0, 1fr) 24px;
    grid-template-rows: auto auto;
    column-gap: var(--space-2);
    row-gap: 2px;
    align-items: center;
}
.ol-beat__status {
    width: 8px;
    height: 8px;
    border-radius: var(--radius-pill);
    flex-shrink: 0;
    background: var(--text-main);
}
.ol-beat__status[data-status="planned"] {
    background: transparent;
    border: 1.5px dashed var(--text-secondary);
}
.ol-beat__where {
    width: 56px;
    flex-shrink: 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.ol-beat__main {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
}
.ol-root--narrow .ol-beat__main {
    grid-column: 2;
    flex-direction: column;
    align-items: stretch;
    gap: 2px;
}
.ol-beat__summary {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-main);
}
.ol-beat__summary--planned {
    color: var(--text-secondary);
}
.ol-beat__actors {
    flex-shrink: 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.ol-beat__line {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    width: 116px;
    flex-shrink: 0;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}
.ol-root--narrow .ol-beat__line {
    grid-column: 2;
    grid-row: 2;
    width: auto;
}
.ol-beat__line-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.ol-beat__line-more {
    color: var(--text-muted);
}
.ol-dot {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    flex-shrink: 0;
    background: var(--text-muted);
}
.ol-dot--main {
    background: var(--accent-main);
}
.ol-beat__actions {
    width: 28px;
    flex-shrink: 0;
    display: flex;
    justify-content: flex-end;
}
.ol-root--narrow .ol-beat__actions {
    grid-column: 3;
    grid-row: 1;
}
.ol-row-btn {
    border: 0;
    background: transparent;
    color: var(--text-muted);
    font-size: var(--text-xs);
    width: 24px;
    height: 24px;
    border-radius: var(--radius-control);
    cursor: pointer;
    opacity: 0.45;
}
.ol-beat:hover .ol-row-btn {
    opacity: 1;
    background: var(--overlay-item-active);
    color: var(--text-main);
}
.ol-gap-row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-2) 0;
    border-bottom: var(--border-w) solid var(--divider);
}
.ol-gap-line {
    flex: 1;
    border-top: var(--border-w) dashed var(--divider);
}
.ol-gap-text {
    font-size: var(--text-xs);
    color: var(--text-muted);
    white-space: nowrap;
}
.ol-pool {
    width: 272px;
    flex-shrink: 0;
    border-left: var(--border-w) solid var(--divider);
    background: var(--bg-sidebar);
    padding: var(--space-4);
}
.ol-pool__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: var(--space-3);
}
.ol-pool__title {
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--text-main);
}
.ol-pool__list {
    list-style: none;
    margin: 0;
    padding: 0;
    border-top: var(--border-w) solid var(--divider);
}
.ol-pool__item {
    padding: var(--space-2) 0;
    border-bottom: var(--border-w) solid var(--divider);
}
.ol-pool__summary {
    font-size: var(--text-sm);
    color: var(--text-main);
    line-height: 1.5;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
}
.ol-pool__foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: var(--space-1);
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.ol-pool__line {
    display: inline-flex;
    align-items: center;
    gap: 6px;
}
.ol-pool__schedule {
    position: relative;
}
.ol-schedule-btn {
    border: 0;
    padding: 2px 6px;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--accent-main);
    font-size: var(--text-xs);
    cursor: pointer;
}
.ol-schedule-btn:hover {
    background: var(--overlay-item-active);
}
.ol-schedule-pop {
    position: absolute;
    right: 0;
    top: calc(100% + 4px);
    z-index: 20;
    min-width: 112px;
    display: flex;
    flex-direction: column;
}
.ol-num {
    font-variant-numeric: tabular-nums;
}
</style>
