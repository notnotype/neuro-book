/**
 * 一个方案根上的文件服务：列出一层（三类文件夹的投影）、读取与按基线保存（docs/specs/workspace/resources.md、
 * folder-kinds.md、files.md）。落盘经 `rooted.ts`；这里只把磁盘事实整理成合同的形状。
 *
 * 列出不读任何正文：普通目录只 `readdir` 一次；内容树里另读一次所属内容根的 `content.xml`，并对每个子目录 `lstat`
 * 一次它的 `index.md`。清单每次列出都重新读，不跨请求缓存：没有监视时缓存无法知道它是否还对。
 */

import {createHash} from "node:crypto";
import {lstat, opendir} from "node:fs/promises";
import {join} from "node:path";

import {decodeText} from "@notnotype/nb-harness/kit/files";

import type {Baseline, DirectoryEntry, FileText, FindResult, FolderKind, Listing, ManifestState, SavedIdentity} from "../shared/contracts";
import {encodedTextBytes, TEXT_BUDGET_BYTES} from "../shared/contracts";
import type {FilesFailureCode} from "../shared/failures";
import {pathProblem} from "../shared/resource";
import {BODY_NAME, compareEntries, folderKindOf, itemsAt, MANIFEST_NAME, parseManifest} from "./folder-kinds";
import type {ManifestItem} from "./folder-kinds";
import {entryToken} from "./rooted";
import type {RootedFailure, RootedRoot} from "./rooted";

/** 清单文件的读取上限。 */
const MANIFEST_MAX_BYTES = 1024 * 1024;

export type ProviderFailureCode = Exclude<FilesFailureCode, "unknown-scheme">;

export type Outcome<T> =
    | {readonly ok: true; readonly value: T}
    | {readonly ok: false; readonly code: ProviderFailureCode; readonly detail: {readonly detail: string} | {readonly detail: string; readonly current: Baseline}};

export interface FilesServiceOptions {
    readonly root: RootedRoot;
    /** 失败的操作系统原文（含绝对路径）只进诊断。 */
    readonly diagnose: (event: string, detail: string, cause: string) => void;
    /** 按目录名区分三类文件夹（缺省）；为 false 时一律是普通目录，不读清单（挂载方案，resources.md 的“挂载方案”）。 */
    readonly folderKinds?: boolean;
}

export interface SavedFile {
    readonly baseline: Baseline;
    /** 真实文件相对根的路径：经链接保存时与请求的路径不同。 */
    readonly realPath: string;
    /** 写入的字节：回声判断用它的 hash。 */
    readonly bytes: Uint8Array;
    /** 替换前后目录项的身份令牌；经链接保存时目录项本身没换，没有这一对。 */
    readonly identity?: SavedIdentity;
}

/** `find` 缺省交回几条；浏览器经挂载方案找时远程实现用同一个缺省值。 */
export const FIND_LIMIT = 20;
const FIND_SCAN_LIMIT = 5000;

/** 排序：标题或文件名开头命中在前，其次标题或文件名里有，最后是路径里有；都没有交回 null。查询为空时全算命中，按路径排。 */
/** `path` 是相对起点的路径：起点本身的那一截（挂载点、`home`）不参与匹配，否则查它会命中起点下的每个文件。 */
function findRank(entry: DirectoryEntry, path: string, needle: string): number | null {
    if (needle === "") return 0;
    const names = [entry.title ?? "", entry.name].map((name) => name.toLowerCase());
    if (names.some((name) => name.startsWith(needle))) return 0;
    if (names.some((name) => name.includes(needle))) return 1;
    return path.toLowerCase().includes(needle) ? 2 : null;
}

/**
 * 按名字与路径找文件：从 `start` 一层层列（经调用方给的 `listAt`，它决定看得到什么），不走原生搜索：要内容文件夹的标题（章节的
 * 名字往往不在文件名里），这也让它看到的与 `list` 一致（只找文件与目录，符号链接不进）。名字以 `.` 开头的不进（`.nbook`、`.git`）。
 * 看够 `FIND_SCAN_LIMIT` 项就停：写作的项目通常几百个文件，一次输入不值得扫完巨大的目录。读不了的子目录跳过，起点都读不了才算
 * 失败；`stops` 认出的失败（调用方中止、方案或根没了）在任何一层都结束扫描并交回它，不当成读不了的子目录。本地方案与挂载方案
 * （`mounted.ts`）共用这一份。
 */
export async function scanFind<F extends {readonly ok: false}>(listAt: (directory: string) => Promise<{readonly ok: true; readonly value: Listing} | F>, start: string, query: string, options: {readonly limit?: number; readonly extensions?: ReadonlyArray<string> | undefined; readonly stops?: (failure: F) => boolean} = {}): Promise<{readonly ok: true; readonly value: FindResult} | F> {
    const {limit = FIND_LIMIT, extensions, stops} = options;
    const needle = query.trim().toLowerCase();
    const wanted = extensions === undefined ? null : new Set(extensions.map((extension) => extension.toLowerCase()));
    const hits: {item: FindResult["items"][number]; rank: number}[] = [];
    const pending = [start];
    let scanned = 0;
    let truncated = false;
    while (pending.length > 0) {
        const directory = pending.shift() as string;
        const listed = await listAt(directory);
        if (!listed.ok) {
            if (directory === start || stops?.(listed) === true) return listed;
            continue;
        }
        for (const entry of listed.value.entries) {
            if (entry.name.startsWith(".")) continue;
            scanned += 1;
            if (scanned > FIND_SCAN_LIMIT) {
                truncated = true;
                pending.length = 0;
                break;
            }
            const path = directory === "" ? entry.name : `${directory}/${entry.name}`;
            if (entry.kind === "directory") {
                pending.push(path);
                continue;
            }
            if (entry.kind !== "file") continue;
            // 先过滤再排序与截断：按类型找不会被别的文件挤出 `limit`。没有点的名字没有扩展名（名叫 `png` 的文件不是图片）。
            if (wanted !== null) {
                const dot = entry.name.lastIndexOf(".");
                if (dot < 0 || !wanted.has(entry.name.slice(dot + 1).toLowerCase())) continue;
            }
            const rank = findRank(entry, start === "" ? path : path.slice(start.length + 1), needle);
            if (rank !== null) hits.push({item: {path, name: entry.name, ...(entry.title === undefined ? {} : {title: entry.title})}, rank});
        }
    }
    hits.sort((a, b) => a.rank - b.rank || a.item.path.localeCompare(b.item.path));
    return {ok: true, value: {items: hits.slice(0, limit).map((hit) => hit.item), truncated: truncated || hits.length > limit}};
}

export interface FilesService {
    list(path: string): Promise<Outcome<Listing>>;
    /** `extensions`：小写、不带点的扩展名；给了就只找名字带这些扩展名的文件（不分大小写），先过滤再排序与截断。 */
    find(query: string, limit?: number, extensions?: ReadonlyArray<string>): Promise<Outcome<FindResult>>;
    read(path: string): Promise<Outcome<FileText>>;
    /** `committed` 在写入锁里、替换之后调用（交记账槽）。 */
    write(path: string, text: string, baseline: Baseline, temporaryPath?: (file: string) => string, committed?: (placed: {readonly realPath: string; readonly before: {readonly hash: string; readonly bytes: Uint8Array}; readonly bytes: Uint8Array}) => Promise<void>): Promise<Outcome<SavedFile>>;
    /** 资源在服务端机器上的绝对路径；最后一段不跟随符号链接，根本身是根的真实路径。 */
    realPath(path: string): Promise<Outcome<{readonly path: string; readonly kind: "file" | "directory" | "other"}>>;
}

export function hashOf(bytes: Uint8Array): string {
    return createHash("sha256").update(bytes).digest("hex");
}


export function createFilesService(options: FilesServiceOptions): FilesService {
    const {root} = options;
    const kindOf = options.folderKinds === false ? (): FolderKind => "plain" : folderKindOf;

    const failed = (failure: RootedFailure, event: string): Outcome<never> => {
        if (failure.cause !== undefined) options.diagnose(event, failure.detail, failure.cause);
        return {ok: false, code: failure.code as ProviderFailureCode, detail: {detail: failure.detail}};
    };
    const invalid = (path: string): Outcome<never> | null => {
        const problem = pathProblem(path);
        return problem === null ? null : {ok: false, code: "invalid-address", detail: {detail: `${path}：${problem}`}};
    };

    const manifestOf = async (contentRoot: string): Promise<{readonly state: ManifestState; readonly items: ReadonlyArray<ManifestItem>}> => {
        const path = contentRoot === "" ? MANIFEST_NAME : `${contentRoot}/${MANIFEST_NAME}`;
        const read = await root.read(path, MANIFEST_MAX_BYTES);
        if (!("bytes" in read)) {
            if (read.code === "not-found") return {state: {status: "absent", detail: `${path} 不存在`}, items: []};
            if (read.cause !== undefined) options.diagnose("files.manifest.unreadable", read.detail, read.cause);
            return {state: {status: "unreadable", detail: read.detail}, items: []};
        }
        const text = decodeText(read.bytes);
        if (text === null) return {state: {status: "unreadable", detail: `${path} 不是 UTF-8 文本`}, items: []};
        const parsed = parseManifest(text);
        return parsed.ok ? {state: {status: "ok"}, items: parsed.items} : {state: {status: "invalid", detail: `${path}：${parsed.detail}`}, items: []};
    };

    const listAt = async (path: string): Promise<Outcome<Listing>> => {
        const listed = await root.list(path);
        if (!listed.ok) return failed(listed, "files.list.failed");
        const segments = path === "" ? [] : path.split("/");
        const folder = segments.length === 0 ? "plain" : kindOf(segments[segments.length - 1] as string);
        const disk: DirectoryEntry[] = listed.entries.map((entry) => entry.kind === "directory" ? {name: entry.name, kind: entry.kind, folder: kindOf(entry.name)} : {name: entry.name, kind: entry.kind});
        let index = -1;
        for (let at = segments.length - 1; at >= 0; at -= 1) {
            if (kindOf(segments[at] as string) === "content") {
                index = at;
                break;
            }
        }
        if (folder === "binder" || index < 0) return {ok: true, value: {folder, contentRoot: null, entries: disk.sort(compareEntries)}};

        const contentRoot = segments.slice(0, index + 1).join("/");
        const atContentRoot = index === segments.length - 1;
        const marked = await Promise.all(disk.map(async (entry): Promise<DirectoryEntry> => {
            if (entry.kind === "directory") {
                const directory = join(listed.resolved.real, entry.name);
                const [body, leaf] = await Promise.all([hasBody(directory), isLeaf(directory)]);
                return {...entry, body, ...(leaf ? {leaf} : {})};
            }
            if (entry.kind === "file" && atContentRoot && entry.name === MANIFEST_NAME) return {...entry, role: "manifest"};
            if (entry.kind === "file" && !atContentRoot && entry.name === BODY_NAME) return {...entry, role: "body"};
            return entry;
        }));
        const manifest = await manifestOf(contentRoot);
        if (manifest.state.status !== "ok") return {ok: true, value: {folder, contentRoot, manifest: manifest.state, entries: marked.sort(compareEntries)}};
        const level = itemsAt(manifest.items, segments.slice(index + 1)) ?? [];
        const byName = new Map(marked.map((entry) => [entry.name, entry]));
        const ordered: DirectoryEntry[] = level.map((item) => {
            const display = {...(item.title === undefined ? {} : {title: item.title}), ...(item.icon === undefined ? {} : {icon: item.icon})};
            const entry = byName.get(item.name);
            byName.delete(item.name);
            return entry === undefined ? {name: item.name, kind: "missing", ...display, listed: true} : {...entry, ...display, listed: true};
        });
        const unlisted = [...byName.values()].sort(compareEntries).map((entry): DirectoryEntry => ({...entry, listed: false}));
        return {ok: true, value: {folder, contentRoot, manifest: manifest.state, entries: [...ordered, ...unlisted]}};
    };

    const list: FilesService["list"] = async (path) => {
        const bad = invalid(path);
        if (bad !== null) return bad;
        return listAt(path);
    };

    return {
        list,
        find: (query, limit = FIND_LIMIT, extensions) => scanFind(listAt, "", query, {limit, extensions}),

        realPath: async (path) => {
            const bad = invalid(path);
            if (bad !== null) return bad;
            if (path === "") return {ok: true, value: {path: root.real, kind: "directory"}};
            const entry = await root.resolveEntry(path);
            if ("ok" in entry) return failed(entry, "files.real-path.failed");
            return {ok: true, value: {path: entry.absolute, kind: entry.stats.isFile() ? "file" : entry.stats.isDirectory() ? "directory" : "other"}};
        },

        read: async (path) => {
            const bad = invalid(path);
            if (bad !== null) return bad;
            // 编码后的正文至少有原字节那么长：原字节超过预算就不必读。
            const read = await root.read(path, TEXT_BUDGET_BYTES);
            if (!("bytes" in read)) return failed(read, "files.read.failed");
            const text = decodeText(read.bytes);
            if (text === null) return {ok: false, code: "not-text", detail: {detail: `${path} 不是 UTF-8 文本`}};
            if (encodedTextBytes(text) > TEXT_BUDGET_BYTES) return {ok: false, code: "too-large", detail: {detail: `${path} 超过正文上限`}};
            return {ok: true, value: {text, baseline: {hash: hashOf(read.bytes)}, modifiedAt: read.resolved.stats.mtimeMs}};
        },

        write: async (path, text, baseline, temporaryPath, committed) => {
            const bad = invalid(path);
            if (bad !== null) return bad;
            if (encodedTextBytes(text) > TEXT_BUDGET_BYTES) return {ok: false, code: "too-large", detail: {detail: `${path} 的正文超过上限`}};
            const bytes = new TextEncoder().encode(text);
            const replaced = await root.replace<Outcome<never>>(path, (current) => {
                if (current === null) return {done: {ok: false, code: "not-found", detail: {detail: `${path} 不存在`}}};
                const now = hashOf(current.bytes);
                return now === baseline.hash ? {write: bytes} : {done: {ok: false, code: "conflict", detail: {detail: `${path} 在读取后被修改过`, current: {hash: now}}}};
            }, temporaryPath, committed === undefined ? undefined : async (placed) => {
                // 保存只替换已有文件：到这里改前内容一定在。
                if (placed.before !== null) await committed({realPath: placed.realPath, before: {hash: hashOf(placed.before.bytes), bytes: placed.before.bytes}, bytes});
            });
            if (!replaced.ok) return failed(replaced, "files.write.failed");
            if ("done" in replaced) return replaced.done;
            // 经祖先目录的链接保存，替换的仍是这个目录项指向的普通文件，身份照样推进；最后一段本身是链接时目录项（链接）
            // 没有被替换，不给身份。
            const identity = replaced.before !== null && !replaced.resolved.viaLink ? {before: entryToken(replaced.before), after: entryToken(replaced.after)} : null;
            return {ok: true, value: {baseline: {hash: hashOf(bytes)}, realPath: replaced.resolved.realPath, bytes, ...(identity === null ? {} : {identity})}};
        },
    };
}

/**
 * 叶子：目录里除了 `index.md` 没有别的目录项（docs/specs/workspace/folder-kinds.md 的“正文入口”）。读到第一个别的项就停，
 * 节点目录里附件再多也只读一项。读不了时不算叶子：视图照常给展开控件，展开时列出会给出确切原因。
 */
async function isLeaf(directory: string): Promise<boolean> {
    try {
        // for await 结束时（含提前 return）自动关闭目录句柄。
        for await (const entry of await opendir(directory)) {
            if (entry.name !== BODY_NAME) return false;
        }
        return true;
    } catch {
        // 不存在或无权读：同 hasBody，只决定有没有展开控件。
        return false;
    }
}

async function hasBody(directory: string): Promise<boolean> {
    try {
        return (await lstat(join(directory, BODY_NAME))).isFile();
    } catch {
        // 不存在或无权查看都按“没有正文”：只决定节点的点击行为，打开时读取会给出确切原因。
        return false;
    }
}
