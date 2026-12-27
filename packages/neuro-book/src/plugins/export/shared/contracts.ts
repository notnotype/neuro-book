/**
 * `nbook.export` 对其它插件与前端公开的合同（docs/specs/export/export.md）：
 * - 开放导出格式贡献点 `export.formats`（`EXPORT_FORMATS_POINT`）与按需激活事件 `onExportFormats:use`；
 * - 打开导出对话框的命令 `nbook.export.book`；
 * - 远程服务 `nbook.export/export`（读取作品书稿目录与当前已注册的动态格式清单）；
 * - 二进制流式下载请求 schema 与端点路径 `/api/nbook.export/download`。
 *
 * 两端共用，不碰 DOM、Bun 与 Node API。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {defineRemoteService} from "@notnotype/nb-runtime/remote";

import {ExportFormatDeclarationSchema} from "./formats";

export {
    defaultExportOptions,
    EXPORT_FORMATS_POINT,
    EXPORT_FORMATS_PREFIX,
    ExportFormatDeclarationSchema,
    ExportFormatOptionSchema,
    ExportOptionConditionSchema,
    formatsPoint,
    isOptionVisible,
    isValidExportMime,
    ON_EXPORT_FORMATS,
    resolveExportOptions,
    sanitizeExportFileName,
    sanitizePathSegment,
    validateExportFormatContribution,
} from "./formats";
export type {
    ExportArtifact,
    ExportBookMetadata,
    ExportChapterData,
    ExportContentBlock,
    ExportCoverAsset,
    ExportFormatDeclaration,
    ExportFormatImplementation,
    ExportFormatOption,
    ExportGenerateContext,
    ExportInlineSpan,
    ExportOptionCondition,
    ExportOptionProblem,
    ExportOptionValues,
    ExportVolumeGroup,
} from "./formats";

/** 打开导出对话框的命令（支持可选 `{projectId, chapterId}`，省略时作用于当前窗口作品或在书架弹出选书）。 */
export const EXPORT_BOOK_COMMAND = "nbook.export.book";

/** 服务端 HTTP 流式下载端点。 */
export const EXPORT_DOWNLOAD_PATH = "/api/nbook.export/download";

/** 作者署名输入上限。 */
export const EXPORT_AUTHOR_MAX_LENGTH = 80;

const Nullable = <T extends Parameters<typeof Type.Union>[0][number]>(schema: T) => Type.Union([schema, Type.Null()]);
const Detail = Type.Object({detail: Type.String()}, {additionalProperties: false});

export const ExportFormatInfoSchema = Type.Object({
    id: Type.String({minLength: 1}),
    ...ExportFormatDeclarationSchema.properties,
}, {additionalProperties: false});

export type ExportFormatInfo = Static<typeof ExportFormatInfoSchema>;

export const ExportChapterOutlineItemSchema = Type.Object({
    id: Type.String({minLength: 1}),
    /** 全书章节从 1 起的序号。 */
    bookIndex: Type.Integer({minimum: 1}),
    title: Type.String(),
    words: Type.Integer({minimum: 0}),
    /** 磁盘上是否已有该章的 `.md` 文件（空章可能只在 binder.xml 登记而尚无文件）。 */
    hasFile: Type.Boolean(),
}, {additionalProperties: false});

export type ExportChapterOutlineItem = Static<typeof ExportChapterOutlineItemSchema>;

export const ExportVolumeOutlineSchema = Type.Object({
    /** 稳定分组键（供界面折叠与按卷勾选，如 `vol:0` 或 `root:0`）。 */
    key: Type.String({minLength: 1}),
    /** 卷标题；顶层未分卷的章节组为 `null`。 */
    title: Nullable(Type.String()),
    chapters: Type.Array(ExportChapterOutlineItemSchema),
}, {additionalProperties: false});

export type ExportVolumeOutline = Static<typeof ExportVolumeOutlineSchema>;

export const ExportBookSummarySchema = Type.Object({
    id: Type.String({minLength: 1}),
    name: Type.String({minLength: 1}),
    title: Type.String({minLength: 1}),
    description: Type.String(),
    color: Nullable(Type.String()),
    hasCover: Type.Boolean(),
    totalChapters: Type.Integer({minimum: 0}),
    totalWords: Type.Integer({minimum: 0}),
}, {additionalProperties: false});

export type ExportBookSummary = Static<typeof ExportBookSummarySchema>;

export const ExportPrepareOutputSchema = Type.Object({
    book: ExportBookSummarySchema,
    volumes: Type.Array(ExportVolumeOutlineSchema),
    formats: Type.Array(ExportFormatInfoSchema),
}, {additionalProperties: false});

export type ExportPrepareOutput = Static<typeof ExportPrepareOutputSchema>;

export const ExportLocaleSchema = Type.Union([Type.Literal("zh-CN"), Type.Literal("en-US")]);
export type ExportLocale = Static<typeof ExportLocaleSchema>;

export const ExportDownloadRequestSchema = Type.Object({
    projectId: Type.String({minLength: 1}),
    formatId: Type.String({minLength: 1}),
    /** 选定要导出的章节 id 集合；服务端仍按真实 `binder.xml` 顺序排列输出，不信任前端传入顺序。 */
    chapterIds: Type.Array(Type.String({minLength: 1}), {minItems: 1, maxItems: 10_000}),
    author: Type.Optional(Type.String({maxLength: EXPORT_AUTHOR_MAX_LENGTH})),
    locale: Type.Optional(ExportLocaleSchema),
    options: Type.Optional(Type.Record(Type.String(), Type.Union([Type.String(), Type.Boolean()]))),
}, {additionalProperties: false});

export type ExportDownloadRequest = Static<typeof ExportDownloadRequestSchema>;

export const EXPORT_ERROR_CODES = [
    "unknown-project",
    "registry-invalid",
    "identity-invalid",
    "binder-invalid",
    "unknown-format",
    "invalid-options",
    "empty-selection",
    "private-note-leak",
    "format-failed",
] as const;

export type ExportErrorCode = typeof EXPORT_ERROR_CODES[number];

export const exportRemoteContract = defineRemoteService({
    id: "nbook.export/export",
    version: 1,
    provider: "server",
    callers: ["browser", "tui"],
    methods: {
        prepare: {
            input: Type.Object({
                projectId: Type.String({minLength: 1}),
                locale: Type.Optional(ExportLocaleSchema),
            }, {additionalProperties: false}),
            output: ExportPrepareOutputSchema,
            effect: "read",
            errors: {
                "unknown-project": Detail,
                "registry-invalid": Detail,
                "identity-invalid": Detail,
                "binder-invalid": Detail,
            },
        },
    },
});
