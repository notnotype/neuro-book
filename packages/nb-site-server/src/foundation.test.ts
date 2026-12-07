import {Database} from "bun:sqlite";
import {afterEach, describe, expect, it} from "bun:test";
import {chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync} from "node:fs";
import {mkdtemp, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";

import {Hono} from "hono";

import {BLOB_MANIFEST_SCHEMA, backup, orderBackupModules} from "./commands/backup";
import {migrate} from "./commands/migrate";
import {runModuleCommand} from "./commands/module-command";
import {serve} from "./commands/serve";
import {parseSiteConfig, type Env} from "./config";
import {LEGAL_MANIFEST_FILE, LEGAL_MANIFEST_SCHEMA, checkLegalManifest} from "./legal-manifest";
import type {StopState} from "./lifecycle";
import {createLogger} from "./log";
import {activeModules, type SiteModule} from "./module";
import {createSiteApp, siteFetch} from "./site";
import {createWebHandler} from "./web";
import {createFirstPartyBridge} from "./whoami";

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), `nb-site-foundation-${prefix}-`));
    tempDirs.push(dir);
    return dir;
}

afterEach(async () => {
    while (tempDirs.length > 0) {
        const dir = tempDirs.pop()!;
        await rm(dir, {recursive: true, force: true});
    }
});

interface RecordedLine {
    readonly level: string;
    readonly event: string;
    readonly fields: Record<string, unknown>;
}

function makeLogger(onLine?: (line: RecordedLine) => void): {readonly log: ReturnType<typeof createLogger>; readonly lines: RecordedLine[]} {
    const lines: RecordedLine[] = [];
    const log = createLogger((line) => {
        const parsed = JSON.parse(line) as {level: string; event: string; [key: string]: unknown};
        const {level, event, time: _time, msg: _msg, ...fields} = parsed;
        const recorded = {level, event, fields};
        lines.push(recorded);
        onLine?.(recorded);
    });
    return {log, lines};
}

/** 备份目录名精确到毫秒；连续备份前等墙钟跨到下一毫秒，避免撞同名。 */
function waitNextMillisecond(): void {
    const now = Date.now();
    while (Date.now() === now) {
        // 最多自旋 1ms，确定性推进毫秒刻度。
    }
}

function makeStopController(): {readonly stop: StopState; request(): void; force(): void} {
    let requested = false;
    let requestedAt: number | null = null;
    let forced = false;
    const requestedSignal = Promise.withResolvers<void>();
    const forcedSignal = Promise.withResolvers<void>();
    const controller = new AbortController();
    const stop: StopState = {
        get requested() {
            return requested;
        },
        get requestedAt() {
            return requestedAt;
        },
        get forced() {
            return forced;
        },
        failed: false,
        whenRequested: requestedSignal.promise,
        whenForced: forcedSignal.promise,
        signal: controller.signal,
    };
    return {
        stop,
        request() {
            if (requested) return;
            requested = true;
            requestedAt = performance.now();
            controller.abort(new Error("stop"));
            requestedSignal.resolve();
        },
        force() {
            if (forced) return;
            forced = true;
            forcedSignal.resolve();
        },
    };
}

function createWebDir(parent: string, name: string, html: string, manifest?: unknown): string {
    const dir = join(parent, name);
    mkdirSync(dir, {recursive: true});
    writeFileSync(join(dir, "index.html"), html);
    if (manifest !== undefined) {
        writeFileSync(join(dir, LEGAL_MANIFEST_FILE), typeof manifest === "string" ? manifest : JSON.stringify(manifest));
    }
    return dir;
}

function optInNovelsModule(options: {readonly withBlobs?: boolean; readonly onStopping?: () => undefined} = {}): SiteModule<{readonly enabled: boolean}> {
    return {
        name: "novels",
        isEnabled: (env) => env.NB_SITE_NOVELS_URL !== undefined && env.NB_SITE_NOVELS_URL !== "",
        surfaces: ["novels"],
        migrations: [{id: "0001_novels", sql: `CREATE TABLE files (rel TEXT PRIMARY KEY);`}],
        parseConfig: () => ({ok: true, config: {enabled: true}}),
        create: ({firstPartyIdentity}) => {
            const app = new Hono();
            app.get("/ping", (c) => c.json({surface: "novels"}));
            app.post("/bridge-check", (c) => firstPartyIdentity(new Request("https://account.test/api/identity/v1/oauth/first-party/session-check", {method: "POST", body: "{}"})));
            return {
                mounts: [{surface: "novels", prefix: "/api/novels/v1", app}],
                ...(options.onStopping === undefined ? {} : {onStopping: options.onStopping}),
            };
        },
        commands: [
            {
                name: "novels-noop",
                description: "noop command for testing module_disabled",
                access: "exclusive",
                run: async () => undefined,
            },
        ],
        ...(options.withBlobs
            ? {
                  backupBlobs: (_dataDir, copy) =>
                      copy
                          .query<{rel: string}, []>(`SELECT rel FROM files ORDER BY rel`)
                          .all()
                          .map((row) => row.rel),
              }
            : {}),
    };
}

const dummyIdentityModule: SiteModule<Record<string, never>> = {
    name: "identity",
    surfaces: ["site"],
    migrations: [{id: "0001_id", sql: `CREATE TABLE users (id INTEGER PRIMARY KEY);`}],
    parseConfig: () => ({ok: true, config: {}}),
    create: () => {
        const app = new Hono();
        app.get("/ping", (c) => c.json({surface: "site"}));
        return {
            mounts: [{surface: "site", prefix: "/api/identity/v1", app}],
            firstPartyIdentity: () => Promise.resolve(Response.json({active: true, bridged: true}, {headers: {"cache-control": "no-store"}})),
        };
    },
};

describe("按配置启用模块（isEnabled）、三主机名路由与模块命令拦截", () => {
    it("未设 NB_SITE_NOVELS_URL 时 novels 模块被跳过：配置不报错（含忽略残留 NB_SITE_NOVELS_WEB_DIR）、不建锁/库、命令返回 module_disabled", async () => {
        const root = await makeTempDir("opt-in");
        const dataDir = join(root, "data");
        mkdirSync(dataDir);
        const novels = optInNovelsModule();
        const modules = [dummyIdentityModule, novels];
        const env: Env = {
            NB_SITE_URL: "https://account.test",
            NB_SITE_DATA_DIR: dataDir,
            NB_SITE_NOVELS_WEB_DIR: join(root, "does-not-exist"),
        };

        expect(activeModules(env, modules).map((m) => m.name)).toEqual(["identity"]);
        const {log} = makeLogger();
        const migrated = await migrate(env, modules, log, makeStopController().stop);
        expect(migrated.failure).toBeUndefined();
        expect(existsSync(join(dataDir, "identity.db"))).toBe(true);
        expect(existsSync(join(dataDir, "novels.db"))).toBe(false);
        expect(existsSync(join(dataDir, "novels.lock"))).toBe(false);

        const cmd = await runModuleCommand(env, novels, novels.commands![0]!, {}, log, makeStopController().stop);
        expect(cmd.failure?.code).toBe("module_disabled");
        expect(cmd.failure?.fields).toEqual({module: "novels"});
        expect(existsSync(join(dataDir, "novels.db"))).toBe(false);
    });

    it("启用 novels 时校验 NB_SITE_NOVELS_URL 互异且三主机路由与前端 SPA 回退各自独立", async () => {
        const root = await makeTempDir("three-hosts");
        const dataDir = join(root, "data");
        mkdirSync(dataDir);
        const siteWebDir = createWebDir(root, "site-web", "<html>site-spa</html>");
        const novelsWebDir = createWebDir(root, "novels-web", "<html>novels-spa</html>");

        const ingestModule: SiteModule<Record<string, never>> = {
            name: "telemetry",
            surfaces: ["ingest"],
            migrations: [],
            parseConfig: () => ({ok: true, config: {}}),
            create: () => ({mounts: []}),
        };
        const modules = [dummyIdentityModule, ingestModule, optInNovelsModule()];
        const baseEnv: Env = {
            NB_SITE_URL: "https://account.test",
            NB_SITE_TELEMETRY_URL: "https://telemetry.test",
            NB_SITE_NOVELS_URL: "https://novels.test",
            NB_SITE_DATA_DIR: dataDir,
            NB_SITE_WEB_DIR: siteWebDir,
            NB_SITE_NOVELS_WEB_DIR: novelsWebDir,
        };

        // 与 site 或 telemetry 同主机均报 same_host
        const sameAsSite = parseSiteConfig({...baseEnv, NB_SITE_NOVELS_URL: "https://account.test"}, modules);
        expect(sameAsSite.ok).toBe(false);
        if (!sameAsSite.ok) expect(sameAsSite.problems).toContainEqual({name: "NB_SITE_NOVELS_URL", problem: "same_host"});

        const sameAsTelemetry = parseSiteConfig({...baseEnv, NB_SITE_NOVELS_URL: "https://telemetry.test"}, modules);
        expect(sameAsTelemetry.ok).toBe(false);
        if (!sameAsTelemetry.ok) expect(sameAsTelemetry.problems).toContainEqual({name: "NB_SITE_NOVELS_URL", problem: "same_host"});

        const okConfig = parseSiteConfig(baseEnv, modules);
        expect(okConfig.ok).toBe(true);

        // 三主机分发 + SPA 回退隔离
        const {log} = makeLogger();
        const siteMount = new Hono().get("/ping", (c) => c.json({who: "site"}));
        const ingestMount = new Hono().get("/ping", (c) => c.json({who: "ingest"}));
        const novelsMount = new Hono().get("/ping", (c) => c.json({who: "novels"}));
        const app = createSiteApp({
            mounts: [
                {module: "identity", mount: {surface: "site", prefix: "/api/identity/v1", app: siteMount}},
                {module: "telemetry", mount: {surface: "ingest", prefix: "/api/telemetry/v1", app: ingestMount}},
                {module: "novels", mount: {surface: "novels", prefix: "/api/novels/v1", app: novelsMount}},
            ],
            telemetryHost: "telemetry.test",
            novelsHost: "novels.test",
            readiness: () => ({ready: true, modules: {}}),
            log,
            web: createWebHandler(siteWebDir, log),
            novelsWeb: createWebHandler(novelsWebDir, log),
        });
        const fetchApp = siteFetch(app);
        const fakeServer = {requestIP: () => ({address: "127.0.0.1", family: "IPv4", port: 12345})} as unknown as Parameters<typeof fetchApp>[1];

        expect(await (await fetchApp(new Request("https://account.test/api/identity/v1/ping"), fakeServer)).json()).toEqual({who: "site"});
        expect(await (await fetchApp(new Request("https://telemetry.test/api/telemetry/v1/ping"), fakeServer)).json()).toEqual({who: "ingest"});
        expect(await (await fetchApp(new Request("https://novels.test/api/novels/v1/ping"), fakeServer)).json()).toEqual({who: "novels"});
        // 站点与小说站 SPA 回退互不串台，写入口无 SPA 回退
        expect(await (await fetchApp(new Request("https://account.test/account"), fakeServer)).text()).toBe("<html>site-spa</html>");
        expect(await (await fetchApp(new Request("https://novels.test/works/demo"), fakeServer)).text()).toBe("<html>novels-spa</html>");
        expect((await fetchApp(new Request("https://telemetry.test/works/demo"), fakeServer)).status).toBe(404);
    });
});

describe("legal-manifest.json 启动核对（仅 serve，不含 migrate/backup）", () => {
    it("缺失放行、匹配放行、版本不一致报 legal_version_mismatch、断链/越界/坏 JSON 报 bad_format；migrate 不受影响", async () => {
        const root = await makeTempDir("legal-manifest");
        const dataDir = join(root, "data");
        mkdirSync(dataDir);

        const noManifest = createWebDir(root, "no-manifest", "<html></html>");
        expect(checkLegalManifest(noManifest, "2026-12-01")).toBeUndefined();

        const valid = createWebDir(root, "valid", "<html></html>", {schema: LEGAL_MANIFEST_SCHEMA, termsVersion: "2026-12-01"});
        expect(checkLegalManifest(valid, "2026-12-01")).toBeUndefined();
        expect(checkLegalManifest(valid, "2026-11-20")).toEqual({name: "NB_SITE_IDENTITY_TERMS_VERSION", problem: "legal_version_mismatch"});

        const badJson = createWebDir(root, "bad-json", "<html></html>", "{broken");
        expect(checkLegalManifest(badJson, "2026-12-01")).toEqual({name: "NB_SITE_WEB_DIR", problem: "bad_format"});

        const badSchema = createWebDir(root, "bad-schema", "<html></html>", {schema: "wrong", termsVersion: "2026-12-01"});
        expect(checkLegalManifest(badSchema, "2026-12-01")).toEqual({name: "NB_SITE_WEB_DIR", problem: "bad_format"});

        const outsideFile = join(root, "outside.json");
        writeFileSync(outsideFile, JSON.stringify({schema: LEGAL_MANIFEST_SCHEMA, termsVersion: "2026-12-01"}));
        const escapeDir = createWebDir(root, "escape", "<html></html>");
        symlinkSync(outsideFile, join(escapeDir, LEGAL_MANIFEST_FILE));
        expect(checkLegalManifest(escapeDir, "2026-12-01")).toEqual({name: "NB_SITE_WEB_DIR", problem: "bad_format"});

        const brokenLinkDir = createWebDir(root, "broken-link", "<html></html>");
        symlinkSync(join(root, "missing.json"), join(brokenLinkDir, LEGAL_MANIFEST_FILE));
        expect(checkLegalManifest(brokenLinkDir, "2026-12-01")).toEqual({name: "NB_SITE_WEB_DIR", problem: "bad_format"});

        // serve 拒绝版本不匹配，但 migrate 照常通过（I6）
        const env: Env = {
            NB_SITE_URL: "https://account.test",
            NB_SITE_DATA_DIR: dataDir,
            NB_SITE_WEB_DIR: valid,
            NB_SITE_IDENTITY_TERMS_VERSION: "2026-11-20",
        };
        const {log} = makeLogger();
        const serveRes = await serve(env, [dummyIdentityModule], log, makeStopController().stop);
        expect(serveRes.failure?.code).toBe("config_invalid");
        expect(serveRes.failure?.fields?.problems).toEqual([{name: "NB_SITE_IDENTITY_TERMS_VERSION", problem: "legal_version_mismatch"}]);

        // 小说站产物目录（NB_SITE_NOVELS_WEB_DIR）同样核对 legal-manifest.json（I4）
        const novelsBadEnv: Env = {
            NB_SITE_URL: "https://account.test",
            NB_SITE_NOVELS_URL: "https://novels.test",
            NB_SITE_DATA_DIR: dataDir,
            NB_SITE_WEB_DIR: valid,
            NB_SITE_NOVELS_WEB_DIR: badJson,
            NB_SITE_IDENTITY_TERMS_VERSION: "2026-12-01",
        };
        const novelsServeRes = await serve(novelsBadEnv, [dummyIdentityModule, optInNovelsModule()], log, makeStopController().stop);
        expect(novelsServeRes.failure?.code).toBe("config_invalid");
        expect(novelsServeRes.failure?.fields?.problems).toEqual([{name: "NB_SITE_NOVELS_WEB_DIR", problem: "bad_format"}]);

        const migrateRes = await migrate(env, [dummyIdentityModule], log, makeStopController().stop);
        expect(migrateRes.failure).toBeUndefined();
    });
});

describe("firstPartyIdentity 桥接与 onStopping 排空前同步钩子", () => {
    it("未接上时回 503 unavailable；serve 接入后可调用，停止时 onStopping 在 server.stop() 排空前放行在途请求", async () => {
        const bridge = createFirstPartyBridge();
        const disconnected = await bridge.call(new Request("https://account.test/api/identity/v1/oauth/first-party/session-check", {method: "POST"}));
        expect(disconnected.status).toBe(503);
        expect(disconnected.headers.get("cache-control")).toBe("no-store");

        const root = await makeTempDir("on-stopping");
        const dataDir = join(root, "data");
        mkdirSync(dataDir);
        const listening = Promise.withResolvers<string>();
        const {log, lines} = makeLogger((line) => {
            if (line.event === "site.listening") listening.resolve(String(line.fields.url));
        });
        const stopCtrl = makeStopController();

        const holdStarted = Promise.withResolvers<void>();
        const holdGate = Promise.withResolvers<void>();

        const events: string[] = [];
        const slowModule: SiteModule<Record<string, never>> = {
            name: "novels",
            surfaces: ["novels"],
            migrations: [],
            parseConfig: () => ({ok: true, config: {}}),
            create: ({firstPartyIdentity}) => {
                const app = new Hono();
                app.post("/bridge-check", () =>
                    firstPartyIdentity(new Request("https://account.test/api/identity/v1/oauth/first-party/session-check", {method: "POST", body: "{}"})),
                );
                app.get("/hold", async (c) => {
                    holdStarted.resolve();
                    await holdGate.promise;
                    return c.json({released: true});
                });
                return {
                    mounts: [{surface: "novels", prefix: "/api/novels/v1", app}],
                    onStopping: () => {
                        events.push("onStopping");
                        holdGate.resolve();
                        return undefined;
                    },
                    close: async () => {
                        events.push("close");
                    },
                };
            },
        };

        const env: Env = {
            NB_SITE_URL: "https://account.test",
            NB_SITE_NOVELS_URL: "https://novels.test",
            NB_SITE_DATA_DIR: dataDir,
            NB_SITE_HOST: "127.0.0.1",
            NB_SITE_PORT: "0",
            NB_SITE_SHUTDOWN_TIMEOUT_MS: "5000",
        };
        const serving = serve(env, [dummyIdentityModule, slowModule], log, stopCtrl.stop);
        const listenUrl = await listening.promise;

        // 验证同进程 firstPartyIdentity 桥接生效
        const bridgeRes = await fetch(new URL("/api/novels/v1/bridge-check", listenUrl), {
            method: "POST",
            headers: {host: "novels.test"},
        });
        expect(bridgeRes.status).toBe(200);
        expect(await bridgeRes.json()).toEqual({active: true, bridged: true});

        // 发起在途阻塞请求，触发停止后由 onStopping 同步放行，请求应完整返回 200 且不触发 site.drain_cut
        const inFlight = fetch(new URL("/api/novels/v1/hold", listenUrl), {headers: {host: "novels.test"}});
        await holdStarted.promise;
        stopCtrl.request();
        const holdRes = await inFlight;
        expect(holdRes.status).toBe(200);
        expect(await holdRes.json()).toEqual({released: true});
        const result = await serving;
        expect(result.failure).toBeUndefined();
        expect(events).toEqual(["onStopping", "close"]);
        expect(lines.some((line) => line.event === "site.drain_cut")).toBe(false);
    });
});

describe("有序备份（identity 严格最后）与 _blobs 对象硬链接池 + GC", () => {
    it("orderBackupModules 始终将 identity 排在最后；无 blob 模块时不建 _blobs；有 blob 模块时硬链接入池、滚动回收、拒绝损坏清单与符号链接", async () => {
        const root = await makeTempDir("blobs-backup");
        const dataDir = join(root, "data");
        mkdirSync(dataDir);
        const novels = optInNovelsModule({withBlobs: true});
        const modules = [dummyIdentityModule, novels];
        expect(orderBackupModules(modules).map((m) => m.name)).toEqual(["novels", "identity"]);

        // 1. 仅 identity（无 blob 模块）备份不建 _blobs/
        const envNoNovels: Env = {
            NB_SITE_URL: "https://account.test",
            NB_SITE_DATA_DIR: dataDir,
            NB_SITE_BACKUP_KEEP: "1",
        };
        const log1 = makeLogger();
        expect((await migrate(envNoNovels, modules, log1.log, makeStopController().stop)).failure).toBeUndefined();
        expect((await backup(envNoNovels, modules, log1.log, makeStopController().stop)).failure).toBeUndefined();
        expect(existsSync(join(dataDir, "backups", "_blobs"))).toBe(false);

        // 2. 启用 novels（带 blob）后：建对象文件并登记进库，执行第一次备份
        const envWithNovels: Env = {
            NB_SITE_URL: "https://account.test",
            NB_SITE_NOVELS_URL: "https://novels.test",
            NB_SITE_DATA_DIR: dataDir,
            NB_SITE_BACKUP_KEEP: "1",
        };
        const log2 = makeLogger();
        expect((await migrate(envWithNovels, modules, log2.log, makeStopController().stop)).failure).toBeUndefined();

        const blobDir = join(dataDir, "blobs", "novels", "covers", "aa");
        mkdirSync(blobDir, {recursive: true});
        const fileA = join(blobDir, "a.webp");
        const fileB = join(blobDir, "b.webp");
        writeFileSync(fileA, "blob-content-a");
        writeFileSync(fileB, "blob-content-b");
        const novelsDb = new Database(join(dataDir, "novels.db"), {readwrite: true});
        novelsDb.query(`INSERT INTO files (rel) VALUES (?), (?)`).run("covers/aa/a.webp", "covers/aa/b.webp");
        novelsDb.close();

        waitNextMillisecond();
        expect((await backup(envWithNovels, modules, log2.log, makeStopController().stop)).failure).toBeUndefined();
        const doneLine = log2.lines.find((line) => line.event === "backup.done");
        expect(doneLine?.fields.modules).toEqual(["novels", "identity"]);

        const backupName1 = String(doneLine!.fields.name);
        const manifest1 = JSON.parse(readFileSync(join(dataDir, "backups", backupName1, "novels.blobs.json"), "utf8"));
        expect(manifest1).toEqual({
            schema: BLOB_MANIFEST_SCHEMA,
            module: "novels",
            files: ["covers/aa/a.webp", "covers/aa/b.webp"],
        });
        const poolA = join(dataDir, "backups", "_blobs", "novels", "covers", "aa", "a.webp");
        const poolB = join(dataDir, "backups", "_blobs", "novels", "covers", "aa", "b.webp");
        // 同文件系统硬链接复用 inode
        expect(statSync(poolA).ino).toBe(statSync(fileA).ino);
        expect(statSync(poolA).nlink).toBeGreaterThanOrEqual(2);
        expect(lstatSync(join(dataDir, "backups", "_blobs")).mode & 0o777).toBe(0o700);

        // 3. 删掉库里对 b.webp 的引用后做第二次备份（keep=1）：a.webp 保留，b.webp 被 GC
        const novelsDb2 = new Database(join(dataDir, "novels.db"), {readwrite: true});
        novelsDb2.query(`DELETE FROM files WHERE rel = ?`).run("covers/aa/b.webp");
        novelsDb2.close();
        waitNextMillisecond();
        const log3 = makeLogger();
        expect((await backup(envWithNovels, modules, log3.log, makeStopController().stop)).failure).toBeUndefined();
        expect(existsSync(poolA)).toBe(true);
        expect(existsSync(poolB)).toBe(false);

        // 4. 删掉库里对 a.webp 的引用（使其仅被旧快照引用），再损坏旧快照清单后备份（keep=2）：中止 GC 并报 prune_failed，绝不误删 poolA（I8）
        const novelsDbDropA = new Database(join(dataDir, "novels.db"), {readwrite: true});
        novelsDbDropA.query(`DELETE FROM files WHERE rel = ?`).run("covers/aa/a.webp");
        novelsDbDropA.close();
        const keptDirs = readdirSync(join(dataDir, "backups")).filter((name) => /^\d{8}T\d{9}Z$/u.test(name));
        expect(keptDirs).toHaveLength(1);
        writeFileSync(join(dataDir, "backups", keptDirs[0]!, "novels.blobs.json"), "{corrupt");
        waitNextMillisecond();
        const corruptRes = await backup({...envWithNovels, NB_SITE_BACKUP_KEEP: "2"}, modules, makeLogger().log, makeStopController().stop);
        expect(corruptRes.failure?.code).toBe("backup_failed");
        expect(corruptRes.failure?.fields?.reason).toBe("prune_failed");
        expect(existsSync(poolA)).toBe(true);

        // 5. 池中残缺孤儿对象（未被任何留存快照引用且大小不符）会自动重建并成功入池（I7）
        const orphanDir = join(dataDir, "backups", "_blobs", "novels", "covers", "aa");
        mkdirSync(orphanDir, {recursive: true});
        writeFileSync(join(orphanDir, "c.webp"), "bad");
        writeFileSync(join(blobDir, "c.webp"), "good-content-c");
        rmSync(join(dataDir, "backups", keptDirs[0]!), {recursive: true, force: true});
        const novelsDbC = new Database(join(dataDir, "novels.db"), {readwrite: true});
        novelsDbC.query(`INSERT INTO files (rel) VALUES (?)`).run("covers/aa/c.webp");
        novelsDbC.close();
        waitNextMillisecond();
        const healRes = await backup(envWithNovels, modules, makeLogger().log, makeStopController().stop);
        expect(healRes.failure).toBeUndefined();
        expect(readFileSync(join(orphanDir, "c.webp"), "utf8")).toBe("good-content-c");

        // 6. 源文件为符号链接时拒绝备份并报 blob_failed
        const outside = join(root, "secret.txt");
        writeFileSync(outside, "outside-secret");
        symlinkSync(outside, join(blobDir, "link.webp"));
        const novelsDb3 = new Database(join(dataDir, "novels.db"), {readwrite: true});
        novelsDb3.query(`INSERT INTO files (rel) VALUES (?)`).run("covers/aa/link.webp");
        novelsDb3.close();
        waitNextMillisecond();
        const symlinkRes = await backup(envWithNovels, modules, makeLogger().log, makeStopController().stop);
        expect(symlinkRes.failure?.code).toBe("backup_failed");
        expect(symlinkRes.failure?.fields?.reason).toBe("blob_failed");
    });
});
