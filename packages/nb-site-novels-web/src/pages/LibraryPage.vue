<script setup lang="ts">
/**
 * 首页 `/`、搜索页 `/search?q=` 与标签页 `/?tag=` 共用的作品列表。
 * 搜索词与标签只在地址里（词由顶栏的搜索框提交，标签从作品页或书目里的标签点进来）；排序、状态与标注是页内状态，不进地址。
 */
import {DiscoverSummaryRow} from "@notnotype/nb-site-shell/discover";
import {Button, EmptyState} from "@notnotype/nb-ui/components";
import type {AiDisclosure, SerialStatus, WorkSummary} from "@notnotype/nb-site-novels-contract/constants";
import {computed, onBeforeUnmount, onMounted, ref, useId, watch} from "vue";
import {RouterLink, useRoute, useRouter, type LocationQueryRaw} from "vue-router";

import {useAppContext} from "../app-context";
import DiscoverCard from "../components/discover/DiscoverCard.vue";
import DiscoverFilters from "../components/discover/DiscoverFilters.vue";
import DiscoverResume from "../components/discover/DiscoverResume.vue";
import {DEFAULT_SORT, SORT_TEXT_KEY, type DiscoverChip, type DiscoverChipId, type DiscoverSort} from "../components/discover/model";
import {useNarrowViewport} from "../components/discover/use-narrow-viewport";
import {useNovelsText} from "../text";

/** 骨架条目的个数：窄屏一屏的量；桌面两列时是三行。 */
const SKELETON_COUNT = 6;

const ctx = useAppContext();
const t = useNovelsText();
const route = useRoute();
const router = useRouter();
const narrow = useNarrowViewport();
const headingId = useId();

const queryText = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const query = computed(() => queryText(route.query.q));
const selectedTag = computed(() => queryText(route.query.tag));
const sort = ref<DiscoverSort>(DEFAULT_SORT);
const serialStatus = ref<SerialStatus | null>(null);
const aiDisclosure = ref<AiDisclosure | null>(null);

const works = ref<WorkSummary[]>([]);
const total = ref(0);
const nextCursor = ref<string | null>(null);
const loading = ref(true);
const loadingMore = ref(false);
const errorMsg = ref("");
/** “加载更多”失败：列表留着，失败写在列表下面那一行里，不把已经看到的内容换成错误页。 */
const moreFailed = ref(false);
/** 本次追加从第几条开始，用来只给新来的条目播入场；整批刷新时为 null。 */
const appendedFrom = ref<number | null>(null);

let requestSeq = 0;
let activeController: AbortController | null = null;

/** 会缩小结果集的条件；排序只改顺序，不算。书库本身为空还是筛没了，靠它区分。 */
const narrowing = computed(() => query.value !== "" || selectedTag.value !== "" || serialStatus.value !== null || aiDisclosure.value !== null);
const panelActiveCount = computed(() => Number(sort.value !== DEFAULT_SORT) + Number(serialStatus.value !== null) + Number(aiDisclosure.value !== null));

const stage = computed<"loading" | "error" | "empty-catalog" | "empty-match" | "list">(() => {
    if (loading.value) return "loading";
    if (errorMsg.value !== "") return "error";
    if (works.value.length === 0) return narrowing.value ? "empty-match" : "empty-catalog";
    return "list";
});

const heading = computed(() => {
    if (query.value !== "") return t("library.searchedFor", {q: query.value});
    if (selectedTag.value !== "") return `#${selectedTag.value}`;
    return t(SORT_TEXT_KEY[sort.value]);
});

/** 搜索词只在标题里出现一次，摘要只写数量，条件芯片也不再重复它；离开搜索用“清除筛选”或顶栏搜索框的清除。 */
const summary = computed(() => {
    if (stage.value === "loading") return t("common.loading");
    if (stage.value === "error") return t("library.loadFailed");
    return narrowing.value ? t("library.foundSummary", {total: total.value}) : t("library.countSummary", {total: total.value});
});

const chips = computed<DiscoverChip[]>(() => {
    const list: DiscoverChip[] = [];
    const add = (id: DiscoverChipId, label: string): void => {
        list.push({id, label, removeLabel: t("library.removeFilter", {label})});
    };
    if (selectedTag.value !== "") add("tag", `#${selectedTag.value}`);
    if (serialStatus.value !== null) add("serial", t(`serialStatus.${serialStatus.value}` as const));
    if (aiDisclosure.value !== null) add("ai", t(`aiDisclosure.${aiDisclosure.value}` as const));
    if (sort.value !== DEFAULT_SORT) add("sort", t(SORT_TEXT_KEY[sort.value]));
    return list;
});

/**
 * 只改地址里的搜索词与标签。`keepScroll`：用户在列表中间点了芯片，停在原处（`router.ts` 的 `scrollBehavior`）。
 * 用 replace：芯片与“清除筛选”是撤销条件，不是新去处。
 */
function dropAddressKeys(...keys: readonly string[]): void {
    const rest: LocationQueryRaw = {...route.query};
    for (const key of keys) delete rest[key];
    void router.replace({path: route.path, query: rest, state: {keepScroll: true}});
}

function removeChip(id: DiscoverChipId): void {
    if (id === "tag") dropAddressKeys("tag");
    else if (id === "serial") serialStatus.value = null;
    else if (id === "ai") aiDisclosure.value = null;
    else sort.value = DEFAULT_SORT;
}

function clearFilters(): void {
    sort.value = DEFAULT_SORT;
    serialStatus.value = null;
    aiDisclosure.value = null;
    if (Object.keys(route.query).length > 0) void router.replace({path: route.path, state: {keepScroll: true}});
}

function resetPanel(): void {
    sort.value = DEFAULT_SORT;
    serialStatus.value = null;
    aiDisclosure.value = null;
}

/** 书目里的标签：点一下按它筛，再点已选中的那枚取消。搜索词保留。是去另一个结果，所以用 push，后退回得来。 */
function toggleTag(tag: string): void {
    const next: LocationQueryRaw = {...route.query};
    if (selectedTag.value === tag) delete next.tag;
    else next.tag = tag;
    void router.push({path: route.path, query: next});
}

/**
 * 顶栏的搜索框是页面上唯一的搜索入口，顶栏没有提供“聚焦搜索”的方法：宽屏直接聚焦框，窄屏框藏在点开图标才出现的搜索条里，
 * 点图标（`SiteTopBar` 打开条并聚焦框）。
 */
function editSearch(): void {
    if (narrow.value) document.querySelector<HTMLElement>("[data-nb-site-search-toggle]")?.click();
    else {
        const input = document.querySelector<HTMLInputElement>("[data-novels-search] input");
        input?.focus();
        input?.select();
    }
}

async function fetchWorks(append = false): Promise<void> {
    if (activeController) activeController.abort();
    const controller = new AbortController();
    activeController = controller;
    const seq = ++requestSeq;

    if (append) {
        loadingMore.value = true;
        moreFailed.value = false;
    } else {
        loading.value = true;
        errorMsg.value = "";
        moreFailed.value = false;
    }

    const res = await ctx.api.listPublicWorks(
        {
            sort: sort.value,
            serialStatus: serialStatus.value ?? undefined,
            aiDisclosure: aiDisclosure.value ?? undefined,
            tag: selectedTag.value || undefined,
            q: query.value || undefined,
            cursor: append ? (nextCursor.value ?? undefined) : undefined,
        },
        controller.signal,
    );

    if (seq !== requestSeq) return;
    loading.value = false;
    loadingMore.value = false;

    if (!res.ok) {
        if (res.failure.kind === "aborted") return;
        if (append) moreFailed.value = true;
        else errorMsg.value = ctx.formatFailure(res.failure);
        return;
    }
    total.value = res.value.total;
    nextCursor.value = res.value.nextCursor;
    appendedFrom.value = append ? works.value.length : null;
    works.value = append ? [...works.value, ...res.value.items] : [...res.value.items];
}

function enterIndexOf(index: number): number | null {
    return appendedFrom.value !== null && index >= appendedFrom.value ? index - appendedFrom.value : null;
}

// 一个监听看全部条件：一次导航里词与标签一起变时只取一次。
watch([sort, serialStatus, aiDisclosure, query, selectedTag], () => {
    void fetchWorks(false);
});

onMounted(() => {
    void fetchWorks(false);
});

onBeforeUnmount(() => {
    if (activeController) activeController.abort();
});
</script>

<template>
    <section class="dc-page" :aria-labelledby="headingId">
        <!-- 继续阅读只在不带搜索词与标签的首页出现；它自己决定挂不挂（没有本机存档就不占高度）。 -->
        <DiscoverResume v-if="query === '' && selectedTag === ''" />

        <header class="dc-toolbar" data-discover-toolbar>
            <h1 :id="headingId" class="dc-heading" data-discover-heading>{{ heading }}</h1>
            <DiscoverFilters
                :sort="sort"
                :serial-status="serialStatus"
                :ai-disclosure="aiDisclosure"
                :active-count="panelActiveCount"
                :total="total"
                :compact="narrow"
                @update:sort="sort = $event"
                @update:serial-status="serialStatus = $event"
                @update:ai-disclosure="aiDisclosure = $event"
                @reset="resetPanel"
            />
        </header>

        <DiscoverSummaryRow
            :summary="summary"
            :chips="chips"
            :clearable="narrowing || panelActiveCount > 0"
            :chips-label="t('library.activeFilters')"
            :clear-label="t('library.clearFilters')"
            @remove="removeChip"
            @clear="clearFilters"
        />
        <div class="dc-rule" aria-hidden="true" />

        <Transition name="dc-stage" mode="out-in">
            <div v-if="stage === 'loading'" key="loading" class="dc-grid" aria-busy="true" data-discover-loading>
                <DiscoverCard v-for="index in SKELETON_COUNT" :key="index" skeleton :compact="narrow" />
            </div>

            <div v-else-if="stage === 'error'" key="error" class="dc-state" role="alert" data-discover-error>
                <EmptyState :title="t('library.loadFailed')" :description="errorMsg">
                    <template #icon>
                        <span class="i-lucide-alert-circle dc-state__error-icon" aria-hidden="true" />
                    </template>
                    <template #action>
                        <Button variant="secondary" size="md" icon-class="i-lucide-rotate-cw" data-discover-retry @click="fetchWorks(false)">{{ t("common.retry") }}</Button>
                    </template>
                </EmptyState>
            </div>

            <div v-else-if="stage === 'empty-catalog'" key="empty-catalog" class="dc-state" data-discover-empty-catalog>
                <EmptyState icon-class="i-lucide-book-open" :title="t('library.emptyCatalog')">
                    <template #action>
                        <Button :as="RouterLink" to="/studio" variant="primary" size="md" icon-class="i-lucide-pen-line">{{ t("library.goWrite") }}</Button>
                    </template>
                </EmptyState>
            </div>

            <div v-else-if="stage === 'empty-match'" key="empty-match" class="dc-state" data-discover-empty-match>
                <EmptyState icon-class="i-lucide-search-x" :title="t('library.emptyMatch')">
                    <template #action>
                        <div class="dc-state__actions">
                            <Button variant="secondary" size="md" data-discover-empty-clear @click="clearFilters">{{ t("library.clearFilters") }}</Button>
                            <Button v-if="query !== ''" variant="ghost" size="md" icon-class="i-lucide-search" data-discover-edit-search @click="editSearch">{{ t("library.editSearch") }}</Button>
                        </div>
                    </template>
                </EmptyState>
            </div>

            <div v-else key="list">
                <div class="dc-grid" data-library-grid>
                    <DiscoverCard
                        v-for="(work, index) in works"
                        :key="work.id"
                        :work="work"
                        :highlight-query="query"
                        :active-tag="selectedTag"
                        :compact="narrow"
                        :enter-index="enterIndexOf(index)"
                        @select-tag="toggleTag"
                    />
                </div>

                <!-- 定高：按钮、加载中、失败与“已显示全部”互相换，都不推动下面的页脚。 -->
                <div class="dc-more">
                    <template v-if="moreFailed">
                        <span class="dc-more__note" role="alert">{{ t("library.moreFailed") }}</span>
                        <Button variant="secondary" size="md" data-discover-more @click="fetchWorks(true)">{{ t("common.retry") }}</Button>
                    </template>
                    <Button v-else-if="nextCursor" variant="secondary" size="md" :loading="loadingMore" data-discover-more @click="fetchWorks(true)">{{ t("common.loadMore") }}</Button>
                    <span v-else class="dc-more__note" data-discover-end>{{ t("library.endNote", {total}) }}</span>
                </div>
            </div>
        </Transition>
    </section>
</template>

<style scoped>
.dc-page {
    box-sizing: border-box;
    width: 100%;
    max-width: var(--novels-shell-width);
    margin: 0 auto;
    padding: 28px var(--novels-shell-gutter) 56px;
}

.dc-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-5);
    height: 34px;
    min-width: 0;
}

.dc-heading {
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

.dc-rule {
    height: var(--border-w);
    background-color: var(--page-rule);
}

.dc-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: 44px;
    min-width: 0;
}

/* 错误、空书库与空结果占列表的位置，高度够居中即可；不放在列表上方，上面的标题与摘要行不动。 */
.dc-state {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 360px;
    padding: var(--space-7);
}

.dc-state__error-icon {
    width: 22px;
    height: 22px;
    color: var(--status-danger);
}

.dc-state__actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: var(--space-4);
}

.dc-more {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-4);
    height: 64px;
    padding-top: var(--space-6);
}

.dc-more__note {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    line-height: 20px;
}

/* 阶段切换只动不透明度；进来的慢一点、出去的快一点。 */
.dc-stage-enter-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.dc-stage-leave-active {
    transition: opacity var(--motion-fast) var(--ease-dialog-leave);
}

.dc-stage-enter-from,
.dc-stage-leave-to {
    opacity: 0;
}

@media (max-width: 960px) {
    .dc-grid {
        column-gap: 32px;
    }
}

@media (max-width: 720px) {
    .dc-page {
        padding-block: 16px 36px;
    }

    .dc-grid {
        grid-template-columns: minmax(0, 1fr);
    }

    .dc-state {
        min-height: 300px;
        padding: var(--space-6);
    }
}
</style>
