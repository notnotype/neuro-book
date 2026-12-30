<script setup lang="ts">
/**
 * 全书查找与安全替换核心工作台视图（同名 .md）：
 * - 居中大浮窗（`mode="modal"`）与侧边分屏对照页（`mode="split"`）共用同一组件与同一 `SearchController`；
 * - 严格遵守 L1 语义令牌与双轴表面模型：内部全部为纯不透明纸墨色阶，零嵌套模糊、零左边框色条、零中文斜体、零 Tab 彩色上边框；
 * - 窄屏（容器宽 `<= 720px`，含 `600px` 与 `390px`）自动收折为「单栏列表 ⇄ 单栏三段语境详情（带返回按钮）」。
 */
import {Button, DropdownMenu, FilterBar} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData, FilterBarOption} from "@notnotype/nb-ui/components";
import {computed, nextTick, onMounted, ref, useId, watch} from "vue";

import {
    SEARCH_DOMAIN_BEATS,
    SEARCH_DOMAIN_CHAPTERS,
    SEARCH_DOMAIN_ENTITIES,
} from "../../shared/contracts";
import type {SearchHit, SearchQuoteMode} from "../../shared/contracts";
import type {SearchController} from "../search-controller";
import {
    buildTextSegments,
    chapterReplaceCheckState,
    findPlannedEdit,
    groupChapterHits,
    isHitSelectedForReplace,
    matchHitAliasAnnotation,
} from "../search-model";
import type {GroupedVolumeBucket, SearchDomainFilter} from "../search-model";
import {useSearchText} from "../text";
import SearchEntityCard from "./SearchEntityCard.vue";
import SearchHeatmap from "./SearchHeatmap.vue";
import SearchPreviewPane from "./SearchPreviewPane.vue";

defineOptions({name: "SearchPanel"});

const props = withDefaults(defineProps<{
    controller: SearchController;
    mode: "modal" | "split";
    focusSeq?: number;
}>(), {
    focusSeq: 0,
});

const emit = defineEmits<{
    (event: "close"): void;
}>();

const text = useSearchText();
const uid = useId();
const replaceDisabledId = `${uid}-replace-disabled`;
const panelRootRef = ref<HTMLElement | null>(null);
const queryInputRef = ref<HTMLInputElement | null>(null);
const replaceInputRef = ref<HTMLInputElement | null>(null);
const impactsExpanded = ref(false);
const narrowDetailOpen = ref(false);

const c = computed(() => props.controller);

function focusQueryInput(): void {
    void nextTick(() => {
        const input = queryInputRef.value;
        if (input === null) return;
        input.focus();
        input.select();
    });
}

onMounted(() => {
    focusQueryInput();
});

watch(() => props.focusSeq, () => {
    narrowDetailOpen.value = false;
    focusQueryInput();
});

watch(() => c.value.replaceMode.value, (enabled) => {
    if (!enabled) {
        impactsExpanded.value = false;
    } else if (c.value.query.value.trim().length > 0) {
        void nextTick(() => replaceInputRef.value?.focus());
    }
});

const domainOptions = computed<FilterBarOption[]>(() => [
    {value: "all", label: text("ui.domainAll"), iconClass: "i-lucide-layout-grid", count: c.value.domainCounts.value.all, testId: "search-domain-all"},
    {value: SEARCH_DOMAIN_CHAPTERS, label: text("ui.domainChapters"), iconClass: "i-lucide-book-open", count: c.value.domainCounts.value.chapters, testId: "search-domain-chapters"},
    {value: SEARCH_DOMAIN_ENTITIES, label: text("ui.domainEntities"), iconClass: "i-lucide-library", count: c.value.domainCounts.value.entities, testId: "search-domain-entities"},
    {value: SEARCH_DOMAIN_BEATS, label: text("ui.domainBeats"), iconClass: "i-lucide-git-branch", count: c.value.domainCounts.value.beats, testId: "search-domain-beats"},
]);

const quoteOptions = computed<FilterBarOption[]>(() => [
    {value: "all", label: text("ui.quoteAll"), iconClass: "i-lucide-align-left", testId: "search-quote-all"},
    {value: "inside-quotes", label: text("ui.quoteInside"), iconClass: "i-lucide-quote", testId: "search-quote-inside"},
    {value: "outside-quotes", label: text("ui.quoteOutside"), iconClass: "i-lucide-book-open-text", testId: "search-quote-outside"},
]);

const matchOptionItems = computed<DropdownMenuItemData[]>(() => [
    {id: "matchCase", label: text("ui.optionMatchCase"), type: "checkbox", checked: c.value.matchCase.value},
    {id: "wholeWord", label: text("ui.optionWholeWord"), type: "checkbox", checked: c.value.wholeWord.value},
    {id: "regex", label: text("ui.optionRegex"), type: "checkbox", checked: c.value.regex.value},
    {id: "strictPunctuation", label: text("ui.optionStrictPunctuation"), type: "checkbox", checked: c.value.strictPunctuation.value},
]);

const activeFlagChips = computed(() => {
    const out: Array<{readonly key: "matchCase" | "wholeWord" | "regex" | "strictPunctuation"; readonly label: string}> = [];
    if (c.value.matchCase.value) out.push({key: "matchCase", label: text("ui.optionMatchCase")});
    if (c.value.wholeWord.value) out.push({key: "wholeWord", label: text("ui.optionWholeWord")});
    if (c.value.regex.value) out.push({key: "regex", label: text("ui.optionRegex")});
    if (c.value.strictPunctuation.value) out.push({key: "strictPunctuation", label: text("ui.optionStrictPunctuation")});
    return out;
});

const volumeMenuItems = computed<DropdownMenuItemData[]>(() => {
    const current = c.value.scopeGroupPath.value;
    const isAll = current === null || current.length === 0;
    return [
        {id: "__all__", label: text("ui.scopeAllVolumes"), type: "checkbox", checked: isAll},
        ...c.value.availableVolumes.value.map((vol, idx) => ({
            id: `vol:${String(idx)}`,
            label: vol.title,
            type: "checkbox" as const,
            checked: !isAll && current[0] === vol.groupPath[0],
        })),
    ];
});

const activeVolumeLabel = computed(() => {
    const current = c.value.scopeGroupPath.value;
    if (current === null || current.length === 0) {
        const count = c.value.availableVolumes.value.length;
        return count > 1 ? text("ui.scopeAllVolumesCount", {count}) : text("ui.scopeAllVolumes");
    }
    return current.join(" · ");
});

/** 预览里弱标的称呼：仍勾选着的本名与别名；没有命中设定时没有。 */
const relatedTerms = computed<ReadonlyArray<string>>(() => {
    const entity = c.value.entityCard.value;
    if (entity === null) return [];
    return [entity.entryName, ...entity.aliases.map((alias) => alias.term)].filter(
        (term) => !c.value.excludedAliases.value.has(term),
    );
});

const hasActiveFilters = computed(
    () =>
        c.value.activeDomain.value !== "all" ||
        c.value.quoteMode.value !== "all" ||
        (c.value.scopeGroupPath.value !== null && c.value.scopeGroupPath.value.length > 0) ||
        c.value.matchCase.value ||
        c.value.wholeWord.value ||
        c.value.regex.value ||
        c.value.strictPunctuation.value ||
        c.value.excludedAliases.value.size > 0,
);

const chapterVolumes = computed<ReadonlyArray<GroupedVolumeBucket>>(() =>
    groupChapterHits(c.value.visibleHits.value),
);

const canonHits = computed(() =>
    c.value.visibleHits.value.filter((h) => h.domain === SEARCH_DOMAIN_ENTITIES),
);

const beatHits = computed(() =>
    c.value.visibleHits.value.filter((h) => h.domain === SEARCH_DOMAIN_BEATS),
);

const otherHits = computed(() =>
    c.value.visibleHits.value.filter(
        (h) => h.domain !== SEARCH_DOMAIN_CHAPTERS && h.domain !== SEARCH_DOMAIN_ENTITIES && h.domain !== SEARCH_DOMAIN_BEATS,
    ),
);

const activeChapterId = computed(() => {
    const hit = c.value.activeHit.value;
    if (hit !== null && hit.meta.kind === "chapter" && hit.meta.chapterId !== undefined) {
        return hit.meta.chapterId;
    }
    return null;
});

const activeChapterSlot = computed(() => {
    const chId = activeChapterId.value;
    if (chId === null || c.value.distribution.value === null) return null;
    return c.value.distribution.value.chapters.find((slot) => slot.chapterId === chId) ?? null;
});

const activeContext = computed(() => {
    const hit = c.value.activeHit.value;
    if (hit === null) return null;
    return c.value.contextsByHitId.value.get(hit.hitId) ?? null;
});

const activePlannedEdit = computed(() => {
    const hit = c.value.activeHit.value;
    const plan = c.value.replacePlan.value;
    if (hit === null || plan === null) return null;
    return findPlannedEdit(plan.chapters, hit);
});

const activeHitExempted = computed(() => {
    const hit = c.value.activeHit.value;
    if (hit === null || !hit.replaceable) return true;
    return !isHitSelectedForReplace(hit, c.value.excludedChapterIds.value, c.value.excludedHitIds.value);
});

const degradedProvidersText = computed(() => {
    const failed = c.value.providerStatuses.value.filter((s) => s.status === "timed-out" || s.status === "failed");
    if (failed.length === 0) return null;
    return text("ui.providerDegraded", {domains: failed.map((s) => s.domain).join(" / ")});
});

const tellingImpactCounts = computed(() => {
    const list = c.value.replacePlan.value?.tellingImpacts ?? [];
    let lost = 0;
    let misbound = 0;
    for (const item of list) {
        if (item.status === "lost") lost += 1;
        else if (item.status === "misbound") misbound += 1;
    }
    return {total: list.length, lost, misbound};
});

const canExecuteReplace = computed(
    () =>
        !c.value.executingReplace.value &&
        !c.value.preparingReplace.value &&
        c.value.replacePlan.value !== null &&
        c.value.activePlanCounts.value.edits > 0,
);

const queryErrorText = computed(() => {
    const code = c.value.errorCode.value;
    if (code === null) return null;
    if (code === "invalid-regex") return text("ui.errorInvalidRegex");
    return text("ui.errorGeneric", {detail: c.value.errorDetail.value || code});
});

const replaceErrorText = computed(() => {
    const code = c.value.replaceErrorCode.value;
    if (code === null) return null;
    switch (code) {
        case "invalid-regex":
            return text("ui.errorInvalidRegex");
        case "history-unavailable":
            return text("ui.errorHistoryUnavailable");
        case "documents-blocked":
            return text("ui.errorDocumentsBlocked");
        case "too-many-edits":
            return text("ui.errorTooManyEdits");
        case "output-too-large":
            return text("ui.errorOutputTooLarge");
        case "preflight-conflict":
            return text("ui.preflightConflict", {count: Math.max(1, c.value.conflictChapters.value.length)});
        default:
            return text("ui.errorGeneric", {detail: c.value.replaceErrorDetail.value || code});
    }
});

function onDomainUpdate(val: unknown): void {
    if (typeof val === "string") {
        c.value.setDomain(val as SearchDomainFilter);
    }
}

function onQuoteUpdate(val: unknown): void {
    if (val === "all" || val === "inside-quotes" || val === "outside-quotes") {
        c.value.setQuoteMode(val as SearchQuoteMode);
    }
}

function onMatchOptionSelect(id: string): void {
    if (id === "matchCase" || id === "wholeWord" || id === "regex" || id === "strictPunctuation") {
        c.value.toggleFlag(id);
    }
}

function onVolumeSelect(id: string): void {
    if (id === "__all__") {
        c.value.setScopeGroupPath(null);
        return;
    }
    if (id.startsWith("vol:")) {
        const idx = Number.parseInt(id.slice(4), 10);
        const found = c.value.availableVolumes.value[idx];
        if (found !== undefined) {
            c.value.setScopeGroupPath(found.groupPath);
        }
    }
}

function hitSelectedForReplace(hit: SearchHit): boolean {
    return isHitSelectedForReplace(hit, c.value.excludedChapterIds.value, c.value.excludedHitIds.value);
}

function chapterCheck(chapterHits: ReadonlyArray<SearchHit>) {
    return chapterReplaceCheckState(chapterHits, c.value.excludedChapterIds.value, c.value.excludedHitIds.value);
}

function volumeChapterIds(vol: GroupedVolumeBucket): ReadonlyArray<string> {
    const ids = new Set<string>();
    for (const ch of vol.chapters) {
        if (ch.chapterId !== null) ids.add(ch.chapterId);
    }
    // 跨分页大书下，一并合并 replacePlan 与全书分布槽位中属于同一卷分组前缀的全部章节 ID。
    if (vol.groupPath.length > 0) {
        const matchesVol = (gp: ReadonlyArray<string>): boolean =>
            gp.length === vol.groupPath.length && gp.every((seg, idx) => seg === vol.groupPath[idx]);
        for (const ch of c.value.replacePlan.value?.chapters ?? []) {
            if (matchesVol(ch.groupPath)) ids.add(ch.chapterId);
        }
        for (const slot of c.value.distribution.value?.chapters ?? []) {
            if (slot.count > 0 && matchesVol(slot.groupPath)) ids.add(slot.chapterId);
        }
    }
    return [...ids];
}

/** 列表分页载入，卷眉写全卷总数，与上方热力谱的同一卷对得上。 */
function volumeHitTotal(vol: GroupedVolumeBucket): number {
    if (vol.unarranged) return vol.totalHits;
    const group = c.value.distribution.value?.groups.find(
        (item) => item.groupPath.length === vol.groupPath.length && item.groupPath.every((seg, idx) => seg === vol.groupPath[idx]),
    );
    return Math.max(vol.totalHits, group?.hitCount ?? 0);
}

/** 已载入的命中全是只读时，计划里仍可能有本章尚未载入的可替换处，两边都没有才停用勾选。 */
function hasPlannedEdits(chapterIds: ReadonlyArray<string>): boolean {
    return c.value.replacePlan.value?.chapters.some((ch) => ch.editCount > 0 && chapterIds.includes(ch.chapterId)) ?? false;
}

function volumeCheck(vol: GroupedVolumeBucket) {
    const allHits = vol.chapters.flatMap((ch) => ch.hits);
    const loadedState = chapterReplaceCheckState(allHits, c.value.excludedChapterIds.value, c.value.excludedHitIds.value);
    const fullIds = volumeChapterIds(vol);
    if (fullIds.length <= vol.chapters.length) return loadedState;

    // 跨分页时把计划或分布中尚未载入列表的同卷章节也纳入整卷勾选计数与三态。
    const loadedIds = new Set(vol.chapters.map((ch) => ch.chapterId).filter((id): id is string => id !== null));
    const planByChapter = new Map((c.value.replacePlan.value?.chapters ?? []).map((ch) => [ch.chapterId, ch]));
    const slotByChapter = new Map((c.value.distribution.value?.chapters ?? []).map((s) => [s.chapterId, s]));
    let extraReplaceable = 0;
    let extraSelected = 0;
    for (const id of fullIds) {
        if (loadedIds.has(id)) continue;
        const count = planByChapter.get(id)?.editCount ?? slotByChapter.get(id)?.count ?? 0;
        if (count <= 0) continue;
        extraReplaceable += count;
        if (!c.value.excludedChapterIds.value.has(id)) extraSelected += count;
    }
    const replaceable = loadedState.replaceable + extraReplaceable;
    const selected = loadedState.selected + extraSelected;
    if (replaceable === 0 || selected === 0) return {state: "unchecked" as const, selected, replaceable};
    if (selected === replaceable) return {state: "checked" as const, selected, replaceable};
    return {state: "indeterminate" as const, selected, replaceable};
}

function isPlotDangerBadge(
    meta: Extract<SearchHit["meta"], {kind: "plot-beat"}>,
    badgeIndex: number,
    totalShown: number,
): boolean {
    const dangerTailCount =
        (meta.longSilenceChapters !== undefined && meta.longSilenceChapters > 0 ? 1 : 0) +
        (meta.payoffUnplanned === true ? 1 : 0);
    if (dangerTailCount > 0 && badgeIndex >= totalShown - dangerTailCount) return true;
    // `dropped` 位于基础阶段徽章之后（索引 1）。
    if (meta.dropped === true && badgeIndex === 1) return true;
    return false;
}

function formatConflictFiles(paths: ReadonlyArray<string>): string {
    const names = paths.map((p) => p.split(/[\\/]/u).pop() || p);
    if (names.length <= 3) return names.join("、");
    return `${names.slice(0, 3).join("、")} 等 ${names.length} 份`;
}

function aliasAnnotationOfHit(hit: SearchHit) {
    const entity = c.value.entityCard.value;
    if (entity === null || hit.meta.kind !== "chapter") return null;
    return matchHitAliasAnnotation(hit.meta.matchedText, entity.entryName, entity.aliases);
}

function snippetSegmentsForHit(hit: SearchHit) {
    const showDiff = c.value.replaceMode.value && hit.replaceable && hitSelectedForReplace(hit);
    const planned = showDiff && c.value.replacePlan.value !== null
        ? findPlannedEdit(c.value.replacePlan.value.chapters, hit)
        : null;
    return buildTextSegments(
        hit.snippet,
        hit.matchRanges,
        showDiff ? {active: true, replacement: planned?.afterText ?? c.value.replacement.value} : undefined,
    );
}

async function onHitClick(hit: SearchHit): Promise<void> {
    c.value.rememberQuery();
    await c.value.selectHit(hit.hitId);
    if (props.mode === "split") {
        await c.value.openHitTarget(hit.target, {closeModal: false});
        return;
    }
    // 仅在实际窄屏容器（<= 720px）内切入单栏详情态，避免宽屏桌面端误置 narrowDetailOpen。
    const width = panelRootRef.value?.clientWidth ?? 0;
    if (width > 0 && width <= 720) {
        narrowDetailOpen.value = true;
    }
}

async function onHitDblClick(hit: SearchHit): Promise<void> {
    await c.value.selectHit(hit.hitId);
    await c.value.openHitTarget(hit.target, {closeModal: props.mode === "modal"});
}

function onPanelKeydown(event: KeyboardEvent): void {
    if (event.isComposing) return;
    const target = event.target as HTMLElement | null;
    const inInput = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;

    if (event.key === "ArrowDown" && !event.altKey && !event.metaKey && !event.ctrlKey) {
        if (c.value.visibleHits.value.length > 0) {
            event.preventDefault();
            void c.value.stepActiveHit(1);
        }
        return;
    }
    if (event.key === "ArrowUp" && !event.altKey && !event.metaKey && !event.ctrlKey) {
        if (c.value.visibleHits.value.length > 0) {
            event.preventDefault();
            void c.value.stepActiveHit(-1);
        }
        return;
    }
    if (event.key === "Enter" && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
        if (target === queryInputRef.value) {
            event.preventDefault();
            c.value.rememberQuery();
            void c.value.runSearch({keepActive: false});
        } else if (!inInput && c.value.activeHit.value !== null) {
            event.preventDefault();
            void c.value.openHitTarget(c.value.activeHit.value.target, {closeModal: props.mode === "modal"});
        }
        return;
    }
    if (event.key === " " && !inInput && c.value.replaceMode.value && c.value.activeHit.value !== null) {
        event.preventDefault();
        c.value.toggleHitExclusion(c.value.activeHit.value);
    }
}

function onJumpChapter(chapterId: string): void {
    narrowDetailOpen.value = false;
    void c.value.jumpToChapter(chapterId);
}
</script>

<template>
    <div
        ref="panelRootRef"
        class="search-panel"
        :class="[
            mode === 'split' ? 'search-panel--split' : 'search-panel--modal',
            narrowDetailOpen ? 'search-panel--narrow-detail' : '',
        ]"
        :data-search-panel="mode"
        :data-search-replace-mode="c.replaceMode.value ? 'true' : 'false'"
        @keydown="onPanelKeydown"
    >
        <!-- 顶部控制区（纯不透明层级，零嵌套模糊） -->
        <header class="search-panel__header">
            <div class="search-panel__search-row">
                <div class="search-panel__input-box">
                    <span class="i-lucide-search search-panel__input-icon" aria-hidden="true" />
                    <input
                        ref="queryInputRef"
                        type="text"
                        class="search-panel__input nb-ui-native-input"
                        :value="c.query.value"
                        :placeholder="text('ui.queryPlaceholder')"
                        :aria-label="text('ui.queryLabel')"
                        data-search-query-input
                        @input="c.setQuery(($event.target as HTMLInputElement).value)"
                    />
                    <div v-if="activeFlagChips.length > 0" class="search-panel__active-flags">
                        <button
                            v-for="flag in activeFlagChips"
                            :key="flag.key"
                            type="button"
                            class="search-panel__flag-chip nb-ui-focus-ring"
                            :aria-label="text('ui.removeOption', {label: flag.label})"
                            :data-search-flag-chip="flag.key"
                            @click="c.toggleFlag(flag.key)"
                        >
                            <span>{{ flag.label }}</span>
                            <span class="i-lucide-x h-3 w-3" aria-hidden="true" />
                        </button>
                    </div>
                    <!-- 最近查找：占的是输入框右侧空位，条件标签多或容器窄时让位给输入 -->
                    <div
                        v-if="c.recentQueries.value.length > 0 && activeFlagChips.length < 2"
                        class="search-panel__recents"
                        role="group"
                        :aria-label="text('ui.recentQueries')"
                        data-search-recents
                    >
                        <button
                            v-for="term in c.recentQueries.value"
                            :key="term"
                            type="button"
                            class="search-panel__recent-chip nb-ui-focus-ring"
                            :aria-pressed="c.query.value.trim() === term"
                            :title="term"
                            :data-search-recent="term"
                            @click="c.setQuery(term, true)"
                        >
                            {{ term }}
                        </button>
                    </div>
                    <button
                        v-if="c.query.value.length > 0"
                        type="button"
                        class="search-panel__clear-btn nb-ui-focus-ring"
                        :aria-label="text('ui.clearQuery')"
                        data-search-clear-query
                        @click="c.setQuery('', true)"
                    >
                        <span class="i-lucide-x h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                </div>

                <div class="search-panel__row-actions">
                    <button
                        type="button"
                        class="search-panel__ctrl-btn nb-ui-focus-ring"
                        :aria-expanded="c.replaceMode.value"
                        :aria-pressed="c.replaceMode.value"
                        data-search-replace-toggle
                        @click="c.setReplaceMode(!c.replaceMode.value)"
                    >
                        <span class="i-lucide-arrow-right-left h-3.5 w-3.5" aria-hidden="true" />
                        <span>{{ text("ui.replaceToggle") }}</span>
                    </button>

                    <DropdownMenu :items="matchOptionItems" align="end" @select="onMatchOptionSelect">
                        <button
                            type="button"
                            class="search-panel__ctrl-btn nb-ui-focus-ring"
                            :aria-pressed="activeFlagChips.length > 0"
                            data-search-options-trigger
                        >
                            <span>{{ text("ui.optionsButton") }}</span>
                            <span class="i-lucide-chevron-down h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                    </DropdownMenu>

                    <button
                        v-if="mode === 'modal'"
                        type="button"
                        class="search-panel__ctrl-btn nb-ui-focus-ring"
                        data-search-expand-side
                        @click="void c.expandToSidePage()"
                    >
                        <span class="i-lucide-arrow-up-right h-3.5 w-3.5" aria-hidden="true" />
                        <span>{{ text("ui.expandToSide") }}</span>
                    </button>

                    <button
                        v-else
                        type="button"
                        class="search-panel__ctrl-btn nb-ui-focus-ring"
                        data-search-return-modal
                        @click="c.returnToOverlay()"
                    >
                        <span class="i-lucide-maximize-2 h-3.5 w-3.5" aria-hidden="true" />
                        <span>{{ text("ui.returnToModal") }}</span>
                    </button>

                    <button
                        v-if="mode === 'modal'"
                        type="button"
                        class="search-panel__ctrl-btn nb-ui-focus-ring"
                        data-search-close
                        @click="emit('close')"
                    >
                        <span>{{ text("ui.closeDialog") }}</span>
                    </button>
                </div>
            </div>

            <!-- 安全替换展开区（网格高度过渡，零抖动） -->
            <!-- 收起时只是高度为 0，用 inert 把里面的输入框和按钮移出 Tab 顺序与读屏 -->
            <div
                class="search-panel__expand"
                :class="{'search-panel__expand--open': c.replaceMode.value}"
                :inert="!c.replaceMode.value"
            >
                <div class="search-panel__expand-inner">
                    <div class="search-panel__replace-row">
                        <div class="search-panel__input-box">
                            <span class="i-lucide-pen-line search-panel__input-icon" aria-hidden="true" />
                            <input
                                ref="replaceInputRef"
                                type="text"
                                class="search-panel__input nb-ui-native-input"
                                :value="c.replacement.value"
                                :placeholder="text('ui.replacePlaceholder')"
                                :aria-label="text('ui.replaceLabel')"
                                data-search-replace-input
                                @input="c.setReplacement(($event.target as HTMLInputElement).value)"
                            />
                        </div>

                        <span class="search-panel__plan-stat tabular-nums" data-search-plan-summary>
                            <template v-if="c.preparingReplace.value">{{ text("ui.planPreparing") }}</template>
                            <template v-else-if="c.replacePlan.value !== null">
                                {{ text("ui.planSummary", {chapters: c.activePlanCounts.value.chapters, edits: c.activePlanCounts.value.edits}) }}
                            </template>
                        </span>

                        <Button
                            variant="primary"
                            size="md"
                            class="search-panel__execute-btn"
                            :loading="c.executingReplace.value"
                            :disabled="!canExecuteReplace"
                            :aria-describedby="!canExecuteReplace ? replaceDisabledId : undefined"
                            data-search-execute-replace
                            @click="void c.executeBatchReplace()"
                        >
                            {{
                                c.executingReplace.value
                                    ? text("ui.executingReplace")
                                    : text("ui.executeReplace", {edits: c.activePlanCounts.value.edits})
                            }}
                        </Button>
                        <span :id="replaceDisabledId" class="sr-only">
                            {{ text("ui.replaceDisabledEmpty") }}
                        </span>
                    </div>

                    <!-- 双防线温和提醒笺（设定名仅提醒并直达设定卡，绝不越权改写世界日志；讲述影响逐条可查） -->
                    <div
                        v-if="
                            c.replacePlan.value !== null &&
                            (c.replacePlan.value.entityHints.length > 0 || c.replacePlan.value.tellingImpacts.length > 0)
                        "
                        class="search-panel__safety-sheet"
                        data-search-safety-sheet
                    >
                        <div
                            v-for="hint in c.replacePlan.value.entityHints"
                            :key="hint.entryId"
                            class="search-panel__safety-line"
                            data-search-replace-entity-hint
                        >
                            <div class="search-panel__safety-left">
                                <span class="search-panel__seal search-panel__seal--accent">
                                    {{ text("ui.replaceEntityTag") }}
                                </span>
                                <span class="search-panel__safety-text">
                                    {{ text("ui.replaceEntityHint", {name: hint.entryName}) }}
                                </span>
                            </div>
                            <button
                                type="button"
                                class="search-panel__link-btn nb-ui-focus-ring"
                                data-search-entity-hint-jump
                                @click="void c.openHitTarget({kind: 'canon-entry', entryId: hint.entryId}, {closeModal: mode === 'modal'})"
                            >
                                <span>{{ text("ui.replaceEntityJump") }}</span>
                                <span class="i-lucide-arrow-up-right h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                        </div>

                        <div
                            v-if="tellingImpactCounts.total > 0"
                            class="search-panel__safety-line"
                            data-search-telling-impact-line
                        >
                            <div class="search-panel__safety-left">
                                <span class="search-panel__seal search-panel__seal--danger">
                                    {{ text("ui.replaceImpactTag") }}
                                </span>
                                <span class="search-panel__safety-text tabular-nums">
                                    {{
                                        text("ui.replaceImpactSummary", {
                                            count: tellingImpactCounts.total,
                                            lost: tellingImpactCounts.lost,
                                            misbound: tellingImpactCounts.misbound,
                                        })
                                    }}
                                </span>
                            </div>
                            <button
                                type="button"
                                class="search-panel__link-btn nb-ui-focus-ring"
                                :aria-expanded="impactsExpanded"
                                data-search-toggle-impacts
                                @click="impactsExpanded = !impactsExpanded"
                            >
                                {{
                                    impactsExpanded
                                        ? text("ui.replaceImpactHide")
                                        : text("ui.replaceImpactInspect", {count: tellingImpactCounts.total})
                                }}
                            </button>
                        </div>

                        <div v-if="impactsExpanded && tellingImpactCounts.total > 0" class="search-panel__impacts-list" data-search-impacts-list>
                            <div
                                v-for="impact in c.replacePlan.value.tellingImpacts"
                                :key="impact.tellingId"
                                class="search-panel__impact-item"
                            >
                                <span
                                    class="search-panel__seal"
                                    :class="impact.status === 'rebound' ? 'search-panel__seal--success' : 'search-panel__seal--danger'"
                                >
                                    {{
                                        impact.status === "lost"
                                            ? text("ui.impactLost")
                                            : impact.status === "misbound"
                                              ? text("ui.impactMisbound")
                                              : text("ui.impactRebound")
                                    }}
                                </span>
                                <span class="search-panel__impact-quote select-text">「{{ impact.quote }}」</span>
                                <span class="search-panel__impact-pos tabular-nums">
                                    <template v-if="impact.beforeParagraph !== undefined && impact.afterParagraph !== undefined">
                                        {{ text("ui.impactParagraphChange", {before: impact.beforeParagraph, after: impact.afterParagraph}) }}
                                    </template>
                                    <template v-else-if="impact.beforeParagraph !== undefined">
                                        {{ text("ui.impactParagraphBefore", {before: impact.beforeParagraph}) }}
                                    </template>
                                </span>
                            </div>
                        </div>
                    </div>

                    <!-- 替换失败 / 预检冲突提示 -->
                    <div v-if="replaceErrorText !== null" class="search-panel__alert" role="alert" data-search-replace-error>
                        <span>{{ replaceErrorText }}</span>
                        <button
                            v-if="c.replaceErrorCode.value === 'preflight-conflict'"
                            type="button"
                            class="search-panel__alert-btn nb-ui-focus-ring"
                            @click="void c.prepareReplaceNow()"
                        >
                            {{ text("ui.refreshPlan") }}
                        </button>
                    </div>
                </div>
            </div>

            <!-- 预挂载状态播报区：批量替换完成按组撤回带 / 撤回反馈（不抢焦点） -->
            <div role="status" aria-live="polite" class="search-panel__status-region">
                <div
                    v-if="c.lastReport.value !== null"
                    class="search-panel__batch-banner"
                    :class="{
                        'search-panel__batch-banner--warn':
                            c.lastReport.value.status === 'partial' || c.lastReport.value.revertibility !== 'full',
                    }"
                    data-search-batch-banner
                >
                    <div class="search-panel__batch-left">
                        <span
                            :class="
                                c.lastReport.value.status === 'partial' || c.lastReport.value.revertibility !== 'full'
                                    ? 'i-lucide-alert-triangle'
                                    : 'i-lucide-check-circle-2'
                            "
                            class="h-4 w-4 shrink-0"
                            aria-hidden="true"
                        />
                        <div class="search-panel__batch-copy">
                            <span class="tabular-nums">
                                {{
                                    c.lastReport.value.status === "completed"
                                        ? text("ui.batchDone", {
                                              chapters: c.lastReport.value.writtenChapters,
                                              edits: c.lastReport.value.totalReplacements,
                                              query: c.lastReplaceQuery.value,
                                              replacement: c.lastReplaceText.value,
                                          })
                                        : text("ui.batchPartial", {
                                              chapters: c.lastReport.value.writtenChapters,
                                              edits: c.lastReport.value.totalReplacements,
                                          })
                                }}
                            </span>
                            <span
                                v-if="c.lastReport.value.revertibility !== 'full'"
                                class="search-panel__batch-note"
                                data-search-revertibility-warn
                            >
                                {{
                                    c.lastReport.value.revertibility === "partial"
                                        ? text("ui.batchRevertPartial")
                                        : text("ui.batchRevertUnavailable")
                                }}
                            </span>
                        </div>
                    </div>
                    <div class="search-panel__batch-actions">
                        <button
                            v-if="c.lastReport.value.historyGroupId !== null && c.lastReport.value.revertibility !== 'unavailable'"
                            type="button"
                            class="search-panel__undo-btn nb-ui-focus-ring"
                            :disabled="c.undoState.value.status === 'reverting'"
                            data-search-undo-batch
                            @click="void c.undoLastReplace()"
                        >
                            <span class="i-lucide-undo-2 h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                                {{
                                    c.undoState.value.status === "reverting"
                                        ? text("ui.undoingBatch")
                                        : text("ui.undoBatch")
                                }}
                            </span>
                        </button>
                        <button
                            type="button"
                            class="search-panel__clear-btn nb-ui-focus-ring"
                            :aria-label="text('ui.dismissBanner')"
                            @click="c.dismissReport()"
                        >
                            <span class="i-lucide-x h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                    </div>
                </div>

                <!-- 撤回被同段手改阻断时的冲突跳过入口 -->
                <div
                    v-if="c.undoState.value.status === 'blocked'"
                    class="search-panel__batch-banner search-panel__batch-banner--warn"
                    data-search-undo-blocked
                >
                    <div class="search-panel__batch-copy">
                        <span class="tabular-nums">
                            {{ text("ui.undoBlocked", {count: c.undoState.value.conflictPaths.length}) }}
                        </span>
                        <span
                            v-if="c.undoState.value.conflictPaths.length > 0"
                            class="search-panel__batch-note"
                            data-search-undo-conflicts
                        >
                            {{ text("ui.undoConflictFiles", {files: formatConflictFiles(c.undoState.value.conflictPaths)}) }}
                        </span>
                    </div>
                    <button
                        type="button"
                        class="search-panel__undo-btn nb-ui-focus-ring"
                        data-search-undo-skip-conflicts
                        @click="void c.undoLastReplace({skipConflicts: true})"
                    >
                        {{ text("ui.undoSkipConflicts") }}
                    </button>
                </div>

                <div
                    v-else-if="c.undoState.value.status === 'reverted' || c.undoState.value.status === 'partial'"
                    class="search-panel__batch-banner"
                    :class="{'search-panel__batch-banner--warn': c.undoState.value.status === 'partial'}"
                    data-search-undo-done
                >
                    <div class="search-panel__batch-copy">
                        <span>
                            {{
                                c.undoState.value.status === "reverted"
                                    ? text("ui.undoReverted")
                                    : text("ui.undoPartial", {count: c.undoState.value.conflictPaths.length})
                            }}
                        </span>
                        <span
                            v-if="c.undoState.value.status === 'partial' && c.undoState.value.conflictPaths.length > 0"
                            class="search-panel__batch-note"
                            data-search-undo-conflicts
                        >
                            {{ text("ui.undoConflictFiles", {files: formatConflictFiles(c.undoState.value.conflictPaths)}) }}
                        </span>
                    </div>
                    <button
                        type="button"
                        class="search-panel__clear-btn nb-ui-focus-ring"
                        :aria-label="text('ui.dismissBanner')"
                        @click="c.dismissReport()"
                    >
                        <span class="i-lucide-x h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                </div>

                <div
                    v-else-if="c.undoState.value.status === 'failed'"
                    class="search-panel__alert"
                    role="alert"
                    data-search-undo-failed
                >
                    <span>
                        {{ text("ui.undoFailed", {reason: c.undoState.value.message || "unknown"}) }}
                    </span>
                    <button
                        type="button"
                        class="search-panel__clear-btn nb-ui-focus-ring"
                        :aria-label="text('ui.dismissBanner')"
                        @click="c.dismissReport()"
                    >
                        <span class="i-lucide-x h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                </div>
            </div>

            <!-- 第二行：命中域单行浮纸筛选（0 条隐藏）+ 引号语境单行筛选 + 分卷筛选 -->
            <div class="search-panel__filter-row">
                <div class="search-panel__domain-wrap">
                    <FilterBar
                        size="sm"
                        hide-empty
                        :aria-label="text('ui.domainsLabel')"
                        :model-value="c.activeDomain.value"
                        :options="domainOptions"
                        data-search-domain-tabs
                        @update:model-value="onDomainUpdate"
                    />
                </div>

                <div class="search-panel__scope-group">
                    <div class="search-panel__quote-wrap">
                        <FilterBar
                            size="sm"
                            :aria-label="text('ui.quoteModeLabel')"
                            :model-value="c.quoteMode.value"
                            :options="quoteOptions"
                            data-search-quote-tabs
                            @update:model-value="onQuoteUpdate"
                        />
                    </div>

                    <DropdownMenu
                        v-if="c.availableVolumes.value.length > 0"
                        :items="volumeMenuItems"
                        align="end"
                        @select="onVolumeSelect"
                    >
                        <button
                            type="button"
                            class="search-panel__scope-btn nb-ui-focus-ring"
                            :aria-label="text('ui.scopeVolumeLabel')"
                            data-search-volume-select
                        >
                            <span class="search-panel__scope-btn-label">{{ activeVolumeLabel }}</span>
                            <span class="i-lucide-chevron-down h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        </button>
                    </DropdownMenu>
                </div>
            </div>
        </header>

        <!-- 全书阅读序提及分布热力谱 + 右上角连续断档提醒 -->
        <SearchHeatmap
            v-if="c.heatmap.value !== null && (c.activeDomain.value === 'all' || c.activeDomain.value === SEARCH_DOMAIN_CHAPTERS)"
            :analysis="c.heatmap.value"
            :active-chapter-id="activeChapterId"
            :active-scope-group-path="c.scopeGroupPath.value"
            :compact="mode === 'split'"
            @jump-chapter="onJumpChapter"
            @select-volume="(gp) => c.setScopeGroupPath(gp)"
        />

        <!-- 双栏主体：左栏卷章索引与设定实体卡 | 留白竖线 | 右栏三段语境稿纸 -->
        <div class="search-panel__body">
            <section class="search-panel__left" data-search-results-pane>
                <div class="search-panel__results-scroll nb-ui-scrollbar-thin">
                    <!-- 设定实体智能卡：替换态按字面查找、别名不参与，卡片收起让出列表；设定卡入口改由上方提醒里的「直达设定卡改名」给 -->
                    <SearchEntityCard
                        v-if="
                            !c.replaceMode.value &&
                            c.entityCard.value !== null &&
                            (c.activeDomain.value === 'all' ||
                                c.activeDomain.value === SEARCH_DOMAIN_CHAPTERS ||
                                c.activeDomain.value === SEARCH_DOMAIN_ENTITIES)
                        "
                        :entity="c.entityCard.value"
                        :excluded-aliases="c.excludedAliases.value"
                        :alias-counts="c.aliasCounts.value"
                        @toggle-alias="(term) => c.toggleAliasTerm(term)"
                        @open-entry="(entryId) => void c.openHitTarget({kind: 'canon-entry', entryId}, {closeModal: mode === 'modal'})"
                    />

                    <!-- 搜索域超时降级或未结算打开文档提示 -->
                    <div v-if="degradedProvidersText !== null" class="search-panel__notice" role="status">
                        {{ degradedProvidersText }}
                    </div>
                    <div v-if="c.unsettledDocuments.value.length > 0" class="search-panel__notice" role="status">
                        {{ text("ui.unsettledNotice", {count: c.unsettledDocuments.value.length}) }}
                    </div>

                    <!-- 查询报错 -->
                    <div v-if="queryErrorText !== null" class="search-panel__empty" role="alert" data-search-error>
                        <p class="search-panel__empty-title">{{ queryErrorText }}</p>
                        <Button variant="secondary" size="sm" @click="void c.runSearch()">
                            {{ text("ui.retry") }}
                        </Button>
                    </div>

                    <!-- 加载中（首次无结果） -->
                    <div
                        v-else-if="c.loading.value && c.visibleHits.value.length === 0"
                        class="search-panel__empty"
                        role="status"
                        aria-busy="true"
                    >
                        <span class="i-lucide-loader-2 h-5 w-5 animate-spin text-[var(--text-muted)]" aria-hidden="true" />
                        <p class="search-panel__empty-title">{{ text("ui.searching") }}</p>
                    </div>

                    <!-- 未输入查询词 -->
                    <div v-else-if="c.query.value.trim().length === 0" class="search-panel__empty" data-search-idle>
                        <p class="search-panel__empty-title">{{ text("ui.idleTitle") }}</p>
                        <p class="search-panel__empty-hint">{{ text("ui.idleHint") }}</p>
                    </div>

                    <!-- 空结果 -->
                    <div v-else-if="c.visibleHits.value.length === 0" class="search-panel__empty" data-search-empty>
                        <p class="search-panel__empty-title">
                            {{ hasActiveFilters ? text("ui.emptyFilteredTitle") : text("ui.emptyTitle") }}
                        </p>
                        <Button
                            v-if="hasActiveFilters"
                            variant="secondary"
                            size="sm"
                            data-search-clear-filters
                            @click="c.clearFilters()"
                        >
                            {{ text("ui.clearFilters") }}
                        </Button>
                    </div>

                    <!-- 检索结果树 -->
                    <div v-else role="listbox" :aria-label="text('ui.resultsListLabel')">
                        <!-- 1. 正文卷章按阅读序分组 -->
                        <div
                            v-for="vol in chapterVolumes"
                            :key="vol.key"
                            class="search-panel__vol-group"
                            :data-search-volume="vol.title ?? 'default'"
                        >
                            <div v-if="vol.title !== null || vol.unarranged" class="search-panel__vol-header">
                                <label
                                    v-if="c.replaceMode.value && !vol.unarranged"
                                    class="search-panel__check-label"
                                >
                                    <input
                                        type="checkbox"
                                        class="search-panel__checkbox"
                                        :checked="volumeCheck(vol).state === 'checked'"
                                        :indeterminate="volumeCheck(vol).state === 'indeterminate'"
                                        :disabled="volumeCheck(vol).replaceable === 0 && !hasPlannedEdits(volumeChapterIds(vol))"
                                        :data-search-vol-check="vol.title ?? vol.key"
                                        @change="
                                            c.toggleVolumeExclusion(
                                                volumeChapterIds(vol),
                                                vol.chapters.flatMap((ch) => ch.hits),
                                            )
                                        "
                                    />
                                    <span class="search-panel__vol-title">{{ vol.title }}</span>
                                </label>
                                <span v-else class="search-panel__vol-title">
                                    {{ vol.unarranged ? text("ui.unarrangedGroupTitle") : vol.title }}
                                </span>
                                <span class="search-panel__vol-count tabular-nums">
                                    <template v-if="c.replaceMode.value && !vol.unarranged">
                                        {{ text("ui.volumeSelectedCount", {selected: volumeCheck(vol).selected, total: volumeCheck(vol).replaceable}) }}
                                    </template>
                                    <template v-else>
                                        {{ text("ui.chapterCount", {count: volumeHitTotal(vol)}) }}
                                    </template>
                                </span>
                            </div>

                            <div
                                v-for="ch in vol.chapters"
                                :key="ch.key"
                                class="search-panel__chap-group"
                                :data-search-chapter="ch.chapterId ?? ch.address"
                            >
                                <div class="search-panel__chap-header">
                                    <label
                                        v-if="c.replaceMode.value && ch.inBinder && ch.chapterId !== null"
                                        class="search-panel__check-label"
                                    >
                                        <input
                                            type="checkbox"
                                            class="search-panel__checkbox"
                                            :checked="chapterCheck(ch.hits).state === 'checked'"
                                            :indeterminate="chapterCheck(ch.hits).state === 'indeterminate'"
                                            :disabled="chapterCheck(ch.hits).replaceable === 0 && !hasPlannedEdits([ch.chapterId])"
                                            :data-search-chapter-check="ch.chapterId"
                                            @change="c.toggleChapterExclusion(ch.chapterId, ch.hits)"
                                        />
                                        <span class="search-panel__chap-title">
                                            <template v-if="ch.chapterNumber !== null">
                                                {{ text("ui.chapterNumber", {num: String(ch.chapterNumber).padStart(2, "0")}) }} ·
                                            </template>
                                            {{ ch.chapterTitle }}
                                        </span>
                                    </label>
                                    <span v-else class="search-panel__chap-title">
                                        <template v-if="ch.chapterNumber !== null">
                                            {{ text("ui.chapterNumber", {num: String(ch.chapterNumber).padStart(2, "0")}) }} ·
                                        </template>
                                        {{ ch.chapterTitle }}
                                    </span>

                                    <span class="search-panel__count-pill tabular-nums">
                                        <template v-if="c.replaceMode.value && ch.inBinder">
                                            {{ text("ui.chapterSelectedCount", {selected: chapterCheck(ch.hits).selected, total: chapterCheck(ch.hits).replaceable}) }}
                                        </template>
                                        <template v-else>
                                            {{ text("ui.chapterCount", {count: ch.hits.length}) }}
                                        </template>
                                    </span>
                                </div>

                                <div
                                    v-for="hit in ch.hits"
                                    :key="hit.hitId"
                                    role="option"
                                    :aria-selected="c.activeHitId.value === hit.hitId"
                                    class="search-panel__hit-row"
                                    :class="{
                                        'search-panel__hit-row--active': c.activeHitId.value === hit.hitId,
                                        'search-panel__hit-row--exempted': c.replaceMode.value && !hitSelectedForReplace(hit),
                                    }"
                                    :data-search-hit="hit.hitId"
                                    @click="void onHitClick(hit)"
                                    @dblclick="void onHitDblClick(hit)"
                                >
                                    <span class="search-panel__hit-marker">
                                        <input
                                            v-if="c.replaceMode.value && hit.replaceable"
                                            type="checkbox"
                                            class="search-panel__checkbox"
                                            :checked="hitSelectedForReplace(hit)"
                                            :data-search-hit-check="hit.hitId"
                                            @click.stop
                                            @change="c.toggleHitExclusion(hit)"
                                        />
                                        <!-- 不可替换的命中保留停用勾选框，列表左缘对齐，原因写在同行标签里 -->
                                        <input
                                            v-else-if="c.replaceMode.value"
                                            type="checkbox"
                                            class="search-panel__checkbox"
                                            disabled
                                            :aria-label="text('ui.hitNotReplaceable')"
                                            @click.stop
                                        />
                                        <span v-else class="search-panel__hit-dot" aria-hidden="true" />
                                    </span>

                                    <div class="search-panel__hit-main">
                                        <div v-if="hit.meta.kind === 'chapter'" class="search-panel__hit-meta">
                                            <span class="tabular-nums">
                                                {{ text("ui.paragraphNumber", {num: hit.meta.blockIndex + 1}) }}
                                            </span>
                                            <span
                                                v-if="hit.meta.quoteKind === 'inside-quotes'"
                                                class="search-panel__meta-tag search-panel__meta-tag--dialogue"
                                            >
                                                {{ text("ui.tagDialogue") }}
                                            </span>
                                            <span
                                                v-else-if="hit.meta.quoteKind === 'outside-quotes'"
                                                class="search-panel__meta-tag"
                                            >
                                                {{ text("ui.tagNarrative") }}
                                            </span>
                                            <!-- 吸收项（方案乙）：马甲/称呼语境标注（有则展示，无则简洁显示别名） -->
                                            <span
                                                v-if="aliasAnnotationOfHit(hit) !== null"
                                                class="search-panel__meta-tag search-panel__meta-tag--alias"
                                                data-search-hit-alias-tag
                                            >
                                                <template v-if="aliasAnnotationOfHit(hit)!.context !== null">
                                                    {{ aliasAnnotationOfHit(hit)!.context }} · {{ aliasAnnotationOfHit(hit)!.term }}
                                                </template>
                                                <template v-else>
                                                    {{ text("ui.tagAliasPrefix", {term: aliasAnnotationOfHit(hit)!.term}) }}
                                                </template>
                                            </span>
                                            <span
                                                v-if="hit.meta.dirty"
                                                class="search-panel__meta-tag search-panel__meta-tag--alias"
                                            >
                                                {{ text("ui.tagDirty") }}
                                            </span>
                                            <span
                                                v-if="c.replaceMode.value && hit.replaceable && !hitSelectedForReplace(hit)"
                                                class="search-panel__meta-tag"
                                            >
                                                {{ text("ui.tagExempted") }}
                                            </span>
                                            <span
                                                v-else-if="c.replaceMode.value && !hit.replaceable && hit.meta.nonReplaceableReason === 'crosses-markup'"
                                                class="search-panel__meta-tag search-panel__meta-tag--danger"
                                            >
                                                {{ text("ui.tagReadOnlyMarkup") }}
                                            </span>
                                            <span
                                                v-else-if="c.replaceMode.value && !hit.replaceable && hit.meta.nonReplaceableReason === 'unarranged'"
                                                class="search-panel__meta-tag"
                                            >
                                                {{ text("ui.tagReadOnlyUnarranged") }}
                                            </span>
                                            <span
                                                v-else-if="c.replaceMode.value && !hit.replaceable && hit.meta.nonReplaceableReason === 'alias-expansion'"
                                                class="search-panel__meta-tag"
                                            >
                                                {{ text("ui.tagReadOnlyAlias") }}
                                            </span>
                                        </div>

                                        <p class="search-panel__hit-snippet select-text">
                                            <template v-for="(seg, idx) in snippetSegmentsForHit(hit)" :key="idx">
                                                <mark v-if="seg.kind === 'mark'" class="search-panel__mark">{{ seg.text }}</mark>
                                                <del v-else-if="seg.kind === 'del'" class="search-panel__diff-del">{{ seg.text }}</del>
                                                <ins v-else-if="seg.kind === 'ins'" class="search-panel__diff-ins">{{ seg.text }}</ins>
                                                <template v-else>{{ seg.text }}</template>
                                            </template>
                                        </p>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <!-- 2. 设定与别名命中列表 -->
                        <div v-if="canonHits.length > 0" class="search-panel__vol-group" data-search-domain-group="canon">
                            <div class="search-panel__vol-header">
                                <span class="search-panel__vol-title">{{ text("ui.domainEntities") }}</span>
                                <span class="search-panel__vol-count tabular-nums">
                                    {{ text("ui.chapterCount", {count: canonHits.length}) }}
                                </span>
                            </div>
                            <div
                                v-for="hit in canonHits"
                                :key="hit.hitId"
                                role="option"
                                :aria-selected="c.activeHitId.value === hit.hitId"
                                class="search-panel__hit-row"
                                :class="{'search-panel__hit-row--active': c.activeHitId.value === hit.hitId}"
                                :data-search-hit="hit.hitId"
                                @click="void onHitClick(hit)"
                                @dblclick="void onHitDblClick(hit)"
                            >
                                <span class="search-panel__hit-marker">
                                    <span class="search-panel__hit-dot" aria-hidden="true" />
                                </span>
                                <div class="search-panel__hit-main">
                                    <div class="search-panel__hit-meta">
                                        <span class="search-panel__chap-title">{{ hit.title }}</span>
                                        <span
                                            v-if="hit.subtitle"
                                            class="search-panel__meta-tag search-panel__meta-tag--ellipsis"
                                        >{{ hit.subtitle }}</span>
                                    </div>
                                    <p class="search-panel__hit-snippet select-text">
                                        <template v-for="(seg, idx) in snippetSegmentsForHit(hit)" :key="idx">
                                            <mark v-if="seg.kind === 'mark'" class="search-panel__mark">{{ seg.text }}</mark>
                                            <template v-else>{{ seg.text }}</template>
                                        </template>
                                    </p>
                                </div>
                            </div>
                        </div>

                        <!-- 3. 剧情与伏笔命中列表 -->
                        <div v-if="beatHits.length > 0" class="search-panel__vol-group" data-search-domain-group="plot">
                            <div class="search-panel__vol-header">
                                <span class="search-panel__vol-title">{{ text("ui.domainBeats") }}</span>
                                <span class="search-panel__vol-count tabular-nums">
                                    {{ text("ui.chapterCount", {count: beatHits.length}) }}
                                </span>
                            </div>
                            <div
                                v-for="hit in beatHits"
                                :key="hit.hitId"
                                role="option"
                                :aria-selected="c.activeHitId.value === hit.hitId"
                                class="search-panel__hit-row"
                                :class="{'search-panel__hit-row--active': c.activeHitId.value === hit.hitId}"
                                :data-search-hit="hit.hitId"
                                @click="void onHitClick(hit)"
                                @dblclick="void onHitDblClick(hit)"
                            >
                                <span class="search-panel__hit-marker">
                                    <span class="search-panel__hit-dot" aria-hidden="true" />
                                </span>
                                <div class="search-panel__hit-main">
                                    <div class="search-panel__hit-meta">
                                        <span class="search-panel__chap-title">{{ hit.title }}</span>
                                        <template v-if="hit.meta.kind === 'plot-beat'">
                                            <span
                                                v-for="(badge, bIdx) in hit.meta.badges.slice(0, 3)"
                                                :key="badge"
                                                class="search-panel__meta-tag"
                                                :class="{
                                                    'search-panel__meta-tag--danger': isPlotDangerBadge(
                                                        hit.meta,
                                                        bIdx,
                                                        hit.meta.badges.length,
                                                    ),
                                                }"
                                            >
                                                {{ badge }}
                                            </span>
                                        </template>
                                    </div>
                                    <p class="search-panel__hit-snippet select-text">
                                        <template v-for="(seg, idx) in snippetSegmentsForHit(hit)" :key="idx">
                                            <mark v-if="seg.kind === 'mark'" class="search-panel__mark">{{ seg.text }}</mark>
                                            <template v-else>{{ seg.text }}</template>
                                        </template>
                                    </p>
                                </div>
                            </div>
                        </div>

                        <!-- 4. 第三方扩展搜索域 -->
                        <div v-if="otherHits.length > 0" class="search-panel__vol-group">
                            <div
                                v-for="hit in otherHits"
                                :key="hit.hitId"
                                role="option"
                                :aria-selected="c.activeHitId.value === hit.hitId"
                                class="search-panel__hit-row"
                                :class="{'search-panel__hit-row--active': c.activeHitId.value === hit.hitId}"
                                :data-search-hit="hit.hitId"
                                @click="void onHitClick(hit)"
                                @dblclick="void onHitDblClick(hit)"
                            >
                                <span class="search-panel__hit-marker">
                                    <span class="search-panel__hit-dot" aria-hidden="true" />
                                </span>
                                <div class="search-panel__hit-main">
                                    <div class="search-panel__hit-meta">
                                        <span class="search-panel__chap-title">{{ hit.title }}</span>
                                    </div>
                                    <p class="search-panel__hit-snippet select-text">{{ hit.snippet }}</p>
                                </div>
                            </div>
                        </div>

                        <div v-if="c.nextCursor.value !== null" class="search-panel__load-more">
                            <Button
                                variant="secondary"
                                size="sm"
                                :loading="c.loadingMore.value"
                                data-search-load-more
                                @click="void c.loadMore()"
                            >
                                {{ c.loadingMore.value ? text("ui.loadingMore") : text("ui.loadMore") }}
                            </Button>
                        </div>
                    </div>
                </div>
            </section>

            <!-- 开放式竖向发丝分割线（上下各内缩 16px，绝不与横线相交成“工”字） -->
            <div v-if="mode === 'modal'" class="search-panel__divider" aria-hidden="true" />

            <!-- 右栏：三段语境稿纸预览（split 模式下交给右侧真实编辑器稿纸） -->
            <section v-if="mode === 'modal'" class="search-panel__right">
                <SearchPreviewPane
                    :hit="c.activeHit.value"
                    :hit-index="c.activeHitIndex.value"
                    :total-hits="c.visibleHits.value.length"
                    :context="activeContext"
                    :context-loading="c.contextLoadingHitId.value === c.activeHit.value?.hitId"
                    :chapter-slot="activeChapterSlot"
                    :replace-mode="c.replaceMode.value"
                    :replacement="c.replacement.value"
                    :planned-edit="activePlannedEdit"
                    :exempted="activeHitExempted"
                    :executing-replace="c.executingReplace.value"
                    :related-terms="relatedTerms"
                    :narrow-back-visible="narrowDetailOpen"
                    @step="(delta) => void c.stepActiveHit(delta)"
                    @open-target="(target) => void c.openHitTarget(target, {closeModal: true})"
                    @toggle-exempt="(hit) => c.toggleHitExclusion(hit)"
                    @replace-single="(hit) => void c.replaceSingleHit(hit)"
                    @back="narrowDetailOpen = false"
                />
            </section>
        </div>

        <!-- 底部单行快捷键与索引统计条 -->
        <footer class="search-panel__footer">
            <span class="search-panel__footer-hint">{{ text("ui.footerShortcutHint") }}</span>
            <span v-if="c.heatmap.value !== null" class="search-panel__footer-stats tabular-nums">
                {{
                    c.elapsedMs.value !== null
                        ? text("ui.footerStats", {chapters: c.heatmap.value.totalChapters, ms: c.elapsedMs.value})
                        : text("ui.footerStatsSimple", {chapters: c.heatmap.value.totalChapters})
                }}
            </span>
        </footer>
    </div>
</template>

<style scoped>
.search-panel {
    /*
     * 命中标亮用的暖金：配色里没有这一色，由警示色向成功色取中间色相得到，换配色时跟着变。
     * 暗色的警示色本身就是金黄，再混会发绿，直接用。
     */
    --search-gold: color-mix(in oklch, var(--status-warning-accent) 76%, var(--status-success));
    /* 面板里的控件统一大一档圆角。不取 `--radius-control-lg`：macOS 主题把它设成胶囊，多行命中行会变成椭圆。 */
    --radius-control: var(--radius-button-lg);

    container-name: search-panel;
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    background: var(--bg-panel);
    color: var(--text-main);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    user-select: none;
    overflow: hidden;
}

:root[data-nb-appearance="dark"] .search-panel {
    --search-gold: var(--status-warning);
}

.search-panel--modal {
    background: transparent;
}

.search-panel__header {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 16px 20px 12px;
    background: var(--bg-panel);
    border-bottom: var(--border-w) solid var(--divider);
    flex-shrink: 0;
}

.search-panel--modal .search-panel__header {
    background: transparent;
}

.search-panel--split .search-panel__header {
    padding: 12px 14px 10px;
}

.search-panel__search-row {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    flex-wrap: wrap;
}

.search-panel__row-actions {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    flex-wrap: wrap;
}

.search-panel__input-box {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    flex: 1 1 240px;
    min-width: 0;
    height: var(--control-h-md);
    min-height: 36px;
    padding: 0 10px 0 12px;
    border-radius: var(--radius-control);
    background: var(--bg-input);
    border: var(--border-w) solid color-mix(in srgb, var(--text-main) 16%, transparent);
    transition:
        border-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}

.search-panel__input-box:hover {
    border-color: color-mix(in srgb, var(--text-main) 28%, transparent);
}

.search-panel__input-box:focus-within {
    border-color: var(--accent-main);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent-main) 16%, transparent);
}

.search-panel__input-icon {
    width: 16px;
    height: 16px;
    flex-shrink: 0;
    color: var(--text-muted);
}

.search-panel__input {
    flex: 1 1 auto;
    min-width: 60px;
    height: 100%;
    border: 0;
    outline: none;
    background: transparent;
    color: var(--text-main);
    font-size: var(--text-sm);
}

.search-panel__input::placeholder {
    color: var(--text-muted);
}

.search-panel__active-flags {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    flex-shrink: 0;
}

.search-panel__flag-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 24px;
    padding: 0 7px;
    border: 0;
    border-radius: var(--radius-tag);
    background: var(--accent-bg);
    color: var(--accent-text);
    font-size: var(--text-xs);
    cursor: pointer;
}

.search-panel__recents {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    flex: 0 1 auto;
    min-width: 0;
}

.search-panel__recent-chip {
    max-width: 8em;
    height: 24px;
    padding: 0 8px;
    overflow: hidden;
    border: 0;
    border-radius: var(--radius-tag);
    background: var(--bg-subtle);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}

.search-panel__recent-chip:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.search-panel__recent-chip[aria-pressed="true"] {
    background: var(--accent-bg);
    color: var(--accent-text);
}

.search-panel__clear-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border: 0;
    border-radius: var(--radius-tag);
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
    flex-shrink: 0;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}

.search-panel__clear-btn:hover {
    background: var(--overlay-item-active);
    color: var(--text-main);
}

.search-panel__ctrl-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 36px;
    padding: 0 12px;
    border-radius: var(--radius-control);
    border: var(--border-w) solid color-mix(in srgb, var(--text-main) 12%, transparent);
    background: var(--bg-sidebar);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    white-space: nowrap;
    flex-shrink: 0;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout);
}

.search-panel__ctrl-btn:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.search-panel__ctrl-btn[aria-expanded="true"],
.search-panel__ctrl-btn[aria-pressed="true"] {
    background: var(--accent-bg);
    border-color: color-mix(in srgb, var(--accent-main) 34%, transparent);
    color: var(--accent-text);
}

/* 安全替换平滑展开配方（网格行高过渡） */
.search-panel__expand {
    display: grid;
    grid-template-rows: minmax(0, 0fr);
    opacity: 0;
    pointer-events: none;
    transition:
        grid-template-rows var(--motion-move) var(--ease-layout),
        opacity var(--motion-fast) var(--ease-layout);
}

.search-panel__expand--open {
    grid-template-rows: minmax(0, 1fr);
    opacity: 1;
    pointer-events: auto;
}

.search-panel__expand-inner {
    overflow: hidden;
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
}

.search-panel__replace-row {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    flex-wrap: wrap;
    padding-top: 2px;
}

.search-panel__plan-stat {
    font-size: var(--text-xs);
    color: var(--text-secondary);
    white-space: nowrap;
}

.search-panel__execute-btn {
    flex-shrink: 0;
    height: 36px;
}

.search-panel__safety-sheet {
    display: flex;
    flex-direction: column;
    gap: 7px;
    padding: 8px 12px;
    border-radius: var(--radius-panel);
    background: var(--bg-panel);
    border: var(--border-w) solid var(--border-color);
}

.search-panel__safety-line {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    font-size: var(--text-xs);
}

.search-panel__safety-line + .search-panel__safety-line {
    padding-top: 7px;
    border-top: var(--border-w) dashed var(--divider);
}

.search-panel__safety-left {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    flex-wrap: wrap;
    min-width: 0;
}

.search-panel__safety-text {
    color: var(--text-secondary);
}

.search-panel__seal {
    display: inline-flex;
    align-items: center;
    flex-shrink: 0;
    height: 22px;
    padding: 0 7px;
    border-radius: var(--radius-tag);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
}

.search-panel__seal--accent {
    background: var(--accent-bg);
    color: var(--accent-text);
}

.search-panel__seal--danger {
    background: var(--status-danger-bg);
    color: var(--status-danger);
}

.search-panel__seal--success {
    background: var(--status-success-bg);
    color: var(--status-success);
}

.search-panel__link-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 26px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--radius-tag);
    background: transparent;
    color: var(--accent-text);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.search-panel__link-btn:hover {
    background: var(--accent-bg);
}

.search-panel__impacts-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
    max-height: 150px;
    overflow-y: auto;
    padding-top: 6px;
    border-top: var(--border-w) dashed var(--divider);
}

.search-panel__impact-item {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    padding: 5px 8px;
    border-radius: var(--radius-tag);
    background: var(--bg-sidebar);
    font-size: var(--text-xs);
}

.search-panel__impact-quote {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-emphasis, var(--font-display));
    color: var(--text-main);
}

.search-panel__impact-pos {
    flex-shrink: 0;
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.search-panel__alert {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    padding: 7px 12px;
    border-radius: var(--radius-control);
    background: var(--status-danger-bg);
    border: var(--border-w) solid var(--status-danger-border);
    color: var(--status-danger);
    font-size: var(--text-xs);
}

.search-panel__alert-btn {
    height: 26px;
    padding: 0 10px;
    border-radius: var(--radius-tag);
    border: var(--border-w) solid var(--status-danger-border);
    background: var(--bg-panel);
    color: var(--status-danger);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    cursor: pointer;
}

.search-panel__status-region:empty {
    display: none;
}

.search-panel__batch-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    flex-wrap: wrap;
    padding: 7px 12px;
    border-radius: var(--radius-control);
    background: var(--status-success-bg);
    border: var(--border-w) solid var(--status-success-border);
    color: var(--text-main);
    font-size: var(--text-xs);
}

.search-panel__batch-banner--warn {
    background: var(--status-warning-bg);
    border-color: var(--status-warning-border);
}

.search-panel__batch-left {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    color: var(--status-success);
}

.search-panel__batch-copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}

.search-panel__batch-note {
    font-size: var(--text-2xs);
    color: var(--text-secondary);
}

.search-panel__batch-banner--warn .search-panel__batch-left {
    color: var(--status-warning);
}

.search-panel__batch-actions {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    flex-shrink: 0;
}

.search-panel__undo-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 28px;
    padding: 0 12px;
    border-radius: var(--radius-button-sm);
    border: var(--border-w) solid var(--status-success-border);
    background: var(--bg-panel);
    color: var(--status-success);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    white-space: nowrap;
    cursor: pointer;
    box-shadow: var(--elevation-raised);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.search-panel__batch-banner--warn .search-panel__undo-btn {
    border-color: var(--status-warning-border);
    color: var(--status-warning);
}

.search-panel__undo-btn:hover:not(:disabled) {
    background: var(--bg-hover);
}

.search-panel__filter-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px 12px;
    flex-wrap: wrap;
}

.search-panel__domain-wrap {
    flex: 1 1 380px;
    min-width: 0;
    max-width: 100%;
}

.search-panel__scope-group {
    display: flex;
    flex: 1 1 460px;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    max-width: 100%;
}

.search-panel__quote-wrap {
    flex: 1 1 0;
    min-width: 0;
}

.search-panel__scope-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: var(--control-h-sm);
    max-width: 180px;
    padding: 0 10px;
    border-radius: var(--radius-control);
    border: var(--border-w) solid color-mix(in srgb, var(--text-main) 14%, transparent);
    background: var(--bg-input);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    cursor: pointer;
    transition:
        border-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}

.search-panel__scope-btn:hover {
    border-color: color-mix(in srgb, var(--text-main) 28%, transparent);
    color: var(--text-main);
}

.search-panel__scope-btn-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 双栏主体 */
.search-panel__body {
    display: flex;
    flex: 1 1 auto;
    min-height: 0;
    background: var(--bg-panel);
    position: relative;
}

.search-panel__left {
    display: flex;
    flex-direction: column;
    width: 392px;
    flex-shrink: 0;
    min-width: 0;
    min-height: 0;
    background: var(--bg-sidebar);
}

.search-panel--split :deep(.search-entity-card) {
    background: var(--bg-sidebar);
}

.search-panel--split .search-panel__left {
    width: 100%;
    flex: 1 1 auto;
    background: var(--bg-panel);
}

/* 开放式竖向发丝分割线（上下各留 16px 边距，不与横线相交） */
.search-panel__divider {
    position: relative;
    width: var(--border-w);
    flex-shrink: 0;
    background: var(--bg-sidebar);
}

.search-panel__divider::after {
    content: "";
    position: absolute;
    top: 16px;
    bottom: 16px;
    left: 0;
    width: var(--border-w);
    background: var(--divider);
}

.search-panel__right {
    display: flex;
    flex-direction: column;
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
    background: var(--bg-panel);
}

.search-panel__results-scroll {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    padding: 12px 12px 20px;
}

.search-panel__notice {
    margin-bottom: var(--space-4);
    padding: 7px 10px;
    border-radius: var(--radius-tag);
    background: var(--status-warning-bg);
    border: var(--border-w) solid var(--status-warning-border);
    color: var(--text-secondary);
    font-size: var(--text-xs);
}

.search-panel__vol-group {
    margin-bottom: 10px;
}

.search-panel__vol-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    min-height: 28px;
    padding: 4px 6px;
    color: var(--text-main);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
}

.search-panel__vol-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.search-panel__vol-count {
    flex-shrink: 0;
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    color: var(--text-main);
}

.search-panel__chap-group {
    margin: 3px 0 8px;
}

.search-panel__chap-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    min-height: 28px;
    padding: 3px 8px;
    border-radius: var(--radius-tag);
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
}

.search-panel__chap-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.search-panel__check-label {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    min-height: 24px;
    min-width: 0;
    cursor: pointer;
}

.search-panel__check-label:has(:disabled) {
    cursor: default;
}

.search-panel__checkbox {
    appearance: none;
    -webkit-appearance: none;
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 15px;
    height: 15px;
    margin: 0;
    border: 1.5px solid color-mix(in srgb, var(--text-muted) 64%, var(--border-color));
    border-radius: var(--radius-inline);
    background: var(--bg-panel);
    cursor: pointer;
    flex-shrink: 0;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout);
}

.search-panel__checkbox:disabled {
    border-color: var(--border-color);
    cursor: not-allowed;
}

.search-panel__checkbox:hover:not(:disabled) {
    border-color: var(--accent-main);
}

.search-panel__checkbox:checked,
.search-panel__checkbox:indeterminate {
    border-color: var(--accent-main);
    background: var(--accent-main);
}

.search-panel__checkbox:checked::after {
    content: "";
    position: absolute;
    left: 4px;
    top: 1px;
    width: 4.5px;
    height: 8.5px;
    border-right: 1.8px solid var(--text-inverse);
    border-bottom: 1.8px solid var(--text-inverse);
    transform: rotate(42deg);
}

.search-panel__checkbox:indeterminate::after {
    content: "";
    width: 8px;
    height: 1.8px;
    border-radius: var(--radius-pill);
    background: var(--text-inverse);
}

.search-panel__count-pill {
    display: inline-flex;
    align-items: center;
    flex-shrink: 0;
    height: 18px;
    padding: 0 6px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: var(--text-2xs);
    font-weight: var(--weight-medium);
}

/* 命中条目行：靠微透墨韵底色与书签圆点表达选中，严禁左边框装饰色条 */
.search-panel__hit-row {
    display: flex;
    align-items: flex-start;
    gap: var(--space-4);
    padding: 8px 10px;
    margin: 2px 0;
    border-radius: var(--radius-control);
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        opacity var(--motion-fast) var(--ease-layout);
}

.search-panel__hit-row:hover {
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
}

.search-panel__hit-row--active {
    background: var(--overlay-item-active);
}

.search-panel__hit-row--exempted {
    opacity: 0.56;
}

.search-panel__hit-marker {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 20px;
    margin-top: 1px;
    flex-shrink: 0;
}

.search-panel__hit-dot {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: transparent;
}

.search-panel__hit-row--active .search-panel__hit-dot {
    background: var(--accent-main);
}

.search-panel__hit-main {
    display: flex;
    flex-direction: column;
    gap: 3px;
    flex: 1 1 auto;
    min-width: 0;
}

.search-panel__hit-meta {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.search-panel__meta-tag {
    display: inline-flex;
    align-items: center;
    height: 18px;
    padding: 0 5px;
    border-radius: var(--radius-inline);
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-secondary);
}

.search-panel__meta-tag--dialogue {
    background: var(--accent-bg);
    color: var(--accent-text);
}

.search-panel__meta-tag--alias {
    background: var(--status-warning-bg);
    color: var(--status-warning);
}

.search-panel__meta-tag--danger {
    background: var(--status-danger-bg);
    color: var(--status-danger);
}

.search-panel__meta-tag--ellipsis {
    display: inline-block;
    max-width: 100%;
    line-height: 18px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.search-panel__hit-snippet {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--text-sm);
    line-height: 1.58;
    color: var(--text-main);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    word-break: break-word;
}

.search-panel__mark {
    padding: 0 2px;
    border-radius: var(--radius-inline);
    background: color-mix(in srgb, var(--search-gold) 27%, transparent);
    color: inherit;
}

.search-panel__diff-del {
    padding: 0 2px;
    border-radius: var(--radius-inline);
    background: var(--diff-del-bg);
    color: var(--status-danger);
    text-decoration: line-through;
}

.search-panel__diff-ins {
    margin-inline-start: 2px;
    padding: 0 2px;
    border-radius: var(--radius-inline);
    background: var(--diff-add-bg);
    color: var(--status-success);
    text-decoration: none;
    border-bottom: 1.5px solid color-mix(in srgb, var(--status-success) 56%, transparent);
}

.search-panel__load-more {
    display: flex;
    justify-content: center;
    padding: var(--space-5) 0 var(--space-3);
}

.search-panel__empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-4);
    padding: 44px 20px;
    text-align: center;
}

.search-panel__empty-title {
    margin: 0;
    max-width: 30em;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
}

.search-panel__empty-hint {
    margin: 0;
    max-width: 30em;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.search-panel__footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-5);
    height: 32px;
    padding: 0 18px;
    background: var(--bg-sidebar);
    border-top: var(--border-w) solid var(--divider);
    font-size: var(--text-xs);
    color: var(--text-muted);
    flex-shrink: 0;
    white-space: nowrap;
    overflow: hidden;
}

.search-panel__footer-hint {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
}

.search-panel__footer-stats {
    flex-shrink: 0;
}

/* 600px / 390px 窄屏优雅收折：单栏列表 ⇄ 单栏三段语境详情（带返回按钮），0 横向溢出 */
@container search-panel (max-width: 720px) {
    .search-panel__header {
        padding: 12px 12px 10px;
        gap: 8px;
    }

    .search-panel__ctrl-btn {
        height: 32px;
        padding: 0 10px;
    }

    .search-panel__recents,
    .search-panel__divider,
    .search-panel--modal .search-panel__footer {
        display: none;
    }

    /* 分屏页约 510px 时输入框与三个动作仍在一行，更窄才折行。 */
    .search-panel--split .search-panel__search-row,
    .search-panel--split .search-panel__row-actions {
        gap: var(--space-3);
    }

    .search-panel--split .search-panel__search-row > .search-panel__input-box {
        flex-basis: 130px;
        min-height: 32px;
        height: 32px;
    }

    .search-panel--modal .search-panel__left {
        width: 100%;
        flex: 1 1 auto;
    }

    .search-panel--modal .search-panel__right {
        display: none;
    }

    .search-panel--modal.search-panel--narrow-detail .search-panel__left {
        display: none;
    }

    .search-panel--modal.search-panel--narrow-detail .search-panel__right {
        display: flex;
        width: 100%;
    }

    .search-panel--modal.search-panel--narrow-detail :deep(.search-preview__narrow-bar) {
        display: flex;
    }

    .search-panel--modal.search-panel--narrow-detail :deep(.search-preview__counter--desktop) {
        display: none;
    }
}

@container search-panel (max-width: 460px) {
    .search-panel__footer {
        display: none;
    }
}

@media (prefers-reduced-motion: reduce) {
    .search-panel__recent-chip,
    .search-panel__input-box,
    .search-panel__clear-btn,
    .search-panel__ctrl-btn,
    .search-panel__expand,
    .search-panel__link-btn,
    .search-panel__undo-btn,
    .search-panel__scope-btn,
    .search-panel__hit-row,
    .search-panel__checkbox {
        transition: none;
    }
}
</style>
