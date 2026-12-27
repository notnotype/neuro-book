/**
 * 开放导出格式贡献点 `export.formats` 的声明 schema、单条校验与选项解析（docs/specs/export/export.md 输入与输出 1、4）。
 *
 * 两端共用，不引用 DOM、Node 或 Bun API：
 * - 浏览器端用 `ExportFormatDeclaration` 与 `isOptionVisible` 动态渲染导出对话框的格式选择器与选项表单；
 * - 服务端在登记时按 `validateExportFormatContribution` 校验声明，在执行导出前按 `resolveExportOptions` 校验并补齐默认选项。
 */

import {Type} from "typebox";
import type {Static} from "typebox";
import {Value} from "typebox/value";

import type {ContributionDescriptor, ContributionPointDefinition} from "@notnotype/nb-runtime/plugins";

import {LocalizedTextSchema} from "nbook/shared/localized-text";

export const EXPORT_FORMATS_POINT = "export.formats";
export const EXPORT_FORMATS_PREFIX = "onExportFormats";
export const ON_EXPORT_FORMATS = `${EXPORT_FORMATS_PREFIX}:use`;

const OptionKeySchema = Type.String({minLength: 1, maxLength: 64, pattern: "^[a-zA-Z][a-zA-Z0-9_-]*$"});

export const ExportOptionConditionSchema = Type.Object({
    key: OptionKeySchema,
    equals: Type.Union([Type.String(), Type.Boolean()]),
}, {additionalProperties: false});

export type ExportOptionCondition = Static<typeof ExportOptionConditionSchema>;

export const ExportFormatOptionSchema = Type.Union([
    Type.Object({
        key: OptionKeySchema,
        kind: Type.Literal("boolean"),
        title: LocalizedTextSchema,
        default: Type.Boolean(),
        requires: Type.Optional(Type.Literal("cover")),
        when: Type.Optional(ExportOptionConditionSchema),
    }, {additionalProperties: false}),
    Type.Object({
        key: OptionKeySchema,
        kind: Type.Literal("choice"),
        title: LocalizedTextSchema,
        choices: Type.Array(
            Type.Object({
                value: Type.String({minLength: 1, maxLength: 64}),
                title: LocalizedTextSchema,
            }, {additionalProperties: false}),
            {minItems: 1, maxItems: 16},
        ),
        default: Type.String({minLength: 1, maxLength: 64}),
        when: Type.Optional(ExportOptionConditionSchema),
    }, {additionalProperties: false}),
    Type.Object({
        key: OptionKeySchema,
        kind: Type.Literal("text"),
        title: LocalizedTextSchema,
        placeholder: Type.Optional(LocalizedTextSchema),
        maxLength: Type.Optional(Type.Integer({minimum: 1, maximum: 500})),
        default: Type.String({maxLength: 500}),
        when: Type.Optional(ExportOptionConditionSchema),
    }, {additionalProperties: false}),
]);

export type ExportFormatOption = Static<typeof ExportFormatOptionSchema>;
export type ExportOptionValues = Readonly<Record<string, string | boolean>>;

export const EXPORT_MIME_PATTERN = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*(?:;\s*[a-zA-Z0-9_-]+=[a-zA-Z0-9._-]+)*$/u;

export function isValidExportMime(mime: string): boolean {
    return mime.length >= 3 && mime.length <= 128 && EXPORT_MIME_PATTERN.test(mime);
}

export const ExportFormatDeclarationSchema = Type.Object({
    title: LocalizedTextSchema,
    summary: LocalizedTextSchema,
    extension: Type.String({minLength: 1, maxLength: 32, pattern: "^[a-z0-9]+(?:\\.[a-z0-9]+)*$"}),
    mime: Type.String({minLength: 3, maxLength: 128, pattern: EXPORT_MIME_PATTERN.source}),
    icon: Type.Optional(Type.String({minLength: 1, maxLength: 64, pattern: "^i-lucide-[a-z0-9-]+$"})),
    order: Type.Optional(Type.Integer({minimum: -1_000_000, maximum: 1_000_000})),
    options: Type.Optional(Type.Array(ExportFormatOptionSchema, {maxItems: 16})),
}, {additionalProperties: false});

export type ExportFormatDeclaration = Static<typeof ExportFormatDeclarationSchema>;

const FORMAT_ID_PATTERN = /^[a-z0-9][a-z0-9-]*(?:\.[a-z0-9][a-z0-9-]*)+$/u;

export function validateExportFormatContribution(descriptor: ContributionDescriptor): string | null {
    if (descriptor.location !== "server") {
        return `${EXPORT_FORMATS_POINT} only accepts contributions from server entries`;
    }
    if (!FORMAT_ID_PATTERN.test(descriptor.id) || descriptor.id.length > 128) {
        return `Export format id must be dot-separated lowercase segments (at most 128 chars): ${descriptor.id}`;
    }
    if (!Value.Check(ExportFormatDeclarationSchema, descriptor.declaration)) {
        const first = [...Value.Errors(ExportFormatDeclarationSchema, descriptor.declaration)][0];
        return `Export format ${descriptor.id} has an invalid declaration: ${first === undefined ? "" : `${first.instancePath === "" ? "/" : first.instancePath}: ${first.message}`}`;
    }
    const declaration = descriptor.declaration as ExportFormatDeclaration;
    const options = declaration.options ?? [];
    const byKey = new Map<string, ExportFormatOption>();
    for (const option of options) {
        if (byKey.has(option.key)) {
            return `Export format ${descriptor.id} declares duplicate option key: ${option.key}`;
        }
        if (option.kind === "choice") {
            const values = new Set<string>();
            for (const choice of option.choices) {
                if (values.has(choice.value)) {
                    return `Export format ${descriptor.id} option ${option.key} has duplicate choice value: ${choice.value}`;
                }
                values.add(choice.value);
            }
            if (!values.has(option.default)) {
                return `Export format ${descriptor.id} option ${option.key} default "${option.default}" is not in choices`;
            }
        }
        if (option.kind === "text" && option.maxLength !== undefined && Array.from(option.default).length > option.maxLength) {
            return `Export format ${descriptor.id} option ${option.key} default exceeds maxLength`;
        }
        byKey.set(option.key, option);
    }
    for (const option of options) {
        if (option.when !== undefined) {
            if (option.when.key === option.key) {
                return `Export format ${descriptor.id} option ${option.key} cannot depend on itself in when`;
            }
            if (!byKey.has(option.when.key)) {
                return `Export format ${descriptor.id} option ${option.key} references unknown option "${option.when.key}" in when`;
            }
        }
    }
    return null;
}

export const formatsPoint: ContributionPointDefinition<ExportFormatDeclaration> = {
    id: EXPORT_FORMATS_POINT,
    implementation: "required",
    idPrefix: "plugin",
    schema: ExportFormatDeclarationSchema,
    validate: validateExportFormatContribution,
};

export interface ExportOptionProblem {
    readonly key: string;
    readonly reason: "unknown-option" | "invalid-value";
}

/** 根据格式声明得出初始默认选项表。 */
export function defaultExportOptions(options: ReadonlyArray<ExportFormatOption> | undefined): Record<string, string | boolean> {
    const out: Record<string, string | boolean> = {};
    for (const option of options ?? []) {
        out[option.key] = option.default;
    }
    return out;
}

/** 判断一条声明式选项在当前选项取值下是否可见（满足 `when` 条件，或未声明 `when`）。 */
export function isOptionVisible(option: ExportFormatOption, values: ExportOptionValues): boolean {
    if (option.when === undefined) return true;
    return values[option.when.key] === option.when.equals;
}

/** 校验用户传入的选项并补齐默认值；遇到未知键或类型/候选不匹配时逐项返回原因。 */
export function resolveExportOptions(
    declaration: ExportFormatDeclaration,
    given: Readonly<Record<string, unknown>> | undefined,
): {readonly ok: true; readonly values: ExportOptionValues} | {readonly ok: false; readonly problems: readonly ExportOptionProblem[]} {
    const options = declaration.options ?? [];
    const byKey = new Map(options.map((option) => [option.key, option]));
    const values = defaultExportOptions(options);
    const problems: ExportOptionProblem[] = [];

    for (const [key, value] of Object.entries(given ?? {})) {
        const option = byKey.get(key);
        if (option === undefined) {
            problems.push({key, reason: "unknown-option"});
            continue;
        }
        let valid = false;
        if (option.kind === "boolean") {
            valid = typeof value === "boolean";
        } else if (option.kind === "choice") {
            valid = typeof value === "string" && option.choices.some((choice) => choice.value === value);
        } else {
            valid = typeof value === "string" && (option.maxLength === undefined || Array.from(value).length <= option.maxLength);
        }
        if (!valid) {
            problems.push({key, reason: "invalid-value"});
        } else {
            values[key] = value as string | boolean;
        }
    }

    return problems.length > 0 ? {ok: false, problems} : {ok: true, values};
}

const UNSAFE_FILENAME_CHARS = /[\\/:*?"<>|\u0000-\u001f\u007f]+/gu;

/**
 * 净化输出文件名或归档内的单段目录/文件名：去除路径分隔符、控制字符、Windows 保留非法字符与首尾点/空白，
 * 避免路径穿越或操作系统保存失败。
 */
export function sanitizePathSegment(raw: string, fallback = "untitled"): string {
    const cleaned = raw
        .replace(UNSAFE_FILENAME_CHARS, " ")
        .replace(/(?:^|\s)\.+?(?=\s|$)/gu, " ")
        .replace(/\.{2,}/gu, ".")
        .replace(/\s+/gu, " ")
        .trim()
        .replace(/^\.+|\.+$/gu, "")
        .trim();
    if (cleaned === "") return fallback;
    return Array.from(cleaned).slice(0, 80).join("");
}

/** 净化最终下载文件名并确保携带扩展名；主名为空或仅剩点/非法字符时按 Spec 回退为 `book.<ext>`。 */
export function sanitizeExportFileName(rawFileName: string, fallbackExtension: string): string {
    const ext = fallbackExtension.replace(/^\.+/u, "").trim() || "bin";
    const trimmed = rawFileName.trim();
    const dot = trimmed.lastIndexOf(".");
    const rawStem = dot >= 0 ? trimmed.slice(0, dot) : trimmed;
    const rawExt = dot >= 0 ? trimmed.slice(dot + 1).toLowerCase() : "";
    const safeExt = rawExt !== "" && /^[a-z0-9]+(?:\.[a-z0-9]+)*$/u.test(rawExt) ? rawExt : ext;
    const safeStem = sanitizePathSegment(rawStem, "book");
    return `${safeStem}.${safeExt}`;
}

/* ---------- 服务端生成器的结构化书稿数据与公开类型 ---------- */

export type ExportInlineSpan =
    | {readonly kind: "text"; readonly text: string}
    | {readonly kind: "strong"; readonly children: readonly ExportInlineSpan[]}
    | {readonly kind: "em"; readonly children: readonly ExportInlineSpan[]}
    | {readonly kind: "del"; readonly children: readonly ExportInlineSpan[]}
    | {readonly kind: "code"; readonly text: string}
    | {readonly kind: "br"}
    | {readonly kind: "ruby"; readonly base: readonly ExportInlineSpan[]; readonly ruby: string}
    | {readonly kind: "mark"; readonly color: string | null; readonly children: readonly ExportInlineSpan[]}
    | {readonly kind: "color"; readonly color: string; readonly children: readonly ExportInlineSpan[]}
    | {readonly kind: "sup"; readonly children: readonly ExportInlineSpan[]}
    | {readonly kind: "sub"; readonly children: readonly ExportInlineSpan[]}
    | {readonly kind: "link"; readonly href: string | null; readonly children: readonly ExportInlineSpan[]}
    | {readonly kind: "image"; readonly alt: string};

export type ExportContentBlock =
    | {readonly kind: "paragraph"; readonly inlines: readonly ExportInlineSpan[]; readonly text: string}
    | {readonly kind: "heading"; readonly level: 1 | 2 | 3 | 4 | 5 | 6; readonly inlines: readonly ExportInlineSpan[]; readonly text: string}
    | {readonly kind: "blockquote"; readonly blocks: readonly ExportContentBlock[]}
    | {readonly kind: "callout"; readonly calloutType: string; readonly title: string; readonly blocks: readonly ExportContentBlock[]}
    | {readonly kind: "list"; readonly ordered: boolean; readonly items: ReadonlyArray<readonly ExportContentBlock[]>}
    | {readonly kind: "code"; readonly lang: string | null; readonly code: string}
    | {readonly kind: "table"; readonly header: ReadonlyArray<readonly ExportInlineSpan[]>; readonly rows: ReadonlyArray<ReadonlyArray<readonly ExportInlineSpan[]>>}
    | {readonly kind: "hr"}
    | {readonly kind: "align"; readonly align: "left" | "center" | "right" | "justify"; readonly blocks: readonly ExportContentBlock[]}
    | {readonly kind: "bilingual"; readonly translation: string; readonly blocks: readonly ExportContentBlock[]};

export interface ExportCoverAsset {
    readonly fileName: string;
    readonly mediaType: "image/png" | "image/jpeg" | "image/webp";
    readonly extension: "png" | "jpg" | "webp";
    readonly bytes: Uint8Array;
}

export interface ExportBookMetadata {
    readonly id: string;
    readonly title: string;
    readonly author: string;
    readonly description: string;
    readonly color: string | null;
    readonly cover: ExportCoverAsset | null;
    readonly locale: "zh-CN" | "en-US";
    /** ISO 8601 UTC 时间戳，由宿主时钟注入，测试中固定时钟即可产出确定性归档字节。 */
    readonly exportedAt: string;
}

export interface ExportChapterData {
    readonly id: string;
    /** 本次导出序列中的序号（从 1 起）。 */
    readonly index: number;
    /** 在全书目录中的序号（从 1 起）。 */
    readonly bookIndex: number;
    readonly title: string;
    /** 所属卷路径（从顶层卷到内层分组；顶层未分卷章为空数组）。 */
    readonly volumePath: readonly string[];
    /** 净化后的标准 Markdown 正文（不含 BOM、frontmatter、HTML 注释及任何批注属性）。 */
    readonly markdown: string;
    /** 净化后的纯文本段落列表。 */
    readonly paragraphs: readonly string[];
    /** 净化后的结构化块列表（供 EPUB XHTML / DOCX / HTML 等富格式直接渲染）。 */
    readonly blocks: readonly ExportContentBlock[];
    readonly words: number;
}

export interface ExportVolumeGroup {
    /** 分卷标题（嵌套分组以 ` / ` 连接）；顶层无卷章节组为 `null`。 */
    readonly title: string | null;
    readonly chapters: readonly ExportChapterData[];
}

export interface ExportGenerateContext {
    readonly book: ExportBookMetadata;
    readonly chapters: readonly ExportChapterData[];
    readonly volumes: readonly ExportVolumeGroup[];
    readonly options: ExportOptionValues;
    readonly signal: AbortSignal;
}

export interface ExportArtifact {
    readonly fileName: string;
    readonly mime: string;
    readonly bytes: Uint8Array;
}

export interface ExportFormatImplementation {
    generate(context: ExportGenerateContext): Promise<ExportArtifact> | ExportArtifact;
}
