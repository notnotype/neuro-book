/**
 * `ExportDialog` 纯派生工具：
 * - 将 `export.formats` 声明的格式名称与扩展名解析为紧凑双行格式瓷砖标签；
 * - 判定二选一 `choice` 选项是否适合渲染为行内两段滑纸分段控件，并生成精炼分段文字（保留完整文案作悬停与读屏标题）；
 * - 按当前选中格式、章节范围、作者署名与可见选项实时推导成书试样状态、预期输出文件名、确定性估算体积与装帧特征摘要。
 */

import type {TextParams} from "@notnotype/nb-ui/text";

import {sanitizeExportFileName, sanitizePathSegment} from "../../shared/contracts";
import type {
    ExportBookSummary,
    ExportChapterOutlineItem,
    ExportFormatInfo,
    ExportFormatOption,
    ExportOptionValues,
    ExportVolumeOutline,
} from "../../shared/contracts";
import type {ExportTextKey} from "../../shared/text";
import {formatExportBytes} from "../download";

export interface FormatTileDisplay {
    readonly name: string;
    readonly sub: string;
}

export interface CompactSegmentItem {
    readonly value: string;
    readonly label: string;
    readonly title: string;
}

export interface ExportSpecimenModel {
    readonly kind: "epub" | "folio";
    readonly isArchiveBundle: boolean;
    readonly outputExtension: string;
    readonly predictedFileName: string;
    readonly folioSheetName: string;
    readonly folioBadge: string;
    readonly estimatedSizeText: string;
    readonly traitsText: string;
    readonly showClothCover: boolean;
    readonly showTitlePage: boolean;
    readonly showVolumeTabs: boolean;
    readonly volumeTabLabels: ReadonlyArray<string>;
    readonly hasProseIndent: boolean;
    readonly showYamlHeader: boolean;
    readonly showTocPreview: boolean;
    readonly showTxtHeadings: boolean;
    readonly isMonospaceBody: boolean;
    readonly leadChapterTitle: string;
    readonly leadVolumeTitle: string | null;
}

type TranslateFn = (key: ExportTextKey, params?: TextParams) => string;

const ZH_VOLUME_NUMERALS = ["一", "二", "三"] as const;
const EN_VOLUME_NUMERALS = ["I", "II", "III"] as const;

function visualUnits(value: string): number {
    let total = 0;
    for (const ch of value) {
        const code = ch.codePointAt(0) ?? 0;
        total += code > 0x7f ? 2 : 1;
    }
    return total;
}

/**
 * 将任意 `export.formats` 声明的本地化 `title` 与 `extension` 拆分为瓷砖主名与副行（含 `.ext`），
 * 不硬编码具体格式 id，使内置三格式与第 4–6 种扩展插件格式均呈现统一的浅槽双行层次。
 */
export function splitFormatTileLabel(rawTitle: string, extension: string): FormatTileDisplay {
    const trimmed = rawTitle.trim();
    const ext = `.${extension}`;
    if (trimmed === "") return {name: extension.toUpperCase(), sub: ext};

    const parenMatch = /^(.+?)\s*[（(]([^）)]+)[）)]$/u.exec(trimmed);
    if (parenMatch !== null) {
        const outer = parenMatch[1]!.trim();
        const inner = parenMatch[2]!.trim();
        if (/^[A-Z0-9+#.-]{2,8}$/u.test(inner)) {
            return {name: inner, sub: `${outer} · ${ext}`};
        }
        return {name: outer, sub: `${inner} · ${ext}`};
    }

    const prefixMatch = /^([A-Za-z][A-Za-z0-9+#.-]{1,11}(?:\s+\d+(?:\.\d+)?)?)\s+(.+)$/u.exec(trimmed);
    if (prefixMatch !== null) {
        const code = prefixMatch[1]!.trim().replace(/^EPUB\s+3$/iu, "EPUB");
        const rest = prefixMatch[2]!.trim();
        return {name: code, sub: `${rest} · ${ext}`};
    }

    return {name: trimmed, sub: ext};
}

/**
 * 为行内二段滑纸控件提炼紧凑标签：
 * - 括号内以 `.ext` 开头时保留简洁扩展名（如 `单文件合并（.md）` -> `单文件合并 (.md)`）；
 * - 括号内为冗长举例说明时收进悬停 `title`，主标签只保留括号前核心短语。
 */
export function compactChoiceSegmentLabel(fullLabel: string): string {
    const trimmed = fullLabel.trim();
    const extParen = /^(.+?)\s*[（(](\.[a-z0-9]+)(?:[，,;；\s][^）)]*)?[）)]$/iu.exec(trimmed);
    if (extParen !== null) {
        const ext = extParen[2]!.toLowerCase();
        const phrase = extParen[1]!
            .trim()
            .replace(/^整本合并单文件$/u, "单文件")
            .replace(/^单文件合并$/u, "单文件")
            .replace(/^按卷章目录打包$/u, "分章目录包")
            .replace(/^按卷章拆分打包$/u, "分章包")
            .replace(/^Single merged file$/iu, "Single")
            .replace(/^Split by volume & chapter$/iu, "Split")
            .replace(/^Split volume\/chapter (?:folders|archive)$/iu, "Split")
            .replace(/^Folder archive$/iu, "Archive");
        return `${phrase} (${ext})`;
    }
    const genericParen = /^(.+?)\s*[（(][^）)]+[）)]$/u.exec(trimmed);
    if (genericParen !== null) {
        return genericParen[1]!.trim();
    }
    return trimmed;
}

/**
 * 二选一 `choice` 选项若两段精炼文字都在 24 个视觉半角单位（约 12 个汉字）以内，
 * 直接渲染为紧凑两段 `SegmentedControl`，避免为二元切换弹出整行下拉菜单。
 */
export function twoChoiceSegments(
    option: Extract<ExportFormatOption, {readonly kind: "choice"}>,
    localize: (text: ExportFormatOption["title"]) => string,
): ReadonlyArray<CompactSegmentItem> | null {
    if (option.choices.length !== 2) return null;
    const items = option.choices.map((choice) => {
        const full = localize(choice.title);
        const short = compactChoiceSegmentLabel(full);
        return {value: choice.value, label: short, title: full};
    });
    return items.every((item) => visualUnits(item.label) <= 24) ? items : null;
}

function estimateArtifactBytes(params: {
    readonly extension: string;
    readonly isArchiveBundle: boolean;
    readonly chapterCount: number;
    readonly totalWords: number;
    readonly showClothCover: boolean;
    readonly showTitlePage: boolean;
    readonly namedVolumeCount: number;
    readonly showVolumeTabs: boolean;
}): number {
    if (params.chapterCount === 0) return 0;
    const {extension, isArchiveBundle, chapterCount, totalWords} = params;
    if (extension === "epub") {
        const base = 4_800;
        const coverBytes = params.showClothCover ? 3_600 : 0;
        const titleBytes = params.showTitlePage ? 640 : 0;
        const volumeBytes = params.showVolumeTabs ? params.namedVolumeCount * 420 : 0;
        return base + coverBytes + titleBytes + volumeBytes + chapterCount * 280 + Math.round(totalWords * 1.45);
    }
    if (extension === "md") {
        const overhead = isArchiveBundle ? 920 + chapterCount * 210 : 320 + chapterCount * 48;
        return overhead + Math.round(totalWords * 3.05);
    }
    if (extension === "txt") {
        const overhead = isArchiveBundle ? 760 + chapterCount * 180 : 180 + chapterCount * 36;
        return overhead + Math.round(totalWords * 3.0);
    }
    return 4_096 + chapterCount * 300 + Math.round(totalWords * 3.2);
}

function buildTraitsText(params: {
    readonly format: ExportFormatInfo;
    readonly visibleOptions: ReadonlyArray<ExportFormatOption>;
    readonly optionValues: ExportOptionValues;
    readonly showClothCover: boolean;
    readonly isArchiveBundle: boolean;
    readonly localize: (text: ExportFormatOption["title"]) => string;
    readonly text: TranslateFn;
}): string {
    const {format, optionValues, text} = params;
    const ext = format.extension;

    if (ext === "epub") {
        const traits: string[] = [];
        if (params.showClothCover) traits.push(text("dialog.traitCover"));
        if (optionValues.includeTitlePage !== false) traits.push(text("dialog.traitTitlePage"));
        if (optionValues.volumePages !== false) traits.push(text("dialog.traitVolumePages"));
        if (optionValues.paragraphIndent !== false) traits.push(text("dialog.traitIndent"));
        return (traits.length > 0 ? traits : [text("dialog.traitPlainText")]).join(" · ");
    }

    if (ext === "md") {
        if (params.isArchiveBundle) {
            return [text("dialog.traitSplitFolderZip"), text("dialog.traitToc")].join(" · ");
        }
        const traits: string[] = [text("dialog.traitSingleCollection")];
        const headerStyle = String(optionValues.headerStyle ?? "frontmatter-toc");
        if (headerStyle === "frontmatter-toc" || headerStyle === "toc") traits.push(text("dialog.traitToc"));
        if (headerStyle === "frontmatter-toc" || headerStyle === "frontmatter") traits.push(text("dialog.traitYaml"));
        if (headerStyle === "none") traits.push(text("dialog.traitBodyOnly"));
        return traits.join(" · ");
    }

    if (ext === "txt") {
        const traits: string[] = [
            params.isArchiveBundle ? text("dialog.traitSplitZip") : text("dialog.traitSingleFile"),
        ];
        if (optionValues.indent !== false) traits.push(text("dialog.traitFullWidthIndent"));
        if (String(optionValues.headingFormat ?? "numbered") === "numbered") traits.push(text("dialog.traitNumberedHeadings"));
        if (optionValues.titlePage !== false) traits.push(text("dialog.traitTitlePage"));
        else if (optionValues.blankLine !== false) traits.push(text("dialog.traitBlankLine"));
        return traits.join(" · ");
    }

    // 任意第三方扩展格式：100% 从当前可见声明式选项动态汇总已启用的特征。
    const dynamicTraits: string[] = [];
    for (const option of params.visibleOptions) {
        const val = optionValues[option.key];
        if (option.kind === "choice") {
            const matched = option.choices.find((choice) => choice.value === val);
            if (matched !== undefined) dynamicTraits.push(compactChoiceSegmentLabel(params.localize(matched.title)));
        } else if (option.kind === "boolean") {
            if (val === true) dynamicTraits.push(params.localize(option.title));
        } else if (typeof val === "string" && val.trim() !== "") {
            dynamicTraits.push(params.localize(option.title));
        }
    }
    if (dynamicTraits.length > 0) return dynamicTraits.slice(0, 4).join(" · ");
    const summary = params.localize(format.summary).trim();
    return summary !== "" ? summary : text("dialog.traitStandardExport");
}

export function deriveExportSpecimen(params: {
    readonly book: ExportBookSummary | null;
    readonly volumes: ReadonlyArray<ExportVolumeOutline>;
    readonly effectiveChapters: ReadonlyArray<ExportChapterOutlineItem>;
    readonly selectedWords: number;
    readonly format: ExportFormatInfo | null;
    readonly visibleOptions: ReadonlyArray<ExportFormatOption>;
    readonly optionValues: ExportOptionValues;
    readonly locale: string;
    readonly localize: (text: ExportFormatOption["title"]) => string;
    readonly text: TranslateFn;
}): ExportSpecimenModel {
    const bookTitle = params.book?.title.trim() || params.text("dialog.titleFallback");
    const hasCover = params.book?.hasCover === true;
    const format = params.format;
    const baseExt = format?.extension ?? "epub";
    const isArchiveBundle = params.optionValues.packaging === "split-zip" || baseExt === "zip";
    const outputExtension = isArchiveBundle ? "zip" : baseExt;
    const predictedFileName = sanitizeExportFileName(`${bookTitle}.${outputExtension}`, outputExtension);

    const selectedIdSet = new Set(params.effectiveChapters.map((ch) => ch.id));
    const activeNamedVolumes = params.volumes.filter(
        (vol) => vol.title !== null && (selectedIdSet.size === 0 || vol.chapters.some((ch) => selectedIdSet.has(ch.id))),
    );
    const numerals = params.locale.toLowerCase().startsWith("en") ? EN_VOLUME_NUMERALS : ZH_VOLUME_NUMERALS;
    const volumeTabLabels = activeNamedVolumes.slice(0, 3).map((_, idx) => numerals[idx] ?? String(idx + 1));

    const leadChapter = params.effectiveChapters[0] ?? params.volumes.flatMap((v) => v.chapters)[0] ?? null;
    const leadChapterTitle = leadChapter?.title ?? params.text("dialog.specimenNoChapters");
    const leadVolume = leadChapter === null
        ? (activeNamedVolumes[0] ?? null)
        : (params.volumes.find((vol) => vol.chapters.some((ch) => ch.id === leadChapter.id)) ?? null);
    const leadVolumeTitle = leadVolume?.title ?? null;

    const showClothCover = baseExt === "epub" && hasCover && params.optionValues.includeCover !== false;
    const showTitlePage = baseExt === "epub" ? params.optionValues.includeTitlePage !== false : params.optionValues.titlePage !== false;
    const showVolumeTabs = baseExt === "epub" && params.optionValues.volumePages !== false && volumeTabLabels.length > 0;
    const hasProseIndent = baseExt === "epub"
        ? params.optionValues.paragraphIndent !== false
        : (baseExt === "txt" ? params.optionValues.indent !== false : true);

    const headerStyle = String(params.optionValues.headerStyle ?? "frontmatter-toc");
    const showYamlHeader = baseExt === "md" && !isArchiveBundle && (headerStyle === "frontmatter-toc" || headerStyle === "frontmatter");
    const showTocPreview = baseExt === "md" && (isArchiveBundle || headerStyle === "frontmatter-toc" || headerStyle === "toc");
    const showTxtHeadings = baseExt === "txt";

    const folioSheetStem = isArchiveBundle && leadChapter !== null
        ? `01-${sanitizePathSegment(leadChapter.title, "chapter")}`
        : sanitizePathSegment(bookTitle, "book");
    const folioSheetName = `${folioSheetStem}.${baseExt}`;
    const folioBadge = outputExtension.toUpperCase();

    const estimatedBytes = estimateArtifactBytes({
        extension: baseExt,
        isArchiveBundle,
        chapterCount: params.effectiveChapters.length,
        totalWords: params.selectedWords,
        showClothCover,
        showTitlePage,
        namedVolumeCount: activeNamedVolumes.length,
        showVolumeTabs,
    });
    const estimatedSizeText = estimatedBytes === 0 ? "0 KB" : formatExportBytes(estimatedBytes);

    const traitsText = format === null
        ? ""
        : buildTraitsText({
            format,
            visibleOptions: params.visibleOptions,
            optionValues: params.optionValues,
            showClothCover,
            isArchiveBundle,
            localize: params.localize,
            text: params.text,
        });

    return {
        kind: baseExt === "epub" ? "epub" : "folio",
        isArchiveBundle,
        outputExtension,
        predictedFileName,
        folioSheetName,
        folioBadge,
        estimatedSizeText,
        traitsText,
        showClothCover,
        showTitlePage,
        showVolumeTabs,
        volumeTabLabels,
        hasProseIndent,
        showYamlHeader,
        showTocPreview,
        showTxtHeadings,
        isMonospaceBody: baseExt === "txt",
        leadChapterTitle,
        leadVolumeTitle,
    };
}
