/**
 * 正文卷章增量内存索引与两遍解耦检索引擎（docs/specs/search/search.md 输出 5–10）：
 * - 按 `manuscripts.binder/binder.xml` 权威阅读序与多层嵌套 `groupPath` 排列章节；无文件空章占 0 计数槽位，未编入清单的 `.md`
 *   与 `*.content` 内容树 `index.md`（取 `content.xml` 条目 `title`）隔离在只读未编排分组，不混入章节热力条与批量替换。
 * - 按文件缓存 `ProseDocument` 与三种 `foldText1To1` 预折叠块，订阅 `projectFilesContract.events.changes` 增量失效；
 *   单客户端 `DirtyOverlayTable` 整章覆盖磁盘单元（含删光关键词后的 0 命中覆盖）。
 * - 第一遍分片让出事件循环（每 64 章或 6ms）扫满全书纯整数计数（单章达 5,000 标 `capped: true` 并继续扫后续章）；
 *   第二遍从稳定游标或 `jumpToChapterId` 按序物化单页命中与前 5 条三段语境。
 */

import {createHash} from "node:crypto";
import {readdir, readFile} from "node:fs/promises";
import {join} from "node:path";

import type {BinderNode} from "@notnotype/nb-canon/schema";
import type {DialectTable} from "@notnotype/nb-markdown-core";
import {BUILTIN_DIALECT_TABLE, countWords} from "@notnotype/nb-markdown-core";
import {XMLParser, XMLValidator} from "fast-xml-parser";

import {
    BINDER_DIR,
    binderPathVisible,
    chapterFileName,
    chapterFilePrefix,
    chapterOfFile,
    chapterTitleOfFile,
} from "nbook/plugins/canon/shared/contracts";
import {TEXT_BUDGET_BYTES, encodedTextBytes} from "nbook/plugins/files/shared/contracts";
import type {ChangesMessage, FileChange, WorkspaceFiles} from "nbook/plugins/files/shared/contracts";
import {extractProseDocument, resolveVisibleSpanToRaw} from "nbook/shared/prose-spans";
import type {ProseBlock, ProseDocument} from "nbook/shared/prose-spans";

import {
    CHAPTERS_SEARCH_PROVIDER_ID,
    classifyHitQuoteMode,
    compileSearchMatcher,
    foldText1To1,
    formatReplaceHitId,
    matchesQuoteMode,
    parseParagraphQuotes,
    SEARCH_CHAPTER_COUNT_CAP,
    SEARCH_DOMAIN_CHAPTERS,
    SEARCH_INLINE_CONTEXT_HITS,
    SEARCH_PAGE_MAX_HITS,
    SEARCH_SNIPPET_MAX_CHARS,
} from "../shared/contracts";
import type {
    ChapterDistributionSlot,
    CompiledSearchMatcher,
    DirtySnapshotItem,
    FoldOptions,
    GroupDistributionSummary,
    HitQuoteClassification,
    ParagraphQuoteMap,
    SearchDistribution,
    SearchHit,
    SearchHitContext,
    SearchQueryRequest,
    SearchQuoteMode,
    SearchScope,
    SyncDirtyInput,
} from "../shared/contracts";
import {buildBoundedSnippet, buildThreeParagraphContext} from "../shared/snippets";

const BINDER_MANIFEST = "binder.xml";
const CONTENT_MANIFEST = "content.xml";
const CONTENT_BODY = "index.md";
const MAX_DIRTY_DOCS_PER_CLIENT = 256;
/** 扫描分片阈值：兼顾热查询低延迟与大书并发请求/取消的响应性。 */
const YIELD_CHAPTER_INTERVAL = 64;
const YIELD_TIME_BUDGET_MS = 6;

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

export interface CompiledProseUnit {
    readonly rawText: string;
    readonly baselineHash: string | null;
    readonly prose: ProseDocument;
    wordCount(): number;
    foldedBlocks(options: FoldOptions): ReadonlyArray<string>;
    quoteMaps(): ReadonlyArray<ParagraphQuoteMap>;
}

export interface BinderChapterDescriptor {
    readonly kind: "binder";
    readonly unitKey: string;
    readonly chapterId: string;
    readonly chapterNumber: number;
    readonly chapterTitle: string;
    readonly groupPath: ReadonlyArray<string>;
    /** 清单中已登记但磁盘无对应章节文件时为 null。 */
    readonly path: string | null;
    readonly address: string | null;
}

export interface UnarrangedDocDescriptor {
    readonly kind: "unarranged";
    readonly unitKey: string;
    readonly title: string;
    readonly groupPath: ReadonlyArray<string>;
    readonly path: string;
    readonly address: string;
}

export type ChapterLayoutDescriptor = BinderChapterDescriptor | UnarrangedDocDescriptor;

export interface ProjectChapterLayout {
    readonly digest: string;
    readonly binderGroups: ReadonlyArray<BinderNode>;
    readonly binderChapters: ReadonlyArray<BinderChapterDescriptor>;
    readonly unarrangedDocs: ReadonlyArray<UnarrangedDocDescriptor>;
    readonly byUnitKey: ReadonlyMap<string, ChapterLayoutDescriptor>;
    readonly byChapterId: ReadonlyMap<string, BinderChapterDescriptor>;
}

interface ClientDirtyEntry {
    readonly address: string;
    readonly revision: number;
    readonly baselineHash: string | null;
    readonly state: DirtySnapshotItem["state"];
    readonly compiled: CompiledProseUnit | null;
}

interface ClientOverlayState {
    generation: number;
    readonly entries: Map<string, ClientDirtyEntry>;
}

export interface ChaptersCursorPosition {
    readonly fingerprint: string;
    readonly unitIndex: number;
    readonly blockIndex: number;
    readonly visibleOffset: number;
}

export type ChaptersSearchOutcome =
    | {
        readonly ok: true;
        readonly hits: ReadonlyArray<SearchHit>;
        readonly inlineContexts: ReadonlyArray<SearchHitContext>;
        readonly distribution: SearchDistribution;
        readonly nextCursor: string | null;
        readonly unsettledDocuments: ReadonlyArray<string>;
    }
    | {
        readonly ok: false;
        readonly code: "empty-query" | "invalid-regex" | "stale-cursor";
        readonly detail: string;
    };

function decodeUtf8PreservingBom(bytes: Uint8Array): string | null {
    try {
        return new TextDecoder("utf-8", {fatal: true, ignoreBOM: true}).decode(bytes);
    } catch {
        return null;
    }
}

export function createCompiledProseUnit(rawText: string, baselineHash: string | null, dialects: DialectTable): CompiledProseUnit {
    const prose = extractProseDocument(rawText, dialects);
    let looseIgnoreCase: ReadonlyArray<string> | null = null;
    let looseMatchCase: ReadonlyArray<string> | null = null;
    let strictIgnoreCase: ReadonlyArray<string> | null = null;
    let strictMatchCase: ReadonlyArray<string> | null = null;
    let quotes: ReadonlyArray<ParagraphQuoteMap> | null = null;
    let cachedWordCount: number | null = null;

    return {
        rawText,
        baselineHash,
        prose,
        wordCount: () => {
            if (cachedWordCount === null) cachedWordCount = countWords(rawText, dialects);
            return cachedWordCount;
        },
        foldedBlocks: (options) => {
            if (options.matchCase && options.strictPunctuation) {
                if (strictMatchCase === null) strictMatchCase = prose.blocks.map((block) => block.visibleText);
                return strictMatchCase;
            }
            if (!options.matchCase && !options.strictPunctuation) {
                if (looseIgnoreCase === null) looseIgnoreCase = prose.blocks.map((block) => foldText1To1(block.visibleText, options));
                return looseIgnoreCase;
            }
            if (options.matchCase && !options.strictPunctuation) {
                if (looseMatchCase === null) looseMatchCase = prose.blocks.map((block) => foldText1To1(block.visibleText, options));
                return looseMatchCase;
            }
            if (strictIgnoreCase === null) strictIgnoreCase = prose.blocks.map((block) => foldText1To1(block.visibleText, options));
            return strictIgnoreCase;
        },
        quoteMaps: () => {
            if (quotes === null) quotes = prose.blocks.map((block) => parseParagraphQuotes(block.visibleText));
            return quotes;
        },
    };
}

function xmlTagOf(node: OrderedXmlNode): string {
    return Object.keys(node).find((key) => key !== ":@") ?? "";
}

function parseBinderNodes(xmlText: string): {readonly ok: true; readonly nodes: ReadonlyArray<BinderNode>} | {readonly ok: false; readonly detail: string} {
    try {
        const valid = XMLValidator.validate(xmlText);
        if (valid !== true) return {ok: false, detail: `line ${String(valid.err.line)}: ${valid.err.msg}`};
        const roots = (xmlParser.parse(xmlText) as OrderedXmlNode[]).filter((node) => !Object.hasOwn(node, "#comment") && !Object.hasOwn(node, "#text"));
        if (roots.length !== 1 || xmlTagOf(roots[0]!) !== "binder") return {ok: false, detail: "Root element must be <binder>"};
        const seen = new Set<string>();
        const collect = (parent: OrderedXmlNode): BinderNode[] | string => {
            const out: BinderNode[] = [];
            for (const child of (parent[xmlTagOf(parent)] as OrderedXmlNode[] | undefined) ?? []) {
                if (Object.hasOwn(child, "#comment")) continue;
                if (Object.hasOwn(child, "#text")) return "Unexpected text inside <binder>";
                const tag = xmlTagOf(child);
                const attrs = (child[":@"] ?? {}) as Record<string, string>;
                if (tag === "group") {
                    const nested = collect(child);
                    if (typeof nested === "string") return nested;
                    out.push({kind: "group", title: attrs.title ?? "", children: nested});
                    continue;
                }
                if (tag !== "chapter") return `Unexpected tag <${tag}> in binder.xml`;
                const id = attrs.id;
                if (id === undefined || !/^[1-9]\d*$/u.test(id)) return `Invalid chapter id: ${String(id)}`;
                if (seen.has(id)) return `Duplicate chapter id: ${id}`;
                seen.add(id);
                out.push({kind: "chapter", id});
            }
            return out;
        };
        const parsed = collect(roots[0]!);
        return typeof parsed === "string" ? {ok: false, detail: parsed} : {ok: true, nodes: parsed};
    } catch (error) {
        return {ok: false, detail: error instanceof Error ? error.message : String(error)};
    }
}

interface ContentManifestNode {
    readonly name: string;
    readonly title?: string;
    readonly children: ReadonlyMap<string, ContentManifestNode>;
}

function parseContentTitles(xmlText: string): ReadonlyMap<string, ContentManifestNode> | null {
    try {
        if (XMLValidator.validate(xmlText) !== true) return null;
        const roots = (xmlParser.parse(xmlText) as OrderedXmlNode[]).filter((node) => !Object.hasOwn(node, "#comment") && !Object.hasOwn(node, "#text"));
        if (roots.length !== 1 || xmlTagOf(roots[0]!) !== "content") return null;
        const build = (parent: OrderedXmlNode): ReadonlyMap<string, ContentManifestNode> => {
            const map = new Map<string, ContentManifestNode>();
            for (const child of (parent[xmlTagOf(parent)] as OrderedXmlNode[] | undefined) ?? []) {
                if (Object.hasOwn(child, "#comment") || Object.hasOwn(child, "#text")) continue;
                if (xmlTagOf(child) !== "item") continue;
                const attrs = (child[":@"] ?? {}) as Record<string, string>;
                const name = attrs.name;
                if (name === undefined || name === "" || name.includes("/")) continue;
                map.set(name, {
                    name,
                    ...(attrs.title !== undefined && attrs.title !== "" ? {title: attrs.title} : {}),
                    children: build(child),
                });
            }
            return map;
        };
        return build(roots[0]!);
    } catch {
        return null;
    }
}

function lookupContentTitle(tree: ReadonlyMap<string, ContentManifestNode> | null, segments: ReadonlyArray<string>): string | null {
    if (tree === null || segments.length === 0) return null;
    let level: ReadonlyMap<string, ContentManifestNode> = tree;
    let lastTitle: string | null = null;
    for (let i = 0; i < segments.length; i += 1) {
        const node = level.get(segments[i]!);
        if (node === undefined) return null;
        if (i === segments.length - 1) lastTitle = node.title ?? null;
        level = node.children;
    }
    return lastTitle;
}

async function listBinderFilesAsync(projectRoot: string): Promise<readonly string[]> {
    const files: string[] = [];
    const walk = async (subDir: string): Promise<void> => {
        let entries;
        try {
            entries = await readdir(join(projectRoot, BINDER_DIR, subDir), {withFileTypes: true});
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
            throw error;
        }
        entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
        const subDirs: string[] = [];
        for (const entry of entries) {
            const rel = subDir === "" ? entry.name : `${subDir}/${entry.name}`;
            if (!binderPathVisible(rel)) continue;
            if (entry.isSymbolicLink()) continue;
            if (entry.isDirectory() && chapterOfFile(entry.name) === null) {
                subDirs.push(rel);
            } else if (entry.isFile()) {
                files.push(rel);
            }
        }
        for (const inner of subDirs) await walk(inner);
    };
    await walk("");
    return files;
}

interface OutsideMarkdownFile {
    readonly path: string;
    readonly contentRoot: string | null;
    readonly segmentsUnderContent: ReadonlyArray<string>;
}

async function listOutsideMarkdownFiles(projectRoot: string): Promise<readonly OutsideMarkdownFile[]> {
    const found: OutsideMarkdownFile[] = [];
    const walk = async (relDir: string, activeContentRoot: string | null): Promise<void> => {
        let entries;
        try {
            entries = await readdir(relDir === "" ? projectRoot : join(projectRoot, relDir), {withFileTypes: true});
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
            throw error;
        }
        entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
        for (const entry of entries) {
            if (entry.name.startsWith(".")) continue;
            if (entry.isSymbolicLink()) continue;
            const relPath = relDir === "" ? entry.name : `${relDir}/${entry.name}`;
            if (relDir === "" && entry.name === BINDER_DIR) continue;
            if (entry.isDirectory()) {
                const nextContentRoot = entry.name.endsWith(".content") ? relPath : activeContentRoot;
                await walk(relPath, nextContentRoot);
            } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) {
                const segmentsUnderContent = activeContentRoot === null
                    ? []
                    : relPath.slice(activeContentRoot.length + 1).split("/");
                found.push({path: relPath, contentRoot: activeContentRoot, segmentsUnderContent});
            }
        }
    };
    await walk("", null);
    return found;
}

function yieldEventLoop(): Promise<void> {
    return new Promise((resolve) => setImmediate(resolve));
}

function matchesGroupPrefix(chapterGroupPath: ReadonlyArray<string>, prefix: ReadonlyArray<string>): boolean {
    if (prefix.length > chapterGroupPath.length) return false;
    for (let i = 0; i < prefix.length; i += 1) {
        if (chapterGroupPath[i] !== prefix[i]) return false;
    }
    return true;
}

function encodeCursor(pos: ChaptersCursorPosition): string {
    return Buffer.from(JSON.stringify(pos), "utf8").toString("base64url");
}

function decodeCursor(raw: string): ChaptersCursorPosition | null {
    try {
        const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Partial<ChaptersCursorPosition>;
        if (
            typeof parsed.fingerprint !== "string" ||
            typeof parsed.unitIndex !== "number" ||
            typeof parsed.blockIndex !== "number" ||
            typeof parsed.visibleOffset !== "number" ||
            !Number.isInteger(parsed.unitIndex) ||
            !Number.isInteger(parsed.blockIndex) ||
            !Number.isInteger(parsed.visibleOffset) ||
            parsed.unitIndex < 0 ||
            parsed.blockIndex < 0 ||
            parsed.visibleOffset < 0
        ) {
            return null;
        }
        return {
            fingerprint: parsed.fingerprint,
            unitIndex: parsed.unitIndex,
            blockIndex: parsed.blockIndex,
            visibleOffset: parsed.visibleOffset,
        };
    } catch {
        return null;
    }
}

interface ParsedChapterHitId {
    readonly fingerprint: string;
    readonly unitIndex: number;
    readonly unitKey: string | null;
    readonly blockIndex: number;
    readonly visibleStart: number;
    readonly visibleEnd: number;
    readonly rawStart: number | null;
    readonly rawEnd: number | null;
}

function parseChapterHitId(hitId: string): ParsedChapterHitId | null {
    const parts = hitId.split(":");
    if (parts[0] !== "ch") return null;
    // 现行 9 段编码：`ch:<fp>:<uIdx>:<encodedUnitKey>:<bIdx>:<vStart>:<vEnd>:<rawStart>:<rawEnd>`
    if (parts.length === 9) {
        const unitIndex = Number(parts[2]);
        const blockIndex = Number(parts[4]);
        const visibleStart = Number(parts[5]);
        const visibleEnd = Number(parts[6]);
        const rawStart = Number(parts[7]);
        const rawEnd = Number(parts[8]);
        if (
            !Number.isInteger(unitIndex) ||
            !Number.isInteger(blockIndex) ||
            !Number.isInteger(visibleStart) ||
            !Number.isInteger(visibleEnd) ||
            !Number.isInteger(rawStart) ||
            !Number.isInteger(rawEnd)
        ) {
            return null;
        }
        let unitKey: string | null = null;
        try {
            unitKey = decodeURIComponent(parts[3]!);
        } catch {
            return null;
        }
        return {
            fingerprint: parts[1]!,
            unitIndex,
            unitKey,
            blockIndex,
            visibleStart,
            visibleEnd,
            rawStart,
            rawEnd,
        };
    }
    // 兼容 6 段编码：`ch:<fp>:<uIdx>:<bIdx>:<vStart>:<vEnd>`
    if (parts.length === 6) {
        const unitIndex = Number(parts[2]);
        const blockIndex = Number(parts[3]);
        const visibleStart = Number(parts[4]);
        const visibleEnd = Number(parts[5]);
        if (
            !Number.isInteger(unitIndex) ||
            !Number.isInteger(blockIndex) ||
            !Number.isInteger(visibleStart) ||
            !Number.isInteger(visibleEnd)
        ) {
            return null;
        }
        return {
            fingerprint: parts[1]!,
            unitIndex,
            unitKey: null,
            blockIndex,
            visibleStart,
            visibleEnd,
            rawStart: null,
            rawEnd: null,
        };
    }
    return null;
}

/** 将 `query` 返回的 `ch:...` 命中 ID 换算为统一的 `rp:<chapterId>:<rawStart>:<rawEnd>` 豁免锚点。 */
export function toReplaceHitIdFromAnyHitId(hitId: string): string | null {
    if (hitId.startsWith("rp:")) return hitId;
    const parsed = parseChapterHitId(hitId);
    if (parsed === null || parsed.unitKey === null || !parsed.unitKey.startsWith("b:")) return null;
    if (parsed.rawStart === null || parsed.rawEnd === null) return null;
    const chapterId = parsed.unitKey.slice(2);
    if (chapterId.length === 0) return null;
    return formatReplaceHitId(chapterId, parsed.rawStart, parsed.rawEnd);
}

/** 调整当页裁剪后的续查游标（供宿主出站字节预算缩减条数时生成精确的下一页起点）。 */
export function cursorAfterChapterHit(hit: SearchHit, currentCursor: string | null): string | null {
    const parsed = parseChapterHitId(hit.hitId);
    if (parsed === null) return currentCursor;
    const nextOffset = parsed.visibleEnd > parsed.visibleStart ? parsed.visibleEnd : parsed.visibleStart + 1;
    return encodeCursor({
        fingerprint: parsed.fingerprint,
        unitIndex: parsed.unitIndex,
        blockIndex: parsed.blockIndex,
        visibleOffset: nextOffset,
    });
}

export class ProjectChaptersSearchIndex {
    readonly #projectRoot: string;
    readonly #files: WorkspaceFiles;
    readonly #dialects: () => DialectTable;
    readonly #onDiagnostic?: (event: string, message: string, data?: Record<string, unknown>) => void;

    #layout: ProjectChapterLayout | null = null;
    #lastValidBinderNodes: ReadonlyArray<BinderNode> = [];
    #layoutDirty = true;
    readonly #diskCache = new Map<string, CompiledProseUnit>();
    readonly #dirtyPaths = new Set<string>();
    #resyncAllFiles = false;
    readonly #overlays = new Map<string, ClientOverlayState>();

    constructor(options: {
        readonly projectRoot: string;
        readonly files: WorkspaceFiles;
        readonly dialects?: () => DialectTable;
        readonly onDiagnostic?: (event: string, message: string, data?: Record<string, unknown>) => void;
    }) {
        this.#projectRoot = options.projectRoot;
        this.#files = options.files;
        this.#dialects = options.dialects ?? (() => BUILTIN_DIALECT_TABLE);
        this.#onDiagnostic = options.onDiagnostic;
    }

    /** 接收 `projectFilesContract.events.changes` 消息，增量失效受影响路径或目录布局。 */
    onFilesMessage(message: ChangesMessage): void {
        if (message.kind === "ready" || message.kind === "ended") return;
        if (message.kind === "resync") {
            this.#layoutDirty = true;
            this.#resyncAllFiles = true;
            return;
        }
        for (const change of message.events) {
            this.#applyFileChange(change);
        }
    }

    #applyFileChange(change: FileChange): void {
        const paths = change.type === "renamed" ? [change.from, change.path] : [change.path];
        for (const path of paths) {
            this.#dirtyPaths.add(path);
            this.#diskCache.delete(path);
            if (
                change.type === "created" ||
                change.type === "deleted" ||
                change.type === "renamed" ||
                path === `${BINDER_DIR}/${BINDER_MANIFEST}` ||
                path.endsWith(`/${CONTENT_MANIFEST}`) ||
                path === CONTENT_MANIFEST
            ) {
                this.#layoutDirty = true;
            }
        }
    }

    /** 更新或清理指定浏览器客户端的整章脏稿覆盖槽。 */
    syncClientDirty(consumerId: string, input: SyncDirtyInput): {readonly ok: true; readonly dirtyGeneration: number} | {readonly ok: false; readonly code: "payload-too-large"; readonly detail: string} {
        let state = this.#overlays.get(consumerId);
        if (state === undefined) {
            state = {generation: 0, entries: new Map()};
            this.#overlays.set(consumerId, state);
        }
        let mutated = false;
        if (input.clear === true && state.entries.size > 0) {
            state.entries.clear();
            mutated = true;
        }
        for (const address of input.removals) {
            if (state.entries.delete(address)) mutated = true;
        }
        const dialects = this.#dialects();
        for (const item of input.upserts) {
            if (item.text !== undefined && encodedTextBytes(item.text) > TEXT_BUDGET_BYTES) {
                return {ok: false, code: "payload-too-large", detail: `Dirty buffer for ${item.address} exceeds TEXT_BUDGET_BYTES`};
            }
            const existing = state.entries.get(item.address);
            if (existing !== undefined && existing.revision === item.revision && existing.state === item.state && existing.baselineHash === item.baselineHash) {
                continue;
            }
            if (!state.entries.has(item.address) && state.entries.size >= MAX_DIRTY_DOCS_PER_CLIENT) {
                const oldestKey = state.entries.keys().next().value;
                if (oldestKey !== undefined) state.entries.delete(oldestKey);
            }
            const compiled = item.state === "dirty" && item.text !== undefined
                ? createCompiledProseUnit(item.text, item.baselineHash, dialects)
                : null;
            state.entries.set(item.address, {
                address: item.address,
                revision: item.revision,
                baselineHash: item.baselineHash,
                state: item.state,
                compiled,
            });
            mutated = true;
        }
        if (mutated) state.generation += 1;
        return {ok: true, dirtyGeneration: state.generation};
    }

    /** 客户端断开或插件停止时清空它的脏稿覆盖表。 */
    releaseClient(consumerId: string): void {
        this.#overlays.delete(consumerId);
    }

    /** 确保活页夹阅读序与未编排文稿列表处于最新状态。 */
    async ensureLayout(): Promise<ProjectChapterLayout> {
        if (!this.#layoutDirty && this.#layout !== null) {
            return this.#layout;
        }
        if (this.#resyncAllFiles) {
            this.#diskCache.clear();
            this.#dirtyPaths.clear();
            this.#resyncAllFiles = false;
        }

        let binderNodes: ReadonlyArray<BinderNode> = [];
        try {
            const xmlText = await readFile(join(this.#projectRoot, BINDER_DIR, BINDER_MANIFEST), "utf8");
            const parsed = parseBinderNodes(xmlText);
            if (parsed.ok) {
                binderNodes = parsed.nodes;
                this.#lastValidBinderNodes = binderNodes;
            } else {
                this.#onDiagnostic?.("search.binder.invalid", "Failed to parse binder.xml; keeping previous chapter order", {detail: parsed.detail});
                binderNodes = this.#lastValidBinderNodes;
            }
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") {
                binderNodes = [];
                this.#lastValidBinderNodes = [];
            } else {
                this.#onDiagnostic?.("search.binder.read-failed", "Failed to read binder.xml; keeping previous chapter order");
                binderNodes = this.#lastValidBinderNodes;
            }
        }

        const binderFiles = await listBinderFilesAsync(this.#projectRoot);
        const titleByChapterId = new Map<string, string>();
        for (const rel of binderFiles) {
            const id = chapterOfFile(rel);
            const title = chapterTitleOfFile(rel);
            const base = rel.slice(rel.lastIndexOf("/") + 1);
            if (id !== null && title !== null && base.startsWith(chapterFilePrefix(id)) && !titleByChapterId.has(id)) {
                titleByChapterId.set(id, title);
            }
        }

        const binderChapters: BinderChapterDescriptor[] = [];
        const claimedBinderFiles = new Set<string>();
        const walkBinder = (nodes: ReadonlyArray<BinderNode>, groupPath: ReadonlyArray<string>): void => {
            for (const node of nodes) {
                if (node.kind === "group") {
                    walkBinder(node.children, [...groupPath, node.title]);
                    continue;
                }
                const chapterNumber = binderChapters.length + 1;
                const matchedRel = chapterFileName(binderFiles, node.id);
                if (matchedRel !== undefined) claimedBinderFiles.add(matchedRel);
                const path = matchedRel === undefined ? null : `${BINDER_DIR}/${matchedRel}`;
                const address = path === null ? null : `project://${path}`;
                const chapterTitle = titleByChapterId.get(node.id) ?? `第 ${String(chapterNumber)} 章`;
                binderChapters.push({
                    kind: "binder",
                    unitKey: `b:${node.id}`,
                    chapterId: node.id,
                    chapterNumber,
                    chapterTitle,
                    groupPath,
                    path,
                    address,
                });
            }
        };
        walkBinder(binderNodes, []);

        const unarrangedDocs: UnarrangedDocDescriptor[] = [];
        // 1. 活页夹目录下未列入 binder.xml 的 .md 文件。
        for (const rel of binderFiles) {
            if (claimedBinderFiles.has(rel)) continue;
            if (!rel.toLowerCase().endsWith(".md")) continue;
            const path = `${BINDER_DIR}/${rel}`;
            const base = rel.slice(rel.lastIndexOf("/") + 1);
            const title = chapterTitleOfFile(rel) ?? base.slice(0, -3);
            unarrangedDocs.push({
                kind: "unarranged",
                unitKey: `u:${path}`,
                title,
                groupPath: [],
                path,
                address: `project://${path}`,
            });
        }

        // 2. 作品根下（排除 .nbook 与隐藏目录）的其他 .md 与 *.content 节点正文 index.md。
        const outsideFiles = await listOutsideMarkdownFiles(this.#projectRoot);
        const contentManifestCache = new Map<string, ReadonlyMap<string, ContentManifestNode> | null>();
        const loadContentTree = async (contentRoot: string): Promise<ReadonlyMap<string, ContentManifestNode> | null> => {
            if (contentManifestCache.has(contentRoot)) return contentManifestCache.get(contentRoot)!;
            let tree: ReadonlyMap<string, ContentManifestNode> | null = null;
            try {
                const xml = await readFile(join(this.#projectRoot, contentRoot, CONTENT_MANIFEST), "utf8");
                tree = parseContentTitles(xml);
            } catch {
                tree = null;
            }
            contentManifestCache.set(contentRoot, tree);
            return tree;
        };

        for (const file of outsideFiles) {
            const base = file.path.slice(file.path.lastIndexOf("/") + 1);
            let title = base.slice(0, -3);
            if (file.contentRoot !== null) {
                const tree = await loadContentTree(file.contentRoot);
                if (base === CONTENT_BODY) {
                    const nodeSegments = file.segmentsUnderContent.slice(0, -1);
                    if (nodeSegments.length === 0) {
                        const rootBase = file.contentRoot.slice(file.contentRoot.lastIndexOf("/") + 1);
                        title = rootBase.endsWith(".content") ? rootBase.slice(0, -".content".length) : rootBase;
                    } else {
                        const fromManifest = lookupContentTitle(tree, nodeSegments);
                        title = fromManifest ?? nodeSegments[nodeSegments.length - 1]!;
                    }
                } else {
                    const fromManifest = lookupContentTitle(tree, file.segmentsUnderContent);
                    if (fromManifest !== null) title = fromManifest;
                }
            }
            unarrangedDocs.push({
                kind: "unarranged",
                unitKey: `u:${file.path}`,
                title,
                groupPath: [],
                path: file.path,
                address: `project://${file.path}`,
            });
        }

        unarrangedDocs.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

        const byUnitKey = new Map<string, ChapterLayoutDescriptor>();
        const byChapterId = new Map<string, BinderChapterDescriptor>();
        for (const ch of binderChapters) {
            byUnitKey.set(ch.unitKey, ch);
            byChapterId.set(ch.chapterId, ch);
        }
        for (const doc of unarrangedDocs) {
            byUnitKey.set(doc.unitKey, doc);
        }

        const hash = createHash("sha256");
        for (const ch of binderChapters) {
            hash.update(`${ch.chapterId}|${ch.groupPath.join("/")}|${ch.path ?? ""}\n`);
        }
        for (const doc of unarrangedDocs) {
            hash.update(`u|${doc.path}|${doc.title}\n`);
        }
        const digest = hash.digest("hex").slice(0, 16);

        this.#layout = {
            digest,
            binderGroups: binderNodes,
            binderChapters,
            unarrangedDocs,
            byUnitKey,
            byChapterId,
        };
        this.#layoutDirty = false;
        return this.#layout;
    }

    /** 已知最新磁盘字节与基线哈希时复用或更新缓存的编译散文单元，避免重复词法提取与折叠。 */
    getOrCompileDiskUnit(path: string, baselineHash: string, rawText: string): CompiledProseUnit {
        if (!this.#dirtyPaths.has(path)) {
            const cached = this.#diskCache.get(path);
            if (cached !== undefined && cached.baselineHash === baselineHash) {
                return cached;
            }
        }
        this.#dirtyPaths.delete(path);
        const compiled = createCompiledProseUnit(rawText, baselineHash, this.#dialects());
        this.#diskCache.set(path, compiled);
        return compiled;
    }

    /** 读取指定浏览器客户端对某地址登记的脏稿覆盖记录（用于替换预演按窗口脏稿对齐或识别未结算文档）。 */
    inspectClientOverlay(
        consumerId: string | null,
        address: string,
    ): {readonly state: DirtySnapshotItem["state"]; readonly baselineHash: string | null; readonly compiled: CompiledProseUnit | null} | null {
        if (consumerId === null) return null;
        const entry = this.#overlays.get(consumerId)?.entries.get(address);
        if (entry === undefined) return null;
        return {
            state: entry.state,
            baselineHash: entry.baselineHash,
            compiled: entry.compiled,
        };
    }

    /** 读取指定磁盘路径的编译散文单元（命中内存缓存时零 I/O）。 */
    async readDiskUnit(path: string): Promise<CompiledProseUnit | null> {
        if (!this.#dirtyPaths.has(path)) {
            const cached = this.#diskCache.get(path);
            if (cached !== undefined) return cached;
        }
        this.#dirtyPaths.delete(path);
        const read = await this.#files.read(`project://${path}`);
        if (!read.ok) {
            this.#diskCache.delete(path);
            return null;
        }
        const rawText = decodeUtf8PreservingBom(read.value.bytes);
        if (rawText === null) {
            this.#diskCache.delete(path);
            return null;
        }
        const compiled = createCompiledProseUnit(rawText, read.value.baseline.hash, this.#dialects());
        this.#diskCache.set(path, compiled);
        return compiled;
    }

    /** 解析某文档在指定客户端视角下的有效散文单元（脏稿整章优先覆盖磁盘）。 */
    async resolveEffectiveUnit(
        descriptor: ChapterLayoutDescriptor,
        consumerId: string | null,
    ): Promise<{readonly unit: CompiledProseUnit | null; readonly dirty: boolean; readonly unsettled: boolean}> {
        if (descriptor.path === null || descriptor.address === null) {
            return {unit: null, dirty: false, unsettled: false};
        }
        const overlay = consumerId === null ? undefined : this.#overlays.get(consumerId)?.entries.get(descriptor.address);
        if (overlay !== undefined) {
            if (overlay.state === "dirty" && overlay.compiled !== null) {
                // 若磁盘文件已保存且基线已经不等于脏稿当时的旧基线、同时文本已与磁盘一致，则在下次 syncDirty 清理前仍以最新 dirty 为准；
                // 正常保存后前端在下一次 query 前 syncDirty 会移除已干净的项。
                return {unit: overlay.compiled, dirty: true, unsettled: false};
            }
            if (overlay.state === "unresolved" || overlay.state === "unrepresentable" || overlay.state === "conflict") {
                const disk = await this.readDiskUnit(descriptor.path);
                return {unit: disk, dirty: false, unsettled: true};
            }
        }
        const disk = await this.readDiskUnit(descriptor.path);
        return {unit: disk, dirty: false, unsettled: false};
    }

    /** 按范围过滤选出本次参与扫描的活页夹章节与未编排文稿。 */
    selectScopeUnits(layout: ProjectChapterLayout, scope: SearchScope | undefined): {
        readonly binderUnits: ReadonlyArray<BinderChapterDescriptor>;
        readonly unarrangedUnits: ReadonlyArray<UnarrangedDocDescriptor>;
    } {
        let binderUnits = layout.binderChapters;
        const hasGroupFilter = scope?.groupPath !== undefined && scope.groupPath.length > 0;
        const hasAroundFilter = scope?.aroundChapter !== undefined;

        if (hasGroupFilter) {
            const prefix = scope!.groupPath!;
            binderUnits = binderUnits.filter((ch) => matchesGroupPrefix(ch.groupPath, prefix));
        }
        if (hasAroundFilter) {
            const {chapterId, radius} = scope!.aroundChapter!;
            const center = layout.byChapterId.get(chapterId);
            if (center === undefined) {
                binderUnits = [];
            } else {
                const minNum = Math.max(1, center.chapterNumber - radius);
                const maxNum = center.chapterNumber + radius;
                binderUnits = binderUnits.filter((ch) => ch.chapterNumber >= minNum && ch.chapterNumber <= maxNum);
            }
        }

        const includeUnarranged = (scope?.includeUnarranged ?? true) && !hasGroupFilter && !hasAroundFilter;
        return {
            binderUnits,
            unarrangedUnits: includeUnarranged ? layout.unarrangedDocs : [],
        };
    }

    #queryFingerprint(layout: ProjectChapterLayout, consumerId: string | null, request: SearchQueryRequest): string {
        const dirtyGen = consumerId === null ? 0 : (this.#overlays.get(consumerId)?.generation ?? 0);
        const payload = JSON.stringify({
            layout: layout.digest,
            dirtyGen,
            q: request.query,
            mc: request.matchCase === true,
            ww: request.wholeWord === true,
            rx: request.regex === true,
            sp: request.strictPunctuation === true,
            qm: request.quoteMode ?? "all",
            sc: request.scope ?? null,
            al: request.aliasTerms ?? null,
        });
        return createHash("sha256").update(payload).digest("hex").slice(0, 16);
    }

    async search(
        request: SearchQueryRequest,
        consumerId: string | null,
        signal: AbortSignal,
    ): Promise<ChaptersSearchOutcome> {
        const compiled = compileSearchMatcher({
            query: request.query,
            matchCase: request.matchCase,
            wholeWord: request.wholeWord,
            regex: request.regex,
            strictPunctuation: request.strictPunctuation,
            aliasTerms: request.aliasTerms,
        });
        if (!compiled.ok) return compiled;

        const layout = await this.ensureLayout();
        if (signal.aborted) {
            return {
                ok: true,
                hits: [],
                inlineContexts: [],
                distribution: {totalBinderHits: 0, unarrangedHits: 0, hasCappedChapter: false, countsComplete: false, chapters: [], groups: []},
                nextCursor: null,
                unsettledDocuments: [],
            };
        }

        const fingerprint = this.#queryFingerprint(layout, consumerId, request);
        const {binderUnits, unarrangedUnits} = this.selectScopeUnits(layout, request.scope);
        const orderedUnits: ReadonlyArray<ChapterLayoutDescriptor> = [...binderUnits, ...unarrangedUnits];

        let startUnitIndex = 0;
        let startBlockIndex = 0;
        let startVisibleOffset = 0;

        if (request.cursor !== undefined) {
            const decoded = decodeCursor(request.cursor);
            if (decoded === null || decoded.fingerprint !== fingerprint || decoded.unitIndex > orderedUnits.length) {
                return {ok: false, code: "stale-cursor", detail: "Search cursor is stale or invalid"};
            }
            startUnitIndex = decoded.unitIndex;
            startBlockIndex = decoded.blockIndex;
            startVisibleOffset = decoded.visibleOffset;
        } else if (request.jumpToChapterId !== undefined) {
            const jumpIdx = orderedUnits.findIndex((u) => u.kind === "binder" && u.chapterId === request.jumpToChapterId);
            if (jumpIdx >= 0) {
                startUnitIndex = jumpIdx;
                startBlockIndex = 0;
                startVisibleOffset = 0;
            }
        }

        const quoteMode: SearchQuoteMode = request.quoteMode ?? "all";
        const matcher = compiled.matcher;

        // 收集窗口内所有未结算的打开文档（即便当前不在命中结果中也明确告知）。
        const unsettledSet = new Set<string>();
        if (consumerId !== null) {
            const overlayState = this.#overlays.get(consumerId);
            if (overlayState !== undefined) {
                for (const entry of overlayState.entries.values()) {
                    if (entry.state === "unresolved" || entry.state === "unrepresentable" || entry.state === "conflict") {
                        unsettledSet.add(entry.address);
                    }
                }
            }
        }

        // ==================== Pass 1: 全书纯整数分片计数 ====================
        const chapterSlots: ChapterDistributionSlot[] = [];
        const groupMap = new Map<string, GroupDistributionSummary & {chapterCount: number; hitCount: number; capped: boolean}>();
        let totalBinderHits = 0;
        let unarrangedHits = 0;
        let hasCappedChapter = false;
        const unitHitCounts = new Array<number>(orderedUnits.length).fill(0);

        // 当启用设定别名扩展时，顺便在 Pass 1 累计各别名的全书命中数，供别名芯片展示精确计数。
        const aliasTerms = (request.aliasTerms ?? []).filter((term) => term.length > 0);
        const aliasCounts: Record<string, number> | null = aliasTerms.length > 0
            ? Object.fromEntries(aliasTerms.map((term) => [term, 0]))
            : null;
        const foldedAliasToCanonical = aliasTerms.length > 0
            ? new Map(aliasTerms.map((term) => [foldText1To1(term, matcher.foldOptions), term] as const))
            : null;

        let sliceStart = performance.now();
        let scannedSinceYield = 0;

        for (let uIdx = 0; uIdx < orderedUnits.length; uIdx += 1) {
            if (signal.aborted) {
                return {
                    ok: true,
                    hits: [],
                    inlineContexts: [],
                    distribution: {
                        totalBinderHits,
                        unarrangedHits,
                        hasCappedChapter,
                        countsComplete: false,
                        chapters: chapterSlots,
                        groups: [...groupMap.values()],
                        ...(aliasCounts === null ? {} : {aliasCounts}),
                    },
                    nextCursor: null,
                    unsettledDocuments: [...unsettledSet],
                };
            }

            const descriptor = orderedUnits[uIdx]!;
            if (descriptor.kind === "binder" && descriptor.path === null) {
                // 无文件空章占槽（输出 5）。
                chapterSlots.push({
                    chapterId: descriptor.chapterId,
                    chapterNumber: descriptor.chapterNumber,
                    chapterTitle: descriptor.chapterTitle,
                    groupPath: [...descriptor.groupPath],
                    count: 0,
                    capped: false,
                    missingFile: true,
                    dirty: false,
                    wordCount: 0,
                    paragraphCount: 0,
                });
                this.#accumulateGroup(groupMap, descriptor.groupPath, 0, false);
                continue;
            }

            const resolved = await this.resolveEffectiveUnit(descriptor, consumerId);
            if (resolved.unsettled && descriptor.address !== null) unsettledSet.add(descriptor.address);

            let count = 0;
            let capped = false;
            if (resolved.unit !== null) {
                const counted = this.#countUnit(
                    resolved.unit,
                    matcher,
                    quoteMode,
                    descriptor.kind === "binder" ? aliasCounts : null,
                    descriptor.kind === "binder" ? foldedAliasToCanonical : null,
                );
                count = counted.count;
                capped = counted.capped;
            }
            unitHitCounts[uIdx] = count;

            if (descriptor.kind === "binder") {
                totalBinderHits += count;
                if (capped) hasCappedChapter = true;
                chapterSlots.push({
                    chapterId: descriptor.chapterId,
                    chapterNumber: descriptor.chapterNumber,
                    chapterTitle: descriptor.chapterTitle,
                    groupPath: [...descriptor.groupPath],
                    count,
                    capped,
                    missingFile: resolved.unit === null,
                    dirty: resolved.dirty,
                    ...(resolved.unit === null
                        ? {wordCount: 0, paragraphCount: 0}
                        : {wordCount: resolved.unit.wordCount(), paragraphCount: resolved.unit.prose.blocks.length}),
                });
                this.#accumulateGroup(groupMap, descriptor.groupPath, count, capped);
            } else {
                unarrangedHits += count;
            }

            scannedSinceYield += 1;
            if (scannedSinceYield >= YIELD_CHAPTER_INTERVAL || performance.now() - sliceStart >= YIELD_TIME_BUDGET_MS) {
                scannedSinceYield = 0;
                await yieldEventLoop();
                sliceStart = performance.now();
            }
        }

        const distribution: SearchDistribution = {
            totalBinderHits,
            unarrangedHits,
            hasCappedChapter,
            countsComplete: !signal.aborted,
            chapters: chapterSlots,
            groups: [...groupMap.values()],
            ...(aliasCounts === null ? {} : {aliasCounts}),
        };

        // ==================== Pass 2: 从游标惰性物化当页命中与前 5 条语境 ====================
        const pageLimit = Math.min(SEARCH_PAGE_MAX_HITS, Math.max(1, request.limit ?? SEARCH_PAGE_MAX_HITS));
        const hits: SearchHit[] = [];
        const inlineContexts: SearchHitContext[] = [];
        let nextCursor: string | null = null;

        outer: for (let uIdx = startUnitIndex; uIdx < orderedUnits.length; uIdx += 1) {
            if (signal.aborted) break;
            // Pass 1 已知本章 0 命中时直接跳过，无需任何物化开销！
            if (unitHitCounts[uIdx] === 0) continue;

            const descriptor = orderedUnits[uIdx]!;
            if (descriptor.path === null || descriptor.address === null) continue;
            const resolved = await this.resolveEffectiveUnit(descriptor, consumerId);
            if (resolved.unit === null) continue;

            const blocks = resolved.unit.prose.blocks;
            const foldedBlocks = resolved.unit.foldedBlocks(matcher.foldOptions);
            const quoteMaps = resolved.unit.quoteMaps();
            const firstBlock = uIdx === startUnitIndex ? startBlockIndex : 0;

            for (let bIdx = firstBlock; bIdx < blocks.length; bIdx += 1) {
                const block = blocks[bIdx]!;
                const folded = foldedBlocks[bIdx]!;
                const fromOffset = uIdx === startUnitIndex && bIdx === startBlockIndex ? startVisibleOffset : 0;
                if (fromOffset > block.visibleText.length) continue;

                const quoteMap = quoteMaps[bIdx]!;
                const predicate = quoteMode === "all" ? undefined : (s: number, e: number) => matchesQuoteMode(quoteMap, s, e, quoteMode);
                // 多取 1 条用来准确判定本块内是否还有剩余命中（决定 nextCursor）。
                const remainingSlots = pageLimit - hits.length;
                const spans = matcher.findInBlock(block.visibleText, folded, {
                    fromOffset,
                    limit: remainingSlots + 1,
                    predicate,
                });

                for (let sIdx = 0; sIdx < spans.length; sIdx += 1) {
                    const span = spans[sIdx]!;
                    if (hits.length >= pageLimit) {
                        nextCursor = encodeCursor({
                            fingerprint,
                            unitIndex: uIdx,
                            blockIndex: bIdx,
                            visibleOffset: span.start,
                        });
                        break outer;
                    }

                    const quoteKind = classifyHitQuoteMode(quoteMap, span.start, span.end);
                    const hit = this.#materializeChapterHit({
                        fingerprint,
                        unitIndex: uIdx,
                        descriptor,
                        rawText: resolved.unit.rawText,
                        block,
                        visibleStart: span.start,
                        visibleEnd: span.end,
                        zeroWidth: span.zeroWidth,
                        dirty: resolved.dirty,
                        forceReadOnly: matcher.forceReadOnly,
                        matchCase: request.matchCase === true,
                        quoteKind,
                    });
                    hits.push(hit);

                    if (inlineContexts.length < SEARCH_INLINE_CONTEXT_HITS) {
                        inlineContexts.push(
                            buildThreeParagraphContext(
                                hit.hitId,
                                bIdx > 0 ? blocks[bIdx - 1]!.visibleText : null,
                                block.visibleText,
                                bIdx + 1 < blocks.length ? blocks[bIdx + 1]!.visibleText : null,
                                span.start,
                                span.end,
                            ),
                        );
                    }
                }
            }
        }

        // 若当页正好在某块末尾填满 `pageLimit`，向后看后面还有没有非零命中的章节设置 nextCursor。
        if (nextCursor === null && hits.length >= pageLimit) {
            const lastHit = hits[hits.length - 1]!;
            const candidate = cursorAfterChapterHit(lastHit, null);
            if (candidate !== null) {
                const decoded = decodeCursor(candidate)!;
                if (await this.#hasMoreFrom(orderedUnits, unitHitCounts, decoded, consumerId, matcher, quoteMode)) {
                    nextCursor = candidate;
                }
            }
        }

        return {
            ok: true,
            hits,
            inlineContexts,
            distribution,
            nextCursor,
            unsettledDocuments: [...unsettledSet],
        };
    }

    /** 按 `hitId` 实时读取前后三段可见语境（支持脏稿覆盖，输出 9、10）。 */
    async readContexts(hitIds: ReadonlyArray<string>, consumerId: string | null): Promise<ReadonlyArray<SearchHitContext>> {
        const layout = await this.ensureLayout();
        const orderedUnits: ReadonlyArray<ChapterLayoutDescriptor> = [...layout.binderChapters, ...layout.unarrangedDocs];
        const out: SearchHitContext[] = [];

        for (const hitId of hitIds) {
            const parsed = parseChapterHitId(hitId);
            if (parsed === null) continue;
            const descriptor = parsed.unitKey !== null
                ? layout.byUnitKey.get(parsed.unitKey)
                : orderedUnits[parsed.unitIndex];
            if (descriptor === undefined) continue;
            const resolved = await this.resolveEffectiveUnit(descriptor, consumerId);
            if (resolved.unit === null) continue;
            const blocks = resolved.unit.prose.blocks;
            const block = blocks[parsed.blockIndex];
            if (block === undefined) continue;
            out.push(
                buildThreeParagraphContext(
                    hitId,
                    parsed.blockIndex > 0 ? blocks[parsed.blockIndex - 1]!.visibleText : null,
                    block.visibleText,
                    parsed.blockIndex + 1 < blocks.length ? blocks[parsed.blockIndex + 1]!.visibleText : null,
                    parsed.visibleStart,
                    parsed.visibleEnd,
                ),
            );
        }
        return out;
    }

    #countUnit(
        unit: CompiledProseUnit,
        matcher: CompiledSearchMatcher,
        quoteMode: SearchQuoteMode,
        aliasCounts: Record<string, number> | null,
        foldedAliasToCanonical: ReadonlyMap<string, string> | null,
    ): {readonly count: number; readonly capped: boolean} {
        const blocks = unit.prose.blocks;
        const foldedBlocks = unit.foldedBlocks(matcher.foldOptions);
        const quoteMaps = quoteMode === "all" ? null : unit.quoteMaps();
        let total = 0;
        for (let bIdx = 0; bIdx < blocks.length; bIdx += 1) {
            const remainingCap = SEARCH_CHAPTER_COUNT_CAP - total;
            const quoteMap = quoteMaps === null ? null : quoteMaps[bIdx]!;
            const predicate = quoteMap === null ? undefined : (s: number, e: number) => matchesQuoteMode(quoteMap, s, e, quoteMode);
            const foldedBlock = foldedBlocks[bIdx]!;
            const onMatch = aliasCounts !== null && foldedAliasToCanonical !== null
                ? (start: number, end: number) => {
                      const canonical = foldedAliasToCanonical.get(foldedBlock.slice(start, end));
                      if (canonical !== undefined) {
                          aliasCounts[canonical] = (aliasCounts[canonical] ?? 0) + 1;
                      }
                  }
                : undefined;
            const blockRes = matcher.countInBlock(blocks[bIdx]!.visibleText, foldedBlock, {
                cap: remainingCap,
                predicate,
                onMatch,
            });
            total += blockRes.count;
            if (blockRes.capped || total >= SEARCH_CHAPTER_COUNT_CAP) {
                return {count: SEARCH_CHAPTER_COUNT_CAP, capped: true};
            }
        }
        return {count: total, capped: false};
    }

    #accumulateGroup(
        groupMap: Map<string, GroupDistributionSummary & {chapterCount: number; hitCount: number; capped: boolean}>,
        groupPath: ReadonlyArray<string>,
        count: number,
        capped: boolean,
    ): void {
        if (groupPath.length === 0) return;
        const topGroup = [groupPath[0]!];
        const key = topGroup[0]!;
        const existing = groupMap.get(key);
        if (existing === undefined) {
            groupMap.set(key, {groupPath: topGroup, chapterCount: 1, hitCount: count, capped});
        } else {
            existing.chapterCount += 1;
            existing.hitCount += count;
            if (capped) existing.capped = true;
        }
    }

    async #hasMoreFrom(
        orderedUnits: ReadonlyArray<ChapterLayoutDescriptor>,
        unitHitCounts: ReadonlyArray<number>,
        pos: ChaptersCursorPosition,
        consumerId: string | null,
        matcher: CompiledSearchMatcher,
        quoteMode: SearchQuoteMode,
    ): Promise<boolean> {
        for (let uIdx = pos.unitIndex; uIdx < orderedUnits.length; uIdx += 1) {
            if (unitHitCounts[uIdx] === 0) continue;
            if (uIdx > pos.unitIndex) return true;
            const descriptor = orderedUnits[uIdx]!;
            const resolved = await this.resolveEffectiveUnit(descriptor, consumerId);
            if (resolved.unit === null) continue;
            const blocks = resolved.unit.prose.blocks;
            const foldedBlocks = resolved.unit.foldedBlocks(matcher.foldOptions);
            const quoteMaps = quoteMode === "all" ? null : resolved.unit.quoteMaps();
            for (let bIdx = pos.blockIndex; bIdx < blocks.length; bIdx += 1) {
                const fromOffset = bIdx === pos.blockIndex ? pos.visibleOffset : 0;
                const quoteMap = quoteMaps === null ? null : quoteMaps[bIdx]!;
                const predicate = quoteMap === null ? undefined : (s: number, e: number) => matchesQuoteMode(quoteMap, s, e, quoteMode);
                const found = matcher.findInBlock(blocks[bIdx]!.visibleText, foldedBlocks[bIdx]!, {
                    fromOffset,
                    limit: 1,
                    predicate,
                });
                if (found.length > 0) return true;
            }
        }
        return false;
    }

    #materializeChapterHit(input: {
        readonly fingerprint: string;
        readonly unitIndex: number;
        readonly descriptor: ChapterLayoutDescriptor;
        readonly rawText: string;
        readonly block: ProseBlock;
        readonly visibleStart: number;
        readonly visibleEnd: number;
        readonly zeroWidth: boolean;
        readonly dirty: boolean;
        readonly forceReadOnly: boolean;
        readonly matchCase: boolean;
        readonly quoteKind: HitQuoteClassification;
    }): SearchHit {
        const {
            fingerprint,
            unitIndex,
            descriptor,
            rawText,
            block,
            visibleStart,
            visibleEnd,
            zeroWidth,
            dirty,
            forceReadOnly,
            matchCase,
            quoteKind,
        } = input;
        const rawMatchedText = block.visibleText.slice(visibleStart, visibleEnd);
        const matchedText = rawMatchedText.length <= SEARCH_SNIPPET_MAX_CHARS
            ? rawMatchedText
            : rawMatchedText.slice(0, SEARCH_SNIPPET_MAX_CHARS);
        const rawSpan = zeroWidth
            ? {rawStart: block.rawStart, rawEnd: block.rawStart, replaceable: false as const, nonReplaceableReason: "crosses-markup" as const}
            : resolveVisibleSpanToRaw(rawText, block, visibleStart, visibleEnd);

        const inBinder = descriptor.kind === "binder";
        let replaceable = false;
        let nonReplaceableReason: "crosses-markup" | "zero-width" | "alias-expansion" | "unarranged" | undefined;
        if (!inBinder) {
            nonReplaceableReason = "unarranged";
        } else if (forceReadOnly) {
            nonReplaceableReason = "alias-expansion";
        } else if (zeroWidth) {
            nonReplaceableReason = "zero-width";
        } else if (!rawSpan.replaceable) {
            nonReplaceableReason = rawSpan.nonReplaceableReason;
        } else {
            replaceable = true;
        }

        const bounded = buildBoundedSnippet(block.visibleText, visibleStart, visibleEnd);
        const hitId = [
            "ch",
            fingerprint,
            String(unitIndex),
            encodeURIComponent(descriptor.unitKey),
            String(block.index),
            String(visibleStart),
            String(visibleEnd),
            String(rawSpan.rawStart),
            String(rawSpan.rawEnd),
        ].join(":");
        const replaceHitId = descriptor.kind === "binder" && replaceable
            ? formatReplaceHitId(descriptor.chapterId, rawSpan.rawStart, rawSpan.rawEnd)
            : undefined;
        const address = descriptor.address!;
        const path = descriptor.path!;
        const title = descriptor.kind === "binder"
            ? `第 ${String(descriptor.chapterNumber)} 章 · ${descriptor.chapterTitle}`
            : descriptor.title;
        const subtitle = descriptor.kind === "binder"
            ? (descriptor.groupPath.length > 0 ? descriptor.groupPath.join(" / ") : undefined)
            : "未编排文稿";

        return {
            hitId,
            providerId: CHAPTERS_SEARCH_PROVIDER_ID,
            domain: SEARCH_DOMAIN_CHAPTERS,
            title,
            ...(subtitle === undefined ? {} : {subtitle}),
            snippet: bounded.snippet,
            matchRanges: [...bounded.matchRanges],
            replaceable,
            target: {
                kind: "document",
                address,
                reveal: {
                    kind: "hit",
                    rawStart: rawSpan.rawStart,
                    rawEnd: rawSpan.rawEnd,
                    ...(matchedText.length > 0 ? {matchedText} : {}),
                    matchCase,
                },
            },
            meta: {
                kind: "chapter",
                inBinder,
                ...(descriptor.kind === "binder" ? {chapterId: descriptor.chapterId, chapterNumber: descriptor.chapterNumber} : {}),
                chapterTitle: descriptor.kind === "binder" ? descriptor.chapterTitle : descriptor.title,
                groupPath: [...descriptor.groupPath],
                address,
                path,
                blockIndex: block.index,
                rawStart: rawSpan.rawStart,
                rawEnd: rawSpan.rawEnd,
                matchedText,
                dirty,
                ...(replaceHitId === undefined ? {} : {replaceHitId}),
                ...(nonReplaceableReason === undefined ? {} : {nonReplaceableReason}),
                quoteKind,
            },
        };
    }
}
