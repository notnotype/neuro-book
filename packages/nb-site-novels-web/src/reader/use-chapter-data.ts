/**
 * 阅读页的章数据流：并行取章节、作品、目录、段落评论数，丢弃过期响应，并算出上一章、下一章与目录分卷。
 * 评论、阅读位置与外壳的状态不在这里；调用方经 `onBeforeLoad` 与 `onLoaded` 接上自己的清理与后续加载。
 */

import type {ReaderChapterMeta, ReaderVolumeGroup} from "@notnotype/nb-reader/vue";
import type {PublicChapterResponse, TocChapterItem, TocResponse, WorkDetail} from "@notnotype/nb-site-novels-contract/constants";
import {computed, ref, type Ref} from "vue";

import type {AppContext} from "../app-context";
import type {NovelsTextKey} from "../text";
import {parseChapterOrdinal} from "./chapter-ordinal";

type Translate = (key: NovelsTextKey, params?: Record<string, string | number>) => string;

export interface ChapterDataOptions {
    readonly ctx: AppContext;
    readonly t: Translate;
    readonly workId: Ref<string>;
    readonly chapterId: Ref<string>;
    /** 开始加载之前：非保留模式下清掉上一章的评论状态等。 */
    readonly onBeforeLoad: (preserve: boolean) => void;
    /** 章内容到达之后（只有这一次加载没有被后一次取代时才调用）。 */
    readonly onLoaded: (chapter: PublicChapterResponse, detachedCount: number, preserve: boolean) => void;
}

/** 标题以“第N章”开头时取出章序，用于章扉的“第 N 章”；其余章型显示章型名。 */
function chapterOrdinal(chapter: PublicChapterResponse, t: Translate): string {
    if (chapter.kind !== "chapter") return t(`chapterKind.${chapter.kind}` as NovelsTextKey);
    const ordinal = parseChapterOrdinal(chapter.title);
    return ordinal === null ? "" : t("reader.ordinal", {n: ordinal});
}

export function useChapterData(options: ChapterDataOptions) {
    const {ctx, t, workId, chapterId} = options;
    const work = ref<WorkDetail | null>(null);
    const chapter = ref<PublicChapterResponse | null>(null);
    const toc = ref<TocResponse | null>(null);
    const paragraphCounts = ref<Record<string, number>>({});
    const detachedCount = ref(0);
    /** 首次进入、还没有任何章内容时为真；换章与刷新保留旧内容，不整页重来。 */
    const loading = ref(true);
    const errorMessage = ref("");

    let controller: AbortController | null = null;
    let loadSeq = 0;

    /**
     * 加载当前路由的章。`preserve` 用于作者改稿后的刷新：不清评论抽屉。
     * 返回是否成功；被后一次加载取代或被中止时返回 false，不改任何状态。
     */
    async function load(preserve = false): Promise<boolean> {
        controller?.abort();
        const abort = new AbortController();
        controller = abort;
        const seq = ++loadSeq;
        if (chapter.value === null) loading.value = true;
        errorMessage.value = "";
        options.onBeforeLoad(preserve);

        const [chapterRes, workRes, tocRes, countsRes] = await Promise.all([
            ctx.api.getChapterPublished(chapterId.value, abort.signal),
            ctx.api.getWork(workId.value, abort.signal),
            ctx.api.getWorkToc(workId.value, false, abort.signal),
            ctx.api.getParagraphCounts(chapterId.value, abort.signal),
        ]);
        if (seq !== loadSeq) return false;
        loading.value = false;

        if (!chapterRes.ok) {
            if (chapterRes.failure.kind === "aborted") return false;
            if (!preserve) chapter.value = null;
            errorMessage.value = ctx.formatFailure(chapterRes.failure);
            return false;
        }
        chapter.value = chapterRes.value;
        if (workRes.ok) work.value = workRes.value;
        if (tocRes.ok) toc.value = tocRes.value;
        paragraphCounts.value = countsRes.ok ? {...countsRes.value.counts} : {};
        detachedCount.value = countsRes.ok ? countsRes.value.detachedCount : 0;
        options.onLoaded(chapterRes.value, detachedCount.value, preserve);
        return true;
    }

    function abort(): void {
        loadSeq += 1;
        controller?.abort();
    }

    const publishedChapters = computed<TocChapterItem[]>(() => (toc.value?.chapters ?? []).filter((item) => item.status === "published"));
    const currentIndex = computed(() => publishedChapters.value.findIndex((item) => item.id === chapterId.value));
    const prevChapter = computed(() => (currentIndex.value > 0 ? (publishedChapters.value[currentIndex.value - 1] ?? null) : null));
    const nextChapter = computed(() =>
        currentIndex.value >= 0 && currentIndex.value + 1 < publishedChapters.value.length ? (publishedChapters.value[currentIndex.value + 1] ?? null) : null,
    );

    const volumeGroups = computed<ReaderVolumeGroup[]>(() => {
        const groups: ReaderVolumeGroup[] = [];
        const summarize = (items: TocChapterItem[]) => items.map((item) => ({id: item.id, title: item.title, wordCount: item.wordCount, updatedAt: (item.publishedAt ?? "").slice(0, 10)}));
        const ungrouped = publishedChapters.value.filter((item) => item.volumeId === null);
        if (ungrouped.length > 0) groups.push({id: "__ungrouped__", title: t("work.ungroupedVolume"), chapters: summarize(ungrouped)});
        for (const volume of toc.value?.volumes ?? []) {
            const items = publishedChapters.value.filter((item) => item.volumeId === volume.id);
            if (items.length > 0) groups.push({id: volume.id, title: volume.title, chapters: summarize(items)});
        }
        return groups;
    });

    const chapterMeta = computed<ReaderChapterMeta | null>(() => {
        const current = chapter.value;
        if (current === null) return null;
        const volumeTitle = current.volumeId === null ? "" : (toc.value?.volumes.find((volume) => volume.id === current.volumeId)?.title ?? "");
        return {
            id: current.id,
            title: current.title,
            volumeTitle,
            ordinal: chapterOrdinal(current, t),
            wordCount: current.wordCount,
            updatedAt: current.updatedAt.slice(0, 10),
            authorNote: current.authorNote,
            prevChapterId: current.prevChapterId,
            nextChapterId: current.nextChapterId,
        };
    });

    return {work, chapter, toc, paragraphCounts, detachedCount, loading, errorMessage, load, abort, publishedChapters, prevChapter, nextChapter, volumeGroups, chapterMeta};
}
