/**
 * 剧情插件管理的活页夹章卷操作（docs/specs/plot/beats.md 输出 17、docs/specs/workspace/folder-kinds.md）。
 *
 * 负责 `manuscripts.binder/binder.xml` 与空白章节文件名的跨进程加锁读写、安全删章/删卷预检与撤销补偿：
 * - 完整保留 `<chapter line>` 与 `<segment from line/>` 等世界线声明；
 * - 删章拒收含非空正文或含生效正文讲述的章（`chapter-not-empty`）；删卷拒收仍含章的卷（`volume-not-empty`）；
 * - 每次写入返回前后 `binder.xml` 字节与文件补偿指令，供浏览器撤销栈按相反顺序精确补偿；
 * - 写入完成后主动调用 `canon.reloadBinder()` 立刻同步世界服务的章序与标题，不等待文件监视去抖。
 * - 作者在资源管理器里新建、移动、改名章节文件时，`followFiles` 把清单跟上（folder-kinds.md 的活页夹清单）：章的编号是它的身份，
 *   文件名里没有编号或编号被别的章占着时改文件名，不改别人的编号；子文件夹对应同名的卷。
 *
 * 这里的文件名都相对活页夹目录，挪进子文件夹的带上文件夹（`第二卷/00012-标题.md`）。
 */

import {mkdir, readdir, readFile, rename, rm, writeFile} from "node:fs/promises";
import {join, posix} from "node:path";

import {MAIN_LINE} from "@notnotype/nb-canon/schema";
import {holdLock} from "@notnotype/nb-file-lock";
import {XMLParser, XMLValidator} from "fast-xml-parser";

import {BINDER_DIR, BINDER_NAME_MAX_BYTES, binderNameBytes, binderPathVisible, chapterFileName, chapterFilePrefix, chapterOfFile, chapterTitleOfFile, freeOrdinalName} from "nbook/plugins/canon/shared/contracts";
import type {CanonProject} from "nbook/plugins/canon/shared/contracts";

import {effectiveTellings} from "../core/change-index";
import type {BinderFileUndo, BinderMutationResult} from "../shared/beats";

const BINDER_MANIFEST = "binder.xml";
const BINDER_LOCK = "binder.lock";

const parser = new XMLParser({
    preserveOrder: true,
    ignoreAttributes: false,
    attributeNamePrefix: "",
    parseAttributeValue: false,
    parseTagValue: false,
    ignoreDeclaration: true,
    commentPropName: "#comment",
});

interface BinderSegment {
    readonly from: string;
    readonly line: string;
}

interface BinderChapterNode {
    readonly kind: "chapter";
    readonly id: string;
    title?: string;
    /** 讲哪条世界线；主线不写。 */
    line?: string;
    readonly segments: readonly BinderSegment[];
}

interface BinderGroupNode {
    readonly kind: "group";
    title: string;
    children: BinderItem[];
}

type BinderItem = BinderChapterNode | BinderGroupNode;

interface BinderDoc {
    nextId: number;
    items: BinderItem[];
}

type OrderedNode = Record<string, unknown>;

export type BinderResult<T> =
    | {readonly ok: true; readonly value: T}
    | {readonly ok: false; readonly code: string; readonly detail?: string};

function tagOf(node: OrderedNode): string {
    return Object.keys(node).find((key) => key !== ":@") ?? "";
}

function escapeAttr(value: string): string {
    return value
        .replace(/&/gu, "&amp;")
        .replace(/"/gu, "&quot;")
        .replace(/</gu, "&lt;")
        .replace(/>/gu, "&gt;");
}

function sanitizeFileTitle(raw: string): string {
    return raw.trim().replace(/[\\/:*?"<>|\x00-\x1f]/gu, "_");
}

/** 名字占的字节超过文件名放得下的：当场说，不让写文件时报 `ENAMETOOLONG`。 */
const nameTooLong = (title: string): {readonly ok: false; readonly code: string; readonly detail: string} | null =>
    binderNameBytes(title) > BINDER_NAME_MAX_BYTES ? {ok: false, code: "name-too-long", detail: `名字太长，最多 ${String(Math.floor(BINDER_NAME_MAX_BYTES / 3))} 个汉字`} : null;

/** 资源管理器里的一次变化：`path` 是现在的位置，`from` 是改名、移动前的；都相对作品根目录。 */
export interface BinderFileChange {
    readonly path: string;
    readonly from: string | null;
}

/** 作品根目录下的路径相对活页夹目录的那一段；不在活页夹里（或是活页夹自己、隐藏的）为 null。 */
function insideBinder(path: string | null): string | null {
    if (path === null || !path.startsWith(`${BINDER_DIR}/`)) return null;
    const inner = path.slice(BINDER_DIR.length + 1);
    return binderPathVisible(inner) ? inner : null;
}

/** 文件所在的子文件夹的名字（紧挨着它的那一层）；直接放在活页夹里为 null。 */
function folderOf(path: string): string | null {
    const directory = posix.dirname(path);
    return directory === "." ? null : posix.basename(directory);
}

function buildChapterFileName(chapterId: string, title: string): string {
    return `${chapterFilePrefix(chapterId)}${sanitizeFileTitle(title)}.md`;
}

function maxChapterIdIn(items: readonly BinderItem[]): number {
    let max = 0;
    for (const item of items) {
        if (item.kind === "chapter") {
            const n = Number(item.id);
            if (Number.isInteger(n) && n > max) max = n;
        } else {
            const childMax = maxChapterIdIn(item.children);
            if (childMax > max) max = childMax;
        }
    }
    return max;
}

function parseDoc(xml: string | null): BinderResult<BinderDoc> {
    if (xml === null || xml.trim() === "") {
        return {ok: true, value: {nextId: 1, items: []}};
    }
    const valid = XMLValidator.validate(xml);
    if (valid !== true) {
        return {ok: false, code: "binder-invalid", detail: `第 ${String(valid.err.line)} 行：${valid.err.msg}`};
    }
    let roots: OrderedNode[];
    try {
        roots = (parser.parse(xml) as OrderedNode[]).filter((node) => !Object.hasOwn(node, "#comment") && !Object.hasOwn(node, "#text"));
    } catch (error) {
        return {ok: false, code: "binder-invalid", detail: error instanceof Error ? error.message : String(error)};
    }
    if (roots.length !== 1 || tagOf(roots[0]!) !== "binder") {
        return {ok: false, code: "binder-invalid", detail: "根元素必须是唯一的 <binder>"};
    }
    const rootNode = roots[0]!;
    const rootAttrs = (rootNode[":@"] ?? {}) as Record<string, string>;
    const seen = new Set<string>();

    const parseItems = (rawChildren: OrderedNode[]): BinderResult<BinderItem[]> => {
        const out: BinderItem[] = [];
        for (const child of rawChildren) {
            if (Object.hasOwn(child, "#comment")) continue;
            if (Object.hasOwn(child, "#text")) return {ok: false, code: "binder-invalid", detail: "清单里不能有文本"};
            const tag = tagOf(child);
            const attrs = (child[":@"] ?? {}) as Record<string, string>;
            if (tag === "group") {
                const sub = parseItems((child[tag] ?? []) as OrderedNode[]);
                if (!sub.ok) return sub;
                out.push({kind: "group", title: attrs.title ?? "", children: sub.value});
                continue;
            }
            if (tag !== "chapter") {
                return {ok: false, code: "binder-invalid", detail: `清单里不能有 <${tag}>`};
            }
            const id = attrs.id;
            if (id === undefined || !/^[1-9]\d*$/u.test(id)) {
                return {ok: false, code: "binder-invalid", detail: `<chapter> 的 id 必须是正整数`};
            }
            if (seen.has(id)) {
                return {ok: false, code: "binder-invalid", detail: `章节编号 ${id} 重复`};
            }
            seen.add(id);
            const segments: BinderSegment[] = [];
            for (const grand of (child[tag] ?? []) as OrderedNode[]) {
                if (Object.hasOwn(grand, "#comment")) continue;
                if (Object.hasOwn(grand, "#text")) return {ok: false, code: "binder-invalid", detail: `<chapter id="${id}"> 里不能有文本`};
                if (tagOf(grand) !== "segment") return {ok: false, code: "binder-invalid", detail: `<chapter> 里只能有 <segment>`};
                const segAttrs = (grand[":@"] ?? {}) as Record<string, string>;
                if (!segAttrs.from || !segAttrs.line) return {ok: false, code: "binder-invalid", detail: `<segment> 缺少 from 或 line`};
                segments.push({from: segAttrs.from, line: segAttrs.line});
            }
            out.push({
                kind: "chapter",
                id,
                ...(attrs.title === undefined ? {} : {title: attrs.title}),
                ...(attrs.line === undefined ? {} : {line: attrs.line}),
                segments,
            });
        }
        return {ok: true, value: out};
    };

    const parsed = parseItems((rootNode.binder ?? []) as OrderedNode[]);
    if (!parsed.ok) return parsed;
    const rawNext = Number(rootAttrs.nextId);
    const minNext = maxChapterIdIn(parsed.value) + 1;
    const nextId = Number.isInteger(rawNext) && rawNext >= minNext ? rawNext : minNext;
    return {ok: true, value: {nextId, items: parsed.value}};
}

function serializeItems(items: readonly BinderItem[], indent: string): string[] {
    const lines: string[] = [];
    for (const item of items) {
        if (item.kind === "group") {
            const titleAttr = ` title="${escapeAttr(item.title)}"`;
            if (item.children.length === 0) {
                lines.push(`${indent}<group${titleAttr}/>`);
            } else {
                lines.push(`${indent}<group${titleAttr}>`);
                lines.push(...serializeItems(item.children, `${indent}  `));
                lines.push(`${indent}</group>`);
            }
            continue;
        }
        let attrs = ` id="${escapeAttr(item.id)}"`;
        if (item.title !== undefined && item.title !== "") attrs += ` title="${escapeAttr(item.title)}"`;
        if (item.line !== undefined && item.line !== "") attrs += ` line="${escapeAttr(item.line)}"`;
        if (item.segments.length === 0) {
            lines.push(`${indent}<chapter${attrs}/>`);
        } else {
            lines.push(`${indent}<chapter${attrs}>`);
            for (const seg of item.segments) {
                lines.push(`${indent}  <segment from="${escapeAttr(seg.from)}" line="${escapeAttr(seg.line)}"/>`);
            }
            lines.push(`${indent}</chapter>`);
        }
    }
    return lines;
}

function serializeDoc(doc: BinderDoc): string {
    const body = serializeItems(doc.items, "  ");
    if (body.length === 0) return `<binder nextId="${String(doc.nextId)}"/>\n`;
    return `<binder nextId="${String(doc.nextId)}">\n${body.join("\n")}\n</binder>\n`;
}

function collectGroups(items: readonly BinderItem[]): BinderGroupNode[] {
    const out: BinderGroupNode[] = [];
    const walk = (list: readonly BinderItem[]) => {
        for (const item of list) {
            if (item.kind === "group") {
                out.push(item);
                walk(item.children);
            }
        }
    };
    walk(items);
    return out;
}

function collectChapters(items: readonly BinderItem[]): BinderChapterNode[] {
    const out: BinderChapterNode[] = [];
    const walk = (list: readonly BinderItem[]) => {
        for (const item of list) {
            if (item.kind === "chapter") out.push(item);
            else walk(item.children);
        }
    };
    walk(items);
    return out;
}

function hasAnyChapter(items: readonly BinderItem[]): boolean {
    for (const item of items) {
        if (item.kind === "chapter") return true;
        if (hasAnyChapter(item.children)) return true;
    }
    return false;
}

function findChapterLocation(items: BinderItem[], chapterId: string): {list: BinderItem[]; index: number; node: BinderChapterNode} | null {
    for (let i = 0; i < items.length; i += 1) {
        const item = items[i]!;
        if (item.kind === "chapter" && item.id === chapterId) return {list: items, index: i, node: item};
        if (item.kind === "group") {
            const nested = findChapterLocation(item.children, chapterId);
            if (nested !== null) return nested;
        }
    }
    return null;
}

function findGroupParent(items: BinderItem[], target: BinderGroupNode): {list: BinderItem[]; index: number} | null {
    for (let i = 0; i < items.length; i += 1) {
        const item = items[i]!;
        if (item === target) return {list: items, index: i};
        if (item.kind === "group") {
            const nested = findGroupParent(item.children, target);
            if (nested !== null) return nested;
        }
    }
    return null;
}

/** 若清单目前只有根级章节而无 `<group>`，把它收进一个默认「正文」卷，与前端 `projectChaptersAndVolumes` 保持一一对应。 */
function ensureExplicitGroups(doc: BinderDoc): BinderGroupNode[] {
    const existing = collectGroups(doc.items);
    if (existing.length > 0) return existing;
    if (doc.items.length === 0) return [];
    const wrapped: BinderGroupNode = {kind: "group", title: "正文", children: doc.items};
    doc.items = [wrapped];
    return [wrapped];
}

export class BinderManager {
    #tail: Promise<unknown> = Promise.resolve();
    #tmpSeq = 0;

    constructor(
        private readonly projectRoot: string,
        private readonly canon: Pick<CanonProject, "snapshot" | "reloadBinder">,
        private readonly warn: (event: string, detail: string) => void,
        /**
         * 替作者给章节文件补编号时怎么改名：产品里经文件服务，编辑器里开着的标签才跟得过去；缺省直接改磁盘。两个路径同目录、相对
         * 活页夹目录；返回改成了没有。
         */
        private readonly renameFile: (from: string, to: string) => Promise<boolean> = async (from, to) => {
            await rename(join(projectRoot, BINDER_DIR, from), join(projectRoot, BINDER_DIR, to));
            return true;
        },
    ) {}

    get #binderDir(): string {
        return join(this.projectRoot, BINDER_DIR);
    }

    get #manifestPath(): string {
        return join(this.#binderDir, BINDER_MANIFEST);
    }

    get #lockPath(): string {
        return join(this.projectRoot, ".nbook", "locks", BINDER_LOCK);
    }

    #queued<R>(work: () => Promise<R>): Promise<R> {
        const run = this.#tail.then(work, work);
        this.#tail = run.catch(() => undefined);
        return run;
    }

    async #withLock<R>(work: () => Promise<BinderResult<R>>): Promise<BinderResult<R>> {
        return this.#queued(async () => {
            await mkdir(join(this.projectRoot, ".nbook", "locks"), {recursive: true});
            const held = await holdLock(this.#lockPath, (event, error) => this.warn(`plot.binder.${event}`, String(error)));
            if (!held.ok) {
                return {ok: false, code: "busy", detail: held.reason === "failed" ? held.detail : "活页夹正被占用，请稍后再试"};
            }
            try {
                return await work();
            } finally {
                await held.lock.release();
            }
        });
    }

    async #readManifestRaw(): Promise<BinderResult<string | null>> {
        try {
            const text = await readFile(this.#manifestPath, "utf8");
            return {ok: true, value: text};
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") return {ok: true, value: null};
            return {ok: false, code: "io-failed", detail: error instanceof Error ? error.message : String(error)};
        }
    }

    async #writeManifestRaw(xml: string | null): Promise<BinderResult<void>> {
        try {
            if (xml === null) {
                await rm(this.#manifestPath, {force: true});
                return {ok: true, value: undefined};
            }
            await mkdir(this.#binderDir, {recursive: true});
            const tmp = `${this.#manifestPath}.${String(process.pid)}.${String(++this.#tmpSeq)}.tmp`;
            await writeFile(tmp, xml, "utf8");
            await rename(tmp, this.#manifestPath);
            return {ok: true, value: undefined};
        } catch (error) {
            return {ok: false, code: "io-failed", detail: error instanceof Error ? error.message : String(error)};
        }
    }

    /** 活页夹里的文件，路径相对活页夹目录；不跟链接、不看隐藏的。目录不在时为空。 */
    async #files(): Promise<string[]> {
        const found: string[] = [];
        const walk = async (directory: string): Promise<void> => {
            let entries;
            try {
                entries = await readdir(join(this.#binderDir, directory), {withFileTypes: true});
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
                throw error;
            }
            for (const entry of entries) {
                const path = directory === "" ? entry.name : `${directory}/${entry.name}`;
                if (!binderPathVisible(path)) continue;
                if (entry.isDirectory()) await walk(path);
                else if (entry.isFile()) found.push(path);
            }
        };
        await walk("");
        return found;
    }

    async #findChapterFile(chapterId: string): Promise<string | null> {
        return chapterFileName(await this.#files(), chapterId) ?? null;
    }

    async #chapterHasProse(chapterId: string): Promise<{readonly hasProse: boolean; readonly filename: string | null}> {
        const filename = await this.#findChapterFile(chapterId);
        if (filename === null) return {hasProse: false, filename: null};
        try {
            const text = await readFile(join(this.#binderDir, filename), "utf8");
            return {hasProse: text.trim().length > 0, filename};
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") return {hasProse: false, filename: null};
            throw error;
        }
    }

    async #chapterHasEffectiveWrittenTelling(chapterId: string): Promise<boolean> {
        const snapshot = await this.canon.snapshot();
        if ("code" in snapshot) return false;
        return effectiveTellings(snapshot.view).some(
            (item) => item.owner.kind === "change" && item.telling.chapter === chapterId && item.telling.source === "chapter" && item.located.kind === "found",
        );
    }

    async #checkDeletableUnlocked(doc: BinderDoc, chapterId: string): Promise<BinderResult<{readonly filename: string | null}>> {
        if (findChapterLocation(doc.items, chapterId) === null) {
            return {ok: false, code: "not-found", detail: `找不到第 ${chapterId} 章`};
        }
        const prose = await this.#chapterHasProse(chapterId);
        if (prose.hasProse) {
            return {ok: false, code: "chapter-not-empty", detail: "这一章已有正文，不能删除"};
        }
        if (await this.#chapterHasEffectiveWrittenTelling(chapterId)) {
            return {ok: false, code: "chapter-not-empty", detail: "这一章有已写进正文的讲述，不能删除"};
        }
        return {ok: true, value: {filename: prose.filename}};
    }

    async #syncCanon(): Promise<void> {
        try {
            await this.canon.reloadBinder?.();
        } catch (error) {
            this.warn("plot.binder.reload-failed", error instanceof Error ? error.message : String(error));
        }
    }

    async checkChapterDeletable(chapterId: string): Promise<BinderResult<{readonly deletable: true}>> {
        return this.#withLock(async () => {
            const raw = await this.#readManifestRaw();
            if (!raw.ok) return raw;
            const parsed = parseDoc(raw.value);
            if (!parsed.ok) return parsed;
            const checked = await this.#checkDeletableUnlocked(parsed.value, chapterId);
            if (!checked.ok) return checked;
            return {ok: true, value: {deletable: true as const}};
        });
    }

    async createChapter(input: {
        readonly title?: string;
        readonly volumeIndex?: number | null;
        readonly afterChapterId?: string | null;
        readonly beforeChapterId?: string | null;
        /** 建好就讲哪条线；不给是主线。 */
        readonly line?: string;
    }): Promise<BinderResult<BinderMutationResult>> {
        const given = (input.title ?? "").trim();
        const long = nameTooLong(given);
        if (long !== null) return long;
        return this.#withLock(async () => {
            const line = await this.#lineOf(input.line);
            if (!line.ok) return line;
            const raw = await this.#readManifestRaw();
            if (!raw.ok) return raw;
            const parsed = parseDoc(raw.value);
            if (!parsed.ok) return parsed;
            const doc = parsed.value;

            const existingChapters = collectChapters(doc.items);
            const files = await this.#files();
            const id = this.#nextId(doc, files);
            // 章名以文件名为准，清单里的 `title` 可能是旧的（与世界服务给章表的标题同一个来源）。
            const names = existingChapters.map((chapter) => chapterTitleOfFile(chapterFileName(files, chapter.id) ?? "") ?? chapter.title ?? "");
            const title = given || freeOrdinalName(existingChapters.length + 1, names, (index) => `第 ${String(index)} 章`);
            const node: BinderChapterNode = {kind: "chapter", id, title, ...(line.value === null ? {} : {line: line.value}), segments: []};

            if (input.beforeChapterId) {
                const target = findChapterLocation(doc.items, input.beforeChapterId);
                if (target !== null) target.list.splice(target.index, 0, node);
                else doc.items.push(node);
            } else if (input.afterChapterId) {
                const target = findChapterLocation(doc.items, input.afterChapterId);
                if (target !== null) target.list.splice(target.index + 1, 0, node);
                else doc.items.push(node);
            } else if (input.volumeIndex !== undefined && input.volumeIndex !== null) {
                const groups = collectGroups(doc.items);
                const group = groups[input.volumeIndex];
                if (group !== undefined) {
                    group.children.push(node);
                } else if (groups.length === 0 && input.volumeIndex === 0) {
                    doc.items.push(node);
                } else {
                    const lastGroup = groups.at(-1);
                    if (lastGroup !== undefined) lastGroup.children.push(node);
                    else doc.items.push(node);
                }
            } else {
                const groups = collectGroups(doc.items);
                const lastGroup = groups.at(-1);
                if (lastGroup !== undefined) lastGroup.children.push(node);
                else doc.items.push(node);
            }

            const afterXml = serializeDoc(doc);
            const filename = buildChapterFileName(id, title);
            await mkdir(this.#binderDir, {recursive: true});
            const existingFile = await this.#findChapterFile(id);
            let fileUndo: BinderFileUndo | undefined;
            let fileRedo: BinderFileUndo | undefined;
            if (existingFile === null) {
                await writeFile(join(this.#binderDir, filename), "", "utf8");
                fileUndo = {kind: "delete-empty", filename};
                fileRedo = {kind: "create-empty", filename};
            }

            const written = await this.#writeManifestRaw(afterXml);
            if (!written.ok) {
                if (fileUndo?.kind === "delete-empty") await rm(join(this.#binderDir, fileUndo.filename), {force: true});
                return written;
            }
            await this.#syncCanon();
            return {
                ok: true,
                value: {
                    chapterId: id,
                    beforeXml: raw.value,
                    afterXml,
                    ...(fileUndo === undefined ? {} : {fileUndo}),
                    ...(fileRedo === undefined ? {} : {fileRedo}),
                },
            };
        });
    }

    /** 清单里写的线：主线不写（null）；没有这条线时拒绝，免得清单里留下一个读不出的名字。 */
    async #lineOf(line: string | undefined): Promise<BinderResult<string | null>> {
        if (line === undefined || line === MAIN_LINE) return {ok: true, value: null};
        const snapshot = await this.canon.snapshot();
        if ("code" in snapshot) return {ok: false, code: snapshot.code};
        return "code" in snapshot.view.onLine(line) ? {ok: false, code: "line-not-found", detail: `没有这条世界线：${line}`} : {ok: true, value: line};
    }

    /** 改一章讲哪条线。章里从某一处起改讲别的线的分段（`<segment>`）照旧。 */
    async setChapterLine(chapterId: string, rawLine: string): Promise<BinderResult<BinderMutationResult>> {
        return this.#withLock(async () => {
            const line = await this.#lineOf(rawLine);
            if (!line.ok) return line;
            const raw = await this.#readManifestRaw();
            if (!raw.ok) return raw;
            const parsed = parseDoc(raw.value);
            if (!parsed.ok) return parsed;
            const loc = findChapterLocation(parsed.value.items, chapterId);
            if (loc === null) return {ok: false, code: "not-found", detail: `找不到第 ${chapterId} 章`};
            // 分几段讲不同线的章没有“整章讲哪条线”可改，改了也说不清每一段怎么办
            if (loc.node.segments.length > 0) return {ok: false, code: "invalid-input", detail: `第 ${chapterId} 章分几段讲不同的线`};
            if (line.value === null) delete loc.node.line;
            else loc.node.line = line.value;
            const afterXml = serializeDoc(parsed.value);
            const written = await this.#writeManifestRaw(afterXml);
            if (!written.ok) return written;
            await this.#syncCanon();
            return {ok: true, value: {chapterId, beforeXml: raw.value, afterXml}};
        });
    }

    async renameChapter(chapterId: string, rawTitle: string): Promise<BinderResult<BinderMutationResult>> {
        const title = rawTitle.trim();
        if (title === "") return {ok: false, code: "invalid-input", detail: "章名不能为空"};
        const long = nameTooLong(title);
        if (long !== null) return long;
        return this.#withLock(async () => {
            const raw = await this.#readManifestRaw();
            if (!raw.ok) return raw;
            const parsed = parseDoc(raw.value);
            if (!parsed.ok) return parsed;
            const doc = parsed.value;
            const loc = findChapterLocation(doc.items, chapterId);
            if (loc === null) return {ok: false, code: "not-found", detail: `找不到第 ${chapterId} 章`};

            loc.node.title = title;
            const afterXml = serializeDoc(doc);

            await mkdir(this.#binderDir, {recursive: true});
            const oldFile = await this.#findChapterFile(chapterId);
            // 挪进子文件夹的留在那个文件夹里。
            const newFile = posix.join(oldFile === null ? "." : posix.dirname(oldFile), buildChapterFileName(chapterId, title));
            let fileUndo: BinderFileUndo | undefined;
            let fileRedo: BinderFileUndo | undefined;

            if (oldFile !== null && oldFile !== newFile) {
                await rename(join(this.#binderDir, oldFile), join(this.#binderDir, newFile));
                fileUndo = {kind: "rename", from: newFile, to: oldFile};
                fileRedo = {kind: "rename", from: oldFile, to: newFile};
            } else if (oldFile === null) {
                await writeFile(join(this.#binderDir, newFile), "", "utf8");
                fileUndo = {kind: "delete-empty", filename: newFile};
                fileRedo = {kind: "create-empty", filename: newFile};
            }

            const written = await this.#writeManifestRaw(afterXml);
            if (!written.ok) {
                if (fileUndo?.kind === "rename") await rename(join(this.#binderDir, fileUndo.from), join(this.#binderDir, fileUndo.to)).catch(() => undefined);
                else if (fileUndo?.kind === "delete-empty") await rm(join(this.#binderDir, fileUndo.filename), {force: true}).catch(() => undefined);
                return written;
            }
            await this.#syncCanon();
            return {
                ok: true,
                value: {
                    chapterId,
                    beforeXml: raw.value,
                    afterXml,
                    ...(fileUndo === undefined ? {} : {fileUndo}),
                    ...(fileRedo === undefined ? {} : {fileRedo}),
                },
            };
        });
    }

    async moveChapter(input: {
        readonly chapterId: string;
        readonly volumeIndex?: number | null;
        readonly beforeChapterId?: string | null;
        /** 放到这一章后面；下一个兄弟是卷时 `beforeChapterId` 说不出这个位置。这一章不在时拒绝，不落到别处。 */
        readonly afterChapterId?: string | null;
    }): Promise<BinderResult<BinderMutationResult>> {
        return this.#withLock(async () => {
            const raw = await this.#readManifestRaw();
            if (!raw.ok) return raw;
            const parsed = parseDoc(raw.value);
            if (!parsed.ok) return parsed;
            const doc = parsed.value;

            const loc = findChapterLocation(doc.items, input.chapterId);
            if (loc === null) return {ok: false, code: "not-found", detail: `找不到第 ${input.chapterId} 章`};
            const [node] = loc.list.splice(loc.index, 1) as [BinderChapterNode];

            if (input.beforeChapterId) {
                const target = findChapterLocation(doc.items, input.beforeChapterId);
                if (target !== null) {
                    target.list.splice(target.index, 0, node);
                } else {
                    doc.items.push(node);
                }
            } else if (input.afterChapterId) {
                const target = findChapterLocation(doc.items, input.afterChapterId);
                if (target === null) return {ok: false, code: "not-found", detail: `找不到第 ${input.afterChapterId} 章`};
                target.list.splice(target.index + 1, 0, node);
            } else if (input.volumeIndex !== undefined && input.volumeIndex !== null) {
                const groups = collectGroups(doc.items);
                const group = groups[input.volumeIndex];
                if (group !== undefined) group.children.push(node);
                else doc.items.push(node);
            } else {
                doc.items.push(node);
            }

            const afterXml = serializeDoc(doc);
            const written = await this.#writeManifestRaw(afterXml);
            if (!written.ok) return written;
            await this.#syncCanon();
            return {ok: true, value: {chapterId: input.chapterId, beforeXml: raw.value, afterXml}};
        });
    }

    /**
     * 单次原子批量挪章（docs/specs/plot/beats.md 输出 17）：
     * - 校验非空、无重复编号、唯一明确落点且锚点不在移动集合内；目标或任一源章缺失时拒绝 `not-found`，不退化追加到根末；
     * - 在原树上先序摘除所选章以保持当前阅读相对次序（不因倒序点选打乱），一次性插入目标锚点或卷末；
     * - 比较整树序列化结果（含卷归属而不仅看扁平章序）：树未变化时返回 `noop: true`，零磁盘写入、零世界同步。
     */
    async moveChapters(input: {
        readonly chapterIds: readonly string[];
        readonly volumeIndex?: number | null;
        readonly beforeChapterId?: string | null;
        readonly afterChapterId?: string | null;
        readonly appendRoot?: boolean;
    }): Promise<BinderResult<BinderMutationResult>> {
        if (input.chapterIds.length === 0) {
            return {ok: false, code: "invalid-input", detail: "至少选择一章"};
        }
        const selected = new Set<string>();
        for (const id of input.chapterIds) {
            if (id.trim() === "") return {ok: false, code: "invalid-input", detail: "章节编号不能为空"};
            if (selected.has(id)) return {ok: false, code: "invalid-input", detail: `章节编号 ${id} 重复`};
            selected.add(id);
        }
        const hasBefore = input.beforeChapterId !== undefined && input.beforeChapterId !== null && input.beforeChapterId !== "";
        const hasAfter = input.afterChapterId !== undefined && input.afterChapterId !== null && input.afterChapterId !== "";
        const hasVolume = input.volumeIndex !== undefined && input.volumeIndex !== null;
        const hasRoot = input.appendRoot === true;
        if (Number(hasBefore) + Number(hasAfter) + Number(hasVolume) + Number(hasRoot) !== 1) {
            return {ok: false, code: "invalid-input", detail: "落点必须且只能指定一处"};
        }
        if (hasBefore && selected.has(input.beforeChapterId!)) {
            return {ok: false, code: "invalid-input", detail: `落点锚点第 ${input.beforeChapterId!} 章不能在移动集合内`};
        }
        if (hasAfter && selected.has(input.afterChapterId!)) {
            return {ok: false, code: "invalid-input", detail: `落点锚点第 ${input.afterChapterId!} 章不能在移动集合内`};
        }
        if (hasVolume && (!Number.isInteger(input.volumeIndex!) || input.volumeIndex! < 0)) {
            return {ok: false, code: "invalid-input", detail: "卷序号无效"};
        }

        return this.#withLock(async () => {
            const raw = await this.#readManifestRaw();
            if (!raw.ok) return raw;
            const parsed = parseDoc(raw.value);
            if (!parsed.ok) return parsed;
            const doc = parsed.value;
            const canonicalBeforeXml = serializeDoc(doc);

            const present = new Set(collectChapters(doc.items).map((chapter) => chapter.id));
            for (const id of selected) {
                if (!present.has(id)) {
                    return {ok: false, code: "not-found", detail: `找不到第 ${id} 章`};
                }
            }

            let targetGroup: BinderGroupNode | null = null;
            if (hasVolume) {
                const groups = collectGroups(doc.items);
                const group = groups[input.volumeIndex!];
                if (group === undefined) {
                    return {ok: false, code: "not-found", detail: `找不到第 ${String(input.volumeIndex! + 1)} 卷`};
                }
                targetGroup = group;
            } else if (hasBefore && !present.has(input.beforeChapterId!)) {
                return {ok: false, code: "not-found", detail: `找不到第 ${input.beforeChapterId!} 章`};
            } else if (hasAfter && !present.has(input.afterChapterId!)) {
                return {ok: false, code: "not-found", detail: `找不到第 ${input.afterChapterId!} 章`};
            }

            const extracted: BinderChapterNode[] = [];
            const extractInPreOrder = (list: BinderItem[]): void => {
                let write = 0;
                for (let read = 0; read < list.length; read += 1) {
                    const item = list[read]!;
                    if (item.kind === "chapter") {
                        if (selected.has(item.id)) {
                            extracted.push(item);
                            continue;
                        }
                    } else {
                        extractInPreOrder(item.children);
                    }
                    list[write] = item;
                    write += 1;
                }
                list.length = write;
            };
            extractInPreOrder(doc.items);

            if (targetGroup !== null) {
                targetGroup.children.push(...extracted);
            } else if (hasBefore) {
                const target = findChapterLocation(doc.items, input.beforeChapterId!);
                if (target === null) return {ok: false, code: "not-found", detail: `找不到第 ${input.beforeChapterId!} 章`};
                target.list.splice(target.index, 0, ...extracted);
            } else if (hasAfter) {
                const target = findChapterLocation(doc.items, input.afterChapterId!);
                if (target === null) return {ok: false, code: "not-found", detail: `找不到第 ${input.afterChapterId!} 章`};
                target.list.splice(target.index + 1, 0, ...extracted);
            } else {
                doc.items.push(...extracted);
            }

            const orderedIds = extracted.map((node) => node.id);
            const afterXml = serializeDoc(doc);
            if (raw.value !== null && afterXml === canonicalBeforeXml) {
                return {
                    ok: true,
                    value: {
                        ...(orderedIds.length === 1 ? {chapterId: orderedIds[0]!} : {}),
                        chapterIds: orderedIds,
                        beforeXml: raw.value,
                        afterXml: raw.value,
                        noop: true,
                    },
                };
            }

            const written = await this.#writeManifestRaw(afterXml);
            if (!written.ok) return written;
            await this.#syncCanon();
            return {
                ok: true,
                value: {
                    ...(orderedIds.length === 1 ? {chapterId: orderedIds[0]!} : {}),
                    chapterIds: orderedIds,
                    beforeXml: raw.value,
                    afterXml,
                },
            };
        });
    }

    async deleteChapter(chapterId: string): Promise<BinderResult<BinderMutationResult>> {
        return this.#withLock(async () => {
            const raw = await this.#readManifestRaw();
            if (!raw.ok) return raw;
            const parsed = parseDoc(raw.value);
            if (!parsed.ok) return parsed;
            const doc = parsed.value;

            const checked = await this.#checkDeletableUnlocked(doc, chapterId);
            if (!checked.ok) return checked;

            const loc = findChapterLocation(doc.items, chapterId);
            if (loc === null) return {ok: false, code: "not-found", detail: `找不到第 ${chapterId} 章`};
            loc.list.splice(loc.index, 1);

            const afterXml = serializeDoc(doc);
            const written = await this.#writeManifestRaw(afterXml);
            if (!written.ok) return written;

            let fileUndo: BinderFileUndo | undefined;
            let fileRedo: BinderFileUndo | undefined;
            if (checked.value.filename !== null) {
                await rm(join(this.#binderDir, checked.value.filename), {force: true});
                fileUndo = {kind: "create-empty", filename: checked.value.filename};
                fileRedo = {kind: "delete-empty", filename: checked.value.filename};
            }

            await this.#syncCanon();
            return {
                ok: true,
                value: {
                    chapterId,
                    beforeXml: raw.value,
                    afterXml,
                    ...(fileUndo === undefined ? {} : {fileUndo}),
                    ...(fileRedo === undefined ? {} : {fileRedo}),
                },
            };
        });
    }

    /** `afterVolumeIndex` 是紧跟在哪一卷后面；两个位置都不给时放在全书末尾（根级的散章之后）。 */
    async createVolume(input: {readonly title?: string; readonly beforeVolumeIndex?: number | null; readonly afterVolumeIndex?: number | null}): Promise<BinderResult<BinderMutationResult>> {
        const given = (input.title ?? "").trim();
        const long = nameTooLong(given);
        if (long !== null) return long;
        return this.#withLock(async () => {
            const raw = await this.#readManifestRaw();
            if (!raw.ok) return raw;
            const parsed = parseDoc(raw.value);
            if (!parsed.ok) return parsed;
            const doc = parsed.value;

            const groups = ensureExplicitGroups(doc);
            const title = given || freeOrdinalName(groups.length + 1, groups.map((group) => group.title), (index) => `第 ${String(index)} 卷`);
            const groupNode: BinderGroupNode = {kind: "group", title, children: []};

            if (input.beforeVolumeIndex !== undefined && input.beforeVolumeIndex !== null && input.beforeVolumeIndex < groups.length) {
                const targetGroup = groups[input.beforeVolumeIndex]!;
                const parent = findGroupParent(doc.items, targetGroup);
                if (parent !== null) parent.list.splice(parent.index, 0, groupNode);
                else doc.items.push(groupNode);
            } else if (input.afterVolumeIndex !== undefined && input.afterVolumeIndex !== null) {
                const targetGroup = groups[input.afterVolumeIndex];
                const parent = targetGroup === undefined ? null : findGroupParent(doc.items, targetGroup);
                if (parent === null) return {ok: false, code: "not-found", detail: `找不到第 ${String(input.afterVolumeIndex + 1)} 卷`};
                parent.list.splice(parent.index + 1, 0, groupNode);
            } else {
                doc.items.push(groupNode);
            }

            const newIndex = collectGroups(doc.items).indexOf(groupNode) + 1;
            const afterXml = serializeDoc(doc);
            const written = await this.#writeManifestRaw(afterXml);
            if (!written.ok) return written;
            await this.#syncCanon();
            return {ok: true, value: {volumeId: `vol-${String(newIndex)}`, beforeXml: raw.value, afterXml}};
        });
    }

    async renameVolume(volumeIndex: number, rawTitle: string): Promise<BinderResult<BinderMutationResult>> {
        const title = rawTitle.trim();
        if (title === "") return {ok: false, code: "invalid-input", detail: "卷名不能为空"};
        const long = nameTooLong(title);
        if (long !== null) return long;
        return this.#withLock(async () => {
            const raw = await this.#readManifestRaw();
            if (!raw.ok) return raw;
            const parsed = parseDoc(raw.value);
            if (!parsed.ok) return parsed;
            const doc = parsed.value;

            const groups = ensureExplicitGroups(doc);
            const target = groups[volumeIndex];
            if (target === undefined) return {ok: false, code: "not-found", detail: `找不到第 ${String(volumeIndex + 1)} 卷`};
            target.title = title;

            const afterXml = serializeDoc(doc);
            const written = await this.#writeManifestRaw(afterXml);
            if (!written.ok) return written;
            await this.#syncCanon();
            return {ok: true, value: {volumeId: `vol-${String(volumeIndex + 1)}`, beforeXml: raw.value, afterXml}};
        });
    }

    /** `afterVolumeIndex` 给了就紧跟在那一卷后面（包括嵌套的卷与后面还有散章的最后一卷），这时不看 `beforeVolumeIndex`。 */
    async moveVolume(volumeIndex: number, beforeVolumeIndex: number | null, afterVolumeIndex: number | null = null): Promise<BinderResult<BinderMutationResult>> {
        return this.#withLock(async () => {
            const raw = await this.#readManifestRaw();
            if (!raw.ok) return raw;
            const parsed = parseDoc(raw.value);
            if (!parsed.ok) return parsed;
            const doc = parsed.value;

            const groups = ensureExplicitGroups(doc);
            const source = groups[volumeIndex];
            if (source === undefined) return {ok: false, code: "not-found", detail: `找不到第 ${String(volumeIndex + 1)} 卷`};
            const targetIndex = afterVolumeIndex ?? beforeVolumeIndex;
            const target = targetIndex === null ? null : (groups[targetIndex] ?? null);
            if (afterVolumeIndex !== null && target === null) return {ok: false, code: "not-found", detail: `找不到第 ${String(afterVolumeIndex + 1)} 卷`};
            if (target === source) return {ok: true, value: {volumeId: `vol-${String(volumeIndex + 1)}`, beforeXml: raw.value, afterXml: serializeDoc(doc)}};

            const srcParent = findGroupParent(doc.items, source);
            if (srcParent === null) return {ok: false, code: "not-found"};
            srcParent.list.splice(srcParent.index, 1);

            if (target !== null) {
                const dstParent = findGroupParent(doc.items, target);
                if (dstParent !== null) dstParent.list.splice(dstParent.index + (afterVolumeIndex === null ? 0 : 1), 0, source);
                else doc.items.push(source);
            } else {
                doc.items.push(source);
            }

            const afterXml = serializeDoc(doc);
            const written = await this.#writeManifestRaw(afterXml);
            if (!written.ok) return written;
            await this.#syncCanon();
            return {ok: true, value: {volumeId: `vol-${String(collectGroups(doc.items).indexOf(source) + 1)}`, beforeXml: raw.value, afterXml}};
        });
    }

    async deleteVolume(volumeIndex: number): Promise<BinderResult<BinderMutationResult>> {
        return this.#withLock(async () => {
            const raw = await this.#readManifestRaw();
            if (!raw.ok) return raw;
            const parsed = parseDoc(raw.value);
            if (!parsed.ok) return parsed;
            const doc = parsed.value;

            const groups = collectGroups(doc.items);
            if (groups.length === 0) {
                if (volumeIndex === 0 && hasAnyChapter(doc.items)) {
                    return {ok: false, code: "volume-not-empty", detail: "这一卷里还有章，不能删除"};
                }
                return {ok: false, code: "not-found", detail: `找不到第 ${String(volumeIndex + 1)} 卷`};
            }

            const target = groups[volumeIndex];
            if (target === undefined) return {ok: false, code: "not-found", detail: `找不到第 ${String(volumeIndex + 1)} 卷`};
            if (hasAnyChapter(target.children)) {
                return {ok: false, code: "volume-not-empty", detail: "这一卷里还有章，不能删除"};
            }

            const parent = findGroupParent(doc.items, target);
            if (parent === null) return {ok: false, code: "not-found"};
            parent.list.splice(parent.index, 1);

            const afterXml = serializeDoc(doc);
            const written = await this.#writeManifestRaw(afterXml);
            if (!written.ok) return written;
            await this.#syncCanon();
            return {ok: true, value: {volumeId: `vol-${String(volumeIndex + 1)}`, beforeXml: raw.value, afterXml}};
        });
    }

    async restoreBinder(xml: string | null, fileOp?: BinderFileUndo): Promise<BinderResult<{readonly ok: true}>> {
        return this.#withLock(async () => {
            if (fileOp !== undefined) {
                await mkdir(this.#binderDir, {recursive: true});
                if (fileOp.kind === "delete-empty") {
                    const targetPath = join(this.#binderDir, fileOp.filename);
                    try {
                        const content = await readFile(targetPath, "utf8");
                        if (content.trim().length > 0) {
                            return {ok: false, code: "chapter-not-empty", detail: "这一章已经写了正文，无法通过撤销删掉"};
                        }
                        await rm(targetPath, {force: true});
                    } catch (error) {
                        if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
                            return {ok: false, code: "io-failed", detail: error instanceof Error ? error.message : String(error)};
                        }
                    }
                } else if (fileOp.kind === "create-empty") {
                    const targetPath = join(this.#binderDir, fileOp.filename);
                    try {
                        await readFile(targetPath, "utf8");
                    } catch (error) {
                        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
                            await writeFile(targetPath, "", "utf8");
                        }
                    }
                } else if (fileOp.kind === "rename") {
                    const fromPath = join(this.#binderDir, fileOp.from);
                    const toPath = join(this.#binderDir, fileOp.to);
                    try {
                        await rename(fromPath, toPath);
                    } catch (error) {
                        if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
                            return {ok: false, code: "io-failed", detail: error instanceof Error ? error.message : String(error)};
                        }
                    }
                }
            }

            const written = await this.#writeManifestRaw(await this.#withAdopted(xml));
            if (!written.ok) return written;
            await this.#syncCanon();
            return {ok: true, value: {ok: true as const}};
        });
    }

    /**
     * 撤销、重做写回的是当时的整份清单：这以后从资源管理器收进来的章不在里面，文件却还在。把它们接着留在清单里，不因为撤销别的
     * 改动就从目录里消失。撤掉“新建”的那一章不在此列：它的文件已经先删了。
     */
    async #withAdopted(xml: string | null): Promise<string | null> {
        const raw = await this.#readManifestRaw();
        const current = raw.ok ? parseDoc(raw.value) : raw;
        const restored = parseDoc(xml);
        if (!current.ok || !restored.ok) return xml;
        const doc = restored.value;
        const listed = new Set(collectChapters(doc.items).map((chapter) => chapter.id));
        const files = await this.#files();
        const lost = collectChapters(current.value.items).filter((chapter) => !listed.has(chapter.id) && chapterFileName(files, chapter.id) !== undefined);
        if (lost.length === 0) return xml;
        for (const chapter of lost) {
            const volume = collectGroups(current.value.items).find((group) => group.children.includes(chapter));
            const target = volume === undefined ? undefined : collectGroups(doc.items).find((group) => group.title === volume.title);
            (target?.children ?? this.#lastList(doc)).push(chapter);
        }
        doc.nextId = Math.max(doc.nextId, current.value.nextId);
        return serializeDoc(doc);
    }

    /** 没说放哪时新章落在的那一层：最后一卷的末尾，没有卷时在根上。 */
    #lastList(doc: BinderDoc): BinderItem[] {
        return collectGroups(doc.items).at(-1)?.children ?? doc.items;
    }

    /** 下一个没用过的编号：清单记着的，再避开活页夹里还没列进清单的文件占着的。 */
    #nextId(doc: BinderDoc, files: readonly string[]): string {
        while (chapterFileName(files, String(doc.nextId)) !== undefined) doc.nextId += 1;
        const id = String(doc.nextId);
        doc.nextId += 1;
        return id;
    }

    /**
     * 作者在资源管理器里动了活页夹里的章节文件：把清单跟上，写作景的目录因此列着同样的章。只收作者经文件服务做的（调用方筛），别的
     * 程序直接写进来的文件照旧不列。
     *
     * - 新出现的 `.md`（新建、复制、从别处移进来）收进清单：编号没人用就用文件名里的，没有编号或被占着就给下一个编号、改文件名。
     *   放在与它所在文件夹同名的卷里，没有这一卷就建在末尾；直接放在活页夹里的接在最后一卷后面。
     * - 清单里的章改了文件名：章名跟着文件名走；编号是章的身份，改掉或去掉时把编号补回去。
     * - 清单里的章挪进了另一个子文件夹：换到同名的卷。挪回活页夹根下时留在原来的卷。
     * - 子文件夹改名：同名的卷跟着改名。
     * 删掉文件不动清单：那一章的拍与次序还在，恢复文件就接上；要删章在目录里删。
     */
    async followFiles(changes: readonly BinderFileChange[]): Promise<BinderResult<{readonly changed: boolean}>> {
        const relevant = changes.flatMap((change) => {
            const path = insideBinder(change.path);
            return path === null ? [] : [{path, from: insideBinder(change.from)}];
        });
        if (relevant.length === 0) return {ok: true, value: {changed: false}};
        return this.#withLock(async (): Promise<BinderResult<{readonly changed: boolean}>> => {
            const raw = await this.#readManifestRaw();
            if (!raw.ok) return raw;
            const parsed = parseDoc(raw.value);
            if (!parsed.ok) return parsed;
            const doc = parsed.value;
            const before = serializeDoc(doc);
            let files = await this.#files();
            for (const {path, from} of relevant) {
                if (files.includes(path)) {
                    files = await this.#followFile(doc, files, path, from);
                    continue;
                }
                const inner = files.filter((file) => file.startsWith(`${path}/`));
                if (inner.length === 0) continue;
                // 一个文件夹：先跟卷名，再把里面的章逐个对一遍（从别处整个移进来的要收）。
                const [was, now] = [from === null ? null : posix.basename(from), posix.basename(path)];
                const groups = collectGroups(doc.items);
                const volume = was === null || was === now ? undefined : groups.find((group) => group.title === was);
                if (volume !== undefined && !groups.some((group) => group.title === now)) volume.title = now;
                for (const file of inner) files = await this.#followFile(doc, files, file, from === null ? null : `${from}${file.slice(path.length)}`);
            }
            const after = serializeDoc(doc);
            if (after === before) return {ok: true, value: {changed: false}};
            const written = await this.#writeManifestRaw(after);
            if (!written.ok) return written;
            await this.#syncCanon();
            return {ok: true, value: {changed: true}};
        });
    }

    /** 一个还在的文件：改 `doc`，必要时改文件名；返回改名以后的文件列表。 */
    async #followFile(doc: BinderDoc, files: string[], path: string, from: string | null): Promise<string[]> {
        const base = posix.basename(path);
        if (!base.endsWith(".md")) return files;
        const others = files.filter((file) => file !== path);
        const free = (id: string): boolean => chapterFileName(others, id) === undefined;
        const listed = (id: string | null): id is string => id !== null && findChapterLocation(doc.items, id) !== null;
        // 编号没补零到五位的（`2024-日记.md`）不算带编号，整个名字都是章名。
        const numbered = (file: string): string | null => {
            const id = chapterOfFile(file);
            return id !== null && posix.basename(file).startsWith(chapterFilePrefix(id)) ? id : null;
        };
        const own = numbered(path);
        const previous = from === null ? null : numbered(from);
        const known = listed(previous) && free(previous) ? previous : listed(own) && free(own) ? own : null;
        const id = known ?? (own !== null && !listed(own) && free(own) ? own : this.#nextId(doc, files));
        let file = path;
        if (own !== id) {
            const title = (own === null ? base.slice(0, -".md".length) : chapterTitleOfFile(path) ?? "").trim();
            const wanted = posix.join(posix.dirname(path), buildChapterFileName(id, title));
            if (!(await this.renameFile(path, wanted))) {
                this.warn("plot.binder.follow-rename-failed", `章节文件没有补上编号，不收进目录：${path}`);
                return files;
            }
            file = wanted;
        }
        doc.nextId = Math.max(doc.nextId, Number(id) + 1);
        const title = chapterTitleOfFile(file);
        const folder = folderOf(file);
        const volume = (name: string): BinderGroupNode => {
            const found = collectGroups(doc.items).find((group) => group.title === name);
            if (found !== undefined) return found;
            ensureExplicitGroups(doc);
            const made: BinderGroupNode = {kind: "group", title: name, children: []};
            doc.items.push(made);
            return made;
        };
        if (known === null) {
            const node: BinderChapterNode = {kind: "chapter", id, ...(title === null ? {} : {title}), segments: []};
            (folder === null ? this.#lastList(doc) : volume(folder).children).push(node);
        } else {
            const {node} = findChapterLocation(doc.items, id)!;
            if (title === null) delete node.title;
            // 清单里本来没写章名、文件名也没动过的，不为它重写清单。
            else if (node.title !== undefined || from !== null) node.title = title;
            if (folder !== null && folder !== (from === null ? null : folderOf(from))) {
                const target = volume(folder);
                if (!target.children.includes(node)) {
                    const place = findChapterLocation(doc.items, id)!;
                    place.list.splice(place.index, 1);
                    target.children.push(node);
                }
            }
        }
        return [...others, file];
    }
}
