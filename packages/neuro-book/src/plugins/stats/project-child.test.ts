/**
 * 真实项目子进程里的送数端（docs/specs/stats/local.md 输出 3、“状态与转换”的收口与三方同时记）：服务端实例、路由与项目管理器是
 * 真实的，项目子进程跑项目宿主的测试入口（产品插件里含统计的项目入口，另加激活时记数的 `test.stats-probe`）。前两组的服务端用
 * 注入时钟推过宽限期与 5 秒一写；子进程的时钟是系统时钟。最后一组是整个服务端正常退出（真实服务端，系统时钟）。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {EventEmitter} from "node:events";
import {mkdir, rm} from "node:fs/promises";
import {join} from "node:path";

import {helloFrame, openRawRpcSocket} from "@notnotype/nb-host/testing";
import {createConsoleExporterFactory, createConsoleFallback} from "@notnotype/nb-host/web";
import {createDiagnosticsPlugin, createDiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createRemoteNode} from "@notnotype/nb-runtime/remote";
import {createLinkPair} from "@notnotype/nb-runtime/remote/testing";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {createApplication} from "nbook/application";
import {definitionAt} from "nbook/manifest";
import {descriptor as projectsDescriptor} from "nbook/plugins/projects/plugin";
import {wordMetricContributions} from "nbook/plugins/projects/shared/word-metrics";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";
import {STATS_PROBE_COUNTER, STATS_PROBE_DAILY, STATS_PROBE_ID, STATS_PROBE_RECORDED_LINE, statsProbeServerPlugin} from "nbook/project/testing/stats-probe-plugin";
import {PROJECT_LIMIT_DEFAULTS} from "nbook/server/config";
import {manifestServerPlugins} from "nbook/server/plugins";
import {createProjectRegistry} from "nbook/server/projects/registry";
import {startClaimedServer} from "nbook/server/testing/claimed-server";
import {alive, GRACE_MS, killSpawnedProjects, leaseOf, observed, PROJECT_FIXTURE_ENTRY, projectHarness, revoked, trackedProjectOutput} from "nbook/server/testing/projects";
import type {ProjectHarness} from "nbook/server/testing/projects";
import {clockKey} from "nbook/shared/host";
import {localDate} from "nbook/shared/local-date";

import {FLUSH_DELAY_MS} from "./backend/engine";
import {statsBackendPlugin} from "./backend/plugin";
import {statsBrowserPlugin} from "./client/browser";
import {descriptor} from "./plugin";
import {ERROR_CODES_METRIC, statsKey, statsReadKey} from "./shared/contracts";
import type {StatsDay, StatsReadService, StatsService} from "./shared/contracts";

let tmp = "";

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-stats", "project-child");
});

afterEach(() => {
    killSpawnedProjects();
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const DAY_MS = 24 * 60 * 60 * 1000;
const silent = {error: () => undefined};

/** 服务端实例里拿只读服务的插件。 */
function readerPlugin(sink: {reader?: StatsReadService}): PluginDefinition {
    return {id: "test.stats-reader", entries: [defineEntry({id: "server", location: "server", activationEvents: ["onStartup"], dependencies: [{key: statsReadKey}], activate: (context) => {
        sink.reader = context.services.require(statsReadKey);
        return {};
    }})]};
}

/**
 * 项目管理的场地：服务端装诊断、Storage、统计与探针的声明；项目子进程装探针插件。子进程里跑的是产品插件，项目入口关闭时交当天的
 * 字数（stats/local.md 输出 8），所以服务端照产品装上 `nbook.projects` 的字数指标声明，不然这两笔按未声明丢弃。
 */
async function harness(env: Readonly<Record<string, string>>): Promise<{readonly h: ProjectHarness; readonly reader: StatsReadService}> {
    const sink: {reader?: StatsReadService} = {};
    const h = await projectHarness(tmp, {
        env: {NBOOK_TEST_PLUGINS: STATS_PROBE_ID, ...env},
        plugins: [
            createDiagnosticsPlugin({location: "server", store: createDiagnosticsStore({identity: {location: "server", instanceId: "hub"}}), exporter: createConsoleExporterFactory(silent), fallback: createConsoleFallback(silent)}),
            storageBackendPlugin,
            definitionAt("server", descriptor, statsBackendPlugin),
            statsProbeServerPlugin,
            {id: projectsDescriptor.id, entries: [], contributions: wordMetricContributions},
            readerPlugin(sink),
        ],
    });
    return {h, reader: sink.reader!};
}

/** 起项目 `book` 的一代，等探针记完数；交回租约与子进程的 pid。 */
async function openProject(h: ProjectHarness, generation: number) {
    const lease = leaseOf(await h.manager.acquire("book", "test"));
    const pid = await h.ready(generation);
    await h.output.until((line) => line.includes(STATS_PROBE_RECORDED_LINE));
    return {lease, pid};
}

/** 放掉租约、推过宽限期，等子进程退出：项目入口收口时送数端送出最后一批、等它结算之后子进程才退出。 */
async function closeProject(h: ProjectHarness, opened: Awaited<ReturnType<typeof openProject>>): Promise<void> {
    opened.lease.release();
    h.clock.advance(GRACE_MS);
    await revoked(opened.lease);
    expect(alive(opened.pid)).toBe(false);
}

/** 服务端写下攒着的一批，读 `from` 到 `to`。 */
async function readRange(h: ProjectHarness, reader: StatsReadService, from: string, to: string): Promise<StatsDay[]> {
    h.clock.advance(FLUSH_DELAY_MS);
    const result = await reader.range(from, to);
    if (!result.ok) throw new Error(JSON.stringify(result));
    return result.value;
}

/** 本进程里的窗口：浏览器内核实例经进程内链路连上场地的路由，装统计的浏览器入口与一个在 `test.stats-probe` 名下记数的插件。 */
async function windowOf(h: ProjectHarness, id: string): Promise<{readonly stats: StatsService; close(): Promise<void>}> {
    const node = createRemoteNode({instance: {id, kind: "browser", role: "client", project: null, client: id}, bind: null, clock: h.clock});
    const pair = createLinkPair();
    h.router.accept(pair.right);
    expect(await node.connect(pair.left)).toEqual({ok: true});
    let stats: StatsService | null = null;
    const app = createApplication(
        {identity: {location: "browser", instanceId: id, client: id}, stopSignal: new AbortController().signal, emergency: () => undefined},
        {
            capabilities: [{id: "host.clock", key: clockKey, create: () => h.clock}],
            plugins: [
                createDiagnosticsPlugin({location: "browser", store: createDiagnosticsStore({identity: {location: "browser", instanceId: id}}), exporter: createConsoleExporterFactory(silent), fallback: createConsoleFallback(silent)}),
                definitionAt("browser", descriptor, statsBrowserPlugin),
                {...statsProbeServerPlugin, entries: [defineEntry({id: "browser", location: "browser", activationEvents: ["onStartup"], dependencies: [{key: statsKey}], activate: (context) => {
                    stats = context.services.require(statsKey);
                    return {};
                }})]},
            ],
            gates: [],
            remote: node,
        },
    );
    expect(await app.startup).toMatchObject({status: "available", failures: []});
    return {
        stats: stats!,
        close: async () => {
            await app.stop();
            pair.left.close();
        },
    };
}

describe("送数端（真实项目子进程）", () => {
    it("输出 3：子进程里记的计数与每日数值原样落在带来的日期上，不按服务端此刻的本机日；关项目时不等 5 秒送出最后一批", async () => {
        const before = Date.now();
        const yesterday = localDate(before - DAY_MS);
        const {h, reader} = await harness({NBOOK_TEST_STATS_COUNT: "3", NBOOK_TEST_STATS_DAY: yesterday, NBOOK_TEST_STATS_WORDS: "321"});
        // 服务端的本机日放到后天：子进程里记的数不论送达时服务端是哪天，都落在子进程记它的那天。
        const later = new Date(before + 2 * DAY_MS);
        h.clock.advance(new Date(later.getFullYear(), later.getMonth(), later.getDate(), 0, 0, 30).getTime());
        const serverDay = localDate(h.clock.now());

        const opened = await openProject(h, 1);
        const childDays = new Set([localDate(before), localDate(Date.now())]);
        await closeProject(h, opened);

        const days = await readRange(h, reader, yesterday, serverDay);
        expect(days.find((entry) => entry.day === yesterday)?.metrics).toEqual({[STATS_PROBE_DAILY]: {"": 321}});
        const counted = days.filter((entry) => STATS_PROBE_COUNTER in entry.metrics);
        expect(counted.map((entry) => entry.metrics[STATS_PROBE_COUNTER])).toEqual([{"": 3}]);
        expect(childDays.has(counted[0]!.day)).toBe(true);
        expect(days.some((entry) => entry.day === serverDay)).toBe(false);
        expect(reader.status()).toMatchObject({dropped: 0, undercounted: 0});
    }, 30_000);

    it("状态与转换：两个窗口与一个项目子进程同时记同一指标，结果是三者之和", async () => {
        const {h, reader} = await harness({NBOOK_TEST_STATS_COUNT: "4"});
        h.clock.advance(Date.now());
        const first = await windowOf(h, "browser-1");
        const second = await windowOf(h, "browser-2");
        const opened = await openProject(h, 1);
        first.stats.count(STATS_PROBE_COUNTER, 2);
        second.stats.count(STATS_PROBE_COUNTER, 3);
        await first.close();
        await second.close();
        await closeProject(h, opened);

        const today = localDate(h.clock.now());
        const days = await readRange(h, reader, localDate(h.clock.now() - DAY_MS), today);
        const total = days.reduce((sum, entry) => sum + (entry.metrics[STATS_PROBE_COUNTER]?.[""] ?? 0), 0);
        expect(total).toBe(9);
    }, 30_000);

    it("输出 10：子进程里的错误码由统计的项目入口攒批、经它自己的远程访问送到服务端，按子进程里记录的来源插件计", async () => {
        const {h, reader} = await harness({NBOOK_TEST_STATS_ERROR_CODE: "E_CHILD"});
        h.clock.advance(Date.now());
        const label = `${STATS_PROBE_ID}:E_CHILD`;
        const counted = async (): Promise<number> => {
            const days = await readRange(h, reader, localDate(Date.now() - DAY_MS), localDate(h.clock.now()));
            return days.reduce((sum, entry) => sum + (entry.metrics[ERROR_CODES_METRIC]?.[label] ?? 0), 0);
        };
        const opened = await openProject(h, 1);
        // 子进程的时钟是系统时钟，它的送数端 5 秒后才送；收口时这一条已经送不出去（入口自己的远程访问随收口取消），所以先等它到。
        await waitUntil("子进程的错误码送到服务端", async () => (await counted()) > 0, {timeoutMs: 20_000, intervalMs: 200});
        await closeProject(h, opened);
        expect(await counted()).toBe(1);
    }, 40_000);
});

describe("服务端整体正常退出", () => {
    it("状态与转换：项目子进程收口时送的最后一批赶在服务端撤回 nbook.stats/record 之前送到，重启后读得到", async () => {
        const root = join(tmp, "whole-server");
        await mkdir(join(root, "Book"), {recursive: true});
        const stateRoot = join(root, "state");
        const registered = await createProjectRegistry({stateRoot, cwd: root}).register(join(root, "Book"));
        if (!registered.ok) throw new Error(registered.detail);
        const start = async (extra: ReadonlyArray<PluginDefinition>, output: ReturnType<typeof observed<string>>) => {
            const forward = trackedProjectOutput(output);
            const server = await startClaimedServer({
                config: {host: "127.0.0.1", port: 0, stateRoot, logDirectory: join(stateRoot, "logs"), webRoot: null, stopStdin: false, rpcPort: 0, shiftPorts: false, allowedOrigins: [], restartSupervised: false, restarted: false, projects: PROJECT_LIMIT_DEFAULTS},
                plugins: (context) => [...manifestServerPlugins(context), statsProbeServerPlugin, ...extra],
                process: new EventEmitter(),
                writeFatal: () => undefined,
                projectEntry: PROJECT_FIXTURE_ENTRY,
                projectEnv: {...process.env, NBOOK_TEST_PLUGINS: STATS_PROBE_ID, NBOOK_TEST_STATS_COUNT: "7"},
                projectOutput: {stdout: forward, stderr: forward},
            });
            await server.ready;
            return server;
        };

        const before = Date.now();
        const output = observed<string>();
        const server = await start([], output);
        // 窗口绑定 `book`，服务端为它起项目子进程；探针在子进程里记数。
        const socket = openRawRpcSocket(server.rpcUrl);
        await socket.opened;
        socket.send(helloFrame({id: "browser-1", kind: "browser", role: "client", project: null, client: "profile-1"}, {bind: {project: "book"}}));
        expect(await socket.next((frame) => frame.type === "welcome" || frame.type === "reject")).toMatchObject({type: "welcome"});
        await output.until((line) => line.includes(STATS_PROBE_RECORDED_LINE));
        // 不等 5 秒，直接让整个服务端正常退出。
        server.requestStop("test");
        expect(await server.stopped).toMatchObject({exitCode: 0});

        const sink: {reader?: StatsReadService} = {};
        const again = await start([readerPlugin(sink)], observed<string>());
        try {
            const read = await sink.reader!.range(localDate(before), localDate(Date.now()));
            expect(read).toMatchObject({ok: true});
            const total = read.ok ? read.value.reduce((sum, entry) => sum + (entry.metrics[STATS_PROBE_COUNTER]?.[""] ?? 0), 0) : 0;
            expect(total).toBe(7);
        } finally {
            again.requestStop("test");
            await again.stopped;
        }
    }, 60_000);
});
