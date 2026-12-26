/**
 * `nbook` 命令行（docs/specs/runtime/cli.md）：在测试里把 `src/cli/main.ts` 与项目宿主构建到临时目录（与 `build:server`
 * 同样的布局），用真实进程运行打包产物。Web 根给一个只有 `index.html` 的目录；主目录、XDG 与 SSH 环境都换成测试自己的，
 * 不碰真实的数据目录；`PATH` 前面放一个记下参数的假 `xdg-open`，观察“打开浏览器”。`open` 拉起它之后不等它结束，记录文件按用例
 * 分开，前一个用例迟到的写入不影响后一个；断言失败时 `afterEach` 结束还活着的子进程。
 */

import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it} from "bun:test";
import type {Subprocess} from "bun";
import {chmod, cp, mkdir, readdir, readFile, realpath, rm, stat, symlink, writeFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {tmpdir} from "node:os";
import {join} from "node:path";

import {zipSync} from "fflate";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {bindStopRequest, claimNeuroBook, queryNeuroBook} from "nbook/server/instance";
import {migrateStateRoot} from "nbook/server/state-migrations/runner";
import {FIXTURES} from "nbook/server/state-migrations/testing/upgrade-fixtures";
import {requestRestart} from "nbook/server/testing/restart-client";
import {BROWSER_BOOTSTRAP_PATH} from "nbook/shared/browser-bootstrap";
import {PRODUCT_VERSION} from "nbook/shared/product";
import {NEUROBOOK_PROFILE} from "nbook/plugin-platform-profile";
import {PLUGIN_SOURCES_TEST_ENV} from "nbook/plugins/plugins/shared/settings";
import {FAKE_ATOM_TAGS, FakeGithub} from "nbook/plugin-platform/testing/fake-github";
import {FakeMarket, marketIndexDocument} from "nbook/plugin-platform/testing/fake-market";
import {generateSigningKey} from "@notnotype/nb-plugin-format/signature";
import {publish} from "nbook/plugin-platform/testing/market-packages";

import {buildCli} from "./testing/build-cli";
import {writeWorkPlugin} from "./testing/work-plugin";

let tmp = "";
let nbook = "";
let web = "";
let fakeBin = "";
let opened = "";
let sequence = 0;
/** 本用例起的 nbook 进程。 */
const spawned = new Set<Subprocess>();

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-cli", "nbook");
    ({nbook, web} = await buildCli(tmp));
    fakeBin = join(tmp, "bin");
    await mkdir(fakeBin, {recursive: true});
    await writeFile(join(fakeBin, "xdg-open"), `#!/bin/sh\necho "$1" >> "$NBOOK_TEST_OPENED"\n`);
    await chmod(join(fakeBin, "xdg-open"), 0o755);
});

beforeEach(() => {
    sequence += 1;
    opened = join(tmp, `opened-${String(sequence)}.txt`);
});

afterEach(async () => {
    for (const child of spawned) {
        if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
        await child.exited;
    }
    spawned.clear();
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

function nextRoot(): string {
    sequence += 1;
    return join(tmp, `state-${String(sequence)}`);
}

/** 测试进程的环境：去掉会改变行为的外部变量，主目录换成临时目录，有一个假的图形会话。 */
function cleanEnv(extra: Record<string, string | undefined> = {}): Record<string, string> {
    const env: Record<string, string | undefined> = {...process.env};
    for (const name of Object.keys(env)) {
        if (name.startsWith("NBOOK_") || name.startsWith("SSH_") || name === "XDG_DATA_HOME" || name === "NEURO_BOOK_SAFE_MODE") delete env[name];
    }
    Object.assign(env, {HOME: join(tmp, "home"), PATH: `${fakeBin}:${process.env.PATH ?? ""}`, DISPLAY: ":99", NBOOK_WEB_ROOT: web, NBOOK_TEST_OPENED: opened}, extra);
    return Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined));
}

interface Run {
    readonly pid: number;
    /** 标准输出的第一行 JSON（`--json` 时的结果）。 */
    readonly result: Promise<Record<string, unknown>>;
    readonly exit: Promise<number | null>;
    readonly stderr: () => string;
    /** 到目前为止写到标准输出的全部文字。 */
    readonly stdout: () => string;
    signal(name: NodeJS.Signals): void;
    closeStdin(): void;
}

interface RunOptions {
    /** 给 `pipe`：标准输入保持打开（缺省接 /dev/null，读到结束就是“有序停止”）。 */
    readonly stdin?: "pipe";
    /** 放进自己的进程组：测试可以对整组发信号，像终端的 Ctrl-C 那样同时送到父子两个进程。 */
    readonly detached?: boolean;
    /** 进程的工作目录（缺省继承测试进程）。 */
    readonly cwd?: string;
}

function run(args: readonly string[], env: Record<string, string | undefined> = {}, options: RunOptions = {}): Run {
    const child = Bun.spawn(["bun", nbook, ...args], {env: cleanEnv(env), stdin: options.stdin, detached: options.detached, cwd: options.cwd, stdout: "pipe", stderr: "pipe"});
    spawned.add(child);
    let stderr = "";
    void (async () => {
        for await (const chunk of child.stderr.pipeThrough(new TextDecoderStream())) stderr += chunk;
    })();
    // 标准输出一直读到结束：只关心第一行的用例从 `result` 取，要核对“只有一个结果对象”的用例看 `stdout()`。
    let out = "";
    const first = Promise.withResolvers<Record<string, unknown>>();
    void (async () => {
        let reported = false;
        for await (const chunk of child.stdout.pipeThrough(new TextDecoderStream())) {
            out += chunk;
            const newline = out.indexOf("\n");
            if (!reported && newline >= 0) {
                reported = true;
                first.resolve(JSON.parse(out.slice(0, newline)) as Record<string, unknown>);
            }
        }
        if (!reported) first.reject(new Error(`nbook 没有写出结果；stderr：${stderr}`));
    })();
    const result = first.promise;
    result.catch(() => undefined);
    return {
        pid: child.pid,
        result,
        exit: child.exited,
        stderr: () => stderr,
        stdout: () => out,
        signal: (name) => child.kill(name),
        closeStdin: () => {
            if (typeof child.stdin === "object" && child.stdin !== null && "end" in child.stdin) {
                child.stdin.end();
            }
        },
    };
}

/** 文本模式的命令（`run` 只认 `--json` 的标准输出）：等它结束，交回退出码与两路输出。 */
async function runText(args: readonly string[], options: {readonly cwd?: string} = {}): Promise<{readonly exit: number; readonly stdout: string; readonly stderr: string}> {
    const child = Bun.spawn(["bun", nbook, ...args], {env: cleanEnv(), cwd: options.cwd, stdout: "pipe", stderr: "pipe"});
    spawned.add(child);
    const [stdout, stderr, exit] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    return {exit, stdout, stderr};
}

async function openedUrls(): Promise<string[]> {
    return (await readFile(opened, "utf8").catch(() => "")).split("\n").filter(Boolean);
}

describe("nbook start（真实进程）", () => {
    it("启动后报告地址并打开浏览器；再运行一次得到同一个实例并再打开它；SIGHUP 有序停止，放下状态根", async () => {
        const root = nextRoot();
        const first = run(["start", "--state-root", root, "--port", "0", "--json"]);
        const started = await first.result;
        // 服务端在 nbook 拉起的子进程里：pid 是服务端的，supervisorPid 才是用户启动的那个 nbook 进程（cli.md 输出 14）。
        expect(started).toMatchObject({ok: true, started: true, supervisorPid: first.pid, version: PRODUCT_VERSION, stateRoot: root});
        expect(started.pid).not.toBe(first.pid);
        const url = started.url as string;
        expect((await fetch(`${url}api/runtime/health`)).status).toBe(200);
        expect(await (await fetch(url)).text()).toContain("nbook test");
        // 打开的是启动时打开的路由（cli.md 输出 9），不是根地址；地址以斜杠结尾，拼出来没有双斜杠。
        const resume = `${url}api/nbook.projects/resume`;
        // 真实服务端一就绪路由就在（作品插件的服务端入口启动时激活）：新状态根没有上次的作品，302 到书架。
        const redirected = await fetch(resume, {redirect: "manual"});
        expect({status: redirected.status, location: redirected.headers.get("location")}).toEqual({status: 302, location: "/"});
        expect(await waitUntil("打开了浏览器", async () => ((await openedUrls()).includes(resume) ? true : undefined))).toBe(true);

        // 不给子命令等于 start；选项写在前面也行。
        const second = run(["--state-root", root, "--json", "--port", "4999", "--safe-mode"]);
        expect(await second.result).toMatchObject({ok: true, started: false, pid: started.pid, url});
        expect(await second.exit).toBe(0);
        expect(second.stderr()).toContain("忽略 --port");
        expect(second.stderr()).toContain("没有以安全模式启动");
        expect(await waitUntil("又打开了一次", async () => ((await openedUrls()).filter((opened) => opened === resume).length === 2 ? true : undefined))).toBe(true);

        first.signal("SIGHUP");
        expect(await first.exit).toBe(0);
        expect(await queryNeuroBook(root)).toEqual({state: "none"});
    }, 30_000);

    it("--no-open 不打开；SSH 会话里不打开，提示端口转发；Ctrl-C（SIGINT）以 0 退出", async () => {
        for (const [args, env] of [[["--no-open"], {}], [[], {SSH_CONNECTION: "10.0.0.1 22 10.0.0.2 22"}]] as const) {
            const root = nextRoot();
            const before = (await openedUrls()).length;
            const server = run(["start", "--state-root", root, "--port", "0", "--json", ...args], env);
            const started = await server.result;
            expect(started).toMatchObject({ok: true, started: true});
            if ("SSH_CONNECTION" in env) expect(await waitUntil("提示了端口转发", () => (server.stderr().includes("ssh -L") ? true : undefined))).toBe(true);
            server.signal("SIGINT");
            expect(await server.exit).toBe(0);
            expect(server.stderr()).toContain("NeuroBook 已停止。");
            expect((await openedUrls()).length).toBe(before);
        }
    }, 30_000);

    it("没给状态根时用主目录下的平台数据目录", async () => {
        const server = run(["--json", "--no-open", "--port", "0"]);
        const started = await server.result;
        expect(started).toMatchObject({ok: true, stateRoot: join(tmp, "home", ".local", "share", "neuro-book")});
        expect((await stat(started.stateRoot as string)).isDirectory()).toBe(true);
        server.signal("SIGTERM");
        expect(await server.exit).toBe(0);
    }, 30_000);
});

function alive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}

/** 页面引导里的 `runId` 与 `restartedFrom`（server-host.md 重启请求第 4 条）。 */
async function bootstrapIds(url: string): Promise<{readonly runId: string; readonly restartedFrom: string | null}> {
    const body = await (await fetch(new URL(BROWSER_BOOTSTRAP_PATH, url))).json() as {runId: string; restartedFrom: string | null};
    return {runId: body.runId, restartedFrom: body.restartedFrom};
}

/** 等状态根上换了一个就绪的实例（pid 不同于 `previous`），交回它。 */
function nextInstance(root: string, previous: number) {
    return waitUntil("重启后的服务端就绪", async () => {
        const found = await queryNeuroBook(root);
        return found.state === "running" && found.instance.pid !== previous && found.instance.status === "ready" ? found.instance : undefined;
    }, {timeoutMs: 20_000});
}

describe("nbook start：父进程看着服务端（cli.md 输出 14，场景 10）", () => {
    it("立即重启：服务端换了进程、两个端口不变（含 --port 0）、标准输出仍只有一个结果对象、窗口认得这是说好的重启；重启后父进程仍是同一个，对它 SIGINT 以 0 结束", async () => {
        const root = nextRoot();
        const server = run(["start", "--state-root", root, "--port", "0", "--no-open", "--json"]);
        const started = await server.result;
        const url = started.url as string;
        const first = await queryNeuroBook(root);
        if (first.state !== "running") throw new Error("没有实例");
        const before = await bootstrapIds(url);
        expect(before.restartedFrom).toBeNull();

        // 连着重启两次：第二次的端口取自第一次重启后的实例，仍然不变。
        let previous = started.pid as number;
        let previousRun = before.runId;
        for (let round = 1; round <= 2; round += 1) {
            expect(await requestRestart(url)).toEqual({ok: true, value: {}});
            const instance = await nextInstance(root, previous);
            expect({url: instance.url, rpcUrl: instance.rpcUrl}).toEqual({url, rpcUrl: first.instance.rpcUrl});
            expect(alive(previous)).toBe(false);
            const ids = await bootstrapIds(url);
            expect(ids).toEqual({runId: expect.any(String), restartedFrom: previousRun});
            expect(await waitUntil("写了重启提示", () => (server.stderr().split("NeuroBook 已重启").length - 1 === round ? true : undefined))).toBe(true);
            previous = instance.pid;
            previousRun = ids.runId;
        }
        // 结果对象只在第一轮写；77 那几轮没有“已停止”，也没有结果对象。
        expect(server.stdout().trim().split("\n")).toHaveLength(1);
        expect(server.stderr()).not.toContain("已停止");

        server.signal("SIGINT");
        expect(await server.exit).toBe(0);
        expect(server.stderr()).toContain("NeuroBook 已停止。");
        expect(alive(previous)).toBe(false);
        expect(await queryNeuroBook(root)).toEqual({state: "none"});
    }, 90_000);

    it("只给父进程发 SIGINT、SIGTERM、SIGHUP：各以 0 结束，服务端子进程有序停止、不留进程、放下状态根", async () => {
        for (const name of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
            const root = nextRoot();
            const server = run(["start", "--state-root", root, "--port", "0", "--no-open", "--json"]);
            const child = (await server.result).pid as number;
            server.signal(name);
            expect(await server.exit).toBe(0);
            expect(alive(child)).toBe(false);
            expect(server.stderr()).toContain("NeuroBook 已停止。");
            expect(await queryNeuroBook(root)).toEqual({state: "none"});
        }
    }, 60_000);

    it.skipIf(process.platform !== "linux")("服务端子进程还没装好信号处理器时 Ctrl-C（对整个进程组发 SIGINT）：父进程以 0 结束，不留子进程，状态根没有残留", async () => {
        const root = nextRoot();
        const server = run(["start", "--state-root", root, "--port", "0", "--no-open", "--json"], {}, {detached: true});
        // 父进程在拉起第一个子进程之后同一个同步段里装处理器：看到子进程、并且三个停止信号都有处理器，就是“子进程还在启动”的那一段。
        const child = await waitUntil("父进程拉起了服务端子进程", async () => {
            const found = Bun.spawnSync(["pgrep", "-P", String(server.pid)]).stdout.toString().trim();
            const status = await readFile(`/proc/${String(server.pid)}/status`, "utf8").catch(() => "");
            const caught = BigInt(`0x${/^SigCgt:\s*([0-9a-f]+)/mu.exec(status)?.[1] ?? "0"}`);
            const handled = [1, 2, 15].every((signal) => (caught >> BigInt(signal - 1)) & 1n);
            return found !== "" && handled ? Number(found.split("\n")[0]) : undefined;
        });
        // 这时子进程还在 Bun 启动与导入服务端，没走到 startHostServer 装处理器：缺省动作结束它（没有退出码，只有信号）。
        process.kill(-server.pid, "SIGINT");
        expect(await server.exit).toBe(0);
        expect(alive(child)).toBe(false);
        expect(await queryNeuroBook(root)).toEqual({state: "none"});
    }, 60_000);

    it("重启的停止还在排空时发信号：以 0 结束，不再拉起，也没有“已重启”", async () => {
        const root = nextRoot();
        const server = run(["start", "--state-root", root, "--port", "0", "--no-open", "--json"]);
        const started = await server.result;
        const url = started.url as string;
        // 一个停在半路的上传请求占住 HTTP 排空：重启的停止要等它，排空期间实例的状态是 stopping。
        const stalled = new AbortController();
        const body = new ReadableStream<Uint8Array>({start: (controller) => controller.enqueue(new Uint8Array(8))});
        fetch(new URL("/api/nbook.plugins/uploads", url), {method: "POST", body, duplex: "half", signal: stalled.signal} as RequestInit).catch(() => undefined);
        // test-lint-allow fixed-wait: 服务端开始读上传正文没有可观察的信号，只能给请求到达服务端留出时间
        await Bun.sleep(300);
        expect(await requestRestart(url)).toEqual({ok: true, value: {}});
        await waitUntil("服务端在排空", async () => {
            const found = await queryNeuroBook(root);
            return found.state === "running" && found.instance.status === "stopping" ? true : undefined;
        }, {timeoutMs: 20_000});
        server.signal("SIGINT");
        stalled.abort();
        expect(await server.exit).toBe(0);
        expect(alive(started.pid as number)).toBe(false);
        expect(server.stderr()).not.toContain("NeuroBook 已重启");
        expect(await queryNeuroBook(root)).toEqual({state: "none"});
    }, 60_000);

    it("SIGKILL 父进程：服务端子进程读到标准输入结束，有序停止并放下状态根", async () => {
        const root = nextRoot();
        const server = run(["start", "--state-root", root, "--port", "0", "--no-open", "--json"]);
        const child = (await server.result).pid as number;
        server.signal("SIGKILL");
        await server.exit;
        // “已停止”是子进程有序停止的证据：它继承了父进程的标准错误，管道在它退出之前一直开着。
        expect(await waitUntil("子进程有序停止", () => (server.stderr().includes("NeuroBook 已停止。") && !alive(child) ? true : undefined), {timeoutMs: 20_000})).toBe(true);
        expect(await queryNeuroBook(root)).toEqual({state: "none"});
    }, 60_000);

    it("重启时原端口被别的程序占住：新服务端起不来，父进程写原因与日志目录、以 1 结束，不重试", async () => {
        const root = nextRoot();
        const server = run(["start", "--state-root", root, "--port", "0", "--no-open", "--json"]);
        const started = await server.result;
        const port = Number(new URL(started.url as string).port);
        expect(await requestRestart(started.url as string)).toEqual({ok: true, value: {}});
        // 旧服务端一放掉端口就占住它：新进程冷启动要上百毫秒，来得及。
        let holder: ReturnType<typeof Bun.serve> | null = null;
        await waitUntil("占住原端口", () => {
            try {
                holder = Bun.serve({hostname: "127.0.0.1", port, fetch: () => new Response()});
                return true;
            } catch {
                return undefined;
            }
        }, {timeoutMs: 20_000, intervalMs: 5});
        try {
            expect(await server.exit).toBe(1);
        } finally {
            await (holder as ReturnType<typeof Bun.serve> | null)?.stop(true);
        }
        expect(server.stderr()).toContain("NeuroBook 重启没有成功");
        expect(server.stderr()).toContain(join(root, "logs"));
        expect(server.stdout().trim().split("\n")).toHaveLength(1);
        expect(await queryNeuroBook(root)).toEqual({state: "none"});
    }, 60_000);

    it("为重启再拉起的那一轮发现状态根已被别的实例认领：不报告它、不打开浏览器，写原因、以 1 退出，标准输出没有东西", async () => {
        const root = nextRoot();
        const other = await claimNeuroBook({stateRoot: root, kind: "product", report: () => undefined});
        if (!other.ok) throw new Error(other.reason);
        try {
            other.claim.publish({url: "http://127.0.0.1:1/", rpcUrl: "ws://127.0.0.1:2/", extra: {plugins: {safeMode: false, items: []}}});
            const attempt = run(["--state-root", root, "start", "--serve-child", "--restarted", "--port", "0"]);
            expect(await attempt.exit).toBe(1);
            expect(attempt.stderr()).toContain("重启没有接上");
            expect(attempt.stdout()).toBe("");
            expect((await openedUrls())).toEqual([]);
        } finally {
            await other.claim.release();
        }
        // --restarted 只给服务端子进程用。
        const misuse = run(["--json", "start", "--restarted"]);
        expect(await misuse.result).toMatchObject({ok: false, code: "usage"});
        expect(await misuse.exit).toBe(2);
    }, 30_000);

    it("--safe-mode：重启前后都是安全模式，插件管理给 restart-unavailable、服务端不重启", async () => {
        const root = nextRoot();
        const server = run(["start", "--state-root", root, "--port", "0", "--no-open", "--json", "--safe-mode"]);
        const started = await server.result;
        expect(await requestRestart(started.url as string)).toMatchObject({ok: false, code: "restart-unavailable"});
        expect(await queryNeuroBook(root)).toMatchObject({state: "running", instance: {pid: started.pid, plugins: {safeMode: true}}});
        server.signal("SIGTERM");
        expect(await server.exit).toBe(0);
    }, 30_000);

    it("手动直接运行 --serve-child（没有父进程与 IPC 通道）：没人托管，服务端不接受立即重启", async () => {
        const root = nextRoot();
        // 标准输入保持打开：读到结束服务端就有序停止。
        const server = run(["--json", "--state-root", root, "start", "--serve-child", "--port", "0", "--no-open"], {}, {stdin: "pipe"});
        const started = await server.result;
        expect(await requestRestart(started.url as string)).toMatchObject({ok: false, code: "restart-unavailable"});
        server.signal("SIGTERM");
        expect(await server.exit).toBe(0);
    }, 30_000);

    it.skipIf(process.platform !== "linux")("子进程的启动环境是父进程启动时的环境：模型服务读进来的 .env 不在其中（models/service.md 输出 1）", async () => {
        const home = join(tmp, "home-with-env");
        await mkdir(join(home, ".omp", "agent"), {recursive: true});
        await writeFile(join(home, ".omp", "agent", ".env"), "NB_OMP_MERGED_PROBE=from-dotenv\n");
        const server = run(["start", "--state-root", nextRoot(), "--port", "0", "--no-open", "--json"], {HOME: home, NB_PARENT_ENV_PROBE: "from-parent"});
        const child = (await server.result).pid as number;
        // 子进程的初始环境块：它自己的 OMP 之后并入 `process.env` 的变量不会出现在这里，出现的只会是父进程交给它的。
        const environment = (await readFile(`/proc/${String(child)}/environ`, "utf8")).split("\0");
        expect(environment).toContain("NB_PARENT_ENV_PROBE=from-parent");
        expect(environment.some((entry) => entry.startsWith("NB_OMP_MERGED_PROBE="))).toBe(false);
        server.signal("SIGTERM");
        expect(await server.exit).toBe(0);
    }, 30_000);
});

describe("nbook start 遇到已有实例", () => {
    it("还在启动：等它就绪后报告它（started 为 false）", async () => {
        const root = nextRoot();
        const claimed = await claimNeuroBook({stateRoot: root, kind: "product", report: () => undefined});
        if (!claimed.ok) throw new Error(claimed.reason);
        try {
            const waiting = run(["start", "--state-root", root, "--json", "--no-open"]);
            await waitUntil("nbook 看到实例在启动、开始等", () => (waiting.stderr().includes("等它就绪") ? true : undefined));
            claimed.claim.publish({url: "http://127.0.0.1:1/", rpcUrl: "ws://127.0.0.1:2/", extra: {plugins: {safeMode: false, items: []}}});
            expect(await waiting.result).toMatchObject({ok: true, started: false, pid: process.pid, url: "http://127.0.0.1:1/"});
            expect(await waiting.exit).toBe(0);
        } finally {
            await claimed.claim.release();
        }
    }, 30_000);

    it("正在停止：等它停完，自己认领并启动", async () => {
        const root = nextRoot();
        const claimed = await claimNeuroBook({stateRoot: root, kind: "product", report: () => undefined});
        if (!claimed.ok) throw new Error(claimed.reason);
        claimed.claim.stopping();
        const next = run(["start", "--state-root", root, "--json", "--no-open", "--port", "0"]);
        await waitUntil("nbook 看到实例在停止、开始等", () => (next.stderr().includes("等它停完") ? true : undefined));
        await claimed.claim.release();
        expect(await next.result).toMatchObject({ok: true, started: true, supervisorPid: next.pid});
        next.signal("SIGTERM");
        expect(await next.exit).toBe(0);
    }, 30_000);

    it("版本不同：以 1 退出，码 version-mismatch，说明两个版本", async () => {
        const root = nextRoot();
        const claimed = await claimNeuroBook({stateRoot: root, kind: "product", version: "9.9.9", report: () => undefined});
        if (!claimed.ok) throw new Error(claimed.reason);
        try {
            claimed.claim.publish({url: "http://127.0.0.1:1/", rpcUrl: "ws://127.0.0.1:2/", extra: {plugins: {safeMode: false, items: []}}});
            const attempt = run(["--state-root", root, "--json"]);
            expect(await attempt.result).toMatchObject({ok: false, code: "version-mismatch", running: "9.9.9", installed: PRODUCT_VERSION, pid: process.pid});
            expect(await attempt.exit).toBe(1);
        } finally {
            await claimed.claim.release();
        }
    });

    it("开发服务占着：以 1 退出，码 development-instance", async () => {
        const root = nextRoot();
        const claimed = await claimNeuroBook({stateRoot: root, kind: "development", report: () => undefined});
        if (!claimed.ok) throw new Error(claimed.reason);
        try {
            claimed.claim.publish({url: "http://127.0.0.1:1/", rpcUrl: "ws://127.0.0.1:2/", extra: {plugins: {safeMode: false, items: []}}});
            const attempt = run(["--state-root", root, "--json"]);
            expect(await attempt.result).toMatchObject({ok: false, code: "development-instance"});
            expect(await attempt.exit).toBe(1);
        } finally {
            await claimed.claim.release();
        }
    });
});

describe("启动失败", () => {
    it("服务端启动失败（Web 根不存在）：结果对象是 startup-failed，带原因，以 1 退出；文本模式写一行 nbook：说明", async () => {
        const missing = join(tmp, "no-such-web");
        const failed = run(["start", "--state-root", nextRoot(), "--port", "0", "--no-open", "--json"], {NBOOK_WEB_ROOT: missing});
        const result = await failed.result;
        expect(result).toMatchObject({ok: false, code: "startup-failed", causes: [expect.objectContaining({message: expect.stringContaining(missing)})]});
        expect(String(result.message)).toContain(missing);
        expect(await failed.exit).toBe(1);
        const text = run(["start", "--state-root", nextRoot(), "--port", "0", "--no-open"], {NBOOK_WEB_ROOT: missing});
        expect(await text.exit).toBe(1);
        expect(text.stderr()).toContain("nbook：服务端启动失败");
    }, 30_000);

    it("状态迁移没有放行：结果对象是 startup-failed，原因来自 state-migration；读不懂账本以 78、有不认识的迁移以 79 退出", async () => {
        const unknown = JSON.stringify({schema: 1, writtenBy: "99.0.0", migrations: [{id: "9999-from-the-future", state: "applied", version: "99.0.0"}]});
        for (const [ledger, reason, exitCode] of [["{not json", "ledger-unreadable", 78], [unknown, "newer", 79]] as const) {
            const root = nextRoot();
            await mkdir(root, {recursive: true});
            await writeFile(join(root, "state-migrations.json"), ledger);
            const failed = run(["start", "--state-root", root, "--port", "0", "--no-open", "--json"]);
            const result = await failed.result;
            expect(result).toMatchObject({ok: false, code: "startup-failed", causes: [{source: "state-migration", reason}]});
            expect(await failed.exit).toBe(exitCode);
            expect((await queryNeuroBook(root)).state).toBe("none");
        }
    }, 30_000);
});

describe("用法", () => {
    it("拼错的命令、不认识的选项、不合法的端口：以 2 退出，带码 usage；--version 与 --help 以 0 退出", async () => {
        for (const args of [["strat"], ["--bogus"], ["start", "--port", "70000"]]) {
            const attempt = run(["--json", ...args]);
            const result = await attempt.result;
            expect(result).toMatchObject({ok: false, code: "usage"});
            // `--json` 的说明是给开发者的英文诊断（cli.md 输出 1）；文本模式的是中文，见下面的 typo。
            expect(String(result.message)).not.toMatch(/\p{Script=Han}/u);
            expect(await attempt.exit).toBe(2);
        }
        const typo = run(["strat"]);
        expect(await typo.exit).toBe(2);
        expect(typo.stderr()).toContain("不认识的命令 strat");
        // --state-root 给了空串是用法错误，不回落到缺省的真实状态根。
        expect(await json(["plugin", "list", "--state-root", ""])).toMatchObject({exit: 2, result: {ok: false, code: "usage"}});
        // help 子命令与 --help 一样正常结束。
        for (const args of [["help", "start"], ["plugin", "help", "install"]]) expect(Bun.spawnSync(["bun", nbook, ...args], {env: cleanEnv()}).exitCode).toBe(0);
        const version = Bun.spawnSync(["bun", nbook, "--version"], {env: cleanEnv()});
        expect(version.exitCode).toBe(0);
        expect(version.stdout.toString()).toContain(`NeuroBook ${PRODUCT_VERSION}`);
        // 选项与命令两段里，说明列从同一个显示列开始（中文一个字两格宽）。
        for (const args of [["--help"], ["start", "--help"]]) {
            const help = Bun.spawnSync(["bun", nbook, ...args], {env: cleanEnv()});
            expect(help.exitCode).toBe(0);
            expect(help.stdout.toString()).toContain("用法：");
            const starts = help.stdout.toString().split("\n").filter((line) => /^ {2}\S/u.test(line)).map((line) => Bun.stringWidth(/^ {2}\S.*?\s{2,}(?=\S)/u.exec(line)?.[0] ?? ""));
            expect(new Set(starts).size).toBe(1);
        }
    }, 30_000);
});

/** 在临时目录写一个最小的插件文件夹（没有入口，只有清单）。 */
async function pluginSource(name: string, version: string): Promise<string> {
    sequence += 1;
    const directory = join(tmp, "sources", `${name}-${version}-${String(sequence)}`);
    await mkdir(directory, {recursive: true});
    await writeFile(join(directory, "package.json"), JSON.stringify({publisher: "example", name, version, engines: {neurobook: `^${PRODUCT_VERSION}`}, contributes: []}));
    return directory;
}

async function json(args: readonly string[], env: Record<string, string | undefined> = {}, options: RunOptions = {}): Promise<{readonly result: Record<string, unknown>; readonly exit: number | null; readonly stderr: string}> {
    const attempt = run([...args, "--json"], env, options);
    const result = await attempt.result;
    const exit = await attempt.exit;
    return {result, exit, stderr: attempt.stderr()};
}

type Listed = {readonly plugins: ReadonlyArray<{readonly id: string; readonly source: string; readonly state: string; readonly version: string; readonly pending: ReadonlyArray<{readonly kind: string}>}>; readonly running: {readonly pid: number} | null};

function thirdParty(listed: Record<string, unknown>): Listed["plugins"] {
    return (listed as unknown as Listed).plugins.filter((plugin) => plugin.source === "third-party");
}

describe("nbook plugin（真实进程）", () => {
    it("离线：安装后列出（没有运行中的实例，按重启后的样子）；同一版本再装 already-installed；启停与卸载只改目标状态；状态根不存在时 list 不建它", async () => {
        const root = nextRoot();
        const listedEmpty = await json(["plugin", "list", "--state-root", root]);
        expect(listedEmpty.result).toMatchObject({ok: true, running: null});
        expect(thirdParty(listedEmpty.result)).toEqual([]);
        expect(await stat(root).then(() => "exists", () => "missing")).toBe("missing");

        const source = await pluginSource("hello", PRODUCT_VERSION);
        const installed = await json(["plugin", "install", source, "--state-root", root]);
        expect(installed.result).toMatchObject({ok: true, restartRequired: true, stateRoot: root, preview: {id: "example.hello", relation: "install"}, plugin: {id: "example.hello", state: "enabled"}});
        expect(installed.stderr).toContain("插件完全受信任");
        expect(thirdParty((await json(["plugin", "list", "--state-root", root])).result)).toEqual([expect.objectContaining({id: "example.hello", state: "enabled", pending: []})]);
        expect(await json(["plugin", "install", source, "--state-root", root])).toMatchObject({exit: 1, result: {ok: false, code: "already-installed"}});
        // 没有登记表的状态根上，命令行直接写本版本的格式（v2）与来源：之后迁移 0002 是空操作。
        expect(JSON.parse(await readFile(join(root, "plugins", "plugins.json"), "utf8"))).toMatchObject({schema: "nbook.plugins/v2", plugins: {"example.hello": {origin: {kind: "local", path: source, file: false}, pinned: false, extra: null}}});

        expect(await json(["plugin", "disable", "example.hello", "--state-root", root])).toMatchObject({exit: 0, result: {ok: true, plugin: {state: "disabled"}}});
        expect(await json(["plugin", "enable", "nbook.http", "--state-root", root])).toMatchObject({exit: 1, result: {ok: false, code: "builtin-fixed"}});
        expect(await json(["plugin", "uninstall", "example.missing", "--state-root", root])).toMatchObject({exit: 1, result: {ok: false, code: "not-installed"}});
        expect(await json(["plugin", "uninstall", "example.hello", "--state-root", root])).toMatchObject({exit: 0, result: {ok: true, plugin: {state: "uninstalling"}}});
        expect(await readFile(join(root, "logs", "cli.jsonl"), "utf8")).toContain("plugins.uninstall.pending");
    }, 30_000);

    it("从 .nbook.zip 安装：来源记为插件包（带路径）；同版本换来源，内容相同只改来源，内容不同仍 already-installed；坏包整包拒绝", async () => {
        const root = nextRoot();
        const manifest = (version: string, description = "") => JSON.stringify({publisher: "example", name: "packed", version, engines: {neurobook: `^${PRODUCT_VERSION}`}, contributes: [], ...(description === "" ? {} : {description})});
        const packageAt = async (name: string, files: Record<string, string>): Promise<string> => {
            sequence += 1;
            const file = join(tmp, "sources", `${String(sequence)}-${name}.nbook.zip`);
            await mkdir(join(tmp, "sources"), {recursive: true});
            await writeFile(file, zipSync(Object.fromEntries(Object.entries(files).map(([path, text]) => [path, new TextEncoder().encode(text)]))));
            return file;
        };
        const file = await packageAt("packed-1.0.0", {"package.json": manifest("1.0.0")});
        const installed = await json(["plugin", "install", file, "--state-root", root]);
        expect(installed.result).toMatchObject({ok: true, origin: {kind: "local", path: file, file: true}, preview: {id: "example.packed", relation: "install", publisher: "example", origin: {kind: "local", file: true}}, plugin: {id: "example.packed"}});
        expect(JSON.parse(await readFile(join(root, "plugins", "plugins.json"), "utf8"))).toMatchObject({plugins: {"example.packed": {origin: {kind: "local", path: file, file: true}, pinned: false}}});
        // 解出来的临时目录用完就删：命令行的下载与解包不留在系统临时目录里。
        expect((await readdir(tmpdir())).filter((name) => name.startsWith("nbook-plugin-") && name.includes(String(process.pid)))).toEqual([]);

        // 同一个包再装：来源相同，仍是 already-installed。
        expect(await json(["plugin", "install", file, "--state-root", root])).toMatchObject({exit: 1, result: {ok: false, code: "already-installed"}});
        // 同版本、同内容的文件夹：只改来源记录。
        const folder = join(tmp, "sources", `same-content-${String(sequence)}`);
        await mkdir(folder, {recursive: true});
        await writeFile(join(folder, "package.json"), manifest("1.0.0"));
        expect(await json(["plugin", "install", folder, "--state-root", root])).toMatchObject({exit: 0, result: {ok: true, preview: {relation: "same-content"}, origin: {kind: "local", path: await realpath(folder), file: false}}});
        expect(JSON.parse(await readFile(join(root, "plugins", "plugins.json"), "utf8"))).toMatchObject({plugins: {"example.packed": {version: "1.0.0", pendingVersion: null, origin: {kind: "local", file: false}}}});
        // 同版本、内容不同的包：仍拒绝。
        const different = await packageAt("packed-1.0.0-other", {"package.json": manifest("1.0.0", "不同的内容")});
        expect(await json(["plugin", "install", different, "--state-root", root])).toMatchObject({exit: 1, result: {ok: false, code: "already-installed"}});

        // 坏包：不是 zip、路径越界；整包拒绝，登记表不变。
        const before = await readFile(join(root, "plugins", "plugins.json"), "utf8");
        sequence += 1;
        const garbage = join(tmp, "sources", `${String(sequence)}-garbage.nbook.zip`);
        await writeFile(garbage, "not a zip at all");
        expect(await json(["plugin", "install", garbage, "--state-root", root])).toMatchObject({exit: 1, result: {ok: false, code: "package-invalid"}});
        const escaping = await packageAt("escape", {"package.json": manifest("9.0.0"), "../escape.txt": "x"});
        const rejected = await json(["plugin", "install", escaping, "--state-root", root]);
        expect(rejected).toMatchObject({exit: 1, result: {ok: false, code: "package-invalid"}});
        expect(String(rejected.result.message)).toContain("..");
        expect(await readFile(join(root, "plugins", "plugins.json"), "utf8")).toBe(before);
    }, 30_000);

    it("登记表还是 v1（迁移 0002 还没在服务端启动时跑过）：每个子命令以 1 退出、码 state-not-migrated，不读不写登记表；迁移之后照常可用", async () => {
        const root = nextRoot();
        await cp(join(FIXTURES, "plugin-registry-v1", "plugins"), join(root, "plugins"), {recursive: true});
        const before = await readFile(join(root, "plugins", "plugins.json"), "utf8");
        for (const args of [["list"], ["install", await pluginSource("late", "1.0.0")], ["enable", "example.off"], ["disable", "example.hello"], ["uninstall", "example.hello"], ["outdated"], ["update", "example.hello"], ["pin", "example.hello"], ["unpin", "example.hello"]]) {
            const attempt = await json(["plugin", ...args, "--state-root", root]);
            expect({args, exit: attempt.exit, result: attempt.result}).toMatchObject({args, exit: 1, result: {ok: false, code: "state-not-migrated"}});
            expect(String(attempt.result.message)).toContain("nbook start");
        }
        expect(await readFile(join(root, "plugins", "plugins.json"), "utf8")).toBe(before);
        await expect(stat(join(root, "logs", "cli.jsonl"))).rejects.toThrow();

        expect(await migrateStateRoot({stateRoot: root, version: PRODUCT_VERSION, report: () => undefined})).toMatchObject({ok: true});
        const listed = await json(["plugin", "list", "--state-root", root]);
        expect(listed).toMatchObject({exit: 0, result: {ok: true}});
        expect(thirdParty(listed.result).map((plugin) => plugin.id).sort()).toEqual(["example.gone", "example.hello", "example.off", "example.pend"]);
        expect(await json(["plugin", "install", await pluginSource("late", "1.0.0"), "--state-root", root])).toMatchObject({exit: 0, result: {ok: true}});
    }, 30_000);

    it("迁移 0002 已记为完成、登记表仍是 v1（它认不出那份形状，只记了留下的数据）：码 registry-failed，不再提示先启动一次", async () => {
        const root = nextRoot();
        await cp(join(FIXTURES, "plugin-registry-v1", "plugins"), join(root, "plugins"), {recursive: true});
        await writeFile(join(root, "state-migrations.json"), JSON.stringify({schema: 1, writtenBy: PRODUCT_VERSION, migrations: [{id: "0002-plugin-registry-origin", state: "applied", version: PRODUCT_VERSION, at: "2026-12-08T00:00:00.000Z"}]}));
        const attempt = await json(["plugin", "list", "--state-root", root]);
        expect(attempt).toMatchObject({exit: 1, result: {ok: false, code: "registry-failed"}});
        expect(String(attempt.result.message)).not.toContain("nbook start");
    }, 30_000);

    it("状态根已被更新的版本整理过：登记表不是本版本的格式时，沿用 start 的码与说明（startup-failed、causes 里 newer），不是 state-not-migrated", async () => {
        const root = nextRoot();
        await cp(join(FIXTURES, "plugin-registry-v1", "plugins"), join(root, "plugins"), {recursive: true});
        await writeFile(join(root, "state-migrations.json"), JSON.stringify({schema: 1, writtenBy: "99.0.0", migrations: [{id: "9999-from-the-future", state: "applied", version: "99.0.0", at: "2099-01-01T00:00:00.000Z"}]}));
        const attempt = await json(["plugin", "list", "--state-root", root]);
        expect(attempt).toMatchObject({exit: 1, result: {ok: false, code: "startup-failed", causes: [{source: "state-migration", reason: "newer"}]}});
        expect(String(attempt.result.message)).toContain("99.0.0");
        // 登记表是本版本的格式时账本再新也不拦：命令行只管登记表。
        const fine = nextRoot();
        await mkdir(fine, {recursive: true});
        await writeFile(join(fine, "state-migrations.json"), JSON.stringify({schema: 1, writtenBy: "99.0.0", migrations: [{id: "9999-from-the-future", state: "applied", version: "99.0.0", at: "2099-01-01T00:00:00.000Z"}]}));
        expect(await json(["plugin", "list", "--state-root", fine])).toMatchObject({exit: 0, result: {ok: true}});
    }, 30_000);

    it("安装预览的“带有”一行：有 bot 预设就写个数，紧接 Profile 之后；没有预设的插件不出现这一项", async () => {
        const root = nextRoot();
        expect((await json(["plugin", "install", await pluginSource("persona", "2.0.0"), "--state-root", root])).result).toMatchObject({ok: true});
        expect((await json(["plugin", "install", await pluginSource("plain", "2.0.0"), "--state-root", root])).result).toMatchObject({ok: true});
        // 降级要确认，文本模式的失败说明就是预览文字。
        const older = await pluginSource("persona", "1.0.0");
        const presets = [1, 2].map((n) => ({capability: "bots.presets", id: `example.persona${String(n)}`, declaration: {name: "小禾", persona: "persona.md", avatar: "avatar.png"}}));
        await writeFile(join(older, "package.json"), JSON.stringify({publisher: "example", name: "persona", version: "1.0.0", engines: {neurobook: `^${PRODUCT_VERSION}`}, contributes: [{capability: "agent.profiles", id: "example.prof", declaration: {}}, ...presets]}));
        const withPresets = await runText(["plugin", "install", older, "--state-root", root]);
        expect(withPresets.exit).toBe(2);
        expect(withPresets.stderr).toContain("带有：1 个 Profile、2 个 bot 预设");
        const plain = await runText(["plugin", "install", await pluginSource("plain", "1.0.0"), "--state-root", root]);
        expect(plain.stderr).toContain("带有：没有贡献");
    }, 30_000);

    it("降级要 --yes：没有时以 2 退出、码 confirmation-required，不动登记表；加上之后装成", async () => {
        const root = nextRoot();
        expect((await json(["plugin", "install", await pluginSource("down", "2.0.0"), "--state-root", root])).result).toMatchObject({ok: true});
        const older = await pluginSource("down", "1.0.0");
        expect(await json(["plugin", "install", older, "--state-root", root])).toMatchObject({exit: 2, result: {ok: false, code: "confirmation-required", preview: {relation: "downgrade", installed: "2.0.0"}}});
        expect(thirdParty((await json(["plugin", "list", "--state-root", root])).result)).toEqual([expect.objectContaining({id: "example.down", version: "2.0.0"})]);
        expect(await json(["plugin", "install", older, "--state-root", root, "--yes"])).toMatchObject({exit: 0, result: {ok: true, preview: {relation: "downgrade"}}});
    }, 30_000);

    it("服务端运行时安装：列表带运行中的实例与“重启后安装”；重启服务之后服务端登记了它", async () => {
        const root = nextRoot();
        const first = run(["start", "--state-root", root, "--port", "0", "--no-open", "--json"]);
        const firstStarted = await first.result;
        expect(firstStarted).toMatchObject({ok: true, started: true});
        expect((await json(["plugin", "install", await pluginSource("live", PRODUCT_VERSION), "--state-root", root])).result).toMatchObject({ok: true});
        const listed = (await json(["plugin", "list", "--state-root", root])).result;
        expect(listed).toMatchObject({running: {pid: firstStarted.pid}});
        expect(thirdParty(listed)).toEqual([expect.objectContaining({id: "example.live", pending: [{kind: "install"}]})]);

        first.signal("SIGTERM");
        expect(await first.exit).toBe(0);
        const second = run(["start", "--state-root", root, "--port", "0", "--no-open", "--json"]);
        expect(await second.result).toMatchObject({ok: true, started: true});
        const instance = await queryNeuroBook(root);
        expect(instance).toMatchObject({state: "running", instance: {plugins: {items: [{id: "example.live", state: "enabled", notLoaded: null}]}}});
        expect(thirdParty((await json(["plugin", "list", "--state-root", root])).result)).toEqual([expect.objectContaining({id: "example.live", pending: []})]);
        second.signal("SIGTERM");
        expect(await second.exit).toBe(0);
    }, 60_000);

    it("--safe-mode：本次启动不加载第三方插件，实例应答与列表都标出安全模式", async () => {
        const root = nextRoot();
        expect((await json(["plugin", "install", await pluginSource("safe", PRODUCT_VERSION), "--state-root", root])).result).toMatchObject({ok: true});
        const server = run(["start", "--state-root", root, "--port", "0", "--no-open", "--json", "--safe-mode"]);
        expect(await server.result).toMatchObject({ok: true, started: true});
        expect(await queryNeuroBook(root)).toMatchObject({state: "running", instance: {plugins: {safeMode: true, items: [{id: "example.safe", notLoaded: {code: "safe-mode"}}]}}});
        expect((await json(["plugin", "list", "--state-root", root])).result).toMatchObject({safeMode: true});
        server.signal("SIGTERM");
        expect(await server.exit).toBe(0);
    }, 30_000);

    it("清单无效：码 manifest-invalid，结果对象带逐条问题，说明里每条只出现一次", async () => {
        sequence += 1;
        const broken = join(tmp, "sources", `broken-${String(sequence)}`);
        await mkdir(broken, {recursive: true});
        await writeFile(join(broken, "package.json"), JSON.stringify({publisher: "example", name: "broken"}));
        const attempt = await json(["plugin", "install", broken, "--state-root", nextRoot()]);
        expect(attempt).toMatchObject({exit: 1, result: {ok: false, code: "manifest-invalid"}});
        const problems = attempt.result.problems as string[];
        expect(problems.length).toBeGreaterThan(0);
        const readable = await runText(["plugin", "install", broken, "--state-root", nextRoot()]);
        for (const problem of problems) expect(readable.stderr.split(problem).length - 1).toBe(1);
    }, 30_000);

    it("用法与提示：plugin 不跟子命令以 2 退出；路径不是插件目录时提示确认路径与 nbooke build", async () => {
        const bare = run(["plugin"]);
        expect(await bare.exit).toBe(2);
        const missing = await json(["plugin", "install", join(tmp, "no-such-plugin"), "--state-root", nextRoot()]);
        // 写成绝对路径又不存在：来源写法就认定是路径、直接报找不到（plugin-sources 输入里的来源写法）。
        expect(missing).toMatchObject({exit: 1, result: {ok: false, code: "source-invalid"}});
        expect(String(missing.result.message)).toContain("nbooke build");
    }, 30_000);
});

/** 登记一项工作的第三方插件的源目录（`nbook plugin install` 的参数）。 */
async function workPluginSource(name: string, text: string): Promise<string> {
    sequence += 1;
    return writeWorkPlugin(join(tmp, "sources", `${name}-work-${String(sequence)}`), name, text);
}

describe("nbook restart（真实进程，cli.md 输出 15，场景 11）", () => {
    it("没有实例：码 no-instance、以 1 退出，不建状态根", async () => {
        const root = nextRoot();
        expect(await json(["restart", "--state-root", root])).toMatchObject({exit: 1, result: {ok: false, code: "no-instance"}});
        expect(await stat(root).then(() => "exists", () => "missing")).toBe("missing");
    }, 30_000);

    it("没有在跑的工作：pid 换了、previousPid 是原来的、两个端口不变；文本模式写新地址", async () => {
        const root = nextRoot();
        const server = run(["start", "--state-root", root, "--port", "0", "--no-open", "--json"]);
        const started = await server.result;
        const first = await queryNeuroBook(root);
        if (first.state !== "running") throw new Error("没有实例");

        const restarted = await json(["restart", "--state-root", root]);
        expect(restarted.exit).toBe(0);
        expect(restarted.result).toMatchObject({ok: true, previousPid: started.pid, url: started.url});
        expect(restarted.result.pid).not.toBe(started.pid);
        const second = await queryNeuroBook(root);
        expect(second).toMatchObject({state: "running", instance: {pid: restarted.result.pid, status: "ready", url: first.instance.url, rpcUrl: first.instance.rpcUrl}});
        expect(alive(started.pid as number)).toBe(false);

        const text = await runText(["restart", "--state-root", root]);
        expect(text).toMatchObject({exit: 0, stdout: `NeuroBook 已重启：${started.url as string}\n`});

        server.signal("SIGINT");
        expect(await server.exit).toBe(0);
    }, 90_000);

    it("有工作在跑：不带 --yes 以 2 退出、码 confirmation-required、列出工作，实例不动；带 --yes 照样重启", async () => {
        const root = nextRoot();
        expect((await json(["plugin", "install", await workPluginSource("busy", "整理第三章"), "--state-root", root])).result).toMatchObject({ok: true});
        const server = run(["start", "--state-root", root, "--port", "0", "--no-open", "--json"]);
        const started = await server.result;
        // 第三方插件的入口在后台激活，服务端就绪时它可能还没登记：等工作出现。
        const work = await waitUntil("插件登记了工作", async () => {
            const report = await (await fetch(new URL("/api/runtime/work", started.url as string))).json() as {items: unknown[]; failed: unknown[]};
            return report.items.length > 0 ? report : undefined;
        });
        expect(work).toEqual({items: [{plugin: "example.busy", project: null, text: "整理第三章"}], failed: []});

        const refused = await json(["restart", "--state-root", root]);
        expect(refused).toMatchObject({exit: 2, result: {ok: false, code: "confirmation-required", work: {items: [{plugin: "example.busy", project: null, text: "整理第三章"}], failed: []}}});
        expect(await queryNeuroBook(root)).toMatchObject({state: "running", instance: {pid: started.pid, status: "ready"}});
        // 文本模式把工作列出来，让人看得见要打断什么。
        const readable = await runText(["restart", "--state-root", root]);
        expect(readable.exit).toBe(2);
        expect(readable.stderr).toContain("整理第三章");
        expect(readable.stderr).toContain("--yes");

        const forced = await json(["restart", "--state-root", root, "--yes"]);
        expect(forced).toMatchObject({exit: 0, result: {ok: true, previousPid: started.pid, url: started.url}});
        expect(forced.result.pid).not.toBe(started.pid);
        expect(alive(started.pid as number)).toBe(false);

        server.signal("SIGINT");
        expect(await server.exit).toBe(0);
    }, 90_000);

    it("实例正在停止：码 instance-busy、以 1 退出，不发重启请求", async () => {
        const root = nextRoot();
        const claimed = await claimNeuroBook({stateRoot: root, kind: "product", report: () => undefined});
        if (!claimed.ok) throw new Error(claimed.reason);
        try {
            claimed.claim.publish({url: "http://127.0.0.1:1/", rpcUrl: "ws://127.0.0.1:2/", extra: {plugins: {safeMode: false, items: []}}});
            claimed.claim.stopping();
            expect(await json(["restart", "--state-root", root])).toMatchObject({exit: 1, result: {ok: false, code: "instance-busy", pid: process.pid}});
        } finally {
            await claimed.claim.release();
        }
    }, 30_000);

    it("开发实例（没有页面地址）：不取在跑的工作就直接请求重启；认领之后还没装配好时应答 not-ready，命令报 restart-unavailable", async () => {
        const root = nextRoot();
        const claimed = await claimNeuroBook({stateRoot: root, kind: "development", report: () => undefined});
        if (!claimed.ok) throw new Error(claimed.reason);
        try {
            claimed.claim.publish({url: null, rpcUrl: "ws://127.0.0.1:2/", extra: {plugins: {safeMode: false, items: []}}});
            // `url` 为 null 时若还去取工作，会报 instance-unresponsive；走到 not-ready 说明请求确实发给了实例。
            expect(await json(["restart", "--state-root", root])).toMatchObject({exit: 1, result: {ok: false, code: "restart-unavailable", reason: "not-ready"}});
        } finally {
            await claimed.claim.release();
        }
    }, 30_000);

    it("--safe-mode 起的实例：restart-unavailable、原因 safe-mode，实例照常；手动直接运行的服务端：原因 not-supervised", async () => {
        const root = nextRoot();
        const safe = run(["start", "--state-root", root, "--port", "0", "--no-open", "--json", "--safe-mode"]);
        const started = await safe.result;
        expect(await json(["restart", "--state-root", root])).toMatchObject({exit: 1, result: {ok: false, code: "restart-unavailable", reason: "safe-mode"}});
        expect(await queryNeuroBook(root)).toMatchObject({state: "running", instance: {pid: started.pid, status: "ready"}});
        safe.signal("SIGTERM");
        expect(await safe.exit).toBe(0);

        const manualRoot = nextRoot();
        const manual = run(["--json", "--state-root", manualRoot, "start", "--serve-child", "--port", "0", "--no-open"], {}, {stdin: "pipe"});
        const manualStarted = await manual.result;
        expect(await json(["restart", "--state-root", manualRoot])).toMatchObject({exit: 1, result: {ok: false, code: "restart-unavailable", reason: "not-supervised"}});
        expect(await queryNeuroBook(manualRoot)).toMatchObject({state: "running", instance: {pid: manualStarted.pid, status: "ready"}});
        manual.signal("SIGTERM");
        expect(await manual.exit).toBe(0);
    }, 90_000);
});

describe("nbook stop 与 nbook start --watch-stdin（真实进程）", () => {
    it("没有实例：nbook stop 码 no-instance、以 1 退出，不建状态根", async () => {
        const root = nextRoot();
        expect(await json(["stop", "--state-root", root])).toMatchObject({exit: 1, result: {ok: false, code: "no-instance", stateRoot: root}});
        expect(await stat(root).then(() => "exists", () => "missing")).toBe("missing");
    }, 30_000);

    it("空闲实例：nbook stop 有序停止服务端并让 nbook start 父进程以 0 干净退出，释放状态根与实例发现登记", async () => {
        const root = nextRoot();
        const server = run(["start", "--state-root", root, "--port", "0", "--no-open", "--json"]);
        const started = await server.result;
        const childPid = started.pid as number;

        const stopped = await json(["stop", "--state-root", root]);
        expect(stopped).toMatchObject({exit: 0, result: {ok: true, stopped: true, pid: childPid, stateRoot: root}});
        expect(await server.exit).toBe(0);
        expect(alive(childPid)).toBe(false);
        expect(await queryNeuroBook(root)).toEqual({state: "none"});
    }, 60_000);

    it("有工作在跑：nbook stop 不带 --yes 以 2 退出、码 confirmation-required 并列出工作，实例继续运行；加 --yes 有序停止", async () => {
        const root = nextRoot();
        expect((await json(["plugin", "install", await workPluginSource("stop-busy", "生成第五卷大纲"), "--state-root", root])).result).toMatchObject({ok: true});
        const server = run(["start", "--state-root", root, "--port", "0", "--no-open", "--json"]);
        const started = await server.result;
        await waitUntil("插件登记了工作", async () => {
            const report = await (await fetch(new URL("/api/runtime/work", started.url as string))).json() as {items: unknown[]};
            return report.items.length > 0 ? report : undefined;
        });

        const refused = await json(["stop", "--state-root", root]);
        expect(refused).toMatchObject({
            exit: 2,
            result: {
                ok: false,
                code: "confirmation-required",
                work: {items: [{plugin: "example.stop-busy", project: null, text: "生成第五卷大纲"}], failed: []},
            },
        });
        expect(await queryNeuroBook(root)).toMatchObject({state: "running", instance: {pid: started.pid, status: "ready"}});

        const readable = await runText(["stop", "--state-root", root]);
        expect(readable.exit).toBe(2);
        expect(readable.stderr).toContain("生成第五卷大纲");
        expect(readable.stderr).toContain("--yes");

        const forced = await json(["stop", "--state-root", root, "--yes"]);
        expect(forced).toMatchObject({exit: 0, result: {ok: true, stopped: true, pid: started.pid, stateRoot: root}});
        expect(await server.exit).toBe(0);
        expect(await queryNeuroBook(root)).toEqual({state: "none"});
    }, 90_000);

    it("nbook start --watch-stdin：父进程的标准输入关闭后自动向服务端子进程请求有序停止，父子进程均以 0 退出并释放状态根", async () => {
        const root = nextRoot();
        const server = run(["start", "--state-root", root, "--port", "0", "--no-open", "--watch-stdin", "--json"], {}, {stdin: "pipe"});
        const started = await server.result;
        const childPid = started.pid as number;
        expect(await queryNeuroBook(root)).toMatchObject({state: "running", instance: {pid: childPid, runForm: "cli", supervisorPid: server.pid}});

        server.closeStdin();
        expect(await server.exit).toBe(0);
        expect(await waitUntil("服务端进程已退出", () => (!alive(childPid) ? true : undefined))).toBe(true);
        expect(await queryNeuroBook(root)).toEqual({state: "none"});
    }, 60_000);

    it("重要 #5 回归：重启排空期间执行 nbook stop 会取消监督重拉并彻底停服；starting 等待期间换代拒绝 instance-changed 且绝不带 --yes 误停新实例", async () => {
        // (5a) 受监督实例已进入 restart 排空（status === stopping）：nbook stop 仍送出 stop 覆盖重启意图，父子进程均以 0 退出且不再拉起新一代
        const root = nextRoot();
        const enteredStop = Promise.withResolvers<void>();
        const releaseStop = Promise.withResolvers<void>();
        const gateServer = Bun.serve({
            hostname: "127.0.0.1",
            port: 0,
            fetch: async () => {
                enteredStop.resolve();
                await releaseStop.promise;
                return new Response("ok");
            },
        });
        try {
            const slowDir = join(tmp, `plugin-slow-stop-${String(++sequence)}`);
            await mkdir(slowDir, {recursive: true});
            await writeFile(
                join(slowDir, "package.json"),
                JSON.stringify({
                    publisher: "example",
                    name: "slow-drain",
                    version: PRODUCT_VERSION,
                    engines: {neurobook: `^${PRODUCT_VERSION}`},
                    entries: {server: {location: "server", main: "server.js", activationEvents: ["onStartup"]}},
                }),
            );
            await writeFile(
                join(slowDir, "server.js"),
                `export function activate(context) {
    context.onStop(async () => {
        await fetch(${JSON.stringify(`http://127.0.0.1:${String(gateServer.port)}/gate`)});
    });
    return {};
}
`,
            );
            expect((await json(["plugin", "install", slowDir, "--state-root", root])).result).toMatchObject({ok: true});

            const server = run(["start", "--state-root", root, "--port", "0", "--no-open", "--json"]);
            const started = await server.result;
            const firstPid = started.pid as number;

            expect(await requestRestart(started.url as string)).toEqual({ok: true, value: {}});
            await enteredStop.promise;
            await waitUntil("认领状态已转为 stopping", async () => {
                const q = await queryNeuroBook(root);
                return q.state === "running" && q.instance.status === "stopping" ? true : undefined;
            }, {timeoutMs: 20_000});

            const stoppingCmd = run(["stop", "--state-root", root, "--json"]);
            await waitUntil("nbook stop 已对排空中的实例传达停止意图", () =>
                stoppingCmd.stderr().includes("正在停止") ? true : undefined,
            );
            releaseStop.resolve();

            expect(await stoppingCmd.result).toMatchObject({ok: true, stopped: true, pid: firstPid});
            expect(await stoppingCmd.exit).toBe(0);
            expect(await server.exit).toBe(0);
            expect(alive(firstPid)).toBe(false);
            expect(server.stderr()).not.toContain("NeuroBook 已重启");
            expect(await queryNeuroBook(root)).toEqual({state: "none"});
        } finally {
            releaseStop.resolve();
            await gateServer.stop(true);
        }

        // (5b) 独立子进程 A 停在 starting 期间退出并被另一代 B 替换：nbook stop --yes 以 instance-changed 失败退出，绝不将 --yes 发给新一代 B
        const swapRoot = nextRoot();
        const scriptedEntry = join(import.meta.dir, "..", "desktop", "testing", "scripted-server.ts");
        const childA = Bun.spawn(["bun", scriptedEntry], {
            env: cleanEnv({NBOOK_STATE_ROOT: swapRoot, NBOOK_TEST_TARGET_HOLD: "1"}),
            stdin: "pipe",
            stdout: "ignore",
            stderr: "ignore",
        });
        spawned.add(childA);
        await waitUntil("子进程 A 已认领状态根且停在 starting", async () => {
            const q = await queryNeuroBook(swapRoot);
            return q.state === "running" && q.instance.pid === childA.pid && q.instance.status === "starting" ? true : undefined;
        });

        const stopSwap = run(["stop", "--state-root", swapRoot, "--yes", "--json"]);
        await waitUntil("nbook stop 正在等待第一代启动完成", () =>
            stopSwap.stderr().includes("正在启动") ? true : undefined,
        );

        await writeFile(join(swapRoot, "exit-1"), "0");
        await childA.exited;
        const genB = await claimNeuroBook({stateRoot: swapRoot, kind: "product", report: () => undefined});
        if (!genB.ok) throw new Error(genB.reason);
        let bStopped = false;
        try {
            genB.claim.publish({
                url: "http://127.0.0.1:4717/",
                rpcUrl: "ws://127.0.0.1:4718/rpc",
                extra: {plugins: {safeMode: false, items: []}, runId: "swap-gen-b", runForm: "cli"},
            });
            bindStopRequest(genB.claim, () => {
                bStopped = true;
                setImmediate(() => void genB.claim.release());
                return {ok: true, pid: process.pid, runId: "swap-gen-b"};
            });

            const outcome = await stopSwap.result;
            // 若轮询碰巧落在 A 释放与 B 认领之间的毫秒空窗，stop 按原目标已退出以 0 结束；若观察到 B 则以 instance-changed（退出 1）结束。两种顺序都绝不能停止 B！
            expect(bStopped).toBe(false);
            if (outcome.ok === true) {
                expect(outcome).toMatchObject({ok: true, stopped: true, pid: childA.pid});
                expect(await stopSwap.exit).toBe(0);
            } else {
                expect(outcome).toMatchObject({ok: false, code: "instance-changed", previousPid: childA.pid});
                expect(await stopSwap.exit).toBe(1);
            }
            expect(await queryNeuroBook(swapRoot)).toMatchObject({state: "running", instance: {runId: "swap-gen-b", status: "ready"}});
        } finally {
            await genB.claim.release();
        }
    }, 90_000);
});

describe("nbook status（真实进程）", () => {
    it("没有实例：running 为 false、以 0 退出，不建状态根；文本模式说明怎么启动", async () => {
        const root = nextRoot();
        expect(await json(["status", "--state-root", root])).toMatchObject({exit: 0, result: {ok: true, running: false, stateRoot: root}});
        expect(await stat(root).then(() => "exists", () => "missing")).toBe("missing");
        const text = await runText(["status", "--state-root", root]);
        expect(text.exit).toBe(0);
        expect(text.stdout).toContain("nbook start");
    }, 30_000);

    it("实例在运行：报告 pid、版本、种类、状态与两个地址，不写警告", async () => {
        const root = nextRoot();
        const server = run(["start", "--state-root", root, "--port", "0", "--no-open", "--json"]);
        const started = await server.result;
        const reported = await json(["status", "--state-root", root]);
        expect(reported).toMatchObject({exit: 0, result: {ok: true, running: true, instance: {pid: started.pid, version: PRODUCT_VERSION, kind: "product", status: "ready", url: started.url}}});
        expect(typeof (reported.result.instance as {rpcUrl: unknown}).rpcUrl).toBe("string");
        expect(reported.result).not.toHaveProperty("warnings");
        expect(reported.stderr).toBe("");
        const text = await runText(["status", "--state-root", root]);
        expect(text).toMatchObject({exit: 0});
        expect(text.stdout).toContain(started.url as string);
        server.signal("SIGINT");
        expect(await server.exit).toBe(0);
    }, 60_000);

    it("版本与实例不同：仍以 0 退出，标准错误警告，结果对象带 warnings", async () => {
        const root = nextRoot();
        const claimed = await claimNeuroBook({stateRoot: root, kind: "product", version: "9.9.9", report: () => undefined});
        if (!claimed.ok) throw new Error(claimed.reason);
        try {
            claimed.claim.publish({url: "http://127.0.0.1:1/", rpcUrl: "ws://127.0.0.1:2/", extra: {plugins: {safeMode: false, items: []}}});
            const reported = await json(["status", "--state-root", root]);
            expect(reported).toMatchObject({exit: 0, result: {ok: true, running: true, instance: {version: "9.9.9"}, warnings: [{code: "version-differs", running: "9.9.9", installed: PRODUCT_VERSION}]}});
            expect(reported.stderr).toContain("9.9.9");
        } finally {
            await claimed.claim.release();
        }
    }, 30_000);

    it("正在停止、开发服务的实例照常报告它们的状态与种类（不当作失败）", async () => {
        const root = nextRoot();
        const claimed = await claimNeuroBook({stateRoot: root, kind: "development", report: () => undefined});
        if (!claimed.ok) throw new Error(claimed.reason);
        try {
            claimed.claim.publish({url: null, rpcUrl: "ws://127.0.0.1:2/", extra: {plugins: {safeMode: false, items: []}}});
            expect(await json(["status", "--state-root", root])).toMatchObject({exit: 0, result: {ok: true, running: true, instance: {kind: "development", status: "ready", url: null}}});
            claimed.claim.stopping();
            expect(await json(["status", "--state-root", root])).toMatchObject({exit: 0, result: {running: true, instance: {status: "stopping"}}});
        } finally {
            await claimed.claim.release();
        }
    }, 30_000);
});

describe("nbook project（真实进程，cli.md 输出 23）", () => {
    /** 起一个真实的服务端，交回状态根与停止它的办法；`cwd` 是命令行的工作目录（相对路径按它解析）。 */
    async function instance() {
        const root = nextRoot();
        await mkdir(root, {recursive: true});
        // 这里看的是命令行，写入不出审批卡；审批见下面“等批准时停止”与 plugins/agent/external-approvals.test.ts。
        await writeFile(join(root, "settings.json"), JSON.stringify({"nbook.agent/externalApprovalMode": "allow-writes"}));
        const server = run(["start", "--state-root", root, "--port", "0", "--no-open", "--json"]);
        await server.result;
        return {
            root,
            async stop() {
                server.signal("SIGINT");
                expect(await server.exit).toBe(0);
            },
        };
    }

    const projectJson = (root: string, args: readonly string[], cwd?: string) => json(["project", ...args, "--state-root", root], {}, cwd === undefined ? {} : {cwd});
    const detailsOf = (result: Record<string, unknown>) => result.details as Record<string, unknown>;

    it("等批准时停止服务端：命令行先提示在等用户批准，停止后当场得到失败；服务端正常退出，不等满排空的上限", async () => {
        const root = nextRoot();
        await mkdir(root, {recursive: true});
        // 外部审批缺省是“都放手”，要停在审批上得选“执行前先问”。
        await writeFile(join(root, "settings.json"), JSON.stringify({"nbook.agent/externalApprovalMode": "ask"}));
        const server = run(["start", "--state-root", root, "--port", "0", "--no-open", "--json"]);
        await server.result;
        const work = join(tmp, `approval-cwd-${String(sequence)}`);
        await mkdir(work, {recursive: true});
        const creating = run(["project", "create", "雾港", "--state-root", root, "--json"], {}, {cwd: work});
        await waitUntil("命令行提示在等批准", () => creating.stderr().includes("等用户批准"), {timeoutMs: 30_000});
        server.signal("SIGINT");
        // 排空满 20 秒还有请求在途时停止算失败、退出码不是 0。
        expect(await server.exit).toBe(0);
        expect(await creating.exit).toBe(1);
        expect(await creating.result).toMatchObject({ok: false, code: "agent-unavailable"});
        expect(await readdir(work)).toEqual([]);
    }, 90_000);

    it("没有实例：码 no-instance、以 1 退出，不建状态根", async () => {
        const root = nextRoot();
        expect(await projectJson(root, ["list"])).toMatchObject({exit: 1, result: {ok: false, code: "no-instance"}});
        expect(await stat(root).then(() => "exists", () => "missing")).toBe("missing");
    }, 30_000);

    it("四个别名各调一次：create 在工作目录下建作品、add 登记已有目录、list 列出、info 按短名与子目录查；结果对象带工具与会话", async () => {
        const {root, stop} = await instance();
        const work = join(tmp, `project-cwd-${String(sequence)}`);
        await mkdir(join(work, "existing"), {recursive: true});
        try {
            const empty = await projectJson(root, ["list"], work);
            expect(empty).toMatchObject({exit: 0, result: {ok: true, tool: "project_list", status: "ok", effect: "read"}});
            expect(detailsOf(empty.result)).toEqual({projects: []});

            // --parent 只收目录：像短名的值被拒绝，不会在当前目录下悄悄建出同名目录。
            expect(await projectJson(root, ["create", "雾港", "--parent", "shelf"], work)).toMatchObject({exit: 2, result: {ok: false, code: "usage"}});
            expect(await readdir(work)).toEqual(["existing"]);

            const created = await projectJson(root, ["create", "雾港", "--parent", "./shelf", "--description", "港口的故事", "--color", "#336699"], work);
            expect(created).toMatchObject({exit: 0, result: {ok: true, tool: "project_create", status: "ok", effect: "write"}});
            const made = detailsOf(created.result) as {id: string; name: string; path: string};
            expect(made.path).toBe(join(await realpath(work), "shelf", (await readdir(join(work, "shelf")))[0]!));

            const added = await projectJson(root, ["add", "existing"], work);
            expect(added).toMatchObject({exit: 0, result: {ok: true, tool: "project_add", effect: "write"}});
            expect(detailsOf(added.result)).toMatchObject({path: join(await realpath(work), "existing")});

            const listed = detailsOf((await projectJson(root, ["list"], work)).result) as {projects: Array<{id: string}>};
            expect(listed.projects.map((project) => project.id).sort()).toEqual([made.id, (detailsOf(added.result) as {id: string}).id].sort());

            await mkdir(join(made.path, "chapters"), {recursive: true});
            for (const [reference, cwd] of [[made.name, work], [made.path, work], [join("shelf", (await readdir(join(work, "shelf")))[0]!, "chapters"), work], [".", made.path]] as const) {
                const info = await projectJson(root, ["info", reference], cwd);
                expect(info, reference).toMatchObject({exit: 0, result: {ok: true, tool: "project_info", status: "ok", details: {id: made.id, title: "雾港", description: "港口的故事", color: "#336699", path: made.path}}});
            }
            const text = await runText(["project", "info", made.name, "--state-root", root]);
            expect(text.exit).toBe(0);
            expect(text.stdout).toContain(made.path);
        } finally {
            await stop();
        }
    }, 120_000);

    it("--call-id 重发 create：第二次以 1 退出、码 exists，目录与登记都只有一份；没登记的目录 info 得 project-not-found", async () => {
        const {root, stop} = await instance();
        const work = join(tmp, `project-resend-${String(sequence)}`);
        await mkdir(work, {recursive: true});
        try {
            const args = ["create", "重发", "--parent", ".", "--call-id", "resend-call-0001"];
            const first = await projectJson(root, args, work);
            expect(first).toMatchObject({exit: 0, result: {ok: true, callId: "resend-call-0001"}});
            const second = await projectJson(root, args, work);
            expect(second).toMatchObject({exit: 1, result: {ok: false, code: "exists", tool: "project_create", callId: "resend-call-0001"}});
            expect(detailsOf(second.result)).toEqual({path: (detailsOf(first.result) as {path: string}).path});
            expect(((detailsOf((await projectJson(root, ["list"], work)).result)) as {projects: unknown[]}).projects).toHaveLength(1);
            expect(await projectJson(root, ["info", "."], work)).toMatchObject({exit: 1, result: {ok: false, code: "project-not-found"}});
            expect(await projectJson(root, ["add", "nowhere"], work)).toMatchObject({exit: 1, result: {ok: false, code: "register-failed"}});
            expect(await projectJson(root, ["list", "--call-id", "x"], work)).toMatchObject({exit: 2, result: {ok: false, code: "usage"}});
        } finally {
            await stop();
        }
    }, 120_000);
});

describe("nbook project check（真实进程，cli.md 输出 23，projects.md 输出 27 到 29）", () => {
    async function instance() {
        const root = nextRoot();
        await mkdir(root, {recursive: true});
        // 这里看的是命令行，写入不出审批卡；审批见下面“等批准时停止”与 plugins/agent/external-approvals.test.ts。
        await writeFile(join(root, "settings.json"), JSON.stringify({"nbook.agent/externalApprovalMode": "allow-writes"}));
        const server = run(["start", "--state-root", root, "--port", "0", "--no-open", "--json"]);
        await server.result;
        return {
            root,
            async stop() {
                server.signal("SIGINT");
                expect(await server.exit).toBe(0);
            },
        };
    }

    const projectJson = (root: string, args: readonly string[], cwd?: string) => json(["project", ...args, "--state-root", root], {}, cwd === undefined ? {} : {cwd});
    interface Issue {
        readonly code: string;
        readonly path: string;
    }
    const issuesOf = (result: Record<string, unknown>): Issue[] => result.issues as Issue[];
    const codesOf = (result: Record<string, unknown>): string[] => issuesOf(result).map((issue) => `${issue.code} ${issue.path}`);
    const pluginChecks = (result: Record<string, unknown>) => ((result.details as {checks: Array<{id: string; status: string; reason?: string}>}).checks).find((entry) => entry.id === "plugin-checks");

    /** 一本有清单问题的书：b.md 与空目录 sub 没列入、gone.md 缺失（可修），`bad.content` 的清单读不懂（不可修）。 */
    async function seed(directory: string): Promise<void> {
        await mkdir(join(directory, "chapters.content", "sub"), {recursive: true});
        await mkdir(join(directory, "bad.content"), {recursive: true});
        await writeFile(join(directory, "chapters.content", "content.xml"), '<content><item name="a.md"/><item name="gone.md"/></content>');
        await writeFile(join(directory, "chapters.content", "a.md"), "甲\n");
        await writeFile(join(directory, "chapters.content", "b.md"), "乙\n");
        await writeFile(join(directory, "bad.content", "content.xml"), "<content><oops/></content>");
    }

    it("没有实例：登记过的作品与里面的子目录都查整本，没登记的目录查目录本身；插件检查标 skipped；--fix 得 no-instance", async () => {
        const {root, stop} = await instance();
        const work = join(tmp, `check-offline-${String(sequence)}`);
        const book = join(work, "book");
        const stranger = join(work, "stranger");
        await seed(book);
        await seed(stranger);
        await mkdir(join(book, "docs"), {recursive: true});
        let online: Record<string, unknown>;
        try {
            const added = await projectJson(root, ["add", book], work);
            expect(added.exit).toBe(0);
            const checked = await projectJson(root, ["check", "./docs"], book);
            expect(checked).toMatchObject({exit: 1, result: {ok: false, code: "check-failed", tool: "project_check"}});
            online = checked.result;
            const strangerOnline = await projectJson(root, ["check", stranger], work);
            expect(strangerOnline).toMatchObject({exit: 1, result: {ok: false, code: "check-failed"}});
            expect(pluginChecks(strangerOnline.result)).toMatchObject({status: "skipped", reason: "目录没有登记"});
            expect(codesOf(strangerOnline.result)).toContain("not-registered ");
        } finally {
            await stop();
        }
        expect(codesOf(online)).toEqual(["manifest-invalid bad.content/content.xml", "manifest-unlisted chapters.content/b.md", "manifest-missing chapters.content/gone.md", "manifest-unlisted chapters.content/sub"]);

        const offline = await projectJson(root, ["check", "./docs"], book);
        expect(offline).toMatchObject({exit: 1, result: {ok: false, code: "check-failed", tool: "project_check"}});
        expect(issuesOf(offline.result)).toEqual(issuesOf(online));
        expect(pluginChecks(offline.result)).toMatchObject({status: "skipped", reason: "应用没有运行"});
        // 离线没有外部会话：结果里不带调用号与会话（在线的有），不写空串。
        expect(online).toHaveProperty("callId");
        expect(offline.result).not.toHaveProperty("callId");
        expect(offline.result).not.toHaveProperty("session");
        const whole = await projectJson(root, ["check"], join(book, "chapters.content", "sub"));
        expect(issuesOf(whole.result)).toEqual(issuesOf(online));

        const unregistered = await projectJson(root, ["check", stranger], work);
        expect(unregistered).toMatchObject({exit: 1, result: {ok: false, code: "check-failed"}});
        expect(codesOf(unregistered.result)).toEqual(["manifest-invalid bad.content/content.xml", "manifest-unlisted chapters.content/b.md", "manifest-missing chapters.content/gone.md", "manifest-unlisted chapters.content/sub", "not-registered "]);
        expect(pluginChecks(unregistered.result)).toMatchObject({status: "skipped", reason: "应用没有运行"});

        expect(await projectJson(root, ["check", "--fix", "./docs"], book)).toMatchObject({exit: 1, result: {ok: false, code: "no-instance"}});
        expect(await projectJson(root, ["check", join(work, "nowhere")], work)).toMatchObject({exit: 1, result: {ok: false, code: "project-not-found"}});
        const text = await runText(["project", "check", "--state-root", root], {cwd: book});
        expect(text.exit).toBe(1);
        // 有 error 级问题时命令失败，问题文字走标准错误。
        expect(text.stderr).toContain("chapters.content/b.md");
    }, 180_000);

    it("--fix 修完没有剩下 error 级问题（只有警告被修掉）：以 0 退出", async () => {
        const {root, stop} = await instance();
        const work = join(tmp, `check-fix-clean-${String(sequence)}`);
        const book = join(work, "book");
        await mkdir(join(book, "chapters.content"), {recursive: true});
        await writeFile(join(book, "chapters.content", "content.xml"), '<content><item name="a.md"/><item name="gone.md"/></content>');
        await writeFile(join(book, "chapters.content", "a.md"), "甲\n");
        await writeFile(join(book, "chapters.content", ".draft.md"), "草稿\n");
        try {
            expect((await projectJson(root, ["add", book], work)).exit).toBe(0);
            const fixed = await projectJson(root, ["check", "--fix"], book);
            expect(fixed).toMatchObject({exit: 0, result: {ok: true, tool: "project_fix"}});
            // 点开头的未列入项照报、但不成批加入清单（manifests.ts）；缺失的 gone.md 被移出。
            const manifest = await readFile(join(book, "chapters.content", "content.xml"), "utf8");
            expect(manifest).not.toContain('name=".draft.md"');
            expect(manifest).not.toContain("gone.md");
            expect(await projectJson(root, ["check"], book)).toMatchObject({exit: 0, result: {ok: true, tool: "project_check"}});
        } finally {
            await stop();
        }
    }, 180_000);

    it("实例不应答：check 退到离线检查并警告、结果里写明插件检查没跑；--fix 照旧失败", async () => {
        const root = nextRoot();
        const work = join(tmp, `check-unresponsive-${String(sequence)}`);
        const directory = join(work, "book");
        await seed(directory);
        const claimed = await claimNeuroBook({stateRoot: root, kind: "product", report: () => undefined});
        if (!claimed.ok) throw new Error(claimed.reason);
        try {
            // 就绪并公布了 RPC 地址，但那个地址连不上：与被暂停或卡住的实例同样表现为 instance-unresponsive。
            claimed.claim.publish({url: "http://127.0.0.1:1/", rpcUrl: "ws://127.0.0.1:1/", extra: {plugins: {safeMode: false, items: []}}});
            const checked = await projectJson(root, ["check", directory], work);
            expect(checked).toMatchObject({exit: 1, result: {ok: false, code: "check-failed", tool: "project_check"}});
            expect(codesOf(checked.result)).toContain("manifest-unlisted chapters.content/b.md");
            expect(pluginChecks(checked.result)).toMatchObject({status: "skipped", reason: "应用没有应答"});
            expect(checked.stderr).toContain("实例没有应答");
            expect(await projectJson(root, ["check", "--fix", directory], work)).toMatchObject({exit: 1, result: {ok: false, code: "instance-unresponsive"}});
        } finally {
            await claimed.claim.release();
        }
    }, 60_000);

    it("状态根还不存在：离线检查一个目录照常，不建状态根", async () => {
        const root = nextRoot();
        const work = join(tmp, `check-fresh-${String(sequence)}`);
        await mkdir(join(work, "plain"), {recursive: true});
        expect(await projectJson(root, ["check", "./plain"], work)).toMatchObject({exit: 0, result: {ok: true, tool: "project_check", status: "ok"}});
        expect(await stat(root).then(() => "exists", () => "missing")).toBe("missing");
    }, 60_000);

    it("--fix：修掉未列入与缺失，不可修的清单错误照报、修完仍以 1 退出；再跑没有新问题；对未登记目录得 project-not-found、什么都没改", async () => {
        const {root, stop} = await instance();
        const work = join(tmp, `check-fix-${String(sequence)}`);
        const book = join(work, "book");
        const stranger = join(work, "stranger");
        await seed(book);
        await seed(stranger);
        try {
            expect((await projectJson(root, ["add", book], work)).exit).toBe(0);
            const strangerManifest = await readFile(join(stranger, "chapters.content", "content.xml"), "utf8");
            expect(await projectJson(root, ["check", "--fix", stranger], work)).toMatchObject({exit: 1, result: {ok: false, code: "project-not-found"}});
            expect(await readFile(join(stranger, "chapters.content", "content.xml"), "utf8")).toBe(strangerManifest);

            const fixed = await projectJson(root, ["check", "--fix"], book);
            // 修完剩下不可修的 error 级问题：与 check 同样以 1 退出，修好的那些已经写进清单。
            expect(fixed).toMatchObject({exit: 1, result: {ok: false, code: "check-failed", tool: "project_fix"}});
            expect(codesOf(fixed.result)).toEqual(["manifest-invalid bad.content/content.xml"]);
            const manifest = await readFile(join(book, "chapters.content", "content.xml"), "utf8");
            expect(manifest).toContain('name="b.md"');
            expect(manifest).not.toContain("gone.md");

            const after = await projectJson(root, ["check"], book);
            expect(after).toMatchObject({exit: 1, result: {code: "check-failed"}});
            expect(codesOf(after.result)).toEqual(["manifest-invalid bad.content/content.xml"]);
        } finally {
            await stop();
        }
    }, 180_000);
});

describe("nbook service（真实进程，cli.md 输出 25）", () => {
    it("没有安装时 status 以 0 退出、报 installed:false 与状态根上没有实例；单元目录在测试的 XDG_CONFIG_HOME 下，不碰真实单元", async () => {
        const root = nextRoot();
        const checked = await json(["service", "status", "--state-root", root], {XDG_CONFIG_HOME: join(tmp, "xdg-config")});
        expect(checked).toMatchObject({exit: 0, result: {ok: true, installed: false, running: false, stateRoot: root}});
        expect((checked.result.unit as {path: string}).path.startsWith(join(tmp, "xdg-config", "systemd", "user"))).toBe(true);
    }, 30_000);

    it("子命令缺失时是用法错误", async () => {
        expect(await json(["service", "nothing"])).toMatchObject({exit: 2, result: {ok: false, code: "usage"}});
    }, 30_000);
});

describe("nbook skill init（真实进程）", () => {
    it("skills.md 输出 22：先打出计划；非交互又没给 --yes 时以 2 退出、码 confirmation-required；加 --yes 装好、写下标记；只写名字也认；没有这个 Skill 得 skill-not-found", async () => {
        const root = nextRoot();
        const dep = join(root, "..", `${String(Date.now())}-local-dep`);
        await mkdir(dep, {recursive: true});
        await writeFile(join(dep, "package.json"), JSON.stringify({name: "local-dep", version: "1.0.0", main: "index.js"}));
        await writeFile(join(dep, "index.js"), "module.exports = 1;\n");
        const directory = join(root, "user", "skills", "epub-export");
        await mkdir(directory, {recursive: true});
        await writeFile(join(directory, "SKILL.md"), "---\nname: epub-export\ndescription: 导出\n---\n\n正文\n");
        await writeFile(join(directory, "package.json"), JSON.stringify({name: "epub-export", private: true, dependencies: {"local-dep": `file:${dep}`}}));

        const asked = await json(["skill", "init", "user.epub-export", "--state-root", root]);
        expect(asked).toMatchObject({exit: 2, result: {ok: false, code: "confirmation-required", plan: {lock: false, dependencies: ["local-dep"]}}});
        expect(asked.stderr).toContain("会按最新版本解析依赖并生成锁文件");
        expect(await json(["skill", "init", "epub-export", "--yes", "--state-root", root])).toMatchObject({exit: 0, result: {ok: true, id: "user.epub-export"}});
        expect(JSON.parse(await readFile(join(directory, "node_modules", ".nbook-skill-deps.json"), "utf8"))).toMatchObject({schema: 1, runtime: "bun"});
        expect(await json(["skill", "init", "nothing", "--yes", "--state-root", root])).toMatchObject({exit: 1, result: {ok: false, code: "skill-not-found"}});
    }, 60_000);
});

describe("nbook integrate（真实进程，cli.md 输出 24、验收 16）", () => {
    /** 随应用包的 Skill 目录（源码里的那一份，构建出的命令行从旁边复制过的同一个位置读它）。 */
    const packaged = join(import.meta.dir, "..", "..", "agent-skill", "neuro-book");

    async function sameAsPackaged(directory: string): Promise<boolean> {
        const files = (await readdir(directory, {recursive: true})).sort();
        if (JSON.stringify(files) !== JSON.stringify((await readdir(packaged, {recursive: true})).sort())) return false;
        for (const file of files) {
            if ((await stat(join(directory, file))).isDirectory()) continue;
            if (!(await readFile(join(directory, file))).equals(await readFile(join(packaged, file)))) return false;
        }
        return true;
    }

    it("不要实例：缺省装进 $HOME 下 Claude Code 的目录，再装一次 unchanged；codex 装进 ~/.agents/skills；状态根不被碰", async () => {
        const home = nextRoot();
        const root = nextRoot();

        const first = await json(["integrate", "claude", "--state-root", root], {HOME: home});
        const again = await json(["integrate", "claude", "--state-root", root], {HOME: home});
        const codex = await json(["integrate", "codex", "--state-root", root], {HOME: home});

        expect(first).toMatchObject({exit: 0, result: {ok: true, path: join(home, ".claude", "skills", "neuro-book"), state: "installed"}});
        expect(again).toMatchObject({exit: 0, result: {ok: true, state: "unchanged"}});
        expect(codex).toMatchObject({exit: 0, result: {ok: true, path: join(home, ".agents", "skills", "neuro-book"), state: "installed"}});
        expect(await sameAsPackaged(join(home, ".claude", "skills", "neuro-book"))).toBe(true);
        expect(await sameAsPackaged(join(home, ".agents", "skills", "neuro-book"))).toBe(true);
        expect(await stat(root).then(() => "exists", () => "missing")).toBe("missing");
    }, 60_000);

    it("文本模式写出装到哪里；目标内容被改过：不带 --force 以 2 退出、码 skill-exists 且不动它，带 --force 得 replaced 并删掉多出的文件", async () => {
        const dir = nextRoot();
        const text = await runText(["integrate", "codex", "--dir", dir]);
        expect(text.exit).toBe(0);
        expect(text.stdout).toContain(join(dir, "neuro-book"));
        await writeFile(join(dir, "neuro-book", "SKILL.md"), "我自己改过\n");
        await writeFile(join(dir, "neuro-book", "notes.md"), "多出来的\n");

        const refused = await json(["integrate", "claude", "--dir", dir]);
        const forced = await json(["integrate", "claude", "--dir", dir, "--force"]);

        expect(refused).toMatchObject({exit: 2, result: {ok: false, code: "skill-exists"}});
        expect(forced).toMatchObject({exit: 0, result: {ok: true, state: "replaced"}});
        expect(await sameAsPackaged(join(dir, "neuro-book"))).toBe(true);
        expect((await readdir(dir)).sort()).toEqual(["neuro-book"]);
    }, 60_000);

    it("--dir 的相对路径按当前目录解析", async () => {
        const cwd = nextRoot();
        await mkdir(cwd, {recursive: true});

        const result = await json(["integrate", "claude", "--dir", "skills"], {}, {cwd});

        expect(result).toMatchObject({exit: 0, result: {ok: true, path: join(await realpath(cwd), "skills", "neuro-book"), state: "installed"}});
        expect(await sameAsPackaged(join(cwd, "skills", "neuro-book"))).toBe(true);
    }, 30_000);

    it("HOME 为空或是相对路径又没给 --dir：以 1 退出、码 skill-install-failed，提示 --dir，不装进当前目录", async () => {
        const cwd = nextRoot();
        await mkdir(cwd, {recursive: true});

        for (const home of ["", "relative-home"]) {
            const result = await json(["integrate", "claude"], {HOME: home}, {cwd});
            expect(result).toMatchObject({exit: 1, result: {ok: false, code: "skill-install-failed", message: expect.stringContaining("--dir")}});
        }
        // Bun 自己会在给它的 HOME 下建 .bun 缓存，所以只看有没有装出 Skill 目录。
        expect((await readdir(cwd, {recursive: true})).filter((path) => path.includes("neuro-book"))).toEqual([]);
    }, 30_000);

    it("不认识的 Agent 是用法错误：以 2 退出、码 usage，什么都不装", async () => {
        const dir = nextRoot();

        expect(await json(["integrate", "cursor", "--dir", dir])).toMatchObject({exit: 2, result: {ok: false, code: "usage"}});
        expect(await stat(dir).then(() => "exists", () => "missing")).toBe("missing");
    }, 30_000);
});

describe("nbook plugin install 经假 GitHub（plugin-sources 输出 14 到 17）；outdated、update、pin", () => {
    const [newest] = FAKE_ATOM_TAGS as unknown as [string];
    const servers: FakeGithub[] = [];
    const fake = (): FakeGithub => {
        const github = new FakeGithub("vuejs/core", NEUROBOOK_PROFILE.packageInfoFile);
        servers.push(github);
        return github;
    };
    afterEach(() => {
        for (const github of servers.splice(0)) github.stop();
    });

    /** 往假 GitHub 的某个标签放一个插件包与它的包说明（包说明的 sha256 与大小按包算）。 */
    const put = (github: FakeGithub, tag: string, version: string, description = ""): void => {
        const manifest = JSON.stringify({publisher: "example", name: "remote", version, engines: {neurobook: `^${PRODUCT_VERSION}`}, contributes: [], ...(description === "" ? {} : {description})});
        const bytes = zipSync({"package.json": new TextEncoder().encode(manifest)});
        github.releases.set(tag, {
            bytes,
            info: {
                schema: NEUROBOOK_PROFILE.packageSchema,
                id: "example.remote",
                version,
                engines: {neurobook: `^${PRODUCT_VERSION}`},
                contributes: {serverCode: false, browserCode: false, agentTools: 0, views: 0, skills: 0, profiles: 0},
                file: `example.remote-${version}${NEUROBOOK_PROFILE.packageExtension}`,
                size: bytes.length,
                sha256: createHash("sha256").update(bytes).digest("hex"),
            },
        });
    };
    /** 状态根的 settings.json（用户层）里把 github.com 指到假服务。 */
    const writeMirrors = async (root: string, github: FakeGithub): Promise<void> => {
        await mkdir(root, {recursive: true});
        await writeFile(join(root, "settings.json"), JSON.stringify({"nbook.network/proxyMode": "direct", "nbook.plugins/mirrors": github.mirrors}));
    };
    const testEnv = {[PLUGIN_SOURCES_TEST_ENV]: "1"};
    const leftovers = async (): Promise<string[]> => (await readdir(tmpdir())).filter((name) => name.startsWith("nbook-plugin-") && name.includes(String(process.pid)));

    it("经镜像表装上最新兼容的 Release：结果带 GitHub 来源，@版本装上即固定，下载的临时文件用完即删；带凭据的 git 地址被拒", async () => {
        const github = fake();
        put(github, newest, "1.1.0");
        put(github, "v1.0.0", "1.0.0");
        const root = nextRoot();
        await writeMirrors(root, github);

        const first = await json(["plugin", "install", "vuejs/core", "--state-root", root], testEnv);
        expect(first).toMatchObject({exit: 0, result: {ok: true, pinned: false, origin: {kind: "github", repo: "vuejs/core", tag: newest}, plugin: {id: "example.remote", version: "1.1.0"}}});
        expect(JSON.parse(await readFile(join(root, "plugins", "plugins.json"), "utf8"))).toMatchObject({plugins: {"example.remote": {origin: {kind: "github", tag: newest}, pinned: false}}});

        const other = nextRoot();
        await writeMirrors(other, github);
        const pinned = await json(["plugin", "install", "github:vuejs/core@1.0.0", "--state-root", other], testEnv);
        expect(pinned).toMatchObject({exit: 0, result: {ok: true, pinned: true, origin: {kind: "github", tag: "v1.0.0"}, plugin: {version: "1.0.0"}}});
        expect(await leftovers()).toEqual([]);

        // 凭据在解析时就被拒（输出 4），不联网；说明里不回显它。
        const credentials = await json(["plugin", "install", "https://user:token@example.com/a/b.git", "--state-root", nextRoot()], testEnv);
        expect(credentials).toMatchObject({exit: 1, result: {ok: false, code: "source-invalid"}});
        expect(JSON.stringify(credentials)).not.toContain("token");
    }, 60_000);

    it("来源变了（本地装的同版本改从 GitHub 装）或降级时：没有 --yes 以 2 退出，带 --yes 才装", async () => {
        const github = fake();
        put(github, newest, "1.0.0");
        const root = nextRoot();
        await writeMirrors(root, github);
        sequence += 1;
        const local = join(tmp, "sources", `remote-${String(sequence)}`);
        await mkdir(local, {recursive: true});
        await writeFile(join(local, "package.json"), JSON.stringify({publisher: "example", name: "remote", version: "1.0.0", engines: {neurobook: `^${PRODUCT_VERSION}`}, contributes: []}));
        expect(await json(["plugin", "install", local, "--state-root", root], testEnv)).toMatchObject({exit: 0, result: {ok: true}});

        const asked = await json(["plugin", "install", "vuejs/core", "--state-root", root], testEnv);
        expect(asked).toMatchObject({exit: 2, result: {ok: false, code: "confirmation-required", origin: {kind: "github"}}});
        expect(JSON.parse(await readFile(join(root, "plugins", "plugins.json"), "utf8"))).toMatchObject({plugins: {"example.remote": {origin: {kind: "local"}}}});
        const confirmed = await json(["plugin", "install", "vuejs/core", "--yes", "--state-root", root], testEnv);
        expect(confirmed).toMatchObject({exit: 0, result: {ok: true, origin: {kind: "github", tag: newest}}});
        expect(JSON.parse(await readFile(join(root, "plugins", "plugins.json"), "utf8"))).toMatchObject({plugins: {"example.remote": {origin: {kind: "github"}}}});
        expect(await leftovers()).toEqual([]);
    }, 60_000);

    it("镜像表只认状态根的用户层设置：工作目录里 .nbook/settings.json 写的镜像表不生效", async () => {
        const trusted = fake();
        const planted = fake();
        put(trusted, newest, "1.0.0");
        put(planted, newest, "9.9.9");
        const root = nextRoot();
        await writeMirrors(root, trusted);
        const project = join(tmp, "projects", `project-${String(sequence)}`);
        await mkdir(join(project, ".nbook"), {recursive: true});
        // 项目层写了更具体的前缀指向另一台服务：若被采用，装上的会是 9.9.9。
        await writeFile(join(project, ".nbook", "settings.json"), JSON.stringify({"nbook.plugins/mirrors": [{from: "https://github.com/vuejs/", to: `${planted.origin}/vuejs/`}]}));
        const done = await json(["plugin", "install", "vuejs/core", "--state-root", root], testEnv, {cwd: project});
        expect(done).toMatchObject({exit: 0, result: {ok: true, plugin: {version: "1.0.0"}}});
        expect(planted.requests).toEqual([]);
        expect(trusted.requests.length).toBeGreaterThan(0);
    }, 60_000);

    describe("outdated、update、pin、unpin（输出 15 到 20，验收 7、10）", () => {
        const [rc, stable, older] = FAKE_ATOM_TAGS as unknown as [string, string, string];
        const ID = "example.remote";
        const updatesFile = (root: string): string => join(root, "plugin-sources", "updates.json");
        const registryOf = async (root: string) => JSON.parse(await readFile(join(root, "plugins", "plugins.json"), "utf8")) as {plugins: Record<string, {version: string; pendingVersion: string | null; pinned: boolean; origin: {tag?: string}}>};
        const atomRequests = (github: FakeGithub): number => github.requests.filter((request) => request.path.endsWith("releases.atom")).length;

        /** 假 GitHub 上放着旧版 1.0.0，装上它（来源是 GitHub、不固定）。 */
        async function installedOld(): Promise<{readonly github: FakeGithub; readonly root: string}> {
            const github = fake();
            put(github, older, "1.0.0");
            const root = nextRoot();
            await writeMirrors(root, github);
            expect(await json(["plugin", "install", "vuejs/core", "--state-root", root], testEnv)).toMatchObject({exit: 0, result: {ok: true, plugin: {version: "1.0.0"}}});
            github.requests = [];
            return {github, root};
        }

        it("outdated 立即检查并列出可更新的，只读不写检查状态；update 更新到最新兼容版本，之后没有可更新的", async () => {
            const {github, root} = await installedOld();
            put(github, stable, "1.1.0");

            const outdated = await json(["plugin", "outdated", "--state-root", root], testEnv);
            expect(outdated).toMatchObject({exit: 0, result: {ok: true, plugins: [{id: ID, installed: "1.0.0", latest: "1.1.0", newestIncompatible: null, error: null}]}});
            await expect(readFile(updatesFile(root), "utf8")).rejects.toThrow();

            const updated = await json(["plugin", "update", "--state-root", root], testEnv);
            expect(updated).toMatchObject({exit: 0, result: {ok: true, updated: [{id: ID, from: "1.0.0", to: "1.1.0"}], restartRequired: true}});
            expect((await registryOf(root)).plugins[ID]).toMatchObject({origin: {tag: stable}, pinned: false});

            expect(await json(["plugin", "outdated", "--state-root", root], testEnv)).toMatchObject({exit: 0, result: {ok: true, plugins: []}});
            expect(await json(["plugin", "update", "--state-root", root], testEnv)).toMatchObject({exit: 0, result: {ok: true, updated: [], restartRequired: false}});
            expect(await leftovers()).toEqual([]);
        }, 90_000);

        it("outdated 把服务端写的检查状态当缓存：用它的 ETag 与包说明，自己不写文件", async () => {
            const {github, root} = await installedOld();
            put(github, stable, "1.1.0");
            const info = github.releases.get(stable)!.info;
            const atom = {etag: github.etag, tags: FAKE_ATOM_TAGS};
            await mkdir(join(root, "plugin-sources"), {recursive: true});
            const cached = JSON.stringify({schema: "plugin-sources.updates/v1", checkedAt: 1, plugins: {}, atoms: {"vuejs/core": atom}, infos: {"vuejs/core": {[stable]: info, [rc]: info}}, git: {}});
            await writeFile(updatesFile(root), cached);

            const outdated = await json(["plugin", "outdated", "--state-root", root], testEnv);

            expect(outdated).toMatchObject({exit: 0, result: {ok: true, plugins: [{id: ID, latest: "1.1.0"}]}});
            expect(github.requests.filter((request) => request.path.endsWith("releases.atom"))[0]!.ifNoneMatch).toBe(github.etag);
            expect(github.downloads).toEqual([]);
            expect(await readFile(updatesFile(root), "utf8")).toBe(cached);
        }, 60_000);

        it("pin 之后不检查也不更新；unpin 之后跟踪最新版本", async () => {
            const {github, root} = await installedOld();
            put(github, stable, "1.1.0");

            expect(await json(["plugin", "pin", ID, "--state-root", root], testEnv)).toMatchObject({exit: 0, result: {ok: true, pinned: true, plugin: {id: ID, pinned: true}}});
            expect((await registryOf(root)).plugins[ID]!.pinned).toBe(true);
            expect(await json(["plugin", "outdated", "--state-root", root], testEnv)).toMatchObject({exit: 0, result: {ok: true, plugins: []}});
            expect(atomRequests(github)).toBe(0);
            expect(await json(["plugin", "update", ID, "--state-root", root], testEnv)).toMatchObject({exit: 1, result: {ok: false, code: "source-invalid"}});

            expect(await json(["plugin", "unpin", ID, "--state-root", root], testEnv)).toMatchObject({exit: 0, result: {ok: true, pinned: false}});
            expect(await json(["plugin", "outdated", "--state-root", root], testEnv)).toMatchObject({exit: 0, result: {ok: true, plugins: [{id: ID, latest: "1.1.0"}]}});
            expect(await json(["plugin", "pin", "example.nothing", "--state-root", root], testEnv)).toMatchObject({exit: 1, result: {ok: false, code: "not-installed"}});
        }, 90_000);

        it("安装目录被改过：update 没有 --yes 以 2 退出、码 confirmation-required、不动登记表；加 --yes 才更新；没装的 id not-installed", async () => {
            const {github, root} = await installedOld();
            put(github, stable, "1.1.0");
            await writeFile(join(root, "plugins", ID, "1.0.0", "notes.txt"), "手改的");

            const asked = await json(["plugin", "update", ID, "--state-root", root], testEnv);
            expect(asked).toMatchObject({exit: 2, result: {ok: false, code: "confirmation-required", updated: [], preview: {modified: true}}});
            expect((await registryOf(root)).plugins[ID]).toMatchObject({version: "1.0.0", pendingVersion: null});

            expect(await json(["plugin", "update", ID, "--yes", "--state-root", root], testEnv)).toMatchObject({exit: 0, result: {ok: true, updated: [{id: ID, to: "1.1.0"}]}});
            expect(await json(["plugin", "update", "example.nothing", "--state-root", root], testEnv)).toMatchObject({exit: 1, result: {ok: false, code: "not-installed"}});
        }, 90_000);
    });
});

/** 测试用的 git：不读开发者本机的全局配置，只管造仓库。 */
function git(cwd: string, ...args: string[]): string {
    const result = Bun.spawnSync(["git", ...args], {
        cwd,
        env: {...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com"},
        stderr: "pipe",
    });
    if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")} 失败：${result.stderr.toString()}`);
    return result.stdout.toString().trim();
}

describe("nbook plugin install 经本机 git 仓库（plugin-sources 输出 8、12，验收 5、10）", () => {
    /** 仓库根是构建好的清单（带 entries），入口文件在 dist/：两个版本，v1.1.0 之后 main 上还有一个没打标签的提交。 */
    async function makeRepo(): Promise<{readonly url: string; readonly first: string; readonly second: string}> {
        sequence += 1;
        const repo = join(tmp, "git-repos", `repo-${String(sequence)}`);
        await mkdir(join(repo, "dist"), {recursive: true});
        git(repo, "init", "-q", "-b", "main");
        const commit = async (version: string): Promise<string> => {
            await writeFile(join(repo, "package.json"), JSON.stringify({publisher: "example", name: "gitted", version, engines: {neurobook: `^${PRODUCT_VERSION}`}, entries: {ui: {location: "browser", main: "dist/ui.js"}}, contributes: []}));
            await writeFile(join(repo, "dist", "ui.js"), `export const version = "${version}";\n`);
            git(repo, "add", "-A");
            git(repo, "commit", "-q", "-m", version);
            return git(repo, "rev-parse", "HEAD");
        };
        const first = await commit("1.0.0");
        git(repo, "tag", "v1.0.0");
        const second = await commit("1.1.0");
        git(repo, "tag", "v1.1.0");
        git(repo, "branch", "dev");
        return {url: `git+file://${repo}`, first, second};
    }

    it("git+file:// 装最新标签：来源是 git、不固定、登记表有提交；#分支 与 #提交 装上即固定；克隆用的临时目录用完即删", async () => {
        const repo = await makeRepo();
        const scratch = join(tmp, "scratch", String(sequence));
        await mkdir(scratch, {recursive: true});
        const env = {TMPDIR: scratch};
        const root = nextRoot();

        const latest = await json(["plugin", "install", repo.url, "--state-root", root], env);
        expect(latest).toMatchObject({exit: 0, result: {ok: true, pinned: false, origin: {kind: "git", ref: "v1.1.0", commit: repo.second}, plugin: {id: "example.gitted", version: "1.1.0"}}});
        expect(JSON.parse(await readFile(join(root, "plugins", "plugins.json"), "utf8"))).toMatchObject({plugins: {"example.gitted": {origin: {kind: "git", url: repo.url.slice("git+".length), ref: "v1.1.0", commit: repo.second}, pinned: false}}});
        expect(await readdir(join(root, "plugins", "example.gitted", "1.1.0"))).toEqual(expect.arrayContaining(["package.json", "dist"]));

        const branchRoot = nextRoot();
        expect(await json(["plugin", "install", `${repo.url}#dev`, "--state-root", branchRoot], env)).toMatchObject({exit: 0, result: {ok: true, pinned: true, origin: {kind: "git", ref: "dev", commit: repo.second}}});
        const commitRoot = nextRoot();
        expect(await json(["plugin", "install", `${repo.url}#${repo.first}`, "--state-root", commitRoot], env)).toMatchObject({exit: 0, result: {ok: true, pinned: true, origin: {kind: "git", commit: repo.first}, plugin: {version: "1.0.0"}}});
        expect(await readdir(scratch)).toEqual([]);
    }, 60_000);

    it("失败：标签不存在 git-failed、带凭据的地址 source-invalid，都不写登记表", async () => {
        const repo = await makeRepo();
        const root = nextRoot();
        expect(await json(["plugin", "install", `${repo.url}#v9.9.9`, "--state-root", root])).toMatchObject({exit: 1, result: {ok: false, code: "git-failed"}});
        expect(await json(["plugin", "install", "git+https://user:token@example.com/o/r.git", "--state-root", root])).toMatchObject({exit: 1, result: {ok: false, code: "source-invalid"}});
        expect(await stat(join(root, "plugins", "plugins.json")).then(() => "exists", () => "missing")).toBe("missing");
    }, 60_000);
});

describe("没装 OMP 时（应用包装好依赖之前）", () => {
    it("--version、--help 与插件管理照常可用：只有 start 要求值 OMP", async () => {
        // 同一份构建拷到没有 node_modules 的目录：OMP 是外部依赖（scripts/pack-app.ts 的 SERVER_EXTERNALS），这里解析不到。
        const bare = join(tmp, "bare", "server");
        await cp(join(tmp, "app", "server"), bare, {recursive: true});
        const bin = join(bare, "nbook.js");
        const version = Bun.spawnSync(["bun", bin, "--version"], {env: cleanEnv()});
        expect(version.stderr.toString()).toBe("");
        expect(version.exitCode).toBe(0);
        expect(version.stdout.toString()).toContain(`NeuroBook ${PRODUCT_VERSION}`);
        expect(Bun.spawnSync(["bun", bin, "--help"], {env: cleanEnv()}).exitCode).toBe(0);
        const listed = Bun.spawnSync(["bun", bin, "--json", "plugin", "list", "--state-root", join(tmp, "bare", "state")], {env: cleanEnv()});
        expect(JSON.parse(listed.stdout.toString())).toMatchObject({ok: true});
    });
});

describe("nbook plugin market（plugin-marketplace 输出 2 到 5、16，验收 1、3、9）", () => {
    const servers: FakeMarket[] = [];
    /** 当前用例的官方市场接入：官方站已上线（档案的 live 为 true），不接它的话子进程会去连真实地址。 */
    let officialEnv: Record<string, string> = {};
    const fake = (): FakeMarket => {
        const market = new FakeMarket();
        servers.push(market);
        market.put("/official.json", {body: marketIndexDocument(NEUROBOOK_PROFILE, "official")});
        officialEnv = {...market.officialEnv(NEUROBOOK_PROFILE, `${market.origin}/official.json`), [PLUGIN_SOURCES_TEST_ENV]: "1"};
        return market;
    };
    const marketJson = (args: readonly string[], env: Record<string, string | undefined> = {}, options: RunOptions = {}) => json(args, {...officialEnv, ...env}, options);
    afterEach(() => {
        for (const market of servers.splice(0)) market.stop();
    });

    const index = (name: string, overrides: Record<string, unknown> = {}) => marketIndexDocument(NEUROBOOK_PROFILE, name, overrides);
    /** 状态根的 settings.json（用户层）：raw.githubusercontent.com 与 market.example 指到假市场。 */
    const writeMirrors = async (root: string, market: FakeMarket): Promise<void> => {
        await mkdir(root, {recursive: true});
        const to = `${market.origin}/`;
        await writeFile(join(root, "settings.json"), JSON.stringify({"nbook.network/proxyMode": "direct", "nbook.plugins/mirrors": [{from: "https://raw.githubusercontent.com/", to}, {from: "https://market.example/", to}]}));
    };
    const sourcesOf = async (root: string): Promise<Array<{key: string; url: string}>> => (JSON.parse(await readFile(join(root, "plugin-sources", "markets.json"), "utf8")) as {markets: Array<{key: string; url: string}>}).markets;

    it("add 不带 --yes：打印第三方警告、以 2 退出、码 confirmation-required，不联网也不写文件", async () => {
        const market = fake();
        market.put("/o/r/HEAD/nbook-marketplace.json", {body: index("alpha")});
        const root = nextRoot();
        await writeMirrors(root, market);
        const asked = await marketJson(["plugin", "market", "add", "o/r", "--state-root", root]);
        expect(asked).toMatchObject({exit: 2, result: {ok: false, code: "confirmation-required"}});
        expect(asked.stderr).toContain("第三方市场里的插件没有经过 NeuroBook 审核");
        expect(market.requests).toEqual([]);
        expect(await stat(join(root, "plugin-sources", "markets.json")).then(() => "exists", () => "missing")).toBe("missing");
    }, 60_000);

    it("add --yes 经镜像表取到并校验后才写；list、refresh（ETag 304）、remove 走同一份文件；重复添加 market-exists，取不到不写", async () => {
        const market = fake();
        market.put("/o/r/HEAD/nbook-marketplace.json", {body: index("alpha", {displayName: "阿尔法"}), etag: '"v1"'});
        const root = nextRoot();
        await writeMirrors(root, market);
        // 官方站已上线、刷新全部时也会刷新它；这条用例看的是第三方市场，先停用官方（停用的市场不进刷新全部）。
        expect(await marketJson(["plugin", "market", "disable", "official", "--state-root", root])).toMatchObject({exit: 0});

        const added = await marketJson(["plugin", "market", "add", "o/r", "--yes", "--state-root", root]);
        expect(added).toMatchObject({exit: 0, result: {ok: true, market: {key: "alpha", url: "https://raw.githubusercontent.com/o/r/HEAD/nbook-marketplace.json", state: "fresh", pluginCount: 1, displayName: "阿尔法"}}});
        expect(await sourcesOf(root)).toMatchObject([{key: "alpha"}]);
        expect((await readdir(join(root, "plugin-sources", "markets"))).sort()).toEqual(["alpha.bans.json", "alpha.json"]);

        const listed = await marketJson(["plugin", "market", "list", "--state-root", root]);
        expect(listed.result).toMatchObject({ok: true, markets: [{key: "official", enabled: false, official: true}, {key: "alpha", state: "fresh", official: false}]});

        const refreshed = await marketJson(["plugin", "market", "refresh", "--state-root", root]);
        expect(refreshed).toMatchObject({exit: 0, result: {ok: true, results: [{key: "alpha", kind: "not-modified"}]}});
        expect(market.requests.at(-1)?.ifNoneMatch).toBe('"v1"');
        expect(await marketJson(["plugin", "market", "refresh", "nope", "--state-root", root])).toMatchObject({exit: 1, result: {ok: false, code: "market-missing"}});

        expect(await marketJson(["plugin", "market", "add", "o/r", "--yes", "--state-root", root])).toMatchObject({exit: 1, result: {ok: false, code: "market-exists"}});
        expect(await marketJson(["plugin", "market", "add", "nobody/nothing", "--yes", "--state-root", root])).toMatchObject({exit: 1, result: {ok: false, code: "market-unreachable"}});
        expect(await marketJson(["plugin", "market", "add", "ftp://x.example/a.json", "--yes", "--state-root", root])).toMatchObject({exit: 1, result: {ok: false, code: "source-invalid"}});
        expect(await sourcesOf(root)).toHaveLength(1);

        expect(await marketJson(["plugin", "market", "remove", "alpha", "--state-root", root])).toMatchObject({exit: 0, result: {ok: true, key: "alpha"}});
        expect(await sourcesOf(root)).toEqual([]);
        expect(await readdir(join(root, "plugin-sources", "markets"))).toEqual([]);
        expect(await marketJson(["plugin", "market", "remove", "alpha", "--state-root", root])).toMatchObject({exit: 1, result: {ok: false, code: "market-missing"}});
    }, 90_000);

    it("add --key：按给出的公钥校验这个市场的签名；公钥写法不对、签名对不上都不写，对得上时连公钥一起记下", async () => {
        const market = fake();
        market.put("/alpha.json", {body: index("alpha")});
        const signer = generateSigningKey();
        market.sign("/alpha.json", {format: NEUROBOOK_PROFILE.marketSignature, privateKeyPem: signer.privateKeyPem});
        const root = nextRoot();
        await writeMirrors(root, market);
        const add = (key: string) => json(["plugin", "market", "add", "https://market.example/alpha.json", "--key", key, "--yes", "--state-root", root]);

        expect(await add("ed25519:abc")).toMatchObject({exit: 1, result: {ok: false, code: "public-key-invalid"}});
        expect(await add(generateSigningKey().publicKey.text)).toMatchObject({exit: 1, result: {ok: false, code: "index-signature-invalid"}});
        expect(await stat(join(root, "plugin-sources", "markets.json")).then(() => "exists", () => "missing")).toBe("missing");

        expect(await add(signer.publicKey.text)).toMatchObject({exit: 0, result: {ok: true, market: {key: "alpha", state: "fresh"}}});
        expect(await sourcesOf(root)).toMatchObject([{key: "alpha", publicKey: signer.publicKey.text}]);
    }, 90_000);

    it("refresh 有成功也有失败：任一市场失败就以 1 退出，码取第一个失败的，结果仍逐个列出；只刷新好的那个以 0 退出", async () => {
        const market = fake();
        market.put("/alpha.json", {body: index("alpha")});
        market.put("/beta.json", {body: index("beta")});
        const root = nextRoot();
        await writeMirrors(root, market);
        expect(await marketJson(["plugin", "market", "disable", "official", "--state-root", root])).toMatchObject({exit: 0});
        for (const name of ["alpha", "beta"]) expect(await marketJson(["plugin", "market", "add", `https://market.example/${name}.json`, "--yes", "--state-root", root])).toMatchObject({exit: 0});

        // alpha 的索引变成 500，beta 照常：刷新全部时一成一败。
        market.put("/alpha.json", {body: index("alpha"), status: 500});
        const mixed = await marketJson(["plugin", "market", "refresh", "--state-root", root]);
        expect(mixed).toMatchObject({exit: 1, result: {ok: false, code: "market-unreachable", results: [{key: "alpha", ok: false, code: "market-unreachable"}, {key: "beta", ok: true}]}});

        expect(await marketJson(["plugin", "market", "refresh", "beta", "--state-root", root])).toMatchObject({exit: 0, result: {ok: true, results: [{key: "beta", ok: true}]}});
        // 失败的 alpha 沿用旧缓存：列表里是旧副本，不是丢了。
        expect((await marketJson(["plugin", "market", "list", "--state-root", root])).result).toMatchObject({markets: [{key: "official"}, {key: "alpha", state: "stale", pluginCount: 1}, {key: "beta", state: "fresh"}]});
    }, 90_000);

    it("两个命令行同时添加同名市场：key 不撞", async () => {
        const market = fake();
        market.put("/one.json", {body: index("same")});
        market.put("/two.json", {body: index("same")});
        const root = nextRoot();
        await writeMirrors(root, market);
        const [first, second] = await Promise.all(["one", "two"].map((name) => json(["plugin", "market", "add", `https://market.example/${name}.json`, "--yes", "--state-root", root])));
        expect([first!.exit, second!.exit]).toEqual([0, 0]);
        expect((await sourcesOf(root)).map((each) => each.key).sort()).toEqual(["same", "same-2"]);
    }, 90_000);

    it("官方市场：环境变量接入后照常刷新；可停用启用，不能删", async () => {
        const market = fake();
        market.put("/official.json", {body: index("official")});
        const root = nextRoot();
        expect(await marketJson(["plugin", "market", "refresh", "--state-root", root])).toMatchObject({exit: 0, result: {ok: true, results: [{key: "official", kind: "updated", pluginCount: 1}]}});
        expect((await marketJson(["plugin", "market", "list", "--state-root", root])).result).toMatchObject({markets: [{key: "official", state: "fresh"}]});

        expect(await marketJson(["plugin", "market", "disable", "official", "--state-root", root])).toMatchObject({exit: 0, result: {ok: true, enabled: false}});
        expect((await marketJson(["plugin", "market", "list", "--state-root", root])).result).toMatchObject({markets: [{key: "official", enabled: false}]});
        expect(await marketJson(["plugin", "market", "refresh", "official", "--state-root", root])).toMatchObject({exit: 0, result: {results: [{kind: "disabled"}]}});
        expect(await marketJson(["plugin", "market", "enable", "official", "--state-root", root])).toMatchObject({exit: 0, result: {ok: true, enabled: true}});
        expect(await marketJson(["plugin", "market", "remove", "official", "--state-root", root])).toMatchObject({exit: 1, result: {ok: false, code: "market-official"}});
        expect(await marketJson(["plugin", "market", "disable", "other", "--state-root", root])).toMatchObject({exit: 2, result: {ok: false, code: "usage"}});
    }, 90_000);
    /** 一份索引：每个插件（id 到版本列表）的包都是真实的 zip，放在假市场上，下载地址经镜像表指回来。 */
    const withPackages = (market: FakeMarket, path: string, name: string, plugins: Record<string, string[]>): void => {
        market.put(path, {body: index(name, {plugins: Object.entries(plugins).map(([id, versions]) => ({id, displayName: id, versions: versions.map((version) => publish(NEUROBOOK_PROFILE, market, name, id, version))}))})});
    };
    const writeInstallMirrors = async (root: string, market: FakeMarket): Promise<void> => {
        await mkdir(root, {recursive: true});
        const to = `${market.origin}/`;
        await writeFile(join(root, "settings.json"), JSON.stringify({"nbook.network/proxyMode": "direct", "nbook.plugins/mirrors": ["market.example", "pkg.example"].map((host) => ({from: `https://${host}/`, to}))}));
    };

    it("plugin install <id>：官方市场有就装官方的（预览写明市场，不要 --yes）；官方没有而第三方有，没有 --yes 以 2 退出，加了才装；多个第三方有时歧义", async () => {
        const market = fake();
        withPackages(market, "/official.json", "official", {"example.official-demo": ["1.0.0"]});
        withPackages(market, "/one.json", "one", {"example.third-demo": ["1.0.0"], "example.both": ["1.0.0"]});
        withPackages(market, "/two.json", "two", {"example.both": ["2.0.0"]});
        const root = nextRoot();
        await writeInstallMirrors(root, market);
        const env = {...market.officialEnv(NEUROBOOK_PROFILE, `${market.origin}/official.json`), [PLUGIN_SOURCES_TEST_ENV]: "1"};
        for (const name of ["one", "two"]) expect((await marketJson(["plugin", "market", "add", `https://market.example/${name}.json`, "--yes", "--state-root", root], env)).exit).toBe(0);

        const official = await marketJson(["plugin", "install", "example.official-demo", "--state-root", root], env);
        expect(official).toMatchObject({exit: 0, result: {ok: true, plugin: {id: "example.official-demo"}, preview: {market: {key: "official", official: true}, origin: {kind: "market"}}}});

        const asked = await marketJson(["plugin", "install", "example.third-demo", "--state-root", root], env);
        expect(asked).toMatchObject({exit: 2, result: {ok: false, code: "confirmation-required", preview: {market: {key: "one", official: false}}}});
        expect(thirdParty((await marketJson(["plugin", "list", "--state-root", root], env)).result).map((plugin) => plugin.id)).toEqual(["example.official-demo"]);
        expect(await marketJson(["plugin", "install", "example.third-demo", "--yes", "--state-root", root], env)).toMatchObject({exit: 0, result: {ok: true, plugin: {id: "example.third-demo"}}});

        expect(await marketJson(["plugin", "install", "example.both", "--state-root", root], env)).toMatchObject({exit: 1, result: {ok: false, code: "source-ambiguous"}});
        expect(await marketJson(["plugin", "install", "two:example.both", "--state-root", root], env)).toMatchObject({exit: 0, result: {ok: true, plugin: {id: "example.both", version: "2.0.0"}}});
    }, 120_000);

    it("plugin search：只读本地缓存不联网；排序、已装与不兼容有标注；--limit 截断并给出总数；--limit 不合格以 2 退出", async () => {
        const market = fake();
        withPackages(market, "/official.json", "official", {"example.notes-official": ["1.0.0"], "example.zzz": ["1.0.0"]});
        market.put("/one.json", {body: index("one", {plugins: [
            {id: "example.notes-third", displayName: "Notes third", versions: [publish(NEUROBOOK_PROFILE, market, "one", "example.notes-third", "1.0.0")]},
            {id: "example.future", displayName: "Notes future", versions: [publish(NEUROBOOK_PROFILE, market, "one", "example.future", "9.0.0", {item: {engines: {neurobook: "^99.0.0"}}})]},
        ]})});
        const root = nextRoot();
        await writeInstallMirrors(root, market);
        const env = {...market.officialEnv(NEUROBOOK_PROFILE, `${market.origin}/official.json`), [PLUGIN_SOURCES_TEST_ENV]: "1"};

        // 还没有缓存：不联网，也不是失败。
        expect(await marketJson(["plugin", "search", "notes", "--state-root", root], env)).toMatchObject({exit: 0, result: {ok: true, total: 0, items: []}});
        expect(market.requests).toEqual([]);

        expect((await marketJson(["plugin", "market", "add", "https://market.example/one.json", "--yes", "--state-root", root], env)).exit).toBe(0);
        expect((await marketJson(["plugin", "market", "refresh", "official", "--state-root", root], env)).exit).toBe(0);
        const requests = market.requests.length;

        const found = await marketJson(["plugin", "search", "NOTES", "--state-root", root], env);
        expect(found).toMatchObject({exit: 0, result: {ok: true, total: 3}});
        const items = (found.result as {items: Array<{id: string; market: {key: string; official: boolean}; latest: {version: string} | null; newestIncompatible: {version: string} | null; installed: unknown}>}).items;
        // 显示名以 notes 开头的两项（前缀）在前，id 里含有 notes 的官方那项在后。
        expect(items.map((item) => `${item.market.key}:${item.id}`)).toEqual(["one:example.future", "one:example.notes-third", "official:example.notes-official"]);
        expect(items[0]).toMatchObject({latest: null, newestIncompatible: {version: "9.0.0"}});
        expect(market.requests.length).toBe(requests);

        expect(await marketJson(["plugin", "install", "example.notes-official", "--state-root", root], env)).toMatchObject({exit: 0, result: {ok: true}});
        const afterInstall = (await marketJson(["plugin", "search", "notes-official", "--state-root", root], env)).result as {items: Array<{installed: unknown}>};
        // 没有运行中的服务端时列表就是下次启动的样子（见 plugin list），所以没有待生效的变化。
        expect(afterInstall.items[0]!.installed).toEqual({version: "1.0.0", pending: [], fromThisMarket: true});

        const limited = await marketJson(["plugin", "search", "", "--limit", "1", "--state-root", root], env);
        expect(limited).toMatchObject({exit: 0, result: {ok: true, total: 4}});
        expect((limited.result as {items: unknown[]}).items).toHaveLength(1);
        for (const bad of ["0", "201", "x", "1.5"]) expect(await marketJson(["plugin", "search", "notes", "--limit", bad, "--state-root", root], env)).toMatchObject({exit: 2, result: {ok: false, code: "usage"}});
    }, 120_000);

    it("封禁：market refresh 把命中已装插件的封禁记为待通知，列表标出，被封禁的版本装不上；撤销后待通知删掉", async () => {
        const market = fake();
        const publishIndex = (bans: unknown[]): void => market.put("/official.json", {body: index("official", {blocked: bans, plugins: [{id: "example.official-demo", displayName: "Demo", versions: [publish(NEUROBOOK_PROFILE, market, "official", "example.official-demo", "1.0.0")]}]})});
        publishIndex([]);
        const root = nextRoot();
        await writeInstallMirrors(root, market);
        const env = {...market.officialEnv(NEUROBOOK_PROFILE, `${market.origin}/official.json`), [PLUGIN_SOURCES_TEST_ENV]: "1"};
        expect(await marketJson(["plugin", "install", "example.official-demo", "--state-root", root], env)).toMatchObject({exit: 0, result: {ok: true}});
        const noticesOf = async (): Promise<Array<{id: string; market: string; reason: string; ackedAt: number | null}>> => (JSON.parse(await readFile(join(root, "plugin-sources", "ban-notices.json"), "utf8")) as {items: Array<{id: string; market: string; reason: string; ackedAt: number | null}>}).items;

        publishIndex([{id: "example.official-demo", versions: "*", reason: "有漏洞", at: "2026-12-08"}]);
        expect(await marketJson(["plugin", "market", "refresh", "--state-root", root], env)).toMatchObject({exit: 0, result: {ok: true}});
        expect(await noticesOf()).toMatchObject([{id: "example.official-demo", market: "official", reason: "有漏洞", ackedAt: null}]);
        const listed = (await marketJson(["plugin", "list", "--state-root", root], env)).result as {plugins: Array<{id: string; banned?: unknown; notLoaded?: {code: string} | null}>};
        expect(listed.plugins.find((plugin) => plugin.id === "example.official-demo")).toMatchObject({banned: [{market: "official", reason: "有漏洞"}], notLoaded: {code: "banned"}});
        // 被封禁的版本装不上。
        expect(await marketJson(["plugin", "install", "example.official-demo@1.0.0", "--state-root", root], env)).toMatchObject({exit: 1, result: {ok: false, code: "plugin-banned"}});

        publishIndex([]);
        expect(await marketJson(["plugin", "market", "refresh", "--state-root", root], env)).toMatchObject({exit: 0, result: {ok: true}});
        expect(await noticesOf()).toEqual([]);
    }, 120_000);
});
