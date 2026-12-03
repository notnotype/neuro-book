<script setup lang="ts">
/**
 * w00059 t05 第 1 轮静态稿：小说站公开书库首页（`/`）。
 * 并排支持两种作品浏览形态：
 * - `grid`（候选 1A）：双列书目卡，2:3 大封面、四轨定高、卡片轻投影；
 * - `list`（候选 1B）：单列出版目录，整表一面板、发丝线分隔、状态/AI/字数/更新时间同列对齐。
 * 筛选条在桌面端单行定宽、在 390px 窄屏折为紧凑两行；下方保留固定高计数与“清除筛选”行，零垂直位移。
 */

import {Badge, Button, DropdownMenu, EmptyState, Input, Select} from "@notnotype/nb-ui/components";
import type {BadgeTone, DropdownMenuItemData, SelectOption} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";

import {
    AI_DISCLOSURE_LABEL,
    formatWordCount,
    SAMPLE_WORKS,
    SERIAL_STATUS_LABEL,
    type AiDisclosure,
    type SampleWork,
    type SerialStatus,
} from "./samples";

const props = withDefaults(
    defineProps<{
        /** 列表候选形态："grid" 双列书目卡 | "list" 单列出版目录。 */
        layout?: "grid" | "list";
        /** 页面数据态："typical" 正常书库 | "filtered-empty" 筛选无结果 | "empty" 尚无公开作品。 */
        state?: "typical" | "filtered-empty" | "empty";
        /** 是否以登录态渲染顶栏。 */
        signedIn?: boolean;
    }>(),
    {
        layout: "grid",
        state: "typical",
        signedIn: true,
    },
);

const query = ref(props.state === "filtered-empty" ? "海风号" : "");
const serialFilter = ref<string>(props.state === "filtered-empty" ? "completed" : "all");
const aiFilter = ref<string>("all");
const sortBy = ref<string>("updated");

const serialOptions: SelectOption[] = [
    {value: "all", label: "全部状态"},
    {value: "ongoing", label: "连载中", tone: "accent"},
    {value: "completed", label: "已完结", tone: "success"},
    {value: "hiatus", label: "暂停", tone: "warning"},
    {value: "dropped", label: "断更", tone: "neutral"},
];

const aiOptions: SelectOption[] = [
    {value: "all", label: "全部创作"},
    {value: "human", label: "纯人类创作", iconClass: "i-lucide-feather"},
    {value: "ai_assisted", label: "AI 辅助", iconClass: "i-lucide-sparkles"},
    {value: "ai_generated", label: "AI 生成", iconClass: "i-lucide-cpu"},
];

const sortOptions: SelectOption[] = [
    {value: "updated", label: "最近更新", iconClass: "i-lucide-clock-3"},
    {value: "published", label: "最新发布", iconClass: "i-lucide-calendar"},
    {value: "words", label: "最多字数", iconClass: "i-lucide-arrow-down-wide-short"},
];

const userMenuItems: DropdownMenuItemData[] = [
    {id: "studio", label: "创作中心", iconClass: "i-lucide-pen-line"},
    {id: "account", label: "账号中心", iconClass: "i-lucide-user"},
    {id: "sep", label: "", separator: true},
    {id: "sign-out", label: "退出登录", iconClass: "i-lucide-log-out"},
];

const hasActiveFilter = computed(() => query.value.trim() !== "" || serialFilter.value !== "all" || aiFilter.value !== "all");

const filteredWorks = computed<readonly SampleWork[]>(() => {
    if (props.state === "empty") return [];
    const q = query.value.trim().toLowerCase();
    const list = SAMPLE_WORKS.filter((work) => {
        if (serialFilter.value !== "all" && work.serialStatus !== serialFilter.value) return false;
        if (aiFilter.value !== "all" && work.aiDisclosure !== aiFilter.value) return false;
        if (q !== "") {
            const hay = `${work.title} ${work.authorName} ${work.tags.join(" ")}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });
    if (sortBy.value === "words") return [...list].sort((a, b) => b.wordCount - a.wordCount);
    return list;
});

function clearFilters(): void {
    query.value = "";
    serialFilter.value = "all";
    aiFilter.value = "all";
}

function serialTone(status: SerialStatus): BadgeTone {
    switch (status) {
        case "ongoing":
            return "accent";
        case "completed":
            return "success";
        case "hiatus":
            return "warning";
        case "dropped":
            return "neutral";
    }
}

function aiIcon(ai: AiDisclosure): string {
    switch (ai) {
        case "human":
            return "i-lucide-feather";
        case "ai_assisted":
            return "i-lucide-sparkles";
        case "ai_generated":
            return "i-lucide-cpu";
    }
}

function shortAiLabel(ai: AiDisclosure): string {
    return ai === "human" ? "纯人类" : AI_DISCLOSURE_LABEL[ai];
}
</script>

<template>
    <div class="nl-page" :class="`nl-page--${layout}`">
        <header class="nl-topbar">
            <div class="nl-topbar__inner">
                <div class="nl-topbar__left">
                    <a href="#library" class="nl-brand" @click.prevent>
                        <span class="nl-brand__en">NeuroBook</span>
                        <span class="nl-brand__sep" aria-hidden="true">/</span>
                        <span class="nl-brand__cn">小说</span>
                    </a>
                    <nav class="nl-nav" aria-label="主导航">
                        <a href="#library" class="nl-nav__link" aria-current="page" @click.prevent>书库</a>
                        <a href="#studio" class="nl-nav__link" @click.prevent>创作中心</a>
                    </nav>
                </div>

                <div class="nl-topbar__right">
                    <DropdownMenu v-if="signedIn" :items="userMenuItems" align="end">
                        <Button variant="ghost" size="sm" class="nl-user-trigger">
                            <span class="nl-avatar" aria-hidden="true">沈</span>
                            <span class="nl-user-name">沈砚</span>
                            <span class="i-lucide-chevron-down nl-chevron" aria-hidden="true" />
                        </Button>
                    </DropdownMenu>
                    <Button v-else variant="secondary" size="sm">登录</Button>
                </div>
            </div>
        </header>

        <main class="nl-main">
            <section class="nl-filters" aria-label="筛选公开作品">
                <div class="nl-filters__search">
                    <Input
                        v-model="query"
                        type="search"
                        placeholder="搜书名、作者或标签"
                        icon-class="i-lucide-search"
                        clearable
                    />
                </div>
                <div class="nl-filters__selects">
                    <div class="nl-select-slot nl-select-slot--status">
                        <Select v-model="serialFilter" :options="serialOptions" />
                    </div>
                    <div class="nl-select-slot nl-select-slot--ai">
                        <Select v-model="aiFilter" :options="aiOptions" />
                    </div>
                    <div class="nl-select-slot nl-select-slot--sort">
                        <Select v-model="sortBy" :options="sortOptions" />
                    </div>
                </div>
            </section>

            <!-- 固定高度结果统计行：有无筛选、筛选命中或为空均保持同一高度，零垂直位移 -->
            <div class="nl-summary-row" role="status" aria-live="polite">
                <span class="nl-summary-count">
                    <template v-if="hasActiveFilter">找到 {{ filteredWorks.length }} 部作品</template>
                    <template v-else>共 {{ filteredWorks.length }} 部公开作品</template>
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

            <!-- 空态：无公开作品 / 筛选无结果 -->
            <div v-if="filteredWorks.length === 0" class="nl-empty-panel">
                <EmptyState
                    v-if="state === 'empty'"
                    icon-class="i-lucide-book-open"
                    title="书库还没有公开作品"
                >
                    <template #action>
                        <Button variant="primary" size="md">去创作</Button>
                    </template>
                </EmptyState>
                <EmptyState
                    v-else
                    icon-class="i-lucide-search-x"
                    title="没有符合条件的作品"
                >
                    <template #action>
                        <Button variant="secondary" size="md" @click="clearFilters">清除筛选</Button>
                    </template>
                </EmptyState>
            </div>

            <!-- 候选 1A：双列书目卡 -->
            <section v-else-if="layout === 'grid'" class="nl-grid" aria-label="公开作品列表">
                <article v-for="work in filteredWorks" :key="work.id" class="nl-card">
                    <a href="#work" class="nl-card__link" @click.prevent>
                        <div class="nl-cover nl-cover--card">
                            <img v-if="work.coverDataUrl" :src="work.coverDataUrl" :alt="work.title" class="nl-cover__img" />
                            <div v-else class="nl-cover-paper" aria-hidden="true">
                                <div class="nl-cover-paper__frame">
                                    <div class="nl-cover-paper__title">{{ work.title }}</div>
                                    <div class="nl-cover-paper__rule" />
                                    <div class="nl-cover-paper__author">{{ work.authorName }}</div>
                                </div>
                            </div>
                        </div>

                        <div class="nl-card__body">
                            <div class="nl-card__head">
                                <h2 class="nl-card__title">{{ work.title }}</h2>
                                <Badge size="sm" variant="soft" :tone="serialTone(work.serialStatus)" dot>
                                    {{ SERIAL_STATUS_LABEL[work.serialStatus] }}
                                </Badge>
                            </div>

                            <div class="nl-card__byline">
                                <span class="nl-author">{{ work.authorName }}</span>
                                <Badge
                                    size="sm"
                                    variant="outline"
                                    tone="neutral"
                                    :icon-class="aiIcon(work.aiDisclosure)"
                                >
                                    {{ shortAiLabel(work.aiDisclosure) }}
                                </Badge>
                            </div>

                            <p class="nl-card__synopsis">{{ work.synopsis }}</p>

                            <div class="nl-card__foot">
                                <span class="nl-metric">{{ formatWordCount(work.wordCount) }}</span>
                                <span class="nl-dot" aria-hidden="true">·</span>
                                <span class="nl-metric">{{ work.publishedChapterCount }} 章</span>
                                <span class="nl-card__updated">{{ work.updatedLabel }}</span>
                            </div>
                        </div>
                    </a>
                </article>
            </section>

            <!-- 候选 1B：单列出版目录 -->
            <section v-else class="nl-list-panel" aria-label="公开作品目录">
                <article v-for="work in filteredWorks" :key="work.id" class="nl-row">
                    <a href="#work" class="nl-row__link" @click.prevent>
                        <div class="nl-cover nl-cover--thumb">
                            <img v-if="work.coverDataUrl" :src="work.coverDataUrl" :alt="work.title" class="nl-cover__img" />
                            <div v-else class="nl-cover-paper nl-cover-paper--mini" aria-hidden="true">
                                <div class="nl-cover-paper__mini-title">{{ work.title }}</div>
                                <div class="nl-cover-paper__mini-rule" />
                            </div>
                        </div>

                        <div class="nl-row__main">
                            <div class="nl-row__title-line">
                                <h2 class="nl-row__title">{{ work.title }}</h2>
                                <span v-if="work.subtitle" class="nl-row__subtitle">{{ work.subtitle }}</span>
                            </div>
                            <p class="nl-row__synopsis">{{ work.synopsis }}</p>
                            <div class="nl-row__meta">
                                <span class="nl-author">{{ work.authorName }}</span>
                                <template v-if="work.tags.length > 0">
                                    <span class="nl-dot" aria-hidden="true">·</span>
                                    <span class="nl-tags">{{ work.tags.slice(0, 3).join(" / ") }}</span>
                                </template>
                                <span class="nl-row__mobile-metrics">
                                    {{ formatWordCount(work.wordCount) }} · {{ work.publishedChapterCount }} 章
                                </span>
                            </div>
                        </div>

                        <div class="nl-row__col-status">
                            <Badge size="sm" variant="soft" :tone="serialTone(work.serialStatus)" dot>
                                {{ SERIAL_STATUS_LABEL[work.serialStatus] }}
                            </Badge>
                            <Badge
                                size="sm"
                                variant="outline"
                                tone="neutral"
                                :icon-class="aiIcon(work.aiDisclosure)"
                            >
                                {{ shortAiLabel(work.aiDisclosure) }}
                            </Badge>
                        </div>

                        <div class="nl-row__col-count">
                            <span class="nl-metric nl-metric--strong">{{ formatWordCount(work.wordCount) }}</span>
                            <span class="nl-metric nl-metric--sub">{{ work.publishedChapterCount }} 章</span>
                        </div>

                        <div class="nl-row__col-time">
                            <span class="nl-metric nl-metric--sub">{{ work.updatedLabel }}</span>
                        </div>
                    </a>
                </article>
            </section>
        </main>
    </div>
</template>

<style scoped>
.nl-page {
    container-type: inline-size;
    min-height: 100%;
    background: var(--bg-main);
    color: var(--text-main);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
}

.nl-topbar {
    position: sticky;
    top: 0;
    z-index: 10;
    background: var(--toolbar-surface);
    backdrop-filter: var(--overlay-blur);
    border-bottom: 1px solid var(--divider);
}

.nl-topbar__inner {
    max-width: 1080px;
    margin: 0 auto;
    height: 52px;
    padding: 0 24px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
}

.nl-page--list .nl-topbar__inner,
.nl-page--list .nl-main {
    max-width: 960px;
}

.nl-topbar__left {
    display: flex;
    align-items: center;
    gap: 24px;
    min-width: 0;
}

.nl-brand {
    display: inline-flex;
    align-items: baseline;
    gap: 6px;
    text-decoration: none;
    color: var(--text-main);
    white-space: nowrap;
}

.nl-brand__en {
    font-family: var(--font-display);
    font-size: 17px;
    font-weight: 600;
    letter-spacing: -0.01em;
}

.nl-brand__sep {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.nl-brand__cn {
    font-size: var(--text-sm);
    font-weight: 500;
    color: var(--text-secondary);
}

.nl-nav {
    display: flex;
    align-items: center;
    gap: 4px;
}

.nl-nav__link {
    display: inline-flex;
    align-items: center;
    height: 32px;
    padding: 0 10px;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    text-decoration: none;
    font-size: var(--text-sm);
    white-space: nowrap;
    transition: background-color var(--motion-fast), color var(--motion-fast);
}

.nl-nav__link:hover {
    background: var(--overlay-item-active);
    color: var(--text-main);
}

.nl-nav__link[aria-current="page"] {
    color: var(--text-main);
    font-weight: 500;
    background: var(--overlay-item-active);
}

.nl-topbar__right {
    display: flex;
    align-items: center;
    flex-shrink: 0;
}

.nl-user-trigger {
    gap: 6px;
    padding-inline: 8px;
}

.nl-avatar {
    width: 22px;
    height: 22px;
    border-radius: var(--radius-pill);
    background: var(--accent-bg);
    color: var(--accent-text);
    font-size: var(--text-2xs);
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
}

.nl-user-name {
    max-width: 84px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.nl-chevron {
    width: 14px;
    height: 14px;
    color: var(--text-muted);
}

.nl-main {
    max-width: 1080px;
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
    width: 128px;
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

.nl-empty-panel {
    background: var(--bg-panel);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-panel);
    min-height: 320px;
    display: flex;
    align-items: center;
    justify-content: center;
}

/* ---- 书封（含素纸缺省护封） ---- */
.nl-cover {
    position: relative;
    flex-shrink: 0;
    border-radius: 4px;
    overflow: hidden;
    background: var(--bg-subtle);
    border: 1px solid var(--border-color);
}

.nl-cover--card {
    width: 88px;
    height: 132px;
}

.nl-cover--thumb {
    width: 52px;
    height: 78px;
}

.nl-cover__img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
}

.nl-cover-paper {
    width: 100%;
    height: 100%;
    padding: 7px;
    background: var(--bg-subtle);
    display: flex;
}

.nl-cover-paper__frame {
    flex: 1;
    border: 1px solid var(--page-rule);
    padding: 8px 7px 6px;
    display: flex;
    flex-direction: column;
    min-width: 0;
}

.nl-cover-paper__title {
    font-family: var(--font-display);
    font-size: 13px;
    font-weight: 600;
    line-height: 1.35;
    color: var(--text-main);
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
}

.nl-cover-paper__rule {
    width: 18px;
    height: 1px;
    margin-top: 8px;
    background: var(--page-rule);
}

.nl-cover-paper__author {
    margin-top: auto;
    font-size: var(--text-2xs);
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nl-cover-paper--mini {
    padding: 6px 5px;
    flex-direction: column;
    justify-content: space-between;
}

.nl-cover-paper__mini-title {
    font-family: var(--font-display);
    font-size: 11px;
    font-weight: 600;
    line-height: 1.3;
    color: var(--text-main);
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
}

.nl-cover-paper__mini-rule {
    width: 14px;
    height: 1px;
    background: var(--page-rule);
}

/* ---- 候选 1A：双列书目卡 ---- */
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
    transition: border-color var(--motion-fast), background-color var(--motion-fast);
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

.nl-metric--strong {
    color: var(--text-secondary);
    font-size: var(--text-xs);
}

.nl-metric--sub {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.nl-dot {
    color: var(--text-muted);
}

.nl-card__updated {
    margin-left: auto;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

/* ---- 候选 1B：单列出版目录 ---- */
.nl-list-panel {
    background: var(--bg-panel);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-panel);
    box-shadow: var(--shell-card-shadow);
    overflow: hidden;
}

.nl-row {
    position: relative;
}

.nl-row + .nl-row::before {
    content: "";
    position: absolute;
    top: 0;
    left: 16px;
    right: 16px;
    height: 1px;
    background: var(--divider);
}

.nl-row__link {
    display: grid;
    grid-template-columns: 52px minmax(0, 1fr) 116px 96px 76px;
    align-items: center;
    gap: 16px;
    min-height: 104px;
    padding: 13px 20px;
    text-decoration: none;
    color: inherit;
    transition: background-color var(--motion-fast);
}

.nl-row__link:hover {
    background: var(--bg-hover);
}

.nl-row__main {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.nl-row__title-line {
    display: flex;
    align-items: baseline;
    gap: 10px;
    min-width: 0;
}

.nl-row__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 16px;
    font-weight: 600;
    line-height: 24px;
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    flex-shrink: 0;
    max-width: 100%;
}

.nl-row__subtitle {
    min-width: 0;
    flex: 1 1 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nl-row__synopsis {
    margin: 0;
    font-size: var(--text-xs);
    line-height: 20px;
    height: 20px;
    color: var(--text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nl-row__meta {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 20px;
    min-width: 0;
}

.nl-tags {
    font-size: var(--text-xs);
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nl-row__mobile-metrics {
    display: none;
    margin-left: auto;
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.nl-row__col-status {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
}

.nl-row__col-count {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 4px;
}

.nl-row__col-time {
    display: flex;
    justify-content: flex-end;
}

/* ---- 窄屏（含 390px 手机） ---- */
@container (max-width: 760px) {
    .nl-topbar__inner {
        padding: 0 16px;
        gap: 8px;
    }

    .nl-topbar__left {
        gap: 12px;
    }

    .nl-user-name {
        display: none;
    }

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

    .nl-cover--card {
        width: 72px;
        height: 108px;
    }

    .nl-card__link {
        gap: 12px;
        padding: 12px;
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

    .nl-row__link {
        grid-template-columns: 52px minmax(0, 1fr);
        gap: 12px;
        padding: 12px 14px;
        min-height: 102px;
    }

    .nl-row__subtitle {
        display: none;
    }

    .nl-row__col-status {
        grid-column: 2;
        flex-direction: row;
        flex-wrap: wrap;
        gap: 6px;
        margin-top: -4px;
    }

    .nl-row__col-count,
    .nl-row__col-time {
        display: none;
    }

    .nl-row__mobile-metrics {
        display: inline;
    }
}
</style>
