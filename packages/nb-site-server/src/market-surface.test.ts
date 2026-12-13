/**
 * 官方站入口给市场模块的几处扩展（`site.operations` 输出 16）：市场主机分流、启动前检查、分组命令与选项、模块的子进程、
 * 就绪明细。夹具模块 `gamma`（`testing/modules.ts`），起真子进程。
 *
 * 每个用例起一到两个 Bun 进程，超出快速类 200 毫秒的预算，理由同 `serve.test.ts`。
 */

import {Database} from "bun:sqlite";
import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {tryLock, type FileLock} from "@notnotype/nb-flock";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {startServing, startSite, stopAllSiteProcesses, type LogLine, type SiteProcess} from "./testing/process";

let root: string;
let dataDir: string;
const held: FileLock[] = [];

beforeEach(async () => {
    root = await createTestTmpRoot("nb-site-market-surface", "nb-site-server market-surface.test.ts");
    dataDir = join(root, "data");
    await mkdir(dataDir);
});

afterEach(async () => {
    await stopAllSiteProcesses();
    for (const lock of held.splice(0)) lock.release();
    await rm(root, {recursive: true, force: true});
});

function env(extra: Readonly<Record<string, string>> = {}): Record<string, string> {
    return {
        NB_SITE_URL: "https://site.example",
        NB_SITE_MARKET_URL: "https://market.example",
        NB_SITE_DATA_DIR: dataDir,
        NB_SITE_PORT: "0",
        NB_SITE_FIXTURE: "gamma",
        ...extra,
    };
}

async function run(args: readonly string[], extra?: Readonly<Record<string, string>>): Promise<{readonly site: SiteProcess; readonly code: number}> {
    const site = await startSite({root, args, env: env(extra)});
    return {site, code: await site.waitForExit()};
}

function failureLine(site: SiteProcess): LogLine {
    return JSON.parse(site.stderr.at(-1) ?? "null") as LogLine;
}

function waitForEvent(site: SiteProcess, event: string): Promise<LogLine> {
    return site.waitForLog(event, (line) => line.event === event);
}

async function body(url: string, init?: RequestInit): Promise<{readonly status: number; readonly body: unknown}> {
    const response = await fetch(url, init);
    return {status: response.status, body: await response.json()};
}

const ON_MARKET = {headers: {Host: "market.example"}};

function notes(): unknown[] {
    const db = new Database(join(dataDir, "gamma.db"), {readonly: true});
    try {
        return db
            .query<{body: string}, []>(`SELECT "body" FROM "note" ORDER BY rowid`)
            .all()
            .map((row) => JSON.parse(row.body) as unknown);
    } finally {
        db.close();
    }
}

describe("市场入口", () => {
    it("按主机名分到市场子应用，站点主机上看不到它；模块拿到市场地址", async () => {
        const {url} = await startServing({root, env: env()});
        expect(await body(`${url}api/gamma/where`, ON_MARKET)).toEqual({status: 200, body: {surface: "market"}});
        expect(await body(`${url}api/gamma/where`)).toEqual({status: 200, body: {surface: "site", marketUrl: "https://market.example"}});
    });

    it("设了市场网页目录时市场主机发它，站点主机不发", async () => {
        const web = join(root, "market-web");
        await mkdir(web);
        await writeFile(join(web, "index.html"), "<!doctype html><title>market</title>\n");
        const {url} = await startServing({root, env: env({NB_SITE_MARKET_WEB_DIR: web})});
        const page = await fetch(`${url}some/page`, ON_MARKET);
        expect({status: page.status, body: await page.text()}).toEqual({status: 200, body: "<!doctype html><title>market</title>\n"});
        expect(page.headers.get("Content-Security-Policy")).toContain("img-src 'self' data:;");
        expect((await fetch(`${url}some/page`)).status).toBe(404);
    });

    it("市场网页的深链都回 index.html：详情页的路径里有带点的发布者名，末段是不带扩展名的插件名", async () => {
        const web = join(root, "market-web-deeplinks");
        await mkdir(web);
        await writeFile(join(web, "index.html"), "<!doctype html><title>market</title>\n");
        const {url} = await startServing({root, env: env({NB_SITE_MARKET_WEB_DIR: web})});
        const paths = ["/", "/categories", "/plugins", "/plugins/acme/demo-tool", "/plugins/nbook.writer/helper", "/publishers/acme", "/console", "/console/plugins/acme/demo-tool", "/admin", "/admin/featured", "/admin/name-alerts"];
        for (const path of paths) {
            const page = await fetch(`${url}${path.slice(1)}`, ON_MARKET);
            expect({path, status: page.status, body: await page.text()}).toEqual({path, status: 200, body: "<!doctype html><title>market</title>\n"});
        }
        // 把插件 id 当成一段写（带点）会被当成在要文件：这就是详情页用两段路径的原因。
        expect((await fetch(`${url}plugins/acme.demo-tool`, ON_MARKET)).status).toBe(404);
    });

    it.each([
        ["没给市场地址", {NB_SITE_MARKET_URL: ""}, {name: "NB_SITE_MARKET_URL", problem: "missing"}],
        ["与站点同主机名", {NB_SITE_MARKET_URL: "https://site.example"}, {name: "NB_SITE_MARKET_URL", problem: "same_host"}],
        ["网页目录不存在", {NB_SITE_MARKET_WEB_DIR: "/nonexistent/market-web"}, {name: "NB_SITE_MARKET_WEB_DIR", problem: "not_directory"}],
    ] as const)("%s：config_invalid", async (_title, extra, problem) => {
        const {site, code} = await run(["serve"], extra);
        expect(code).toBe(1);
        expect(failureLine(site)).toMatchObject({code: "config_invalid", problems: [problem]});
    });
});

describe("启动前检查", () => {
    const BROKEN = {NB_SITE_GAMMA_SERVE_PROBLEM: "1"};

    it("serve 在取锁之前以 config_invalid 退出：锁被别人占着时报的仍是配置问题", async () => {
        const lock = tryLock(join(dataDir, "gamma.lock"));
        if (lock === null) throw new Error("gamma.lock is already held");
        held.push(lock);
        const {site, code} = await run(["serve"], BROKEN);
        expect(code).toBe(1);
        expect(failureLine(site)).toMatchObject({code: "config_invalid", problems: [{name: "NB_SITE_GAMMA_KEY", problem: "unreadable"}]});
    });

    it("migrate、模块命令与 backup 不做这项检查", async () => {
        expect((await run(["migrate"], BROKEN)).code).toBe(0);
        expect((await run(["gamma", "note", "a", "--public-key", "k"], BROKEN)).code).toBe(0);
        expect((await run(["backup"], BROKEN)).code).toBe(0);
    });
});

describe("分组命令", () => {
    it("位置参数与选项按声明的名字交给命令", async () => {
        expect((await run(["gamma", "note", "first", "--public-key", "abc", "--reason", "why"])).code).toBe(0);
        expect((await run(["gamma", "note", "second", "--public-key=def"])).code).toBe(0);
        expect(notes()).toEqual([
            ["first", "abc", "why"],
            ["second", "def", null],
        ]);
    });

    it("缺必填选项时以非 0 退出、不写入", async () => {
        expect((await run(["gamma", "note", "first"])).code).not.toBe(0);
        expect((await run(["gamma", "note", "ok", "--public-key", "k"])).code).toBe(0);
        expect(notes()).toEqual([["ok", "k", null]]);
    });

    it("被信号打断时的说明带分组名", async () => {
        const site = await startSite({root, args: ["gamma", "wait"], env: env()});
        await waitForEvent(site, "fixture.command_waiting");
        site.signal("SIGINT");
        expect(await site.waitForExit()).toBe(1);
        expect(failureLine(site)).toMatchObject({code: "interrupted", command: "gamma wait"});
    });

    it("两个模块声明了同分组同名的命令：任何命令都以 internal 退出", async () => {
        const {site, code} = await run(["migrate"], {NB_SITE_FIXTURE: "gamma,gamma-twice"});
        expect(code).toBe(1);
        expect(failureLine(site)).toMatchObject({code: "internal"});
    });
});

describe("模块的子进程", () => {
    async function spawn(url: string, name: string, input: string): Promise<{readonly exit: number; readonly stdout: string; readonly stderr: string}> {
        return (await body(`${url}api/gamma/spawn/${name}`, {method: "POST", body: input})).body as {exit: number; stdout: string; stderr: string};
    }

    it("经 workerCommand 起的子进程跑那个 worker：标准输入输出原样，退出码是返回值", async () => {
        const {url} = await startServing({root, env: env()});
        expect(await spawn(url, "echo", "hello")).toEqual({exit: 0, stdout: "got:hello", stderr: ""});
        expect(await spawn(url, "echo", "fail")).toEqual({exit: 3, stdout: "got:fail", stderr: ""});
    });

    it("worker 抛错：退出码 1，标准错误只有错误类型", async () => {
        const {url} = await startServing({root, env: env()});
        const result = await spawn(url, "boom", "");
        expect({exit: result.exit, stdout: result.stdout}).toEqual({exit: 1, stdout: ""});
        expect(result.stderr).toContain("RangeError");
        expect(result.stderr).not.toContain("secret-detail-worker");
    });

    it("没有这个 worker：退出码 1、unknown_worker", async () => {
        const {site, code} = await run(["__worker", "gamma", "nope"]);
        expect(code).toBe(1);
        expect(failureLine(site)).toMatchObject({code: "unknown_worker"});
    });
});

describe("就绪明细", () => {
    it("给了明细的模块写进 details", async () => {
        const {url} = await startServing({root, env: env()});
        expect(await body(`${url}health/ready`)).toEqual({status: 200, body: {status: "ready", modules: {gamma: "ready"}, details: {gamma: {spawned: 0, lastError: null, state: "ok"}}}});
    });

    it("明细抛错时不带它，就绪结果不受影响", async () => {
        const {url, site} = await startServing({root, env: env({NB_SITE_GAMMA_HEALTH: "throw"})});
        expect(await body(`${url}health/ready`)).toEqual({status: 200, body: {status: "ready", modules: {gamma: "ready"}}});
        expect((await waitForEvent(site, "health.details_failed")).errorType).toBe("RangeError");
    });
});
