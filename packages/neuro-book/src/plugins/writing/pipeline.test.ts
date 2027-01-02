/**
 * `nbook.writing` 敏捷章节写作管线 P0 安全边界与行为回归测试
 * （docs/specs/writing/pipeline.md 输出 1–12、验收场景 1–4）：
 *
 * 覆盖：
 * 1. `.nbook/writing/notes-private.json` 全链路物理 0 出站、软链越界拦截、`composePipelineBrief` 去三栏自陈污染与未揭晓马甲真名遮挡；
 * 2. 四区缓存安全编译：`STYLE` 1..2 互容槽位校验、严肃章与审修零幽默注入、文风尺剥离长范文并携带 `scenePatch` 豁免、自适应 `reasoning.off` 输出预算与 `context-insufficient` 前置拦截；
 * 3. Level 0 与 Level 1 共同确定性硬门：截断稿、55 轮周期死循环稿、`rep12 >= 0.10` 复读稿、未闭合 `<think>` 泄漏稿全部以 `hard-gate-failed` 拦截且零后续审稿浪费；
 * 4. 单模型新手环境 `["fast", "main"]` 自动回退（显式锁角严格报 `role-unbound`）、宿主权威引文唯一性核销（歧义与幻觉过滤）、同一底稿邻段聚类（`<= 4` 段）+ `keepSpans` 逐字存活核验重试 + 倒序逐字节无损拼回 + 末版增量复核退化自动回退；
 * 5. 从既有 `v0` 快照前向 `refineFromSnapshot`、单一写者落稿（编辑器保存登记 vs 服务端受控分组提交 + `baseline-changed` 保护 + `history.latest` 认领撤回）、定稿后零后台静默体检、`commit-stale` 拦截与受限助手工具回执。
 */

import {Database} from "bun:sqlite";
import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {createHash} from "node:crypto";
import {existsSync} from "node:fs";
import {mkdir, readFile, readdir, rename, rm, symlink, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";

import {createConsoleExporterFactory, createConsoleFallback} from "@notnotype/nb-host/web";
import {createDiagnosticsPlugin, createDiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {ActivationContext, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import type {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {createRemoteNode} from "@notnotype/nb-runtime/remote";
import {createLinkPair} from "@notnotype/nb-runtime/remote/testing";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {createApplication} from "nbook/application";
import {definitionAt} from "nbook/manifest";
import {filesBackendPlugin} from "nbook/plugins/files/backend/plugin";
import {descriptor as filesDescriptor} from "nbook/plugins/files/plugin";
import type {WorkspaceFiles} from "nbook/plugins/files/shared/contracts";
import {historyProjectContract} from "nbook/plugins/history/shared/contracts";
import {modelsKey} from "nbook/plugins/models/shared/contracts";
import {composePipelineBrief} from "nbook/plugins/plot/core/brief";
import {addRow, chapter, PlotWorld} from "nbook/plugins/plot/testing/world";
import {settingsWorld} from "nbook/plugins/settings/testing/world";
import {tasksBackendPlugin} from "nbook/plugins/tasks/backend/plugin";
import {descriptor as tasksDescriptor} from "nbook/plugins/tasks/plugin";
import {workflowBackendPlugin} from "nbook/plugins/workflow/backend/plugin";
import {descriptor as workflowDescriptor} from "nbook/plugins/workflow/plugin";
import {workflowHostKey, WORKFLOW_TOOL_IDS} from "nbook/plugins/workflow/shared/contracts";
import type {FlowRunSummary, WorkflowHost} from "nbook/plugins/workflow/shared/contracts";
import {failed, hanging, replied, scriptedModel, streamed, truncated} from "nbook/plugins/workflow/testing/model";
import type {Reply, ScriptedModel} from "nbook/plugins/workflow/testing/model";
import {workflowWorld} from "nbook/plugins/workflow/testing/world";
import {killSpawnedProjects, projectHarness} from "nbook/server/testing/projects";
import type {ProjectHarness} from "nbook/server/testing/projects";
import {projectsKey, windowProjectKey} from "nbook/shared/projects";
import type {ProjectsService} from "nbook/shared/projects";

import {WritingPipelineCore} from "./backend/pipeline";
import type {PlotPipelineBriefPort} from "./backend/pipeline";
import {writingBackendPlugin} from "./backend/plugin";
import {descriptor as writingDescriptor} from "./plugin";
import {writingPipelineContract, writingPipelineKey} from "./shared/contracts";
import type {DraftCommittedReceipt, StartWritingInput, WritingPipelineService} from "./shared/contracts";
import {buildParagraphSpans, evaluateDeterministicHardGate} from "./shared/hard-gate";
import {buildAuthoritativeReviewVerdict, clusterTuneWindows} from "./shared/patcher";

let tmpRoot = "";
let seq = 0;
const cleanups: Array<() => Promise<void>> = [];
const harnesses: ProjectHarness[] = [];

beforeAll(async () => {
    tmpRoot = await createTestTmpRoot("nbook-writing", "pipeline");
});

afterEach(async () => {
    try {
        for (const close of cleanups.splice(0).reverse()) await close();
        for (const h of harnesses.splice(0)) {
            expect(await h.parent.stop()).toMatchObject({status: "closed"});
        }
    } finally {
        killSpawnedProjects();
    }
});

afterAll(async () => {
    if (tmpRoot !== "") await rm(tmpRoot, {recursive: true, force: true});
});

interface LightweightScene {
    readonly bookDir: string;
    readonly stateRoot: string;
    readonly projects: ProjectsService;
    readonly model: ScriptedModel;
    readonly workflow: WorkflowHost;
    readonly pipeline: WritingPipelineCore;
    /** 再开一个写作服务，接在同一个状态根与同一批运行上：等于应用重启。 */
    readonly restart: () => WritingPipelineCore;
    readonly disk: BookDisk;
    readonly clock: ManualClock;
}

/** 作品目录里的文件：真实磁盘上按哈希写。真的文件服务在“定稿”那条场景里跑，这里只要读与分组写。 */
interface BookDisk {
    readonly files: WorkspaceFiles;
    writes: number;
    /** 字节已经落盘、调用方还没收到结果时抛错：正好断电。 */
    dieAfterWrite: boolean;
    /** 还没碰文件就断电。 */
    dieBeforeWrite: boolean;
    afterWrite: () => void;
}

function bookDisk(bookDir: string): BookDisk {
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
            : {ok: true as const, value: {entries: entries.map((entry) => ({name: entry.name, kind: entry.isDirectory() ? "directory" : "file"}))}};
    };
    const disk: BookDisk = {
        writes: 0,
        dieAfterWrite: false,
        dieBeforeWrite: false,
        afterWrite: () => undefined,
        files: {
            read,
            list,
            group: async (_options: unknown, use: (scoped: unknown, group: {readonly id: string}) => Promise<unknown>) => await use({
                write: async (address: string, text: string, {expect: wanted}: {readonly expect: "absent" | {readonly hash: string}}) => {
                    const now = await read(address);
                    if ((now.ok ? now.value.baseline.hash : "absent") !== (wanted === "absent" ? "absent" : wanted.hash)) return {ok: false, code: "conflict", detail: address};
                    if (disk.dieBeforeWrite) throw new Error("the process is gone");
                    await mkdir(dirname(pathOf(address)), {recursive: true});
                    await writeFile(pathOf(address), text);
                    disk.writes += 1;
                    disk.afterWrite();
                    if (disk.dieAfterWrite) throw new Error("the process is gone");
                    return await read(address);
                },
            }, {id: `group-${String(disk.writes)}`}),
        } as unknown as WorkspaceFiles,
    };
    return disk;
}

async function createLightweightScene(options: {
    readonly plotBrief?: PlotPipelineBriefPort | null;
    readonly prepareBook?: (bookDir: string) => Promise<void>;
} = {}): Promise<LightweightScene> {
    seq += 1;
    const caseRoot = join(tmpRoot, `case-${String(seq)}`);
    const bookDir = join(caseRoot, "book");
    await mkdir(bookDir, {recursive: true});
    await options.prepareBook?.(bookDir);

    const model = scriptedModel();
    const unused = (): never => {
        throw new Error("unused project method");
    };
    const projects: ProjectsService = {
        list: unused,
        register: unused,
        create: unused,
        updateMetadata: unused,
        unregister: unused,
        resolve: async (ref) =>
            ref === "P" || ref === "book"
                ? {ok: true, value: {id: "P", name: "book", path: bookDir}}
                : {ok: true, value: null},
        readMetadata: async () => ({
            ok: true,
            metadata: {title: "《雪夜城门》", description: null, color: null, cover: null},
            problems: [],
        }),
        acquire: async (ref) =>
            ref === "P" || ref === "book"
                ? {
                    status: "acquired",
                    lease: {
                        id: "P",
                        name: "book",
                        generation: 1,
                        revoked: new AbortController().signal,
                        release: () => undefined,
                    },
                }
                : {status: "rejected", reason: "unknown-project", detail: "no book"},
    };

    const settings = await settingsWorld(
        join(caseRoot, "world"),
        [
            definitionAt("server", tasksDescriptor, tasksBackendPlugin),
            definitionAt("server", workflowDescriptor, workflowBackendPlugin),
        ],
        {
            hubCapabilities: [
                {id: "test.projects", key: projectsKey, create: () => projects},
                {id: "test.models", key: modelsKey, create: () => model.service},
            ],
        },
    );
    cleanups.push(async () => {
        for (const r of await settings.close()) expect(r.status).toBe("closed");
    });

    let workflowHost: WorkflowHost | null = null;
    const ownerPlugin: PluginDefinition = {
        id: "nbook.writing",
        entries: [
            defineEntry({
                id: "server",
                location: "server",
                dependencies: [{key: workflowHostKey}],
                activate: (ctx) => {
                    workflowHost = ctx.services.require(workflowHostKey);
                    return {};
                },
            }),
        ],
    };
    const scope = settings.hub.root.createChild("nbook.writing");
    expect(settings.hub.plugins.register(ownerPlugin, {scope}).status).toBe("accepted");
    expect((await settings.hub.plugins.activate({plugin: "nbook.writing", entry: "server"})).status).toBe("activated");

    const stateRoot = join(caseRoot, "world", "state");
    const disk = bookDisk(bookDir);
    let core: WritingPipelineCore | null = null;
    const restart = (): WritingPipelineCore => {
        core?.dispose();
        core = new WritingPipelineCore({
            workflow: workflowHost!,
            projects,
            models: model.service.port(),
            files: disk.files,
            plotBrief: options.plotBrief ?? null,
            stateRoot,
            now: () => settings.clock.now(),
        });
        return core;
    };
    cleanups.push(async () => core?.dispose());

    return {bookDir, stateRoot, projects, model, workflow: workflowHost!, pipeline: restart(), restart, disk, clock: settings.clock};
}

describe("Spec writing.pipeline 验收场景 1：私密备忘零出站、去自陈污染、遮挡承重墙与四区编译", () => {
    const PRIVATE_SENTINEL = "PRIVATE_SENTINEL_9981_TRUE_BOSS_IS_EMPEROR";
    const LONG_EXCERPT = "范文长句样本：屋檐下的冰棱滴着水，铜壶在炭火上发出细微的嘶鸣。".repeat(30);

    it("notes-private.json 全链路 0 命中，无三栏自陈，未揭晓绝密零泄漏，文风尺剥离长范文并带切风豁免，严肃章零幽默注入", async () => {
        // 构造真实剧情世界：卫兵视角盘问戴马甲“旅人”的“勇者”，管家持有未揭晓绝密“管家是凶手”。
        const plotWorld = new PlotWorld(["ch1", "ch2", "ch3", "ch4"]);
        const [guard, hero, butler] = [plotWorld.person("卫兵"), plotWorld.person("勇者"), plotWorld.person("管家")];
        const mask = plotWorld.person("旅人", {sameAs: hero});
        const trait = plotWorld.point("勇者左手有疤", hero, {保密: "secret"});
        const topSecretKiller = plotWorld.point("管家是凶手", butler, {保密: "topSecret", 表现: "神态恭谨"});
        plotWorld.change(chapter("ch2"), {
            patches: [addRow(hero, trait, {程度: "knows"}), addRow(butler, topSecretKiller, {程度: "knows"})],
        });
        plotWorld.change(chapter("ch4"), {
            kind: "plan",
            text: "卫兵在城门盘问戴兜帽的旅人，管家撑伞站在马车旁",
            cast: [{who: guard, role: "present"}, {who: hero, role: "present", as: mask}, {who: butler, role: "present"}],
        });

        const plotBriefPort: PlotPipelineBriefPort = {
            fetchPipelineBrief: async ({chapter: ch, outline, targetWords}) => {
                const res = composePipelineBrief({
                    view: plotWorld.view(),
                    chapter: ch,
                    outline,
                    targetWords,
                    pluginVersion: "test",
                    digest: (s) => `d:${String(s.length)}`,
                    instruction: {chapter: ch, version: "v1", pov: {kind: "entry", id: guard}, povMode: "limited"},
                });
                if (typeof res === "string") throw new Error(res);
                return {text: res.text, invariants: res.invariants};
            },
        };

        const scene = await createLightweightScene({
            plotBrief: plotBriefPort,
            prepareBook: async (bookDir) => {
                const writingDir = join(bookDir, ".nbook", "writing");
                await mkdir(join(writingDir, "style-overrides"), {recursive: true});
                await writeFile(join(writingDir, "charter.md"), "题材：历史\n基调：冷峻边城悬疑\n");
                await writeFile(
                    join(writingDir, "style-snapshot.md"),
                    [
                        "文风标签: COLD_HARD, NATURAL",
                        "## 立场",
                        "冷静克制的第三人称有限视角。",
                        "## 忌讳",
                        "- 心中五味杂陈 -> 改为具体动作停顿",
                        "## 范文",
                        `- ${LONG_EXCERPT}`,
                    ].join("\n"),
                );
                await writeFile(join(writingDir, "style-overrides", "ch4.md"), "本章临时切风：风雪夜盘问允许急促短句对答。");
                await writeFile(
                    join(writingDir, "notes-ai.json"),
                    JSON.stringify([{id: "n1", chapterId: "ch4", content: "AI便签：盘问时突出城门火把忽明忽暗"}]),
                );
                // 私密备忘：绝不允许任何一字节进入任何出站请求、缓存键、快照或回执！
                await writeFile(
                    join(writingDir, "notes-private.json"),
                    JSON.stringify([{id: "p1", chapterId: "ch4", content: PRIVATE_SENTINEL}]),
                );
            },
        });

        // 初稿故意让第 2 段误呼马甲真名“勇者”，以验证确定性承重墙拦下并走完 Writer + PlotRuler + StyleRuler + Tune + 复核全链路！
        const draftV0 = [
            "风雪扑打着城门楼的铁灯笼，火把在北风里忽明忽暗。",
            "卫兵按住刀柄上前一步，盯着面前披斗篷的勇者，低声喝问路引。",
            "马车旁的管家神态恭谨地收拢油纸伞，没有多看一眼。",
        ].join("\n");
        const tunedPara2 = "卫兵按住刀柄上前一步，盯着面前披斗篷的旅人，低声喝问路引。";

        scene.model.boundRoles.add("prose");
        scene.model.queue(
            streamed([draftV0]),
            // 第 1 轮双尺并行审稿（plotRuler + styleRuler）
            replied({invariantViolations: [], spanIssues: []}),
            replied({spanIssues: [], keepSpans: [{paraId: "p001", quote: "火把在北风里忽明忽暗", reason: "氛围锚句"}]}),
            // Tune 修掉“勇者” -> “旅人”
            replied({replacement: tunedPara2}),
            // 修补后同尺增量复核（plotRuler + styleRuler）
            replied({invariantViolations: [], spanIssues: []}),
            replied({spanIssues: [], keepSpans: []}),
        );

        const started = await scene.pipeline.start({
            project: "book",
            requestId: "req-sec-1",
            chapterId: "ch4",
            chapterPath: "manuscripts.binder/ch4.md",
            outline: "卫兵夜查城门",
            targetWords: 2000,
            preset: "quality_review",
            maxRounds: 1,
        });
        expect(started.ok).toBe(true);
        if (!started.ok) throw new Error(started.detail);

        const settled = await scene.workflow.settled(started.value.run, new AbortController().signal);
        expect(settled.ok && settled.value.state).toBe("completed");
        expect(scene.model.requests.length).toBe(6);
        expect(scene.model.requests.map((r) => r.model)).toEqual(["fake/prose", "fake/fast", "fake/fast", "fake/prose", "fake/fast", "fake/fast"]);

        // 1. 全链路出站请求、缓存键、快照中私密哨兵与未揭晓绝密真相词、三栏自陈严格 0 命中！
        const allOutboundSerialized = JSON.stringify({
            requests: scene.model.requests,
            metas: scene.model.metas,
            summary: settled.ok ? settled.value : null,
        });
        expect(allOutboundSerialized).not.toContain(PRIVATE_SENTINEL);
        expect(allOutboundSerialized).not.toContain("管家是凶手");
        expect(allOutboundSerialized).not.toContain("自陈的格式");
        expect(allOutboundSerialized).not.toContain("自陈分三栏");
        // 严肃章（humor = 0）全链路零幽默指令注入。
        expect(allOutboundSerialized).not.toContain("轻快幽默节奏");

        // 2. Writer 请求包含长范文与唯一一次 AI 便签；Style Ruler 剥离长范文但同步携带临时切风豁免！
        const writerReq = scene.model.requests[0]!;
        expect(JSON.stringify(writerReq.system)).toContain(LONG_EXCERPT.slice(0, 60));
        const writerUserText = JSON.stringify(writerReq.messages);
        expect(writerUserText.split("AI便签：盘问时突出城门火把忽明忽暗").length - 1).toBe(1);
        expect(writerUserText).toContain("[GENRE:HISTORICAL]");
        expect(writerUserText).toContain("[STYLE:COLD_HARD+NATURAL]");

        const styleRulerReq = scene.model.requests.find((r) => JSON.stringify(r.system).includes("[MODE:DETECT_AI]"))!;
        expect(JSON.stringify(styleRulerReq)).not.toContain(LONG_EXCERPT.slice(0, 60));
        expect(JSON.stringify(styleRulerReq.system)).toContain("风雪夜盘问允许急促短句对答");

        // 3. 终稿 v1 已修复马甲真名直呼“勇者” -> “旅人”，第 1 段与第 3 段逐字节保留。
        const v1Inspect = await scene.pipeline.inspectSnapshot("book", started.value.run, `${started.value.run}:v1`);
        expect(v1Inspect.ok).toBe(true);
        if (!v1Inspect.ok) throw new Error(v1Inspect.detail);
        expect(v1Inspect.value.snapshot.text).not.toContain("勇者");
        expect(v1Inspect.value.snapshot.text).toContain("披斗篷的旅人");
    });

    it("软链指向 notes-private.json 被安全阻断；存量旧书缺目录走 GENERAL 零配置；>2 或互斥 STYLE 与不足 4096 预算前置拦截零扣费", async () => {
        const scene = await createLightweightScene();

        // 1. 存量旧书无 .nbook/writing/：默认走 GENERAL 题材与单标签 NATURAL，正常出稿。
        scene.model.queue(streamed(["旧书第一章正文平稳落笔。"]));
        const legacyStart = await scene.pipeline.start({
            project: "book",
            requestId: "req-legacy-0",
            chapterId: "ch1",
            chapterPath: "ch1.md",
            outline: "开篇",
        });
        expect(legacyStart.ok).toBe(true);
        if (!legacyStart.ok) throw new Error(legacyStart.detail);
        await scene.workflow.settled(legacyStart.value.run, new AbortController().signal);
        expect(JSON.stringify(scene.model.requests[0]!.messages)).toContain("[GENRE:GENERAL]");

        // 2. >2 个 STYLE 标签或互斥标签（MINIMALIST + ORNATE）前置拦截为 invalid-style-slots，零新增模型请求。
        const callsBefore = scene.model.requests.length;
        expect(
            await scene.pipeline.start({
                project: "book",
                requestId: "req-bad-style-1",
                chapterId: "ch2",
                chapterPath: "ch2.md",
                outline: "测试",
                contractOverrides: {style: ["A", "B", "C"]},
            }),
        ).toMatchObject({ok: false, code: "invalid-style-slots"});
        expect(
            await scene.pipeline.start({
                project: "book",
                requestId: "req-bad-style-2",
                chapterId: "ch2",
                chapterPath: "ch2.md",
                outline: "测试",
                contractOverrides: {style: ["MINIMALIST", "ORNATE"]},
            }),
        ).toMatchObject({ok: false, code: "invalid-style-slots"});
        expect(scene.model.requests.length).toBe(callsBefore);

        // 3. 模型 maxOutput < 4096 时前置拦截为 context-insufficient，零扣费。
        scene.model.infoOverrides = {maxOutput: 2048};
        expect(
            await scene.pipeline.start({
                project: "book",
                requestId: "req-small-ctx",
                chapterId: "ch2",
                chapterPath: "ch2.md",
                outline: "测试",
            }),
        ).toMatchObject({ok: false, code: "context-insufficient"});
        expect(scene.model.requests.length).toBe(callsBefore);
        scene.model.infoOverrides = {};

        // 4. 恶意把 notes-ai.json 软链指向 notes-private.json：prepare 阶段直接拒绝，绝不外发！
        const writingDir = join(scene.bookDir, ".nbook", "writing");
        await mkdir(writingDir, {recursive: true});
        await writeFile(join(writingDir, "notes-private.json"), JSON.stringify([{content: "SYMLINK_SECRET_777"}]));
        await symlink(join(writingDir, "notes-private.json"), join(writingDir, "notes-ai.json"));

        const symlinkRun = await scene.pipeline.start({
            project: "book",
            requestId: "req-symlink-attack",
            chapterId: "ch3",
            chapterPath: "ch3.md",
            outline: "测试软链",
        });
        if (!symlinkRun.ok) throw new Error(symlinkRun.detail);
        const failedSymlink = await scene.workflow.settled(symlinkRun.value.run, new AbortController().signal);
        expect(failedSymlink.ok && failedSymlink.value.state).toBe("failed");
        expect(scene.model.requests.length).toBe(callsBefore);
    });
});

describe("Spec writing.pipeline 验收场景 2：共同确定性硬门与自适应推理预算", () => {
    it("55 轮周期死循环稿、rep12 >= 0.10 复读稿与未闭合 <think> 泄漏稿全部被 hard-gate-failed 拦截，写到长度上限的停在半截、留着可收；都不调后续审稿模型", async () => {
        // 合法含 Markdown 表格与代码块的草稿豁免边框重复，硬门通过。
        const tableDraft = [
            "夜雨敲打着客栈窗棂，掌柜拨了拨算盘，把账册推过桌面。",
            "| 品名 | 数量 | 备注 |",
            "| --- | --- | --- |",
            "| 陈年花雕 | 三坛 | 封泥完好 |",
            "| 卤牛肉 | 二斤 | 切薄片 |",
            "旅人看了一眼账单，放下两块碎银。",
        ].join("\n");
        expect(evaluateDeterministicHardGate({text: tableDraft, stopReason: "stop"}).hardPassed).toBe(true);

        const scene = await createLightweightScene();
        const loopUnit = "他推开那扇斑驳的木门走进院子却发现院子里空无一人只有风吹落叶的声音。";
        const loop55Draft = `夜色渐深。\n${loopUnit.repeat(55)}`;
        const rep12Draft = "这是一段看似不相邻却高度复读的叙述句子用来测试十二字滑窗重复率门禁。" + "甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥".repeat(25);
        const unclosedThinkDraft = "<think>我还没想完怎么写这段打斗所以思考标签没有闭合……";

        const cases = [
            {id: "trunc", reply: truncated, error: "model-length", kept: true},
            {id: "loop55", reply: streamed([loop55Draft]), error: "hard-gate-failed", kept: false},
            {id: "rep12", reply: streamed([rep12Draft]), error: "hard-gate-failed", kept: false},
            {id: "thinkleak", reply: streamed([unclosedThinkDraft]), error: "hard-gate-failed", kept: false},
            // 停在半截的稿也过同样几条：一直在复读的不留给作者收。
            {id: "loop-cut", reply: streamed([loop55Draft], {stopReason: "length"}), error: "hard-gate-failed", kept: false},
        ] as const;

        for (const item of cases) {
            const beforeCalls = scene.model.requests.length;
            scene.model.queue(item.reply);
            const started = await scene.pipeline.start({
                project: "book",
                requestId: `req-gate-${item.id}`,
                chapterId: `ch-${item.id}`,
                chapterPath: `ch-${item.id}.md`,
                outline: "硬门拦截测试",
                preset: "quality_review",
                maxRounds: 1,
            });
            if (!started.ok) throw new Error(started.detail);
            const done = await scene.workflow.settled(started.value.run, new AbortController().signal);
            expect(done.ok && done.value).toMatchObject({
                state: "failed",
                error: item.error,
                snapshots: [{gatePassed: item.kept}],
            });
            // 只发出了初稿 1 次请求，硬门拦截后双尺审稿请求数为 0！
            expect(scene.model.requests.length - beforeCalls).toBe(1);
        }
    });

    it("自适应 reasoning.off：强制思考模型（off=none）不传 disableReasoning 且抬升预算至 16384；支持关思考模型（off=disable）传 disableReasoning=true 与 6144", async () => {
        const scene = await createLightweightScene();

        scene.model.infoOverrides = {
            reasoning: {kind: "levels", levels: ["low", "medium", "high"], off: "disable", unset: "off", verified: true},
            maxOutput: 16_384,
        };
        scene.model.queue(streamed(["关思考直出正文。"]));
        const r1 = await scene.pipeline.start({
            project: "book",
            requestId: "req-reason-off",
            chapterId: "ch-r1",
            chapterPath: "ch-r1.md",
            outline: "测试",
        });
        if (!r1.ok) throw new Error(r1.detail);
        await scene.workflow.settled(r1.value.run, new AbortController().signal);
        expect(scene.model.requests.at(-1)!.params).toMatchObject({disableReasoning: true, maxTokens: 6144});

        scene.model.infoOverrides = {
            reasoning: {kind: "levels", levels: ["low", "medium", "high"], off: "none", unset: "low", verified: true},
            maxOutput: 20_000,
        };
        scene.model.queue(streamed(["强制思考模型正文。"]));
        const r2 = await scene.pipeline.start({
            project: "book",
            requestId: "req-reason-none",
            chapterId: "ch-r2",
            chapterPath: "ch-r2.md",
            outline: "测试",
        });
        if (!r2.ok) throw new Error(r2.detail);
        await scene.workflow.settled(r2.value.run, new AbortController().signal);
        expect(scene.model.requests.at(-1)!.params.disableReasoning).toBeUndefined();
        expect(scene.model.requests.at(-1)!.params.maxTokens).toBe(16_384);
    });
});

describe("Spec writing.pipeline 验收场景 3：邻段聚类逆序补丁、keepSpans 重试核验、末版退化自动回退与快照前向精修", () => {
    it("单模型环境自动回退 main；第 4-5 段聚类单窗拆成 3 段逆序拼回、keepSpan 丢失触发重试找回、人工锁段与重复短句歧义安全保护、未改段逐字节不变", async () => {
        const scene = await createLightweightScene();
        // 模拟仅绑定了 main（prose 与 fast 未绑自动跟主力）；显式锁不存在的角色才报 role-unbound；绑了坏模型的角色照旧报错不回落。
        scene.model.boundRoles = new Set(["main"]);

        expect(
            await scene.pipeline.start({
                project: "book",
                requestId: "req-explicit-missing-role",
                chapterId: "ch-lock-role",
                chapterPath: "ch.md",
                outline: "测试",
                preset: "quality_review",
                explicitReviewerRole: "nonexistent-role",
            }),
        ).toMatchObject({ok: false, code: "role-unbound"});

        scene.model.brokenRoles.set("prose", "unknown-model");
        expect(
            await scene.pipeline.start({
                project: "book",
                requestId: "req-prose-broken",
                chapterId: "ch-lock-role",
                chapterPath: "ch.md",
                outline: "测试",
                preset: "fast_single",
            }),
        ).toMatchObject({ok: false, code: "unknown-model", role: "prose"});
        scene.model.brokenRoles.delete("prose");

        scene.model.brokenRoles.set("fast", "unknown-model");
        expect(
            await scene.pipeline.start({
                project: "book",
                requestId: "req-fast-broken",
                chapterId: "ch-lock-role",
                chapterPath: "ch.md",
                outline: "测试",
                preset: "quality_review",
            }),
        ).toMatchObject({ok: false, code: "unknown-model", role: "fast"});
        scene.model.brokenRoles.delete("fast");

        const baseParagraphs = [
            "---",
            "title: 第四章 雪夜",
            "---",
            "第一段：城楼上的更鼓敲过了三响，积雪压弯了枯枝。",
            "第二段：茶寮里的炭盆将熄未熄，铁壶冒着最后一丝白气。",
            "第三段：<comment id=\"c1\">作者原批注保留</comment>巷口空无一人。",
            "第四段：林汐听见脚步声，心中五味杂陈，一时不知如何开口。",
            "第五段：风雪在门槛外停了一瞬。不得不说，这真是一个宿命般的夜晚。",
            "第六段：刀鞘磕在青石板上，发出一声极轻的脆响。",
            "第七段：人工锁定的手写段落，哪怕审稿器挑刺也一字不许动。",
            "第八段：他没有回头，只是摆了摆手，他没有回头。",
        ];
        // 刻意混入双空行与 CRLF，验证未改动区间逐字节保真！
        const v0Text = [
            baseParagraphs.slice(0, 3).join("\r\n"),
            baseParagraphs[3]!,
            baseParagraphs[4]!,
            baseParagraphs[5]!,
            baseParagraphs[6]!,
            baseParagraphs[7]!,
            baseParagraphs[8]!,
            baseParagraphs[9]!,
            baseParagraphs[10]!,
        ].join("\r\n\r\n");

        const keepQuote = "风雪在门槛外停了一瞬。";
        // 第 1 次 Tune 故意漏掉 keepQuote，验证宿主触发第 2 次带警告重试；第 2 次保留 keepQuote 并将 2 段拆为 3 段！
        const badTuneMissingKeep = "第四段：林汐听见脚步声，指尖在袖口轻轻一收。\r\n\r\n第五段：她抬起眼看向门外。";
        const goodTuneSplit3Paras = [
            "第四段：林汐听见脚步声，指尖在袖口轻轻一收。",
            `${keepQuote}门帘被北风掀起一角。`,
            "第五段尾：她把茶盏放回桌面，没有作声。",
        ].join("\r\n\r\n");

        // 先跑 Level 0 直出拿到 v0，再点“精修一遍”（refineFromSnapshot）进入审修闭环，同时覆盖两条路径！
        scene.model.queue(streamed([v0Text]));
        const fastRun = await scene.pipeline.start({
            project: "book",
            requestId: "req-v0-fast",
            chapterId: "ch4",
            chapterPath: "ch4.md",
            outline: "茶寮夜候",
            preset: "fast_single",
        });
        if (!fastRun.ok) throw new Error(fastRun.detail);
        const settledFast = await scene.workflow.settled(fastRun.value.run, new AbortController().signal);
        expect(settledFast.ok && settledFast.value.state).toBe("completed");
        expect(scene.model.resolvedRoles).toContain("prose");
        expect(scene.model.requests[0]?.model).toBe("fake/main");

        // 准备 refineFromSnapshot 的双尺、Tune（一次失败 + 一次重试成功）与复核回复：
        // 段落表按非空行编号：YAML 头占 p001..p003，正文第一段..第八段为 p004..p011（第四段 p007、第五段 p008、第七段人工锁 p010、第八段重复句 p011）。
        // 其中第四段故意填偏移 1 段的 p008，同时验证省略 `_hash` 前缀解析与 ±2 邻段回映核销！
        scene.model.queue(
            // plotRuler
            replied({invariantViolations: [], spanIssues: []}),
            // styleRuler：报出第四段与第五段的 blocker、第七段人工锁段的 blocker、第八段重复句的歧义 blocker、以及 1 条不存在的幻觉引文
            replied({
                spanIssues: [
                    {
                        category: "cliche",
                        severity: "blocker",
                        paraId: "p008",
                        quote: "心中五味杂陈，一时不知如何开口",
                        summary: "AI 情绪套话",
                        fixInstruction: "改为手部动作",
                    },
                    {
                        category: "ai_summary",
                        severity: "blocker",
                        paraId: "p008",
                        quote: "不得不说，这真是一个宿命般的夜晚",
                        summary: "AI 总结陈词",
                        fixInstruction: "改为具体风雪景物",
                    },
                    {
                        category: "style",
                        severity: "blocker",
                        paraId: "p010",
                        quote: "人工锁定的手写段落",
                        summary: "试图改动人工锁段",
                        fixInstruction: "改写",
                    },
                    {
                        category: "repeat",
                        severity: "blocker",
                        paraId: "p011",
                        quote: "他没有回头",
                        summary: "段内重复两次的短句",
                        fixInstruction: "删去一处",
                    },
                    {
                        category: "hallucination",
                        severity: "blocker",
                        paraId: "p005",
                        quote: "原文里根本不存在的一句幻觉引文",
                        summary: "幻觉批注",
                        fixInstruction: "忽略",
                    },
                ],
                keepSpans: [{paraId: "p008", quote: keepQuote, reason: "极佳节奏停顿"}],
            }),
            // Tune 第 1 次（丢失 keepSpan，触发重试）
            replied({replacement: badTuneMissingKeep}),
            // Tune 第 2 次（完整保留 keepSpan 并拆成 3 段）
            replied({replacement: goodTuneSplit3Paras}),
            // 末版同尺增量复核（plotRuler + styleRuler 确认已无实锤 blocker）
            replied({invariantViolations: [], spanIssues: []}),
            replied({spanIssues: [], keepSpans: [{paraId: "p008", quote: keepQuote, reason: "保留成功"}]}),
        );

        const refined = await scene.pipeline.refineFromSnapshot({
            project: "book",
            requestId: "req-refine-from-v0",
            sourceRunId: fastRun.value.run,
            snapshotId: `${fastRun.value.run}:v0`,
            chapterId: "ch4",
            chapterPath: "ch4.md",
            outline: "茶寮夜候",
            maxRounds: 1,
            lockedParagraphTexts: [baseParagraphs[9]!],
        });
        expect(refined.ok).toBe(true);
        if (!refined.ok) throw new Error(refined.detail);

        const settledRefine = await scene.workflow.settled(refined.value.run, new AbortController().signal);
        expect(settledRefine.ok && settledRefine.value.state).toBe("completed");

        const v1 = await scene.pipeline.inspectSnapshot("book", refined.value.run, `${refined.value.run}:v1`);
        expect(v1.ok).toBe(true);
        if (!v1.ok) throw new Error(v1.detail);

        const finalText = v1.value.snapshot.text;
        // keepSpan 逐字存活，两处病灶均已消除：
        expect(finalText).toContain(keepQuote);
        expect(finalText).not.toContain("心中五味杂陈");
        expect(finalText).not.toContain("不得不说，这真是一个宿命般的夜晚");
        // YAML 头、批注段、人工锁定段、段内歧义段以及 CRLF 分隔符 100% 逐字节未损毁：
        expect(finalText.startsWith("---\r\ntitle: 第四章 雪夜\r\n---\r\n\r\n")).toBe(true);
        expect(finalText).toContain(baseParagraphs[5]!);
        expect(finalText).toContain(baseParagraphs[9]!);
        expect(finalText).toContain(baseParagraphs[10]!);
        expect(v1.value.verdict?.manualConflicts.some((c) => c.includes("重复出现 2 次"))).toBe(true);
        expect(v1.value.verdict?.manualConflicts.some((c) => c.includes("已被作者手改锁定"))).toBe(true);
    });

    it("末版增量复核发现引入新 blocker 时，自动将 v1 标为 rolled_back 并回退推荐版本至合规初稿 v0", async () => {
        const scene = await createLightweightScene();
        const cleanV0 = [
            "第一段：江面上升起薄雾，渡船解开了缆绳。",
            "第二段：老船夫看了一眼天色，心中五味杂陈，摇起了木橹。",
        ].join("\n\n");

        scene.model.queue(
            streamed([cleanV0]),
            // 第 1 轮审稿：发现 1 个 blocker
            replied({invariantViolations: [], spanIssues: []}),
            replied({
                spanIssues: [
                    {
                        category: "cliche",
                        severity: "blocker",
                        paraId: "p002",
                        quote: "心中五味杂陈，摇起了木橹",
                        summary: "套话",
                        fixInstruction: "改写",
                    },
                ],
                keepSpans: [],
            }),
            // Tune 改出了新的严重泄底/新套话
            replied({replacement: "第二段：老船夫嘴角勾起一抹邪魅的弧度，大声说出了真相。"}),
            // 末版复核：检出全新的 blocker！
            replied({invariantViolations: [], spanIssues: []}),
            replied({
                spanIssues: [
                    {
                        category: "ooc",
                        severity: "blocker",
                        paraId: "p002",
                        quote: "嘴角勾起一抹邪魅的弧度",
                        summary: "新引入严重 OOC 套话",
                        fixInstruction: "回退",
                    },
                ],
                keepSpans: [],
            }),
        );

        const started = await scene.pipeline.start({
            project: "book",
            requestId: "req-rollback-1",
            chapterId: "ch5",
            chapterPath: "ch5.md",
            outline: "江渡",
            preset: "quality_review",
            maxRounds: 2,
        });
        if (!started.ok) throw new Error(started.detail);
        const done = await scene.workflow.settled(started.value.run, new AbortController().signal);
        expect(done.ok).toBe(true);
        if (!done.ok) throw new Error(done.detail);

        // v0 仍 gatePassed: true、可以采用，但那处硬伤没修成，标成要作者过目；退化的 v1 被标为 rolled_back 且 gatePassed: false（不可被误选落稿），循环立即在第 1 轮回退停止！
        expect(done.value.snapshots).toMatchObject([
            {label: "v0", gatePassed: true, status: "needs_review"},
            {label: "v1", gatePassed: false, status: "rolled_back"},
        ]);

        // MF-01 负向回归：试图将 rolled_back 的废稿 v1 直接 commitDraft 或作为底稿 refineFromSnapshot 均被 hard-gate-failed 严格阻断！
        const v1Loaded = await scene.pipeline.inspectSnapshot("book", started.value.run, `${started.value.run}:v1`);
        expect(v1Loaded.ok).toBe(true);
        if (!v1Loaded.ok) throw new Error(v1Loaded.detail);
        expect(v1Loaded.value.ref).toMatchObject({status: "rolled_back", gatePassed: false});

        expect(
            await scene.pipeline.commitDraft({
                project: "book",
                runId: started.value.run,
                chapterId: "ch5",
                chapterPath: "ch5.md",
                snapshotId: `${started.value.run}:v1`,
                expectedBaselineHash: "absent",
            }),
        ).toMatchObject({ok: false, code: "hard-gate-failed"});

        expect(
            await scene.pipeline.refineFromSnapshot({
                project: "book",
                requestId: "req-refine-rolled-back",
                sourceRunId: started.value.run,
                snapshotId: `${started.value.run}:v1`,
                chapterId: "ch5",
                chapterPath: "ch5.md",
                outline: "江渡",
            }),
        ).toMatchObject({ok: false, code: "hard-gate-failed"});

        // 而合规的初稿 v0 可正常登记落稿回执。
        const v0Loaded = await scene.pipeline.inspectSnapshot("book", started.value.run, `${started.value.run}:v0`);
        expect(v0Loaded.ok).toBe(true);
        if (!v0Loaded.ok) throw new Error(v0Loaded.detail);
        expect(
            await scene.pipeline.commitDraft({
                project: "book",
                runId: started.value.run,
                chapterId: "ch5",
                chapterPath: "ch5.md",
                snapshotId: `${started.value.run}:v0`,
                expectedBaselineHash: "absent",
            }),
        ).toMatchObject({ok: true});
    });

    it("MF-02、SF-01..SF-04 综合回归：跨章与在途运行禁写、journal_json 轻量引用瘦身、全角缩进与同段双禁词检测、project.json 分类与任意软链阻断、大纲超窗前置拦截及重启定稿凭据恢复", async () => {
        // 1. SF-02：无 charter.md 时自动读取 .nbook/project.json 的 classification；同根非私密软链与损坏 notes-ai.json 均被显式阻断。
        const scene = await createLightweightScene({
            prepareBook: async (bookDir) => {
                await mkdir(join(bookDir, ".nbook", "writing"), {recursive: true});
                await writeFile(
                    join(bookDir, ".nbook", "project.json"),
                    JSON.stringify({
                        schema: 1,
                        id: "P",
                        title: "悬疑夜航",
                        classification: {genre: "悬疑", styleTags: ["COLD_HARD"]},
                    }),
                );
                await writeFile(
                    join(bookDir, ".nbook", "writing", "style-snapshot.md"),
                    `## 范文\n- ${"冷冽江风拍打铁锚，雾气在桅杆间翻涌。".repeat(80)}\n`,
                );
            },
        });

        // SF-04：小上下文模型遇到超长细纲时，在创建任何 workflow_runs 记录之前同步以 context-insufficient 拦截（零建库、零扣费）！
        scene.model.infoOverrides = {contextWindow: 12_000, maxOutput: 8192};
        const hugeOutline = "细纲条目：城门夜巡与马车盘查。".repeat(900);
        const precheckRejected = await scene.pipeline.start({
            project: "book",
            requestId: "req-huge-outline",
            chapterId: "ch-huge",
            chapterPath: "manuscripts/ch-huge.md",
            outline: hugeOutline,
        });
        expect(precheckRejected).toMatchObject({ok: false, code: "context-insufficient"});
        const runsBefore = await scene.workflow.list("book");
        expect(runsBefore.ok && runsBefore.value.length).toBe(0);
        expect(scene.model.requests.length).toBe(0);
        scene.model.infoOverrides = {};

        // 2. MF-02：后台仍在审修（running）时直接调 commitDraft 必被拒绝；必须先经 workflow.select 早停收口且严格绑定原章节路径与已选快照！
        scene.model.queue(
            streamed(["\u3000\u3000第一段：悬疑夜航初稿落笔，雾灯在江心亮起。"]),
            hanging,
            hanging,
        );
        const runningJob = await scene.pipeline.start({
            project: "book",
            requestId: "req-mf2-running",
            chapterId: "ch-mf2",
            chapterPath: "manuscripts/ch1.md",
            outline: "江心雾灯",
            preset: "quality_review",
        });
        if (!runningJob.ok) throw new Error(runningJob.detail);
        const mf2RunId = runningJob.value.run;
        // 没给章名时用文件名里的那一段。
        expect(runningJob.value.note).toBe("ch1");

        const runningSummary = await waitUntil("v0 已登记且双尺审稿正在后台运行", async () => {
            const got = await scene.workflow.get(mf2RunId);
            return got.ok && got.value.summary.snapshots.length === 1 && scene.model.requests.length >= 2
                ? got.value.summary
                : null;
        });
        expect(runningSummary.state).toBe("running");
        // 验证 project.json 的 classification 已被装入写手提示词（[GENRE:SUSPENSE] [STYLE:COLD_HARD]）：
        const writerSerialized = JSON.stringify(scene.model.requests[0]);
        expect(writerSerialized).toContain("[GENRE:SUSPENSE]");
        expect(writerSerialized).toContain("[STYLE:COLD_HARD]");

        const v0Hash = runningSummary.snapshots[0]!.contentHash;
        // 跨章 chapterId、跨路径 chapterPath、路径穿越 ../ 或不存在的稿全部拒绝，磁盘上什么都没有：
        expect(
            await scene.pipeline.commitDraft({
                project: "book",
                runId: mf2RunId,
                chapterId: "ch-wrong",
                chapterPath: "manuscripts/ch1.md",
                snapshotId: `${mf2RunId}:v0`,
                expectedBaselineHash: "absent",
            }),
        ).toMatchObject({ok: false, code: "unknown-run"});
        expect(
            await scene.pipeline.commitDraft({
                project: "book",
                runId: mf2RunId,
                chapterId: "ch-mf2",
                chapterPath: "manuscripts/ch2.md",
                snapshotId: `${mf2RunId}:v0`,
                expectedBaselineHash: "absent",
            }),
        ).toMatchObject({ok: false, code: "unknown-run"});
        expect(
            await scene.pipeline.commitDraft({
                project: "book",
                runId: mf2RunId,
                chapterId: "ch-mf2",
                chapterPath: "../ch1.md",
                snapshotId: `${mf2RunId}:v0`,
                expectedBaselineHash: "absent",
            }),
        ).toMatchObject({ok: false, code: "unknown-run"});
        expect(
            await scene.pipeline.commitDraft({
                project: "book",
                runId: mf2RunId,
                chapterId: "ch-mf2",
                chapterPath: "manuscripts/ch1.md",
                snapshotId: `${mf2RunId}:v1`,
                expectedBaselineHash: "absent",
            }),
        ).toMatchObject({ok: false, code: "unknown-snapshot"});

        expect(existsSync(join(scene.bookDir, "manuscripts"))).toBe(false);

        // 还在审修时收下 v0：后台到此停下，稿子写进正文，都在这一次里。
        const validCommit = await scene.pipeline.commitDraft({
            project: "book",
            runId: mf2RunId,
            chapterId: "ch-mf2",
            chapterPath: "manuscripts/ch1.md",
            snapshotId: `${mf2RunId}:v0`,
            expectedBaselineHash: "absent",
        });
        expect(validCommit.ok).toBe(true);
        expect(await readFile(join(scene.bookDir, "manuscripts", "ch1.md"), "utf8")).toBe("第一段：悬疑夜航初稿落笔，雾灯在江心亮起。\n");
        expect(await scene.workflow.get(mf2RunId)).toMatchObject({value: {summary: {state: "completed", selectedSnapshotId: `${mf2RunId}:v0`}}});
        if (!validCommit.ok) throw new Error(validCommit.detail);

        // 3. SF-01 与 SF-03：3500+ 字不重复长章走完整 Level 1 精修，验证段首两格全角缩进（\u3000\u3000）完整保留，且 workflow_runs.journal_json < 16 KiB！
        const glyphs = "天地玄黄宇宙洪荒日月盈昃辰宿列张寒来暑往秋收冬藏闰余成岁律吕调阳云腾致雨露结为霜金生丽水玉出昆冈剑号巨阙珠称夜光果珍李柰菜重芥姜海咸河淡鳞潜羽翔";
        const longProseParas: string[] = [];
        for (let i = 1; i <= 36; i++) {
            const chunks: string[] = [];
            for (let k = 0; k < 14; k++) {
                const a = glyphs[(i * 17 + k * 11) % glyphs.length]!;
                const b = glyphs[(i * 23 + k * 5 + 3) % glyphs.length]!;
                chunks.push(`${a}${b}景${String(i)}幕${String(k)}`);
            }
            const uniqueTail = chunks.join("，");
            longProseParas.push(
                i === 4
                    ? `\u3000\u3000第四节：老舵手心中五味杂陈地握紧了舵轮，${uniqueTail}。`
                    : `\u3000\u3000第${String(i)}节：${uniqueTail}。`,
            );
        }
        const longChapterV0 = longProseParas.join("\n\n");
        const para4Tail = longProseParas[3]!.slice(longProseParas[3]!.indexOf("，") + 1);
        scene.model.queue(
            streamed([longChapterV0]),
            replied({invariantViolations: [], spanIssues: []}),
            replied({
                spanIssues: [
                    {
                        category: "cliche",
                        severity: "blocker",
                        paraId: "p004",
                        quote: "老舵手心中五味杂陈地握紧了舵轮",
                        summary: "套话",
                        fixInstruction: "改为指节发白",
                    },
                ],
                keepSpans: [],
            }),
            // Tune 返回带换行包裹但段首含两格全角缩进 \u3000\u3000 的替换正文：
            replied({
                replacement: `\n\u3000\u3000第四节：老舵手指节发白地扣紧了舵轮，${para4Tail}\n`,
            }),
            replied({invariantViolations: [], spanIssues: []}),
            replied({spanIssues: [], keepSpans: []}),
        );

        const slimRun = await scene.pipeline.start({
            project: "book",
            requestId: "req-sf1-slim-journal",
            chapterId: "ch-slim",
            chapterPath: "manuscripts/ch-slim.md",
            outline: "寒江夜航",
            preset: "quality_review",
            maxRounds: 1,
        });
        if (!slimRun.ok) throw new Error(slimRun.detail);
        const settledSlim = await scene.workflow.settled(slimRun.value.run, new AbortController().signal);
        expect(settledSlim.ok && settledSlim.value).toMatchObject({state: "completed", error: null});

        const slimV1 = await scene.pipeline.inspectSnapshot("book", slimRun.value.run, `${slimRun.value.run}:v1`);
        expect(slimV1.ok).toBe(true);
        if (!slimV1.ok) throw new Error(slimV1.detail);
        expect(slimV1.value.snapshot.text).toContain("\n\n\u3000\u3000第四节：老舵手指节发白地扣紧了舵轮，");

        const runsDb = new Database(join(scene.stateRoot, "workflow", "runs.sqlite"), {readonly: true});
        try {
            const row = runsDb
                .query<{len: number}, [string]>("SELECT length(state_json) AS len FROM workflow_runs WHERE run_id = ?")
                .get(slimRun.value.run);
            expect(row).not.toBeNull();
            expect(row!.len).toBeGreaterThan(0);
            expect(row!.len).toBeLessThan(16_384);
        } finally {
            runsDb.close();
        }

        // SF-03 同段双禁直呼词枚举：第 2 处撞上 keepSpan 时亦被精准检出并转入 manualConflicts。
        const dualTermText = "卫兵盯着披斗篷的勇者问话；风雪里，勇者按剑不语，火光映在铁甲上。";
        const dualSpans = buildParagraphSpans(dualTermText);
        const dualVerdict = buildAuthoritativeReviewVerdict({
            round: 1,
            text: dualTermText,
            paragraphs: dualSpans,
            invariants: [{id: "inv-mask", kind: "address_rule", statement: "未识破前禁直呼勇者", forbiddenTerms: ["勇者"]}],
            raw: {
                plotRulerStatus: "complete",
                styleRulerStatus: "complete",
                rawViolations: [],
                rawSpanIssues: [],
                rawKeepSpans: [{id: "ks1", paraId: "p001", quote: "风雪里，勇者按剑不语", reason: "保留画面"}],
            },
        });
        expect(dualVerdict.invariantViolations).toHaveLength(2);
        const dualClustered = clusterTuneWindows({text: dualTermText, paragraphs: dualSpans, verdict: dualVerdict});
        expect(dualClustered.skippedConflicts.some((c) => c.includes("与高光保留句") && c.includes("重叠"))).toBe(true);

        // SF-02 负向边界：同根非私密文件软链重定向（charter.md -> project.json）与损坏 notes-ai.json 均失败关闭。
        await symlink(join(scene.bookDir, ".nbook", "project.json"), join(scene.bookDir, ".nbook", "writing", "charter.md"));
        const symlinkRun = await scene.pipeline.start({
            project: "book",
            requestId: "req-intra-symlink",
            chapterId: "ch-sym",
            chapterPath: "manuscripts/ch-sym.md",
            outline: "测试软链",
        });
        if (symlinkRun.ok) {
            const symDone = await scene.workflow.settled(symlinkRun.value.run, new AbortController().signal);
            expect(symDone.ok && symDone.value).toMatchObject({state: "failed", error: "project-unavailable"});
        }
        await rm(join(scene.bookDir, ".nbook", "writing", "charter.md"));

        await writeFile(join(scene.bookDir, ".nbook", "writing", "notes-ai.json"), "{broken-json");
        const badJsonRun = await scene.pipeline.start({
            project: "book",
            requestId: "req-bad-notes-json",
            chapterId: "ch-badjson",
            chapterPath: "manuscripts/ch-badjson.md",
            outline: "测试损坏便签",
        });
        if (badJsonRun.ok) {
            const badDone = await scene.workflow.settled(badJsonRun.value.run, new AbortController().signal);
            expect(badDone.ok && badDone.value).toMatchObject({state: "failed", error: "project-unavailable"});
        }

        // 4. SF-04 重启恢复：卸载当前 WritingPipelineCore 实例后以同一 stateRoot 重建新实例，先前签发的定稿凭据从 commits.sqlite 完整恢复！
        const reloadedCore = scene.restart();
        try {
            const survived = await reloadedCore.verifyCommitStatus("book", validCommit.value.commitId);
            // 重启后窗口照样问得到这次运行写进正文的是哪一稿；别的作品看不到。
            expect(reloadedCore.settledDrafts("P")).toMatchObject([{run: validCommit.value.runId, chapterId: "ch-mf2", snapshotId: validCommit.value.snapshotId, cut: false}]);
            expect(reloadedCore.settledDrafts("other")).toEqual([]);
            expect(survived).toMatchObject({
                ok: true,
                value: {
                    stale: false,
                    commit: {commitId: validCommit.value.commitId, chapterId: "ch-mf2"},
                },
            });
        } finally {
            reloadedCore.dispose();
        }
    });

    it("MF-R2-01 回归：暂停/重启后在作品子进程无租约态下 resume 重放，从 ValueStore 精确还原 invariants 保密承重墙与锁存文风，且 state_json 仍 < 16 KiB", async () => {
        let bookSubprocessStopped = false;
        let briefFetchCount = 0;

        const plotBriefPort: PlotPipelineBriefPort = {
            fetchPipelineBrief: async () => {
                briefFetchCount += 1;
                if (bookSubprocessStopped) {
                    // 模拟作品子进程处于 stopped / idle-grace、无租约直调 plotWorldContract 返回 denied 被映射为 null：
                    return null;
                }
                return {
                    text: "## 简报\n城门风雪夜盘查过客。\n",
                    invariants: [
                        {
                            id: "inv-mask-hero",
                            kind: "address_rule",
                            statement: "未识破身份前严禁直呼马甲真名勇者",
                            forbiddenTerms: ["勇者"],
                        },
                    ],
                };
            },
        };

        const scene = await createLightweightScene({
            plotBrief: plotBriefPort,
            prepareBook: async (bookDir) => {
                await mkdir(join(bookDir, ".nbook", "writing"), {recursive: true});
                await writeFile(
                    join(bookDir, ".nbook", "writing", "style-snapshot.md"),
                    `文风标签: COLD_HARD\n## 范文\n- ${"冷冽北风卷过城楼垛口，铁甲结了一层薄霜。".repeat(120)}\n`,
                );
            },
        });

        // 从未定稿前查询未知 commitId 绝不创建空的 commits.sqlite 文件：
        expect(await scene.pipeline.verifyCommitStatus("book", "commit_never_existed")).toMatchObject({
            ok: false,
            code: "unknown-commit",
        });
        expect(scene.pipeline.settledDrafts("P")).toEqual([]);
        expect(existsSync(join(scene.stateRoot, "writing", "commits.sqlite"))).toBe(false);

        // 初稿故意直呼禁词“勇者”，且双尺模型本身返回空列表，完全仰仗宿主锁存的 invariants 确定性抓出马甲泄底：
        scene.model.queue(
            streamed(["风雪夜城门下，卫兵按刀盯着面前的勇者问话，火把忽明忽暗。"]),
            replied({invariantViolations: [], spanIssues: []}),
            replied({spanIssues: [], keepSpans: []}),
            // 第 4 次调用（tuneAndPatch）挂起，以便在其途中触发 stop 暂停并模拟服务进程重启！
            hanging,
        );

        const started = await scene.pipeline.start({
            project: "book",
            requestId: "req-mfr2-resume",
            chapterId: "ch-mfr2",
            chapterPath: "manuscripts/ch-mfr2.md",
            outline: "城门夜查",
            preset: "quality_review",
            maxRounds: 1,
        });
        if (!started.ok) throw new Error(started.detail);
        const runId = started.value.run;

        await waitUntil("已完成 prepare/writeDraft/双尺审稿并进入挂起的 tuneAndPatch", () => scene.model.requests.length === 4);
        expect(briefFetchCount).toBe(1);

        const stopped = await scene.workflow.stop(runId);
        expect(stopped.ok && stopped.value.state).toBe("paused");

        // 模拟进程重启清空全部内存缓存、作品子进程处于 stopped 无租约态（再调 brief 会返回 null），且磁盘文风被中途改为互斥非法配置：
        bookSubprocessStopped = true;
        await writeFile(
            join(scene.bookDir, ".nbook", "writing", "style-snapshot.md"),
            "文风标签: MINIMALIST, ORNATE\n",
        );
        scene.pipeline.dispose();
        const restartedCore = new WritingPipelineCore({
            workflow: scene.workflow,
            projects: scene.projects,
            models: scene.model.service.port(),
            files: null,
            plotBrief: plotBriefPort,
            stateRoot: scene.stateRoot,
            now: () => Date.now(),
        });

        try {
            scene.model.queue(
                replied({replacement: "风雪夜城门下，卫兵按刀盯着面前的旅人问话，火把忽明忽暗。"}),
                replied({invariantViolations: [], spanIssues: []}),
                replied({spanIssues: [], keepSpans: []}),
            );

            const resumed = await scene.workflow.resume(runId);
            expect(resumed.ok).toBe(true);
            const settled = await scene.workflow.settled(runId, new AbortController().signal);
            expect(settled.ok && settled.value).toMatchObject({state: "completed", error: null});

            // 重放全程 0 次无租约重拉简报，锁存的 invariants 完整保留并驱动 Tune 修掉马甲真名“勇者”！
            expect(briefFetchCount).toBe(1);
            const tuneReqSerialized = JSON.stringify(scene.model.requests[4]);
            expect(tuneReqSerialized).toContain("未识破身份前严禁直呼马甲真名勇者");

            const v1 = await restartedCore.inspectSnapshot("book", runId, `${runId}:v1`);
            expect(v1.ok).toBe(true);
            if (!v1.ok) throw new Error(v1.detail);
            expect(v1.value.snapshot.text).toContain("旅人");
            expect(v1.value.snapshot.text).not.toContain("勇者");

            // 外置到 SqliteValueStore 后，workflow_runs.state_json 依然严格 < 16 KiB！
            const runsDb = new Database(join(scene.stateRoot, "workflow", "runs.sqlite"), {readonly: true});
            try {
                const row = runsDb
                    .query<{len: number}, [string]>("SELECT length(state_json) AS len FROM workflow_runs WHERE run_id = ?")
                    .get(runId);
                expect(row).not.toBeNull();
                expect(row!.len).toBeGreaterThan(0);
                expect(row!.len).toBeLessThan(16_384);
            } finally {
                runsDb.close();
            }
        } finally {
            restartedCore.dispose();
        }
    });
});

describe("Spec writing.pipeline 验收场景 4：单一写者落稿、history.latest 撤回认领、零自动写后体检与 commit-stale 拦截", () => {
    it("真实项目子进程下：采纳前作品零写入，基线偏离拒绝盲写，受控提交一次落盘并可经 history.latest 整轮撤回，定稿后 0 自动模型请求且编辑后标 commit-stale", async () => {
        const silent = {error: () => undefined};
        const model = scriptedModel();
        const held: {pipeline: WritingPipelineService | null; workflow: WorkflowHost | null} = {
            pipeline: null,
            workflow: null,
        };

        const observerPlugin: PluginDefinition = {
            id: "test.writing-observer",
            entries: [
                defineEntry({
                    id: "server",
                    location: "server",
                    activationEvents: ["onStartup"],
                    dependencies: [{key: writingPipelineKey}],
                    activate: (ctx) => {
                        held.pipeline = ctx.services.require(writingPipelineKey);
                        return {};
                    },
                }),
            ],
        };
        const wfInspector: PluginDefinition = {
            id: "nbook.writing-test-helper",
            entries: [
                defineEntry({
                    id: "server",
                    location: "server",
                    activationEvents: ["onStartup"],
                    dependencies: [{key: workflowHostKey}],
                    activate: (ctx) => {
                        held.workflow = ctx.services.require(workflowHostKey);
                        return {};
                    },
                }),
            ],
        };

        const h = await projectHarness(tmpRoot, {
            prepare: async ({root}) => {
                const book = join(root, "Book");
                await mkdir(join(book, "manuscripts.binder"), {recursive: true});
                await writeFile(join(book, "manuscripts.binder", "ch1.md"), "旧稿第一句。\n");
            },
            capabilities: [{id: "test.models", key: modelsKey, create: () => model.service}],
            plugins: [
                createDiagnosticsPlugin({
                    location: "server",
                    store: createDiagnosticsStore({identity: {location: "server", instanceId: "hub"}}),
                    exporter: createConsoleExporterFactory(silent),
                    fallback: createConsoleFallback(silent),
                }),
                definitionAt("server", filesDescriptor, filesBackendPlugin),
                definitionAt("server", tasksDescriptor, tasksBackendPlugin),
                definitionAt("server", workflowDescriptor, workflowBackendPlugin),
                definitionAt("server", writingDescriptor, writingBackendPlugin),
                observerPlugin,
                wfInspector,
            ],
        });
        harnesses.push(h);

        // 建立绑定该作品的浏览器窗口客户端（同时连接 writingPipelineContract 与 historyProjectContract）。
        const node = createRemoteNode({
            instance: {id: "w-writing", kind: "browser", role: "client", project: null, client: "c-writing"},
            bind: {project: "book"},
        });
        const pair = createLinkPair();
        h.router.accept(pair.right);
        expect(await node.connect(pair.left)).toEqual({ok: true});
        const binding = node.binding!;
        let remoteCtx: ActivationContext["remote"] | null = null;
        const winApp = createApplication(
            {identity: {location: "browser", instanceId: "w-writing", client: "c-writing"}, stopSignal: new AbortController().signal, emergency: () => undefined},
            {
                capabilities: [{id: "window.project", key: windowProjectKey, create: () => ({project: {id: binding.id, name: binding.name, title: "Book", generation: binding.generation}})}],
                plugins: [
                    createDiagnosticsPlugin({
                        location: "browser",
                        store: createDiagnosticsStore({identity: {location: "browser", instanceId: "w-writing"}}),
                        exporter: createConsoleExporterFactory(silent),
                        fallback: createConsoleFallback(silent),
                    }),
                    {
                        id: "x.writing-win",
                        entries: [
                            defineEntry({
                                id: "main",
                                location: "browser",
                                activationEvents: ["onStartup"],
                                remoteDelegates: [writingPipelineContract, historyProjectContract],
                                activate: (ctx) => {
                                    remoteCtx = ctx.remote;
                                    return {};
                                },
                            }),
                        ],
                    },
                ],
                gates: [],
                remote: node,
            },
        );
        expect(await winApp.startup).toMatchObject({status: "available", failures: []});
        cleanups.push(async () => {
            await winApp.stop();
            pair.left.close();
        });

        const writingRemote = remoteCtx!.use(writingPipelineContract);
        const historyRemote = remoteCtx!.use(historyProjectContract);
        const pipeline = held.pipeline!;
        const bookPath = join(h.root, "Book", "manuscripts.binder", "ch1.md");

        // 1. 通过助手受限工具动作启动草稿生成：采纳前磁盘旧稿一字未变，回执摘要紧凑 < 2 KiB。
        const newDraftText = "第一章 新雪初霁\n\n城门缓缓开启，晨光落在青石车辙上。\n";
        model.queue(streamed([newDraftText]));
        const toolStart = await pipeline.executeToolAction({
            action: "start",
            project: h.project.id,
            requestId: "req-e2e-commit-1",
            chapterId: "ch1",
            chapterPath: "manuscripts.binder/ch1.md",
            outline: "晨光开城门",
        });
        expect(toolStart.ok).toBe(true);
        if (!toolStart.ok) throw new Error(toolStart.detail);
        expect(Buffer.byteLength(toolStart.value.summaryText, "utf8")).toBeLessThan(2048);

        // 等待流完成：此时磁盘文件必须仍是“旧稿第一句。\n”！
        let statusReceipt = await pipeline.executeToolAction({
            action: "status",
            project: h.project.id,
            runId: toolStart.value.runId,
        });
        while (statusReceipt.ok && statusReceipt.value.state === "running") {
            statusReceipt = await pipeline.executeToolAction({
                action: "status",
                project: h.project.id,
                runId: toolStart.value.runId,
            });
        }
        expect(statusReceipt.ok && statusReceipt.value.state).toBe("completed");
        expect(await readFile(bookPath, "utf8")).toBe("旧稿第一句。\n");

        const snapshotId = `${toolStart.value.runId}:v0`;

        // 2. 若传入过期的 expectedBaselineHash，commitDraft 以 baseline-changed 拒绝，磁盘一字不改！
        const staleBaselineAttempt = await writingRemote.commitDraft({
            project: h.project.id,
            runId: toolStart.value.runId,
            chapterId: "ch1",
            chapterPath: "manuscripts.binder/ch1.md",
            snapshotId,
            expectedBaselineHash: "0000000000000000000000000000000000000000000000000000000000000000",
        });
        expect(staleBaselineAttempt).toMatchObject({ok: false, code: "baseline-changed"});
        expect(await readFile(bookPath, "utf8")).toBe("旧稿第一句。\n");

        // 没写进去的运行不在提交记录里：窗口据此留着“采用”。
        const pushes: unknown[] = [];
        const watching = await writingRemote.events.settled.subscribe({project: h.project.id}, (drafts) => void pushes.push(drafts));
        expect(watching.ok).toBe(true);
        expect(await writingRemote.listSettled({project: h.project.id})).toEqual({ok: true, value: []});

        // 3. 传入真实基线哈希执行单一写者受控提交：恰好写入 1 次，且定稿后后台发出 0 次自动模型体检请求！
        const realBaselineHash = createHash("sha256").update("旧稿第一句。\n", "utf8").digest("hex");
        const callsBeforeCommit = model.requests.length;

        const wanted = {
            project: h.project.id,
            runId: toolStart.value.runId,
            chapterId: "ch1",
            chapterPath: "manuscripts.binder/ch1.md",
            snapshotId,
            expectedBaselineHash: realBaselineHash,
            groupTitle: "写作管线采纳初稿",
        };
        // 它换的是整章：开写以后正文没变也先问，点了头才写。
        const shown = await writingRemote.commitDraft(wanted);
        expect(shown).toMatchObject({ok: false, code: "draft-edited", detail: {span: {removed: "旧稿第一句。\n", whole: true}}});
        expect(await readFile(bookPath, "utf8")).toBe("旧稿第一句。\n");
        if (shown.ok || shown.code !== "draft-edited") throw new Error("expected to be asked");
        const committed = await writingRemote.commitDraft({...wanted, confirmed: shown.detail.span.fingerprint});
        expect(committed.ok).toBe(true);
        if (!committed.ok) throw new Error(JSON.stringify(committed));
        expect(await readFile(bookPath, "utf8")).toBe(newDraftText);
        const recorded = await writingRemote.listSettled({project: h.project.id});
        expect(recorded).toMatchObject({ok: true, value: [{run: toolStart.value.runId, snapshotId, chapterId: "ch1", cut: false}]});
        await waitUntil("提交推送到窗口", () => recorded.ok && Bun.deepEquals(pushes.at(-1), recorded.value));
        // 定稿后 0 次静默后台体检请求！
        expect(model.requests.length).toBe(callsBeforeCommit);

        // 4. 文件未变动时显式触发 Write-After-Verify 成功；文件一旦经 history.latest 撤回（或手改），凭据立即变为 stale 并拦截 commit-stale！
        const postVerifyOk = await writingRemote.triggerPostVerify({
            project: h.project.id,
            commitId: committed.value.commitId,
            extractCandidates: true,
        });
        expect(postVerifyOk.ok).toBe(true);
        if (!postVerifyOk.ok) throw new Error(JSON.stringify(postVerifyOk));
        expect(postVerifyOk.value.candidateExtractions.length).toBeGreaterThan(0);

        // 验证 history.latest 认领了 nbook.writing 的这次分组落稿，并可一键撤回回“旧稿第一句。\n”！
        const latestHistory = await historyRemote.latest({path: "manuscripts.binder/ch1.md"});
        expect(latestHistory.ok).toBe(true);
        if (!latestHistory.ok) throw new Error(JSON.stringify(latestHistory));
        expect(latestHistory.value.groups).toHaveLength(1);
        expect(latestHistory.value.groups[0]!.source).toEqual({kind: "system", plugin: "nbook.writing"});

        const entryIds = latestHistory.value.groups[0]!.entries.map((e) => e.id);
        const reverted = await historyRemote.revert({entries: entryIds});
        expect(reverted.ok && reverted.value.status).toBe("reverted");
        expect(await readFile(bookPath, "utf8")).toBe("旧稿第一句。\n");

        // 撤回后文件哈希已偏离定稿凭据：verifyCommitStatus 报 stale: true，triggerPostVerify 以 commit-stale 失败关闭！
        const statusAfterRevert = await writingRemote.verifyCommitStatus({
            project: h.project.id,
            commitId: committed.value.commitId,
        });
        expect(statusAfterRevert).toMatchObject({ok: true, value: {stale: true}});

        const staleTrigger = await writingRemote.triggerPostVerify({
            project: h.project.id,
            commitId: committed.value.commitId,
            extractCandidates: true,
        });
        expect(staleTrigger).toMatchObject({ok: false, code: "commit-stale"});

        // 5. 章节开头有属性时，采用只换正文：属性一个字节不动。
        const head = "---\ntitle: 新雪\nstatus: draft\n---\n\n";
        const hashOf = (value: string): string => createHash("sha256").update(value, "utf8").digest("hex");
        await writeFile(bookPath, `${head}旧稿第一句。\n`);
        const whole = {
            project: h.project.id,
            runId: toolStart.value.runId,
            chapterId: "ch1",
            chapterPath: "manuscripts.binder/ch1.md",
            snapshotId,
            expectedBaselineHash: hashOf(`${head}旧稿第一句。\n`),
        };
        // 开写以后文件变过：换掉整章先问，要删的原话经远程合同交回来。
        const asked = await writingRemote.commitDraft(whole);
        if (asked.ok || asked.code !== "draft-edited") throw new Error(JSON.stringify(asked));
        expect(asked.detail.span).toMatchObject({removed: "旧稿第一句。\n", authored: ["旧稿第一句。"], whole: true});
        const withHead = await writingRemote.commitDraft({...whole, confirmed: asked.detail.span.fingerprint});
        if (!withHead.ok) throw new Error(JSON.stringify(withHead));
        const saved = await readFile(bookPath, "utf8");
        expect(saved.startsWith("---\ntitle: 新雪\nstatus: draft\n---\n")).toBe(true);
        expect(saved.endsWith(newDraftText)).toBe(true);
        expect(saved).not.toContain("旧稿第一句");
        expect(withHead.value.savedBytesHash).toBe(hashOf(saved));
    });
});

describe("Spec writing.pipeline Phase 1.5：活态拓扑图（L0/L1 双尺并行、反思回环、回滚出口、零私密泄漏）与统一目录", () => {
    it("L0 直出与 L1 2 轮反思循环及退化回滚：输出真实 fork/join/loop_back 边、真实 round、actorTag，且图谱与节点详情 0 私密泄漏", async () => {
        const PRIVATE_SENTINEL = "PRIVATE_GRAPH_ZERO_LEAK_XYZ_7788";
        const scene = await createLightweightScene({
            prepareBook: async (bookDir) => {
                await mkdir(join(bookDir, ".nbook", "writing"), {recursive: true});
                await writeFile(
                    join(bookDir, ".nbook", "writing", "notes-private.json"),
                    JSON.stringify({items: [{id: "priv-graph", text: PRIVATE_SENTINEL}]}),
                );
                await writeFile(
                    join(bookDir, ".nbook", "writing", "notes-ai.json"),
                    JSON.stringify({items: [{id: "ai-1", text: "风雪拍打城楼铁门。"}]}),
                );
            },
        });

        // 1. Level 0（fast_single）活态拓扑图：线性节点、写手 actorTag、chapter_draft 产物类型、零私密泄漏。
        const v0Text = [
            "雪夜寒风吹过城门石阶，灯笼摇曳出碎裂的昏黄光影，守城士兵缩了缩衣领。",
            "城下黑影停在石桥尽头，手里提着一盏熄灭已久的旧铜灯，抬头望向垛口。",
            "更鼓敲过三声，铁门门闩微微发颤，仿佛有某种看不见的重量压在门板外。",
        ].join("\n\n");
        scene.model.queue(streamed([v0Text]));
        const l0Start = await scene.pipeline.start({
            project: "P",
            requestId: "req-graph-l0",
            chapterId: "ch-graph-l0",
            chapterPath: "chapters/ch-l0.md",
            outline: "雪夜城门试探",
            preset: "fast_single",
        });
        expect(l0Start.ok).toBe(true);
        if (!l0Start.ok) throw new Error(l0Start.detail);
        const l0Settled = await scene.workflow.settled(l0Start.value.run, new AbortController().signal);
        expect(l0Settled.ok && l0Settled.value.state).toBe("completed");
        expect(l0Settled.ok && l0Settled.value.snapshots[0]?.artifactKind).toBe("chapter_draft");

        const l0Graph = await scene.workflow.graph(l0Start.value.run);
        expect(l0Graph.ok).toBe(true);
        if (!l0Graph.ok) throw new Error(l0Graph.detail);
        expect(l0Graph.value.nodes.some((n) => n.stepName === "writeDraft" && n.actorTag === "写手" && n.kind === "model")).toBe(true);
        expect(l0Graph.value.nodes.some((n) => n.kind === "terminal" && n.status === "completed")).toBe(true);
        expect(JSON.stringify(l0Graph.value)).not.toContain(PRIVATE_SENTINEL);
        for (const node of l0Graph.value.nodes) {
            const detail = await scene.workflow.nodeDetail({run: l0Start.value.run, nodeId: node.nodeId});
            expect(detail.ok).toBe(true);
            expect(JSON.stringify(detail)).not.toContain(PRIVATE_SENTINEL);
        }

        // 2. Level 1（quality_review，maxRounds: 2）：第 1 轮修掉 1 个 blocker 剩 1 个进入第 2 轮，第 2 轮彻底清零收敛！
        const p1 = "雪夜城门紧闭，寒风卷起积雪砸在铁门上发出闷响，守军不敢大意。";
        const p2Bad = "他心里涌起一股难以言喻的复杂情绪，仿佛命运的齿轮此刻悄然转动。";
        const p3Bad = "空气中弥漫着一种诡异的压抑氛围，令人不由自主地感到阵阵寒意。";
        const draft2Rounds = [p1, p2Bad, p3Bad].join("\n\n");
        const p2Fixed = "他把指节抵在刀鞘铜环上，掌心冷汗很快被风吹成一层薄霜。";
        const p3Fixed = "门缝漏进一缕带铁锈味的冷风，灯芯晃了三下，差点灭在灯罩里。";

        scene.model.queue(
            streamed([draft2Rounds]),
            // 第 1 轮审稿：2 个 blocker（分别在 p2Bad、p3Bad）
            replied({invariantViolations: [], spanIssues: []}),
            replied({
                spanIssues: [
                    {category: "ai_cliche", severity: "blocker", paraId: "p_002", quote: "命运的齿轮此刻悄然转动", summary: "AI 套话 1", fixInstruction: "改为具象动作"},
                    {category: "ai_cliche", severity: "blocker", paraId: "p_003", quote: "空气中弥漫着一种诡异的压抑氛围", summary: "AI 套话 2", fixInstruction: "改为感官细节"},
                ],
                keepSpans: [],
            }),
            // 第 1 轮修补：仅先修好 p2，保留 p3 仍为套话以触发第 2 轮 loop_back
            replied({replacement: `${p2Fixed}\n\n${p3Bad}`}),
            // 第 1 轮增量复核：只剩 1 个 blocker（严格下降 2 -> 1，触发回修第 2 轮！）
            replied({invariantViolations: [], spanIssues: []}),
            replied({
                spanIssues: [
                    {category: "ai_cliche", severity: "blocker", paraId: "p_003", quote: "空气中弥漫着一种诡异的压抑氛围", summary: "AI 套话 2", fixInstruction: "改为感官细节"},
                ],
                keepSpans: [],
            }),
            // 第 2 轮修补（复用第 1 轮增量复核的 cachedVerdict，只剩 p3）
            replied({replacement: p3Fixed}),
            // 第 2 轮增量复核：0 blocker 收敛！
            replied({invariantViolations: [], spanIssues: []}),
            replied({spanIssues: [], keepSpans: []}),
        );

        const l1Start = await scene.pipeline.start({
            project: "P",
            requestId: "req-graph-l1-2r",
            chapterId: "ch-graph-l1-2r",
            chapterPath: "chapters/ch-l1.md",
            outline: "雪夜对峙两轮精修",
            preset: "quality_review",
            maxRounds: 2,
        });
        expect(l1Start.ok).toBe(true);
        if (!l1Start.ok) throw new Error(l1Start.detail);
        const l1Settled = await scene.workflow.settled(l1Start.value.run, new AbortController().signal);
        expect(l1Settled.ok && l1Settled.value.state).toBe("completed");

        const l1GraphRes = await scene.workflow.graph(l1Start.value.run);
        expect(l1GraphRes.ok).toBe(true);
        if (!l1GraphRes.ok) throw new Error(l1GraphRes.detail);
        const l1Graph = l1GraphRes.value;

        // 真实 fork / join 边、真实 loop_back 回边、真实 round (1 和 2)、双尺 actorTag、零私密哨兵泄漏！
        expect(l1Graph.edges.some((e) => e.kind === "fork")).toBe(true);
        expect(l1Graph.edges.some((e) => e.kind === "join")).toBe(true);
        expect(l1Graph.edges.some((e) => e.kind === "loop_back" && e.round === 1)).toBe(true);
        expect(l1Graph.nodes.some((n) => n.round === 1 && n.actorTag === "剧情尺")).toBe(true);
        expect(l1Graph.nodes.some((n) => n.round === 1 && n.actorTag === "文风尺")).toBe(true);
        expect(l1Graph.nodes.some((n) => n.round === 2 && n.actorTag === "局部修补")).toBe(true);
        expect(l1Graph.loopStates).toEqual([
            {
                stageId: "review-loop",
                label: "双尺审修循环",
                loopKind: "reflect",
                currentRound: 2,
                maxRounds: 2,
                exitReason: "converged",
            },
        ]);
        expect(JSON.stringify(l1Graph)).not.toContain(PRIVATE_SENTINEL);
        for (const node of l1Graph.nodes) {
            const detail = await scene.workflow.nodeDetail({run: l1Start.value.run, nodeId: node.nodeId});
            expect(detail.ok).toBe(true);
            expect(JSON.stringify(detail)).not.toContain(PRIVATE_SENTINEL);
        }

        // 3. Level 1 退化回滚：图谱 loopStates 记录 exitReason: "regressed_rolled_back"，终态节点标明退化回退。
        scene.model.queue(
            streamed([draft2Rounds]),
            replied({invariantViolations: [], spanIssues: []}),
            replied({
                spanIssues: [
                    {category: "ai_cliche", severity: "blocker", paraId: "p_002", quote: "命运的齿轮此刻悄然转动", summary: "套话", fixInstruction: "改写"},
                ],
                keepSpans: [],
            }),
            replied({replacement: "他忽然抬起头，直呼对方真名并且说出更糟糕的套话。"}),
            replied({
                invariantViolations: [],
                spanIssues: [
                    {category: "plot_break", severity: "blocker", paraId: "p_002", quote: "直呼对方真名", summary: "新引入硬伤", fixInstruction: "回退"},
                ],
            }),
            replied({spanIssues: [], keepSpans: []}),
        );

        const rbStart = await scene.pipeline.start({
            project: "P",
            requestId: "req-graph-l1-rb",
            chapterId: "ch-graph-l1-rb",
            chapterPath: "chapters/ch-rb.md",
            outline: "雪夜退化回滚测试",
            preset: "quality_review",
            maxRounds: 1,
        });
        if (!rbStart.ok) throw new Error(rbStart.detail);
        await scene.workflow.settled(rbStart.value.run, new AbortController().signal);
        const rbGraphRes = await scene.workflow.graph(rbStart.value.run);
        expect(rbGraphRes.ok).toBe(true);
        if (!rbGraphRes.ok) throw new Error(rbGraphRes.detail);
        expect(rbGraphRes.value.loopStates?.[0]).toMatchObject({
            stageId: "review-loop",
            loopKind: "reflect",
            exitReason: "regressed_rolled_back",
        });
        expect(rbGraphRes.value.nodes.some((n) => n.kind === "terminal" && n.status === "rolled_back")).toBe(true);
    });

    it("统一工作流目录：nbook.writing 三条管线以 agentAccess=approval 与 capabilities.subagent=false 暴露给 Agent 工具并校验输入", async () => {
        seq += 1;
        const caseRoot = join(tmpRoot, `case-catalog-${String(seq)}`);
        const bookDir = join(caseRoot, "book");
        await mkdir(bookDir, {recursive: true});

        const world = await workflowWorld(join(caseRoot, "world"));
        cleanups.push(() => world.close());
        // 让 fake projects 的 "book" 指向真实临时目录以便 readNarrowWritingAssets 读取
        const baseResolve = world.projects.service.resolve;
        world.projects.service.resolve = async (ref) => {
            const res = await baseResolve(ref);
            if (res.ok && res.value !== null) {
                return {ok: true, value: {...res.value, path: bookDir}};
            }
            return res;
        };

        const {flows: writingFlows} = await world.owner("writing-unused");
        void writingFlows;
        // 以真实 nbook.writing 插件身份取门面并挂载 WritingPipelineCore
        let writingHost: WorkflowHost | null = null;
        const writingOwnerPlugin: PluginDefinition = {
            id: "nbook.writing",
            entries: [
                defineEntry({
                    id: "server",
                    location: "server",
                    dependencies: [{key: workflowHostKey}],
                    activate: (ctx) => {
                        writingHost = ctx.services.require(workflowHostKey);
                        return {};
                    },
                }),
            ],
        };
        const scope = world.settings.hub.root.createChild("nbook.writing");
        world.settings.hub.plugins.register(writingOwnerPlugin, {scope});
        expect((await world.settings.hub.plugins.activate({plugin: "nbook.writing", entry: "server"})).status).toBe("activated");
        const pipeline = new WritingPipelineCore({
            workflow: writingHost!,
            projects: world.projects.service,
            models: world.model.service.port(),
            files: null,
            plotBrief: null,
            now: () => world.clock.now(),
        });
        cleanups.push(async () => {
            pipeline.dispose();
            await scope.close();
        });

        const listTool = world.agentTools.get(WORKFLOW_TOOL_IDS.list)!;
        const runTool = world.agentTools.get(WORKFLOW_TOOL_IDS.run)!;
        const statusTool = world.agentTools.get(WORKFLOW_TOOL_IDS.status)!;

        const listed = await listTool.call({});
        const flows = (listed.details as {flows: Array<{flow: string; agentAccess: string; capabilities: {subagent: boolean; tool: boolean}}>}).flows;
        expect(flows.map((f) => f.flow)).toEqual([
            "nbook.writing.fast",
            "nbook.writing.quality",
            "nbook.writing.refine-snapshot",
        ]);
        for (const f of flows) {
            expect(f.agentAccess).toBe("approval");
            expect(f.capabilities).toEqual({subagent: false, tool: false});
            expect(runTool.implementation.effect?.({flow: f.flow})).toBe("write");
        }

        // 路径穿越与非法 targetWords / maxRounds / contractOverrides 在 prepareStart 阶段即被严格以 invalid-input 拦截。
        const badPath = await runTool.call({
            flow: "nbook.writing.fast",
            input: {chapterId: "ch1", chapterPath: "../outside.md", outline: "测试"},
        });
        expect(badPath).toMatchObject({status: "error", code: "invalid-input"});

        const badTargetWords = await runTool.call({
            flow: "nbook.writing.fast",
            input: {chapterId: "ch1", chapterPath: "chapters/ch1.md", outline: "测试", targetWords: -100},
        });
        expect(badTargetWords).toMatchObject({status: "error", code: "invalid-input"});

        const badTargetWordsHigh = await runTool.call({
            flow: "nbook.writing.fast",
            input: {chapterId: "ch1", chapterPath: "chapters/ch1.md", outline: "测试", targetWords: 999_999},
        });
        expect(badTargetWordsHigh).toMatchObject({status: "error", code: "invalid-input"});

        const badOverrides = await runTool.call({
            flow: "nbook.writing.fast",
            input: {
                chapterId: "ch1",
                chapterPath: "chapters/ch1.md",
                outline: "测试",
                contractOverrides: {style: 123},
            },
        });
        expect(badOverrides).toMatchObject({status: "error", code: "invalid-input"});

        const badMaxRounds = await runTool.call({
            flow: "nbook.writing.quality",
            input: {chapterId: "ch1", chapterPath: "chapters/ch1.md", outline: "测试", maxRounds: 5},
        });
        expect(badMaxRounds).toMatchObject({status: "error", code: "invalid-input"});

        // 合法输入经 workflow_run 启动 L0 写作管线，并可通过 workflow_status 查看活态图与候选快照引用（未自动落盘）。
        world.model.queue(streamed(["夜色深沉，灯火在城墙垛口明灭不定，守卒按紧刀柄听着风雪掠过荒原。"]));
        const started = await runTool.call(
            {
                flow: "nbook.writing.fast",
                input: {chapterId: "ch-agent-1", chapterPath: "chapters/ch-agent-1.md", outline: "雪夜巡墙"},
            },
            {sessionId: "sess-agent-writer", project: "book"},
        );
        expect(started.status).toBeUndefined();
        const runId = (started.details as {run: string}).run;
        await writingHost!.settled(runId, new AbortController().signal);

        const statusRes = await statusTool.call({run: runId}, {sessionId: "sess-agent-writer", project: "book"});
        expect(statusRes.status).toBeUndefined();
        expect(statusRes.details).toMatchObject({
            run: runId,
            flow: "nbook.writing.fast",
            state: "completed",
        });
        expect((statusRes.details as {snapshots: Array<{label: string; artifactKind?: string}>}).snapshots).toMatchObject([
            {label: "v0", artifactKind: "chapter_draft"},
        ]);
    });
});

describe("Spec writing.pipeline 输出 10：收下、退回，接着已有正文写", () => {
    const PATH = "manuscripts.binder/00001-雪夜.md";
    const FILE = {chapterId: "1", chapterPath: PATH};
    const RAW_BEAT = "旅人其实是勇者，他在门洞里认出了卫兵";
    /** 简报给写手的是过了保密的细纲，另带没过保密的节拍原话。 */
    const plotBrief: PlotPipelineBriefPort = {
        fetchPipelineBrief: async ({outline, title, rest}) => ({text: `章名：${title ?? "（没给）"}\n### 这一场的秘密\n守住：旅人的来历\n## 细纲（${rest === true ? "只给剩下的" : "全给"}）\n${outline ?? "旅人在门洞里认出了卫兵（注释：别写穿身份）"}`, invariants: [{id: "s", kind: "secrecy_gate", statement: "守住：旅人的来历"}], beats: [{id: "beat-1", text: RAW_BEAT}]}),
    };

    /** 写出这些字以后一直等到被停下。 */
    const typing = (text: string): Reply => (request, signal, onDelta, meta) => {
        onDelta({part: "text", text});
        return hanging(request, signal, () => undefined, meta);
    };

    async function scene(body: string) {
        const made = await createLightweightScene({
            plotBrief,
            prepareBook: async (bookDir) => {
                await mkdir(join(bookDir, "manuscripts.binder"), {recursive: true});
                await writeFile(join(bookDir, PATH), body);
            },
        });
        const file = join(made.bookDir, PATH);
        let requests = 0;
        return {
            ...made,
            text: () => readFile(file, "utf8"),
            edit: (next: string) => writeFile(file, next),
            /** 开始写并等它停下来；`until` 不给时等到做完。 */
            write: async (input: Partial<StartWritingInput> = {}, stop = false): Promise<FlowRunSummary> => {
                requests += 1;
                made.clock.advance(1000);
                const started = await made.pipeline.start({project: "book", requestId: `write-${String(requests)}`, ...FILE, placement: "append", ...input});
                if (!started.ok) throw new Error(`${started.code}: ${started.detail}`);
                if (stop) {
                    const calls = made.model.requests.length;
                    await waitUntil("写手开始出字", async () => (await made.workflow.graph(started.value.run)).ok && made.model.requests.length >= calls && made.model.requests.length === requests);
                    await made.workflow.stop(started.value.run);
                }
                const done = await made.workflow.settled(started.value.run, new AbortController().signal);
                if (!done.ok) throw new Error(done.detail);
                return done.value;
            },
            prompt: () => made.model.requests.at(-1)!.messages.map((message) => message.content.map((part) => (part.kind === "text" ? part.text : "")).join("")).join("\n"),
            accept: (run: FlowRunSummary, pipeline = made.pipeline) => pipeline.commitDraft({project: "book", runId: run.run, ...FILE, snapshotId: run.snapshots.at(-1)!.snapshotId, contentHash: run.snapshots.at(-1)!.contentHash}),
        };
    }

    it("停在半截的稿收得下、记成半截；接着写从断的那一句接，落在同一段里；节拍原话只在记录与信号里，不进提示词", async () => {
        const w = await scene("---\ntitle: 雪夜\n---\n\n");
        const accepted: DraftCommittedReceipt[] = [];
        w.pipeline.onAccepted((receipt) => void accepted.push(receipt));

        w.model.queue(typing("雪落了一夜。\n旅人停在门洞里，抬头看见"));
        const first = await w.write({}, true);
        expect(first).toMatchObject({state: "paused", snapshots: [{gatePassed: true, status: "needs_review"}]});
        expect(await w.text()).toBe("---\ntitle: 雪夜\n---\n\n");
        // 现算的细纲带着注释给写手；没有大纲可传，也不带节拍作用。
        expect(w.prompt()).toContain("别写穿身份");
        expect(w.prompt()).not.toContain("BEAT_ROLE");
        expect(w.prompt()).toContain("章名：雪夜");
        // 秘密只讲一遍，不在“不可违背”里再列一次。
        expect(w.prompt().split("旅人的来历")).toHaveLength(2);
        expect(await w.accept(first)).toMatchObject({ok: true, value: {cut: true, placement: "append"}});
        expect(await w.text()).toBe("---\ntitle: 雪夜\n---\n\n雪落了一夜。\n\n旅人停在门洞里，抬头看见\n");

        w.model.queue(streamed(["垛口上那盏灯。\n卫兵按住了刀。"]));
        const second = await w.write();
        expect(w.prompt()).toContain("旅人停在门洞里，抬头看见");
        expect(w.prompt()).toContain("已有正文停在半句上");
        expect(await w.accept(second)).toMatchObject({ok: true, value: {cut: false}});
        expect(await w.text()).toBe("---\ntitle: 雪夜\n---\n\n雪落了一夜。\n\n旅人停在门洞里，抬头看见垛口上那盏灯。\n\n卫兵按住了刀。\n");

        // 接起来的那一句也算这一稿写的，前面说完了的不算。
        expect(await w.pipeline.acceptedText("book", second.run, second.snapshots.at(-1)!.snapshotId)).toBe("旅人停在门洞里，抬头看见垛口上那盏灯。\n\n卫兵按住了刀。");
        expect(await w.pipeline.acceptedText("book", first.run, first.snapshots.at(-1)!.snapshotId)).toBe("雪落了一夜。\n\n旅人停在门洞里，抬头看见");

        // 撤回以后正文又停回那半句上：再用一次，照样接在同一段里。
        await w.edit("---\ntitle: 雪夜\n---\n\n雪落了一夜。\n\n旅人停在门洞里，抬头看见\n");
        expect(await w.accept(second)).toMatchObject({ok: true});
        expect(await w.text()).toBe("---\ntitle: 雪夜\n---\n\n雪落了一夜。\n\n旅人停在门洞里，抬头看见垛口上那盏灯。\n\n卫兵按住了刀。\n");

        expect(accepted.map(({runId, chapterId, cut, beats}) => ({runId, chapterId, cut, beats}))).toEqual([
            {runId: first.run, chapterId: "1", cut: true, beats: [{id: "beat-1", text: RAW_BEAT}]},
            {runId: second.run, chapterId: "1", cut: false, beats: [{id: "beat-1", text: RAW_BEAT}]},
            {runId: second.run, chapterId: "1", cut: false, beats: [{id: "beat-1", text: RAW_BEAT}]},
        ]);
        expect(await w.restart().acceptedDrafts("book")).toEqual({ok: true, value: accepted});
        expect(JSON.stringify(w.model.requests)).not.toContain(RAW_BEAT);
    });

    it("作者手写了一部分、没有收下记录：已有正文与整份细纲一起给写手，收下时接在后面，前面一个字不动；写稿期间补的字也留着", async () => {
        const hand = "\ufeff门外的雪很厚。\r\n\r\n他站了很久，才敲门。\r\n";
        const w = await scene(hand);
        w.model.queue(streamed(["门开了一条缝。\n\n“谁？”"]));
        const run = await w.write();
        expect(w.prompt()).toContain("门外的雪很厚。");
        expect(w.prompt()).toContain("只给剩下的");
        expect(w.prompt()).toContain("旅人在门洞里认出了卫兵");
        expect(w.prompt()).toContain("从它停下的地方往后写");
        expect(w.prompt()).not.toContain("已有正文停在半句上");

        await w.edit(`${hand}\r\n第二下敲得更重。\r\n`);
        expect((await w.accept(run)).ok).toBe(true);
        expect(await w.text()).toBe(`${hand}\r\n第二下敲得更重。\r\n\r\n门开了一条缝。\r\n\r\n“谁？”\r\n`);
    });

    it("空章从头写，细纲全给", async () => {
        const w = await scene("");
        w.model.queue(streamed(["雪停了，城门还没开。"]));
        await w.write();
        expect(w.prompt()).toContain("全给");
    });

    it("同一稿点几次、同时点，只写一次、只发一次信号；撤回以后还能再收下", async () => {
        const w = await scene("");
        let signals = 0;
        w.pipeline.onAccepted(() => void (signals += 1));
        w.model.queue(streamed(["雪停了，城门还没开。"]));
        const run = await w.write();
        const receipts = await Promise.all([w.accept(run), w.accept(run), w.accept(run)]);
        const [first] = receipts;
        expect(first).toMatchObject({ok: true});
        expect(receipts).toEqual([first!, first!, first!]);
        expect({writes: w.disk.writes, signals, text: await w.text()}).toEqual({writes: 1, signals: 1, text: "雪停了，城门还没开。\n"});

        await w.edit("");
        expect(await w.accept(run)).toMatchObject({ok: true});
        expect({writes: w.disk.writes, text: await w.text()}).toEqual({writes: 2, text: "雪停了，城门还没开。\n"});
    });

    it("写进去了却没来得及记（正好断电）：重启后再收下只补记录，正文里还是一份", async () => {
        const w = await scene("旧的一段。\n");
        w.model.queue(streamed(["新的一段，写得长一些。"]));
        const run = await w.write();
        w.disk.dieAfterWrite = true;
        await expect(w.accept(run)).rejects.toThrow("the process is gone");
        w.disk.dieAfterWrite = false;
        const restarted = w.restart();
        expect(restarted.settledDrafts("P")).toEqual([]);
        expect(await w.accept(run, restarted)).toMatchObject({ok: true, value: {snapshotId: `${run.run}:v0`}});
        expect(await w.text()).toBe("旧的一段。\n\n新的一段，写得长一些。\n");
        expect({writes: w.disk.writes, settled: restarted.settledDrafts("P").length}).toEqual({writes: 1, settled: 1});
    });

    it("收下以后又精修、再收下精修好的：换掉那一截，不在后面再来一遍；那一截作者改过就不写", async () => {
        const w = await scene("旧的一段。\n");
        w.model.queue(streamed(["老船夫看了一眼天色，心中五味杂陈，摇起了木橹。对岸的灯还没有灭。水声一下一下拍着船帮。"]));
        const run = await w.write();
        const issue = {category: "cliche", severity: "blocker", paraId: "p001", quote: "心中五味杂陈", summary: "套话", fixInstruction: "换成动作"};
        const refine = async (requestId: string): Promise<FlowRunSummary> => {
            w.model.queue(replied({invariantViolations: [], spanIssues: []}), replied({spanIssues: [issue]}), replied({replacement: "老船夫看了一眼天色，把烟杆别回腰里，摇起了木橹。对岸的灯还没有灭。水声一下一下拍着船帮。"}), replied({invariantViolations: [], spanIssues: []}), replied({spanIssues: []}));
            const started = await w.pipeline.refineFromSnapshot({project: "book", requestId, sourceRunId: run.run, snapshotId: `${run.run}:v0`, ...FILE, maxRounds: 1});
            if (!started.ok) throw new Error(started.detail);
            const done = await w.workflow.settled(started.value.run, new AbortController().signal);
            if (!done.ok) throw new Error(done.detail);
            return done.value;
        };
        const [polished, late] = [await refine("polish-1"), await refine("polish-2")];
        expect((await w.accept(run)).ok).toBe(true);
        await w.edit(`${await w.text()}\n作者接着写的一段。\n`);
        expect(await w.accept(polished)).toMatchObject({ok: true});
        expect(await w.text()).toBe("旧的一段。\n\n老船夫看了一眼天色，把烟杆别回腰里，摇起了木橹。对岸的灯还没有灭。水声一下一下拍着船帮。\n\n作者接着写的一段。\n");
        const before = "旧的一段。\n\n老船夫看了一眼天色，把烟杆别回腰里，摇起了木橹。对岸的灯还没有灭。水声一下一下拍着船帮。\n\n作者接着写的一段。\n";
        expect(await w.accept(late)).toMatchObject({ok: true});
        expect(await w.text()).toBe(before);
        await w.edit(before.replace("摇起了木橹。", "慢慢摇起了木橹。"));
        const third = await refine("polish-3");
        expect(await w.accept(third)).toMatchObject({ok: false, code: "draft-edited", span: {authored: ["老船夫看了一眼天色，把烟杆别回腰里，慢慢摇起了木橹。"]}});
        expect(await w.text()).toBe(before.replace("摇起了木橹。", "慢慢摇起了木橹。"));
    });

    it("章节删了：不在旧路径上凭空建一份；换掉整章的稿，作者没看过会删掉什么就不写", async () => {
        const w = await scene("旧的一段。\n");
        w.model.queue(streamed(["新的一段。"]), streamed(["整章重写。"]));
        const run = await w.write();
        await rm(join(w.bookDir, PATH));
        expect(await w.accept(run)).toMatchObject({ok: false, code: "chapter-missing"});
        expect(existsSync(join(w.bookDir, PATH))).toBe(false);

        // 没说放哪、又已经有正文的（对话里的助手起的）：按换掉整章。
        await w.edit("旧的一段。\n");
        const whole = await w.write({placement: undefined});
        expect(await w.accept(whole)).toMatchObject({ok: false, code: "draft-edited", span: {removed: "旧的一段。\n", whole: true}});
        expect({writes: w.disk.writes, text: await w.text()}).toEqual({writes: 0, text: "旧的一段。\n"});
    });

    it("写到一半断网的稿留着；这一章停着没定的运行，作者没说不要就不让开新的，说了或退回了就能开", async () => {
        const w = await scene("");
        w.model.queue((request, signal, onDelta, meta) => {
            onDelta({part: "text", text: "雪落了一夜"});
            return failed("network", {retryable: true})(request, signal, () => undefined, meta);
        });
        const cut = await w.write();
        expect(cut).toMatchObject({state: "failed", error: "model-network", spend: {calls: 1}, snapshots: [{gatePassed: true, status: "needs_review"}]});
        expect(await w.pipeline.start({project: "book", requestId: "blocked", ...FILE})).toMatchObject({ok: false, code: "already-active", run: cut.run});

        w.model.queue(typing("另一版"), streamed(["第三版写完了。"]));
        const second = await w.write({supersede: cut.run, instruction: "慢一点", revises: {run: cut.run, snapshotId: cut.snapshots[0]!.snapshotId}}, true);
        expect(await w.workflow.get(cut.run)).toMatchObject({value: {summary: {state: "abandoned"}}});
        expect(w.prompt()).toContain("雪落了一夜");
        expect(w.prompt()).toContain("慢一点");

        w.clock.advance(1000);
        expect(await w.pipeline.dismissDraft({project: "book", runId: second.run, chapterId: "1"})).toMatchObject({ok: true, value: {snapshotId: null}});
        // 退回只是不要了：运行还在，没有新的之前仍然能从运行图里收下。
        expect(await w.workflow.get(second.run)).toMatchObject({value: {summary: {state: "paused"}}});
        expect(await w.write()).toMatchObject({state: "completed"});
        expect(await w.text()).toBe("");
    });

    it("没额度：只问一次，原因是没额度；会重发的失败把次数用完时，说的是最后那次失败的原因，不是次数到顶", async () => {
        const w = await scene("");
        w.model.queue(failed("quota", {message: "Insufficient Balance"}));
        const broke = await w.write();
        expect(broke).toMatchObject({state: "failed", error: "model-quota", spend: {calls: 1}});
        await w.workflow.abandon(broke.run);

        w.model.fallback = failed("rate_limit", {retryable: true});
        const again = await w.pipeline.start({project: "book", requestId: "limited", ...FILE});
        if (!again.ok) throw new Error(again.code);
        await waitUntil("次数用完", async () => {
            w.clock.advance(1000);
            const found = await w.workflow.get(again.value.run);
            return found.ok && found.value.summary.state === "failed";
        });
        expect(await w.workflow.get(again.value.run)).toMatchObject({value: {summary: {error: "model-rate-limit", spend: {calls: 2}}}});
    });

    it("拼不出简报、又没给细纲：不开写，不花钱", async () => {
        const w = await createLightweightScene({plotBrief: {fetchPipelineBrief: async () => null}});
        const started = await w.pipeline.start({project: "book", requestId: "no-brief", ...FILE});
        if (!started.ok) throw new Error(started.detail);
        expect(await w.workflow.settled(started.value.run, new AbortController().signal)).toMatchObject({value: {state: "failed", error: "outline-missing"}});
        expect(w.model.requests).toEqual([]);
        expect(await (await createLightweightScene()).pipeline.start({project: "book", requestId: "no-plot", ...FILE})).toMatchObject({ok: false, code: "outline-missing"});
    });

    const DRAFT = "雪落了一整夜，城门还没有开。\n\n旅人停在门洞里，抬头看垛口上那盏灯。\n\n卫兵按住了刀，没有说话。";

    it("断电以后作者在后面打了字、又改了稿里几处：重启时补上收下的记录，再点收下不写第二遍", async () => {
        const w = await scene("旧的一段。\n");
        w.model.queue(streamed([DRAFT]));
        const run = await w.write();
        w.disk.dieAfterWrite = true;
        await expect(w.accept(run)).rejects.toThrow("the process is gone");
        w.disk.dieAfterWrite = false;
        const typed = `旧的一段。\n\n雪下了一整夜，城门还没有开。\n\n旅人停在门洞里，抬头看那盏灯。\n\n作者在后面打的一句。\n`;
        await w.edit(typed);
        const restarted = w.restart();
        expect(await restarted.acceptedDrafts("book")).toMatchObject({ok: true, value: [{runId: run.run}]});
        expect(await w.accept(run, restarted)).toMatchObject({ok: false, code: "partly-there"});
        expect({writes: w.disk.writes, text: await w.text(), settled: restarted.settledDrafts("P").length}).toEqual({writes: 1, text: typed, settled: 1});
    });

    it("记下要写、还没写就断了电：重启后不算收下，再点照样写进去，只有一份", async () => {
        const w = await scene("旧的一段。\n");
        w.model.queue(streamed([DRAFT]));
        const run = await w.write();
        w.disk.dieBeforeWrite = true;
        await expect(w.accept(run)).rejects.toThrow("the process is gone");
        w.disk.dieBeforeWrite = false;
        await w.edit("旧的一段。\n\n断电以后打的一句。\n");
        const restarted = w.restart();
        expect(await restarted.acceptedDrafts("book")).toEqual({ok: true, value: []});
        expect((await w.accept(run, restarted)).ok).toBe(true);
        expect(await w.text()).toBe(`旧的一段。\n\n断电以后打的一句。\n\n${DRAFT}\n`);
    });

    it("记录库被别的进程锁着：文件不动，说没有写成；放开以后作者又打了字，再收下只写一份", async () => {
        const w = await scene("旧的一段。\n");
        w.model.queue(streamed(["先收下的一稿，把库建出来。"]), streamed([DRAFT]));
        expect((await w.accept(await w.write())).ok).toBe(true);
        const before = await w.text();
        const run = await w.write();
        const locker = new Database(join(w.stateRoot, "writing", "commits.sqlite"));
        locker.run("BEGIN IMMEDIATE");
        try {
            expect(await w.accept(run)).toMatchObject({ok: false, code: "write-failed"});
        } finally {
            locker.run("ROLLBACK");
            locker.close();
        }
        expect(await w.text()).toBe(before);
        await w.edit(`${before}\n作者又打了一句。\n`);
        expect((await w.accept(run)).ok).toBe(true);
        expect((await w.accept(run)).ok).toBe(true);
        expect(await w.text()).toBe(`${before}\n作者又打了一句。\n\n${DRAFT}\n`);
    }, 20_000);

    it("写完文件、记收下时库被锁住：照样算收下，再点不写第二遍；库放开后重启也认得", async () => {
        const w = await scene("");
        w.model.queue(streamed([DRAFT]));
        const run = await w.write();
        const accepted: string[] = [];
        w.pipeline.onAccepted(({commitId}) => void accepted.push(commitId));
        const lockers: Database[] = [];
        w.disk.afterWrite = () => {
            const locker = new Database(join(w.stateRoot, "writing", "commits.sqlite"));
            locker.run("BEGIN IMMEDIATE");
            lockers.push(locker);
        };
        const first = await w.accept(run);
        expect(first.ok).toBe(true);
        for (const locker of lockers) {
            locker.run("ROLLBACK");
            locker.close();
        }
        await w.edit(`${await w.text()}\n后面打的一句。\n`);
        expect(await w.accept(run)).toEqual(first);
        const restarted = w.restart();
        restarted.onAccepted(({commitId}) => void accepted.push(commitId));
        expect(await restarted.acceptedDrafts("book")).toMatchObject({ok: true, value: [{runId: run.run}]});
        // 重开以后又报一遍的是同一次收下：后面按它记的（把节拍记成已写）认得出，不做第二遍。
        expect(new Set(accepted)).toEqual(new Set([first.ok ? first.value.commitId : ""]));
        expect({writes: w.disk.writes, text: await w.text()}).toEqual({writes: 1, text: `${DRAFT}\n\n后面打的一句。\n`});
    }, 20_000);

    it("正文里本来就有稿里的一句：撤回以后再收下，照样写进去", async () => {
        const old = "旅人停在门洞里，抬头看垛口上那盏灯。\n";
        const w = await scene(old);
        w.model.queue(streamed([DRAFT]));
        const run = await w.write();
        expect((await w.accept(run)).ok).toBe(true);
        await w.edit(old);
        expect((await w.accept(run)).ok).toBe(true);
        expect({writes: w.disk.writes, text: await w.text()}).toEqual({writes: 2, text: `${old}\n${DRAFT}\n`});
    });

    it("另写一版没写出来：前面那份半截稿还收得下，磁盘上就是它", async () => {
        const w = await scene("");
        w.model.queue((request, signal, onDelta, meta) => {
            onDelta({part: "text", text: "雪落了一夜，旅人停在门洞里"});
            return failed("network", {retryable: true})(request, signal, () => undefined, meta);
        }, failed("quota"));
        const cut = await w.write();
        const next = await w.write({supersede: cut.run});
        expect(next).toMatchObject({state: "failed", snapshots: []});
        expect(await w.workflow.get(cut.run)).toMatchObject({value: {summary: {state: "abandoned"}}});
        expect(await w.accept(cut)).toMatchObject({ok: true, value: {cut: true}});
        expect(await w.text()).toBe("雪落了一夜，旅人停在门洞里\n");
    });

    it("章认章号：写完以后改名、挪卷，收下写进新的文件，旧路径上不留东西；同章号之外的文件不碰", async () => {
        const w = await scene("旧的一段。\n");
        const binder = join(w.bookDir, "manuscripts.binder");
        const moved = join(binder, "1-北行", "00001-城门未开.md");
        await writeFile(join(binder, "00011-雪夜.md"), "别的章。\n");
        w.model.queue(streamed([DRAFT]), streamed(["接着的一段。"]));
        const run = await w.write();
        await mkdir(dirname(moved), {recursive: true});
        await rename(join(w.bookDir, PATH), moved);
        expect(await w.accept(run)).toMatchObject({ok: true, value: {chapterPath: "manuscripts.binder/1-北行/00001-城门未开.md"}});
        expect(await readFile(moved, "utf8")).toBe(`旧的一段。\n\n${DRAFT}\n`);
        // 窗口还拿着旧地址接着写：写手看得到改名后的正文，收下也还是接在它后面。
        const next = await w.write();
        expect(w.prompt()).toContain("卫兵按住了刀，没有说话。");
        expect((await w.accept(next)).ok).toBe(true);
        expect(await readFile(moved, "utf8")).toBe(`旧的一段。\n\n${DRAFT}\n\n接着的一段。\n`);
        expect({old: existsSync(join(w.bookDir, PATH)), other: await readFile(join(binder, "00011-雪夜.md"), "utf8")}).toEqual({old: false, other: "别的章。\n"});
    });
});
