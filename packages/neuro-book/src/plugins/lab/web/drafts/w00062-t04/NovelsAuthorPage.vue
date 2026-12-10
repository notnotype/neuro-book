<script setup lang="ts">
/**
 * 小说站“作者公开主页”（`/authors/<username>`）第 1 轮可交互原型。
 * 复用 `w00062-t01` 站点外壳、`w00062-t03` 作品样本与封面资源，
 * 所有状态推导、排序与偏移游标分页均交由 `model.ts` 纯函数完成。
 */
import {Button, EmptyState, IconButton, SegmentedControl, Skeleton, Tooltip} from "@notnotype/nb-ui/components";
import type {SegmentedControlOption, SegmentedControlValue} from "@notnotype/nb-ui/components";
import {computed, onBeforeUnmount, onMounted, ref, watch} from "vue";

import {useLabAppearanceSync} from "../w00062-t01/appearance";
import NovelsShellBottomTabs from "../w00062-t01/NovelsShellBottomTabs.vue";
import NovelsShellBrandMark from "../w00062-t01/NovelsShellBrandMark.vue";
import NovelsShellFooter from "../w00062-t01/NovelsShellFooter.vue";
import NovelsShellHeader from "../w00062-t01/NovelsShellHeader.vue";
import NovelsShellUserMenu from "../w00062-t01/NovelsShellUserMenu.vue";
import {SITE_FOOTER_LINKS} from "../w00062-t01/samples";
import NovelsAuthorHeader from "./NovelsAuthorHeader.vue";
import NovelsAuthorWorkCard from "./NovelsAuthorWorkCard.vue";
import {
    AUTHOR_PAGE_SIZE,
    AUTHOR_SORT_OPTIONS,
    paginateAuthorWorks,
    resolveAuthorPageState,
    resolveSortTransitionDirection,
    type AuthorLoadState,
    type AuthorNavTarget,
    type AuthorPageLatencyMs,
    type AuthorRecord,
    type AuthorViewerRole,
    type AuthorWorkCountPreset,
    type AuthorWorksSort,
    type DiscoverWork,
} from "./model";
import {
    buildSampleAuthorWorks,
    DISCOVER_MOBILE_TABS,
    DISCOVER_NAV_ITEMS,
    DISCOVER_USER_FOOTER_ITEMS,
    DISCOVER_USER_MENU_ITEMS,
    SAMPLE_AUTHOR_DEFAULT,
    SAMPLE_AUTHOR_LONG,
    SAMPLE_OWNER_SHELL_USER,
    UNKNOWN_AUTHOR_USERNAME,
} from "./samples";

const COMPACT_BREAKPOINT = 720;
const SKELETON_CARD_COUNT = AUTHOR_PAGE_SIZE;

const props = withDefaults(
    defineProps<{
        readonly initialViewer?: AuthorViewerRole;
        readonly initialWorkCount?: AuthorWorkCountPreset;
        readonly initialHasBio?: boolean;
        readonly initialUnknownAuthor?: boolean;
        readonly initialProfileVariant?: "default" | "long";
        readonly initialLoadState?: AuthorLoadState;
        readonly initialSort?: AuthorWorksSort;
        readonly initialLatencyMs?: AuthorPageLatencyMs;
    }>(),
    {
        initialViewer: "guest",
        initialWorkCount: 12,
        initialHasBio: true,
        initialUnknownAuthor: false,
        initialProfileVariant: "default",
        initialLoadState: "ready",
        initialSort: "updated",
        initialLatencyMs: 0,
    },
);

const emit = defineEmits<{
    (event: "navigate", target: AuthorNavTarget): void;
}>();

const rootRef = ref<HTMLElement | null>(null);
const scrollRef = ref<HTMLElement | null>(null);
const {appearance, setAppearance} = useLabAppearanceSync(rootRef);

const isCompact = ref(false);
const shellScrolled = ref(false);
const searchDraft = ref("");

const viewer = ref<AuthorViewerRole>(props.initialViewer);
const workCountPreset = ref<AuthorWorkCountPreset>(props.initialWorkCount);
const hasBio = ref(props.initialHasBio);
const unknownAuthor = ref(props.initialUnknownAuthor);
const loadState = ref<AuthorLoadState>(props.initialLoadState);
const sort = ref<AuthorWorksSort>(props.initialSort);
const latencyMs = ref<AuthorPageLatencyMs>(props.initialLatencyMs);

const loadingMore = ref(false);
const visibleWorks = ref<readonly DiscoverWork[]>([]);
const totalWorks = ref(0);
const nextCursor = ref<string | null>(null);
const lastNavTarget = ref<AuthorNavTarget | null>(null);

const headerGeneration = ref(0);
const animateHeader = ref(props.initialLoadState === "ready");
const listGeneration = ref(0);
const animateFromIndex = ref<number | null>(props.initialLoadState === "ready" ? 0 : null);
const enterDirection = ref<"up" | "left" | "right">("up");

let pendingTimer: ReturnType<typeof setTimeout> | null = null;
let resizeObserver: ResizeObserver | null = null;

const sortOptions: SegmentedControlOption[] = AUTHOR_SORT_OPTIONS.map((option) => ({
    value: option.value,
    label: option.label,
}));

const baseAuthorRecord = computed<AuthorRecord>(() =>
    props.initialProfileVariant === "long" ? SAMPLE_AUTHOR_LONG : SAMPLE_AUTHOR_DEFAULT,
);

const activeAuthorRecord = computed<AuthorRecord | null>(() => {
    if (unknownAuthor.value) return null;
    const base = baseAuthorRecord.value;
    return {
        ...base,
        bio: hasBio.value ? base.bio : "",
    };
});

const requestedUsername = computed(() =>
    unknownAuthor.value ? UNKNOWN_AUTHOR_USERNAME : baseAuthorRecord.value.username,
);

const sourceWorks = computed<DiscoverWork[]>(() => {
    if (activeAuthorRecord.value === null) return [];
    return buildSampleAuthorWorks(activeAuthorRecord.value, workCountPreset.value);
});

const resolution = computed(() =>
    resolveAuthorPageState({
        requestedUsername: requestedUsername.value,
        loadState: loadState.value,
        author: activeAuthorRecord.value,
        works: sourceWorks.value,
        viewer: viewer.value,
    }),
);

const currentShellUser = computed(() => {
    if (viewer.value !== "owner") return null;
    const base = baseAuthorRecord.value;
    return {
        ...SAMPLE_OWNER_SHELL_USER,
        id: `u-${base.username}`,
        username: base.username,
        displayName: base.accountDisplayName,
        initial: base.accountDisplayName.slice(-1),
    };
});

function clearPendingTimer(): void {
    if (pendingTimer !== null) {
        clearTimeout(pendingTimer);
        pendingTimer = null;
    }
}

function scheduleUpdate(task: () => void): void {
    clearPendingTimer();
    if (latencyMs.value === 0) {
        task();
        return;
    }
    pendingTimer = setTimeout(() => {
        pendingTimer = null;
        task();
    }, latencyMs.value);
}

function resetFirstPage(options: {readonly animate: boolean; readonly direction: "up" | "left" | "right"}): void {
    loadingMore.value = false;
    if (resolution.value.kind !== "ready") {
        visibleWorks.value = [];
        totalWorks.value = 0;
        nextCursor.value = null;
        return;
    }
    const page = paginateAuthorWorks(resolution.value.publicWorks, sort.value, null, AUTHOR_PAGE_SIZE);
    visibleWorks.value = page.items;
    totalWorks.value = page.total;
    nextCursor.value = page.nextCursor;
    if (options.animate) {
        enterDirection.value = options.direction;
        listGeneration.value += 1;
        animateFromIndex.value = 0;
    } else {
        animateFromIndex.value = null;
    }
}

resetFirstPage({animate: props.initialLoadState === "ready", direction: "up"});

watch(
    () => resolution.value.kind,
    (nextKind, prevKind) => {
        if (nextKind === "ready" && prevKind !== "ready") {
            animateHeader.value = true;
            headerGeneration.value += 1;
            resetFirstPage({animate: true, direction: "up"});
        }
    },
);

function recordNavigation(target: AuthorNavTarget): void {
    lastNavTarget.value = target;
    emit("navigate", target);
}

function handleSortChange(value: SegmentedControlValue): void {
    if (value !== "updated" && value !== "words") return;
    if (value === sort.value || resolution.value.kind !== "ready") return;
    const direction = resolveSortTransitionDirection(sort.value, value);
    sort.value = value;
    scheduleUpdate(() => {
        resetFirstPage({animate: true, direction});
    });
}

function handleLoadMore(): void {
    if (resolution.value.kind !== "ready" || nextCursor.value === null || loadingMore.value) return;
    const cursorToFetch = nextCursor.value;
    const currentWorks = resolution.value.publicWorks;
    const currentSort = sort.value;
    loadingMore.value = true;
    scheduleUpdate(() => {
        const page = paginateAuthorWorks(currentWorks, currentSort, cursorToFetch, AUTHOR_PAGE_SIZE);
        const startIndex = visibleWorks.value.length;
        visibleWorks.value = [...visibleWorks.value, ...page.items];
        totalWorks.value = page.total;
        nextCursor.value = page.nextCursor;
        enterDirection.value = "up";
        animateFromIndex.value = startIndex;
        loadingMore.value = false;
    });
}

function handleRetry(): void {
    clearPendingTimer();
    loadingMore.value = false;
    loadState.value = "loading";
    const delay = latencyMs.value > 0 ? latencyMs.value : 0;
    if (delay === 0) {
        loadState.value = "ready";
        return;
    }
    pendingTimer = setTimeout(() => {
        pendingTimer = null;
        loadState.value = "ready";
    }, delay);
}

function handleEditProfile(): void {
    recordNavigation({
        kind: "edit-profile",
        path: "/me/settings",
        label: "编辑主页 /me/settings",
    });
}

function handleOpenWork(workId: string): void {
    const found = visibleWorks.value.find((work) => work.id === workId);
    const title = found?.title ?? workId;
    recordNavigation({
        kind: "work",
        workId,
        path: `/works/${workId}`,
        label: `打开作品《${title}》`,
    });
}

function handleSelectTag(tag: string): void {
    recordNavigation({
        kind: "tag",
        tag,
        path: `/?tag=${encodeURIComponent(tag)}`,
        label: `标签筛选 #${tag}`,
    });
}

function handleGoHome(): void {
    recordNavigation({kind: "home", path: "/", label: "返回首页 /"});
}

function handleSearchSubmit(rawQuery: string): void {
    const query = rawQuery.trim();
    if (query === "") return;
    recordNavigation({
        kind: "search",
        query,
        path: `/search?q=${encodeURIComponent(query)}`,
        label: `搜索“${query}”`,
    });
}

function handleShellAction(id: string): void {
    if (id === "home") handleGoHome();
    else if (id === "shelf") recordNavigation({kind: "shelf", path: "/me/shelf", label: "我的书架 /me/shelf"});
    else if (id === "me") recordNavigation({kind: "me", path: "/me", label: "个人中心 /me"});
    else if (id === "write") recordNavigation({kind: "write", path: "/studio", label: "创作中心 /studio"});
    else if (id === "logout") {
        viewer.value = "guest";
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

function setViewer(next: AuthorViewerRole): void {
    viewer.value = next;
}

function setWorkCountPreset(next: AuthorWorkCountPreset): void {
    clearPendingTimer();
    const wasReady = resolution.value.kind === "ready";
    unknownAuthor.value = false;
    workCountPreset.value = next;
    if (wasReady && resolution.value.kind === "ready") {
        resetFirstPage({animate: true, direction: "up"});
    }
}

function setHasBio(next: boolean): void {
    hasBio.value = next;
}

function setUnknownAuthor(next: boolean): void {
    clearPendingTimer();
    unknownAuthor.value = next;
}

function setLoadState(next: AuthorLoadState): void {
    clearPendingTimer();
    loadingMore.value = false;
    loadState.value = next;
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
});

onBeforeUnmount(() => {
    clearPendingTimer();
    resizeObserver?.disconnect();
});

defineExpose({
    viewer,
    workCountPreset,
    hasBio,
    unknownAuthor,
    loadState,
    sort,
    latencyMs,
    lastNavTarget,
    setViewer,
    setWorkCountPreset,
    setHasBio,
    setUnknownAuthor,
    setLoadState,
});
</script>

<template>
    <div
        ref="rootRef"
        class="na-app"
        data-novels-author-page
        :data-author-state="resolution.kind"
        :data-author-viewer="viewer"
    >
        <div class="na-frame">
            <div ref="scrollRef" class="na-scroll nb-ui-scrollbar-thin nb-ui-scrollbar-stable" @scroll.passive="onShellScroll">
                <NovelsShellHeader
                    brand-title="NeuroBook"
                    brand-sub="小说"
                    brand-aria-label="NeuroBook 小说首页"
                    :nav-items="DISCOVER_NAV_ITEMS"
                    active-nav-id=""
                    :search-query="searchDraft"
                    search-placeholder="搜索书名、简介或作者…"
                    mobile-nav="tabs"
                    :loading="resolution.kind === 'loading' || loadingMore"
                    :progress="resolution.kind === 'loading' || loadingMore ? 68 : 0"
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
                            :user="currentShellUser"
                            :items="DISCOVER_USER_MENU_ITEMS"
                            :footer-items="DISCOVER_USER_FOOTER_ITEMS"
                            :appearance="appearance"
                            trigger-tag="header-user"
                            @select="handleShellAction"
                            @update:appearance="setAppearance"
                            @login="viewer = 'owner'"
                        />
                    </template>
                </NovelsShellHeader>

                <main class="na-main">
                    <Transition name="na-stage-fade" mode="out-in">
                        <div
                            v-if="resolution.kind === 'loading'"
                            key="loading"
                            class="na-container"
                            role="status"
                            aria-live="polite"
                            aria-busy="true"
                            data-author-loading
                        >
                            <span class="sr-only">正在加载作者主页</span>
                            <NovelsAuthorHeader skeleton />
                            <section class="na-catalog" aria-hidden="true">
                                <div class="na-catalog-bar">
                                    <Skeleton shape="text" width="88px" height="18px" />
                                    <Skeleton shape="block" width="148px" height="28px" class="na-sort-skeleton" />
                                </div>
                                <div class="na-catalog-rule" />
                                <div class="na-grid">
                                    <NovelsAuthorWorkCard
                                        v-for="idx in SKELETON_CARD_COUNT"
                                        :key="idx"
                                        skeleton
                                        :show-author="false"
                                        :compact="isCompact"
                                    />
                                </div>
                            </section>
                        </div>

                        <div
                            v-else-if="resolution.kind === 'error'"
                            key="error"
                            class="na-center-stage"
                            role="alert"
                            data-author-error
                        >
                            <EmptyState title="作者主页加载失败">
                                <template #icon>
                                    <span class="i-lucide-alert-circle na-error-icon" aria-hidden="true" />
                                </template>
                                <template #action>
                                    <Button
                                        variant="secondary"
                                        size="md"
                                        icon-class="i-lucide-rotate-cw"
                                        data-author-action="retry"
                                        @click="handleRetry"
                                    >
                                        重试
                                    </Button>
                                </template>
                            </EmptyState>
                        </div>

                        <div
                            v-else-if="resolution.kind === 'not-found'"
                            key="not-found"
                            class="na-center-stage"
                            data-author-not-found
                        >
                            <EmptyState
                                icon-class="i-lucide-file-question"
                                title="页面不存在"
                                :description="resolution.missingPath"
                            >
                                <template #action>
                                    <!-- nb-ui Button 暂不支持直接渲染为 <a> 链接（见 w00063 t20 已知缺口）。 -->
                                    <Button
                                        variant="primary"
                                        size="md"
                                        data-author-action="not-found-home"
                                        @click="handleGoHome"
                                    >
                                        返回首页
                                    </Button>
                                </template>
                            </EmptyState>
                        </div>

                        <div v-else key="ready" class="na-container" data-author-ready>
                            <NovelsAuthorHeader
                                :key="headerGeneration"
                                :author="resolution.author"
                                :can-edit="resolution.canEdit"
                                :animate-enter="animateHeader"
                                @edit="handleEditProfile"
                            />

                            <section class="na-catalog" aria-labelledby="na-works-heading">
                                <div class="na-catalog-bar select-none">
                                    <div class="na-catalog-heading-group">
                                        <h2 id="na-works-heading" class="na-catalog-title">公开作品</h2>
                                        <span
                                            class="na-catalog-count tabular-nums"
                                            role="status"
                                            aria-live="polite"
                                            data-author-total
                                        >
                                            共 {{ totalWorks }} 部
                                        </span>
                                    </div>

                                    <!-- 仅 1 部公开作品时隐藏无实际作用的排序控件，槽位定高保持工具行与首卡位置不变。 -->
                                    <div
                                        class="na-sort-slot"
                                        :class="{'is-visible': resolution.showSort}"
                                        :aria-hidden="!resolution.showSort"
                                        :inert="!resolution.showSort || undefined"
                                        data-author-sort-slot
                                    >
                                        <SegmentedControl
                                            :model-value="sort"
                                            :options="sortOptions"
                                            variant="raised"
                                            size="sm"
                                            aria-label="作品排序"
                                            data-author-sort
                                            @update:model-value="handleSortChange"
                                        />
                                    </div>
                                </div>

                                <div class="na-catalog-rule" aria-hidden="true" />

                                <div class="na-grid" data-author-works-grid>
                                    <NovelsAuthorWorkCard
                                        v-for="(work, index) in visibleWorks"
                                        :key="`${listGeneration}-${work.id}`"
                                        :work="work"
                                        :show-author="false"
                                        :compact="isCompact"
                                        :animate-enter="shouldAnimateCard(index)"
                                        :enter-direction="enterDirection"
                                        :enter-index="cardEnterIndex(index)"
                                        @open-work="handleOpenWork"
                                        @select-tag="handleSelectTag"
                                    />
                                </div>

                                <div class="na-more-row select-none">
                                    <Transition name="na-inline-fade" mode="out-in">
                                        <Button
                                            v-if="nextCursor !== null"
                                            key="more"
                                            variant="secondary"
                                            size="md"
                                            :loading="loadingMore"
                                            data-author-action="load-more"
                                            @click="handleLoadMore"
                                        >
                                            加载更多
                                        </Button>
                                        <span v-else key="end" class="na-end-note tabular-nums" data-author-end-note>
                                            已显示全部 {{ totalWorks }} 部
                                        </span>
                                    </Transition>
                                </div>
                            </section>
                        </div>
                    </Transition>
                </main>

                <NovelsShellFooter
                    brand-label="NeuroBook 小说"
                    :links="SITE_FOOTER_LINKS"
                    @link-click="handleFooterClick"
                />
            </div>

            <NovelsShellBottomTabs
                :items="DISCOVER_MOBILE_TABS"
                active-id=""
                @select="handleShellAction"
            />
        </div>
    </div>
</template>

<style scoped>
.na-app {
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

.na-frame {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
}

.na-scroll {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    width: 100%;
    min-height: 0;
    overflow-x: clip;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
}

.na-main {
    display: flex;
    flex: 1 0 auto;
    flex-direction: column;
    min-width: 0;
}

.na-container {
    box-sizing: border-box;
    width: 100%;
    max-width: 1160px;
    margin-inline: auto;
    padding: 36px 24px 56px;
}

.na-center-stage {
    box-sizing: border-box;
    display: flex;
    flex: 1 0 auto;
    align-items: center;
    justify-content: center;
    width: 100%;
    padding: var(--space-8) var(--space-6);
}

.na-error-icon {
    width: 22px;
    height: 22px;
    color: var(--status-danger);
}

.na-catalog {
    margin-top: 36px;
    min-width: 0;
}

.na-catalog-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-5);
    height: 34px;
    margin-bottom: var(--space-4);
    min-width: 0;
}

.na-catalog-heading-group {
    display: flex;
    align-items: baseline;
    gap: var(--space-5);
    min-width: 0;
}

.na-catalog-title {
    margin: 0;
    color: var(--page-ink);
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-medium);
    line-height: 24px;
    white-space: nowrap;
}

.na-catalog-count {
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 20px;
    white-space: nowrap;
}

.na-sort-slot {
    display: flex;
    flex: none;
    align-items: center;
    height: 34px;
    opacity: 0;
    visibility: hidden;
    pointer-events: none;
    transition-property: opacity, visibility;
    transition-duration: var(--motion-fast), var(--motion-fast);
    transition-timing-function: var(--ease-layout), step-end;
}

.na-sort-slot.is-visible {
    opacity: 1;
    visibility: visible;
    pointer-events: auto;
    transition-timing-function: var(--ease-layout), step-start;
}

.na-sort-skeleton {
    border-radius: var(--radius-control);
}

.na-catalog-rule {
    height: var(--border-w);
    background-color: var(--page-rule);
}

.na-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: 44px;
    row-gap: 0;
    min-width: 0;
}

.na-more-row {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: center;
    height: 64px;
    padding-top: var(--space-6);
}

.na-end-note {
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 20px;
}

.na-stage-fade-enter-active,
.na-inline-fade-enter-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.na-stage-fade-leave-active,
.na-inline-fade-leave-active {
    transition: opacity var(--motion-fast) var(--ease-dialog-leave);
}

.na-stage-fade-enter-from,
.na-stage-fade-leave-to,
.na-inline-fade-enter-from,
.na-inline-fade-leave-to {
    opacity: 0;
}

@container ns-shell (max-width: 960px) {
    .na-container {
        padding-inline: 20px;
    }

    .na-grid {
        column-gap: 32px;
    }
}

@container ns-shell (max-width: 720px) {
    .na-container {
        padding: 20px 16px 36px;
    }

    .na-catalog {
        margin-top: 24px;
    }

    .na-catalog-heading-group {
        gap: var(--space-4);
    }

    .na-grid {
        grid-template-columns: minmax(0, 1fr);
    }
}
</style>
