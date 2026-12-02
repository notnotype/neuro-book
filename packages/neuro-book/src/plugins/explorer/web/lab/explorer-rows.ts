/**
 * 资源管理器零件的 Lab 数据：树的投影结果（`explorer/web/tree/rows.ts` 的 `Row`）写成固定的 JSON，覆盖三类文件夹、
 * 缺失与未列入、无正文与需要剧情插件、叶子节点、几种文件类型，以及挂在目录行上的状态（列出中、读取失败、清单不合法）。
 * 只是数据，不引用资源管理器的实现。
 */

import type {EntryRow, RootRow, Row} from "nbook/plugins/explorer/web/tree/rows";

const root = (scheme: string, expanded: boolean, extra: Partial<RootRow> = {}): RootRow => ({
    kind: "root", id: `${scheme}://`, depth: 0, parent: null, expandable: extra.status?.kind !== "unbound", scheme, address: `${scheme}://`, root: "local", group: "work", groupStart: false, readOnly: false, accepts: true, expanded, empty: false, status: {kind: "live"}, problem: null, ...extra,
});

const entry = (address: string, depth: number, label: string, extra: Partial<EntryRow> = {}): EntryRow => {
    const name = address.slice(address.lastIndexOf("/") + 1);
    return {
        kind: "entry", id: address, depth, address, parent: address.slice(0, address.lastIndexOf("/")) || "project://", name, label, subtitle: label === name ? null : name, icon: null,
        type: "file", folder: null, content: false, node: false, body: false, listed: null, manifest: false, binder: false, expandable: false, expanded: false,
        opens: address, position: 1, siblings: 1, cut: false, mount: false, focus: false, readOnly: false, dim: false, root: "local", accepts: false, movable: true, current: false, problem: null, ...extra,
    };
};

const directory = {type: "directory", expandable: true, opens: null, accepts: true} as const;

export const EXPLORER_ROWS: Row[] = [
    root("project", true),
    entry("project://lore.content", 1, "lore", {...directory, subtitle: ".content", folder: "content", expanded: true, position: 1, siblings: 7}),
    entry("project://lore.content/alice", 2, "爱丽丝", {...directory, content: true, node: true, listed: true, position: 1, siblings: 5}),
    entry("project://lore.content/bob", 2, "鲍勃", {...directory, content: true, node: true, body: true, listed: true, expanded: true, opens: "project://lore.content/bob/index.md", position: 2, siblings: 5}),
    entry("project://lore.content/bob/portrait.png", 3, "立绘", {content: true, listed: true, position: 1, siblings: 1}),
    entry("project://lore.content/carol", 2, "卡萝", {type: "directory", content: true, node: true, body: true, listed: true, opens: "project://lore.content/carol/index.md", position: 3, siblings: 5}),
    entry("project://lore.content/gone", 2, "已删除的条目", {type: "missing", content: true, listed: true, opens: null, position: 4, siblings: 5}),
    entry("project://lore.content/stray.md", 2, "stray.md", {content: true, listed: false, position: 5, siblings: 5}),
    entry("project://broken.content", 1, "broken", {...directory, subtitle: ".content", folder: "content", expanded: true, position: 2, siblings: 7, problem: {kind: "manifest", code: "invalid", detail: "第 1 行不是合法的 XML"}}),
    entry("project://broken.content/index.md", 2, "index.md", {position: 1, siblings: 1}),
    entry("project://story.binder", 1, "story", {...directory, subtitle: ".binder", folder: "binder", binder: true, position: 3, siblings: 7}),
    entry("project://plain", 1, "plain", {...directory, expanded: true, position: 4, siblings: 7, problem: {kind: "loading"}}),
    entry("project://locked", 1, "locked", {...directory, expanded: true, position: 5, siblings: 7, problem: {kind: "error", code: "permission-denied", detail: "没有读取权限"}}),
    entry("project://索引.json", 1, "索引.json", {position: 6, siblings: 7}),
    entry("project://第三章.md", 1, "第三章.md", {position: 7, siblings: 7}),
    root("user", true),
];

/** 大目录：几百行，看虚拟滚动与长名字。 */
export function manyRows(count: number): Row[] {
    return [
        root("project", true),
        ...Array.from({length: count}, (_, index) => entry(`project://第${String(index + 1)}章 一个相当长的章节标题，用来看窄栏里的截断.md`, 1, `第${String(index + 1)}章 一个相当长的章节标题，用来看窄栏里的截断.md`, {position: index + 1, siblings: count})),
        root("user", false),
    ];
}

export const UNBOUND_ROWS: Row[] = [
    root("project", false, {accepts: false, status: {kind: "unbound"}}),
    root("user", false, {accepts: false, status: {kind: "ended", reason: "provider-stopped"}}),
];

/** 挂载方案的根（docs/specs/workbench/files-explorer.md）：三组之间的分隔线、会话的标题与 `home`、调淡的 `session.jsonl`、只读的锁、没有条目的虚拟根。 */
export const MOUNTED_ROWS: Row[] = [
    root("project", false),
    root("user", false),
    root("sessions", true, {root: "mounted", group: "agent", groupStart: true, accepts: false}),
    entry("sessions://s1", 1, "第三章节奏调整", {...directory, accepts: false, mount: true, movable: false, root: "mounted", expanded: true, current: true, position: 1, siblings: 2}),
    entry("sessions://s1/home", 2, "home", {...directory, focus: true, movable: false, root: "mounted", expanded: true, position: 1, siblings: 2}),
    entry("sessions://s1/home/plan.md", 3, "plan.md", {root: "mounted", position: 1, siblings: 1}),
    entry("sessions://s1/session.jsonl", 2, "session.jsonl", {root: "mounted", readOnly: true, dim: true, movable: false, position: 2, siblings: 2}),
    entry("sessions://s2", 1, "伏笔检查", {...directory, accepts: false, mount: true, movable: false, root: "mounted", position: 2, siblings: 2}),
    root("profiles", false, {root: "mounted", group: "agent", accepts: false}),
    root("temps", true, {root: "mounted", group: "agent", accepts: false, empty: true}),
    {kind: "empty", id: "temps://#empty", depth: 1, parent: "temps://", expandable: false, expanded: false, focusable: false, scheme: "temps"},
    root("skills", false, {root: "mounted", group: "reference", groupStart: true, readOnly: true, accepts: false}),
    root("stickers", false, {root: "mounted", group: "reference", readOnly: true, accepts: false}),
];
