<script setup lang="ts">
import {
    Button,
    EmptyState,
    IconButton,
    Popover,
    SegmentedControl,
    Tabs,
    Textarea,
} from "@notnotype/nb-ui/components";
import type {SegmentedControlValue, TabsItem} from "@notnotype/nb-ui/components";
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
    readReadingPosition,
    savePendingCommentDraft,
    writeReaderPrefs,
    writeReadingPosition,
    type FolioStyle,
    type ReadingMode,
} from "../host/storage";
import {
    findAnchorPageIndex,
    paginateMeasuredBlocks,
    shouldHandleReaderArrowKey,
    stripHtmlToText,
    type MeasuredBlock,
    type PageBlockSlice,
    type PageSheet,
} from "../reader/pagination";
import {useNovelsText} from "../text";
const ctx = useAppContext();
const t = useNovelsText();
const route = useRoute();
const router = useRouter();

const workId = computed(() => String(route.params.workId ?? ""));
const chapterId = computed(() => String(route.params.chapterId ?? ""));

const prefs = ref(readReaderPrefs(ctx.storage));
const work = ref<WorkDetail | null>(null);
const chapter = ref<PublicChapterResponse | null>(null);
const toc = ref<TocResponse | null>(null);
const paragraphCounts = ref<Record<string, number>>({});
const serverDetachedCount = ref(0);
const loading = ref(true);
const errorMsg = ref("");
const rootEl = ref<HTMLElement | null>(null);
const scrollStageEl = ref<HTMLElement | null>(null);
const pagedMeasureEl = ref<HTMLElement | null>(null);
const pagedLeafEl = ref<HTMLElement | null>(null);
const containerWidth = ref(1440);
const containerHeight = ref(860);
const measuredHeights = ref<Record<number, number>>({});
const scrollProgress = ref(0);
const chapterDirection = ref<"next" | "prev">("next");
const turnDirection = ref<"forward" | "backward">("forward");
const pageIndex = ref(0);
const creasePulse = ref(false);
let creaseTimer: ReturnType<typeof setTimeout> | null = null;
let posSaveTimer: ReturnType<typeof setTimeout> | null = null;

// 抽屉与浮层状态（唯一停靠抽屉，底面 --bg-sidebar）
type DrawerMode = "closed" | "paragraph" | "chapter" | "detached" | "toc";
const drawerMode = ref<DrawerMode>("closed");
const activeParagraphKey = ref<string | null>(null);
const mobileEmptyParagraphKey = ref<string | null>(null);
const settingsOpen = ref(false);
const mobileSettingsOpen = ref(false);

// 段评数据
const paraThreads = ref<CommentThreadItem[]>([]);
const paraTotal = ref(0);
const paraCursor = ref<string | null>(null);
const paraLoading = ref(false);
const paraLoadingMore = ref(false);
const paraListError = ref("");
const paraDraft = ref("");
const paraSubmitting = ref(false);
const paraStatus = ref("");
const paraStatusTone = ref<"neutral" | "warning" | "error">("neutral");
const paraOutdated = ref(false);

// 章末评论与改稿前段评（连续滚动底部 + 分页抽屉入口）
const endTab = ref<string>("chapter");
const chapterThreads = ref<CommentThreadItem[]>([]);
const chapterCommentsTotal = ref(0);
const chapterCommentsCursor = ref<string | null>(null);
const chapterCommentsLoading = ref(false);
const chapterCommentsLoadingMore = ref(false);
const chapterCommentsError = ref("");
const chapterCommentDraft = ref("");
const chapterCommentSubmitting = ref(false);
const chapterCommentStatus = ref("");
const chapterCommentStatusTone = ref<"neutral" | "error">("neutral");

const detachedThreads = ref<CommentThreadItem[]>([]);
const detachedTotal = ref(0);
const detachedCursor = ref<string | null>(null);
const detachedLoading = ref(false);
const detachedLoadingMore = ref(false);
const detachedError = ref("");

let loadSeq = 0;
let paraLoadSeq = 0;
let chapterCommentsSeq = 0;
let detachedSeq = 0;
let pendingJumpToLastPage = false;
const paraDraftsByKey = new Map<string, string>();
let controller: AbortController | null = null;
let resizeObserver: ResizeObserver | null = null;
const isPaged = computed(() => prefs.value.mode !== "scroll");
const isMobile = computed(() => containerWidth.value <= 640);
const drawerOpen = computed(() => drawerMode.value !== "closed");

// 对开阈值对齐定稿与 Spec：1160px（Important #9）
const canSpread = computed(() => containerWidth.value >= 1160);
const effectiveSpread = computed(
    () => prefs.value.mode === "paged-spread" && canSpread.value && !drawerOpen.value,
);
const stepSize = computed(() => (effectiveSpread.value ? 2 : 1));

const modeOptions = computed(() =>
    canSpread.value
        ? [
              {value: "scroll", label: "滚动"},
              {value: "paged-single", label: "单页"},
              {value: "paged-spread", label: "双页"},
          ]
        : [
              {value: "scroll", label: "滚动"},
              {value: "paged-single", label: "单页"},
          ],
);

const fontSizeOptions = [
    {value: 16, label: "16"},
    {value: 17, label: "17"},
    {value: 19, label: "19"},
    {value: 21, label: "21"},
];

const folioOptions = [
    {value: "left", label: "左齐轻扉"},
    {value: "centered", label: "居中典籍"},
];

const publishedChapters = computed<TocChapterItem[]>(() =>
    (toc.value?.chapters ?? []).filter((c) => c.status === "published"),
);

const currentChapterIndex = computed(() =>
    publishedChapters.value.findIndex((c) => c.id === chapterId.value),
);

const prevChapter = computed<TocChapterItem | null>(() => {
    const idx = currentChapterIndex.value;
    return idx > 0 ? publishedChapters.value[idx - 1] ?? null : null;
});

const nextChapter = computed<TocChapterItem | null>(() => {
    const idx = currentChapterIndex.value;
    return idx >= 0 && idx + 1 < publishedChapters.value.length
        ? publishedChapters.value[idx + 1] ?? null
        : null;
});

const workTitle = computed(() => work.value?.title ?? t("reader.backToWork"));
const workAuthorId = computed(() => work.value?.author.id ?? 0);
const commentsEnabled = computed(() => work.value?.commentsEnabled ?? true);

const chapterVolumeTitle = computed(() => {
    const volId = chapter.value?.volumeId ?? null;
    if (!volId || !toc.value) return null;
    return toc.value.volumes.find((v) => v.id === volId)?.title ?? null;
});
const tocVolumeGroups = computed(() => {
    const groups: Array<{key: string; title: string; chapters: TocChapterItem[]}> = [];
    const ungrouped = publishedChapters.value.filter((c) => c.volumeId === null);
    if (ungrouped.length > 0) {
        groups.push({key: "__ungrouped__", title: t("work.ungroupedVolume"), chapters: ungrouped});
    }
    for (const v of toc.value?.volumes ?? []) {
        const chs = publishedChapters.value.filter((c) => c.volumeId === v.id);
        if (chs.length > 0) groups.push({key: v.id, title: v.title, chapters: chs});
    }
    return groups;
});

interface PageChunk {
    readonly index: number;
    readonly items: readonly PageBlockSlice[];
    readonly showChapterHead: boolean;
    readonly showChapterEnd: boolean;
}

function estimateBlockHeight(block: RenderedBlock, leafWidthPx: number, fontSize: number): number {
    if (block.blockType === "hr") return 36;
    const text = stripHtmlToText(block.renderedHtml);
    const charsPerLine = Math.max(14, Math.floor((Math.max(260, leafWidthPx) - 16) / Math.max(12, fontSize * 1.02)));
    const lines = Math.max(1, Math.ceil((text.length + 2) / charsPerLine));
    const lineH = fontSize * 1.92;
    return Math.ceil(lines * lineH + 14);
}

const leafColumnWidth = computed(() => {
    if (effectiveSpread.value) {
        const frameW = Math.min(1180, containerWidth.value - 56);
        return Math.max(280, Math.floor((frameW - 144 - 56) / 2));
    }
    if (isMobile.value) return Math.max(260, containerWidth.value - 40);
    const frameW = Math.min(760, containerWidth.value - 56);
    return Math.max(300, frameW - 144);
});

const pageBodyHeightPx = computed(() => {
    const frameH = Math.min(820, Math.max(360, containerHeight.value - (isMobile.value ? 0 : 44)));
    // 减去纸面上下 padding、书眉、书脚及一点安全余量，避免末行被 overflow:hidden 裁切
    return Math.max(240, frameH - (isMobile.value ? 140 : 176));
});

const pageChunks = computed<PageChunk[]>(() => {
    const blocks = chapter.value?.blocks ?? [];
    if (blocks.length === 0) {
        return [{index: 0, items: [], showChapterHead: true, showChapterEnd: true}];
    }
    const fontSize = Math.max(14, prefs.value.fontSize - 0.5);
    const measured: MeasuredBlock[] = blocks.map((block, index) => ({
        block,
        index,
        heightPx:
            measuredHeights.value[index] ??
            estimateBlockHeight(block, leafColumnWidth.value, fontSize),
    }));
    const sheets: PageSheet[] = paginateMeasuredBlocks(measured, {
        pageBodyHeightPx: pageBodyHeightPx.value,
        folioHeightPx: prefs.value.folio === "centered" ? 168 : 124,
        blockGapPx: 14,
    });
    if (sheets.length === 0) {
        return [{index: 0, items: [], showChapterHead: true, showChapterEnd: true}];
    }
    return sheets.map((s, idx) => ({
        index: idx,
        items: s.items,
        showChapterHead: s.hasFolio,
        showChapterEnd: idx === sheets.length - 1,
    }));
});

function measurePagedBlocks(): void {
    if (!isPaged.value) return;
    const host = pagedMeasureEl.value;
    if (!host) return;
    const nodes = host.querySelectorAll<HTMLElement>("[data-measure-idx]");
    const next: Record<number, number> = {};
    let hasRealMeasurement = false;
    for (const node of nodes) {
        const idx = Number(node.dataset.measureIdx);
        const h = node.getBoundingClientRect().height || node.offsetHeight;
        if (!Number.isNaN(idx) && h > 0) {
            next[idx] = Math.ceil(h);
            hasRealMeasurement = true;
        }
    }
    if (hasRealMeasurement) {
        measuredHeights.value = next;
    }
}

const clampedPageIndex = computed(() => Math.min(pageIndex.value, Math.max(0, pageChunks.value.length - 1)));
const leftPage = computed(() => pageChunks.value[clampedPageIndex.value] ?? pageChunks.value[0]);
const rightPage = computed(() =>
    effectiveSpread.value ? (pageChunks.value[clampedPageIndex.value + 1] ?? null) : null,
);

const pageLabel = computed(() => {
    const total = pageChunks.value.length;
    if (effectiveSpread.value && rightPage.value) {
        return `${clampedPageIndex.value + 1}–${clampedPageIndex.value + 2} / ${total}`;
    }
    return `${clampedPageIndex.value + 1} / ${total}`;
});

const progressPercent = computed(() => {
    if (!isPaged.value) return scrollProgress.value;
    const endPage = effectiveSpread.value && rightPage.value ? clampedPageIndex.value + 2 : clampedPageIndex.value + 1;
    return Math.min(100, Math.round((endPage / Math.max(1, pageChunks.value.length)) * 100));
});
const canGoPrevPage = computed(() => clampedPageIndex.value > 0 || prevChapter.value !== null);
const canGoNextPage = computed(
    () => clampedPageIndex.value + stepSize.value < pageChunks.value.length || nextChapter.value !== null,
);

const detachedCount = computed(() =>
    Math.max(serverDetachedCount.value, detachedTotal.value),
);

const endTabs = computed<TabsItem[]>(() => {
    const items: TabsItem[] = [
        {value: "chapter", label: t("reader.chapterCommentsTab"), count: chapterCommentsTotal.value},
    ];
    if (detachedCount.value > 0) {
        items.push({value: "detached", label: "改稿前段评", count: detachedCount.value});
    }
    return items;
});

const activeBlock = computed(() => {
    if (!activeParagraphKey.value || !chapter.value) return null;
    return chapter.value.blocks.find((b) => b.paragraphKey === activeParagraphKey.value) ?? null;
});

const mobileSelectedBlock = computed(() => {
    if (!mobileEmptyParagraphKey.value || !chapter.value) return null;
    return chapter.value.blocks.find((b) => b.paragraphKey === mobileEmptyParagraphKey.value) ?? null;
});

function plainQuoteOf(block: RenderedBlock | null): string {
    if (!block) return "";
    const text = block.renderedHtml.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    return text.length > 76 ? `${text.slice(0, 76)}…` : text;
}

function paragraphCount(paragraphKey: string | null): number {
    if (!paragraphKey) return 0;
    return paragraphCounts.value[paragraphKey] ?? 0;
}

function updatePrefs(patch: Partial<typeof prefs.value>): void {
    prefs.value = {...prefs.value, ...patch};
    writeReaderPrefs(ctx.storage, prefs.value);
}

function currentReadingAnchor(): {paragraphKey?: string | null; blockIndex?: number} {
    if (isPaged.value) {
        const first = leftPage.value?.items[0];
        return {paragraphKey: first?.block.paragraphKey ?? null, blockIndex: first?.blockIndex ?? 0};
    }
    const el = scrollStageEl.value;
    if (!el) return {blockIndex: 0};
    const stageTop = el.getBoundingClientRect().top;
    const nodes = el.querySelectorAll<HTMLElement>("[data-paragraph-key]");
    for (const node of nodes) {
        const rect = node.getBoundingClientRect();
        if (rect.bottom >= stageTop + 24) {
            return {paragraphKey: node.dataset.paragraphKey ?? null};
        }
    }
    return {blockIndex: 0};
}

function persistReadingPosition(): void {
    if (!workId.value || !chapterId.value) return;
    const anchor = currentReadingAnchor();
    writeReadingPosition(ctx.storage, workId.value, {
        chapterId: chapterId.value,
        paragraphKey: anchor.paragraphKey ?? null,
        blockIndex: anchor.blockIndex,
        scrollTop: !isPaged.value ? scrollStageEl.value?.scrollTop : undefined,
        pageIndex: isPaged.value ? clampedPageIndex.value : undefined,
        updatedAt: Date.now(),
    });
}

function schedulePersistPosition(): void {
    if (posSaveTimer) clearTimeout(posSaveTimer);
    posSaveTimer = setTimeout(() => {
        persistReadingPosition();
    }, 400);
}

function onModeUpdate(v: SegmentedControlValue): void {
    if (v === "scroll" || v === "paged-single" || v === "paged-spread") {
        const anchor = currentReadingAnchor();
        updatePrefs({mode: v as ReadingMode});
        if (v !== "scroll") {
            void nextTick(() => {
                measurePagedBlocks();
                const target = findAnchorPageIndex(
                    pageChunks.value.map((c) => ({pageNumber: c.index + 1, hasFolio: c.showChapterHead, items: c.items})),
                    anchor,
                );
                pageIndex.value = effectiveSpread.value && target % 2 === 1 ? Math.max(0, target - 1) : target;
                persistReadingPosition();
            });
        } else {
            void nextTick(() => {
                if (anchor.paragraphKey && scrollStageEl.value) {
                    const el = scrollStageEl.value.querySelector<HTMLElement>(
                        `[data-paragraph-key="${anchor.paragraphKey}"]`,
                    );
                    el?.scrollIntoView({block: "start"});
                }
                persistReadingPosition();
            });
        }
    }
}

function onFontSizeUpdate(v: SegmentedControlValue): void {
    if (v === null) return;
    const n = Number(v);
    if (!Number.isNaN(n)) {
        const anchor = currentReadingAnchor();
        updatePrefs({fontSize: n});
        void nextTick(() => {
            measurePagedBlocks();
            if (isPaged.value) {
                const target = findAnchorPageIndex(
                    pageChunks.value.map((c) => ({pageNumber: c.index + 1, hasFolio: c.showChapterHead, items: c.items})),
                    anchor,
                );
                pageIndex.value = effectiveSpread.value && target % 2 === 1 ? Math.max(0, target - 1) : target;
            }
        });
    }
}

function onFolioUpdate(v: SegmentedControlValue): void {
    if (v === "left" || v === "centered") {
        updatePrefs({folio: v as FolioStyle});
        void nextTick(() => measurePagedBlocks());
    }
}
function toggleParagraphComments(): void {
    updatePrefs({showBubbles: !prefs.value.showBubbles});
    if (!prefs.value.showBubbles) {
        mobileEmptyParagraphKey.value = null;
        if (drawerMode.value === "paragraph") drawerMode.value = "closed";
    }
}

function triggerCreasePulse(): void {
    if (!effectiveSpread.value) return;
    creasePulse.value = true;
    if (creaseTimer) clearTimeout(creaseTimer);
    creaseTimer = setTimeout(() => {
        creasePulse.value = false;
    }, 300);
}

function goPrevPage(): void {
    turnDirection.value = "backward";
    if (clampedPageIndex.value > 0) {
        pageIndex.value = Math.max(0, clampedPageIndex.value - stepSize.value);
        triggerCreasePulse();
        schedulePersistPosition();
        return;
    }
    if (prevChapter.value) {
        void navigateChapter(prevChapter.value.id, "prev");
    }
}

function goNextPage(): void {
    turnDirection.value = "forward";
    if (clampedPageIndex.value + stepSize.value < pageChunks.value.length) {
        pageIndex.value = clampedPageIndex.value + stepSize.value;
        triggerCreasePulse();
        schedulePersistPosition();
        return;
    }
    if (nextChapter.value) {
        void navigateChapter(nextChapter.value.id, "next");
    }
}
async function navigateChapter(targetId: string, dir: "next" | "prev"): Promise<void> {
    chapterDirection.value = dir;
    turnDirection.value = dir === "next" ? "forward" : "backward";
    pendingJumpToLastPage = dir === "prev" && isPaged.value;
    pageIndex.value = 0;
    closeDrawer();
    await router.push(novelsPagePath.chapter(workId.value, targetId));
}

function closeDrawer(): void {
    drawerMode.value = "closed";
    activeParagraphKey.value = null;
    mobileEmptyParagraphKey.value = null;
}

function openTocDrawer(): void {
    mobileEmptyParagraphKey.value = null;
    drawerMode.value = "toc";
}

function openChapterCommentsDrawer(): void {
    mobileEmptyParagraphKey.value = null;
    drawerMode.value = "chapter";
    if (chapterThreads.value.length === 0 && !chapterCommentsLoading.value) {
        void loadChapterComments(false);
    }
}

function openDetachedDrawer(): void {
    mobileEmptyParagraphKey.value = null;
    drawerMode.value = "detached";
    if (detachedThreads.value.length === 0) void loadDetachedComments(false);
}
async function openParagraphDrawer(paragraphKey: string): Promise<void> {
    if (activeParagraphKey.value && activeParagraphKey.value !== paragraphKey) {
        paraDraftsByKey.set(`${chapterId.value}:${activeParagraphKey.value}`, paraDraft.value);
    }
    mobileEmptyParagraphKey.value = null;
    const changedParagraph = activeParagraphKey.value !== paragraphKey;
    activeParagraphKey.value = paragraphKey;
    drawerMode.value = "paragraph";
    paraStatus.value = "";
    paraOutdated.value = false;
    if (changedParagraph) {
        paraThreads.value = [];
        paraTotal.value = 0;
        paraCursor.value = null;
        paraListError.value = "";
    }
    const restored = consumePendingCommentDraft(ctx.sessionStorage, `para:${chapterId.value}:${paragraphKey}`);
    if (restored !== null) {
        paraDraft.value = restored;
    } else {
        paraDraft.value = paraDraftsByKey.get(`${chapterId.value}:${paragraphKey}`) ?? "";
    }
    await loadParagraphComments(paragraphKey, false);
}

function onBlockClick(block: RenderedBlock): void {
    if (!prefs.value.showBubbles || !block.paragraphKey || !block.commentable) return;
    if (!isMobile.value) return;
    const count = paragraphCount(block.paragraphKey);
    if (count > 0) {
        void openParagraphDrawer(block.paragraphKey);
        return;
    }
    mobileEmptyParagraphKey.value =
        mobileEmptyParagraphKey.value === block.paragraphKey ? null : block.paragraphKey;
}

function onScrollStage(): void {
    const el = scrollStageEl.value;
    if (!el) return;
    const max = el.scrollHeight - el.clientHeight;
    if (max <= 0) {
        scrollProgress.value = 100;
    } else {
        scrollProgress.value = Math.min(100, Math.max(0, Math.round((el.scrollTop / max) * 100)));
    }
    schedulePersistPosition();
}
async function loadChapter(preserveDrawer = false): Promise<boolean> {
    if (controller) controller.abort();
    const ac = new AbortController();
    controller = ac;
    const seq = ++loadSeq;
    // 仅首次无内容时展示整页加载，切章与刷新保留舞台以播放切章过渡动画（Important #10, #11）
    if (!chapter.value) {
        loading.value = true;
    }
    errorMsg.value = "";
    if (!preserveDrawer) {
        closeDrawer();
        pageIndex.value = 0;
        scrollProgress.value = 0;
    }

    const [chRes, workRes, tocRes, countsRes] = await Promise.all([
        ctx.api.getChapterPublished(chapterId.value, ac.signal),
        ctx.api.getWork(workId.value, ac.signal),
        ctx.api.getWorkToc(workId.value, false, ac.signal),
        ctx.api.getParagraphCounts(chapterId.value, ac.signal),
    ]);

    if (seq !== loadSeq) return false;
    loading.value = false;

    if (!chRes.ok) {
        if (chRes.failure.kind === "aborted") return false;
        if (!preserveDrawer) {
            chapter.value = null;
        }
        errorMsg.value = ctx.formatFailure(chRes.failure);
        return false;
    }
    chapter.value = chRes.value;
    if (workRes.ok) work.value = workRes.value;
    if (tocRes.ok) toc.value = tocRes.value;
    if (countsRes.ok) {
        paragraphCounts.value = {...countsRes.value.counts};
        serverDetachedCount.value = countsRes.value.detachedCount;
    } else {
        paragraphCounts.value = {};
        serverDetachedCount.value = 0;
    }

    const restoredChapterDraft = consumePendingCommentDraft(ctx.sessionStorage, `chapter:${chapterId.value}`);
    if (restoredChapterDraft !== null) chapterCommentDraft.value = restoredChapterDraft;

    void loadChapterComments(false);
    if (serverDetachedCount.value > 0) {
        void loadDetachedComments(false);
    } else {
        detachedThreads.value = [];
        detachedTotal.value = 0;
        detachedCursor.value = null;
    }
    if (preserveDrawer && activeParagraphKey.value && drawerMode.value === "paragraph") {
        void loadParagraphComments(activeParagraphKey.value, false);
    }
    measuredHeights.value = {};
    await nextTick();
    measurePagedBlocks();
    if (!preserveDrawer) {
        if (pendingJumpToLastPage && isPaged.value) {
            pendingJumpToLastPage = false;
            const lastIdx = Math.max(0, pageChunks.value.length - 1);
            pageIndex.value = effectiveSpread.value && lastIdx % 2 === 1 ? Math.max(0, lastIdx - 1) : lastIdx;
            persistReadingPosition();
            return true;
        }
        pendingJumpToLastPage = false;
        const saved = readReadingPosition(ctx.storage, workId.value);
        if (saved && saved.chapterId === chapterId.value) {
            if (isPaged.value) {
                const target =
                    saved.paragraphKey || saved.blockIndex !== undefined
                        ? findAnchorPageIndex(
                              pageChunks.value.map((c) => ({
                                  pageNumber: c.index + 1,
                                  hasFolio: c.showChapterHead,
                                  items: c.items,
                              })),
                              {paragraphKey: saved.paragraphKey, blockIndex: saved.blockIndex},
                          )
                        : (saved.pageIndex ?? 0);
                pageIndex.value = effectiveSpread.value && target % 2 === 1 ? Math.max(0, target - 1) : target;
            } else if (scrollStageEl.value) {
                if (typeof saved.scrollTop === "number" && saved.scrollTop > 0) {
                    scrollStageEl.value.scrollTop = saved.scrollTop;
                } else if (saved.paragraphKey) {
                    const el = scrollStageEl.value.querySelector<HTMLElement>(
                        `[data-paragraph-key="${saved.paragraphKey}"]`,
                    );
                    el?.scrollIntoView({block: "start"});
                }
            }
        }
    }
    return true;
}

async function loadParagraphComments(paragraphKey: string, append = false): Promise<void> {
    const seq = ++paraLoadSeq;
    if (append) paraLoadingMore.value = true;
    else {
        paraLoading.value = true;
        paraListError.value = "";
    }
    const res = await ctx.api.listParagraphComments(
        chapterId.value,
        paragraphKey,
        append ? (paraCursor.value ?? undefined) : undefined,
    );
    if (seq !== paraLoadSeq) return;
    paraLoading.value = false;
    paraLoadingMore.value = false;
    if (!res.ok) {
        paraListError.value = ctx.formatFailure(res.failure);
        return;
    }
    paraListError.value = "";
    paraTotal.value = res.value.total;
    paraCursor.value = res.value.nextCursor;
    paraThreads.value = append ? [...paraThreads.value, ...res.value.items] : [...res.value.items];
}

async function loadChapterComments(append = false): Promise<void> {
    const seq = ++chapterCommentsSeq;
    if (append) chapterCommentsLoadingMore.value = true;
    else {
        chapterCommentsLoading.value = true;
        chapterCommentsError.value = "";
    }
    const res = await ctx.api.listChapterComments(
        chapterId.value,
        append ? {cursor: chapterCommentsCursor.value ?? undefined} : undefined,
    );
    if (seq !== chapterCommentsSeq) return;
    chapterCommentsLoading.value = false;
    chapterCommentsLoadingMore.value = false;
    if (!res.ok) {
        chapterCommentsError.value = ctx.formatFailure(res.failure);
        return;
    }
    chapterCommentsError.value = "";
    chapterCommentsTotal.value = res.value.total;
    chapterCommentsCursor.value = res.value.nextCursor;
    chapterThreads.value = append ? [...chapterThreads.value, ...res.value.items] : [...res.value.items];
}

async function loadDetachedComments(append = false): Promise<void> {
    const seq = ++detachedSeq;
    if (append) detachedLoadingMore.value = true;
    else {
        detachedLoading.value = true;
        detachedError.value = "";
    }
    const res = await ctx.api.listChapterComments(chapterId.value, {
        detached: true,
        cursor: append ? (detachedCursor.value ?? undefined) : undefined,
    });
    if (seq !== detachedSeq) return;
    detachedLoading.value = false;
    detachedLoadingMore.value = false;
    if (!res.ok) {
        detachedError.value = ctx.formatFailure(res.failure);
        return;
    }
    detachedError.value = "";
    detachedTotal.value = res.value.total;
    detachedCursor.value = res.value.nextCursor;
    detachedThreads.value = append ? [...detachedThreads.value, ...res.value.items] : [...res.value.items];
}
async function submitParagraphComment(): Promise<void> {
    if (!chapter.value || !activeParagraphKey.value || paraDraft.value.trim() === "") return;
    const targetChapterId = chapter.value.id;
    const targetKey = activeParagraphKey.value;
    const body = paraDraft.value.trim();
    paraSubmitting.value = true;
    paraStatus.value = "";
    paraOutdated.value = false;
    const res = await ctx.api.postParagraphComment(targetChapterId, targetKey, {
        body,
        revisionId: chapter.value.revisionId,
    });
    paraSubmitting.value = false;
    if (!res.ok) {
        if (chapter.value?.id !== targetChapterId || activeParagraphKey.value !== targetKey) return;
        if (res.failure.kind === "code" && res.failure.code === "revision_outdated") {
            paraOutdated.value = true;
            paraStatus.value = t("reader.revisionOutdated");
            paraStatusTone.value = "warning";
            return;
        }
        paraStatus.value = ctx.formatFailure(res.failure);
        paraStatusTone.value = "error";
        return;
    }
    paraDraftsByKey.delete(`${targetChapterId}:${targetKey}`);
    if (chapter.value?.id !== targetChapterId) return;
    paragraphCounts.value = {
        ...paragraphCounts.value,
        [targetKey]: (paragraphCounts.value[targetKey] ?? 0) + 1,
    };
    if (activeParagraphKey.value === targetKey) {
        paraDraft.value = "";
        paraStatus.value = "";
        await loadParagraphComments(targetKey, false);
    }
}

async function submitParagraphReply(payload: {
    parentId: string;
    replyToCommentId?: string;
    body: string;
    onSuccess: () => void;
    onSettled?: () => void;
}): Promise<void> {
    if (!chapter.value || !activeParagraphKey.value) {
        payload.onSettled?.();
        return;
    }
    const targetChapterId = chapter.value.id;
    const targetKey = activeParagraphKey.value;
    try {
        const res = await ctx.api.postParagraphComment(targetChapterId, targetKey, {
            body: payload.body,
            revisionId: chapter.value.revisionId,
            parentId: payload.parentId,
            replyToCommentId: payload.replyToCommentId ?? null,
        });
        if (!res.ok) {
            if (chapter.value?.id === targetChapterId && activeParagraphKey.value === targetKey) {
                if (res.failure.kind === "code" && res.failure.code === "revision_outdated") {
                    paraOutdated.value = true;
                    paraStatus.value = t("reader.revisionOutdated");
                    paraStatusTone.value = "warning";
                    return;
                }
                paraStatus.value = ctx.formatFailure(res.failure);
                paraStatusTone.value = "error";
            }
            return;
        }
        payload.onSuccess();
        if (chapter.value?.id !== targetChapterId) return;
        paragraphCounts.value = {
            ...paragraphCounts.value,
            [targetKey]: (paragraphCounts.value[targetKey] ?? 0) + 1,
        };
        if (activeParagraphKey.value === targetKey) {
            await loadParagraphComments(targetKey, false);
        }
    } finally {
        payload.onSettled?.();
    }
}

async function refreshAfterOutdated(): Promise<void> {
    const savedDraft = paraDraft.value;
    const savedKey = activeParagraphKey.value;
    paraOutdated.value = false;
    paraStatus.value = "";
    const ok = await loadChapter(true);
    paraDraft.value = savedDraft;
    if (!ok) {
        paraOutdated.value = true;
        paraStatus.value = errorMsg.value || t("common.unknownError");
        paraStatusTone.value = "error";
        return;
    }
    if (savedKey && chapter.value?.blocks.some((b) => b.paragraphKey === savedKey)) {
        activeParagraphKey.value = savedKey;
        drawerMode.value = "paragraph";
        await loadParagraphComments(savedKey, false);
    } else {
        // 原段落在新修订中已被改写/移除：保留用户草稿并引导切换至章末评论
        activeParagraphKey.value = null;
        chapterCommentDraft.value = savedDraft;
        drawerMode.value = "chapter";
        endTab.value = "chapter";
        chapterCommentStatus.value = "原段落已改写，你的草稿已自动转入章末评论输入框。";
        chapterCommentStatusTone.value = "neutral";
    }
}

async function submitChapterComment(): Promise<void> {
    if (!chapter.value || chapterCommentDraft.value.trim() === "") return;
    chapterCommentSubmitting.value = true;
    chapterCommentStatus.value = "";
    const res = await ctx.api.postChapterComment(chapter.value.id, {
        body: chapterCommentDraft.value.trim(),
    });
    chapterCommentSubmitting.value = false;
    if (!res.ok) {
        chapterCommentStatus.value = ctx.formatFailure(res.failure);
        chapterCommentStatusTone.value = "error";
        return;
    }
    chapterCommentDraft.value = "";
    await loadChapterComments(false);
}

async function submitChapterReply(payload: {
    parentId: string;
    replyToCommentId?: string;
    body: string;
    onSuccess: () => void;
    onSettled?: () => void;
}): Promise<void> {
    if (!chapter.value) {
        payload.onSettled?.();
        return;
    }
    try {
        const res = await ctx.api.postChapterComment(chapter.value.id, {
            body: payload.body,
            parentId: payload.parentId,
            replyToCommentId: payload.replyToCommentId ?? null,
        });
        if (!res.ok) {
            chapterCommentStatus.value = ctx.formatFailure(res.failure);
            chapterCommentStatusTone.value = "error";
            return;
        }
        payload.onSuccess();
        await loadChapterComments(false);
    } finally {
        payload.onSettled?.();
    }
}

async function mutateCommentAndReload(
    scope: "para" | "chapter" | "detached",
    action: () => Promise<{ok: boolean; failure?: Parameters<typeof ctx.formatFailure>[0]}>,
): Promise<void> {
    const res = await action();
    if (!res.ok && res.failure) {
        if (scope === "para") {
            paraStatus.value = ctx.formatFailure(res.failure);
            paraStatusTone.value = "error";
        } else {
            chapterCommentStatus.value = ctx.formatFailure(res.failure);
            chapterCommentStatusTone.value = "error";
        }
        return;
    }
    if (scope === "para" && activeParagraphKey.value) await loadParagraphComments(activeParagraphKey.value, false);
    else if (scope === "detached") await loadDetachedComments(false);
    else await loadChapterComments(false);
}

function handleLoginWithDraft(scopeKey: string, draft: string): void {
    savePendingCommentDraft(ctx.sessionStorage, scopeKey, draft);
    ctx.navigateExternal(ctx.loginUrl(route.fullPath));
}

function onKeydown(e: KeyboardEvent): void {
    if (e.key === "Escape" && drawerOpen.value) {
        closeDrawer();
        return;
    }
    if (!isPaged.value) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    if (!shouldHandleReaderArrowKey(e, drawerOpen.value || settingsOpen.value || mobileSettingsOpen.value)) {
        return;
    }
    e.preventDefault();
    if (e.key === "ArrowLeft") goPrevPage();
    else goNextPage();
}

watch(effectiveSpread, (isSp) => {
    if (isSp && pageIndex.value % 2 === 1) {
        pageIndex.value = Math.max(0, pageIndex.value - 1);
    }
    void nextTick(() => measurePagedBlocks());
});

watch(chapterId, () => {
    void loadChapter(false);
});

onMounted(() => {
    if (rootEl.value) {
        containerWidth.value = rootEl.value.clientWidth || window.innerWidth || 1440;
        containerHeight.value = rootEl.value.clientHeight || window.innerHeight || 860;
        if (typeof ResizeObserver !== "undefined") {
            resizeObserver = new ResizeObserver((entries) => {
                const rect = entries[0]?.contentRect;
                if (rect?.width) containerWidth.value = rect.width;
                if (rect?.height) containerHeight.value = rect.height;
                void nextTick(() => measurePagedBlocks());
            });
            resizeObserver.observe(rootEl.value);
        }
    }
    window.addEventListener("keydown", onKeydown);
    void loadChapter(false);
});

onBeforeUnmount(() => {
    persistReadingPosition();
    if (controller) controller.abort();
    resizeObserver?.disconnect();
    window.removeEventListener("keydown", onKeydown);
    if (creaseTimer) clearTimeout(creaseTimer);
    if (posSaveTimer) clearTimeout(posSaveTimer);
});
</script>

<template>
    <!-- 沉浸阅读态隐藏全站顶栏，只留纸上书眉、书脚与桌面右下轻工具组（对齐 t05 R3） -->
    <AppShell hide-chrome>
        <div
            ref="rootEl"
            class="nr-root"
            :class="{
                'is-paged': isPaged,
                'is-spread': effectiveSpread,
                'is-drawer-open': drawerOpen,
            }"
            :style="{'--nr-size': `${prefs.fontSize}px`}"
            data-reader-root
        >
            <div class="nr-lamp" aria-hidden="true" />

            <!-- 加载与错误态 -->
            <div v-if="loading" class="nr-center-state">
                <span class="nr-muted">{{ t("common.loading") }}</span>
            </div>

            <div v-else-if="errorMsg || !chapter" class="nr-center-state">
                <EmptyState
                    icon-class="i-lucide-book-x"
                    :title="errorMsg || t('errors.not_found')"
                    description="该章节可能尚未发布、已撤回或作品访问权限已变更。"
                >
                    <template #action>
                        <Button variant="primary" size="sm" @click="router.push(novelsPagePath.work(workId))">
                            返回作品详情
                        </Button>
                    </template>
                </EmptyState>
            </div>

            <!-- 正式阅读舞台 -->
            <div v-else class="nr-viewport">
                <div
                    ref="scrollStageEl"
                    class="nr-stage"
                    :class="{'nr-stage--paged': isPaged, 'nr-stage--scroll': !isPaged}"
                    @scroll.passive="onScrollStage"
                >
                    <!-- ==================== 模式 A：连续滚动（默认） ==================== -->
                    <div v-if="!isPaged" class="nr-scroll-area">
                        <Transition :name="chapterDirection === 'next' ? 'novels-ch-next' : 'novels-ch-prev'" mode="out-in">
                            <article :key="chapter.id" class="nr-paper nr-paper--scroll novels-paper-sheet">
                                <!-- 纸上书眉（30px）：左返作品，中/右卷名，390px 显示紧凑工具按钮 -->
                                <header class="nr-running-head">
                                    <RouterLink
                                        :to="novelsPagePath.work(workId)"
                                        class="nr-crumb-back"
                                        data-reader-back-work
                                    >
                                        <span class="i-lucide-arrow-left nr-icon-xs" aria-hidden="true" />
                                        <span>{{ workTitle }}</span>
                                    </RouterLink>
                                    <span class="nr-running-head__vol">
                                        {{ chapterVolumeTitle || t(`chapterKind.${chapter.kind}` as const) }}
                                    </span>
                                    <div class="nr-mobile-tools" role="toolbar" aria-label="阅读工具">
                                        <IconButton icon-class="i-lucide-list" size="sm" title="目录" aria-label="目录" @click="openTocDrawer" />
                                        <IconButton
                                            icon-class="i-lucide-message-square-text"
                                            size="sm"
                                            :variant="prefs.showBubbles ? 'accent' : 'default'"
                                            :title="prefs.showBubbles ? '关闭段评' : '显示段评'"
                                            :aria-label="prefs.showBubbles ? '关闭段评' : '显示段评'"
                                            @click="toggleParagraphComments"
                                        />
                                        <Popover v-model:open="mobileSettingsOpen" align="end" label="阅读设置">
                                            <template #trigger>
                                                <Button variant="ghost" size="sm" class="nr-aa-btn">Aa</Button>
                                            </template>
                                            <div class="nr-settings-pop">
                                                <div class="nr-settings-row">
                                                    <span class="nr-settings-label">模式</span>
                                                    <SegmentedControl :model-value="prefs.mode" :options="modeOptions" size="xs" aria-label="阅读模式" @update:model-value="onModeUpdate" />
                                                </div>
                                                <div class="nr-settings-row">
                                                    <span class="nr-settings-label">字号</span>
                                                    <SegmentedControl :model-value="prefs.fontSize" :options="fontSizeOptions" size="xs" aria-label="正文字号" @update:model-value="onFontSizeUpdate" />
                                                </div>
                                                <div class="nr-settings-row">
                                                    <span class="nr-settings-label">章扉</span>
                                                    <SegmentedControl :model-value="prefs.folio" :options="folioOptions" size="xs" aria-label="章扉版式" @update:model-value="onFolioUpdate" />
                                                </div>
                                            </div>
                                        </Popover>
                                    </div>
                                </header>

                                <!-- 双候选章扉 -->
                                <ChapterFolio
                                    :title="chapter.title"
                                    :volume-title="chapterVolumeTitle"
                                    :kind="chapter.kind"
                                    :word-count="chapter.wordCount"
                                    :published-at="chapter.publishedAt"
                                    :version-no="chapter.versionNo"
                                    :style-mode="prefs.folio"
                                />

                                <!-- 正文段落与去框化页边批注 -->
                                <div class="nr-prose novels-prose" :style="{fontSize: `${prefs.fontSize}px`}" data-reader-blocks>
                                    <template v-for="(block, idx) in chapter.blocks" :key="block.paragraphKey ?? `b-${idx}`">
                                        <div v-if="block.blockType === 'hr'" class="nr-scene-break" aria-hidden="true">
                                            <span>*</span><span>*</span><span>*</span>
                                        </div>

                                        <div
                                            v-else
                                            class="nr-para"
                                            :class="{
                                                'nr-para--p': block.blockType === 'p',
                                                'is-active': block.paragraphKey && activeParagraphKey === block.paragraphKey && drawerMode === 'paragraph',
                                                'is-mobile-picked': block.paragraphKey && mobileEmptyParagraphKey === block.paragraphKey,
                                            }"
                                            :data-paragraph-key="block.paragraphKey ?? undefined"
                                            @click="onBlockClick(block)"
                                        >
                                            <SanitizedBlockHtml :html="block.renderedHtml" class="select-text" />

                                            <!-- 手机端段尾淡底线角标（有评段落直开） -->
                                            <button
                                                v-if="prefs.showBubbles && block.commentable && block.paragraphKey && paragraphCount(block.paragraphKey) > 0"
                                                type="button"
                                                class="nr-inline-mark"
                                                :class="{'is-selected': activeParagraphKey === block.paragraphKey && drawerMode === 'paragraph'}"
                                                :aria-label="`查看本段 ${paragraphCount(block.paragraphKey)} 条评论`"
                                                @click.stop="openParagraphDrawer(block.paragraphKey)"
                                            >
                                                {{ paragraphCount(block.paragraphKey) }}
                                            </button>

                                            <!-- 桌面去框化页边批注（常态淡墨数字 + 短底线，0 评 hover 淡现 +，热区 28×28） -->
                                            <div v-if="prefs.showBubbles && block.commentable && block.paragraphKey" class="nr-margin-rail nr-margin-rail--right">
                                                <button
                                                    v-if="paragraphCount(block.paragraphKey) > 0"
                                                    type="button"
                                                    class="nr-margin-num"
                                                    :class="{'is-selected': activeParagraphKey === block.paragraphKey && drawerMode === 'paragraph'}"
                                                    :data-para-bubble="block.paragraphKey"
                                                    :aria-label="`查看本段 ${paragraphCount(block.paragraphKey)} 条评论`"
                                                    @click.stop="openParagraphDrawer(block.paragraphKey)"
                                                >
                                                    <span>{{ paragraphCount(block.paragraphKey) }}</span>
                                                </button>
                                                <button
                                                    v-else
                                                    type="button"
                                                    class="nr-margin-add"
                                                    :data-para-bubble="block.paragraphKey"
                                                    title="写这一段的评论"
                                                    aria-label="写这一段的评论"
                                                    @click.stop="openParagraphDrawer(block.paragraphKey)"
                                                >
                                                    <span class="i-lucide-plus nr-icon-2xs" aria-hidden="true" />
                                                </button>
                                            </div>
                                        </div>
                                    </template>
                                </div>

                                <!-- 章末手笺 + 切章 + 章末评论 / 改稿前段评 -->
                                <footer class="nr-ch-footer">
                                    <aside v-if="chapter.authorNote" class="nr-note-card" aria-label="作者的话">
                                        <div class="nr-note-card__head">{{ t("reader.authorNoteTitle") }}</div>
                                        <p class="nr-note-card__body select-text">{{ chapter.authorNote }}</p>
                                    </aside>

                                    <nav class="nr-ch-nav" aria-label="章节切换">
                                        <button
                                            type="button"
                                            class="nr-ch-nav__btn"
                                            :disabled="!prevChapter"
                                            @click="prevChapter && navigateChapter(prevChapter.id, 'prev')"
                                        >
                                            <span class="i-lucide-arrow-left nr-icon-xs" aria-hidden="true" />
                                            <span>{{ prevChapter ? `上一章 · ${prevChapter.title}` : "已是首章" }}</span>
                                        </button>
                                        <Button variant="ghost" size="sm" icon-class="i-lucide-list" @click="openTocDrawer">
                                            {{ t("reader.toc") }}
                                        </Button>
                                        <button
                                            type="button"
                                            class="nr-ch-nav__btn nr-ch-nav__btn--right"
                                            :disabled="!nextChapter"
                                            @click="nextChapter && navigateChapter(nextChapter.id, 'next')"
                                        >
                                            <span>{{ nextChapter ? `下一章 · ${nextChapter.title}` : "已是最新章" }}</span>
                                            <span class="i-lucide-arrow-right nr-icon-xs" aria-hidden="true" />
                                        </button>
                                    </nav>

                                    <section class="nr-end-comments" aria-label="章末评论">
                                        <Tabs v-model="endTab" :items="endTabs" size="sm" />
                                        <div v-if="endTab === 'chapter'" class="nr-end-list">
                                            <CommentThreadList
                                                v-model:draft-value="chapterCommentDraft"
                                                :threads="chapterThreads"
                                                :total="chapterCommentsTotal"
                                                :next-cursor="chapterCommentsCursor"
                                                :loading="chapterCommentsLoading"
                                                :loading-more="chapterCommentsLoadingMore"
                                                :comments-enabled="commentsEnabled"
                                                :work-author-id="workAuthorId"
                                                :submitting="chapterCommentSubmitting"
                                                :status-message="chapterCommentStatus"
                                                :status-tone="chapterCommentStatusTone"
                                                :list-error="chapterCommentsError"
                                                placeholder-text="写下读完这一章的想法…"
                                                compact
                                                @submit-thread="submitChapterComment"
                                                @submit-reply="submitChapterReply"
                                                @load-more="loadChapterComments(true)"
                                                @retry-list="loadChapterComments(false)"
                                                @delete-comment="(id) => mutateCommentAndReload('chapter', () => ctx.api.deleteComment(id))"
                                                @toggle-pin="(p) => mutateCommentAndReload('chapter', () => p.pinned ? ctx.api.unpinComment(p.commentId) : ctx.api.pinComment(p.commentId))"
                                                @hide-comment="(id) => mutateCommentAndReload('chapter', () => ctx.api.hideComment(id))"
                                                @admin-remove="(id) => mutateCommentAndReload('chapter', () => ctx.api.adminRemoveComment(id, {reason: '阅读页行内治理下架'}))"
                                                @login-with-draft="(d) => handleLoginWithDraft(`chapter:${chapter!.id}`, d)"
                                            />
                                        </div>
                                        <div v-else class="nr-end-list">
                                            <CommentThreadList
                                                :threads="detachedThreads"
                                                :total="detachedTotal"
                                                :next-cursor="detachedCursor"
                                                :loading="detachedLoading"
                                                :loading-more="detachedLoadingMore"
                                                :comments-enabled="false"
                                                :work-author-id="workAuthorId"
                                                :list-error="detachedError"
                                                :show-composer="false"
                                                show-detached-quote
                                                empty-title="暂无改稿前的段评"
                                                compact
                                                @load-more="loadDetachedComments(true)"
                                                @retry-list="loadDetachedComments(false)"
                                                @delete-comment="(id) => mutateCommentAndReload('detached', () => ctx.api.deleteComment(id))"
                                                @hide-comment="(id) => mutateCommentAndReload('detached', () => ctx.api.hideComment(id))"
                                                @admin-remove="(id) => mutateCommentAndReload('detached', () => ctx.api.adminRemoveComment(id, {reason: '阅读页行内治理下架'}))"
                                            />
                                        </div>
                                    </section>
                                </footer>

                                <!-- 纸上书脚（30px） -->
                                <footer class="nr-running-foot">
                                    <span class="nr-running-foot__title">{{ chapter.title }}</span>
                                    <div class="nr-foot-progress">
                                        <span>{{ progressPercent }}%</span>
                                        <div class="nr-progress-track" aria-hidden="true">
                                            <span class="nr-progress-fill" :style="{width: `${progressPercent}%`}" />
                                        </div>
                                    </div>
                                </footer>
                            </article>
                        </Transition>
                    </div>

                    <!-- ==================== 模式 B：横排分页（单页居中 vs 双页对开） ==================== -->
                    <div v-else class="nr-paged-shell">
                        <div class="nr-book-frame" :class="{'nr-book-frame--spread': effectiveSpread}">
                            <button
                                type="button"
                                class="nr-edge-hit nr-edge-hit--left"
                                :disabled="!canGoPrevPage"
                                aria-label="上一页"
                                title="上一页 (←)"
                                @click="goPrevPage"
                            >
                                <span class="nr-edge-hit__badge">
                                    <span class="i-lucide-chevron-left nr-icon-sm" aria-hidden="true" />
                                </span>
                            </button>

                            <Transition :name="turnDirection === 'forward' ? 'novels-turn-forward' : 'novels-turn-backward'" mode="out-in">
                                <article
                                    :key="`${chapter.id}-${clampedPageIndex}-${effectiveSpread ? 'sp' : 'sg'}`"
                                    class="nr-paper nr-paper--paged novels-paper-sheet"
                                    :class="{'nr-paper--spread': effectiveSpread}"
                                >
                                    <!-- 双页书脊中缝折影 -->
                                    <div
                                        v-if="effectiveSpread"
                                        class="nr-crease"
                                        :class="{'is-pulsing': creasePulse}"
                                        aria-hidden="true"
                                    />

                                    <header class="nr-running-head nr-running-head--paged">
                                        <RouterLink :to="novelsPagePath.work(workId)" class="nr-crumb-back" data-reader-back-work>
                                            <span class="i-lucide-arrow-left nr-icon-xs" aria-hidden="true" />
                                            <span>{{ workTitle }}</span>
                                        </RouterLink>
                                        <span class="nr-running-head__vol">
                                            {{ effectiveSpread ? chapter.title : (chapterVolumeTitle || chapter.title) }}
                                        </span>
                                        <div class="nr-mobile-tools" role="toolbar" aria-label="阅读工具">
                                            <IconButton icon-class="i-lucide-list" size="sm" title="目录" aria-label="目录" @click="openTocDrawer" />
                                            <IconButton
                                                icon-class="i-lucide-message-square-text"
                                                size="sm"
                                                :variant="prefs.showBubbles ? 'accent' : 'default'"
                                                :title="prefs.showBubbles ? '关闭段评' : '显示段评'"
                                                :aria-label="prefs.showBubbles ? '关闭段评' : '显示段评'"
                                                @click="toggleParagraphComments"
                                            />
                                            <Popover v-model:open="mobileSettingsOpen" align="end" label="阅读设置">
                                                <template #trigger>
                                                    <Button variant="ghost" size="sm" class="nr-aa-btn">Aa</Button>
                                                </template>
                                                <div class="nr-settings-pop">
                                                    <div class="nr-settings-row">
                                                        <span class="nr-settings-label">模式</span>
                                                        <SegmentedControl :model-value="prefs.mode" :options="modeOptions" size="xs" aria-label="阅读模式" @update:model-value="onModeUpdate" />
                                                    </div>
                                                    <div class="nr-settings-row">
                                                        <span class="nr-settings-label">字号</span>
                                                        <SegmentedControl :model-value="prefs.fontSize" :options="fontSizeOptions" size="xs" aria-label="正文字号" @update:model-value="onFontSizeUpdate" />
                                                    </div>
                                                    <div class="nr-settings-row">
                                                        <span class="nr-settings-label">章扉</span>
                                                        <SegmentedControl :model-value="prefs.folio" :options="folioOptions" size="xs" aria-label="章扉样式" @update:model-value="onFolioUpdate" />
                                                    </div>
                                                </div>
                                            </Popover>
                                        </div>
                                    </header>

                                    <div class="nr-paged-grid" :class="{'nr-paged-grid--spread': effectiveSpread}" data-reader-blocks>
                                        <!-- 左页 / 单页 -->
                                        <section class="nr-leaf">
                                            <ChapterFolio
                                                v-if="leftPage.showChapterHead"
                                                :title="chapter.title"
                                                :volume-title="chapterVolumeTitle"
                                                :kind="chapter.kind"
                                                :word-count="chapter.wordCount"
                                                :published-at="chapter.publishedAt"
                                                :version-no="chapter.versionNo"
                                                :style-mode="prefs.folio"
                                                compact
                                            />
                                            <div ref="pagedLeafEl" class="nr-prose nr-prose--paged novels-prose" :style="{fontSize: `${Math.max(14, prefs.fontSize - 0.5)}px`}">
                                                <template v-for="(slice, idx) in leftPage.items" :key="`${slice.block.paragraphKey ?? slice.blockIndex}-${idx}`">
                                                    <div v-if="slice.block.blockType === 'hr'" class="nr-scene-break" aria-hidden="true">
                                                        <span>*</span><span>*</span><span>*</span>
                                                    </div>
                                                    <div
                                                        v-else
                                                        class="nr-para"
                                                        :class="{'is-active': slice.block.paragraphKey && activeParagraphKey === slice.block.paragraphKey && drawerMode === 'paragraph'}"
                                                        :data-paragraph-key="slice.block.paragraphKey ?? undefined"
                                                        @click="onBlockClick(slice.block)"
                                                    >
                                                        <SanitizedBlockHtml :html="slice.sliceHtml ?? slice.block.renderedHtml" class="select-text" />
                                                        <button
                                                            v-if="prefs.showBubbles && slice.block.commentable && slice.block.paragraphKey && !slice.isContinuation && paragraphCount(slice.block.paragraphKey) > 0"
                                                            type="button"
                                                            class="nr-inline-mark"
                                                            :data-para-bubble-inline="slice.block.paragraphKey"
                                                            :aria-label="`查看本段 ${paragraphCount(slice.block.paragraphKey)} 条评论`"
                                                            @click.stop="openParagraphDrawer(slice.block.paragraphKey)"
                                                        >
                                                            {{ paragraphCount(slice.block.paragraphKey) }}
                                                        </button>
                                                        <div
                                                            v-if="prefs.showBubbles && slice.block.commentable && slice.block.paragraphKey && !slice.isContinuation"
                                                            class="nr-margin-rail"
                                                            :class="effectiveSpread ? 'nr-margin-rail--left' : 'nr-margin-rail--right'"
                                                        >
                                                            <button
                                                                v-if="paragraphCount(slice.block.paragraphKey) > 0"
                                                                type="button"
                                                                class="nr-margin-num"
                                                                :class="{'is-selected': activeParagraphKey === slice.block.paragraphKey && drawerMode === 'paragraph'}"
                                                                :data-para-bubble="slice.block.paragraphKey"
                                                                :aria-label="`查看本段 ${paragraphCount(slice.block.paragraphKey)} 条评论`"
                                                                @click.stop="openParagraphDrawer(slice.block.paragraphKey)"
                                                            >
                                                                <span>{{ paragraphCount(slice.block.paragraphKey) }}</span>
                                                            </button>
                                                            <button
                                                                v-else
                                                                type="button"
                                                                class="nr-margin-add"
                                                                :data-para-bubble="slice.block.paragraphKey"
                                                                title="写这一段的评论"
                                                                aria-label="写这一段的评论"
                                                                @click.stop="openParagraphDrawer(slice.block.paragraphKey)"
                                                            >
                                                                <span class="i-lucide-plus nr-icon-2xs" aria-hidden="true" />
                                                            </button>
                                                        </div>
                                                    </div>
                                                </template>
                                            </div>
                                            <aside v-if="leftPage.showChapterEnd && chapter.authorNote" class="nr-note-card nr-note-card--compact">
                                                <div class="nr-note-card__head">{{ t("reader.authorNoteTitle") }}</div>
                                                <p class="nr-note-card__body">{{ chapter.authorNote }}</p>
                                            </aside>
                                            <div v-if="leftPage.showChapterEnd && !effectiveSpread" class="nr-paged-end-actions">
                                                <Button variant="secondary" size="sm" icon-class="i-lucide-message-square" data-paged-chapter-comments @click="openChapterCommentsDrawer">
                                                    章末评论（{{ chapterCommentsTotal }}）
                                                </Button>
                                                <Button v-if="detachedCount > 0" variant="ghost" size="sm" @click="openDetachedDrawer">
                                                    改稿前段评（{{ detachedCount }}）
                                                </Button>
                                            </div>
                                        </section>

                                        <!-- 右页（双页对开） -->
                                        <section v-if="effectiveSpread" class="nr-leaf">
                                            <template v-if="rightPage">
                                                <div class="nr-prose nr-prose--paged novels-prose" :style="{fontSize: `${Math.max(14, prefs.fontSize - 0.5)}px`}">
                                                    <template v-for="(slice, idx) in rightPage.items" :key="`${slice.block.paragraphKey ?? slice.blockIndex}-r-${idx}`">
                                                        <div v-if="slice.block.blockType === 'hr'" class="nr-scene-break" aria-hidden="true">
                                                            <span>*</span><span>*</span><span>*</span>
                                                        </div>
                                                        <div
                                                            v-else
                                                            class="nr-para"
                                                            :class="{'is-active': slice.block.paragraphKey && activeParagraphKey === slice.block.paragraphKey && drawerMode === 'paragraph'}"
                                                            :data-paragraph-key="slice.block.paragraphKey ?? undefined"
                                                            @click="onBlockClick(slice.block)"
                                                        >
                                                            <SanitizedBlockHtml :html="slice.sliceHtml ?? slice.block.renderedHtml" class="select-text" />
                                                            <div v-if="prefs.showBubbles && slice.block.commentable && slice.block.paragraphKey && !slice.isContinuation" class="nr-margin-rail nr-margin-rail--right">
                                                                <button
                                                                    v-if="paragraphCount(slice.block.paragraphKey) > 0"
                                                                    type="button"
                                                                    class="nr-margin-num"
                                                                    :class="{'is-selected': activeParagraphKey === slice.block.paragraphKey && drawerMode === 'paragraph'}"
                                                                    :data-para-bubble="slice.block.paragraphKey"
                                                                    :aria-label="`查看本段 ${paragraphCount(slice.block.paragraphKey)} 条评论`"
                                                                    @click.stop="openParagraphDrawer(slice.block.paragraphKey)"
                                                                >
                                                                    <span>{{ paragraphCount(slice.block.paragraphKey) }}</span>
                                                                </button>
                                                                <button
                                                                    v-else
                                                                    type="button"
                                                                    class="nr-margin-add"
                                                                    :data-para-bubble="slice.block.paragraphKey"
                                                                    title="写这一段的评论"
                                                                    aria-label="写这一段的评论"
                                                                    @click.stop="openParagraphDrawer(slice.block.paragraphKey)"
                                                                >
                                                                    <span class="i-lucide-plus nr-icon-2xs" aria-hidden="true" />
                                                                </button>
                                                            </div>
                                                        </div>
                                                    </template>
                                                </div>
                                                <aside v-if="rightPage.showChapterEnd && chapter.authorNote" class="nr-note-card nr-note-card--compact">
                                                    <div class="nr-note-card__head">{{ t("reader.authorNoteTitle") }}</div>
                                                    <p class="nr-note-card__body">{{ chapter.authorNote }}</p>
                                                </aside>
                                                <div v-if="rightPage.showChapterEnd" class="nr-paged-end-actions">
                                                    <Button variant="secondary" size="sm" icon-class="i-lucide-message-square" data-paged-chapter-comments @click="openChapterCommentsDrawer">
                                                        章末评论（{{ chapterCommentsTotal }}）
                                                    </Button>
                                                    <Button v-if="detachedCount > 0" variant="ghost" size="sm" @click="openDetachedDrawer">
                                                        改稿前段评（{{ detachedCount }}）
                                                    </Button>
                                                </div>
                                            </template>
                                            <div v-else class="nr-colophon">
                                                <div class="nr-colophon__orn" aria-hidden="true">◆</div>
                                                <p class="nr-colophon__label">本章完 · 共 {{ chapter.wordCount.toLocaleString("zh-CN") }} 字</p>
                                                <div class="nr-colophon__actions">
                                                    <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        icon-class="i-lucide-message-square"
                                                        data-paged-chapter-comments
                                                        @click="openChapterCommentsDrawer"
                                                    >
                                                        章末评论（{{ chapterCommentsTotal }}）
                                                    </Button>
                                                    <Button
                                                        v-if="nextChapter"
                                                        variant="secondary"
                                                        size="sm"
                                                        icon-class="i-lucide-arrow-right"
                                                        @click="navigateChapter(nextChapter.id, 'next')"
                                                    >
                                                        翻至 {{ nextChapter.title }}
                                                    </Button>
                                                </div>
                                            </div>
                                        </section>
                                    </div>

                                    <!-- 离屏真实块高测量层（供 paginateMeasuredBlocks 准确分页，不占布局空间） -->
                                    <div
                                        ref="pagedMeasureEl"
                                        class="nr-measure-layer novels-prose"
                                        aria-hidden="true"
                                        :style="{width: `${leafColumnWidth}px`, fontSize: `${Math.max(14, prefs.fontSize - 0.5)}px`}"
                                    >
                                        <div
                                            v-for="(block, idx) in chapter.blocks"
                                            :key="`m-${idx}`"
                                            :data-measure-idx="idx"
                                            class="nr-measure-item"
                                        >
                                            <div v-if="block.blockType === 'hr'" class="nr-scene-break"><span>*</span><span>*</span><span>*</span></div>
                                            <SanitizedBlockHtml v-else :html="block.renderedHtml" />
                                        </div>
                                    </div>

                                    <footer class="nr-running-foot nr-running-foot--paged">
                                        <span class="nr-page-num">第 {{ pageLabel }} 页</span>
                                        <div class="nr-paged-controls">
                                            <button type="button" class="nr-foot-btn" :disabled="!canGoPrevPage" @click="goPrevPage">
                                                <span class="i-lucide-chevron-left nr-icon-xs" aria-hidden="true" />
                                                <span>{{ clampedPageIndex === 0 && prevChapter ? "上一章" : "上一页" }}</span>
                                            </button>
                                            <div class="nr-progress-track nr-progress-track--wide" aria-hidden="true">
                                                <span class="nr-progress-fill" :style="{width: `${progressPercent}%`}" />
                                            </div>
                                            <button type="button" class="nr-foot-btn" :disabled="!canGoNextPage" @click="goNextPage">
                                                <span>{{ clampedPageIndex + stepSize >= pageChunks.length && nextChapter ? "下一章" : "下一页" }}</span>
                                                <span class="i-lucide-chevron-right nr-icon-xs" aria-hidden="true" />
                                            </button>
                                        </div>
                                        <span class="nr-page-num">{{ progressPercent }}%</span>
                                    </footer>
                                </article>
                            </Transition>

                            <button
                                type="button"
                                class="nr-edge-hit nr-edge-hit--right"
                                :disabled="!canGoNextPage"
                                aria-label="下一页"
                                title="下一页 (→)"
                                @click="goNextPage"
                            >
                                <span class="nr-edge-hit__badge">
                                    <span class="i-lucide-chevron-right nr-icon-sm" aria-hidden="true" />
                                </span>
                            </button>
                        </div>
                    </div>

                </div>

                <!-- ==================== 停靠段评 / 章末评论 / 改稿前 / 目录抽屉 ==================== -->
                <!-- 置于 .nr-viewport 下（与 .nr-stage 同级），宽屏右侧停靠，中窄屏/手机端覆盖视口且永不随正文滚出视口（Blocker #5） -->
                <aside
                    v-if="drawerOpen"
                    class="nr-drawer"
                    :aria-label="drawerMode === 'toc' ? '章节目录' : drawerMode === 'chapter' ? '章末评论' : '段落评论'"
                    data-reader-paragraph-drawer
                >
                    <header class="nr-drawer__head">
                        <div class="nr-drawer__title-group">
                            <span class="nr-drawer__title">
                                {{
                                    drawerMode === "toc"
                                        ? t("reader.toc")
                                        : drawerMode === "chapter"
                                            ? t("reader.chapterCommentsTab")
                                            : drawerMode === "detached"
                                                ? "改稿前段评"
                                                : t("reader.paragraphDrawerTitle")
                                }}
                            </span>
                            <span v-if="drawerMode === 'paragraph'" class="nr-drawer__count">
                                {{ paraTotal }}
                            </span>
                            <span v-else-if="drawerMode === 'chapter'" class="nr-drawer__count">
                                {{ chapterCommentsTotal }}
                            </span>
                            <span v-else-if="drawerMode === 'detached'" class="nr-drawer__count">
                                {{ detachedCount }}
                            </span>
                        </div>
                        <div class="nr-drawer__head-right">
                            <button
                                v-if="(drawerMode === 'paragraph' || drawerMode === 'chapter') && detachedCount > 0"
                                type="button"
                                class="nr-drawer__switch"
                                @click="openDetachedDrawer"
                            >
                                改稿前 {{ detachedCount }}
                            </button>
                            <button
                                v-else-if="drawerMode === 'detached' && activeParagraphKey"
                                type="button"
                                class="nr-drawer__switch"
                                @click="drawerMode = 'paragraph'"
                            >
                                返回本段
                            </button>
                            <IconButton icon-class="i-lucide-x" size="sm" aria-label="关闭面板" title="关闭面板" @click="closeDrawer" />
                        </div>
                    </header>

                    <div class="nr-drawer__body">
                        <!-- 目录列表 -->
                        <template v-if="drawerMode === 'toc'">
                            <div v-for="group in tocVolumeGroups" :key="group.key" class="nr-toc-group">
                                <div class="nr-toc-group__title">{{ group.title }}</div>
                                <button
                                    v-for="ch in group.chapters"
                                    :key="ch.id"
                                    type="button"
                                    class="nr-toc-item"
                                    :class="{'is-active': ch.id === chapter.id}"
                                    @click="navigateChapter(ch.id, 'next')"
                                >
                                    <span class="nr-toc-item__title">{{ ch.title }}</span>
                                    <span class="nr-toc-item__words">{{ ch.wordCount.toLocaleString("zh-CN") }} 字</span>
                                </button>
                            </div>
                        </template>

                        <!-- 分页模式章末评论抽屉（Important #6） -->
                        <template v-else-if="drawerMode === 'chapter'">
                            <CommentThreadList
                                v-model:draft-value="chapterCommentDraft"
                                :threads="chapterThreads"
                                :total="chapterCommentsTotal"
                                :next-cursor="chapterCommentsCursor"
                                :loading="chapterCommentsLoading"
                                :loading-more="chapterCommentsLoadingMore"
                                :comments-enabled="commentsEnabled"
                                :work-author-id="workAuthorId"
                                :submitting="chapterCommentSubmitting"
                                :status-message="chapterCommentStatus"
                                :status-tone="chapterCommentStatusTone"
                                :list-error="chapterCommentsError"
                                placeholder-text="写下读完这一章的想法…"
                                compact
                                @submit-thread="submitChapterComment"
                                @submit-reply="submitChapterReply"
                                @load-more="loadChapterComments(true)"
                                @retry-list="loadChapterComments(false)"
                                @delete-comment="(id) => mutateCommentAndReload('chapter', () => ctx.api.deleteComment(id))"
                                @toggle-pin="(p) => mutateCommentAndReload('chapter', () => p.pinned ? ctx.api.unpinComment(p.commentId) : ctx.api.pinComment(p.commentId))"
                                @hide-comment="(id) => mutateCommentAndReload('chapter', () => ctx.api.hideComment(id))"
                                @admin-remove="(id) => mutateCommentAndReload('chapter', () => ctx.api.adminRemoveComment(id, {reason: '阅读页行内治理下架'}))"
                                @login-with-draft="(d) => handleLoginWithDraft(`chapter:${chapter!.id}`, d)"
                            />
                        </template>

                        <!-- 改稿前段评 -->
                        <template v-else-if="drawerMode === 'detached'">
                            <CommentThreadList
                                :threads="detachedThreads"
                                :total="detachedTotal"
                                :next-cursor="detachedCursor"
                                :loading="detachedLoading"
                                :loading-more="detachedLoadingMore"
                                :comments-enabled="false"
                                :work-author-id="workAuthorId"
                                :list-error="detachedError"
                                :show-composer="false"
                                show-detached-quote
                                empty-title="暂无改稿前的段评"
                                compact
                                @load-more="loadDetachedComments(true)"
                                @retry-list="loadDetachedComments(false)"
                                @delete-comment="(id) => mutateCommentAndReload('detached', () => ctx.api.deleteComment(id))"
                                @hide-comment="(id) => mutateCommentAndReload('detached', () => ctx.api.hideComment(id))"
                                @admin-remove="(id) => mutateCommentAndReload('detached', () => ctx.api.adminRemoveComment(id, {reason: '阅读页行内治理下架'}))"
                            />
                        </template>

                        <!-- 当前段评列表（发表框在下方常驻底区） -->
                        <template v-else>
                            <blockquote v-if="activeBlock" class="nr-quote-mini">
                                <span>{{ plainQuoteOf(activeBlock) }}</span>
                            </blockquote>

                            <CommentThreadList
                                :threads="paraThreads"
                                :total="paraTotal"
                                :next-cursor="paraCursor"
                                :loading="paraLoading"
                                :loading-more="paraLoadingMore"
                                :comments-enabled="commentsEnabled"
                                :work-author-id="workAuthorId"
                                :list-error="paraListError"
                                :show-composer="false"
                                empty-title="这一段还没有评论"
                                empty-description="在下方写下第一条批注，与其他读者并读交流。"
                                compact
                                @submit-reply="submitParagraphReply"
                                @load-more="activeParagraphKey && loadParagraphComments(activeParagraphKey, true)"
                                @retry-list="activeParagraphKey && loadParagraphComments(activeParagraphKey, false)"
                                @delete-comment="(id) => mutateCommentAndReload('para', () => ctx.api.deleteComment(id))"
                                @toggle-pin="(p) => mutateCommentAndReload('para', () => p.pinned ? ctx.api.unpinComment(p.commentId) : ctx.api.pinComment(p.commentId))"
                                @hide-comment="(id) => mutateCommentAndReload('para', () => ctx.api.hideComment(id))"
                                @admin-remove="(id) => mutateCommentAndReload('para', () => ctx.api.adminRemoveComment(id, {reason: '阅读页行内治理下架'}))"
                            />
                        </template>
                    </div>

                    <!-- 段评底部发表区 + 常驻 44px 零位移状态底轨（常态 vs 409 revision_outdated 原位替换） -->
                    <footer v-if="drawerMode === 'paragraph'" class="nr-composer">
                        <template v-if="!commentsEnabled">
                            <div class="nr-composer__foot">
                                <span class="nr-composer__ver">{{ t("work.commentsClosed") }}</span>
                            </div>
                        </template>
                        <template v-else>
                            <div class="nr-composer__input">
                                <Textarea
                                    v-model="paraDraft"
                                    :rows="2"
                                    placeholder="写下对这一段的评论…"
                                    data-comment-input
                                />
                            </div>
                            <div
                                class="nr-composer__foot"
                                :class="{
                                    'nr-composer__foot--warning': paraOutdated || (paraStatusTone === 'warning' && paraStatus),
                                    'nr-composer__foot--danger': paraStatusTone === 'error' && paraStatus,
                                }"
                                :role="paraOutdated || (paraStatusTone === 'error' && paraStatus) ? 'alert' : 'status'"
                                aria-live="polite"
                            >
                                <template v-if="paraOutdated">
                                    <span class="nr-composer__warn">
                                        <span class="i-lucide-alert-triangle nr-icon-xs" aria-hidden="true" />
                                        <span>章节刚更新 · 草稿已保留</span>
                                    </span>
                                    <Button
                                        variant="secondary"
                                        size="sm"
                                        class="nr-compact-btn"
                                        data-reader-refresh-revision
                                        @click="refreshAfterOutdated"
                                    >
                                        刷新并保留
                                    </Button>
                                </template>
                                <template v-else-if="ctx.sessionState.value === 'anonymous'">
                                    <span class="nr-composer__ver">{{ t("session.loginToContinue") }}</span>
                                    <Button
                                        variant="secondary"
                                        size="sm"
                                        data-comment-login
                                        @click="handleLoginWithDraft(`para:${chapter.id}:${activeParagraphKey}`, paraDraft)"
                                    >
                                        {{ t("brand.login") }}
                                    </Button>
                                </template>
                                <template v-else-if="ctx.sessionState.value === 'consent_required'">
                                    <span class="nr-composer__ver">{{ t("session.consentTitle") }}</span>
                                </template>
                                <template v-else-if="ctx.sessionState.value === 'banned'">
                                    <span class="nr-composer__ver">{{ t("session.bannedTitle") }}</span>
                                </template>
                                <template v-else-if="ctx.sessionState.value === 'unavailable'">
                                    <span class="nr-composer__ver">{{ t("session.unavailableNotice") }}</span>
                                    <Button variant="secondary" size="sm" @click="ctx.refreshSession()">{{ t("common.retry") }}</Button>
                                </template>
                                <template v-else-if="ctx.sessionState.value === 'loading'">
                                    <span class="nr-composer__ver">{{ t("common.loading") }}</span>
                                </template>
                                <template v-else>
                                    <span v-if="paraStatus" class="nr-composer__status">{{ paraStatus }}</span>
                                    <span v-else class="nr-composer__ver">第 {{ chapter.versionNo }} 版</span>
                                    <Button
                                        variant="primary"
                                        size="sm"
                                        :disabled="paraSubmitting || !paraDraft.trim()"
                                        data-comment-submit
                                        @click="submitParagraphComment"
                                    >
                                        {{ paraSubmitting ? t("common.saving") : t("reader.submitComment") }}
                                    </Button>
                                </template>
                            </div>
                        </template>
                    </footer>
                </aside>

                <!-- 桌面右下角克制轻工具组（唯一浮层玻璃，抽屉打开时自动退让） -->
                <div class="nr-float-tools nb-ui-popover-surface" role="toolbar" aria-label="阅读工具">
                    <IconButton icon-class="i-lucide-list" size="sm" title="目录" aria-label="目录" @click="openTocDrawer" />
                    <IconButton
                        icon-class="i-lucide-message-square-text"
                        size="sm"
                        :variant="prefs.showBubbles ? 'accent' : 'default'"
                        :title="prefs.showBubbles ? '关闭段评' : '显示段评'"
                        :aria-label="prefs.showBubbles ? '关闭段评' : '显示段评'"
                        @click="toggleParagraphComments"
                    />
                    <IconButton
                        :icon-class="isPaged ? 'i-lucide-scroll-text' : 'i-lucide-book-open'"
                        size="sm"
                        :variant="isPaged ? 'accent' : 'default'"
                        :title="isPaged ? '切回连续滚动' : '切到横排翻页'"
                        :aria-label="isPaged ? '切回连续滚动' : '切到横排翻页'"
                        @click="onModeUpdate(isPaged ? 'scroll' : 'paged-spread')"
                    />
                    <Popover v-model:open="settingsOpen" align="end" side="top" label="阅读设置">
                        <template #trigger>
                            <Button variant="ghost" size="sm" class="nr-aa-btn" data-reader-settings>Aa</Button>
                        </template>
                        <div class="nr-settings-pop">
                            <div class="nr-settings-row">
                                <span class="nr-settings-label">模式</span>
                                <SegmentedControl :model-value="prefs.mode" :options="modeOptions" size="xs" aria-label="阅读模式" @update:model-value="onModeUpdate" />
                            </div>
                            <div class="nr-settings-row">
                                <span class="nr-settings-label">字号</span>
                                <SegmentedControl :model-value="prefs.fontSize" :options="fontSizeOptions" size="xs" aria-label="正文字号" @update:model-value="onFontSizeUpdate" />
                            </div>
                            <div class="nr-settings-row">
                                <span class="nr-settings-label">章扉</span>
                                <SegmentedControl :model-value="prefs.folio" :options="folioOptions" size="xs" aria-label="章扉版式" @update:model-value="onFolioUpdate" />
                            </div>
                        </div>
                    </Popover>
                </div>

                <!-- 390px 手机端轻点 0 评论段底部两段式确认条 -->
                <div v-if="mobileSelectedBlock && mobileSelectedBlock.paragraphKey" class="nr-mobile-tapbar" data-mobile-tapbar>
                    <span class="nr-mobile-tapbar__quote">{{ plainQuoteOf(mobileSelectedBlock) }}</span>
                    <Button variant="primary" size="sm" @click="openParagraphDrawer(mobileSelectedBlock.paragraphKey)">
                        写段评
                    </Button>
                    <IconButton icon-class="i-lucide-x" size="sm" aria-label="取消选中" title="取消选中" @click="mobileEmptyParagraphKey = null" />
                </div>
            </div>
        </div>
    </AppShell>
</template>

<style scoped>
.nr-root {
    container-type: size;
    position: relative;
    width: 100%;
    height: 100vh;
    background: var(--bg-main);
    color: var(--text-main);
    font-family: var(--font-ui);
    overflow: hidden;
}

.nr-lamp {
    position: absolute;
    inset: 0;
    pointer-events: none;
    background: radial-gradient(
        ellipse 66% 52% at 50% 0%,
        color-mix(in srgb, var(--page-surface, var(--bg-panel)) 42%, transparent),
        transparent 72%
    );
}

.nr-center-state {
    position: relative;
    z-index: 1;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
}

.nr-muted {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.nr-viewport {
    position: relative;
    z-index: 1;
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: row;
    align-items: stretch;
    justify-content: center;
    overflow: hidden;
}

.nr-stage {
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    justify-content: center;
    align-items: stretch;
    gap: 20px;
    overflow: hidden;
}

.nr-stage--scroll {
    overflow-y: auto;
    align-items: flex-start;
    padding: 24px 28px 56px;
    scrollbar-gutter: stable;
}

.nr-stage--paged {
    padding: 20px 28px 24px;
    align-items: center;
}

.nr-scroll-area {
    display: flex;
    justify-content: center;
    flex-shrink: 0;
}

.nr-paper {
    position: relative;
}

.nr-paper--scroll {
    width: min(760px, 100%);
    padding: 28px 88px 34px 80px;
}

/* 书眉 / 书脚（30px，单横线） */
.nr-running-head {
    height: 30px;
    padding-bottom: 8px;
    margin-bottom: 34px;
    border-bottom: 1px solid var(--page-rule, var(--divider));
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    font-size: var(--text-2xs);
    color: var(--text-muted);
    letter-spacing: 0.04em;
    flex-shrink: 0;
}

.nr-running-head--paged {
    margin-bottom: 18px;
}

.nr-crumb-back {
    min-height: 24px;
    padding: 0 4px 0 0;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: var(--text-secondary);
    text-decoration: none;
    font-size: var(--text-2xs);
    letter-spacing: 0.03em;
    transition: color var(--motion-fast) var(--ease-layout);
    white-space: nowrap;
}

.nr-crumb-back:hover {
    color: var(--page-ink, var(--text-main));
}

.nr-running-head__vol {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nr-mobile-tools {
    display: none;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
}

.nr-running-foot {
    height: 30px;
    padding-top: 10px;
    margin-top: 32px;
    border-top: 1px solid var(--page-rule, var(--divider));
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    flex-shrink: 0;
}

.nr-running-foot--paged {
    margin-top: 12px;
}

.nr-running-foot__title {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nr-foot-progress {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-shrink: 0;
}

.nr-progress-track {
    width: 88px;
    height: 1.5px;
    background: var(--page-rule, var(--divider));
    border-radius: var(--radius-pill);
    overflow: hidden;
}

.nr-progress-track--wide {
    width: 140px;
}

.nr-progress-fill {
    display: block;
    height: 100%;
    background: var(--accent-main);
    opacity: 0.78;
    transition: width var(--motion-move) var(--ease-layout);
}

/* 正文段落与去框化页边批注 */
.nr-prose {
    max-width: var(--reading-measure, 34em);
}

.nr-prose--paged {
    line-height: 1.84;
    max-width: none;
}

.nr-para {
    position: relative;
    margin-bottom: 0.9em;
    border-radius: 3px;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.nr-para.is-active {
    background: color-mix(in srgb, var(--accent-main) 5%, transparent);
}

.nr-para.is-active::before {
    content: "";
    position: absolute;
    top: 4px;
    bottom: 4px;
    left: -14px;
    width: 2px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--accent-main) 72%, transparent);
}

.nr-para.is-mobile-picked {
    background: color-mix(in srgb, var(--accent-main) 8%, transparent);
}

.nr-scene-break {
    margin: 1.35em 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 18px;
    font-family: var(--font-display);
    font-size: 13px;
    color: var(--page-ink, var(--text-main));
    opacity: 0.34;
}

.nr-margin-rail {
    position: absolute;
    top: 2px;
    width: 36px;
    display: flex;
    align-items: center;
}

.nr-margin-rail--right {
    right: -54px;
    justify-content: flex-start;
}

.nr-margin-rail--left {
    left: -54px;
    justify-content: flex-end;
}

.nr-margin-num,
.nr-margin-add {
    min-width: 28px;
    min-height: 28px;
    padding: 0 6px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--page-ink, var(--text-main));
    font-family: var(--font-ui);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition:
        opacity var(--motion-fast) var(--ease-layout),
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}

.nr-margin-num {
    opacity: 0.56;
}

.nr-margin-num span {
    padding-bottom: 1px;
    border-bottom: 1px solid var(--page-rule, var(--divider));
    line-height: 1.15;
}

.nr-margin-num:hover {
    opacity: 1;
    background: var(--bg-hover);
}

.nr-margin-num.is-selected {
    opacity: 1;
    background: var(--accent-bg);
    color: var(--accent-text);
    font-weight: 600;
}

.nr-margin-num.is-selected span {
    border-bottom-color: currentColor;
}

.nr-margin-add {
    opacity: 0;
    color: var(--text-muted);
}

.nr-para:hover .nr-margin-add,
.nr-margin-add:focus-visible {
    opacity: 0.72;
}

.nr-margin-add:hover {
    opacity: 1;
    background: var(--bg-hover);
    color: var(--text-main);
}

.nr-inline-mark {
    display: none;
    margin-left: 6px;
    min-width: 24px;
    min-height: 24px;
    padding: 0 5px;
    border: 0;
    border-bottom: 1px solid var(--page-rule, var(--divider));
    border-radius: 4px;
    background: color-mix(in srgb, var(--bg-subtle) 70%, transparent);
    color: var(--text-secondary);
    font-family: var(--font-ui);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    cursor: pointer;
}

.nr-inline-mark.is-selected {
    background: var(--accent-bg);
    color: var(--accent-text);
    border-bottom-color: transparent;
}

/* 章末手笺与切章 */
.nr-ch-footer {
    margin-top: 38px;
    display: flex;
    flex-direction: column;
    gap: 24px;
}

.nr-note-card {
    padding: 16px 22px;
    border-top: 3px double var(--page-rule, var(--divider));
    border-bottom: 1px solid var(--page-rule, var(--divider));
    background: color-mix(in srgb, var(--bg-subtle) 52%, var(--page-surface, var(--bg-panel)));
}

.nr-note-card--compact {
    margin-top: auto;
    padding: 12px 16px;
}

.nr-note-card__head {
    font-size: var(--text-2xs);
    letter-spacing: 0.08em;
    color: var(--text-muted);
    margin-bottom: 6px;
}

.nr-note-card__body {
    margin: 0;
    font-family: var(--font-emphasis, var(--font-display));
    font-size: 14px;
    line-height: 1.75;
    color: var(--text-secondary);
    white-space: pre-wrap;
}

.nr-ch-nav {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: 8px;
}

.nr-ch-nav__btn {
    min-height: 36px;
    padding: 0 10px;
    border: 1px solid var(--page-rule, var(--divider));
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-secondary);
    font-family: inherit;
    font-size: var(--text-xs);
    display: inline-flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
    min-width: 0;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.nr-ch-nav__btn span {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nr-ch-nav__btn--right {
    justify-content: flex-end;
}

.nr-ch-nav__btn:hover:not(:disabled) {
    background: var(--bg-hover);
    color: var(--text-main);
}

.nr-ch-nav__btn:disabled {
    opacity: 0.4;
    cursor: default;
}

.nr-end-comments {
    border-top: 1px solid var(--page-rule, var(--divider));
    padding-top: 12px;
}

.nr-end-list {
    padding-top: 12px;
}

/* 横排分页与双页书脊中缝 */
.nr-paged-shell {
    flex: 1;
    min-width: 0;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
}

.nr-book-frame {
    position: relative;
    width: min(760px, 100%);
    height: min(820px, 100%);
    display: flex;
    align-items: stretch;
    justify-content: center;
}

.nr-book-frame--spread {
    width: min(1180px, 100%);
}

.nr-paper--paged {
    width: 100%;
    height: 100%;
    padding: 22px 76px 18px 68px;
    display: flex;
    flex-direction: column;
    overflow: hidden;
}

.nr-paper--spread {
    padding: 22px 72px 18px 72px;
}

.nr-crease {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 50%;
    width: 56px;
    transform: translateX(-50%);
    pointer-events: none;
    background: linear-gradient(
        90deg,
        transparent 0%,
        color-mix(in srgb, var(--shadow-color) 6%, transparent) 38%,
        color-mix(in srgb, var(--shadow-color) 14%, transparent) 50%,
        color-mix(in srgb, var(--shadow-color) 5%, transparent) 64%,
        transparent 100%
    );
    opacity: 0.82;
    transition: opacity var(--motion-move) var(--ease-layout);
}

.nr-crease::after {
    content: "";
    position: absolute;
    top: 12px;
    bottom: 12px;
    left: 50%;
    width: 1px;
    background: var(--page-rule, var(--divider));
    opacity: 0.6;
}

.nr-crease.is-pulsing {
    opacity: 1;
}

.nr-paged-grid {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
}

.nr-paged-grid--spread {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 88px;
}

.nr-leaf {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    overflow-x: visible;
    overflow-y: clip;
    padding-top: 4px;
}

.nr-colophon {
    margin: auto;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
}

.nr-colophon__orn {
    font-size: 12px;
    color: var(--page-ink, var(--text-main));
    opacity: 0.28;
}

.nr-colophon__label {
    margin: 0;
    font-family: var(--font-display);
    font-size: 13px;
    color: var(--text-muted);
}

.nr-paged-controls {
    display: flex;
    align-items: center;
    gap: 12px;
}

.nr-foot-btn {
    min-height: 24px;
    padding: 0 6px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-secondary);
    font-family: inherit;
    font-size: var(--text-2xs);
    white-space: nowrap;
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    gap: 2px;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.nr-foot-btn:hover:not(:disabled) {
    background: var(--bg-hover);
    color: var(--text-main);
}

.nr-foot-btn:disabled {
    opacity: 0.35;
    cursor: default;
}

.nr-page-num {
    min-width: 72px;
    font-variant-numeric: tabular-nums;
}

.nr-page-num:last-child {
    text-align: right;
}

.nr-edge-hit {
    position: absolute;
    top: 56px;
    bottom: 52px;
    width: 48px;
    border: 0;
    background: transparent;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    z-index: 4;
    color: var(--text-muted);
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.nr-edge-hit--left {
    left: -52px;
}

.nr-edge-hit--right {
    right: -52px;
}

.nr-edge-hit__badge {
    width: 30px;
    height: 30px;
    border-radius: var(--radius-pill);
    background: var(--bg-panel);
    border: 1px solid var(--border-color);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    opacity: 0.42;
    transition: opacity var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}

.nr-edge-hit:hover:not(:disabled) .nr-edge-hit__badge {
    opacity: 1;
    background: var(--bg-hover);
    color: var(--text-main);
}

.nr-edge-hit:disabled {
    opacity: 0;
    pointer-events: none;
}

/* 停靠段评/目录抽屉（底面退至 --bg-sidebar，拉开纸亮器退层级） */
.nr-drawer {
    position: relative;
    align-self: center;
    margin: 24px 24px 24px 0;
    width: 388px;
    height: calc(100vh - 48px);
    max-height: 820px;
    flex-shrink: 0;
    background: var(--bg-sidebar);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-panel);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    box-shadow: var(--shell-card-shadow);
}

.nr-drawer__head {
    height: 46px;
    padding: 0 10px 0 16px;
    border-bottom: 1px solid var(--divider);
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-shrink: 0;
}

.nr-drawer__title-group {
    display: flex;
    align-items: center;
    gap: 8px;
}

.nr-drawer__title {
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--text-main);
}

.nr-drawer__count {
    font-size: var(--text-xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.nr-drawer__head-right {
    display: flex;
    align-items: center;
    gap: 4px;
}

.nr-drawer__switch {
    min-height: 26px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-muted);
    font-family: inherit;
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    cursor: pointer;
}

.nr-drawer__switch:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.nr-drawer__body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 14px 16px;
    scrollbar-gutter: stable;
}

.nr-quote-mini {
    margin: 0 0 12px;
    padding: 8px 12px;
    border-left: 2px solid var(--page-rule, var(--divider));
    background: color-mix(in srgb, var(--page-surface, var(--bg-panel)) 72%, transparent);
    font-family: var(--font-emphasis, var(--font-display));
    font-size: 13px;
    line-height: 1.62;
    color: var(--text-secondary);
}

.nr-toc-group {
    margin-bottom: 14px;
}

.nr-toc-group__title {
    font-size: var(--text-2xs);
    font-weight: 600;
    color: var(--text-muted);
    padding: 4px 8px;
}

.nr-toc-item {
    width: 100%;
    min-height: 32px;
    padding: 4px 8px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-main);
    font-family: inherit;
    font-size: var(--text-xs);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    cursor: pointer;
    text-align: left;
}

.nr-toc-item:hover {
    background: var(--bg-hover);
}

.nr-toc-item.is-active {
    background: var(--accent-bg);
    color: var(--accent-text);
    font-weight: 500;
}

.nr-toc-item__title {
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nr-toc-item__words {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    flex-shrink: 0;
}

/* 段评发表区 + 常驻 44px 零位移状态底轨 */
.nr-composer {
    border-top: 1px solid var(--divider);
    background: var(--bg-panel);
    flex-shrink: 0;
}

.nr-composer__input {
    padding: 10px 14px 8px;
}

.nr-composer__foot {
    height: 44px;
    padding: 0 14px;
    border-top: 1px solid var(--divider);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}

.nr-composer__foot--warning {
    background: var(--status-warning-bg);
    border-top-color: var(--status-warning-border);
    box-shadow: inset 3px 0 0 var(--status-warning);
}

.nr-composer__foot--danger {
    background: var(--status-danger-bg);
    border-top-color: var(--status-danger-border);
    box-shadow: inset 3px 0 0 var(--status-danger);
}

.nr-composer__ver {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nr-composer__status {
    font-size: var(--text-2xs);
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nr-composer__warn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: var(--text-2xs);
    font-weight: 500;
    color: var(--status-warning);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nr-compact-btn {
    height: 26px;
    padding-inline: 8px;
    font-size: var(--text-2xs);
    flex-shrink: 0;
}

/* 桌面右下角极简轻浮工具组（全页唯一玻璃层） */
.nr-float-tools {
    position: absolute;
    right: 22px;
    bottom: 20px;
    z-index: 12;
    padding: 4px;
    border-radius: var(--radius-panel);
    display: flex;
    align-items: center;
    gap: 2px;
}

.nr-root.is-drawer-open .nr-float-tools {
    display: none;
}

.nr-aa-btn {
    font-family: var(--font-display);
    font-weight: 600;
    min-width: 30px;
    padding-inline: 6px;
}

.nr-settings-pop {
    width: 248px;
    padding: 4px 2px;
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.nr-settings-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
}

.nr-settings-label {
    font-size: var(--text-xs);
    color: var(--text-secondary);
    flex-shrink: 0;
}

.nr-mobile-tapbar {
    position: absolute;
    left: 12px;
    right: 12px;
    bottom: 12px;
    z-index: 24;
    padding: 8px 10px 8px 14px;
    background: var(--bg-panel);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-panel);
    box-shadow: var(--elevation-popover);
    display: flex;
    align-items: center;
    gap: 8px;
}

.nr-mobile-tapbar__quote {
    flex: 1;
    min-width: 0;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nr-icon-sm {
    width: 15px;
    height: 15px;
}

.nr-icon-xs {
    width: 13px;
    height: 13px;
}

.nr-icon-2xs {
    width: 11px;
    height: 11px;
}

/* 中窄屏抽屉退为右侧覆盖 */
@container (max-width: 1180px) {
    .nr-drawer {
        position: absolute;
        margin: 0;
        top: 12px;
        right: 12px;
        bottom: 12px;
        height: auto;
        max-height: none;
        z-index: 20;
        box-shadow: var(--elevation-popover);
    }
    .nr-edge-hit--left {
        left: 6px;
    }

    .nr-edge-hit--right {
        right: 6px;
    }
}

/* 390px 手机端满宽纸面 + 顶行工具 + 底部抽屉 */
@container (max-width: 640px) {
    .nr-stage--scroll,
    .nr-stage--paged {
        padding: 0;
    }

    .nr-scroll-area {
        width: 100%;
    }

    .nr-book-frame {
        width: 100%;
        height: 100%;
    }

    .nr-paper,
    .nr-paper--scroll,
    .nr-paper--paged {
        width: 100%;
        border: 0;
        border-radius: 0;
        box-shadow: none;
        padding: 14px 20px 28px;
    }

    .nr-running-head__vol {
        display: none;
    }

    .nr-mobile-tools {
        display: flex;
    }

    .nr-float-tools,
    .nr-margin-rail,
    .nr-edge-hit {
        display: none;
    }

    .nr-para--p {
        text-indent: 2em;
    }

    .nr-para--p :deep(.novels-prose),
    .nr-para--p :deep(.novels-prose > p) {
        display: inline;
        margin: 0;
        text-indent: 0;
    }

    .nr-inline-mark {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        text-indent: 0;
        vertical-align: middle;
    }

    .nr-drawer {
        margin: 0;
        left: 0;
        right: 0;
        top: auto;
        bottom: 0;
        width: 100%;
        height: 68vh;
        border-radius: var(--radius-panel) var(--radius-panel) 0 0;
    }
    .nr-paged-controls {
        gap: 8px;
    }

    .nr-progress-track--wide {
        width: 56px;
    }

    .nr-page-num {
        min-width: auto;
        white-space: nowrap;
    }

    .nr-page-num:last-child {
        display: none;
    }
}

@media (prefers-reduced-motion: reduce) {
    .nr-crease,
    .nr-progress-fill {
        transition: none;
    }
}

.nr-measure-layer {
    position: absolute;
    left: -99999px;
    top: 0;
    visibility: hidden;
    pointer-events: none;
    height: auto;
    overflow: visible;
}

.nr-measure-item {
    margin-bottom: 14px;
}

.nr-paged-end-actions,
.nr-colophon__actions {
    margin-top: 12px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 8px;
}
</style>
