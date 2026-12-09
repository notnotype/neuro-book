/**
 * 阅读页的评论状态与动作：段评（按当前选中的段）、章评、改稿前段评。
 * 页面只把这里的状态交给评论列表组件，不再各写一份加载、提交、草稿与过期恢复。
 *
 * 草稿的归属：段评草稿按“章 id 加段落键”暂存在内存里，切段或关抽屉不丢；登录跳转前写进 sessionStorage，
 * 回到原页后由 `onChapterLoaded` 与 `openParagraph` 取回（未登录评论草稿保留，10 分钟有效，见 `host/storage.ts`）。
 */

import type {PublicChapterResponse} from "@notnotype/nb-site-novels-contract/constants";
import {ref, type Ref} from "vue";

import type {AppContext} from "../app-context";
import type {ApiResult} from "../http/api";
import {consumePendingCommentDraft, savePendingCommentDraft} from "../host/storage";
import type {NovelsTextKey} from "../text";
import {useThreadList} from "./use-thread-list";

type StatusTone = "neutral" | "warning" | "error";

export interface ReplyPayload {
    readonly parentId: string;
    readonly replyToCommentId?: string;
    readonly body: string;
    readonly onSuccess: () => void;
    readonly onSettled?: () => void;
}

export interface ReaderCommentsOptions {
    readonly ctx: AppContext;
    readonly t: (key: NovelsTextKey) => string;
    readonly chapter: Ref<PublicChapterResponse | null>;
    readonly chapterId: Ref<string>;
    /** 各段落的评论数，提交成功后这里就地加一。 */
    readonly paragraphCounts: Ref<Record<string, number>>;
    /** 作者改稿后重新拉取本章（保留抽屉与草稿）；返回是否成功。 */
    readonly reloadChapter: () => Promise<boolean>;
    /** 重新拉取失败时的说明。 */
    readonly loadErrorMessage: () => string;
}

export type OutdatedRecovery = "paragraph" | "chapter" | "failed";

export function useReaderComments(options: ReaderCommentsOptions) {
    const {ctx, t, chapter, chapterId, paragraphCounts} = options;

    const activeParagraphKey = ref<string | null>(null);
    const paragraph = useThreadList(
        (cursor) => ctx.api.listParagraphComments(chapterId.value, activeParagraphKey.value ?? "", cursor),
        (failure) => ctx.formatFailure(failure),
    );
    const paragraphDraft = ref("");
    const paragraphSubmitting = ref(false);
    const paragraphStatus = ref("");
    const paragraphTone = ref<StatusTone>("neutral");
    const paragraphOutdated = ref(false);
    const paragraphDraftsByKey = new Map<string, string>();

    const chapterList = useThreadList((cursor) => ctx.api.listChapterComments(chapterId.value, cursor === undefined ? undefined : {cursor}), (failure) => ctx.formatFailure(failure));
    const chapterDraft = ref("");
    const chapterSubmitting = ref(false);
    const chapterStatus = ref("");
    const chapterTone = ref<"neutral" | "error">("neutral");

    const detached = useThreadList((cursor) => ctx.api.listChapterComments(chapterId.value, {detached: true, cursor}), (failure) => ctx.formatFailure(failure));

    /**
     * 草稿属于正在显示的那一章。换章的 `onBeforeLoad` 里路由已经指向新章、`chapter` 仍是旧章，
     * 所以不能用路由的章 id，否则旧章的草稿会存到新章名下，回到旧章取不回来。
     */
    function draftKey(key: string): string {
        return `${chapter.value?.id ?? chapterId.value}:${key}`;
    }

    /** 把当前段的草稿存进内存，切段、关抽屉前调用。 */
    function stashParagraphDraft(): void {
        if (activeParagraphKey.value !== null) paragraphDraftsByKey.set(draftKey(activeParagraphKey.value), paragraphDraft.value);
    }

    async function openParagraph(key: string): Promise<void> {
        if (activeParagraphKey.value !== null && activeParagraphKey.value !== key) stashParagraphDraft();
        const changed = activeParagraphKey.value !== key;
        activeParagraphKey.value = key;
        paragraphStatus.value = "";
        paragraphOutdated.value = false;
        if (changed) paragraph.clear();
        const restored = consumePendingCommentDraft(ctx.sessionStorage, `para:${chapterId.value}:${key}`);
        paragraphDraft.value = restored ?? paragraphDraftsByKey.get(draftKey(key)) ?? "";
        await paragraph.load(false);
    }

    function closeParagraph(): void {
        stashParagraphDraft();
        activeParagraphKey.value = null;
        paragraph.clear();
        paragraphStatus.value = "";
        paragraphOutdated.value = false;
    }

    /** 换章：清空这一章的一切列表与状态，段评草稿按章保留在内存里。 */
    function resetForChapter(): void {
        stashParagraphDraft();
        activeParagraphKey.value = null;
        paragraph.clear();
        paragraphDraft.value = "";
        paragraphStatus.value = "";
        paragraphOutdated.value = false;
        chapterList.clear();
        chapterDraft.value = "";
        chapterStatus.value = "";
        detached.clear();
    }

    /** 章内容到达后：取回登录前暂存的章评草稿，加载章评与改稿前段评。 */
    function onChapterLoaded(detachedCount: number): void {
        const restored = consumePendingCommentDraft(ctx.sessionStorage, `chapter:${chapterId.value}`);
        if (restored !== null) chapterDraft.value = restored;
        void chapterList.load(false);
        if (detachedCount > 0) void detached.load(false);
        else detached.clear();
    }

    function bumpParagraphCount(key: string): void {
        paragraphCounts.value = {...paragraphCounts.value, [key]: (paragraphCounts.value[key] ?? 0) + 1};
    }

    /** 提交失败时的段评状态：`revision_outdated` 提示刷新，其余显示失败说明。 */
    function failParagraph(failure: Parameters<typeof ctx.formatFailure>[0]): void {
        if (failure.kind === "code" && failure.code === "revision_outdated") {
            paragraphOutdated.value = true;
            paragraphStatus.value = t("reader.revisionOutdated");
            paragraphTone.value = "warning";
            return;
        }
        paragraphStatus.value = ctx.formatFailure(failure);
        paragraphTone.value = "error";
    }

    async function submitParagraph(): Promise<void> {
        const current = chapter.value;
        const key = activeParagraphKey.value;
        const body = paragraphDraft.value.trim();
        if (current === null || key === null || body === "") return;
        paragraphSubmitting.value = true;
        paragraphStatus.value = "";
        paragraphOutdated.value = false;
        const res = await ctx.api.postParagraphComment(current.id, key, {body, revisionId: current.revisionId});
        paragraphSubmitting.value = false;
        // 等待期间换了章或换了段，这条结果不再属于当前界面。
        const stillHere = chapter.value?.id === current.id && activeParagraphKey.value === key;
        if (!res.ok) {
            if (stillHere) failParagraph(res.failure);
            return;
        }
        paragraphDraftsByKey.delete(`${current.id}:${key}`);
        if (chapter.value?.id !== current.id) return;
        bumpParagraphCount(key);
        if (activeParagraphKey.value === key) {
            paragraphDraft.value = "";
            paragraphStatus.value = "";
            await paragraph.load(false);
        }
    }

    async function submitParagraphReply(payload: ReplyPayload): Promise<void> {
        const current = chapter.value;
        const key = activeParagraphKey.value;
        if (current === null || key === null) {
            payload.onSettled?.();
            return;
        }
        try {
            const res = await ctx.api.postParagraphComment(current.id, key, {
                body: payload.body,
                revisionId: current.revisionId,
                parentId: payload.parentId,
                replyToCommentId: payload.replyToCommentId ?? null,
            });
            if (!res.ok) {
                if (chapter.value?.id === current.id && activeParagraphKey.value === key) failParagraph(res.failure);
                return;
            }
            payload.onSuccess();
            if (chapter.value?.id !== current.id) return;
            bumpParagraphCount(key);
            if (activeParagraphKey.value === key) await paragraph.load(false);
        } finally {
            payload.onSettled?.();
        }
    }

    /**
     * 作者在读者写评论期间改了稿（409 `revision_outdated`）：重新拉取本章，保留草稿。
     * 原段落还在就回到该段；已被改写或删除就把草稿转进章评输入框，由宿主打开章评抽屉。
     */
    async function recoverFromOutdated(): Promise<OutdatedRecovery> {
        const savedDraft = paragraphDraft.value;
        const savedKey = activeParagraphKey.value;
        paragraphOutdated.value = false;
        paragraphStatus.value = "";
        const ok = await options.reloadChapter();
        paragraphDraft.value = savedDraft;
        if (!ok) {
            paragraphOutdated.value = true;
            paragraphStatus.value = options.loadErrorMessage() || t("common.unknownError");
            paragraphTone.value = "error";
            return "failed";
        }
        if (savedKey !== null && chapter.value?.blocks.some((block) => block.paragraphKey === savedKey) === true) {
            activeParagraphKey.value = savedKey;
            await paragraph.load(false);
            return "paragraph";
        }
        activeParagraphKey.value = null;
        chapterDraft.value = savedDraft;
        chapterStatus.value = t("reader.paragraphRewritten");
        chapterTone.value = "neutral";
        return "chapter";
    }

    async function submitChapter(): Promise<void> {
        const current = chapter.value;
        const body = chapterDraft.value.trim();
        if (current === null || body === "") return;
        chapterSubmitting.value = true;
        chapterStatus.value = "";
        const res = await ctx.api.postChapterComment(current.id, {body});
        chapterSubmitting.value = false;
        if (!res.ok) {
            chapterStatus.value = ctx.formatFailure(res.failure);
            chapterTone.value = "error";
            return;
        }
        chapterDraft.value = "";
        await chapterList.load(false);
    }

    async function submitChapterReply(payload: ReplyPayload): Promise<void> {
        const current = chapter.value;
        if (current === null) {
            payload.onSettled?.();
            return;
        }
        try {
            const res = await ctx.api.postChapterComment(current.id, {
                body: payload.body,
                parentId: payload.parentId,
                replyToCommentId: payload.replyToCommentId ?? null,
            });
            if (!res.ok) {
                chapterStatus.value = ctx.formatFailure(res.failure);
                chapterTone.value = "error";
                return;
            }
            payload.onSuccess();
            await chapterList.load(false);
        } finally {
            payload.onSettled?.();
        }
    }

    /** 置顶、隐藏、删除、下架这类治理动作：成功后重载对应列表，失败写进对应状态条。 */
    async function mutate(scope: "paragraph" | "chapter" | "detached", action: () => Promise<ApiResult<unknown>>): Promise<void> {
        const res = await action();
        if (!res.ok) {
            if (scope === "paragraph") {
                paragraphStatus.value = ctx.formatFailure(res.failure);
                paragraphTone.value = "error";
            } else {
                chapterStatus.value = ctx.formatFailure(res.failure);
                chapterTone.value = "error";
            }
            return;
        }
        if (scope === "paragraph" && activeParagraphKey.value !== null) await paragraph.load(false);
        else if (scope === "detached") await detached.load(false);
        else await chapterList.load(false);
    }

    /** 未登录点发表：暂存草稿后跳登录，登录回来由 `openParagraph` 与 `onChapterLoaded` 取回。 */
    function loginWithDraft(scopeKey: string, draft: string, returnPath: string): void {
        savePendingCommentDraft(ctx.sessionStorage, scopeKey, draft);
        ctx.navigateExternal(ctx.loginUrl(returnPath));
    }

    return {
        activeParagraphKey,
        paragraph: {list: paragraph, draft: paragraphDraft, submitting: paragraphSubmitting, status: paragraphStatus, tone: paragraphTone, outdated: paragraphOutdated},
        chapter: {list: chapterList, draft: chapterDraft, submitting: chapterSubmitting, status: chapterStatus, tone: chapterTone},
        detached,
        openParagraph,
        closeParagraph,
        resetForChapter,
        onChapterLoaded,
        submitParagraph,
        submitParagraphReply,
        submitChapter,
        submitChapterReply,
        recoverFromOutdated,
        mutate,
        loginWithDraft,
    };
}

export type ReaderComments = ReturnType<typeof useReaderComments>;
