/**
 * 窗口里的撤回（docs/specs/workspace/history.md 输出 14、15）：真实内核实例的 Files 场地，项目实例装 `nbook.history` 的项目
 * 入口（真实账本），窗口装它的浏览器入口与编辑器的真实文档模型（经一个测试插件提供文档协调服务）。AI 的一轮改动由项目实例
 * 里的测试插件经写入接口以一个分组写入；撤回经窗口的 `historyRevertKey`。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import type {RemoteClient} from "@notnotype/nb-runtime/remote";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {definitionAt} from "nbook/manifest";
import {documentCoordinatorKey} from "nbook/plugins/editor/shared/contracts";
import type {DocumentCoordinator} from "nbook/plugins/editor/shared/contracts";
import {createDocumentStore} from "nbook/plugins/editor/web/documents/store";
import type {DocumentStore, TextDocument} from "nbook/plugins/editor/web/documents/store";
import {BATCH_DELAY_MS} from "nbook/plugins/files/backend/changes";
import {filesKey, workspaceFilesKey} from "nbook/plugins/files/shared/contracts";
import type {WorkspaceFiles} from "nbook/plugins/files/shared/contracts";
import {filesScene} from "nbook/plugins/files/testing/scene";
import type {Scene} from "nbook/plugins/files/testing/scene";

import {historyProjectPlugin} from "./backend/plugin";
import {descriptor} from "./plugin";
import {historyProjectContract, historyRevertKey} from "./shared/contracts";
import type {FileVersion, HistoryRevert, VersionRef} from "./shared/contracts";
import {historyBrowserPlugin} from "./web/plugin";

let tmp = "";
let counter = 0;
const closers: Array<() => Promise<void>> = [];

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-history", "window");
});
afterEach(async () => {
    for (const close of closers.splice(0).reverse()) await close();
});
afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const original = "第一段\n第二段\n第三段\n第四段\n第五段\n";
const aiText = original.replace("第二段", "第二段，AI 改");

interface World {
    readonly scene: Scene;
    readonly store: DocumentStore;
    readonly revert: HistoryRevert;
    /** 列版本、读一版（`null` 是现在）；读不到交回失败码。 */
    versions(path: string): Promise<readonly FileVersion[]>;
    version(path: string, ref: VersionRef | null): Promise<string>;
    /** 窗口交给撤回服务的协调服务：真实文档模型的那份，测试可以在它外面插一步。 */
    readonly coordinator: {inner: DocumentCoordinator; around: ((inner: DocumentCoordinator) => DocumentCoordinator) | null};
    readonly writer: WorkspaceFiles;
}

/**
 * `layout` 是项目目录里的文件；窗口的协调服务是转发给真实文档模型的薄层，`around` 设了时换成它包出来的那份（用来在保存
 * 之后插入输入）。
 */
async function world(layout: Record<string, string>): Promise<World> {
    counter += 1;
    const held: {store: DocumentStore | null; revert: HistoryRevert | null; writer: WorkspaceFiles | null; client: RemoteClient<typeof historyProjectContract> | null} = {store: null, revert: null, writer: null, client: null};
    const coordinator: World["coordinator"] = {inner: null as unknown as DocumentCoordinator, around: null};
    const through = (): DocumentCoordinator => (coordinator.around === null ? coordinator.inner : coordinator.around(coordinator.inner));
    const forwarding: DocumentCoordinator = {
        affected: (addresses) => through().affected(addresses),
        begin: (addresses) => through().begin(addresses),
        save: (addresses) => through().save(addresses),
        translate: (address, token) => through().translate(address, token),
        close: (addresses) => through().close(addresses),
    };
    // 服务只能由键的归属插件提供：测试插件以 `nbook.editor` 的身份出现。
    const documents: PluginDefinition = {id: "nbook.editor", entries: [defineEntry({
        id: "browser", location: "browser", activationEvents: ["onStartup"], dependencies: [{key: filesKey}], provides: [documentCoordinatorKey],
        activate: (context) => {
            const store = createDocumentStore({files: context.services.require(filesKey), workspaceKey: "p1", generation: 1, report: (error) => {
                throw error;
            }});
            held.store = store;
            coordinator.inner = store.coordinator;
            return {services: [provideService(documentCoordinatorKey, forwarding)]};
        },
    })]};
    const caller: PluginDefinition = {id: "x.caller", entries: [defineEntry({
        id: "browser", location: "browser", activationEvents: ["onStartup"], dependencies: [{key: historyRevertKey}], remoteDelegates: [historyProjectContract],
        activate: (context) => {
            held.client = context.remote.use(historyProjectContract);
            held.revert = context.services.require(historyRevertKey);
            return {};
        },
    })]};
    const writer: PluginDefinition = {id: "x.writer", entries: [defineEntry({
        id: "project", location: "project", activationEvents: ["onStartup"], dependencies: [{key: workspaceFilesKey}],
        activate: (context) => {
            held.writer = context.services.require(workspaceFilesKey);
            return {};
        },
    })]};
    const scene = await filesScene(join(tmp, `case-${String(counter)}`), {project: layout}, {
        projectPlugins: [definitionAt("project", descriptor, historyProjectPlugin), writer],
        windowPlugins: [documents, definitionAt("browser", descriptor, historyBrowserPlugin), caller],
    });
    closers.push(async () => {
        held.store?.dispose();
        await scene.world.close();
        await rm(scene.root, {recursive: true, force: true});
    });
    if (held.store === null || held.revert === null || held.writer === null || held.client === null) throw new Error("测试插件没有激活");
    const {client} = held;
    return {
        scene, store: held.store, revert: held.revert, coordinator, writer: held.writer,
        versions: async (path) => {
            const found = await client.versions({path});
            if (!found.ok) throw new Error(`versions 失败：${found.code}`);
            return found.value.versions;
        },
        version: async (path, ref) => {
            const found = await client.version({path, ref});
            return found.ok ? found.value.text : found.code;
        },
    };
}

/** 等可观察的条件，期间推进场地的时钟（变化事件按批延迟交付）。 */
async function until(at: World, description: string, check: () => boolean): Promise<void> {
    await waitUntil(description, () => {
        at.scene.world.clock.advance(BATCH_DELAY_MS);
        return check();
    });
}

async function opened(at: World, path: string): Promise<TextDocument> {
    const document = at.store.acquire(`project://${path}`).document;
    await until(at, `${path} 读到`, () => document.status.value === "ready");
    return document;
}

/** AI 的一轮改动：一个分组里改写这些文件，交回分组 id。 */
async function aiTurn(at: World, edits: Record<string, string>): Promise<string> {
    return at.writer.group({title: "AI 改稿"}, async (g, info) => {
        for (const [path, text] of Object.entries(edits)) {
            const read = await g.read(`project://${path}`);
            expect(await g.write(`project://${path}`, text, {expect: read.ok ? read.value.baseline : "absent"})).toMatchObject({ok: true});
        }
        return info.id;
    });
}

const disk = (at: World, path: string): Promise<string> => readFile(join(at.scene.project, path), "utf8");

/** 作者在编辑器里打字：以视图输入交给文档模型（不保存）。 */
function type(at: World, document: TextDocument, text: string): void {
    expect(at.store.commit(document, "view", document.revision.value, text)).toMatchObject({status: "accepted"});
}

describe("窗口里的撤回", () => {
    it("输出 14、15：开着、有没保存的输入（不在 AI 改的段）：先保存再撤回，编辑器里是撤回后的正文、输入还在且已保存", async () => {
        const at = await world({"章.md": original});
        const group = await aiTurn(at, {"章.md": aiText});
        const document = await opened(at, "章.md");
        expect(document.text.value).toBe(aiText);
        type(at, document, aiText.replace("第五段", "第五段，作者"));

        expect(await at.revert.revert({groups: [group]})).toMatchObject({status: "reverted", files: [{path: "章.md", result: "reverted"}]});
        const expected = original.replace("第五段", "第五段，作者");
        expect(await disk(at, "章.md")).toBe(expected);
        await until(at, "编辑器显示撤回后的正文", () => document.text.value === expected);
        expect(document.dirty.value).toBe(false);
        // 撤回结束放开了租约：之后的输入照常保存。
        type(at, document, `${expected}第六段\n`);
        expect(await at.store.save(document)).toEqual({ok: true});
        expect(await disk(at, "章.md")).toBe(`${expected}第六段\n`);
    });

    it("输出 15：开着、没有未保存修改的文档显示撤回后的正文；没开着的文件照常撤回", async () => {
        const at = await world({"甲.md": original, "乙.md": original});
        const group = await aiTurn(at, {"甲.md": aiText, "乙.md": original.replace("第四段", "第四段，AI 改")});
        const document = await opened(at, "甲.md");

        expect(await at.revert.revert({groups: [group]})).toMatchObject({status: "reverted"});
        await until(at, "编辑器显示撤回后的正文", () => document.text.value === original);
        expect(document.dirty.value).toBe(false);
        expect(await disk(at, "乙.md")).toBe(original);
        expect(await at.revert.revert({groups: [group]})).toEqual({status: "nothing", files: []});
    });

    it("输出 14：保存之后、取租约之前又有输入：放开重来，两次输入都保存、撤回照常", async () => {
        const at = await world({"章.md": original});
        const group = await aiTurn(at, {"章.md": aiText});
        const document = await opened(at, "章.md");
        type(at, document, aiText.replace("第五段", "第五段，作者"));
        let typed = false;
        at.coordinator.around = (inner) => ({...inner, save: async (addresses) => {
            const saved = await inner.save(addresses);
            if (!typed) {
                typed = true;
                type(at, document, document.text.value.replace("第四段", "第四段，又打"));
            }
            return saved;
        }});

        expect(await at.revert.revert({groups: [group]})).toMatchObject({status: "reverted"});
        expect(typed).toBe(true);
        const expected = original.replace("第四段", "第四段，又打").replace("第五段", "第五段，作者");
        expect(await disk(at, "章.md")).toBe(expected);
        await until(at, "编辑器显示撤回后的正文", () => document.text.value === expected);
    });

    it("输出 14：文档与磁盘冲突：交回 documents-blocked，一个文件都不写", async () => {
        const at = await world({"甲.md": original, "乙.md": original});
        const group = await aiTurn(at, {"甲.md": aiText, "乙.md": aiText});
        const document = await opened(at, "甲.md");
        type(at, document, aiText.replace("第五段", "第五段，作者"));
        const outside = aiText.replace("第一段", "第一段，外部");
        await writeFile(join(at.scene.project, "甲.md"), outside);
        await until(at, "磁盘已变化", () => document.diskChanged.value);

        expect(await at.revert.revert({groups: [group]})).toEqual({status: "documents-blocked", documents: ["project://甲.md"]});
        expect(await disk(at, "甲.md")).toBe(outside);
        expect(await disk(at, "乙.md")).toBe(aiText);
        expect(document.text.value).toBe(aiText.replace("第五段", "第五段，作者"));
    });

    it("输出 23、场景 10：同段后续手改缺省整批 blocked，开启 skipConflicts 时跳过冲突章并部分撤回其余无冲突章", async () => {
        const at = await world({"甲.md": original, "乙.md": original, "丙.md": original});
        const group = await aiTurn(at, {
            "甲.md": aiText,
            "乙.md": aiText,
            "丙.md": original.replace("第四段", "第四段，AI 改"),
        });
        // 甲在远隔的第五段新写，乙在同一行（第二段）追加手改。
        const distantEdited = aiText.replace("第五段", "第五段，作者远隔新写");
        const conflictEdited = aiText.replace("第二段，AI 改", "第二段，AI 改后作者同段再改");
        await writeFile(join(at.scene.project, "甲.md"), distantEdited);
        await writeFile(join(at.scene.project, "乙.md"), conflictEdited);

        expect(await at.revert.revert({groups: [group]})).toEqual({
            status: "blocked",
            files: [{path: "乙.md", result: "conflict"}],
        });
        expect(await disk(at, "甲.md")).toBe(distantEdited);
        expect(await disk(at, "丙.md")).toBe(original.replace("第四段", "第四段，AI 改"));

        const partial = await at.revert.revert({groups: [group]}, {skipConflicts: true});
        expect(partial).toMatchObject({
            status: "partial",
            files: [
                {path: "甲.md", result: "reverted"},
                {path: "乙.md", result: "conflict"},
                {path: "丙.md", result: "reverted"},
            ],
        });
        expect(await disk(at, "甲.md")).toBe(original.replace("第五段", "第五段，作者远隔新写"));
        expect(await disk(at, "乙.md")).toBe(conflictEdited);
        expect(await disk(at, "丙.md")).toBe(original);
    });

    it("输出 23、场景 10：超过 1000 个文件的同一分组按 groups 一次撤回成功", async () => {
        const total = 1050;
        const initialLayout: Record<string, string> = {};
        const edits: Record<string, string> = {};
        for (let i = 1; i <= total; i += 1) {
            const path = `chapters/${String(i).padStart(5, "0")}.md`;
            initialLayout[path] = "原句\n";
            edits[path] = "改后\n";
        }
        const at = await world(initialLayout);
        const group = await aiTurn(at, edits);
        const outcome = await at.revert.revert({groups: [group]});
        expect(outcome.status).toBe("reverted");
        if (outcome.status !== "reverted") throw new Error("应当整组撤回");
        expect(outcome.files).toHaveLength(total);
        expect(await disk(at, "chapters/00001.md")).toBe("原句\n");
        expect(await disk(at, "chapters/01050.md")).toBe("原句\n");
    }, 30_000);
});

describe("版本历史", () => {
    /** 作者打字并保存一次。 */
    async function saved(at: World, document: TextDocument, text: string): Promise<void> {
        type(at, document, text);
        expect(await at.store.save(document)).toEqual({ok: true});
    }

    it("输出 17、18：最初的样子与每次改动都在、新的在前；连着的几次保存并成一版；能读出每一版与现在的全文", async () => {
        const at = await world({"章.md": original});
        const document = await opened(at, "章.md");
        await saved(at, document, original.replace("第一段", "第一段，草"));
        const mine = original.replace("第一段", "第一段，定");
        await saved(at, document, mine);
        const theirs = mine.replace("第二段", "第二段，AI 改");
        await aiTurn(at, {"章.md": theirs});

        const versions = await at.versions("章.md");
        expect(versions.map((version) => [version.ref.side, version.source.kind === "user", version.current])).toEqual([["after", false, true], ["after", true, false], ["before", false, false]]);
        expect(await Promise.all(versions.map((version) => at.version("章.md", version.ref)))).toEqual([theirs, mine, original]);
        expect(await at.version("章.md", null)).toBe(theirs);
        // 三个字一段、五段。
        expect(versions[2]!.words).toBe(15);
    });

    it("输出 19：条目是别的文件的：不给读、不给写", async () => {
        const at = await world({"章.md": original, "秘.md": "别的内容\n"});
        await aiTurn(at, {"章.md": aiText});
        await aiTurn(at, {"秘.md": "改过的内容\n"});
        const [other] = await at.versions("秘.md");
        expect(await at.version("章.md", other!.ref)).toBe("not-found");
        expect(await at.revert.restore("project://章.md", other!.ref)).toEqual({status: "failed", code: "not-found"});
        expect(await disk(at, "章.md")).toBe(aiText);
    });

    it("输出 20、21：恢复旧的一版：没保存的字先成一版再整份换掉，编辑器跟着变；再恢复回来一个字不少", async () => {
        const at = await world({"章.md": original});
        await aiTurn(at, {"章.md": aiText});
        const document = await opened(at, "章.md");
        const unsaved = aiText.replace("第五段", "第五段，作者还没保存");
        type(at, document, unsaved);
        const first = (await at.versions("章.md")).at(-1)!;

        expect(await at.revert.restore("project://章.md", first.ref)).toEqual({status: "restored"});
        expect(await disk(at, "章.md")).toBe(original);
        // 内容与最初那版相同，只有最新的一版算“现在”；最初那版照样有字数。
        const all = await at.versions("章.md");
        expect(all.map((version) => version.current)).toEqual(all.map((_, index) => index === 0));
        expect(all.at(-1)!.words).toBe(15);
        await until(at, "编辑器显示恢复后的正文", () => document.text.value === original);
        expect(document.dirty.value).toBe(false);

        const [restored, before] = await at.versions("章.md");
        expect(restored).toMatchObject({source: {kind: "user", restore: true}, current: true});
        expect(await at.version("章.md", before!.ref)).toBe(unsaved);
        expect(await at.revert.restore("project://章.md", before!.ref)).toEqual({status: "restored"});
        expect(await disk(at, "章.md")).toBe(unsaved);
        expect(await at.revert.restore("project://章.md", before!.ref)).toEqual({status: "unchanged"});
    });

    it("输出 20：文档与磁盘冲突时不恢复，磁盘与编辑器都不动", async () => {
        const at = await world({"章.md": original});
        await aiTurn(at, {"章.md": aiText});
        const document = await opened(at, "章.md");
        const typed = aiText.replace("第五段", "第五段，作者");
        type(at, document, typed);
        const outside = aiText.replace("第一段", "第一段，外部");
        await writeFile(join(at.scene.project, "章.md"), outside);
        await until(at, "磁盘已变化", () => document.diskChanged.value);
        const first = (await at.versions("章.md")).at(-1)!;
        expect(await at.revert.restore("project://章.md", first.ref)).toEqual({status: "documents-blocked", documents: ["project://章.md"]});
        expect(await disk(at, "章.md")).toBe(outside);
        expect(document.text.value).toBe(typed);
    });
});
