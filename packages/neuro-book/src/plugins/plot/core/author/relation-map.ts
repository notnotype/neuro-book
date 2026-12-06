import type {CanonReadView, Mode, ReadPosition} from "@notnotype/nb-canon/schema";
import {REL_COMPONENT} from "nbook/plugins/canon/shared/contracts";
import {COMPONENT_IDS, ENTRY_TYPES} from "../../shared/declarations";
import {PLOT_LINE_TYPE} from "../decisions";
import {perViewCache} from "../view-cache";

export type RootKind = "person" | "organization" | "line";
export type MapEntity = {id: string; name: string; kind: RootKind | "event" | "plan" | "chapter" | "note"};
export type RelationRow = {node: MapEntity; via?: "named" | "event" | "line" | "participant" | "placed" | "told"; label?: string; incoming?: boolean};
type Index = {roots: RelationRow[]; events: MapEntity[]; branches: Map<string, RelationRow[]>};
export type RelationEdge = {from: string; to: string; via: NonNullable<RelationRow["via"]> | "idea" | "causes" | "related"; label?: string};
export type GraphItem = {node: MapEntity} | {edge: RelationEdge};
const graphCache = perViewCache<GraphItem[]>();

/** 树的双向投影还原为每条原始有向边，浏览器可按页读取全书，不逐个展开人物。 */
export function relationGraph(view: CanonReadView, position: ReadPosition, mode: Mode, wholeBook = false): GraphItem[] {
    return graphCache(view, JSON.stringify([position, mode, wholeBook]), () => {
        const index = relationIndex(view, position, mode, wholeBook);
        const nodes = new Map(index.roots.map(({node}) => [node.id, node]));
        for (const event of index.events) nodes.set(event.id, event);
        const edges: GraphItem[] = [];
        for (const [from, rows] of index.branches) {
            for (const {node, via, label, incoming} of rows) {
                // participant 是人物 → 事件／剧情线的反向分支。
                if (!via || incoming || via === "participant") continue;
                nodes.set(node.id, node);
                edges.push({edge: {from, to: node.id, via, ...(label ? {label} : {})}});
            }
        }
        return [...Array.from(nodes.values(), node => ({node})), ...edges];
    });
}
const cached = perViewCache<Index>();

/** 入边保留原方向与原称谓。人物和剧情线的关联须有同一个事件为据。 */
export function relationIndex(view: CanonReadView, position: ReadPosition, mode: Mode, wholeBook = false): Index {
    return cached(view, JSON.stringify([position, mode, wholeBook]), () => {
        const roots: RelationRow[] = [];
        const entities = new Map<string, MapEntity>();
        const branches = new Map<string, RelationRow[]>();
        const recorded: Array<{from: string; to: string; label: string}> = [];
        const seen = new Set<string>();
        function append(from: string, row: RelationRow) {
            const key = JSON.stringify([from, row.node.id, row.via, row.label, row.incoming]);
            if (seen.has(key)) return;
            seen.add(key);
            const rows = branches.get(from) ?? [];
            rows.push(row);
            branches.set(from, rows);
        }
        for (const e of view.entries()) {
            const kind = e.type === ENTRY_TYPES.person ? "person" : e.type === ENTRY_TYPES.organization ? "organization" : e.type === PLOT_LINE_TYPE ? "line" : null;
            if (!kind || e.deleted) continue;
            const state = view.entry(e.id, position, mode);
            if (!state || state === "chapter-not-found" || !state.appeared || state.deleted) continue;
            const node = {kind, id: e.id, name: state.name || e.id} satisfies MapEntity;
            entities.set(e.id, node);
            roots.push({node});
            for (const ns of Object.values(state.namespaces)) {
                const field = ns.type === REL_COMPONENT ? "关系" : ns.type === COMPONENT_IDS.attitude ? "态度" : null;
                if (!field) continue;
                const rows = ns.fields[field]?.value;
                if (Array.isArray(rows)) for (const row of rows) {
                    if (row && typeof row.id === "string" && typeof row[field] === "string" && row[field].trim()) recorded.push({from: e.id, to: row.id, label: row[field]});
                }
            }
        }
        for (const {from, to, label} of recorded) {
            const a = entities.get(from), b = entities.get(to);
            if (!a || !b) continue;
            append(from, {node: b, via: "named", label});
            append(to, {node: a, via: "named", label, incoming: true});
        }
        const events: MapEntity[] = [];
        const changes = view.changes({status: "active", order: "asc", ...(wholeBook ? {} : {before: {position, mode}})});
        for (const c of changes) {
            if (c.nature === "fork") continue;
            if (!wholeBook && c.kind === "written" && c.patches.length && !view.outcome(c.id)?.applied) continue;
            const event: MapEntity = {id: c.id, name: c.text, kind: c.kind === "plan" ? "plan" : "event"};
            events.push(event);
            const people = new Set([...c.involves, ...(c.cast ?? []).flatMap(m => m.as ? [m.as] : m.who ? [m.who] : [])]);
            const lines = c.lines.map(id => entities.get(id)).filter(n => n?.kind === "line");
            for (const line of lines) if (line) append(line.id, {node: event, via: "event"});
            for (const id of people) {
                const person = entities.get(id);
                if (!person || person.kind === "line") continue;
                append(id, {node: event, via: "event"});
                append(c.id, {node: person, via: "participant"});
                for (const line of lines) if (line) {
                    append(id, {node: line, via: "line"});
                    append(line.id, {node: person, via: "participant"});
                }
            }
            const chapter = (id: string, via: "placed" | "told") => append(c.id, {node: {id: "chapter:" + id, kind: "chapter", name: id}, via});
            if (c.at.kind === "chapter") chapter(c.at.chapter, "placed");
            if (wholeBook) for (const t of c.told) if (t.source === "chapter" && t.chapter) chapter(t.chapter, "told");
        }
        if (!wholeBook && position.kind === "chapter") {
            const visible = new Set(events.map(event => event.id));
            for (const {owner, telling} of view.tellings({effective: true, until: position})) {
                if (owner.kind !== "change" || !visible.has(owner.id) || telling.source !== "chapter" || !telling.chapter) continue;
                append(owner.id, {node: {id: "chapter:" + telling.chapter, kind: "chapter", name: telling.chapter}, via: "told"});
            }
        }
        return {roots, events, branches};
    });
}
