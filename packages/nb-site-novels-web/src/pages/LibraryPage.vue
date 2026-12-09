<script setup lang="ts">
import {Badge, Button, EmptyState, Input, Select} from "@notnotype/nb-ui/components";
import type {BadgeTone} from "@notnotype/nb-ui/components";
import {
    AI_DISCLOSURES,
    novelsPagePath,
    SERIAL_STATUSES,
    type AiDisclosure,
    type SerialStatus,
    type WorkSummary,
} from "@notnotype/nb-site-novels-contract/constants";
import {computed, onBeforeUnmount, onMounted, ref, watch} from "vue";
import {useRoute, useRouter} from "vue-router";

import {useAppContext} from "../app-context";
import WorkCover from "../components/WorkCover.vue";
import {useNovelsText} from "../text";

const ctx = useAppContext();
const t = useNovelsText();
const route = useRoute();
const router = useRouter();

/** 搜索页的词在地址的 `q` 里（顶栏的搜索框提交到那里）；首页的词只在页内。 */
const queryText = (value: unknown): string => (typeof value === "string" ? value : "");
const query = ref(queryText(route.query.q));
const sort = ref<"updated" | "newest" | "words">("updated");
const serialStatus = ref("__all__");
const aiDisclosure = ref("__all__");
const selectedTag = ref(typeof route.query.tag === "string" ? route.query.tag : "");

const works = ref<WorkSummary[]>([]);
const total = ref(0);
const nextCursor = ref<string | null>(null);
const loading = ref(true);
const loadingMore = ref(false);
const errorMsg = ref("");

let requestSeq = 0;
let activeController: AbortController | null = null;
let searchDebounce: ReturnType<typeof setTimeout> | null = null;

const sortOptions = computed(() => [
    {value: "updated", label: t("library.sortUpdated")},
    {value: "newest", label: t("library.sortNewest")},
    {value: "words", label: t("library.sortWords")},
]);

const statusOptions = computed(() => [
    {value: "__all__", label: t("library.allStatus")},
    ...SERIAL_STATUSES.map((s) => ({value: s, label: t(`serialStatus.${s}` as const)})),
]);

const aiOptions = computed(() => [
    {value: "__all__", label: t("library.allAi")},
    ...AI_DISCLOSURES.map((a) => ({value: a, label: t(`aiDisclosure.${a}` as const)})),
]);

const hasActiveFilter = computed(
    () =>
        query.value.trim() !== "" ||
        serialStatus.value !== "__all__" ||
        aiDisclosure.value !== "__all__" ||
        selectedTag.value !== "",
);

function serialTone(status: SerialStatus): BadgeTone {
    if (status === "ongoing") return "accent";
    if (status === "completed") return "success";
    if (status === "hiatus") return "warning";
    return "neutral";
}

function aiIcon(ai: AiDisclosure): string {
    if (ai === "human") return "i-lucide-feather";
    if (ai === "ai_assisted") return "i-lucide-sparkles";
    return "i-lucide-bot";
}

function formatWordCount(count: number): string {
    if (count >= 10_000) return `${(count / 10_000).toFixed(1)} 万字`;
    return `${count.toLocaleString("zh-CN")} 字`;
}

function formatUpdatedDate(iso: string): string {
    return iso.slice(0, 10);
}

function clearFilters(): void {
    query.value = "";
    serialStatus.value = "__all__";
    aiDisclosure.value = "__all__";
    selectedTag.value = "";
    if (route.query.tag || route.query.q) {
        void router.replace({path: route.path});
    }
}

async function fetchWorks(append = false): Promise<void> {
    if (activeController) activeController.abort();
    const controller = new AbortController();
    activeController = controller;
    const seq = ++requestSeq;

    if (append) loadingMore.value = true;
    else {
        loading.value = true;
        errorMsg.value = "";
    }

    const res = await ctx.api.listPublicWorks(
        {
            sort: sort.value,
            serialStatus: serialStatus.value === "__all__" ? undefined : serialStatus.value,
            aiDisclosure: aiDisclosure.value === "__all__" ? undefined : aiDisclosure.value,
            tag: selectedTag.value || undefined,
            q: query.value.trim() || undefined,
            cursor: append ? (nextCursor.value ?? undefined) : undefined,
        },
        controller.signal,
    );

    if (seq !== requestSeq) return;
    loading.value = false;
    loadingMore.value = false;

    if (!res.ok) {
        if (res.failure.kind === "aborted") return;
        errorMsg.value = ctx.formatFailure(res.failure);
        return;
    }
    total.value = res.value.total;
    nextCursor.value = res.value.nextCursor;
    works.value = append ? [...works.value, ...res.value.items] : [...res.value.items];
}

watch(
    () => route.query.tag,
    (next) => {
        const tag = typeof next === "string" ? next : "";
        if (tag !== selectedTag.value) selectedTag.value = tag;
    },
);

// 换了词的前进、后退与顶栏搜索。页内正在打的字与地址只差首尾空白时不覆盖。
watch(
    () => queryText(route.query.q),
    (next) => {
        if (next !== query.value.trim()) query.value = next;
    },
);

watch([sort, serialStatus, aiDisclosure, selectedTag], () => {
    void fetchWorks(false);
});

watch(query, () => {
    if (searchDebounce) clearTimeout(searchDebounce);
    searchDebounce = setTimeout(() => {
        const q = query.value.trim();
        // 搜索页上在页内改词时，地址与顶栏跟着改；不留历史记录。
        if (route.name === "search" && q !== queryText(route.query.q)) {
            void router.replace({name: "search", query: {...route.query, q: q || undefined}});
        }
        void fetchWorks(false);
    }, 220);
});

onMounted(() => {
    void fetchWorks(false);
});

onBeforeUnmount(() => {
    if (activeController) activeController.abort();
    if (searchDebounce) clearTimeout(searchDebounce);
});
</script>

<template>
    <section class="nl-main" aria-label="公开书库">
        <!-- 筛选工具条（无占屏 Hero，对齐 t05 R1） -->
        <div class="nl-filters">
            <div class="nl-filters__search">
                <Input
                    v-model="query"
                    type="search"
                    :placeholder="t('library.searchPlaceholder')"
                    icon-class="i-lucide-search"
                    clearable
                    data-library-search
                />
            </div>
            <div class="nl-filters__selects">
                <div class="nl-select-slot nl-select-slot--status">
                    <Select v-model="serialStatus" :options="statusOptions" />
                </div>
                <div class="nl-select-slot nl-select-slot--ai">
                    <Select v-model="aiDisclosure" :options="aiOptions" />
                </div>
                <div class="nl-select-slot nl-select-slot--sort">
                    <Select v-model="sort" :options="sortOptions" />
                </div>
            </div>
        </div>

        <!-- 固定高度 32px 结果统计行：零垂直位移 -->
        <div class="nl-summary-row" role="status" aria-live="polite">
            <span class="nl-summary-count" data-library-total>
                <template v-if="hasActiveFilter">
                    找到 {{ total }} 部作品<template v-if="selectedTag"> · 标签 #{{ selectedTag }}</template>
                </template>
                <template v-else>{{ t("library.countSummary", {total}) }}</template>
            </span>
            <Button
                v-if="hasActiveFilter"
                variant="ghost"
                size="sm"
                class="nl-summary-clear"
                @click="clearFilters"
            >
                清除筛选
            </Button>
        </div>

        <div v-if="errorMsg" class="nl-error-rail" role="alert">
            <span>{{ errorMsg }}</span>
            <Button variant="subtle" size="sm" @click="fetchWorks(false)">{{ t("common.retry") }}</Button>
        </div>

        <div v-else-if="loading" class="nl-empty-panel">
            <span class="nl-loading-text">{{ t("common.loading") }}</span>
        </div>

        <div v-else-if="works.length === 0" class="nl-empty-panel">
            <EmptyState
                v-if="!hasActiveFilter"
                icon-class="i-lucide-book-open"
                title="书库还没有公开作品"
                :description="t('library.emptyDesc')"
            >
                <template #action>
                    <Button variant="primary" size="md" @click="router.push('/studio')">
                        去创作
                    </Button>
                </template>
            </EmptyState>
            <EmptyState
                v-else
                icon-class="i-lucide-search-x"
                title="没有符合条件的作品"
                description="换个关键词或筛选条件试试。"
            >
                <template #action>
                    <Button variant="secondary" size="md" @click="clearFilters">清除筛选</Button>
                </template>
            </EmptyState>
        </div>

        <!-- 定案 1A：双列书目卡（88×132 书封 + 四轨定高正文） -->
        <div v-else class="nl-grid" data-library-grid>
            <article
                v-for="work in works"
                :key="work.id"
                class="nl-card"
                :data-work-card="work.id"
            >
                <RouterLink :to="novelsPagePath.work(work.id)" class="nl-card__link">
                    <WorkCover
                        :title="work.title"
                        :author-name="work.author.displayName"
                        :cover-url="work.coverUrl"
                        :theme-color="work.themeColor"
                        size="md"
                        class="nl-card__cover"
                    />

                    <div class="nl-card__body">
                        <div class="nl-card__head">
                            <h2 class="nl-card__title">{{ work.title }}</h2>
                            <Badge size="sm" variant="soft" :tone="serialTone(work.serialStatus)" dot>
                                {{ t(`serialStatus.${work.serialStatus}` as const) }}
                            </Badge>
                        </div>

                        <div class="nl-card__byline">
                            <span class="nl-author">{{ work.author.displayName }}</span>
                            <Badge
                                size="sm"
                                variant="outline"
                                tone="neutral"
                                :icon-class="aiIcon(work.aiDisclosure)"
                            >
                                {{ t(`aiDisclosure.${work.aiDisclosure}` as const) }}
                            </Badge>
                        </div>

                        <p class="nl-card__synopsis">
                            {{ work.synopsis || t("work.synopsisEmpty") }}
                        </p>

                        <div class="nl-card__foot">
                            <span class="nl-metric">{{ formatWordCount(work.wordCount) }}</span>
                            <span class="nl-dot" aria-hidden="true">·</span>
                            <span class="nl-metric">{{ work.publishedChapterCount }} 章</span>
                            <span class="nl-card__updated">{{ formatUpdatedDate(work.updatedAt) }}</span>
                        </div>
                    </div>
                </RouterLink>
            </article>
        </div>

        <div v-if="nextCursor && !loading" class="nl-more">
            <Button variant="secondary" :disabled="loadingMore" @click="fetchWorks(true)">
                {{ loadingMore ? t("common.loading") : t("common.loadMore") }}
            </Button>
        </div>
    </section>
</template>

<style scoped>
.nl-main {
    max-width: 1080px;
    width: 100%;
    margin: 0 auto;
    padding: 24px 24px 56px;
}

.nl-filters {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
}

.nl-filters__search {
    flex: 1 1 240px;
    max-width: 340px;
    min-width: 0;
}

.nl-filters__selects {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
}

.nl-select-slot--status {
    width: 118px;
}

.nl-select-slot--ai {
    width: 132px;
}

.nl-select-slot--sort {
    width: 132px;
}

.nl-summary-row {
    height: 32px;
    margin-top: 10px;
    margin-bottom: 12px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
}

.nl-summary-count {
    font-size: var(--text-xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.nl-summary-clear {
    height: 28px;
}

.nl-error-rail {
    min-height: 44px;
    padding: 8px 14px;
    border: 1px solid var(--status-danger-border);
    border-radius: var(--radius-control);
    background: var(--status-danger-bg);
    box-shadow: inset 3px 0 0 var(--status-danger);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    color: var(--text-main);
    font-size: var(--text-xs);
}

.nl-empty-panel {
    background: var(--bg-panel);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-panel);
    box-shadow: var(--shell-card-shadow);
    min-height: 320px;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
}

.nl-loading-text {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

/* 定案 1A：双列书目卡 */
.nl-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 16px;
}

.nl-card {
    background: var(--bg-panel);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-panel);
    box-shadow: var(--shell-card-shadow);
    transition: border-color var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}

.nl-card:hover {
    border-color: var(--border-strong);
}

.nl-card__link {
    display: flex;
    gap: 16px;
    padding: 16px;
    text-decoration: none;
    color: inherit;
}

.nl-card__body {
    flex: 1;
    min-width: 0;
    height: 132px;
    display: flex;
    flex-direction: column;
}

.nl-card__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
}

.nl-card__title {
    margin: 0;
    min-width: 0;
    font-family: var(--font-display);
    font-size: 16px;
    font-weight: 600;
    line-height: 24px;
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nl-card__byline {
    margin-top: 6px;
    height: 22px;
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.nl-author {
    font-size: var(--text-xs);
    color: var(--text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nl-card__synopsis {
    margin: 8px 0 0;
    font-size: var(--text-xs);
    line-height: 20px;
    height: 40px;
    color: var(--text-secondary);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
}

.nl-card__foot {
    margin-top: auto;
    height: 20px;
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.nl-metric {
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.nl-dot {
    color: var(--text-muted);
}

.nl-card__updated {
    margin-left: auto;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.nl-more {
    display: flex;
    justify-content: center;
    padding-top: 20px;
}

/* 窄屏（含 390px 手机） */
@media (max-width: 760px) {
    .nl-main {
        padding: 16px 16px 40px;
    }

    .nl-filters {
        flex-direction: column;
        align-items: stretch;
        gap: 8px;
    }

    .nl-filters__search {
        max-width: none;
        flex: none;
    }

    .nl-filters__selects {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 6px;
    }

    .nl-select-slot--status,
    .nl-select-slot--ai,
    .nl-select-slot--sort {
        width: auto;
        min-width: 0;
    }

    .nl-grid {
        grid-template-columns: minmax(0, 1fr);
        gap: 12px;
    }

    .nl-card__link {
        gap: 12px;
        padding: 12px;
    }

    .nl-card__cover {
        width: 72px;
        height: 108px;
    }

    .nl-card__body {
        height: 108px;
    }

    .nl-card__title {
        font-size: 15px;
        line-height: 22px;
    }

    .nl-card__synopsis {
        margin-top: 4px;
        height: 36px;
        line-height: 18px;
    }
}
</style>
