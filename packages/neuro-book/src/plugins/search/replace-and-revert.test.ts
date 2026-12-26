/**
 * 28 章替换与撤回故障矩阵、世界讲述（`quote + nth`）错绑预检与账本核账测试（docs/specs/search/search.md 输出 14–18，验收 4）。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {definitionAt} from "nbook/manifest";
import {canonProjectPlugin} from "nbook/plugins/canon/backend/plugin";
import {descriptor as canonDescriptor} from "nbook/plugins/canon/plugin";
import {canonClientKey} from "nbook/plugins/canon/shared/contracts";
import type {CanonClient} from "nbook/plugins/canon/shared/contracts";
import {canonBrowserPlugin} from "nbook/plugins/canon/web/plugin";
import {commandsPlugin} from "nbook/plugins/commands/shared/plugin";
import {documentCoordinatorKey} from "nbook/plugins/editor/shared/contracts";
import {createDocumentStore} from "nbook/plugins/editor/web/documents/store";
import type {DocumentStore} from "nbook/plugins/editor/web/documents/store";
import {BATCH_DELAY_MS} from "nbook/plugins/files/backend/changes";
import {filesKey, workspaceFilesKey} from "nbook/plugins/files/shared/contracts";
import type {WorkspaceFiles} from "nbook/plugins/files/shared/contracts";
import {filesScene} from "nbook/plugins/files/testing/scene";
import type {Layout, Scene} from "nbook/plugins/files/testing/scene";
import {historyProjectPlugin} from "nbook/plugins/history/backend/plugin";
import {descriptor as historyDescriptor} from "nbook/plugins/history/plugin";
import type {HistoryInspection} from "nbook/plugins/history/shared/contracts";
import {historyBrowserPlugin} from "nbook/plugins/history/web/plugin";
import {drafts} from "nbook/plugins/plot/testing/world";
import {statePlugin} from "nbook/plugins/state/shared/plugin";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";
import {descriptor as storageDescriptor} from "nbook/plugins/storage/plugin";
import {storageBrowserPlugin} from "nbook/plugins/storage/web/plugin";

import {ProjectChaptersSearchIndex} from "./backend/chapters-index";
import {searchProjectPlugin} from "./backend/plugin";
import {ProjectReplaceEngine} from "./backend/replace-engine";
import {descriptor as searchDescriptor} from "./plugin";
import {searchClientKey} from "./shared/contracts";
import type {SearchClient} from "./shared/contracts";
import {searchBrowserPlugin} from "./web/plugin";

let tmp = "";
let seq = 0;
const closers: Array<() => Promise<void>> = [];

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-search", "replace-matrix");
});
afterEach(async () => {
    for (const close of closers.splice(0).reverse()) await close();
});
afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

interface ReplaceWorld {
    readonly scene: Scene;
    readonly store: DocumentStore;
    readonly search: SearchClient;
    readonly canon: CanonClient;
    readonly projectFiles: WorkspaceFiles;
    disk(relPath: string): Promise<string>;
}

async function createReplaceWorld(layout: Layout): Promise<ReplaceWorld> {
    seq += 1;
    const held: {
        store: DocumentStore | null;
        search: SearchClient | null;
        canon: CanonClient | null;
        projectFiles: WorkspaceFiles | null;
    } = {store: null, search: null, canon: null, projectFiles: null};

    const editorDocsPlugin: PluginDefinition = {
        id: "nbook.editor",
        entries: [defineEntry({
            id: "browser",
            location: "browser",
            activationEvents: ["onStartup"],
            dependencies: [{key: filesKey}],
            provides: [documentCoordinatorKey],
            activate: (context) => {
                const store = createDocumentStore({
                    files: context.services.require(filesKey),
                    workspaceKey: "P",
                    generation: 1,
                    report: (err) => {
                        throw err;
                    },
                });
                held.store = store;
                return {services: [provideService(documentCoordinatorKey, store.coordinator)]};
            },
        })],
    };

    const projectProbe: PluginDefinition = {
        id: "x.replace-project-probe",
        entries: [defineEntry({
            id: "project",
            location: "project",
            activationEvents: ["onStartup"],
            dependencies: [{key: workspaceFilesKey}],
            activate: (context) => {
                held.projectFiles = context.services.require(workspaceFilesKey);
                return {};
            },
        })],
    };

    const browserProbe: PluginDefinition = {
        id: "x.replace-browser-probe",
        entries: [defineEntry({
            id: "browser",
            location: "browser",
            activationEvents: ["onStartup"],
            dependencies: [{key: searchClientKey}, {key: canonClientKey}],
            activate: (context) => {
                held.search = context.services.require(searchClientKey);
                held.canon = context.services.require(canonClientKey);
                return {};
            },
        })],
    };

    const scene = await filesScene(
        join(tmp, `matrix-${String(seq)}`),
        {project: layout},
        {
            projectPlugins: [
                definitionAt("project", storageDescriptor, storageBackendPlugin),
                definitionAt("project", historyDescriptor, historyProjectPlugin),
                definitionAt("project", canonDescriptor, canonProjectPlugin),
                definitionAt("project", searchDescriptor, searchProjectPlugin),
                projectProbe,
            ],
            windowPlugins: [
                definitionAt("browser", {id: "nbook.state", version: "0.0.0", locations: ["browser"]}, statePlugin),
                definitionAt("browser", {id: "nbook.commands", version: "0.0.0", locations: ["browser"]}, commandsPlugin),
                definitionAt("browser", storageDescriptor, storageBrowserPlugin),
                editorDocsPlugin,
                definitionAt("browser", historyDescriptor, historyBrowserPlugin),
                definitionAt("browser", canonDescriptor, canonBrowserPlugin),
                definitionAt("browser", searchDescriptor, searchBrowserPlugin),
                browserProbe,
            ],
        },
    );

    closers.push(async () => {
        held.store?.dispose();
        await scene.world.close();
        await rm(scene.root, {recursive: true, force: true});
    });

    if (held.store === null || held.search === null || held.canon === null || held.projectFiles === null) {
        throw new Error("Replace test world failed to activate");
    }

    await waitUntil("canon ready", async () => {
        const st = await held.canon!.call("status", {});
        return st.ok && st.value.state === "writable";
    });

    return {
        scene,
        store: held.store,
        search: held.search,
        canon: held.canon,
        projectFiles: held.projectFiles,
        disk: (relPath) => readFile(join(scene.project, relPath), "utf8"),
    };
}

function build30ChaptersLayout(): {readonly layout: Record<string, string>; readonly pathsById: ReadonlyMap<string, string>} {
    const chapterTags: string[] = [];
    const layout: Record<string, string> = {};
    const pathsById = new Map<string, string>();
    for (let i = 1; i <= 30; i += 1) {
        const id = String(i);
        const padded = id.padStart(5, "0");
        const rel = `manuscripts.binder/${padded}-第${id}章.md`;
        pathsById.set(id, rel);
        chapterTags.push(`  <chapter id="${id}"/>`);
        if (i === 1) {
            // 第 1 章：含 UTF-8 BOM、CRLF 换行、同段 3 处“林白”以及跨粗体的 `**林**白`（不可替换）。
            layout[rel] = [
                "\uFEFF第一段：林白望向远方，林白握紧长剑，林白轻声叹息。",
                "第二段：跨格式的**林**白保持原样。",
                "第三段：山风呼啸。",
                "第四段：炉火微明。",
                "第五段：夜色深沉。",
                "",
            ].join("\r\n");
        } else {
            layout[rel] = [
                `第一段：第${id}章的林白踏雪而行。`,
                "第二段：过渡叙述。",
                "第三段：中段留白。",
                "第四段：远山如黛。",
                "第五段：章末收束。",
                "",
            ].join("\n");
        }
    }
    layout["manuscripts.binder/binder.xml"] = `<binder>\n${chapterTags.join("\n")}\n</binder>\n`;
    layout["notes/草稿.md"] = "未编排草稿里的林白不应被批量替换。\n";
    return {layout, pathsById};
}

describe("Spec search.book 输出 14–18 与验收 4：28 章安全替换故障矩阵、讲述错绑预检与分组/部分撤回", () => {
    it("验收 4(a)+(d)：30 章豁免 2 章、同段多处豁免中间 1 处、含原词替换（林白 → 林白先生）与字面 $100/$1 防展开、保留 BOM/CRLF，以及替换后远隔行三方合并与 skipConflicts 部分撤回", async () => {
        const {layout, pathsById} = build30ChaptersLayout();
        const world = await createReplaceWorld(layout);

        // 打开第 3 章并留有未保存修改：验证三遍收敛先保存再替换，且编辑器同步收到替换后的新正文。
        const path3 = pathsById.get("3")!;
        const doc3 = world.store.acquire(`project://${path3}`).document;
        await waitUntil("doc3 ready", () => {
            world.scene.world.clock.advance(BATCH_DELAY_MS);
            return doc3.status.value === "ready";
        });
        expect(
            world.store.commit(doc3, "view", doc3.revision.value, doc3.text.value.replace("第五段：章末收束。", "第五段：开窗未存的字。")),
        ).toMatchObject({status: "accepted"});

        // 1. 先验证字面模式下 `$100 & $1 & $&` 绝不展开捕获组：仅对第 30 章单独预演并验证预览。
        const dollarPrep = await world.search.prepareReplace({
            query: "林白",
            replacement: "林白($100&$1&$&)",
            excludedChapterIds: Array.from({length: 29}, (_, idx) => String(idx + 1)),
        });
        expect(dollarPrep.ok).toBe(true);
        if (dollarPrep.ok) {
            expect(dollarPrep.value.chapters[0]!.edits[0]!.afterText).toBe("林白($100&$1&$&)");
        }

        // 2. 正式预演 30 章“林白 → 林白先生”，豁免第 29、30 两章（剩 28 章）。
        const prep = await world.search.prepareReplace({
            query: "林白",
            replacement: "林白先生",
            excludedChapterIds: ["29", "30"],
        });
        expect(prep.ok).toBe(true);
        if (!prep.ok) return;

        expect(prep.value.totalChapters).toBe(28);
        // 第 1 章有 3 处可替换“林白”+ 1 处跨粗体不可替换 `**林**白`；其余 27 章各 1 处 = 30 处可替换。
        expect(prep.value.totalEdits).toBe(30);
        expect(prep.value.skippedNonReplaceable).toBe(1);

        // 在第 1 章同段的 3 处命中里额外豁免中间第 2 处！
        const ch1MiddleHitId = prep.value.chapters[0]!.edits[1]!.hitId;

        const exec = await world.search.executeReplace({
            planId: prep.value.planId,
            requestId: "req-28-chapters-1",
            excludedHitIds: [ch1MiddleHitId],
        });
        expect(exec.ok).toBe(true);
        if (!exec.ok) return;

        expect(exec.value.status).toBe("completed");
        expect(exec.value.writtenChapters).toBe(28);
        expect(exec.value.totalReplacements).toBe(29);
        expect(exec.value.revertibility).toBe("full");
        expect(exec.value.historyGroupId).not.toBeNull();

        // 重复同一 requestId 幂等返回同一份收据，不重复改写（不会变成“林白先生先生”）。
        const idempotent = await world.search.executeReplace({
            planId: prep.value.planId,
            requestId: "req-28-chapters-1",
            excludedHitIds: [ch1MiddleHitId],
        });
        expect(idempotent).toEqual(exec);
        expect(await world.search.replaceOutcome("req-28-chapters-1")).toEqual({ok: true, value: exec.value});

        // 核对第 1 章：保留 UTF-8 BOM 与 CRLF，第 1、3 处改为“林白先生”，中间第 2 处豁免仍为“林白”，跨粗体 `**林**白` 完好！
        const ch1After = await world.disk(pathsById.get("1")!);
        expect(ch1After.startsWith("\uFEFF")).toBe(true);
        expect(ch1After.includes("\r\n")).toBe(true);
        expect(ch1After).toContain("第一段：林白先生望向远方，林白握紧长剑，林白先生轻声叹息。\r\n");
        expect(ch1After).toContain("第二段：跨格式的**林**白保持原样。\r\n");

        // 核对打开的第 3 章：开窗未保存的第五段 + 第一段“林白先生”同时在磁盘与编辑器中生效。
        const ch3Expected = [
            "第一段：第3章的林白先生踏雪而行。",
            "第二段：过渡叙述。",
            "第三段：中段留白。",
            "第四段：远山如黛。",
            "第五段：开窗未存的字。",
            "",
        ].join("\n");
        expect(await world.disk(path3)).toBe(ch3Expected);
        await waitUntil("doc3 updated after batch replace", () => {
            world.scene.world.clock.advance(BATCH_DELAY_MS);
            return doc3.text.value === ch3Expected;
        });

        // 核对豁免的第 29、30 章与未编排草稿分毫无动。
        expect(await world.disk(pathsById.get("29")!)).toBe(layout[pathsById.get("29")!]!);
        expect(await world.disk(pathsById.get("30")!)).toBe(layout[pathsById.get("30")!]!);
        expect(await world.disk("notes/草稿.md")).toBe("未编排草稿里的林白不应被批量替换。\n");

        // 3. 替换落盘后：作者在第 1 章远隔的第五段新写内容，在第 2 章被替换的同一行（第一段）追加手改。
        const path1 = pathsById.get("1")!;
        const path2 = pathsById.get("2")!;
        const ch1DistantEdit = ch1After.replace("第五段：夜色深沉。", "第五段：夜色深沉，作者远隔补写。");
        const ch2ConflictEdit = (await world.disk(path2)).replace("林白先生踏雪而行。", "林白先生踏雪而行，作者同段手改。");
        await writeFile(join(world.scene.project, path1), ch1DistantEdit);
        await writeFile(join(world.scene.project, path2), ch2ConflictEdit);

        const groupId = exec.value.historyGroupId!;
        // 默认撤回：因第 2 章同段冲突整批 blocked，零写入。
        const blockedRevert = await world.search.revertReplaceGroup(groupId);
        expect(blockedRevert).toEqual({
            status: "blocked",
            files: [{path: path2, result: "conflict"}],
        });
        expect(await world.disk(path1)).toBe(ch1DistantEdit);

        // 开启 skipConflicts: true 撤回：跳过冲突的第 2 章，将其余 27 章全部撤回，且第 1 章远隔行新写文字完好保留！
        const partialRevert = await world.search.revertReplaceGroup(groupId, {skipConflicts: true});
        expect(partialRevert.status).toBe("partial");
        if (partialRevert.status !== "partial") return;
        expect(partialRevert.files).toHaveLength(28);
        expect(partialRevert.files.find((f) => f.path === path2)).toEqual({path: path2, result: "conflict"});
        expect(partialRevert.files.filter((f) => f.result === "reverted")).toHaveLength(27);

        expect(await world.disk(path1)).toBe(
            layout[path1]!.replace("第五段：夜色深沉。", "第五段：夜色深沉，作者远隔补写。"),
        );
        expect(await world.disk(path2)).toBe(ch2ConflictEdit);
        expect(await world.disk(pathsById.get("28")!)).toBe(layout[pathsById.get("28")!]!);
    });

    it("验收 4(b)：第 13 章预检期冲突零文件写入；逐章提交中途第 13 章并发冲突立即停发（12 已写、1 冲突、15 跳过）；账本不可用与漏记核账如实降级", async () => {
        const {layout, pathsById} = build30ChaptersLayout();
        const world = await createReplaceWorld(layout);

        // A. 预检期第 13 章已被外部修改 → preflight-conflict，零文件写入！
        const prep1 = await world.search.prepareReplace({
            query: "林白",
            replacement: "林白先生",
            excludedChapterIds: ["29", "30"],
        });
        if (!prep1.ok) throw new Error(prep1.detail);

        const path13 = pathsById.get("13")!;
        const externalCh13 = "第一段：外部工具抢先改写了第13章。\n";
        await writeFile(join(world.scene.project, path13), externalCh13);

        const preflightFail = await world.search.executeReplace({
            planId: prep1.value.planId,
            requestId: "req-preflight-conflict",
        });
        expect(preflightFail).toMatchObject({
            ok: false,
            code: "preflight-conflict",
            conflictChapters: [{chapterId: "13", path: path13, reason: "baseline-changed"}],
        });
        // 第 1 章和第 12 章一个字节都没被改写！
        expect(await world.disk(pathsById.get("1")!)).toBe(layout[pathsById.get("1")!]!);
        expect(await world.disk(pathsById.get("12")!)).toBe(layout[pathsById.get("12")!]!);

        // 还原第 13 章，构造写入边界故障：预检全部通过后，在写到第 13 章那一刻之前外部并发改写第 13 章，同时模拟第 12 章漏记账本！
        await writeFile(join(world.scene.project, path13), layout[path13]!);
        const index = new ProjectChaptersSearchIndex({
            projectRoot: world.scene.project,
            files: world.projectFiles,
        });

        let injectedMidBatchConflict = false;
        const wrappedFiles: WorkspaceFiles = {
            ...world.projectFiles,
            group: (meta, fn) =>
                world.projectFiles.group(meta, (scoped, grp) => {
                    const wrappedScoped: WorkspaceFiles = {
                        ...scoped,
                        write: async (address, content, opts) => {
                            if (!injectedMidBatchConflict && address === `project://${path13}`) {
                                injectedMidBatchConflict = true;
                                await writeFile(join(world.scene.project, path13), "第一段：提交中途外部并发抢写第13章。\n");
                            }
                            return scoped.write(address, content, opts);
                        },
                    };
                    return fn(wrappedScoped, grp);
                }),
        };

        const recordedSet = new Set<string>();
        let historyAvailable = false;
        const fakeHistoryInspection: HistoryInspection = {
            available: () => historyAvailable,
            recordedPathsInGroup: async () => recordedSet,
        };

        const directEngine = new ProjectReplaceEngine({
            index,
            files: wrappedFiles,
            history: () => fakeHistoryInspection,
        });

        const prep2 = await directEngine.prepareReplace("c1", {
            query: "林白",
            replacement: "林白先生",
            excludedChapterIds: ["29", "30"],
        });
        if (!prep2.ok) throw new Error(prep2.detail);

        // B. 账本未接管（available === false）时 fail-closed 返回 history-unavailable，零文件写入！
        const noHistory = await directEngine.executeReplace("c1", {
            planId: prep2.value.planId,
            requestId: "req-no-history",
        });
        expect(noHistory).toMatchObject({ok: false, code: "history-unavailable"});
        expect(await world.disk(pathsById.get("1")!)).toBe(layout[pathsById.get("1")!]!);

        // C. 打开账本，模拟前 11 章记账、第 12 章漏记账本，且第 13 章在提交途中发生并发冲突！
        historyAvailable = true;
        for (let i = 1; i <= 11; i += 1) {
            recordedSet.add(pathsById.get(String(i))!);
        }

        const midConflict = await directEngine.executeReplace("c1", {
            planId: prep2.value.planId,
            requestId: "req-mid-batch-13",
        });
        expect(midConflict.ok).toBe(true);
        if (!midConflict.ok) return;

        expect(midConflict.value.status).toBe("partial");
        expect(midConflict.value.writtenChapters).toBe(12);
        // 12 章写盘成功但第 12 章不在 recordedSet 中 → revertibility 精确降级为 partial！
        expect(midConflict.value.revertibility).toBe("partial");
        expect(midConflict.value.chapters.filter((c) => c.status === "written")).toHaveLength(12);
        expect(midConflict.value.chapters[11]).toMatchObject({
            chapterId: "12",
            status: "written",
            ledgerRecorded: false,
        });
        expect(midConflict.value.chapters[12]).toMatchObject({
            chapterId: "13",
            status: "conflict",
            errorCode: "conflict",
            ledgerRecorded: false,
        });
        expect(midConflict.value.chapters.slice(13).every((c) => c.status === "skipped")).toBe(true);
        expect(midConflict.value.chapters.slice(13)).toHaveLength(15);
        // 第 14 章确实未写入磁盘。
        expect(await world.disk(pathsById.get("14")!)).toBe(layout[pathsById.get("14")!]!);
    });

    it("输出 14、15、验收 4(c)：prepareReplace 精确检出 nb-canon 讲述（quote + nth）的错绑（misbound）与失联（lost），并返回设定条目改名候选提示", async () => {
        const chapter1Text = [
            "苏清寒拔剑",
            "",
            "苏清寒拔剑",
            "",
            "苏清寒拔剑",
            "",
            "苏清寒收剑入鞘",
            "",
        ].join("\n");

        const world = await createReplaceWorld({
            "manuscripts.binder/binder.xml": "<binder><chapter id=\"1\"/></binder>",
            "manuscripts.binder/00001-第一章.md": chapter1Text,
        });

        const st = await world.canon.call("status", {});
        if (!st.ok) throw new Error("canon status failed");
        const suEntry = drafts.person("tmp:su", "苏清寒", {
            appears: {kind: "initial"},
            init: {
                name: "苏清寒",
                aliases: ["清寒师姐"],
                summary: "剑修",
                text: [],
                data: {},
            },
        });
        const beatNth2 = drafts.change("tmp:beat_nth2", {kind: "chapter", chapter: "1", key: 1}, {
            text: "第二次拔剑破阵",
            nature: "event",
            booked: true,
            told: [{
                source: "chapter",
                chapter: "1",
                quote: "苏清寒拔剑",
                nth: 2,
            }],
        });
        const beatLost = drafts.change("tmp:beat_lost", {kind: "chapter", chapter: "1", key: 2}, {
            text: "收剑终局",
            nature: "event",
            booked: true,
            told: [{
                source: "chapter",
                chapter: "1",
                quote: "苏清寒收剑入鞘",
                nth: 1,
            }],
        });
        const pub = await world.canon.publish({
            requestId: "seed-telling-impact",
            by: {kind: "author"},
            what: "edit",
            title: "建角色与两条正文讲述",
            baseVersion: st.value.version,
            puts: [
                {ref: {kind: "entry", id: "tmp:su"}, after: suEntry},
                {ref: {kind: "change", id: "tmp:beat_nth2"}, after: beatNth2},
                {ref: {kind: "change", id: "tmp:beat_lost"}, after: beatLost},
            ],
        });
        expect(pub.ok).toBe(true);

        // 先整体预演拿到 4 处命中的 hitId，然后豁免第 2、3 段（仅替换第 1 段的“苏清寒拔剑”与第 4 段的“苏清寒收剑入鞘”）！
        const initialPrep = await world.search.prepareReplace({
            query: "苏清寒",
            replacement: "冰仙子",
        });
        expect(initialPrep.ok).toBe(true);
        if (!initialPrep.ok) return;

        const allEdits = initialPrep.value.chapters[0]!.edits;
        expect(allEdits).toHaveLength(4);

        const targetedPrep = await world.search.prepareReplace({
            query: "苏清寒",
            replacement: "冰仙子",
            excludedHitIds: [allEdits[1]!.hitId, allEdits[2]!.hitId],
        });
        expect(targetedPrep.ok).toBe(true);
        if (!targetedPrep.ok) return;

        // 1. 设定实体提示：命中主名“苏清寒”并携带别名“清寒师姐”，但不自动改写设定库。
        expect(targetedPrep.value.entityHints).toEqual([
            {
                entryId: expect.any(String),
                entryName: "苏清寒",
                entryKind: "人物",
                matchedField: "name",
                aliases: ["清寒师姐"],
            },
        ]);

        // 2. 讲述影响预检：
        // - quote="苏清寒拔剑" (nth: 2) 原本指向第 2 段；第 1 段被改成“冰仙子拔剑”后，章内仍剩两处“苏清寒拔剑”，nth: 2 漂移错绑到了第 3 段 → misbound！
        // - quote="苏清寒收剑入鞘" 原本的唯一句被改成“冰仙子收剑入鞘” → lost (quote-not-found)！
        const impactByQuote = new Map(targetedPrep.value.tellingImpacts.map((t) => [t.quote, t]));
        expect(impactByQuote.get("苏清寒拔剑")).toMatchObject({
            quote: "苏清寒拔剑",
            nth: 2,
            status: "misbound",
            beforeParagraph: 2,
            afterParagraph: 3,
        });
        expect(impactByQuote.get("苏清寒收剑入鞘")).toMatchObject({
            quote: "苏清寒收剑入鞘",
            nth: 1,
            status: "lost",
            lostReason: "quote-not-found",
            beforeParagraph: 4,
        });
    });
});
