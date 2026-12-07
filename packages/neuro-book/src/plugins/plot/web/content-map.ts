/** 只读的内容树投影。剧情线的边仅来自变更的 lines、安放章节与正文讲述，不把先后次序解释为因果。 */
import type {StoryChange} from "@notnotype/nb-canon/schema";
import type {usePlotText} from "./text";

export type ContentMapTarget = {readonly kind: "file"; readonly address: string} | {readonly kind: "change"; readonly id: string};
export interface ContentMapNode {
    readonly id: string;
    readonly label: string;
    readonly kind: "group" | "unlisted" | "chapter" | "written" | "plan";
    readonly chapter?: string;
    readonly target?: ContentMapTarget;
    readonly children: readonly ContentMapNode[];
}
export interface BinderMap {
    readonly nodes: readonly ContentMapNode[];
    readonly chapters: readonly ContentMapNode[];
}

export function contentMapLabel(node: ContentMapNode, text: ReturnType<typeof usePlotText>): string {
    if (node.kind === "chapter") return text("map.chapter", {id: node.chapter ?? node.id, title: node.label});
    if (node.kind === "unlisted") return text("map.unlisted");
    return node.label || text("map.untitledGroup");
}

/** 同一变更可以在多章讲述；每条边都要有安放或正文讲述作依据，重复的章只画一次。 */
export function plotLineMap(line: string, changes: readonly StoryChange[], binder: BinderMap): ContentMapNode[] {
    const groups = new Map<string, ContentMapNode[]>();
    const unplaced: ContentMapNode[] = [];
    for (const change of changes) {
        if (!change.lines.includes(line) || change.status !== "active") continue;
        const node: ContentMapNode = {id: change.id, label: change.text, kind: change.kind, target: {kind: "change", id: change.id}, children: []};
        const chapters = new Set(change.at.kind === "chapter" ? [change.at.chapter] : []);
        for (const telling of change.told) if (telling.source === "chapter" && telling.chapter !== undefined) chapters.add(telling.chapter);
        if (chapters.size === 0) unplaced.push(node);
        for (const chapter of chapters) {
            const children = groups.get(chapter) ?? [];
            children.push(node);
            groups.set(chapter, children);
        }
    }
    const nodes: ContentMapNode[] = [];
    for (const chapter of binder.chapters) {
        const children = groups.get(chapter.id);
        if (children === undefined) continue;
        nodes.push({...chapter, children});
        groups.delete(chapter.id);
    }
    for (const [id, children] of groups) nodes.push({id, label: "", kind: "chapter", children});
    return [...nodes, ...unplaced];
}
