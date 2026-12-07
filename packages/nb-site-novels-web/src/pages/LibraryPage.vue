<script setup lang="ts">
import {Badge, Button, EmptyState, Input, Select} from "@notnotype/nb-ui/components";
import {AI_DISCLOSURES, novelsPagePath, SERIAL_STATUSES, type WorkSummary} from "@notnotype/nb-site-novels-contract/constants";
import {computed, onBeforeUnmount, onMounted, ref, watch} from "vue";
import {useRouter} from "vue-router";

import {useAppContext} from "../app-context";
import AppShell from "../components/AppShell.vue";
import WorkCover from "../components/WorkCover.vue";
import {useNovelsText} from "../text";

const ctx = useAppContext();
const t = useNovelsText();
const router = useRouter();

const query = ref("");
const sort = ref<"updated" | "newest" | "words">("updated");
const serialStatus = ref("__all__");
const aiDisclosure = ref("__all__");
const selectedTag = ref("");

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
        errorMsg.value = ctx.formatFailure(res.failure);
        return;
    }
    total.value = res.value.total;
    nextCursor.value = res.value.nextCursor;
    works.value = append ? [...works.value, ...res.value.items] : [...res.value.items];
}

watch([sort, serialStatus, aiDisclosure, selectedTag], () => {
    void fetchWorks(false);
});

watch(query, () => {
    if (searchDebounce) clearTimeout(searchDebounce);
    searchDebounce = setTimeout(() => {
        void fetchWorks(false);
    }, 220);
});

function toggleTag(tag: string): void {
    selectedTag.value = selectedTag.value === tag ? "" : tag;
}

onMounted(() => {
    void fetchWorks(false);
});

onBeforeUnmount(() => {
    if (activeController) activeController.abort();
    if (searchDebounce) clearTimeout(searchDebounce);
});
</script>

<template>
    <AppShell>
        <section class="library-page">
            <div class="library-toolbar">
                <div class="library-search">
                    <Input
                        v-model="query"
                        :placeholder="t('library.searchPlaceholder')"
                        data-library-search
                    />
                </div>
                <div class="library-filters">
                    <Select v-model="sort" :options="sortOptions" />
                    <Select v-model="serialStatus" :options="statusOptions" />
                    <Select v-model="aiDisclosure" :options="aiOptions" />
                </div>
            </div>

            <div class="library-meta-row">
                <span class="library-count" data-library-total>
                    {{ t("library.countSummary", {total}) }}
                </span>
                <div v-if="selectedTag" class="library-active-tag">
                    <span>标签：#{{ selectedTag }}</span>
                    <Button variant="ghost" size="sm" @click="selectedTag = ''">{{ t("common.close") }}</Button>
                </div>
            </div>

            <div v-if="errorMsg" class="library-error" role="alert">
                <span>{{ errorMsg }}</span>
                <Button variant="subtle" size="sm" @click="fetchWorks(false)">{{ t("common.retry") }}</Button>
            </div>

            <p v-else-if="loading" class="library-loading">{{ t("common.loading") }}</p>

            <EmptyState
                v-else-if="works.length === 0"
                :title="t('library.emptyTitle')"
                :description="t('library.emptyDesc')"
            >
                <template #action>
                    <Button variant="primary" size="sm" @click="router.push('/studio')">
                        {{ t("brand.studio") }}
                    </Button>
                </template>
            </EmptyState>

            <div v-else class="library-grid" data-library-grid>
                <article
                    v-for="work in works"
                    :key="work.id"
                    class="work-card"
                    :data-work-card="work.id"
                >
                    <RouterLink :to="novelsPagePath.work(work.id)" class="work-card__cover-link">
                        <WorkCover
                            :title="work.title"
                            :author-name="work.author.displayName"
                            :cover-url="work.coverUrl"
                            :theme-color="work.themeColor"
                            size="md"
                        />
                    </RouterLink>

                    <div class="work-card__body">
                        <div class="work-card__head">
                            <RouterLink :to="novelsPagePath.work(work.id)" class="work-card__title">
                                {{ work.title }}
                            </RouterLink>
                            <Badge
                                :tone="work.aiDisclosure === 'human' ? 'neutral' : 'accent'"
                                size="sm"
                            >
                                {{ t(`aiDisclosure.${work.aiDisclosure}` as const) }}
                            </Badge>
                        </div>

                        <div class="work-card__author">
                            <span>{{ work.author.displayName }}</span>
                            <span>·</span>
                            <span>{{ t(`serialStatus.${work.serialStatus}` as const) }}</span>
                            <span>·</span>
                            <span class="tabular-nums">{{ t("common.wordsUnit", {count: work.wordCount}) }}</span>
                            <span>·</span>
                            <span class="tabular-nums">{{ t("common.chaptersUnit", {count: work.publishedChapterCount}) }}</span>
                        </div>

                        <p class="work-card__synopsis">
                            {{ work.synopsis || t("work.synopsisEmpty") }}
                        </p>

                        <div v-if="work.tags.length > 0" class="work-card__tags">
                            <button
                                v-for="tag in work.tags"
                                :key="tag"
                                type="button"
                                class="work-tag-btn"
                                :class="{'work-tag-btn--active': selectedTag === tag}"
                                @click="toggleTag(tag)"
                            >
                                #{{ tag }}
                            </button>
                        </div>
                    </div>
                </article>
            </div>

            <div v-if="nextCursor && !loading" class="library-more">
                <Button variant="secondary" :disabled="loadingMore" @click="fetchWorks(true)">
                    {{ t("common.loadMore") }}
                </Button>
            </div>
        </section>
    </AppShell>
</template>

<style scoped>
.library-page {
    max-width: 1120px;
    width: 100%;
    margin: 0 auto;
    padding: 20px;
    display: flex;
    flex-direction: column;
    gap: 16px;
}

.library-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
}

.library-search {
    flex: 1 1 260px;
    min-width: 200px;
}

.library-filters {
    display: grid;
    grid-template-columns: repeat(3, minmax(128px, 148px));
    align-items: center;
    gap: 8px;
}

@media (max-width: 720px) {
    .library-filters {
        width: 100%;
        grid-template-columns: repeat(3, minmax(0, 1fr));
    }
}

.library-meta-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 28px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.library-count {
    font-variant-numeric: tabular-nums;
}

.library-active-tag {
    display: inline-flex;
    align-items: center;
    gap: 6px;
}

.library-error {
    padding: 12px 14px;
    border: var(--border-w) solid var(--color-danger);
    border-radius: var(--radius-control);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    color: var(--color-danger);
}

.library-loading {
    color: var(--text-secondary);
    padding: 24px 0;
}

.library-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 16px;
}

@media (max-width: 780px) {
    .library-grid {
        grid-template-columns: minmax(0, 1fr);
    }
}

.work-card {
    display: flex;
    gap: 16px;
    padding: 16px;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-card, 8px);
    background: var(--bg-panel);
}

.work-card__cover-link {
    text-decoration: none;
    flex-shrink: 0;
}

.work-card__body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.work-card__head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
}

.work-card__title {
    font-size: var(--text-base, 16px);
    font-weight: 600;
    color: var(--text-main);
    text-decoration: none;
    line-height: 1.35;
}

.work-card__title:hover {
    color: var(--accent-primary);
}

.work-card__author {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.work-card__synopsis {
    margin: 2px 0 0;
    font-size: var(--text-sm);
    color: var(--text-secondary);
    line-height: 1.55;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
}

.work-card__tags {
    margin-top: auto;
    padding-top: 6px;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}

.work-tag-btn {
    min-height: 24px;
    padding: 0 8px;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    cursor: pointer;
}

.work-tag-btn:hover,
.work-tag-btn--active {
    border-color: var(--accent-primary);
    color: var(--accent-primary);
}

.library-more {
    display: flex;
    justify-content: center;
    padding-top: 8px;
}

.tabular-nums {
    font-variant-numeric: tabular-nums;
}
</style>
