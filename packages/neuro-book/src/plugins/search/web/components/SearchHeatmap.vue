<script setup lang="ts">
/**
 * 全书阅读序提及热力分布条（同名 .md）：
 * - 按 `binder.xml` 阅读序与分卷呈现纯整数命中柱；
 * - 右上角展示连续断档提醒（如连续 N 章断档未提），断档与无文件空章均以浅斜纹标识；
 * - 点击章柱直跳对应章命中，点击卷眉按卷过滤/取消过滤。
 */
import {computed} from "vue";

import type {HeatmapAnalysis, HeatmapChapterBar, HeatmapVolumeBand} from "../search-model";
import {useSearchText} from "../text";

defineOptions({name: "SearchHeatmap"});

const props = withDefaults(defineProps<{
    analysis: HeatmapAnalysis;
    activeChapterId: string | null;
    activeScopeGroupPath: ReadonlyArray<string> | null;
    compact?: boolean;
}>(), {
    compact: false,
});

const emit = defineEmits<{
    (event: "jump-chapter", chapterId: string): void;
    (event: "select-volume", groupPath: ReadonlyArray<string> | null): void;
}>();

const text = useSearchText();

const headingText = computed(() => {
    const {hasCappedChapter, matchedChapters, totalBinderHits, volumes} = props.analysis;
    const counts = {matched: matchedChapters, hits: totalBinderHits};
    // 没有分卷的书只有一条无名谱带，不说「跨 N 卷」。
    if (volumes.every((vol) => vol.groupPath.length === 0)) {
        return text(hasCappedChapter ? "ui.heatmapHeadingCapped" : "ui.heatmapHeading", counts);
    }
    return text(hasCappedChapter ? "ui.heatmapHeadingVolumesCapped" : "ui.heatmapHeadingVolumes", {
        ...counts,
        volumes: volumes.filter((vol) => vol.totalHits > 0).length,
    });
});

const gapText = computed(() => {
    const gap = props.analysis.gap;
    if (gap === null) return null;
    if (gap.volumeTitle !== null && gap.volumeTitle.length > 0) {
        return text("ui.heatmapGapNotice", {
            // 卷眉就在正下方写着全名，提醒里只留「 · 」前的卷序。
            volume: `${gap.volumeTitle.split(" · ")[0]!} `,
            start: gap.startChapterNumber,
            end: gap.endChapterNumber,
            count: gap.length,
        });
    }
    return text("ui.heatmapGapNoticeGlobal", {
        start: gap.startChapterNumber,
        end: gap.endChapterNumber,
        count: gap.length,
    });
});

function isVolumeSelected(vol: HeatmapVolumeBand): boolean {
    const scope = props.activeScopeGroupPath;
    if (scope === null || scope.length === 0 || vol.groupPath.length === 0) return false;
    return scope[0] === vol.groupPath[0];
}

function isVolumeFilteredOut(vol: HeatmapVolumeBand): boolean {
    const scope = props.activeScopeGroupPath;
    if (scope === null || scope.length === 0 || vol.groupPath.length === 0) return false;
    return scope[0] !== vol.groupPath[0];
}

function toggleVolume(vol: HeatmapVolumeBand): void {
    if (vol.groupPath.length === 0) return;
    if (isVolumeSelected(vol)) {
        emit("select-volume", null);
    } else {
        emit("select-volume", vol.groupPath);
    }
}

function barAriaLabel(bar: HeatmapChapterBar): string {
    const {slot} = bar;
    if (slot.missingFile) {
        return text("ui.heatmapBarMissing", {number: slot.chapterNumber, title: slot.chapterTitle});
    }
    return text("ui.heatmapBarLabel", {
        number: slot.chapterNumber,
        title: slot.chapterTitle,
        count: slot.capped ? `${String(slot.count)}+` : String(slot.count),
    });
}
</script>

<template>
    <section
        class="search-heatmap"
        :class="{'search-heatmap--compact': compact}"
        data-search-heatmap
    >
        <div class="search-heatmap__meta">
            <div class="search-heatmap__summary">
                <span class="search-heatmap__heading tabular-nums">{{ headingText }}</span>
                <span v-if="analysis.unarrangedHits > 0" class="search-heatmap__unarranged tabular-nums">
                    {{ text("ui.heatmapUnarrangedNote", {count: analysis.unarrangedHits}) }}
                </span>
            </div>
            <span
                v-if="gapText !== null"
                class="search-heatmap__gap tabular-nums"
                data-search-heatmap-gap
            >
                {{ gapText }}
            </span>
        </div>

        <div
            class="search-heatmap__volumes"
            :style="{gridTemplateColumns: `repeat(${Math.min(Math.max(analysis.volumes.length, 1), 4)}, minmax(0, 1fr))`}"
        >
            <div
                v-for="vol in analysis.volumes"
                :key="vol.key"
                class="search-heatmap__vol"
                :class="{'search-heatmap__vol--dim': isVolumeFilteredOut(vol)}"
                :data-search-heatmap-vol="vol.title || 'root'"
            >
                <button
                    type="button"
                    class="search-heatmap__vol-head nb-ui-focus-ring"
                    :class="{'search-heatmap__vol-head--active': isVolumeSelected(vol)}"
                    :disabled="vol.groupPath.length === 0"
                    :aria-pressed="vol.groupPath.length > 0 ? isVolumeSelected(vol) : undefined"
                    @click="toggleVolume(vol)"
                >
                    <span class="search-heatmap__vol-name">
                        {{ vol.title || text("ui.scopeAllVolumes") }}
                        <span class="search-heatmap__vol-range tabular-nums">({{ vol.firstChapterNumber }}–{{ vol.lastChapterNumber }})</span>
                    </span>
                    <span class="search-heatmap__vol-count tabular-nums">
                        {{ text(vol.capped ? "ui.heatmapVolumeHitsCapped" : "ui.heatmapVolumeHits", {count: vol.totalHits}) }}
                    </span>
                </button>

                <div
                    class="search-heatmap__bars"
                    :style="{gridTemplateColumns: `repeat(${vol.chapters.length}, minmax(0, 1fr))`}"
                >
                    <button
                        v-for="bar in vol.chapters"
                        :key="bar.slot.chapterId"
                        type="button"
                        class="search-heatmap__col nb-ui-focus-ring"
                        :class="{
                            'search-heatmap__col--gap': bar.isGap,
                            'search-heatmap__col--missing': bar.slot.missingFile,
                            'search-heatmap__col--active': activeChapterId === bar.slot.chapterId,
                        }"
                        :data-density="bar.density"
                        :data-search-heatmap-chapter="bar.slot.chapterId"
                        :aria-label="barAriaLabel(bar)"
                        :title="barAriaLabel(bar)"
                        @click="emit('jump-chapter', bar.slot.chapterId)"
                    >
                        <span
                            class="search-heatmap__fill"
                            :style="{height: `${bar.heightPct}%`}"
                            aria-hidden="true"
                        />
                    </button>
                </div>
            </div>
        </div>
    </section>
</template>

<style scoped>
.search-heatmap {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: 9px 20px 10px;
    background: var(--bg-sidebar);
    border-bottom: var(--border-w) solid var(--divider);
    user-select: none;
}

.search-heatmap--compact {
    padding: 8px 14px 9px;
}

.search-heatmap__meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    flex-wrap: wrap;
    font-size: var(--text-xs);
}

.search-heatmap__summary {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    flex-wrap: wrap;
    min-width: 0;
}

.search-heatmap__heading {
    color: var(--text-secondary);
    font-weight: var(--weight-medium);
}

.search-heatmap__unarranged {
    color: var(--text-muted);
    font-size: var(--text-2xs);
}

.search-heatmap__gap {
    display: inline-flex;
    align-items: center;
    padding: 2px 8px;
    border-radius: var(--radius-tag);
    background: var(--status-danger-bg);
    color: var(--status-danger);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
    white-space: nowrap;
}

.search-heatmap__volumes {
    display: grid;
    gap: 10px;
}

.search-heatmap__vol {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.search-heatmap__vol--dim {
    opacity: 0.42;
}

.search-heatmap__vol-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-height: 24px;
    padding: 0 4px;
    border: 0;
    border-radius: var(--radius-inline);
    background: transparent;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    text-align: left;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}

.search-heatmap__vol-head:disabled {
    cursor: default;
}

.search-heatmap__vol-head:hover:not(:disabled) {
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-main);
}

.search-heatmap__vol-head--active {
    background: var(--accent-bg);
    color: var(--accent-text);
    font-weight: var(--weight-medium);
}

.search-heatmap__vol-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.search-heatmap__vol-range {
    margin-inline-start: 3px;
    opacity: 0.8;
}

.search-heatmap__vol-count {
    flex-shrink: 0;
}

.search-heatmap__bars {
    display: grid;
    align-items: end;
    gap: 2px;
    height: 26px;
    padding: 3px 4px;
    border-radius: var(--radius-tag);
    background: color-mix(in srgb, var(--bg-panel) 78%, var(--bg-subtle));
    border: var(--border-w) solid color-mix(in srgb, var(--text-main) 8%, transparent);
}

.search-heatmap__col {
    position: relative;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    align-items: center;
    min-width: 0;
    height: 100%;
    padding: 0;
    border: 0;
    border-radius: var(--radius-inline);
    background: transparent;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.search-heatmap__col:hover {
    background: color-mix(in srgb, var(--accent-main) 16%, transparent);
}

/* 连续断档区浅斜纹标示 */
.search-heatmap__col--gap {
    background: repeating-linear-gradient(
        -45deg,
        transparent,
        transparent 2px,
        color-mix(in srgb, var(--status-danger) 12%, transparent) 2px,
        color-mix(in srgb, var(--status-danger) 12%, transparent) 4px
    );
}

/* 无正文文件空章浅斜纹标示 */
.search-heatmap__col--missing:not(.search-heatmap__col--gap) {
    background: repeating-linear-gradient(
        -45deg,
        transparent,
        transparent 2px,
        color-mix(in srgb, var(--text-muted) 12%, transparent) 2px,
        color-mix(in srgb, var(--text-muted) 12%, transparent) 4px
    );
}

.search-heatmap__col--active::after {
    content: "";
    position: absolute;
    top: -2px;
    width: 5px;
    height: 5px;
    border-radius: var(--radius-pill);
    background: var(--status-danger);
}

.search-heatmap__fill {
    width: 100%;
    border-radius: var(--radius-inline);
    background: color-mix(in srgb, var(--text-muted) 22%, transparent);
    transition:
        height var(--motion-base) var(--ease-layout),
        background-color var(--motion-fast) var(--ease-layout);
}

.search-heatmap__col[data-density="low"] .search-heatmap__fill {
    background: color-mix(in srgb, var(--accent-main) 60%, transparent);
}

.search-heatmap__col[data-density="mid"] .search-heatmap__fill {
    background: var(--accent-main);
}

.search-heatmap__col[data-density="high"] .search-heatmap__fill {
    background: var(--status-danger);
}

@container search-panel (max-width: 720px) {
    .search-heatmap {
        padding: 8px 12px 9px;
    }

    .search-heatmap__volumes {
        gap: 8px;
    }
}

/* 侧边分屏约 510px 时三卷仍并排，好按阅读序从左到右看；再窄才折行。 */
@container search-panel (max-width: 460px) {
    .search-heatmap__volumes {
        grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)) !important;
    }
}

@media (prefers-reduced-motion: reduce) {
    .search-heatmap__vol,
    .search-heatmap__vol-head,
    .search-heatmap__col,
    .search-heatmap__fill {
        transition: none;
    }
}
</style>
