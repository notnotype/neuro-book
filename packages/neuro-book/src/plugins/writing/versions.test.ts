/**
 * 写作流程第一批底层能力测试（docs/specs/writing/pipeline.md 输出 16、验收场景 16–17）：
 * 1. 每一版认得出：版号、字数、时间、来源（按节拍写、照第几版改加要求、从第几版精修、停在半截、写完润过）、开头一句、含用过的那一版，旧记录兼容；
 * 2. 留得住：按章至少留最近 8 版、在用版永不被清、总上限封顶磁盘不无限涨、其他流程清理规则不变；
 * 3. 换得回：原位换版不接后面、段前段后作者的字一字不动、段内改过字返回 `draft-edited` 确认后才换、改章名/断电/写失败/两窗口并发换版一致；
 * 4. 换版后节拍经既有 `writing.record` 重对（不在新一版里的退回未写，在的标上）；
 * 5. 写前交代一句：随提示词发出、过剧情保密关卡零泄漏、未写时提示词与现在逐字相同。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {Database} from "bun:sqlite";
import {createHash} from "node:crypto";
import {mkdir, readFile, readdir, rename, rm, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";

import {BUILTIN_DIALECT_TABLE, countWords} from "@notnotype/nb-markdown-core";
import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import type {WorkspaceFiles} from "nbook/plugins/files/shared/contracts";
import {composePipelineBrief} from "nbook/plugins/plot/core/brief";
import {addRow, chapter as inChapter, PlotWorld} from "nbook/plugins/plot/testing/world";
import {workflowHostKey} from "nbook/plugins/workflow/shared/contracts";
import type {FlowDefinition, WorkflowHost} from "nbook/plugins/workflow/shared/contracts";
import {replied, streamed} from "nbook/plugins/workflow/testing/model";
import type {Reply} from "nbook/plugins/workflow/testing/model";
import {workflowWorld} from "nbook/plugins/workflow/testing/world";

import {WritingPipelineCore} from "./backend/pipeline";
import type {PlotPipelineBriefPort} from "./backend/pipeline";
import {ChapterRecorder} from "./backend/recorder";
import {draftMarkdown, splitChapter} from "./shared/landing";
import {Book} from "./testing/book";

let tmpRoot = "";
let seq = 0;
const cleanups: Array<() => Promise<void>> = [];

beforeAll(async () => {
    tmpRoot = await createTestTmpRoot("nbook-writing", "versions");
});

afterEach(async () => {
    for (const close of cleanups.splice(0).reverse()) await close();
});

afterAll(async () => {
    if (tmpRoot !== "") await rm(tmpRoot, {recursive: true, force: true});
});

interface SimpleDisk {
    readonly files: WorkspaceFiles;
    writes: number;
    readRaw(relPath: string): Promise<string>;
    hashOf(relPath: string): Promise<string>;
    writeRaw(relPath: string, text: string): Promise<void>;
    renameRaw(from: string, to: string): Promise<void>;
}

function createDisk(bookDir: string): SimpleDisk {
    const pathOf = (address: string): string => join(bookDir, address.replace("projects://P/", ""));
    const read = async (address: string) => {
        const bytes = await readFile(pathOf(address)).catch(() => null);
        return bytes === null
            ? {ok: false as const, code: "not-found" as const, detail: address}
            : {ok: true as const, value: {bytes: new Uint8Array(bytes), baseline: {hash: createHash("sha256").update(bytes).digest("hex")}}};
    };
    const list = async (address: string) => {
        const entries = await readdir(pathOf(address), {withFileTypes: true}).catch(() => null);
        return entries === null
            ? {ok: false as const, code: "not-found" as const, detail: address}
            : {ok: true as const, value: {entries: entries.map((e) => ({name: e.name, kind: e.isDirectory() ? "directory" : "file"}))}};
    };
    const disk: SimpleDisk = {
        writes: 0,
        readRaw: (rel) => readFile(join(bookDir, rel), "utf8"),
        hashOf: async (rel) => createHash("sha256").update(await readFile(join(bookDir, rel))).digest("hex"),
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
                    await mkdir(dirname(pathOf(address)), {recursive: true});
                    await writeFile(pathOf(address), text);
                    disk.writes += 1;
                    return await read(address);
                },
            }, {id: `g-${String(disk.writes + 1)}`}),
        } as unknown as WorkspaceFiles,
    };
    return disk;
}

async function createScene(options: {
    readonly plotBrief?: PlotPipelineBriefPort | null;
    readonly maxKeptPerProject?: number;
} = {}) {
    const dir = join(tmpRoot, `scene-${String(++seq)}`);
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

    const makePipeline = () => new WritingPipelineCore({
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
    cleanups.push(async () => {
        pipeline.dispose();
        await host.close();
    });
    return {dir, bookDir, stateRoot, clock, host, workflow, disk, pipeline, makePipeline};
}

/** 先推出一段流式文字，再挂起等待被停下，模拟“写到一半停下”的半截稿。 */
function streamingHang(partial: string, onPushed: () => void): Reply {
    return (request, signal, onDelta) => new Promise((resolve) => {
        onDelta({part: "text", text: partial});
        onPushed();
        const end = () => resolve({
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

describe("能力 1：每一版认得出 + 列出全量版本（含已用与旧记录兼容）", () => {
    it("按节拍写、照第几版改加要求、写到一半停下、写完润过都能准确认出，含版号、字数、时间、开头一句与在用状态", async () => {
        const s = await createScene();
        const ch = "manuscripts.binder/00003-旧信.md";
        await s.disk.writeRaw(ch, "---\ntitle: 旧信\n---\n\n");

        // 第 1 版：按节拍直出
        const v1Text = "天刚蒙蒙亮，厨房里的抽油烟机还没开。星瑕把桌上的草莓蛋糕收进冰箱。\n\n星瑾推门出来，把银行卡推回桌面。";
        s.host.model.queue(streamed([v1Text]));
        const r1 = await s.pipeline.start({project: "P", requestId: "v1", chapterId: "3", chapterPath: ch, outline: "细纲", targetWords: 1200, preset: "fast_single", placement: "append"});
        expect(r1.ok).toBe(true);
        if (!r1.ok) throw new Error(r1.detail);
        await s.workflow.settled(r1.value.run, new AbortController().signal);

        // 第 2 版：照第 1 版改 + 加要求
        s.clock.advance(5_000);
        const v2Text = "那张银行卡滑过餐桌漆面，磕在水杯底座上发出一声脆响。\n\n“密码我都懒得问。”星瑾抬眼看过来。";
        s.host.model.queue(streamed([v2Text]));
        const r2 = await s.pipeline.start({
            project: "P", requestId: "v2", chapterId: "3", chapterPath: ch, outline: "细纲", targetWords: 1200, preset: "fast_single", placement: "append",
            revises: {run: r1.value.run, snapshotId: `${r1.value.run}:v0`}, instruction: "对话再冲一点",
        });
        expect(r2.ok).toBe(true);
        if (!r2.ok) throw new Error(r2.detail);
        await s.workflow.settled(r2.value.run, new AbortController().signal);

        // 第 3 版：写到一半停下（半截稿）
        s.clock.advance(5_000);
        const pushed = Promise.withResolvers<void>();
        const v3Partial = "夜里落了一场细雨，窗玻璃上挂着斜斜的水痕。星瑕正要开口";
        s.host.model.queue(streamingHang(v3Partial, pushed.resolve));
        const r3 = await s.pipeline.start({project: "P", requestId: "v3", chapterId: "3", chapterPath: ch, outline: "细纲", targetWords: 1200, preset: "fast_single", placement: "append"});
        expect(r3.ok).toBe(true);
        if (!r3.ok) throw new Error(r3.detail);
        await pushed.promise;
        await s.workflow.stop(r3.value.run);
        await s.workflow.settled(r3.value.run, new AbortController().signal);

        // 第 4 版：写完润过（Level 1 审修无硬伤早停，或修补一轮）
        s.clock.advance(5_000);
        const v4Text = "清晨的雾气贴着玻璃窗，桌面只留着两只温热的牛奶杯。\n\n星瑾拎起书包停在玄关前。";
        s.host.model.queue(
            streamed([v4Text]),
            replied({answer: {invariantViolations: [], spanIssues: []}}),
            replied({answer: {spanIssues: [], keepSpans: []}}),
        );
        const r4 = await s.pipeline.start({project: "P", requestId: "v4", chapterId: "3", chapterPath: ch, outline: "细纲", targetWords: 1200, preset: "quality_review", maxRounds: 1, placement: "append", supersede: r3.value.run});
        expect(r4.ok).toBe(true);
        if (!r4.ok) throw new Error(r4.detail);
        await s.workflow.settled(r4.value.run, new AbortController().signal);

        // 采纳第 1 版
        const c1 = await s.pipeline.commitDraft({project: "P", runId: r1.value.run, chapterId: "3", chapterPath: ch, snapshotId: `${r1.value.run}:v0`});
        expect(c1.ok).toBe(true);

        const listed = await s.pipeline.listVersions("P", "3", ch);
        expect(listed.ok).toBe(true);
        if (!listed.ok) throw new Error(listed.detail);
        expect(listed.value).toHaveLength(4);

        const [b1, b2, b3, b4] = listed.value;
        expect(b1).toMatchObject({
            version: 1,
            runId: r1.value.run,
            wordCount: countWords(draftMarkdown(v1Text), BUILTIN_DIALECT_TABLE),
            opening: "天刚蒙蒙亮，厨房里的抽油烟机还没开。",
            origin: {kind: "beats"},
            instruction: "",
            cut: false,
            polished: false,
            used: true,
            active: true,
            editedInChapter: false,
        });
        expect(b2).toMatchObject({
            version: 2,
            runId: r2.value.run,
            opening: "那张银行卡滑过餐桌漆面，磕在水杯底座上发出一声脆响。",
            origin: {kind: "revise", runId: r1.value.run, snapshotId: `${r1.value.run}:v0`, version: 1},
            instruction: "对话再冲一点",
            cut: false,
            polished: false,
            used: false,
            active: false,
        });
        expect(b3).toMatchObject({
            version: 3,
            runId: r3.value.run,
            opening: "夜里落了一场细雨，窗玻璃上挂着斜斜的水痕。",
            origin: {kind: "beats"},
            cut: true,
            polished: false,
            used: false,
            active: false,
        });
        expect(b4).toMatchObject({
            version: 4,
            runId: r4.value.run,
            opening: "清晨的雾气贴着玻璃窗，桌面只留着两只温热的牛奶杯。",
            origin: {kind: "beats"},
            cut: false,
            polished: true,
            used: false,
            active: false,
        });
        expect(b1!.createdAt).toBeLessThan(b2!.createdAt);
        expect(b2!.createdAt).toBeLessThan(b3!.createdAt);
        expect(b3!.createdAt).toBeLessThan(b4!.createdAt);
    });

    it("旧记录（commits.sqlite 没有新字段、也没有 writing_versions 表行）重启后照常可读、列出并原位换版", async () => {
        const s = await createScene();
        const ch = "manuscripts.binder/00001-旧章.md";
        await s.disk.writeRaw(ch, "---\ntitle: 旧章\n---\n\n作者前文一段。\n");

        const v1 = "旧版第一段在这里。\n\n旧版第二段在这里。";
        const v2 = "新版第一段在这里。\n\n新版第二段在这里。";
        s.host.model.queue(streamed([v1]), streamed([v2]));
        const r1 = await s.pipeline.start({project: "P", requestId: "old1", chapterId: "1", chapterPath: ch, outline: "细纲", targetWords: 1000, placement: "append"});
        if (!r1.ok) throw new Error(r1.detail);
        await s.workflow.settled(r1.value.run, new AbortController().signal);
        s.clock.advance(1000);
        const r2 = await s.pipeline.start({project: "P", requestId: "old2", chapterId: "1", chapterPath: ch, outline: "细纲", targetWords: 1000, placement: "append"});
        if (!r2.ok) throw new Error(r2.detail);
        await s.workflow.settled(r2.value.run, new AbortController().signal);

        const c1 = await s.pipeline.commitDraft({project: "P", runId: r1.value.run, chapterId: "1", chapterPath: ch, snapshotId: `${r1.value.run}:v0`});
        expect(c1.ok).toBe(true);

        // 模拟老版本 commits.sqlite：删除 writing_versions 里的记录，并把 writing_commits 里的 receipt_json 剥回老格式（无 landedText / batchId）。
        s.pipeline.dispose();
        const db = new Database(join(s.stateRoot, "writing", "commits.sqlite"));
        db.run("DELETE FROM writing_versions");
        const rows = db.query<{commit_id: string; receipt_json: string}, []>("SELECT commit_id, receipt_json FROM writing_commits").all();
        for (const row of rows) {
            const parsed = JSON.parse(row.receipt_json) as Record<string, unknown>;
            delete parsed["landedText"];
            delete parsed["batchId"];
            delete parsed["beforeTail"];
            delete parsed["afterHead"];
            delete parsed["joinedPrefix"];
            delete parsed["priorOccurrences"];
            db.run("UPDATE writing_commits SET receipt_json = ? WHERE commit_id = ?", [JSON.stringify(parsed), row.commit_id]);
        }
        db.close();

        const reopened = s.makePipeline();
        cleanups.push(async () => reopened.dispose());

        const listed = await reopened.listVersions("P", "1", ch);
        expect(listed.ok).toBe(true);
        if (!listed.ok) throw new Error(listed.detail);
        expect(listed.value).toHaveLength(2);
        expect(listed.value[0]).toMatchObject({version: 1, runId: r1.value.run, used: true, active: true, editedInChapter: false});
        expect(listed.value[1]).toMatchObject({version: 2, runId: r2.value.run, used: false, active: false});

        // 旧记录也能原位换版，作者前文不丢！
        const sw = await reopened.commitDraft({
            project: "P", runId: r2.value.run, chapterId: "1", chapterPath: ch, snapshotId: `${r2.value.run}:v0`,
            mode: "switch", expectedBaselineHash: await s.disk.hashOf(ch),
        });
        expect(sw.ok).toBe(true);
        const body = splitChapter(await s.disk.readRaw(ch)).body;
        expect(body).toContain("作者前文一段。");
        expect(body).toContain("新版第一段在这里。");
        expect(body).not.toContain("旧版第一段在这里。");
    });

    it("半截续写批次隔离：先用半截 V1，再“继续写正文”出 V2a 与 V2b，用 V2a 接在 V1 后，换成 V2b 只原位换掉 V2a、V1 一字不动", async () => {
        const s = await createScene();
        const ch = "manuscripts.binder/00004-续写.md";
        await s.disk.writeRaw(ch, "---\ntitle: 续写\n---\n\n");

        const v1 = "前半段第一句甲乙丙丁。\n\n前半段第二句戊己庚辛。";
        const v2a = "后半段甲版第一句。\n\n后半段甲版第二句。";
        const v2b = "后半段乙版第一句。\n\n后半段乙版第二句。";
        s.host.model.queue(streamed([v1]), streamed([v2a]), streamed([v2b]));

        const r1 = await s.pipeline.start({project: "P", requestId: "cont-1", chapterId: "4", chapterPath: ch, outline: "细纲", targetWords: 1000, placement: "append"});
        if (!r1.ok) throw new Error(r1.detail);
        await s.workflow.settled(r1.value.run, new AbortController().signal);
        expect((await s.pipeline.commitDraft({project: "P", runId: r1.value.run, chapterId: "4", chapterPath: ch, snapshotId: `${r1.value.run}:v0`})).ok).toBe(true);

        // 继续写正文：新开一批（不替换 V1，接在 V1 后面）。
        s.clock.advance(1000);
        const r2a = await s.pipeline.start({project: "P", requestId: "cont-2a", chapterId: "4", chapterPath: ch, outline: "细纲", targetWords: 1000, placement: "append"});
        if (!r2a.ok) throw new Error(r2a.detail);
        await s.workflow.settled(r2a.value.run, new AbortController().signal);

        s.clock.advance(1000);
        const r2b = await s.pipeline.start({
            project: "P", requestId: "cont-2b", chapterId: "4", chapterPath: ch, outline: "细纲", targetWords: 1000, placement: "append",
            alternativeOf: {run: r2a.value.run},
        });
        if (!r2b.ok) throw new Error(r2b.detail);
        await s.workflow.settled(r2b.value.run, new AbortController().signal);

        expect((await s.pipeline.commitDraft({project: "P", runId: r2a.value.run, chapterId: "4", chapterPath: ch, snapshotId: `${r2a.value.run}:v0`})).ok).toBe(true);
        const afterV2a = splitChapter(await s.disk.readRaw(ch)).body;
        expect(afterV2a).toContain("前半段第一句甲乙丙丁。");
        expect(afterV2a).toContain("后半段甲版第一句。");

        // 换成 V2b：只换掉 V2a，V1 一字不动！
        const sw = await s.pipeline.commitDraft({
            project: "P", runId: r2b.value.run, chapterId: "4", chapterPath: ch, snapshotId: `${r2b.value.run}:v0`,
            mode: "switch", expectedBaselineHash: await s.disk.hashOf(ch),
        });
        expect(sw.ok).toBe(true);
        const afterV2b = splitChapter(await s.disk.readRaw(ch)).body;
        expect(afterV2b).toContain("前半段第一句甲乙丙丁。");
        expect(afterV2b).toContain("前半段第二句戊己庚辛。");
        expect(afterV2b).toContain("后半段乙版第一句。");
        expect(afterV2b).not.toContain("后半段甲版第一句。");

        // 作者改动 V2b 段内字、V1 保持未改：切回 V2a 必须报 draft-edited，绝不悄悄去换 V1。
        const editedV2b = (await s.disk.readRaw(ch)).replace("后半段乙版第一句。", "后半段乙版作者改过的第一句。");
        await s.disk.writeRaw(ch, editedV2b);
        const blocked = await s.pipeline.commitDraft({
            project: "P", runId: r2a.value.run, chapterId: "4", chapterPath: ch, snapshotId: `${r2a.value.run}:v0`,
            mode: "switch", expectedBaselineHash: await s.disk.hashOf(ch),
        });
        expect(blocked.ok).toBe(false);
        if (!blocked.ok) expect(blocked.code).toBe("draft-edited");
        expect(await s.disk.readRaw(ch)).toBe(editedV2b);
    });
});

describe("能力 2：留得住（按章至少 8 版、在用版永留、总上限封顶、别流程不变）", () => {
    it("写完别的章超过 10 次后，第 1 章仍保留至少 8 版且更早的在用版永不被清；总上限拦住无限增长；非写作流程仍只留 10 条", async () => {
        const s = await createScene({maxKeptPerProject: 24});
        const ch1 = "manuscripts.binder/00001-第一章.md";
        await s.disk.writeRaw(ch1, "---\ntitle: 第一章\n---\n\n");

        // 第 1 章写 10 版，用第 1 版（最老的一版，早于最近 8 版）。
        const ch1Runs: string[] = [];
        for (let i = 1; i <= 10; i++) {
            s.clock.advance(1000);
            s.host.model.queue(streamed([`第一章第${String(i)}版内容段落一。\n\n第一章第${String(i)}版内容段落二。`]));
            const res = await s.pipeline.start({project: "P", requestId: `c1-${String(i)}`, chapterId: "1", chapterPath: ch1, outline: "细纲", targetWords: 1000, placement: "append"});
            if (!res.ok) throw new Error(res.detail);
            await s.workflow.settled(res.value.run, new AbortController().signal);
            ch1Runs.push(res.value.run);
        }
        const adopted = await s.pipeline.commitDraft({project: "P", runId: ch1Runs[0]!, chapterId: "1", chapterPath: ch1, snapshotId: `${ch1Runs[0]!}:v0`});
        expect(adopted.ok).toBe(true);

        // 再去写第 2 章 12 版、第 3 章 12 版（总数 34 > maxKeptPerProject=24，且远超旧上限 10）。
        for (const chNum of ["2", "3"]) {
            const path = `manuscripts.binder/0000${chNum}-第${chNum}章.md`;
            await s.disk.writeRaw(path, `---\ntitle: 第${chNum}章\n---\n\n`);
            for (let i = 1; i <= 12; i++) {
                s.clock.advance(1000);
                s.host.model.queue(streamed([`第${chNum}章第${String(i)}版内容段落一。\n\n第${chNum}章第${String(i)}版内容段落二。`]));
                const res = await s.pipeline.start({project: "P", requestId: `c${chNum}-${String(i)}`, chapterId: chNum, chapterPath: path, outline: "细纲", targetWords: 1000, placement: "append"});
                if (!res.ok) throw new Error(res.detail);
                await s.workflow.settled(res.value.run, new AbortController().signal);
            }
        }

        // 第 1 章：在用的第 1 版永远留着，且最近 8 版（第 3–10 版）都在！
        const ch1List = await s.pipeline.listVersions("P", "1", ch1);
        expect(ch1List.ok).toBe(true);
        if (!ch1List.ok) throw new Error(ch1List.detail);
        const keptCh1Ids = new Set(ch1List.value.map((v) => v.runId));
        expect(keptCh1Ids.has(ch1Runs[0]!)).toBe(true);
        for (const recent of ch1Runs.slice(-8)) expect(keptCh1Ids.has(recent)).toBe(true);
        // 版号稳定不漂移：第 10 版依然是 version 10。
        expect(ch1List.value.find((v) => v.runId === ch1Runs[9]!)?.version).toBe(10);

        // 总量上限生效：全书非受保护的已结束写作运行不超过 24 条（加上 1 条受保护的在用版最多 25 条）。
        const allRuns = await s.workflow.list("P");
        expect(allRuns.ok).toBe(true);
        if (!allRuns.ok) throw new Error(allRuns.detail);
        const writingEnded = allRuns.value.filter((r) => r.flow.startsWith("nbook.writing.") && r.endedAt !== null);
        expect(writingEnded.length).toBeLessThanOrEqual(25);

        // 别的非写作流程仍按旧规则只留最近 10 条。
        const otherFlow: FlowDefinition = {
            id: "nbook.writing.other-test-flow",
            version: 1,
            title: {"zh-CN": "普通流程", "en-US": "Other"},
            phases: {},
            asks: {},
            steps: {},
            run: async () => "ok",
        };
        const unreg = s.workflow.register(otherFlow);
        try {
            for (let i = 1; i <= 14; i++) {
                s.clock.advance(1000);
                const r = await s.workflow.start({flow: otherFlow.id, project: "P", requestId: `o-${String(i)}`, concurrencyKey: `k-${String(i)}`, input: {}});
                if (!r.ok) throw new Error(r.detail);
                await s.workflow.settled(r.value.run, new AbortController().signal);
            }
            const listed = await s.workflow.list("P");
            expect(listed.ok).toBe(true);
            if (!listed.ok) throw new Error(listed.detail);
            expect(listed.value.filter((r) => r.flow === otherFlow.id)).toHaveLength(10);
        } finally {
            unreg();
        }
    });
});

describe("能力 4：换版以后节拍经既有 writing.record 自动重对", () => {
    it("用第 1 版（含 B1+B2）后换成第 2 版（含 B1+B3、不含 B2），B2 退回未写，B1 与 B3 标上；再换回第 1 版，B3 退回、B1+B2 标上", async () => {
        const dir = join(tmpRoot, `record-switch-${String(++seq)}`);
        const bookDir = join(dir, "book");
        const stateRoot = join(dir, "state");
        await mkdir(bookDir, {recursive: true});
        const chPath = "manuscripts.binder/00001-章.md";
        const book = new Book(["1"]);
        const b1 = book.beat("1", "星瑾推回银行卡", 1);
        const b2 = book.beat("1", "星瑕发现魔偶掉出来", 2);
        const b3 = book.beat("1", "周姨从门缝塞进旧信", 3);

        const host = await workflowWorld(join(dir, "world"), {clock: book.clock});
        const projects: typeof host.projects.service = {
            ...host.projects.service,
            resolve: async (ref) => {
                const res = await host.projects.service.resolve(ref);
                return res.ok && res.value !== null && res.value.id === "P" ? {ok: true, value: {...res.value, path: bookDir}} : res;
            },
        };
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

        // 把 Book 的磁盘和 files 服务接在一起，让写作管线和记账共用同一份正文。
        const files = {
            read: async (address: string) => {
                const text = book.read(address);
                return text === null
                    ? {ok: false as const, code: "not-found" as const, detail: address}
                    : {ok: true as const, value: {bytes: new TextEncoder().encode(text), baseline: {hash: createHash("sha256").update(text).digest("hex")}}};
            },
            list: async () => ({ok: true as const, value: {entries: [{name: "00001-章.md", kind: "file" as const}]}}),
            group: async (_opt: unknown, use: (scoped: unknown, g: {readonly id: string}) => Promise<unknown>) => await use({
                write: async (_addr: string, text: string) => {
                    book.write("1", splitChapter(text).body);
                    return {ok: true as const, value: {bytes: new TextEncoder().encode(text), baseline: {hash: createHash("sha256").update(text).digest("hex")}}};
                },
            }, {id: "g-1"}),
        } as unknown as WorkspaceFiles;

        const pipeline = new WritingPipelineCore({
            workflow, projects, models: host.model.service.port(), files, plotBrief: null, stateRoot, now: () => book.clock.now(),
        });
        const recorder = new ChapterRecorder({
            workflow, models: host.model.service.port(), files, world: book.remote(), clock: book.clock,
            storePath: join(stateRoot, "writing", "matches.sqlite"),
            draftText: async (project, run, snapshotId) => {
                const found = await pipeline.inspectSnapshot(project, run, snapshotId);
                return found.ok ? found.value.snapshot.text : "";
            },
            accepted: async (project) => {
                const found = await pipeline.acceptedDrafts(project);
                return found.ok ? found.value : [];
            },
            report: () => undefined,
        });
        const stopListen = pipeline.onAccepted((receipt) => void recorder.acceptedDraft(receipt));
        const closeWindow = recorder.open("P");
        cleanups.push(async () => {
            closeWindow();
            stopListen();
            recorder.dispose();
            pipeline.dispose();
            await host.close();
        });

        // 记账模型按正文里出现的关键句老实回答。
        host.model.fallback = (request, ...rest) => {
            const prompt = JSON.stringify(request).replaceAll("\\n", "\n");
            const paragraphs = [...prompt.matchAll(/^\[(\d+)\] (.*)$/gmu)].map((m) => ({at: Number(m[1]), text: m[2]!}));
            const rows: object[] = [];
            for (const [, code, desc] of prompt.matchAll(/^(B\d+) ([^\n]+)/gmu)) {
                const key = desc!.includes("银行卡") ? "银行卡" : desc!.includes("魔偶") ? "魔偶" : "旧信";
                const hit = paragraphs.find((p) => p.text.includes(key));
                rows.push(hit === undefined ? {beat: code, written: false} : {beat: code, at: hit.at, quote: hit.text});
            }
            return streamed([rows.map((r) => JSON.stringify(r)).join("\n")])(request, ...rest);
        };

        const v1 = "清晨餐桌上，星瑾把那张银行卡推了回来。\n\n抽屉没关严，星瑕发现魔偶掉出来躺在地上。";
        const v2 = "星瑾冷着脸把银行卡磕在水杯旁推了回来。\n\n楼道门缝底下忽然滑进一封周姨送来的旧信。";
        host.model.queue(streamed([v1]), streamed([v2]));
        const r1 = await pipeline.start({project: "P", requestId: "rec-v1", chapterId: "1", chapterPath: chPath, outline: "细纲", targetWords: 1000, placement: "append"});
        if (!r1.ok) throw new Error(r1.detail);
        await workflow.settled(r1.value.run, new AbortController().signal);
        const r2 = await pipeline.start({project: "P", requestId: "rec-v2", chapterId: "1", chapterPath: chPath, outline: "细纲", targetWords: 1000, placement: "append"});
        if (!r2.ok) throw new Error(r2.detail);
        await workflow.settled(r2.value.run, new AbortController().signal);

        const waitBeats = async (expected: readonly string[]): Promise<void> => {
            await waitUntil("节拍同步完成", () => {
                book.clock.advance(50);
                return JSON.stringify(book.written()) === JSON.stringify([...expected].sort());
            }, {timeoutMs: 8_000, intervalMs: 5});
        };

        // 采纳第 1 版：B1 + B2 标为已写。
        const c1 = await pipeline.commitDraft({project: "P", runId: r1.value.run, chapterId: "1", chapterPath: chPath, snapshotId: `${r1.value.run}:v0`});
        expect(c1.ok).toBe(true);
        await waitBeats([b1, b2]);

        // 换成第 2 版：B2 退回未写，B1 + B3 标为已写！
        const hash1 = createHash("sha256").update(book.read(`projects://P/${chPath}`)!).digest("hex");
        const sw2 = await pipeline.commitDraft({project: "P", runId: r2.value.run, chapterId: "1", chapterPath: chPath, snapshotId: `${r2.value.run}:v0`, mode: "switch", expectedBaselineHash: hash1});
        expect(sw2.ok).toBe(true);
        await waitBeats([b1, b3]);

        // 换回第 1 版：B3 退回未写，B1 + B2 重新标为已写！
        const hash2 = createHash("sha256").update(book.read(`projects://P/${chPath}`)!).digest("hex");
        const sw1 = await pipeline.commitDraft({project: "P", runId: r1.value.run, chapterId: "1", chapterPath: chPath, snapshotId: `${r1.value.run}:v0`, mode: "switch", expectedBaselineHash: hash2});
        expect(sw1.ok).toBe(true);
        await waitBeats([b1, b2]);
    });
});

describe("能力 5：写前交代一句（带进提示词、过保密检查、未写时逐字相同）", () => {
    it("未写交代（省略或空白）时发给写手的提示词逐字相同；写正常交代时随提示词发出；触碰绝密设定时整条扣下零泄漏", async () => {
        const w = new PlotWorld(["ch1", "ch2"]);
        const [guard, butler] = [w.person("卫兵"), w.person("管家")];
        const secret = w.point("管家是黑衣幕后真凶", butler, {保密: "topSecret", 表现: "神色如常"});
        w.change(inChapter("ch1"), {patches: [addRow(butler, secret, {程度: "knows"})]});
        w.change(inChapter("ch2"), {kind: "plan", text: "卫兵在雨夜盘问管家", cast: [{who: guard, role: "present"}, {who: butler, role: "present"}]});

        const digest = (text: string) => createHash("sha256").update(text).digest("hex");
        const plotBrief: PlotPipelineBriefPort = {
            fetchPipelineBrief: async ({chapter, title, outline, rest, targetWords, writingInstruction}) => {
                const res = composePipelineBrief({
                    view: w.view(), chapter, title, outline, rest, targetWords, pluginVersion: "test", digest,
                    ...(writingInstruction === undefined ? {} : {writingInstruction}),
                });
                if (typeof res === "string") return null;
                return {
                    text: res.text,
                    invariants: res.invariants,
                    beats: res.beats,
                    ...(res.writingInstructionWithheld === true ? {writingInstructionWithheld: true} : {}),
                };
            },
        };

        const s = await createScene({plotBrief});
        const ch = "manuscripts.binder/00002-夜查.md";
        await s.disk.writeRaw(ch, "");

        const sent: Array<{readonly system: string; readonly user: string}> = [];
        s.host.model.fallback = (request, ...rest) => {
            sent.push({system: request.system, user: JSON.stringify(request.messages)});
            return streamed(["雨夜里灯笼微晃，卫兵拦住了停在廊下的管家。\n\n管家只轻轻拂去袖口雨水。"])(request, ...rest);
        };

        // 1. 不带 instruction
        const rNone = await s.pipeline.start({project: "P", requestId: "inst-none", chapterId: "ch2", chapterPath: ch, targetWords: 1200, placement: "append"});
        if (!rNone.ok) throw new Error(rNone.detail);
        await s.workflow.settled(rNone.value.run, new AbortController().signal);

        // 2. 纯空白 instruction —— 发出内容必须与不带逐字相同！
        const rBlank = await s.pipeline.start({project: "P", requestId: "inst-blank", chapterId: "ch2", chapterPath: ch, targetWords: 1200, placement: "append", instruction: "   \n  "});
        if (!rBlank.ok) throw new Error(rBlank.detail);
        await s.workflow.settled(rBlank.value.run, new AbortController().signal);
        expect(sent[1]).toEqual(sent[0]);

        // 3. 正常交代一句 —— 随提示词一起发出
        const rGood = await s.pipeline.start({project: "P", requestId: "inst-good", chapterId: "ch2", chapterPath: ch, targetWords: 1200, placement: "append", instruction: "多写短句对白，节奏紧凑"});
        if (!rGood.ok) throw new Error(rGood.detail);
        await s.workflow.settled(rGood.value.run, new AbortController().signal);
        expect(sent[2]!.user).toContain("多写短句对白，节奏紧凑");

        // 4. 触碰绝密设定名 —— 过现有保密关卡，整条扣下，写手提示词零命中，并在版本信息中标明 instructionWithheld
        const rSecret = await s.pipeline.start({project: "P", requestId: "inst-secret", chapterId: "ch2", chapterPath: ch, targetWords: 1200, placement: "append", instruction: "注意别暴露管家是黑衣幕后真凶"});
        if (!rSecret.ok) throw new Error(rSecret.detail);
        await s.workflow.settled(rSecret.value.run, new AbortController().signal);
        expect(sent[3]!.system).not.toContain("管家是黑衣幕后真凶");
        expect(sent[3]!.user).not.toContain("管家是黑衣幕后真凶");
        expect(sent[3]).toEqual(sent[0]);

        const listed = await s.pipeline.listVersions("P", "ch2", ch);
        expect(listed.ok).toBe(true);
        if (!listed.ok) throw new Error(listed.detail);
        expect(listed.value.find((v) => v.runId === rGood.value.run)).toMatchObject({instruction: "多写短句对白，节奏紧凑", instructionWithheld: false});
        expect(listed.value.find((v) => v.runId === rSecret.value.run)).toMatchObject({instruction: "注意别暴露管家是黑衣幕后真凶", instructionWithheld: true});
    });
});
