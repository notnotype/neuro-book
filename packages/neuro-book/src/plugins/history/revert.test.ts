/**
 * 撤回的提交阶段（docs/specs/workspace/history.md 输出 10、验收 4）：预检之后、提交之前文件又被改了。项目实例在本进程里，
 * `nbook.files` 的项目入口、账本（`openLedger`）、记账者与撤回编排都是产品代码；测试插件以 `nbook.history` 的身份把它们接起来，
 * 交给撤回编排的写入接口包了一层，只在预检读某个文件之后插一次真实的写入（作者的修改或改只读），其余原样转给真实门面。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {chmod, mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createConsoleExporterFactory, createConsoleFallback} from "@notnotype/nb-host/web";
import {createDiagnosticsPlugin, createDiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import {createRemoteNode} from "@notnotype/nb-runtime/remote";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {createApplication} from "nbook/application";
import {definitionAt} from "nbook/manifest";
import {filesBackendPlugin} from "nbook/plugins/files/backend/plugin";
import {descriptor as filesDescriptor} from "nbook/plugins/files/plugin";
import {LEDGER_POINT, workspaceFilesKey} from "nbook/plugins/files/shared/contracts";
import type {WorkspaceFiles} from "nbook/plugins/files/shared/contracts";
import {clockKey} from "nbook/shared/host";
import {currentProjectKey} from "nbook/shared/projects";

import {ledgerFor, openLedger} from "./backend/ledger";
import {Reverter} from "./backend/revert";

let tmp = "";
let counter = 0;
const stops: Array<() => Promise<unknown>> = [];
const silent = {error: () => undefined};

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-history", "revert");
});
afterEach(async () => {
    for (const stop of stops.splice(0)) await stop();
});
afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

/** 在预检读 `path` 之后插一次动作（只插一次）。 */
type Interpose = {readonly path: string; readonly then: (files: WorkspaceFiles, root: string) => Promise<void>};

async function scene(interpose: Interpose | null) {
    counter += 1;
    const root = join(tmp, `book-${String(counter)}`);
    await mkdir(root, {recursive: true});
    const opened = await openLedger(root);
    if (!opened.ok) throw new Error(opened.detail);
    const held: {files: WorkspaceFiles | null} = {files: null};
    const app = createApplication(
        {identity: {location: "project", instanceId: `revert-${String(counter)}`}, stopSignal: new AbortController().signal, emergency: () => undefined},
        {
            capabilities: [
                {id: "project.current", key: currentProjectKey, create: () => ({id: "book", name: "book", generation: 1, root})},
                {id: "host.clock", key: clockKey, create: () => new ManualClock()},
            ],
            plugins: [
                createDiagnosticsPlugin({location: "project", store: createDiagnosticsStore({identity: {location: "project", instanceId: "revert"}}), exporter: createConsoleExporterFactory(silent), fallback: createConsoleFallback(silent)}),
                definitionAt("project", filesDescriptor, filesBackendPlugin),
                {id: "nbook.history", entries: [defineEntry({
                    id: "project",
                    location: "project",
                    activationEvents: ["onStartup"],
                    dependencies: [{key: workspaceFilesKey}],
                    contributions: [{capability: LEDGER_POINT, id: "nbook.history", declaration: {}}],
                    activate: (context) => {
                        held.files = context.services.require(workspaceFilesKey);
                        return {contributions: {[LEDGER_POINT]: {"nbook.history": ledgerFor(opened.history)}}};
                    },
                })]},
            ],
            gates: [],
            remote: createRemoteNode({instance: {id: "project:book#1", kind: "project", role: "project", project: {id: "book", generation: 1}, client: null}}),
        },
    );
    expect(await app.startup).toMatchObject({status: "available", failures: []});
    stops.push(async () => {
        await app.stop();
        await opened.close();
    });
    const files = held.files!;
    let pending = interpose;
    const wrapped: WorkspaceFiles = {
        ...files,
        read: async (address, options) => {
            const result = await files.read(address, options);
            if (pending !== null && address === `project://${pending.path}`) {
                const run = pending;
                pending = null;
                await run.then(files, root);
            }
            return result;
        },
    };
    return {root, files, history: opened.history, reverter: new Reverter(opened.history, wrapped), text: (path: string) => readFile(join(root, path), "utf8")};
}

const original = "第一段\n第二段\n第三段\n第四段\n第五段\n";

/** 以一个分组写一轮“AI 的改动”，交回它的条目 id。来源在这里是测试插件，撤回按条目选，与来源无关。 */
async function aiTurn(files: WorkspaceFiles, history: Awaited<ReturnType<typeof scene>>["history"], edits: Record<string, string>): Promise<number[]> {
    const group = await files.group({title: "AI 改稿"}, async (g, info) => {
        for (const [path, text] of Object.entries(edits)) {
            const read = await g.read(`project://${path}`);
            expect(await g.write(`project://${path}`, text, {expect: read.ok ? read.value.baseline : "absent"})).toMatchObject({ok: true});
        }
        return info.id;
    });
    return (await history.changes({groupIds: [group]})).map((entry) => entry.id);
}

describe("撤回的提交阶段", () => {
    it("验收 4：预检之后作者改了远处的段：提交得冲突，重读重算，作者的修改保留", async () => {
        const s = await scene({path: "章.md", then: async (_files, root) => {
            await writeFile(join(root, "章.md"), original.replace("第二段", "第二段，AI 改").replace("第五段", "第五段，作者"));
        }});
        await writeFile(join(s.root, "章.md"), original);
        const ids = await aiTurn(s.files, s.history, {"章.md": original.replace("第二段", "第二段，AI 改")});
        expect(await s.reverter.revert(ids)).toMatchObject({ok: true, value: {status: "reverted", files: [{path: "章.md", result: "reverted"}]}});
        expect(await s.text("章.md")).toBe(original.replace("第五段", "第五段，作者"));
    });

    it("预检之后作者改了同一段：重算为冲突，不覆盖，整次 partial；别的文件照常撤回并记为已撤回", async () => {
        const s = await scene({path: "甲.md", then: async (_files, root) => {
            await writeFile(join(root, "甲.md"), original.replace("第二段", "第二段，AI 改，作者又改"));
        }});
        await writeFile(join(s.root, "甲.md"), original);
        await writeFile(join(s.root, "乙.md"), original);
        const ids = await aiTurn(s.files, s.history, {"甲.md": original.replace("第二段", "第二段，AI 改"), "乙.md": original.replace("第四段", "第四段，AI 改")});
        const result = await s.reverter.revert(ids);
        expect(result).toMatchObject({ok: true, value: {status: "partial", files: [{path: "甲.md", result: "conflict"}, {path: "乙.md", result: "reverted"}]}});
        expect(await s.text("甲.md")).toBe(original.replace("第二段", "第二段，AI 改，作者又改"));
        expect(await s.text("乙.md")).toBe(original);
        const states = await s.history.entriesById(ids);
        expect(states.map((entry) => entry.reverted)).toEqual([false, true]);
    });

    it("预检之后文件变成只读：这个文件 failed 带码，已撤回的不回滚", async () => {
        const s = await scene({path: "乙.md", then: async (_files, root) => {
            await chmod(join(root, "乙.md"), 0o444);
        }});
        await writeFile(join(s.root, "甲.md"), original);
        await writeFile(join(s.root, "乙.md"), original);
        const ids = await aiTurn(s.files, s.history, {"甲.md": original.replace("第一段", "第一段，AI"), "乙.md": original.replace("第一段", "第一段，AI")});
        const result = await s.reverter.revert(ids);
        expect(result).toMatchObject({ok: true, value: {status: "partial", files: [{path: "甲.md", result: "reverted"}, {path: "乙.md", result: "failed", code: "permission-denied"}]}});
        expect(await s.text("甲.md")).toBe(original);
        await chmod(join(s.root, "乙.md"), 0o644);
    });

    it("撤回的写入与删除记为带还原标记的用户，归在撤回组里", async () => {
        const s = await scene(null);
        await writeFile(join(s.root, "旧.md"), original);
        const ids = await aiTurn(s.files, s.history, {"旧.md": original.replace("第一段", "第一段，AI"), "新.md": "AI 新建\n"});
        const result = await s.reverter.revert(ids);
        if (!result.ok || result.value.group === undefined) throw new Error("没撤成");
        const recorded = await s.history.changes({groupIds: [result.value.group]});
        expect(recorded.map((entry) => [entry.operation.type, entry.actor])).toEqual([
            ["file.edit", {kind: "user", userId: "local", restore: true}],
            ["file.delete", {kind: "user", userId: "local", restore: true}],
        ]);
    });
});
