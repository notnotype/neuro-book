/** 活页夹清单的浏览器投影；DOM 解析只由按需加载的页面消费。 */
import {BINDER_DIR, BINDER_MANIFEST, chapterFileName, chapterOfFile} from "nbook/plugins/canon/shared/contracts";
import type {CanonResult} from "nbook/plugins/canon/shared/contracts";
import {formatResource} from "nbook/plugins/files/shared/contracts";
import type {FilesService} from "nbook/plugins/files/shared/contracts";

import type {BinderMap, ContentMapNode} from "./content-map";

export const BINDER_ADDRESS = formatResource({scheme: "project", path: BINDER_DIR});

/** 不读取章节正文。缺清单时仍保留真实的未编排章节；损坏的清单明确失败。 */
export async function readBinderMap(files: Pick<FilesService, "read" | "list">): Promise<CanonResult<BinderMap>> {
    const [manifest, listing] = await Promise.all([
        files.read(`${BINDER_ADDRESS}/${BINDER_MANIFEST}`),
        files.list(BINDER_ADDRESS),
    ]);
    if (!manifest.ok && manifest.code !== "not-found") return {ok: false, failure: {code: manifest.code}};
    if (!manifest.ok && !listing.ok && listing.code === "not-found") return {ok: true, value: {nodes: [], chapters: []}};
    if (!listing.ok) return {ok: false, failure: {code: listing.code}};
    return parseBinderMap(manifest.ok ? manifest.value.text : null, listing.value.entries.filter((item) => item.kind === "file").map((item) => item.name));
}

/** 保留清单顺序；章标题与分组名作为文字渲染，不执行清单内容。 */
export function parseBinderMap(source: string | null, files: readonly string[]): CanonResult<BinderMap> {
    const document = source === null ? null : new DOMParser().parseFromString(source, "application/xml");
    if (document !== null && (document.querySelector("parsererror") !== null || document.documentElement?.tagName !== "binder" || document.doctype !== null)) return {ok: false, failure: {code: "invalid-binder"}};
    const fileByChapter = new Map<string, string>();
    for (const name of files) {
        const chapter = chapterOfFile(name);
        if (chapter !== null && !fileByChapter.has(chapter) && chapterFileName([name], chapter) !== undefined) fileByChapter.set(chapter, name);
    }
    const used = new Set<string>();
    const chapters: ContentMapNode[] = [];
    const seen = new Set<string>();
    let invalid = false;
    const hasText = (element: Element): boolean => Array.from(element.childNodes).some((node) => node.nodeType === 3 && (node.textContent ?? "").trim() !== "");
    const collect = (parent: Element, path: string): ContentMapNode[] => {
        if (hasText(parent)) invalid = true;
        return Array.from(parent.children).flatMap((element, index): ContentMapNode[] => {
            const id = `${path}/${index}`;
            if (element.tagName === "group") return [{id, label: element.getAttribute("title") ?? "", kind: "group", children: collect(element, id)}];
            const chapter = element.getAttribute("id") ?? "";
            if (element.tagName !== "chapter" || !/^[1-9]\d*$/u.test(chapter) || seen.has(chapter)) {
                invalid = true;
                return [];
            }
            seen.add(chapter);
            if (hasText(element) || element.getAttribute("line") === "") invalid = true;
            let previous = 0;
            for (const segment of element.children) {
                const from = segment.getAttribute("from") ?? "";
                if (segment.tagName !== "segment" || !/^[1-9]\d*$/u.test(from) || Number(from) <= previous || !segment.getAttribute("line") || segment.children.length > 0 || hasText(segment)) invalid = true;
                previous = Number(from);
            }
            const name = fileByChapter.get(chapter);
            if (name !== undefined) used.add(name);
            const title = element.getAttribute("title") || name?.replace(/^\d+-|\.md$/gu, "") || "";
            const node: ContentMapNode = {id: chapter, label: title, kind: "chapter", children: [], ...(name === undefined ? {} : {target: {kind: "file", address: formatResource({scheme: "project", path: `${BINDER_DIR}/${name}`})}})};
            chapters.push(node);
            return [node];
        });
    };
    const nodes = document === null ? [] : collect(document.documentElement, "group");
    const unlisted = files.flatMap((name): ContentMapNode[] => {
        const chapter = chapterOfFile(name);
        return chapter === null || used.has(name) ? [] : [{id: `file:${name}`, chapter, label: name.replace(/^\d+-|\.md$/gu, ""), kind: "chapter", target: {kind: "file", address: formatResource({scheme: "project", path: `${BINDER_DIR}/${name}`})}, children: []}];
    });
    for (const node of unlisted) {
        const chapter = node.chapter!;
        if (!seen.has(chapter) && fileByChapter.get(chapter) === node.id.slice("file:".length)) {
            chapters.push({...node, id: chapter});
            seen.add(chapter);
        }
    }
    if (unlisted.length > 0) nodes.push({id: "unlisted", label: "", kind: "unlisted", children: unlisted});
    return invalid ? {ok: false, failure: {code: "invalid-binder"}} : {ok: true, value: {nodes, chapters}};
}
