import {
    NOVELS_API_PREFIX,
    NOVELS_AUTH_PATHS,
    NOVELS_AUTH_PREFIX,
    NOVELS_ERROR_CODES,
    novelsPath,
    type AdminAuditLogListResponse,
    type AuthorPageResponse,
    type AuthorProfileResponse,
    type BookshelfListResponse,
    type BookshelfStateResponse,
    type AdminCommentListResponse,
    type AdminRemoveCommentRequest,
    type AdminRemoveWorkRequest,
    type AdminRestoreWorkRequest,
    type AdminWorkListResponse,
    type ChapterDraftResponse,
    type CommentListResponse,
    type CommentRepliesResponse,
    type CreateChapterRequest,
    type CreateParagraphCommentRequest,
    type CreateVolumeRequest,
    type CreateWorkOrChapterCommentRequest,
    type CreateWorkRequest,
    type CreatedCommentResponse,
    type DeleteVolumeRequest,
    type HiddenCommentListResponse,
    type ImportCommitRequest,
    type ImportCommitResponse,
    type ImportItemContentResponse,
    type ImportPreviewResponse,
    type MeResponse,
    type MeSummaryResponse,
    type MoveChapterRequest,
    type MyCommentListResponse,
    type NovelsErrorCode,
    type NovelsMetaResponse,
    type ParagraphCountsResponse,
    type PublicChapterResponse,
    type PublishChapterRequest,
    type PublishChapterResponse,
    type ReorderChaptersRequest,
    type ReorderVolumesRequest,
    type RevisionDetail,
    type RevisionListResponse,
    type RollbackRevisionRequest,
    type SaveChapterDraftRequest,
    type TocChapterItem,
    type TocMutationResponse,
    type TocResponse,
    type UnlistedTokenRotateResponse,
    type UnpublishChapterResponse,
    type UpdateVolumeRequest,
    type UpdateAuthorProfileRequest,
    type UpdateWorkRequest,
    type VolumeMutationResponse,
    type WorkDetail,
    type PushReaderPrefsRequest,
    type PushReaderPrefsResponse,
    type PushReadingPositionsRequest,
    type PushReadingPositionsResponse,
    type ReadingHistoryResponse,
    type ReadingResumeRequest,
    type ReadingResumeResponse,
    type ReadingSyncResponse,
    type WorkListResponse,
} from "@notnotype/nb-site-novels-contract/constants";

export interface SessionUser {
    readonly id: number;
    readonly username: string;
    readonly displayName: string;
    readonly role: "user" | "admin";
}

export type NovelsApiFailure =
    | {
          readonly kind: "code";
          readonly code: NovelsErrorCode;
          readonly status: number;
          readonly retryAfterSeconds?: number;
          readonly details?: Record<string, unknown>;
      }
    | {readonly kind: "network"; readonly status?: number}
    | {readonly kind: "aborted"};

export type ApiResult<T> = {readonly ok: true; readonly value: T} | {readonly ok: false; readonly failure: NovelsApiFailure};

export interface NovelsApiHooks {
    readonly onUnauthenticated?: () => boolean | void;
    readonly onConsentRequired?: () => boolean | void;
    readonly onAccountBanned?: () => boolean | void;
    readonly onUnavailable?: () => boolean | void;
}

export interface RequestOptions {
    readonly signal?: AbortSignal;
    readonly localHandles?: ReadonlySet<NovelsErrorCode>;
}

export interface NovelsApiClient {
    meta(signal?: AbortSignal): Promise<ApiResult<NovelsMetaResponse>>;
    me(options?: RequestOptions): Promise<ApiResult<MeResponse>>;
    logout(): Promise<ApiResult<void>>;
    listPublicWorks(
        query: {
            q?: string;
            tag?: string;
            serialStatus?: string;
            aiDisclosure?: string;
            /** 账号用户名：只列这位作者的公开作品（作者主页）。 */
            author?: string;
            sort?: "updated" | "newest" | "words";
            cursor?: string;
            limit?: number;
        },
        signal?: AbortSignal,
    ): Promise<ApiResult<WorkListResponse>>;
    resolveReadingResume(body: ReadingResumeRequest, signal?: AbortSignal): Promise<ApiResult<ReadingResumeResponse>>;
    /** 作者公开主页；没有这位作者或他没有公开作品都是 `not_found`。 */
    getAuthorPage(username: string, signal?: AbortSignal): Promise<ApiResult<AuthorPageResponse>>;
    updateAuthorProfile(body: UpdateAuthorProfileRequest): Promise<ApiResult<AuthorProfileResponse>>;
    listBookshelf(query?: {cursor?: string; limit?: number}, signal?: AbortSignal): Promise<ApiResult<BookshelfListResponse>>;
    getBookshelfState(workId: string, signal?: AbortSignal): Promise<ApiResult<BookshelfStateResponse>>;
    addToBookshelf(workId: string): Promise<ApiResult<void>>;
    removeFromBookshelf(workId: string): Promise<ApiResult<void>>;
    listMyComments(query?: {cursor?: string; limit?: number}, signal?: AbortSignal): Promise<ApiResult<MyCommentListResponse>>;
    getMeSummary(signal?: AbortSignal): Promise<ApiResult<MeSummaryResponse>>;
    /** 阅读位置与偏好的账号同步（登录后）：语义见 t04 plan 的“同步语义”与合同 `me.ts`。 */
    getReadingSync(signal?: AbortSignal): Promise<ApiResult<ReadingSyncResponse>>;
    pushReadingPositions(body: PushReadingPositionsRequest, options?: {keepalive?: boolean}): Promise<ApiResult<PushReadingPositionsResponse>>;
    removeReadingPosition(workId: string): Promise<ApiResult<void>>;
    clearReadingPositions(): Promise<ApiResult<void>>;
    pushReaderPrefs(body: PushReaderPrefsRequest, options?: {keepalive?: boolean}): Promise<ApiResult<PushReaderPrefsResponse>>;
    getReadingHistory(query?: {cursor?: string; limit?: number}, signal?: AbortSignal): Promise<ApiResult<ReadingHistoryResponse>>;
    getWork(workId: string, signal?: AbortSignal): Promise<ApiResult<WorkDetail>>;
    listStudioWorks(query?: {cursor?: string; limit?: number}, signal?: AbortSignal): Promise<ApiResult<WorkListResponse>>;
    createWork(body: CreateWorkRequest): Promise<ApiResult<WorkDetail>>;
    updateWork(workId: string, body: UpdateWorkRequest): Promise<ApiResult<WorkDetail>>;
    deleteWork(workId: string): Promise<ApiResult<void>>;
    uploadCover(workId: string, file: File): Promise<ApiResult<WorkDetail>>;
    deleteCover(workId: string): Promise<ApiResult<void>>;
    rotateUnlistedToken(workId: string): Promise<ApiResult<UnlistedTokenRotateResponse>>;
    getWorkToc(workId: string, includeDrafts?: boolean, signal?: AbortSignal): Promise<ApiResult<TocResponse>>;
    createVolume(workId: string, body: CreateVolumeRequest): Promise<ApiResult<VolumeMutationResponse>>;
    updateVolume(volumeId: string, body: UpdateVolumeRequest): Promise<ApiResult<VolumeMutationResponse>>;
    deleteVolume(volumeId: string, body: DeleteVolumeRequest): Promise<ApiResult<TocMutationResponse>>;
    reorderVolumes(workId: string, body: ReorderVolumesRequest): Promise<ApiResult<TocMutationResponse>>;
    createChapter(workId: string, body: CreateChapterRequest): Promise<ApiResult<TocChapterItem>>;
    deleteChapter(chapterId: string): Promise<ApiResult<void>>;
    reorderChapters(workId: string, body: ReorderChaptersRequest): Promise<ApiResult<TocMutationResponse>>;
    moveChapter(chapterId: string, body: MoveChapterRequest): Promise<ApiResult<TocMutationResponse>>;
    getChapterPublished(chapterId: string, signal?: AbortSignal): Promise<ApiResult<PublicChapterResponse>>;
    getChapterDraft(chapterId: string, signal?: AbortSignal): Promise<ApiResult<ChapterDraftResponse>>;
    saveChapterDraft(chapterId: string, body: SaveChapterDraftRequest): Promise<ApiResult<ChapterDraftResponse>>;
    publishChapter(chapterId: string, body: PublishChapterRequest): Promise<ApiResult<PublishChapterResponse>>;
    unpublishChapter(chapterId: string): Promise<ApiResult<UnpublishChapterResponse>>;
    listChapterRevisions(chapterId: string): Promise<ApiResult<RevisionListResponse>>;
    getChapterRevision(chapterId: string, revisionId: string): Promise<ApiResult<RevisionDetail>>;
    rollbackChapter(chapterId: string, revisionId: string, body: RollbackRevisionRequest): Promise<ApiResult<PublishChapterResponse>>;
    previewImport(workId: string, files: readonly File[]): Promise<ApiResult<ImportPreviewResponse>>;
    getImportItemContent(workId: string, importId: string, itemId: string): Promise<ApiResult<ImportItemContentResponse>>;
    commitImport(workId: string, importId: string, body: ImportCommitRequest): Promise<ApiResult<ImportCommitResponse>>;
    cancelImport(workId: string, importId: string): Promise<ApiResult<void>>;
    listWorkComments(workId: string, cursor?: string, signal?: AbortSignal): Promise<ApiResult<CommentListResponse>>;
    postWorkComment(workId: string, body: CreateWorkOrChapterCommentRequest): Promise<ApiResult<CreatedCommentResponse>>;
    listChapterComments(chapterId: string, query?: {detached?: boolean; cursor?: string}, signal?: AbortSignal): Promise<ApiResult<CommentListResponse>>;
    postChapterComment(chapterId: string, body: CreateWorkOrChapterCommentRequest): Promise<ApiResult<CreatedCommentResponse>>;
    getParagraphCounts(chapterId: string, signal?: AbortSignal): Promise<ApiResult<ParagraphCountsResponse>>;
    listParagraphComments(chapterId: string, paragraphKey: string, cursor?: string, signal?: AbortSignal): Promise<ApiResult<CommentListResponse>>;
    postParagraphComment(chapterId: string, paragraphKey: string, body: CreateParagraphCommentRequest): Promise<ApiResult<CreatedCommentResponse>>;
    listCommentReplies(commentId: string, cursor?: string): Promise<ApiResult<CommentRepliesResponse>>;
    deleteComment(commentId: string): Promise<ApiResult<void>>;
    pinComment(commentId: string): Promise<ApiResult<void>>;
    unpinComment(commentId: string): Promise<ApiResult<void>>;
    hideComment(commentId: string): Promise<ApiResult<void>>;
    unhideComment(commentId: string): Promise<ApiResult<void>>;
    listHiddenComments(workId: string, cursor?: string): Promise<ApiResult<HiddenCommentListResponse>>;
    listAdminWorks(query?: {visibility?: string; q?: string; cursor?: string}): Promise<ApiResult<AdminWorkListResponse>>;
    adminRemoveWork(workId: string, body: AdminRemoveWorkRequest): Promise<ApiResult<WorkDetail>>;
    adminRestoreWork(workId: string, body: AdminRestoreWorkRequest): Promise<ApiResult<WorkDetail>>;
    listAdminComments(query?: {workId?: string; status?: "all" | "active" | "removed"; q?: string; cursor?: string}): Promise<ApiResult<AdminCommentListResponse>>;
    adminRemoveComment(commentId: string, body: AdminRemoveCommentRequest): Promise<ApiResult<void>>;
    adminRestoreComment(commentId: string): Promise<ApiResult<void>>;
    listAdminAuditLogs(query?: {cursor?: string}): Promise<ApiResult<AdminAuditLogListResponse>>;
}
const KNOWN_CODES = new Set<string>(NOVELS_ERROR_CODES);

function isKnownErrorCode(value: unknown): value is NovelsErrorCode {
    return typeof value === "string" && KNOWN_CODES.has(value);
}

export function parseRetryAfter(header: string | null): number | undefined {
    if (!header) return undefined;
    const secs = Number(header.trim());
    if (Number.isFinite(secs) && secs >= 0) return Math.ceil(secs);
    const ms = Date.parse(header);
    if (!Number.isNaN(ms)) return Math.max(0, Math.ceil((ms - Date.now()) / 1000));
    return undefined;
}

export function createNovelsApi(fetchImpl: typeof fetch, hooks: NovelsApiHooks = {}): NovelsApiClient {
    async function request<T>(
        method: string,
        path: string,
        options: {
            body?: unknown;
            formData?: FormData;
            query?: Record<string, string | number | boolean | undefined | null>;
            signal?: AbortSignal;
            localHandles?: ReadonlySet<NovelsErrorCode>;
            absolutePath?: boolean;
            /** 页面隐藏时的最后一次推送：让浏览器在页面卸载后继续发完。 */
            keepalive?: boolean;
        } = {},
    ): Promise<ApiResult<T>> {
        const base = options.absolutePath ? path : `${NOVELS_API_PREFIX}${path}`;
        const params = new URLSearchParams();
        if (options.query) {
            for (const [k, v] of Object.entries(options.query)) {
                if (v !== undefined && v !== null && v !== "") params.set(k, String(v));
            }
        }
        const qs = params.toString();
        const url = qs ? `${base}?${qs}` : base;

        const headers = new Headers();
        let body: BodyInit | undefined;
        if (options.formData) {
            body = options.formData;
        } else if (options.body !== undefined) {
            headers.set("Content-Type", "application/json; charset=utf-8");
            body = JSON.stringify(options.body);
        }

        let response: Response;
        try {
            response = await fetchImpl(url, {
                method,
                headers,
                body,
                credentials: "same-origin",
                signal: options.signal,
                keepalive: options.keepalive,
            });
        } catch (err) {
            if (err instanceof DOMException && err.name === "AbortError") {
                return {ok: false, failure: {kind: "aborted"}};
            }
            return {ok: false, failure: {kind: "network"}};
        }

        if (response.status === 204) {
            return {ok: true, value: undefined as T};
        }

        let payload: unknown = null;
        try {
            const ct = response.headers.get("Content-Type") ?? "";
            if (ct.includes("application/json")) {
                payload = await response.json();
            }
        } catch {
            payload = null;
        }

        if (response.ok) {
            if (payload === null) {
                return {ok: false, failure: {kind: "network", status: response.status}};
            }
            return {ok: true, value: payload as T};
        }

        // 后端标准错误体为 NovelsErrorBody：{error: "<错误码>", message?, details?}
        const payloadObj = payload !== null && typeof payload === "object" ? (payload as Record<string, unknown>) : null;
        const rawCode = typeof payloadObj?.error === "string" ? payloadObj.error : undefined;

        if (isKnownErrorCode(rawCode)) {
            const retryAfterSeconds = parseRetryAfter(response.headers.get("Retry-After"));
            const details =
                payloadObj?.details !== null && typeof payloadObj?.details === "object"
                    ? (payloadObj.details as Record<string, unknown>)
                    : undefined;
            const failure: NovelsApiFailure = {
                kind: "code",
                code: rawCode,
                status: response.status,
                retryAfterSeconds,
                details,
            };
            const handledLocally = options.localHandles?.has(rawCode) ?? false;
            if (!handledLocally) {
                if (rawCode === "unauthenticated") hooks.onUnauthenticated?.();
                else if (rawCode === "consent_required") hooks.onConsentRequired?.();
                else if (rawCode === "account_banned") hooks.onAccountBanned?.();
                else if (rawCode === "unavailable") hooks.onUnavailable?.();
            }
            return {ok: false, failure};
        }
        return {ok: false, failure: {kind: "network", status: response.status}};
    }

    return {
        meta: (signal?: AbortSignal) => request<NovelsMetaResponse>("GET", novelsPath.meta(), {signal}),
        me: (options?: RequestOptions) => request<MeResponse>("GET", novelsPath.me(), options),
        logout: () => request<void>("POST", `${NOVELS_AUTH_PREFIX}${NOVELS_AUTH_PATHS.logout}`, {absolutePath: true}),

        listPublicWorks: (
            query: {
                q?: string;
                tag?: string;
                serialStatus?: string;
                aiDisclosure?: string;
                author?: string;
                sort?: "updated" | "newest" | "words";
                cursor?: string;
                limit?: number;
            },
            signal?: AbortSignal,
        ) => request<WorkListResponse>("GET", novelsPath.works(), {query, signal}),

        resolveReadingResume: (body: ReadingResumeRequest, signal?: AbortSignal) =>
            request<ReadingResumeResponse>("POST", novelsPath.worksResume(), {body, signal}),

        getAuthorPage: (username: string, signal?: AbortSignal) => request<AuthorPageResponse>("GET", novelsPath.author(username), {signal}),
        updateAuthorProfile: (body: UpdateAuthorProfileRequest) => request<AuthorProfileResponse>("PATCH", novelsPath.meAuthorProfile(), {body}),
        listBookshelf: (query: {cursor?: string; limit?: number} = {}, signal?: AbortSignal) =>
            request<BookshelfListResponse>("GET", novelsPath.meBookshelf(), {query, signal}),
        getBookshelfState: (workId: string, signal?: AbortSignal) =>
            request<BookshelfStateResponse>("GET", novelsPath.meBookshelfItem(workId), {signal}),
        addToBookshelf: (workId: string) => request<void>("PUT", novelsPath.meBookshelfItem(workId)),
        removeFromBookshelf: (workId: string) => request<void>("DELETE", novelsPath.meBookshelfItem(workId)),
        listMyComments: (query: {cursor?: string; limit?: number} = {}, signal?: AbortSignal) =>
            request<MyCommentListResponse>("GET", novelsPath.meComments(), {query, signal}),
        getMeSummary: (signal?: AbortSignal) => request<MeSummaryResponse>("GET", novelsPath.meSummary(), {signal}),
        getReadingSync: (signal?: AbortSignal) => request<ReadingSyncResponse>("GET", novelsPath.meReadingSync(), {signal}),
        pushReadingPositions: (body: PushReadingPositionsRequest, options: {keepalive?: boolean} = {}) =>
            request<PushReadingPositionsResponse>("PUT", novelsPath.meReadingPositions(), {body, keepalive: options.keepalive}),
        removeReadingPosition: (workId: string) => request<void>("DELETE", novelsPath.meReadingPosition(workId)),
        clearReadingPositions: () => request<void>("DELETE", novelsPath.meReadingPositions()),
        pushReaderPrefs: (body: PushReaderPrefsRequest, options: {keepalive?: boolean} = {}) =>
            request<PushReaderPrefsResponse>("PUT", novelsPath.meReaderPrefs(), {body, keepalive: options.keepalive}),
        getReadingHistory: (query: {cursor?: string; limit?: number} = {}, signal?: AbortSignal) =>
            request<ReadingHistoryResponse>("GET", novelsPath.meReadingHistory(), {query, signal}),

        getWork: (workId: string, signal?: AbortSignal) => request<WorkDetail>("GET", novelsPath.work(workId), {signal}),
        listStudioWorks: (query: {cursor?: string; limit?: number} = {}, signal?: AbortSignal) =>
            request<WorkListResponse>("GET", novelsPath.studioWorks(), {query, signal}),
        createWork: (body: CreateWorkRequest) => request<WorkDetail>("POST", novelsPath.works(), {body}),
        updateWork: (workId: string, body: UpdateWorkRequest) => request<WorkDetail>("PATCH", novelsPath.work(workId), {body}),
        deleteWork: (workId: string) => request<void>("DELETE", novelsPath.work(workId)),

        uploadCover: (workId: string, file: File) => {
            const formData = new FormData();
            formData.append("file", file);
            return request<WorkDetail>("PUT", novelsPath.workCover(workId), {formData});
        },
        deleteCover: (workId: string) => request<void>("DELETE", novelsPath.workCover(workId)),
        rotateUnlistedToken: (workId: string) => request<UnlistedTokenRotateResponse>("POST", novelsPath.workUnlistedRotate(workId)),

        getWorkToc: (workId: string, includeDrafts = false, signal?: AbortSignal) =>
            request<TocResponse>("GET", novelsPath.workToc(workId), {
                query: includeDrafts ? {includeDrafts: "1"} : undefined,
                signal,
            }),
        createVolume: (workId: string, body: CreateVolumeRequest) =>
            request<VolumeMutationResponse>("POST", novelsPath.workVolumes(workId), {body}),
        updateVolume: (volumeId: string, body: UpdateVolumeRequest) =>
            request<VolumeMutationResponse>("PATCH", novelsPath.volume(volumeId), {body}),
        deleteVolume: (volumeId: string, body: DeleteVolumeRequest) =>
            request<TocMutationResponse>("DELETE", novelsPath.volume(volumeId), {body}),
        reorderVolumes: (workId: string, body: ReorderVolumesRequest) =>
            request<TocMutationResponse>("PUT", novelsPath.workVolumesOrder(workId), {body}),

        createChapter: (workId: string, body: CreateChapterRequest) =>
            request<TocChapterItem>("POST", novelsPath.workChapters(workId), {body}),
        deleteChapter: (chapterId: string) => request<void>("DELETE", novelsPath.chapter(chapterId)),
        reorderChapters: (workId: string, body: ReorderChaptersRequest) =>
            request<TocMutationResponse>("PUT", novelsPath.workChaptersOrder(workId), {body}),
        moveChapter: (chapterId: string, body: MoveChapterRequest) =>
            request<TocMutationResponse>("POST", novelsPath.chapterMove(chapterId), {body}),

        getChapterPublished: (chapterId: string, signal?: AbortSignal) =>
            request<PublicChapterResponse>("GET", novelsPath.chapter(chapterId), {signal}),
        getChapterDraft: (chapterId: string, signal?: AbortSignal) =>
            request<ChapterDraftResponse>("GET", novelsPath.chapterDraft(chapterId), {signal}),
        saveChapterDraft: (chapterId: string, body: SaveChapterDraftRequest) =>
            request<ChapterDraftResponse>("PUT", novelsPath.chapterDraft(chapterId), {body}),
        publishChapter: (chapterId: string, body: PublishChapterRequest) =>
            request<PublishChapterResponse>("POST", novelsPath.chapterPublish(chapterId), {body}),
        unpublishChapter: (chapterId: string) =>
            request<UnpublishChapterResponse>("POST", novelsPath.chapterUnpublish(chapterId)),

        listChapterRevisions: (chapterId: string) =>
            request<RevisionListResponse>("GET", novelsPath.chapterRevisions(chapterId)),
        getChapterRevision: (chapterId: string, revisionId: string) =>
            request<RevisionDetail>("GET", novelsPath.chapterRevision(chapterId, revisionId)),
        rollbackChapter: (chapterId: string, revisionId: string, body: RollbackRevisionRequest) =>
            request<PublishChapterResponse>("POST", novelsPath.chapterRollback(chapterId, revisionId), {body}),

        previewImport: (workId: string, files: readonly File[]) => {
            const formData = new FormData();
            for (const f of files) formData.append("files", f);
            return request<ImportPreviewResponse>("POST", novelsPath.workImportsPreview(workId), {formData});
        },
        getImportItemContent: (workId: string, importId: string, itemId: string) =>
            request<ImportItemContentResponse>("GET", novelsPath.workImportItem(workId, importId, itemId)),
        commitImport: (workId: string, importId: string, body: ImportCommitRequest) =>
            request<ImportCommitResponse>("POST", novelsPath.workImportCommit(workId, importId), {body}),
        cancelImport: (workId: string, importId: string) =>
            request<void>("DELETE", novelsPath.workImport(workId, importId)),

        listWorkComments: (workId: string, cursor?: string, signal?: AbortSignal) =>
            request<CommentListResponse>("GET", novelsPath.workComments(workId), {query: {cursor}, signal}),
        postWorkComment: (workId: string, body: CreateWorkOrChapterCommentRequest) =>
            request<CreatedCommentResponse>("POST", novelsPath.workComments(workId), {body}),

        listChapterComments: (chapterId: string, query: {detached?: boolean; cursor?: string} = {}, signal?: AbortSignal) =>
            request<CommentListResponse>("GET", novelsPath.chapterComments(chapterId), {
                query: {detached: query.detached ? "1" : undefined, cursor: query.cursor},
                signal,
            }),
        postChapterComment: (chapterId: string, body: CreateWorkOrChapterCommentRequest) =>
            request<CreatedCommentResponse>("POST", novelsPath.chapterComments(chapterId), {body}),

        getParagraphCounts: (chapterId: string, signal?: AbortSignal) =>
            request<ParagraphCountsResponse>("GET", novelsPath.chapterParagraphCounts(chapterId), {signal}),
        listParagraphComments: (chapterId: string, paragraphKey: string, cursor?: string, signal?: AbortSignal) =>
            request<CommentListResponse>("GET", novelsPath.paragraphComments(chapterId, paragraphKey), {query: {cursor}, signal}),
        postParagraphComment: (chapterId: string, paragraphKey: string, body: CreateParagraphCommentRequest) =>
            request<CreatedCommentResponse>("POST", novelsPath.paragraphComments(chapterId, paragraphKey), {body}),

        listCommentReplies: (commentId: string, cursor?: string) =>
            request<CommentRepliesResponse>("GET", novelsPath.commentReplies(commentId), {query: {cursor}}),
        deleteComment: (commentId: string) => request<void>("DELETE", novelsPath.comment(commentId)),
        pinComment: (commentId: string) => request<void>("POST", novelsPath.commentPin(commentId)),
        unpinComment: (commentId: string) => request<void>("DELETE", novelsPath.commentPin(commentId)),
        hideComment: (commentId: string) => request<void>("POST", novelsPath.commentHide(commentId)),
        unhideComment: (commentId: string) => request<void>("DELETE", novelsPath.commentHide(commentId)),
        listHiddenComments: (workId: string, cursor?: string) =>
            request<HiddenCommentListResponse>("GET", novelsPath.studioWorkHiddenComments(workId), {query: {cursor}}),

        listAdminWorks: (query: {visibility?: string; q?: string; cursor?: string} = {}) =>
            request<AdminWorkListResponse>("GET", novelsPath.adminWorks(), {query}),
        adminRemoveWork: (workId: string, body: AdminRemoveWorkRequest) =>
            request<WorkDetail>("POST", novelsPath.adminWorkRemove(workId), {body}),
        adminRestoreWork: (workId: string, body: AdminRestoreWorkRequest) =>
            request<WorkDetail>("POST", novelsPath.adminWorkRestore(workId), {body}),

        listAdminComments: (query: {workId?: string; status?: "all" | "active" | "removed"; q?: string; cursor?: string} = {}) =>
            request<AdminCommentListResponse>("GET", novelsPath.adminComments(), {query}),
        adminRemoveComment: (commentId: string, body: AdminRemoveCommentRequest) =>
            request<void>("POST", novelsPath.adminCommentRemove(commentId), {body}),
        adminRestoreComment: (commentId: string) => request<void>("POST", novelsPath.adminCommentRestore(commentId)),
        listAdminAuditLogs: (query: {cursor?: string} = {}) =>
            request<AdminAuditLogListResponse>("GET", novelsPath.adminAuditLogs(), {query}),
    };
}
