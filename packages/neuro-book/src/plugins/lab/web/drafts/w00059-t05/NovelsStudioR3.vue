<script setup lang="ts">
/**
 * w00059 t05 第 3 轮静态稿：A1/A2 融合作品工作台 + 彻底去 `<Banner>`（全常驻固定高状态轨）。
 *
 * 融合方案（开发者 2026-12-07 拍板）：
 * - 顶部固定 `52px` 三段等稳顶栏（`grid-template-columns: 1fr auto 1fr`）：
 *   左区「← 创作中心 + 书名 + 左树折叠按钮」；中区 `Tabs` 绝对居中切「写作 / 目录 64 / 设置」；右区固定等高动作槽。
 * - 默认进入「写作」一体化工作台（280px 左目录树 + 右暖纸专注稿面），点击左树折叠按钮或按 `⌘\`/`Ctrl+\`
 *   平滑收起进入纯专注写作态（稿面居中扩至 760px）；左树底栏固定一行「管理全部卷章」直达目录总表。
 * - 「版本历史」沿用定案 C2 独立宽 `Dialog`（左 280px 版本清单 + 右宋体全文只读预览 + 顶部常驻 40px 摘要轨）。
 * - 零 `<Banner>`：所有 409 / 422 / 已下架提醒均原位落在常驻固定高状态轨内，0px 布局位移。
 */

import {
    AlertDialog,
    Badge,
    Button,
    Collapsible,
    CopyButton,
    ModalDialog,
    DropdownMenu,
    Field,
    IconButton,
    Input,
    Popover,
    RadioGroup,
    Select,
    Switch,
    Tabs,
    TagInput,
    Textarea,
} from "@notnotype/nb-ui/components";
import type {
    BadgeTone,
    DropdownMenuItemData,
    RadioOption,
    SelectOption,
    TabsItem,
} from "@notnotype/nb-ui/components";
import {computed, onBeforeUnmount, onMounted, ref} from "vue";

import {formatWordCount, type AiDisclosure, type ChapterKind, type SerialStatus} from "./samples";
import {
    STUDIO_CHAPTER_REVISIONS,
    STUDIO_EDITOR_AUTHOR_NOTE,
    STUDIO_EDITOR_DRAFT_TEXT,
    STUDIO_EDITOR_MALFORMED_TEXT,
    STUDIO_TOC_VOLUMES,
    STUDIO_VISIBILITY_LABEL,
    STUDIO_WORKS,
    type StudioChapterStatus,
    type StudioRevisionItem,
    type StudioTocChapter,
    type StudioVisibility,
} from "./samples-r2";

const props = withDefaults(
    defineProps<{
        /** 顶栏当前视图："write" 写作工作台 | "toc" 目录总表 | "settings" 作品设置。 */
        initialTab?: "write" | "toc" | "settings";
        /** 写作态左目录树是否初始折叠（true 为纯专注写作态）。 */
        sidebarCollapsed?: boolean;
        /** 写作态常驻 40px 状态轨形态。 */
        editorAlert?: "none" | "draft-conflict" | "malformed-comment";
        /** 目录总表常驻 40px 状态轨是否显示 409 toc_conflict。 */
        tocConflict?: boolean;
        /** 作品设置选用的样本作品 id："w-twelve-letters"(unlisted) | "w-archived-test"(removed) | "w-clockmaker"(public)。 */
        settingsWorkId?: string;
        /** 是否初始打开定案 C2 版本历史宽 Dialog。 */
        initialHistoryOpen?: boolean;
        /** 是否初始展开已下架原因详情 Popover。 */
        initialRemovedDetailOpen?: boolean;
    }>(),
    {
        initialTab: "write",
        sidebarCollapsed: false,
        editorAlert: "none",
        tocConflict: false,
        settingsWorkId: "w-twelve-letters",
        initialHistoryOpen: false,
        initialRemovedDetailOpen: false,
    },
);

const activeTab = ref<"write" | "toc" | "settings">(props.initialTab);
const treeCollapsed = ref(props.sidebarCollapsed);
const currentEditorAlert = ref<"none" | "draft-conflict" | "malformed-comment">(props.editorAlert);
const tocConflictVisible = ref(props.tocConflict);
const highlightMalformed = ref(props.editorAlert === "malformed-comment");
const historyDialogOpen = ref(props.initialHistoryOpen);
const removedDetailOpen = ref(props.initialRemovedDetailOpen);
const publishDialogOpen = ref(false);
const rollbackTarget = ref<StudioRevisionItem | null>(null);
const selectedRevId = ref<string>(STUDIO_CHAPTER_REVISIONS[1]?.id ?? "rev-3");
const selectedChapterId = ref("ch-14");
const chapterKind = ref<ChapterKind>("chapter");
const chapterTitle = ref("第十四章 灯塔下的发条声");
const draftBody = ref(
    props.editorAlert === "malformed-comment"
        ? STUDIO_EDITOR_MALFORMED_TEXT
        : STUDIO_EDITOR_DRAFT_TEXT,
);
const authorNote = ref(STUDIO_EDITOR_AUTHOR_NOTE);
const publishNote = ref("补全航海副簿细节，校订两处私有批注");

const openVolumes = ref<Record<string, boolean>>({
    __unvol: true,
    "vol-1": true,
    "vol-2": true,
});
const allVolumesExpanded = computed(() => Object.values(openVolumes.value).every(Boolean));

// 作品设置状态
const activeSettingsWork = computed(
    () => STUDIO_WORKS.find((w) => w.id === props.settingsWorkId) ?? STUDIO_WORKS[0],
);
const isRemovedWork = computed(() => activeSettingsWork.value.visibility === "removed");
const editTitle = ref(activeSettingsWork.value.title);
const editSubtitle = ref(activeSettingsWork.value.subtitle);
const editSynopsis = ref(activeSettingsWork.value.synopsis);
const editTags = ref<string[]>([...activeSettingsWork.value.tags]);
const editVisibility = ref<StudioVisibility>(activeSettingsWork.value.visibility);
const editSerialStatus = ref<SerialStatus>(activeSettingsWork.value.serialStatus);
const editAiDisclosure = ref<AiDisclosure>(activeSettingsWork.value.aiDisclosure);
const editCommentsEnabled = ref(activeSettingsWork.value.commentsEnabled);
const settingsDirty = ref(false);
const shareUrl = ref(
    activeSettingsWork.value.shareUrl ??
        "https://novels.neurobook.net/novels/w-twelve-letters?key=nbk_7f3a9c2e81b4d0f6e2a1",
);

const headerWorkTitle = computed(() =>
    activeTab.value === "settings" ? activeSettingsWork.value.title : "白雾港的钟表师",
);

const topTabs = computed<TabsItem[]>(() => [
    {value: "write", label: "写作"},
    {value: "toc", label: "目录", count: activeTab.value === "settings" ? activeSettingsWork.value.publishedChapterCount + activeSettingsWork.value.unpublishedChapterCount : 64},
    {value: "settings", label: "设置"},
]);

const CHAPTER_KIND_LABEL: Record<ChapterKind, string> = {
    chapter: "正文",
    prologue: "序章",
    epilogue: "尾声",
    interlude: "番外",
    notice: "公告",
};

const chapterKindOptions: SelectOption[] = [
    {value: "chapter", label: "正文"},
    {value: "prologue", label: "序章"},
    {value: "epilogue", label: "尾声"},
    {value: "interlude", label: "番外"},
    {value: "notice", label: "公告"},
];

const visibilityOptions: RadioOption[] = [
    {value: "public", label: "公开", description: "进入公开书库与搜索"},
    {value: "unlisted", label: "仅凭链接可见", description: "不入公开书库，持密钥链接可读"},
    {value: "draft", label: "仅自己可见", description: "仅作者本人可在工作台读写"},
];

const serialStatusOptions: SelectOption[] = [
    {value: "ongoing", label: "连载中"},
    {value: "completed", label: "已完结"},
    {value: "hiatus", label: "暂缓更新"},
    {value: "dropped", label: "已停止"},
];

const aiDisclosureOptions: SelectOption[] = [
    {value: "human", label: "纯人类创作"},
    {value: "ai_assisted", label: "AI 辅助"},
    {value: "ai_generated", label: "AI 生成"},
];

const editorMoreItems: DropdownMenuItemData[] = [
    {id: "preview", label: "以读者视角预览", iconClass: "i-lucide-book-open"},
    {id: "unpublish", label: "撤回已发布版本", iconClass: "i-lucide-eye-off"},
    {id: "sep-1", label: "", separator: true},
    {id: "delete", label: "删除本章", iconClass: "i-lucide-trash-2", tone: "danger"},
];

const volumeMenuItems: DropdownMenuItemData[] = [
    {id: "rename", label: "重命名分卷", iconClass: "i-lucide-pencil"},
    {id: "move-up", label: "上移一卷", iconClass: "i-lucide-arrow-up"},
    {id: "sep-1", label: "", separator: true},
    {id: "dissolve", label: "解散分卷（章保留）", iconClass: "i-lucide-folder-minus", tone: "danger"},
];

const chapterRowMenuItems: DropdownMenuItemData[] = [
    {id: "edit", label: "打开编辑", iconClass: "i-lucide-pencil"},
    {id: "history", label: "查看版本历史", iconClass: "i-lucide-history"},
    {id: "sep-1", label: "", separator: true},
    {id: "delete", label: "删除章节", iconClass: "i-lucide-trash-2", tone: "danger"},
];

const selectedRevision = computed<StudioRevisionItem>(
    () =>
        STUDIO_CHAPTER_REVISIONS.find((r) => r.id === selectedRevId.value) ??
        STUDIO_CHAPTER_REVISIONS[0],
);

const cleanWordCount = computed(() => {
    const stripped = draftBody.value
        .replace(/<comment>[\s\S]*?<\/comment>/g, "")
        .replace(/<comment>[\s\S]*$/g, "")
        .replace(/\s+/g, "");
    return stripped.length;
});

const closedCommentCount = computed(
    () => (draftBody.value.match(/<comment>[\s\S]*?<\/comment>/g) ?? []).length,
);

function chapterStatusMeta(ch: StudioTocChapter): {
    label: string;
    tone: BadgeTone;
    dot: boolean;
    sub?: string;
} {
    switch (ch.status) {
        case "published_synced":
            return {label: "已发布", tone: "success", dot: true, sub: ch.latestVersionNo ? `v${ch.latestVersionNo}` : undefined};
        case "published_dirty":
            return {label: "草稿领先", tone: "warning", dot: true, sub: ch.latestVersionNo ? `线上 v${ch.latestVersionNo}` : undefined};
        case "draft_new":
            return {label: "未发布", tone: "neutral", dot: true};
        case "unpublished":
            return {label: "已撤回", tone: "neutral", dot: false};
    }
}

function visibilityTone(v: StudioVisibility): BadgeTone {
    switch (v) {
        case "public":
            return "success";
        case "unlisted":
            return "accent";
        case "draft":
            return "neutral";
        case "removed":
            return "danger";
    }
}

function revisionSourceLabel(rev: StudioRevisionItem): string {
    if (rev.source === "import") return "导入";
    if (rev.source === "rollback") return rev.rolledBackFrom ? `回滚自 v${rev.rolledBackFrom}` : "回滚";
    return "发布";
}

function selectChapter(ch: StudioTocChapter): void {
    selectedChapterId.value = ch.id;
    chapterTitle.value = ch.title;
    chapterKind.value = ch.kind;
    activeTab.value = "write";
}

function toggleAllVolumes(): void {
    const next = !allVolumesExpanded.value;
    openVolumes.value = {__unvol: next, "vol-1": next, "vol-2": next};
}

function setVolumeOpen(key: string, val: boolean): void {
    openVolumes.value = {...openVolumes.value, [key]: val};
}

function onTopTabUpdate(value: string | number): void {
    if (value === "write" || value === "toc" || value === "settings") {
        activeTab.value = value;
    }
}

function onKeydown(e: KeyboardEvent): void {
    if ((e.metaKey || e.ctrlKey) && e.key === "\\") {
        if (activeTab.value === "write") {
            e.preventDefault();
            treeCollapsed.value = !treeCollapsed.value;
        }
    }
}

function markSettingsDirty(): void {
    settingsDirty.value = true;
}

function regenerateShareKey(): void {
    const suffix = Math.random().toString(16).slice(2, 10);
    shareUrl.value = `https://novels.neurobook.net/novels/w-twelve-letters?key=nbk_${suffix}a4c9e1`;
    settingsDirty.value = true;
}

function statusDotClass(status: StudioChapterStatus): string {
    if (status === "published_synced") return "ns3-dot--success";
    if (status === "published_dirty") return "ns3-dot--warning";
    return "ns3-dot--neutral";
}

onMounted(() => {
    window.addEventListener("keydown", onKeydown);
});
onBeforeUnmount(() => {
    window.removeEventListener("keydown", onKeydown);
});
</script>

<template>
    <div class="ns3-page">
        <!-- 固定 52px 三段等稳顶栏：中区 Tabs 绝对居中，切视图 0px 跳动 -->
        <header class="ns3-topbar">
            <div class="ns3-topbar__left">
                <a href="#studio" class="ns3-back-link" @click.prevent>
                    <span class="i-lucide-arrow-left ns3-icon-sm" aria-hidden="true" />
                    <span>作品</span>
                </a>
                <span class="ns3-sep" aria-hidden="true">/</span>
                <span class="ns3-work-name">{{ headerWorkTitle }}</span>
                <div class="ns3-tree-toggle-slot">
                    <IconButton
                        v-if="activeTab === 'write'"
                        :icon-class="treeCollapsed ? 'i-lucide-panel-left-open' : 'i-lucide-panel-left-close'"
                        :aria-label="treeCollapsed ? '展开目录树' : '收起目录树'"
                        :title="treeCollapsed ? '展开目录树 (⌘\\)' : '收起目录树 (⌘\\)'"
                        size="sm"
                        @click="treeCollapsed = !treeCollapsed"
                    />
                </div>
            </div>

            <nav class="ns3-topbar__center" aria-label="作品工作台视图">
                <Tabs :model-value="activeTab" :items="topTabs" size="sm" @update:model-value="onTopTabUpdate" />
            </nav>

            <div class="ns3-topbar__right">
                <template v-if="activeTab === 'write'">
                    <Button
                        variant="ghost"
                        size="sm"
                        icon-class="i-lucide-history"
                        @click="historyDialogOpen = true"
                    >
                        历史
                        <span class="ns3-ver-pill">v3</span>
                    </Button>
                    <Button
                        variant="secondary"
                        size="sm"
                        :disabled="currentEditorAlert === 'draft-conflict'"
                    >
                        保存草稿
                    </Button>
                    <Button
                        variant="primary"
                        size="sm"
                        :disabled="currentEditorAlert !== 'none'"
                        @click="publishDialogOpen = true"
                    >
                        发布
                    </Button>
                    <DropdownMenu :items="editorMoreItems" align="end">
                        <IconButton icon-class="i-lucide-more-horizontal" aria-label="更多章节操作" title="更多章节操作" size="sm" />
                    </DropdownMenu>
                </template>

                <template v-else-if="activeTab === 'toc'">
                    <Button variant="secondary" size="sm" icon-class="i-lucide-upload">导入</Button>
                    <Button variant="secondary" size="sm" icon-class="i-lucide-folder-plus">新分卷</Button>
                    <Button variant="primary" size="sm" icon-class="i-lucide-plus" @click="activeTab = 'write'">写新章</Button>
                </template>

                <template v-else>
                    <Button variant="ghost" size="sm" :disabled="!settingsDirty" @click="settingsDirty = false">
                        放弃修改
                    </Button>
                    <Button variant="primary" size="sm" :disabled="!settingsDirty || isRemovedWork" @click="settingsDirty = false">
                        保存设置
                    </Button>
                </template>
            </div>
        </header>

        <!-- ==================== 视图 1：写作工作台（默认 280px 左树 + 可折叠纯专注态） ==================== -->
        <div
            v-if="activeTab === 'write'"
            class="ns3-workbench"
            :class="{'is-tree-collapsed': treeCollapsed}"
        >
            <aside class="ns3-tree" :aria-hidden="treeCollapsed" aria-label="作品目录树">
                <div class="ns3-tree__inner">
                    <div class="ns3-tree__head">
                        <span class="ns3-tree__summary">共 64 章 · 2 未发布</span>
                        <div class="ns3-tree__head-btns">
                            <IconButton icon-class="i-lucide-plus" size="sm" aria-label="新建章节" title="新建章节" />
                            <IconButton icon-class="i-lucide-upload" size="sm" aria-label="导入章节" title="导入章节" />
                        </div>
                    </div>

                    <div class="ns3-tree__scroll">
                        <div v-for="vol in STUDIO_TOC_VOLUMES" :key="vol.id ?? '__unvol'" class="ns3-tree-vol">
                            <button
                                type="button"
                                class="ns3-tree-vol__bar"
                                @click="setVolumeOpen(vol.id ?? '__unvol', !(openVolumes[vol.id ?? '__unvol'] ?? true))"
                            >
                                <span
                                    class="ns3-tree-vol__chev"
                                    :class="(openVolumes[vol.id ?? '__unvol'] ?? true) ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
                                    aria-hidden="true"
                                />
                                <span class="ns3-tree-vol__title">{{ vol.title }}</span>
                                <span class="ns3-tree-vol__cnt">{{ vol.chapters.length }}</span>
                            </button>
                            <ul v-show="openVolumes[vol.id ?? '__unvol'] ?? true" class="ns3-tree-list">
                                <li v-for="ch in vol.chapters" :key="ch.id">
                                    <button
                                        type="button"
                                        class="ns3-tree-item"
                                        :class="{'is-active': ch.id === selectedChapterId}"
                                        @click="selectChapter(ch)"
                                    >
                                        <span class="ns3-dot" :class="statusDotClass(ch.status)" aria-hidden="true" />
                                        <span class="ns3-tree-item__name">{{ ch.title }}</span>
                                        <span class="ns3-tree-item__words">{{ ch.wordCount.toLocaleString("zh-CN") }}</span>
                                    </button>
                                </li>
                            </ul>
                        </div>
                    </div>

                    <footer class="ns3-tree__foot">
                        <button type="button" class="ns3-tree__manage-btn" @click="activeTab = 'toc'">
                            <span class="i-lucide-table-properties ns3-icon-xs" aria-hidden="true" />
                            <span>管理全部卷章</span>
                            <span class="i-lucide-arrow-right ns3-icon-xs ns3-tree__manage-arrow" aria-hidden="true" />
                        </button>
                    </footer>
                </div>
            </aside>

            <section class="ns3-editor-col" aria-label="章节编辑器">
                <!-- 常驻 40px 编辑器状态轨：正常态 / 409 draft_conflict / 422 malformed-comment 原位切换，0px 位移 -->
                <div
                    class="ns3-status-rail"
                    :class="{
                        'ns3-status-rail--danger': currentEditorAlert !== 'none',
                    }"
                    :role="currentEditorAlert !== 'none' ? 'alert' : 'status'"
                    aria-live="polite"
                >
                    <template v-if="currentEditorAlert === 'draft-conflict'">
                        <div class="ns3-status-rail__left">
                            <span class="i-lucide-circle-alert ns3-rail-icon ns3-rail-icon--danger" aria-hidden="true" />
                            <span class="ns3-status-rail__copy">
                                <strong>草稿已在其他位置更新（14:35）</strong>
                                <span>当前本地输入已保留，请选择处理方式</span>
                            </span>
                        </div>
                        <div class="ns3-status-rail__actions">
                            <Button variant="ghost" size="sm" class="ns3-rail-btn" @click="historyDialogOpen = true">
                                查看线上
                            </Button>
                            <Button variant="secondary" size="sm" class="ns3-rail-btn" @click="currentEditorAlert = 'none'">
                                载入最新
                            </Button>
                            <Button variant="danger" size="sm" class="ns3-rail-btn" @click="currentEditorAlert = 'none'">
                                覆盖线上草稿
                            </Button>
                        </div>
                    </template>

                    <template v-else-if="currentEditorAlert === 'malformed-comment'">
                        <div class="ns3-status-rail__left">
                            <span class="i-lucide-circle-alert ns3-rail-icon ns3-rail-icon--danger" aria-hidden="true" />
                            <span class="ns3-status-rail__copy">
                                <strong>第 2 段 &lt;comment&gt; 批注未闭合，暂无法发布</strong>
                                <span>补全闭合标签或移除残缺标签后即可发布</span>
                            </span>
                        </div>
                        <div class="ns3-status-rail__actions">
                            <Button
                                variant="secondary"
                                size="sm"
                                class="ns3-rail-btn"
                                @click="highlightMalformed = true"
                            >
                                定位第 2 段
                            </Button>
                        </div>
                    </template>

                    <template v-else>
                        <div class="ns3-status-rail__left">
                            <span class="ns3-dot ns3-dot--warning" aria-hidden="true" />
                            <span class="ns3-status-rail__copy ns3-status-rail__copy--quiet">
                                <span>第二卷 潮汐簿与暗门</span>
                                <span class="ns3-sep" aria-hidden="true">·</span>
                                <span>草稿领先线上 v3</span>
                                <span class="ns3-sep" aria-hidden="true">·</span>
                                <span>正文 {{ cleanWordCount.toLocaleString("zh-CN") }} 字</span>
                                <span v-if="closedCommentCount > 0" class="ns3-sep" aria-hidden="true">·</span>
                                <span v-if="closedCommentCount > 0">含 {{ closedCommentCount }} 处私有批注</span>
                            </span>
                        </div>
                        <div class="ns3-status-rail__actions">
                            <span class="ns3-saved-stamp">已自动保存 14:32</span>
                        </div>
                    </template>
                </div>

                <!-- 暖纸宋体稿面（展开左树 720px，折叠专注态平滑扩至 760px） -->
                <div class="ns3-paper-scroll">
                    <article class="ns3-paper" :class="{'ns3-paper--focus': treeCollapsed}">
                        <div class="ns3-title-row">
                            <div class="ns3-kind-select">
                                <Select v-model="chapterKind" size="sm" :options="chapterKindOptions" aria-label="章节类型" />
                            </div>
                            <input
                                v-model="chapterTitle"
                                type="text"
                                maxlength="80"
                                class="ns3-title-input"
                                placeholder="输入章节标题"
                                aria-label="章节标题"
                            />
                        </div>

                        <div class="ns3-title-rule" aria-hidden="true" />

                        <div class="ns3-body-wrap" :class="{'ns3-body-wrap--error': highlightMalformed}">
                            <textarea
                                v-model="draftBody"
                                rows="11"
                                class="ns3-body-textarea select-text"
                                placeholder="开始写作… 使用 <comment>…</comment> 记录仅自己可见的私有批注"
                                aria-label="章节正文"
                            />
                        </div>

                        <section class="ns3-note-box" aria-label="作者的话">
                            <div class="ns3-note-box__head">
                                <span>作者的话（选填，发布后展示在章末）</span>
                                <span class="ns3-count">{{ authorNote.length }}/500</span>
                            </div>
                            <Textarea
                                v-model="authorNote"
                                :rows="2"
                                placeholder="写给读者的章末附言…"
                            />
                        </section>
                    </article>
                </div>
            </section>
        </div>

        <!-- ==================== 视图 2：目录总表（960px 封顶 + 常驻 40px 状态轨） ==================== -->
        <main v-else-if="activeTab === 'toc'" class="ns3-center-scroll">
            <div class="ns3-toc-wrap">
                <section class="ns3-panel" aria-label="卷章目录总表">
                    <!-- 常驻 40px 目录状态轨：常态统计 vs 409 toc_conflict 原位切换，0px 位移 -->
                    <div
                        class="ns3-status-rail ns3-status-rail--panel"
                        :class="{'ns3-status-rail--warning': tocConflictVisible}"
                        :role="tocConflictVisible ? 'alert' : 'status'"
                        aria-live="polite"
                    >
                        <template v-if="tocConflictVisible">
                            <div class="ns3-status-rail__left">
                                <span class="i-lucide-alert-triangle ns3-rail-icon ns3-rail-icon--warning" aria-hidden="true" />
                                <span class="ns3-status-rail__copy">
                                    <strong>目录顺序已在其他位置更新</strong>
                                    <span>刷新目录同步最新卷章顺序后，再继续拖拽或排序</span>
                                </span>
                            </div>
                            <div class="ns3-status-rail__actions">
                                <Button variant="secondary" size="sm" class="ns3-rail-btn" icon-class="i-lucide-refresh-cw" @click="tocConflictVisible = false">
                                    刷新目录
                                </Button>
                            </div>
                        </template>

                        <template v-else>
                            <div class="ns3-status-rail__left">
                                <span class="ns3-status-rail__copy ns3-status-rail__copy--quiet">
                                    <Badge size="sm" variant="soft" tone="success" dot>公开</Badge>
                                    <span>已发布 62 章</span>
                                    <span class="ns3-sep" aria-hidden="true">·</span>
                                    <span>未发布 2 章</span>
                                    <span class="ns3-sep" aria-hidden="true">·</span>
                                    <span>18.6 万字</span>
                                    <span class="ns3-sep" aria-hidden="true">·</span>
                                    <span>2 小时前更新</span>
                                </span>
                            </div>
                            <div class="ns3-status-rail__actions">
                                <Button variant="ghost" size="sm" class="ns3-rail-btn" @click="toggleAllVolumes">
                                    {{ allVolumesExpanded ? "全部折叠" : "全部展开" }}
                                </Button>
                            </div>
                        </template>
                    </div>

                    <div class="ns3-toc-head">
                        <span>章节</span>
                        <span>发布状态</span>
                        <span class="ns3-align-right">字数</span>
                        <span class="ns3-align-right">段评</span>
                        <span>更新时间</span>
                        <span class="ns3-align-right">操作</span>
                    </div>

                    <div class="ns3-volumes">
                        <div v-for="vol in STUDIO_TOC_VOLUMES" :key="vol.id ?? '__unvol'" class="ns3-vol-block">
                            <Collapsible
                                :open="openVolumes[vol.id ?? '__unvol'] ?? true"
                                @update:open="(v) => setVolumeOpen(vol.id ?? '__unvol', v)"
                            >
                                <template #trigger>
                                    <div class="ns3-vol-bar">
                                        <div class="ns3-vol-bar__left">
                                            <span
                                                class="ns3-vol-chev"
                                                :class="(openVolumes[vol.id ?? '__unvol'] ?? true) ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
                                                aria-hidden="true"
                                            />
                                            <span class="ns3-vol-title">{{ vol.title }}</span>
                                            <span class="ns3-vol-cnt">{{ vol.chapters.length }} 章</span>
                                        </div>
                                        <div class="ns3-vol-bar__right" @click.stop>
                                            <Button variant="ghost" size="sm" class="ns3-rail-btn" icon-class="i-lucide-plus" @click="activeTab = 'write'">
                                                新建章
                                            </Button>
                                            <DropdownMenu v-if="vol.id !== null" :items="volumeMenuItems" align="end">
                                                <IconButton icon-class="i-lucide-more-horizontal" aria-label="分卷操作" title="分卷操作" size="sm" />
                                            </DropdownMenu>
                                        </div>
                                    </div>
                                </template>

                                <ul class="ns3-ch-list">
                                    <li v-for="ch in vol.chapters" :key="ch.id" class="ns3-ch-row">
                                        <div class="ns3-ch-title">
                                            <span class="i-lucide-grip-vertical ns3-grip" aria-hidden="true" />
                                            <button type="button" class="ns3-ch-link" @click="selectChapter(ch)">
                                                {{ ch.title }}
                                            </button>
                                            <Badge v-if="ch.kind !== 'chapter'" size="sm" variant="outline" tone="neutral">
                                                {{ CHAPTER_KIND_LABEL[ch.kind] }}
                                            </Badge>
                                        </div>

                                        <div class="ns3-ch-status">
                                            <Badge
                                                size="sm"
                                                variant="soft"
                                                :tone="chapterStatusMeta(ch).tone"
                                                :dot="chapterStatusMeta(ch).dot"
                                            >
                                                {{ chapterStatusMeta(ch).label }}
                                            </Badge>
                                            <span v-if="chapterStatusMeta(ch).sub" class="ns3-ch-ver">
                                                {{ chapterStatusMeta(ch).sub }}
                                            </span>
                                        </div>

                                        <span class="ns3-ch-num">{{ formatWordCount(ch.wordCount) }}</span>
                                        <span class="ns3-ch-num">{{ ch.commentCount }}</span>
                                        <span class="ns3-ch-time">{{ ch.updatedLabel }}</span>

                                        <div class="ns3-ch-act">
                                            <Button variant="ghost" size="sm" class="ns3-rail-btn" @click="selectChapter(ch)">
                                                编辑
                                            </Button>
                                            <DropdownMenu :items="chapterRowMenuItems" align="end">
                                                <IconButton icon-class="i-lucide-more-horizontal" aria-label="章节操作" title="章节操作" size="sm" />
                                            </DropdownMenu>
                                        </div>
                                    </li>
                                </ul>
                            </Collapsible>
                        </div>
                    </div>
                </section>
            </div>
        </main>

        <!-- ==================== 视图 3：作品设置（780px 封顶 + 常驻 44px 状态轨） ==================== -->
        <main v-else class="ns3-center-scroll">
            <div class="ns3-settings-wrap">
                <section class="ns3-panel" aria-label="作品设置">
                    <!-- 常驻 44px 作品状态轨：正常可见性摘要 vs 管理员已下架态原位切换，0px 位移 -->
                    <div
                        class="ns3-status-rail ns3-status-rail--tall ns3-status-rail--panel"
                        :class="{'ns3-status-rail--danger': isRemovedWork}"
                        :role="isRemovedWork ? 'alert' : 'status'"
                        aria-live="polite"
                    >
                        <template v-if="isRemovedWork">
                            <div class="ns3-status-rail__left">
                                <span class="i-lucide-shield-alert ns3-rail-icon ns3-rail-icon--danger" aria-hidden="true" />
                                <span class="ns3-status-rail__copy">
                                    <strong>作品已由管理员下架</strong>
                                    <span>{{ activeSettingsWork.removalReason }}</span>
                                </span>
                            </div>
                            <div class="ns3-status-rail__actions">
                                <Popover v-model:open="removedDetailOpen" align="end" label="下架说明">
                                    <template #trigger>
                                        <Button variant="secondary" size="sm" class="ns3-rail-btn">
                                            查看详情
                                        </Button>
                                    </template>
                                    <div class="ns3-removed-pop">
                                        <div class="ns3-removed-pop__title">下架处理记录</div>
                                        <p class="ns3-removed-pop__reason">{{ activeSettingsWork.removalReason }}</p>
                                        <div class="ns3-removed-pop__meta">
                                            处理时间：{{ activeSettingsWork.removedAtLabel }} · 可见性已锁定
                                        </div>
                                    </div>
                                </Popover>
                            </div>
                        </template>

                        <template v-else>
                            <div class="ns3-status-rail__left">
                                <Badge
                                    size="sm"
                                    :variant="editVisibility === 'unlisted' ? 'outline' : 'soft'"
                                    :tone="visibilityTone(editVisibility)"
                                    :dot="editVisibility === 'public' || editVisibility === 'draft'"
                                >
                                    {{ STUDIO_VISIBILITY_LABEL[editVisibility] }}
                                </Badge>
                                <span class="ns3-status-rail__copy ns3-status-rail__copy--quiet">
                                    <span>已发布 {{ activeSettingsWork.publishedChapterCount }} 章</span>
                                    <span class="ns3-sep" aria-hidden="true">·</span>
                                    <span>{{ formatWordCount(activeSettingsWork.wordCount) }}</span>
                                    <span class="ns3-sep" aria-hidden="true">·</span>
                                    <span>最近更新 {{ activeSettingsWork.updatedLabel }}</span>
                                </span>
                            </div>
                            <div class="ns3-status-rail__actions">
                                <span class="ns3-saved-stamp">{{ settingsDirty ? "有未保存修改" : "设置已同步" }}</span>
                            </div>
                        </template>
                    </div>

                    <div class="ns3-settings-body">
                        <section class="ns3-section">
                            <h2 class="ns3-section__title">基本信息与封面</h2>
                            <div class="ns3-basic-grid">
                                <div class="ns3-form-stack">
                                    <div class="ns3-two-col">
                                        <Field label="作品名称" required>
                                            <div class="ns3-input-wrap">
                                                <Input v-model="editTitle" :maxlength="80" @update:model-value="markSettingsDirty" />
                                                <span class="ns3-count">{{ editTitle.length }}/80</span>
                                            </div>
                                        </Field>
                                        <Field label="副标题">
                                            <div class="ns3-input-wrap">
                                                <Input v-model="editSubtitle" :maxlength="120" placeholder="选填" @update:model-value="markSettingsDirty" />
                                                <span class="ns3-count">{{ editSubtitle.length }}/120</span>
                                            </div>
                                        </Field>
                                    </div>

                                    <Field label="简介">
                                        <Textarea v-model="editSynopsis" :rows="2" placeholder="作品导读或故事梗概（选填）" @update:model-value="markSettingsDirty" />
                                    </Field>

                                    <Field :label="`标签（${editTags.length}/10）`">
                                        <TagInput v-model="editTags" placeholder="回车添加标签，单标签 ≤ 24 字" @update:model-value="markSettingsDirty" />
                                    </Field>

                                    <div class="ns3-two-col">
                                        <Field label="连载状态">
                                            <Select v-model="editSerialStatus" size="sm" :options="serialStatusOptions" @update:model-value="markSettingsDirty" />
                                        </Field>
                                        <Field label="AI 创作标注" required>
                                            <Select v-model="editAiDisclosure" size="sm" :options="aiDisclosureOptions" @update:model-value="markSettingsDirty" />
                                        </Field>
                                    </div>
                                </div>

                                <div class="ns3-cover-col">
                                    <span class="ns3-cover-col__label">书封（2:3）</span>
                                    <div class="ns3-cover-box">
                                        <img
                                            v-if="activeSettingsWork.coverDataUrl"
                                            :src="activeSettingsWork.coverDataUrl"
                                            :alt="`${editTitle} 封面预览`"
                                            class="ns3-cover-img"
                                        />
                                        <div v-else class="ns3-cover-fallback">
                                            <span class="ns3-cover-fallback__title">{{ editTitle || "未命名作品" }}</span>
                                            <span class="ns3-cover-fallback__author">沈砚 · 著</span>
                                        </div>
                                    </div>
                                    <div class="ns3-cover-actions">
                                        <Button variant="secondary" size="sm" icon-class="i-lucide-upload" @click="markSettingsDirty">
                                            {{ activeSettingsWork.coverDataUrl ? "更换" : "上传" }}
                                        </Button>
                                    </div>
                                    <span class="ns3-cover-hint">≤ 5 MB · PNG/JPG/WebP<br />≤ 4096×4096</span>
                                </div>
                            </div>
                        </section>

                        <section class="ns3-section">
                            <h2 class="ns3-section__title">可见性与读者互动</h2>
                            <Field label="可见范围" group>
                                <RadioGroup
                                    v-model="editVisibility"
                                    variant="tile"
                                    :columns="2"
                                    :disabled="isRemovedWork"
                                    :options="visibilityOptions"
                                    class="ns3-vis-radio"
                                    @update:model-value="markSettingsDirty"
                                />
                            </Field>

                            <!-- 常驻单行分享链接/可见性说明槽：不随 unlisted 切入切出推开下方评论开关 -->
                            <div class="ns3-share-slot" :class="{'is-muted': editVisibility !== 'unlisted'}">
                                <template v-if="editVisibility === 'unlisted'">
                                    <span class="ns3-share-slot__label">分享链接</span>
                                    <code class="ns3-share-slot__url select-text">{{ shareUrl }}</code>
                                    <CopyButton :text="shareUrl" label="复制链接" />
                                    <Button variant="ghost" size="sm" class="ns3-rail-btn" icon-class="i-lucide-refresh-cw" @click="regenerateShareKey">
                                        重置密钥
                                    </Button>
                                </template>
                                <template v-else-if="isRemovedWork">
                                    <span class="ns3-share-slot__note">管理员恢复前无法修改可见范围；公开链接与分享密钥均已失效。</span>
                                </template>
                                <template v-else>
                                    <span class="ns3-share-slot__note">
                                        {{ editVisibility === "public" ? "公开作品直接经 /novels/" + activeSettingsWork.id + " 访问，无需分享密钥。" : "切换为「仅凭链接可见」后将在此生成带密钥的试读链接。" }}
                                    </span>
                                </template>
                            </div>

                            <div class="ns3-switch-row">
                                <div>
                                    <div class="ns3-switch-row__title">允许读者发表评论与段评</div>
                                    <div class="ns3-switch-row__sub">关闭后已有评论保留只读，隐藏发表入口</div>
                                </div>
                                <Switch v-model="editCommentsEnabled" @update:model-value="markSettingsDirty" />
                            </div>
                        </section>

                        <section class="ns3-section ns3-section--danger">
                            <div class="ns3-danger-row">
                                <div>
                                    <div class="ns3-danger-row__title">删除作品</div>
                                    <div class="ns3-danger-row__sub">软删除全部卷章、草稿与评论，读者链接立即不可访问。</div>
                                </div>
                                <Button variant="danger" size="sm" icon-class="i-lucide-trash-2">删除作品</Button>
                            </div>
                        </section>
                    </div>
                </section>
            </div>
        </main>

        <!-- 定案 C2：独立宽 Dialog 版本历史（含顶部常驻 40px 摘要轨） -->
        <ModalDialog
            v-model:open="historyDialogOpen"
            size="xl"
            title="版本历史 · 第十四章 灯塔下的发条声"
            :closable="true"
            :show-footer="true"
            body-class="!p-0"
        >
            <div class="ns3-hist-wrap">
                <div
                    class="ns3-status-rail"
                    :class="{'ns3-status-rail--info': !selectedRevision.isCurrent}"
                    role="status"
                >
                    <div class="ns3-status-rail__left">
                        <span
                            class="ns3-rail-icon"
                            :class="selectedRevision.isCurrent ? 'i-lucide-check-circle-2 ns3-rail-icon--success' : 'i-lucide-history ns3-rail-icon--info'"
                            aria-hidden="true"
                        />
                        <span class="ns3-status-rail__copy">
                            <strong>第 {{ selectedRevision.versionNo }} 版{{ selectedRevision.isCurrent ? "（当前线上）" : "（只读历史）" }}</strong>
                            <span>{{ selectedRevision.createdLabel }} · {{ selectedRevision.changeNote }}</span>
                        </span>
                    </div>
                    <span class="ns3-saved-stamp">{{ formatWordCount(selectedRevision.wordCount) }}</span>
                </div>

                <div class="ns3-hist-split">
                    <ul class="ns3-hist-list" aria-label="历史版本清单">
                        <li v-for="rev in STUDIO_CHAPTER_REVISIONS" :key="rev.id">
                            <button
                                type="button"
                                class="ns3-hist-item"
                                :class="{'is-active': rev.id === selectedRevision.id}"
                                @click="selectedRevId = rev.id"
                            >
                                <div class="ns3-hist-item__top">
                                    <span class="ns3-hist-item__ver">v{{ rev.versionNo }}</span>
                                    <Badge v-if="rev.isCurrent" size="sm" variant="soft" tone="success">当前</Badge>
                                    <Badge v-else size="sm" variant="outline" tone="neutral">{{ revisionSourceLabel(rev) }}</Badge>
                                    <span class="ns3-hist-item__time">{{ rev.createdLabel }}</span>
                                </div>
                                <p class="ns3-hist-item__note">{{ rev.changeNote }}</p>
                            </button>
                        </li>
                    </ul>
                    <article class="ns3-hist-preview select-text">
                        <h3>{{ selectedRevision.title }}</h3>
                        <p v-for="(p, idx) in selectedRevision.paragraphs" :key="idx">{{ p }}</p>
                    </article>
                </div>
            </div>

            <template #footer>
                <div class="ns3-hist-foot">
                    <span class="ns3-saved-stamp">回滚会生成新修订 v4，不影响现有本地草稿之外的历史记录</span>
                    <div class="ns3-hist-foot__btns">
                        <Button variant="ghost" size="sm" @click="historyDialogOpen = false">关闭</Button>
                        <Button
                            variant="primary"
                            size="sm"
                            :disabled="selectedRevision.isCurrent"
                            @click="rollbackTarget = selectedRevision"
                        >
                            回滚到 v{{ selectedRevision.versionNo }}
                        </Button>
                    </div>
                </div>
            </template>
        </ModalDialog>

        <!-- 发布确认 Dialog -->
        <ModalDialog
            v-model:open="publishDialogOpen"
            size="md"
            title="发布章节 · 第十四章 灯塔下的发条声"
            confirm-label="确认发布 v4"
            cancel-label="取消"
            @confirm="publishDialogOpen = false"
        >
            <div class="ns3-pub-body">
                <p class="ns3-pub-summary">将把当前草稿（{{ cleanWordCount.toLocaleString("zh-CN") }} 字）发布为线上第 4 版；{{ closedCommentCount }} 处私有 &lt;comment&gt; 批注会自动剥离，读者不可见。</p>
                <Field label="修订备注（选填）">
                    <Input v-model="publishNote" placeholder="简述本次修改内容" />
                </Field>
            </div>
        </ModalDialog>

        <!-- 回滚二次确认 -->
        <AlertDialog
            :open="rollbackTarget !== null"
            title="确认回滚到此版本"
            :description="rollbackTarget ? `将以第 ${rollbackTarget.versionNo} 版正文创建新的线上修订（v4），可随时再次回滚。` : ''"
            confirm-label="确认回滚"
            cancel-label="取消"
            tone="neutral"
            @update:open="(v) => { if (!v) rollbackTarget = null; }"
            @confirm="rollbackTarget = null; historyDialogOpen = false"
        />
    </div>
</template>

<style scoped>
.ns3-page {
    container-type: size;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    background: var(--bg-main);
    color: var(--text-main);
    font-family: var(--font-ui);
    user-select: none;
    overflow: hidden;
}

/* ---- 固定 52px 三段等稳顶栏 ---- */
.ns3-topbar {
    height: 52px;
    padding: 0 16px;
    border-bottom: 1px solid var(--divider);
    background: var(--bg-panel);
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: 12px;
    flex-shrink: 0;
}

.ns3-topbar__left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.ns3-back-link {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: var(--text-secondary);
    text-decoration: none;
    font-size: var(--text-xs);
    flex-shrink: 0;
    min-height: 28px;
    padding: 0 4px;
    border-radius: var(--radius-control);
    transition: color var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}

.ns3-back-link:hover {
    color: var(--text-main);
    background: var(--bg-hover);
}

.ns3-sep {
    color: var(--text-muted);
    opacity: 0.65;
    flex-shrink: 0;
}

.ns3-work-name {
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.ns3-tree-toggle-slot {
    width: 28px;
    height: 28px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
}

.ns3-topbar__center {
    display: flex;
    align-items: center;
    justify-content: center;
}

.ns3-topbar__right {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
    min-width: 0;
}

.ns3-ver-pill {
    margin-left: 2px;
    padding: 0 5px;
    border-radius: var(--radius-pill);
    background: var(--bg-subtle);
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.ns3-icon-sm {
    width: 15px;
    height: 15px;
}

.ns3-icon-xs {
    width: 13px;
    height: 13px;
}

/* ---- 视图 1：融合写作工作台（左树平滑折叠） ---- */
.ns3-workbench {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 280px minmax(0, 1fr);
    transition: grid-template-columns var(--motion-layout) var(--ease-layout);
}

.ns3-workbench.is-tree-collapsed {
    grid-template-columns: 0px minmax(0, 1fr);
}

.ns3-tree {
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    border-right: 1px solid var(--divider);
    background: var(--bg-sidebar);
    transition: border-color var(--motion-layout) var(--ease-layout);
}

.ns3-workbench.is-tree-collapsed .ns3-tree {
    border-right-color: transparent;
}

.ns3-tree__inner {
    width: 280px;
    height: 100%;
    display: flex;
    flex-direction: column;
    transition:
        transform var(--motion-layout) var(--ease-layout),
        opacity var(--motion-move) var(--ease-layout);
}

.ns3-workbench.is-tree-collapsed .ns3-tree__inner {
    transform: translateX(-16px);
    opacity: 0;
    pointer-events: none;
}

.ns3-tree__head {
    height: 40px;
    padding: 0 10px 0 14px;
    border-bottom: 1px solid var(--divider);
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-shrink: 0;
}

.ns3-tree__summary {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.ns3-tree__head-btns {
    display: flex;
    align-items: center;
    gap: 2px;
}

.ns3-tree__scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 8px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    scrollbar-gutter: stable;
}

.ns3-tree-vol__bar {
    width: 100%;
    height: 28px;
    padding: 0 6px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-secondary);
    font-family: inherit;
    font-size: var(--text-2xs);
    font-weight: 600;
    display: flex;
    align-items: center;
    gap: 5px;
    cursor: pointer;
    text-align: left;
}

.ns3-tree-vol__bar:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.ns3-tree-vol__chev {
    width: 13px;
    height: 13px;
    color: var(--text-muted);
    flex-shrink: 0;
}

.ns3-tree-vol__title {
    flex: 1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.ns3-tree-vol__cnt {
    color: var(--text-muted);
    font-weight: 400;
    font-variant-numeric: tabular-nums;
}

.ns3-tree-list {
    list-style: none;
    margin: 2px 0 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
}

.ns3-tree-item {
    width: 100%;
    height: 32px;
    padding: 0 8px 0 18px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-secondary);
    font-family: inherit;
    font-size: var(--text-xs);
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    text-align: left;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.ns3-tree-item:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.ns3-tree-item.is-active {
    background: var(--accent-bg);
    color: var(--accent-text);
    font-weight: 500;
}

.ns3-tree-item__name {
    flex: 1;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.ns3-tree-item__words {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    flex-shrink: 0;
}

.ns3-tree-item.is-active .ns3-tree-item__words {
    color: var(--accent-text);
    opacity: 0.78;
}

.ns3-tree__foot {
    padding: 8px;
    border-top: 1px solid var(--divider);
    flex-shrink: 0;
}

.ns3-tree__manage-btn {
    width: 100%;
    height: 32px;
    padding: 0 10px;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    color: var(--text-secondary);
    font-family: inherit;
    font-size: var(--text-xs);
    display: flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.ns3-tree__manage-btn:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.ns3-tree__manage-arrow {
    margin-left: auto;
    color: var(--text-muted);
}

/* ---- 通用常驻固定高状态轨（替代所有条件 <Banner>，严格 0px 位移） ---- */
.ns3-status-rail {
    height: 40px;
    padding: 0 20px;
    border-bottom: 1px solid var(--divider);
    background: var(--bg-subtle);
    color: var(--text-secondary);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-shrink: 0;
    font-size: var(--text-xs);
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}

.ns3-status-rail--tall {
    height: 44px;
}

.ns3-status-rail--panel {
    border-radius: var(--radius-panel) var(--radius-panel) 0 0;
}

.ns3-status-rail--warning {
    background: var(--status-warning-bg);
    border-bottom-color: var(--status-warning-border);
    box-shadow: inset 3px 0 0 var(--status-warning);
    color: var(--text-main);
}

.ns3-status-rail--danger {
    background: var(--status-danger-bg);
    border-bottom-color: var(--status-danger-border);
    box-shadow: inset 3px 0 0 var(--status-danger);
    color: var(--text-main);
}

.ns3-status-rail--info {
    background: var(--status-info-bg);
    border-bottom-color: var(--status-info-border);
    box-shadow: inset 3px 0 0 var(--status-info);
    color: var(--text-main);
}

.ns3-status-rail__left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex: 1;
}

.ns3-status-rail__copy {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    font-variant-numeric: tabular-nums;
}

.ns3-status-rail__copy strong {
    font-weight: 600;
    color: var(--text-main);
    flex-shrink: 0;
}

.ns3-status-rail__copy span {
    overflow: hidden;
    text-overflow: ellipsis;
}

.ns3-status-rail__copy--quiet {
    color: var(--text-secondary);
}

.ns3-status-rail__actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
}

.ns3-rail-icon {
    width: 15px;
    height: 15px;
    flex-shrink: 0;
}

.ns3-rail-icon--danger {
    color: var(--status-danger);
}

.ns3-rail-icon--warning {
    color: var(--status-warning);
}

.ns3-rail-icon--info {
    color: var(--status-info);
}

.ns3-rail-icon--success {
    color: var(--status-success);
}

.ns3-rail-btn {
    height: 26px;
    padding-inline: 8px;
    font-size: var(--text-2xs);
}

.ns3-saved-stamp {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.ns3-dot {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    flex-shrink: 0;
}

.ns3-dot--success {
    background: var(--status-success);
}

.ns3-dot--warning {
    background: var(--status-warning);
}

.ns3-dot--neutral {
    background: var(--text-muted);
    opacity: 0.6;
}

/* ---- 右侧编辑主区与暖纸稿面 ---- */
.ns3-editor-col {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
}

.ns3-paper-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 24px 28px 48px;
    display: flex;
    justify-content: center;
    align-items: flex-start;
    scrollbar-gutter: stable;
}

.ns3-paper {
    width: min(720px, 100%);
    background: var(--page-surface, var(--bg-panel));
    border: 1px solid color-mix(in srgb, var(--page-ink, var(--text-main)) 10%, transparent);
    border-radius: 4px;
    box-shadow: var(--page-lift, var(--shell-card-shadow));
    padding: 36px 52px 44px;
    display: flex;
    flex-direction: column;
    gap: 16px;
    transition: width var(--motion-layout) var(--ease-layout);
}

.ns3-paper--focus {
    width: min(760px, 100%);
}

.ns3-title-row {
    display: flex;
    align-items: center;
    gap: 12px;
}

.ns3-kind-select {
    width: 84px;
    flex-shrink: 0;
}

.ns3-title-input {
    flex: 1;
    min-width: 0;
    border: 0;
    background: transparent;
    color: var(--page-ink, var(--text-main));
    font-family: var(--font-display);
    font-size: 24px;
    font-weight: 600;
    line-height: 1.35;
    outline: none;
    padding: 2px 0;
}

.ns3-title-rule {
    height: 1px;
    background: var(--page-rule);
    width: 100%;
}

.ns3-body-wrap {
    border-radius: var(--radius-control);
    transition: box-shadow var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}

.ns3-body-wrap--error {
    background: color-mix(in srgb, var(--status-danger-bg) 55%, transparent);
    box-shadow: inset 3px 0 0 var(--status-danger);
    padding: 10px 12px;
}

.ns3-body-textarea {
    width: 100%;
    min-height: 280px;
    field-sizing: content;
    resize: none;
    border: 0;
    background: transparent;
    color: var(--page-ink, var(--text-main));
    font-family: var(--font-display);
    font-size: 16.5px;
    line-height: 1.92;
    outline: none;
}

.ns3-note-box {
    margin-top: 8px;
    padding-top: 16px;
    border-top: 1px dashed var(--page-rule);
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.ns3-note-box__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.ns3-count {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    flex-shrink: 0;
}

/* ---- 视图 2 & 3 居中容器 ---- */
.ns3-center-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 20px 24px 36px;
    scrollbar-gutter: stable;
}

.ns3-toc-wrap {
    width: min(960px, 100%);
    margin: 0 auto;
}

.ns3-settings-wrap {
    width: min(820px, 100%);
    margin: 0 auto;
}

.ns3-panel {
    background: var(--bg-panel);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-panel);
    box-shadow: var(--shell-card-shadow);
    overflow: hidden;
}

.ns3-toc-head {
    height: 36px;
    padding: 0 18px;
    border-bottom: 1px solid var(--divider);
    display: grid;
    grid-template-columns: minmax(0, 1fr) 156px 86px 56px 92px 92px;
    align-items: center;
    gap: 10px;
    font-size: var(--text-2xs);
    color: var(--text-muted);
    background: var(--bg-panel);
}

.ns3-align-right {
    text-align: right;
}

.ns3-vol-block + .ns3-vol-block {
    border-top: 1px solid var(--divider);
}

.ns3-vol-bar {
    height: 40px;
    padding: 0 14px 0 16px;
    background: color-mix(in srgb, var(--bg-subtle) 65%, var(--bg-panel));
    display: flex;
    align-items: center;
    justify-content: space-between;
    cursor: pointer;
}

.ns3-vol-bar__left {
    display: flex;
    align-items: center;
    gap: 8px;
}

.ns3-vol-chev {
    width: 14px;
    height: 14px;
    color: var(--text-muted);
}

.ns3-vol-title {
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-main);
}

.ns3-vol-cnt {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.ns3-vol-bar__right {
    display: flex;
    align-items: center;
    gap: 4px;
}

.ns3-ch-list {
    list-style: none;
    margin: 0;
    padding: 0;
}

.ns3-ch-row {
    height: 46px;
    padding: 0 14px 0 18px;
    border-top: 1px solid var(--divider);
    display: grid;
    grid-template-columns: minmax(0, 1fr) 156px 86px 56px 92px 92px;
    align-items: center;
    gap: 10px;
    font-size: var(--text-xs);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.ns3-ch-row:hover {
    background: var(--bg-hover);
}

.ns3-ch-title {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.ns3-grip {
    width: 14px;
    height: 14px;
    color: var(--text-muted);
    opacity: 0.45;
    flex-shrink: 0;
}

.ns3-ch-link {
    border: 0;
    background: transparent;
    padding: 0;
    color: var(--text-main);
    font-family: inherit;
    font-size: var(--text-sm);
    font-weight: 500;
    cursor: pointer;
    text-align: left;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.ns3-ch-link:hover {
    color: var(--accent-text);
}

.ns3-ch-status {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.ns3-ch-ver {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.ns3-ch-num {
    text-align: right;
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
}

.ns3-ch-time {
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.ns3-ch-act {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 2px;
}

/* ---- 视图 3：紧凑作品设置（常规 1440×900 完整可见无裁底） ---- */
.ns3-settings-body {
    padding: 18px 24px 20px;
    display: flex;
    flex-direction: column;
    gap: 16px;
}

.ns3-section {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.ns3-section + .ns3-section {
    padding-top: 14px;
    border-top: 1px solid var(--divider);
}

.ns3-section__title {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--text-main);
}

.ns3-basic-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 136px;
    gap: 20px;
    align-items: start;
}

.ns3-form-stack {
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.ns3-two-col {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
}

.ns3-input-wrap {
    display: flex;
    align-items: center;
    gap: 6px;
}

.ns3-cover-col {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
}

.ns3-cover-col__label {
    font-size: var(--text-xs);
    color: var(--text-secondary);
    align-self: flex-start;
}

.ns3-cover-box {
    width: 108px;
    height: 162px;
    border-radius: 4px;
    overflow: hidden;
    border: 1px solid var(--border-color);
    background: var(--bg-subtle);
}

.ns3-cover-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
}

.ns3-cover-fallback {
    width: 100%;
    height: 100%;
    padding: 14px 10px;
    background: var(--page-surface, var(--bg-panel));
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    text-align: center;
    font-family: var(--font-display);
}

.ns3-cover-fallback__title {
    font-size: 13px;
    font-weight: 600;
    color: var(--page-ink, var(--text-main));
    line-height: 1.4;
}

.ns3-cover-fallback__author {
    font-size: 10px;
    color: var(--text-muted);
}

.ns3-cover-actions {
    display: flex;
    justify-content: center;
}

.ns3-cover-hint {
    font-size: 10px;
    line-height: 1.45;
    color: var(--text-muted);
    text-align: center;
}

.ns3-vis-radio {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
}

/* 常驻单行分享链接槽：unlisted / public / draft / removed 同高 38px，0px 位移 */
.ns3-share-slot {
    height: 38px;
    padding: 0 12px;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: var(--text-xs);
}

.ns3-share-slot.is-muted {
    border-style: dashed;
    background: transparent;
}

.ns3-share-slot__label {
    color: var(--text-secondary);
    font-weight: 500;
    flex-shrink: 0;
}

.ns3-share-slot__url {
    flex: 1 1 0;
    min-width: 0;
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.ns3-share-slot__note {
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.ns3-switch-row,
.ns3-danger-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
}

.ns3-switch-row__title,
.ns3-danger-row__title {
    font-size: var(--text-xs);
    font-weight: 500;
    color: var(--text-main);
}

.ns3-danger-row__title {
    color: var(--status-danger);
}

.ns3-switch-row__sub,
.ns3-danger-row__sub {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    margin-top: 2px;
}

.ns3-removed-pop {
    width: 300px;
    padding: 4px 2px;
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.ns3-removed-pop__title {
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--status-danger);
}

.ns3-removed-pop__reason {
    margin: 0;
    font-size: var(--text-xs);
    line-height: 1.6;
    color: var(--text-main);
}

.ns3-removed-pop__meta {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

/* ---- 定案 C2 版本历史宽 Dialog ---- */
.ns3-hist-wrap {
    display: flex;
    flex-direction: column;
}

.ns3-hist-split {
    display: grid;
    grid-template-columns: 280px minmax(0, 1fr);
    height: min(460px, 54cqh);
}

.ns3-hist-list {
    list-style: none;
    margin: 0;
    padding: 8px;
    border-right: 1px solid var(--divider);
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 4px;
    background: var(--bg-sidebar);
}

.ns3-hist-item {
    width: 100%;
    padding: 10px 12px;
    border: 1px solid transparent;
    border-radius: var(--radius-control);
    background: transparent;
    text-align: left;
    font-family: inherit;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 4px;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.ns3-hist-item:hover {
    background: var(--bg-hover);
}

.ns3-hist-item.is-active {
    background: var(--accent-bg);
    border-color: var(--border-accent);
}

.ns3-hist-item__top {
    display: flex;
    align-items: center;
    gap: 6px;
}

.ns3-hist-item__ver {
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-main);
    font-variant-numeric: tabular-nums;
}

.ns3-hist-item__time {
    margin-left: auto;
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.ns3-hist-item__note {
    margin: 0;
    font-size: var(--text-2xs);
    color: var(--text-secondary);
    line-height: 1.5;
}

.ns3-hist-preview {
    padding: 28px 36px;
    overflow-y: auto;
    background: var(--page-surface, var(--bg-panel));
    font-family: var(--font-display);
    color: var(--page-ink, var(--text-main));
    line-height: 1.9;
}

.ns3-hist-preview h3 {
    margin: 0 0 18px;
    font-size: 20px;
    font-weight: 600;
}

.ns3-hist-preview p {
    margin: 0 0 0.9em;
    font-size: 15.5px;
    text-indent: 2em;
    text-align: justify;
}

.ns3-hist-foot {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
}

.ns3-hist-foot__btns {
    display: flex;
    align-items: center;
    gap: 8px;
}

.ns3-pub-body {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.ns3-pub-summary {
    margin: 0;
    font-size: var(--text-xs);
    line-height: 1.65;
    color: var(--text-secondary);
}

/* ---- 窄屏保底不横向溢出 ---- */
@container (max-width: 820px) {
    .ns3-topbar {
        height: auto;
        grid-template-columns: auto minmax(0, 1fr);
        padding: 8px 10px 4px;
        row-gap: 6px;
        column-gap: 8px;
    }

    .ns3-topbar__center {
        grid-column: 1 / -1;
        order: 3;
        border-top: 1px solid var(--divider);
        padding-top: 4px;
    }

    .ns3-topbar__right {
        gap: 4px;
    }

    .ns3-work-name,
    .ns3-sep,
    .ns3-tree-toggle-slot {
        display: none;
    }

    .ns3-workbench {
        grid-template-columns: 0px minmax(0, 1fr);
    }

    .ns3-paper {
        padding: 20px 18px 28px;
    }

    .ns3-status-rail {
        height: auto;
        min-height: 40px;
        padding: 6px 12px;
        flex-wrap: wrap;
    }

    .ns3-toc-head,
    .ns3-ch-row {
        grid-template-columns: minmax(0, 1fr) auto auto;
    }

    .ns3-toc-head span:nth-child(3),
    .ns3-toc-head span:nth-child(4),
    .ns3-toc-head span:nth-child(5),
    .ns3-ch-num,
    .ns3-ch-time {
        display: none;
    }

    .ns3-basic-grid,
    .ns3-two-col {
        grid-template-columns: minmax(0, 1fr);
    }

    .ns3-vis-radio {
        grid-template-columns: minmax(0, 1fr);
    }
}

@media (prefers-reduced-motion: reduce) {
    .ns3-workbench,
    .ns3-tree,
    .ns3-tree__inner,
    .ns3-paper {
        transition: none;
    }
}
</style>
