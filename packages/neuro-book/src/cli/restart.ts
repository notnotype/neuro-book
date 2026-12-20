/**
 * `nbook restart`（docs/specs/runtime/cli.md 输出 15）：重启状态根上运行的服务端。命令本身只做四件事：找实例、没有 `--yes` 时
 * 问它有没有在跑的工作、经认领套接字请求重启、等状态根上出现 pid 不同的就绪实例。真正的重启（有序停止、退出码 77、托管者
 * 原端口拉起）是服务端与它的托管者做的，见 docs/specs/runtime/server-host.md 的“重启请求”。
 *
 * 这个命令只依赖认领档案的查询与请求，不加载服务端与 OMP（同 `existing-instance.ts`）。
 */

import {Value} from "typebox/value";

import {queryNeuroBook, requestNeuroBookRestart} from "nbook/server/instance";
import type {InstanceInfo} from "nbook/server/instance";
import {PRODUCT_VERSION} from "nbook/shared/product";
import {RUNNING_WORK_PATH, RunningWorkReportSchema} from "nbook/shared/running-work";
import type {RunningWorkReport} from "nbook/shared/running-work";
import type {Text} from "@notnotype/nb-ui/text";

import {CliFailure} from "./output";
import type {Output} from "./output";

export interface RestartContext {
    readonly stateRoot: string;
    readonly output: Output;
}

/** 等实例就绪、等新实例出现的上限，同 `start`。 */
const WAIT_MS = 60_000;
const POLL_MS = 200;
/** 取在跑的工作的截止：服务端的汇总最多等项目实例 5 秒（server-host.md“在跑的工作”）。 */
const WORK_FETCH_MS = 10_000;

/** 工作的说明文字在命令行里只显示字面值：语言映射取中文或第一项，文字引用显示它的键（命令行没有文案目录）。 */
function plain(text: Text): string {
    if (typeof text === "string") return text;
    if ("kind" in text && text.kind === "text" && typeof text.key === "string") return text.key;
    const map = text as Readonly<Record<string, string>>;
    return map["zh-CN"] ?? map["zh"] ?? Object.values(map)[0] ?? "";
}

function describeWork(work: RunningWorkReport): string {
    const lines = [
        ...work.items.map((item) => `  ${plain(item.text)}（${item.plugin}${item.project === null ? "" : `，项目 ${item.project}`}）`),
        ...work.failed.map((item) => `  取不到：${item.plugin ?? "项目"}${item.project === null ? "" : `（项目 ${item.project}）`}`),
    ];
    return lines.join("\n");
}

async function fetchWork(url: string): Promise<RunningWorkReport> {
    const fail = (detail: string): CliFailure => new CliFailure("instance-unresponsive", {zh: `取不到实例在跑的工作（${detail}），没有重启；确认可以打断后加 --yes`, en: `Cannot read the running work of the instance (${detail}); not restarted, add --yes if interrupting it is fine`}, 1, {url});
    let response: Response;
    try {
        response = await fetch(new URL(RUNNING_WORK_PATH, url), {headers: {accept: "application/json"}, signal: AbortSignal.timeout(WORK_FETCH_MS)});
    } catch (error) {
        throw fail(error instanceof Error ? error.message : String(error));
    }
    if (!response.ok) throw fail(`HTTP ${String(response.status)}`);
    const body: unknown = await response.json().catch(() => null);
    if (!Value.Check(RunningWorkReportSchema, body)) throw fail("应答的形状不对");
    return body;
}

/** 找到可以请求重启的实例：就绪的返回；启动中的等它就绪；其余按失败码报告。 */
async function readyInstance(stateRoot: string, output: Output): Promise<InstanceInfo> {
    const deadline = Date.now() + WAIT_MS;
    let announced = false;
    for (;;) {
        const found = await queryNeuroBook(stateRoot);
        if (found.state === "none") throw new CliFailure("no-instance", {zh: `状态根 ${stateRoot} 上没有运行的 NeuroBook；先运行 nbook start`, en: `No NeuroBook is running on the state root ${stateRoot}; run nbook start`}, 1, {stateRoot});
        if (found.state === "unresponsive") throw new CliFailure("instance-unresponsive", {zh: `状态根 ${stateRoot} 上已有实例，但它没有应答（被暂停或卡住）；结束它之后再启动`, en: `The instance on the state root ${stateRoot} does not respond (suspended or stuck); end it before starting`}, 1, {stateRoot, detail: found.detail});
        const {instance} = found;
        if (instance.version !== PRODUCT_VERSION) {
            throw new CliFailure("version-mismatch", {zh: `运行中的是 NeuroBook ${instance.version}，已安装的是 ${PRODUCT_VERSION}：先停掉运行中的服务（pid ${String(instance.pid)}）再启动`, en: `NeuroBook ${instance.version} is running, ${PRODUCT_VERSION} is installed; stop the running server (pid ${String(instance.pid)}) first`}, 1, {stateRoot, pid: instance.pid, running: instance.version, installed: PRODUCT_VERSION});
        }
        if (instance.status === "ready") return instance;
        if (instance.status === "stopping") throw new CliFailure("instance-busy", {zh: `状态根 ${stateRoot} 上的实例（pid ${String(instance.pid)}）正在停止，等它停完再启动`, en: `The instance on the state root ${stateRoot} (pid ${String(instance.pid)}) is stopping; start again after it has stopped`}, 1, {stateRoot, pid: instance.pid});
        if (!announced) output.hint(`实例（pid ${String(instance.pid)}）正在启动，等它就绪…`);
        announced = true;
        if (Date.now() > deadline) throw new CliFailure("instance-busy", {zh: `状态根 ${stateRoot} 上的实例（pid ${String(instance.pid)}）${String(WAIT_MS / 1000)} 秒内没有就绪`, en: `The instance on the state root ${stateRoot} (pid ${String(instance.pid)}) was not ready within ${String(WAIT_MS / 1000)} s`}, 1, {stateRoot, pid: instance.pid});
        await Bun.sleep(POLL_MS);
    }
}

export async function restart(context: RestartContext, options: {readonly yes: boolean}): Promise<void> {
    const {stateRoot, output} = context;
    const before = await readyInstance(stateRoot, output);

    // 开发会话的后端没有页面地址（`url` 为 null），它的 HTTP 端口不在应答里：取不到在跑的工作，照直请求重启。
    if (!options.yes && before.url !== null) {
        const work = await fetchWork(before.url);
        if (work.items.length > 0 || work.failed.length > 0) {
            throw new CliFailure("confirmation-required", {zh: `有 ${String(work.items.length + work.failed.length)} 项工作在跑，重启会打断它们：\n${describeWork(work)}\n确认后加 --yes`, en: `Confirmation required: restarting interrupts ${String(work.items.length + work.failed.length)} running items, see work; add --yes to continue`}, 2, {stateRoot, work});
        }
    }

    const sent = await requestNeuroBookRestart(stateRoot);
    if (sent.state === "none") throw new CliFailure("no-instance", {zh: `状态根 ${stateRoot} 上的实例已经退出`, en: `The instance on the state root ${stateRoot} has exited`}, 1, {stateRoot});
    if (sent.state === "unresponsive") throw new CliFailure("instance-unresponsive", {zh: `实例没有应答重启请求：${sent.detail}`, en: `The instance did not answer the restart request: ${sent.detail}`}, 1, {stateRoot, detail: sent.detail});
    const reply = sent.reply as {readonly ok?: unknown; readonly code?: unknown; readonly reason?: unknown} | null;
    if (typeof reply !== "object" || reply === null || (reply.ok !== true && reply.code !== "restart-unavailable")) {
        throw new CliFailure("instance-unresponsive", {zh: `实例对重启请求的应答无法识别：${JSON.stringify(sent.reply)}`, en: `The answer of the instance to the restart request is not recognised: ${JSON.stringify(sent.reply)}`}, 1, {stateRoot});
    }
    if (reply.ok !== true) {
        const reason = typeof reply.reason === "string" ? reply.reason : "unknown";
        const why = reason === "not-supervised" ? "它不是由能重新拉起它的进程托管的（例如手动直接运行的服务端）" : reason === "safe-mode" ? "它以安全模式运行，重启会丢掉待生效的变化" : "它还没有准备好";
        throw new CliFailure("restart-unavailable", {zh: `实例不接受重启：${why}；手动停掉再启动`, en: `The instance does not accept a restart (${reason}); stop it and start it again`}, 1, {stateRoot, reason});
    }

    // 请求通过，实例随后有序停止、托管者在原端口拉起新进程：等状态根上出现就绪而且 pid 不同的实例。
    const deadline = Date.now() + WAIT_MS;
    for (;;) {
        await Bun.sleep(POLL_MS);
        const found = await queryNeuroBook(stateRoot);
        if (found.state === "running" && found.instance.status === "ready" && found.instance.pid !== before.pid) {
            const {pid, url} = found.instance;
            output.result(url === null ? `NeuroBook 已重启（pid ${String(pid)}）` : `NeuroBook 已重启：${url}`, {pid, previousPid: before.pid, url});
            return;
        }
        if (Date.now() > deadline) throw new CliFailure("restart-timeout", {zh: `重启请求通过后 ${String(WAIT_MS / 1000)} 秒内没有出现新的就绪实例；看 ${stateRoot}/logs 里的日志，或用 nbook start 起`, en: `No new ready instance appeared within ${String(WAIT_MS / 1000)} s after the restart was accepted; check the logs in ${stateRoot}/logs or run nbook start`}, 1, {stateRoot, previousPid: before.pid});
    }
}
