/**
 * 官方插件市场的装配、配置、签名与对外文件里不依赖收录的部分（[`site.market`](../../../docs/specs/site/market.md) 的“配置”、
 * 输出 12 到 16 与 20；[`site.operations`](../../../docs/specs/site/operations.md)）。索引在这里始终是空的。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {createHash, generateKeyPairSync} from "node:crypto";
import {existsSync} from "node:fs";
import {chmod, copyFile, mkdir, readdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {IDENTITY_PATHS} from "@notnotype/nb-site-identity-contract";
import {MARKET_INDEX_PATH, MARKET_PACKAGES_PREFIX, MARKET_PATHS} from "@notnotype/nb-site-market-contract";

import {backupsDir, listBackups, quickCheck} from "./testing/backup";
import {startFakeGithub, type FakeGithub} from "./testing/fake-github";
import {dataFilesContaining} from "./testing/files";
import {fetchPublished, MARKET_URL, marketApi, marketEnv, marketFetch, marketReady, marketReadyWhen, serveOutcome, writeKeyFile, type MarketReady, type MarketResponse, type Published} from "./testing/market";
import {generateSigningKey, SIGNATURE_SCHEMA, verifiesWith, type SigningKey} from "./testing/market-signature";
import {useSiteSandbox, type CommandResult, type Env, type SiteProcess} from "./testing/site";

const sandbox = useSiteSandbox("market-config");
const IS_ROOT = process.getuid?.() === 0;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const RFC3339_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/u;

/** 数据目录下属于市场的东西（`site.operations` 的数据目录布局：`market.db`、`market.lock`、`market/`）。 */
async function marketEntries(dataDir: string): Promise<string[]> {
    return (await readdir(dataDir)).filter((name) => name.startsWith("market"));
}

function millisApart(left: unknown, right: unknown): number {
    return Math.abs(new Date(left as string | number).getTime() - new Date(right as string | number).getTime());
}

/** 最新一份备份里的一个文件；没有备份或备份里没有它时抛错。 */
function latestBackupFile(dataDir: string, name: string): string {
    const latest = listBackups(dataDir).at(-1);
    if (latest === undefined) throw new Error("no backup was written");
    const file = join(backupsDir(dataDir), latest, name);
    if (!existsSync(file)) throw new Error(`the latest backup has no ${name}`);
    return file;
}

describe("不设 NB_SITE_MARKET_URL：不装配市场（site.operations 输出 16）", () => {
    let site: SiteProcess;
    let dataDir: string;
    let backup: CommandResult;

    beforeAll(async () => {
        dataDir = await sandbox.dataDir();
        // 别的市场变量取值再离谱也不看：启停开关只有地址一项。
        const env: Env = {NB_SITE_MARKET_SIGNING_KEY_FILE: "/nonexistent/market.pem", NB_SITE_MARKET_SESSION_SECRET: "short"};
        site = await sandbox.start({dataDir, env});
        await site.ready();
        backup = await sandbox.run("backup", {dataDir, env});
    }, 30_000);

    it("就绪检查没有市场模块与它的明细，数据目录里没有市场的库、锁与目录", async () => {
        const ready = await marketReady(site);
        expect(Object.keys(ready.modules).length).toBeGreaterThan(0);
        expect(Object.keys(ready.modules)).not.toContain("market");
        expect(ready.details).toBeUndefined();
        expect(await marketEntries(dataDir)).toEqual([]);
    });

    it("市场主机名上的索引、签名文件与接口都是 404", async () => {
        const published = await fetchPublished(site.url);
        expect(published.index.status).toBe(404);
        expect(published.signature.status).toBe(404);
        expect((await marketApi(site.url, MARKET_PATHS.meta)).status).toBe(404);
    });

    it("备份照常，不含市场的库", async () => {
        expect(backup.exitCode).toBe(0);
        const files = await readdir(join(backupsDir(dataDir), listBackups(dataDir).at(-1)!));
        expect(files).toContain("identity.db");
        expect(files.filter((name) => name.startsWith("market"))).toEqual([]);
    });
});

interface ConfigCase {
    readonly title: string;
    /** 在一套合格的市场配置上改什么；要现场建目录的给函数。 */
    readonly env: Env | (() => Promise<Env>);
    readonly name: string;
    readonly problem: string;
}

/** 一个只含非 BMP 字符的串：按 UTF-16 单元数会多算一倍。 */
const codePoints = (count: number): string => "𝒜".repeat(count);

describe("市场的配置问题：migrate 在做任何事之前以 config_invalid 退出（site.market 配置、site.operations 输出 1）", () => {
    const secretTooShort = codePoints(31);
    let keyFile: string;
    const results = new Map<string, {readonly result: CommandResult; readonly dataDir: string}>();
    const cases: ConfigCase[] = [
        ...["NB_SITE_MARKET_OIDC_CLIENT_ID", "NB_SITE_MARKET_OIDC_CLIENT_SECRET", "NB_SITE_MARKET_SESSION_SECRET", "NB_SITE_MARKET_SIGNING_KEY_FILE"].map((name) => ({title: `缺 ${name}`, env: {[name]: undefined}, name, problem: "missing"})),
        {title: "市场地址不是 https", env: {NB_SITE_MARKET_URL: "http://market.test"}, name: "NB_SITE_MARKET_URL", problem: "not_https"},
        {title: "市场地址带路径", env: {NB_SITE_MARKET_URL: `${MARKET_URL}/market`}, name: "NB_SITE_MARKET_URL", problem: "has_path"},
        {title: "市场与账号站同主机名（不分大小写、不看端口）", env: {NB_SITE_MARKET_URL: "https://SITE.TEST:8443"}, name: "NB_SITE_MARKET_URL", problem: "same_host"},
        {title: "市场与遥测写入口同主机名", env: {NB_SITE_MARKET_URL: "https://telemetry.test"}, name: "NB_SITE_MARKET_URL", problem: "same_host"},
        {
            title: "市场与小说站同主机名",
            env: {NB_SITE_NOVELS_URL: MARKET_URL, NB_SITE_NOVELS_OIDC_CLIENT_ID: "novels", NB_SITE_NOVELS_OIDC_CLIENT_SECRET: "novels-secret", NB_SITE_NOVELS_SESSION_SECRET: "novels-session-secret-at-least-32-code-points"},
            name: "NB_SITE_MARKET_URL",
            problem: "same_host",
        },
        {title: "会话密钥 31 个码点", env: {NB_SITE_MARKET_SESSION_SECRET: secretTooShort}, name: "NB_SITE_MARKET_SESSION_SECRET", problem: "too_short"},
        {title: "下载模式不是 external 或 hosted", env: {NB_SITE_MARKET_DISTRIBUTION: "mirror"}, name: "NB_SITE_MARKET_DISTRIBUTION", problem: "bad_format"},
        {title: "轮询间隔不是整数", env: {NB_SITE_MARKET_POLL_MINUTES: "30.5"}, name: "NB_SITE_MARKET_POLL_MINUTES", problem: "not_integer"},
        {title: "轮询间隔 9", env: {NB_SITE_MARKET_POLL_MINUTES: "9"}, name: "NB_SITE_MARKET_POLL_MINUTES", problem: "out_of_range"},
        {title: "轮询间隔 1441", env: {NB_SITE_MARKET_POLL_MINUTES: "1441"}, name: "NB_SITE_MARKET_POLL_MINUTES", problem: "out_of_range"},
        {title: "前端产物目录是相对路径", env: {NB_SITE_MARKET_WEB_DIR: "relative/web"}, name: "NB_SITE_MARKET_WEB_DIR", problem: "not_absolute"},
        {title: "前端产物目录不存在", env: {NB_SITE_MARKET_WEB_DIR: "/nonexistent/market-web"}, name: "NB_SITE_MARKET_WEB_DIR", problem: "not_directory"},
        {title: "前端产物目录里没有 index.html", env: async () => ({NB_SITE_MARKET_WEB_DIR: await sandbox.dataDir()}), name: "NB_SITE_MARKET_WEB_DIR", problem: "no_index"},
        {title: "没设测试控制口令却设了 NB_SITE_MARKET_TEST_GITHUB", env: {NB_SITE_MARKET_TEST_GITHUB: "http://127.0.0.1:9"}, name: "NB_SITE_MARKET_TEST_GITHUB", problem: "test_only"},
    ];
    const accepted: Pick<ConfigCase, "title" | "env">[] = [
        {
            title: "给了含 index.html 的前端产物目录",
            env: async () => {
                const web = await sandbox.dataDir();
                await writeFile(join(web, "index.html"), "<!doctype html><title>market</title>");
                return {NB_SITE_MARKET_WEB_DIR: web};
            },
        },
        {title: "只给必填项", env: {}},
        {title: "会话密钥 32 个码点、轮询间隔 10、下载模式 external", env: {NB_SITE_MARKET_SESSION_SECRET: codePoints(32), NB_SITE_MARKET_POLL_MINUTES: "10", NB_SITE_MARKET_DISTRIBUTION: "external"}},
        {title: "轮询间隔 1440、下载模式 hosted", env: {NB_SITE_MARKET_POLL_MINUTES: "1440", NB_SITE_MARKET_DISTRIBUTION: "hosted"}},
    ];

    beforeAll(async () => {
        keyFile = await writeKeyFile(sandbox, generateSigningKey().privatePem);
        await Promise.all(
            [...cases, ...accepted].map(async ({title, env}) => {
                const dataDir = await sandbox.dataDir();
                const overrides = typeof env === "function" ? await env() : env;
                results.set(title, {dataDir, result: await sandbox.run("migrate", {dataDir, env: {...marketEnv({keyFile}), ...overrides}, timeoutMs: 40_000})});
            }),
        );
    }, 60_000);

    for (const entry of cases) {
        it(`${entry.title}：${entry.name} 记 ${entry.problem}，输出里没有密钥与私钥路径，数据目录没动`, async () => {
            const {result, dataDir} = results.get(entry.title)!;
            expect(result.exitCode).not.toBe(0);
            expect(result.failure?.code).toBe("config_invalid");
            expect(result.failure?.problems).toContainEqual({name: entry.name, problem: entry.problem});
            expect(result.stderr).not.toContain(secretTooShort);
            expect(result.stderr).not.toContain("market-client-secret-placeholder");
            expect(result.stderr).not.toContain(keyFile);
            expect(await readdir(dataDir)).toEqual([]);
        });
    }

    for (const entry of accepted) {
        it(`合格的配置（${entry.title}）：migrate 以 0 退出并建出市场的库`, async () => {
            const {result, dataDir} = results.get(entry.title)!;
            expect(result.exitCode).toBe(0);
            expect(await marketEntries(dataDir)).toContain("market.db");
        });
    }
});

describe("签名私钥文件有问题：只有 serve 失败（site.market 配置、site.operations 输出 16）", () => {
    interface KeyCase {
        readonly title: string;
        readonly problem: "unreadable" | "invalid";
        readonly path: () => Promise<string>;
        readonly skip?: boolean;
    }
    const rsa = (): string => generateKeyPairSync("rsa", {modulusLength: 2048}).privateKey.export({format: "pem", type: "pkcs8"}).toString();
    const cases: KeyCase[] = [
        {title: "文件不存在", problem: "unreadable", path: async () => join(sandbox.root, "no-such-key.pem")},
        {title: "指向一个目录", problem: "unreadable", path: () => sandbox.dataDir()},
        {
            title: "没有读权限（以 root 运行时跳过）",
            problem: "unreadable",
            skip: IS_ROOT,
            path: async () => {
                const path = await writeKeyFile(sandbox, generateSigningKey().privatePem);
                await chmod(path, 0o000);
                return path;
            },
        },
        {title: "内容不是 PEM", problem: "invalid", path: () => writeKeyFile(sandbox, "not a key\n")},
        {title: "RSA 的 PKCS#8 私钥", problem: "invalid", path: () => writeKeyFile(sandbox, rsa())},
        {title: "X25519 的 PKCS#8 私钥", problem: "invalid", path: () => writeKeyFile(sandbox, generateKeyPairSync("x25519").privateKey.export({format: "pem", type: "pkcs8"}).toString())},
        {title: "Ed25519 的公钥", problem: "invalid", path: () => writeKeyFile(sandbox, generateSigningKey().publicKey.export({format: "pem", type: "spki"}).toString())},
    ];
    const outcomes = new Map<string, {readonly outcome: Awaited<ReturnType<typeof serveOutcome>>; readonly path: string; readonly dataDir: string}>();
    let migrate: CommandResult;
    let backup: CommandResult;
    let commandsDataDir: string;

    beforeAll(async () => {
        await Promise.all(
            cases
                .filter((entry) => entry.skip !== true)
                .map(async (entry) => {
                    const path = await entry.path();
                    const dataDir = await sandbox.dataDir();
                    outcomes.set(entry.title, {path, dataDir, outcome: await serveOutcome(sandbox, dataDir, marketEnv({keyFile: path}))});
                }),
        );
        commandsDataDir = await sandbox.dataDir();
        const env = marketEnv({keyFile: await writeKeyFile(sandbox, "not a key\n")});
        migrate = await sandbox.run("migrate", {dataDir: commandsDataDir, env});
        backup = await sandbox.run("backup", {dataDir: commandsDataDir, env});
    }, 60_000);

    for (const entry of cases) {
        it.skipIf(entry.skip === true)(`${entry.title}：serve 以 config_invalid 退出（${entry.problem}），不监听，数据目录没动`, async () => {
            const {outcome, path, dataDir} = outcomes.get(entry.title)!;
            expect(outcome.listened).toBe(false);
            expect(outcome.exitCode).not.toBe(0);
            expect(outcome.failure?.code).toBe("config_invalid");
            expect(outcome.failure?.problems).toContainEqual({name: "NB_SITE_MARKET_SIGNING_KEY_FILE", problem: entry.problem});
            expect(outcome.stderr).not.toContain(path);
            expect(await readdir(dataDir)).toEqual([]);
        });
    }

    it("私钥内容不合格时 migrate 与 backup 照常，备份里有市场的库", () => {
        expect(migrate.exitCode).toBe(0);
        expect(backup.exitCode).toBe(0);
        expect(quickCheck(latestBackupFile(commandsDataDir, "market.db"))).toEqual(["ok"]);
    });
});

describe("启动后的空索引与签名文件（site.market 输出 12、13、16）", () => {
    let github: FakeGithub;
    let key: SigningKey;
    let site: SiteProcess;
    let dataDir: string;
    let first: Published;
    let ready: MarketReady;
    let backup: CommandResult;

    beforeAll(async () => {
        github = startFakeGithub();
        key = generateSigningKey();
        dataDir = await sandbox.dataDir();
        const env = marketEnv({keyFile: await writeKeyFile(sandbox, key.privatePem)});
        site = await sandbox.start({dataDir, env: {...env, NB_SITE_MARKET_TEST_GITHUB: github.url}});
        // 监听之后的第一个请求就要拿得到：不等就绪、不重试。
        first = await fetchPublished(site.url);
        await site.ready();
        ready = await marketReady(site);
        backup = await sandbox.run("backup", {dataDir, env});
    }, 30_000);

    afterAll(async () => {
        await github.close();
    });

    it("监听之后立即有一份空索引：schema 与 name 固定，没有插件与封禁", () => {
        expect(first.index.status).toBe(200);
        const index = first.index.body as {schema?: unknown; name?: unknown; plugins?: unknown; blocked?: unknown};
        expect(index.schema).toBe("nbook.marketplace/v1");
        expect(index.name).toBe("official");
        expect(index.plugins).toEqual([]);
        expect(index.blocked ?? []).toEqual([]);
    });

    it("签名文件是那六个字段：keyId 由公钥决定，indexSha256 是索引原始字节的，有效期正好 7 天，签名能用公钥验过，不超过 4 KiB", () => {
        expect(first.signature.status).toBe(200);
        expect(first.signature.bytes.byteLength).toBeLessThanOrEqual(4 * 1024);
        const file = first.file!;
        expect(Object.keys(file).sort()).toEqual(["generatedAt", "indexSha256", "keyId", "schema", "signature", "validUntil"]);
        expect(file.schema).toBe(SIGNATURE_SCHEMA);
        expect(file.keyId).toBe(key.keyId);
        expect(file.indexSha256).toBe(createHash("sha256").update(first.index.bytes).digest("hex"));
        expect(file.generatedAt).toMatch(RFC3339_UTC);
        expect(file.validUntil).toMatch(RFC3339_UTC);
        expect(Date.parse(file.validUntil) - Date.parse(file.generatedAt)).toBe(7 * DAY);
        expect(millisApart(file.generatedAt, Date.now())).toBeLessThan(60_000);
        expect(verifiesWith(file, key)).toBe(true);
    });

    it("索引带 ETag：If-None-Match 对得上回 304 空正文，对不上回 200 全文", async () => {
        const etag = first.index.headers.get("etag");
        expect(etag).toBeTruthy();
        const same = await marketFetch(site.url, MARKET_INDEX_PATH, {headers: {"If-None-Match": etag!}});
        expect(same.status).toBe(304);
        expect(same.bytes.byteLength).toBe(0);
        const other = await marketFetch(site.url, MARKET_INDEX_PATH, {headers: {"If-None-Match": '"something-else"'}});
        expect(other.status).toBe(200);
        expect(other.bytes).toEqual(first.index.bytes);
    });

    it("按主机名隔开：站点与遥测主机上没有索引与市场接口，市场主机上没有账号接口；external 模式下包地址是 404", async () => {
        expect((await marketFetch(site.url, MARKET_INDEX_PATH)).status).toBe(200);
        for (const host of ["site.test", "telemetry.test"]) {
            expect((await marketFetch(site.url, MARKET_INDEX_PATH, {host})).status).toBe(404);
            expect((await marketApi(site.url, MARKET_PATHS.meta, {host})).status).toBe(404);
        }
        expect((await marketFetch(site.url, IDENTITY_PATHS.whoami)).status).toBe(404);
        expect((await marketFetch(site.url, `${MARKET_PACKAGES_PREFIX}/alice.demo/1.0.0/alice.demo-1.0.0.nbook.zip`)).status).toBe(404);
    });

    it("就绪检查带市场模块与明细：最近签名时刻、没有发布失败、索引字节数、没裁剪、不在待恢复", () => {
        expect(ready.modules.market).toBe("ready");
        expect(millisApart(ready.details?.lastSignedAt, first.file?.generatedAt)).toBeLessThan(5_000);
        expect(ready.details?.lastPublishError).toBeNull();
        expect(ready.details?.indexBytes).toBe(first.index.bytes.byteLength);
        expect(ready.details?.trimmed).toBeNull();
        expect(ready.details?.restorePending).toBe(false);
        expect(ready.text).not.toContain(sandbox.root);
    });

    it("数据目录有 market.db、market.lock 与 market/public/；备份里有市场的库且完好，私钥不进数据目录", async () => {
        expect(await marketEntries(dataDir)).toEqual(expect.arrayContaining(["market", "market.db", "market.lock"]));
        expect(await readdir(join(dataDir, "market"))).toContain("public");
        expect(backup.exitCode).toBe(0);
        expect(backup.logs.find((line) => line.event === "backup.done")?.modules).toContain("market");
        expect(quickCheck(latestBackupFile(dataDir, "market.db"))).toEqual(["ok"]);
        expect(dataFilesContaining(dataDir, key.privatePem.split("\n")[1]!)).toEqual([]);
    });
});

describe("没有内容变化时每 24 小时只重签（site.market 输出 14，验收 5）", () => {
    let github: FakeGithub;
    let key: SigningKey;
    let before: Published;
    let after: Published;
    let conditional: MarketResponse;
    let job: {readonly status: number};
    let ready: MarketReady;

    beforeAll(async () => {
        github = startFakeGithub();
        key = generateSigningKey();
        const env = marketEnv({keyFile: await writeKeyFile(sandbox, key.privatePem), githubUrl: github.url});
        const site = await sandbox.start({dataDir: await sandbox.dataDir(), env});
        await site.ready();
        before = await fetchPublished(site.url);
        await site.advanceClock(DAY);
        job = await site.runJob("market", "publish");
        after = await fetchPublished(site.url);
        conditional = await marketFetch(site.url, MARKET_INDEX_PATH, {headers: {"If-None-Match": before.index.headers.get("etag") ?? '"none"'}});
        ready = await marketReadyWhen(site, (value) => millisApart(value.details?.lastSignedAt, after.file?.generatedAt) < 5_000);
    }, 30_000);

    afterAll(async () => {
        await github.close();
    });

    it("publish 任务成功：签名文件换成晚一天的新签名并能验过", () => {
        expect(job.status).toBe(200);
        expect(Date.parse(after.file!.generatedAt) - Date.parse(before.file!.generatedAt)).toBeGreaterThanOrEqual(DAY);
        expect(Date.parse(after.file!.validUntil) - Date.parse(after.file!.generatedAt)).toBe(7 * DAY);
        expect(after.file!.indexSha256).toBe(before.file!.indexSha256);
        expect(verifiesWith(after.file!, key)).toBe(true);
    });

    it("索引的字节与 ETag 不变，旧 ETag 的条件请求仍回 304", () => {
        expect(after.index.status).toBe(200);
        expect(after.index.bytes).toEqual(before.index.bytes);
        expect(after.index.headers.get("etag")).toBe(before.index.headers.get("etag"));
        expect(conditional.status).toBe(304);
    });

    it("就绪检查的最近签名时刻跟着更新", () => {
        expect(millisApart(ready.details?.lastSignedAt, after.file?.generatedAt)).toBeLessThan(5_000);
        expect(ready.details?.lastPublishError).toBeNull();
    });
});

/**
 * 测试控制入口只能把时钟往后拨，重启后偏移归零：先拨后三天签一次，再重启，本机时间就比上次签发早了一天以上。
 */
describe("本机时间比上次签发早一天以上：拒绝签名（site.market 输出 15，验收 5）", () => {
    let github: FakeGithub;
    let signed: Published;
    let afterRestart: Published;
    let ready: MarketReady;
    let withoutFiles: Published;
    let refused: MarketReady;
    let refusedLogs: readonly Readonly<Record<string, unknown>>[];

    beforeAll(async () => {
        github = startFakeGithub();
        const env = marketEnv({keyFile: await writeKeyFile(sandbox, generateSigningKey().privatePem), githubUrl: github.url});
        const dataDir = await sandbox.dataDir();
        const forward = await sandbox.start({dataDir, env});
        await forward.ready();
        await forward.advanceClock(3 * DAY);
        await forward.runJob("market", "publish");
        signed = await fetchPublished(forward.url);
        await forward.stop();

        const back = await sandbox.start({dataDir, env});
        await back.ready();
        await back.runJob("market", "publish");
        afterRestart = await fetchPublished(back.url);
        ready = await marketReady(back);
        await back.stop();

        // 内容没变时服务可以根本不去签。拿掉盘上已发布的文件，逼它在启动时签一次，才走得到拒签。
        await rm(join(dataDir, "market", "public"), {recursive: true, force: true});
        await mkdir(join(dataDir, "market", "public"), {recursive: true});
        const empty = await sandbox.start({dataDir, env});
        await empty.ready();
        await empty.runJob("market", "publish");
        withoutFiles = await fetchPublished(empty.url);
        refused = await marketReadyWhen(empty, (value) => typeof value.details?.lastPublishError === "string");
        refusedLogs = empty.logs();
    }, 60_000);

    afterAll(async () => {
        await github.close();
    });

    it("对外的索引与签名文件逐字节不变，就绪检查报的仍是最近一次成功签名的时刻", () => {
        expect(signed.index.status).toBe(200);
        expect(Date.parse(signed.file!.generatedAt) - Date.now()).toBeGreaterThan(2 * DAY);
        expect(afterRestart.index.bytes).toEqual(signed.index.bytes);
        expect(afterRestart.signature.bytes).toEqual(signed.signature.bytes);
        expect(millisApart(ready.details?.lastSignedAt, signed.file!.generatedAt)).toBeLessThan(5_000);
        expect(ready.details?.restorePending).toBe(false);
    });

    it("盘上没有已发布的文件、非签不可时仍拒签：记错误诊断 market.sign_refused，不发出任何签名，明细报出失败码", () => {
        expect(withoutFiles.signature.status).not.toBe(200);
        expect(refusedLogs).toContainEqual(expect.objectContaining({level: "error", event: "market.sign_refused"}));
        expect(typeof refused.details?.lastPublishError).toBe("string");
        expect(millisApart(refused.details?.lastSignedAt, signed.file!.generatedAt)).toBeLessThan(5_000);
    });
});

describe("库退回到旧备份而盘上的索引更新：继续发盘上那一对（site.market 输出 20）", () => {
    let github: FakeGithub;
    let newer: Published;
    let restored: Published;
    let afterJob: Published;
    let ready: MarketReady;

    beforeAll(async () => {
        github = startFakeGithub();
        const env = marketEnv({keyFile: await writeKeyFile(sandbox, generateSigningKey().privatePem), githubUrl: github.url});
        const dataDir = await sandbox.dataDir();
        const first = await sandbox.start({dataDir, env});
        await first.ready();
        const backup = await sandbox.run("backup", {dataDir, env: {...env, NB_SITE_MARKET_TEST_GITHUB: undefined}});
        if (backup.exitCode !== 0) throw new Error(`backup exited ${String(backup.exitCode)}: ${backup.stderr}`);
        await first.advanceClock(DAY);
        await first.runJob("market", "publish");
        newer = await fetchPublished(first.url);
        await first.stop();

        const copy = latestBackupFile(dataDir, "market.db");
        for (const suffix of ["", "-wal", "-shm"]) await rm(join(dataDir, `market.db${suffix}`), {force: true});
        await copyFile(copy, join(dataDir, "market.db"));

        const second = await sandbox.start({dataDir, env});
        await second.ready();
        restored = await fetchPublished(second.url);
        await second.advanceClock(2 * DAY);
        await second.runJob("market", "publish");
        afterJob = await fetchPublished(second.url);
        ready = await marketReady(second);
    }, 60_000);

    afterAll(async () => {
        await github.close();
    });

    it("起来后对外的两个文件还是恢复前那一对，之后到了重签时间也不换", () => {
        expect(newer.index.status).toBe(200);
        for (const published of [restored, afterJob]) {
            expect(published.index.bytes).toEqual(newer.index.bytes);
            expect(published.signature.bytes).toEqual(newer.signature.bytes);
        }
    });

    it("就绪检查报 restorePending，模块照常就绪", () => {
        expect(ready.modules.market).toBe("ready");
        expect(ready.details?.restorePending).toBe(true);
    });
});
