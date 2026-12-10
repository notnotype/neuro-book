<script setup lang="ts">
/**
 * 章节阅读页：只装配。阅读器本体（排版、分页、手势、栏与面板）在 `@notnotype/nb-reader`，
 * 章数据流在 `reader/use-chapter-data.ts`，评论在 `reader/use-reader-comments.ts`，评论面板内容在 `reader/ReaderCommentsPanel.vue`。
 * 这里负责三件只有站点知道的事：路由与换章、阅读位置的落盘、站点外观与阅读主题的同步。
 */
import {ReaderShell, type ReaderAnchor, type ReaderCommentsScope} from "@notnotype/nb-reader/vue";
import {Button, EmptyState} from "@notnotype/nb-ui/components";
import {novelsPagePath} from "@notnotype/nb-site-novels-contract/constants";
import {computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch} from "vue";
import {RouterLink, useRoute, useRouter} from "vue-router";

import {useAppContext} from "../app-context";
import {readReadingPosition, writeReadingPosition} from "../host/storage";
import ReaderCommentsPanel from "../reader/ReaderCommentsPanel.vue";
import {useChapterData} from "../reader/use-chapter-data";
import {useReaderComments, type OutdatedRecovery} from "../reader/use-reader-comments";
import {useNovelsText} from "../text";

const ctx = useAppContext();
const t = useNovelsText();
const route = useRoute();
const router = useRouter();

const workId = computed(() => String(route.params.workId ?? ""));
const chapterId = computed(() => String(route.params.chapterId ?? ""));

// 与小说站设置页共用 `ctx.readerPrefs`：两处读写同一份偏好。
const prefsStore = ctx.readerPrefs;

// 内置的宋体与楷体：字体声明有 460 条 @font-face，样式表约 180 KB（gzip），静态引入会让阅读页的路由块等它下载完才渲染。
// 动态引入后样式表在后台加载，正文先用系统字体，字体片到位后 `document.fonts` 的 `loadingdone` 让阅读器重排。
// 只在阅读页的块里引入，不进访客入口（`tests/build.test.ts` 的体积上限）；加载失败时一直用系统字体，不打断阅读。
void import("@notnotype/nb-reader/fonts.css").catch(() => undefined);

const shell = useTemplateRef("shell");

/**
 * 起始位置只在页面创建时读一次：外壳只在第一次有内容时用它。
 * 之后的换章都从章首开始，“回到刚才的位置”由外壳自己记。带章 id：换章加载失败、外壳卸载重建后遇到别的章，外壳会忽略它。
 */
const startAnchor = (() => {
    const saved = readReadingPosition(ctx.storage, workId.value);
    if (saved === null || saved.chapterId !== chapterId.value) return null;
    return {chapterId: saved.chapterId, paragraphKey: saved.paragraphKey ?? null, blockIndex: saved.blockIndex ?? 0, pageIndex: saved.pageIndex};
})();

// 章数据与评论互相需要：数据加载时要清评论、加载后要取评论，评论要读章数据。回调在两者都建好之后才会被调用。
const data = useChapterData({
    ctx,
    t,
    workId,
    chapterId,
    onBeforeLoad: (preserve) => {
        if (!preserve) comments.resetForChapter();
    },
    onLoaded: (chapter, detachedCount) => {
        workIdByChapter.set(chapter.id, chapter.workId);
        comments.onChapterLoaded(detachedCount);
    },
});
const comments = useReaderComments({
    ctx,
    t,
    chapter: data.chapter,
    chapterId,
    paragraphCounts: data.paragraphCounts,
    reloadChapter: () => data.load(true),
    loadErrorMessage: () => data.errorMessage.value,
});

/**
 * 位置事件带的是章 id，作品 id 在这里按章查：换章后晚到的旧章位置不会记到新地址的作品下。
 * 只开章不滚动就离开也要记下这一章：外壳在章内容就绪后会发出第一个位置，所以这里不另写“开章”那一次。
 */
const workIdByChapter = new Map<string, string>();

function persistAnchor(anchor: ReaderAnchor): void {
    const anchoredWorkId = workIdByChapter.get(anchor.chapterId);
    if (anchoredWorkId === undefined) return;
    writeReadingPosition(ctx.storage, anchoredWorkId, {
        chapterId: anchor.chapterId,
        paragraphKey: anchor.paragraphKey,
        blockIndex: anchor.blockIndex,
        pageIndex: anchor.pageIndex,
        scrollTop: anchor.scrollTop,
        updatedAt: Date.now(),
    });
    ctx.noteReadingPosition(anchoredWorkId);
}

const source = computed(() => ({kind: "blocks" as const, blocks: data.chapter.value?.blocks ?? []}));
const commentsEnabled = computed(() => data.work.value?.commentsEnabled ?? true);
const workAuthorId = computed(() => data.work.value?.author.id ?? 0);
const bookTitle = computed(() => data.work.value?.title ?? t("reader.backToWork"));
const paragraphTotal = computed(() => Object.values(data.paragraphCounts.value).reduce((sum, count) => sum + count, 0));
const chapterCommentCount = computed(() => comments.chapter.list.total.value);
const detachedCount = computed(() => Math.max(data.detachedCount.value, comments.detached.total.value));

function goToChapter(targetId: string): void {
    void router.push(novelsPagePath.chapter(workId.value, targetId));
}

function onOpenComments(scope: ReaderCommentsScope): void {
    if (scope.kind === "paragraph" && scope.paragraphKey !== null) void comments.openParagraph(scope.paragraphKey);
    else if (scope.kind === "chapter") comments.closeParagraph();
}

function onRecovered(result: OutdatedRecovery): void {
    if (result === "chapter") shell.value?.openDrawer("chapter");
}

/** 站点外观是阅读页外观的唯一来源：外壳只显示它、读者操作时交回，不在偏好里另存一份。 */
const shellTheme = computed<"follow" | "light" | "dark">(() => (ctx.theme.appearance.value === "system" ? "follow" : ctx.theme.appearance.value));

function onThemeChange(theme: "follow" | "light" | "dark"): void {
    ctx.theme.setAppearance(theme === "follow" ? "system" : theme);
}

/** 正文里的链接：留在本页读书，http 与 https 在新标签页打开；`mailto:` 交给浏览器的默认处理（不开新标签）；其余协议不放行。 */
function onLinkClick(payload: {readonly href: string}): void {
    let target: URL;
    try {
        target = new URL(payload.href, window.location.href);
    } catch {
        return;
    }
    if (target.protocol === "mailto:") {
        ctx.navigateExternal(target.href);
        return;
    }
    if (target.protocol !== "http:" && target.protocol !== "https:") return;
    window.open(target.href, "_blank", "noopener,noreferrer");
}

const returnPath = computed(() => route.fullPath);

watch(chapterId, () => {
    void data.load(false);
});
onMounted(() => {
    void data.load(false);
});
onBeforeUnmount(() => {
    data.abort();
});
</script>

<template>
    <div class="nrp-page" data-reader-page>
        <div v-if="data.errorMessage.value && data.chapter.value === null" class="nrp-state" data-reader-state="missing">
            <EmptyState icon-class="i-lucide-book-x" :title="data.errorMessage.value" :description="t('reader.missingDescription')">
                <template #action>
                    <Button :as="RouterLink" :to="novelsPagePath.work(workId)" variant="primary" size="sm">
                        {{ t("reader.backToWorkDetail") }}
                    </Button>
                </template>
            </EmptyState>
        </div>
        <ReaderShell
            v-else
            ref="shell"
            :source="source"
            :chapter="data.chapterMeta.value"
            :book-title="bookTitle"
            :volumes="data.volumeGroups.value"
            :prefs-store="prefsStore"
            :paragraph-comment-counts="data.paragraphCounts.value"
            :comment-count="chapterCommentCount + paragraphTotal"
            :chapter-comment-count="chapterCommentCount"
            :comments-enabled="commentsEnabled"
            :start-anchor="startAnchor"
            :theme="shellTheme"
            :loading="data.loading.value"
            @back="router.push(novelsPagePath.work(workId))"
            @select-chapter="goToChapter"
            @navigate-chapter="(payload) => goToChapter(payload.chapterId)"
            @anchor-change="persistAnchor"
            @theme-change="onThemeChange"
            @open-comments="onOpenComments"
            @link-click="onLinkClick"
        >
            <template #comments="scope">
                <ReaderCommentsPanel
                    :scope="scope"
                    :comments="comments"
                    :chapter-id="chapterId"
                    :work-author-id="workAuthorId"
                    :comments-enabled="commentsEnabled"
                    :return-path="returnPath"
                    :detached-count="detachedCount"
                    @recovered="onRecovered"
                />
            </template>
        </ReaderShell>
    </div>
</template>

<style scoped>
.nrp-page {
    position: relative;
    width: 100%;
    height: 100vh;
    height: 100dvh;
    background: var(--bg-main);
    color: var(--text-main);
    overflow: hidden;
}

.nrp-state {
    display: grid;
    place-items: center;
    height: 100%;
}
</style>
