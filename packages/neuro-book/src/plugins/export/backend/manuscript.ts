/**
 * 作品书稿与元数据的只读提取（docs/specs/export/export.md 输出 2、3）。
 *
 * 数据隔离边界：
 * - 只读作品身份（`projectsKey` 的 `list` 与 `readMetadata`）、作品封面图片及 `manuscripts.binder/binder.xml` 列出的章节；
 * - `.nbook/` 内部目录、未列入 `binder.xml` 的草稿文件、以 `.` 开头的隐藏文件以及设定库 `.content/` 目录一律不进入任何读取结果。
 */

import {open, readdir, readFile, realpath} from "node:fs/promises";
import {join, sep} from "node:path";

import {XMLParser, XMLValidator} from "fast-xml-parser";

import {BUILTIN_DIALECT_TABLE, countWords} from "@notnotype/nb-markdown-core";
import {BINDER_DIR, binderPathVisible, chapterFileName, chapterOfFile, chapterTitleOfFile} from "nbook/plugins/canon/shared/contracts";
import type {ProjectsService} from "nbook/shared/projects";

const BINDER_MANIFEST = "binder.xml";

import type {
    ExportBookSummary,
    ExportChapterData,
    ExportCoverAsset,
    ExportDownloadRequest,
    ExportErrorCode,
    ExportGenerateContext,
    ExportLocale,
    ExportOptionValues,
    ExportPrepareOutput,
    ExportVolumeGroup,
    ExportVolumeOutline,
} from "../shared/contracts";
import {
    PrivateNoteLeakError,
    sanitizeChapterMarkdown,
    stripBomAndFrontmatter,
    stripHtmlCommentsFromMarkdown,
} from "./sanitize";

const xmlParser = new XMLParser({
    preserveOrder: true,
    ignoreAttributes: false,
    attributeNamePrefix: "",
    parseAttributeValue: false,
    parseTagValue: false,
    ignoreDeclaration: true,
    commentPropName: "#comment",
});

type OrderedXmlNode = Record<string, unknown>;

export interface RawBinderChapter {
    readonly id: string;
    readonly manifestTitle: string | null;
    readonly volumePath: readonly string[];
}

export type BinderParseResult =
    | {readonly ok: true; readonly chapters: readonly RawBinderChapter[]}
    | {readonly ok: false; readonly detail: string};

function xmlTagOf(node: OrderedXmlNode): string {
    return Object.keys(node).find((key) => key !== ":@") ?? "";
}

function collectBinderChapters(
    node: OrderedXmlNode,
    volumePath: readonly string[],
    chapters: RawBinderChapter[],
    seenIds: Set<string>,
): string | null {
    const children = node[xmlTagOf(node)];
    if (!Array.isArray(children)) return null;
    for (const rawChild of children as OrderedXmlNode[]) {
        if (Object.hasOwn(rawChild, "#comment")) continue;
        if (Object.hasOwn(rawChild, "#text")) {
            const text = String(rawChild["#text"] ?? "");
            if (text.trim() === "") continue;
            return "Unexpected text inside binder.xml";
        }
        const tag = xmlTagOf(rawChild);
        const attrs = (rawChild[":@"] ?? {}) as Record<string, string>;
        if (tag === "group") {
            const rawTitle = (attrs.title ?? "").trim();
            const nextPath = rawTitle === "" ? volumePath : [...volumePath, rawTitle];
            const problem = collectBinderChapters(rawChild, nextPath, chapters, seenIds);
            if (problem !== null) return problem;
            continue;
        }
        if (tag !== "chapter") {
            return `Unexpected element <${tag}> in binder.xml`;
        }
        const id = attrs.id;
        if (id === undefined || !/^[1-9]\d*$/u.test(id)) {
            return `Invalid <chapter> id in binder.xml: ${JSON.stringify(id ?? null)}`;
        }
        if (seenIds.has(id)) {
            return `Duplicate chapter id ${id} in binder.xml`;
        }
        seenIds.add(id);
        const manifestTitle = typeof attrs.title === "string" && attrs.title.trim() !== "" ? attrs.title.trim() : null;
        chapters.push({id, manifestTitle, volumePath});
    }
    return null;
}

export function parseExportBinder(xmlText: string): BinderParseResult {
    try {
        const valid = XMLValidator.validate(xmlText);
        if (valid !== true) {
            return {ok: false, detail: `binder.xml line ${String(valid.err.line)}: ${valid.err.msg}`};
        }
        const roots = (xmlParser.parse(xmlText) as OrderedXmlNode[])
            .filter((node) => !Object.hasOwn(node, "#comment") && (!Object.hasOwn(node, "#text") || String(node["#text"] ?? "").trim() !== ""));
        if (roots.length !== 1 || xmlTagOf(roots[0]!) !== "binder") {
            return {ok: false, detail: "Root element of binder.xml must be a single <binder>"};
        }
        const chapters: RawBinderChapter[] = [];
        const problem = collectBinderChapters(roots[0]!, [], chapters, new Set());
        return problem === null ? {ok: true, chapters} : {ok: false, detail: problem};
    } catch (error) {
        return {ok: false, detail: `Failed to parse binder.xml: ${error instanceof Error ? error.message : String(error)}`};
    }
}

function errnoCode(error: unknown): string | undefined {
    return (error as NodeJS.ErrnoException | null)?.code;
}

/**
 * 解析作品根目录下的子路径真实落点：
 * - `"missing"`：目标尚不存在；
 * - `"escaped"`：经符号链接跳出了作品根目录；
 * - `"inside"`：位于作品根目录之内，交回真实路径。
 */
async function resolveInsideProject(
    projectRoot: string,
    relPath: string,
): Promise<{readonly status: "inside"; readonly realRoot: string; readonly realTarget: string} | {readonly status: "missing"} | {readonly status: "escaped"}> {
    const realRoot = await realpath(projectRoot);
    let realTarget: string;
    try {
        realTarget = await realpath(join(projectRoot, relPath));
    } catch (error) {
        if (errnoCode(error) === "ENOENT" || errnoCode(error) === "ENOTDIR") {
            return {status: "missing"};
        }
        if (errnoCode(error) === "ELOOP") {
            return {status: "escaped"};
        }
        throw error;
    }
    if (!realTarget.startsWith(realRoot + sep)) {
        return {status: "escaped"};
    }
    return {status: "inside", realRoot, realTarget};
}

/** 列出活页夹目录下的所有可见普通文件路径（相对 `manuscripts.binder/`，校验活页夹根位于作品目录内并跳过符号链接与隐藏项）。 */
async function listVisibleBinderFiles(projectRoot: string): Promise<{readonly binderRoot: string | null; readonly files: string[]}> {
    const resolvedBinder = await resolveInsideProject(projectRoot, BINDER_DIR);
    if (resolvedBinder.status !== "inside") {
        return {binderRoot: null, files: []};
    }
    const binderRoot = resolvedBinder.realTarget;
    const files: string[] = [];

    const walk = async (relDir: string): Promise<void> => {
        let entries;
        try {
            entries = await readdir(join(binderRoot, relDir), {withFileTypes: true});
        } catch (error) {
            if (errnoCode(error) === "ENOENT" || errnoCode(error) === "ENOTDIR") return;
            throw error;
        }
        for (const entry of entries) {
            if (entry.isSymbolicLink()) continue;
            const relPath = relDir === "" ? entry.name : `${relDir}/${entry.name}`;
            if (!binderPathVisible(relPath)) continue;
            if (entry.isDirectory() && chapterOfFile(entry.name) === null) {
                await walk(relPath);
            } else if (entry.isFile()) {
                files.push(relPath);
            }
        }
    };

    await walk("");
    return {binderRoot, files};
}

function sniffCoverMedia(bytes: Uint8Array): {readonly mediaType: "image/png" | "image/jpeg" | "image/webp"; readonly extension: "png" | "jpg" | "webp"} | null {
    if (
        bytes.byteLength >= 8 &&
        bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
        bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
    ) {
        return {mediaType: "image/png", extension: "png"};
    }
    if (bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
        return {mediaType: "image/jpeg", extension: "jpg"};
    }
    if (
        bytes.byteLength >= 12 &&
        bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
        bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
    ) {
        return {mediaType: "image/webp", extension: "webp"};
    }
    return null;
}

const MAX_COVER_BYTES = 10 * 1024 * 1024;
const COVER_SNIFF_HEAD_BYTES = 12;

function isSafeCoverRelPath(coverRelPath: string | null): coverRelPath is string {
    return coverRelPath !== null
        && coverRelPath.trim() !== ""
        && !coverRelPath.startsWith(".")
        && !coverRelPath.startsWith("/")
        && !coverRelPath.includes("\\")
        && !coverRelPath.split("/").some((seg) => seg === "" || seg === "." || seg === "..");
}

/** 仅用 stat + 前 12 字节魔数判断作品是否具备合规且不超限的封面（供 `prepare` 首屏大纲零大内存开销探测）。 */
async function hasSafeCover(projectRoot: string, coverRelPath: string | null): Promise<boolean> {
    if (!isSafeCoverRelPath(coverRelPath)) return false;
    try {
        const resolved = await resolveInsideProject(projectRoot, coverRelPath);
        if (resolved.status !== "inside") return false;
        const handle = await open(resolved.realTarget, "r");
        try {
            const info = await handle.stat();
            if (!info.isFile() || info.size <= 0 || info.size > MAX_COVER_BYTES) return false;
            const head = new Uint8Array(COVER_SNIFF_HEAD_BYTES);
            const {bytesRead} = await handle.read(head, 0, COVER_SNIFF_HEAD_BYTES, 0);
            return sniffCoverMedia(head.subarray(0, bytesRead)) !== null;
        } finally {
            await handle.close();
        }
    } catch {
        return false;
    }
}

/** 安全读取作品根目录内的封面字节：先通过文件句柄 `stat` 拦截非普通文件或超过 10 MB 的文件，再按受限长度读入内存。 */
async function readSafeCover(projectRoot: string, coverRelPath: string | null): Promise<ExportCoverAsset | null> {
    if (!isSafeCoverRelPath(coverRelPath)) return null;
    try {
        const resolved = await resolveInsideProject(projectRoot, coverRelPath);
        if (resolved.status !== "inside") return null;
        const handle = await open(resolved.realTarget, "r");
        try {
            const info = await handle.stat();
            if (!info.isFile() || info.size <= 0 || info.size > MAX_COVER_BYTES) return null;
            const bytes = new Uint8Array(info.size);
            let offset = 0;
            while (offset < info.size) {
                const {bytesRead} = await handle.read(bytes, offset, info.size - offset, offset);
                if (bytesRead === 0) break;
                offset += bytesRead;
            }
            const actual = offset === bytes.byteLength ? bytes : bytes.subarray(0, offset);
            if (actual.byteLength === 0 || actual.byteLength > MAX_COVER_BYTES) return null;
            const media = sniffCoverMedia(actual);
            if (media === null) return null;
            return {
                fileName: `cover.${media.extension}`,
                mediaType: media.mediaType,
                extension: media.extension,
                bytes: actual,
            };
        } finally {
            await handle.close();
        }
    } catch {
        return null;
    }
}

function fallbackChapterTitle(bookIndex: number, locale: ExportLocale): string {
    return locale === "en-US" ? `Chapter ${String(bookIndex)}` : `第 ${String(bookIndex)} 章`;
}

export interface ManuscriptSources {
    readonly projects: Pick<ProjectsService, "list" | "readMetadata">;
}

export type PrepareOutlineFailure = {
    readonly ok: false;
    readonly code: Extract<ExportErrorCode, "unknown-project" | "registry-invalid" | "identity-invalid" | "binder-invalid">;
    readonly detail: string;
};

export type ManuscriptFailure = {
    readonly ok: false;
    readonly code: Extract<ExportErrorCode, "unknown-project" | "registry-invalid" | "identity-invalid" | "binder-invalid" | "empty-selection" | "private-note-leak">;
    readonly detail: string;
};

interface LocatedProject {
    readonly id: string;
    readonly name: string;
    readonly path: string;
    readonly title: string;
    readonly description: string;
    readonly color: string | null;
    readonly coverPath: string | null;
}

async function locateBook(sources: ManuscriptSources, projectId: string): Promise<{readonly ok: true; readonly book: LocatedProject} | PrepareOutlineFailure> {
    const listed = await sources.projects.list();
    if (!listed.ok) return {ok: false, code: "registry-invalid", detail: listed.detail};
    const project = listed.value.find((item) => item.id === projectId);
    if (project === undefined) {
        return {ok: false, code: "unknown-project", detail: `No registered project with id ${projectId}`};
    }
    const read = await sources.projects.readMetadata(projectId);
    if (!read.ok) {
        return {ok: false, code: "identity-invalid", detail: read.detail};
    }
    const title = read.metadata.title !== null && read.metadata.title.trim() !== "" ? read.metadata.title.trim() : project.name;
    return {
        ok: true,
        book: {
            id: project.id,
            name: project.name,
            path: project.path,
            title,
            description: read.metadata.description ?? "",
            color: read.metadata.color,
            coverPath: read.metadata.cover,
        },
    };
}

async function readBookBinder(projectRoot: string): Promise<{readonly ok: true; readonly chapters: readonly RawBinderChapter[]} | PrepareOutlineFailure> {
    let resolvedBinder;
    try {
        resolvedBinder = await resolveInsideProject(projectRoot, BINDER_DIR);
    } catch (error) {
        return {ok: false, code: "binder-invalid", detail: `Cannot resolve ${BINDER_DIR}: ${error instanceof Error ? error.message : String(error)}`};
    }
    if (resolvedBinder.status === "missing") {
        return {ok: true, chapters: []};
    }
    if (resolvedBinder.status === "escaped") {
        return {ok: false, code: "binder-invalid", detail: `${BINDER_DIR} resolves outside the book directory`};
    }

    let resolvedManifest;
    try {
        resolvedManifest = await resolveInsideProject(projectRoot, join(BINDER_DIR, BINDER_MANIFEST));
    } catch (error) {
        return {ok: false, code: "binder-invalid", detail: `Cannot resolve ${BINDER_MANIFEST}: ${error instanceof Error ? error.message : String(error)}`};
    }
    if (resolvedManifest.status === "missing") {
        return {ok: true, chapters: []};
    }
    if (resolvedManifest.status === "escaped") {
        return {ok: false, code: "binder-invalid", detail: `${BINDER_MANIFEST} resolves outside the book directory`};
    }

    let xmlText: string;
    try {
        xmlText = await readFile(resolvedManifest.realTarget, "utf8");
    } catch (error) {
        if (errnoCode(error) === "ENOENT" || errnoCode(error) === "ENOTDIR") {
            return {ok: true, chapters: []};
        }
        return {ok: false, code: "binder-invalid", detail: `Cannot read ${BINDER_MANIFEST}: ${error instanceof Error ? error.message : String(error)}`};
    }
    const parsed = parseExportBinder(xmlText);
    if (!parsed.ok) return {ok: false, code: "binder-invalid", detail: parsed.detail};
    return {ok: true, chapters: parsed.chapters};
}

/** 读取作品书稿大纲、各章字数与是否有封面，供导出对话框首屏渲染。 */
export async function prepareBookOutline(
    sources: ManuscriptSources,
    projectId: string,
    locale: ExportLocale = "zh-CN",
): Promise<{readonly ok: true; readonly book: ExportBookSummary; readonly volumes: readonly ExportVolumeOutline[]} | PrepareOutlineFailure> {
    const located = await locateBook(sources, projectId);
    if (!located.ok) return located;
    const binder = await readBookBinder(located.book.path);
    if (!binder.ok) return binder;

    const {binderRoot, files} = await listVisibleBinderFiles(located.book.path);
    const hasCover = await hasSafeCover(located.book.path, located.book.coverPath);

    const volumes: Array<{key: string; title: string | null; chapters: ExportVolumeOutline["chapters"]}> = [];
    let totalWords = 0;

    for (let idx = 0; idx < binder.chapters.length; idx += 1) {
        const entry = binder.chapters[idx]!;
        const bookIndex = idx + 1;
        const matchedFile = chapterFileName(files, entry.id);
        const fileTitle = matchedFile === undefined ? null : chapterTitleOfFile(matchedFile);
        const title = entry.manifestTitle ?? fileTitle ?? fallbackChapterTitle(bookIndex, locale);

        let words = 0;
        let hasFile = false;
        if (matchedFile !== undefined && binderRoot !== null) {
            try {
                const raw = await readFile(join(binderRoot, matchedFile), "utf8");
                hasFile = true;
                words = countWords(stripHtmlCommentsFromMarkdown(stripBomAndFrontmatter(raw)), BUILTIN_DIALECT_TABLE);
            } catch (error) {
                if (errnoCode(error) !== "ENOENT") throw error;
            }
        }
        totalWords += words;

        const volumeTitle = entry.volumePath.length > 0 ? entry.volumePath.join(" / ") : null;
        const lastGroup = volumes.at(-1);
        if (lastGroup !== undefined && lastGroup.title === volumeTitle) {
            lastGroup.chapters.push({id: entry.id, bookIndex, title, words, hasFile});
        } else {
            volumes.push({
                key: `${volumeTitle === null ? "root" : "vol"}:${String(volumes.length)}`,
                title: volumeTitle,
                chapters: [{id: entry.id, bookIndex, title, words, hasFile}],
            });
        }
    }

    return {
        ok: true,
        book: {
            id: located.book.id,
            name: located.book.name,
            title: located.book.title,
            description: located.book.description,
            color: located.book.color,
            hasCover,
            totalChapters: binder.chapters.length,
            totalWords,
        },
        volumes,
    };
}

/** 按选定的章节 id 集合、依真实 `binder.xml` 顺序加载并净化全部章节，组装给格式生成器的输入上下文。 */
export async function buildExportGenerateContext(
    sources: ManuscriptSources,
    request: ExportDownloadRequest,
    resolvedOptions: ExportOptionValues,
    optionsMeta: {readonly coverRequiredOff: boolean; readonly exportedAt: string; readonly signal: AbortSignal},
): Promise<{readonly ok: true; readonly context: ExportGenerateContext} | ManuscriptFailure> {
    const locale: ExportLocale = request.locale ?? "zh-CN";
    const located = await locateBook(sources, request.projectId);
    if (!located.ok) return located;
    const binder = await readBookBinder(located.book.path);
    if (!binder.ok) return binder;

    const wantedIds = new Set(request.chapterIds);
    const selectedRaw: Array<{readonly raw: RawBinderChapter; readonly bookIndex: number}> = [];
    binder.chapters.forEach((raw, idx) => {
        if (wantedIds.has(raw.id)) {
            selectedRaw.push({raw, bookIndex: idx + 1});
        }
    });

    if (selectedRaw.length === 0) {
        return {ok: false, code: "empty-selection", detail: "None of the requested chapters exist in the book outline"};
    }

    const {binderRoot, files} = await listVisibleBinderFiles(located.book.path);
    const cover = optionsMeta.coverRequiredOff ? null : await readSafeCover(located.book.path, located.book.coverPath);

    const chapters: ExportChapterData[] = [];
    const volumes: Array<{title: string | null; chapters: ExportChapterData[]}> = [];

    for (let i = 0; i < selectedRaw.length; i += 1) {
        optionsMeta.signal.throwIfAborted();
        const {raw, bookIndex} = selectedRaw[i]!;
        const matchedFile = chapterFileName(files, raw.id);
        const fileTitle = matchedFile === undefined ? null : chapterTitleOfFile(matchedFile);
        const title = raw.manifestTitle ?? fileTitle ?? fallbackChapterTitle(bookIndex, locale);

        let rawMarkdown = "";
        if (matchedFile !== undefined && binderRoot !== null) {
            try {
                rawMarkdown = await readFile(join(binderRoot, matchedFile), "utf8");
            } catch (error) {
                if (errnoCode(error) !== "ENOENT") throw error;
            }
        }

        let sanitized;
        try {
            sanitized = sanitizeChapterMarkdown(rawMarkdown);
        } catch (error) {
            if (error instanceof PrivateNoteLeakError) {
                return {ok: false, code: "private-note-leak", detail: `Chapter "${title}": ${error.message}`};
            }
            throw error;
        }

        const chapter: ExportChapterData = {
            id: raw.id,
            index: i + 1,
            bookIndex,
            title,
            volumePath: raw.volumePath,
            markdown: sanitized.markdown,
            paragraphs: sanitized.paragraphs,
            blocks: sanitized.blocks,
            words: sanitized.words,
        };
        chapters.push(chapter);

        const volumeTitle = raw.volumePath.length > 0 ? raw.volumePath.join(" / ") : null;
        const lastVol = volumes.at(-1);
        if (lastVol !== undefined && lastVol.title === volumeTitle) {
            lastVol.chapters.push(chapter);
        } else {
            volumes.push({title: volumeTitle, chapters: [chapter]});
        }
    }

    const volumeGroups: readonly ExportVolumeGroup[] = volumes;

    return {
        ok: true,
        context: {
            book: {
                id: located.book.id,
                title: located.book.title,
                author: (request.author ?? "").trim(),
                description: located.book.description,
                color: located.book.color,
                cover,
                locale,
                exportedAt: optionsMeta.exportedAt,
            },
            chapters,
            volumes: volumeGroups,
            options: resolvedOptions,
            signal: optionsMeta.signal,
        },
    };
}

export type {ExportPrepareOutput};
