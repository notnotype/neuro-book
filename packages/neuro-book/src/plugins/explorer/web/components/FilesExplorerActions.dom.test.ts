/**
 * FilesExplorerView 的动作界面（同名 .md 与 ExplorerRow、ExplorerFeedback 的 .md）：内联输入的按键与输入法组字、错误的
 * 关联、右键菜单按菜单项发出命令、删除确认框默认在取消上、展示名对话框、碰撞对话框各按钮、结果区的逐项结果、进行中
 * 与结果未知、剪切标记。行数据由真实的投影
 * 算出，菜单项由真实的 `menuEntries` 算出。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";

import type {DirectoryEntry, Listing} from "nbook/plugins/files/shared/contracts";
import {filesCatalogs} from "nbook/plugins/files/web/text";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import type {Availability, Dialog, OperationReport, Unknown} from "../controller";
import {menuEntries} from "../menu";
import type {DirectorySlot, RootState} from "../tree/model";
import {creatingId, projectRows} from "../tree/rows";
import type {EntryRow} from "../tree/rows";
import {explorerCatalogs} from "../text";
import FilesExplorerView from "./FilesExplorerView.vue";

const ROOTS: RootState[] = [
    {scheme: "project", address: "project://", kind: "local", group: "work", readOnly: false, focus: null, mounts: null, status: {kind: "live"}},
    {scheme: "user", address: "user://", kind: "local", group: "work", readOnly: false, focus: null, mounts: null, status: {kind: "live"}},
];
const loaded = (listing: Listing): DirectorySlot => ({listing, error: null, loading: false, stale: false});
const dir = (name: string, extra: Partial<DirectoryEntry> = {}): DirectoryEntry => ({name, kind: "directory", ...extra});

const SLOTS = new Map<string, DirectorySlot>([
    ["project://", loaded({folder: "plain", contentRoot: null, entries: [dir("lore.content", {folder: "content"}), dir("plain"), {name: "a.md", kind: "file"}]})],
    ["project://lore.content", loaded({folder: "content", contentRoot: "lore.content", manifest: {status: "ok"}, entries: [dir("alice", {title: "爱丽丝", listed: true, body: false}), {name: "gone", kind: "missing", listed: true}]})],
]);

const rows = (creating: {parent: string; entry: "file" | "directory"; before: string | null} | null = null) => projectRows({roots: ROOTS, slots: SLOTS, expanded: new Set(["project://", "project://lore.content"]), showManifests: false, creating});

const ALL: Availability = {create: true, rename: true, delete: true, createContent: true, convert: true, display: true, include: true, drop: true, moveUp: true, moveDown: false, copy: true, cut: true, paste: false};

/** 中文界面的翻译端口：菜单项文字（`menuEntries`）与组件注入共用。 */
const port = testTextPort("zh-CN", {"nbook.explorer": explorerCatalogs, "nbook.files": filesCatalogs});

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

function view(props: Record<string, unknown> = {}) {
    const wrapper = mount(FilesExplorerView, {props: {rows: rows(), selected: [], focus: null, showManifests: false, ready: true, notice: null, problem: null, handleKey: () => "none" as const, ...props}, attachTo: document.body, global: {provide: provideText(port)}});
    mounted.push(wrapper);
    return wrapper;
}

describe("FilesExplorerView：内联输入", () => {
    it("新建的输入行挂上即获得焦点；Enter 提交、Escape 取消且不冒泡；输入法组字中的 Enter 不提交；输入交给宿主", async () => {
        const wrapper = view({rows: rows({parent: "project://lore.content", entry: "file", before: "gone"}), editing: {id: creatingId("project://lore.content"), name: "", error: null, busy: false}});
        await flushPromises();
        const input = wrapper.get("[data-explorer-edit] input");
        expect(document.activeElement).toBe(input.element);
        expect(input.attributes("aria-label")).toBe("新文件的名字");
        const order = wrapper.findAll("[data-explorer-row], [data-explorer-edit]").map((item) => item.attributes("data-explorer-row") ?? "edit");
        expect(order.indexOf("edit")).toBe(order.indexOf("project://lore.content/gone") - 1);

        await input.setValue("新章");
        expect(wrapper.emitted("edit-input")).toEqual([["新章"]]);
        input.element.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", isComposing: true, bubbles: true}));
        expect(wrapper.emitted("edit-commit")).toBeUndefined();
        await input.trigger("keydown", {key: "Enter"});
        expect(wrapper.emitted("edit-commit")).toHaveLength(1);
        const escape = new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true});
        let reachedTree = false;
        wrapper.get("[role=tree]").element.addEventListener("keydown", () => {
            reachedTree = true;
        });
        input.element.dispatchEvent(escape);
        expect(wrapper.emitted("edit-cancel")).toHaveLength(1);
        expect(reachedTree).toBe(false);
    });

    it("改名：已显示的资源行换成输入框并拿到焦点；提交中只读不禁用，焦点留在框里；错误原位显示并与输入框关联", async () => {
        const wrapper = view();
        await flushPromises();
        await wrapper.setProps({editing: {id: "project://a.md", name: "a.md", error: null, busy: false}});
        await flushPromises();
        const input = wrapper.get("[data-explorer-edit=\"project://a.md\"] input");
        expect(document.activeElement).toBe(input.element);
        await wrapper.setProps({editing: {id: "project://a.md", name: "b.md", error: null, busy: true}});
        expect((input.element as HTMLInputElement).readOnly).toBe(true);
        expect((input.element as HTMLInputElement).disabled).toBe(false);
        expect(document.activeElement).toBe(input.element);
        await wrapper.setProps({editing: {id: "project://a.md", name: "a.md", error: "已存在同名项", busy: false}});
        await flushPromises();
        const editing = wrapper.get("[data-explorer-edit=\"project://a.md\"]");
        expect(editing.attributes("role")).toBe("treeitem");
        // 改名的行仍带完整的同层位置；输入框有说明在改哪个资源的名称。
        expect(editing.attributes()).toMatchObject({"aria-posinset": "3", "aria-setsize": "3", "aria-description": "project://a.md"});
        expect(input.attributes("aria-label")).toBe("重命名 a.md");
        const error = wrapper.get("[data-explorer-input-error]");
        expect(error.text()).toBe("已存在同名项");
        expect(error.attributes("role")).toBe("alert");
        expect(wrapper.get("[data-explorer-edit] [aria-describedby]").attributes("aria-describedby")).toBe(error.attributes("id"));
    });
});

describe("FilesExplorerView：右键菜单", () => {
    it("资源行的菜单按可用性列出动作，点一项发出它的命令；根行只有新建", async () => {
        const alice = rows().find((row) => row.id === "project://lore.content/alice") as EntryRow;
        const wrapper = view({menu: {x: 10, y: 20, entries: menuEntries(alice, ALL, port)}});
        await flushPromises();
        const labels = [...document.querySelectorAll("[role=menuitem]")].map((item) => item.textContent?.trim());
        expect(labels).toEqual(["新建文件", "新建文件夹", "剪切Ctrl+X", "复制Ctrl+C", "粘贴Ctrl+V", "复制路径", "复制相对路径", "重命名F2", "创建内容", "修改展示名与图标", "上移Alt+↑", "下移Alt+↓", "删除Delete"]);
        const down = [...document.querySelectorAll<HTMLButtonElement>("[role=menuitem]")].find((item) => item.textContent?.includes("下移"));
        expect(down?.disabled).toBe(true);
        [...document.querySelectorAll<HTMLButtonElement>("[role=menuitem]")].find((item) => item.textContent?.includes("创建内容"))?.click();
        expect(wrapper.emitted("menu-command")).toEqual([["nbook.files.create-content"]]);
        expect(wrapper.emitted("menu-close")).toHaveLength(1);

        const root = rows().find((row) => row.id === "project://");
        expect(menuEntries(root!, ALL, port).map((entry) => (entry.kind === "item" ? entry.key : "-"))).toEqual(["nbook.files.new-file", "nbook.files.new-folder", "-", "nbook.files.paste"]);
        // 能打开的行在最前面多“打开”“在侧边打开”；无正文的节点（alice）没有。
        const file = rows().find((row) => row.id === "project://a.md") as EntryRow;
        expect(menuEntries(file, ALL, port).slice(0, 3).map((entry) => (entry.kind === "item" ? `${entry.key} ${entry.shortcut ?? ""}` : "-"))).toEqual(["nbook.files.open Enter", "nbook.files.open-to-side Ctrl+Enter", "-"]);
        const gone = rows().find((row) => row.id === "project://lore.content/gone") as EntryRow;
        expect(menuEntries(gone, ALL, port).map((entry) => (entry.kind === "item" ? entry.key : "-"))).toContain("nbook.files.drop-entry");
    });

    it("别的插件贡献的项：不可用的带原因作读屏描述，勾选项画成 menuitemcheckbox；点了发出它的 key", async () => {
        const contributed = [
            {kind: "separator" as const},
            {kind: "item" as const, key: "menu:acme.export", label: "导出", disabled: true, reason: "没有选中的章节", checked: null, danger: false, shortcut: null},
            {kind: "item" as const, key: "menu:acme.pin", label: "固定", disabled: false, reason: null, checked: true, danger: false, shortcut: null},
        ];
        const alice = rows().find((row) => row.id === "project://lore.content/alice") as EntryRow;
        const wrapper = view({menu: {x: 10, y: 20, entries: [...menuEntries(alice, ALL, port), ...contributed]}});
        await flushPromises();
        const items = [...document.querySelectorAll<HTMLElement>("[role^=menuitem]")].slice(-2);
        expect(items.map((item) => [item.textContent?.trim(), item.getAttribute("role"), item.getAttribute("aria-checked"), item.getAttribute("aria-description")])).toEqual([
            ["导出", "menuitem", null, "没有选中的章节"],
            ["固定", "menuitemcheckbox", "true", null],
        ]);
        items[1]!.click();
        expect(wrapper.emitted("menu-command")).toEqual([["menu:acme.pin"]]);
    });

    it("Tab 关闭菜单、焦点回到树；点菜单外关闭时焦点留在被点的按钮上", async () => {
        const alice = rows().find((row) => row.id === "project://lore.content/alice") as EntryRow;
        const menu = {x: 10, y: 20, entries: menuEntries(alice, ALL, port)};
        // 菜单在打开（visible 变真）时聚焦首项，所以先挂上再打开。
        const wrapper = view();
        await flushPromises();
        await wrapper.setProps({menu});
        await flushPromises();
        expect(document.activeElement?.getAttribute("role")).toBe("menuitem");
        const tab = new KeyboardEvent("keydown", {key: "Tab", bubbles: true, cancelable: true});
        document.activeElement?.dispatchEvent(tab);
        await flushPromises();
        expect(tab.defaultPrevented).toBe(true);
        expect(wrapper.emitted("menu-close")).toHaveLength(1);
        expect(document.activeElement?.closest("[role=tree]")).not.toBeNull();

        await wrapper.setProps({menu: null});
        await wrapper.setProps({menu: {...menu}});
        await flushPromises();
        expect(document.activeElement?.getAttribute("role")).toBe("menuitem");
        // 视图外面的一个按钮（例如外壳画在标题上的视图动作）。
        const outside = document.body.appendChild(Object.assign(document.createElement("button"), {textContent: "外面"}));
        outside.focus();
        outside.click();
        await flushPromises();
        expect(wrapper.emitted("menu-close")).toHaveLength(2);
        expect(document.activeElement).toBe(outside);
        outside.remove();
    });
});

describe("FilesExplorerView：确认框与结果区", () => {
    it("删除确认列出受影响项，焦点默认在取消上；确认与取消各自发出", async () => {
        const dialog: Dialog = {kind: "delete", items: [{address: "project://plain", token: "t1"}, {address: "project://a.md", token: "t2"}], busy: false, unsaved: ["project://plain/x.md"]};
        const wrapper = view({dialog});
        await flushPromises();
        const panel = document.querySelector("[role=alertdialog]") as HTMLElement;
        expect(panel.textContent).toContain("删除 2 项？");
        expect([...document.querySelectorAll("[data-explorer-delete-items] li")].map((item) => item.textContent)).toEqual(["project://plain", "project://a.md"]);
        // 会丢失未保存修改的打开文档单独列出。
        expect(panel.textContent).toContain("这些打开的文件有未保存的修改，删除后会丢失");
        expect([...document.querySelectorAll("[data-explorer-delete-unsaved] li")].map((item) => item.textContent)).toEqual(["project://plain/x.md"]);
        expect(document.activeElement?.textContent?.trim()).toBe("取消");
        (document.activeElement as HTMLButtonElement).click();
        await flushPromises();
        expect(wrapper.emitted("dialog-close")).toHaveLength(1);
        expect(wrapper.emitted("delete-confirm")).toBeUndefined();
    });

    it("删除确认：点确认只发 delete-confirm；按 Escape 等于取消，只发一次 dialog-close", async () => {
        const dialog: Dialog = {kind: "delete", items: [{address: "project://a.md", token: "t1"}], busy: false, unsaved: []};
        const wrapper = view({dialog});
        await flushPromises();
        document.querySelector<HTMLButtonElement>("[role=alertdialog] [data-alert-confirm]")?.click();
        await flushPromises();
        expect(wrapper.emitted("delete-confirm")).toHaveLength(1);
        expect(wrapper.emitted("dialog-close")).toBeUndefined();

        document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        await vi.waitFor(() => expect(wrapper.emitted("dialog-close")).toHaveLength(1));
        expect(wrapper.emitted("delete-confirm")).toHaveLength(1);
    });

    it("复制有未保存修改的文件：列出文档，取消、用磁盘版本、先保存各自发出；Escape 等于取消，只发一次", async () => {
        const dialog: Dialog = {kind: "dirty-copy", documents: ["project://plain/a.md"], saveable: true};
        const wrapper = view({dialog});
        await flushPromises();
        expect(document.querySelector("[data-explorer-dirty-copy]")?.textContent).toContain("project://plain/a.md");
        const panel = "[data-explorer-dirty-copy-dialog]";
        expect([...document.querySelectorAll(`${panel} button`)].map((button) => button.textContent?.trim())).toEqual(["取消", "复制磁盘版本", "先保存再复制"]);
        for (const part of ["cancel", "alternate", "confirm"]) document.querySelector<HTMLButtonElement>(`${panel} [data-alert-${part}]`)?.click();
        await flushPromises();
        expect(wrapper.emitted("dirty-copy")).toEqual([["cancel"], ["disk"], ["save"]]);

        document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        await vi.waitFor(() => expect(wrapper.emitted("dirty-copy")).toHaveLength(4));
        expect(wrapper.emitted("dirty-copy")?.[3]).toEqual(["cancel"]);
    });

    it("复制有未保存修改的文件：有视图写不出时没有“先保存再复制”，“复制磁盘版本”顶上确认", async () => {
        const dialog: Dialog = {kind: "dirty-copy", documents: ["project://plain/a.md"], saveable: false};
        const wrapper = view({dialog});
        await flushPromises();
        const panel = "[data-explorer-dirty-copy-dialog]";
        expect([...document.querySelectorAll(`${panel} button`)].map((button) => button.textContent?.trim())).toEqual(["取消", "复制磁盘版本"]);
        document.querySelector<HTMLButtonElement>(`${panel} [data-alert-confirm]`)?.click();
        await flushPromises();
        expect(wrapper.emitted("dirty-copy")).toEqual([["disk"]]);
    });

    it("展示名小浮层：带上当前值，保存发出新的展示名与图标；取消与 Escape 发 dialog-close", async () => {
        const dialog: Dialog = {kind: "display", address: "project://lore.content/alice", name: "alice", title: "爱丽丝", icon: "", busy: false};
        const wrapper = view({dialog});
        await flushPromises();
        const title = document.querySelector<HTMLInputElement>("[data-explorer-display-title] input, input[data-explorer-display-title]");
        expect(title?.value).toBe("爱丽丝");
        title!.value = "艾丽斯";
        title!.dispatchEvent(new Event("input"));
        const save = [...document.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === "保存");
        save?.click();
        await flushPromises();
        expect(wrapper.emitted("display-commit")).toEqual([["艾丽斯", ""]]);

        document.querySelector<HTMLButtonElement>("[data-explorer-display-cancel]")?.click();
        expect(wrapper.emitted("dialog-close")).toHaveLength(1);
        title!.focus();
        title!.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        await vi.waitFor(() => expect(wrapper.emitted("dialog-close")).toHaveLength(2));
    });

    it("结果区：进行中可取消；逐项结果列出失败原因与残留范围，结果省略时说明", async () => {
        const report: OperationReport = {
            action: "delete",
            items: [
                {address: "project://plain", target: null, result: {status: "failed", code: "permission-denied", detail: "plain：permission-denied（只有 bot lyra 自己的主对话能写）", partial: {removed: {paths: ["plain/a.md"], truncated: false}}}},
                {address: "project://a.md", target: null, result: {status: "done"}},
                {address: "project://b.md", target: null, result: {status: "cancelled"}},
            ],
            manifests: [{path: "lore.content/content.xml", status: "failed", detail: "写不进去"}],
            truncated: true,
        };
        const wrapper = view({report, running: {action: "delete", count: 3}});
        expect(wrapper.get("[data-explorer-running]").text()).toContain("正在删除 3 项…");
        await wrapper.get("[data-explorer-running] button").trigger("click");
        expect(wrapper.emitted("cancel-running")).toHaveLength(1);
        const section = wrapper.get("[data-explorer-report]");
        expect(section.text()).toContain("删除：1 项完成，2 项没有完成");
        expect(section.get("[data-explorer-report-item=\"failed\"]").text()).toContain("失败：没有权限");
        // 文件工具的拒绝结果里方案给的原因只给模型，资源管理器照旧只写“没有权限”（permissions.md 输出 30）。
        expect(section.get("[data-explorer-report-item=\"failed\"]").text()).not.toContain("bot lyra");
        expect(section.get("[data-explorer-report-item=\"failed\"]").text()).toContain("已删除：plain/a.md");
        expect(section.get("[data-explorer-report-item=\"cancelled\"]").text()).toContain("已取消");
        expect(section.text()).toContain("清单 lore.content/content.xml 没有更新：写不进去");
        expect(section.text()).toContain("结果已省略，请重新列出核对");
    });
});

describe("FilesExplorerView：碰撞对话框", () => {
    const dialog: Dialog = {kind: "collision", action: "copy", source: "project://plain/a.md", target: "project://dest/a.md", candidate: "a (2).md", error: null, busy: false};
    const button = (marker: string) => document.querySelector<HTMLButtonElement>(`[${marker}]`) as HTMLButtonElement;

    it("显示真实的源与目标、预填候选名；改名带输入框里的名字，“对其余都这样”随跳过一起发出；取消剩余", async () => {
        const wrapper = view({dialog});
        await flushPromises();
        expect(document.querySelector("[data-explorer-collision-source]")?.textContent).toBe("project://plain/a.md");
        expect(document.querySelector("[data-explorer-collision-target]")?.textContent).toBe("project://dest/a.md");
        const name = document.querySelector<HTMLInputElement>("[data-explorer-collision-name] input, input[data-explorer-collision-name]") as HTMLInputElement;
        expect(name.value).toBe("a (2).md");
        name.value = "b.md";
        name.dispatchEvent(new Event("input"));
        button("data-explorer-collision-rename").click();
        expect(wrapper.emitted("collision")).toEqual([[{kind: "rename", name: "b.md"}, false]]);

        const all = document.querySelector<HTMLInputElement>("[data-explorer-collision-all] input, input[type=checkbox]") as HTMLInputElement;
        all.click();
        await flushPromises();
        button("data-explorer-collision-skip").click();
        button("data-explorer-collision-cancel").click();
        expect(wrapper.emitted("collision")?.slice(1)).toEqual([[{kind: "skip"}, true], [{kind: "cancel"}, false]]);
    });

    it("点遮罩不关；Escape 等于取消剩余", async () => {
        const wrapper = view({dialog});
        await flushPromises();
        const overlay = document.querySelector<HTMLElement>("[data-dialog-overlay]") as HTMLElement;
        overlay.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, button: 0}));
        overlay.dispatchEvent(new PointerEvent("pointerup", {bubbles: true, button: 0}));
        await flushPromises();
        expect(wrapper.emitted("dialog-close")).toBeUndefined();
        document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        await vi.waitFor(() => expect(wrapper.emitted("dialog-close")).toHaveLength(1));
    });

    it("换到下一项时换成它的候选名；名字不能用时原位提示并与输入框关联", async () => {
        const wrapper = view({dialog});
        await flushPromises();
        await wrapper.setProps({dialog: {...dialog, source: "project://plain/z.md", target: "project://dest/z.md", candidate: "z (2).md", error: {code: "conflict"}}});
        await flushPromises();
        const name = document.querySelector<HTMLInputElement>("[data-explorer-collision-name] input, input[data-explorer-collision-name]") as HTMLInputElement;
        expect(name.value).toBe("z (2).md");
        const error = document.querySelector("#explorer-collision-error");
        expect(error?.getAttribute("role")).toBe("alert");
        expect(error?.textContent).toBe("已存在同名项");
        expect(name.getAttribute("aria-describedby")).toBe("explorer-collision-error");
    });
});

describe("FilesExplorerView：结果未知与剪切标记", () => {
    it("结果未知列出意图里的源与目标，说明门禁与放弃的后果；重新列出与放弃各自发出", async () => {
        const unknown: Unknown = {action: "move", clipboard: 1, items: [{address: "project://plain/a.md", target: "project://dest/a.md"}]};
        const wrapper = view({unknown});
        const section = wrapper.get("[data-explorer-unknown]");
        expect(section.attributes("role")).toBe("alert");
        expect(section.text()).toContain("移动 1 项的结果未知");
        expect(section.text()).toContain("project://plain/a.md → project://dest/a.md");
        expect(section.text()).toContain("放弃不会取消可能仍在后台执行的操作");
        await section.get("[data-explorer-recheck]").trigger("click");
        await section.get("[data-explorer-abandon]").trigger("click");
        expect(wrapper.emitted("recheck")).toHaveLength(1);
        expect(wrapper.emitted("abandon")).toHaveLength(1);
    });

    it("剪切中的行带标记并淡化", () => {
        const cut = rows().map((row) => (row.kind === "entry" && row.id === "project://a.md" ? {...row, cut: true} : row));
        const wrapper = view({rows: cut});
        const row = wrapper.get("[data-explorer-row=\"project://a.md\"]");
        expect(row.attributes("data-explorer-cut")).toBe("");
        expect(row.find("[data-explorer-mark=\"剪切中\"]").exists()).toBe(true);
        expect(row.attributes("aria-description")).toContain("剪切中");
        expect(wrapper.get("[data-explorer-row=\"project://plain\"]").attributes("data-explorer-cut")).toBeUndefined();
    });
});
