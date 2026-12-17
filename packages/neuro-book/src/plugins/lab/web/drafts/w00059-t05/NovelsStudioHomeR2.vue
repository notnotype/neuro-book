<script setup lang="ts">
/**
 * w00059 t05 第 2 轮静态稿：创作中心首页（`/studio`）、作品设置与分享链接管理、新建作品精简弹窗。
 * 严格沿用第 1 轮 52px 顶栏、nbook 亮/暗配色与素纸缺省护封，创作台保持克制工具化、零填充说明文案。
 */

import {
    Badge,
    Button,
    CopyButton,
    ModalDialog,
    DropdownMenu,
    EmptyState,
    Field,
    IconButton,
    Input,
    RadioGroup,
    SegmentedControl,
    Select,
    Separator,
    Switch,
    Tabs,
    TagInput,
    Textarea,
} from "@notnotype/nb-ui/components";
import type {
    BadgeTone,
    DropdownMenuItemData,
    RadioOption,
    SegmentedControlOption,
    SelectOption,
    TabsItem,
} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";

import {AI_DISCLOSURE_LABEL, formatWordCount, SERIAL_STATUS_LABEL, type AiDisclosure, type SerialStatus} from "./samples";
import {
    STUDIO_VISIBILITY_LABEL,
    STUDIO_VISIBILITY_SHORT_LABEL,
    STUDIO_WORKS,
    type StudioVisibility,
    type StudioWorkItem,
} from "./samples-r2";

const props = withDefaults(
    defineProps<{
        /** 页面视图："works" 创作中心作品列表 | "settings" 作品设置页。 */
        view?: "works" | "settings";
        /** 列表数据态："typical" 四态列表 | "empty" 无作品空态。 */
        worksState?: "typical" | "empty";
        /** 作品设置页所展示的可见性状态。 */
        settingsMode?: "unlisted" | "draft" | "removed";
        /** 作品设置页是否有封面图；false 时实时渲染第 1 轮素纸缺省护封。 */
        hasCover?: boolean;
        /** 作品设置页是否处于有未保存改动状态。 */
        dirty?: boolean;
        /** 是否初始展开“新建作品”弹窗。 */
        createDialogOpen?: boolean;
        /** 是否以管理员身份在用户菜单中显示“站点治理”。 */
        isAdmin?: boolean;
    }>(),
    {
        view: "works",
        worksState: "typical",
        settingsMode: "unlisted",
        hasCover: true,
        dirty: false,
        createDialogOpen: false,
        isAdmin: false,
    },
);

const searchQuery = ref("");
const visibilityFilter = ref<string>("all");
const removalDetailWork = ref<StudioWorkItem | null>(null);

const createOpen = ref(props.createDialogOpen);
const newTitle = ref("");
const newAi = ref<AiDisclosure>("human");
const newSerial = ref<SerialStatus>("ongoing");

const activeSettingsWork = computed<StudioWorkItem>(() => {
    if (props.settingsMode === "draft") return STUDIO_WORKS[2]!;
    if (props.settingsMode === "removed") return STUDIO_WORKS[3]!;
    return STUDIO_WORKS[1]!;
});

const editTitle = ref(activeSettingsWork.value.title);
const editSubtitle = ref(activeSettingsWork.value.subtitle);
const editSynopsis = ref(activeSettingsWork.value.synopsis);
const editTags = ref<string[]>([...activeSettingsWork.value.tags]);
const editAi = ref<AiDisclosure>(activeSettingsWork.value.aiDisclosure);
const editSerial = ref<SerialStatus>(activeSettingsWork.value.serialStatus);
const editVisibility = ref<StudioVisibility>(activeSettingsWork.value.visibility);
const editCommentsEnabled = ref(activeSettingsWork.value.commentsEnabled);
const coverPresent = ref(props.hasCover && activeSettingsWork.value.coverDataUrl !== undefined);
const isDirty = ref(props.dirty);
const resetLinkConfirmOpen = ref(false);
const shareUrl = ref(
    activeSettingsWork.value.shareUrl ?? "https://novels.neurobook.net/novels/w-twelve-letters?key=nbk_7f3a9c2e81b4d0f6e2a1",
);

const userMenuItems = computed<DropdownMenuItemData[]>(() => {
    const items: DropdownMenuItemData[] = [
        {id: "studio", label: "创作中心", iconClass: "i-lucide-pen-line"},
        {id: "account", label: "账号中心", iconClass: "i-lucide-user"},
    ];
    if (props.isAdmin) {
        items.push({id: "admin", label: "站点治理", iconClass: "i-lucide-shield"});
    }
    items.push({id: "sep", label: "", separator: true}, {id: "sign-out", label: "退出登录", iconClass: "i-lucide-log-out"});
    return items;
});

const hasRemovedWork = computed(() => STUDIO_WORKS.some((w) => w.visibility === "removed"));

const visibilityFilterOptions = computed<SelectOption[]>(() => {
    const base: SelectOption[] = [
        {value: "all", label: "全部可见性"},
        {value: "public", label: "公开", tone: "success"},
        {value: "unlisted", label: "仅凭链接可见", tone: "warning"},
        {value: "draft", label: "仅自己可见", tone: "neutral"},
    ];
    if (hasRemovedWork.value) {
        base.push({value: "removed", label: "已下架", tone: "danger"});
    }
    return base;
});

const filteredWorks = computed<readonly StudioWorkItem[]>(() => {
    if (props.worksState === "empty") return [];
    const q = searchQuery.value.trim().toLowerCase();
    return STUDIO_WORKS.filter((work) => {
        if (visibilityFilter.value !== "all" && work.visibility !== visibilityFilter.value) return false;
        if (q !== "" && !work.title.toLowerCase().includes(q)) return false;
        return true;
    });
});

const hasActiveFilter = computed(() => searchQuery.value.trim() !== "" || visibilityFilter.value !== "all");

const workTabs: TabsItem[] = [
    {value: "toc", label: "目录与卷章", count: activeSettingsWork.value.publishedChapterCount + activeSettingsWork.value.unpublishedChapterCount},
    {value: "settings", label: "作品设置"},
];
const activeWorkTab = ref("settings");

const aiSegmentOptions: SegmentedControlOption[] = [
    {value: "human", label: "纯人类创作"},
    {value: "ai_assisted", label: "AI 辅助"},
    {value: "ai_generated", label: "AI 生成"},
];

const serialSelectOptions: SelectOption[] = [
    {value: "ongoing", label: "连载中", tone: "accent"},
    {value: "completed", label: "已完结", tone: "success"},
    {value: "hiatus", label: "暂停", tone: "warning"},
    {value: "dropped", label: "断更", tone: "neutral"},
];

const visibilityRadioOptions: RadioOption[] = [
    {value: "draft", label: "仅自己可见", description: "仅作者本人可在工作台浏览与校对，不出现在公开书库。"},
    {value: "unlisted", label: "仅凭链接可见", description: "不进入公开书库，凭专属分享链接可阅读已发布章节。"},
    {value: "public", label: "公开", description: "进入公开书库，所有访客均可阅读已发布章节。"},
];

const isRemovedSettings = computed(() => editVisibility.value === "removed");

const independentStateFact = computed(() => {
    const pub = activeSettingsWork.value.publishedChapterCount;
    const unpub = activeSettingsWork.value.unpublishedChapterCount;
    if (editVisibility.value === "removed") {
        return `已下架冻结：共 ${pub} 章已发布内容均已暂停对外访问。`;
    }
    if (editVisibility.value === "draft") {
        return `当前仅自己可见：已发布 ${pub} 章暂不对外开放，未发布草稿 ${unpub} 章仅自己可见。`;
    }
    if (editVisibility.value === "unlisted") {
        return `凭链接可阅读已发布的 ${pub} 章；其余 ${unpub} 章未发布草稿不会对访客可见。`;
    }
    return `公开书库可阅读已发布的 ${pub} 章；其余 ${unpub} 章未发布草稿仅自己可见。`;
});

function clearFilters(): void {
    searchQuery.value = "";
    visibilityFilter.value = "all";
}

function visibilityTone(v: StudioVisibility): BadgeTone {
    switch (v) {
        case "public":
            return "success";
        case "unlisted":
            return "warning";
        case "draft":
            return "neutral";
        case "removed":
            return "danger";
    }
}

function visibilityIcon(v: StudioVisibility): string | undefined {
    if (v === "unlisted") return "i-lucide-link-2";
    if (v === "removed") return "i-lucide-shield-alert";
    return undefined;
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

function aiShortLabel(ai: AiDisclosure): string {
    return ai === "human" ? "纯人类" : AI_DISCLOSURE_LABEL[ai];
}

function rowMenuItems(work: StudioWorkItem): DropdownMenuItemData[] {
    const items: DropdownMenuItemData[] = [
        {id: "settings", label: "作品设置", iconClass: "i-lucide-sliders-horizontal"},
    ];
    if (work.visibility !== "removed") {
        items.push({id: "import", label: "导入文件", iconClass: "i-lucide-upload"});
    }
    if (work.visibility === "public") {
        items.push({id: "preview", label: "查看读者页", iconClass: "i-lucide-external-link"});
    } else if (work.visibility === "unlisted") {
        items.push({id: "copy-link", label: "复制分享链接", iconClass: "i-lucide-link-2"});
    }
    items.push(
        {id: "sep", label: "", separator: true},
        {id: "delete", label: "删除作品", iconClass: "i-lucide-trash-2", tone: "danger"},
    );
    return items;
}

function markDirty(): void {
    isDirty.value = true;
}

function confirmResetLink(): void {
    shareUrl.value = "https://novels.neurobook.net/novels/w-twelve-letters?key=nbk_9c4e18b07a6f3d12e580";
    resetLinkConfirmOpen.value = false;
}
</script>

<template>
    <div class="ns-page">
        <header class="ns-topbar">
            <div class="ns-topbar__inner">
                <div class="ns-topbar__left">
                    <a href="#library" class="ns-brand" @click.prevent>
                        <span class="ns-brand__en">NeuroBook</span>
                        <span class="ns-brand__sep" aria-hidden="true">/</span>
                        <span class="ns-brand__cn">小说</span>
                    </a>
                    <nav class="ns-nav" aria-label="主导航">
                        <a href="#library" class="ns-nav__link" @click.prevent>书库</a>
                        <a href="#studio" class="ns-nav__link" aria-current="page" @click.prevent>创作中心</a>
                    </nav>
                </div>

                <div class="ns-topbar__right">
                    <DropdownMenu :items="userMenuItems" align="end">
                        <Button variant="ghost" size="sm" class="ns-user-trigger">
                            <span class="ns-avatar" aria-hidden="true">沈</span>
                            <span class="ns-user-name">沈砚</span>
                            <span class="i-lucide-chevron-down ns-chevron" aria-hidden="true" />
                        </Button>
                    </DropdownMenu>
                </div>
            </div>
        </header>

        <!-- 视图 1：创作中心首页（作品管理表 / 空态） -->
        <main v-if="view === 'works'" class="ns-main ns-main--works">
            <div class="ns-page-head">
                <div class="ns-page-head__title-group">
                    <h1 class="ns-h1">创作中心</h1>
                    <span v-if="worksState !== 'empty'" class="ns-count-chip">{{ STUDIO_WORKS.length }} 部作品</span>
                </div>
                <Button
                    v-if="worksState !== 'empty'"
                    variant="primary"
                    size="sm"
                    icon-class="i-lucide-plus"
                    @click="createOpen = true"
                >
                    新建作品
                </Button>
            </div>

            <template v-if="worksState === 'empty'">
                <section class="ns-empty-panel">
                    <EmptyState icon-class="i-lucide-book-open" title="还没有作品">
                        <template #action>
                            <Button variant="primary" icon-class="i-lucide-plus" @click="createOpen = true">新建作品</Button>
                        </template>
                    </EmptyState>
                </section>
            </template>

            <template v-else>
                <div class="ns-filter-bar" role="search" aria-label="筛选作品">
                    <div class="ns-filter-bar__search">
                        <Input v-model="searchQuery" size="sm" placeholder="搜索作品名" clearable />
                    </div>
                    <div class="ns-filter-bar__select">
                        <Select v-model="visibilityFilter" size="sm" :options="visibilityFilterOptions" aria-label="按可见性筛选" />
                    </div>
                    <div class="ns-filter-bar__meta" role="status">
                        <span class="ns-meta-num">共 {{ filteredWorks.length }} 部</span>
                        <button
                            v-if="hasActiveFilter"
                            type="button"
                            class="ns-clear-link"
                            @click="clearFilters"
                        >
                            清除筛选
                        </button>
                    </div>
                </div>

                <section v-if="filteredWorks.length === 0" class="ns-empty-panel">
                    <EmptyState icon-class="i-lucide-search-x" title="没有符合条件的作品">
                        <template #action>
                            <Button variant="secondary" size="sm" @click="clearFilters">清除筛选</Button>
                        </template>
                    </EmptyState>
                </section>

                <section v-else class="ns-table-panel" aria-label="我的作品">
                    <ul class="ns-work-list">
                        <li v-for="work in filteredWorks" :key="work.id" class="ns-work-row">
                            <div class="ns-cover-col">
                                <img
                                    v-if="work.coverDataUrl"
                                    :src="work.coverDataUrl"
                                    :alt="`${work.title} 封面`"
                                    class="ns-mini-cover"
                                />
                                <div v-else class="ns-mini-cover ns-mini-cover--paper" aria-hidden="true">
                                    <span class="ns-mini-cover__rule" />
                                    <span class="ns-mini-cover__title">{{ work.title }}</span>
                                    <span class="ns-mini-cover__author">沈砚</span>
                                </div>
                            </div>

                            <div class="ns-info-col">
                                <div class="ns-info-row1">
                                    <a href="#work-toc" class="ns-work-title" @click.prevent>{{ work.title }}</a>
                                    <Badge size="sm" variant="outline" tone="neutral">{{ aiShortLabel(work.aiDisclosure) }}</Badge>
                                </div>

                                <div class="ns-info-row2">
                                    <Badge
                                        class="ns-vis-inline"
                                        size="sm"
                                        :variant="work.visibility === 'unlisted' ? 'outline' : 'soft'"
                                        :tone="visibilityTone(work.visibility)"
                                        :dot="work.visibility === 'public' || work.visibility === 'draft'"
                                        :icon-class="visibilityIcon(work.visibility)"
                                    >
                                        {{ STUDIO_VISIBILITY_SHORT_LABEL[work.visibility] }}
                                    </Badge>
                                    <Badge size="sm" variant="soft" :tone="serialTone(work.serialStatus)" dot>
                                        {{ SERIAL_STATUS_LABEL[work.serialStatus] }}
                                    </Badge>
                                    <span class="ns-stats">
                                        已发布 {{ work.publishedChapterCount }} 章<template v-if="work.unpublishedChapterCount > 0"> · 未发布 {{ work.unpublishedChapterCount }} 章</template>
                                        · {{ formatWordCount(work.wordCount) }} · {{ work.updatedLabel }}更新
                                    </span>
                                </div>

                                <div class="ns-info-row3">
                                    <template v-if="work.visibility === 'removed'">
                                        <span class="ns-removed-line">
                                            <span class="i-lucide-shield-alert ns-removed-line__icon" aria-hidden="true" />
                                            <span class="ns-removed-line__text">下架原因：{{ work.removalReason }}</span>
                                        </span>
                                    </template>
                                    <span v-else class="ns-activity-line">{{ work.latestActivityLabel }}</span>
                                </div>
                            </div>

                            <div class="ns-vis-col">
                                <Badge
                                    size="sm"
                                    :variant="work.visibility === 'unlisted' ? 'outline' : 'soft'"
                                    :tone="visibilityTone(work.visibility)"
                                    :dot="work.visibility === 'public' || work.visibility === 'draft'"
                                    :icon-class="visibilityIcon(work.visibility)"
                                >
                                    {{ STUDIO_VISIBILITY_SHORT_LABEL[work.visibility] }}
                                </Badge>
                            </div>

                            <div class="ns-action-col">
                                <template v-if="work.visibility === 'removed'">
                                    <Button variant="secondary" size="sm" @click="removalDetailWork = work">查看详情</Button>
                                    <Button variant="subtle" size="sm">目录只读</Button>
                                </template>
                                <template v-else>
                                    <Button variant="secondary" size="sm">管理目录</Button>
                                    <Button variant="subtle" size="sm">写新章</Button>
                                </template>
                                <DropdownMenu :items="rowMenuItems(work)" align="end">
                                    <IconButton icon-class="i-lucide-more-horizontal" aria-label="更多作品操作" title="更多作品操作" size="sm" />
                                </DropdownMenu>
                            </div>
                        </li>
                    </ul>
                </section>
            </template>
        </main>

        <!-- 视图 2：作品设置与分享链接管理 -->
        <main v-else class="ns-main ns-main--settings">
            <div class="ns-back-rail">
                <a href="#studio" class="ns-back-link" @click.prevent>
                    <span class="i-lucide-arrow-left" aria-hidden="true" />
                    <span>返回创作中心</span>
                </a>
                <Badge
                    size="sm"
                    :variant="editVisibility === 'unlisted' ? 'outline' : 'soft'"
                    :tone="visibilityTone(editVisibility)"
                    :dot="editVisibility === 'public' || editVisibility === 'draft'"
                    :icon-class="visibilityIcon(editVisibility)"
                >
                    {{ STUDIO_VISIBILITY_LABEL[editVisibility] }}
                </Badge>
            </div>

            <div class="ns-work-header">
                <div class="ns-work-header__title-row">
                    <h1 class="ns-h1">{{ editTitle || "未命名作品" }}</h1>
                </div>
                <Tabs v-model="activeWorkTab" :items="workTabs" size="md" />
            </div>

            <section class="ns-settings-panel" aria-label="作品设置">

                <div class="ns-settings-body">
                    <!-- 区段 1：基本信息与封面 -->
                    <section class="ns-section">
                        <h2 class="ns-section__title">基本信息与封面</h2>
                        <div class="ns-basic-grid">
                            <div class="ns-form-stack">
                                <div class="ns-title-pair">
                                    <Field label="作品名称" required>
                                        <div class="ns-input-with-count">
                                            <Input v-model="editTitle" :maxlength="80" @update:model-value="markDirty" />
                                            <span class="ns-char-count">{{ editTitle.length }}/80</span>
                                        </div>
                                    </Field>

                                    <Field label="副标题">
                                        <div class="ns-input-with-count">
                                            <Input v-model="editSubtitle" :maxlength="120" placeholder="选填" @update:model-value="markDirty" />
                                            <span class="ns-char-count">{{ editSubtitle.length }}/120</span>
                                        </div>
                                    </Field>
                                </div>

                                <Field label="简介">
                                    <Textarea
                                        v-model="editSynopsis"
                                        :rows="2"
                                        placeholder="作品导读或故事梗概（选填）"
                                        @update:model-value="markDirty"
                                    />
                                    <div class="ns-field-foot">
                                        <span class="ns-char-count">{{ editSynopsis.length }}/2000</span>
                                    </div>
                                </Field>

                                <Field :label="`标签（${editTags.length}/10）`">
                                    <TagInput
                                        v-model="editTags"
                                        placeholder="输入标签后按回车，单标签不超过 24 字"
                                        @update:model-value="markDirty"
                                    />
                                </Field>
                            </div>

                            <div class="ns-cover-editor">
                                <span class="ns-cover-editor__label">书封</span>
                                <div class="ns-cover-preview">
                                    <img
                                        v-if="coverPresent && activeSettingsWork.coverDataUrl"
                                        :src="activeSettingsWork.coverDataUrl"
                                        :alt="`${editTitle} 封面预览`"
                                        class="ns-cover-img"
                                    />
                                    <div v-else class="ns-cover-paper" aria-label="素纸缺省护封预览">
                                        <div class="ns-cover-paper__frame">
                                            <span class="ns-cover-paper__orn" />
                                            <span class="ns-cover-paper__title">{{ editTitle || "未命名作品" }}</span>
                                            <span class="ns-cover-paper__author">沈砚 · 著</span>
                                        </div>
                                    </div>
                                </div>
                                <div class="ns-cover-actions">
                                    <Button variant="secondary" size="sm" icon-class="i-lucide-upload" @click="markDirty">
                                        {{ coverPresent ? "更换封面" : "上传封面" }}
                                    </Button>
                                    <Button
                                        v-if="coverPresent"
                                        variant="ghost"
                                        size="sm"
                                        @click="coverPresent = false; markDirty()"
                                    >
                                        移除封面
                                    </Button>
                                </div>
                                <p class="ns-spec-hint">PNG / JPEG / WebP<br>≤ 5 MB · ≤ 4096×4096</p>
                            </div>
                        </div>
                    </section>

                    <Separator />

                    <!-- 区段 2：发布属性与可见性 -->
                    <section class="ns-section">
                        <h2 class="ns-section__title">发布属性与可见性</h2>
                        <div class="ns-form-stack">
                            <div class="ns-inline-fields">
                                <Field label="AI 创作方式" required group>
                                    <SegmentedControl
                                        v-model="editAi"
                                        :options="aiSegmentOptions"
                                        size="sm"
                                        @update:model-value="markDirty"
                                    />
                                </Field>

                                <Field label="连载状态" required>
                                    <div class="ns-serial-select">
                                        <Select v-model="editSerial" :options="serialSelectOptions" @update:model-value="markDirty" />
                                    </div>
                                </Field>
                            </div>

                            <Field label="作品可见性" required group>
                                <RadioGroup
                                    v-model="editVisibility"
                                    :options="visibilityRadioOptions"
                                    :disabled="isRemovedSettings"
                                    :columns="2"
                                    variant="tile"
                                    class="ns-vis-radio"
                                    @update:model-value="markDirty"
                                />
                            </Field>

                            <p class="ns-fact-line" role="status">{{ independentStateFact }}</p>

                            <div v-if="editVisibility === 'unlisted'" class="ns-share-box">
                                <div class="ns-share-box__row">
                                    <div class="ns-share-url select-text" :title="shareUrl">{{ shareUrl }}</div>
                                    <CopyButton :text="shareUrl" label="复制链接" />
                                </div>
                                <div class="ns-share-box__danger-row">
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        icon-class="i-lucide-refresh-cw"
                                        class="ns-reset-link-btn"
                                        @click="resetLinkConfirmOpen = true"
                                    >
                                        重置链接
                                    </Button>
                                    <span class="ns-share-box__note">重置后旧链接及已打开的访问权限立即失效</span>
                                </div>
                            </div>
                        </div>
                    </section>

                    <Separator />

                    <!-- 区段 3：读者互动 -->
                    <section class="ns-section">
                        <h2 class="ns-section__title">读者互动</h2>
                        <div class="ns-switch-row">
                            <div class="ns-switch-row__text">
                                <span class="ns-switch-row__label">允许读者评论</span>
                                <span v-if="!editCommentsEnabled" class="ns-switch-row__note">已有评论仍可读，暂停发表新评论</span>
                            </div>
                            <Switch v-model="editCommentsEnabled" aria-label="允许读者评论" @update:model-value="markDirty" />
                        </div>
                    </section>

                    <!-- 保存条（固定左侧状态位，零位移） -->
                    <div class="ns-save-bar">
                        <div class="ns-save-bar__status" role="status">
                            <template v-if="isDirty">
                                <span class="ns-dirty-dot" aria-hidden="true" />
                                <span>有未保存的更改</span>
                            </template>
                        </div>
                        <div class="ns-save-bar__actions">
                            <Button variant="ghost" size="sm" :disabled="!isDirty" @click="isDirty = false">放弃更改</Button>
                            <Button
                                variant="primary"
                                size="sm"
                                :disabled="!isDirty || editTitle.trim() === ''"
                                @click="isDirty = false"
                            >
                                保存设置
                            </Button>
                        </div>
                    </div>

                    <Separator class="ns-danger-sep" />

                    <!-- 隔离危险区 -->
                    <section class="ns-danger-zone">
                        <div>
                            <h2 class="ns-danger-zone__title">删除作品</h2>
                            <p class="ns-danger-zone__desc">删除后作品、全部卷章、历史版本与评论均不可恢复。</p>
                        </div>
                        <Button variant="danger" size="sm">删除作品</Button>
                    </section>
                </div>
                <div v-if="isRemovedSettings" class="r2-notice r2-notice--danger" role="status">
                    <p class="r2-notice__text"><strong>作品已由管理员下架</strong> {{ `${activeSettingsWork.removalReason ?? ''}（处理时间：${activeSettingsWork.removedAtLabel ?? ''}）` }}</p>
                </div>
            </section>
        </main>

        <!-- 新建作品精简弹窗 -->
        <ModalDialog :dirty="false"
            v-model:open="createOpen"
            size="md"
            title="新建作品"
            :closable="true"
            :show-cancel="true"
            confirm-label="创建作品"
            cancel-label="取消"
            @confirm="createOpen = false"
        >
            <div class="ns-dialog-stack">
                <Field label="作品名称" required>
                    <div class="ns-input-with-count">
                        <Input v-model="newTitle" :maxlength="80" placeholder="输入作品名称（1–80 字）" />
                        <span class="ns-char-count">{{ newTitle.length }}/80</span>
                    </div>
                </Field>

                <Field label="AI 创作方式" required group>
                    <SegmentedControl v-model="newAi" :options="aiSegmentOptions" size="sm" />
                </Field>

                <Field label="连载状态" required>
                    <div class="ns-serial-select">
                        <Select v-model="newSerial" :options="serialSelectOptions" />
                    </div>
                </Field>
            </div>
            <template #status>
                <span>新作品默认「仅自己可见」</span>
            </template>
        </ModalDialog>

        <!-- 下架原因全文弹窗 -->
        <ModalDialog :dirty="false"
            :open="removalDetailWork !== null"
            size="md"
            title="作品下架说明"
            :closable="true"
            :show-cancel="false"
            confirm-label="关闭"
            @update:open="removalDetailWork = null"
            @confirm="removalDetailWork = null"
        >
            <div v-if="removalDetailWork" class="ns-dialog-stack">
                <p class="ns-dialog-kv">
                    <span class="ns-dialog-kv__k">作品</span>
                    <span class="ns-dialog-kv__v">{{ removalDetailWork.title }}</span>
                </p>
                <p class="ns-dialog-kv">
                    <span class="ns-dialog-kv__k">处理时间</span>
                    <span class="ns-dialog-kv__v ns-meta-num">{{ removalDetailWork.removedAtLabel }}</span>
                </p>
                <p class="ns-dialog-reason select-text">{{ removalDetailWork.removalReason }}</p>
            </div>
        </ModalDialog>

        <!-- 重置分享链接二次确认 -->
        <ModalDialog :dirty="false"
            v-model:open="resetLinkConfirmOpen"
            size="sm"
            title="重置分享链接？"
            :show-cancel="true"
            confirm-label="重置链接"
            cancel-label="取消"
            @confirm="confirmResetLink"
        >
            <p class="ns-dialog-reason">旧分享链接以及访客已打开的访问权限将立即失效，需要把新链接重新发给试读者。</p>
        </ModalDialog>
    </div>
</template>

<style scoped>
.ns-page {
    container-type: inline-size;
    min-height: 100%;
    background: var(--bg-main);
    color: var(--text-main);
    font-family: var(--font-sans);
}

/* 共享 52px 顶栏（与第 1 轮严格一致） */
.ns-topbar {
    position: sticky;
    top: 0;
    z-index: 20;
    height: 52px;
    background: var(--toolbar-surface);
    border-bottom: 1px solid var(--divider);
    backdrop-filter: blur(12px);
}

.ns-topbar__inner {
    max-width: 1120px;
    height: 100%;
    margin: 0 auto;
    padding: 0 24px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
}

.ns-topbar__left {
    display: flex;
    align-items: center;
    gap: 24px;
    min-width: 0;
}

.ns-brand {
    display: inline-flex;
    align-items: baseline;
    gap: 6px;
    text-decoration: none;
    color: var(--text-main);
    white-space: nowrap;
}

.ns-brand__en {
    font-size: 15px;
    font-weight: 600;
    letter-spacing: -0.01em;
}

.ns-brand__sep {
    color: var(--text-subtle);
    font-size: 13px;
}

.ns-brand__cn {
    font-size: 14px;
    font-weight: 500;
    color: var(--text-secondary);
}

.ns-nav {
    display: flex;
    align-items: center;
    gap: 4px;
}

.ns-nav__link {
    display: inline-flex;
    align-items: center;
    height: 32px;
    padding: 0 10px;
    border-radius: var(--radius-button-sm);
    font-size: 14px;
    color: var(--text-secondary);
    text-decoration: none;
    transition: background var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.ns-nav__link:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.ns-nav__link[aria-current="page"] {
    color: var(--text-main);
    font-weight: 600;
}

.ns-user-trigger {
    gap: 8px;
}

.ns-avatar {
    width: 22px;
    height: 22px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--accent-main) 14%, var(--bg-panel));
    color: var(--accent-text);
    font-size: 12px;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
}

.ns-user-name {
    font-size: 13px;
    color: var(--text-main);
}

.ns-chevron {
    font-size: 14px;
    color: var(--text-muted);
}

/* 主内容区 */
.ns-main {
    margin: 0 auto;
    padding: 24px 24px 56px;
}

.ns-main--works {
    max-width: 1040px;
}

.ns-main--settings {
    max-width: 960px;
    padding: 16px 24px 36px;
}

.ns-page-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    min-height: 40px;
    margin-bottom: 16px;
}

.ns-page-head__title-group {
    display: flex;
    align-items: baseline;
    gap: 10px;
}

.ns-h1 {
    margin: 0;
    font-size: 20px;
    font-weight: 600;
    line-height: 1.3;
    letter-spacing: -0.01em;
    color: var(--text-main);
}

.ns-count-chip {
    font-size: 13px;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

/* 筛选条 */
.ns-filter-bar {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 14px;
    flex-wrap: wrap;
}

.ns-filter-bar__search {
    width: 240px;
    min-width: 0;
}

.ns-filter-bar__select {
    width: 152px;
    min-width: 0;
}

.ns-filter-bar__meta {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: 12px;
    min-height: 28px;
    font-size: 13px;
    color: var(--text-muted);
}

.ns-meta-num {
    font-variant-numeric: tabular-nums;
}

.ns-clear-link {
    border: 0;
    background: transparent;
    padding: 4px 6px;
    min-height: 28px;
    color: var(--accent-text);
    font-size: 13px;
    cursor: pointer;
    border-radius: var(--radius-button-sm);
}

.ns-clear-link:hover {
    background: var(--bg-hover);
}

/* 空态面板 */
.ns-empty-panel {
    background: var(--panel-surface);
    border: 1px solid var(--divider);
    border-radius: var(--radius-panel);
    padding: 56px 24px;
}

/* 单列等高作品管理表 */
.ns-table-panel {
    background: var(--panel-surface);
    border: 1px solid var(--divider);
    border-radius: var(--radius-panel);
    overflow: hidden;
}

.ns-work-list {
    list-style: none;
    margin: 0;
    padding: 0;
}

.ns-work-row {
    display: grid;
    grid-template-columns: 56px minmax(0, 1fr) 112px 206px;
    align-items: center;
    gap: 16px;
    padding: 16px 20px;
    border-bottom: 1px solid var(--divider);
    transition: background var(--motion-fast) var(--ease-layout);
}

.ns-work-row:last-child {
    border-bottom: 0;
}

.ns-work-row:hover {
    background: color-mix(in srgb, var(--bg-hover) 55%, transparent);
}

.ns-cover-col {
    width: 56px;
}

.ns-mini-cover {
    width: 56px;
    height: 84px;
    border-radius: 4px;
    display: block;
    object-fit: cover;
    border: 1px solid var(--divider);
    background: var(--bg-main);
}

.ns-mini-cover--paper {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
    padding: 7px 5px;
    background: color-mix(in srgb, var(--bg-main) 72%, var(--bg-panel));
    text-align: center;
    box-shadow: inset 0 0 0 2px var(--bg-panel), inset 0 0 0 3px color-mix(in srgb, var(--divider) 80%, transparent);
}

.ns-mini-cover__rule {
    width: 18px;
    height: 1px;
    background: var(--text-subtle);
    opacity: 0.6;
}

.ns-mini-cover__title {
    font-family: var(--font-display);
    font-size: 10px;
    line-height: 1.25;
    font-weight: 600;
    color: var(--text-main);
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
}

.ns-mini-cover__author {
    font-family: var(--font-display);
    font-size: 8px;
    color: var(--text-muted);
}

.ns-info-col {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.ns-info-row1 {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.ns-work-title {
    font-size: 16px;
    font-weight: 600;
    color: var(--text-main);
    text-decoration: none;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ns-work-title:hover {
    color: var(--accent-text);
}

.ns-info-row2 {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    min-height: 22px;
}

.ns-vis-inline {
    display: none;
}

.ns-stats {
    font-size: 13px;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.ns-info-row3 {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 22px;
    min-width: 0;
}

.ns-activity-line {
    font-size: 13px;
    color: var(--text-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ns-removed-line {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    color: var(--status-danger);
    font-size: 13px;
}

.ns-removed-line__icon {
    flex: none;
    font-size: 14px;
}

.ns-removed-line__text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ns-vis-col {
    display: flex;
    align-items: center;
    justify-content: flex-start;
}

.ns-action-col {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
}

/* 作品设置视图 */
.ns-back-rail {
    height: 32px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 4px;
}

.ns-back-link {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 8px 0 4px;
    border-radius: var(--radius-button-sm);
    font-size: 13px;
    color: var(--text-secondary);
    text-decoration: none;
}

.ns-back-link:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.ns-work-header {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-bottom: 14px;
}

.ns-work-header__title-row {
    display: flex;
    align-items: center;
    gap: 12px;
}

.ns-settings-panel {
    background: var(--panel-surface);
    border: 1px solid var(--divider);
    border-radius: var(--radius-panel);
    overflow: hidden;
}

.ns-settings-body {
    padding: 20px 28px 24px;
}

.ns-section {
    padding: 0 0 16px;
}

.ns-section:not(:first-child) {
    padding-top: 16px;
}

.ns-section__title {
    margin: 0 0 12px;
    font-size: 15px;
    font-weight: 600;
    color: var(--text-main);
}

.ns-basic-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 156px;
    gap: 28px;
    align-items: start;
}

.ns-title-pair {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px;
}

.ns-form-stack {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
}

.ns-input-with-count {
    position: relative;
    display: flex;
    align-items: center;
    gap: 8px;
}

.ns-input-with-count > :first-child {
    flex: 1;
    min-width: 0;
}

.ns-char-count {
    flex: none;
    font-size: 12px;
    color: var(--text-subtle);
    font-variant-numeric: tabular-nums;
}

.ns-field-foot {
    display: flex;
    justify-content: flex-end;
    margin-top: 4px;
}

.ns-cover-editor {
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.ns-cover-editor__label {
    font-size: 13px;
    font-weight: 500;
    color: var(--text-secondary);
}

.ns-cover-preview {
    width: 116px;
    height: 174px;
    border-radius: 6px;
    overflow: hidden;
    border: 1px solid var(--divider);
    background: var(--bg-main);
}

.ns-cover-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
}

.ns-cover-paper {
    width: 100%;
    height: 100%;
    padding: 10px;
    background: color-mix(in srgb, var(--bg-main) 75%, var(--bg-panel));
    display: flex;
}

.ns-cover-paper__frame {
    flex: 1;
    border: 1px solid color-mix(in srgb, var(--divider) 95%, transparent);
    padding: 16px 10px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
    text-align: center;
}

.ns-cover-paper__orn {
    width: 28px;
    height: 1px;
    background: var(--text-subtle);
    opacity: 0.65;
}

.ns-cover-paper__title {
    font-family: var(--font-display);
    font-size: 15px;
    line-height: 1.45;
    font-weight: 600;
    color: var(--text-main);
    word-break: break-word;
}

.ns-cover-paper__author {
    font-family: var(--font-display);
    font-size: 11px;
    color: var(--text-muted);
    letter-spacing: 0.12em;
}

.ns-cover-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}

.ns-spec-hint {
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--text-subtle);
}

.ns-inline-fields {
    display: flex;
    align-items: flex-end;
    gap: 20px;
    flex-wrap: wrap;
}

.ns-serial-select {
    width: 156px;
}

.ns-vis-radio {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
}

.ns-fact-line {
    margin: 0;
    font-size: 13px;
    line-height: 1.5;
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
}

/* unlisted 分享链接块（复制与重置物理分层） */
.ns-share-box {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px 14px;
    border-radius: var(--radius-menu);
    border: 1px solid var(--divider);
    background: var(--bg-main);
}

.ns-share-box__row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.ns-share-url {
    flex: 1;
    min-width: 0;
    font-family: var(--font-mono);
    font-size: 12px;
    color: var(--text-main);
    background: var(--bg-panel);
    border: 1px solid var(--divider);
    border-radius: var(--radius-button-sm);
    padding: 6px 10px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ns-share-box__danger-row {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    padding-top: 8px;
    border-top: 1px solid var(--divider);
}

.ns-reset-link-btn:hover {
    color: var(--status-danger);
}

.ns-share-box__note {
    font-size: 12px;
    color: var(--text-muted);
}

.ns-switch-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    min-height: 36px;
}

.ns-switch-row__text {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.ns-switch-row__label {
    font-size: 14px;
    font-weight: 500;
    color: var(--text-main);
}

.ns-switch-row__note {
    font-size: 12px;
    color: var(--text-muted);
}

/* 底部保存条 */
.ns-save-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding-top: 14px;
    border-top: 1px solid var(--divider);
    min-height: 48px;
}

.ns-save-bar__status {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: var(--text-secondary);
    min-height: 20px;
}

.ns-dirty-dot {
    width: 7px;
    height: 7px;
    border-radius: 999px;
    background: var(--status-warning);
}

.ns-save-bar__actions {
    display: flex;
    align-items: center;
    gap: 8px;
}

.ns-danger-sep {
    margin: 20px 0 16px;
}

.ns-danger-zone {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
}

.ns-danger-zone__title {
    margin: 0 0 4px;
    font-size: 14px;
    font-weight: 600;
    color: var(--text-main);
}

.ns-danger-zone__desc {
    margin: 0;
    font-size: 13px;
    color: var(--text-muted);
}

/* 弹窗内部 */
.ns-dialog-stack {
    display: flex;
    flex-direction: column;
    gap: 16px;
}

.ns-dialog-kv {
    margin: 0;
    display: flex;
    gap: 12px;
    font-size: 13px;
}

.ns-dialog-kv__k {
    width: 64px;
    flex: none;
    color: var(--text-muted);
}

.ns-dialog-kv__v {
    color: var(--text-main);
    font-weight: 500;
}

.ns-dialog-reason {
    margin: 0;
    font-size: 14px;
    line-height: 1.65;
    color: var(--text-secondary);
}

/* 窄屏保底（768px / 390px 零横向溢出） */
@container (max-width: 820px) {
    .ns-work-row {
        grid-template-columns: 56px minmax(0, 1fr) auto;
    }

    .ns-vis-col {
        display: none;
    }

    .ns-vis-inline {
        display: inline-flex;
    }

    .ns-action-col {
        gap: 4px;
    }
}

@container (max-width: 640px) {
    .ns-topbar__inner {
        padding: 0 14px;
    }

    .ns-topbar__left {
        gap: 12px;
    }

    .ns-user-name {
        display: none;
    }

    .ns-main {
        padding: 16px 14px 40px;
    }

    .ns-filter-bar__search,
    .ns-filter-bar__select {
        width: 100%;
    }

    .ns-filter-bar__meta {
        margin-left: 0;
        width: 100%;
    }

    .ns-work-row {
        grid-template-columns: 48px minmax(0, 1fr);
        padding: 14px;
        gap: 12px;
        align-items: start;
    }

    .ns-cover-col,
    .ns-mini-cover {
        width: 48px;
        height: 72px;
    }

    .ns-action-col {
        grid-column: 1 / -1;
        justify-content: flex-start;
        padding-top: 8px;
        border-top: 1px solid var(--divider);
    }

    .ns-settings-body {
        padding: 18px 16px 24px;
    }

    .ns-basic-grid,
    .ns-title-pair,
    .ns-vis-radio {
        grid-template-columns: minmax(0, 1fr);
    }

    .ns-cover-editor {
        order: -1;
    }

    .ns-save-bar,
    .ns-danger-zone {
        flex-direction: column;
        align-items: stretch;
    }

    .ns-save-bar__actions {
        justify-content: flex-end;
    }
}

/* 状态条停在所在区块末尾：出现时上面的内容不移动。 */
.r2-notice { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; padding: 6px 12px; border-top: 1px solid var(--divider); font-size: var(--text-xs); color: var(--text-main); }
.r2-notice--warning { background: var(--status-warning-bg); }
.r2-notice--danger { background: var(--status-danger-bg); }
.r2-notice--info { background: var(--status-info-bg); }
.r2-notice__text { flex: 1; min-width: min(12em, 100%); }
.r2-notice__actions { display: flex; flex-wrap: wrap; gap: 8px; }
</style>
