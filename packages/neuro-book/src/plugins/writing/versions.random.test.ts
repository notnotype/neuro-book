/**
 * 多版本写作与原位换版的固定种子随机防丢字测试（docs/specs/writing/pipeline.md 验收场景 18）：
 * 随机穿插写、停（半截）、再写（按节拍 / 照旧版改）、用、换、撤回、作者在段内段外改字、改章名/挪卷、重启、写失败、中途断电与两窗口并发换版。
 * 每步独立校验：
 * 1. 作者自己打在段前段后的字与 frontmatter 一个不少、逐字保真；
 * 2. 磁盘上不出现两份重复稿，同批版本最多有一份落在正文里；
 * 3. 撤回（模拟编辑器单步 Ctrl+Z 或历史回滚）后逐字节还原；
 * 4. 磁盘、操作历史与收下登记三处一致，`listVersions` 反映真实在用版与改过标记。
 */

import {afterAll, beforeAll, describe, expect, test} from "bun:test";
import {createHash} from "node:crypto";
import {mkdir, readFile, readdir, rename, rm, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import type {WorkspaceFiles} from "nbook/plugins/files/shared/contracts";
import {workflowHostKey} from "nbook/plugins/workflow/shared/contracts";
import type {WorkflowHost} from "nbook/plugins/workflow/shared/contracts";
import {streamed} from "nbook/plugins/workflow/testing/model";
import type {Reply} from "nbook/plugins/workflow/testing/model";
import {workflowWorld} from "nbook/plugins/workflow/testing/world";

import {WritingPipelineCore} from "./backend/pipeline";
import {draftMarkdown, splitChapter} from "./shared/landing";

/** `NB_VERSIONS_SEED` 重放一局；`NB_VERSIONS_GAMES` 与 `NB_VERSIONS_FIRST` 可临时放大种子网。 */
const GAMES = Number(process.env["NB_VERSIONS_GAMES"] ?? 14);
const FIRST = Number(process.env["NB_VERSIONS_FIRST"] ?? 1);
const STEPS = 28;
const HEAD = "---\ntitle: 旧信浮现\n---\n\n";
const WORDS = "风云雷电霜雪雾露江河湖海溪涧泉瀑松柏桃李杏梅兰菊门窗桥井灯船楼巷院塔檐廊帘席琴棋书画茶酒刀剑弓箭旗鼓钟铃";

function rng(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let v = Math.imul(state ^ (state >>> 15), 1 | state);
        v = (v + Math.imul(v ^ (v >>> 7), 61 | v)) ^ v;
        return ((v ^ (v >>> 14)) >>> 0) / 4_294_967_296;
    };
}

function makeParagraph(tag: string, seed: number): string {
    const next = rng(seed);
    const body = Array.from({length: 22}, () => WORDS[Math.floor(next() * WORDS.length)]!).join("");
    return `${tag}${body}。`;
}

function makeDraft(versionSeq: number, seed: number, sharedOpening?: string): string {
    const p1 = sharedOpening ?? makeParagraph(`【稿${String(versionSeq)}-首】`, seed * 31 + 1);
    const p2 = makeParagraph(`【稿${String(versionSeq)}-中】`, seed * 31 + 2);
    const p3 = makeParagraph(`【稿${String(versionSeq)}-尾】`, seed * 31 + 3);
    return `${p1}\n\n${p2}\n\n${p3}`;
}

interface DiskHistoryEntry {
    readonly groupId: string;
    readonly before: string | null;
    readonly after: string;
}

class RealBookDisk {
    writes = 0;
    failWrite = false;
    dieBeforeWrite = false;
    dieAfterWrite = false;
    readonly history: DiskHistoryEntry[] = [];
    readonly files: WorkspaceFiles;

    constructor(private readonly bookDir: string) {
        const pathOf = (address: string): string => join(this.bookDir, address.replace("projects://P/", ""));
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
        this.files = {
            read,
            list,
            group: async (_options: unknown, use: (scoped: unknown, group: {readonly id: string}) => Promise<unknown>) => {
                const groupId = `hist-${String(this.history.length + 1)}`;
                return await use({
                    write: async (address: string, text: string, {expect: wanted}: {readonly expect: "absent" | {readonly hash: string}}) => {
                        const now = await read(address);
                        const nowHash = now.ok ? now.value.baseline.hash : "absent";
                        const expectedHash = wanted === "absent" ? "absent" : wanted.hash;
                        if (nowHash !== expectedHash) return {ok: false, code: "conflict", detail: address};
                        if (this.failWrite) return {ok: false, code: "io-error", detail: "injected write failure"};
                        if (this.dieBeforeWrite) throw new Error("power loss before write");
                        const before = now.ok ? new TextDecoder().decode(now.value.bytes) : null;
                        await mkdir(dirname(pathOf(address)), {recursive: true});
                        await writeFile(pathOf(address), text);
                        this.writes += 1;
                        this.history.push({groupId, before, after: text});
                        if (this.dieAfterWrite) throw new Error("power loss after write");
                        return await read(address);
                    },
                }, {id: groupId});
            },
        } as unknown as WorkspaceFiles;
    }

    async rawText(relPath: string): Promise<string> {
        return await readFile(join(this.bookDir, relPath), "utf8");
    }

    async hash(relPath: string): Promise<string> {
        const bytes = await readFile(join(this.bookDir, relPath));
        return createHash("sha256").update(bytes).digest("hex");
    }

    async authorWrite(relPath: string, text: string): Promise<void> {
        await mkdir(dirname(join(this.bookDir, relPath)), {recursive: true});
        await writeFile(join(this.bookDir, relPath), text);
    }

    async renameChapter(fromRel: string, toRel: string): Promise<void> {
        await mkdir(dirname(join(this.bookDir, toRel)), {recursive: true});
        await rename(join(this.bookDir, fromRel), join(this.bookDir, toRel));
    }
}

interface GeneratedVersion {
    readonly runId: string;
    readonly snapshotId: string;
    readonly text: string;
    readonly md: string;
    readonly cut: boolean;
    readonly version: number;
}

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

const stats = {cut: 0, switched: 0, editedGuard: 0, editedConfirmed: 0, undone: 0, renamed: 0, faultRecovered: 0, concurrent: 0};
let tmpRoot = "";

beforeAll(async () => {
    tmpRoot = await createTestTmpRoot("nbook-writing", "versions-random");
});

afterAll(async () => {
    if (tmpRoot !== "") await rm(tmpRoot, {recursive: true, force: true});
});

async function runGame(seed: number, dir: string): Promise<void> {
    const next = rng(seed);
    const pick = <T>(arr: readonly T[]): T => arr[Math.floor(next() * arr.length)]!;
    const chance = (p: number): boolean => next() < p;

    const bookDir = join(dir, "book");
    const stateRoot = join(dir, "state");
    let chapterPath = "manuscripts.binder/00001-初稿.md";
    const chapterId = "1";
    const disk = new RealBookDisk(bookDir);
    const clock = new ManualClock();
    clock.advance(1_700_000_000_000);

    const initialAuthorBefore = makeParagraph("【作者前文-0】", seed * 1000 + 1);
    await disk.authorWrite(chapterPath, `${HEAD}${initialAuthorBefore}\n`);

    const host = await workflowWorld(join(dir, "world"), {clock});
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

    const makePipeline = (): WritingPipelineCore => new WritingPipelineCore({
        workflow,
        projects,
        models: host.model.service.port(),
        files: disk.files,
        plotBrief: null,
        stateRoot,
        now: () => clock.now(),
    });
    let pipeline = makePipeline();

    const authorBefore: string[] = [initialAuthorBefore];
    const authorAfter: string[] = [];
    const versions: GeneratedVersion[] = [];
    const undoStack: Array<{
        readonly text: string;
        readonly active: GeneratedVersion | null;
        readonly edited: boolean;
        readonly before: readonly string[];
        readonly after: readonly string[];
    }> = [];
    const pushUndo = (text: string): void => {
        undoStack.push({text, active, edited: editedInside, before: [...authorBefore], after: [...authorAfter]});
    };
    let active: GeneratedVersion | null = null;
    let editedInside = false;
    let reqSeq = 0;
    let authorSeq = 1;
    let renameSeq = 1;

    const verifyInvariants = async (stepLabel: string): Promise<void> => {
        const raw = await disk.rawText(chapterPath);
        const {head, body} = splitChapter(raw);

        // 1. frontmatter 逐字不丢、不变。
        expect({seed, stepLabel, head}).toEqual({seed, stepLabel, head: HEAD});

        // 2. 作者自己写在段前段后的字，一个不少！
        for (const para of authorBefore) {
            expect({seed, stepLabel, missingBefore: !body.includes(para), para}).toEqual({seed, stepLabel, missingBefore: false, para});
        }
        for (const para of authorAfter) {
            expect({seed, stepLabel, missingAfter: !body.includes(para), para}).toEqual({seed, stepLabel, missingAfter: false, para});
        }

        // 3. 稿不出现两份：任何一版全文最多出现一次，且同批非子串版本同时完整出现在正文里的至多一份。
        const present = versions.filter((v) => {
            const count = body.split(v.md).length - 1;
            expect({seed, stepLabel, version: v.version, count}).toEqual({seed, stepLabel, version: v.version, count: Math.min(1, count)});
            return count === 1;
        });
        const independent = present.filter((v) => !present.some((other) => other !== v && other.md.includes(v.md)));
        expect({seed, stepLabel, wholeCount: independent.length}).toEqual({seed, stepLabel, wholeCount: Math.min(1, independent.length)});

        // 4. listVersions 与磁盘、登记一致。
        const listed = await pipeline.listVersions("P", chapterId, chapterPath);
        expect({seed, stepLabel, ok: listed.ok}).toEqual({seed, stepLabel, ok: true});
        if (listed.ok) {
            const actives = listed.value.filter((item) => item.active);
            if (active === null) {
                expect({seed, stepLabel, activeCount: actives.length}).toEqual({seed, stepLabel, activeCount: 0});
            } else {
                expect({seed, stepLabel, activeRun: actives[0]?.runId, editedInChapter: actives[0]?.editedInChapter}).toEqual({
                    seed,
                    stepLabel,
                    activeRun: active.runId,
                    editedInChapter: editedInside,
                });
            }
        }
    };

    const generateVersion = async (opts: {readonly cut: boolean; readonly revise?: GeneratedVersion}): Promise<void> => {
        clock.advance(1000);
        const vSeq = versions.length + 1;
        // 故意有时和被改版本共用首段，检验不会误判 partly-there 或误删。
        const sharedOpening = opts.revise !== undefined && chance(0.4)
            ? opts.revise.md.split("\n\n")[0]
            : undefined;
        const rawDraft = makeDraft(vSeq, seed * 100 + vSeq, sharedOpening);
        const partial = rawDraft.split("\n\n")[0]!;
        let pushed: Promise<void> | null = null;
        if (opts.cut) {
            const gate = Promise.withResolvers<void>();
            pushed = gate.promise;
            host.model.queue(streamingHang(partial, gate.resolve));
        } else {
            host.model.queue(streamed([rawDraft]));
        }

        const anchorRun = opts.revise?.runId ?? active?.runId ?? versions[0]?.runId;
        const allRuns = await workflow.list("P");
        const stuck = allRuns.ok ? allRuns.value.find((r) => r.concurrencyKey === `writing:chapter:${chapterId}` && (r.state === "paused" || r.state === "failed" || r.state === "interrupted")) : undefined;
        const started = await pipeline.start({
            project: "P",
            requestId: `req-${String(++reqSeq)}`,
            chapterId,
            chapterPath,
            outline: "本章细纲：测试随机多版本防丢字。",
            targetWords: 1200,
            preset: "fast_single",
            placement: "append",
            ...(stuck === undefined ? {} : {supersede: stuck.run}),
            ...(opts.revise !== undefined
                ? {revises: {run: opts.revise.runId, snapshotId: opts.revise.snapshotId}, instruction: `照第${String(opts.revise.version)}版改`}
                : anchorRun !== undefined
                    ? {alternativeOf: {run: anchorRun}}
                    : {}),
        });
        if (!started.ok) {
            throw new Error(`start failed: ${started.code} ${started.detail}`);
        }
        const runId = started.value.run;
        if (opts.cut) {
            await pushed;
            await workflow.stop(runId);
            await workflow.settled(runId, new AbortController().signal);
        } else {
            await workflow.settled(runId, new AbortController().signal);
        }
        const got = await workflow.get(runId);
        if (!got.ok) throw new Error(got.detail);
        const snap = got.value.summary.snapshots.findLast((s) => s.gatePassed && s.status !== "rolled_back");
        if (snap === undefined) {
            // 若在首块推入前就停下，跳过此次空停。
            if (opts.cut) return;
            throw new Error(`expected snapshot for ${runId}`);
        }
        const inspected = await pipeline.inspectSnapshot("P", runId, snap.snapshotId);
        if (!inspected.ok) throw new Error(inspected.detail);
        const md = draftMarkdown(inspected.value.snapshot.text);
        const listed = await pipeline.listVersions("P", chapterId, chapterPath);
        const entry = listed.ok ? listed.value.find((item) => item.runId === runId) : undefined;
        if (inspected.value.snapshot.cut === true) stats.cut += 1;
        versions.push({
            runId,
            snapshotId: snap.snapshotId,
            text: inspected.value.snapshot.text,
            md,
            cut: inspected.value.snapshot.cut === true,
            version: entry?.version ?? versions.length + 1,
        });
    };

    try {
        // 先生成两版打底，确保后面各种用/换/改都能充分发生。
        await generateVersion({cut: false});
        await generateVersion({cut: false, revise: versions[0]});
        await verifyInvariants("init");

        for (let step = 1; step <= STEPS; step++) {
            clock.advance(1000);
            const r = next();
            const stepLabel = `step-${String(step)}`;

            if (r < 0.16 && versions.length < 7) {
                // 写 / 停 / 再写
                const cut = chance(0.25);
                const revise = versions.length > 0 && chance(0.5) ? pick(versions) : undefined;
                await generateVersion({cut, revise});
                await verifyInvariants(`${stepLabel}:write(${cut ? "cut" : "full"})`);
                continue;
            }

            if (r < 0.34 && versions.length > 0) {
                // 用 / 换
                const target = pick(versions);
                const beforeRaw = await disk.rawText(chapterPath);
                const beforeHash = await disk.hash(chapterPath);
                const mode = active === null ? "adopt" : "switch";
                const res = await pipeline.commitDraft({
                    project: "P",
                    runId: target.runId,
                    chapterId,
                    chapterPath,
                    snapshotId: target.snapshotId,
                    mode,
                    expectedBaselineHash: beforeHash,
                });

                if (active !== null && active.runId === target.runId && !editedInside) {
                    // 同一版幂等返回，磁盘一字不变。
                    expect(res.ok).toBe(true);
                    expect(await disk.rawText(chapterPath)).toBe(beforeRaw);
                } else if (active !== null && editedInside) {
                    // 作者在段内改过字，未确认不许悄悄盖掉！
                    expect(res).toMatchObject({ok: false, code: "draft-edited"});
                    expect(await disk.rawText(chapterPath)).toBe(beforeRaw);
                    stats.editedGuard += 1;
                    if (chance(0.7)) {
                        // 作者确认覆盖段内修改：只换段内，段前段后作者的字一字不动。
                        const confirmed = await pipeline.commitDraft({
                            project: "P",
                            runId: target.runId,
                            chapterId,
                            chapterPath,
                            snapshotId: target.snapshotId,
                            mode: "switch",
                            replaceEdited: true,
                            expectedBaselineHash: beforeHash,
                        });
                        expect(confirmed.ok).toBe(true);
                        stats.editedConfirmed += 1;
                        pushUndo(beforeRaw);
                        active = target;
                        editedInside = false;
                    }
                } else {
                    expect(res.ok).toBe(true);
                    if (active !== null) stats.switched += 1;
                    pushUndo(beforeRaw);
                    active = target;
                    editedInside = false;
                }
                await verifyInvariants(`${stepLabel}:commit-or-switch`);
                continue;
            }

            if (r < 0.46 && undoStack.length > 0) {
                // 撤回（模拟编辑器一次 Ctrl+Z 并存盘），断言逐字节还原。
                const prev = undoStack.pop()!;
                await disk.authorWrite(chapterPath, prev.text);
                expect(await disk.rawText(chapterPath)).toBe(prev.text);
                stats.undone += 1;
                active = prev.active;
                editedInside = prev.edited;
                authorBefore.splice(0, authorBefore.length, ...prev.before);
                authorAfter.splice(0, authorAfter.length, ...prev.after);
                await verifyInvariants(`${stepLabel}:undo`);
                continue;
            }

            if (r < 0.60) {
                // 作者在段外改字（段前或段后插入新段落）
                const raw = await disk.rawText(chapterPath);
                pushUndo(raw);
                const {body} = splitChapter(raw);
                const newPara = makeParagraph(`【作者外-${String(++authorSeq)}】`, seed * 500 + authorSeq);
                if (chance(0.5)) {
                    authorBefore.unshift(newPara);
                    await disk.authorWrite(chapterPath, `${HEAD}${newPara}\n\n${body}`);
                } else {
                    authorAfter.push(newPara);
                    const sep = body.trim() === "" ? "" : body.endsWith("\n\n") ? "" : body.endsWith("\n") ? "\n" : "\n\n";
                    await disk.authorWrite(chapterPath, `${HEAD}${body}${sep}${newPara}\n`);
                }
                await verifyInvariants(`${stepLabel}:author-outside`);
                continue;
            }

            if (r < 0.72 && active !== null && !editedInside) {
                // 作者在当前在用稿的段内改字（改首段、中段或末段）
                const raw = await disk.rawText(chapterPath);
                const {body} = splitChapter(raw);
                const idx = body.indexOf(active.md);
                if (idx >= 0) {
                    const paras = active.md.split("\n\n");
                    const which = Math.floor(next() * paras.length);
                    paras[which] = `${paras[which]!.slice(0, 10)}作者手修${paras[which]!.slice(10)}`;
                    const nextBody = body.slice(0, idx) + paras.join("\n\n") + body.slice(idx + active.md.length);
                    pushUndo(raw);
                    await disk.authorWrite(chapterPath, HEAD + nextBody);
                    editedInside = true;
                }
                await verifyInvariants(`${stepLabel}:author-inside`);
                continue;
            }

            if (r < 0.80) {
                // 改章名 / 挪卷（保留章号 00001）
                const folder = chance(0.5) ? "manuscripts.binder" : `manuscripts.binder/卷${String((renameSeq % 3) + 1)}`;
                const nextPath = `${folder}/00001-改名${String(++renameSeq)}.md`;
                await disk.renameChapter(chapterPath, nextPath);
                chapterPath = nextPath;
                stats.renamed += 1;
                await verifyInvariants(`${stepLabel}:rename`);
                continue;
            }

            if (r < 0.88) {
                // 写失败或中途断电 + 重启恢复
                const others = versions.filter((v) => v.runId !== active?.runId);
                if (others.length > 0 && !editedInside) {
                    const target = pick(others);
                    const beforeRaw = await disk.rawText(chapterPath);
                    const beforeHash = await disk.hash(chapterPath);
                    const fault = pick(["fail", "die-before", "die-after"] as const);
                    if (fault === "fail") {
                        disk.failWrite = true;
                        const failed = await pipeline.commitDraft({project: "P", runId: target.runId, chapterId, chapterPath, snapshotId: target.snapshotId, mode: "switch", expectedBaselineHash: beforeHash});
                        disk.failWrite = false;
                        expect(failed.ok).toBe(false);
                        expect(await disk.rawText(chapterPath)).toBe(beforeRaw);
                    } else if (fault === "die-before") {
                        disk.dieBeforeWrite = true;
                        await expect(pipeline.commitDraft({project: "P", runId: target.runId, chapterId, chapterPath, snapshotId: target.snapshotId, mode: "switch", expectedBaselineHash: beforeHash})).rejects.toThrow();
                        disk.dieBeforeWrite = false;
                        pipeline.dispose();
                        pipeline = makePipeline();
                        await pipeline.recover("P");
                        expect(await disk.rawText(chapterPath)).toBe(beforeRaw);
                    } else {
                        disk.dieAfterWrite = true;
                        await expect(pipeline.commitDraft({project: "P", runId: target.runId, chapterId, chapterPath, snapshotId: target.snapshotId, mode: "switch", expectedBaselineHash: beforeHash})).rejects.toThrow();
                        disk.dieAfterWrite = false;
                        pipeline.dispose();
                        pipeline = makePipeline();
                        await pipeline.recover("P");
                        pushUndo(beforeRaw);
                        active = target;
                        editedInside = false;
                    }
                    stats.faultRecovered += 1;
                }
                await verifyInvariants(`${stepLabel}:fault-recover`);
                continue;
            }

            if (r < 0.94 && versions.length >= 2 && !editedInside) {
                // 两窗口同时换版：不同目标只成一次、同目标幂等只写一次。
                const candidates = versions.filter((v) => v.runId !== active?.runId);
                if (candidates.length >= 2) {
                    const [a, b] = [candidates[0]!, candidates[1]!];
                    const beforeRaw = await disk.rawText(chapterPath);
                    const beforeHash = await disk.hash(chapterPath);
                    const writesBefore = disk.writes;
                    const [ra, rb] = await Promise.all([
                        pipeline.commitDraft({project: "P", runId: a.runId, chapterId, chapterPath, snapshotId: a.snapshotId, mode: "switch", expectedBaselineHash: beforeHash}),
                        pipeline.commitDraft({project: "P", runId: b.runId, chapterId, chapterPath, snapshotId: b.snapshotId, mode: "switch", expectedBaselineHash: beforeHash}),
                    ]);
                    const okCount = Number(ra.ok) + Number(rb.ok);
                    expect({seed, stepLabel, okCount}).toEqual({seed, stepLabel, okCount: 1});
                    expect(disk.writes - writesBefore).toBe(1);
                    const winner = ra.ok ? a : b;
                    const loser = ra.ok ? rb : ra;
                    expect(loser).toMatchObject({ok: false, code: "baseline-changed"});
                    stats.concurrent += 1;
                    pushUndo(beforeRaw);
                    active = winner;
                    editedInside = false;
                }
                await verifyInvariants(`${stepLabel}:concurrent-switch`);
                continue;
            }

            // 重启
            pipeline.dispose();
            pipeline = makePipeline();
            await verifyInvariants(`${stepLabel}:restart`);
        }
    } finally {
        pipeline.dispose();
        await host.close();
    }
}

describe("多版本原位换版与防丢字（固定种子随机测试，场景 18）", () => {
    const single = process.env["NB_VERSIONS_SEED"];
    const seeds = single !== undefined ? [Number(single)] : Array.from({length: GAMES}, (_, i) => FIRST + i);

    for (const seed of seeds) {
        test(`种子 ${String(seed)}：写、停、用、换、撤回、段内外改字、改章名、重启、写失败与并发换版全过程不丢字不重稿`, async () => {
            await runGame(seed, join(tmpRoot, `game-${String(seed)}`));
        }, 30_000);
    }

    if (single === undefined) {
        test("随机覆盖检查：半截、换版、改过拦下与确认、撤回、改章名、故障恢复与并发换版均已真实触发", () => {
            expect(stats.cut).toBeGreaterThan(0);
            expect(stats.switched).toBeGreaterThan(0);
            expect(stats.editedGuard).toBeGreaterThan(0);
            expect(stats.editedConfirmed).toBeGreaterThan(0);
            expect(stats.undone).toBeGreaterThan(0);
            expect(stats.renamed).toBeGreaterThan(0);
            expect(stats.faultRecovered).toBeGreaterThan(0);
            expect(stats.concurrent).toBeGreaterThan(0);
        });
    }
});
