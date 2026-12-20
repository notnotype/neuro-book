/**
 * 命令行连状态根上运行的实例（w00035 t01 计划“连接实例”，行为合同随计划晋升进 docs/specs/runtime/cli.md）。
 *
 * 两步：先在认领套接字上问 `hello` 找到实例（`probeInstance`，`status` 只做这一步），再按应答里的 `rpcUrl` 连内核 RPC 端口，
 * 以 `tui` 客户端的身份握手（`connectInstance`）。认领套接字上的请求处理器只能同步应答、客户端缺省只等 3 秒
 * （`@notnotype/nb-host` 的 `HELLO_TIMEOUT_MS`），装不下“执行一个工具”这种事，所以调用走内核 RPC，与浏览器同一套链路。
 *
 * 这个模块只依赖认领档案的查询、nb-host 的链路适配与 nb-runtime 的远程节点：不加载服务端与 OMP（同 `existing-instance.ts`），
 * 要实例的命令都从这里连，调用的合同由各命令自己导入。
 */

import {randomUUID} from "node:crypto";

import {createSocketLink} from "@notnotype/nb-host/socket";
import type {SocketLink} from "@notnotype/nb-host/socket";
import {createRemoteNode, REMOTE_FAILURE_CODES} from "@notnotype/nb-runtime/remote";
import type {RemoteCause, RemoteContract, RemoteUse} from "@notnotype/nb-runtime/remote";

import {queryNeuroBook} from "nbook/server/instance";
import type {InstanceInfo} from "nbook/server/instance";
import {PRODUCT_VERSION} from "nbook/shared/product";

import {CliFailure, asGiven, type CliText} from "./output";
import type {Output} from "./output";

export interface InstanceContext {
    readonly stateRoot: string;
    readonly output: Output;
}

export interface ConnectOptions {
    /** 等实例从“启动中”变成就绪的上限，缺省 60 秒（同 `nbook start`）；测试缩短它。 */
    readonly waitMs?: number;
    /** 打开 RPC 套接字并完成握手的上限，缺省 10 秒；超过按“连得上但不应答”处理。 */
    readonly handshakeMs?: number;
}

const WAIT_MS = 60_000;
const POLL_MS = 200;
const HANDSHAKE_MS = 10_000;

/** 命令行在实例眼里的客户端标识（内核握手的 `client`）；会话键用的客户端名是另一回事，由 `--client` 给。 */
const CLIENT_NAME = "nbook-cli";

/**
 * 问状态根上有没有实例：没有返回 null；连上了但没有应答（被暂停或卡住）以 `instance-unresponsive` 失败，调用方都当不可用
 * 处理，没有哪个命令能在这种状态下继续。
 */
export async function probeInstance(stateRoot: string): Promise<InstanceInfo | null> {
    const found = await queryNeuroBook(stateRoot);
    if (found.state === "none") return null;
    if (found.state === "unresponsive") {
        throw new CliFailure("instance-unresponsive", {zh: `状态根 ${stateRoot} 上已有实例，但它没有应答（被暂停或卡住）；稍后重试，仍不行请用户看一下 NeuroBook`, en: `The instance on the state root ${stateRoot} does not respond (suspended or stuck); retry later, or ask the user to check NeuroBook`}, 1, {stateRoot, detail: found.detail});
    }
    return found.instance;
}

/**
 * 实例的版本与本命令不同时只警告、不拒绝：外部 Agent 的 `nbook` 由用户另装，跟实例同步升级不是它能控制的；真的对不上时
 * 由调用得到的 `version-changed`、握手得到的 `wire-version` 失败兜住（见 `failureOfRoute` 与 `connectInstance`）。
 */
export function warnVersionDiffers(instance: InstanceInfo, output: Output): void {
    if (instance.version === PRODUCT_VERSION) return;
    output.warn("version-differs", `运行中的 NeuroBook 是 ${instance.version}，已安装的 nbook 是 ${PRODUCT_VERSION}；个别命令可能因此失败，必要时请用户统一版本`, {running: instance.version, installed: PRODUCT_VERSION});
}

/** 一条到实例的内核 RPC 连接：用 `use` 取合同的客户端，用完 `close`。 */
export interface InstanceConnection {
    readonly instance: InstanceInfo;
    use<Contract extends RemoteContract>(contract: Contract): RemoteUse<Contract>;
    /** 释放本连接上取过的客户端、关闭链路；幂等。 */
    close(): void;
}

/**
 * 找到就绪的实例并连上它的内核 RPC 端口。失败码：没有实例 `no-instance`；正在停止、启动超时 `instance-busy`；
 * 不应答、连不上或握手超时 `instance-unresponsive`；服务端拒绝握手的 wire 版本 `instance-version-differs`；其余握手失败
 * `instance-error`。启动中的实例等到就绪（至多 `waitMs`）。不自动拉起实例。
 */
export async function connectInstance(context: InstanceContext, options: ConnectOptions = {}): Promise<InstanceConnection> {
    const {stateRoot, output} = context;
    const instance = await readyInstance(context, options.waitMs ?? WAIT_MS);
    warnVersionDiffers(instance, output);
    if (instance.rpcUrl === null) {
        throw new CliFailure("instance-unresponsive", {zh: `状态根 ${stateRoot} 上的实例（pid ${String(instance.pid)}）没有公布 RPC 地址；稍后重试，仍不行请用户看一下 NeuroBook`, en: `The instance on the state root ${stateRoot} (pid ${String(instance.pid)}) publishes no RPC address; retry later, or ask the user to check NeuroBook`}, 1, {stateRoot, pid: instance.pid});
    }
    const link = await openLink(instance.rpcUrl, options.handshakeMs ?? HANDSHAKE_MS, instance);
    // 握手有自己的上限：内核的节点在服务端不回 welcome 时会一直等。到点关链路，节点把它结算成 `disconnected`。
    let timedOut = false;
    const timer = setTimeout(() => {
        timedOut = true;
        link.close();
    }, options.handshakeMs ?? HANDSHAKE_MS);
    const node = createRemoteNode({instance: {id: `${CLIENT_NAME}-${randomUUID()}`, kind: "tui", role: "client", project: null, client: CLIENT_NAME}});
    let connected: Awaited<ReturnType<typeof node.connect>>;
    try {
        connected = await node.connect(link);
    } finally {
        clearTimeout(timer);
    }
    if (!connected.ok) {
        link.close();
        throw handshakeFailure(connected.reason, connected.message, timedOut, instance);
    }

    const aborted = new AbortController();
    const releases: Array<() => void> = [];
    // 命令行不是插件入口，没有“激活代次”：身份里的插件、入口、代次留空，服务端按 `tui` 位置的客户端对待。
    const access = node.access({
        consumer: {instanceId: node.instance.id, location: "tui", client: CLIENT_NAME, plugin: null, entry: null, generation: null, via: null},
        chain: () => [],
        activating: () => false,
        signal: aborted.signal,
        onRelease: (callback) => void releases.push(callback),
    });
    let closed = false;
    return {
        instance,
        use: (contract) => access.use(contract),
        close: () => {
            if (closed) return;
            closed = true;
            aborted.abort();
            for (const release of releases.splice(0)) release();
            link.close();
        },
    };
}

/** 路由层失败的码：合同声明的业务失败码不在其中，原样交给调用方。 */
const ROUTE_FAILURE_CODES: ReadonlySet<string> = new Set(REMOTE_FAILURE_CODES);

/** 远程调用结果的共同形状：各合同的结果类型（带各自的业务失败码与详情）都满足它，`routed` 照原类型交回。 */
type RemoteOutcome = {readonly ok: true} | {readonly ok: false; readonly code: string; readonly cause?: RemoteCause; readonly detail?: unknown};
type RemoteFailed = Extract<RemoteOutcome, {readonly ok: false}>;

/**
 * 把一次远程调用的结果里属于连接层的失败换成命令行失败并抛出（计划 external 分文件“连接层失败到命令行码”）；成功与合同声明的
 * 业务失败原样交回。读写链路意外中断、通道的 `timeout`、`unknown-outcome` 在这里统一成 `unknown-outcome`，要不要重发、带不带
 * 调用号由调用它的命令按“调用号与重发”先处理（用 `failureOfRoute` 自己判断）；`--timeout` 取消的写调用同样不在这里重发。
 */
export function routed<Result extends RemoteOutcome>(result: Result, contract: string): Result {
    if (result.ok || !ROUTE_FAILURE_CODES.has(result.code)) return result;
    throw failureOfRoute(result, contract);
}

/** `routed` 的换算本身：不抛，给要自己决定重发的调用方用。 */
export function failureOfRoute(failure: RemoteFailed, contract: string): CliFailure {
    const detail = typeof failure.detail === "string" ? failure.detail : null;
    const fields = {contract, remoteCode: failure.code, ...(failure.cause === undefined ? {} : {cause: failure.cause}), ...(detail === null ? {} : {detail})};
    const suffix = detail === null ? "" : `（${detail}）`;
    const trace = detail === null ? "" : ` (${detail})`;
    switch (failure.code) {
        case "not-provided":
            return new CliFailure("agent-unavailable", {zh: `这个实例上没有提供 ${contract}：它所属的插件没装、已停用，或实例以安全模式运行${suffix}`, en: `The instance does not provide ${contract}: its plugin is missing or disabled, or the instance runs in safe mode${trace}`}, 1, fields);
        case "unavailable":
            return new CliFailure("agent-unavailable", {zh: `${contract} 此刻不可用（激活失败或实例正在停止）${suffix}；稍后重试`, en: `${contract} is unavailable now (activation failed or the instance is stopping)${trace}; retry later`}, 1, fields);
        case "denied":
            return new CliFailure("denied", {zh: `实例拒绝了这个客户端调用 ${contract}${suffix}`, en: `The instance denied this client the call to ${contract}${trace}`}, 1, fields);
        case "version-changed":
            return new CliFailure("instance-version-differs", {zh: `实例上的 ${contract} 与这个 nbook 的版本对不上${suffix}；请用与实例同版本的 nbook`, en: `The version of ${contract} on the instance differs from this nbook${trace}; use the nbook of the same version`}, 1, fields);
        case "provider-error":
            return new CliFailure("instance-error", {zh: `实例在处理 ${contract} 时出错${suffix}；请用户看一下 NeuroBook 的诊断`, en: `The instance failed while handling ${contract}${trace}; ask the user to check the NeuroBook diagnostics`}, 1, fields);
        case "invalid-input":
            return new CliFailure("instance-error", {zh: `实例认为 nbook 发出的 ${contract} 请求不合合同${suffix}；请用户看一下 NeuroBook 的诊断，并确认 nbook 与实例同版本`, en: `The instance rejected the ${contract} request of nbook as invalid${trace}; ask the user to check the NeuroBook diagnostics and that both have the same version`}, 1, fields);
        default:
            // timeout、unknown-outcome、target-gone、cancelled：结果不确定。
            return new CliFailure("unknown-outcome", {zh: `${contract} 的调用没有得到确定的结果（${failure.code}${failure.cause === undefined ? "" : `，${failure.cause}`}）${suffix}`, en: `The call to ${contract} has no definite result (${failure.code}${failure.cause === undefined ? "" : `, ${failure.cause}`})${trace}`}, 1, fields);
    }
}

/** 就绪的实例；启动中的等它就绪，没有、正在停止、等太久都失败。 */
async function readyInstance(context: InstanceContext, waitMs: number): Promise<InstanceInfo> {
    const {stateRoot, output} = context;
    const deadline = Date.now() + waitMs;
    let announced = false;
    for (;;) {
        const instance = await probeInstance(stateRoot);
        if (instance === null) throw new CliFailure("no-instance", {zh: `状态根 ${stateRoot} 上没有运行的 NeuroBook；先运行 nbook start，或打开桌面版`, en: `No NeuroBook is running on the state root ${stateRoot}; run nbook start or open the desktop app`}, 1, {stateRoot});
        if (instance.status === "ready") return instance;
        if (instance.status === "stopping") throw new CliFailure("instance-busy", {zh: `状态根 ${stateRoot} 上的实例（pid ${String(instance.pid)}）正在停止；等它停完后再运行 nbook start`, en: `The instance on the state root ${stateRoot} (pid ${String(instance.pid)}) is stopping; run nbook start after it has stopped`}, 1, {stateRoot, pid: instance.pid});
        if (!announced) output.hint(`实例（pid ${String(instance.pid)}）正在启动，等它就绪…`);
        announced = true;
        if (Date.now() > deadline) throw new CliFailure("instance-busy", {zh: `状态根 ${stateRoot} 上的实例（pid ${String(instance.pid)}）${String(waitMs / 1000)} 秒内没有就绪`, en: `The instance on the state root ${stateRoot} (pid ${String(instance.pid)}) was not ready within ${String(waitMs / 1000)} s`}, 1, {stateRoot, pid: instance.pid});
        await Bun.sleep(POLL_MS);
    }
}

/** 打开 RPC 端口的 WebSocket，打开时完成。Bun 的 WebSocket 不带 `Origin`，RPC 端口对没有 `Origin` 的升级放行（server-host.md）。 */
function openLink(rpcUrl: string, timeoutMs: number, instance: InstanceInfo): Promise<SocketLink> {
    const {promise, resolve, reject} = Promise.withResolvers<SocketLink>();
    const unreachable = (why: CliText): CliFailure => new CliFailure("instance-unresponsive", {zh: `连不上实例（pid ${String(instance.pid)}）的 RPC 端口 ${rpcUrl}：${why.zh}；稍后重试，仍不行请用户看一下 NeuroBook`, en: `Cannot reach the RPC port ${rpcUrl} of the instance (pid ${String(instance.pid)}): ${why.en}; retry later, or ask the user to check NeuroBook`}, 1, {pid: instance.pid, rpcUrl});
    let socket: WebSocket;
    try {
        socket = new WebSocket(rpcUrl);
    } catch (error) {
        return Promise.reject(unreachable(asGiven(error instanceof Error ? error.message : String(error))));
    }
    const link = createSocketLink({send: (text) => socket.send(text), close: () => socket.close()});
    let opened = false;
    const timer = setTimeout(() => {
        if (opened) return;
        reject(unreachable({zh: "打开超时", en: "timed out while opening"}));
        socket.close();
    }, timeoutMs);
    socket.addEventListener("open", () => {
        opened = true;
        clearTimeout(timer);
        resolve(link);
    });
    socket.addEventListener("message", (event) => link.receive(event.data));
    // 打开前出错之后总会收到 close：拒绝与链路关闭都放在 close 里，只处理一次。
    socket.addEventListener("close", () => {
        clearTimeout(timer);
        if (!opened) reject(unreachable({zh: "连接被拒绝或中断", en: "connection refused or interrupted"}));
        link.closed();
    });
    return promise;
}

function handshakeFailure(reason: string, message: string, timedOut: boolean, instance: InstanceInfo): CliFailure {
    const fields = {pid: instance.pid, reason};
    if (timedOut) return new CliFailure("instance-unresponsive", {zh: `实例（pid ${String(instance.pid)}）在 RPC 握手时没有应答；稍后重试，仍不行请用户看一下 NeuroBook`, en: `The instance (pid ${String(instance.pid)}) did not answer the RPC handshake; retry later, or ask the user to check NeuroBook`}, 1, fields);
    switch (reason) {
        case "wire-version":
            return new CliFailure("instance-version-differs", {zh: `实例的 RPC 协议版本与这个 nbook 不同（${message}）；请用与实例同版本的 nbook`, en: `The RPC protocol of the instance differs from this nbook (${message}); use the nbook of the same version`}, 1, {...fields, running: instance.version, installed: PRODUCT_VERSION});
        case "stopping":
            return new CliFailure("instance-busy", {zh: `实例（pid ${String(instance.pid)}）正在停止；等它停完后再运行 nbook start`, en: `The instance (pid ${String(instance.pid)}) is stopping; run nbook start after it has stopped`}, 1, fields);
        case "disconnected":
            return new CliFailure("instance-unresponsive", {zh: `实例（pid ${String(instance.pid)}）在 RPC 握手完成前断开了连接；稍后重试，仍不行请用户看一下 NeuroBook`, en: `The instance (pid ${String(instance.pid)}) disconnected before the RPC handshake finished; retry later, or ask the user to check NeuroBook`}, 1, fields);
        default:
            return new CliFailure("instance-error", {zh: `实例拒绝了 RPC 握手（${reason}：${message}）；请用户看一下 NeuroBook 的诊断`, en: `The instance rejected the RPC handshake (${reason}: ${message}); ask the user to check the NeuroBook diagnostics`}, 1, fields);
    }
}
