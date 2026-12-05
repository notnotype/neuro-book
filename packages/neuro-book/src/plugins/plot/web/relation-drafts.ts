import {Type} from "typebox";
import type {Static} from "typebox";
import {defineRecord} from "nbook/shared/storage";
import type {StorageService} from "nbook/shared/storage";
import {createProjectDraft} from "./project-draft";

// 自拟节点使用 local: 前缀。世界引擎节点只存引用与当时显示的名字，不写入设定。
const entity = Type.Object({id: Type.String(), name: Type.String(), kind: Type.Union([Type.Literal("person"), Type.Literal("organization"), Type.Literal("line")])});
const endpoint = Type.Object({...entity.properties, kind: Type.Union([entity.properties.kind, Type.Literal("event"), Type.Literal("plan"), Type.Literal("chapter"), Type.Literal("note")])});
const schema = Type.Object({
    roots: Type.Array(entity),
    edges: Type.Array(Type.Object({id: Type.String(), from: endpoint, to: endpoint, label: Type.String()})),
    notes: Type.Array(Type.Object({id: Type.String(), owner: Type.String(), text: Type.String()})),
});
export type Drafts = Static<typeof schema>;
export type DraftRoot = Static<typeof entity>;
const record = defineRecord({key: "relation-drafts", scope: "project", locality: "shared", version: 1, maxBytes: 1024 * 1024, schema});
export function createRelationDrafts(storage: StorageService) {
    return createProjectDraft<Drafts>(storage, record, () => ({roots: [], edges: [], notes: []}), data => {
        const ids = [...data.roots, ...data.edges, ...data.notes].map(item => item.id);
        return new Set(ids).size === ids.length && data.roots.every(item => item.id.startsWith("local:"));
    });
}
export type RelationDrafts = ReturnType<typeof createRelationDrafts>;
