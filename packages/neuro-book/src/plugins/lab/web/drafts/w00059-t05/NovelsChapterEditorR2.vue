<script setup lang="ts">
/**
 * w00059 t05 第 2 轮静态稿：作品卷章目录、章节在线编辑器（草稿/发布双轨）与版本历史。
 * 同时提供分叉 A 对照（A1 一体化左树右编 vs A2 作品多页签目录 + 独立专注编辑页），
 * 以及发布确认弹窗、409 draft_conflict、422 malformed_comment_tag、版本历史 Dialog（C2）/ 右侧停靠历史栏（C1）。
 */

import {
    Badge,
    Button,
    Checkbox,
    Collapsible,
    ModalDialog,
    DropdownMenu,
    Field,
    IconButton,
    Input,
    Select,
    Separator,
    Tabs,
    Textarea,
} from "@notnotype/nb-ui/components";
import type {BadgeTone, DropdownMenuItemData, SelectOption, TabsItem} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";

import {CHAPTER_KIND_LABEL, formatWordCount, type ChapterKind} from "./samples";
import {
    STUDIO_CHAPTER_REVISIONS,
    STUDIO_EDITOR_AUTHOR_NOTE,
    STUDIO_EDITOR_DRAFT_TEXT,
    STUDIO_EDITOR_MALFORMED_TEXT,
    STUDIO_TOC_VOLUMES,
    type StudioChapterStatus,
    type StudioRevisionItem,
    type StudioTocChapter,
} from "./samples-r2";

const props = withDefaults(
    defineProps<{
        /** 页面形态："a1-workbench" 一体化左树右编 | "a2-toc" 作品目录页 | "a2-editor" 独立专注编辑页。 */
        mode?: "a1-workbench" | "a2-toc" | "a2-editor";
        /** 编辑器异常提示："none" | "draft-conflict" | "malformed-comment"。 */
        editorAlert?: "none" | "draft-conflict" | "malformed-comment";
        /** 目录页 409 toc_conflict 提示开关。 */
        tocConflict?: boolean;
        /** 初始展开的弹窗/历史面板。 */
        overlay?: "none" | "publish" | "history-dialog" | "history-sidepanel";
    }>(),
    {
        mode: "a2-editor",
        editorAlert: "none",
        tocConflict: false,
        overlay: "none",
    },
);

const activeTab = ref("toc");
const tocTabs: TabsItem[] = [
    {value: "toc", label: "目录与卷章", count: 64},
    {value: "settings", label: "作品设置"},
];

const openVolumes = ref<Record<string, boolean>>({
    "__unvol": true,
    "vol-1": true,
    "vol-2": true,
});

const selectedChapterId = ref("ch-14");
const chapterTitle = ref("第十四章 灯塔下的发条声");
const chapterKind = ref<ChapterKind>("chapter");
const draftBody = ref(
    props.editorAlert === "malformed-comment" ? STUDIO_EDITOR_MALFORMED_TEXT : STUDIO_EDITOR_DRAFT_TEXT,
);
const authorNote = ref(STUDIO_EDITOR_AUTHOR_NOTE);
const authorNoteOpen = ref(true);
const quickTocOpen = ref(false);

const publishDialogOpen = ref(props.overlay === "publish");
const publishChangeNote = ref("");
const resetParagraphComments = ref(false);

const historyDialogOpen = ref(props.overlay === "history-dialog");
const historySidePanelOpen = ref(props.overlay === "history-sidepanel");
const selectedRevisionId = ref<string>(STUDIO_CHAPTER_REVISIONS[1]!.id);
const rollbackConfirmRev = ref<StudioRevisionItem | null>(null);
const tocConflictVisible = ref(props.tocConflict);
const highlightMalformed = ref(props.editorAlert === "malformed-comment");

const userMenuItems: DropdownMenuItemData[] = [
    {id: "studio", label: "创作中心", iconClass: "i-lucide-pen-line"},
    {id: "account", label: "账号中心", iconClass: "i-lucide-user"},
    {id: "sep", label: "", separator: true},
    {id: "sign-out", label: "退出登录", iconClass: "i-lucide-log-out"},
];

const chapterKindOptions: SelectOption[] = [
    {value: "chapter", label: "正文"},
    {value: "prologue", label: "序章"},
    {value: "epilogue", label: "尾声"},
    {value: "interlude", label: "番外"},
    {value: "notice", label: "公告"},
];

const editorMoreItems: DropdownMenuItemData[] = [
    {id: "reader-preview", label: "查看读者页", iconClass: "i-lucide-external-link"},
    {id: "unpublish", label: "撤回为草稿", iconClass: "i-lucide-undo-2"},
    {id: "sep", label: "", separator: true},
    {id: "delete", label: "删除章节", iconClass: "i-lucide-trash-2", tone: "danger"},
];

const volumeMenuItems: DropdownMenuItemData[] = [
    {id: "rename", label: "重命名分卷", iconClass: "i-lucide-pencil"},
    {id: "move-up", label: "上移分卷", iconClass: "i-lucide-arrow-up"},
    {id: "move-down", label: "下移分卷", iconClass: "i-lucide-arrow-down"},
    {id: "sep", label: "", separator: true},
    {id: "delete-vol", label: "删除分卷（章节保留至未分卷）", iconClass: "i-lucide-trash-2", tone: "danger"},
];

const chapterRowMenuItems: DropdownMenuItemData[] = [
    {id: "move-vol", label: "移至其他分卷", iconClass: "i-lucide-folder-input"},
    {id: "history", label: "版本历史", iconClass: "i-lucide-history"},
    {id: "unpublish", label: "撤回为草稿", iconClass: "i-lucide-undo-2"},
    {id: "sep", label: "", separator: true},
    {id: "delete", label: "删除章节", iconClass: "i-lucide-trash-2", tone: "danger"},
];

const selectedRevision = computed<StudioRevisionItem>(
    () => STUDIO_CHAPTER_REVISIONS.find((r) => r.id === selectedRevisionId.value) ?? STUDIO_CHAPTER_REVISIONS[0]!,
);

const privateCommentCount = computed(() => {
    const matches = draftBody.value.match(/<comment>[\s\S]*?<\/comment>/g);
    return matches ? matches.length : 0;
});

const cleanWordCount = computed(() => {
    const stripped = draftBody.value.replace(/<comment>[\s\S]*?<\/comment>/g, "").replace(/\s+/g, "");
    return stripped.length;
});

const statusReadout = computed(() => {
    if (props.editorAlert === "draft-conflict") {
        return {tone: "danger" as const, icon: "i-lucide-alert-circle", text: "草稿版本冲突 · 本地内容已保留"};
    }
    if (props.editorAlert === "malformed-comment") {
        return {tone: "danger" as const, icon: "i-lucide-alert-triangle", text: "批注标签未闭合 · 暂不可发布"};
    }
    if (historySidePanelOpen.value && !selectedRevision.value.isCurrent) {
        return {tone: "neutral" as const, icon: "i-lucide-history", text: `只读预览第 ${selectedRevision.value.versionNo} 版 · 当前草稿未改动`};
    }
    return {tone: "warning" as const, icon: "", text: "有未发布改动 · 草稿已保存 14:32 · 线上为 v3"};
});

function setVolumeOpen(key: string, open: boolean): void {
    openVolumes.value = {...openVolumes.value, [key]: open};
}

function chapterStatusMeta(ch: StudioTocChapter): {label: string; tone: BadgeTone; dot?: boolean; icon?: string; sub?: string} {
    switch (ch.status) {
        case "published_synced":
            return {label: `已发布 v${ch.latestVersionNo}`, tone: "success", icon: "i-lucide-check"};
        case "published_dirty":
            return {label: "有未发布改动", tone: "warning", dot: true, sub: `线上 v${ch.latestVersionNo}`};
        case "unpublished":
            return {label: "已撤回", tone: "neutral", sub: `上次 v${ch.latestVersionNo}`};
        case "draft_new":
            return {label: "未发布", tone: "neutral", dot: true};
    }
}

function revisionSourceBadge(rev: StudioRevisionItem): string | null {
    if (rev.source === "rollback" && rev.rolledBackFrom !== undefined) {
        return `回滚自 v${rev.rolledBackFrom}`;
    }
    if (rev.source === "import") return "导入";
    return null;
}

function selectChapter(ch: StudioTocChapter): void {
    selectedChapterId.value = ch.id;
    chapterTitle.value = ch.title;
    chapterKind.value = ch.kind;
    quickTocOpen.value = false;
}
</script>

<template>
    <div class="ne-page" :class="`ne-page--${mode}`">
        <!-- 共享 52px 站点顶栏（仅 A2 目录页与 A1 一体化工作台显示；A2 专注编辑页以编辑工具栏为顶，和阅读页呼应） -->
        <header v-if="mode !== 'a2-editor'" class="ne-topbar">
            <div class="ne-topbar__inner" :class="{'ne-topbar__inner--fluid': mode === 'a1-workbench'}">
                <div class="ne-topbar__left">
                    <a href="#library" class="ne-brand" @click.prevent>
                        <span class="ne-brand__en">NeuroBook</span>
                        <span class="ne-brand__sep" aria-hidden="true">/</span>
                        <span class="ne-brand__cn">小说</span>
                    </a>
                    <nav class="ne-nav" aria-label="主导航">
                        <a href="#library" class="ne-nav__link" @click.prevent>书库</a>
                        <a href="#studio" class="ne-nav__link" aria-current="page" @click.prevent>创作中心</a>
                    </nav>
                </div>
                <div class="ne-topbar__right">
                    <DropdownMenu :items="userMenuItems" align="end">
                        <Button variant="ghost" size="sm" class="ne-user-trigger">
                            <span class="ne-avatar" aria-hidden="true">沈</span>
                            <span class="ne-user-name">沈砚</span>
                            <span class="i-lucide-chevron-down ne-chevron" aria-hidden="true" />
                        </Button>
                    </DropdownMenu>
                </div>
            </div>
        </header>

        <!-- ==================== 形态 1：候选 A2 作品管理多页签（目录与卷章） ==================== -->
        <main v-if="mode === 'a2-toc'" class="ne-toc-main">
            <div class="ne-back-rail">
                <a href="#studio" class="ne-back-link" @click.prevent>
                    <span class="i-lucide-arrow-left" aria-hidden="true" />
                    <span>返回创作中心</span>
                </a>
                <Badge size="sm" variant="soft" tone="success" dot>公开</Badge>
            </div>

            <div class="ne-work-head">
                <div class="ne-work-head__row">
                    <div>
                        <h1 class="ne-h1">白雾港的钟表师</h1>
                        <p class="ne-work-sub">已发布 62 章 · 未发布 2 章 · 18.6 万字 · 2 小时前更新</p>
                    </div>
                    <div class="ne-work-head__actions">
                        <Button variant="secondary" size="sm" icon-class="i-lucide-upload">导入 .txt / .md</Button>
                        <Button variant="secondary" size="sm" icon-class="i-lucide-folder-plus">新建分卷</Button>
                        <Button variant="primary" size="sm" icon-class="i-lucide-plus">写新章</Button>
                    </div>
                </div>
                <Tabs v-model="activeTab" :items="tocTabs" size="md" />
            </div>

            <section class="ne-toc-panel" aria-label="卷章目录">

                <div class="ne-toc-head-bar">
                    <span class="ne-toc-head-bar__col ne-col-title">章节</span>
                    <span class="ne-toc-head-bar__col ne-col-status">发布状态</span>
                    <span class="ne-toc-head-bar__col ne-col-words">字数</span>
                    <span class="ne-toc-head-bar__col ne-col-time">更新时间</span>
                    <span class="ne-toc-head-bar__col ne-col-act">操作</span>
                </div>

                <div class="ne-volumes-stack">
                    <div v-for="vol in STUDIO_TOC_VOLUMES" :key="vol.id ?? '__unvol'" class="ne-volume-block">
                        <Collapsible
                            :open="openVolumes[vol.id ?? '__unvol'] ?? true"
                            @update:open="(v) => setVolumeOpen(vol.id ?? '__unvol', v)"
                        >
                            <template #trigger>
                                <div class="ne-volume-bar">
                                    <div class="ne-volume-bar__left">
                                        <span
                                            class="ne-vol-chevron"
                                            :class="openVolumes[vol.id ?? '__unvol'] ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
                                            aria-hidden="true"
                                        />
                                        <span class="ne-volume-title">{{ vol.title }}</span>
                                        <span class="ne-volume-count">{{ vol.chapters.length }} 章</span>
                                    </div>
                                    <div class="ne-volume-bar__right" @click.stop>
                                        <Button variant="ghost" size="sm" icon-class="i-lucide-plus">新建章</Button>
                                        <DropdownMenu v-if="vol.id !== null" :items="volumeMenuItems" align="end">
                                            <IconButton icon-class="i-lucide-more-horizontal" aria-label="分卷操作" title="分卷操作" size="sm" />
                                        </DropdownMenu>
                                    </div>
                                </div>
                            </template>

                            <ul class="ne-chapter-list">
                                <li v-for="ch in vol.chapters" :key="ch.id" class="ne-chapter-row">
                                    <div class="ne-ch-title-cell">
                                        <span class="i-lucide-grip-vertical ne-drag-handle" aria-hidden="true" />
                                        <a href="#edit-chapter" class="ne-ch-link" @click.prevent>{{ ch.title }}</a>
                                        <Badge v-if="ch.kind !== 'chapter'" size="sm" variant="outline" tone="neutral">
                                            {{ CHAPTER_KIND_LABEL[ch.kind] }}
                                        </Badge>
                                    </div>

                                    <div class="ne-ch-status-cell">
                                        <Badge
                                            size="sm"
                                            variant="soft"
                                            :tone="chapterStatusMeta(ch).tone"
                                            :dot="chapterStatusMeta(ch).dot"
                                            :icon-class="chapterStatusMeta(ch).icon"
                                        >
                                            {{ chapterStatusMeta(ch).label }}
                                        </Badge>
                                        <span v-if="chapterStatusMeta(ch).sub" class="ne-ch-sub-ver">
                                            {{ chapterStatusMeta(ch).sub }}
                                        </span>
                                    </div>

                                    <div class="ne-ch-words-cell">{{ formatWordCount(ch.wordCount) }}</div>
                                    <div class="ne-ch-time-cell">{{ ch.updatedLabel }}</div>

                                    <div class="ne-ch-act-cell">
                                        <Button variant="subtle" size="sm">编辑</Button>
                                        <DropdownMenu :items="chapterRowMenuItems" align="end">
                                            <IconButton icon-class="i-lucide-more-horizontal" aria-label="更多章节操作" title="更多章节操作" size="sm" />
                                        </DropdownMenu>
                                    </div>
                                </li>
                            </ul>
                        </Collapsible>
                    </div>
                </div>
                <div v-if="tocConflictVisible" class="r2-notice r2-notice--warning" role="status">
                    <p class="r2-notice__text"><strong>目录顺序已在其他位置更新</strong> 刷新目录即可同步最新卷章顺序，再继续调整。</p>
                    <div class="r2-notice__actions">
                        <Button variant="secondary" size="sm" @click="tocConflictVisible = false">刷新目录</Button>
                    </div>
                </div>
            </section>
        </main>

        <!-- ==================== 形态 2：候选 A1 一体化左树右编 / 候选 A2 独立专注编辑页 ==================== -->
        <div v-else class="ne-editor-shell" :class="{'ne-editor-shell--workbench': mode === 'a1-workbench'}">
            <!-- 候选 A1 固定左目录树（280px） -->
            <aside v-if="mode === 'a1-workbench'" class="ne-tree-sidebar" aria-label="作品目录树">
                <div class="ne-tree-head">
                    <div class="ne-tree-head__top">
                        <a href="#studio" class="ne-tree-work-title" @click.prevent>
                            <span class="i-lucide-arrow-left" aria-hidden="true" />
                            <span>白雾港的钟表师</span>
                        </a>
                        <Badge size="sm" variant="soft" tone="success" dot>公开</Badge>
                    </div>
                    <div class="ne-tree-head__tools">
                        <Button variant="secondary" size="sm" icon-class="i-lucide-plus">新章</Button>
                        <Button variant="ghost" size="sm" icon-class="i-lucide-upload">导入</Button>
                        <Button variant="ghost" size="sm" icon-class="i-lucide-sliders-horizontal">设置</Button>
                    </div>
                </div>

                <div class="ne-tree-scroll">
                    <div v-for="vol in STUDIO_TOC_VOLUMES" :key="vol.id ?? '__unvol'" class="ne-tree-vol">
                        <div class="ne-tree-vol__title">
                            <span>{{ vol.title }}</span>
                            <span class="ne-tree-vol__cnt">{{ vol.chapters.length }}</span>
                        </div>
                        <ul class="ne-tree-list">
                            <li v-for="ch in vol.chapters" :key="ch.id">
                                <button
                                    type="button"
                                    class="ne-tree-item"
                                    :class="{'ne-tree-item--active': ch.id === selectedChapterId}"
                                    @click="selectChapter(ch)"
                                >
                                    <span class="ne-tree-item__name">{{ ch.title }}</span>
                                    <span class="ne-tree-item__meta">
                                        <span
                                            class="ne-status-dot"
                                            :class="`ne-status-dot--${chapterStatusMeta(ch).tone}`"
                                            aria-hidden="true"
                                        />
                                        <span>{{ chapterStatusMeta(ch).label }}</span>
                                    </span>
                                </button>
                            </li>
                        </ul>
                    </div>
                </div>
            </aside>

            <!-- 右侧编辑主区（A2 占满视口；A1 占右侧剩余空间） -->
            <div class="ne-editor-column">
                <!-- 吸顶 52px 编辑工具栏（三段固定分布） -->
                <header class="ne-edit-toolbar">
                    <div class="ne-edit-toolbar__left">
                        <template v-if="mode === 'a2-editor'">
                            <a href="#work-toc" class="ne-back-link" @click.prevent>
                                <span class="i-lucide-arrow-left" aria-hidden="true" />
                                <span>目录</span>
                            </a>
                            <IconButton
                                icon-class="i-lucide-panel-left"
                                aria-label="展开章节目录"
                                title="展开章节目录"
                                size="sm"
                                @click="quickTocOpen = !quickTocOpen"
                            />
                            <span class="ne-crumb-sep" aria-hidden="true">/</span>
                            <span class="ne-crumb-text">白雾港的钟表师 · 第二卷</span>
                        </template>
                        <template v-else>
                            <span class="ne-crumb-text">第二卷 潮汐簿与暗门</span>
                        </template>
                    </div>

                    <div class="ne-edit-toolbar__center" role="status">
                        <span
                            v-if="statusReadout.icon"
                            :class="[statusReadout.icon, `ne-readout-icon--${statusReadout.tone}`]"
                            aria-hidden="true"
                        />
                        <span
                            v-else
                            class="ne-status-dot"
                            :class="`ne-status-dot--${statusReadout.tone}`"
                            aria-hidden="true"
                        />
                        <span class="ne-readout-text">{{ statusReadout.text }}</span>
                    </div>

                    <div class="ne-edit-toolbar__right">
                        <Button
                            variant="ghost"
                            size="sm"
                            icon-class="i-lucide-history"
                            @click="historyDialogOpen = true"
                        >
                            版本历史
                            <span class="ne-ver-pill">v3</span>
                        </Button>
                        <Button
                            variant="secondary"
                            size="sm"
                            :disabled="editorAlert === 'draft-conflict' || (historySidePanelOpen && !selectedRevision.isCurrent)"
                        >
                            保存草稿
                        </Button>
                        <Button
                            variant="primary"
                            size="sm"
                            :disabled="editorAlert === 'malformed-comment' || editorAlert === 'draft-conflict' || (historySidePanelOpen && !selectedRevision.isCurrent)"
                            @click="publishDialogOpen = true"
                        >
                            发布
                        </Button>
                        <DropdownMenu :items="editorMoreItems" align="end">
                            <IconButton icon-class="i-lucide-more-horizontal" aria-label="更多章节操作" title="更多章节操作" size="sm" />
                        </DropdownMenu>
                    </div>
                </header>

                <div class="ne-editor-workspace">
                    <div class="ne-paper-main">

                        <!-- 正文纸面滚动区 -->
                        <div class="ne-paper-scroll">
                    <article class="ne-paper">
                        <!-- C1 只读回放旧版本正文 -->
                        <template v-if="historySidePanelOpen && !selectedRevision.isCurrent">
                            <div class="ne-paper-meta-row">
                                <Badge size="sm" variant="outline" tone="neutral">只读历史版本 · v{{ selectedRevision.versionNo }}</Badge>
                                <span class="ne-paper-stat">{{ formatWordCount(selectedRevision.wordCount) }}</span>
                            </div>
                            <h1 class="ne-readonly-title select-text">{{ selectedRevision.title }}</h1>
                            <div class="ne-readonly-body select-text">
                                <p v-for="(para, idx) in selectedRevision.paragraphs" :key="idx">{{ para }}</p>
                            </div>
                        </template>

                        <!-- 常规草稿编辑纸面 -->
                        <template v-else>
                            <div class="ne-title-row">
                                <div class="ne-kind-select">
                                    <Select v-model="chapterKind" size="sm" :options="chapterKindOptions" aria-label="章节类型" />
                                </div>
                                <input
                                    v-model="chapterTitle"
                                    type="text"
                                    maxlength="80"
                                    class="ne-title-input"
                                    placeholder="输入章节标题"
                                    aria-label="章节标题"
                                />
                            </div>

                            <div class="ne-body-wrap" :class="{'ne-body-wrap--error': highlightMalformed}">
                                <textarea
                                    v-model="draftBody"
                                    rows="12"
                                    class="ne-body-textarea"
                                    placeholder="开始写作……支持 NeuroBook 方言标记与 <comment> 私密批注"
                                    aria-label="章节正文"
                                />
                                <div v-if="highlightMalformed" class="ne-malformed-callout">
                                    <span class="i-lucide-alert-triangle" aria-hidden="true" />
                                    <span>第 2 段：<code>&lt;comment&gt;这里忘了闭合标签……</code> 缺少 <code>&lt;/comment&gt;</code></span>
                                </div>
                            </div>

                            <div class="ne-body-stats">
                                <span>正文 {{ cleanWordCount.toLocaleString("zh-CN") }} 字</span>
                                <span v-if="privateCommentCount > 0" class="ne-body-stats__comment">
                                    · 含 {{ privateCommentCount }} 处私密批注（发布时自动隐藏）
                                </span>
                            </div>

                            <Separator class="ne-note-sep" />

                            <Collapsible v-model:open="authorNoteOpen">
                                <template #trigger>
                                    <div class="ne-note-trigger">
                                        <span
                                            :class="authorNoteOpen ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
                                            aria-hidden="true"
                                        />
                                        <span>作者的话</span>
                                        <span class="ne-note-count">{{ authorNote.length }}/2000</span>
                                    </div>
                                </template>
                                <div class="ne-note-body">
                                    <Textarea
                                        v-model="authorNote"
                                        :rows="3"
                                        placeholder="写给本章读者的附言（选填，将显示在章末）"
                                    />
                                </div>
                            </Collapsible>
                        </template>
                    </article>
                        </div>
                        <!-- 异常原地恢复提示（严禁清掉或覆盖本地正文） -->
                        <div v-if="editorAlert === 'draft-conflict'" class="r2-notice r2-notice--danger" role="status">
                            <p class="r2-notice__text"><strong>草稿已在其他位置更新（14:35）</strong> 当前输入已保留。可查看线上最新版本、放弃本地载入最新草稿，或以当前内容覆盖保存。</p>
                            <div class="r2-notice__actions">
                                <Button variant="ghost" size="sm" @click="historyDialogOpen = true">查看线上最新</Button>
                                <Button variant="secondary" size="sm">放弃本地并载入</Button>
                                <Button variant="danger" size="sm">覆盖线上草稿</Button>
                            </div>
                        </div>
                        <div v-else-if="editorAlert === 'malformed-comment'" class="r2-notice r2-notice--danger" role="status">
                            <p class="r2-notice__text"><strong>第 2 段存在未闭合的 &lt;comment&gt; 批注标签，无法发布</strong> 请补全闭合标签或移除残缺标签后重试。</p>
                            <div class="r2-notice__actions">
                                <Button variant="secondary" size="sm" @click="highlightMalformed = true">定位到问题段落</Button>
                            </div>
                        </div>
                        <div v-else-if="historySidePanelOpen && !selectedRevision.isCurrent" class="r2-notice r2-notice--info" role="status">
                            <p class="r2-notice__text"><strong>{{ `正在只读浏览第 ${selectedRevision.versionNo} 版（${selectedRevision.createdLabel}）` }}</strong> {{ selectedRevision.changeNote }}</p>
                            <div class="r2-notice__actions">
                                <Button variant="secondary" size="sm" @click="historySidePanelOpen = false">返回草稿编辑</Button>
                                <Button variant="primary" size="sm" @click="rollbackConfirmRev = selectedRevision">回滚到此版本</Button>
                            </div>
                        </div>
                    </div>

                    <!-- 备选 C1：工具栏下方不透明停靠 320px 版本历史栏 -->
                    <aside v-if="historySidePanelOpen" class="ne-history-dock" aria-label="章节版本历史">
                        <div class="ne-history-dock__head">
                            <span class="ne-history-dock__title">版本历史</span>
                            <IconButton icon-class="i-lucide-x" aria-label="关闭版本历史" title="关闭版本历史" size="sm" @click="historySidePanelOpen = false" />
                        </div>
                        <ul class="ne-rev-list ne-history-dock__list">
                            <li v-for="rev in STUDIO_CHAPTER_REVISIONS" :key="rev.id">
                                <button
                                    type="button"
                                    class="ne-rev-item"
                                    :class="{'ne-rev-item--active': rev.id === selectedRevision.id}"
                                    @click="selectedRevisionId = rev.id"
                                >
                                    <div class="ne-rev-item__top">
                                        <span class="ne-rev-ver">v{{ rev.versionNo }}</span>
                                        <Badge v-if="rev.isCurrent" size="sm" variant="soft" tone="success">当前线上</Badge>
                                        <Badge
                                            v-else-if="revisionSourceBadge(rev)"
                                            size="sm"
                                            variant="outline"
                                            tone="neutral"
                                        >
                                            {{ revisionSourceBadge(rev) }}
                                        </Badge>
                                        <span class="ne-rev-time">{{ rev.createdLabel }}</span>
                                    </div>
                                    <div class="ne-rev-item__note">
                                        {{ rev.changeNote || formatWordCount(rev.wordCount) }}
                                    </div>
                                </button>
                            </li>
                        </ul>
                    </aside>
                </div>
            </div>
        </div>

        <!-- 发布确认弹层（二次改稿态，安静克制） -->
        <ModalDialog :dirty="false"
            v-model:open="publishDialogOpen"
            size="md"
            title="发布第 4 版"
            :closable="true"
            :show-cancel="true"
            confirm-label="发布第 4 版"
            cancel-label="取消"
            @confirm="publishDialogOpen = false"
        >
            <div class="ne-dialog-stack">
                <div class="ne-publish-summary">
                    <span class="ne-publish-summary__title">{{ chapterTitle }}</span>
                    <span class="ne-publish-summary__words">
                        公开正文 {{ cleanWordCount.toLocaleString("zh-CN") }} 字
                    </span>
                </div>

                <Field :label="`改稿备注（选填，${publishChangeNote.length}/200）`">
                    <Input
                        v-model="publishChangeNote"
                        :maxlength="200"
                        placeholder="例如：修正人名、调整结尾过渡"
                    />
                </Field>

                <div class="ne-reset-comments-box">
                    <Checkbox
                        v-model="resetParagraphComments"
                        label="重置本章段落评论（仅发错章或整章重写时勾选）"
                    />
                    <p v-if="resetParagraphComments" class="ne-reset-comments-warn" role="status">
                        原有段落评论不会删除，将全部移至章末「改稿前的段评」区。
                    </p>
                </div>
            </div>
            <template #status>
                <span>公开作品 · 发布后立即对读者可见</span>
            </template>
        </ModalDialog>

        <!-- 推荐 C2：版本历史独立宽 Dialog（左清单 + 右宋体全文只读预览） -->
        <ModalDialog :dirty="false"
            v-model:open="historyDialogOpen"
            size="xl"
            title="版本历史 · 第十四章 灯塔下的发条声"
            :closable="true"
            :show-footer="false"
            body-class="!p-0"
        >
            <div class="ne-history-split">
                <aside class="ne-history-list-pane" aria-label="修订版本列表">
                    <ul class="ne-rev-list">
                        <li v-for="rev in STUDIO_CHAPTER_REVISIONS" :key="rev.id">
                            <button
                                type="button"
                                class="ne-rev-item"
                                :class="{'ne-rev-item--active': rev.id === selectedRevision.id}"
                                @click="selectedRevisionId = rev.id"
                            >
                                <div class="ne-rev-item__top">
                                    <span class="ne-rev-ver">v{{ rev.versionNo }}</span>
                                    <Badge v-if="rev.isCurrent" size="sm" variant="soft" tone="success">当前线上</Badge>
                                    <Badge
                                        v-else-if="revisionSourceBadge(rev)"
                                        size="sm"
                                        variant="outline"
                                        tone="neutral"
                                    >
                                        {{ revisionSourceBadge(rev) }}
                                    </Badge>
                                    <span class="ne-rev-time">{{ rev.createdLabel }}</span>
                                </div>
                                <div class="ne-rev-item__note">
                                    {{ rev.changeNote || formatWordCount(rev.wordCount) }}
                                </div>
                            </button>
                        </li>
                    </ul>
                </aside>

                <section class="ne-history-preview-pane" aria-label="历史版本全文预览">
                    <div class="ne-history-preview-head">
                        <div class="ne-history-preview-meta">
                            <div class="ne-history-preview-meta__row">
                                <span class="ne-history-preview-ver">第 {{ selectedRevision.versionNo }} 版</span>
                                <span class="ne-history-preview-stat">
                                    {{ formatWordCount(selectedRevision.wordCount) }} · {{ selectedRevision.createdLabel }}
                                </span>
                            </div>
                            <p v-if="selectedRevision.changeNote" class="ne-history-preview-note">
                                {{ selectedRevision.changeNote }}
                            </p>
                        </div>
                        <Button
                            v-if="!selectedRevision.isCurrent"
                            variant="primary"
                            size="sm"
                            icon-class="i-lucide-rotate-ccw"
                            @click="rollbackConfirmRev = selectedRevision"
                        >
                            回滚到此版本
                        </Button>
                    </div>

                    <div class="ne-history-preview-scroll">
                        <article class="ne-history-paper select-text">
                            <h2 class="ne-history-paper__title">{{ selectedRevision.title }}</h2>
                            <p v-for="(para, idx) in selectedRevision.paragraphs" :key="idx">{{ para }}</p>
                        </article>
                    </div>
                </section>
            </div>
        </ModalDialog>

        <!-- 回滚二次确认 -->
        <ModalDialog :dirty="false"
            :open="rollbackConfirmRev !== null"
            size="sm"
            :title="rollbackConfirmRev ? `回滚到第 ${rollbackConfirmRev.versionNo} 版？` : ''"
            :show-cancel="true"
            confirm-label="回滚到此版本"
            cancel-label="取消"
            @update:open="rollbackConfirmRev = null"
            @confirm="rollbackConfirmRev = null"
        >
            <p class="ne-confirm-text">
                将基于第 {{ rollbackConfirmRev?.versionNo }} 版生成新发布版本（v4）并同步更新草稿；历史版本均保留，未改动段落的原有段评将自动重新附着。当前未发布的草稿改动将被覆盖。
            </p>
        </ModalDialog>
    </div>
</template>

<style scoped>
.ne-page {
    container-type: size;
    height: 100%;
    min-height: 100%;
    display: flex;
    flex-direction: column;
    background: var(--bg-main);
    color: var(--text-main);
    font-family: var(--font-sans);
}

.ne-page--a2-toc {
    height: auto;
    container-type: inline-size;
}

/* 共享顶栏 */
.ne-topbar {
    flex: none;
    height: 52px;
    background: var(--toolbar-surface);
    border-bottom: 1px solid var(--divider);
    backdrop-filter: blur(12px);
}

.ne-topbar__inner {
    max-width: 1120px;
    height: 100%;
    margin: 0 auto;
    padding: 0 24px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
}

.ne-topbar__inner--fluid {
    max-width: none;
    padding: 0 18px;
}

.ne-topbar__left {
    display: flex;
    align-items: center;
    gap: 24px;
}

.ne-brand {
    display: inline-flex;
    align-items: baseline;
    gap: 6px;
    text-decoration: none;
    color: var(--text-main);
}

.ne-brand__en {
    font-size: 15px;
    font-weight: 600;
}

.ne-brand__sep {
    color: var(--text-subtle);
    font-size: 13px;
}

.ne-brand__cn {
    font-size: 14px;
    font-weight: 500;
    color: var(--text-secondary);
}

.ne-nav {
    display: flex;
    align-items: center;
    gap: 4px;
}

.ne-nav__link {
    display: inline-flex;
    align-items: center;
    height: 32px;
    padding: 0 10px;
    border-radius: var(--radius-button-sm);
    font-size: 14px;
    color: var(--text-secondary);
    text-decoration: none;
}

.ne-nav__link[aria-current="page"] {
    color: var(--text-main);
    font-weight: 600;
}

.ne-user-trigger {
    gap: 8px;
}

.ne-avatar {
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

.ne-user-name {
    font-size: 13px;
}

.ne-chevron {
    font-size: 14px;
    color: var(--text-muted);
}

/* ==================== A2 目录页 ==================== */
.ne-toc-main {
    max-width: 960px;
    width: 100%;
    margin: 0 auto;
    padding: 20px 24px 56px;
}

.ne-back-rail {
    height: 36px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 8px;
}

.ne-back-link {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 8px 0 4px;
    border-radius: var(--radius-button-sm);
    font-size: 13px;
    color: var(--text-secondary);
    text-decoration: none;
    white-space: nowrap;
}

.ne-back-link:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.ne-work-head {
    display: flex;
    flex-direction: column;
    gap: 14px;
    margin-bottom: 18px;
}

.ne-work-head__row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
}

.ne-h1 {
    margin: 0 0 4px;
    font-size: 20px;
    font-weight: 600;
    color: var(--text-main);
}

.ne-work-sub {
    margin: 0;
    font-size: 13px;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.ne-work-head__actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}

.ne-toc-panel {
    background: var(--panel-surface);
    border: 1px solid var(--divider);
    border-radius: var(--radius-panel);
    overflow: hidden;
}

.ne-toc-head-bar {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 176px 84px 96px 96px;
    gap: 12px;
    padding: 10px 18px;
    border-bottom: 1px solid var(--divider);
    font-size: 12px;
    color: var(--text-muted);
    background: color-mix(in srgb, var(--bg-main) 45%, var(--bg-panel));
}

.ne-col-words,
.ne-col-time,
.ne-col-act {
    text-align: right;
}

.ne-volume-block {
    border-bottom: 1px solid var(--divider);
}

.ne-volume-block:last-child {
    border-bottom: 0;
}

.ne-volume-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 16px;
    background: color-mix(in srgb, var(--bg-main) 30%, var(--bg-panel));
    cursor: pointer;
}

.ne-volume-bar__left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.ne-vol-chevron {
    font-size: 14px;
    color: var(--text-muted);
    flex: none;
}

.ne-volume-title {
    font-size: 14px;
    font-weight: 600;
    color: var(--text-main);
}

.ne-volume-count {
    font-size: 12px;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.ne-volume-bar__right {
    display: flex;
    align-items: center;
    gap: 4px;
}

.ne-chapter-list {
    list-style: none;
    margin: 0;
    padding: 0;
}

.ne-chapter-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 176px 84px 96px 96px;
    align-items: center;
    gap: 12px;
    padding: 11px 18px;
    border-top: 1px solid var(--divider);
    transition: background var(--motion-fast) var(--ease-layout);
}

.ne-chapter-row:hover {
    background: color-mix(in srgb, var(--bg-hover) 55%, transparent);
}

.ne-ch-title-cell {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.ne-drag-handle {
    font-size: 14px;
    color: var(--text-subtle);
    flex: none;
}

.ne-ch-link {
    font-size: 14px;
    color: var(--text-main);
    text-decoration: none;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ne-ch-link:hover {
    color: var(--accent-text);
}

.ne-ch-status-cell {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
}

.ne-ch-sub-ver {
    font-size: 12px;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.ne-ch-words-cell,
.ne-ch-time-cell {
    font-size: 13px;
    color: var(--text-muted);
    text-align: right;
    font-variant-numeric: tabular-nums;
}

.ne-ch-act-cell {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 4px;
}

/* ==================== 编辑器壳体（A1 & A2） ==================== */
.ne-editor-shell {
    flex: 1;
    min-height: 0;
    display: flex;
    overflow: hidden;
}

.ne-tree-sidebar {
    width: 280px;
    flex: none;
    display: flex;
    flex-direction: column;
    background: var(--bg-panel);
    border-right: 1px solid var(--divider);
    min-height: 0;
}

.ne-tree-head {
    padding: 12px 12px 10px;
    border-bottom: 1px solid var(--divider);
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.ne-tree-head__top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}

.ne-tree-work-title {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 14px;
    font-weight: 600;
    color: var(--text-main);
    text-decoration: none;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ne-tree-head__tools {
    display: flex;
    align-items: center;
    gap: 4px;
}

.ne-tree-scroll {
    flex: 1;
    overflow-y: auto;
    padding: 10px 8px 18px;
}

.ne-tree-vol {
    margin-bottom: 12px;
}

.ne-tree-vol__title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 4px 8px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text-muted);
}

.ne-tree-vol__cnt {
    font-variant-numeric: tabular-nums;
}

.ne-tree-list {
    list-style: none;
    margin: 4px 0 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.ne-tree-item {
    width: 100%;
    text-align: left;
    border: 0;
    background: transparent;
    padding: 7px 10px;
    border-radius: var(--radius-button-sm);
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 2px;
    transition: background var(--motion-fast) var(--ease-layout);
}

.ne-tree-item:hover {
    background: var(--bg-hover);
}

.ne-tree-item--active {
    background: color-mix(in srgb, var(--accent-main) 10%, var(--bg-panel));
}

.ne-tree-item__name {
    font-size: 13px;
    color: var(--text-main);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ne-tree-item--active .ne-tree-item__name {
    font-weight: 600;
    color: var(--accent-text);
}

.ne-tree-item__meta {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 11px;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.ne-status-dot {
    width: 7px;
    height: 7px;
    border-radius: 999px;
    flex: none;
}

.ne-status-dot--success {
    background: var(--status-success);
}

.ne-status-dot--warning {
    background: var(--status-warning);
}

.ne-status-dot--neutral {
    background: var(--text-subtle);
}

.ne-status-dot--danger {
    background: var(--status-danger);
}

.ne-editor-column {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    min-height: 0;
}

/* 52px 吸顶编辑工具栏 */
.ne-edit-toolbar {
    flex: none;
    min-height: 52px;
    padding: 6px 18px;
    background: var(--toolbar-surface);
    border-bottom: 1px solid var(--divider);
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: 12px;
}

.ne-edit-toolbar__left {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.ne-crumb-sep {
    color: var(--text-subtle);
    font-size: 12px;
}

.ne-crumb-text {
    font-size: 13px;
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ne-edit-toolbar__center {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-size: 12px;
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.ne-readout-icon--danger {
    color: var(--status-danger);
    font-size: 14px;
}

.ne-readout-icon--neutral {
    color: var(--accent-text);
    font-size: 14px;
}

.ne-edit-toolbar__right {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
}

.ne-ver-pill {
    margin-left: 4px;
    font-size: 11px;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

/* 编辑器主体区（含 C1 右侧停靠历史栏） */
.ne-editor-workspace {
    flex: 1;
    min-height: 0;
    display: flex;
}

.ne-paper-main {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
}

/* 居中 740px 稿面 */
.ne-paper-scroll {
    flex: 1;
    overflow-y: auto;
    padding: 24px 24px 48px;
}

.ne-paper {
    max-width: 740px;
    margin: 0 auto;
    padding: 36px 44px 40px;
    background: var(--panel-surface);
    border: 1px solid var(--divider);
    border-radius: var(--radius-panel);
}

.ne-title-row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding-bottom: 16px;
    margin-bottom: 20px;
    border-bottom: 1px solid var(--divider);
}

.ne-kind-select {
    width: 88px;
    flex: none;
}

.ne-title-input {
    flex: 1;
    min-width: 0;
    border: 0;
    background: transparent;
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 600;
    line-height: 1.35;
    color: var(--text-main);
    outline: none;
}

.ne-title-input::placeholder {
    color: var(--text-subtle);
}

.ne-body-wrap {
    border-radius: var(--radius-button-sm);
}

.ne-body-wrap--error {
    outline: 1px solid color-mix(in srgb, var(--status-danger) 55%, transparent);
    outline-offset: 6px;
}

.ne-body-textarea {
    width: 100%;
    min-height: 280px;
    field-sizing: content;
    border: 0;
    background: transparent;
    resize: none;
    font-family: var(--font-display);
    font-size: 17px;
    line-height: 1.9;
    color: var(--text-main);
    outline: none;
}

.ne-malformed-callout {
    margin-top: 10px;
    padding: 8px 12px;
    border-radius: var(--radius-button-sm);
    background: color-mix(in srgb, var(--status-danger) 10%, var(--bg-panel));
    color: var(--status-danger);
    font-size: 12px;
    display: flex;
    align-items: center;
    gap: 8px;
}

.ne-malformed-callout code {
    font-family: var(--font-mono);
}

.ne-body-stats {
    margin-top: 14px;
    font-size: 12px;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.ne-body-stats__comment {
    color: var(--text-subtle);
}

.ne-note-sep {
    margin: 22px 0 16px;
}

.ne-note-trigger {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 28px;
    font-size: 13px;
    font-weight: 500;
    color: var(--text-secondary);
    cursor: pointer;
}

.ne-note-count {
    margin-left: auto;
    font-size: 12px;
    color: var(--text-subtle);
    font-variant-numeric: tabular-nums;
}

.ne-note-body {
    margin-top: 10px;
}

/* C1 只读历史稿面 */
.ne-paper-meta-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 14px;
}

.ne-paper-stat {
    font-size: 12px;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.ne-readonly-title {
    margin: 0 0 22px;
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 600;
}

.ne-readonly-body {
    font-family: var(--font-display);
    font-size: 17px;
    line-height: 1.9;
    color: var(--text-main);
}

.ne-readonly-body p {
    margin: 0 0 1.15em;
    text-indent: 2em;
}

/* 发布确认弹层 */
.ne-dialog-stack {
    display: flex;
    flex-direction: column;
    gap: 16px;
}

.ne-publish-summary {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 12px;
    border-radius: var(--radius-button-sm);
    background: var(--bg-main);
    border: 1px solid var(--divider);
}

.ne-publish-summary__title {
    font-size: 14px;
    font-weight: 600;
    color: var(--text-main);
}

.ne-publish-summary__words {
    font-size: 12px;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.ne-reset-comments-box {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.ne-reset-comments-warn {
    margin: 0;
    padding: 8px 10px;
    border-radius: var(--radius-button-sm);
    background: color-mix(in srgb, var(--status-warning) 10%, var(--bg-panel));
    color: var(--text-secondary);
    font-size: 12px;
    line-height: 1.5;
}

/* 版本历史宽 Dialog（C2） */
.ne-history-split {
    display: grid;
    grid-template-columns: 280px minmax(0, 1fr);
    height: min(680px, calc(100cqh - 96px));
    min-height: 440px;
}

.ne-history-list-pane {
    border-right: 1px solid var(--divider);
    overflow-y: auto;
    padding: 10px;
    background: color-mix(in srgb, var(--bg-main) 55%, var(--bg-panel));
}

.ne-rev-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.ne-rev-item {
    width: 100%;
    text-align: left;
    border: 1px solid transparent;
    background: transparent;
    border-radius: var(--radius-menu);
    padding: 10px 12px;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 4px;
    transition: background var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout);
}

.ne-rev-item:hover {
    background: var(--bg-hover);
}

.ne-rev-item--active {
    background: var(--bg-panel);
    border-color: var(--divider);
}

.ne-rev-item__top {
    display: flex;
    align-items: center;
    gap: 6px;
}

.ne-rev-ver {
    font-size: 13px;
    font-weight: 600;
    color: var(--text-main);
    font-variant-numeric: tabular-nums;
}

.ne-rev-time {
    margin-left: auto;
    font-size: 11px;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.ne-rev-item__note {
    font-size: 12px;
    color: var(--text-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ne-history-preview-pane {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
}

.ne-history-preview-head {
    flex: none;
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    padding: 14px 24px;
    border-bottom: 1px solid var(--divider);
}

.ne-history-preview-meta__row {
    display: flex;
    align-items: baseline;
    gap: 10px;
}

.ne-history-preview-ver {
    font-size: 14px;
    font-weight: 600;
}

.ne-history-preview-stat {
    font-size: 12px;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.ne-history-preview-note {
    margin: 4px 0 0;
    font-size: 13px;
    color: var(--text-secondary);
}

.ne-history-preview-scroll {
    flex: 1;
    overflow-y: auto;
    padding: 24px 36px 36px;
}

.ne-history-paper {
    max-width: 620px;
    margin: 0 auto;
    font-family: var(--font-display);
    font-size: 16px;
    line-height: 1.9;
    color: var(--text-main);
}

.ne-history-paper__title {
    margin: 0 0 18px;
    font-size: 20px;
    font-weight: 600;
}

.ne-history-paper p {
    margin: 0 0 1.1em;
    text-indent: 2em;
}

/* 备选 C1：右侧不透明停靠 320px 历史栏 */
.ne-history-dock {
    width: 320px;
    flex: none;
    min-height: 0;
    display: flex;
    flex-direction: column;
    background: var(--bg-panel);
    border-left: 1px solid var(--divider);
}

.ne-history-dock__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 14px;
    border-bottom: 1px solid var(--divider);
}

.ne-history-dock__title {
    font-size: 14px;
    font-weight: 600;
    color: var(--text-main);
}

.ne-history-dock__list {
    flex: 1;
    overflow-y: auto;
    padding: 10px;
}

.ne-confirm-text {
    margin: 0;
    font-size: 14px;
    line-height: 1.65;
    color: var(--text-secondary);
}

/* 窄屏保底（768px / 390px 零横向溢出） */
@container (max-width: 820px) {
    .ne-tree-sidebar {
        display: none;
    }

    .ne-toc-head-bar {
        display: none;
    }

    .ne-chapter-row {
        grid-template-columns: minmax(0, 1fr) auto;
        row-gap: 6px;
    }

    .ne-ch-words-cell,
    .ne-ch-time-cell {
        display: none;
    }

    .ne-ch-status-cell {
        grid-column: 1 / 2;
    }

    .ne-ch-act-cell {
        grid-column: 2 / 3;
        grid-row: 1 / 3;
    }

    .ne-edit-toolbar {
        grid-template-columns: minmax(0, 1fr) auto;
        padding: 8px 14px;
    }

    .ne-edit-toolbar__center {
        grid-column: 1 / -1;
        order: 3;
        white-space: normal;
    }

    .ne-crumb-text,
    .ne-crumb-sep {
        display: none;
    }

    .ne-paper-scroll {
        padding: 14px;
    }

    .ne-paper {
        padding: 20px 18px 28px;
    }

    .ne-editor-workspace {
        flex-direction: column;
    }

    .ne-history-dock {
        width: 100%;
        max-height: 220px;
        border-left: 0;
        border-top: 1px solid var(--divider);
    }

    .ne-history-split {
        grid-template-columns: minmax(0, 1fr);
    }

    .ne-history-list-pane {
        border-right: 0;
        border-bottom: 1px solid var(--divider);
        max-height: 180px;
    }
}

@container (max-width: 560px) {
    .ne-topbar__inner {
        padding: 0 14px;
    }

    .ne-user-name {
        display: none;
    }

    .ne-toc-main {
        padding: 14px 14px 40px;
    }

    .ne-title-row {
        flex-direction: column;
        align-items: stretch;
    }

    .ne-kind-select {
        width: 112px;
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
