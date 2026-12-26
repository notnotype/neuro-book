/**
 * 树的纯函数（docs/specs/workbench/files-explorer.md 的“文件夹类型呈现”“基础文件操作”“增量刷新的依赖”，验收 1、3）：
 * 投影、选择、按键与失效规则。输入是 Files 合同形状的列出结果，与真实服务返回的同形（真实链路见 explorer/browse.test.ts）。
 */

import {click, prune} from "@notnotype/nb-tree";
import type {Selection, TreeKey} from "@notnotype/nb-tree";
import {describe, expect, it} from "bun:test";

import type {DirectoryEntry, Listing} from "nbook/plugins/files/shared/contracts";

import {resolveDrop} from "../actions/drop";
import {menuEntries} from "../menu";
import {parentAddress} from "./address";
import {invalidation} from "./invalidate";
import {treeKey} from "./keys";
import type {DirectorySlot, RootState} from "./model";
import {displayLabel, projectRows, projectSessionRows} from "./rows";
import type {EntryRow, Row, SessionNode} from "./rows";
import {followPaths} from "./follow-paths";

const ROOTS: RootState[] = [
    {scheme: "project", address: "project://", kind: "local", group: "work", readOnly: false, focus: null, mounts: null, status: {kind: "live"}},
    {scheme: "user", address: "user://", kind: "local", group: "work", readOnly: false, focus: null, mounts: null, status: {kind: "live"}},
];

const loaded = (listing: Listing): DirectorySlot => ({listing, error: null, loading: false, stale: false});
const plain = (entries: DirectoryEntry[]): Listing => ({folder: "plain", contentRoot: null, entries});
const file = (name: string, extra: Partial<DirectoryEntry> = {}): DirectoryEntry => ({name, kind: "file", ...extra});
const dir = (name: string, extra: Partial<DirectoryEntry> = {}): DirectoryEntry => ({name, kind: "directory", ...extra});

/** 项目根：普通目录、内容文件夹、清单不合法的内容文件夹、活页夹。 */
const SLOTS = new Map<string, DirectorySlot>([
    ["project://", loaded(plain([dir("broken.content", {folder: "content"}), dir("lore.content", {folder: "content"}), dir("plain"), dir("story.binder", {folder: "binder"}), file("top.md")]))],
    ["project://plain", loaded(plain([dir("sub"), file("a.md"), file("index.md")]))],
    ["project://lore.content", loaded({folder: "content", contentRoot: "lore.content", manifest: {status: "ok"}, entries: [
        dir("alice", {title: "爱丽丝", icon: "person", listed: true, body: false}),
        dir("bob", {title: "鲍勃", listed: true, body: true}),
        dir("carol", {listed: true, body: true, leaf: true}),
        {name: "gone", kind: "missing", title: "已删除", listed: true},
        file("stray.md", {listed: false}),
        file("content.xml", {role: "manifest"}),
    ]})],
    ["project://lore.content/bob", loaded({folder: "plain", contentRoot: "lore.content", manifest: {status: "ok"}, entries: [
        dir("sword", {title: "宝剑", listed: true, body: true}),
        file("index.md", {role: "body"}),
    ]})],
    ["project://broken.content", loaded({folder: "content", contentRoot: "broken.content", manifest: {status: "invalid", detail: "第 1 行不是 XML"}, entries: [
        dir("child"),
        file("content.xml", {role: "manifest"}),
    ]})],
    ["project://broken.content/child", loaded({folder: "plain", contentRoot: "broken.content", manifest: {status: "invalid", detail: "第 1 行不是 XML"}, entries: [file("index.md", {role: "body"})]})],
    ["project://story.binder", loaded({folder: "binder", contentRoot: null, entries: [file("binder.xml"), file("ch1.md")]})],
    ["project://empty", loaded(plain([]))],
]);

const EXPANDED = new Set(["project://", "project://plain", "project://lore.content", "project://lore.content/bob", "project://broken.content", "project://broken.content/child", "project://story.binder"]);

const rows = (overrides: {expanded?: ReadonlySet<string>; showManifests?: boolean; slots?: ReadonlyMap<string, DirectorySlot>; roots?: RootState[]} = {}): Row[] =>
    projectRows({roots: overrides.roots ?? ROOTS, slots: overrides.slots ?? SLOTS, expanded: overrides.expanded ?? EXPANDED, showManifests: overrides.showManifests ?? false});

const entry = (all: ReadonlyArray<Row>, id: string): EntryRow => {
    const found = all.find((row) => row.id === id);
    if (found?.kind !== "entry") throw new Error(`没有资源行 ${id}`);
    return found;
};

const ids = (all: ReadonlyArray<Row>): string[] => all.map((row) => row.id);

describe("Spec workbench.files-explorer 文件夹类型呈现：投影", () => {
    it("普通目录：真实名字，index.md 成行，目录只展开不打开；用户资产根默认折叠", () => {
        const all = rows();
        expect(all[0]).toMatchObject({kind: "root", id: "project://", expanded: true});
        expect(all.at(-1)).toMatchObject({kind: "root", id: "user://", expanded: false});
        expect(ids(all).filter((id) => id.startsWith("project://plain/"))).toEqual(["project://plain/sub", "project://plain/a.md", "project://plain/index.md"]);
        expect(entry(all, "project://plain/index.md")).toMatchObject({label: "index.md", opens: "project://plain/index.md", content: false});
        expect(entry(all, "project://plain/sub")).toMatchObject({node: false, expandable: true, opens: null, label: "sub", subtitle: null});
    });

    it("内容文件夹：展示名与可辨的真实名字、节点的正文入口、缺失与未列入；正文与清单文件不单列", () => {
        const all = rows();
        expect(entry(all, "project://lore.content/alice")).toMatchObject({label: "爱丽丝", subtitle: "alice", icon: "person", node: true, body: false, opens: null});
        expect(entry(all, "project://lore.content/bob")).toMatchObject({label: "鲍勃", node: true, body: true, opens: "project://lore.content/bob/index.md"});
        expect(entry(all, "project://lore.content/gone")).toMatchObject({type: "missing", label: "已删除", expandable: false, opens: null});
        expect(entry(all, "project://lore.content/stray.md")).toMatchObject({listed: false, label: "stray.md"});
        // 嵌套层的子目录自身是普通目录类型，仍按内容文件夹呈现。
        expect(entry(all, "project://lore.content/bob/sword")).toMatchObject({label: "宝剑", node: true, body: true, depth: 3});
        expect(ids(all)).not.toContain("project://lore.content/bob/index.md");
        expect(ids(all)).not.toContain("project://lore.content/content.xml");
    });

    it("显示清单文件：清单文件出现，正文仍不单列；活页夹的 binder.xml 不是清单角色，始终按普通文件显示", () => {
        const all = rows({showManifests: true});
        expect(entry(all, "project://lore.content/content.xml")).toMatchObject({manifest: true});
        expect(ids(all)).not.toContain("project://lore.content/bob/index.md");
        expect(entry(rows(), "project://story.binder/binder.xml")).toMatchObject({manifest: false, label: "binder.xml"});
        expect(entry(rows(), "project://story.binder")).toMatchObject({binder: true, node: false});
    });

    it("内容文件夹与活页夹自己的行去掉类型后缀、后缀作副标题；只有正文的节点（叶子）不可展开", () => {
        const all = rows();
        expect(entry(all, "project://lore.content")).toMatchObject({label: "lore", subtitle: ".content"});
        expect(entry(all, "project://story.binder")).toMatchObject({label: "story", subtitle: ".binder"});
        expect(entry(all, "project://lore.content/carol")).toMatchObject({node: true, body: true, expandable: false, expanded: false, opens: "project://lore.content/carol/index.md"});
        expect(entry(all, "project://lore.content/bob")).toMatchObject({expandable: true});
        // 叶子不可展开：展开记录里有它也不展开、不列出。
        expect(entry(rows({expanded: new Set([...EXPANDED, "project://lore.content/carol"])}), "project://lore.content/carol")).toMatchObject({expanded: false});
    });

    it("隐藏 Markdown 扩展名只改显示的名字：没有展示名的 .md 文件去掉 .md，目录、展示名与只有扩展名的名字不变", () => {
        const slots = new Map([["project://", loaded(plain([dir("notes.md"), file("第三章.md"), file(".md"), file("data.json")]))]]);
        const all = rows({slots, expanded: new Set(["project://"])});
        const shown = (id: string, hide: boolean): string => displayLabel(entry(all, id), hide);
        expect(["project://notes.md", "project://第三章.md", "project://.md", "project://data.json"].map((id) => shown(id, true))).toEqual(["notes.md", "第三章", ".md", "data.json"]);
        expect(shown("project://第三章.md", false)).toBe("第三章.md");
        expect(displayLabel(entry(rows(), "project://lore.content/alice"), true)).toBe("爱丽丝");
    });

    it("清单不合法：退回普通目录呈现，问题挂在内容根自己的行上（只这一行），index.md 成行", () => {
        const all = rows();
        expect(all.filter((row) => (row.kind === "root" || row.kind === "entry") && row.problem !== null).map((row) => [row.id, (row.kind === "root" || row.kind === "entry") && row.problem])).toEqual([
            ["project://broken.content", {kind: "manifest", code: "invalid", detail: "第 1 行不是 XML"}],
        ]);
        expect(entry(all, "project://broken.content/child")).toMatchObject({node: false, label: "child"});
        expect(entry(all, "project://broken.content/child/index.md")).toMatchObject({opens: "project://broken.content/child/index.md"});
        // 清单文件仍按角色默认隐藏。
        expect(ids(all)).not.toContain("project://broken.content/content.xml");
    });

    it("目录的状态挂在自己的行上：列出中、读取失败（刷新失败时子项照留）；空目录与收起的目录没有状态，也没有多出的行", () => {
        const slots = new Map(SLOTS);
        slots.set("project://plain/sub", {listing: null, error: null, loading: true, stale: false});
        slots.set("project://story.binder", {listing: null, error: {code: "permission-denied", detail: "没有权限"}, loading: false, stale: false});
        slots.set("project://lore.content", {...(SLOTS.get("project://lore.content") as DirectorySlot), error: {code: "unknown-outcome", detail: "断线"}});
        const all = rows({slots, expanded: new Set([...EXPANDED, "project://plain/sub"])});
        expect(entry(all, "project://plain/sub").problem).toEqual({kind: "loading"});
        expect(entry(all, "project://story.binder").problem).toEqual({kind: "error", code: "permission-denied", detail: "没有权限"});
        expect(entry(all, "project://lore.content").problem).toEqual({kind: "error", code: "unknown-outcome", detail: "断线"});
        // 失败后重新列出：列出期间是转圈。
        slots.set("project://story.binder", {listing: null, error: {code: "permission-denied", detail: "没有权限"}, loading: true, stale: false});
        expect(entry(rows({slots, expanded: new Set([...EXPANDED, "project://plain/sub"])}), "project://story.binder").problem).toEqual({kind: "loading"});
        expect(ids(all)).toContain("project://lore.content/alice");
        expect(ids(all).filter((id) => id.startsWith("project://plain/sub/") || id.startsWith("project://story.binder/"))).toEqual([]);
        expect(entry(rows({slots}), "project://plain/sub").problem).toBeNull();
        expect(all.every((row) => row.kind === "root" || row.kind === "entry")).toBe(true);
        expect(entry(all, "project://plain/a.md")).toMatchObject({position: 2, siblings: 3});
        const empty = rows({slots: new Map([["project://", loaded(plain([dir("empty")]))], ["project://empty", loaded(plain([]))]]), expanded: new Set(["project://", "project://empty"])});
        expect(ids(empty)).toEqual(["project://", "project://empty", "user://"]);
        expect(entry(empty, "project://empty")).toMatchObject({expanded: true, problem: null});
    });

    it("没有绑定项目：项目根不展开，没有子行", () => {
        const all = rows({roots: [{scheme: "project", address: "project://", kind: "local", group: "work", readOnly: false, focus: null, mounts: null, status: {kind: "unbound"}}, ROOTS[1] as RootState]});
        expect(all.map((row) => row.id)).toEqual(["project://", "user://"]);
        expect(all[0]).toMatchObject({expanded: false, status: {kind: "unbound"}});
    });
});

describe("挂载方案的根：投影（w00058 t01）", () => {
    const MOUNTED: RootState[] = [
        ...ROOTS,
        {scheme: "sessions", address: "sessions://", kind: "mounted", group: "agent", readOnly: false, focus: "home", mounts: null, status: {kind: "live"}},
        {scheme: "temps", address: "temps://", kind: "mounted", group: "agent", readOnly: false, focus: null, mounts: null, status: {kind: "live"}},
        {scheme: "skills", address: "skills://", kind: "mounted", group: "reference", readOnly: true, focus: null, mounts: null, status: {kind: "live"}},
    ];
    const virtual = (entries: Array<{name: string; title?: string}>): DirectorySlot => ({
        listing: plain(entries.map((entry) => dir(entry.name))),
        virtual: {kind: "virtual", description: "", entries: entries.map((entry) => ({...entry, address: `x://${entry.name}`}))},
        error: null,
        loading: false,
        stale: false,
    });
    const slots = new Map<string, DirectorySlot>([
        ["sessions://", virtual([{name: "s1", title: "第三章节奏调整"}, {name: "s2"}])],
        ["sessions://s1", loaded(plain([dir("home"), file("session.jsonl")]))],
        ["sessions://s1/home", loaded(plain([file("plan.md")]))],
        ["temps://", virtual([])],
        ["skills://", virtual([{name: "写作"}])],
        ["skills://写作", loaded(plain([file("SKILL.md")]))],
    ]);
    const all = projectRows({roots: MOUNTED, slots, expanded: new Set(["sessions://", "sessions://s1", "sessions://s1/home", "temps://", "skills://", "skills://写作"]), showManifests: false});
    const at = (id: string): Row => all.find((candidate) => candidate.id === id) as Row;

    it("每组第一个根（第一组除外）带组首，只读方案的根只读、谁都不收；空的虚拟根下面一行淡字、根行标空", () => {
        expect(all.filter((candidate) => candidate.kind === "root").map((root) => root.kind === "root" && [root.id, root.groupStart, root.readOnly, root.accepts, root.empty])).toEqual([
            ["project://", false, false, true, false],
            ["user://", false, false, true, false],
            ["sessions://", true, false, false, false],
            ["temps://", false, false, false, true],
            ["skills://", true, true, false, false],
        ]);
        expect(all[all.findIndex((candidate) => candidate.id === "temps://") + 1]).toEqual({kind: "empty", id: "temps://#empty", depth: 1, parent: "temps://", expandable: false, expanded: false, focusable: false, scheme: "temps"});
    });

    it("挂载点显示标题、没有标题时是目录名，都不能改名删除、不收新项；重点子目录不能搬走但收新项；挂载点那一层的其它条目调淡、只读", () => {
        expect(at("sessions://s1")).toMatchObject({label: "第三章节奏调整", subtitle: null, mount: true, movable: false, accepts: false});
        expect(at("sessions://s2")).toMatchObject({label: "s2", mount: true});
        expect(at("sessions://s1/home")).toMatchObject({focus: true, movable: false, accepts: true, dim: false, readOnly: false});
        expect(at("sessions://s1/session.jsonl")).toMatchObject({dim: true, readOnly: true, movable: false});
        expect(at("sessions://s1/home/plan.md")).toMatchObject({movable: true, readOnly: false, root: "mounted"});
        expect(at("skills://写作/SKILL.md")).toMatchObject({readOnly: true, movable: false, dim: false});
        expect(at("skills://写作")).toMatchObject({accepts: false});
    });
});

describe("Spec workbench.files-explorer 基础文件操作：选择", () => {
    // 单击、范围、右键这些通用规则在共用树核心（nb-tree 的 core.test.ts）；这里测资源管理器的行交给它们以后的结果。
    const all = rows();

    it("Shift 范围跨过状态行与新建的输入行：只算根与资源行", () => {
        const creating = projectRows({roots: ROOTS, slots: SLOTS, expanded: EXPANDED, showManifests: false, creating: {parent: "project://plain", entry: "file", before: null}});
        expect(creating.some((row) => row.id === "project://plain#new")).toBe(true);
        expect(click({selected: ["project://plain"], focus: "project://plain", anchor: "project://plain"}, creating, "project://plain/sub", {toggle: false, range: true}).selected).toEqual(["project://plain", "project://plain/sub"]);
    });

    it("可见行变了：不可见的去掉；焦点回到最近的可见祖先（按地址找），没有祖先时到原位置附近", () => {
        const state: Selection = {selected: ["project://plain/a.md", "project://top.md"], focus: "project://plain/a.md", anchor: "project://plain/a.md"};
        const collapsed = rows({expanded: new Set([...EXPANDED].filter((id) => id !== "project://plain"))});
        expect(prune(state, collapsed, all, parentAddress)).toEqual({selected: ["project://top.md"], focus: "project://plain", anchor: null});
        const userOnly = rows({roots: [ROOTS[1] as RootState]});
        expect(prune({selected: [], focus: "project://plain/a.md", anchor: null}, userOnly, all, parentAddress).focus).toBe("user://");
    });

    it("改名与删除：选择与焦点按段边界跟随，被删的移除", () => {
        const state: Selection = {selected: ["project://plain/sub/x.md", "project://plain/subway.md", "project://top.md"], focus: "project://plain/sub", anchor: "project://top.md"};
        expect(followPaths(state, {moves: [{from: "project://plain/sub", to: "project://plain/sub2"}], removed: ["project://top.md"]})).toEqual({
            selected: ["project://plain/sub2/x.md", "project://plain/subway.md"],
            focus: "project://plain/sub2",
            anchor: null,
        });
    });
});

describe("Spec workbench.files-explorer 基础文件操作：树内按键", () => {
    const all = rows();
    const key = (name: string, modifiers: Partial<TreeKey> = {}): TreeKey => ({key: name, shift: false, toggle: false, alt: false, ...modifiers});
    const at = (id: string): Selection => ({selected: [id], focus: id, anchor: id});

    it("上下移动焦点与选择；Ctrl 加方向键只移焦点，Space 切换选择；Shift 加方向键扩展范围；Home/End", () => {
        expect(treeKey(all, at("project://plain/sub"), key("ArrowDown"), 10)).toEqual({kind: "select", selection: at("project://plain/a.md")});
        expect(treeKey(all, at("project://plain/sub"), key("ArrowDown", {toggle: true}), 10)).toEqual({kind: "select", selection: {...at("project://plain/sub"), focus: "project://plain/a.md"}});
        expect(treeKey(all, {...at("project://plain/sub"), focus: "project://plain/a.md"}, key(" "), 10)).toEqual({kind: "select", selection: {selected: ["project://plain/sub", "project://plain/a.md"], focus: "project://plain/a.md", anchor: "project://plain/a.md"}});
        expect(treeKey(all, at("project://plain/sub"), key("ArrowDown", {shift: true}), 10)).toEqual({kind: "select", selection: {selected: ["project://plain/sub", "project://plain/a.md"], focus: "project://plain/a.md", anchor: "project://plain/sub"}});
        expect(treeKey(all, at("project://plain/sub"), key("Home"), 10)).toEqual({kind: "select", selection: at("project://")});
        expect(treeKey(all, at("project://plain/sub"), key("End"), 10)).toEqual({kind: "select", selection: at("user://")});
    });

    it("右键展开或进入第一个子项；左键收起或回到父目录；没有子项的不动", () => {
        expect(treeKey(all, at("project://plain/sub"), key("ArrowRight"), 10)).toEqual({kind: "expand", id: "project://plain/sub"});
        expect(treeKey(all, at("project://plain"), key("ArrowRight"), 10)).toEqual({kind: "select", selection: at("project://plain/sub")});
        expect(treeKey(all, at("project://plain"), key("ArrowLeft"), 10)).toEqual({kind: "collapse", id: "project://plain"});
        expect(treeKey(all, at("project://plain/a.md"), key("ArrowLeft"), 10)).toEqual({kind: "select", selection: at("project://plain")});
        expect(treeKey(all, at("project://plain/a.md"), key("ArrowRight"), 10)).toEqual({kind: "none"});
    });

    it("Enter：文件与有正文的节点打开，没有正文的节点与普通目录展开收起", () => {
        expect(treeKey(all, at("project://plain/a.md"), key("Enter"), 10)).toEqual({kind: "open", address: "project://plain/a.md"});
        expect(treeKey(all, at("project://lore.content/bob"), key("Enter"), 10)).toEqual({kind: "open", address: "project://lore.content/bob/index.md"});
        expect(treeKey(all, at("project://lore.content/alice"), key("Enter"), 10)).toEqual({kind: "expand", id: "project://lore.content/alice"});
        expect(treeKey(all, at("project://plain"), key("Enter"), 10)).toEqual({kind: "collapse", id: "project://plain"});
    });

    it("Ctrl+A 全选可见的资源行：不含根、缺失条目、状态行与隐藏的正文", () => {
        const effect = treeKey(all, at("project://plain/a.md"), key("a", {toggle: true}), 10);
        if (effect.kind !== "select") throw new Error(`Ctrl+A 没有选择：${effect.kind}`);
        const {selected} = effect.selection;
        expect(selected).toContain("project://lore.content/stray.md");
        expect(selected).not.toContain("project://");
        expect(selected).not.toContain("project://lore.content/gone");
        expect(selected).not.toContain("project://lore.content/bob/index.md");
        expect(selected.some((id) => id.includes("#"))).toBe(false);
    });

    it("Shift+F10 与 ContextMenu 键在焦点行开菜单；其它键不处理", () => {
        expect(treeKey(all, at("project://plain/a.md"), key("F10", {shift: true}), 10)).toEqual({kind: "menu", id: "project://plain/a.md"});
        expect(treeKey(all, at("project://plain/a.md"), key("ContextMenu"), 10)).toEqual({kind: "menu", id: "project://plain/a.md"});
        expect(treeKey(all, at("project://plain/a.md"), key("x"), 10)).toEqual({kind: "none"});
    });

    it("具名动作的键给出命令 id：F2 改名、Delete 删除、Ctrl/Meta+C/X/V 复制剪切粘贴、Escape 清除剪切、Alt+上下 上移下移；带别的修饰键不算", () => {
        expect(treeKey(all, at("project://plain/a.md"), key("c", {toggle: true}), 10)).toEqual({kind: "command", id: "nbook.files.copy"});
        expect(treeKey(all, at("project://plain/a.md"), key("X", {toggle: true}), 10)).toEqual({kind: "command", id: "nbook.files.cut"});
        expect(treeKey(all, at("project://plain/a.md"), key("v", {toggle: true}), 10)).toEqual({kind: "command", id: "nbook.files.paste"});
        expect(treeKey(all, at("project://plain/a.md"), key("Escape"), 10)).toEqual({kind: "command", id: "nbook.files.clear-cut"});
        expect(treeKey(all, at("project://plain/a.md"), key("v", {toggle: true, shift: true}), 10)).toEqual({kind: "none"});
        expect(treeKey(all, at("project://plain/a.md"), key("c"), 10)).toEqual({kind: "none"});
        expect(treeKey(all, at("project://plain/a.md"), key("F2"), 10)).toEqual({kind: "command", id: "nbook.files.rename"});
        expect(treeKey(all, at("project://plain/a.md"), key("Delete"), 10)).toEqual({kind: "command", id: "nbook.files.delete"});
        expect(treeKey(all, at("project://plain/a.md"), key("ArrowUp", {alt: true}), 10)).toEqual({kind: "command", id: "nbook.files.move-up"});
        expect(treeKey(all, at("project://plain/a.md"), key("ArrowDown", {alt: true}), 10)).toEqual({kind: "command", id: "nbook.files.move-down"});
        expect(treeKey(all, at("project://plain/a.md"), key("ArrowDown", {alt: true, shift: true}), 10)).toEqual({kind: "none"});
        expect(treeKey(all, at("project://plain/a.md"), key("Delete", {toggle: true}), 10)).toEqual({kind: "none"});
    });
});

describe("会话视图的“子会话”分组（files-explorer.md 的“会话视图”）", () => {
    const mounted = (scheme: string, focus: string | null): RootState => ({scheme, address: `${scheme}://`, kind: "mounted", group: "agent", readOnly: false, focus, mounts: "session", status: {kind: "live"}});
    const node = (id: string, children?: SessionNode[]): SessionNode => ({id, title: id, updatedAt: 1, hasTemps: false, open: false, current: false, ...(children === undefined ? {} : {children})});
    const SESSIONS = [node("main", [node("c1", [node("g1")]), node("c2")]), node("alone")];
    const homes = new Map<string, DirectorySlot>(["main", "c1", "alone"].flatMap((id) => [
        [`sessions://${id}`, loaded(plain([dir("home"), file("session.jsonl")]))] as const,
        [`sessions://${id}/home`, loaded(plain([file("plan.md")]))] as const,
    ]));
    const project = (...expanded: string[]): Row[] => projectSessionRows({roots: [mounted("sessions", "home"), mounted("temps", null)], slots: homes, expanded: new Set(expanded), showManifests: false, showLog: true, query: "", sessions: SESSIONS});
    const press = (all: Row[], focus: string, name: string, selected: string[] = [], extra: Partial<TreeKey> = {}) => treeKey(all, {selected, focus, anchor: null}, {key: name, shift: false, toggle: false, alt: false, ...extra}, 10);

    it("展开的主会话第一行是收着的“子会话”，下面仍是它自己的文件；没有子会话的没有这一行；三层逐级展开、缩进与上级正确", () => {
        expect(project("sessions://main", "sessions://main/home", "sessions://alone", "sessions://alone/home").map((row) => row.id)).toEqual([
            "sessions://main", "sessions://main#children", "sessions://main/home/plan.md", "sessions://main/session.jsonl",
            "sessions://alone", "sessions://alone/home/plan.md", "sessions://alone/session.jsonl",
        ]);
        const all = project("sessions://main", "sessions://main#children", "sessions://c1", "sessions://c1#children");
        expect(all.map((row) => [row.id, row.depth, row.parent])).toEqual([
            ["sessions://main", 0, "sessions://"],
            ["sessions://main#children", 1, "sessions://main"],
            ["sessions://c1", 2, "sessions://main#children"],
            ["sessions://c1#children", 3, "sessions://c1"],
            ["sessions://g1", 4, "sessions://c1#children"],
            ["sessions://c1/home/plan.md", 3, "sessions://c1"],
            ["sessions://c1/session.jsonl", 3, "sessions://c1"],
            ["sessions://c2", 2, "sessions://main#children"],
            ["sessions://main/home/plan.md", 1, "sessions://main"],
            ["sessions://main/session.jsonl", 1, "sessions://main"],
            ["sessions://alone", 0, "sessions://"],
        ]);
        const place = (id: string) => all.flatMap((row) => (row.id === id && (row.kind === "entry" || row.kind === "session-group") ? [[row.position, row.siblings]] : []))[0];
        expect([place("sessions://main#children"), place("sessions://main/session.jsonl"), place("sessions://c2")]).toEqual([[1, 3], [3, 3], [2, 2]]);
    });

    it("按键：上下键走到分组只移焦点；左右、Enter 收展与跳上级；焦点在分组上时文件动作不作用到别处选着的文件", () => {
        const closed = project("sessions://main");
        const group = "sessions://main#children";
        expect(press(closed, "sessions://main", "ArrowDown", ["sessions://main"])).toEqual({kind: "select", selection: {selected: ["sessions://main"], focus: group, anchor: null}});
        expect(press(closed, group, "ArrowRight")).toEqual({kind: "expand", id: group});
        expect(press(closed, group, "Enter")).toEqual({kind: "expand", id: group});
        expect(press(closed, group, "ArrowLeft")).toMatchObject({kind: "select", selection: {focus: "sessions://main"}});
        const open = project("sessions://main", group);
        expect(press(open, group, "ArrowRight")).toMatchObject({kind: "select", selection: {focus: "sessions://c1"}});
        expect(press(open, group, "ArrowLeft")).toEqual({kind: "collapse", id: group});
        expect(press(open, "sessions://c1", "ArrowLeft")).toMatchObject({kind: "select", selection: {focus: group}});
        for (const name of ["Delete", "F2"]) expect(press(open, group, name, ["sessions://main/home/plan.md"])).toEqual({kind: "none"});
        for (const name of ["c", "x", "v"]) expect(press(open, group, name, ["sessions://main/home/plan.md"], {toggle: true})).toEqual({kind: "none"});
        // 全选不含分组。
        expect(press(open, group, "a", [], {toggle: true})).toMatchObject({selection: {selected: expect.not.arrayContaining([group]) as string[]}});
    });

    it("拖动：分组不收东西，也没有菜单；落在会话行与分组之间仍是移进这个会话", () => {
        const all = project("sessions://main", "sessions://main/home");
        const over = (id: string, offset: number) => resolveDrop(["sessions://main/home/sub/a.md"], all, {id, offset, x: 0}, () => null);
        expect(over("sessions://main#children", 0.5)).toEqual({kind: "none"});
        expect(over("sessions://main", 0.9)).toMatchObject({kind: "move", target: "sessions://main/home"});
        const group = all.find((row) => row.kind === "session-group")!;
        const everything = {create: true, rename: true, delete: true, createContent: true, convert: true, display: true, include: true, drop: true, moveUp: true, moveDown: true, copy: true, cut: true, paste: true};
        expect(menuEntries(group, everything, {t: () => "x"} as unknown as Parameters<typeof menuEntries>[2])).toEqual([]);
    });
});

describe("Spec workbench.files-explorer 增量刷新的依赖：失效规则", () => {
    const user = {kind: "user", plugin: null} as const;
    const loadedDirs = ["project://", "project://lore.content", "project://lore.content/bob", "project://lore.content/bob/sword", "project://plain", "project://plain/sub"];

    it("普通变化标脏父目录；改名标脏新旧父目录、作废旧子树并改写地址；删除作废并移除", () => {
        const change = invalidation("project", [
            {type: "created", path: "plain/new.md", source: user},
            {type: "renamed", path: "plain/sub2", from: "plain/sub", source: user},
            {type: "deleted", path: "top.md", source: user},
        ], loadedDirs);
        expect([...change.dirty]).toEqual(expect.arrayContaining(["project://plain", "project://"]));
        expect(change.gone).toEqual(["project://plain/sub", "project://top.md"]);
        expect(change.moves).toEqual([{from: "project://plain/sub", to: "project://plain/sub2"}]);
        expect(change.removed).toEqual(["project://top.md"]);
    });

    it("清单变化标脏同一内容根下全部已加载的层；节点正文的增删还标脏列出该节点的上一层", () => {
        const manifest = invalidation("project", [{type: "changed", path: "lore.content/content.xml", source: user}], loadedDirs);
        expect([...manifest.dirty]).toEqual(expect.arrayContaining(["project://lore.content", "project://lore.content/bob", "project://lore.content/bob/sword"]));
        expect([...manifest.dirty]).not.toContain("project://plain");
        const body = invalidation("project", [{type: "created", path: "lore.content/bob/sword/index.md", source: user}], loadedDirs);
        expect([...body.dirty]).toEqual(expect.arrayContaining(["project://lore.content/bob/sword", "project://lore.content/bob"]));
    });
});
