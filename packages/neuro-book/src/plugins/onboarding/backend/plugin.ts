/**
 * `nbook.onboarding` 服务端入口：把启动环境里的 `NBOOK_ONBOARDING`（只认 `off`）交给窗口，窗口据此决定记录还没有时要不要自动弹出引导。
 * 窗口读不到环境变量，所以要经这个远程服务；测试夹具与发布冒烟都设它，免得新状态根上的每个用例都先撞上一个模态引导。
 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {provideRemote} from "@notnotype/nb-runtime/remote";

import {envTurnsOff} from "nbook/shared/telemetry-env";
import {startupEnvKey} from "nbook/shared/host";

import {descriptor} from "../plugin";
import {ONBOARDING_ENV, onboardingRemoteContract} from "../shared/contracts";

export const onboardingBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "server",
        location: "server",
        activationEvents: ["onStartup"],
        // 诊断不在这里用到，但所有服务端入口都排在它之后（宿主启动顺序的约定）。
        dependencies: [{key: diagnosticsKey}, {key: startupEnvKey}],
        remoteProvides: [onboardingRemoteContract],
        activate: (context) => {
            const env = context.services.require(startupEnvKey).env;
            const remote = provideRemote(onboardingRemoteContract, () => ({
                methods: {config: async () => ({ok: true, value: {auto: !envTurnsOff(env[ONBOARDING_ENV])}})},
            }));
            return {remote: [remote]};
        },
    })],
};
