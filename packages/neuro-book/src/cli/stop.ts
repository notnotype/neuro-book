/**
 * `nbook stop`（docs/specs/runtime/cli.md 输出 30）：有序停止状态根上正在运行的 NeuroBook 实例。
 *
 * 停止一律经由本用户 `0o600` 权限的认领套接字发送 `{"type": "stop"}` 协议请求，由目标实例自行核验 `runId` 与在跑的工作后
 * 进入停止序列排空退出（退出码 0，`nbook start` 的父进程看到 0 随之退出、不会误重启），从不对外部读取的数字 PID 直接发信号。
 */

import {Value} from "typebox/value";

import {queryNeuroBook, requestNeuroBookStop} from "nbook/server/instance";
import type {InstanceInfo} from "nbook/server/instance";
import {RunningWorkReportSchema} from "nbook/shared/running-work";
import type {RunningWorkReport} from "nbook/shared/running-work";
import type {Text} from "@notnotype/nb-ui/text";

import {CliFailure} from "./output";
import type {Output} from "./output";

export interface StopContext {
    readonly stateRoot: string;
    readonly output: Output;
}

const START_WAIT_MS = 60_000;
const STOP_WAIT_MS = 60_000;
const POLL_MS = 200;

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

function reportStopped(output: Output, stateRoot: string, pid: number): void {
    output.result(`NeuroBook 已停止（pid ${String(pid)}）`, {stopped: true, pid, stateRoot});
}

function sameTarget(instance: InstanceInfo, targetPid: number, targetRunId: string | null): boolean {
    if (instance.pid !== targetPid) return false;
    if (targetRunId !== null && typeof instance.runId === "string" && instance.runId.length > 0) {
        return instance.runId === targetRunId;
    }
    return true;
}

function throwInstanceChanged(stateRoot: string, previousPid: number, currentPid?: number): never {
    const suffix = currentPid === undefined ? "" : `（新实例 pid ${String(currentPid)}）`;
    throw new CliFailure(
        "instance-changed",
        {
            zh: `状态根 ${stateRoot} 上的原实例（pid ${String(previousPid)}）已更换${suffix}，未向新实例发送停止请求；如需停止新实例请重新运行 nbook stop`,
            en: `The target instance (pid ${String(previousPid)}) on ${stateRoot} was replaced before stopping; re-run nbook stop to stop the new instance`,
        },
        1,
        {stateRoot, previousPid, ...(currentPid === undefined ? {} : {currentPid})},
    );
}

async function waitUntilStopped(stateRoot: string, targetPid: number, targetRunId: string | null, stopDeadline: number): Promise<void> {
    for (;;) {
        const found = await queryNeuroBook(stateRoot);
        if (found.state === "none" || (found.state === "running" && !sameTarget(found.instance, targetPid, targetRunId))) return;
        if (Date.now() > stopDeadline) {
            throw new CliFailure(
                "stop-timeout",
                {
                    zh: `停止请求通过后 ${String(STOP_WAIT_MS / 1000)} 秒内实例（pid ${String(targetPid)}）仍未退出；看 ${stateRoot}/logs 里的日志`,
                    en: `The instance (pid ${String(targetPid)}) did not exit within ${String(STOP_WAIT_MS / 1000)} s after stop was accepted; check ${stateRoot}/logs`,
                },
                1,
                {stateRoot, pid: targetPid},
            );
        }
        await Bun.sleep(POLL_MS);
    }
}

export async function stop(context: StopContext, options: {readonly yes: boolean}): Promise<void> {
    const {stateRoot, output} = context;
    const startDeadline = Date.now() + START_WAIT_MS;
    let announcedStarting = false;
    let lockedPid: number | null = null;
    let lockedRunId: string | null = null;

    for (;;) {
        const found = await queryNeuroBook(stateRoot);
        if (found.state === "none") {
            if (lockedPid !== null) {
                reportStopped(output, stateRoot, lockedPid);
                return;
            }
            throw new CliFailure(
                "no-instance",
                {zh: `状态根 ${stateRoot} 上没有运行的 NeuroBook`, en: `No NeuroBook is running on the state root ${stateRoot}`},
                1,
                {stateRoot},
            );
        }
        if (found.state === "unresponsive") {
            throw new CliFailure(
                "instance-unresponsive",
                {
                    zh: `状态根 ${stateRoot} 上已有实例，但它没有应答（被暂停或卡住）；请手动结束该进程`,
                    en: `The instance on the state root ${stateRoot} does not respond (suspended or stuck); end the process manually`,
                },
                1,
                {stateRoot, detail: found.detail},
            );
        }

        const instance: InstanceInfo = found.instance;
        const liveRunId = typeof instance.runId === "string" && instance.runId.length > 0 ? instance.runId : null;
        if (lockedPid === null) {
            lockedPid = instance.pid;
            lockedRunId = liveRunId;
        } else if (!sameTarget(instance, lockedPid, lockedRunId)) {
            throwInstanceChanged(stateRoot, lockedPid, instance.pid);
        } else if (lockedRunId === null && liveRunId !== null) {
            lockedRunId = liveRunId;
        }

        if (instance.status === "stopping") {
            output.hint(`实例（pid ${String(instance.pid)}）正在停止，等它停完…`);
            // 实例若正因重启请求（77）排空，补发一次 stop 请求写入 laterStopSource，使退出码转为 0、阻止监管父进程重新拉起。
            const stoppingSent = await requestNeuroBookStop(stateRoot, {
                force: true,
                ...(lockedRunId === null ? {} : {runId: lockedRunId}),
            });
            if (stoppingSent.state === "answered") {
                const stoppingReply = stoppingSent.reply as {readonly ok?: unknown; readonly code?: unknown} | null;
                if (stoppingReply?.ok === false && stoppingReply.code === "instance-changed") {
                    reportStopped(output, stateRoot, lockedPid);
                    return;
                }
            }
            await waitUntilStopped(stateRoot, lockedPid, lockedRunId, Date.now() + STOP_WAIT_MS);
            reportStopped(output, stateRoot, lockedPid);
            return;
        }
        if (instance.status === "starting") {
            if (!announcedStarting) {
                output.hint(`实例（pid ${String(instance.pid)}）正在启动，等它就绪后再停止…`);
                announcedStarting = true;
            }
            if (Date.now() > startDeadline) {
                throw new CliFailure(
                    "instance-busy",
                    {
                        zh: `状态根 ${stateRoot} 上的实例（pid ${String(instance.pid)}）${String(START_WAIT_MS / 1000)} 秒内没有就绪`,
                        en: `The instance on the state root ${stateRoot} (pid ${String(instance.pid)}) was not ready within ${String(START_WAIT_MS / 1000)} s`,
                    },
                    1,
                    {stateRoot, pid: instance.pid},
                );
            }
            await Bun.sleep(POLL_MS);
            continue;
        }

        const sent = await requestNeuroBookStop(stateRoot, {
            force: options.yes,
            ...(lockedRunId === null ? {} : {runId: lockedRunId}),
        });
        if (sent.state === "none") {
            reportStopped(output, stateRoot, lockedPid);
            return;
        }
        if (sent.state === "unresponsive") {
            throw new CliFailure(
                "instance-unresponsive",
                {zh: `实例没有应答停止请求：${sent.detail}`, en: `The instance did not answer the stop request: ${sent.detail}`},
                1,
                {stateRoot, pid: lockedPid, detail: sent.detail},
            );
        }

        const reply = sent.reply as {readonly ok?: unknown; readonly code?: unknown; readonly error?: unknown; readonly work?: unknown} | null;
        if (typeof reply !== "object" || reply === null) {
            throw new CliFailure(
                "instance-unresponsive",
                {zh: `实例对停止请求的应答无法识别：${JSON.stringify(sent.reply)}`, en: `Unrecognised stop reply: ${JSON.stringify(sent.reply)}`},
                1,
                {stateRoot, pid: lockedPid},
            );
        }
        if (reply.error === "unknown-request") {
            throw new CliFailure(
                "stop-unsupported",
                {
                    zh: `运行中的 NeuroBook ${instance.version}（pid ${String(lockedPid)}）不支持命令行停止；请在它的终端按 Ctrl-C、在桌面版退出，或结束进程 ${String(lockedPid)}`,
                    en: `Running NeuroBook ${instance.version} (pid ${String(lockedPid)}) does not support nbook stop; stop pid ${String(lockedPid)} directly`,
                },
                1,
                {stateRoot, pid: lockedPid, running: instance.version},
            );
        }
        if (reply.ok === false && reply.code === "not-ready") {
            if (Date.now() > startDeadline) {
                throw new CliFailure(
                    "instance-busy",
                    {
                        zh: `状态根 ${stateRoot} 上的实例（pid ${String(lockedPid)}）${String(START_WAIT_MS / 1000)} 秒内没有准备好接受停止请求`,
                        en: `The instance on the state root ${stateRoot} (pid ${String(lockedPid)}) was not ready to stop within ${String(START_WAIT_MS / 1000)} s`,
                    },
                    1,
                    {stateRoot, pid: lockedPid},
                );
            }
            await Bun.sleep(POLL_MS);
            continue;
        }
        if (reply.ok === false && reply.code === "instance-changed") {
            throwInstanceChanged(stateRoot, lockedPid);
        }
        if (reply.ok === false && reply.code === "work-running") {
            const work = Value.Check(RunningWorkReportSchema, reply.work) ? reply.work : {items: [], failed: []};
            const count = work.items.length + work.failed.length;
            throw new CliFailure(
                "confirmation-required",
                {
                    zh: `有 ${String(count)} 项工作在跑，停止会打断它们：\n${describeWork(work)}\n确认后加 --yes`,
                    en: `Confirmation required: stopping interrupts ${String(count)} running items, see work; add --yes to continue`,
                },
                2,
                {stateRoot, pid: lockedPid, work},
            );
        }
        if (reply.ok !== true) {
            throw new CliFailure(
                "instance-unresponsive",
                {zh: `实例对停止请求的应答无法识别：${JSON.stringify(sent.reply)}`, en: `Unrecognised stop reply: ${JSON.stringify(sent.reply)}`},
                1,
                {stateRoot, pid: lockedPid},
            );
        }

        await waitUntilStopped(stateRoot, lockedPid, lockedRunId, Date.now() + STOP_WAIT_MS);
        reportStopped(output, stateRoot, lockedPid);
        return;
    }
}
