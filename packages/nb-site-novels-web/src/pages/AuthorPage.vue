<script setup lang="ts">
/**
 * 作者公开主页 `/authors/<账号用户名>`：页头（笔名、简介、著录）加这位作者的公开作品列表。
 *
 * 页头与列表是两个请求（`GET /authors/:username`、`GET /works?author=`），各管各的失败：
 * - 页头的 `not_found` 与“页头在、列表却空了”（载入间隙里作者把作品全下架）都画站点的 404：主页只在有公开作品时存在，
 *   不区分“没有这个人”与“没有公开作品”，也就不暴露用户名是否存在。
 * - 页头失败整页换成带重试的错误；列表失败（首次、换排序）只换列表区，页头留着；“加载更多”失败写在列表下面那一行。
 * 排序是页内状态，不进地址。
 */
import {Button, EmptyState, SegmentedControl, Skeleton} from "@notnotype/nb-ui/components";
import type {SegmentedControlOption, SegmentedControlValue} from "@notnotype/nb-ui/components";
import type {AuthorPageResponse} from "@notnotype/nb-site-novels-contract/constants";
import {computed, onBeforeUnmount, ref, shallowRef, watch} from "vue";
import {useRoute, useRouter} from "vue-router";

import {useAppContext} from "../app-context";
import AuthorHeader from "../components/author/AuthorHeader.vue";
import DiscoverCard from "../components/discover/DiscoverCard.vue";
import {SORT_TEXT_KEY} from "../components/discover/model";
import {useNarrowViewport} from "../components/discover/use-narrow-viewport";
import {useNovelsText} from "../text";
import NotFoundPage from "./NotFoundPage.vue";
import {usePagedList} from "./me/use-paged-list";

/** 作者主页只有两种排序：没有“最新发布”，作者的作品不多，“最近更新”已经够用。 */
const AUTHOR_SORTS = ["updated", "words"] as const;
type AuthorSort = (typeof AUTHOR_SORTS)[number];

/** 首次载入的骨架条目数；换排序时按作品数取更小的，免得骨架比结果高、结果出来时页脚上跳。 */
const SKELETON_COUNT = 6;

type HeaderState =
    | {readonly kind: "loading"}
    | {readonly kind: "ready"; readonly author: AuthorPageResponse}
    | {readonly kind: "missing"}
    | {readonly kind: "failed"; readonly text: string};

const ctx = useAppContext();
const t = useNovelsText();
const route = useRoute();
const router = useRouter();
const narrow = useNarrowViewport();

/** 同一个路由名下换用户名不重建页面（`SiteLayout` 按路由名做键），所以要监听它。 */
const username = computed(() => String(route.params.username ?? ""));
const sort = ref<AuthorSort>("updated");
const header = shallowRef<HeaderState>({kind: "loading"});
/** 本次追加从第几条开始，用来只给新来的条目播入场；整批刷新时为 null。 */
const appendedFrom = ref<number | null>(null);

const list = usePagedList({
    fetch: (cursor, signal) => ctx.api.listPublicWorks({author: username.value, sort: sort.value, cursor: cursor ?? undefined}, signal),
    key: (work) => work.id,
});

let headerSeq = 0;
let headerController: AbortController | null = null;

async function loadHeader(): Promise<void> {
    headerController?.abort();
    const controller = new AbortController();
    headerController = controller;
    const seq = ++headerSeq;
    header.value = {kind: "loading"};
    const res = await ctx.api.getAuthorPage(username.value, controller.signal);
    if (seq !== headerSeq) return;
    if (res.ok) header.value = {kind: "ready", author: res.value};
    else if (res.failure.kind === "aborted") return;
    else if (res.failure.kind === "code" && res.failure.code === "not_found") header.value = {kind: "missing"};
    else header.value = {kind: "failed", text: ctx.formatFailure(res.failure)};
}

/** 页头与第一页列表并行取；重试与换用户名都走它。 */
function loadAll(): void {
    appendedFrom.value = null;
    void loadHeader();
    void list.load();
}

watch(
    username,
    () => {
        // 换了另一位作者，排序回到默认；排序变了由下面的监听取列表，这里只取页头，免得同一份列表取两遍。
        if (sort.value !== "updated") {
            sort.value = "updated";
            appendedFrom.value = null;
            void loadHeader();
            return;
        }
        loadAll();
    },
    {immediate: true},
);

watch(sort, () => {
    appendedFrom.value = null;
    void list.load();
});

onBeforeUnmount(() => headerController?.abort());

const stage = computed<"loading" | "error" | "not-found" | "ready">(() => {
    const state = header.value;
    if (state.kind === "missing") return "not-found";
    // 列表先回来且是空的：作者没有公开作品，与页头 404 同一个画法。
    if (list.phase.value === "ready" && list.total.value === 0 && state.kind !== "failed") return "not-found";
    if (state.kind === "failed") return "error";
    return state.kind === "ready" ? "ready" : "loading";
});

const author = computed(() => (header.value.kind === "ready" ? header.value.author : undefined));
const errorText = computed(() => (header.value.kind === "failed" ? header.value.text : ""));
/** 本人：登录用户名与主页的用户名一致，大小写不分（用户名在账号站是不分大小写的）。 */
const isOwner = computed(() => {
    const viewer = ctx.user.value?.username;
    return viewer !== undefined && viewer.toLowerCase() === username.value.toLowerCase();
});
/** 只有一部作品时排序没有意义，槽位留着（定高）只是不可见。 */
const showSort = computed(() => (author.value?.workCount ?? 0) > 1);
const shownTotal = computed(() => (list.phase.value === "ready" ? list.total.value : (author.value?.workCount ?? 0)));
const listFailureText = computed(() => (list.failure.value === null ? "" : ctx.formatFailure(list.failure.value)));
const skeletonCount = computed(() => (author.value === undefined ? SKELETON_COUNT : Math.max(1, Math.min(SKELETON_COUNT, author.value.workCount))));

const sortOptions = computed<SegmentedControlOption[]>(() => AUTHOR_SORTS.map((value) => ({value, label: t(SORT_TEXT_KEY[value]), testId: `author-sort-${value}`})));

function onSort(value: SegmentedControlValue): void {
    if (value === "updated" || value === "words") sort.value = value;
}

async function loadMore(): Promise<void> {
    const before = list.items.value.length;
    await list.loadMore();
    if (list.items.value.length > before) appendedFrom.value = before;
}

function enterIndexOf(index: number): number | null {
    return appendedFrom.value !== null && index >= appendedFrom.value ? index - appendedFrom.value : null;
}

// 页面标题跟着笔名走；没有笔名（载入中、404、失败）时用进来之前的标题。小说站没有统一的标题机制，作者页是公开页，不加 noindex。
const previousTitle = document.title;
watch(
    () => author.value?.name,
    (name) => {
        document.title = name === undefined ? previousTitle : t("author.documentTitle", {name});
    },
    {immediate: true},
);
onBeforeUnmount(() => {
    document.title = previousTitle;
});
</script>

<template>
    <Transition name="au-stage" mode="out-in">
        <section v-if="stage === 'loading'" key="loading" class="au" aria-busy="true" data-author-loading>
            <span class="au__sr">{{ t("author.loadingLabel") }}</span>
            <AuthorHeader skeleton />
            <div class="au__catalog" aria-hidden="true">
                <div class="au__bar">
                    <Skeleton shape="text" width="88px" height="18px" />
                    <Skeleton shape="block" width="148px" height="28px" />
                </div>
                <div class="au__rule" />
                <div class="au__grid">
                    <DiscoverCard v-for="index in SKELETON_COUNT" :key="index" skeleton :show-author="false" :compact="narrow" />
                </div>
            </div>
        </section>

        <section v-else-if="stage === 'error'" key="error" class="au au--state" role="alert" data-author-error>
            <EmptyState :title="t('author.loadFailed')" :description="errorText">
                <template #icon>
                    <span class="i-lucide-alert-circle au__error-icon" aria-hidden="true" />
                </template>
                <template #action>
                    <Button variant="secondary" size="md" icon-class="i-lucide-rotate-cw" data-author-retry @click="loadAll">{{ t("common.retry") }}</Button>
                </template>
            </EmptyState>
        </section>

        <NotFoundPage v-else-if="stage === 'not-found'" key="not-found" />

        <section v-else key="ready" class="au" data-author-ready>
            <AuthorHeader :author="author" :can-edit="isOwner" class="au__header" @edit="router.push('/me/settings')" />

            <section class="au__catalog" aria-labelledby="au-works-heading">
                <div class="au__bar">
                    <div class="au__heading-group">
                        <h2 id="au-works-heading" class="au__title">{{ t("author.worksTitle") }}</h2>
                        <span class="au__count" role="status" aria-live="polite" data-author-total>{{ t("author.worksCount", {count: shownTotal}) }}</span>
                    </div>

                    <!-- 槽位定高：只有一部作品时排序不可见且 inert，工具行与首条的位置不变。 -->
                    <div class="au__sort" :class="{'is-visible': showSort}" :aria-hidden="!showSort" :inert="!showSort || undefined" data-author-sort-slot>
                        <SegmentedControl :model-value="sort" :options="sortOptions" variant="raised" size="sm" :aria-label="t('author.sortLabel')" data-author-sort @update:model-value="onSort" />
                    </div>
                </div>
                <div class="au__rule" aria-hidden="true" />

                <Transition name="au-stage" mode="out-in">
                    <div v-if="list.phase.value === 'loading'" key="loading" class="au__grid" aria-busy="true" data-author-works-loading>
                        <DiscoverCard v-for="index in skeletonCount" :key="index" skeleton :show-author="false" :compact="narrow" />
                    </div>

                    <div v-else-if="list.phase.value === 'failed'" key="failed" class="au__state" role="alert" data-author-works-error>
                        <EmptyState :title="t('author.worksLoadFailed')" :description="listFailureText">
                            <template #icon>
                                <span class="i-lucide-alert-circle au__error-icon" aria-hidden="true" />
                            </template>
                            <template #action>
                                <Button variant="secondary" size="md" icon-class="i-lucide-rotate-cw" data-author-works-retry @click="list.load()">{{ t("common.retry") }}</Button>
                            </template>
                        </EmptyState>
                    </div>

                    <div v-else key="list">
                        <div class="au__grid" data-author-works-grid>
                            <DiscoverCard v-for="(work, index) in list.items.value" :key="work.id" :work="work" :show-author="false" :compact="narrow" :enter-index="enterIndexOf(index)" />
                        </div>

                        <!-- 定高：按钮、失败与“已显示全部”互相换，都不推动下面的页脚。 -->
                        <div class="au__more">
                            <template v-if="list.moreFailure.value !== null">
                                <span class="au__note" role="alert">{{ t("library.moreFailed") }}</span>
                                <Button variant="secondary" size="md" data-author-more @click="loadMore">{{ t("common.retry") }}</Button>
                            </template>
                            <Button v-else-if="list.hasMore.value" variant="secondary" size="md" :loading="list.loadingMore.value" data-author-more @click="loadMore">{{ t("common.loadMore") }}</Button>
                            <span v-else class="au__note" data-author-end>{{ t("library.endNote", {total: list.total.value}) }}</span>
                        </div>
                    </div>
                </Transition>
            </section>
        </section>
    </Transition>
</template>

<style scoped>
.au {
    box-sizing: border-box;
    width: 100%;
    max-width: var(--novels-shell-width);
    margin: 0 auto;
    padding: 36px var(--novels-shell-gutter) 56px;
}

/* 错误占整页的位置；高度够居中即可。 */
.au--state {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 360px;
}

.au__sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
}

.au__header {
    animation: au-header-enter var(--motion-move) var(--ease-layout) both;
}

@keyframes au-header-enter {
    from {
        opacity: 0;
        transform: translateY(6px);
    }

    to {
        opacity: 1;
        transform: translateY(0);
    }
}

@keyframes au-header-fade {
    from {
        opacity: 0;
    }

    to {
        opacity: 1;
    }
}

.au__catalog {
    margin-top: 36px;
    min-width: 0;
}

.au__bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-5);
    height: 34px;
    margin-bottom: var(--space-4);
    min-width: 0;
}

.au__heading-group {
    display: flex;
    align-items: baseline;
    gap: var(--space-5);
    min-width: 0;
}

.au__title {
    margin: 0;
    color: var(--page-ink);
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-medium);
    line-height: 24px;
    white-space: nowrap;
}

.au__count {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    line-height: 20px;
    white-space: nowrap;
}

.au__sort {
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

.au__sort.is-visible {
    opacity: 1;
    visibility: visible;
    pointer-events: auto;
    transition-timing-function: var(--ease-layout), step-start;
}

.au__rule {
    height: var(--border-w);
    background-color: var(--page-rule);
}

.au__grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: 44px;
    min-width: 0;
}

.au__state {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 300px;
    padding: var(--space-7);
}

.au__error-icon {
    width: 22px;
    height: 22px;
    color: var(--status-danger);
}

.au__more {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-4);
    height: 64px;
    padding-top: var(--space-6);
}

.au__note {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    line-height: 20px;
}

/* 阶段切换只动不透明度；进来的慢一点、出去的快一点。 */
.au-stage-enter-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.au-stage-leave-active {
    transition: opacity var(--motion-fast) var(--ease-dialog-leave);
}

.au-stage-enter-from,
.au-stage-leave-to {
    opacity: 0;
}

/* 减弱动效：页头入场只留淡入，不位移。 */
@media (prefers-reduced-motion: reduce) {
    .au__header {
        animation-name: au-header-fade;
    }
}

@media (max-width: 960px) {
    .au__grid {
        column-gap: 32px;
    }
}

@media (max-width: 720px) {
    .au {
        padding-block: 20px 36px;
    }

    .au__catalog {
        margin-top: 24px;
    }

    .au__heading-group {
        gap: var(--space-4);
    }

    .au__grid {
        grid-template-columns: minmax(0, 1fr);
    }

    .au__state {
        min-height: 240px;
        padding: var(--space-6);
    }
}
</style>
