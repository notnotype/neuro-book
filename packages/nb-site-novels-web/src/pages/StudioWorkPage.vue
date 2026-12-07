<script setup lang="ts">
import {
    AlertDialog,
    Badge,
    Button,
    Checkbox,
    CopyButton,
    EmptyState,
    Input,
    RadioGroup,
    Select,
    Tabs,
    TagInput,
    Textarea,
} from "@notnotype/nb-ui/components";
import type {TabsItem} from "@notnotype/nb-ui/components";
import {
    AI_DISCLOSURES,
    AUTHOR_VISIBILITIES,
    CHAPTER_KINDS,
    NOVELS_LIMITS,
    novelsPagePath,
    SERIAL_STATUSES,
    type AiDisclosure,
    type AuthorVisibility,
    type ChapterDraftResponse,
    type ChapterKind,
    type HiddenCommentItem,
    type SerialStatus,
    type TocChapterItem,
    type TocResponse,
    type WorkDetail,
} from "@notnotype/nb-site-novels-contract/constants";
import {computed, onBeforeUnmount, onMounted, ref, watch} from "vue";
import {onBeforeRouteLeave, useRoute, useRouter} from "vue-router";

import {useAppContext} from "../app-context";
import AppShell from "../components/AppShell.vue";
import ChapterHistoryDialog from "../components/ChapterHistoryDialog.vue";
import ImportDialog from "../components/ImportDialog.vue";
import WorkCover from "../components/WorkCover.vue";
import {useNovelsText} from "../text";

const ctx = useAppContext();
const t = useNovelsText();
const route = useRoute();
const router = useRouter();

const workId = computed(() => String(route.params.workId ?? ""));
const work = ref<WorkDetail | null>(null);
const toc = ref<TocResponse | null>(null);
const loading = ref(true);
const loadError = ref("");

const activeTab = ref<string>("write");
const treeCollapsed = ref(false);
const activeChapterId = ref<string | null>(null);

// 写作态与单飞串行保存队列（I6）
const draftTitle = ref("");
const draftKind = ref<ChapterKind>("chapter");
const draftContentMd = ref("");
const draftAuthorNote = ref("");
const draftVersion = ref(0);
const chapterStatus = ref<"draft" | "published" | "hidden">("draft");
const dirty = ref(false);
const saving = ref(false);
const publishing = ref(false);
const statusRailText = ref("");
const statusRailTone = ref<"neutral" | "error" | "warning">("neutral");
const conflictServerVersion = ref<number | null>(null);

let saveDrainPromise: Promise<boolean> | null = null;
let saveQueued = false;
let saveQueuedOverrideVersion: number | undefined;
let draftEditSeq = 0;
let selectSeq = 0;
let activeDraftAbort: AbortController | null = null;
let pendingPublishIdempotencyKey: string | null = null;

// 弹窗
const historyOpen = ref(false);
const importOpen = ref(false);
const deleteWorkOpen = ref(false);
const pendingDeleteTarget = ref<{kind: "volume" | "chapter"; id: string; title: string} | null>(null);
// 目录编辑
const newVolumeTitle = ref("");
const newChapterTitle = ref("");
const newChapterVolumeId = ref<string>("__none__");

// 作品设置表单
const setTitle = ref("");
const setSubtitle = ref("");
const setSynopsis = ref("");
const setAi = ref<AiDisclosure>("human");
const setSerialStatus = ref<SerialStatus>("ongoing");
const setVisibility = ref<AuthorVisibility>("draft");
const setCommentsEnabled = ref(true);
const setTags = ref<string[]>([]);
const setThemeColor = ref("");
const coverPreviewDataUrl = ref<string | null>(null);
const settingsSaving = ref(false);
const settingsStatus = ref("");

// 已隐藏评论清单（B1）
const hiddenComments = ref<HiddenCommentItem[]>([]);
const hiddenLoading = ref(false);

const isRemovedWork = computed(() => work.value?.visibility === "removed");

const ungroupedChapters = computed<TocChapterItem[]>(() =>
    (toc.value?.chapters ?? []).filter((c) => c.volumeId === null),
);

function chaptersForVolume(volumeId: string): TocChapterItem[] {
    return (toc.value?.chapters ?? []).filter((c) => c.volumeId === volumeId);
}

const allChapters = computed<TocChapterItem[]>(() => toc.value?.chapters ?? []);

const workspaceTabs = computed<TabsItem[]>(() => [
    {value: "write", label: t("studio.tabWrite")},
    {value: "toc", label: t("studio.tabToc")},
    {value: "settings", label: t("studio.tabSettings")},
    {value: "hidden", label: `${t("studio.tabHiddenComments")}（${hiddenComments.value.length}）`},
]);

const kindOptions = computed(() =>
    CHAPTER_KINDS.map((k) => ({value: k, label: t(`chapterKind.${k}` as const)})),
);

const aiOptions = computed(() =>
    AI_DISCLOSURES.map((a) => ({value: a, label: t(`aiDisclosure.${a}` as const)})),
);

const serialStatusOptions = computed(() =>
    SERIAL_STATUSES.map((s) => ({value: s, label: t(`serialStatus.${s}` as const)})),
);

const visibilityOptions = computed(() =>
    AUTHOR_VISIBILITIES.map((v) => ({value: v, label: t(`visibility.${v}` as const)})),
);

const volumeSelectOptions = computed(() => [
    {value: "__none__", label: t("work.ungroupedVolume")},
    ...(toc.value?.volumes.map((v) => ({value: v.id, label: v.title})) ?? []),
]);

const fullUnlistedUrl = computed(() => {
    if (!work.value?.unlistedSharePath) return "";
    const origin = ctx.meta.value?.novelsUrl ?? (typeof window !== "undefined" ? window.location.origin : "");
    return `${origin}${work.value.unlistedSharePath}`;
});

function syncSettingsFromWork(w: WorkDetail): void {
    setTitle.value = w.title;
    setSubtitle.value = w.subtitle;
    setSynopsis.value = w.synopsis;
    setAi.value = w.aiDisclosure;
    setSerialStatus.value = w.serialStatus;
    setVisibility.value = w.visibility === "removed" ? "draft" : w.visibility;
    setCommentsEnabled.value = w.commentsEnabled;
    setTags.value = [...w.tags];
    setThemeColor.value = w.themeColor ?? "";
}

async function loadWorkAndToc(): Promise<void> {
    loading.value = true;
    loadError.value = "";
    const [wRes, tRes, hRes] = await Promise.all([
        ctx.api.getWork(workId.value),
        ctx.api.getWorkToc(workId.value, true),
        ctx.api.listHiddenComments(workId.value),
    ]);
    loading.value = false;
    if (!wRes.ok) {
        work.value = null;
        loadError.value = ctx.formatFailure(wRes.failure);
        return;
    }
    work.value = wRes.value;
    syncSettingsFromWork(wRes.value);
    if (tRes.ok) toc.value = tRes.value;
    if (hRes.ok) hiddenComments.value = [...hRes.value.items];

    const first = allChapters.value[0];
    if (!activeChapterId.value && first) {
        await selectChapter(first.id);
    }
}

async function selectChapter(chapterId: string, forceReload = false): Promise<void> {
    if (!forceReload && activeChapterId.value === chapterId) {
        return;
    }
    if (activeChapterId.value && activeChapterId.value !== chapterId && (dirty.value || saveDrainPromise !== null)) {
        const ok = await flushDraftSave();
        if (!ok) return;
    }
    if (activeDraftAbort) activeDraftAbort.abort();
    const ac = new AbortController();
    activeDraftAbort = ac;
    const mySeq = ++selectSeq;
    activeChapterId.value = chapterId;
    conflictServerVersion.value = null;
    pendingPublishIdempotencyKey = null;
    const res = await ctx.api.getChapterDraft(chapterId, ac.signal);
    if (mySeq !== selectSeq) return;
    if (!res.ok) {
        if (res.failure.kind === "aborted") return;
        statusRailText.value = ctx.formatFailure(res.failure);
        statusRailTone.value = "error";
        return;
    }
    applyDraftDetail(res.value);
}

function applyDraftDetail(d: ChapterDraftResponse): void {
    draftTitle.value = d.title;
    draftKind.value = d.kind;
    draftContentMd.value = d.contentMd;
    draftAuthorNote.value = d.authorNote;
    draftVersion.value = d.draftVersion;
    chapterStatus.value = d.status;
    dirty.value = false;
    conflictServerVersion.value = null;
    statusRailText.value = t("studio.draftSaved", {version: d.draftVersion});
    statusRailTone.value = "neutral";
}

function markDirty(): void {
    draftEditSeq += 1;
    dirty.value = true;
    pendingPublishIdempotencyKey = null;
    statusRailText.value = t("studio.draftDirty");
    statusRailTone.value = "neutral";
}

/** 单飞串行草稿保存：同标签页不会并发打 PUT /draft 导致自己撞 draft_conflict，且保存期间继续输入不会静默清零 dirty（I6）。 */
async function flushDraftSave(overrideVersion?: number): Promise<boolean> {
    if (!activeChapterId.value || isRemovedWork.value) return false;
    if (saveDrainPromise !== null) {
        saveQueued = true;
        if (overrideVersion !== undefined) {
            saveQueuedOverrideVersion = overrideVersion;
        }
        return saveDrainPromise;
    }

    saveDrainPromise = (async (): Promise<boolean> => {
        let nextOverride = overrideVersion;
        try {
            while (true) {
                saveQueued = false;
                const chapterIdAtStart = activeChapterId.value;
                if (!chapterIdAtStart || isRemovedWork.value) return false;
                const seqAtStart = draftEditSeq;
                saving.value = true;
                statusRailText.value = t("common.saving");
                statusRailTone.value = "neutral";
                const expected = nextOverride ?? draftVersion.value;
                nextOverride = undefined;
                const res = await ctx.api.saveChapterDraft(chapterIdAtStart, {
                    title: draftTitle.value.trim() || "未命名章节",
                    kind: draftKind.value,
                    contentMd: draftContentMd.value,
                    authorNote: draftAuthorNote.value,
                    expectedDraftVersion: expected,
                });
                saving.value = false;
                if (!res.ok) {
                    if (activeChapterId.value === chapterIdAtStart) {
                        if (res.failure.kind === "code" && res.failure.code === "draft_conflict") {
                            const sv =
                                typeof res.failure.details?.draftVersion === "number"
                                    ? res.failure.details.draftVersion
                                    : expected + 1;
                            conflictServerVersion.value = sv;
                            statusRailText.value = t("studio.draftConflict", {serverVersion: sv});
                            statusRailTone.value = "warning";
                        } else {
                            statusRailText.value = ctx.formatFailure(res.failure);
                            statusRailTone.value = "error";
                        }
                    }
                    return false;
                }
                if (activeChapterId.value === chapterIdAtStart) {
                    draftVersion.value = res.value.draftVersion;
                    conflictServerVersion.value = null;
                    if (draftEditSeq === seqAtStart) {
                        dirty.value = false;
                        statusRailText.value = t("studio.draftSaved", {version: res.value.draftVersion});
                        statusRailTone.value = "neutral";
                    } else {
                        // 保存期间仍有新输入：保持未保存状态并自动补发下一轮保存
                        dirty.value = true;
                        saveQueued = true;
                    }
                }
                if (saveQueued && activeChapterId.value === chapterIdAtStart) {
                    if (saveQueuedOverrideVersion !== undefined) {
                        nextOverride = saveQueuedOverrideVersion;
                        saveQueuedOverrideVersion = undefined;
                    }
                    continue;
                }
                return true;
            }
        } finally {
            saveDrainPromise = null;
            saveQueued = false;
            saveQueuedOverrideVersion = undefined;
        }
    })();

    return saveDrainPromise;
}

async function loadRemoteDraftAfterConflict(): Promise<void> {
    if (!activeChapterId.value) return;
    await selectChapter(activeChapterId.value, true);
}

async function overwriteRemoteDraftAfterConflict(): Promise<void> {
    if (conflictServerVersion.value === null) return;
    await flushDraftSave(conflictServerVersion.value);
}

async function onChapterRolledBack(): Promise<void> {
    await refreshTocOnly();
    if (activeChapterId.value) {
        await selectChapter(activeChapterId.value, true);
    }
}

async function publishCurrentChapter(): Promise<void> {
    if (!activeChapterId.value || isRemovedWork.value) return;
    // 发布前先等待草稿保存完毕，使用返回的新 draftVersion（I6）
    if (dirty.value || saveDrainPromise !== null) {
        const savedOk = await flushDraftSave();
        if (!savedOk) return;
    }
    publishing.value = true;
    if (pendingPublishIdempotencyKey === null) {
        pendingPublishIdempotencyKey = `pub-${activeChapterId.value}-v${String(draftVersion.value)}-${Date.now()}`;
    }
    const res = await ctx.api.publishChapter(activeChapterId.value, {
        expectedDraftVersion: draftVersion.value,
        migrationMode: "auto",
        idempotencyKey: pendingPublishIdempotencyKey,
    });
    publishing.value = false;
    if (!res.ok) {
        if (res.failure.kind === "code" && res.failure.code === "malformed_comment_tag") {
            statusRailText.value = t("studio.malformedCommentTag");
            statusRailTone.value = "error";
            return;
        }
        statusRailText.value = ctx.formatFailure(res.failure);
        statusRailTone.value = "error";
        return;
    }
    pendingPublishIdempotencyKey = null;
    chapterStatus.value = "published";
    statusRailText.value = `已发布修订 v${String(res.value.versionNo)}（公开字数 ${String(res.value.wordCount)} 字）。`;
    statusRailTone.value = "neutral";
    await refreshTocOnly();
}

async function unpublishCurrentChapter(): Promise<void> {
    if (!activeChapterId.value || isRemovedWork.value) return;
    const res = await ctx.api.unpublishChapter(activeChapterId.value);
    if (!res.ok) {
        statusRailText.value = ctx.formatFailure(res.failure);
        statusRailTone.value = "error";
        return;
    }
    chapterStatus.value = "draft";
    statusRailText.value = "已撤回公开，章节回到草稿态。";
    statusRailTone.value = "neutral";
    await refreshTocOnly();
}

async function refreshTocOnly(): Promise<void> {
    const [wRes, tRes] = await Promise.all([ctx.api.getWork(workId.value), ctx.api.getWorkToc(workId.value, true)]);
    if (wRes.ok) work.value = wRes.value;
    if (tRes.ok) toc.value = tRes.value;
}

async function createVolume(): Promise<void> {
    if (!newVolumeTitle.value.trim() || isRemovedWork.value || !toc.value) return;
    const res = await ctx.api.createVolume(workId.value, {
        title: newVolumeTitle.value.trim(),
        expectedTocVersion: toc.value.tocVersion,
    });
    if (res.ok) {
        newVolumeTitle.value = "";
        await refreshTocOnly();
    } else {
        statusRailText.value = ctx.formatFailure(res.failure);
        statusRailTone.value = "error";
    }
}

function requestDeleteVolume(volumeId: string, title: string): void {
    pendingDeleteTarget.value = {kind: "volume", id: volumeId, title};
}

function requestDeleteChapter(chapterId: string, title: string): void {
    pendingDeleteTarget.value = {kind: "chapter", id: chapterId, title};
}

async function confirmDeleteTarget(): Promise<void> {
    const target = pendingDeleteTarget.value;
    if (!target) return;
    pendingDeleteTarget.value = null;
    if (target.kind === "volume") {
        if (!toc.value) return;
        const res = await ctx.api.deleteVolume(target.id, {expectedTocVersion: toc.value.tocVersion});
        if (res.ok) await refreshTocOnly();
        else {
            statusRailText.value = ctx.formatFailure(res.failure);
            statusRailTone.value = "error";
        }
        return;
    }
    const res = await ctx.api.deleteChapter(target.id);
    if (res.ok) {
        if (activeChapterId.value === target.id) {
            activeChapterId.value = null;
            dirty.value = false;
        }
        await refreshTocOnly();
    } else {
        statusRailText.value = ctx.formatFailure(res.failure);
        statusRailTone.value = "error";
    }
}
async function createChapter(): Promise<void> {
    if (!newChapterTitle.value.trim() || isRemovedWork.value) return;
    const res = await ctx.api.createChapter(workId.value, {
        title: newChapterTitle.value.trim(),
        volumeId: newChapterVolumeId.value === "__none__" ? null : newChapterVolumeId.value,
        kind: "chapter",
    });
    if (res.ok) {
        newChapterTitle.value = "";
        await refreshTocOnly();
        await selectChapter(res.value.id);
        activeTab.value = "write";
    } else {
        statusRailText.value = ctx.formatFailure(res.failure);
        statusRailTone.value = "error";
    }
}


async function moveChapterOrder(volumeId: string | null, chapters: readonly TocChapterItem[], idx: number, delta: -1 | 1): Promise<void> {
    if (!toc.value) return;
    const target = idx + delta;
    if (target < 0 || target >= chapters.length) return;
    const ids = chapters.map((c) => c.id);
    const [moved] = ids.splice(idx, 1);
    ids.splice(target, 0, moved!);
    const groups: Array<{volumeId: string | null; chapterIds: string[]}> = [
        {
            volumeId: null,
            chapterIds: volumeId === null ? ids : ungroupedChapters.value.map((c) => c.id),
        },
        ...toc.value.volumes.map((v) => ({
            volumeId: v.id,
            chapterIds: volumeId === v.id ? ids : chaptersForVolume(v.id).map((c) => c.id),
        })),
    ];
    const res = await ctx.api.reorderChapters(workId.value, {
        groups,
        expectedTocVersion: toc.value.tocVersion,
    });
    if (!res.ok) {
        statusRailText.value = ctx.formatFailure(res.failure);
        statusRailTone.value = "error";
        return;
    }
    await refreshTocOnly();
}

async function saveWorkSettings(): Promise<void> {
    if (isRemovedWork.value) return;
    settingsSaving.value = true;
    settingsStatus.value = "";
    const res = await ctx.api.updateWork(workId.value, {
        title: setTitle.value.trim(),
        subtitle: setSubtitle.value.trim(),
        synopsis: setSynopsis.value.trim(),
        aiDisclosure: setAi.value,
        serialStatus: setSerialStatus.value,
        visibility: setVisibility.value,
        commentsEnabled: setCommentsEnabled.value,
        tags: setTags.value.slice(0, NOVELS_LIMITS.workTagsMax),
        themeColor: setThemeColor.value.trim() || null,
    });
    settingsSaving.value = false;
    if (!res.ok) {
        settingsStatus.value = ctx.formatFailure(res.failure);
        return;
    }
    work.value = res.value;
    syncSettingsFromWork(res.value);
    settingsStatus.value = "作品设置已保存。";
}

async function onCoverFilePicked(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file || isRemovedWork.value) return;
    if (file.size > NOVELS_LIMITS.coverMaxBytes) {
        settingsStatus.value = "封面文件超过 2 MiB 上限。";
        return;
    }
    const prevPreview = coverPreviewDataUrl.value;
    // 使用 FileReader data: URL 预览，完全符合 img-src 'self' data: CSP（M1）
    const reader = new FileReader();
    reader.onload = () => {
        if (typeof reader.result === "string") coverPreviewDataUrl.value = reader.result;
    };
    reader.readAsDataURL(file);

    const res = await ctx.api.uploadCover(workId.value, file);
    if (!res.ok) {
        coverPreviewDataUrl.value = prevPreview;
        settingsStatus.value = ctx.formatFailure(res.failure);
        return;
    }
    settingsStatus.value = "封面已上传。";
    await refreshTocOnly();
}

async function removeCover(): Promise<void> {
    const res = await ctx.api.deleteCover(workId.value);
    if (res.ok) {
        coverPreviewDataUrl.value = null;
        settingsStatus.value = "封面已移除。";
        await refreshTocOnly();
    }
}

async function rotateUnlistedLink(): Promise<void> {
    const res = await ctx.api.rotateUnlistedToken(workId.value);
    if (!res.ok) {
        settingsStatus.value = ctx.formatFailure(res.failure);
        return;
    }
    settingsStatus.value = `分享链接已重置（v${String(res.value.unlistedTokenVersion)}），旧链接与旧票据已失效。`;
    await refreshTocOnly();
}

async function confirmDeleteWork(): Promise<void> {
    const res = await ctx.api.deleteWork(workId.value);
    if (res.ok) {
        deleteWorkOpen.value = false;
        await router.push("/studio");
    }
}

async function reloadHiddenComments(): Promise<void> {
    hiddenLoading.value = true;
    const res = await ctx.api.listHiddenComments(workId.value);
    hiddenLoading.value = false;
    if (res.ok) hiddenComments.value = [...res.value.items];
}

async function unhideComment(commentId: string): Promise<void> {
    const res = await ctx.api.unhideComment(commentId);
    if (res.ok) await reloadHiddenComments();
}

function onKeydown(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key === "\\") {
        event.preventDefault();
        treeCollapsed.value = !treeCollapsed.value;
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void flushDraftSave();
    }
}

function onBeforeUnload(event: BeforeUnloadEvent): void {
    if (dirty.value) {
        event.preventDefault();
    }
}

onBeforeRouteLeave(() => {
    if (dirty.value) {
        return window.confirm("当前章节有未保存的草稿，确定离开吗？");
    }
    return true;
});

watch(workId, () => {
    activeChapterId.value = null;
    void loadWorkAndToc();
});

onMounted(() => {
    window.addEventListener("keydown", onKeydown);
    window.addEventListener("beforeunload", onBeforeUnload);
    void loadWorkAndToc();
});

onBeforeUnmount(() => {
    if (activeDraftAbort) activeDraftAbort.abort();
    window.removeEventListener("keydown", onKeydown);
    window.removeEventListener("beforeunload", onBeforeUnload);
});
</script>

<template>
    <AppShell hide-chrome>
        <div class="studio-ws">
            <!-- 52px 三段等稳顶栏（390px 窄屏自动折双行，无横向溢出） -->
            <header class="studio-bar">
                <div class="studio-bar__left">
                    <RouterLink to="/studio" class="studio-bar__back">← {{ t("studio.title") }}</RouterLink>
                    <span class="studio-bar__title">{{ work?.title ?? "…" }}</span>
                    <Badge
                        v-if="work"
                        :tone="work.visibility === 'removed' ? 'danger' : work.visibility === 'public' ? 'success' : 'neutral'"
                        size="sm"
                    >
                        {{ t(`visibility.${work.visibility}` as const) }}
                    </Badge>
                </div>

                <div class="studio-bar__center">
                    <Tabs v-model="activeTab" :items="workspaceTabs" />
                </div>

                <div class="studio-bar__right">
                    <Button variant="subtle" size="sm" :disabled="isRemovedWork" data-studio-import-btn @click="importOpen = true">
                        {{ t("studio.importAction") }}
                    </Button>
                    <Button
                        v-if="work && work.visibility === 'public'"
                        variant="ghost"
                        size="sm"
                        @click="router.push(novelsPagePath.work(work.id))"
                    >
                        读者页
                    </Button>
                </div>
            </header>

            <!-- 常驻 40px 状态轨：承载保存状态、409 冲突恢复、422 批注拦截、下架只读提示（零位移） -->
            <div class="studio-status-rail" :data-tone="statusRailTone" data-studio-status-rail>
                <span v-if="isRemovedWork">{{ t("studio.removedNotice") }}</span>
                <span v-else>{{ statusRailText || "就绪" }}</span>
                <div v-if="conflictServerVersion !== null" class="studio-status-rail__actions">
                    <Button variant="subtle" size="sm" data-studio-load-remote @click="loadRemoteDraftAfterConflict">
                        {{ t("studio.loadRemoteDraft") }}
                    </Button>
                    <Button variant="primary" size="sm" data-studio-overwrite-remote @click="overwriteRemoteDraftAfterConflict">
                        {{ t("studio.overwriteRemoteDraft") }}
                    </Button>
                </div>
            </div>

            <p v-if="loading" class="studio-loading">{{ t("common.loading") }}</p>
            <EmptyState v-else-if="loadError || !work" :title="loadError || t('errors.not_found')" />

            <!-- 1. 写作视图（280px 左侧目录树 + 写作区） -->
            <div v-else-if="activeTab === 'write'" class="studio-write-layout" :class="{'studio-write-layout--collapsed': treeCollapsed}">
                <aside v-if="!treeCollapsed" class="studio-tree">
                    <div class="studio-tree__head">
                        <span>目录（{{ allChapters.length }}）</span>
                        <Button variant="ghost" size="sm" @click="treeCollapsed = true">收起</Button>
                    </div>
                    <div class="studio-tree__quick-add">
                        <Input v-model="newChapterTitle" placeholder="新章节标题…" size="sm" data-studio-quick-chapter-title />
                        <Button variant="secondary" size="sm" :disabled="isRemovedWork" data-studio-quick-chapter-add @click="createChapter">
                            +
                        </Button>
                    </div>
                    <ul class="studio-tree__list">
                        <li v-for="ch in allChapters" :key="ch.id">
                            <button
                                type="button"
                                class="studio-tree__item"
                                :class="{'studio-tree__item--active': activeChapterId === ch.id}"
                                @click="selectChapter(ch.id)"
                            >
                                <span class="studio-tree__item-title">{{ ch.title }}</span>
                                <Badge :tone="ch.status === 'published' ? 'success' : 'neutral'" size="sm">
                                    {{ t(`chapterStatus.${ch.status}` as const) }}
                                </Badge>
                            </button>
                        </li>
                    </ul>
                </aside>

                <section class="studio-editor">
                    <div v-if="treeCollapsed" class="studio-editor__unfold">
                        <Button variant="ghost" size="sm" @click="treeCollapsed = false">展开目录（Ctrl+\）</Button>
                    </div>

                    <EmptyState
                        v-if="!activeChapterId"
                        title="选择一个章节开始写作"
                        description="可在左侧新建章节，或点击顶栏批量导入 Markdown / TXT。"
                    />

                    <template v-else>
                        <div class="studio-editor__meta">
                            <Input
                                v-model="draftTitle"
                                placeholder="章节标题"
                                :disabled="isRemovedWork"
                                data-studio-draft-title
                                @update:model-value="markDirty"
                            />
                            <Select
                                v-model="draftKind"
                                :options="kindOptions"
                                :disabled="isRemovedWork"
                                @update:model-value="markDirty"
                            />
                            <Button variant="subtle" size="sm" @click="historyOpen = true">
                                {{ t("studio.history") }}
                            </Button>
                            <Button
                                variant="secondary"
                                size="sm"
                                :disabled="saving || isRemovedWork"
                                data-studio-save-draft
                                @click="flushDraftSave()"
                            >
                                {{ t("studio.saveDraft") }}
                            </Button>
                            <Button
                                v-if="chapterStatus === 'published'"
                                variant="subtle"
                                size="sm"
                                :disabled="isRemovedWork"
                                data-studio-unpublish
                                @click="unpublishCurrentChapter"
                            >
                                {{ t("studio.unpublish") }}
                            </Button>
                            <Button
                                variant="primary"
                                size="sm"
                                :disabled="publishing || isRemovedWork"
                                data-studio-publish
                                @click="publishCurrentChapter"
                            >
                                {{ t("studio.publish") }}
                            </Button>
                        </div>

                        <Textarea
                            v-model="draftContentMd"
                            :rows="18"
                            placeholder="使用 Markdown 或 NeuroBook 方言写作；<comment> / <inline-comment> 批注标签将在发布时自动剔除。"
                            :disabled="isRemovedWork"
                            data-studio-draft-body
                            @update:model-value="markDirty"
                        />

                        <label class="studio-note-field">
                            <span>{{ t("reader.authorNoteTitle") }}（选填，纯文本展示在章末）</span>
                            <Textarea
                                v-model="draftAuthorNote"
                                :rows="2"
                                :disabled="isRemovedWork"
                                @update:model-value="markDirty"
                            />
                        </label>
                    </template>
                </section>
            </div>

            <!-- 2. 目录总表（分卷/章节 CRUD 与调序，明确不含定时排期） -->
            <section v-else-if="activeTab === 'toc' && toc" class="studio-panel">
                <div class="toc-actions-row">
                    <div class="toc-add-box">
                        <Input v-model="newVolumeTitle" placeholder="新建分卷标题" size="sm" />
                        <Button variant="secondary" size="sm" :disabled="isRemovedWork" @click="createVolume">
                            {{ t("studio.addVolume") }}
                        </Button>
                    </div>
                    <div class="toc-add-box">
                        <Select v-model="newChapterVolumeId" :options="volumeSelectOptions" />
                        <Input v-model="newChapterTitle" placeholder="新建章节标题" size="sm" />
                        <Button variant="primary" size="sm" :disabled="isRemovedWork" @click="createChapter">
                            {{ t("studio.addChapter") }}
                        </Button>
                    </div>
                </div>

                <div class="toc-manage-group">
                    <h3>{{ t("work.ungroupedVolume") }}</h3>
                    <div v-for="(ch, idx) in ungroupedChapters" :key="ch.id" class="toc-manage-row">
                        <span class="toc-manage-row__title">{{ ch.title }}</span>
                        <Badge :tone="ch.status === 'published' ? 'success' : 'neutral'" size="sm">
                            {{ t(`chapterStatus.${ch.status}` as const) }}
                        </Badge>
                        <div class="toc-manage-row__ops">
                            <Button variant="ghost" size="sm" :disabled="idx === 0 || isRemovedWork" @click="moveChapterOrder(null, ungroupedChapters, idx, -1)">↑</Button>
                            <Button variant="ghost" size="sm" :disabled="idx === ungroupedChapters.length - 1 || isRemovedWork" @click="moveChapterOrder(null, ungroupedChapters, idx, 1)">↓</Button>
                            <Button variant="ghost" size="sm" @click="selectChapter(ch.id); activeTab = 'write'">编辑</Button>
                            <Button variant="danger" size="sm" :disabled="isRemovedWork" @click="requestDeleteChapter(ch.id, ch.title)">{{ t("common.delete") }}</Button>
                        </div>
                    </div>
                </div>

                <div v-for="vol in toc.volumes" :key="vol.id" class="toc-manage-group">
                    <div class="toc-manage-vol-head">
                        <h3>{{ vol.title }}</h3>
                        <Button variant="danger" size="sm" :disabled="isRemovedWork" @click="requestDeleteVolume(vol.id, vol.title)">删除分卷</Button>
                    </div>
                    <div v-for="(ch, idx) in chaptersForVolume(vol.id)" :key="ch.id" class="toc-manage-row">
                        <span class="toc-manage-row__title">{{ ch.title }}</span>
                        <Badge :tone="ch.status === 'published' ? 'success' : 'neutral'" size="sm">
                            {{ t(`chapterStatus.${ch.status}` as const) }}
                        </Badge>
                        <div class="toc-manage-row__ops">
                            <Button variant="ghost" size="sm" :disabled="idx === 0 || isRemovedWork" @click="moveChapterOrder(vol.id, chaptersForVolume(vol.id), idx, -1)">↑</Button>
                            <Button variant="ghost" size="sm" :disabled="idx === chaptersForVolume(vol.id).length - 1 || isRemovedWork" @click="moveChapterOrder(vol.id, chaptersForVolume(vol.id), idx, 1)">↓</Button>
                            <Button variant="ghost" size="sm" @click="selectChapter(ch.id); activeTab = 'write'">编辑</Button>
                            <Button variant="danger" size="sm" :disabled="isRemovedWork" @click="requestDeleteChapter(ch.id, ch.title)">{{ t("common.delete") }}</Button>
                        </div>
                    </div>
                </div>
            </section>

            <!-- 3. 作品设置（元信息、封面、unlisted 分享链接轮换、删除作品） -->
            <section v-else-if="activeTab === 'settings'" class="studio-panel studio-settings">
                <div class="settings-cover-row">
                    <WorkCover
                        :title="setTitle || work.title"
                        :author-name="work.author.displayName"
                        :cover-url="coverPreviewDataUrl ?? work.coverUrl"
                        :theme-color="setThemeColor || work.themeColor"
                        size="md"
                    />
                    <div class="settings-cover-ops">
                        <label class="settings-field-label">{{ t("studio.coverLabel") }}</label>
                        <input type="file" accept="image/png,image/jpeg,image/webp" :disabled="isRemovedWork" @change="onCoverFilePicked">
                        <Button v-if="work.hasCover" variant="subtle" size="sm" :disabled="isRemovedWork" @click="removeCover">
                            {{ t("studio.removeCover") }}
                        </Button>
                    </div>
                </div>

                <label class="settings-field">
                    <span>{{ t("studio.workTitleLabel") }}</span>
                    <Input v-model="setTitle" :disabled="isRemovedWork" />
                </label>
                <label class="settings-field">
                    <span>{{ t("studio.subtitleLabel") }}</span>
                    <Input v-model="setSubtitle" :disabled="isRemovedWork" />
                </label>
                <label class="settings-field">
                    <span>{{ t("studio.synopsisLabel") }}</span>
                    <Textarea v-model="setSynopsis" :rows="4" :disabled="isRemovedWork" />
                </label>
                <div class="settings-field">
                    <span>{{ t("studio.aiDisclosureLabel") }}</span>
                    <RadioGroup v-model="setAi" :options="aiOptions" variant="tile" :columns="2" :disabled="isRemovedWork" />
                </div>
                <div class="settings-row-2">
                    <label class="settings-field">
                        <span>{{ t("studio.serialStatusLabel") }}</span>
                        <Select v-model="setSerialStatus" :options="serialStatusOptions" :disabled="isRemovedWork" />
                    </label>
                    <label class="settings-field">
                        <span>{{ t("studio.visibilityLabel") }}</span>
                        <Select v-model="setVisibility" :options="visibilityOptions" :disabled="isRemovedWork" />
                    </label>
                </div>
                <div class="settings-field">
                    <span>{{ t("studio.tagsLabel") }}</span>
                    <TagInput v-model="setTags" :disabled="isRemovedWork" />
                </div>
                <label class="settings-field">
                    <span>{{ t("studio.themeColorLabel") }}</span>
                    <Input v-model="setThemeColor" placeholder="#4a6b5d" :disabled="isRemovedWork" />
                </label>
                <Checkbox v-model="setCommentsEnabled" :label="t('studio.commentsEnabledLabel')" :disabled="isRemovedWork" />

                <div v-if="work.visibility === 'unlisted' && fullUnlistedUrl" class="settings-unlisted">
                    <span class="settings-field-label">{{ t("studio.unlistedLinkLabel") }}</span>
                    <div class="settings-unlisted__row">
                        <code class="settings-unlisted__code">{{ fullUnlistedUrl }}</code>
                        <CopyButton :text="fullUnlistedUrl" />
                        <Button variant="subtle" size="sm" :disabled="isRemovedWork" @click="rotateUnlistedLink">
                            {{ t("studio.rotateLink") }}
                        </Button>
                    </div>
                </div>

                <div class="settings-footer">
                    <Button variant="primary" :disabled="settingsSaving || isRemovedWork" @click="saveWorkSettings">
                        {{ t("common.save") }}
                    </Button>
                    <Button variant="danger" :disabled="isRemovedWork" @click="deleteWorkOpen = true">
                        {{ t("studio.deleteWork") }}
                    </Button>
                    <span v-if="settingsStatus" class="settings-status">{{ settingsStatus }}</span>
                </div>
            </section>

            <!-- 4. 已隐藏评论清单（B1：支持刷新后取消隐藏） -->
            <section v-else-if="activeTab === 'hidden'" class="studio-panel">
                <p v-if="hiddenLoading">{{ t("common.loading") }}</p>
                <EmptyState v-else-if="hiddenComments.length === 0" :title="t('studio.noHiddenComments')" />
                <ul v-else class="hidden-list">
                    <li v-for="hc in hiddenComments" :key="hc.id" class="hidden-item">
                        <div class="hidden-item__head">
                            <span>{{ hc.author.displayName }} · {{ hc.chapterTitle ?? "作品评论" }}</span>
                            <Button variant="secondary" size="sm" @click="unhideComment(hc.id)">
                                {{ t("reader.unhide") }}
                            </Button>
                        </div>
                        <p class="hidden-item__body">{{ hc.body }}</p>
                    </li>
                </ul>
            </section>

            <ChapterHistoryDialog
                v-if="activeChapterId"
                v-model:open="historyOpen"
                :chapter-id="activeChapterId"
                :draft-version="draftVersion"
                :readonly-mode="isRemovedWork"
                @rolled-back="onChapterRolledBack"
            />

            <ImportDialog
                v-model:open="importOpen"
                :work-id="workId"
                :toc-version="toc?.tocVersion ?? 1"
                @committed="refreshTocOnly"
                @toc-conflict="refreshTocOnly"
            />

            <AlertDialog
                :open="deleteWorkOpen"
                tone="danger"
                :title="t('studio.deleteWork')"
                :description="t('studio.deleteWorkConfirm')"
                :confirm-label="t('studio.deleteWork')"
                @update:open="deleteWorkOpen = $event"
                @confirm="confirmDeleteWork"
            />

            <AlertDialog
                :open="pendingDeleteTarget !== null"
                tone="danger"
                :title="pendingDeleteTarget?.kind === 'volume' ? '删除分卷' : '删除章节'"
                :description="
                    pendingDeleteTarget?.kind === 'volume'
                        ? `确定删除分卷「${pendingDeleteTarget.title}」吗？分卷下的章节会保留并移至未分卷。`
                        : `确定删除章节「${pendingDeleteTarget?.title ?? ''}」吗？`
                "
                :confirm-label="pendingDeleteTarget?.kind === 'volume' ? '删除分卷' : '删除章节'"
                @update:open="(v) => { if (!v) pendingDeleteTarget = null; }"
                @confirm="confirmDeleteTarget"
            />
        </div>
    </AppShell>
</template>

<style scoped>
.studio-ws {
    min-height: 100vh;
    display: flex;
    flex-direction: column;
    background: var(--bg-main);
}

.studio-bar {
    min-height: 52px;
    padding: 6px 16px;
    border-bottom: var(--border-w) solid var(--border-color);
    background: var(--bg-panel);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
}

.studio-bar__left,
.studio-bar__right {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
}

.studio-bar__back {
    color: var(--text-secondary);
    text-decoration: none;
    font-size: var(--text-xs);
}

.studio-bar__title {
    font-weight: 600;
    color: var(--text-main);
    max-width: 240px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.studio-status-rail {
    min-height: 40px;
    padding: 6px 16px;
    border-bottom: var(--border-w) solid var(--border-color);
    background: var(--bg-surface, var(--bg-main));
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.studio-status-rail[data-tone="error"] {
    color: var(--color-danger);
}

.studio-status-rail[data-tone="warning"] {
    color: var(--accent-primary);
}

.studio-status-rail__actions {
    display: inline-flex;
    gap: 8px;
}

.studio-loading {
    padding: 24px;
    color: var(--text-secondary);
}

.studio-write-layout {
    flex: 1;
    display: grid;
    grid-template-columns: 280px minmax(0, 1fr);
    min-height: 0;
}

.studio-write-layout--collapsed {
    grid-template-columns: minmax(0, 1fr);
}

@media (max-width: 820px) {
    .studio-write-layout {
        grid-template-columns: minmax(0, 1fr);
    }
}

.studio-tree {
    border-right: var(--border-w) solid var(--border-color);
    background: var(--bg-sidebar, var(--bg-panel));
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.studio-tree__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-secondary);
}

.studio-tree__quick-add {
    display: flex;
    gap: 6px;
}

.studio-tree__list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.studio-tree__item {
    width: 100%;
    padding: 8px 10px;
    border: var(--border-w) solid transparent;
    border-radius: var(--radius-control);
    background: transparent;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    cursor: pointer;
    text-align: left;
    color: var(--text-main);
}

.studio-tree__item:hover,
.studio-tree__item--active {
    background: var(--bg-panel);
    border-color: var(--border-color);
}

.studio-tree__item-title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.studio-editor {
    padding: 16px 20px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
}

.studio-editor__meta {
    display: grid;
    grid-template-columns: minmax(220px, 1fr) 128px auto auto auto auto;
    align-items: center;
    gap: 8px;
}

@media (max-width: 900px) {
    .studio-editor__meta {
        display: flex;
        flex-wrap: wrap;
    }
}

.studio-note-field {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.studio-panel {
    max-width: 960px;
    width: 100%;
    margin: 0 auto;
    padding: 20px;
    display: flex;
    flex-direction: column;
    gap: 16px;
}

.toc-actions-row {
    display: flex;
    gap: 12px;
    flex-wrap: wrap;
    justify-content: space-between;
}

.toc-add-box {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}

.toc-manage-group {
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.toc-manage-group h3 {
    margin: 0;
    font-size: var(--text-sm);
}

.toc-manage-vol-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
}

.toc-manage-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding-top: 8px;
    border-top: var(--border-w) solid var(--border-color);
    flex-wrap: wrap;
}

.toc-manage-row__title {
    flex: 1;
    min-width: 140px;
}

.toc-manage-row__ops {
    display: flex;
    gap: 4px;
}

.settings-cover-row {
    display: flex;
    gap: 16px;
    align-items: flex-start;
    flex-wrap: wrap;
}

.settings-cover-ops {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.settings-field,
.settings-unlisted {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.settings-field-label {
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.settings-row-2 {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
}

.settings-unlisted__row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}

.settings-unlisted__code {
    padding: 6px 10px;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    font-family: var(--font-mono);
    overflow-wrap: anywhere;
}

.settings-footer {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
}

.settings-status {
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.hidden-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.hidden-item {
    padding: 12px;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.hidden-item__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.hidden-item__body {
    margin: 0;
    white-space: pre-wrap;
}
</style>
