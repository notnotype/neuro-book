<script setup lang="ts">
import {Button, EmptyState, Popover, SegmentedControl, SidePanel, Tabs} from "@notnotype/nb-ui/components";
import type {SegmentedControlOption, SegmentedControlValue, TabsItem} from "@notnotype/nb-ui/components";
import {
    novelsPagePath,
    type CommentThreadItem,
    type PublicChapterResponse,
    type RenderedBlock,
    type TocChapterItem,
    type TocResponse,
    type WorkDetail,
} from "@notnotype/nb-site-novels-contract/constants";
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from "vue";
import {useRoute, useRouter} from "vue-router";

import {useAppContext} from "../app-context";
import AppShell from "../components/AppShell.vue";
import ChapterFolio from "../components/ChapterFolio.vue";
import CommentThreadList from "../components/CommentThreadList.vue";
import SanitizedBlockHtml from "../components/SanitizedBlockHtml.vue";
import {
    consumePendingCommentDraft,
    readReaderPrefs,
    savePendingCommentDraft,
    writeReaderPrefs,
    type FolioStyle,
    type ReadingMode,
} from "../host/storage";
import {
    findAnchorPageIndex,
    paginateMeasuredBlocks,
    shouldHandleReaderArrowKey,
    stripHtmlToText,
    type MeasuredBlock,
    type PageSheet,
} from "../reader/pagination";
import {useNovelsText} from "../text";

const ctx = useAppContext();
const t = useNovelsText();
const route = useRoute();
const router = useRouter();

const workId = computed(() => String(route.params.workId ?? ""));
const chapterId = computed(() => String(route.params.chapterId ?? ""));

const work = ref<WorkDetail | null>(null);
const toc = ref<TocResponse | null>(null);
const chapter = ref<PublicChapterResponse | null>(null);
const paragraphCounts = ref<Record<string, number>>({});
const detachedCount = ref(0);
const loading = ref(true);
const errorMsg = ref("");

// 阅读偏好（桌面与手机 Aa 浮层共用，持久化 localStorage）
const initialPrefs = readReaderPrefs(ctx.storage);
const readingMode = ref<ReadingMode>(initialPrefs.mode);
const folioStyle = ref<FolioStyle>(initialPrefs.folio);
const fontSize = ref<number>(initialPrefs.fontSize);
const showBubbles = ref<boolean>(initialPrefs.showBubbles);

// 视口宽度与分页状态
const viewportWidth = ref(typeof window !== "undefined" ? window.innerWidth : 1440);
const pageIndex = ref(0);
const turnDirection = ref<"forward" | "backward">("forward");
const measureRef = ref<HTMLElement | null>(null);
const measuredHeights = ref<Record<number, number>>({});
const settingsOpen = ref(false);
const mobileEmptyTapKey = ref<string | null>(null);

// 抽屉状态：paragraph | detached | chapter | toc
const drawerOpen = ref(false);
const drawerKind = ref<"paragraph" | "detached" | "chapter" | "toc">("paragraph");
const activeParagraphKey = ref<string | null>(null);
const activeParagraphQuote = ref<string>("");

// 段评 / 历史段评 / 章评数据
const paragraphThreads = ref<CommentThreadItem[]>([]);
const paragraphCursor = ref<string | null>(null);
const paragraphLoading = ref(false);
const paragraphDraft = ref("");
const paragraphSubmitting = ref(false);
const paragraphStatus = ref("");
const paragraphStatusTone = ref<"neutral" | "error" | "warning">("neutral");
const revisionOutdated = ref(false);

const chapterThreads = ref<CommentThreadItem[]>([]);
const chapterCommentsTotal = ref(0);
const chapterCursor = ref<string | null>(null);
const chapterDraft = ref("");
const chapterSubmitting = ref(false);
const chapterStatus = ref("");
const chapterStatusTone = ref<"neutral" | "error">("neutral");

const detachedThreads = ref<CommentThreadItem[]>([]);
const detachedCursor = ref<string | null>(null);
const endCommentTab = ref<string>("chapter");

let loadSeq = 0;
let activeAbort: AbortController | null = null;
let pendingChapterEntryPage: "first" | "last" = "first";

const isMobile = computed(() => viewportWidth.value < 768);
const effectiveReadingMode = computed<ReadingMode>(() => {
    if (readingMode.value === "scroll") return "scroll";
    if (isMobile.value) return "paged-single";
    if (readingMode.value === "paged-spread") {
        // 视口 < 1160px 或段评抽屉展开时自动退回单页居中
        return viewportWidth.value >= 1160 && !drawerOpen.value ? "paged-spread" : "paged-single";
    }
    return "paged-single";
});

const allPublishedChapters = computed<TocChapterItem[]>(() =>
    (toc.value?.chapters ?? []).filter((c) => c.status === "published"),
);

const currentChapterIndex = computed(() => allPublishedChapters.value.findIndex((c) => c.id === chapterId.value));
const prevChapter = computed(() => (currentChapterIndex.value > 0 ? allPublishedChapters.value[currentChapterIndex.value - 1]! : null));
const nextChapter = computed(() =>
    currentChapterIndex.value >= 0 && currentChapterIndex.value < allPublishedChapters.value.length - 1
        ? allPublishedChapters.value[currentChapterIndex.value + 1]!
        : null,
);

const modeOptions = computed<SegmentedControlOption[]>(() =>
    isMobile.value
        ? [
              {value: "scroll", label: t("reader.modeScroll")},
              {value: "paged-single", label: t("reader.modeSingle")},
          ]
        : [
              {value: "scroll", label: t("reader.modeScroll")},
              {value: "paged-single", label: t("reader.modeSingle")},
              {value: "paged-spread", label: t("reader.modeSpread")},
          ],
);

const folioOptions = computed<SegmentedControlOption[]>(() => [
    {value: "centered", label: t("reader.folioCentered")},
    {value: "left", label: t("reader.folioLeft")},
]);

const fontSizeOptions: SegmentedControlOption[] = [
    {value: 16, label: "16"},
    {value: 17, label: "17"},
    {value: 19, label: "19"},
    {value: 21, label: "21"},
];

const bubbleOptions = computed<SegmentedControlOption[]>(() => [
    {value: "on", label: t("reader.bubblesOn")},
    {value: "off", label: t("reader.bubblesOff")},
]);

const endCommentTabs = computed<TabsItem[]>(() => [
    {value: "chapter", label: `${t("reader.chapterCommentsTab")}（${chapterCommentsTotal.value}）`},
    {value: "detached", label: t("reader.detachedCommentsTab", {count: detachedCount.value})},
]);

function persistPrefs(): void {
    writeReaderPrefs(ctx.storage, {
        mode: readingMode.value,
        folio: folioStyle.value,
        fontSize: fontSize.value,
        showBubbles: showBubbles.value,
    });
}

function setMode(v: SegmentedControlValue): void {
    if (v === "scroll" || v === "paged-single" || v === "paged-spread") {
        // 宽屏首次从滚动切入分页时优先提供所选档位
        readingMode.value = v;
        persistPrefs();
        void nextTick(measureBlocks);
    }
}

function setFolio(v: SegmentedControlValue): void {
    if (v === "centered" || v === "left") {
        folioStyle.value = v;
        persistPrefs();
        void nextTick(measureBlocks);
    }
}

function setFontSize(v: SegmentedControlValue): void {
    const n = Number(v);
    if ([16, 17, 19, 21].includes(n)) {
        const anchor = currentPageAnchor();
        fontSize.value = n;
        persistPrefs();
        void nextTick(() => {
            measureBlocks();
            pageIndex.value = findAnchorPageIndex(pages.value, anchor);
        });
    }
}

function setBubbles(v: SegmentedControlValue): void {
    showBubbles.value = v === "on";
    persistPrefs();
}

const measuredBlocks = computed<MeasuredBlock[]>(() => {
    const blocks = chapter.value?.blocks ?? [];
    return blocks.map((block, index) => {
        const plain = stripHtmlToText(block.renderedHtml);
        return {
            block,
            index,
            heightPx: measuredHeights.value[index] ?? Math.max(44, Math.ceil(plain.length / 26) * (fontSize.value * 1.92) + 18),
        };
    });
});

const pages = computed<PageSheet[]>(() => {
    const pageBodyHeightPx = isMobile.value ? 520 : 620;
    const folioHeightPx = folioStyle.value === "centered" ? 168 : 124;
    return paginateMeasuredBlocks(measuredBlocks.value, {
        pageBodyHeightPx,
        folioHeightPx,
        blockGapPx: 16,
    });
});

const spreadPairs = computed<Array<{left: PageSheet; right: PageSheet | null}>>(() => {
    const list = pages.value;
    const pairs: Array<{left: PageSheet; right: PageSheet | null}> = [];
    for (let i = 0; i < list.length; i += 2) {
        pairs.push({left: list[i]!, right: list[i + 1] ?? null});
    }
    return pairs;
});

const currentSinglePage = computed<PageSheet | null>(() => pages.value[pageIndex.value] ?? pages.value[0] ?? null);
const currentSpreadIndex = computed(() => Math.floor(pageIndex.value / 2));
const currentSpread = computed(() => spreadPairs.value[currentSpreadIndex.value] ?? spreadPairs.value[0] ?? null);

function currentPageAnchor(): {paragraphKey?: string | null; blockIndex?: number} {
    const first = pages.value[pageIndex.value]?.items[0];
    if (!first) return {};
    return {paragraphKey: first.block.paragraphKey, blockIndex: first.blockIndex};
}

function measureBlocks(): void {
    const el = measureRef.value;
    if (!el) return;
    const children = el.querySelectorAll<HTMLElement>("[data-measure-index]");
    if (children.length === 0) return;
    const next: Record<number, number> = {};
    for (const node of children) {
        const idx = Number(node.dataset.measureIndex);
        const rect = node.getBoundingClientRect();
        if (Number.isInteger(idx) && rect.height > 0) {
            next[idx] = Math.ceil(rect.height);
        }
    }
    if (Object.keys(next).length > 0) {
        measuredHeights.value = next;
    }
}

function stepForward(): void {
    turnDirection.value = "forward";
    if (effectiveReadingMode.value === "paged-spread") {
        const nextIdx = (currentSpreadIndex.value + 1) * 2;
        if (nextIdx < pages.value.length) {
            pageIndex.value = nextIdx;
            return;
        }
    } else if (effectiveReadingMode.value === "paged-single") {
        if (pageIndex.value + 1 < pages.value.length) {
            pageIndex.value += 1;
            return;
        }
    }
    if (nextChapter.value && work.value) {
        pendingChapterEntryPage = "first";
        void router.push(novelsPagePath.chapter(work.value.id, nextChapter.value.id));
    }
}

function stepBackward(): void {
    turnDirection.value = "backward";
    if (effectiveReadingMode.value === "paged-spread") {
        const prevIdx = (currentSpreadIndex.value - 1) * 2;
        if (prevIdx >= 0) {
            pageIndex.value = prevIdx;
            return;
        }
    } else if (effectiveReadingMode.value === "paged-single") {
        if (pageIndex.value > 0) {
            pageIndex.value -= 1;
            return;
        }
    }
    if (prevChapter.value && work.value) {
        pendingChapterEntryPage = "last";
        void router.push(novelsPagePath.chapter(work.value.id, prevChapter.value.id));
    }
}

function onKeydown(event: KeyboardEvent): void {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    if (!shouldHandleReaderArrowKey(event, drawerOpen.value || settingsOpen.value)) return;
    if (effectiveReadingMode.value === "scroll") return;
    event.preventDefault();
    if (event.key === "ArrowRight") stepForward();
    else stepBackward();
}

async function loadChapterData(): Promise<void> {
    if (activeAbort) activeAbort.abort();
    const ac = new AbortController();
    activeAbort = ac;
    const mySeq = ++loadSeq;
    loading.value = true;
    errorMsg.value = "";
    revisionOutdated.value = false;

    const [workRes, tocRes, chRes, countsRes, chCommentsRes, detachedRes] = await Promise.all([
        ctx.api.getWork(workId.value, ac.signal),
        ctx.api.getWorkToc(workId.value, false, ac.signal),
        ctx.api.getChapterPublished(chapterId.value, ac.signal),
        ctx.api.getParagraphCounts(chapterId.value, ac.signal),
        ctx.api.listChapterComments(chapterId.value, {detached: false}, ac.signal),
        ctx.api.listChapterComments(chapterId.value, {detached: true}, ac.signal),
    ]);

    if (mySeq !== loadSeq) return;
    loading.value = false;

    if (!chRes.ok) {
        chapter.value = null;
        errorMsg.value = ctx.formatFailure(chRes.failure);
        return;
    }
    if (!workRes.ok) {
        chapter.value = null;
        errorMsg.value = ctx.formatFailure(workRes.failure);
        return;
    }

    work.value = workRes.value;
    if (tocRes.ok) toc.value = tocRes.value;
    chapter.value = chRes.value;
    if (countsRes.ok) {
        paragraphCounts.value = {...countsRes.value.counts};
        detachedCount.value = countsRes.value.detachedCount;
    } else {
        paragraphCounts.value = {};
        detachedCount.value = 0;
    }
    if (chCommentsRes.ok) {
        chapterThreads.value = [...chCommentsRes.value.items];
        chapterCommentsTotal.value = chCommentsRes.value.total;
        chapterCursor.value = chCommentsRes.value.nextCursor;
    }
    if (detachedRes.ok) {
        detachedThreads.value = [...detachedRes.value.items];
        detachedCursor.value = detachedRes.value.nextCursor;
    }

    const restoredChapterDraft = consumePendingCommentDraft(ctx.sessionStorage, `chapter:${chapterId.value}`);
    if (restoredChapterDraft !== null) {
        chapterDraft.value = restoredChapterDraft;
    }

    await nextTick();
    measureBlocks();
    pageIndex.value = pendingChapterEntryPage === "last" ? Math.max(0, pages.value.length - 1) : 0;
    pendingChapterEntryPage = "first";
}

async function openParagraphDrawer(block: RenderedBlock): Promise<void> {
    if (!block.paragraphKey) return;
    activeParagraphKey.value = block.paragraphKey;
    activeParagraphQuote.value = stripHtmlToText(block.renderedHtml).slice(0, 120);
    drawerKind.value = "paragraph";
    drawerOpen.value = true;
    paragraphStatus.value = "";
    revisionOutdated.value = false;
    mobileEmptyTapKey.value = null;

    const restored = consumePendingCommentDraft(ctx.sessionStorage, `para:${chapterId.value}:${block.paragraphKey}`);
    if (restored !== null) paragraphDraft.value = restored;

    await loadParagraphComments(false);
}

function openTocDrawer(): void {
    drawerKind.value = "toc";
    drawerOpen.value = true;
}

function openDetachedDrawer(): void {
    drawerKind.value = "detached";
    drawerOpen.value = true;
}

function openChapterCommentsDrawer(): void {
    drawerKind.value = "chapter";
    drawerOpen.value = true;
}

async function loadParagraphComments(append = false): Promise<void> {
    if (!activeParagraphKey.value) return;
    paragraphLoading.value = !append;
    const res = await ctx.api.listParagraphComments(
        chapterId.value,
        activeParagraphKey.value,
        append ? (paragraphCursor.value ?? undefined) : undefined,
    );
    paragraphLoading.value = false;
    if (!res.ok) return;
    paragraphCursor.value = res.value.nextCursor;
    paragraphThreads.value = append ? [...paragraphThreads.value, ...res.value.items] : [...res.value.items];
}

async function refreshAfterRevisionOutdated(): Promise<void> {
    const keepKey = activeParagraphKey.value;
    const keepDraft = paragraphDraft.value;
    await loadChapterData();
    if (!keepKey) return;
    const stillExists = chapter.value?.blocks.some((b) => b.paragraphKey === keepKey) ?? false;
    if (stillExists) {
        paragraphDraft.value = keepDraft;
        revisionOutdated.value = false;
        paragraphStatus.value = "已刷新至最新修订，可继续发表。";
        paragraphStatusTone.value = "neutral";
        await loadParagraphComments(false);
    } else {
        // 原段落已随改稿移除，草稿迁至章节评论并清晰提示（I7）
        chapterDraft.value = keepDraft;
        drawerOpen.value = false;
        endCommentTab.value = "chapter";
        chapterStatus.value = t("reader.anchorLostHint");
        chapterStatusTone.value = "neutral";
    }
}

async function submitParagraphComment(): Promise<void> {
    if (!activeParagraphKey.value || !chapter.value || paragraphDraft.value.trim() === "") return;
    paragraphSubmitting.value = true;
    paragraphStatus.value = "";
    const res = await ctx.api.postParagraphComment(chapterId.value, activeParagraphKey.value, {
        body: paragraphDraft.value.trim(),
        revisionId: chapter.value.revisionId,
    });
    paragraphSubmitting.value = false;
    if (!res.ok) {
        if (res.failure.kind === "code" && res.failure.code === "revision_outdated") {
            revisionOutdated.value = true;
            paragraphStatus.value = t("reader.revisionOutdated");
            paragraphStatusTone.value = "warning";
            return;
        }
        paragraphStatus.value = ctx.formatFailure(res.failure);
        paragraphStatusTone.value = "error";
        return;
    }
    paragraphDraft.value = "";
    revisionOutdated.value = false;
    paragraphStatus.value = "段评已发布";
    paragraphStatusTone.value = "neutral";
    await Promise.all([loadParagraphComments(false), refreshCounts()]);
}

async function submitParagraphReply(payload: {parentId: string; replyToCommentId?: string; body: string; onSuccess: () => void}): Promise<void> {
    if (!activeParagraphKey.value || !chapter.value) return;
    const res = await ctx.api.postParagraphComment(chapterId.value, activeParagraphKey.value, {
        body: payload.body,
        revisionId: chapter.value.revisionId,
        parentId: payload.parentId,
        replyToCommentId: payload.replyToCommentId ?? null,
    });
    if (!res.ok) {
        paragraphStatus.value = ctx.formatFailure(res.failure);
        paragraphStatusTone.value = "error";
        return;
    }
    payload.onSuccess();
    await Promise.all([loadParagraphComments(false), refreshCounts()]);
}

async function submitChapterComment(): Promise<void> {
    if (chapterDraft.value.trim() === "") return;
    chapterSubmitting.value = true;
    chapterStatus.value = "";
    const res = await ctx.api.postChapterComment(chapterId.value, {body: chapterDraft.value.trim()});
    chapterSubmitting.value = false;
    if (!res.ok) {
        chapterStatus.value = ctx.formatFailure(res.failure);
        chapterStatusTone.value = "error";
        return;
    }
    chapterDraft.value = "";
    chapterStatus.value = "章节评论已发布";
    chapterStatusTone.value = "neutral";
    await reloadChapterComments();
}

async function submitChapterOrDetachedReply(payload: {parentId: string; replyToCommentId?: string; body: string; onSuccess: () => void}): Promise<void> {
    const res = await ctx.api.postChapterComment(chapterId.value, {
        body: payload.body,
        parentId: payload.parentId,
        replyToCommentId: payload.replyToCommentId ?? null,
    });
    if (!res.ok) {
        chapterStatus.value = ctx.formatFailure(res.failure);
        chapterStatusTone.value = "error";
        return;
    }
    payload.onSuccess();
    await reloadChapterComments();
}

async function loadMoreChapterComments(): Promise<void> {
    if (!chapterCursor.value) return;
    const res = await ctx.api.listChapterComments(chapterId.value, {detached: false, cursor: chapterCursor.value});
    if (!res.ok) return;
    chapterCursor.value = res.value.nextCursor;
    chapterThreads.value = [...chapterThreads.value, ...res.value.items];
}

async function loadMoreDetachedComments(): Promise<void> {
    if (!detachedCursor.value) return;
    const res = await ctx.api.listChapterComments(chapterId.value, {detached: true, cursor: detachedCursor.value});
    if (!res.ok) return;
    detachedCursor.value = res.value.nextCursor;
    detachedThreads.value = [...detachedThreads.value, ...res.value.items];
}

async function refreshCounts(): Promise<void> {
    const countsRes = await ctx.api.getParagraphCounts(chapterId.value);
    if (countsRes.ok) {
        paragraphCounts.value = {...countsRes.value.counts};
        detachedCount.value = countsRes.value.detachedCount;
    }
}

async function reloadChapterComments(): Promise<void> {
    const [chRes, detRes] = await Promise.all([
        ctx.api.listChapterComments(chapterId.value, {detached: false}),
        ctx.api.listChapterComments(chapterId.value, {detached: true}),
    ]);
    if (chRes.ok) {
        chapterThreads.value = [...chRes.value.items];
        chapterCommentsTotal.value = chRes.value.total;
        chapterCursor.value = chRes.value.nextCursor;
    }
    if (detRes.ok) {
        detachedThreads.value = [...detRes.value.items];
        detachedCursor.value = detRes.value.nextCursor;
    }
}

async function handleCommentAction(
    kind: "delete" | "pin" | "unpin" | "hide" | "adminRemove",
    commentId: string,
    scope: "paragraph" | "chapter",
): Promise<void> {
    const res =
        kind === "delete"
            ? await ctx.api.deleteComment(commentId)
            : kind === "pin"
              ? await ctx.api.pinComment(commentId)
              : kind === "unpin"
                ? await ctx.api.unpinComment(commentId)
                : kind === "hide"
                  ? await ctx.api.hideComment(commentId)
                  : await ctx.api.adminRemoveComment(commentId, {reason: "阅读页行内下架"});
    if (!res.ok) {
        if (scope === "paragraph") {
            paragraphStatus.value = ctx.formatFailure(res.failure);
            paragraphStatusTone.value = "error";
        } else {
            chapterStatus.value = ctx.formatFailure(res.failure);
            chapterStatusTone.value = "error";
        }
        return;
    }
    if (scope === "paragraph") {
        await Promise.all([loadParagraphComments(false), refreshCounts()]);
    } else {
        await Promise.all([reloadChapterComments(), refreshCounts()]);
    }
}

function loginFromParagraph(draft: string): void {
    if (activeParagraphKey.value) {
        savePendingCommentDraft(ctx.sessionStorage, `para:${chapterId.value}:${activeParagraphKey.value}`, draft);
    }
    ctx.navigateExternal(ctx.loginUrl(route.fullPath));
}

function loginFromChapter(draft: string): void {
    savePendingCommentDraft(ctx.sessionStorage, `chapter:${chapterId.value}`, draft);
    ctx.navigateExternal(ctx.loginUrl(route.fullPath));
}

function onBlockTapMobile(block: RenderedBlock): void {
    if (!isMobile.value || !showBubbles.value || !block.paragraphKey) return;
    const cnt = paragraphCounts.value[block.paragraphKey] ?? 0;
    if (cnt > 0) return;
    mobileEmptyTapKey.value = mobileEmptyTapKey.value === block.paragraphKey ? null : block.paragraphKey;
}

function onResize(): void {
    const anchor = currentPageAnchor();
    viewportWidth.value = window.innerWidth;
    void nextTick(() => {
        measureBlocks();
        if (effectiveReadingMode.value !== "scroll") {
            pageIndex.value = findAnchorPageIndex(pages.value, anchor);
        }
    });
}

watch([workId, chapterId], () => {
    drawerOpen.value = false;
    void loadChapterData();
});

onMounted(() => {
    window.addEventListener("resize", onResize);
    window.addEventListener("keydown", onKeydown);
    void loadChapterData();
});

onBeforeUnmount(() => {
    if (activeAbort) activeAbort.abort();
    window.removeEventListener("resize", onResize);
    window.removeEventListener("keydown", onKeydown);
});
</script>

<template>
    <AppShell hide-chrome>
        <div class="reader-root novels-study-backdrop" :data-reading-mode="effectiveReadingMode">
            <!-- 极简书眉操作栏 -->
            <header class="reader-bar">
                <div class="reader-bar__left">
                    <RouterLink :to="novelsPagePath.work(workId)" class="reader-bar__back" data-reader-back>
                        ← {{ work?.title ?? t("reader.backToWork") }}
                    </RouterLink>
                </div>

                <div class="reader-bar__right">
                    <Button variant="ghost" size="sm" data-reader-toc-btn @click="openTocDrawer">
                        {{ t("reader.toc") }}
                    </Button>
                    <Button
                        v-if="effectiveReadingMode !== 'scroll'"
                        variant="ghost"
                        size="sm"
                        data-reader-chapter-comments-btn
                        @click="openChapterCommentsDrawer"
                    >
                        {{ t("reader.chapterCommentsTab") }}（{{ chapterCommentsTotal }}）
                    </Button>
                    <Button
                        v-if="detachedCount > 0"
                        variant="ghost"
                        size="sm"
                        @click="openDetachedDrawer"
                    >
                        历史段评（{{ detachedCount }}）
                    </Button>

                    <!-- 桌面与移动端共用同一份 Aa 阅读设置（滚动/单页/对开、居中/左齐双章扉、字号、段评开关） -->
                    <Popover v-model:open="settingsOpen" side="bottom" align="end">
                        <template #trigger>
                            <Button variant="subtle" size="sm" data-reader-aa-btn>Aa</Button>
                        </template>
                        <div class="reader-settings-panel" data-reader-settings>
                            <div class="reader-setting-row">
                                <span class="reader-setting-label">{{ t("reader.modeLabel") }}</span>
                                <SegmentedControl
                                    :model-value="readingMode"
                                    :options="modeOptions"
                                    size="sm"
                                    @update:model-value="setMode"
                                />
                            </div>
                            <div class="reader-setting-row">
                                <span class="reader-setting-label">{{ t("reader.folioLabel") }}</span>
                                <SegmentedControl
                                    :model-value="folioStyle"
                                    :options="folioOptions"
                                    size="sm"
                                    @update:model-value="setFolio"
                                />
                            </div>
                            <div class="reader-setting-row">
                                <span class="reader-setting-label">{{ t("reader.fontSizeLabel") }}</span>
                                <SegmentedControl
                                    :model-value="fontSize"
                                    :options="fontSizeOptions"
                                    size="sm"
                                    @update:model-value="setFontSize"
                                />
                            </div>
                            <div class="reader-setting-row">
                                <span class="reader-setting-label">{{ t("reader.bubblesLabel") }}</span>
                                <SegmentedControl
                                    :model-value="showBubbles ? 'on' : 'off'"
                                    :options="bubbleOptions"
                                    size="sm"
                                    @update:model-value="setBubbles"
                                />
                            </div>
                        </div>
                    </Popover>
                </div>
            </header>

            <div class="reader-stage">
                <p v-if="loading" class="reader-loading">{{ t("common.loading") }}</p>
                <EmptyState
                    v-else-if="errorMsg || !chapter || !work"
                    :title="errorMsg || t('errors.not_found')"
                >
                    <template #action>
                        <Button variant="primary" size="sm" @click="router.push(novelsPagePath.work(workId))">
                            {{ t("reader.backToWork") }}
                        </Button>
                    </template>
                </EmptyState>

                <template v-else>
                    <!-- 隐藏测量容器：按当前阅读字号与实际排版宽度测量每块像素高度（I8） -->
                    <div
                        ref="measureRef"
                        class="reader-measure-box"
                        :style="{fontSize: `${fontSize}px`}"
                        aria-hidden="true"
                    >
                        <div
                            v-for="(block, idx) in chapter.blocks"
                            :key="idx"
                            :data-measure-index="idx"
                            class="reader-measure-item"
                        >
                            <SanitizedBlockHtml :html="block.renderedHtml" />
                        </div>
                    </div>

                    <!-- 1. 连续滚动模式（默认） -->
                    <article
                        v-if="effectiveReadingMode === 'scroll'"
                        class="reader-paper novels-paper-sheet"
                        :style="{fontSize: `${fontSize}px`}"
                        data-reader-scroll
                    >
                        <div class="reader-running-head">
                            <span>{{ work.title }}</span>
                            <span>{{ chapter.title }}</span>
                        </div>

                        <ChapterFolio
                            :style-mode="folioStyle"
                            :chapter-number="currentChapterIndex + 1"
                            :title="chapter.title"
                            :word-count="chapter.wordCount"
                            :published-at="chapter.publishedAt"
                        />

                        <div class="reader-blocks">
                            <div
                                v-for="(block, idx) in chapter.blocks"
                                :key="block.paragraphKey ?? `blk-${idx}`"
                                class="reader-block-row"
                                :class="{'reader-block-row--active': block.paragraphKey !== null && activeParagraphKey === block.paragraphKey && drawerOpen}"
                                :data-paragraph-key="block.paragraphKey ?? undefined"
                                @click="onBlockTapMobile(block)"
                            >
                                <div class="reader-block-content">
                                    <SanitizedBlockHtml :html="block.renderedHtml" />
                                </div>

                                <!-- 页边批注按钮：有评显示数字（>=28x28 桌面，>=24x24 手机），0 评支持悬停/键盘聚焦/手机轻点两段式 -->
                                <div
                                    v-if="showBubbles && block.paragraphKey"
                                    class="reader-margin-slot"
                                    :class="{
                                        'reader-margin-slot--has-count': (paragraphCounts[block.paragraphKey] ?? 0) > 0,
                                        'reader-margin-slot--revealed': mobileEmptyTapKey === block.paragraphKey,
                                    }"
                                >
                                    <button
                                        type="button"
                                        class="reader-bubble-btn"
                                        :aria-label="(paragraphCounts[block.paragraphKey] ?? 0) > 0 ? `查看段落评论（${paragraphCounts[block.paragraphKey]} 条）` : t('reader.writeParagraphComment')"
                                        :data-para-bubble="block.paragraphKey"
                                        @click.stop="openParagraphDrawer(block)"
                                    >
                                        <span v-if="(paragraphCounts[block.paragraphKey] ?? 0) > 0" class="tabular-nums">
                                            {{ paragraphCounts[block.paragraphKey] }}
                                        </span>
                                        <span v-else>+</span>
                                    </button>
                                </div>
                            </div>
                        </div>

                        <section v-if="chapter.authorNote" class="reader-author-note">
                            <h2 class="reader-author-note__title">{{ t("reader.authorNoteTitle") }}</h2>
                            <p class="reader-author-note__body">{{ chapter.authorNote }}</p>
                        </section>

                        <nav class="reader-chapter-nav" aria-label="章节切换">
                            <Button
                                variant="secondary"
                                :disabled="!prevChapter"
                                data-reader-prev-chapter
                                @click="prevChapter && router.push(novelsPagePath.chapter(work.id, prevChapter.id))"
                            >
                                ← {{ prevChapter ? prevChapter.title : t("reader.prevChapter") }}
                            </Button>
                            <Button
                                variant="primary"
                                :disabled="!nextChapter"
                                data-reader-next-chapter
                                @click="nextChapter && router.push(novelsPagePath.chapter(work.id, nextChapter.id))"
                            >
                                {{ nextChapter ? nextChapter.title : t("reader.nextChapter") }} →
                            </Button>
                        </nav>

                        <!-- 章末评论区：Tabs 切换章节评论与改稿前历史段评 -->
                        <section class="reader-end-comments">
                            <Tabs v-model="endCommentTab" :items="endCommentTabs" />
                            <div class="reader-end-comments__body">
                                <CommentThreadList
                                    v-if="endCommentTab === 'chapter'"
                                    v-model:draft-value="chapterDraft"
                                    :threads="chapterThreads"
                                    :total="chapterCommentsTotal"
                                    :next-cursor="chapterCursor"
                                    :comments-enabled="work.commentsEnabled"
                                    :work-author-id="work.author.id"
                                    :submitting="chapterSubmitting"
                                    :status-message="chapterStatus"
                                    :status-tone="chapterStatusTone"
                                    @submit-thread="submitChapterComment"
                                    @submit-reply="submitChapterOrDetachedReply"
                                    @load-more="loadMoreChapterComments"
                                    @delete-comment="(id) => handleCommentAction('delete', id, 'chapter')"
                                    @toggle-pin="({commentId, pinned}) => handleCommentAction(pinned ? 'unpin' : 'pin', commentId, 'chapter')"
                                    @hide-comment="(id) => handleCommentAction('hide', id, 'chapter')"
                                    @admin-remove="(id) => handleCommentAction('adminRemove', id, 'chapter')"
                                    @login-with-draft="loginFromChapter"
                                />
                                <CommentThreadList
                                    v-else
                                    :threads="detachedThreads"
                                    :total="detachedCount"
                                    :next-cursor="detachedCursor"
                                    :comments-enabled="work.commentsEnabled"
                                    :work-author-id="work.author.id"
                                    :allow-new-thread="false"
                                    @submit-reply="submitChapterOrDetachedReply"
                                    @load-more="loadMoreDetachedComments"
                                    @delete-comment="(id) => handleCommentAction('delete', id, 'chapter')"
                                    @hide-comment="(id) => handleCommentAction('hide', id, 'chapter')"
                                    @admin-remove="(id) => handleCommentAction('adminRemove', id, 'chapter')"
                                />
                            </div>
                        </section>
                    </article>

                    <!-- 2. 横排分页模式（单页居中 / 宽屏双页对开） -->
                    <div
                        v-else
                        class="reader-paged-wrap"
                        :class="`reader-paged-wrap--${effectiveReadingMode}`"
                        :style="{fontSize: `${fontSize}px`}"
                        data-reader-paged
                    >
                        <button
                            type="button"
                            class="reader-edge-turn reader-edge-turn--left"
                            :aria-label="t('reader.prevPage')"
                            data-reader-prev-page
                            @click="stepBackward"
                        >
                            ‹
                        </button>

                        <Transition :name="turnDirection === 'forward' ? 'novels-turn-forward' : 'novels-turn-backward'" mode="out-in">
                            <!-- 双页对开：左页批注在左外页白，右页批注在右外页白 -->
                            <div
                                v-if="effectiveReadingMode === 'paged-spread' && currentSpread"
                                :key="`spread-${chapter.id}-${currentSpreadIndex}`"
                                class="reader-spread novels-paper-sheet"
                                data-reader-spread
                            >
                                <section class="reader-leaf reader-leaf--left">
                                    <div class="reader-running-head">
                                        <span>{{ work.title }}</span>
                                        <span class="tabular-nums">{{ currentSpread.left.pageNumber }} / {{ pages.length }}</span>
                                    </div>
                                    <ChapterFolio
                                        v-if="currentSpread.left.hasFolio"
                                        :style-mode="folioStyle"
                                        :chapter-number="currentChapterIndex + 1"
                                        :title="chapter.title"
                                        :word-count="chapter.wordCount"
                                        :published-at="chapter.publishedAt"
                                    />
                                    <div class="reader-blocks">
                                        <div
                                            v-for="(item, idx) in currentSpread.left.items"
                                            :key="`${item.blockIndex}-${idx}`"
                                            class="reader-block-row reader-block-row--margin-left"
                                        >
                                            <div
                                                v-if="showBubbles && item.block.paragraphKey && !item.isContinuation"
                                                class="reader-margin-slot reader-margin-slot--left"
                                                :class="{'reader-margin-slot--has-count': (paragraphCounts[item.block.paragraphKey] ?? 0) > 0}"
                                            >
                                                <button
                                                    type="button"
                                                    class="reader-bubble-btn"
                                                    @click="openParagraphDrawer(item.block)"
                                                >
                                                    {{ (paragraphCounts[item.block.paragraphKey] ?? 0) || "+" }}
                                                </button>
                                            </div>
                                            <div class="reader-block-content">
                                                <SanitizedBlockHtml :html="item.sliceHtml ?? item.block.renderedHtml" />
                                            </div>
                                        </div>
                                    </div>
                                </section>

                                <div class="reader-crease" aria-hidden="true" />

                                <section class="reader-leaf reader-leaf--right">
                                    <template v-if="currentSpread.right">
                                        <div class="reader-running-head">
                                            <span>{{ chapter.title }}</span>
                                            <span class="tabular-nums">{{ currentSpread.right.pageNumber }} / {{ pages.length }}</span>
                                        </div>
                                        <div class="reader-blocks">
                                            <div
                                                v-for="(item, idx) in currentSpread.right.items"
                                                :key="`${item.blockIndex}-${idx}`"
                                                class="reader-block-row"
                                            >
                                                <div class="reader-block-content">
                                                    <SanitizedBlockHtml :html="item.sliceHtml ?? item.block.renderedHtml" />
                                                </div>
                                                <div
                                                    v-if="showBubbles && item.block.paragraphKey && !item.isContinuation"
                                                    class="reader-margin-slot"
                                                    :class="{'reader-margin-slot--has-count': (paragraphCounts[item.block.paragraphKey] ?? 0) > 0}"
                                                >
                                                    <button
                                                        type="button"
                                                        class="reader-bubble-btn"
                                                        @click="openParagraphDrawer(item.block)"
                                                    >
                                                        {{ (paragraphCounts[item.block.paragraphKey] ?? 0) || "+" }}
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    </template>
                                    <div v-else class="reader-leaf-end">
                                        <p class="reader-leaf-end__hint">本章完</p>
                                        <Button
                                            v-if="nextChapter"
                                            variant="primary"
                                            size="sm"
                                            @click="stepForward"
                                        >
                                            下一章：{{ nextChapter.title }}
                                        </Button>
                                    </div>
                                </section>
                            </div>

                            <!-- 单页居中（手机恒单页、窄屏或开抽屉退单页） -->
                            <article
                                v-else-if="currentSinglePage"
                                :key="`single-${chapter.id}-${pageIndex}`"
                                class="reader-single-page novels-paper-sheet"
                                data-reader-single-page
                            >
                                <div class="reader-running-head">
                                    <span>{{ chapter.title }}</span>
                                    <span class="tabular-nums" data-reader-page-num>
                                        {{ t("reader.pageIndicator", {current: currentSinglePage.pageNumber, total: pages.length}) }}
                                    </span>
                                </div>
                                <ChapterFolio
                                    v-if="currentSinglePage.hasFolio"
                                    :style-mode="folioStyle"
                                    :chapter-number="currentChapterIndex + 1"
                                    :title="chapter.title"
                                    :word-count="chapter.wordCount"
                                    :published-at="chapter.publishedAt"
                                />
                                <div class="reader-blocks">
                                    <div
                                        v-for="(item, idx) in currentSinglePage.items"
                                        :key="`${item.blockIndex}-${idx}`"
                                        class="reader-block-row"
                                        @click="onBlockTapMobile(item.block)"
                                    >
                                        <div class="reader-block-content">
                                            <SanitizedBlockHtml :html="item.sliceHtml ?? item.block.renderedHtml" />
                                        </div>
                                        <div
                                            v-if="showBubbles && item.block.paragraphKey && !item.isContinuation"
                                            class="reader-margin-slot"
                                            :class="{
                                                'reader-margin-slot--has-count': (paragraphCounts[item.block.paragraphKey] ?? 0) > 0,
                                                'reader-margin-slot--revealed': mobileEmptyTapKey === item.block.paragraphKey,
                                            }"
                                        >
                                            <button
                                                type="button"
                                                class="reader-bubble-btn"
                                                @click.stop="openParagraphDrawer(item.block)"
                                            >
                                                {{ (paragraphCounts[item.block.paragraphKey] ?? 0) || "+" }}
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </article>
                        </Transition>

                        <button
                            type="button"
                            class="reader-edge-turn reader-edge-turn--right"
                            :aria-label="t('reader.nextPage')"
                            data-reader-next-page
                            @click="stepForward"
                        >
                            ›
                        </button>
                    </div>
                </template>
            </div>

            <!-- 复用 nb-ui SidePanel 承担段评 / 历史段评 / 目录抽屉（带焦点回位、Esc 关闭） -->
            <SidePanel
                :open="drawerOpen"
                :label="
                    drawerKind === 'paragraph'
                        ? t('reader.paragraphDrawerTitle')
                        : drawerKind === 'detached'
                          ? t('reader.detachedCommentsTab', {count: detachedCount})
                          : drawerKind === 'chapter'
                            ? t('reader.chapterCommentsTab')
                            : t('reader.toc')
                "
                width="420px"
                @update:open="drawerOpen = $event"
            >
                <div v-if="drawerKind === 'toc' && toc && work" class="drawer-toc">
                    <ul class="drawer-toc__list">
                        <li v-for="ch in allPublishedChapters" :key="ch.id">
                            <RouterLink
                                :to="novelsPagePath.chapter(work.id, ch.id)"
                                class="drawer-toc__item"
                                :class="{'drawer-toc__item--active': ch.id === chapterId}"
                                @click="drawerOpen = false"
                            >
                                <span>{{ ch.title }}</span>
                                <span class="tabular-nums">{{ ch.wordCount }} 字</span>
                            </RouterLink>
                        </li>
                    </ul>
                </div>

                <div v-else-if="drawerKind === 'detached' && work" class="drawer-body">
                    <CommentThreadList
                        :threads="detachedThreads"
                        :total="detachedCount"
                        :next-cursor="detachedCursor"
                        :comments-enabled="work.commentsEnabled"
                        :work-author-id="work.author.id"
                        :allow-new-thread="false"
                        @submit-reply="submitChapterOrDetachedReply"
                        @load-more="loadMoreDetachedComments"
                        @delete-comment="(id) => handleCommentAction('delete', id, 'chapter')"
                        @hide-comment="(id) => handleCommentAction('hide', id, 'chapter')"
                        @admin-remove="(id) => handleCommentAction('adminRemove', id, 'chapter')"
                    />
                </div>

                <div v-else-if="drawerKind === 'chapter' && work" class="drawer-body">
                    <CommentThreadList
                        v-model:draft-value="chapterDraft"
                        :threads="chapterThreads"
                        :total="chapterCommentsTotal"
                        :next-cursor="chapterCursor"
                        :comments-enabled="work.commentsEnabled"
                        :work-author-id="work.author.id"
                        :submitting="chapterSubmitting"
                        :status-message="chapterStatus"
                        :status-tone="chapterStatusTone"
                        @submit-thread="submitChapterComment"
                        @submit-reply="submitChapterOrDetachedReply"
                        @load-more="loadMoreChapterComments"
                        @delete-comment="(id) => handleCommentAction('delete', id, 'chapter')"
                        @toggle-pin="({commentId, pinned}) => handleCommentAction(pinned ? 'unpin' : 'pin', commentId, 'chapter')"
                        @hide-comment="(id) => handleCommentAction('hide', id, 'chapter')"
                        @admin-remove="(id) => handleCommentAction('adminRemove', id, 'chapter')"
                        @login-with-draft="loginFromChapter"
                    />
                </div>

                <div v-else-if="work" class="drawer-body" data-reader-paragraph-drawer>
                    <blockquote v-if="activeParagraphQuote" class="drawer-quote">
                        {{ activeParagraphQuote }}
                    </blockquote>

                    <!-- 固定高度 44px 状态轨，专门承载 409 revision_outdated 刷新操作，零位移 -->
                    <div class="drawer-fixed-rail" :data-outdated="revisionOutdated">
                        <template v-if="revisionOutdated">
                            <span class="drawer-fixed-rail__text">{{ t("reader.revisionOutdated") }}</span>
                            <Button variant="primary" size="sm" data-reader-refresh-revision @click="refreshAfterRevisionOutdated">
                                {{ t("reader.revisionRefresh") }}
                            </Button>
                        </template>
                        <span v-else-if="paragraphStatus" class="drawer-fixed-rail__text" :data-tone="paragraphStatusTone">
                            {{ paragraphStatus }}
                        </span>
                    </div>

                    <CommentThreadList
                        v-model:draft-value="paragraphDraft"
                        :threads="paragraphThreads"
                        :next-cursor="paragraphCursor"
                        :loading="paragraphLoading"
                        :comments-enabled="work.commentsEnabled"
                        :work-author-id="work.author.id"
                        :submitting="paragraphSubmitting"
                        @submit-thread="submitParagraphComment"
                        @submit-reply="submitParagraphReply"
                        @load-more="loadParagraphComments(true)"
                        @delete-comment="(id) => handleCommentAction('delete', id, 'paragraph')"
                        @toggle-pin="({commentId, pinned}) => handleCommentAction(pinned ? 'unpin' : 'pin', commentId, 'paragraph')"
                        @hide-comment="(id) => handleCommentAction('hide', id, 'paragraph')"
                        @admin-remove="(id) => handleCommentAction('adminRemove', id, 'paragraph')"
                        @login-with-draft="loginFromParagraph"
                    />
                </div>
            </SidePanel>
        </div>
    </AppShell>
</template>

<style scoped>
.reader-root {
    min-height: 100vh;
    display: flex;
    flex-direction: column;
}

.reader-bar {
    position: sticky;
    top: 0;
    z-index: 25;
    height: 44px;
    padding: 0 20px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    border-bottom: var(--border-w) solid var(--border-color);
    background: color-mix(in srgb, var(--bg-main) 88%, transparent);
    backdrop-filter: blur(8px);
}

.reader-bar__back {
    color: var(--text-secondary);
    text-decoration: none;
    font-size: var(--text-xs);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.reader-bar__back:hover {
    color: var(--text-main);
}

.reader-bar__right {
    display: flex;
    align-items: center;
    gap: 6px;
}

.reader-settings-panel {
    width: 280px;
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.reader-setting-row {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.reader-setting-label {
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.reader-stage {
    flex: 1;
    position: relative;
    padding: 20px 16px 48px;
    display: flex;
    justify-content: center;
}

.reader-loading {
    color: var(--text-secondary);
    padding: 40px 0;
}

.reader-measure-box {
    position: fixed;
    left: -99999px;
    top: 0;
    width: min(620px, calc(100vw - 96px));
    visibility: hidden;
    pointer-events: none;
}

.reader-paper {
    width: 100%;
    max-width: 780px;
    padding: 24px 56px 40px;
}

@media (max-width: 768px) {
    .reader-paper {
        padding: 18px 20px 32px;
    }
}

.reader-running-head {
    height: 30px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    font-size: var(--text-xs);
    color: var(--text-muted);
    margin-bottom: 12px;
}

.reader-blocks {
    display: flex;
    flex-direction: column;
    gap: 16px;
}

.reader-block-row {
    position: relative;
    display: flex;
    align-items: flex-start;
    gap: 10px;
}

.reader-block-row--active {
    background: color-mix(in srgb, var(--accent-primary) 7%, transparent);
    border-radius: 4px;
}

.reader-block-content {
    flex: 1;
    min-width: 0;
}

.reader-margin-slot {
    width: 32px;
    flex-shrink: 0;
    display: flex;
    justify-content: flex-end;
    opacity: 0;
    transition: opacity var(--motion-fast, 140ms) ease;
}

.reader-margin-slot--left {
    justify-content: flex-start;
}

.reader-margin-slot--has-count,
.reader-margin-slot--revealed,
.reader-block-row:hover .reader-margin-slot,
.reader-block-row:focus-within .reader-margin-slot {
    opacity: 1;
}

.reader-bubble-btn {
    min-width: 28px;
    min-height: 28px;
    padding: 0 4px;
    border: 0;
    border-bottom: 1.5px solid var(--border-color);
    background: transparent;
    color: var(--text-muted);
    font-size: var(--text-xs);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
}

.reader-bubble-btn:hover,
.reader-bubble-btn:focus-visible {
    color: var(--accent-primary);
    border-bottom-color: var(--accent-primary);
}

@media (max-width: 768px) {
    .reader-bubble-btn {
        min-width: 24px;
        min-height: 24px;
    }
}

.reader-author-note {
    margin-top: 32px;
    padding: 14px 16px;
    border-left: 3px solid var(--accent-primary);
    background: var(--bg-surface, var(--bg-main));
    border-radius: 0 var(--radius-control) var(--radius-control) 0;
}

.reader-author-note__title {
    margin: 0 0 6px;
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-secondary);
}

.reader-author-note__body {
    margin: 0;
    white-space: pre-wrap;
    font-size: var(--text-sm);
    line-height: 1.65;
}

.reader-chapter-nav {
    margin-top: 32px;
    padding-top: 20px;
    border-top: var(--border-w) solid var(--border-color);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
}

.reader-end-comments {
    margin-top: 28px;
    padding-top: 20px;
    border-top: var(--border-w) solid var(--border-color);
}

.reader-end-comments__body {
    margin-top: 16px;
}

/* 横排分页布局 */
.reader-paged-wrap {
    width: 100%;
    max-width: 1240px;
    display: flex;
    align-items: stretch;
    justify-content: center;
    gap: 12px;
}

.reader-edge-turn {
    width: 36px;
    min-height: 44px;
    border: 0;
    background: transparent;
    color: var(--text-muted);
    font-size: 26px;
    cursor: pointer;
    flex-shrink: 0;
}

.reader-edge-turn:hover {
    color: var(--text-main);
}

.reader-spread {
    flex: 1;
    min-height: 700px;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 1px minmax(0, 1fr);
    padding: 20px 28px;
    gap: 24px;
}

.reader-crease {
    background: linear-gradient(
        to bottom,
        transparent,
        var(--border-color) 12%,
        var(--border-color) 88%,
        transparent
    );
}

.reader-leaf {
    display: flex;
    flex-direction: column;
    min-width: 0;
}

.reader-leaf-end {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
}

.reader-leaf-end__hint {
    color: var(--text-muted);
    font-family: var(--font-serif, Georgia, serif);
}

.reader-single-page {
    width: 100%;
    max-width: 720px;
    min-height: 620px;
    padding: 20px 32px;
}

@media (max-width: 768px) {
    .reader-single-page {
        padding: 16px 18px;
        min-height: 520px;
    }
    .reader-edge-turn {
        width: 24px;
        font-size: 20px;
    }
}

.drawer-toc__list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
}

.drawer-toc__item {
    display: flex;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 8px;
    border-bottom: var(--border-w) solid var(--border-color);
    text-decoration: none;
    color: var(--text-main);
}

.drawer-toc__item--active {
    color: var(--accent-primary);
    font-weight: 600;
}

.drawer-body {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.drawer-quote {
    margin: 0;
    padding: 8px 10px;
    border-left: 3px solid var(--accent-primary);
    background: var(--bg-surface, var(--bg-main));
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.drawer-fixed-rail {
    min-height: 44px;
    padding: 6px 10px;
    border-radius: var(--radius-control);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    background: var(--bg-surface, var(--bg-main));
    font-size: var(--text-xs);
}

.drawer-fixed-rail[data-outdated="true"] {
    border: var(--border-w) solid var(--accent-primary);
}

.drawer-fixed-rail__text {
    color: var(--text-secondary);
}

.drawer-fixed-rail__text[data-tone="error"] {
    color: var(--color-danger);
}

.tabular-nums {
    font-variant-numeric: tabular-nums;
}
</style>
