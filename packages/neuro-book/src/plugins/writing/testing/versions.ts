/**
 * 多版本写作的测试场地：真实的工作流宿主、写作管线与收下记录，章节是磁盘上真的文件，模型照脚本回话。作者的动作直接改文件，等于编辑器存盘。
 * 只由测试用。
 */

import {createHash} from "node:crypto";
import {mkdir, readFile, readdir, rename, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {defineEntry} from "@notnotype/nb-runtime/plugins";

import type {WorkspaceFiles} from "nbook/plugins/files/shared/contracts";
import {workflowHostKey} from "nbook/plugins/workflow/shared/contracts";
import type {WorkflowHost} from "nbook/plugins/workflow/shared/contracts";
import {streamed} from "nbook/plugins/workflow/testing/model";
import type {Reply} from "nbook/plugins/workflow/testing/model";
import {workflowWorld} from "nbook/plugins/workflow/testing/world";

import {WritingPipelineCore} from "../backend/pipeline";
import type {PlotPipelineBriefPort} from "../backend/pipeline";
import type {CommitDraftInput, StartWritingInput} from "../shared/contracts";

const digest = (bytes: string | Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

export interface BookDisk {
    readonly files: WorkspaceFiles;
    /** 管线写成了几次；作者改文件不算。 */
    writes: number;
    /** 下一次写文件出什么事：写不进去、写之前断电、写完断电。 */
    fault: "fail" | "die-before" | "die-after" | null;
    readRaw(relPath: string): Promise<string>;
    hashOf(relPath: string): Promise<string>;
    writeRaw(relPath: string, text: string): Promise<void>;
    renameRaw(from: string, to: string): Promise<void>;
}

function createDisk(bookDir: string): BookDisk {
    const pathOf = (address: string): string => join(bookDir, address.replace("projects://P/", ""));
    const read = async (address: string) => {
        const bytes = await readFile(pathOf(address)).catch(() => null);
        return bytes === null
            ? {ok: false as const, code: "not-found" as const, detail: address}
            : {ok: true as const, value: {bytes: new Uint8Array(bytes), baseline: {hash: digest(bytes)}}};
    };
    const list = async (address: string) => {
        const entries = await readdir(pathOf(address), {withFileTypes: true}).catch(() => null);
        return entries === null
            ? {ok: false as const, code: "not-found" as const, detail: address}
            : {ok: true as const, value: {entries: entries.map((entry) => ({name: entry.name, kind: entry.isDirectory() ? "directory" : "file"}))}};
    };
    const disk: BookDisk = {
        writes: 0,
        fault: null,
        readRaw: (rel) => readFile(join(bookDir, rel), "utf8"),
        hashOf: async (rel) => digest(await readFile(join(bookDir, rel))),
        writeRaw: async (rel, text) => {
            await mkdir(dirname(join(bookDir, rel)), {recursive: true});
            await writeFile(join(bookDir, rel), text);
        },
        renameRaw: async (from, to) => {
            await mkdir(dirname(join(bookDir, to)), {recursive: true});
            await rename(join(bookDir, from), join(bookDir, to));
        },
        files: {
            read,
            list,
            group: async (_options: unknown, use: (scoped: unknown, group: {readonly id: string}) => Promise<unknown>) => await use({
                write: async (address: string, text: string, {expect: wanted}: {readonly expect: "absent" | {readonly hash: string}}) => {
                    const now = await read(address);
                    if ((now.ok ? now.value.baseline.hash : "absent") !== (wanted === "absent" ? "absent" : wanted.hash)) return {ok: false, code: "conflict", detail: address};
                    if (disk.fault === "fail") return {ok: false, code: "io-error", detail: "injected write failure"};
                    if (disk.fault === "die-before") throw new Error("power loss before write");
                    await mkdir(dirname(pathOf(address)), {recursive: true});
                    await writeFile(pathOf(address), text);
                    disk.writes += 1;
                    if (disk.fault === "die-after") throw new Error("power loss after write");
                    return await read(address);
                },
            }, {id: `g-${String(disk.writes + 1)}`}),
        } as unknown as WorkspaceFiles,
    };
    return disk;
}

export interface VersionSceneOptions {
    readonly plotBrief?: PlotPipelineBriefPort | null;
    readonly maxKeptPerProject?: number;
}

export async function versionScene(dir: string, options: VersionSceneOptions = {}) {
    const bookDir = join(dir, "book");
    const stateRoot = join(dir, "state");
    await mkdir(bookDir, {recursive: true});
    const clock = new ManualClock();
    clock.advance(1_700_000_000_000);
    const host = await workflowWorld(join(dir, "world"), {clock});
    const projects: typeof host.projects.service = {
        ...host.projects.service,
        resolve: async (ref) => {
            const res = await host.projects.service.resolve(ref);
            return res.ok && res.value !== null && res.value.id === "P" ? {ok: true, value: {...res.value, path: bookDir}} : res;
        },
    };
    const disk = createDisk(bookDir);

    let workflow!: WorkflowHost;
    const scope = host.settings.hub.root.createChild("nbook.writing");
    host.settings.hub.plugins.register({
        id: "nbook.writing",
        entries: [defineEntry({
            id: "server",
            location: "server",
            dependencies: [{key: workflowHostKey}],
            activate: (ctx) => {
                workflow = ctx.services.require(workflowHostKey);
                return {};
            },
        })],
    }, {scope});
    await host.settings.hub.plugins.activate({plugin: "nbook.writing", entry: "server"});

    const makePipeline = (): WritingPipelineCore => new WritingPipelineCore({
        workflow,
        projects,
        models: host.model.service.port(),
        files: disk.files,
        plotBrief: options.plotBrief ?? null,
        stateRoot,
        now: () => clock.now(),
        ...(options.maxKeptPerProject === undefined ? {} : {maxKeptPerProject: options.maxKeptPerProject}),
    });
    const pipeline = makePipeline();
    return {
        dir, bookDir, stateRoot, clock, host, workflow, disk, pipeline, makePipeline,
        close: async () => {
            pipeline.dispose();
            await host.close();
        },
    };
}

export type VersionScene = Awaited<ReturnType<typeof versionScene>>;

/** 盯着一章写、收、换的一套短写法。 */
export function onChapter(scene: VersionScene, chapterId: string, chapterPath: string) {
    let requests = 0;
    return {
        text: () => scene.disk.readRaw(chapterPath),
        edit: (text: string) => scene.disk.writeRaw(chapterPath, text),
        /** 写出一版，交回运行号；缺省接在正文后面。 */
        write: async (draft: string, extra: Partial<StartWritingInput> = {}): Promise<string> => {
            scene.clock.advance(1000);
            scene.host.model.queue(streamed([draft]));
            const started = await scene.pipeline.start({project: "P", requestId: `on-${chapterId}-${String(++requests)}`, chapterId, chapterPath, outline: "细纲", targetWords: 1000, placement: "append", ...extra});
            if (!started.ok) throw new Error(started.detail);
            await scene.workflow.settled(started.value.run, new AbortController().signal);
            return started.value.run;
        },
        commit: async (run: string, extra: Partial<CommitDraftInput> = {}) => {
            scene.clock.advance(1000);
            return await scene.pipeline.commitDraft({project: "P", runId: run, chapterId, chapterPath, snapshotId: `${run}:v0`, expectedBaselineHash: await scene.disk.hashOf(chapterPath), ...extra});
        },
        versions: async () => {
            const listed = await scene.pipeline.listVersions("P", chapterId, chapterPath);
            if (!listed.ok) throw new Error(listed.detail);
            return listed.value;
        },
    };
}

/** 先推出一段流式文字，再挂起等待被停下，模拟“写到一半停下”的半截稿。 */
export function streamingHang(partial: string, onPushed: () => void): Reply {
    return (request, signal, onDelta) => new Promise((resolve) => {
        onDelta({part: "text", text: partial});
        onPushed();
        const end = (): void => resolve({
            content: [{kind: "text", text: partial}],
            toolCalls: [],
            stopReason: "aborted",
            usage: {input: 10, output: 10, cacheRead: 0, cacheWrite: 0, cost: 0, complete: false},
            model: request.model,
        });
        if (signal.aborted) end();
        else signal.addEventListener("abort", end, {once: true});
    });
}
