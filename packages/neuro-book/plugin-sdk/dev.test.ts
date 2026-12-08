/**
 * `nbooke dev`（docs/specs/runtime/plugin-api.md 的“作者工具”，验收场景 13）：生成的 SDK 包里的 `cli.js`、PATH 上真实的
 * `nbook`（`src/cli/testing/build-cli.ts` 构建的命令行，用一个包装脚本放到 PATH 上）、真实的 `nbook start` 监管与 77 退出，
 * 不用替身。每个用例一个作者目录，开发状态根是作者目录里的 `.nbook-dev`（缺省）。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import type {Subprocess} from "bun";
import {chmod, mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {buildCli} from "../src/cli/testing/build-cli";
import {writeWorkPlugin} from "../src/cli/testing/work-plugin";
import {compareVersions} from "../src/plugin-platform/shared/versions";
import {claimNeuroBook, queryNeuroBook} from "../src/server/instance";
import type {InstanceInfo} from "../src/server/instance";

import {authorDirectory, cliOf} from "./testing/author";
import {builtSdk} from "./testing/sdk";

let tmp = "";
let tarball = "";
let bin = "";
let web = "";
/** 本用例起的进程：断言失败时 `afterEach` 结束还活着的。 */
const spawned = new Set<Subprocess>();
/** 本用例用过的开发状态根：`nbooke dev` 自己起的实例不在 `spawned` 里，收尾时按状态根上的认领找到并结束。 */
const stateRoots = new Set<string>();

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-sdk", "dev");
    tarball = (await builtSdk()).tarball;
    const built = await buildCli(tmp);
    web = built.web;
    // PATH 上的 `nbook`：与应用包装好之后 `bun add -g` 放到 PATH 上的命令同一个入口。
    bin = join(tmp, "bin");
    await mkdir(bin, {recursive: true});
    await writeFile(join(bin, "nbook"), `#!/bin/sh\nexec "${process.execPath}" "${built.nbook}" "$@"\n`);
    await chmod(join(bin, "nbook"), 0o755);
}, 240_000);

const alive = (pid: number): boolean => {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
};

/** 一个进程的父进程号（POSIX 的 `ps`）；进程不在了为 undefined。 */
function parentOf(pid: number): number | undefined {
    const ppid = Number(Bun.spawnSync(["ps", "-o", "ppid=", "-p", String(pid)], {stdout: "pipe"}).stdout.toString().trim());
    return Number.isInteger(ppid) && ppid > 0 ? ppid : undefined;
}

afterEach(async () => {
    // 先结束 nbooke 与手动起的进程：nbooke 起的实例随它的结束一起收掉（owned-process 的宿主断开），不依赖用例走到末尾的 Ctrl-C。
    for (const child of spawned) {
        if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
        await child.exited;
    }
    spawned.clear();
    // 状态根上还有实例（用例中途失败，或这条收口本身坏了）：等它退出，等不到就按认领里的 pid 结束，不留进程占着端口与状态根。
    for (const stateRoot of stateRoots) {
        const gone = await waitUntil("状态根上的实例退出", async () => ((await queryNeuroBook(stateRoot)).state === "none" ? true : undefined), {timeoutMs: 40_000, intervalMs: 200}).catch(() => false);
        if (gone !== true) {
            const found = await queryNeuroBook(stateRoot);
            if (found.state === "running") process.kill(found.instance.pid, "SIGKILL");
        }
    }
    stateRoots.clear();
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

/** 作者目录里的命令的环境：主目录换成临时目录，`nbook` 在 PATH 上（`withNbook` 为假时不在，`bun` 用绝对路径起所以不受影响）。 */
function env(withNbook = true): Record<string, string> {
    const base: Record<string, string | undefined> = {...process.env};
    for (const name of Object.keys(base)) {
        if (name.startsWith("NBOOK_") || name.startsWith("SSH_") || name === "XDG_DATA_HOME" || name === "NEURO_BOOK_SAFE_MODE") delete base[name];
    }
    Object.assign(base, {HOME: join(tmp, "home"), NBOOK_WEB_ROOT: web, ...(withNbook ? {PATH: `${bin}:${process.env.PATH ?? ""}`} : {PATH: join(tmp, "empty-path")})});
    return Object.fromEntries(Object.entries(base).filter((entry): entry is [string, string] => entry[1] !== undefined));
}

/** 目录名就是插件名（`create .` 从它推导），所以每个用例用自己的名字、不加序号。 */
async function newAuthor(name: string): Promise<string> {
    const author = await authorDirectory(join(tmp, name), tarball);
    const created = Bun.spawnSync([process.execPath, cliOf(author), "create", "."], {cwd: author, stdout: "pipe", stderr: "pipe"});
    if (created.exitCode !== 0) throw new Error(`create 失败：${created.stderr.toString()}`);
    return author;
}

interface Dev {
    readonly process: Subprocess;
    /** 到目前为止两路输出合在一起的全文（标准输出与标准错误按到达顺序）。 */
    readonly output: () => string;
    readonly exit: Promise<number | null>;
}

function startDev(author: string, options: {readonly withNbook?: boolean; readonly args?: ReadonlyArray<string>} = {}): Dev {
    const stateRootArg = options.args?.indexOf("--state-root") ?? -1;
    stateRoots.add(stateRootArg >= 0 ? resolve(author, options.args![stateRootArg + 1]!) : join(author, ".nbook-dev"));
    const child = Bun.spawn([process.execPath, cliOf(author), "dev", "--no-open", ...(options.args ?? [])], {cwd: author, env: env(options.withNbook ?? true), stdin: "ignore", stdout: "pipe", stderr: "pipe"});
    spawned.add(child);
    let output = "";
    for (const stream of [child.stdout, child.stderr]) {
        void (async () => {
            for await (const chunk of stream.pipeThrough(new TextDecoderStream())) output += chunk;
        })();
    }
    return {process: child, output: () => output, exit: child.exited};
}

/** 状态根上已就绪的实例。 */
async function readyInstance(stateRoot: string): Promise<InstanceInfo | undefined> {
    const found = await queryNeuroBook(stateRoot);
    return found.state === "running" && found.instance.status === "ready" ? found.instance : undefined;
}

/** 实例本次启动里加载的某个插件的版本。 */
const loadedVersion = (instance: InstanceInfo, id: string): string | undefined => instance.plugins?.items.find((item) => item.id === id)?.version;

/** 用 `nbook plugin list --json` 读登记表里这个插件的目标版本：有待生效的升级时是升级的版本，否则是当前版本。 */
function registeredVersion(stateRoot: string, id: string): string | undefined {
    const listed = Bun.spawnSync([join(bin, "nbook"), "plugin", "list", "--state-root", stateRoot, "--json"], {env: env(), stdout: "pipe"});
    const body = JSON.parse(listed.stdout.toString()) as {plugins: Array<{id: string; version: string; pending: Array<{kind: string; version?: string}>}>};
    const plugin = body.plugins.find((item) => item.id === id);
    return plugin?.pending.find((change) => change.kind === "upgrade")?.version ?? plugin?.version;
}

const LONG = {timeoutMs: 90_000, intervalMs: 100} as const;

/** 改视图用的消息目录里的一句话：构建出的产物变了，登记的开发版本也随之更新。 */
async function editView(author: string, label: string): Promise<void> {
    const file = join(author, "locales/zh-CN.json");
    await writeFile(file, (await readFile(file, "utf8")).replace(/"sayHello": "[^"]*"/u, `"sayHello": "${label}"`));
}

/** 等 `output()` 里在 `mark` 之后出现 `text`。 */
const outputAfter = (dev: Dev, mark: number, text: string) => waitUntil(`输出里出现“${text}”`, () => (dev.output().slice(mark).includes(text) ? true : undefined), LONG);

describe("nbooke dev（plugin-api 场景 13）", () => {
    it("第一次就构建、安装并起实例；改动源文件后登记表里是更新的开发版本、实例换了 pid；构建失败时打印问题、继续监视；Ctrl-C 后自己起的实例也停了", async () => {
        const author = await newAuthor("loop");
        const stateRoot = join(author, ".nbook-dev");
        const id = "my.loop";
        const dev = startDev(author);

        const first = await waitUntil("开发状态根上有就绪的实例", () => readyInstance(stateRoot), LONG);
        const firstVersion = loadedVersion(first, id)!;
        expect(firstVersion).toMatch(/^0\.1\.0\+dev\./u);
        expect(registeredVersion(stateRoot, id)).toBe(firstVersion);

        // 改视图文字：重新构建、安装（升级）、重启；实例换了 pid，加载的是新的开发版本。
        let mark = dev.output().length;
        await editView(author, "再打个招呼");
        const second = await waitUntil("实例换成新 pid", async () => {
            const instance = await readyInstance(stateRoot);
            return instance !== undefined && instance.pid !== first.pid ? instance : undefined;
        }, LONG);
        const secondVersion = loadedVersion(second, id)!;
        expect(compareVersions(secondVersion, firstVersion)).toBeGreaterThan(0);
        expect(registeredVersion(stateRoot, id)).toBe(secondVersion);
        await outputAfter(dev, mark, "已重启");
        // 重启是原端口：同一个状态根上的实例地址不变。
        expect({url: second.url, rpcUrl: second.rpcUrl}).toEqual({url: first.url, rpcUrl: first.rpcUrl});

        // 构建失败：打印问题（带文件名），不退出、不碰实例。
        mark = dev.output().length;
        const good = await readFile(join(author, "plugin.ts"), "utf8");
        await writeFile(join(author, "plugin.ts"), "export const descriptor = ;\n");
        await outputAfter(dev, mark, "plugin.ts");
        expect(dev.process.exitCode).toBeNull();
        expect((await readyInstance(stateRoot))?.pid).toBe(second.pid);

        // 还在监视：改回去之后又构建、安装、重启。
        await writeFile(join(author, "plugin.ts"), good);
        const third = await waitUntil("修好之后实例再换 pid", async () => {
            const instance = await readyInstance(stateRoot);
            return instance !== undefined && instance.pid !== second.pid ? instance : undefined;
        }, LONG);
        expect(compareVersions(loadedVersion(third, id)!, secondVersion)).toBeGreaterThan(0);

        // Ctrl-C：只给 nbooke 发信号（不是整个进程组），自己起的实例也要有序停止。
        dev.process.kill("SIGINT");
        expect(await dev.exit).toBe(0);
        expect(await waitUntil("实例放下了状态根", async () => ((await queryNeuroBook(stateRoot)).state === "none" ? true : undefined), LONG)).toBe(true);
        expect(() => process.kill(third.pid, 0)).toThrow();
        expect(dev.output()).toContain("已停止");
    }, 300_000);

    it("有在跑的工作时不重启并给提示：新版本已装进登记表，实例与 pid 不变", async () => {
        const author = await newAuthor("busy");
        const stateRoot = join(author, ".nbook-dev");
        // 开发状态根里先装一个登记在跑的工作的插件：实例起来之后 `/api/runtime/work` 里有一项真实登记的工作。
        const source = await writeWorkPlugin(join(tmp, "work-source"), "busy-work", "整理第三章");
        const installed = Bun.spawnSync([join(bin, "nbook"), "plugin", "install", source, "--state-root", stateRoot, "--json"], {env: env(), stdout: "pipe"});
        expect(JSON.parse(installed.stdout.toString())).toMatchObject({ok: true});
        const dev = startDev(author);
        const first = await waitUntil("开发状态根上有就绪的实例", () => readyInstance(stateRoot), LONG);
        await waitUntil("插件登记了工作", async () => {
            const report = await (await fetch(new URL("/api/runtime/work", first.url!))).json() as {items: unknown[]};
            return report.items.length > 0 ? true : undefined;
        }, LONG);

        const mark = dev.output().length;
        await editView(author, "有人在忙");
        await outputAfter(dev, mark, "没有重启");
        expect(dev.output().slice(mark)).toContain("整理第三章");
        // 新版本已经装进登记表，实例没动：它加载的仍是旧版本。
        const instance = await readyInstance(stateRoot);
        expect(instance?.pid).toBe(first.pid);
        expect(compareVersions(registeredVersion(stateRoot, "my.busy")!, loadedVersion(first, "my.busy")!)).toBeGreaterThan(0);

        dev.process.kill("SIGINT");
        expect(await dev.exit).toBe(0);
    }, 300_000);

    it("开发状态根上已有实例：不另起，装完之后重启它；Ctrl-C 之后它还在运行", async () => {
        const author = await newAuthor("existing");
        const stateRoot = join(author, ".nbook-dev");
        stateRoots.add(stateRoot);
        const existing = Bun.spawn([join(bin, "nbook"), "start", "--state-root", stateRoot, "--port", "0", "--no-open", "--json"], {env: env(), stdin: "ignore", stdout: "ignore", stderr: "ignore"});
        spawned.add(existing);
        const first = await waitUntil("已有实例就绪", () => readyInstance(stateRoot), LONG);

        const dev = startDev(author);
        const second = await waitUntil("已有实例被重启", async () => {
            const instance = await readyInstance(stateRoot);
            return instance !== undefined && instance.pid !== first.pid && loadedVersion(instance, "my.existing") !== undefined ? instance : undefined;
        }, LONG);
        expect(dev.output()).not.toContain("启动 NeuroBook");
        expect(second.url).toBe(first.url);

        dev.process.kill("SIGINT");
        expect(await dev.exit).toBe(0);
        // 不是它起的，不碰：实例照常运行。
        expect((await readyInstance(stateRoot))?.pid).toBe(second.pid);
        existing.kill("SIGTERM");
        expect(await existing.exited).toBe(0);
    }, 300_000);

    it("实例还没就绪时又改了一次：装完之后等它就绪再请求重启（不是只留在登记表里）", async () => {
        const author = await newAuthor("pending-start");
        const stateRoot = join(author, ".nbook-dev");
        // 测试自己认领状态根并停在“启动中”：nbooke 起的 `nbook start` 看到它就等，实例迟迟不就绪，窗口是确定的。
        const claimed = await claimNeuroBook({stateRoot, kind: "product", report: () => undefined});
        if (!claimed.ok) throw new Error(claimed.reason);
        stateRoots.add(stateRoot);
        try {
            const dev = startDev(author);
            await outputAfter(dev, 0, "启动 NeuroBook");
            const mark = dev.output().length;
            await editView(author, "实例还在启动");
            await outputAfter(dev, mark, "等它就绪后重启");
            // 就绪（没有页面地址，命令不去取在跑的工作；这个认领没有接重启处理器，请求会被它以 not-ready 拒绝）：nbooke 在就绪之后确实发了重启请求。
            claimed.claim.publish({url: null, rpcUrl: "ws://127.0.0.1:2/", extra: {plugins: {safeMode: false, items: []}}});
            await outputAfter(dev, mark, "不接受重启（not-ready）");

            dev.process.kill("SIGINT");
            expect(await dev.exit).toBe(0);
        } finally {
            await claimed.claim.release();
        }
    }, 300_000);

    it("在跑的工作只有“取不到”的项目时：不重启，提示里也列出它们", async () => {
        const author = await newAuthor("failed-only");
        const stateRoot = join(author, ".nbook-dev");
        // 状态根上已有一个就绪的实例，它的在跑的工作汇总只有取不到的项目（真实的汇总在项目子进程应答不了时才有，这里直接给应答）。
        const work = Bun.serve({port: 0, hostname: "127.0.0.1", fetch: () => Response.json({items: [], failed: [{plugin: null, project: "book-7"}]})});
        const claimed = await claimNeuroBook({stateRoot, kind: "product", report: () => undefined});
        if (!claimed.ok) throw new Error(claimed.reason);
        stateRoots.add(stateRoot);
        try {
            claimed.claim.publish({url: work.url.href, rpcUrl: "ws://127.0.0.1:2/", extra: {plugins: {safeMode: false, items: []}}});
            const dev = startDev(author);
            await outputAfter(dev, 0, "没有重启：有工作在跑");
            await outputAfter(dev, 0, "项目 book-7");
            dev.process.kill("SIGINT");
            expect(await dev.exit).toBe(0);
        } finally {
            await claimed.claim.release();
            await work.stop(true);
        }
    }, 300_000);

    it("实例刚起时又改了一次：最终加载的是第二次构建的版本", async () => {
        const author = await newAuthor("starting");
        const stateRoot = join(author, ".nbook-dev");
        const dev = startDev(author);

        // 第一轮起了实例、还没就绪时再改一次：这一轮装完登记表后，实例若已读过登记表加载的就是旧版本，要靠“就绪后重启”补上。
        await outputAfter(dev, 0, "启动 NeuroBook");
        await editView(author, "启动窗口里改的");
        const builtVersions = await waitUntil("第二次构建完成", () => {
            const versions = [...dev.output().matchAll(/已构建 \S+@(\S+)/gu)].map((match) => match[1]!);
            return versions.length >= 2 ? versions : undefined;
        }, LONG);
        const latest = builtVersions.at(-1)!;
        expect(latest).not.toBe(builtVersions[0]!);
        const instance = await waitUntil("就绪的实例加载的是第二次构建的版本", async () => {
            const ready = await readyInstance(stateRoot);
            return ready !== undefined && loadedVersion(ready, "my.starting") === latest ? ready : undefined;
        }, LONG);
        expect(registeredVersion(stateRoot, "my.starting")).toBe(loadedVersion(instance, "my.starting"));

        dev.process.kill("SIGINT");
        expect(await dev.exit).toBe(0);
    }, 300_000);

    it("--state-root 在作者目录里：实例的日志与登记表写入不触发重新构建；一串改动合成一轮", async () => {
        const author = await newAuthor("inside-state");
        const stateRoot = join(author, "var", "state");
        const dev = startDev(author, {args: ["--state-root", stateRoot]});
        await waitUntil("开发状态根上有就绪的实例", () => readyInstance(stateRoot), LONG);
        const builds = (): number => (dev.output().match(/已构建 /gu) ?? []).length;
        expect(builds()).toBe(1);

        // 一串紧挨着的改动：去抖合成一轮，只构建、重启一次。
        let mark = dev.output().length;
        for (const label of ["一", "二", "三"]) await editView(author, `连改${label}`);
        await outputAfter(dev, mark, "已重启（pid");
        // nbooke 自己的“已重启（pid …）”，不是重启后的实例写的“NeuroBook 已重启。”（它可能先到）。
        // 再改一次当屏障：它的一轮也走完之后，构建总数是 1（第一次）+ 1（那串改动）+ 1（屏障）；状态根里的写入若触发了构建，数会多出来。
        mark = dev.output().length;
        await editView(author, "屏障");
        await outputAfter(dev, mark, "已重启（pid");
        expect(builds()).toBe(3);

        dev.process.kill("SIGINT");
        expect(await dev.exit).toBe(0);
    }, 300_000);

    it("nbooke dev 被 SIGKILL：它起的实例（nbook start 父进程与服务端）也退出，状态根放下", async () => {
        const author = await newAuthor("killed");
        const stateRoot = join(author, ".nbook-dev");
        const dev = startDev(author);
        const instance = await waitUntil("开发状态根上有就绪的实例", () => readyInstance(stateRoot), LONG);
        const supervisor = parentOf(instance.pid);
        expect(supervisor).toBeDefined();

        dev.process.kill("SIGKILL");
        await dev.exit;
        await waitUntil("实例的两层进程都退出了", () => (!alive(instance.pid) && !alive(supervisor!) ? true : undefined), LONG);
        expect((await queryNeuroBook(stateRoot)).state).toBe("none");
    }, 300_000);

    it("有序停止期间再收到一个信号：强制结束实例，以 130 退出", async () => {
        const author = await newAuthor("forced");
        const stateRoot = join(author, ".nbook-dev");
        const dev = startDev(author);
        const instance = await waitUntil("开发状态根上有就绪的实例", () => readyInstance(stateRoot), LONG);

        // 同一个信号在处理前再来会合并成一个：等第一次已经开始有序停止（日志有提示），再发第二次。
        dev.process.kill("SIGINT");
        await waitUntil("开始有序停止", () => (dev.output().includes("再按一次 Ctrl-C") ? true : undefined), {timeoutMs: 30_000, intervalMs: 5});
        dev.process.kill("SIGINT");
        expect(await dev.exit).toBe(130);
        await waitUntil("实例已结束", () => (!alive(instance.pid) ? true : undefined), LONG);
        expect(dev.output()).toContain("已强制停止");
    }, 300_000);

    it("第一轮还没走完就 Ctrl-C：以 0 退出，不起实例、不把被结束的命令报成失败", async () => {
        const author = await newAuthor("early-stop");
        const stateRoot = join(author, ".nbook-dev");
        const dev = startDev(author);
        await outputAfter(dev, 0, "监视");
        dev.process.kill("SIGINT");
        expect(await dev.exit).toBe(0);
        expect(dev.output()).not.toContain("失败");
        expect((await queryNeuroBook(stateRoot)).state).toBe("none");
    }, 120_000);

    it("找不到 nbook：以 1 退出，提示怎么安装", async () => {
        const author = await newAuthor("no-nbook");
        const dev = startDev(author, {withNbook: false});
        expect(await dev.exit).toBe(1);
        expect(dev.output()).toContain("bun add -g @notnotype/neuro-book");
    }, 120_000);
});
