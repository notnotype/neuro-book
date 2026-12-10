<script setup lang="ts">
/**
 * 阅读器的装配外壳：把栏、舞台、面板、评论并栏与键盘接成一个完整的阅读页。宿主（小说站、应用）只给数据与插槽，
 * 不再各写一遍这层编排。外壳不认识路由、接口与站点：位置落盘、换章、主题都经 emit 交回宿主。
 *
 * 本文件只做装配：版式判断、位置节流、回位锚点、键盘各自在 `shell/` 下的组合函数里。
 * 栏与面板的开合有两套互不相干的状态（手机沉浸、桌面常驻）：手机的栏收起是常态，桌面的栏收起是读者主动选的。
 */
import {Button, Drawer, IconButton, Popover, Tooltip} from "@notnotype/nb-ui/components";
import {computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useSlots, watch} from "vue";

import {DESKTOP_DOCK_WIDTH_PX} from "../layout";
import {DEFAULT_READER_PREFS, nextThemeMode} from "../prefs";
import type {ReaderPrefs, ReaderPrefsStore, ReaderThemeMode} from "../prefs";
import type {ReaderSource} from "../source";
import ReaderChrome from "./ReaderChrome.vue";
import ReaderListenBar from "./ReaderListenBar.vue";
import ReaderProgress from "./ReaderProgress.vue";
import ReaderSettings from "./ReaderSettings.vue";
import ReaderStage from "./ReaderStage.vue";
import ReaderToc from "./ReaderToc.vue";
import {createAnchorEmitter} from "./shell/anchor-emitter";
import {blockExcerpt} from "./shell/block-text";
import ShellCommentsBody from "./shell/ShellCommentsBody.vue";
import ShellCommentTabs from "./shell/ShellCommentTabs.vue";
import type {ReaderAnchor, ReaderChapterNavigation, ReaderCommentsKind, ReaderCommentsScope, ReaderDrawerKind} from "./shell/types";
import {useReaderKeys} from "./shell/use-reader-keys";
import {useReturnAnchor} from "./shell/use-return-anchor";
import {useShellLayout} from "./shell/use-shell-layout";
import {provideReaderText} from "./text";
import type {ListenBarMode, ReaderChapterMeta, ReaderJumpAnchor, ReaderVolumeGroup} from "./types";
import type {ReaderPageChangePayload, ReaderProgressPayload} from "./stage/types";

const props = withDefaults(
    defineProps<{
        readonly source: ReaderSource;
        /** 当前章；`null` 画“章节不存在”空态。 */
        readonly chapter: ReaderChapterMeta | null;
        /** 桌面顶栏返回按钮上写的书名。 */
        readonly bookTitle: string;
        /** 目录的卷与章。 */
        readonly volumes: readonly ReaderVolumeGroup[];
        /** 偏好的存储，由宿主用 `createReaderPrefs` 造；外壳只读写它，不碰 `localStorage`。 */
        readonly prefsStore: ReaderPrefsStore;
        /** 各段落键的评论条数；只对有评论能力（给了 `comments` 插槽）的外壳有意义。 */
        readonly paragraphCommentCounts?: Readonly<Record<string, number>>;
        /** 顶栏评论按钮上的总数。不给时用章评条数加各段评条数。 */
        readonly commentCount?: number;
        /** 本章章评条数。不给时由总数减各段评条数推出（没给总数则为 0）。 */
        readonly chapterCommentCount?: number;
        /** 评论是否可用：为 false 时与没有 `comments` 插槽一样，不画任何评论入口与面板。 */
        readonly commentsEnabled?: boolean;
        /**
         * 起始位置，只在首次有内容时读一次；宿主按上次的 `anchor-change` 落盘值传回。
         * 带章 id：只对同一章生效，外壳因加载失败重建后遇到别的章时不会把旧起点用上去。
         */
        readonly startAnchor?: ReaderAnchor | null;
        /** 章节加载中：舞台画骨架。 */
        readonly loading?: boolean;
        /** 听书入口：`reserved` 灰显占位，`demo` 可点开迷你条。 */
        readonly listenMode?: ListenBarMode;
        /** 迷你条上写的状态文字。 */
        readonly listenStatus?: string;
        /** 没有宿主翻译端口时界面文字的语言；有端口时以端口为准。 */
        readonly locale?: string;
        /**
         * 宿主当前的外观。给了就以它为准：外壳不再读写偏好里的 `theme`、挂载时也不替宿主改外观，只在读者操作时发出 `theme-change`；
         * 不给时外观存在偏好里，挂载时不是“跟随”就发一次（没有宿主外观可对的场合，例如 Lab）。
         */
        readonly theme?: ReaderThemeMode;
    }>(),
    {
        paragraphCommentCounts: undefined,
        commentCount: undefined,
        chapterCommentCount: undefined,
        commentsEnabled: true,
        startAnchor: null,
        loading: false,
        listenMode: "reserved",
        listenStatus: "",
        locale: undefined,
        theme: undefined,
    },
);

const emit = defineEmits<{
    /** 点了返回。外壳不决定去哪。 */
    (event: "back"): void;
    /** 在目录里选了章，或“回到刚才的位置”要回另一章。 */
    (event: "select-chapter", chapterId: string): void;
    /** 翻到上一章或下一章（边缘翻页、快捷键、进度面板的按钮）。 */
    (event: "navigate-chapter", payload: ReaderChapterNavigation): void;
    /** 阅读位置变了。节流发出；卸载与 `pagehide` 时同步再发最后一份。 */
    (event: "anchor-change", anchor: ReaderAnchor): void;
    /** 读者在设置或顶栏改了外观；宿主据此改站点外观。没给 `theme` 时挂载若不是“跟随”也发一次。 */
    (event: "theme-change", theme: ReaderThemeMode): void;
    /** 打开了评论面板（或在面板里切了范围），宿主据此取数。 */
    (event: "open-comments", scope: ReaderCommentsScope): void;
    /** 点了正文里的链接；外壳不跳转。 */
    (event: "link-click", payload: {readonly href: string; readonly text: string}): void;
}>();

defineSlots<{
    /** 评论面板里的内容；不给时外壳没有评论入口。桌面在并栏里，手机在底部抽屉里。 */
    comments?: (scope: ReaderCommentsScope) => unknown;
    /** 滚动模式章末导航下方，宿主放章评列表。 */
    "chapter-end"?: () => unknown;
    /** 宿主的登录对话框放这里；外壳只负责把它放进根里，什么时候开由宿主定。 */
    login?: () => unknown;
}>();

defineExpose({
    /** 打开一个面板；评论面板在没有评论能力时不开。`paragraphKey` 只对 `paragraph` 有意义。 */
    openDrawer,
    closeDrawer,
    setBarsOpen,
});

/** 位置节流窗口：落盘一次不必比这更勤，窗口里的变化只留最后一份。 */
const ANCHOR_THROTTLE_MS = 600;

const {t} = provideReaderText(() => props.locale);
const slots = useSlots();

const rootRef = ref<HTMLElement | null>(null);
const stageRef = ref<InstanceType<typeof ReaderStage> | null>(null);

/** 评论能力：宿主给了评论插槽并且没有关闭。看的是调用时的插槽，不缓存。 */
const hasComments = (): boolean => props.commentsEnabled && slots.comments !== undefined;

// ---- 偏好 ----

const storedPrefs = shallowRef<ReaderPrefs>(props.prefsStore.read());
/** 界面与舞台看到的偏好：宿主给了 `theme` 时外观取宿主的，存档里的 `theme` 不参与。 */
const prefs = computed<ReaderPrefs>(() => (props.theme === undefined ? storedPrefs.value : {...storedPrefs.value, theme: props.theme}));

// 存档被宿主在外面改写（账号同步采用了别处的偏好）时重读，否则下一次改动会把挂载时的旧值整份写回去
const stopWatchingPrefs = props.prefsStore.subscribe?.(() => {
    storedPrefs.value = props.prefsStore.read();
});
onBeforeUnmount(() => stopWatchingPrefs?.());

function updatePrefs(next: ReaderPrefs): void {
    const themeChanged = next.theme !== prefs.value.theme;
    // 外观归宿主时存档保持原样，免得留下一份会与宿主外观分叉的第二个来源。
    const stored = props.theme === undefined ? next : {...next, theme: storedPrefs.value.theme};
    storedPrefs.value = stored;
    props.prefsStore.write(stored);
    if (themeChanged) emit("theme-change", next.theme);
}

function cycleTheme(): void {
    updatePrefs({...prefs.value, theme: nextThemeMode(prefs.value.theme)});
}

// ---- 面板与栏 ----

const drawer = ref<ReaderDrawerKind>("closed");
const activeParagraphKey = ref<string | null>(null);
const tocReversed = ref(false);
const mobileBarsOpen = ref(false);
const desktopBarsOpen = ref(true);
const listenOpen = ref(false);
const listenPlaying = ref(true);
const hasAnimated = ref(false);
/** 评论并栏打开过一次后内容一直留着：收起时内容不能先于滑出动画消失，读者没发出的草稿也留在插槽里。 */
const dockEverOpened = ref(false);

const commentsDrawerOpen = computed(() => drawer.value === "paragraph" || drawer.value === "chapter");
const desktopDockOpen = computed(() => !layout.isMobile.value && commentsDrawerOpen.value);
const layout = useShellLayout({root: rootRef, mode: () => prefs.value.mode, dockOpen: () => desktopDockOpen.value});
const {isMobile, canSpread, effectiveMode, isPaged} = layout;

const barsOpen = computed<boolean>({
    get: () => (isMobile.value ? mobileBarsOpen.value : desktopBarsOpen.value),
    set: (next) => {
        if (isMobile.value) mobileBarsOpen.value = next;
        else desktopBarsOpen.value = next;
    },
});
const bottomBarVisible = computed(() => isMobile.value && barsOpen.value);

function openDrawer(kind: Exclude<ReaderDrawerKind, "closed">, options?: {readonly paragraphKey?: string}): void {
    if (kind === "paragraph" || kind === "chapter") {
        if (!hasComments()) return;
        if (kind === "paragraph") {
            const key = options?.paragraphKey ?? activeParagraphKey.value;
            if (key === null) return;
            activeParagraphKey.value = key;
        }
        drawer.value = kind;
        emit("open-comments", commentsScope());
        return;
    }
    // 手机的进度与设置入口在底栏上：面板开着时栏不能收。
    if (isMobile.value && (kind === "progress" || kind === "settings")) mobileBarsOpen.value = true;
    drawer.value = kind;
}

function closeDrawer(): void {
    drawer.value = "closed";
}

function setBarsOpen(open: boolean): void {
    barsOpen.value = open;
}

function toggleDrawer(kind: "toc" | "progress" | "settings"): void {
    drawer.value = drawer.value === kind ? "closed" : kind;
}

/** 桌面的进度与设置是顶栏上的浮层，开合由浮层自己报告。 */
function setPopover(kind: "progress" | "settings", open: boolean): void {
    if (open) drawer.value = kind;
    else if (drawer.value === kind) drawer.value = "closed";
}

/**
 * 评论面板显示的范围：面板收起的滑出动画里仍是收起前的范围。直接看 `drawer` 的话，关闭的那一刻
 * 段评会在还没滑出时换成章评。同步观察是为了 `openDrawer` 紧接着读它时已经是新值。
 */
const shownCommentsKind = ref<ReaderCommentsKind>("chapter");
watch(
    drawer,
    (next) => {
        if (next === "paragraph" || next === "chapter") shownCommentsKind.value = next;
    },
    {flush: "sync"},
);

function commentsScope(): ReaderCommentsScope {
    return shownCommentsKind.value === "paragraph" ? {kind: "paragraph", paragraphKey: activeParagraphKey.value} : {kind: "chapter", paragraphKey: null};
}

function toggleComments(): void {
    if (commentsDrawerOpen.value) drawer.value = "closed";
    else openDrawer("chapter");
}

function selectCommentsKind(kind: ReaderCommentsKind): void {
    openDrawer(kind);
}

function toggleListen(): void {
    if (props.listenMode === "reserved") return;
    listenOpen.value = !listenOpen.value;
}

watch(
    () => props.listenMode,
    (mode) => {
        listenOpen.value = mode === "demo";
    },
);

watch(desktopDockOpen, (open) => {
    if (open) dockEverOpened.value = true;
});

// ---- 评论数与摘录 ----

const paragraphCountSum = computed(() => Object.values(props.paragraphCommentCounts ?? {}).reduce((sum, count) => sum + count, 0));
const chapterCount = computed(() => props.chapterCommentCount ?? Math.max(0, (props.commentCount ?? 0) - paragraphCountSum.value));
const totalCommentCount = computed(() => props.commentCount ?? chapterCount.value + paragraphCountSum.value);
const activeParagraphCount = computed(() => (activeParagraphKey.value === null ? 0 : (props.paragraphCommentCounts?.[activeParagraphKey.value] ?? 0)));

const blocks = computed(() => (props.source.kind === "blocks" ? props.source.blocks : []));
const blockByIndex = computed(() => new Map(blocks.value.map((block) => [block.blockIndex, block])));
const activeParagraphExcerpt = computed(() => {
    if (activeParagraphKey.value === null) return "";
    const block = blocks.value.find((item) => item.paragraphKey === activeParagraphKey.value);
    return block === undefined ? "" : blockExcerpt(block.renderedHtml);
});

// ---- 阅读位置 ----

const currentProgress = ref(0);
const currentPageIndex = ref(0);
const totalPages = ref(1);
const currentBlockIndex = ref(0);
const chapterTransitionKey = ref(0);

const contentReady = computed(() => !props.loading && props.chapter !== null && props.source.kind === "blocks");

const anchorEmitter = createAnchorEmitter((anchor) => emit("anchor-change", anchor), ANCHOR_THROTTLE_MS);

function reportAnchor(): void {
    const chapter = props.chapter;
    if (!contentReady.value || chapter === null) return;
    const block = blockByIndex.value.get(currentBlockIndex.value);
    anchorEmitter.report({
        chapterId: chapter.id,
        paragraphKey: block?.paragraphKey ?? null,
        blockIndex: currentBlockIndex.value,
        ...(isPaged.value ? {pageIndex: currentPageIndex.value} : {}),
    });
}

function handlePageChange(payload: ReaderPageChangePayload): void {
    currentPageIndex.value = payload.pageIndex;
    totalPages.value = payload.totalPages;
    currentBlockIndex.value = payload.firstBlockIndex;
    reportAnchor();
}

function handleProgress(payload: ReaderProgressPayload): void {
    currentProgress.value = payload.percent;
    currentBlockIndex.value = payload.firstBlockIndex;
    reportAnchor();
}

/**
 * 换章要同步处理：宿主已经把新章交进来，旧章没发出的最后一份位置必须在新章的第一份之前、以旧章的 id 发出。
 * 用 `flush: "sync"` 是因为异步的观察者会让这次发出落在新章内容渲染之后。
 */
watch(
    () => props.chapter?.id ?? null,
    (next, previous) => {
        anchorEmitter.flush();
        if (previous === null || next === previous) return;
        chapterTransitionKey.value += 1;
        activeParagraphKey.value = null;
        if (drawer.value === "paragraph") drawer.value = "chapter";
    },
    {flush: "sync"},
);

function flushAnchor(): void {
    anchorEmitter.flush();
}

/** 手机浏览器把页面切到后台后可能直接回收它，不保证触发 `pagehide`；变成不可见就是最后可靠的时机。 */
function flushAnchorWhenHidden(): void {
    if (document.visibilityState === "hidden") flushAnchor();
}

// ---- 回到刚才的位置 ----

function snapshotPosition(): ReaderJumpAnchor | null {
    const chapter = props.chapter;
    if (chapter === null) return null;
    const label = isPaged.value
        ? t("shell.anchorPage", {ordinal: chapter.ordinal, page: currentPageIndex.value + 1})
        : t("shell.anchorPercent", {ordinal: chapter.ordinal, percent: currentProgress.value});
    return {
        chapterId: chapter.id,
        chapterTitle: chapter.title,
        mode: effectiveMode.value,
        progress: currentProgress.value,
        pageIndex: currentPageIndex.value,
        totalPages: totalPages.value,
        blockIndex: currentBlockIndex.value,
        label,
    };
}

const returnAnchor = useReturnAnchor(snapshotPosition);
const showFloatingReturnChip = computed(() => returnAnchor.anchor.value !== null && drawer.value !== "progress");

/** 回到另一章时，等那一章有了内容再定位。 */
let pendingRestore: ReaderJumpAnchor | null = null;
/**
 * 分页模式向前翻到上一章时，读者是接着读上一章的结尾，所以落在目标章的末页；其余换章都从章首开始。
 * 记目标章 id：换章失败或读者去了别的章时，这条记录不会用到不相干的章上。
 */
let pendingLandingOnLastPage: string | null = null;

function restorePosition(target: ReaderJumpAnchor): void {
    const stage = stageRef.value;
    if (stage === null) return;
    // 阅读方式没变，页码或比例就是原来的位置；变了（例如从分页换到滚动）页码没有意义，退回块。
    if ((target.mode !== "scroll") !== isPaged.value) stage.jumpToBlock(target.blockIndex);
    else if (isPaged.value) stage.jumpToPage(target.pageIndex);
    else stage.jumpToProgress(target.progress);
}

function returnToAnchor(): void {
    const target = returnAnchor.anchor.value;
    if (target === null) return;
    returnAnchor.clear();
    if (target.chapterId !== props.chapter?.id) {
        pendingRestore = target;
        emit("select-chapter", target.chapterId);
        return;
    }
    restorePosition(target);
}

// 起始位置：舞台挂载时内容已就绪的，由舞台按 `initialBlockIndex` 定位；内容晚到的，这里在内容就绪后补一次。
function resolveStartBlockIndex(anchor: ReaderAnchor): number {
    const keyed = anchor.paragraphKey === null ? undefined : blocks.value.find((block) => block.paragraphKey === anchor.paragraphKey);
    return keyed?.blockIndex ?? anchor.blockIndex;
}

const startsHere = (): boolean => props.startAnchor !== null && props.startAnchor.chapterId === props.chapter?.id;
const initialBlockIndex = props.startAnchor !== null && startsHere() ? resolveStartBlockIndex(props.startAnchor) : 0;
let startPending = props.startAnchor !== null && !contentReady.value;

watch(
    () => [contentReady.value, props.chapter?.id ?? null],
    async ([ready]) => {
        if (!ready) return;
        await nextTick();
        if (pendingRestore !== null && pendingRestore.chapterId === props.chapter?.id) {
            const target = pendingRestore;
            pendingRestore = null;
            restorePosition(target);
        } else if (pendingLandingOnLastPage !== null && pendingLandingOnLastPage === props.chapter?.id) {
            pendingLandingOnLastPage = null;
            stageRef.value?.jumpToLastPage();
        } else if (startPending && props.startAnchor !== null && startsHere()) {
            stageRef.value?.jumpToBlock(resolveStartBlockIndex(props.startAnchor));
        }
        startPending = false;
    },
);

// ---- 换章 ----

function navigateChapter(direction: "prev" | "next", recordAnchor: boolean): void {
    const chapterId = direction === "prev" ? props.chapter?.prevChapterId : props.chapter?.nextChapterId;
    if (!chapterId) return;
    if (recordAnchor) returnAnchor.record();
    pendingLandingOnLastPage = direction === "prev" && isPaged.value ? chapterId : null;
    emit("navigate-chapter", {direction, chapterId});
}

function selectChapterFromToc(chapterId: string): void {
    drawer.value = "closed";
    if (isMobile.value) mobileBarsOpen.value = false;
    if (chapterId === props.chapter?.id) return;
    returnAnchor.record();
    pendingLandingOnLastPage = null;
    emit("select-chapter", chapterId);
}

function seekProgress(percent: number): void {
    returnAnchor.beginScrub();
    stageRef.value?.jumpToProgress(percent);
}

function seekPage(pageIndex: number): void {
    returnAnchor.beginScrub();
    stageRef.value?.jumpToPage(pageIndex);
}

// ---- 舞台事件 ----

function handleTap(action: string): void {
    if (action !== "toggle-bars" && action !== "close-bars") return;
    const next = action === "toggle-bars" ? !barsOpen.value : false;
    barsOpen.value = next;
    // 收栏时栏上的浮层（进度、设置）跟着收：它们的入口在栏上。
    if (!next && (drawer.value === "settings" || drawer.value === "progress")) drawer.value = "closed";
}

function handleScrollStart(): void {
    if (isMobile.value && mobileBarsOpen.value && drawer.value === "closed") mobileBarsOpen.value = false;
}

function handleOpenParagraphComments(paragraphKey: string): void {
    openDrawer("paragraph", {paragraphKey});
}

function handleBackFromMissing(): void {
    // 章不存在时去目录挑一章；内容来源不支持时没有别的章可挑，交给宿主。
    if (props.source.kind === "blocks" && props.chapter === null) drawer.value = "toc";
    else emit("back");
}

// ---- 键盘 ----

useReaderKeys({
    mode: () => effectiveMode.value,
    overlayOpen: () => drawer.value !== "closed",
    listenBarOpen: () => listenOpen.value,
    barsOpen: () => barsOpen.value,
    run(command) {
        const stage = stageRef.value;
        if (command === "close-overlay") {
            if (drawer.value !== "closed") drawer.value = "closed";
            else listenOpen.value = false;
        } else if (command === "show-bars") barsOpen.value = true;
        else if (command === "prev-page") stage?.goPrevPage();
        else if (command === "next-page") stage?.goNextPage();
        else if (command === "scroll-up") stage?.scrollByStep("up");
        else if (command === "scroll-down") stage?.scrollByStep("down");
        else if (command === "prev-chapter") navigateChapter("prev", false);
        else navigateChapter("next", false);
    },
});

// ---- 生命周期 ----

onMounted(() => {
    // 首帧不过渡：进页面时栏与并栏不该先滑一下。
    requestAnimationFrame(() => requestAnimationFrame(() => (hasAnimated.value = true)));
    window.addEventListener("pagehide", flushAnchor);
    document.addEventListener("visibilitychange", flushAnchorWhenHidden);
    if (props.theme === undefined && prefs.value.theme !== "follow") emit("theme-change", prefs.value.theme);
});

onBeforeUnmount(() => {
    window.removeEventListener("pagehide", flushAnchor);
    document.removeEventListener("visibilitychange", flushAnchorWhenHidden);
    // 此时父组件的监听还在：卸载后 `emit` 不再送达，位置要在这里同步发出。
    flushAnchor();
});

const rootStyle = {"--nbr-bar-h": "48px", "--nbr-dock-w": `${DESKTOP_DOCK_WIDTH_PX}px`};
const stageDockStyle = computed(() => (desktopDockOpen.value ? {paddingRight: `${DESKTOP_DOCK_WIDTH_PX}px`} : {}));
const stageCommentCounts = computed(() => (hasComments() ? (props.paragraphCommentCounts ?? {}) : undefined));
</script>

<template>
    <main
        ref="rootRef"
        class="nbr-shell"
        :class="{'nbr-shell--mobile': isMobile}"
        :style="rootStyle"
        data-reader-root
        :data-bars-open="String(barsOpen)"
        :data-viewport-kind="isMobile ? 'mobile' : 'desktop'"
        :data-effective-mode="effectiveMode"
        :data-theme-mode="prefs.theme"
        :data-drawer="drawer"
        :data-chapter-id="chapter?.id"
    >
        <ReaderChrome
            :is-mobile="isMobile"
            :top-visible="barsOpen"
            :bottom-visible="bottomBarVisible"
            :animated="hasAnimated"
            :book-title="bookTitle"
            :chapter-title="chapter?.title ?? t('shell.chapterUnavailable')"
            :comment-count="totalCommentCount"
            :show-comments="hasComments()"
            :show-scroll-progress="!isMobile && !isPaged && contentReady"
            :scroll-progress="currentProgress"
            :theme="prefs.theme"
            :listen-mode="listenMode"
            :listen-open="listenOpen"
            :toc-open="drawer === 'toc'"
            :progress-open="drawer === 'progress'"
            :comments-open="commentsDrawerOpen"
            :settings-open="drawer === 'settings'"
            @back="emit('back')"
            @toggle-toc="toggleDrawer('toc')"
            @toggle-progress="toggleDrawer('progress')"
            @cycle-theme="cycleTheme"
            @toggle-settings="toggleDrawer('settings')"
            @toggle-comments="toggleComments"
            @toggle-listen="toggleListen"
        >
            <template #desktop-progress>
                <Popover
                    :open="!isMobile && drawer === 'progress'"
                    side="bottom"
                    align="end"
                    :side-offset="8"
                    :label="t('panels.progress')"
                    content-class="nbr-shell-popover nbr-shell-popover--progress"
                    @update:open="setPopover('progress', $event)"
                >
                    <template #trigger>
                        <Button variant="ghost" size="sm" icon-class="i-lucide-sliders-horizontal" :aria-expanded="drawer === 'progress'" data-reader-action="progress">
                            {{ t("chrome.progress") }}
                        </Button>
                    </template>
                    <ReaderProgress
                        :chapter-title="chapter?.title ?? ''"
                        :is-paged="isPaged"
                        :progress="currentProgress"
                        :current-page="currentPageIndex + 1"
                        :total-pages="totalPages"
                        :has-prev-chapter="Boolean(chapter?.prevChapterId)"
                        :has-next-chapter="Boolean(chapter?.nextChapterId)"
                        :return-anchor="returnAnchor.anchor.value"
                        @seek-progress="seekProgress"
                        @seek-page="seekPage"
                        @prev-chapter="navigateChapter('prev', true)"
                        @next-chapter="navigateChapter('next', true)"
                        @return-to-anchor="returnToAnchor"
                    />
                </Popover>
            </template>

            <template #desktop-settings>
                <Popover
                    :open="!isMobile && drawer === 'settings'"
                    side="bottom"
                    align="end"
                    :side-offset="8"
                    :label="t('panels.settings')"
                    content-class="nbr-shell-popover nbr-shell-popover--settings"
                    @update:open="setPopover('settings', $event)"
                >
                    <template #trigger>
                        <Button variant="ghost" size="sm" :aria-expanded="drawer === 'settings'" :aria-label="t('chrome.settings')" data-reader-action="settings">Aa</Button>
                    </template>
                    <ReaderSettings :prefs="prefs" :can-spread="canSpread" @update:prefs="updatePrefs" @reset="updatePrefs(DEFAULT_READER_PREFS)" />
                </Popover>
            </template>
        </ReaderChrome>

        <ReaderStage
            ref="stageRef"
            :style="stageDockStyle"
            :source="source"
            :chapter="chapter"
            :prefs="prefs"
            :effective-mode="effectiveMode"
            :is-mobile="isMobile"
            :bars-open="barsOpen"
            :loading="loading"
            :animated="hasAnimated"
            :chapter-transition-key="chapterTransitionKey"
            :active-paragraph-key="drawer === 'paragraph' ? activeParagraphKey : null"
            :paragraph-comment-counts="stageCommentCounts"
            :chapter-comment-count="chapterCount"
            :initial-block-index="initialBlockIndex"
            @tap="handleTap"
            @scroll-start="handleScrollStart"
            @page-change="handlePageChange"
            @progress="handleProgress"
            @open-paragraph-comments="handleOpenParagraphComments"
            @open-chapter-comments="openDrawer('chapter')"
            @prev-chapter="navigateChapter('prev', false)"
            @next-chapter="navigateChapter('next', false)"
            @link-click="emit('link-click', $event)"
            @back-from-missing="handleBackFromMissing"
        >
            <template v-if="$slots['chapter-end']" #chapter-end><slot name="chapter-end" /></template>
        </ReaderStage>

        <!-- 换章与拖动进度后的“回到刚才的位置”：悬浮在正文上、不推动正文。进度面板里有它自己的入口，面板开着时让位。 -->
        <div
            class="nbr-shell-return"
            :class="{'is-visible': showFloatingReturnChip, 'is-above-bottom': isMobile && bottomBarVisible, 'is-above-listen': listenOpen}"
            :aria-hidden="!showFloatingReturnChip || undefined"
            :inert="!showFloatingReturnChip || undefined"
        >
            <Button variant="secondary" size="sm" icon-class="i-lucide-undo-2" data-reader-floating-return @click="returnToAnchor">
                {{ returnAnchor.anchor.value ? t("progress.returnToPositionAt", {label: returnAnchor.anchor.value.label}) : t("progress.returnToPosition") }}
            </Button>
        </div>

        <ReaderListenBar
            :visible="listenMode === 'demo' && listenOpen"
            :playing="listenPlaying"
            :status-label="listenStatus"
            :is-mobile="isMobile"
            :bottom-bar-open="bottomBarVisible"
            :animated="hasAnimated"
            @toggle-play="listenPlaying = !listenPlaying"
        />

        <!-- 桌面评论并栏：与正文并排，正文列宽不变、只平移；内容在第一次打开时才挂上。 -->
        <aside
            v-if="!isMobile && hasComments()"
            class="nbr-shell-dock"
            :class="{'is-open': desktopDockOpen, 'nbr-shell-dock--animated': hasAnimated}"
            :aria-label="t('shell.commentsDock')"
            :aria-hidden="!desktopDockOpen || undefined"
            :inert="!desktopDockOpen || undefined"
            :data-reader-paragraph-drawer="desktopDockOpen ? '' : undefined"
            data-reader-comments-dock
        >
            <header class="nbr-shell-dock__head">
                <div class="nbr-shell-dock__tabs">
                    <ShellCommentTabs
                        :kind="shownCommentsKind"
                        :paragraph-count="activeParagraphCount"
                        :chapter-count="chapterCount"
                        :paragraph-selectable="activeParagraphKey !== null"
                        @update:kind="selectCommentsKind"
                    />
                </div>
                <Tooltip :text="t('shell.commentsDockClose')" side="left">
                    <span class="nbr-shell-icon-wrap">
                        <IconButton icon-class="i-lucide-x" size="sm" :aria-label="t('shell.commentsDockClose')" data-reader-dock-close @click="drawer = 'closed'" />
                    </span>
                </Tooltip>
            </header>
            <div v-if="dockEverOpened" class="nbr-shell-dock__body">
                <ShellCommentsBody :kind="shownCommentsKind" :excerpt="activeParagraphExcerpt">
                    <slot name="comments" v-bind="commentsScope()" />
                </ShellCommentsBody>
            </div>
        </aside>

        <!-- 目录：桌面右侧抽屉，手机底部抽屉。 -->
        <Drawer
            :open="drawer === 'toc'"
            :direction="isMobile ? 'bottom' : 'right'"
            :title="t('panels.toc')"
            :handle="isMobile"
            :content-class="isMobile ? 'nbr-shell-drawer nbr-shell-drawer--toc-mobile' : 'nbr-shell-drawer nbr-shell-drawer--toc'"
            @update:open="(open: boolean) => { if (!open && drawer === 'toc') drawer = 'closed'; }"
        >
            <ReaderToc :groups="volumes" :current-chapter-id="chapter?.id ?? null" :reversed="tocReversed" @select-chapter="selectChapterFromToc" @update:reversed="tocReversed = $event" />
        </Drawer>

        <!-- 手机底部面板：设置（Aa）、进度、评论。桌面的设置与进度是顶栏上的浮层。 -->
        <Drawer
            :open="isMobile && drawer === 'settings'"
            direction="bottom"
            :title="t('panels.settings')"
            handle
            content-class="nbr-shell-drawer nbr-shell-drawer--settings"
            @update:open="(open: boolean) => { if (!open && drawer === 'settings') drawer = 'closed'; }"
        >
            <ReaderSettings :prefs="prefs" :can-spread="false" is-mobile hide-measure @update:prefs="updatePrefs" @reset="updatePrefs(DEFAULT_READER_PREFS)" />
        </Drawer>

        <Drawer
            :open="isMobile && drawer === 'progress'"
            direction="bottom"
            :title="t('panels.progress')"
            handle
            @update:open="(open: boolean) => { if (!open && drawer === 'progress') drawer = 'closed'; }"
        >
            <ReaderProgress
                :chapter-title="chapter?.title ?? ''"
                :is-paged="isPaged"
                :progress="currentProgress"
                :current-page="currentPageIndex + 1"
                :total-pages="totalPages"
                :has-prev-chapter="Boolean(chapter?.prevChapterId)"
                :has-next-chapter="Boolean(chapter?.nextChapterId)"
                :return-anchor="returnAnchor.anchor.value"
                @seek-progress="seekProgress"
                @seek-page="seekPage"
                @prev-chapter="navigateChapter('prev', true)"
                @next-chapter="navigateChapter('next', true)"
                @return-to-anchor="returnToAnchor"
            />
        </Drawer>

        <Drawer
            v-if="hasComments()"
            :open="isMobile && commentsDrawerOpen"
            direction="bottom"
            :title="t(shownCommentsKind === 'paragraph' ? 'shell.commentsTitle.paragraph' : 'shell.commentsTitle.chapter')"
            handle
            content-class="nbr-shell-drawer nbr-shell-drawer--comments"
            @update:open="(open: boolean) => { if (!open && commentsDrawerOpen) drawer = 'closed'; }"
        >
            <div class="nbr-shell-mobile-comments" data-reader-paragraph-drawer data-reader-mobile-comments>
                <ShellCommentTabs
                    :kind="shownCommentsKind"
                    :paragraph-count="activeParagraphCount"
                    :chapter-count="chapterCount"
                    :paragraph-selectable="activeParagraphKey !== null"
                    @update:kind="selectCommentsKind"
                />
                <ShellCommentsBody :kind="shownCommentsKind" :excerpt="activeParagraphExcerpt">
                    <slot name="comments" v-bind="commentsScope()" />
                </ShellCommentsBody>
            </div>
        </Drawer>

        <slot name="login" />
    </main>
</template>

<style scoped>
.nbr-shell {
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

.nbr-shell--mobile {
    background-color: var(--page-surface);
}

.nbr-shell-dock {
    position: absolute;
    top: var(--nbr-bar-h);
    right: 0;
    bottom: 0;
    z-index: 15;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    width: var(--nbr-dock-w);
    background-color: var(--bg-sidebar);
    border-left: var(--border-w) solid var(--divider);
    transform: translateX(100%);
    opacity: 0;
    pointer-events: none;
}

.nbr-shell-dock--animated {
    transition:
        transform var(--motion-layout) var(--ease-layout),
        opacity var(--motion-layout) var(--ease-layout);
}

.nbr-shell-dock.is-open {
    transform: translateX(0);
    opacity: 1;
    pointer-events: auto;
}

.nbr-shell-dock__head {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    padding: var(--space-5) var(--space-6);
    border-bottom: var(--border-w) solid var(--divider);
    /* 只有标题与标签条防选中；评论正文要能选中复制。 */
    user-select: none;
}

.nbr-shell-dock__tabs {
    flex: 1 1 0;
    min-width: 0;
}

.nbr-shell-dock__body {
    flex: 1 1 0;
    min-height: 0;
    overflow-y: auto;
    padding: var(--space-6);
}

.nbr-shell-mobile-comments {
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
}

.nbr-shell-icon-wrap {
    display: inline-flex;
}

.nbr-shell-return {
    position: absolute;
    left: 50%;
    bottom: calc(20px + env(safe-area-inset-bottom));
    /* 让位底栏与听书条靠平移，不动 `bottom`：布局属性的过渡会逐帧重排。 */
    --nbr-return-lift: 0px;
    z-index: 19;
    background-color: var(--overlay-surface);
    backdrop-filter: var(--overlay-blur);
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
    box-shadow: 0 1px 2px color-mix(in srgb, var(--shadow-color) 10%, transparent);
    transform: translate(-50%, calc(8px - var(--nbr-return-lift)));
    opacity: 0;
    pointer-events: none;
    user-select: none;
    transition:
        transform var(--motion-move) var(--ease-layout),
        opacity var(--motion-fast) var(--ease-layout);
}

.nbr-shell-return.is-visible {
    transform: translate(-50%, calc(0px - var(--nbr-return-lift)));
    opacity: 1;
    pointer-events: auto;
}

.nbr-shell-return.is-above-bottom {
    --nbr-return-lift: 48px;
}

.nbr-shell-return.is-above-listen {
    --nbr-return-lift: 54px;
}

.nbr-shell-return.is-above-bottom.is-above-listen {
    --nbr-return-lift: 98px;
}

/* 浮层与抽屉的内容传送到页面根上，scoped 样式够不着；类名带包前缀。不用原子类：宽度与间距是这几块面板的版式，不是调用方的调整。 */
:global(.nbr-shell-popover--progress) {
    width: 340px;
    padding: var(--space-6);
}

:global(.nbr-shell-popover--settings) {
    width: 368px;
    padding: var(--space-6);
}

:global(.nbr-shell-drawer--toc) {
    width: 340px;
    max-width: 90cqw;
}

:global(.nbr-shell-drawer--toc-mobile) {
    max-height: 78cqh;
}

:global(.nbr-shell-drawer--settings) {
    max-height: 82cqh;
}

:global(.nbr-shell-drawer--comments) {
    max-height: 80cqh;
}

@media (prefers-reduced-motion: reduce) {
    .nbr-shell-dock--animated,
    .nbr-shell-return {
        transition: opacity var(--motion-fast) var(--ease-layout);
    }

    .nbr-shell-dock,
    .nbr-shell-dock.is-open {
        transform: none;
    }
}
</style>
