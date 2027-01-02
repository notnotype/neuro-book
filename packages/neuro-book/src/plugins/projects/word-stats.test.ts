/**
 * 项目入口把字数交给本机统计（docs/specs/stats/local.md 输出 8、验收 3）：打开时补交记录里那一天、运行中换日、关闭时交当天；
 * 统计插件不在时项目统计照常。
 *
 * 前三组在进程内：服务端与项目实例都是真实内核实例，经进程内链路接到真实路由，装真实的 Files、Storage、方言、统计与项目插件，
 * 两边共用一个手动时钟，跨日由测试推进。最后一组是真实的项目子进程（项目管理器起的，跑产品插件），子进程的时钟是系统时钟。
 * “上次关闭时没送出”用直接写好的 `projects.stats` 记录模拟。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";

import {createConsoleExporterFactory, createConsoleFallback} from "@notnotype/nb-host/web";
import type {Application} from "@notnotype/nb-runtime/application";
import {createDiagnosticsPlugin, createDiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import type {DiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {ActivationContext, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createRemoteNode, createRemoteRouter} from "@notnotype/nb-runtime/remote";
import type {InstanceDescriptor} from "@notnotype/nb-runtime/remote";
import {createLinkPair} from "@notnotype/nb-runtime/remote/testing";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {createApplication} from "nbook/application";
import {definitionAt} from "nbook/manifest";
import {filesBackendPlugin} from "nbook/plugins/files/backend/plugin";
import {descriptor as filesDescriptor} from "nbook/plugins/files/plugin";
import {descriptor as markdownDescriptor} from "nbook/plugins/markdown/plugin";
import {BUILTIN_DIALECT_TABLE} from "nbook/plugins/markdown/shared/contracts";
import {markdownProjectPlugin} from "nbook/plugins/markdown/shared/plugin";
import {BATCH_DELAY_MS} from "nbook/plugins/files/backend/changes";
import {DAILY_FLUSH_DELAY_MS, FLUSH_DELAY_MS} from "nbook/plugins/stats/backend/engine";
import {statsBackendPlugin} from "nbook/plugins/stats/backend/plugin";
import {statsProjectPlugin} from "nbook/plugins/stats/client/project";
import {faultyStorage, noFaults} from "nbook/plugins/stats/testing/world";
import {descriptor as statsDescriptor} from "nbook/plugins/stats/plugin";
import {statsReadKey} from "nbook/plugins/stats/shared/contracts";
import type {StatsDay, StatsReadService} from "nbook/plugins/stats/shared/contracts";
import {createPartition} from "nbook/plugins/storage/backend/partition";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";
import {descriptor as storageDescriptor} from "nbook/plugins/storage/plugin";
import {alive, GRACE_MS, killSpawnedProjects, leaseOf, projectHarness, revoked} from "nbook/server/testing/projects";
import type {ProjectHarness} from "nbook/server/testing/projects";
import {clockKey, stateRootKey} from "nbook/shared/host";
import {localDate} from "nbook/shared/local-date";
import {currentProjectKey} from "nbook/shared/projects";

import {descriptor} from "./plugin";
import {projectsProjectPlugin, REPORT_INTERVAL_MS} from "./project/plugin";
import {wordRulesFingerprint} from "./project/stats-tracker";
import {projectStatsRemoteContract} from "./shared/contracts";
import type {ProjectStatsSnapshot} from "./shared/contracts";
import {PROJECT_STATS_RECORD} from "./shared/stats-record";
import {WORD_METRICS, wordMetricContributions} from "./shared/word-metrics";

let tmp = "";
let counter = 0;
const closers: Array<() => Promise<void>> = [];

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-projects", "word-stats");
});

afterEach(async () => {
    killSpawnedProjects();
    for (const close of closers.splice(0).reverse()) await close();
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const DAY_MS = 24 * 60 * 60 * 1000;
/** 本地时间的毫秒数（月份从 1 起）。 */
const at = (year: number, month: number, day: number, hour = 0, minute = 0): number => new Date(year, month - 1, day, hour, minute).getTime();
const hanzi = (count: number): string => "字".repeat(count);

const CURRENT_WORD_RULES = wordRulesFingerprint(BUILTIN_DIALECT_TABLE);
const BINDER_ONE = "<binder nextId=\"2\"><chapter id=\"1\" title=\"第一章\"/></binder>\n";
const CHAPTER_ONE = "manuscripts.binder/00001-第一章.md";

/** 记录里的一份快照，按产品当前口径（`binder:<内置方言指纹>`）记的。 */
function recorded(fields: {readonly words: number; readonly date: string; readonly baseline: number; readonly wordRules?: string | null}): ProjectStatsSnapshot {
    const wordRules = fields.wordRules === undefined ? CURRENT_WORD_RULES : fields.wordRules;
    return {computedAt: "2026-10-09T08:30:00.000Z", words: fields.words, files: 1, unreadable: 0, today: {date: fields.date, baseline: fields.baseline}, last: null, ...(wordRules === null ? {} : {wordRules})};
}

/** 服务端实例起来之前，以 `nbook.projects` 的身份直接往 user 分区写项目 `id` 的统计记录。 */
async function seedRecord(stateRoot: string, id: string, value: ProjectStatsSnapshot): Promise<void> {
    await mkdir(join(stateRoot, "storage"), {recursive: true});
    const partition = createPartition({path: join(stateRoot, "storage", "user.sqlite")});
    try {
        const registered = partition.register(descriptor.id, PROJECT_STATS_RECORD.descriptor);
        if (!registered.ok) throw new Error(registered.detail);
        const written = partition.write({owner: descriptor.id, key: PROJECT_STATS_RECORD.key, resource: id, client: ""}, PROJECT_STATS_RECORD.descriptor, {kind: "save", value, expect: null});
        if (!written.ok) throw new Error(written.detail);
    } finally {
        partition.close();
    }
}

/** 服务端实例关掉之后读项目 `id` 的统计记录。 */
function readRecord(stateRoot: string, id: string): unknown {
    const partition = createPartition({path: join(stateRoot, "storage", "user.sqlite")});
    try {
        const registered = partition.register(descriptor.id, PROJECT_STATS_RECORD.descriptor);
        if (!registered.ok) throw new Error(registered.detail);
        const snapshot = partition.read({owner: descriptor.id, key: PROJECT_STATS_RECORD.key, resource: id, client: ""}, PROJECT_STATS_RECORD.descriptor);
        return snapshot.status === "ok" ? snapshot.value : snapshot.status;
    } finally {
        partition.close();
    }
}

interface Sink {
    reader?: StatsReadService;
    remote?: ActivationContext["remote"];
}

/**
 * 服务端实例里的 `nbook.projects`：只有字数指标的顶层声明（统计的服务端只收声明过的），另有一个入口留下只读服务与远程访问
 * （问项目实例的统计算完没有）。不装真正的服务端入口：它要项目管理的宿主能力，与这里要测的无关。
 */
function projectsOnServer(sink: Sink, withReader: boolean): PluginDefinition {
    return {
        id: descriptor.id,
        contributions: wordMetricContributions,
        entries: [defineEntry({id: "server", location: "server", activationEvents: ["onStartup"], dependencies: withReader ? [{key: statsReadKey}] : [], activate: (context) => {
            if (withReader) sink.reader = context.services.require(statsReadKey);
            sink.remote = context.remote;
            return {};
        }})],
    };
}

/** 服务端写下攒着的一批，读 `from` 到 `to` 里字数的两个指标（每天：标签 → 值）。 */
async function words(advance: (ms: number) => void, reader: StatsReadService, from: string, to: string): Promise<Record<string, {readonly added?: Record<string, number>; readonly total?: Record<string, number>}>> {
    advance(FLUSH_DELAY_MS);
    const result = await reader.range(from, to);
    if (!result.ok) throw new Error(JSON.stringify(result));
    return Object.fromEntries(result.value.map((day: StatsDay) => [day.day, {
        ...(day.metrics[WORD_METRICS.added] === undefined ? {} : {added: day.metrics[WORD_METRICS.added]}),
        ...(day.metrics[WORD_METRICS.total] === undefined ? {} : {total: day.metrics[WORD_METRICS.total]}),
    }]));
}

// ---------- 进程内 ----------

/** 进程内场地里的项目 id（同时是 Storage 记录的资源 id 与字数指标的标签）。 */
const ID = "book-1";

interface World {
    readonly clock: ManualClock;
    readonly root: string;
    readonly sink: Sink;
    /** 起项目的第 `generation` 代，等首扫完成；`stop()` 停掉这一代并断言收口干净。 */
    open(generation: number): Promise<{stop(): Promise<void>}>;
    /** 停服务端实例、关路由；之后才能直接读状态根里的记录。 */
    close(): Promise<void>;
}

/**
 * 服务端实例（状态根在 `<根>/state`）与项目实例（目录 `<根>/Book`）经进程内链路接到同一个路由，共用一个手动时钟；帧经 JSON
 * 编解码，与产品里的 Bun IPC 一样。`withStats` 为假时两边都不装统计插件；`storage` 换掉服务端的存储（统计的存储故障注入）。
 */
async function world(options: {readonly files: Readonly<Record<string, string>>; readonly record?: ProjectStatsSnapshot; readonly now: number; readonly withStats?: boolean; readonly storage?: PluginDefinition}): Promise<World> {
    counter += 1;
    const root = join(tmp, `case-${String(counter)}`);
    await mkdir(join(root, "Book"), {recursive: true});
    for (const [path, text] of Object.entries(options.files)) {
        const target = join(root, "Book", path);
        await mkdir(dirname(target), {recursive: true});
        await writeFile(target, text);
    }
    if (options.record !== undefined) await seedRecord(join(root, "state"), ID, options.record);
    const withStats = options.withStats ?? true;
    const sink: Sink = {};
    const clock = new ManualClock();
    clock.advance(options.now);
    const silent = {error: () => undefined};
    const diagnosticsFor = (location: string, instanceId: string): {readonly plugin: PluginDefinition; readonly store: DiagnosticsStore} => {
        const store = createDiagnosticsStore({identity: {location, instanceId}});
        return {store, plugin: createDiagnosticsPlugin({location, store, exporter: createConsoleExporterFactory(silent), fallback: createConsoleFallback(silent)})};
    };
    const started = async (app: Application): Promise<Application> => {
        const startup = await app.startup;
        if (startup.status !== "available" || startup.failures.length > 0) throw new Error(`实例没有正常启动：${JSON.stringify(startup)}`);
        return app;
    };

    const hubNode = createRemoteNode({instance: {id: "hub", kind: "server", role: "hub", project: null, client: null}, clock});
    const hub = createApplication(
        {identity: {location: "server", instanceId: "hub"}, stopSignal: new AbortController().signal, emergency: () => undefined},
        {
            capabilities: [
                {id: "host.state-root", key: stateRootKey, create: () => ({path: join(root, "state")})},
                {id: "host.clock", key: clockKey, create: () => clock},
            ],
            plugins: [
                diagnosticsFor("server", "hub").plugin,
                definitionAt("server", filesDescriptor, filesBackendPlugin),
                definitionAt("server", storageDescriptor, options.storage ?? storageBackendPlugin),
                ...(withStats ? [definitionAt("server", statsDescriptor, statsBackendPlugin)] : []),
                projectsOnServer(sink, withStats),
            ],
            gates: [],
            remote: hubNode,
        },
    );
    const router = createRemoteRouter(hubNode, {});
    let closed = false;
    const close = async (): Promise<void> => {
        if (closed) return;
        closed = true;
        expect(await hub.stop()).toMatchObject({status: "closed"});
        router.close();
    };
    closers.push(close);
    await started(hub);

    return {
        clock,
        root,
        sink,
        close,
        open: async (generation) => {
            const instance: InstanceDescriptor = {id: `project:${ID}#${String(generation)}`, kind: "project", role: "project", project: {id: ID, generation}, client: null};
            const node = createRemoteNode({instance, clock});
            const current = {id: ID, name: "book", generation, root: join(root, "Book")};
            const diagnostics = diagnosticsFor("project", instance.id);
            const app = createApplication(
                {identity: {location: "project", instanceId: instance.id}, stopSignal: new AbortController().signal, emergency: () => undefined},
                {
                    capabilities: [
                        {id: "project.current", key: currentProjectKey, create: () => current},
                        {id: "host.clock", key: clockKey, create: () => clock},
                    ],
                    plugins: [
                        diagnostics.plugin,
                        definitionAt("project", filesDescriptor, filesBackendPlugin),
                        definitionAt("project", storageDescriptor, storageBackendPlugin),
                        definitionAt("project", markdownDescriptor, markdownProjectPlugin),
                        ...(withStats ? [definitionAt("project", statsDescriptor, statsProjectPlugin)] : []),
                        definitionAt("project", descriptor, projectsProjectPlugin),
                    ],
                    gates: [],
                    remote: node,
                },
            );
            const pair = createLinkPair();
            router.accept(pair.right, {expect: instance});
            const connected = await node.connect(pair.left);
            if (!connected.ok) throw new Error(`项目实例连不上路由：${JSON.stringify(connected)}`);
            await started(app);
            await waitUntil("首次统计完成", () => diagnostics.store.query({}).records.some((record) => record.event === "projects.stats.scanned"));
            return {
                stop: async () => {
                    expect(await app.stop()).toMatchObject({status: "closed"});
                    pair.left.close();
                },
            };
        },
    };
}

const D = at(2026, 11, 20, 12);
const day = (offset: number): string => localDate(D + offset * DAY_MS);

describe("Spec stats.local 输出 8、验收 3：项目入口交出字数（进程内）", () => {
    it("打开时补交记录里那一天（净增可以为负）；关闭时交当天到此刻的值；中间没打开的那天缺测，前后的数不受影响", async () => {
        // 上次在两天前打开：那天从 150 字删到 120 字，关闭时那一批没送出。今天目录里有 200 字正文与 5 万字 reference（reference 不计入）。
        const w = await world({
            files: {"manuscripts.binder/binder.xml": BINDER_ONE, [CHAPTER_ONE]: hanzi(200), "reference/参考资料.md": hanzi(50_000)},
            record: recorded({words: 120, date: day(-2), baseline: 150}),
            now: D,
        });
        const first = await w.open(1);
        await first.stop();
        const once = await words((ms) => w.clock.advance(ms), w.sink.reader!, day(-3), day(0));
        expect(once).toEqual({
            [day(-2)]: {added: {[ID]: -30}, total: {[ID]: 120}},
            [day(0)]: {added: {[ID]: 80}, total: {[ID]: 200}},
        });

        // 隔一天再打开：上次关闭时已经交过的那天按记录再交一次（同一天留最后一次，值不变）；今天没写字，净增为零。
        w.clock.advance(2 * DAY_MS);
        const second = await w.open(2);
        await second.stop();
        expect(await words((ms) => w.clock.advance(ms), w.sink.reader!, day(-3), day(2))).toEqual({
            ...once,
            [day(2)]: {added: {[ID]: 0}, total: {[ID]: 200}},
        });
    }, 30_000);

    it("从旧版全目录统计快照升级打开：不补交旧口径里含参考资料的跨日记录，今天按新口径净增为 0 且总字数只含正文", async () => {
        const w = await world({
            files: {"manuscripts.binder/binder.xml": BINDER_ONE, [CHAPTER_ONE]: hanzi(200), "reference/参考资料.md": hanzi(100_000)},
            record: recorded({words: 100_200, date: day(-2), baseline: 100_000, wordRules: BUILTIN_DIALECT_TABLE.fingerprint}),
            now: D,
        });
        const opened = await w.open(1);
        await opened.stop();
        expect(await words((ms) => w.clock.advance(ms), w.sink.reader!, day(-3), day(0))).toEqual({
            [day(0)]: {added: {[ID]: 0}, total: {[ID]: 200}},
        });
    }, 30_000);

    it("运行中跨过两个午夜：交出前一天与中间那天（净增为零、总数是换日时的），关闭时再交当天", async () => {
        const evening = at(2026, 11, 20, 23, 30);
        const w = await world({files: {"manuscripts.binder/binder.xml": BINDER_ONE, [CHAPTER_ONE]: hanzi(200)}, record: recorded({words: 200, date: localDate(evening), baseline: 190}), now: evening});
        const opened = await w.open(1);
        w.clock.advance(at(2026, 11, 22, 1) - w.clock.now());
        await opened.stop();
        expect(await words((ms) => w.clock.advance(ms), w.sink.reader!, "2026-11-19", "2026-11-22")).toEqual({
            "2026-11-20": {added: {[ID]: 10}, total: {[ID]: 200}},
            "2026-11-21": {added: {[ID]: 0}, total: {[ID]: 200}},
            "2026-11-22": {added: {[ID]: 0}, total: {[ID]: 200}},
        });
    }, 30_000);

    it("项目开着时：写正文之后立即交出当天到此刻的值，改 reference/ 不触发字数上报", async () => {
        const w = await world({
            files: {"manuscripts.binder/binder.xml": BINDER_ONE, [CHAPTER_ONE]: hanzi(200), "reference/参考资料.md": hanzi(50_000)},
            record: recorded({words: 200, date: day(0), baseline: 190}),
            now: D,
        });
        const opened = await w.open(1);
        await writeFile(join(w.root, "Book", "reference", "参考资料.md"), hanzi(90_000));
        await writeFile(join(w.root, "Book", CHAPTER_ONE), hanzi(260));
        // 一步步推过文件变化的合并、交数的间隔与每日数值的短攒批，直到读到今天的新值；项目一直开着。总共推过的时间要远小于记录的
        // 写入间隔（30 秒）与普通记数的攒批（5 秒）。
        const began = w.clock.now();
        const read = async (): Promise<Awaited<ReturnType<typeof words>>> => words(() => w.clock.advance(DAILY_FLUSH_DELAY_MS), w.sink.reader!, day(0), day(0));
        await waitUntil("统计里读到今天的新值", async () => {
            w.clock.advance(BATCH_DELAY_MS);
            if (w.clock.now() - began < 3000) w.clock.advance(REPORT_INTERVAL_MS);
            return (await read())[day(0)]?.total?.[ID] === 260;
        }, {intervalMs: 50});
        expect(await read()).toEqual({[day(0)]: {added: {[ID]: 70}, total: {[ID]: 260}}});
        await opened.stop();
    }, 30_000);

    it("验收 4：统计的存储不可写时，项目照常打开、关闭并写下自己的统计记录，统计的状态为降级", async () => {
        const faults = noFaults();
        faults.writes = "all";
        const w = await world({files: {"manuscripts.binder/binder.xml": BINDER_ONE, [CHAPTER_ONE]: hanzi(42)}, now: D, storage: faultyStorage(faults)});
        const opened = await w.open(1);
        await opened.stop();
        // 推过一次写入、等它排完：统计写不进去，关闭时交的字数丢弃。
        expect(await words((ms) => w.clock.advance(ms), w.sink.reader!, day(-1), day(1))).toEqual({});
        expect(w.sink.reader!.status().state).toBe("degraded");
        expect(w.sink.reader!.status().undercounted).toBeGreaterThan(0);
        await w.close();
        // 项目自己的记录（不在统计的记录里）照常写下。
        expect(readRecord(join(w.root, "state"), ID)).toMatchObject({words: 42, today: {date: day(0), baseline: 42}});
    }, 30_000);

    it("统计插件不在：项目入口照常激活、统计、关闭时写下记录", async () => {
        const w = await world({files: {"manuscripts.binder/binder.xml": BINDER_ONE, [CHAPTER_ONE]: hanzi(42)}, now: D, withStats: false});
        const opened = await w.open(1);
        await opened.stop();
        await w.close();
        expect(readRecord(join(w.root, "state"), ID)).toMatchObject({words: 42, today: {date: day(0), baseline: 42}});
    }, 30_000);
});

// ---------- 真实项目子进程 ----------

describe("Spec stats.local 输出 8：真实项目子进程", () => {
    it("打开时补交记录里那一天，关闭时交当天；统计门面在项目入口交完当天之后才释放", async () => {
        const now = Date.now();
        const today = localDate(now);
        const earlier = localDate(now - 2 * DAY_MS);
        const sink: Sink = {};
        const silent = {error: () => undefined};
        const h: ProjectHarness = await projectHarness(tmp, {
            plugins: [
                createDiagnosticsPlugin({location: "server", store: createDiagnosticsStore({identity: {location: "server", instanceId: "hub"}}), exporter: createConsoleExporterFactory(silent), fallback: createConsoleFallback(silent)}),
                storageBackendPlugin,
                definitionAt("server", statsDescriptor, statsBackendPlugin),
                projectsOnServer(sink, true),
            ],
            prepare: async (paths) => {
                await mkdir(join(paths.root, "Book", "manuscripts.binder"), {recursive: true});
                await writeFile(join(paths.root, "Book", "manuscripts.binder", "binder.xml"), BINDER_ONE);
                await writeFile(join(paths.root, "Book", CHAPTER_ONE), hanzi(200));
                await mkdir(join(paths.root, "Book", "reference"), {recursive: true});
                await writeFile(join(paths.root, "Book", "reference", "参考资料.md"), hanzi(50_000));
                await seedRecord(paths.stateRoot, paths.project.id, recorded({words: 120, date: earlier, baseline: 150}));
            },
        });
        // 服务端的本机日与子进程一致（统计只收今天前后范围内的日子）。
        h.clock.advance(now);
        const id = h.project.id;

        const lease = leaseOf(await h.manager.acquire("book", "test"));
        const pid = await h.ready(1);
        const stats = sink.remote!.use(projectStatsRemoteContract).at({project: id});
        await waitUntil("子进程里首次统计完成", async () => {
            const current = await stats.current({});
            return current.ok && current.value.status === "complete";
        }, {timeoutMs: 20_000, intervalMs: 100});
        lease.release();
        h.clock.advance(GRACE_MS);
        await revoked(lease);
        expect(alive(pid)).toBe(false);

        expect(await words((ms) => h.clock.advance(ms), sink.reader!, localDate(now - 3 * DAY_MS), today)).toEqual({
            [earlier]: {added: {[id]: -30}, total: {[id]: 120}},
            [today]: {added: {[id]: 80}, total: {[id]: 200}},
        });
        expect(sink.reader!.status()).toMatchObject({dropped: 0, undercounted: 0});
    }, 40_000);
});
