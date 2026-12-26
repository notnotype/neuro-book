/**
 * 剧情插件管理的活页夹章卷操作（docs/specs/plot/beats.md 输出 17、docs/specs/workspace/folder-kinds.md）。
 *
 * 负责 `manuscripts.binder/binder.xml` 与空白章节文件名的跨进程加锁读写、安全删章/删卷预检与撤销补偿：
 * - 完整保留 `<chapter line>` 与 `<segment from line/>` 等世界线声明；
 * - 删章拒收含非空正文或含生效正文讲述的章（`chapter-not-empty`）；删卷拒收仍含章的卷（`volume-not-empty`）；
 * - 每次写入返回前后 `binder.xml` 字节与文件补偿指令，供浏览器撤销栈按相反顺序精确补偿；
 * - 写入完成后主动调用 `canon.reloadBinder()` 立刻同步世界服务的章序与标题，不等待文件监视去抖。
 */

import {mkdir, readdir, readFile, rename, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {MAIN_LINE} from "@notnotype/nb-canon/schema";
import {holdLock} from "@notnotype/nb-file-lock";
import {XMLParser, XMLValidator} from "fast-xml-parser";

import type {CanonProject} from "nbook/plugins/canon/shared/contracts";

import {effectiveTellings} from "../core/change-index";
import type {BinderFileUndo, BinderMutationResult} from "../shared/beats";

const BINDER_DIR = "manuscripts.binder";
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
    return raw
        .trim()
        .replace(/[\\/:*?"<>|\x00-\x1f]/gu, "_")
        .slice(0, 120);
}

function chapterFilePrefix(chapterId: string): string {
    return `${chapterId.padStart(5, "0")}-`;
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

    async #findChapterFile(chapterId: string): Promise<string | null> {
        let names: string[];
        try {
            names = await readdir(this.#binderDir);
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
            throw error;
        }
        const prefix = chapterFilePrefix(chapterId);
        return names.find((name) => name.startsWith(prefix) && name.endsWith(".md")) ?? null;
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
        return this.#withLock(async () => {
            const line = await this.#lineOf(input.line);
            if (!line.ok) return line;
            const raw = await this.#readManifestRaw();
            if (!raw.ok) return raw;
            const parsed = parseDoc(raw.value);
            if (!parsed.ok) return parsed;
            const doc = parsed.value;

            const existingChapters = collectChapters(doc.items);
            const id = String(doc.nextId);
            doc.nextId += 1;
            const title = (input.title ?? "").trim() || `第 ${String(existingChapters.length + 1)} 章`;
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
            const newFile = buildChapterFileName(chapterId, title);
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
        return this.#withLock(async () => {
            const raw = await this.#readManifestRaw();
            if (!raw.ok) return raw;
            const parsed = parseDoc(raw.value);
            if (!parsed.ok) return parsed;
            const doc = parsed.value;

            const groups = ensureExplicitGroups(doc);
            const title = (input.title ?? "").trim() || `第 ${String(groups.length + 1)} 卷`;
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

            const written = await this.#writeManifestRaw(xml);
            if (!written.ok) return written;
            await this.#syncCanon();
            return {ok: true, value: {ok: true as const}};
        });
    }
}
