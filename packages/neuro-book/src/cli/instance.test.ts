/**
 * 命令行连运行中实例的底座（`instance.ts`；w00035 t01 计划“连接实例”与“连接层失败到命令行码”）：连接、客户端身份、版本警告、
 * 握手之前的失败码，以及远程调用结果里连接层失败换成命令行失败码。
 *
 * 连的是真实的服务端：宿主合同测试的子进程入口（`server/testing/fixture-entry.ts`）起完整的产品插件，另按需加测试插件
 * `test.remote-probe`（它的 `echo` 返回服务端看到的调用方身份）。S1 还没有 `nbook.agent/external` 合同，调用的合同都取现成的：
 * 探针合同（`tui` 可调）、插件登记合同（不许 `tui` 调）。“停用 nbook.agent”由 `NBOOK_EXCLUDE_PLUGINS` 去掉插件做到，探针合同
 * 没有提供方时与它同形（`not-provided`）。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import type {Subprocess} from "bun";
import {rm, stat} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {claimNeuroBook, queryNeuroBook} from "nbook/server/instance";
import {pluginsRegistryContract} from "nbook/plugins/plugins/shared/contracts";
import {PRODUCT_VERSION} from "nbook/shared/product";
import {remoteProbeContract} from "nbook/shared/testing/remote-probe-contract";

import {connectInstance, failureOfRoute, routed} from "./instance";
import type {InstanceConnection} from "./instance";
import {CliFailure, createOutput} from "./output";

const FIXTURE = join(import.meta.dir, "..", "server", "testing", "fixture-entry.ts");

let tmp = "";
let sequence = 0;
const children = new Set<Subprocess>();
const opened = new Set<InstanceConnection>();

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-cli", "instance");
});

afterEach(() => {
    for (const connection of opened) connection.close();
    opened.clear();
});

afterAll(async () => {
    for (const child of children) {
        if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
        await child.exited;
    }
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

function nextRoot(): string {
    sequence += 1;
    return join(tmp, `state-${String(sequence)}`);
}

/** 起一个真实的服务端（夹具入口），等它就绪。`env` 里的 `NBOOK_EXCLUDE_PLUGINS`、`NBOOK_TEST_PLUGINS` 决定它有哪些插件。 */
async function startServer(env: Record<string, string>): Promise<{readonly stateRoot: string; readonly rpcUrl: string}> {
    const stateRoot = nextRoot();
    const child = Bun.spawn(["bun", FIXTURE, "--stop-stdin"], {env: {...process.env, NBOOK_STATE_ROOT: stateRoot, NBOOK_PORT: "0", NBOOK_RPC_PORT: "0", ...env}, stdin: "pipe", stdout: "ignore", stderr: "ignore"});
    children.add(child);
    const instance = await waitUntil("服务端就绪", async () => {
        const found = await queryNeuroBook(stateRoot);
        return found.state === "running" && found.instance.status === "ready" ? found.instance : undefined;
    }, {timeoutMs: 60_000, intervalMs: 100});
    if (instance.rpcUrl === null) throw new Error("服务端没有公布 RPC 地址");
    return {stateRoot, rpcUrl: instance.rpcUrl};
}

/** 捕获输出的命令行输出对象：`err` 是标准错误的全部文字，`out` 是标准输出的。 */
function capture(): {readonly output: ReturnType<typeof createOutput>; readonly err: () => string} {
    let err = "";
    return {output: createOutput(true, {out: () => undefined, err: (text) => void (err += text)}), err: () => err};
}

async function connect(stateRoot: string, options: Parameters<typeof connectInstance>[1] = {}): Promise<InstanceConnection> {
    const connection = await connectInstance({stateRoot, output: capture().output}, options);
    opened.add(connection);
    return connection;
}

/** 等一个会以 `CliFailure` 失败的承诺，交回失败本身。 */
async function failureOf(attempt: Promise<unknown>): Promise<CliFailure> {
    try {
        await attempt;
    } catch (error) {
        if (error instanceof CliFailure) return error;
        throw error;
    }
    throw new Error("本该失败");
}

describe("连接实例：真实服务端", () => {
    let full: {readonly stateRoot: string; readonly rpcUrl: string};
    let withoutAgent: {readonly stateRoot: string; readonly rpcUrl: string};

    beforeAll(async () => {
        [full, withoutAgent] = await Promise.all([
            startServer({NBOOK_TEST_PLUGINS: "test.remote-probe"}),
            // 去掉 nbook.agent 与依赖它的 nbook.bots：服务端照常起来，只是没有它们的合同。
            startServer({NBOOK_EXCLUDE_PLUGINS: "nbook.agent,nbook.bots"}),
        ]);
    }, 90_000);

    it("连上就绪的实例：服务端把命令行当 tui 客户端（没有插件与入口），调用成功", async () => {
        const connection = await connect(full.stateRoot);
        expect(connection.instance).toMatchObject({kind: "fixture", status: "ready", version: PRODUCT_VERSION});
        const echoed = routed(await connection.use(remoteProbeContract).echo({}), remoteProbeContract.id);
        expect(echoed).toMatchObject({ok: true, value: {location: "tui", plugin: null, entry: null, generation: null}});
        expect((echoed as {value: {instanceId: string}}).value.instanceId).toMatch(/^nbook-cli-/u);
    }, 30_000);

    it("同一状态根同时连几条：各是自己的客户端，互不挤掉", async () => {
        const [first, second] = await Promise.all([connect(full.stateRoot), connect(full.stateRoot)]);
        const [one, two] = await Promise.all([first.use(remoteProbeContract).echo({}), second.use(remoteProbeContract).echo({})]);
        expect(one).toMatchObject({ok: true});
        expect(two).toMatchObject({ok: true});
        expect((one as {value: {instanceId: string}}).value.instanceId).not.toBe((two as {value: {instanceId: string}}).value.instanceId);
    }, 30_000);

    it("实例上没有提供这份合同（停用了对应插件）：码 agent-unavailable，说明合同 id", async () => {
        const connection = await connect(withoutAgent.stateRoot);
        const failure = await failureOf(connection.use(remoteProbeContract).echo({}).then((result) => routed(result, remoteProbeContract.id)));
        expect(failure).toMatchObject({code: "agent-unavailable", exitCode: 1, fields: {contract: remoteProbeContract.id, remoteCode: "not-provided"}});
        expect(failure.message).toContain(remoteProbeContract.id);
        // 实例本身没事：同一连接上别的合同照常。
        expect(await connection.use(pluginsRegistryContract).restart({force: false})).toMatchObject({ok: false, code: "denied"});
    }, 30_000);

    it("实例拒绝这个客户端（合同不许 tui 调用）：码 denied", async () => {
        const connection = await connect(full.stateRoot);
        const failure = await failureOf(connection.use(pluginsRegistryContract).restart({force: false}).then((result) => routed(result, pluginsRegistryContract.id)));
        expect(failure).toMatchObject({code: "denied", exitCode: 1});
    }, 30_000);

    it("合同版本对不上：码 instance-version-differs，提示用与实例同版本的 nbook", async () => {
        const connection = await connect(full.stateRoot);
        const newer = {...remoteProbeContract, version: remoteProbeContract.version + 1} as typeof remoteProbeContract;
        const failure = await failureOf(connection.use(newer).echo({}).then((result) => routed(result, newer.id)));
        expect(failure).toMatchObject({code: "instance-version-differs", exitCode: 1});
        expect(failure.message).toContain("同版本");
    }, 30_000);

    it("版本与实例不同：警告但照常连，结果对象的 warnings 带两个版本；版本相同时没有警告", async () => {
        const quiet = capture();
        opened.add(await connectInstance({stateRoot: full.stateRoot, output: quiet.output}));
        expect(quiet.err()).toBe("");

        // 另一个状态根上的假实例：以 9.9.9 认领，公布真实服务端的 RPC 地址。认领档案的版本只决定 hello 的应答。
        const claimedRoot = nextRoot();
        const claimed = await claimNeuroBook({stateRoot: claimedRoot, kind: "product", version: "9.9.9", report: () => undefined});
        if (!claimed.ok) throw new Error(claimed.reason);
        try {
            claimed.claim.publish({url: "http://127.0.0.1:1/", rpcUrl: full.rpcUrl, extra: {plugins: {safeMode: false, items: []}}});
            // 同一个 Output 先警告、再写结果对象：warnings 随结果对象输出，脚本不必读标准错误。
            const printed: string[] = [];
            let stderr = "";
            const output = createOutput(true, {out: (text) => void printed.push(text), err: (text) => void (stderr += text)});
            const connection = await connectInstance({stateRoot: claimedRoot, output});
            opened.add(connection);
            expect(stderr).toContain("9.9.9");
            expect(await connection.use(remoteProbeContract).echo({})).toMatchObject({ok: true});
            output.result("", {});
            expect(JSON.parse(printed[0] as string)).toMatchObject({ok: true, warnings: [{code: "version-differs", running: "9.9.9", installed: PRODUCT_VERSION}]});
        } finally {
            await claimed.claim.release();
        }
    }, 30_000);
});

describe("连接实例：握手之前的失败", () => {
    it("没有实例：码 no-instance，不建状态根", async () => {
        const root = nextRoot();
        expect(await failureOf(connectInstance({stateRoot: root, output: capture().output}))).toMatchObject({code: "no-instance", exitCode: 1});
        expect(await stat(root).then(() => "exists", () => "missing")).toBe("missing");
    });

    it("实例正在停止：码 instance-busy，不等", async () => {
        const root = nextRoot();
        const claimed = await claimNeuroBook({stateRoot: root, kind: "product", report: () => undefined});
        if (!claimed.ok) throw new Error(claimed.reason);
        try {
            claimed.claim.publish({url: "http://127.0.0.1:1/", rpcUrl: "ws://127.0.0.1:2/", extra: {plugins: {safeMode: false, items: []}}});
            claimed.claim.stopping();
            expect(await failureOf(connectInstance({stateRoot: root, output: capture().output}))).toMatchObject({code: "instance-busy", fields: {pid: process.pid}});
        } finally {
            await claimed.claim.release();
        }
    });

    it("实例一直在启动：提示后等到上限，码 instance-busy；等的时候就绪了就连上", async () => {
        const root = nextRoot();
        const claimed = await claimNeuroBook({stateRoot: root, kind: "product", report: () => undefined});
        if (!claimed.ok) throw new Error(claimed.reason);
        try {
            const waiting = capture();
            expect(await failureOf(connectInstance({stateRoot: root, output: waiting.output}, {waitMs: 300}))).toMatchObject({code: "instance-busy"});
            expect(waiting.err()).toContain("正在启动");

            // 就绪后 RPC 地址连不上：握手之前的失败是 instance-unresponsive，而不是挂着。
            const attempt = connectInstance({stateRoot: root, output: capture().output});
            const failing = failureOf(attempt);
            claimed.claim.publish({url: "http://127.0.0.1:1/", rpcUrl: "ws://127.0.0.1:1/", extra: {plugins: {safeMode: false, items: []}}});
            expect(await failing).toMatchObject({code: "instance-unresponsive", exitCode: 1, fields: {rpcUrl: "ws://127.0.0.1:1/"}});
        } finally {
            await claimed.claim.release();
        }
    }, 30_000);
});

describe("连接层失败换成命令行失败码（failureOfRoute）", () => {
    const failure = (code: string, detail?: string, cause?: "timeout" | "disconnected") => ({ok: false as const, code, ...(detail === undefined ? {} : {detail}), ...(cause === undefined ? {} : {cause})});

    it("计划表里的每一行：远程结果到命令行码，都以 1 退出", () => {
        const table: ReadonlyArray<readonly [string, string]> = [
            ["not-provided", "agent-unavailable"],
            ["unavailable", "agent-unavailable"],
            ["denied", "denied"],
            ["version-changed", "instance-version-differs"],
            ["provider-error", "instance-error"],
            ["invalid-input", "instance-error"],
            ["timeout", "unknown-outcome"],
            ["unknown-outcome", "unknown-outcome"],
            ["target-gone", "unknown-outcome"],
            ["cancelled", "unknown-outcome"],
        ];
        for (const [remote, code] of table) {
            expect(failureOfRoute(failure(remote), "demo/contract")).toMatchObject({code, exitCode: 1, fields: {contract: "demo/contract", remoteCode: remote}});
        }
    });

    it("服务端给的说明与中断原因进说明文字和字段", () => {
        const mapped = failureOfRoute(failure("unavailable", "激活失败：插件抛错", "disconnected"), "demo/contract");
        expect(mapped.message).toContain("激活失败：插件抛错");
        expect(mapped.fields).toMatchObject({cause: "disconnected", detail: "激活失败：插件抛错"});
    });

    it("合同声明的业务失败与成功原样交回，不被换掉", () => {
        expect(routed({ok: true, value: 1}, "demo/contract")).toEqual({ok: true, value: 1});
        expect(routed({ok: false, code: "project-not-found"}, "demo/contract")).toEqual({ok: false, code: "project-not-found"});
        expect(() => routed({ok: false, code: "denied"}, "demo/contract")).toThrow(CliFailure);
    });
});
