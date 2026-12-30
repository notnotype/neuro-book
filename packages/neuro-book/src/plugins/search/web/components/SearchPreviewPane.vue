<script setup lang="ts">
/**
 * 右栏书页式三段语境预览与安全替换行内红绿校勘 Diff（同名 .md）：
 * - 正文命中：展示卷章面包屑、章名、字数与自然段数、前后相邻自然段与聚焦命中段（零左侧粗色条），支持「跳入正文 ↵」与单处豁免/替换；
 * - 设定条目与剧情拍点：展示楷体引文与状态徽章及直达设定卡/剧情视图入口；
 * - 窄屏下在顶部呈现「← 返回检索列表」导航栏。
 */
import {computed} from "vue";

import type {
    ChapterDistributionSlot,
    ReplaceEditPreview,
    SearchHit,
    SearchHitContext,
    SearchOpenTarget,
} from "../../shared/contracts";
import {buildTextSegments, markRelatedTerms} from "../search-model";
import {useSearchText} from "../text";

defineOptions({name: "SearchPreviewPane"});

const props = withDefaults(defineProps<{
    hit: SearchHit | null;
    hitIndex: number;
    totalHits: number;
    context: SearchHitContext | null;
    contextLoading: boolean;
    chapterSlot: ChapterDistributionSlot | null;
    replaceMode: boolean;
    replacement: string;
    plannedEdit: ReplaceEditPreview | null;
    exempted: boolean;
    executingReplace: boolean;
    /** 与当前查找同指一个设定的称呼；在前后段与命中段里弱标出来，不参与步进与替换。 */
    relatedTerms?: ReadonlyArray<string>;
    narrowBackVisible?: boolean;
}>(), {
    relatedTerms: () => [],
    narrowBackVisible: false,
});

const emit = defineEmits<{
    (event: "step", delta: 1 | -1): void;
    (event: "open-target", target: SearchOpenTarget): void;
    (event: "toggle-exempt", hit: SearchHit): void;
    (event: "replace-single", hit: SearchHit): void;
    (event: "back"): void;
}>();

const text = useSearchText();

const chapterMeta = computed(() => (props.hit?.meta.kind === "chapter" ? props.hit.meta : null));
const canonMeta = computed(() => (props.hit?.meta.kind === "canon-entry" ? props.hit.meta : null));
const plotMeta = computed(() => (props.hit?.meta.kind === "plot-beat" ? props.hit.meta : null));

const chapterHeading = computed(() => {
    const meta = chapterMeta.value;
    if (meta === null) return props.hit?.title ?? "";
    if (meta.inBinder && meta.chapterNumber !== undefined) {
        const padded = String(meta.chapterNumber).padStart(2, "0");
        return `${text("ui.chapterNumber", {num: padded})}\u3000${meta.chapterTitle}`;
    }
    return meta.chapterTitle;
});

const chapterInfoText = computed(() => {
    const slot = props.chapterSlot;
    if (slot === null) return "";
    if (slot.wordCount !== undefined && slot.paragraphCount !== undefined && slot.paragraphCount > 0) {
        return text("ui.chapterMeta", {
            words: slot.wordCount.toLocaleString(),
            paragraphs: slot.paragraphCount,
        });
    }
    if (slot.paragraphCount !== undefined && slot.paragraphCount > 0) {
        return text("ui.chapterMetaParagraphsOnly", {paragraphs: slot.paragraphCount});
    }
    return "";
});

const effectiveReplacement = computed(() => props.plannedEdit?.afterText ?? props.replacement);

const showInlineDiff = computed(
    () => props.replaceMode && props.hit !== null && props.hit.replaceable && !props.exempted,
);

const focusParagraphText = computed(() => {
    if (props.context !== null) return props.context.currentParagraph;
    return props.hit?.snippet ?? "";
});

const focusParagraphRanges = computed(() => {
    if (props.context !== null) return props.context.matchRanges;
    return props.hit?.matchRanges ?? [];
});

const focusSegments = computed(() =>
    markRelatedTerms(
        buildTextSegments(
            focusParagraphText.value,
            focusParagraphRanges.value,
            showInlineDiff.value ? {active: true, replacement: effectiveReplacement.value} : undefined,
        ),
        props.relatedTerms,
    ),
);

const neighborSegments = (paragraph: string) =>
    markRelatedTerms([{kind: "plain", text: paragraph}], props.relatedTerms);
const beforeSegments = computed(() => neighborSegments(props.context?.beforeParagraph ?? ""));
const afterSegments = computed(() => neighborSegments(props.context?.afterParagraph ?? ""));

const quoteBadgeLabel = computed(() => {
    const qk = chapterMeta.value?.quoteKind;
    if (qk === "inside-quotes") return text("ui.focusQuoteInside");
    if (qk === "outside-quotes") return text("ui.focusQuoteOutside");
    return null;
});

const primaryActionLabel = computed(() => {
    if (props.hit === null) return "";
    if (props.hit.meta.kind === "canon-entry") return text("ui.openEntry");
    if (props.hit.meta.kind === "plot-beat") return text("ui.openBeat");
    return text("ui.jumpToProse");
});

const snippetSegments = computed(() =>
    props.hit === null ? [] : buildTextSegments(props.hit.snippet, props.hit.matchRanges),
);
</script>

<template>
    <div class="search-preview" data-search-preview>
        <div v-if="narrowBackVisible" class="search-preview__narrow-bar">
            <button
                type="button"
                class="search-preview__back-btn nb-ui-focus-ring"
                data-search-narrow-back
                @click="emit('back')"
            >
                <span class="i-lucide-arrow-left h-3.5 w-3.5" aria-hidden="true" />
                <span>{{ text("ui.backToList") }}</span>
            </button>
            <span v-if="totalHits > 0" class="search-preview__counter tabular-nums">
                {{ hitIndex + 1 }} / {{ totalHits }}
            </span>
        </div>

        <template v-if="hit !== null">
            <div class="search-preview__topbar">
                <div class="search-preview__breadcrumb">
                    <template v-if="chapterMeta !== null">
                        <span v-if="chapterMeta.groupPath.length > 0" class="search-preview__bc-part">
                            {{ chapterMeta.groupPath.join(" · ") }}
                        </span>
                        <span v-if="chapterMeta.groupPath.length > 0" aria-hidden="true">/</span>
                        <span class="search-preview__bc-chap">{{ hit.title }}</span>
                        <span aria-hidden="true">/</span>
                        <span class="search-preview__bc-part tabular-nums">
                            {{ text("ui.paragraphNumber", {num: chapterMeta.blockIndex + 1}) }}
                        </span>
                    </template>
                    <template v-else>
                        <span class="search-preview__bc-chap">{{ hit.title }}</span>
                        <span v-if="hit.subtitle" class="search-preview__bc-part">{{ hit.subtitle }}</span>
                    </template>
                </div>

                <div class="search-preview__actions">
                    <span v-if="totalHits > 0" class="search-preview__counter search-preview__counter--desktop tabular-nums" data-search-hit-counter>
                        {{ hitIndex + 1 }} / {{ totalHits }}
                    </span>
                    <button
                        type="button"
                        class="search-preview__step-btn nb-ui-focus-ring"
                        :aria-label="text('ui.prevHit')"
                        :title="text('ui.prevHit')"
                        :disabled="totalHits <= 1"
                        data-search-prev-hit
                        @click="emit('step', -1)"
                    >
                        <span class="i-lucide-chevron-up h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                        type="button"
                        class="search-preview__step-btn nb-ui-focus-ring"
                        :aria-label="text('ui.nextHit')"
                        :title="text('ui.nextHit')"
                        :disabled="totalHits <= 1"
                        data-search-next-hit
                        @click="emit('step', 1)"
                    >
                        <span class="i-lucide-chevron-down h-3.5 w-3.5" aria-hidden="true" />
                    </button>

                    <template v-if="replaceMode && hit.replaceable">
                        <button
                            type="button"
                            class="search-preview__ghost-btn nb-ui-focus-ring"
                            data-search-toggle-exempt
                            @click="emit('toggle-exempt', hit)"
                        >
                            {{ exempted ? text("ui.restoreHit") : text("ui.exemptHit") }}
                        </button>
                        <button
                            type="button"
                            class="search-preview__ghost-btn nb-ui-focus-ring"
                            :disabled="executingReplace || exempted"
                            data-search-replace-single
                            @click="emit('replace-single', hit)"
                        >
                            {{ text("ui.replaceOnlyHit") }}
                        </button>
                    </template>

                    <button
                        type="button"
                        class="search-preview__jump-btn nb-ui-focus-ring"
                        data-search-jump-target
                        @click="emit('open-target', hit.target)"
                    >
                        <span>{{ primaryActionLabel }}</span>
                        <span class="i-lucide-corner-down-left h-3 w-3" aria-hidden="true" />
                    </button>
                </div>
            </div>

            <div class="search-preview__scroll nb-ui-scrollbar-thin">
                <!-- 正文卷章：书页式三段上下文预览 -->
                <article v-if="chapterMeta !== null" class="search-preview__folio" data-search-preview-chapter>
                    <header class="search-preview__heading">
                        <h3 class="search-preview__chap-title select-text">{{ chapterHeading }}</h3>
                        <span v-if="chapterInfoText.length > 0" class="search-preview__chap-info tabular-nums">
                            {{ chapterInfoText }}
                        </span>
                    </header>

                    <div v-if="contextLoading && context === null" class="search-preview__loading" role="status">
                        <span class="i-lucide-loader-2 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        <span>{{ text("ui.loadingContext") }}</span>
                    </div>

                    <p
                        v-if="context?.beforeParagraph"
                        class="search-preview__neighbor select-text"
                        data-search-context-before
                    >
                        <template v-for="(seg, idx) in beforeSegments" :key="idx">
                            <mark v-if="seg.kind === 'related'" class="search-preview__related">{{ seg.text }}</mark>
                            <template v-else>{{ seg.text }}</template>
                        </template>
                    </p>

                    <div
                        class="search-preview__focus-box"
                        :class="{'search-preview__focus-box--exempted': replaceMode && exempted}"
                        data-search-context-focus
                    >
                        <div class="search-preview__focus-head">
                            <span class="tabular-nums">
                                {{ text("ui.focusParaHeading", {num: chapterMeta.blockIndex + 1}) }}
                            </span>
                            <span v-if="showInlineDiff" class="search-preview__focus-badge search-preview__focus-badge--diff">
                                {{ text("ui.focusDiffLegend") }}
                            </span>
                            <span v-else-if="replaceMode && exempted" class="search-preview__focus-badge">
                                {{ text("ui.focusExemptedLegend") }}
                            </span>
                            <span
                                v-else-if="quoteBadgeLabel !== null"
                                class="search-preview__focus-badge search-preview__focus-badge--accent"
                            >
                                {{ quoteBadgeLabel }}
                            </span>
                        </div>

                        <p class="search-preview__focus-text select-text">
                            <template v-for="(seg, idx) in focusSegments" :key="idx">
                                <mark v-if="seg.kind === 'mark'" class="search-preview__mark">{{ seg.text }}</mark>
                                <mark v-else-if="seg.kind === 'related'" class="search-preview__related">{{ seg.text }}</mark>
                                <del v-else-if="seg.kind === 'del'" class="search-preview__diff-del">{{ seg.text }}</del>
                                <ins v-else-if="seg.kind === 'ins'" class="search-preview__diff-ins">{{ seg.text }}</ins>
                                <template v-else>{{ seg.text }}</template>
                            </template>
                        </p>
                    </div>

                    <p
                        v-if="context?.afterParagraph"
                        class="search-preview__neighbor select-text"
                        data-search-context-after
                    >
                        <template v-for="(seg, idx) in afterSegments" :key="idx">
                            <mark v-if="seg.kind === 'related'" class="search-preview__related">{{ seg.text }}</mark>
                            <template v-else>{{ seg.text }}</template>
                        </template>
                    </p>

                    <p v-if="context?.truncated" class="search-preview__truncated">
                        {{ text("ui.contextTruncated") }}
                    </p>
                </article>

                <!-- 设定条目详情预览 -->
                <article v-else-if="canonMeta !== null" class="search-preview__special" data-search-preview-canon>
                    <header class="search-preview__heading">
                        <h3 class="search-preview__chap-title select-text">{{ canonMeta.entryName }}</h3>
                        <span class="search-preview__chap-info">
                            {{ canonMeta.appeared ? text("ui.entityAppeared") : text("ui.entityUnappeared") }}
                        </span>
                    </header>

                    <p v-if="canonMeta.summary" class="search-preview__epigraph select-text">
                        {{ canonMeta.summary }}
                    </p>

                    <div class="search-preview__snippet-card select-text">
                        <template v-for="(seg, idx) in snippetSegments" :key="idx">
                            <mark v-if="seg.kind === 'mark'" class="search-preview__mark">{{ seg.text }}</mark>
                            <template v-else>{{ seg.text }}</template>
                        </template>
                    </div>

                    <div v-if="canonMeta.aliases.length > 0" class="search-preview__chips">
                        <span v-for="alias in canonMeta.aliases" :key="alias" class="search-preview__pill select-text">
                            {{ alias }}
                        </span>
                    </div>
                </article>

                <!-- 剧情拍点与伏笔预览 -->
                <article v-else-if="plotMeta !== null" class="search-preview__special" data-search-preview-plot>
                    <header class="search-preview__heading">
                        <h3 class="search-preview__chap-title select-text">{{ hit.title }}</h3>
                    </header>

                    <div v-if="plotMeta.badges.length > 0" class="search-preview__chips">
                        <span v-for="badge in plotMeta.badges" :key="badge" class="search-preview__pill">
                            {{ badge }}
                        </span>
                    </div>

                    <blockquote class="search-preview__epigraph select-text">
                        <template v-for="(seg, idx) in snippetSegments" :key="idx">
                            <mark v-if="seg.kind === 'mark'" class="search-preview__mark">{{ seg.text }}</mark>
                            <template v-else>{{ seg.text }}</template>
                        </template>
                    </blockquote>
                </article>

                <!-- 第三方扩展域预览 -->
                <article v-else class="search-preview__special">
                    <header class="search-preview__heading">
                        <h3 class="search-preview__chap-title select-text">{{ hit.title }}</h3>
                    </header>
                    <div class="search-preview__snippet-card select-text">
                        <template v-for="(seg, idx) in snippetSegments" :key="idx">
                            <mark v-if="seg.kind === 'mark'" class="search-preview__mark">{{ seg.text }}</mark>
                            <template v-else>{{ seg.text }}</template>
                        </template>
                    </div>
                </article>
            </div>
        </template>

        <div v-else class="search-preview__empty">
            <p class="search-preview__empty-text">{{ text("ui.idleHint") }}</p>
        </div>
    </div>
</template>

<style scoped>
.search-preview {
    display: flex;
    flex-direction: column;
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
    background: var(--bg-panel);
    user-select: none;
}

.search-preview__narrow-bar {
    display: none;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    padding: 8px 14px;
    border-bottom: var(--border-w) solid var(--divider);
    background: var(--bg-sidebar);
}

.search-preview__back-btn {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3);
    height: 30px;
    padding: 0 10px;
    border-radius: var(--radius-button-md);
    border: var(--border-w) solid var(--border-color);
    background: var(--bg-panel);
    color: var(--text-main);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.search-preview__back-btn:hover {
    background: var(--bg-hover);
}

.search-preview__topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    min-height: 44px;
    padding: 6px 20px;
    border-bottom: var(--border-w) solid var(--divider);
}

.search-preview__breadcrumb {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    white-space: nowrap;
}

.search-preview__bc-part {
    flex-shrink: 0;
    color: var(--text-muted);
}

.search-preview__bc-chap {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    font-family: var(--font-display);
    font-weight: var(--weight-normal);
    color: var(--text-main);
}

.search-preview__actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
}

.search-preview__counter {
    margin-inline-end: 4px;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.search-preview__step-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border-radius: var(--radius-button-md);
    border: var(--border-w) solid color-mix(in srgb, var(--text-main) 12%, transparent);
    background: var(--bg-sidebar);
    color: var(--text-secondary);
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}

.search-preview__step-btn:hover:not(:disabled) {
    background: var(--bg-hover);
    color: var(--text-main);
}

.search-preview__step-btn:disabled {
    opacity: 0.42;
    cursor: default;
}

.search-preview__ghost-btn {
    display: inline-flex;
    align-items: center;
    height: 28px;
    padding: 0 10px;
    border-radius: var(--radius-button-md);
    border: var(--border-w) solid color-mix(in srgb, var(--text-main) 12%, transparent);
    background: var(--bg-sidebar);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    white-space: nowrap;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}

.search-preview__ghost-btn:hover:not(:disabled) {
    background: var(--bg-hover);
    color: var(--text-main);
}

.search-preview__ghost-btn:disabled {
    opacity: 0.45;
    cursor: default;
}

.search-preview__jump-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 28px;
    padding: 0 12px;
    border-radius: var(--radius-button-md);
    border: var(--border-w) solid color-mix(in srgb, var(--accent-main) 32%, transparent);
    background: var(--accent-bg);
    color: var(--accent-text);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.search-preview__jump-btn:hover {
    background: color-mix(in srgb, var(--accent-main) 20%, transparent);
}

.search-preview__scroll {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    padding: 18px 26px 28px;
}

.search-preview__folio,
.search-preview__special {
    display: flex;
    flex-direction: column;
    gap: 12px;
    max-width: 34em;
    margin: 0 auto;
}

.search-preview__heading {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-5);
    padding-bottom: 10px;
    border-bottom: var(--border-w) solid var(--page-rule, var(--divider));
}

.search-preview__chap-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-weight: var(--weight-normal);
    line-height: var(--leading-tight);
    color: var(--text-main);
}

.search-preview__chap-info {
    flex-shrink: 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
    white-space: nowrap;
}

.search-preview__loading {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3);
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.search-preview__neighbor {
    margin: 0;
    padding: 6px 14px;
    font-family: var(--font-display);
    font-size: 16.5px;
    line-height: 1.92;
    color: var(--text-secondary);
    opacity: 0.82;
    text-indent: 2em;
    white-space: pre-wrap;
    word-break: break-word;
}

/* 聚焦命中段：温润宣纸底衬 + 四周细框 + 顶部书眉角标，严禁左边框装饰色条 */
.search-preview__focus-box {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 12px 16px 14px;
    border-radius: var(--radius-panel);
    background: color-mix(in srgb, var(--search-gold, var(--status-warning)) 7%, var(--bg-panel));
    border: var(--border-w) solid color-mix(in srgb, var(--search-gold, var(--status-warning)) 38%, var(--border-color));
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        opacity var(--motion-fast) var(--ease-layout);
}

.search-preview__focus-box--exempted {
    background: var(--bg-sidebar);
    border-color: var(--border-color);
    opacity: 0.72;
}

.search-preview__focus-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    flex-wrap: wrap;
    font-family: var(--font-ui);
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.search-preview__focus-badge {
    display: inline-flex;
    align-items: center;
    height: 20px;
    padding: 0 7px;
    border-radius: var(--radius-tag);
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-secondary);
    font-weight: var(--weight-medium);
}

.search-preview__focus-badge--accent {
    background: var(--accent-bg);
    color: var(--accent-text);
}

.search-preview__focus-badge--diff {
    background: var(--status-success-bg);
    color: var(--status-success);
}

.search-preview__focus-text {
    margin: 0;
    font-family: var(--font-display);
    font-size: 17px;
    line-height: 1.95;
    color: var(--text-main);
    text-indent: 2em;
    white-space: pre-wrap;
    word-break: break-word;
}

/* 雌黄命中标亮与行内红绿校勘 Diff（兼备删除线与下划线，不只靠颜色区分） */
.search-preview__mark {
    padding: 0 2px;
    border-radius: var(--radius-inline);
    background: color-mix(in srgb, var(--search-gold, var(--status-warning)) 42%, transparent);
    box-shadow: inset 0 -1.5px 0 var(--search-gold, var(--status-warning));
    color: inherit;
}

/* 同一设定的其他称呼：同色、更浅、不带底线，让当前命中仍是段里最重的一处。 */
.search-preview__related {
    padding: 0 2px;
    border-radius: var(--radius-inline);
    background: color-mix(in srgb, var(--search-gold, var(--status-warning)) 20%, transparent);
    color: inherit;
}

.search-preview__diff-del {
    padding: 0 3px;
    border-radius: var(--radius-inline);
    background: var(--diff-del-bg);
    color: var(--status-danger);
    text-decoration: line-through;
}

.search-preview__diff-ins {
    margin-inline-start: 2px;
    padding: 0 3px;
    border-radius: var(--radius-inline);
    background: var(--diff-add-bg);
    color: var(--status-success);
    text-decoration: none;
    border-bottom: 1.5px solid color-mix(in srgb, var(--status-success) 56%, transparent);
    font-weight: var(--weight-medium);
}

.search-preview__truncated {
    margin: 4px 0 0;
    font-size: var(--text-2xs);
    color: var(--text-muted);
    text-align: center;
}

.search-preview__epigraph {
    margin: 0;
    padding: 12px 16px;
    border-radius: var(--radius-control);
    background: var(--bg-sidebar);
    font-family: var(--font-emphasis, var(--font-display));
    font-style: normal;
    font-size: 15.5px;
    line-height: 1.85;
    color: var(--text-secondary);
}

.search-preview__snippet-card {
    padding: 12px 16px;
    border-radius: var(--radius-control);
    background: var(--bg-sidebar);
    border: var(--border-w) solid var(--border-color);
    font-family: var(--font-display);
    font-size: 15.5px;
    line-height: 1.85;
    color: var(--text-main);
    white-space: pre-wrap;
    word-break: break-word;
}

.search-preview__chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
}

.search-preview__pill {
    display: inline-flex;
    align-items: center;
    height: 24px;
    padding: 0 9px;
    border-radius: var(--radius-tag);
    background: var(--bg-subtle);
    color: var(--text-secondary);
    font-size: var(--text-xs);
}

.search-preview__empty {
    display: flex;
    align-items: center;
    justify-content: center;
    flex: 1 1 auto;
    padding: var(--space-7);
}

.search-preview__empty-text {
    margin: 0;
    max-width: 30em;
    text-align: center;
    font-size: var(--text-sm);
    color: var(--text-muted);
}

@container search-panel (max-width: 720px) {
    .search-preview__topbar {
        padding: 6px 14px;
        flex-wrap: wrap;
    }

    .search-preview__scroll {
        padding: 14px 16px 24px;
    }
}

@media (prefers-reduced-motion: reduce) {
    .search-preview__back-btn,
    .search-preview__step-btn,
    .search-preview__ghost-btn,
    .search-preview__jump-btn,
    .search-preview__focus-box {
        transition: none;
    }
}
</style>
