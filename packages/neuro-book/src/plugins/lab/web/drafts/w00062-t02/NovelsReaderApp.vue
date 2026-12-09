<script setup lang="ts">
/**
 * w00062 t02 第 2 轮小说站阅读器原型装配入口（Lab 组件名 `NovelsReaderApp`）。
 * 负责将纯 TS 核心 `reader/reader-core.ts`、无状态子组件（Stage、Chrome、Settings、Progress、Toc、ListenBar）、
 * 第 1 轮可复用评论组件 `NovelsReadingComments.vue` 与样本数据 `reader/samples.ts` 衔接起来，
 * 全部状态保存在组件实例内，不写入 `localStorage` 或修改真实路由。
 */
import {Button, Drawer, IconButton, ModalDialog, Popover, SegmentedControl, Tooltip} from "@notnotype/nb-ui/components";
import type {SegmentedControlOption, SegmentedControlValue} from "@notnotype/nb-ui/components";
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from "vue";

import {useLabAppearanceSync} from "../w00062-t01/appearance";
import NovelsReadingComments from "./NovelsReadingComments.vue";
import {appendReplyToThread, insertCommentThread, type ReaderRole, type ReadingLatencyMs, type SampleCommentThread} from "./model";
import NovelsReaderChrome from "./reader/NovelsReaderChrome.vue";
import NovelsReaderListenBar from "./reader/NovelsReaderListenBar.vue";
import NovelsReaderProgress from "./reader/NovelsReaderProgress.vue";
import NovelsReaderSettings from "./reader/NovelsReaderSettings.vue";
import type {QuoteStyle} from "./reader/NovelsReaderBlockHtml.vue";
import NovelsReaderStage, {type ReaderPageChangePayload, type ReaderProgressPayload} from "./reader/NovelsReaderStage.vue";
import NovelsReaderToc from "./reader/NovelsReaderToc.vue";
import {
    blockSpeakableText,
    createDefaultReaderPrefs,
    DEFAULT_GESTURE_CONFIG,
    DESKTOP_DOCK_WIDTH,
    GESTURE_ZONE_PRESETS,
    JUMP_RETURN_TIMEOUT_MS,
    MOBILE_BREAKPOINT,
    nextThemeMode,
    resolveReaderKeyCommand,
    SPREAD_MIN_WIDTH,
    type GestureZonePresetId,
    type ListenBarMode,
    type ReaderDrawerKind,
    type ReaderGestureConfig,
    type ReaderJumpAnchor,
    type ReaderKeyCommand,
    type ReaderPrefs,
    type ReaderSource,
    type ReaderThemeMode,
    type ReadingMode,
    type TapAction,
} from "./reader/reader-core";
import {
    buildReaderVolumeGroups,
    cloneChapterComments,
    cloneParagraphComments,
    DEMO_LISTEN_STATUS,
    getSampleChapter,
    getQuoteShowcaseChapter,
    QUOTE_SHOWCASE_CHAPTER_ID,
    getSampleWork,
    SAMPLE_READER_USER,
} from "./reader/samples";

const props = withDefaults(
    defineProps<{
        readonly initialWorkId?: string;
        readonly initialChapterId?: string;
        readonly initialRole?: ReaderRole;
        readonly initialReadingMode?: ReadingMode;
        readonly initialTheme?: ReaderThemeMode;
        /** 缺省时不传：移动端以沉浸态（false）进入，桌面端顶栏默认常驻（true）。 */
        readonly initialBarsOpen?: boolean;
        readonly initialDrawer?: ReaderDrawerKind;
        readonly initialParagraphKey?: string | null;
        readonly initialListenMode?: ListenBarMode;
        readonly initialListenOpen?: boolean;
        readonly initialLoading?: boolean;
        readonly initialUnsupportedSource?: boolean;
        readonly initialCommentsDisabled?: boolean;
        readonly initialOversizedBlock?: boolean;
        readonly initialBlockIndex?: number;
        readonly initialReturnAnchor?: boolean;
        readonly initialZonePreset?: GestureZonePresetId;
        readonly initialLatencyMs?: ReadingLatencyMs;
        /** 仅原型阶段切换引用与标注样式方向，实现时移除。 */
        readonly initialQuoteStyle?: QuoteStyle;
    }>(),
    {
        initialWorkId: "qingdeng-lu",
        initialChapterId: "ch-38",
        initialRole: "user",
        initialReadingMode: "scroll",
        initialTheme: "follow",
        initialBarsOpen: undefined,
        initialDrawer: "closed",
        initialParagraphKey: "p-1",
        initialListenMode: "reserved",
        initialListenOpen: false,
        initialLoading: false,
        initialUnsupportedSource: false,
        initialCommentsDisabled: false,
        initialOversizedBlock: false,
        initialBlockIndex: 0,
        initialReturnAnchor: false,
        initialZonePreset: "balanced",
        initialLatencyMs: 0,
        initialQuoteStyle: "a",
    },
);

const rootRef = ref<HTMLElement | null>(null);
const stageRef = ref<InstanceType<typeof NovelsReaderStage> | null>(null);
const {setAppearance} = useLabAppearanceSync(rootRef);

const work = computed(() => getSampleWork(props.initialWorkId));
const firstChapterId = computed(() => work.value.chapters[0]?.id ?? "ch-01");
const lastChapterId = computed(() => work.value.chapters[work.value.chapters.length - 1]?.id ?? "ch-38");

const chapterId = ref<string>(props.initialChapterId);
const role = ref<ReaderRole>(props.initialRole);
const prefs = ref<ReaderPrefs>(createDefaultReaderPrefs({mode: props.initialReadingMode, theme: props.initialTheme}));
const mobileBarsOpen = ref<boolean>(props.initialBarsOpen ?? (props.initialDrawer !== "closed" && props.initialDrawer !== "toc" && props.initialDrawer !== "paragraph" && props.initialDrawer !== "chapter"));
const desktopBarsOpen = ref<boolean>(props.initialBarsOpen ?? true);
const drawer = ref<ReaderDrawerKind>(props.initialDrawer);
const activeParagraphKey = ref<string | null>(props.initialParagraphKey);
const tocReversed = ref(false);
const listenMode = ref<ListenBarMode>(props.initialListenMode);
const listenOpen = ref<boolean>(props.initialListenMode === "demo" && props.initialListenOpen);
const listenPlaying = ref<boolean>(true);
const loading = ref<boolean>(props.initialLoading);
const unsupportedSource = ref<boolean>(props.initialUnsupportedSource);
const commentsDisabled = ref<boolean>(props.initialCommentsDisabled);
const oversizedBlock = ref<boolean>(props.initialOversizedBlock);
const latencyMs = ref<ReadingLatencyMs>(props.initialLatencyMs);
const chapterTransitionKey = ref(0);
const quoteStyle = ref<QuoteStyle>(props.initialQuoteStyle);

const zonePreset = ref<GestureZonePresetId>(props.initialZonePreset);
const swipeEnabled = ref<boolean>(DEFAULT_GESTURE_CONFIG.swipeEnabled);
const tapToToggleInScroll = ref<boolean>(DEFAULT_GESTURE_CONFIG.tapToToggleInScroll);

const gestureConfig = computed<ReaderGestureConfig>(() => {
    const preset = GESTURE_ZONE_PRESETS[zonePreset.value];
    return {
        ...DEFAULT_GESTURE_CONFIG,
        leftZoneRatio: preset.leftZoneRatio,
        rightZoneRatio: preset.rightZoneRatio,
        bothMarginsAdvance: preset.bothMarginsAdvance,
        swipeEnabled: swipeEnabled.value,
        tapToToggleInScroll: tapToToggleInScroll.value,
    };
});

const containerWidth = ref<number>(typeof window !== "undefined" ? window.innerWidth : 1440);
const hasAnimated = ref(false);
const currentProgress = ref(0);
const currentPageIndex = ref(0);
const totalPages = ref(1);
const currentBlockIndex = ref(props.initialBlockIndex);
const returnAnchor = ref<ReaderJumpAnchor | null>(null);
const lastTapAction = ref<TapAction | "idle">("idle");
const lastKeyCommand = ref<ReaderKeyCommand | "idle">("idle");

const chapterComments = ref<Record<string, SampleCommentThread[]>>(cloneChapterComments());
const paragraphComments = ref<Record<string, Record<string, SampleCommentThread[]>>>(cloneParagraphComments());
const chapterDraft = ref("");
const paragraphDraft = ref("");

const loginModalOpen = ref(false);
const backNoticeVisible = ref(false);
let latencyTimer: ReturnType<typeof setTimeout> | null = null;
let returnAnchorTimer: ReturnType<typeof setTimeout> | null = null;
let backNoticeTimer: ReturnType<typeof setTimeout> | null = null;
let scrubSessionActive = false;
let scrubSessionTimer: ReturnType<typeof setTimeout> | null = null;
let rootResizeObserver: ResizeObserver | null = null;

const isMobile = computed(() => containerWidth.value <= MOBILE_BREAKPOINT);
const desktopDockOpen = computed(() => !isMobile.value && (drawer.value === "paragraph" || drawer.value === "chapter"));
const canSpread = computed(() => !isMobile.value && containerWidth.value >= SPREAD_MIN_WIDTH && !desktopDockOpen.value);
const effectiveMode = computed<ReadingMode>(() =>
    prefs.value.mode === "paged-spread" && !canSpread.value ? "paged-single" : prefs.value.mode,
);
const isPaged = computed(() => effectiveMode.value !== "scroll");
const barsOpen = computed<boolean>({
    get: () => (isMobile.value ? mobileBarsOpen.value : desktopBarsOpen.value),
    set: (next) => {
        if (isMobile.value) mobileBarsOpen.value = next;
        else desktopBarsOpen.value = next;
    },
});
const topBarVisible = computed(() => barsOpen.value);
const bottomBarVisible = computed(() => isMobile.value && barsOpen.value);
const commentsDrawerOpen = computed(() => drawer.value === "paragraph" || drawer.value === "chapter");

const currentSample = computed(() =>
    chapterId.value === QUOTE_SHOWCASE_CHAPTER_ID
        ? getQuoteShowcaseChapter(work.value, {includeOversizedBlock: oversizedBlock.value})
        : getSampleChapter(work.value, chapterId.value, {includeOversizedBlock: oversizedBlock.value}),
);
const currentChapterMeta = computed(() => currentSample.value?.meta ?? null);
const currentSource = computed<ReaderSource>(() => {
    if (unsupportedSource.value) {
        // 原型边界态：构造判别联合之外的 kind，验证 Stage 渲染 EmptyState(“暂不支持这种内容”)。
        return {kind: "epub"} as unknown as ReaderSource;
    }
    return {kind: "blocks", blocks: currentSample.value?.blocks ?? []};
});
const volumeGroups = computed(() => buildReaderVolumeGroups(work.value, tocReversed.value));
const commentsEnabled = computed(() => !commentsDisabled.value && work.value.commentsEnabled);

const activeChapterThreads = computed<readonly SampleCommentThread[]>(() =>
    currentChapterMeta.value ? (chapterComments.value[currentChapterMeta.value.id] ?? []) : [],
);

const paragraphCommentCounts = computed<Record<string, number>>(() => {
    const id = currentChapterMeta.value?.id;
    if (!id) return {};
    const byKey = paragraphComments.value[id] ?? {};
    const out: Record<string, number> = {};
    for (const [key, list] of Object.entries(byKey)) {
        if (list.length > 0) out[key] = list.length;
    }
    return out;
});

const totalCommentCount = computed(() => {
    const paraSum = Object.values(paragraphCommentCounts.value).reduce((sum, n) => sum + n, 0);
    return activeChapterThreads.value.length + paraSum;
});

const activeParagraphThreads = computed<readonly SampleCommentThread[]>(() => {
    const id = currentChapterMeta.value?.id;
    const key = activeParagraphKey.value;
    if (!id || !key) return [];
    return paragraphComments.value[id]?.[key] ?? [];
});

const activeParagraphExcerpt = computed(() => {
    const key = activeParagraphKey.value;
    const sample = currentSample.value;
    if (!key || !sample) return "";
    const block = sample.blocks.find((item) => item.paragraphKey === key);
    if (!block) return "";
    const plain = blockSpeakableText(block);
    return plain.length > 96 ? `${plain.slice(0, 96)}…` : plain;
});

const commentTabOptions = computed<SegmentedControlOption[]>(() => [
    {value: "paragraph", label: `段评（${activeParagraphThreads.value.length}）`},
    {value: "chapter", label: `章评（${activeChapterThreads.value.length}）`},
]);

const stageDockStyle = computed<Record<string, string>>(() =>
    desktopDockOpen.value ? {paddingRight: `${DESKTOP_DOCK_WIDTH}px`} : ({} as Record<string, string>),
);

const showFloatingReturnChip = computed(() => returnAnchor.value !== null && drawer.value !== "progress");

function syncThemeToLabHost(next: ReaderThemeMode): void {
    setAppearance(next === "follow" ? "system" : next);
}

function updatePrefs(next: ReaderPrefs): void {
    const themeChanged = next.theme !== prefs.value.theme;
    prefs.value = next;
    if (themeChanged) {
        syncThemeToLabHost(next.theme);
    }
}

function resetPrefs(): void {
    updatePrefs(createDefaultReaderPrefs());
}

function cycleTheme(): void {
    updatePrefs({...prefs.value, theme: nextThemeMode(prefs.value.theme)});
}

function scheduleReturnAnchorClear(): void {
    if (returnAnchorTimer !== null) clearTimeout(returnAnchorTimer);
    returnAnchorTimer = setTimeout(() => {
        returnAnchor.value = null;
        returnAnchorTimer = null;
    }, JUMP_RETURN_TIMEOUT_MS);
}

function captureReturnAnchor(): void {
    const meta = currentChapterMeta.value;
    if (!meta) return;
    const shortPos = isPaged.value ? `第 ${currentPageIndex.value + 1} 页` : `${currentProgress.value}%`;
    returnAnchor.value = {
        chapterId: meta.id,
        chapterTitle: meta.title,
        mode: effectiveMode.value,
        progress: currentProgress.value,
        pageIndex: currentPageIndex.value,
        totalPages: totalPages.value,
        blockIndex: currentBlockIndex.value,
        label: `${meta.ordinal} · ${shortPos}`,
    };
    scheduleReturnAnchorClear();
}

function clearReturnAnchor(): void {
    if (returnAnchorTimer !== null) {
        clearTimeout(returnAnchorTimer);
        returnAnchorTimer = null;
    }
    returnAnchor.value = null;
    scrubSessionActive = false;
}

function navigateToChapter(targetId: string, options?: {readonly recordAnchor?: boolean; readonly restore?: ReaderJumpAnchor}): void {
    if (options?.recordAnchor && targetId !== chapterId.value) {
        captureReturnAnchor();
    }
    if (latencyTimer !== null) {
        clearTimeout(latencyTimer);
        latencyTimer = null;
    }
    const apply = async () => {
        unsupportedSource.value = false;
        chapterId.value = targetId;
        loading.value = false;
        chapterTransitionKey.value += 1;
        await nextTick();
        if (options?.restore) {
            if (isPaged.value) stageRef.value?.jumpToPage(options.restore.pageIndex);
            else stageRef.value?.jumpToProgress(options.restore.progress);
        }
    };
    if (latencyMs.value > 0) {
        loading.value = true;
        latencyTimer = setTimeout(() => {
            latencyTimer = null;
            void apply();
        }, latencyMs.value);
    } else {
        void apply();
    }
}

function handleSelectChapterFromToc(targetId: string): void {
    drawer.value = "closed";
    if (isMobile.value) mobileBarsOpen.value = false;
    if (targetId === chapterId.value) return;
    navigateToChapter(targetId, {recordAnchor: true});
}

function handlePrevChapter(recordAnchor = false): void {
    const prev = currentChapterMeta.value?.prevChapterId;
    if (!prev) return;
    navigateToChapter(prev, {recordAnchor});
}

function handleNextChapter(recordAnchor = false): void {
    const next = currentChapterMeta.value?.nextChapterId;
    if (!next) return;
    navigateToChapter(next, {recordAnchor});
}

function beginScrubSession(): void {
    if (!scrubSessionActive) {
        captureReturnAnchor();
        scrubSessionActive = true;
    }
    if (scrubSessionTimer !== null) clearTimeout(scrubSessionTimer);
    scrubSessionTimer = setTimeout(() => {
        scrubSessionActive = false;
        scrubSessionTimer = null;
    }, 1200);
}

function handleSeekProgress(percent: number): void {
    beginScrubSession();
    stageRef.value?.jumpToProgress(percent);
}

function handleSeekPage(pageIndex: number): void {
    beginScrubSession();
    stageRef.value?.jumpToPage(pageIndex);
}

function handleReturnToAnchor(): void {
    const anchor = returnAnchor.value;
    if (!anchor) return;
    clearReturnAnchor();
    if (anchor.chapterId !== chapterId.value) {
        navigateToChapter(anchor.chapterId, {restore: anchor});
        return;
    }
    if (isPaged.value) {
        stageRef.value?.jumpToPage(anchor.pageIndex);
    } else {
        stageRef.value?.jumpToProgress(anchor.progress);
    }
}

function handleStageTap(action: TapAction): void {
    lastTapAction.value = action;
    if (action === "toggle-bars") {
        const nextOpen = !barsOpen.value;
        barsOpen.value = nextOpen;
        if (!nextOpen && (drawer.value === "settings" || drawer.value === "progress")) {
            drawer.value = "closed";
        }
    } else if (action === "close-bars") {
        barsOpen.value = false;
        if (drawer.value === "settings" || drawer.value === "progress") {
            drawer.value = "closed";
        }
    }
}

function handleStageScrollStart(): void {
    if (isMobile.value && mobileBarsOpen.value && drawer.value === "closed") {
        mobileBarsOpen.value = false;
    }
}

function handlePageChange(payload: ReaderPageChangePayload): void {
    currentPageIndex.value = payload.pageIndex;
    totalPages.value = payload.totalPages;
    currentBlockIndex.value = payload.firstBlockIndex;
}

function handleProgressChange(payload: ReaderProgressPayload): void {
    currentProgress.value = payload.percent;
    currentBlockIndex.value = payload.firstBlockIndex;
}

function handleLinkClick(payload: {readonly href: string; readonly text: string}): void {
    if (!payload.href.startsWith("#footnote-")) return;
    const id = payload.href.slice("#footnote-".length);
    const block = currentSample.value?.blocks.find((item) => item.paragraphKey === `b-footnote-${id}`);
    if (!block) return;
    captureReturnAnchor();
    stageRef.value?.jumpToBlock(block.blockIndex);
}

function toggleDrawer(target: Exclude<ReaderDrawerKind, "closed">): void {
    drawer.value = drawer.value === target ? "closed" : target;
}

function handleDesktopPopover(target: "progress" | "settings", open: boolean): void {
    if (open) drawer.value = target;
    else if (drawer.value === target) drawer.value = "closed";
}

function handleOpenParagraphComments(paragraphKey: string): void {
    activeParagraphKey.value = paragraphKey;
    drawer.value = "paragraph";
}

function handleToggleCommentsFromChrome(): void {
    if (commentsDrawerOpen.value) {
        drawer.value = "closed";
        return;
    }
    drawer.value = "chapter";
}

function handleCommentTabChange(val: SegmentedControlValue): void {
    if (val === "paragraph" || val === "chapter") {
        drawer.value = val;
    }
}

function handleToggleListen(): void {
    if (listenMode.value === "reserved") return;
    listenOpen.value = !listenOpen.value;
}

function handleBack(): void {
    if (drawer.value !== "closed") {
        drawer.value = "closed";
        return;
    }
    backNoticeVisible.value = true;
    if (backNoticeTimer !== null) clearTimeout(backNoticeTimer);
    backNoticeTimer = setTimeout(() => {
        backNoticeVisible.value = false;
        backNoticeTimer = null;
    }, 1800);
}

function handleBackFromMissing(): void {
    if (unsupportedSource.value) {
        unsupportedSource.value = false;
        return;
    }
    drawer.value = "toc";
}

function appendChapterComment(body: string): void {
    const id = currentChapterMeta.value?.id;
    if (!id || !commentsEnabled.value) return;
    chapterComments.value = {
        ...chapterComments.value,
        [id]: insertCommentThread(chapterComments.value[id] ?? [], {
            id: `c-${Date.now().toString(36)}`,
            authorName: SAMPLE_READER_USER.displayName,
            authorInitial: SAMPLE_READER_USER.initial,
            body,
        }),
    };
}

function replyChapterComment(payload: {readonly threadId: string; readonly replyToName?: string; readonly body: string}): void {
    const id = currentChapterMeta.value?.id;
    if (!id || !commentsEnabled.value) return;
    chapterComments.value = {
        ...chapterComments.value,
        [id]: appendReplyToThread(chapterComments.value[id] ?? [], payload.threadId, {
            id: `r-${Date.now().toString(36)}`,
            authorName: SAMPLE_READER_USER.displayName,
            authorInitial: SAMPLE_READER_USER.initial,
            replyToName: payload.replyToName,
            body: payload.body,
        }),
    };
}

function appendParagraphComment(body: string): void {
    const id = currentChapterMeta.value?.id;
    const key = activeParagraphKey.value;
    if (!id || !key || !commentsEnabled.value) return;
    const byKey = paragraphComments.value[id] ?? {};
    paragraphComments.value = {
        ...paragraphComments.value,
        [id]: {
            ...byKey,
            [key]: insertCommentThread(byKey[key] ?? [], {
                id: `pc-${Date.now().toString(36)}`,
                authorName: SAMPLE_READER_USER.displayName,
                authorInitial: SAMPLE_READER_USER.initial,
                body,
            }),
        },
    };
}

function replyParagraphComment(payload: {readonly threadId: string; readonly replyToName?: string; readonly body: string}): void {
    const id = currentChapterMeta.value?.id;
    const key = activeParagraphKey.value;
    if (!id || !key || !commentsEnabled.value) return;
    const byKey = paragraphComments.value[id] ?? {};
    paragraphComments.value = {
        ...paragraphComments.value,
        [id]: {
            ...byKey,
            [key]: appendReplyToThread(byKey[key] ?? [], payload.threadId, {
                id: `pr-${Date.now().toString(36)}`,
                authorName: SAMPLE_READER_USER.displayName,
                authorInitial: SAMPLE_READER_USER.initial,
                replyToName: payload.replyToName,
                body: payload.body,
            }),
        },
    };
}

function handleRequireLogin(): void {
    loginModalOpen.value = true;
}

function confirmDemoSignIn(): void {
    role.value = "user";
    loginModalOpen.value = false;
}

function isEditableElement(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function handleWindowKeydown(event: KeyboardEvent): void {
    if (loginModalOpen.value) return;
    const cmd = resolveReaderKeyCommand(
        {
            key: event.key,
            code: event.code,
            altKey: event.altKey,
            ctrlKey: event.ctrlKey,
            metaKey: event.metaKey,
            shiftKey: event.shiftKey,
            isComposing: event.isComposing,
            defaultPrevented: event.defaultPrevented,
            isEditableTarget: isEditableElement(event.target),
        },
        {
            mode: effectiveMode.value,
            overlayOpen: drawer.value !== "closed",
            listenBarOpen: listenOpen.value,
            barsOpen: barsOpen.value,
        },
    );
    if (cmd === "none") return;
    lastKeyCommand.value = cmd;
    event.preventDefault();
    if (cmd === "close-overlay") {
        if (drawer.value !== "closed") drawer.value = "closed";
        else if (listenOpen.value) listenOpen.value = false;
        return;
    }
    if (cmd === "show-bars") {
        barsOpen.value = true;
        return;
    }
    if (cmd === "prev-page") stageRef.value?.goPrevPage();
    else if (cmd === "next-page") stageRef.value?.goNextPage();
    else if (cmd === "scroll-up") stageRef.value?.scrollByStep("up");
    else if (cmd === "scroll-down") stageRef.value?.scrollByStep("down");
    else if (cmd === "prev-chapter") handlePrevChapter(false);
    else if (cmd === "next-chapter") handleNextChapter(false);
}

watch(listenMode, (next) => {
    listenOpen.value = next === "demo";
});

onMounted(() => {
    if (rootRef.value) {
        containerWidth.value = rootRef.value.clientWidth || window.innerWidth;
        if (typeof ResizeObserver !== "undefined") {
            rootResizeObserver = new ResizeObserver((entries) => {
                const w = entries[0]?.contentRect.width;
                if (typeof w === "number" && w > 0) {
                    containerWidth.value = Math.round(w);
                }
            });
            rootResizeObserver.observe(rootRef.value);
        }
    }
    if (props.initialTheme !== "follow") {
        syncThemeToLabHost(props.initialTheme);
    }
    if (props.initialReturnAnchor && currentChapterMeta.value) {
        returnAnchor.value = {
            chapterId: currentChapterMeta.value.id,
            chapterTitle: currentChapterMeta.value.title,
            mode: effectiveMode.value,
            progress: 12,
            pageIndex: 0,
            totalPages: totalPages.value,
            blockIndex: 2,
            label: `${currentChapterMeta.value.ordinal} · 12%`,
        };
        currentProgress.value = 58;
    }
    window.addEventListener("keydown", handleWindowKeydown);
    requestAnimationFrame(() => {
        requestAnimationFrame(() => {
            hasAnimated.value = true;
        });
    });
});

onBeforeUnmount(() => {
    rootResizeObserver?.disconnect();
    window.removeEventListener("keydown", handleWindowKeydown);
    if (latencyTimer !== null) clearTimeout(latencyTimer);
    if (returnAnchorTimer !== null) clearTimeout(returnAnchorTimer);
    if (backNoticeTimer !== null) clearTimeout(backNoticeTimer);
    if (scrubSessionTimer !== null) clearTimeout(scrubSessionTimer);
});

defineExpose({
    role,
    listenMode,
    listenOpen,
    zonePreset,
    swipeEnabled,
    tapToToggleInScroll,
    commentsDisabled,
    unsupportedSource,
    oversizedBlock,
    loading,
    chapterId,
    firstChapterId,
    lastChapterId,
    latencyMs,
    prefs,
    quoteStyle,
    navigateToChapter,
    updatePrefs,
});
</script>

<template>
    <div
        ref="rootRef"
        class="nr2-app"
        :class="{'nr2-app--mobile': isMobile}"
        data-reader-app
        :data-viewport-kind="isMobile ? 'mobile' : 'desktop'"
        :data-effective-mode="effectiveMode"
        :data-theme-mode="prefs.theme"
        :data-bars-open="String(barsOpen)"
        :data-drawer="drawer"
        :data-chapter-id="chapterId"
        :data-zone-preset="zonePreset"
        :data-last-tap-action="lastTapAction"
        :data-last-key-command="lastKeyCommand"
        :data-font-size="prefs.fontSize"
        :data-measure="prefs.measure"
        :data-show-para-comments="String(prefs.showParagraphComments)"
        :data-quote-style="quoteStyle"
    >
        <!-- 悬浮工具栏（桌面顶栏 / 手机上下双栏） -->
        <NovelsReaderChrome
            :is-mobile="isMobile"
            :top-visible="topBarVisible"
            :bottom-visible="bottomBarVisible"
            :animated="hasAnimated"
            :book-title="work.title"
            :chapter-title="currentChapterMeta?.title ?? '章节不可用'"
            :comment-count="totalCommentCount"
            :show-scroll-progress="!isMobile && !isPaged && !loading && !unsupportedSource && currentChapterMeta !== null"
            :scroll-progress="currentProgress"
            :theme="prefs.theme"
            :listen-mode="listenMode"
            :listen-open="listenOpen"
            :toc-open="drawer === 'toc'"
            :progress-open="drawer === 'progress'"
            :comments-open="commentsDrawerOpen"
            :settings-open="drawer === 'settings'"
            @back="handleBack"
            @toggle-toc="toggleDrawer('toc')"
            @toggle-progress="toggleDrawer('progress')"
            @cycle-theme="cycleTheme"
            @toggle-settings="toggleDrawer('settings')"
            @toggle-comments="handleToggleCommentsFromChrome"
            @toggle-listen="handleToggleListen"
        >
            <template #desktop-progress>
                <Popover
                    :open="!isMobile && drawer === 'progress'"
                    side="bottom"
                    align="end"
                    :side-offset="8"
                    label="阅读进度"
                    content-class="w-[340px] p-4"
                    @update:open="handleDesktopPopover('progress', $event)"
                >
                    <template #trigger>
                        <Button
                            variant="ghost"
                            size="sm"
                            icon-class="i-lucide-sliders-horizontal"
                            :aria-expanded="drawer === 'progress'"
                            data-reader-action="progress"
                        >
                            进度
                        </Button>
                    </template>
                    <NovelsReaderProgress
                        :chapter-title="currentChapterMeta?.title ?? ''"
                        :is-paged="isPaged"
                        :progress="currentProgress"
                        :current-page="currentPageIndex + 1"
                        :total-pages="totalPages"
                        :has-prev-chapter="Boolean(currentChapterMeta?.prevChapterId)"
                        :has-next-chapter="Boolean(currentChapterMeta?.nextChapterId)"
                        :return-anchor="returnAnchor"
                        @seek-progress="handleSeekProgress"
                        @seek-page="handleSeekPage"
                        @prev-chapter="handlePrevChapter(true)"
                        @next-chapter="handleNextChapter(true)"
                        @return-to-anchor="handleReturnToAnchor"
                    />
                </Popover>
            </template>

            <template #desktop-settings>
                <Popover
                    :open="!isMobile && drawer === 'settings'"
                    side="bottom"
                    align="end"
                    :side-offset="8"
                    label="阅读设置"
                    content-class="w-[368px] p-4"
                    @update:open="handleDesktopPopover('settings', $event)"
                >
                    <template #trigger>
                        <Button
                            variant="ghost"
                            size="sm"
                            :aria-expanded="drawer === 'settings'"
                            aria-label="阅读设置"
                            data-reader-action="settings"
                        >
                            Aa
                        </Button>
                    </template>
                    <NovelsReaderSettings
                        :prefs="prefs"
                        :can-spread="canSpread"
                        :is-mobile="false"
                        @update:prefs="updatePrefs"
                        @reset="resetPrefs"
                    />
                </Popover>
            </template>
        </NovelsReaderChrome>

        <!-- 阅读舞台（不绘制栏与抽屉） -->
        <NovelsReaderStage
            ref="stageRef"
            :style="stageDockStyle"
            :source="currentSource"
            :chapter="currentChapterMeta"
            :prefs="prefs"
            :effective-mode="effectiveMode"
            :is-mobile="isMobile"
            :bars-open="barsOpen"
            :loading="loading"
            :animated="hasAnimated"
            :chapter-transition-key="chapterTransitionKey"
            :active-paragraph-key="drawer === 'paragraph' ? activeParagraphKey : null"
            :paragraph-comment-counts="paragraphCommentCounts"
            :chapter-comment-count="activeChapterThreads.length"
            :gesture-config="gestureConfig"
            :initial-block-index="initialBlockIndex"
            :quote-style="quoteStyle"
            @tap="handleStageTap"
            @scroll-start="handleStageScrollStart"
            @page-change="handlePageChange"
            @progress="handleProgressChange"
            @open-paragraph-comments="handleOpenParagraphComments"
            @open-chapter-comments="drawer = 'chapter'"
            @prev-chapter="handlePrevChapter(false)"
            @next-chapter="handleNextChapter(false)"
            @link-click="handleLinkClick"
            @back-from-missing="handleBackFromMissing"
        >
            <template #chapter-end>
                <section class="nr2-chapter-comments" aria-label="本章评论">
                    <h2 class="nr2-chapter-comments__title select-none tabular-nums">
                        本章评论（{{ activeChapterThreads.length }}）
                    </h2>
                    <NovelsReadingComments
                        v-model:draft="chapterDraft"
                        scope="r2-chapter-end"
                        :threads="activeChapterThreads"
                        :comments-enabled="commentsEnabled"
                        :role="role"
                        placeholder="写下这一章的想法…"
                        empty-title="还没有章评"
                        empty-description="写下读完这一章的第一条评论。"
                        @submit="appendChapterComment"
                        @reply="replyChapterComment"
                        @require-login="handleRequireLogin"
                    />
                </section>
            </template>
        </NovelsReaderStage>

        <!-- 目录/脚注跳转后的轻量悬浮返回芯片（不推动正文） -->
        <div
            class="nr2-return-toast select-none"
            :class="{
                'is-visible': showFloatingReturnChip,
                'is-above-bottom': isMobile && bottomBarVisible,
                'is-above-listen': listenOpen,
            }"
            :aria-hidden="!showFloatingReturnChip || undefined"
            :inert="!showFloatingReturnChip || undefined"
        >
            <Button
                variant="secondary"
                size="sm"
                icon-class="i-lucide-undo-2"
                data-reader-floating-return
                @click="handleReturnToAnchor"
            >
                {{ returnAnchor ? `回到刚才的位置（${returnAnchor.label}）` : "回到刚才的位置" }}
            </Button>
        </div>

        <!-- 原型内返回按钮轻量回执（不离开发布预览画布，不推动正文） -->
        <div
            class="nr2-status-toast select-none"
            :class="{'is-visible': backNoticeVisible}"
            role="status"
            aria-live="polite"
            :aria-hidden="!backNoticeVisible || undefined"
        >
            返回《{{ work.title }}》
        </div>

        <!-- 听书迷你播放条（位置与样式预留；演示态仅播放/暂停图标可切换） -->
        <NovelsReaderListenBar
            :visible="listenMode === 'demo' && listenOpen"
            :playing="listenPlaying"
            :status-label="DEMO_LISTEN_STATUS.label"
            :is-mobile="isMobile"
            :bottom-bar-open="bottomBarVisible"
            :animated="hasAnimated"
            @toggle-play="listenPlaying = !listenPlaying"
        />

        <!-- 桌面右侧平滑并栏评论抽屉（不遮挡也不重排正文列宽） -->
        <aside
            v-if="!isMobile"
            class="nr2-dock"
            :class="{
                'is-open': desktopDockOpen,
                'nr2-dock--animated': hasAnimated,
            }"
            role="complementary"
            aria-label="评论侧栏"
            :aria-hidden="!desktopDockOpen || undefined"
            :inert="!desktopDockOpen || undefined"
            data-reader-comments-dock
        >
            <header class="nr2-dock__head select-none">
                <div class="nr2-dock__tabs">
                    <SegmentedControl
                        :model-value="drawer === 'paragraph' ? 'paragraph' : 'chapter'"
                        :options="commentTabOptions"
                        size="sm"
                        full-width
                        aria-label="评论范围"
                        @update:model-value="handleCommentTabChange"
                    />
                </div>
                <Tooltip text="关闭" side="left">
                    <span class="nr2-icon-wrap">
                        <IconButton icon-class="i-lucide-x" size="sm" aria-label="关闭评论侧栏" data-reader-dock-close @click="drawer = 'closed'" />
                    </span>
                </Tooltip>
            </header>

            <div class="nr2-dock__body">
                <blockquote v-if="drawer === 'paragraph' && activeParagraphExcerpt" class="nr2-quote-excerpt select-text">
                    {{ activeParagraphExcerpt }}
                </blockquote>
                <NovelsReadingComments
                    v-if="drawer === 'paragraph'"
                    v-model:draft="paragraphDraft"
                    scope="r2-paragraph"
                    :threads="activeParagraphThreads"
                    :comments-enabled="commentsEnabled"
                    :role="role"
                    compact
                    placeholder="针对这一段写点什么…"
                    empty-title="这一段还没有评论"
                    empty-description="写下你的第一条段评。"
                    @submit="appendParagraphComment"
                    @reply="replyParagraphComment"
                    @require-login="handleRequireLogin"
                />
                <NovelsReadingComments
                    v-else
                    v-model:draft="chapterDraft"
                    scope="r2-chapter-dock"
                    :threads="activeChapterThreads"
                    :comments-enabled="commentsEnabled"
                    :role="role"
                    compact
                    placeholder="写下这一章的想法…"
                    empty-title="还没有章评"
                    empty-description="写下读完这一章的第一条评论。"
                    @submit="appendChapterComment"
                    @reply="replyChapterComment"
                    @require-login="handleRequireLogin"
                />
            </div>
        </aside>

        <!-- 目录抽屉（桌面右侧 / 手机底部） -->
        <Drawer
            :open="drawer === 'toc'"
            :direction="isMobile ? 'bottom' : 'right'"
            title="目录"
            :handle="isMobile"
            :content-class="isMobile ? 'max-h-[78vh]' : 'w-[340px] max-w-[90vw]'"
            @update:open="(open) => { if (!open && drawer === 'toc') drawer = 'closed'; }"
        >
            <NovelsReaderToc
                :groups="volumeGroups"
                :current-chapter-id="chapterId"
                :reversed="tocReversed"
                @select-chapter="handleSelectChapterFromToc"
                @update:reversed="tocReversed = $event"
            />
        </Drawer>

        <!-- 手机底部阅读设置抽屉（Aa） -->
        <Drawer
            :open="isMobile && drawer === 'settings'"
            direction="bottom"
            title="阅读设置"
            handle
            content-class="max-h-[82vh]"
            @update:open="(open) => { if (!open && drawer === 'settings') drawer = 'closed'; }"
        >
            <NovelsReaderSettings
                :prefs="prefs"
                :can-spread="false"
                is-mobile
                hide-measure
                @update:prefs="updatePrefs"
                @reset="resetPrefs"
            />
        </Drawer>

        <!-- 手机底部进度抽屉 -->
        <Drawer
            :open="isMobile && drawer === 'progress'"
            direction="bottom"
            title="阅读进度"
            handle
            @update:open="(open) => { if (!open && drawer === 'progress') drawer = 'closed'; }"
        >
            <NovelsReaderProgress
                :chapter-title="currentChapterMeta?.title ?? ''"
                :is-paged="isPaged"
                :progress="currentProgress"
                :current-page="currentPageIndex + 1"
                :total-pages="totalPages"
                :has-prev-chapter="Boolean(currentChapterMeta?.prevChapterId)"
                :has-next-chapter="Boolean(currentChapterMeta?.nextChapterId)"
                :return-anchor="returnAnchor"
                @seek-progress="handleSeekProgress"
                @seek-page="handleSeekPage"
                @prev-chapter="handlePrevChapter(true)"
                @next-chapter="handleNextChapter(true)"
                @return-to-anchor="handleReturnToAnchor"
            />
        </Drawer>

        <!-- 手机底部评论抽屉 -->
        <Drawer
            :open="isMobile && commentsDrawerOpen"
            direction="bottom"
            :title="drawer === 'paragraph' ? '段评' : '章评'"
            handle
            content-class="max-h-[80vh]"
            @update:open="(open) => { if (!open && commentsDrawerOpen) drawer = 'closed'; }"
        >
            <div class="nr2-mobile-comments" data-reader-mobile-comments>
                <SegmentedControl
                    :model-value="drawer === 'paragraph' ? 'paragraph' : 'chapter'"
                    :options="commentTabOptions"
                    size="sm"
                    full-width
                    aria-label="评论范围"
                    @update:model-value="handleCommentTabChange"
                />
                <blockquote v-if="drawer === 'paragraph' && activeParagraphExcerpt" class="nr2-quote-excerpt select-text">
                    {{ activeParagraphExcerpt }}
                </blockquote>
                <NovelsReadingComments
                    v-if="drawer === 'paragraph'"
                    v-model:draft="paragraphDraft"
                    scope="r2-paragraph"
                    :threads="activeParagraphThreads"
                    :comments-enabled="commentsEnabled"
                    :role="role"
                    compact
                    placeholder="针对这一段写点什么…"
                    empty-title="这一段还没有评论"
                    empty-description="写下你的第一条段评。"
                    @submit="appendParagraphComment"
                    @reply="replyParagraphComment"
                    @require-login="handleRequireLogin"
                />
                <NovelsReadingComments
                    v-else
                    v-model:draft="chapterDraft"
                    scope="r2-chapter-mobile"
                    :threads="activeChapterThreads"
                    :comments-enabled="commentsEnabled"
                    :role="role"
                    compact
                    placeholder="写下这一章的想法…"
                    empty-title="还没有章评"
                    empty-description="写下读完这一章的第一条评论。"
                    @submit="appendChapterComment"
                    @reply="replyChapterComment"
                    @require-login="handleRequireLogin"
                />
            </div>
        </Drawer>

        <!-- 游客发表评论时的登录引导弹窗 -->
        <ModalDialog
            :open="loginModalOpen"
            title="登录后发表评论"
            size="sm"
            :dirty="false"
            data-reader-login-modal
            @update:open="loginModalOpen = $event"
        >
            <p class="nr2-login-body">当前为游客状态，已输入的内容会为你保留。</p>
            <template #footer>
                <div class="nr2-login-actions">
                    <Button variant="ghost" size="md" @click="loginModalOpen = false">取消</Button>
                    <Button variant="primary" size="md" data-reader-login-confirm @click="confirmDemoSignIn">以示例读者登录</Button>
                </div>
            </template>
        </ModalDialog>
    </div>
</template>

<style scoped>
.nr2-app {
    --nr2-bar-h: 48px;
    --nr2-dock-w: 380px;
    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
    overflow: hidden;
    background-color: var(--bg-main);
    color: var(--text-main);
    font-family: var(--font-ui);
}

.nr2-app--mobile {
    --nr2-bar-h: 52px;
    background-color: var(--page-surface);
}

.nr2-dock {
    position: absolute;
    top: var(--nr2-bar-h);
    right: 0;
    bottom: 0;
    z-index: 15;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    width: var(--nr2-dock-w);
    background-color: var(--bg-sidebar);
    border-left: var(--border-w) solid var(--divider);
    transform: translateX(100%);
    opacity: 0;
    pointer-events: none;
}

.nr2-dock--animated {
    transition:
        transform var(--motion-layout) var(--ease-layout),
        opacity var(--motion-layout) var(--ease-layout);
}

.nr2-dock.is-open {
    transform: translateX(0);
    opacity: 1;
    pointer-events: auto;
}

.nr2-dock__head {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-4) var(--space-5);
    border-bottom: var(--border-w) solid var(--divider);
}

.nr2-dock__tabs {
    flex: 1 1 0;
    min-width: 0;
}

.nr2-dock__body {
    flex: 1 1 0;
    min-height: 0;
    overflow-y: auto;
    padding: var(--space-5);
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
}

.nr2-mobile-comments {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
}

.nr2-quote-excerpt {
    margin: 0;
    padding: var(--space-3) var(--space-4);
    border-left: 2px solid var(--page-rule);
    background-color: color-mix(in srgb, var(--bg-subtle) 65%, transparent);
    border-radius: 0 var(--radius-control) var(--radius-control) 0;
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
}

.nr2-chapter-comments {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
}

.nr2-chapter-comments__title {
    margin: 0;
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: var(--leading-ui);
    color: var(--text-main);
}

.nr2-return-toast {
    position: absolute;
    left: 50%;
    bottom: calc(20px + env(safe-area-inset-bottom));
    z-index: 19;
    background-color: var(--overlay-surface);
    backdrop-filter: var(--overlay-blur);
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
    box-shadow: 0 1px 2px color-mix(in srgb, var(--shadow-color) 10%, transparent);
    transform: translate(-50%, 8px);
    opacity: 0;
    pointer-events: none;
    transition:
        transform var(--motion-fast) var(--ease-layout),
        opacity var(--motion-fast) var(--ease-layout),
        bottom var(--motion-move) var(--ease-layout);
}

.nr2-return-toast.is-visible {
    transform: translate(-50%, 0);
    opacity: 1;
    pointer-events: auto;
}

.nr2-return-toast.is-above-bottom {
    bottom: calc(68px + env(safe-area-inset-bottom));
}

.nr2-return-toast.is-above-listen {
    bottom: calc(74px + env(safe-area-inset-bottom));
}

.nr2-return-toast.is-above-bottom.is-above-listen {
    bottom: calc(118px + env(safe-area-inset-bottom));
}

.nr2-status-toast {
    position: absolute;
    top: calc(var(--nr2-bar-h) + env(safe-area-inset-top) + 12px);
    left: 50%;
    z-index: 25;
    padding: var(--space-2) var(--space-5);
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-pill);
    background-color: var(--overlay-surface);
    backdrop-filter: var(--overlay-blur);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-secondary);
    transform: translate(-50%, -6px);
    opacity: 0;
    pointer-events: none;
    transition:
        transform var(--motion-fast) var(--ease-layout),
        opacity var(--motion-fast) var(--ease-layout);
}

.nr2-status-toast.is-visible {
    transform: translate(-50%, 0);
    opacity: 1;
}

.nr2-login-body {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
}

.nr2-login-actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-3);
}

.nr2-icon-wrap {
    display: inline-flex;
}

@media (prefers-reduced-motion: reduce) {
    .nr2-dock--animated,
    .nr2-return-toast,
    .nr2-status-toast {
        transition: opacity var(--motion-fast) var(--ease-layout);
    }

    .nr2-dock,
    .nr2-dock.is-open {
        transform: none;
    }
}
</style>
