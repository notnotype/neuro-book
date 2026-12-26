/**
 * 资源管理器里的挂载方案（docs/specs/workbench/files-explorer.md，w00058 t01 计划的“资源管理器”）：真实内核实例、真实目录与
 * 真实 `fs.watch`（`testing/world.ts`），服务端另装两个测试方案——可写、带重点子目录的 `board`（像会话）与只读的 `refs`（像
 * Skill）。看得到的结果：行、展开集合、菜单项、落点，以及服务端挂载点的空闲关闭（订阅撤掉了）。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {chmod, mkdir, readdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {computed, shallowRef} from "@vue/reactivity";
import type {TextResolver} from "nbook/shared/localized-text";

import {IDLE_CLOSE_MS} from "nbook/plugins/files/backend/mounted";
import {mountedSchemePlugin} from "nbook/plugins/files/testing/scene";

import {entry, explorerWorlds, row, until} from "./testing/world";
import type {ExplorerWorld, WorldOptions} from "./testing/world";
import {resolveDrop} from "./web/actions/drop";
import {MENU_COMMANDS, menuEntries} from "./web/menu";
import type {SessionItem, SessionList} from "./web/sessions/session-list";

let tmp = "";
let cases = 0;
const worlds = explorerWorlds(() => tmp);

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-explorer", "mounted");
});
afterEach(async () => {
    await worlds.close();
});
afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

/** 菜单只看有哪些项（命令 id），文字不在这里断言。 */
const TEXT: TextResolver = {t: () => "", variants: () => []};

async function mountedWorld(follow: Pick<WorldOptions, "current" | "follow"> = {}, referenceEntries?: ReadonlyArray<{readonly name: string; readonly origin: "builtin" | "user"}>): Promise<{readonly at: ExplorerWorld; readonly board: string}> {
    cases += 1;
    const base = join(tmp, `case-${String(cases)}`);
    const board = join(base, "board");
    const refs = join(base, "refs");
    await mkdir(join(board, "s1", "home"), {recursive: true});
    await writeFile(join(board, "s1", "home", "plan.md"), "# 计划");
    await mkdir(join(board, "s1", "home", "sub"));
    await writeFile(join(board, "s1", "log.jsonl"), "{}\n");
    await mkdir(join(board, "s2", "home"), {recursive: true});
    await mkdir(join(refs, "r1"), {recursive: true});
    await writeFile(join(refs, "r1", "a.md"), "参考");
    const at = await worlds.world({"a.md": "正文"}, ["project://"], ["project://a.md"], {}, {...follow, serverPlugins: [
        mountedSchemePlugin("nbook.test-board", "board", board, {
            root: async () => ({description: "测试用的会话", entries: (await readdir(board)).sort().map((name) => ({name, title: `会话 ${name}`}))}),
            mount: () => ({create: false, ensure: ["home"], watch: "home"}),
            presentation: {group: "agent", order: 1, focus: "home", mounts: "session"},
        }),
        mountedSchemePlugin("nbook.test-refs", "refs", refs, {
            capabilities: ["read", "list"],
            root: async () => ({description: "测试用的参考资料", entries: referenceEntries ?? (await readdir(refs)).map((name) => ({name}))}),
            presentation: {group: "reference", order: 1, mounts: "profile"},
        }),
    ]});
    await until(at, "方案表到了", () => row(at.controller, "refs://") !== undefined);
    return {at, board};
}

/** root 不受目录权限限制，造不出“监视目录在却查不了”。 */
const privileged = process.getuid?.() === 0;

const idleClosed = (at: ExplorerWorld, mount: string): number => at.scene.world.diagnostics("hub").query({}).records.filter((record) => record.event === "files.mount.idle-closed" && (record.data as {mount?: string}).mount === mount).length;

describe("资源管理器里的挂载方案", () => {
    it("根按方案表排在本地根之后、分三组；虚拟根列出挂载点并显示标题；展开挂载点连带展开重点子目录，外面的条目调淡、只读", async () => {
        const {at} = await mountedWorld();
        const {controller} = at;
        const roots = controller.rows.value.filter((candidate) => candidate.kind === "root");
        expect(roots.map((root) => root.kind === "root" && [root.id, root.group, root.groupStart, root.readOnly])).toEqual([
            ["project://", "work", false, false],
            ["user://", "work", false, false],
            ["board://", "agent", true, false],
            ["refs://", "reference", true, true],
        ]);

        controller.model.expand("board://");
        await until(at, "虚拟根列出", () => row(controller, "board://s1") !== undefined);
        expect(entry(controller, "board://s1")).toMatchObject({label: "会话 s1", subtitle: null, mount: true, movable: false, accepts: false});
        expect(entry(controller, "board://s2").label).toBe("会话 s2");

        controller.model.expand("board://s1");
        expect(controller.model.expanded.value.has("board://s1/home")).toBe(true);
        await until(at, "home 列出", () => row(controller, "board://s1/home/plan.md") !== undefined);
        expect(entry(controller, "board://s1/home")).toMatchObject({focus: true, movable: false, accepts: true, dim: false});
        expect(entry(controller, "board://s1/log.jsonl")).toMatchObject({dim: true, readOnly: true, movable: false});
        expect(entry(controller, "board://s1/home/plan.md")).toMatchObject({movable: true, readOnly: false});
    });

    it("挂载点展开时订阅它：外部写入的文件出现在树上；收起后撤掉订阅，服务端的挂载点空闲关闭；再展开时补上收起期间的变化", async () => {
        const {at, board} = await mountedWorld();
        const {controller} = at;
        controller.model.expand("board://");
        await until(at, "虚拟根列出", () => row(controller, "board://s1") !== undefined);
        controller.model.expand("board://s1");
        await until(at, "home 列出", () => row(controller, "board://s1/home/plan.md") !== undefined);

        await writeFile(join(board, "s1", "home", "new.md"), "外部写的");
        await until(at, "外部写入出现在树上", () => row(controller, "board://s1/home/new.md") !== undefined);

        const before = idleClosed(at, "s1");
        controller.model.collapse("board://s1");
        await until(at, "挂载点空闲关闭", () => {
            at.scene.world.clock.advance(IDLE_CLOSE_MS);
            return idleClosed(at, "s1") > before;
        });

        await writeFile(join(board, "s1", "home", "later.md"), "收起期间写的");
        controller.model.expand("board://s1");
        await until(at, "再展开时补上", () => row(controller, "board://s1/home/later.md") !== undefined);
    });

    it.skipIf(privileged)("挂载点的订阅因监视目录查不了而结束：挂载点行显示失败、不再跟踪；恢复权限后点重试，重新订阅、照常跟踪", async () => {
        const {at, board} = await mountedWorld();
        const {controller} = at;
        controller.model.expand("board://");
        await until(at, "虚拟根列出", () => row(controller, "board://s1") !== undefined);
        const home = join(board, "s1", "home");
        await chmod(home, 0o000);
        try {
            controller.model.expand("board://s1");
            await until(at, "挂载点行显示失败", () => {
                const mount = row(controller, "board://s1");
                return mount?.kind === "entry" && mount.problem?.kind === "error" && mount.problem.code === "io-failed";
            });
        } finally {
            await chmod(home, 0o755);
        }
        controller.model.retry("board://s1");
        await until(at, "重试后失败消失、home 列出", () => {
            const mount = row(controller, "board://s1");
            return mount?.kind === "entry" && mount.problem === null && row(controller, "board://s1/home/plan.md") !== undefined;
        });
        await writeFile(join(home, "after.md"), "重订之后写的");
        await until(at, "重订后照常跟踪", () => row(controller, "board://s1/home/after.md") !== undefined);
    });

    it("当前对话：它的会话在按会话起名的根里排第一、标出，按 Profile 起名的根标出它的 Profile；跟随时展开会话根、它的目录与 home，只把它滚进视野；内联输入中不跳，结束后补上；设置关掉后不跟", async () => {
        const current = shallowRef<{session: string | null; profile: string | null}>({session: "s2", profile: "r1"});
        const follow = shallowRef(true);
        const {at} = await mountedWorld({current: () => current.value, follow: () => follow.value});
        const {controller} = at;
        await until(at, "跟随展开到 s2 的 home", () => row(controller, "board://s2/home") !== undefined);
        expect([...controller.model.expanded.value]).toEqual(expect.arrayContaining(["board://", "board://s2", "board://s2/home"]));
        const mounts = (): string[] => controller.rows.value.filter((candidate) => candidate.kind === "entry" && candidate.depth === 1 && candidate.address.startsWith("board://")).map((candidate) => candidate.id);
        expect(mounts()).toEqual(["board://s2", "board://s1"]);
        expect(entry(controller, "board://s2").current).toBe(true);
        expect(entry(controller, "board://s1").current).toBe(false);
        await until(at, "滚到 s2 的 home", () => controller.scrollRequest.value?.id === "board://s2/home");
        // 跟随不改选择与焦点。
        expect(controller.selection.value.selected).toEqual([]);
        controller.model.expand("refs://");
        await until(at, "参考资料列出", () => row(controller, "refs://r1") !== undefined);
        expect(entry(controller, "refs://r1").current).toBe(true);

        // 内联输入中换了会话：不展开、不滚；输入结束后补上。
        controller.contextSelect("project://a.md");
        expect(controller.create("file")).toEqual({ok: true});
        expect(controller.editing.value).not.toBeNull();
        const seq = controller.scrollRequest.value?.seq;
        current.value = {session: "s1", profile: "r1"};
        expect(controller.model.expanded.value.has("board://s1")).toBe(false);
        controller.cancelEdit();
        expect(controller.model.expanded.value.has("board://s1")).toBe(true);
        await until(at, "补上的跟随滚到 s1", () => controller.scrollRequest.value?.id === "board://s1/home" && controller.scrollRequest.value.seq !== seq);
        expect(mounts()).toEqual(["board://s1", "board://s2"]);
        // 不收起别的目录。
        expect(controller.model.expanded.value.has("board://s2/home")).toBe(true);

        // 输入中关掉了设置：输入结束后不再补做。
        expect(controller.create("file")).toEqual({ok: true});
        current.value = {session: "s2", profile: "r1"};
        follow.value = false;
        controller.model.collapse("board://s2");
        controller.model.collapse("board://");
        controller.cancelEdit();
        expect(controller.model.expanded.value.has("board://")).toBe(false);
        expect(controller.model.expanded.value.has("board://s2")).toBe(false);
        follow.value = true;

        // 会话不在根的列出里（归档、后台的）：只展开根，不展开、不滚。
        const before = controller.scrollRequest.value?.seq;
        current.value = {session: "s9", profile: "r1"};
        await until(at, "根列出后放下", () => controller.rows.value.some((candidate) => candidate.id === "board://s1"));
        expect(controller.model.expanded.value.has("board://s9")).toBe(false);
        expect(controller.scrollRequest.value?.seq).toBe(before);

        // 设置关掉：换会话只改排序与标记，不再展开。
        follow.value = false;
        controller.model.collapse("board://s2");
        current.value = {session: "s2", profile: null};
        expect(controller.model.expanded.value.has("board://s2")).toBe(false);
        expect(mounts()).toEqual(["board://s2", "board://s1"]);
        expect(entry(controller, "refs://r1").current).toBe(false);
    });

    it("bots:// 的挂载点就是目录、没有重点子目录：揭示它下面深处的文件时，祖先地址与树行 id 一致，逐层展开、等列出后选中，挂载点行写 bot 名", async () => {
        cases += 1;
        const base = join(tmp, `case-${String(cases)}`);
        const bots = join(base, "bots");
        await mkdir(join(bots, "lyra", "memory"), {recursive: true});
        await writeFile(join(bots, "lyra", "persona.md"), "人设");
        await writeFile(join(bots, "lyra", "memory", "a.md"), "记忆");
        const at = await worlds.world({"a.md": "正文"}, ["project://"], ["project://a.md"], {}, {serverPlugins: [
            mountedSchemePlugin("nbook.test-bots", "bots", bots, {
                root: () => ({description: "测试用的 bot 目录", entries: [{name: "lyra", title: "星璃"}]}),
                mount: () => ({create: false}),
                presentation: {group: "agent", order: 4},
            }),
        ]});
        const {controller} = at;
        await until(at, "方案表到了", () => row(controller, "bots://") !== undefined);

        controller.reveal("bots://lyra/memory/a.md");
        expect([...controller.model.expanded.value]).toEqual(expect.arrayContaining(["bots://", "bots://lyra", "bots://lyra/memory"]));
        await until(at, "逐层列出后选中", () => controller.selection.value.selected[0] === "bots://lyra/memory/a.md");
        expect(entry(controller, "bots://lyra")).toMatchObject({label: "星璃", mount: true});

        // 已经列出过、又被收起的根：再揭示里面的文件，同样展开祖先并选中它。
        controller.model.collapse("bots://");
        controller.contextSelect("bots://");
        controller.reveal("bots://lyra/persona.md");
        await until(at, "收起过的根下的文件被选中", () => controller.selection.value.selected[0] === "bots://lyra/persona.md");

        // 揭示挂载点本身只展开根；连它自己展开由命令的 `expand` 做（commands.ts）。
        controller.model.collapse("bots://");
        controller.reveal("bots://lyra");
        expect(controller.model.expanded.value.has("bots://")).toBe(true);
        await until(at, "挂载点被选中", () => controller.selection.value.selected[0] === "bots://lyra");
    });

    it("菜单按结构隐藏做不了的项：挂载点与重点子目录不能改名、删除，挂载点那一层不能新建，只读方案没有改动项，虚拟根没有菜单", async () => {
        const {at} = await mountedWorld();
        const {controller} = at;
        controller.model.expand("board://");
        controller.model.expand("refs://");
        await until(at, "两个虚拟根列出", () => row(controller, "board://s1") !== undefined && row(controller, "refs://r1") !== undefined);
        controller.model.expand("board://s1");
        controller.model.expand("refs://r1");
        await until(at, "挂载点列出", () => row(controller, "board://s1/home/plan.md") !== undefined && row(controller, "refs://r1/a.md") !== undefined);

        const keys = (id: string): string[] => {
            controller.contextSelect(id);
            const found = row(controller, id);
            if (found === undefined) throw new Error(`没有行 ${id}`);
            return menuEntries(found, controller.available.value, TEXT).flatMap((item) => (item.kind === "item" ? [item.key] : []));
        };
        const {newFile, rename, delete: remove, cut, copy, paste} = MENU_COMMANDS;
        expect(keys("board://")).toEqual([]);
        expect(keys("board://s1")).not.toContain(rename);
        expect(keys("board://s1")).not.toContain(remove);
        expect(keys("board://s1")).not.toContain(newFile);
        expect(keys("board://s1")).not.toContain(copy);
        expect(keys("board://s1/home")).toContain(newFile);
        expect(keys("board://s1/home")).not.toContain(rename);
        expect(keys("board://s1/home")).not.toContain(remove);
        expect(keys("board://s1/log.jsonl")).toContain(copy);
        expect(keys("board://s1/log.jsonl")).not.toContain(newFile);
        expect(keys("board://s1/log.jsonl")).not.toContain(remove);
        expect(keys("board://s1/home/plan.md")).toEqual(expect.arrayContaining([newFile, cut, copy, paste, rename, remove]));
        expect(keys("refs://r1/a.md")).toContain(copy);
        for (const key of [newFile, cut, paste, rename, remove]) expect(keys("refs://r1/a.md")).not.toContain(key);
    });

    it("拖放不跨挂载点、不跨根，不落进挂载点那一层与只读方案；同一挂载点里可以移入", async () => {
        const {at} = await mountedWorld();
        const {controller} = at;
        controller.model.expand("board://");
        controller.model.expand("refs://");
        await until(at, "两个虚拟根列出", () => row(controller, "board://s2") !== undefined && row(controller, "refs://r1") !== undefined);
        controller.model.expand("board://s1");
        controller.model.expand("refs://r1");
        await until(at, "挂载点列出", () => row(controller, "board://s1/home/plan.md") !== undefined && row(controller, "refs://r1/a.md") !== undefined);
        const onto = (source: string, target: string) => resolveDrop([source], controller.rows.value, {id: target, offset: 0.5, x: 200}, () => null).kind;
        expect(onto("board://s1/home/plan.md", "board://s1/home")).toBe("none");
        expect(onto("project://a.md", "board://s1/home")).toBe("none");
        expect(onto("board://s1/home/plan.md", "board://s2")).toBe("none");
        controller.model.expand("board://s2");
        await until(at, "另一个挂载点列出", () => row(controller, "board://s2/home") !== undefined);
        expect(onto("board://s1/home/plan.md", "board://s2/home")).toBe("none");
        expect(onto("board://s1/home/plan.md", "board://s1")).toBe("none");
        expect(onto("refs://r1/a.md", "refs://r1")).toBe("none");
        expect(onto("board://s1/home/plan.md", "project://")).toBe("none");
        expect(onto("board://s1/home/plan.md", "board://s1/home/sub")).toBe("move");
    });
});

describe("分视图（files-explorer.md 的“四个视图”）", () => {
    it("每个视图只列自己的根；参考资料不列用户来源的条目，揭示到它们时落到用户资产里的同一份", async () => {
        const {at} = await mountedWorld({}, [{name: "r1", origin: "builtin"}, {name: "user.mine", origin: "user"}]);
        const {controller} = at;
        const roots = (view: "files" | "sessions" | "agent" | "reference") => controller.rowsOf(view).flatMap((candidate) => (candidate.kind === "root" ? [candidate.address] : []));
        expect(roots("files")).toEqual(["project://", "user://"]);
        expect(roots("sessions")).toEqual(["board://"]);
        expect(roots("agent")).toEqual([]);
        expect(roots("reference")).toEqual(["refs://"]);
        controller.model.expand("refs://");
        await until(at, "参考资料列出", () => controller.rowsOf("reference").some((candidate) => candidate.id === "refs://r1"));
        expect(controller.rowsOf("reference").map((candidate) => candidate.id)).toEqual(["refs://", "refs://r1"]);
        // 不分视图的整棵树照旧列出全部。
        expect(row(controller, "refs://user.mine")).toBeDefined();
        controller.reveal("refs://user.mine/a.md");
        expect(controller.selectionView.value).toBe("files");
        expect(controller.model.expanded.value.has("user://refs/mine")).toBe(true);
    });

    it("选择记着在哪个视图：换一个视图点选就换掉；按键与全选只在本视图；别的视图里的选择删不到", async () => {
        const {at} = await mountedWorld();
        const {controller} = at;
        const click = (id: string, view: "files" | "sessions") => controller.click(id, {toggle: false, range: false}, "row", view);
        click("project://a.md", "files");
        expect(controller.selectionIn("files").selected).toEqual(["project://a.md"]);
        controller.model.expand("board://");
        await until(at, "会话根列出", () => row(controller, "board://s1") !== undefined);
        click("board://s1", "sessions");
        expect(controller.selectionIn("files").selected).toEqual([]);
        expect(controller.selectionIn("sessions").selected).toEqual(["board://s1"]);
        // 在文件视图里按全选：只选到文件视图的行。
        controller.key({key: "a", toggle: true, shift: false, alt: false}, 10, "files");
        expect(controller.selectionIn("files").selected.every((id) => id.startsWith("project://") || id.startsWith("user://"))).toBe(true);
        expect(controller.selectionIn("sessions").selected).toEqual([]);
        // 文件视图最后一行按下方向键不进别的视图。
        controller.key({key: "End", toggle: false, shift: false, alt: false}, 10, "files");
        controller.key({key: "ArrowDown", toggle: false, shift: false, alt: false}, 10, "files");
        expect(controller.selectionIn("files").focus?.startsWith("user://")).toBe(true);
    });

    it("选着只读的参考资料时，文件视图照样能新建，落到项目根；会话里选着目录时新建落在它里面", async () => {
        const {at} = await mountedWorld();
        const {controller} = at;
        controller.model.expand("refs://");
        await until(at, "参考资料列出", () => row(controller, "refs://r1") !== undefined);
        controller.click("refs://r1", {toggle: false, range: false}, "row", "reference");
        expect(controller.available.value.create).toBe(false);
        expect(controller.canCreateInFiles.value).toBe(true);
        expect(controller.createView()).toBe("files");
        expect(controller.create("file")).toEqual({ok: true});
        expect(controller.editing.value).toMatchObject({mode: "create", creating: {parent: "project://"}});
        expect(controller.selectionIn("reference").selected).toEqual([]);
        controller.cancelEdit();

        controller.model.expand("board://");
        await until(at, "会话根列出", () => row(controller, "board://s1") !== undefined);
        controller.model.expand("board://s1");
        await until(at, "home 列出", () => row(controller, "board://s1/home/sub") !== undefined);
        controller.click("board://s1/home/sub", {toggle: false, range: false}, "row", "sessions");
        expect(controller.create("file")).toEqual({ok: true});
        expect(controller.editing.value).toMatchObject({creating: {parent: "board://s1/home/sub"}});
        expect(controller.viewOf("board://s1/home/sub")).toBe("sessions");
        controller.cancelEdit();
        // 全部收起只收本视图。
        controller.collapseAll("sessions");
        // 参考资料里刚点开的目录不受影响。
        expect([...controller.model.expanded.value].sort()).toEqual(["board://", "project://", "refs://", "refs://r1"]);
    });
});

describe("会话视图（files-explorer.md 的“会话视图”）", () => {
    /** 会话根只列得出 `s1`：`s2` 像根列出上限之外的会话。 */
    async function sessionsWorld(expanded: ReadonlyArray<string> = ["project://"], follow: Pick<WorldOptions, "current" | "follow"> = {}) {
        cases += 1;
        const base = join(tmp, `sessions-${String(cases)}`);
        const board = join(base, "board");
        const scratch = join(base, "scratch");
        for (const id of ["s1", "s2"]) {
            await mkdir(join(board, id, "home"), {recursive: true});
            await writeFile(join(board, id, "home", "plan.md"), "# 计划");
            await writeFile(join(board, id, "session.jsonl"), "{}\n");
        }
        await mkdir(join(scratch, "s2"), {recursive: true});
        await writeFile(join(scratch, "s2", "tmp.txt"), "临时");
        const items = shallowRef<ReadonlyArray<SessionItem>>([
            {id: "s2", title: "乙", updatedAt: 2, hasTemps: true, open: true, current: true},
            {id: "s1", title: null, updatedAt: 1, hasTemps: false, open: true, current: false},
        ]);
        const showLog = shallowRef(false);
        const focused: string[] = [];
        /** 控制器说要取会话树的顶层会话。 */
        const wanted: string[] = [];
        // 列表按产品里会话列表给控制器的那几项做：条目与临时列出。
        const reveal = (id: string): void => {
            if (!items.value.some((item) => item.id === id)) items.value = [...items.value, {id, title: id, updatedAt: 0, hasTemps: false, open: false, current: false}];
        };
        // 来源说归属还没判出来的会话（`ExplorerConversationSource.open` 的 `pending`）：行不在 `items` 里，`pending` 为真。
        const pendingIds = shallowRef<ReadonlySet<string>>(new Set());
        /** 从顶层到直接父会话，按 `items` 里挂着的算。 */
        const ancestors = (id: string, among: ReadonlyArray<SessionItem> = items.value, above: readonly string[] = []): readonly string[] => {
            for (const item of among) {
                if (item.id === id) return above;
                const found = ancestors(id, item.children ?? [], [...above, item.id]);
                if (found.length > 0) return found;
            }
            return [];
        };
        const sessions = {list: {ancestors: (id: string) => ancestors(id), expand: (ids: readonly string[]) => void wanted.splice(0, wanted.length, ...ids), items: computed(() => items.value), pending: (id: string) => pendingIds.value.has(id), query: shallowRef(""), reveal} as unknown as SessionList, scope: () => "open" as const, showLog: () => showLog.value, focus: (id: string) => void focused.push(id)};
        const at = await worlds.world({"a.md": "正文"}, expanded, ["project://a.md"], {}, {sessions, ...follow, serverPlugins: [
            mountedSchemePlugin("nbook.test-board", "board", board, {
                root: () => ({description: "测试用的会话", entries: [{name: "s1"}]}),
                mount: () => ({create: false, ensure: ["home"], watch: "home"}),
                presentation: {group: "agent", order: 1, focus: "home", mounts: "session"},
            }),
            mountedSchemePlugin("nbook.test-scratch", "scratch", scratch, {
                root: () => ({description: "测试用的临时目录", entries: [{name: "s2"}]}),
                mount: () => ({create: false}),
                presentation: {group: "agent", order: 3, mounts: "session"},
            }),
        ]});
        // 不按行数等：记录里展开着会话时，它的内容列出来后行就多于两个了。
        await until(at, "会话行出现", () => ["board://s2", "board://s1"].every((id) => at.controller.rowsOf("sessions").some((candidate) => candidate.id === id)));
        const ids = () => at.controller.rowsOf("sessions").map((candidate) => candidate.id);
        return {at, controller: at.controller, ids, showLog, focused, board, items, pendingIds, wanted};
    }

    it("顶层是会话行、不经虚拟根；根列出里没有的会话照样能展开，虚拟根列出之后也不收起", async () => {
        const {at, controller, ids} = await sessionsWorld();
        expect(ids()).toEqual(["board://s2", "board://s1"]);
        expect(entry(controller, "board://s1").named).toBe("untitledSession");
        controller.click("board://s2", {toggle: false, range: false}, "row", "sessions");
        await until(at, "home 与临时文件行列出", () => ids().includes("board://s2/home/plan.md") && ids().includes("scratch://s2"));
        // `home/` 不成行，它的内容直接挂在会话行下；没开会话日志时没有它。
        expect(ids()).toEqual(["board://s2", "board://s2/home/plan.md", "scratch://s2", "board://s1"]);
        expect(entry(controller, "board://s2/home/plan.md")).toMatchObject({depth: 1, parent: "board://s2"});
        // 虚拟根一直收着（它只列得出一部分会话）：有人展开它也立刻收掉，展开着的会话不受影响。
        controller.model.expand("board://");
        await until(at, "虚拟根收掉", () => !controller.model.expanded.value.has("board://"));
        expect(controller.model.expanded.value.has("board://s2")).toBe(true);
        expect(ids()).toContain("board://s2/home/plan.md");
        controller.click("scratch://s2", {toggle: false, range: false}, "row", "sessions");
        await until(at, "临时文件列出", () => ids().includes("scratch://s2/tmp.txt"));
    });

    // files-explorer.md 验收 44、agent/conversation.md 验收 27：“开着的”不含有归属的会话树，当前对话是这样的会话时不展开、不滚动。
    it("跟随当前对话：它在“开着的”里就展开它的会话行并滚过去；当前对话不在“开着的”里（有归属的会话树被去掉）时不展开、不滚，也不留着挂着的跟随，行之后出现也不补", async () => {
        const current = shallowRef<{session: string | null; profile: string | null}>({session: "s2", profile: null});
        const {at, controller, ids, items} = await sessionsWorld(["project://"], {current: () => current.value, follow: () => true});
        await until(at, "跟随展开并滚到 s2 行", () => controller.model.expanded.value.has("board://s2") && controller.scrollRequest.value?.id === "board://s2");
        const seq = controller.scrollRequest.value!.seq;

        // 当前对话换成列表里没有的会话：行找不到，什么也不做。
        current.value = {session: "bot", profile: null};
        await Promise.resolve();
        expect(controller.model.expanded.value.has("board://bot")).toBe(false);
        expect(controller.scrollRequest.value?.seq).toBe(seq);

        // 它之后出现在列表里（例如换成“全部”以外别的原因）：不补做，挂着的跟随在找不到行时已经清掉。
        items.value = [...items.value, {id: "bot", title: "星璃", updatedAt: 3, hasTemps: false, open: true, current: true}];
        await until(at, "行出现", () => ids().includes("board://bot"));
        await Promise.resolve();
        expect(controller.model.expanded.value.has("board://bot")).toBe(false);
        expect(controller.scrollRequest.value?.seq).toBe(seq);

        // 换回列表里有的会话：照常跟随。
        current.value = {session: "s1", profile: null};
        await until(at, "跟随 s1", () => controller.model.expanded.value.has("board://s1") && controller.scrollRequest.value?.id === "board://s1");
    });

    // agent/conversation.md 输出 72：已知是子会话、祖先还没读到时来源先不列它（`pending`），判出是普通会话的子会话后才列；跟随要等到那时。
    it("当前对话的归属还没判出来（来源说 pending）：行没有也不放下跟随，判出是普通会话、行出现后展开它并滚过去", async () => {
        const current = shallowRef<{session: string | null; profile: string | null}>({session: "s2", profile: null});
        const {at, controller, items, pendingIds} = await sessionsWorld(["project://"], {current: () => current.value, follow: () => true});
        await until(at, "跟随展开并滚到 s2 行", () => controller.model.expanded.value.has("board://s2") && controller.scrollRequest.value?.id === "board://s2");
        const seq = controller.scrollRequest.value!.seq;

        const s1 = items.value.find((item) => item.id === "s1")!;
        items.value = items.value.filter((item) => item.id !== "s1");
        pendingIds.value = new Set(["s1"]);
        current.value = {session: "s1", profile: null};
        await Promise.resolve();
        expect(controller.model.expanded.value.has("board://s1")).toBe(false);
        expect(controller.scrollRequest.value?.seq).toBe(seq);

        // 判出来了、是普通会话：行出现，补做跟随。产品里行与 `pending` 出自同一个来源、同一刻变；这里的替身分两步改，先放行再撤 `pending`，
        // 免得测试用的同步监听在行出现之前就看到“判完了”。
        items.value = [...items.value, {...s1, current: true}];
        pendingIds.value = new Set();
        await until(at, "跟随 s1", () => controller.model.expanded.value.has("board://s1") && controller.scrollRequest.value?.id === "board://s1");
    });

    it("当前对话的归属判出来是有归属的会话树：行不会出现，当场放下跟随，之后行表变化也不补做", async () => {
        const current = shallowRef<{session: string | null; profile: string | null}>({session: "s2", profile: null});
        const {at, controller, items, pendingIds, ids} = await sessionsWorld(["project://"], {current: () => current.value, follow: () => true});
        await until(at, "跟随展开并滚到 s2 行", () => controller.model.expanded.value.has("board://s2") && controller.scrollRequest.value?.id === "board://s2");
        const seq = controller.scrollRequest.value!.seq;

        const s1 = items.value.find((item) => item.id === "s1")!;
        items.value = items.value.filter((item) => item.id !== "s1");
        pendingIds.value = new Set(["s1"]);
        current.value = {session: "s1", profile: null};
        await Promise.resolve();

        // 判出有归属：来源把它去掉，行表不变。
        pendingIds.value = new Set();
        await Promise.resolve();

        // 之后行表因别的原因变了、这个会话的行也出现：跟随已经放下，不展开、不滚。
        items.value = [...items.value, {...s1, current: true}];
        await until(at, "行出现", () => ids().includes("board://s1"));
        await Promise.resolve();
        expect(controller.model.expanded.value.has("board://s1")).toBe(false);
        expect(controller.scrollRequest.value?.seq).toBe(seq);
    });

    it("会话行代表它的 home：在它上面新建落进去，收着时先展开；日志开关打开后末尾是调淡只读的日志；双击打开对话", async () => {
        const {at, controller, ids, showLog, focused} = await sessionsWorld();
        controller.click("board://s1", {toggle: false, range: false}, "row", "sessions");
        controller.click("board://s1", {toggle: false, range: false}, "row", "sessions");
        expect(controller.model.expanded.value.has("board://s1")).toBe(false);
        expect(controller.available.value.create).toBe(true);
        expect(controller.create("file")).toEqual({ok: true});
        expect(controller.editing.value).toMatchObject({creating: {parent: "board://s1/home"}});
        await until(at, "输入行出现在会话下", () => ids().includes("board://s1/home#new"));
        controller.editName("新笔记.md");
        await controller.commitEdit();
        await until(at, "新文件成行并选中", () => controller.selectionIn("sessions").selected[0] === "board://s1/home/新笔记.md");
        expect(controller.viewOf("board://s1/home/新笔记.md")).toBe("sessions");

        showLog.value = true;
        await until(at, "日志行出现", () => ids().includes("board://s1/session.jsonl"));
        expect(entry(controller, "board://s1/session.jsonl")).toMatchObject({dim: true, readOnly: true, movable: false});

        controller.activate("board://s1");
        expect(focused).toEqual(["s1"]);
    });

    it("收起会话行后，展开过的临时目录也撤掉订阅", async () => {
        const {at, controller, ids} = await sessionsWorld();
        controller.click("board://s2", {toggle: false, range: false}, "row", "sessions");
        await until(at, "临时文件行出现", () => ids().includes("scratch://s2"));
        controller.click("scratch://s2", {toggle: false, range: false}, "row", "sessions");
        await until(at, "临时文件列出", () => ids().includes("scratch://s2/tmp.txt"));
        expect(idleClosed(at, "s2")).toBe(0);
        controller.click("board://s2", {toggle: false, range: false}, "row", "sessions");
        // 会话目录与临时目录两个挂载点都空闲关闭。
        // 撤订阅经远程到服务端之后才开始计空闲时间：边拨钟边等。
        await until(at, "两个挂载点空闲关闭", () => {
            at.scene.world.clock.advance(IDLE_CLOSE_MS);
            return idleClosed(at, "s2") >= 2;
        });
    });

    it("列表里不再有的会话撤掉订阅、不再占着行", async () => {
        const {at, controller, ids, items} = await sessionsWorld();
        controller.click("board://s1", {toggle: false, range: false}, "row", "sessions");
        await until(at, "home 列出", () => ids().includes("board://s1/home/plan.md"));
        items.value = items.value.filter((item) => item.id !== "s1");
        await until(at, "行没了", () => ids().join() === "board://s2");
        at.scene.world.clock.advance(IDLE_CLOSE_MS);
        await until(at, "挂载点空闲关闭", () => idleClosed(at, "s1") > 0);
    });

    it("选着会话日志时建不了：不进入画不出来的输入状态；删到 home 里最后一项后焦点落在会话行上", async () => {
        const {at, controller, ids, showLog} = await sessionsWorld();
        showLog.value = true;
        controller.click("board://s2", {toggle: false, range: false}, "row", "sessions");
        await until(at, "日志与文件行出现", () => ids().includes("board://s2/session.jsonl") && ids().includes("board://s2/home/plan.md"));
        controller.click("board://s2/session.jsonl", {toggle: false, range: false}, "row", "sessions");
        expect(controller.available.value.create).toBe(false);
        expect(controller.create("file", "sessions")).toEqual({ok: false, reason: "no-target"});
        expect(controller.editing.value).toBeNull();
        // 同一层的位置与总数一起编。
        expect(["board://s2/home/plan.md", "scratch://s2", "board://s2/session.jsonl"].map((id) => [entry(controller, id).position, entry(controller, id).siblings])).toEqual([[1, 3], [2, 3], [3, 3]]);

        controller.click("board://s2/home/plan.md", {toggle: false, range: false}, "row", "sessions");
        await controller.delete();
        await controller.confirmDelete();
        await until(at, "文件删掉", () => !ids().includes("board://s2/home/plan.md"));
        expect(controller.selectionIn("sessions").focus).toBe("board://s2");
    });

    it("正在往一个会话里新建时它从列表里没了：输入撤掉，别的视图照常能新建", async () => {
        const {controller, items} = await sessionsWorld();
        controller.click("board://s1", {toggle: false, range: false}, "row", "sessions");
        expect(controller.create("file")).toEqual({ok: true});
        items.value = items.value.filter((item) => item.id !== "s1");
        expect(controller.editing.value).toBeNull();
        expect(controller.canCreateInFiles.value).toBe(true);
    });

    it("揭示不在列表里的会话的文件、临时文件：临时列出它、展开到那一行并选中", async () => {
        const {at, controller, ids, items} = await sessionsWorld();
        items.value = [];
        controller.reveal("board://s2/home/plan.md");
        await until(at, "会话临时列出、文件选中", () => controller.selectionIn("sessions").selected[0] === "board://s2/home/plan.md");
        expect(controller.model.expanded.value.has("board://")).toBe(false);
        items.value = [{id: "s2", title: "乙", updatedAt: 2, hasTemps: true, open: true, current: true}];
        controller.reveal("scratch://s2/tmp.txt");
        await until(at, "临时文件选中", () => controller.selectionIn("sessions").selected[0] === "scratch://s2/tmp.txt");
        expect(ids()).toContain("scratch://s2");
    });

    const nested = (id: string, children?: SessionItem[]): SessionItem => ({id, title: id, updatedAt: 1, hasTemps: false, open: false, current: false, ...(children === undefined ? {} : {children})});
    const PLAIN = {toggle: false, range: false};

    it("子会话分三级收展：点分组只收展、不选中也没有文件动作；子会话的文件照常打开、新建；收起上级后焦点回到看得见的上级", async () => {
        const {at, controller, ids, items, wanted, focused} = await sessionsWorld();
        items.value = [nested("top", [nested("s1", [nested("s2")])])];
        controller.click("board://top", PLAIN, "row", "sessions");
        expect(wanted).toEqual(["top"]);
        expect(ids()).toEqual(["board://top", "board://top#children"]);
        controller.click("board://top#children", PLAIN, "row", "sessions");
        expect(ids()).toEqual(["board://top", "board://top#children", "board://s1"]);
        expect(controller.selectionIn("sessions")).toEqual({selected: [], focus: "board://top#children", anchor: null});
        const {create, rename, paste, copy, cut} = controller.available.value;
        expect([create, rename, controller.available.value.delete, paste, copy, cut]).toEqual([false, false, false, false, false, false]);
        expect(controller.key({key: "ContextMenu", shift: false, toggle: false, alt: false}, 10, "sessions")).toBe("handled");
        expect(controller.startDrag("board://top#children", "sessions")).toBe(false);

        controller.click("board://s1", PLAIN, "row", "sessions");
        controller.click("board://s1#children", PLAIN, "twisty", "sessions");
        await until(at, "子会话的文件与孙会话出现", () => ids().includes("board://s1/home/plan.md") && ids().includes("board://s2"));
        controller.activate("board://s2");
        expect(focused).toEqual(["s2"]);
        controller.click("board://s2", PLAIN, "row", "sessions");
        await until(at, "孙会话的文件列出", () => ids().includes("board://s2/home/plan.md"));
        expect(controller.create("file")).toEqual({ok: true});
        controller.editName("孙.md");
        await controller.commitEdit();
        await until(at, "新文件选中", () => controller.selectionIn("sessions").selected[0] === "board://s2/home/孙.md");

        controller.model.collapse("board://s1#children");
        await until(at, "焦点回到分组", () => controller.selectionIn("sessions").focus === "board://s1#children");
        controller.collapseAll("sessions");
        expect(ids()).toEqual(["board://top"]);
    });

    it("跟随到子会话：展开它上面的各级并滚过去；会话树晚到时在位置变了之后补做；收起的上级不因此反复展开", async () => {
        const current = shallowRef<{session: string | null; profile: string | null}>({session: "s1", profile: null});
        const {at, controller, ids, items} = await sessionsWorld(["project://"], {current: () => current.value, follow: () => true});
        await until(at, "先按自己列着时跟随", () => controller.scrollRequest.value?.id === "board://s1");
        const seq = controller.scrollRequest.value!.seq;
        items.value = [nested("top", [nested("mid", [nested("s1")])]), nested("s2")];
        await until(at, "跟到新位置", () => ids().includes("board://s1") && controller.scrollRequest.value!.seq > seq);
        expect(["board://top", "board://top#children", "board://mid", "board://mid#children"].every((id) => controller.model.expanded.value.has(id))).toBe(true);
        expect(controller.selectionIn("sessions").selected).toEqual([]);

        controller.model.collapse("board://top");
        items.value = [...items.value];
        await Promise.resolve();
        expect(controller.model.expanded.value.has("board://top")).toBe(false);
        // 换走再换回来：重新展开。
        current.value = {session: "s2", profile: null};
        current.value = {session: "s1", profile: null};
        expect(ids()).toContain("board://s1");
        expect(controller.scrollRequest.value?.id).toBe("board://s1");
    });

    it("揭示子会话里的文件：会话树晚到也展开到那一行并选中；等的时候用户点了别的行就不再展开", async () => {
        const {at, controller, items} = await sessionsWorld();
        items.value = [nested("top"), nested("s1")];
        controller.reveal("board://s2/home/plan.md");
        items.value = [nested("top", [nested("s2")]), nested("s1")];
        await until(at, "文件选中", () => controller.selectionIn("sessions").selected[0] === "board://s2/home/plan.md");

        controller.collapseAll("sessions");
        items.value = [nested("top"), nested("s1")];
        controller.reveal("board://s2/home/plan.md");
        controller.click("board://s1", PLAIN, "row", "sessions");
        items.value = [nested("top", [nested("s2")]), nested("s1")];
        expect(controller.model.expanded.value.has("board://top#children")).toBe(false);
    });

    it("旧版本留下的会话根展开记录收掉：不在列表里的会话不跟着订阅", async () => {
        const {at, controller} = await sessionsWorld(["project://", "board://", "board://s1", "board://s1/home"]);
        await until(at, "会话根收掉", () => !controller.model.expanded.value.has("board://"));
        controller.reveal("project://a.md");
        expect(controller.model.expanded.value.has("board://")).toBe(false);
    });
});
