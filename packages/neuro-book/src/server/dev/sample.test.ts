/**
 * 开发模式的样例作品（w00022 t18；w00039 t46 起是星瑕）：真实临时目录与真实登记表上的首次生成、沿用、修复与重建、拒绝写入的
 * 情形、取消后不再写，以及与其它登记并发；再用真实后端子进程确认放样例不拖住就绪、卡住时按截止报告、停止不被它拖住。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {constants} from "node:fs";
import {mkdir, open, readdir, readFile, realpath, rm, stat, symlink, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {PROJECT_IDENTITY_FILE, readProjectIdentity} from "../projects/identity";
import {createProjectRegistry, PROJECT_REGISTRY_FILE} from "../projects/registry";
import type {ProjectRegistry} from "../projects/registry";
import {DEV_SAMPLE_DIRECTORY, DEV_SAMPLE_PARENT, seedDevSample} from "./sample";
import type {DevSampleResult} from "./sample";

const SERVER_FIXTURE = join(import.meta.dir, "..", "testing", "fixture-entry.ts");
/** 星瑕第 1 章的正文文件（活页夹里按编号与标题命名）。 */
const FIRST_CHAPTER = join("manuscripts.binder", "00001-好哥哥真难当.md");

let tmp = "";
let counter = 0;

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-dev", "dev-sample");
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

interface Workspace {
    /** 扮演包目录：样例放在它下面的 `.dev-sample/`。 */
    readonly packageRoot: string;
    readonly stateRoot: string;
    readonly registry: ProjectRegistry;
    readonly sampleDir: string;
    seed(signal?: AbortSignal): Promise<DevSampleResult>;
    registryText(): Promise<string | null>;
}

async function workspace(options: {readonly stateRoot?: (packageRoot: string) => string} = {}): Promise<Workspace> {
    counter += 1;
    const packageRoot = await realpath(await mkdirp(join(tmp, `case-${String(counter)}`, "package")));
    const stateRoot = options.stateRoot?.(packageRoot) ?? join(packageRoot, ".dev-state");
    const registry = createProjectRegistry({stateRoot, cwd: packageRoot});
    return {
        packageRoot,
        stateRoot,
        registry,
        sampleDir: join(packageRoot, DEV_SAMPLE_PARENT, DEV_SAMPLE_DIRECTORY),
        seed: (signal = new AbortController().signal) => seedDevSample(registry, {stateRoot, packageRoot, signal}),
        registryText: () => readFile(join(stateRoot, PROJECT_REGISTRY_FILE), "utf8").catch((error: unknown) => {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
            throw error;
        }),
    };
}

async function mkdirp(path: string): Promise<string> {
    await mkdir(path, {recursive: true});
    return path;
}

function succeeded(result: DevSampleResult): Extract<DevSampleResult, {ok: true}> {
    if (!result.ok) throw new Error(`期望放好样例，得到：${result.reason}`);
    return result;
}

async function exists(path: string): Promise<boolean> {
    try {
        await readdir(path);
        return true;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
        throw error;
    }
}

async function fileExists(path: string): Promise<boolean> {
    try {
        return (await stat(path)).isFile();
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
        throw error;
    }
}

async function identityId(path: string): Promise<string | null> {
    const identity = await readProjectIdentity(path);
    return identity.status === "found" ? identity.id : null;
}

/** 生成的星瑕能用：标题、第 1 章正文与世界日志都在。 */
async function expectXingxia(dir: string): Promise<void> {
    expect(await readFile(join(dir, ".nbook", "project.json"), "utf8")).toContain("星瑕");
    expect(await fileExists(join(dir, FIRST_CHAPTER))).toBe(true);
    expect((await readdir(join(dir, ".nbook", "world", "log"))).length).toBeGreaterThan(0);
}

describe("放样例作品", () => {
    it("首次：在 .dev-sample/xingxia 生成星瑕、登记为 xingxia，打开路径是 /?project=xingxia", async () => {
        const w = await workspace();
        const result = succeeded(await w.seed());
        expect(result.openPath).toBe("/?project=xingxia");
        expect(result.project).toMatchObject({name: "xingxia", path: w.sampleDir});
        const listed = await w.registry.list();
        expect(listed.ok && listed.value).toEqual([result.project]);
        expect(await identityId(w.sampleDir)).toBe(result.project.id);
        await expectXingxia(w.sampleDir);
    });

    it("再次：沿用同一部作品，不改登记表，不重新生成；改过、删掉的文件都照现在的样子", async () => {
        const w = await workspace();
        const first = succeeded(await w.seed());
        const registryBefore = await w.registryText();
        await writeFile(join(w.sampleDir, FIRST_CHAPTER), "我改过的第一章\n");
        const second = succeeded(await w.seed());
        expect(second.project).toEqual(first.project);
        expect(await w.registryText()).toBe(registryBefore);
        expect(await readFile(join(w.sampleDir, FIRST_CHAPTER), "utf8")).toBe("我改过的第一章\n");
    });

    it("身份文件缺失：按登记表里的 id 修复，仍是同一部作品", async () => {
        const w = await workspace();
        const first = succeeded(await w.seed());
        await rm(join(w.sampleDir, PROJECT_IDENTITY_FILE));
        const second = succeeded(await w.seed());
        expect(second.project).toEqual(first.project);
        expect(await identityId(w.sampleDir)).toBe(first.project.id);
    });

    for (const linked of [false, true]) {
        it(`目录被删${linked ? "（.dev-sample 是指向别处的符号链接，只删了链接目标里的样例）" : ""}：按原 id 重新生成，登记表不多出一项`, async () => {
            const w = await workspace();
            if (linked) {
                const external = await mkdirp(join(w.packageRoot, "..", "external-samples"));
                await symlink(external, join(w.packageRoot, DEV_SAMPLE_PARENT));
            }
            const first = succeeded(await w.seed());
            if (linked) expect(first.project.path).toBe(join(w.packageRoot, "..", "external-samples", DEV_SAMPLE_DIRECTORY));
            await rm(linked ? first.project.path : join(w.packageRoot, DEV_SAMPLE_PARENT), {recursive: true});
            const second = succeeded(await w.seed());
            expect(second.project).toEqual(first.project);
            expect(await identityId(w.sampleDir)).toBe(first.project.id);
            await expectXingxia(w.sampleDir);
            const listed = await w.registry.list();
            expect(listed.ok && listed.value).toEqual([first.project]);
        });
    }

    it("目录还在、登记表丢了（换了状态根）：接回原来的目录，沿用它的 id，不重新生成", async () => {
        const w = await workspace();
        const first = succeeded(await w.seed());
        await writeFile(join(w.sampleDir, FIRST_CHAPTER), "我改过的第一章\n");
        await rm(w.stateRoot, {recursive: true});
        const second = succeeded(await w.seed());
        expect(second.project.id).toBe(first.project.id);
        expect(second.project.path).toBe(w.sampleDir);
        expect(await readFile(join(w.sampleDir, FIRST_CHAPTER), "utf8")).toBe("我改过的第一章\n");
    });

    for (const [label, stateRoot] of [["包目录本身", (root: string) => root], [".dev-sample", (root: string) => join(root, DEV_SAMPLE_PARENT)]] as const) {
        it(`状态根设为${label}：报失败，不建样例目录、不写登记表`, async () => {
            const w = await workspace({stateRoot});
            const result = await w.seed();
            expect(result.ok).toBe(false);
            expect(await exists(w.sampleDir)).toBe(false);
            expect(await w.registryText()).toBeNull();
        });

        it(`已有的样例在登记表搬到状态根为${label}之后再放：报失败，登记表不动`, async () => {
            const w = await workspace({stateRoot});
            const elsewhere = join(w.packageRoot, "..", "first-state");
            succeeded(await seedDevSample(createProjectRegistry({stateRoot: elsewhere, cwd: w.packageRoot}), {stateRoot: elsewhere, packageRoot: w.packageRoot, signal: new AbortController().signal}));
            const table = await readFile(join(elsewhere, PROJECT_REGISTRY_FILE), "utf8");
            await mkdir(w.stateRoot, {recursive: true});
            await writeFile(join(w.stateRoot, PROJECT_REGISTRY_FILE), table);
            const result = await w.seed();
            expect(result.ok).toBe(false);
            expect(await w.registryText()).toBe(table);
        });
    }

    it("登记表损坏：报失败，登记表原样不动，也不建样例目录", async () => {
        const w = await workspace();
        await mkdir(w.stateRoot, {recursive: true});
        await writeFile(join(w.stateRoot, PROJECT_REGISTRY_FILE), "{坏掉的");
        const result = await w.seed();
        expect(result.ok).toBe(false);
        expect(await w.registryText()).toBe("{坏掉的");
        expect(await exists(w.sampleDir)).toBe(false);
    });

    it("身份文件损坏或 id 对不上：报失败，不覆盖身份文件", async () => {
        const w = await workspace();
        succeeded(await w.seed());
        const file = join(w.sampleDir, PROJECT_IDENTITY_FILE);
        for (const text of ["不是 JSON", `${JSON.stringify({schema: 1, id: crypto.randomUUID()})}\n`]) {
            await writeFile(file, text);
            expect((await w.seed()).ok).toBe(false);
            expect(await readFile(file, "utf8")).toBe(text);
        }
    });

    it("短名 xingxia 已是用户的另一部作品：不动它，样例另取短名，打开路径随登记表给的短名", async () => {
        const w = await workspace();
        const own = await mkdirp(join(w.packageRoot, "books", "xingxia"));
        const registered = await w.registry.register(own);
        expect(registered.ok && registered.project.name).toBe("xingxia");
        const result = succeeded(await w.seed());
        expect(result.project.name).toBe("xingxia-2");
        expect(result.openPath).toBe("/?project=xingxia-2");
        expect(await readdir(own)).toEqual([".nbook"]);
    });

    it("取消之后不再写：一开始就取消什么都不建；读完登记表时取消就不生成、不登记", async () => {
        const w = await workspace();
        const aborted = new AbortController();
        aborted.abort();
        expect((await w.seed(aborted.signal)).ok).toBe(false);
        expect(await exists(join(w.packageRoot, DEV_SAMPLE_PARENT))).toBe(false);
        expect(await w.registryText()).toBeNull();

        // 登记表本身是真的；在读完登记表的那一刻取消，模拟截止恰好落在开始生成之前。
        const later = new AbortController();
        const registry: ProjectRegistry = {
            ...w.registry,
            list: async () => {
                const listed = await w.registry.list();
                later.abort();
                return listed;
            },
        };
        const result = await seedDevSample(registry, {stateRoot: w.stateRoot, packageRoot: w.packageRoot, signal: later.signal});
        expect(result).toEqual({ok: false, reason: "样例任务已取消"});
        expect(await exists(w.sampleDir)).toBe(false);
        expect(await w.registryText()).toBeNull();
    });

    it("卡在登记内部时取消：卡住的那次读取返回之后，不再写登记表", async () => {
        const w = await workspace();
        // 样例目录已在、登记表里还没有它，放样例要走登记；身份文件是没有写端的 FIFO，登记读它时卡住。
        await mkdir(join(w.sampleDir, ".nbook"), {recursive: true});
        const fifo = join(w.sampleDir, PROJECT_IDENTITY_FILE);
        expect(Bun.spawnSync(["mkfifo", fifo]).exitCode).toBe(0);
        const controller = new AbortController();
        const seeding = w.seed(controller.signal);
        // 非阻塞地打开写端：还没有读端时报 ENXIO；打开成功，说明登记正在读这个身份文件。
        const writer = await waitUntil("登记打开身份文件读取", () => open(fifo, constants.O_WRONLY | constants.O_NONBLOCK).catch((error: unknown) => {
            if ((error as NodeJS.ErrnoException).code === "ENXIO") return null;
            throw error;
        }));
        controller.abort();
        // 放行的是一份合法身份：没有取消的话，登记接着就会把它写进登记表。
        await writer.writeFile(`${JSON.stringify({schema: 1, id: crypto.randomUUID()})}\n`);
        await writer.close();
        expect(await seeding).toEqual({ok: false, reason: "样例任务已取消"});
        expect(await w.registryText()).toBeNull();
        expect(await readdir(w.sampleDir)).toEqual([".nbook"]);
    });

    it("与其它登记先后、并发：都经同一个登记表实例，两项都保留", async () => {
        const w = await workspace();
        const before = await mkdirp(join(w.packageRoot, "books", "before"));
        const during = await mkdirp(join(w.packageRoot, "books", "during"));
        expect((await w.registry.register(before)).ok).toBe(true);
        const [seeded, registered] = await Promise.all([w.seed(), w.registry.register(during)]);
        succeeded(seeded);
        expect(registered.ok).toBe(true);
        const listed = await w.registry.list();
        expect(listed.ok && listed.value.map((project) => project.name).sort()).toEqual(["before", "during", "xingxia"]);
    });
});

describe("后端进程里放样例（真实子进程）", () => {
    const children = new Set<{readonly exited: Promise<number | null>; kill(): void}>();

    afterEach(async () => {
        for (const child of children) {
            child.kill();
            await child.exited;
        }
        children.clear();
    });

    async function spawnServer(packageRoot: string, stateRoot: string, env: Record<string, string> = {}) {
        const child = Bun.spawn(["bun", SERVER_FIXTURE, "--stop-stdin"], {
            env: {...process.env, NBOOK_STATE_ROOT: stateRoot, NBOOK_PORT: "0", NBOOK_RPC_PORT: "0", NBOOK_TEST_PLUGINS: "", NBDEV_SAMPLE: "1", NBOOK_TEST_SAMPLE_ROOT: packageRoot, ...env},
            stdin: "pipe",
            stdout: "pipe",
            stderr: "pipe",
        });
        const exited = child.exited.then(() => child.exitCode);
        children.add({exited, kill: () => child.kill("SIGKILL")});
        let output = "";
        for (const stream of [child.stdout, child.stderr]) {
            void (async () => {
                for await (const chunk of stream.pipeThrough(new TextDecoderStream())) output += chunk;
            })();
        }
        const waitFor = (pattern: RegExp) => waitUntil(`后端输出 ${String(pattern)}`, () => pattern.exec(output), {timeoutMs: 15_000});
        return {
            waitFor,
            output: () => output,
            exited,
            stop: () => {
                child.stdin.write("stop\n");
                child.stdin.flush();
            },
        };
    }

    it("就绪之后报告 open-path，打开路径指向登记好的样例", async () => {
        const w = await workspace();
        const server = await spawnServer(w.packageRoot, w.stateRoot);
        const url = (await server.waitFor(/^Listening on (\S+)/mu))[1] as string;
        expect((await fetch(new URL("/api/runtime/health", url))).status).toBe(200);
        expect((await server.waitFor(/^\[dev\] open-path (\S+)$/mu))[1]).toBe("/?project=xingxia");
        const listed = await w.registry.list();
        expect(listed.ok && listed.value.map((project) => project.path)).toEqual([w.sampleDir]);
        server.stop();
        expect(await server.exited).toBe(0);
    }, 30_000);

    it("样例卡住时 health 照样 200，到截止报 sample-failed；停止不被卡住的任务拖住，以 0 退出", async () => {
        const w = await workspace();
        await mkdir(w.stateRoot, {recursive: true});
        // 登记表是一个没有写端的 FIFO：读它会一直挂着，样例的第一步就卡住。
        expect(Bun.spawnSync(["mkfifo", join(w.stateRoot, PROJECT_REGISTRY_FILE)]).exitCode).toBe(0);
        const server = await spawnServer(w.packageRoot, w.stateRoot, {NBOOK_TEST_SAMPLE_TIMEOUT_MS: "300", NBOOK_TEST_SAMPLE_STOP_MS: "200"});
        const url = (await server.waitFor(/^Listening on (\S+)/mu))[1] as string;
        expect((await fetch(new URL("/api/runtime/health", url))).status).toBe(200);
        await server.waitFor(/^\[dev\] sample-failed 超时/mu);
        expect(server.output()).not.toContain("[dev] open-path");
        server.stop();
        expect(await server.exited).toBe(0);
        await server.waitFor(/sample-abandoned/u);
    }, 30_000);
});
