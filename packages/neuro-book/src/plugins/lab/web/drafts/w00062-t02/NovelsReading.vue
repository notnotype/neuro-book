<script setup lang="ts">
/**
 * 小说站阅读页原型根组件：串联书籍详情页（嵌套在 w00062-t01 站点外壳内）与沉浸式章节阅读器。
 * - 所有状态（路由视图、书架收藏、阅读记录、评论线程、阅读偏好、身份、模拟延迟）均保存在组件内存中，
 *   不依赖 vue-router 或持久化存储。
 * - 游客尝试收藏或发表/回复评论时打开登录引导 ModalDialog，支持一键以示例账号“林汐”完成登录。
 */
import {Button, IconButton, ModalDialog, Tooltip} from "@notnotype/nb-ui/components";
import {computed, onBeforeUnmount, ref, watch} from "vue";

import {useLabAppearanceSync} from "../w00062-t01/appearance";
import NovelsShellBottomTabs from "../w00062-t01/NovelsShellBottomTabs.vue";
import NovelsShellBrandMark from "../w00062-t01/NovelsShellBrandMark.vue";
import NovelsShellFooter from "../w00062-t01/NovelsShellFooter.vue";
import NovelsShellHeader from "../w00062-t01/NovelsShellHeader.vue";
import NovelsShellUserMenu from "../w00062-t01/NovelsShellUserMenu.vue";
import {MOBILE_TAB_ITEMS, SITE_FOOTER_LINKS, SITE_NAV_ITEMS} from "../w00062-t01/samples";
import NovelsReadingReader from "./NovelsReadingReader.vue";
import NovelsReadingWork from "./NovelsReadingWork.vue";
import {
    appendReplyToThread,
    DEFAULT_READER_PREFS,
    insertCommentThread,
    type MobileBarMode,
    type ReaderDrawerMode,
    type ReaderPrefs,
    type ReaderRole,
    type ReadingLatencyMs,
    type ReadingMode,
    type ReadingRecord,
    type ReadingViewKind,
    type SampleCommentThread,
    type WorkLayoutVariant,
} from "./model";
import {
    findWorkById,
    INITIAL_CHAPTER_COMMENTS,
    INITIAL_PARAGRAPH_COMMENTS,
    INITIAL_WORK_COMMENTS,
    READER_USER_FOOTER_ITEMS,
    READER_USER_MENU_ITEMS,
    SAMPLE_READER_USER,
    SAMPLE_WORKS,
} from "./samples";

const props = withDefaults(
    defineProps<{
        readonly initialView?: ReadingViewKind;
        readonly initialWorkId?: string;
        readonly initialChapterId?: string;
        readonly initialRole?: ReaderRole;
        readonly workLayout?: WorkLayoutVariant;
        readonly mobileBarMode?: MobileBarMode;
        readonly initialImmersiveBarsOpen?: boolean;
        readonly initialReadingMode?: ReadingMode;
        readonly initialDrawer?: ReaderDrawerMode;
        readonly initialParagraphKey?: string | null;
        readonly initialSettingsOpen?: boolean;
        readonly initialLoading?: boolean;
        readonly initialLatencyMs?: ReadingLatencyMs;
        /** 设为 true 时直接展示“未找到该章节”缺失态。 */
        readonly initialMissingChapter?: boolean;
    }>(),
    {
        initialView: "work",
        initialWorkId: "qingdeng-lu",
        initialChapterId: "ch-38",
        initialRole: "user",
        workLayout: "a",
        mobileBarMode: "bar",
        initialImmersiveBarsOpen: false,
        initialReadingMode: "scroll",
        initialDrawer: "closed",
        initialParagraphKey: "p-1",
        initialSettingsOpen: false,
        initialLoading: false,
        initialLatencyMs: 0,
        initialMissingChapter: false,
    },
);

const rootRef = ref<HTMLElement | null>(null);
const workScrollRef = ref<HTMLElement | null>(null);
const {appearance, setAppearance} = useLabAppearanceSync(rootRef);

const currentView = ref<ReadingViewKind>(props.initialView);
const activeWorkLayout = ref<WorkLayoutVariant>(props.workLayout);
const activeMobileBarMode = ref<MobileBarMode>(props.mobileBarMode);
const latencyMs = ref<ReadingLatencyMs>(props.initialLatencyMs);
const currentWorkId = ref(props.initialWorkId);
const currentChapterId = ref(props.initialMissingChapter ? "__missing__" : props.initialChapterId);
const role = ref<ReaderRole>(props.initialRole);
const searchDraft = ref("");
const shellScrolled = ref(false);

const prefs = ref<ReaderPrefs>({
    ...DEFAULT_READER_PREFS,
    mode: props.initialReadingMode,
});

const drawerMode = ref<ReaderDrawerMode>(props.initialDrawer);
const activeParagraphKey = ref<string | null>(props.initialParagraphKey);
const settingsOpen = ref(props.initialSettingsOpen);
const chapterLoading = ref(props.initialLoading);
const chapterTransitionKey = ref(1);
const workCommentDraft = ref("");
const loginDialogOpen = ref(false);
const loginPromptReason = ref("登录后即可继续此操作");
const pendingNotice = ref("");

let commentSeq = 100;
let latencyTimer: ReturnType<typeof setTimeout> | null = null;
let noticeTimer: ReturnType<typeof setTimeout> | null = null;

function createInitialShelfMap(): Record<string, boolean> {
    const map: Record<string, boolean> = {};
    for (const work of SAMPLE_WORKS) map[work.id] = work.initialInShelf;
    return map;
}

function createInitialShelfCountMap(): Record<string, number> {
    const map: Record<string, number> = {};
    for (const work of SAMPLE_WORKS) map[work.id] = work.initialShelfCount;
    return map;
}

function createInitialRecordMap(): Record<string, ReadingRecord | null> {
    const map: Record<string, ReadingRecord | null> = {};
    for (const work of SAMPLE_WORKS) map[work.id] = work.initialRecord ? {...work.initialRecord} : null;
    return map;
}

function cloneCommentMap(source: Readonly<Record<string, readonly SampleCommentThread[]>>): Record<string, SampleCommentThread[]> {
    const out: Record<string, SampleCommentThread[]> = {};
    for (const [key, list] of Object.entries(source)) {
        out[key] = list.map((item) => ({...item, replies: item.replies.map((r) => ({...r}))}));
    }
    return out;
}

function cloneParagraphCommentMap(): Record<string, Record<string, SampleCommentThread[]>> {
    const out: Record<string, Record<string, SampleCommentThread[]>> = {};
    for (const [chapterId, paraMap] of Object.entries(INITIAL_PARAGRAPH_COMMENTS)) {
        out[chapterId] = cloneCommentMap(paraMap);
    }
    return out;
}

const shelfMap = ref<Record<string, boolean>>(createInitialShelfMap());
const shelfCountMap = ref<Record<string, number>>(createInitialShelfCountMap());
const recordMap = ref<Record<string, ReadingRecord | null>>(createInitialRecordMap());
const workCommentsMap = ref<Record<string, SampleCommentThread[]>>(cloneCommentMap(INITIAL_WORK_COMMENTS));
const chapterCommentsMap = ref<Record<string, SampleCommentThread[]>>(cloneCommentMap(INITIAL_CHAPTER_COMMENTS));
const paragraphCommentsMap = ref<Record<string, Record<string, SampleCommentThread[]>>>(cloneParagraphCommentMap());

const currentUser = computed(() => (role.value === "user" ? SAMPLE_READER_USER : null));
const currentWork = computed(() => findWorkById(currentWorkId.value));
const currentChapter = computed(() =>
    currentWork.value.chapters.find((item) => item.id === currentChapterId.value) ?? null,
);
const currentInShelf = computed(() => (role.value === "guest" ? false : shelfMap.value[currentWork.value.id] === true));
const currentShelfCount = computed(() => shelfCountMap.value[currentWork.value.id] ?? currentWork.value.initialShelfCount);
const currentRecord = computed(() => (role.value === "guest" ? null : recordMap.value[currentWork.value.id] ?? null));
const currentWorkComments = computed<readonly SampleCommentThread[]>(() => workCommentsMap.value[currentWork.value.id] ?? []);
const currentChapterComments = computed<readonly SampleCommentThread[]>(() =>
    currentChapter.value ? chapterCommentsMap.value[currentChapter.value.id] ?? [] : [],
);
const currentParagraphComments = computed<Readonly<Record<string, readonly SampleCommentThread[]>>>(() =>
    currentChapter.value ? paragraphCommentsMap.value[currentChapter.value.id] ?? {} : {},
);

function nextCommentId(prefix: string): string {
    commentSeq += 1;
    return `${prefix}-${commentSeq}`;
}

function showNotice(text: string): void {
    pendingNotice.value = text;
    if (noticeTimer !== null) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => {
        pendingNotice.value = "";
        noticeTimer = null;
    }, 2200);
}

function clearPendingLatency(): void {
    if (latencyTimer !== null) {
        clearTimeout(latencyTimer);
        latencyTimer = null;
    }
}

function onShellScroll(): void {
    shellScrolled.value = (workScrollRef.value?.scrollTop ?? 0) > 4;
}

function recordChapterVisit(chapterId: string, progressPercent: number): void {
    if (role.value === "guest") return;
    const chapter = currentWork.value.chapters.find((item) => item.id === chapterId);
    if (!chapter) return;
    recordMap.value = {
        ...recordMap.value,
        [currentWork.value.id]: {
            chapterId: chapter.id,
            chapterIndex: chapter.index,
            chapterTitle: chapter.title,
            progressPercent,
            updatedAt: "刚刚",
        },
    };
}

function openChapter(chapterId: string): void {
    clearPendingLatency();
    settingsOpen.value = false;
    drawerMode.value = "closed";
    activeParagraphKey.value = "p-1";
    currentView.value = "reader";

    if (latencyMs.value > 0) {
        chapterLoading.value = true;
        currentChapterId.value = chapterId;
        latencyTimer = setTimeout(() => {
            latencyTimer = null;
            chapterLoading.value = false;
            chapterTransitionKey.value += 1;
            recordChapterVisit(chapterId, 0);
        }, latencyMs.value);
        return;
    }

    chapterLoading.value = false;
    currentChapterId.value = chapterId;
    chapterTransitionKey.value += 1;
    const existing = recordMap.value[currentWork.value.id];
    recordChapterVisit(chapterId, existing?.chapterId === chapterId ? existing.progressPercent : 0);
}

function backToWork(): void {
    clearPendingLatency();
    chapterLoading.value = false;
    settingsOpen.value = false;
    drawerMode.value = "closed";
    currentView.value = "work";
    shellScrolled.value = false;
    requestAnimationFrame(() => {
        if (workScrollRef.value) workScrollRef.value.scrollTop = 0;
    });
}

function handleToggleShelf(): void {
    if (role.value === "guest") {
        openLoginGuide("登录后即可将作品加入书架并同步阅读进度");
        return;
    }
    const id = currentWork.value.id;
    const nextState = !(shelfMap.value[id] === true);
    const delta = nextState ? 1 : -1;
    shelfMap.value = {...shelfMap.value, [id]: nextState};
    shelfCountMap.value = {...shelfCountMap.value, [id]: Math.max(0, currentShelfCount.value + delta)};
}

function openLoginGuide(reason: string): void {
    loginPromptReason.value = reason;
    loginDialogOpen.value = true;
}

function completeDemoLogin(): void {
    role.value = "user";
    loginDialogOpen.value = false;
    showNotice(`已作为 ${SAMPLE_READER_USER.displayName} 登录`);
}

function handleUserMenuSelect(id: string): void {
    if (id === "logout") {
        role.value = "guest";
        showNotice("已切换为游客视角");
        return;
    }
    showNotice("原型仅覆盖作品详情与章节阅读页");
}

function handleShellNav(): void {
    showNotice("原型仅覆盖作品详情与章节阅读页");
}

function handleSubmitWorkComment(body: string): void {
    const id = currentWork.value.id;
    const current = workCommentsMap.value[id] ?? [];
    workCommentsMap.value = {
        ...workCommentsMap.value,
        [id]: insertCommentThread(current, {
            id: nextCommentId("wc-new"),
            authorName: SAMPLE_READER_USER.displayName,
            authorInitial: SAMPLE_READER_USER.initial,
            body,
        }),
    };
}

function handleReplyWorkComment(payload: {readonly threadId: string; readonly replyToName?: string; readonly body: string}): void {
    const id = currentWork.value.id;
    const current = workCommentsMap.value[id] ?? [];
    workCommentsMap.value = {
        ...workCommentsMap.value,
        [id]: appendReplyToThread(current, payload.threadId, {
            id: nextCommentId("wr-new"),
            authorName: SAMPLE_READER_USER.displayName,
            authorInitial: SAMPLE_READER_USER.initial,
            replyToName: payload.replyToName,
            body: payload.body,
        }),
    };
}

function handleSubmitChapterComment(body: string): void {
    const chapter = currentChapter.value;
    if (!chapter) return;
    const current = chapterCommentsMap.value[chapter.id] ?? [];
    chapterCommentsMap.value = {
        ...chapterCommentsMap.value,
        [chapter.id]: insertCommentThread(current, {
            id: nextCommentId("cc-new"),
            authorName: SAMPLE_READER_USER.displayName,
            authorInitial: SAMPLE_READER_USER.initial,
            body,
        }),
    };
}

function handleReplyChapterComment(payload: {readonly threadId: string; readonly replyToName?: string; readonly body: string}): void {
    const chapter = currentChapter.value;
    if (!chapter) return;
    const current = chapterCommentsMap.value[chapter.id] ?? [];
    chapterCommentsMap.value = {
        ...chapterCommentsMap.value,
        [chapter.id]: appendReplyToThread(current, payload.threadId, {
            id: nextCommentId("cr-new"),
            authorName: SAMPLE_READER_USER.displayName,
            authorInitial: SAMPLE_READER_USER.initial,
            replyToName: payload.replyToName,
            body: payload.body,
        }),
    };
}

function handleSubmitParagraphComment(payload: {readonly paragraphKey: string; readonly body: string}): void {
    const chapter = currentChapter.value;
    if (!chapter) return;
    const chapterMap = paragraphCommentsMap.value[chapter.id] ?? {};
    const list = chapterMap[payload.paragraphKey] ?? [];
    paragraphCommentsMap.value = {
        ...paragraphCommentsMap.value,
        [chapter.id]: {
            ...chapterMap,
            [payload.paragraphKey]: insertCommentThread(list, {
                id: nextCommentId("pc-new"),
                authorName: SAMPLE_READER_USER.displayName,
                authorInitial: SAMPLE_READER_USER.initial,
                body: payload.body,
            }),
        },
    };
}

function handleReplyParagraphComment(payload: {
    readonly paragraphKey: string;
    readonly threadId: string;
    readonly replyToName?: string;
    readonly body: string;
}): void {
    const chapter = currentChapter.value;
    if (!chapter) return;
    const chapterMap = paragraphCommentsMap.value[chapter.id] ?? {};
    const list = chapterMap[payload.paragraphKey] ?? [];
    paragraphCommentsMap.value = {
        ...paragraphCommentsMap.value,
        [chapter.id]: {
            ...chapterMap,
            [payload.paragraphKey]: appendReplyToThread(list, payload.threadId, {
                id: nextCommentId("pr-new"),
                authorName: SAMPLE_READER_USER.displayName,
                authorInitial: SAMPLE_READER_USER.initial,
                replyToName: payload.replyToName,
                body: payload.body,
            }),
        },
    };
}

function handleProgressChange(percent: number): void {
    if (!currentChapter.value) return;
    recordChapterVisit(currentChapter.value.id, percent);
}

function handleResetPrefs(): void {
    prefs.value = {...DEFAULT_READER_PREFS};
}

watch(
    () => [props.initialView, props.initialRole, props.workLayout, props.mobileBarMode, props.initialLatencyMs] as const,
    ([nextView, nextRole, nextLayout, nextMobile, nextLatency]) => {
        currentView.value = nextView;
        role.value = nextRole;
        activeWorkLayout.value = nextLayout;
        activeMobileBarMode.value = nextMobile;
        latencyMs.value = nextLatency;
    },
);

watch(
    () => props.initialWorkId,
    (next) => {
        currentWorkId.value = next;
        const target = findWorkById(next);
        if (!target.chapters.some((ch) => ch.id === currentChapterId.value) && !props.initialMissingChapter) {
            currentChapterId.value = target.chapters[0]?.id ?? "";
        }
    },
);

watch(
    () => props.initialReadingMode,
    (next) => {
        prefs.value = {...prefs.value, mode: next};
    },
);

watch(
    () => props.initialLoading,
    (next) => {
        chapterLoading.value = next;
    },
);

onBeforeUnmount(() => {
    clearPendingLatency();
    if (noticeTimer !== null) clearTimeout(noticeTimer);
});

defineExpose({
    currentView,
    activeWorkLayout,
    activeMobileBarMode,
    role,
    latencyMs,
    openChapter,
});
</script>

<template>
    <div ref="rootRef" class="nr-app" data-novels-reading-app :data-active-view="currentView" :data-user-role="role">
        <Transition name="nr-view-fade" mode="out-in">
            <!-- 书籍详情页（嵌套在 w00062-t01 站点外壳内） -->
            <div v-if="currentView === 'work'" key="view-work" class="nr-site-frame" data-shell-layer="site">
                <div ref="workScrollRef" class="nr-shell-scroll" @scroll.passive="onShellScroll">
                    <NovelsShellHeader
                        brand-title="NeuroBook"
                        brand-sub="小说"
                        brand-aria-label="NeuroBook 小说首页"
                        :nav-items="SITE_NAV_ITEMS"
                        :search-query="searchDraft"
                        search-placeholder="搜索书名、作者或分类"
                        mobile-nav="tabs"
                        :scrolled="shellScrolled"
                        @brand-click="handleShellNav"
                        @navigate="handleShellNav"
                        @update:search-query="searchDraft = $event"
                        @search-submit="handleShellNav"
                    >
                        <template #brand-mark>
                            <NovelsShellBrandMark decorative />
                        </template>

                        <template #actions>
                            <Tooltip text="书架" side="bottom">
                                <IconButton
                                    icon-class="i-lucide-bookmark"
                                    size="md"
                                    aria-label="书架"
                                    data-shell-action="header-shelf"
                                    @click="handleShellNav"
                                />
                            </Tooltip>
                            <Button
                                variant="subtle"
                                size="md"
                                icon-class="i-lucide-pen-line"
                                data-shell-action="header-write"
                                @click="handleShellNav"
                            >
                                写作
                            </Button>
                        </template>

                        <template #user>
                            <NovelsShellUserMenu
                                :user="currentUser"
                                :items="READER_USER_MENU_ITEMS"
                                :footer-items="READER_USER_FOOTER_ITEMS"
                                :appearance="appearance"
                                trigger-tag="header-user"
                                @select="handleUserMenuSelect"
                                @update:appearance="setAppearance"
                                @login="openLoginGuide('登录 NeuroBook 账号，同步书架、阅读进度与评论')"
                            />
                        </template>
                    </NovelsShellHeader>

                    <main class="nr-shell-main">
                        <NovelsReadingWork
                            v-model:comment-draft="workCommentDraft"
                            :work="currentWork"
                            :layout="activeWorkLayout"
                            :role="role"
                            :in-shelf="currentInShelf"
                            :shelf-count="currentShelfCount"
                            :reading-record="currentRecord"
                            :comments="currentWorkComments"
                            @start-reading="openChapter"
                            @toggle-shelf="handleToggleShelf"
                            @submit-comment="handleSubmitWorkComment"
                            @reply-comment="handleReplyWorkComment"
                            @require-login="openLoginGuide"
                            @back-home="handleShellNav"
                        />
                    </main>

                    <NovelsShellFooter
                        brand-label="NeuroBook 小说"
                        :links="SITE_FOOTER_LINKS"
                        @link-click="handleShellNav"
                    />
                </div>

                <NovelsShellBottomTabs
                    :items="MOBILE_TAB_ITEMS"
                    active-id="home"
                    @select="handleShellNav"
                />
            </div>

            <!-- 沉浸式章节阅读器（无站点外壳） -->
            <div v-else key="view-reader" class="nr-reader-host" data-shell-layer="reader">
                <NovelsReadingReader
                    :work="currentWork"
                    :chapter="currentChapter"
                    :role="role"
                    :prefs="prefs"
                    :mobile-bar-mode="activeMobileBarMode"
                    :initial-immersive-bars-open="initialImmersiveBarsOpen"
                    :loading="chapterLoading"
                    :drawer-mode="drawerMode"
                    :active-paragraph-key="activeParagraphKey"
                    :settings-open="settingsOpen"
                    :chapter-comments="currentChapterComments"
                    :paragraph-comments="currentParagraphComments"
                    :initial-progress="currentRecord !== null && currentChapter !== null && currentRecord.chapterId === currentChapter.id ? currentRecord.progressPercent : 0"
                    :chapter-transition-key="chapterTransitionKey"
                    @back-to-work="backToWork"
                    @select-chapter="openChapter"
                    @update:prefs="prefs = $event"
                    @reset-prefs="handleResetPrefs"
                    @update:drawer-mode="drawerMode = $event"
                    @update:active-paragraph-key="activeParagraphKey = $event"
                    @update:settings-open="settingsOpen = $event"
                    @submit-chapter-comment="handleSubmitChapterComment"
                    @reply-chapter-comment="handleReplyChapterComment"
                    @submit-paragraph-comment="handleSubmitParagraphComment"
                    @reply-paragraph-comment="handleReplyParagraphComment"
                    @require-login="openLoginGuide"
                    @progress-change="handleProgressChange"
                    @retry-load="openChapter(currentChapterId)"
                />
            </div>
        </Transition>

        <!-- 轻量状态提示条（不占用文档流，避免跳动） -->
        <div class="nr-toast select-none" :class="{'is-visible': pendingNotice !== ''}" role="status" aria-live="polite">
            {{ pendingNotice }}
        </div>

        <!-- 游客登录引导弹窗 -->
        <ModalDialog
            :open="loginDialogOpen"
            title="登录以继续"
            size="sm"
            :show-footer="false"
            data-login-dialog
            @update:open="loginDialogOpen = $event"
        >
            <div class="nr-login-body">
                <p class="nr-login-reason">{{ loginPromptReason }}。</p>
                <p class="nr-login-note">当前为本地交互原型，可直接以示例读者身份继续体验书架、阅读记录与评论发表。</p>
                <div class="nr-login-foot">
                    <Button variant="ghost" size="md" @click="loginDialogOpen = false">暂不登录</Button>
                    <Button variant="primary" size="md" data-login-action="demo-signin" @click="completeDemoLogin">
                        以“{{ SAMPLE_READER_USER.displayName }}”身份继续
                    </Button>
                </div>
            </div>
        </ModalDialog>
    </div>
</template>

<style scoped>
.nr-app {
    container-name: ns-shell;
    container-type: inline-size;
    position: relative;
    width: 100%;
    height: 100%;
    min-height: 100%;
    background-color: var(--bg-main);
    color: var(--text-main);
    overflow: clip;
}

.nr-site-frame {
    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
}

.nr-shell-scroll {
    display: flex;
    flex-direction: column;
    flex: 1 1 0;
    width: 100%;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    -webkit-overflow-scrolling: touch;
}

.nr-shell-main {
    flex: 1 0 auto;
    min-width: 0;
}

.nr-reader-host {
    width: 100%;
    height: 100%;
}

.nr-view-fade-enter-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.nr-view-fade-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.nr-view-fade-enter-from,
.nr-view-fade-leave-to {
    opacity: 0;
}

.nr-toast {
    position: fixed;
    left: 50%;
    bottom: 24px;
    z-index: 60;
    padding: var(--space-4) var(--space-6);
    border-radius: var(--radius-control);
    background-color: var(--overlay-surface);
    backdrop-filter: var(--overlay-blur);
    border: var(--border-w) solid var(--divider);
    box-shadow: var(--elevation-popover);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-main);
    transform: translate(-50%, 6px);
    opacity: 0;
    pointer-events: none;
    transition:
        opacity var(--motion-fast) var(--ease-layout),
        transform var(--motion-fast) var(--ease-layout);
}

.nr-toast.is-visible {
    opacity: 1;
    transform: translate(-50%, 0);
}

.nr-login-body {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
}

.nr-login-reason {
    margin: 0;
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: var(--leading-ui);
    color: var(--text-main);
}

.nr-login-note {
    margin: 0;
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
}

.nr-login-foot {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-3);
    padding-top: var(--space-3);
}
</style>
