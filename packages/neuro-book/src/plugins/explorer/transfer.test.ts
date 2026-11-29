/**
 * 资源管理器的剪贴板、粘贴、碰撞、拖动与结果未知门禁（docs/specs/workbench/files-explorer.md 验收 4–8、15 与“剪贴板与冻结
 * 的意图”“结果未知”“拖动”）：真实内核实例、真实目录与清单（`testing/world.ts`）。“没有写入”看窗口链路上记下的写请求；
 * 竞态用真实的清单锁与回复交付闸门制造，不按毫秒等待。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {createHash} from "node:crypto";
import {mkdir, readFile, rename, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {holdLock} from "@notnotype/nb-file-lock";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {extraWindow, files} from "nbook/plugins/files/testing/scene";
import type {Layout, Scene} from "nbook/plugins/files/testing/scene";
import {filesWrites} from "nbook/plugins/files/testing/tap";

import {barrier, entry, exists, explorerWorlds, row, select, until} from "./testing/world";
import type {ExplorerWorld} from "./testing/world";
import type {ExplorerController} from "./web/controller";

let tmp = "";
const worlds = explorerWorlds(() => tmp);
const heldLocks: Array<() => Promise<void>> = [];

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-explorer", "transfer");
});

afterEach(async () => {
    for (const release of heldLocks.splice(0)) await release();
    await worlds.close();
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const LAYOUT: Layout = {
    "lore.content/content.xml": `<?xml version="1.0" encoding="UTF-8"?>
<content>
  <item name="alice" title="爱丽丝"/>
  <item name="bob" title="鲍勃"/>
  <item name="gone" title="已删除"/>
</content>
`,
    "lore.content/alice/notes.md": "A",
    "lore.content/bob/index.md": "BOB",
    "lore.content/bob/attach.txt": "ATT",
    "lore.content/stray.md": "S",
    "plain/a.md": "PA",
    "plain/z.md": "Z",
    "plain/zz.md": "ZZ",
    "plain/sub/x.md": "X",
    "dest/a.md": "OLD-A",
    "dest/z.md": "OLD-Z",
};

const USER: Layout = {"notes/u.md": "U"};

const EXPANDED = ["project://", "project://plain", "project://lore.content", "project://dest", "user://", "user://notes"];
const READY = ["project://lore.content/alice", "project://plain/a.md", "project://dest/a.md", "user://notes/u.md"];

const world = (): Promise<ExplorerWorld> => worlds.world(LAYOUT, EXPANDED, READY, USER);
const at = (scene: Scene, path: string): string => join(scene.project, path);
const text = (path: string): Promise<string> => readFile(path, "utf8");
const writes = (world: ExplorerWorld) => filesWrites(world.tap.requests);
const OK = {ok: true} as const;

/** 等碰撞对话框问到某个源。 */
async function asked(world: ExplorerWorld, source: string): Promise<void> {
    await until(world, `问 ${source} 的同名`, () => world.controller.dialog.value?.kind === "collision" && world.controller.dialog.value.source === source);
}

/** 不选任何项、焦点留在某行：当前根取焦点行的方案。 */
function deselect(controller: ExplorerController, id: string): void {
    select(controller, id);
    controller.click(id, {toggle: true, range: false}, "row");
}

/** 占住一棵内容树的清单锁：批量的文件改完后停在改清单之前（真实的锁，不是钩子）。 */
async function holdManifest(scene: Scene, tree: string): Promise<() => Promise<void>> {
    const directory = at(scene, ".nbook/locks/files");
    await mkdir(directory, {recursive: true});
    const held = await holdLock(join(directory, `${createHash("sha256").update(`${tree}/content.xml`).digest("hex")}.lock`), () => undefined);
    if (!held.ok) throw new Error(held.detail);
    heldLocks.push(held.lock.release);
    return held.lock.release;
}

describe("Spec workbench.files-explorer 验收 5：复制与剪切", () => {
    it("复制冻结身份、可重复粘贴；再粘贴时同名逐个问，“对其余都这样”用各自的候选名", async () => {
        const w = await world();
        const {controller} = w;
        select(controller, "project://plain/a.md", "project://plain/z.md");
        expect(await controller.copy()).toEqual(OK);
        // 用 toEqual：Bun 的 toMatchObject 会把非对称匹配器写回被检查的对象（实测 1.4.2），那会改掉控制器里的令牌。
        expect(controller.clipboard.value).toEqual({id: expect.any(Number), mode: "copy", unit: "project://", items: [
            {address: "project://plain/a.md", token: expect.any(String), name: "a.md", directory: false},
            {address: "project://plain/z.md", token: expect.any(String), name: "z.md", directory: false},
        ]});
        // 复制不标剪切。
        expect(entry(controller, "project://plain/a.md").cut).toBe(false);

        select(controller, "project://plain/sub");
        expect(await controller.paste()).toEqual(OK);
        expect(await text(at(w.scene, "plain/sub/a.md"))).toBe("PA");
        expect(await text(at(w.scene, "plain/sub/z.md"))).toBe("Z");
        expect(controller.report.value).toBeNull();
        expect(writes(w).map((request) => [request.method, request.input])).toEqual([["copy", {operation: expect.any(String), items: [
            {source: "plain/a.md", target: "plain/sub/a.md", expected: expect.any(String)},
            {source: "plain/z.md", target: "plain/sub/z.md", expected: expect.any(String)},
        ]}]]);

        select(controller, "project://plain/sub");
        const again = controller.paste();
        await asked(w, "project://plain/a.md");
        expect(controller.dialog.value).toEqual({kind: "collision", action: "copy", source: "project://plain/a.md", target: "project://plain/sub/a.md", candidate: "a (2).md", error: null, busy: false});
        expect(controller.available.value.paste).toBe(false);
        controller.resolveCollision({kind: "rename", name: "a (2).md"}, true);
        expect(await again).toEqual(OK);
        expect(await text(at(w.scene, "plain/sub/a (2).md"))).toBe("PA");
        expect(await text(at(w.scene, "plain/sub/z (2).md"))).toBe("Z");
        expect(controller.clipboard.value?.mode).toBe("copy");
        expect(controller.focusRequest.value).toBeGreaterThan(0);
    });

    it("同目录复制不覆盖源：必须改名，改成已占用的名字原位提示", async () => {
        const w = await world();
        const {controller} = w;
        select(controller, "project://plain/a.md");
        await controller.copy();
        const pasting = controller.paste();
        await asked(w, "project://plain/a.md");
        controller.resolveCollision({kind: "rename", name: "z.md"}, false);
        expect(controller.dialog.value).toMatchObject({kind: "collision", error: {code: "conflict"}});
        controller.resolveCollision({kind: "rename", name: " a-copy.md "}, false);
        await pasting;
        expect(await text(at(w.scene, "plain/a-copy.md"))).toBe("PA");
        expect(await text(at(w.scene, "plain/a.md"))).toBe("PA");
        expect(await text(at(w.scene, "plain/z.md"))).toBe("Z");
    });

    it("剪切逐项结算：成功的移出剪贴板、失败的保留并仍标剪切；预判之后被占用仍是冲突；Escape 清除", async () => {
        const w = await world();
        const {controller} = w;
        select(controller, "project://plain/a.md", "project://plain/z.md");
        expect(await controller.cut()).toEqual(OK);
        expect(entry(controller, "project://plain/a.md").cut).toBe(true);
        const clipId = controller.clipboard.value?.id ?? null;

        select(controller, "project://plain/sub");
        // 预判用的列出结果在路上时，外部占用 z.md：预判看不到，提交时服务端排他重验为冲突。
        const listing = w.tap.hold((request) => request.method === "list" && (request.input as {path: string}).path === "plain/sub");
        const pasting = controller.paste();
        await listing.arrived;
        await writeFile(at(w.scene, "plain/sub/z.md"), "OTHER");
        listing.release();
        await pasting;
        expect(controller.report.value).toEqual({
            action: "move",
            items: [
                {address: "project://plain/a.md", target: "project://plain/sub/a.md", result: {status: "done"}},
                {address: "project://plain/z.md", target: "project://plain/sub/z.md", result: expect.objectContaining({status: "failed", code: "conflict"})},
            ],
            manifests: [],
            truncated: false,
        });
        expect(await text(at(w.scene, "plain/sub/z.md"))).toBe("OTHER");
        expect(await exists(at(w.scene, "plain/a.md"))).toBe(false);
        expect(controller.clipboard.value).toMatchObject({id: clipId, mode: "cut", items: [{address: "project://plain/z.md"}]});
        await until(w, "a.md 移走", () => row(controller, "project://plain/a.md") === undefined);
        expect(entry(controller, "project://plain/z.md").cut).toBe(true);

        expect(controller.clearCut()).toEqual(OK);
        expect(controller.clipboard.value).toBeNull();
        expect(entry(controller, "project://plain/z.md").cut).toBe(false);
        expect(controller.clearCut()).toEqual({ok: false, reason: "not-applicable"});
    });

    it("剪切粘贴在途时换了剪贴板：迟到的结果不动新剪贴板", async () => {
        const w = await world();
        const {controller} = w;
        select(controller, "project://plain/a.md");
        await controller.cut();
        select(controller, "project://plain/sub");
        const reply = w.tap.hold((request) => request.method === "move");
        const pasting = controller.paste();
        await reply.arrived;
        select(controller, "project://plain/z.md");
        await controller.cut();
        const swapped = controller.clipboard.value;
        reply.release();
        await pasting;
        expect(await exists(at(w.scene, "plain/sub/a.md"))).toBe(true);
        expect(controller.clipboard.value).toBe(swapped);
    });

    it("源被改名或同路径换成同字节的新文件后，旧意图为源已换；剪切标记随改名消失；剪贴板不改写地址", async () => {
        const w = await world();
        const {controller} = w;
        select(controller, "project://plain/a.md");
        await controller.cut();
        await rename(at(w.scene, "plain/a.md"), at(w.scene, "plain/b.md"));
        await until(w, "改名后的行出现", () => row(controller, "project://plain/b.md") !== undefined);
        expect(entry(controller, "project://plain/b.md").cut).toBe(false);
        expect(controller.clipboard.value?.items.map((item) => item.address)).toEqual(["project://plain/a.md"]);
        select(controller, "project://plain/sub");
        await controller.paste();
        expect(controller.report.value?.items).toEqual([{address: "project://plain/a.md", target: "project://plain/sub/a.md", result: expect.objectContaining({status: "failed", code: "source-changed"})}]);
        expect(await text(at(w.scene, "plain/b.md"))).toBe("PA");

        select(controller, "project://plain/z.md");
        await controller.copy();
        await rm(at(w.scene, "plain/z.md"));
        await writeFile(at(w.scene, "plain/z.md"), "Z");
        select(controller, "project://plain/sub");
        await controller.paste();
        expect(controller.report.value?.items).toEqual([{address: "project://plain/z.md", target: "project://plain/sub/z.md", result: expect.objectContaining({status: "failed", code: "source-changed"})}]);
        expect(await exists(at(w.scene, "plain/sub/z.md"))).toBe(false);
    });
});

describe("Spec workbench.files-explorer 验收 6：粘贴目标与源", () => {
    it("右键目录、选中文件的父目录、没有选择时的当前根，项目与用户资产两根各一次", async () => {
        const w = await world();
        const {controller} = w;
        select(controller, "project://plain/a.md");
        await controller.copy();
        controller.contextSelect("project://plain/sub");
        await controller.paste();
        expect(await text(at(w.scene, "plain/sub/a.md"))).toBe("PA");
        select(controller, "project://lore.content/stray.md");
        await controller.paste();
        expect(await text(at(w.scene, "lore.content/a.md"))).toBe("PA");
        expect(await text(at(w.scene, "lore.content/content.xml"))).toContain('name="a.md"');
        deselect(controller, "project://plain/z.md");
        expect(controller.selection.value.selected).toEqual([]);
        await controller.paste();
        expect(await text(at(w.scene, "a.md"))).toBe("PA");

        select(controller, "user://notes/u.md");
        await controller.copy();
        deselect(controller, "user://notes/u.md");
        await controller.paste();
        expect(await text(join(w.scene.user, "u.md"))).toBe("U");
        select(controller, "user://notes");
        const pasting = controller.paste();
        await asked(w, "user://notes/u.md");
        controller.closeDialog();
        await pasting;
        expect(controller.report.value?.items).toEqual([{address: "user://notes/u.md", target: "user://notes/u.md", result: {status: "declined", reason: "cancel"}}]);
    });

    it("根行不能改名、删除、复制、剪切或拖动，也不发写请求", async () => {
        const w = await world();
        const {controller} = w;
        select(controller, "project://");
        expect(controller.available.value).toMatchObject({rename: false, delete: false, copy: false, cut: false});
        expect(await controller.rename()).toEqual({ok: false, reason: "no-selection"});
        expect(await controller.delete()).toEqual({ok: false, reason: "no-selection"});
        expect(await controller.copy()).toEqual({ok: false, reason: "no-selection"});
        expect(await controller.cut()).toEqual({ok: false, reason: "no-selection"});
        expect(controller.startDrag("project://")).toBe(false);
        await barrier(w);
        expect(writes(w)).toEqual([]);
    });

    it("多个选中的目录不猜；跨根粘贴拒绝且两端不变", async () => {
        const w = await world();
        const {controller} = w;
        select(controller, "project://plain/a.md");
        await controller.copy();
        select(controller, "project://plain/sub", "project://dest");
        expect(controller.available.value.paste).toBe(false);
        expect(await controller.paste()).toEqual({ok: false, reason: "no-target"});
        select(controller, "user://notes");
        expect(await controller.paste()).toEqual({ok: false, reason: "cross-root"});
        await barrier(w);
        expect(writes(w)).toEqual([]);
        expect(await exists(join(w.scene.user, "notes", "a.md"))).toBe(false);
        expect(await text(at(w.scene, "plain/a.md"))).toBe("PA");
    });

    it("父子同时选中只取最外层；内容节点整目录复制带隐藏的正文与附件", async () => {
        const w = await world();
        const {controller} = w;
        controller.click("project://plain/sub", {toggle: false, range: false}, "twisty");
        await until(w, "sub 列出", () => row(controller, "project://plain/sub/x.md") !== undefined);
        select(controller, "project://plain/sub", "project://plain/sub/x.md");
        await controller.copy();
        expect(controller.clipboard.value?.items.map((item) => [item.address, item.directory])).toEqual([["project://plain/sub", true]]);

        select(controller, "project://lore.content/bob");
        await controller.copy();
        select(controller, "project://dest");
        await controller.paste();
        expect(await text(at(w.scene, "dest/bob/index.md"))).toBe("BOB");
        expect(await text(at(w.scene, "dest/bob/attach.txt"))).toBe("ATT");
        expect(await text(at(w.scene, "lore.content/bob/index.md"))).toBe("BOB");
    });

    it("移动到自身后代被拒绝；同目标移动无操作、不发写请求、剪贴板不变", async () => {
        const w = await world();
        const {controller} = w;
        select(controller, "project://plain");
        await controller.cut();
        controller.click("project://plain/sub", {toggle: false, range: false}, "row");
        select(controller, "project://plain/sub");
        await controller.paste();
        expect(controller.report.value?.items).toEqual([{address: "project://plain", target: "project://plain/sub/plain", result: expect.objectContaining({status: "failed", code: "into-itself"})}]);
        expect(await text(at(w.scene, "plain/a.md"))).toBe("PA");

        select(controller, "project://plain/a.md");
        await controller.cut();
        const clip = controller.clipboard.value;
        const before = writes(w).length;
        select(controller, "project://plain/z.md");
        expect(await controller.paste()).toEqual(OK);
        expect(writes(w).length).toBe(before);
        expect(controller.clipboard.value).toBe(clip);
    });
});

describe("Spec workbench.files-explorer 验收 7：碰撞", () => {
    it("跳过与取消剩余：被跳过、被取消的项都不提交，结果逐项列出", async () => {
        const w = await world();
        const {controller} = w;
        select(controller, "project://plain/a.md", "project://plain/z.md", "project://plain/zz.md");
        await controller.copy();
        select(controller, "project://dest");
        const pasting = controller.paste();
        await asked(w, "project://plain/a.md");
        controller.resolveCollision({kind: "skip"}, false);
        await asked(w, "project://plain/z.md");
        controller.resolveCollision({kind: "cancel"}, false);
        await pasting;
        await barrier(w);
        expect(writes(w)).toEqual([]);
        expect(controller.report.value).toEqual({action: "copy", manifests: [], truncated: false, items: [
            {address: "project://plain/a.md", target: "project://dest/a.md", result: {status: "declined", reason: "skip"}},
            {address: "project://plain/z.md", target: "project://dest/z.md", result: {status: "declined", reason: "cancel"}},
            {address: "project://plain/zz.md", target: "project://dest/zz.md", result: {status: "declined", reason: "cancel"}},
        ]});
        expect(await text(at(w.scene, "dest/a.md"))).toBe("OLD-A");
    });

    it("“对其余同名项都跳过”：只问一次，不相撞的照常提交", async () => {
        const w = await world();
        const {controller} = w;
        select(controller, "project://plain/a.md", "project://plain/z.md", "project://plain/sub");
        await controller.copy();
        select(controller, "project://dest");
        const pasting = controller.paste();
        await asked(w, "project://plain/a.md");
        controller.resolveCollision({kind: "skip"}, true);
        await pasting;
        expect(writes(w).map((request) => (request.input as {items: Array<{target: string}>}).items.map((item) => item.target))).toEqual([["dest/sub"]]);
        expect(await text(at(w.scene, "dest/sub/x.md"))).toBe("X");
        expect(controller.report.value?.items.map((item) => item.result.status)).toEqual(["done", "declined", "declined"]);
    });

    it("目录同名：候选名把整个目录名当名字（不拆扩展名），改名后连同内容与清单整个复制，原目录不变", async () => {
        const w = await world();
        const {controller} = w;
        select(controller, "project://lore.content");
        await controller.copy();
        select(controller, "project://");
        const pasting = controller.paste();
        await asked(w, "project://lore.content");
        expect(controller.dialog.value).toMatchObject({kind: "collision", source: "project://lore.content", target: "project://lore.content", candidate: "lore.content (2)"});
        controller.resolveCollision({kind: "rename", name: "lore.content (2)"}, false);
        expect(await pasting).toEqual(OK);
        expect(await text(at(w.scene, "lore.content (2)/bob/index.md"))).toBe("BOB");
        expect(await text(at(w.scene, "lore.content (2)/content.xml"))).toBe(LAYOUT["lore.content/content.xml"] as string);
        expect(await text(at(w.scene, "lore.content/alice/notes.md"))).toBe("A");
        expect(controller.report.value).toBeNull();
    });

    it("对话框开着时外部占用了要改成的名字：确认后仍为该项冲突，不覆盖", async () => {
        const w = await world();
        const {controller} = w;
        select(controller, "project://plain/a.md");
        await controller.copy();
        select(controller, "project://dest");
        const pasting = controller.paste();
        await asked(w, "project://plain/a.md");
        await writeFile(at(w.scene, "dest/fresh.md"), "FRESH");
        controller.resolveCollision({kind: "rename", name: "fresh.md"}, false);
        await pasting;
        expect(controller.report.value?.items).toEqual([{address: "project://plain/a.md", target: "project://dest/fresh.md", result: expect.objectContaining({status: "failed", code: "conflict"})}]);
        expect(await text(at(w.scene, "dest/fresh.md"))).toBe("FRESH");
    });
});

describe("Spec workbench.files-explorer 验收 4、8：切换显示与取消", () => {
    it("切换显示清单文件：仍可见的选择、焦点与展开保留，新建的目标不变", async () => {
        const w = await world();
        const {controller} = w;
        select(controller, "project://plain/a.md");
        controller.setShowManifests(true);
        await until(w, "清单行出现", () => row(controller, "project://lore.content/content.xml") !== undefined);
        expect(controller.selection.value).toEqual({selected: ["project://plain/a.md"], focus: "project://plain/a.md", anchor: "project://plain/a.md"});
        expect(controller.model.expanded.value.has("project://plain")).toBe(true);
        controller.create("file");
        expect(controller.editing.value).toMatchObject({creating: {parent: "project://plain"}});
    });

    it("取消在途的剪切粘贴：已完成的项不回滚，后面的项为已取消、留在原处并留在剪贴板里", async () => {
        const w = await world();
        const {controller} = w;
        select(controller, "project://plain/a.md", "project://plain/z.md");
        await controller.cut();
        const release = await holdManifest(w.scene, "lore.content");
        select(controller, "project://lore.content/stray.md");
        const pasting = controller.paste();
        await waitUntil("第一项的文件已移动", () => exists(at(w.scene, "lore.content/a.md")));
        controller.running.value?.cancel();
        // 取消请求先送到提供方，再放开清单锁让第一项结算。
        await waitUntil("取消已发出", () => w.tap.requests.some((request) => request.method === "cancel"));
        await release();
        await pasting;
        expect(controller.report.value?.items.map((item) => item.result.status)).toEqual(["done", "cancelled"]);
        expect(await text(at(w.scene, "lore.content/a.md"))).toBe("PA");
        expect(await text(at(w.scene, "plain/z.md"))).toBe("Z");
        expect(controller.clipboard.value?.items.map((item) => item.address)).toEqual(["project://plain/z.md"]);
    });
});

describe("Spec workbench.files-explorer 验收 8、15：结果未知", () => {
    it("批量在途时断线：结果未知，复制、剪切、粘贴、拖动与删除都不可用、不发第二批；重新列出不解除，放弃后恢复并清掉剪贴板", async () => {
        const w = await world();
        const {controller} = w;
        select(controller, "project://plain/a.md", "project://plain/z.md");
        await controller.cut();
        const clipId = controller.clipboard.value?.id ?? null;
        await holdManifest(w.scene, "lore.content");
        select(controller, "project://lore.content/stray.md");
        const pasting = controller.paste();
        await waitUntil("第一项的文件已移动", () => exists(at(w.scene, "lore.content/a.md")));
        expect(controller.running.value).toMatchObject({action: "move", count: 2});
        w.scene.windowLink.disconnect();
        await pasting;
        expect(controller.unknown.value).toEqual({action: "move", clipboard: clipId, items: [
            {address: "project://plain/a.md", target: "project://lore.content/a.md"},
            {address: "project://plain/z.md", target: "project://lore.content/z.md"},
        ]});
        for (const release of heldLocks.splice(0)) await release();
        await w.scene.windowLink.reconnect();

        const sent = w.tap.requests.length;
        select(controller, "project://dest");
        expect(controller.available.value).toMatchObject({copy: false, cut: false, paste: false, delete: false});
        expect(await controller.paste()).toEqual({ok: false, reason: "unknown-outcome"});
        expect(await controller.copy()).toEqual({ok: false, reason: "unknown-outcome"});
        expect(await controller.delete()).toEqual({ok: false, reason: "unknown-outcome"});
        select(controller, "project://plain/sub");
        expect(controller.startDrag("project://plain/sub")).toBe(false);
        controller.recheck();
        expect(controller.unknown.value).not.toBeNull();
        await barrier(w);
        expect(filesWrites(w.tap.requests.slice(sent))).toEqual([]);

        controller.abandon();
        expect(controller.unknown.value).toBeNull();
        expect(controller.clipboard.value).toBeNull();
        expect(controller.available.value).toMatchObject({copy: true, cut: true, delete: true});
    });
});

describe("Spec workbench.files-explorer 验收 5：窗口与项目", () => {
    it("另一个窗口有自己的空剪贴板，粘贴不到本窗口的意图", async () => {
        const w = await world();
        select(w.controller, "project://plain/a.md");
        await w.controller.copy();
        const other = worlds.controller(await extraWindow(w.scene, "w2"), EXPANDED);
        await until(w, "另一个窗口列出", () => row(other, "project://plain/sub") !== undefined);
        select(other, "project://plain/sub");
        expect(other.available.value.paste).toBe(false);
        expect(await other.paste()).toEqual({ok: false, reason: "empty-clipboard"});
        await barrier(w);
        expect(writes(w)).toEqual([]);
    });

    it("项目结束：剪贴板清空；对话框里等着的旧意图不再写", async () => {
        const w = await world();
        const {controller} = w;
        select(controller, "project://plain/a.md");
        await controller.copy();
        const pasting = controller.paste();
        await asked(w, "project://plain/a.md");
        await w.scene.projectApp.stop();
        await until(w, "根已停止同步", () => row(controller, "project://")?.kind === "root" && controller.model.roots.value[0]?.status.kind === "ended");
        expect(controller.clipboard.value).toBeNull();
        controller.resolveCollision({kind: "rename", name: "a2.md"}, false);
        await pasting;
        await barrier(w, "user");
        expect(writes(w)).toEqual([]);
        expect(await exists(at(w.scene, "plain/a2.md"))).toBe(false);
    });
});

describe("Spec workbench.files-explorer 拖动：判定与提交", () => {
    it("拖已选的行拖整个选择；落点与最后显示的相同才提交，移入带冻结的令牌", async () => {
        const w = await world();
        const {controller} = w;
        select(controller, "project://plain/a.md", "project://plain/z.md");
        expect(controller.startDrag("project://plain/a.md")).toBe(true);
        expect(controller.drag.value).toEqual({sources: ["project://plain/a.md", "project://plain/z.md"], over: null, action: {kind: "none"}});
        controller.hoverDrag({kind: "row", id: "project://plain/sub", offset: 0.5, x: 200});
        expect(controller.drag.value?.action).toEqual({kind: "move", target: "project://plain/sub", ordered: false});
        // 放下时指针下已经是另一行：与显示的不同，不写。
        await controller.dropDrag({kind: "row", id: "project://dest", offset: 0.5, x: 200});
        expect(controller.drag.value).toBeNull();
        await barrier(w);
        expect(writes(w)).toEqual([]);

        controller.startDrag("project://plain/a.md");
        controller.hoverDrag({kind: "row", id: "project://plain/sub", offset: 0.5, x: 200});
        await controller.dropDrag({kind: "row", id: "project://plain/sub", offset: 0.5, x: 200});
        expect(await text(at(w.scene, "plain/sub/a.md"))).toBe("PA");
        expect(await text(at(w.scene, "plain/sub/z.md"))).toBe("Z");
        expect(writes(w).map((request) => [request.method, (request.input as {items: Array<{expected?: string}>}).items.map((item) => item.expected)])).toEqual([["move", [expect.any(String), expect.any(String)]]]);
    });

    it("拖未选的行只拖它；移入时同名走同一个碰撞对话框", async () => {
        const w = await world();
        const {controller} = w;
        select(controller, "project://plain/z.md");
        controller.startDrag("project://plain/a.md");
        expect(controller.drag.value?.sources).toEqual(["project://plain/a.md"]);
        controller.hoverDrag({kind: "row", id: "project://dest", offset: 0.5, x: 200});
        const dropping = controller.dropDrag({kind: "row", id: "project://dest", offset: 0.5, x: 200});
        await asked(w, "project://plain/a.md");
        expect(controller.dialog.value).toMatchObject({action: "move", target: "project://dest/a.md"});
        controller.resolveCollision({kind: "rename", name: "a (2).md"}, false);
        await dropping;
        expect(await text(at(w.scene, "dest/a (2).md"))).toBe("PA");
        expect(await text(at(w.scene, "dest/a.md"))).toBe("OLD-A");
    });

    it("内容文件夹里两行之间调整顺序，只改清单", async () => {
        const w = await world();
        const {controller} = w;
        controller.startDrag("project://lore.content/bob");
        controller.hoverDrag({kind: "row", id: "project://lore.content/alice", offset: 0.1, x: 200});
        expect(controller.drag.value?.action).toMatchObject({kind: "reorder", names: ["bob", "alice", "gone"]});
        await controller.dropDrag({kind: "row", id: "project://lore.content/alice", offset: 0.1, x: 200});
        expect([...(await text(at(w.scene, "lore.content/content.xml"))).matchAll(/name="([^"]+)"/gu)].map((match) => match[1])).toEqual(["bob", "alice", "gone"]);
        expect(writes(w).map((request) => request.method)).toEqual(["reorder"]);
    });

    it("别的文件夹拖到内容文件夹两行之间：移动并放到那个位置，一次批量带 before；放到未列入项之后为 null（排在清单末尾）", async () => {
        const w = await world();
        const {controller} = w;
        const names = async (): Promise<string[]> => [...(await text(at(w.scene, "lore.content/content.xml"))).matchAll(/name="([^"]+)"/gu)].map((match) => match[1] as string);
        controller.startDrag("project://plain/a.md");
        controller.hoverDrag({kind: "row", id: "project://lore.content/alice", offset: 0.9, x: 200});
        expect(controller.drag.value?.action).toMatchObject({kind: "place", target: "project://lore.content", before: "bob", line: {row: "project://lore.content/alice", depth: 2}});
        await controller.dropDrag({kind: "row", id: "project://lore.content/alice", offset: 0.9, x: 200});
        expect(await names()).toEqual(["alice", "a.md", "bob", "gone"]);
        expect(await text(at(w.scene, "lore.content/a.md"))).toBe("PA");
        expect(writes(w).map((request) => [request.method, (request.input as {items: Array<{before?: string | null}>}).items.map((item) => item.before)])).toEqual([["move", ["bob"]]]);

        await until(w, "a.md 出现在内容文件夹", () => row(controller, "project://lore.content/a.md") !== undefined);
        controller.startDrag("project://plain/z.md");
        controller.hoverDrag({kind: "row", id: "project://lore.content/stray.md", offset: 0.9, x: 200});
        expect(controller.drag.value?.action).toMatchObject({kind: "place", target: "project://lore.content", before: null});
        await controller.dropDrag({kind: "row", id: "project://lore.content/stray.md", offset: 0.9, x: 200});
        expect(await names()).toEqual(["alice", "a.md", "bob", "gone", "z.md"]);
    });

    it("拖到别的文件夹里的文件上移入它所在的文件夹；拖到树里的空白移入项目根；拖到编辑组执行打开、不写盘", async () => {
        const w = await world();
        const {controller} = w;
        controller.startDrag("project://plain/zz.md");
        controller.hoverDrag({kind: "row", id: "project://dest/a.md", offset: 0.1, x: 200});
        expect(controller.drag.value?.action).toEqual({kind: "move", target: "project://dest", ordered: false});
        controller.hoverDrag({kind: "row", id: "project://dest/z.md", offset: 0.9, x: 200});
        await controller.dropDrag({kind: "row", id: "project://dest/z.md", offset: 0.9, x: 200});
        expect(await text(at(w.scene, "dest/zz.md"))).toBe("ZZ");

        await until(w, "dest/zz.md 出现", () => row(controller, "project://dest/zz.md") !== undefined);
        controller.startDrag("project://dest/zz.md");
        controller.hoverDrag({kind: "blank"});
        expect(controller.drag.value?.action).toEqual({kind: "move", target: "project://", ordered: false});
        await controller.dropDrag({kind: "blank"});
        expect(await text(at(w.scene, "zz.md"))).toBe("ZZ");

        // 树外：交给工作台在落点打开，不是文件操作，不发写请求。
        await until(w, "zz.md 出现在根", () => row(controller, "project://zz.md") !== undefined);
        const before = writes(w).length;
        controller.startDrag("project://zz.md");
        const committed: Array<ReadonlyArray<string>> = [];
        const drop = {action: {kind: "center", panel: "g1"}, key: "center", label: "放这里"} as const;
        const over = {kind: "editor", drop, host: {resolve: () => drop, show: () => undefined, commit: (_drop: unknown, addresses: ReadonlyArray<string>) => committed.push(addresses)}} as const;
        controller.hoverDrag(over);
        expect(controller.drag.value?.action).toEqual({kind: "open", drop, addresses: ["project://zz.md"], skipped: 0});
        await controller.dropDrag(over);
        expect(committed).toEqual([["project://zz.md"]]);
        await barrier(w);
        expect(writes(w)).toHaveLength(before);
    });

    it("拖到对话的输入框：文件与文件夹都作为引用交给它、不写盘；放下时落点已换，不交", async () => {
        const w = await world();
        const {controller} = w;
        const committed: Array<ReadonlyArray<string>> = [];
        const over = {kind: "reference", label: "插入引用", host: {label: () => "插入引用", show: () => undefined, commit: (addresses: ReadonlyArray<string>) => committed.push(addresses)}} as const;
        select(controller, "project://plain/a.md", "project://plain/sub");
        controller.startDrag("project://plain/a.md");
        controller.hoverDrag(over);
        expect(controller.drag.value?.action).toEqual({kind: "reference", label: "插入引用", addresses: ["project://plain/sub", "project://plain/a.md"]});
        await controller.dropDrag(over);
        expect(committed).toEqual([["project://plain/sub", "project://plain/a.md"]]);
        await barrier(w);
        expect(writes(w)).toEqual([]);

        controller.startDrag("project://plain/a.md");
        controller.hoverDrag(over);
        await controller.dropDrag({kind: "row", id: "project://dest", offset: 0.5, x: 200});
        expect(committed).toHaveLength(1);
        await barrier(w);
        expect(writes(w)).toEqual([]);
    });

    it("移动不了的选择（跨项目与用户资产）也拖得起来：树里没有落点，能落到编辑组打开、落到输入框作引用，不取令牌", async () => {
        const w = await world();
        const {controller} = w;
        const sent = w.tap.requests.length;
        select(controller, "project://plain/a.md", "user://notes/u.md");
        expect(controller.available.value).toMatchObject({cut: false});
        expect(controller.startDrag("project://plain/a.md")).toBe(true);
        controller.hoverDrag({kind: "row", id: "project://dest", offset: 0.5, x: 200});
        expect(controller.drag.value?.action).toEqual({kind: "none"});
        controller.hoverDrag({kind: "blank"});
        expect(controller.drag.value?.action).toEqual({kind: "none"});
        const committed: Array<ReadonlyArray<string>> = [];
        const over = {kind: "reference", label: "插入引用", host: {label: () => "插入引用", show: () => undefined, commit: (addresses: ReadonlyArray<string>) => committed.push(addresses)}} as const;
        controller.hoverDrag(over);
        await controller.dropDrag(over);
        expect(committed).toEqual([["project://plain/a.md", "user://notes/u.md"]]);

        const opened: Array<ReadonlyArray<string>> = [];
        const drop = {action: {kind: "center", panel: "g1"}, key: "center", label: "放这里"} as const;
        const editor = {kind: "editor", drop, host: {resolve: () => drop, show: () => undefined, commit: (_drop: unknown, addresses: ReadonlyArray<string>) => opened.push(addresses)}} as const;
        controller.startDrag("project://plain/a.md");
        controller.hoverDrag(editor);
        await controller.dropDrag(editor);
        expect(opened).toEqual([["project://plain/a.md", "user://notes/u.md"]]);
        await barrier(w);
        expect(w.tap.requests.slice(sent).filter((request) => request.method === "identify")).toEqual([]);
        expect(writes(w)).toEqual([]);
    });

    it("拖动中切换显示清单文件、源被删除：拖动取消，放下不写；拖动中源被同字节替换：放下为源已换", async () => {
        const w = await world();
        const {controller} = w;
        controller.startDrag("project://plain/a.md");
        controller.hoverDrag({kind: "row", id: "project://plain/sub", offset: 0.5, x: 200});
        controller.setShowManifests(true);
        expect(controller.drag.value).toBeNull();
        await controller.dropDrag({kind: "row", id: "project://plain/sub", offset: 0.5, x: 200});

        // 令牌取到之后才删源：取消要来自源的行不在了，不是令牌没取到。
        const frozen = w.tap.hold((request) => request.method === "identify");
        controller.startDrag("project://plain/z.md");
        controller.hoverDrag({kind: "row", id: "project://plain/sub", offset: 0.5, x: 200});
        await frozen.arrived;
        frozen.release();
        await rm(at(w.scene, "plain/z.md"));
        await until(w, "源失效，拖动取消", () => controller.drag.value === null);
        await controller.dropDrag({kind: "row", id: "project://plain/sub", offset: 0.5, x: 200});
        await barrier(w);
        expect(writes(w)).toEqual([]);

        // 服务端算出令牌之后（回复已到、还没交付），在同一路径换成同字节的新文件。
        const identified = w.tap.hold((request) => request.method === "identify");
        controller.startDrag("project://plain/a.md");
        controller.hoverDrag({kind: "row", id: "project://plain/sub", offset: 0.5, x: 200});
        await identified.arrived;
        await rm(at(w.scene, "plain/a.md"));
        await writeFile(at(w.scene, "plain/a.md"), "PA");
        identified.release();
        await controller.dropDrag({kind: "row", id: "project://plain/sub", offset: 0.5, x: 200});
        expect(controller.report.value?.items).toEqual([{address: "project://plain/a.md", target: "project://plain/sub/a.md", result: expect.objectContaining({status: "failed", code: "source-changed"})}]);
        expect(await exists(at(w.scene, "plain/sub/a.md"))).toBe(false);
    });
});

describe("Spec workbench.files-explorer 冻结的意图：迟到的结果与失效", () => {
    it("选中的行在改名后等待重列：新建与粘贴不可用，不改投到当前根", async () => {
        const w = await world();
        const {controller} = w;
        controller.click("project://plain/sub", {toggle: false, range: false}, "twisty");
        await until(w, "sub 列出", () => row(controller, "project://plain/sub/x.md") !== undefined);
        select(controller, "project://plain/sub/x.md");
        await controller.copy();
        const relisting = w.tap.hold((request) => request.method === "list" && (request.input as {path: string}).path === "renamed/sub");
        let held = false;
        void relisting.arrived.then(() => {
            held = true;
        });
        // 经文件服务改名才有 `renamed` 事件（外部改名只看得到删除与新建），展开与选择据它改写。
        expect((await files(w.scene.window).rename("project://plain", "renamed")).ok).toBe(true);
        await until(w, "新地址的列出发出并被扣住", () => held);
        await until(w, "选择跟到新地址", () => controller.selection.value.focus === "project://renamed/sub/x.md");
        expect(row(controller, "project://renamed/sub/x.md")).toBeUndefined();
        expect(controller.available.value).toMatchObject({create: false, paste: false});
        expect(controller.create("file")).toEqual({ok: false, reason: "no-target"});
        expect(await controller.paste()).toEqual({ok: false, reason: "no-target"});
        relisting.release();
        await until(w, "行回来", () => row(controller, "project://renamed/sub/x.md") !== undefined);
        expect(writes(w).map((request) => request.method)).toEqual(["rename"]);
    });

    it("放下后还在等令牌时取消（切换显示）：令牌到了也不写", async () => {
        const w = await world();
        const {controller} = w;
        const identified = w.tap.hold((request) => request.method === "identify");
        controller.startDrag("project://plain/a.md");
        controller.hoverDrag({kind: "row", id: "project://dest", offset: 0.5, x: 200});
        const dropping = controller.dropDrag({kind: "row", id: "project://dest", offset: 0.5, x: 200});
        await identified.arrived;
        controller.setShowManifests(true);
        identified.release();
        await dropping;
        await barrier(w);
        expect(writes(w)).toEqual([]);
        expect(await text(at(w.scene, "plain/a.md"))).toBe("PA");
    });

    it("项目结束：打开着的删除确认随之关闭，确认不发写", async () => {
        const w = await world();
        const {controller} = w;
        select(controller, "project://plain/z.md");
        await controller.delete();
        expect(controller.dialog.value?.kind).toBe("delete");
        await w.scene.projectApp.stop();
        await until(w, "根已停止同步", () => controller.model.roots.value[0]?.status.kind === "ended");
        expect(controller.dialog.value).toBeNull();
        await controller.confirmDelete();
        await barrier(w, "user");
        expect(writes(w)).toEqual([]);
    });

    it("项目结束：结束后才到的令牌不装进剪贴板，迟到的列出不再应用", async () => {
        const w = await world();
        const {controller} = w;
        const identified = w.tap.hold((request) => request.method === "identify");
        select(controller, "project://plain/a.md");
        const cutting = controller.cut();
        await identified.arrived;
        const listing = w.tap.hold((request) => request.method === "list" && (request.input as {path: string}).path === "plain/sub");
        controller.click("project://plain/sub", {toggle: false, range: false}, "twisty");
        await listing.arrived;

        await w.scene.projectApp.stop();
        await until(w, "根已停止同步", () => controller.model.roots.value[0]?.status.kind === "ended");
        identified.release();
        await cutting;
        expect(controller.clipboard.value).toBeNull();
        listing.release();
        await until(w, "迟到的列出已交付", () => controller.model.slots.value.get("project://plain/sub")?.loading === false);
        expect(controller.model.slots.value.get("project://plain/sub")?.listing ?? null).toBeNull();
    });

    it("父目录的列出在途时子目录改名：旧列出不把改写后的展开当成不在，改名后的分支保持展开", async () => {
        const w = await world();
        const {controller} = w;
        controller.click("project://plain/sub", {toggle: false, range: false}, "twisty");
        await until(w, "sub 列出", () => row(controller, "project://plain/sub/x.md") !== undefined);
        const stale = w.tap.hold((request) => request.method === "list" && (request.input as {path: string}).path === "plain");
        controller.model.refresh();
        await stale.arrived;
        expect((await files(w.scene.window).rename("project://plain/sub", "sub2")).ok).toBe(true);
        await until(w, "展开改写到新地址", () => controller.model.expanded.value.has("project://plain/sub2"));
        stale.release();
        await until(w, "改名后的分支列出", () => row(controller, "project://plain/sub2/x.md") !== undefined);
        expect(controller.model.expanded.value.has("project://plain/sub2")).toBe(true);
    });

    it("焦点行被外部删除：焦点回到最近的存活祖先", async () => {
        const w = await world();
        const {controller} = w;
        controller.click("project://plain/sub", {toggle: false, range: false}, "twisty");
        await until(w, "sub 列出", () => row(controller, "project://plain/sub/x.md") !== undefined);
        select(controller, "project://plain/sub/x.md");
        await rm(at(w.scene, "plain/sub/x.md"));
        await until(w, "行消失", () => row(controller, "project://plain/sub/x.md") === undefined);
        await until(w, "焦点回到父目录", () => controller.selection.value.focus === "project://plain/sub");
        expect(controller.selection.value.selected).toEqual([]);
    });

    it("等令牌的改名、剪切迟到：不顶掉用户随后开始的新建输入，也不顶掉更新的剪贴板", async () => {
        const w = await world();
        const {controller} = w;
        const renameToken = w.tap.hold((request) => request.method === "identify");
        select(controller, "project://plain/a.md");
        const renaming = controller.rename();
        await renameToken.arrived;
        select(controller, "project://dest");
        controller.create("file");
        controller.editName("typed-new.md");
        renameToken.release();
        await renaming;
        expect(controller.editing.value).toMatchObject({mode: "create", name: "typed-new.md", creating: {parent: "project://dest"}});
        controller.cancelEdit();

        const cutToken = w.tap.hold((request) => request.method === "identify");
        select(controller, "project://plain/a.md");
        const cutting = controller.cut();
        await cutToken.arrived;
        select(controller, "project://dest/a.md");
        await controller.copy();
        cutToken.release();
        await cutting;
        expect(controller.clipboard.value).toMatchObject({mode: "copy", items: [{address: "project://dest/a.md"}]});
    });

    it("新建后用户已经选了别的行：新项的列出迟到也不抢走选择", async () => {
        const w = await world();
        const {controller} = w;
        select(controller, "project://plain/a.md");
        controller.create("file");
        controller.editName("new.md");
        const relisting = w.tap.hold((request) => request.method === "list" && (request.input as {path: string}).path === "plain");
        await controller.commitEdit();
        await relisting.arrived;
        select(controller, "project://dest/a.md");
        relisting.release();
        await until(w, "新项出现", () => row(controller, "project://plain/new.md") !== undefined);
        expect(controller.selection.value).toMatchObject({selected: ["project://dest/a.md"], focus: "project://dest/a.md"});
    });
});
