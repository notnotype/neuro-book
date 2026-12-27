/**
 * 立即重启的服务端装配（docs/specs/runtime/server-host.md、docs/specs/runtime/plugin-install.md）：同进程、真实认领的服务端，
 * 经宿主能力 `serverRestartKey` 请求重启，看真实的停止（退出码 77）、重启标记与引导里的 `runId`、`restartedFrom`。
 * 合同方法转给它的映射见 `src/plugins/plugins/plugins.test.ts`；退出码 77 的来源规则见 nb-host 的 `start.test.ts`。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {EventEmitter} from "node:events";
import {mkdir, readFile, rm, stat, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {prepareInstalledPlugins} from "nbook/plugin-platform/backend/startup";
import {NEUROBOOK_PROFILE} from "nbook/plugin-platform-profile";
import {claimNeuroBook, queryNeuroBook, requestNeuroBookRestart, requestNeuroBookStop} from "nbook/server/instance";
import {projectWorkText, RUNNING_WORK_PROBE_ID} from "nbook/project/testing/running-work-plugin";
import {serverRestartKey} from "nbook/shared/host";
import type {RunningWorkItem, ServerRestart} from "nbook/shared/host";
import {BROWSER_BOOTSTRAP_PATH, BrowserBootstrapSchema} from "nbook/shared/browser-bootstrap";
import type {BrowserBootstrap} from "nbook/shared/browser-bootstrap";
import {runningWorkKey} from "nbook/shared/host";
import {Value} from "typebox/value";

import {PROJECT_LIMIT_DEFAULTS} from "./config";
import type {ServerConfig} from "./config";
import {manifestServerPlugins} from "./plugins";
import {createProjectRegistry} from "./projects/registry";
import {restartMarkerPath} from "./restart-marker";
import type {RunningServer, StartServerOptions} from "./start";
import {startClaimedServer} from "./testing/claimed-server";
import {killSpawnedProjects, leaseOf, observed, PROJECT_FIXTURE_ENTRY, trackedProjectOutput} from "./testing/projects";

const FIXTURE = join(import.meta.dir, "testing", "fixture-entry.ts");

let tmp = "";
let counter = 0;
const servers = new Set<RunningServer>();

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-restart", "restart");
});

afterEach(async () => {
    for (const server of servers) {
        server.requestStop("test:cleanup");
        await server.stopped;
    }
    servers.clear();
    killSpawnedProjects();
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

function config(stateRoot: string, overrides: Partial<ServerConfig> = {}): ServerConfig {
    return {host: "127.0.0.1", port: 0, stateRoot, logDirectory: join(stateRoot, "logs"), webRoot: null, stopStdin: false, rpcPort: 0, shiftPorts: false, allowedOrigins: [], restartSupervised: true, restarted: false, projects: PROJECT_LIMIT_DEFAULTS, ...overrides};
}

/** 拿到宿主能力、并按 `reporters` 登记在跑的工作的服务端插件。 */
function probe(sink: {restart: ServerRestart | null}, reporters: ReadonlyArray<() => ReadonlyArray<RunningWorkItem>> = []): PluginDefinition {
    return {
        id: "test.restart-probe",
        entries: [defineEntry({
            id: "server",
            location: "server",
            activationEvents: ["onStartup"],
            dependencies: [{key: serverRestartKey}, {key: runningWorkKey}],
            activate: (context) => {
                sink.restart = context.services.require(serverRestartKey);
                const work = context.services.require(runningWorkKey);
                for (const reporter of reporters) work.register(reporter);
                return {};
            },
        })],
    };
}

interface Started {
    readonly server: RunningServer;
    readonly restart: ServerRestart;
    readonly stateRoot: string;
}

async function start(name: string, options: {readonly config?: Partial<ServerConfig>; readonly reporters?: ReadonlyArray<() => ReadonlyArray<RunningWorkItem>>; readonly stateRoot?: string; readonly extra?: Partial<StartServerOptions>} = {}): Promise<Started> {
    const stateRoot = options.stateRoot ?? join(tmp, name);
    const sink: {restart: ServerRestart | null} = {restart: null};
    const server = await startClaimedServer({
        config: config(stateRoot, options.config),
        plugins: (context) => [...manifestServerPlugins(context), probe(sink, options.reporters)],
        process: new EventEmitter(),
        writeFatal: () => undefined,
        ...options.extra,
    });
    servers.add(server);
    await server.ready;
    if (sink.restart === null) throw new Error("宿主能力 serverRestartKey 没有交到插件");
    return {server, restart: sink.restart, stateRoot};
}

async function bootstrap(server: RunningServer): Promise<BrowserBootstrap> {
    const body: unknown = await (await fetch(new URL(BROWSER_BOOTSTRAP_PATH, server.url!))).json();
    expect(Value.Check(BrowserBootstrapSchema, body)).toBe(true);
    return body as BrowserBootstrap;
}

async function stopped(server: RunningServer) {
    const outcome = await server.stopped;
    servers.delete(server);
    return outcome;
}

describe("立即重启：能不能重启与有没有在跑的工作", () => {
    it("没有 --restart-supervised：不可重启（not-supervised），请求被拒，服务端照常运行，不写标记", async () => {
        const {server, restart, stateRoot} = await start("unsupervised", {config: {restartSupervised: false}});
        expect(restart).toMatchObject({available: false, unavailableReason: "not-supervised"});
        expect(await restart.request({force: true})).toEqual({ok: false, code: "restart-unavailable"});
        expect((await fetch(new URL("/api/runtime/health", server.url!))).status).toBe(200);
        await expect(stat(restartMarkerPath(stateRoot))).rejects.toMatchObject({code: "ENOENT"});
    });

    it("安全模式：有托管也不可重启（safe-mode）", async () => {
        const stateRoot = join(tmp, "safe-mode");
        const prepared = await prepareInstalledPlugins({root: join(stateRoot, "plugins"), profile: NEUROBOOK_PROFILE, safeMode: true});
        const {restart} = await start("safe-mode", {stateRoot, extra: {prepared}});
        expect(restart).toMatchObject({available: false, unavailableReason: "safe-mode"});
        expect(await restart.request({force: true})).toEqual({ok: false, code: "restart-unavailable"});
    });

    it("有在跑的工作且没有 force：work-running 带工作清单，服务端不停；报告方抛错的插件也算在跑；force 通过", async () => {
        const {server, restart} = await start("work", {reporters: [() => [{text: "检查第一章"}]]});
        expect(restart).toMatchObject({available: true, unavailableReason: null});
        const refused = await restart.request({force: false});
        expect(refused).toEqual({ok: false, code: "work-running", work: {items: [{plugin: "test.restart-probe", project: null, text: "检查第一章"}], failed: []}});
        expect((await fetch(new URL("/api/runtime/health", server.url!))).status).toBe(200);

        expect(await restart.request({force: true})).toEqual({ok: true});
        expect((await stopped(server)).exitCode).toBe(77);
    });

    it("取不到的工作也不放行：报告方抛错时 failed 非空，仍是 work-running", async () => {
        const {restart} = await start("work-failed", {reporters: [() => {
            throw new Error("报告方坏了");
        }]});
        expect(await restart.request({force: false})).toEqual({ok: false, code: "work-running", work: {items: [], failed: [{plugin: "test.restart-probe", project: null}]}});
    });

    it("项目子进程里在跑的工作也算：清单带项目 id", async () => {
        counter += 1;
        const root = join(tmp, `project-${String(counter)}`);
        await mkdir(join(root, "Book"), {recursive: true});
        const stateRoot = join(root, "state");
        const registered = await createProjectRegistry({stateRoot, cwd: root}).register(join(root, "Book"));
        if (!registered.ok) throw new Error(registered.detail);
        const forward = trackedProjectOutput(observed<string>());
        const {server, restart} = await start("project", {
            stateRoot,
            extra: {projectEntry: PROJECT_FIXTURE_ENTRY, projectEnv: {...process.env, NBOOK_TEST_PLUGINS: RUNNING_WORK_PROBE_ID, NBOOK_TEST_PROJECT_FAULT: "none"}, projectOutput: {stdout: forward, stderr: forward}},
        });
        leaseOf(await server.projects.acquire("book", "window-1"));
        expect(await restart.request({force: false})).toEqual({
            ok: false,
            code: "work-running",
            work: {items: [{plugin: RUNNING_WORK_PROBE_ID, project: registered.project.id, text: expect.stringContaining(projectWorkText("book"))}], failed: []},
        });
    }, 20_000);

    it("没有工作时不用 force：受理后服务端有序停止，以 77 结束；再请求一次照样受理", async () => {
        const {server, restart} = await start("idle");
        expect(await restart.request({force: false})).toEqual({ok: true});
        expect(await restart.request({force: false})).toEqual({ok: true});
        const outcome = await stopped(server);
        expect(outcome).toMatchObject({exitCode: 77, failures: []});
    });
});

describe("认领套接字上的 restart 请求（nbook restart 用，server-host.md 重启请求第 5 条）", () => {
    it("同步应答 ok，之后服务端有序停止、以 77 结束；有在跑的工作也照样（等同 force），重启标记照写", async () => {
        const {server, stateRoot} = await start("socket-restart", {reporters: [() => [{text: "检查第一章"}]]});
        expect(await requestNeuroBookRestart(stateRoot)).toEqual({state: "answered", reply: {ok: true}});
        expect((await stopped(server)).exitCode).toBe(77);
        expect(JSON.parse(await readFile(restartMarkerPath(stateRoot), "utf8"))).toMatchObject({runId: expect.any(String)});
    });

    it("认领之后、服务端装配好之前：应答 not-ready，认领照常", async () => {
        const stateRoot = join(tmp, "socket-not-ready");
        const claimed = await claimNeuroBook({stateRoot, kind: "product", report: () => undefined});
        if (!claimed.ok) throw new Error(claimed.reason);
        try {
            expect(await requestNeuroBookRestart(stateRoot)).toEqual({state: "answered", reply: {ok: false, code: "restart-unavailable", reason: "not-ready"}});
            expect(await queryNeuroBook(stateRoot)).toMatchObject({state: "running", instance: {pid: process.pid, status: "starting"}});
        } finally {
            await claimed.claim.release();
        }
    });

    it("不可重启时应答原因，服务端不停：没有托管者是 not-supervised，安全模式是 safe-mode", async () => {
        const unsupervised = await start("socket-unsupervised", {config: {restartSupervised: false}});
        expect(await requestNeuroBookRestart(unsupervised.stateRoot)).toEqual({state: "answered", reply: {ok: false, code: "restart-unavailable", reason: "not-supervised"}});
        expect((await fetch(new URL("/api/runtime/health", unsupervised.server.url!))).status).toBe(200);

        const stateRoot = join(tmp, "socket-safe-mode");
        const prepared = await prepareInstalledPlugins({root: join(stateRoot, "plugins"), profile: NEUROBOOK_PROFILE, safeMode: true});
        const safe = await start("socket-safe-mode", {stateRoot, extra: {prepared}});
        expect(await requestNeuroBookRestart(stateRoot)).toEqual({state: "answered", reply: {ok: false, code: "restart-unavailable", reason: "safe-mode"}});
        expect((await fetch(new URL("/api/runtime/health", safe.server.url!))).status).toBe(200);
    });
});

describe("立即重启：重启标记与引导里的 runId", () => {
    it("每次启动一个新的 runId；首次启动 restartedFrom 为 null", async () => {
        const first = await start("ids-1");
        const second = await start("ids-2");
        const a = await bootstrap(first.server);
        const b = await bootstrap(second.server);
        expect(a.runId).toEqual(expect.any(String));
        expect(a.runId).not.toBe(b.runId);
        expect(a.restartedFrom).toBeNull();
        expect(a.runId).toBe((await bootstrap(first.server)).runId);
    });

    it("重启：旧进程写下自己的 runId，新进程带 --restarted 时 restartedFrom 就是它，标记读完即删；之后的启动没有", async () => {
        const first = await start("handoff");
        const firstId = (await bootstrap(first.server)).runId;
        await first.restart.request({force: false});
        expect((await stopped(first.server)).exitCode).toBe(77);
        expect(JSON.parse(await readFile(restartMarkerPath(first.stateRoot), "utf8"))).toMatchObject({runId: firstId});

        const second = await start("handoff", {stateRoot: first.stateRoot, config: {restarted: true}});
        const afterRestart = await bootstrap(second.server);
        expect(afterRestart.restartedFrom).toBe(firstId);
        expect(afterRestart.runId).not.toBe(firstId);
        await expect(stat(restartMarkerPath(first.stateRoot))).rejects.toMatchObject({code: "ENOENT"});

        second.server.requestStop("test:done");
        await stopped(second.server);
        const third = await start("handoff", {stateRoot: first.stateRoot, config: {restarted: true}});
        expect((await bootstrap(third.server)).restartedFrom).toBeNull();
    });

    it("没有 --restarted（崩溃后重拉、首次启动）：留着的标记也不交出，并被删掉", async () => {
        const stateRoot = join(tmp, "stale");
        await mkdir(join(stateRoot, "run"), {recursive: true});
        await writeFile(restartMarkerPath(stateRoot), JSON.stringify({runId: "old", writtenAt: new Date().toISOString()}));
        const {server} = await start("stale", {stateRoot});
        expect((await bootstrap(server)).restartedFrom).toBeNull();
        await expect(stat(restartMarkerPath(stateRoot))).rejects.toMatchObject({code: "ENOENT"});
    });

    it("认领不到的进程不碰标记：状态根被别的实例占着时，第二个服务端以 1 退出，标记还在", async () => {
        const {stateRoot} = await start("claim-busy");
        await mkdir(join(stateRoot, "run"), {recursive: true});
        await writeFile(restartMarkerPath(stateRoot), JSON.stringify({runId: "pending", writtenAt: new Date().toISOString()}));
        const second = Bun.spawn(["bun", FIXTURE, "--restarted"], {env: {...process.env, NBOOK_STATE_ROOT: stateRoot, NBOOK_PORT: "0", NBOOK_RPC_PORT: "0"}, stdin: "ignore", stdout: "ignore", stderr: "ignore"});
        expect(await second.exited).toBe(1);
        expect(JSON.parse(await readFile(restartMarkerPath(stateRoot), "utf8"))).toMatchObject({runId: "pending"});
    });

    it("标记写不成：请求照样受理、服务端照常以 77 结束并写诊断，新进程没有 restartedFrom", async () => {
        const {server, restart, stateRoot} = await start("marker-fails");
        // run 是个文件，目录建不出来。
        await writeFile(join(stateRoot, "run"), "占着");
        expect(await restart.request({force: false})).toEqual({ok: true});
        expect((await stopped(server)).exitCode).toBe(77);
        const log = (await readFile(join(stateRoot, "logs", "server-current.jsonl"), "utf8")).split("\n").filter(Boolean).map((line) => JSON.parse(line) as {event: string});
        expect(log.map((line) => line.event)).toContain("server.restart.marker-failed");

        await rm(join(stateRoot, "run"));
        const next = await start("marker-fails", {stateRoot, config: {restarted: true}});
        expect((await bootstrap(next.server)).restartedFrom).toBeNull();
    });
});

describe("认领套接字上的 stop 请求与 hello 扩展身份字段", () => {
    it("就绪后 hello 应答携带 runId、runForm、startedAt 与 supervisorPid；stop 请求通过后服务端有序停止、以 0 结束", async () => {
        const {server, stateRoot} = await start("socket-stop-idle", {config: {restartSupervised: false}});
        const boot = await bootstrap(server);
        const found = await queryNeuroBook(stateRoot);
        expect(found).toMatchObject({
            state: "running",
            instance: {
                pid: process.pid,
                status: "ready",
                runId: boot.runId,
                runForm: "cli",
                startedAt: expect.any(Number),
            },
        });

        expect(await requestNeuroBookStop(stateRoot, {runId: boot.runId})).toEqual({
            state: "answered",
            reply: {ok: true, pid: process.pid, runId: boot.runId},
        });
        expect((await stopped(server)).exitCode).toBe(0);
        expect(await queryNeuroBook(stateRoot)).toEqual({state: "none"});
    }, 20_000);

    it("认领之后、服务端装配好之前收到 stop：应答 not-ready；runId 不匹配时应答 instance-changed 且服务端不停", async () => {
        const stateRoot = join(tmp, "socket-stop-not-ready");
        const claimed = await claimNeuroBook({stateRoot, kind: "product", report: () => undefined});
        if (!claimed.ok) throw new Error(claimed.reason);
        try {
            expect(await requestNeuroBookStop(stateRoot)).toEqual({state: "answered", reply: {ok: false, code: "not-ready"}});
        } finally {
            await claimed.claim.release();
        }

        const running = await start("socket-stop-mismatch");
        const currentRunId = (await bootstrap(running.server)).runId;
        expect(await requestNeuroBookStop(running.stateRoot, {runId: "wrong-run-id"})).toEqual({
            state: "answered",
            reply: {ok: false, code: "instance-changed", currentRunId},
        });
        expect((await fetch(new URL("/api/runtime/health", running.server.url!))).status).toBe(200);
    }, 20_000);

    it("有在跑的工作（含项目子进程工作）且未加 force：应答 work-running 且服务端不停；加 force: true 后有序停止并以 0 结束", async () => {
        counter += 1;
        const root = join(tmp, `stop-project-${String(counter)}`);
        await mkdir(join(root, "Book"), {recursive: true});
        const stateRoot = join(root, "state");
        const registered = await createProjectRegistry({stateRoot, cwd: root}).register(join(root, "Book"));
        if (!registered.ok) throw new Error(registered.detail);
        const forward = trackedProjectOutput(observed<string>());
        const {server} = await start("stop-with-work", {
            stateRoot,
            reporters: [() => [{text: "导出全书备份"}]],
            extra: {projectEntry: PROJECT_FIXTURE_ENTRY, projectEnv: {...process.env, NBOOK_TEST_PLUGINS: RUNNING_WORK_PROBE_ID, NBOOK_TEST_PROJECT_FAULT: "none"}, projectOutput: {stdout: forward, stderr: forward}},
        });
        leaseOf(await server.projects.acquire("book", "window-1"));

        const refused = await requestNeuroBookStop(stateRoot, {force: false});
        expect(refused).toEqual({
            state: "answered",
            reply: {
                ok: false,
                code: "work-running",
                work: {
                    items: [
                        {plugin: "test.restart-probe", project: null, text: "导出全书备份"},
                        {plugin: RUNNING_WORK_PROBE_ID, project: registered.project.id, text: expect.stringContaining(projectWorkText("book"))},
                    ],
                    failed: [],
                },
            },
        });
        expect((await fetch(new URL("/api/runtime/health", server.url!))).status).toBe(200);

        const forced = await requestNeuroBookStop(stateRoot, {force: true});
        expect(forced).toMatchObject({state: "answered", reply: {ok: true, pid: process.pid}});
        expect((await stopped(server)).exitCode).toBe(0);
    }, 20_000);
});
