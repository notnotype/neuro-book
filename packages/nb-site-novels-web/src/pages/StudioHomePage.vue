<script setup lang="ts">
import {
    Badge,
    Button,
    ModalDialog,
    DropdownMenu,
    EmptyState,
    Field,
    IconButton,
    Input,
    SegmentedControl,
    Select,
} from "@notnotype/nb-ui/components";
import type {
    BadgeTone,
    DropdownMenuItemData,
    SegmentedControlOption,
    SelectOption,
} from "@notnotype/nb-ui/components";
import {
    NOVELS_LIMITS,
    novelsPagePath,
    type AiDisclosure,
    type SerialStatus,
    type WorkSummary,
    type WorkVisibility,
} from "@notnotype/nb-site-novels-contract/constants";
import {computed, onMounted, ref, watch} from "vue";
import {useRouter} from "vue-router";

import {useAppContext} from "../app-context";
import AppShell from "../components/AppShell.vue";
import WorkCover from "../components/WorkCover.vue";
import {useNovelsText} from "../text";

const ctx = useAppContext();
const t = useNovelsText();
const router = useRouter();

const works = ref<WorkSummary[]>([]);
const total = ref(0);
const nextCursor = ref<string | null>(null);
const loading = ref(true);
const loadingMore = ref(false);
const errorMsg = ref("");

// 筛选条状态（Reka UI Select 禁止空字符串 value，用 "__all__" 哨兵）
const searchQuery = ref("");
const visibilityFilter = ref<string>("__all__");

// 下架原因全文弹窗（按需拉取 WorkDetail 获取 removeReason）
const removalDetailWork = ref<WorkSummary | null>(null);
const removalDetailReason = ref("");
const removalDetailLoading = ref(false);

// 精简新建作品弹窗（对齐 t05 R2：标题 + AI 标注分段选择 + 连载状态，默认仅自己可见）
const createOpen = ref(false);
const creating = ref(false);
const createError = ref("");
const formTitle = ref("");
const formAi = ref<AiDisclosure>("human");
const formSerialStatus = ref<SerialStatus>("ongoing");

const aiSegmentOptions = computed<SegmentedControlOption[]>(() => [
    {value: "human", label: t("aiDisclosure.human")},
    {value: "ai_assisted", label: t("aiDisclosure.ai_assisted")},
    {value: "ai_generated", label: t("aiDisclosure.ai_generated")},
]);

const serialSelectOptions = computed<SelectOption[]>(() => [
    {value: "ongoing", label: t("serialStatus.ongoing"), tone: "accent"},
    {value: "completed", label: t("serialStatus.completed"), tone: "success"},
    {value: "hiatus", label: t("serialStatus.hiatus"), tone: "warning"},
    {value: "dropped", label: t("serialStatus.dropped"), tone: "neutral"},
]);

const hasRemovedWork = computed(() => works.value.some((w) => w.visibility === "removed"));

const visibilityFilterOptions = computed<SelectOption[]>(() => {
    const base: SelectOption[] = [
        {value: "__all__", label: "全部可见性"},
        {value: "public", label: t("visibility.public"), tone: "success"},
        {value: "unlisted", label: t("visibility.unlisted"), tone: "warning"},
        {value: "draft", label: t("visibility.draft"), tone: "neutral"},
    ];
    if (hasRemovedWork.value) {
        base.push({value: "removed", label: t("visibility.removed"), tone: "danger"});
    }
    return base;
});

const filteredWorks = computed<readonly WorkSummary[]>(() => {
    const q = searchQuery.value.trim().toLowerCase();
    return works.value.filter((work) => {
        if (visibilityFilter.value !== "__all__" && work.visibility !== visibilityFilter.value) return false;
        if (q !== "" && !work.title.toLowerCase().includes(q)) return false;
        return true;
    });
});

const hasActiveFilter = computed(() => searchQuery.value.trim() !== "" || visibilityFilter.value !== "__all__");

function clearFilters(): void {
    searchQuery.value = "";
    visibilityFilter.value = "__all__";
}

function visibilityTone(vis: WorkVisibility): BadgeTone {
    if (vis === "public") return "success";
    if (vis === "unlisted") return "warning";
    if (vis === "removed") return "danger";
    return "neutral";
}

function visibilityIcon(vis: WorkVisibility): string | undefined {
    if (vis === "unlisted") return "i-lucide-link-2";
    if (vis === "removed") return "i-lucide-shield-alert";
    return undefined;
}

function serialTone(status: SerialStatus): BadgeTone {
    if (status === "ongoing") return "accent";
    if (status === "completed") return "success";
    if (status === "hiatus") return "warning";
    return "neutral";
}

function aiShortLabel(ai: AiDisclosure): string {
    if (ai === "human") return "人类原创";
    if (ai === "ai_assisted") return "AI 辅助";
    return "AI 生成";
}

function formatWordCount(count: number): string {
    if (count >= 10_000) return `${(count / 10_000).toFixed(1)} 万字`;
    return `${count.toLocaleString("zh-CN")} 字`;
}

function formatDate(iso: string | null): string {
    if (!iso) return "尚未发布";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
}

function rowMenuItems(work: WorkSummary): DropdownMenuItemData[] {
    const items: DropdownMenuItemData[] = [
        {id: "settings", label: "作品设置", iconClass: "i-lucide-settings"},
    ];
    if (work.visibility === "public") {
        items.push({id: "public-page", label: "查看公开页", iconClass: "i-lucide-external-link"});
    }
    if (work.visibility === "removed") {
        items.push({id: "removal-detail", label: "查看下架说明", iconClass: "i-lucide-shield-alert"});
    }
    return items;
}

function onRowMenuSelect(work: WorkSummary, id: string): void {
    if (id === "settings") {
        void router.push({path: `/studio/works/${encodeURIComponent(work.id)}`, query: {tab: "settings"}});
        return;
    }
    if (id === "public-page") {
        void router.push(novelsPagePath.work(work.id));
        return;
    }
    if (id === "removal-detail") {
        void openRemovalDetail(work);
    }
}

async function openRemovalDetail(work: WorkSummary): Promise<void> {
    removalDetailWork.value = work;
    removalDetailReason.value = "";
    removalDetailLoading.value = true;
    const res = await ctx.api.getWork(work.id);
    removalDetailLoading.value = false;
    if (removalDetailWork.value?.id !== work.id) return;
    if (res.ok && res.value.removeReason) {
        removalDetailReason.value = res.value.removeReason;
    } else if (res.ok) {
        removalDetailReason.value = "该作品已由站点管理员下架，对外访问与编辑权限已冻结。";
    } else {
        removalDetailReason.value = ctx.formatFailure(res.failure);
    }
}

async function loadWorks(append = false): Promise<void> {
    if (append) {
        if (!nextCursor.value) return;
        loadingMore.value = true;
    } else {
        loading.value = true;
        errorMsg.value = "";
    }
    const res = await ctx.api.listStudioWorks(append && nextCursor.value ? {cursor: nextCursor.value} : undefined);
    loading.value = false;
    loadingMore.value = false;
    if (!res.ok) {
        errorMsg.value = ctx.formatFailure(res.failure);
        return;
    }
    nextCursor.value = res.value.nextCursor;
    works.value = append ? [...works.value, ...res.value.items] : [...res.value.items];
    total.value = res.value.total;
}

function openCreate(): void {
    formTitle.value = "";
    formAi.value = "human";
    formSerialStatus.value = "ongoing";
    createError.value = "";
    createOpen.value = true;
}

async function submitCreate(): Promise<void> {
    if (creating.value) return;
    if (formTitle.value.trim() === "") {
        createError.value = "请填写作品标题。";
        return;
    }
    creating.value = true;
    createError.value = "";
    const res = await ctx.api.createWork({
        title: formTitle.value.trim(),
        aiDisclosure: formAi.value,
        serialStatus: formSerialStatus.value,
        visibility: "draft",
        commentsEnabled: true,
        tags: [],
        themeColor: null,
    });
    creating.value = false;
    if (!res.ok) {
        createError.value = ctx.formatFailure(res.failure);
        return;
    }
    createOpen.value = false;
    await router.push(`/studio/works/${encodeURIComponent(res.value.id)}`);
}

watch(
    () => ctx.sessionState.value,
    (state) => {
        if (state === "authenticated" && works.value.length === 0) {
            void loadWorks(false);
        } else if (state !== "loading" && state !== "authenticated") {
            loading.value = false;
        }
    },
);

onMounted(() => {
    if (ctx.sessionState.value === "authenticated" || ctx.sessionState.value === "loading") {
        void loadWorks(false);
    } else {
        loading.value = false;
    }
});
</script>

<template>
    <AppShell>
        <section class="nsh-main">
            <header class="nsh-head">
                <div class="nsh-head__title-group">
                    <h1 class="nsh-h1">{{ t("studio.title") }}</h1>
                    <span v-if="ctx.sessionState.value === 'authenticated' && total > 0" class="nsh-count-chip">
                        {{ total }} 部作品
                    </span>
                </div>
                <Button
                    v-if="ctx.sessionState.value === 'authenticated'"
                    variant="primary"
                    size="sm"
                    icon-class="i-lucide-plus"
                    data-studio-new-work
                    @click="openCreate"
                >
                    {{ t("studio.newWork") }}
                </Button>
            </header>

            <section v-if="ctx.sessionState.value === 'anonymous'" class="nsh-empty-panel">
                <EmptyState
                    icon-class="i-lucide-lock"
                    :title="t('session.loginRequired')"
                    description="登录后即可创建作品、编辑章节与管理读者评论。"
                >
                    <template #action>
                        <Button variant="primary" size="sm" @click="ctx.navigateExternal(ctx.loginUrl('/studio'))">
                            {{ t("brand.login") }}
                        </Button>
                    </template>
                </EmptyState>
            </section>

            <section v-else-if="ctx.sessionState.value === 'consent_required'" class="nsh-empty-panel">
                <EmptyState
                    icon-class="i-lucide-file-text"
                    :title="t('session.consentTitle')"
                    :description="t('session.consentDesc')"
                >
                    <template #action>
                        <Button v-if="ctx.meta.value" variant="primary" size="sm" @click="ctx.navigateExternal(ctx.meta.value.accountUrl)">
                            {{ t("session.consentAction") }}
                        </Button>
                    </template>
                </EmptyState>
            </section>

            <section v-else-if="ctx.sessionState.value === 'banned'" class="nsh-empty-panel">
                <EmptyState
                    icon-class="i-lucide-ban"
                    :title="t('session.bannedTitle')"
                    :description="t('session.bannedDesc')"
                />
            </section>

            <section v-else-if="ctx.sessionState.value === 'unavailable'" class="nsh-empty-panel">
                <EmptyState
                    icon-class="i-lucide-wifi-off"
                    :title="t('session.unavailableNotice')"
                >
                    <template #action>
                        <Button variant="secondary" size="sm" @click="ctx.refreshSession().then(() => loadWorks(false))">
                            {{ t("common.retry") }}
                        </Button>
                    </template>
                </EmptyState>
            </section>

            <p v-else-if="loading" class="nsh-loading">{{ t("common.loading") }}</p>

            <section v-else-if="errorMsg" class="nsh-empty-panel">
                <EmptyState icon-class="i-lucide-circle-alert" :title="errorMsg">
                    <template #action>
                        <Button variant="secondary" size="sm" @click="loadWorks(false)">{{ t("common.retry") }}</Button>
                    </template>
                </EmptyState>
            </section>
            <section v-else-if="works.length === 0" class="nsh-empty-panel">
                <EmptyState
                    icon-class="i-lucide-book-open"
                    title="还没有作品"
                    description="新建第一部作品，或把 NeuroBook 桌面端的 Markdown 稿件批量导入。"
                >
                    <template #action>
                        <Button variant="primary" size="sm" icon-class="i-lucide-plus" @click="openCreate">
                            {{ t("studio.newWork") }}
                        </Button>
                    </template>
                </EmptyState>
            </section>

            <template v-else>
                <div class="nsh-filter-bar" role="search" aria-label="筛选作品">
                    <div class="nsh-filter-bar__search">
                        <Input v-model="searchQuery" size="sm" placeholder="搜索作品名" clearable />
                    </div>
                    <div class="nsh-filter-bar__select">
                        <Select
                            v-model="visibilityFilter"
                            size="sm"
                            :options="visibilityFilterOptions"
                            aria-label="按可见性筛选"
                        />
                    </div>
                    <div class="nsh-filter-bar__meta" role="status">
                        <span class="nsh-meta-num">
                            {{
                                hasActiveFilter && nextCursor
                                    ? `当前已加载中匹配 ${filteredWorks.length} / ${works.length} 部`
                                    : `共 ${filteredWorks.length} 部`
                            }}
                        </span>
                        <button
                            v-if="hasActiveFilter"
                            type="button"
                            class="nsh-clear-link"
                            @click="clearFilters"
                        >
                            清除筛选
                        </button>
                    </div>
                </div>

                <section v-if="filteredWorks.length === 0" class="nsh-empty-panel">
                    <EmptyState icon-class="i-lucide-search-x" title="没有符合条件的作品">
                        <template #action>
                            <Button variant="secondary" size="sm" @click="clearFilters">清除筛选</Button>
                        </template>
                    </EmptyState>
                </section>

                <section v-else class="nsh-table-panel" aria-label="我的作品">
                    <ul class="nsh-work-list">
                        <li
                            v-for="work in filteredWorks"
                            :key="work.id"
                            class="nsh-work-row"
                            :data-studio-work="work.id"
                        >
                            <div class="nsh-cover-col">
                                <WorkCover
                                    :title="work.title"
                                    :author-name="work.author.displayName"
                                    :cover-url="work.coverUrl"
                                    :theme-color="work.themeColor"
                                    size="sm"
                                    class="nsh-mini-cover"
                                />
                            </div>

                            <div class="nsh-info-col">
                                <div class="nsh-info-row1">
                                    <RouterLink :to="`/studio/works/${encodeURIComponent(work.id)}`" class="nsh-work-title">
                                        {{ work.title }}
                                    </RouterLink>
                                    <Badge size="sm" variant="outline" tone="neutral">
                                        {{ aiShortLabel(work.aiDisclosure) }}
                                    </Badge>
                                </div>

                                <div class="nsh-info-row2">
                                    <Badge
                                        class="nsh-vis-inline"
                                        size="sm"
                                        :variant="work.visibility === 'unlisted' ? 'outline' : 'soft'"
                                        :tone="visibilityTone(work.visibility)"
                                        :dot="work.visibility === 'public' || work.visibility === 'draft'"
                                        :icon-class="visibilityIcon(work.visibility)"
                                    >
                                        {{ t(`visibility.${work.visibility}` as const) }}
                                    </Badge>
                                    <Badge size="sm" variant="soft" :tone="serialTone(work.serialStatus)" dot>
                                        {{ t(`serialStatus.${work.serialStatus}` as const) }}
                                    </Badge>
                                    <span class="nsh-stats">
                                        已发布 {{ work.publishedChapterCount }} 章 · {{ formatWordCount(work.wordCount) }} · {{ formatDate(work.updatedAt) }} 更新
                                    </span>
                                </div>

                                <div class="nsh-info-row3">
                                    <span v-if="work.visibility === 'removed'" class="nsh-removed-line">
                                        <span class="i-lucide-shield-alert nsh-removed-line__icon" aria-hidden="true" />
                                        <span class="nsh-removed-line__text">作品已由管理员下架，对外访问与写作编辑已冻结</span>
                                    </span>
                                    <span v-else class="nsh-activity-line">
                                        {{ work.synopsis || (work.lastChapterPublishedAt ? `最近发布：${formatDate(work.lastChapterPublishedAt)}` : "暂无已发布章节") }}
                                    </span>
                                </div>
                            </div>

                            <div class="nsh-vis-col">
                                <Badge
                                    size="sm"
                                    :variant="work.visibility === 'unlisted' ? 'outline' : 'soft'"
                                    :tone="visibilityTone(work.visibility)"
                                    :dot="work.visibility === 'public' || work.visibility === 'draft'"
                                    :icon-class="visibilityIcon(work.visibility)"
                                >
                                    {{ t(`visibility.${work.visibility}` as const) }}
                                </Badge>
                            </div>

                            <div class="nsh-action-col">
                                <template v-if="work.visibility === 'removed'">
                                    <Button variant="secondary" size="sm" @click="openRemovalDetail(work)">
                                        查看详情
                                    </Button>
                                    <Button
                                        variant="subtle"
                                        size="sm"
                                        @click="router.push({path: `/studio/works/${encodeURIComponent(work.id)}`, query: {tab: 'toc'}})"
                                    >
                                        目录只读
                                    </Button>
                                </template>
                                <template v-else>
                                    <Button
                                        variant="secondary"
                                        size="sm"
                                        @click="router.push(`/studio/works/${encodeURIComponent(work.id)}`)"
                                    >
                                        进入工作台
                                    </Button>
                                    <Button
                                        variant="subtle"
                                        size="sm"
                                        @click="router.push({path: `/studio/works/${encodeURIComponent(work.id)}`, query: {tab: 'toc'}})"
                                    >
                                        管理目录
                                    </Button>
                                </template>
                                <DropdownMenu
                                    :items="rowMenuItems(work)"
                                    align="end"
                                    @select="(id) => onRowMenuSelect(work, id)"
                                >
                                    <IconButton
                                        icon-class="i-lucide-more-horizontal"
                                        aria-label="更多作品操作"
                                        title="更多作品操作"
                                        size="sm"
                                    />
                                </DropdownMenu>
                            </div>
                        </li>
                    </ul>
                </section>

                <div v-if="nextCursor" class="nsh-more">
                    <Button variant="secondary" size="sm" :disabled="loadingMore" @click="loadWorks(true)">
                        {{ loadingMore ? t("common.loading") : t("common.loadMore") }}
                    </Button>
                </div>
            </template>

            <!-- 挡页面：网页表单，官方站是给访客看的网页，新建作品的三个字段居中挡页面（精简新建作品弹窗，对齐 t05 R2） -->
            <ModalDialog
                :open="createOpen"
                size="md"
                :title="t('studio.createWorkTitle')"
                :closable="true"
                :busy="creating"
                :status="createError"
                :close-on-overlay="false"
                :dirty="formTitle !== '' || formAi !== 'human' || formSerialStatus !== 'ongoing'"
                @update:open="createOpen = $event"
            >
                <div class="nsh-dialog-stack">
                    <Field :label="t('studio.workTitleLabel')" required>
                        <div class="nsh-input-with-count">
                            <Input
                                v-model="formTitle"
                                :maxlength="NOVELS_LIMITS.workTitleMax"
                                placeholder="输入作品名称（1–80 字）"
                                data-create-work-title
                            />
                            <span class="nsh-char-count">{{ formTitle.length }}/{{ NOVELS_LIMITS.workTitleMax }}</span>
                        </div>
                    </Field>

                    <Field :label="t('studio.aiDisclosureLabel')" required group>
                        <SegmentedControl v-model="formAi" :options="aiSegmentOptions" size="sm" />
                    </Field>

                    <Field :label="t('studio.serialStatusLabel')" required>
                        <div class="nsh-serial-select">
                            <Select v-model="formSerialStatus" :options="serialSelectOptions" />
                        </div>
                    </Field>
                </div>

                <template #status>
                    <span>新作品默认「仅自己可见」</span>
                </template>
                <template #footer="{cancel}">
                    <Button variant="ghost" size="sm" @click="cancel">{{ t("common.cancel") }}</Button>
                    <Button
                        variant="primary"
                        size="sm"
                        :disabled="creating"
                        data-create-work-submit
                        @click="submitCreate"
                    >
                        创建作品
                    </Button>
                </template>
            </ModalDialog>

            <!-- 挡页面：只看，只读一段下架说明，没有要保存的东西 -->
            <ModalDialog
                :open="removalDetailWork !== null"
                size="md"
                title="作品下架说明"
                :closable="true"
                :show-cancel="false"
                confirm-label="关闭"
                @update:open="(v) => { if (!v) removalDetailWork = null; }"
                @confirm="removalDetailWork = null"
            >
                <div v-if="removalDetailWork" class="nsh-dialog-stack">
                    <p class="nsh-dialog-kv">
                        <span class="nsh-dialog-kv__k">作品</span>
                        <span class="nsh-dialog-kv__v">{{ removalDetailWork.title }}</span>
                    </p>
                    <p class="nsh-dialog-kv">
                        <span class="nsh-dialog-kv__k">更新时间</span>
                        <span class="nsh-dialog-kv__v nsh-meta-num">{{ formatDate(removalDetailWork.updatedAt) }}</span>
                    </p>
                    <p class="nsh-dialog-reason select-text">
                        {{ removalDetailLoading ? t("common.loading") : removalDetailReason }}
                    </p>
                </div>
            </ModalDialog>
        </section>
    </AppShell>
</template>

<style scoped>
.nsh-main {
    container-type: inline-size;
    max-width: 1120px;
    width: 100%;
    margin: 0 auto;
    padding: 24px 24px 56px;
}

.nsh-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    min-height: 40px;
    margin-bottom: 16px;
}

.nsh-head__title-group {
    display: flex;
    align-items: baseline;
    gap: 10px;
}

.nsh-h1 {
    margin: 0;
    font-size: 20px;
    font-weight: 600;
    line-height: 1.3;
    letter-spacing: -0.01em;
    color: var(--text-main);
}

.nsh-count-chip {
    font-size: 13px;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.nsh-loading {
    margin: 0;
    padding: 56px 0;
    text-align: center;
    font-size: 13px;
    color: var(--text-muted);
}

.nsh-filter-bar {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 14px;
    flex-wrap: wrap;
}

.nsh-filter-bar__search {
    width: 240px;
    min-width: 0;
}

.nsh-filter-bar__select {
    width: 152px;
    min-width: 0;
}

.nsh-filter-bar__meta {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: 12px;
    min-height: 28px;
    font-size: 13px;
    color: var(--text-muted);
}

.nsh-meta-num {
    font-variant-numeric: tabular-nums;
}

.nsh-clear-link {
    border: 0;
    background: transparent;
    padding: 4px 6px;
    min-height: 28px;
    color: var(--accent-text);
    font-size: 13px;
    cursor: pointer;
    border-radius: var(--radius-button-sm);
}

.nsh-clear-link:hover {
    background: var(--bg-hover);
}

.nsh-empty-panel {
    background: var(--bg-panel);
    border: 1px solid var(--divider);
    border-radius: var(--radius-panel);
    padding: 56px 24px;
}

.nsh-table-panel {
    background: var(--bg-panel);
    border: 1px solid var(--divider);
    border-radius: var(--radius-panel);
    overflow: hidden;
}

.nsh-work-list {
    list-style: none;
    margin: 0;
    padding: 0;
}

.nsh-work-row {
    display: grid;
    grid-template-columns: 56px minmax(0, 1fr) 118px 228px;
    align-items: center;
    gap: 16px;
    padding: 16px 20px;
    border-bottom: 1px solid var(--divider);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.nsh-work-row:last-child {
    border-bottom: 0;
}

.nsh-work-row:hover {
    background: color-mix(in srgb, var(--bg-hover) 55%, transparent);
}

.nsh-cover-col {
    width: 56px;
}

.nsh-mini-cover {
    width: 56px;
    height: 84px;
}

.nsh-info-col {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.nsh-info-row1 {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.nsh-work-title {
    font-size: 16px;
    font-weight: 600;
    color: var(--text-main);
    text-decoration: none;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.nsh-work-title:hover {
    color: var(--accent-text);
}

.nsh-info-row2 {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    min-height: 22px;
}

.nsh-vis-inline {
    display: none;
}

.nsh-stats {
    font-size: 13px;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.nsh-info-row3 {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 22px;
    min-width: 0;
}

.nsh-activity-line {
    font-size: 13px;
    color: var(--text-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.nsh-removed-line {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    color: var(--status-danger);
    font-size: 13px;
}

.nsh-removed-line__icon {
    flex: none;
    font-size: 14px;
}

.nsh-removed-line__text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.nsh-vis-col {
    display: flex;
    align-items: center;
    justify-content: flex-start;
}

.nsh-action-col {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
}

.nsh-more {
    display: flex;
    justify-content: center;
    margin-top: 16px;
}

.nsh-dialog-stack {
    display: flex;
    flex-direction: column;
    gap: 16px;
}

.nsh-input-with-count {
    display: flex;
    align-items: center;
    gap: 8px;
}

.nsh-char-count {
    flex-shrink: 0;
    font-size: 12px;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.nsh-serial-select {
    max-width: 220px;
}

.nsh-dialog-kv {
    margin: 0;
    display: flex;
    gap: 12px;
    font-size: 13px;
}

.nsh-dialog-kv__k {
    width: 64px;
    flex: none;
    color: var(--text-muted);
}

.nsh-dialog-kv__v {
    color: var(--text-main);
    font-weight: 500;
}

.nsh-dialog-reason {
    margin: 0;
    font-size: 14px;
    line-height: 1.65;
    color: var(--text-secondary);
}

@container (max-width: 820px) {
    .nsh-work-row {
        grid-template-columns: 56px minmax(0, 1fr) auto;
    }

    .nsh-vis-col {
        display: none;
    }

    .nsh-vis-inline {
        display: inline-flex;
    }

    .nsh-action-col {
        gap: 4px;
    }
}

@container (max-width: 640px) {
    .nsh-main {
        padding: 16px 14px 40px;
    }

    .nsh-filter-bar__search,
    .nsh-filter-bar__select {
        width: 100%;
    }

    .nsh-filter-bar__meta {
        margin-left: 0;
        width: 100%;
    }

    .nsh-work-row {
        grid-template-columns: 48px minmax(0, 1fr);
        padding: 14px;
        gap: 12px;
        align-items: start;
    }

    .nsh-cover-col,
    .nsh-mini-cover {
        width: 48px;
        height: 72px;
    }

    .nsh-action-col {
        grid-column: 1 / -1;
        justify-content: flex-start;
        padding-top: 8px;
        border-top: 1px solid var(--divider);
    }
}
</style>
