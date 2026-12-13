/**
 * `@notnotype/nb-site-market` 模块入口（`site.market`）。`nb-site-server` 的适配器用它建实例。
 */

import type {Database} from "bun:sqlite";
import {rmSync} from "node:fs";
import {join} from "node:path";
import {Hono, type Context} from "hono";

import {MARKET_API_PREFIX, MARKET_AUTH_PREFIX, MARKET_INDEX_PATH, MARKET_PACKAGES_PREFIX, MARKET_SIGNATURE_PATH, type MarketMetaResponse} from "@notnotype/nb-site-market-contract";
import {createDualRateLimiter} from "@notnotype/nb-site-rate-limit";

import {recheckAccounts} from "./accounts";
import {createMarketBff} from "./auth";
import {createCatalogLimiter} from "./catalog/limiter";
import {CatalogCache} from "./catalog/snapshot";
import {Checker} from "./collect/checker";
import type {MarketConfig} from "./config";
import {HostedStore} from "./distribution/hosted";
import {checkLinks} from "./distribution/links";
import {hostedUrl, packageRoutes} from "./distribution/routes";
import {handleUnexpectedError, MarketFailure} from "./errors";
import {disableDumping} from "./harden";
import type {MarketLog} from "./log";
import {IndexPublisher} from "./publish/publisher";
import {publishedFileRoutes} from "./publish/routes";
import {purgeMarket} from "./purge";
import {mountAdminRoutes} from "./routes/admin";
import {mountAuthorRoutes} from "./routes/author";
import {mountCatalogRoutes} from "./routes/catalog";
import type {RouteContext} from "./routes/context";
import {readSigningKey} from "./signing-key";

export {listMarketBackupBlobs, prepareMarketBackupCopy} from "./backup";
export {runCheckWorker} from "./collect/worker";
export {marketCommands, type MarketCommand} from "./commands";
export {isMarketEnabled, parseMarketConfig, type MarketConfig, type MarketConfigProblem} from "./config";
export type {MarketLog} from "./log";
export {marketMigrations} from "./migrations";
export {readSigningKey} from "./signing-key";

const LOGIN_PER_MINUTE = 60;
const WRITE_PER_MINUTE_IP = 120;
const WRITE_PER_MINUTE_USER = 60;

export interface MarketModuleInit {
    readonly db: Database;
    readonly dataDir: string;
    readonly siteUrl: string;
    readonly marketUrl: string;
    readonly config: MarketConfig;
    readonly clock: {now(): number};
    readonly log: MarketLog;
    readonly clientAddress: (c: Context) => string | null;
    readonly firstPartyIdentity: (request: Request) => Promise<Response>;
    readonly oauthBackchannel?: (request: Request) => Promise<Response>;
    /** 起一个跑 `runCheckWorker` 的子进程要用的命令行。 */
    readonly workerCommand: () => readonly string[];
}

export interface MarketModuleHandle {
    readonly mounts: readonly {readonly prefix: string; readonly app: Hono}[];
    /** 把到期的插件排进检查。 */
    poll(): void;
    /** `external` 模式下检查已收录版本的下载地址还在不在；定时调用。 */
    checkLinks(): Promise<void>;
    /** `hosted` 模式下补齐缺的副本；定时调用。 */
    fillHosted(): Promise<void>;
    /** 向账号站复核各发布者属主；定时调用。 */
    recheckAccounts(): Promise<void>;
    /** 停止信号到时调用：中止在途的请求与子进程，不再开新的检查。 */
    stop(): void;
    /** 等在途的检查收尾；之后才能关库。 */
    close(): Promise<void>;
    /** 库有改动或签名快到期时发布新的索引；定时调用，应急命令行的改动靠它发现。 */
    publish(): void;
    purge(): void;
    health(): Readonly<Record<string, unknown>>;
    ready(): boolean;
}

/** 返回之前已经试过发布一次：开始受理请求时，停机期间用命令行做的处置已经在对外文件里。 */
export function createMarketModule(init: MarketModuleInit): MarketModuleHandle {
    const origin = new URL(init.marketUrl).origin;
    const siteOrigin = new URL(init.siteUrl).origin;
    disableDumping(init.log);
    const key = readSigningKey(init.config.signingKeyFile);
    if (!key.ok) throw new Error(`market signing key ${key.problem.problem}`);
    const marketDir = join(init.dataDir, "market");
    rmSync(join(marketDir, "tmp"), {recursive: true, force: true});

    const hosting = init.config.distribution === "hosted";
    const blobs = join(init.dataDir, "blobs", "market");
    const publisher = new IndexPublisher({
        db: init.db,
        directory: join(marketDir, "public"),
        privateKeyPem: key.pem,
        publicKey: key.publicKey,
        clock: init.clock,
        log: init.log,
        urlOf: (version) => (hosting && version.hosted ? hostedUrl(origin, version.pluginId, version.version) : version.assetUrl),
    });
    publisher.load();
    publisher.publishNow();

    const now = () => init.clock.now();
    const limited = (retryAfterSec: number) => new MarketFailure("rate_limited", "too many requests", {retryAfterSec});
    const loginLimiter = createDualRateLimiter({ipLimit: LOGIN_PER_MINUTE, userLimit: LOGIN_PER_MINUTE, windowMs: 60_000, now, limited});
    const writeLimiter = createDualRateLimiter({ipLimit: WRITE_PER_MINUTE_IP, userLimit: WRITE_PER_MINUTE_USER, windowMs: 60_000, now, limited});
    const clientIp = (c: Context): string | null => init.clientAddress(c);
    const bff = createMarketBff({
        db: init.db,
        config: init.config,
        siteUrl: siteOrigin,
        marketOrigin: origin,
        clock: init.clock,
        log: init.log,
        loginLimiter,
        clientIp,
        oauthBackchannel: init.oauthBackchannel,
        firstPartyIdentity: init.firstPartyIdentity,
    });

    const checker = new Checker({
        db: init.db,
        log: init.log,
        clock: init.clock,
        pollMs: init.config.pollMinutes * 60_000,
        tmpDir: join(marketDir, "tmp"),
        workerCommand: init.workerCommand,
        testGithub: init.config.testGithub,
        publish: () => changed(),
    });
    const hosted = new HostedStore({
        db: init.db,
        log: init.log,
        directory: blobs,
        tmpDir: join(marketDir, "tmp"),
        testGithub: init.config.testGithub,
        signal: checker.signal,
        clock: init.clock,
        inSlot: (work) => checker.inSlot(work),
        publish: () => publisher.publishNow(),
    });
    const fillHosted = (): Promise<void> => (hosting ? hosted.fill() : Promise.resolve());
    /** 收录与处置之后：立即发布；`hosted` 模式顺手给新收录的版本存副本（不让调用方等）。 */
    const changed = (): void => {
        publisher.publishNow();
        void fillHosted().catch((error: unknown) => {
            init.log.error("market.hosted_failed", "storing package copies failed", {errorType: error instanceof Error ? error.name : typeof error});
        });
    };
    const catalog = new CatalogCache(init.db);
    const catalogLimiter = createCatalogLimiter(now);
    const routes: RouteContext = {
        db: init.db,
        clock: init.clock,
        bff,
        writeLimiter,
        clientIp,
        checker,
        catalog,
        publish: changed,
    };
    const api = new Hono();
    api.onError((error, c) => handleUnexpectedError(c, error, init.log));
    api.use("*", bff.requireOrigin);
    api.get("/meta", (c) => {
        const body: MarketMetaResponse = {
            siteUrl: siteOrigin,
            accountUrl: `${siteOrigin}/account`,
            termsUrl: `${siteOrigin}/terms`,
            privacyUrl: `${siteOrigin}/privacy`,
            marketUrl: origin,
        };
        c.header("Cache-Control", "public, max-age=300");
        return c.json(body);
    });
    mountCatalogRoutes(api, {db: init.db, cache: catalog, limiter: catalogLimiter, clientIp});
    mountAuthorRoutes(api, routes);
    mountAdminRoutes(api, routes);
    api.all("*", (c) => c.json({error: "not_found", message: "endpoint not found"}, 404));

    const auth = new Hono();
    auth.onError((error, c) => handleUnexpectedError(c, error, init.log));
    auth.use("*", bff.requireOrigin);
    bff.mountAuthRoutes(auth);

    const files = publishedFileRoutes(publisher);

    return {
        mounts: [
            {prefix: MARKET_API_PREFIX, app: api},
            {prefix: MARKET_AUTH_PREFIX, app: auth},
            {prefix: MARKET_INDEX_PATH, app: files.index},
            {prefix: MARKET_SIGNATURE_PATH, app: files.signature},
            {prefix: MARKET_PACKAGES_PREFIX, app: packageRoutes({origin, directory: blobs, publisher})},
        ],
        poll: () => checker.poll(),
        checkLinks: async () => {
            if (hosting) return;
            const withdrawn = await checkLinks({db: init.db, clock: init.clock, log: init.log, testGithub: init.config.testGithub, signal: checker.signal});
            if (withdrawn > 0) publisher.publishNow();
        },
        fillHosted,
        recheckAccounts: async () => {
            await recheckAccounts({db: init.db, bff, clock: init.clock, log: init.log});
            publisher.publishNow();
        },
        stop: () => checker.stop(),
        close: async () => {
            await checker.close();
            await hosted.idle();
        },
        publish: () => publisher.publishNow(),
        purge: () => {
            purgeMarket(init.db, now());
            loginLimiter.purge();
            writeLimiter.purge();
            catalogLimiter.sweep();
        },
        health: () => ({...publisher.state(), catalogRateLimit: catalogLimiter.health()}),
        ready: () => init.db.query<{ok: number}, []>(`SELECT 1 AS ok`).get()?.ok === 1,
    };
}
