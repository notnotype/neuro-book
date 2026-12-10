/**
 * 反馈模块的公开入口。进程入口 `nb-site-server` 用这里的东西把模块包成它的 `SiteModule`：迁移清单、读配置、建实例，
 * 两个子应用挂在哪个前缀下，以及备份时怎样处理副本（`prepareFeedbackBackupCopy`）。
 *
 * 本包不导入进程入口的类型（入口依赖模块包，反过来就成了环；ADR 0059 决策 2）。选项的形状由本包声明，入口的适配器对上；
 * 问身份经适配器传进来的 `whoami`（入口的转接，`nb-site-server/src/whoami.ts`）。
 */

import type {Database} from "bun:sqlite";
import {createRateLimiter} from "@notnotype/nb-site-rate-limit";
import type {Context, Hono} from "hono";

import {createAdminApp} from "./admin";
import type {FeedbackConfig} from "./config";
import {createInboxStore} from "./inbox";
import {createIngestApp} from "./ingest";
import type {FeedbackLog} from "./log";
import {createPurge, PURGE_INTERVAL_MS} from "./purge";
import {createFeedbackStore} from "./store";

export {feedbackMigrations, type FeedbackMigration} from "./migrations";
export {DEFAULT_FEEDBACK_CONFIG, parseFeedbackConfig, type FeedbackConfig, type FeedbackConfigProblem, type FeedbackConfigResult} from "./config";
export {FEEDBACK_INGEST_PREFIX} from "./ingest";
export {prepareFeedbackBackupCopy} from "./backup";
export type {FeedbackLog} from "./log";

const HOUR_MS = 3_600_000;

export interface FeedbackJob {
    readonly name: string;
    readonly intervalMs: number;
    readonly initialDelayMs?: number;
    run(): void | Promise<void>;
}

export interface FeedbackModuleOptions {
    /** 本模块自己的库连接，迁移已全部执行。 */
    readonly db: Database;
    readonly config: FeedbackConfig;
    readonly log: FeedbackLog;
    /** 站点地址的 origin：管理接口按它核对来源头。 */
    readonly siteUrl: string;
    readonly clock: {now(): number};
    readonly jobs: {register(job: FeedbackJob): void};
    /** 来源地址；只在 `ingest.ts` 里交给限流器，不写日志、不进库。 */
    readonly clientAddress: (c: Context) => string | null;
    /** 问身份（入口的转接）：管理接口每个请求问一次，改状态的在写入之前再问一次。 */
    readonly whoami: (request: Request) => Promise<Response>;
}

export interface FeedbackModule {
    /** 站点地址上的管理接口；入口把它挂在 `FEEDBACK_API_PREFIX` 下。 */
    readonly site: Hono;
    /** 写入口主机上应用用的两个地址；入口把它挂在 `FEEDBACK_INGEST_PREFIX` 下。 */
    readonly ingest: Hono;
    /** 停止时由入口调用：置“正在关闭”，正在跑的 `purge` 在下一批之前收手，等它 settle。 */
    close(): Promise<void>;
}

export function createFeedbackModule(options: FeedbackModuleOptions): FeedbackModule {
    const {db, config, clock, log} = options;
    // 同统计模块：业务连接不等锁（被进程外占着写时立即回 503，不让整个事件循环停 250 毫秒）；删掉的答卷不留在空闲页里。
    db.exec("PRAGMA busy_timeout = 0");
    db.exec("PRAGMA secure_delete = ON");

    const store = createFeedbackStore(db);
    const inbox = createInboxStore(db, {issues: config.issueTable, messages: config.messageTable});
    const now = (): number => clock.now();
    // 限流状态只在内存里，进程重启就清零；各个额度各算各的（site.feedback 输出 12）：答卷三个，报告与反馈各两个。
    const surveysLimiter = createRateLimiter({limit: config.surveysLimit, now});
    const postLimiter = createRateLimiter({limit: config.postLimit, now});
    const submitLimiter = createRateLimiter({limit: config.submitLimit, windowMs: HOUR_MS, now});
    const issuePostLimiter = createRateLimiter({limit: config.issuePostLimit, now});
    const issueLimiter = createRateLimiter({limit: config.issueLimit, windowMs: HOUR_MS, now});
    const messagePostLimiter = createRateLimiter({limit: config.messagePostLimit, now});
    const messageLimiter = createRateLimiter({limit: config.messageLimit, windowMs: HOUR_MS, now});
    // 都要进 `purge` 的定时清理，否则长跑之后来源数涨到上限。
    const limiters = [surveysLimiter, postLimiter, submitLimiter, issuePostLimiter, issueLimiter, messagePostLimiter, messageLimiter];

    const ingest = createIngestApp({
        store,
        inbox,
        surveysLimiter,
        postLimiter,
        submitLimiter,
        issuePostLimiter,
        issueLimiter,
        messagePostLimiter,
        messageLimiter,
        clock,
        log,
        clientAddress: options.clientAddress,
    });
    const site = createAdminApp({
        store,
        inbox,
        clock,
        log,
        siteOrigin: new URL(options.siteUrl).origin,
        whoami: options.whoami,
        retentionDays: config.retentionDays,
        defaultMaxResponses: config.defaultMaxResponses,
    });

    let closing = false;
    const running = new Set<Promise<void>>();
    const purge = createPurge({db, store, limiters, clock, retentionDays: config.retentionDays, log, closing: () => closing});
    options.jobs.register({
        name: "purge",
        intervalMs: PURGE_INTERVAL_MS,
        initialDelayMs: 0,
        run: () => {
            const current = purge();
            running.add(current);
            const settle = (): void => void running.delete(current);
            current.then(settle, settle);
            return current;
        },
    });

    return {
        site,
        ingest,
        close: async () => {
            closing = true;
            await Promise.allSettled([...running]);
        },
    };
}
