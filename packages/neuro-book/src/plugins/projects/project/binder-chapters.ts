/**
 * 作品统计用的活页夹清单读取（docs/specs/runtime/projects.md 输出第 16 条）：只从 `manuscripts.binder/binder.xml`
 * 取出已列入的正文章节编号，按 `nbook.canon` 公开合同里的文件名规则（`<五位编号>-<章名>.md`）判定哪些文件属于正文。
 *
 * - 只读、不写清单；活页夹目录或清单不存在（`ENOENT` / `ENOTDIR`）或为符号链接（`ELOOP`）时视作还没有章节（0 篇 0 字），
 *   绝不退回扫描项目根下的 `reference/`、`lorebook.content/` 或其它普通 `.md`。
 * - 清单存在但读不出、非普通文件、非 UTF-8、超过正文上限或 XML 结构不合法时返回 `invalid`，让调用方记诊断并保留上一次
 *   有效统计，避免短暂的清单语法错误把全书字数清零并记成巨额负净增。
 */

import {constants} from "node:fs";
import {lstat, open} from "node:fs/promises";
import type {FileHandle} from "node:fs/promises";
import {join} from "node:path";

import {XMLParser, XMLValidator} from "fast-xml-parser";

import {BINDER_DIR, binderPathVisible, chapterFilePrefix, chapterOfFile} from "nbook/plugins/canon/shared/contracts";
import {TEXT_BUDGET_BYTES} from "nbook/plugins/files/shared/contracts";

export const BINDER_MANIFEST = "binder.xml";
export const BINDER_PREFIX = `${BINDER_DIR}/`;
export const BINDER_MANIFEST_PATH = `${BINDER_PREFIX}${BINDER_MANIFEST}`;

const OPEN_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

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

export type BinderChaptersRead =
    | {readonly status: "ok"; readonly chapters: readonly string[]}
    | {readonly status: "empty"; readonly chapters: readonly []}
    | {readonly status: "invalid"; readonly detail: string};

function xmlTagOf(node: OrderedXmlNode): string {
    return Object.keys(node).find((key) => key !== ":@") ?? "";
}

function collectChapters(node: OrderedXmlNode, chapters: string[], seen: Set<string>): string | null {
    const children = node[xmlTagOf(node)];
    if (!Array.isArray(children)) return null;
    for (const rawChild of children as OrderedXmlNode[]) {
        if (Object.hasOwn(rawChild, "#comment")) continue;
        if (Object.hasOwn(rawChild, "#text")) {
            if (String(rawChild["#text"] ?? "").trim() === "") continue;
            return "清单里不能有文本";
        }
        const tag = xmlTagOf(rawChild);
        if (tag === "group") {
            const problem = collectChapters(rawChild, chapters, seen);
            if (problem !== null) return problem;
            continue;
        }
        if (tag !== "chapter") return `清单里只能有 <group> 与 <chapter>，不能有 <${tag}>`;
        const id = ((rawChild[":@"] ?? {}) as Record<string, string>).id;
        if (id === undefined || !/^[1-9]\d*$/u.test(id)) return `<chapter> 的 id 必须是正整数：${JSON.stringify(id ?? null)}`;
        if (seen.has(id)) return `章节编号 ${id} 重复`;
        seen.add(id);
        chapters.push(id);
    }
    return null;
}

/** 解析 `binder.xml` 里的正文章节编号（按出现顺序）；允许 `<group>` 任意嵌套与 `<chapter>` 内的 `<segment>`。 */
export function parseBinderChapterIds(xmlText: string): {readonly ok: true; readonly chapters: readonly string[]} | {readonly ok: false; readonly detail: string} {
    let roots: OrderedXmlNode[];
    try {
        const valid = XMLValidator.validate(xmlText);
        if (valid !== true) return {ok: false, detail: `第 ${String(valid.err.line)} 行：${valid.err.msg}`};
        roots = (xmlParser.parse(xmlText) as OrderedXmlNode[])
            .filter((node) => !Object.hasOwn(node, "#comment") && (!Object.hasOwn(node, "#text") || String(node["#text"] ?? "").trim() !== ""));
    } catch (error) {
        return {ok: false, detail: `XML 无法解析：${error instanceof Error ? error.message : String(error)}`};
    }
    if (roots.length !== 1 || xmlTagOf(roots[0]!) !== "binder") return {ok: false, detail: "根元素必须是唯一的 <binder>"};
    const chapters: string[] = [];
    const problem = collectChapters(roots[0]!, chapters, new Set());
    return problem === null ? {ok: true, chapters} : {ok: false, detail: problem};
}

function errnoOf(error: unknown): string | null {
    return typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" ? error.code : null;
}

function decodeUtf8(bytes: Uint8Array): string | null {
    if (bytes.includes(0)) return null;
    try {
        return new TextDecoder("utf-8", {fatal: true}).decode(bytes);
    } catch {
        return null;
    }
}

/**
 * 读取作品目录下 `manuscripts.binder/binder.xml` 列出的正文章节编号。
 * 活页夹目录或清单不存在（或为符号链接）返回 `empty`；清单损坏或不可读返回 `invalid`。
 */
export async function readBinderChapterIds(projectRoot: string): Promise<BinderChaptersRead> {
    const binderDirectory = join(projectRoot, BINDER_DIR);
    try {
        const directoryInfo = await lstat(binderDirectory);
        if (!directoryInfo.isDirectory()) return {status: "empty", chapters: []};
    } catch (error) {
        const code = errnoOf(error);
        if (code === "ENOENT" || code === "ENOTDIR") return {status: "empty", chapters: []};
        return {status: "invalid", detail: `无法查看 ${BINDER_DIR}：${code ?? String(error)}`};
    }

    const manifestPath = join(binderDirectory, BINDER_MANIFEST);
    // 先经 `lstat` 拒绝符号链接（Windows 下 `O_NOFOLLOW` 不可用）；POSIX 下随后的 `open` 仍带 `O_NOFOLLOW` 防 TOCTOU。
    try {
        const manifestInfo = await lstat(manifestPath);
        if (manifestInfo.isSymbolicLink()) return {status: "empty", chapters: []};
        if (!manifestInfo.isFile()) return {status: "invalid", detail: `${BINDER_MANIFEST_PATH} 不是普通文件`};
    } catch (error) {
        const code = errnoOf(error);
        if (code === "ENOENT" || code === "ENOTDIR") return {status: "empty", chapters: []};
        return {status: "invalid", detail: `无法查看 ${BINDER_MANIFEST_PATH}：${code ?? String(error)}`};
    }

    let handle: FileHandle;
    try {
        handle = await open(manifestPath, OPEN_FLAGS);
    } catch (error) {
        const code = errnoOf(error);
        if (code === "ENOENT" || code === "ENOTDIR" || code === "ELOOP") return {status: "empty", chapters: []};
        return {status: "invalid", detail: `无法打开 ${BINDER_MANIFEST_PATH}：${code ?? String(error)}`};
    }

    try {
        const info = await handle.stat();
        if (!info.isFile()) return {status: "invalid", detail: `${BINDER_MANIFEST_PATH} 不是普通文件`};
        if (info.size > TEXT_BUDGET_BYTES) return {status: "invalid", detail: `${BINDER_MANIFEST_PATH} 超过正文上限`};
        const bytes = await handle.readFile();
        if (bytes.length > TEXT_BUDGET_BYTES) return {status: "invalid", detail: `${BINDER_MANIFEST_PATH} 超过正文上限`};
        const text = decodeUtf8(bytes);
        if (text === null) return {status: "invalid", detail: `${BINDER_MANIFEST_PATH} 不是有效的 UTF-8 文本`};
        const parsed = parseBinderChapterIds(text);
        return parsed.ok ? {status: "ok", chapters: parsed.chapters} : {status: "invalid", detail: parsed.detail};
    } catch (error) {
        return {status: "invalid", detail: `无法读取 ${BINDER_MANIFEST_PATH}：${errnoOf(error) ?? String(error)}`};
    } finally {
        await handle.close();
    }
}

/** `path`（相对作品根目录）在 `manuscripts.binder/` 内时返回相对活页夹的路径；否则返回 null。 */
export function binderRelativePath(path: string): string | null {
    return path.startsWith(BINDER_PREFIX) ? path.slice(BINDER_PREFIX.length) : null;
}

/**
 * 判定一条相对作品根目录的路径是否为已列入 `listedChapters` 的正文章节文件（匹配 `chapterFileName` 的五位补零编号规则）。
 * 命中时返回章 id，否则返回 null。
 */
export function listedBinderChapterId(path: string, listedChapters: ReadonlySet<string>): string | null {
    const relative = binderRelativePath(path);
    if (relative === null || !binderPathVisible(relative)) return null;
    const id = chapterOfFile(relative);
    if (id === null || !listedChapters.has(id)) return null;
    const base = relative.slice(relative.lastIndexOf("/") + 1);
    return base.startsWith(chapterFilePrefix(id)) && base.endsWith(".md") ? id : null;
}
