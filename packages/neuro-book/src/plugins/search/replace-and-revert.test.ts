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
import {canonBrowserPluginWithoutBookPage} from "nbook/plugins/canon/testing/browser-plugin";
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
import {
    encodedSearchBytes,
    SEARCH_BUDGET_BYTES,
    SEARCH_DOMAIN_CHAPTERS,
    searchClientKey,
} from "./shared/contracts";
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
                definitionAt("browser", canonDescriptor, canonBrowserPluginWithoutBookPage),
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

    it("M-02 回归：query 返回的 ch:... hitId 与 replaceHitId（rp:...）在 prepareReplace / executeReplace 中完全互通，单章超 40 处的第 48、52 处命中亦可逐处精准豁免", async () => {
        // 第 2 卷第 10 章单章内含 55 处“剑气”（超过每章 40 条预览上限），验证带 scope 的 query 语境读取与单处豁免互通。
        const paragraphs = Array.from(
            {length: 55},
            (_, idx) => `第${String(idx + 1).padStart(2, "0")}段：剑气纵横破长空。`,
        ).join("\n\n");
        const world = await createReplaceWorld({
            "manuscripts.binder/binder.xml": [
                "<binder>",
                "  <group title=\"第一卷\">",
                "    <chapter id=\"1\"/>",
                "  </group>",
                "  <group title=\"第二卷\">",
                "    <chapter id=\"10\"/>",
                "  </group>",
                "</binder>",
            ].join("\n"),
            "manuscripts.binder/00001-序章.md": "序章：风平浪静。\n",
            "manuscripts.binder/00010-第十章.md": `${paragraphs}\n`,
        });

        const queryRes = await world.search.query({
            query: "剑气",
            domains: [SEARCH_DOMAIN_CHAPTERS],
            scope: {groupPath: ["第二卷"]},
            limit: 100,
        });
        expect(queryRes.ok).toBe(true);
        if (!queryRes.ok) return;
        expect(queryRes.value.hits).toHaveLength(55);

        // 带 scope 查询返回的 ch:... hitId 调 readContext 精确落到第二卷第 10 章第 45 段，不串到第一卷第 1 章。
        const ctxRes = await world.search.readContext([queryRes.value.hits[44]!.hitId]);
        expect(ctxRes.ok).toBe(true);
        if (ctxRes.ok) {
            expect(ctxRes.value[0]!.currentParagraph).toContain("第45段：剑气纵横破长空。");
        }

        const hit3 = queryRes.value.hits[2]!;
        const hit48 = queryRes.value.hits[47]!;
        const hit52 = queryRes.value.hits[51]!;
        expect(hit52.meta.kind === "chapter" && hit52.meta.replaceHitId?.startsWith("rp:10:")).toBe(true);

        // 1. 直接把 query 的 ch:... hitId（第 3 处）传给 prepareReplace.excludedHitIds → 生效排除（55 - 1 = 54 处，预览截断为 40 条）。
        const prep = await world.search.prepareReplace({
            query: "剑气",
            replacement: "凛冽剑气",
            scope: {groupPath: ["第二卷"]},
            excludedHitIds: [hit3.hitId],
        });
        expect(prep.ok).toBe(true);
        if (!prep.ok) return;
        expect(prep.value.totalEdits).toBe(54);
        expect(prep.value.previewTruncated).toBe(true);
        expect(prep.value.chapters[0]!.edits).toHaveLength(40);

        // 2. 在 executeReplace 中进一步排除超出 40 条预览上限的第 48 处（传 ch:...）与第 52 处（传 meta.replaceHitId rp:...）！
        const hit52ReplaceId = hit52.meta.kind === "chapter" ? hit52.meta.replaceHitId! : "";
        const exec = await world.search.executeReplace({
            planId: prep.value.planId,
            requestId: "req-m02-beyond-40",
            excludedHitIds: [hit48.hitId, hit52ReplaceId],
        });
        expect(exec.ok).toBe(true);
        if (!exec.ok) return;
        expect(exec.value.totalReplacements).toBe(52);

        const afterDisk = await world.disk("manuscripts.binder/00010-第十章.md");
        expect(afterDisk).toContain("第01段：凛冽剑气纵横破长空。");
        expect(afterDisk).toContain("第03段：剑气纵横破长空。"); // prepareReplace 阶段以 ch:... 豁免
        expect(afterDisk).toContain("第45段：凛冽剑气纵横破长空。");
        expect(afterDisk).toContain("第48段：剑气纵横破长空。"); // executeReplace 阶段以 ch:... 豁免（>40）
        expect(afterDisk).toContain("第52段：剑气纵横破长空。"); // executeReplace 阶段以 rp:... 豁免（>40）
        expect(afterDisk).toContain("第55段：凛冽剑气纵横破长空。");
    });

    it("M-03 回归：prepareReplace 超 50,000 处宽泛正则立即以 too-many-edits 护栏拦截防 OOM，且支持分片让出期间 AbortSignal 即时取消", async () => {
        const layout: Record<string, string> = {};
        const tags: string[] = [];
        const body = `${"云海苍茫剑影寒".repeat(380)}\n`; // 单章约 2,660 字，25 章共约 66,500 字 > 50,000 上限
        for (let i = 1; i <= 80; i += 1) {
            const id = String(i);
            const rel = `manuscripts.binder/${id.padStart(5, "0")}-第${id}章.md`;
            tags.push(`  <chapter id="${id}"/>`);
            layout[rel] = body;
        }
        layout["manuscripts.binder/binder.xml"] = `<binder>\n${tags.join("\n")}\n</binder>\n`;

        const world = await createReplaceWorld(layout);

        // 1. 宽泛正则 "." 命中 > 50,000 处时立即返回 too-many-edits，不实例化百万对象。
        const guarded = await world.search.prepareReplace({
            query: ".",
            replacement: "a",
            regex: true,
        });
        expect(guarded).toMatchObject({
            ok: false,
            code: "too-many-edits",
        });

        // 2. 分片扫描（每 32 章让出事件循环）期间触发 AbortSignal 立即取消，不写入计划缓存。
        const index = new ProjectChaptersSearchIndex({
            projectRoot: world.scene.project,
            files: world.projectFiles,
        });
        const engine = new ProjectReplaceEngine({
            index,
            files: world.projectFiles,
        });
        const controller = new AbortController();
        setImmediate(() => controller.abort());
        const cancelled = await engine.prepareReplace(
            "c-cancel",
            {query: "剑", replacement: "刀"},
            controller.signal,
        );
        expect(cancelled).toMatchObject({
            ok: false,
            code: "cancelled",
        });
    });

    it("S-01 回归：1,500 章长路径替换预演、执行回执、幂等对账与全量冲突详情均严格收敛在 384 KiB 以内，且优先保留未记账异常收据", async () => {
        const layout: Record<string, string> = {};
        const tags: string[] = [];
        const longVolumeDir = "第一卷 苍穹神域浩瀚星海万古长夜无尽征途";
        for (let i = 1; i <= 1500; i += 1) {
            const id = String(i);
            const rel = `manuscripts.binder/${longVolumeDir}/${id.padStart(5, "0")}-第${id}章 星海归墟大道终章卷轴.md`;
            tags.push(`    <chapter id="${id}"/>`);
            layout[rel] = `第${id}章正文：古印微光闪烁。\n`;
        }
        layout["manuscripts.binder/binder.xml"] = `<binder>\n  <group title="${longVolumeDir}">\n${tags.join("\n")}\n  </group>\n</binder>\n`;

        const world = await createReplaceWorld(layout);
        const index = new ProjectChaptersSearchIndex({
            projectRoot: world.scene.project,
            files: world.projectFiles,
        });

        // 模拟前 1,499 章均记入账本，唯独第 1,499 章（排在末尾！）发生账本漏记。
        const recordedPaths = new Set<string>();
        for (let i = 1; i <= 1500; i += 1) {
            if (i === 1499) continue;
            const id = String(i);
            recordedPaths.add(`manuscripts.binder/${longVolumeDir}/${id.padStart(5, "0")}-第${id}章 星海归墟大道终章卷轴.md`);
        }
        const fakeHistory: HistoryInspection = {
            available: () => true,
            recordedPathsInGroup: async () => recordedPaths,
        };
        const engine = new ProjectReplaceEngine({
            index,
            files: world.projectFiles,
            history: () => fakeHistory,
        });

        const prep = await engine.prepareReplace("c-1500", {
            query: "古印",
            replacement: "神印",
        });
        expect(prep.ok).toBe(true);
        if (!prep.ok) return;
        expect(prep.value.totalChapters).toBe(1500);
        expect(encodedSearchBytes(prep.value)).toBeLessThanOrEqual(SEARCH_BUDGET_BYTES);

        const exec = await engine.executeReplace("c-1500", {
            planId: prep.value.planId,
            requestId: "req-1500-budget",
        });
        expect(exec.ok).toBe(true);
        if (!exec.ok) return;

        // 1,500 章原始收据约 450+ KiB，经收敛后严格 <= 384 KiB，且排在末尾的第 1,499 章未入账异常收据被优先保留在首位！
        expect(encodedSearchBytes(exec.value)).toBeLessThanOrEqual(SEARCH_BUDGET_BYTES);
        expect(exec.value.writtenChapters).toBe(1500);
        expect(exec.value.revertibility).toBe("partial");
        expect(exec.value.receiptsTruncated).toBe(true);
        expect(exec.value.chapters[0]).toMatchObject({
            chapterId: "1499",
            status: "written",
            ledgerRecorded: false,
        });

        const outcome = engine.replaceOutcome("c-1500", "req-1500-budget");
        expect(outcome).not.toBeNull();
        expect(encodedSearchBytes({found: true, report: outcome})).toBeLessThanOrEqual(SEARCH_BUDGET_BYTES);
    }, 30_000);

    it("S-02 回归：无关未编排废稿处于 conflict 不阻塞正文替换预演与执行，仅预演取消不强制落盘打开草稿；账本漏记章在 revertReplaceGroup 中如实降级为 partial + unavailable", async () => {
        const {layout, pathsById} = build30ChaptersLayout();
        const world = await createReplaceWorld(layout);

        // 1. 打开未编排的 `notes/草稿.md` 并制造真实的磁盘外部改写冲突（state === "conflict"）！
        const draftDoc = world.store.acquire("project://notes/草稿.md").document;
        await waitUntil("draftDoc ready", () => {
            world.scene.world.clock.advance(BATCH_DELAY_MS);
            return draftDoc.status.value === "ready";
        });
        expect(world.store.commit(draftDoc, "view", draftDoc.revision.value, "窗口里改了一半的草稿。\n")).toMatchObject({
            status: "accepted",
        });
        await writeFile(join(world.scene.project, "notes/草稿.md"), "磁盘上外部工具改写的冲突草稿。\n");
        expect(await world.store.save(draftDoc)).toEqual({ok: false, code: "conflict"});
        expect(world.store.coordinator.affected(["project://notes/草稿.md"])).toEqual([
            {address: "project://notes/草稿.md", state: "conflict"},
        ]);

        // 2. 同时打开正文章节第 3 章输入新字但尚未保存。
        const path3 = pathsById.get("3")!;
        const originalDiskCh3 = await world.disk(path3);
        const doc3 = world.store.acquire(`project://${path3}`).document;
        await waitUntil("doc3 ready", () => {
            world.scene.world.clock.advance(BATCH_DELAY_MS);
            return doc3.status.value === "ready";
        });
        expect(
            world.store.commit(doc3, "view", doc3.revision.value, doc3.text.value.replace("第五段：章末收束。", "第五段：预演阶段未存盘的新句，含林白。")),
        ).toMatchObject({status: "accepted"});

        // 3. 执行 prepareReplace：
        // - 不被 `notes/草稿.md` 的 conflict 阻塞；
        // - 准确识别第 3 章脏稿中新增的第 2 处“林白”（editCount === 2）；
        // - 预演完尚未点确认执行时，磁盘上的第 3 章原封未动（若用户此刻取消预演，绝不偷偷把第 3 章存盘）！
        const prep = await world.search.prepareReplace({
            query: "林白",
            replacement: "林白先生",
            scope: {aroundChapter: {chapterId: "3", radius: 0}},
        });
        expect(prep.ok).toBe(true);
        if (!prep.ok) return;
        expect(prep.value.chapters).toHaveLength(1);
        expect(prep.value.chapters[0]!.editCount).toBe(2);
        expect(await world.disk(path3)).toBe(originalDiskCh3);

        // 4. 用户确认调用 executeReplace：仅结算第 3 章（仍不被 `notes/草稿.md` 的 conflict 阻塞），两处均精准落盘！
        const exec = await world.search.executeReplace({
            planId: prep.value.planId,
            requestId: "req-s02-selective-settle",
        });
        expect(exec.ok).toBe(true);
        if (!exec.ok) return;
        expect(exec.value.writtenChapters).toBe(1);
        expect(exec.value.totalReplacements).toBe(2);
        const afterCh3 = await world.disk(path3);
        expect(afterCh3).toContain("第一段：第3章的林白先生踏雪而行。");
        expect(afterCh3).toContain("第五段：预演阶段未存盘的新句，含林白先生。");

        // 5. 验证 revertReplaceGroup 对会话内已知部分漏记（revertibility: "partial"）的状态延续：
        // 直接删除 SQLite 改动账本中该组的一条记录（或构造 2 章替换后在账本内仅存 1 章记录的场景）：
        // 这里通过 createBrowserSearchClient 注入真实 historyRevert + 带 1 章 ledgerRecorded: false 收据的远程返回验证状态降级闭环。
        const {createBrowserSearchClient} = await import("./web/client");
        const path1 = pathsById.get("1")!;
        const path2 = pathsById.get("2")!;
        const prep2 = await world.search.prepareReplace({
            query: "林白",
            replacement: "林白阁下",
            scope: {aroundChapter: {chapterId: "1", radius: 0}},
        });
        if (!prep2.ok) throw new Error(prep2.detail);
        const realExec = await world.search.executeReplace({
            planId: prep2.value.planId,
            requestId: "req-s02-real-group",
        });
        if (!realExec.ok || realExec.value.historyGroupId === null) throw new Error("realExec failed");
        const realGroupId = realExec.value.historyGroupId;

        // 构造收到第 1 章已入账、第 2 章漏记账本（ledgerRecorded: false）报告的客户端实例，对接真实的 historyRevert 服务。
        const wrappedClient = createBrowserSearchClient({
            remote: {
                providers: async () => ({ok: true, value: {providers: []}}),
                syncDirty: async () => ({ok: true, value: {dirtyGeneration: 1}}),
                query: async () => {
                    throw new Error("unused");
                },
                readContext: async () => ({ok: true, value: {contexts: []}}),
                prepareReplace: async () => {
                    throw new Error("unused");
                },
                executeReplace: async () => ({
                    ok: true,
                    value: {
                        requestId: "req-partial-ledger",
                        planId: "plan_x",
                        status: "completed",
                        historyGroupId: realGroupId,
                        revertibility: "partial",
                        writtenChapters: 2,
                        totalReplacements: 4,
                        chapters: [
                            {
                                chapterId: "1",
                                address: `project://${path1}`,
                                path: path1,
                                status: "written",
                                editsApplied: 3,
                                ledgerRecorded: true,
                            },
                            {
                                chapterId: "2",
                                address: `project://${path2}`,
                                path: path2,
                                status: "written",
                                editsApplied: 1,
                                ledgerRecorded: false,
                            },
                        ],
                    },
                }),
                replaceOutcome: async () => ({ok: true, value: {found: false, report: null}}),
                events: {},
            },
            bound: true,
            documents: null,
            files: null,
            commands: null,
            historyRevert: {
                latest: async () => null,
                restore: async () => ({status: "failed", code: "unused"}),
                revert: (sel, opts) => world.search.revertReplaceGroup((sel as {groups: string[]}).groups[0]!, opts),
            },
        });

        await wrappedClient.client.executeReplace({planId: "plan_x", requestId: "req-partial-ledger"});
        // 真实账本对第 1 章撤回成功返回 status: "reverted"，wrappedClient 自动将漏记的第 2 章以 unavailable 并入并降级为 partial！
        const downgraded = await wrappedClient.client.revertReplaceGroup(realGroupId);
        expect(downgraded).toMatchObject({
            status: "partial",
            files: [
                {path: path1, result: "reverted"},
                {path: path2, result: "unavailable"},
            ],
        });
    });

    it("F1 回归：单章超 40 处发生预览截断时，executeReplace({onlyHitId}) 仅精确替换该唯一处，其余处与其他章零误替", async () => {
        const ch1Lines = Array.from({length: 55}, (_, idx) => `第${String(idx + 1).padStart(2, "0")}行林白提剑入雪。`);
        const ch2Original = "第2章林白驻足回望。\n\n再见林白旧影。\n";
        const ch3Original = "第3章风雪中林白独行。\n";

        const world = await createReplaceWorld({
            "manuscripts.binder/binder.xml": [
                "<binder>",
                '  <chapter id="1" />',
                '  <chapter id="2" />',
                '  <chapter id="3" />',
                "</binder>",
            ].join("\n"),
            "manuscripts.binder/00001-第一章.md": `${ch1Lines.join("\n\n")}\n`,
            "manuscripts.binder/00002-第二章.md": ch2Original,
            "manuscripts.binder/00003-第三章.md": ch3Original,
        });

        const prep = await world.search.prepareReplace({
            query: "林白",
            replacement: "林青",
        });
        expect(prep.ok).toBe(true);
        if (!prep.ok) return;

        // 第 1 章 55 处命中触发单章 40 条预览截断
        expect(prep.value.previewTruncated).toBe(true);
        expect(prep.value.totalChapters).toBe(3);
        expect(prep.value.totalEdits).toBe(58);
        const ch1Preview = prep.value.chapters.find((c) => c.chapterId === "1");
        expect(ch1Preview?.editCount).toBe(55);
        expect(ch1Preview?.edits.length).toBe(40);

        // 从 query 获取超出前 40 条预览窗口的第 52 处命中锚点
        const qRes = await world.search.query({query: "林白", limit: 60});
        expect(qRes.ok).toBe(true);
        if (!qRes.ok) return;
        const ch1Hits = qRes.value.hits.filter((h) => h.meta.kind === "chapter" && h.meta.chapterId === "1");
        expect(ch1Hits.length).toBe(55);
        const target52 = ch1Hits[51]!;
        const targetAnchor = target52.meta.kind === "chapter" ? target52.meta.replaceHitId : undefined;
        expect(targetAnchor).toBeDefined();

        // 显式 onlyHitId 白名单执行单处替换
        const exec = await world.search.executeReplace({
            planId: prep.value.planId,
            requestId: "req-f1-only-hit-52",
            onlyHitId: targetAnchor!,
        });
        expect(exec.ok).toBe(true);
        if (!exec.ok) return;
        expect(exec.value.status).toBe("completed");
        expect(exec.value.writtenChapters).toBe(1);
        expect(exec.value.totalReplacements).toBe(1);

        // 校验磁盘：仅第 1 章第 52 行被替换，其余 54 处及第 2、3 章纹丝未动
        const ch1Disk = await world.disk("manuscripts.binder/00001-第一章.md");
        const ch2Disk = await world.disk("manuscripts.binder/00002-第二章.md");
        const ch3Disk = await world.disk("manuscripts.binder/00003-第三章.md");
        expect(ch1Disk.match(/林青/gu)?.length ?? 0).toBe(1);
        expect(ch1Disk.match(/林白/gu)?.length ?? 0).toBe(54);
        expect(ch1Disk).toContain("第52行林青提剑入雪。");
        expect(ch1Disk).toContain("第41行林白提剑入雪。");
        expect(ch1Disk).toContain("第55行林白提剑入雪。");
        expect(ch2Disk).toBe(ch2Original);
        expect(ch3Disk).toBe(ch3Original);
    });
});
