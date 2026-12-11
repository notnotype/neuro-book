/**
 * 产品的模块列表：把各模块包导出的迁移清单、读配置与建实例的函数包成 `SiteModule`（为什么由入口做适配见 `module.ts`）。
 * `satisfies` 让类型检查核对模块包的形状与 `SiteModule` 对得上；对不上时在这里报错，而不是在运行时。
 */

import {createAdminCommand, createIdentityModule, identityMigrations, legacyImportCommand, legacyPrecheckCommand, parseIdentityConfig, prepareIdentityBackupCopy, type IdentityConfig} from "@notnotype/nb-site-identity";
import {IDENTITY_API_PREFIX, IDENTITY_AUTH_PREFIX} from "@notnotype/nb-site-identity-contract";
import {createTelemetryModule, parseTelemetryConfig, prepareTelemetryBackupCopy, TELEMETRY_INGEST_PREFIX, telemetryMigrations, type TelemetryConfig} from "@notnotype/nb-site-telemetry";
import {TELEMETRY_API_PREFIX} from "@notnotype/nb-site-telemetry-contract";
import {createFeedbackModule, FEEDBACK_INGEST_PREFIX, feedbackMigrations, parseFeedbackConfig, prepareFeedbackBackupCopy, type FeedbackConfig} from "@notnotype/nb-site-feedback";
import {FEEDBACK_API_PREFIX} from "@notnotype/nb-site-feedback-contract";
import {createNovelsModule, isNovelsEnabled, listNovelsBackupBlobs, novelsMigrations, parseNovelsConfig, prepareNovelsBackupCopy, type NovelsConfig} from "@notnotype/nb-site-novels";
import {NOVELS_API_PREFIX, NOVELS_AUTH_PREFIX, NOVELS_PAGE_PREFIX} from "@notnotype/nb-site-novels-contract";
import {createMarketModule, isMarketEnabled, listMarketBackupBlobs, marketMigrations, parseMarketConfig, marketCommands, prepareMarketBackupCopy, readSigningKey, runCheckWorker, type MarketConfig} from "@notnotype/nb-site-market";

import type {SiteModule} from "./module";
const identity = {
    name: "identity",
    surfaces: ["site"],
    migrations: identityMigrations,
    parseConfig: parseIdentityConfig,
    create: async (context) => {
        const module = await createIdentityModule({
            db: context.db,
            config: context.config,
            siteUrl: context.site.siteUrl,
            log: context.log,
            clock: context.clock,
            jobs: context.jobs,
            clientAddress: (c) => context.clientAddress(c),
        });
        // “问身份”（`site.accounts` 输出 7）跟着这个实例走：交给入口的 `whoami` 出口，入口在同一次运行里把它接到别的模块的
        // `ModuleContext.whoami` 上（`whoami.ts`）。不记进本文件的模块级变量：那样进程里后建的实例会盖掉先建的，实例关闭之后
        // 也还指着它（t07 实现审查第 6 条）。
        // 三个前缀互不重叠（计划 3.13）：自家接口、库的对外端点（白名单在 `module.oauth` 里）、两份发现文档。
        return {
            mounts: [
                {surface: "site", prefix: IDENTITY_API_PREFIX, app: module.site},
                {surface: "site", prefix: IDENTITY_AUTH_PREFIX, app: module.oauth},
                {surface: "site", prefix: "/.well-known", app: module.wellKnown},
            ],
            whoami: module.whoami,
            firstPartyIdentity: module.firstPartyIdentity,
            oauthBackchannel: module.oauthBackchannel,
            close: () => module.close(),
        };
    },
    commands: [createAdminCommand, legacyPrecheckCommand, legacyImportCommand],
    prepareBackupCopy: prepareIdentityBackupCopy,
} satisfies SiteModule<IdentityConfig>;

/**
 * 统计模块在两个入口上各有一个 mount：站点地址上的看板查询接口（`TELEMETRY_API_PREFIX`，问身份经入口的转接 `context.whoami`），写入口主机上的三个写入口
 * （`TELEMETRY_INGEST_PREFIX`）。声明了写入口（`ingest`），所以进程要求 `NB_SITE_TELEMETRY_URL`。备份时在副本上清掉原始上报
 * （`prepareTelemetryBackupCopy`，`site.operations` 输出 6）。
 */
const telemetry = {
    name: "telemetry",
    surfaces: ["site", "ingest"],
    migrations: telemetryMigrations,
    parseConfig: parseTelemetryConfig,
    create: (context) => {
        const module = createTelemetryModule({
            db: context.db,
            config: context.config,
            log: context.log,
            clock: context.clock,
            jobs: context.jobs,
            clientAddress: (c) => context.clientAddress(c),
            whoami: (request) => context.whoami(request),
        });
        return {
            mounts: [
                {surface: "site", prefix: TELEMETRY_API_PREFIX, app: module.site},
                {surface: "ingest", prefix: TELEMETRY_INGEST_PREFIX, app: module.ingest},
            ],
            close: () => module.close(),
        };
    },
    prepareBackupCopy: prepareTelemetryBackupCopy,
} satisfies SiteModule<TelemetryConfig>;

/**
 * 反馈模块（`site.feedback`）同统计模块在两个入口上各有一个 mount：站点地址上的管理接口（`FEEDBACK_API_PREFIX`），写入口主机上
 * 应用用的两个地址（`FEEDBACK_INGEST_PREFIX`）。管理接口问身份经入口的转接（`context.whoami`）；备份时在副本上清掉逐份答卷。
 */
const feedback = {
    name: "feedback",
    surfaces: ["site", "ingest"],
    migrations: feedbackMigrations,
    parseConfig: parseFeedbackConfig,
    create: (context) => {
        const module = createFeedbackModule({
            db: context.db,
            config: context.config,
            log: context.log,
            siteUrl: context.site.siteUrl,
            clock: context.clock,
            jobs: context.jobs,
            clientAddress: (c) => context.clientAddress(c),
            whoami: (request) => context.whoami(request),
        });
        return {
            mounts: [
                {surface: "site", prefix: FEEDBACK_API_PREFIX, app: module.site},
                {surface: "ingest", prefix: FEEDBACK_INGEST_PREFIX, app: module.ingest},
            ],
            close: () => module.close(),
        };
    },
    prepareBackupCopy: prepareFeedbackBackupCopy,
} satisfies SiteModule<FeedbackConfig>;

/**
 * 官方小说站模块（`site.novels`、`site.novels-comments`）：按需启用（`NB_SITE_NOVELS_URL` 非空时启用），
 * 全部挂载在独立的 `novels` surface 下；封面不可变对象随 `backupBlobs` 一并进入备份对象池。
 */
const novels = {
    name: "novels",
    isEnabled: isNovelsEnabled,
    surfaces: ["novels"],
    migrations: novelsMigrations,
    parseConfig: parseNovelsConfig,
    create: (context) => {
        const novelsUrl = context.site.novelsUrl;
        if (novelsUrl === null) {
            throw new Error("novels module requires NB_SITE_NOVELS_URL");
        }
        const module = createNovelsModule({
            db: context.db,
            dataDir: context.dataDir,
            siteUrl: context.site.siteUrl,
            novelsUrl,
            novelsWebDir: context.novelsWebDir,
            config: context.config,
            clock: context.clock,
            log: context.log,
            clientAddress: (c) => context.clientAddress(c),
            firstPartyIdentity: (request) => context.firstPartyIdentity(request),
            oauthBackchannel: (request) => context.oauthBackchannel(request),
        });
        context.jobs.register({
            name: "purge",
            intervalMs: 600_000,
            initialDelayMs: 0,
            run: () => {
                module.purge();
            },
        });
        return {
            mounts: [
                {surface: "novels", prefix: NOVELS_API_PREFIX, app: module.api},
                {surface: "novels", prefix: NOVELS_AUTH_PREFIX, app: module.auth},
                {surface: "novels", prefix: NOVELS_PAGE_PREFIX, app: module.pages},
                {surface: "novels", prefix: "/robots.txt", app: module.robots},
                {surface: "novels", prefix: "/sitemap.xml", app: module.sitemap},
            ],
            ready: () => module.ready(),
            onStopping: () => {
                module.stop();
            },
            close: async () => {
                module.close();
            },
        };
    },
    prepareBackupCopy: prepareNovelsBackupCopy,
    backupBlobs: listNovelsBackupBlobs,
} satisfies SiteModule<NovelsConfig>;

/**
 * 官方插件市场（`site.market`）：按需启用（`NB_SITE_MARKET_URL` 非空时启用），挂在独立的 `market` 主机上。签名私钥只在启动
 * 服务时读，所以放在 `checkServe`：只迁移、备份与应急命令的进程不需要它。
 */
const market = {
    name: "market",
    isEnabled: isMarketEnabled,
    surfaces: ["market"],
    migrations: marketMigrations,
    parseConfig: parseMarketConfig,
    checkServe: (config) => {
        const key = readSigningKey(config.signingKeyFile);
        return key.ok ? [] : [key.problem];
    },
    create: (context) => {
        const marketUrl = context.site.marketUrl;
        if (marketUrl === null) {
            throw new Error("market module requires NB_SITE_MARKET_URL");
        }
        const module = createMarketModule({
            db: context.db,
            dataDir: context.dataDir,
            siteUrl: context.site.siteUrl,
            marketUrl,
            config: context.config,
            clock: context.clock,
            log: context.log,
            clientAddress: (c) => context.clientAddress(c),
            firstPartyIdentity: (request) => context.firstPartyIdentity(request),
            oauthBackchannel: (request) => context.oauthBackchannel(request),
            workerCommand: () => context.workerCommand("check"),
        });
        context.jobs.register({name: "poll", intervalMs: 60_000, run: () => module.poll()});
        context.jobs.register({name: "links", intervalMs: 600_000, run: () => module.checkLinks()});
        context.jobs.register({name: "hosted", intervalMs: 300_000, run: () => module.fillHosted()});
        context.jobs.register({name: "accounts", intervalMs: 3_600_000, run: () => module.recheckAccounts()});
        // 停机期间用命令行做的处置要在一分钟内体现（`site.market` 输出 16）：隔 15 秒看一次库。
        context.jobs.register({name: "publish", intervalMs: 15_000, run: () => module.publish()});
        context.jobs.register({name: "purge", intervalMs: 600_000, initialDelayMs: 0, run: () => module.purge()});
        return {
            mounts: module.mounts.map((mount) => ({surface: "market" as const, ...mount})),
            ready: () => module.ready(),
            health: () => module.health(),
            onStopping: () => {
                module.stop();
            },
            close: () => module.close(),
        };
    },
    workers: {check: runCheckWorker},
    commands: marketCommands,
    prepareBackupCopy: prepareMarketBackupCopy,
    backupBlobs: listMarketBackupBlobs,
} satisfies SiteModule<MarketConfig>;

export const SITE_MODULES: readonly SiteModule[] = [identity, telemetry, feedback, novels, market];
