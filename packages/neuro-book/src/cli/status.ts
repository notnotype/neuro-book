/**
 * `nbook status`（docs/specs/runtime/cli.md 输出 19）：外部 Agent 与脚本先用它判断状态根上有没有实例。只问认领套接字的 `hello`，不连
 * RPC 端口；没有实例不算失败（`running: false`、以 0 退出），因为“没有”正是它要回答的事。连上了但没有应答才是失败
 * （`instance-unresponsive`），这时既不能说“在运行”也不能说“没有”。
 */

import type {InstanceRunForm} from "nbook/shared/run-form";

import {probeInstance, warnVersionDiffers} from "./instance";
import type {InstanceContext} from "./instance";

const RUN_FORM_TEXT: Readonly<Record<InstanceRunForm, string>> = {
    desktop: "桌面版",
    cli: "命令行",
    service: "系统服务",
    development: "开发服务",
};

export async function status(context: InstanceContext): Promise<void> {
    const {stateRoot, output} = context;
    const instance = await probeInstance(stateRoot);
    if (instance === null) {
        output.result(`没有运行中的 NeuroBook（状态根 ${stateRoot}）；请打开桌面版，或运行 nbook start`, {running: false, stateRoot});
        return;
    }
    warnVersionDiffers(instance, output);
    const {pid, version, kind, status: state, url, rpcUrl, runId, runForm, startedAt, supervisorPid} = instance;
    const where = url === null ? "没有页面地址" : url;
    const origin = runForm === null || runForm === undefined ? kind : `${RUN_FORM_TEXT[runForm]}（${kind}）`;
    output.result(
        `NeuroBook ${version} 在运行（pid ${String(pid)}，${origin}，${state}）：${where}\n状态根：${stateRoot}`,
        {
            running: true,
            stateRoot,
            instance: {
                pid,
                version,
                kind,
                status: state,
                url,
                rpcUrl,
                ...(runId === undefined ? {} : {runId}),
                ...(runForm === undefined ? {} : {runForm}),
                ...(startedAt === undefined ? {} : {startedAt}),
                ...(supervisorPid === undefined ? {} : {supervisorPid}),
            },
        },
    );
}
