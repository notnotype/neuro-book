/**
 * `nbook migrate`（docs/specs/runtime/cli.md 输出 29）：目标的解析、三种方式、状态根与 `--all`、`--json` 与退出码。命令在本进程里跑，
 * 输出接到缓冲；命令表、帮助与退出码另起真实进程核对。
 */

import {afterEach, beforeEach, describe, expect, test} from "bun:test";
import {appendFile, mkdir, readFile, realpath, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {claimNeuroBook} from "nbook/server/instance";
import {logBytes, logDir, openState, placeSample} from "nbook/server/project-migrations/convert-world/testing/worlds";
import {treeBytes} from "nbook/server/project-migrations/testing/tree";
import {createProjectRegistry} from "nbook/server/projects/registry";

import {migrate} from "./migrate";
import type {MigrateFlags} from "./migrate";
import {CliFailure, createOutput} from "./output";

let tmp: string;
let stateRoot: string;
beforeEach(async () => {
    tmp = await realpath(await createTestTmpRoot("nbook-migrate"));
    stateRoot = join(tmp, "state");
});
afterEach(async () => {
    await rm(tmp, {recursive: true, force: true});
});

interface Target {
    readonly kind: string;
    readonly path: string;
    readonly name?: string;
    readonly state: string;
    readonly code?: string;
    readonly migrations: ReadonlyArray<{readonly id: string; readonly state: string; readonly ran?: boolean; readonly result?: Record<string, unknown>}>;
}
interface Result {
    readonly ok: boolean;
    readonly mode?: string;
    readonly code?: string;
    readonly message?: string;
    readonly targets: ReadonlyArray<Target>;
    readonly warnings?: ReadonlyArray<{readonly code: string}>;
    readonly [field: string]: unknown;
}
interface Ran {
    readonly exit: number;
    readonly text: string;
    readonly json: Result;
}

/** 同 `run.ts` 的入口：失败换成输出与退出码。 */
async function run(target: string | undefined, flags: MigrateFlags = {}, extra: {readonly cwd?: string; readonly json?: boolean} = {}): Promise<Ran> {
    let out = "";
    let err = "";
    const output = createOutput(extra.json !== false, {out: (text) => void (out += text), err: (text) => void (err += text)});
    let exit = 0;
    try {
        await migrate({stateRoot, output, env: {}, cwd: extra.cwd ?? tmp}, target, flags);
    } catch (error) {
        if (!(error instanceof CliFailure)) throw error;
        output.failure(error);
        exit = error.exitCode;
    }
    return {exit, text: out + err, json: (extra.json === false ? {ok: exit === 0, targets: []} : JSON.parse(out)) as Result};
}

async function register(root: string): Promise<string> {
    const added = await createProjectRegistry({cwd: tmp, stateRoot}).register(root);
    if (!added.ok) throw new Error(added.reason);
    return added.project.name;
}

const stateLedger = async (): Promise<{migrations: Array<{id: string; state: string}>}> => JSON.parse(await readFile(join(stateRoot, "state-migrations.json"), "utf8")) as {migrations: Array<{id: string; state: string}>};
const STATE_IDS = ["0001-bots-out-of-user", "0002-plugin-registry-origin"];

describe("目标", () => {
    test("目录、作品里的子目录与短名都指整本作品；当前目录是作品时可以不给", async () => {
        const root = await placeSample(tmp, "chains");
        const name = await register(root);
        for (const [given, cwd] of [[name, tmp], [root, tmp], [join(root, "manuscripts.binder"), tmp], ["./manuscripts.binder", root], [undefined, root]] as const) {
            const {exit, json} = await run(given, {status: true}, {cwd});
            expect([exit, json.targets[0]!.path, json.targets[0]!.name, json.targets[0]!.state]).toEqual([0, root, name, "pending"]);
        }
    });

    test("没给目标而当前目录不是作品（子目录也不算）：说明三种用法，以 2 退出，什么都不动", async () => {
        const root = await placeSample(tmp, "chains");
        await register(root);
        const before = await treeBytes(tmp);
        for (const cwd of [tmp, join(root, "manuscripts.binder")]) {
            const {exit, json} = await run(undefined, {}, {cwd});
            expect([exit, json.code]).toEqual([2, "usage"]);
        }
        const {text} = await run(undefined, {}, {json: false});
        for (const example of ["nbook migrate <作品目录>", "nbook migrate --state", "nbook migrate --all"]) expect(text).toContain(example);
        expect(await treeBytes(tmp)).toEqual(before);
    });

    test("当前目录是没登记的作品、外层登记着另一部：只动当前这一部", async () => {
        const outer = await placeSample(tmp, "chains");
        await register(outer);
        const inner = await placeSample(outer, "in-place");
        const {json} = await run(undefined, {status: true}, {cwd: inner});
        expect(json.targets[0]).toMatchObject({path: inner});
        expect(json.targets[0]!.name).toBeUndefined();
    });

    test("不存在的、不是作品的、登记过而目录不在的，各给稳定的码；普通目录里不写东西", async () => {
        const plain = join(tmp, "plain");
        await mkdir(plain);
        expect((await run(join(tmp, "nowhere"))).json.code).toBe("project-not-found");
        expect((await run("no-such-book")).json.code).toBe("project-not-found");
        expect((await run(plain)).json.code).toBe("not-a-project");
        expect(await treeBytes(plain)).toEqual({});
        const root = await placeSample(tmp, "chains");
        const name = await register(root);
        await rm(root, {recursive: true});
        expect((await run(name)).json.code).toBe("project-missing");
    });

    test("登记表坏了：给目录照样能迁移，给短名说登记表读不出", async () => {
        const root = await placeSample(tmp, "chains");
        await mkdir(stateRoot);
        await writeFile(join(stateRoot, "projects.json"), "{");
        expect((await run("chains", {status: true})).json.code).toBe("registry-invalid");
        expect((await run(root, {status: true})).json.targets[0]!.state).toBe("pending");
    });

    test("互相矛盾的写法以 2 退出", async () => {
        for (const [given, flags] of [["x", {state: true}], ["x", {all: true}], [undefined, {state: true, all: true}], [undefined, {state: true, status: true, dryRun: true}], ["", {}]] as const) {
            const {exit, json} = await run(given, flags);
            expect([exit, json.code]).toEqual([2, "usage"]);
        }
    });
});

describe("作品", () => {
    test("--status 与 --dry-run 不改盘；执行后有备份与报告；再看是已执行", async () => {
        const root = await placeSample(tmp, "chains");
        const before = await treeBytes(tmp);
        const status = await run(root, {status: true});
        expect(status.json).toMatchObject({ok: true, mode: "status", targets: [{kind: "project", state: "pending", migrations: [{id: "0001-world-log-v3", state: "pending"}]}]});
        const preview = await run(root, {dryRun: true});
        expect(preview.json).toMatchObject({ok: true, mode: "dry-run", targets: [{state: "pending", migrations: [{result: {state: "dry-run", review: {merged: 5}}}]}]});
        expect((await run(root, {dryRun: true}, {json: false})).text).toContain("## 要你核对的");
        expect(await treeBytes(tmp)).toEqual(before);

        const done = await run(root);
        expect(done.json).toMatchObject({ok: true, mode: "run", targets: [{state: "migrated", migrations: [{state: "applied", ran: true, result: {state: "converted"}}]}]});
        expect(await openState(root)).toBe("writable");
        const text = (await run(root, {status: true}, {json: false})).text;
        expect(text).toContain("已执行");
        expect(text).toContain("0001-world-log-v3");
        expect((await run(root)).json.targets[0]!.state).toBe("up-to-date");
    });

    test("账本读不懂、账本来自更新的版本：每种方式都以 1 退出给稳定的码，message 是英文，作品不动", async () => {
        const cases = [["{", "ledger-unreadable"], [JSON.stringify({schema: 1, writtenBy: "99.0.0", migrations: [{id: "0099-later", state: "applied", version: "99.0.0", at: ""}]}), "newer"], [JSON.stringify({schema: 2, writtenBy: "99.0.0"}), "newer"]] as const;
        const root = await placeSample(tmp, "chains");
        for (const [ledger, code] of cases) {
            await writeFile(join(root, ".nbook", "migrations.json"), ledger);
            const before = await treeBytes(root);
            for (const flags of [{}, {status: true}, {dryRun: true}, {yes: true}]) {
                const {exit, json} = await run(root, flags);
                expect([exit, json.code]).toEqual([1, code]);
                expect(json.message).toMatch(/^[\x20-\x7e]+$/u);
            }
            expect(await treeBytes(root)).toEqual(before);
        }
        expect((await run(root, {}, {json: false})).text).toContain("99.0.0");
    });

    test("有改动转换后不能再整次还原：不加 --yes 以 2 退出、列出它、世界与账本都不动；加了才转换", async () => {
        const root = await placeSample(tmp, "reversed");
        const path = join(logDir(root), "000001.jsonl");
        const last = JSON.parse((await readFile(path, "utf8")).trimEnd().split("\n").at(-1)!) as {version: number};
        const ops = Array.from({length: 2001}, (_, index) => ({ref: {kind: "change", id: `c${String(index + 101)}`}, kind: "create", after: {id: `c${String(index + 101)}`, kind: "plan", text: `第 ${String(index)} 条`, at: {kind: "chapter", chapter: "3", key: index + 101}, told: [], involves: [], lines: [], links: [], patches: [], status: "active", by: {kind: "author"}}}));
        await appendFile(path, `${JSON.stringify({...last, id: `r${String(last.version + 1)}`, version: last.version + 1, baseVersion: last.version, requestId: "large", title: "太大的一次", ops, refs: undefined, idMap: undefined})}\n`);
        const bytes = await logBytes(root);
        const stopped = await run(root);
        expect([stopped.exit, stopped.json.code, (stopped.json.unrevertable as unknown[]).length]).toEqual([2, "confirmation-required", 1]);
        expect(await logBytes(root)).toEqual(bytes);
        expect(Object.keys(await treeBytes(join(root, ".nbook")))).not.toContain("migrations.json");
        expect((await run(root, {yes: true})).json.targets[0]!.state).toBe("migrated");
    }, 60_000);
});

describe("状态根", () => {
    test("还不存在：说不需要，不建目录", async () => {
        for (const flags of [{state: true}, {state: true, status: true}, {state: true, dryRun: true}]) expect((await run(undefined, flags)).json).toMatchObject({ok: true, targets: [{kind: "state", state: "up-to-date"}]});
        expect(Object.keys(await treeBytes(tmp))).not.toContain("state");
    });

    test("--status 与 --dry-run 列出待执行、不改盘；执行真的整理数据、写账本、放下认领；再跑一个字节不变", async () => {
        await mkdir(join(stateRoot, "user", "bots", "a"), {recursive: true});
        await writeFile(join(stateRoot, "user", "bots", "a", "persona.md"), "人设");
        const before = await treeBytes(stateRoot);
        for (const flags of [{state: true, status: true}, {state: true, dryRun: true}]) {
            const {json} = await run(undefined, flags);
            expect(json.targets[0]!.state).toBe("pending");
            expect(json.targets[0]!.migrations.map(({id, state}) => [id, state])).toEqual(STATE_IDS.map((id) => [id, "pending"]));
        }
        expect(await treeBytes(stateRoot)).toEqual(before);

        const done = await run(undefined, {state: true});
        expect(done.json.targets[0]).toMatchObject({state: "migrated", migrations: STATE_IDS.map((id) => ({id, state: "applied", ran: true}))});
        expect(await readFile(join(stateRoot, "bots", "a", "persona.md"), "utf8")).toBe("人设");
        expect((await stateLedger()).migrations.map(({id, state}) => [id, state])).toEqual(STATE_IDS.map((id) => [id, "applied"]));
        const claimed = await claimNeuroBook({stateRoot, kind: "product", report: () => undefined});
        expect(claimed.ok).toBe(true);
        if (claimed.ok) await claimed.claim.release();

        const after = await treeBytes(stateRoot);
        expect((await run(undefined, {state: true})).json.targets[0]!.state).toBe("up-to-date");
        expect(await treeBytes(stateRoot)).toEqual(after);
    });

    test("有实例占着状态根：要做时 instance-running、不写账本；都做过时照样以 0 退出", async () => {
        await mkdir(stateRoot);
        const hold = async () => {
            const claimed = await claimNeuroBook({stateRoot, kind: "product", report: () => undefined});
            if (!claimed.ok) throw new Error(claimed.reason);
            return claimed.claim;
        };
        let claim = await hold();
        try {
            expect((await run(undefined, {state: true})).json).toMatchObject({ok: false, code: "instance-running"});
            expect((await run(undefined, {state: true, status: true})).json.ok).toBe(true);
            expect(Object.keys(await treeBytes(stateRoot))).not.toContain("state-migrations.json");
        } finally {
            await claim.release();
        }
        expect((await run(undefined, {state: true})).exit).toBe(0);
        claim = await hold();
        try {
            expect((await run(undefined, {state: true})).json.targets[0]!.state).toBe("up-to-date");
        } finally {
            await claim.release();
        }
    });

    test("迁移失败给它的码并放下认领，修好再运行接着做；账本来自更新的版本时拒绝，查看不写日志", async () => {
        await mkdir(join(stateRoot, "user", "bots", "a"), {recursive: true});
        await mkdir(join(stateRoot, "bots", "b"), {recursive: true});
        const stuck = await run(undefined, {state: true});
        expect([stuck.exit, stuck.json.code, stuck.json.migration]).toEqual([1, "both-present", "0001-bots-out-of-user"]);
        expect((await run(undefined, {state: true, status: true}, {json: false})).text).toContain("上次没有做完");
        await rm(join(stateRoot, "bots"), {recursive: true});
        expect((await run(undefined, {state: true})).exit).toBe(0);

        await writeFile(join(stateRoot, "state-migrations.json"), JSON.stringify({schema: 1, writtenBy: "99.0.0", migrations: [{id: "0099-later", state: "running", version: "99.0.0", at: ""}]}));
        const before = await treeBytes(stateRoot);
        expect((await run(undefined, {state: true, status: true})).json).toMatchObject({code: "newer", writtenBy: "99.0.0", unknown: [{id: "0099-later"}]});
        expect((await run(undefined, {state: true})).json.code).toBe("newer");
        expect(await treeBytes(stateRoot)).toEqual(before);
    });
});

describe("--all", () => {
    test("先状态根、再书架上每一部；一部失败不影响后面的，目录不在的跳过，最后以失败的码结束", async () => {
        const [broken, gone, good] = [await placeSample(tmp, "chains"), await placeSample(tmp, "forks"), await placeSample(tmp, "in-place")];
        // 样本的身份各不相同，登记的先后就是处理的先后。
        const names = [await register(broken), await register(gone), await register(good)];
        await appendFile(join(logDir(broken), "000001.jsonl"), "坏行\n");
        await rm(gone, {recursive: true});
        const before = await treeBytes(tmp);
        const status = await run(undefined, {all: true, status: true});
        expect([status.exit, status.json.targets.map(({name, state}) => [name, state])]).toEqual([0, [[undefined, "pending"], [names[0], "blocked"], [names[1], "missing"], [names[2], "pending"]]]);
        expect(await treeBytes(tmp)).toEqual(before);

        const done = await run(undefined, {all: true});
        expect([done.exit, done.json.code]).toEqual([1, "log-invalid"]);
        expect(done.json.targets.map(({kind, state, code}) => [kind, state, code])).toEqual([["state", "migrated", undefined], ["project", "failed", "log-invalid"], ["project", "missing", undefined], ["project", "migrated", undefined]]);
        expect(await openState(good)).toBe("writable");

        await rm(broken, {recursive: true});
        const again = await run(undefined, {all: true});
        expect([again.exit, again.json.warnings?.map(({code}) => code)]).toEqual([0, ["project-missing", "project-missing"]]);
    });

    test("状态根没整理好：停下，作品不动", async () => {
        const root = await placeSample(tmp, "chains");
        await register(root);
        await writeFile(join(stateRoot, "state-migrations.json"), "{");
        const before = await treeBytes(root);
        const {exit, json} = await run(undefined, {all: true});
        expect([exit, json.code, json.targets.length]).toEqual([1, "ledger-unreadable", 1]);
        expect(await treeBytes(root)).toEqual(before);
    });
});

describe("真实进程", () => {
    const nbook = async (args: readonly string[]): Promise<{readonly exit: number; readonly stdout: string}> => {
        const child = Bun.spawn([process.execPath, join(import.meta.dir, "main.ts"), "--state-root", stateRoot, ...args], {cwd: tmp, env: {...process.env, NBOOK_STATE_ROOT: undefined}, stdin: "ignore", stdout: "pipe", stderr: "ignore"});
        const [stdout, exit] = await Promise.all([new Response(child.stdout).text(), child.exited]);
        return {exit, stdout};
    };

    test("project convert-world 已移除；migrate 在帮助里，标志接得上，用法错误以 2 退出", async () => {
        const root = await placeSample(tmp, "chains");
        const before = await treeBytes(root);
        const [removed, projectHelp, help, conflict, preview, state] = await Promise.all([nbook(["--json", "project", "convert-world", root]), nbook(["project", "--help"]), nbook(["migrate", "--help"]), nbook(["--json", "migrate", root, "--state"]), nbook(["migrate", root, "--dry-run", "--json"]), nbook(["migrate", "--state", "--status", "--json"])]);
        expect([removed.exit, (JSON.parse(removed.stdout) as Result).code]).toEqual([2, "usage"]);
        expect(projectHelp.stdout).not.toContain("convert-world");
        for (const flag of ["--state", "--all", "--status", "--dry-run", "--yes", "--json"]) expect(help.stdout).toContain(flag);
        expect(conflict.exit).toBe(2);
        expect([preview.exit, (JSON.parse(preview.stdout) as Result).mode]).toEqual([0, "dry-run"]);
        expect([state.exit, (JSON.parse(state.stdout) as Result).targets[0]!.kind]).toEqual([0, "state"]);
        expect(await treeBytes(root)).toEqual(before);
    }, 60_000);
});
