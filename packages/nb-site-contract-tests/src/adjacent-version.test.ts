/**
 * 相邻版本可互换（`site.operations` 输出 7、验收 2）：本版本执行过迁移、写过数据的数据目录交给上一个版本的程序，它仍能启动、
 * 通过就绪检查并正常读写。上一个版本的程序由 `NB_SITE_PREVIOUS_SERVER_COMMAND` 给出（JSON 数组形式的 argv）；没设时整组跳过，
 * 组名里写明跳过的原因，运行结果里看得到，不算通过。CI 与本机都用 `nb-site-server` 的 `build:previous` 打出基准提交的程序。
 *
 * 上一个版本还没有的接口不测（验收 2 的最后一句）。有没有由给出程序的一方按上一个版本的源码说，经
 * `NB_SITE_PREVIOUS_WITHOUT_INGEST`、`NB_SITE_PREVIOUS_WITHOUT_TELEMETRY_JOBS` 传进来；用例不看上一个版本回不回 404 自己判断，
 * 否则上一个版本把写入口弄丢了也会被当成“还没有”放过去。跳过的用例在名字里写明原因。
 *
 * 上报按收集清单第 1 版造：上一个版本只认识它发布时的清单，第 1 版是哪个版本都认识的。
 * 登录（验收 2 的“登录可用”）等账号模块有了接口（t07）再加进来。
 *
 * 时间预算与顺序：起停进程、跨进程的一串读写都放在 `beforeAll` 里；用例只断言记下的结果，不发请求，打乱顺序也不互相影响。
 */

import {beforeAll, describe, expect, it} from "bun:test";
import {Value} from "typebox/value";

import {ANONYMOUS_MANIFESTS, BreakdownResponse, DASHBOARD_PATHS} from "@notnotype/nb-site-telemetry-contract";

import {
    commandFromEnv,
    flagFromEnv,
    PREVIOUS_SERVER_COMMAND_ENV,
    PREVIOUS_WITHOUT_INGEST_ENV,
    PREVIOUS_WITHOUT_TELEMETRY_JOBS_ENV,
    useSiteSandbox,
    type CommandResult,
    type JsonResponse,
    type ProcessOptions,
    type SiteProcess,
} from "./testing/site";
import {dashboardRequest, signInDashboardAdmin} from "./testing/dashboard";
import {createAdmin, IDENTITY_SITE_ENV} from "./testing/identity";
import {dailyReport, sendReport, type IngestResponse, type Report} from "./testing/telemetry";

const sandbox = useSiteSandbox("nb-site-contract-tests adjacent-version.test.ts");

const previous = commandFromEnv(PREVIOUS_SERVER_COMMAND_ENV);
const withoutIngest = flagFromEnv(PREVIOUS_WITHOUT_INGEST_ENV);
const withoutJobs = flagFromEnv(PREVIOUS_WITHOUT_TELEMETRY_JOBS_ENV);
const title = previous === undefined ? `相邻版本可互换（输出 7、验收 2）：跳过，没设 ${PREVIOUS_SERVER_COMMAND_ENV}` : "相邻版本可互换（输出 7、验收 2）";
const noIngest = withoutIngest ? `：跳过，${PREVIOUS_WITHOUT_INGEST_ENV}=1（上一个版本还没有统计的写入口）` : "";
const noJobs = withoutIngest || withoutJobs ? `：跳过，${withoutIngest ? PREVIOUS_WITHOUT_INGEST_ENV : PREVIOUS_WITHOUT_TELEMETRY_JOBS_ENV}=1` : "";

/** 起停三四个进程的一串步骤；每个进程起来只要几百毫秒，留够负载高时的余量。 */
const SETUP_TIMEOUT_MS = 60_000;
const DAY_MS = 86_400_000;

const FIRST_MANIFEST = ANONYMOUS_MANIFESTS.get(1);
if (FIRST_MANIFEST === undefined) throw new Error("the telemetry contract has no anonymous manifest version 1");

/** 收集清单第 1 版的一份每日上报，每次编号不同。 */
function firstManifestReport(): Report {
    return dailyReport({anonymous: FIRST_MANIFEST});
}

/**
 * 第一组两个版本记入的上报都带这个应用版本：特征明显，所读的两天里只有带着它的上报，聚合里它的份数就是两个版本各自算进去的
 * 加起来。
 */
const HANDOVER_APP_VERSION = "88.77.66-handover";
/** 每个版本先记入的份数：不少于小格子的门槛 5（`site.telemetry-dashboard` 输出 5），读的时候它单独成一行。 */
const HANDOVER_REPORTS = 5;

/** 第一组的管理员：本版本上经看板接口读聚合要登录。 */
const ADMIN = "handover";
const PASSWORD = "handover-PW-k4Rz62";
const ADMIN_SOURCE = "192.0.2.7";
/**
 * 上报的来源地址。本版本起进程带 `IDENTITY_SITE_ENV`（登录要按来源计），没有 `X-Forwarded-For` 的请求取不到来源、写入口回 503；
 * 上一个版本不带这个环境，它不信任代理，忽略这个头。
 */
const REPORT_SOURCE = "198.51.100.47";

function handoverReport(): Report {
    return {...firstManifestReport(), appVersion: HANDOVER_APP_VERSION};
}

function send(url: string, report: Report): Promise<IngestResponse> {
    return sendReport(url, "daily", report, {headers: {"X-Forwarded-For": REPORT_SOURCE}});
}

/** 第 `day` 天（UTC 1970-01-01 起）写成 `YYYY-MM-DD`。 */
function dayText(day: number): string {
    return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/**
 * 在本版本上登录、经看板接口读第 `day` 天与次日 `HANDOVER_APP_VERSION` 的份数之和。读两天：记入跨过 UTC 午夜时份数分在两天里，
 * 只读一天会把“没有累加”与“落到了次日”混在一起。某一天不满 5 份时它被合并进 `rest`；所读的两天里只有它，`rest` 只会是它。
 */
async function handoverCount(site: SiteProcess, day: number): Promise<number> {
    const jar = await signInDashboardAdmin(site.url, ADMIN, PASSWORD, ADMIN_SOURCE);
    let total = 0;
    for (const read of [day, day + 1]) {
        const response = await dashboardRequest(site.url, jar, DASHBOARD_PATHS.breakdown, `?dimension=version&day=${dayText(read)}`);
        if (response.status !== 200 || !Value.Check(BreakdownResponse, response.body)) {
            throw new Error(`breakdown for ${dayText(read)} answered ${String(response.status)}: ${JSON.stringify(response.body)}`);
        }
        for (const segment of (response.body as BreakdownResponse).segments) {
            total += segment.rows.find((row) => row.value === HANDOVER_APP_VERSION)?.reports ?? segment.rest?.reports ?? 0;
        }
    }
    return total;
}

/** 断言里只比状态码与响应体；响应头里有每次不同的请求编号。 */
function outcome(response: {readonly status: number; readonly body: unknown}): {readonly status: number; readonly body: unknown} {
    return {status: response.status, body: response.body};
}

/** 起 `serve` 并等到就绪；就绪之前退出或超时都抛错，错误里带进程的输出。 */
async function startReady(options: ProcessOptions): Promise<SiteProcess> {
    const site = await sandbox.start(options);
    await site.ready();
    return site;
}

/** 停一个中途的进程：一串步骤里下一个进程要接管同一个数据目录，这一个必须先干净地退出、放掉库锁。 */
async function stopCleanly(site: SiteProcess, what: string): Promise<void> {
    const code = await site.stop();
    if (code !== 0) throw new Error(`${what} exited with ${String(code)} on SIGTERM\nstderr:\n${site.stderr()}`);
}

describe.skipIf(previous === undefined)(title, () => {
    /**
     * 一条有序的场景：本版本记入 5 份、算进聚合；交给上一个版本，它接着记入、算进聚合，重发与新记入，拨钟跑两个任务；
     * 再换回本版本，经看板接口读聚合的份数。后面的步骤会改变前面的前提（拨钟、删掉本版本记入的那一份），所以每一步都在
     * `beforeAll` 里按顺序做、记下结果，用例只断言记下的结果，打乱用例的顺序（`--randomize`）也不受影响。
     *
     * 份数只在本版本上读（上一个版本可能还没有看板接口）：交出去之前读一次，换回本版本之后再读一次。换回的本版本两个任务
     * `initialDelayMs` 为 0，启动即跑 `aggregate` 与 `purge`：上一个版本在 +8 天重发的那份会被这次 `aggregate` 算进 +8 天，
     * 不碰所读的两天；所读的两天在上一个版本的 `runJob` 里已经算完，所以读之前不用等这次任务。读的时候也就验了
     * “删除原始上报之后聚合数不变”。
     */
    describe("本版本迁移并写过的数据目录交给上一个版本", () => {
        let migrated: CommandResult;
        let recorded: IngestResponse;
        let aggregatedByCurrent: JsonResponse;
        let countByCurrent: number;
        let site: SiteProcess;
        let ready: unknown;
        let previousExitCode: number | null;
        let recordedByPrevious: IngestResponse[] | undefined;
        let aggregatedByPrevious: JsonResponse | undefined;
        let resentToPrevious: IngestResponse | undefined;
        let newToPrevious: IngestResponse | undefined;
        let jobsAfterRetention: {aggregate: JsonResponse; purge: JsonResponse; resent: IngestResponse} | undefined;
        let countAfterPrevious: number | undefined;

        beforeAll(async () => {
            const dataDir = await sandbox.dataDir();
            migrated = await sandbox.run("migrate", {dataDir});
            if (migrated.exitCode !== 0) throw new Error(`migrate with this version failed:\n${migrated.stderr}`);
            await createAdmin(sandbox, dataDir, [ADMIN], PASSWORD);
            const current = await startReady({dataDir, env: IDENTITY_SITE_ENV});
            const report = handoverReport();
            recorded = await send(current.url, report);
            for (let sent = 1; sent < HANDOVER_REPORTS; sent += 1) await send(current.url, handoverReport());
            // 交出去的数据目录里要有本版本写过的聚合与推过的游标，上一个版本才走到“在已有的行上累加、从非 0 的游标往后取”。
            aggregatedByCurrent = await current.runJob("telemetry", "aggregate");
            const {serverDay} = recorded.body as {readonly serverDay: string};
            const day = Date.parse(`${serverDay}T00:00:00Z`) / DAY_MS;
            countByCurrent = await handoverCount(current, day);
            await stopCleanly(current, "this version");
            site = await sandbox.start({dataDir, command: previous!});
            ready = await site.ready();
            if (!withoutIngest && !withoutJobs) {
                recordedByPrevious = [];
                for (let sent = 0; sent < HANDOVER_REPORTS; sent += 1) recordedByPrevious.push(await send(site.url, handoverReport()));
                aggregatedByPrevious = await site.runJob("telemetry", "aggregate");
            }
            if (!withoutIngest) {
                resentToPrevious = await send(site.url, report);
                newToPrevious = await send(site.url, handoverReport());
            }
            previousExitCode = site.exitCode;
            if (!withoutIngest && !withoutJobs) {
                const now = await site.advanceClock(1);
                // 拨到记入那天往后第 8 天的开头之后一分钟：超过最长的保留期 7 天（`site.telemetry-ingest` 的配置），这一串步骤跑多久都不会跨天。
                await site.advanceClock((day + 8) * DAY_MS + 60_000 - now);
                jobsAfterRetention = {
                    aggregate: await site.runJob("telemetry", "aggregate"),
                    purge: await site.runJob("telemetry", "purge"),
                    resent: await send(site.url, report),
                };
                await stopCleanly(site, "the previous version");
                const after = await startReady({dataDir, env: IDENTITY_SITE_ENV});
                countAfterPrevious = await handoverCount(after, day);
            }
        }, SETUP_TIMEOUT_MS);

        it("上一个版本的程序能启动并通过就绪检查", () => {
            expect(migrated.exitCode).toBe(0);
            expect(recorded.status).toBe(200);
            expect(outcome(aggregatedByCurrent)).toEqual({status: 200, body: {status: "done"}});
            expect(ready).toMatchObject({status: "ready"});
            expect(previousExitCode).toBeNull();
        });

        it.skipIf(withoutIngest || withoutJobs)(
            `上一个版本在本版本写过的聚合上接着加：交出去时算进了 5 份，上一个版本记入 5 份跑 aggregate、再新记入 1 份，换回本版本读到 11 份${noJobs}`,
            () => {
                expect({
                    countByCurrent,
                    recordedByPrevious: recordedByPrevious?.map(outcome),
                    aggregatedByPrevious: aggregatedByPrevious === undefined ? undefined : outcome(aggregatedByPrevious),
                    countAfterPrevious,
                }).toEqual({
                    countByCurrent: HANDOVER_REPORTS,
                    recordedByPrevious: Array.from({length: HANDOVER_REPORTS}, () => ({status: 200, body: expect.objectContaining({duplicate: false})})),
                    aggregatedByPrevious: {status: 200, body: {status: "done"}},
                    countAfterPrevious: 2 * HANDOVER_REPORTS + 1,
                });
            },
        );

        it.skipIf(withoutIngest)(`每日上报可用：重发本版本记入的那一份是重发，新的一份照常记入${noIngest}`, () => {
            const {serverDay} = recorded.body as {readonly serverDay: string};
            expect(resentToPrevious === undefined ? undefined : outcome(resentToPrevious)).toEqual({status: 200, body: {serverDay, duplicate: true, dropped: []}});
            expect(newToPrevious === undefined ? undefined : outcome(newToPrevious)).toMatchObject({status: 200, body: {duplicate: false, dropped: []}});
        });

        it.skipIf(withoutIngest || withoutJobs)(`统计的两个定时任务能跑：拨到第 8 天后 aggregate 与 purge 都回 200，本版本记入的那一份被删${noJobs}`, () => {
            expect(
                jobsAfterRetention === undefined
                    ? undefined
                    : {aggregate: outcome(jobsAfterRetention.aggregate), purge: outcome(jobsAfterRetention.purge), resent: outcome(jobsAfterRetention.resent)},
            ).toEqual({
                aggregate: {status: 200, body: {status: "done"}},
                purge: {status: 200, body: {status: "done"}},
                resent: {status: 200, body: expect.objectContaining({duplicate: false})},
            });
        });
    });

    /** 同上一组：每一步都在 `beforeAll` 里按顺序做，用例只断言记下的结果。 */
    describe.skipIf(withoutIngest)(`上一个版本先写、本版本迁移并写、再换回上一个版本${noIngest}`, () => {
        let first: IngestResponse;
        let migrated: CommandResult;
        let second: IngestResponse;
        let firstSeenByCurrent: IngestResponse;
        let backOnPrevious: {byPrevious: IngestResponse; byCurrent: IngestResponse};

        beforeAll(async () => {
            const dataDir = await sandbox.dataDir();
            // 上一个版本从空目录起：库由它自己的迁移建出来，里面是它写下的数据。
            const before = await startReady({dataDir, command: previous!});
            const byPrevious = firstManifestReport();
            first = await sendReport(before.url, "daily", byPrevious);
            await stopCleanly(before, "the previous version");

            migrated = await sandbox.run("migrate", {dataDir});
            if (migrated.exitCode !== 0) throw new Error(`migrate with this version failed:\n${migrated.stderr}`);
            const current = await startReady({dataDir});
            const byCurrent = firstManifestReport();
            second = await sendReport(current.url, "daily", byCurrent);
            firstSeenByCurrent = await sendReport(current.url, "daily", byPrevious);
            await stopCleanly(current, "this version");

            const site = await startReady({dataDir, command: previous!});
            backOnPrevious = {byPrevious: await sendReport(site.url, "daily", byPrevious), byCurrent: await sendReport(site.url, "daily", byCurrent)};
        }, SETUP_TIMEOUT_MS);

        it("上一个版本记入的一份，本版本迁移之后认得出是重发；本版本记入的一份照常记入", () => {
            expect(outcome(first)).toMatchObject({status: 200, body: {duplicate: false}});
            expect(migrated.exitCode).toBe(0);
            expect(outcome(firstSeenByCurrent)).toMatchObject({status: 200, body: {duplicate: true}});
            expect(outcome(second)).toMatchObject({status: 200, body: {duplicate: false}});
        });

        it("换回上一个版本：两个版本各自记入的那一份重发都是 duplicate", () => {
            expect(outcome(backOnPrevious.byPrevious)).toMatchObject({status: 200, body: {duplicate: true}});
            expect(outcome(backOnPrevious.byCurrent)).toMatchObject({status: 200, body: {duplicate: true}});
        });
    });
});
