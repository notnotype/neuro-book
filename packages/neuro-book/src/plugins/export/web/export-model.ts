/**
 * 导出对话框的页面控制器（docs/specs/export/export.md 输出 8 到 11 与“状态与转换”）：
 * - 统一管理导出对话框开关、`prepare` 远程读取、活动编辑器未保存章节先行落盘、下载流请求与客户端偏好记忆；
 * - 不直接依赖 DOM，所有输入输出均通过响应式状态交给 `ExportDialog.vue` 呈现。
 */

import type {RemoteClient} from "@notnotype/nb-runtime/remote";
import type {TextParams} from "@notnotype/nb-ui/text";
import type {TextPort} from "@notnotype/nb-ui/text-port";
import {computed, ref, shallowRef} from "@vue/reactivity";
import type {ComputedRef, Ref, ShallowRef} from "@vue/reactivity";

import {BINDER_DIR} from "nbook/plugins/canon/shared/contracts";
import type {DocumentCoordinator} from "nbook/plugins/editor/shared/contracts";
import {formatResource} from "nbook/plugins/files/shared/contracts";

import {EXPORT_ERROR_CODES, exportRemoteContract} from "../shared/contracts";
import type {
    ExportBookSummary,
    ExportErrorCode,
    ExportFormatInfo,
    ExportLocale,
    ExportOptionValues,
    ExportVolumeOutline,
} from "../shared/contracts";
import {exportText} from "../shared/text";
import type {ExportTextKey} from "../shared/text";
import {formatExportBytes} from "./download";
import type {ExportDownloadTransport, ExportFileSaver} from "./download";
import type {ExportPreferences} from "./preferences";

export type ExportScope = "all" | "selected" | "current";

export interface ExportCompletedSummary {
    readonly fileName: string;
    readonly sizeText: string;
}

export interface ExportSubmitPayload {
    readonly formatId: string;
    readonly format: ExportFormatInfo;
    readonly chapterIds: ReadonlyArray<string>;
    readonly author: string;
    readonly options: ExportOptionValues;
}

export interface ExportPreferencesPort {
    readonly formatId: Readonly<Ref<string>>;
    readonly author: Readonly<Ref<string>>;
    remember(patch: Partial<ExportPreferences>): void;
}

export interface ExportControllerHost {
    readonly remote: RemoteClient<typeof exportRemoteContract>;
    readonly download: ExportDownloadTransport;
    readonly saveFile: ExportFileSaver;
    readonly text: TextPort;
    readonly preferences: ExportPreferencesPort;
    /** 本窗口绑定的作品 id；书架页等未绑定窗口为 `null`。 */
    readonly boundProjectId: string | null;
    /** 本窗口绑定的作品编辑器协调服务；导出本窗口作品前结算未保存章节。 */
    readonly documents: DocumentCoordinator | null;
    /** 读取此刻编辑器正在编辑的活页夹章节 id（没有为 `null`）。 */
    readonly activeChapterId: () => string | null;
    readonly report: (event: string, message: string) => void;
}

export interface ExportController {
    readonly open: Readonly<Ref<boolean>>;
    /** 每次调用 `openFor` 递增的会话序号，供对话框在已打开态切换作品或章节时完整复位勾选状态。 */
    readonly openSeq: Readonly<Ref<number>>;
    readonly phase: Readonly<Ref<"loading" | "error" | "ready">>;
    readonly error: Readonly<Ref<string>>;
    readonly book: Readonly<ShallowRef<ExportBookSummary | null>>;
    readonly volumes: Readonly<ShallowRef<ReadonlyArray<ExportVolumeOutline>>>;
    readonly formats: Readonly<ShallowRef<ReadonlyArray<ExportFormatInfo>>>;
    readonly currentChapterId: Readonly<Ref<string | null>>;
    readonly initialScope: Readonly<Ref<ExportScope>>;
    readonly initialFormatId: ComputedRef<string>;
    readonly initialAuthor: ComputedRef<string>;
    readonly busy: Readonly<Ref<boolean>>;
    readonly progressBytes: Readonly<Ref<number | null>>;
    readonly status: Readonly<Ref<string>>;
    readonly completed: Readonly<ShallowRef<ExportCompletedSummary | null>>;
    /** 打开指定作品的导出对话框；提供 `chapterId` 时初始范围切到“当前章节”。 */
    openFor(target: {readonly projectId: string; readonly chapterId?: string | null}): Promise<void>;
    retry(): Promise<void>;
    submit(payload: ExportSubmitPayload): Promise<void>;
    rememberPreferences(patch: Partial<ExportPreferences>): void;
    close(): void;
    dispose(): void;
}

const KNOWN_ERROR_SET: ReadonlySet<string> = new Set<string>([...EXPORT_ERROR_CODES, "network", "save-blocked"]);

export function exportLocaleOf(rawLocale: string): ExportLocale {
    return rawLocale.toLowerCase().startsWith("en") ? "en-US" : "zh-CN";
}

export function exportErrorMessage(text: TextPort, code: string): string {
    const key = (KNOWN_ERROR_SET.has(code) ? `errors.${code}` : "errors.format-failed") as ExportTextKey;
    return text.t(exportText(key));
}

export function createExportController(host: ExportControllerHost): ExportController {
    const open = ref(false);
    const openSeq = ref(0);
    const phase = ref<"loading" | "error" | "ready">("loading");
    const error = ref("");
    const book = shallowRef<ExportBookSummary | null>(null);
    const volumes = shallowRef<ReadonlyArray<ExportVolumeOutline>>([]);
    const formats = shallowRef<ReadonlyArray<ExportFormatInfo>>([]);
    const currentChapterId = ref<string | null>(null);
    const initialScope = ref<ExportScope>("all");
    const busy = ref(false);
    const progressBytes = ref<number | null>(null);
    const status = ref("");
    const completed = shallowRef<ExportCompletedSummary | null>(null);

    let targetProjectId: string | null = null;
    let sequence = 0;
    let disposed = false;

    const t = (key: ExportTextKey, params?: TextParams): string => host.text.t(exportText(key, params));

    /** 若导出的是当前窗口打开的作品，先把活页夹下未保存的正文落盘（Spec 输出 9）。 */
    async function settleBoundManuscript(projectId: string): Promise<{readonly ok: true} | {readonly ok: false; readonly message: string}> {
        if (host.boundProjectId !== projectId || host.documents === null) return {ok: true};
        const binderRoot = formatResource({scheme: "project", path: BINDER_DIR});
        const affected = host.documents.affected([binderRoot]);
        if (affected.length === 0) return {ok: true};
        const results = await host.documents.save([binderRoot]);
        const failed = results.find((item) => !item.ok);
        if (failed !== undefined) {
            return {ok: false, message: exportErrorMessage(host.text, "save-blocked")};
        }
        return {ok: true};
    }

    async function loadOutline(projectId: string, requestedChapterId: string | null, preferredScope: ExportScope): Promise<void> {
        sequence += 1;
        const token = sequence;
        phase.value = "loading";
        error.value = "";
        status.value = "";
        completed.value = null;

        const settled = await settleBoundManuscript(projectId);
        if (disposed || !open.value || token !== sequence) return;
        if (!settled.ok) {
            phase.value = "error";
            error.value = settled.message;
            return;
        }

        const locale = exportLocaleOf(host.text.locale.value);
        const prepared = await host.remote.prepare({projectId, locale});
        if (disposed || !open.value || token !== sequence) return;

        if (!prepared.ok) {
            const code = prepared.code as ExportErrorCode | string;
            host.report("export.prepare-failed", `Preparing book export failed (${code})`);
            phase.value = "error";
            error.value = t("errors.prepareFailed", {reason: exportErrorMessage(host.text, code)});
            return;
        }

        const allChapterIds = new Set(prepared.value.volumes.flatMap((volume) => volume.chapters.map((chapter) => chapter.id)));
        const validCurrent = requestedChapterId !== null && allChapterIds.has(requestedChapterId) ? requestedChapterId : null;
        book.value = prepared.value.book;
        volumes.value = prepared.value.volumes;
        formats.value = prepared.value.formats;
        currentChapterId.value = validCurrent;
        initialScope.value = preferredScope === "current" && validCurrent !== null ? "current" : "all";
        phase.value = "ready";
    }

    return {
        open,
        openSeq,
        phase,
        error,
        book,
        volumes,
        formats,
        currentChapterId,
        initialScope,
        initialFormatId: computed(() => host.preferences.formatId.value),
        initialAuthor: computed(() => host.preferences.author.value),
        busy,
        progressBytes,
        status,
        completed,
        openFor: async ({projectId, chapterId}) => {
            if (disposed || busy.value) return;
            targetProjectId = projectId;
            openSeq.value += 1;
            const detectedChapter = chapterId !== undefined ? chapterId : (host.boundProjectId === projectId ? host.activeChapterId() : null);
            const preferredScope: ExportScope = chapterId !== undefined && chapterId !== null ? "current" : "all";
            book.value = null;
            volumes.value = [];
            formats.value = [];
            currentChapterId.value = detectedChapter;
            initialScope.value = preferredScope;
            open.value = true;
            await loadOutline(projectId, detectedChapter, preferredScope);
        },
        retry: async () => {
            if (disposed || busy.value || targetProjectId === null) return;
            await loadOutline(targetProjectId, currentChapterId.value, initialScope.value);
        },
        submit: async (payload) => {
            if (disposed || busy.value || targetProjectId === null) return;
            busy.value = true;
            progressBytes.value = null;
            status.value = "";
            completed.value = null;

            const projectId = targetProjectId;
            host.preferences.remember({
                formatId: payload.formatId,
                ...(payload.author.trim() === "" ? {} : {author: payload.author.trim()}),
            });

            try {
                const settled = await settleBoundManuscript(projectId);
                if (!settled.ok) {
                    status.value = settled.message;
                    return;
                }

                const locale = exportLocaleOf(host.text.locale.value);
                const outcome = await host.download(
                    {
                        projectId,
                        formatId: payload.formatId,
                        chapterIds: [...payload.chapterIds],
                        ...(payload.author.trim() === "" ? {} : {author: payload.author.trim()}),
                        locale,
                        options: payload.options,
                    },
                    {
                        onProgress: (loaded) => {
                            if (!disposed) progressBytes.value = loaded;
                        },
                    },
                );

                if (disposed || !open.value) return;

                if (!outcome.ok) {
                    host.report("export.download-failed", `Book export download failed (${outcome.code}): ${outcome.detail}`);
                    status.value = t("errors.exportFailed", {reason: exportErrorMessage(host.text, outcome.code)});
                    if (outcome.code === "unknown-format") {
                        const refreshed = await host.remote.prepare({projectId, locale});
                        if (!disposed && open.value && refreshed.ok) {
                            formats.value = refreshed.value.formats;
                        }
                    }
                    return;
                }

                host.saveFile(outcome);
                completed.value = {
                    fileName: outcome.fileName,
                    sizeText: formatExportBytes(outcome.bytes.byteLength),
                };
            } finally {
                busy.value = false;
                progressBytes.value = null;
            }
        },
        rememberPreferences: (patch) => {
            host.preferences.remember(patch);
        },
        close: () => {
            if (busy.value) return;
            sequence += 1;
            open.value = false;
            status.value = "";
            completed.value = null;
        },
        dispose: () => {
            disposed = true;
            sequence += 1;
            open.value = false;
        },
    };
}
