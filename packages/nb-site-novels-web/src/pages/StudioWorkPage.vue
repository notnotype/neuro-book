<script setup lang="ts">
import {
    AlertDialog,
    Badge,
    Button,
    Collapsible,
    CopyButton,
    Drawer,
    ModalDialog,
    DropdownMenu,
    EmptyState,
    Field,
    IconButton,
    Input,
    Popover,
    RadioGroup,
    Select,
    Switch,
    TagInput,
    Textarea,
} from "@notnotype/nb-ui/components";
import type {BadgeTone, DropdownMenuItemData, RadioOption} from "@notnotype/nb-ui/components";
import {
    AI_DISCLOSURES,
    AUTHOR_VISIBILITIES,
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
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from "vue";
import {onBeforeRouteLeave, RouterLink, useRoute, useRouter} from "vue-router";
import {useAppContext} from "../app-context";
import ChapterHistoryDialog from "../components/ChapterHistoryDialog.vue";
import ImportDialog from "../components/ImportDialog.vue";
import type {StudioEditorStats} from "../components/studio/editor-model";
import StudioChapterTree from "../components/studio/StudioChapterTree.vue";
import StudioEditor from "../components/studio/StudioEditor.vue";
import StudioEditorTools from "../components/studio/StudioEditorTools.vue";
import StudioPaper from "../components/studio/StudioPaper.vue";
import StudioShellHeader from "../components/studio/StudioShellHeader.vue";
import StudioStatusRail from "../components/studio/StudioStatusRail.vue";
import {AUTOSAVE_MS, resolveRailState, showsLimitHint} from "../components/studio/studio-model";
import type {StudioHeaderAction, StudioTreeVolume, StudioView} from "../components/studio/studio-model";
import {useStudioLayout} from "../components/studio/use-studio-layout";
import WorkCover from "../components/WorkCover.vue";
import {useLogout} from "../layouts/account-actions";
import {generateIdempotencyKey} from "../http/idempotency";
import {useNovelsText} from "../text";

const ctx = useAppContext();
const t = useNovelsText();
const route = useRoute();
const router = useRouter();

const workId = computed(() => String(route.params.workId ?? ""));
const initialTab = route.query.tab === "toc" || route.query.tab === "settings" ? route.query.tab : "write";
const activeTab = ref<StudioView>(initialTab);
const treeCollapsed = ref(false);
/** 窄窗与手机上目录由左抽屉承载。 */
const drawerOpen = ref(false);
const pageRef = ref<HTMLElement | null>(null);
const {compact, drawerMode, tight: headerTight, keyboardLift} = useStudioLayout(pageRef);
const logout = useLogout();
const openVolumes = ref<Record<string, boolean>>({});

const work = ref<WorkDetail | null>(null);
const toc = ref<TocResponse | null>(null);
const loading = ref(true);
const errorMsg = ref("");

// 编辑器状态
const activeChapterId = ref<string | null>(null);
const draft = ref<ChapterDraftResponse | null>(null);
const editTitle = ref("");
const editKind = ref<ChapterKind>("chapter");
const editBody = ref("");
const editAuthorNote = ref("");
const editVolumeId = ref<string>("__none__");
const draftDirty = ref(false);
const saving = ref(false);
const draftLoading = ref(false);
const loadRemoteConfirmOpen = ref(false);
const publishIdempotencyKey = ref<string | null>(null);
const publishing = ref(false);
const saveStatus = ref("");
const lastSavedLabel = ref("");
const draftConflict = ref(false);
/** 发布被拒：正文里的 `<comment>` 标签没有闭合。编辑一下就清掉，状态轨上只提示，不再定位到行。 */
const malformedNotice = ref(false);
const draftConflictServerVersion = ref<number | null>(null);
const editorRef = ref<InstanceType<typeof StudioEditor> | null>(null);
const scrollerRef = ref<HTMLElement | null>(null);
const editorStats = ref<StudioEditorStats>({wordCount: 0, codePointCount: 0, commentCount: 0, overLimit: false, unwritable: false});
/** 编辑器报告的一句提示（图片被拦），在状态轨右侧槽位停几秒。 */
const editorNotice = ref("");
/** 保存并切章期间：编辑器只读，免得在保存与加载之间又敲进新字。 */
const switching = ref(false);

// 目录冲突 / 操作状态
const tocConflict = ref(false);
const tocStatus = ref("");
const newChapterDialogOpen = ref(false);
const newChapterTitle = ref("");
const newChapterVolumeId = ref<string>("__none__");
const newVolumeDialogOpen = ref(false);
const newVolumeTitle = ref("");
const renameVolumeTarget = ref<{id: string; title: string} | null>(null);
const renameVolumeTitle = ref("");
const deleteVolumeTarget = ref<{id: string; title: string} | null>(null);
const deleteVolumeConfirmOpen = ref(false);
const deleteChapterTarget = ref<TocChapterItem | null>(null);
const deleteChapterConfirmOpen = ref(false);
const tocMutating = ref(false);
const coverDeleteConfirmOpen = ref(false);
const rotateShareConfirmOpen = ref(false);

// 发布 / 撤回 / 历史 / 导入 Dialog
const publishDialogOpen = ref(false);
const publishNote = ref("");
const unpublishConfirmOpen = ref(false);
const historyOpen = ref(false);
const importOpen = ref(false);

// 已隐藏评论抽屉（恢复作者 unhideComment 入口）
const hiddenComments = ref<HiddenCommentItem[]>([]);
const hiddenCommentsLoading = ref(false);
const hiddenCommentsError = ref("");
const unhidingCommentId = ref<string | null>(null);
// 作品设置状态
const setTitle = ref("");
const setSubtitle = ref("");
const setSynopsis = ref("");
const setAi = ref<AiDisclosure>("human");
const setSerial = ref<SerialStatus>("ongoing");
const setVisibility = ref<AuthorVisibility>("draft");
const setCommentsEnabled = ref(true);
const setTags = ref<string[]>([]);
const setThemeColor = ref("");
const settingsDirty = ref(false);
const settingsSaving = ref(false);
const settingsStatus = ref("");
const settingsError = ref("");
const removedDetailOpen = ref(false);
const deleteWorkConfirmOpen = ref(false);

// 封面上传
const coverFileRef = ref<HTMLInputElement | null>(null);
const coverUploading = ref(false);
const coverPreviewUrl = ref<string | null>(null);

// 草稿串行保存队列（I6）+ 加载竞态序号
let autoSaveTimer: ReturnType<typeof setTimeout> | null = null;
let editorNoticeTimer: ReturnType<typeof setTimeout> | null = null;
/**
 * 为真期间，编辑器交出的文字一律丢弃。切章时旧编辑器卸载会把还没交出的改动补交一次（`StudioEditor` 的卸载写出），
 * 此刻页面状态已经是新章的：不丢弃它就会把上一章的文字写进新章。正常路径下切章前已经 `flush`，这里只兜底。
 */
let retargeting = false;
let draftEditSeq = 0;
let draftLoadSeq = 0;
let draftLoadController: AbortController | null = null;
let saveDrainPromise: Promise<void> | null = null;
let activeController: AbortController | null = null;

const hasUnsavedChanges = computed(() => draftDirty.value || settingsDirty.value);
const isRemovedWork = computed(() => work.value?.visibility === "removed");

const volumeSelectOptions = computed(() => [
    {value: "__none__", label: t("work.ungroupedVolume")},
    ...(toc.value?.volumes ?? []).map((v) => ({value: v.id, label: v.title})),
]);

const aiOptions = computed(() =>
    AI_DISCLOSURES.map((a) => ({value: a, label: t(`aiDisclosure.${a}` as const)})),
);

const serialOptions = computed(() =>
    SERIAL_STATUSES.map((s) => ({value: s, label: t(`serialStatus.${s}` as const)})),
);

const visibilityOptions = computed<RadioOption[]>(() => [
    {
        value: "public",
        label: t("visibility.public"),
        description: "进入公开书库，所有读者可读",
    },
    {
        value: "unlisted",
        label: t("visibility.unlisted"),
        description: "仅凭带密钥分享链接访问",
    },
    {
        value: "draft",
        label: t("visibility.draft"),
        description: "仅作者本人可见",
    },
]);

interface TocVolumeGroup {
    readonly key: string;
    readonly id: string | null;
    readonly title: string;
    readonly chapters: readonly TocChapterItem[];
}

const volumeGroups = computed<TocVolumeGroup[]>(() => {
    const groups: TocVolumeGroup[] = [];
    const ungrouped = (toc.value?.chapters ?? []).filter((c) => c.volumeId === null);
    if (ungrouped.length > 0 || (toc.value?.volumes.length ?? 0) === 0) {
        groups.push({
            key: "__unvol",
            id: null,
            title: t("work.ungroupedVolume"),
            chapters: ungrouped,
        });
    }
    for (const v of toc.value?.volumes ?? []) {
        groups.push({
            key: v.id,
            id: v.id,
            title: v.title,
            chapters: (toc.value?.chapters ?? []).filter((c) => c.volumeId === v.id),
        });
    }
    return groups;
});

const unpublishedCount = computed(
    () => (toc.value?.chapters ?? []).filter((c) => c.status !== "published").length,
);

const allVolumesExpanded = computed(
    () => volumeGroups.value.length > 0 && volumeGroups.value.every((g) => openVolumes.value[g.key] !== false),
);

const activeChapterMeta = computed<TocChapterItem | null>(
    () => (toc.value?.chapters ?? []).find((c) => c.id === activeChapterId.value) ?? null,
);

const activeVolumeTitle = computed(() => {
    const volId = activeChapterMeta.value?.volumeId ?? null;
    if (!volId) return t("work.ungroupedVolume");
    return toc.value?.volumes.find((v) => v.id === volId)?.title ?? t("work.ungroupedVolume");
});

const shareUrl = computed(() => {
    if (!work.value?.unlistedSharePath) return "";
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    return `${origin}${work.value.unlistedSharePath}`;
});

const editorMoreItems = computed<DropdownMenuItemData[]>(() => {
    const items: DropdownMenuItemData[] = [];
    if (activeChapterMeta.value && work.value) {
        items.push({
            id: "preview",
            label: t("studio.shell.previewChapter"),
            iconClass: "i-lucide-external-link",
            disabled: activeChapterMeta.value.status !== "published",
        });
    }
    if (draft.value?.status === "published") {
        items.push({
            id: "unpublish",
            label: t("studio.unpublish"),
            iconClass: "i-lucide-eye-off",
            disabled: isRemovedWork.value,
        });
    }
    if (activeChapterMeta.value) {
        items.push({
            id: "delete",
            label: t("studio.shell.deleteChapter"),
            iconClass: "i-lucide-trash-2",
            tone: "danger",
            disabled: isRemovedWork.value,
        });
    }
    return items;
});

function onEditorMoreSelect(id: string): void {
    if (id === "preview" && work.value && activeChapterId.value) {
        void router.push(novelsPagePath.chapter(work.value.id, activeChapterId.value));
    } else if (id === "unpublish") {
        unpublishConfirmOpen.value = true;
    } else if (id === "delete" && activeChapterMeta.value) {
        deleteChapterTarget.value = activeChapterMeta.value;
        deleteChapterConfirmOpen.value = true;
    }
}
// ---- 写作视图外壳：状态轨、顶栏动作与目录的派生状态 ----

/** 编辑器只读：作品下架，或章节正在加载与切换（此时的输入没有地方落）。 */
const editorReadonly = computed(() => isRemovedWork.value || draftLoading.value || switching.value);
/** 工具条的只读提示讲“作品已下架”，所以只在真下架时给它只读。 */
const toolsReadonly = computed(() => isRemovedWork.value);

const railState = computed(() =>
    resolveRailState({
        readonly: isRemovedWork.value,
        conflict: draftConflict.value,
        unwritable: editorStats.value.unwritable,
        failed: Boolean(saveStatus.value) || Boolean(tocStatus.value) || malformedNotice.value,
        saving: saving.value,
        dirty: draftDirty.value,
    }),
);

const railMessage = computed(() => (malformedNotice.value ? t("studio.rail.malformed") : saveStatus.value || tocStatus.value));
const railRetryable = computed(() => !malformedNotice.value && Boolean(saveStatus.value) && draft.value !== null && !draftConflict.value);

const railStatusText = computed(() => {
    const d = draft.value;
    if (!d) return "";
    if (d.status !== "published") return t("studio.rail.draft", {version: d.draftVersion});
    const pending = draftDirty.value || (activeChapterMeta.value ? hasPendingUpdate(activeChapterMeta.value) : false);
    return t(pending ? "studio.rail.pending" : "studio.rail.published", {version: d.draftVersion});
});

const overLimit = computed(() => editorStats.value.overLimit);
const showLimit = computed(() => showsLimitHint(editorStats.value.codePointCount));

/** 保存与发布共同的禁用原因（只读、写不出、超限）；没有则空串，用于按钮提示。 */
const disabledHint = computed(() => {
    if (isRemovedWork.value) return t("studio.rail.readonlyReason");
    if (editorStats.value.unwritable) return t("studio.rail.unwritableHint");
    if (overLimit.value) return t("studio.rail.overLimitHint");
    return "";
});

const saveDisabled = computed(
    () =>
        !activeChapterId.value ||
        draftLoading.value ||
        saving.value ||
        draftConflict.value ||
        isRemovedWork.value ||
        editorStats.value.unwritable ||
        overLimit.value,
);
const publishDisabled = computed(
    () =>
        !activeChapterId.value ||
        draftLoading.value ||
        saving.value ||
        publishing.value ||
        draftConflict.value ||
        malformedNotice.value ||
        isRemovedWork.value ||
        editorStats.value.unwritable ||
        overLimit.value,
);

const treeVolumes = computed<StudioTreeVolume[]>(() => volumeGroups.value);
/** 目录收起的专注态：稿面与状态轨同步加宽，仅桌面。 */
const focusMode = computed(() => treeCollapsed.value && !drawerMode.value);
const toolsEditor = computed(() => editorRef.value?.editor ?? null);
/** 软键盘盖住稿面底部的高度加一小段呼吸；手机以外工具条在稿面上方，不占。 */
const toolsBottomReserve = computed(() => (compact.value ? 12 + keyboardLift.value : 0));
const paperScrollStyle = computed(() => {
    const lift = keyboardLift.value;
    if (lift <= 0) return undefined;
    return {paddingBottom: `${lift + 72}px`, scrollPaddingBottom: `${lift + 72}px`};
});
const dockStyle = computed(() => (keyboardLift.value > 0 ? {transform: `translateY(-${keyboardLift.value}px)`} : undefined));

/** 目录总表与作品设置视图顶栏右侧的动作。 */
const headerViewActions = computed<StudioHeaderAction[]>(() => {
    if (activeTab.value === "toc") {
        return [
            {id: "new-chapter", label: t("studio.addChapter"), iconClass: "i-lucide-plus", variant: "primary", disabled: isRemovedWork.value, attr: "data-studio-new-chapter"},
            {id: "new-volume", label: t("studio.addVolume"), iconClass: "i-lucide-folder-plus", variant: "secondary", disabled: isRemovedWork.value, attr: "data-studio-new-volume"},
            {id: "import", label: t("studio.importAction"), iconClass: "i-lucide-upload", variant: "secondary", disabled: isRemovedWork.value, attr: "data-studio-open-import"},
        ];
    }
    if (activeTab.value === "settings") {
        return [
            {id: "save-settings", label: settingsSaving.value ? t("common.saving") : t("studio.shell.saveSettings"), variant: "primary", disabled: !settingsDirty.value || settingsSaving.value || isRemovedWork.value, attr: "data-studio-save-settings"},
            {id: "discard-settings", label: t("studio.shell.discardSettings"), variant: "ghost", disabled: !settingsDirty.value || settingsSaving.value},
        ];
    }
    return [];
});

function onViewAction(id: string): void {
    if (id === "new-chapter") openCreateChapter(null);
    else if (id === "new-volume") newVolumeDialogOpen.value = true;
    else if (id === "import") importOpen.value = true;
    else if (id === "save-settings") void saveWorkSettings();
    else if (id === "discard-settings") discardSettings();
}

function onAccount(id: "me" | "logout"): void {
    if (id === "me") void router.push("/me");
    else void logout();
}

/** 状态轨“载入远端草稿”确认后：重读草稿，并让编辑器整篇换成它（文字与编辑器上一次交出的相同时 `modelValue` 的监听不会触发）。 */
async function confirmLoadRemote(): Promise<void> {
    loadRemoteConfirmOpen.value = false;
    const id = activeChapterId.value;
    if (!id) return;
    if (await loadChapterDraft(id)) {
        await nextTick();
        editorRef.value?.reload(editBody.value);
    }
}

/** 状态轨“重试”：保存失败重试保存；加载失败（页面里的草稿不是当前章）重新加载。 */
function retryFromRail(): void {
    const id = activeChapterId.value;
    if (!id) return;
    if (draft.value === null || draft.value.chapterId !== id) void loadChapterDraft(id);
    else void saveDraft(false);
}

function dismissRail(): void {
    saveStatus.value = "";
    tocStatus.value = "";
    malformedNotice.value = false;
}

function formatWordCount(count: number): string {
    if (count >= 10_000) return `${(count / 10_000).toFixed(1)} 万字`;
    return `${count.toLocaleString("zh-CN")} 字`;
}

function formatShortTime(iso: string | null | undefined): string {
    if (!iso) return "";
    return iso.slice(5, 16).replace("T", " ");
}

function nowTimeLabel(): string {
    const d = new Date();
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${hh}:${mm}`;
}

function hasPendingUpdate(ch: TocChapterItem): boolean {
    return ch.status === "published" && ch.latestRevisionId !== null && ch.publishedRevisionId !== ch.latestRevisionId;
}

function chapterStatusBadge(ch: TocChapterItem): {tone: BadgeTone; label: string; dot: boolean} {
    if (ch.status !== "published") return {tone: "neutral", label: "未发布", dot: false};
    if (hasPendingUpdate(ch)) return {tone: "warning", label: "待更新", dot: true};
    return {tone: "success", label: "已发布", dot: true};
}

function visibilityTone(v: AuthorVisibility | "removed"): BadgeTone {
    if (v === "public") return "success";
    if (v === "unlisted") return "warning";
    if (v === "removed") return "danger";
    return "neutral";
}

function setVolumeOpen(key: string, open: boolean): void {
    openVolumes.value = {...openVolumes.value, [key]: open};
}

function toggleAllVolumes(): void {
    const target = !allVolumesExpanded.value;
    const next: Record<string, boolean> = {};
    for (const g of volumeGroups.value) next[g.key] = target;
    openVolumes.value = next;
}

/**
 * 切换视图。离开写作视图会卸载编辑器：写不出 Markdown 的正文卸载时交不出来，所以先确认编辑器的内容已交给页面，
 * 交不出（写不出）就留在写作视图，由状态轨提示。
 */
async function goView(v: StudioView): Promise<void> {
    drawerOpen.value = false;
    if (v === activeTab.value) return;
    if (activeTab.value === "write" && !(await flushEditor())) return;
    activeTab.value = v;
    if (v === "settings" && work.value) {
        void loadHiddenComments();
    }
}
function syncSettingsFromWork(w: WorkDetail): void {
    setTitle.value = w.title;
    setSubtitle.value = w.subtitle ?? "";
    setSynopsis.value = w.synopsis ?? "";
    setAi.value = w.aiDisclosure;
    setSerial.value = w.serialStatus;
    setVisibility.value = w.visibility === "removed" ? "draft" : w.visibility;
    setCommentsEnabled.value = w.commentsEnabled;
    setTags.value = [...w.tags];
    setThemeColor.value = w.themeColor ?? "";
    settingsDirty.value = false;
    settingsStatus.value = "";
    settingsError.value = "";
}

function markSettingsDirty(): void {
    settingsDirty.value = true;
    settingsStatus.value = "";
    settingsError.value = "";
}

function discardSettings(): void {
    if (work.value) syncSettingsFromWork(work.value);
}

async function loadHiddenComments(): Promise<void> {
    if (!work.value) return;
    hiddenCommentsLoading.value = true;
    hiddenCommentsError.value = "";
    const res = await ctx.api.listHiddenComments(work.value.id);
    hiddenCommentsLoading.value = false;
    if (!res.ok) {
        hiddenCommentsError.value = ctx.formatFailure(res.failure);
        return;
    }
    hiddenComments.value = [...res.value.items];
}

async function unhideCommentItem(commentId: string): Promise<void> {
    if (unhidingCommentId.value) return;
    unhidingCommentId.value = commentId;
    hiddenCommentsError.value = "";
    const res = await ctx.api.unhideComment(commentId);
    unhidingCommentId.value = null;
    if (!res.ok) {
        hiddenCommentsError.value = ctx.formatFailure(res.failure);
        return;
    }
    hiddenComments.value = hiddenComments.value.filter((c) => c.id !== commentId);
    settingsStatus.value = "评论已恢复显示";
}

/** 仅刷新目录元数据与作品概要，不覆盖本地未保存草稿或设置表单（Blocker #2）。 */
async function refreshTocOnly(preserveChapterId?: string | null): Promise<void> {
    if (!workId.value) return;
    const [wRes, tRes] = await Promise.all([
        ctx.api.getWork(workId.value),
        ctx.api.getWorkToc(workId.value, true),
    ]);
    if (wRes.ok) {
        work.value = wRes.value;
        if (!settingsDirty.value) {
            syncSettingsFromWork(wRes.value);
        }
    }
    if (!tRes.ok) {
        tocStatus.value = ctx.formatFailure(tRes.failure);
        return;
    }
    toc.value = tRes.value;
    tocConflict.value = false;
    const nextTarget =
        preserveChapterId && tRes.value.chapters.some((c) => c.id === preserveChapterId)
            ? preserveChapterId
            : activeChapterId.value && tRes.value.chapters.some((c) => c.id === activeChapterId.value)
                ? activeChapterId.value
                : tRes.value.chapters[0]?.id ?? null;
    if (!nextTarget) {
        activeChapterId.value = null;
        draft.value = null;
        draftDirty.value = false;
    } else if (nextTarget !== activeChapterId.value || draft.value === null) {
        await loadChapterDraft(nextTarget);
    }
}

async function loadWorkAndToc(preserveChapterId?: string | null, forceReloadDraft = false): Promise<void> {
    if (activeController) activeController.abort();
    const ac = new AbortController();
    activeController = ac;
    // 仅首次无数据时显示整页加载，避免目录变更/发布整页闪白（Important #12）
    if (!work.value) {
        loading.value = true;
    }
    errorMsg.value = "";
    tocConflict.value = false;

    const [wRes, tRes] = await Promise.all([
        ctx.api.getWork(workId.value, ac.signal),
        ctx.api.getWorkToc(workId.value, true, ac.signal),
    ]);
    if (ac.signal.aborted) return;
    loading.value = false;
    if (!wRes.ok) {
        if (wRes.failure.kind === "aborted") return;
        errorMsg.value = ctx.formatFailure(wRes.failure);
        return;
    }
    work.value = wRes.value;
    if (!settingsDirty.value || forceReloadDraft) {
        syncSettingsFromWork(wRes.value);
    }
    if (tRes.ok) {
        toc.value = tRes.value;
        const targetId =
            preserveChapterId && tRes.value.chapters.some((c) => c.id === preserveChapterId)
                ? preserveChapterId
                : activeChapterId.value && tRes.value.chapters.some((c) => c.id === activeChapterId.value)
                    ? activeChapterId.value
                    : tRes.value.chapters[0]?.id ?? null;
        if (targetId) {
            if (forceReloadDraft || targetId !== activeChapterId.value || draft.value === null || !draftDirty.value) {
                await loadChapterDraft(targetId);
            }
        } else {
            activeChapterId.value = null;
            draft.value = null;
            draftDirty.value = false;
        }
    }
    if (activeTab.value === "settings") {
        void loadHiddenComments();
    }
}

async function loadChapterDraft(chapterId: string): Promise<boolean> {
    if (autoSaveTimer) {
        clearTimeout(autoSaveTimer);
        autoSaveTimer = null;
    }
    if (draftLoadController) draftLoadController.abort();
    const ac = new AbortController();
    draftLoadController = ac;
    const loadSeq = ++draftLoadSeq;

    activeChapterId.value = chapterId;
    draftLoading.value = true;
    draftConflict.value = false;
    malformedNotice.value = false;
    saveStatus.value = "";
    const res = await ctx.api.getChapterDraft(chapterId, ac.signal);
    if (ac.signal.aborted || loadSeq !== draftLoadSeq) return false;
    draftLoading.value = false;
    if (!res.ok) {
        if (res.failure.kind === "aborted") return false;
        // 载入失败时稿面还是原来那章的内容：`activeChapterId` 要回到稿面的主人，不能指着没载入的章（之后保存会把稿面的字写给它）。
        // 不取调用时的 `activeChapterId`：连点换章时它可能是上一次还在途中、已被中止的那章。
        if (draft.value !== null) activeChapterId.value = draft.value.chapterId;
        saveStatus.value = ctx.formatFailure(res.failure);
        return false;
    }
    // 换了章：编辑器按章重建（`:key`），旧编辑器卸载时的补交写出要拦下，见 `retargeting`。
    const movesChapter = draft.value !== null && draft.value.chapterId !== res.value.chapterId;
    if (movesChapter) retargeting = true;
    draft.value = res.value;
    editTitle.value = res.value.title;
    editKind.value = res.value.kind;
    editBody.value = res.value.contentMd;
    editAuthorNote.value = res.value.authorNote;
    editVolumeId.value = res.value.volumeId ?? "__none__";
    draftDirty.value = false;
    draftEditSeq += 1;
    lastSavedLabel.value = formatShortTime(res.value.updatedAt);
    if (movesChapter) {
        await nextTick();
        retargeting = false;
    }
    return true;
}

/**
 * 让编辑器把还没交出的正文交给页面：切章、发布、离开页面与保存之前都要先过这一关，才能信任 `editBody`。
 * 组字中等输入法结束再交一次；交不出（`unwritable`：正文写不出 Markdown）返回假，调用方留在原处，状态轨已经提示。
 */
async function flushEditor(): Promise<boolean> {
    const editor = editorRef.value;
    if (!editor) return true;
    let result = editor.flush();
    if (result === "composing") {
        await editor.settled();
        result = editorRef.value?.flush() ?? "flushed";
    }
    return result === "flushed";
}

/** 把编辑器里的字交给页面，再把有改动的草稿存下来。返回假：留在原处，不得往下走。 */
async function commitPendingEdits(): Promise<boolean> {
    if (!(await flushEditor())) return false;
    if (draftDirty.value && activeChapterId.value && !isRemovedWork.value) return saveDraft(false);
    return true;
}

async function selectChapter(ch: TocChapterItem): Promise<void> {
    drawerOpen.value = false;
    if (activeTab.value !== "write") {
        // 从别的视图点进来：编辑器不在，没有要交的字。
        activeTab.value = "write";
    }
    if (activeChapterId.value === ch.id && draft.value !== null) {
        return;
    }
    // 先只读再交稿：交稿与保存之间不能再敲进新字。
    switching.value = true;
    try {
        // 交不出或保存失败（含 409 冲突）时留在原章节，禁止静默丢稿
        if (!(await commitPendingEdits())) return;
        await loadChapterDraft(ch.id);
    } finally {
        switching.value = false;
    }
}

/** 编辑器交出的新正文。载入与换章期间交出的是上一份的补交，页面状态已经是别章的，丢弃。 */
function onBodyUpdate(text: string): void {
    if (draftLoading.value || retargeting || !draft.value) return;
    editBody.value = text;
    markDraftDirty();
}

function onKindUpdate(value: ChapterKind): void {
    editKind.value = value;
    markDraftDirty();
}

function onTitleUpdate(value: string): void {
    editTitle.value = value;
    markDraftDirty();
}

function onAuthorNoteUpdate(value: string): void {
    editAuthorNote.value = value;
    markDraftDirty();
}

function onEditorStats(stats: StudioEditorStats): void {
    editorStats.value = stats;
}

function onEditorNotice(message: string): void {
    editorNotice.value = message;
    if (editorNoticeTimer) clearTimeout(editorNoticeTimer);
    editorNoticeTimer = setTimeout(() => {
        editorNotice.value = "";
        editorNoticeTimer = null;
    }, 5000);
}

function markDraftDirty(): void {
    draftDirty.value = true;
    draftEditSeq += 1;
    malformedNotice.value = false;
    if (autoSaveTimer) clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(() => {
        void saveDraft(false);
    }, AUTOSAVE_MS);
}

async function runSingleSave(force: boolean): Promise<boolean> {
    if (!draft.value || !activeChapterId.value || draftLoading.value) return false;
    // 底线：写入目标只能是稿面的主人。`activeChapterId` 与稿面错位（别的路径漏回退）时宁可不存，也不把一章的字写给另一章。
    if (draft.value.chapterId !== activeChapterId.value) return false;
    if (isRemovedWork.value) return false;
    if (draftConflict.value && !force) return false;
    const mySeq = draftEditSeq;
    const chapterIdAtStart = draft.value.chapterId;
    saving.value = true;
    saveStatus.value = "";

    let expectedVersion = draft.value.draftVersion;
    if (force) {
        if (draftConflictServerVersion.value !== null) {
            expectedVersion = draftConflictServerVersion.value;
        } else {
            const latest = await ctx.api.getChapterDraft(chapterIdAtStart);
            if (latest.ok) {
                expectedVersion = latest.value.draftVersion;
            }
        }
    }

    const res = await ctx.api.saveChapterDraft(chapterIdAtStart, {
        expectedDraftVersion: expectedVersion,
        title: editTitle.value.trim() || "未命名章节",
        kind: editKind.value,
        contentMd: editBody.value,
        authorNote: editAuthorNote.value.trim(),
    });

    saving.value = false;
    if (!res.ok) {
        if (res.failure.kind === "code" && res.failure.code === "draft_conflict") {
            draftConflict.value = true;
            const detailVer =
                typeof res.failure.details?.draftVersion === "number"
                    ? res.failure.details.draftVersion
                    : typeof res.failure.details?.serverVersion === "number"
                        ? res.failure.details.serverVersion
                        : null;
            draftConflictServerVersion.value = detailVer;
            saveStatus.value = t("studio.draftConflict", {serverVersion: detailVer ?? draft.value.draftVersion});
            return false;
        }
        saveStatus.value = ctx.formatFailure(res.failure);
        return false;
    }

    if (activeChapterId.value === chapterIdAtStart) {
        draft.value = res.value;
        draftConflict.value = false;
        draftConflictServerVersion.value = null;
        lastSavedLabel.value = nowTimeLabel();
        if (draftEditSeq === mySeq) {
            draftDirty.value = false;
        }
        saveStatus.value = "";
    }
    return true;
}

async function saveDraft(force = false): Promise<boolean> {
    if (autoSaveTimer) {
        clearTimeout(autoSaveTimer);
        autoSaveTimer = null;
    }
    // 编辑器里最后一小段还没交出：先交，`editBody` 才是最新的（组字中会等输入法结束）。
    if (!(await flushEditor())) return false;
    // 超过字数上限（输出 26c）：服务端也会拒收，这里不发请求，状态轨已经给出超限提示。自动保存、快捷键、重试与发布前的隐式保存都走这里。
    if (editorStats.value.overLimit) return false;
    if (saveDrainPromise) {
        await saveDrainPromise;
        if (!draftDirty.value && !force) return true;
    }
    let lastOk = true;
    const drain = (async () => {
        let useForce = force;
        do {
            lastOk = await runSingleSave(useForce);
            useForce = false;
        } while (lastOk && draftDirty.value);
    })();
    saveDrainPromise = drain;
    try {
        await drain;
    } finally {
        if (saveDrainPromise === drain) saveDrainPromise = null;
    }
    return lastOk;
}

function openPublishDialog(): void {
    publishIdempotencyKey.value = generateIdempotencyKey();
    publishDialogOpen.value = true;
}

async function submitPublish(): Promise<void> {
    if (!draft.value || !activeChapterId.value || publishing.value || draftLoading.value) return;
    if (!(await commitPendingEdits())) {
        publishDialogOpen.value = false;
        return;
    }
    publishing.value = true;
    malformedNotice.value = false;
    saveStatus.value = "";
    const idemKey = publishIdempotencyKey.value ?? generateIdempotencyKey();
    publishIdempotencyKey.value = idemKey;

    const res = await ctx.api.publishChapter(activeChapterId.value, {
        expectedDraftVersion: draft.value.draftVersion,
        changeNote: publishNote.value.trim() || undefined,
        idempotencyKey: idemKey,
    });
    publishing.value = false;
    publishDialogOpen.value = false;

    if (!res.ok) {
        if (res.failure.kind === "code" && res.failure.code === "malformed_comment_tag") {
            malformedNotice.value = true;
            publishIdempotencyKey.value = null;
            return;
        }
        if (res.failure.kind === "code" && res.failure.code === "draft_conflict") {
            draftConflict.value = true;
            const detailVer =
                typeof res.failure.details?.draftVersion === "number"
                    ? res.failure.details.draftVersion
                    : typeof res.failure.details?.serverVersion === "number"
                        ? res.failure.details.serverVersion
                        : null;
            draftConflictServerVersion.value = detailVer;
            saveStatus.value = t("studio.draftConflict", {serverVersion: detailVer ?? draft.value.draftVersion});
            publishIdempotencyKey.value = null;
            return;
        }
        saveStatus.value = ctx.formatFailure(res.failure);
        return;
    }
    publishIdempotencyKey.value = null;
    publishNote.value = "";
    saveStatus.value = "";
    lastSavedLabel.value = nowTimeLabel();
    await loadWorkAndToc(activeChapterId.value, true);
}

/** 下面几个 `confirm*` 都是 `AlertDialog` 的 `run`：结果在确认框里等，成功回 `null`（框关），失败回给人看的一句、框留着可以再试。 */
async function confirmUnpublish(): Promise<string | null> {
    if (!activeChapterId.value) return null;
    const res = await ctx.api.unpublishChapter(activeChapterId.value);
    if (!res.ok) return ctx.formatFailure(res.failure);
    await refreshTocOnly(activeChapterId.value);
    if (draft.value) {
        draft.value = {...draft.value, status: "draft", publishedRevisionId: null};
    }
    return null;
}

function openCreateChapter(volumeId: string | null = null): void {
    newChapterTitle.value = "";
    newChapterVolumeId.value = volumeId ?? "__none__";
    newChapterDialogOpen.value = true;
}

async function submitCreateChapter(): Promise<void> {
    if (!work.value || !toc.value || tocMutating.value) return;
    if (!(await commitPendingEdits())) return;
    tocMutating.value = true;
    const title = newChapterTitle.value.trim() || "未命名章节";
    const res = await ctx.api.createChapter(work.value.id, {
        title,
        volumeId: newChapterVolumeId.value === "__none__" ? null : newChapterVolumeId.value,
        kind: "chapter",
    });
    tocMutating.value = false;
    if (!res.ok) {
        tocStatus.value = ctx.formatFailure(res.failure);
        return;
    }
    newChapterDialogOpen.value = false;
    activeTab.value = "write";
    await refreshTocOnly(res.value.id);
}

async function submitCreateVolume(): Promise<void> {
    if (!work.value || !toc.value || newVolumeTitle.value.trim() === "" || tocMutating.value) return;
    tocMutating.value = true;
    const res = await ctx.api.createVolume(work.value.id, {
        title: newVolumeTitle.value.trim(),
        expectedTocVersion: toc.value.tocVersion,
    });
    tocMutating.value = false;
    if (!res.ok) {
        if (res.failure.kind === "code" && res.failure.code === "toc_conflict") {
            tocConflict.value = true;
            newVolumeDialogOpen.value = false;
            return;
        }
        tocStatus.value = ctx.formatFailure(res.failure);
        return;
    }
    newVolumeTitle.value = "";
    newVolumeDialogOpen.value = false;
    await refreshTocOnly(activeChapterId.value);
}

async function submitRenameVolume(): Promise<void> {
    if (!renameVolumeTarget.value || renameVolumeTitle.value.trim() === "" || tocMutating.value) return;
    tocMutating.value = true;
    const res = await ctx.api.updateVolume(renameVolumeTarget.value.id, {title: renameVolumeTitle.value.trim()});
    tocMutating.value = false;
    if (!res.ok) {
        tocStatus.value = ctx.formatFailure(res.failure);
        return;
    }
    renameVolumeTarget.value = null;
    await refreshTocOnly(activeChapterId.value);
}

async function confirmDeleteVolume(): Promise<string | null> {
    const target = deleteVolumeTarget.value;
    if (!target || !toc.value || tocMutating.value) return null;
    tocMutating.value = true;
    const res = await ctx.api.deleteVolume(target.id, {
        expectedTocVersion: toc.value.tocVersion,
    });
    tocMutating.value = false;
    if (!res.ok) {
        // 目录冲突有页面自己的提示条：关框，由它说明。
        if (res.failure.kind === "code" && res.failure.code === "toc_conflict") {
            tocConflict.value = true;
            return null;
        }
        return ctx.formatFailure(res.failure);
    }
    await refreshTocOnly(activeChapterId.value);
    return null;
}

async function confirmDeleteChapter(): Promise<string | null> {
    const target = deleteChapterTarget.value;
    if (!target || tocMutating.value) return null;
    tocMutating.value = true;
    const targetId = target.id;
    const res = await ctx.api.deleteChapter(targetId);
    tocMutating.value = false;
    if (!res.ok) return ctx.formatFailure(res.failure);
    if (activeChapterId.value === targetId) {
        draftDirty.value = false;
        activeChapterId.value = null;
        draft.value = null;
    }
    await refreshTocOnly(activeChapterId.value);
    return null;
}

async function moveChapter(chapter: TocChapterItem, delta: -1 | 1): Promise<void> {
    if (!work.value || !toc.value || tocMutating.value) return;
    const sameVol = toc.value.chapters.filter((c) => c.volumeId === chapter.volumeId);
    const idx = sameVol.findIndex((c) => c.id === chapter.id);
    const swapIdx = idx + delta;
    if (idx < 0 || swapIdx < 0 || swapIdx >= sameVol.length) return;
    const reordered = [...sameVol];
    const tmp = reordered[idx]!;
    reordered[idx] = reordered[swapIdx]!;
    reordered[swapIdx] = tmp;

    const groups: Array<{volumeId: string | null; chapterIds: string[]}> = [];
    const ungrouped = toc.value.chapters.filter((c) => c.volumeId === null);
    if (ungrouped.length > 0) {
        groups.push({
            volumeId: null,
            chapterIds: (chapter.volumeId === null ? reordered : ungrouped).map((c) => c.id),
        });
    }
    for (const v of toc.value.volumes) {
        const chs = toc.value.chapters.filter((c) => c.volumeId === v.id);
        groups.push({
            volumeId: v.id,
            chapterIds: (chapter.volumeId === v.id ? reordered : chs).map((c) => c.id),
        });
    }

    tocMutating.value = true;
    const res = await ctx.api.reorderChapters(work.value.id, {
        expectedTocVersion: toc.value.tocVersion,
        groups,
    });
    tocMutating.value = false;
    if (!res.ok) {
        if (res.failure.kind === "code" && res.failure.code === "toc_conflict") {
            tocConflict.value = true;
            return;
        }
        tocStatus.value = ctx.formatFailure(res.failure);
        return;
    }
    await refreshTocOnly(activeChapterId.value);
}
function volumeMenuItems(vol: TocVolumeGroup): DropdownMenuItemData[] {
    if (vol.id === null) return [];
    return [
        {
            id: "rename",
            label: "重命名分卷",
            iconClass: "i-lucide-pencil",
            disabled: isRemovedWork.value,
        },
        {
            id: "delete",
            label: "删除分卷（章节保留为未分卷）",
            iconClass: "i-lucide-trash-2",
            tone: "danger",
            disabled: isRemovedWork.value,
        },
    ];
}

function onVolumeMenuSelect(vol: TocVolumeGroup, id: string): void {
    if (vol.id === null) return;
    if (id === "rename") {
        renameVolumeTarget.value = {id: vol.id, title: vol.title};
        renameVolumeTitle.value = vol.title;
    } else if (id === "delete") {
        deleteVolumeTarget.value = {id: vol.id, title: vol.title};
        deleteVolumeConfirmOpen.value = true;
    }
}

function chapterRowMenuItems(idx: number, total: number): DropdownMenuItemData[] {
    return [
        {
            id: "up",
            label: "上移一章",
            iconClass: "i-lucide-arrow-up",
            disabled: idx === 0 || isRemovedWork.value,
        },
        {
            id: "down",
            label: "下移一章",
            iconClass: "i-lucide-arrow-down",
            disabled: idx >= total - 1 || isRemovedWork.value,
        },
        {
            id: "history",
            label: "版本历史",
            iconClass: "i-lucide-history",
        },
        {
            id: "delete",
            label: "删除章节",
            iconClass: "i-lucide-trash-2",
            tone: "danger",
            disabled: isRemovedWork.value,
        },
    ];
}

function onChapterRowMenuSelect(ch: TocChapterItem, id: string): void {
    if (id === "up") {
        void moveChapter(ch, -1);
    } else if (id === "down") {
        void moveChapter(ch, 1);
    } else if (id === "history") {
        void selectChapter(ch).then(() => {
            if (activeChapterId.value === ch.id) {
                historyOpen.value = true;
            }
        });
    } else if (id === "delete") {
        deleteChapterTarget.value = ch;
        deleteChapterConfirmOpen.value = true;
    }
}

async function saveWorkSettings(): Promise<void> {
    if (!work.value || isRemovedWork.value) return;
    if (setTitle.value.trim() === "") {
        settingsError.value = "作品标题不能为空。";
        return;
    }
    settingsSaving.value = true;
    settingsError.value = "";
    settingsStatus.value = "";
    const res = await ctx.api.updateWork(work.value.id, {
        title: setTitle.value.trim(),
        subtitle: setSubtitle.value.trim(),
        synopsis: setSynopsis.value.trim(),
        aiDisclosure: setAi.value,
        serialStatus: setSerial.value,
        visibility: setVisibility.value,
        commentsEnabled: setCommentsEnabled.value,
        tags: setTags.value.slice(0, NOVELS_LIMITS.workTagsMax),
        themeColor: setThemeColor.value.trim() === "" ? null : setThemeColor.value.trim(),
    });
    settingsSaving.value = false;
    if (!res.ok) {
        settingsError.value = ctx.formatFailure(res.failure);
        return;
    }
    work.value = res.value;
    syncSettingsFromWork(res.value);
    settingsStatus.value = "已保存";
}

async function confirmRotateShareKey(): Promise<string | null> {
    if (!work.value || isRemovedWork.value) return null;
    const res = await ctx.api.rotateUnlistedToken(work.value.id);
    if (!res.ok) return ctx.formatFailure(res.failure);
    work.value = {...work.value, unlistedSharePath: res.value.unlistedSharePath};
    settingsStatus.value = "分享密钥已重置";
    return null;
}
async function onCoverFileChange(ev: Event): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file || !work.value || isRemovedWork.value) return;
    if (file.size > NOVELS_LIMITS.coverMaxBytes) {
        settingsError.value = "封面图片不能超过 5 MB。";
        return;
    }
    const prevPreview = coverPreviewUrl.value;
    // CSP img-src 'self' data:，使用 FileReader data URL 预览，失败时回滚
    const dataUrl = await new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(file);
    });
    if (dataUrl) coverPreviewUrl.value = dataUrl;
    coverUploading.value = true;
    settingsError.value = "";
    const res = await ctx.api.uploadCover(work.value.id, file);
    coverUploading.value = false;
    if (!res.ok) {
        coverPreviewUrl.value = prevPreview;
        settingsError.value = ctx.formatFailure(res.failure);
        return;
    }
    coverPreviewUrl.value = null;
    work.value = res.value;
    settingsStatus.value = "封面已更新";
}

async function confirmDeleteCover(): Promise<string | null> {
    if (!work.value || isRemovedWork.value) return null;
    const res = await ctx.api.deleteCover(work.value.id);
    if (!res.ok) return ctx.formatFailure(res.failure);
    coverPreviewUrl.value = null;
    work.value = {...work.value, coverUrl: null};
    settingsStatus.value = "封面已清除";
    return null;
}

async function confirmDeleteWork(): Promise<string | null> {
    if (!work.value) return null;
    const res = await ctx.api.deleteWork(work.value.id);
    if (!res.ok) return ctx.formatFailure(res.failure);
    draftDirty.value = false;
    settingsDirty.value = false;
    await router.push("/studio");
    return null;
}

function onBeforeUnload(e: BeforeUnloadEvent): void {
    // 同步交稿：此刻不能等。交不出（组字中、写不出）的内容同样算未保存。
    const flushed = editorRef.value?.flush() ?? "flushed";
    if (!hasUnsavedChanges.value && flushed === "flushed") return;
    e.preventDefault();
    e.returnValue = "";
}

onBeforeRouteLeave(async () => {
    const saved = await commitPendingEdits();
    if (saved && !settingsDirty.value) return true;
    if (hasUnsavedChanges.value || !saved) {
        if (typeof window !== "undefined" && typeof window.confirm === "function") {
            return window.confirm("还有未保存的修改，确定要离开当前页面吗？");
        }
    }
    return true;
});

function toggleTree(): void {
    if (drawerMode.value) drawerOpen.value = !drawerOpen.value;
    else treeCollapsed.value = !treeCollapsed.value;
}

/**
 * 页面级快捷键：`Ctrl/⌘+\` 开合目录，`Ctrl/⌘+S` 存草稿。编辑器自己不处理这两个键，所以只在这里挂一份，每次按键只触发一次；
 * 已被别处处理（`defaultPrevented`）或正在组字的按键不再响应。
 */
function onKeydown(e: KeyboardEvent): void {
    if (e.defaultPrevented || e.isComposing) return;
    if ((e.metaKey || e.ctrlKey) && e.key === "\\") {
        e.preventDefault();
        if (activeTab.value === "write") toggleTree();
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        if (activeTab.value === "write" && activeChapterId.value) {
            e.preventDefault();
            void saveDraft(false);
        }
    }
}

watch(workId, () => {
    void loadWorkAndToc(null, true);
});

onMounted(() => {
    window.addEventListener("keydown", onKeydown);
    window.addEventListener("beforeunload", onBeforeUnload);
    void loadWorkAndToc(null, true);
});

onBeforeUnmount(() => {
    window.removeEventListener("keydown", onKeydown);
    window.removeEventListener("beforeunload", onBeforeUnload);
    if (autoSaveTimer) clearTimeout(autoSaveTimer);
    if (editorNoticeTimer) clearTimeout(editorNoticeTimer);
    if (activeController) activeController.abort();
    if (draftLoadController) draftLoadController.abort();
});
</script>

<template>
    <div ref="pageRef" class="ns-page" data-studio-work-page>
        <StudioShellHeader
            :view="activeTab"
            :work-title="work?.title || t('studio.title')"
            :chapter-count="toc?.chapters.length ?? 0"
            :compact="compact"
            :drawer-mode="drawerMode"
            :tight="headerTight"
            :tree-collapsed="treeCollapsed"
            :drawer-open="drawerOpen"
            :has-chapter="Boolean(activeChapterId)"
            :draft-version="draft?.draftVersion ?? null"
            :save-disabled="saveDisabled"
            :save-loading="saving"
            :save-emphasis="railState === 'dirty' || railState === 'error'"
            :save-failed="railState === 'error'"
            :publish-disabled="publishDisabled"
            :publish-loading="publishing"
            :disabled-hint="disabledHint"
            :chapter-items="editorMoreItems"
            :view-actions="headerViewActions"
            :signed-in="ctx.sessionState.value === 'authenticated' && Boolean(ctx.user.value)"
            @update:view="goView"
            @toggle-tree="toggleTree"
            @save="saveDraft(false)"
            @publish="openPublishDialog"
            @history="historyOpen = true"
            @home="router.push('/studio')"
            @chapter-action="onEditorMoreSelect"
            @view-action="onViewAction"
            @account="onAccount"
        />

        <!-- 加载 / 错误态 -->
        <main v-if="loading" class="ns-center-state">
            <span class="ns-muted">{{ t("common.loading") }}</span>
        </main>

        <main v-else-if="errorMsg || !work" class="ns-center-state">
            <EmptyState icon-class="i-lucide-alert-circle" :title="errorMsg || t('errors.not_found')">
                <template #action>
                    <Button :as="RouterLink" to="/studio" variant="primary" size="sm">返回创作台</Button>
                </template>
            </EmptyState>
        </main>

        <!-- ==================== 视图 1：写作工作台（目录、状态轨、固定工具条与素白稿面都直接落在页面底色上） ==================== -->
        <main
            v-else-if="activeTab === 'write'"
            class="ns-workbench"
            :class="{'is-tree-collapsed': treeCollapsed && !drawerMode, 'is-compact': compact}"
        >
            <aside
                v-if="!drawerMode"
                class="ns-tree"
                :aria-hidden="treeCollapsed"
                :inert="treeCollapsed"
                :aria-label="t('studio.tree.ariaLabel')"
            >
                <div class="ns-tree__inner">
                    <StudioChapterTree
                        mode="sidebar"
                        :volumes="treeVolumes"
                        :active-chapter-id="activeChapterId"
                        :active-word-count="draft ? editorStats.wordCount : null"
                        :active-modified="draftDirty"
                        :total-chapters="toc?.chapters.length ?? 0"
                        :readonly="isRemovedWork"
                        :expanded-volumes="openVolumes"
                        @select="selectChapter"
                        @toggle-volume="setVolumeOpen"
                        @new-chapter="openCreateChapter(null)"
                        @import="importOpen = true"
                        @manage="goView('toc')"
                    />
                </div>
            </aside>

            <Drawer v-else :open="drawerOpen" direction="left" close-size="touch" :title="work.title" @update:open="drawerOpen = $event">
                <StudioChapterTree
                    mode="drawer"
                    :volumes="treeVolumes"
                    :active-chapter-id="activeChapterId"
                    :active-word-count="draft ? editorStats.wordCount : null"
                    :active-modified="draftDirty"
                    :total-chapters="toc?.chapters.length ?? 0"
                    :readonly="isRemovedWork"
                    :expanded-volumes="openVolumes"
                    @select="selectChapter"
                    @toggle-volume="setVolumeOpen"
                />
                <template #footer>
                    <div class="ns-drawer-foot">
                        <Button
                            variant="secondary"
                            size="touch"
                            block
                            icon-class="i-lucide-plus"
                            :disabled="isRemovedWork"
                            data-studio-new-chapter
                            @click="drawerOpen = false; openCreateChapter(null)"
                        >
                            {{ t("studio.addChapter") }}
                        </Button>
                        <Button
                            variant="ghost"
                            size="touch"
                            icon-class="i-lucide-upload"
                            :disabled="isRemovedWork"
                            data-studio-import-chapter
                            @click="drawerOpen = false; importOpen = true"
                        >
                            {{ t("studio.shell.importShort") }}
                        </Button>
                    </div>
                </template>
            </Drawer>

            <section class="ns-editor-col">
                <StudioStatusRail
                    :state="railState"
                    :has-draft="draft !== null"
                    :compact="compact"
                    :focus="focusMode"
                    :volume-title="activeVolumeTitle"
                    :status-text="railStatusText"
                    :word-count="editorStats.wordCount"
                    :code-point-count="editorStats.codePointCount"
                    :show-limit="showLimit"
                    :over-limit="overLimit"
                    :comment-count="editorStats.commentCount"
                    :saved-label="lastSavedLabel"
                    :message="railMessage"
                    :retryable="railRetryable"
                    :notice="editorNotice"
                    :readonly-reason="work.removeReason || t('studio.rail.readonlyReason')"
                    @load-remote="loadRemoteConfirmOpen = true"
                    @overwrite-remote="saveDraft(true)"
                    @retry="retryFromRail"
                    @dismiss="dismissRail"
                    @open-settings="goView('settings')"
                />

                <div v-if="draft && !compact" class="ns-toolbar" :class="{'ns-toolbar--focus': focusMode}">
                    <div class="ns-toolbar__card">
                        <StudioEditorTools
                            :editor="toolsEditor"
                            :scroller="scrollerRef"
                            :readonly="toolsReadonly"
                            :bottom-reserve="toolsBottomReserve"
                        />
                    </div>
                </div>

                <div
                    ref="scrollerRef"
                    class="ns-paper-scroll nb-ui-scrollbar-thin nb-ui-scrollbar-stable"
                    :style="paperScrollStyle"
                >
                    <EmptyState
                        v-if="!draft"
                        icon-class="i-lucide-pen-line"
                        :title="t('studio.rail.emptyTitle')"
                        :description="t('studio.rail.emptyDescription')"
                    >
                        <template #action>
                            <div class="ns-empty-actions">
                                <Button variant="primary" size="sm" :disabled="isRemovedWork" @click="openCreateChapter(null)">
                                    {{ t("studio.addChapter") }}
                                </Button>
                                <Button variant="secondary" size="sm" :disabled="isRemovedWork" @click="importOpen = true">
                                    {{ t("studio.importAction") }}
                                </Button>
                            </div>
                        </template>
                    </EmptyState>

                    <StudioPaper
                        v-else
                        :kind="editKind"
                        :title="editTitle"
                        :author-note="editAuthorNote"
                        :focus="focusMode"
                        :compact="compact"
                        :readonly="isRemovedWork"
                        :loading="draftLoading || switching"
                        @update:kind="onKindUpdate"
                        @update:title="onTitleUpdate"
                        @update:author-note="onAuthorNoteUpdate"
                    >
                        <template #editor>
                            <StudioEditor
                                :key="draft.chapterId"
                                ref="editorRef"
                                :model-value="editBody"
                                :readonly="editorReadonly"
                                @update:model-value="onBodyUpdate"
                                @stats="onEditorStats"
                                @notice="onEditorNotice"
                            />
                        </template>
                    </StudioPaper>
                </div>

                <div v-if="draft && compact" class="ns-dock" :style="dockStyle" :data-keyboard-lift="keyboardLift" data-studio-dock>
                    <StudioEditorTools
                        :editor="toolsEditor"
                        :scroller="scrollerRef"
                        :readonly="toolsReadonly"
                        touch
                        :bottom-reserve="toolsBottomReserve"
                    />
                </div>
            </section>
        </main>

        <!-- ==================== 视图 2：目录总表（960px 封顶 + 常驻 40px 状态轨） ==================== -->
        <main v-else-if="activeTab === 'toc'" class="ns-center-scroll">
            <div class="ns-toc-wrap">
                <section class="ns-panel" aria-label="卷章目录总表">
                    <div
                        class="ns-status-rail ns-status-rail--panel"
                        :class="{'ns-status-rail--warning': tocConflict, 'ns-status-rail--danger': Boolean(tocStatus) && !tocConflict}"
                        :role="tocConflict || tocStatus ? 'alert' : 'status'"
                        aria-live="polite"
                    >
                        <template v-if="tocConflict">
                            <div class="ns-status-rail__left">
                                <span class="i-lucide-alert-triangle ns-rail-icon ns-rail-icon--warning" aria-hidden="true" />
                                <span class="ns-status-rail__copy">
                                    <strong>目录顺序已在其他位置更新</strong>
                                    <span>刷新目录同步最新卷章顺序后，再继续调整</span>
                                </span>
                            </div>
                            <div class="ns-status-rail__actions">
                                <Button variant="secondary" size="sm" class="ns-rail-btn" icon-class="i-lucide-refresh-cw" @click="refreshTocOnly(activeChapterId)">
                                    刷新目录
                                </Button>
                            </div>
                        </template>

                        <template v-else-if="tocStatus">
                            <div class="ns-status-rail__left">
                                <span class="i-lucide-circle-alert ns-rail-icon ns-rail-icon--danger" aria-hidden="true" />
                                <span class="ns-status-rail__copy"><strong>{{ tocStatus }}</strong></span>
                            </div>
                            <div class="ns-status-rail__actions">
                                <Button variant="ghost" size="sm" class="ns-rail-btn" @click="tocStatus = ''">关闭</Button>
                            </div>
                        </template>

                        <template v-else>
                            <div class="ns-status-rail__left">
                                <span class="ns-status-rail__copy ns-status-rail__copy--quiet">
                                    <Badge
                                        size="sm"
                                        :variant="work.visibility === 'unlisted' ? 'outline' : 'soft'"
                                        :tone="visibilityTone(work.visibility)"
                                        :dot="work.visibility === 'public' || work.visibility === 'draft'"
                                    >
                                        {{ t(`visibility.${work.visibility}` as const) }}
                                    </Badge>
                                    <span>已发布 {{ work.publishedChapterCount }} 章</span>
                                    <span class="ns-sep" aria-hidden="true">·</span>
                                    <span>未发布 {{ unpublishedCount }} 章</span>
                                    <span class="ns-sep" aria-hidden="true">·</span>
                                    <span>{{ formatWordCount(work.wordCount) }}</span>
                                </span>
                            </div>
                            <div class="ns-status-rail__actions">
                                <Button variant="ghost" size="sm" class="ns-rail-btn" @click="toggleAllVolumes">
                                    {{ allVolumesExpanded ? "全部折叠" : "全部展开" }}
                                </Button>
                            </div>
                        </template>
                    </div>

                    <div class="ns-toc-head">
                        <span>章节</span>
                        <span>发布状态</span>
                        <span class="ns-align-right">字数</span>
                        <span>更新时间</span>
                        <span class="ns-align-right">操作</span>
                    </div>

                    <div class="ns-volumes">
                        <div v-for="vol in volumeGroups" :key="vol.key" class="ns-vol-block">
                            <Collapsible
                                :open="openVolumes[vol.key] !== false"
                                @update:open="setVolumeOpen(vol.key, $event)"
                            >
                                <template #trigger>
                                    <div class="ns-vol-bar">
                                        <div class="ns-vol-bar__left">
                                            <span
                                                class="ns-vol-chev"
                                                :class="openVolumes[vol.key] !== false ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
                                                aria-hidden="true"
                                            />
                                            <span class="ns-vol-title">{{ vol.title }}</span>
                                            <span class="ns-vol-cnt">{{ vol.chapters.length }} 章</span>
                                        </div>
                                        <div class="ns-vol-bar__right" @click.stop>
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                class="ns-rail-btn"
                                                icon-class="i-lucide-plus"
                                                :disabled="isRemovedWork"
                                                @click="openCreateChapter(vol.id)"
                                            >
                                                新建章
                                            </Button>
                                            <DropdownMenu
                                                v-if="vol.id !== null"
                                                :items="volumeMenuItems(vol)"
                                                align="end"
                                                @select="(id) => onVolumeMenuSelect(vol, id)"
                                            >
                                                <IconButton icon-class="i-lucide-more-horizontal" aria-label="分卷操作" title="分卷操作" size="sm" />
                                            </DropdownMenu>
                                        </div>
                                    </div>
                                </template>

                                <ul class="ns-ch-list">
                                    <li v-for="(ch, idx) in vol.chapters" :key="ch.id" class="ns-ch-row">
                                        <div class="ns-ch-title">
                                            <button type="button" class="ns-ch-link" @click="selectChapter(ch)">
                                                {{ ch.title }}
                                            </button>
                                            <Badge v-if="ch.kind !== 'chapter'" size="sm" variant="outline" tone="neutral">
                                                {{ t(`chapterKind.${ch.kind}` as const) }}
                                            </Badge>
                                        </div>

                                        <div class="ns-ch-status">
                                            <Badge
                                                size="sm"
                                                variant="soft"
                                                :tone="chapterStatusBadge(ch).tone"
                                                :dot="chapterStatusBadge(ch).dot"
                                            >
                                                {{ chapterStatusBadge(ch).label }}
                                            </Badge>
                                            <span v-if="ch.draftVersion" class="ns-ch-ver">
                                                v{{ ch.draftVersion }}
                                            </span>
                                        </div>

                                        <span class="ns-ch-num">{{ formatWordCount(ch.wordCount) }}</span>
                                        <span class="ns-ch-time">{{ formatShortTime(ch.publishedAt) || "—" }}</span>

                                        <div class="ns-ch-act">
                                            <Button variant="ghost" size="sm" class="ns-rail-btn" @click="selectChapter(ch)">
                                                编辑
                                            </Button>
                                            <DropdownMenu
                                                :items="chapterRowMenuItems(idx, vol.chapters.length)"
                                                align="end"
                                                @select="(id) => onChapterRowMenuSelect(ch, id)"
                                            >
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

        <!-- ==================== 视图 3：作品设置（780px 封顶 + 常驻 44px 状态轨 + 38px 分享槽） ==================== -->
        <main v-else class="ns-center-scroll">
            <div class="ns-settings-wrap">
                <section class="ns-panel" aria-label="作品设置">
                    <div
                        class="ns-status-rail ns-status-rail--tall ns-status-rail--panel"
                        :class="{
                            'ns-status-rail--danger': isRemovedWork || Boolean(settingsError),
                        }"
                        :role="isRemovedWork || settingsError ? 'alert' : 'status'"
                        aria-live="polite"
                    >
                        <template v-if="isRemovedWork">
                            <div class="ns-status-rail__left">
                                <span class="i-lucide-shield-alert ns-rail-icon ns-rail-icon--danger" aria-hidden="true" />
                                <span class="ns-status-rail__copy">
                                    <strong>作品已由管理员下架</strong>
                                    <span>{{ work.removeReason || "可见性已锁定" }}</span>
                                </span>
                            </div>
                            <div class="ns-status-rail__actions">
                                <Popover v-model:open="removedDetailOpen" align="end" label="下架说明">
                                    <template #trigger>
                                        <Button variant="secondary" size="sm" class="ns-rail-btn">查看详情</Button>
                                    </template>
                                    <div class="ns-removed-pop">
                                        <div class="ns-removed-pop__title">下架处理记录</div>
                                        <p class="ns-removed-pop__reason">{{ work.removeReason || "违反站点内容规范" }}</p>
                                        <div class="ns-removed-pop__meta">
                                            可见性已锁定，管理员恢复前无法修改或公开访问。
                                        </div>
                                    </div>
                                </Popover>
                            </div>
                        </template>

                        <template v-else-if="settingsError">
                            <div class="ns-status-rail__left">
                                <span class="i-lucide-circle-alert ns-rail-icon ns-rail-icon--danger" aria-hidden="true" />
                                <span class="ns-status-rail__copy"><strong>{{ settingsError }}</strong></span>
                            </div>
                            <div class="ns-status-rail__actions">
                                <Button variant="ghost" size="sm" class="ns-rail-btn" @click="settingsError = ''">关闭</Button>
                            </div>
                        </template>

                        <template v-else>
                            <div class="ns-status-rail__left">
                                <Badge
                                    size="sm"
                                    :variant="setVisibility === 'unlisted' ? 'outline' : 'soft'"
                                    :tone="visibilityTone(setVisibility)"
                                    :dot="setVisibility === 'public' || setVisibility === 'draft'"
                                >
                                    {{ t(`visibility.${setVisibility}` as const) }}
                                </Badge>
                                <span class="ns-status-rail__copy ns-status-rail__copy--quiet">
                                    <span>已发布 {{ work.publishedChapterCount }} 章</span>
                                    <span class="ns-sep" aria-hidden="true">·</span>
                                    <span>{{ formatWordCount(work.wordCount) }}</span>
                                    <span class="ns-sep" aria-hidden="true">·</span>
                                    <span>更新于 {{ formatShortTime(work.updatedAt) }}</span>
                                </span>
                            </div>
                            <div class="ns-status-rail__actions">
                                <span class="ns-saved-stamp">
                                    {{ settingsStatus || (settingsDirty ? "有未保存修改" : "设置已同步") }}
                                </span>
                            </div>
                        </template>
                    </div>

                    <div class="ns-settings-body">
                        <section class="ns-section">
                            <h2 class="ns-section__title">基本信息与封面</h2>
                            <div class="ns-basic-grid">
                                <div class="ns-form-stack">
                                    <div class="ns-two-col">
                                        <Field label="作品名称" required>
                                            <div class="ns-input-wrap">
                                                <Input
                                                    v-model="setTitle"
                                                    :maxlength="NOVELS_LIMITS.workTitleMax"
                                                    :disabled="isRemovedWork"
                                                    data-settings-title
                                                    @update:model-value="markSettingsDirty"
                                                />
                                                <span class="ns-count">{{ setTitle.length }}/{{ NOVELS_LIMITS.workTitleMax }}</span>
                                            </div>
                                        </Field>
                                        <Field label="副标题">
                                            <div class="ns-input-wrap">
                                                <Input
                                                    v-model="setSubtitle"
                                                    :maxlength="NOVELS_LIMITS.workSubtitleMax"
                                                    placeholder="选填"
                                                    :disabled="isRemovedWork"
                                                    @update:model-value="markSettingsDirty"
                                                />
                                                <span class="ns-count">{{ setSubtitle.length }}/{{ NOVELS_LIMITS.workSubtitleMax }}</span>
                                            </div>
                                        </Field>
                                    </div>

                                    <Field label="简介">
                                        <Textarea
                                            v-model="setSynopsis"
                                            :rows="2"
                                            placeholder="作品导读或故事梗概（选填）"
                                            :disabled="isRemovedWork"
                                            @update:model-value="markSettingsDirty"
                                        />
                                    </Field>

                                    <Field :label="`标签（${setTags.length}/${NOVELS_LIMITS.workTagsMax}）`">
                                        <TagInput
                                            v-model="setTags"
                                            placeholder="回车添加标签"
                                            :disabled="isRemovedWork"
                                            @update:model-value="markSettingsDirty"
                                        />
                                    </Field>

                                    <div class="ns-two-col">
                                        <Field label="连载状态">
                                            <Select
                                                v-model="setSerial"
                                                size="sm"
                                                :options="serialOptions"
                                                :disabled="isRemovedWork"
                                                @update:model-value="markSettingsDirty"
                                            />
                                        </Field>
                                        <Field label="AI 创作标注" required>
                                            <Select
                                                v-model="setAi"
                                                size="sm"
                                                :options="aiOptions"
                                                :disabled="isRemovedWork"
                                                @update:model-value="markSettingsDirty"
                                            />
                                        </Field>
                                    </div>
                                </div>

                                <div class="ns-cover-col">
                                    <span class="ns-cover-col__label">书封（2:3）</span>
                                    <WorkCover
                                        :title="setTitle || work.title"
                                        :author-name="work.author.displayName"
                                        :cover-url="coverPreviewUrl || work.coverUrl"
                                        :theme-color="setThemeColor || work.themeColor"
                                        size="md"
                                    />
                                    <input
                                        ref="coverFileRef"
                                        type="file"
                                        accept="image/png,image/jpeg,image/webp"
                                        class="ns-file-hidden"
                                        data-studio-cover-input
                                        @change="onCoverFileChange"
                                    >
                                    <div class="ns-cover-actions">
                                        <Button
                                            variant="secondary"
                                            size="sm"
                                            icon-class="i-lucide-upload"
                                            :disabled="coverUploading || isRemovedWork"
                                            @click="coverFileRef?.click()"
                                        >
                                            {{ work.coverUrl ? "更换" : "上传" }}
                                        </Button>
                                        <Button
                                            v-if="work.coverUrl"
                                            variant="ghost"
                                            size="sm"
                                            :disabled="coverUploading || isRemovedWork"
                                            @click="coverDeleteConfirmOpen = true"
                                        >
                                            移除
                                        </Button>
                                    </div>
                                    <span class="ns-cover-hint">≤ 5 MB · PNG/JPG/WebP</span>
                                </div>
                            </div>
                        </section>

                        <section class="ns-section">
                            <h2 class="ns-section__title">可见性与读者互动</h2>
                            <Field label="可见范围" group>
                                <RadioGroup
                                    v-model="setVisibility"
                                    variant="tile"
                                    :columns="2"
                                    :disabled="isRemovedWork"
                                    :options="visibilityOptions"
                                    class="ns-vis-radio"
                                    @update:model-value="markSettingsDirty"
                                />
                            </Field>

                            <!-- 常驻 38px 分享链接 / 可见性说明槽（0px 位移） -->
                            <div class="ns-share-slot" :class="{'is-muted': setVisibility !== 'unlisted'}">
                                <template v-if="setVisibility === 'unlisted' && shareUrl">
                                    <span class="ns-share-slot__label">分享链接</span>
                                    <code class="ns-share-slot__url select-text">{{ shareUrl }}</code>
                                    <CopyButton :text="shareUrl" label="复制链接" />
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        class="ns-rail-btn"
                                        icon-class="i-lucide-refresh-cw"
                                        :disabled="isRemovedWork"
                                        @click="rotateShareConfirmOpen = true"
                                    >
                                        重置密钥
                                    </Button>
                                </template>
                                <template v-else-if="setVisibility === 'unlisted'">
                                    <span class="ns-share-slot__note">保存设置后将生成仅凭链接可见的分享密钥。</span>
                                </template>
                                <template v-else-if="isRemovedWork">
                                    <span class="ns-share-slot__note">管理员恢复前无法修改可见范围；公开链接与分享密钥均已失效。</span>
                                </template>
                                <template v-else>
                                    <span class="ns-share-slot__note">
                                        {{
                                            setVisibility === "public"
                                                ? "公开作品面向所有读者开放，无需分享密钥。"
                                                : "切换为「仅凭链接可见」后将在此生成带密钥的试读链接。"
                                        }}
                                    </span>
                                </template>
                            </div>

                            <Switch
                                v-model="setCommentsEnabled"
                                label="允许读者发表评论与段评"
                                description="关闭后已有评论保留只读，隐藏发表入口"
                                label-position="start"
                                class="w-full justify-between"
                                :disabled="isRemovedWork"
                                @update:model-value="markSettingsDirty"
                            />
                        </section>

                        <section class="ns-section" aria-label="已隐藏的读者评论">
                            <div class="ns-hidden-head">
                                <h2 class="ns-section__title">已隐藏的读者评论</h2>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    icon-class="i-lucide-refresh-cw"
                                    :disabled="hiddenCommentsLoading"
                                    @click="loadHiddenComments"
                                >
                                    刷新
                                </Button>
                            </div>
                            <p v-if="hiddenCommentsError" class="ns-hidden-err" role="alert">{{ hiddenCommentsError }}</p>
                            <p v-else-if="hiddenCommentsLoading" class="ns-hidden-muted">{{ t("common.loading") }}</p>
                            <p v-else-if="hiddenComments.length === 0" class="ns-hidden-muted">
                                暂无隐藏评论。你在作品或章节页隐藏的评论会在此列出，可随时恢复公开显示。
                            </p>
                            <ul v-else class="ns-hidden-list" data-studio-hidden-comments>
                                <li v-for="hc in hiddenComments" :key="hc.id" class="ns-hidden-item" :data-hidden-comment="hc.id">
                                    <div class="ns-hidden-item__main">
                                        <div class="ns-hidden-item__meta">
                                            <strong>{{ hc.author.displayName }}</strong>
                                            <span class="ns-sep" aria-hidden="true">·</span>
                                            <span>{{ formatShortTime(hc.createdAt) }}</span>
                                        </div>
                                        <p class="ns-hidden-item__body">{{ hc.body }}</p>
                                    </div>
                                    <Button
                                        variant="secondary"
                                        size="sm"
                                        :disabled="unhidingCommentId === hc.id || isRemovedWork"
                                        data-unhide-comment
                                        @click="unhideCommentItem(hc.id)"
                                    >
                                        {{ unhidingCommentId === hc.id ? t("common.saving") : "恢复显示" }}
                                    </Button>
                                </li>
                            </ul>
                        </section>

                        <section class="ns-section ns-section--danger">
                            <div class="ns-danger-row">
                                <div>
                                    <div class="ns-danger-row__title">删除作品</div>
                                    <div class="ns-danger-row__sub">软删除全部卷章、草稿与评论，读者链接立即不可访问。</div>
                                </div>
                                <Button
                                    variant="danger"
                                    size="sm"
                                    icon-class="i-lucide-trash-2"
                                    @click="deleteWorkConfirmOpen = true"
                                >
                                    删除作品
                                </Button>
                            </div>
                        </section>
                    </div>
                </section>
            </div>
        </main>

        <!-- 挡页面：网页表单，官方站是给访客看的网页，发布前填一句修订备注的表单居中挡页面 -->
        <ModalDialog
            :open="publishDialogOpen"
            size="md"
            :title="`发布章节 · ${editTitle || '未命名章节'}`"
            :confirm-label="draft?.status === 'published' ? '确认更新发布' : '确认发布本章'"
            show-cancel
            cancel-label="取消"
            :busy="publishing || saving || draftLoading"
            :close-on-overlay="false"
            :dirty="publishNote !== ''"
            @update:open="(v) => { publishDialogOpen = v; if (!v) { publishIdempotencyKey = null; publishNote = ''; } }"
            @confirm="submitPublish"
        >
            <div class="ns-pub-body">
                <p class="ns-pub-summary">
                    将把当前草稿（{{ editorStats.wordCount.toLocaleString("zh-CN") }} 字）发布为新的线上修订；
                    <template v-if="editorStats.commentCount > 0">
                        {{ editorStats.commentCount }} 处私有批注仅自己可见，不会向读者展示。
                    </template>
                    <template v-else>
                        所有私有批注仅自己可见，不会向读者展示。
                    </template>
                </p>
                <Field label="修订备注（选填）">
                    <Input v-model="publishNote" placeholder="简述本次修改内容" />
                </Field>
            </div>
        </ModalDialog>

        <!-- 挡页面：网页表单，官方站是给访客看的网页，新建章节的两个字段居中挡页面 -->
        <ModalDialog
            :open="newChapterDialogOpen"
            size="sm"
            :title="t('studio.addChapter')"
            confirm-label="创建"
            show-cancel
            cancel-label="取消"
            :busy="tocMutating"
            :close-on-overlay="false"
            :dirty="newChapterTitle !== ''"
            @update:open="newChapterDialogOpen = $event"
            @confirm="submitCreateChapter"
        >
            <div class="ns-pub-body">
                <Field label="章节标题">
                    <Input v-model="newChapterTitle" placeholder="例如：第一章 起雾之夜" data-new-chapter-title />
                </Field>
                <Field label="所属分卷">
                    <Select v-model="newChapterVolumeId" size="sm" :options="volumeSelectOptions" />
                </Field>
            </div>
        </ModalDialog>

        <!-- 挡页面：网页表单，官方站是给访客看的网页，新建分卷的名称居中挡页面 -->
        <ModalDialog
            :open="newVolumeDialogOpen"
            size="sm"
            :title="t('studio.addVolume')"
            confirm-label="创建"
            show-cancel
            cancel-label="取消"
            :busy="tocMutating"
            :close-on-overlay="false"
            :dirty="newVolumeTitle !== ''"
            @update:open="(v) => { newVolumeDialogOpen = v; if (!v) newVolumeTitle = ''; }"
            @confirm="submitCreateVolume"
        >
            <Field label="分卷名称">
                <Input v-model="newVolumeTitle" placeholder="例如：第一卷 雾港钟塔" data-new-volume-title />
            </Field>
        </ModalDialog>

        <!-- 挡页面：网页表单，官方站是给访客看的网页，重命名分卷的名称居中挡页面 -->
        <ModalDialog
            :open="renameVolumeTarget !== null"
            size="sm"
            title="重命名分卷"
            confirm-label="保存"
            show-cancel
            cancel-label="取消"
            :busy="tocMutating"
            :close-on-overlay="false"
            :dirty="renameVolumeTarget !== null && renameVolumeTitle !== renameVolumeTarget.title"
            @update:open="(v) => { if (!v) renameVolumeTarget = null; }"
            @confirm="submitRenameVolume"
        >
            <Field label="新分卷名称">
                <Input v-model="renameVolumeTitle" />
            </Field>
        </ModalDialog>

        <!-- 撤回发布二次确认 -->
        <AlertDialog
            :open="unpublishConfirmOpen"
            title="撤回本章发布？"
            description="撤回后读者将无法继续访问本章，草稿与历史修订仍保留在工作台中。"
            confirm-label="撤回为未发布"
            cancel-label="取消"
            tone="danger"
            :run="confirmUnpublish"
            @update:open="unpublishConfirmOpen = $event"
        />

        <!-- 删除分卷确认 -->
        <AlertDialog
            :open="deleteVolumeConfirmOpen"
            title="删除此分卷？"
            :description="deleteVolumeTarget ? `将删除分卷「${deleteVolumeTarget.title}」，该卷下的章节会保留并移至「未分卷」。` : ''"
            confirm-label="删除分卷"
            cancel-label="取消"
            tone="danger"
            :run="confirmDeleteVolume"
            @update:open="(v) => { deleteVolumeConfirmOpen = v; }"
            @closed="deleteVolumeTarget = null"
        />

        <!-- 删除章节确认 -->
        <AlertDialog
            :open="deleteChapterConfirmOpen"
            title="删除此章节？"
            :description="deleteChapterTarget ? `将删除章节「${deleteChapterTarget.title}」及其草稿与段评，读者链接立即不可访问。` : ''"
            confirm-label="删除章节"
            cancel-label="取消"
            tone="danger"
            :run="confirmDeleteChapter"
            @update:open="(v) => { deleteChapterConfirmOpen = v; }"
            @closed="deleteChapterTarget = null"
        />

        <!-- 删除作品确认 -->
        <AlertDialog
            :open="deleteWorkConfirmOpen"
            title="确认删除这部作品？"
            :description="work ? `将删除「${work.title}」的全部卷章、草稿与评论，读者链接立即失效。` : ''"
            confirm-label="确认删除作品"
            cancel-label="取消"
            tone="danger"
            :run="confirmDeleteWork"
            @update:open="deleteWorkConfirmOpen = $event"
        />

        <!-- 移除封面确认 -->
        <AlertDialog
            :open="coverDeleteConfirmOpen"
            title="移除当前封面？"
            description="移除后作品将恢复默认文字封面，可随时重新上传。"
            confirm-label="移除封面"
            cancel-label="取消"
            tone="danger"
            :run="confirmDeleteCover"
            @update:open="coverDeleteConfirmOpen = $event"
        />

        <!-- 重置分享密钥确认 -->
        <AlertDialog
            :open="rotateShareConfirmOpen"
            title="重置私密分享密钥？"
            description="重置后旧分享链接与读者已持有的访问票据将立即失效，需要向读者发送新链接。"
            confirm-label="重置密钥"
            cancel-label="取消"
            tone="danger"
            :run="confirmRotateShareKey"
            @update:open="rotateShareConfirmOpen = $event"
        />

        <!-- 载入远端草稿二次确认（防止误点丢弃本地未保存改动，Important #24） -->
        <AlertDialog
            :open="loadRemoteConfirmOpen"
            title="载入远端最新草稿？"
            description="当前浏览器中未保存的修改将被远端版本替换，无法恢复。"
            confirm-label="载入远端草稿"
            cancel-label="保留本地修改"
            tone="danger"
            @update:open="loadRemoteConfirmOpen = $event"
            @confirm="confirmLoadRemote"
        />

        <!-- C2 独立宽 Dialog：版本历史 -->
        <ChapterHistoryDialog
            :open="historyOpen"
            :chapter-id="activeChapterId"
            :chapter-title="editTitle"
            :published-revision-id="draft?.publishedRevisionId ?? null"
            :draft-version="draft?.draftVersion ?? 1"
            :readonly-mode="isRemovedWork"
            @update:open="historyOpen = $event"
            @rolled-back="loadWorkAndToc(activeChapterId, true)"
        />

        <!-- B2 独立宽 Dialog：本地导入与核对 -->
        <ImportDialog
            v-if="work && toc"
            :open="importOpen"
            :work-id="work.id"
            :toc-version="toc.tocVersion"
            :volumes="toc.volumes"
            @update:open="importOpen = $event"
            @imported="refreshTocOnly(activeChapterId)"
            @refresh-toc="refreshTocOnly(activeChapterId)"
        />
    </div>
</template>

<style scoped>
.ns-page {
    container-type: size;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100vh;
    background: var(--bg-main);
    color: var(--text-main);
    font-family: var(--font-ui);
    overflow: hidden;
}

.ns-center-state {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
}

.ns-muted {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.ns-sep {
    color: var(--text-muted);
    opacity: 0.65;
    flex-shrink: 0;
}

/* 常驻固定高状态轨（0px 垂直位移） */
.ns-status-rail {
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

.ns-status-rail--panel {
    border-radius: var(--radius-panel) var(--radius-panel) 0 0;
}

.ns-status-rail--warning {
    background: var(--status-warning-bg);
    border-bottom-color: var(--status-warning-border);
    box-shadow: inset 3px 0 0 var(--status-warning);
    color: var(--text-main);
}

.ns-status-rail--danger {
    background: var(--status-danger-bg);
    border-bottom-color: var(--status-danger-border);
    box-shadow: inset 3px 0 0 var(--status-danger);
    color: var(--text-main);
}

.ns-status-rail__left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex: 1;
}

.ns-status-rail__copy {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    font-variant-numeric: tabular-nums;
}

.ns-status-rail__copy strong {
    font-weight: 600;
    color: var(--text-main);
    flex-shrink: 0;
}

.ns-status-rail__copy span {
    overflow: hidden;
    text-overflow: ellipsis;
}

.ns-status-rail__copy--quiet {
    color: var(--text-secondary);
}

.ns-status-rail__actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
}

.ns-rail-icon {
    width: 15px;
    height: 15px;
    flex-shrink: 0;
}

.ns-rail-icon--danger {
    color: var(--status-danger);
}

.ns-rail-icon--warning {
    color: var(--status-warning);
}

.ns-rail-btn {
    height: 26px;
    padding-inline: 8px;
    font-size: var(--text-2xs);
}

.ns-saved-stamp {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.ns-dot {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    flex-shrink: 0;
}

.ns-dot--success {
    background: var(--status-success);
}

.ns-dot--warning {
    background: var(--status-warning);
}

.ns-dot--neutral {
    background: var(--text-muted);
    opacity: 0.6;
}

.ns-empty-actions {
    display: flex;
    align-items: center;
    gap: 8px;
}

.ns-count {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    flex-shrink: 0;
}

/* 视图 1：写作工作台。顶栏、目录、状态轨与固定工具条直接落在页面底色上、不画分隔线；只有稿面与当前章的笺是素白的。 */
.ns-workbench {
    flex: 1;
    min-height: 0;
    display: flex;
}

.ns-tree {
    flex-shrink: 0;
    width: 264px;
    min-height: 0;
    overflow: hidden;
    transition: width var(--motion-layout) var(--ease-layout);
}

.ns-tree__inner {
    width: 264px;
    height: 100%;
    transition:
        transform var(--motion-layout) var(--ease-layout),
        opacity var(--motion-move) var(--ease-layout);
}

.ns-workbench.is-tree-collapsed .ns-tree {
    width: 0;
}

.ns-workbench.is-tree-collapsed .ns-tree__inner {
    transform: translateX(calc(var(--space-4) * -1));
    opacity: 0;
    pointer-events: none;
}

.ns-editor-col {
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
}

/* 固定工具条在状态轨下方，与稿面等宽，目录收起时同步从 720 加宽到 760。 */
.ns-toolbar {
    flex-shrink: 0;
    padding: 0 var(--space-6) var(--space-2);
}

.ns-toolbar__card {
    width: min(720px, 100%);
    margin-inline: auto;
    padding: var(--space-1) var(--space-2);
    background-color: var(--page-surface, var(--bg-panel));
    border: var(--border-w) solid color-mix(in srgb, var(--page-ink, var(--text-main)) 10%, transparent);
    border-radius: var(--radius-control);
    box-shadow: var(--shell-card-shadow);
    transition: width var(--motion-layout) var(--ease-layout);
}

.ns-toolbar--focus .ns-toolbar__card {
    width: min(760px, 100%);
}

.ns-paper-scroll {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow-x: hidden;
    overflow-y: auto;
    padding: var(--space-3) var(--space-6) 64px;
    scroll-padding-block: var(--space-7);
}

.ns-workbench.is-compact .ns-paper-scroll {
    padding: var(--space-3) var(--space-3) var(--space-7);
}

/* 手机：触控工具条吸在稿面底部；软键盘弹出时整条上抬到键盘上方，下方让出的高度由稿面的底内边距补回。 */
.ns-dock {
    flex-shrink: 0;
    padding-bottom: env(safe-area-inset-bottom);
    background-color: color-mix(in srgb, var(--page-surface, var(--bg-panel)) 48%, var(--bg-main));
    border-top: var(--border-w) solid var(--divider);
    transition: transform var(--motion-fast) var(--ease-layout);
}

.ns-drawer-foot {
    width: 100%;
    display: flex;
    align-items: center;
    gap: var(--space-3);
}

@media (prefers-reduced-motion: reduce) {
    .ns-tree,
    .ns-tree__inner,
    .ns-toolbar__card,
    .ns-dock {
        transition-duration: 0.01ms;
    }
}

/* 视图 2 & 3 居中容器 */
.ns-center-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 20px 24px 36px;
    scrollbar-gutter: stable;
}

.ns-toc-wrap {
    width: min(960px, 100%);
    margin: 0 auto;
}

.ns-settings-wrap {
    width: min(780px, 100%);
    margin: 0 auto;
}

.ns-panel {
    background: var(--bg-panel);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-panel);
    box-shadow: var(--shell-card-shadow);
    overflow: hidden;
}

/* 目录总表 */
.ns-toc-head {
    height: 36px;
    padding: 0 20px;
    border-bottom: 1px solid var(--divider);
    display: grid;
    grid-template-columns: minmax(0, 1fr) 136px 88px 124px 96px;
    align-items: center;
    gap: 12px;
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.ns-align-right {
    text-align: right;
}

.ns-vol-block + .ns-vol-block {
    border-top: 1px solid var(--divider);
}

.ns-vol-bar {
    height: 40px;
    padding: 0 16px 0 18px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    background: color-mix(in srgb, var(--bg-subtle) 55%, var(--bg-panel));
    cursor: pointer;
}

.ns-vol-bar:hover {
    background: var(--bg-hover);
}

.ns-vol-bar__left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.ns-vol-chev {
    width: 14px;
    height: 14px;
    color: var(--text-muted);
    flex-shrink: 0;
}

.ns-vol-title {
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.ns-vol-cnt {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.ns-vol-bar__right {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
}

.ns-ch-list {
    list-style: none;
    margin: 0;
    padding: 4px 0;
}

.ns-ch-row {
    height: 44px;
    padding: 0 20px;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 136px 88px 124px 96px;
    align-items: center;
    gap: 12px;
    border-top: 1px solid color-mix(in srgb, var(--divider) 65%, transparent);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.ns-ch-row:first-child {
    border-top: 0;
}

.ns-ch-row:hover {
    background: var(--bg-hover);
}

.ns-ch-title {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.ns-ch-link {
    border: 0;
    background: transparent;
    padding: 0;
    color: var(--text-main);
    font-family: inherit;
    font-size: var(--text-sm);
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    text-align: left;
}

.ns-ch-link:hover {
    color: var(--accent-text);
}

.ns-ch-status {
    display: flex;
    align-items: center;
    gap: 6px;
}

.ns-ch-ver {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.ns-ch-num {
    text-align: right;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
}

.ns-ch-time {
    font-size: var(--text-xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.ns-ch-act {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 2px;
}

/* 作品设置 */
.ns-settings-body {
    padding: 20px 24px 24px;
    display: flex;
    flex-direction: column;
    gap: 22px;
}

.ns-section {
    display: flex;
    flex-direction: column;
    gap: 14px;
}

.ns-section + .ns-section {
    padding-top: 18px;
    border-top: 1px solid var(--divider);
}

.ns-section__title {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--text-main);
}

.ns-basic-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 128px;
    gap: 24px;
    align-items: start;
}

.ns-form-stack {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
}

.ns-two-col {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
}

.ns-input-wrap {
    display: flex;
    align-items: center;
    gap: 8px;
}

.ns-cover-col {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
}

.ns-cover-col__label {
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.ns-file-hidden {
    display: none;
}

.ns-cover-actions {
    display: flex;
    align-items: center;
    gap: 6px;
}

.ns-cover-hint {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    text-align: center;
    line-height: 1.4;
}

.ns-vis-radio {
    grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
}

/* 常驻 38px 分享链接槽（0px 位移） */
.ns-share-slot {
    height: 38px;
    padding: 0 12px;
    border-radius: var(--radius-control);
    border: 1px solid var(--border-color);
    background: var(--bg-subtle);
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: var(--text-xs);
}

.ns-share-slot.is-muted {
    border-style: dashed;
    background: transparent;
}

.ns-share-slot__label {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    flex-shrink: 0;
}

.ns-share-slot__url {
    flex: 1;
    min-width: 0;
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.ns-share-slot__note {
    font-size: var(--text-xs);
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.ns-danger-row__title {
    font-size: var(--text-sm);
    font-weight: 500;
    color: var(--text-main);
}

.ns-danger-row__sub {
    margin-top: 2px;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.ns-danger-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
}

.ns-removed-pop {
    width: 280px;
    padding: 4px 2px;
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.ns-removed-pop__title {
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--status-danger);
}

.ns-removed-pop__reason {
    margin: 0;
    font-size: var(--text-xs);
    line-height: 1.55;
    color: var(--text-main);
}

.ns-removed-pop__meta {
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.ns-pub-body {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.ns-pub-summary {
    margin: 0;
    font-size: var(--text-sm);
    line-height: 1.6;
    color: var(--text-secondary);
}

/* 窄屏适配（390px） */
@media (max-width: 780px) {

    .ns-toc-head {
        display: none;
    }

    .ns-ch-row {
        height: auto;
        padding: 10px 14px;
        grid-template-columns: minmax(0, 1fr) auto;
        row-gap: 4px;
    }

    .ns-ch-num,
    .ns-ch-time {
        display: none;
    }

    .ns-basic-grid,
    .ns-two-col {
        grid-template-columns: minmax(0, 1fr);
    }

    .ns-vis-radio {
        grid-template-columns: minmax(0, 1fr) !important;
    }
}

.ns-hidden-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
}

.ns-hidden-muted {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
    line-height: 1.6;
}

.ns-hidden-err {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--status-danger);
}

.ns-hidden-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.ns-hidden-item {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 12px;
    border: 1px solid var(--divider);
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
}

.ns-hidden-item__main {
    min-width: 0;
    flex: 1;
}

.ns-hidden-item__meta {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: var(--text-xs);
    color: var(--text-muted);
    margin-bottom: 4px;
}

.ns-hidden-item__body {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--text-main);
    line-height: 1.5;
    white-space: pre-wrap;
    word-break: break-word;
}
</style>
