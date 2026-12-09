<script setup lang="ts">
/**
 * 小说站发现页（首页 `/`、搜索页 `/search?q=`、标签页 `/?tag=`）第 1 轮可交互原型。
 * 复用 `w00062-t01` 站点外壳组件（去除“分类”空入口），界面状态完全由 `model.ts` 纯函数计算得出。
 */
import {Button, EmptyState, IconButton, Tooltip} from "@notnotype/nb-ui/components";
import {computed, nextTick, onBeforeUnmount, onMounted, ref} from "vue";

import {useLabAppearanceSync} from "../w00062-t01/appearance";
import NovelsShellBottomTabs from "../w00062-t01/NovelsShellBottomTabs.vue";
import NovelsShellBrandMark from "../w00062-t01/NovelsShellBrandMark.vue";
import NovelsShellFooter from "../w00062-t01/NovelsShellFooter.vue";
import NovelsShellHeader from "../w00062-t01/NovelsShellHeader.vue";
import NovelsShellUserMenu from "../w00062-t01/NovelsShellUserMenu.vue";
import {SITE_FOOTER_LINKS} from "../w00062-t01/samples";
import NovelsDiscoverCard from "./NovelsDiscoverCard.vue";
import NovelsDiscoverFilters from "./NovelsDiscoverFilters.vue";
import NovelsDiscoverResume from "./NovelsDiscoverResume.vue";
import {
    AI_DISCLOSURE_LABELS,
    clearDiscoverQuery,
    clearPanelFilters,
    countActivePanelControls,
    DEFAULT_PAGE_LIMIT,
    getLatestReadingRecord,
    getSortedReadingRecords,
    hasAnyActiveFilter,
    isSearchContext,
    isTagContext,
    normalizeQueryText,
    queryDiscoverWorks,
    removeReadingRecord,
    restoreReadingRecord,
    SERIAL_STATUS_LABELS,
    SORT_LABELS,
    type AiDisclosure,
    type DiscoverLatencyMs,
    type DiscoverNavTarget,
    type DiscoverQuery,
    type DiscoverRole,
    type DiscoverSort,
    type DiscoverViewState,
    type DiscoverWork,
    type ReadingRecord,
    type ResumeViewMode,
    type SerialStatus,
} from "./model";
import {
    DISCOVER_MOBILE_TABS,
    DISCOVER_NAV_ITEMS,
    DISCOVER_USER,
    DISCOVER_USER_FOOTER_ITEMS,
    DISCOVER_USER_MENU_ITEMS,
    INITIAL_READING_RECORDS,
    SAMPLE_DISCOVER_WORKS,
} from "./samples";

interface ActiveChip {
    readonly id: "tag" | "serial" | "ai" | "sort";
    readonly label: string;
    readonly removeAriaLabel: string;
}

const COMPACT_BREAKPOINT = 720;
const SKELETON_COUNT = 6;

const props = withDefaults(
    defineProps<{
        readonly initialQuery?: string;
        readonly initialTag?: string;
        readonly initialSerialStatus?: SerialStatus | null;
        readonly initialAiDisclosure?: AiDisclosure | null;
        readonly initialSort?: DiscoverSort;
        readonly initialFiltersOpen?: boolean;
        readonly initialResumeMode?: ResumeViewMode;
        readonly initialViewState?: DiscoverViewState;
        readonly initialRole?: DiscoverRole;
        readonly initialLatencyMs?: DiscoverLatencyMs;
    }>(),
    {
        initialQuery: "",
        initialTag: "",
        initialSerialStatus: null,
        initialAiDisclosure: null,
        initialSort: "updated",
        initialFiltersOpen: false,
        initialResumeMode: "multi",
        initialViewState: "ready",
        initialRole: "user",
        initialLatencyMs: 0,
    },
);

const emit = defineEmits<{
    (event: "navigate", target: DiscoverNavTarget): void;
}>();

const rootRef = ref<HTMLElement | null>(null);
const scrollRef = ref<HTMLElement | null>(null);
const {appearance, setAppearance} = useLabAppearanceSync(rootRef);

const isCompact = ref(false);
const shellScrolled = ref(false);
const role = ref<DiscoverRole>(props.initialRole);
const latencyMs = ref<DiscoverLatencyMs>(props.initialLatencyMs);
const viewState = ref<DiscoverViewState>(props.initialViewState);
const filtersOpen = ref(false);
const lastNavTarget = ref<DiscoverNavTarget | null>(null);

const query = ref<DiscoverQuery>({
    q: normalizeQueryText(props.initialQuery),
    tag: normalizeQueryText(props.initialTag),
    serialStatus: props.initialSerialStatus,
    aiDisclosure: props.initialAiDisclosure,
    sort: props.initialSort,
    cursor: null,
    limit: DEFAULT_PAGE_LIMIT,
});
const searchDraft = ref(query.value.q);

function seedRecords(mode: ResumeViewMode): ReadingRecord[] {
    if (mode === "none") return [];
    if (mode === "single") return INITIAL_READING_RECORDS.slice(0, 1);
    return [...INITIAL_READING_RECORDS];
}

const resumeMode = ref<ResumeViewMode>(props.initialResumeMode);
const readingRecords = ref<ReadingRecord[]>(seedRecords(props.initialResumeMode));
const lastRemovedRecord = ref<ReadingRecord | null>(null);
/**
 * 槽位生命周期与记录数组解耦：
 * - 首帧无本地记录时为 false，首页顶部零留白；
 * - 首帧有记录时为 true，并在当前首页会话移除最后一条后维持 true 以展示等高撤销回执（下方列表位移为 0）；
 * - 切往搜索/标签页或回到首页时若记录已空，自动复位为 false。
 */
const resumeSlotActive = ref(props.initialResumeMode !== "none");

const initialPage = queryDiscoverWorks(SAMPLE_DISCOVER_WORKS, query.value);
const works = ref<readonly DiscoverWork[]>(props.initialViewState === "empty-catalog" ? [] : initialPage.items);
const total = ref(props.initialViewState === "empty-catalog" ? 0 : initialPage.total);
const nextCursor = ref<string | null>(props.initialViewState === "empty-catalog" ? null : initialPage.nextCursor);
const loadingMore = ref(false);
const listGeneration = ref(0);
const animateFromIndex = ref<number | null>(null);

let pendingTimer: ReturnType<typeof setTimeout> | null = null;
let resizeObserver: ResizeObserver | null = null;
let openRafId: number | null = null;

const currentUser = computed(() => (role.value === "user" ? DISCOVER_USER : null));
const normalizedQ = computed(() => normalizeQueryText(query.value.q));
const normalizedTag = computed(() => normalizeQueryText(query.value.tag));
const inSearchMode = computed(() => isSearchContext(query.value));
const inTagMode = computed(() => isTagContext(query.value));
const activePanelCount = computed(() => countActivePanelControls(query.value));
const anyActiveFilter = computed(() => hasAnyActiveFilter(query.value));

const sortedRecords = computed(() => getSortedReadingRecords(readingRecords.value));
const primaryRecord = computed(() => getLatestReadingRecord(sortedRecords.value));
const otherRecords = computed(() => sortedRecords.value.slice(1));
const resumeHydrating = computed(() => resumeMode.value === "hydrating");
const showResumeSlot = computed(
    () => !inSearchMode.value && !inTagMode.value && resumeSlotActive.value && (resumeHydrating.value || primaryRecord.value !== null || lastRemovedRecord.value !== null),
);

const headingText = computed(() => {
    if (inSearchMode.value) return `搜索“${normalizedQ.value}”`;
    if (inTagMode.value) return `#${normalizedTag.value}`;
    return SORT_LABELS[query.value.sort];
});

const summaryText = computed(() => {
    if (viewState.value === "loading") return "正在加载…";
    if (viewState.value === "error") return "作品列表加载失败";
    if (inSearchMode.value) return `找到 ${total.value} 部作品 · 搜索“${normalizedQ.value}”`;
    if (anyActiveFilter.value) return `找到 ${total.value} 部作品`;
    return `共 ${total.value} 部作品`;
});

const activeChips = computed<ActiveChip[]>(() => {
    const chips: ActiveChip[] = [];
    if (normalizedTag.value !== "") {
        chips.push({
            id: "tag",
            label: `#${normalizedTag.value}`,
            removeAriaLabel: `移除标签筛选 ${normalizedTag.value}`,
        });
    }
    if (query.value.serialStatus !== null) {
        const label = query.value.serialStatus === "hiatus" ? "暂停" : SERIAL_STATUS_LABELS[query.value.serialStatus];
        chips.push({
            id: "serial",
            label,
            removeAriaLabel: `移除状态筛选 ${label}`,
        });
    }
    if (query.value.aiDisclosure !== null) {
        const label = AI_DISCLOSURE_LABELS[query.value.aiDisclosure];
        chips.push({
            id: "ai",
            label,
            removeAriaLabel: `移除标注筛选 ${label}`,
        });
    }
    if (query.value.sort !== "updated") {
        const label = SORT_LABELS[query.value.sort];
        chips.push({
            id: "sort",
            label,
            removeAriaLabel: `恢复默认排序，当前为 ${label}`,
        });
    }
    return chips;
});

const stageKey = computed(() => {
    if (viewState.value === "loading") return "loading";
    if (viewState.value === "error") return "error";
    if (viewState.value === "empty-catalog") return "empty-catalog";
    if (works.value.length === 0) return "empty-match";
    return "list";
});

function clearPendingTimer(): void {
    if (pendingTimer !== null) {
        clearTimeout(pendingTimer);
        pendingTimer = null;
    }
}

function syncResumeSlotOnRouteBoundary(): void {
    if (resumeMode.value === "hydrating") return;
    if (readingRecords.value.length === 0) {
        resumeSlotActive.value = false;
        lastRemovedRecord.value = null;
    }
}

function runQuery(nextQuery: DiscoverQuery, options: {append?: boolean; animate?: boolean} = {}): void {
    const append = options.append ?? false;
    const animate = options.animate ?? true;
    clearPendingTimer();
    query.value = nextQuery;

    const commit = () => {
        const page = queryDiscoverWorks(SAMPLE_DISCOVER_WORKS, nextQuery);
        if (append) {
            const previousLength = works.value.length;
            works.value = [...works.value, ...page.items];
            animateFromIndex.value = animate ? previousLength : null;
        } else {
            works.value = page.items;
            listGeneration.value += 1;
            animateFromIndex.value = animate ? 0 : null;
        }
        total.value = page.total;
        nextCursor.value = page.nextCursor;
        loadingMore.value = false;
        viewState.value = "ready";
    };

    if (latencyMs.value === 0) {
        commit();
        return;
    }

    if (append) loadingMore.value = true;
    else viewState.value = "loading";

    pendingTimer = setTimeout(() => {
        pendingTimer = null;
        commit();
    }, latencyMs.value);
}

function recordNavigation(target: DiscoverNavTarget): void {
    lastNavTarget.value = target;
    emit("navigate", target);
}

function handleGoHome(): void {
    syncResumeSlotOnRouteBoundary();
    searchDraft.value = "";
    runQuery(clearDiscoverQuery(DEFAULT_PAGE_LIMIT));
    recordNavigation({kind: "home", label: "首页 /"});
    scrollRef.value?.scrollTo({top: 0});
}

function handleSearchSubmit(raw: string): void {
    const normalized = normalizeQueryText(raw);
    searchDraft.value = normalized;
    syncResumeSlotOnRouteBoundary();
    runQuery({
        ...query.value,
        q: normalized,
        cursor: null,
    });
}

function handleSortUpdate(sort: DiscoverSort): void {
    if (sort === query.value.sort) return;
    runQuery({...query.value, sort, cursor: null});
}

function handleSerialUpdate(serialStatus: SerialStatus | null): void {
    if (serialStatus === query.value.serialStatus) return;
    runQuery({...query.value, serialStatus, cursor: null});
}

function handleAiUpdate(aiDisclosure: AiDisclosure | null): void {
    if (aiDisclosure === query.value.aiDisclosure) return;
    runQuery({...query.value, aiDisclosure, cursor: null});
}

function handleResetPanelFilters(): void {
    runQuery(clearPanelFilters(query.value));
}

function handleRemoveChip(id: ActiveChip["id"]): void {
    if (id === "tag") {
        syncResumeSlotOnRouteBoundary();
        runQuery({...query.value, tag: "", cursor: null});
    } else if (id === "serial") {
        runQuery({...query.value, serialStatus: null, cursor: null});
    } else if (id === "ai") {
        runQuery({...query.value, aiDisclosure: null, cursor: null});
    } else {
        runQuery({...query.value, sort: "updated", cursor: null});
    }
}

function handleClearAllFilters(): void {
    syncResumeSlotOnRouteBoundary();
    searchDraft.value = "";
    runQuery(clearDiscoverQuery(DEFAULT_PAGE_LIMIT));
}

function handleToggleTag(tag: string): void {
    const nextTag = query.value.tag === tag ? "" : tag;
    syncResumeSlotOnRouteBoundary();
    runQuery({...query.value, tag: nextTag, cursor: null});
}

function handleLoadMore(): void {
    if (nextCursor.value === null || loadingMore.value) return;
    runQuery({...query.value, cursor: nextCursor.value}, {append: true, animate: true});
}

function handleRetry(): void {
    runQuery({...query.value, cursor: null}, {append: false, animate: true});
}

function handleFocusSearch(): void {
    const root = rootRef.value;
    if (!root) return;
    if (isCompact.value) {
        const trigger = root.querySelector<HTMLElement>("[data-shell-action='open-mobile-search']");
        trigger?.click();
        return;
    }
    const input = root.querySelector<HTMLInputElement>("[data-shell-search-input] input, input[data-shell-search-input]");
    if (input) {
        input.focus();
        input.select();
    }
}

function handleOpenRecord(record: ReadingRecord): void {
    recordNavigation({
        kind: "reader",
        workId: record.workId,
        chapterId: record.position.chapterId,
        label: `${record.workTitle} · ${record.chapterLabel}`,
    });
}

function handleRemoveRecord(workId: string): void {
    const removed = readingRecords.value.find((item) => item.workId === workId) ?? null;
    readingRecords.value = removeReadingRecord(readingRecords.value, workId);
    lastRemovedRecord.value = removed;
    if (readingRecords.value.length === 0) {
        resumeMode.value = "none";
    } else if (readingRecords.value.length === 1) {
        resumeMode.value = "single";
    }
}

function handleUndoRemove(): void {
    if (lastRemovedRecord.value === null) return;
    readingRecords.value = restoreReadingRecord(readingRecords.value, lastRemovedRecord.value);
    lastRemovedRecord.value = null;
    resumeSlotActive.value = true;
    resumeMode.value = readingRecords.value.length > 1 ? "multi" : "single";
}

function handleOpenWork(workId: string): void {
    const target = SAMPLE_DISCOVER_WORKS.find((item) => item.id === workId);
    recordNavigation({
        kind: "work",
        workId,
        label: target?.title ?? workId,
    });
}

function handleShellAction(id: string): void {
    if (id === "home") {
        handleGoHome();
    } else if (id === "shelf") {
        recordNavigation({kind: "shelf", label: "我的书架 /me/shelf"});
    } else if (id === "me") {
        recordNavigation({kind: "me", label: "个人中心 /me"});
    } else if (id === "write") {
        recordNavigation({kind: "write", label: "创作中心 /studio"});
    } else if (id === "logout") {
        role.value = "guest";
        recordNavigation({kind: "login", label: "已退出为访客"});
    }
}

function handleFooterClick(id: string): void {
    const found = SITE_FOOTER_LINKS.find((item) => item.id === id);
    recordNavigation({kind: "footer", id, label: found?.label ?? id});
}

function onShellScroll(): void {
    shellScrolled.value = (scrollRef.value?.scrollTop ?? 0) > 4;
}

function shouldAnimateCard(index: number): boolean {
    return animateFromIndex.value !== null && index >= animateFromIndex.value;
}

function cardEnterIndex(index: number): number {
    return animateFromIndex.value === null ? 0 : Math.max(0, index - animateFromIndex.value);
}

function setViewState(next: DiscoverViewState): void {
    clearPendingTimer();
    loadingMore.value = false;
    viewState.value = next;
    if (next === "empty-catalog") {
        works.value = [];
        total.value = 0;
        nextCursor.value = null;
    } else if (next === "ready") {
        const page = queryDiscoverWorks(SAMPLE_DISCOVER_WORKS, {...query.value, cursor: null});
        works.value = page.items;
        total.value = page.total;
        nextCursor.value = page.nextCursor;
        listGeneration.value += 1;
        animateFromIndex.value = 0;
    }
}

function setResumeMode(mode: ResumeViewMode): void {
    resumeMode.value = mode;
    lastRemovedRecord.value = null;
    readingRecords.value = seedRecords(mode);
    resumeSlotActive.value = mode !== "none";
}

function applyQuickSearch(term: string): void {
    handleSearchSubmit(term);
}

function updateCompactFlag(): void {
    const width = rootRef.value?.clientWidth ?? 0;
    if (width > 0) isCompact.value = width <= COMPACT_BREAKPOINT;
}

onMounted(() => {
    updateCompactFlag();
    if (typeof ResizeObserver !== "undefined" && rootRef.value) {
        resizeObserver = new ResizeObserver(() => {
            updateCompactFlag();
        });
        resizeObserver.observe(rootRef.value);
    }
    if (props.initialFiltersOpen) {
        void nextTick(() => {
            openRafId = requestAnimationFrame(() => {
                openRafId = null;
                updateCompactFlag();
                filtersOpen.value = true;
            });
        });
    }
});

onBeforeUnmount(() => {
    clearPendingTimer();
    resizeObserver?.disconnect();
    if (openRafId !== null) cancelAnimationFrame(openRafId);
});

defineExpose({
    viewState,
    resumeMode,
    latencyMs,
    role,
    lastNavTarget,
    setViewState,
    setResumeMode,
    applyQuickSearch,
    clearAll: handleClearAllFilters,
});
</script>

<template>
    <div
        ref="rootRef"
        class="nd-app"
        data-novels-discover
        :data-discover-mode="inSearchMode ? 'search' : inTagMode ? 'tag' : 'home'"
        :data-discover-state="stageKey"
    >
        <div class="nd-frame">
            <div ref="scrollRef" class="nd-scroll nb-ui-scrollbar-thin nb-ui-scrollbar-stable" @scroll.passive="onShellScroll">
                <NovelsShellHeader
                    brand-title="NeuroBook"
                    brand-sub="小说"
                    brand-aria-label="NeuroBook 小说首页"
                    :nav-items="DISCOVER_NAV_ITEMS"
                    :active-nav-id="!inSearchMode && !inTagMode ? 'home' : ''"
                    :search-query="searchDraft"
                    search-placeholder="搜索书名、简介或作者…"
                    mobile-nav="tabs"
                    :loading="viewState === 'loading' || loadingMore"
                    :progress="viewState === 'loading' || loadingMore ? 68 : 0"
                    :scrolled="shellScrolled"
                    @brand-click="handleGoHome"
                    @navigate="handleShellAction"
                    @update:search-query="searchDraft = $event"
                    @search-submit="handleSearchSubmit"
                >
                    <template #brand-mark>
                        <NovelsShellBrandMark decorative />
                    </template>

                    <template #actions>
                        <Tooltip text="书架" side="bottom">
                            <IconButton
                                icon-class="i-lucide-bookmark"
                                size="md"
                                aria-label="书架"
                                data-shell-action="header-shelf"
                                @click="handleShellAction('shelf')"
                            />
                        </Tooltip>
                        <Button
                            variant="subtle"
                            size="md"
                            icon-class="i-lucide-pen-line"
                            data-shell-action="header-write"
                            @click="handleShellAction('write')"
                        >
                            写作
                        </Button>
                    </template>

                    <template #user>
                        <NovelsShellUserMenu
                            :user="currentUser"
                            :items="DISCOVER_USER_MENU_ITEMS"
                            :footer-items="DISCOVER_USER_FOOTER_ITEMS"
                            :appearance="appearance"
                            trigger-tag="header-user"
                            @select="handleShellAction"
                            @update:appearance="setAppearance"
                            @login="role = 'user'"
                        />
                    </template>
                </NovelsShellHeader>

                <main class="nd-main">
                    <div class="nd-container">
                        <NovelsDiscoverResume
                            v-if="showResumeSlot"
                            :primary-record="primaryRecord"
                            :other-records="otherRecords"
                            :last-removed="lastRemovedRecord"
                            :hydrating="resumeHydrating"
                            @open-record="handleOpenRecord"
                            @remove-record="handleRemoveRecord"
                            @undo-remove="handleUndoRemove"
                        />

                        <section aria-labelledby="nd-catalog-heading" class="nd-catalog">
                            <header class="nd-toolbar select-none">
                                <h1 id="nd-catalog-heading" class="nd-heading" data-discover-heading>
                                    {{ headingText }}
                                </h1>
                                <NovelsDiscoverFilters
                                    :sort="query.sort"
                                    :serial-status="query.serialStatus"
                                    :ai-disclosure="query.aiDisclosure"
                                    :active-count="activePanelCount"
                                    :total="total"
                                    :open="filtersOpen"
                                    :compact="isCompact"
                                    @update:open="filtersOpen = $event"
                                    @update:sort="handleSortUpdate"
                                    @update:serial-status="handleSerialUpdate"
                                    @update:ai-disclosure="handleAiUpdate"
                                    @reset="handleResetPanelFilters"
                                />
                            </header>

                            <div class="nd-summary-row select-none">
                                <span
                                    class="nd-summary-text tabular-nums"
                                    role="status"
                                    aria-live="polite"
                                    data-discover-summary
                                >
                                    {{ summaryText }}
                                </span>

                                <div
                                    v-if="activeChips.length > 0"
                                    class="nd-active-chips"
                                    aria-label="已选筛选条件"
                                    data-discover-active-chips
                                >
                                    <Button
                                        v-for="chip in activeChips"
                                        :key="chip.id"
                                        variant="subtle"
                                        size="xs"
                                        class="nd-active-chip"
                                        :aria-label="chip.removeAriaLabel"
                                        :data-discover-chip="chip.id"
                                        @click="handleRemoveChip(chip.id)"
                                    >
                                        <span>{{ chip.label }}</span>
                                        <span class="i-lucide-x nd-active-chip__close" aria-hidden="true" />
                                    </Button>
                                </div>

                                <Button
                                    v-if="anyActiveFilter"
                                    variant="ghost"
                                    size="xs"
                                    class="nd-clear-btn"
                                    data-discover-action="clear-filters"
                                    @click="handleClearAllFilters"
                                >
                                    清除筛选
                                </Button>
                            </div>

                            <div class="nd-catalog-rule" aria-hidden="true" />

                            <Transition name="nd-stage-fade" mode="out-in">
                                <div
                                    v-if="stageKey === 'loading'"
                                    key="loading"
                                    class="nd-grid"
                                    role="status"
                                    aria-live="polite"
                                    aria-busy="true"
                                    data-discover-loading
                                >
                                    <span class="sr-only">正在加载作品列表</span>
                                    <NovelsDiscoverCard
                                        v-for="idx in SKELETON_COUNT"
                                        :key="idx"
                                        skeleton
                                        :compact="isCompact"
                                    />
                                </div>

                                <div
                                    v-else-if="stageKey === 'error'"
                                    key="error"
                                    class="nd-state-box"
                                    role="alert"
                                    data-discover-error
                                >
                                    <EmptyState title="作品列表加载失败">
                                        <template #icon>
                                            <span class="i-lucide-alert-circle nd-error-icon" aria-hidden="true" />
                                        </template>
                                        <template #action>
                                            <Button
                                                variant="secondary"
                                                size="md"
                                                icon-class="i-lucide-rotate-cw"
                                                data-discover-action="retry"
                                                @click="handleRetry"
                                            >
                                                重试
                                            </Button>
                                        </template>
                                    </EmptyState>
                                </div>

                                <div
                                    v-else-if="stageKey === 'empty-catalog'"
                                    key="empty-catalog"
                                    class="nd-state-box"
                                    data-discover-empty-catalog
                                >
                                    <EmptyState icon-class="i-lucide-book-open" title="暂无公开作品">
                                        <template #action>
                                            <Button
                                                variant="secondary"
                                                size="md"
                                                icon-class="i-lucide-pen-line"
                                                @click="handleShellAction('write')"
                                            >
                                                去写作
                                            </Button>
                                        </template>
                                    </EmptyState>
                                </div>

                                <div
                                    v-else-if="stageKey === 'empty-match'"
                                    key="empty-match"
                                    class="nd-state-box"
                                    data-discover-empty
                                >
                                    <EmptyState icon-class="i-lucide-search-x" title="没有符合条件的作品">
                                        <template #action>
                                            <div class="nd-empty-actions">
                                                <Button
                                                    variant="secondary"
                                                    size="md"
                                                    data-discover-action="empty-clear"
                                                    @click="handleClearAllFilters"
                                                >
                                                    清除筛选
                                                </Button>
                                                <Button
                                                    variant="ghost"
                                                    size="md"
                                                    icon-class="i-lucide-search"
                                                    data-discover-action="empty-edit-search"
                                                    @click="handleFocusSearch"
                                                >
                                                    修改搜索词
                                                </Button>
                                            </div>
                                        </template>
                                    </EmptyState>
                                </div>

                                <div v-else key="list" data-discover-list-wrap>
                                    <div class="nd-grid" data-discover-grid>
                                        <NovelsDiscoverCard
                                            v-for="(work, index) in works"
                                            :key="`${listGeneration}-${work.id}`"
                                            :work="work"
                                            :highlight-query="normalizedQ"
                                            :active-tag="normalizedTag"
                                            :compact="isCompact"
                                            :animate-enter="shouldAnimateCard(index)"
                                            :enter-index="cardEnterIndex(index)"
                                            @open-work="handleOpenWork"
                                            @select-tag="handleToggleTag"
                                        />
                                    </div>

                                    <div class="nd-more-row select-none">
                                        <Button
                                            v-if="nextCursor !== null"
                                            variant="secondary"
                                            size="md"
                                            :loading="loadingMore"
                                            data-discover-action="load-more"
                                            @click="handleLoadMore"
                                        >
                                            加载更多
                                        </Button>
                                        <span v-else class="nd-end-note tabular-nums" data-discover-end-note>
                                            已显示全部 {{ total }} 部
                                        </span>
                                    </div>
                                </div>
                            </Transition>
                        </section>
                    </div>
                </main>

                <NovelsShellFooter
                    brand-label="NeuroBook 小说"
                    :links="SITE_FOOTER_LINKS"
                    @link-click="handleFooterClick"
                />
            </div>

            <NovelsShellBottomTabs
                :items="DISCOVER_MOBILE_TABS"
                active-id="home"
                @select="handleShellAction"
            />
        </div>
    </div>
</template>

<style scoped>
.nd-app {
    container-name: ns-shell;
    container-type: inline-size;
    position: relative;
    width: 100%;
    height: 100%;
    min-height: 100%;
    background-color: var(--bg-main);
    color: var(--text-main);
    font-family: var(--font-ui);
    overflow: clip;
}

.nd-frame {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
}

.nd-scroll {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    width: 100%;
    min-height: 0;
    overflow-x: clip;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
}

.nd-main {
    flex: 1 0 auto;
    min-width: 0;
}

.nd-container {
    box-sizing: border-box;
    width: 100%;
    max-width: 1160px;
    margin-inline: auto;
    padding: 28px 24px 56px;
}

.nd-catalog {
    min-width: 0;
}

.nd-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-5);
    height: 34px;
    min-width: 0;
}

.nd-heading {
    margin: 0;
    min-width: 0;
    overflow: hidden;
    color: var(--page-ink);
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-medium);
    line-height: 24px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 摘要与活跃条件轨定高 36px（含外扩焦点环垂直余量），任何筛选增减都不推高列表。 */
.nd-summary-row {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: var(--space-4);
    height: 36px;
    margin-top: var(--space-2);
    margin-bottom: var(--space-3);
    min-width: 0;
}

.nd-summary-text {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 20px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.nd-active-chips {
    display: flex;
    flex: 1 1 0;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    padding-block: var(--space-2);
    overflow-x: auto;
    scrollbar-width: none;
}

.nd-active-chips::-webkit-scrollbar {
    display: none;
}

.nd-active-chip {
    flex: none;
    gap: var(--space-2);
}

.nd-active-chip__close {
    width: 12px;
    height: 12px;
    color: var(--text-muted);
}

.nd-clear-btn {
    flex: none;
    margin-left: auto;
}

.nd-catalog-rule {
    height: var(--border-w);
    background-color: var(--page-rule);
}

.nd-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: 44px;
    row-gap: 0;
    min-width: 0;
}

.nd-state-box {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 360px;
    padding: var(--space-7);
}

.nd-error-icon {
    width: 22px;
    height: 22px;
    color: var(--status-danger);
}

.nd-empty-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: var(--space-4);
}

.nd-more-row {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: center;
    height: 64px;
    padding-top: var(--space-6);
}

.nd-end-note {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 20px;
}

.nd-stage-fade-enter-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.nd-stage-fade-leave-active {
    transition: opacity var(--motion-fast) var(--ease-dialog-leave);
}

.nd-stage-fade-enter-from,
.nd-stage-fade-leave-to {
    opacity: 0;
}

@container ns-shell (max-width: 960px) {
    .nd-container {
        padding-inline: 20px;
    }

    .nd-grid {
        column-gap: 32px;
    }
}

@container ns-shell (max-width: 720px) {
    .nd-container {
        padding: 16px 16px 36px;
    }

    .nd-grid {
        grid-template-columns: minmax(0, 1fr);
    }

    .nd-summary-row {
        gap: var(--space-3);
    }

    .nd-state-box {
        min-height: 300px;
        padding: var(--space-6);
    }
}
</style>
