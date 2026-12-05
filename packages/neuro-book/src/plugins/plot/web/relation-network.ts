import type {GraphItem, MapEntity, RelationEdge} from "../core/author/relation-map";
import type {Board} from "./idea-board";
import type {Drafts} from "./relation-drafts";
import type {ContentMapNode, ContentMapTarget} from "./content-map";
import type {usePlotText} from "./text";

export type NetworkEdge = RelationEdge & {draftId?: string};
export type RelationGraph = ReturnType<typeof relationNetwork>;

export function entityTitle(node: MapEntity, chapters: ReadonlyMap<string, ContentMapNode>, text: ReturnType<typeof usePlotText>) {
    if (node.kind !== "chapter") return node.name || text("ideas.untitled");
    const chapter = chapters.get(node.name);
    return text("map.chapter", {id: chapter?.chapter ?? node.name, title: chapter?.label ?? ""});
}

export function entityTarget(node: MapEntity | undefined | null, chapters: ReadonlyMap<string, ContentMapNode>): ContentMapTarget | undefined {
    if (node?.kind === "chapter") return chapters.get(node.name)?.target;
    if (node?.kind === "event" || node?.kind === "plan") return {kind:"change", id:node.id};
}

export function edgeTitle(e: NetworkEdge, text: ReturnType<typeof usePlotText>) {
    if (e.label) return e.label;
    if (e.via === "idea") return text("relations.note");
    if (e.via === "causes" || e.via === "related") return text(`ideas.${e.via}`);
    return text(`relations.edge.${e.via}`);
}

/** ID 标识实体，两个同名人物各自保留。已删除的灵感卡片不会因旧连线快照重新出现。 */
export function relationNetwork(items: readonly GraphItem[], chapters: Iterable<string>, drafts?: Drafts, ideas?: Board) {
    const nodes = new Map<string, MapEntity>();
    const edges: NetworkEdge[] = [];
    for (const item of items) {
        if ("node" in item) nodes.set(item.node.id, item.node);
        else edges.push(item.edge);
    }
    for (const id of chapters) nodes.set("chapter:" + id, {id: "chapter:" + id, kind: "chapter", name: id});
    for (const root of drafts?.roots ?? []) nodes.set(root.id, root);
    for (const card of ideas?.cards ?? []) {
        const id = "idea:" + card.id;
        nodes.set(id, {id, name: card.text, kind: "note"});
        for (const chapter of card.chapters) edges.push({from: id, to: "chapter:" + chapter, via: "related"});
    }
    for (const link of ideas?.links ?? []) edges.push({from: "idea:" + link.from, to: "idea:" + link.to, via: link.kind});
    for (const note of drafts?.notes ?? []) {
        nodes.set(note.id, {id: note.id, name: note.text, kind: "note"});
        edges.push({from: note.owner, to: note.id, via: "idea"});
    }
    for (const e of drafts?.edges ?? []) edges.push({from: e.from.id, to: e.to.id, label: e.label, via: "named", draftId: e.id});
    return {nodes, edges: edges.filter(e => nodes.has(e.from) && nodes.has(e.to))};
}

export function canCompare(node: MapEntity) {
    return node.kind === "person" || node.kind === "organization" || node.kind === "line";
}
